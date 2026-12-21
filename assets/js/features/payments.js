/* ===== aba Pagamentos do paciente (baixa integral, parcial ou parcelada, com data) ===== */
/* IDs financeiros que pertencem a um orçamento, inclusive vendas ligadas
   por tratamentos antigos (trat[].oid/oiid/vid). */
function pgTreatmentBelongsToBudget(p,o,treatment){
  const itemMatch=(o.itens||[]).some(item=>
    (treatment.oiid&&String(item.id)===String(treatment.oiid))||
    (item.tid&&String(item.tid)===String(treatment.id))
  );
  return String(treatment.oid||'')===String(o.id)||itemMatch;
}
function pgBudgetSaleIds(p,budgets=(p.orcs||[]),context){
  const ids=new Set();
  for(const budget of budgets){
    for(const item of budget.itens||[]){
      for(const id of [item.paymentSaleId,item.vid])if(id)ids.add(String(id));
    }
    if(budget.recebimentoSaleId)ids.add(String(budget.recebimentoSaleId));
    for(const treatment of p.trat||[]){
      if(treatment.vid&&pgTreatmentBelongsToBudget(p,budget,treatment))ids.add(String(treatment.vid));
    }
  }
  const lookup=context?context.lookup:(typeof ovBudgetLookup==='function'?ovBudgetLookup():null);
  (context?.accounting||salesForAccounting()).forEach(sale=>{
    if(String(sale.pid)!==String(p.id))return;
    const ref=lookup&&typeof ovBudgetRefForSale==='function'?ovBudgetRefForSale(sale,lookup):null;
    if(budgets.some(budget=>
      String(budget.id)===String(sale.budgetId)||
      String(budget.recebimentoSaleId||'')===String(sale.id)||
      Boolean(ref&&String(ref.budget.id)===String(budget.id))
    ))ids.add(String(sale.id));
  });
  return ids;
}
const pgSt=v=>{const sd=saldoV(v),rc=recebido(v);return sd<=0?['Pago','stt-ok']:rc>0?['Parcial','']:['A receber','stt-wr']};
const pgPlano=v=>(Array.isArray(v.plano)?v.plano:[]).slice().sort((a,b)=>String(a.venc).localeCompare(String(b.venc)));
const pgParPg=(v,par)=>par.pgid?v.pg.find(x=>x.id===par.pgid):null;
function pgAddMes(iso,n){const [y,m,d]=iso.split('-').map(Number);const t=new Date(y,m-1+n,1);const last=new Date(t.getFullYear(),t.getMonth()+1,0).getDate();t.setDate(Math.min(d,last));return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0')}
const pgFormas=sel=>ovFeeOptions(sel);
function pgPlanoHtml(v){
  const pl=pgPlano(v);if(!pl.length)return '';
  const hoje=tdy();
  const linhas=pl.map((par,i)=>{
    const pg=pgParPg(v,par);
    if(pg)return `<div class="pg-par ok"><div class="pg-par-h"><b>Parcela ${i+1}/${pl.length}</b><span class="badge stt-ok">Paga em ${fd(pg.data)}</span></div><div class="note" style="margin:2px 0 0">Vencimento ${fd(par.venc)} · ${esc(pg.forma)} · ${brl(pg.valor)}</div></div>`;
    const atr=par.venc<hoje;
    return `<div class="pg-par${atr?' late':''}"><div class="pg-par-h"><b>Parcela ${i+1}/${pl.length}</b><span class="badge ${atr?'stt-wr':''}">${atr?'Atrasada':'Pendente'}</span></div><div class="note" style="margin:2px 0 6px">Vence em ${fd(par.venc)} · ${brl(par.valor)}</div>
      <div class="row" style="align-items:flex-end"><div><label style="margin-top:0">Recebida em</label><input type="date" data-pgpd="${esc(par.id)}" value="${hoje}"></div><div><label style="margin-top:0">Forma</label><select data-pgpf="${esc(par.id)}">${pgFormas()}</select></div><button class="sm" data-act="pgpar" data-id="${esc(v.id)}" data-par="${esc(par.id)}">Dar baixa</button></div></div>`}).join('');
  const abertas=pl.some(x=>!pgParPg(v,x));
  return `<div class="pg-plan"><h3>Parcelamento (${pl.length}x)</h3>${linhas}${abertas?`<button class="ghost sm" data-act="pgplanrm" data-id="${esc(v.id)}" style="margin-top:6px">${delArm==='pl'+v.id?'Toque de novo para cancelar parcelas em aberto':'Cancelar parcelas em aberto'}</button>`:''}</div>`;
}
function pgCard(v,i){
  const rc=recebido(v),sd=saldoV(v),st=pgSt(v),val=num(v.valor),pct=val>0?Math.min(100,Math.round(rc/val*100)):0,hoje=tdy();
  const pays=v.pg.slice().sort((a,b)=>String(a.data).localeCompare(String(b.data))).map(x=>`<div class="pg"><span>📅 <b>${fd(x.data)}</b> · ${esc(x.forma||'')}${ovFeeSummary(x)}</span><span>${brl(x.valor)} <button class="danger sm" data-act="rmpg" data-id="${esc(v.id)}" data-pg="${esc(x.id)}" aria-label="Remover recebimento">${delArm===x.id?'Confirmar':'×'}</button></span></div>`).join('');
  const form=sd>0?`<div class="pg-form"><h3>Registrar recebimento</h3>
    <div class="row" style="align-items:flex-end"><div><label style="margin-top:0">Valor recebido (R$)</label><input data-pgv="${esc(v.id)}" inputmode="decimal" value="${sd.toFixed(2).replace('.',',')}"></div><div><label style="margin-top:0">Data do pagamento</label><input type="date" data-pgd="${esc(v.id)}" value="${hoje}"></div></div>
    <div class="row" style="align-items:flex-end;margin-top:8px"><div><label style="margin-top:0">Forma</label><select data-pgf="${esc(v.id)}">${pgFormas()}</select></div><button class="sm" data-act="pgrcv" data-id="${esc(v.id)}">Receber</button></div>
    <p class="note" style="margin:6px 0 0">Valor igual ao que falta = pagamento integral. Valor menor = pagamento parcial (o restante continua em aberto).</p>
    <details class="pg-parc"><summary style="color:var(--ink,#17212b);opacity:1;font-weight:700;background:rgba(15,23,42,.06);padding:9px 12px;border-radius:8px;cursor:pointer">Parcelar o saldo de ${brl(sd)}</summary><div class="row" style="align-items:flex-end;margin-top:8px"><div><label style="margin-top:0">Nº de parcelas</label><select data-pgn="${esc(v.id)}">${[2,3,4,5,6,7,8,9,10,11,12].map(n=>`<option>${n}</option>`).join('')}</select></div><div><label style="margin-top:0">1º vencimento</label><input type="date" data-pgfst="${esc(v.id)}" value="${pgAddMes(hoje,1)}"></div></div><button class="ghost sm" data-act="pgplan" data-id="${esc(v.id)}" style="margin-top:8px;width:100%">Gerar parcelas</button><p class="note" style="margin:6px 0 0">As parcelas vencem de mês em mês. Cada uma recebe a baixa com a data em que foi paga.</p></details></div>`:'';
  return `<div class="pr-card pg-card"><div class="pr-head"><span class="pr-av" aria-hidden="true">${i+1}</span><div class="pr-nm">${esc(v.proc||'Atendimento')}<small>${fd(v.data)} · ${esc(dName(v.dt))}${v.clinicalPending?' · Procedimento pendente':''}</small></div><span class="badge ${st[1]}">${st[0]}</span></div>
  <div class="pg-sum"><div><small>Valor</small><b>${brl(val)}</b></div><div><small>Recebido</small><b class="ok">${brl(rc)}</b></div><div><small>Falta</small><b class="${sd>0?'wr':''}">${brl(sd)}</b></div></div>
  <div class="pg-bar" aria-label="${pct}% recebido"><i style="width:${pct}%"></i></div>
  ${pays?`<div class="pg-list"><h3>Recebimentos (${v.pg.length})</h3>${pays}</div>`:'<p class="note" style="margin:8px 0 0">Nenhum recebimento registrado.</p>'}
  ${pgPlanoHtml(v)}${form}</div>`;
}
// Both the directory and the patient tab use the same budget and standalone balances.
function pgPatientSummary(p,sales=db.vd.filter(v=>String(v.pid)===String(p.id))){
  const data={p:[p],vd:sales};
  const context={sales,accounting:salesForAccounting(data),lookup:typeof ovBudgetLookup==='function'?ovBudgetLookup(data):null};
  const budgets=(p.orcs||[]).filter(o=>!o.archivedAt).filter(o=>o.status==='Aprovado'||(o.recebimentos||[]).length||
    (o.itens||[]).some(it=>it.paymentSaleId||it.vid)||
    (p.trat||[]).some(treatment=>treatment.vid&&pgTreatmentBelongsToBudget(p,o,treatment)));
  const budgetSaleIds=pgBudgetSaleIds(p,budgets,context);
  const vs=context.accounting.filter(v=>!budgetSaleIds.has(String(v.id)));
  const independentTotal=vs.reduce((sum,v)=>sum+num(v.valor),0);
  const independentReceived=vs.reduce((sum,v)=>sum+recebido(v),0);
  const independentDue=vs.reduce((sum,v)=>sum+saldoV(v),0);
  const budgetTotal=budgets.reduce((sum,o)=>sum+total(o),0);
  const budgetReceived=budgets.reduce((sum,o)=>sum+obBudgetReceived(p,o,context),0);
  const budgetDue=budgets.reduce((sum,o)=>sum+obBudgetBalance(p,o,context),0);
  const tot=r2(independentTotal+budgetTotal),rec=r2(independentReceived+budgetReceived),sd=r2(independentDue+budgetDue);
  return {budgets,vs,independentReceived,independentDue,tot,rec,sd};
}
function tabPag(p){
  const {budgets,vs,independentReceived,independentDue,tot,rec,sd}=pgPatientSummary(p);
  vs.sort((a,b)=>String(b.data).localeCompare(String(a.data)));
  const all=[];vs.forEach(v=>(v.pg||[]).forEach(x=>all.push({v,x})));all.sort((a,b)=>String(b.x.data).localeCompare(String(a.x.data)));
  const resumo=`<h3 style="margin:8px 0 10px">Resumo financeiro do paciente</h3><div class="pg-top"><div><small>Valor total a pagar</small><b>${brl(tot)}</b></div><div><small>Valor já pago</small><b class="ok">${brl(rec)}</b></div><div><small>Valor que falta pagar</small><b class="${sd>0?'wr':''}">${brl(sd)}</b></div></div>`;
  const budgetCards=budgets.length?`<h2 class="dt-title">Orçamentos (${budgets.length})</h2>${budgets.map(o=>{
    const amount=total(o),received=obBudgetReceived(p,o),balance=obBudgetBalance(p,o);
    const status=balance<=0.005?'<span class="badge stt-ok">Pago</span>':received>0?'<span class="badge">Parcial</span>':'<span class="badge stt-wr">A receber</span>';
    return `<section class="card" style="margin:8px 0"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap"><strong>Orçamento · ${esc(o.data||'Sem data')}</strong>${status}</div><div class="pg-top" style="margin-top:8px"><div><small>Valor do orçamento</small><b>${brl(amount)}</b></div><div><small>Recebido neste orçamento</small><b class="ok">${brl(received)}</b></div><div><small>Saldo deste orçamento</small><b class="${balance>0?'wr':''}">${brl(balance)}</b></div></div>${obReceiptHistoryHtml(p,o)}</section>`;
  }).join('')}`:'';
  const inconsistencias=vs.filter(v=>recebido(v)>num(v.valor)+0.01);
  const semDentista=vs.filter(v=>!v.dt||!db.dt.some(d=>String(d.id)===String(v.dt)));
  const audit=vs.length?`<details class="card pg-audit" style="margin-bottom:12px"><summary style="cursor:pointer;font-weight:700;color:var(--ink,#17212b);opacity:1;background:rgba(15,23,42,.06);padding:10px 12px;border-radius:8px">Conferência financeira dos atendimentos avulsos</summary><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:8px;margin-top:12px">${stat('Atendimentos avulsos',String(vs.length))}${stat('Recebido',brl(independentReceived))}${stat('Saldo a receber',brl(independentDue))}${stat('Recebimento acima do valor',String(inconsistencias.length))}${stat('Sem dentista válido',String(semDentista.length))}</div>${inconsistencias.length?`<p class="note" style="color:#a14c00">Confira: ${inconsistencias.map(v=>esc(v.proc||'Atendimento')).join(', ')}</p>`:''}<p class="note">Os orçamentos são conferidos separadamente. Esta área mostra somente atendimentos que não pertencem a um orçamento.</p></details>`:'';
  const geral=independentDue>0.005?`<div class="card pg-geral"><h3 style="margin:0 0 4px">Receber em atendimentos avulsos</h3><p class="note" style="margin:0 0 6px">Este recebimento é aplicado somente a atendimentos fora de orçamento. Para pagar um orçamento, use a baixa dentro daquele orçamento.</p><div class="row" style="align-items:flex-end"><div><label style="margin-top:0">Valor (R$)</label><input id="pgGV" inputmode="decimal" value="${independentDue.toFixed(2).replace('.',',')}"></div><div><label style="margin-top:0">Data</label><input id="pgGD" type="date" value="${tdy()}"></div></div><div class="row" style="align-items:flex-end;margin-top:8px"><div><label style="margin-top:0">Forma</label><select id="pgGF">${pgFormas()}</select></div><button class="sm" data-act="pgall">Receber</button></div></div>`:'';
  const porData={};
  all.forEach(({v,x})=>{const data=x.data||'sem-data';(porData[data]||(porData[data]=[])).push({v,x})});
  const ext=all.length?`<div class="card"><h3 style="margin:0 0 8px">Histórico de pagamentos de atendimentos avulsos (${all.length} recebimentos)</h3>${Object.keys(porData).sort((a,b)=>String(b).localeCompare(String(a))).map(data=>{const itens=porData[data],soma=itens.reduce((sum,{x})=>sum+num(x.valor),0);return `<section class="pg-date-group" style="border:1px solid var(--ln);border-radius:10px;padding:12px;margin:8px 0;background:#fff"><div style="display:flex;justify-content:space-between;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:6px"><strong>📅 ${data==='sem-data'?'Data não informada':fd(data)}</strong><strong>Total do dia: ${brl(soma)}</strong></div>${itens.map(({v,x})=>`<div class="pg"><span>${esc(v.proc||'Atendimento')}<br><span class="note" style="margin:0">${esc(x.forma||'Forma não informada')}</span></span><span><b>${brl(x.valor)}</b></span></div>`).join('')}</section>`}).join('')}<div class="tot"><span>Total recebido em atendimentos avulsos</span><span>${brl(independentReceived)}</span></div><div class="tot"><span>Saldo de atendimentos avulsos</span><span>${brl(independentDue)}</span></div></div>`:'';
  const independentCards=vs.length?`<h2 class="dt-title">Atendimentos avulsos (${vs.length})</h2>${vs.map(pgCard).join('')}`:'';
  const empty=!budgets.length&&!vs.length?'<div class="empty">Ainda não há orçamentos ou atendimentos financeiros para este paciente.</div>':'';
  return `<h2 class="dt-title" style="margin-top:6px">Pagamentos de ${esc(p.nome)}</h2>${resumo}${budgetCards}${audit}${geral}${independentCards}${ext}${empty}`;
}
Object.assign(A,{
  pgrcv:(b,d,p)=>{
    const v=db.vd.find(x=>x.id===d.id);if(!v)return;
    const budgetLinked=p&&pgBudgetSaleIds(p,p.orcs||[]).has(String(v.id));
    if(budgetLinked){toast('Este atendimento pertence a um orçamento. Registre o recebimento no orçamento correspondente.');return}
    const q=a=>document.querySelector(`[${a}="${d.id}"]`),val=num(q('data-pgv').value),data=q('data-pgd').value||tdy(),forma=q('data-pgf').value;
    if(!(val>0)){toast('Informe o valor recebido');return}
    if(val>saldoV(v)+0.005){toast('Valor maior que o que falta ('+brl(saldoV(v))+')',3000);return}
    v.pg.push(ovFeeMake(val,forma,data));save();render();toast(saldoV(v)<=0?'Pago por completo em '+fd(data):'Recebimento parcial registrado em '+fd(data),2600)},
  pgall:(b,d,p)=>{
    let val=num($('pgGV').value);const data=$('pgGD').value||tdy(),forma=$('pgGF').value;
    if(!(val>0)){toast('Informe o valor recebido');return}
    const budgetSaleIds=pgBudgetSaleIds(p,p.orcs||[]);
    const vs=salesForAccounting().filter(v=>String(v.pid)===String(p.id)&&!budgetSaleIds.has(String(v.id))&&saldoV(v)>0).sort((a,b)=>String(a.data).localeCompare(String(b.data)));
    const max=vs.reduce((s,v)=>s+saldoV(v),0);
    if(val>max+0.005){toast('Valor maior que o total a receber ('+brl(max)+')',3000);return}
    vs.forEach(v=>{if(val<=0.004)return;const u=Math.min(val,saldoV(v));v.pg.push(ovFeeMake(u,forma,data));val=r2(val-u)});
    save();render();toast('Recebimento registrado em '+fd(data),2600)},
  pgplan:(b,d)=>{
    const v=db.vd.find(x=>x.id===d.id);if(!v)return;
    const sd=saldoV(v);if(!(sd>0)){toast('Nada a parcelar');return}
    const n=parseInt(document.querySelector(`[data-pgn="${esc(d.id)}"]`).value,10)||2,ini=document.querySelector(`[data-pgfst="${esc(d.id)}"]`).value||pgAddMes(tdy(),1);
    const pagas=(v.plano||[]).filter(x=>pgParPg(v,x)),base=r2(sd/n),pl=[];
    for(let i=0;i<n;i++)pl.push({id:uid(),venc:pgAddMes(ini,i),valor:i<n-1?base:r2(sd-base*(n-1))});
    v.plano=pagas.concat(pl);save();render();toast('Parcelamento em '+n+'x gerado',2400)},
  pgplanrm:(b,d)=>arm('pl'+d.id,()=>{const v=db.vd.find(x=>x.id===d.id);if(v){v.plano=(v.plano||[]).filter(x=>pgParPg(v,x))}save();render();toast('Parcelas em aberto canceladas')}),
  pgpar:(b,d)=>{
    const v=db.vd.find(x=>x.id===d.id),par=v&&(v.plano||[]).find(x=>x.id===d.par);if(!par)return;
    const data=document.querySelector(`[data-pgpd="${d.par}"]`).value||tdy(),forma=document.querySelector(`[data-pgpf="${d.par}"]`).value;
    const val=Math.min(num(par.valor),saldoV(v));if(!(val>0)){toast('Este atendimento já está quitado');return}
    const id=uid();v.pg.push(ovFeeMake(val,forma,data,id));par.pgid=id;save();render();toast('Parcela recebida em '+fd(data),2400)}
});

A.ovFeeSave=ovFeeSaveAction;
A.ovFinanceSave=ovFinanceSaveAction;
