const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'),fs=require('node:fs');
const code=fs.readFileSync('assets/js/supabase/data.js','utf8');
const root=id=>JSON.stringify([null,'p',['id',id]]);
const row=(id,parent_id,slot,position,kind,dados)=>({id,parent_id,slot,position,kind,dados});
const marker=row(JSON.stringify([null,'p']),null,'p',-1,'array',null);
function fixture(size=10000){
 let fullScans=0, detailCalls=0, release=null, detailStarted=null, holdDetail=false, holdLoad=false;
 class CountingMap extends Map {
   values(){if(this.size>=size)fullScans++;return super.values();}
   forEach(...args){if(this.size>=size)fullScans++;return super.forEach(...args);}
 }
 const patients=[marker,...Array.from({length:size},(_,i)=>row(root(i),null,'p',i,'object',{id:i,nome:'Synthetic '+i}))];
 const cloud={enabled:true,clinicId:'clinic',session:{user:{id:'user'}},request:async(url,{body})=>{
   if(url.endsWith('clinic_load_start'))return {protocol:2,revision:'0',access:{patients:{read:true,admin:true,write:{p:true}}}};
   if(url.endsWith('clinic_load_page')){
     if(holdLoad){await new Promise(resolve=>{release=resolve;});}
     return {revision:'0',next:null,rows:body.p_table==='patients'?patients:[]};
   }
   if(url.endsWith('clinic_patient_details')){
     detailCalls++;if(holdDetail){await new Promise(resolve=>{release=resolve;detailStarted?.();});}
     const parent=body.p_patient;
     return {revision:'0',patient_id:parent,tables:{patient_evolutions:[
       row(JSON.stringify([parent,'evol']),parent,'evol',-1,'array',null),
       row(JSON.stringify([parent,'evol',['id','e']]),parent,'evol',0,'object',{id:'e',texto:'Synthetic evolution'})
     ]}};
   }
   throw Error(url);
 }};
 const window={OralCloud:cloud};
 vm.runInNewContext(code,{window,Map:CountingMap,Set,WeakMap,Promise,JSON,console});
 return {cloud,d:window.OralCloudData,scans:()=>fullScans,details:()=>detailCalls,
   clearScans:()=>{fullScans=0;},pauseDetail:()=>{holdDetail=true;return new Promise(r=>detailStarted=r);},
   pauseLoad:()=>{holdLoad=true;},release:()=>{release();},pending:()=>typeof release==='function'};
}
test('10 mil pacientes: reabertura não repete varredura da base nem RPC de detalhes',async()=>{
 const f=fixture();await f.d.load();f.clearScans();
 const p=await f.d.loadPatient(1234);assert.equal(p.evol[0].texto,'Synthetic evolution');
 assert.equal(f.scans(),0,'first load uses the baseline root key directly');
 const second=await f.d.loadPatient(1234);
 assert.equal(second.id,1234);assert.equal(second.evol[0].texto,'Synthetic evolution');
 assert.ok(f.scans()>0,'first cached access builds index');
 f.clearScans();
 second.evol[0].texto='mutated by consumer';
 for(let i=0;i<20;i++){
   const cached=await f.d.loadPatient(1234);
   assert.equal(cached.evol[0].texto,'Synthetic evolution');
 }
 assert.equal(f.scans(),0);assert.equal(f.details(),1);
 const another=await f.d.loadPatient(9999);assert.equal(another.id,9999);
 const after=await f.d.loadPatient(9999);assert.equal(after.evol[0].texto,'Synthetic evolution');
 assert.equal((await f.d.loadPatient(1234)).id,1234);
 assert.equal(f.details(),2);
 console.log('Synthetic 10,000 patients: 20 repeated reopenings, 0 full baseline scans and 0 additional detail RPCs');
});
test('a troca de conta na mesma clínica descarta prontuário pendente',async()=>{
 const f=fixture(10);await f.d.load();const started=f.pauseDetail();
 const request=f.d.loadPatient(1);const rejected=assert.rejects(request,/clínica ou conta mudou/);
 await started;f.cloud.session.user.id='other';f.d.reset();f.release();await rejected;
 assert.equal(f.d.patientLoaded(1),false);
});
test('a troca de conta durante a carga inicial não restaura estado antigo',async()=>{
 const f=fixture(10);f.pauseLoad();
 const request=f.d.load();const rejected=assert.rejects(request,/clínica ou conta mudou/);
 while(!f.pending())await new Promise(r=>setTimeout(r,1));
 f.cloud.session.user.id='other';f.d.reset();f.release();await rejected;
 assert.equal(f.d.currentRevision(),null);
});
test('prepareDefaults invalida o índice quando a base é alterada no próprio Map',async()=>{
 const f=fixture(10);const db=await f.d.load();await f.d.loadPatient(1);await f.d.loadPatient(1);
 db.p[1].evol=[{id:'e',texto:'Updated default fixture'}];
 f.d.prepareDefaults(db);
 assert.equal((await f.d.loadPatient(1)).evol[0].texto,'Updated default fixture');
});
test('restaurar checkpoint não reutiliza índice de outra versão da base',async()=>{
 const f=fixture(10);await f.d.load();await f.d.loadPatient(1);await f.d.loadPatient(1);
 const checkpoint=f.d.checkpoint();
 const changed=checkpoint.baseline.find(([key,value])=>value.table==='patient_evolutions'&&value.row.kind==='object');
 changed[1].row.dados.texto='Updated synthetic evolution';
 f.d.restoreCheckpoint(checkpoint);
 assert.equal((await f.d.loadPatient(1)).evol[0].texto,'Updated synthetic evolution');
 assert.equal(f.details(),1);
});
