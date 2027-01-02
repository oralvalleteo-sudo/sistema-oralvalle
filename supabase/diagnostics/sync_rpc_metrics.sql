-- Somente leitura. Agrega contadores sem retornar textos SQL, parâmetros ou dados.
select case
 when query ilike '%clinic_revision_status%' then 'clinic_revision_status'
 when query ilike '%clinic_apply_concurrent%' then 'clinic_apply_concurrent'
 when query ilike '%clinic_apply_offline%' then 'clinic_apply_offline'
 when query ilike '%clinic_apply%' then 'clinic_apply'
 when query ilike '%clinic_load_start%' then 'clinic_load_start'
 when query ilike '%clinic_load_page%' then 'clinic_load_page'
 when query ilike '%clinic_patient_details%' then 'clinic_patient_details'
 when query ilike '%clinic_query_page%' then 'clinic_query_page'
 when query ilike '%clinic_row_chunk%' then 'clinic_row_chunk'
 when query ilike '%clinic_files_page%' then 'clinic_files_page'
 when query ilike '%clinic_load%' then 'clinic_load'
 else 'other' end as operation,
 sum(calls) as calls,
 round(sum(total_exec_time)::numeric,1) as exec_ms,
 round((sum(total_exec_time)/nullif(sum(calls),0))::numeric,2) as avg_ms
from extensions.pg_stat_statements
where query ~* 'clinic_(revision_status|apply|load|patient_details|query_page|row_chunk|files_page)'
group by 1 order by 3 desc;
