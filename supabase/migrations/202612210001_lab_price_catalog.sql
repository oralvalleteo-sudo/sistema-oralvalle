-- Clinic-scoped laboratory price catalogue; existing orders are not modified.
create table public.nexodent_lab_price_catalog (
 id uuid primary key default gen_random_uuid(),
 clinic_id uuid not null references public.clinics(id),
 laboratory text not null check (length(trim(laboratory)) between 1 and 160),
 procedure_name text not null check (length(trim(procedure_name)) between 1 and 240),
 cost numeric(12,2) not null check (cost >= 0),
 active boolean not null default true
);
create unique index nexodent_lab_price_catalog_unique on public.nexodent_lab_price_catalog(clinic_id,lower(trim(laboratory)),lower(trim(procedure_name)));
alter table public.nexodent_lab_price_catalog enable row level security;
revoke all on public.nexodent_lab_price_catalog from anon, authenticated;
grant select,insert,update on public.nexodent_lab_price_catalog to authenticated;
create policy lab_catalog_admin_read on public.nexodent_lab_price_catalog for select to authenticated using (private.is_admin(clinic_id));
create policy lab_catalog_admin_insert on public.nexodent_lab_price_catalog for insert to authenticated with check (private.is_admin(clinic_id));
create policy lab_catalog_admin_update on public.nexodent_lab_price_catalog for update to authenticated using (private.is_admin(clinic_id)) with check (private.is_admin(clinic_id));
