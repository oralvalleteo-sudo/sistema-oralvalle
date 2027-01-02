-- Synthetic CI only. Production function definition snapshot, no rows or credentials.
CREATE OR REPLACE FUNCTION public.clinic_file_apply(p_clinic uuid, p_revision bigint, p_patient text, p_operation text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  revision_value bigint;
  changes jsonb := '[]';
  item record;
  next_position integer;
  marker text;
  slot_name text;
  row_id text;
  value jsonb;
begin
  perform private.require_member(p_clinic);
  select revision into revision_value from public.clinics where id = p_clinic for update;
  perform private.require_member(p_clinic);

  if p_revision is null or revision_value <> p_revision then
    raise sqlstate 'PT409' using message ='CLOUD_CONFLICT: reload before changing files';
  end if;

  if not exists (
    select 1 from public.patients
    where clinic_id = p_clinic and id = p_patient and kind = 'object'
  ) then
    raise exception using errcode='22023', message='INVALID_PATIENT';
  end if;

  if p_operation = 'append' then
    if jsonb_typeof(p_data->'file') is distinct from 'object'
      or jsonb_typeof(p_data->'file'->'data') is distinct from 'string'
      or octet_length((p_data->'file')::text) > 2200000 then
      raise exception using errcode='22023', message='INVALID_FILE: expected file of at most 2.2 MB encoded';
    end if;

    if private.table_level(p_clinic, 'patient_files', 'arquivos', true) < 2 then
      raise exception using errcode='42501', message='CLOUD_PERMISSION_DENIED';
    end if;

    row_id := p_data->>'row_id';
    if exists(select 1 from public.patient_files where clinic_id = p_clinic and id = row_id) then
      raise exception using errcode='23505', message='DUPLICATE_FILE';
    end if;

    select id into marker
    from public.patient_files
    where clinic_id = p_clinic and parent_id = p_patient
      and slot = 'arquivos' and position = -1;

    if marker is null then
      marker := p_data->>'marker_id';
    elsif not exists (
      select 1 from public.patient_files
      where clinic_id = p_clinic and id = marker and kind = 'array'
    ) then
      raise exception using errcode='22023', message='INVALID_FILE_COLLECTION';
    end if;

    changes := jsonb_build_array(jsonb_build_object(
      'table', 'patient_files', 'id', marker,
      'row', jsonb_build_object(
        'parent_id', p_patient, 'slot', 'arquivos', 'position', -1,
        'kind', 'array', 'dados', null
      )
    ));

    select coalesce(max(position), -1) + 1 into next_position
    from public.patient_files
    where clinic_id = p_clinic and parent_id = p_patient and slot = 'arquivos';

    changes := changes || jsonb_build_array(jsonb_build_object(
      'table', 'patient_files', 'id', row_id,
      'row', jsonb_build_object(
        'parent_id', p_patient, 'slot', 'arquivos', 'position', next_position,
        'kind', 'object', 'dados', p_data->'file'
      )
    ));
  elsif p_operation = 'delete' then
    select * into item
    from public.patient_files
    where clinic_id = p_clinic and id = p_data->>'row_id'
      and parent_id = p_patient and slot = 'arquivos' and position >= 0;

    if not found then
      raise exception using errcode='22023', message='FILE_NOT_FOUND';
    end if;

    changes := jsonb_build_array(jsonb_build_object(
      'table', 'patient_files', 'id', item.id, 'delete', true
    ));
  elsif p_operation = 'signature' then
    if p_data->>'slot' not in ('sign', 'evolSign') or p_data->>'slot' is null then
      raise exception using errcode='22023', message='INVALID_SIGNATURE_SLOT';
    end if;

    for slot_name, value in
      select key, contents from jsonb_each(p_data->'values') as fields(key, contents)
    loop
      if not slot_name = any(
        case when p_data->>'slot' = 'sign'
          then array['sign', 'signDate', 'signTermo']
          else array['evolSign', 'evolSignDate'] end
      ) or jsonb_typeof(value) <> 'string' or octet_length(value::text) > 2200000 then
        raise exception using errcode='22023', message='INVALID_SIGNATURE';
      end if;

      select id into row_id
      from public.patient_files
      where clinic_id = p_clinic and parent_id = p_patient and slot = slot_name;

      if row_id is null then
        row_id := p_data->'ids'->>slot_name;
      end if;

      changes := changes || jsonb_build_array(jsonb_build_object(
        'table', 'patient_files', 'id', row_id,
        'row', jsonb_build_object(
          'parent_id', p_patient, 'slot', slot_name, 'position', -1,
          'kind', 'value', 'dados', value
        )
      ));
    end loop;

    if jsonb_array_length(changes) <> (case when p_data->>'slot' = 'sign' then 3 else 2 end) then
      raise exception using errcode='22023', message='INCOMPLETE_SIGNATURE';
    end if;
  else
    raise exception using errcode='22023', message='INVALID_FILE_OPERATION';
  end if;

  perform private.check_clinic_changes(changes);
  return private.apply_clinic_changes_locked(p_clinic, changes, revision_value);
end
$function$
;
revoke all on function public.clinic_file_apply(uuid,bigint,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.clinic_file_apply(uuid,bigint,text,text,jsonb) to authenticated;

