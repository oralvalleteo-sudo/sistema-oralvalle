const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox']});
 try{
  const page=await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route('https://lab.invalid/**',r=>r.fulfill({contentType:'text/html',body:'<main id="app"></main>'}));
  await page.goto('https://lab.invalid/');
  await page.evaluate(()=>{
   Object.assign(window,{db:{p:[{id:'p',nome:'Teste'}]},ME:{id:'u'},view:{h:'lab'},pmSee:()=>true,pmLvl:()=>2,save:()=>{},
    render:()=>document.querySelector('main').innerHTML=nexoLabHtml(),ordersTest:[],catalog:[],payments:[]});
   window.OralCloud={enabled:true,clinicId:'one',request:async(path,opts)=>{
    const body=opts?.body;
    if(path.includes('lab_price_catalog')){
     if(body)catalog.push({...body,id:crypto.randomUUID()});
     return body?catalog.slice(-1):catalog;
    }
    if(path.includes('lab_orders')){
     if(!body)return ordersTest.slice();
     if(ordersTest.some(o=>o.auto_source_key===body.auto_source_key))return [];
     ordersTest.push(body);return [body];
    }
    if(path.includes('add_lab_payment_event')){
     payments.push({source_order_id:body.p_order_id,amount:body.p_amount,paid_at:body.p_paid_at,kind:'payment',payment_method:body.p_method});
     return;
    }
    return path.includes('payment_events')?payments:[];
   }};
  });
  for(const file of ['lab-execution','laboratory','lab-payables'])await page.addScriptTag({path:'assets/js/features/'+file+'.js'});
  await page.evaluate(()=>render());
  const at=s=>page.locator(s);
  await at('[data-lab="section-prices"]').click();
  for(const [lab,proc,cost] of [['A','Peça','12.35'],['B','Coroa','60'],['C','Coroa','80']]){
   await at('#nxlab-price-lab').fill(lab);
   await at('#nxlab-price-proc').fill(proc);
   await at('#nxlab-price-cost').fill(cost);
   await at('#nxlab-price-form button[type=submit]').click();
  }
  await page.evaluate(()=>{
   window.budget={id:'b',status:'Aprovado',itens:[{id:1,proc:'PECA',qtd:3},{id:2,proc:'Coroa'},{id:3,proc:'Coroa',labRequired:false}]};
   window.sync=NexoLabSyncApprovedBudget(db.p[0],budget);
  });
  await at('dialog select').selectOption('1');
  await at('dialog button[value=ok]').click();
  assert.equal(await page.evaluate(async()=>(await window.sync).created),2);
  assert.deepEqual(await page.evaluate(()=>ordersTest.map(o=>[o.laboratory,o.laboratory_cost])),[['A',37.05],['C',80]]);
  assert.equal(await page.evaluate(async()=>{
   catalog[0].cost=99;db.p[0].arq=true;ordersTest[0].status='Entregue';
   return (await NexoLabSyncApprovedBudget(db.p[0],budget)).created;
  }),0);
  await at('[data-lab="section-money"]').click();
  await page.setViewportSize({width:1366,height:720});
  await page.addStyleTag({path:'assets/css/app-shell.css'});
  await page.addStyleTag({path:'assets/css/lab-payables.css'});
  await page.addStyleTag({content:'main{width:1050px}'});
  await page.evaluate(()=>{window.NexoModules={isAllowed:()=>true};render();});
  const add=at('[data-lab-money="retro"] + [data-lab-money="add"]');
  await add.waitFor();
  const before=await at('[data-lab-money="retro"]').boundingBox();
  const after=await add.boundingBox();
  assert.ok(after.x>=before.x+before.width-1 && Math.abs(after.y-before.y)<4,JSON.stringify({before,after}));
  await add.click();
  for(const [key,value] of Object.entries({lab:'A',description:'Frete',amount:'20'}))await at('#lab-money-add [name='+key+']').fill(value);
  await at('#lab-money-add button[type=submit]').click();
  await at('tr').filter({hasText:'Frete'}).waitFor();
  const id=await page.evaluate(()=>ordersTest[2].id);
  page.on('dialog',d=>d.accept());
  for(const amount of [7,13]){
   await at('[data-lab-money="pay"]').click();
   const input=at('#lab-money-amount');
   assert.equal(Number(await input.inputValue()),amount===7?20:13);
   await input.fill(String(amount));
   await at('#lab-money-payment').evaluate(form=>form.requestSubmit());
   await at('#lab-money-payment').waitFor({state:'detached'});
   await at('#lab-money-status').waitFor();
  }
  await at('#lab-money-status').selectOption('all');
  assert.match(await at('tr').filter({hasText:'Frete'}).innerText(),/Pago/);
  assert.match(await at('tr').filter({hasText:'PECA'}).innerText(),/37,05/);
  await at('[data-lab-money="history"][data-order="'+id+'"]').click();
  assert.deepEqual(await page.evaluate(()=>payments.map(p=>p.amount)),[7,13]);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
