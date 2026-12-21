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
     if(opts?.method==='PATCH'){
      const id=new URL(path,location.href).searchParams.get('id').slice(3);
      return [Object.assign(catalog.find(r=>r.id===id),body)];
     }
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
  await page.setViewportSize({width:1366,height:720});
  await page.addStyleTag({path:'assets/css/app-shell.css'});
  await page.addStyleTag({path:'assets/css/lab-payables.css'});
  await page.addStyleTag({content:'main{width:1050px}'});
  await page.addStyleTag({path:'assets/css/button-contrast.css'});
  await at('[data-lab="section-prices"]').click();
  await at('#nxlab-price-cost').waitFor();
  const activeColor=()=>at('.nxlab-navigation [aria-pressed=true]').evaluate(el=>getComputedStyle(el).backgroundColor);
  const priceColor=await activeColor();
  const sizes=await at('#nxlab-price-cost,#nxlab-price-form button').evaluateAll(nodes=>nodes.map(n=>[n.offsetWidth,n.offsetHeight,n.getBoundingClientRect().bottom]));
  assert.equal(sizes.length,3);
  for(const size of sizes)assert.ok(size.every((v,i)=>Math.abs(v-sizes[0][i])<2),JSON.stringify(sizes));
  for(const [lab,proc,cost] of [['A','Peça','12.35'],['B','Coroa','60'],['C','Coroa','80']]){
   await at('#nxlab-price-lab').fill(lab);
   await at('#nxlab-price-proc').fill(proc);
   await at('#nxlab-price-cost').fill(cost);
   await at('#nxlab-price-form button[type=submit]').click();
  }
  page.once('dialog',d=>d.accept());
  await at('[data-lab="price-toggle"]').first().click();
  await page.getByText('Reativar',{exact:true}).click();
  assert.equal(await page.evaluate(()=>catalog[0].active),true);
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
  await page.evaluate(()=>{window.NexoModules={isAllowed:()=>true};render();});
  const add=at('[data-lab-money="retro"] + [data-lab-money="add"]');
  await add.waitFor();
  const before=await at('[data-lab-money="retro"]').boundingBox();
  const after=await add.boundingBox();
  assert.ok(after.x>=before.x+before.width-1 && Math.abs(after.y-before.y)<4,JSON.stringify({before,after}));
  assert.equal(await activeColor(),priceColor);
  await page.evaluate(async()=>{
   for(const [i,laboratory] of ['F soluções','F SOLUÇÕES',' F  Soluções '].entries())
    ordersTest.push({id:'f'+i,laboratory,laboratory_cost:10,patient_id:'p'});
   await NexoLabPayables.load(true);
  });
  await add.click();
  assert.equal(await at('#lab-money-names option').count(),3);
  await at('#lab-money-add summary').click();
  const option=at('[data-lab-suggestion="f soluções"]');
  await option.uncheck();
  assert.equal(await at('#lab-money-names option').count(),2);
  await at('[data-lab-money="cancel"]').click();
  await add.click();
  assert.equal(await at('#lab-money-names option').count(),2);
  await at('#lab-money-add summary').click();
  await option.check();
  assert.equal(await at('#lab-money-names option').count(),3);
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
  await page.evaluate(()=>{
   ME.admin=true;
   window.OralCloudSync={flush:async()=>{window.saved=structuredClone(db.labPriceCatalog);},dirty:false};
   const original=OralCloud.request;
   OralCloud.request=(path,opts)=>{
    if(path.includes('lab_price_catalog'))throw Object.assign(Error('Missing table'),{code:'PGRST205'});
    return original(path,opts);
   };
  });
  await at('[data-lab="section-prices"]').click();
  for(const [field,value] of Object.entries({lab:'DM',proc:'Flex',cost:'300'}))await at('#nxlab-price-'+field).fill(value);
  await at('#nxlab-price-form button[type=submit]').click();
  await at('tr').filter({hasText:'Flex'}).waitFor();
  assert.equal(await page.evaluate(()=>saved[0].cost),300);
  await at('[data-lab="section-money"]').click();
  await at('[data-lab="section-prices"]').click();
  await at('tr').filter({hasText:'Flex'}).waitFor();
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
