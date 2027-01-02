"""Mixed read/write exercise. ONLY a fresh disposable PostgreSQL service on localhost."""
import concurrent.futures as cf
import json
import queue
import time
import threading
import uuid
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb

ROOT = Path(__file__).resolve().parents[1]
DB = "nexodent_mixed_audit"
CLINICS = 4
USERS = 500
BASE_PATIENTS = 100
LEVELS = (25, 100, 250, 500)
POOL = 32
MIGRATIONS = (
    "202610140001_relational_clinics.sql",
    "202610200002_bounded_clinic_reads.sql",
    "202610260001_performance_queries.sql",
    "202610270001_audit_history.sql",
    "202611270027_offline_write_receipts.sql",
    "20270102021704_nexodent_lightweight_sync_revision.sql",
)
TABLES = {"patients": "p", "appointments": "ag", "sales": "vd",
          "receipts": "pg", "patient_evolutions": "evol"}


def uid(label):
    return uuid.uuid5(uuid.NAMESPACE_DNS, "nexodent.mixed.synthetic." + str(label))


def clinic(i):
    return uid("clinic-" + str(i))


def actor(i):
    return uid("actor-" + str(i))


def connect():
    return psycopg.connect(host="127.0.0.1", hostaddr="127.0.0.1", port=5432, dbname=DB,
                           user="postgres", password="synthetic-mixed-only", autocommit=True,
                           connect_timeout=10, options="-c statement_timeout=30000 -c lock_timeout=10000")


def login(conn, i):
    conn.execute("set local role authenticated")
    conn.execute("select set_config('request.jwt.claim.sub',%s,true)", (str(actor(i)),))


def seed():
    with connect() as conn:
        assert conn.execute("select current_database()").fetchone()[0] == DB
        assert conn.execute("select to_regclass('public.clinics')").fetchone()[0] is None
        conn.execute("""
          create role anon; create role authenticated; create schema auth;
          create table auth.users(id uuid primary key,email text);
          create function auth.uid() returns uuid language sql stable as
            $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
          grant usage on schema auth to authenticated;
        """)
        for name in MIGRATIONS:
            conn.execute((ROOT / "supabase/migrations" / name).read_text())
        conn.execute((ROOT / "tests/fixtures/db/mixed-production-functions.sql").read_text())
        conn.execute((ROOT / "supabase/migrations/20270102024322_nexodent_concurrent_append_positions.sql").read_text())
        with conn.transaction():
            for i in range(CLINICS):
                conn.execute("insert into public.clinics(id,nome) values(%s,%s)", (clinic(i), "Synthetic "+str(i)))
                conn.execute("""
                    insert into public.patients(clinic_id,id,slot,position,kind,dados)
                    select %s,'base-'||n,'p',n,'object',jsonb_build_object('id','base-'||n,'nome',%s||n)
                    from generate_series(0,%s-1)n
                """, (clinic(i), "Synthetic C"+str(i)+" ", BASE_PATIENTS))
            for i in range(USERS+1):
                conn.execute("insert into auth.users values(%s,%s)",(actor(i),f"mixed-{i}@example.invalid"))
                perms = {"pac":"edit","pac.dados":"edit","pac.odo":"edit","ag":"edit","vd":"edit","pac.pag":"edit"} if i<USERS else {"pac":"view","pac.dados":"view","ag":"view"}
                conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",
                             (clinic(i%CLINICS),actor(i),Jsonb(perms)))
        conn.execute("analyze")


def revision(conn,c):
    return int(conn.execute("select revision from public.clinics where id=%s",(c,)).fetchone()[0])


def change(table,rid,pos,data,parent=None):
    return {"table":table,"id":rid,"row":{"parent_id":parent,"slot":TABLES[table],"position":pos,"kind":"object","dados":data}}


def expected_new(changes):
    return {x["table"]+":"+x["id"]:None for x in changes}


def apply(conn,i,c,rev,changes,expected=None,operation=None,append_keys=None):
    with conn.transaction():
        login(conn,i)
        if operation is not None:
            return conn.execute("select public.clinic_apply_offline(%s,%s,%s,%s)",(c,rev,Jsonb(changes),operation)).fetchone()[0]
        if append_keys is not None:
            return conn.execute("select public.clinic_apply_concurrent_append(%s,%s,%s,%s,%s)",
                (c,rev,Jsonb(changes),Jsonb(expected if expected is not None else expected_new(changes)),Jsonb(append_keys))).fetchone()[0]
        return conn.execute("select public.clinic_apply_concurrent(%s,%s,%s,%s)",
                            (c,rev,Jsonb(changes),Jsonb(expected if expected is not None else expected_new(changes)))).fetchone()[0]


