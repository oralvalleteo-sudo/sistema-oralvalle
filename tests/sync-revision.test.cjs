const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');

test('polling de revisão usa RPC leve; fallback somente se endpoint não existir',async()=>{
 const calls=[];let mode='ok',hold;
 const cloud={enabled:true,clinicId:'clinic',session:{user:{id:'user'}},request:async(url)=>{
  const name=url.split('/').at(-1);calls.push(name);
  if(name==='clinic_load_start')return {revision:'17',access:{patients:{read:true}}};
  if(mode==='missing')throw Object.assign(Error('missing'),{code:'PGRST202'});
  if(mode==='denied')throw Object.assign(Error('denied'),{code:'42501'});
  if(mode==='timeout')throw Object.assign(Error('timeout'),{code:'REQUEST_TIMEOUT'});
  if(mode==='bad')return {revision:17};
  if(mode==='wait')await new Promise(r=>{hold=r;});
  return {revision:'17'};
 }};
 const window={OralCloud:cloud};vm.runInNewContext(fs.readFileSync('assets/js/supabase/data.js','utf8'),{window,console,Map,Set,Promise,JSON});
 const d=window.OralCloudData;
 assert.equal((await d.revisionStatus()).revision,'17');
 assert.deepEqual(calls,['clinic_revision_status']);
 mode='missing';await d.revisionStatus();await d.revisionStatus();
 assert.deepEqual(calls.slice(1),['clinic_revision_status','clinic_load_start','clinic_load_start']);
 d.reset();mode='denied';await assert.rejects(d.revisionStatus(),{code:'42501'});
 mode='timeout';await assert.rejects(d.revisionStatus(),{code:'REQUEST_TIMEOUT'});
 mode='bad';await assert.rejects(d.revisionStatus(),{code:'INVALID_RESPONSE'});
 assert.deepEqual(calls.slice(-3),Array(3).fill('clinic_revision_status'));
 mode='wait';const pending=d.revisionStatus();const rejected=assert.rejects(pending,{code:'CLINIC_CHANGED'});
 while(!hold)await new Promise(r=>setTimeout(r,1));
 d.reset();hold();await rejected;
 mode='ok';assert.equal((await d.revisionStatus()).revision,'17');
});

test('RPC de revisão corresponde à leitura completa, sem dados clínicos e sem acesso cruzado',async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';");
  for(const name of ['202610140001_relational_clinics.sql','202610200002_bounded_clinic_reads.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/20270102021704_nexodent_lightweight_sync_revision.sql','utf8'));
  const a='11111111-1111-1111-1111-111111111111',b='22222222-2222-2222-2222-222222222222',u='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',v='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  await db.query("insert into clinics(id,nome,revision) values($1,'Sintética A',42),($2,'Sintética B',99)",[a,b]);
  await db.query("insert into auth.users values($1,'user@example.invalid'),($2,'other@example.invalid')",[u,v]);
  await db.query("insert into clinic_members(clinic_id,user_id,admin,perms) values($1,$2,false,'{\"ag\":\"view\"}'),($3,$4,true,'{}')",[a,u,b,v]);
  const call=(user,clinic,fn,role='authenticated')=>db.transaction(async tx=>{
   await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);
   await tx.exec('set local role '+role);
   return (await tx.query('select public.'+fn+'($1) as result',[clinic])).rows[0].result;
  });
  const full=await call(u,a,'clinic_load_start'),light=await call(u,a,'clinic_revision_status');
  assert.deepEqual(light,{revision:full.revision});assert.equal(light.revision,'42');
  const oldBytes=Buffer.byteLength(JSON.stringify(full)),newBytes=Buffer.byteLength(JSON.stringify(light));
  assert.ok(newBytes<oldBytes/10);console.log('Synthetic revision response: '+oldBytes+' -> '+newBytes+' bytes');
  await db.query('update clinics set revision=revision+1 where id=$1',[a]);
  assert.equal((await call(u,a,'clinic_revision_status')).revision,'43');
  await assert.rejects(call(u,b,'clinic_revision_status'),{code:'42501'});
  await assert.rejects(call(v,a,'clinic_revision_status'),{code:'42501'});
  await assert.rejects(call('',a,'clinic_revision_status'),{code:'42501'});
  await assert.rejects(call(u,a,'clinic_revision_status','anon'),{code:'42501'});
  await db.query('update clinic_members set active=false where clinic_id=$1 and user_id=$2',[a,u]);
  await assert.rejects(call(u,a,'clinic_revision_status'),{code:'42501'});
  const grants=(await db.query("select has_function_privilege('anon','public.clinic_revision_status(uuid)','execute') as anon,has_function_privilege('authenticated','public.clinic_revision_status(uuid)','execute') as member")).rows[0];
  assert.deepEqual(grants,{anon:false,member:true});
 }finally{await db.close();}
});
