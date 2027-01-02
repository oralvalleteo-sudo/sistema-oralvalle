"""Compare attachment metadata projection candidates in a synthetic PostgreSQL.
Fixed loopback fixture only. No patient data, remote credentials or production writes.
"""
import base64
import hashlib
import json
from pathlib import Path
import random
import statistics
import time

import psycopg
from psycopg.types.json import Jsonb
import audit_capacity as capacity

ROOT=Path(__file__).resolve().parents[1]
A,B=capacity.clinic(0),capacity.clinic(1)
PARENT="patient-00001"
ADMIN,LIMITED,DENIED,FOREIGN=[capacity.user(i) for i in range(30001,30005)]
COUNT=60
RAW_BYTES=1024*1024


def seed():
    capacity.PATIENTS=50
    capacity.USERS=20
    capacity.seed()
    rand=random.Random(529)
    with capacity.connect() as conn:
        conn.execute((ROOT/"tests/fixtures/db/file-page-production.sql").read_text())
        for user,clinic,perms,admin in (
            (ADMIN,A,{},True),(LIMITED,A,{"pac":"view","pac.arquivos":"view"},False),
            (DENIED,A,{"ag":"view"},False),(FOREIGN,B,{"pac":"view","pac.arquivos":"view"},False)):
            conn.execute("insert into auth.users(id,email) values(%s,%s)",(user,str(user)+"@example.invalid"))
            conn.execute("insert into clinic_members(clinic_id,user_id,nome,perms,admin) values(%s,%s,'Synthetic',%s,%s)",
                         (clinic,user,Jsonb(perms),admin))
        with conn.transaction():
            for i in range(COUNT):
                content=rand.randbytes(RAW_BYTES)
                mime="application/pdf" if i%10==0 else "image/jpeg"
                data={"id":f"file-{i:03}","nome":f"Synthetic file {i}", "tipo":mime,
                      "categoria":"Synthetic","data":"data:"+mime+";base64,"+base64.b64encode(content).decode(),
                      "photoSha256":hashlib.sha256(content).hexdigest(),
                      "thumb":"data:image/jpeg;base64,"+"YQ=="*4000,
                      "assinaturaRegistro":{"secret":"SYNTHETIC_PRIVATE_FIELD"},
                      "unknownPrivate":"SYNTHETIC_UNKNOWN_PRIVATE"}
                if i%10==0:
                    data.update({"sha256":hashlib.sha256(content).hexdigest(),"assinaturaTipo":"ICP"})
                if i==1: data["thumb"]="data:image/svg+xml;base64,YQ=="
                if i==2: data["thumb"]="data:image/jpeg;base64,"+"YQ=="*9000
                if i==3: data["photoSha256"]="invalid"
                conn.execute("""insert into patient_files(clinic_id,id,parent_id,slot,position,kind,dados)
                  values(%s,%s,%s,'arquivos',%s,'object',%s)""",(A,f"file-{i:03}",PARENT,i,Jsonb(data)))
            conn.execute("""insert into patient_files(clinic_id,id,parent_id,slot,position,kind,dados)
              values(%s,'file-list',%s,'arquivos',-1,'array','null'),
                    (%s,'signature',%s,'sign',-1,'value','"SYNTHETIC_SIGNATURE_SECRET"'),
                    (%s,'other-clinic',%s,'arquivos',0,'object','{"data":"SYNTHETIC_OTHER_CLINIC"}')""",
                         (A,PARENT,A,PARENT,B,PARENT))
        conn.execute("analyze public.patient_files")


def read_pages(conn,user=ADMIN,clinic=A):
    pages=[]
    cursor=None
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub',%s,true)",(str(user),))
        for _ in range(50):
            result=conn.execute("select public.clinic_files_page(%s,0,%s,%s)",(clinic,PARENT,cursor)).fetchone()[0]
            pages.append(result)
            if result["next"] is None:
                return pages
            assert result["next"]!=cursor
            cursor=result["next"]
    raise AssertionError("cursor did not finish")


