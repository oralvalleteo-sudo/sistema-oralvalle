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

CREATE OR REPLACE FUNCTION private.level(p_clinic uuid, p_key text)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  member_permissions jsonb;
  member_admin boolean;
begin
  select m.perms, m.admin
    into member_permissions, member_admin
  from public.clinic_members m
  where m.clinic_id = p_clinic
    and m.user_id = auth.uid()
    and m.active;

  if not found then
    return 0;
  end if;

  return private.permission_level(member_permissions, member_admin, p_key);
end
$function$;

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
          and (contents->>'photoSha256') ~ '^[a-f0-9]{64}$' then contents->'photoSha256' else null end,
        'thumb',case when coalesce(contents->>'tipo','') like 'image/%'
          and length(coalesce(contents->>'thumb','')) between 1 and 32768
          and (contents->>'thumb') ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$'
          then contents->'thumb' else null end);
    else contents:='null'::jsonb;
    end if;
  end if;
  return jsonb_set(p_row,'{dados}',contents);
end $function$;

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
      encoded := private.read_row(p_clinic, p_table, to_jsonb(item), p_table = 'patient_files');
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
revoke all on function private.permission_level(jsonb,boolean,text),private.entity_level(jsonb,boolean,text,text,boolean) from public,anon,authenticated;
