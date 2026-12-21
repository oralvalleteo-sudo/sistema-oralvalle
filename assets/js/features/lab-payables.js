/* Contas dos laboratórios: mesma fonte de trabalhos e pagamentos dos relatórios. */
(function(root){
 'use strict';
 const cents=v=>{const n=Number(v??0);if(!Number.isFinite(n)||n<0)throw Error('Valor financeiro inválido. Confira os registros do laboratório.');return Math.round(n*100);};
 function calculate(orders,settlements,events){
  const legacy=new Map(),payments=new Map();
  for(const s of settlements)legacy.set(String(s.source_order_id),cents(s.paid_amount));
  for(const e of events){const id=String(e.source_order_id),p=payments.get(id)||{opening:0,installments:0};p[e.kind==='opening'?'opening':'installments']+=cents(e.amount);payments.set(id,p);}
  return orders.map(o=>{const p=payments.get(String(o.id))||{opening:0,installments:0};const cost=cents(o.laboratory_cost),paid=Math.max(legacy.get(String(o.id))||0,p.opening)+p.installments;return {...o,cost,paid,balance:Math.max(0,cost-paid),excess:Math.max(0,paid-cost),canceled:o.status==='Cancelado'};}).filter(row=>!(row.execution_location==='clinic'&&row.cost===0&&row.paid===0));
 }
 function group(rows){const groups=new Map();for(const row of rows.filter(r=>!r.canceled)){const key=String(row.laboratory||'A definir').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');const g=groups.get(key)||{key,name:String(row.laboratory||'A definir').trim(),patients:new Set(),works:0,cost:0,paid:0,balance:0,excess:0,unpriced:0};g.patients.add(String(row.patient_id));g.works++;g.cost+=row.cost;g.paid+=row.paid;if(!row.cost)g.unpriced++;groups.set(key,g);}for(const g of groups.values()){g.balance=Math.max(0,g.cost-g.paid);g.excess=Math.max(0,g.paid-g.cost);}return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));}
 const core={calculate,group};
 if(typeof module==='object'&&module.exports)module.exports=core;
 if(!root.document)return;
 root.NexoLabBalance=calculate;
 const $=id=>document.getElementById(id),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const money=v=>(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
 function moneyTotal(cents){
  const value=money(cents);
  return `<strong class="nxlab-money-total" style="--nxlab-amount-length:${value.length}">${value}</strong>`;
 }
 const clinic=()=>root.OralCloud?.clinicId;
 const allowed=()=>typeof pmLvl==='function'&&pmLvl('lab')>=1&&pmLvl('pac')>=1&&pmLvl('vd')>=1&&(!root.NexoModules||root.NexoModules.isAllowed('finance')===true);
 const writable=()=>allowed()&&pmLvl('vd')>=2;
 const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
 const patient=id=>id==='avulso'?'Lançamento avulso':(typeof db==='undefined'?[]:db.p||[]).find(p=>String(p.id)===String(id))?.nome||'Paciente não disponível';
 const redraw=()=>{if((typeof view==='undefined'?null:view.h)==='lab'&&!(typeof view==='undefined'?null:view.id)&&typeof root.render==='function')root.render();};
 let rows=[],events=[],settlements=[],loaded=null,loading=false,error='',epoch=0,selected='',query='',status='pending',payment=null,saving=false,history=null,attempted=null,operationError='',accountPayment=null;
 function clear(){epoch++;rows=[];events=[];settlements=[];loaded=null;loading=false;error='';attempted=null;selected='';query='';payment=null;history=null;saving=false;operationError='';accountPayment=null;}
 async function all(table,fields,id){const result=[];for(let offset=0;offset<20000;offset+=500){if(clinic()!==id||!allowed())throw Error('Clínica ou permissão alterada.');const page=await root.OralCloud.request('/rest/v1/'+table+'?select='+fields+'&clinic_id=eq.'+encodeURIComponent(id)+'&order='+ (table==='nexodent_lab_settlements'?'source_order_id':'id')+'.asc&limit=500&offset='+offset);if(!Array.isArray(page))throw Error('Resposta financeira inválida.');result.push(...page);if(page.length<500)return result;}throw Error('Consulta excedeu 20 mil registros. Os totais foram bloqueados para evitar valores incompletos.');}
 async function load(force=false){
  if(loading||!allowed())return;const id=clinic();if(!root.OralCloud?.enabled||!id){error='Conecte-se à clínica no Supabase para consultar pagamentos compartilhados.';redraw();return;}
  if(loaded&&loaded!==id)clear();const current=++epoch;loading=true;loaded=null;rows=[];attempted=id;error='';redraw();
  try{const [snapshot,s,e]=await Promise.all([root.NexoLabLoad(!!force),all('nexodent_lab_settlements','source_order_id,paid_amount,paid_at,payment_method',id),all('nexodent_lab_payment_events','id,source_order_id,amount,paid_at,payment_method,kind',id)]);if(current!==epoch||clinic()!==id||!allowed())return;if(!snapshot?.loaded||snapshot.clinicId!==id)throw Error('Os trabalhos não foram carregados completamente.');rows=calculate(snapshot.orders||[],s,e);events=e;settlements=s;loaded=id;}
  catch(e){if(current!==epoch||clinic()!==id)return;loaded=null;rows=[];error='Não foi possível conferir os valores pagos. Os totais não serão apresentados como zero. '+(e.message||'Tente atualizar.');}
  finally{if(current===epoch){loading=false;redraw();}}
 }
 function visible(){return rows.filter(r=>!r.canceled||r.paid>0).filter(r=>!selected||labKey(r.laboratory||'A definir')===selected).filter(r=>!query||[patient(r.patient_id),r.laboratory,r.work_description].some(v=>String(v||'').toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')))).filter(r=>status==='all'||(status==='pending'?r.balance>0||!r.cost||r.canceled:status==='partial'?r.paid>0&&r.balance>0:!r.canceled&&r.cost>0&&r.balance===0));}
 function table(){const items=visible();return `<div class="nxlab-money-scroll"><table class="nxlab-money-table nxlab-money-patients" aria-label="Trabalhos e pagamentos por paciente"><thead><tr>${['Paciente','Laboratório / trabalho','Custo','Pago','A pagar','Situação','Ações'].map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${items.map(r=>`<tr><td class="nxlab-money-patient">${esc(patient(r.patient_id))}</td><td class="nxlab-money-work">${esc(r.laboratory)} · <small>${esc(r.work_description)}</small></td><td class="nxlab-money-amount"><span class="nxlab-money-label" aria-hidden="true">Custo</span>${money(r.cost)}</td><td class="nxlab-money-amount"><span class="nxlab-money-label" aria-hidden="true">Pago</span>${money(r.paid)}</td><td class="nxlab-money-amount"><span class="nxlab-money-label" aria-hidden="true">A pagar</span>${r.canceled?'Conferir cancelamento':money(r.balance)}</td><td class="nxlab-money-status">${r.canceled?'Cancelado com pagamento':!r.cost?'Custo não informado':r.excess?'Pagamento acima do custo':r.balance===0?'Pago':r.paid?'Parcial':'A pagar'}</td><td class="nxlab-money-actions">${r.patient_id==='avulso'&&writable()&&!r.canceled&&r.balance>0?`<button type="button" data-lab-money="pay" data-order="${esc(r.id)}">Pagar</button>`:''}<button type="button" class="ghost sm" data-lab-money="history"  data-order="${esc(r.id)}">Histórico</button>${writable()?`<button type="button" class="danger sm" data-lab-money="delete" data-order="${esc(r.id)}" ${r.paid>0?'disabled title="Este trabalho possui pagamentos registrados. Confira o histórico antes de excluir."':''}>Excluir</button>`:''}</td></tr>`).join('')||'<tr><td colspan="7">Nenhum trabalho neste filtro.</td></tr>'}</tbody></table></div>`;}
 function paymentForm(){const r=rows.find(r=>String(r.id)===payment);if(!r)return '';return `<form id="lab-money-payment" class="card"><h3>Pagamento ao laboratório</h3><p>${esc(patient(r.patient_id))} · ${esc(r.laboratory)} · ${esc(r.work_description)}</p><p>Saldo deste trabalho: <strong>${money(r.balance)}</strong>. Informe a data em que o pagamento foi realizado, inclusive se foi em outro mês.</p><label>Valor da parcela<input id="lab-money-amount" type="number" min="0.01" max="${r.balance/100}" step="0.01" value="${r.balance/100}" required></label><label>Data do pagamento<input id="lab-money-date" type="date" value="${today()}" max="${today()}" required></label><label>Forma<select id="lab-money-method">${['Pix','Dinheiro','Transferência','Cartão','Boleto','Outro'].map(m=>`<option>${m}</option>`).join('')}</select></label><p>O registro usa o histórico existente e não cria automaticamente uma segunda despesa no caixa.</p><button type="submit" ${saving?'disabled':''}>${saving?'Registrando…':'Confirmar pagamento realizado'}</button> <button type="button" class="ghost" data-lab-money="cancel" ${saving?'disabled':''}>Cancelar</button></form>`;}

 function scrollToAccountPayment(){
  const go=()=>{
   const form=$('lab-money-account-payment');
   if(form){form.scrollIntoView({behavior:'smooth',block:'center'});const field=$('lab-money-target');if(field)field.focus({preventScroll:true});}
  };
  if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>requestAnimationFrame(go));else setTimeout(go,80);
 }
 function outstanding(key){
  return rows.filter(r=>!r.canceled&&r.balance>0&&labKey(r.laboratory||'A definir')===key);
 }
 const orderLabel=r=>[r.work_description,patient(r.patient_id),r.due_at||r.received_at,String(r.id).slice(-6)].filter(Boolean).join(' · ');
 function paymentTarget(g){
  const jobs=outstanding(g.key);
  if(!jobs.length)return null;
  const value=$('lab-money-target')?.value;
  if(value==='account')return {limit:g.balance};
  const order=jobs.find(r=>'order:'+r.id===value);
  return order?{order,limit:Math.min(order.balance,g.balance)}:null;
 }
 document.addEventListener('change',e=>{
  if(e.target.id!=='lab-money-target')return;
  const g=group(rows).find(item=>item.key===accountPayment);
  if(!g)return;
  const target=paymentTarget(g),field=$('lab-money-account-amount');
  field.disabled=!target;
  field.max=String((target?.limit??g.balance)/100);
  field.value=target?field.max:'';
  $('lab-money-split').hidden=!target||!!target.order;
 });
 function accountPaymentForm(){
  const g=group(rows).find(item=>item.key===accountPayment);
  if(!g)return '';
  const jobs=outstanding(g.key);
  return `<form id="lab-money-account-payment" class="card"><h3>Dar baixa na dívida do laboratório</h3>
  <p><strong>${esc(g.name)}</strong> · Saldo total de ${money(g.balance)}</p>
  <label>Destino do pagamento<select id="lab-money-target" required>
   ${jobs.length!==1?'<option value="">Escolha o trabalho ou a baixa geral</option>':''}
   ${jobs.map(r=>`<option value="order:${esc(r.id)}">${esc(orderLabel(r))} · ${money(r.balance)}</option>`).join('')}
   ${jobs.length>1?'<option value="account">Baixa geral · distribuir pelos trabalhos mais antigos</option>':''}
  </select></label>
  <p id="lab-money-split" hidden>A baixa geral paga primeiro os trabalhos cadastrados há mais tempo. Cada parcela aparece separadamente em Despesas.</p>
  <label>Valor pago (R$)<input id="lab-money-account-amount" ${jobs.length===1?'':'disabled'} type="number" min="0.01" max="${g.balance/100}" step="0.01" value="${g.balance/100}" required></label><label>Data do pagamento<input id="lab-money-account-date" type="date" value="${today()}" max="${today()}" required></label><label>Forma<select id="lab-money-account-method">${['Pix','Dinheiro','Transferência','Cartão','Boleto','Outro'].map(m=>`<option>${m}</option>`).join('')}</select></label><p>Os trabalhos e seus custos originais serão preservados. A baixa será registrada no histórico financeiro do laboratório.</p><button type="submit" ${saving?'disabled':''}>${saving?'Registrando…':'Confirmar baixa'}</button> <button type="button" class="ghost" data-lab-money="account-cancel" ${saving?'disabled':''}>Cancelar</button></form>`;
 }
 async function saveAccountPayment(e){
  e.preventDefault();
  if(saving||!writable()||loaded!==clinic()||!accountPayment)return;
  const id=clinic(),current=epoch,g=group(rows).find(item=>item.key===accountPayment);
  if(!g||g.balance<=0)return;
  const target=paymentTarget(g);
  if(!target){alert('Escolha o destino do pagamento.');return;}
  const raw=$('lab-money-account-amount').value,n=Number(raw),amount=Math.round(n*100),paidAt=$('lab-money-account-date').value,method=$('lab-money-account-method').value;
  if(!raw||!Number.isFinite(n)||Math.abs(n*100-amount)>0.00001||amount<=0||amount>target.limit){operationError='Informe um valor positivo, com até duas casas decimais, limitado ao saldo selecionado.';alert(operationError);return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)||Number.isNaN(Date.parse(paidAt))||new Date(paidAt+'T12:00:00Z').toISOString().slice(0,10)!==paidAt||paidAt>today()){alert('Informe uma data válida de pagamento já realizado.');return;}
  const destination=target.order?orderLabel(target.order):'Baixa geral por ordem de cadastro, com lançamentos separados em Despesas';
  if(!confirm(`Confirmar ${money(amount)} para ${g.name}?\n${destination}\nSaldo do laboratório após a baixa: ${money(g.balance-amount)}.`))return;
  saving=true;accountPayment=null;operationError='';redraw();
  try{
   if(target.order){
    await root.OralCloud.request('/rest/v1/rpc/nexodent_add_lab_payment_event',{method:'POST',body:{p_clinic:id,p_order_id:String(target.order.id),p_amount:amount/100,p_paid_at:paidAt,p_method:method}});
   }else await root.OralCloud.request('/rest/v1/rpc/nexodent_add_lab_account_payment',{method:'POST',body:{p_clinic:id,p_laboratory:g.name,p_amount:amount/100,p_paid_at:paidAt,p_method:method}});
   if(current!==epoch||clinic()!==id)return;
   await load(true);
   root.dispatchEvent(new CustomEvent('nexodent:lab-payments-updated'));
  }catch(err){
   if(current===epoch&&clinic()===id){operationError='Não foi possível confirmar a baixa. Atualize os valores antes de tentar novamente: '+(err.message||'erro de conexão');loaded=null;rows=[];attempted=id;}
  }finally{if(clinic()===id){saving=false;redraw();}}
 }
 function historyHtml(){const r=rows.find(r=>String(r.id)===history);if(!r)return '';const list=events.filter(e=>String(e.source_order_id)===history&&e.kind!=='opening');const opening=Math.max(cents(settlements.find(s=>String(s.source_order_id)===history)?.paid_amount),events.filter(e=>String(e.source_order_id)===history&&e.kind==='opening').reduce((n,e)=>n+cents(e.amount),0));return `<section class="card"><h3>Histórico — ${esc(patient(r.patient_id))}</h3><p>${esc(r.laboratory)} · ${esc(r.work_description)}</p>${opening?`<p>Pagamentos anteriores consolidados: ${money(opening)} (contados uma única vez).</p>`:''}${list.map(e=>`<p>${esc(e.paid_at)} · ${esc(e.payment_method||'Não informada')} · ${money(cents(e.amount))}</p>`).join('')||'<p>Nenhuma parcela individual registrada.</p>'}</section>`;}
 const canAdd=()=>writable()&&pmLvl('lab')>=2&&pmLvl('pac')>=2;
 const labLabel=name=>String(name||'').trim().replace(/\s+/g,' ').normalize('NFC');
 const labKey=name=>labLabel(name).toLocaleLowerCase('pt-BR');
 const preferenceKey=()=>JSON.stringify(['lab-hidden',clinic(),root.ME?.id||(typeof ME!=='undefined'&&ME?.id)||'local']);
 function hiddenLabs(){
  try{return new Set(JSON.parse(localStorage.getItem(preferenceKey())||'[]'));}catch{return new Set();}
 }
 function labNames(){
  const names=new Map();
  for(const row of rows){
   const key=labKey(row.laboratory);
   if(key&&key!=='a definir'&&!names.has(key))names.set(key,labLabel(row.laboratory));
  }
  return names;
 }
 function labOptions(){
  const hidden=hiddenLabs();
  return [...labNames()].filter(([key])=>!hidden.has(key)).map(([,name])=>`<option value="${esc(name)}"></option>`).join('');
 }
 document.addEventListener('change',e=>{
  const input=e.target;
  if(!input.matches?.('[data-lab-suggestion]')||!canAdd()||loaded!==clinic())return;
  const hidden=hiddenLabs(),key=input.dataset.labSuggestion;
  if(input.checked)hidden.delete(key);else hidden.add(key);
  try{
   localStorage.setItem(preferenceKey(),JSON.stringify([...hidden]));
   $('lab-money-names').innerHTML=labOptions();
   const field=input.form.elements.lab;
   if(!input.checked&&labKey(field.value)===key)field.value='';
  }catch{input.checked=!input.checked;alert('Não foi possível salvar as sugestões neste navegador.');}
 });
 function standaloneForm(){
  if(!canAdd())return '';
  const labs=labNames(),hidden=hiddenLabs();
  return `<form id="lab-money-add" hidden class="nxlab-grid" style="display:none">
    <label class="nxlab-field">Laboratório<input name="lab" autocomplete="off" list="lab-money-names" maxlength="160" required></label>
    <datalist id="lab-money-names">${labOptions()}</datalist>
    <label class="nxlab-field">Descrição<input name="description" maxlength="240" required></label>
    <label class="nxlab-field">Valor (R$)<input name="amount" type="number" min="0.01" step="0.01" max="9999999999.99" required></label>
    <label class="nxlab-field">Vencimento<input name="due" type="date"></label>
    <div><button type="submit">Salvar valor a pagar</button><button type="button" data-lab-money="cancel">Cancelar</button></div>
    ${labs.size?`<details style="grid-column:1/-1"><summary>Gerenciar sugestões de laboratórios</summary>
     <p>Desmarque para remover da lista neste navegador. Os saldos e pagamentos serão mantidos.</p>
     ${[...labs].map(([key,name])=>`<label style="display:block"><input type="checkbox" style="width:auto" data-lab-suggestion="${esc(key)}" ${hidden.has(key)?'':'checked'}> ${esc(name)}</label>`).join('')}
    </details>`:''}
   </form>`;
 }
 async function addStandalone(e){
  e.preventDefault();
  if(saving||!canAdd()||!loaded||loaded!==clinic())return;
  const form=e.target,data=new FormData(form),current=epoch,id=loaded;
  const laboratory=labNames().get(labKey(data.get('lab')))||labLabel(data.get('lab')),work_description=data.get('description').trim(),cost=Number(data.get('amount'));
  if(!laboratory||!work_description||!Number.isFinite(cost)||cost<=0)return alert('Informe laboratório, descrição e valor positivo.');
  const key=form.dataset.key,at=new Date().toISOString();
  saving=true;operationError='';
  form.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
   const body={id:key,clinic_id:id,patient_id:'avulso',auto_source_key:'avulso:'+key,
    laboratory,work_description,laboratory_cost:cost,due_at:data.get('due')||today(),
    stage:'Planejamento',status:'Pendente',history:[{at,text:'Valor a pagar avulso cadastrado.'}],comments:[],created_at:at,updated_at:at};
   const result=await root.OralCloud.request('/rest/v1/nexodent_lab_orders',{method:'POST',body,headers:{Prefer:'return=representation'}});
   if(current!==epoch||clinic()!==id)return;
   if(result?.[0]?.id!==key)throw Error('O banco não confirmou o lançamento.');
   selected=query='';status='pending';saving=false;
   await load(true);
   root.dispatchEvent(new CustomEvent('nexodent:lab-payments-updated'));
  }catch(err){
   if(current===epoch&&clinic()===id){
    form.querySelectorAll('button').forEach(b=>b.disabled=false);
    alert('Confira o saldo antes de tentar novamente. '+err.message);
   }
  }finally{if(current===epoch)saving=false;}
 }
 function html(){
  if(!allowed()){if(loaded)clear();return '<section class="card"><h3>Contas dos laboratórios</h3><p>É necessário acesso de consulta a pacientes e financeiro.</p></section>';}
  if(loaded&&loaded!==clinic())clear();
  if(!loading&&attempted!==clinic()&&root.OralCloud?.enabled&&clinic())setTimeout(load,0);
  const ready=loaded===clinic()&&!!loaded;
  const toolbar='<div class="nxlab-actions nxlab-payable-actions"><button type="button" data-lab-money="refresh" '+(loading||saving?'disabled':'')+'>Atualizar valores</button>'+(ready?'<button type="button" class="ghost" data-lab-money="export">Exportar contas CSV</button>':'')+(pmLvl('vd')>=2&&root.NexoModules?.isAllowed('finance')===true?'<button type="button" class="ghost" data-lab-money="retro">Registrar pagamento retroativo sem trabalho vinculado</button>':'')+
   (ready&&canAdd()?'<button type="button" data-lab-money="add">+ Adicionar valor a pagar</button>':'')+'</div>';
  if(!ready)return `<section class="card"><h3>Contas dos laboratórios</h3><p role="status">${loading?'Conferindo trabalhos e pagamentos…':esc(error||'Consulte os custos, pagamentos e saldos por laboratório. É necessário conexão ao Supabase.')}</p>${toolbar}</section>`;
  const active=rows.filter(r=>!r.canceled),groups=group(rows),sum=k=>active.reduce((s,r)=>s+r[k],0),canceledPaid=rows.filter(r=>r.canceled&&r.paid>0),unknown=active.filter(r=>!r.cost).length;
  return `<section class="card"><h3>Contas dos laboratórios</h3><p>Todos os trabalhos não cancelados, inclusive entregues e sem data de entrega. Os totais gerais abaixo não mudam com os filtros da lista.</p>${toolbar}${standaloneForm()}<p role="status">${esc(error||operationError)}</p><div class="nxlab-metrics nxlab-money-metrics"><div><strong>${new Set(active.map(r=>String(r.patient_id))).size}</strong><span>Pacientes com trabalhos</span></div><div><strong>${active.length}</strong><span>Trabalhos</span></div><div>${moneyTotal(sum('cost'))}<span>Custo total cadastrado</span></div><div>${moneyTotal(sum('paid'))}<span>Pago aos laboratórios</span></div><div>${moneyTotal(sum('balance'))}<span>A pagar</span></div></div>${unknown?`<p class="note">${unknown} trabalho(s) sem custo informado. Cadastre o valor na aba Trabalhos; esses custos não estão incluídos no total.</p>`:''}${canceledPaid.length?`<p class="nxlab-error">${canceledPaid.length} trabalho(s) cancelado(s) têm pagamentos, total ${money(canceledPaid.reduce((s,r)=>s+r.paid,0))}. Estão separados dos totais: confira devolução ou crédito com o laboratório. Cancelar o trabalho não estorna pagamentos.</p>`:''}${sum('excess')?`<p class="nxlab-error">Pagamentos acima do custo: ${money(sum('excess'))}. Confira os trabalhos antes de registrar novas parcelas.</p>`:''}<h4>Resumo por laboratório</h4><div class="nxlab-money-scroll"><table class="nxlab-money-table" aria-label="Resumo por laboratório"><thead><tr>${['Laboratório','Chave Pix','Pacientes','Trabalhos','Custo','Pago','A pagar','Baixa'].map(s=>`<th scope="col">${s}</th>`).join('')}</tr></thead><tbody>${groups.map(g=>`<tr><td>${esc(g.name)}</td><td>${['a definir','na clínica','na clinica'].includes(g.key)?'':root.NexoPayeePix?.button('laboratory',g.key,g.name)||''}</td><td>${g.patients.size}</td><td>${g.works}${g.unpriced?` (${g.unpriced} sem custo)`:''}</td><td>${money(g.cost)}</td><td>${money(g.paid)}</td><td>${money(g.balance)}</td><td>${writable()&&g.balance>0?`<button type="button" class="sm" data-lab-money="account-pay" data-lab="${esc(g.key)}">Dar baixa</button>`:'—'}</td></tr>`).join('')||'<tr><td colspan="8">Cadastre um trabalho para iniciar.</td></tr>'}</tbody></table></div><h4>Trabalhos e pagamentos por paciente</h4><div class="nxlab-filters"><select id="lab-money-laboratory" aria-label="Filtrar laboratório"><option value="">Todos os laboratórios</option>${[...new Set(rows.map(r=>labKey(r.laboratory||'A definir')))].sort().map(l=>`<option value="${esc(l)}" ${selected===l?'selected':''}>${esc(rows.find(r=>labKey(r.laboratory||'A definir')===l)?.laboratory||l)}</option>`).join('')}</select><select id="lab-money-status" aria-label="Situação de pagamento">${[['pending','A pagar / conferir'],['partial','Parcialmente pago'],['paid','Pagos'],['all','Todos']].map(([v,s])=>`<option value="${v}" ${status===v?'selected':''}>${s}</option>`).join('')}</select><input id="lab-money-search" type="search" placeholder="Paciente ou trabalho — Enter para buscar" value="${esc(query)}" aria-label="Pesquisar contas"></div>${accountPayment?accountPaymentForm():''}${payment?paymentForm():''}${history?historyHtml():''}${table()}<p class="note">Pagamentos parciais e saldos anteriores usam os mesmos registros dos relatórios. Conferir uma conta não movimenta o banco nem registra automaticamente uma despesa no caixa. Entrega e pagamento são situações independentes.</p></section>`;
 }
 async function save(e){e.preventDefault();if(saving||!writable()||loaded!==clinic())return;const id=clinic(),current=epoch,r=rows.find(r=>String(r.id)===payment);if(!r||r.canceled)return;const latest=root.NexoLabRead?.orders?.find(o=>String(o.id)===payment);if(!latest||latest.status==='Cancelado'||cents(latest.laboratory_cost)!==r.cost){alert('O trabalho mudou. Feche o pagamento e atualize os valores antes de registrar.');return;}const raw=$('lab-money-amount').value,n=Number(raw),amount=Math.round(n*100),paidAt=$('lab-money-date').value,method=$('lab-money-method').value;
  if(!raw||!Number.isFinite(n)||Math.abs(n*100-amount)>0.00001||amount<=0||amount>r.balance){operationError='Informe uma parcela positiva, com até duas casas decimais, limitada ao saldo do trabalho.';alert(operationError);return;}
  if(!/^\d{4}-\d{2}-\d{2}$/.test(paidAt)||Number.isNaN(Date.parse(paidAt))||new Date(paidAt+'T12:00:00Z').toISOString().slice(0,10)!==paidAt||paidAt>today()){alert('Informe uma data válida de pagamento já realizado.');return;}
  if(!confirm(`Confirmar ${money(amount)} pagos a ${r.laboratory} pelo trabalho de ${patient(r.patient_id)}?`))return;
  saving=true;$('lab-money-payment').querySelectorAll('button').forEach(b=>b.disabled=true);operationError='';
  try{await root.OralCloud.request('/rest/v1/rpc/nexodent_add_lab_payment_event',{method:'POST',body:{p_clinic:id,p_order_id:String(r.id),p_amount:amount/100,p_paid_at:paidAt,p_method:method}});if(current!==epoch||clinic()!==id)return;payment=null;saving=false;await load(true);root.dispatchEvent(new CustomEvent('nexodent:lab-payments-updated'));}
  catch(error){if(current===epoch&&clinic()===id){operationError='Não foi possível confirmar o pagamento. Atualize os valores antes de tentar novamente: '+error.message;payment=null;loaded=null;rows=[];attempted=id;error=operationError;}}
  finally{if(clinic()===id){saving=false;redraw();}}
 }

 async function deleteOrder(orderId){
  if(!writable()||loaded!==clinic()||saving)return;
  const r=rows.find(item=>String(item.id)===String(orderId));
  if(!r)return;
  const hasSettlement=settlements.some(item=>String(item.source_order_id)===String(orderId)&&cents(item.paid_amount)>0);
  const hasEvents=events.some(item=>String(item.source_order_id)===String(orderId)&&cents(item.amount)>0);
  if(r.paid>0||hasSettlement||hasEvents){alert('Este trabalho possui pagamentos registrados. Para preservar o histórico financeiro, não é possível excluí-lo por esta tela. Confira o histórico e faça a conferência/estorno antes.');return;}
  if(!confirm(`Excluir definitivamente o lançamento de ${patient(r.patient_id)} — ${r.laboratory} · ${r.work_description}? Esta ação não pode ser desfeita.`))return;
  const id=clinic(),current=epoch; saving=true; operationError=''; redraw();
  try{
   const removed=await root.OralCloud.request('/rest/v1/nexodent_lab_orders?id=eq.'+encodeURIComponent(orderId)+'&clinic_id=eq.'+encodeURIComponent(id),{method:'DELETE',headers:{'Prefer':'return=representation'}});
   if(!Array.isArray(removed)||removed.length!==1||String(removed[0].id)!==String(orderId))throw Error('O banco não confirmou a exclusão. Verifique as permissões DELETE (RLS) da tabela de trabalhos.');
   if(current!==epoch||clinic()!==id)return;
   payment=null;history=null;loaded=null;attempted=null;
   await load();
   root.dispatchEvent(new CustomEvent('nexodent:lab-orders-updated'));
  }catch(err){if(current===epoch&&clinic()===id){operationError='Não foi possível excluir o lançamento: '+(err.message||'erro de conexão');alert(operationError);}}
  finally{if(clinic()===id){saving=false;redraw();}}
 }
 function csv(){if(!allowed()||loaded!==clinic())return;const cell=v=>'"'+String(v??'').replace(/^[=+@\-\t\r]/,v=>"'"+v).replace(/"/g,'""')+'"';const data=[['Paciente','Laboratório','Trabalho','Custo','Pago','A pagar','Status do trabalho'],...visible().map(r=>[patient(r.patient_id),r.laboratory,r.work_description,(r.cost/100).toFixed(2),(r.paid/100).toFixed(2),r.canceled?'Conferir cancelamento':(r.balance/100).toFixed(2),r.status])];const blob=new Blob(['\uFEFF'+data.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='contas-laboratorios-'+today()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 document.addEventListener('click',e=>{const b=e.target.closest('[data-lab-money]');if(!b||!allowed())return;e.preventDefault();const action=b.dataset.labMoney;if(action==='retro'){root.NexoCash?.openExpense('Laboratório',true);return;}if(action==='refresh'){load(true);return;}if(action==='export'){csv();return;}if(action==='delete'){deleteOrder(b.dataset.order);return;}if(loaded!==clinic()||saving)return;if(action==='add'&&canAdd()){
   const form=$('lab-money-add');
   form.dataset.key ||= crypto.randomUUID();
   form.hidden=false;form.style.display='grid';form.elements.lab.focus();return;
  }
  if(action==='cancel')payment=null;if(action==='account-cancel')accountPayment=null;if(action==='account-pay'&&writable()){accountPayment=b.dataset.lab;payment=null;history=null;}if(action==='pay'&&writable()){payment=b.dataset.order;history=null;accountPayment=null;}if(action==='history'){history=history===b.dataset.order?null:b.dataset.order;payment=null;}redraw();if(action==='account-pay')scrollToAccountPayment();});
 document.addEventListener('submit',e=>{if(e.target.id==='lab-money-add')addStandalone(e);else if(e.target.id==='lab-money-payment')save(e);else if(e.target.id==='lab-money-account-payment')saveAccountPayment(e);});
 document.addEventListener('change',e=>{if(e.target.id==='lab-money-laboratory')selected=e.target.value;else if(e.target.id==='lab-money-status')status=e.target.value;else if(e.target.id==='lab-money-search')query=e.target.value;else return;payment=null;redraw();});
 document.addEventListener('keydown',e=>{if(e.target.id==='lab-money-search'&&e.key==='Enter'){e.preventDefault();query=e.target.value;redraw();}});
 root.addEventListener('nexodent:signed-out',()=>{clear();});
 root.addEventListener('nexodent:clinic-data-loaded',()=>{clear();redraw();});
 root.addEventListener('nexodent:lab-orders-updated',()=>{if(loaded&&root.NexoLabRead?.clinicId===loaded&&!payment&&!saving){loaded=null;attempted=null;redraw();}});
 root.addEventListener('nexodent:lab-payments-updated',event=>{if(event.detail?.source==='historical-completion'||(typeof view==='undefined'?null:view.h)!=='lab'){loaded=null;attempted=null;}});
 async function openPayment(orderId){
  if(!writable()||saving)return;
  const activeClinic=clinic();
  await load();
  if(clinic()!==activeClinic||loaded!==activeClinic||view.h!=='lab'||view.id)return;
  const order=rows.find(row=>String(row.id)===orderId);
  if(!order||order.canceled||!order.balance){alert('Este trabalho não tem saldo disponível para pagamento.');return;}
  payment=orderId;history=null;redraw();
  $('lab-money-payment')?.scrollIntoView({block:'start'});
 }
 root.NexoLabPayables={html,load,clear,openPayment};
})(typeof window==='undefined'?globalThis:window);
