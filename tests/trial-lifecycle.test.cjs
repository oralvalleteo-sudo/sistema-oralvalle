const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

test('Solicitação, aprovação, confirmação e isolamento da assinatura por clínica',async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
 const db=new PGlite();
 const owner='00000000-0000-0000-0000-000000000001';
 const applicant='00000000-0000-0000-0000-000000000002';
 const activate='SELECT public.nexodent_activate_approved_trial() AS result';
 const user=async id=>db.exec("SET ROLE authenticated; SET request.jwt.claim.sub='"+id+"'");
 try{
  await db.exec(`
   CREATE ROLE anon; CREATE ROLE authenticated;
   CREATE SCHEMA auth; CREATE SCHEMA private;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE SQL STABLE AS
    $$ SELECT current_setting('request.jwt.claim.sub',true)::uuid $$;
   CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,email_confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean);
   CREATE TABLE private.main_clinic(singleton boolean,clinic_id uuid,admin_email text);
   CREATE TABLE private.clinic_access_requests(user_id uuid,clinic_id uuid,status text);
   CREATE TABLE public.clinics(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),nome text);
   CREATE TABLE public.clinic_members(clinic_id uuid,user_id uuid,nome text,login text,admin boolean,perms jsonb,active boolean);
   CREATE TABLE public.nexodent_platform_admins(user_id uuid);
   GRANT USAGE ON SCHEMA auth TO authenticated;
   GRANT SELECT ON public.clinic_members TO authenticated;
   INSERT INTO auth.users(id,email) VALUES ('${owner}','owner@example.invalid'),('${applicant}','teste@example.invalid');
   INSERT INTO public.nexodent_platform_admins VALUES ('${owner}');
   INSERT INTO private.main_clinic VALUES(true,gen_random_uuid(),'owner@example.invalid');
  `);
  for(const filename of ['202610290002_subscription_foundation','202610290003_trial_requests','202610290004_trial_activation']){
   await db.exec(fs.readFileSync('supabase/migrations/'+filename+'.sql','utf8'));
  }
  const migration=fs.readFileSync('supabase/migrations/202612220001_trial_seven_days.sql','utf8');
  await db.exec(`INSERT INTO public.clinics(id,nome) VALUES ('${owner}','Anterior');
    INSERT INTO public.nexodent_clinic_subscriptions(clinic_id,status,trial_started_at,trial_ends_at)
    VALUES ('${owner}','trial',now(),now()+interval '15 days')`);
  const previous=()=>db.query('SELECT * FROM public.nexodent_clinic_subscriptions WHERE clinic_id=$1',[owner]);
  const before=await previous();
  await db.exec(migration);
  await db.exec(migration);
  assert.deepEqual((await previous()).rows,before.rows);
  const request="SELECT public.nexodent_request_trial('Teste','Consultório','teste@example.invalid','0000000000')";
  await db.exec('SET ROLE anon');
  await db.query(request);await db.query(request);
  await db.exec('RESET ROLE');
  const {rows}=await db.query('SELECT id FROM public.nexodent_trial_requests');
  assert.equal(rows.length,1);
  const approve="SELECT public.nexodent_admin_review_trial($1,'approved')";
  await user(applicant);
  await assert.rejects(db.query(approve,[rows[0].id]),{code:'42501'});
  await user(owner);
  await db.query(approve,[rows[0].id]);
  await user(applicant);
  await assert.rejects(db.query(activate),{code:'42501'});
  await db.exec("RESET ROLE; UPDATE auth.users SET email_confirmed_at=now()");
  await user(applicant);
  const first=(await db.query(activate)).rows[0].result;
  assert.equal(first.already_activated,false);
  const repeat=(await db.query(activate)).rows[0].result;
  assert.equal(repeat.already_activated,true);
  assert.equal(repeat.clinic_id,first.clinic_id);
  const visible="SELECT clinic_id,trial_ends_at=trial_started_at+interval '7 days' AS valid FROM public.nexodent_clinic_subscriptions";
  assert.deepEqual((await db.query(visible)).rows,[{clinic_id:first.clinic_id,valid:true}]);
  await user(owner);
  assert.deepEqual((await db.query(visible)).rows,[]);
  await db.exec("RESET ROLE; UPDATE public.clinic_members SET active=false");
  await user(applicant);
  assert.deepEqual((await db.query(visible)).rows,[]);
  await assert.rejects(db.query(activate),{code:'42501'});
 }finally{await db.close()}
});
