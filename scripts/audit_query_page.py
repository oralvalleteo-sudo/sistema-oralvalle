"""A/B query-page audit. Fixed loopback fixture; no production connection or data."""
import json
from pathlib import Path
import statistics
import time
import psycopg
import audit_capacity as capacity

ROOT = Path(__file__).resolve().parents[1]
A, B = capacity.clinic(0), capacity.clinic(1)
ADMIN, LIMITED, DENIED, FOREIGN, INACTIVE = [capacity.user(i) for i in range(10001,10006)]


def seed():
    capacity.PATIENTS = 2500
    capacity.USERS = 20
    capacity.seed()
    with capacity.connect() as conn:
        conn.execute((ROOT / "tests/fixtures/db/query-performance-permissions.sql").read_text())
        for user, clinic, perms, admin, active in (
            (ADMIN,A,{},True,True),(LIMITED,A,{"ag":"view"},False,True),
            (DENIED,A,{},False,True),(FOREIGN,B,{"pac":"view","pac.dados":"view"},False,True),
            (INACTIVE,A,{"pac":"view","pac.dados":"view"},False,False)):
            conn.execute("insert into auth.users(id,email) values(%s,%s)",(user,str(user)+"@example.invalid"))
            from psycopg.types.json import Jsonb
            conn.execute("insert into public.clinic_members(clinic_id,user_id,nome,perms,admin,active) values(%s,%s,'Synthetic',%s,%s,%s)",(clinic,user,Jsonb(perms),admin,active))
        conn.execute("""update public.patients set dados=dados||'{"cpf":"PRIVATEFIXTURECPF","tel":"PRIVATEFIXTUREPHONE","data":"2027-01-01"}'::jsonb
                         where clinic_id=%s and id='patient-00001'""",(A,))
        conn.execute("""update public.patients set dados=dados||'{"nome":"UniqueLateSyntheticTarget"}'::jsonb
                         where clinic_id=%s and id='patient-02400'""",(A,))
        conn.execute("""insert into public.appointments(clinic_id,id,slot,position,kind,dados) values
          (%s,'appt-1','ag',0,'object','{"data":"2027-01-02"}'),
          (%s,'appt-2','ag',1,'object','{"data":"invalid"}'),
          (%s,'appt-3','ag',2,'object','{"data":"2026-12-31"}')""",(A,A,A))


def page(conn,user=ADMIN,clinic=A,table="patients",after=None,query=None,begin=None,end=None,parent=None,limit=50,rev=0):
    with conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub',%s,true)",(str(user),))
        return conn.execute("""select public.clinic_query_page(%s,%s,%s,%s,%s,%s::date,%s::date,%s,%s)""",
                            (clinic,rev,table,after,query,begin,end,parent,limit)).fetchone()[0]


def all_pages(conn, **kwargs):
    rows,cursors=[],[]
    after=None
    for _ in range(100):
        result=page(conn,after=after,**kwargs)
        rows.extend(result["rows"])
        next_cursor=result["next"]
        cursors.append(next_cursor)
        if next_cursor is None:
            return {"rows":rows,"cursors":cursors}
        assert next_cursor!=after
        after=next_cursor
    raise AssertionError("cursor did not finish")


def verify_errors(conn):
    for args, code in [
        ({"user":FOREIGN},"42501"),({"user":INACTIVE},"42501"),
        ({"rev":None},"22023"),({"rev":999},"PT409"),
        ({"table":"patient_files"},"22023"),({"table":"not_a_table"},"22023"),
        ({"parent":"invalid"},"22023")]:
        try:
            page(conn,**args)
        except psycopg.Error as exc:
            # Earlier fixture revisions use 40001 for stale reads.
            assert exc.sqlstate==code or code=="PT409" and exc.sqlstate=="40001",(args,exc.sqlstate)
        else:
            raise AssertionError("forbidden query accepted")
    assert not conn.execute("select has_function_privilege('anon','public.clinic_query_page(uuid,bigint,text,text,text,date,date,text,integer)','EXECUTE')").fetchone()[0]


def result_set(conn):
    return [
        page(conn),page(conn,limit=100),page(conn,after="patient-00050"),
        all_pages(conn,query="UniqueLateSyntheticTarget"),all_pages(conn,query="PRIVATEFIXTURECPF"),
        page(conn,table="appointments",begin="2027-01-01",end="2027-01-03"),
        page(conn,user=LIMITED,query="Paciente sintético"),page(conn,user=DENIED),
        page(conn,user=FOREIGN,clinic=B,limit=10),
    ]


def bench(conn):
    measures={}
    for label,args in (("page_50",{}),("sparse_search",{"query":"UniqueLateSyntheticTarget"}),
                       ("empty_search",{"query":"NoSyntheticMatch"})):
        for _ in range(3):
            page(conn,**args)
        samples=[]
        for _ in range(20):
            start=time.perf_counter()
            page(conn,**args)
            samples.append((time.perf_counter()-start)*1000)
        measures[label]={"median_ms":round(statistics.median(samples),2),
                         "p95_ms":capacity.percentile95(samples)}
    return measures


def main():
    seed()
    with capacity.connect() as conn:
        before=result_set(conn)
        verify_errors(conn)
        assert len(before[3]["rows"])==1 and len(before[3]["cursors"])==2
        assert len(before[4]["rows"])==1 and len(before[5]["rows"])==1
        assert before[6]["rows"] and not before[7]["rows"]
        # Reproduce the hidden-field search oracle with synthetic text only.
        leaked=all_pages(conn,user=LIMITED,query="PRIVATEFIXTURECPF")
        assert len(leaked["rows"])==1 and "cpf" not in leaked["rows"][0]["dados"]
        old=bench(conn)
        conn.execute((ROOT / "supabase/diagnostics/optimize_query_page.sql").read_text())
        after=result_set(conn)
        assert before==after,"Unexpected result or cursor change for allowed searches"
        verify_errors(conn)
        for value in ("PRIVATEFIXTURECPF","PRIVATEFIXTUREPHONE"):
            assert all_pages(conn,user=LIMITED,query=value)["rows"]==[]
            assert len(all_pages(conn,user=ADMIN,query=value)["rows"])==1
        assert all_pages(conn,user=LIMITED,begin="2027-01-01",end="2027-01-01")["rows"]==[]
        assert all_pages(conn,user=LIMITED,query="UniqueLateSyntheticTarget")["rows"][0]["dados"]["nome"]=="UniqueLateSyntheticTarget"
        new=bench(conn)
        report={"environment":"ephemeral PostgreSQL 17, selected production permission definitions, synthetic data only",
                "patients":capacity.PATIENTS*capacity.CLINICS,"before":old,"after":new,
                "result_equivalence_cases":len(before),"security_rejection_cases":7,
                "hidden_field_oracle_reproduced_and_fixed":True,"anonymous_execute_denied":True}
        print("QUERY_AB "+json.dumps(report),flush=True)
        Path("audit-query-results.json").write_text(json.dumps(report,indent=2)+"\n")


if __name__=="__main__":
    main()
