(function(root){
 'use strict';
 const statuses=[
  {value:'novo',label:'Sem contato'},
  {value:'primeiro_contato',label:'1º contato'},
  {value:'segundo_contato',label:'2º contato'},
  {value:'terceiro_contato',label:'3º contato'},
  {value:'standby',label:'Em stand-by'},
  {value:'sem_resposta',label:'Sem resposta'},
  {value:'em_negociacao',label:'Em negociação'},
  {value:'agendado',label:'Agendado'},
  {value:'convertido',label:'Convertido'},
  {value:'realizado',label:'Realizou tratamento'},
  {value:'nao_deseja_contato',label:'Não deseja contato'},
  {value:'perdido',label:'Perdido'}
 ];
 const statusLabels=Object.fromEntries(statuses.map(s=>[s.value,s.label]));
 function yearOf(value){
  if(!value)return '';
  const match=String(value).match(/^(\d{4})/);
  if(match)return match[1];
  const date=new Date(value);
  return Number.isNaN(date.getTime())?'':String(date.getFullYear());
 }
 function inferStatus(row){
  const notes=String(row?.notes||''),stage=String(row?.stage||'');
  if(notes.includes('[NEXODENT_NO_CONTACT]'))return 'nao_deseja_contato';
  if(stage==='Fechado')return 'convertido';
  if(stage==='Perdida')return 'perdido';
  if(stage==='Agendado')return 'agendado';
  if(stage==='Orçamento'||stage==='Avaliado')return 'em_negociacao';
  if(/não respondeu|nao respondeu/i.test(notes))return 'sem_resposta';
  if(stage==='Contatado')return 'primeiro_contato';
  return 'novo';
 }
 function statusOf(row){return statusLabels[row?.triage_status]?row.triage_status:inferStatus(row)}
 function statusAfterContact(currentStatus,contactText){
  if(currentStatus!=='novo')return currentStatus;
  return /não respondeu|nao respondeu/i.test(String(contactText||''))?'sem_resposta':'primeiro_contato';
 }
 function filterRows(rows,filters,meta){
  const q=String(filters.search||'').trim().toLocaleLowerCase('pt-BR');
  return rows.filter(row=>{
   const year=yearOf(row.created_at),status=statusOf(row),m=meta(row);
   if(filters.year==='sem-data'&&year)return false;
   if(filters.year&&filters.year!=='todos'&&filters.year!=='sem-data'&&year!==filters.year)return false;
   if(filters.status&&filters.status!=='todos'&&status!==filters.status)return false;
   if(q&&!(String(row.name||'')+' '+String(row.phone||'')+' '+String(row.source||'')).toLocaleLowerCase('pt-BR').includes(q))return false;
   if(filters.response&&m.response!==filters.response)return false;
   if(filters.interest&&m.interest!==filters.interest)return false;
   return true;
  });
 }
 function stats(rows,meta){
  const all=rows.map(meta);
  return {total:rows.length,answered:all.filter(x=>x.response==='Foi Respondido').length,unanswered:all.filter(x=>x.response==='Não Foi Respondido').length,interested:all.filter(x=>x.interest==='Quer Seguir').length};
 }
 const model={statuses,statusLabels,yearOf,inferStatus,statusOf,statusAfterContact,filterRows,stats};
 if(typeof module!=='undefined'&&module.exports)module.exports=model;
 if(root)root.NexoDentBaseLeadsModel=model;
})(typeof window!=='undefined'?window:globalThis);
