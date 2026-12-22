/* NexoDent — coleta presencial e arquivamento. Assinatura em imagem, NÃO ICP-Brasil. */
(function(){
 'use strict';
 const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const types=['Termo de consentimento','Relatório','Receita','Atestado','Contrato de tratamento','Orçamento','Declaração','Outro documento'];
 let signatures={dentista:null,paciente:null}, signedAt={},form={},revision=0,saving=false,saved=null,attemptId=null,sessionOwner=null;
 let registryClinic=null,registryRows=[],registryVersion=0,registryError='';
 let registryNode=null,registryPage=0,linked=null;
 const activeClinic=()=>window.OralCloud?.clinicId||null;
 const access=write=>typeof pmLvl!=='function'||pmLvl('sigdoc')>=(write?2:1);
 const registryAvailable=()=>!!(access(false)&&window.OralCloud?.enabled&&activeClinic());
 function clear(){linked=null;signatures={dentista:null,paciente:null};signedAt={};revision++;saved=null;attemptId=null;}
 function resetInk(){clear();for(const role of ['dentista','paciente']){const canvas=document.getElementById('ns-'+role);if(canvas)canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);const label=document.getElementById('ns-status-'+role);if(label)label.textContent='Assine após revisar o documento';}const consent=document.getElementById('ns-consent');if(consent)consent.checked=false;}
 const owner=()=>activeClinic()+':'+(window.OralCloud?.session?.user?.id||'');

 window.nexoSignHtml=function(){
  if(!access(false))return '<section class="card">Sem permissão para consultar documentos.</section>';
  if(sessionOwner!==owner()){registryVersion++;registryRows=[];clear();form={};sessionOwner=owner();}
  let a1=true;
  try{certificateURL('certificado-inspecionar')}catch{a1=false}
  const unavailable='<p role="status">Serviço A1 indisponível. A administração precisa configurar o assinador HTTPS para testes. Não informe a senha.</p>';
  const patients=(db.p||[]).filter(p=>!p.arq),dentists=(db.dt||[]).filter(d=>d.ativo!==false);
  return `<div class="ov-page-head"><div><h1>Documentos e Assinaturas</h1><p class="sub">Assinatura presencial e documentos arquivados no prontuário.</p></div></div>

  <style>
  .ns-compact .ns-panel{border:1px solid var(--border,#d9dfe6);border-radius:12px;margin:12px 0;overflow:hidden;background:var(--card,#fff)}
  .ns-compact .ns-panel>summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 17px;min-height:62px;color:var(--text,inherit)}
  .ns-compact .ns-panel>summary::-webkit-details-marker{display:none}
  .ns-compact .ns-panel-label{display:flex;flex-direction:column;gap:4px;min-width:0}
  .ns-compact .ns-panel-label strong{font-size:14px}
  .ns-compact .ns-panel-label small{font-size:12px;opacity:.7;font-weight:400}
  .ns-compact .ns-panel-arrow{font-size:21px;color:#e97813;transition:transform .15s}
  .ns-compact .ns-panel[open]>.ns-panel-arrow,.ns-compact .ns-panel[open]>summary .ns-panel-arrow{transform:rotate(180deg)}
  .ns-compact .ns-panel[open]>summary{border-bottom:1px solid var(--border,#d9dfe6)}
  .ns-compact .ns-panel>section{margin:12px!important}
  .ns-compact .ns-panel>.row,.ns-compact .ns-panel>label,.ns-compact .ns-panel>input,.ns-compact .ns-panel>textarea,.ns-compact .ns-panel>select,.ns-compact .ns-panel>p,.ns-compact .ns-panel>div:not(.row){margin-left:14px;margin-right:14px}
  .ns-compact .ns-panel>input,.ns-compact .ns-panel>textarea,.ns-compact .ns-panel>select{max-width:calc(100% - 28px)}
  .ns-compact .ns-panel>details{margin:12px}
  </style>
  <section class="card ns-compact" style="border-top:1px solid #d9dfe6;max-width:980px">
   <p class="note" style="padding:12px;background:#ffffff;color:#222;border:1px solid #d9dfe6;border-radius:8px"><strong>Atenção:</strong> a assinatura presencial é eletrônica simples, registrada como imagem no PDF e arquivada no prontuário. Ela não comprova identidade por conta própria e <strong>não realiza assinatura digital ICP-Brasil</strong>. Não use como substituto de assinaturas exigidas por lei em receitas, atestados ou documentos clínicos. Imprima e colha assinatura física quando necessário.</p>
   <details class="ns-panel"><summary><span class="ns-panel-label"><strong>Certificado digital A1</strong><small>Verificar titular e validade do certificado</small></span><span class="ns-panel-arrow" aria-hidden="true">⌄</span></summary>
   <section style="padding:16px;border:1px solid #d9dfe6;border-radius:12px;margin:16px 0;background:#ffffff;color:#222" aria-label="Inspeção de certificado A1">
    <h3 style="margin-top:0">Verificar certificado digital A1</h3>${a1?`
    <p class="note">Selecione um arquivo .pfx ou .p12 e informe a senha para verificar titular e validade. Esta operação NÃO assina documentos e NÃO confirma a cadeia ICP-Brasil.</p>
    <div class="row" style="flex-wrap:wrap"><div><label for="ns-a1-file">Certificado A1</label><input id="ns-a1-file" type="file" accept=".pfx,.p12,application/x-pkcs12"></div><div><label for="ns-a1-password">Senha do certificado</label><input id="ns-a1-password" type="password" autocomplete="off" placeholder="Senha do A1"></div></div>
    <button type="button" id="ns-a1-check" style="background:#f97316">Verificar certificado</button>
    <p class="note" id="ns-a1-result" role="status" aria-live="polite">Nenhum certificado verificado. O arquivo e a senha serão enviados somente ao serviço HTTPS da Vercel para inspeção transitória, sem armazenamento intencional.</p>
   `:unavailable}</section>
   </details>
   <details class="ns-panel"><summary><span class="ns-panel-label"><strong>Assinatura digital</strong></span><span class="ns-panel-arrow" aria-hidden="true">⌄</span></summary>
   <section style="padding:16px;border:1px solid #d9dfe6;border-radius:12px;margin:16px 0;background:#ffffff;color:#222" aria-label="Assinatura PDF A1 em teste">
    <h3 style="margin-top:0">Assinar PDF com A1</h3>${a1?`
    <p class="note"><strong>Não use para documentos clínicos reais nesta etapa.</strong> O serviço ainda não comprova que o certificado pertence ao profissional autenticado, não valida toda a cadeia ICP-Brasil e não salva o arquivo no prontuário. Use apenas PDF de teste, sem dados de pacientes.</p>
    <label for="ns-pdf-file">PDF de teste (até 2 MB)</label><input type="file" id="ns-pdf-file" accept="application/pdf,.pdf">
    <label style="display:block;margin-top:10px"><input type="checkbox" id="ns-a1-ack"> Confirmo que sou titular do certificado, autorizo esta assinatura e estou utilizando somente um PDF de teste sem dados de pacientes.</label>
    <button type="button" id="ns-a1-sign" style="background:#f97316;margin-top:10px">Assinar PDF de teste</button>
    <p class="note" id="ns-a1-sign-result" role="status" aria-live="polite">Selecione o certificado A1 e informe a senha acima; escolha também um PDF de teste.</p>
   `:unavailable}</section>
   </details>
   <details class="ns-panel"><summary><span class="ns-panel-label"><strong>Documentos do prontuário</strong><small>Pendências, cadastro e histórico por paciente</small></span><span class="ns-panel-arrow" aria-hidden="true">⌄</span></summary>
   <section style="padding:16px;border:1px solid #d9dfe6;border-radius:12px;margin:16px 0;background:#ffffff;color:#222" aria-label="Registro de documentos por paciente">
    <h3 style="margin-top:0">Documentos do prontuário — controle de pendências</h3>
    <p class="note">Cadastre a pendência de assinatura por paciente. Este registro <strong>não é um PDF assinado</strong> e não comprova assinatura ICP-Brasil. A assinatura digital permanece em testes.</p>
    <div class="row" style="flex-wrap:wrap"><div><label>Paciente</label><select id="ns-reg-patient"><option value="">Selecione</option>${patients.map(p=>`<option value="${e(p.id)}">${e(p.nome)}</option>`).join('')}</select></div><div><label>Tipo</label><select id="ns-reg-type"><option>Receita</option><option>Atestado</option><option>Relatório</option><option>Termo de consentimento</option><option>Outro</option></select></div></div>
    <label>Título</label><input id="ns-reg-title" maxlength="160" placeholder="Ex.: Receita pós-operatória">
    <label>Conteúdo do documento (rascunho, sem assinatura)</label><textarea id="ns-reg-body" maxlength="12000" rows="7" placeholder="Digite o texto da receita, atestado ou relatório. Este é apenas um rascunho, ainda não assinado."></textarea>
    <label>Observações internas (sem dados sensíveis)</label><textarea id="ns-reg-note" maxlength="500" rows="2" placeholder="Informações administrativas sobre a pendência"></textarea>
    <button type="button" id="ns-reg-save" style="background:#f97316">Registrar pendência</button>
    <button type="button" class="ghost" id="ns-reg-refresh">Atualizar histórico</button>
    <p class="note">Após salvar, clique em <b>Gerar PDF (rascunho)</b> no histórico e use Imprimir → Salvar como PDF. O arquivo não será assinado digitalmente.</p>
    <p class="note">Filtre por paciente acima ou pesquise pelo título e tipo abaixo.</p>
    <input id="ns-reg-search" type="search" placeholder="Pesquisar documentos cadastrados" autocomplete="off">
    <p id="ns-reg-status" class="note" role="status">${registryAvailable()?'Carregando histórico...':'Disponível somente com clínica conectada ao Supabase.'}</p>
    <div id="ns-reg-list"></div>
   </section>
   </details>
   <details class="ns-panel"><summary><span class="ns-panel-label"><strong>Assinatura manuscrita</strong><small>Paciente, dentista, documento e coleta de assinaturas</small></span><span class="ns-panel-arrow" aria-hidden="true">⌄</span></summary>
   <div class="row"><div><label>Paciente</label><select id="ns-patient"><option value="">Selecione</option>${patients.map(p=>`<option value="${e(p.id)}">${e(p.nome)}</option>`).join('')}</select></div><div><label>Dentista</label><select id="ns-dentist"><option value="">Selecione</option>${dentists.map(d=>`<option value="${e(d.id)}">${e(d.nome)}${d.cro?' — '+e(d.cro):''}</option>`).join('')}</select></div></div>
   <label>Tipo de documento</label><select id="ns-type">${types.map(t=>`<option>${e(t)}</option>`).join('')}</select>
   <label>Título</label><input id="ns-title" maxlength="160" placeholder="Ex.: Consentimento para procedimento">
   <label>Texto do documento</label><textarea id="ns-body" maxlength="12000" rows="9" placeholder="Digite ou cole o conteúdo do documento. Revise com o profissional responsável antes da assinatura."></textarea>
   ${['dentista','paciente'].map(role=>`<div style="margin-top:20px"><h3>Assinatura do ${role}</h3><p class="note">Assine usando mouse, dedo ou caneta digital. O PDF será arquivado no prontuário após a confirmação de salvamento.</p><canvas id="ns-${role}" width="700" height="160" aria-label="Área para assinatura do ${role}" style="display:block;width:100%;max-width:700px;height:160px;background:#fff;border:2px solid #f97316;border-radius:10px;touch-action:none"></canvas><div class="row" style="margin-top:8px"><button type="button" class="ghost sm" data-ns-clear="${role}">Limpar assinatura</button><span id="ns-status-${role}" class="note">Ainda não assinou</span></div></div>`).join('')}
   <label style="display:block;margin-top:18px"><input type="checkbox" id="ns-consent"> Confirmo que as pessoas identificadas revisaram o conteúdo e concordaram em registrar suas assinaturas nesta tela.</label>
   <div class="row" style="margin-top:18px;flex-wrap:wrap"><button type="button" id="ns-print" style="background:#f97316">Salvar PDF assinado no prontuário</button><button type="button" class="ghost" id="ns-reset">Limpar formulário</button></div>
   <p class="note">O paciente assina presencialmente, sem conta ou certificado. Após salvar, o PDF fica em Radiografias e documentos do paciente. Assinatura eletrônica simples; não é ICP-Brasil.</p>
   </details>
  </section>`;
 };
 function setup(canvas){if(!canvas||canvas.dataset.ready)return;canvas.dataset.ready='1';const ctx=canvas.getContext('2d'),role=canvas.id.slice(3);ctx.strokeStyle='#222';ctx.lineWidth=2.2;ctx.lineCap='round';ctx.lineJoin='round';let drawing=false,changed=false;
  const pos=ev=>{const r=canvas.getBoundingClientRect();return {x:(ev.clientX-r.left)*canvas.width/r.width,y:(ev.clientY-r.top)*canvas.height/r.height}};
  canvas.addEventListener('pointerdown',ev=>{drawing=true;canvas.setPointerCapture(ev.pointerId);const p=pos(ev);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+.01,p.y+.01);ctx.stroke();changed=false});
  canvas.addEventListener('pointermove',ev=>{if(!drawing)return;const p=pos(ev);ctx.lineTo(p.x,p.y);ctx.stroke();changed=true});
  const finish=()=>{if(!drawing)return;drawing=false;if(changed){revision++;saved=null;attemptId=null;signatures[role]=canvas.toDataURL('image/png');signedAt[role]=new Date().toISOString();const el=document.getElementById('ns-status-'+role);if(el)el.textContent='Assinatura capturada nesta sessão';}};
  canvas.addEventListener('pointerup',finish);canvas.addEventListener('pointercancel',finish);
 }
 function restoreForm(){for(const id of ['ns-patient','ns-dentist','ns-title','ns-body','ns-type']){const el=document.getElementById(id);if(el&&form[id]!==undefined)el.value=form[id];}for(const role of ['dentista','paciente']){const canvas=document.getElementById('ns-'+role);if(canvas&&!canvas.dataset.ready){setup(canvas);if(signatures[role]){const image=new Image();image.onload=()=>{if(canvas.isConnected)canvas.getContext('2d').drawImage(image,0,0)};image.src=signatures[role];const status=document.getElementById('ns-status-'+role);if(status)status.textContent='Assinatura capturada nesta sessão';}}}}
 const obs=new MutationObserver(restoreForm);
 document.addEventListener('DOMContentLoaded',()=>obs.observe(document.body,{childList:true,subtree:true}));
 function certificateURL(path){
  const configured=window.OralCloud?.config?.certificateApiUrl||'';
  if(!configured&&!['localhost','127.0.0.1'].includes(location.hostname))throw Error('O serviço A1 ainda não foi conectado. Configure o endereço HTTPS do assinador antes de enviar o certificado.');
  const url=new URL(configured||location.origin);if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))throw Error('O serviço de certificado precisa usar HTTPS.');
  return new URL('/api/'+path,url).href;
 }
 async function certificateRequest(path,body){
  const url=certificateURL(path),cloud=window.OralCloud;if(!cloud?.clinicId)throw Error('Selecione uma clínica conectada.');
  // Atualiza a sessão pelo mesmo mecanismo do sistema antes de enviar certificado e senha.
  await cloud.request('/rest/v1/rpc/clinic_list',{method:'POST',body:{}});
  return fetch(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+cloud.session.access_token},cache:'no-store',body:JSON.stringify({...body,clinicId:cloud.clinicId}),signal:AbortSignal.timeout(45000)});
 }
 async function checkA1(){
  const file=document.getElementById('ns-a1-file')?.files?.[0],pwd=document.getElementById('ns-a1-password'),out=document.getElementById('ns-a1-result'),btn=document.getElementById('ns-a1-check');
  if(!pwd)return;
  const password=pwd.value;pwd.value='';
  if(!out||!btn)return;
  if(!file||!(/\.(pfx|p12)$/i.test(file.name))||file.size>1024*1024||!file.size){out.textContent='Selecione um arquivo .pfx ou .p12 de até 1 MB.';return}
  if(!password){out.textContent='Informe a senha do certificado.';return}
  const token=window.OralCloud?.session?.access_token;
  if(!token){out.textContent='Entre novamente no NexoDent para verificar o certificado.';return}
  btn.disabled=true;out.textContent='Verificando certificado...';
  try{
   const bytes=new Uint8Array(await file.arrayBuffer());
   let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
   const response=await certificateRequest('certificado-inspecionar',{pfxBase64:btoa(binary),password});
   const data=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(data.error||'Não foi possível verificar o certificado (HTTP '+response.status+').');
   out.textContent='Titular: '+(data.titular||'Não identificado')+' | Validade: '+(data.fim?new Date(data.fim).toLocaleDateString('pt-BR'):'não informada')+' | '+(data.vigente?'Dentro do prazo de validade':'Fora do prazo de validade')+'. Inspeção apenas; documento NÃO assinado.';
  }catch(err){out.textContent='Erro: '+(err?.message||'Falha na verificação');}
  finally{btn.disabled=false;}
 }
 async function signPdfTest(){
  const cert=document.getElementById('ns-a1-file')?.files?.[0],pdf=document.getElementById('ns-pdf-file')?.files?.[0];
  const pwd=document.getElementById('ns-a1-password'),out=document.getElementById('ns-a1-sign-result'),btn=document.getElementById('ns-a1-sign');
  if(!pwd)return;
  const password=pwd.value;pwd.value='';
  if(!out||!btn)return;
  if(!cert||!(/\.(pfx|p12)$/i.test(cert.name))||!cert.size||cert.size>1024*1024){out.textContent='Selecione um certificado A1 .pfx/.p12 de até 1 MB.';return}
  if(!pdf||!(/\.pdf$/i.test(pdf.name))||!pdf.size||pdf.size>2*1024*1024){out.textContent='Selecione um PDF de teste de até 2 MB.';return}
  if(!password){out.textContent='Informe a senha do certificado.';return}
  if(!document.getElementById('ns-a1-ack')?.checked){out.textContent='Confirme a autorização e o uso exclusivo de documento de teste.';return}
  const token=window.OralCloud?.session?.access_token;
  if(!token){out.textContent='Sua sessão expirou. Entre novamente no NexoDent.';return}
  const b64=async file=>{const bytes=new Uint8Array(await file.arrayBuffer());let str='';for(let i=0;i<bytes.length;i+=8192)str+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(str)};
  btn.disabled=true;out.textContent='Assinando PDF de teste...';
  try{
   const response=await certificateRequest('certificado-assinar-pdf',{pdfBase64:await b64(pdf),pfxBase64:await b64(cert),password,acknowledge:true});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'Erro HTTP '+response.status)}
   if(!String(response.headers.get('content-type')||'').includes('application/pdf'))throw new Error('Resposta inesperada do servidor');
   const blob=await response.blob();if(blob.size<100)throw new Error('PDF assinado inválido');
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nexodent-teste-assinado.pdf';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
   out.textContent='PDF de teste recebido. Verifique a assinatura em um validador independente antes de considerar o recurso apto para uso clínico.';
  }catch(err){out.textContent='Erro: '+(err?.message||'Falha ao assinar PDF de teste')}
  finally{pwd.value='';btn.disabled=false}
 }
 function statusOf(row){
  const key=String(row.status||'').trim().toUpperCase();
  const labels={SIGNED:'Assinado',ASSINADO:'Assinado',COMPLETED:'Concluído',CANCELLED:'Cancelado',CANCELED:'Cancelado',CANCELADO:'Cancelado',EXPIRED:'Expirado',REJECTED:'Recusado',DRAFT:'Rascunho'};
  if(['PENDING','PENDENTE','PENDING_SIGNATURE','AWAITING_SIGNATURE','PENDENTE_ASSINATURA','UNSIGNED'].includes(key))return 'Pendente de assinatura';
  return labels[key]||row.status||'Situação não informada';
 }
 async function registryLoad(){
  const id=activeClinic(),session=owner(),version=++registryVersion;
  registryClinic=id;registryError='';registryRows=[];
  if(!registryAvailable()){registryRender();return;}
  const status=document.getElementById('ns-reg-status');
  document.getElementById('ns-reg-list')?.replaceChildren();
  if(status)status.textContent='Carregando histórico...';
  const current=()=>version===registryVersion&&owner()===session&&registryAvailable();
  try{
   const rows=[],seen=new Set();
   for(;;){
    const batch=await OralCloud.request('/rest/v1/nexodent_patient_document_register?select=id,patient_id,document_type,title,note,status,created_at&clinic_id=eq.'+encodeURIComponent(id)+'&order=created_at.desc,id.desc&limit=200&offset='+rows.length);
    if(!current())return;
    if(!Array.isArray(batch))throw Error('Histórico inválido.');
    for(const row of batch){
     if(seen.has(row.id))throw Error('Histórico alterado durante a consulta. Atualize novamente.');
     seen.add(row.id);rows.push(row);
    }
    if(batch.length<200)break;
   }
   registryRows=rows;
  }catch(err){if(current())registryError=err.message||'Falha ao consultar registros';}
  if(current())registryRender();
 }
 async function openRegistry(id,action){
  if(!registryAvailable()||registryClinic!==activeClinic())return;
  const version=registryVersion,session=owner();
  try{
   const [row]=await OralCloud.request('/rest/v1/nexodent_patient_document_register?select=id,patient_id,document_type,title,note,body,status,created_at&clinic_id=eq.'+encodeURIComponent(activeClinic())+'&id=eq.'+encodeURIComponent(id));
   if(version!==registryVersion||session!==owner()||!registryAvailable())return;
   const index=registryRows.findIndex(r=>String(r.id)===id);
   if(!row||index<0||String(row.id)!==id)throw Error('Registro indisponível. Atualize o histórico.');
   registryRows[index]=row;registryRender();action(id);
  }catch(err){alert(err.message);}
 }
 function registryRender(){
  const el=document.getElementById('ns-reg-list'),status=document.getElementById('ns-reg-status');if(!el||!status)return;
  if(!registryAvailable()){status.textContent='Selecione uma clínica conectada ao Supabase.';el.replaceChildren();return;}

  const chosen=document.getElementById('ns-reg-patient')?.value||'';
  const query=(document.getElementById('ns-reg-search')?.value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const rows=registryRows.filter(x=>{const p=(db.p||[]).find(y=>String(y.id)===String(x.patient_id));const text=[p?.nome,x.title,x.document_type].join(' ').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();return (!chosen||String(x.patient_id)===chosen)&&(!query||text.includes(query));});
  el.replaceChildren();
  const pages=Math.max(1,Math.ceil(rows.length/25));
  registryPage=Math.min(registryPage,pages-1);
  status.textContent=registryError?'Erro: '+registryError:rows.length+' registro(s) · '+rows.filter(x=>statusOf(x)==='Pendente de assinatura').length+' pendente(s) · Página '+(registryPage+1)+' de '+pages;
  for(const row of rows.slice(registryPage*25,registryPage*25+25)){const p=(db.p||[]).find(x=>String(x.id)===String(row.patient_id));const div=document.createElement('div');div.style.cssText='border-top:1px solid #eee;padding:10px 0';
   const title=document.createElement('strong');title.textContent=(p?.nome||'Paciente não carregado')+' — '+row.document_type+' — '+row.title;
   const sub=document.createElement('div');sub.className='note';sub.textContent=statusOf(row)+' · '+new Date(row.created_at).toLocaleString('pt-BR')+(row.note?' · '+row.note:'');const action=document.createElement('button');action.type='button';action.className='ghost sm';action.textContent='Abrir ficha';action.dataset.nsRegView=row.id;action.style.marginTop='6px';const pdf=document.createElement('button');pdf.type='button';pdf.className='ghost sm';pdf.textContent='Gerar PDF (rascunho)';pdf.dataset.nsRegPdf=row.id;pdf.style.margin='6px 0 0 8px';div.append(title,sub,action);
   if(statusOf(row)==='Pendente de assinatura'||statusOf(row)==='Rascunho')div.append(pdf);
   if(access(true)&&statusOf(row)==='Pendente de assinatura'&&p&&!p.arq){
    const sign=document.createElement('button');sign.type='button';sign.textContent='Coletar assinaturas';sign.dataset.nsCollect=row.id;div.append(sign);
   }
   el.appendChild(div);
  }
  if(pages>1)for(const [name,step] of [['Anterior',-1],['Próxima',1]]){
   const btn=document.createElement('button');btn.type='button';btn.textContent=name;btn.disabled=registryPage+step<0||registryPage+step>=pages;
   btn.onclick=()=>{registryPage+=step;registryRender();};el.append(btn);
  }
 }
 async function registrySave(){
  if(!access(true)){alert('Sem permissão para alterar documentos.');return;}
  const btn=document.getElementById('ns-reg-save'),out=document.getElementById('ns-reg-status');if(!btn||!out)return;
  const id=activeClinic(),patient=document.getElementById('ns-reg-patient')?.value,title=document.getElementById('ns-reg-title')?.value.trim(),note=document.getElementById('ns-reg-note')?.value.trim(),kind=document.getElementById('ns-reg-type')?.value;
  if(!registryAvailable()){out.textContent='Clínica não conectada.';return;}
  if(!(db.p||[]).some(x=>String(x.id)===patient)||!title){out.textContent='Selecione o paciente e informe o título.';return;}
  btn.disabled=true;out.textContent='Salvando pendência...';
  try{await OralCloud.request('/rest/v1/nexodent_patient_document_register',{method:'POST',body:{clinic_id:id,patient_id:patient,document_type:kind,title,note:note||null,body:document.getElementById('ns-reg-body')?.value.trim()||null}});
   document.getElementById('ns-reg-title').value='';document.getElementById('ns-reg-note').value='';document.getElementById('ns-reg-body').value='';registryPage=0;await registryLoad();
  }catch(err){out.textContent='Erro ao salvar: '+(err.message||'Falha de conexão');}finally{btn.disabled=false;}
 }
 function printRegistryPdf(id){
  if(!registryAvailable()||registryClinic!==activeClinic()){alert('Atualize o histórico da clínica antes de gerar o PDF.');return;}
  const row=registryRows.find(r=>String(r.id)===String(id));if(!row)return;
  const patient=(db.p||[]).find(p=>String(p.id)===String(row.patient_id));
  if(!patient){alert('Dados do paciente não carregados. Atualize a lista de pacientes.');return;}
  const date=new Date(row.created_at).toLocaleString('pt-BR');
  const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${e(row.title)} - Rascunho</title><style>@page{size:A4;margin:18mm}body{font:14px Arial,sans-serif;color:#222;line-height:1.55}header{border-bottom:2px solid #f97316;padding-bottom:12px;margin-bottom:22px}h1{font-size:23px;color:#c65a10;margin:0}h2{font-size:18px;margin-top:25px}.meta{font-size:12px;color:#555}.body{white-space:pre-wrap;overflow-wrap:anywhere;min-height:200px}.watermark{font-size:12px;color:#9a3412;border:1px solid #fdba74;background:#fff7ed;padding:10px;margin:20px 0}footer{border-top:1px solid #ddd;margin-top:40px;padding-top:12px;font-size:11px;color:#666}@media print{button{display:none}}</style></head><body><header><h1>${e(row.document_type)}</h1><div class="meta">NexoDent · Rascunho de documento</div></header><div class="watermark"><b>RASCUNHO — NÃO ASSINADO.</b> Não substitui receita, atestado ou documento clínico assinado. Não possui assinatura digital ICP-Brasil.</div><p><b>Paciente:</b> ${e(patient.nome)}<br><b>Documento:</b> ${e(row.title)}<br><b>Registrado em:</b> ${e(date)}</p><h2>Conteúdo</h2><div class="body">${e(row.body||'Sem conteúdo cadastrado.')}</div><footer>Registro: ${e(row.id)} · Documento pendente de assinatura</footer><button onclick="window.print()">Imprimir / Salvar como PDF</button></body></html>`;
  const blob=new Blob([html],{type:'text/html;charset=utf-8'}),url=URL.createObjectURL(blob);
  const win=window.open(url,'_blank');
  if(!win){URL.revokeObjectURL(url);alert('Permita a abertura de janelas para gerar o PDF.');return;}
  setTimeout(()=>URL.revokeObjectURL(url),120000);
 }
 function viewRegistry(id){
  const row=registryRows.find(r=>String(r.id)===String(id));if(!row)return;
  const patient=(db.p||[]).find(p=>String(p.id)===String(row.patient_id));
  const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Ficha de documento - ${e(row.title)}</title><style>body{font:15px Arial,sans-serif;max-width:760px;margin:40px auto;color:#222;line-height:1.6}h1{color:#d65b0a}dt{font-weight:bold;margin-top:14px}dd{margin-left:0;white-space:pre-wrap}.alert{padding:12px;border:1px solid #f97316;background:#fff7ed}@media print{body{margin:18mm}}</style></head><body><h1>Ficha de controle de documento</h1><p class="alert"><b>${e(statusOf(row))}</b> — Esta ficha administrativa não substitui o PDF assinado.</p><dl><dt>Paciente</dt><dd>${e(patient?.nome||'Paciente não carregado')}</dd><dt>Tipo</dt><dd>${e(row.document_type)}</dd><dt>Título</dt><dd>${e(row.title)}</dd><dt>Data do registro</dt><dd>${e(new Date(row.created_at).toLocaleString('pt-BR'))}</dd><dt>Conteúdo registrado</dt><dd>${e(row.body||'Não informado')}</dd><dt>Observações administrativas</dt><dd>${e(row.note||'Nenhuma')}</dd></dl><p>Identificador do registro: ${e(row.id)}</p></body></html>`;
  const blob=new Blob([html],{type:'text/html;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='nexodent-ficha-documento.html';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }
 function collect(id){
  const row=registryRows.find(x=>String(x.id)===id);
  if(!access(true)||saving||!row||statusOf(row)!=='Pendente de assinatura')return;
  if(!row.body?.trim()||row.body.length>12000||row.title.length>160){alert('Revise a pendência. A coleta exige texto e título de até 160 caracteres.');return;}
  if((form['ns-body']||signatures.paciente||signatures.dentista)&&!confirm('Substituir o formulário atual e limpar as assinaturas?'))return;
  resetInk();
  const patient=document.getElementById('ns-patient');
  form={'ns-patient':String(row.patient_id),'ns-dentist':'','ns-title':row.title,'ns-body':row.body,'ns-type':types.includes(row.document_type)?row.document_type:'Outro documento'};
  restoreForm();linked=row;
  patient.closest('details').open=true;patient.scrollIntoView();
 }
 document.addEventListener('input',ev=>{if(ev.target?.id==='ns-reg-search'){registryPage=0;registryRender();}});
 document.addEventListener('change',ev=>{if(ev.target?.id==='ns-reg-patient'){registryPage=0;registryRender();}});
 const regObserver=new MutationObserver(()=>{
  const node=document.getElementById('ns-reg-list');
  if(node===registryNode&&(!node||registryClinic===activeClinic()))return;
  registryNode=node;registryPage=0;registryVersion++;registryRows=[];
  if(node)registryLoad();
 });
 document.addEventListener('DOMContentLoaded',()=>regObserver.observe(document.body,{childList:true,subtree:true}));
 async function savePresential(){
  if(!access(true)){alert('Sem permissão para salvar documentos.');return;}
  if(saving)return;const get=id=>document.getElementById(id),button=get('ns-print'),cloud=window.OralCloud;
  if(!cloud?.enabled||!cloud.clinicId||!cloud.session?.user?.id||!window.OralCloudSync?.fileOperation){alert('Conecte a clínica para salvar o documento no prontuário.');return;}
  const patient=(db.p||[]).find(p=>String(p.id)===get('ns-patient').value&&!p.arq),dentist=(db.dt||[]).find(d=>String(d.id)===get('ns-dentist').value&&d.ativo!==false);
  if(!get('ns-consent').checked){alert('Confirme que o paciente e o profissional revisaram o documento e concordaram com as assinaturas.');return;}
  const currentOwner=owner(),version=revision,pending=linked;
  if(saved?.revision===version){saved.pdf.save(saved.file.nome);return;}
  saving=true;button.disabled=true;button.textContent='Salvando no prontuário…';attemptId=attemptId||uid();
  try{
   if(pending&&(String(pending.patient_id)!==String(patient?.id)||pending.title.trim()!==get('ns-title').value.trim()||pending.body.trim()!==get('ns-body').value.trim()))throw Error('Confira o vínculo com a pendência.');
   const result=await NexoPresentialSigning.prepare({patient,dentist,title:get('ns-title').value.trim(),body:get('ns-body').value.trim(),type:get('ns-type').value,signatures:{...signatures},signedAt:{...signedAt},clinicId:cloud.clinicId,userId:cloud.session.user.id,fileId:attemptId,documentRegisterId:pending?.id});
   if(owner()!==currentOwner||revision!==version)throw Error('O documento ou a sessão mudou. Revise e colete as assinaturas novamente.');
   if(window.OralCloudFiles?.append)await OralCloudFiles.append(patient,result.file);else await OralCloudSync.fileOperation(patient.id,'append',{file:result.file});
   if(owner()!==currentOwner)return;
   saved={...result,revision:version};
   try{result.pdf.save(result.file.nome);}catch{alert('PDF salvo no prontuário. Baixe a cópia pelo prontuário.');}
   if(pending){
    try{
     const [fresh]=await cloud.request('/rest/v1/nexodent_patient_document_register?select=id,patient_id,title,body,document_type,status&clinic_id=eq.'+encodeURIComponent(cloud.clinicId)+'&id=eq.'+encodeURIComponent(pending.id));
     if(owner()!==currentOwner||!fresh||['id','patient_id','title','body','document_type','status'].some(key=>fresh[key]!==pending[key]))throw Error('Registro alterado.');
     const updated=await cloud.request('/rest/v1/nexodent_patient_document_register?clinic_id=eq.'+encodeURIComponent(cloud.clinicId)+'&patient_id=eq.'+encodeURIComponent(patient.id)+'&id=eq.'+encodeURIComponent(pending.id)+'&status=eq.'+encodeURIComponent(pending.status)+'&select=id,status',{method:'PATCH',headers:{Prefer:'return=representation'},body:{status:pending.status.toLowerCase().startsWith('pendente')?'ASSINADO':'SIGNED'}});
     if(updated?.length!==1||updated[0].id!==pending.id||statusOf(updated[0])!=='Assinado')throw Error('Atualização não confirmada.');
     linked=null;
    }catch{alert('PDF assinado salvo no prontuário. A baixa da pendência não foi confirmada. Confira o histórico antes de repetir.');return;}
    finally{if(owner()===currentOwner)registryLoad();}
   }
   alert('PDF assinado salvo no prontuário do paciente. A assinatura é eletrônica simples presencial, não ICP-Brasil.');
  }catch(error){alert('Não foi possível confirmar o arquivamento: '+(error.message||error)+' Confira a sincronização e o prontuário antes de tentar novamente.');}
  finally{saving=false;button.disabled=false;button.textContent='Salvar PDF assinado no prontuário';}
 }
 function changed(event){const id=event.target.id;if(!['ns-patient','ns-dentist','ns-title','ns-body','ns-type'].includes(id))return;form[id]=event.target.value;const previous=linked;resetInk();
  if(id==='ns-dentist')linked=previous;
  else if(previous)alert('O conteúdo foi alterado. A assinatura deste novo documento não dará baixa na pendência original.');}
 document.addEventListener('input',changed);document.addEventListener('change',changed);
 window.addEventListener('beforeunload',event=>{if(!saved&&(signatures.paciente||signatures.dentista)){event.preventDefault();event.returnValue='';}});
 document.addEventListener('click',ev=>{
  const collectBtn=ev.target.closest('[data-ns-collect]');if(collectBtn){openRegistry(collectBtn.dataset.nsCollect,collect);return}
  const regPdf=ev.target.closest('[data-ns-reg-pdf]');if(regPdf){openRegistry(regPdf.dataset.nsRegPdf,printRegistryPdf);return}
  const regView=ev.target.closest('[data-ns-reg-view]');if(regView){openRegistry(regView.dataset.nsRegView,viewRegistry);return}
  if(ev.target.closest('#ns-reg-save')){registrySave();return}
  if(ev.target.closest('#ns-reg-refresh')){registryLoad();return}
  if(ev.target.closest('#ns-a1-check')){checkA1();return}
  if(ev.target.closest('#ns-a1-sign')){signPdfTest();return}
  const c=ev.target.closest('[data-ns-clear]');if(c){const r=c.dataset.nsClear,cv=document.getElementById('ns-'+r);cv?.getContext('2d').clearRect(0,0,cv.width,cv.height);signatures[r]=null;delete signedAt[r];revision++;saved=null;attemptId=null;document.getElementById('ns-status-'+r).textContent='Ainda não assinou';return}
  if(ev.target.closest('#ns-reset')){if(confirm('Limpar texto e assinaturas desta sessão?')){form={};clear();render()}return}
  if(ev.target.closest('#ns-print')){savePresential();return;}
 });
})();
