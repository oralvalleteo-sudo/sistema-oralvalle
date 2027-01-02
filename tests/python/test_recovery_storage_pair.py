import copy
import sys
from pathlib import Path
import unittest
sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
from recovery_storage_pair import parse_copy, require_match

FIXTURE = (r"""COPY storage.buckets (id, public) FROM stdin;
b1	f
\.
COPY storage.objects (id, bucket_id, name, version, metadata, user_metadata) FROM stdin;
o1	b1	file\tname	fixture	{"size": 5}	\N
\.
""").encode()

class RecoveryPairTests(unittest.TestCase):
    def test_match_and_difference(self):
        parsed = parse_copy(FIXTURE)
        self.assertEqual(parsed["objects"][0]["name"], "file\tname")
        require_match(parsed, copy.deepcopy(parsed))
        for field,val in [("version","changed"),("metadata",{"size":6}),("name","different")]:
            changed = copy.deepcopy(parsed)
            changed["objects"][0][field]=val
            with self.assertRaises(ValueError):
                require_match(parsed,changed)
        changed = copy.deepcopy(parsed)
        changed["buckets"][0]["public"]=True
        with self.assertRaises(ValueError):
            require_match(parsed,changed)
    def test_rejected_missing_duplicate_or_truncated(self):
        for value in (FIXTURE.split(b"COPY storage.objects")[0], FIXTURE[:-4],
                      FIXTURE + b"COPY storage.buckets (id, public) FROM stdin;\n"):
            with self.assertRaises(ValueError):
                parse_copy(value)
        parsed = parse_copy(FIXTURE)
        parsed["objects"].append(parsed["objects"][0])
        with self.assertRaises(ValueError):
            require_match(parsed,parsed)
