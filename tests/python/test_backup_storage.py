import copy
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
from unittest import TestCase
from unittest.mock import patch
import unittest

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
import backup_storage as m


class Response(io.BytesIO):
    status = 200
    def __init__(self, data, etag='"synthetic-etag"'):
        super().__init__(data)
        self.headers = {"Content-Length": str(len(data)), "ETag": etag}


class StorageBackupTests(TestCase):
    def setUp(self):
        self.data = [b"fixture-only: signed PDF bytes" * 100, b"\x00\xff" * 786432]
        self.snapshot = {
            "buckets": [{"id": "nexodent-signed-documents", "public": False}, {"id": "nexodent-patient-files", "public": False}],
            "objects": [
                {"id": "synthetic-" + str(i), "bucket_id": bucket, "name": "clinic synthetic/synthetic file " + str(i),
                 "metadata": {"size": len(data), "eTag": '"synthetic-etag"', "mimetype": "application/octet-stream"},
                 "version": "fixture"}
                for i, (bucket, data) in enumerate(zip(("nexodent-signed-documents", "nexodent-patient-files"), self.data))
            ],
        }

    def fetch(self, obj):
        return Response(self.data[int(obj["id"].split("-")[-1])])

    def archive(self):
        out = io.BytesIO()
        count, size = m.write_archive(out, self.snapshot, self.fetch)
        self.assertEqual((count, size), (2, sum(map(len, self.data))))
        return out.getvalue()

    def test_roundtrip_all_bytes_and_manifest(self):
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp) / "restored"
            result = m.inspect_archive(io.BytesIO(self.archive()), dest)
            self.assertEqual(result, (2, sum(map(len, self.data))))
            for i, data in enumerate(self.data):
                self.assertEqual((dest / f"objects/{i:08d}.bin").read_bytes(), data)
            manifest = json.loads((dest / "manifest.json").read_bytes())
            self.assertEqual(manifest["inventory"], self.snapshot)
            for row, data in zip(manifest["objects"], self.data):
                self.assertEqual(row["sha256"], hashlib.sha256(data).hexdigest())
            with self.assertRaises(m.BackupError):
                m.inspect_archive(io.BytesIO(self.archive()), dest)

    def test_size_and_version_fail_closed(self):
        for fetch in (lambda obj: Response(b"x"), lambda obj: Response(self.data[0], '"other-etag"')):
            with self.assertRaises(m.BackupError):
                m.write_archive(io.BytesIO(), self.snapshot, fetch)

    def test_archive_corruption_is_rejected_and_no_partial_restore(self):
        original = self.archive()
        # Mutate a byte of the first object, not the TAR header.
        index = original.index(self.data[0])
        tampered = original[:index] + b"X" + original[index+1:]
        with tempfile.TemporaryDirectory() as temp:
            dest = Path(temp) / "restored"
            with self.assertRaises(m.BackupError):
                m.inspect_archive(io.BytesIO(tampered), dest)
            self.assertFalse(dest.exists())

    def test_path_encoding_and_credentials(self):
        obj = self.snapshot["objects"][0]
        self.assertTrue(m.object_url(obj).endswith("clinic%20synthetic/synthetic%20file%200"))
        for bad in ("../x", "a/../x", "/absolute", "a//b", "a\\b"):
            with self.assertRaises(m.BackupError):
                m.object_url(dict(obj, name=bad))
        key = "sb_secret_" + "syntheticnotreal" * 3
        self.assertEqual(m.headers(key)["apikey"], key)
        self.assertNotIn("Authorization", m.headers(key))
        for bad in ("", "sb_publishable_" + "x"*30, "sb_secret_x\nmalicious"):
            with self.assertRaises(m.BackupError):
                m.headers(bad)
        with self.assertRaises(m.BackupError):
            m.NoRedirect().redirect_request(None, None, 302, "", {}, "https://other.invalid")

    def test_inventory_fingerprint_detects_change(self):
        new = copy.deepcopy(self.snapshot)
        new["objects"][0]["version"] = "new"
        self.assertNotEqual(m.fingerprint(new), m.fingerprint(self.snapshot))
        self.assertEqual(m.fingerprint(copy.deepcopy(self.snapshot)), m.fingerprint(self.snapshot))

    def test_empty_bucket_manifest(self):
        fixture = {"buckets": [{"id": "empty", "public": False}], "objects": []}
        out = io.BytesIO()
        self.assertEqual(m.write_archive(out, fixture, lambda _: self.fail("unexpected fetch")), (0,0))
        self.assertEqual(m.inspect_archive(io.BytesIO(out.getvalue())), (0,0))

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "age integration requires age")
    def test_age_encrypted_roundtrip_and_changed_inventory_not_published(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            identity = root / "test.key"
            subprocess.run(["age-keygen", "-o", str(identity)], stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, check=True)
            recipient = subprocess.check_output(["age-keygen", "-y", str(identity)], text=True).strip()
            out = root / "backup.tar.age"
            result = m.encrypt_snapshot(out, recipient, self.snapshot, self.fetch, lambda: True)
            self.assertEqual(result, (2, sum(map(len,self.data))))
            self.assertNotIn(self.data[0], out.read_bytes())
            decrypted = subprocess.check_output(["age", "-d", "-i", str(identity), str(out)])
            self.assertEqual(m.inspect_archive(io.BytesIO(decrypted),root/"restore"), result)
            self.assertEqual((root/"restore"/"objects/00000001.bin").read_bytes(),self.data[1])
            rejected = root / "rejected.tar.age"
            with self.assertRaises(m.BackupError):
                m.encrypt_snapshot(rejected, recipient, self.snapshot, self.fetch, lambda: False)
            self.assertFalse(rejected.exists())
            self.assertFalse(list(root.glob("*.partial")))


if __name__ == "__main__":
    unittest.main()
