const {chromium}=require('playwright'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium'});
 try{
  const page=await browser.newPage();page.setDefaultTimeout(4000);
  await page.route('**/*',r=>r.request().url().endsWith('/hof')?r.fulfill({path:'harmonizacao/index.html',contentType:'text/html'}):r.fulfill({contentType:'text/html',body:'<body></body>'}));
  await page.goto('http://localhost/');
  await page.evaluate(()=>{
   const ctx={clinic:'c',user:'u',level:1,patients:[{id:'a',name:'Pessoa A'},{id:'b',name:'Pessoa B'}],dentists:[]};
   const image=document.createElement('canvas').toDataURL();
   const rows=['final','draft'].map((status,i)=>({id:String(i),status,patient_id:'a',clinic_id:'c',revision:1,payload:{date:'2026-05-01',professional:'Profissional',procedure:'Teste',fields:{0:'Queixa '+i},records:[{id:1,x:20,y:30,view:'front',product:'Produto',region:'Testa',amount:1,unit:'U',lot:'LOTE01'}],
    photos:[[JSON.stringify(['Testa','front']),{before:image}]],
    documents:[[0,{title:'Termo',text:'Consentimento registrado',patient:'Pessoa A',professional:'Profissional',p:image,r:image}]]}}));
   window.NexoHof={context:()=>ctx,access:()=>ctx,height(){},printDetails:()=>({name:'Pessoa A',phone:'1111'}),call:async(_,op,args)=>op==='list'?rows:rows[args.p_session]};
   document.body.innerHTML='<iframe src="/hof" style="width:100%;height:850px"></iframe>';
  });
  const f=page.frameLocator('iframe');
  await f.locator('[data-search-pat]').fill('Pessoa A');
  await f.getByRole('button',{name:'Pessoa A',exact:true}).click();
  await f.locator('[data-full-report]').click();
  const paper=f.locator('[data-full-paper]');
  await paper.waitFor();
  assert.equal(await paper.locator('article').count(),2);
  const text=await paper.innerText();
  for(const part of ['Pessoa A','1111','Finalizada','Rascunho','Queixa 0','Queixa 1'])assert.ok(text.includes(part),part);
  assert.equal(await paper.locator('.report-photo img').count(),2);
  assert.equal(await paper.locator('.report-signatures img').count(),4);
  assert.equal(await paper.locator('.report-map .pin').count(),2);
  assert.ok(text.includes('LOTE01'));
  assert.ok(!text.includes('Pessoa B'));
  await page.emulateMedia({media:'print'});
  assert.ok(await paper.isVisible());
  assert.ok(await f.locator('.shell').isHidden());
  assert.ok(await f.locator('[data-full-print]').isHidden());
  await page.emulateMedia({media:'screen'});
  await page.setViewportSize({width:390,height:800});
  assert.ok(await f.locator('[data-full-print]').isVisible());
  await f.locator('[data-full-close]').click();
  assert.equal(await paper.textContent(),'');
  console.log('Ficha completa e isolamento da impressão verificados.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
