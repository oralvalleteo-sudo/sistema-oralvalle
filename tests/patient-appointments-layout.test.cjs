const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('agendamentos: quatro indicadores, especialidades e ações de histórico preservadas',()=>{
 const source=fs.readFileSync('assets/js/features/patients.js','utf8');
 const code=source.slice(source.indexOf('function tabAgd('),source.indexOf('function nexoPendingProcedures('));
 const db={ag:[{id:'a',pid:'p',data:'2026-12-20',hora:'09:00',st:'Compareceu'},{id:'b',pid:'p',data:'2026-12-21',hora:'10:00',st:'Faltou'},{id:'c',pid:'p',data:'2026-12-22',hora:'10:00',st:'Cancelado'},{id:'d',pid:'p',data:'2026-12-29',hora:'10:00',st:'Confirmado'},{id:'other',pid:'q',data:'2026-12-29',hora:'10:00',st:'Confirmado'}]};
 const render=new Function('db','tdy','mins','hm','esc','fd','dName',code+';return tabAgd')(db,()=> '2026-12-28',()=>600,()=> '10:30',String,String,()=> 'Dentista');
 const html=render({id:'p',orthoMensal:true,implAtivo:false,protAtivo:true,hofAtivo:true,evol:[]});
 for(const type of ['done','missed','cancelled','upcoming'])assert.match(html,new RegExp('nexo-agd-metric '+type+'"><strong>1</strong>'));
 assert.match(html,/data-ortho="1" checked/);assert.match(html,/data-impl="1" ><span>/);
 assert.match(html,/data-prot="1" checked/);assert.match(html,/data-hof="1" checked/);
 assert.match(html,/data-act="agreativ" data-id="b"/);assert.match(html,/data-act="agbaixa" data-id="d"/);assert.doesNotMatch(html,/data-id="other"/);
 const css=fs.readFileSync('assets/css/patient-directory.css','utf8');assert.match(css,/nexo-agd-metrics,.*nexo-agd-options\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