def read(conn,i,c):
    with conn.transaction():
        login(conn,i)
        rev=int(conn.execute("select public.clinic_revision_status(%s)",(c,)).fetchone()[0]["revision"])
        page=conn.execute("select public.clinic_query_page(%s,%s,'patients',p_limit=>20)",(c,rev)).fetchone()[0]
        assert len(page["rows"])==20
        assert all(r["dados"]["nome"].startswith("Synthetic C"+str(i%CLINICS)+" ") for r in page["rows"])
    return rev


def package(tier,i,root_positions):
    stem=f"mix-{tier}-{i}"
    p,a,s,r,e=(stem+"-"+x for x in ("p","a","s","r","e"))
    return [
        change("patients",p,root_positions["patients"],{"id":p,"nome":f"Synthetic C{i%CLINICS} {stem}"}),
        change("appointments",a,root_positions["appointments"],{"id":a,"pid":p,"data":"2027-01-01","hora":"10:00"}),
        change("sales",s,root_positions["sales"],{"id":s,"pid":p,"valor":123.45,"data":"2027-01-01"}),
        change("receipts",r,0,{"id":r,"valor":123.45,"data":"2027-01-01"},s),
        change("patient_evolutions",e,0,{"id":e,"ag":a,"vid":s,"texto":"Synthetic draft"},p),
    ]


