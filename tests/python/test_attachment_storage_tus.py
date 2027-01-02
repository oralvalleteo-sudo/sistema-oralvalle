"""Synthetic protocol state machine tests, no network."""
import copy
import sys
from pathlib import Path
from urllib.error import HTTPError
import unittest
import uuid
import base64
sys.path.insert(0,str(Path(__file__).parents[2]/"scripts"))
from attachment_storage_tus_local import upload,CHUNK,ENDPOINT

class Fake:
    def __init__(self):
        self.buffer=bytearray();self.create_count=0;self.lost=True;self.final=None
    def get(self,path):
        if self.final is None:raise HTTPError("local",404,"not found",{},None)
        return self.final
    def create(self,path,size,mime):
        self.create_count+=1;self.size=size
        return ENDPOINT+"/opaque"
    def offset(self,url,size):return len(self.buffer)
    def patch(self,url,offset,data):
        assert offset==len(self.buffer)
        self.buffer.extend(data)
        if len(self.buffer)==self.size:self.final=bytes(self.buffer)
        if self.lost:
            self.lost=False
            raise ConnectionResetError
        return len(self.buffer)

class TusTests(unittest.TestCase):
    def setUp(self):
        self.payload=b"x"*(CHUNK+17)
        self.row={"clinic_id":str(uuid.uuid4()),"id":"synthetic","slot":"arquivos","kind":"object","dados":{"data":"data:application/pdf;base64,"+base64.b64encode(self.payload).decode()}}
        self.backend=Fake()
    def test_resume_without_overwrite_or_restarting(self):
        checkpoints=[]
        source=copy.deepcopy(self.row)
        with self.assertRaises(ConnectionResetError):
            upload(self.backend,self.row,persist=checkpoints.append)
        self.assertEqual(len(self.backend.buffer),CHUNK)
        receipt=upload(self.backend,self.row,checkpoints[0],persist=checkpoints.append)
        self.assertEqual(self.backend.final,self.payload)
        self.assertEqual(self.backend.create_count,1)
        self.assertEqual(receipt,upload(self.backend,self.row,checkpoints[0]))
        self.assertEqual(self.row,source)
    def test_mismatch_refused_without_writes(self):
        checkpoints=[]
        with self.assertRaises(ConnectionResetError):
            upload(self.backend,self.row,persist=checkpoints.append)
        bad=dict(checkpoints[0],url="https://other.invalid/secret")
        with self.assertRaises(ValueError):upload(self.backend,self.row,bad)
        bad=dict(checkpoints[0],sha256="wrong")
        with self.assertRaises(ValueError):upload(self.backend,self.row,bad)
        self.backend.final=b"corrupt"
        with self.assertRaises(ValueError):upload(self.backend,self.row,checkpoints[0])
        self.assertEqual(self.backend.create_count,1)
        self.assertEqual(self.backend.final,b"corrupt")
