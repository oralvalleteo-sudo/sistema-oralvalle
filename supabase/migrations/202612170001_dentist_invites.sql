-- Convites individuais de dentistas vinculados ao cadastro já existente da clínica.
begin;
create table if not exists public.clinic_dentist_invites (
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  dentist_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  status text not null default 'pending' check (status in ('pending','activated')),
  invited_at timestamptz not null default now(),
  activated_at timestamptz,
  primary key (clinic_id,dentist_id),
  unique (clinic_id,user_id)
);
alter table public.clinic_dentist_invites enable row level security;
revoke all on public.clinic_dentist_invites from public,anon,authenticated;
create or replace function private.nexodent_mark_dentist_invite_activated()
returns trigger language plpgsql security definer set search_path=pg_catalog,public,private as $$
begin
 if new.email_confirmed_at is not null and (old.email_confirmed_at is null or old.email_confirmed_at is distinct from new.email_confirmed_at) then
  update public.clinic_dentist_invites set status='activated',activated_at=coalesce(activated_at,now()) where user_id=new.id and status='pending';
 end if;
 return new;
end $$;
drop trigger if exists nexodent_dentist_invite_activation on auth.users;
create trigger nexodent_dentist_invite_activation after update of email_confirmed_at on auth.users
for each row execute function private.nexodent_mark_dentist_invite_activated();
commit;
