const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../crm/js/base-leads.js'), 'utf8');

test('ações da linha são botões que não submetem formulários', () => {
  assert.match(source, /<button type="button" [^>]*data-edit=/);
  assert.match(source, /<button type="button" [^>]*data-history=/);
  assert.match(source, /<button type="button" [^>]*data-more=/);
});

test('listener delegado cancela o submit implícito', () => {
  assert.match(source, /document\.addEventListener\('click',async e=>/);
  assert.match(source, /e\.preventDefault\(\);e\.stopPropagation\(\)/);
});

test('ações confirmam que o banco atualizou ao menos um registro', () => {
  assert.match(source, /Prefer:'return=representation'/);
  assert.match(source, /result.length!==1/);
});
