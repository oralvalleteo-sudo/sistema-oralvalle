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
function render(){
 const persistentPanel=$('base-action-panel');
 if(persistentPanel&&actionPanelAnchor&&actionPanelAnchor.parentNode){
  actionPanelAnchor.parentNode.insertBefore(persistentPanel,actionPanelAnchor.nextSibling);
 }
const annual=selectedYearRows(),stats=model.stats(annual,meta);$('base-total').textContent=stats.total;$('base-answered').textContent=stats.answered;$('base-unanswered').textContent=stats.unanswered;$('base-interested').textContent=stats.interested;renderTabs();
 $('base-rows').innerHTML=visible().map(x=>{const m=meta(x),status=model.statusOf(x),locked=hasOptout(x);return '<tr data-lead-row="'+esc(x.id)+'" class="'+(String(selectedLeadId)===String(x.id)?'base-row-selected':'')+'"><td><strong>'+esc(x.name)+'</strong></td><td>'+esc(phoneOf(x)||'—')+'</td><td>'+esc(x.source||'—')+'</td><td><span class="base-pill">'+esc(model.statusLabels[status]||'Novo')+'</span><small>'+esc(m.response||'Atendimento pendente')+'</small></td><td>'+esc(m.interest||'Não definido')+'</td><td>'+esc(m.observation||'')+'</td><td><div class="base-row-actions"><button type="button" class="base-icon-action" data-edit="'+esc(x.id)+'" aria-label="Editar ações de '+esc(x.name)+'" title="Editar ações">✎</button><button type="button" class="base-icon-action" data-history="'+esc(x.id)+'" aria-label="Ver histórico de '+esc(x.name)+'" title="Ver histórico">◷</button><button type="button" class="base-icon-action" data-more="'+esc(x.id)+'" aria-label="Mais opções para '+esc(x.name)+'" title="Mais opções">⋯</button></div></td></tr>'}).join('')||'<tr><td colspan="7">Nenhum lead encontrado nesta seleção.</td></tr>';renderActionPanel()}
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
 $('base-action-observation').disabled=locked;
 $('base-action-save').disabled=locked;
 $('base-action-history').hidden=panelMode!=='history';
 $('base-action-editor').hidden=panelMode!=='edit';
 $('base-action-more').hidden=panelMode!=='more';
 $('base-action-history').innerHTML=(m.history||[]).slice().reverse().map(h=>'<div class="base-history-item"><strong>'+esc(h.event||'Atualização')+'</strong><small>'+esc(h.at?new Date(h.at).toLocaleString('pt-BR'):'')+'</small></div>').join('')||'<p>Nenhuma movimentação registrada ainda.</p>';
 $('base-action-more').innerHTML='<div class="base-more-section"><strong>Etapa de contato</strong><label for="base-action-more-status">Mover este lead para outra aba de triagem</label><select id="base-action-more-status" '+(locked?'disabled':'')+'>'+model.statuses.map(s=>'<option value="'+esc(s.value)+'" '+(model.statusOf(x)===s.value?'selected':'')+'>'+esc(s.label)+'</option>').join('')+'</select><p>'+(locked?'Este contato solicitou não receber novas abordagens. A triagem está bloqueada para respeitar essa preferência.':'Ao selecionar uma etapa, o lead será movido para a aba correspondente e a alteração ficará registrada no CRM.')+'</p></div>';
}

