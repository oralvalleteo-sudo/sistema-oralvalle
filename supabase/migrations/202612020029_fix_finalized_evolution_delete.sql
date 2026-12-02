begin;

create table if not exists private.deleted_evolution_finalizations (
  clinic_id uuid not null,
  evolution_id text not null,
  deleted_by uuid not null,
  deleted_at timestamptz not null default clock_timestamp(),
  finalization jsonb not null
);

revoke all on private.deleted_evolution_finalizations from public, anon, authenticated;

create or replace function private.nexodent_guard_finalized_evolution()
returns trigger
language plpgsql security definer set search_path = pg_catalog
as $$
begin
  if exists (
    select 1 from public.nexodent_protected_records p
    where p.clinic_id = old.clinic_id
      and p.record_table = 'patient_evolutions'
      and p.record_id = old.id
  ) then
    if private.is_admin(old.clinic_id) then
      if tg_op = 'DELETE' then
        with removed as (
          delete from public.nexodent_protected_records p
          where p.clinic_id = old.clinic_id
            and p.record_table = 'patient_evolutions'
            and p.record_id = old.id
          returning p.*
        )
        insert into private.deleted_evolution_finalizations
          (clinic_id, evolution_id, deleted_by, finalization)
        select old.clinic_id, old.id, auth.uid(), to_jsonb(removed)
        from removed;
        return old;
      end if;
      -- A exclusão de outro registro pode reordenar as evoluções do paciente.
      -- A descrição e o cancelamento de manutenção mantêm seus próprios fluxos de auditoria.
      if (new.clinic_id, new.id, new.parent_id, new.slot, new.kind)
         is not distinct from (old.clinic_id, old.id, old.parent_id, old.slot, old.kind)
         and (new.dados - 'txt' - 'maintenanceCancellation')
             is not distinct from (old.dados - 'txt' - 'maintenanceCancellation') then
        return new;
      end if;
    end if;
    raise exception using errcode = '42501',
      message = 'NEXODENT_FINALIZED_EVOLUTION_IMMUTABLE';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

commit;
