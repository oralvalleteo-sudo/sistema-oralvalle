/* NexoDent — controle de trabalhos protéticos / laboratório. */
(function(){
'use strict';
const STAGES=['Planejamento','Moldagem / escaneamento','Enviado ao laboratório','Em produção','Prova','Ajustes','Finalização','Recebido na clínica','Entregue ao paciente'];
const STATES=['Pendente','Em andamento','Aguardando laboratório','Em prova','Em observação','Recebido','Entregue','Cancelado'];
const execution=window.NexoLabExecution;
const $id=id=>document.getElementById(id);
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options=(arr,selected)=>arr.map(v=>`<option value="${safe(v)}" ${v===selected?'selected':''}>${safe(v)}</option>`).join('');
const date=s=>s?String(s).slice(0,10):'';
const stamp=()=>new Date().toISOString();
let standalone=[],orders=[],loading=false,error='',loadedClinic=null,filter='ativos',search='',editing=null,busy=false,loadAttemptedClinic=null,labSection='work',executionFilter='all',careDraft=null;
let fetchTask=null,fetchTaskClinic=null,orderEpoch=0;
const cloud=()=>!!window.OralCloud?.enabled;
const clinic=()=>window.OralCloud?.clinicId||null;
const key=()=>`nexodent:lab:v1:${clinic()||'local'}:${ME?.id||'local'}`;
const isLab=()=>view.h==='lab'&&!view.id;
function localRead(){try{return JSON.parse(localStorage.getItem(key())||'[]')}catch(_){return []}}
function localWrite(){localStorage.setItem(key(),JSON.stringify(orders));}
// Espelho de consulta para os demais módulos; nenhuma baixa ou lançamento é criado.
function publishOrders(){
 window.NexoLabRead={clinicId:clinic()||'local',loaded:!!loadedClinic,orders:orders.concat(standalone).map(o=>({id:o.id,patient_id:o.patient_id,treatment_id:linkFor(o.id).treatment_id||'',laboratory_cost:o.laboratory_cost??linkFor(o.id).cost??0,status:o.status,stage:o.stage,laboratory:o.laboratory,execution_location:execution.get(o),work_description:o.work_description,due_at:o.due_at,received_at:o.received_at}))};
 window.dispatchEvent(new CustomEvent('nexodent:lab-orders-updated'));
}
// Consulta sob demanda por outros módulos: carrega apenas os dados da clínica ativa.
// Não cria despesas, pagamentos ou comissões.

// NexoDent 468 — integração idempotente entre orçamento aprovado e laboratório.
// A classificação pode vir do catálogo, da marcação individual ou de nomes conhecidos.
const normalizeLabName=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
const AUTO_LAB_PATTERN=/(\bcoroa\b|\bponte\b|\bplaca\s+(?:de\s+)?bruxismo\b|\bplaca\s+miorrelaxante\b|\bplaca\s+miorelaxante\b|\bceromero\b|\bprotocolo\b|\bprotese\b|\bppr\b|\bpt\b|\bfaceta\b|\blente\s+de\s+contato\b|\binlay\b|\bonlay\b)/i;
function catalogProcedureFor(item){
 const name=normalizeLabName(item?.proc||'');
 return (db.pr||[]).find(procedure=>normalizeLabName(procedure.nome)===name);
}
function itemRequiresLab(item){
 if(!item)return false;
 if(typeof item.labRequired==='boolean')return item.labRequired;
 const catalog=catalogProcedureFor(item);
 if(catalog&&typeof catalog.requiresLab==='boolean')return catalog.requiresLab;
 return AUTO_LAB_PATTERN.test(normalizeLabName(item.proc||''));
}
window.NexoLabRequiresItem=itemRequiresLab;
window.NexoLabSyncApprovedBudget=async function(patient,budget,options={}){
 if(!patient||!budget||budget.status!=='Aprovado')return {created:0,eligible:0};
 const requestedIds=Array.isArray(options.itemIds)?new Set(options.itemIds.map(String)):null;
 const scope=clinic();
 const prices=options.prices??(cloud()&&scope&&canEdit()?await approvalPrices():[]);
 const matches=it=>prices.filter(r=>r.active!==false&&normalizeLabName(r.procedure_name)===normalizeLabName(it.proc));
 const entries=(Array.isArray(budget.itens)?budget.itens:[]).filter(it=>it?.id&&budget.id&&(
  options.force&&requestedIds?requestedIds.has(String(it.id)):itemRequiresLab(it)||(it.labRequired!==false&&matches(it).length)
 ));
 if(!entries.length)return {created:0,eligible:0};
 if(!canEdit())throw Error('Sem permissão para criar trabalhos laboratoriais.');
 if(cloud()&&!clinic())throw Error('Selecione uma clínica para sincronizar o Laboratório.');
 if(!cloud()&&loadedClinic!=='local'){orders=localRead();loadedClinic='local';}
 let created=0,marked=0;
 const planned=[];
 for(const it of entries){
  const sourceKey=['orcamento',String(budget.id),String(it.id)].join(':');
  if(scope!==clinic()||!canEdit())throw Error('Clínica ou acesso alterado.');
  if(it.labSentAt&&orders.some(o=>o.clinic_id===scope&&o.auto_source_key===sourceKey))continue;
  const offers=matches(it);
  const qty=Number(it.qtd||1);
  if(!Number.isSafeInteger(qty)||qty<1)throw Error('Quantidade inválida.');
  const offer=offers.length>1?await chooseLaboratory(it,offers,qty):offers[0];
  if(scope!==clinic()||!canEdit())throw Error('Clínica ou acesso alterado.');
  planned.push({it,sourceKey,offer,qty});
 }
 for(const {it,sourceKey,offer,qty} of planned){
  if(scope!==clinic()||!canEdit()||budget.status!=='Aprovado')throw Error('Confira a clínica, o acesso e o orçamento.');
  const body={id:crypto.randomUUID(),created_at:stamp(),updated_at:stamp(),clinic_id:clinic(),patient_id:String(patient.id),laboratory:offer?.laboratory||'A definir',
   work_description:String(it.proc||'Trabalho laboratorial').slice(0,240),shade:'',teeth:String(it.dente||''),
   stage:'Planejamento',status:'Pendente',observation_reason:'',instructions:'Gerado automaticamente após aprovação do orçamento.',
   history:[{at:stamp(),text:'Trabalho criado automaticamente a partir de orçamento aprovado.'}],comments:[],
   treatment_id:it.tid?String(it.tid):null,laboratory_cost:offer?Math.round(Number(offer.cost)*100)*qty/100:0,auto_source_key:sourceKey};
  if(cloud()){
   // A chave única por clínica/orçamento/item impede duplicidade entre dispositivos.
   // Ignore-duplicates preserva as etapas e os custos de um trabalho já existente.
   const result=await OralCloud.request('/rest/v1/nexodent_lab_orders?on_conflict=clinic_id,auto_source_key',{
    method:'POST',body,headers:{Prefer:'resolution=ignore-duplicates,return=representation'}
   });
   if(scope!==clinic())throw Error("Clínica alterada.");
   if(Array.isArray(result))created+=result.length;
   else if(result)created++;
  }else{
   const exists=orders.some(order=>String(order.auto_source_key||'')===sourceKey);
   if(!exists){orders.unshift(body);created++;}
  }
  if(offer&&it.labRequired===undefined){it.labRequired=true;marked++;}
  if(!it.labSentAt){it.labSentAt=stamp();it.labSentBy=options.force?'manual':'automatic';marked++;}
 }
 if(marked)save();
 if(cloud()&&created&&!options.deferRefresh)await fetchOrders(true);
 else if(!cloud()&&created){localWrite();publishOrders();}
 return {created,eligible:entries.length};
};
let priceRows=[],priceClinic=null,priceBusy=false,priceError='';
function chooseLaboratory(item,offers,qty){
 return new Promise((resolve,reject)=>{
  const dialog=document.createElement('dialog');
  dialog.className='card';
  dialog.innerHTML=`<form method="dialog"><h3>Escolha o laboratório</h3>
   <p>${safe(item.proc)} · ${qty} unidade(s) ${safe(item.dente)}</p>
   <label>Fornecedor e custo total<select required><option value="">Selecione</option>
   ${offers.map((r,i)=>`<option value="${i}">${safe(r.laboratory)} · ${money(r.cost*qty)}</option>`).join('')}</select></label>
   <div class="nxlab-actions"><button value="ok">Confirmar</button><button formnovalidate value="cancel">Cancelar</button></div></form>`;
  dialog.onclose=()=>{
   const choice=offers[dialog.querySelector('select').value];
   dialog.remove();
   if(dialog.returnValue==='ok'&&choice)resolve(choice);
   else reject(Error('Seleção de laboratório cancelada.'));
  };
  document.body.append(dialog);
  dialog.showModal();
 });
}
const missingCatalog=err=>['PGRST205','42P01'].includes(err.code)||/could not find the table .*lab_price_catalog/i.test(err.message);
const priceMessage=err=>missingCatalog(err)?'O catálogo de preços ainda não foi instalado no Supabase. Aplique as migrações do catálogo para salvar preços.':err.message;
async function approvalPrices(){
 try{return await readPrices();}
 catch(err){
  // Instalações que ainda não receberam a tabela mantêm o fluxo anterior.
  if(missingCatalog(err))return [];
  throw err;
 }
}
function sharedPrices(){
 return Array.isArray(db.labPriceCatalog)?db.labPriceCatalog.filter(r=>r.clinic_id===clinic()):[];
}
let settingsClinic=null;
async function readPrices(){
 const scope=clinic();
 try{
  const remote=await readPriceTable();
  if(scope!==clinic())throw Error('Clínica alterada.');
  settingsClinic=null;
  const same=(a,b)=>normalizeLabName(a.laboratory)===normalizeLabName(b.laboratory)&&normalizeLabName(a.procedure_name)===normalizeLabName(b.procedure_name);
  return remote.concat(sharedPrices().filter(item=>!remote.some(r=>same(item,r))));
 }catch(err){
  if(!missingCatalog(err)||scope!==clinic()||!ME?.admin||!window.OralCloudSync?.flush)throw err;
  settingsClinic=scope;
  return sharedPrices();
 }
}
async function writePrice(scope,rid,body){
 const cached=sharedPrices();
 const index=cached.findIndex(r=>r.id===rid);
 if(settingsClinic===scope||index>=0){
  if(!ME?.admin||scope!==clinic()||!navigator.onLine||!window.OralCloudSync?.flush)throw Error('Conecte-se como administrador para salvar os preços.');
  if(rid&&index<0)throw Error('Atualize o catálogo antes de editar.');
  const item={...(cached[index]||{id:crypto.randomUUID(),clinic_id:scope,active:true}),...body};
  if(priceRows.some(r=>r.id!==item.id&&normalizeLabName(r.laboratory)===normalizeLabName(item.laboratory)&&normalizeLabName(r.procedure_name)===normalizeLabName(item.procedure_name)))throw Error('Preço já cadastrado. Use Editar ou Reativar.');
  if(index<0)cached.push(item);else cached[index]=item;
  db.labPriceCatalog=cached;
  save();
  await window.OralCloudSync.flush();
  if(scope!==clinic()||window.OralCloudSync.dirty)throw Error('A sincronização está pendente. Confira antes de cadastrar novamente.');
  return [item];
 }
 return OralCloud.request('/rest/v1/nexodent_lab_price_catalog'+(rid?'?id=eq.'+encodeURIComponent(rid)+'&clinic_id=eq.'+encodeURIComponent(scope):''),{method:rid?'PATCH':'POST',body:rid?body:{...body,clinic_id:scope},headers:{Prefer:'return=representation'}});
}
async function readPriceTable(){
 const id=clinic(),rows=[];
 for(let offset=0;offset<20000;offset+=500){
  const page=await OralCloud.request('/rest/v1/nexodent_lab_price_catalog?select=*&clinic_id=eq.'+encodeURIComponent(id)+'&order=laboratory.asc,procedure_name.asc,id.asc&limit=500&offset='+offset);
  if(clinic()!==id||!Array.isArray(page))throw Error('Catálogo indisponível');
  rows.push(...page);
  if(page.length<500)return rows;
 }
 throw Error('Catálogo excedeu o limite de consulta.');
}
async function refreshPrices(){
 if(priceBusy||!cloud()||!clinic())return;const id=clinic();priceBusy=true;
 try{const rows=await readPrices();if(clinic()===id){priceRows=rows;priceError='';}}catch(e){if(clinic()===id)priceError=priceMessage(e);}finally{if(clinic()===id)priceClinic=id;priceBusy=false;renderLab();}
}
function priceHtml(){
 if(priceClinic!==clinic()&&!priceBusy&&cloud()&&clinic())setTimeout(refreshPrices,0);
 const rows=priceClinic===clinic()?priceRows:[];
 const suggestions=values=>[...new Set(values.filter(Boolean))].map(value=>`<option value="${safe(value)}"></option>`).join('');
 const names=new Map();
 for(const row of rows){
  const name=row.laboratory.trim().replace(/\s+/g,' ');
  if(row.active!==false)names.set(name.normalize('NFC').toLocaleLowerCase('pt-BR'),name);
 }
 const labs=suggestions([...names.values()]);
 const procedures=suggestions([...rows.map(r=>r.procedure_name),...(db.pr||[]).map(p=>p.nome)]);
 return `<section class="card"><h3>Laboratórios e procedimentos</h3><p>Os preços novos não alteram trabalhos anteriores.</p><p role="status">${safe(priceError||(priceBusy?'Carregando…':''))}</p>${canEdit()&&cloud()&&priceClinic===clinic()?`<datalist id="nxlab-labs">${labs}</datalist><datalist id="nxlab-procs">${procedures}</datalist><form class="nxlab-grid" id="nxlab-price-form"><input type="hidden" id="nxlab-price-id"><label class="nxlab-field">Laboratório<input list="nxlab-labs" id="nxlab-price-lab" required maxlength="160"></label><label class="nxlab-field">Procedimento<input list="nxlab-procs" id="nxlab-price-proc" required maxlength="240"></label><label class="nxlab-field">Custo unitário (R$)<input max="9999999999.99" id="nxlab-price-cost" type="number" min="0" step="0.01" required></label><button type="submit">Salvar preço</button><button type="reset" class="ghost">Limpar</button></form>`:''}<div class="nxlab-money-scroll"><table class="nxlab-money-table"><thead><tr><th>Laboratório</th><th>Procedimento</th><th>Custo</th><th>Ações</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${safe(r.laboratory)}</td><td>${safe(r.procedure_name)}</td><td>${money(r.cost)}</td><td>${canEdit()?`<button type="button" data-lab="price-edit" data-id="${safe(r.id)}">Editar</button> <button type="button" data-lab="price-toggle" data-id="${safe(r.id)}">${r.active===false?'Reativar':'Remover preço'}</button>`:''}</td></tr>`).join('')}</tbody></table></div></section>`;
}
document.addEventListener('reset',e=>{
 if(e.target.id==='nxlab-price-form')$id('nxlab-price-id').value='';
});
document.addEventListener('submit',async e=>{
 if(e.target.id!=='nxlab-price-form')return;e.preventDefault();if(!canEdit()||priceBusy||priceClinic!==clinic()||!clinic())return;
 const id=clinic(),rid=$id('nxlab-price-id').value,body={laboratory:$id('nxlab-price-lab').value.trim(),procedure_name:$id('nxlab-price-proc').value.trim(),cost:Number($id('nxlab-price-cost').value)};
 if(!body.laboratory||!body.procedure_name||!Number.isFinite(body.cost)||body.cost<0)return;
 priceBusy=true;e.target.querySelector('button').disabled=true;
 try{const result=await writePrice(id,rid,body);if(!Array.isArray(result)||result.length!==1)throw Error('Banco não confirmou o cadastro.');if(clinic()===id){priceRows=await readPrices();priceError='';}}catch(err){if(clinic()===id)priceError=err.code==='23505'?'Preço já cadastrado. Use Editar para alterá-lo.':priceMessage(err);}finally{
  priceBusy=false;
  if(id===clinic()&&priceError&&e.target.isConnected){
   e.target.querySelector('button').disabled=false;
   e.target.closest('section').querySelector('[role=status]').textContent=priceError;
  }else renderLab();
 }
});
window.addEventListener('nexodent:signed-out',()=>{settingsClinic=null;priceRows=[];priceClinic=null;priceError='';});

async function syncAllApprovedBudgets(){
 if(!canEdit())throw Error('Sem permissão para encaminhar trabalhos ao Laboratório.');
 const scope=clinic(),prices=cloud()?await approvalPrices():[];
 const patients=(db.p||[]).filter(patient=>!patient.arq),results=[];
 for(const patient of patients){
  for(const budget of (patient.orcs||[]).filter(item=>!item.archivedAt&&item.status==='Aprovado')){
   if(scope!==clinic())throw Error('Clínica alterada.');
   const result=await window.NexoLabSyncApprovedBudget(patient,budget,{deferRefresh:true,prices});
   results.push(result);
  }
 }
 if(cloud())await fetchOrders(true);else{localWrite();publishOrders();}
 return {created:results.reduce((sum,item)=>sum+item.created,0),eligible:results.reduce((sum,item)=>sum+item.eligible,0)};
}

window.NexoLabLoad = async function(force=false){
 if(!allowed())throw new Error('Sem permissão para consultar laboratório.');
 await fetchOrders(!!force);
 if(error)throw new Error(error);
 return window.NexoLabRead;
};
function allowed(){return typeof pmSee!=='function'||pmSee('lab')&&pmSee('pac');}
function canEdit(){return typeof pmLvl!=='function'||pmLvl('lab')>=2&&pmLvl('pac')>=2;}
function renderLab(){if(isLab()&&typeof render==='function')render();}
function fetchOrders(force=false){
 const context=clinic()||'local';
 if(fetchTask&&fetchTaskClinic===context)return fetchTask;
 const sequence=++orderEpoch;fetchTaskClinic=context;
 const task=fetchOrdersImpl(force,sequence);fetchTask=task;
 task.finally(()=>{if(fetchTask===task)fetchTask=null;}).catch(()=>{});
 return task;
}
async function fetchOrdersImpl(force=false,sequence){
 if(!allowed())return;
 const id=clinic();
 if(cloud()&&!id){standalone=[];orders=[];loadedClinic=null;error='Selecione uma clínica para consultar os trabalhos.';renderLab();return;}
 if(!force&&(loadedClinic===(id||'local')||loadAttemptedClinic===(id||'local')))return;
 loadAttemptedClinic=id||'local';
 loading=true;error='';renderLab();
 try{
  if(cloud()){
   const data=[];
   for(let offset=0;offset<20000;offset+=500){
    const page=await OralCloud.request('/rest/v1/nexodent_lab_orders?select=*&clinic_id=eq.'+encodeURIComponent(id)+'&order=id.asc&limit=500&offset='+offset);
    if(sequence!==orderEpoch||clinic()!==id)return;
    if(!Array.isArray(page))throw Error('Resposta de trabalhos inválida.');
    data.push(...page);
    if(page.length<500)break;
    if(offset===19500)throw Error('Limite de segurança atingido. Consulta incompleta; totais bloqueados.');
   }
   standalone=data.filter(o=>o.auto_source_key?.startsWith("avulso:"));
   orders=data.filter(o=>!o.auto_source_key?.startsWith("avulso:")).sort((a,b)=>String(b.updated_at||'').localeCompare(String(a.updated_at||''))||String(a.id).localeCompare(String(b.id)));
  }else {standalone=[];orders=localRead();}
  loadedClinic=id||'local';publishOrders();
  // A tela principal não deve esperar pela recuperação histórica para aparecer.
  // As rotinas usam chaves estáveis e continuam em segundo plano, sem bloquear a interface.
  Promise.resolve().then(async()=>{
   try{
    if(window.NexoBackfillCareEvolution)await window.NexoBackfillCareEvolution();
    if(window.NexoBackfillLabEvolution)await window.NexoBackfillLabEvolution(orders);
   }catch(backfillError){console.error('Falha ao recuperar evolução histórica:',backfillError);}
  });
 }catch(e){if(sequence!==orderEpoch)return;standalone=[];orders=[];loadedClinic=null;error='Não foi possível carregar os trabalhos: '+(e.message||'erro de conexão');}
 finally{if(sequence===orderEpoch){loading=false;renderLab();}}
}
function input(label,id,value='',type='text',extra=''){
 return `<label class="nxlab-field"><span>${label}</span><input id="${id}" type="${type}" value="${safe(value)}" ${extra}></label>`;
}
function select(label,id,values,value){return `<label class="nxlab-field"><span>${label}</span><select id="${id}">${options(values,value)}</select></label>`;}
function textarea(label,id,value=''){return `<label class="nxlab-field nxlab-wide"><span>${label}</span><textarea id="${id}" rows="3">${safe(value)}</textarea></label>`;}
function patientName(id){return db.p?.find(p=>String(p.id)===String(id))?.nome||'Paciente não encontrado';}
// Integração de consulta: utiliza tratamentos já cadastrados, sem modificar registros financeiros.
function patientTreatments(pid){
 const patient=(db.p||[]).find(p=>String(p.id)===String(pid));
 return Array.isArray(patient?.trat)?patient.trat:[];
}
// Vínculos auxiliares por instalação: não alteram o esquema Supabase nem os lançamentos.
const linkKey=()=>`nexodent:lab-links:v1:${clinic()||'local'}`;
function linksRead(){try{return JSON.parse(localStorage.getItem(linkKey())||'{}')}catch(_){return {}}}
function linkFor(id){const order=orders.find(o=>String(o.id)===String(id));if(order&&(order.treatment_id!=null||order.laboratory_cost!=null))return {treatment_id:String(order.treatment_id||''),cost:Number(order.laboratory_cost)||0};return linksRead()[String(id)]||{}}
function saveLink(id,tid,cost){const all=linksRead();all[String(id)]={treatment_id:String(tid||''),cost:Number(cost)||0};localStorage.setItem(linkKey(),JSON.stringify(all));}
function missingTreatment(o){
 const tid=String(linkFor(o.id).treatment_id||'');
 const p=(db.p||[]).find(p=>String(p.id)===String(o.patient_id));
 // Só sinaliza órfão quando a lista de tratamentos está efetivamente carregada.
 return !!(tid&&Array.isArray(p?.trat)&&!p.trat.some(t=>String(t.id)===tid));
}
function linkedTreatment(o){const link=linkFor(o.id);return patientTreatments(o.patient_id).find(t=>String(t.id)===link.treatment_id);}
function treatmentLabel(t){return [t.proc||t.nome||t.procedimento||t.descricao||t.tipo||'Procedimento',t.dente?'Dente '+t.dente:'',money(t.valor)].filter(Boolean).join(' · ');}
function money(v){return Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});}
function isoToday(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');}
function validateOrder(f,original){
 // Datas de envio, previsão e recebimento são opcionais: nunca bloqueiam o salvamento.
 const duplicate=orders.some(o=>o.id!==original?.id&&String(o.patient_id)===String(f.patient_id)&&String(o.laboratory||'').trim().toLowerCase()===f.laboratory.toLowerCase()&&String(o.work_description||'').trim().toLowerCase()===f.work_description.toLowerCase()&&!['Cancelado','Entregue'].includes(o.status));
 if(duplicate&&!confirm('Já existe um trabalho em aberto com o mesmo paciente, laboratório e descrição. Deseja cadastrar mesmo assim?'))return 'cancel';
 return '';
}

function treatmentSummary(pid){
 const list=patientTreatments(pid);
 if(!list.length)return '<span>Nenhum tratamento cadastrado para este paciente.</span>';
 const completed=list.filter(t=>t.vid||['concluído','concluido','realizado'].includes(String(t.status||'').toLowerCase()));
 const cost=list.reduce((sum,t)=>sum+(Number(t.custo)||0),0);
 return `<span><b>Tratamentos:</b> ${list.length} (${completed.length} concluídos)</span><span><b>Custos cadastrados:</b> ${safe(money(cost))}</span>`;
}
function form(o={}){
 const patients=(db.p||[]).filter(p=>!p.arq),where=execution.get(o)||(!o.id?'laboratory':''),internal=where==='clinic';
 return `<section class="${o.id?'':'card '}nxlab-form" tabindex="-1" style="scroll-margin-top:120px;${o.id?'padding:16px 20px':''}"><h3>${o.id?'Editar trabalho':o.related?'Adicionar trabalhos ao paciente':'Novo trabalho'}</h3>
 ${o.related?'<p class="note">Informe quantos trabalhos novos deseja adicionar. Cada trabalho terá seu próprio registro e custo.</p>':''}
 <div class="nxlab-grid"><label class="nxlab-field"><span>Paciente *</span><select id="nxlab-patient" aria-label="Selecionar paciente">${labPatientOptions(patients,o.patient_id)}</select><small id="nxlab-patient-count">${o.patient_id?'Paciente selecionado':patients.length+' pacientes disponíveis. Escolha um nome na lista.'}</small></label>

 <label class="nxlab-field"><span>Local de execução *</span><select id="nxlab-execution"><option value=""${!where?' selected':''}>Selecione o local</option><option value="laboratory"${where==='laboratory'?' selected':''}>Laboratório externo</option><option value="clinic"${internal?' selected':''}>Na clínica</option></select><small>A escolha do local não registra nem quita pagamentos.</small></label>
 ${!o.id?input('Quantidade de trabalhos','nxlab-quantity',1,'number','min="1" max="50" step="1"'):''}
 ${input(o.id?'Valor a pagar ao laboratório (se houver)':'Valor a pagar por trabalho (se houver)','nxlab-cost',linkFor(o.id).cost||0,'number','min="0" step="0.01"')}
 <label class="nxlab-field"><span id="nxlab-responsible-label">${internal?'Responsável pelo trabalho (opcional)':'Laboratório responsável (opcional)'}</span><input id="nxlab-lab" type="text" maxlength="160" value="${safe(o.laboratory==='A definir'?'':o.laboratory||'')}"><small>Para execução interna sem laboratório externo, deixe o valor a pagar em zero.</small></label>
 ${input('Trabalho a realizar *','nxlab-work',o.work_description,'text','maxlength="240" required')}
 ${input('Cor / escala (ex.: A2)','nxlab-shade',o.shade,'text','maxlength="80"')}
 ${input('Dente(s) / região','nxlab-teeth',o.teeth,'text','maxlength="80"')}
 <div id="nxlab-sent-field"${internal?' hidden':''}>${input('Data de envio','nxlab-sent',date(o.sent_at),'date')}</div>
 ${input('Previsão de entrega','nxlab-due',date(o.due_at),'date')}
 <div id="nxlab-received-field"${internal?' hidden':''}>${input('Data de recebimento','nxlab-received',date(o.received_at),'date')}</div>
 ${select('Etapa atual','nxlab-stage',execution.stages(STAGES,where),o.stage||STAGES[0])}
 ${textarea('Motivo da observação (obrigatório se Em observação)','nxlab-observation',o.observation_reason)}
 ${textarea('Instruções para o trabalho','nxlab-instructions',o.instructions)}
 </div><div class="nxlab-actions"><button type="button" data-lab="save">${o.id?'Salvar alterações':'Cadastrar trabalho'}</button><button class="ghost" type="button" data-lab="cancel">Cancelar</button></div></section>`;
}
const paymentMethods=['Pix','Dinheiro','Transferência','Cartão','Boleto','Outro'];
function canPayHistorical(){
 return cloud()&&!!clinic()&&typeof pmLvl==='function'&&pmLvl('vd')>=2&&
  (!window.NexoModules||window.NexoModules.isAllowed('finance')===true);
}
function historicalCompletion(o){
 if(!canEdit()||['Entregue','Cancelado'].includes(o.status))return '';
 const id=safe(o.id);
 const laboratory=['a definir','na clínica','na clinica'].includes(o.laboratory?.trim().toLowerCase())?'':o.laboratory;
 const payment=canPayHistorical()?`<div class="nxlab-grid">
 ${input('Valor já pago ao laboratório (R$)','nxlab-paid-amount-'+id,'','number','min="0.01" max="999999999999.99" step="0.01"')}
 ${input('Laboratório que recebeu','nxlab-paid-lab-'+id,laboratory,'text','maxlength="160"')}
 ${input('Data real do pagamento','nxlab-paid-date-'+id,'','date','max="'+isoToday()+'"')}
 ${select('Forma de pagamento','nxlab-paid-method-'+id,['',...paymentMethods],'')}
 </div><p>Preencha o valor apenas se houve pagamento. A saída entra no caixa na data real informada.</p>`:'';
 return `<details class="nxlab-timeline nxlab-retroactive"><summary>Dar baixa retroativa</summary>
 <p>A data informada será usada como referência para o custo do trabalho. Se já houver uma data de recebimento, ela ficará registrada no histórico.</p>
 ${input('Data de referência da baixa','nxlab-completion-'+safe(o.id),'','date','required max="'+isoToday()+'"')}
 ${payment}
 <p role="alert" hidden></p>
 <button type="button" data-lab="complete" data-id="${safe(o.id)}">Confirmar baixa retroativa</button></details>`;
}
function nextStages(o){
 if(['Entregue','Cancelado'].includes(o.status))return [];
 const stages=execution.stages(STAGES,execution.get(o));
 return stages.slice(stages.indexOf(o.stage)+1);
}
function advancePanel(o,stages){
 const id=safe(o.id);
 return `<div class="nxlab-timeline" id="nxlab-advance-${id}" hidden>
  <div class="nxlab-grid">
   ${select('Nova etapa','nxlab-next-'+id,stages,stages[0])}
   <label class="nxlab-field"><span>Comentário (opcional)</span><textarea id="nxlab-stage-note-${id}" maxlength="500" rows="2"></textarea></label>
  </div>
  <p role="alert" hidden></p>
  <div class="nxlab-actions"><button type="button" class="sm" data-lab="advance-save" data-id="${id}">Confirmar etapa</button><button type="button" class="ghost sm" data-lab="advance-cancel" data-id="${id}">Cancelar</button></div>
 </div>`;
}
function card(o){
 const stages=canEdit()?nextStages(o):[];
 const events=Array.isArray(o.history)?o.history:[];
 const comments=Array.isArray(o.comments)?o.comments:[];
 const obs=o.status==='Em observação';
 const expanded=String(view.labExpanded||'')===String(o.id)||String(editing)===String(o.id);
 return `<article class="card nxlab-card ${expanded?'nxlab-expanded':'nxlab-collapsed'}"><button type="button" class="nxlab-summary" data-lab="toggle" data-id="${safe(o.id)}" aria-expanded="${expanded}" aria-label="${expanded?'Recolher':'Mostrar'} detalhes de ${safe(patientName(o.patient_id))}"><span class="nexo-care-avatar" aria-hidden="true">${safe(String(patientName(o.patient_id)||"").trim().split(/\s+/).filter(Boolean).slice(0,2).map(n=>Array.from(n)[0]).join("").toLocaleUpperCase("pt-BR"))}</span><span class="nxlab-summary-name"><strong>${safe(patientName(o.patient_id))}</strong><span class="nxlab-sub">${safe(o.work_description)} · ${safe(o.teeth||'Sem região')} · ${safe(execution.label(execution.get(o)))}</span></span><span class="nxlab-summary-stage nxlab-pill ${o.status==='Entregue'?'nexo-care-done':obs?'nexo-care-warning':'nexo-care-neutral'}">${safe(o.stage||'—')}</span><span class="nxlab-summary-right"><span class="nxlab-chevron" aria-hidden="true">›</span></span></button>${expanded?(String(editing)===String(o.id)?form(o):`
 <div class="nxlab-details"><span><b>Local de execução:</b> ${safe(execution.label(execution.get(o)))}</span><span><b>Responsável:</b> ${safe(o.laboratory)}</span><span><b>Cor:</b> ${safe(o.shade||'—')}</span><span><b>Etapa:</b> ${safe(o.stage)}</span><span><b>Envio:</b> ${safe(date(o.sent_at)||'—')}</span><span><b>Entrega prevista:</b> ${safe(date(o.due_at)||'—')}</span><span><b>Recebido:</b> ${safe(date(o.received_at)||'—')}</span>${treatmentSummary(o.patient_id)}<span><b>Custo laboratório:</b> ${safe(money(linkFor(o.id).cost))}</span></div>
 ${missingTreatment(o)?'<p class="nxlab-note"><b>Atenção:</b> o procedimento vinculado foi excluído do prontuário. Este trabalho não aparece na lista Em aberto; use Excluir para removê-lo definitivamente.</p>':''}
 ${obs?`<p class="nxlab-note"><b>Em observação:</b> ${safe(o.observation_reason||'Motivo não informado')}</p>`:''}
 ${o.instructions?`<p><b>Instruções:</b> ${safe(o.instructions)}</p>`:''}
 ${window.NexoOrthoPhotos&&db.p?.find(p=>String(p.id)===String(o.patient_id))?NexoOrthoPhotos.gallery(db.p.find(p=>String(p.id)===String(o.patient_id)),'lab:'+o.id):''}
 <div class="nxlab-actions"><button class="ghost sm" data-lab="details" data-id="${safe(o.id)}">Histórico e comentários (${events.length+comments.length})</button>${canEdit()?`<button class="ghost sm" data-lab="edit" data-id="${safe(o.id)}">Editar</button><button type="button" class="ghost sm" data-lab="add-related" data-id="${safe(o.id)}">+ Adicionar trabalhos</button>${stages.length?`<button type="button" class="sm" data-lab="advance" data-id="${safe(o.id)}" aria-expanded="false" aria-controls="nxlab-advance-${safe(o.id)}">Avançar etapa →</button>`:''}<button class="danger sm" data-lab="delete" data-id="${safe(o.id)}">Excluir trabalho</button>`:''}</div>
 ${stages.length?advancePanel(o,stages):''}
 ${historicalCompletion(o)}
 ${view.labDetails===o.id?`<div class="nxlab-timeline">${events.slice().reverse().map(h=>`<div><small>${safe(new Date(h.at).toLocaleString('pt-BR'))}</small> · ${safe(h.text)}</div>`).join('')}${comments.map(c=>`<div><small>${safe(new Date(c.at).toLocaleString('pt-BR'))}</small> · 💬 ${safe(c.text)}</div>`).join('')||'<p>Sem comentários.</p>'}${canEdit()?`<label class="nxlab-field"><span>Novo comentário</span><textarea id="nxlab-comment-${safe(o.id)}" maxlength="2000" rows="2" placeholder="Registre orientações, ajustes, ocorrências..."></textarea></label><button class="sm" data-lab="comment" data-id="${safe(o.id)}">Adicionar comentário</button>`:''}</div>`:''}
 `):''}
 </article>`;
}
function style(){return `<style>
#nxlab-price-form{align-items:end;margin-bottom:14px}
#nxlab-price-form>label{margin:0!important;padding:0!important;display:flex;flex-direction:column;gap:5px}
#nxlab-price-form>button,#nxlab-price-form input:not([type=hidden]){box-sizing:border-box;width:100%;height:34px!important;min-height:34px!important;margin:0!important;padding-block:0!important}
@media(min-width:1200px){#nxlab-price-form{grid-template-columns:repeat(5,minmax(0,1fr))}}
@media(min-width:1200px){.nxlab-actions.nxlab-payable-actions{flex-wrap:nowrap;align-items:stretch}.nxlab-payable-actions button{min-width:0;white-space:normal}}
 .nxlab-card .nxlab-retroactive > summary{color:inherit;gap:8px;width:fit-content}
 .nxlab-retroactive > summary::before{content:'';width:7px;height:7px;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(-45deg)}
 .nxlab-retroactive[open] > summary::before{transform:rotate(45deg)}
 .nxlab-retroactive > summary:focus-visible{outline:2px solid currentColor;outline-offset:3px}

 .nxlab-card.nxlab-collapsed{padding:0 !important;overflow:hidden;margin:8px 0;box-shadow:none}.nxlab-card.nxlab-expanded{padding:0 0 18px !important;overflow:hidden}.nxlab-summary{display:flex;align-items:center;gap:20px;width:100%;padding:15px 20px !important;min-height:66px !important;background:transparent !important;color:inherit !important;border:0 !important;text-align:left;cursor:pointer;font:inherit}.nxlab-summary-name{display:flex;flex:1;min-width:0;flex-direction:column;gap:3px}.nxlab-summary-name strong{font-size:14px}.nxlab-summary .nxlab-sub{margin:0;font-size:12px}.nxlab-summary-stage{flex:0 1 auto;font-size:12px;max-width:220px;margin-left:auto;white-space:normal;overflow-wrap:anywhere;text-align:center;border:1px solid #ffd4b2;background:#fff3e8;color:#a65308;border-radius:999px;padding:6px 12px;font-weight:700;line-height:1.25}.nxlab-summary-right{display:flex;align-items:center;gap:18px;margin-left:auto}.nxlab-chevron{font-size:26px;line-height:1;color:#ea7000;transition:transform .2s}.nxlab-expanded .nxlab-chevron{transform:rotate(90deg)}.nxlab-expanded>.nxlab-details,.nxlab-expanded>.nxlab-note,.nxlab-expanded>.nxlab-actions,.nxlab-expanded>.nxlab-timeline,.nxlab-expanded>p{margin-left:20px;margin-right:20px}.nxlab-expanded>.nxlab-actions{margin-top:14px}.nxlab-summary:focus-visible{outline:2px solid #ea7000;outline-offset:-3px}@media(max-width:650px){.nxlab-summary{padding:13px !important;gap:8px;flex-wrap:wrap}.nxlab-summary-stage{flex-basis:auto;order:0;margin-left:auto;max-width:min(100%,220px)}.nxlab-summary-right{gap:8px}.nxlab-expanded>.nxlab-details,.nxlab-expanded>.nxlab-note,.nxlab-expanded>.nxlab-actions,.nxlab-expanded>.nxlab-timeline,.nxlab-expanded>p{margin-left:13px;margin-right:13px}}
 .nxlab-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:0 0 16px}.nxlab-metrics>div{padding:14px;border:1px solid #d9dfe6 !important;background:#ffffff !important;border-radius:12px;display:flex;flex-direction:column;gap:4px}.nxlab-metrics strong{font-size:25px;color:#222222 !important}.nxlab-metrics span{font-size:12px;color:#555555 !important}.nxlab-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:18px}.nxlab-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.nxlab-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px}.nxlab-field{display:flex;flex-direction:column;gap:5px;font-size:13px;font-weight:600}.nxlab-field input,.nxlab-field select,.nxlab-field textarea{width:100%;padding:10px;border:1px solid #d7d7d7;border-radius:9px;background:#fff;color:#222;font:inherit}.nxlab-wide{grid-column:1/-1}.nxlab-card{margin:12px 0}.nxlab-head{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.nxlab-sub{color:#666;margin-top:5px}.nxlab-pill{display:inline-flex;align-items:center;justify-content:center;text-align:center;line-height:1.3;min-height:30px;max-width:190px;white-space:normal;flex-shrink:0;padding:6px 12px;border-radius:99px;background:#fff0df;color:#9a4d00;font-size:12px;font-weight:700}.nxlab-alert{background:#ffe1e1;color:#a70000}.nxlab-details{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:9px;margin-top:14px;font-size:13px}.nxlab-note{background:#fff3e2;border-left:3px solid #f80;padding:10px}.nxlab-timeline{border-top:1px solid #ddd;margin-top:14px;padding-top:12px}.nxlab-timeline>div{padding:7px 0;border-bottom:1px solid #eee}.nxlab-form{margin-bottom:20px}.nxlab-filters{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}.nxlab-filters input,.nxlab-filters select{padding:10px;border:1px solid #ddd;border-radius:8px;min-width:180px}.nxlab-empty{padding:20px;color:#555}.nxlab-error{background:#fff0f0;padding:12px;border-radius:8px;color:#a00000}

 /* NexoDent 105: escala visual exclusiva da pagina Laboratorio. */
 .nxlab-top{margin-bottom:24px;gap:18px}
 .nxlab-top h2{font-size:clamp(24px,2.2vw,30px);font-weight:800;line-height:1.2;letter-spacing:-.025em;margin:0 0 8px;color:#172338}
 .nxlab-top p{font-size:14px;line-height:1.55;color:#64748b;margin:0}
 .nxlab-actions{margin-top:0;gap:10px;align-items:center}
 .nxlab-actions button{font-size:13px;min-height:40px;padding:10px 15px;border-radius:10px;font-weight:700}
 .nxlab-metrics{gap:12px;margin-bottom:22px}
 .nxlab-metrics>div{padding:18px 16px;min-height:94px;border:1px solid #e5eaf1 !important;border-radius:15px;box-shadow:0 5px 16px rgba(28,39,60,.055);justify-content:center;gap:6px}
 .nxlab-metrics strong{font-size:28px;line-height:1.1;font-weight:800;color:#172338 !important}
 .nxlab-metrics span{font-size:13px;line-height:1.4;color:#526176 !important}
 .nxlab-filters{gap:12px;margin-bottom:18px}
 .nxlab-filters input,.nxlab-filters select{font-size:14px;min-height:43px;padding:11px 14px;border:1px solid #dfe5ed;border-radius:12px;background:#fff;color:#243247}
 .nxlab-filters input{flex:1;min-width:220px}
 .nxlab-card{padding:20px !important;border-radius:16px !important;box-shadow:0 6px 20px rgba(28,39,60,.065);margin:14px 0}
 .nxlab-head{gap:16px;align-items:flex-start}
 .nxlab-head strong{font-size:16px;line-height:1.4}
 .nxlab-sub{font-size:13px;line-height:1.5;margin-top:6px}
 .nxlab-details{font-size:14px;line-height:1.6;gap:12px 16px;margin-top:17px}
 .nxlab-pill{font-size:12px;min-height:34px;padding:7px 13px}
 .nxlab-card button{font-size:13px;min-height:36px;border-radius:9px}
 .nxlab-field{font-size:14px}
 .nxlab-field input,.nxlab-field select,.nxlab-field textarea{font-size:14px;min-height:42px}
 @media(max-width:700px){.nxlab-top{align-items:stretch}.nxlab-actions{width:100%}.nxlab-actions button{flex:1}.nxlab-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}.nxlab-metrics>div{padding:14px;min-height:82px}.nxlab-metrics strong{font-size:24px}.nxlab-card{padding:15px !important}.nxlab-filters input,.nxlab-filters select{width:100%;min-width:0}}

 </style>`;}
function carePatients(){
 return (db.p||[]).filter(p=>!p.arq&&(
  (p.protAtivo&&p.protEtapa!=='Tratamento concluído')||
  (p.implAtivo&&p.implEtapa!=='Tratamento concluído')));
}
// Exclusões desta fila são apenas ocultações da lista "A definir"; nunca apagam o paciente ou prontuário.
const careExcludedKey=()=>`nexodent:lab-care-excluded:v1:${clinic()||'local'}`;
function careExcludedRead(){try{const v=JSON.parse(localStorage.getItem(careExcludedKey())||'[]');return Array.isArray(v)?v.map(String):[]}catch(_){return []}}
function careExcludedWrite(ids){localStorage.setItem(careExcludedKey(),JSON.stringify([...new Set(ids.map(String))]));}
function careQueue(){
 if(!loadedClinic||loading||error)return '';
 const excluded=new Set(careExcludedRead());
 const list=carePatients().filter(p=>!excluded.has(String(p.id))&&!orders.some(o=>String(o.patient_id)===String(p.id)&&!['Entregue','Cancelado'].includes(o.status)))
  .filter(p=>!search||labNormalize(p.nome).includes(labNormalize(search)))
  .sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR'));
 if(!list.length)return '';
 return `<details class="card nxlab-care"${view.labCareOpen?' open':''}><summary style="cursor:pointer;font:inherit;font-weight:600;color:var(--text,#243247);padding:4px 0">Prótese e implantes — trabalhos a definir (${list.length})</summary><p class="note">Pacientes em acompanhamento sem trabalho laboratorial em aberto. Defina a peça, o local de execução e o responsável. Esta lista não cria custos nem pagamentos. Remover daqui não exclui o paciente nem o prontuário.</p>${list.map(p=>`<div class="nxlab-actions" style="justify-content:space-between;border-top:1px solid var(--line,#d9dfe6);padding:12px 0"><div><strong>${safe(p.nome)}</strong><p class="note">${[p.protAtivo&&p.protEtapa!=='Tratamento concluído'?'Prótese':'',p.implAtivo&&p.implEtapa!=='Tratamento concluído'?'Implantodontia':''].filter(Boolean).join(' · ')}</p></div>${canEdit()?`<div class="nxlab-actions" style="margin:0;gap:8px"><button type="button" class="ghost sm" data-lab="care-new" data-id="${safe(p.id)}">Cadastrar trabalho</button><button type="button" class="danger sm" data-lab="care-delete" data-id="${safe(p.id)}">Excluir da lista</button></div>`:''}</div>`).join('')}</details>`;
}
window.nexoLabHtml=function(){
 if(!allowed())return '<div class="card">Você não possui permissão para consultar os trabalhos de laboratório.</div>';
 if(loadedClinic!==(clinic()||'local')&&!loading&&loadAttemptedClinic!==(clinic()||'local'))setTimeout(()=>fetchOrders(),0);
 const navigation=`<div class="nxlab-actions nxlab-navigation"><button type="button" data-lab="section-work" aria-pressed="${labSection==='work'}">Trabalhos</button><button type="button" data-lab="section-money" aria-pressed="${labSection==='money'}">Contas dos laboratórios</button><button type="button" data-lab="section-prices" aria-pressed="${labSection==='prices'}">Laboratórios e procedimentos</button></div>`;
 if(labSection==='prices')return style()+navigation+priceHtml();
 if(labSection==='money')return style()+navigation+(window.NexoLabPayables?.html()||'<p>Carregando contas dos laboratórios…</p>');
 const today=isoToday();
 const active=o=>!missingTreatment(o)&&!['Entregue','Cancelado'].includes(o.status);
 const late=o=>active(o)&&!!o.due_at&&date(o.due_at)<today;
 const soon=o=>active(o)&&!!o.due_at&&date(o.due_at)>=today&&date(o.due_at)<=new Date(Date.now()+7*86400000).toLocaleDateString('en-CA');
 const noDeadline=o=>active(o)&&!o.due_at;
 const totals={open:orders.filter(active).length,late:orders.filter(late).length,observed:orders.filter(o=>o.status==='Em observação').length,delivered:orders.filter(o=>o.status==='Entregue').length,soon:orders.filter(soon).length,noDeadline:orders.filter(noDeadline).length};
 const items=orders.filter(o=>filter==='todos'||(!missingTreatment(o)&&(filter==='observacao'?o.status==='Em observação':filter==='atrasados'?late(o):filter==='proximos'?soon(o):filter==='sem-prazo'?noDeadline(o):active(o)))).filter(o=>executionFilter==='all'||execution.get(o)===executionFilter).filter(o=>!search||[patientName(o.patient_id),o.laboratory,execution.label(execution.get(o)),o.work_description,o.teeth].some(t=>String(t||'').toLowerCase().includes(search.toLowerCase())));

 return `${style()}<div class="nxlab-workspace">${navigation}<div class="nxlab-top"><div><h2>Laboratório</h2><p>Controle de trabalhos, etapas, prazos e comunicação.</p></div><div class="nxlab-actions">${canEdit()?'<button type="button" class="primary" data-lab="new">+ Novo trabalho</button><button type="button" class="ghost" data-lab="sync-approved-budgets">Verificar orçamentos aprovados</button>':''}<button class="ghost" data-lab="export">Exportar CSV (filtro atual)</button><button class="ghost" data-lab="refresh">Atualizar</button></div></div>
 ${error?`<p class="nxlab-error">${safe(error)}</p>`:''}${loading?'<p>Carregando trabalhos...</p>':''}
 <div class="nxlab-metrics"><div class="nexo-care-metric"><strong>${totals.open}</strong><i class="nexo-care-metric-icon" aria-hidden="true">${typeof ovIcon==="function"?ovIcon("mt"):""}</i><span>Em aberto</span></div><div class="nexo-care-metric"><strong>${totals.late}</strong><i class="nexo-care-metric-icon" aria-hidden="true">${typeof ovIcon==="function"?ovIcon("hc"):""}</i><span>Atrasados</span></div><div class="nexo-care-metric"><strong>${totals.observed}</strong><i class="nexo-care-metric-icon" aria-hidden="true">${typeof ovIcon==="function"?ovIcon("lem"):""}</i><span>Em observação</span></div><div class="nexo-care-metric"><strong>${totals.delivered}</strong><i class="nexo-care-metric-icon" aria-hidden="true">${typeof ovIcon==="function"?ovIcon("pr"):""}</i><span>Entregues</span></div><div class="nexo-care-metric"><strong>${totals.soon}</strong><i class="nexo-care-metric-icon" aria-hidden="true">${typeof ovIcon==="function"?ovIcon("ag"):""}</i><span>Próximos 7 dias</span></div><div class="nexo-care-metric"><strong>${totals.noDeadline}</strong><i class="nexo-care-metric-icon" aria-hidden="true">${typeof ovIcon==="function"?ovIcon("ag"):""}</i><span>Sem prazo definido</span></div></div>
 ${editing==='new'?form(careDraft||{}):''}
 <div class="nexo-care-list-head"><h2>Trabalhos</h2><span class="nexo-care-count" aria-live="polite">${items.length}</span></div><div class="nxlab-filters nexo-lab-overview-filters" data-ro-ok><label class="nexo-lab-search">Buscar<input id="nxlab-search" type="search" placeholder="Buscar paciente, laboratório ou trabalho" value="${safe(search)}"></label><div class="nexo-care-segments" role="group" aria-label="Filtros rápidos">${[["todos","Todos"],["ativos","Em aberto"],["atrasados","Atrasados"]].map(([v,t])=>`<button type="button" data-lab="quick-filter" data-id="${v}" aria-pressed="${filter===v}">${t}</button>`).join("")}</div><label>Filtrar por<select id="nxlab-filter"><option value="ativos" ${filter==='ativos'?'selected':''}>Em aberto</option><option value="observacao" ${filter==='observacao'?'selected':''}>Em observação</option><option value="atrasados" ${filter==='atrasados'?'selected':''}>Atrasados</option><option value="proximos" ${filter==='proximos'?'selected':''}>Próximos 7 dias</option><option value="sem-prazo" ${filter==='sem-prazo'?'selected':''}>Sem prazo definido</option><option value="todos" ${filter==='todos'?'selected':''}>Todos</option></select></label><label>Local<select id="nxlab-execution-filter"><option value="all"${executionFilter==='all'?' selected':''}>Todos os locais</option><option value="laboratory"${executionFilter==='laboratory'?' selected':''}>Laboratório externo</option><option value="clinic"${executionFilter==='clinic'?' selected':''}>Na clínica</option></select></label></div>
 ${careQueue()}<div>${items.length?items.map(card).join(''):'<div class="card nxlab-empty">Nenhum trabalho encontrado.</div>'}</div></div>`;
};
async function persist(o,additional=[]){
 const records=[o,...additional].map(({_new,...record})=>record);
 if(cloud()){
  const id=clinic();if(!id)throw Error('Clínica não selecionada.');
  const base='/rest/v1/nexodent_lab_orders';
  const body=records.map(record=>({...record,clinic_id:id}));
  if(o._new){
   await OralCloud.request(base+'?on_conflict=id',{method:'POST',body:body.length===1?body[0]:body,headers:{Prefer:'resolution=ignore-duplicates'}});
  }else{
   await OralCloud.request(base+'?id=eq.'+encodeURIComponent(o.id)+'&clinic_id=eq.'+encodeURIComponent(id),{method:'PATCH',body:body[0]});
  }
  if(clinic()!==id)throw Error('A clínica ativa mudou. Confira os trabalhos na clínica de origem.');
  records.forEach(saved=>{
   const ix=orders.findIndex(x=>String(x.id)===String(saved.id));
   if(ix>=0){if(!o._new)orders[ix]={...orders[ix],...saved};}
   else orders.unshift({...saved,clinic_id:id});
  });
  publishOrders();
 }else{
  records.forEach(saved=>{
   const ix=orders.findIndex(x=>x.id===saved.id);
   if(ix>=0){if(!o._new)orders[ix]=saved;}
   else orders.unshift(saved);
  });
  localWrite();
 }
 orderEpoch++;fetchTask=null;
 await fetchOrders(true);
}
function readForm(){const v=id=>($id(id)?.value||'').trim();return {patient_id:v('nxlab-patient'),laboratory:v('nxlab-lab'),work_description:v('nxlab-work'),shade:v('nxlab-shade'),teeth:v('nxlab-teeth'),sent_at:v('nxlab-sent')||null,due_at:v('nxlab-due')||null,received_at:v('nxlab-received')||null,stage:v('nxlab-stage'),status:(orders.find(x=>String(x.id)===String(editing))?.status||'Em andamento'),observation_reason:v('nxlab-observation'),instructions:v('nxlab-instructions')};}
function exportCsv(){
 const fields=['Paciente','Local de execução','Responsável','Trabalho','Dentes','Cor','Etapa','Situação','Envio','Previsão','Recebimento','Observação','Tratamentos cadastrados','Tratamentos concluídos','Custos cadastrados','Tratamento vinculado','Custo laboratório'];
 const today=isoToday();
 const active=o=>!missingTreatment(o)&&!['Entregue','Cancelado'].includes(o.status);
 const filtered=orders.filter(o=>filter==='todos'||(!missingTreatment(o)&&(filter==='observacao'?o.status==='Em observação':filter==='atrasados'?active(o)&&o.due_at&&date(o.due_at)<today:filter==='proximos'?active(o)&&o.due_at&&date(o.due_at)>=today&&date(o.due_at)<=new Date(Date.now()+7*86400000).toLocaleDateString('en-CA'):filter==='sem-prazo'?active(o)&&!o.due_at:active(o)))).filter(o=>executionFilter==='all'||execution.get(o)===executionFilter).filter(o=>!search||[patientName(o.patient_id),o.laboratory,execution.label(execution.get(o)),o.work_description,o.teeth].some(t=>String(t||'').toLowerCase().includes(search.toLowerCase())));
 const rows=filtered.map(o=>[patientName(o.patient_id),execution.label(execution.get(o)),o.laboratory,o.work_description,o.teeth,o.shade,o.stage,o.status,date(o.sent_at),date(o.due_at),date(o.received_at),o.observation_reason,patientTreatments(o.patient_id).length,patientTreatments(o.patient_id).filter(t=>t.vid||['concluído','concluido','realizado'].includes(String(t.status||'').toLowerCase())).length,patientTreatments(o.patient_id).reduce((sum,t)=>sum+(Number(t.custo)||0),0).toFixed(2),linkedTreatment(o)?treatmentLabel(linkedTreatment(o)):'',Number(linkFor(o.id).cost||0).toFixed(2)]);
 const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,v=>"'"+v).replace(/"/g,'""')+'"';
 const csv='\uFEFF'+[fields,...rows].map(row=>row.map(cell).join(';')).join('\r\n');
 const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download='nexodent-laboratorio-'+new Date().toISOString().slice(0,10)+'.csv';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function revealForm(){
 requestAnimationFrame(()=>{const form=document.querySelector('.nxlab-form');if(!form)return;form.focus({preventScroll:true});form.scrollIntoView({block:'start',behavior:'smooth'});});
}
document.addEventListener('toggle',event=>{if(event.target.isConnected&&event.target.matches?.('.nxlab-care'))view.labCareOpen=event.target.open;},true);
async function execute(action,id,button){
 if(action==='price-toggle'){
  const scope=clinic(),row=priceRows.find(r=>String(r.id)===String(id));
  if(!row||priceBusy||!canEdit()||!scope||scope!==priceClinic)return;
  const active=row.active===false;
  if(!active&&!confirm('Remover o preço de '+row.procedure_name+' em '+row.laboratory+'? Os trabalhos anteriores serão mantidos.'))return;
  priceBusy=true;button.disabled=true;
  try{
   const result=await writePrice(scope,id,{active});
   if(result?.[0]?.active!==active)throw Error('Alteração não confirmada.');
   if(scope===clinic()){row.active=active;priceError='';}
  }catch(err){if(scope===clinic())priceError=priceMessage(err);}
  finally{priceBusy=false;renderLab();}
  return;
 }
 if(action==='price-edit'){const row=priceRows.find(r=>String(r.id)===String(id));if(!row||!canEdit()||priceClinic!==clinic())return;$id('nxlab-price-id').value=row.id;$id('nxlab-price-lab').value=row.laboratory;$id('nxlab-price-proc').value=row.procedure_name;$id('nxlab-price-cost').value=row.cost;return;}
 if(action==='section-prices'){if(busy)return;labSection='prices';priceClinic=null;renderLab();return;}
 if(action==='section-work'||action==='section-money'){if(busy)return;labSection=action==='section-money'?'money':'work';renderLab();return;}
 if(action==='export'){if(allowed())exportCsv();return;}
 if(action==='quick-filter'){if(allowed()&&!busy&&['todos','ativos','atrasados'].includes(id)){filter=id;renderLab();}return;}
 if(busy)return;
 if(action==='refresh'){loadedClinic=null;loadAttemptedClinic=null;await fetchOrders(true);return;}
 if(action==='sync-approved-budgets'){
  if(!canEdit())return;
  busy=true;if(button)button.disabled=true;
  try{
   const result=await syncAllApprovedBudgets();
   if(typeof toast==='function')toast(result.created?`${result.created} trabalho(s) novo(s) encaminhado(s) ao Laboratório.`:`Verificação concluída. Nenhum novo trabalho precisava ser criado (${result.eligible} item(ns) elegível(is)).`,4500);
  }catch(err){alert('Não foi possível verificar os orçamentos aprovados: '+(err.message||err));}
  finally{busy=false;if(button)button.disabled=false;renderLab();}
  return;
 }
 if(action==='toggle'){view.labExpanded=String(view.labExpanded||'')===String(id)?null:id;renderLab();return;}
 if(action==='details'){view.labDetails=view.labDetails===id?null:id;renderLab();return;}
 if(!canEdit())return;
 if(action==='care-delete'){
  const patient=carePatients().find(p=>String(p.id)===String(id));if(!patient)return;
  if(!confirm('Remover '+patient.nome+' da lista “Trabalhos a definir”? O cadastro, o prontuário e os tratamentos do paciente serão preservados.'))return;
  const excluded=careExcludedRead();excluded.push(String(id));careExcludedWrite(excluded);renderLab();
  if(typeof toast==='function')toast('Paciente removido da lista A definir. O prontuário foi preservado.');
  return;
 }
 if(action==='care-new'){const p=carePatients().find(p=>String(p.id)===String(id));if(!p)return;careDraft={patient_id:String(p.id),work_description:p.protAtivo?'Prótese':'Implante',shade:p.protCor||'',instructions:'Paciente em acompanhamento de '+[p.protAtivo?'prótese':'',p.implAtivo?'implantodontia':''].filter(Boolean).join(' e ')+'. Definir a peça e confirmar a necessidade laboratorial.'};editing='new';renderLab();revealForm();return;}
 if(action==='new'){careDraft={};editing='new';renderLab();revealForm();return;}
 if(action==='add-related'){
  const source=orders.find(order=>String(order.id)===String(id));
  if(!source)return;
  careDraft={patient_id:source.patient_id,laboratory:source.laboratory,work_description:source.work_description,
   shade:source.shade,execution_location:execution.get(source),related:true};
  editing='new';renderLab();revealForm();return;
 }
 if(action==='cancel'){careDraft=null;editing=null;renderLab();return;}
 if(action==='edit'){editing=id;view.labExpanded=id;renderLab();revealForm();return;}
 if(action==='delete'){
  const target=orders.find(o=>String(o.id)===String(id));if(!target)return;
  if(!confirm('Excluir definitivamente o trabalho de laboratório de '+patientName(target.patient_id)+'? Esta ação não pode ser desfeita.'))return;
  busy=true;try{
   if(cloud()){
    const activeClinic=clinic();
    const removed=await OralCloud.request('/rest/v1/nexodent_lab_orders?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(activeClinic),{method:'DELETE',headers:{'Prefer':'return=representation'}});
    if(!Array.isArray(removed)||removed.length!==1||String(removed[0].id)!==String(id))throw Error('O banco de dados não autorizou a exclusão. Verifique a política DELETE (RLS) da tabela nexodent_lab_orders e as permissões do usuário.');
    await fetchOrders(true);
    if(clinic()!==activeClinic)throw Error('A clínica ativa mudou durante a exclusão. Atualize o Laboratório.');
    if(orders.some(o=>String(o.id)===String(id)))throw Error('O trabalho ainda consta no banco de dados após a exclusão. Atualize e verifique as permissões.');
   }
   else{orders=orders.filter(o=>String(o.id)!==String(id));localWrite();}
   const links=linksRead();delete links[String(id)];localStorage.setItem(linkKey(),JSON.stringify(links));
   if(editing===id)editing=null;publishOrders();renderLab();if(typeof toast==='function')toast('Trabalho excluído.');
  }catch(e){alert('Não foi possível excluir: '+(e.message||'Sem permissão ou erro de conexão'));}
  finally{busy=false;}return;
 }
 const old=orders.find(o=>o.id===id);
 if(action!=='save'&&!old)return;
 const advance=$id('nxlab-advance-'+id);
 if(action==='advance'||action==='advance-cancel'){
  if(!advance)return;
  const opener=advance.closest('.nxlab-card').querySelector('[data-lab="advance"]');
  advance.hidden=action==='advance-cancel'||!advance.hidden;
  opener.setAttribute('aria-expanded',String(!advance.hidden));
  if(advance.hidden){
   $id('nxlab-next-'+id).selectedIndex=0;
   $id('nxlab-stage-note-'+id).value='';
   advance.querySelector('[role="alert"]').hidden=true;
   opener.focus();
  }else $id('nxlab-next-'+id).focus();
  return;
 }
 let o,pendingLink,retroPayment,additional=[];
 if(action==='save'){
  const f=readForm(),where=$id('nxlab-execution')?.value;if(!execution.valid(where)){alert('Escolha o local de execução.');return;}if(where==='clinic'&&!f.laboratory)f.laboratory='Na clínica';if(where==='laboratory'&&!f.laboratory)f.laboratory='A definir';if(!f.patient_id||!f.work_description){alert('Informe o paciente e o trabalho a realizar.');return;}
  if(f.status==='Em observação'&&!f.observation_reason){alert('Informe o motivo da observação.');return;}
  const original=editing==='new'?null:orders.find(x=>x.id===editing);
  const quantity=original?1:Number($id('nxlab-quantity')?.value);
  if(!Number.isInteger(quantity)||quantity<1||quantity>50){alert('Informe uma quantidade inteira de 1 a 50 trabalhos.');return;}
  const invalid=careDraft?.related&&editing==='new'?'':validateOrder(f,original);if(invalid){if(invalid!=='cancel')alert(invalid);return;}
  pendingLink={tid:original&&String(original.patient_id)===String(f.patient_id)?linkFor(original.id).treatment_id||'':'',cost:Number($id('nxlab-cost')?.value||0)};
  if(!Number.isFinite(pendingLink.cost)||pendingLink.cost<0){alert('Informe um custo laboratorial válido.');return;}
  if(where==='clinic'&&pendingLink.cost>0&&f.laboratory==='Na clínica'){alert('Identifique o laboratório responsável pelo valor a pagar ou deixe esse valor em zero para execução somente interna.');return;}
  o={...(original||{}),...f,...(cloud()?{treatment_id:pendingLink.tid||null,laboratory_cost:pendingLink.cost}:{}),id:original?.id||crypto.randomUUID(),history:[...(original?.history||[]),{at:stamp(),text:(original?'Dados e etapa atualizados':'Trabalho cadastrado')+' • Local: '+execution.label(where),execution_location:where}],comments:original?.comments||[],updated_at:stamp(),_new:!original};
  if(!original){
   careDraft=careDraft||{};
   const key=JSON.stringify([clinic(),f,where,pendingLink.cost,quantity]);
   if(careDraft.batch?.key!==key)careDraft.batch={key,ids:Array.from({length:quantity},()=>crypto.randomUUID())};
   const [first,...rest]=careDraft.batch.ids;
   o.id=first;
   additional=rest.map(id=>({...o,id}));
  }
 }else if(action==='complete'){
  if(['Entregue','Cancelado'].includes(old.status))return;
  const field=$id('nxlab-completion-'+id);
  if(!field?.reportValidity())return;
  const reference=field.value;
  const amount=$id('nxlab-paid-amount-'+id);
  const paidAt=$id('nxlab-paid-date-'+id);
  const error=button.closest('details').querySelector('[role="alert"]');
  error.hidden=true;
  if(amount?.value||paidAt?.value||$id('nxlab-paid-method-'+id)?.value){
   const laboratory=$id('nxlab-paid-lab-'+id).value.trim();
   const method=$id('nxlab-paid-method-'+id).value;
   if(!canPayHistorical()||!amount.value||!amount.reportValidity()||!paidAt.value||
     !paidAt.reportValidity()||!laboratory||!paymentMethods.includes(method)){
    error.textContent='Informe o valor, o laboratório, a data real e a forma de pagamento.';
    error.hidden=false;
    return;
   }
   retroPayment={p_clinic:clinic(),p_order_id:id,p_revision:old.updated_at??null,
    p_reference:reference,p_amount:Number(amount.value),p_paid_at:paidAt.value,p_method:method,p_laboratory:laboratory};
   button.disabled=true;
  }
  o={...old,stage:'Entregue ao paciente',status:'Entregue',received_at:reference,history:[
   ...(old.history||[]),{at:stamp(),text:'Baixa retroativa. Data de referência: '+reference+(old.received_at&&date(old.received_at)!==reference?' • Recebimento registrado anteriormente: '+date(old.received_at):'')}
  ],updated_at:stamp()};
 }else if(action==='advance-save'){
  if(!advance||advance.hidden)return;
  const next=$id('nxlab-next-'+id).value;
  if(!nextStages(old).includes(next))return;
  const note=$id('nxlab-stage-note-'+id).value.trim().slice(0,500);
  o={...old,stage:next,status:next==='Recebido na clínica'?'Recebido':next==='Entregue ao paciente'?'Entregue':'Em andamento',received_at:next==='Recebido na clínica'?(old.received_at||isoToday()):old.received_at,history:[...(old.history||[]),{at:stamp(),text:`Etapa: ${old.stage} → ${next}${note?' — '+note:''}`}],updated_at:stamp()};
  button.disabled=true;
 }else if(action==='comment'){
  const txt=($id('nxlab-comment-'+id)?.value||'').trim();if(!txt)return;
  o={...old,comments:[...(old.comments||[]),{at:stamp(),text:txt.slice(0,2000)}],updated_at:stamp()};
 }else return;
 busy=true;
 try{
  if(retroPayment){
   await OralCloud.request('/rest/v1/rpc/nexodent_complete_lab_with_payment',{method:'POST',body:retroPayment});
   if(clinic()!==retroPayment.p_clinic)return;
   await fetchOrders(true);
   if(clinic()!==retroPayment.p_clinic)return;
   window.dispatchEvent(new CustomEvent('nexodent:lab-payments-updated',{detail:{source:'historical-completion'}}));
   if(typeof toast==='function')toast('Baixa retroativa e pagamento registrados.');
   return;
  }
  await persist(o,additional);
  if(action==='save'&&!cloud())for(const record of [o,...additional])saveLink(record.id,pendingLink.tid,pendingLink.cost);
  // Cada avanço de etapa, inclusive a entrega/baixa, também entra no prontuário.
  if(action==='complete'||action==='advance-save'){
   const delivered=o.status==='Entregue'||o.stage==='Entregue ao paciente';
   const eventDate=action==='complete'?(o.received_at||isoToday()):isoToday();
   const oldStage=String(old.stage||'Planejamento'),newStage=String(o.stage||oldStage);
   const label=String(o.work_description||'Trabalho laboratorial');
   const detail=action==='complete'?'Trabalho entregue ao paciente':`Etapa atualizada: ${oldStage} → ${newStage}`;
   if(typeof window.NexoRecordPatientEvolution==='function'){
    await window.NexoRecordPatientEvolution(o.patient_id,{data:eventDate,sourceType:'laboratorio',sourceId:o.id,
     sourceEventKey:['laboratorio',o.id,oldStage,newStage,action].join(':'),
     txt:'[Laboratório] '+label+' — '+detail+(delivered?' | Situação: Entregue':' | Situação: '+String(o.status||'Em andamento'))});
   }else{throw new Error('Integração com a evolução do paciente não foi carregada. Atualize os arquivos do sistema.');}
  }
  publishOrders();
  if(action==='save'){editing=null;careDraft=null;}
  renderLab();
  if(typeof toast==='function')toast(additional.length?`${additional.length+1} trabalhos cadastrados.`:'Trabalho de laboratório atualizado.');}
 catch(e){
  const message='Não foi possível salvar: '+(e.message||'Erro de conexão');
  if(action==='advance-save'||retroPayment){
   const error=(retroPayment?button.closest('details'):advance).querySelector('[role="alert"]');
   error.textContent=message;
   error.hidden=false;
  }else alert(message);
 }
 finally{if(action==='advance-save'||retroPayment)button.disabled=false;busy=false;}
}
function updateExecutionForm(){
 const where=$id('nxlab-execution')?.value,internal=where==='clinic';
 for(const [id,all,get] of [['nxlab-stage',STAGES,execution.stages]]){const el=$id(id);if(!el)continue;const previous=el.value,choices=get(all,where);el.innerHTML=options(choices,choices.includes(previous)?previous:choices[0]);}
 const field=$id('nxlab-lab');if(field)field.required=false;
 const label=$id('nxlab-responsible-label');if(label)label.textContent=internal?'Responsável pelo trabalho (opcional)':'Laboratório responsável (opcional)';
 for(const id of ['nxlab-sent-field','nxlab-received-field'])if($id(id))$id(id).hidden=internal;
}
document.addEventListener('change',e=>{if(e.target.id==='nxlab-execution')updateExecutionForm();});
function labNormalize(t){return String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();}
function labPatientOptions(patients,selected){
 const counts={};patients.forEach(p=>{counts[p.nome]=(counts[p.nome]||0)+1});
 return '<option value="">Selecione o paciente</option>'+patients.slice().sort((a,b)=>String(a.nome).localeCompare(String(b.nome),'pt-BR')).map(p=>`<option value="${safe(p.id)}"${String(p.id)===String(selected)?' selected':''}>${safe(p.nome)}${counts[p.nome]>1?' · '+safe(p.tel||String(p.id)):''}</option>`).join('');
}
document.addEventListener('click',async e=>{
 const button=e.target.closest('[data-lab-budget-add]');if(!button)return;
 e.preventDefault();
 if(button.disabled)return;
 if(!pmAllowed('orcsave',button.dataset)){pmDeny();return;}
 const patient=(db.p||[]).find(item=>String(item.id)===String(button.dataset.pid));
 const budget=patient&&(patient.orcs||[]).find(item=>String(item.id)===String(button.dataset.o));
 const item=budget?.itens?.[Number(button.dataset.i)];
 if(!patient||!budget||!item){toast('Não foi possível localizar o item do orçamento.');return;}
 if(budget.status!=='Aprovado'){toast('Aprove o orçamento antes de encaminhar o trabalho.');return;}
 if(!item.id){toast('Salve o orçamento antes de encaminhar este item.');return;}
 item.labRequired=true;save();button.disabled=true;
 try{
  const result=await window.NexoLabSyncApprovedBudget(patient,budget,{itemIds:[item.id],force:true});
  if(typeof toast==='function')toast(result.created?'Trabalho encaminhado ao Laboratório.':'Este item já estava cadastrado no Laboratório.');
 }catch(err){alert('Não foi possível encaminhar ao Laboratório: '+(err.message||err));}
 finally{button.disabled=false;render();}
});
document.addEventListener('click',e=>{const btn=e.target.closest('[data-lab]');if(btn){e.preventDefault();execute(btn.dataset.lab,btn.dataset.id,btn);}});
let labSearchTimer;
function applyLabSearch(field,keepFocus=false){
 clearTimeout(labSearchTimer);
 if(!field.isConnected||!isLab()||labSection!=='work'||search===field.value)return;
 const pos=field.selectionStart,end=field.selectionEnd;
 search=field.value;renderLab();
 if(keepFocus){const next=$id('nxlab-search');if(next){next.focus({preventScroll:true});try{next.setSelectionRange(pos,end);}catch(_){}}}
}
document.addEventListener('input',e=>{if(e.target.id!=='nxlab-search'||editing)return;clearTimeout(labSearchTimer);const field=e.target,scope=clinic();labSearchTimer=setTimeout(()=>{if(scope===clinic()&&document.activeElement===field)applyLabSearch(field,true);},200);});
document.addEventListener('change',e=>{if(e.target.id==='nxlab-filter'){filter=e.target.value;renderLab();}if(e.target.id==='nxlab-execution-filter'){executionFilter=e.target.value;renderLab();}if(e.target.id==='nxlab-search')applyLabSearch(e.target);});
document.addEventListener('keydown',e=>{if(e.target.id==='nxlab-search'&&e.key==='Enter'){e.preventDefault();applyLabSearch(e.target,true);}});
window.NexoLabOpenFromExpense=async(action,orderId)=>{
 if(!allowed()||busy||(action==='edit'&&!canEdit()))return;
 const activeClinic=clinic();
 view.h='lab';view.id=null;
 labSection=action==='edit'?'work':'money';
 if(action==='edit'){
  filter='todos';search='';executionFilter='all';
  view.labExpanded=orderId;
 }
 renderLab();
 if(action==='account'){await window.NexoLabPayables?.openAccount(orderId);return;}
 if(action==='pay'){await window.NexoLabPayables?.openPayment(orderId);return;}
 await fetchOrders(true);
 if(!isLab()||clinic()!==activeClinic||labSection!=='work')return;
 if(loadedClinic===(activeClinic||'local')&&orders.some(order=>String(order.id)===orderId)){await execute('edit',orderId);return;}
 alert('Não foi possível localizar o trabalho para edição.');
};
window.addEventListener('nexodent:signed-out',()=>{orderEpoch++;fetchTask=null;fetchTaskClinic=null;standalone=[];orders=[];loadedClinic=null;loadAttemptedClinic=null;loading=false;editing=null;careDraft=null;labSection='work';executionFilter='all';window.NexoLabRead=null;});
window.addEventListener('nexodent:clinic-data-loaded',()=>{executionFilter='all';loadedClinic=null;loadAttemptedClinic=null;if(isLab())fetchOrders(true);});
window.addEventListener('focus',()=>{if(isLab())fetchOrders(true);});
})();
