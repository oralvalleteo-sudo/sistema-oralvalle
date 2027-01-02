"""Copy-only attachment staging contract. No production adapter or database writes.

Only use with a private, isolated object store. The adapter MUST implement
atomic create-if-absent and never overwrite. Manifests contain clinical
metadata: keep in memory or encrypt before persisting. Never log them.
"""
import hashlib
import re
import uuid

from attachment_storage_plan import split_fixture, restore_fixture

MAX_BYTES = 10 * 1024 * 1024  # conservative pilot ceiling; oversized rows stay inline


def object_path(manifest):
    row = manifest["metadata"]
    clinic = str(uuid.UUID(str(row["clinic_id"])))
    row_id = row["id"]
    if not isinstance(row_id, str) or not row_id or len(row_id) > 1024:
        raise ValueError("invalid attachment identity")
    digest = manifest["sha256"]
    if not isinstance(digest, str) or not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError("invalid digest")
    identity = hashlib.sha256(row_id.encode("utf-8")).hexdigest()
    return f"{clinic}/{identity}/{digest}"


def verify_copy(backend, receipt, expected_row):
    """Reject stale or cross-clinic receipts; verify exact reconstructed row."""
    content, expected_manifest = split_fixture(expected_row)
    expected_path = object_path(expected_manifest)
    if receipt != {"path": expected_path, "manifest": expected_manifest}:
        raise ValueError("receipt does not match source row")
    downloaded = backend.get(expected_path)
    if downloaded != content or restore_fixture(downloaded, expected_manifest) != expected_row:
        raise ValueError("staged object failed roundtrip")
    return True


def stage_copy(backend, row):
    """Copy, retrieve and verify. Never mutate the original row, even on error.

    backend.put_if_absent(path, content, mime) must be atomic and must return
    normally if the path already exists. backend.get(path) returns bytes.
    A failed verification leaves an untrusted object quarantined for review;
    neither automatic overwrites nor automatic deletions are allowed.
    """
    content, manifest = split_fixture(row)
    if len(content) > MAX_BYTES:
        raise ValueError("above pilot size limit; keep inline")
    path = object_path(manifest)
    mime = manifest["original_prefix"].split(";", 1)[0][5:].lower()
    backend.put_if_absent(path, content, mime)
    receipt = {"path": path, "manifest": manifest}
    verify_copy(backend, receipt, row)
    return receipt
