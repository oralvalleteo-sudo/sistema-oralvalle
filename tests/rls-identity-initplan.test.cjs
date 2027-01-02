const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const PGLITE=process.env.PGLITE_MODULE;
test('RLS initplan preserves clinic isolation, active membership, admin and creator checks',{skip:!PGLITE},async()=>{
 const {PGlite}=require(PGLITE);const db=new PGlite();
 const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222';
 const u='33333333-3333-4333-8333-333333333333', v='44444444-4444-4444-8444-444444444444';
 try{
  await db.exec(`
   create role authenticated; create role anon; create schema auth; create schema private;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth,private to authenticated;
   create table public.clinic_members(clinic_id uuid,user_id uuid,active boolean,admin boolean);
   insert into public.clinic_members values ('${a}','${u}',true,true),('${b}','${u}',false,true),('${a}','${v}',true,false);
   grant select on clinic_members to authenticated;
   create function private.is_admin(uuid) returns boolean language sql stable as $$select exists(select 1 from public.clinic_members where clinic_id=$1 and user_id=auth.uid() and active and admin)$$;
   create function private.nexodent_doc_member(uuid) returns boolean language sql stable as $$select exists(select 1 from public.clinic_members where clinic_id=$1 and user_id=auth.uid() and active)$$;
   create function private.nexodent_doc_patient_exists(uuid,text) returns boolean language sql stable as $$select $2='valid-patient'$$;
   create table public.nexodent_general_expenses(clinic_id uuid,created_by uuid);
   create table public.nexodent_patient_document_register(clinic_id uuid,created_by uuid,patient_id text);
   create table public.nexodent_lab_payment_events(clinic_id uuid);
   create table public.nexodent_lab_settlements(clinic_id uuid);
   insert into nexodent_lab_payment_events values ('${a}'),('${b}');
   insert into nexodent_lab_settlements values ('${a}'),('${b}');
   alter table nexodent_general_expenses enable row level security;
   alter table nexodent_patient_document_register enable row level security;
   alter table nexodent_lab_payment_events enable row level security;
   alter table nexodent_lab_settlements enable row level security;
   grant insert on nexodent_general_expenses,nexodent_patient_document_register to authenticated;
   grant select on nexodent_lab_payment_events,nexodent_lab_settlements to authenticated;
   create policy nx_expense_admin_insert on nexodent_general_expenses for insert to authenticated with check (private.is_admin(clinic_id) and created_by=auth.uid());
   create policy nexodent_doc_insert on nexodent_patient_document_register for insert to authenticated with check(private.nexodent_doc_member(clinic_id) and created_by=auth.uid() and private.nexodent_doc_patient_exists(clinic_id,patient_id));
   create policy nx_lab_events_read on nexodent_lab_payment_events for select to authenticated using (exists(select 1 from clinic_members m where m.clinic_id=nexodent_lab_payment_events.clinic_id and m.user_id=auth.uid() and m.active));
   create policy lab_settlements_select on nexodent_lab_settlements for select to authenticated using (exists(select 1 from clinic_members m where m.clinic_id=nexodent_lab_settlements.clinic_id and m.user_id=auth.uid() and m.active));
  `);
  async function check(){
   await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub','${u}',false);`);
   for(const table of ['nexodent_lab_payment_events','nexodent_lab_settlements']){
    const {rows}=await db.query('select clinic_id from '+table+' order by clinic_id');assert.deepEqual(rows.map(x=>x.clinic_id),[a]);
   }
   await db.query('insert into nexodent_general_expenses values ($1,$2)',[a,u]);
   await db.query('insert into nexodent_patient_document_register values ($1,$2,$3)',[a,u,'valid-patient']);
   await assert.rejects(db.query('insert into nexodent_general_expenses values ($1,$2)',[b,u]),{code:'42501'});
   await assert.rejects(db.query('insert into nexodent_general_expenses values ($1,$2)',[a,v]),{code:'42501'});
   await assert.rejects(db.query('insert into nexodent_patient_document_register values ($1,$2,$3)',[b,u,'valid-patient']),{code:'42501'});
   await assert.rejects(db.query('insert into nexodent_patient_document_register values ($1,$2,$3)',[a,u,'missing']),{code:'42501'});
   await db.exec(`select set_config('request.jwt.claim.sub','${v}',false);`);
   await assert.rejects(db.query('insert into nexodent_general_expenses values ($1,$2)',[a,v]),{code:'42501'});
   await db.query('insert into nexodent_patient_document_register values ($1,$2,$3)',[a,v,'valid-patient']);
   await db.exec('reset role;');
  }
  await check();
  await db.exec(fs.readFileSync('supabase/migrations/20270102132908_nexodent_rls_identity_initplan.sql','utf8'));
  await check();
 }finally{await db.close();}
});

