const test = require('node:test'), assert = require('node:assert/strict');
const vm = require('node:vm'), fs = require('node:fs'), crypto = require('node:crypto');
const adapterCode = fs.readFileSync('assets/js/supabase/data.js', 'utf8');
const clientCode = fs.readFileSync('assets/js/supabase/client.js', 'utf8');
const clinic = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const parent = JSON.stringify([null,'p',['id',1]]);
const id = JSON.stringify([parent,'arquivos',['id','fixture']]);
const payload = Buffer.from('synthetic attachment exact bytes\n');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const prefix = 'data:application/pdf;base64';
const expected = prefix + ',' + payload.toString('base64');
const path = clinic+'/'+hash(id)+'/'+hash(payload);
const row = (id,parent_id,slot,position,kind,dados) => ({id,parent_id,slot,position,kind,dados});
const external = () => ({...row(id,parent,'arquivos',0,'object',{id:'fixture',nome:'fixture.pdf'}),
  external_attachment:{version:1,original_prefix:prefix,sha256:hash(payload),bytes:payload.length,object_path:path}});
const marker = row(JSON.stringify([parent,'arquivos']),parent,'arquivos',-1,'array',null);
function fixture(file = external(), binary = new Uint8Array(payload), capability = 1, rejectExternal = false) {
  let calls = 0, hold, entered, released;
  const endpoints = [];
  const cloud = {enabled:true,clinicId:clinic,session:{user:{id:'user'}},
    request:async(url,{body})=>{
      if(url.endsWith('clinic_load_start'))return {protocol:2,attachment_read_protocol:capability,revision:'0',access:{patients:{read:true,admin:true,write:{p:true}}}};
      if(url.endsWith('clinic_load_page'))return {revision:'0',next:null,rows:body.p_table==='patients'?[
        row(JSON.stringify([null,'p']),null,'p',-1,'array',null),
        row(parent,null,'p',0,'object',{id:1,nome:'Synthetic'})]:[]};
      if(url.endsWith('clinic_files_page'))return {revision:'0',next:null,rows:[marker,{...file, external_attachment:undefined}]};
      if(url.endsWith('clinic_row_chunk') || url.endsWith('clinic_row_chunk_external_v1')){
        endpoints.push(url.split('/').at(-1));
        if(rejectExternal && url.endsWith('clinic_row_chunk_external_v1'))throw Object.assign(Error('denied'),{code:'55000'});
        return {revision:'0',next:null,text:JSON.stringify(body.p_id===marker.id?marker:file)};
      }
      throw Error(url);
    },
    downloadPatientAttachment:async(c,p,n)=>{
      calls++;assert.equal(c,clinic);assert.equal(p,path);assert.equal(n,payload.length);
      if(hold){entered();await new Promise(r=>released=r);}
      return binary;
    }};
  const window={OralCloud:cloud,crypto:crypto.webcrypto,structuredClone};
  vm.runInNewContext(adapterCode,{window,Map,Set,WeakMap,Promise,JSON,console,Uint8Array,TextEncoder,btoa});
  return {cloud,endpoints,adapter:window.OralCloudData,calls:()=>calls,pause:()=>{hold=true;return new Promise(r=>entered=r);},release:()=>released()};
}
test('private pointer: file viewer and both exports reconstruct exact original',async()=>{
  const f=fixture(), db=await f.adapter.load();
  const r=await f.adapter.file(1,id);
  assert.equal(r.dados.data,expected);assert.equal('external_attachment' in r,false);
  const exported=await f.adapter.exportData(db);
  assert.equal(exported.p[0].arquivos[0].data,expected);
  const parts=[];
  await f.adapter.exportToWritable(db,{write:async bytes=>parts.push(Buffer.from(bytes))});
  assert.equal(JSON.parse(Buffer.concat(parts)).data.p[0].arquivos[0].data,expected);
  assert.equal(f.calls(),3);
  assert.ok(f.endpoints.length && f.endpoints.every(x=>x==='clinic_row_chunk_external_v1'));
});
test('inline attachment and client-writable marker do not cause a Storage fetch',async()=>{
  const inline=row(id,parent,'arquivos',0,'object',{data:expected,external_attachment:external().external_attachment});
  const f=fixture(inline,undefined,null);await f.adapter.load();
  assert.equal((await f.adapter.file(1,id)).dados.data,expected);assert.equal(f.calls(),0);
  assert.deepEqual(f.endpoints,['clinic_row_chunk']);
});
test('rejects path from other clinic, wrong identity, signatures and invalid or corrupted bytes',async()=>{
  for(const mutate of [
    f=>f.external_attachment.object_path=other+'/'+hash(id)+'/'+hash(payload),
    f=>f.external_attachment.object_path=clinic+'/'+hash('other')+'/'+hash(payload),
    f=>f.dados.assinaturaTipo='ICP',
    f=>f.external_attachment.bytes=10485761,
    f=>f.dados.data=expected,
  ]){
    const file=external();mutate(file);const f=fixture(file);await f.adapter.load();
    await assert.rejects(f.adapter.file(1,id),{code:'ATTACHMENT_INVALID'});assert.equal(f.calls(),0);
  }
  const corrupt=fixture(external(),new Uint8Array(payload.length));await corrupt.adapter.load();
  await assert.rejects(corrupt.adapter.file(1,id),{code:'ATTACHMENT_INVALID'});
  const truncated=fixture(external(),new Uint8Array(payload.length-1));await truncated.adapter.load();
  await assert.rejects(truncated.adapter.file(1,id),{code:'ATTACHMENT_INVALID'});
});
test('switching session during download discards returned bytes',async()=>{
  const f=fixture();await f.adapter.load();const started=f.pause();
  const p=f.adapter.file(1,id);const rejected=assert.rejects(p,{code:'CLINIC_CHANGED'});
  await started;f.cloud.session.user.id='other';f.adapter.reset();f.release();await rejected;
});
const storage=()=>({getItem:()=>null,setItem:()=>{},removeItem:()=>{}});
function clientFixture(responder){
  const requests=[];
  const window={OralCloudConfig:{enabled:true,url:'https://fixture.invalid',publishableKey:'fixture-public'}};
  const fetch=async(url,opt)=>{
    requests.push({url,opt});
    if(url.includes('/auth/v1/token'))return new Response(JSON.stringify({access_token:'fixture-token',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,user:{id:'fixture-user'}}));
    return responder(url,opt);
  };
  vm.runInNewContext(clientCode,{window,localStorage:storage(),sessionStorage:storage(),fetch,AbortController,setTimeout,clearTimeout,Uint8Array,Date,console});
  return {client:window.OralCloud,requests};
}
test('transport only permits fixed private bucket and bounded authenticated noncached download',async()=>{
  const f=clientFixture(()=>new Response(payload,{headers:{'Content-Length':String(payload.length)}}));
  await f.client.login('fixture@example.invalid','fixture',false);f.client.clinicId=clinic;
  const downloaded=await f.client.downloadPatientAttachment(clinic,path,payload.length);
  assert.deepEqual(Buffer.from(downloaded),payload);
  const req=f.requests.at(-1);
  assert.equal(req.url,'https://fixture.invalid/storage/v1/object/authenticated/nexodent-patient-files/'+path);
  assert.equal(req.opt.headers.Authorization,'Bearer fixture-token');
  assert.equal(req.opt.redirect,'error');assert.equal(req.opt.cache,'no-store');
  await assert.rejects(f.client.downloadPatientAttachment(clinic,other+'/'+hash(id)+'/'+hash(payload),payload.length));
  assert.equal(f.requests.length,2);
});
test('transport rejects truncated and excessive response without accepting partial attachment',async()=>{
  for(const bad of [payload.subarray(0,3),Buffer.concat([payload,payload])]){
    const f=clientFixture(()=>new Response(bad));await f.client.login('fixture@example.invalid','fixture',false);f.client.clinicId=clinic;
    await assert.rejects(f.client.downloadPatientAttachment(clinic,path,payload.length),{code:'ATTACHMENT_INVALID'});
  }
});

test('unnegotiated or unsupported protocol rejects external descriptors without downloading or probing',async()=>{
  for(const capability of [null,0,2,'1']){
    const f=fixture(external(),undefined,capability);await f.adapter.load();
    await assert.rejects(f.adapter.file(1,id),{code:'ATTACHMENT_INVALID'});
    assert.equal(f.calls(),0);assert.deepEqual(f.endpoints,['clinic_row_chunk']);
  }
});
test('negotiated endpoint failure never falls back to the old read RPC',async()=>{
  const f=fixture(external(),undefined,1,true);await f.adapter.load();
  await assert.rejects(f.adapter.file(1,id));
  assert.equal(f.calls(),0);assert.deepEqual(f.endpoints,['clinic_row_chunk_external_v1']);
});
test('checkpoint preserves negotiated version',async()=>{
  const f=fixture();await f.adapter.load();const saved=f.adapter.checkpoint();
  f.adapter.reset();f.adapter.restoreCheckpoint(saved);
  assert.equal((await f.adapter.file(1,id)).dados.data,expected);
  assert.deepEqual(f.endpoints,['clinic_row_chunk_external_v1']);
});
