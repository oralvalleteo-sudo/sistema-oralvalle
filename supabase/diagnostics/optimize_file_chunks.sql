-- Aumenta somente blocos de patient_files de 64 Ki para 256 Ki caracteres.
-- Assinatura, autorização, offset, revisão e conteúdo não mudam.
-- Aplicar em produção somente após os testes de reconstrução/isolamento.
BEGIN;
SET LOCAL lock_timeout = '3s';
CREATE OR REPLACE FUNCTION public.clinic_row_chunk(p_clinic uuid, p_revision bigint, p_table text, p_id text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare rev bigint; item record; serialized text; next_offset integer;
  chunk_size constant integer := case when p_table='patient_files' then 262144 else 65536 end;
begin
  if p_revision is null or p_offset is null or p_offset<0 then
    raise exception using errcode='22023',message='INVALID_CHUNK';
  end if;
  rev:=private.read_revision(p_clinic,p_revision);
  if not exists(select 1 from private.entity_catalog where table_name=p_table) then
    raise exception using errcode='22023',message='INVALID_TABLE';
  end if;
  execute format('select id,parent_id,slot,position,kind,dados from public.%I where clinic_id=$1 and id=$2',p_table)
    into item using p_clinic,p_id;
  if item.id is null or private.table_level(p_clinic,p_table,item.slot,false)<1 then
    raise exception using errcode='42501',message='CLOUD_PERMISSION_DENIED: row unavailable';
  end if;
  serialized:=private.read_row(p_clinic,p_table,to_jsonb(item),false)::text;
  if p_offset>length(serialized) then raise exception using errcode='22023',message='INVALID_CHUNK_OFFSET'; end if;
  next_offset:=least(p_offset+chunk_size,length(serialized));
  return jsonb_build_object('revision',rev::text,'text',substring(serialized from p_offset+1 for chunk_size),
    'next',case when next_offset<length(serialized) then next_offset else null end);
end $function$;
COMMIT;
