const assert=require('node:assert/strict');

module.exports=async function checkClinicConsistency(page){
 const result=await page.evaluate(()=>{
  const old={patients:db.p,sales:db.vd,appointments:db.ag,save,render,confirm:window.confirm,toast,arm};
  const root=document.createElement('div');
  document.querySelector('.ov-content').append(root);
  try{
   save=render=toast=()=>{};
   window.confirm=()=>true;
   arm=(_,fn)=>fn();
   const item={id:'item',vid:'sale',valor:'500',proc:'Teste',dente:'11'};
   const budget={id:'budget',status:'Aprovado',itens:[item],data:'10/01/2025',recebimentoSaleId:'receipt'};
   const p={id:'patient',nome:'Exemplo',trat:[],orcs:[budget],orthoMensal:true};
   const payment={id:'r',valor:500,data:'2025-01-10',forma:'Pix'};
   const receipt={id:'receipt',budgetId:budget.id,pid:p.id,budgetReceiptOnly:true,valor:0,pg:[payment],data:payment.data};
   db.p=[p];db.ag=[];db.vd=[{id:'sale',pid:p.id,valor:500,pg:[],data:payment.data},receipt];
   const out={};
   root.innerHTML=trConciliacaoHtml(p);
   out.reconciliation=root.textContent.replace(/\s+/g,' ');
   budget.desc=100;
   out.discountRejected=!ovSyncBudgetFinancial(p,budget).ok;
   budget.desc=0;payment.valor=200;
   delete item.vid;db.vd=[receipt];
   out.before=pgPatientSummary(p).sd;
   budget.archivedAt='2025-02-01';
   db.vd.push({id:'direct',budgetId:budget.id,pid:p.id,valor:500,pg:[]});
   out.after=pgPatientSummary(p).sd;
   db.vd.pop();
   out.pending=nexoTratamentoPendente({...p,orthoMensal:false});
   root.innerHTML=tabOrc(p);
   const summary=root.querySelector('.nx-archived-budgets summary');
   const style=getComputedStyle(summary);
   out.appearance=[style.color,style.backgroundColor,style.opacity,style.webkitTextFillColor];
   out.receiptVisit=retLast(p);
   out.maintenance=orthoUltima(p);
   db.ag=[{pid:p.id,st:'Reagendou',data:'2025-01-15'}];
   out.rescheduled=retLast(p);
   db.ag[0].st='Compareceu';
   out.attended=retLast(p);
   out.nonOrtho=orthoUltima(p);
   p.orthoUltimaData='2025-01-20';
   out.realMaintenance=orthoUltima(p);
   delete budget.archivedAt;delete budget.recebimentoSaleId;
   db.vd=[];budget.recebimentos=[payment];
   A.rmorc(null,{o:budget.id},p);
   out.protected=p.orcs.length===1&&!!budget.archivedAt&&budget.recebimentos[0].valor===200;
   return out;
  }finally{
   root.remove();db.p=old.patients;db.vd=old.sales;db.ag=old.appointments;
   save=old.save;render=old.render;toast=old.toast;window.confirm=old.confirm;arm=old.arm;
  }
 });
 assert.match(result.reconciliation,/Saldo a receberR\$ 0,00/);
 assert.equal(result.discountRejected,true);
 assert.deepEqual([result.before,result.after,result.pending,result.protected],[300,0,false,true]);
 assert.deepEqual(result.appearance,['rgb(36, 54, 75)','rgb(241, 243, 245)','1','rgb(36, 54, 75)']);
 assert.deepEqual([result.receiptVisit,result.maintenance,result.rescheduled,result.nonOrtho],['','','','']);
 assert.deepEqual([result.attended,result.realMaintenance],['2025-01-15','2025-01-20']);
 console.log('Orçamentos, contraste, conciliação e retornos conferidos.');
};
