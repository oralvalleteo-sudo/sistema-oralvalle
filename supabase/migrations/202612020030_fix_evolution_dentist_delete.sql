begin;

create table if not exists private.deleted_evolution_dentist_links (
  clinic_id uuid not null,
  evolution_id text not null,
  deleted_by uuid not null,
  deleted_at timestamptz not null default clock_timestamp(),
  dentist_link jsonb not null
);

revoke all on private.deleted_evolution_dentist_links from public, anon, authenticated;

create or replace function private.archive_evolution_dentist_links_on_delete()
returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if private.is_admin(old.clinic_id) then
    with removed as (
      delete from public.nexodent_evolution_dentists link
      where link.clinic_id = old.clinic_id and link.evolution_id = old.id
      returning link.*
    )
    insert into private.deleted_evolution_dentist_links
      (clinic_id, evolution_id, deleted_by, dentist_link)
    select old.clinic_id, old.id, auth.uid(), to_jsonb(removed)
    from removed;
  end if;
  return old;
end;
$$;

revoke all on function private.archive_evolution_dentist_links_on_delete()
  from public, anon, authenticated;

drop trigger if exists archive_evolution_dentist_links on public.patient_evolutions;
create trigger archive_evolution_dentist_links
before delete on public.patient_evolutions
for each row execute function private.archive_evolution_dentist_links_on_delete();

commit;
