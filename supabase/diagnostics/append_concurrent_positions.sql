-- Online, explicitly declared pure appends. Never replay offline or alter an existing row.
begin;
create or replace function public.clinic_apply_concurrent_append(
  p_clinic uuid,p_revision bigint,p_changes jsonb,p_expected jsonb,p_append_keys jsonb
) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare rev bigint; item record; row_data jsonb; tok text; group_key jsonb; last_group jsonb;
  next_pos bigint; pos bigint; adjusted jsonb:=p_changes; positions jsonb:='[]'::jsonb;
  result jsonb; matched integer;
begin
  perform private.require_member(p_clinic);
  perform private.check_clinic_changes(p_changes);
  if p_revision is null or jsonb_typeof(p_expected) is distinct from 'object'
     or jsonb_typeof(p_append_keys) is distinct from 'array'
     or jsonb_array_length(p_append_keys)>jsonb_array_length(p_changes) then
    raise exception using errcode='22023',message='INVALID_APPEND: invalid input';
  end if;
  if exists(select 1 from jsonb_array_elements(p_append_keys) k where jsonb_typeof(k)<>'string') then
    raise exception using errcode='22023',message='INVALID_APPEND: invalid key';
  end if;
  select count(*) into matched from jsonb_array_elements(p_changes) ch
    where p_append_keys ? ((ch->>'table')||':'||(ch->>'id'));
  if matched<>jsonb_array_length(p_append_keys) then
    raise exception using errcode='22023',message='INVALID_APPEND: missing or repeated key';
  end if;
  select revision into rev from public.clinics where id=p_clinic for update;
  perform private.require_member(p_clinic);
  -- No adjustment for a fresh revision or invalid future revision. Existing optimistic
  -- checks and permissions always run through the original RPC.
  if rev is null or p_revision>=rev or matched=0 then
    return public.clinic_apply_concurrent(p_clinic,p_revision,p_changes,p_expected)
      || jsonb_build_object('positions',positions);
  end if;
  for item in
    select ch,ord from jsonb_array_elements(p_changes) with ordinality as x(ch,ord)
    where p_append_keys ? ((ch->>'table')||':'||(ch->>'id'))
    order by ch->>'table',ch->'row'->>'parent_id',ch->'row'->>'slot',
      (ch->'row'->>'position')::bigint,ord
  loop
    row_data:=item.ch->'row'; tok:=(item.ch->>'table')||':'||(item.ch->>'id');
    if item.ch->>'table' not in ('patients','appointments','sales','receipts','patient_evolutions')
       or item.ch ? 'delete' or p_expected->tok is distinct from 'null'::jsonb
       or jsonb_typeof(row_data) is distinct from 'object'
       or row_data->>'kind' is distinct from 'object'
       or jsonb_typeof(row_data->'position') is distinct from 'number'
       or (row_data->>'position') !~ '^[0-9]+$'
       or (row_data->>'position')::bigint>2147483647
       or not coalesce(row_data->'dados' ? 'id',false)
       or row_data->>'slot' is distinct from (case item.ch->>'table'
         when 'patients' then 'p' when 'appointments' then 'ag' when 'sales' then 'vd'
         when 'receipts' then 'pg' when 'patient_evolutions' then 'evol' end) then
      raise exception using errcode='22023',message='INVALID_APPEND: only new array objects may be adjusted';
    end if;
    if private.table_level(p_clinic,item.ch->>'table',row_data->>'slot',true)<2 then
      raise exception using errcode='42501',message='CLOUD_PERMISSION_DENIED: collection not editable';
    end if;
    group_key:=jsonb_build_array(item.ch->>'table',row_data->'parent_id',row_data->>'slot');
    if last_group is distinct from group_key then
      -- An existing edit/delete or an unmarked insertion in this collection would
      -- make a position change ambiguous. Refuse instead of moving old records.
      if exists (
        select 1 from jsonb_array_elements(p_changes) other
        cross join lateral (select coalesce(other->'row',p_expected->((other->>'table')||':'||(other->>'id'))) as row_value) o
        where other->>'table'=item.ch->>'table'
          and o.row_value->'parent_id' is not distinct from row_data->'parent_id'
          and o.row_value->>'slot'=row_data->>'slot'
          and not (p_append_keys ? ((other->>'table')||':'||(other->>'id')))
          and not (coalesce(o.row_value->>'kind'='array' and o.row_value->>'position'='-1'
                    and not (other ? 'delete') and p_expected->((other->>'table')||':'||(other->>'id'))='null'::jsonb,false))
      ) then
        raise exception using errcode='40001',message='CLOUD_CONFLICT: collection reordered; reload before saving';
      end if;
      execute format('select coalesce(max(position)::bigint,-1)+1 from public.%I where clinic_id=$1 and parent_id is not distinct from $2 and slot=$3',item.ch->>'table')
        into next_pos using p_clinic,row_data->>'parent_id',row_data->>'slot';
      last_group:=group_key;
    end if;
    pos:=next_pos;
    if pos>2147483647 then raise exception using errcode='22003',message='INVALID_APPEND: position overflow'; end if;
    next_pos:=next_pos+1;
    if pos<>(row_data->>'position')::bigint then
      adjusted:=jsonb_set(adjusted,array[(item.ord-1)::text,'row','position'],to_jsonb(pos),false);
      positions:=positions||jsonb_build_array(jsonb_build_object('table',item.ch->>'table','id',item.ch->>'id','position',pos));
    end if;
  end loop;
  result:=public.clinic_apply_concurrent(p_clinic,p_revision,adjusted,p_expected);
  return result||jsonb_build_object('positions',positions);
end $$;
revoke all on function public.clinic_apply_concurrent_append(uuid,bigint,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.clinic_apply_concurrent_append(uuid,bigint,jsonb,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
