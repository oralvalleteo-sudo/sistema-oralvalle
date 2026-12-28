document.addEventListener('change',e=>{
  const t=e.target;
  if(t.matches('[data-pr-lab]')){
    if(!pmAllowed('pr',t.dataset)){t.checked=!t.checked;pmDeny();return;}
    const procedure=(db.pr||[]).find(item=>String(item.id)===String(t.dataset.prLab));
    if(!procedure){t.checked=!t.checked;toast('Procedimento não encontrado.');return;}
    procedure.requiresLab=t.checked;
    save();
    toast(t.checked?'Procedimento configurado para encaminhamento automático ao Laboratório.':'Encaminhamento automático desativado para este procedimento.');
    return;
  }
  if(t.matches('[data-budget-lab]')){
    if(!pmAllowed('orcsave',t.dataset)){t.checked=!t.checked;pmDeny();return;}
    const patient=cur(),budget=patient&&getO(patient,t.dataset.o),item=budget?.itens?.[Number(t.dataset.i)];
    if(!patient||!budget||!item){t.checked=!t.checked;toast('Item do orçamento não encontrado.');return;}
    item.labRequired=t.checked;
    save();
    if(t.checked&&budget.status==='Aprovado'&&typeof window.NexoLabSyncApprovedBudget==='function'){
      window.NexoLabSyncApprovedBudget(patient,budget,{itemIds:[item.id],force:true}).then(result=>{
        toast(result.created?'Trabalho encaminhado ao Laboratório.':'Item já cadastrado no Laboratório.');
        render();
      }).catch(error=>alert('Não foi possível encaminhar ao Laboratório: '+(error.message||error)));
    }else if(t.checked){toast('Marcado. Será encaminhado automaticamente quando o orçamento for aprovado.');}
    else{toast('Marcação removida. Um trabalho já encaminhado não será apagado automaticamente.');}
    return;
  }
});

document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b)return;
  if(!pmAllowed(b.dataset.act,b.dataset)){pmDeny();return}
  const f=A[b.dataset.act];if(f)f(b,b.dataset,cur());
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.id==='ev-procedure-type'){
    const box=document.getElementById('evolution-surface-picker');
    if(box)box.hidden=t.value!=='restauracao';
    if(t.value!=='restauracao')view.evnSurfaces=[];
    if(typeof refreshEvolutionSurfacePicker==='function')refreshEvolutionSurfacePicker();
    return;
  }
  if(!t.matches('input[data-pf-follow]'))return;
  const key=t.dataset.pfFollow;if(!['contatoRealizado','segundoContato','propostaMelhorada'].includes(key))return;
  if(!pmAllowed('pfFollow',t.dataset)){t.checked=!t.checked;pmDeny();return}
  const p=db.p.find(x=>String(x.id)===String(t.dataset.pid));
  const o=p&&(p.orcs||[]).find(x=>String(x.id)===String(t.dataset.oid));
  if(!o){t.checked=!t.checked;toast('Proposta não encontrada');return}
  o[key]=t.checked;
  save();toast(t.checked?'Acompanhamento marcado':'Marcação removida',1600);
});

