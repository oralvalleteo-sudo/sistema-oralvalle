const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const js=fs.readFileSync(path.join(__dirname,'../crm/js/base-leads.js'),'utf8');
test('painel persistente volta ao anchor antes de recriar as linhas da tabela',()=>{
 const render=js.slice(js.indexOf('function render(){'),js.indexOf('function renderActionPanel(){'));
 assert.ok(render.indexOf("insertBefore(persistentPanel,actionPanelAnchor.nextSibling)")>=0);
 assert.ok(render.indexOf("insertBefore(persistentPanel,actionPanelAnchor.nextSibling)")<render.indexOf("$('base-rows').innerHTML="));
});
test('painel é recolocado abaixo da linha selecionada após cada renderização',()=>{
 assert.ok(js.includes("selectedRow.insertAdjacentElement('afterend',detailRow)"));
 assert.ok(js.includes("detailCell.appendChild(panel)"));
});
test('o botão fechar limpa a seleção sem destruir o painel persistente',()=>{
 assert.ok(js.includes("b.id==='base-action-close'){selectedLeadId=null;render()}"));
 assert.ok(js.includes("const persistentPanel=$('base-action-panel')"));
});
test('os três botões continuam reconhecidos por atributo, mesmo em novos leads',()=>{
 assert.ok(js.includes("b.dataset.edit||b.dataset.history||b.dataset.more"));
 assert.ok(js.includes("if(!isAction)return"));
});
