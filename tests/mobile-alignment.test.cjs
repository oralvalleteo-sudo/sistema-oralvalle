const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const css=read('assets/css/mobile-alignment.css');
test('mobile alignment is scoped to the requested modules and versioned',()=>{
 assert.match(css,/@media\(max-width:760px\)/);
 assert.match(css,/grid-template-columns:repeat\(3,minmax\(0,1fr\)\)!important/);
 assert.match(css,/grid-auto-rows:1fr/);
 assert.match(css,/nxlab-money-metrics>div:last-child:nth-child\(odd\)/);
 assert.match(css,/nx-report-filters input\[type=date\]::-webkit-date-and-time-value/);
 assert.match(read('index.html'),/mobile-alignment\.css\?build=\d+/);
});
test('lab payment actions, counts and full retroactive-payment description remain',()=>{
 const s=read('assets/js/features/lab-payables.js');
 for(const name of ['refresh','export','retro','add'])assert.ok(s.includes('data-lab-money="'+name+'"'));
 assert.match(s,/aria-label="Registrar pagamento retroativo sem trabalho vinculado"/);
 assert.match(s,/nxlab-accounts/);
 assert.match(s,/moneyTotal\(groups\.reduce/);
});
test('WhatsApp tabs and report field bindings retain existing actions',()=>{
 const w=read('assets/js/features/whatsapp-center.js');
 assert.match(w,/wa-center-actions wa-center-tabs/);
 for(const name of ['work','templates','queue','refresh'])assert.ok(w.includes('data-wa-center="'+name+'"'));
 const r=read('assets/js/features/reports.js');
 for(const id of ['nx-r-type','nx-r-from','nx-r-to','nx-r-apply','nx-r-pdf','nx-r-load-lab'])assert.ok(r.includes('id="'+id+'"'));
 assert.match(r,/nx-report-period/);assert.match(r,/nx-report-actions/);
 assert.match(r,/e\.target\.closest\('#nx-r-apply'\)/);
});
