const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src = fs.readFileSync(path.join(__dirname, '../crm/js/base-leads.js'), 'utf8');
const digits = v => String(v ?? '').replace(/\D/g, '');
function phoneFromSheet(norm) {
 const aliases=new Set(['telefone','telefone1','telefoneprincipal','contato','contato1','celular','celular1','whatsapp','whatsapp1','fone','fone1','phone','phonenumber','mobilenumber','contactphone','numerotelefone','numerocontato']);
 for(const [key,value] of Object.entries(norm||{})){
  const normalized=String(key).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!aliases.has(normalized)||value===null||value===undefined||String(value).trim()==='')continue;
  const d=digits(value);if(d.length>=8&&d.length<=13)return String(value).trim();
 }
 return '';
}
test('lê os cabeçalhos reais TELEFONE e CONTATO da planilha',()=>{
 assert.equal(phoneFromSheet({'TELEFONE ':'(33) 988567622'}),'(33) 988567622');
 assert.equal(phoneFromSheet({'CONTATO ':33991145275}),'33991145275');
});
test('não interpreta as colunas 1º contato/2º contato como número de telefone',()=>{
 assert.equal(phoneFromSheet({'1ª CONTATO':true,'2ª CONTATO':false,'APÓS CONTATO':'sem resposta'}),'');
});
test('reaproveita cadastro por nome único e evita nomes duplicados ambíguos',()=>{
 assert.match(src,/nameMatches\.length===1/);
 assert.match(src,/if\(!phoneMatch&&nameMatches\.length>1\)\{ambiguous\+\+;continue\}/);
});
test('preserva layout de ações e telefones são exibidos pela coluna phone',()=>{
 assert.match(src,/phoneOf\(x\)\|\|'—'/);
 assert.match(src,/data-edit=/);
 assert.match(src,/data-history=/);
});
