/* Harmonização facial: acesso pelo shell autenticado; dados clínicos apenas via RPC. */
(function(){
  'use strict';
  const rpcNames=new Set(['list','get','save']);
  function current(){
    const c=window.OralCloud;
    if(LOCKED||!ME||view.id||view.h!=='hof'||!c?.clinicId||!c.session?.user?.id||pmLvl('hof')<1)
      throw new Error('Abra Harmonização pelo NexoDent conectado à clínica.');
    return {clinic:String(c.clinicId),user:String(c.session.user.id),level:pmLvl('hof')};
  }
  function eligible(p){return !!p&&!p.arq&&p.hofAtivo===true;}
  function validPatient(id){return (db.p||[]).find(p=>String(p.id)===String(id)&&eligible(p));}
  function check(expected){const c=current();if(!expected||c.clinic!==expected.clinic||c.user!==expected.user)throw new Error('A clínica ou sessão mudou. Reabra Harmonização.');return c;}
  window.NexoHof=Object.freeze({
    access:current,
    keepFrame(){try{const c=current(),f=document.querySelector("iframe[data-hof-frame]");return !!f&&f.dataset.hofContext===JSON.stringify(c);}catch(_){return false;}},
    context(){
      const c=current();
      const dentists=(db.dt||[]).filter(d=>d&&d.ativo!==false&&d.id!=null&&String(d.nome||'').trim()).map(d=>({id:String(d.id),name:String(d.nome).trim(),cro:String(d.cro||'').trim()})).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
      return {...c,professional:ME.nome||'',dentists,patients:(db.p||[]).filter(eligible).map(p=>({id:String(p.id),name:String(p.nome||'Paciente')})).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))};
    },
    async call(expected,op,args){
      const c=check(expected);
      if(!rpcNames.has(op)||!validPatient(args?.p_patient))throw new Error('Paciente ou operação inválida.');
      if(op==='save'&&c.level<2)throw new Error('Área em modo somente visualização.');
      const payload={p_patient:String(args.p_patient),p_clinic:c.clinic};
      if(op!=='list')payload.p_session=args.p_session;
      if(op==='save')Object.assign(payload,{p_expected:args.p_expected,p_payload:args.p_payload,p_finalize:args.p_finalize===true});
      const result=await window.OralCloud.request('/rest/v1/rpc/nexodent_hof_'+op,{method:'POST',body:payload,timeoutMs:45000});
      check(expected);return result;
    },
    printDetails(expected,id){
      check(expected);
      const p=validPatient(id);
      if(!p)throw new Error('Paciente indisponível para impressão.');
      return {name:p.nome,birth:p.nasc,cpf:p.cpf,phone:p.tel};
    },
    openPatient(expected,id){
      check(expected);const p=validPatient(id);if(!p||!pmSee('pac'))return;
      A.open(document.createElement('button'),{id:p.id});
    },
    height(expected,height){
      check(expected);const frame=document.querySelector('iframe[data-hof-frame]');
      if(frame)frame.style.height=Math.max(480,Math.min(30000,Number(height)||480))+'px';
    }
  });
  document.addEventListener("click",e=>{
    if(view.h!=='hof'||view.id)return;
    const b=e.target.closest?.('[data-act="nav"],[data-act="orthonav"],[data-act="implnav"],[data-act="protnav"]');
    if(!b||b.dataset.t==='hof')return;
    try{if(document.querySelector("iframe[data-hof-frame]")?.contentWindow?.NexoHofCanLeave?.()===false){e.preventDefault();e.stopImmediatePropagation();}}catch(_){}
  },true);
  window.nexoHofHtml=()=>'<div class="ov-page-head"><div><h1>Harmonização Facial</h1><p class="sub">Sessões, aplicações e documentação clínica</p></div></div><iframe data-hof-frame data-hof-context="'+esc((()=>{try{return JSON.stringify(current())}catch(_){return ''}})())+'" title="Harmonização Facial" src="./harmonizacao/index.html?build=524" style="display:block;width:100%;height:680px;border:0;background:white" loading="eager"></iframe>';
})();
