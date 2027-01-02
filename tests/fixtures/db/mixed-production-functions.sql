-- Test-only snapshot of function definitions from production, 2027-01-01 America/Sao_Paulo.
-- No clinical rows, credentials, or user identities. Never apply this fixture to production.
begin;
CREATE OR REPLACE FUNCTION private.require_member(p_clinic uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
begin
  if auth.uid() is null or not exists(select 1 from public.clinic_members
    where clinic_id=p_clinic and user_id=auth.uid() and active) then
    raise exception using errcode='42501',message='CLOUD_PERMISSION_DENIED: active clinic membership required';
  end if;
end $function$;
revoke all on function private.require_member(uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.is_admin(p_clinic uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
  select exists(select 1 from public.clinic_members where clinic_id=p_clinic and user_id=auth.uid() and active and admin)
$function$;
revoke all on function private.is_admin(uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.permission_level(p_perms jsonb, p_admin boolean, p_key text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'pg_catalog'
AS $function$

    SELECT CASE

        -- Administrador mantém acesso completo.
        WHEN COALESCE(p_admin, false)
        THEN 2

        -- Configuração ausente não concede acesso.
        WHEN p_perms IS NULL
        THEN 0

        -- Permissão explícita de edição.
        WHEN p_perms->>p_key = 'edit'
        THEN 2

        -- Permissão explícita de visualização.
        WHEN p_perms->>p_key = 'view'
        THEN 1

        -- Qualquer outra situação: acesso negado.
        ELSE 0

    END;

$function$;
revoke all on function private.permission_level(jsonb,boolean,text) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.entity_level(p_perms jsonb, p_admin boolean, p_rule text, p_slot text, p_write boolean)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'pg_catalog'
AS $function$
  SELECT CASE
    WHEN p_rule IS NULL THEN 0
    WHEN coalesce(p_admin, false) THEN 2
    WHEN p_rule = 'patients' AND coalesce(p_write, false) THEN
      least(
        private.permission_level(p_perms, false, 'pac'),
        private.permission_level(p_perms, false, 'pac.dados')
      )
    WHEN p_rule = 'patients' THEN
      greatest(
        private.permission_level(p_perms, false, 'pac'),
        private.permission_level(p_perms, false, 'ag'),
        private.permission_level(p_perms, false, 'pf'),
        private.permission_level(p_perms, false, 'vd')
      )
    WHEN p_rule = 'budgets' THEN
      greatest(
        least(
          private.permission_level(p_perms, false, 'pac'),
          private.permission_level(p_perms, false, 'pac.orc')
        ),
        private.permission_level(p_perms, false, 'pf')
      )
    WHEN p_rule = 'sales' THEN
      greatest(
        private.permission_level(p_perms, false, 'vd'),
        least(
          private.permission_level(p_perms, false, 'pac'),
          private.permission_level(p_perms, false, 'pac.pag')
        )
      )
    WHEN p_rule = 'appointments' THEN
      greatest(
        private.permission_level(p_perms, false, 'ag'),
        least(
          private.permission_level(p_perms, false, 'pac'),
          private.permission_level(p_perms, false, 'pac.agd')
        )
      )
    WHEN p_rule = 'files' THEN
      least(
        private.permission_level(p_perms, false, 'pac'),
        private.permission_level(
          p_perms,
          false,
          CASE
            WHEN p_slot IN ('sign', 'signDate', 'signTermo') THEN 'pac.anam'
            WHEN p_slot IN ('evolSign', 'evolSignDate') THEN 'pac.odo'
            ELSE 'pac.arquivos'
          END
        )
      )
    WHEN p_rule = 'settings' THEN
      CASE
        WHEN p_slot = 'hc' THEN private.permission_level(p_perms, false, 'hc')
        WHEN p_slot = 'meta' THEN private.permission_level(p_perms, false, 'bk')
        WHEN coalesce(p_write, false) THEN 0
        WHEN p_slot IN ('cl', 'avs') THEN 1
        ELSE 0
      END
    WHEN p_rule = 'models' THEN
      least(
        private.permission_level(p_perms, false, 'pac'),
        private.permission_level(p_perms, false, 'pac.arquivos')
      )
    WHEN strpos(p_rule, 'pac.') = 1 THEN
      least(
        private.permission_level(p_perms, false, 'pac'),
        private.permission_level(p_perms, false, p_rule)
      )
    ELSE private.permission_level(p_perms, false, p_rule)
  END
$function$;
revoke all on function private.entity_level(jsonb,boolean,text,text,boolean) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.table_level(p_clinic uuid, p_table text, p_slot text, p_write boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  entity_rule text;
  member_permissions jsonb;
  member_admin boolean;
begin
  select m.perms, m.admin, e.rule
    into member_permissions, member_admin, entity_rule
  from public.clinic_members m
  left join private.entity_catalog e on e.table_name = p_table
  where m.clinic_id = p_clinic
    and m.user_id = auth.uid()
    and m.active;

  if not found or entity_rule is null then
    return 0;
  end if;

  return private.entity_level(member_permissions, member_admin, entity_rule, p_slot, p_write);
end
$function$;
revoke all on function private.table_level(uuid,text,text,boolean) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.read_revision(p_clinic uuid, p_revision bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare current_revision bigint;
begin
  perform private.require_member(p_clinic);
  select revision into current_revision from public.clinics where id=p_clinic for share;
  perform private.require_member(p_clinic);
  if p_revision is not null and current_revision<>p_revision then
    raise sqlstate 'PT409' using message ='CLOUD_CONFLICT: clinic changed during read';
  end if;
  return current_revision;
end $function$;
revoke all on function private.read_revision(uuid,bigint) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.check_clinic_changes(p_changes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
begin
  if jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_changes) > 50000 then
    raise exception using errcode='22023', message='INVALID_CHANGES: expected at most 50000 changes';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_changes) as input(change)
    where jsonb_typeof(input.change) = 'object'
      and jsonb_typeof(input.change->'id') = 'string'
      and input.change ? 'table'
    group by input.change->>'table', input.change->>'id'
    having count(*) > 1
  ) then
    raise exception using errcode='22023', message='INVALID_CHANGES: duplicate row';
  end if;
end
$function$;
revoke all on function private.check_clinic_changes(jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.validate_clinic_changes(p_clinic uuid, p_changes jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
  change jsonb;
  row_data jsonb;
  old_row jsonb;
  entity private.entity_catalog%rowtype;
  slot_name text;
  deleting boolean;
begin
  for change in select value from jsonb_array_elements(p_changes) loop
    select * into entity
    from private.entity_catalog
    where table_name = change->>'table';

    if not found
      or jsonb_typeof(change) <> 'object'
      or jsonb_typeof(change->'id') is distinct from 'string'
      or length(change->>'id') not between 1 and 8192
      or exists (
        select 1 from jsonb_object_keys(change) key_name
        where key_name not in ('table', 'id', 'row', 'delete')
      ) then
      raise exception using errcode='22023', message='INVALID_CHANGES: table/id/keys';
    end if;

    deleting := coalesce(change->'delete' = 'true'::jsonb, false);
    if change ? 'delete' and change->'delete' <> 'true'::jsonb then
      raise exception using errcode='22023', message='INVALID_CHANGES: delete must be true';
    end if;

    execute format(
      'select to_jsonb(t) from public.%I t where clinic_id=$1 and id=$2',
      entity.table_name
    ) into old_row using p_clinic, change->>'id';

    if old_row is not null
      and private.table_level(p_clinic, entity.table_name, old_row->>'slot', true) < 2 then
      raise exception using errcode='42501', message='CLOUD_PERMISSION_DENIED: existing row is not editable';
    end if;

    if deleting then
      if old_row is null or change ? 'row' then
        raise exception using errcode='22023', message='INVALID_CHANGES: invalid deletion';
      end if;
      if entity.table_name = 'patients' and not private.is_admin(p_clinic) then
        raise exception using errcode='42501', message='CLOUD_PERMISSION_DENIED: patient deletion requires administrator';
      end if;
      continue;
    end if;

    row_data := change->'row';
    slot_name := row_data->>'slot';
    if jsonb_typeof(row_data) is distinct from 'object'
      or not (row_data ?& array['parent_id', 'slot', 'position', 'kind', 'dados'])
      or exists (
        select 1 from jsonb_object_keys(row_data) key_name
        where key_name not in ('parent_id', 'slot', 'position', 'kind', 'dados')
      )
      or jsonb_typeof(row_data->'slot') is distinct from 'string'
      or (cardinality(entity.slots) > 0 and not slot_name = any(entity.slots))
      or (entity.table_name = 'clinic_settings' and slot_name in ('p', 'ag', 'dt', 'pr', 'mt', 'vd', 'cp', 'lem', 'rxm'))
      or jsonb_typeof(row_data->'position') is distinct from 'number'
      or (row_data->>'position') !~ '^-?[0-9]+$'
      or row_data->>'kind' not in ('array', 'map', 'entry', 'object', 'value')
      or (entity.parent_table is null and row_data->'parent_id' <> 'null'::jsonb)
      or (entity.parent_table is not null and jsonb_typeof(row_data->'parent_id') is distinct from 'string') then
      raise exception using errcode='22023', message='INVALID_CHANGES: malformed relational row';
    end if;

    if private.table_level(p_clinic, entity.table_name, slot_name, true) < 2 then
      raise exception using errcode='42501', message='CLOUD_PERMISSION_DENIED: module/slot is not editable';
    end if;

    if old_row is not null
      and (old_row->'parent_id' <> row_data->'parent_id' or old_row->>'slot' <> slot_name) then
      raise exception using errcode='22023', message='INVALID_CHANGES: row parent and slot are immutable';
    end if;

    if old_row is not null
      and old_row->'dados'->'id' is distinct from row_data->'dados'->'id' then
      raise exception using errcode='22023', message='INVALID_CHANGES: legacy identity is immutable';
    end if;

    if entity.table_name = 'patients' and not (
      (row_data->>'kind' = 'array' and (row_data->>'position')::integer = -1 and row_data->'dados' = 'null'::jsonb)
      or (row_data->>'kind' = 'object' and (row_data->>'position')::integer >= 0)
    ) then
      raise exception using errcode='22023', message='INVALID_CHANGES: patients must be object rows in an array';
    end if;

    if entity.table_name = 'patients' and row_data->>'kind' = 'object'
      and (coalesce(jsonb_typeof(row_data->'dados'->'id'), 'null') not in ('string', 'number')
        or not (row_data->'dados' ? 'id')) then
      raise exception using errcode='22023', message='INVALID_CHANGES: patient legacy id required';
    end if;

    if jsonb_typeof(row_data->'dados') = 'object' and (
      (entity.table_name = 'patients' and row_data->'dados' ?| array['anam', 'odo', 'olog', 'evol', 'dplan', 'orcs', 'trat', 'arquivos', 'sign', 'signDate', 'signTermo', 'evolSign', 'evolSignDate'])
      or (entity.table_name = 'patient_anamneses' and row_data->'dados' ? 'c')
      or (entity.table_name = 'budgets' and row_data->'dados' ? 'itens')
      or (entity.table_name in ('treatments', 'procedures') and row_data->'dados' ? 'mats')
      or (entity.table_name = 'sales' and row_data->'dados' ?| array['pg', 'plano'])
    ) then
      raise exception using errcode='22023', message='INVALID_CHANGES: nested collection must use its relational table';
    end if;
  end loop;
end
$function$;
revoke all on function private.validate_clinic_changes(uuid,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.persist_clinic_changes_if_changed(p_clinic uuid, p_changes jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
  change jsonb;
  row_data jsonb;
  affected_rows integer;
  any_changed boolean := false;
begin
  for change in
    select value
    from jsonb_array_elements(p_changes)
    where not coalesce(value->'delete' = 'true'::jsonb, false)
  loop
    row_data := change->'row';
    execute format(
      'insert into public.%I as target(clinic_id,id,parent_id,slot,position,kind,dados)
       values($1,$2,$3,$4,$5,$6,$7)
       on conflict(clinic_id,id) do update set
         position=excluded.position,kind=excluded.kind,dados=excluded.dados
       where (target.position,target.kind,target.dados)
         is distinct from (excluded.position,excluded.kind,excluded.dados)',
      change->>'table'
    ) using p_clinic, change->>'id', row_data->>'parent_id', row_data->>'slot',
      (row_data->>'position')::integer, row_data->>'kind', row_data->'dados';

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    any_changed := any_changed OR affected_rows > 0;
  end loop;

  for change in
    select value
    from jsonb_array_elements(p_changes)
    where value->'delete' = 'true'::jsonb
  loop
    execute format(
      'delete from public.%I where clinic_id=$1 and id=$2',
      change->>'table'
    ) using p_clinic, change->>'id';

    GET DIAGNOSTICS affected_rows = ROW_COUNT;
    any_changed := any_changed OR affected_rows > 0;
  end loop;

  return any_changed;
end
$function$;
revoke all on function private.persist_clinic_changes_if_changed(uuid,jsonb) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.resolve_clinic_references(p_clinic uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
  reference record;
  scope_sql text;
begin
  for reference in select * from private.reference_catalog loop
    scope_sql := '';

    if reference.target_table in ('treatments', 'budgets', 'budget_items') then
      scope_sql := case when reference.target_table = 'budget_items' then
        ' and (select b.parent_id from public.budgets b where b.clinic_id=dst.clinic_id and b.id=dst.parent_id)'
        else ' and dst.parent_id' end
        || '=' || case when reference.table_name = 'budget_items' then
          '(select b.parent_id from public.budgets b where b.clinic_id=x.clinic_id and b.id=x.parent_id)'
        else 'x.parent_id' end;
    elsif reference.target_table = 'receipts' then
      scope_sql := ' and dst.parent_id=x.parent_id';
    end if;

    execute format(
      'with resolved as materialized (
         select x.clinic_id, x.id,
           (select min(dst.id) from public.%I dst
             where dst.clinic_id=x.clinic_id
               and dst.kind=''object''
               and dst.legacy_id=x.dados->>%L
               %s
             having count(*)=1) as target_id
         from public.%I x
         where x.clinic_id=$1
       )
       update public.%I src
       set %I=resolved.target_id
       from resolved
       where src.clinic_id=resolved.clinic_id
         and src.id=resolved.id
         and src.%I is distinct from resolved.target_id',
      reference.target_table, reference.legacy_key, scope_sql,
      reference.table_name, reference.table_name,
      reference.column_name, reference.column_name
    ) using p_clinic;
  end loop;
end
$function$;
revoke all on function private.resolve_clinic_references(uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.apply_clinic_changes_locked(p_clinic uuid, p_changes jsonb, p_revision bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
declare
  revision_value bigint := p_revision;
  rows_changed boolean;
begin
  if jsonb_array_length(p_changes) = 0 then
    return jsonb_build_object('revision', revision_value::text);
  end if;

  perform private.validate_clinic_changes(p_clinic, p_changes);
  rows_changed := private.persist_clinic_changes_if_changed(p_clinic, p_changes);

  if rows_changed then
    perform private.resolve_clinic_references(p_clinic);
  end if;

  update public.clinics
  set revision = revision + 1
  where id = p_clinic
  returning revision into revision_value;

  return jsonb_build_object('revision', revision_value::text);
end
$function$;
revoke all on function private.apply_clinic_changes_locked(uuid,jsonb,bigint) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.clinic_apply(p_clinic uuid, p_revision bigint, p_changes jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  revision_value bigint;
begin
  perform private.require_member(p_clinic);
  perform private.check_clinic_changes(p_changes);

  select revision into revision_value
  from public.clinics
  where id = p_clinic
  for update;

  perform private.require_member(p_clinic);

  if p_revision is null or revision_value <> p_revision then
    raise sqlstate 'PT409' using message ='CLOUD_CONFLICT: clinic revision changed; reload before saving';
  end if;

  return private.apply_clinic_changes_locked(p_clinic, p_changes, revision_value);
end
$function$;
revoke all on function public.clinic_apply(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.clinic_apply(uuid,bigint,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.clinic_apply_concurrent(p_clinic uuid, p_revision bigint, p_changes jsonb, p_expected jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 rev bigint; ch jsonb; ent private.entity_catalog%rowtype;
 rid text; tok text; exp_row jsonb; act_row jsonb;
 slot_name text; n integer; seen text[] := array[]::text[];
begin
 perform private.require_member(p_clinic);
 if p_revision is null or jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_changes)>50000
    or jsonb_typeof(p_expected) is distinct from 'object' then
  raise exception using errcode='22023',message='INVALID_CONCURRENT_WRITE: invalid input';
 end if;
 select count(*) into n from jsonb_object_keys(p_expected);
 if n<>jsonb_array_length(p_changes) then
  raise exception using errcode='22023',message='INVALID_CONCURRENT_WRITE: invalid baseline';
 end if;
 select revision into rev from public.clinics where id=p_clinic for update;
 perform private.require_member(p_clinic);
 if rev is null or p_revision>rev then
  raise exception using errcode='40001',message='CLOUD_CONFLICT: invalid revision';
 end if;
 if jsonb_array_length(p_changes)=0 then
  if rev<>p_revision then
   raise exception using errcode='40001',message='CLOUD_CONFLICT: reload before saving';
  end if;
  return public.clinic_apply(p_clinic,rev,p_changes);
 end if;
 for ch in select value from jsonb_array_elements(p_changes) loop
  if jsonb_typeof(ch) is distinct from 'object'
     or jsonb_typeof(ch->'table') is distinct from 'string'
     or jsonb_typeof(ch->'id') is distinct from 'string'
     or length(ch->>'id') not between 1 and 8192 then
   raise exception using errcode='22023',message='INVALID_CONCURRENT_WRITE: invalid row';
  end if;
  select * into ent from private.entity_catalog where table_name=ch->>'table';
  if not found then raise exception using errcode='22023',message='INVALID_CONCURRENT_WRITE: unknown table'; end if;
  rid:=ch->>'id'; tok:=ent.table_name||':'||rid;
  if tok=any(seen) or not (p_expected ? tok) then
   raise exception using errcode='22023',message='duplicate row or missing baseline';
  end if;
  seen:=array_append(seen,tok);
  exp_row:=p_expected->tok;
  if exp_row='null'::jsonb then
   exp_row:=null;
  else
   if jsonb_typeof(exp_row) is distinct from 'object'
      or not (exp_row ?& array['parent_id','slot','position','kind','dados']) then
    raise exception using errcode='22023',message='malformed baseline';
   end if;
   select count(*) into n from jsonb_object_keys(exp_row);
   if n<>5 then raise exception using errcode='22023',message='malformed baseline'; end if;
  end if;
  execute format('select jsonb_build_object(''parent_id'',parent_id,''slot'',slot,''position'',position,''kind'',kind,''dados'',dados) from public.%I where clinic_id=$1 and id=$2',ent.table_name)
   into act_row using p_clinic,rid;
  slot_name:=coalesce(act_row->>'slot',ch->'row'->>'slot');
  if slot_name is not null and private.table_level(p_clinic,ent.table_name,slot_name,true)<2 then
   raise exception using errcode='42501',message='row is not editable';
  end if;
  if ent.table_name='patients' and ch->'delete'='true'::jsonb and not private.is_admin(p_clinic) then
   raise exception using errcode='42501',message='patient deletion requires administrator';
  end if;
  if act_row is distinct from exp_row then
   raise exception using errcode='40001',message='CLOUD_CONFLICT: this record changed; reload before saving';
  end if;
 end loop;
 return public.clinic_apply(p_clinic,rev,p_changes)||jsonb_build_object('rebased',rev<>p_revision);
end;
$function$;
revoke all on function public.clinic_apply_concurrent(uuid,bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.clinic_apply_concurrent(uuid,bigint,jsonb,jsonb) to authenticated;

CREATE OR REPLACE FUNCTION public.clinic_apply_offline(p_clinic uuid, p_revision bigint, p_changes jsonb, p_operation uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  actor uuid := auth.uid();
  receipt private.offline_write_receipts%rowtype;
  digest text;
  applied jsonb;
begin
  perform private.require_member(p_clinic);
  if actor is null or p_operation is null or p_revision is null
     or jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) > 50000 then
    raise exception using errcode = '22023', message = 'INVALID_OFFLINE_OPERATION';
  end if;
  perform 1 from public.clinics where id = p_clinic for update;
  perform private.require_member(p_clinic);
  digest := encode(sha256(convert_to(p_changes::text, 'UTF8')), 'hex');
  select * into receipt from private.offline_write_receipts
    where clinic_id = p_clinic and user_id = actor and operation_id = p_operation;
  if found then
    if receipt.base_revision <> p_revision or receipt.fingerprint <> digest then
      raise exception using errcode = '22023', message = 'OFFLINE_OPERATION_MISMATCH';
    end if;
    return receipt.result;
  end if;
  applied := public.clinic_apply(p_clinic, p_revision, p_changes);
  insert into private.offline_write_receipts values (p_clinic, actor, p_operation, p_revision, digest, applied);
  return applied;
end;
$function$;
revoke all on function public.clinic_apply_offline(uuid,bigint,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.clinic_apply_offline(uuid,bigint,jsonb,uuid) to authenticated;

commit;
