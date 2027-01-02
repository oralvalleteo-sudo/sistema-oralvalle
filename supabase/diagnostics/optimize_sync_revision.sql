-- Polling leve: mesma autorização e lock de revisão, sem matriz de acesso.
begin;
create or replace function public.clinic_revision_status(p_clinic uuid)
returns jsonb
language plpgsql security definer set search_path=pg_catalog as $$
declare rev bigint;
begin
  rev := private.read_revision(p_clinic);
  return jsonb_build_object('revision',rev::text);
end $$;
revoke all on function public.clinic_revision_status(uuid) from public,anon,authenticated;
grant execute on function public.clinic_revision_status(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
