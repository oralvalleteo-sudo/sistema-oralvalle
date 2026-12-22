-- Apenas novas ativações. Preserva as datas já gravadas e as permissões da função.
BEGIN;
DO $migration$
DECLARE
  activation regprocedure := 'public.nexodent_activate_approved_trial()'::regprocedure;
  definition text := pg_get_functiondef(activation);
  old_rule text := $old$values(new_clinic,'trial',now(),now()+interval '15 days')$old$;
  new_rule text := $new$values(new_clinic,'trial',now(),now()+interval '7 days')$new$;
BEGIN
  IF strpos(definition, old_rule) > 0 THEN
    EXECUTE replace(definition, old_rule, new_rule);
  ELSIF strpos(definition, new_rule) = 0 THEN
    RAISE EXCEPTION 'Regra de ativação divergente. Revise a função antes de continuar.';
  END IF;
END
$migration$;
COMMIT;
