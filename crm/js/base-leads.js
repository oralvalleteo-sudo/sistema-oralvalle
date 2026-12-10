(()=>{'use strict';
const $=id=>document.getElementById(id),box=$('crm-base-leads');if(!box)return;
const model=window.NexoDentBaseLeadsModel;if(!model){console.error('Modelo da Base de Leads não carregado.');return}
let clinicId=null,rows=[],busy=false,activeStatus='todos',selectedLeadId=null,panelMode='edit',rowsLoadedAt=0,loadPromise=null;
const cloud=window.OralCloud,api=(p,o)=>cloud.request('/rest/v1/'+p,o);
const actionPanel=$('base-action-panel');
const actionPanelAnchor=actionPanel?document.createComment('NexoDent action panel position'):null;
if(actionPanel&&actionPanel.parentNode)actionPanel.parentNode.insertBefore(actionPanelAnchor,actionPanel);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const marker='[NEXODENT_BASE_LEAD:',optoutMarker='[NEXODENT_NO_CONTACT]';
const meta=x=>{const n=String(x.notes||''),m=n.match(/\[NEXODENT_BASE_LEAD:([^\]]+)\]/);if(!m)return {};try{return JSON.parse(decodeURIComponent(m[1]))}catch{return {}}};
const strip=n=>String(n||'').replace(/\n?\[NEXODENT_BASE_LEAD:[^\]]+\]/g,'').trim();
const phone=v=>String(v??'').replace(/\D/g,'');
const phoneOf=x=>{
 const candidates=[x?.phone,x?.telefone,x?.celular,x?.whatsapp,x?.mobile,x?.contact_phone,x?.phone_number,x?.telephone,meta(x).phone,meta(x).telefone,meta(x).celular,meta(x).whatsapp];
 const raw=String(candidates.find(v=>v!==null&&v!==undefined&&String(v).trim()&&phone(v))||'').trim(); return raw.startsWith('+')?'+'+phone(raw):raw.startsWith('00')?'+'+phone(raw).slice(2):phone(raw);
};
const phoneFromSheet=norm=>{
 const aliases=new Set(['telefone','telefone1','telefoneprincipal','contato','contato1','celular','celular1','whatsapp','whatsapp1','fone','fone1','phone','phonenumber','mobilenumber','contactphone','numerotelefone','numerocontato']);
 for(const [key,value] of Object.entries(norm||{})){
  const normalized=String(key).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!aliases.has(normalized)||value===null||value===undefined||String(value).trim()==='')continue;
  const digits=phone(value);
  if(digits.length>=8&&digits.length<=13)return String(value).trim();
 }
 return '';
};
const hasOptout=x=>String(x?.notes||'').includes(optoutMarker)||model.statusOf(x)==='nao_deseja_contato';
function noteWith(x,data,event,extra={}){
 const old=meta(x),status=extra.status||model.statusOf(x),at=new Date().toISOString();
 const response=data.response??old.response??'',interest=data.interest??old.interest??'';
 const observation=data.observation??old.observation??'',nextContactAt=data.nextContactAt??old.nextContactAt??x.next_contact_at??'';
 const snapshot={at,event,user:cloud.user?.name||cloud.user?.email||cloud.auth?.user?.email||cloud.user?.id||cloud.auth?.user?.id||'sessão atual',
  status,statusLabel:model.statusLabels[status]||status,response,interest,observation,nextContactAt,...extra};
 const next={...old,...data,history:[...(old.history||[]),snapshot].slice(-100)};
 const stamp=new Date(at).toLocaleString('pt-BR');
 const detail=[response?'Atendimento: '+response:'',interest?'Interesse: '+interest:'',observation?'Observação: '+observation:'',nextContactAt?'Próximo contato: '+formatDateOnly(nextContactAt):''].filter(Boolean).join(' | ');
 const logLine='['+stamp+'] Base de Leads: '+event+(detail?' — '+detail.replace(/[\r\n]+/g,' '):'');
 const clean=[strip(x.notes),logLine].filter(Boolean).join('\n');
 return [clean,marker+encodeURIComponent(JSON.stringify(next))+']'].filter(Boolean).join('\n');
}
function formatDateTime(value){
 if(!value)return 'Data não registrada';
 const d=new Date(value);return Number.isNaN(d.getTime())?String(value):d.toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});
}
function todayLocal(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function formatDateOnly(value){
 if(!value)return '';
 const p=String(value).slice(0,10).split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:String(value);
}
function historyMarkup(m,notes=''){
 const events=(Array.isArray(m.history)?m.history:[]).map(h=>({...h,_kind:'structured',_time:new Date(h.at||0).getTime()}));
 const cleanNotes=strip(notes);
 for(const line of cleanNotes.split(/\r?\n/)){
  const match=line.match(/^\[(\d{2})\/(\d{2})\/(\d{4})(?:,\s*(\d{2}):(\d{2})(?::(\d{2}))?)?\]\s*(.*)$/);
  if(!match||match[7].startsWith('Base de Leads:'))continue;
  const [,day,month,year,hour='0',minute='0',second='0',message]=match;
  const date=new Date(Number(year),Number(month)-1,Number(day),Number(hour),Number(minute),Number(second));
  events.push({at:date.toISOString(),event:message,user:'CRM',_kind:'legacy',_time:date.getTime()});
 }
 events.sort((a,b)=>(Number.isFinite(a._time)?a._time:0)-(Number.isFinite(b._time)?b._time:0));
 const nextDate=m.nextContactAt||'';
 const next=nextDate?'<div class="base-history-next">Próximo contato programado: '+esc(formatDateOnly(nextDate))+'</div>':'<div class="base-history-next">Nenhum próximo contato programado.</div>';
 const items=events.map((h,i)=>{
  const transition=h.fromStatus||h.toStatus?'<div class="base-history-meta">'+(h.fromStatus?'<span class="base-history-chip">'+esc(model.statusLabels[h.fromStatus]||h.fromStatus)+'</span>':'')+(h.toStatus?'<span class="base-history-chip">→ '+esc(model.statusLabels[h.toStatus]||h.toStatus)+'</span>':'')+'</div>':'';
  const details=[h.response?'Atendimento: '+h.response:'',h.interest?'Interesse: '+h.interest:'',h.observation?'Observação: '+h.observation:'',h.nextContactAt?'Próximo contato: '+formatDateOnly(h.nextContactAt):''].filter(Boolean).join(' · ');
  return '<article class="base-history-item"><div class="base-history-date"><strong>Etapa '+String(i+1).padStart(2,'0')+'</strong><span>'+esc(formatDateTime(h.at))+'</span></div><div class="base-history-content"><div class="base-history-title">'+esc(h.event||'Atualização')+'</div>'+(h.statusLabel||h.status?'<div class="base-history-meta"><span class="base-history-chip">'+esc(h.statusLabel||model.statusLabels[h.status]||h.status)+'</span></div>':'')+transition+(details?'<div class="base-history-detail">'+esc(details)+'</div>':'')+(h.user?'<small class="base-history-detail">Responsável: '+esc(h.user)+'</small>':'')+'</div></article>';
 }).join('');
 return '<div class="base-history-timeline">'+next+(items||'<p>Nenhum contato anterior encontrado. As novas etapas e datas serão registradas automaticamente.</p>')+'</div>';
}
function selectedYearRows(){const year=$('base-filter-year').value;return rows.filter(x=>year==='todos'||(year==='sem-data'?!model.yearOf(x.created_at):model.yearOf(x.created_at)===year))}
function filters(){return {year:$('base-filter-year').value,status:activeStatus,search:$('base-search').value,response:$('base-filter-response').value,interest:$('base-filter-interest').value}}
function visible(){return model.filterRows(rows,filters(),meta)}
function renderYears(){const select=$('base-filter-year'),previous=select.value||'todos',years=[...new Set(rows.map(x=>model.yearOf(x.created_at)).filter(Boolean))].sort((a,b)=>Number(b)-Number(a));select.replaceChildren(new Option('Todos os anos','todos'),...years.map(y=>new Option(y,y)),new Option('Sem data','sem-data'));select.value=[...select.options].some(o=>o.value===previous)?previous:'todos'}
function renderTabs(){const scope=selectedYearRows(),counts=new Map();for(const row of scope){const status=model.statusOf(row);counts.set(status,(counts.get(status)||0)+1)}box.querySelectorAll('[data-base-status]').forEach(button=>{const key=button.dataset.baseStatus,count=key==='todos'?scope.length:counts.get(key)||0;button.querySelector('[data-count]').textContent=String(count);button.setAttribute('aria-pressed',String(activeStatus===key));button.setAttribute('aria-selected',String(activeStatus===key))})}
function statusVisualClass(status){
 const map={novo:'pending',primeiro_contato:'contact',segundo_contato:'contact',terceiro_contato:'contact',standby:'standby',sem_resposta:'danger',em_negociacao:'negotiation',agendado:'scheduled',convertido:'success',realizado:'success',nao_deseja_contato:'muted',perdido:'danger'};
 return map[status]||'muted';
}
function interestVisual(value){
 const v=String(value||'').trim(),n=v.toLocaleLowerCase('pt-BR');
 if(!v||n==='não definido'||n==='nao definido')return {level:1,tone:'neutral',label:v||'Não definido'};
 if(/não deseja|nao deseja|sem interesse|não tem interesse|nao tem interesse/.test(n))return {level:1,tone:'low',label:v};
 if(/quer seguir|alto|muito interessado|interessado/.test(n))return {level:3,tone:'high',label:v};
 if(/médio|medio|talvez|avaliando|pensando/.test(n))return {level:2,tone:'medium',label:v};
 return {level:1,tone:'neutral',label:v};
}
function formatLeadPhone(value){
 const raw=String(value||'').trim(),digits=raw.replace(/\D/g,'');
 if(!digits)return '—';
 if(raw.startsWith('+')&&!digits.startsWith('55')){
  const cc=['1','7','20','27','30','31','32','33','34','36','39','40','41','43','44','45','46','47','48','49','51','52','53','54','55','56','57','58','60','61','62','63','64','65','66','81','82','84','86','90','91','92','93','94','95','98','212','213','216','218','220','221','222','223','224','225','226','227','228','229','230','231','232','233','234','235','236','237','238','239','240','241','242','243','244','245','246','248','249','250','251','252','253','254','255','256','257','258','260','261','262','263','264','265','266','267','268','269','290','291','350','351','352','353','354','355','356','357','358','359','370','371','372','373','374','375','376','377','378','380','381','382','383','385','386','387','389','420','421','423','500','501','502','503','504','505','506','507','508','509','590','591','592','593','594','595','596','597','598','599','670','672','673','674','675','676','677','678','679','680','681','682','683','685','686','687','688','689','690','691','692','850','852','853','855','856','880','886','960','961','962','963','964','965','966','967','968','970','971','972','973','974','975','976','977','992','993','994','995','996','998'].find(code=>digits.startsWith(code))||digits.slice(0,1);
  const rest=digits.slice(cc.length);
  if(rest.length===10)return '+'+cc+' ('+rest.slice(0,3)+') '+rest.slice(3,6)+'-'+rest.slice(6);
  if(rest.length===9)return '+'+cc+' '+rest.slice(0,2)+' '+rest.slice(2,5)+'-'+rest.slice(5);
  return '+'+cc+' '+rest;
 }
 const br=digits.startsWith('55')&&digits.length>=12?digits.slice(2):digits;
 if(br.length===11)return '('+br.slice(0,2)+') '+br.slice(2,7)+'-'+br.slice(7);
 if(br.length===10)return '('+br.slice(0,2)+') '+br.slice(2,6)+'-'+br.slice(6);
 return raw.startsWith('+')?'+'+digits:digits;
}
function render(){
 const persistentPanel=$('base-action-panel');
 if(persistentPanel&&actionPanelAnchor&&actionPanelAnchor.parentNode){
  actionPanelAnchor.parentNode.insertBefore(persistentPanel,actionPanelAnchor.nextSibling);
 }
const annual=selectedYearRows(),stats=model.stats(annual,meta);$('base-total').textContent=stats.total;$('base-answered').textContent=stats.answered;$('base-unanswered').textContent=stats.unanswered;$('base-interested').textContent=stats.interested;renderTabs();
 $('base-rows').innerHTML=visible().map(x=>{const m=meta(x),status=model.statusOf(x),locked=hasOptout(x);return '<tr data-lead-row="'+esc(x.id)+'" class="'+(String(selectedLeadId)===String(x.id)?'base-row-selected':'')+'"><td><strong>'+esc(x.name)+'</strong></td><td><span class="base-phone-cell"><span class="base-phone-icon" aria-hidden="true">☎</span>'+esc(formatLeadPhone(phoneOf(x)))+'</span></td><td>'+esc(x.source||'—')+'</td><td><span class="base-pill base-status-pill base-status-'+statusVisualClass(status)+'"><span class="base-status-dot" aria-hidden="true"></span>'+esc(model.statusLabels[status]||'Novo')+'</span><small>'+esc(m.response||'Atendimento pendente')+'</small>'+((x.next_contact_at||m.nextContactAt)?(String(x.next_contact_at||m.nextContactAt).slice(0,10)<todayLocal()?'<small class="base-return-due">Retorno vencido · '+esc(formatDateOnly(x.next_contact_at||m.nextContactAt))+'</small>':'<small class="base-return-upcoming">Retorno · '+esc(formatDateOnly(x.next_contact_at||m.nextContactAt))+'</small>'):'')+'</td><td>'+(()=>{const iv=interestVisual(m.interest);return '<span class="base-interest-cell"><span class="base-interest-bars base-interest-'+iv.tone+'" aria-label="Nível visual de interesse"><i class="'+(iv.level>=1?'is-active':'')+'"></i><i class="'+(iv.level>=2?'is-active':'')+'"></i><i class="'+(iv.level>=3?'is-active':'')+'"></i></span><span>'+esc(iv.label)+'</span></span>'})()+'</td><td>'+esc(m.observation||'')+'</td><td><div class="base-row-actions"><button type="button" class="base-icon-action" data-edit="'+esc(x.id)+'" aria-label="Editar ações de '+esc(x.name)+'" title="Editar ações">✎</button><button type="button" class="base-icon-action" data-history="'+esc(x.id)+'" aria-label="Ver histórico de '+esc(x.name)+'" title="Ver histórico">◷</button><button type="button" class="base-icon-action" data-more="'+esc(x.id)+'" aria-label="Mais opções para '+esc(x.name)+'" title="Mais opções">⋯</button></div></td></tr>'}).join('')||'<tr><td colspan="7">Nenhum lead encontrado nesta seleção.</td></tr>';renderActionPanel()}
function renderActionPanel(){
 const panel=$('base-action-panel');if(!panel)return;
 const x=rows.find(a=>String(a.id)===String(selectedLeadId));
 if(!x){
  panel.hidden=true;
  if(actionPanelAnchor&&actionPanelAnchor.parentNode)actionPanelAnchor.parentNode.insertBefore(panel,actionPanelAnchor.nextSibling);
  return;
 }
 const selectedRow=$('base-rows').querySelector('tr[data-lead-row="'+CSS.escape(String(x.id))+'"]');
 if(selectedRow){
  const detailRow=document.createElement('tr');
  detailRow.className='base-inline-detail-row';
  const detailCell=document.createElement('td');
  detailCell.colSpan=7;
  detailRow.appendChild(detailCell);
  selectedRow.insertAdjacentElement('afterend',detailRow);
  detailCell.appendChild(panel);
 }
 panel.hidden=false;
 const m=meta(x),locked=hasOptout(x);
 $('base-action-title').textContent=x.name+' · '+(panelMode==='history'?'Histórico de atividades':panelMode==='more'?'Mais opções':'Atualizar contato');
 $('base-action-status').innerHTML=model.statuses.map(s=>'<option value="'+esc(s.value)+'">'+esc(s.label)+'</option>').join('');
 $('base-action-status').value=model.statusOf(x);
 $('base-action-status').disabled=locked;
 $('base-action-response').querySelectorAll('[data-panel-response]').forEach(b=>{b.classList.toggle('is-active',b.dataset.panelResponse===(m.response||''));b.disabled=locked});
 $('base-action-interest').querySelectorAll('[data-panel-interest]').forEach(b=>{b.classList.toggle('is-active',b.dataset.panelInterest===(m.interest||''));b.disabled=locked});
 $('base-action-observation').value=m.observation||'';
 $('base-action-next-contact').value=String(x.next_contact_at||m.nextContactAt||todayLocal()).slice(0,10);
 $('base-action-next-contact').disabled=locked;
 $('base-action-observation').disabled=locked;
 $('base-action-save').disabled=locked;
 $('base-action-history').hidden=panelMode!=='history';
 $('base-action-editor').hidden=panelMode!=='edit';
 $('base-action-more').hidden=panelMode!=='more';
 $('base-action-history').innerHTML=historyMarkup({...m,nextContactAt:x.next_contact_at||m.nextContactAt},x.notes);
 $('base-action-more').innerHTML='<div class="base-more-section"><strong>Etapa de contato</strong><label for="base-action-more-status">Mover este lead para outra aba de triagem</label><select id="base-action-more-status" '+(locked?'disabled':'')+'>'+model.statuses.map(s=>'<option value="'+esc(s.value)+'" '+(model.statusOf(x)===s.value?'selected':'')+'>'+esc(s.label)+'</option>').join('')+'</select><p>'+(locked?'Este contato solicitou não receber novas abordagens. A triagem está bloqueada para respeitar essa preferência.':'Ao selecionar uma etapa, o lead será movido para a aba correspondente e a alteração ficará registrada no CRM.')+'</p></div>';
}

function baseLinkedBudgetId(lead){
 const direct=String(lead?.budget_id||'').trim();
 if(direct)return direct;
 const marker=String(lead?.notes||'').match(/\[NEXODENT_BUDGET:([^\]\r\n]+)\]/);
 if(!marker)return '';
 try{return decodeURIComponent(marker[1])}catch{return marker[1]}
}
function basePatientLegacyIdFromParent(value){
 let parsed=value;
 if(typeof value==='string'){try{parsed=JSON.parse(value)}catch{return ''}}
 if(Array.isArray(parsed)){
  const pair=parsed.find(part=>Array.isArray(part)&&part[0]==='id');
  return pair&&pair[1]!=null?String(pair[1]):'';
 }
 if(parsed&&typeof parsed==='object'&&parsed.id!=null)return String(parsed.id);
 return '';
}
function basePhoneFromPatientData(patient){
 const raw=String(patient?.dados?.tel??'').trim();
 if(raw.replace(/\D/g,'').length<6)return '';
 return raw.startsWith('00')?'+'+raw.slice(2).replace(/\D/g,''):raw.startsWith('+')?'+'+raw.replace(/\D/g,''):raw;
}
async function baseSyncPhonesFromPatients(leads){
 const missing=leads.filter(lead=>!String(lead.phone||'').trim()&&baseLinkedBudgetId(lead));
 if(!missing.length)return;
 const budgetIds=[...new Set(missing.map(baseLinkedBudgetId))],legacyByBudget=new Map();
 for(let i=0;i<budgetIds.length;i+=80){
  const part=budgetIds.slice(i,i+80);
  const inList=part.map(id=>'"'+id.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"').join(',');
  const budgets=await api('budgets?clinic_id=eq.'+encodeURIComponent(clinicId)+'&kind=eq.object&id=in.('+encodeURIComponent(inList)+')&select=id,parent_id&limit=1000');
  if(!Array.isArray(budgets))throw new Error('Resposta inválida ao consultar os orçamentos.');
  for(const budget of budgets){
   const legacyId=basePatientLegacyIdFromParent(budget.parent_id);
   if(legacyId)legacyByBudget.set(String(budget.id),legacyId);
  }
 }
 const legacyIds=[...new Set(missing.map(lead=>legacyByBudget.get(baseLinkedBudgetId(lead))).filter(Boolean))],patientsByLegacyId=new Map();
 for(let i=0;i<legacyIds.length;i+=80){
  const part=legacyIds.slice(i,i+80);
  const inList=part.map(id=>'"'+id.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"').join(',');
  const patients=await api('patients?clinic_id=eq.'+encodeURIComponent(clinicId)+'&slot=eq.p&kind=eq.object&legacy_id=in.('+encodeURIComponent(inList)+')&select=id,legacy_id,dados&limit=1000');
  if(!Array.isArray(patients))throw new Error('Resposta inválida ao consultar os dados dos pacientes.');
  for(const patient of patients)patientsByLegacyId.set(String(patient.legacy_id),patient);
 }
 const byPatientName=new Map();
 const unresolved=missing.filter(lead=>{
  const legacyId=legacyByBudget.get(baseLinkedBudgetId(lead));
  return !basePhoneFromPatientData(legacyId?patientsByLegacyId.get(legacyId):null);
 });
 if(unresolved.length){
  let offset=0;
  while(true){
   const patients=await api('patients?clinic_id=eq.'+encodeURIComponent(clinicId)+'&slot=eq.p&kind=eq.object&select=legacy_id,dados&limit=1000&offset='+offset);
   if(!Array.isArray(patients))throw new Error('Resposta inválida ao consultar pacientes para correspondência exata.');
   for(const patient of patients){
    const name=String(patient?.dados?.nome||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
    const phone=basePhoneFromPatientData(patient);
    if(!name||!phone)continue;
    const values=byPatientName.get(name)||[];
    values.push(phone);byPatientName.set(name,values);
   }
   if(patients.length<1000)break;
   offset+=1000;
  }
 }
 const updates=[];
 for(const lead of missing){
  const legacyId=legacyByBudget.get(baseLinkedBudgetId(lead));
  const patient=legacyId?patientsByLegacyId.get(legacyId):null;
  const directPhone=basePhoneFromPatientData(patient);
  const name=String(lead.name||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
  const namePhones=[...new Set(byPatientName.get(name)||[])];
  const phone=directPhone||(namePhones.length===1?namePhones[0]:'');
  if(!phone)continue;
  lead.phone=phone;
  updates.push(api('nexodent_crm_leads?id=eq.'+encodeURIComponent(lead.id)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body:{phone}}));
 }
 if(updates.length){
  const results=await Promise.allSettled(updates);
  const failed=results.filter(result=>result.status==='rejected');
  if(failed.length)console.warn('Falha ao gravar telefones recuperados dos pacientes:',failed);
 }
}
async function fetchAllLeads(){
 const all=[],pageSize=1000;let offset=0;
 while(true){
  const page=await api('nexodent_crm_leads?clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,clinic_id,name,phone,source,stage,triage_status,created_at,next_contact_at,notes,estimated_value,budget_id&order=created_at.desc&limit='+pageSize+'&offset='+offset);
  if(!Array.isArray(page))throw new Error('Resposta inesperada ao carregar os leads.');
  all.push(...page.map(x=>({...x,phone:phoneOf(x)})));
  if(page.length<pageSize)break;
  offset+=pageSize;
 }
 try{await baseSyncPhonesFromPatients(all)}catch(error){console.warn('Não foi possível recuperar telefones diretamente dos pacientes:',error)}
 return all;
}
async function load(force=false){
 if(!clinicId)return;
 if(!force&&rows.length&&Date.now()-rowsLoadedAt<20000){renderYears();render();return}
 if(loadPromise)return loadPromise;
 const requestedClinic=clinicId;
 loadPromise=(async()=>{
  try{
   const fresh=await fetchAllLeads();
   if(requestedClinic!==clinicId)return;
   rows=fresh;rowsLoadedAt=Date.now();renderYears();render();
   if(!$('base-undo-panel').hidden)showUndoImportPreview();
  }catch(e){$('base-feedback').textContent='Erro ao carregar leads: '+e.message}
  finally{loadPromise=null}
 })();
 return loadPromise;
}
const undoImportFileName='LEADS ORAL VALLE TEO.xlsx';
const undoImportMarker='Importado da planilha: '+undoImportFileName;
function importedByOriginalFile(){return rows.filter(row=>String(row.notes||'').toLocaleLowerCase('pt-BR').includes(undoImportMarker.toLocaleLowerCase('pt-BR')))}
function showUndoImportPreview(){
 const panel=$('base-undo-panel'),matches=importedByOriginalFile();
 panel.hidden=false;
 $('base-undo-count').textContent=matches.length+' lead(s) foram identificados como criados pela importação de '+undoImportFileName+'.';
 $('base-undo-confirm').disabled=matches.length===0||busy;
 $('base-undo-confirm').textContent=matches.length?'Excluir '+matches.length+' lead(s) desta importação':'Nenhum lead elegível para exclusão';
 $('base-undo-status').textContent='';
}
async function undoOriginalImport(){
 if(busy)return;
 const matches=importedByOriginalFile();
 if(!matches.length){$('base-undo-status').textContent='Nenhum lead identificado para excluir.';return}
 const ok=window.confirm('ATENÇÃO: serão excluídos permanentemente '+matches.length+' leads criados pela importação de '+undoImportFileName+'. Leads que já existiam antes não serão apagados. Deseja continuar?');
 if(!ok)return;
 busy=true;$('base-undo-confirm').disabled=true;$('base-undo-status').textContent='Excluindo e confirmando no banco…';
 const targetIds=new Set(matches.map(x=>String(x.id)));
 try{
  let deleted=0;
  for(let i=0;i<matches.length;i+=25){
   const batch=matches.slice(i,i+25),ids=batch.map(x=>String(x.id)).filter(Boolean);
   if(ids.length!==batch.length)throw new Error('Um ou mais registros não possuem identificador. Exclusão interrompida.');
   const query='nexodent_crm_leads?id=in.('+ids.map(encodeURIComponent).join(',')+')&clinic_id=eq.'+encodeURIComponent(clinicId);
   const result=await api(query,{method:'DELETE',headers:{Prefer:'return=representation'}});
   if(!Array.isArray(result))throw new Error('O Supabase não confirmou a exclusão. A API não retornou os registros removidos.');
   if(result.length!==batch.length){
    deleted+=result.length;
    throw new Error('O banco confirmou '+result.length+' exclusões de '+batch.length+' registros neste lote. Possível bloqueio de permissão (RLS) ou registros já alterados. Nenhuma exclusão adicional foi tentada.');
   }
   deleted+=result.length;
   $('base-undo-status').textContent='Banco confirmou '+deleted+' de '+matches.length+' exclusões…';
  }
  await load(true);
  const remaining=rows.filter(x=>targetIds.has(String(x.id)));
  if(remaining.length)throw new Error('O banco confirmou '+deleted+' exclusões, mas '+remaining.length+' registros ainda aparecem na consulta. Verifique as permissões e a sincronização.');
  const stillMarked=importedByOriginalFile().length;
  if(stillMarked)throw new Error('Ainda existem '+stillMarked+' registros marcados com o arquivo de importação.');
  $('base-undo-status').textContent='Concluído e verificado no Supabase: '+deleted+' lead(s) removidos.';
  $('base-feedback').textContent='Importação desfeita e verificada: '+deleted+' leads removidos do banco.';
  $('base-undo-count').textContent='Não há mais leads dessa importação identificados na base.';
  $('base-undo-confirm').textContent='Importação já desfeita';
  $('base-undo-confirm').disabled=true;
 }catch(err){
  $('base-undo-status').textContent='Não foi possível confirmar a exclusão: '+err.message;
  await load(true);
  $('base-undo-confirm').disabled=importedByOriginalFile().length===0;
 }finally{busy=false}
}
async function patch(id,change,event){
 const x=rows.find(a=>String(a.id)===String(id));if(!x)throw new Error('Lead não encontrado na lista atual. Atualize a Base de Leads e tente novamente.');
 let {triageStatus,...metaChanges}=change;
 if(triageStatus&&!model.statusLabels[triageStatus])throw new Error('Etapa de triagem inválida.');
 if(triageStatus&&hasOptout(x)&&triageStatus!=='nao_deseja_contato')throw new Error('Este paciente solicitou não receber contato. A triagem está bloqueada.');
 const previousStatus=model.statusOf(x);
 // Ao preencher o resultado do atendimento, o lead deixa automaticamente a fila Sem contato.
 if(previousStatus==='novo'&&triageStatus==='novo'&&(metaChanges.response||metaChanges.interest)){
  triageStatus=metaChanges.response==='Não Foi Respondido'?'sem_resposta':'primeiro_contato';
 }
 const nextStatus=triageStatus||previousStatus;
 const transition=triageStatus&&triageStatus!==previousStatus
  ?{fromStatus:previousStatus,toStatus:nextStatus,status:nextStatus,statusLabel:model.statusLabels[nextStatus]}
  :{status:nextStatus,statusLabel:model.statusLabels[nextStatus]};
 const data={...meta(x),...metaChanges},notes=noteWith(x,data,event,transition);
 const body={notes};
 if(triageStatus)body.triage_status=triageStatus;
 if(triageStatus==='nao_deseja_contato'&&!String(body.notes).includes(optoutMarker))body.notes=[body.notes,optoutMarker].filter(Boolean).join('\n');
 if(Object.prototype.hasOwnProperty.call(change,'nextContactAt'))body.next_contact_at=change.nextContactAt||null;
 const result=await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,clinic_id,notes,triage_status,next_contact_at',{method:'PATCH',headers:{Prefer:'return=representation'},timeoutMs:20000,body});
 if(!Array.isArray(result)||result.length!==1)throw new Error('O banco não confirmou a gravação deste lead. Nenhuma alteração local foi marcada como salva. Verifique a permissão de atualização (RLS) e o vínculo da clínica.');
 if(String(result[0].id)!==String(id)||String(result[0].clinic_id)!==String(clinicId)||String(result[0].notes||'')!==body.notes)throw new Error('O Supabase retornou um registro diferente do esperado. Atualize a tela e confira o cadastro.');
 if(triageStatus&&result[0].triage_status!==triageStatus)throw new Error('O banco salvou os dados, mas não confirmou a nova aba do paciente. Confira a coluna triage_status.');
 if(Object.prototype.hasOwnProperty.call(change,'nextContactAt')&&String(result[0].next_contact_at||'').slice(0,10)!==String(change.nextContactAt||''))throw new Error('O histórico foi gravado, mas o banco não confirmou a data do próximo contato. Confira a coluna next_contact_at e tente novamente.');
 Object.assign(x,result[0]);rowsLoadedAt=Date.now();
 if(triageStatus)activeStatus=triageStatus;
 if(triageStatus&&triageStatus!==previousStatus){$('base-search').value='';$('base-filter-response').value='';$('base-filter-interest').value=''}
 selectedLeadId=String(id);panelMode='edit';
 render();
 $('base-feedback').textContent=triageStatus&&triageStatus!==previousStatus
  ?'Dados salvos. Paciente movido para a aba "'+model.statusLabels[triageStatus]+'".'
  :'Alterações confirmadas e salvas no banco.';
}
async function setTriage(id,status){
 const x=rows.find(a=>String(a.id)===String(id));if(!x||hasOptout(x))return;
 if(!model.statusLabels[status])return;
 const previous=model.statusOf(x);if(previous===status)return;
 const oldMeta=meta(x),event='Etapa alterada: '+(model.statusLabels[previous]||previous)+' → '+model.statusLabels[status];
 const historyNotes=noteWith(x,oldMeta,event,{fromStatus:previous,toStatus:status,status:status,statusLabel:model.statusLabels[status]});
 const body={triage_status:status,notes:historyNotes};
 if(status==='nao_deseja_contato'&&!String(historyNotes).includes(optoutMarker))body.notes=[historyNotes,optoutMarker].filter(Boolean).join('\n');
 const result=await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,clinic_id,notes,triage_status',{method:'PATCH',headers:{Prefer:'return=representation'},timeoutMs:20000,body});
 if(!Array.isArray(result)||result.length!==1)throw new Error('O banco não confirmou a alteração da etapa. Verifique a permissão de atualização (RLS) e o vínculo da clínica.');
 Object.assign(x,result[0]);rowsLoadedAt=Date.now();activeStatus=status;
 $('base-search').value='';$('base-filter-response').value='';$('base-filter-interest').value='';
 selectedLeadId=String(id);render();
 $('base-feedback').textContent='Etapa "'+(model.statusLabels[status]||status)+'" registrada. Paciente movido para a aba correspondente.';
}
document.addEventListener('click',async e=>{
 const b=e.target.closest('button');
 if(!b||!document.documentElement.contains(b)||!box.contains(b))return;
 const isAction=b.dataset.edit||b.dataset.history||b.dataset.more||b.dataset.panelResponse!==undefined||b.dataset.panelInterest!==undefined||b.id==='base-action-close'||b.id==='base-action-save'||b.dataset.baseStatus||b.dataset.action||b.dataset.interest||b.dataset.note||b.id==='base-undo-import'||b.id==='base-undo-close'||b.id==='base-undo-confirm';
 if(!isAction)return;
 e.preventDefault();e.stopPropagation();
 try{
  if(b.dataset.baseStatus){activeStatus=b.dataset.baseStatus;render()}
  else if(b.dataset.edit){selectedLeadId=b.dataset.edit;panelMode='edit';render()}
  else if(b.dataset.history){selectedLeadId=b.dataset.history;panelMode='history';render()}
  else if(b.dataset.more){selectedLeadId=b.dataset.more;panelMode='more';render()}
  else if(b.dataset.panelResponse!==undefined){const panel=$('base-action-panel');panel.querySelectorAll('[data-panel-response]').forEach(x=>x.classList.toggle('is-active',x===b))}
  else if(b.dataset.panelInterest!==undefined){const panel=$('base-action-panel');panel.querySelectorAll('[data-panel-interest]').forEach(x=>x.classList.toggle('is-active',x===b))}
  else if(b.id==='base-action-close'){selectedLeadId=null;render()}
  else if(b.id==='base-action-save'){
   const x=rows.find(a=>String(a.id)===String(selectedLeadId));if(!x)return;
   const response=$('base-action-panel').querySelector('[data-panel-response].is-active')?.dataset.panelResponse||'';
   const interest=$('base-action-panel').querySelector('[data-panel-interest].is-active')?.dataset.panelInterest||'';
   const observation=$('base-action-observation').value.trim();
   const nextContactAt=$('base-action-next-contact').value||todayLocal();
   const triageStatus=$('base-action-status').value;
   const saveButton=$('base-action-save'),originalLabel=saveButton.textContent;
   saveButton.disabled=true;saveButton.textContent='Salvando…';
   try{await patch(x.id,{response,interest,observation,nextContactAt,triageStatus},'Registro de atendimento e etapa atualizados')}
   finally{saveButton.disabled=false;saveButton.textContent=originalLabel}
  }else if(b.dataset.action)await patch(b.dataset.id,{response:b.dataset.action},'Atendimento: '+b.dataset.action);
  else if(b.dataset.interest)await patch(b.dataset.id,{interest:b.dataset.interest},'Interesse: '+b.dataset.interest);
  else if(b.dataset.note){const x=rows.find(a=>String(a.id)===b.dataset.note),m=meta(x),v=prompt('Observação do lead:',m.observation||'');if(v!==null)await patch(x.id,{observation:v},'Observação atualizada')}
  else if(b.id==='base-undo-import'){showUndoImportPreview()}
  else if(b.id==='base-undo-close'){$('base-undo-panel').hidden=true}
  else if(b.id==='base-undo-confirm'){await undoOriginalImport()}
 }catch(err){$('base-feedback').textContent='Não foi possível executar a ação: '+err.message}
},true);
box.addEventListener('change',async e=>{const select=e.target.closest('#base-action-status,#base-action-more-status');if(!select||select.id==='base-action-status')return;try{await setTriage(selectedLeadId,select.value)}catch(err){$('base-feedback').textContent='Não foi possível atualizar a triagem: '+err.message;renderActionPanel()}});
$('base-search').addEventListener('input',render);['base-filter-response','base-filter-interest','base-filter-year'].forEach(id=>$(id).addEventListener('change',render));
window.addEventListener('nexocrm:leads-loaded',e=>{const nextClinic=e.detail.clinicId;if(clinicId&&clinicId!==nextClinic){activeStatus='todos';selectedLeadId=null;rowsLoadedAt=0;$('base-search').value='';$('base-filter-response').value='';$('base-filter-interest').value='';$('base-filter-year').value='todos'}clinicId=nextClinic;rows=(e.detail.leads||[]).map(x=>({...x,phone:phoneOf(x)}));rowsLoadedAt=Date.now();renderYears();render()});
window.addEventListener('nexocrm:view-changed',v=>{if(v.detail==='base-leads')load()});
$('base-export').onclick=()=>{const data=rows.map(x=>{const m=meta(x);return {Nome:x.name,Telefone:phoneOf(x),Origem:x.source,Etapa:x.stage,Triagem:model.statusLabels[model.statusOf(x)],DataCadastro:x.created_at||'',ProximoContato:x.next_contact_at||meta(x).nextContactAt||'',Valor:x.estimated_value,Atendimento:m.response||'',Interesse:m.interest||'',Observacao:m.observation||'',Historico:(m.history||[]).map(h=>new Date(h.at).toLocaleString('pt-BR')+' - '+h.event).join(' | '),ObservacoesCRM:strip(x.notes)}});const ws=XLSX.utils.json_to_sheet(data),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Base de Leads');XLSX.writeFile(wb,'nexodent-base-de-leads.xlsx')};
$('base-import-file').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 if(!clinicId){$('base-feedback').textContent='Selecione uma clínica primeiro.';return}
 if(busy)return;busy=true;
 try{
  const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
  rows=await fetchAllLeads();renderYears();render();
  let imported=0,updated=0,recovered=0,ambiguous=0,skipped=0;
  const nameKey=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
  const byPhone=new Map();
  const byName=new Map();
  const addName=row=>{const key=nameKey(row.name),list=byName.get(key)||[];if(!list.some(x=>String(x.id)===String(row.id)))list.push(row);byName.set(key,list)};
  for(const row of rows){const digits=phone(phoneOf(row));if(digits&&!byPhone.has(digits))byPhone.set(digits,row);addName(row)}
  for(const sn of wb.SheetNames){
   const arr=XLSX.utils.sheet_to_json(wb.Sheets[sn],{defval:''});
   for(const raw of arr){
    const norm={};
    for(const [k,v] of Object.entries(raw)){
     const key=String(k).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
     norm[key]=v;
    }
    const name=norm.nome||norm.paciente||norm.lead||norm.name;
    if(!name){skipped++;continue}
    const cleanName=String(name).trim(),importedPhone=phoneFromSheet(norm),ph=phone(importedPhone);
    const phoneMatch=ph?byPhone.get(ph):null;
    const sameName=byName.get(nameKey(cleanName))||[];
    const blankPhoneMatches=sameName.filter(x=>!phone(phoneOf(x)));
    const nameMatch=!phoneMatch&&ph&&blankPhoneMatches.length===1?blankPhoneMatches[0]:null;
    const existing=phoneMatch||nameMatch;
    if(!phoneMatch&&sameName.length>0&&!nameMatch){
     ambiguous++;
     continue;
    }
    const payload={
     name:cleanName,
     phone:(existing&&phoneOf(existing))||importedPhone,
     source:String(norm.origem||norm.source||sn||'Importação'),
     stage:String(norm.funil||norm.etapa||norm.stage||'Novo lead'),
     estimated_value:Number(String(norm.orcamento||norm.valor||norm.estimated_value||0).replace(',','.'))||0
    };
    if(nameMatch){
     // Recupera somente o telefone: preserva status, observações, histórico e dados já triados.
     await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(nameMatch.id)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body:{phone:importedPhone}});
     nameMatch.phone=importedPhone;byPhone.set(ph,nameMatch);recovered++;continue;
    }
    if(phoneMatch){
     // Duplicidade identificada pelo telefone: não sobrescreve um telefone já existente.
     await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(phoneMatch.id)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body:{...payload,phone:phoneOf(phoneMatch)||importedPhone}});
     updated++;
    }else{
     const created=await api('nexodent_crm_leads',{method:'POST',headers:{Prefer:'return=representation'},body:{...payload,clinic_id:clinicId,created_at:new Date().toISOString(),triage_status:model.inferStatus({stage:payload.stage}),notes:'Importado da planilha: '+file.name+' / aba '+sn}});
     imported++;
     const row=Array.isArray(created)&&created[0]?created[0]:{...payload};
     if(ph)byPhone.set(ph,row);
     addName(row);
    }
   }
  }
  await load(true);
  $('base-feedback').textContent='Importação concluída: '+imported+' novos, '+updated+' atualizados, '+recovered+' telefones recuperados, '+ambiguous+' nomes ambíguos não alterados e '+skipped+' linhas ignoradas.';
 }catch(err){$('base-feedback').textContent='Falha na importação: '+err.message}
 finally{busy=false;e.target.value=''}
});
})();
