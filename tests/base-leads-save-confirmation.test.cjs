const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
test('salvar exige representação confirmada do Supabase',()=>{
 const fn=js.slice(js.indexOf('async function patch('),js.indexOf('async function setTriage('));
 assert.ok(fn.includes("headers:{Prefer:'return=representation'}"));
 assert.ok(fn.includes("if(!Array.isArray(result)||result.length!==1)"));
 assert.ok(fn.includes("String(result[0].notes||'')!==body.notes"));
});
test('não atualiza a interface local antes da confirmação do banco',()=>{
 const fn=js.slice(js.indexOf('async function patch('),js.indexOf('async function setTriage('));
 assert.ok(fn.indexOf('await api(')<fn.indexOf('Object.assign(x,result[0])'));
 assert.ok(fn.includes('Alterações confirmadas e salvas no banco'));
});
test('a etapa de triagem também exige confirmação do banco',()=>{
 const fn=js.slice(js.indexOf('async function setTriage('),js.indexOf("document.addEventListener('click'"));
 assert.ok(fn.includes("headers:{Prefer:'return=representation'}"));
 assert.ok(fn.includes("result.length!==1"));
});
test('botão informa que está salvando e restaura em caso de erro',()=>{
 assert.ok(js.includes("saveButton.textContent='Salvando…'"));
 assert.ok(js.includes("saveButton.disabled=false;saveButton.textContent=originalLabel"));
});
test('o JS recebe versão nova para evitar cache antigo',()=>{
 assert.ok(Number(html.match(/js\/base-leads\.js\?v=(\d+)/)?.[1])>=8);
});
