-- The original private.is_admin is restricted to function owners.
-- Keep its grants intact and expose only the catalogue policy predicate.
create or replace function private.lab_catalog_admin(p_clinic uuid)
returns boolean language sql stable security definer set search_path = pg_catalog
as $$ select private.is_admin(p_clinic) $$;
revoke all on function private.lab_catalog_admin(uuid) from public, anon, authenticated;
grant execute on function private.lab_catalog_admin(uuid) to authenticated;

alter policy lab_catalog_admin_read on public.nexodent_lab_price_catalog
 using (private.lab_catalog_admin(clinic_id));
alter policy lab_catalog_admin_insert on public.nexodent_lab_price_catalog
 with check (private.lab_catalog_admin(clinic_id));
alter policy lab_catalog_admin_update on public.nexodent_lab_price_catalog
 using (private.lab_catalog_admin(clinic_id)) with check (private.lab_catalog_admin(clinic_id));