document.addEventListener('change',e=>{
  const t=e.target;
  if(!t.matches('[data-pf-obs]'))return;
  if(!pmAllowed('pfFollow',t.dataset)){pmDeny();return}
  const p=db.p.find(x=>String(x.id)===String(t.dataset.pid));
  const o=p&&(p.orcs||[]).find(x=>String(x.id)===String(t.dataset.oid));
  if(!o){toast('Proposta não encontrada');return}
  o.observacoesInternas=t.value;
  save();toast('Observação salva',1600);
});
document.addEventListener('input',e=>{
  const t=e.target,p=cur();
  if(t.id==='q'){
    // Atualiza apenas os resultados: recriar o input fecha o teclado no iOS.
    q=t.value;
    view.pPage=0;
    const currentList=document.getElementById('list');
    if(currentList && typeof homePac==='function'){
      const page=document.createElement('div');
      page.innerHTML=homePac();
      const updatedList=page.querySelector('#list');
      const counter=document.getElementById("nx-search-total");
      if(counter)counter.textContent=page.querySelector("#nx-search-total").textContent;
      if(updatedList) currentList.innerHTML=updatedList.innerHTML;
      const currentPager=document.querySelector('.ov-patient-pager');
      const updatedPager=page.querySelector('.ov-patient-pager');
      if(currentPager && updatedPager) currentPager.replaceWith(updatedPager);
      else if(currentPager) currentPager.remove();
      else if(updatedPager) currentList.insertAdjacentElement('afterend',updatedPager);
    }
    return;
  }
  if(t.id==='pendOnly'){view.pendOnly=t.checked;view.pPage=0;render();return}
  if(t.id==='tratOnly'){view.tratOnly=t.checked;view.pPage=0;render();return}
  if(t.id==='pfQ'){view.pfQ=t.value;const pos=t.selectionStart;render();setTimeout(()=>{const e=document.getElementById('pfQ');if(e){e.focus();try{e.setSelectionRange(pos,pos)}catch(_){}}},0);return}
  if(t.id==='prq'){
    view.prq=t.value;
    if(window.NexoProcedureCatalog&&document.querySelector('.procedure-catalog')){NexoProcedureCatalog.apply();return}
    const qv=String(view.prq||'').toLowerCase().trim();
    const cards=document.querySelectorAll('.proc-cards .proc-card');
    let visible=0;
    cards.forEach(card=>{
      const name=String(card.dataset.procName||'').toLowerCase();
      const show=!qv||name.includes(qv);
      card.style.display=show?'':'none';
      if(show) visible++;
    });
    let empty=document.querySelector('.proc-search-empty');
    if(!visible){
      if(!empty){empty=document.createElement('div');empty.className='empty proc-search-empty';document.querySelector('.proc-cards').appendChild(empty)}
      empty.textContent='Nenhum procedimento encontrado.';
      empty.style.display='';
    }else if(empty){empty.style.display='none'}
    return;
  }
  if(t.id==='rst'){view.rst=t.value;return}
  if(t.id==='vrc'){t.dataset.touched='1';return}
  if(t.id==='vpr'||t.id==='vv'||t.id==='vdn'){fillRep(t.id);return}
  if(t.id==='obv'&&view.obx){const it=(()=>{const [oid,iid]=view.obx.split(':'),pp=cur(),oo=pp&&getO(pp,oid);return oo&&oo.itens.find(x=>x.id===iid)})();const r=$('obr');if(it&&r){const c=obCalc(it,num(t.value));r.value=c?c.toFixed(2):''}return}
  if(t.id==='apr'){const m=procBy(t.value),du=$('adu');if(m&&m.min&&!du.dataset.touched)du.value=m.min;return}
  if(t.id==='adu'){t.dataset.touched='1';return}
  if(t.id==='cmm'){if(t.value){view.cm=t.value;render()}return}
if(['tnp','tnv','tnc','tnobs','tnor','tnd'].includes(t.id)){
  const dr=view.trDraft=view.trDraft||{};dr[t.id]=t.value;
  if(t.id==='tnp'){const m=procBy(t.value),pv=$('tnmat');if(m){dr.tnv=$('tnv').value=m.preco||'';dr.tnc=$('tnc').value=r2(procCustoBase(m)).toFixed(2);if(pv)pv.innerHTML=trMatPrev(matSnap(m))}else{dr.tnv=$('tnv').value='';dr.tnc=$('tnc').value='';if(pv)pv.innerHTML=''}fmtMoney(document)}
  return}
if(t.id==='trflt'){view.trFlt=t.value;render();return}
  if(t.dataset&&t.dataset.cl!==undefined){
    db.cl=db.cl||{};
    db.cl[t.dataset.cl]=t.value;
    if(t.dataset.cl==='sidebarPhrase'){
      document.querySelectorAll('.ov-side-title').forEach(title=>{title.textContent=ovSidebarPhrase()});
    }
    save();
    return;
  }
  if(t.dataset.ag){const a=db.ag.find(y=>y.id===t.dataset.ag);a.st=t.value;save();render();return}
  if(t.dataset.d){const dd=db.dt.find(y=>y.id===t.dataset.d),f=t.dataset.f;dd[f]=(f==='pct')?t.value.replace(',','.'):t.value;save();return}
  if(t.id==='mtq-search'){view.mtq=t.value;render();setTimeout(()=>{const e=$('mtq-search');if(e){e.focus();e.setSelectionRange(e.value.length,e.value.length)}},0);return}
  if(t.dataset.mtl){const m=db.mt.find(y=>y.id===t.dataset.mtl),l=m?.lotes?.find(x=>x.id===t.dataset.lid);if(!l)return;if(t.dataset.lf==='qtd'){const n=Number(t.value);if(!Number.isFinite(n)||n<0){toast('Quantidade inválida');return}l.qtd=String(n)}else l.val=t.value;save();render();return}
  if(t.dataset.mt){const m=db.mt.find(y=>y.id===t.dataset.mt),f=t.dataset.f;if(!m)return;m[f]=(f==='nome'||f==='un'||f==='val')?t.value:t.value.replace(',','.');
    if(f==='val'){m.ret=false;const tg=document.querySelector(`[data-mtv="${esc(m.id)}"]`),stt=mtStatus(m);if(tg){tg.className='val-tag '+stt.k;tg.textContent=stt.k==='sem'?'Sem validade cadastrada':stt.txt+(m.val?' · '+fd(m.val):'')}const al=$('valAlert');if(al)al.innerHTML=valAlertHtml();save();return}
    db.pr.forEach(x=>{if((x.mats||[]).some(r=>r.mid===m.id)){syncMat(x)}});
    const bd=document.querySelector(`[data-mtc="${esc(m.id)}"]`);if(bd)bd.textContent=brl4(mtUnit(m))+' / '+m.un;save();return}
  if(t.dataset.pm){const x=db.pr.find(y=>y.id===t.dataset.pm),r=x&&(x.mats||[]).find(y=>y.id===t.dataset.mr);if(!r)return;r.q=t.value.replace(',','.');syncMat(x);
    const m=mtBy(r.mid),sb=document.querySelector(`[data-pms="${esc(r.id)}"]`);if(sb)sb.textContent=brl(m?mtUnit(m)*num(r.q):0);
    const tt=document.querySelector(`[data-pmt="${esc(x.id)}"] span:last-child`);if(tt)tt.textContent=brl(matCost(x));
    const rs=document.querySelector(`[data-pres="${esc(x.id)}"]`);if(rs)rs.innerHTML=prRes(x);window.NexoProcedureCatalog?.refresh();save();return}
  if(t.dataset.pc){const x=db.pr.find(y=>y.id===t.dataset.pc);x.parc=t.checked;const r=document.querySelector(`[data-pres="${esc(x.id)}"]`);if(r)r.innerHTML=prRes(x);window.NexoProcedureCatalog?.refresh();save();return}
  if(t.dataset.p){const x=db.pr.find(y=>y.id===t.dataset.p),f=t.dataset.f;x[f]=f==='nome'?t.value:t.value.replace(',','.');if(f==='parTipo'){view.prOpen=x.id;save();render();return}const r=document.querySelector(`[data-pres="${esc(x.id)}"]`);if(r)r.innerHTML=prRes(x);window.NexoProcedureCatalog?.refresh();save();return}
  if(t.dataset.h){db.hc[t.dataset.h]=t.value.replace(',','.');$('hcr').innerHTML=hcRes(hcCalc(db.hc));const tf=$('hcfx');if(tf)tf.textContent=brl(hcFix(db.hc));window.NexoPricingOverview?.refresh();save();return}
  if(!p)return;
  if(t.dataset.k&&(t.dataset.k==='nome'||t.dataset.k==='cpf')){
    const r=pvCheck(t.dataset.k==='nome'?t.value:p.nome,t.dataset.k==='cpf'?t.value:'',p.tel,p.id);
    const dup=t.dataset.k==='nome'?r.nomeIgual:r.cpfIgual;
    if(dup){t.dataset.dup='1';t.style.borderColor='#d33';toast((t.dataset.k==='nome'?'Já existe um paciente com este nome: ':'Este CPF já está cadastrado: ')+dup.nome,3500);return}
    t.dataset.dup='';t.style.borderColor='';
  }
  if(t.dataset.k){p[t.dataset.k]=t.value;if(t.dataset.k==='nome'){const h=document.querySelector('h1');if(h)h.firstChild.textContent=t.value}}
  else if(t.dataset.a){p.anam[t.dataset.a]=t.value}
  else if(t.dataset.c){p.anam.c[t.dataset.c]=t.checked;t.parentNode.classList.toggle('on',t.checked)}
  else if(t.dataset.tr){const x=(p.trat||[]).find(y=>y.id===t.dataset.tr);if(x&&!x.vid){const f=t.dataset.f;x[f]=(f==='valor'||f==='custo')?t.value.replace(',','.'):t.value;trGrp(x,f);syncTratToItem(p,x);const c=document.querySelector(`[data-trc="${esc(x.id)}"]`);if(c)c.textContent=trCom(x);save()}}
  else if(t.dataset.o){
    const o=getO(p,t.dataset.o),f=t.dataset.f;
    if(f==='status'){
      o.status=t.value;save();render();
      if(o.status==='Aprovado'&&typeof window.NexoLabSyncApprovedBudget==='function'){
        window.NexoLabSyncApprovedBudget(p,o).then(()=>render()).catch(err=>{
          console.error('Falha ao criar trabalhos laboratoriais:',err);
          alert('Orçamento aprovado, mas os trabalhos não foram sincronizados com o Laboratório. Use “Enviar ao laboratório” no item ou “Verificar orçamentos aprovados” na aba Laboratório. Detalhe: '+(err?.message||err));
        });
      }
      return;
    }
    const item=t.dataset.i===undefined?null:o.itens[+t.dataset.i];
    const prior=item?{...item}:o[f];
    if(t.dataset.i!==undefined){
      const it=o.itens[+t.dataset.i];it[f]=f==='valor'?t.value.replace(',','.'):t.value;const hadQ=qOf(it)>1;trGrp(it,f);if(hadQ&&f==='dente'){const vf=t.parentNode.querySelector('[data-f="valor"]');if(vf){vf.value=it.valor;fmtMoney(t.parentNode)}}if(f==='proc'){
        const m=procBy(t.value);
        if(m&&m.preco!==undefined&&(!it.valor||e.detail?.selectedProcedure)){
          it.valor=String(r2(num(m.preco)*qOf(it)));
          trGrp(it,'valor');
          const row=t.closest('.it'), field=row?.querySelector('[data-f="valor"]');
          if(field){field.value=it.valor;fmtMoney(row)}
        }
      }
    }else{
      o[f]=f==='desc'?t.value.replace(',','.'):t.value;
      if(f==='cond'&&e.detail?.paymentPlan)o.paymentPlan=nxPayPlan({cond:o.cond});
    }
    // Após editar desconto/valor, atualizar os atendimentos já vinculados.
    // Não transformar entrada planejada em pagamento efetivo.
    if((o.status==='Aprovado'||['valor','desc','proc','dente'].includes(f))&&typeof ovSyncBudgetFinancial==='function'){
      const result=ovSyncBudgetFinancial(p,o);
      if(!result.ok){
        if(item)o.itens[+t.dataset.i]=prior;
        else o[f]=prior;
        render();toast(result.message,5500);return;
      }
    }
    if(item?.tid)syncItemToTrat(p,item);
    refreshOrc(t.closest('[data-oid]'),o);
  }
  save();
});
document.addEventListener('change',e=>{
  const t=e.target;
  if(t.matches('[data-phone-intl-toggle]')){
    const field=t.closest('.nexo-phone-field'),input=field&&(field.querySelector('input[data-k="tel"]')||field.querySelector('#nt'));
    if(!input)return;
    if(!t.checked&&input.value.trim()){
      if(!confirm('Desativar o número internacional e limpar o telefone atual?')){t.checked=true;return}
      input.value='';
      if(input.dataset.k==='tel'){const patient=cur();if(patient){patient.tel='';save();toastSaved('✓ Alterações salvas')}}
    }
    input.dataset.international=t.checked?'1':'0';
    input.maxLength=t.checked?35:15;
    input.placeholder=t.checked?'+44 20 1234 5678':'(00) 00000-0000';
    const hint=field.querySelector('.note');
    if(hint)hint.textContent=t.checked?'Informe o código do país e o número.':'Para pacientes de outros países, marque esta opção.';
    return;
  }
  if(t.matches('input[data-budget-date]')){
    const p=cur(),o=p&&getO(p,t.dataset.budgetDate);
    if(!o)return;
    if(!pmAllowed('orcsave',t.dataset)||!t.value||!t.validity.valid){
      t.value=brToIso(o.data)||o.data||'';
      if(!pmAllowed('orcsave',t.dataset))pmDeny();
      else toast('Informe uma data válida para o orçamento.');
      return;
    }
    o.data=fd(t.value);
    const summary=t.closest('.orc-card')?.querySelector('[data-budget-date-summary]');
    if(summary)summary.textContent=o.data;
    save();
    return;
  }
  if(t.id==='sales-month'||t.id==='sales-year'){
    const field=t.id;
    const year=$('sales-year').value,month=$('sales-month').value;
    const requested=year+'-'+month,current=tdy().slice(0,7);
    view.salesMonth=requested>current?current:requested;
    view.sv='mes';view.vPage=0;render();
    $(field)?.focus({preventScroll:true});
    return;
  }
  if(t.dataset&&t.dataset.dup==='1'&&cur()){t.value=cur()[t.dataset.k]||'';t.dataset.dup='';t.style.borderColor='';toast('Valor duplicado desfeito. Mantido o dado original.',3000);return}
  if(t.dataset&&t.dataset.k==='tel'&&t.dataset.international==='1'&&cur()){
    const raw=t.value.trim();
    if(raw){
      const normalized=raw.startsWith('+')?raw:raw.startsWith('00')?'+'+raw.slice(2):'+'+raw.replace(/\\D/g,'');
      t.value=normalized;cur().tel=normalized;
    }
  }
  if(t.dataset&&(t.dataset.k||t.dataset.a||t.dataset.c||t.dataset.tr)&&cur()){save();toastSaved('✓ Alterações salvas')}
  if(t.dataset&&t.dataset.orthoRetorno){const p=db.p.find(x=>String(x.id)===String(t.dataset.orthoRetorno));if(p&&p.orthoMensal){p.orthoProximo=t.value;save();toast('Próximo retorno salvo (sem criar agendamento)')}return}
  if(t.dataset&&t.dataset.implData){const p=db.p.find(x=>String(x.id)===String(t.dataset.implData));if(p&&p.implAtivo){p.implUltimaData=t.value;save();toast('Data salva')}return}
  if(t.dataset&&t.dataset.hof==='1'&&cur()){
    const p=cur();if(pmTabLvl('agd')<2||pmLvl('hof')<2){t.checked=p.hofAtivo===true;pmDeny();return;}
    p.hofAtivo=t.checked;save();toast(t.checked?'Acompanhamento de harmonização facial ativado':'Acompanhamento de harmonização facial desativado');return;
  }
  if(t.dataset&&t.dataset.prot==='1'&&cur()){cur().protAtivo=t.checked;if(t.checked)cur().protAltaEm=null;save();toast(t.checked?'Acompanhamento de prótese ativado':'Acompanhamento de prótese desativado');return}
  if(t.dataset&&t.dataset.protEtapa){const p=db.p.find(x=>x.id===t.dataset.protEtapa);if(p&&p.protAtivo){p.protEtapa=t.value;save();render();toast('Etapa selecionada; use Dar baixa e evoluir para registrar o procedimento')}return}
  if(t.dataset&&(t.dataset.implResumo||t.dataset.protResumo)){
    const kind=t.dataset.implResumo?'impl':'prot';
    const id=kind==='impl'?t.dataset.implResumo:t.dataset.protResumo;
    const p=(db.p||[]).find(x=>String(x.id)===String(id));
    if(p&&(kind==='impl'?p.implAtivo:p.protAtivo)){
      p[kind==='impl'?'implResumo':'protResumo']=String(t.value||'').trim().slice(0,1000);
      save();toast('Descrição do tratamento salva');
    }
    return;
  }
  if(t.dataset&&t.dataset.protCor){const p=db.p.find(x=>x.id===t.dataset.protCor);if(p&&p.protAtivo){p.protCor=t.value.trim().slice(0,60);save();toast('Cor registrada')}return}
  if(t.dataset&&t.dataset.protData){const p=db.p.find(x=>x.id===t.dataset.protData);if(p&&p.protAtivo){p.protUltimaData=t.value;save();toast('Data atualizada')}return}
  if(t.dataset&&t.dataset.impl==='1'&&cur()){cur().implAtivo=t.checked;if(t.checked)cur().implAltaEm=null;save();toast(t.checked?'Acompanhamento de implantodontia ativado':'Acompanhamento de implantodontia desativado');return}
  if(t.dataset&&t.dataset.implEtapa){const p=db.p.find(x=>x.id===t.dataset.implEtapa);if(p&&p.implAtivo){p.implEtapa=t.value;save();toast('Etapa atualizada')}return}
  if(t.dataset&&t.dataset.ortho==='1'&&cur()){cur().orthoMensal=t.checked;save();toast(t.checked?'Retorno ortodôntico mensal ativado':'Retorno ortodôntico mensal desativado',2500);return}
  if(t.id==='importPacFile'&&t.files&&t.files[0]){importPatientsFile(t.files[0]);t.value='';return;}
  if(t.id==='arqFiles'&&t.files&&t.files.length){
    const p=cur();if(!p){toast('Abra o prontuário do paciente primeiro');return}
    const files=Array.from(t.files),cat=$('arqCategoria')?.value||'Documento';
    const max=1.5*1024*1024;
    const invalid=files.filter(f=>!(/^(image\/(jpeg|png|gif|webp|bmp|tiff)|application\/pdf)$/i.test(f.type))||f.size>max);
    if(invalid.length){toast('Use imagens ou PDFs de até 1,5 MB cada. Arquivos inválidos: '+invalid.map(f=>f.name).join(', '),5000)}
    const valid=files.filter(f=>!invalid.includes(f));
    if(!valid.length){t.value='';return}
    if(window.OralCloudFiles){t.disabled=true;OralCloudFiles.upload(p,valid,cat).catch(error=>toast(error.message,5000)).finally(()=>{t.disabled=false;t.value=''});return}
    let done=0,failed=0;
    valid.forEach(file=>{const r=new FileReader();r.onload=()=>{try{(p.arquivos=p.arquivos||[]).push({id:uid(),nome:file.name,tipo:file.type||'application/octet-stream',categoria:cat,data:String(r.result||''),dataEnvio:hojeBR()});save()}catch(err){failed++}done++;if(done===valid.length){render();toast(failed?'Alguns arquivos não puderam ser salvos. Tente arquivos menores.':'Arquivo(s) anexado(s) ao prontuário',3500)}};r.onerror=()=>{failed++;done++;if(done===valid.length){render();toast('Não foi possível ler todos os arquivos')}};r.readAsDataURL(file)});
    return;
  }
  if(t.dataset&&t.dataset.tr&&t.dataset.f==='dente'){render();return}
  if(t.id==='agDate'){view.agDate=t.value||tdy();render();return}
  if(t.id==='agDent'){view.agDent=t.value||'todos';render();return}
  if(t.dataset&&t.dataset.ag&&t.dataset.f==='st'){const a=db.ag.find(x=>x.id===t.dataset.ag);if(a){a.st=t.value;save();render()}return}
  if(t.id==='pfPaciente'){view.pfPid=t.value||'';if(view.pfNew){return}render();return}
  if(t.id==='avsSound'){window.NexoNotificationSound?.setEnabled(t.checked);return}
  if(t.id==='avsOn'){db.avs={...avsCfg(),on:t.checked};save();toast(t.checked?'Aviso de horário ativado':'Aviso de horário desativado',1800);return}
  if(t.id==='avsMin'){db.avs={...avsCfg(),min:+t.value||15};save();toast('Aviso com '+t.value+' min de antecedência',1800);return}
  if(t.id==='pfSt'){view.pfSt=t.value;render();return}
  if(t.id==='pfFrom'){view.pfFrom=t.value;render();return}
  if(t.id==='pfTo'){view.pfTo=t.value;render();return}
  if(t.dataset&&t.dataset.lemCheck){const x=(db.lem||[]).find(y=>y.id===t.dataset.lemCheck);if(x){x.feito=t.checked;save();render()}return}
  if(t.dataset&&t.dataset.k==='cpf'&&t.value&&!cpfOk(t.value))toast('CPF inválido. Confira os números.',2800);
  if(t.id==='rstf'&&t.files&&t.files[0]){
    const r=new FileReader();
    r.onload=()=>{view.rst=String(r.result||'');delArm=null;render();toast('Arquivo lido. Confira e toque em Restaurar dados.',3000)};
    r.onerror=()=>toast('Não foi possível ler o arquivo');
    r.readAsText(t.files[0]);
  }
});
function removerConfirmacaoAutomatica(){
  // Somente itens de navegação: não percorre o prontuário nem remove cartões inteiros.
  const nav=document.querySelector('.ov-sidebar');
  if(!nav)return;
  const termos=new Set(['confirmação automática','confirmacao automatica','confirmação automática via whatsapp','confirmacao automatica via whatsapp']);
  nav.querySelectorAll('button,a,.ov-nav-btn').forEach(el=>{
    const txt=(el.textContent||'').trim().toLocaleLowerCase('pt-BR');
    if(termos.has(txt))el.remove();
  });
}
