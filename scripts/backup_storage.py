#!/usr/bin/env python3
"""Read-only, encrypted Storage backup. Never log names, URLs, credentials or bytes."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import quote
from urllib.request import Request, build_opener, HTTPRedirectHandler

from backup_connection import connection_env

PROJECT = "ldfhcaztdnoqjxtflmud"
BASE = f"https://{PROJECT}.supabase.co/storage/v1/object/authenticated/"
FORMAT = "nexodent-storage-backup-v1"
CHUNK = 1024 * 1024
MAX_MANIFEST = 64 * 1024 * 1024


class BackupError(ValueError):
    pass


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def fingerprint(inventory):
    return hashlib.sha256(canonical(inventory)).hexdigest()


def inventory():
    import psycopg
    from psycopg.rows import dict_row
    env = connection_env(os.environ.get("DATABASE_URL", ""), os.environ.get("DATABASE_PASSWORD", ""))
    with psycopg.connect(host=env["PGHOST"], port=env["PGPORT"], user=env["PGUSER"],
                         password=env["PGPASSWORD"], dbname=env["PGDATABASE"],
                         sslmode=env["PGSSLMODE"], connect_timeout=20, row_factory=dict_row) as conn:
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        conn.execute("SET LOCAL statement_timeout='30s'")
        buckets = conn.execute("""SELECT id, name, public, file_size_limit, allowed_mime_types,
                    updated_at::text FROM storage.buckets ORDER BY id""").fetchall()
        objects = conn.execute("""SELECT id::text, bucket_id, name, version, updated_at::text,
                    metadata, user_metadata FROM storage.objects ORDER BY bucket_id,name,id""").fetchall()
    return {"buckets": buckets, "objects": objects}


def headers(key):
    if not isinstance(key, str) or any(c.isspace() for c in key) or len(key) < 20:
        raise BackupError("invalid storage credential")
    # New server key for the gateway. Legacy JWT only as a compatibility fallback.
    if key.startswith("sb_secret_"):
        return {"apikey": key, "Accept-Encoding": "identity", "Cache-Control": "no-cache"}
    if re.fullmatch(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", key):
        return {"apikey": key, "Authorization": "Bearer " + key, "Accept-Encoding": "identity", "Cache-Control": "no-cache"}
    raise BackupError("invalid storage credential")


def object_url(obj):
    bucket, name = obj["bucket_id"], obj["name"]
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", bucket) or bucket in (".", ".."):
        raise BackupError("unsupported bucket")
    if not name or any(p in ("", ".", "..") for p in name.split("/")) or "\\" in name or "\x00" in name:
        raise BackupError("unsupported object path")
    return BASE + quote(bucket, safe="") + "/" + "/".join(quote(p, safe="") for p in name.split("/"))


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, response_headers, newurl):
        raise BackupError("redirect refused")


def fetch_object(obj, key):
    return build_opener(NoRedirect()).open(Request(object_url(obj), headers=headers(key), method="GET"), timeout=60)


def declared_size(obj):
    size = (obj.get("metadata") or {}).get("size")
    if type(size) is not int or size < 0:
        raise BackupError("missing object size")
    return size


def clean_etag(value):
    return str(value or "").strip().strip('"')


def write_archive(output, snapshot, fetch):
    """Stream TAR; only one bounded temporary plaintext object, never a plaintext archive."""
    manifest = {"format": FORMAT, "source_project": PROJECT, "inventory": snapshot,
                "inventory_sha256": fingerprint(snapshot), "objects": []}
    total = 0
    with tarfile.open(fileobj=output, mode="w|") as archive:
        for i, obj in enumerate(snapshot["objects"]):
            size = declared_size(obj)
            entry = f"objects/{i:08d}.bin"
            digest = hashlib.sha256()
            written = 0
            with tempfile.TemporaryFile(mode="w+b") as temporary, fetch(obj) as response:
                if getattr(response, "status", 200) != 200:
                    raise BackupError("download failed")
                if response.headers.get("Content-Encoding", "identity").lower() != "identity":
                    raise BackupError("unexpected content encoding")
                length = response.headers.get("Content-Length")
                if length is not None and int(length) != size:
                    raise BackupError("size mismatch")
                expected = clean_etag(obj["metadata"].get("eTag") or obj["metadata"].get("etag"))
                actual = clean_etag(response.headers.get("ETag"))
                if expected and expected != actual:
                    raise BackupError("object version mismatch")
                while True:
                    chunk = response.read(CHUNK)
                    if not chunk:
                        break
                    written += len(chunk)
                    if written > size:
                        raise BackupError("oversized object")
                    temporary.write(chunk)
                    digest.update(chunk)
                if written != size:
                    raise BackupError("incomplete object")
                temporary.seek(0)
                info = tarfile.TarInfo(entry)
                info.size, info.mode = size, 0o600
                archive.addfile(info, temporary)
            manifest["objects"].append({"member": entry, "bytes": size, "sha256": digest.hexdigest()})
            total += size
        content = canonical(manifest)
        if len(content) > MAX_MANIFEST:
            raise BackupError("manifest too large")
        info = tarfile.TarInfo("manifest.json")
        info.size, info.mode = len(content), 0o600
        archive.addfile(info, io.BytesIO(content))
    return len(manifest["objects"]), total


def inspect_archive(source, restore_dir=None, *, inventory_validator=None):
    """Verify every file. Optional recovery is an empty LOCAL directory only."""
    seen = []
    manifest = None
    root = Path(restore_dir) if restore_dir is not None else None
    if root is not None:
        if root.exists() or root.is_symlink():
            raise BackupError("restore destination must not exist")
        root.mkdir(mode=0o700, parents=False)
        (root / "objects").mkdir(mode=0o700)
    try:
        with tarfile.open(fileobj=source, mode="r|") as archive:
            for item in archive:
                if not item.isfile() or manifest is not None:
                    raise BackupError("unexpected archive member")
                member = archive.extractfile(item)
                if item.name == "manifest.json":
                    if item.size > MAX_MANIFEST:
                        raise BackupError("manifest too large")
                    manifest = json.loads(member.read())
                    continue
                expected_name = f"objects/{len(seen):08d}.bin"
                if item.name != expected_name:
                    raise BackupError("unexpected object path")
                digest, count = hashlib.sha256(), 0
                dest = (root / item.name).open("xb") if root is not None else None
                try:
                    while chunk := member.read(CHUNK):
                        if dest:
                            dest.write(chunk)
                        digest.update(chunk)
                        count += len(chunk)
                finally:
                    if dest:
                        dest.close()
                if count != item.size:
                    raise BackupError("truncated object")
                seen.append({"member": expected_name, "bytes": count, "sha256": digest.hexdigest()})
        # Drain the decryptor to EOF so it can authenticate the last encrypted chunk.
        while tail := source.read(CHUNK):
            if any(tail):
                raise BackupError("unexpected trailing content")
        if not isinstance(manifest, dict) or manifest.get("format") != FORMAT or manifest.get("source_project") != PROJECT:
            raise BackupError("invalid manifest")
        snapshot = manifest["inventory"]
        if fingerprint(snapshot) != manifest["inventory_sha256"] or manifest.get("objects") != seen:
            raise BackupError("integrity mismatch")
        if len(snapshot["objects"]) != len(seen) or any(declared_size(obj) != entry["bytes"] for obj, entry in zip(snapshot["objects"], seen)):
            raise BackupError("inventory mismatch")
        if inventory_validator is not None:
            inventory_validator(snapshot)
        if root is not None:
            with (root / "manifest.json").open("xb") as out:
                out.write(canonical(manifest))
        return len(seen), sum(x["bytes"] for x in seen)
    except BaseException:
        if root is not None:
            shutil.rmtree(root)
        raise


def encrypt_snapshot(path, recipient, snapshot, fetch, check_snapshot):
    """No final ciphertext until all downloads, consistency check and age complete."""
    path = Path(path)
    if path.exists() or path.is_symlink():
        raise BackupError("backup destination already exists")
    fd, partial = tempfile.mkstemp(prefix=".storage-", suffix=".partial", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as outfile:
            # Never forward raw stderr. No database or Storage credentials inherited by age.
            proc = subprocess.Popen(["age", "-r", recipient], stdin=subprocess.PIPE, stdout=outfile,
                                    stderr=subprocess.DEVNULL, env={"PATH": os.environ["PATH"]})
            try:
                with proc.stdin as stream:
                    result = write_archive(stream, snapshot, fetch)
                if proc.wait() != 0:
                    raise BackupError("encryption failed")
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
        if not check_snapshot() or not Path(partial).stat().st_size:
            raise BackupError("inventory changed or empty ciphertext")
        os.link(partial, path)  # atomic, refuses to overwrite a previous backup
        return result
    finally:
        Path(partial).unlink(missing_ok=True)


def main():
    try:
        os.umask(0o077)
        mode = sys.argv[1]
        if mode == "fingerprint":
            print(fingerprint(inventory()))
            return 0
        if mode == "verify" and len(sys.argv) in (2, 3):
            count, size = inspect_archive(sys.stdin.buffer, sys.argv[2] if len(sys.argv) == 3 else None)
            print(f"Verificação concluída: {count} objetos, {size} bytes.")
            return 0
        if mode != "export" or len(sys.argv) != 3:
            raise BackupError("invalid command")
        recipient = os.environ.get("AGE_RECIPIENT", "")
        key = os.environ.get("STORAGE_BACKUP_KEY", "")
        expected = os.environ.get("EXPECTED_STORAGE_FINGERPRINT", "")
        if not recipient.startswith("age1") or not re.fullmatch(r"[0-9a-f]{64}", expected):
            raise BackupError("missing recipient or database inventory fingerprint")
        if not key:
            print("ERRO: configure SUPABASE_STORAGE_BACKUP_KEY no GitHub Actions. Backup do banco permanece separado.", file=sys.stderr)
            return 1
        headers(key)
        snapshot = inventory()
        if fingerprint(snapshot) != expected:
            raise BackupError("storage changed since database backup")
        count, size = encrypt_snapshot(sys.argv[2], recipient, snapshot, lambda obj: fetch_object(obj, key),
                                       lambda: fingerprint(inventory()) == expected)
        print(f"Storage criptografado: {count} objetos, {size} bytes.")
        return 0
    except Exception:
        print("ERRO: backup/verificação do Storage não concluído. Diagnóstico bruto omitido; confira credenciais, integridade, inventário e rede.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
