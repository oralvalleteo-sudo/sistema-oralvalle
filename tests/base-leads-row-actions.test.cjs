const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'crm/css/base-leads.css'),'utf8');
test('os três botões de linha possuem destinos de ação',()=>{
 assert.ok(js.includes("data-edit="));
 assert.ok(js.includes("data-history="));
 assert.ok(js.includes("data-more="));
 assert.ok(js.includes("panelMode='edit'"));
 assert.ok(js.includes("panelMode='history'"));
 assert.ok(js.includes("panelMode='more'"));
});
test('eventos de clique são capturados antes de outros manipuladores',()=>{
 assert.ok(js.includes("document.addEventListener('click',async e=>"));
 assert.ok(js.includes("},true);"));
});
test('o lápis, relógio e menu levam o painel à área visível',()=>{
 assert.ok(js.includes("selectedRow.insertAdjacentElement('afterend',detailRow)"));
});
test('histórico mostra eventos e data',()=>{
 assert.ok(js.includes("base-action-history').innerHTML="));
 assert.ok(js.includes("new Date(h.at).toLocaleString('pt-BR')"));
});
test('mais opções permite alterar etapa e respeita bloqueio de não contato',()=>{
 assert.ok(js.includes('id="base-action-more-status"'));
 assert.ok(js.includes("setTriage(selectedLeadId,select.value)"));
 assert.ok(js.includes("hasOptout(x)"));
});
test('cache dos arquivos foi invalidado',()=>{
 assert.ok(Number(html.match(/css\/base-leads\.css\?v=(\d+)/)?.[1])>=4);
 assert.ok(Number(html.match(/js\/base-leads\.js\?v=(\d+)/)?.[1])>=4);
});
test('estilos do painel e opções adicionais estão presentes',()=>{
 assert.ok(css.includes('.base-more-section'));
 assert.ok(css.includes('.base-action-panel[hidden]'));
});
