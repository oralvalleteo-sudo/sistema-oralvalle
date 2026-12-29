const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const p=fs.readFileSync('assets/js/features/patients.js','utf8'),a=fs.readFileSync('assets/js/features/appointments.js','utf8'),css=fs.readFileSync('assets/css/interface-consistency.css','utf8');
test('agendamento centralizado e ações de evolução agrupadas sem alterar os comandos',()=>{
 assert.match(a,/<div class="ag-new-actions"><button type="button" data-act="addag">Agendar consulta<\/button><\/div>/);
 assert.match(css,/ag-new-actions\{display:flex!important;justify-content:center!important/);
 assert.match(css,/nexo-evol-sign-actions\{display:grid!important;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(p,/id="nexo-evol-sign-actions" class="nexo-evol-sign-actions"[^>]*><button[^>]*data-act="evsigclr"/);
 assert.match(p,/id="evsigst" role="status"/);
 for(const action of ['printevol','evsignprint','evolicp'])assert.match(p,new RegExp('data-act="'+action+'"'));
});
test('controles dinâmicos da assinatura ficam junto ao botão limpar e não são duplicados',()=>{
 const clear={textContent:'Limpar assinatura'},group={parentNode:{},children:[clear],querySelectorAll(){return this.children.filter(x=>x!==clear)},prepend(b){this.children.unshift(b)},append(b){this.children.push(b)}};
 const c={width:600,height:180,style:{},getContext(){return {fillRect(){}}},setAttribute(){},getBoundingClientRect(){return {width:300,height:180,left:0,top:0}}};
 const db={};const ctx={window:{},cur:()=>db,$:key=>key==='evsig'?c:key==='nexo-evol-sign-actions'?group:null,document:{createElement(){const b={disabled:false,remove(){group.children=group.children.filter(x=>x!==b)}};return b;}},toast(){}};
 vm.runInNewContext(p.slice(p.indexOf('function initEvolSig()'),p.indexOf('function ologHtml(')),ctx);
 ctx.initEvolSig();ctx.initEvolSig();
 assert.deepEqual(group.children.map(x=>x.textContent),['Refazer assinatura','Limpar assinatura','Confirmar e salvar assinatura']);
 assert.equal(group.children[2].disabled,true);
});
