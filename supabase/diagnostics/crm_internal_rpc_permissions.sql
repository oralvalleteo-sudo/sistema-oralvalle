-- Auditoria 2027-01-01: ACL aplicada em produção e verificada.
-- Este helper é chamado apenas pelos triggers SECURITY DEFINER de orçamento,
-- não por clientes REST. Não muda registros, nem permissões dos triggers.
-- A definição do helper existente não está entre as migrations versionadas.
-- Executar apenas depois de revisar o catálogo, em uma instância que o possua.
begin;
set local lock_timeout = '3s';
revoke execute on function public.nexodent_crm_sync_budget_details(uuid,text)
  from public, anon, authenticated;
commit;

select has_function_privilege('anon','public.nexodent_crm_sync_budget_details(uuid,text)','EXECUTE') as anon,
       has_function_privilege('authenticated','public.nexodent_crm_sync_budget_details(uuid,text)','EXECUTE') as authenticated,
       has_function_privilege('postgres','public.nexodent_crm_sync_budget_details(uuid,text)','EXECUTE') as owner_can_execute,
       has_function_privilege('service_role','public.nexodent_crm_sync_budget_details(uuid,text)','EXECUTE') as service_role;
