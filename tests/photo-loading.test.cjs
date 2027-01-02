const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
test('arquivos independentes carregam em paralelo com limite três e validam paciente',async()=>{
 let active=0,peak=0;const parent=JSON.stringify([null,'p',['id','p1']]);
 const cloud={enabled:true,clinicId:'c',session:{user:{id:'u'}},request:async(url,{body})=>{
  if(url.endsWith('clinic_load_start'))return {protocol:2,revision:'0',access:{patients:{read:true,admin:true,write:{p:true}}}};
  if(url.endsWith('clinic_load_page'))return {revision:'0',next:null,rows:[{id:JSON.stringify([null,'p']),parent_id:null,slot:'p',position:-1,kind:'array',dados:null},{id:parent,parent_id:null,slot:'p',position:0,kind:'object',dados:{id:'p1',nome:'Synthetic'}}]};
  if(url.endsWith('clinic_row_chunk')){active++;peak=Math.max(peak,active);await new Promise(r=>setTimeout(r,15));active--;return {revision:'0',next:null,text:JSON.stringify({id:body.p_id,parent_id:body.p_id==='wrong'?'other':parent,dados:{data:'synthetic'}})};}
  throw Error(url);
 }};
 const window={OralCloud:cloud};vm.runInNewContext(fs.readFileSync('assets/js/supabase/data.js','utf8'),{window,console,Map,Set,Promise,JSON});
 await window.OralCloudData.load();await Promise.all(['a','b','c','d','e'].map(id=>window.OralCloudData.file('p1',id)));assert.equal(peak,3);
 await assert.rejects(window.OralCloudData.file('p1','wrong'),/não pertence/);
 const switching=window.OralCloudData.file('p1','a');const rejected=assert.rejects(switching,/mudaram|conta mudou/);await new Promise(r=>setTimeout(r,1));cloud.session.user.id='other';await rejected;
});
test('listagem retorna miniatura limitada e preserva sigilo do documento assinado',async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';");
 for(const n of ['202610140001_relational_clinics.sql','202610200002_bounded_clinic_reads.sql','202611110010_signed_file_protection.sql','202611120012_photo_thumbnails.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+n,'utf8'));
 const c='11111111-1111-1111-1111-111111111111',u='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';await db.query('insert into clinics(id,nome)values($1,$2)',[c,'Synthetic']);await db.query('insert into auth.users values($1,$2)',[u,'synthetic@example.invalid']);await db.query('insert into clinic_members(clinic_id,user_id,admin)values($1,$2,true)',[c,u]);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
 const read=async dados=>(await db.query("select private.read_row($1,'patient_files',$2,true) result",[c,JSON.stringify({slot:'arquivos',kind:'object',dados})])).rows[0].result.dados;
 const thumb='data:image/jpeg;base64,YQ==',photo={id:'a',tipo:'image/jpeg',data:'private-original',thumb};assert.equal((await read(photo)).thumb,thumb);assert.equal((await read(photo)).data,undefined);
 assert.equal((await read({...photo,thumb:'data:image/svg+xml;base64,YQ=='})).thumb,null);assert.equal((await read({...photo,thumb:'data:image/jpeg;base64,'+'a'.repeat(33000)})).thumb,null);
 const signed=await read({tipo:'application/pdf',data:'private-pdf',assinaturaRegistro:{secret:'secret'},sha256:'a'.repeat(64),thumb});assert.equal(signed.thumb,null);assert.equal(signed.assinaturaRegistro,undefined);assert.equal(signed.sha256,'a'.repeat(64));
 }finally{await db.close();}
});

