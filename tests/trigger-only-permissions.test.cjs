const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const names=['nexodent_crm_audit_lead_changes','nexodent_crm_budget_change_trigger','nexodent_crm_budget_item_change_trigger','nexodent_lab_posting_match_guard'];
const PGLITE=process.env.PGLITE_MODULE;
test('trigger-only ACL migration removes direct execution but ordinary authenticated mutations still fire triggers',{skip:!PGLITE},async()=>{
 const {PGlite}=require(PGLITE);const db=new PGlite();
 try{
  await db.exec('create role anon; create role authenticated; create table public.fixture_target(id integer primary key, changed integer default 0); grant select,insert,update on public.fixture_target to authenticated;');
  for(const name of names){
   await db.exec(`create function public.${name}() returns trigger language plpgsql security definer set search_path=pg_catalog as $$begin new.changed:=new.changed+1; return new; end$$; create trigger ${name} before insert on public.fixture_target for each row execute function public.${name}(); grant execute on function public.${name}() to anon,authenticated;`);
  }
  const migration=fs.readFileSync('supabase/migrations/20270102132300_nexodent_trigger_only_execute_hardening.sql','utf8');
  await db.exec(migration);await db.exec(migration); // idempotent
  for(const name of names){
   const {rows}=await db.query('select has_function_privilege(\'anon\', $1, \'execute\') as anon, has_function_privilege(\'authenticated\', $1, \'execute\') as authenticated',[`public.${name}()`]);
   assert.equal(rows[0].anon,false);assert.equal(rows[0].authenticated,false);
  }
  await db.exec('set role authenticated; insert into public.fixture_target(id) values (1); reset role;');
  const data=await db.query('select changed from public.fixture_target');assert.equal(data.rows[0].changed,4);
 }finally{await db.close();}
});
