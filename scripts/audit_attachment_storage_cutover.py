"""Destructive-transition rehearsal on disposable Supabase ONLY.
Uses synthetic bytes; never loads production credentials or files.
"""
import base64
import copy
import json
from pathlib import Path
import sys
import uuid
from urllib.parse import urlsplit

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
        for clinic, user in ((a, uid), (b, other)):
            conn.execute("insert into public.clinic_members(clinic_id,user_id,perms) values(%s,%s,%s)",
                         (clinic, user, Jsonb({"pac":"view","pac.arquivos":"view"})))
        conn.execute("insert into public.patient_files values(%s,%s,%s,%s,%s)",
                     (a, source["id"], source["slot"], source["kind"], Jsonb(source["dados"])))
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
        registry = conn.execute("select original_prefix,byte_count,sha256,object_path from private.attachment_externalization_fixture where clinic_id=%s and file_id=%s",
                                (a, source["id"])).fetchone()
        prefix, size, digest, object_path = registry
        # Reconstruct from the current metadata + server registry, not a retained inline copy.
        from_registry = {"version": 1, "original_prefix": prefix, "bytes": size, "sha256": digest,
                         "metadata": {**source, "dados": read_source()}}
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
        "exact_rollback":True,"object_retained":True,"client_cutover_denied":True
    }), flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
