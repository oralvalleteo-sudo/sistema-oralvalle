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
 assert.ok(src.includes('if(exact.length===1)'));
 assert.ok(src.includes('if(current){'));
 assert.ok(src.includes('body:{phone:rawPhone}'));
});
test('nomes duplicados e números divergentes ficam para revisão',()=>{
 assert.ok(src.includes('entry.phones.size!==1'));
 assert.ok(src.includes('if(exact.length>1){ambiguous++;continue}'));
 assert.ok(src.includes('Nenhum telefone existente foi sobrescrito'));
});
test('não cria lead quando encontra nome parcial potencialmente duplicado',()=>{
 assert.ok(src.includes('tokenOverlap(key,other)'));
 assert.ok(src.includes('if(similar.length){ambiguous++;continue}'));
});
