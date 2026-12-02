begin;

create or replace function public.nexodent_evolution_admin_status(p_clinic uuid, p_record_id text)
returns table(is_finalized boolean, finalized_at timestamptz, can_admin_modify boolean)
language sql security definer set search_path = pg_catalog
as $$
  select status.is_finalized, status.finalized_at, private.is_admin(p_clinic)
  from public.nexodent_evolution_status(p_clinic, p_record_id) status
$$;

revoke all on function public.nexodent_evolution_admin_status(uuid,text) from public, anon;
grant execute on function public.nexodent_evolution_admin_status(uuid,text) to authenticated;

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