test('listas de anexos simultâneas são agrupadas, sem reusar depois de gravação ou troca de conta',async()=>{
 const parent=JSON.stringify([null,'p',['id','p1']]);let reads=0,revision='0',failNext=false,release;
 const cloud={enabled:true,clinicId:'c',session:{user:{id:'u'}},request:async(url,{body})=>{
  if(url.endsWith('clinic_load_start'))return {protocol:2,revision,access:{patients:{read:true,admin:true,write:{p:true}}}};
  if(url.endsWith('clinic_load_page'))return {revision,next:null,rows:[{id:JSON.stringify([null,'p']),parent_id:null,slot:'p',position:-1,kind:'array',dados:null},{id:parent,parent_id:null,slot:'p',position:0,kind:'object',dados:{id:'p1',nome:'Synthetic'}}]};
  if(url.endsWith('clinic_file_apply')){revision=String(Number(revision)+1);return {revision};}
  if(url.endsWith('clinic_files_page')){
   reads++;assert.equal(body.p_revision,revision);if(failNext){failNext=false;throw Error('connection');}
   if(release)await new Promise(r=>{release=r;});else await new Promise(r=>setTimeout(r,5));
   return {revision,next:null,rows:[{id:'row',parent_id:parent,slot:'arquivos',position:0,dados:{nome:'Synthetic'}}]};
  }
  throw Error(url);
 }};
 const window={OralCloud:cloud};vm.runInNewContext(fs.readFileSync('assets/js/supabase/data.js','utf8'),{window,console,Map,Set,Promise,JSON});
 const d=window.OralCloudData;await d.load();
 const rows=await Promise.all(Array.from({length:4},()=>d.files('p1')));
 assert.equal(reads,1);rows[0][0].dados.nome='changed';assert.equal(rows[1][0].dados.nome,'Synthetic');
 const old=d.files('p1');const write=d.changeFile('p1','append',{file:{id:'new'}});const after=d.files('p1');
 await Promise.all([old,write,after]);assert.equal(reads,3);
 failNext=true;await assert.rejects(d.files('p1'),/connection/);await d.files('p1');assert.equal(reads,5);
 release=true;const stale=d.files('p1');const rejected=assert.rejects(stale,/mudou/);
 while(typeof release!=='function')await new Promise(r=>setTimeout(r,1));
 cloud.session.user.id='other';d.reset();release();await rejected;
});
test('blocos maiores de anexos reduzem chamadas sem alterar bytes nem acesso',async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';");
 for(const n of ['202610140001_relational_clinics.sql','202610200002_bounded_clinic_reads.sql','202611110010_signed_file_protection.sql','202611120012_photo_thumbnails.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+n,'utf8'));
 const c='11111111-1111-1111-1111-111111111111',u='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 await db.query('insert into clinics(id,nome)values($1,$2)',[c,'Synthetic']);await db.query('insert into auth.users values($1,$2),($3,$4)',[u,'synthetic@example.invalid',other,'other@example.invalid']);
 await db.query('insert into clinic_members(clinic_id,user_id,admin)values($1,$2,true)',[c,u]);
 await db.query("insert into patients(clinic_id,id,slot,position,kind,dados)values($1,'p','p',0,'object','{}'::jsonb)",[c]);
 await db.query("insert into patient_files(clinic_id,id,parent_id,slot,position,kind,dados)values($1,'file','p','arquivos',0,'object',jsonb_build_object('data',repeat('x',2097152),'nome','Fictício'))",[c]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);
 const read=async()=>{let offset=0,calls=0,parts=[];while(offset!==null){const page=(await db.query("select public.clinic_row_chunk($1,0,'patient_files','file',$2) result",[c,offset])).rows[0].result;assert.equal(page.revision,'0');parts.push(page.text);offset=page.next;calls++;}return {calls,text:parts.join('')};};
 const before=await read();await db.exec(fs.readFileSync('supabase/diagnostics/optimize_file_chunks.sql','utf8'));const after=await read();
 assert.equal(after.text,before.text);assert.equal(JSON.parse(after.text).dados.data.length,2097152);
 const hash='a'.repeat(64);
 const metadata=async dados=>(await db.query("select private.read_row($1,'patient_files',$2,true) result",[c,JSON.stringify({slot:'arquivos',kind:'object',dados})])).rows[0].result.dados;
 assert.equal((await metadata({tipo:'image/jpeg',photoSha256:hash,data:'private'})).photoSha256,hash);
 assert.equal((await metadata({tipo:'application/pdf',photoSha256:hash})).photoSha256,null);
 assert.equal((await metadata({tipo:'image/jpeg',photoSha256:'invalid'})).photoSha256,null);
 assert.equal((await metadata({tipo:'image/jpeg',photoSha256:hash,data:'private'})).data,undefined);
 await db.query("insert into patient_files(clinic_id,id,parent_id,slot,position,kind,dados)values($1,'photo','p','arquivos',1,'object',jsonb_build_object('tipo','image/jpeg','photoSha256',$2::text))",[c,hash]);
 // The separate deduplication field must NOT turn a photo into an immutable signed document.
 await db.query("delete from patient_files where clinic_id=$1 and id='photo'",[c]);
 assert.equal(before.calls,33);assert.equal(after.calls,9);console.log('Synthetic 2 Mi characters: '+before.calls+' -> '+after.calls+' chunks');
 assert.equal((await db.query("select has_function_privilege('anon','public.clinic_row_chunk(uuid,bigint,text,text,integer)','EXECUTE') as allowed")).rows[0].allowed,false);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[other]);
 await assert.rejects(db.query("select public.clinic_row_chunk($1,0,'patient_files','file',0)",[c]),e=>e.code==='42501');
 }finally{await db.close();}
});

