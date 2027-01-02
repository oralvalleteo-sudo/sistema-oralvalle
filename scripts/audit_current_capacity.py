"""Capacity check of the optimized patient RPC using only synthetic data.

Uses the same loopback-only connection helper as the existing load audit.
The PostgreSQL service is limited by the workflow, not connected to Supabase.
"""
import json
from pathlib import Path
import audit_capacity as base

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
    }
    for clients in (100, 500, 1000):
        result = base.pooled_burst(clients, 15)
        result["within_target"] = result["errors"] == 0 and result["successful_users"] == clients and result["user_completion_p95_ms"] <= 2000
        report["results"].append(result)
        print("CURRENT_LOAD " + json.dumps(result), flush=True)
        Path("audit-current-capacity.json").write_text(json.dumps(report, indent=2) + "\n")
        assert result["successful_users"] == clients
        assert result["successful_transactions"] == clients * base.ROUNDS
        assert result["errors"] == 0
    print("CURRENT_STORAGE " + json.dumps({k: report[k] for k in ("patients","database_bytes","patient_relation_bytes_including_indexes")}), flush=True)

if __name__ == "__main__":
    main()
