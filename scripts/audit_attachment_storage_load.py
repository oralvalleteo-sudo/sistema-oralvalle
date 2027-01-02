"""Burst audit: actual disposable Supabase Storage HTTP & PostgreSQL.

All virtual requests arrive together, but concurrency is bounded at 16 workers.
Five attempts per file, two authorized users per clinic, four isolated clinics.
No production project, credentials, browser, or user data is accessed.
"""
import concurrent.futures
import json
from pathlib import Path
import random
import sys
import time
import uuid
from psycopg.types.json import Jsonb
from attachment_storage_http_local import BASE,LocalStorage
from audit_attachment_storage_http import ROOT,ACTIVE,row,login,denied
from audit_attachment_storage_concurrency import connect,copy_verified,register

WORKERS=16
CLINICS=4
ATTEMPTS=5
PAYLOAD_SIZE=256*1024
LEVELS=(100,500,1000)

def p95(values):
    a=sorted(values)
    return round(a[(95*len(a)+99)//100-1]*1000,2) if a else None

def tier(config,clinics,actors,tokens,total):
    sources=[]
    tasks=[]
    for i in range(total//ATTEMPTS):
        clinic=clinics[i%CLINICS]
        source=row(clinic,f"burst-{total}-{i}",bytes([i%256])*PAYLOAD_SIZE)
        sources.append(source)
        ops=[uuid.uuid4(),uuid.uuid4()]
        for j in range(ATTEMPTS):
            actor=actors[clinic][j%2]
            tasks.append((source,actor,ops[j%2]))
    with connect(config) as conn:
        with conn.transaction():
            for s in sources:
                conn.execute("insert into public.patient_files values(%s,%s,%s,%s,%s)",
                  (s["clinic_id"],s["id"],s["slot"],s["kind"],Jsonb(s["dados"])))
        before=conn.execute("select count(*) from private.attachment_storage_refs").fetchone()[0]
        before_receipts=conn.execute("select count(*) from private.attachment_sync_receipts").fetchone()[0]
    random.Random(total).shuffle(tasks)
    def worker(args,arrival):
        start=time.perf_counter()
        try:
            source,actor,op=args
            receipt,version=copy_verified(config,source)
            with connect(config) as conn:
                result=register(conn,source,actor,op,receipt,version)
            error=None if result in ("registered","already_registered") else result
        except Exception as exc:
            result="error";error=type(exc).__name__
        finish=time.perf_counter()
        return result,error,start-arrival,finish-start,finish-arrival
    arrival=time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=WORKERS) as pool:
        futures=[pool.submit(worker,t,arrival) for t in tasks]
        outcomes=[f.result(timeout=180) for f in futures]
    elapsed=time.perf_counter()-arrival
    registered=sum(x[0]=="registered" for x in outcomes)
    duplicates=sum(x[0]=="already_registered" for x in outcomes)
    errors=[x[1] for x in outcomes if x[1]]
    result={
        "virtual_arrivals":total,"max_workers":WORKERS,"clinics":CLINICS,"authorized_users":CLINICS*2,
        "attachment_size_bytes":PAYLOAD_SIZE,"expected_unique_files":len(sources),
        "registered":registered,"idempotent_acknowledgements":duplicates,"errors":len(errors),
        "error_classes":sorted(set(errors)),"burst_seconds":round(elapsed,3),
        "requests_per_second":round((registered+duplicates)/elapsed,2),
        "worker_p95_ms":p95([x[3] for x in outcomes]),"queue_p95_ms":p95([x[2] for x in outcomes]),
        "completion_p95_ms":p95([x[4] for x in outcomes])
    }
    print("ATTACHMENT_LOAD "+json.dumps(result),flush=True)
    assert not errors and registered==len(sources) and duplicates==total-len(sources),result
    with connect(config) as conn:
        assert conn.execute("select count(*) from private.attachment_storage_refs").fetchone()[0]-before==len(sources)
        assert conn.execute("select count(*) from private.attachment_sync_receipts").fetchone()[0]-before_receipts==len(sources)*2
        for c in clinics:
            prefix=f"burst-{total}-%"
            expected=sum(s["clinic_id"]==str(c) for s in sources)
            count=conn.execute("select count(*) from public.patient_files where clinic_id=%s and id like %s and dados?'data'",(c,prefix)).fetchone()[0]
            assert count==expected
            links=conn.execute("select object_path from private.attachment_storage_refs where clinic_id=%s and file_id like %s",(c,prefix)).fetchall()
            assert len(links)==expected
            # Exactly one object per verified registry path, no overwritten/missing file.
            matches=conn.execute("""select count(*) from private.attachment_storage_refs r
                join storage.objects o on o.bucket_id=%s and o.name=r.object_path
                where r.clinic_id=%s and r.file_id like %s""",(ACTIVE,c,prefix)).fetchone()[0]
            assert matches==expected
            # Validate actual authenticated HTTP isolation once per clinic per tier.
            path=links[0][0]
            own=LocalStorage(BASE,config["ANON_KEY"],tokens[c][0],ACTIVE)
            foreign=clinics[(clinics.index(c)+1)%CLINICS]
            outsider=LocalStorage(BASE,config["ANON_KEY"],tokens[foreign][0],ACTIVE)
            assert len(own.get(path))==PAYLOAD_SIZE
            denied(lambda:outsider.get(path))
    result["isolation_and_unique_registry_verified"]=True
    result["original_rows_preserved"]=True
    return result

def main(status):
    config=json.loads(Path(status).read_text())
    assert config["API_URL"].rstrip("/")==BASE
    clinics=[uuid.uuid4() for _ in range(CLINICS)]
    actors={};tokens={}
    with connect(config) as conn:
        conn.execute((ROOT/"supabase/diagnostics/attachment_storage_sync_candidate.sql").read_text())
        for i,c in enumerate(clinics):
            actors[c]=[];tokens[c]=[]
            for j in range(2):
                u,t=login(config["SERVICE_ROLE_KEY"],config["ANON_KEY"],f"burst-{i}-{j}@example.invalid")
                actors[c].append(u);tokens[c].append(t)
                conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",(c,u,Jsonb({"pac":"edit","pac.arquivos":"edit"})))
    report={"environment":"disposable Supabase local, real HTTP and PostgreSQL, not hosted production","results":[]}
    for level in LEVELS:
        report["results"].append(tier(config,clinics,actors,tokens,level))
        Path("attachment-load-results.json").write_text(json.dumps(report,indent=2)+"\n")
    print("ATTACHMENT_LOAD_COMPLETE "+json.dumps({"levels":LEVELS,"all_checks_passed":True}),flush=True)
if __name__=="__main__":main(sys.argv[1])
