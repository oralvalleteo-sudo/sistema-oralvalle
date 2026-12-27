import tomllib
from pathlib import Path
import unittest


class SupabaseConfigTests(unittest.TestCase):
    def test_config_is_valid_toml_and_preserves_function_settings(self):
        with (Path(__file__).parents[2] / 'supabase/config.toml').open('rb') as file:
            config = tomllib.load(file)
        self.assertEqual(config['functions']['nexodent-dentist-invites']['verify_jwt'], False)
