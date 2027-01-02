"""Isolated candidate for a clinic's external attachment backup.

Not wired into scheduled production backups. Inputs must come from the same
read-only database snapshot; caller must recheck live inventory before publish.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from uuid import UUID

from backup_storage import BackupError, declared_size, clean_etag

BUCKET = "nexodent-patient-files"
LIMIT = 10 * 1024 * 1024
MAX_MAP_BYTES = 64 * 1024 * 1024
PREFIX = re.compile(r"data:(image/(jpeg|png|gif|webp)|application/pdf|text/plain)(;filename=[a-zA-Z0-9_.-]+)?;base64", re.I)


def iter_verified(clinic_id, rows, refs, objects, fetch, *, map_limit=None):
    """Yield verified original data URIs one at a time.

    Only the selected clinic may be present in rows/refs; the Storage inventory
    can be global but only exact expected objects are fetched. No writes.
    """
    if str(UUID(clinic_id)) != clinic_id:
        raise BackupError("invalid clinic")
    by_id = {}
    for row in rows:
        if row.get("clinic_id") != clinic_id or row["id"] in by_id:
            raise BackupError("invalid clinic row scope")
        by_id[row["id"]] = row
    by_path = {}
    for obj in objects:
        if obj.get("bucket_id") == BUCKET:
            path = obj["name"]
            if path in by_path:
                raise BackupError("duplicate object")
            by_path[path] = obj
    seen = set()
    accumulated = 0
    for ref in refs:
        file_id = ref["file_id"]
        digest = ref["sha256"]
        prefix = ref["original_prefix"]
        size = ref["byte_count"]
        row = by_id.get(file_id)
        if (ref.get("clinic_id") != clinic_id or file_id in seen or not row
            or row.get("slot") != "arquivos" or row.get("kind") != "object"
            or not isinstance(row.get("dados"), dict) or "data" in row["dados"]
            or not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest)
            or not isinstance(prefix, str) or not PREFIX.fullmatch(prefix)
            or type(size) is not int or not 1 <= size <= LIMIT):
            raise BackupError("invalid external attachment")
        accumulated += len(prefix) + 1 + 4 * ((size + 2) // 3)
        if map_limit is not None and accumulated > map_limit:
            raise BackupError("clinic requires streaming attachment recovery")
        dados = row["dados"]
        if (dados.get("assinaturaTipo") or dados.get("sha256")
            or "assinad" in str(dados.get("categoria", "")).lower()
            or (dados.get("photoSha256") and str(dados["photoSha256"]).lower() != digest)):
            raise BackupError("protected attachment or hash mismatch")
        path = f"{clinic_id}/{hashlib.sha256(file_id.encode()).hexdigest()}/{digest}"
        obj = by_path.get(path)
        if (ref["object_path"] != path or not obj or not ref.get("storage_version")
            or obj.get("version") != ref["storage_version"] or declared_size(obj) != size):
            raise BackupError("object identity/version mismatch")
        with fetch(obj) as response:
            if (getattr(response, "status", 200) != 200
                or response.headers.get("Content-Encoding", "identity").lower() != "identity"):
                raise BackupError("download failed")
            length = response.headers.get("Content-Length")
            expected = clean_etag(obj["metadata"].get("eTag") or obj["metadata"].get("etag"))
            if ((length is not None and int(length) != size)
                or (expected and expected != clean_etag(response.headers.get("ETag")))):
                raise BackupError("response metadata mismatch")
            result = bytearray()
            while chunk := response.read(min(1024 * 1024, size + 1 - len(result))):
                result.extend(chunk)
                if len(result) > size:
                    raise BackupError("oversized attachment")
            if len(result) != size or hashlib.sha256(result).hexdigest() != digest:
                raise BackupError("attachment integrity failure")
        seen.add(file_id)
        yield file_id, prefix + "," + base64.b64encode(result).decode("ascii")


def collect(clinic_id, rows, refs, objects, fetch):
    return dict(iter_verified(clinic_id, rows, refs, objects, fetch, map_limit=MAX_MAP_BYTES))


FORMAT = "nexodent-clinic-external-attachments-v2"
MAX_LINE = 4 * ((LIMIT + 2) // 3) + 131072


def line(value):
    data = json.dumps(value, ensure_ascii=True, sort_keys=True, separators=(",", ":")).encode() + b"\n"
    if len(data) > MAX_LINE:
        raise BackupError("archive record too large")
    return data


def write_stream(output, clinic_id, rows, refs, objects, fetch):
    """Plaintext stream intended only for age stdin; one bounded object at a time."""
    header = line({"format":FORMAT,"clinic_id":clinic_id})
    output.write(header)
    digest = hashlib.sha256(header)
    count = 0
    for file_id, data in iter_verified(clinic_id, rows, refs, objects, fetch):
        record = line({"id":file_id,"data":data})
        output.write(record)
        digest.update(record)
        count += 1
    output.write(line({"count":count,"sha256":digest.hexdigest()}))
    return count


def verify_stream(source, clinic_id, refs):
    """Verify complete archive against independently supplied DB references; no writes."""
    if str(UUID(clinic_id)) != clinic_id:
        raise BackupError("invalid clinic")
    expected = {}
    for ref in refs:
        if ref.get("clinic_id") != clinic_id or ref["file_id"] in expected:
            raise BackupError("invalid reference scope")
        expected[ref["file_id"]] = ref
    def read():
        value = source.readline(MAX_LINE + 1)
        if not value or len(value) > MAX_LINE or not value.endswith(b"\n"):
            raise BackupError("incomplete or oversized archive record")
        try:
            obj = json.loads(value)
        except (ValueError, UnicodeError) as exc:
            raise BackupError("invalid archive record") from exc
        if not isinstance(obj,dict) or line(obj) != value:
            raise BackupError("noncanonical archive record")
        return value,obj
    raw, header = read()
    if header != {"format":FORMAT,"clinic_id":clinic_id}:
        raise BackupError("incorrect clinic or format")
    digest=hashlib.sha256(raw)
    seen=set()
    while True:
        raw, record=read()
        if set(record)=={"count","sha256"}:
            if (type(record["count"]) is not int or record["count"]!=len(seen)
                or record["sha256"]!=digest.hexdigest() or seen!=set(expected)
                or source.read(1)):
                raise BackupError("incomplete archive or wrong inventory")
            return len(seen)
        if set(record)!={"id","data"} or not isinstance(record["id"],str) or not isinstance(record["data"],str):
            raise BackupError("invalid archive attachment")
        fid=record["id"]
        if fid in seen or fid not in expected:
            raise BackupError("unexpected archive attachment")
        ref=expected[fid]
        prefix,sep,encoded=record["data"].partition(",")
        if not sep or not PREFIX.fullmatch(prefix) or prefix!=ref["original_prefix"]:
            raise BackupError("invalid archive prefix")
        try:
            binary=base64.b64decode(encoded,validate=True)
        except (ValueError,TypeError) as exc:
            raise BackupError("invalid archive base64") from exc
        if (not 1<=len(binary)<=LIMIT or len(binary)!=ref["byte_count"]
            or hashlib.sha256(binary).hexdigest()!=ref["sha256"]
            or base64.b64encode(binary).decode("ascii")!=encoded):
            raise BackupError("archive attachment integrity failure")
        seen.add(fid)
        digest.update(raw)


def encrypt_stream(path, recipient, clinic_id, rows, refs, objects, fetch, check_snapshot):
    """Publish only authenticated-age ciphertext after a final inventory check."""
    path=Path(path)
    if path.exists() or path.is_symlink():
        raise BackupError("archive already exists")
    if not isinstance(recipient,str) or not recipient.startswith("age1") or any(c.isspace() for c in recipient):
        raise BackupError("invalid age recipient")
    fd, partial=tempfile.mkstemp(prefix=".clinic-attachment-",suffix=".partial",dir=path.parent)
    try:
        with os.fdopen(fd,"wb") as out:
            proc=subprocess.Popen(["age","-r",recipient],stdin=subprocess.PIPE,stdout=out,
                                  stderr=subprocess.DEVNULL,env={"PATH":os.environ["PATH"]})
            try:
                with proc.stdin as stream:
                    count=write_stream(stream,clinic_id,rows,refs,objects,fetch)
                if proc.wait()!=0:
                    raise BackupError("encryption failed")
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
        if not check_snapshot() or not Path(partial).stat().st_size:
            raise BackupError("inventory changed or empty ciphertext")
        os.link(partial,path)
        return count
    finally:
        Path(partial).unlink(missing_ok=True)
