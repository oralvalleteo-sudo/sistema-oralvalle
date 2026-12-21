const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'crm/css/base-leads.css'),'utf8');
test('o painel de ações é inserido logo após a linha do lead selecionado',()=>{
 assert.ok(js.includes("selectedRow.insertAdjacentElement('afterend',detailRow)"));
 assert.ok(js.includes("detailCell.appendChild(panel)"));
 assert.ok(js.includes("tr[data-lead-row="));
});
test('o painel retorna ao ponto original quando nenhum lead está selecionado',()=>{
 assert.ok(js.includes("actionPanelAnchor.parentNode.insertBefore(panel,actionPanelAnchor.nextSibling)"));
});
test('selecionar lead não força rolagem automática para o rodapé',()=>{
 assert.ok(!js.includes("scrollIntoView({behavior:'smooth',block:'nearest'})"));
});
test('o painel inline ocupa todas as colunas da tabela',()=>{
 assert.ok(js.includes("detailCell.colSpan=7"));
 assert.ok(css.includes('.base-inline-detail-row>td'));
});
test('os arquivos atualizados invalidam o cache antigo',()=>{
 assert.ok(Number(html.match(/css\/base-leads\.css\?v=(\d+)/)?.[1])>=5);
 assert.ok(Number(html.match(/js\/base-leads\.js\?v=(\d+)/)?.[1])>=5);
});
