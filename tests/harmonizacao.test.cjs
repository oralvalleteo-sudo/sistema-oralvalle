const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function context(perms,admin=false){
 const user={id:'staff',nome:'Profissional',perms,admin};
 const c=vm.createContext({ME:user,AUTH:{users:[user]},LOCKED:false,view:{h:'hof',id:null},A:{},db:{p:[{id:'p1',nome:'Paciente',hofAtivo:true},{id:'p2',nome:'Arquivado',arq:true,hofAtivo:true},{id:'p3',nome:'Não sinalizado',implAtivo:true},{id:'p4',nome:'Desativado',hofAtivo:false}],lem:[]},document:{body:{},addEventListener(){},querySelector(){return null}},MutationObserver:class{observe(){}},requestAnimationFrame(){},window:{OralCloud:{clinicId:'c1',session:{user:{id:'staff'}},request:async(path,opts)=>({path,body:opts.body})}},esc:String,mtAlertas:()=>[]});
 for(const f of ['assets/js/permissions.js','assets/js/features/dashboard.js','assets/js/features/harmonizacao.js'])vm.runInContext(read(f),c);
 return c;
}
test('menu Harmonização respeita Pacientes, Dados cadastrais e Evolução',()=>{
 for(const [perms,admin,expected] of [[{},true,2],[{pac:'none'},false,0],[{pac:'edit','pac.dados':'view'},false,1],[{pac:'edit','pac.odo':'none'},false,0],[{pac:'edit','pac.dados':'edit','pac.odo':'edit'},false,2]]){
  const c=context(perms,admin);assert.equal(vm.runInContext("pmLvl('hof')",c),expected);assert.equal(/data-t="hof"/.test(vm.runInContext("ovSidebar('hof')",c)),expected>0);
 }
});
test('bridge filtra pacientes e impede gravação sem autorização ou mudança de clínica',async()=>{
 const c=context({pac:'view'}),api=c.window.NexoHof,ctx=api.context();
 assert.equal(ctx.patients.length,1);assert.equal(ctx.patients[0].id,'p1');
 await assert.rejects(api.call(ctx,'save',{p_patient:'p1'}),/visualização/);
 await assert.rejects(api.call(ctx,'list',{p_patient:'p2'}),/inválida/);
 await assert.rejects(api.call(ctx,'list',{p_patient:'p3'}),/inválida/);
 await assert.rejects(api.call(ctx,'list',{p_patient:'p4'}),/inválida/);
 const r=await api.call(ctx,'list',{p_patient:'p1',p_clinic:'outra'});assert.equal(r.body.p_clinic,'c1');
 c.window.OralCloud.clinicId='c2';await assert.rejects(api.call(ctx,'list',{p_patient:'p1'}),/mudou/);
});
test('interface real não contém paciente fictício e publicação inclui o módulo',()=>{
 const html=read('harmonizacao/index.html');new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
 assert.doesNotMatch(html,/Mariana Silva|2026-12-27|dados fictícios/);
 assert.match(html,/data-pick-patient/);assert.match(html,/data-pick-session/);assert.match(html,/max-width: 560px/);
 assert.match(read('scripts/package_pages.py'),/'harmonizacao'/);assert.match(read('index.html'),/features\/harmonizacao\.js\?build=524/);
});
test('RPC mantém isolamento, revisão otimista e bloqueia sessão finalizada',{skip:process.env.HOF_SKIP_DB==='1'},async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');const db=new PGlite();
 try{
 await db.exec("create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as 'select nullif(current_setting(''request.jwt.claim.sub'',true),'''')::uuid';");
 await db.exec(read('supabase/migrations/202610140001_relational_clinics.sql'));
 await db.exec(read('supabase/migrations/202612270001_harmonizacao.sql'));
 const c1='11111111-1111-1111-1111-111111111111',c2='22222222-2222-2222-2222-222222222222',admin='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',staff='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',other='cccccccc-cccc-cccc-cccc-cccccccccccc',sid='dddddddd-dddd-dddd-dddd-dddddddddddd';
 await db.query("insert into clinics(id,nome) values($1,'A'),($2,'B')",[c1,c2]);await db.query('insert into auth.users(id) values($1),($2),($3)',[admin,staff,other]);
 await db.query("insert into clinic_members(clinic_id,user_id,admin,perms) values($1,$2,true,'{}'),($1,$3,false,'{\"pac\":\"view\"}'),($4,$5,true,'{}')",[c1,admin,staff,c2,other]);
 await db.query("insert into patients(clinic_id,id,slot,position,kind,dados) values($1,'row-a','p',0,'object','{\"id\":\"p1\"}'),($2,'row-b','p',0,'object','{\"id\":\"p1\"}')",[c1,c2]);
 const actor=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated')};
 const save=(clinic,rev,final)=>db.query('select nexodent_hof_save($1,$2,$3,$4,$5,$6) as result',[clinic,'p1',sid,rev,{date:'2026-12-27',procedure:'Registro do teste',records:[{id:1}],fields:{}},final]);
 const list=clinic=>db.query("select nexodent_hof_list($1,'p1') as result",[clinic]);
 await actor(admin);assert.equal((await save(c1,0,false)).rows[0].result.revision,1);
 await assert.rejects(save(c1,0,false));await assert.rejects(list(c2));
 await actor(staff);assert.equal((await list(c1)).rows[0].result.length,1);await assert.rejects(save(c1,1,false));
 await actor(other);assert.equal((await list(c2)).rows[0].result.length,0);await assert.rejects(list(c1));
 await actor(admin);assert.equal((await save(c1,1,true)).rows[0].result.status,'final');await assert.rejects(save(c1,2,false));await assert.rejects(db.query('select * from nexodent_hof_sessions'));
 }finally{await db.close();}
});

