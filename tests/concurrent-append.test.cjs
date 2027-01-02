const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const source = readFileSync(resolve(__dirname,'../assets/js/supabase/data.js'),'utf8');
const id=n=>JSON.stringify([null,'p',['id',n]]);
async function setup(handler){
  const calls=[];
  const context=vm.createContext({window:{OralCloud:{enabled:true,clinicId:'clinic',session:{user:{id:'user'}},
    request:async(path,options)=>{
      const name=path.split('/').pop(), body=options.body;
      if(name==='clinic_load_start')return {protocol:2,revision:'10',access:{patients:{read:true,admin:true,write:{p:true}}}};
      if(name==='clinic_load_page')return {revision:'10',rows:[
        {id:'patients',parent_id:null,slot:'p',position:-1,kind:'array',dados:null},
        {id:id(1),parent_id:null,slot:'p',position:0,kind:'object',dados:{id:1,nome:'Synthetic'}},
      ],next:null};
      calls.push({name,body});return handler(name,body);
    }}}});
  vm.runInContext(source,context);
  const adapter=context.window.OralCloudData;
  const db=await adapter.load();return {adapter,db,calls};
}
test('independent online appends preserve server positions through subsequent edits and checkpoints',async()=>{
  const {adapter,db,calls}=await setup((name,body)=>{
    if(name==='clinic_apply_concurrent_append'){
      const row=body.p_changes.find(v=>v.row?.kind==='object');
      return {revision:'12',rebased:true,positions:[{table:'patients',id:row.id,position:row.row.position+1}]};
    }
    assert.equal(name,'clinic_apply_concurrent');
    return {revision:'13',rebased:true};
  });
  db.p.push({id:2,nome:'New'});
  await adapter.save(db);
  const first=calls[0].body;
  assert.equal(first.p_append_keys.length,1);
  assert.equal(first.p_append_keys[0],'patients:'+id(2));
  assert.equal(first.p_expected['patients:'+id(2)],null);
  assert.equal(first.p_changes[0].row.position,1);
  assert.equal(adapter.currentRevision(),'10');
  adapter.restoreCheckpoint(adapter.checkpoint());
  db.p[1].nome='Edited';await adapter.save(db);
  assert.equal(calls[1].body.p_changes[0].row.position,2);
  assert.equal(calls[1].body.p_expected['patients:'+id(2)].position,2);
  db.p.push({id:3,nome:'Another'});await adapter.save(db);
  assert.equal(calls[2].name,'clinic_apply_concurrent_append');
  db.p[2].nome='Also edited';await adapter.save(db);
  assert.equal(calls[3].body.p_changes[0].row.position,3);
  db.p.reverse();
  await assert.rejects(adapter.save(db),{code:'40001'});
  assert.equal(calls.length,4);
});
test('online append only falls back when new RPC is not installed',async()=>{
  const {adapter,db,calls}=await setup((name)=>{
    if(name==='clinic_apply_concurrent_append')throw Object.assign(Error('missing'),{code:'PGRST202'});
    return {revision:'11'};
  });
  db.p.push({id:2});await adapter.save(db);
  assert.deepEqual(calls.map(v=>v.name),['clinic_apply_concurrent_append','clinic_apply_concurrent']);
});
test('same-record conflict is not retried or overwritten',async()=>{
  const {adapter,db,calls}=await setup(()=>{throw Object.assign(Error('CLOUD_CONFLICT'),{code:'40001'});});
  db.p.push({id:2});await assert.rejects(adapter.save(db),{code:'40001'});
  assert.equal(calls.length,1);assert.equal(calls[0].name,'clinic_apply_concurrent_append');
});
test('offline preserves strict idempotent RPC',async()=>{
  const {adapter,db,calls}=await setup(()=>({revision:'11'}));
  db.p.push({id:2});await adapter.save(db,'synthetic-operation');
  assert.equal(calls.length,1);assert.equal(calls[0].name,'clinic_apply_offline');
  assert.equal(calls[0].body.p_operation,'synthetic-operation');
});