async function fetchAllLeads(){
 const all=[],pageSize=1000;let offset=0;
 while(true){
  const page=await api('nexodent_crm_leads?clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,clinic_id,name,phone,source,stage,triage_status,created_at,notes,estimated_value&order=created_at.desc&limit='+pageSize+'&offset='+offset);
  if(!Array.isArray(page))throw new Error('Resposta inesperada ao carregar os leads.');
  all.push(...page.map(x=>({...x,phone:phoneOf(x)})));
  if(page.length<pageSize)break;
  offset+=pageSize;
 }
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
 const data={...meta(x),...change},notes=noteWith(x,data,event);
 const result=await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,clinic_id,notes,triage_status',{method:'PATCH',headers:{Prefer:'return=representation'},timeoutMs:20000,body:{notes}});
 if(!Array.isArray(result)||result.length!==1)throw new Error('O banco não confirmou a gravação deste lead. Nenhuma alteração local foi marcada como salva. Verifique a permissão de atualização (RLS) e o vínculo da clínica.');
 if(String(result[0].id)!==String(id)||String(result[0].clinic_id)!==String(clinicId)||String(result[0].notes||'')!==notes)throw new Error('O Supabase retornou um registro diferente do esperado. Atualize a tela e confira o cadastro.');
 Object.assign(x,result[0]);rowsLoadedAt=Date.now();render();$('base-feedback').textContent='Alterações confirmadas e salvas no banco.';
}
async function setTriage(id,status){
 const x=rows.find(a=>String(a.id)===String(id));if(!x||hasOptout(x))return;
 if(!model.statusLabels[status])return;
 const body={triage_status:status};
 if(status==='nao_deseja_contato'&&!String(x.notes||'').includes(optoutMarker))body.notes=[String(x.notes||''),optoutMarker].filter(Boolean).join('\n');
 const result=await api('nexodent_crm_leads?id=eq.'+encodeURIComponent(id)+'&clinic_id=eq.'+encodeURIComponent(clinicId)+'&select=id,clinic_id,notes,triage_status',{method:'PATCH',headers:{Prefer:'return=representation'},timeoutMs:20000,body});
 if(!Array.isArray(result)||result.length!==1)throw new Error('O banco não confirmou a alteração da etapa. Verifique a permissão de atualização (RLS) e o vínculo da clínica.');
 Object.assign(x,result[0]);rowsLoadedAt=Date.now();render();
 $('base-feedback').textContent=status==='nao_deseja_contato'?'Preferência de não contato registrada. Novas abordagens ficam bloqueadas.':'Triagem atualizada e confirmada no banco.';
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
   const saveButton=$('base-action-save'),originalLabel=saveButton.textContent;
   saveButton.disabled=true;saveButton.textContent='Salvando…';
   try{await patch(x.id,{response,interest,observation},'Ações do lead atualizadas')}
   finally{saveButton.disabled=false;saveButton.textContent=originalLabel}
  }else if(b.dataset.action)await patch(b.dataset.id,{response:b.dataset.action},'Atendimento: '+b.dataset.action);
  else if(b.dataset.interest)await patch(b.dataset.id,{interest:b.dataset.interest},'Interesse: '+b.dataset.interest);
  else if(b.dataset.note){const x=rows.find(a=>String(a.id)===b.dataset.note),m=meta(x),v=prompt('Observação do lead:',m.observation||'');if(v!==null)await patch(x.id,{observation:v},'Observação atualizada')}
  else if(b.id==='base-undo-import'){showUndoImportPreview()}
  else if(b.id==='base-undo-close'){$('base-undo-panel').hidden=true}
  else if(b.id==='base-undo-confirm'){await undoOriginalImport()}
 }catch(err){$('base-feedback').textContent='Não foi possível executar a ação: '+err.message}
},true);
box.addEventListener('change',async e=>{const select=e.target.closest('#base-action-status,#base-action-more-status');if(select){try{await setTriage(selectedLeadId,select.value);return}catch(err){$('base-feedback').textContent='Não foi possível atualizar a triagem: '+err.message;renderActionPanel();return}}});
$('base-search').addEventListener('input',render);['base-filter-response','base-filter-interest','base-filter-year'].forEach(id=>$(id).addEventListener('change',render));
window.addEventListener('nexocrm:leads-loaded',e=>{const nextClinic=e.detail.clinicId;if(clinicId&&clinicId!==nextClinic){activeStatus='todos';selectedLeadId=null;rowsLoadedAt=0;$('base-search').value='';$('base-filter-response').value='';$('base-filter-interest').value='';$('base-filter-year').value='todos'}clinicId=nextClinic;rows=(e.detail.leads||[]).map(x=>({...x,phone:phoneOf(x)}));rowsLoadedAt=Date.now();renderYears();render()});
window.addEventListener('nexocrm:view-changed',v=>{if(v.detail==='base-leads')load()});
$('base-export').onclick=()=>{const data=rows.map(x=>{const m=meta(x);return {Nome:x.name,Telefone:phoneOf(x),Origem:x.source,Etapa:x.stage,Triagem:model.statusLabels[model.statusOf(x)],DataCadastro:x.created_at||'',Valor:x.estimated_value,Atendimento:m.response||'',Interesse:m.interest||'',Observacao:m.observation||'',Historico:(m.history||[]).map(h=>new Date(h.at).toLocaleString('pt-BR')+' - '+h.event).join(' | '),ObservacoesCRM:strip(x.notes)}});const ws=XLSX.utils.json_to_sheet(data),wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Base de Leads');XLSX.writeFile(wb,'nexodent-base-de-leads.xlsx')};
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