test('marcação na ficha e pesquisa incremental por nome sem acentos',()=>{
 const c=context({},true);
 vm.runInContext('db.p[2].hofAtivo=true',c);
 assert.equal(c.window.NexoHof.context().patients.length,2);
 vm.runInContext('db.p[2].hofAtivo=false',c);
 assert.equal(c.window.NexoHof.context().patients.length,1);
 const html=read('harmonizacao/index.html');const code=html.slice(html.indexOf('function normalizePatientName'),html.indexOf('function fillPatients'));
 const search=new Function(code+';return matchingPatients')();
 const patients=[{name:'João Silva'},{name:'Maria Sousa'},{name:'Joana Costa'}];
 assert.deepEqual(search(patients,'joa').map(p=>p.name),['João Silva','Joana Costa']);
 assert.deepEqual(search(patients,'silva joao').map(p=>p.name),['João Silva']);
 assert.deepEqual(search(patients,'inexistente'),[]);
 assert.match(html,/data-patient-results/);
 assert.match(read('assets/js/features/patients.js'),/data-hof="1"/);
 assert.match(read('assets/js/features/events.js'),/p\.hofAtivo=t\.checked/);
});

test('falha de RPC mantém paciente para nova tentativa; lista vazia abre ficha completa após autorização',async()=>{
 const html=read('harmonizacao/index.html'),code=html.slice(html.indexOf('async function choosePatient'),html.indexOf('async function loadSession'));
 const scenario=new Function(code+`
 let busy=false,patient=null,listReady=false,sessionId=null,revision=0,baseline='',locked=true,sessionList=[],opened=0,attempt=0;
 const ctx={level:2,patients:[{id:'p1',name:'Paciente'}]},picker={value:''},sessionPicker={value:''},msg={textContent:''};
 const workspace={hidden:true,scrollIntoView(){}},newButton={disabled:true};
 const q=s=>s==='[data-workspace]'?workspace:s==='[data-report-content]'?{replaceChildren(){}}:newButton;
 const allowLeave=()=>true,renderSessions=()=>{},fillPatients=()=>{},applyLocks=()=>{};
 const applySnapshot=()=>{opened++;workspace.hidden=false;};
 const fetchList=async()=>{if(++attempt===1)throw Error('Could not find the function in the schema cache');};
 return {choosePatient,state:()=>({patient:patient?.id,listReady,opened,hidden:workspace.hidden,message:msg.textContent})};
 `)();
 await scenario.choosePatient('p1');
 assert.deepEqual(scenario.state(),{patient:'p1',listReady:false,opened:0,hidden:true,message:'Harmonização ainda não ativada no banco da clínica. Após a ativação, toque em Atualizar sessões.'});
 await scenario.choosePatient('p1');
 assert.equal(scenario.state().listReady,true);assert.equal(scenario.state().opened,1);assert.equal(scenario.state().hidden,false);
});

