/* ===== dentistas ===== */
function dtHtml(){
  const openCards = new Set([...document.querySelectorAll('.dt-collapsible[data-dentist-id][open]')]
    .map(card => card.dataset.dentistId));
  const novo=`<details class="dt-new-collapsible"><summary class="dt-new-toggle">+ Adicionar dentista <span aria-hidden="true">⌄</span></summary><div class="card dt-novo"><h2>Novo dentista</h2><label for="dn">Nome</label><input id="dn" autocomplete="off"><label for="dm">Como é a comissão</label><select id="dm">${selOpts(MODOS,'pct')}</select><div class="row" style="align-items:flex-start"><div><label for="dp">Percentual (%)</label><input id="dp" inputmode="decimal" value="40"></div></div><label for="dbs">Base de cálculo do percentual</label><select id="dbs">${selOpts(BASES,'bruto')}</select><div style="margin-top:12px"><button data-act="adddt" style="width:100%">Cadastrar dentista</button></div></div></details>`;
  const subnav=pmSee('cm')?`<div class="tabs" style="margin-bottom:16px"><button type="button" class="on" data-act="nav" data-t="dt">Dentistas</button><button type="button" data-act="nav" data-t="cm">Comissões</button></div>`:'';
  return subnav+novo+(db.dt.length?`<h2 class="dt-title">Dentistas cadastrados (${db.dt.length})</h2>`+db.dt.map(d=>{
    const mv=dtMoves(d.id);
    return `<details class="dt-card dt-collapsible${d.ativo===false?' off':''}" data-dentist-id="${esc(d.id)}"${openCards.has(String(d.id))?' open':''}><summary class="dt-head"><div class="dt-nm">${esc(d.nome||'Sem nome')}<small>${d.cro?esc(d.cro):'CRO não informado'}</small></div><span class="badge ${d.ativo===false?'':'stt-ok'}">${d.ativo===false?'Arquivado':'Ativo'}</span><span class="ov-patient-arrow dt-chevron" aria-hidden="true">›</span></summary>
    <div class="row" style="align-items:flex-start"><div><label style="margin-top:8px">Nome</label><input data-d="${esc(d.id)}" data-f="nome" value="${esc(d.nome)}"></div><div><label style="margin-top:8px">Percentual (%)</label><input data-d="${esc(d.id)}" data-f="pct" inputmode="decimal" value="${esc(d.pct)}"></div></div>
    <label>CRO (aparece no receituário)</label><input data-d="${esc(d.id)}" data-f="cro" value="${esc(d.cro||'')}" placeholder="Ex.: CRO-MG 12345" autocomplete="off"><label>Como é a comissão</label><select data-d="${esc(d.id)}" data-f="modo">${selOpts(MODOS,d.modo)}</select><label>Base de cálculo do percentual</label><select data-d="${esc(d.id)}" data-f="base">${selOpts(BASES,d.base)}</select>
    ${dentistStampControls(d)}${dentistSignatureControls(d)}
    ${ME?.admin && window.OralCloud?.enabled && window.OralCloud?.clinicId && d.ativo!==false ? `<div class="card" style="margin-top:12px;border:1px solid var(--ac);padding:12px"><strong>🔐 Vínculo profissional</strong><p class="note">Vincule este dentista à sua própria conta autenticada. Não altera evoluções existentes.</p><button type="button" class="sm" data-nexo-link-self="${esc(d.id)}">Vincular à minha conta</button></div>` : ''}
    <div class="row dt-act"><button class="ghost sm" data-act="dtarq" data-id="${esc(d.id)}">${d.ativo===false?'Reativar':'Arquivar'}</button>${mv?'':`<button class="danger sm" data-act="rmdt" data-id="${esc(d.id)}">${delArm===d.id?'Toque de novo para excluir':'Excluir'}</button>`}</div>${mv?'<p class="note" style="margin:8px 0 0">Tem movimento registrado: só pode ser arquivado.</p>':''}</details>`}).join(''):'<div class="empty">Nenhum dentista cadastrado.</div>')+
  '<p class="note">Mudar a regra de um dentista vale só para as próximas vendas. As vendas já lançadas mantêm a comissão que foi calculada na hora.</p>';
}


