"""Synthetic staging contract; no production files or network."""
import base64
import copy
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
from attachment_storage_stage import MAX_BYTES, stage_copy, verify_copy


class MemoryBackend:
    def __init__(self):
        self.objects = {}
        self.writes = 0

    def put_if_absent(self, path, content, mime):
        if path not in self.objects:
            self.objects[path] = content
            self.writes += 1

    def get(self, path):
        return self.objects[path]


class StagingTests(unittest.TestCase):
    def setUp(self):
        self.backend = MemoryBackend()
        self.row = {
            "clinic_id": "11111111-1111-4111-8111-111111111111",
            "id": "synthetic://patient/file",
            "slot": "arquivos",
            "kind": "object",
            "dados": {"data": "data:application/pdf;base64," + base64.b64encode(b"synthetic bytes").decode()},
        }
        self.original = copy.deepcopy(self.row)

    def test_repeated_copy_is_idempotent_and_lossless(self):
        receipt = stage_copy(self.backend, self.row)
        self.assertEqual(stage_copy(self.backend, self.row), receipt)
        self.assertEqual(self.backend.writes, 1)
        self.assertTrue(verify_copy(self.backend, receipt, self.row))
        self.assertNotIn("synthetic", receipt["path"])
        self.assertEqual(self.row, self.original)

    def test_corrupted_object_is_not_overwritten(self):
        receipt = stage_copy(self.backend, self.row)
        self.backend.objects[receipt["path"]] = b"corrupt"
        with self.assertRaises(ValueError):
            stage_copy(self.backend, self.row)
        self.assertEqual(self.backend.objects[receipt["path"]], b"corrupt")
        self.assertEqual(self.row, self.original)
        self.assertEqual(self.backend.writes, 1)

    def test_cross_clinic_receipt_and_stale_metadata_are_rejected(self):
        receipt = stage_copy(self.backend, self.row)
        other = copy.deepcopy(self.row)
        other["clinic_id"] = "22222222-2222-4222-8222-222222222222"
        with self.assertRaises(ValueError):
            verify_copy(self.backend, receipt, other)
        self.assertNotEqual(stage_copy(self.backend, other)["path"], receipt["path"])
        other = copy.deepcopy(self.row)
        other["dados"]["nome"] = "changed"
        with self.assertRaises(ValueError):
            verify_copy(self.backend, receipt, other)

    def test_protected_invalid_and_oversized_rows_are_not_written(self):
        for change in ({"sha256": "protected"}, {"data": "data:image/png;base64,?"}, {"data": "data:image/png;base64," + base64.b64encode(b"x" * (MAX_BYTES + 1)).decode()}):
            row = copy.deepcopy(self.row)
            row["dados"].update(change)
            with self.assertRaises(ValueError):
                stage_copy(self.backend, row)
        self.assertEqual(self.backend.writes, 0)

    def test_invalid_clinic_identity_rejected(self):
        self.row["clinic_id"] = "../another-clinic"
        with self.assertRaises(ValueError):
            stage_copy(self.backend, self.row)
        self.assertEqual(self.backend.writes, 0)

    def test_read_failure_leaves_original_intact(self):
        def fail(path):
            raise OSError("simulated outage")
        self.backend.get = fail
        with self.assertRaises(OSError):
            stage_copy(self.backend, self.row)
        self.assertEqual(self.row, self.original)
        self.assertEqual(self.backend.writes, 1)


if __name__ == "__main__":
    unittest.main()
