"""Concurrent copy/registration against actual disposable Supabase HTTP + PostgreSQL.
No production credentials, no source mutation except deliberate synthetic race cases.
"""
import concurrent.futures
import copy
import json
from pathlib import Path
import sys
import threading
import time
import uuid
from urllib.parse import urlsplit
import psycopg
from psycopg.types.json import Jsonb
from attachment_storage_stage import stage_copy
from attachment_storage_http_local import LocalStorage, BASE
from audit_attachment_storage_http import ROOT, ACTIVE, row, login, denied

def connect(config):
    db=urlsplit(config["DB_URL"])
    assert db.hostname in ("127.0.0.1","localhost") and db.port==54322
    return psycopg.connect(config["DB_URL"],autocommit=True,options="-c statement_timeout=30000 -c lock_timeout=10000")

def register(conn,source,actor,operation,receipt,version):
    return conn.execute("select private.register_attachment_copy(%s,%s,%s,%s,%s,%s,%s,%s)",
        (actor,source["clinic_id"],source["id"],operation,Jsonb(source["dados"]),
         receipt["manifest"]["sha256"],receipt["path"],version)).fetchone()[0]

def copy_verified(config,source):
    backend=LocalStorage(BASE,config["SERVICE_ROLE_KEY"],config["SERVICE_ROLE_KEY"],ACTIVE)
    receipt=stage_copy(backend,source)
    with connect(config) as conn:
        version=conn.execute("select version from storage.objects where bucket_id=%s and name=%s",(ACTIVE,receipt["path"])).fetchone()[0]
    assert version
    return receipt,version

def main(status):
    config=json.loads(Path(status).read_text())
    assert config["API_URL"].rstrip("/")==BASE
    a,b=uuid.uuid4(),uuid.uuid4()
    u1,t1=login(config["SERVICE_ROLE_KEY"],config["ANON_KEY"],"sync1@example.invalid")
    u2,t2=login(config["SERVICE_ROLE_KEY"],config["ANON_KEY"],"sync2@example.invalid")
    u3,t3=login(config["SERVICE_ROLE_KEY"],config["ANON_KEY"],"foreign@example.invalid")
    u4,t4=login(config["SERVICE_ROLE_KEY"],config["ANON_KEY"],"read-only@example.invalid")
    sources=[row(a,"concurrent-"+str(i),bytes([i])*262144) for i in range(10)]
    originals=copy.deepcopy(sources)
    with connect(config) as conn:
        conn.execute((ROOT/"supabase/diagnostics/attachment_storage_sync_candidate.sql").read_text())
        for c,u,mode in [(a,u1,"edit"),(a,u2,"edit"),(b,u3,"edit"),(a,u4,"view")]:
            conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",(c,u,Jsonb({"pac":mode,"pac.arquivos":mode})))
        for s in sources:
            conn.execute("insert into public.patient_files values(%s,%s,%s,%s,%s)",(a,s["id"],s["slot"],s["kind"],Jsonb(s["dados"])))
    # Four requests, two distinct users, two operations, same object and source.
    op1,op2=uuid.uuid4(),uuid.uuid4()
    tasks=[(sources[0],u1,op1),(sources[0],u1,op1),(sources[0],u2,op2),(sources[0],u2,op2)]
    # Seven other files arrive in the same burst.
    tasks.extend((s,u1 if i%2 else u2,uuid.uuid4()) for i,s in enumerate(sources[1:8]))
    barrier=threading.Barrier(len(tasks))
    def worker(args):
        s,actor,op=args
        barrier.wait(timeout=30)
        receipt,version=copy_verified(config,s)
        with connect(config) as conn:
            return register(conn,s,actor,op,receipt,version)
    started=time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(tasks)) as pool:
        results=list(pool.map(worker,tasks))
    elapsed=round(time.perf_counter()-started,3)
    assert results.count("registered")==8 and results.count("already_registered")==3,results
    assert sources==originals
    with connect(config) as conn:
        assert conn.execute("select count(*) from private.attachment_storage_refs where clinic_id=%s",(a,)).fetchone()[0]==8
        assert conn.execute("select count(*) from private.attachment_sync_receipts where clinic_id=%s",(a,)).fetchone()[0]==9
        assert conn.execute("select count(*) from storage.objects where bucket_id=%s and name like %s",(ACTIVE,str(a)+"/%")).fetchone()[0]==8
        # An operation ID cannot be reused by a different actor or attachment.
        rec,ver=copy_verified(config,sources[0])
        assert register(conn,sources[0],u2,op1,rec,ver)=="conflict"
        rec,ver=copy_verified(config,sources[1])
        assert register(conn,sources[1],u1,op1,rec,ver)=="conflict"
        assert register(conn,sources[1],u3,uuid.uuid4(),rec,ver)=="denied"
        assert register(conn,sources[1],u4,uuid.uuid4(),rec,ver)=="denied"
        assert register(conn,sources[1],u1,uuid.uuid4(),rec,"stale-version")=="unverified"
        # Uploaded bytes exist, but source edit commits before registration.
        s=sources[8];rec,ver=copy_verified(config,s)
        with conn.transaction():
            conn.execute("update public.patient_files set dados=dados||'{\"nome\":\"edited\"}'::jsonb where clinic_id=%s and id=%s",(a,s["id"]))
            def late_registration():
                with connect(config) as c: return register(c,s,u1,uuid.uuid4(),rec,ver)
            pool=concurrent.futures.ThreadPoolExecutor(max_workers=1)
            future=pool.submit(late_registration)
        assert future.result(timeout=20)=="conflict"
        pool.shutdown()
        # Revocation between successful copy and registration.
        s=sources[9];rec,ver=copy_verified(config,s)
        conn.execute("update public.clinic_members set active=false where clinic_id=%s and user_id=%s",(a,u2))
        assert register(conn,s,u2,uuid.uuid4(),rec,ver)=="denied"
        assert conn.execute("select count(*) from private.attachment_storage_refs where clinic_id=%s",(a,)).fetchone()[0]==8
        assert conn.execute("select count(*) from public.patient_files where clinic_id=%s and dados?'data'",(a,)).fetchone()[0]==10
        assert not conn.execute("select has_function_privilege('authenticated','private.register_attachment_copy(uuid,uuid,text,uuid,jsonb,text,text,text)','EXECUTE')").fetchone()[0]
    print("ATTACHMENT_CONCURRENT "+json.dumps({"environment":"actual local Supabase HTTP and PostgreSQL, synthetic",
        "requests":len(tasks),"distinct_registered_files":8,"duplicate_acknowledgements":3,"receipts":9,
        "seconds":elapsed,"unexpected_errors":0,"cross_clinic_denied":True,"read_only_denied":True,
        "operation_reuse_denied":True,"stale_source_conflict":True,"storage_version_mismatch_denied":True,
        "revocation_denied":True,"originals_retained":True}),flush=True)
if __name__=="__main__": main(sys.argv[1])
