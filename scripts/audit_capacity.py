"""Synthetic PostgreSQL concurrency/recovery test. Never targets production.

No real users, patient records, credentials or Supabase network access.
"""
import argparse
import concurrent.futures
import json
from pathlib import Path
import statistics
import threading
import time
import uuid

import psycopg

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = (
    "202610140001_relational_clinics.sql",
    "202610200001_optimize_clinic_load.sql",
    "202610200002_bounded_clinic_reads.sql",
    "202610260001_performance_queries.sql",
)
DB = "nexodent_audit"
RECOVERY = "nexodent_restore_audit"
CLINICS = 4
PATIENTS = 1000
USERS = 100
ROUNDS = 3
LEVELS = (1, 10, 25, 50)


def uid(label):
    return uuid.uuid5(uuid.NAMESPACE_DNS, "nexodent.synthetic." + label)


def clinic(index):
    return uid("clinic." + str(index))


def user(index):
    return uid("user." + str(index))


def connect(database=DB):
    if database not in (DB, RECOVERY):
        raise ValueError("Only designated synthetic databases are allowed")
    return psycopg.connect(
        host="127.0.0.1", hostaddr="127.0.0.1", port=5432,
        dbname=database, user="postgres", password="synthetic-audit-only",
        connect_timeout=10, autocommit=True,
        options="-c statement_timeout=30000 -c lock_timeout=5000",
    )


def seed():
    with connect() as conn:
        if conn.execute("select to_regclass('public.clinics')").fetchone()[0]:
            raise RuntimeError("Use a completely fresh audit database")
        conn.execute("""
            create role anon;
            create role authenticated;
            create schema auth;
            create table auth.users(id uuid primary key,email text);
            create function auth.uid() returns uuid language sql stable
              as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
            grant usage on schema auth to authenticated;
        """)
        for name in MIGRATIONS:
            conn.execute((ROOT / "supabase" / "migrations" / name).read_text())
        with conn.transaction():
            for i in range(CLINICS):
                c = clinic(i)
                conn.execute("insert into public.clinics(id,nome) values(%s,%s)", (c, "Clínica sintética " + str(i)))
                conn.execute("""
                    insert into public.patients(clinic_id,id,slot,position,kind,dados)
                    select %s, 'patient-' || lpad(n::text,5,'0'), 'p', n, 'object',
                           jsonb_build_object('id','patient-' || lpad(n::text,5,'0'),
                                              'nome',%s || ' ' || n::text)
                    from generate_series(1,%s) n
                """, (c, "Paciente sintético C" + str(i), PATIENTS))
            for j in range(USERS):
                u = user(j)
                conn.execute("insert into auth.users(id,email) values(%s,%s)", (u, f"test{j}@example.invalid"))
                conn.execute("""
                    insert into public.clinic_members(clinic_id,user_id,nome,perms)
                    values(%s,%s,'Usuário sintético','{"pac":"view","pac.dados":"view","ag":"view"}'::jsonb)
                """, (clinic(j % CLINICS), u))
        conn.execute("analyze public.patients")
        conn.execute("analyze public.clinic_members")


def login(conn, index):
    conn.execute("set local role authenticated")
    conn.execute("select set_config('request.jwt.claim.sub',%s,true)", (str(user(index)),))


def one_round(conn, index):
    with conn.transaction():
        login(conn, index)
        target = clinic(index % CLINICS)
        start = conn.execute("select public.clinic_load_start(%s)", (target,)).fetchone()[0]
        revision = int(start["revision"])
        page = conn.execute("""
            select public.clinic_query_page(%s,%s,'patients',p_limit=>50)
        """, (target, revision)).fetchone()[0]
        rows = page["rows"]
        assert len(rows) == 50
        assert all(r["dados"]["nome"].startswith("Paciente sintético C" + str(index % CLINICS) + " ") for r in rows)
        assert page["next"] is not None


def isolation(database=DB):
    with connect(database) as conn:
        one_round(conn, 0)
        try:
            with conn.transaction():
                login(conn, 0)
                conn.execute("select public.clinic_load_start(%s)", (clinic(1),))
        except psycopg.errors.InsufficientPrivilege:
            pass
        else:
            raise AssertionError("Cross-clinic RPC unexpectedly allowed")
        try:
            with conn.transaction():
                login(conn, 0)
                count = conn.execute("select count(*) from public.patients where clinic_id=%s", (clinic(1),)).fetchone()[0]
                assert count == 0, "Cross-clinic direct access unexpectedly allowed"
        except psycopg.errors.InsufficientPrivilege:
            # The baseline denies all direct table access; RPC isolation was tested above.
            pass


def worker(index, barrier):
    with connect() as conn:
        barrier.wait(timeout=30)
        durations = []
        for _ in range(ROUNDS):
            started = time.perf_counter()
            one_round(conn, index)
            durations.append((time.perf_counter() - started) * 1000)
        return durations


def benchmark():
    results = []
    for clients in LEVELS:
        barrier = threading.Barrier(clients)
        started = time.perf_counter()
        with concurrent.futures.ThreadPoolExecutor(max_workers=clients) as pool:
            futures = [pool.submit(worker, i, barrier) for i in range(clients)]
            samples = sorted(ms for f in futures for ms in f.result(timeout=120))
        elapsed = time.perf_counter() - started
        p95 = samples[max(0, (95 * len(samples) + 99) // 100 - 1)]
        result = {
            "concurrent_db_sessions": clients, "successful_transactions": len(samples),
            "p50_ms": round(statistics.median(samples), 2), "p95_ms": round(p95, 2),
            "max_ms": round(samples[-1], 2), "transactions_per_second_including_connection": round(len(samples) / elapsed, 2),
            "errors": 0,
        }
        results.append(result)
        print(json.dumps(result), flush=True)
    Path("audit-capacity-results.json").write_text(json.dumps({
        "environment": "ephemeral PostgreSQL CI (not Supabase production)",
        "clinics": CLINICS, "synthetic_users": USERS, "patients_per_clinic": PATIENTS,
        "rounds_per_client": ROUNDS, "workload": "clinic_load_start + clinic_query_page patients (50)",
        "results": results,
    }, indent=2) + "\n")


def verify_recovery():
    with connect(RECOVERY) as conn:
        assert conn.execute("select count(*) from public.clinics").fetchone()[0] == CLINICS
        assert conn.execute("select count(*) from public.clinic_members").fetchone()[0] == USERS
        assert conn.execute("select count(*) from public.patients").fetchone()[0] == CLINICS * PATIENTS
    isolation(RECOVERY)
    print("Synthetic recovery: row counts and cross-clinic isolation verified.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-recovery", action="store_true")
    args = parser.parse_args()
    if args.verify_recovery:
        verify_recovery()
    else:
        seed()
        isolation()
        benchmark()
