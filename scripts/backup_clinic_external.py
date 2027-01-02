"""Prepare a clinic backup companion for a future, explicitly versioned registry.

No schema changes. The registry is not installed by this module.
"""
import os
from pathlib import Path
from attachment_clinic_backup_candidate import encrypt_stream, FORMAT
from backup_storage import BackupError, fetch_object, fingerprint

REGISTRY="private.attachment_externalization"
FIXTURE="private.attachment_externalization_fixture"


def references(payload):
    refs=payload["tables"].get(REGISTRY,[])
    if not isinstance(refs,list) or any(not isinstance(r,dict) for r in refs):
        raise BackupError("invalid reference inventory")
    refs=sorted(refs,key=lambda r:r["file_id"])
    ids=[r["file_id"] for r in refs]
    if len(set(ids))!=len(ids) or any(r.get("clinic_id")!=payload["clinic_id"] for r in refs):
        raise BackupError("invalid reference scope")
    return refs


def storage_objects(conn, refs):
    from psycopg.rows import dict_row
    paths=[r["object_path"] for r in refs]
    if len(set(paths))!=len(paths):
        raise BackupError("duplicate reference path")
    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute("""select id::text,bucket_id,name,version,updated_at::text,metadata,user_metadata
            from storage.objects where bucket_id='nexodent-patient-files'
              and name=any(%s::text[]) order by name,id""",(paths,))
        objects=cur.fetchall()
    if len(objects)!=len(paths) or {o["name"] for o in objects}!=set(paths):
        raise BackupError("reference inventory incomplete")
    return objects


def check_registry(conn, scoped_tables):
    if conn.execute("select to_regclass(%s)",(FIXTURE,)).fetchone()[0] is not None:
        raise BackupError("synthetic registry must not exist in production")
    exists=conn.execute("select to_regclass(%s)",(REGISTRY,)).fetchone()[0] is not None
    visible=("private","attachment_externalization") in scoped_tables
    if exists!=visible:
        raise BackupError("external registry not included in clinic backup")
    return exists


def metadata_for(payload, refs, filename):
    return {"format":FORMAT,"file":filename,"count":len(refs),"references_sha256":fingerprint(refs)}


def validate_pair_metadata(payload):
    refs=references(payload)
    companion=payload.get("external_attachment_archive")
    expected_name=f"clinic-{payload['clinic_id']}.attachments.age"
    if not refs:
        if companion is not None:
            raise BackupError("unexpected archive declaration")
        return refs
    if companion!=metadata_for(payload,refs,expected_name):
        raise BackupError("missing or mismatched external archive declaration")
    return refs


def create_companion(conn,payload,output,recipient,connection_options):
    refs=references(payload)
    if not refs:
        return None
    from psycopg import connect
    cid=payload["clinic_id"]
    wanted={r["file_id"] for r in refs}
    rows=[r for r in payload["tables"].get("public.patient_files",[]) if r["id"] in wanted]
    if {r["id"] for r in rows}!=wanted or len(rows)!=len(wanted):
        raise BackupError("external attachment rows missing")
    objects=storage_objects(conn,refs)
    key=os.environ.get("STORAGE_BACKUP_KEY","")
    if not key:
        raise BackupError("storage backup credential missing")
    def consistent():
        with connect(**connection_options,autocommit=True) as fresh:
            with fresh.transaction():
                fresh.execute("set transaction isolation level repeatable read read only")
                fresh.execute("set local statement_timeout='30s'")
                raw=fresh.execute("select to_jsonb(r) from private.attachment_externalization r where clinic_id=%s::uuid order by file_id",(cid,)).fetchall()
                return [r[0] for r in raw]==refs and storage_objects(fresh,refs)==objects
    output=Path(output)
    count=encrypt_stream(output,recipient,cid,rows,refs,objects,lambda obj:fetch_object(obj,key),consistent)
    if count!=len(refs):
        output.unlink(missing_ok=True)
        raise BackupError("external archive count mismatch")
    payload["external_attachment_archive"]=metadata_for(payload,refs,output.name)
    return output
