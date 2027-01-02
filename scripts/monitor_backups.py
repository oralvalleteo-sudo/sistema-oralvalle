"""Monitor BACKUP metadata only. No artifact contents, database credentials or patient data."""
from datetime import datetime, timedelta, timezone
import json
import os
import subprocess
import sys

MAX_AGE = timedelta(hours=36)
# UTC fixed schedules: 02:00 and 02:30 Brasília; common grace until 05:00 BRT.
DAILY_DEADLINE_HOUR_UTC = 8
SCHEDULE_HOURS = {"backup-supabase.yml": (5, 0), "backup-clinicas.yml": (5, 30)}
TITLE = "[NexoDent] Alerta automático: backup incompleto"
MARKER = "<!-- nexodent-backup-monitor -->"
WORKFLOWS = {
    "backup-supabase.yml": ("supabase-backup-", "supabase-storage-backup-"),
    "backup-clinicas.yml": ("nexodent-backups-individuais-",),
}


def timestamp(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def evaluate(runs, prefixes, artifacts_for, now):
    """Find latest completed production run; require all artifacts of that run."""
    eligible = [r for r in runs if r.get("head_branch") == "main" and
                r.get("event") in ("schedule", "workflow_dispatch") and
                r.get("status") == "completed"]
    if not eligible:
        return "Nenhuma execução concluída na main."
    run = max(eligible, key=lambda r: (timestamp(r["created_at"]), r["id"]))
    if now - timestamp(run["created_at"]) > MAX_AGE:
        return f"Execução {run['id']}: mais de 36 horas sem concluir um novo backup."
    if run.get("conclusion") != "success":
        return f"Execução {run['id']}: última execução não foi bem-sucedida."
    items = artifacts_for(run["id"])
    for prefix in prefixes:
        matches = [a for a in items if a.get("name") == prefix + str(run["id"])]
        if len(matches) != 1:
            return f"Execução {run['id']}: artefato obrigatório ausente ou duplicado ({prefix})."
        a = matches[0]
        if (a.get("expired") is not False or not isinstance(a.get("size_in_bytes"), int)
                or a["size_in_bytes"] <= 0 or timestamp(a["expires_at"]) <= now):
            return f"Execução {run['id']}: artefato inválido ou expirado ({prefix})."
    return None


def daily_schedule_problem(runs, now, planned_hour, planned_minute):
    """Flag missed/late scheduled backup even when a manual or delayed run is valid.
    GitHub run.updated_at is an approximation of its completion, not a scheduler SLA.
    """
    deadline = now.replace(hour=DAILY_DEADLINE_HOUR_UTC, minute=0, second=0, microsecond=0)
    if now < deadline:
        deadline -= timedelta(days=1)
    planned = deadline.replace(hour=planned_hour, minute=planned_minute)
    next_planned = planned + timedelta(days=1)
    scheduled = [r for r in runs if r.get("head_branch") == "main" and
                 r.get("event") == "schedule" and r.get("status") == "completed" and
                 r.get("conclusion") == "success" and
                 planned <= timestamp(r["created_at"]) < next_planned]
    if not scheduled:
        return "Backup agendado do período não foi concluído até 05h00 (Brasília)."
    if not any(r.get("updated_at") and timestamp(r["updated_at"]) <= deadline for r in scheduled):
        return "Backup agendado do período terminou após 05h00 (Brasília) ou sem horário de conclusão verificável."
    return None


def gh(method, endpoint, fields=None, paginate=False):
    args = ["gh", "api", "--method", method, endpoint]
    if paginate:
        args += ["--paginate", "--slurp"]
    for key, value in (fields or {}).items():
        args += ["-f", f"{key}={value}"]
    result = subprocess.run(args, capture_output=True, text=True, check=True)
    return json.loads(result.stdout)


def monitor():
    repo = os.environ["GITHUB_REPOSITORY"]
    now = datetime.now(timezone.utc)
    problems = []
    for workflow, prefixes in WORKFLOWS.items():
        base = f"repos/{repo}/actions/workflows/{workflow}/runs"
        # Separate event queries avoid burying scheduled runs under arbitrary runs.
        runs = []
        for event in ("schedule", "workflow_dispatch"):
            runs += gh("GET", base, {"branch": "main", "event": event, "per_page": "30"})["workflow_runs"]
        def artifacts(run_id):
            pages = gh("GET", f"repos/{repo}/actions/runs/{run_id}/artifacts",
                       {"per_page": "100"}, paginate=True)
            return [a for page in pages for a in page["artifacts"]]
        problem = evaluate(runs, prefixes, artifacts, now)
        if problem:
            problems.append(f"{workflow}: {problem}")
        schedule_problem = daily_schedule_problem(runs, now, *SCHEDULE_HOURS[workflow])
        if schedule_problem:
            problems.append(f"{workflow}: {schedule_problem}")
    issue_pages = gh("GET", f"repos/{repo}/issues",
                     {"state": "open", "per_page": "100"}, paginate=True)
    existing = [i for page in issue_pages for i in page
                if i.get("title") == TITLE and MARKER in (i.get("body") or "")
                and i.get("user", {}).get("login") == "github-actions[bot]"
                and "pull_request" not in i]
    body = MARKER + "\n\n" + "\n".join("- " + p for p in problems) + (
        "\n\nConsulte [GitHub Actions](https://github.com/" + repo + "/actions). "
        "O alerta verifica metadados, não descriptografia ou restauração. "
        "Nenhum conteúdo clínico é consultado.")
    if problems:
        if existing:
            if existing[0].get("body") != body:
                gh("PATCH", f"repos/{repo}/issues/{existing[0]['number']}", {"body": body})
        else:
            gh("POST", f"repos/{repo}/issues", {"title": TITLE, "body": body})
        for problem in problems:
            print(problem)
        return 1
    for issue in existing:
        gh("POST", f"repos/{repo}/issues/{issue['number']}/comments",
           {"body": "As duas rotinas voltaram a ter execução recente bem-sucedida e artefatos válidos. Isso não comprova restauração."})
        gh("PATCH", f"repos/{repo}/issues/{issue['number']}", {"state": "closed"})
    print("Backups recentes e artefatos obrigatórios presentes nas duas rotinas.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(monitor())
    except Exception:
        print("Falha ao consultar metadados ou emitir alerta no GitHub; verifique a execução do monitor.", file=sys.stderr)
        sys.exit(2)
