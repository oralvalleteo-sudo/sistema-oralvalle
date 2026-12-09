(()=>{'use strict';
const $=id=>document.getElementById(id),box=$('crm-base-leads');if(!box)return;
const model=window.NexoDentBaseLeadsModel;if(!model){console.error('Modelo da Base de Leads não carregado.');return}
let clinicId=null,rows=[],busy=false,activeStatus='todos',selectedLeadId=null,panelMode='edit';
const cloud=window.OralCloud,api=(p,o)=>cloud.request('/rest/v1/'+p,o);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const marker='[NEXODENT_BASE_LEAD:',optoutMarker='[NEXODENT_NO_CONTACT]';
const meta=x=>{const n=String(x.notes||''),m=n.match(/\[NEXODENT_BASE_LEAD:([^\]]+)\]/);if(!m)return {};try{return JSON.parse(decodeURIComponent(m[1]))}catch{return {}}};
const strip=n=>String(n||'').replace(/\n?\[NEXODENT_BASE_LEAD:[^\]]+\]/g,'').trim();
const phone=v=>String(v??'').replace(/\D/g,'');
const phoneOf=x=>{
 const candidates=[x?.phone,x?.telefone,x?.celular,x?.whatsapp,x?.mobile,x?.contact_phone,x?.phone_number,x?.telephone,meta(x).phone,meta(x).telefone,meta(x).celular,meta(x).whatsapp];
 return String(candidates.find(v=>v!==null&&v!==undefined&&String(v).trim()&&phone(v))||'').trim();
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
function noteWith(x,data,event){const clean=strip(x.notes),old=meta(x),next={...old,...data,history:[...(old.history||[]),{at:new Date().toISOString(),event,user:cloud.user?.id||cloud.auth?.user?.id||'sessão atual'}].slice(-100)};return [clean,marker+encodeURIComponent(JSON.stringify(next))+']'].filter(Boolean).join('\n')}
function selectedYearRows(){const year=$('base-filter-year').value;return rows.filter(x=>year==='todos'||(year==='sem-data'?!model.yearOf(x.created_at):model.yearOf(x.created_at)===year))}
function filters(){return {year:$('base-filter-year').value,status:activeStatus,search:$('base-search').value,response:$('base-filter-response').value,interest:$('base-filter-interest').value}}
function visible(){return model.filterRows(rows,filters(),meta)}
function renderYears(){const select=$('base-filter-year'),previous=select.value||'todos',years=[...new Set(rows.map(x=>model.yearOf(x.created_at)).filter(Boolean))].sort((a,b)=>Number(b)-Number(a));select.replaceChildren(new Option('Todos os anos','todos'),...years.map(y=>new Option(y,y)),new Option('Sem data','sem-data'));select.value=[...select.options].some(o=>o.value===previous)?previous:'todos'}
function renderTabs(){const scope=selectedYearRows(),counts=new Map();for(const row of scope){const status=model.statusOf(row);counts.set(status,(counts.get(status)||0)+1)}box.querySelectorAll('[data-base-status]').forEach(button=>{const key=button.dataset.baseStatus,count=key==='todos'?scope.length:counts.get(key)||0;button.querySelector('[data-count]').textContent=String(count);button.setAttribute('aria-pressed',String(activeStatus===key));button.setAttribute('aria-selected',String(activeStatus===key))})}
function render(){const annual=selectedYearRows(),stats=model.stats(annual,meta);$('base-total').textContent=stats.total;$('base-answered').textContent=stats.answered;$('base-unanswered').textContent=stats.unanswered;$('base-interested').textContent=stats.interested;renderTabs();
 $('base-rows').innerHTML=visible().map(x=>{const m=meta(x),status=model.statusOf(x),locked=hasOptout(x);return '<tr class="'+(String(selectedLeadId)===String(x.id)?'base-row-selected':'')+'"><td><strong>'+esc(x.name)+'</strong></td><td>'+esc(phoneOf(x)||'—')+'</td><td>'+esc(x.source||'—')+'</td><td><span class="base-pill">'+esc(model.statusLabels[status]||'Novo')+'</span><small>'+esc(m.response||'Atendimento pendente')+'</small></td><td>'+esc(m.interest||'Não definido')+'</td><td>'+esc(m.observation||'')+'</td><td><div class="base-row-actions"><button type="button" class="base-icon-action" data-edit="'+esc(x.id)+'" aria-label="Editar ações de '+esc(x.name)+'" title="Editar ações">✎</button><button type="button" class="base-icon-action" data-history="'+esc(x.id)+'" aria-label="Ver histórico de '+esc(x.name)+'" title="Ver histórico">◷</button><button type="button" class="base-icon-action" data-more="'+esc(x.id)+'" aria-label="Mais opções para '+esc(x.name)+'" title="Mais opções">⋯</button></div></td></tr>'}).join('')||'<tr><td colspan="7">Nenhum lead encontrado nesta seleção.</td></tr>';renderActionPanel()}
function renderActionPanel(){const panel=$('base-action-panel');if(!panel)return;const x=rows.find(a=>String(a.id)===String(selectedLeadId));if(!x){panel.hidden=true;return}panel.hidden=false;const m=meta(x),locked=hasOptout(x);$('base-action-title').textContent=x.name+' · Atualizar contato';$('base-action-status').innerHTML=model.statuses.map(s=>'<option value="'+s.value+'">'+esc(s.label)+'</option>').join('');$('base-action-status').value=model.statusOf(x);$('base-action-status').disabled=locked;$('base-action-response').querySelectorAll('[data-panel-response]').forEach(b=>{b.classList.toggle('is-active',b.dataset.panelResponse===(m.response||''));b.disabled=locked});$('base-action-interest').querySelectorAll('[data-panel-interest]').forEach(b=>{b.classList.toggle('is-active',b.dataset.panelInterest===(m.interest||''));b.disabled=locked});$('base-action-observation').value=m.observation||'';$('base-action-observation').disabled=locked;$('base-action-save').disabled=locked;$('base-action-history').hidden=panelMode!=='history';$('base-action-editor').hidden=panelMode==='history';$('base-action-more').hidden=panelMode!=='more';$('base-action-history').innerHTML=(m.history||[]).slice().reverse().map(h=>'<div class="base-history-item"><strong>'+esc(h.event||'Atualização')+'</strong><small>'+esc(h.at?new Date(h.at).toLocaleString('pt-BR'):'')+'</small></div>').join('')||'<p>Nenhuma movimentação registrada ainda.</p>';$('base-action-more').innerHTML='<p class="base-action-hint">'+(locked?'Este contato solicitou não receber novas abordagens. A triagem está bloqueada para respeitar essa preferência.':'Use o campo “Etapa de contato” acima para mover este lead entre as abas de triagem. As alterações ficam registradas no histórico.')+'</p>'}
async function fetchAllLeads(){
 const all=[],pageSize=1000;let offset=0;
 while(true){
  const page=await api('nexodent_crm_leads?clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=*&order=created_at.desc&limit='+pageSize+'&offset='+offset);
  if(!Array.isArray(page))throw new Error('Resposta inesperada ao carregar os leads.');
  all.push(...page.map(x=>({...x,phone:phoneOf(x)})));
  if(page.length<pageSize)break;
  offset+=pageSize;
 }
 return all;
}
async function load(){if(!clinicId)return;try{rows=await fetchAllLeads();renderYears();render()}catch(e){$('base-feedback').textContent='Erro ao carregar leads: '+e.message}}
async function patch(id,change,event){const x=rows.find(a=>String(a.id)===String(id));if(!x)return;const data={...meta(x),...change},notes=noteWith(x,data,event);await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body:{notes}});await load();$('base-feedback').textContent='Atualização salva no CRM.'}
async function setTriage(id,status){const x=rows.find(a=>String(a.id)===String(id));if(!x||hasOptout(x))return;if(!model.statusLabels[status])return;const body={triage_status:status};if(status==='nao_deseja_contato'&&!String(x.notes||'').includes(optoutMarker))body.notes=[String(x.notes||''),optoutMarker].filter(Boolean).join('\n');await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body});await load();$('base-feedback').textContent=status==='nao_deseja_contato'?'Preferência de não contato registrada. Novas abordagens ficam bloqueadas.':'Triagem atualizada.'}
box.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;e.preventDefault();try{if(b.dataset.baseStatus){activeStatus=b.dataset.baseStatus;render()}else if(b.dataset.edit){selectedLeadId=b.dataset.edit;panelMode='edit';render()}else if(b.dataset.history){selectedLeadId=b.dataset.history;panelMode='history';render()}else if(b.dataset.more){selectedLeadId=b.dataset.more;panelMode='more';render()}else if(b.dataset.panelResponse){const panel=$('base-action-panel');panel.querySelectorAll('[data-panel-response]').forEach(x=>x.classList.toggle('is-active',x===b));}else if(b.dataset.panelInterest){const panel=$('base-action-panel');panel.querySelectorAll('[data-panel-interest]').forEach(x=>x.classList.toggle('is-active',x===b));}else if(b.id==='base-action-close'){selectedLeadId=null;render()}else if(b.id==='base-action-save'){const x=rows.find(a=>String(a.id)===String(selectedLeadId));if(!x)return;const response=$('base-action-panel').querySelector('[data-panel-response].is-active')?.dataset.panelResponse||'',interest=$('base-action-panel').querySelector('[data-panel-interest].is-active')?.dataset.panelInterest||'',observation=$('base-action-observation').value.trim();await patch(x.id,{response,interest,observation},'Ações do lead atualizadas');}else if(b.dataset.action)await patch(b.dataset.id,{response:b.dataset.action},'Atendimento: '+b.dataset.action);else if(b.dataset.interest)await patch(b.dataset.id,{interest:b.dataset.interest},'Interesse: '+b.dataset.interest);else if(b.dataset.note){const x=rows.find(a=>String(a.id)===b.dataset.note),m=meta(x),v=prompt('Observação do lead:',m.observation||'');if(v!==null)await patch(x.id,{observation:v},'Observação atualizada')}}catch(err){$('base-feedback').textContent='Não foi possível salvar: '+err.message}});
box.addEventListener('change',async e=>{const select=e.target.closest('#base-action-status');if(select){try{await setTriage(selectedLeadId,select.value);return}catch(err){$('base-feedback').textContent='Não foi possível atualizar a triagem: '+err.message;renderActionPanel();return}}});
$('base-search').addEventListener('input',render);['base-filter-response','base-filter-interest','base-filter-year'].forEach(id=>$(id).addEventListener('change',render));
window.addEventListener('nexocrm:leads-loaded',e=>{const nextClinic=e.detail.clinicId;if(clinicId&&clinicId!==nextClinic){activeStatus='todos';selectedLeadId=null;$('base-search').value='';$('base-filter-response').value='';$('base-filter-interest').value='';$('base-filter-year').value='todos'}clinicId=nextClinic;rows=(e.detail.leads||[]).map(x=>({...x,phone:phoneOf(x)}));renderYears();render()});
window.addEventListener('nexocrm:view-changed',v=>{if(v.detail==='base-leads')load()});
$('base-export').onclick=()=>{const data=rows.map(x=>{const m=meta(x);return {Nome:x.name,Telefone:phoneOf(x),Origem:x.source,Etapa:x.stage,Triagem:model.statusLabels[model.statusOf(x)],DataCadastro:x.created_at||'',Valor:x.estimated_value,Atendimento:m.response||'',Interesse:m.interest||'',Observacao:m.observation||'',Historico:(m.history||[]).map(h=>new Date(h.at).toLocaleString('pt-BR')+' - '+h.event).join(' | '),ObservacoesCRM:strip(x.notes)}});const ws=XLSX.utils.json_to_sheet(data),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Base de Leads');XLSX.writeFile(wb,'nexodent-base-de-leads.xlsx')};
$('base-import-file').addEventListener('change',async e=>{
 const file=e.target.files[0];if(!file)return;
 if(!clinicId){$('base-feedback').textContent='Selecione uma clínica primeiro.';return}
 if(busy)return;busy=true;
 try{
  const wb=XLSX.read(await file.arrayBuffer(),{type:'array'});
  rows=await fetchAllLeads();renderYears();render();
  let imported=0,updated=0,recovered=0,ambiguous=0,skipped=0,alreadyOk=0;
  const nameKey=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim().replace(/\s+/g,' ');
  const sourceByName=new Map();
  for(const sn of wb.SheetNames){
   const arr=XLSX.utils.sheet_to_json(wb.Sheets[sn],{defval:''});
   for(const raw of arr){
    const norm={};
    for(const [k,v] of Object.entries(raw)){
     const key=String(k).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').trim().replace(/\s+/g,' ');
     norm[key]=v;
    }
    const name=norm.nome||norm.paciente||norm.lead||norm.name;
    if(!name){skipped++;continue}
    const cleanName=String(name).trim(),importedPhone=phoneFromSheet(norm),digits=phone(importedPhone);
    if(!digits||digits.length<8||digits.length>13){skipped++;continue}
    const key=nameKey(cleanName),entry=sourceByName.get(key)||{name:cleanName,phones:new Map(),sources:new Set(),stages:new Set(),values:[]};
    entry.phones.set(digits,importedPhone);entry.sources.add(String(norm.origem||norm.source||sn||'Importação'));
    entry.stages.add(String(norm.funil||norm.etapa||norm.stage||'Novo lead'));
    entry.values.push(Number(String(norm.orcamento||norm.valor||norm.estimated_value||0).replace(',','.'))||0);
    sourceByName.set(key,entry);
   }
  }
  const byName=new Map(),byPhone=new Map();
  for(const row of rows){
   const key=nameKey(row.name),list=byName.get(key)||[];list.push(row);byName.set(key,list);
   const digits=phone(phoneOf(row));if(digits){const p=byPhone.get(digits)||[];p.push(row);byPhone.set(digits,p)}
  }
  const tokenOverlap=(a,b)=>{
   const aa=new Set(a.split(' ').filter(t=>t.length>=3)),bb=new Set(b.split(' ').filter(t=>t.length>=3));
   if(!aa.size||!bb.size)return false;
   const common=[...aa].filter(t=>bb.has(t));
   return common.length>0&&(common.length===aa.size||common.length===bb.size);
  };
  for(const [key,entry] of sourceByName){
   if(entry.phones.size!==1){ambiguous++;continue}
   const [digits,rawPhone]=[...entry.phones.entries()][0];
   const exact=byName.get(key)||[];
   const phoneMatches=byPhone.get(digits)||[];
   if(exact.length===1){
    const existing=exact[0],current=phoneOf(existing);
    if(current){
     if(phone(current)===digits){alreadyOk++;continue}
     // A different number is already stored: never overwrite it automatically.
     ambiguous++;continue;
    }
    await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(existing.id)+'&clinic_id=eq.'+encodeURIComponent(clinicId),{method:'PATCH',body:{phone:rawPhone}});
    existing.phone=rawPhone;byPhone.set(digits,[existing]);recovered++;continue;
   }
   if(exact.length>1){ambiguous++;continue}
   if(phoneMatches.length===1){updated++;continue}
   if(phoneMatches.length>1){ambiguous++;continue}
   // If a similar, partial name already exists, do not create a duplicate automatically.
   const similar=[...byName.keys()].filter(other=>tokenOverlap(key,other));
   if(similar.length){ambiguous++;continue}
   const payload={
    name:entry.name,phone:rawPhone,source:[...entry.sources][0]||'Importação',
    stage:[...entry.stages][0]||'Novo lead',
    estimated_value:Math.max(0,...entry.values)
   };
   const created=await api('nexodent_crm_leads',{method:'POST',headers:{Prefer:'return=representation'},body:{...payload,clinic_id:clinicId,created_at:new Date().toISOString(),triage_status:model.inferStatus({stage:payload.stage}),notes:'Importado da planilha: '+file.name}});
   imported++;
   const row=Array.isArray(created)&&created[0]?{...created[0],phone:rawPhone}:{...payload,phone:rawPhone};
   const list=byName.get(key)||[];list.push(row);byName.set(key,list);byPhone.set(digits,[row]);
  }
  await load();
  $('base-feedback').textContent='Conferência concluída: '+recovered+' telefones recuperados, '+alreadyOk+' já corretos, '+imported+' novos cadastros, '+updated+' telefones já vinculados, '+ambiguous+' casos que exigem conferência manual e '+skipped+' linhas sem dados suficientes. Nenhum telefone existente foi sobrescrito.';
 }catch(err){$('base-feedback').textContent='Falha na importação: '+err.message}
 finally{busy=false;e.target.value=''}
});
})();