def ordinary_page(conn):
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub',%s,true)",(str(ADMIN),))
        return conn.execute("select public.clinic_load_page(%s,0,'patients',null)",(A,)).fetchone()[0]


def originals(conn):
    return conn.execute("""select md5(string_agg(id||':'||md5(dados::text),',' order by id))
              from public.patient_files where clinic_id=%s""",(A,)).fetchone()[0]


def original_roundtrip(conn):
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub',%s,true)",(str(ADMIN),))
        offset=0
        pieces=[]
        for _ in range(100):
            result=conn.execute("select public.clinic_row_chunk(%s,0,'patient_files','file-001',%s)",(A,offset)).fetchone()[0]
            pieces.append(result["text"])
            offset=result["next"]
            if offset is None:
                return json.loads("".join(pieces))["dados"]["data"]
    raise AssertionError("chunk loop exceeded")


def checks(conn):
    admin=read_pages(conn)
    limited=read_pages(conn,LIMITED)
    denied=read_pages(conn,DENIED)
    rows=[row for page in admin for row in page["rows"]]
    assert len(rows)==COUNT+2 and len(admin)>1
    assert sum(len(page["rows"]) for page in limited)==COUNT+1
    assert not any(page["rows"] for page in denied)
    for row in rows:
        assert "data" not in (row["dados"] or {})
        assert "assinaturaRegistro" not in (row["dados"] or {})
        assert "unknownPrivate" not in (row["dados"] or {})
    by_id={row["id"]:row for row in rows}
    assert by_id["signature"]["dados"] is None
    assert by_id["file-000"]["dados"]["sha256"]
    assert by_id["file-000"]["dados"]["thumb"] is None
    for idx in (1,2):
        assert by_id[f"file-{idx:03}"]["dados"]["thumb"] is None
    assert by_id["file-003"]["dados"]["photoSha256"] is None
    assert by_id["file-004"]["dados"]["thumb"]
    try:
        read_pages(conn,FOREIGN,A)
    except psycopg.Error as e:
        assert e.sqlstate=="42501"
    else:
        raise AssertionError("cross-clinic data exposed")
    assert not conn.execute("select has_function_privilege('anon','public.clinic_files_page(uuid,bigint,text,text)','EXECUTE')").fetchone()[0]
    return (admin,limited,denied,ordinary_page(conn))


def bench(conn):
    read_pages(conn)
    samples=[]
    for _ in range(7):
        t=time.perf_counter()
        read_pages(conn)
        samples.append((time.perf_counter()-t)*1000)
    return {"median_ms":round(statistics.median(samples),2),
            "p95_ms":capacity.percentile95(samples)}


def main():
    seed()
    with capacity.connect() as conn:
        old=checks(conn)
        fingerprint=originals(conn)
        original=original_roundtrip(conn)
        measures={"before":bench(conn)}
        for mode in ("whitelist","prune"):
            conn.execute((ROOT/f"supabase/diagnostics/optimize_file_page_{mode}.sql").read_text())
            assert checks(conn)==old,"Metadata, authorization or pagination changed"
            assert originals(conn)==fingerprint,"Stored bytes changed"
            assert original_roundtrip(conn)==original,"Original download changed"
            measures[mode]=bench(conn)
        result={"environment":"isolated PostgreSQL 17, selected production function definitions",
                "ordinary_attachments":COUNT,"raw_bytes_per_attachment":RAW_BYTES,
                "metadata_pages":len(old[0]),"metrics":measures,
                "exact_metadata_and_cursor_equivalence":True,"permission_isolation_verified":True,
                "stored_payload_hashes_and_original_download_verified":True}
        print("FILE_AB "+json.dumps(result),flush=True)
        Path("audit-file-page-results.json").write_text(json.dumps(result,indent=2)+"\n")

if __name__=="__main__":
    main()
