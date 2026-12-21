const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const js=fs.readFileSync(path.join(root,'crm/js/base-leads.js'),'utf8');
const model=fs.readFileSync(path.join(root,'crm/js/base-leads-model.js'),'utf8');
const html=fs.readFileSync(path.join(root,'crm/index.html'),'utf8');
const css=fs.readFileSync(path.join(root,'crm/css/base-leads.css'),'utf8');
test('modelo inclui a etapa Em stand-by para separar leads que aguardam retorno',()=>{
 assert.ok(model.includes("{value:'standby',label:'Em stand-by'}"));
 assert.ok(html.includes('data-base-status="standby"'));
});
test('edição programa o próximo contato na coluna compartilhada next_contact_at',()=>{
 assert.ok(html.includes('id="base-action-next-contact"'));
 assert.ok(js.includes("$('base-action-next-contact').value=String(x.next_contact_at||m.nextContactAt||todayLocal()).slice(0,10)"));
 assert.ok(js.includes("nextContactAt=$('base-action-next-contact').value"));
 assert.ok(js.includes("body.next_contact_at=change.nextContactAt||null"));
 assert.ok(js.includes('next_contact_at,notes,estimated_value'));
});
test('histórico registra data, etapa, resposta, interesse e próximo contato',()=>{
 assert.ok(js.includes('const snapshot={at,event,user:'));
 assert.ok(js.includes('statusLabel:model.statusLabels[status]||status'));
 assert.ok(js.includes('nextContactAt=data.nextContactAt??old.nextContactAt??x.next_contact_at??'));
 assert.ok(js.includes('function historyMarkup(m,notes='));
 assert.ok(js.includes('formatDateTime(h.at)'));
});
test('mudança de etapa grava a transição anterior e a nova no mesmo registro',()=>{
 const fn=js.slice(js.indexOf('async function setTriage('),js.indexOf("document.addEventListener('click'"));
 assert.ok(fn.includes('fromStatus:previous,toStatus:status'));
 assert.ok(fn.includes('triage_status:status,notes:historyNotes'));
 assert.ok(fn.includes("headers:{Prefer:'return=representation'}"));
});
test('histórico recupera registros de contato já escritos pelo CRM principal',()=>{
 assert.ok(js.includes('const match=line.match('));
 assert.ok(js.includes("match[7].startsWith('Base de Leads:')"));
 assert.ok(js.includes("historyMarkup({...m,nextContactAt:x.next_contact_at||m.nextContactAt},x.notes)"));
});
test('linha da tabela sinaliza retorno vencido ou programado',()=>{
 assert.ok(js.includes('base-return-due'));
 assert.ok(js.includes('base-return-upcoming'));
 assert.ok(css.includes('.base-return-due'));
});
test('histórico mantém a sequência cronológica',()=>{
 const fn=js.slice(js.indexOf('function historyMarkup(m,notes='),js.indexOf('function selectedYearRows'));
 assert.ok(fn.includes('events.map((h,i)'));
 assert.ok(fn.includes('events.sort('));
 assert.ok(!fn.includes('reverse()'));
});