test('download simultâneo do mesmo arquivo compartilha blocos, mas não o objeto nem cache persistente',async()=>{
 const parent=JSON.stringify([null,'p',['id','p1']]);let reads=0,revision='0',hold=null;
 const cloud={enabled:true,clinicId:'c',session:{user:{id:'u'}},request:async(url,{body})=>{
  if(url.endsWith('clinic_load_start'))return {protocol:2,revision,access:{patients:{read:true,admin:true,write:{p:true}}}};
  if(url.endsWith('clinic_load_page'))return {revision,next:null,rows:[{id:JSON.stringify([null,'p']),parent_id:null,slot:'p',position:-1,kind:'array',dados:null},{id:parent,parent_id:null,slot:'p',position:0,kind:'object',dados:{id:'p1',nome:'Synthetic'}}]};
  if(url.endsWith('clinic_row_chunk')){
   reads++;if(hold)await new Promise(resolve=>{hold=resolve;});else await new Promise(resolve=>setTimeout(resolve,5));
   return {revision,next:null,text:JSON.stringify({id:body.p_id,parent_id:parent,dados:{data:'synthetic',details:{value:1}}})};
  }
  if(url.endsWith('clinic_file_apply')){revision=String(Number(revision)+1);return {revision};}
  throw Error(url);
 }};
 const window={OralCloud:cloud};vm.runInNewContext(fs.readFileSync('assets/js/supabase/data.js','utf8'),{window,console,Map,Set,Promise,JSON});
 const d=window.OralCloudData;await d.load();
 const result=await Promise.all(Array.from({length:8},()=>d.file('p1','file')));
 assert.equal(reads,1);result[0].dados.details.value=9;assert.equal(result[1].dados.details.value,1);
 await d.file('p1','file');assert.equal(reads,2);
 const before=d.file('p1','file'),write=d.changeFile('p1','append',{file:{id:'new'}}),after=d.file('p1','file');
 const outcomes=await Promise.allSettled([before,write,after]);assert.equal(outcomes[1].status,'fulfilled');assert.equal(outcomes[2].status,'fulfilled');assert.equal(reads,4);
 hold=true;const stale=d.file('p1','file');const rejection=assert.rejects(stale,/mudou/);
 while(typeof hold!=='function')await new Promise(resolve=>setTimeout(resolve,1));
 d.reset();await d.load();hold();await rejection;hold=null;
 assert.equal((await d.file('p1','file')).dados.data,'synthetic');
});
test('envio de documento mantém bytes originais e só acrescenta miniatura segura de imagem',async()=>{
 const source=fs.readFileSync('assets/js/features/cloud-files.js','utf8');
 const code=source.slice(source.indexOf('  async function upload('),source.indexOf('  async function ensureSignature('));
 const png='data:image/png;base64,YQ==',pdf='data:application/pdf;base64,Yg==',jpeg='data:image/jpeg;base64,Yw==';
 const received=[],calls=[];let thumbnail=async value=>{calls.push(value);return jpeg;};
 class Reader{readAsDataURL(file){this.result=file.data;this.onload();}}
 const ctx={generation:0,OralCloud:{clinicId:'c',session:{user:{id:'u'}}},window:{NexoOrthoPhotos:{thumbnail:data=>thumbnail(data)}},FileReader:Reader,append:async(_patient,file)=>received.push(file),uid:()=>String(received.length),hojeBR:()=>'',toast:()=>{}};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 await ctx.upload({id:'p'},[{name:'x.png',type:'image/png',data:png},{name:'x.pdf',type:'application/pdf',data:pdf}],'Imagem clínica');
 assert.equal(received[0].data,png);assert.equal(received[0].thumb,jpeg);assert.equal(received[1].data,pdf);assert.equal(received[1].thumb,undefined);assert.deepEqual(calls,[png]);
 thumbnail=async()=>{throw Error('unsupported');};await ctx.upload({id:'p'},[{name:'y.png',type:'image/png',data:png}],'Imagem clínica');
 assert.equal(received[2].data,png);assert.equal(received[2].thumb,undefined);
 thumbnail=async()=>{ctx.generation++;return jpeg;};await assert.rejects(ctx.upload({id:'p'},[{name:'z.png',type:'image/png',data:png}],'Imagem clínica'),/mudou/);assert.equal(received.length,3);
});
