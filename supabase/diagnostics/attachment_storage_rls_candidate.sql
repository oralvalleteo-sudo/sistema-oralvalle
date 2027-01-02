-- EXPERIMENTAL: only for the isolated synthetic Storage RLS fixture.
-- Never deploy before a verified recovery and end-to-end Storage/API test.
-- Registry is written only by a future trusted, verified copy operator.
create table private.attachment_storage_refs (
  clinic_id uuid not null,
  file_id text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  object_path text not null unique,
  primary key (clinic_id,file_id),
  foreign key (clinic_id,file_id) references public.patient_files(clinic_id,id) on delete cascade,
  check (object_path = clinic_id::text || '/' || encode(sha256(convert_to(file_id,'UTF8')),'hex') || '/' || sha256)
);
alter table private.attachment_storage_refs enable row level security;
revoke all on private.attachment_storage_refs from public,anon,authenticated;

-- This design does not use a client-writable JSON field as proof of verification.
create function private.attachment_storage_readable(p_path text)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
  select auth.uid() is not null and exists (
    select 1 from private.attachment_storage_refs r
    join public.patient_files f on f.clinic_id=r.clinic_id and f.id=r.file_id
    where r.object_path=p_path and f.slot='arquivos' and f.kind='object'
      and coalesce(f.dados->>'assinaturaTipo','')=''
      and coalesce(f.dados->>'sha256','')=''
      and coalesce(f.dados->>'categoria','') not ilike '%assinad%'
      and private.table_level(r.clinic_id,'patient_files','arquivos',false)>=1
  )
$$;
revoke all on function private.attachment_storage_readable(text) from public,anon,authenticated;
grant execute on function private.attachment_storage_readable(text) to authenticated;

-- A source row modified after verification invalidates its old registration.
create function private.invalidate_attachment_storage_ref()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  delete from private.attachment_storage_refs where clinic_id=old.clinic_id and file_id=old.id;
  return new;
end
$$;
revoke all on function private.invalidate_attachment_storage_ref() from public,anon,authenticated;
create trigger attachment_storage_source_changed
before update on public.patient_files
for each row execute function private.invalidate_attachment_storage_ref();

-- A restrictive policy also blocks any broad permissive legacy policy.
create policy attachment_storage_read on storage.objects for select to authenticated
using (bucket_id='nexodent-patient-files' and private.attachment_storage_readable(name));
create policy attachment_storage_read_guard on storage.objects as restrictive for select to authenticated
using (case when bucket_id='nexodent-patient-files' then private.attachment_storage_readable(name)
            when bucket_id='nexodent-patient-files-stage' then false else true end);
create policy attachment_storage_anon_guard on storage.objects as restrictive for select to anon
using (bucket_id not in ('nexodent-patient-files','nexodent-patient-files-stage'));
create policy attachment_storage_no_client_insert on storage.objects as restrictive for insert to public
with check (bucket_id not in ('nexodent-patient-files','nexodent-patient-files-stage'));
create policy attachment_storage_no_client_update on storage.objects as restrictive for update to public
using (bucket_id not in ('nexodent-patient-files','nexodent-patient-files-stage'))
with check (bucket_id not in ('nexodent-patient-files','nexodent-patient-files-stage'));
create policy attachment_storage_no_client_delete on storage.objects as restrictive for delete to public
using (bucket_id not in ('nexodent-patient-files','nexodent-patient-files-stage'));
