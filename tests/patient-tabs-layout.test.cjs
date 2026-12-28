const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const cert = fs.readFileSync('assets/js/features/certificates.js','utf8');
const patients = fs.readFileSync('assets/js/features/patients.js','utf8');
const esc = s => String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
test('patient tab navigation preserves actions, permissions and selected tab',()=>{
 const ctx={esc,cur:()=>({id:'p1',nome:'Paciente Teste',tel:'123',arq:true}),view:{tab:'pag',id:'p1'},pvFmtTel:s=>s,saveStatText:()=> 'Salvo',pmTabOk:k=>k!=='orc',tabPag:()=> 'CONTEUDO PAGAMENTO',window:{OralPatientAudit:{allowed:()=>false}}};
 vm.runInNewContext(cert.slice(cert.indexOf('function patient()'),cert.indexOf('function orcText')),ctx);
 const html=ctx.patient();
 assert.match(html,/data-act="tab" data-t="pag" class="on" aria-current="page"/);
 assert.doesNotMatch(html,/data-t="orc"|data-t="auditoria"/);
 for(const action of ['back','printficha','savebtn'])assert.ok(html.includes('data-act="'+action+'"'));
 assert.match(html,/>PT<\/span>/);assert.match(html,/<h1>Paciente Teste/);assert.match(html,/CONTEUDO PAGAMENTO/);
});
test('anamnese preserves field bindings, health history and guardian expansion',()=>{
 const ctx={esc,CHECKS:['Diabetes','Hipertensão'],sigHtml:()=> 'ASSINATURA'};
 vm.runInNewContext(patients.slice(patients.indexOf('function nexoLegalHtml'),patients.indexOf('function sigHtml')),ctx);
 const html=ctx.tabAnam({nasc:'2020-01-01',anam:{c:{Diabetes:true},tipoAtendimento:'Particular',legalNome:'Responsável Teste'}});
 assert.match(html,/nexo-anam-guardian" open/);
 assert.match(html,/data-a="legalNome"[^>]*value="Responsável Teste"/);
 assert.match(html,/data-c="Diabetes" checked/);
 for(const k of ['tipoAtendimento','nomePlano','med','queixa','ultima'])assert.ok(html.includes('data-a="'+k+'"'));
 assert.match(html,/ASSINATURA/);
});
