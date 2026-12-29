const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const code=fs.readFileSync('assets/js/features/reports.js','utf8'),model=require('../assets/js/features/cash-model.js');
function setup(){
 const events={},calls=[];
 const db={p:[{id:'p1',nome:'Paciente fictício',created_at:'2026-01-04'}],ag:[
  {id:'a',pid:'p1',data:'2026-01-05',st:'Compareceu',proc:'Limpeza'},
  {id:'b',pid:'p1',data:'2026-01-07',st:'Compareceu',proc:'Limpeza'},
  {id:'c',pid:'p2',data:'2026-01-07',st:'Faltou',proc:'Canal'},
  {id:'d',pid:'p3',data:'2026-01-07',st:'Compareceu',tipoRegistro:'aluguel'}],
 vd:[{id:'s',pid:'p1',dt:'dr',data:'2026-01-04',proc:'Limpeza',valor:1200,rep:100,pg:[{id:'r',data:'2026-01-06',valor:1000,taxaValor:10}]},{id:'old',data:'2025-01-01',valor:600,pg:[]}],
 cp:[{id:'rep',dt:'dr',data:'2026-01-05',valor:100}]};
 const view={h:'reports',reportType:'balanceannual',balanceYear:'2026',reportFrom:'2026-01-01',reportTo:'2026-12-31'};
 const c={db,view,console,Intl,Date,Map,Set,Number,Promise,pmLvl:()=>2,render:()=>{},setInterval:()=>{},document:{addEventListener(){},getElementById(){return null;}},addEventListener:(k,f)=>{events[k]=f;},NexoModules:{isAllowed:()=>true},NexoCashModel:model,OralCloud:{enabled:true,clinicId:'clinic',request:async path=>{calls.push(path);return path.includes('general_expenses')?[{id:'expense',amount:200,category:'Materiais',reference_month:'2026-01-01',paid_at:'2026-01-06'}]:path.includes('lab_payment_events')?[{id:'lab',source_order_id:'o',kind:'payment',amount:300,paid_at:'2026-01-07'}]:[];}},NexoLabLoad:async()=>{},NexoLabRead:{loaded:true,clinicId:'clinic',orders:[]},NexoGeneralExpenses:{snapshot:()=>({ready:true,rows:[{id:'e',amount:50,category:'Energia',due_date:'2026-01-02'}]}),html:()=>'<div>Despesas detalhadas</div>'},salesForAccounting:()=>db.vd,num:Number,brl:x=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(x),pName:()=> 'Paciente fictício',dName:()=> 'Dentista fictício',recebido:s=>s.pg.reduce((n,r)=>n+r.valor,0),saldoV:s=>s.valor-s.pg.reduce((n,r)=>n+r.valor,0)};
 c.window=c;vm.createContext(c);vm.runInContext(code,c);
 return {c,db,view,events,calls,html:()=>c.nexoReportsHtml()};
}
test('visão geral não inventa totais durante carregamento e reconcilia valores reais',async()=>{
 const f=setup();let h=f.html();
 assert.match(h,/Faturamento \(vendas\)/);assert.match(h,/Despesas totais<\/span><strong>Indisponível/);
 await new Promise(setImmediate);h=f.html();
 assert.match(h,/Despesas totais<\/span><strong>R\$\s*610,00/);assert.match(h,/Resultado financeiro<\/span><strong>R\$\s*390,00/);
 assert.match(h,/Pacientes atendidos<\/span><strong>1</);assert.match(h,/100% vs\. 2025/);
 assert.match(h,/Atendimentos por mês/);assert.match(h,/Distribuição de despesas/);assert.match(h,/Laboratório: R\$\s*300,00/);
 assert.equal((h.match(/data-nx-balance-monthly=/g)||[]).length,20);
});
test('todos os relatórios autorizados renderizam painel e mantêm tabelas',async()=>{
 const f=setup();f.html();await new Promise(setImmediate);
 for(const type of ['balancedentists','balanceannual','balancemonthly','cashcomplete','generalexpenses','cashcontrol','cashverified','labposting','labmatching','cashflow','labexpenses','labreconcile','labhistory','labcash','labpayments','finance','dentists','procedures','patients','laboratory','labledger','attendance']){
  f.view.reportType=type;const h=f.html();
  assert.match(h,/class="nx-r-view"/,type);assert.match(h,/class="nx-r-(?:chart|kpis)"/,type);
  assert.match(h,/id="nx-r-pdf"/,type);
  assert.doesNotMatch(h,/NaN%|Infinity%|undefined%/,type);
 }
});
test('atendimentos respeitam permissão, excluem aluguel e não expõem pacientes',()=>{
 const f=setup();f.view.reportType='attendance';let h=f.html();
 assert.match(h,/Consultas registradas<\/span><strong>3</);assert.match(h,/Atendimentos concluídos<\/span><strong>2</);assert.match(h,/Pacientes distintos atendidos<\/span><strong>1</);
 assert.doesNotMatch(h,/Paciente fictício/);
 f.c.pmLvl=k=>k==='ag'?0:2;f.view.reportType='balanceannual';h=f.html();
 assert.doesNotMatch(h,/data-nx-report-tab="attendance"|Pacientes atendidos<\/span>/);
 f.c.pmLvl=()=>0;assert.match(f.html(),/Sem acesso aos relatórios/);
});
test('troca de clínica bloqueia o painel até carregar o novo contexto',()=>{
 const f=setup();f.html();f.c.OralCloud.clinicId='another';assert.match(f.html(),/temporariamente indisponíveis/);
});

test('report navigation reuses patient tab hooks and preserves authorized selected category',()=>{
 const f=setup();let h=f.html();
 assert.match(h,/class="nexo-patient-tabbar nx-r-tabbar"/);
 assert.match(h,/class="tabs nexo-patient-tabs" data-patient-tab-scroller data-patient-key="reports"/);
 assert.equal((h.match(/data-patient-tabs-scroll=/g)||[]).length,2);
 assert.match(h,/data-nx-report-tab="balanceannual" class="on" aria-current="page"><span>Visão geral/);
 f.view.reportType='procedures';h=f.html();
 assert.match(h,/data-nx-report-tab="procedures" class="on" aria-current="page"><span>Tratamentos/);
 assert.equal((h.match(/aria-current="page"/g)||[]).length,1);
 const css=fs.readFileSync('assets/css/balance-summary.css','utf8');
 assert.match(css,/\.nx-r-kpis\s*\{\s*grid-auto-rows:1fr/);
 assert.match(css,/\.nx-balance-grid\s*\{\s*grid-auto-rows:1fr/);
});

test('ano e consultar ficam em duas células iguais, com rótulo separado',()=>{
 const f=setup();const h=f.html();
 assert.match(h,/<label for="nx-r-year">Ano de referência<\/label><select id="nx-r-year">/);
 assert.match(h,/<\/select>\s*<button type="button" class="ghost" id="nx-r-apply">Consultar<\/button>/);
 const css=fs.readFileSync('assets/css/balance-summary.css','utf8');
 assert.match(css,/\.nx-balance-year \{ display:grid!important; grid-template-columns:repeat\(2,minmax\(0,1fr\)\); grid-template-rows:auto 46px/);
});
