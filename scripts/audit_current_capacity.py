"""Capacity check of the optimized patient RPC using only synthetic data.

Uses the same loopback-only connection helper as the existing load audit.
The PostgreSQL service is limited by the workflow, not connected to Supabase.
"""
import concurrent.futures
import json
import queue
import threading
import time
from pathlib import Path
import audit_capacity as base

def paced_arrivals(rate, duration=10, sessions=15):
    """Open-loop arrivals, timestamps scheduled independently of worker completion."""
    count = rate * duration
    assert count <= base.USERS and sessions == 15
    pending = queue.Queue()
    started = [0.0]
    barrier = threading.Barrier(sessions + 1, action=lambda: started.__setitem__(0, time.perf_counter()), timeout=45)

    def worker():
        completed, transactions, waits, errors = [], [], [], []
        with base.connect() as conn:
            barrier.wait()
            while True:
                item = pending.get()
                if item is None:
                    break
                index, due = item
                waits.append(max(0, time.perf_counter() - due) * 1000)
                try:
                    for _ in range(base.ROUNDS):
                        before = time.perf_counter()
                        base.one_round(conn, index)
                        transactions.append((time.perf_counter() - before) * 1000)
                    completed.append((time.perf_counter() - due) * 1000)
                except Exception as exc:
                    errors.append(type(exc).__name__)
        return completed, transactions, waits, errors

    with concurrent.futures.ThreadPoolExecutor(max_workers=sessions) as pool:
        futures = [pool.submit(worker) for _ in range(sessions)]
        barrier.wait()
        for index in range(count):
            due = started[0] + index / rate
            delay = due - time.perf_counter()
            if delay > 0:
                time.sleep(delay)
            pending.put((index, due))
        for _ in range(sessions):
            pending.put(None)
        outputs = [f.result(timeout=180) for f in futures]
    completed, transactions, waits, errors = [
        [item for output in outputs for item in output[col]] for col in range(4)
    ]
    elapsed = time.perf_counter() - started[0]
    return {"scheduled_arrivals_per_second": rate, "arrival_duration_seconds": duration,
            "scheduled_users": count, "max_db_sessions": sessions, "successful_users": len(completed),
            "successful_transactions": len(transactions), "errors": len(errors),
            "error_classes": sorted(set(errors)), "completion_p95_ms": base.percentile95(completed),
            "queue_wait_p95_ms": base.percentile95(waits), "transaction_p95_ms": base.percentile95(transactions),
            "total_elapsed_seconds": round(elapsed, 3),
            "within_target": bool(completed) and not errors and len(completed) == count
                             and base.percentile95(completed) <= 2000}


def main():
    base.PATIENTS = 10000
    base.seed()
    with base.connect() as conn:
        conn.execute((base.ROOT / "tests/fixtures/db/query-performance-permissions.sql").read_text())
        conn.execute((base.ROOT / "supabase/diagnostics/optimize_query_page.sql").read_text())
        measurements = conn.execute("""
            select pg_database_size(current_database()),
                   pg_total_relation_size('public.patients'),
                   count(*) from public.patients
        """).fetchone()
    base.isolation()
    report = {
        "environment": "isolated PostgreSQL 17, 1 CPU / 512 MiB limit, no production data",
        "workload": "three clinic_load_start + optimized clinic_query_page patient reads per virtual arrival",
        "clinics": base.CLINICS,
        "patients": measurements[2],
        "database_bytes": measurements[0],
        "patient_relation_bytes_including_indexes": measurements[1],
        "max_db_sessions": 15,
        "target_user_completion_p95_ms": 2000,
        "results": [],
        "paced_results": [],
    }
    for clients in (1, 10, 25, 50, 75, 100, 500, 1000):
        result = base.pooled_burst(clients, 15)
        result["within_target"] = result["errors"] == 0 and result["successful_users"] == clients and result["user_completion_p95_ms"] <= 2000
        report["results"].append(result)
        print("CURRENT_LOAD " + json.dumps(result), flush=True)
        Path("audit-current-capacity.json").write_text(json.dumps(report, indent=2) + "\n")
        assert result["successful_users"] == clients
        assert result["successful_transactions"] == clients * base.ROUNDS
        assert result["errors"] == 0
    for rate in (10, 20, 30, 40):
        result = paced_arrivals(rate)
        report["paced_results"].append(result)
        print("PACED_LOAD " + json.dumps(result), flush=True)
        Path("audit-current-capacity.json").write_text(json.dumps(report, indent=2) + "\n")
        assert result["successful_users"] == result["scheduled_users"] and result["errors"] == 0
        assert result["successful_transactions"] == result["scheduled_users"] * base.ROUNDS
    report["largest_tested_burst_within_target"] = max(
        (r["virtual_users_arriving_together"] for r in report["results"] if r["within_target"]), default=None)
    report["largest_tested_paced_rate_within_target"] = max(
        (r["scheduled_arrivals_per_second"] for r in report["paced_results"] if r["within_target"]), default=None)
    Path("audit-current-capacity.json").write_text(json.dumps(report, indent=2) + "\n")
    print("CURRENT_SLO " + json.dumps({k: report[k] for k in ("largest_tested_burst_within_target", "largest_tested_paced_rate_within_target")}), flush=True)
    print("CURRENT_STORAGE " + json.dumps({k: report[k] for k in ("patients","database_bytes","patient_relation_bytes_including_indexes")}), flush=True)

if __name__ == "__main__":
    main()
