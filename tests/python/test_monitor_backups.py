from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).parents[2] / "scripts"))
from monitor_backups import evaluate, daily_schedule_problem


class BackupMonitorTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2027, 1, 2, 12, tzinfo=timezone.utc)
        self.run = {"id": 42, "head_branch": "main", "event": "schedule", "status": "completed",
                    "conclusion": "success", "created_at": (self.now - timedelta(hours=12)).isoformat()}
        self.prefixes = ("db-", "storage-")
        self.items = [dict(name=p+"42", expired=False, size_in_bytes=1024,
                           expires_at=(self.now+timedelta(days=20)).isoformat()) for p in self.prefixes]

    def result(self, runs=None):
        return evaluate([self.run] if runs is None else runs, self.prefixes, lambda _: self.items, self.now)

    def test_daily_deadline(self):
        scheduled = dict(self.run, created_at="2027-01-02T05:00:00Z", updated_at="2027-01-02T05:04:00Z")
        self.assertIsNone(daily_schedule_problem([scheduled], self.now, 5, 0))
        late = dict(scheduled, created_at="2027-01-02T11:50:21Z", updated_at="2027-01-02T11:52:06Z")
        self.assertIn("após", daily_schedule_problem([late], self.now, 5, 0))
        self.assertIn("não foi concluído", daily_schedule_problem([dict(scheduled,event="workflow_dispatch")], self.now, 5, 0))
        self.assertIn("não foi concluído", daily_schedule_problem([dict(scheduled,status="in_progress")], self.now, 5, 0))

    def test_before_daily_deadline_uses_previous_day(self):
        now=self.now.replace(hour=6)
        current=dict(self.run,created_at="2027-01-02T05:30:00Z",updated_at="2027-01-02T05:31:00Z")
        previous=dict(self.run,created_at="2027-01-01T05:30:00Z",updated_at="2027-01-01T05:31:00Z")
        self.assertIsNone(daily_schedule_problem([current,previous],now,5,30))
        self.assertIn("não foi concluído",daily_schedule_problem([current],now,5,30))

    def test_healthy(self):
        self.assertIsNone(self.result())

    def test_missing_and_duplicate(self):
        self.items.pop()
        self.assertIn("ausente", self.result())
        self.items.append(self.items[0])
        self.assertIn("duplicado", self.result())

    def test_expired_zero_and_past_expiration(self):
        for change in ({"expired": True}, {"size_in_bytes": 0}, {"expires_at": self.now.isoformat()}):
            original = self.items[0].copy()
            self.items[0].update(change)
            self.assertIn("inválido", self.result())
            self.items[0] = original

    def test_stale(self):
        self.run["created_at"] = (self.now - timedelta(hours=37)).isoformat()
        self.assertIn("36 horas", self.result())

    def test_latest_failed_even_if_previous_good(self):
        newer = dict(self.run, id=43, conclusion="failure", created_at=self.now.isoformat())
        self.assertIn("não foi bem-sucedida", self.result([self.run, newer]))

    def test_other_branch_and_push_never_count(self):
        self.assertIn("Nenhuma", self.result([dict(self.run, head_branch="feature"), dict(self.run, event="push")]))

    def test_in_progress_does_not_hide_previous_failure_or_expiry(self):
        newer = dict(self.run, id=43, status="in_progress", created_at=self.now.isoformat())
        self.assertIsNone(self.result([self.run, newer]))
        self.run["conclusion"] = "failure"
        self.assertIn("não foi bem-sucedida", self.result([self.run, newer]))

    def test_wrong_run_artifact_not_accepted(self):
        self.items[0]["name"] = "db-41"
        self.assertIn("ausente", self.result())


if __name__ == "__main__":
    unittest.main()
