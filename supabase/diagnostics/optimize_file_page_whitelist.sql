-- Experimental whitelist. Validate equality and benchmark before applying to production.
begin;
CREATE OR REPLACE FUNCTION private.read_page(p_clinic uuid, p_revision bigint, p_table text, p_after text, p_parent text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  entity record;
  item record;
  rev bigint;
  rows jsonb := '[]';
  encoded jsonb;
  projected jsonb;
  cursor_id text := p_after;
  scanned integer := 0;
  bytes integer := 0;
  row_bytes integer;
  more boolean := false;
  slot_access jsonb := '{}'::jsonb;
  slot_level integer;
begin
  if p_revision is null then
    raise exception using errcode='22023', message='REVISION_REQUIRED';
  end if;

  rev := private.read_revision(p_clinic, p_revision);
  select * into entity
  from private.entity_catalog
  where table_name = p_table;

  if not found then
    raise exception using errcode='22023', message='INVALID_TABLE';
  end if;

  for item in execute format(
    'select id,parent_id,slot,position,kind,dados from public.%I
     where clinic_id=$1 and ($2::text is null or id>$2)
       and ($3::text is null or parent_id=$3)
     order by id limit 101',
    p_table
  ) using p_clinic, p_after, p_parent loop
    scanned := scanned + 1;
    if scanned > 100 then
      more := true;
      exit;
    end if;

    if slot_access ? item.slot then
      slot_level := (slot_access->>item.slot)::integer;
    else
      slot_level := private.table_level(p_clinic, p_table, item.slot, false);
      slot_access := slot_access || jsonb_build_object(item.slot, slot_level);
    end if;

    if slot_level >= 1 then
      if p_table='patient_files' then
        -- Project before serializing the record; read_row remains the final redactor.
        if item.slot='arquivos' and item.kind='object' and jsonb_typeof(item.dados)='object' then
          select coalesce(jsonb_object_agg(key,value),'{}'::jsonb) into projected
          from jsonb_each(item.dados)
          where key in ('id','nome','tipo','categoria','dataEnvio','sha256','assinaturaTipo',
            'assinadoEm','dentistaNome','dentistaCro','photoSha256','thumb');
        else
          projected := 'null'::jsonb;
        end if;
        encoded := private.read_row(p_clinic,p_table,jsonb_build_object(
          'id',item.id,'parent_id',item.parent_id,'slot',item.slot,
          'position',item.position,'kind',item.kind,'dados',projected),true);
      else
        encoded := private.read_row(p_clinic,p_table,to_jsonb(item),false);
      end if;
      row_bytes := octet_length(encoded::text);
      if bytes + row_bytes > 524288 and jsonb_array_length(rows) > 0 then
        more := true;
        exit;
      end if;
      if row_bytes > 524288 then
        encoded := jsonb_build_object('id', item.id, 'chunked', true);
      end if;
      rows := rows || jsonb_build_array(encoded);
      bytes := bytes + octet_length(encoded::text);
    end if;

    cursor_id := item.id;
  end loop;

  return jsonb_build_object(
    'revision', rev::text,
    'rows', rows,
    'next', case when more then cursor_id else null end
  );
end
$function$;
commit;
