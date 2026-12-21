const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
test('data do próximo contato vem preenchida com a data local de hoje se não houver data salva',()=>{
 assert.ok(js.includes("x.next_contact_at||m.nextContactAt||todayLocal()"));
 assert.ok(js.includes("const nextContactAt=$('base-action-next-contact').value||todayLocal()"));
 assert.ok(js.includes('function todayLocal()'));
});
test('salvar o painel envia a etapa selecionada junto com os demais dados',()=>{
 assert.ok(js.includes("const triageStatus=$('base-action-status').value"));
 assert.ok(js.includes("nextContactAt,triageStatus"));
});
test('PATCH grava triage_status e valida o valor devolvido pelo banco',()=>{
 const fn=js.slice(js.indexOf('async function patch('),js.indexOf('async function setTriage('));
 assert.ok(fn.includes('if(triageStatus)body.triage_status=triageStatus'));
 assert.ok(fn.includes("result[0].triage_status!==triageStatus"));
 assert.ok(fn.includes("headers:{Prefer:'return=representation'}"));
});
test('histórico registra a etapa de origem e a etapa de destino',()=>{
 const fn=js.slice(js.indexOf('async function patch('),js.indexOf('async function setTriage('));
 assert.ok(fn.includes('fromStatus:previousStatus,toStatus:nextStatus'));
 assert.ok(fn.includes('status:nextStatus,statusLabel:model.statusLabels[nextStatus]'));
});
test('depois da confirmação, a aba ativa muda para a etapa nova',()=>{
 const fn=js.slice(js.indexOf('async function patch('),js.indexOf('async function setTriage('));
 assert.ok(fn.includes('if(triageStatus)activeStatus=triageStatus'));
 assert.ok(fn.includes("$('base-search').value=''"));
 assert.ok(fn.includes("Paciente movido para a aba"));
});
test('a alteração manual pelo menu Mais também abre a aba de destino',()=>{
 const fn=js.slice(js.indexOf('async function setTriage('),js.indexOf("document.addEventListener('click'"));
 assert.ok(fn.includes('activeStatus=status'));
});
test('a etapa do editor só é gravada ao salvar, e não antes',()=>{
 const fn=js.slice(js.indexOf("box.addEventListener('change'"),js.indexOf("$('base-search').addEventListener"));
 assert.ok(fn.includes("select.id==='base-action-status'"));
 assert.ok(fn.includes('if(!select||select.id===\'base-action-status\')return'));
 assert.ok(fn.includes('setTriage(selectedLeadId,select.value)'));
});
test('versões dos assets são atualizadas para evitar cache antigo',()=>{
 assert.ok(Number(html.match(/js\/base-leads\.js\?v=(\d+)/)?.[1])>=11);
 assert.ok(Number(html.match(/js\/base-leads-model\.js\?v=(\d+)/)?.[1])>=11);
 assert.ok(Number(html.match(/css\/base-leads\.css\?v=(\d+)/)?.[1])>=11);
});
