const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{PDFDocument}=require('pdf-lib');
const root=path.resolve(__dirname,'../..');
const fixture=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/assets/vendor/jspdf.umd.min.js"></script><script>
const db={p:[{id:'p1',nome:'Paciente de teste'}],dt:[{id:'d1',nome:'Profissional de teste',cro:'CRO teste'}]};window.archived=[];window.notices=[];window.failSave=false;window.alert=s=>window.notices.push(s);let id=0;const uid=()=> 'doc-test-'+(++id);const ensureJsPDF=async()=>!!window.jspdf;window.OralCloud={enabled:true,clinicId:'11111111-1111-1111-1111-111111111111',session:{access_token:'synthetic',user:{id:'user-test'}},config:{url:'https://example.invalid'},request:async()=>[]};window.OralCloudSync={fileOperation:async(patient,operation,data)=>{if(window.failSave)throw Error('Falha simulada');window.archived.push({patient,operation,data})}};function render(){document.getElementById('app').innerHTML=nexoSignHtml()}
</script><script defer src="/assets/js/features/presential-signing.js"></script><script defer src="/assets/js/features/signatures.js"></script></head><body><main id="app"></main><script>document.addEventListener('DOMContentLoaded',render)</script></body></html>`;
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});try{const page=await browser.newPage({viewport:{width:1024,height:768},acceptDownloads:true}),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('**/*',r=>{const u=new URL(r.request().url());if(u.pathname==='/test.html')return r.fulfill({contentType:'text/html',body:fixture});const file=root+u.pathname;return r.fulfill({status:fs.existsSync(file)?200:404,contentType:file.endsWith('.js')?'text/javascript':'text/plain',body:fs.existsSync(file)?fs.readFileSync(file):''})});await page.goto('https://presencial.invalid/test.html');await page.getByText('Assinatura manuscrita',{exact:true}).click();await page.locator('#ns-patient').selectOption('p1');await page.locator('#ns-dentist').selectOption('d1');await page.locator('#ns-title').fill('Termo de teste');await page.locator('#ns-body').fill('Conteúdo revisto pelo paciente.\n'+('Texto de exemplo. '.repeat(1400)));
// Um simples toque não é aceito como assinatura.
const draw=async role=>{const canvas=page.locator('#ns-'+role);await canvas.scrollIntoViewIfNeeded();const b=await canvas.boundingBox();await page.mouse.move(b.x+20,b.y+35);await page.mouse.down();await page.mouse.move(b.x+110,b.y+70,{steps:5});await page.mouse.move(b.x+180,b.y+25,{steps:5});await page.mouse.up();};
await draw('dentista');await draw('paciente');await page.locator('#ns-consent').check();await page.locator('#ns-body').fill('Conteúdo corrigido depois das assinaturas.');assert.equal(await page.locator('#ns-consent').isChecked(),false);await page.locator('#ns-consent').check();await page.locator('#ns-print').click();await page.waitForFunction(()=>window.notices.some(x=>x.includes('Colete as duas assinaturas')));assert.equal(await page.evaluate(()=>window.archived.length),0);
await draw('dentista');await draw('paciente');await page.locator('#ns-consent').check();await page.evaluate(()=>window.failSave=true);await page.locator('#ns-print').click();await page.waitForFunction(()=>window.notices.some(x=>x.includes('Falha simulada')));assert.equal(await page.evaluate(()=>window.archived.length),0);await page.evaluate(()=>window.failSave=false);const downloadPromise=page.waitForEvent('download');await page.locator('#ns-print').click();await page.waitForFunction(()=>window.archived.length===1);const file=await page.evaluate(()=>window.archived[0].data.file);const bytes=Buffer.from(file.data.split(',')[1],'base64');const download=await downloadPromise;assert.deepEqual(fs.readFileSync(await download.path()),bytes);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'),file.sha256);assert.equal(file.assinaturaRegistro.body,'Conteúdo corrigido depois das assinaturas.');assert.equal((await PDFDocument.load(bytes)).getPageCount(),2);await page.locator('#ns-print').click();assert.equal(await page.evaluate(()=>window.archived.length),1);assert.deepEqual(errors,[]);console.log('Assinatura presencial: revisão invalida assinaturas, erro de gravação não anuncia sucesso, PDF válido e hash conferido, sem arquivamento duplicado.');
assert.equal(await page.locator('#ns-a1-password').count(),0);
await page.addScriptTag({content:`window.ME={admin:true};window.tabArquivos=(patient,render)=>render()+'<div id="nexo-signature-upload-slot"></div>';`});
await page.addScriptTag({path:path.join(root,'assets/js/features/signature-pdf-upload.js')});
await page.evaluate(()=>{
 OralCloud.config.certificateApiUrl='https://certificate.invalid';
 window.rows=Array.from({length:205},(_,i)=>({id:'r'+i,patient_id:'p1',title:'Termo '+i,document_type:'Termo de consentimento',body:'Conteúdo para revisar',status:i===204?'PENDING':'SIGNED',created_at:new Date().toISOString()}));
 OralCloud.request=async(path,options={})=>{
  const params=new URL(path,location.href).searchParams;
  if(params.has('id')){
   const record=rows.find(r=>'eq.'+r.id===params.get('id'));
   if(options.method==='PATCH'){
    if(params.get('patient_id')!=='eq.p1'||params.get('status')!=='eq.PENDING')throw Error('Filtro inválido');
    record.status=options.body.status;
   }
   return [{...record}];
  }
  const start=Number(params.get('offset'));return rows.slice(start,start+200);
 };
 render();
});
assert.match(await page.evaluate(()=>tabArquivos({id:'abcdef012345'},()=>'anexos')),/anexos.*nexopdfupload/s);
await page.evaluate(()=>{const pwd=document.getElementById('ns-a1-password');pwd.value='teste';document.getElementById('ns-a1-check').click()});
assert.equal(await page.inputValue('#ns-a1-password'),'');
for(let i=0;i<2;i++){
 await page.evaluate(()=>render());
 await page.waitForFunction(()=>document.querySelector('#ns-reg-status').textContent.includes('205 registro'),null,{timeout:3000});
 assert.equal(await page.locator('#ns-reg-list>div').count(),25);
 assert.match(await page.locator('#ns-reg-list').textContent(),/Assinado/);
}
await page.evaluate(()=>{document.querySelector('#ns-reg-search').closest('details').open=true;window.confirm=()=>true});
await page.locator('#ns-reg-search').fill('Termo 204');
await page.locator('[data-ns-collect="r204"]').click({timeout:3000});
await page.waitForFunction(()=>document.querySelector('#ns-title').value==='Termo 204',null,{timeout:3000});
await page.locator('#ns-dentist').selectOption('d1');
await draw('dentista');await draw('paciente');await page.locator('#ns-consent').check();
await page.locator('#ns-print').click();
await page.waitForFunction(()=>rows[204].status==='SIGNED',null,{timeout:3000});
assert.equal(await page.evaluate(()=>archived.length),2);
assert.deepEqual(errors,[]);
console.log('Histórico, paginação, busca, coleta vinculada, preparo do PDF e limpeza da senha conferidos.');
}finally{await browser.close()}})().catch(error=>{console.error(error);process.exit(1)});
