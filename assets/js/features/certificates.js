/* ===== Atestado ===== */
function docDtDef(){const id=(db.cl||{}).docDent;return id&&db.dt.some(d=>d.id===id&&d.ativo!==false)?id:(defDt()||'')}
function atAfastamento(st){
  const dias=Number(st.dias);
  if(st.tipo==='comparecimento'||!Number.isSafeInteger(dias)||dias<1)return '';
  const retorno=new Date(st.data+'T00:00:00Z');
  retorno.setUTCDate(retorno.getUTCDate()+dias);
  if(!Number.isFinite(retorno.getTime())||retorno.getUTCFullYear()>9999)return '';
  return 'Afastamento de '+dias+(dias===1?' dia corrido':' dias corridos')+', a partir de '+fd(st.data)+
    '. Retorno às atividades em '+fd(retorno.toISOString().slice(0,10))+'.';
}
function atFill(p,st){
  const cl=Object.assign({},CL_DEF,db.cl||{});
  if(st.tipo==='comparecimento'){
    const clinica=String(cl.nome||'').trim()||'[nome da clínica]';
    const inicio=st.inicio||'[horário de chegada]',fim=st.fim||'[horário de saída]';
    return 'Atesto, para os devidos fins, que '+p.nome+' compareceu à '+clinica+' para atendimento odontológico no dia '+fd(st.data)+', das '+inicio+' às '+fim+'.';
  }
  const modelo=String(cl.atTexto||AT_TXT_DEF),n=Number(st.dias),af=modelo!==AT_TXT_DEF&&n>0?', necessitando de afastamento de suas atividades por '+n+(n===1?' dia':' dias'):'';
  return modelo.replace(/\{paciente\}/g,p.nome||'').replace(/\{cpf\}/g,p.cpf||'não informado').replace(/\{data\}/g,fd(st.data)).replace(/\{dias\}/g,n>0?String(n):'').replace(/\{afastamento\}/g,af);
}
function atState(p){
  if(!view.at||view.at.pid!==p.id){
    const cl=Object.assign({},CL_DEF,db.cl||{});
    const base={dt:docDtDef(),data:tdy(),texto:'',edited:false};
    view.at={pid:p.id,tipo:'odontologico',rascunhos:{
      odontologico:{...base,tipo:'odontologico',dias:String(cl.atDias||'')},
      comparecimento:{...base,tipo:'comparecimento',inicio:'',fim:''}
    }};
  }
  return view.at.rascunhos[view.at.tipo];
}
function atLocalData(cl,emissao){
  const cidade=String(cl.rxCidade||'').trim()||String(cl.end||'').split(',').pop().trim();
  const data=new Date(emissao+'T12:00:00').toLocaleDateString('pt-BR',{day:'numeric',month:'long',year:'numeric'});
  return (cidade?cidade+', ':'')+data+'.';
}
function atCro(dentista,comparecimento){
  const cro=String(dentista?.cro||'').trim();
  if(!cro)return '';
  if(cro.toUpperCase().startsWith('CRO'))return cro;
  return (comparecimento?(/^([A-Z]{2})(?![A-Z])/i.test(cro)?'CRO-':'CRO '):'CRO: ')+cro;
}
function atHtml(p){
  const st=atState(p);if(!st.edited)st.texto=atFill(p,st);
  const comparecimento=st.tipo==='comparecimento';
  const cl=Object.assign({},CL_DEF,db.cl||{}),dd=db.dt.find(d=>d.id===st.dt);
  return `<section class="card rx-card"><h2>Atestado</h2>
  <label for="atTipo">Tipo de atestado</label><select id="atTipo"><option value="odontologico"${comparecimento?'':' selected'}>Atestado odontológico</option><option value="comparecimento"${comparecimento?' selected':''}>Atestado de comparecimento</option></select>
  <p class="sub">${comparecimento?'Informe a data e o período em que o paciente esteve na clínica.':'Nome, CPF, data e dentista entram automaticamente. O texto padrão é definido em Configurações.'}</p>
  <div class="row" style="align-items:flex-start"><div><label for="atDent">Dentista</label><select id="atDent">${dentOpts(st.dt,'Sem dentista')}</select></div><div><label for="atData">${comparecimento?'Data do comparecimento':'Data'}</label><input id="atData" type="date" value="${esc(st.data)}"></div>${comparecimento?`<div><label for="atInicio">Chegada</label><input id="atInicio" type="time" value="${esc(st.inicio)}" required></div><div><label for="atFim">Saída</label><input id="atFim" type="time" value="${esc(st.fim)}" required></div>`:`<div><label for="atDias">Dias de afastamento</label><input id="atDias" inputmode="numeric" value="${esc(st.dias)}" placeholder="0"></div>`}</div>
  ${comparecimento?'<h3>ATESTADO DE COMPARECIMENTO</h3>':''}
  <label for="atTexto">Texto do atestado - pode editar</label><textarea id="atTexto" rows="6" spellcheck="false">${esc(st.texto)}</textarea>
  ${comparecimento?'':`<p id="atAfastamento" aria-live="polite">${esc(atAfastamento(st))}</p>`}
  ${comparecimento?`<p>${esc(atLocalData(cl,tdy()))}</p><p><strong>${esc(dd?.nome||'[Nome do(a) cirurgião(ã)-dentista]')}</strong><br>${esc(atCro(dd,true)||'[CRO-UF e número]')}<br>Assinatura do(a) profissional</p>`:''}
  ${dentistStampControls(dd)}
  ${st.edited?'<button class="ghost sm" data-act="atreset" style="margin-top:8px">Voltar ao texto padrão</button>':''}
  <div class="row" style="margin-top:12px;flex-wrap:wrap"><button class="sm" data-act="atsign">✍ Assinar documento</button><button class="ghost sm" data-act="aticp">🔐 Preparar para ICP-Brasil</button><button class="sm" data-act="atpdf">Baixar PDF</button><button class="ghost sm" data-act="atprint">Abrir para imprimir</button><button class="ghost sm" data-act="atsave">Salvar no prontuário</button></div></section>`;
}
async function atDoc(p,{assinaturaPredefinida=true}={}){
  const st={...atState(p)},comparecimento=st.tipo==='comparecimento';
  if(comparecimento&&(!st.inicio||!st.fim||st.inicio>st.fim)){
    toast('Informe os horários de chegada e saída em ordem.',3500);return null;
  }
  const afastamento=atAfastamento(st);
  if(!comparecimento&&Number(st.dias)>0&&!afastamento){
    toast('Revise a quantidade de dias de afastamento e a data selecionada.',3500);return null;
  }
  if(!st.edited)st.texto=atFill(p,st);
  const emissao=comparecimento?tdy():st.data;
  if(!(await ensureJsPDF())){toast('Não foi possível carregar o gerador de PDF. Verifique a conexão e tente novamente.',3500);return null}
  const cl=Object.assign({},CL_DEF,db.cl||{}),dd=db.dt.find(d=>d.id===st.dt);
  const {jsPDF}=window.jspdf,doc=new jsPDF({unit:'mm',format:'a4'});
  const S=v=>String(v==null?'':v).replace(/[−–—]/g,'-').replace(/[^\u0000-\u00FF]/g,'?');
  const ORG=[217,106,0],L=15,R=195,W=R-L,MAXY=278;
  let y=12;
  const font=(sy,z,col)=>{doc.setFont('helvetica',sy);doc.setFontSize(z);doc.setTextColor(...(col||[17,17,17]))};
  const ensure=h=>{if(y+h>MAXY){doc.addPage();y=16;return true}return false};
  pdfLogo(doc,L,y);
  let iy=y+5;font('bold',13);doc.text(S(cl.nome),L+35,iy);iy+=5;font('normal',9);
  [cl.end,[cl.email,cl.tel].filter(Boolean).join(' / '),cl.cnpj&&('CNPJ '+cl.cnpj)].filter(Boolean).forEach(t=>{doc.text(S(t),L+35,iy);iy+=4});
  y+=24;doc.setDrawColor(230,230,230);doc.setLineWidth(.25);doc.line(L,y,R,y);
  y+=16;font('bold',18,ORG);doc.text(S(comparecimento?'ATESTADO DE COMPARECIMENTO':(cl.atTitulo||'ATESTADO ODONTOLÓGICO')),105,y,{align:'center'});
  y+=20;font('normal',12);
  [st.texto,afastamento].filter(Boolean).join('\n\n').replace(/\r/g,'').split('\n').forEach(raw=>{
    if(!raw.trim()){y+=4;return}
    const t=doc.splitTextToSize(S(raw.trim()),W);ensure(t.length*7+2);t.forEach(x=>{doc.text(x,L,y);y+=7});y+=2;
  });
  ensure(64);y+=14;font('normal',11);doc.text(S(atLocalData(cl,emissao)),L,y);
  y+=24;doc.setDrawColor(60,60,60);doc.setLineWidth(.3);doc.line(105-40,y,105+40,y);
  const carimbo=dentistStampPdf(doc,dd,y+2);
  const assinatura={
    pagina:doc.getNumberOfPages(),x:75,
    y:carimbo?carimbo.top+Math.min(8,carimbo.height*.45)-18:y-17,
    w:60,h:carimbo?18:17
  };
  if(carimbo)y+=23;
  else{
    y+=5;font('bold',10.5);doc.text(S(dd?dd.nome:cl.nome),105,y,{align:'center'});
    const cro=atCro(dd,comparecimento);
    if(cro){y+=5;font('normal',10);doc.text(S(cro),105,y,{align:'center'})}
    if(comparecimento){y+=5;font('normal',10);doc.text(S('Assinatura do(a) profissional'),105,y,{align:'center'})}
  }
  if(assinaturaPredefinida&&dentistSignaturePdf(doc,dd,assinatura)){
    ensure(8);y+=8;font('normal',8,[90,90,90]);
    doc.text('Imagem de assinatura cadastrada',105,y,{align:'center'});
  }
  if(String(cl.atRodape||'').trim()){y+=12;font('normal',9.5,[90,90,90]);doc.splitTextToSize(S(cl.atRodape),W).forEach(x=>{ensure(5);doc.text(x,L,y);y+=4.6})}
  const nome=S(p.nome).replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'_')||'paciente';
  const categoria=comparecimento?'Atestado de comparecimento':'Atestado';
  return {doc,categoria,assinatura,fname:(comparecimento?'Atestado_de_comparecimento_':'Atestado_')+nome+'.pdf'};
}
document.addEventListener('input',e=>{
  const t=e.target;
  if(!['atTexto','atInicio','atFim','atDias'].includes(t.id))return;
  const p=cur();if(!p||view.at?.pid!==p.id)return;
  const st=atState(p);
  if(t.id==='atTexto'){st.texto=t.value;st.edited=true;return}
  if(t.id==='atDias'){
    st.dias=t.value=t.value.replace(/\D/g,'');
    document.getElementById('atAfastamento').textContent=atAfastamento(st);
  }else{
    if(st.tipo!=='comparecimento')return;
    st[t.id==='atInicio'?'inicio':'fim']=t.value;
  }
  if(!st.edited)document.getElementById('atTexto').value=st.texto=atFill(p,st);
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(!['atTipo','atDent','atData'].includes(t.id))return;
  const p=cur();if(!p||view.at?.pid!==p.id)return;
  const st=atState(p);
  if(t.id==='atTipo'){
    if(Object.hasOwn(view.at.rascunhos,t.value))view.at.tipo=t.value;
  }else if(t.id==='atDent')st.dt=t.value;
  else{
    st.data=t.value||tdy();
    t.value=st.data;
    const resumo=document.getElementById('atAfastamento');
    if(resumo)resumo.textContent=atAfastamento(st);
    if(!st.edited)document.getElementById('atTexto').value=st.texto=atFill(p,st);
    return;
  }
  render();
});
const patientAttachmentGroups = [
  ['Radiografias', /radiograf/i],
  ['Fotografias clínicas', /imagem cl[ií]nica|fotograf/i],
  ['Receituários e atestados', /receitu[aá]rio|atestado/i],
  ['Laudos, Termos e Autorizações', /exame|laudo|relat[oó]rio|tomograf|termo|autoriza|consent/i],
  ['Outros documentos', /./]
];
function patientAttachmentGroup(category){
  return patientAttachmentGroups.find(([,pattern])=>pattern.test(String(category||'Outros')))?.[0]||'Outros documentos';
}
function tabArquivos(p,renderAttachments){
  const arq=Array.isArray(p.arquivos)?p.arquivos:[];
  const signed=arq.filter(f=>f && (f.assinaturaTipo || /^documento assinado\b/i.test(String(f.categoria||''))));
  const fold=(title,body,count,action)=>{
    const current=typeof document==='undefined'?null:Array.from(document.querySelectorAll('.ov-doc-fold[data-doc-patient]')).find(el=>el.dataset.docPatient===String(p.id)&&el.dataset.docFold===title);
    const expanded=current?.open===true;
    const icons={'Receituários e Atestados':'▤','Laudos, Termos e Autorizações':'✎','Receituário':'▤','Atestado':'▣','Adicionar arquivos':'＋','Radiografias':'◉','Fotografias clínicas':'▧','Laudos e exames':'▤','Termos e autorizações':'✎','Receituários e atestados':'▤','Outros documentos':'▦','Histórico de documentos com assinatura':'◷'};
    return `<details class="ov-doc-fold${action?' nexo-doc-action':''}" data-doc-patient="${esc(String(p.id))}" data-doc-fold="${esc(title)}"${expanded?' open':''}><summary><span class="ov-doc-icon" aria-hidden="true">${icons[title]||'▤'}</span><span class="ov-doc-title">${title}</span>${action?`<span class="nexo-doc-action-label">${action}</span>`:''}${count==null?'':`<span class="ov-doc-count">${count} ${count===1?'arquivo':'arquivos'}</span>`}<span class="ov-doc-chevron" aria-hidden="true">⌄</span></summary><div class="ov-doc-fold-body">${body}</div></details>`;
  };
  const history=`<p class="sub">Cópias arquivadas no prontuário. Assinatura desenhada não equivale a ICP-Brasil. O histórico abaixo não comprova identidade nem impede alterações no banco.</p>${signed.length?`<div style="overflow-x:auto"><table style="width:100%;text-align:left"><thead><tr><th>Documento</th><th>Profissional</th><th>Assinatura</th><th>Data</th><th>Integridade</th></tr></thead><tbody>${signed.map(f=>`<tr><td>${esc(f.nome||'Documento')}</td><td>${esc(f.dentistaNome||'Não informado')} ${esc(f.dentistaCro||'')}</td><td>${esc(f.assinaturaTipo||'Não verificada')}</td><td>${esc(f.assinadoEm||f.dataEnvio||'')}</td><td>${f.sha256?`<button type="button" class="ghost sm" data-act="verificarArquivoAssinado" data-id="${esc(String(f.id))}">Verificar SHA-256</button>`:'Sem hash registrado'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="note">Nenhum documento com assinatura identificado nos arquivos deste paciente.</p>'}`;
  const fileCard=f=>{
    // Dados de anexos podem vir de importações antigas. Não executar HTML/SVG ou URLs arbitrárias.
    const safe=/^data:(application\/pdf|image\/(?:png|jpeg|webp|gif))(?:;filename=[a-zA-Z0-9_.-]+)?;base64,[a-zA-Z0-9+/]+=*$/i.test(String(f.data||''));
    const url=safe?esc(f.data):null;
    const preview=url&&/^data:image\//i.test(f.data)?`<a href="${url}" target="_blank" rel="noopener"><img src="${url}" loading="lazy" alt="${esc(f.nome)}"></a>`:'<div class="ov-file-doc">PDF<br>▤</div>';
    return `<article class="ov-file-card"><div class="ov-file-preview">${preview}</div><div class="ov-file-name" title="${esc(f.nome)}">${esc(f.nome)}</div><div class="ov-file-meta">${esc(f.categoria||'Documento')} · ${esc(f.dataEnvio||'')}</div><div class="row" style="margin-top:8px">${url?`<a class="ghost sm ov-file-open" href="${url}" target="_blank" rel="noopener">Abrir</a>`:'<span class="note">Formato indisponível para abertura segura</span>'}<button class="danger sm" data-act="rmArquivo" data-id="${esc(String(f.id))}">Excluir</button></div></article>`;
  };
  const grouped=renderAttachments?renderAttachments(fold):patientAttachmentGroups.map(([title])=>{
    const files=arq.filter(file=>patientAttachmentGroup(file.categoria)===title);
    return fold(title,files.length?`<div class="ov-file-grid">${files.map(fileCard).join('')}</div>`:'<p class="note">Nenhum arquivo nesta categoria.</p>',files.length);
  }).join('');
  const upload=`<p class="sub">Anexe radiografias, atestados, exames e outros arquivos ao prontuário deste paciente.</p><label for="arqCategoria">Tipo de arquivo</label><select id="arqCategoria"><option>Radiografia</option><option>Atestado</option><option>Receituário</option><option>Imagem clínica</option><option>Exame</option><option>Outro documento</option></select><label for="arqFiles">Selecionar arquivos (imagem ou PDF)</label><input id="arqFiles" type="file" accept="image/*,application/pdf" multiple><p class="note" style="margin-top:6px">Para evitar que o navegador fique sem espaço, cada arquivo pode ter até 1,5 MB. Os anexos ficam salvos neste navegador; faça backups regularmente.</p>`;
  return `<section class="nexo-patient-docs" aria-labelledby="nexo-doc-title">
    <h2 id="nexo-doc-title"><span class="ov-doc-icon" aria-hidden="true">▤</span> Radiografias e documentos</h2>
    <div class="nexo-doc-actions">
      ${fold('Receituário',rxHtml(p),null,'Emitir receituário')}
      ${fold('Atestado',atHtml(p),null,'Emitir atestado')}
      <div id="nexo-signature-upload-slot"></div>
    </div>
    <section class="nexo-doc-library" aria-labelledby="nexo-doc-files-title">
      <h3 id="nexo-doc-files-title">Arquivos do paciente</h3>
      <div class="nexo-doc-upload">${fold('Adicionar arquivos',upload)}</div>
      <div class="nexo-doc-list">${grouped}</div>
    </section>
    ${fold('Histórico de documentos com assinatura',history,signed.length)}
  </section>`;
}

function patient(){
  const p=cur();if(!p){view.id=null;return home()}
  const t=view.tab;
  const initials=String(p.nome||'').trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>Array.from(part)[0]).join('').toLocaleUpperCase('pt-BR')||'P';
  return `<div class="nexo-patient-head"><div class="nexo-patient-actions"><button type="button" class="ghost sm" data-act="back">‹ Pacientes</button><button type="button" class="ghost sm" data-act="printficha" aria-label="Imprimir ficha completa">🖨 Imprimir ficha</button></div><div class="nexo-patient-profile"><span class="nexo-patient-avatar" aria-hidden="true">${esc(initials)}</span><div class="nexo-patient-identity"><p class="nexo-patient-eyebrow">Ficha do paciente</p><h1>${esc(p.nome)}${p.arq?' <span class="badge">arquivado</span>':''}</h1><p class="sub">${esc(pvFmtTel(p.tel)||'Sem telefone')}</p></div></div></div><button type="button" class="save-chip" id="saveStat" data-act="savebtn" title="Toque para salvar agora" aria-live="polite">${saveStatText(p)}</button>`+
  '<nav class="nexo-patient-tabbar" aria-label="Seções da ficha do paciente"><button type="button" class="nexo-patient-tab-arrow" data-patient-tabs-scroll="-1" aria-label="Abas anteriores" hidden>‹</button><div class="tabs nexo-patient-tabs" data-patient-tab-scroller data-patient-key="'+esc(p.id)+'">'+[['dados','Dados'],['anam','Anamnese'],['odo','Evolução'],['orc','Orçamentos'],['pag','Pagamentos'],['agd','Agendamentos'],['arquivos','Radiografias e documentos'],...((window.OralPatientAudit?.allowed())?[['auditoria','Histórico de alterações']]:[])].filter(x=>x[0]==='auditoria'||pmTabOk(x[0])).map(x=>`<button data-act="tab" data-t="${x[0]}" class="${t===x[0]?'on':''}"${t===x[0]?' aria-current="page"':''}><span>${x[1]}</span></button>`).join('')+'</div><button type="button" class="nexo-patient-tab-arrow" data-patient-tabs-scroll="1" aria-label="Próximas abas" hidden>›</button></nav>'+
  (t==='auditoria'?window.OralPatientAudit.render(p):t==='dados'?tabDados(p):t==='anam'?tabAnam(p):t==='odo'?tabOdo(p):t==='orc'?tabOrc(p):t==='arquivos'?tabArquivos(p):t==='agd'?tabAgd(p):t==='pag'?tabPag(p):tratHtml(p));
}
// Reposiciona somente a faixa horizontal; não interfere na rolagem do prontuário.
function nexoPatientTabsSync(previous) {
  const strip=document.querySelector('[data-patient-tab-scroller]');
  if(!strip)return;
  const arrows=Array.from(strip.parentElement.querySelectorAll('[data-patient-tabs-scroll]'));
  const update=()=>{
    const max=Math.max(0,strip.scrollWidth-strip.clientWidth);
    for(const button of arrows)button.disabled=Number(button.dataset.patientTabsScroll)<0?strip.scrollLeft<=1:strip.scrollLeft>=max-1;
  };
  if(previous&&previous.key===strip.dataset.patientKey)strip.scrollLeft=previous.left;
  function fit(){
    for(const button of arrows)button.hidden=true;
    const overflow=strip.scrollWidth>strip.clientWidth+1;
    for(const button of arrows)button.hidden=!overflow;
    const active=strip.querySelector('[aria-current="page"]');
    if(active){
      const a=active.getBoundingClientRect(),b=strip.getBoundingClientRect();
      if(a.left<b.left)strip.scrollLeft+=a.left-b.left;
      else if(a.right>b.right)strip.scrollLeft+=a.right-b.right;
    }
    update();
  }
  for(const button of arrows)button.onclick=()=>strip.scrollBy({left:Number(button.dataset.patientTabsScroll)*Math.max(120,strip.clientWidth*.72),behavior:'smooth'});
  strip.addEventListener('scroll',update,{passive:true});
  fit();
  if(typeof ResizeObserver==='function'){
    if(nexoPatientTabsSync.observer)nexoPatientTabsSync.observer.disconnect();
    const observer=new ResizeObserver(()=>{if(strip.isConnected)fit();else observer.disconnect();});
    nexoPatientTabsSync.observer=observer;
    observer.observe(strip.parentElement);
  }
}
function orcText(p,o){
  const l=['Orçamento – '+p.nome,hojeBR()+(o.val?' · válido até '+fd(o.val):''),''];
  o.itens.forEach(i=>{const m=itMult(i);l.push('• '+(i.proc||'Procedimento')+(i.dente?' ('+dLab(i.dente)+' '+i.dente+')':'')+': '+(m.q>1?m.q+' × '+brl(m.u)+' = ':'')+brl(i.valor)+(i.obs?' – '+i.obs:''))});
  if(num(o.desc)>0)l.push('','Subtotal: '+brl(sub(o)),'Desconto: − '+brl(o.desc));
  l.push('','Total: '+brl(total(o)));
  if(o.cond)l.push('Condições: '+o.cond);
  return l.join('\n');
}
