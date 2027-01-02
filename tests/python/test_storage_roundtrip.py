"""Synthetic byte-level roundtrip; no clinical data or network."""
import base64
import copy
import hashlib
from pathlib import Path
import random
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
from attachment_storage_plan import split_fixture, restore_fixture


class AttachmentTransportTests(unittest.TestCase):
    def setUp(self):
        self.content = random.Random(42).randbytes(1536 * 1024)
        self.row = {
            "clinic_id": "synthetic-clinic",
            "id": "synthetic-photo",
            "parent_id": "synthetic-patient",
            "slot": "arquivos",
            "kind": "object",
            "dados": {
                "nome": "synthetic.jpg",
                "tipo": "image/jpeg",
                "categoria": "Imagem clínica",
                "photoSha256": hashlib.sha256(self.content).hexdigest(),
                "data": "data:image/jpeg;base64," + base64.b64encode(self.content).decode("ascii"),
            },
        }

    def test_private_object_roundtrip_fixture(self):
        original = copy.deepcopy(self.row)
        content, manifest = split_fixture(self.row)
        self.assertEqual(self.row, original)
        self.assertEqual(content, self.content)
        self.assertNotIn("data", manifest["metadata"]["dados"])
        # A local temporary file simulates an object; not Supabase Storage.
        with tempfile.TemporaryDirectory() as directory:
            obj = Path(directory) / "synthetic-object"
            obj.write_bytes(content)
            self.assertEqual(restore_fixture(obj.read_bytes(), manifest), original)
            obj.write_bytes(b"x" + content[1:])
            with self.assertRaisesRegex(ValueError, "integrity"):
                restore_fixture(obj.read_bytes(), manifest)
        self.assertEqual(len(self.row["dados"]["data"].split(",", 1)[1]), 2097152)
        self.assertEqual(len(content), 1572864)

    def test_protected_document_and_signature_are_not_candidates(self):
        for extra in ({"sha256": "a" * 64}, {"assinaturaTipo": "ICP"}, {"categoria": "Documento assinado"}):
            row = copy.deepcopy(self.row)
            row["dados"].update(extra)
            with self.assertRaisesRegex(ValueError, "protected"):
                split_fixture(row)
        signature = copy.deepcopy(self.row)
        signature["slot"] = "sign"
        with self.assertRaises(ValueError):
            split_fixture(signature)

    def test_invalid_or_corrupted_inline_data_is_not_candidate(self):
        for value in ("data:image/jpeg;base64,?", "data:image/svg+xml;base64,YQ==", "data:image/jpeg;base64,YR=="):
            row = copy.deepcopy(self.row)
            row["dados"]["data"] = value
            with self.assertRaises(ValueError):
                split_fixture(row)
        row = copy.deepcopy(self.row)
        row["dados"]["photoSha256"] = "0" * 64
        with self.assertRaisesRegex(ValueError, "digest mismatch"):
            split_fixture(row)


if __name__ == "__main__":
    unittest.main()
