import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from unittest import TestCase
from unittest.mock import Mock
sys.path.insert(0,str(Path(__file__).parents[2]/"scripts"))
from backup_clinic_external import REGISTRY, FIXTURE, references, metadata_for, validate_pair_metadata, check_registry
from backup_storage import BackupError

CID="11111111-1111-4111-8111-111111111111"
REF={"clinic_id":CID,"file_id":"synthetic","object_path":"synthetic/path","sha256":"0"*64,
     "byte_count":1,"original_prefix":"data:application/pdf;base64","storage_version":"v1"}

class ClinicBackup(TestCase):
    def setUp(self):self.payload={"clinic_id":CID,"tables":{REGISTRY:[copy.deepcopy(REF)]}}
    def test_no_registry_backwards_compatible(self):
        self.payload["tables"]={}
        self.assertEqual(validate_pair_metadata(self.payload),[])
    def test_requires_exact_pair_and_inventory(self):
        refs=references(self.payload)
        with self.assertRaises(BackupError):validate_pair_metadata(self.payload)
        self.payload["external_attachment_archive"]=metadata_for(self.payload,refs,f"clinic-{CID}.attachments.age")
        self.assertEqual(validate_pair_metadata(self.payload),refs)
        for field in ("file","count","references_sha256","format"):
            corrupt=copy.deepcopy(self.payload);corrupt["external_attachment_archive"][field]="wrong"
            with self.assertRaises(BackupError):validate_pair_metadata(corrupt)
        self.payload["tables"][REGISTRY][0]["storage_version"]="v2"
        with self.assertRaises(BackupError):validate_pair_metadata(self.payload)
    def test_reject_invalid_scope_duplicates(self):
        self.payload["tables"][REGISTRY].append(copy.deepcopy(REF))
        with self.assertRaises(BackupError):references(self.payload)
        self.payload["tables"][REGISTRY]=[dict(REF,clinic_id="other")]
        with self.assertRaises(BackupError):references(self.payload)
    def test_registry_not_silently_omitted_or_fixture_installed(self):
        def conn(fixture,registry):
            c=Mock()
            c.execute.side_effect=lambda query,args: Mock(**{"fetchone.return_value":(fixture if args==(FIXTURE,) else registry,)})
            return c
        self.assertFalse(check_registry(conn(None,None),[]))
        self.assertTrue(check_registry(conn(None,REGISTRY),[("private","attachment_externalization")]))
        with self.assertRaises(BackupError):check_registry(conn(None,REGISTRY),[])
        with self.assertRaises(BackupError):check_registry(conn(FIXTURE,None),[])
    def test_json_no_plaintext_and_no_overwrite(self):
        if not shutil.which("age") or not shutil.which("age-keygen"):
            self.skipTest("age unavailable")
        from backup_clinics import encrypt_json
        with tempfile.TemporaryDirectory() as t:
            root=Path(t);key=root/"key";dest=root/"snapshot.json.age"
            subprocess.run(["age-keygen","-o",str(key)],check=True,capture_output=True)
            recipient=subprocess.check_output(["age-keygen","-y",str(key)],text=True).strip()
            payload={"clinic":"synthetic","unicode":"odontologia"}
            encrypt_json(payload,dest,recipient)
            self.assertEqual(json.loads(subprocess.check_output(["age","-d","-i",str(key),str(dest)])),payload)
            before=dest.read_bytes()
            with self.assertRaises(ValueError):encrypt_json({"different":1},dest,recipient)
            self.assertEqual(before,dest.read_bytes())
            self.assertEqual({p.name for p in root.iterdir()},{"key","snapshot.json.age"})

    def test_companion_roundtrip_with_snapshot_recheck(self):
        import hashlib,io,os
        from unittest.mock import patch,MagicMock
        from backup_clinic_external import create_companion
        from attachment_clinic_backup_candidate import verify_stream
        if not shutil.which("age") or not shutil.which("age-keygen"):
            self.skipTest("age unavailable")
        data=b"synthetic file"
        sha=hashlib.sha256(data).hexdigest()
        ref=dict(REF,sha256=sha,byte_count=len(data),object_path=CID+"/"+hashlib.sha256(b"synthetic").hexdigest()+"/"+sha)
        self.payload["tables"][REGISTRY]=[ref]
        self.payload["tables"]["public.patient_files"]=[{"clinic_id":CID,"id":"synthetic","slot":"arquivos","kind":"object","dados":{}}]
        obj={"bucket_id":"nexodent-patient-files","name":ref["object_path"],"version":"v1","metadata":{"size":len(data)}}
        class Response(io.BytesIO):
            status=200
            headers={"Content-Length":str(len(data))}
        fresh=MagicMock()
        fresh.__enter__.return_value=fresh
        fresh.execute.return_value.fetchall.return_value=[(ref,)]
        with tempfile.TemporaryDirectory() as t, patch("psycopg.connect",return_value=fresh), patch.dict(os.environ,{"STORAGE_BACKUP_KEY":"synthetic-never-real"}), patch("backup_clinic_external.storage_objects",return_value=[obj]), patch("backup_clinic_external.fetch_object",side_effect=lambda obj,key:Response(data)):
            root=Path(t);identity=root/"identity";dest=root/f"clinic-{CID}.attachments.age"
            subprocess.run(["age-keygen","-o",str(identity)],check=True,capture_output=True)
            recipient=subprocess.check_output(["age-keygen","-y",str(identity)],text=True).strip()
            self.assertEqual(create_companion(None,self.payload,dest,recipient,{}),dest)
            self.assertEqual(validate_pair_metadata(self.payload),[ref])
            stream=subprocess.check_output(["age","-d","-i",str(identity),str(dest)])
            self.assertEqual(verify_stream(io.BytesIO(stream),CID,[ref]),1)
            fresh.execute.return_value.fetchall.return_value=[]
            failed=root/"failed.age"
            with self.assertRaises(BackupError):
                create_companion(None,self.payload,failed,recipient,{})
            self.assertFalse(failed.exists())
