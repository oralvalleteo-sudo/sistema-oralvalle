-- Catálogo somente leitura: não seleciona conteúdo nem identificação de pacientes.
-- Os tamanhos são físicos PostgreSQL; TOAST inclui índices/overhead e não é uma
-- estimativa exata de bytes que serão economizados com Storage.
begin read only;
set local statement_timeout='5s';
select pg_database_size(current_database()) as database_bytes,
       pg_total_relation_size(c.oid) as files_total_bytes,
       pg_relation_size(c.oid) as files_heap_bytes,
       pg_indexes_size(c.oid) as files_indexes_bytes,
       pg_total_relation_size(c.reltoastrelid) as files_toast_bytes,
       s.n_live_tup as live_rows_estimate,
       s.n_dead_tup as dead_rows_estimate,
       current_setting('max_connections') as max_connections
from pg_class c join pg_stat_user_tables s on s.relid=c.oid
where c.oid='public.patient_files'::regclass;
rollback;
