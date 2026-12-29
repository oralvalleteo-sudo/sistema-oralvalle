const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('todos os módulos internos carregam a regra de botões sem sombra',()=>{
 for(const p of ["index.html","crm/index.html","harmonizacao/index.html","admin/index.html","comunicacao/index.html","integracoes/index.html","assets/odontograma_nexodent_visual.html","assets/odontograma_dentes_da_referencia.html","ativar-teste/index.html","solicitar-teste/index.html"]){const html=fs.readFileSync(p,'utf8');assert.match(html,/button-flat\.css\?build=\d+/,p);}
 const css=fs.readFileSync('assets/css/button-flat.css','utf8');
 assert.match(css,/box-shadow:none!important/);assert.match(css,/:focus-visible/);
 assert.doesNotMatch(css,/\.card\s*\{/);
});
