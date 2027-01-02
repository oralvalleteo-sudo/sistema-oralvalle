-- Candidate diagnostic: validate in isolated PostgreSQL before applying to production.
-- Retains current RPC signature, paging cursor, authorization, and field redaction.
begin;
create or replace function public.clinic_query_page(
  p_clinic uuid,
  p_revision bigint,
  p_table text,
  p_after text default null,
  p_query text default null,
  p_from date default null,
  p_to date default null,
  p_parent text default null,
  p_limit integer default 50
) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare
  rev bigint;
  item record;
  entity record;
  rows jsonb[] := ARRAY[]::jsonb[];
  slot_access jsonb := '{}'::jsonb;
  slot_level integer;
  checked_slot record;
  patient_full_fields boolean := true;
  search_data jsonb;
  encoded jsonb;
  cursor_id text := p_after;
  scanned integer := 0;
  emitted integer := 0;
  lim integer := least(greatest(coalesce(p_limit,50),1),100);
  more boolean := false;
  q text := nullif(trim(coalesce(p_query,'')), '');
  row_date date;
begin
  if p_revision is null then
    raise exception using errcode='22023', message='REVISION_REQUIRED';
  end if;
  rev := private.read_revision(p_clinic,p_revision);
  select * into entity from private.entity_catalog where table_name=p_table;
  if not found or p_table='patient_files' then
    raise exception using errcode='22023', message='INVALID_QUERY_TABLE';
  end if;
  if p_parent is not null and p_table in ('patients','appointments','dentists','procedures','materials','sales','commission_payments','reminders') then
    raise exception using errcode='22023', message='PARENT_FILTER_NOT_SUPPORTED';
  end if;

  -- Only the fields visible to this user may participate in a patient search.
  if p_table='patients' then
    patient_full_fields := coalesce(least(private.level(p_clinic,'pac'),private.level(p_clinic,'pac.dados'))>=1,false);
  end if;

  for item in execute format(
    'select id,parent_id,slot,position,kind,dados from public.%I
     where clinic_id=$1 and ($2::text is null or id>$2)
       and ($3::text is null or parent_id=$3)
     order by id limit 2001', p_table)
    using p_clinic,p_after,p_parent
  loop
    scanned := scanned + 1;
    if scanned > 2000 then
      more := true;
      exit;
    end if;
    cursor_id := item.id;
    if item.kind <> 'object' then continue; end if;
    -- Cache only within this RPC; no cross-request permission reuse.
    if slot_access ? item.slot then
      slot_level := (slot_access->>item.slot)::integer;
    else
      slot_level := coalesce(private.table_level(p_clinic,p_table,item.slot,false),0);
      slot_access := slot_access || jsonb_build_object(item.slot,slot_level);
    end if;
    if slot_level<1 then continue; end if;

    search_data := case when p_table='patients' and not patient_full_fields
      then jsonb_build_object('nome',item.dados->'nome') else item.dados end;

    if q is not null and not (
      coalesce(search_data->>'nome','') ilike '%'||q||'%' or
      coalesce(search_data->>'cpf','') ilike '%'||q||'%' or
      coalesce(search_data->>'tel','') ilike '%'||q||'%' or
      coalesce(search_data->>'proc','') ilike '%'||q||'%' or
      coalesce(search_data->>'titulo','') ilike '%'||q||'%'
    ) then continue; end if;

    if p_from is not null or p_to is not null then
      begin row_date := nullif(search_data->>'data','')::date;
      exception when others then row_date := null;
      end;
      if p_from is not null and (row_date is null or row_date<p_from) then continue; end if;
      if p_to is not null and (row_date is null or row_date>p_to) then continue; end if;
    end if;

    encoded := private.read_row(p_clinic,p_table,to_jsonb(item),false);
    rows := array_append(rows,encoded);
    emitted := emitted + 1;
    if emitted >= lim then
      more := true;
      exit;
    end if;
  end loop;

  -- Fail closed if any observed permission changed during this request.
  perform private.read_revision(p_clinic,p_revision);
  for checked_slot in select key,value from jsonb_each_text(slot_access) loop
    if coalesce(private.table_level(p_clinic,p_table,checked_slot.key,false),0) <> checked_slot.value::integer then
      raise sqlstate 'PT409' using message='CLOUD_CONFLICT: access changed during read';
    end if;
  end loop;
  if p_table='patients' and patient_full_fields is distinct from
     coalesce(least(private.level(p_clinic,'pac'),private.level(p_clinic,'pac.dados'))>=1,false) then
    raise sqlstate 'PT409' using message='CLOUD_CONFLICT: access changed during read';
  end if;
  return jsonb_build_object('revision',rev::text,'rows',to_jsonb(rows),
    'next',case when more then cursor_id else null end);
end $$;

revoke all on function public.clinic_query_page(uuid,bigint,text,text,text,date,date,text,integer)
  from public,anon,authenticated;
grant execute on function public.clinic_query_page(uuid,bigint,text,text,text,date,date,text,integer)
  to authenticated;

notify pgrst,'reload schema';
commit;
