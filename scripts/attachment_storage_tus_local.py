"""TUS candidate for the disposable local service only. Server-side test transport.
Never store a service credential or upload URL in the browser. No overwrite/delete.
"""
import base64
from urllib.error import HTTPError
from urllib.parse import urljoin,urlsplit
from urllib.request import Request,build_opener
from attachment_storage_http_local import LocalStorage,NoRedirect,BASE
from attachment_storage_stage import MAX_BYTES,object_path
from attachment_storage_plan import split_fixture

ENDPOINT=BASE+"/storage/v1/upload/resumable"
CHUNK=6*1024*1024

def checked_url(value):
    full=urljoin(ENDPOINT+"/",value)
    p=urlsplit(full)
    if p.scheme!="http" or p.netloc!="127.0.0.1:54321" or not p.path.startswith("/storage/v1/upload/resumable/") or p.query or p.fragment or ".." in p.path.split("/"):
        raise ValueError("Untrusted upload URL")
    return full

class LocalTus:
    def __init__(self,api_url,key):
        if api_url.rstrip("/")!=BASE:
            raise ValueError("Local stack required")
        self.key=key
        self.object=LocalStorage(api_url,key,key,"nexodent-patient-files-stage")
        self.opener=build_opener(NoRedirect())
    def call(self,method,url,headers=None,body=None):
        h={"Authorization":"Bearer "+self.key,"apikey":self.key,"Tus-Resumable":"1.0.0","x-upsert":"false"}
        h.update(headers or {})
        return self.opener.open(Request(url,headers=h,data=body,method=method),timeout=60)
    def create(self,path,size,mime):
        metadata={"bucketName":self.object.bucket,"objectName":path,"contentType":mime}
        encoded=",".join(k+" "+base64.b64encode(v.encode()).decode() for k,v in metadata.items())
        with self.call("POST",ENDPOINT,{"Upload-Length":str(size),"Upload-Metadata":encoded},b"") as r:
            if r.status!=201: raise ValueError("Upload creation failed")
            return checked_url(r.headers["Location"])
    def offset(self,url,size):
        with self.call("HEAD",checked_url(url)) as r:
            if r.status not in (200,204) or int(r.headers["Upload-Length"])!=size:
                raise ValueError("Invalid server upload length")
            n=int(r.headers["Upload-Offset"])
            if not 0<=n<=size: raise ValueError("Invalid server offset")
            return n
    def patch(self,url,offset,chunk):
        with self.call("PATCH",checked_url(url),{"Content-Type":"application/offset+octet-stream","Upload-Offset":str(offset)},chunk) as r:
            if r.status!=204 or int(r.headers["Upload-Offset"])!=offset+len(chunk):
                raise ValueError("Unexpected upload acknowledgement")
            return offset+len(chunk)
    def get(self,path):
        return self.object.get(path)

def existing(transport,path,expected):
    import json
    try:
        content=transport.get(path)
    except HTTPError as e:
        with e:
            try: body=json.loads(e.read(65536))
            except (ValueError,UnicodeError): body={}
        if e.code==404 or e.code==400 and str(body.get("statusCode"))=="404":
            return False
        raise
    if content!=expected: raise ValueError("Existing object differs; never overwrite")
    return True

def upload(transport,row,checkpoint=None,persist=lambda state:None):
    content,manifest=split_fixture(row)
    if not 0<len(content)<=MAX_BYTES: raise ValueError("Above pilot size")
    path=object_path(manifest)
    binding={"version":1,"path":path,"sha256":manifest["sha256"],"bytes":len(content)}
    if checkpoint is not None:
        if {k:checkpoint.get(k) for k in binding}!=binding:
            raise ValueError("Checkpoint belongs to another attachment")
        checked_url(checkpoint["url"])
    if existing(transport,path,content):
        return {"path":path,"sha256":manifest["sha256"],"bytes":len(content)}
    if checkpoint is None:
        mime=manifest["original_prefix"].split(";")[0][5:].lower()
        checkpoint={**binding,"url":transport.create(path,len(content),mime)}
        persist(dict(checkpoint)) # durable checkpoint before sending any bytes
    url=checkpoint["url"]
    offset=transport.offset(url,len(content)) # server, not local checkpoint, is authoritative
    while offset<len(content):
        offset=transport.patch(url,offset,content[offset:offset+CHUNK])
        persist({**checkpoint,"offset":offset})
    if not existing(transport,path,content): raise ValueError("Completed object not available")
    return {"path":path,"sha256":manifest["sha256"],"bytes":len(content)}
