const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('crm/js/crm.js','utf8');
test('CRM carrega oportunidades além de 1.000 e ignora resposta de outra clínica',async()=>{
 const ctx={clinicId:'A',leadLoad:1,api:async path=>{
  const offset=Number(new URLSearchParams(path.split('?')[1]).get('offset'));
  return Array.from({length:Math.min(500,1003-offset)},(_,i)=>({id:offset+i}));
 }};
 vm.runInNewContext(source.slice(source.indexOf('async function loadClinicLeads'),source.indexOf('let leadLoad=')),ctx);
 assert.equal((await ctx.loadClinicLeads('A',1)).length,1003);
 assert.equal((await ctx.loadClinicLeads('B',1)).length,0);
});
test('Meta comercial usa a produção do mês, sem duplicar oportunidades e parcelas',()=>{
 const elements={};
 const ctx={goalMonthEl:{value:'2026-12'},goalValue:20000,clinicId:'A',window:{parent:{crmMonthlySales:(clinic,month)=>clinic==='A'&&month==='2026-12'?10000:null}},
 money:String,$:id=>elements[id]??={style:{setProperty(){}},setAttribute(){}}};
 vm.runInNewContext(source.slice(source.indexOf('function renderGoals()'),source.indexOf('if(goalMonthEl){')),ctx);
 ctx.renderGoals();
 assert.equal(elements['goal-won'].textContent,'10000');
 assert.equal(elements['goal-remaining'].textContent,'10000');
 assert.equal(elements['goal-percent'].textContent,'50%');
 ctx.goalValue=8000;ctx.renderGoals();
 assert.equal(elements['goal-remaining'].textContent,'0');
 assert.equal(elements['goal-percent'].textContent,'125%');
 ctx.clinicId='B';ctx.renderGoals();
 assert.equal(elements['goal-won'].textContent,'—');
});
