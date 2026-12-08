const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const js = fs.readFileSync(path.join(root, 'crm/js/base-leads.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'crm/index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'crm/css/base-leads.css'), 'utf8');

test('tabela usa ações compactas e painel de edição', () => {
  assert.match(js, /data-edit=/);
  assert.match(js, /data-history=/);
  assert.match(js, /data-more=/);
  assert.match(html, /id="base-action-panel"/);
});

test('painel oferece atendimento, interesse e observação', () => {
  assert.match(html, /data-panel-response="Foi Respondido"/);
  assert.match(html, /data-panel-interest="Quer Seguir"/);
  assert.match(html, /id="base-action-observation"/);
  assert.match(js, /base-action-save/);
});

test('estilo do painel acompanha identidade visual do CRM', () => {
  assert.match(css, /\.base-action-panel/);
  assert.match(css, /#ed7900/);
  assert.match(css, /\.base-choice\.success/);
});
