const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../crm/js/base-leads.js'), 'utf8');

function phone(v){return String(v??'').replace(/\D/g,'')}
function phoneFromSheet(norm){
 const aliases=new Set(['telefone','telefone1','telefoneprincipal','contato','contato1','celular','celular1','whatsapp','whatsapp1','fone','fone1','phone','phonenumber','mobilenumber','contactphone','numerotelefone','numerocontato']);
 for(const [key,value] of Object.entries(norm||{})){
  const normalized=String(key).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!aliases.has(normalized)||value===null||value===undefined||String(value).trim()==='')continue;
  const digits=phone(value);if(digits.length>=8&&digits.length<=13)return String(value).trim();
 }
 return '';
}
test('reconhece a coluna TELEFONE da aba TRAGEFO 2025',()=>{
 assert.equal(phoneFromSheet({'telefone ':'(33) 988567622'}),'(33) 988567622');
});
test('reconhece a coluna CONTATO das abas 2026',()=>{
 assert.equal(phoneFromSheet({'contato':33991133064}),'33991133064');
});
test('não confunde as colunas de tentativa de contato com telefone',()=>{
 assert.equal(phoneFromSheet({'1ª contato':true,'2ª contato':false,'após contato':'sem resposta'}),'');
});
test('o fluxo de recuperação por nome altera apenas phone e exige correspondência única',()=>{
 assert.match(source,/blankPhoneMatches\.length===1/);
 assert.match(source,/body:\{phone:importedPhone\}/);
 assert.match(source,/async function fetchAllLeads\(\)/);
 assert.match(source,/limit=\x27\+pageSize\+\x27&offset=\x27\+offset/);
 assert.match(source,/nomes ambíguos não alterados/);
 assert.match(source,/if\(!phoneMatch&&sameName\.length>0&&!nameMatch\)\{\s*ambiguous\+\+;\s*continue;/);
});
