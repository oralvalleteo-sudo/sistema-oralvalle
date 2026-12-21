const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({executablePath:process.env.CHROMIUM_BIN||'/usr/bin/chromium',args:['--no-sandbox'],headless:true});try{
 const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.route('https://lab.example.invalid/**',r=>r.fulfill({contentType:'text/html',body:'<main id="app"></main>'}));await page.goto('https://lab.example.invalid/');
 await page.addScriptTag({content:`let db={p:[{id:'p',nome:'Paciente sintético',trat:[]},{id:'q',nome:'Outro paciente',trat:[]}]},view={h:'lab',id:null},ME={id:'u'};window.level=2;window.pmSee=()=>true;window.pmLvl=k=>k==='vd'?level:2;window.NexoModules={isAllowed:()=>true};window.posts=[];window.orderData=[{id:'a',patient_id:'p',laboratory:'Lab A',work_description:'Coroa',laboratory_cost:100,status:'Entregue',stage:'Entregue ao paciente',updated_at:'2026-01-01'},{id:'b',patient_id:'p',laboratory:'Lab A',work_description:'Prótese',laboratory_cost:200,status:'Pendente'},{id:'c',patient_id:'q',laboratory:'Lab B',work_description:'Ajuste',laboratory_cost:50,status:'Cancelado'},{id:'d',patient_id:'q',laboratory:'Lab B',work_description:'A definir',laboratory_cost:0,status:'Pendente'}];window.eventData=[{id:'e1',source_order_id:'a',amount:10,kind:'opening',paid_at:'2026-01-01'},{id:'e2',source_order_id:'a',amount:20,kind:'payment',paid_at:'2026-01-02',payment_method:'Pix'},{id:'e3',source_order_id:'c',amount:10,kind:'payment',paid_at:'2026-01-02'}];window.OralCloud={enabled:true,clinicId:'one',request:async(path,options)=>{if(options?.method==='POST'){posts.push({path,body:options.body});await new Promise(r=>setTimeout(r,80));eventData.push({id:'e'+(eventData.length+1),source_order_id:options.body.p_order_id,amount:options.body.p_amount,kind:'payment',paid_at:options.body.p_paid_at,payment_method:options.body.p_method});return null;}if(window.holdReads)return new Promise(r=>window.releaseOld=r);if(window.failReads&&path.includes('payment_events'))throw Error('Serviço indisponível');const url=new URL('https://example.invalid'+path),offset=Number(url.searchParams.get('offset')||0),limit=Number(url.searchParams.get('limit')||500);if(path.includes('nexodent_lab_orders'))return orderData.slice(offset,offset+limit);if(path.includes('nexodent_lab_settlements'))return [{source_order_id:'a',paid_amount:10}];return eventData.slice(offset,offset+limit);}};window.render=()=>document.getElementById('app').innerHTML=nexoLabHtml();`});
 for(const file of ['lab-execution','laboratory','lab-payables'])await page.addScriptTag({content:fs.readFileSync('assets/js/features/'+file+'.js','utf8')});await page.evaluate(()=>render());await page.getByRole('button',{name:'Contas dos laboratórios',exact:true}).click();await page.getByRole('heading',{name:'Resumo por laboratório'}).waitFor();assert.match(await page.locator('#app').textContent(),/1 trabalho\(s\) sem custo/);assert.match(await page.locator('#app').textContent(),/Cancelado/);assert.equal(await page.locator('[data-lab-money="pay"]').count(),0);
 assert.equal(await page.locator('[data-lab-money="account-pay"]').count(),1);
 await page.locator('[data-lab-money="account-pay"][data-lab="lab a"]').click();
 assert.equal(await page.locator('#lab-money-account-amount').inputValue(),'270');
 await page.locator('[data-lab-money="account-cancel"]').click();
 await page.evaluate(()=>NexoLabOpenFromExpense('edit','a'));
 assert.equal(await page.locator('#nxlab-work').inputValue(),'Coroa');
 await page.evaluate(()=>NexoLabOpenFromExpense('pay','b'));
 await page.locator('#lab-money-payment').getByText('Prótese',{exact:false}).waitFor();
 await page.locator('#lab-money-payment').getByRole('button',{name:'Cancelar'}).click();
 assert.equal(await page.evaluate(()=>posts.length),0);
 for(const css of ['app-shell','lab-payables'])await page.addStyleTag({content:fs.readFileSync('assets/css/'+css+'.css','utf8')});
 await page.setViewportSize({width:320,height:720});
 const totals=await page.locator('.nxlab-money-total').evaluateAll(values=>values.map(value=>{
  const range=document.createRange();
  range.selectNodeContents(value);
  const text=range.getBoundingClientRect(), card=value.parentElement.getBoundingClientRect();
  return {lines:range.getClientRects().length,font:parseFloat(getComputedStyle(value).fontSize),left:text.left-card.left,right:card.right-text.right};
 }));
 assert.equal(totals.length,3);
 assert.ok(totals.every(total=>total.lines===1&&total.font<=20&&total.left>=11&&total.right>=11),JSON.stringify(totals));

 const mobile=await page.locator('.nxlab-money-patients').evaluate(table=>{
  const rows=[...table.tBodies[0].rows], bounds=table.getBoundingClientRect();
  return { colors:rows.slice(0,2).map(row=>getComputedStyle(row).backgroundColor),
   allVisible:rows.every(row=>[...row.cells].every(cell=>cell.getBoundingClientRect().right<=bounds.right+1)),
   hasAmounts:rows[0].querySelectorAll('.nxlab-money-label').length===3 };
 });
 assert.notEqual(...mobile.colors);
 assert.ok(mobile.allVisible && mobile.hasAmounts);
 await page.setViewportSize({width:1280,height:720});

 await page.evaluate(()=>NexoLabOpenFromExpense('pay','a'));await page.locator('#lab-money-amount').fill('25');page.on('dialog',d=>d.accept());await page.evaluate(()=>{const form=document.getElementById('lab-money-payment');form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));});await page.waitForFunction(()=>posts.length===1&&posts[0].body.p_amount===25&&!document.getElementById('lab-money-payment'));await page.getByRole('heading',{name:'Resumo por laboratório'}).waitFor();assert.equal(await page.evaluate(()=>posts.length),1);assert.match(await page.locator('#app').textContent(),/55,00/);
 await page.evaluate(()=>{level=1;render();});assert.equal(await page.locator('[data-lab-money="account-pay"]').count(),0);assert.equal(await page.locator('[data-lab-money="pay"]').count(),0);assert.ok(await page.getByRole('heading',{name:'Resumo por laboratório'}).isVisible());await page.evaluate(()=>{level=0;render();});assert.match(await page.locator('#app').textContent(),/necessário acesso/);
 await page.evaluate(()=>{level=2;window.failReads=true;render();});await page.getByRole('button',{name:'Atualizar valores'}).click();await page.waitForFunction(()=>document.getElementById('app').textContent.includes('totais não serão'));assert.equal(await page.getByRole('heading',{name:'Resumo por laboratório'}).count(),0);
 await page.evaluate(()=>{failReads=false;orderData=Array.from({length:1201},(_,i)=>({id:'order'+String(i).padStart(5,'0'),patient_id:'p',laboratory:'Lab A',work_description:'Teste paginado',laboratory_cost:1,status:'Pendente'}));});await page.getByRole('button',{name:'Atualizar valores'}).click();await page.getByRole('heading',{name:'Resumo por laboratório'}).waitFor();assert.equal(await page.evaluate(()=>NexoLabRead.orders.length),1201);
 await page.evaluate(()=>{holdReads=true;NexoLabPayables.load();});await page.waitForFunction(()=>typeof releaseOld==='function');await page.evaluate(()=>{OralCloud.clinicId='two';NexoLabPayables.clear();releaseOld([]);render();});assert.equal(await page.getByRole('heading',{name:'Resumo por laboratório'}).count(),0);await page.evaluate(()=>{window.dispatchEvent(new CustomEvent('nexodent:signed-out'));OralCloud.clinicId=null;});assert.equal(await page.evaluate(()=>window.NexoLabRead),null);assert.deepEqual(errors,[]);console.log('Laboratório: parcelas sem duplicar abertura, proteção contra duplo clique, consulta sem edição, falha sem zero fictício, 1.201 trabalhos e troca de clínica verificados.');
 }finally{await browser.close();}})().catch(e=>{console.error(e);process.exit(1)});
