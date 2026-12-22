const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
 try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',route=>route.abort());
  async function screen(path){
   await page.setContent(fs.readFileSync(path+'/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''));
  }
  await screen('ativar-teste');
  await page.evaluate(()=>{
   window.NexoLegalConfig={accountTerms:{published:true,id:'test',version:'1',sha256:'test'}};
   window.OralCloud={restoreSession:async()=>null,signup:async(...args)=>window.acceptance=args[3],
    login:async()=>{},request:async()=>window.result};
  });
  await page.addScriptTag({path:'legal/acceptance.js'});
  await page.addScriptTag({path:'ativar-teste/activate.js'});
  await page.fill('#nome','Teste');
  await page.fill('#email','test@example.invalid');
  for(const accepted of [false,true]){
   await page.fill('#senha','fake-password');
   if(accepted)await page.check('#accepted');
   await page.click('#register');
   assert.equal(await page.evaluate(()=>!!window.acceptance),accepted);
   assert.equal(await page.inputValue('#senha'),'');
  }
  for(const [ok,already,text] of [[false,false,/confirmar/],[true,false,/15 dias/],[true,true,/original/]]){
   await page.evaluate(([ok,already_activated])=>window.result={ok,already_activated,clinic_id:'a'},[ok,already]);
   await page.click('#enter');
   assert.match(await page.textContent('#message'),text);
   assert.equal(await page.isVisible('#continue'),ok);
  }
  await screen('admin');
  await page.evaluate(()=>{
   window.calls=0;
   window.OralCloud={restoreSession:async()=>({}),logout:async()=>{},request:async path=>{
    if(path.endsWith('admin_overview'))return {clinicas:['trial','active','expired','exempt',null].map((status_assinatura,i)=>({
     id:String(i+1),nome:'Teste '+i,status_assinatura,vencimento:new Date(Date.now()+86400000).toISOString()
    }))};
    if(path.endsWith('create_payment')){window.calls++;return new Promise(resolve=>window.finish=resolve)}
    return [];
   }};
  });
  await page.addScriptTag({path:'admin/panel.js'});
  await page.waitForSelector('#clinics tr',{state:'attached'});
  for(const filter of ['trial','renew','due','review','']){
   await page.selectOption('#clinic-deadline',filter,{force:true});
   assert.equal(await page.locator('#clinics tr').count(),filter?1:5);
  }
  await page.evaluate(()=>{
   document.getElementById('payment-clinic').value='1';
   document.getElementById('payment-amount').value='75.50';
   document.getElementById('payment-due').value='2030-01-10';
   const button=document.getElementById('create-payment');
   button.click();button.click();
  });
  assert.equal(await page.evaluate(()=>window.calls),1);
  await page.evaluate(()=>{document.getElementById('logout').click();window.finish()});
  assert.equal(await page.inputValue('#payment-amount'),'');
  assert.equal(await page.textContent('#clinics'),'');
  assert.deepEqual(errors,[]);
  console.log('Ativação, aceite, prazos, cobrança e saída OK');
 } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
