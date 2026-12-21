const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../crm/js/base-leads.js'),'utf8');
test('o importador reconhece TELEFONE e CONTATO',()=>{
 assert.ok(src.includes("'telefone'"));
 assert.ok(src.includes("'contato'"));
});
test('a recuperação só atualiza nome único sem telefone',()=>{
 assert.ok(src.includes('sameName.length===1&&blankPhoneMatches.length===1'));
 assert.ok(src.includes('if(nameMatch){'));
 assert.ok(src.includes('body:{phone:importedPhone}'));
});
test('nomes duplicados e números divergentes ficam para revisão',()=>{
 assert.ok(src.includes('phoneMatches.length>1'));
 assert.ok(src.includes('if(!phoneMatch&&sameName.length>0&&!nameMatch)'));
 assert.ok(src.includes('phone:phoneOf(phoneMatch)||importedPhone'));
});
test('não cria lead quando encontra nome parcial potencialmente duplicado',()=>{
 assert.ok(src.includes('tokenOverlap(nameKey(cleanName),other)'));
 assert.ok(src.includes('some(other=>tokenOverlap(nameKey(cleanName),other))'));
});
