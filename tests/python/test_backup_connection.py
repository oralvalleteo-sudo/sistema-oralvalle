import importlib.util
from pathlib import Path
import unittest
from unittest.mock import MagicMock, patch
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('backup_connection', Path(__file__).parents[2] / 'scripts/backup_connection.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
BASE = 'postgresql://postgres.ldfhcaztdnoqjxtflmud:{}@aws-0-us-east-1.pooler.supabase.com:5432/postgres'


class BackupTests(unittest.TestCase):
    def test_decodes_password_once(self):
        self.assertEqual(m.connection_env(BASE.format('fake%40value%252F'))['PGPASSWORD'], 'fake@value%2F')

    def test_separate_password_needs_no_encoding(self):
        self.assertEqual(m.connection_env(BASE.format('[YOUR-PASSWORD]'), 'fake@/#%value')['PGPASSWORD'], 'fake@/#%value')

    def test_rejects_wrong_destinations_and_ambiguous_uri(self):
        for uri in [BASE.format(''), BASE.format('fake@value'), BASE.format('fake%value'), BASE.format('x').replace('5432', '6543'), BASE.format('x').replace('/postgres', '/wrong'), BASE.format('x').replace('postgres.ldfhcaztdnoqjxtflmud:', 'postgres:')]:
            with self.assertRaises(m.ConnectionError):
                m.connection_env(uri)

    def test_authentication_preflight_uses_safe_options_and_no_queries(self):
        password = 'synthetic-secret@/#%'
        conn = MagicMock()
        driver = SimpleNamespace(connect=MagicMock(return_value=conn))
        with patch.dict(m.sys.modules, {'psycopg': driver}), patch.dict(m.os.environ, {'DATABASE_URL': BASE.format('[YOUR-PASSWORD]'), 'DATABASE_PASSWORD': password}), patch.object(m.sys, 'argv', ['backup_connection.py', '--check-auth']), patch('builtins.print') as output:
            self.assertEqual(m.main(), 0)
        self.assertEqual(driver.connect.call_args.kwargs['password'], password)
        self.assertEqual(driver.connect.call_args.kwargs['sslmode'], 'require')
        conn.__enter__.return_value.execute.assert_not_called()
        conn.__exit__.assert_called_once()
        self.assertNotIn(password, str(output.call_args_list))

    def test_authentication_failure_is_redacted_and_nonzero(self):
        password = 'synthetic-secret@/#%'
        driver = SimpleNamespace(connect=MagicMock(side_effect=RuntimeError('password authentication failed ' + password)))
        with patch.dict(m.sys.modules, {'psycopg': driver}), patch.dict(m.os.environ, {'DATABASE_URL': BASE.format('[YOUR-PASSWORD]'), 'DATABASE_PASSWORD': password}), patch.object(m.sys, 'argv', ['backup_connection.py', '--check-auth']), patch('builtins.print') as output:
            self.assertEqual(m.main(), 1)
        self.assertIn('recusou a autenticação', str(output.call_args_list))
        self.assertNotIn(password, str(output.call_args_list))

    def test_password_never_in_command_or_output(self):
        password = 'synthetic-secret@/#%'
        with patch.dict(m.os.environ, {'DATABASE_URL': BASE.format('[YOUR-PASSWORD]'), 'DATABASE_PASSWORD': password, 'RUNNER_TEMP': '/tmp'}), patch.object(m.sys, 'argv', ['backup_connection.py']), patch.object(m.subprocess, 'run', return_value=SimpleNamespace(returncode=1, stderr='password authentication failed ' + password)) as run, patch('builtins.print') as output:
            self.assertEqual(m.main(), 1)
            self.assertNotIn(password, str(run.call_args.args))
            self.assertEqual(run.call_args.kwargs['env']['PGPASSWORD'], password)
            self.assertNotIn(password, str(output.call_args_list))


if __name__ == '__main__':
    unittest.main()
