const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const js=fs.readFileSync(path.join(__dirname,'../crm/js/base-leads.js'),'utf8');
test('painel volta ao anchor antes de tbody.innerHTML substituir as linhas',()=>{
 const render=js.slice(js.indexOf('function render(){'),js.indexOf('function renderActionPanel(){'));
 const move=render.indexOf("insertBefore(persistentPanel,actionPanelAnchor.nextSibling)");
 const replace=render.indexOf("$('base-rows').innerHTML=");
 assert.ok(move>=0,'movimentação do painel persistente não encontrada');
 assert.ok(replace>=0,'renderização da tabela não encontrada');
 assert.ok(move<replace,'painel precisa sair do tbody antes de substituir as linhas');
});
test('painel é inserido abaixo do lead selecionado após cada render',()=>{
 const fn=js.slice(js.indexOf('function renderActionPanel(){'),js.indexOf('async function fetchAllLeads()'));
 assert.ok(fn.includes("selectedRow.insertAdjacentElement('afterend',detailRow)"));
 assert.ok(fn.includes('detailCell.appendChild(panel)'));
});
test('fechar mantém o painel vivo e limpa a seleção',()=>{
 assert.ok(js.includes("b.id==='base-action-close'){selectedLeadId=null;render()}"));
 assert.ok(js.includes("const actionPanel=$('base-action-panel')"));
 assert.ok(js.includes("const actionPanelAnchor=actionPanel?document.createComment"));
});
test('os três acionadores continuam delegados para qualquer linha recriada',()=>{
 assert.ok(js.includes("else if(b.dataset.edit){selectedLeadId=b.dataset.edit;panelMode='edit';render()}"));
 assert.ok(js.includes("else if(b.dataset.history){selectedLeadId=b.dataset.history;panelMode='history';render()}"));
 assert.ok(js.includes("else if(b.dataset.more){selectedLeadId=b.dataset.more;panelMode='more';render()}"));
});
