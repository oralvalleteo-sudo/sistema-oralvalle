import copy
import hashlib
import io
import sys
from pathlib import Path
from unittest import TestCase
from unittest.mock import patch
sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
from attachment_clinic_backup_candidate import collect, BUCKET
from backup_storage import BackupError

CLINIC = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"
BYTES = b"fixture-only clinical attachment"
DIGEST = hashlib.sha256(BYTES).hexdigest()
FILE = "synthetic-file"
PATH = CLINIC + "/" + hashlib.sha256(FILE.encode()).hexdigest() + "/" + DIGEST

class Response(io.BytesIO):
    status = 200
    def __init__(self, data=BYTES, etag="fixture"):
        super().__init__(data)
        self.headers = {"Content-Length": str(len(data)), "ETag": etag}

class ClinicAttachments(TestCase):
    def setUp(self):
        self.rows = [{"clinic_id":CLINIC,"id":FILE,"slot":"arquivos","kind":"object","dados":{}}]
        self.refs = [{"clinic_id":CLINIC,"file_id":FILE,"sha256":DIGEST,"byte_count":len(BYTES),
                      "original_prefix":"data:application/pdf;base64","object_path":PATH,"storage_version":"v1"}]
        self.objects = [{"bucket_id":BUCKET,"name":PATH,"version":"v1","metadata":{"size":len(BYTES),"eTag":"fixture"}},
                        {"bucket_id":BUCKET,"name":OTHER+"/not-requested","version":"v1","metadata":{"size":1}}]
        self.calls = []
    def fetch(self, obj):
        self.calls.append(obj["name"])
        return Response()
    def collect(self, fetch=None):
        return collect(CLINIC,self.rows,self.refs,self.objects,fetch or self.fetch)
    def test_exact_reconstruction_and_no_other_clinic_download(self):
        import base64
        result = self.collect()
        self.assertEqual(result,{FILE:"data:application/pdf;base64,"+base64.b64encode(BYTES).decode()})
        self.assertEqual(self.calls,[PATH])
        self.assertNotIn("data",self.rows[0]["dados"])
    def test_no_registry_no_download(self):
        self.refs = []
        self.assertEqual(self.collect(),{})
        self.assertEqual(self.calls,[])
    def test_invalid_scope_or_metadata_rejected_before_fetch(self):
        for target,key,value in [(self.refs[0],"clinic_id",OTHER),(self.rows[0],"clinic_id",OTHER),
                (self.refs[0],"object_path",OTHER+"/path"),(self.objects[0],"version","wrong"),
                (self.refs[0],"sha256","0"*64),(self.refs[0],"byte_count",1),
                (self.rows[0],"dados",{"assinaturaTipo":"ICP"}),(self.rows[0],"dados",{"data":"inline"})]:
            with self.subTest(key=key):
                old=copy.deepcopy(target[key]);target[key]=value
                with self.assertRaises(BackupError):self.collect()
                target[key]=old
        self.assertEqual(self.calls,[])
    def test_corrupt_truncated_oversized_or_wrong_etag(self):
        for response in [Response(b"x"*len(BYTES)),Response(BYTES[:-1]),Response(BYTES+b"x"),Response(etag="wrong")]:
            with self.assertRaises(BackupError):
                self.collect(lambda obj: response)
    def test_missing_source_and_duplicate_refs(self):
        self.rows=[]
        with self.assertRaises(BackupError): self.collect()
        self.setUp();self.refs.append(copy.deepcopy(self.refs[0]))
        with self.assertRaises(BackupError): self.collect()

    def test_bounded_map_refuses_oversized_clinic_before_download(self):
        with patch("attachment_clinic_backup_candidate.MAX_MAP_BYTES",10):
            with self.assertRaises(BackupError): self.collect()
        self.assertEqual(self.calls,[])
