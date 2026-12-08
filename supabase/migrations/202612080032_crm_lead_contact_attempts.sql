-- NexoDent CRM: separa a triagem em 1º, 2º e 3º contato.
-- Compatível com instalações que já aplicaram a migration 202612080031.
do $$
begin
 if to_regclass('public.nexodent_crm_leads') is null then
  raise exception 'Tabela public.nexodent_crm_leads não encontrada; verifique o schema antes de aplicar esta migration.';
 end if;

 alter table public.nexodent_crm_leads
  drop constraint if exists nexodent_crm_leads_triage_status_check;

 alter table public.nexodent_crm_leads
  add constraint nexodent_crm_leads_triage_status_check
  check (triage_status in (
   'novo','primeiro_contato','segundo_contato','terceiro_contato',
   'sem_resposta','em_negociacao','agendado','convertido',
   'realizado','nao_deseja_contato','perdido'
  ));

 create index if not exists nexodent_crm_leads_clinic_triage_idx
  on public.nexodent_crm_leads (clinic_id, triage_status, created_at desc);
end $$;
