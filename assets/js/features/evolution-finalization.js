/* Finalização individual de evoluções. O Supabase é a autoridade sobre o bloqueio. */
(()=>{
  const cache=new Map();
  const ready=()=>!!(window.OralCloud?.enabled&&OralCloud.clinicId&&typeof OralCloud.request==='function');
  const rowId=(patient,evolution)=>JSON.stringify([JSON.stringify([null,'p',['id',patient]]),'evol',['id',evolution]]);
  const call=(name,body)=>OralCloud.request('/rest/v1/rpc/'+name,{method:'POST',body});
  const key=(patient,evolution)=>String(OralCloud.clinicId)+'|'+rowId(patient,evolution);
  async function status(patient,evolution,force=false){
    const k=key(patient,evolution);
    if(!force&&cache.has(k))return cache.get(k);
    const body={p_clinic:OralCloud.clinicId,p_record_id:rowId(patient,evolution)};
    let result;
    try{
      result=await call('nexodent_evolution_admin_status',body);
    }catch(error){
      if(error.code!=='PGRST202'&&error.status!==404)throw error;
      result=await call('nexodent_evolution_status',body);
    }
    const value=Array.isArray(result)?result[0]:result;
    if(!value||typeof value.is_finalized!=='boolean')throw Error('Resposta inválida ao consultar a finalização.');
    cache.set(k,value);return value;
  }
  window.NexoEvolutionFinalization={status};
  const canAdminModify=value=>ME?.admin===true&&value?.can_admin_modify===true;
  window.NexoEvolutionFinalization.canAdminModify=canAdminModify;
  function mark(container,value){
    const del=container.querySelector('[data-act="rmevol"]');
    const btn=container.querySelector('[data-nexo-finalize]');
    const edit=container.querySelector('[data-nexo-evolution-edit]');
    if(edit)edit.hidden=value.is_finalized&&!canAdminModify(value);
    if(value.is_finalized){
      if(del){del.disabled=!canAdminModify(value);del.hidden=del.disabled;}
      if(btn){btn.disabled=true;btn.textContent='🔒 Finalizada';btn.title='Finalizada em '+(value.finalized_at||'');}
    }else if(btn){btn.disabled=false;btn.textContent='🟠 Finalizar evolução';}
  }
  async function attach(){
    if(!ready()||typeof cur!=='function')return;
    const patient=cur();if(!patient?.id)return;
    const list=document.querySelectorAll('.evi [data-act="rmevol"]');
    for(const del of list){
      const container=del.closest('.evi');if(!container||container.dataset.nexoFinalizeInit)return;
      container.dataset.nexoFinalizeInit='1';
      const evolution=del.dataset.id;
      const entry=patient.evol?.find(item=>String(item.id)===evolution);
      if(ME?.admin===true&&entry&&!isOrthoMaintenance(entry)){
        const edit=document.createElement('button');
        edit.type='button';edit.className='ghost sm';edit.textContent='Editar';edit.hidden=true;
        edit.dataset.nexoEvolutionEdit='1';
        edit.onclick=()=>{
          if(stillCurrent()&&ME?.admin===true)editClinicalCompletion(patient,entry,'Evolução clínica',null,true);
        };
        del.before(edit);
      }
      const btn=document.createElement('button');btn.type='button';btn.className='sm';
      btn.dataset.nexoFinalize='1';btn.textContent='Verificando...';btn.disabled=true;
      btn.style.cssText='background:#ea7000;color:#fff;margin-right:6px';
      del.before(btn);
      const owner=patient.id;
      const clinic=OralCloud.clinicId;
      const feedback=document.createElement('span');
      feedback.className='ov-evolution-feedback';
      feedback.setAttribute('role','status');
      container.firstElementChild.append(feedback);
      const stillCurrent=()=>ready()&&OralCloud.clinicId===clinic&&cur()?.id===owner&&container.isConnected;
      btn.addEventListener('click',async()=>{
        if(!ready()){alert('Conecte-se ao Supabase para finalizar.');return;}
        btn.disabled=true;
        feedback.textContent='';
        try{
          const state=await status(owner,evolution,true);
          if(!stillCurrent())return;
          if(state.is_finalized){mark(container,state);return;}
          if(!confirm('Finalizar esta evolução clínica permanentemente? Após a confirmação, somente administradores autorizados poderão corrigir ou excluir o registro.'))return;
          const result=await call('nexodent_finalize_evolution',{p_clinic:clinic,p_record_id:rowId(owner,evolution)});
          if(!stillCurrent())return;
          const item=Array.isArray(result)?result[0]:result;
          if(!item?.finalized_at)throw Error('O Supabase não confirmou a finalização.');
          const finalized=await status(owner,evolution,true);
          if(!stillCurrent())return;
          mark(container,finalized);alert('Evolução finalizada e protegida no Supabase.');
        }catch(error){
          if(!stillCurrent())return;
          const message=String(error?.message||error);
          feedback.textContent=message.includes('NEXODENT_ONLY_RESPONSIBLE_DENTIST_CAN_FINALIZE')
            ? 'Somente o dentista responsável por esta evolução pode finalizá-la. Entre com a conta vinculada a esse profissional. Se já estiver na conta correta, confira o vínculo em Dentistas.'
            : 'Não foi possível finalizar a evolução. Atualize o prontuário e tente novamente.';
        }
        finally{if(stillCurrent()&&!cache.get(key(owner,evolution))?.is_finalized)btn.disabled=false;}
      });
      status(owner,evolution).then(value=>mark(container,value)).catch(error=>{
        btn.textContent='Finalização indisponível';btn.title=error?.message||String(error);
        // Em caso de falha de consulta, a interface não deve autorizar exclusão.
        del.disabled=true;del.title='Não foi possível verificar a proteção deste registro.';
      });
    }
  }
  // Impede exclusão via clique mesmo se a interface estiver desatualizada.
  document.addEventListener('click',async event=>{
    const del=event.target.closest?.('[data-act="rmevol"]');
    if(!del||!ready())return;
    event.preventDefault();event.stopImmediatePropagation();
    if(del.disabled||!pmAllowed('rmevol',del.dataset))return;
    const clinic=OralCloud.clinicId;
    const patient=typeof cur==='function'?cur():null;
    if(!patient?.id)return;
    try{
      const state=await status(patient.id,del.dataset.id,true);
      if(!ready()||OralCloud.clinicId!==clinic||cur()?.id!==patient.id||!del.isConnected)return;
      if(state.is_finalized&&!canAdminModify(state)){alert('Esta evolução está finalizada e não pode ser excluída.');return;}
      // A ação original é disparada somente após a consulta positiva ao servidor.
      if(typeof A!=='undefined'&&typeof A.rmevol==='function')A.rmevol(del,{id:del.dataset.id},patient);
      else alert('Não foi possível validar a ação de exclusão.');
    }catch(error){alert('Exclusão bloqueada: não foi possível verificar a finalização no Supabase. '+(error?.message||''));}
  },true);
  let pending=false;
  // Only react when new evolution delete controls enter the DOM.
  // Changes to status labels/buttons must not recursively trigger a scan.
  const evoObserver=new MutationObserver(records=>{
    const inserted=records.some(record=>Array.from(record.addedNodes).some(node=>
      node.nodeType===1 && (node.matches?.('.evi [data-act="rmevol"]') || node.querySelector?.('.evi [data-act="rmevol"]'))));
    if(!inserted||pending)return;
    pending=true;
    setTimeout(()=>{pending=false;attach();},120);
  });
  evoObserver.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach);else attach();
})();
