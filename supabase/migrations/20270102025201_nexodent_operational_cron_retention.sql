-- Retention only for successful operational cron history. Never touches clinical tables,
-- audit logs, failed/unfinished jobs, or reminder/chat execution schedules.
-- 5000 per run limits locks and WAL; autovacuum can reuse the space.
DO $migration$
BEGIN
  IF to_regclass('cron.job') IS NULL THEN
    RAISE NOTICE 'pg_cron unavailable; operational retention skipped in this environment';
    RETURN;
  END IF;
  PERFORM cron.schedule('nexodent-cron-history-retention','*/15 * * * *',$cleanup$
WITH expired AS (
  SELECT d.runid
  FROM cron.job_run_details d
  JOIN cron.job j ON j.jobid=d.jobid
  WHERE j.jobname IN ('oralvalle-lembrete-15min','nexodent-chat-push','nexodent-cron-history-retention')
    AND d.status='succeeded'
    AND d.end_time < now()-interval '14 days'
  ORDER BY d.end_time,d.runid
  LIMIT 5000
)
DELETE FROM cron.job_run_details d USING expired e
WHERE d.runid=e.runid AND d.status='succeeded'
  AND d.end_time < now()-interval '14 days';
$cleanup$);
END
$migration$;
