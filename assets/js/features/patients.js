/* ===== telas: paciente ===== */
function fld(k,lbl,p,type){const v=k==='cpf'?pvFmtCpf(p[k]):k==='tel'?pvFmtTel(p[k]):p[k];const ex=k==='cpf'?' inputmode="numeric" maxlength="14" placeholder="000.000.000-00"':k==='tel'?' maxlength="15" placeholder="(00) 00000-0000"':'';return `<label>${lbl}</label><input data-k="${k}" type="${type||'text'}"${ex} value="${esc(v)}">`}
function patientPhoneField(p){const intl=/^\s*(\+|00)/.test(String(p.tel||''));return `<div class="nexo-phone-field"><label for="nexo-patient-phone">Telefone</label><input id="nexo-patient-phone" data-k="tel" data-international="${intl?'1':'0'}" type="tel" maxlength="${intl?'35':'15'}" placeholder="${intl?'+44 20 1234 5678':'(00) 00000-0000'}" value="${esc(pvFmtTel(p.tel))}"><label class="nexo-phone-intl-option"><input type="checkbox" data-phone-intl-toggle ${intl?'checked':''}> Número internacional</label><small class="note">${intl?'Informe o código do país e o número.':'Para pacientes de outros países, marque esta opção.'}</small></div>`}
function tabDados(p){
  p.tel=pvFmtTel(p.tel);p.cpf=pvFmtCpf(p.cpf);
  const aviso=delArm===p.id?'Toque de novo para excluir definitivamente':'Excluir definitivamente';
  return `<div class="card nexo-patient-data-card">${fld('nome','Nome completo',p)}<div class="row" style="align-items:flex-start"><div style="min-width:0;flex:1">${patientPhoneField(p)}</div><div style="min-width:0;flex:1">${fld('cpf','CPF',p)}</div></div>${fld('nasc','Data de nascimento',p,'date')}<label>Observações</label><textarea data-k="obs">${esc(p.obs)}</textarea></div>
  <details class="card nexo-patient-extra-card nexo-data-fold" style="margin-top:14px;border-left:4px solid #f97316"><summary>💬 WhatsApp do paciente</summary><p class="note">Gratuito: prepara a mensagem e abre o WhatsApp para envio manual. Nenhuma mensagem é enviada automaticamente.</p><label for="nexo-wa-template">Tipo de mensagem</label><select id="nexo-wa-template"><option value="consulta">Confirmar consulta</option><option value="lembrete">Lembrete de consulta</option><option value="retorno">Agendar retorno</option><option value="pos">Acompanhamento pós-atendimento</option><option value="aniversario">Aniversário</option><option value="personalizada">Personalizada</option></select><label for="nexo-wa-msg">Mensagem (editável)</label><textarea id="nexo-wa-msg" rows="5" placeholder="Escreva sua mensagem"></textarea><div class="row" style="margin-top:10px;flex-wrap:wrap"><button type="button" id="nexo-wa-open" style="background:#f97316;color:white">Abrir no WhatsApp ↗</button><button type="button" class="ghost" id="nexo-wa-copy">Copiar mensagem</button></div><p class="note">Confira o número e evite incluir informações clínicas sensíveis sem necessidade.</p></details>
  <details class="card nexo-patient-extra-card nexo-data-fold" style="margin-top:14px;border-left:4px solid #f97316"><summary>📷 Fotografias do paciente</summary>${window.NexoOrthoPhotos?NexoOrthoPhotos.gallery(p,'patient'):'<p class="note">Galeria indisponível. Atualize a página.</p>'}</details>
  <button class="ghost" data-act="arq" style="width:100%">${p.arq?'Reativar paciente':'Arquivar paciente'}</button>
  ${p.arq?`<p class="note" style="margin-top:16px">O prontuário normalmente precisa ser guardado por muitos anos (confira o prazo exigido pelo seu conselho). Prefira manter arquivado. A exclusão não é permitida se houver vendas ou consultas ligadas ao paciente.</p><button class="danger" data-act="del" style="width:100%">${aviso}</button>`:''}`;
}
// Dados do responsável legal vinculados à anamnese; utiliza o salvamento data-a já existente.
function nexoLegalHtml(p,a){
  const birth=String(p.nasc||'');
  let minor=false, known=false;
  if(/^\d{4}-\d{2}-\d{2}$/.test(birth)){
    const born=new Date(birth+'T12:00:00'),now=new Date();
    if(!Number.isNaN(born.getTime())&&born<=now){
      let age=now.getFullYear()-born.getFullYear();
      if(now.getMonth()<born.getMonth()||(now.getMonth()===born.getMonth()&&now.getDate()<born.getDate()))age--;
      minor=age<18;known=true;
    }
  }
  const fields=[['legalNome','Nome completo','text'],['legalCpf','CPF','text'],['legalRg','RG / documento','text'],['legalNascimento','Data de nascimento','date'],['legalParentesco','Vínculo com o paciente','select'],['legalTelefone','Telefone / WhatsApp','tel'],['legalEmail','E-mail','email'],['legalEndereco','Endereço','text']];
  const form=fields.map(([key,label,type])=>`<div style="min-width:0"><label for="nexo-${key}">${label}</label>${type==='select'?`<select id="nexo-${key}" data-a="${key}">${['','Mãe','Pai','Tutor(a)','Guardião(ã)','Outro'].map(v=>`<option value="${esc(v)}"${String(a[key]||'')===v?' selected':''}>${esc(v||'Selecione')}</option>`).join('')}</select>`:`<input id="nexo-${key}" data-a="${key}" type="${type}" value="${esc(a[key]||'')}"${key==='legalCpf'?' inputmode="numeric"':''}>`}</div>`).join('');
  return `<details class="card" ${minor?'open':''} style="margin:16px 0;border-left:4px solid #f97316"><summary style="cursor:pointer;font-weight:700;color:#c45b0b">Responsável legal ${minor?'— paciente menor de 18 anos':''}</summary><p class="note" style="margin:10px 0">${minor?'Paciente menor de idade: identifique o responsável legal antes de colher consentimentos.':known?'Paciente maior de idade: preencha somente quando houver representação legal.':'Data de nascimento não informada: confira a idade do paciente.'} A identificação não substitui a conferência de documentos de guarda ou tutela.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:10px 14px">${form}</div><label for="nexo-legalObs">Observações sobre a representação legal</label><textarea id="nexo-legalObs" data-a="legalObs" rows="3">${esc(a.legalObs||'')}</textarea><p class="note">Os campos são salvos com a anamnese. A assinatura do responsável e a comprovação de representação precisam ser verificadas separadamente antes do atendimento.</p></details>`;
}
function tabAnam(p){
  const a=p.anam||(p.anam={c:{},med:'',queixa:'',ultima:''});a.c=a.c||{};
  const extras=Object.keys(a.c).filter(c=>!CHECKS.includes(c)&&a.c[c]);
  const checks=CHECKS.map(c=>{const on=a.c[c];return `<label class="chk${on?' on':''}"><input type="checkbox" data-c="${esc(c)}"${on?' checked':''}>${esc(c)}</label>`}).join('');
  const custom=extras.map(c=>`<span class="ov-anam-extra"><span>${esc(c)}</span><button type="button" class="ov-anam-extra-remove" data-act="rmcomorb" data-name="${esc(c)}" aria-label="Remover ${esc(c)}" title="Remover condição">×</button></span>`).join('');
  return `<section class="card" style="margin:0 0 16px;border-left:4px solid #f97316"><h2>Tipo de atendimento</h2><label for="nexo-tipo-atendimento">Paciente particular ou de plano odontológico</label><select id="nexo-tipo-atendimento" data-a="tipoAtendimento"><option value=""${!a.tipoAtendimento?' selected':''}>Não informado</option><option value="Particular"${a.tipoAtendimento==='Particular'?' selected':''}>Particular</option><option value="Plano odontológico"${a.tipoAtendimento==='Plano odontológico'?' selected':''}>Plano odontológico</option></select><label for="nexo-nome-plano">Nome do plano (se houver)</label><input id="nexo-nome-plano" data-a="nomePlano" maxlength="120" placeholder="Ex.: Odontoprev" value="${esc(a.nomePlano||'')}"><p class="note">Informações de identificação do atendimento; não alteram cobranças nem orçamentos.</p></section>`+nexoLegalHtml(p,a)+'<h2>Histórico de saúde</h2><div class="nexo-anam-checks-grid">'+checks+'</div>'+
  `<div class="ov-anam-custom"><label style="display:block">Outras comorbidades e condições de saúde</label><div class="ov-anam-extra-list">${custom||'<span class="note">Nenhuma condição adicional cadastrada.</span>'}</div><div class="ov-anam-extra-add"><input id="ov-new-comorb" maxlength="120" autocomplete="off" placeholder="Ex.: Asma, epilepsia, hipotireoidismo" aria-label="Nova comorbidade"><button type="button" data-act="addcomorb">+ Adicionar</button></div><p class="note" style="margin:6px 0">Cada condição adicionada aparece como um balão junto ao histórico de saúde e fica salva na anamnese.</p></div>`+
  `<label>Medicamentos em uso</label><textarea data-a="med">${esc(a.med)}</textarea><label>Queixa principal</label><textarea data-a="queixa">${esc(a.queixa)}</textarea><label>Última consulta ao dentista</label><input data-a="ultima" value="${esc(a.ultima)}">`+sigHtml(p);
}
function sigHtml(p){
  return `<h2 style="margin-top:22px">Termo e assinatura do paciente</h2><div class="termo">${esc(TERMO)}</div><canvas id="sig" width="600" height="220" aria-label="Área de assinatura"></canvas><button class="ghost sm" data-act="sigclr">Limpar assinatura</button><p class="note" id="sigst">${p.sign?'Assinatura salva'+(p.signDate?' em '+esc(p.signDate):'')+', junto com o texto acima.':'Peça para o paciente ler o termo e assinar com o dedo. Confira o desenho antes de confirmar.'}</p><p class="note" style="margin-top:4px">Texto-modelo genérico. Peça a um advogado para revisar antes de usar de fato.</p>`;
}
function initSig(){
  const c=$('sig'),p=cur();if(!c||!p)return;
  if(window.OralCloudFiles&&!OralCloudFiles.signatureReady(p,'sign'))return;
  if(window.OralCloudFiles&&p.sign){c.style.pointerEvents='none';c.setAttribute('aria-label','Assinatura registrada e protegida contra alterações');}
  const x=c.getContext('2d');let dr=false;x.fillStyle='#fff';x.fillRect(0,0,600,220);x.lineWidth=3;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#3F4650';
  if(p.sign){const im=new Image();im.onload=()=>x.drawImage(im,0,0);im.src=p.sign}
  const pt=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)*600/r.width,(e.clientY-r.top)*220/r.height]};
  c.onpointerdown=e=>{if(window.OralCloudFiles&&p.sign){toast('Assinatura já registrada e protegida.');return;}e.preventDefault();dr=true;try{c.setPointerCapture(e.pointerId)}catch(_){}const a=pt(e);lastPoint=a;strokeDistance=0;x.beginPath();x.moveTo(a[0],a[1])};
  c.onpointermove=e=>{if(!dr)return;const a=pt(e);if(lastPoint)strokeDistance+=Math.hypot(a[0]-lastPoint[0],a[1]-lastPoint[1]);lastPoint=a;x.lineTo(a[0],a[1]);x.stroke()};
  const actions=document.createElement('div');
   actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:8px 0';
   const retry=document.createElement('button');retry.type='button';retry.className='ghost sm';retry.textContent='Refazer assinatura';
   const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='sm';confirmBtn.textContent='Confirmar e salvar assinatura';confirmBtn.disabled=true;
   actions.append(retry,confirmBtn);c.insertAdjacentElement('afterend',actions);
   let ink=false,saving=false,strokeDistance=0,lastPoint=null;
   if(p['sign']){retry.disabled=true;confirmBtn.disabled=true;}
   retry.onclick=()=>{if(p['sign']||saving)return;x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);ink=false;strokeDistance=0;lastPoint=null;confirmBtn.disabled=true;};
   c.onpointerup=()=>{if(!dr)return;dr=false;ink=strokeDistance>=12;confirmBtn.disabled=!ink;if(!ink)toast('Traço muito curto. Use Refazer assinatura e assine novamente.');};c.onpointercancel=()=>{dr=false;};
   confirmBtn.onclick=async()=>{
     if(!ink||saving||p['sign'])return;
     if(!window.confirm('Você conferiu a assinatura? Após confirmar, ela será registrada e não poderá ser apagada.'))return;
     const values={sign:c.toDataURL('image/png'),signDate:new Date().toLocaleString('pt-BR'),signTermo:TERMO};
     saving=true;confirmBtn.disabled=true;retry.disabled=true;
     try{
       if(window.OralCloudFiles)await OralCloudFiles.signature(p,'sign',values);
       else{Object.assign(p,values);save();}
       c.style.pointerEvents='none';toast('Assinatura registrada com sucesso.');
     }catch(error){saving=false;confirmBtn.disabled=false;retry.disabled=false;toast(error.message||'Falha ao salvar assinatura',5000);}
   };

}
function initEvolSig(){
  const c=$('evsig'),p=cur();if(!c||!p)return;
  if(window.OralCloudFiles&&!OralCloudFiles.signatureReady(p,'evolSign'))return;
  if(window.OralCloudFiles&&p.evolSign){c.style.pointerEvents='none';c.setAttribute('aria-label','Assinatura registrada e protegida contra alterações');}
  const x=c.getContext('2d');let dr=false;x.fillStyle='#fff';x.fillRect(0,0,600,180);x.lineWidth=3;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#3F4650';
  if(p.evolSign){const im=new Image();im.onload=()=>x.drawImage(im,0,0);im.src=p.evolSign}
  const pt=e=>{const r=c.getBoundingClientRect();return [(e.clientX-r.left)*600/r.width,(e.clientY-r.top)*180/r.height]};
  c.onpointerdown=e=>{if(window.OralCloudFiles&&p.evolSign){toast('Assinatura já registrada e protegida.');return;}e.preventDefault();dr=true;try{c.setPointerCapture(e.pointerId)}catch(_){}const a=pt(e);lastPoint=a;strokeDistance=0;x.beginPath();x.moveTo(a[0],a[1])};
  c.onpointermove=e=>{if(!dr)return;e.preventDefault();const a=pt(e);if(lastPoint)strokeDistance+=Math.hypot(a[0]-lastPoint[0],a[1]-lastPoint[1]);lastPoint=a;x.lineTo(a[0],a[1]);x.stroke()};
  const actions=document.createElement('div');
   actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:8px 0';
   const retry=document.createElement('button');retry.type='button';retry.className='ghost sm';retry.textContent='Refazer assinatura';
   const confirmBtn=document.createElement('button');confirmBtn.type='button';confirmBtn.className='sm';confirmBtn.textContent='Confirmar e salvar assinatura';confirmBtn.disabled=true;
   actions.append(retry,confirmBtn);c.insertAdjacentElement('afterend',actions);
   let ink=false,saving=false,strokeDistance=0,lastPoint=null;
   if(p['evolSign']){retry.disabled=true;confirmBtn.disabled=true;}
   retry.onclick=()=>{if(p['evolSign']||saving)return;x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);ink=false;strokeDistance=0;lastPoint=null;confirmBtn.disabled=true;};
   c.onpointerup=()=>{if(!dr)return;dr=false;ink=strokeDistance>=12;confirmBtn.disabled=!ink;if(!ink)toast('Traço muito curto. Use Refazer assinatura e assine novamente.');};c.onpointercancel=()=>{dr=false;};
   confirmBtn.onclick=async()=>{
     if(!ink||saving||p['evolSign'])return;
     if(!window.confirm('Você conferiu a assinatura? Após confirmar, ela será registrada e não poderá ser apagada.'))return;
     const values={evolSign:c.toDataURL('image/png'),evolSignDate:new Date().toLocaleString('pt-BR')};
     saving=true;confirmBtn.disabled=true;retry.disabled=true;
     try{
       if(window.OralCloudFiles)await OralCloudFiles.signature(p,'evolSign',values);
       else{Object.assign(p,values);save();}
       c.style.pointerEvents='none';toast('Assinatura registrada com sucesso.');
     }catch(error){saving=false;confirmBtn.disabled=false;retry.disabled=false;toast(error.message||'Falha ao salvar assinatura',5000);}
   };

}
function ologHtml(p){
  const l=(p.olog||[]).slice(-8).reverse();
  if(!l.length)return '';
  return '<h2 style="margin-top:20px;font-size:16px">Últimas alterações</h2>'+l.map(e=>`<div class="pg"><span>${esc(e.d)} · dente ${e.n}</span><span>${ODO[e.de][0]} → ${ODO[e.pa][0]}</span></div>`).join('');
}
function dentesTodos(){return [].concat(...Object.values(ARC).map(k=>[].concat(...k.map(q=>q[1]))))}
function isOrthoMaintenance(e){
  return !e.auto&&/^\[Ortodontia\] /i.test(e.txt||'')&&!/Tratamento finalizado \/ alta registrada\./i.test(e.txt||'');
}
function evolHtml(p,only){
  // Cada lançamento é um registro independente: nunca substituir a evolução anterior.
  const l=(p.evol||[]).filter(e=>!only||String(e.n||'').split(/[,;\s]+/).filter(Boolean).includes(String(only))).slice()
    .sort((x,y)=>String(y.data||'').localeCompare(String(x.data||''))||String(y.id||'').localeCompare(String(x.id||'')));
  if(!l.length)return '<p class="note" style="margin:6px 0">Nenhum registro ainda.</p>';
  let h='',d='',idx=0;
  l.forEach(e=>{
    if(e.data!==d){d=e.data;h+=`<div class="evd">${fd(d)}</div>`}
    idx++;
    h+=`<div class="ag evi" style="align-items:flex-start;gap:12px;padding:12px;margin:6px 0;border:1px solid var(--line);border-radius:10px;background:var(--card)">
      <span style="flex:1;min-width:0"><small class="note" style="display:block;margin:0 0 4px">Registro ${idx}${e.n?' · '+(dLab(e.n)==='dentes'?'Dentes ':'Dente ')+esc(e.n):' · Geral'}${e.auto?' · Baixa do atendimento':''}${e.entry_origin==='administrative_entry'?' · Inserido pela equipe administrativa':''}${e.entered_at?' · Lançado em '+esc(new Date(e.entered_at).toLocaleString('pt-BR')):''}</small><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(e.txt||'')}</span>${e.maintenanceCancellation?`<small class="note" style="display:block">Manutenção cancelada · ${esc(e.maintenanceCancellation.reason)}</small>`:''}</span>
      ${e.maintenanceCancellation?'':isOrthoMaintenance(e)?`<button class="danger sm" data-act="rmevol" data-id="${esc(e.id)}"${ME?.admin?'':' disabled'}>Cancelar manutenção</button>`:`<button class="danger sm" data-act="rmevol" data-id="${esc(e.id)}">Excluir</button>`}</div>`;
  });
  return h;
}
function nexoTimeline(p){
  const events=[];
  const stamp=v=>{const t=String(v||'');if(/^\d{4}-\d{2}-\d{2}/.test(t))return t.slice(0,10);const m=t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);return m?`${m[3]}-${m[2]}-${m[1]}`:''};
  (p.evol||[]).forEach(e=>events.push({date:stamp(e.data),type:'Evolução',title:e.maintenanceCancellation?'Manutenção cancelada':e.auto||e.performedByDentistId?'Procedimento registrado':'Evolução clínica',detail:e.txt||'',id:e.id}));
  (p.trat||[]).filter(t=>t.vid||t.status==='Concluído').forEach(t=>events.push({date:stamp(t.data||t.concluidoEm||t.updated_at),type:'Tratamento',title:t.proc||'Procedimento',detail:(t.dente?'Dente '+t.dente+' · ':'')+(t.dt?'Profissional: '+dName(t.dt):'Profissional não informado'),id:t.id}));
  (p.arquivos||[]).forEach(f=>events.push({date:stamp(f.dataEnvio||f.assinadoEm),type:'Documento',title:f.nome||'Arquivo',detail:f.categoria||'Documento',id:f.id}));
  events.sort((a,b)=>b.date.localeCompare(a.date)||a.type.localeCompare(b.type));
  const rows=events.slice(0,150).map(e=>`<div class="ag evi" style="margin:6px 0;padding:10px;border:1px solid var(--line);border-radius:8px"><div style="min-width:0"><small class="note">${esc(e.date?fd(e.date):'Data não informada')} · ${esc(e.type)}</small><strong style="display:block">${esc(e.title)}</strong><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(e.detail)}</span></div></div>`).join('');
  return `<details class="card nexo-unified-clinical-history" style="margin-top:14px;border:1px solid #cbd5e1;background:#fff;color:#243247;opacity:1"><summary style="cursor:pointer;display:flex;align-items:center;gap:10px;padding:16px 18px;font-size:15px;line-height:1.4;font-weight:700;color:#243247!important;background:#f8fafc;border-radius:10px;opacity:1!important;list-style:none;min-height:52px;box-sizing:border-box"><span aria-hidden="true" style="font-size:18px;color:#c45b0b">▸</span><span style="color:#243247!important;opacity:1!important">Histórico clínico unificado</span><span style="margin-left:auto;font-size:12px;font-weight:600;color:#64748b!important;opacity:1!important">Clique para expandir</span></summary><div style="padding:10px 18px 16px;color:#243247;opacity:1"><p class="note">Visão de consulta: evoluções, procedimentos concluídos e documentos. Os registros originais permanecem nas respectivas abas. Datas ausentes são identificadas, sem inventar informações.</p><div id="nexo-timeline-cloud-slot"></div>${rows||'<p class="note">Nenhum registro local encontrado.</p>'}${events.length>150?'<p class="note">Exibindo os 150 registros mais recentes.</p>':''}</div></details>`;
}
function toothPanel(p){
  const sel=view.tsel;
  if(!sel)return '<div class="card empty">Toque em um dente para ver a situação e registrar o que precisa ser feito nele.</div>';
  const v=(p.odo||{})[sel]||0,pl=(p.dplan||[]).filter(x=>String(x.n)===String(sel));
  const aF=pl.filter(x=>!x.feito),fe=pl.filter(x=>x.feito);
  return `<div class="card"><h2>Dente ${sel}</h2>
  <label>Situação</label><div class="sit">${ODO.map((x,i)=>`<button class="sm ${i===v?(x[1]||''):'ghost'}" data-act="tsit" data-v="${i}">${x[0]}</button>`).join('')}</div>
  <label>O que precisa ser feito</label>
  ${aF.length?aF.map(x=>`<div class="ag evi"><span>${esc(x.txt)}<small class="note" style="display:block;margin:0">Anotado em ${fd(x.data)}</small></span><span class="row" style="flex:none"><button class="sm" data-act="planok" data-id="${esc(x.id)}">Feito hoje</button><button class="danger sm" data-act="rmplan" data-id="${esc(x.id)}">${delArm===x.id?'Confirmar':'Excluir'}</button></span></div>`).join(''):'<p class="note" style="margin:0 0 6px">Nada pendente neste dente.</p>'}
  <div class="row" style="margin-top:8px"><input id="dpt" placeholder="Ex.: restauração na face oclusal" autocomplete="off" aria-label="O que precisa ser feito"><button data-act="addplan">Adicionar</button></div>
  ${fe.length?`<details style="margin-top:8px"><summary>Já realizado (${fe.length})</summary>${fe.map(x=>`<div class="pg"><span>${esc(x.txt)}</span><span>${fd(x.fdata)}</span></div>`).join('')}</details>`:''}
  <h2 style="font-size:16px;margin-top:16px">Evolução do dente ${sel}</h2>${evolHtml(p,sel)}</div>`;
}
function tabAgd(p){
  const ags=db.ag.filter(a=>a.pid===p.id).slice().sort((x,y)=>String(y.data||'').localeCompare(String(x.data||''))||mins(y.hora)-mins(x.hora));
  const st=a=>a.st||'Agendado',hoje=tdy();
  const comp=ags.filter(a=>st(a)==='Compareceu').length,falt=ags.filter(a=>st(a)==='Faltou').length,canc=ags.filter(a=>st(a)==='Cancelado').length;
  const prox=ags.filter(a=>a.data>=hoje&&['Agendado','Confirmado'].includes(st(a))).length;
  const box=(n,l,c)=>`<div style="flex:1;min-width:110px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card)"><div style="font-size:22px;font-weight:800;${c?'color:'+c:''}">${n}</div><div class="note" style="margin:0">${l}</div></div>`;
  const resumo=`<div class="row" style="gap:8px;margin-bottom:12px">${box(comp,'Atendimentos realizados','#D96A00')}${box(falt,'Faltas','#c0392b')}${box(canc,'Cancelamentos')}${box(prox,'Próximos agendados')}</div>`;
  const acompanhamento=`<div style="display:flex;flex-wrap:wrap;gap:16px;margin:14px 0 20px;padding:14px;border:1px solid var(--line);border-radius:10px"><label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:220px"><input type="checkbox" data-ortho="1" ${p.orthoMensal?'checked':''} style="width:18px;height:18px;flex:none"><strong>Paciente em tratamento de ortodontia</strong></label><label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:220px"><input type="checkbox" data-impl="1" ${p.implAtivo?'checked':''} style="width:18px;height:18px;flex:none"><strong>Paciente em tratamento de implantodontia</strong></label><label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:220px"><input type="checkbox" data-prot="1" ${p.protAtivo?'checked':''} style="width:18px;height:18px;flex:none"><strong>Paciente em tratamento de prótese</strong></label><label style="display:flex;align-items:center;gap:10px;cursor:pointer;flex:1;min-width:220px"><input type="checkbox" data-hof="1" ${p.hofAtivo===true?'checked':''} style="width:18px;height:18px;flex:none"><strong>Paciente em tratamento de harmonização facial</strong></label></div>`;
  const cls=x=>x==='Compareceu'||x==='Confirmado'?'badge stt-ok':x==='Faltou'?'badge stt-wr':'badge';
  const itens=ags.map(a=>{
    const s=st(a),inativo=s==='Faltou'||s==='Cancelado',ev=(p.evol||[]).some(e=>e.ag===a.id||(a.vid&&e.vid===a.vid));
    const fim=hm(mins(a.hora)+(a.dur||30));
    return `<div class="ag-appointment${s==='Compareceu'||s==='Confirmado'?' is-confirmed':''}" style="margin:6px 0${inativo?';opacity:.8':''}"><div class="ag-appointment-main"><div><strong>${esc(fd(a.data))} · ${esc(a.hora)}–${fim}</strong>${a.proc?' <span class="ag-proc">· '+esc(a.proc)+'</span>':''}${a.tipo?' <span class="ag-tipo">'+esc(a.tipo)+'</span>':''}<div class="ag-meta">${esc(dName(a.dt))} · Consultório ${esc(a.cadeira||'1')}${ev?' · Lançado na evolução':''}</div></div><span class="${cls(s)}">${esc(s)}</span></div><div class="ag-actions">${!inativo&&!a.vid?`<button class="ghost sm" data-act="agbaixa" data-id="${esc(a.id)}">Registrar pagamento</button>`:''}${a.vid?'<span class="badge stt-ok">Financeiro lançado</span>':''}${!inativo&&!a.vid&&s!=='Compareceu'?`<button class="ghost sm" data-act="agfalta" data-id="${esc(a.id)}">Marcar falta</button><button class="ghost sm" data-act="agcancel" data-id="${esc(a.id)}">Cancelar</button>`:''}${inativo?`<button class="ghost sm" data-act="agreativ" data-id="${esc(a.id)}">Reativar</button>`:''}</div></div>`}).join('');
  return `<div class="card"><h2>Agendamentos do paciente</h2><p class="note">Todos os atendimentos, faltas e cancelamentos. Ao dar baixa, o atendimento é lançado automaticamente na aba Evolução.</p>${resumo}${acompanhamento}${itens||'<p class="note" style="margin:6px 0">Nenhum agendamento para este paciente.</p>'}</div>`;
}
function nexoPendingProcedures(p){
  const treatments=Array.isArray(p.trat)?p.trat:[];
  const budgets=p.orcs||[];
  const pending=[];
  for(const item of treatments){
    if(item.vid||item.status==='Concluído'||item.status==='Cancelado')continue;
    const budget=window.NexoOdontogramBudget.budgetForTreatment(budgets,item);
    if(budget?(budget.archivedAt||budget.status!=='Aprovado'):item.oid)continue;
    pending.push({item,treatment:true,budget});
  }
  // Itens criados diretamente no orçamento também precisam permanecer visíveis.
  budgets.filter(o=>o.status==='Aprovado'&&!o.archivedAt).forEach(o=>{
    (o.itens||[]).forEach(it=>{
      const linked=treatments.some(t=>(it.tid&&String(t.id)===String(it.tid))||(t.oiid&&String(t.oiid)===String(it.id)&&String(t.oid)===String(o.id)));
      if(!linked&&!it.vid&&it.status!=='Concluído'&&it.status!=='Cancelado')pending.push({item:it,treatment:false,budget:o});
    });
  });
  return pending;
}
function evPendHtml(p,readOnly=false){
  const l=nexoPendingProcedures(p);
  const rows=l.map(({item:x,treatment,budget},ix)=>`<div class="pr-card pr-compact" data-pending-procedure="${esc(x.id||'')}"><div class="pr-head"><span class="pr-av" aria-hidden="true">${ix+1}</span><div class="pr-nm">${esc(x.proc||'Procedimento')}${x.dente?' · dente '+esc(x.dente):''}<small>${esc(dName(x.dt))}${budget?' · Orçamento '+esc(budget.data||'sem data'):''}</small></div><span class="badge">A realizar</span>${!readOnly?`<button type="button" class="ghost sm" data-act="trbaixa" ${treatment?`data-id="${esc(x.id)}"`:`data-o="${esc(budget.id)}" data-item="${esc(x.id)}"`}>Concluir procedimento</button>${treatment&&!budget&&x.id?` <button type="button" class="danger sm" data-act="rmtr" data-id="${esc(x.id)}" data-pending="1">Remover</button>`:''}`:''}</div>${x.obs?`<small class="note" style="display:block;margin:8px 0 0">${esc(x.obs)}</small>`:''}</div>`).join('');
  return `<details class="card nexo-pending-procedures"><summary style="cursor:pointer;font-weight:600;color:#273444;font-size:14px;opacity:1">Procedimentos a realizar (${l.length})</summary><div style="margin-top:12px"><p class="note" style="margin:0 0 10px">Esta lista acompanha a execução clínica. O procedimento continua aqui mesmo com pagamento parcial ou total, até ser concluído. Concluídos e cancelados ficam fora da lista.</p>${rows||'<p class="note" style="margin:6px 0">Nenhum procedimento pendente nos registros disponíveis deste paciente.</p>'}</div></details>`;
}
function editOdontogramCompletion(patient,action){
  const item=action.id?(patient.trat||[]).find(t=>String(t.id)===action.id):
    getO(patient,action.o)?.itens.find(t=>String(t.id)===action.item);
  const evolution=(patient.evol||[]).find(e=>e.auto&&e.vid===action.vid&&(!action.id||!e.tid||String(e.tid)===action.id));
  if(!item||!evolution){toast('A evolução vinculada à baixa não foi encontrada.');return}
  editClinicalCompletion(patient,evolution,item.proc,data=>{
    if(item.vid!==action.vid)return false;
    if(action.id)item.data=data;
    const sale=db.vd.find(v=>v.id===action.vid&&v.pid===patient.id);
    if(sale)sale.performedAt=data;
    return true;
  });
}
function editClinicalCompletion(patient,evolution,label,applyLinkedChanges,adminEdit=false){
  if($('odo-completion-edit')||(adminEdit&&ME?.admin!==true))return;
  const dialog=document.createElement('dialog');
  dialog.id='odo-completion-edit';
  dialog.setAttribute('aria-labelledby','odo-completion-title');
  dialog.innerHTML=`<form><h2 id="odo-completion-title">${adminEdit?'Editar evolução':'Editar baixa'}</h2>
    <p>${esc(label)}</p>${adminEdit?'':`<label>Data da execução<input name="date" type="date" required value="${esc(evolution.data)}" max="${tdy()}"></label>`}
    <label>Descrição da evolução<textarea name="description" required maxlength="3000">${esc(evolution.txt)}</textarea></label>
    <p class="note" role="status"></p><button type="submit">${adminEdit?'Salvar evolução':'Salvar baixa'}</button>
    <button type="button" class="ghost">Cancelar</button></form>`;
  const form=dialog.querySelector('form'),button=form.querySelector('[type="submit"]'),feedback=form.querySelector('[role="status"]');
  form.querySelector('.ghost').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const data=adminEdit?evolution.data:form.elements.date.value,txt=form.elements.description.value.trim(),clinic=window.OralCloud?.clinicId;
    if(!txt){feedback.textContent='Informe a descrição da evolução.';return}
    button.disabled=true;
    try{
      if(window.OralCloud?.enabled){
        const status=await window.NexoEvolutionFinalization.status(patient.id,evolution.id,true);
        if(status.is_finalized&&(!adminEdit||!window.NexoEvolutionFinalization.canAdminModify(status))){feedback.textContent='Esta evolução está finalizada e protegida contra alterações.';return}
      }
      if(!dialog.open||LOCKED||(adminEdit&&ME?.admin!==true)||cur()!==patient||pmCur()<2||window.OralCloud?.clinicId!==clinic||
        !(patient.evol||[]).includes(evolution))return;
      if(applyLinkedChanges&&!applyLinkedChanges(data))return;
      evolution.data=data;evolution.txt=txt;
      save();dialog.close();render();toast(adminEdit?'Evolução atualizada.':'Baixa atualizada.');
    }catch(error){feedback.textContent='Não foi possível verificar a proteção da evolução. Tente novamente.'}
    finally{button.disabled=false}
  });
  document.body.append(dialog);
  dialog.showModal();
}
function evolutionSelectedTeeth(){
  const selected=(view.evnSel||[]).map(String).filter(n=>dentesTodos().map(String).includes(n));
  return [...new Set(selected)];
}
function evolutionToothPickerHtml(){
  const selected=new Set(evolutionSelectedTeeth());
  const quadrants=[
    {label:'Superior direito',teeth:[18,17,16,15,14,13,12,11]},
    {label:'Superior esquerdo',teeth:[21,22,23,24,25,26,27,28]},
    {label:'Inferior direito',teeth:[48,47,46,45,44,43,42,41]},
    {label:'Inferior esquerdo',teeth:[31,32,33,34,35,36,37,38]}
  ];
  return `<div class="ev-tooth-picker" role="group" aria-label="Selecione um ou mais dentes">
    <div class="ev-tooth-picker-head"><strong>Selecione os dentes</strong><span>${selected.size} selecionado(s)</span></div>
    <div class="ev-tooth-quadrants">${quadrants.map(q=>`<section class="ev-tooth-quadrant"><small>${q.label}</small><div>${q.teeth.map(n=>`<button type="button" class="ev-tooth-chip${selected.has(String(n))?' is-active':''}" data-act="evntoggle" data-n="${n}" aria-pressed="${selected.has(String(n))}">${n}</button>`).join('')}</div></section>`).join('')}</div>
    <div class="ev-tooth-picker-foot"><span>${selected.size?`Dentes: ${[...selected].sort((x,y)=>Number(x)-Number(y)).join(', ')}`:'Nenhum dente selecionado — evolução geral'}</span><button type="button" class="ev-tooth-clear" data-act="evnclear">Limpar seleção</button></div>
  </div>`;
}
function refreshEvolutionToothPicker(){
  const picker=$('evolution-tooth-picker');
  if(picker)picker.innerHTML=evolutionToothPickerHtml();
  const hidden=$('evn');
  if(hidden)hidden.value=evolutionSelectedTeeth()[0]||'';
}
function evolutionSurfacePickerHtml(){
  const selected=new Set((view.evnSurfaces||[]).map(String));
  const faces=['M','D','V','P/L','O/I','Todo'];
  return `<div class="ev-surface-picker" id="evolution-surface-picker" hidden>
    <div class="ev-surface-picker-head"><strong>Faces da restauração</strong><span>Marque uma ou mais faces</span></div>
    <div class="ev-surface-picker-buttons">${faces.map(face=>`<button type="button" class="ev-surface-chip${selected.has(face)?' is-active':''}" data-act="evsurface" data-surface="${face}" aria-pressed="${selected.has(face)}">${face}</button>`).join('')}</div>
    <p class="ev-surface-hint">M: Mesial · D: Distal · V: Vestibular · P/L: Palatina/Lingual · O/I: Oclusal/Incisal. Use “Todo” para marcar o dente inteiro.</p>
  </div>`;
}
function refreshEvolutionSurfacePicker(){
  const box=$('evolution-surface-picker');
  if(!box)return;
  const selected=new Set((view.evnSurfaces||[]).map(String));
  box.querySelectorAll('[data-act="evsurface"]').forEach(button=>{
    const active=selected.has(button.dataset.surface);
    button.classList.toggle('is-active',active);
    button.setAttribute('aria-pressed',String(active));
  });
}
function evolutionBudgetProcedures(patient,tooth){
  if(!tooth)return '';
  const budgets=(patient.orcs||[]).filter(budget=>!budget.archivedAt&&budget.status!=='Recusado');
  const budgetIds=new Set(budgets.map(budget=>String(budget.id)));
  const treatmentIds=new Set((patient.trat||[]).filter(item=>budgetIds.has(String(item.oid))).map(item=>String(item.id)));
  for(const budget of budgets){
    for(const item of budget.itens||[]){
      if(item.tid)treatmentIds.add(String(item.tid));
    }
  }
  const procedures=(window.NexoOdontogramBudget?.recordsFor(patient)[tooth]||[])
    .filter(record=>['a_realizar','proposta'].includes(record.status)&&
      (record.action?.id?treatmentIds.has(record.action.id):budgetIds.has(record.action?.o)));
  return procedures.length
    ? '<div class="ev-pending-tooth"><strong>Dente '+esc(tooth)+'</strong><ul>'+
      procedures.map(record=>'<li>'+esc(record.procedureName)+(record.status==='proposta'?' <small class="note">· Proposta</small>':'')+'</li>').join('')+'</ul></div>'
    : '';
}
function refreshEvolutionBudgetProcedures(patient,tooth){
  const list=$('evolution-budget-procedures');
  if(list&&patient){
    const teeth=Array.isArray(tooth)?tooth.map(String):[String(tooth||'')].filter(Boolean);
    const content=teeth.map(n=>evolutionBudgetProcedures(patient,n)).filter(Boolean).join('');
    list.innerHTML=content?'<div class="ev-pending-summary"><strong>Procedimentos já previstos no orçamento</strong>'+content+'</div>':'';
  }
}
function selectEvolutionTooth(tooth){
  const select=$('evn');
  if(!select||![...select.options].some(option=>option.value===tooth))return false;
  view.evnSel=[String(tooth)];
  select.value=tooth;
  view.tsel=tooth;
  clearOdontogramCompletion();
  refreshEvolutionToothPicker();
  refreshEvolutionBudgetProcedures(cur(),tooth);
  return true;
}
function clearOdontogramCompletion(){
  const form=$('odo-evolution');
  if(!form)return;
  form.odontogramCompletion=null;
  $('odo-evolution-context').hidden=true;
  $('nexo-save-evolution').textContent='Salvar evolução';
}
function prepareOdontogramCompletion(patient,{tooth,index,label}){
  const n=String(tooth);
  if(!selectEvolutionTooth(n))return;
  const records=patient.odo?.__nexoVisual?.records?.[n];
  const record=Number.isInteger(index)&&index>=0&&Array.isArray(records)?records[index]:null;
  if(index!=null&&!record)return;
  const procedure=typeof label==='string'?label.trim().slice(0,120):'';
  if(record){
    const evolution=patient.evol?.find(e=>e.id===record.evolutionId&&String(e.n)===n);
    if(evolution){editClinicalCompletion(patient,evolution,procedure);return}
    $('odo-evolution').odontogramCompletion={patientId:patient.id,tooth:n,index,procedure,snapshot:JSON.stringify(record)};
    const context=$('odo-evolution-context');
    context.textContent=procedure+' · Dente '+n;
    context.hidden=false;
    $('nexo-save-evolution').textContent='Confirmar baixa';
  }
  $('odo-evolution').scrollIntoView({block:'nearest'});
  $('evt').focus({preventScroll:true});
}
// Sincroniza a seleção do odontograma incorporado com o campo de dente da evolução.
if (!window.__nexoOdoReferenceListener) {
  window.__nexoOdoReferenceListener = true;
  window.addEventListener('message', function(event) {
    if (event.origin !== window.location.origin || !event.data || !String(event.data.type||'').startsWith('nexodent:odontograma:')) return;
    const frame = document.querySelector('iframe[title="Odontograma anatômico"]');
    if (!frame || event.source !== frame.contentWindow) return;
    const patientId = frame.dataset.patientId;
    const patient = (db.p || []).find(x => String(x.id) === patientId);
    if (!patient) return;
    if (event.data.type === 'nexodent:odontograma:resize') {
      const h = Number(event.data.height);
      if (Number.isFinite(h) && h >= 250 && h <= 12000) frame.style.setProperty('height', Math.ceil(h + 16) + 'px', 'important');
      return;
    }
    const sendOdontogram=()=>frame.contentWindow.postMessage({
      type:'nexodent:odontograma:load',
      data:{...((patient.odo||{}).__nexoVisual||{}),linkedRecords:window.NexoOdontogramBudget?.recordsFor(patient)||{},selected:view.tsel,evolutionIds:(patient.evol||[]).map(e=>e.id),writable:pmCur()>=2}
    },window.location.origin);
    if (event.data.type === 'nexodent:odontograma:ready') {
      sendOdontogram();
      return;
    }
    if (event.data.type === 'nexodent:odontograma:clear-tooth') {
      const tooth=String(event.data.tooth||'');
      if(LOCKED||cur()!==patient||view.tab!=='odo'||pmCur()<2||String(view.tsel)!==tooth||!window.NexoOdontogramBudget.teeth(tooth).includes(tooth))return;
      if(!window.confirm('Remover todas as marcações do dente '+tooth+'? As evoluções clínicas, os valores e os outros dentes serão preservados.'))return;
      const visual=patient.odo?.__nexoVisual;
      if(visual?.records?.[tooth]?.length){
        delete visual.records[tooth];
        (visual.history??=[]).push(new Date().toLocaleString('pt-BR')+' — Removeu as marcações do dente '+tooth);
        if(visual.history.length>200)visual.history.shift();
      }
      const items=[...(patient.trat||[]),...(patient.orcs||[]).flatMap(budget=>budget.itens||[])];
      for(const item of items){
        const teeth=window.NexoOdontogramBudget.teeth(item.dente);
        if(teeth.includes(tooth))item.dente=teeth.filter(n=>n!==tooth).join(', ');
      }
      save();
      refreshEvolutionBudgetProcedures(patient,tooth);
      sendOdontogram();
      toast('Marcações removidas do dente '+tooth+'.');
      return;
    }
    if (event.data.type === 'nexodent:odontograma:completion') {
      if(LOCKED||cur()!==patient||view.tab!=='odo'||pmCur()<2)return;
      const records=window.NexoOdontogramBudget?.recordsFor(patient)||{};
      const record=records[String(event.data.tooth)]?.find(r=>r.id===event.data.id);
      if(!record?.action)return;
      if(record.status==='a_realizar')A.trbaixa(null,record.action,patient);
      else if(record.status==='finalizado'&&record.action.vid)editOdontogramCompletion(patient,record.action);
      return;
    }
    if(event.data.type==='nexodent:odontograma:evolution'){
      if(!LOCKED&&cur()===patient&&view.tab==='odo'&&pmCur()>=2)prepareOdontogramCompletion(patient,event.data);
      return;
    }
    if (event.data.type === 'nexodent:odontograma:save') {
      if(LOCKED||cur()!==patient||pmCur()<2)return;
      const data = event.data.data;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return;
      const serialized = JSON.stringify(data);
      if (serialized.length > 150000) return;
      patient.odo = patient.odo || {};
      patient.odo.__nexoVisual = JSON.parse(serialized);
      save();
      return;
    }
    if (event.data.type !== 'nexodent:odontograma:select') return;
    selectEvolutionTooth(String(event.data.tooth || ''));
  });
}
function tabOdo(p){
  const o=p.odo||{},k=view.dent||'perm',sel=String(view.tsel||''),pend=new Set([...(p.dplan||[]).filter(x=>!x.feito).map(x=>String(x.n)),...(p.trat||[]).filter(x=>!x.vid&&x.status!=='Concluído'&&x.status!=='Cancelado').flatMap(x=>trTeeth(x))]);
  const odoTooth=(n,up)=>{
    const d=n%10,dec=k==='dec';
    let typ=dec?(d<=2?'inc':d===3?'can':'mol'):(d<=2?'inc':d===3?'can':d<=5?'pre':'mol');
    if(typ==='mol'&&!up)typ='mol2';
    const T=TP[typ],v=o[n]||0,active=sel===String(n);
    const fill=v?'var(--sf)':'var(--card)';
    const tooth=`<svg viewBox="0 0 30 60" width="30" height="60" aria-hidden="true" style="display:block;overflow:visible"><g ${up?'':'transform="translate(0,60) scale(1,-1)"'} stroke="var(--mut)" stroke-width="1.2" stroke-linejoin="round"><path d="${T.r}" fill="none"/><path d="${T.c}" fill="${fill}"/></g></svg>`;
    const faces=`<svg viewBox="0 0 30 30" width="30" height="30" aria-hidden="true" style="display:block"><g stroke="var(--mut)" stroke-width="1.1" fill="none"><rect x="2" y="2" width="26" height="26" rx="8"/><circle cx="15" cy="15" r="6"/><path d="M5 5l6 6M25 5l-6 6M5 25l6-6M25 25l-6-6"/></g></svg>`;
    const number=`<span style="font-size:12px;color:var(--mut);line-height:18px">${n}</span>`;
    return `<button type="button" class="nd-odo-tooth${active?' is-selected':''}" data-act="tooth" data-n="${n}" aria-label="Dente ${n}" style="position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:34px;padding:3px 1px;border:1px solid ${active?'var(--accent, #ea7000)':'transparent'};border-radius:6px;background:${active?'rgba(234,112,0,.09)':'transparent'};cursor:pointer;color:inherit">${up?number+tooth+faces:faces+tooth+number}${pend.has(String(n))?'<i style="position:absolute;top:22px;right:0;width:6px;height:6px;border-radius:50%;background:#ea7000"></i>':''}</button>`;
  };
  const rows=ARC[k].map(qd=>qd[1]);
  const odoRow=(a,b,up)=>`<div style="display:flex;justify-content:center;gap:0;min-width:610px"><div style="display:flex;justify-content:flex-end;gap:3px;padding-right:8px;border-right:1px solid var(--line)">${a.map(n=>odoTooth(n,up)).join('')}</div><div style="display:flex;justify-content:flex-start;gap:3px;padding-left:8px">${b.map(n=>odoTooth(n,up)).join('')}</div></div>`;
  // HTML original fornecido pelo usuário: interface isolada para evitar conflito de CSS/JS.
  const arch=`<div style="width:100%;min-width:0"><iframe title="Odontograma anatômico" src="assets/odontograma_nexodent_visual.html?v=385" data-patient-id="${esc(String(p.id))}" loading="eager" style="display:block;width:100%;height:1550px;max-width:100%;overflow:hidden;border:0;border-radius:10px;background:#fff" sandbox="allow-scripts allow-same-origin"></iframe></div>`;
  if(!Array.isArray(view.evnSel))view.evnSel=sel?[String(sel)]:[];
  const opts='<option value="">Geral (sem dente específico)</option>'+dentesTodos().map(n=>`<option value="${n}">Dente ${n}</option>`).join('');
  const lan=`<style>
  .ev-tooth-picker{margin:12px 0 16px;padding:14px;border:1px solid #e4e8ed;border-radius:12px;background:linear-gradient(180deg,#fff,#fafbfc)}
  .ev-tooth-picker-head,.ev-tooth-picker-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
  .ev-tooth-picker-head strong{font-size:14px;color:#263746}.ev-tooth-picker-head span{font-size:12px;color:#ea7000;font-weight:700}
  .ev-tooth-quadrants{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
  .ev-tooth-quadrant{padding:10px;border:1px solid #edf0f3;border-radius:9px;background:#fff}
  .ev-tooth-quadrant small{display:block;margin-bottom:8px;color:#74808c;font-size:11px;font-weight:600}
  .ev-tooth-quadrant>div{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px}
  .ev-tooth-chip{min-width:0;padding:8px 2px;border:1px solid #dce2e8;border-radius:7px;background:#f8fafb;color:#344454;font-size:12px;font-weight:600;cursor:pointer}
  .ev-tooth-chip:hover{border-color:#ea7000}.ev-tooth-chip.is-active{background:#fff0e3;border-color:#ea7000;color:#c45b00;box-shadow:inset 0 0 0 1px #ea7000}
  .ev-tooth-picker-foot{margin-top:12px;padding-top:10px;border-top:1px solid #edf0f3;font-size:12px;color:#66727e}
  .ev-tooth-clear{border:0;background:transparent;color:#c45b00;font-weight:600;cursor:pointer}
  .ev-pending-summary{margin:10px 0;padding:10px 12px;border:1px solid #e6ebef;border-radius:9px;background:#f8fafc;color:#334155;font-size:12px}
  .ev-pending-summary>strong{display:block;margin-bottom:7px;font-size:12px}
  .ev-pending-tooth{display:inline-block;vertical-align:top;margin:4px 8px 0 0;padding:6px 9px;border:1px solid #e7ebef;border-radius:7px;background:#fff}
  .ev-pending-tooth ul{margin:4px 0 0;padding-left:17px}
  #odo-evolution #evt{min-height:70px;resize:vertical}
  .ev-procedure-box{margin-top:14px;padding:12px;border:1px solid #e5e9ee;border-radius:10px;background:#fbfcfd}
  .ev-procedure-box select{display:block;width:100%;min-height:42px;margin:6px 0 12px;padding:9px 11px;border:1px solid #cfd7df;border-radius:8px;background:#fff;color:#263746;font:inherit}
  .ev-procedure-box label{display:block;margin-top:7px;font-weight:650}
  .ev-procedure-box label small{font-weight:400;color:#75808b}
  .ev-procedure-box textarea{display:block;width:100%;box-sizing:border-box;margin-top:6px;padding:10px;border:1px solid #cfd7df;border-radius:8px;font:inherit}
  .ev-surface-picker{margin:10px 0 12px;padding:12px;border:1px solid #e4e8ed;border-radius:10px;background:#f8fafc}
  .ev-surface-picker[hidden]{display:none!important}
  .ev-surface-picker-head{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:9px}
  .ev-surface-picker-head strong{font-size:13px;color:#263746}
  .ev-surface-picker-head span,.ev-surface-hint{font-size:11px;color:#74808c}
  .ev-surface-picker-buttons{display:flex;gap:7px;flex-wrap:wrap}
  .ev-surface-chip{min-width:48px;padding:9px 12px;border:1px solid #d5dce3;border-radius:8px;background:#fff;color:#344454;font-size:13px;font-weight:700;cursor:pointer}
  .ev-surface-chip:hover{border-color:#ea7000}
  .ev-surface-chip.is-active{background:#fff0e3;border-color:#ea7000;color:#c45b00;box-shadow:inset 0 0 0 1px #ea7000}
  .ev-surface-hint{margin:8px 0 0;line-height:1.4}



  @media(max-width:650px){.ev-tooth-quadrants{grid-template-columns:1fr}.ev-tooth-quadrant>div{gap:6px}}
  </style>
  <div class="card" id="odo-evolution" style="margin-top:4px"><h2>Registrar procedimento nos dentes selecionados</h2><p id="odo-evolution-context" class="note" role="status" hidden></p>
  <div class="row"><div><label for="evd">Data</label><input id="evd" type="date" value="${tdy()}"></div></div>
  <div id="evolution-tooth-picker">${evolutionToothPickerHtml()}</div><select id="evn" hidden>${opts}</select>
  <div id="evolution-budget-procedures" aria-live="polite">${evolutionSelectedTeeth().map(n=>evolutionBudgetProcedures(p,n)).join('')}</div>
  <div class="ev-procedure-box">
    <label for="ev-procedure-type">Procedimento realizado</label>
    <select id="ev-procedure-type">
      <option value="">Selecione o procedimento</option>
      <option value="carie">Cárie</option>
      <option value="restauracao">Restauração</option>
      <option value="canal">Tratamento de canal</option>
      <option value="coroa">Coroa / Prótese</option>
      <option value="implante">Implante</option>
      <option value="ausente">Dente ausente</option>
      <option value="extracao">Extração</option>
      <option value="fratura">Fratura</option>
      <option value="selante">Selante</option>
      <option value="outros">Outro procedimento</option>
    </select>
    ${evolutionSurfacePickerHtml()}
    <label for="evt">Observação adicional <small>(opcional)</small></label>
    <textarea id="evt" maxlength="3000" placeholder="Ex.: restauração em resina composta, observações clínicas ou detalhes do atendimento."></textarea>
  </div>
  <button type="button" data-act="addevol" id="nexo-save-evolution" style="width:100%;margin-top:10px">Dar baixa e atualizar odontograma</button></div>`;
  const hist=`<div class="card"><h2 style="margin:0 0 12px">Evolução do paciente, dia a dia</h2><p class="note">Cada vez que salvar uma evolução, ela ficará registrada separadamente no histórico, junto com a data e o dente informado. Os registros anteriores serão mantidos.</p>${evolHtml(p)}<h3 style="margin-top:20px">Assinatura do paciente</h3><p class="note">Peça ao paciente para assinar no espaço abaixo. A assinatura ficará salva junto ao prontuário e poderá sair na impressão da evolução.</p><canvas id="evsig" width="600" height="180" aria-label="Assinatura do paciente na evolução" style="display:block;width:100%;max-width:600px;height:180px;background:#fff;border:1px solid var(--line);border-radius:8px;touch-action:none"></canvas><div class="row" style="margin-top:8px"><button class="ghost sm" data-act="evsigclr">Limpar assinatura</button><span class="note" id="evsigst">${p.evolSign?"Assinatura salva"+(p.evolSignDate?" em "+esc(p.evolSignDate):""):"Assinatura ainda não registrada"}</span></div><div style="display:flex;justify-content:flex-end;align-items:stretch;gap:14px;max-width:100%;margin:16px 0 0;padding:12px 0 0;border-top:1px solid var(--line);box-sizing:border-box"><button class="sm" data-act="printevol" style="flex:1 1 0;min-width:0;margin:0;box-sizing:border-box;padding:10px 8px;font-size:14px !important;font-weight:600 !important;line-height:1.4 !important;min-height:48px !important">Imprimir evolução completa</button><button class="sm" data-act="evsignprint" style="background:#ea7000;color:white;flex:1 1 0;min-width:0;margin:0;box-sizing:border-box;padding:10px 8px;font-size:14px !important;font-weight:600 !important;line-height:1.4 !important;min-height:48px !important">Assinar evolução (dentista)</button><button class="ghost sm" data-act="evolicp" style="flex:1 1 0;min-width:0;margin:0;box-sizing:border-box;padding:10px 8px;font-size:14px !important;font-weight:600 !important;line-height:1.4 !important;min-height:48px !important">Preparar PDF para ICP-Brasil</button></div></div>`;
  const lg=(p.olog||[]).length?`<details><summary>Histórico de mudanças de situação</summary><div id="olog">${ologHtml(p)}</div></details>`:'';
  return `${evPendHtml(p)}<div class="odo-grid nexo-odo-integrado" style="margin-top:14px;display:block"><div style="width:100%;min-width:0">${arch}${lan}</div><div style="margin-top:16px">${toothPanel(p)}${hist}${nexoTimeline(p)}${lg}</div></div>`;
}
function cpText(o,it){
  if(!it.dt)return 'Escolha o dentista que vai executar.';
  const v=num(it.valor)*fac(o);if(!(v>0))return '';
  return 'Comissão prevista: '+brl(comCalc(it.dt,it.proc,v,qOf(it)).rep);
}
function orcSum(o){
  const d=num(o.desc);
  return (d>0?`<div class="tot" style="font-size:15px;font-weight:600;border:0;margin:0;padding:3px 0"><span>Subtotal</span><span>${brl(sub(o))}</span></div><div class="tot" style="font-size:15px;font-weight:600;border:0;margin:0;padding:3px 0"><span>Desconto</span><span>− ${brl(d)}</span></div>`:'')+`<div class="tot"><span>Total</span><span>${brl(total(o))}</span></div>`;
}
// Vínculo financeiro separado: pagamento não comprova execução clínica.
function obLaunch(p,it,vv,rc,forma,data,rep,taxaPct){
  const linked=it.paymentSaleId||it.vid;
  if(linked){const existing=db.vd.find(v=>String(v.id)===String(linked)&&String(v.pid)===String(p.id));if(!existing)throw Error('Vínculo financeiro não encontrado. Confira antes de receber.');return existing}
  const proc=it.proc||'';
  const v={id:uid(),pid:p.id,dt:it.dt,proc,valor:r2(vv),mat:0,lab:0,rep:0,data,pg:[],clinicalPending:true};
  if(rc>0)v.pg.push(ovFeeMake(rc,forma,data,null,taxaPct));
  it.paymentSaleId=v.id;
  db.vd.push(v);return v;
}
function obBudgetTreatmentSaleIds(p,o){
  return (p.trat||[]).filter(treatment=>{
    if(!treatment.vid)return false;
    const itemMatch=(o.itens||[]).some(item=>
      (treatment.oiid&&String(item.id)===String(treatment.oiid))||
      (item.tid&&String(item.tid)===String(treatment.id))
    );
    return String(treatment.oid||'')===String(o.id)||itemMatch;
  }).map(treatment=>String(treatment.vid));
}
function obUndoHtml(o){
  const p=db.p.find(patient=>(patient.orcs||[]).some(budget=>String(budget.id)===String(o.id)));
  const ids=new Set([...(o.itens||[]).flatMap(it=>[it.vid,it.paymentSaleId]).filter(Boolean).map(String),...(p?obBudgetTreatmentSaleIds(p,o):[]),...(o.recebimentoSaleId?[String(o.recebimentoSaleId)]:[])]);
  const historico=(o.baixasDesfeitas||[]).map(h=>`<div class="note">${esc(new Date(h.data).toLocaleString('pt-BR'))} · ${esc(h.usuario||'Usuário')} · ${h.vendas.length} lançamento(s) · ${brl(h.recebido)} em recebimentos removidos</div>`).join('');
  return (ids.size?`<div class="ob-all"><button type="button" class="danger sm" data-act="obundoall" data-o="${esc(o.id)}">Desfazer lançamentos financeiros (${ids.size})</button><p class="note">Remove os recebimentos financeiros vinculados a este orçamento para correção. O histórico clínico é preservado.</p></div>`:'')+(historico?`<details style="margin:10px 0"><summary>Histórico de baixas desfeitas</summary>${historico}</details>`:'');
}
function obLinkedSales(p,o,context){
  const ids=new Set([
    ...(o.itens||[]).flatMap(it=>[it.paymentSaleId,it.vid]).filter(Boolean).map(String),
    ...obBudgetTreatmentSaleIds(p,o),
    ...(o.recebimentoSaleId?[String(o.recebimentoSaleId)]:[])
  ]);
  const lookup=context?context.lookup:(typeof ovBudgetLookup==='function'?ovBudgetLookup():null);
  return (context?.sales||db.vd).filter(v=>{
    if(String(v.pid)!==String(p.id))return false;
    if(ids.has(String(v.id))||String(v.budgetId||'')===String(o.id))return true;
    const ref=lookup&&typeof ovBudgetRefForSale==='function'?ovBudgetRefForSale(v,lookup):null;
    return Boolean(ref&&String(ref.patient.id)===String(p.id)&&String(ref.budget.id)===String(o.id));
  });
}
function obBudgetLegacyReceipts(p,o,context){
  return obLinkedSales(p,o,context).filter(v=>!v.budgetReceiptOnly).flatMap(v=>(v.pg||[]).map(receipt=>({
    ...receipt,source:'legacy',procedure:v.proc||'Procedimento'
  })));
}
function obBudgetReceipts(p,o,context){
  const sales=(context?.sales||db.vd||[]).filter(v=>v.budgetReceiptOnly&&String(v.pid)===String(p.id)&&
    (String(v.id)===String(o.recebimentoSaleId||'')||String(v.budgetId)===String(o.id)));
  const stored=sales.flatMap(sale=>(sale.pg||[]).map(receipt=>({...receipt,source:'budget'})));
  const signature=receipt=>[receipt.data||'',num(receipt.valor),String(receipt.forma||''),num(receipt.taxaValor)].join('|');
  const ids=new Set(stored.map(receipt=>String(receipt.id||'')).filter(Boolean));
  const signatures=new Set(stored.map(signature));
  const direct=(Array.isArray(o.recebimentos)?o.recebimentos:[]).filter(receipt=>
    !(receipt.id&&ids.has(String(receipt.id)))&&!signatures.has(signature(receipt))
  ).map(receipt=>({...receipt,source:'budget-legacy'}));
  return [...stored,...direct];
}
function obBudgetReceived(p,o,context){
  const legacy=obBudgetLegacyReceipts(p,o,context).reduce((sum,receipt)=>sum+num(receipt.valor),0);
  const current=obBudgetReceipts(p,o,context).reduce((sum,receipt)=>sum+num(receipt.valor),0);
  return r2(legacy+current);
}
function obBudgetBalance(p,o,context){
  return r2(Math.max(0,total(o)-obBudgetReceived(p,o,context)));
}
function obAppendBudgetReceipt(p,o,amount,method,date,override){
  const value=r2(Number(amount));
  if(!o||!(value>0)||value>obBudgetBalance(p,o)+0.005)return false;
  if(!date||!method)return false;
  let sale=(db.vd||[]).find(v=>v.budgetReceiptOnly&&String(v.pid)===String(p.id)&&
    (String(v.id)===String(o.recebimentoSaleId||'')||String(v.budgetId)===String(o.id)));
  if(!sale){
    sale={id:uid(),pid:p.id,budgetId:o.id,budgetReceiptOnly:true,dt:'',proc:'Recebimento de orçamento',valor:0,mat:0,lab:0,rep:0,data:date,pg:[]};
    db.vd.push(sale);
    o.recebimentoSaleId=sale.id;
  }
  sale.pg.push(ovFeeMake(value,method,date,null,override));
  return true;
}
function obReceiptHistoryHtml(p,o){
  const legacy=obBudgetLegacyReceipts(p,o);
  const current=obBudgetReceipts(p,o);
  const receipts=[...current,...legacy].sort((a,b)=>String(b.data).localeCompare(String(a.data)));
  if(!receipts.length)return '<section class="ob-pay"><p class="note">Nenhum recebimento registrado neste orçamento.</p></section>';
  const rows=receipts.map(receipt=>`<li><strong>${esc(receipt.forma||'Forma não informada')} · ${brl(receipt.valor)}</strong><span class="note"> · ${esc(fd(receipt.data))} · ${receipt.source==='budget'||receipt.source==='budget-legacy'?'Recebimento do orçamento':'Registro antigo · '+esc(receipt.procedure)}</span></li>`).join('');
  return `<section class="ob-pay"><h4>Histórico financeiro deste orçamento</h4><ul>${rows}</ul><div class="tot"><span>Total recebido</span><strong>${brl(obBudgetReceived(p,o))}</strong></div><div class="tot"><span>Saldo do orçamento</span><strong>${brl(obBudgetBalance(p,o))}</strong></div></section>`;
}
function obFullPaymentHtml(o,amount,dateField){
  const methods=nxPayMethods(nxPayPlan(o));
  const additional=methods.find(method=>!OV_FEE_FORMS.includes(method));
  return `<details>
    <summary>Quitar saldo em uma única forma</summary>
    <div class="row"><label>Forma realmente utilizada<select data-ob-full-method><option value="">Selecione</option>${ovFeeOptions()}${additional?`<option>${esc(additional)}</option>`:''}</select></label></div>
    <p>Saldo a receber: <strong>${brl(amount)}</strong></p>
    <button type="button" data-act="obfull" data-o="${esc(o.id)}" data-date-field="${dateField}" data-amount="${amount}">Confirmar quitação de ${brl(amount)}</button>
  </details>`;
}
function obAllHtml(p,o){
  if(o.status!=='Aprovado'||!o.itens.length)return '';
  const received=obBudgetReceived(p,o),due=obBudgetBalance(p,o),budgetTotal=total(o);
  if(due<=0.005)return `<section class="ob-all ob-pay"><div class="tot"><strong>Orçamento quitado</strong><strong>${brl(budgetTotal)}</strong></div><p class="note">Total recebido: ${brl(received)}. Não há saldo pendente.</p></section>`;
  if(view.obxAll!==o.id)return `<section class="ob-all ob-pay"><h4>Recebimento do orçamento</h4><div class="tot"><span>Total do orçamento</span><strong>${brl(budgetTotal)}</strong></div><div class="tot"><span>Já recebido</span><strong>${brl(received)}</strong></div><div class="tot"><span>Saldo em aberto</span><strong>${brl(due)}</strong></div><button class="sm" style="width:100%;margin-top:8px" data-act="oball" data-o="${esc(o.id)}">Registrar recebimento</button><p class="note">Aqui você registra o valor que entrou no caixa. Pode ser pagamento parcial ou quitação total.</p></section>`;
  return `<section class="ob-all ob-pay"><h4>Registrar recebimento</h4>
    <div class="tot"><span>Saldo em aberto</span><strong>${brl(due)}</strong></div>
    <div class="row" style="align-items:flex-end">
      <div><label for="obrValor">Valor recebido (R$)</label><input id="obrValor" inputmode="decimal" value="${due.toFixed(2).replace('.',',')}" placeholder="0,00"></div>
      <div><label for="obrForma">Forma de pagamento</label><select id="obrForma">${ovFeeOptions()}</select></div>
    </div>
    <label for="obrData">Data em que recebeu</label><input id="obrData" type="date" value="${tdy()}" required>
    <p class="note">Digite o valor que recebeu. Se for menor que o saldo, a baixa será parcial. Se for igual ao saldo, o orçamento será quitado.</p>
    <div class="row" style="margin-top:10px"><button data-act="oballconf" data-o="${esc(o.id)}" style="flex:1">Confirmar recebimento</button><button class="ghost" data-act="obcancel" style="flex:none">Cancelar</button></div>
  </section>`;
}
function obCollectHtml(p,o){return ''}
function obCalc(it,v){return it.dt&&v>0?comCalc(it.dt,it.proc||'',v,qOf(it)).rep:0}
function obPanel(o,it,i){
  const p=db.p.find(patient=>(patient.orcs||[]).some(budget=>String(budget.id)===String(o.id)));
  if(!p)return '';
  const linked=it.paymentSaleId||it.vid;
  if(linked){
    const sale=db.vd.find(x=>String(x.id)===String(linked));
    if(!sale)return '';
    return `<div class="ob-st"><span class="badge">Item do orçamento</span><span class="note" style="margin:0">Recebimentos são controlados exclusivamente no orçamento. Este item não possui baixa financeira individual.</span></div>`;
  }
  return `<div class="ob-st"><span class="badge stt-wr">Vinculado ao orçamento</span><span class="note" style="margin:0">Acompanhe os pagamentos e o saldo no painel financeiro do orçamento.</span></div>`;
}
function obCalc(it,v){return it.dt&&v>0?comCalc(it.dt,it.proc||'',v,qOf(it)).rep:0}
function obPanel(o,it,i){
  return o.status==='Aprovado'
    ? `<div class="ob-st"><span class="badge stt-wr">Vinculado ao orçamento</span><span class="note" style="margin:0">A baixa financeira é feita no orçamento. Este procedimento não recebe pagamento individual.</span></div>`
    : '';
}
function itemHtml(o,it,i){
  const base=`data-o="${esc(o.id)}" data-i="${i}"`;
  const patient=db.p.find(person=>(person.orcs||[]).some(budget=>String(budget.id)===String(o.id)));
  const requiresLab=typeof window.NexoLabRequiresItem==='function'?window.NexoLabRequiresItem(it):it.labRequired===true;
  const labStatus=it.labSentAt?'<span class="badge stt-ok" style="flex:none">Encaminhado ao laboratório</span>':(o.status==='Aprovado'&&requiresLab?'<span class="badge stt-wr" style="flex:none">Pendente de encaminhamento</span>':'');
  const labControls=`<div class="row" style="align-items:center;justify-content:space-between;gap:8px;margin:8px 0"><label class="chk" style="margin:0"><input type="checkbox" ${base} data-budget-lab="1"${requiresLab?' checked':''}> Exige trabalho laboratorial</label><span>${labStatus}</span>${o.status==='Aprovado'?`<button type="button" class="ghost sm" data-lab-budget-add="1" data-pid="${esc(patient?.id||'')}" data-o="${esc(o.id)}" data-i="${i}">Enviar ao laboratório</button>`:''}</div>`;
  return `<div class="oitem"><div class="oitem-h"><span class="oitem-n">Item ${i+1}</span></div><div class="it"><div class="ov-procedure-search"><input placeholder="Procedimento" aria-label="Procedimento" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="ov-proc-${esc(o.id)}-${i}" autocomplete="off" ${base} data-f="proc" value="${esc(it.proc)}"><div id="ov-proc-${esc(o.id)}-${i}" class="ag-sug" role="listbox" aria-label="Procedimentos" hidden></div></div><input placeholder="Dente" inputmode="numeric" ${base} data-f="dente" value="${esc(it.dente)}"><input placeholder="R$" inputmode="decimal" ${base} data-f="valor" value="${esc(it.valor)}"><button class="danger sm" aria-label="Remover item" data-act="rmi" data-o="${esc(o.id)}" data-i="${i}">×</button></div>
  <input style="margin-bottom:6px" placeholder="O que precisa ser feito (aparece na impressão)" ${base} data-f="obs" value="${esc(it.obs||'')}">
  <div class="row" style="margin-bottom:4px"><select ${base} data-f="dt" aria-label="Dentista que vai executar">${dentOpts(it.dt,'Dentista a definir')}</select>${it.vid||it.paymentSaleId?'<span class="badge" style="flex:none">Financeiro lançado</span>':(o.status==='Aprovado'?'<span class="badge stt-wr" style="flex:none">Aguardando baixa conjunta</span>':'')}</div>
  ${labControls}
  ${qOf(it)>1?(()=>{const m=itMult(it);return `<div class="note" style="margin:0 0 6px">${brl(m.u)} × ${m.q} dentes = ${brl(m.t)}</div>`})():''}
  <div class="note oitem-last" data-cpi="${o.id}:${i}">${esc(cpText(o,it))}</div></div>`;
}
function budgetProcedureOptions(input){
  const list=input.nextElementSibling;
  const query=agNorm(input.value);
  const names=[...new Set(db.pr.map(item=>item.nome).filter(Boolean))];
  const matches=query?names.filter(name=>agNorm(name).includes(query)).slice(0,8):[];
  list.innerHTML=matches.map((name,index)=>`<div id="${esc(list.id)}-${index}" class="ag-sug-i" role="option" aria-selected="false">${esc(name)}</div>`).join('');
  list.hidden=!matches.length;
  input.setAttribute('aria-expanded',String(!list.hidden));
  input.removeAttribute('aria-activedescendant');
}
function closeBudgetProcedureOptions(input){
  input.nextElementSibling.hidden=true;
  input.setAttribute('aria-expanded','false');
  input.removeAttribute('aria-activedescendant');
}
function chooseBudgetProcedure(input,option){
  input.value=option.textContent;
  input.dispatchEvent(new CustomEvent('input',{bubbles:true,detail:{selectedProcedure:true}}));
  closeBudgetProcedureOptions(input);
}
document.addEventListener('input',event=>{
  if(event.target.matches('.ov-procedure-search input'))budgetProcedureOptions(event.target);
});
document.addEventListener('focusout',event=>{
  if(event.target.matches('.ov-procedure-search input'))closeBudgetProcedureOptions(event.target);
});
document.addEventListener('pointerdown',event=>{
  if(event.target.closest('.ov-procedure-search [role="option"]'))event.preventDefault();
});
document.addEventListener('click',event=>{
  const option=event.target.closest('.ov-procedure-search [role="option"]');
  if(option)chooseBudgetProcedure(option.parentElement.previousElementSibling,option);
});
document.addEventListener('keydown',event=>{
  const input=event.target;
  if(!input.matches('.ov-procedure-search input')||event.isComposing)return;
  const list=input.nextElementSibling;
  if(event.key==='ArrowDown'&&list.hidden)budgetProcedureOptions(input);
  if(list.hidden)return;
  const options=Array.from(list.children);
  const selected=options.findIndex(option=>option.getAttribute('aria-selected')==='true');
  if(event.key==='Escape'||(event.key==='Enter'&&selected>=0)){
    event.preventDefault();
    if(event.key==='Enter')chooseBudgetProcedure(input,options[selected]);
    else closeBudgetProcedureOptions(input);
  }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    event.preventDefault();
    const next=event.key==='ArrowDown'?Math.min(selected+1,options.length-1):Math.max(selected-1,0);
    if(selected>=0)options[selected].setAttribute('aria-selected','false');
    options[next].setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',options[next].id);
    options[next].scrollIntoView({block:'nearest'});
  }
});
function nxPayPlan(o){
 if(o.paymentPlan)return {...o.paymentPlan,restante:Math.max(0,r2(total(o)-num(o.paymentPlan.entrada)))};
 const raw=String(o.cond||'');const m=raw.match(/^Entrada: R\$ ([\d.,]+) \(([^)]+)\); Restante: R\$ ([\d.,]+) \(([^)]+)\)(?: em (\d+)x de R\$ ([\d.,]+))?$/);
 return m?{entrada:m[1],formaEntrada:m[2],restante:m[3],formaSaldo:m[4],parcelas:m[5]||'1'}:{entrada:'',formaEntrada:'PIX',formaSaldo:'Cartão de crédito',parcelas:'1'};
}
function nxPayMethods(plan){
  const remainder=plan.formaSaldo==='Cartão de crédito'?plan.formaSaldo+' '+plan.parcelas+'x':plan.formaSaldo;
  return [ovFeeMethod(plan.formaEntrada),ovFeeMethod(remainder)];
}
function nxPayHtml(o){
 const a=nxPayPlan(o),opts=(v)=>['PIX','Dinheiro','Cartão de crédito','Cartão de débito','Transferência','Boleto','Outro'].map(x=>`<option${x===v?' selected':''}>${x}</option>`).join('');
 return `<div class="nx-payplan" data-nxplan="${esc(o.id)}" style="border:1px solid #ddd;border-radius:10px;padding:14px;margin:12px 0;background:#fff"><strong>Planejamento de pagamento</strong><p class="note" style="margin:4px 0 10px">Defina a entrada e como será pago o restante. Isto não registra recebimento no caixa.</p><div class="row" style="flex-wrap:wrap;gap:10px"><div><label>Entrada (R$)</label><input data-nxp="entrada" inputmode="decimal" placeholder="0,00" value="${esc(a.entrada)}"></div><div><label>Forma da entrada</label><select data-nxp="formaEntrada">${opts(a.formaEntrada)}</select></div></div><div class="row" style="flex-wrap:wrap;gap:10px"><div><label>Pagamento do restante</label><select data-nxp="formaSaldo">${opts(a.formaSaldo)}</select></div><div><label>Quantidade de parcelas</label><input data-nxp="parcelas" type="number" min="1" max="60" value="${esc(a.parcelas)}"></div></div><div data-nxres style="font-weight:600;margin-top:10px" aria-live="polite"></div></div>`;
}
function orcHtml(o,p){
  const open=!!(view.orcOpen&&view.orcOpen[o.id]),nIt=o.itens.length,stc=o.status==='Aprovado'?'stt-ok':o.status==='Pendente'?'stt-wr':'';
  const head=`<button type="button" class="orc-h" data-act="otoggle" data-o="${esc(o.id)}" aria-expanded="${open}"><span class="orc-chev" aria-hidden="true">${open?'▾':'▸'}</span><span class="orc-t"><strong data-budget-date-summary>${esc(o.data)}</strong><small>${nIt} ${nIt===1?'item':'itens'} · toque para ${open?'recolher':'abrir'}</small></span><span class="badge ${stc}" style="flex:none">${esc(o.status==='Pendente'?'Proposta':o.status==='Recusado'?'Perdida':o.status)}</span><strong class="orc-tot" data-ototal>${brl(total(o))}</strong></button>`;
  return `<div class="card orc-card" data-oid="${esc(o.id)}">${head}${open?`<div class="orc-body"><div class="row" style="margin-bottom:10px;align-items:flex-end"><label style="flex:1;margin:0">Data do orçamento<input type="date" data-budget-date="${esc(o.id)}" value="${esc(brToIso(o.data)||o.data||'')}" required></label><select style="flex:1;min-width:0;min-height:42px" data-o="${esc(o.id)}" data-f="status" aria-label="Situação do orçamento">${[['Pendente','Proposta'],['Aprovado','Aprovado'],['Recusado','Perdida']].map(([s,label])=>`<option value="${s}"${o.status===s?' selected':''}>${label}</option>`).join('')}</select></div>
  ${obUndoHtml(o)}${obAllHtml(p,o)}${o.itens.map((it,i)=>itemHtml(o,it,i)).join('')}${obCollectHtml(p,o)}${obReceiptHistoryHtml(p,o)}
  <div class="row" style="margin-top:8px"><button class="ghost sm" data-act="addi" data-o="${esc(o.id)}">Adicionar item</button></div>
  <div class="row" style="align-items:flex-start"><div><label>Desconto (R$)</label><input data-o="${esc(o.id)}" data-f="desc" inputmode="decimal" value="${esc(o.desc)}"></div><div><label>Válido até</label><input type="date" data-o="${esc(o.id)}" data-f="val" value="${esc(o.val)}"></div></div>
  ${nxPayHtml(o)}${budgetBillingHtml(o)}<label>Condições de pagamento (editável)</label><input data-o="${esc(o.id)}" data-f="cond" placeholder="Ex.: entrada + 3x no cartão" value="${esc(o.cond)}">
  <div data-sum>${orcSum(o)}</div>
  <div class="row" style="margin-top:12px;flex-wrap:wrap"><button type="button" class="sm" data-act="orcsave" data-o="${esc(o.id)}">Salvar orçamento</button><button type="button" class="ghost sm" data-act="orccollapse" data-o="${esc(o.id)}">Recolher orçamento ↑</button><button class="ghost sm" data-act="copy" data-o="${esc(o.id)}">Copiar texto</button><button class="ghost sm" data-act="owa" data-o="${esc(o.id)}">WhatsApp</button><button class="sm" data-act="pdf" data-o="${esc(o.id)}">Baixar PDF</button><button class="ghost sm" data-act="print" data-o="${esc(o.id)}">Imprimir</button><button class="danger sm" data-act="rmorc" data-o="${esc(o.id)}">${delArm==='orc:'+o.id?'Confirmar exclusão':'Excluir orçamento / proposta'}</button></div></div>`:''}</div>`;
}
const prList=()=>`<datalist id="prl">${db.pr.map(x=>`<option value="${esc(x.nome)}">`).join('')}</datalist>`;
function tratStatus(x){return x.status==='Concluído'?['Concluído','stt-ok']:x.status==='Cancelado'?['Cancelado','']:['Pendente','stt-wr'];}
function trTeeth(x){return String(x.dente||'').split(/[,;\s]+/).filter(Boolean)}
function trList(p){const f=view.trFlt||'';let l=p.trat||[];if(f==='none')l=l.filter(x=>!x.oid);else if(f)l=l.filter(x=>x.oid===f);return l}
function trStatusMap(l){const m={};l.forEach(x=>{if(x.status==='Cancelado')return;trTeeth(x).forEach(n=>{const s=m[n]=m[n]||{};if(x.status==='Concluído')s.d=1;else s.p=1})});return m}
const trColor=s=>!s?'':(s.d&&s.p)?'#FFB56B':s.d?'#E8741A':'#BDBDBD';
const TP={
  inc:{r:'M10 31Q10 14 15 3Q20 14 20 31',c:'M7 31H23Q25 46 21 56Q15 59 9 56Q5 46 7 31Z'},
  can:{r:'M10 31Q11 14 15 1Q19 14 20 31',c:'M7 31H23Q25 44 15 58Q5 44 7 31Z'},
  pre:{r:'M9 31Q9 14 12 5Q15 12 15 22Q15 12 18 5Q21 14 21 31',c:'M5 31H25Q27 46 21 55Q15 58 9 55Q3 46 5 31Z'},
  mol:{r:'M5 31Q3 14 7 3Q11 14 12 29Q15 20 18 29Q19 14 23 3Q27 14 25 31',c:'M3 31H27Q29 46 23 55Q15 59 7 55Q1 46 3 31Z'},
  mol2:{r:'M6 31Q4 12 8 3Q12 14 14 31M16 31Q18 14 22 3Q26 12 24 31',c:'M3 31H27Q29 46 23 55Q15 59 7 55Q1 46 3 31Z'}
};
// Odontograma: contornos e faces baseados no HTML de referência aprovado.
function toothBtn(n,dec,st,sel,up){
  const d=n%10;
  const type=dec?(d<=2?'inc':d===3?'can':'mol'):(d<=2?'inc':d===3?'can':d<=5?'pre':'mol');
  const T=TP[type==='mol'&&!up?'mol2':type];
  const col=trColor(st);
  const cr=`<svg width="30" height="60" viewBox="0 0 30 60" aria-hidden="true" style="display:block;width:100%;max-width:48px;height:auto;overflow:visible"><g ${up?'':'transform="translate(0,60) scale(1,-1)"'} stroke="${col||'#929292'}" stroke-width="1.2" stroke-linejoin="round"><path d="${T.r}" fill="none"/><path d="${T.c}" fill="${col||'#fff'}"/></g></svg>`;
  const mr=[1,4,5,8].includes(Math.floor(n/10)),top=up?'V':'L',bot=up?'L':'V',left=mr?'D':'M',right=mr?'M':'D';
  const faces=[[top,'2,2 28,2 21,9 9,9'],[bot,'2,28 28,28 21,21 9,21'],[left,'2,2 9,9 9,21 2,28'],[right,'28,2 21,9 21,21 28,28'],['O','9,9 21,9 21,21 9,21']];
  const occ=`<svg width="30" height="30" viewBox="0 0 30 30" aria-label="Faces do dente ${n}" style="display:block;width:100%;max-width:48px;height:auto">${faces.map(([face,points])=>`<polygon points="${points}" fill="${sel?'#666':col||'#fff'}" stroke="#929292" stroke-width="1"><title>${n} ${face}</title></polygon>`).join('')}</svg>`;
  const num=`<span style="color:#999;font-size:13px;line-height:19px">${n}</span>`;
  return `<button type="button" data-act="ttsel" data-n="${n}" aria-label="Dente ${n}" aria-pressed="${!!sel}" style="border:0;background:transparent;color:inherit;display:flex;flex-direction:column;align-items:center;justify-content:center;flex:1 1 0;min-width:0;width:auto;padding:0;cursor:pointer;gap:0;outline-offset:2px">${up?num+cr+occ:occ+cr+num}</button>`;
}
function odxHtml(p,l){
  const dec=(view.dent||'perm')==='dec',A=ARC[dec?'dec':'perm'],st=trStatusMap(l),sel=new Set((view.trSel||[]).map(String));
  // As duas metades ocupam a largura disponível; cada dente recebe a mesma fração.
  // Mantém a rolagem horizontal em telas estreitas sem deformar os SVGs.
  const half=(qd,up,right)=>`<div style="display:flex;flex:1 1 50%;min-width:0;gap:3px;padding:${right?'0 0 0 8px':'0 8px 0 0'};${right?'border-left:1px solid #555':''}">${qd[1].map(n=>toothBtn(n,dec,st[String(n)],sel.has(String(n)),up)).join('')}</div>`;
  return `<div style="width:100%;overflow-x:auto;padding:8px 0"><div style="width:100%;min-width:680px"><div style="display:flex;width:100%;justify-content:space-between">${half(A[0],true,false)}${half(A[1],true,true)}</div><div style="border-top:1px solid #555;margin:6px 3%"></div><div style="display:flex;width:100%;justify-content:space-between">${half(A[2],false,false)}${half(A[3],false,true)}</div></div></div>`;
}
function trChips(){
  const s=(view.trSel||[]).slice().sort((a,b)=>a-b);
  return s.length?'<span class="note" style="margin:0">Dentes selecionados:</span> '+s.map(n=>`<span class="badge stt-wr">${n}</span>`).join(' '):'<span class="note" style="margin:0">Toque nos dentes para escolher. Sem dente marcado, o tratamento é geral.</span>';
}


document.addEventListener('change',event=>{
  const select=event.target;
  if(select.id!=='evn'||!select.value)return;
  if(!selectEvolutionTooth(select.value))return;
  document.querySelector('iframe[title="Odontograma anatômico"]')?.contentWindow.postMessage(
    {type:'nexodent:odontograma:tooth',tooth:select.value},location.origin);
});
