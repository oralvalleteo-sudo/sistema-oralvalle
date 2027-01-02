-- SYNTHETIC ONLY. A rehearsal of the future row-chunk protocol on the
-- disposable Supabase fixture; never apply this file to a clinical project.
-- Existing clients must fail closed when an inline source has been externalized.
create function private.attachment_chunk_fixture(
  p_clinic uuid,p_revision bigint,p_table text,p_id text,p_offset integer,p_accept_external boolean
) returns jsonb language plpgsql security invoker set search_path=pg_catalog as $$
declare
  rev bigint; item record; ref record; storage_item record; result jsonb;
  serialized text; next_offset integer;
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
  result:=private.read_row(p_clinic,p_table,to_jsonb(item),false);
  if p_table='patient_files' then
    select r.* into ref from private.attachment_externalization_fixture r
      where r.clinic_id=p_clinic and r.file_id=p_id;
    if found then
      if not coalesce(p_accept_external,false) then
        raise exception using errcode='55000',message='ATTACHMENT_READER_UPDATE_REQUIRED';
      end if;
      -- The descriptor belongs to the server registry, not to client JSON.
      if item.slot<>'arquivos' or item.kind<>'object' or item.dados?'data'
        or coalesce(item.dados->>'assinaturaTipo','')<>''
        or coalesce(item.dados->>'sha256','')<>''
        or coalesce(item.dados->>'categoria','') ilike '%assinad%'
        or (coalesce(item.dados->>'photoSha256','')<>'' and lower(item.dados->>'photoSha256')<>ref.sha256)
        or not exists(select 1 from private.attachment_storage_refs a
          where a.clinic_id=p_clinic and a.file_id=p_id and a.sha256=ref.sha256 and a.object_path=ref.object_path)
        or ref.object_path<>p_clinic::text||'/'||encode(sha256(convert_to(p_id,'UTF8')),'hex')||'/'||ref.sha256 then
        raise exception using errcode='55000',message='ATTACHMENT_REFERENCE_UNAVAILABLE';
      end if;
      select version,metadata into storage_item from storage.objects
        where bucket_id='nexodent-patient-files' and name=ref.object_path;
      if not found or storage_item.version is distinct from ref.storage_version
        or storage_item.metadata->>'size' is distinct from ref.byte_count::text then
        raise exception using errcode='55000',message='ATTACHMENT_REFERENCE_UNAVAILABLE';
      end if;
      result:=result||jsonb_build_object('external_attachment',jsonb_build_object(
        'version',1,'object_path',ref.object_path,'sha256',ref.sha256,
        'bytes',ref.byte_count,'original_prefix',ref.original_prefix));
    end if;
  end if;
  serialized:=result::text;
  if p_offset>length(serialized) then raise exception using errcode='22023',message='INVALID_CHUNK_OFFSET'; end if;
  next_offset:=least(p_offset+chunk_size,length(serialized));
  return jsonb_build_object('revision',rev::text,'text',substring(serialized from p_offset+1 for chunk_size),
    'next',case when next_offset<length(serialized) then next_offset else null end);
end $$;
revoke all on function private.attachment_chunk_fixture(uuid,bigint,text,text,integer,boolean) from public,anon,authenticated,service_role;

create function public.clinic_row_chunk(p_clinic uuid,p_revision bigint,p_table text,p_id text,p_offset integer default 0)
returns jsonb language sql security definer set search_path=pg_catalog as $$
  select private.attachment_chunk_fixture(p_clinic,p_revision,p_table,p_id,p_offset,false)
$$;
create function public.clinic_row_chunk_external_v1(p_clinic uuid,p_revision bigint,p_table text,p_id text,p_offset integer default 0)
returns jsonb language sql security definer set search_path=pg_catalog as $$
  select private.attachment_chunk_fixture(p_clinic,p_revision,p_table,p_id,p_offset,true)
$$;
revoke all on function public.clinic_row_chunk(uuid,bigint,text,text,integer) from public,anon,authenticated,service_role;
revoke all on function public.clinic_row_chunk_external_v1(uuid,bigint,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.clinic_row_chunk(uuid,bigint,text,text,integer) to authenticated;
grant execute on function public.clinic_row_chunk_external_v1(uuid,bigint,text,text,integer) to authenticated;

-- Old unpaginated exports must also refuse partial files. The fixture installs
-- the checked-in original implementation as a non-exposed private function.
create function public.clinic_load(p_clinic uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform private.read_revision(p_clinic,null);
  if exists(select 1 from private.attachment_externalization_fixture r
      where r.clinic_id=p_clinic
        and private.table_level(p_clinic,'patient_files','arquivos',false)>=1) then
    raise exception using errcode='55000',message='ATTACHMENT_READER_UPDATE_REQUIRED';
  end if;
  return private.clinic_load_legacy_fixture(p_clinic);
end $$;
revoke all on function public.clinic_load(uuid) from public,anon,authenticated,service_role;
grant execute on function public.clinic_load(uuid) to authenticated;

-- Explicit opt-in capability, without changing protocol 2 for ordinary reads.
create function public.clinic_load_start(p_clinic uuid)
returns jsonb language sql security definer set search_path=pg_catalog as $$
  select private.clinic_load_start_legacy_fixture(p_clinic)||jsonb_build_object('attachment_read_protocol',1)
$$;
revoke all on function public.clinic_load_start(uuid) from public,anon,authenticated,service_role;
grant execute on function public.clinic_load_start(uuid) to authenticated;