/* Vinculação segura via RPC, sem chaves de serviço e sem acesso direto à tabela. */
document.addEventListener('click', async function nexodentLinkMyDentist(event) {
  const button = event.target.closest('[data-nexo-link-self]');
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  if (!ME?.admin || !ME?.id || !window.OralCloud?.enabled || !OralCloud.clinicId) {
    toast('Entre como administrador para vincular o dentista.'); return;
  }
  const dentistId = button.getAttribute('data-nexo-link-self');
  const dentist = db.dt.find(item => item.id === dentistId && item.ativo !== false);
  if (!dentist) { toast('Dentista ativo não encontrado.'); return; }
  if (!confirm(`Vincular ${dentist.nome} à sua conta (${ME.nome})? Cada conta pode ter apenas um dentista.`)) return;
  button.disabled = true;
  try {
    await OralCloud.request('/rest/v1/rpc/nexodent_link_dentist', {
      method: 'POST', body: { p_clinic: OralCloud.clinicId, p_user_id: ME.id, p_dentist_id: dentistId }
    });
    const mine = await OralCloud.request('/rest/v1/rpc/nexodent_my_dentist', {
      method: 'POST', body: { p_clinic: OralCloud.clinicId }
    });
    if (!Array.isArray(mine) || !mine.some(item => item.dentist_id === dentistId || String(item.dentist_id).includes('\"' + dentistId + '\"'))) {
      throw new Error('Vínculo não confirmado pela consulta ao Supabase.');
    }
    toast('Dentista vinculado à sua conta com sucesso.');
  } catch (error) {
    toast('Vínculo não realizado: ' + (error?.message || 'erro desconhecido'));
  } finally { button.disabled = false; }
}, true);

