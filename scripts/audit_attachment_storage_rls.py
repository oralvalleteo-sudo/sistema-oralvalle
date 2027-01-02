"""Test the candidate authorization in PostgreSQL, not the Storage HTTP API."""
import hashlib
import json
import psycopg
from psycopg.types.json import Jsonb
import audit_capacity as base

BUCKET="nexodent-patient-files"
STAGE=BUCKET+"-stage"
A,B=base.clinic(0),base.clinic(1)
VIEW,OTHER,NOFILES,INACTIVE,EDIT=map(base.user,(0,1,4,8,12))

def path(clinic, ident, digest):
    return f"{clinic}/{hashlib.sha256(ident.encode()).hexdigest()}/{digest}"

def seed():
    base.PATIENTS=2
    base.USERS=16
    base.seed()
    with base.connect() as conn:
        conn.execute((base.ROOT/"tests/fixtures/db/query-performance-permissions.sql").read_text())
        conn.execute("""
            create schema storage;
            create table storage.objects (bucket_id text not null,name text not null, primary key(bucket_id,name));
            alter table storage.objects enable row level security;
            grant usage on schema storage to anon,authenticated;
            grant select, insert, update, delete on storage.objects to anon,authenticated;
            -- Deliberately unsafe legacy permission to verify restrictive guards.
            create policy broad_legacy on storage.objects for all to public using(true) with check(true);
        """)
        conn.execute((base.ROOT/"supabase/diagnostics/attachment_storage_rls_candidate.sql").read_text())
        for uid,c,perms,active in [(VIEW,A,{"pac":"view","pac.arquivos":"view"},True),
              (OTHER,B,{"pac":"view","pac.arquivos":"view"},True),
              (NOFILES,A,{"pac":"view"},True),(INACTIVE,A,{"pac":"view","pac.arquivos":"view"},False),
              (EDIT,A,{"pac":"edit","pac.arquivos":"edit"},True)]:
            conn.execute("update public.clinic_members set perms=%s,active=%s where clinic_id=%s and user_id=%s",(Jsonb(perms),active,c,uid))
        paths={}
        for pos,(c,ident,protected,verified) in enumerate([(A,"a",False,True),(B,"b",False,True),(A,"orphan",False,False),(A,"signed",True,True),(A,"changed",False,True)]):
            digest=hashlib.sha256(ident.encode()).hexdigest()
            p=path(c,ident,digest)
            paths[ident]=p
            contents={"nome":"synthetic","data":"data:text/plain;base64,WA=="}
            if protected: contents["assinaturaTipo"]="signed"
            conn.execute("""insert into public.patient_files(clinic_id,id,parent_id,slot,position,kind,dados)
               values(%s,%s,'patient-00001','arquivos',%s,'object',%s)""",(c,ident,pos,Jsonb(contents)))
            conn.execute("insert into storage.objects values(%s,%s)",(BUCKET,p))
            if verified:
                conn.execute("insert into private.attachment_storage_refs values(%s,%s,%s,%s)",(c,ident,digest,p))
        conn.execute("insert into storage.objects values(%s,%s),('legacy','public-test')",(STAGE,paths["a"]))
        conn.execute("update public.patient_files set dados=dados||'{\"nome\":\"modified\"}'::jsonb where clinic_id=%s and id='changed'",(A,))
        return paths

def auth(conn,uid=None):
    conn.execute("set local role "+("authenticated" if uid is not None else "anon"))
    if uid is not None:
        conn.execute("select set_config('request.jwt.claim.sub',%s,true)",(str(uid),))

def visible(conn,uid):
    with conn.transaction():
        auth(conn,uid)
        return set(conn.execute("select bucket_id,name from storage.objects").fetchall())

def deny_insert(conn,uid,bucket):
    try:
        with conn.transaction():
            auth(conn,uid)
            conn.execute("insert into storage.objects values(%s,'new')",(bucket,))
    except psycopg.errors.InsufficientPrivilege:
        return
    raise AssertionError("Restricted upload allowed")

def main():
    paths=seed()
    legacy={("legacy","public-test")}
    with base.connect() as conn:
        assert visible(conn,VIEW)==legacy|{(BUCKET,paths["a"])}
        assert visible(conn,EDIT)==legacy|{(BUCKET,paths["a"])}
        assert visible(conn,OTHER)==legacy|{(BUCKET,paths["b"])}
        assert visible(conn,NOFILES)==legacy
        assert visible(conn,INACTIVE)==legacy
        assert visible(conn,None)==legacy
        for bucket in (BUCKET,STAGE):
            for uid in (VIEW,EDIT,None):
                deny_insert(conn,uid,bucket)
        with conn.transaction():
            auth(conn,EDIT)
            assert conn.execute("update storage.objects set name='overwrite' where bucket_id=%s",(BUCKET,)).rowcount==0
            assert conn.execute("delete from storage.objects where bucket_id=%s",(BUCKET,)).rowcount==0
        conn.execute("update public.clinic_members set active=false where clinic_id=%s and user_id=%s",(A,EDIT))
        assert visible(conn,EDIT)==legacy
        conn.execute("delete from public.patient_files where clinic_id=%s and id='a'",(A,))
        assert visible(conn,VIEW)==legacy
        assert conn.execute("select count(*) from storage.objects where bucket_id=%s",(BUCKET,)).fetchone()[0]==5
        assert not conn.execute("select has_table_privilege('authenticated','private.attachment_storage_refs','INSERT')").fetchone()[0]
    print("STORAGE_RLS "+json.dumps({"same_clinic":True,"other_clinic_denied":True,"no_file_permission_denied":True,"inactive_and_anonymous_denied":True,"unverified_and_signed_denied":True,"staged_denied":True,"source_change_and_deletion_revoke":True,"client_writes_denied":True,"legacy_bucket_unaffected":True,"object_bytes_not_touched":True,"environment":"synthetic PostgreSQL RLS fixture, not Storage HTTP API"}),flush=True)

if __name__=="__main__":
    main()
