-- SYNTHETIC ONLY. Not a production migration. Run after the RLS fixture.
-- An old client must never silently replace an externalized source row.
create table private.attachment_externalization_fixture (
  clinic_id uuid not null,
  file_id text not null,
  object_path text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  original_prefix text not null,
  byte_count integer not null check (byte_count between 1 and 10485760),
  storage_version text not null,
  primary key (clinic_id,file_id),
  foreign key (clinic_id,file_id) references public.patient_files(clinic_id,id)
);
alter table private.attachment_externalization_fixture enable row level security;
revoke all on private.attachment_externalization_fixture from public,anon,authenticated,service_role;

create function private.attachment_fixture_guard()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if exists (select 1 from private.attachment_externalization_fixture
             where clinic_id=old.clinic_id and file_id=old.id) then
    raise exception 'externalized fixture requires verified restore before mutation' using errcode='55000';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.attachment_fixture_guard() from public,anon,authenticated,service_role;
create trigger attachment_fixture_guard before update or delete on public.patient_files
for each row execute function private.attachment_fixture_guard();

-- Trusted rehearsal runner has already verified the downloaded object exactly.
-- Caller must supply the original source; this prevents stale copies replacing newer data.
create function private.externalize_attachment_fixture(
  p_clinic uuid,p_file text,p_source jsonb,p_path text,p_digest text,p_version text
) returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare f record; o record; r record; prefix text; content bytea;
begin
  -- Same lock order as the real write APIs: clinic revision before clinical row.
  perform 1 from public.clinics where id=p_clinic for update;
  if not found then return false; end if;
  select slot,kind,dados into f from public.patient_files
    where clinic_id=p_clinic and id=p_file for update;
  if not found or f.slot<>'arquivos' or f.kind<>'object' or f.dados is distinct from p_source
    or coalesce(f.dados->>'assinaturaTipo','')<>'' or coalesce(f.dados->>'sha256','')<>''
    or coalesce(f.dados->>'categoria','') ilike '%assinad%' then return false; end if;
  if p_digest is null or p_version is null or p_version='' or p_path is null
    or p_digest !~ '^[0-9a-f]{64}$'
    or p_path <> p_clinic::text||'/'||encode(sha256(convert_to(p_file,'UTF8')),'hex')||'/'||p_digest
    or coalesce(octet_length(f.dados->>'data'),0) not between 1 and 13981120 then return false; end if;
  prefix:=split_part(f.dados->>'data',',',1);
  if prefix !~* '^data:(image/(jpeg|png|gif|webp)|application/pdf|text/plain)(;filename=[a-zA-Z0-9_.-]+)?;base64$' then return false; end if;
  begin content:=decode(split_part(f.dados->>'data',',',2),'base64');
  exception when invalid_parameter_value then return false; end;
  if octet_length(content) not between 1 and 10485760 or encode(sha256(content),'hex')<>p_digest
    or prefix||','||replace(encode(content,'base64'),E'\n','')<>f.dados->>'data'
    or (coalesce(f.dados->>'photoSha256','')<>'' and lower(f.dados->>'photoSha256')<>p_digest) then return false; end if;
  select version,metadata into o from storage.objects where bucket_id='nexodent-patient-files' and name=p_path for share;
  if not found or o.version is distinct from p_version or o.metadata->>'size' is distinct from octet_length(content)::text then return false; end if;
  select sha256,object_path into r from private.attachment_storage_refs where clinic_id=p_clinic and file_id=p_file;
  if not found or r.sha256 is distinct from p_digest or r.object_path is distinct from p_path then return false; end if;
  -- The existing source-change trigger removes the old reference. Re-create it atomically.
  update public.patient_files set dados=dados-'data' where clinic_id=p_clinic and id=p_file;
  insert into private.attachment_storage_refs(clinic_id,file_id,sha256,object_path) values(p_clinic,p_file,p_digest,p_path);
  insert into private.attachment_externalization_fixture values(p_clinic,p_file,p_path,p_digest,prefix,octet_length(content),p_version);
  update public.clinics set revision=revision+1 where id=p_clinic;
  return true;
end $$;
revoke all on function private.externalize_attachment_fixture(uuid,text,jsonb,text,text,text) from public,anon,authenticated,service_role;

-- Restore only the verified original bytes over the exact current metadata.
-- No Storage delete, no automatic overwrite, and no access for clients.
create function private.restore_attachment_fixture(p_clinic uuid,p_file text,p_original jsonb)
returns boolean language plpgsql security invoker set search_path=pg_catalog as $$
declare f record; r record; content bytea;
begin
  perform 1 from public.clinics where id=p_clinic for update;
  if not found then return false; end if;
  select dados into f from public.patient_files where clinic_id=p_clinic and id=p_file for update;
  if not found then return false; end if;
  select * into r from private.attachment_externalization_fixture where clinic_id=p_clinic and file_id=p_file for update;
  if not found or p_original is null or p_original-'data' is distinct from f.dados
    or coalesce(octet_length(p_original->>'data'),0) not between 1 and 13981120
    or split_part(p_original->>'data',',',1) is distinct from r.original_prefix then return false; end if;
  begin content:=decode(split_part(p_original->>'data',',',2),'base64');
  exception when invalid_parameter_value then return false; end;
  if octet_length(content) is distinct from r.byte_count or encode(sha256(content),'hex') is distinct from r.sha256
     or r.original_prefix||','||replace(encode(content,'base64'),E'\n','')<>p_original->>'data' then return false; end if;
  delete from private.attachment_externalization_fixture where clinic_id=p_clinic and file_id=p_file;
  update public.patient_files set dados=p_original where clinic_id=p_clinic and id=p_file;
  update public.clinics set revision=revision+1 where id=p_clinic;
  return true;
end $$;
revoke all on function private.restore_attachment_fixture(uuid,text,jsonb) from public,anon,authenticated,service_role;
