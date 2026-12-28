const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const cash=fs.readFileSync('assets/js/features/cash.js','utf8');
const catalog=fs.readFileSync('assets/js/features/catalogs.js','utf8');
const css=fs.readFileSync('assets/css/mobile-alignment.css','utf8');
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
test('expense rows retain all financial fields, action cells and total',()=>{
 const ctx={today:()=> '2026-12-28',esc,dBR:s=>s||'—',mBR:s=>s,money:v=>'R$ '+(v/100).toFixed(2),expenseActions:()=>'<button data-cash="edit">Editar</button>'};
 vm.runInNewContext(cash.slice(cash.indexOf(' function expenseTable('),cash.indexOf(' function expenseActions(')),ctx);
 const html=ctx.expenseTable([{month:'2026-12',date:'2026-12-01',description:'Despesa de teste',category:'Material',cents:12700,paid:true,expense:{due_date:'2026-12-05'}}],true,'Vazio','Total da lista');
 for(const field of ['Mês ref.','Data','Vencimento','Descrição','Categoria','Valor','Situação'])assert.ok(html.includes('data-label="'+field+'"'));
 assert.match(html,/Despesa de teste/);assert.match(html,/R\$ 127\.00/);assert.match(html,/data-cash="edit"/);assert.match(html,/Total da lista/);
 assert.match(ctx.expenseTable([],true,'Vazio','Total'),/colspan="8">Vazio/);
});
test('material creation preserves input IDs, unit selector and add action',()=>{
 const ctx={db:{mt:[]},view:{mtq:''},UNS:['un','ml'],esc};
 vm.runInNewContext(catalog.slice(catalog.indexOf('function mtHtml()'),catalog.indexOf('function prHtml()')),ctx);
 const html=ctx.mtHtml();
 assert.match(html,/ov-mt-create/);assert.match(html,/ov-mt-fields/);
 for(const id of ['mtn','mtp','mtq','mtu','mts','mtv']){assert.ok(html.includes('id="'+id+'"'));assert.ok(html.includes('for="'+id+'"'))}
 assert.match(html,/data-act="addmt"/);assert.match(html,/<option>un<\/option>/);
});
test('mobile control grids and expense cards are scoped; overall actions preserved',()=>{
 assert.match(css,/nx-cash-head-actions/);assert.match(css,/nx-cash-expense-table tbody>tr/);assert.match(css,/ov-mt-fields>.row\{display:contents!important/);
 for(const action of ['import','new','refresh','csv','new-category','paid','pending'])assert.ok(cash.includes('data-cash="'+action+'"')||cash.includes("filterButton('"+action+"'"));
 assert.match(fs.readFileSync('index.html','utf8'),/mobile-alignment\.css\?build=500/);
});
