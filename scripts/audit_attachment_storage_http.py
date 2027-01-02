"""Real local Supabase API, synthetic data and disposable credentials only."""
import base64
import copy
import hashlib
import json
from pathlib import Path
import re
import sys
import uuid
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, build_opener
import psycopg
from psycopg.types.json import Jsonb
from attachment_storage_stage import stage_copy, MAX_BYTES, object_path
from attachment_storage_plan import split_fixture
from attachment_storage_http_local import LocalStorage, NoRedirect, BASE

ROOT=Path(__file__).resolve().parents[1]
ACTIVE="nexodent-patient-files"
STAGE=ACTIVE+"-stage"

def api_json(path,key,token,data):
    req=Request(BASE+path,data=json.dumps(data).encode(),
        headers={"apikey":key,"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST")
    with build_opener(NoRedirect()).open(req,timeout=45) as response:
        return json.load(response)

def login(service,anon,email):
    password="Synthetic-local-only-987!"
    admin=api_json("/auth/v1/admin/users",service,service,{"email":email,"password":password,"email_confirm":True})
    session=api_json("/auth/v1/token?grant_type=password",anon,anon,{"email":email,"password":password})
    uid=uuid.UUID(admin["id"])
    assert uid==uuid.UUID(session["user"]["id"])
    return uid,session["access_token"]

def seed(conn):
    conn.execute("""
      create schema if not exists private;
      revoke all on schema private from public,anon,authenticated;
      create table public.patient_files(clinic_id uuid not null,id text not null,slot text not null,kind text not null,dados jsonb not null,primary key(clinic_id,id));
      create table public.clinic_members(clinic_id uuid,user_id uuid,perms jsonb,admin boolean not null default false,active boolean not null default true,primary key(clinic_id,user_id));
      alter table public.patient_files enable row level security;
      alter table public.clinic_members enable row level security;
      revoke all on public.patient_files,public.clinic_members from public,anon,authenticated;
      create table private.entity_catalog(table_name text primary key,rule text);
      insert into private.entity_catalog values('patient_files','files');
    """)
    definitions=(ROOT/"tests/fixtures/db/query-performance-permissions.sql").read_text()
    for name in ("permission_level","entity_level","level","table_level"):
        function=re.search(r"CREATE OR REPLACE FUNCTION private\."+name+r"\([\s\S]*?\$function\$;",definitions)
        assert function
        conn.execute(function.group())
    conn.execute((ROOT/"supabase/diagnostics/attachment_storage_rls_candidate.sql").read_text())

def row(clinic,ident,data):
    return {"clinic_id":str(clinic),"id":ident,"slot":"arquivos","kind":"object",
       "dados":{"data":"data:application/pdf;base64,"+base64.b64encode(data).decode(),"nome":"synthetic"}}

def denied(action):
    try: action()
    except HTTPError as exc:
        assert exc.code in (400,401,403,404),("unexpected denial code",exc.code)
        exc.close()
    else: raise AssertionError("Unauthorized action succeeded")

class LostResponse:
    """First upload actually finishes at the server, then the client loses the result."""
    def __init__(self, backend): self.backend=backend
    def put_if_absent(self,*args):
        self.backend.put_if_absent(*args)
        raise ConnectionResetError("synthetic lost response")
    def get(self,path): return self.backend.get(path)

class TruncatedDownload:
    def __init__(self, backend): self.backend=backend
    def put_if_absent(self,*args): self.backend.put_if_absent(*args)
    def get(self,path): return self.backend.get(path)[:-1]

def main(status):
    config=json.loads(Path(status).read_text())
    assert config["API_URL"].rstrip("/")==BASE
    db=urlsplit(config["DB_URL"])
    assert db.hostname in ("127.0.0.1","localhost") and db.port==54322
    service,anon=config["SERVICE_ROLE_KEY"],config["ANON_KEY"]
    for bucket in (ACTIVE,STAGE):
        api_json("/storage/v1/bucket",service,service,{"id":bucket,"name":bucket,"public":False,"file_size_limit":MAX_BYTES})
    a,b=uuid.uuid4(),uuid.uuid4()
    view,view_token=login(service,anon,"view@example.invalid")
    other,other_token=login(service,anon,"other@example.invalid")
    stage=LocalStorage(BASE,service,service,STAGE)
    active=LocalStorage(BASE,service,service,ACTIVE)
    viewer=LocalStorage(BASE,anon,view_token,ACTIVE)
    outsider=LocalStorage(BASE,anon,other_token,ACTIVE)
    guest=LocalStorage(BASE,anon,anon,ACTIVE)
    payload=b"%PDF-synthetic-only\n"+bytes(range(256))*4096
    source=row(a,"ordinary",payload)
    original=copy.deepcopy(source)
    try: stage_copy(LostResponse(stage),source)
    except ConnectionResetError: pass
    else: raise AssertionError("interruption was not simulated")
    receipt=stage_copy(stage,source)
    assert source==original and stage.get(receipt["path"])==payload
    assert stage_copy(stage,source)==receipt
    # Duplicate path with different bytes must never replace the original.
    stage.put_if_absent(receipt["path"],b"wrong","application/pdf")
    assert stage.get(receipt["path"])==payload
    try: stage_copy(TruncatedDownload(stage),source)
    except ValueError: pass
    else: raise AssertionError("truncated read accepted")
    assert stage_copy(stage,source)==receipt and source==original
    # Exact pilot ceiling and oversized local rejection.
    big=row(a,"large",b"x"*MAX_BYTES)
    assert stage.get(stage_copy(stage,big)["path"])==b"x"*MAX_BYTES
    too_big=row(a,"too-large",b"x"*(MAX_BYTES+1))
    try: stage_copy(stage,too_big)
    except ValueError: pass
    else: raise AssertionError("oversized accepted")
    # Publish a verified SYNTHETIC copy and register its matching source.
    live=stage_copy(active,source)
    with psycopg.connect(config["DB_URL"],autocommit=True) as conn:
        seed(conn)
        for clinic,user in ((a,view),(b,other)):
            conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",(clinic,user,Jsonb({"pac":"view","pac.arquivos":"view"})))
        conn.execute("insert into public.patient_files values(%s,%s,%s,%s,%s)",(a,source["id"],source["slot"],source["kind"],Jsonb(source["dados"])))
        # No registration: even same-clinic user must be denied.
        denied(lambda:viewer.get(live["path"]))
        conn.execute("insert into private.attachment_storage_refs values(%s,%s,%s,%s)",(a,source["id"],live["manifest"]["sha256"],live["path"]))
        assert viewer.get(live["path"])==payload
        denied(lambda:outsider.get(live["path"]))
        denied(lambda:guest.get(live["path"]))
        denied(lambda:LocalStorage(BASE,anon,view_token,STAGE).get(receipt["path"]))
        new_path=object_path(split_fixture(row(a,"unauthorized",b"x"))[1])
        denied(lambda:viewer.put_if_absent(new_path,b"x","application/pdf"))
        conn.execute("update public.patient_files set dados=dados||'{\"nome\":\"changed\"}'::jsonb where clinic_id=%s and id=%s",(a,source["id"]))
        denied(lambda:viewer.get(live["path"]))
        assert active.get(live["path"])==payload
    print("STORAGE_HTTP "+json.dumps({"environment":"disposable Supabase local HTTP/Auth/Storage with synthetic data",
      "lost_response_retry":True,"duplicate_no_overwrite":True,"truncated_download_rejected":True,
      "10_MiB_exact_roundtrip":True,"oversized_rejected":True,"unverified_denied":True,
      "authorized_read":True,"cross_clinic_denied":True,"anonymous_denied":True,
      "staging_denied":True,"client_upload_denied":True,"source_change_revokes":True,
      "original_unchanged":True}),flush=True)

if __name__=="__main__":
    main(sys.argv[1])
