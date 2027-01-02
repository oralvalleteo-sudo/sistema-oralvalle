"""Exercise actual-shaped write RPCs with the externalization guard. Synthetic only."""
import base64
import hashlib
import uuid
import psycopg
from psycopg.types.json import Jsonb
from audit_mixed_writes import ROOT, connect, seed, clinic, actor, login, revision

FILE="external-fixture"
PARENT="base-0"
MARKER="external-fixture-marker"
CONTENT=b"synthetic-only attachment"
DIGEST=hashlib.sha256(CONTENT).hexdigest()
ORIGINAL={"id":FILE,"nome":"fixture.pdf",
          "data":"data:application/pdf;base64,"+base64.b64encode(CONTENT).decode()}
METADATA={k:v for k,v in ORIGINAL.items() if k!="data"}


def invoke(conn, who, query, params):
    with conn.transaction():
        login(conn,who)
        return conn.execute(query,params).fetchone()[0]


def reject(conn, who, query, params, code):
    try:
        invoke(conn,who,query,params)
    except psycopg.Error as exc:
        assert exc.sqlstate==code,(exc.sqlstate,code)
    else:
        raise AssertionError("unsafe write accepted")


def row(data, fid=FILE, pos=0):
    return {"table":"patient_files","id":fid,
            "row":{"parent_id":PARENT,"slot":"arquivos","position":pos,"kind":"object","dados":data}}


def main():
    seed()
    c=clinic(0)
    path=f"{c}/{hashlib.sha256(FILE.encode()).hexdigest()}/{DIGEST}"
    with connect() as conn:
        # Disposable PG fixture models only Storage metadata. Real HTTP and bytes
        # are covered by the separate local Supabase cutover exercise.
        conn.execute("""create role service_role; create schema storage;
          create table storage.objects(bucket_id text not null,name text not null,
             version text,metadata jsonb,primary key(bucket_id,name));
          alter table storage.objects enable row level security""")
        conn.execute((ROOT/"supabase/diagnostics/attachment_storage_rls_candidate.sql").read_text())
        conn.execute((ROOT/"supabase/diagnostics/attachment_storage_cutover_candidate.sql").read_text())
        conn.execute((ROOT/"tests/fixtures/db/attachment-file-apply-production.sql").read_text())
        conn.execute("update public.clinic_members set perms=perms||'{\"pac.arquivos\":\"edit\"}'::jsonb where clinic_id=%s and user_id=%s",(c,actor(0)))
        conn.execute("""insert into public.patient_files(clinic_id,id,parent_id,slot,position,kind,dados)
            values(%s,%s,%s,'arquivos',-1,'array','null'),(%s,%s,%s,'arquivos',0,'object',%s)""",
                     (c,MARKER,PARENT,c,FILE,PARENT,Jsonb(ORIGINAL)))
        conn.execute("insert into storage.objects values('nexodent-patient-files',%s,'v1',%s)",(path,Jsonb({"size":len(CONTENT)})))
        conn.execute("insert into private.attachment_storage_refs values(%s,%s,%s,%s)",(c,FILE,DIGEST,path))
        before=revision(conn,c)
        assert conn.execute("select private.externalize_attachment_fixture(%s,%s,%s,%s,%s,'v1')",
                            (c,FILE,Jsonb(ORIGINAL),path,DIGEST)).fetchone()[0]
        rev=revision(conn,c)
        assert rev==before+1
        update=row({**METADATA,"nome":"renamed.pdf"})
        deletion={"table":"patient_files","id":FILE,"delete":True}
        legacy={"patient_files:"+FILE:row(ORIGINAL)["row"]}
        current={"patient_files:"+FILE:row(METADATA)["row"]}
        direct="select public.clinic_apply(%s,%s,%s)"
        concurrent="select public.clinic_apply_concurrent(%s,%s,%s,%s)"
        offline="select public.clinic_apply_offline(%s,%s,%s,%s)"
        files="select public.clinic_file_apply(%s,%s,%s,%s,%s)"
        reject(conn,0,direct,(c,before,Jsonb([update])),"PT409")
        reject(conn,0,concurrent,(c,before,Jsonb([update]),Jsonb(legacy)),"40001")
        reject(conn,0,direct,(c,rev,Jsonb([update])),"55000")
        reject(conn,0,concurrent,(c,rev,Jsonb([deletion]),Jsonb(current)),"55000")
        reject(conn,0,files,(c,rev,PARENT,"delete",Jsonb({"row_id":FILE})),"55000")
        op=uuid.uuid4()
        # Mix an otherwise valid insert and a guarded deletion; neither may commit.
        new=row({"id":"new-fixture","nome":"new.pdf","data":ORIGINAL["data"]},"new-fixture",1)
        reject(conn,0,offline,(c,rev,Jsonb([new,deletion]),op),"55000")
        assert revision(conn,c)==rev
        assert conn.execute("select count(*) from public.patient_files where clinic_id=%s and id='new-fixture'",(c,)).fetchone()[0]==0
        assert conn.execute("select count(*) from private.offline_write_receipts where clinic_id=%s and operation_id=%s",(c,op)).fetchone()[0]==0
        assert conn.execute("select dados from public.patient_files where clinic_id=%s and id=%s",(c,FILE)).fetchone()[0]==METADATA
        assert conn.execute("select count(*) from private.attachment_storage_refs where clinic_id=%s and file_id=%s",(c,FILE)).fetchone()[0]==1
        reject(conn,1,files,(c,rev,PARENT,"delete",Jsonb({"row_id":FILE})),"42501")
        # Unrelated uploads remain usable, including the marker upsert.
        reply=invoke(conn,0,files,(c,rev,PARENT,"append",Jsonb({"row_id":"new-fixture","marker_id":MARKER,"file":new["row"]["dados"]})))
        rev=int(reply["revision"])
        assert conn.execute("select dados from public.patient_files where clinic_id=%s and id='new-fixture'",(c,)).fetchone()[0]==new["row"]["dados"]
        # A trusted, verified restore unlocks just this row; old revisions still fail.
        assert conn.execute("select private.restore_attachment_fixture(%s,%s,%s)",(c,FILE,Jsonb(ORIGINAL))).fetchone()[0]
        restored_rev=revision(conn,c)
        assert restored_rev==rev+1
        reject(conn,0,files,(c,rev,PARENT,"delete",Jsonb({"row_id":FILE})),"PT409")
        reply=invoke(conn,0,direct,(c,restored_rev,Jsonb([row({**ORIGINAL,"nome":"renamed-after-restore.pdf"})])))
        rev=int(reply["revision"])
        assert conn.execute("select dados->>'data' from public.patient_files where clinic_id=%s and id=%s",(c,FILE)).fetchone()[0]==ORIGINAL["data"]
        invoke(conn,0,files,(c,rev,PARENT,"delete",Jsonb({"row_id":FILE})))
        assert conn.execute("select count(*) from public.patient_files where clinic_id=%s and id=%s",(c,FILE)).fetchone()[0]==0
        assert conn.execute("select count(*) from storage.objects where name=%s",(path,)).fetchone()[0]==1
        print("PASS: stale revision, concurrent baseline, direct mutation, file RPC, offline atomicity, other clinic, new upload, restore then edit/delete; retained object.")

if __name__=="__main__":
    main()
