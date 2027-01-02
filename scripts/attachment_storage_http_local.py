"""Experimental HTTP transport; deliberately restricted to the disposable local stack.

No production host, secret, database write, delete, overwrite or resume endpoint.
Retries are orchestrated by stage_copy, with exact roundtrip verification.
"""
import json
import re
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPRedirectHandler
from attachment_storage_stage import MAX_BYTES

BASE="http://127.0.0.1:54321"
BUCKETS={"nexodent-patient-files","nexodent-patient-files-stage"}
PATH=re.compile(r"[0-9a-f-]{36}/[0-9a-f]{64}/[0-9a-f]{64}")

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        raise ValueError("Redirect refused")

class LocalStorage:
    def __init__(self, api_url, api_key, bearer, bucket):
        if api_url.rstrip("/")!=BASE or bucket not in BUCKETS:
            raise ValueError("Only the disposable local stack is supported")
        self.bucket=bucket
        self.api_key=api_key
        self.bearer=bearer
        self.opener=build_opener(NoRedirect())
    def request(self, method, path, content=None, mime=None):
        if not PATH.fullmatch(path):
            raise ValueError("Invalid attachment path")
        endpoint="/storage/v1/object/"
        if method=="GET":
            endpoint+="authenticated/"
        headers={"apikey":self.api_key,"Authorization":"Bearer "+self.bearer,
                 "Accept-Encoding":"identity"}
        if method=="POST":
            headers.update({"Content-Type":mime,"x-upsert":"false"})
        return self.opener.open(Request(BASE+endpoint+self.bucket+"/"+path,
                                data=content,headers=headers,method=method),timeout=45)
    def put_if_absent(self,path,content,mime):
        if len(content)>MAX_BYTES:
            raise ValueError("Above pilot size")
        try:
            with self.request("POST",path,content,mime) as response:
                response.read(65536)
        except HTTPError as exc:
            # Legacy Storage maps duplicate 409 to HTTP 400; never swallow other 400s.
            with exc:
                try:
                    body=json.loads(exc.read(65536))
                except (ValueError,UnicodeError):
                    body={}
                duplicate=exc.code==409 or (exc.code==400 and str(body.get("statusCode"))=="409")
                if not duplicate:
                    raise
    def get(self,path):
        with self.request("GET",path) as response:
            if response.headers.get("Content-Encoding","identity").lower()!="identity":
                raise ValueError("Unexpected encoding")
            content=response.read(MAX_BYTES+1)
            if len(content)>MAX_BYTES:
                raise ValueError("Object above pilot size")
            return content
