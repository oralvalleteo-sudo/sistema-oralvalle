const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'crm/css/base-leads.css'),'utf8');
test('a interface oferece prévia antes de desfazer a importação',()=>{
 assert.ok(html.includes('id="base-undo-import"'));
 assert.ok(html.includes('id="base-undo-panel"'));
 assert.ok(html.includes('id="base-undo-confirm"'));
});
test('a seleção é restrita ao arquivo original e à clínica ativa',()=>{
 assert.ok(js.includes("const undoImportFileName='LEADS ORAL VALLE TEO.xlsx'"));
 assert.ok(js.includes("const undoImportMarker='Importado da planilha: '+undoImportFileName"));
 assert.ok(js.includes('&clinic_id=eq.'));
});
test('a exclusão exige confirmação e remove somente IDs pré-identificados',()=>{
 assert.ok(js.includes('window.confirm('));
 assert.ok(js.includes('id=in.('));
 assert.ok(js.includes('method:\'DELETE\''));
});
test('a tela explica que registros preexistentes atualizados não serão apagados',()=>{
 assert.ok(html.includes('Cadastros que já existiam antes e apenas foram atualizados'));
});
test('a ação tem estilo de alerta coerente com o CRM',()=>{
 assert.ok(css.includes('.base-undo-panel'));
 assert.ok(css.includes('.base-undo-trigger'));
});

test('a exclusão exige retorno explícito do Supabase e confere a remoção',()=>{
 assert.ok(js.includes("headers:{Prefer:'return=representation'}"));
 assert.ok(js.includes("if(!Array.isArray(result))"));
 assert.ok(js.includes("result.length!==batch.length"));
 assert.ok(js.includes("const remaining=rows.filter(x=>targetIds.has(String(x.id)))"));
 assert.ok(js.includes("Importação desfeita e verificada"));
});
