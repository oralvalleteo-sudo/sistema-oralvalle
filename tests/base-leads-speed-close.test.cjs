const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const css=fs.readFileSync(path.join(root,'crm/css/base-leads.css'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
test('botão X usa flex para centralizar o símbolo horizontal e verticalmente',()=>{
 const i=css.indexOf('.base-action-close{',css.indexOf('Preserva o alinhamento central'));
 const rule=css.slice(i,css.indexOf('}',i));
 assert.ok(rule.includes('display:inline-flex'));
 assert.ok(rule.includes('align-items:center'));
 assert.ok(rule.includes('justify-content:center'));
 assert.ok(rule.includes('line-height:1'));
 assert.ok(rule.includes('padding:0'));
});
test('carregamento da Base de Leads usa apenas os campos necessários',()=>{
 assert.ok(js.includes('select=id,clinic_id,name,phone,source,stage,triage_status,created_at,next_contact_at,notes,estimated_value'));
});
test('evento de leads do CRM principal alimenta a Base sem nova consulta imediata',()=>{
 assert.ok(js.includes('rowsLoadedAt=Date.now();renderYears();render()'));
 assert.ok(js.includes('Date.now()-rowsLoadedAt<20000'));
});
test('edição e triagem atualizam a linha local após o PATCH sem recarregar todos os leads',()=>{
 const patch=js.slice(js.indexOf('async function patch('),js.indexOf('async function setTriage('));
 const triage=js.slice(js.indexOf('async function setTriage('),js.indexOf("document.addEventListener('click'"));
 assert.ok(patch.includes('Object.assign(x,result[0]);rowsLoadedAt=Date.now()'));
 assert.ok(!patch.includes('await load()'));
 assert.ok(triage.includes('Object.assign(x,result[0])'));
 assert.ok(!triage.includes('await load()'));
});
test('arquivos JS e CSS recebem versão nova para evitar cache antigo',()=>{
 assert.ok(Number(html.match(/css\/base-leads\.css\?v=(\d+)/)?.[1])>=6);
 assert.ok(Number(html.match(/js\/base-leads\.js\?v=(\d+)/)?.[1])>=6);
});
