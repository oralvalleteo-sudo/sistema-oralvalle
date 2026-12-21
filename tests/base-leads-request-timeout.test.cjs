const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const client=fs.readFileSync(path.join(root,'assets/js/supabase/client.js'),'utf8');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
test('requisições Supabase têm timeout e cancelamento do fetch',()=>{
 assert.ok(client.includes('const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 20000'));
 assert.ok(client.includes('const controller = new AbortController()'));
 assert.ok(client.includes('signal: controller.signal'));
 assert.ok(client.includes("timeoutError.code = 'REQUEST_TIMEOUT'"));
 assert.ok(client.includes('clearTimeout(timeoutId)'));
});
test('PATCH de edição e triagem têm limite explícito de 20 segundos',()=>{
 assert.ok((js.match(/timeoutMs:20000/g)||[]).length>=2);
});
test('botão Salvar é restaurado tanto em sucesso quanto em erro',()=>{
 assert.ok(js.includes("finally{saveButton.disabled=false;saveButton.textContent=originalLabel}"));
});
test('versão do script é atualizada para evitar cache antigo',()=>{
 assert.ok(Number(html.match(/js\/base-leads\.js\?v=(\d+)/)?.[1])>=9);
});
