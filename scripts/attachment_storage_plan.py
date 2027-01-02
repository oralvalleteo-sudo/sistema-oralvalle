"""Lossless attachment transport prototype; NOT a production migration.

Pure functions only. Does not connect to a database, store objects, delete rows,
or assert that a supplied image/PDF is medically valid. Only ordinary attachments
from the arquivos slot are eligible; signed or integrity-protected files remain
untouched. Future migration needs private Storage policies and verified backups.
"""
import base64
import binascii
import copy
import hashlib
import hmac
import re

DATA_PREFIX = re.compile(
    r"^data:(image/(?:jpeg|png|gif|webp)|application/pdf|text/plain)"
    r"(?:;filename=[a-zA-Z0-9_.-]+)?;base64$",
    re.IGNORECASE,
)


def split_fixture(row):
    """Return object bytes and manifest; keep original row untouched."""
    if row.get("slot") != "arquivos" or row.get("kind") != "object":
        raise ValueError("not an ordinary attachment")
    data = row.get("dados")
    if not isinstance(data, dict):
        raise ValueError("invalid attachment")
    if (data.get("assinaturaTipo") or data.get("sha256") or
            re.search("assinad", str(data.get("categoria") or ""), re.IGNORECASE)):
        raise ValueError("protected document; do not migrate automatically")
    source = data.get("data")
    if not isinstance(source, str) or "," not in source:
        raise ValueError("not an inline attachment")
    prefix, encoded = source.split(",", 1)
    if not DATA_PREFIX.fullmatch(prefix):
        raise ValueError("unsupported attachment data URL")
    try:
        content = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error) as exc:
        raise ValueError("invalid base64") from exc
    if not content or base64.b64encode(content).decode("ascii") != encoded:
        raise ValueError("empty or noncanonical base64; leave untouched")
    digest = hashlib.sha256(content).hexdigest()
    photo_digest = data.get("photoSha256")
    if photo_digest and not hmac.compare_digest(str(photo_digest).lower(), digest):
        raise ValueError("existing photo digest mismatch; leave untouched")
    metadata = copy.deepcopy(row)
    del metadata["dados"]["data"]
    return content, {
        "version": 1,
        "original_prefix": prefix,
        "sha256": digest,
        "bytes": len(content),
        "metadata": metadata,
    }


def restore_fixture(content, manifest):
    """Rebuild the precise inline row after verifying the stored object."""
    if manifest.get("version") != 1:
        raise ValueError("unknown manifest version")
    if len(content) != manifest.get("bytes") or not hmac.compare_digest(
        hashlib.sha256(content).hexdigest(), manifest.get("sha256", "")
    ):
        raise ValueError("stored bytes failed integrity verification")
    row = copy.deepcopy(manifest["metadata"])
    prefix = manifest["original_prefix"]
    if not DATA_PREFIX.fullmatch(prefix) or "data" in row["dados"]:
        raise ValueError("invalid manifest")
    row["dados"]["data"] = prefix + "," + base64.b64encode(content).decode("ascii")
    return row
