const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{const {PGlite}=await import('@electric-sql/pglite');const db=new PGlite();try{
await db.exec(`create role anon;create role authenticated;create schema private;create table public.clinics(id uuid primary key);create function private.is_admin(uuid) returns boolean language sql stable as $$ select $1::text=current_setting('test.clinic',true) $$;grant usage on schema private to authenticated;insert into clinics values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');`);
await db.exec(fs.readFileSync('supabase/migrations/202612210001_lab_price_catalog.sql','utf8'));
await db.exec('revoke all on function private.is_admin(uuid) from public,anon,authenticated');
await db.exec(fs.readFileSync('supabase/migrations/202612210002_lab_catalog_access.sql','utf8'));
await db.exec("set role authenticated;set test.clinic='00000000-0000-0000-0000-000000000001'");
await db.exec("insert into nexodent_lab_price_catalog(clinic_id,laboratory,procedure_name,cost) values ('00000000-0000-0000-0000-000000000001','Lab A','Coroa',350)");
assert.equal((await db.query('select * from nexodent_lab_price_catalog')).rows.length,1);
await assert.rejects(db.exec("insert into nexodent_lab_price_catalog(clinic_id,laboratory,procedure_name,cost) values ('00000000-0000-0000-0000-000000000002','Lab B','Coroa',350)"));
await db.exec("update nexodent_lab_price_catalog set cost=370");
await assert.rejects(db.exec("update nexodent_lab_price_catalog set clinic_id='00000000-0000-0000-0000-000000000002'"));
await assert.rejects(db.exec("update nexodent_lab_price_catalog set cost=-1"));
await assert.rejects(db.exec("insert into nexodent_lab_price_catalog(clinic_id,laboratory,procedure_name,cost) values ('00000000-0000-0000-0000-000000000001','lab a','coroa',350)"));
await db.exec("set test.clinic='00000000-0000-0000-0000-000000000002'");
assert.equal((await db.query('select * from nexodent_lab_price_catalog')).rows.length,0);
console.log('Catalogo: isolamento RLS com helper simulado, custo e unicidade aprovados');
}finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
