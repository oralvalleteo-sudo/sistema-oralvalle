select cron.schedule('nexodent-chat-push','15 seconds',$job$
 select net.http_post(
 url := 'https://ldfhcaztdnoqjxtflmud.supabase.co/functions/v1/nexodent-chat-push',
 headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='oralvalle_push_cron_secret' limit 1)),
 body := '{"mode":"dispatch"}'::jsonb,
 timeout_milliseconds := 120000
 );
$job$);