-- NexoDent CRM: triagem operacional independente da etapa comercial.
-- Mantém os registros existentes e deriva uma categoria inicial sem alterar stage.
do $$
begin
 if to_regclass('public.nexodent_crm_leads') is null then
  raise notice 'Tabela public.nexodent_crm_leads não encontrada; migration não aplicada.';
  return;
 end if;

 alter table public.nexodent_crm_leads
  add column if not exists triage_status text;

 update public.nexodent_crm_leads
 set triage_status = case
  when coalesce(notes,'') like '%[NEXODENT_NO_CONTACT]%' then 'nao_deseja_contato'
  when stage = 'Fechado' then 'convertido'
  when stage = 'Perdida' then 'perdido'
  when stage = 'Agendado' then 'agendado'
  when stage in ('Orçamento','Avaliado') then 'em_negociacao'
  when coalesce(notes,'') ilike '%não respondeu%' or coalesce(notes,'') ilike '%nao respondeu%' then 'sem_resposta'
  when stage = 'Contatado' then 'primeiro_contato'
  else 'novo'
 end
 where triage_status is null or triage_status not in (
  'novo','primeiro_contato','segundo_contato','terceiro_contato','sem_resposta','em_negociacao','agendado','convertido','realizado','nao_deseja_contato','perdido'
 );

 alter table public.nexodent_crm_leads
  alter column triage_status set default 'novo',
  alter column triage_status set not null,
  alter column created_at set default now();

 if not exists (
  select 1 from pg_constraint
  where conrelid='public.nexodent_crm_leads'::regclass
   and conname='nexodent_crm_leads_triage_status_check'
 ) then
  alter table public.nexodent_crm_leads
   add constraint nexodent_crm_leads_triage_status_check
   check (triage_status in (
    'novo','primeiro_contato','segundo_contato','terceiro_contato','sem_resposta','em_negociacao','agendado','convertido','realizado','nao_deseja_contato','perdido'
   ));
 end if;

 execute 'grant select (triage_status), insert (triage_status), update (triage_status) on public.nexodent_crm_leads to authenticated';

 create index if not exists nexodent_crm_leads_clinic_created_idx
  on public.nexodent_crm_leads (clinic_id, created_at desc);
 create index if not exists nexodent_crm_leads_clinic_triage_idx
  on public.nexodent_crm_leads (clinic_id, triage_status, created_at desc);
end $$;
