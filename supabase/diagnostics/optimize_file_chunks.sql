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
-- Campo separado: sha256 é reservado ao mecanismo de proteção de documentos.
CREATE OR REPLACE FUNCTION private.read_row(p_clinic uuid, p_table text, p_row jsonb, p_metadata boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare contents jsonb:=p_row->'dados';
begin
  if p_table='patients' and p_row->>'kind'='object'
    and least(private.level(p_clinic,'pac'),private.level(p_clinic,'pac.dados'))<1 then
    contents:=contents-array(select jsonb_object_keys(contents) except select unnest(array['id','nome']));
  elsif p_metadata and p_table='patient_files' then
    if p_row->>'slot'='arquivos' and p_row->>'kind'='object' then
      contents:=jsonb_build_object('id',contents->'id','nome',contents->'nome','tipo',contents->'tipo',
        'categoria',contents->'categoria','dataEnvio',contents->'dataEnvio',
        'sha256',contents->'sha256','assinaturaTipo',contents->'assinaturaTipo',
        'assinadoEm',contents->'assinadoEm','dentistaNome',contents->'dentistaNome','dentistaCro',contents->'dentistaCro',
        'photoSha256',case when coalesce(contents->>'tipo','') in ('image/jpeg','image/png','image/webp')
          and (contents->>'photoSha256') ~ '^[a-f0-9]{64} when coalesce(contents->>'tipo','') like 'image/%'
          and length(coalesce(contents->>'thumb','')) between 1 and 32768
          and (contents->>'thumb') ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+
          then contents->'thumb' else null end);
    else contents:='null'::jsonb;
    end if;
  end if;
  return jsonb_set(p_row,'{dados}',contents);
end $function$
 then contents->'photoSha256' else null end,
        'thumb',case when coalesce(contents->>'tipo','') like 'image/%'
          and length(coalesce(contents->>'thumb','')) between 1 and 32768
          and (contents->>'thumb') ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+
          then contents->'thumb' else null end);
    else contents:='null'::jsonb;
    end if;
  end if;
  return jsonb_set(p_row,'{dados}',contents);
end $function$;
COMMIT;
