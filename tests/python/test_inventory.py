from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[2] / 'scripts'))
from clinic_inventory import inventory, validate


class InventoryTest(unittest.TestCase):
    def setUp(self):
        cid = '11111111-1111-1111-1111-111111111111'
        self.tables = {'public.patients': [{'clinic_id': cid}], 'private.empty': []}
        self.data = dict(format='nexodent-clinic-backup', format_version=1, clinic_id=cid,
                         clinic={'id': cid}, tables=self.tables)
        self.data['row_counts'] = inventory(self.data)

    def test_counts(self):
        self.assertEqual(validate(self.data)['private.empty'], 0)
        self.tables['public.patients'].clear()
        self.assertRaises(ValueError, validate, self.data)

    def test_mixed_clinics(self):
        self.tables['public.patients'][0]['clinic_id'] = 'another'
        self.assertRaises(ValueError, inventory, self.data)

    def test_scope(self):
        self.tables['auth.users'] = []
        self.assertRaises(ValueError, inventory, self.data)

    def test_missing_table(self):
        del self.tables['public.patients']
        self.assertRaises(ValueError, inventory, self.data)

    def test_legacy(self):
        del self.data['row_counts']
        self.assertRaises(ValueError, validate, self.data)
        validate(self.data, require_counts=False)
