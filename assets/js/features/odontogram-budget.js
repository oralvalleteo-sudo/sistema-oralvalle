/* Projeção dos vínculos clínicos para o odontograma. */
(function(root){
'use strict';
const normal=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function teeth(value){return [...new Set(String(value||'').match(/\b(?:[1-4][1-8]|[5-8][1-5])\b/g)||[])];}
function toolFor(value){const text=normal(value);if(/exodont|extrac/.test(text))return 'extracao';if(/restaur/.test(text))return 'restauracao';if(/endodont|canal/.test(text))return 'canal';if(/implante/.test(text))return 'implante';if(/coroa|protese|onlay|inlay|faceta/.test(text))return 'coroa';if(/selante/.test(text))return 'selante';return 'outros';}
function budgetForTreatment(budgets,treatment){
 if(treatment.oid)return budgets.find(budget=>String(budget.id)===String(treatment.oid));
 return budgets.find(budget=>(budget.itens||[]).some(item=>item.tid&&String(item.tid)===String(treatment.id)));
}
function recordsFor(patient){
 const p=patient||{},treatments=Array.isArray(p.trat)?p.trat:[],budgets=Array.isArray(p.orcs)?p.orcs:[],records={};
 function add(item,status,key,action){if(!item||item.status==='Cancelado')return;const proc=String(item.proc||'').trim();if(!proc)return;for(const tooth of teeth(item.dente)){(records[tooth]||=[]).push({id:key+':'+tooth,tool:toolFor(proc),surface:'',status,procedureName:proc,linked:true,action});}}
 treatments.forEach((t,index)=>{const o=budgetForTreatment(budgets,t);const done=Boolean(t.vid)||t.status==='Concluído';if(!done&&(o?.archivedAt||o?.status==='Recusado'||(t.oid&&!o)))return;const item=o?.itens?.find(i=>(t.oiid&&String(i.id)===String(t.oiid))||(i.tid&&String(i.tid)===String(t.id)));const visual=!done&&item?{...t,proc:item.proc||t.proc,dente:item.dente??t.dente}:t;add(visual,done?'finalizado':o&&o.status!=='Aprovado'?'proposta':'a_realizar','t:'+String(t.id??index),t.id?{id:String(t.id),vid:t.vid}:null);});
 budgets.filter(o=>o.status!=='Recusado').forEach((o,index)=>{(o.itens||[]).forEach((item,i)=>{const linked=treatments.some(t=>(item.tid&&String(t.id)===String(item.tid))||(t.oiid&&String(t.oiid)===String(item.id)&&String(t.oid)===String(o.id)));if(linked||(o.archivedAt&&!item.vid&&item.status!=='Concluído'))return;add(item,item.vid||item.status==='Concluído'?'finalizado':o.status==='Aprovado'?'a_realizar':'proposta','o:'+String(o.id??index)+':'+String(item.id??i),o.id&&item.id?{o:String(o.id),item:String(item.id),vid:item.vid}:null);});});
 return records;
}
const api={recordsFor,teeth,toolFor,budgetForTreatment};if(typeof module==='object'&&module.exports)module.exports=api;else root.NexoOdontogramBudget=api;
})(typeof window!=='undefined'?window:globalThis);