/* O carimbo pertence ao cadastro do dentista e usa a sincronização desse registro. */
const dentistStampFile = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
function dentistDocumentImage(image){
  return typeof image==='string'&&image.length<=350000&&dentistStampFile.test(image)?image:'';
}
function dentistStampImage(dentist){return dentistDocumentImage(dentist?.carimbo)}
function dentistSignatureControls(dentist){
  if(!ME?.admin)return '';
  const image=dentistDocumentImage(dentist.assinaturaPredefinida);
  return `<div style="margin:12px 0"><strong>Assinatura predefinida</strong>
    <p class="note">Com autorização do dentista, a imagem é inserida nos atestados e receituários emitidos em seu nome.</p>
    ${image?`<img src="${esc(image)}" alt="Assinatura cadastrada de ${esc(dentist.nome)}" style="display:block;max-width:min(240px,100%);max-height:80px">`:''}
    <label>Arquivo da assinatura (PNG ou JPEG)
    <input type="file" data-signature-dentist="${esc(dentist.id)}" accept="image/png,image/jpeg"></label>
    ${image?`<button type="button" class="ghost sm" data-signature-reset="${esc(dentist.id)}">Remover assinatura</button>`:''}</div>`;
}
function dentistStampCro(dentist){
  const cro=String(dentist?.cro||'').trim();
  return !cro||/^CRO/i.test(cro)?cro:'CRO'+(/^[A-Z]{2}(?![A-Z])/i.test(cro)?'-':' ')+cro;
}
function dentistStampControls(dentist){
  if(!dentist)return '';
  const image=dentistStampImage(dentist),cro=dentistStampCro(dentist);
  return `<div style="margin:12px 0"><strong>Carimbo profissional</strong>
    ${image?`<div><img src="${esc(image)}" alt="Carimbo de ${esc(dentist.nome)}" style="display:block;width:auto;max-width:min(240px,100%);max-height:90px;object-fit:contain"></div>`:
    `<p class="note"><strong style="font-family:'Brush Script MT','Segoe Script',cursive;font-size:1.25em">${esc(dentist.nome)}</strong><br>— CIRURGIÃO - DENTISTA —<br>${esc(cro||'Informe o CRO para gerar o carimbo automático.')}</p>`}
    ${ME?.admin?`<label>Arquivo do carimbo (PNG ou JPEG)
      <input type="file" data-stamp-dentist="${esc(dentist.id)}" accept="image/png,image/jpeg"></label>
      ${image?`<button type="button" class="ghost sm" data-stamp-reset="${esc(dentist.id)}">Voltar ao carimbo automático</button>`:''}`:''}</div>`;
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-stamp-reset],[data-signature-reset]');
  const signatureId=button?.dataset.signatureReset,id=signatureId||button?.dataset.stampReset;
  if(!id||!ME?.admin)return;
  const dentist=db.dt.find(item=>String(item.id)===id);
  if(!dentist)return;
  delete dentist[signatureId?'assinaturaPredefinida':'carimbo'];
  save();render();toast(signatureId?'Assinatura removida.':'Carimbo automático ativado.');
});
document.addEventListener('change',async event=>{
  const input=event.target,signatureId=input.dataset?.signatureDentist,id=signatureId||input.dataset?.stampDentist;
  if(!id||!ME?.admin)return;
  const dentist=db.dt.find(item=>String(item.id)===id),account=ME,clinic=window.OralCloud?.clinicId;
  if(!dentist)return;
  const file=input.files?.[0];
  if(!file)return;
  input.disabled=true;
  try{
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>2*1024*1024)throw Error('Escolha um PNG ou JPEG de até 2 MB.');
    const url=URL.createObjectURL(file);
    let image;
    try{
      image=new Image();
      image.src=url;
      await image.decode();
      if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth*image.naturalHeight>16000000)throw Error('Use uma imagem menor.');
      const scale=Math.min(1,600/image.naturalWidth,240/image.naturalHeight);
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
      const context=canvas.getContext('2d');
      context.drawImage(image,0,0,canvas.width,canvas.height);
      if(signatureId){
        const pixels=context.getImageData(0,0,canvas.width,canvas.height);
        for(let i=0;i<pixels.data.length;i+=4){
          if(Math.min(pixels.data[i],pixels.data[i+1],pixels.data[i+2])>=240)pixels.data[i+3]=0;
        }
        context.putImageData(pixels,0,0);
      }
      const png=canvas.toDataURL('image/png');
      if(png.length>350000||!dentistStampFile.test(png))throw Error('A imagem ficou muito grande. Escolha uma imagem mais simples.');
      if(!ME?.admin||ME!==account||window.OralCloud?.clinicId!==clinic||!db.dt.includes(dentist))return;
      if(signatureId&&!confirm('O profissional autorizou o uso desta imagem nos atestados e receituários emitidos em seu nome?'))return;
      dentist[signatureId?'assinaturaPredefinida':'carimbo']=png;
      save();render();toast(signatureId?'Assinatura cadastrada.':'Carimbo atualizado.');
    }finally{URL.revokeObjectURL(url)}
  }catch(error){toast(error.message||'Não foi possível ler a imagem.')}
  finally{input.value='';input.disabled=false}
});
function dentistStampArtwork(dentist){
  const image=dentistStampImage(dentist);
  if(image)return image;
  const cro=dentistStampCro(dentist);
  if(!dentist?.nome||!cro)return '';
  const canvas=document.createElement('canvas');
  canvas.width=600;canvas.height=190;
  const ink=canvas.getContext('2d');
  ink.fillStyle='#111';ink.strokeStyle='#111';ink.textAlign='center';
  ink.font='italic 64px "Brush Script MT", "Segoe Script", cursive';
  ink.fillText(dentist.nome,300,72,560);
  ink.font='bold 24px sans-serif';
  ink.fillText('CIRURGIÃO - DENTISTA',300,116,385);
  ink.lineWidth=3;ink.beginPath();ink.moveTo(53,108);ink.lineTo(135,108);ink.moveTo(465,108);ink.lineTo(547,108);ink.stroke();
  ink.font='bold 27px sans-serif';
  ink.fillText(cro,300,154,550);
  return canvas.toDataURL('image/png');
}
function dentistStampPdf(pdf,dentist,top,center=105,maxWidth=58,maxHeight=20){
  const image=dentistStampArtwork(dentist);
  if(!image)return false;
  try{
    const {width,height}=pdf.getImageProperties(image);
    const scale=Math.min(maxWidth/width,maxHeight/height);
    pdf.addImage(image,'PNG',center-width*scale/2,top,width*scale,height*scale,undefined,'FAST');
    return {top,height:height*scale};
  }catch(error){
    console.warn('Não foi possível inserir o arquivo do carimbo.',error);
    return false;
  }
}


function dentistSignaturePdf(pdf,dentist,slot){
  const image=dentistDocumentImage(dentist?.assinaturaPredefinida);
  if(!image)return false;
  const {width,height}=pdf.getImageProperties(image);
  const scale=Math.min(slot.w/width,slot.h/height);
  pdf.addImage(image,'PNG',slot.x+(slot.w-width*scale)/2,slot.y+slot.h-height*scale,width*scale,height*scale,undefined,'FAST');
  return true;
}
