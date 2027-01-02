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


def snapshot():
    import psycopg
    e = connection_env(os.environ.get("DATABASE_URL", ""), os.environ.get("DATABASE_PASSWORD", ""))
    with psycopg.connect(host=e["PGHOST"], port=e["PGPORT"], user=e["PGUSER"],
                         password=e["PGPASSWORD"], dbname=e["PGDATABASE"],
                         sslmode=e["PGSSLMODE"], connect_timeout=20) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        conn.execute("SET LOCAL statement_timeout='60s'")
        return conn.execute(SQL.read_text()).fetchone()[0]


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
        encrypt_report(enrich(snapshot(), db_limit, storage_limit), recipient, sys.argv[1])
        print("Relatório de capacidade criptografado. Nenhum dado clínico em logs.")
        return 0
    except Exception:
        print("Falha ao gerar relatório criptografado; consulte configuração e conexão.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
