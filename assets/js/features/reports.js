/* NexoDent 185 — relatórios de leitura, derivados dos dados já autorizados da clínica.
 * A navegação e o controle comercial aqui são apenas de interface. Não são
 * substitutos para RLS / RPC no Supabase. */
(function(){
 'use strict';
 // Paginação explícita: nunca considerar uma resposta truncada como caixa completo.
 async function fetchAllFinancial(base,clinic,max=20000){
  const pageSize=500, rows=[];
  for(let offset=0;offset<=max;offset+=pageSize){
   if(window.OralCloud?.clinicId!==clinic)throw Error('Clínica alterada durante a consulta.');
   const sep=base.includes('?')?'&':'?';
   const page=await window.OralCloud.request(base+sep+'limit='+pageSize+'&offset='+offset);
   if(!Array.isArray(page))throw Error('Resposta financeira inválida.');
   rows.push(...page);
   if(page.length<pageSize)return rows;
  }
  throw Error('Limite de segurança de '+max+' registros atingido. O fechamento foi bloqueado.');
 }
 const can = k => typeof pmLvl==='function' && pmLvl(k)>=1;
 const commercial = () => !window.OralCloud?.enabled || window.NexoModules?.isAllowed('reports') === true;
 // Não apresentar/exportar dados de uma clínica após a troca de contexto.
 let reportClinic = null;
 function clinicReady(){
  const id = window.OralCloud?.clinicId;
  if (!window.OralCloud?.enabled) return true;
  if (!id) return false;
  if (reportClinic === null) reportClinic = id;
  if (reportClinic !== id) return false;
  return true;
 }
 window.addEventListener('nexodent:modules-updated', e => {
  // A atualização de permissões não prova que os dados da nova clínica
  // já foram carregados; não redefinir o contexto de dados aqui.
 });
 const moduleAllowed = key => window.NexoModules?.isAllowed(key) !== false;
 const isBalance=type=>type==='balanceannual'||type==='balancemonthly';
 const usesFinancialSources=type=>isBalance(type)||type==='labpayments';
 let balanceSources=null;
 function balanceState(){
  const clinic=window.OralCloud?.clinicId;
  if(!balanceSources||balanceSources.clinic!==clinic)balanceSources={clinic,expenses:null,lab:null,errors:[],loading:false,attempted:false,loadedAt:0};
  return balanceSources;
 }
 function loadBalance(force=false){
  const state=balanceState();
  if(!clinicReady()||!usesFinancialSources(view.reportType)||!allowed(view.reportType)||state.loading||state.attempted&&!force)return;
  state.loading=true;state.attempted=true;state.errors=[];
  const filter='&clinic_id=eq.'+encodeURIComponent(state.clinic)+'&order=id.asc';
  const read=(key,label,request)=>request.then(rows=>{
   if(balanceSources===state)state[key]=rows;
  },error=>{
   if(balanceSources===state){state[key]=null;state.errors.push(label+': '+error.message);}
  });
  Promise.all([
   read('expenses','Despesas gerais',fetchAllFinancial('/rest/v1/nexodent_general_expenses?select=id,description,category,amount,reference_month,created_at,due_date,planned_paid_at,paid_at,voided_at,external_reference'+filter,state.clinic)),
   read('lab','Laboratório',Promise.all([
    fetchAllFinancial('/rest/v1/nexodent_lab_payment_events?select=id,source_order_id,amount,paid_at,payment_method,kind'+filter,state.clinic),
    fetchAllFinancial('/rest/v1/nexodent_lab_settlements?select=source_order_id,paid_amount,paid_at,payment_method&clinic_id=eq.'+encodeURIComponent(state.clinic)+'&order=source_order_id.asc',state.clinic)
   ]).then(([events,settlements])=>{state.labEvents=events;state.labSettlements=settlements;return labPaymentsWithLegacy(events,settlements);}))
  ]).then(()=>{
   if(balanceSources!==state)return;
   state.loading=false;state.loadedAt=Date.now();
   if(view.h==='reports'&&usesFinancialSources(view.reportType))render();
  });
 }
 function labPaymentsWithLegacy(events,settlements){
  const {cents,validDate}=window.NexoCashModel;
  const openingByOrder=new Map();
  for(const event of events){
   if(event.kind!=='opening')continue;
   const id=String(event.source_order_id);
   openingByOrder.set(id,(openingByOrder.get(id)||0)+cents(event.amount));
  }
  // A abertura espelha o saldo legado. Use a data da quitação original quando ela cobre esse saldo.
  const datedSettlements=settlements.filter(row=>{
   const amount=cents(row.paid_amount);
   return row.source_order_id&&amount>0&&validDate(row.paid_at)
    &&amount>=(openingByOrder.get(String(row.source_order_id))||0);
  });
  return [...events,...datedSettlements.map(row=>({
   id:'legacy-'+row.source_order_id,source_order_id:row.source_order_id,
   amount:row.paid_amount,paid_at:row.paid_at
  }))];
 }
 function ledgerStatus(state){
  if(state.loading)return 'Carregando dados financeiros…';
  if(state.errors.length)return 'Falha na consulta: '+state.errors.join(' · ')+'. Use Atualizar dados financeiros para tentar novamente.';
  return '';
 }
 const dateOK=(s,a,b)=>!!s && String(s).slice(0,10)>=a && String(s).slice(0,10)<=b;
 const validDate=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T12:00:00Z');return !Number.isNaN(d.getTime()) && d.toISOString().slice(0,10)===s;};
 const n=v=>typeof num==='function'?num(v):(Number(v)||0);
 const cash=v=>typeof brl==='function'?brl(v):Number(v||0).toFixed(2);
 const safe=v=>typeof esc==='function'?esc(String(v??'')):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const patient=id=>id==='avulso'?'Lançamento avulso':typeof pName==='function'?pName(id):'—';
 const dentist=id=>typeof dName==='function'?dName(id):'—';
 const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
 function dates(){const a=document.getElementById('nx-r-from')?.value||view.reportFrom||today().slice(0,7)+'-01';const b=document.getElementById('nx-r-to')?.value||view.reportTo||today();return [a,b]}
 const paymentTotal=(rows,match)=>rows.reduce((sum,row)=>sum+(match(row)?row.cents:0),0);
 function budgetDate(value){
  const raw=String(value||'').slice(0,10);
  return raw.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,(_,day,month,year)=>
   year+'-'+month.padStart(2,'0')+'-'+day.padStart(2,'0'));
 }
 function budgetMetrics(sales,a,b){
  const saleIds=new Map();
  for(const sale of sales){
   if(n(sale.valor)<=0)continue;
   const id=String(sale.pid);
   if(!saleIds.has(id))saleIds.set(id,new Set());
   saleIds.get(id).add(String(sale.id));
  }
  const counts={year:0,yearBilled:0,total:0,totalBilled:0};
  for(const patient of db.p||[]){
   const ids=saleIds.get(String(patient.id));
   const linkedBudgets=new Set((patient.trat||[]).filter(t=>t.vid&&ids?.has(String(t.vid))).map(t=>String(t.oid)));
   for(const budget of patient.orcs||[]){
    if(budget.archivedAt)continue;
    const day=budgetDate(budget.data);
    const inYear=validDate(day)&&dateOK(day,a,b);
    const billed=linkedBudgets.has(String(budget.id))||(budget.itens||[]).some(item=>
     [item.vid,item.paymentSaleId].some(id=>id&&ids?.has(String(id))));
    counts.total++;
    if(inYear)counts.year++;
    if(billed)counts.totalBilled++;
    if(inYear&&billed)counts.yearBilled++;
   }
  }
  return counts;
 }
 function annualIndicators(sales,sources,a,b,ready,asOf){
  const current=today();
  const now=asOf||current;
  const date=new Date(now+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()+30);
  const horizon=date.toISOString().slice(0,10);
  const month=new Date(now+'T12:00:00Z');
  month.setUTCDate(1);
  const currentMonth=month.toISOString().slice(0,10);
  month.setUTCMonth(month.getUTCMonth()-1);
  const priorMonth=month.toISOString().slice(0,10);
  month.setUTCMonth(month.getUTCMonth()+1,0);
  const priorMonthEnd=month.toISOString().slice(0,10);
  const amount=v=>Math.max(0,Math.round(n(v)*100));
  const fee=p=>amount(typeof ovFeeTax==='function'?ovFeeTax(p):p.taxaValor);
  const percent=(numerator,denominator)=>denominator>0?
   (numerator/denominator).toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:1}):'Indisponível';
  const money=v=>v===null?'Indisponível':cash(v/100);
  const sum=(list,fn)=>list.reduce((total,item)=>total+fn(item),0);
  const counts=budgetMetrics(sales,a,b);
  let open=0,overdue=0,incoming=0;
  const lookup=typeof ovBudgetLookup==='function'?ovBudgetLookup():null;
  const accounts=new Map();
  for(const sale of sales){
   if(!validDate(sale.data)||sale.data>now)continue;
   const ref=lookup&&ovBudgetRefForSale(sale,lookup);
   const key=ref?.budget||sale;
   if(!accounts.has(key))accounts.set(key,{
    value:amount(ref?total(ref.budget):sale.valor),paid:0,unassigned:0,plans:[]
   });
   const account=accounts.get(key);
   const paid=(sale.pg||[]).filter(p=>validDate(p.data)&&p.data<=now);
   const paidIds=new Set(paid.filter(p=>p.id).map(p=>String(p.id)));
   const receipts=sum(paid,p=>amount(p.valor));
   account.paid+=receipts;
   if(sale.budgetReceiptOnly)account.unassigned+=receipts;
   else{
    let left=Math.max(0,amount(sale.valor)-receipts);
    const plans=(sale.plano||[]).filter(p=>validDate(p.venc)&&(!p.pgid||!paidIds.has(String(p.pgid))))
     .sort((x,y)=>x.venc.localeCompare(y.venc));
    for(const plan of plans){
     const value=Math.min(left,amount(plan.valor));
     left-=value;
     account.plans.push({venc:plan.venc,value});
    }
   }
  }
  for(const account of accounts.values()){
   let remaining=Math.max(0,account.value-account.paid);
   open+=remaining;
   // Receipts made against the budget cover the oldest outstanding installments first.
   for(const plan of account.plans.sort((x,y)=>x.venc.localeCompare(y.venc))){
    const covered=Math.min(account.unassigned,plan.value);
    account.unassigned-=covered;
    const due=Math.min(remaining,plan.value-covered);
    remaining-=due;
    if(plan.venc<now)overdue+=due;
    else if(plan.venc<=horizon)incoming+=due;
   }
  }
  let cashBalance=null,projection=null,netFlow=null,margin=null,monthChange=null,plannedRatio='Indisponível';
  if(ready){
   const expenses=sources.expenses.filter(e=>!e.voided_at);
   const ledger=window.NexoCashModel.calculate({sales,commissions:db.cp||[],lab:sources.lab,
    expenses,from:'0001-01-01',to:'9999-12-31'});
   const receipts=sales.flatMap(sale=>sale.pg||[]);
   const net=(from,to)=>{
    const movements=sum(ledger.rows,row=>dateOK(row.date,from,to)?row.direction*row.cents:0);
    return movements-sum(receipts,p=>dateOK(p.data,from,to)?fee(p):0);
   };
   cashBalance=net('0001-01-01',now);
   const outgoing=sum(expenses,e=>(!e.paid_at||(now<current&&e.paid_at>now))&&dateOK(e.planned_paid_at||e.due_date,now,horizon)?amount(e.amount):0);
   projection=cashBalance+incoming-outgoing;
   netFlow=net(a,b<now?b:now);
   const received=sum(ledger.rows,row=>row.direction>0&&dateOK(row.date,a,b<now?b:now)?row.cents:0);
   margin=percent(netFlow,received);
   monthChange=net(currentMonth,now)-net(priorMonth,priorMonthEnd);
   const planned=expenses.filter(e=>dateOK(e.planned_paid_at||e.due_date,a,b));
   plannedRatio=percent(sum(planned,e=>dateOK(e.paid_at,a,b)&&e.paid_at<=now?amount(e.amount):0),
    sum(planned,e=>amount(e.amount)));
  }
  return [
   ['Orçamentos no ano',String(counts.year)],['Orçamentos do ano faturados',String(counts.yearBilled)],
   ['Orçamentos no histórico',String(counts.total)],['Orçamentos faturados no histórico',String(counts.totalBilled)],
   ['Saldo de caixa registrado hoje',money(cashBalance)],['Fluxo de caixa líquido do ano',money(netFlow)],
   ['Saldo estimado em 30 dias',money(projection)],['Recebíveis vencidos hoje',money(overdue)],
   ['Recebíveis vencidos (% do saldo em aberto)',percent(overdue,open)],
   ['Margem líquida de caixa do ano',margin??'Indisponível'],
   ['Despesas pagas vs. previstas no ano',plannedRatio],
   ['Variação do fluxo líquido vs. mês anterior',money(monthChange)]
  ];
 }
 function rows(type,a,b,asOf){
  if(type==='generalexpenses'){
   const source=window.NexoGeneralExpenses?.snapshot();
   return {heads:['Vencimento','Descrição','Categoria','Fornecedor','Valor','Situação'],items:source?.ready?source.rows.map(x=>[x.due_date||'',x.description,x.category,x.supplier||'',cash(n(x.amount)),x.paid_at?'Paga em '+x.paid_at:x.due_date&&x.due_date<today()?'Vencida':'Pendente']):[],summary:source?.ready?'Todas as despesas carregadas, sem filtro de período.':'Atualize as despesas antes de exportar.'};
  }
  if(type==='attendance'){const items=attendanceRows(a,b);return {heads:['Data','Situação','Procedimento','Tipo'],items:items.map(x=>[x.data,attendanceStatus(x),x.proc||'Não informado',x.tipo||'Não informado']),summary:Array.isArray(db.ag)?'Atendimentos concluídos e consultas registradas na agenda; bloqueios de aluguel não são considerados.':'Dados da agenda ainda não carregados.'};}

  const accounting=salesForAccounting();
  const sales=accounting.filter(v=>!v.budgetReceiptOnly&&dateOK(v.data,a,b));
  // Recebimentos do período devem considerar TODAS as vendas carregadas,
  // inclusive as realizadas antes do início do filtro.
  const pay=accounting.flatMap(v=>(Array.isArray(v.pg)?v.pg:[]).filter(x=>dateOK(x.data,a,b)).map(x=>({v,x})));
  const receivedPeriod=pay.reduce((t,z)=>t+n(z.x.valor),0);
  const salesTotal=sales.reduce((t,v)=>t+n(v.valor),0);
  const balance=sales.reduce((t,v)=>t+(typeof saldoV==='function'?saldoV(v):0),0);
  if(type==='laboratory'){
   const mirror=window.NexoLabRead;
   const ready=mirror?.loaded && mirror.clinicId===(window.OralCloud?.clinicId||'local');
   const all=ready?mirror.orders||[]:[];
   const items=all.filter(o=>dateOK(o.received_at||o.due_at,a,b));
   const total=items.filter(o=>o.status!=='Cancelado').reduce((sum,o)=>sum+n(o.laboratory_cost),0);
   const missing=items.filter(o=>!o.treatment_id&&o.status!=='Cancelado').length;
   const invalid=items.filter(o=>o.treatment_id&&!((db.p||[]).find(p=>String(p.id)===String(o.patient_id))?.trat||[]).some(t=>String(t.id)===String(o.treatment_id))).length;
   return {heads:['Data referência','Paciente','Laboratório','Trabalho','Situação','Tratamento vinculado','Custo'],items:items.map(o=>[o.received_at||o.due_at||'',patient(o.patient_id),o.laboratory||'',o.work_description||'',o.status||'',o.treatment_id||'Não vinculado',cash(o.laboratory_cost)]),summary:ready?`Custos cadastrados de trabalhos não cancelados: ${cash(total)} · Sem vínculo: ${missing} · Vínculos não encontrados: ${invalid}. Data de referência: recebimento, ou previsão se não recebido. Valores informativos, não representam despesas pagas; NÃO são somados ao caixa.`:'Dados do laboratório ainda não carregados. Clique em “Carregar laboratório” para consultar. Nenhuma despesa é lançada.'};
  }
  if(type==='labledger'){
   const mirror=window.NexoLabRead;
   const ready=mirror?.loaded && mirror.clinicId===(window.OralCloud?.clinicId||'local');
   const all=ready?(mirror.orders||[]):[];
   // Identificador estável por trabalho: editar não cria outra obrigação.
   const active=all.filter(o=>o.status!=='Cancelado' && n(o.laboratory_cost)>0);
   const entries=active.filter(o=>dateOK(o.received_at||o.due_at,a,b));
   const total=entries.reduce((sum,o)=>sum+n(o.laboratory_cost),0);
   const unlinked=entries.filter(o=>!o.treatment_id).length;
   const undated=active.filter(o=>!o.received_at&&!o.due_at).length;
   return {heads:['Identificador da obrigação','Data referência','Paciente','Laboratório','Trabalho','Tratamento','Custo previsto','Situação'],items:entries.map(o=>['LAB-'+o.id,o.received_at||o.due_at,patient(o.patient_id),o.laboratory||'',o.work_description||'',o.treatment_id||'Sem vínculo',cash(o.laboratory_cost),o.status||'']),summary:ready?`Obrigações laboratoriais previstas no período: ${cash(total)} · ${entries.length} trabalho(s) · ${unlinked} sem tratamento vinculado · ${undated} sem data (fora do período). Cada trabalho tem uma única referência LAB-ID. Alterações de custo atualizam a mesma referência. Não são despesas pagas, não movimentam caixa e não devem ser somadas novamente ao custo do tratamento.`:'Carregue o laboratório para consultar obrigações financeiras. Não houve lançamento no caixa.'};
  }
  if(type==='labposting'){
   const id=window.OralCloud?.clinicId,ready=labEventsClinic===id&&labMatchesClinic===id&&labPostedClinic===id;
   const postedIds=new Set(labPosted.map(x=>String(x.event_id)));
   const items=ready?labEvents.filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)):[];
   const posted=items.filter(x=>postedIds.has(String(x.id)));
   const manual=items.filter(x=>labMatches[String(x.id)]?.status==='manual');
   const eligible=items.filter(x=>!postedIds.has(String(x.id))&&labMatches[String(x.id)]?.status!=='manual');
   return {heads:['Data','Parcela','Trabalho','Valor','Conciliação','Referência'],items:items.map(x=>{const m=labMatches[String(x.id)];const p=labPosted.find(z=>String(z.event_id)===String(x.id));return [x.paid_at,x.id,'LAB-'+x.source_order_id,cash(x.amount),p?'Registrada no livro auxiliar':m?.status==='manual'?'Despesa manual existente':'Aguardando conferência',p?.id||m?.manual_reference||'—']}),summary:ready?`Livro auxiliar: ${posted.length} parcela(s) registrada(s) (${cash(posted.reduce((t,x)=>t+n(x.amount),0))}) · ${manual.length} conciliada(s) manualmente · ${eligible.length} aguardando conferência. Apenas pagamentos individuais, sem saldos de abertura. Este livro NÃO é o caixa geral e NÃO altera saldos bancários.`:'Carregue parcelas, conciliações e livro auxiliar para consultar. Nenhuma despesa foi criada.'};
  }
  if(type==='labmatching'){
   const id=window.OralCloud?.clinicId,ready=labEventsClinic===id&&labMatchesClinic===id;
   const entries=ready?labEvents.filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)):[];
   const matched=entries.filter(x=>labMatches[String(x.id)]?.status==='manual');
   const pending=entries.filter(x=>!labMatches[String(x.id)]||labMatches[String(x.id)].status==='pending');
   return {heads:['Data','Parcela','Trabalho','Valor','Situação','Referência manual'],items:entries.map(x=>{const m=labMatches[String(x.id)];return [x.paid_at,x.id,'LAB-'+x.source_order_id,cash(x.amount),m?.status==='manual'?'Despesa manual conciliada':'Pendente de conferência',m?.manual_reference||'—']}),summary:ready?`Parcelas: ${entries.length} · Conciliadas manualmente: ${matched.length} (${cash(matched.reduce((t,x)=>t+n(x.amount),0))}) · Pendentes: ${pending.length} (${cash(pending.reduce((t,x)=>t+n(x.amount),0))}). Conciliação documental: não lança despesas nem altera o caixa. Saldos de abertura excluídos.`:'Clique em Carregar laboratório para consultar parcelas e conciliações. Nenhuma despesa é lançada.'};
  }
  if(type==='labhistory'){
   const ready=labEventsClinic===window.OralCloud?.clinicId;const items=ready?labEvents.filter(x=>dateOK(x.paid_at,a,b)):[];
   const total=items.reduce((t,x)=>t+n(x.amount),0);
   return {heads:['Identificador','Data','Trabalho','Tipo','Forma','Valor'],items:items.map(x=>[x.id,x.paid_at,'LAB-'+x.source_order_id,x.kind==='opening'?'Saldo anterior':'Pagamento individual',x.payment_method||'—',cash(x.amount)]),summary:ready?`Histórico individual: ${items.length} registro(s), total ${cash(total)} no período. Saldo anterior corresponde a pagamentos já cadastrados antes desta atualização. Os valores NÃO são lançados no caixa automaticamente.`:'Carregue o histórico para consultar pagamentos individuais. Nenhuma despesa foi criada.'};
  }
  if(type==='labreconcile'){
   const id=window.OralCloud?.clinicId, mirror=window.NexoLabRead;
   const ready=mirror?.loaded&&mirror.clinicId===id&&labSettlementClinic===id&&labEventsClinic===id;
   const orders=ready?(mirror.orders||[]).filter(o=>o.status!=='Cancelado'&&dateOK(o.received_at||o.due_at,a,b)):[];
   const items=orders.map(o=>{const cost=n(o.laboratory_cost),p=labPaidForOrder(o.id);return {o,cost,p,balance:Math.max(0,cost-p.paid),excess:Math.max(0,p.paid-cost)}});
   const total=items.reduce((t,x)=>t+x.cost,0),paid=items.reduce((t,x)=>t+x.p.paid,0),pending=items.reduce((t,x)=>t+x.balance,0);
   const excess=items.filter(x=>x.excess>0.009).length;
   return {heads:['Trabalho','Paciente','Laboratório','Custo','Pago (sem duplicar abertura)','Pendente','Diferença a conferir'],items:items.map(x=>['LAB-'+x.o.id,patient(x.o.patient_id),x.o.laboratory||'',cash(x.cost),cash(x.p.paid),cash(x.balance),x.excess>0.009?cash(x.excess):'—']),summary:ready?`Conciliação por trabalho: custo ${cash(total)} · pago ${cash(paid)} · pendente ${cash(pending)} · ${excess} trabalho(s) com pagamento acima do custo. O saldo de abertura do histórico e o pagamento legado são a MESMA origem e contam uma única vez. Valores de controle: NÃO geram despesas no caixa.`:'Clique em Carregar laboratório para consultar os dados. Nenhum lançamento financeiro foi criado.'};
  }
  if(type==='labexpenses'){
   const ready=labExpenseClinic===window.OralCloud?.clinicId;
   const items=ready?labExpenseRows.filter(x=>dateOK(x.paid_at,a,b)):[];
   const total=items.reduce((t,x)=>t+n(x.amount),0);
   return {heads:['Referência da parcela','Data','Paciente','Laboratório','Trabalho','Forma','Saída efetiva'],items:items.map(x=>[x.source_reference,x.paid_at,patient(x.patient_id),x.laboratory||'',x.work_description||'',x.payment_method||'',cash(x.amount)]),summary:ready?`Pagamentos individuais após implantação do histórico: ${cash(total)} · ${items.length} parcela(s) no período. Cada parcela aparece uma vez pelo seu ID. Saldos antigos (opening) são excluídos para não duplicar pagamentos históricos. Este é um razão auxiliar de saídas laboratoriais; NÃO foi inserido no caixa geral nem reconciliado com despesas manuais.`:'Clique em “Carregar laboratório” para consultar as saídas efetivas por parcela. Nenhum lançamento foi criado no caixa geral.'};
  }
  if(type==='labpayments'){
   const data=labPeriodData(a,b);
   return {heads:['Data do pagamento','Laboratório','Descrição','Origem','Valor pago'],items:data.ready?data.payments.map(row=>[row.date,labPaymentName(row),row.description||'Pagamento ao laboratório',row.source,cash(row.cents/100)]):[],summary:data.ready?'Pagamentos efetivos no período: '+cash(data.total/100)+' · '+data.payments.length+' registro(s). Valores conciliados sem duplicar despesas vinculadas.':'Pagamentos indisponíveis: aguarde a consulta financeira.'};
  }
  if(type==='labcash'){
   const id=window.OralCloud?.clinicId;
   const ready=labCashClinic===id;
   const items=ready?labCashRows.filter(x=>dateOK(x.paid_at,a,b)):[];
   const total=items.reduce((t,x)=>t+n(x.paid_amount),0);
   const noDate=ready?labCashRows.filter(x=>n(x.paid_amount)>0&&!x.paid_at).length:0;
   return {heads:['Referência única','Data de pagamento','Paciente','Laboratório','Trabalho','Forma','Valor pago'],items:items.map(x=>[x.source_reference,x.paid_at,patient(x.patient_id),x.laboratory||'',x.work_description||'',x.payment_method||'',cash(x.paid_amount)]),summary:ready?`Saídas laboratoriais conciliadas no período: ${cash(total)} · ${items.length} registro(s) · ${noDate} sem data. Valores derivados dos pagamentos laboratoriais registrados, sem lançamentos duplicados. NÃO somar novamente a despesas manuais existentes. Não representa extrato bancário.`:'Clique em “Carregar pagamentos” para consultar os pagamentos laboratoriais. Nenhum lançamento foi criado.'};
  }
  // 265: visão de conciliação por parcela. Não confundir o livro auxiliar com o caixa geral.
  if(type==='cashverified'){
   const id=window.OralCloud?.clinicId;
   const ready=labEventsClinic===id&&labMatchesClinic===id&&labPostedClinic===id;
   const events=ready?labEvents.filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)):[];
   const posted=new Map(labPosted.map(x=>[String(x.event_id),x]));
   const seen=new Set();let manual=0,aux=0,pending=0,conflict=0;
   const items=events.filter(x=>{const key=String(x.id);if(seen.has(key))return false;seen.add(key);return true}).map(x=>{
    const match=labMatches[String(x.id)],post=posted.get(String(x.id));
    const isManual=match?.status==='manual';
    const status=isManual&&post?'CONFLITO: manual e auxiliar':isManual?'Conciliada com despesa manual':post?'Registrada no livro auxiliar':'Sem conciliação';
    const value=n(x.amount);
    if(isManual&&post)conflict+=value;
    else if(isManual)manual+=value;
    else if(post)aux+=value;
    else pending+=value;
    return [x.paid_at,x.id,'LAB-'+x.source_order_id,cash(value),status,isManual?match.manual_reference||'—':post?.id||'—'];
   });
   return {heads:['Data','ID da parcela','Trabalho','Valor pago','Classificação','Referência'],items,
    summary:ready?`Conciliação das parcelas: ${cash(manual)} vinculados a despesas manuais · ${cash(aux)} no livro auxiliar · ${cash(pending)} sem conciliação · ${cash(conflict)} em conflito (conferir antes de contabilizar). ${items.length} parcela(s) única(s). Livro auxiliar NÃO é caixa geral. Não somar despesas manuais novamente. Não inclui saldos anteriores nem outras despesas da clínica. Nenhum lançamento foi criado.`:'Carregue histórico, conciliações e livro auxiliar para obter o quadro completo. Nenhum lançamento será criado.'};
  }
  // 266: caixa operacional de conferência. Cada parcela é contada no máximo uma vez.
  // Não existe tabela de despesas gerais neste projeto; por isso este painel não
  // deve ser apresentado como saldo bancário ou caixa contábil definitivo.
  if(type==='cashcontrol'){
   const id=window.OralCloud?.clinicId;
   const ready=labEventsClinic===id&&labMatchesClinic===id&&labPostedClinic===id;
   const income=pay.filter(z=>n(z.x.valor)>0).map(z=>({date:z.x.data||'',kind:'Entrada de paciente',ref:String(z.v.id||''),desc:patient(z.v.pid)+' — '+(z.v.proc||''),value:n(z.x.valor),group:'in'}));
   const posted=new Map(ready?labPosted.map(x=>[String(x.event_id),x]):[]);
   const seen=new Set();
   const expenses=(ready?labEvents:[]).filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)).filter(x=>{const k=String(x.id);if(seen.has(k))return false;seen.add(k);return true}).map(x=>{
    const match=labMatches[String(x.id)],post=posted.get(String(x.id));
    const manual=match?.status==='manual';
    const group=manual&&post?'conflict':manual?'manual':post?'aux':'pending';
    const status={conflict:'CONFLITO: manual + auxiliar',manual:'Despesa manual conciliada',aux:'Livro auxiliar confirmado',pending:'Pagamento sem conciliação'}[group];
    return {date:x.paid_at||'',kind:status,ref:String(x.id),desc:'LAB-'+x.source_order_id,value:n(x.amount),group};
   });
   const total=group=>expenses.filter(x=>x.group===group).reduce((t,x)=>t+x.value,0);
   const entries=income.reduce((t,x)=>t+x.value,0),manual=total('manual'),aux=total('aux'),pending=total('pending'),conflict=total('conflict');
   const confirmed=manual+aux;
   const combined=[...income,...expenses].sort((x,y)=>String(x.date).localeCompare(String(y.date)||'')||x.kind.localeCompare(y.kind));
   return {heads:['Data','Classificação','Referência','Descrição','Entrada','Saída','Situação'],items:combined.map(x=>[x.date,x.kind,x.ref,x.desc,x.group==='in'?cash(x.value):'—',x.group!=='in'?cash(x.value):'—',x.group==='pending'?'Pendente':x.group==='conflict'?'Revisar':x.group==='in'?'Recebido':'Conferido']),
    summary:ready?`Entradas de pacientes: ${cash(entries)} · Saídas laboratoriais conciliadas: ${cash(confirmed)} (manuais ${cash(manual)} + livro auxiliar ${cash(aux)}) · Pagamentos ainda sem conciliação: ${cash(pending)} · Conflitos: ${cash(conflict)} · Diferença operacional parcial (entradas menos saídas conciliadas): ${cash(entries-confirmed)}. Os valores pendentes e em conflito NÃO entram na diferença. Despesas manuais são apenas referências declaradas, não validadas contra extrato. Este painel NÃO inclui despesas operacionais gerais, taxas ou comissões pagas e NÃO representa saldo bancário. Nenhum lançamento é criado.`:'Entradas de pacientes: '+cash(entries)+'. Carregue histórico, conciliações e livro auxiliar para calcular saídas. Nenhum lançamento é criado.'};
  }
  // 268: consolidação somente leitura. Pagamentos de laboratório conciliados manualmente
  // são presumidos cobertos pelas despesas gerais; jamais somar os dois automaticamente.
  if(type==='cashcomplete'){
   const id=window.OralCloud?.clinicId;
   const exp=window.NexoGeneralExpenses?.snapshot();
   const ready=!!exp?.ready && labEventsClinic===id && labMatchesClinic===id && labPostedClinic===id;
   const income=pay.filter(z=>n(z.x.valor)>0).map(z=>({date:z.x.data,kind:'Recebimento de paciente',ref:String(z.v.id||''),desc:patient(z.v.pid),in:n(z.x.valor),out:0}));
   const general=exp?.ready?exp.rows.filter(x=>x.paid_at&&dateOK(x.paid_at,a,b)).map(x=>({date:x.paid_at,kind:'Despesa geral paga',ref:String(x.id),desc:(x.category||'Outros')+' — '+(x.description||''),in:0,out:n(x.amount)})):[];
   const posted=new Set((ready?labPosted:[]).map(x=>String(x.event_id)));
   const seen=new Set(),lab=ready?labEvents.filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)&&n(x.amount)>0).filter(x=>{const k=String(x.id);if(seen.has(k))return false;seen.add(k);return true;}):[];
   // 271: vinculação explícita LABPAY-ID entre despesa geral e parcela laboratorial.
   // Somente vínculos pagos e com valor idêntico eliminam a duplicação.
   const generalLabRefs=new Map();
   for(const x of (exp?.ready?exp.rows:[])){
    const ref=String(x.external_reference||'').trim();
    if(!ref.startsWith('LABPAY-'))continue;
    if(!generalLabRefs.has(ref))generalLabRefs.set(ref,[]);
    generalLabRefs.get(ref).push(x);
   }
   const labLinked=new Set(),labLinkWarnings=[];
   for(const x of lab){
    const ref='LABPAY-'+String(x.id),matches=generalLabRefs.get(ref)||[];
    if(!matches.length)continue;
    if(matches.length===1&&matches[0].paid_at&&Math.abs(n(matches[0].amount)-n(x.amount))<0.005){
     // Caixa por data: só substituir a parcela por despesa geral se ambas
     // estiverem no MESMO período de apuração. Datas diferentes exigem revisão.
     if(dateOK(matches[0].paid_at,a,b))labLinked.add(String(x.id));
     else labLinkWarnings.push(ref+' (despesa geral quitada fora do período da parcela; confira datas)');
    }else labLinkWarnings.push(ref+' (valor, pagamento ou vínculo divergente)');
   }
   const allLabIds=new Set((ready?labEvents:[]).map(x=>'LABPAY-'+String(x.id)));
   const labOutsideLinks=[...generalLabRefs.keys()].filter(ref=>!allLabIds.has(ref));
   const auxiliary=lab.filter(x=>posted.has(String(x.id))&&labMatches[String(x.id)]?.status!=='manual'&&!labLinked.has(String(x.id))).map(x=>({date:x.paid_at,kind:'Laboratório · livro auxiliar',ref:String(x.id),desc:'LAB-'+x.source_order_id,in:0,out:n(x.amount)}));
   // Auditoria cruzada: conciliação manual não equivale a despesa comprovada.
   // Validar existência, quitação e valor no cadastro de despesas gerais.
   const expenseById=new Map((exp?.ready?exp.rows:[]).map(x=>[String(x.id),x]));
   const manualWarnings=[];
   for(const x of lab){
    const match=labMatches[String(x.id)];
    if(match?.status!=='manual')continue;
    const ref=String(match.manual_reference||'').trim();
    const expense=expenseById.get(ref)||(generalLabRefs.get('LABPAY-'+String(x.id))||[])[0];
    if(!expense)manualWarnings.push('LABPAY-'+x.id+' (despesa manual não localizada; confira a referência)');
    else if(!expense.paid_at||Math.abs(n(expense.amount)-n(x.amount))>=0.005)
     manualWarnings.push('LABPAY-'+x.id+' (despesa manual não paga ou valor divergente)');
    else if(!dateOK(expense.paid_at,a,b))
     manualWarnings.push('LABPAY-'+x.id+' (despesa manual quitada fora do período da parcela; confira datas)');
   }
   const manual=lab.filter(x=>labMatches[String(x.id)]?.status==='manual'&&!posted.has(String(x.id)));
   const conflict=lab.filter(x=>labMatches[String(x.id)]?.status==='manual'&&posted.has(String(x.id)));
   const pending=lab.filter(x=>labMatches[String(x.id)]?.status!=='manual'&&!posted.has(String(x.id))&&!labLinked.has(String(x.id)));
   // 269: repasses efetivamente registrados, não comissões apenas geradas.
   // Não criar lançamentos: a fonte permanece db.cp, com data do pagamento.
   const commissionPayments=(db.cp||[]).filter(x=>dateOK(x.data,a,b)&&n(x.valor)>0).map(x=>({
    date:x.data,kind:'Repasse pago ao dentista',ref:'CP-'+String(x.id||''),
    desc:dentist(x.dt)+(x.obs?' — '+x.obs:''),in:0,out:n(x.valor)
   }));
   // 270: excluir apenas repasses com vínculo explícito e valor correspondente.
   // Divergências ficam visíveis para conferência e NÃO são abatidas automaticamente.
   const generalByRef=new Map();
   for(const x of (exp?.ready?exp.rows:[])){
    const ref=String(x.external_reference||'').trim();
    if(!ref.startsWith('CP-'))continue;
    if(!generalByRef.has(ref))generalByRef.set(ref,[]);
    generalByRef.get(ref).push(x);
   }
   const linked=new Set(),linkWarnings=[];
   for(const x of commissionPayments){
    const matches=generalByRef.get(x.ref)||[];
    if(!matches.length)continue;
    if(matches.length===1&&matches[0].paid_at&&Math.abs(n(matches[0].amount)-x.out)<0.005){
     if(dateOK(matches[0].paid_at,a,b))linked.add(x.ref);
     else linkWarnings.push(x.ref+' (despesa geral quitada fora do período do repasse; confira datas)');
    }else linkWarnings.push(x.ref+' (valor, pagamento ou vínculo divergente)');
   }
   const unmatchedRepasses=commissionPayments.filter(x=>!linked.has(x.ref));
   const allCommissionRefs=new Set((db.cp||[]).map(x=>'CP-'+String(x.id||'')));
   const outsidePeriodLinks=(exp?.ready?exp.rows:[]).filter(x=>x.paid_at&&dateOK(x.paid_at,a,b)&&String(x.external_reference||'').startsWith('CP-')&&!allCommissionRefs.has(String(x.external_reference))); 
   // Uma despesa geral cadastrada manualmente como repasse pode já conter
   // esse pagamento. Não presumir equivalência apenas por data/valor.
   const potentialOverlap=general.filter(x=>!x.ref || !linked.has(String((exp?.rows||[]).find(e=>String(e.id)===x.ref)?.external_reference||''))).filter(x=>/comiss[aã]o|repasse|dentista|profissional/i.test([x.desc,x.kind].join(' ')));
   const entries=income.reduce((t,x)=>t+x.in,0),other=general.reduce((t,x)=>t+x.out,0),labor=auxiliary.reduce((t,x)=>t+x.out,0),repasses=unmatchedRepasses.reduce((t,x)=>t+x.out,0);
   const unpaid=(exp?.ready?exp.rows:[]).filter(x=>!x.paid_at&&x.due_date&&x.due_date<=b);
   const unpaidAmount=unpaid.reduce((t,x)=>t+n(x.amount),0);
   const overdue=unpaid.filter(x=>x.due_date<today());
   const overdueAmount=overdue.reduce((t,x)=>t+n(x.amount),0);
   const audits=[...labLinkWarnings,...linkWarnings,...manualWarnings];
   const issues=audits.length+labOutsideLinks.length+outsidePeriodLinks.length+potentialOverlap.length+conflict.length;
   const limited=!!exp?.ready&&exp.rows.length>=2000;
   const reliable=ready&&!limited&&issues===0&&pending.length===0;
   const dashboard={ready:reliable,entries,other,labor,repasses,result:entries-other-labor-repasses,unpaidAmount,overdueAmount,unpaidCount:unpaid.length,overdueCount:overdue.length,pendingLab:pending.length,conflicts:issues,limited};
   const all=reliable?[...income,...general,...auxiliary,...unmatchedRepasses].sort((x,y)=>String(x.date).localeCompare(String(y.date))||x.kind.localeCompare(y.kind)):[];
   return {dashboard,heads:['Data','Origem','Referência','Descrição','Entrada','Saída'],items:all.map(x=>[x.date,x.kind,x.ref,x.desc,x.in?cash(x.in):'—',x.out?cash(x.out):'—']),
    summary:ready?`${!reliable?'ATENÇÃO: CONCILIAÇÃO INCOMPLETA; RESULTADO APENAS ESTIMADO, NÃO UTILIZE PARA FECHAMENTO. ':''}${limited?'ATENÇÃO: DADOS INCOMPLETOS, NÃO UTILIZE O RESULTADO PARA FECHAMENTO. ':''}${issues?'ATENÇÃO: '+issues+' POSSÍVEIS INCONSISTÊNCIAS; CONCILIE ANTES DE FECHAR O CAIXA. ':''}Entradas recebidas: ${cash(entries)} · Despesas gerais pagas: ${cash(other)} · Laboratório no livro auxiliar (sem conciliação manual): ${cash(labor)} · Repasses pagos sem vínculo confirmado: ${cash(repasses)} · Repasses vinculados a despesas gerais: ${linked.size} · Parcelas laboratoriais vinculadas a despesas gerais: ${labLinked.size} · Resultado operacional estimado: ${cash(entries-other-labor-repasses)}. ${manualWarnings.length?'CONCILIAÇÕES MANUAIS NÃO VALIDADAS: '+manualWarnings.join(', ')+'. ':''}${labLinkWarnings.length?'VÍNCULOS LABORATORIAIS DIVERGENTES: '+labLinkWarnings.join(', ')+'. ':''}${labOutsideLinks.length?'ATENÇÃO: '+labOutsideLinks.length+' referência(s) LABPAY- sem parcela correspondente no período; confira datas. ':''}${linkWarnings.length?'VÍNCULOS DIVERGENTES: '+linkWarnings.join(', ')+'. ':''}${outsidePeriodLinks.length?'ATENÇÃO: '+outsidePeriodLinks.length+' despesa(s) com vínculo CP- não tiveram repasse correspondente no período; confira datas e referências. ':''}${potentialOverlap.length?'ATENÇÃO: '+potentialOverlap.length+' despesa(s) geral(is) podem já incluir repasses; confira antes de usar o resultado. ':''} Laboratório conciliado manualmente: ${manual.length} parcela(s) (${cash(manual.reduce((t,x)=>t+n(x.amount),0))}) — NÃO somadas novamente. Pendentes: ${pending.length} (${cash(pending.reduce((t,x)=>t+n(x.amount),0))}); conflitos: ${conflict.length} (${cash(conflict.reduce((t,x)=>t+n(x.amount),0))}) — excluídos. ATENÇÃO: conciliação manual é declaratória, não confirma a existência da despesa geral; confira referências. Comissões apenas geradas não entram no caixa; somente pagamentos de repasses registrados. Contas a pagar até o fim do período: ${cash(unpaidAmount)} (${unpaid.length}); vencidas hoje: ${cash(overdueAmount)} (${overdue.length}). ${limited?'ATENÇÃO: limite de 2.000 despesas alcançado, dados possivelmente incompletos. ':''}Taxas e saldo bancário não são apurados. Nenhuma despesa é criada.`:'Clique em “Carregar dados financeiros” para consultar despesas gerais e pagamentos laboratoriais. Resultado indisponível até concluir o carregamento; nenhuma despesa será criada.'};
  }
  if(type==='cashflow'){
   const id=window.OralCloud?.clinicId;
   const loaded=labExpenseClinic===id;
   const income=pay.filter(z=>n(z.x.valor)>0).map(z=>({date:z.x.data||'',kind:'Entrada · paciente',ref:String(z.v.id||''),description:patient(z.v.pid)+' — '+(z.v.proc||'Atendimento'),amount:n(z.x.valor)}));
   const expense=loaded?labExpenseRows.filter(x=>dateOK(x.paid_at,a,b)&&n(x.amount)>0).map(x=>({date:x.paid_at||'',kind:'Saída · laboratório',ref:x.source_reference||'',description:(x.laboratory||'Laboratório')+' — '+patient(x.patient_id),amount:-n(x.amount)})):[];
   const combined=[...income,...expense].sort((x,y)=>String(x.date).localeCompare(String(y.date))||x.kind.localeCompare(y.kind));
   const entradas=income.reduce((t,x)=>t+x.amount,0),saidas=expense.reduce((t,x)=>t-x.amount,0);
   return {heads:['Data','Tipo','Referência','Descrição','Entrada','Saída'],items:combined.map(x=>[x.date,x.kind,x.ref,x.description,x.amount>0?cash(x.amount):'—',x.amount<0?cash(-x.amount):'—']),summary:loaded?`Entradas registradas: ${cash(entradas)} · Pagamentos laboratoriais individuais: ${cash(saidas)} · Diferença parcial: ${cash(entradas-saidas)}. NÃO representa saldo bancário ou lucro: outras despesas, taxas e repasses não estão incluídos. Pagamentos antigos (opening) são excluídos. Nenhum lançamento é criado ou duplicado.`:'Carregue as parcelas do laboratório para incluir saídas. Entradas dos pacientes já carregadas: '+cash(entradas)+'. Resultado incompleto até carregar o laboratório.'};
  }
  if(type==='balancedentists'){
   const sales=salesForAccounting().filter(v=>dateOK(v.data,a,b));
   const payments=(db.cp||[]).filter(p=>dateOK(p.data,a,b));
   const ids=new Set([...sales.map(v=>String(v.dt||'')),...payments.map(p=>String(p.dt||''))].filter(Boolean));
   const result=[...ids].sort((x,y)=>dentist(x).localeCompare(dentist(y),'pt-BR')).map(id=>{
    const own=sales.filter(v=>String(v.dt||'')===id);
    const paid=payments.filter(p=>String(p.dt||'')===id).reduce((t,p)=>t+n(p.valor),0);
    const produced=own.reduce((t,v)=>t+n(v.valor),0);
    const commission=own.reduce((t,v)=>t+n(v.rep),0);
    const received=own.reduce((t,v)=>t+(typeof recebido==='function'?n(recebido(v)):0),0);
    const fees=own.reduce((t,v)=>t+(v.pg||[]).reduce((s,p)=>s+(typeof ovFeeTax==='function'?n(ovFeeTax(p)):n(p.taxaValor)),0),0);
    return [dentist(id),String(own.length),cash(produced),cash(received),cash(fees),cash(commission),cash(paid),'Não apurado'];
   });
   return {heads:['Dentista','Procedimentos','Produção no período','Recebido até hoje dessas vendas','Taxas até hoje dessas vendas','Comissão gerada','Repasses pagos no período','Lucro líquido'],items:result,summary:'Relatório de produção por dentista, somente leitura. Recebido e taxas até hoje incluem pagamentos posteriores ao período; repasses pagos podem corresponder a produções antigas. Lucro líquido não apurado: despesas e custos laboratoriais compartilhados ou sem vínculo não podem ser atribuídos com segurança. Confira possíveis taxas já lançadas como despesas antes de qualquer fechamento.'};
  }
  if(type==='balanceannual'){
   const sales=salesForAccounting(),sources=balanceState();
   const ready=sources.expenses!==null&&sources.lab!==null&&!!window.NexoCashModel;
   const total=(arr,fn)=>arr.reduce((s,x)=>s+fn(x),0);
   const sold=total(sales.filter(v=>dateOK(v.data,a,b)),v=>n(v.valor));
   const receipts=sales.flatMap(v=>(v.pg||[]).filter(p=>dateOK(p.data,a,b)));
   const received=total(receipts,p=>n(p.valor));
   const fees=total(receipts,p=>typeof ovFeeTax==='function'?n(ovFeeTax(p)):n(p.taxaValor));
   let general=null,marketing=null,lab=null,dentists=null,result=null,warnings=0;
   if(window.NexoCashModel){
    const ledger=window.NexoCashModel.calculate({sales,commissions:db.cp||[],lab:sources.lab||[],expenses:sources.expenses||[],from:a,to:b});
    const {isLabPayment,isDentistPayment}=window.NexoCashModel;
    if(sources.expenses!==null){
     const generalRows=ledger.rows.filter(x=>x.direction<0&&x.source==='Despesa manual'&&!isLabPayment(x)&&!isDentistPayment(x));
     general=total(generalRows,x=>x.cents)/100;
     marketing=paymentTotal(generalRows,x=>['marketing','marketing digital'].includes(window.NexoCashModel.categoryKey(x.category)))/100;
    }
    if(ready)lab=paymentTotal(ledger.rows,isLabPayment)/100;
    if(sources.expenses!==null)dentists=paymentTotal(ledger.rows,isDentistPayment)/100;
    if(ready)result=received-general-lab-dentists-fees;
    warnings=ledger.warnings.length;
   }
   const year=a.slice(0,4);
   const indicators=annualIndicators(sales,sources,a,b,ready,asOf);
   const display=v=>v===null?'Indisponível':cash(v);
   return {heads:['Indicador','Total do ano'],items:[
    ['Vendas realizadas',cash(sold)],['Recebimentos de pacientes',cash(received)],
    ['Despesas gerais pagas',display(general)],['Marketing digital (incluído nas despesas gerais)',display(marketing)],['Laboratórios pagos',display(lab)],
    ['Dentistas pagos',display(dentists)],['Taxas de recebimento',cash(fees)],
    ['Resultado financeiro operacional',display(result)],...indicators
   ],dashboard:{year,sold,received,general,marketing,lab,dentists,fees,result},indicators,
   summary:'Consolidado de '+year+'. Vendas são registradas pela data da venda; pagamentos e repasses pela data do pagamento. '+(ready?'Fontes financeiras carregadas. ':'O resultado será exibido quando as duas fontes de saídas forem carregadas. ')+(warnings?'Existem '+warnings+' alerta(s) de conciliação a conferir. ':'')+'Marketing digital já faz parte das despesas gerais. As despesas gerais seguem a competência de referência do módulo de caixa. Valores já vinculados a repasses e laboratório não são somados novamente. O resultado é operacional, não lucro contábil. Orçamentos ativos são agrupados pela criação e faturados quando vinculados a uma venda válida. O saldo de caixa acumula movimentações registradas, sem saldo bancário de abertura. A projeção soma parcelas a receber com vencimento e desconta despesas gerais agendadas nos próximos 30 dias. A margem de caixa divide o fluxo líquido pelos recebimentos. A comparação mensal usa o mês atual até hoje e o mês anterior completo. Despesas pagas vs. previstas usa as contas cadastradas com vencimento ou pagamento planejado no ano.'};
  }
  if(type==='balancemonthly'){
   const sales=salesForAccounting();
   const sources=balanceState();
   const expensesReady=sources.expenses!==null;
   const labReady=sources.lab!==null;
   const ledgerReady=expensesReady&&labReady&&!!window.NexoCashModel;
   const yearPattern=/^\d{4}-\d{2}-\d{2}$/;
   const years=new Set();
   const includeYear=value=>{const d=String(value||'').slice(0,10);if(yearPattern.test(d)&&validDate(d))years.add(d.slice(0,4));};
   for(const v of sales){includeYear(v.data);for(const p of (v.pg||[]))includeYear(p.data);}
   for(const e of sources.expenses||[]){includeYear(e.paid_at);includeYear(e.due_date);}
   for(const e of sources.lab||[])includeYear(e.paid_at);
   for(const p of (db.cp||[]))includeYear(p.data);
   // Sem movimentações, mostrar os doze meses do ano corrente com zero.
   if(!years.size)years.add(today().slice(0,4));
   if(view.balanceYear&&view.balanceYear!=='all')years.add(String(view.balanceYear));
   const first=Math.min(...[...years].map(Number)),last=Math.max(...[...years].map(Number));
   const output=[],totals={sold:0,received:0,fees:0,commission:0,lab:0,dentists:0,outcome:0,result:0};
   for(let y=first;y<=last;y++)for(let m=1;m<=12;m++){
    const month=String(y)+'-'+String(m).padStart(2,'0');
    const from=month+'-01',to=new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);
    if(to<a||from>b)continue;
    const inPeriod=s=>dateOK(s,from<a?a:from,to>b?b:to);
    const sold=sales.filter(v=>inPeriod(v.data)).reduce((t,v)=>t+n(v.valor),0);
    const commission=sales.filter(v=>inPeriod(v.data)).reduce((t,v)=>t+n(v.rep),0);
    const received=sales.reduce((t,v)=>t+(v.pg||[]).filter(p=>inPeriod(p.data)).reduce((s,p)=>s+n(p.valor),0),0);
    const fees=sales.reduce((t,v)=>t+(v.pg||[]).filter(p=>inPeriod(p.data)).reduce((s,p)=>s+(typeof ovFeeTax==='function'?n(ovFeeTax(p)):n(p.taxaValor)),0),0);
    let outcome=null,result=null,labPaid=null,dentistsPaid=null,warning='';
    if(ledgerReady){
     const ledger=window.NexoCashModel.calculate({sales,commissions:db.cp||[],lab:sources.lab,expenses:sources.expenses,from:from<a?a:from,to:to>b?b:to});
     labPaid=paymentTotal(ledger.rows,window.NexoCashModel.isLabPayment);
     dentistsPaid=paymentTotal(ledger.rows,window.NexoCashModel.isDentistPayment);
     outcome=ledger.outcome/100;
     result=ledger.balance/100-fees;
     if(ledger.warnings.length)warning=' · Conferir '+ledger.warnings.length+' alerta(s)';
    }
    totals.sold+=sold;totals.received+=received;totals.fees+=fees;totals.commission+=commission;
    if(ledgerReady){totals.lab+=labPaid;totals.dentists+=dentistsPaid;totals.outcome+=outcome;totals.result+=result;}
    output.push([month,cash(sold),cash(received),cash(fees),cash(commission),ledgerReady?cash(labPaid/100):'Indisponível',ledgerReady?cash(dentistsPaid/100):'Indisponível',ledgerReady?cash(outcome):'Indisponível',ledgerReady?cash(result)+warning:'Indisponível']);
   }
   output.push(['TOTAL',cash(totals.sold),cash(totals.received),cash(totals.fees),cash(totals.commission),ledgerReady?cash(totals.lab/100):'Indisponível',ledgerReady?cash(totals.dentists/100):'Indisponível',ledgerReady?cash(totals.outcome):'Indisponível',ledgerReady?cash(totals.result):'Indisponível']);
   return {heads:['Mês / ano','Vendas','Recebimentos','Taxas','Comissões geradas','Laboratórios pagos','Dentistas pagos','Saídas efetivas conciliadas','Resultado operacional'],items:output,summary:'Valores derivados exclusivamente dos lançamentos cadastrados. Meses sem movimentação exibem R$ 0,00. Laboratório e repasses entram pela data do pagamento e já fazem parte das saídas conciliadas. '+(ledgerReady?'Despesas e laboratório carregados. ':'Despesas ou laboratório não carregados: resultado e saídas indisponíveis; clique em Carregar dados financeiros. ')+'Resultado operacional = recebimentos menos saídas conciliadas e taxas registradas; não é lucro líquido contábil. Não duplicar taxas ou repasses já lançados como despesas. Período exibido: todos os meses entre o primeiro e o último ano com dados, respeitando os filtros.'};
  }
  if(type==='finance'){
   const financeRows=(typeof ovBudgetFinancialRows==='function'?ovBudgetFinancialRows(accounting):sales.filter(v=>!v.budgetReceiptOnly).map(v=>({data:v.data,pid:v.pid,proc:v.proc||'Atendimento',valor:v.valor,received:recebido(v),balance:saldoV(v)})))
    .filter(row=>dateOK(row.data,a,b));
   const financeTotal=financeRows.reduce((sum,row)=>sum+n(row.valor),0);
   const financeReceived=financeRows.reduce((sum,row)=>sum+n(row.received),0);
   const financeBalance=financeRows.reduce((sum,row)=>sum+n(row.balance),0);
   return {heads:['Data referência','Paciente','Orçamento / atendimento','Valor total','Recebido até hoje','Saldo atual'],
    items:financeRows.map(row=>[row.data,patient(row.pid),row.proc||'Atendimento',cash(row.valor),cash(row.received),cash(row.balance)]),
    summary:`Valores consolidados por orçamento (procedimentos avulsos continuam individuais): ${financeRows.length} registro(s) · Total: ${cash(financeTotal)} · Recebido até hoje: ${cash(financeReceived)} · Saldo atual: ${cash(financeBalance)}. Recebimentos consideram o histórico completo de cada orçamento, inclusive pagamentos anteriores ao período.`};
  }
  if(type==='dentists')return {heads:['Data','Dentista','Procedimento','Produção','Comissão'],items:sales.map(v=>[v.data,dentist(v.dt),v.proc||'',cash(v.valor),cash(v.rep)]),summary:`Produção: ${cash(sales.reduce((t,v)=>t+n(v.valor),0))} · Comissões geradas: ${cash(sales.reduce((t,v)=>t+n(v.rep),0))}`};
  if(type==='procedures')return {heads:['Procedimento','Quantidade','Valor de vendas'],items:Object.values(sales.reduce((acc,v)=>{const key=v.proc||'Não informado';const x=acc[key]||(acc[key]={name:key,count:0,total:0});x.count++;x.total+=n(v.valor);return acc},{})).sort((x,y)=>y.total-x.total).map(x=>[x.name,x.count,cash(x.total)]),summary:`${sales.length} venda(s) no período`};
  const pts=(db.p||[]).filter(p=>dateOK(p.created_at||p.createdAt||p.dataCadastro||p.data_cadastro,a,b));
  return {heads:['Paciente','Data de cadastro'],items:pts.map(p=>[p.nome||'',String(p.created_at||p.createdAt||p.dataCadastro||p.data_cadastro).slice(0,10)]),summary:`${pts.length} paciente(s) com data de cadastro no período. Cadastros sem data não são contabilizados.`};
 }
 // Pagamentos laboratoriais: persistidos por referência única do trabalho, sem movimentar o caixa.
 let labSettlements={}; let labSettlementClinic=null; let labSettlementError='';
 let labMatches={};let labMatchesClinic=null;let labMatchesError='';
 async function loadLabMatches(){
  const id=window.OralCloud?.clinicId;if(!id||!allowed('labmatching'))throw Error('Sem acesso à conciliação.');
  labMatchesClinic=null;labMatches={};labMatchesError='';
  try{const r=await window.OralCloud.request('/rest/v1/rpc/nexodent_lab_cash_match_list',{method:'POST',body:{p_clinic:id}});
   if(window.OralCloud?.clinicId!==id)throw Error('Clínica alterada durante consulta.');
   for(const x of Array.isArray(r)?r:[])labMatches[String(x.event_id)]=x;
   labMatchesClinic=id;
  }catch(e){labMatchesError=e.message||String(e);throw e;}
 }
 async function markLabMatch(eventId){
  const id=window.OralCloud?.clinicId;
  if(!labWritable()||!allowed('labmatching')||labEventsClinic!==id||labMatchesClinic!==id)throw Error('Sem permissão ou dados desatualizados.');
  const event=labEvents.find(x=>String(x.id)===eventId&&x.kind!=='opening');if(!event)throw Error('Parcela inválida.');
  const current=labMatches[eventId];
  const reference=prompt('Referência da despesa JÁ cadastrada manualmente no caixa (número ou identificador). Deixe em branco para marcar como pendente:',current?.manual_reference||'');
  if(reference===null)return;
  const status=reference.trim()?'manual':'pending';
  if(!confirm(status==='manual'?'Vincular esta parcela à despesa manual '+reference.trim()+'? Nenhum lançamento será criado.':'Marcar parcela como pendente de conciliação?'))return;
  await window.OralCloud.request('/rest/v1/rpc/nexodent_lab_cash_match_set',{method:'POST',body:{p_clinic:id,p_event:eventId,p_status:status,p_reference:reference.trim()||null}});
  if(window.OralCloud?.clinicId!==id)return;
  await loadLabMatches();if(window.view?.h==='reports')window.render();
 }
 let labPosted=[];let labPostedClinic=null;let labPostedError='';
 async function loadLabPosted(){
  const id=window.OralCloud?.clinicId;if(!id||!allowed('labposting'))throw Error('Sem acesso ao livro de despesas.');
  labPostedClinic=null;labPosted=[];labPostedError='';
  try{const r=await window.OralCloud.request('/rest/v1/rpc/nexodent_lab_cash_post_list',{method:'POST',body:{p_clinic:id}});
   if(window.OralCloud?.clinicId!==id)throw Error('Clínica alterada durante consulta.');
   labPosted=Array.isArray(r)?r:[];labPostedClinic=id;
  }catch(e){labPostedError=e.message||String(e);throw e;}
 }
 async function postLabExpense(eventId){
  const id=window.OralCloud?.clinicId;
  if(!labWritable()||!allowed('labposting')||labEventsClinic!==id||labMatchesClinic!==id||labPostedClinic!==id)throw Error('Carregue novamente a conciliação antes de registrar.');
  const ev=labEvents.find(x=>String(x.id)===eventId&&x.kind!=='opening');if(!ev)throw Error('Parcela inválida.');
  if(labMatches[eventId]?.status==='manual')throw Error('Esta parcela já foi conciliada com despesa manual.');
  if(labPosted.some(x=>String(x.event_id)===eventId))throw Error('Esta parcela já está no livro de despesas.');
  if(!confirm('Registrar despesa laboratorial de '+cash(ev.amount)+' no LIVRO AUXILIAR do NexoDent?\n\nConfirme antes que não existe despesa manual correspondente. Esta ação NÃO altera o caixa geral ou o saldo bancário.'))return;
  await window.OralCloud.request('/rest/v1/rpc/nexodent_lab_cash_post',{method:'POST',body:{p_clinic:id,p_event:eventId}});
  if(window.OralCloud?.clinicId!==id)return;
  await Promise.all([loadLabPosted(),loadLabMatches()]);if(window.view?.h==='reports')window.render();
 }
 let labCashRows=[]; let labCashClinic=null; let labCashError='';
 let labEvents=[];let labEventsClinic=null;let labEventsError='';
 let labExpenseRows=[];let labExpenseClinic=null;let labExpenseError='';
 async function loadLabExpenses(){
  if(!allowed('labexpenses'))throw Error('Sem permissão para consultar saídas laboratoriais.');
  const id=window.OralCloud?.clinicId;if(!id)throw Error('Selecione uma clínica.');
  labExpenseClinic=null;labExpenseRows=[];labExpenseError='';
  try{
   const r=await fetchAllFinancial('/rest/v1/nexodent_lab_expense_ledger?select=source_reference,source_order_id,patient_id,laboratory,work_description,amount,paid_at,payment_method&clinic_id=eq.'+encodeURIComponent(id)+'&order=paid_at.desc',id);
   if(window.OralCloud?.clinicId!==id)throw Error('Clínica alterada durante a consulta.');
   labExpenseRows=Array.isArray(r)?r:[];labExpenseClinic=id;
  }catch(e){labExpenseError=e.message||String(e);throw e;}
 }

 async function loadLabEvents(){
  const id=window.OralCloud?.clinicId;if(!id||!allowed('labhistory'))throw Error('Sem acesso ao histórico.');
  labEventsClinic=null;labEvents=[];labEventsError='';
  try{const r=await fetchAllFinancial('/rest/v1/nexodent_lab_payment_events?select=id,source_order_id,amount,paid_at,payment_method,created_at,kind&clinic_id=eq.'+encodeURIComponent(id)+'&order=paid_at.desc',id);
   if(window.OralCloud?.clinicId!==id)throw Error('Clínica alterada durante a consulta.');
   labEvents=Array.isArray(r)?r:[];labEventsClinic=id;
  }catch(e){labEventsError=e.message||String(e);throw e;}
 }
 async function addLabEvent(orderId){
  if(!labWritable()||!allowed('labhistory'))throw Error('Sem permissão de edição.');
  const id=window.OralCloud.clinicId;const mirror=window.NexoLabRead;
  if(!mirror?.loaded||mirror.clinicId!==id||labEventsClinic!==id)throw Error('Carregue os dados do laboratório e o histórico antes de registrar.');
  const order=(mirror.orders||[]).find(o=>String(o.id)===String(orderId));
  if(!order||order.status==='Cancelado')throw Error('Trabalho cancelado ou inexistente.');
  const amount=Number(document.getElementById('nx-lab-new-amount-'+orderId)?.value);
  const date=document.getElementById('nx-lab-new-date-'+orderId)?.value;
  const method=document.getElementById('nx-lab-new-method-'+orderId)?.value;
  const events=labEvents.filter(x=>String(x.source_order_id)===String(orderId));
  const remaining=Math.max(0,n(order.laboratory_cost)-labPaidForOrder(orderId).paid);
  if(!Number.isFinite(amount)||amount<=0||Math.round(amount*100)>Math.round(remaining*100))throw Error('Informe um valor positivo até '+cash(remaining)+'.');
  if(!validDate(date)||!method)throw Error('Informe data e forma de pagamento.');
  if(!confirm('Registrar novo pagamento de '+cash(amount)+'? O pagamento será contabilizado no Balanço.'))return;
  await window.OralCloud.request('/rest/v1/rpc/nexodent_add_lab_payment_event',{method:'POST',body:{p_clinic:id,p_order_id:String(orderId),p_amount:amount,p_paid_at:date,p_method:method}});
  if(window.OralCloud.clinicId!==id)return;window.dispatchEvent(new Event('nexodent:lab-payments-updated'));await loadLabEvents();if(view.h==='reports')render();
 }
 async function loadLabCash(){
  if(!allowed('labcash'))throw Error('Acesso não autorizado.');
  const id=window.OralCloud?.clinicId;
  labCashClinic=null;labCashRows=[];labCashError='';
  try{
   const data=await fetchAllFinancial('/rest/v1/nexodent_lab_cash_reconciliation?select=source_reference,source_order_id,patient_id,laboratory,work_description,paid_amount,paid_at,payment_method&clinic_id=eq.'+encodeURIComponent(id),id);
   if(window.OralCloud.clinicId!==id)throw Error('Clínica alterada durante a consulta.');
   labCashRows=Array.isArray(data)?data:[];labCashClinic=id;
  }catch(e){labCashError=e.message||String(e);throw e;}
 }

 // Conciliação: o evento de abertura representa o saldo legado, não uma segunda parcela.
 function labPaidForOrder(orderId){
  const events=labEvents.filter(e=>String(e.source_order_id)===String(orderId));
  const opening=events.filter(e=>e.kind==='opening').reduce((t,e)=>t+n(e.amount),0);
  const installments=events.filter(e=>e.kind!=='opening').reduce((t,e)=>t+n(e.amount),0);
  const legacy=n(labSettlements[String(orderId)]?.paid_amount);
  return {paid:Math.max(legacy,opening)+installments,opening:Math.max(legacy,opening),installments,hasOpening:opening>0&&legacy>0};
 }
 const labWritable=()=>!!window.OralCloud?.enabled && !!window.OralCloud?.clinicId && can('vd') && typeof pmLvl==='function' && pmLvl('vd')>=2;
 async function loadLabSettlements(){
  if(!labWritable())throw Error('É necessário acesso de edição ao financeiro e conexão Supabase.');
  const id=window.OralCloud.clinicId;
  labSettlementClinic=null;labSettlements={};labSettlementError='';
  try{
   const result=await window.OralCloud.request('/rest/v1/nexodent_lab_settlements?select=source_order_id,paid_amount,paid_at,payment_method,notes&clinic_id=eq.'+encodeURIComponent(id)+'&limit=1000');
   if(window.OralCloud.clinicId!==id)throw Error('A clínica foi alterada.');
   labSettlements=Object.fromEntries((result||[]).map(x=>[String(x.source_order_id),x]));labSettlementClinic=id;
  }catch(e){labSettlementError=e.message||String(e);throw e;}
 }
 async function settleLab(orderId){
  if(!labWritable()||!allowed('labpayments'))throw Error('Acesso não autorizado.');
  const id=window.OralCloud.clinicId;
  if(labSettlementClinic!==id)throw Error('Carregue os pagamentos desta clínica antes de editar.');
  const mirror=window.NexoLabRead;
  const order=mirror?.clinicId===id&&mirror.loaded?(mirror.orders||[]).find(o=>String(o.id)===String(orderId)):null;
  if(!order||order.status==='Cancelado'||n(order.laboratory_cost)<=0)throw Error('Trabalho inválido ou cancelado.');
  const amount=document.getElementById('nx-lab-amount-'+orderId)?.value;
  const date=document.getElementById('nx-lab-date-'+orderId)?.value;
  const method=document.getElementById('nx-lab-method-'+orderId)?.value?.trim()||'';
  const paid=Number(amount);
  if(!Number.isFinite(paid)||paid<0||paid>n(order.laboratory_cost))throw Error('Valor pago deve estar entre zero e o custo atual.');
  if(paid>0&&(!validDate(date)||!method))throw Error('Informe data válida e forma de pagamento.');
  const confirmed=confirm(`Confirmar registro de ${cash(paid)} pago ao laboratório?\nEsse registro NÃO movimentará automaticamente o caixa.`);
  if(!confirmed)return;
  await window.OralCloud.request('/rest/v1/rpc/nexodent_set_lab_payment',{method:'POST',body:{p_clinic:id,p_order_id:String(orderId),p_amount:paid,p_paid_at:paid?date:null,p_method:paid?method:null}});
  if(window.OralCloud.clinicId!==id)return;
  window.dispatchEvent(new Event('nexodent:lab-payments-updated'));
  await loadLabSettlements();await loadLabEvents();if(view.h==='reports')render();
 }
 function labPeriodData(a,b){
  const sources=balanceState(),model=window.NexoCashModel,mirror=window.NexoLabRead;
  if(!model||sources.expenses===null||sources.lab===null)return {ready:false,payments:[],total:0,warnings:[]};
  const accounts=mirror?.loaded&&mirror.clinicId===sources.clinic?mirror.orders||[]:[];
  const ledger=model.calculate({expenses:sources.expenses,lab:sources.lab,labAccounts:accounts,from:a,to:b});
  const payments=ledger.rows.filter(model.isLabPayment);
  return {ready:true,payments,total:payments.reduce((sum,row)=>sum+row.cents,0),warnings:ledger.warnings};
 }
 function labPaymentName(row){return row.laboratory||(row.source==='Despesa manual'?'Despesas manuais de laboratório':'Laboratório não identificado');}
 function loadLabReportOrders(force=false){
  const state=balanceState();
  if(!clinicReady()||!allowed('labpayments')||state.ordersLoading||state.ordersAttempted&&!force)return;
  state.ordersLoading=true;state.ordersAttempted=true;state.ordersError='';
  Promise.resolve().then(()=>window.NexoLabLoad(force)).then(snapshot=>{
   if(!snapshot?.loaded||snapshot.clinicId!==state.clinic)throw Error('Trabalhos não disponíveis nesta clínica.');
  }).catch(error=>{state.ordersError=error.message||String(error);}).finally(()=>{
   if(balanceSources!==state)return;
   state.ordersLoading=false;
   if(view.h==='reports'&&view.reportType==='labpayments')render();
  });
 }
 function labPaymentSummary(a,b){
  const data=labPeriodData(a,b);
  if(!data.ready)return '<p class="note">Total de pagamentos do período: '+(balanceState().loading?'Carregando…':'Indisponível')+'</p>';
  const manual=data.payments.filter(row=>row.source==='Despesa manual');
  const total=rows=>cash(rows.reduce((sum,row)=>sum+row.cents,0)/100);
  return `<p>Pagamentos a laboratórios no período: <strong>${cash(data.total/100)}</strong></p>
   <p class="note">Despesas de laboratório pagas e sem vínculo com parcela: ${total(manual)}. Despesas com vínculo confirmado são contadas junto à parcela uma única vez.</p>
   ${data.warnings.length?`<p role="status">Conferência necessária: ${safe(data.warnings.join(' · '))}</p>`:''}
   <div style="overflow:auto"><table class="nx-report-table" style="width:100%"><thead><tr><th>Data de pagamento</th><th>Laboratório</th><th>Descrição</th><th>Valor pago</th></tr></thead><tbody>${data.payments.map(row=>`<tr><td>${safe(row.date)}</td><td>${safe(labPaymentName(row))}</td><td>${safe(row.description||'Pagamento ao laboratório')}</td><td>${safe(cash(row.cents/100))}</td></tr>`).join('')||'<tr><td colspan="4">Nenhum pagamento realizado no período.</td></tr>'}</tbody></table></div>`;
 }
 function labPaymentHtml(a,b){
  const id=window.OralCloud?.clinicId;
  const mirror=window.NexoLabRead, sources=balanceState();
  if(sources.lab!==null&&Array.isArray(sources.labEvents)&&Array.isArray(sources.labSettlements)){
   labEvents=sources.labEvents;labEventsClinic=id;
   labSettlements=Object.fromEntries(sources.labSettlements.map(x=>[String(x.source_order_id),x]));labSettlementClinic=id;
   labSettlementError='';labEventsError='';
  }
  const loaded=mirror?.loaded&&mirror.clinicId===id;
  const paidLoaded=labSettlementClinic===id;
  const orders=loaded?(mirror.orders||[]).filter(o=>o.status!=='Cancelado'&&n(o.laboratory_cost)>0&&dateOK(o.received_at||o.due_at,a,b)):[];
  const total=orders.reduce((v,o)=>v+n(o.laboratory_cost),0);
  const eventsLoaded=labEventsClinic===id;
  const paid=paidLoaded?orders.reduce((v,o)=>v+(eventsLoaded?labPaidForOrder(o.id).paid:0),0):0;
  const ready=loaded&&paidLoaded&&eventsLoaded&&sources.lab!==null;
  const lines=ready?orders.map(o=>{
   const st=labSettlements[String(o.id)]||{};
   const amount=labPaidForOrder(o.id).paid;const cost=n(o.laboratory_cost);
   const editable=labWritable();
   return `<tr><td>${safe('LAB-'+o.id)}</td><td>${safe(patient(o.patient_id))}</td><td>${safe(o.laboratory||'')}</td><td>${safe(o.work_description||'')}</td><td>${safe(cash(cost))}</td><td>${safe(cash(amount))}</td><td>${safe(cash(Math.max(0,cost-amount)))}</td><td>${editable?`<input style="width:100px" id="nx-lab-new-amount-${safe(o.id)}" type="number" min="0.01" max="${Math.max(0,cost-amount)}" step="0.01" placeholder="Nova parcela"><input id="nx-lab-new-date-${safe(o.id)}" type="date" value="${today()}"><select id="nx-lab-new-method-${safe(o.id)}">${['','Pix','Dinheiro','Transferência','Cartão','Boleto','Outro'].map(m=>`<option value="${m}">${m||'Forma'}</option>`).join('')}</select><button data-nx-lab-add="${safe(o.id)}" ${cost-amount<0.01?'disabled':''}>Registrar parcela</button>`:'Somente consulta'}</td></tr>`;
  }).join(''):'';
  return `${labPaymentsVisual(a,b)}<div class="card"><h2>Controle de pagamentos aos laboratórios</h2>${labPaymentSummary(a,b)}<h3>Trabalhos por data de referência</h3><p class="note">${ready?`Custo previsto: ${cash(total)} · Pago nos trabalhos listados: ${cash(paid)} · Pendente: ${cash(Math.max(0,total-paid))}`:'Carregue os trabalhos e os pagamentos para consultar os valores.'} Cada parcela nova gera um registro individual. Pagamentos anteriores permanecem no controle legado e não são lançados novamente. Nenhum pagamento movimenta automaticamente o caixa. Não cadastre novamente como despesa sem conciliação.</p>${sources.ordersError?`<p class="note">Trabalhos: ${safe(sources.ordersError)}</p>`:''}<button type="button" id="nx-lab-refresh" ${sources.ordersLoading?'disabled':''}>${sources.ordersLoading?'Carregando trabalhos…':'Atualizar trabalhos e pagamentos'}</button><div style="overflow:auto"><table style="width:100%"><thead><tr>${['Referência','Paciente','Laboratório','Trabalho','Custo','Pago','Pendente','Pagamento'].map(h=>`<th>${h}</th>`).join('')}</tr></thead><tbody>${lines||'<tr><td colspan="8">Nenhum registro carregado no período.</td></tr>'}</tbody></table></div></div>`;
 }
 function financeDashboard(d){
  if(!d.ready)return '<p class="note" role="status">Painel aguardando carregamento das despesas e parcelas laboratoriais. Os valores abaixo não devem ser usados antes da atualização.</p>';
  const metrics=[['Entradas recebidas',cash(d.entries)],['Despesas gerais pagas',cash(d.other)],['Laboratório no livro auxiliar',cash(d.labor)],['Repasses não vinculados',cash(d.repasses)],['Resultado operacional estimado',cash(d.result)],['Contas a pagar até o fim do período',cash(d.unpaidAmount)],['Vencidas hoje',cash(d.overdueAmount)],['Quantidade de contas vencidas',reportNumber(d.overdueCount)]];
  return `<section aria-label="Painel financeiro">${reportTiles(metrics)}</section><p class="note" role="status"><strong>Conferência:</strong> ${d.pendingLab} parcela(s) laboratoriais sem conciliação · ${d.conflicts} alerta(s) de divergência/sobreposição · ${d.overdueCount} conta(s) vencida(s). ${d.limited?'Atenção: limite de consulta de despesas atingido; totais podem estar incompletos. ':''}Resultado estimado, não saldo bancário. Revise os vínculos antes de tomar decisões.</p>`;
 }
 const annualMoneyCards=[
  ['Vendas do ano','sold'],['Recebimentos','received'],['Despesas gerais pagas','general'],
  ['Marketing digital','marketing'],['Laboratórios pagos','lab'],['Dentistas pagos','dentists'],
  ['Taxas','fees'],['Resultado operacional','result'],
 ];
 const unavailableBalance='Indisponível';
 function annualCards(report){
  const cards=annualMoneyCards.map(([label,key])=>[label,report.dashboard[key]===null
   ?(balanceState().loading?'Carregando…':unavailableBalance):cash(report.dashboard[key])]).concat(report.indicators);
  const groups=[['Resumo financeiro',0,8],['Orçamentos',8,12],['Caixa e projeções',12,20]];
  return `<div class="nx-balance-layout">
   <div class="nx-balance-groups">${groups.map(([title,start,end])=>`<section aria-label="${safe(title)}">
    <h3>${safe(title)}</h3><div class="nx-balance-grid">
     ${cards.slice(start,end).map(([label,value],offset)=>`<button type="button" class="ghost nx-balance-tile"
      aria-controls="nx-balance-monthly-panel" aria-expanded="false" data-nx-balance-monthly="${start+offset}">
      <strong>${safe(value)}</strong><span>${safe(label)}</span><span class="nx-balance-chevron" aria-hidden="true">›</span>
     </button>`).join('')}
    </div></section>`).join('')}</div>
   <aside id="nx-balance-monthly-panel" class="nx-balance-monthly" aria-labelledby="nx-balance-monthly-title" hidden></aside>
  </div>`;
 }
 function balanceBarValue(value){
  if(/^[-−]?(?:R\$\s*)?[-−]?\d[\d.,]*%?$/.test(value)){
   const number=value.replace(/R\$|\s|%/g,'').replace('−','-');
   return Number(number.includes(',')?number.replace(/\./g,'').replace(',','.'):number);
  }
  return null;
 }
 function showAnnualCard(index){
  if(!clinicReady() || view.reportType!=='balanceannual' || !allowed('balanceannual'))return;
  const panel=document.getElementById('nx-balance-monthly-panel');
  const year=String(view.balanceYear&&view.balanceYear!=='all'?view.balanceYear:today().slice(0,4));
  if(!panel || !/^\d{4}$/.test(year) || !Number.isInteger(index) || index<0)return;
  const annual=rows('balanceannual',year+'-01-01',year+'-12-31');
  const measure=annualMoneyCards[index];
  const indicator=index-annualMoneyCards.length;
  const label=measure?.[0]||annual.indicators[indicator]?.[0];
  if(!label)return;
  const now=today();
  const snapshots=[4,5,6,7,8,9,10,11];
  const rowsByMonth=Array.from({length:12},(_,offset)=>{
   const month=year+'-'+String(offset+1).padStart(2,'0');
   const from=month+'-01';
   const to=new Date(Date.UTC(Number(year),offset+1,0)).toISOString().slice(0,10);
   const asOf=to<now?to:now;
   const monthLabel=new Intl.DateTimeFormat('pt-BR',{month:'long',timeZone:'UTC'}).format(new Date(from+'T12:00:00Z'));
   let value=unavailableBalance;
   if(!measure && snapshots.includes(indicator) && from>now)return [monthLabel,'—'];
   const report=rows('balanceannual',from,to,asOf);
   if(measure){
    const amount=report.dashboard[measure[1]];
    value=amount===null?(balanceState().loading?'Carregando…':unavailableBalance):cash(amount);
   }else{
    const monthlyIndicator=indicator===2?0:indicator===3?1:indicator;
    value=report.indicators[monthlyIndicator][1];
   }
   return [monthLabel,value];
  });
  const note=indicator===2||indicator===3
   ?'O cartão inclui todo o histórico. Esta tabela mostra apenas os meses do ano selecionado.'
   :snapshots.includes(indicator)
    ?'Indicadores de caixa usam os dados disponíveis hoje até o fim de cada mês. O mês atual vai até hoje. Projeções são estimativas recalculadas com os dados disponíveis.'
    :'Os valores seguem os mesmos critérios do Balanço Geral.';
  const amounts=rowsByMonth.map(([,value])=>balanceBarValue(value));
  const scale=Math.max(1,...amounts.map(value=>Math.abs(value??0)));
  const total=measure?(annual.dashboard[measure[1]]===null?unavailableBalance:cash(annual.dashboard[measure[1]]))
   :annual.indicators[indicator][1];
  const totalLabel=measure||indicator===0||indicator===1||indicator===5?'Total do ano':'Valor no Balanço Geral';
  panel.innerHTML=`<header class="nx-balance-panel-head">
    <div><h3 id="nx-balance-monthly-title" tabindex="-1">${safe(label)} por mês</h3><p>${safe(year)}</p></div>
    <button type="button" class="ghost" data-nx-balance-close aria-label="Fechar detalhamento">×</button>
   </header>
   <table class="nx-balance-bars" aria-label="Valores mensais">
    <thead><tr><th scope="col">Mês</th><th scope="col">Valor</th></tr></thead>
    <tbody>${rowsByMonth.map(([month,value],i)=>{
     const amount=amounts[i];
     const bar=amount===null||!Number.isFinite(amount)?'':`<span class="nx-balance-bar" aria-hidden="true"><i class="${amount<0?'is-negative':''}" style="--nx-bar:${(Math.abs(amount)/scale*100).toFixed(2)}%"></i></span>`;
     return `<tr><th scope="row">${safe(month)}</th><td><div>${bar}<span>${safe(value)}</span></div></td></tr>`;
    }).join('')}</tbody>
   </table>
   <div class="nx-balance-panel-total"><span>${safe(totalLabel)}</span><strong>${safe(total)}</strong></div>
   <p class="note">${safe(note)}</p>`;
  const layout=panel.closest('.nx-balance-layout');
  layout.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded','false');
  layout.querySelector(`[data-nx-balance-monthly="${index}"]`)?.setAttribute('aria-expanded','true');
  panel.hidden=false;
  layout.classList.add('is-detail-open');
  panel.querySelector('h3').focus({preventScroll:true});
  const top=panel.getBoundingClientRect().top;
  if(top<0||top>window.innerHeight-80)panel.scrollIntoView({block:'start'});
 }

  // Camada visual de leitura: usa as mesmas linhas e fontes autorizadas dos relatórios.
 const reportPalette=['#f47721','#7890a1','#e6bb8c','#a7b5c0','#bd5b27','#d5dbe0'];
 const reportMonths=['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
 const reportMoney=v=>v===null||!Number.isFinite(v)?'Indisponível':cash(v);
 const reportNumber=v=>v===null||!Number.isFinite(v)?'Indisponível':v.toLocaleString('pt-BR');
 const reportAmount=value=>{
  if(typeof value==='number')return Number.isFinite(value)?value:null;
  const raw=String(value??'').trim().replace(/R\$\s*/,'').replace(/\s+/g,'').replace('−','-');
  if(!/^-?\d+(?:[.,]\d+)*$/.test(raw))return null;
  const parsed=Number(raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw);
  return Number.isFinite(parsed)?parsed:null;
 };
 const reportSum=(list,read)=>list.reduce((s,x)=>s+(read(x)??0),0);
 function reportGroups(items,key,value=()=>1){
  const groups=new Map();
  for(const x of items){const k=String(key(x)||'Não informado');const v=value(x);if(Number.isFinite(v))groups.set(k,(groups.get(k)||0)+v);}
  return [...groups].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],'pt-BR'));
 }
 function reportPeriods(a,b){
  if(!validDate(a)||!validDate(b)||a>b)return [];
  const first=Number(a.slice(0,4))*12+Number(a.slice(5,7))-1,last=Number(b.slice(0,4))*12+Number(b.slice(5,7))-1;
  if(last-first>23)return [];
  return Array.from({length:last-first+1},(_,i)=>{const m=first+i,y=Math.floor(m/12),month=m%12;return [y+'-'+String(month+1).padStart(2,'0'),reportMonths[month]+(a.slice(0,4)!==b.slice(0,4)?'/'+String(y).slice(-2):'')];});
 }
 function reportMonthly(items,date,a,b,value=()=>1){
  const sums=new Map();
  for(const x of items){const d=String(date(x)||'').slice(0,10),v=value(x);if(dateOK(d,a,b)&&validDate(d)&&Number.isFinite(v)){const k=d.slice(0,7);sums.set(k,(sums.get(k)||0)+v);}}
  return reportPeriods(a,b).map(([k,label])=>[label,sums.get(k)||0]);
 }
 function reportCard(title,content){return '<section class="nx-r-chart"><h3>'+safe(title)+'</h3>'+content+'</section>';}
 function reportEmpty(message='Sem registros no período.'){return '<div class="nx-r-empty">'+safe(message)+'</div>';}
 function reportTiles(metrics){
  const icons=['pf','pr','reports','pac'],fallback=['$','≡','↗','♙'];
  return '<div class="nx-r-kpis" data-nx-count="'+metrics.length+'">'+metrics.map(([label,value,detail],i)=>'<section class="nx-r-kpi"><span class="nx-r-icon" aria-hidden="true">'+(typeof ovIcon==='function'?ovIcon(icons[i%4]):fallback[i%4])+'</span><div><span class="nx-r-label">'+safe(label)+'</span><strong>'+safe(value)+'</strong>'+(detail?'<small>'+safe(detail)+'</small>':'')+'</div></section>').join('')+'</div>';
 }
 function reportBarChart(title,series,format=reportNumber,empty='Sem registros no período.'){
  const labels=series[0]?.values.map(x=>x[0])||[];
  if(!labels.length||!series.some(s=>s.values.some(x=>Number.isFinite(x[1]))))return reportCard(title,reportEmpty(empty));
  const all=series.flatMap(s=>s.values.map(x=>x[1]).filter(Number.isFinite));
  const max=Math.max(1,...all),min=Math.min(0,...all),span=max-min;
  // Cada barra parte do zero, inclusive quando o resultado é negativo.
  const baseline=max/span*100;
  const label=series.map(s=>s.name+': '+s.values.map(([l,v])=>l+' '+format(v)).join(', ')).join('; ');
  return reportCard(title,'<div class="nx-r-plot-scroll"><div class="nx-r-plot" role="img" aria-label="'+safe(label)+'" style="--cols:'+labels.length+'"><div class="nx-r-axis">'+[max,max-span/4,max-span/2,max-span*3/4,min].map(v=>'<span>'+safe(format===reportMoney?new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',notation:'compact',maximumFractionDigits:1}).format(v):Number(v.toFixed(1)).toLocaleString('pt-BR'))+'</span>').join('')+'</div><div class="nx-r-columns">'+labels.map((l,i)=>'<div class="nx-r-col"><div class="nx-r-bars" style="--zero:'+baseline+'%">'+series.map((s,j)=>{const val=s.values[i]?.[1];return Number.isFinite(val)?'<i style="--bar-color:'+reportPalette[j]+';--height:'+Math.abs(val)/span*100+'%;--top:'+(val>=0?baseline-val/span*100:baseline)+'%" title="'+safe(s.name+' · '+l+': '+format(val))+'"></i>':'<i class="nx-r-unavailable" title="Indisponível"></i>';}).join('')+'</div><span>'+safe(l)+'</span></div>').join('')+'</div></div></div><div class="nx-r-legend">'+series.map((s,i)=>'<span><i style="background:'+reportPalette[i]+'"></i>'+safe(s.name)+'</span>').join('')+'</div>'+ (series.some(s=>s.values.some(x=>x[1]===null))?'<small class="nx-r-chart-note">Traços indicam valores ainda indisponíveis.</small>':'') );
 }
 function reportLine(title,values,format=reportNumber){
  if(!values.length)return reportCard(title,reportEmpty('Selecione um período de até 24 meses.'));
  const max=Math.max(1,...values.map(x=>x[1])),points=values.map((x,i)=>[values.length===1?50:i/(values.length-1)*100,100-x[1]/max*100]);
  return reportCard(title,'<div class="nx-r-line" role="img" aria-label="'+safe(values.map(([l,v])=>l+': '+format(v)).join('; '))+'"><div class="nx-r-line-plot">'+points.map(([x,y],i)=>{const next=points[i+1];return (next?'<div class="nx-r-line-segment" style="--left:'+x+'%;--top:'+Math.min(y,next[1])+'%;--width:'+(next[0]-x)+'%;--rise:'+Math.abs(next[1]-y)+'%"><i class="'+(next[1]>=y?'is-down':'is-up')+'"></i></div>':'')+'<span class="nx-r-dot" style="left:'+x+'%;top:'+y+'%" title="'+safe(values[i][0]+': '+format(values[i][1]))+'"></span>';}).join('')+'</div><div class="nx-r-line-labels">'+values.map(([l,v])=>'<span><b>'+safe(format(v))+'</b>'+safe(l)+'</span>').join('')+'</div></div>');
 }
 function reportRank(title,groups,format=reportNumber){
  const list=groups.slice(0,7),max=Math.max(1,...list.map(x=>Math.abs(x[1])));
  return reportCard(title,list.length?'<div class="nx-r-rank">'+list.map(([name,value])=>'<div><span title="'+safe(name)+'">'+safe(name)+'</span><i aria-hidden="true"><b style="width:'+Math.abs(value)/max*100+'%"></b></i><strong>'+safe(format(value))+'</strong></div>').join('')+'</div>':reportEmpty());
 }
 function reportDonut(title,groups,format=reportMoney,empty='Sem valores no período.'){
  const positive=groups.filter(x=>x[1]>0),list=positive.slice(0,5);
  if(positive.length>5)list.push(['Demais categorias',reportSum(positive.slice(5),x=>x[1])]);
  const total=reportSum(list,x=>x[1]);
  if(!total)return reportCard(title,reportEmpty(empty));
  let pos=0;const segments=list.map((x,i)=>{const start=pos;pos+=x[1]/total*100;return reportPalette[i]+' '+start+'% '+pos+'%';});
  return reportCard(title,'<div class="nx-r-donut-layout"><div class="nx-r-donut" role="img" aria-label="'+safe(list.map(([l,v])=>l+': '+format(v)).join('; '))+'" style="--segments:'+segments.join(',')+'"><div><strong>'+safe(format(total))+'</strong><small>Total</small></div></div><div class="nx-r-donut-legend">'+list.map(([l,v],i)=>'<div><i style="background:'+reportPalette[i]+'"></i><span>'+safe(l)+'<small>'+safe((v/total*100).toLocaleString('pt-BR',{maximumFractionDigits:1}))+'% · '+safe(format(v))+'</small></span></div>').join('')+'</div></div>');
 }
 const attendanceRows=(a,b)=>(db.ag||[]).filter(x=>x.tipoRegistro!=='aluguel'&&dateOK(x.data,a,b));
 const attended=x=>!['Faltou','Cancelado','Reagendou'].includes(x.st)&&(x.st==='Compareceu'||x.st==='Atendido'||!!x.vid);
 const attendanceStatus=x=>attended(x)?'Atendido':x.st||'Agendado';
 const uniquePatients=list=>new Set(list.filter(x=>x.pid).map(x=>String(x.pid))).size;
 function attendanceDashboard(a,b){
  if(!Array.isArray(db.ag))return reportCard('Atendimentos',reportEmpty('Dados da agenda ainda não carregados.'));
  const entries=attendanceRows(a,b),done=entries.filter(attended),missed=entries.filter(x=>x.st==='Faltou');
  return reportTiles([['Consultas registradas',reportNumber(entries.length)],['Atendimentos concluídos',reportNumber(done.length)],['Pacientes distintos atendidos',reportNumber(uniquePatients(done))],['Faltas',reportNumber(missed.length)]])+'<div class="nx-r-charts">'+reportLine('Atendimentos por mês',reportMonthly(done,x=>x.data,a,b))+reportDonut('Situação das consultas',reportGroups(entries,attendanceStatus),reportNumber)+reportRank('Procedimentos nos atendimentos',reportGroups(done,x=>x.proc||'Não informado'))+reportRank('Tipos de consulta',reportGroups(done,x=>x.tipo||'Não informado'))+'</div>';
 }
 function annualVisual(report,a,b){
  const d=report.dashboard,sources=balanceState(),model=window.NexoCashModel,sales=salesForAccounting();
  const ready=d.result!==null&&!!model;
  const ledger=ready?model.calculate({sales,commissions:db.cp||[],lab:sources.lab,expenses:sources.expenses,from:a,to:b}):null;
  const receipts=sales.flatMap(v=>(v.pg||[]).filter(p=>dateOK(p.data,a,b)));
  const salesMonths=reportMonthly(sales,x=>x.data,a,b,x=>n(x.valor));
  const feesByMonth=reportMonthly(receipts,x=>x.data,a,b,x=>typeof ovFeeTax==='function'?n(ovFeeTax(x)):n(x.taxaValor));
  const outRows=ledger?.rows.filter(x=>x.direction<0)||[];
  const outByMonth=ready?reportMonthly(outRows,x=>x.reference_month?x.reference_month+'-01':x.date,a,b,x=>x.cents/100):[];
  const expenses=ready?d.general+d.lab+d.dentists+d.fees:null;
  const expenseMonths=salesMonths.map(([l],i)=>[l,ready?outByMonth[i][1]+feesByMonth[i][1]:null]);
  const expenseGroups=ready?reportGroups(outRows,x=>model.isLabPayment(x)?'Laboratório':model.isDentistPayment(x)?'Dentistas':model.categoryLabel(x.category),x=>x.cents/100):[];
  if(ready&&d.fees>0)expenseGroups.push(['Taxas de recebimento',d.fees]);
  const agAllowed=allowed('attendance')&&Array.isArray(db.ag),done=agAllowed?attendanceRows(a,b).filter(attended):[];
  const procedureGroups=agAllowed?reportGroups(done,x=>x.proc||'Não informado'):reportGroups(sales.filter(x=>!x.budgetReceiptOnly&&dateOK(x.data,a,b)),x=>x.proc||'Não informado');
  const previous=String(Number(a.slice(0,4))-1),priorSold=reportSum(sales.filter(x=>dateOK(x.data,previous+'-01-01',previous+'-12-31')),x=>n(x.valor));
  const trend=(current,prior)=>prior>0?((current-prior)/prior*100>=0?'+':'')+((current-prior)/prior*100).toLocaleString('pt-BR',{maximumFractionDigits:1})+'% vs. '+previous:'';
  const priorReceipts=sales.flatMap(v=>(v.pg||[]).filter(p=>dateOK(p.data,previous+'-01-01',previous+'-12-31')));
  const priorReceived=reportSum(priorReceipts,p=>n(p.valor));
  const priorFees=reportSum(priorReceipts,p=>typeof ovFeeTax==='function'?n(ovFeeTax(p)):n(p.taxaValor));
  const priorExpenses=ready?model.calculate({sales,commissions:db.cp||[],lab:sources.lab,expenses:sources.expenses,from:previous+'-01-01',to:previous+'-12-31'}).outcome/100+priorFees:null;
  const priorPatients=agAllowed?uniquePatients(attendanceRows(previous+'-01-01',previous+'-12-31').filter(attended)):0;
  const metrics=[['Faturamento (vendas)',reportMoney(d.sold),trend(d.sold,priorSold)||'Vendas registradas'],['Despesas totais',reportMoney(expenses),ready?(trend(expenses,priorExpenses)||'Inclui taxas de recebimento'):'Aguardando fontes financeiras'],['Resultado financeiro',reportMoney(d.result),ready?(trend(d.result,priorReceived-priorExpenses)||'Recebimentos menos saídas'):'Aguardando fontes financeiras'],agAllowed?['Pacientes atendidos',reportNumber(uniquePatients(done)),trend(uniquePatients(done),priorPatients)||'Pacientes distintos']:['Recebimentos do ano',reportMoney(d.received),trend(d.received,priorReceived)]];
  return reportTiles(metrics)+'<div class="nx-r-charts">'+reportBarChart('Faturamento e despesas por mês',[{name:'Vendas',values:salesMonths},{name:'Despesas',values:expenseMonths}],reportMoney)+reportDonut('Distribuição de despesas',expenseGroups,reportMoney,ready?'Sem despesas no período.':'Aguardando fontes financeiras.')+(agAllowed?reportLine('Atendimentos por mês',reportMonthly(done,x=>x.data,a,b)):reportLine('Vendas por mês',reportMonthly(sales,x=>x.data,a,b)))+reportRank(agAllowed?'Procedimentos nos atendimentos':'Procedimentos vendidos',procedureGroups)+'</div>';
 }
 const reportGroupsByType={
  finance:[0,2,[3,4,5]],dentists:[0,1,[3,4]],balancedentists:[null,0,[2,3,4,5,6]],procedures:[null,0,[2],1],patients:[1,null,[]],
  laboratory:[0,2,[6]],labledger:[1,3,[6]],labposting:[0,4,[3]],labmatching:[0,4,[3]],labhistory:[1,3,[]],labcash:[1,3,[6]],labexpenses:[1,3,[6]],labreconcile:[null,2,[3,4,5]],cashverified:[0,4,[3]],cashcontrol:[0,1,[]],cashcomplete:[0,1,[4,5]],cashflow:[0,1,[4,5]]
 };
 function tableVisual(type,report,a,b){
  const config=reportGroupsByType[type];if(!config)return '';
  const [dateIndex,groupIndex,moneyCols,countIndex]=config,items=report.items;
  const metrics=[['Registros no relatório',reportNumber(items.length)]];
  for(const i of moneyCols.slice(0,3)){
   const values=items.map(r=>reportAmount(r[i])).filter(Number.isFinite);
   metrics.push([report.heads[i],values.length?reportMoney(reportSum(values,x=>x)):'—','Total das linhas exibidas']);
  }
  if(countIndex!==undefined)metrics.push(['Quantidade registrada',reportNumber(reportSum(items,x=>reportAmount(x[countIndex])))]);
  const charts=[];
  if(dateIndex!==null){
   const months=reportMonthly(items,x=>x[dateIndex],a,b);
   charts.push(items.length?reportLine('Registros por mês',months):reportCard('Registros por mês',reportEmpty('Nenhum registro carregado no período.')));
   if(moneyCols.length)charts.push(reportBarChart('Valores por mês',moneyCols.slice(0,2).map(i=>({name:report.heads[i],values:items.length?reportMonthly(items,x=>x[dateIndex],a,b,x=>reportAmount(x[i])):[]})),reportMoney));
  }
  if(groupIndex!==null){
   const groups=reportGroups(items,x=>x[groupIndex],countIndex===undefined?()=>1:x=>reportAmount(x[countIndex]));
   charts.push(reportRank('Distribuição por '+report.heads[groupIndex].toLowerCase(),groups));
   if(moneyCols.length)charts.push(reportDonut('Distribuição de '+report.heads[moneyCols[0]].toLowerCase(),reportGroups(items,x=>x[groupIndex],x=>reportAmount(x[moneyCols[0]])),reportMoney));
  }
  return reportTiles(metrics)+'<div class="nx-r-charts">'+charts.join('')+'</div>';
 }
 function monthlyVisual(report){
  const rows=report.items.filter(x=>/^\d{4}-\d{2}$/.test(x[0])),total=report.items.find(x=>x[0]==='TOTAL')||[];
  const get=(i)=>rows.map(x=>[reportMonths[Number(x[0].slice(5,7))-1],reportAmount(String(x[i]).split(' · Conferir ')[0])]);
  const labels=[[1,'Vendas no ano'],[2,'Recebimentos do ano'],[7,'Saídas conciliadas'],[8,'Resultado do período']];
  return reportTiles(labels.map(([i,l])=>[l,total[i]||'Indisponível']))+'<div class="nx-r-charts">'+reportBarChart('Vendas e recebimentos por mês',[{name:'Vendas',values:get(1)},{name:'Recebimentos',values:get(2)}],reportMoney)+reportBarChart('Saídas e resultado por mês',[{name:'Saídas',values:get(7)},{name:'Resultado',values:get(8)}],reportMoney,'Aguardando dados financeiros.')+reportBarChart('Pagamentos de laboratório e dentistas',[{name:'Laboratório',values:get(5)},{name:'Dentistas',values:get(6)}],reportMoney,'Aguardando dados financeiros.')+reportBarChart('Comissões e taxas',[{name:'Comissões',values:get(4)},{name:'Taxas',values:get(3)}],reportMoney)+'</div>';
 }
 function generalExpensesVisual(){
  const s=window.NexoGeneralExpenses?.snapshot();if(!s?.ready)return reportCard('Resumo de despesas',reportEmpty('Atualize as despesas para consultar os valores.'));
  const list=s.rows,paid=list.filter(x=>x.paid_at),pending=list.filter(x=>!x.paid_at),overdue=pending.filter(x=>x.due_date&&x.due_date<today());
  const sum=xs=>reportMoney(reportSum(xs,x=>n(x.amount)));
  return reportTiles([['Despesas cadastradas',reportNumber(list.length),'Todas as despesas carregadas'],['Pagas',sum(paid)],['Pendentes',sum(pending)],['Vencidas',sum(overdue)]])+'<div class="nx-r-charts">'+reportDonut('Despesas pagas por categoria',reportGroups(paid,x=>x.category,x=>n(x.amount)))+reportRank('Contas pendentes por categoria',reportGroups(pending,x=>x.category,x=>n(x.amount)),reportMoney)+'</div>';
 }
 function labPaymentsVisual(a,b){
  const data=labPeriodData(a,b);
  if(!data.ready)return reportCard('Resumo de pagamentos',reportEmpty(balanceState().loading?'Carregando pagamentos do período…':'Pagamentos indisponíveis. Use Atualizar dados financeiros para tentar novamente.'));
  const payments=data.payments;
  const manual=payments.filter(row=>row.source==='Despesa manual');
  return reportTiles([['Total pago no período',reportMoney(data.total/100)],['Registros de pagamento',reportNumber(payments.length)],['Pagamentos registrados no laboratório',reportMoney(reportSum(payments.filter(row=>row.source==='Laboratório'),x=>x.cents)/100)],['Despesas manuais de laboratório',reportMoney(reportSum(manual,x=>x.cents)/100)]])+'<div class="nx-r-charts">'+reportDonut('Pagamentos por laboratório',reportGroups(payments,labPaymentName,x=>x.cents/100))+reportRank('Pagamentos por data',reportGroups(payments,x=>x.date,x=>x.cents/100),reportMoney)+'</div>';
 }
 const reportTabGroups=[['Visão geral',['balanceannual','balancemonthly']],['Financeiro',['finance','balancedentists','dentists','cashcomplete','generalexpenses','cashcontrol','cashverified','cashflow']],['Atendimentos',['attendance','patients']],['Tratamentos',['procedures']],['Laboratório',['labpayments','laboratory','labledger','labposting','labmatching','labexpenses','labreconcile','labhistory','labcash']]];
 // Reutiliza o mesmo componente e sincronização horizontal da ficha do paciente.
 function reportTabs(type){return '<nav class="nexo-patient-tabbar nx-r-tabbar" aria-label="Categorias de relatórios"><button type="button" class="nexo-patient-tab-arrow" data-patient-tabs-scroll="-1" aria-label="Abas anteriores" hidden>‹</button><div class="tabs nexo-patient-tabs" data-patient-tab-scroller data-patient-key="reports">'+reportTabGroups.map(([title,types])=>{const first=types.find(allowed),active=types.includes(type);return first?'<button type="button" data-nx-report-tab="'+first+'" class="'+(active?'on':'')+'"'+(active?' aria-current="page"':'')+'><span>'+safe(title)+'</span></button>':'';}).join('')+'</div><button type="button" class="nexo-patient-tab-arrow" data-patient-tabs-scroll="1" aria-label="Próximas abas" hidden>›</button></nav>';}

 const kinds={attendance:'Atendimentos',balancedentists:'Balanço por dentista — conferência',balanceannual:'Balanço Geral',balancemonthly:'Balanço Mensal',cashcomplete:'Fluxo de caixa consolidado — despesas gerais e laboratório',generalexpenses:'Despesas gerais — contas a pagar',cashcontrol:'Caixa operacional — entradas e saídas conciliadas',cashverified:'Conciliação integrada de saídas (sem duplicidades)',labposting:'Livro auxiliar de despesas laboratoriais',labmatching:'Conciliação de parcelas com despesas manuais',cashflow:'Fluxo financeiro integrado (parcial)',labexpenses:'Razão auxiliar de saídas laboratoriais',labreconcile:'Conferência de custos e parcelas laboratoriais',labhistory:'Histórico individual de pagamentos laboratoriais',labcash:'Conciliação de saídas laboratoriais',labpayments:'Pagamentos aos laboratórios',finance:'Financeiro',dentists:'Dentistas e comissões',procedures:'Procedimentos',patients:'Novos pacientes',laboratory:'Custos do laboratório',labledger:'Obrigações laboratoriais'};
 function allowed(type){
  if(!can('reports') || !commercial() || !Object.prototype.hasOwnProperty.call(kinds,type))return false;
  if(type==='patients')return can('pac');
  if(type==='attendance')return can('ag') && moduleAllowed('agenda');
  if(type==='balancemonthly')return allowed('balanceannual');
  if(type==='balanceannual')return moduleAllowed('finance') && can('vd') && can('cm') && can('reports') && can('pac') && !!window.OralCloud?.enabled && typeof pmLvl==='function' && pmLvl('vd')>=2 && allowed('labhistory');
  if(type==='balancedentists')return moduleAllowed('finance') && can('vd') && can('cm') && can('reports');
  if(type==='cashcomplete')return moduleAllowed('finance') && can('vd') && can('pac') && typeof pmLvl==='function' && pmLvl('vd')>=2 && !!window.OralCloud?.enabled;
  if(type==='generalexpenses')return moduleAllowed('finance') && can('vd') && typeof pmLvl==='function' && pmLvl('vd')>=2 && !!window.OralCloud?.enabled;
  if(type==='labreconcile')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled;
  if(type==='labposting')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled && labWritable();
  if(type==='labmatching')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled && labWritable();
  if(type==='cashcontrol')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled && labWritable();
  if(type==='cashverified')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled && labWritable();
  if(type==='cashflow')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled;
  if(type==='labexpenses')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled;
  if(type==='labhistory')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled;
  if(type==='labcash')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled;
  if(type==='labreconcile'){
   const id=window.OralCloud?.clinicId, mirror=window.NexoLabRead;
   const ready=mirror?.loaded&&mirror.clinicId===id&&labSettlementClinic===id&&labEventsClinic===id;
   const orders=ready?(mirror.orders||[]).filter(o=>o.status!=='Cancelado'&&dateOK(o.received_at||o.due_at,a,b)):[];
   const items=orders.map(o=>{const cost=n(o.laboratory_cost),p=labPaidForOrder(o.id);return {o,cost,p,balance:Math.max(0,cost-p.paid),excess:Math.max(0,p.paid-cost)}});
   const total=items.reduce((t,x)=>t+x.cost,0),paid=items.reduce((t,x)=>t+x.p.paid,0),pending=items.reduce((t,x)=>t+x.balance,0);
   const excess=items.filter(x=>x.excess>0.009).length;
   return {heads:['Trabalho','Paciente','Laboratório','Custo','Pago (sem duplicar abertura)','Pendente','Diferença a conferir'],items:items.map(x=>['LAB-'+x.o.id,patient(x.o.patient_id),x.o.laboratory||'',cash(x.cost),cash(x.p.paid),cash(x.balance),x.excess>0.009?cash(x.excess):'—']),summary:ready?`Conciliação por trabalho: custo ${cash(total)} · pago ${cash(paid)} · pendente ${cash(pending)} · ${excess} trabalho(s) com pagamento acima do custo. O saldo de abertura do histórico e o pagamento legado são a MESMA origem e contam uma única vez. Valores de controle: NÃO geram despesas no caixa.`:'Clique em Carregar laboratório para consultar os dados. Nenhum lançamento financeiro foi criado.'};
  }
  if(type==='labpayments')return moduleAllowed('finance') && can('vd') && can('pac') && !!window.OralCloud?.enabled && typeof window.NexoLabLoad==='function';
  if((type==='balanceannual'||type==='balancemonthly')||type==='laboratory'||type==='labledger')return moduleAllowed('finance') && can('vd') && can('pac') && typeof window.NexoLabLoad==='function';
  if(type==='dentists')return moduleAllowed('finance') && moduleAllowed('commissions') && can('vd') && can('cm');
  return moduleAllowed('finance') && can('vd');
 }
 function current(){let type=view.reportType||(allowed('balanceannual')?'balanceannual':'finance');if(!allowed(type))type=Object.keys(kinds).find(allowed);return type}
 window.nexoReportsHtml=function(){
  if(!clinicReady())return '<div class="card"><h2>Relatórios temporariamente indisponíveis</h2><p>Recarregue os dados da clínica selecionada antes de consultar relatórios.</p></div>';
  if(!commercial())return '<div class="card"><h2>Relatórios indisponíveis</h2><p>Este módulo não está incluído no plano da clínica.</p></div>';
  const type=current();if(!type)return '<div class="card"><h2>Sem acesso aos relatórios</h2><p>Solicite ao administrador as permissões necessárias.</p></div>';
  view.reportType=type;
  if(usesFinancialSources(type))loadBalance(Date.now()-balanceState().loadedAt>=60000);
  if(type==='labpayments')loadLabReportOrders();
  const chosenYear=view.balanceYear&&view.balanceYear!=='all'?view.balanceYear:today().slice(0,4);
  const [a,b]=(type==='balanceannual'||type==='balancemonthly')?[chosenYear+'-01-01',chosenYear+'-12-31']:[view.reportFrom||today().slice(0,7)+'-01',view.reportTo||today()];
  const currentYear=Number(today().slice(0,4));
  const yearSet=new Set([currentYear,currentYear-1]);
  if(type==='balanceannual'||type==='balancemonthly'){
   for(const v of salesForAccounting()){yearSet.add(Number(String(v.data||'').slice(0,4)));for(const p of v.pg||[])yearSet.add(Number(String(p.data||'').slice(0,4)));}
   for(const p of db.cp||[])yearSet.add(Number(String(p.data||'').slice(0,4)));
   const sources=balanceState();
   for(const e of sources.expenses||[])yearSet.add(Number(String(((window.NexoCashModel?.isLaboratoryCategory(e.category)||window.NexoCashModel?.isDentistCategory(e.category))?e.paid_at:null)||e.reference_month||e.paid_at||e.due_date||'').slice(0,4)));
   for(const e of sources.lab||[])yearSet.add(Number(String(e.paid_at||'').slice(0,4)));
   if(allowed('attendance'))for(const x of db.ag||[])yearSet.add(Number(String(x.data||'').slice(0,4)));
  }
  const yearOptions=[...yearSet].filter(y=>Number.isInteger(y)&&y>=1900&&y<=2099).sort((x,y)=>y-x);
  const report=rows(type,a,b);
  const visual=type==='balanceannual'?annualVisual(report,a,b):type==='balancemonthly'?monthlyVisual(report):type==='attendance'?attendanceDashboard(a,b):type==='generalexpenses'?generalExpensesVisual():type==='labpayments'?'':tableVisual(type,report,a,b);
  return `<div class="nx-r-view"><div class="ov-page-head nx-r-head"><div><h1>Relatórios</h1><p class="sub">Acompanhe os resultados da sua clínica</p></div></div>${reportTabs(type)}
  <div class="card nx-report-filters ${type==='balanceannual'?'nx-balance-toolbar':''}" >
   <label style="display:flex;flex-direction:column;gap:7px;font-weight:650">Tipo de relatório<select id="nx-r-type" >${Object.entries(kinds).filter(([k])=>allowed(k)).map(([k,v])=>`<option value="${k}" ${k===type?'selected':''}>${safe(v)}</option>`).join('')}</select></label>
   ${type==='generalexpenses'?'':isBalance(type)?`
    <div class="nx-balance-year">
     <label for="nx-r-year">Ano de referência</label><select id="nx-r-year">${yearOptions.map(y=>`<option value="${y}" ${String(y)===chosenYear?'selected':''}>${y}</option>`).join('')}${!yearOptions.includes(Number(chosenYear))?`<option value="${safe(chosenYear)}" selected>${safe(chosenYear)}</option>`:''}</select>
     <button type="button" class="ghost" id="nx-r-apply">Consultar</button>
    </div>`:`
    <div class="nx-report-period" style="display:flex;flex-wrap:wrap;gap:12px;align-items:end">
     <label>De<input id="nx-r-from" type="date" value="${safe(a)}"></label>
     <label>Até<input id="nx-r-to" type="date" value="${safe(b)}"></label>
     <button type="button" id="nx-r-apply">Consultar</button>
    </div>`}
   <div class="nx-report-actions" style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
    ${(isBalance(type)||type==='laboratory'||type==='labledger'||type==='labpayments'||type==='labcash'||type==='labhistory'||type==='labreconcile'||type==='labexpenses'||type==='cashflow'||type==='labmatching'||type==='labposting'||type==='cashverified'||type==='cashcomplete')?'<button type="button" class="ghost" id="nx-r-load-lab" style="flex:1 1 180px;min-height:44px;border-radius:10px">Atualizar dados financeiros</button>':''}
    <button type="button" class="ghost" id="nx-r-pdf" style="flex:1 1 180px;min-height:44px;border-radius:10px">Exportar PDF</button>
   </div>
  </div>${usesFinancialSources(type)&&ledgerStatus(balanceState())?`<p class="note" role="status">${safe(ledgerStatus(balanceState()))}</p>`:''}${type==='labposting'&&labPostedError?`<p class="note">${safe(labPostedError)}</p>`:''}${type==='labmatching'&&labMatchesError?`<p class="note">Erro: ${safe(labMatchesError)}</p>`:''}${type==='labexpenses'&&labExpenseError?`<p class="note">${safe(labExpenseError)}</p>`:''}${type==='labcash'&&labCashError?`<p class="note">${safe(labCashError)}</p>`:''}${visual}${type==='generalexpenses'?(window.NexoGeneralExpenses?.html()||'<div class="card">Carregando módulo de despesas.</div>'):type==='labpayments'?labPaymentHtml(a,b):`<div class="card ${type==='balanceannual'?'nx-balance-report':''}">${type==='balanceannual'?'':`<h2>${safe(kinds[type])}</h2>`}${type==='balanceannual'&&report.dashboard?annualCards(report):''}${type==='cashcomplete'&&report.dashboard?financeDashboard(report.dashboard):''}<p class="note">${safe(report.summary)}</p>${type==='balanceannual'?'':`<p class="note">${report.items.length} registro(s) · ${safe(a)} a ${safe(b)}</p>`}
  ${type==='balanceannual'?'':`<div style="overflow:auto"><table class="nx-report-table" style="width:100%;border-collapse:collapse"><thead><tr>${report.heads.map(x=>`<th style="text-align:left;padding:10px;border-bottom:1px solid #ddd">${safe(x)}</th>`).join('')}</tr></thead><tbody>${report.items.map(r=>`<tr>${r.map(x=>`<td style="padding:9px;border-bottom:1px solid #eee">${safe(x)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${report.heads.length}" style="padding:14px">Nenhum registro encontrado.</td></tr>`}</tbody></table></div>`}${type==='labposting'&&labEventsClinic===window.OralCloud?.clinicId&&labMatchesClinic===window.OralCloud?.clinicId&&labPostedClinic===window.OralCloud?.clinicId?`<p class="note">Confira despesas manuais antes de registrar. O lançamento é somente no livro auxiliar; não altera o caixa geral.</p>${labEvents.filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)&&!labPosted.some(z=>String(z.event_id)===String(x.id))&&labMatches[String(x.id)]?.status!=='manual').map(x=>`<button type="button" data-nx-post="${safe(x.id)}" style="margin:4px">Registrar ${safe(String(x.id).slice(0,8))} · ${safe(cash(x.amount))}</button>`).join('')}`:''}${type==='labmatching'&&labMatchesClinic===window.OralCloud?.clinicId?`<p class="note">Para vincular uma parcela a uma despesa manual existente, use o botão correspondente. Referências repetidas são bloqueadas no Supabase.</p>${labEvents.filter(x=>x.kind!=='opening'&&dateOK(x.paid_at,a,b)).map(x=>`<button type="button" data-nx-match="${safe(x.id)}" style="margin:4px">Conciliar ${safe(String(x.id).slice(0,8))} · ${safe(cash(x.amount))}</button>`).join('')}`:''}</div>`}</div>`;
 };
 // Reavaliar relatórios já exibidos quando o administrador alterar o plano ou
 // as permissões. Isto é controle de interface; a proteção de dados exige RLS.
 window.addEventListener('nexodent:modules-updated',()=>{
  if(window.view?.h==='reports' && typeof window.render==='function')window.render();
 });
 document.addEventListener('click',async e=>{
  const post=e.target.closest('[data-nx-post]');if(post){e.preventDefault();e.stopImmediatePropagation();post.disabled=true;try{await postLabExpense(post.getAttribute('data-nx-post'));}catch(err){alert('Livro auxiliar: '+(err.message||err));post.disabled=false;}return;}
  const match=e.target.closest('[data-nx-match]');if(match){e.preventDefault();e.stopImmediatePropagation();match.disabled=true;try{await markLabMatch(match.getAttribute('data-nx-match'));}catch(err){alert('Conciliação: '+(err.message||err));match.disabled=false;}return;}
  const refresh=e.target.closest('#nx-lab-refresh');const save=e.target.closest('[data-nx-lab-add]');
  if(!refresh&&!save)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(!clinicReady()||!allowed('labpayments'))return;
  const btn=refresh||save;btn.disabled=true;
  try{if(refresh){loadBalance(true);loadLabReportOrders(true);if(window.view?.h==='reports')window.render();}
   else await addLabEvent(save.getAttribute('data-nx-lab-add'));
  }catch(err){alert('Laboratório: '+(err.message||err));btn.disabled=false;}
 },true);
 document.addEventListener('change',e=>{
  if(e.target?.id!=='nx-r-type')return;
  const type=e.target.value;
  if(!clinicReady()||!allowed(type))return;
  view.reportType=type;
  if(type==='balanceannual')view.balanceYear=view.balanceYear&&view.balanceYear!=='all'?view.balanceYear:today().slice(0,4);
  render();
 },true);
 document.addEventListener('click',e=>{
  const tab=e.target.closest('[data-nx-report-tab]');
  if(tab){e.preventDefault();e.stopImmediatePropagation();const type=tab.dataset.nxReportTab;if(clinicReady()&&allowed(type)){view.reportType=type;render();}return;}
  const closeBalance=e.target.closest('[data-nx-balance-close]');
  if(closeBalance){
   const panel=closeBalance.closest('.nx-balance-monthly');
   const layout=panel.closest('.nx-balance-layout');
   const active=layout.querySelector('[aria-expanded="true"]');
   panel.hidden=true;
   layout.classList.remove('is-detail-open');
   active?.setAttribute('aria-expanded','false');
   active?.focus();
   return;
  }
  const monthlyCard=e.target.closest('[data-nx-balance-monthly]');
  if(monthlyCard){e.preventDefault();showAnnualCard(Number(monthlyCard.dataset.nxBalanceMonthly));return;}
  const apply=e.target.closest('#nx-r-apply'),pdf=e.target.closest('#nx-r-pdf'),load=e.target.closest('#nx-r-load-lab');if(!apply&&!pdf&&!load)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(!clinicReady() || !commercial())return;
  const type=document.getElementById('nx-r-type')?.value;
  if(load){if(!allowed(type))return;if(usesFinancialSources(type)){loadBalance(true);if(type==='labpayments')loadLabReportOrders(true);render();return;}load.disabled=true;Promise.resolve((type==='cashcomplete')?Promise.all([window.NexoGeneralExpenses.load(),loadLabEvents(),loadLabMatches(),loadLabPosted()]):(type==='labposting'||type==='cashverified'||type==='cashcontrol')?Promise.all([loadLabEvents(),loadLabMatches(),loadLabPosted()]):type==='labmatching'?Promise.all([loadLabEvents(),loadLabMatches()]):(type==='labexpenses'||type==='cashflow')?loadLabExpenses():type==='labcash'?loadLabCash():type==='labhistory'?loadLabEvents():window.NexoLabLoad(true)).then(()=>(type==='labpayments'||type==='labreconcile')?Promise.all([loadLabSettlements(),loadLabEvents()]):null).then(()=>render()).catch(err=>{alert('Falha ao carregar laboratório: '+(err.message||err));load.disabled=false});return;}
  if(!allowed(type))return;
  const year=document.getElementById('nx-r-year')?.value;
  if((type==='balanceannual'||type==='balancemonthly')&&year){if(!/^(19|20)\d{2}$/.test(year))return;view.balanceYear=year;view.reportFrom=year+'-01-01';view.reportTo=year+'-12-31';}
  const [a,b]=isBalance(type)?[view.reportFrom,view.reportTo]:dates();if(!validDate(a)||!validDate(b)||a>b){alert('Informe um período válido, com a data inicial anterior ou igual à final.');return}
  view.reportType=type;view.reportFrom=a;view.reportTo=b;
  if(apply){if(usesFinancialSources(type)&&balanceState().errors.length)loadBalance(true);if(type==='labpayments')loadLabReportOrders();render();return}
  // Revalidar contexto e permissões imediatamente antes de exportar.
  if(!clinicReady() || !allowed(type))return;
  const r=rows(type,a,b);
  const html=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>${safe(kinds[type])}</title><style>body{font:12px Arial;margin:24px;color:#222}h1{color:#bd6000}table{border-collapse:collapse;width:100%}th,td{padding:7px;text-align:left;border-bottom:1px solid #ddd}th{background:#f2eee9}@page{size:A4 landscape;margin:12mm}</style><h1>NexoDent — ${safe(kinds[type])}</h1><p>${type==='generalexpenses'?'Todas as despesas carregadas':'Período: '+safe(a)+' a '+safe(b)} · Dados carregados no navegador; podem estar incompletos.</p><p>${safe(r.summary)}</p><table><thead><tr>${r.heads.map(h=>`<th>${safe(h)}</th>`).join('')}</tr></thead><tbody>${r.items.map(row=>`<tr>${row.map(v=>`<td>${safe(v)}</td>`).join('')}</tr>`).join('')}</tbody></table></html>`;
  const w=window.open('','_blank');if(!w){alert('Permita janelas pop-up para imprimir o relatório.');return}w.document.write(html);w.document.close();w.focus();setTimeout(()=>w.print(),400);
 },true);
 function refreshVisibleBalance(){
  if(document.hidden||view.h!=='reports'||!usesFinancialSources(view.reportType)||document.activeElement?.id==='nx-r-year')return;
  if(Date.now()-balanceState().loadedAt>=60000)loadBalance(true);
 }
 setInterval(refreshVisibleBalance,15000);
 window.addEventListener('focus',refreshVisibleBalance);
 window.addEventListener('nexodent:signed-out',()=>{balanceSources=null;reportClinic=null;});
 window.addEventListener('nexodent:clinic-data-loaded',()=>{
  const id=window.OralCloud?.clinicId;
  if(reportClinic!==id){reportClinic=id;balanceSources=null;}
 });
 window.addEventListener('nexodent:expenses-updated',()=>{
  balanceSources=null;
  if(view.h==='reports'&&usesFinancialSources(view.reportType))render();
 });
 window.addEventListener('nexodent:lab-payments-updated',()=>{balanceSources=null;labEvents=[];labEventsClinic=null;labSettlements={};labSettlementClinic=null;labCashRows=[];labCashClinic=null;labExpenseRows=[];labExpenseClinic=null;if(view.h==='reports'&&usesFinancialSources(view.reportType))render();});
})();

