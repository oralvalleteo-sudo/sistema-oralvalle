const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../crm/js/base-leads.js'), 'utf8');

test('ações da linha são botões que não submetem formulários', () => {
  assert.match(source, /<button type="button" data-action=/);
  assert.match(source, /<button type="button" data-interest=/);
  assert.match(source, /<button type="button" data-note=/);
});

test('listener delegado cancela o submit implícito', () => {
  assert.match(source, /box\.addEventListener\('click',async e=>\{const b=e\.target\.closest\('button'\);if\(!b\)return;e\.preventDefault\(\);try\{/);
});

test('ações confirmam que o banco atualizou ao menos um registro', () => {
  assert.match(source, /Prefer:'return=representation'/);
  assert.match(source, /Nenhum lead foi atualizado/);
});
