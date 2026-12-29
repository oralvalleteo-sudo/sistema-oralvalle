(() => {'use strict';const $=id=>document.getElementById(id), stages=['Novo lead','Orçamento','Contatado','Agendado','Fechado','Perdida'];let clinicId=null,leads=[],editing=null,commercialMembers=[],marketingBudget=null;const cloud=window.OralCloud;const money=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});const formatPhoneField=value=>{
 const raw=String(value||''),digits=raw.replace(/\D/g,'');
 if(!digits)return '';
 if(raw.trim().startsWith('+')){
  if(digits.startsWith('55')&&digits.length>=12){const br=digits.slice(2);return '+55 ('+br.slice(0,2)+') '+(br.length===11?br.slice(2,7)+'-'+br.slice(7):br.slice(2,6)+'-'+br.slice(6))}
  const cc=['1','7','20','27','30','31','32','33','34','36','39','40','41','43','44','45','46','47','48','49','51','52','53','54','55','56','57','58','60','61','62','63','64','65','66','81','82','84','86','90','91','92','93','94','95','98','212','213','216','218','220','221','222','223','224','225','226','227','228','229','230','231','232','233','234','235','236','237','238','239','240','241','242','243','244','245','246','248','249','250','251','252','253','254','255','256','257','258','260','261','262','263','264','265','266','267','268','269','290','291','350','351','352','353','354','355','356','357','358','359','370','371','372','373','374','375','376','377','378','380','381','382','383','385','386','387','389','420','421','423','500','501','502','503','504','505','506','507','508','509','590','591','592','593','594','595','596','597','598','599','670','672','673','674','675','676','677','678','679','680','681','682','683','685','686','687','688','689','690','691','692','850','852','853','855','856','880','886','960','961','962','963','964','965','966','967','968','970','971','972','973','974','975','976','977','992','993','994','995','996','998'].find(code=>digits.startsWith(code))||digits.slice(0,1).find(code=>digits.startsWith(code))||digits.slice(0,1),rest=digits.slice(cc.length);
  if(rest.length===10)return '+'+cc+' '+rest.slice(0,3)+' '+rest.slice(3,6)+'-'+rest.slice(6);
  if(rest.length===9)return '+'+cc+' '+rest.slice(0,2)+' '+rest.slice(2,5)+'-'+rest.slice(5);
  return '+'+digits;
 }
 const br=digits.startsWith('55')&&digits.length>=12?digits.slice(2):digits;
 if(br.length<=2)return '('+br;
 if(br.length<=6)return '('+br.slice(0,2)+') '+br.slice(2);
 if(br.length<=10)return '('+br.slice(0,2)+') '+br.slice(2,6)+'-'+br.slice(6);
 return '('+br.slice(0,2)+') '+br.slice(2,7)+'-'+br.slice(7,11);
};
const status=(msg,error=false)=>{$('status').textContent=msg;$('status').style.color=error?'#b42318':'#9a5200'};const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));async function api(path,options){return cloud.request('/rest/v1/'+path,options)}
function linkedBudgetId(lead){
 const direct=String(lead?.budget_id||'').trim();
 if(direct)return direct;
 const marker=String(lead?.notes||'').match(/\[NEXODENT_BUDGET:([^\]\r\n]+)\]/);
 if(!marker)return '';
 try{return decodeURIComponent(marker[1])}catch{return marker[1]}
}
function patientLegacyIdFromBudgetParent(value){
 let parsed=value;
 if(typeof value==='string'){try{parsed=JSON.parse(value)}catch{return ''}}
 if(Array.isArray(parsed)){
  const pair=parsed.find(part=>Array.isArray(part)&&part[0]==='id');
  return pair&&pair[1]!=null?String(pair[1]):'';
 }
 if(parsed&&typeof parsed==='object'&&parsed.id!=null)return String(parsed.id);
 return '';
}
function phoneFromPatientData(patient){
 const value=patient?.dados?.tel;
 const raw=String(value??'').trim();
 if(raw.replace(/\D/g,'').length<6)return '';
 return raw.startsWith('00')?'+'+raw.slice(2).replace(/\D/g,''):raw.startsWith('+')?'+'+raw.replace(/\D/g,''):raw;
}
async function syncLeadPhonesFromPatients(clinic,leadRows,current){
 const missing=leadRows.filter(lead=>!String(lead.phone||'').trim()&&linkedBudgetId(lead));
 if(!missing.length)return;
 const budgetIds=[...new Set(missing.map(linkedBudgetId))],legacyByBudget=new Map();
 for(let i=0;i<budgetIds.length;i+=80){
  const part=budgetIds.slice(i,i+80);
  const inList=part.map(id=>'"'+id.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"').join(',');
  const budgets=await api('budgets?clinic_id=eq.'+encodeURIComponent(clinic)+'&kind=eq.object&id=in.('+encodeURIComponent(inList)+')&select=id,parent_id&limit=1000');
  if(!current())return;
  if(!Array.isArray(budgets))throw new Error('Resposta inválida ao consultar os orçamentos.');
  for(const budget of budgets){
   const legacyId=patientLegacyIdFromBudgetParent(budget.parent_id);
   if(legacyId)legacyByBudget.set(String(budget.id),legacyId);
  }
 }
 const legacyIds=[...new Set(missing.map(lead=>legacyByBudget.get(linkedBudgetId(lead))).filter(Boolean))],patientsByLegacyId=new Map();
 for(let i=0;i<legacyIds.length;i+=80){
  const part=legacyIds.slice(i,i+80);
  const inList=part.map(id=>'"'+id.replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"').join(',');
  const patients=await api('patients?clinic_id=eq.'+encodeURIComponent(clinic)+'&slot=eq.p&kind=eq.object&legacy_id=in.('+encodeURIComponent(inList)+')&select=id,legacy_id,dados&limit=1000');
  if(!current())return;
  if(!Array.isArray(patients))throw new Error('Resposta inválida ao consultar os dados dos pacientes.');
  for(const patient of patients)patientsByLegacyId.set(String(patient.legacy_id),patient);
 }
 const byPatientName=new Map();
 const unresolved=missing.filter(lead=>{
  const legacyId=legacyByBudget.get(linkedBudgetId(lead));
  return !phoneFromPatientData(legacyId?patientsByLegacyId.get(legacyId):null);
 });
 if(unresolved.length){
  let offset=0;
  while(true){
   const patients=await api('patients?clinic_id=eq.'+encodeURIComponent(clinic)+'&slot=eq.p&kind=eq.object&select=legacy_id,dados&limit=1000&offset='+offset);
  if(!current())return;
   if(!Array.isArray(patients))throw new Error('Resposta inválida ao consultar pacientes para correspondência exata.');
   for(const patient of patients){
    const name=String(patient?.dados?.nome||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
    const phone=phoneFromPatientData(patient);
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
  const legacyId=legacyByBudget.get(linkedBudgetId(lead));
  const patient=legacyId?patientsByLegacyId.get(legacyId):null;
  const directPhone=phoneFromPatientData(patient);
  const name=String(lead.name||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').replace(/\s+/g,' ');
  const namePhones=[...new Set(byPatientName.get(name)||[])];
  const phone=directPhone||(namePhones.length===1?namePhones[0]:'');
  if(!phone)continue;
  lead.phone=phone;
  updates.push(api('nexodent_crm_leads?id=eq.'+encodeURIComponent(lead.id)+'&clinic_id=eq.'+encodeURIComponent(clinic)+'&or=(phone.is.null,phone.eq.)',{method:'PATCH',body:{phone}}));
 }
 if(updates.length){
  const results=await Promise.allSettled(updates);
  const failed=results.filter(result=>result.status==='rejected');
  if(failed.length)console.warn('Falha ao gravar telefones recuperados dos pacientes:',failed);
  return true;
 }
}
const phoneField=document.querySelector('#form [name="phone"]');if(phoneField){phoneField.placeholder='+55 (11) 99999-9999 ou +1 202 555 0123';phoneField.addEventListener('input',()=>{phoneField.value=formatPhoneField(phoneField.value)})}
async function loadClinicLeads(id,request){
 const rows=[],seen=new Set();
 const path='nexodent_crm_leads?clinic_id=eq.'+encodeURIComponent(id)+'&select=*&order=created_at.desc,id.desc&limit=500&offset=';
 for(;;){
  const batch=await api(path+rows.length);
  if(request!==leadLoad||id!==clinicId)return [];
  if(!Array.isArray(batch))throw Error('Consulta de oportunidades incompleta.');
  for(const row of batch){
   if(seen.has(row.id))throw Error('Lista de oportunidades alterada durante a leitura. Atualize novamente.');
   seen.add(row.id);rows.push(row);
  }
  if(batch.length<500)return rows;
 }
}
let leadLoad=0;
async function load(){
 if(!clinicId)return;
 const id=clinicId,request=++leadLoad;
 const current=()=>request===leadLoad&&id===clinicId;
 void fetchGoal();
 status('Carregando oportunidades…');
 try{
  const rows=await loadClinicLeads(id,request);
  if(!current())return;
  leads=rows;
  render();
  renderGoals();
  window.dispatchEvent(new CustomEvent('nexocrm:leads-loaded',{detail:{clinicId,leads}}));
  status('Dados atualizados.');
  if(window.NexoCRMIntegracao)window.NexoCRMIntegracao.listarPendentes(clinicId,cloud);
  // Não bloquear a primeira exibição com o preenchimento de telefones.
  syncLeadPhonesFromPatients(id,rows,current).then(changed=>{
   if(!changed||!current())return;
   render();
   window.dispatchEvent(new CustomEvent('nexocrm:phones-updated',{detail:{clinicId,leads}}));
  }).catch(error=>console.warn('Sincronização de telefones dos pacientes não concluída:',error));
 }catch(e){if(current())status('Não foi possível carregar o CRM: '+e.message,true)}
}
function localDay(v){if(!v)return '';const d=new Date(v);if(Number.isNaN(d.getTime()))return String(v).slice(0,10);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
function today(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
// Metas comerciais sincronizadas por clínica e mês no Supabase.
const goalMonthEl=$('goal-month');
let goalValue=null,goalCanEdit=false,goalRequest=0;
function editGoal(open){
 $('goal-editor').hidden=!open;
 $('goal-edit').setAttribute('aria-expanded',String(open));
 if(open){$('goal-input').focus();$('goal-input').select();}
 else $('goal-input').value=goalValue===null?'':String(goalValue);
}
async function fetchGoal(){
 editGoal(false);
 $('goal-edit').disabled=true;
 goalCanEdit=false;
 goalRequest++;
 goalValue=null;
 if(goalMonthEl)renderGoals();
 if(!clinicId||!goalMonthEl?.value)return;
 const token=goalRequest,selectedClinic=clinicId,selectedMonth=goalMonthEl.value;
 const feedback=$('goal-feedback');feedback.textContent='Carregando meta…';
 try{
  const [rows,access]=await Promise.all([
   api('nexodent_crm_goals?clinic_id=eq.'+encodeURIComponent(selectedClinic)+'&month=eq.'+encodeURIComponent(selectedMonth)+'&select=target_amount&limit=1'),
   api('rpc/nexodent_crm_goal_can_edit',{method:'POST',body:{p_clinic_id:selectedClinic}})
  ]);
  if(token!==goalRequest||clinicId!==selectedClinic||goalMonthEl.value!==selectedMonth)return;
  goalValue=Array.isArray(rows)&&rows.length?Number(rows[0].target_amount):null;
  goalCanEdit=access===true;
  $('goal-edit').disabled=!goalCanEdit;
  $('goal-input').disabled=!goalCanEdit;$('goal-save').disabled=!goalCanEdit;
  feedback.textContent=goalCanEdit?'Meta compartilhada com a equipe.':'Somente o administrador pode alterar a meta.';
  renderGoals();
 }catch(e){
  if(token!==goalRequest)return;
  goalValue=null;goalCanEdit=false;$('goal-input').disabled=true;$('goal-save').disabled=true;
  feedback.textContent='Não foi possível consultar as metas. Execute a migração SQL 27 no Supabase. '+e.message;
  renderGoals();
 }
}
function renderGoals(){
 if(!goalMonthEl)return;
 const month=goalMonthEl.value,goal=goalValue;
 let won=null;
 try{won=window.parent.crmMonthlySales?.(clinicId,month);}catch{ /* Sem acesso ao painel da clínica. */ }
 const available=Number.isFinite(won);
 const percent=available&&goal?won/goal*100:null;
 const remain=percent===null?null:Math.max(0,goal-won);
 $('goal-target').textContent=goal?money(goal):'Não definida';
 $('goal-won').textContent=available?money(won):'—';
 $('goal-source').textContent=available
  ?'Usa o total de Vendas do mês. Pagamentos e oportunidades do CRM não são somados novamente.'
  :'Vendas indisponíveis. Abra o CRM pela clínica selecionada com acesso a Vendas.';
 $('goal-percent').textContent=percent===null?'—':percent.toLocaleString('pt-BR',{maximumFractionDigits:1})+'%';
 $('goal-remaining').textContent=remain===null?'—':money(remain);
 $('goal-progress').style.setProperty('--achievement',Math.max(0,Math.min(100,percent??0))+'%');
 $('goal-progress').setAttribute('aria-valuetext',!available?'Vendas indisponíveis':goal?$('goal-percent').textContent:'Meta não definida');
 $('goal-progress').setAttribute('aria-valuenow',String(percent===null?0:Math.max(0,Math.min(100,Math.round(percent)))));
 if($('goal-editor').hidden)$('goal-input').value=goal===null?'':String(goal);
}
if(goalMonthEl){
 goalMonthEl.value=today().slice(0,7);
 $('goal-input').disabled=true;$('goal-save').disabled=true;
 goalMonthEl.addEventListener('change',()=>{if(!goalMonthEl.value)goalMonthEl.value=today().slice(0,7);fetchGoal()});
 $('goal-edit').onclick=()=>{if(goalCanEdit)editGoal($('goal-editor').hidden)};
 $('goal-cancel').onclick=()=>{editGoal(false);$('goal-feedback').textContent='Meta compartilhada com a equipe.'};
 $('goal-save').addEventListener('click',async()=>{
  const month=goalMonthEl.value,value=Number($('goal-input').value),selectedClinic=clinicId;
  if(!goalCanEdit||!selectedClinic)return;
  if(!Number.isFinite(value)||value<=0){$('goal-feedback').textContent='Informe uma meta maior que zero.';return}
  const btn=$('goal-save');btn.disabled=true;
  try{
   await api('rpc/nexodent_crm_goal_save',{method:'POST',body:{p_clinic_id:selectedClinic,p_month:month,p_target:value}});
   if(clinicId===selectedClinic&&goalMonthEl.value===month)await fetchGoal();
   $('goal-feedback').textContent='Meta salva no Supabase para a clínica.';
  }catch(e){$('goal-feedback').textContent='Erro ao salvar meta: '+e.message;btn.disabled=false}
 });
}
function followupDate(day){if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return day||'';const [y,m,d]=day.split('-');return d+'/'+m+'/'+y}
const resultMarker=/\[NEXODENT_RESULT:(?:FECHADO|PERDIDA)\|[^\]\r\n]*\]/g;
const resultData=x=>{const m=String(x?.notes||'').match(/\[NEXODENT_RESULT:(FECHADO|PERDIDA)\|([0-9]{4}-[0-9]{2}-[0-9]{2})(?:\|([^\]\r\n]*))?\]/);return m?{type:m[1],day:m[2],reason:decodeURIComponent(m[3]||'')}:null};
// Central de recuperação: somente orçamentos vinculados manualmente ao CRM.
// Preferencia comercial preservada nas observacoes existentes, sem alterar o banco.
const optoutMarker='[NEXODENT_NO_CONTACT]';
const isOptedOut=x=>String(x?.notes||'').includes(optoutMarker);
function recoverySuggestion(x,days){
 const notes=String(x.notes||'').toLocaleLowerCase('pt-BR');
 const first=String(x.name||'').trim().split(/\s+/)[0]||'Olá';
 if(notes.includes('parcelamento')||notes.includes('parcelar'))return {reason:'Dúvida sobre parcelamento',message:`Olá, ${first}! Tudo bem? Sobre as condições de pagamento do seu tratamento, gostaria de saber se ficou alguma dúvida. Posso ajudar a esclarecer as opções disponíveis na clínica.`};
 if(notes.includes('preço')||notes.includes('caro')||notes.includes('valor alto'))return {reason:'Dúvida sobre valores',message:`Olá, ${first}! Tudo bem? Estou entrando em contato para saber se gostaria de esclarecer alguma dúvida sobre seu plano de tratamento e as condições disponíveis.`};
 if(days>=15)return {reason:'Acompanhamento após 15 dias',message:`Olá, ${first}! Tudo bem? Gostaria de saber se ainda tem interesse em conversar sobre seu plano de tratamento. Caso prefira não receber novos contatos, é só nos avisar.`};
 if(days>=7)return {reason:'Acompanhamento após 7 dias',message:`Olá, ${first}! Tudo bem? Passando para saber se ficou alguma dúvida sobre o orçamento e se podemos ajudar com mais informações.`};
 if(days>=3)return {reason:'Acompanhamento após 3 dias',message:`Olá, ${first}! Tudo bem? Conseguiu analisar o orçamento do tratamento? Se tiver alguma dúvida, estamos à disposição.`};
 return {reason:'Primeiro acompanhamento',message:`Olá, ${first}! Tudo bem? Agradecemos sua visita! Ficou alguma dúvida sobre o tratamento proposto? Estamos à disposição.`};
}
// Pontuação heurística: priorização operacional, não previsão estatística de conversão.
let recoveryPriorityFilter='all';
function recoveryPriority(item){
 const value=Math.max(0,Number(item.x.estimated_value)||0);
 const score=(item.late?45:0)+(item.days>=15?30:item.days>=7?20:item.days>=3?10:0)+(value>=5000?20:value>=2000?12:value>0?5:0);
 const level=score>=55?'Alta':score>=25?'Média':'Baixa';
 const next=item.late?'Retomar o contato atrasado':item.days>=7?'Confirmar interesse e combinar próximo retorno':item.days>=3?'Esclarecer dúvidas sobre o orçamento':'Acompanhar na data combinada';
 return {score,level,next};
}
let recoveryPhone='';
function recoveryLastContact(x){
 const entries=[...String(x.notes||'').matchAll(/\[(\d{2})\/(\d{2})\/(\d{4}),?[^\]]*\]\s*(?:WhatsApp|Ligação|Presencial|Proposta|Outro|Contato):/g)];
 if(!entries.length)return String(x.created_at||'').slice(0,10);
 return entries.map(m=>m[3]+'-'+m[2]+'-'+m[1]).sort().at(-1);
}
function renderRecovery(){
 const box=$('recovery-list');if(!box)return;
 const imported=leads.filter(x=>/\[NEXODENT_BUDGET:[^\]\r\n]+\]/.test(String(x.notes||'')));
 const open=imported.filter(x=>x.stage!=='Fechado'&&x.stage!=='Perdida');
 const won=imported.filter(x=>x.stage==='Fechado');
 $('recovery-count').textContent=String(open.length);
 $('recovery-open-value').textContent=money(open.reduce((n,x)=>n+(Number(x.estimated_value)||0),0));
 $('recovery-won-value').textContent=money(won.reduce((n,x)=>n+(Number(x.estimated_value)||0),0));
 box.replaceChildren();
 if(!open.length){box.textContent='Nenhum orçamento importado em negociação no momento.';return}
 const now=today();const dayDiff=day=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(day))return 0;return Math.max(0,Math.floor((new Date(now+'T12:00:00')-new Date(day+'T12:00:00'))/86400000))};
 const sorted=open.map(x=>({x,days:dayDiff(recoveryLastContact(x)),late:!!x.next_contact_at&&localDay(x.next_contact_at)<now})).map(item=>({...item,priority:recoveryPriority(item)})).filter(item=>recoveryPriorityFilter==='all'||item.priority.level===recoveryPriorityFilter).sort((a,b)=>b.priority.score-a.priority.score||b.days-a.days||(Number(b.x.estimated_value)||0)-(Number(a.x.estimated_value)||0));
 const shown=$('recovery-filter-count');if(shown)shown.textContent=sorted.length+' de '+open.length+' oportunidades';
 for(const item of sorted){const x=item.x;const card=document.createElement('article');card.className='recovery-item';
 const info=document.createElement('div');const name=document.createElement('strong');name.textContent=x.name;const detail=document.createElement('small');detail.textContent=x.stage+' · '+money(x.estimated_value)+' · '+(item.late?'Retorno atrasado':item.days>=7?'Sem contato há '+item.days+' dias':'Último contato há '+item.days+' dia(s)');info.append(name,detail);const priority=document.createElement('small');priority.className='crm-recovery-priority';priority.textContent='Prioridade '+item.priority.level+' ('+item.priority.score+'/95) · Próxima ação: '+(isOptedOut(x)?'Não contatar — preferência registrada':item.priority.next);info.append(priority);if(isOptedOut(x)){const badge=document.createElement('small');badge.className='crm-no-contact';badge.textContent='Não deseja contatos comerciais';info.append(badge)}else{const suggestion=recoverySuggestion(x,item.days);const hint=document.createElement('small');hint.textContent='Sugestão: '+suggestion.reason;info.append(hint)}
 const actions=document.createElement('div');actions.className='recovery-actions';const openBtn=document.createElement('button');openBtn.type='button';openBtn.textContent='Abrir ficha';openBtn.onclick=()=>edit(x);actions.append(openBtn);
 const rawPhone=String(x.phone||'').trim(),phone=rawPhone.replace(/\D/g,'');if(!isOptedOut(x)&&phone.length>=8&&phone.length<=15){const whats=document.createElement('button');whats.type='button';whats.textContent='Preparar WhatsApp';whats.onclick=()=>{recoveryPhone=rawPhone.startsWith('+')?phone:(phone.length<=11?'55'+phone:phone);const suggestion=recoverySuggestion(x,item.days);$('recovery-guidance').textContent='Sugestão: '+suggestion.reason+'. Revise antes de abrir o WhatsApp.';$('recovery-text').value=suggestion.message;$('recovery-message').showModal()};actions.append(whats)}
 card.append(info,actions);box.append(card)}
}
document.querySelectorAll('[data-recovery-priority]').forEach(btn=>btn.addEventListener('click',()=>{recoveryPriorityFilter=btn.dataset.recoveryPriority;document.querySelectorAll('[data-recovery-priority]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));renderRecovery()}));
$('recovery-send').addEventListener('click',()=>{const message=$('recovery-text').value.trim();if(!message||!recoveryPhone)return;const url='https://wa.me/'+recoveryPhone+'?text='+encodeURIComponent(message);window.open(url,'_blank','noopener,noreferrer');$('recovery-message').close()});
function renderSales(){
 const period=$('sales-period')?.value||'all';const results=leads.filter(x=>{const r=resultData(x);return r&&(period==='all'||r.day.startsWith(period))});
 const wins=results.filter(x=>x.stage==='Fechado'&&resultData(x)?.type==='FECHADO');
 const losses=results.filter(x=>x.stage==='Perdida'&&resultData(x)?.type==='PERDIDA');
 const eligible=leads.filter(x=>period==='all'||String(x.created_at||'').slice(0,7)===period);
 const cohortWins=eligible.filter(x=>x.stage==='Fechado');
 $('sales-won').textContent=String(wins.length);$('sales-lost').textContent=String(losses.length);
 $('sales-total').textContent=money(wins.reduce((a,x)=>a+Number(x.estimated_value||0),0));
 $('sales-rate').textContent=eligible.length?(100*cohortWins.length/eligible.length).toLocaleString('pt-BR',{maximumFractionDigits:1})+'%':'—';
 const rows=$('sales-rows');rows.replaceChildren();
 for(const x of [...results].sort((a,b)=>resultData(b).day.localeCompare(resultData(a).day))){const r=resultData(x),line=document.createElement('button');line.type='button';line.className='sales-row';line.textContent=followupDate(r.day)+' · '+x.name+' · '+(r.type==='FECHADO'?'Fechado — '+money(x.estimated_value):'Perdida — '+(r.reason||'Sem motivo'));line.onclick=()=>edit(x);rows.append(line)}
 if(!results.length)rows.textContent='Nenhum fechamento ou perda registrado neste período. Registros anteriores à atualização não têm data de conversão e não entram no relatório.';
 renderSalesInsights(eligible,losses);

}
function renderSalesInsights(cohort,losses){
 const funnel=$('sales-funnel'),reasons=$('sales-reasons');if(!funnel||!reasons)return;
 funnel.replaceChildren();reasons.replaceChildren();
 const allStages=['Novo lead','Orçamento','Contatado','Agendado','Fechado','Perdida'];
 const count=cohort.length;
 for(const stage of allStages){const n=cohort.filter(x=>x.stage===stage).length;const item=document.createElement('div');item.className='sales-insight-row';
 const label=document.createElement('span');label.textContent=stage;const track=document.createElement('div');track.className='sales-insight-track';const bar=document.createElement('span');bar.style.width=(count?100*n/count:0)+'%';track.append(bar);
 const value=document.createElement('strong');value.textContent=String(n);item.append(label,track,value);funnel.append(item)}
 const grouped=new Map();for(const x of losses){const reason=resultData(x)?.reason||'Sem motivo';grouped.set(reason,(grouped.get(reason)||0)+1)}
 if(!grouped.size){reasons.textContent='Nenhuma perda registrada no período.';return}
 for(const [reason,n] of [...grouped].sort((a,b)=>b[1]-a[1])){const row=document.createElement('div');row.className='sales-insight-row';const label=document.createElement('span');label.textContent=reason;const track=document.createElement('div');track.className='sales-insight-track';const bar=document.createElement('span');bar.style.width=(100*n/losses.length)+'%';track.append(bar);const value=document.createElement('strong');value.textContent=String(n);row.append(label,track,value);reasons.append(row)}
}
function toggleResult(){const stage=$('stage').value,loss=$('loss-reason-wrap');loss.hidden=stage!=='Perdida';$('loss-reason').required=stage==='Perdida';$('result-help').textContent=stage==='Fechado'?'O fechamento registra uma venda comercial, sem gerar pagamento.':stage==='Perdida'?'Informe o motivo da oportunidade perdida.':'Alterações de etapa não geram movimentação financeira.'}

// Fila diária derivada das oportunidades: não grava nem envia mensagens automaticamente.
let dailyFilter='all';
let dailyOwnerFilter='all';
let dailySearch='';
let currentAuthUserId='';
function syncDailyOwners(){const select=$('daily-owner');if(!select)return;const keep=select.value||dailyOwnerFilter;select.replaceChildren();for(const [value,label] of [['all','Todos os funcionários'],['mine','Minhas oportunidades'],['unassigned','Sem responsável']]){const option=document.createElement('option');option.value=value;option.textContent=label;select.append(option)}for(const member of commercialMembers){const option=document.createElement('option');option.value=member.id;option.textContent=member.name;select.append(option)}select.value=[...select.options].some(o=>o.value===keep)?keep:'all';dailyOwnerFilter=select.value}
const dailyContactPattern=/\[(\d{2})\/(\d{2})\/(\d{4}),?[^\]]*\]\s*(?:WhatsApp|Ligação|Presencial|Proposta|Outro|Contato):/g;
function dailyLastContact(x){let last=String(x.created_at||'').slice(0,10);for(const m of String(x.notes||'').matchAll(dailyContactPattern)){const day=m[3]+'-'+m[2]+'-'+m[1];if(day>last)last=day}return last}
function dailyAttempts(x){return [...String(x.notes||'').matchAll(dailyContactPattern)].length}
function renderDailyQueue(){
 const box=$('daily-list');if(!box)return;
 const now=today();
 const rows=leads.filter(x=>x.stage!=='Fechado'&&x.stage!=='Perdida'&&!isOptedOut(x)).flatMap(x=>{
  const day=localDay(x.next_contact_at);
  if(!day)return [];
  const category=day<now?'late':day===now?'today':'upcoming';
  return [{x,day,last:dailyLastContact(x),category,attempts:dailyAttempts(x)}];
 });
 const counts={late:0,today:0,upcoming:0};
 for(const row of rows)counts[row.category]++;
 for(const [category,count] of Object.entries(counts))$('daily-'+category).textContent=String(count);
 $('daily-total').textContent=rows.length+' agendado(s)';
 document.querySelectorAll('[data-daily]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.daily===dailyFilter)));
 const selected=rows.filter(row=>(dailyFilter==='all'||row.category===dailyFilter)&&(dailyOwnerFilter==='all'||(dailyOwnerFilter==='mine'&&currentAuthUserId&&String(row.x.commercial_owner_id||'')===currentAuthUserId)||(dailyOwnerFilter==='unassigned'&&!row.x.commercial_owner_id)||String(row.x.commercial_owner_id||'')===dailyOwnerFilter)&&(!dailySearch||(row.x.name+' '+(row.x.phone||'')).toLocaleLowerCase('pt-BR').includes(dailySearch))).sort((a,b)=>({late:0,today:1,upcoming:2}[a.category]-{late:0,today:1,upcoming:2}[b.category])||a.day.localeCompare(b.day)||Number(b.x.estimated_value||0)-Number(a.x.estimated_value||0));
 if(dailySort==='value')selected.sort((a,b)=>Number(b.x.estimated_value||0)-Number(a.x.estimated_value||0));
 else if(dailySort==='attempts')selected.sort((a,b)=>a.attempts-b.attempts);
 else if(dailySort==='name')selected.sort((a,b)=>String(a.x.name).localeCompare(String(b.x.name),'pt-BR'));
 dailyVisibleRows=selected;
 $('daily-visible').textContent=String(selected.length);$('daily-value').textContent=money(selected.reduce((sum,row)=>sum+(Number(row.x.estimated_value)||0),0));$('daily-attempts').textContent=String(selected.reduce((sum,row)=>sum+row.attempts,0));
 box.replaceChildren();if(!selected.length){box.textContent='Nenhum retorno agendado neste filtro.';return}
 for(const row of selected){const item=document.createElement('div');item.className='daily-row';item.dataset.dailyCategory=row.category;const info=document.createElement('div');const name=document.createElement('strong');name.textContent=row.x.name;const detail=document.createElement('small');detail.textContent=(row.category==='late'?'Retorno atrasado desde '+followupDate(row.day):row.category==='today'?'Retorno marcado para hoje':'Retorno marcado para '+followupDate(row.day))+' · '+row.attempts+' contato(s) registrado(s)';const suggestion=document.createElement('small');suggestion.textContent='Próxima ação: '+(row.category==='late'?'reagendar ou registrar retorno':row.category==='today'?'realizar o contato combinado':'acompanhar na data combinada');info.append(name,detail,suggestion);const actions=document.createElement('div');actions.className='daily-row-actions';const button=document.createElement('button');button.type='button';button.textContent='Abrir ficha';button.onclick=()=>edit(row.x);actions.append(button);const attempt=document.createElement('button');attempt.type='button';attempt.textContent='Registrar contato';attempt.onclick=()=>{edit(row.x);$('contact_type').value='Ligação';$('contact_log').focus()};actions.append(attempt);const returnBtn=document.createElement('button');returnBtn.type='button';returnBtn.textContent='Agendar retorno';returnBtn.onclick=()=>{edit(row.x);$('form').elements.next_contact_at.focus()};actions.append(returnBtn);
 if(row.category!=='upcoming'){
  const done=document.createElement('button');
  done.type='button';
  done.textContent='Concluir retorno';
  done.disabled=completingTask;
  done.onclick=()=>completeTask(row.x);
  actions.append(done);
 }
 const owner=commercialMembers.find(m=>m.id===row.x.commercial_owner_id);const ownerLabel=document.createElement('small');ownerLabel.textContent='Responsável: '+(owner?.name||'Não atribuído')+' · '+money(row.x.estimated_value);info.append(ownerLabel);item.append(info,actions);box.append(item)}
}
document.querySelectorAll('[data-daily]').forEach(button=>button.addEventListener('click',()=>{dailyFilter=button.dataset.daily;renderDailyQueue()}));
$('daily-owner')?.addEventListener('change',e=>{dailyOwnerFilter=e.target.value;renderDailyQueue()});
$('daily-search')?.addEventListener('input',e=>{dailySearch=e.target.value.trim().toLocaleLowerCase('pt-BR');renderDailyQueue()});

// Tarefas derivadas do próximo contato; nenhuma tabela adicional ou envio automático.
// Ferramentas da fila: ordenação e exportação local, sem alterar dados no Supabase.
let dailySort='urgency';
let dailyVisibleRows=[];
function csvSafe(value){const v=String(value??'').replace(/[\r\n]+/g,' ').trim();return '"'+(/^[=+@\-\t]/.test(v)?"'"+v:v).replace(/"/g,'""')+'"'}
$('daily-sort')?.addEventListener('change',event=>{dailySort=event.target.value;renderDailyQueue()});
$('daily-export')?.addEventListener('click',()=>{
 const feedback=$('daily-export-feedback');
 if(!dailyVisibleRows.length){feedback.textContent='Nenhum paciente no filtro selecionado.';return}
 const cols=['Paciente','Telefone','Etapa','Prioridade','Próximo contato','Último contato','Tentativas','Responsável','Valor estimado'];
 const lines=[cols.map(csvSafe).join(';')];
 for(const row of dailyVisibleRows){const x=row.x,owner=commercialMembers.find(m=>m.id===x.commercial_owner_id);lines.push([x.name,x.phone||'',x.stage,row.category==='late'?'Atrasado':row.category==='today'?'Hoje':'Próximo',row.day||'',row.last||'',row.attempts,owner?.name||'Não atribuído',Number(x.estimated_value)||0].map(csvSafe).join(';'))}
 const blob=new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'});const url=URL.createObjectURL(blob);const link=document.createElement('a');link.href=url;link.download='nexodent-fila-comercial-'+today()+'.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);feedback.textContent=dailyVisibleRows.length+' registro(s) exportado(s). Proteja os dados dos pacientes.';
});
let completingTask=false;
async function completeTask(x){
 if(completingTask||!clinicId||!x?.id)return;
 if(!confirm('Concluir o contato agendado de '+x.name+'? Isso registra somente a tarefa executada; não confirma que o paciente respondeu.'))return;
 completingTask=true;const feedback=$('tasks-feedback');feedback.textContent='Registrando conclusão…';renderDailyQueue();
 try{
  const path='nexodent_crm_leads?id=eq.'+encodeURIComponent(x.id)+'&clinic_id=eq.'+encodeURIComponent(clinicId);
  const current=await api(path+'&select=id,notes,next_contact_at,stage&limit=1');
  if(!Array.isArray(current)||current.length!==1)throw new Error('O registro não foi encontrado nesta clínica.');
  const row=current[0];if(row.stage==='Fechado'||row.stage==='Perdida'||isOptedOut(row))throw new Error('Esta oportunidade não permite novos contatos.');
  if(localDay(row.next_contact_at)!==localDay(x.next_contact_at))throw new Error('A data foi alterada em outra sessão. Atualize a lista.');
  const stamp=new Date().toLocaleString('pt-BR');const entry='['+stamp+'] Tarefa: acompanhamento programado concluído (sem confirmação de resposta).';
  const notes=(String(row.notes||'').trim()?String(row.notes).trim()+'\n':'')+entry;
  if(notes.length>3000)throw new Error('O histórico atingiu o limite de 3.000 caracteres. Abra a ficha para revisar antes de concluir.');
  await api(path,{method:'PATCH',body:{notes,next_contact_at:null}});
  const check=await api(path+'&select=id,source,stage,notes,next_contact_at,commercial_owner_id,triage_status&limit=1');
  if(!Array.isArray(check)||check.length!==1||check[0].notes!==notes||check[0].next_contact_at)throw new Error('Não foi possível confirmar a gravação da tarefa.');
  feedback.textContent='Tarefa concluída e registrada no histórico. Para novo contato, use Agendar retorno na ficha.';
  await load();
 }catch(e){feedback.textContent='Erro: '+e.message;status('Falha ao concluir tarefa: '+e.message,true)}finally{completingTask=false;renderDailyQueue()}
}

// Painel somente leitura: calcula a produtividade a partir de registros persistidos.
function renderProductivity(){
 const period=$('productivity-period')?.value||'month';
 const now=new Date();const start=new Date(now.getFullYear(),now.getMonth(),now.getDate());
 if(period==='week')start.setDate(start.getDate()-6);
 if(period==='month')start.setDate(1);
 const dateAllowed=day=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(day||''))return false;if(period==='all')return true;const d=new Date(day+'T12:00:00');return !Number.isNaN(d.getTime())&&d>=start&&d<=now};
 let contacts=0,done=0,wins=0,recovered=0;
 const contactLine=/^\[(\d{2})\/(\d{2})\/(\d{4}),?[^\]]*\]\s*(WhatsApp|Ligação|Presencial|Proposta|Outro|Contato):/;
 const taskLine=/^\[(\d{2})\/(\d{2})\/(\d{4}),?[^\]]*\]\s*Tarefa:\s*acompanhamento programado concluído/;
 for(const x of leads){
  for(const line of String(x.notes||'').split(/\r?\n/)){
   let m=line.match(contactLine);if(m&&dateAllowed(m[3]+'-'+m[2]+'-'+m[1]))contacts++;
   m=line.match(taskLine);if(m&&dateAllowed(m[3]+'-'+m[2]+'-'+m[1]))done++;
  }
  const r=resultData(x);
  if(x.stage==='Fechado'&&r?.type==='FECHADO'&&dateAllowed(r.day)){
   wins++;if(getMarker(x.notes))recovered++;
  }
 }
 const pending=leads.filter(x=>x.stage!=='Fechado'&&x.stage!=='Perdida'&&!isOptedOut(x)&&x.next_contact_at&&localDay(x.next_contact_at)<=today()).length;
 $('productivity-contacts').textContent=String(contacts);
 $('productivity-done').textContent=String(done);
 $('productivity-pending').textContent=String(pending);
 $('productivity-wins').textContent=String(wins);
 $('productivity-recovered').textContent=String(recovered);
}
const sourceLabels=new Map([
 ['google ads','Google'],
 ['instagram','Meta'],
 ['indicacao','Indicação'],
 ['whatsapp','WhatsApp'],
 ['outros','Outros'],
]);
function sourceLabel(source){
 const name=String(source??'').trim();
 return sourceLabels.get(window.NexoMarketingModel.origin(name)) || name || 'Sem origem';
}
function render(){const term=$('search').value.trim().toLocaleLowerCase('pt-BR'),filtered=leads.filter(x=>(x.name+' '+(x.phone||'')).toLocaleLowerCase('pt-BR').includes(term));$('total').textContent=leads.length;$('open').textContent=leads.filter(x=>x.stage!=='Fechado'&&x.stage!=='Perdida').length;$('won').textContent=leads.filter(x=>x.stage==='Fechado').length;$('value').textContent=money(leads.filter(x=>x.stage!=='Fechado'&&x.stage!=='Perdida').reduce((s,x)=>s+Number(x.estimated_value||0),0));$('board').replaceChildren();for(const stage of stages){const col=document.createElement('section');col.className='column';col.dataset.stage=stage;const items=filtered.filter(x=>x.stage===stage||(stage==='Orçamento'&&x.stage==='Avaliado'));const title=document.createElement('h3');title.append(document.createTextNode(stage));const count=document.createElement('span');count.className='stage-count';count.textContent=String(items.length);title.append(count);col.append(title);for(const x of items){const btn=document.createElement('button');btn.className='card';btn.innerHTML='<b>'+escape(x.name)+'</b><small>'+escape(x.phone||'Sem telefone')+'</small><small class="stage-value">'+money(x.estimated_value)+'</small><span class="crm-card-labels"><span class="stage-label">'+escape(stage)+'</span><span class="crm-card-source">'+escape(sourceLabel(x.source))+'</span></span>';btn.onclick=()=>edit(x);col.append(btn)}$('board').append(col)}renderDailyQueue();renderSales();renderRecovery();renderProductivity()}function edit(x){marketingBudget=null;$('crm-marketing-link-wrap').hidden=true;if(x&&window.NexoCRMIntegracao)window.NexoCRMIntegracao.consultar(x,clinicId,cloud);editing=x?.id||null;window.dispatchEvent(new CustomEvent('nexocrm:editor-open',{detail:{leadId:editing,clinicId,commercialMembers}}));$('formtitle').textContent=x?'Editar lead':'Novo lead';$('form').reset();const sourceInput=$('form').elements.source;
 sourceInput.querySelector('[data-legacy-source]')?.remove();
 if(x&&!x.source)sourceInput.value='';
 if(x?.source&&![...sourceInput.options].some(option=>option.value===x.source)){
  const legacy=new Option(x.source,x.source);legacy.dataset.legacySource='';sourceInput.append(legacy);
 }
 for(const key of ['name','phone','source','stage','estimated_value','notes','next_contact_at'])if(x&&x[key]!=null)$('form').elements[key].value=key==='stage'&&x[key]==='Avaliado'?'Orçamento':key==='next_contact_at'?String(x[key]).slice(0,10):key==='notes'?cleanNotes(x[key]):x[key];$('commercial-owner').value=x?.commercial_owner_id||'';$('loss-reason').value=resultData(x)?.reason||'';$('contact-optout').checked=isOptedOut(x);toggleResult();$('contact_log').value='';$('contact_type').value='WhatsApp';$('history-view').textContent=(cleanNotes(x?.notes).split('\n').filter(line=>/^\[\d{2}\/\d{2}\/\d{4}.*\] /.test(line)).join('\n'))||'Nenhum contato registrado.';$('delete-lead').hidden=!x;$('editor').showModal();window.dispatchEvent(new CustomEvent('nexocrm:patient-lookup-open',{detail:{isNew:!x,clinicId,leadId:editing,leads}}))}window.addEventListener('nexocrm:open-existing-lead',e=>{const lead=leads.find(x=>String(x.id)===String(e.detail?.leadId));if(!lead)return;const dialog=$('editor');if(dialog.open)dialog.close();edit(lead)});async function loadCommercialMembers(){const idAtRequest=clinicId;const select=$('commercial-owner');select.replaceChildren();const blank=document.createElement('option');blank.value='';blank.textContent='Não atribuído';select.append(blank);commercialMembers=[];try{const rows=await api('rpc/clinic_members_list',{method:'POST',body:{p_clinic:idAtRequest}});if(idAtRequest!==clinicId)return;if(!Array.isArray(rows))throw Error('Lista inválida');for(const m of rows){const id=String(m.user_id||m.id||'');const name=String(m.nome||m.name||m.full_name||'').trim();if(!/^[0-9a-f-]{36}$/i.test(id)||!name)continue;commercialMembers.push({id,name});const opt=document.createElement('option');opt.value=id;opt.textContent=name;select.append(opt)}}catch(e){if(idAtRequest===clinicId)status('Não foi possível listar responsáveis: '+e.message,true)}finally{if(idAtRequest===clinicId){syncDailyOwners();renderDailyQueue();renderSales()}}}async function init(){if(!cloud?.enabled){status('Supabase não configurado.',true);return}try{const auth=await cloud.restoreSession();currentAuthUserId=String(auth?.user?.id||auth?.id||'');if(!auth){status('Entre no NexoDent antes de acessar o CRM.',true);return}const result=await cloud.request('/rest/v1/rpc/clinic_list',{method:'POST',body:{}});const clinics=Array.isArray(result)?result:[];if(!clinics.length){status('Nenhuma clínica autorizada para este usuário.',true);return}for(const c of clinics){const opt=document.createElement('option');opt.value=c.clinic_id;opt.textContent=c.nome;$('clinic').append(opt)}const requestedClinic=new URLSearchParams(location.search).get('clinic_id');
clinicId=clinics.find(clinic=>String(clinic.clinic_id)===requestedClinic)?.clinic_id||clinics[0].clinic_id;
$('clinic').value=clinicId;$('app').hidden=false;$('new').disabled=false;await Promise.all([loadCommercialMembers(),load()])}catch(e){status('Não foi possível validar o acesso: '+e.message,true)}}// A importacao e manual e usa uma referencia estavel para detectar repeticoes.
const budgetMarker=id=>'[NEXODENT_BUDGET:'+encodeURIComponent(id)+']';
const markerPattern=/\[NEXODENT_BUDGET:[^\]\r\n]*\]/g;
const getMarker=notes=>(String(notes||'').match(markerPattern)||[])[0]||'';
const marketingMarkerPattern=/\[NEXODENT_MARKETING_BUDGET:[^\]\r\n]+\]/g;
const cleanNotes=notes=>String(notes||'').replace(marketingMarkerPattern,'').replace(markerPattern,'').replace(/\[NEXODENT_RESULT:[^\]\r\n]*\]/g,'').replaceAll(optoutMarker,'').replace(/\n{3,}/g,'\n\n').trim();

