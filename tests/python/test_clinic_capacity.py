import copy
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
from clinic_capacity_report import SQL, band, enrich, encrypt_report, project_health

class CapacityTests(unittest.TestCase):
    def health(self, db=79, storage=0, unknown=0, telemetry=None):
        src = {"database_physical_bytes": db,
               "storage_unattributed_objects": 0, "storage_unattributed_known_bytes": storage,
               "storage_unattributed_unknown_sizes": unknown, "clinics": []}
        if telemetry is None:
            telemetry = {"connections": {"observed": 1, "maximum": 60},
                         "rpc": [{"operation": "clinic_load", "calls": 20, "avg_ms": 10}]}
        return project_health(enrich(src, None, None), telemetry, 100, 100, 500)

    def test_project_thresholds(self):
        self.assertEqual(self.health()["level"], "ok")
        self.assertEqual(self.health(db=80)["level"], "warning")
        self.assertEqual(self.health(db=95)["level"], "critical")

    def test_storage_lower_bound_and_unknown(self):
        self.assertEqual(self.health(storage=95, unknown=1)["level"], "critical")
        self.assertEqual(self.health(storage=2, unknown=1)["states"]["storage"], "incomplete")

    def test_missing_telemetry_and_slow_rpc(self):
        self.assertEqual(self.health(telemetry={})["level"], "warning")
        telemetry = {"connections": {"observed": 1, "maximum": 60},
                     "rpc": [{"operation": "clinic_load", "calls": 20, "avg_ms": 500},
                             {"operation": "clinic_apply", "calls": 1, "avg_ms": 5000}]}
        self.assertEqual(self.health(telemetry=telemetry)["slow_rpc_operations"], ["clinic_load"])
        self.assertEqual(self.health(telemetry=telemetry)["level"], "warning")

    def test_thresholds(self):
        self.assertEqual(band(79, 100), "below_advisory")
        self.assertEqual(band(80, 100), "warning_advisory")
        self.assertEqual(band(95, 100), "critical_advisory")
        self.assertEqual(band(200, None), "not_configured")
        self.assertEqual(band(0, 100, True), "incomplete")
        with self.assertRaises(ValueError):
            band(-1, 100)

    def test_unassigned_storage_does_not_claim_capacity(self):
        src = {"storage_unattributed_objects": 1, "clinics": [{
            "selected_db_payload_bytes": 70, "attributed_storage_known_bytes": 0,
            "attributed_storage_unknown_sizes": 0}]}
        result = enrich(copy.deepcopy(src), 100, 100)
        self.assertTrue(result["advisory_only"])
        self.assertEqual(result["snapshot"]["clinics"][0]["storage_advisory"], "incomplete")
        self.assertEqual(result["snapshot"]["clinics"][0]["db_payload_advisory"], "below_advisory")

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "age required")
    def test_encryption_and_non_overwrite(self):
        with tempfile.TemporaryDirectory() as directory:
            key = Path(directory) / "synthetic.key"
            out = Path(directory) / "report.json.age"
            subprocess.run(["age-keygen", "-o", str(key)], check=True,
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            recipient = subprocess.check_output(["age-keygen", "-y", str(key)], text=True).strip()
            fixture = {"clinic_name": "synthetic confidential clinic", "bytes": 123}
            encrypt_report(fixture, recipient, out)
            self.assertNotIn(b"synthetic confidential clinic", out.read_bytes())
            recovered = subprocess.check_output(["age", "-d", "-i", str(key), str(out)])
            self.assertEqual(json.loads(recovered), fixture)
            old = out.read_bytes()
            with self.assertRaises(ValueError):
                encrypt_report({"different": True}, recipient, out)
            self.assertEqual(out.read_bytes(), old)
            self.assertFalse(list(Path(directory).glob("*.partial")))

    @unittest.skipUnless(os.environ.get("RUN_CAPACITY_SQL_FIXTURE") == "1", "isolated PostgreSQL required")
    def test_sql_clinic_attribution(self):
        import psycopg
        from psycopg import sql
        a,b,c = ("11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333")
        # Fixed loopback, fixture credentials. Never connect to production.
        with psycopg.connect(host="127.0.0.1",hostaddr="127.0.0.1",port=5432,
                            dbname="capacity_fixture",user="postgres",password="synthetic-capacity-only") as conn:
            conn.execute("create table public.clinics(id uuid primary key,nome text)")
            for name in ["appointments","budget_items","budgets","clinic_settings","commission_payments","dental_plans","dentists","document_models","installments","materials","odontogram_history","patient_anamneses","patient_conditions","patient_evolutions","patient_odontograms","procedure_materials","procedures","receipts","reminders","sales","treatment_materials","treatments","patients"]:
                conn.execute(sql.SQL("create table public.{}(clinic_id uuid,dados jsonb)").format(sql.Identifier(name)))
            conn.execute("create table public.patient_files(clinic_id uuid,dados jsonb)")
            conn.execute("create table public.clinic_members(clinic_id uuid)")
            conn.execute("create table public.nexodent_hof_sessions(clinic_id uuid,payload jsonb)")
            conn.execute("create table public.nexodent_chat_files(clinic_id uuid,content bytea)")
            conn.execute("create table public.nexodent_signature_documents(clinic_id uuid,storage_path text)")
            conn.execute("create schema storage")
            conn.execute("create table storage.objects(id int primary key,bucket_id text,name text,metadata jsonb)")
            for idx,clinic in enumerate((a,b,c)):
                conn.execute("insert into clinics values(%s,%s)",(clinic,"Synthetic "+str(idx)))
            conn.execute("insert into patients values(%s,'{}')",(a,))
            conn.execute("insert into patient_files values(%s,'{\"data\":\"fixture\"}')",(a,))
            conn.execute("insert into clinic_members values(%s),(%s)",(a,b))
            conn.execute("insert into nexodent_signature_documents values(%s,'one'),(%s,'one'),(%s,'two'),(%s,'two'),(%s,'unknown')",(a,a,a,b,b))
            conn.execute("""insert into storage.objects values
                (1,'nexodent-signed-documents','one','{"size":100}'),
                (2,'nexodent-signed-documents','two','{"size":200}'),
                (3,'unrelated','one','{"size":300}'),
                (4,'nexodent-signed-documents','unknown','{}')""")
            result=conn.execute(SQL.read_text()).fetchone()[0]
            rows={x["clinic_id"]:x for x in result["clinics"]}
            self.assertEqual(len(rows),3)
            self.assertEqual(rows[a]["attributed_storage_known_bytes"],100)
            self.assertEqual(rows[a]["attributed_storage_objects"],1)
            self.assertEqual(rows[b]["attributed_storage_unknown_sizes"],1)
            self.assertEqual(rows[c]["selected_db_payload_bytes"],0)
            self.assertEqual(result["storage_unattributed_objects"],2)
            self.assertEqual(result["storage_unattributed_known_bytes"],500)
            self.assertEqual(rows[a]["patient_rows"],1)
            self.assertGreater(rows[a]["selected_db_payload_bytes"],0)

if __name__ == "__main__":
    unittest.main()