def p95(values):
    return round(sorted(values)[(95*len(values)+99)//100-1],2) if values else None


def burst(tier,n):
    with connect() as conn:
        baselines=[revision(conn,clinic(i)) for i in range(CLINICS)]
        # Every user in a clinic starts with the same snapshot and same next root position.
        root_positions=[{table:conn.execute(sql.SQL("select coalesce(max(position),-1)+1 from public.{} where clinic_id=%s and parent_id is null").format(sql.Identifier(table)),(clinic(i),)).fetchone()[0] for table in ("patients","appointments","sales")} for i in range(CLINICS)]
    jobs=queue.Queue()
    for i in range(n):
        jobs.put(i)
    start=[0.]
    barrier=threading.Barrier(min(n,POOL), action=lambda:start.__setitem__(0,time.perf_counter()),timeout=30)
    def worker():
        finished=[]
        with connect() as conn:
            barrier.wait()
            while True:
                try:
                    i=jobs.get_nowait()
                except queue.Empty:
                    return finished
                c=clinic(i%CLINICS)
                before=time.perf_counter()
                item={"error":None,"rebased":False}
                try:
                    read(conn,i,c)
                    t=time.perf_counter()
                    changes=package(tier,i,root_positions[i%CLINICS])
                    res=apply(conn,i,c,baselines[i%CLINICS],changes,append_keys=list(expected_new(changes)))
                    item["adjustments"]=len(res.get("positions",[]))
                    item["write_ms"]=(time.perf_counter()-t)*1000
                    item["rebased"]=res.get("rebased",False)
                    read(conn,i,c)
                    item["done_ms"]=(time.perf_counter()-start[0])*1000
                    item["journey_ms"]=(time.perf_counter()-before)*1000
                except Exception as exc:
                    item["error"]=getattr(exc,"sqlstate",None) or type(exc).__name__
                finished.append(item)
    with cf.ThreadPoolExecutor(max_workers=min(n,POOL)) as pool:
        data=[x for f in [pool.submit(worker) for _ in range(min(n,POOL))] for x in f.result(timeout=480)]
    ok=[x for x in data if x["error"] is None]
    result={"users":n,"sessions":min(n,POOL),"successful":len(ok),"reads":len(ok)*2,
            "writes":len(ok),"rows_expected":n*5,"rebased":sum(x["rebased"] for x in ok),"adjustments":sum(x["adjustments"] for x in ok),
            "write_p95_ms":p95([x["write_ms"] for x in ok]),"completion_p95_ms":p95([x["done_ms"] for x in ok]),
            "journey_p95_ms":p95([x["journey_ms"] for x in ok]),"wall_seconds":round(time.perf_counter()-start[0],2),
            "errors":len(data)-len(ok),"error_codes":sorted({x["error"] for x in data if x["error"]})}
    print("MIXED "+json.dumps(result),flush=True)
    assert len(data)==n and len(ok)==n, "Independent mixed workload failed"
    with connect() as conn:
        for i in range(CLINICS):
            c=clinic(i)
            count=len(range(i,n,CLINICS))
            for table in TABLES:
                q=sql.SQL("select count(*) from public.{} where clinic_id=%s and id like %s").format(sql.Identifier(table))
                assert conn.execute(q,(c,f"mix-{tier}-%")).fetchone()[0]==count, (table,i)
            assert revision(conn,c)==baselines[i]+count
            totals=conn.execute("select count(*),coalesce(sum((dados->>'valor')::numeric),0) from public.receipts where clinic_id=%s and id like %s",(c,f"mix-{tier}-%")).fetchone()
            assert totals[0]==count and totals[1]*100==12345*count
            links=conn.execute("""
                select count(*) from public.receipts r join public.sales s on s.clinic_id=r.clinic_id and s.id=r.parent_id
                 join public.patients p on p.clinic_id=s.clinic_id and p.id=s.patient_ref
                 join public.appointments a on a.clinic_id=p.clinic_id and a.patient_ref=p.id
                 join public.patient_evolutions e on e.clinic_id=p.clinic_id and e.parent_id=p.id and e.appointment_ref=a.id and e.sale_ref=s.id
                where r.clinic_id=%s and r.id like %s
            """,(c,f"mix-{tier}-%")).fetchone()[0]
            assert links==count, "Missing or wrong relationships"
    return result


def attempt(i,c,rev,changes,expected=None,operation=None,append_keys=None,barrier=None):
    with connect() as conn:
        if barrier is not None: barrier.wait(timeout=20)
        try:
            return {"ok":True,"result":apply(conn,i,c,rev,changes,expected,operation,append_keys)}
        except psycopg.Error as exc:
            return {"ok":False,"code":exc.sqlstate}


def parallel(items):
    gate=threading.Barrier(len(items))
    with cf.ThreadPoolExecutor(max_workers=len(items)) as pool:
        return [f.result(timeout=45) for f in [pool.submit(attempt,*item,barrier=gate) for item in items]]


def risk_tests():
    c=clinic(0)
    with connect() as conn:
        rev=revision(conn,c)
        base=conn.execute("select jsonb_build_object('parent_id',parent_id,'slot',slot,'position',position,'kind',kind,'dados',dados) from public.patients where clinic_id=%s and id='base-0'",(c,)).fetchone()[0]
    contenders=[]
    for i in range(8):
        new=dict(base["dados"],nome="Synthetic C0 conflict-"+str(i))
        contenders.append((i*4,c,rev,[change("patients","base-0",0,new)],{"patients:base-0":base}))
    results=parallel(contenders)
    won=[i for i,r in enumerate(results) if r["ok"]]
    assert len(won)==1 and all(r["ok"] or r["code"]=="40001" for r in results)
    loser=attempt(0,c,rev,[change("patients","base-0",0,base["dados"]),
                           change("patients","atomic-should-not-exist",900000,{"id":"atomic-should-not-exist","nome":"Synthetic C0 atomic"})],
                  {"patients:base-0":base,"patients:atomic-should-not-exist":None})
    assert not loser["ok"] and loser["code"]=="40001"
    with connect() as conn:
        assert conn.execute("select count(*) from public.patients where clinic_id=%s and id='atomic-should-not-exist'",(c,)).fetchone()[0]==0
        assert conn.execute("select dados->>'nome' from public.patients where clinic_id=%s and id='base-0'",(c,)).fetchone()[0]=="Synthetic C0 conflict-"+str(won[0])
    # Real array position collision: two clients independently append with the same next position.
    collisions=[]
    parents={"receipts":"mix-0-0-s","patient_evolutions":"mix-0-0-p"}
    for table in TABLES:
        parent=parents.get(table)
        with connect() as conn:
            rev=revision(conn,c)
            q=sql.SQL("select coalesce(max(position),-1)+1 from public.{} where clinic_id=%s and parent_id is not distinct from %s").format(sql.Identifier(table))
            pos=conn.execute(q,(c,parent)).fetchone()[0]
        changes=[change(table,f"collision-{table}-{j}",pos,{"id":f"collision-{table}-{j}","nome":"Synthetic C0 collision","valor":1},parent) for j in range(2)]
        got=parallel([(0,c,rev,[changes[0]]),(4,c,rev,[changes[1]])])
        winners=[j for j,r in enumerate(got) if r["ok"]]
        assert len(winners)==1 and got[1-winners[0]]["code"]=="23505", (table,got)
        retry=changes[1-winners[0]]
        with connect() as conn:
            newrev=revision(conn,c);newpos=conn.execute(q,(c,parent)).fetchone()[0]
        retry["row"]["position"]=newpos
        assert attempt(4 if winners[0]==0 else 0,c,newrev,[retry])["ok"]
        collisions.append({"table":table,"attempts":2,"initial_success":1,"unique_position_conflicts":1,"manual_rebase_success":1})
        print("POSITION_COLLISION "+json.dumps(collisions[-1]),flush=True)
    corrected=[]
    for table in TABLES:
        parent=parents.get(table)
        with connect() as conn:
            rev=revision(conn,c)
            q=sql.SQL("select coalesce(max(position),-1)+1 from public.{} where clinic_id=%s and parent_id is not distinct from %s").format(sql.Identifier(table))
            pos=conn.execute(q,(c,parent)).fetchone()[0]
        changes=[change(table,f"corrected-{table}-{j}",pos,{"id":f"corrected-{table}-{j}","nome":"Synthetic C0 collision","valor":1},parent) for j in range(2)]
        got=parallel([(0,c,rev,[changes[0]],None,None,list(expected_new([changes[0]]))),
                      (4,c,rev,[changes[1]],None,None,list(expected_new([changes[1]])))])
        assert all(r["ok"] for r in got), (table,got)
        assert sum(len(r["result"]["positions"]) for r in got)==1
        with connect() as conn:
            actual=conn.execute(sql.SQL("select position from public.{} where clinic_id=%s and id in (%s,%s) order by position").format(sql.Identifier(table)),
                (c,changes[0]["id"],changes[1]["id"])).fetchall()
        assert [x[0] for x in actual]==[pos,pos+1]
        corrected.append({"table":table,"attempts":2,"success":2,"adjusted":1})
        print("CORRECTED_COLLISION "+json.dumps(corrected[-1]),flush=True)
    # A declaration must never allow editing an existing record or bypassing stale baselines.
    with connect() as conn:
        rev=revision(conn,c)
    forged=attempt(0,c,rev-1,[change("patients","base-0",0,base["dados"])],{"patients:base-0":base},None,["patients:base-0"])
    assert forged=={"ok":False,"code":"22023"},forged
    op=uid("offline-replay")
    item=change("patients","offline-replay",999999,{"id":"offline-replay","nome":"Synthetic C0 offline"})
    replies=parallel([(0,c,rev,[item],None,op) for _ in range(10)])
    assert all(r["ok"] for r in replies) and len({r["result"]["revision"] for r in replies})==1
    with connect() as conn:
        assert revision(conn,c)==rev+1
        assert conn.execute("select count(*) from public.patients where clinic_id=%s and id='offline-replay'",(c,)).fetchone()[0]==1
        assert conn.execute("select count(*) from private.offline_write_receipts where clinic_id=%s and operation_id=%s",(c,op)).fetchone()[0]==1
    mismatch=change("patients","offline-replay",999999,{"id":"offline-replay","nome":"Synthetic C0 mismatch"})
    assert attempt(0,c,rev,[mismatch],None,op)=={"ok":False,"code":"22023"}
    denied=change("patients","forbidden",999998,{"id":"forbidden","nome":"Synthetic C0 forbidden"})
    with connect() as conn:
        rev=revision(conn,c)
    assert attempt(1,c,rev,[denied])=={"ok":False,"code":"42501"}
    assert attempt(USERS,c,rev,[denied])=={"ok":False,"code":"42501"}
    assert attempt(1,c,rev-1,[denied],None,None,list(expected_new([denied])))=={"ok":False,"code":"42501"}
    assert attempt(USERS,c,rev-1,[denied],None,None,list(expected_new([denied])))=={"ok":False,"code":"42501"}
    result={"same_row_attempts":8,"same_row_success":1,"same_row_conflicts":7,"atomic_rollback_verified":True,
            "legacy_position_collisions":collisions,"corrected_position_collisions":corrected,"forged_existing_denied":True,"offline_replays":10,"offline_actual_writes":1,"offline_changed_payload_denied":True,
            "cross_clinic_denied":True,"read_only_denied":True}
    print("RISKS "+json.dumps(result),flush=True)
    return result


if __name__=="__main__":
    seed()
    results=[]
    report=Path("audit-mixed-results.json")
    for tier,n in enumerate(LEVELS):
        results.append(burst(tier,n))
        report.write_text(json.dumps({"mixed":results},indent=2))
    risks=risk_tests()
    report.write_text(json.dumps({"environment":"isolated CI PostgreSQL with selected production function definitions","mixed":results,"risk_tests":risks},indent=2))
