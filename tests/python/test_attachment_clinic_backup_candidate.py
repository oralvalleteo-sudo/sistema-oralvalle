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

    def test_stream_roundtrip_complete_and_exact(self):
        from attachment_clinic_backup_candidate import write_stream,verify_stream
        out=io.BytesIO()
        self.assertEqual(write_stream(out,CLINIC,self.rows,self.refs,self.objects,self.fetch),1)
        self.assertEqual(verify_stream(io.BytesIO(out.getvalue()),CLINIC,self.refs),1)
        self.assertEqual(self.calls,[PATH])

    def test_stream_rejects_missing_wrong_clinic_tampered_and_truncated(self):
        from attachment_clinic_backup_candidate import write_stream,verify_stream
        out=io.BytesIO()
        write_stream(out,CLINIC,self.rows,self.refs,self.objects,self.fetch)
        data=out.getvalue()
        for archive,clinic,refs in [(data,OTHER,[]),(data,CLINIC,[]),(data[:-2],CLINIC,self.refs),
                (data+b"extra",CLINIC,self.refs),(data.replace(b"Zml4dHVy",b"YWJjZGVm"),CLINIC,self.refs)]:
            with self.assertRaises(BackupError):
                verify_stream(io.BytesIO(archive),clinic,refs)

    def test_large_clinic_stream_exceeds_map_limit_without_accumulation(self):
        from attachment_clinic_backup_candidate import write_stream
        data=b"x"*(8*1024*1024)
        digest=hashlib.sha256(data).hexdigest()
        rows,refs,objects=[],[],[]
        for i in range(8):
            fid=f"synthetic-{i}"
            path=CLINIC+"/"+hashlib.sha256(fid.encode()).hexdigest()+"/"+digest
            rows.append(dict(self.rows[0],id=fid))
            refs.append(dict(self.refs[0],file_id=fid,object_path=path,sha256=digest,byte_count=len(data)))
            objects.append(dict(self.objects[0],name=path,metadata={"size":len(data),"eTag":"fixture"}))
        class Sink:
            size=0
            def write(self,part):self.size+=len(part)
        sink=Sink()
        self.assertEqual(write_stream(sink,CLINIC,rows,refs,objects,lambda obj:Response(data)),8)
        self.assertGreater(sink.size,64*1024*1024)

    def test_encrypted_stream_and_no_publication_if_inventory_changes(self):
        import shutil,subprocess,tempfile
        from attachment_clinic_backup_candidate import encrypt_stream,verify_stream
        if not shutil.which("age") or not shutil.which("age-keygen"):
            self.skipTest("age unavailable")
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);identity=root/"identity.txt"
            subprocess.run(["age-keygen","-o",str(identity)],check=True,capture_output=True)
            recipient=subprocess.check_output(["age-keygen","-y",str(identity)],text=True).strip()
            good=root/"good.age";bad=root/"bad.age"
            self.assertEqual(encrypt_stream(good,recipient,CLINIC,self.rows,self.refs,self.objects,self.fetch,lambda:True),1)
            plain=subprocess.check_output(["age","-d","-i",str(identity),str(good)])
            self.assertEqual(verify_stream(io.BytesIO(plain),CLINIC,self.refs),1)
            with self.assertRaises(BackupError):
                encrypt_stream(bad,recipient,CLINIC,self.rows,self.refs,self.objects,self.fetch,lambda:False)
            self.assertFalse(bad.exists())
            self.assertEqual(list(root.glob("*.partial")),[])
