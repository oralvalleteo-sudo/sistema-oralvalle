-- EXPERIMENTAL, ONLY disposable Supabase fixture. Not a migration.
-- Trusted backend must verify exact downloaded bytes before calling this function.
-- No client EXECUTE, no change to source files, and no Storage write/delete.
create table private.attachment_sync_receipts (
 clinic_id uuid not null, operation_id uuid not null, actor uuid not null,
 file_id text not null, source_digest text not null, sha256 text not null,
 object_path text not null, storage_version text not null,
 primary key(clinic_id,operation_id)
);
alter table private.attachment_sync_receipts enable row level security;
revoke all on private.attachment_sync_receipts from public,anon,authenticated,service_role;
create function private.register_attachment_copy(
 p_actor uuid,p_clinic uuid,p_file text,p_operation uuid,p_source jsonb,
 p_digest text,p_path text,p_storage_version text
) returns text language plpgsql security invoker set search_path=pg_catalog as $$
declare
 m record; f record; r record; existing_ref record; obj record;
 v_source_digest text; content bytea; was_registered boolean;
begin
 if p_actor is null or p_clinic is null or p_file is null or p_operation is null
    or p_source is null or p_digest is null or p_path is null or p_storage_version is null
    or p_storage_version='' then return 'conflict'; end if;
 -- Lock membership and source to serialize against revocation or edit.
 select perms,admin,active into m from public.clinic_members
   where clinic_id=p_clinic and user_id=p_actor for share;
 if not found or not m.active or coalesce(private.entity_level(m.perms,m.admin,'files','arquivos',true),0)<2
   then return 'denied'; end if;
 select slot,kind,dados into f from public.patient_files
   where clinic_id=p_clinic and id=p_file for update;
 if not found or f.slot<>'arquivos' or f.kind<>'object' or f.dados is distinct from p_source
   or coalesce(f.dados->>'assinaturaTipo','')<>''
   or coalesce(f.dados->>'sha256','')<>''
   or coalesce(f.dados->>'categoria','') ilike '%assinad%'
   then return 'conflict'; end if;
 if p_digest !~ '^[0-9a-f]{64}$'
    or p_path<>p_clinic::text||'/'||encode(sha256(convert_to(p_file,'UTF8')),'hex')||'/'||p_digest
    or coalesce(f.dados->>'data','') !~ '^data:[^,]+;base64,'
    or octet_length(f.dados->>'data')>13981120
    then return 'conflict'; end if;
 begin
   content:=decode(split_part(f.dados->>'data',',',2),'base64');
 exception when invalid_parameter_value then return 'conflict'; end;
 if octet_length(content) not between 1 and 10485760
    or encode(sha256(content),'hex')<>p_digest then return 'conflict'; end if;
 -- Metadata cannot attest bytes by itself. Download verification happens in trusted backend.
 select version,metadata into obj from storage.objects
   where bucket_id='nexodent-patient-files' and name=p_path for share;
 if not found or obj.version is distinct from p_storage_version
    or obj.metadata->>'size' is distinct from octet_length(content)::text then return 'unverified'; end if;
 v_source_digest:=encode(sha256(convert_to(f.dados::text,'UTF8')),'hex');
 select sha256,object_path into existing_ref from private.attachment_storage_refs
   where clinic_id=p_clinic and file_id=p_file;
 was_registered:=found;
 if was_registered and (existing_ref.sha256 is distinct from p_digest or existing_ref.object_path is distinct from p_path)
   then return 'conflict'; end if;
 insert into private.attachment_sync_receipts values(p_clinic,p_operation,p_actor,p_file,v_source_digest,p_digest,p_path,p_storage_version)
 on conflict(clinic_id,operation_id) do nothing;
 if not found then
   select * into r from private.attachment_sync_receipts where clinic_id=p_clinic and operation_id=p_operation;
   if not found or not was_registered or r.actor is distinct from p_actor or r.file_id is distinct from p_file
     or r.source_digest is distinct from v_source_digest or r.sha256 is distinct from p_digest
     or r.object_path is distinct from p_path or r.storage_version is distinct from p_storage_version
     then return 'conflict'; end if;
   return 'already_registered';
 end if;
 if was_registered then return 'already_registered'; end if;
 insert into private.attachment_storage_refs(clinic_id,file_id,sha256,object_path)
 values(p_clinic,p_file,p_digest,p_path);
 return 'registered';
end $$;
revoke all on function private.register_attachment_copy(uuid,uuid,text,uuid,jsonb,text,text,text)
 from public,anon,authenticated,service_role;