let importingBudget=false;
window.addEventListener('nexocrm:import-budget',async event=>{
 const d=event.detail||{};const finish=(ok,msg)=>{if(typeof d.onResult==='function')d.onResult(ok,msg)};
 if(importingBudget){finish(false,'Aguarde a importação anterior.');return}
 if(!clinicId||d.clinicId!==clinicId||!d.budgetId){finish(false,'Clínica ou orçamento inválido.');return}
 if(!d.patientName||!Number.isFinite(d.total)||d.total<0){finish(false,'Dados insuficientes para importar.');return}
 if(!window.confirm('Adicionar o orçamento de '+d.patientName+' ao funil comercial?')){finish(false,'Importação cancelada.');return}
 importingBudget=true;
 try{
  // Reconsulta antes da gravação para reduzir risco de duplicação entre abas/sessões.
  const current=await api('nexodent_crm_leads?clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,notes,budget_id&limit=1000');
  if(!Array.isArray(current)||current.length===1000)throw new Error('Não foi possível verificar todas as oportunidades.');
  const marker=budgetMarker(d.budgetId);
  if(current.some(x=>String(x.budget_id||'')===String(d.budgetId)||String(x.notes||'').includes(marker))){finish(true,'Este orçamento já foi adicionado ao funil.');return}
  const ignored=await api('nexodent_crm_ignored_budgets?clinic_id=eq.'+encodeURIComponent(clinicId)+'&budget_id=eq.'+encodeURIComponent(String(d.budgetId))+'&select=budget_id&limit=1');
  if(Array.isArray(ignored)&&ignored.length){finish(false,'Este orçamento foi removido do funil anteriormente.');return}
  await api('nexodent_crm_leads',{method:'POST',body:{clinic_id:clinicId,name:d.patientName,
   phone:d.phone||'',source:'Outros',stage:'Orçamento',estimated_value:d.total,
   notes:'Origem: orçamento NexoDent. Procedimentos: '+String(d.description||'').slice(0,700)+'\n'+marker,
   budget_id:String(d.budgetId),budget_synced_at:new Date().toISOString()}});
  finish(true,'Orçamento adicionado ao funil.');await load();
 }catch(e){finish(false,'Não foi possível importar: '+e.message)}finally{importingBudget=false}
});
window.addEventListener('nexocrm:classify-marketing',async event=>{
 const {clinic,leadId,budget,done}=event.detail;
 if(!clinic||clinic!==clinicId){done('Selecione a clínica novamente.');return}
 const scope='clinic_id=eq.'+encodeURIComponent(clinic);
 try{
  if(leadId){
   const found=await api('nexodent_crm_leads?'+scope+'&id=eq.'+encodeURIComponent(leadId)+'&select=*&limit=1');
   const lead=found?.find(row=>String(row.id)===String(leadId));
   if(!lead)throw Error('Lead não encontrado. Atualize a análise.');
   if(clinic!==clinicId||$('editor').open){done();return}
   if(!leads.some(row=>row.id===lead.id))leads.push(lead);
   else leads=leads.map(row=>row.id===lead.id?lead:row);
   edit(lead);
  }else{
   if(!budget?.patient||!budget.id)throw Error('O orçamento precisa estar vinculado a um paciente.');
   const patients=await api('patients?'+scope+'&id=eq.'+encodeURIComponent(budget.patient)+'&select=id,dados,kind&limit=1');
   const patient=patients?.find(row=>String(row.id)===String(budget.patient));
   if(!patient?.dados?.nome)throw Error('Paciente do orçamento indisponível.');
   if(clinic!==clinicId||$('editor').open){done();return}
   edit(null);
   marketingBudget={id:budget.id,clinic};
   $('formtitle').textContent='Classificar origem do orçamento';
   const fields=$('form').elements;
   fields.name.value=String(patient.dados?.nome).slice(0,140);
   fields.phone.value=phoneFromPatientData(patient).slice(0,35);
   fields.estimated_value.value=budget.total===null?'':budget.total/100;
   fields.stage.value='Orçamento';
   fields.source.value='';
   const selectedBudget=marketingBudget;
   const canonical=name=>String(name||'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
   const digits=phone=>String(phone||'').replace(/\D/g,'');
   const name=canonical(fields.name.value),phone=digits(fields.phone.value);
   const candidates=leads.filter(lead=>canonical(lead.name)===name||(phone.length>=8&&digits(lead.phone)===phone));
   if(candidates.length){
    const picker=$('crm-marketing-link');
    picker.replaceChildren(new Option('Criar lead vinculado',''),...candidates.map(lead=>new Option([lead.name,lead.source,lead.stage].filter(Boolean).join(' · '),lead.id)));
    $('crm-marketing-link-wrap').hidden=false;
    picker.onchange=()=>{
     const lead=candidates.find(candidate=>String(candidate.id)===picker.value);
     if(!lead||clinic!==clinicId)return;
     $('editor').close();
     edit(lead);
     marketingBudget=selectedBudget;
     $('formtitle').textContent='Vincular orçamento e editar origem';
     $('form').elements.source.focus();
    };
   }
   toggleResult();
  }
  $('form').elements.source.focus();
  done();
 }catch(error){done(error.message||'Não foi possível abrir o registro.')}
});
$('editor').addEventListener('close',()=>{if(!$('editor').open)marketingBudget=null});
$('stage').replaceChildren();for(const s of stages){const opt=document.createElement('option');opt.value=s;opt.textContent=s;$('stage').append(opt)}$('stage').addEventListener('change',toggleResult);$('sales-period').addEventListener('change',renderSales);$('productivity-period').addEventListener('change',renderProductivity);$('sales-all').addEventListener('click',()=>{$('sales-period').value='';renderSales()});$('delete-lead').onclick=async()=>{
 const lead=leads.find(x=>String(x.id)===String(editing));
 if(!lead||!clinicId)return;
 // Leads vinculados a orçamentos podem ser recriados pela sincronização automática.
 if(!confirm('Excluir o lead "'+lead.name+'" do CRM? Esta ação não pode ser desfeita. Pacientes e prontuários não serão excluídos.'))return;
 const btn=$('delete-lead'),selectedClinic=clinicId,id=String(lead.id);btn.disabled=true;
 try{
  if(lead.budget_id){
   await api('rpc/nexodent_crm_delete_linked_lead',{method:'POST',body:{p_clinic_id:selectedClinic,p_lead_id:id}});
  }else{
   await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(selectedClinic),{method:'DELETE'});
  }
  const remaining=await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(selectedClinic)+'&select=id&limit=1');
  if(!Array.isArray(remaining)||remaining.length)throw Error('O registro continua no banco. Verifique a permissão de exclusão.');
  if(clinicId!==selectedClinic){$('editor').close();return}
  $('editor').close();editing=null;await load();status('Lead excluído do CRM.');
 }catch(e){status('Não foi possível excluir o lead: '+e.message,true);alert('Não foi possível excluir: '+e.message)}finally{btn.disabled=false}
};
$('new').onclick=()=>edit(null);$('cancel').onclick=()=>$('editor').close();$('refresh').onclick=load;$('search').oninput=render;$('clinic').onchange=()=>{clinicId=$('clinic').value;if(window.NexoCRMIntegracao){window.NexoCRMIntegracao.limpar();window.NexoCRMIntegracao.cancelarPendentes()}leads=[];goalValue=null;goalCanEdit=false;$('goal-input').disabled=true;$('goal-save').disabled=true;const members=loadCommercialMembers();render();renderGoals();Promise.all([members,load()])};$('form').onsubmit=async e=>{e.preventDefault();const fd=new FormData(e.target),payload={name:String(fd.get('name')).trim(),phone:String(fd.get('phone')).trim(),source:String(fd.get('source')),stage:String(fd.get('stage')),estimated_value:Number(fd.get('estimated_value')||0),notes:String(fd.get('notes')).trim(),next_contact_at:fd.get('next_contact_at')||null,commercial_owner_id:fd.get('commercial_owner')||null};if(!payload.name)return;
 if(!payload.source){alert('Selecione a origem do lead.');return}
 const budgetToLink=marketingBudget;
 if(payload.commercial_owner_id&&!commercialMembers.some(m=>m.id===payload.commercial_owner_id)){status('Responsável inválido para esta clínica.',true);return}const original=editing?leads.find(x=>String(x.id)===String(editing)):null;
 const preservedMarker=getMarker(original?.notes);payload.notes=payload.notes.replace(marketingMarkerPattern,'').replaceAll(optoutMarker,'').trim();if(fd.get('contact_optout'))payload.notes=(payload.notes?payload.notes+'\n':'')+optoutMarker;const triageModel=window.NexoDentBaseLeadsModel;const currentTriage=original?(triageModel?.statusOf(original)||original.triage_status||'novo'):'novo';if(fd.get('contact_optout'))payload.triage_status='nao_deseja_contato';else if(!editing||original?.triage_status==='nao_deseja_contato')payload.triage_status=triageModel?.inferStatus({stage:payload.stage,notes:payload.notes})||'novo';const previousResult=resultData(original);const nextStage=payload.stage;const lossReason=String(fd.get('loss_reason')||'').trim();if(nextStage==='Perdida'&&!lossReason){status('Informe o motivo da oportunidade perdida.',true);return}
 const log=String(fd.get('contact_log')||'').trim();
 if(log){const type=String(fd.get('contact_type')||'Contato');const stamp=new Date().toLocaleString('pt-BR');const entry='['+stamp+'] '+type+': '+log.replace(/[\r\n]+/g,' ');payload.notes=(payload.notes?payload.notes+'\n':'')+entry;if(currentTriage==='novo'&&payload.triage_status!=='nao_deseja_contato')payload.triage_status=triageModel?.statusAfterContact(currentTriage,log)||(/não respondeu|nao respondeu/i.test(log)?'sem_resposta':'primeiro_contato');if(payload.notes.length>3000){status('Histórico atingiu o limite de 3.000 caracteres. Salve uma cópia antes de continuar.',true);return}}
 if(nextStage==='Fechado'||nextStage==='Perdida'){const kind=nextStage==='Fechado'?'FECHADO':'PERDIDA';const day=previousResult?.type===kind?previousResult.day:today();const reason=kind==='PERDIDA'?'|'+encodeURIComponent(lossReason):'';payload.notes=(payload.notes?payload.notes+'\n':'')+'[NEXODENT_RESULT:'+kind+'|'+day+reason+']'}
 if(preservedMarker)payload.notes=(payload.notes?payload.notes+'\n':'')+preservedMarker;
 const marketingMarkers=new Set(String(original?.notes||'').match(marketingMarkerPattern)||[]);
 if(budgetToLink&&editing)marketingMarkers.add('[NEXODENT_MARKETING_BUDGET:'+encodeURIComponent(budgetToLink.id)+']');
 if(budgetToLink&&!editing)payload.notes=[payload.notes,budgetMarker(budgetToLink.id)].filter(Boolean).join('\n');
 if(marketingMarkers.size)payload.notes=[payload.notes,...marketingMarkers].filter(Boolean).join('\n');
 if(payload.notes.length>3000){status('Observações e histórico excedem 3.000 caracteres.',true);return}
 const btn=$('save');btn.disabled=true;try{
 if(editing){
  await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(editing)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body:payload});
  const check=await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(editing)+'&clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,source,stage,notes,next_contact_at,commercial_owner_id,triage_status&limit=1');
  if(!Array.isArray(check)||check.length!==1||String(check[0].source||'')!==payload.source||String(check[0].stage||'')!==payload.stage||String(check[0].notes||'')!==payload.notes||String(check[0].next_contact_at||'').slice(0,10)!==String(payload.next_contact_at||'').slice(0,10)||String(check[0].commercial_owner_id||'')!==String(payload.commercial_owner_id||'')||(payload.triage_status&&String(check[0].triage_status||'')!==payload.triage_status))
   throw new Error('A alteração não foi gravada no Supabase (inclusive a etapa do lead). Verifique a permissão UPDATE do CRM para este funcionário.');
 }else if(budgetToLink){
  const clinic=budgetToLink.clinic;
  if(clinic!==clinicId)throw Error('A clínica selecionada mudou.');
  const scope='clinic_id=eq.'+encodeURIComponent(clinic)+'&budget_id=eq.'+encodeURIComponent(budgetToLink.id);
  const existing=await api('nexodent_crm_leads?'+scope+'&select=id&limit=1');
  if(!Array.isArray(existing)||existing.length)throw Error('O orçamento já tem uma oportunidade. Atualize a análise e edite o lead vinculado.');
  const saved=await api('nexodent_crm_leads?select=id,source,budget_id',{
   method:'POST',headers:{Prefer:'return=representation'},
   body:{...payload,clinic_id:clinic,budget_id:String(budgetToLink.id),budget_synced_at:new Date().toISOString()}
  });
  if(!Array.isArray(saved)||saved.length!==1||saved[0].source!==payload.source||String(saved[0].budget_id)!==String(budgetToLink.id))
   throw Error('Não foi possível confirmar a origem do orçamento no Supabase.');
 }else await api('nexodent_crm_leads',{method:'POST',body:{...payload,clinic_id:clinicId}});
 $('editor').close();await load()
 }catch(err){status('Falha ao salvar: '+err.message,true);alert('Não foi possível confirmar o salvamento: '+err.message)}finally{btn.disabled=false}};init()})();