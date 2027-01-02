"""Encrypted operator-only clinic capacity report. Never print clinical metadata."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from backup_connection import connection_env

SQL = Path(__file__).with_name("clinic_capacity_report.sql")


def limit_from_env(key):
    raw = os.environ.get(key, "")
    if not raw:
        return None
    if not re.fullmatch(r"[1-9][0-9]{0,17}", raw):
        raise ValueError("invalid advisory limit")
    return int(raw)


def band(used, limit, incomplete=False):
    if type(used) is not int or used < 0:
        raise ValueError("invalid measured bytes")
    if incomplete:
        return "incomplete"
    if limit is None:
        return "not_configured"
    if type(limit) is not int or limit <= 0:
        raise ValueError("invalid advisory limit")
    if used * 100 >= limit * 95:
        return "critical_advisory"
    if used * 100 >= limit * 80:
        return "warning_advisory"
    return "below_advisory"


def enrich(snapshot, db_limit, storage_limit):
    for c in snapshot["clinics"]:
        c["db_payload_advisory"] = band(c["selected_db_payload_bytes"], db_limit)
        c["storage_advisory"] = band(c["attributed_storage_known_bytes"], storage_limit,
                                       bool(c["attributed_storage_unknown_sizes"]) or
                                       bool(snapshot["storage_unattributed_objects"]))
    return {"format": "nexodent-clinic-capacity-v1",
            "measured_at": datetime.now(timezone.utc).isoformat(),
            "advisory_only": True,
            "db_payload_limit_bytes": db_limit,
            "storage_limit_bytes": storage_limit,
            "coverage": "selected payload sizes; signed-document objects attributed by exact path; not physical per-clinic disk usage",
            "snapshot": snapshot}


def project_health(report, telemetry, db_reference, storage_reference, rpc_warning_ms):
    """Project-level advisory, not a billing quota or a load test."""
    data = report["snapshot"]
    clinics = data["clinics"]
    storage_bytes = data["storage_unattributed_known_bytes"] + sum(
        c["attributed_storage_known_bytes"] for c in clinics)
    unknown = data["storage_unattributed_unknown_sizes"] + sum(
        c["attributed_storage_unknown_sizes"] for c in clinics)
    storage_band = band(storage_bytes, storage_reference)
    if unknown and storage_band == "below_advisory":
        storage_band = "incomplete"
    connections = telemetry.get("connections")
    connections_band = (band(connections["observed"], connections["maximum"])
                        if connections else "incomplete")
    rpc = telemetry.get("rpc")
    slow = [r["operation"] for r in (rpc or [])
            if r["calls"] >= 20 and r["avg_ms"] >= rpc_warning_ms]
    states = {
        "database": band(data["database_physical_bytes"], db_reference),
        "storage": storage_band,
        "connections": connections_band,
        "historical_rpc_mean": ("incomplete" if not rpc else
                                "warning_advisory" if slow else "below_advisory"),
    }
    per_clinic = [c[key] for c in clinics
                  for key in ("db_payload_advisory", "storage_advisory")]
    all_states = list(states.values()) + per_clinic
    level = ("critical" if "critical_advisory" in all_states else
             "warning" if "warning_advisory" in all_states or "incomplete" in all_states
             else "ok")
    return {"level": level, "states": states, "database_reference_bytes": db_reference,
            "storage_reference_bytes": storage_reference, "storage_known_bytes": storage_bytes,
            "storage_unknown_sizes": unknown, "connections": connections,
            "rpc_historical_metrics": rpc, "rpc_mean_warning_ms": rpc_warning_ms,
            "rpc_minimum_calls": 20, "slow_rpc_operations": slow}


def snapshot():
    import psycopg
    e = connection_env(os.environ.get("DATABASE_URL", ""), os.environ.get("DATABASE_PASSWORD", ""))
    with psycopg.connect(host=e["PGHOST"], port=e["PGPORT"], user=e["PGUSER"],
                         password=e["PGPASSWORD"], dbname=e["PGDATABASE"],
                         sslmode=e["PGSSLMODE"], connect_timeout=20) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        conn.execute("SET LOCAL statement_timeout='60s'")
        data = conn.execute(SQL.read_text()).fetchone()[0]
        telemetry = {}
        # Savepoints isolate optional telemetry failures from the encrypted report.
        try:
            with conn.transaction():
                count, maximum = conn.execute("""
                    SELECT count(*) FILTER (WHERE backend_type = 'client backend'),
                           current_setting('max_connections')::int
                    FROM pg_stat_activity
                """).fetchone()
            telemetry["connections"] = {"observed": count, "maximum": maximum}
        except psycopg.Error:
            pass
        try:
            with conn.transaction():
                rows = conn.execute((SQL.parent.parent / "supabase/diagnostics/sync_rpc_metrics.sql").read_text()).fetchall()
            telemetry["rpc"] = [{"operation": op, "calls": int(calls),
                                 "avg_ms": float(avg)} for op, calls, _, avg in rows
                                if avg is not None]
        except psycopg.Error:
            pass
        return data, telemetry


def encrypt_report(report, recipient, destination):
    if not re.fullmatch(r"age1[0-9a-z]{30,100}", recipient):
        raise ValueError("invalid age recipient")
    out = Path(destination)
    if out.exists() or out.is_symlink():
        raise ValueError("destination exists")
    fd, partial = tempfile.mkstemp(prefix=".capacity-", suffix=".partial", dir=out.parent)
    try:
        with os.fdopen(fd, "wb") as file:
            result = subprocess.run(["age", "-r", recipient],
                                    input=json.dumps(report, ensure_ascii=False).encode("utf-8"),
                                    stdout=file, stderr=subprocess.DEVNULL,
                                    env={"PATH": os.environ["PATH"]})
            if result.returncode:
                raise ValueError("encryption failed")
        if not Path(partial).stat().st_size:
            raise ValueError("empty ciphertext")
        os.link(partial, out)
    finally:
        Path(partial).unlink(missing_ok=True)


def main():
    try:
        os.umask(0o077)
        if len(sys.argv) != 2:
            raise ValueError("destination required")
        db_limit = limit_from_env("DB_PAYLOAD_ADVISORY_BYTES")
        storage_limit = limit_from_env("STORAGE_ADVISORY_BYTES")
        recipient = os.environ.get("AGE_RECIPIENT", "")
        if not re.fullmatch(r"age1[0-9a-z]{30,100}", recipient):
            raise ValueError("invalid recipient")
        data, telemetry = snapshot()
        report = enrich(data, db_limit, storage_limit)
        health = project_health(
            report, telemetry,
            limit_from_env("PROJECT_DB_REFERENCE_BYTES") or 500_000_000,
            limit_from_env("PROJECT_STORAGE_REFERENCE_BYTES") or 1_000_000_000,
            limit_from_env("RPC_MEAN_WARNING_MS") or 500)
        report["project_health"] = health
        encrypt_report(report, recipient, sys.argv[1])
        level = health["level"]
        if os.environ.get("GITHUB_OUTPUT"):
            with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
                output.write(f"advisory={level}\n")
        if level == "warning":
            print("::warning::Alerta preventivo de capacidade ou cobertura. Consulte o relatório criptografado.")
        print("Relatório de capacidade criptografado. Nenhum dado clínico em logs.")
        return 0
    except Exception:
        print("Falha ao gerar relatório criptografado; consulte configuração e conexão.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
