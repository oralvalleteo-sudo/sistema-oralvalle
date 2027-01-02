"""Destructive-transition rehearsal on disposable Supabase ONLY.
Uses synthetic bytes; never loads production credentials or files.
"""
import base64
import copy
import json
import re
import time
from pathlib import Path
import sys
import uuid
from urllib.parse import urlsplit
from urllib.error import HTTPError

import psycopg
from psycopg.types.json import Jsonb

from attachment_storage_plan import restore_fixture
from attachment_storage_stage import stage_copy
from attachment_storage_http_local import LocalStorage, BASE
from audit_attachment_storage_http import ROOT, ACTIVE, seed, api_json, login, row, denied


def must_block(conn, statement, params):
    try:
        conn.execute(statement, params)
    except psycopg.Error as exc:
        assert exc.sqlstate == "55000"
    else:
        raise AssertionError("legacy mutation accepted")


def install_read_protocol(conn):
    # Reuse production-shaped read and permission definitions in the local fixture.
    conn.execute("""
      create table public.clinics(id uuid primary key,revision bigint not null default 0);
      alter table public.patient_files add column parent_id text,add column position integer not null default 0;
      alter table private.entity_catalog add column slots text[] not null default array['arquivos'];
      revoke all on public.clinics from public,anon,authenticated;
    """)
    relational=(ROOT/"supabase/migrations/202610140001_relational_clinics.sql").read_text()
    bounded=(ROOT/"supabase/migrations/202610200002_bounded_clinic_reads.sql").read_text()
    permissions=(ROOT/"tests/fixtures/db/query-performance-permissions.sql").read_text()
    for name,source in (("private.require_member",relational),("private.is_admin",relational),
                        ("private.read_revision",bounded),("public.clinic_load",relational),
                        ("public.clinic_load_start",bounded)):
        match=re.search(r"create(?: or replace)? function "+re.escape(name)+r"\([\s\S]*?\$\$;",source,re.I)
        assert match, name
        sql=match.group()
        if name.startswith("public."):
            private_name="private."+name.split(".")[1]+"_legacy_fixture"
            sql=sql.replace(name,private_name,1)
        conn.execute(sql)
    read_row=re.search(r"CREATE OR REPLACE FUNCTION private\.read_row\([\s\S]*?\$function\$;",permissions)
    assert read_row
    conn.execute(read_row.group())
    conn.execute("revoke all on function private.clinic_load_legacy_fixture(uuid),private.clinic_load_start_legacy_fixture(uuid) from public,anon,authenticated,service_role")
    conn.execute((ROOT/"supabase/diagnostics/attachment_storage_read_protocol_candidate.sql").read_text())
    conn.execute("notify pgrst,'reload schema'")


def rpc(anon,token,name,args):
    return api_json("/rest/v1/rpc/"+name,anon,token,args)


def rpc_error(action, expected):
    try:
        action()
    except HTTPError as exc:
        with exc:
            error=json.loads(exc.read(65536))
        assert error.get("code")==expected, ("unexpected RPC error",error.get("code"),expected)
    else:
        raise AssertionError("RPC unexpectedly succeeded")


def wait_for_rpc(anon,token,clinic):
    for _ in range(30):
        try:
            return rpc(anon,token,"clinic_load_start",{"p_clinic":str(clinic)})
        except HTTPError as exc:
            with exc:
                error=json.loads(exc.read(65536))
            if error.get("code")!="PGRST202":
                raise
            time.sleep(1)
    raise AssertionError("PostgREST did not reload disposable schema")


