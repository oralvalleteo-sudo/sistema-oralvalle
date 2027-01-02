-- Remove direct API execution from trigger-only functions. Preserve all triggers and user-facing RPCs.
DO $guard$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['nexodent_crm_audit_lead_changes','nexodent_crm_budget_change_trigger','nexodent_crm_budget_item_change_trigger','nexodent_lab_posting_match_guard'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      JOIN pg_trigger t ON t.tgfoid=p.oid AND NOT t.tgisinternal
      WHERE n.nspname='public' AND p.proname=target AND p.pronargs=0
        AND p.prorettype='trigger'::regtype AND p.prosecdef
    ) THEN RAISE EXCEPTION 'Unexpected trigger-only function definition: %', target; END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%I() FROM PUBLIC, anon, authenticated',target);
  END LOOP;
END
$guard$;