test('assinaturas recolhidas por padrão e expandidas quando faltam campos',()=>{
 const html=read('harmonizacao/index.html');
 assert.match(html,/<details class="sign-collapse" data-sign-collapse><summary>Assinaturas/);
 assert.match(html,/data-sign-confirm[^>]*>[^<]*<\/label><\/div><\/details>/);
 const open=html.slice(html.indexOf('function openDoc'),html.indexOf("qa('[data-clear-sign]')"));
 assert.match(open,/\[data-sign-collapse\]'\)\.open=false/);
 assert.match(html,/\[data-sign-collapse\]'\)\.open=true;m\.textContent=/);
});

test('profissionais da harmonização vêm dos dentistas ativos da clínica',()=>{
 const c=context({},true);
 vm.runInContext("db.dt=[{id:'d2',nome:'Zélia',cro:'CRO 20'},{id:'d1',nome:'Ana',cro:'CRO 10'},{id:'d3',nome:'Arquivado',ativo:false},{id:'d4',nome:''}]",c);
 assert.deepEqual(JSON.parse(JSON.stringify(c.window.NexoHof.context().dentists)),[{id:'d1',name:'Ana',cro:'CRO 10'},{id:'d2',name:'Zélia',cro:'CRO 20'}]);
 const html=read('harmonizacao/index.html'),code=html.slice(html.indexOf('function professionalLabel'),html.indexOf('const editableFields'));
 const helper=new Function(code+`
 const ctx={professional:'Ana',dentists:[{id:'d1',name:'Ana',cro:'CRO 10'},{id:'d2',name:'Zélia',cro:'CRO 20'}]};
 function Option(text,value){this.text=text;this.value=value;this.dataset={};}
 const select={options:[],value:'',replaceChildren(o){this.options=[o];this.value=o.value;},add(o){this.options.push(o);},get selectedOptions(){return this.options.filter(o=>o.value===this.value);}};
 const q=()=>select,normalizePatientName=s=>String(s||'').toLowerCase();
 return {fillProfessionals,selectedProfessional,select};
 `)();
 helper.fillProfessionals();assert.deepEqual(helper.selectedProfessional(),{name:'Ana · CRO 10',id:'d1'});
 helper.select.value='dentist:d2';assert.deepEqual(helper.selectedProfessional(),{name:'Zélia · CRO 20',id:'d2'});
 helper.fillProfessionals({professional:'Nome antigo',professionalId:'d3'});assert.deepEqual(helper.selectedProfessional(),{name:'Nome antigo',id:'d3'});
 assert.match(html,/<select data-professional>/);
 assert.match(html,/professionalId:professional\.id/);
});

test('busca de pacientes começa recolhida, só mostra correspondências ao digitar e recolhe ao limpar',()=>{
 const html=read('harmonizacao/index.html');
 const code=html.slice(html.indexOf('function normalizePatientName'),html.indexOf('function renderSessions'));
 const scenario=new Function(code+`
 const ctx={patients:[{id:'1',name:'Ana Silva'},{id:'2',name:'Maria Lopes'}]};
 let patient=null,busy=false,listReady=false;
 function Option(text,value){this.text=text;this.value=value;}
 const picker={replaceChildren(){},add(){},value:''};
 const element=()=>({hidden:false,children:[],value:'',textContent:'',replaceChildren(){this.children=[]},append(child){this.children.push(child)}});
 const elements={'[data-patient-results]':element(),'[data-search-pat]':element(),'[data-patient-selected]':element(),'[data-session-controls]':element()};
 const q=s=>elements[s];const make=(tag,text)=>({text,setAttribute(){}});
 const choosePatient=id=>{patient=ctx.patients.find(p=>p.id===id);q('[data-search-pat]').value='';fillPatients();};
 return {fillPatients,elements,matchingPatients};
 `)();
 const e=scenario.elements,r=e['[data-patient-results]'],input=e['[data-search-pat]'];
 scenario.fillPatients();assert.equal(r.hidden,true);assert.equal(r.children.length,0);
 assert.equal(e['[data-session-controls]'].hidden,true);
 input.value='sil';scenario.fillPatients();assert.equal(r.hidden,false);assert.deepEqual(r.children.map(x=>x.text),['Ana Silva']);
 r.children[0].onclick();assert.equal(r.hidden,true);assert.equal(input.value,'');assert.equal(e['[data-session-controls]'].hidden,false);
 assert.equal(e['[data-patient-selected]'].textContent,'Paciente selecionado: Ana Silva');
 input.value=' ';scenario.fillPatients();assert.equal(r.hidden,true);
 input.value='maria';scenario.fillPatients();assert.deepEqual(r.children.map(x=>x.text),['Maria Lopes']);
 assert.match(html,/data-patient-results[^>]*hidden/);
 assert.match(html,/data-session-controls hidden/);
});