def main(status):
    config = json.loads(Path(status).read_text())
    assert config["API_URL"].rstrip("/") == BASE
    db = urlsplit(config["DB_URL"])
    assert db.hostname in ("localhost", "127.0.0.1") and db.port == 54322
    service, anon = config["SERVICE_ROLE_KEY"], config["ANON_KEY"]
    api_json("/storage/v1/bucket", service, service,
             {"id": ACTIVE, "name": ACTIVE, "public": False, "file_size_limit": 10485760})
    a, b = uuid.uuid4(), uuid.uuid4()
    uid, token = login(service, anon, "cutover-view@example.invalid")
    other, outsider_token = login(service, anon, "cutover-other@example.invalid")
    backend = LocalStorage(BASE, service, service, ACTIVE)
    viewer = LocalStorage(BASE, anon, token, ACTIVE)
    outsider = LocalStorage(BASE, anon, outsider_token, ACTIVE)
    source = row(a, "ordinary-cutover", b"%PDF-synthetic\n" + bytes(range(256)) * 4096)
    original = copy.deepcopy(source)
    receipt = stage_copy(backend, source)
    manifest = receipt["manifest"]
    path = receipt["path"]
    with psycopg.connect(config["DB_URL"], autocommit=True) as conn:
        seed(conn)
        conn.execute((ROOT / "supabase/diagnostics/attachment_storage_cutover_candidate.sql").read_text())
        install_read_protocol(conn)
        for clinic, user in ((a, uid), (b, other)):
            conn.execute("insert into public.clinics(id) values(%s)",(clinic,))

            conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",
                         (clinic, user, Jsonb({"pac":"view","pac.arquivos":"view"})))
        conn.execute("insert into public.patient_files(clinic_id,id,slot,kind,dados) values(%s,%s,%s,%s,%s)",
                     (a, source["id"], source["slot"], source["kind"], Jsonb(source["dados"])))
        start=wait_for_rpc(anon,token,a)
        assert start["revision"]=="0" and start["attachment_read_protocol"]==1
        def read_chunk(name, rev, actor=token, file_id=source["id"]):
            parts=[]; offset=0
            while offset is not None:
                page=rpc(anon,actor,name,{"p_clinic":str(a),"p_revision":rev,"p_table":"patient_files","p_id":file_id,"p_offset":offset})
                assert page["revision"]==str(rev)
                parts.append(page["text"]);offset=page["next"]
            return json.loads("".join(parts))
        inline=read_chunk("clinic_row_chunk",0)
        assert inline["dados"]==original["dados"] and "external_attachment" not in inline
        # A client-owned field at the same name must never become a top-level pointer.
        forged=copy.deepcopy(source)
        forged["id"]="ordinary-with-forged-pointer"
        forged["dados"]["external_attachment"]={"object_path":"forged"}
        conn.execute("insert into public.patient_files(clinic_id,id,slot,kind,dados) values(%s,%s,%s,%s,%s)",
                     (a,forged["id"],forged["slot"],forged["kind"],Jsonb(forged["dados"])))
        got_forged=read_chunk("clinic_row_chunk_external_v1",0,file_id=forged["id"])
        assert "external_attachment" not in got_forged and got_forged["dados"]==forged["dados"]
        def read_source():
            return conn.execute("select dados from public.patient_files where clinic_id=%s and id=%s",
                                (a, source["id"])).fetchone()[0]
        conn.execute("insert into private.attachment_storage_refs values(%s,%s,%s,%s)",
                     (a, source["id"], manifest["sha256"], path))
        version = conn.execute("select version from storage.objects where bucket_id=%s and name=%s",
                               (ACTIVE, path)).fetchone()[0]
        assert version
        def cutover(expected, ver=version):
            return conn.execute("select private.externalize_attachment_fixture(%s,%s,%s,%s,%s,%s)",
                                (a, source["id"], Jsonb(expected), path, manifest["sha256"], ver)).fetchone()[0]
        def restore(data):
            return conn.execute("select private.restore_attachment_fixture(%s,%s,%s)",
                                (a, source["id"], Jsonb(data))).fetchone()[0]
        assert read_source() == original["dados"]
        assert not cutover({**source["dados"], "nome": "stale"})
        assert not cutover(source["dados"], "stale-version")
        assert read_source() == original["dados"]
        # Verified candidate registration and destructive transition are both local.
        assert restore_fixture(backend.get(path), manifest) == original
        assert cutover(source["dados"])
        assert "data" not in read_source()
        assert read_source() == manifest["metadata"]["dados"]
        assert wait_for_rpc(anon,token,a)["revision"]=="1"
        rpc_error(lambda:read_chunk("clinic_row_chunk",0),"40001")
        rpc_error(lambda:read_chunk("clinic_row_chunk_external_v1",0),"40001")
        rpc_error(lambda:read_chunk("clinic_row_chunk",1),"55000")
        rpc_error(lambda:rpc(anon,token,"clinic_load",{"p_clinic":str(a)}),"55000")
        rpc_error(lambda:read_chunk("clinic_row_chunk_external_v1",1,outsider_token),"42501")
        # A member without the file permission cannot obtain the reference.
        conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",
                     (a,other,Jsonb({"pac":"view"})))
        rpc_error(lambda:read_chunk("clinic_row_chunk_external_v1",1,outsider_token),"42501")
        conn.execute("delete from public.clinic_members where clinic_id=%s and user_id=%s",(a,other))
        # A stale registry version cannot publish a usable reference.
        conn.execute("update private.attachment_externalization_fixture set storage_version='stale-version' where clinic_id=%s and file_id=%s",(a,source["id"]))
        rpc_error(lambda:read_chunk("clinic_row_chunk_external_v1",1),"55000")
        conn.execute("update private.attachment_externalization_fixture set storage_version=%s where clinic_id=%s and file_id=%s",(version,a,source["id"]))
        received=read_chunk("clinic_row_chunk_external_v1",1)
        ref=received["external_attachment"]
        assert received["dados"]==manifest["metadata"]["dados"] and ref=={
            "version":1,"original_prefix":manifest["original_prefix"],"bytes":manifest["bytes"],
            "sha256":manifest["sha256"],"object_path":path}
        prefix, object_path=ref["original_prefix"],ref["object_path"]
        # Reconstruct from the authenticated RPC descriptor + Storage bytes.
        from_registry={**ref,"metadata":{**source,"dados":received["dados"]}}

        reconstructed = restore_fixture(viewer.get(object_path), from_registry)
        assert reconstructed == original
        denied(lambda: outsider.get(object_path))
        denied(lambda: LocalStorage(BASE, anon, anon, ACTIVE).get(object_path))
        must_block(conn, "update public.patient_files set dados=dados||'{\"nome\":\"old-client\"}'::jsonb where clinic_id=%s and id=%s", (a, source["id"]))
        must_block(conn, "delete from public.patient_files where clinic_id=%s and id=%s", (a, source["id"]))
        assert not restore({**reconstructed["dados"], "nome":"wrong metadata"})
        damaged = {**reconstructed["dados"], "data":prefix + "," + base64.b64encode(b"corrupt").decode()}
        assert not restore(damaged)
        assert "data" not in read_source()
        assert restore(reconstructed["dados"])
        assert read_source() == original["dados"]
        assert wait_for_rpc(anon,token,a)["revision"]=="2"
        rpc_error(lambda:read_chunk("clinic_row_chunk_external_v1",1),"40001")
        for api in ("clinic_row_chunk","clinic_row_chunk_external_v1"):
            restored_row=read_chunk(api,2)
            assert restored_row["dados"]==original["dados"] and "external_attachment" not in restored_row
        legacy=rpc(anon,token,"clinic_load",{"p_clinic":str(a)})
        assert any(x["id"]==source["id"] and x["dados"]==original["dados"] for x in legacy["tables"]["patient_files"])
        assert conn.execute("select count(*) from private.attachment_externalization_fixture").fetchone()[0] == 0
        denied(lambda: viewer.get(path))
        assert backend.get(path) == base64.b64decode(original["dados"]["data"].split(",",1)[1])
        # After rollback the ordinary clinical row is mutable again.
        conn.execute("update public.patient_files set dados=dados||'{\"nome\":\"normal-edit\"}'::jsonb where clinic_id=%s and id=%s", (a, source["id"]))
        assert read_source()["nome"] == "normal-edit"
        for role in ("anon", "authenticated", "service_role"):
            for signature in ("private.externalize_attachment_fixture(uuid,text,jsonb,text,text,text)",
                              "private.restore_attachment_fixture(uuid,text,jsonb)"):
                assert not conn.execute("select has_function_privilege(%s,%s,'EXECUTE')", (role,signature)).fetchone()[0]
    print("ATTACHMENT_CUTOVER " + json.dumps({
        "environment":"disposable Supabase synthetic fixture", "stale_source_rejected":True,
        "stale_storage_version_rejected":True,"exact_authorized_reconstruction":True,
        "cross_clinic_denied":True,"anonymous_denied":True,"legacy_update_delete_blocked":True,
        "corrupt_restore_rejected":True,"metadata_mismatch_rejected":True,
        "exact_rollback":True,"object_retained":True,"client_cutover_denied":True, "versioned_rpc_descriptor":True, "stale_revision_denied":True,
        "legacy_partial_export_denied":True, "forged_client_marker_ignored":True, "rollback_revision_updated":True
    }), flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
