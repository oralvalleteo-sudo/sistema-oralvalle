"""Isolated candidate for a clinic's external attachment backup.

Not wired into scheduled production backups. Inputs must come from the same
read-only database snapshot; caller must recheck live inventory before publish.
"""
import base64
import hashlib
import re
from uuid import UUID

from backup_storage import BackupError, declared_size, clean_etag

BUCKET = "nexodent-patient-files"
LIMIT = 10 * 1024 * 1024
MAX_MAP_BYTES = 64 * 1024 * 1024
PREFIX = re.compile(r"data:(image/(jpeg|png|gif|webp)|application/pdf|text/plain)(;filename=[a-zA-Z0-9_.-]+)?;base64", re.I)


def collect(clinic_id, rows, refs, objects, fetch):
    """Return verified original data URIs in an independent recovery map.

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
    recovered = {}
    accumulated = 0
    for ref in refs:
        file_id = ref["file_id"]
        digest = ref["sha256"]
        prefix = ref["original_prefix"]
        size = ref["byte_count"]
        row = by_id.get(file_id)
        if (ref.get("clinic_id") != clinic_id or file_id in recovered or not row
            or row.get("slot") != "arquivos" or row.get("kind") != "object"
            or not isinstance(row.get("dados"), dict) or "data" in row["dados"]
            or not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest)
            or not isinstance(prefix, str) or not PREFIX.fullmatch(prefix)
            or type(size) is not int or not 1 <= size <= LIMIT):
            raise BackupError("invalid external attachment")
        accumulated += len(prefix) + 1 + 4 * ((size + 2) // 3)
        if accumulated > MAX_MAP_BYTES:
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
        recovered[file_id] = prefix + "," + base64.b64encode(result).decode("ascii")
    return recovered
