-- Cache the row-independent authenticated identity once per statement. Keep policy names, roles, checks, and isolation.
DO $guard$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nexodent_general_expenses' AND policyname='nx_expense_admin_insert' AND roles=ARRAY['authenticated']::name[] AND cmd='INSERT' AND with_check='(private.is_admin(clinic_id) AND (created_by = auth.uid()))')
 OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nexodent_patient_document_register' AND policyname='nexodent_doc_insert' AND roles=ARRAY['authenticated']::name[] AND cmd='INSERT' AND with_check='(private.nexodent_doc_member(clinic_id) AND (created_by = auth.uid()) AND private.nexodent_doc_patient_exists(clinic_id, patient_id))')
 OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nexodent_lab_payment_events' AND policyname='nx_lab_events_read' AND roles=ARRAY['authenticated']::name[] AND cmd='SELECT' AND regexp_replace(qual,'[[:space:]]+',' ','g')='(EXISTS ( SELECT 1 FROM clinic_members m WHERE ((m.clinic_id = nexodent_lab_payment_events.clinic_id) AND (m.user_id = auth.uid()) AND m.active)))')
 OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='nexodent_lab_settlements' AND policyname='lab_settlements_select' AND roles=ARRAY['authenticated']::name[] AND cmd='SELECT' AND regexp_replace(qual,'[[:space:]]+',' ','g')='(EXISTS ( SELECT 1 FROM clinic_members m WHERE ((m.clinic_id = nexodent_lab_settlements.clinic_id) AND (m.user_id = auth.uid()) AND m.active)))')
 THEN RAISE EXCEPTION 'RLS definitions changed; inspect before optimization'; END IF;
END
$guard$;
ALTER POLICY nx_expense_admin_insert ON public.nexodent_general_expenses WITH CHECK (private.is_admin(clinic_id) AND created_by=(SELECT auth.uid()));
ALTER POLICY nexodent_doc_insert ON public.nexodent_patient_document_register WITH CHECK (private.nexodent_doc_member(clinic_id) AND created_by=(SELECT auth.uid()) AND private.nexodent_doc_patient_exists(clinic_id,patient_id));
ALTER POLICY nx_lab_events_read ON public.nexodent_lab_payment_events USING (EXISTS (SELECT 1 FROM public.clinic_members m WHERE m.clinic_id=nexodent_lab_payment_events.clinic_id AND m.user_id=(SELECT auth.uid()) AND m.active));
ALTER POLICY lab_settlements_select ON public.nexodent_lab_settlements USING (EXISTS (SELECT 1 FROM public.clinic_members m WHERE m.clinic_id=nexodent_lab_settlements.clinic_id AND m.user_id=(SELECT auth.uid()) AND m.active));
