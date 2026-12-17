const BASE=(Deno.env.get('SUPABASE_URL')||'').trim();
const SERVICE=(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'').trim();
const APP=(Deno.env.get('NEXODENT_APP_URL')||'https://oralvalleteo-sudo.github.io/sistema-oralvalle/').trim();
const ALLOWED_ORIGINS=new Set(['https://app.nexodents.com.br','https://oralvalleteo-sudo.github.io']);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function cors(req:Request){return {...(ALLOWED_ORIGINS.has(req.headers.get('origin')||'')?{'Access-Control-Allow-Origin':req.headers.get('origin')!}:{}),'Access-Control-Allow-Headers':'authorization,apikey,content-type','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin','Cache-Control':'no-store'};}
function reply(req:Request,status:number,data:unknown){return new Response(JSON.stringify(data),{status,headers:{...cors(req),'Content-Type':'application/json'}});}
async function rest(path:string,method='GET',body?:unknown){const r=await fetch(BASE+'/rest/v1/'+path,{method,headers:{apikey:SERVICE,Authorization:'Bearer '+SERVICE,'Content-Type':'application/json',Prefer:'return=representation,resolution=merge-duplicates'},...(body===undefined?{}:{body:JSON.stringify(body)})});const raw=await r.text();let value=null;try{value=raw?JSON.parse(raw):null;}catch{}if(!r.ok)throw new Error('Falha ao consultar os dados da clínica.');return value;}
async function isAdmin(clinic:string,user:string){const rows=await rest('clinic_members?clinic_id=eq.'+encodeURIComponent(clinic)+'&user_id=eq.'+encodeURIComponent(user)+'&admin=eq.true&active=eq.true&select=user_id');return Array.isArray(rows)&&rows.length===1;}
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{status:ALLOWED_ORIGINS.has(req.headers.get('origin')||'')?204:403,headers:cors(req)});
 if(req.method!=='POST')return reply(req,405,{error:'Método inválido.'});
 if(!ALLOWED_ORIGINS.has(req.headers.get('origin')||''))return reply(req,403,{error:'Origem não autorizada.'});
 if(!BASE||!SERVICE)return reply(req,503,{error:'Serviço de convites não configurado no Supabase.'});
 try{
  const authorization=req.headers.get('authorization')||'';
  if(!/^Bearer \S+$/i.test(authorization))return reply(req,401,{error:'Entre novamente no NexoDent.'});
  const auth=await fetch(BASE+'/auth/v1/user',{headers:{apikey:SERVICE,Authorization:authorization}});
  if(!auth.ok)return reply(req,401,{error:'Sessão inválida. Entre novamente.'});
  const actor=await auth.json();
  let input:any;try{input=await req.json();}catch{return reply(req,400,{error:'Pedido inválido.'});}
  const clinic=String(input?.clinic_id||''),action=String(input?.action||'');
  if(!UUID.test(clinic))return reply(req,400,{error:'Clínica inválida.'});
  if(!actor?.id||!await isAdmin(clinic,actor.id))return reply(req,403,{error:'Somente o administrador da clínica pode gerenciar convites.'});
  if(action==='status'){
   const rows=await rest('clinic_dentist_invites?clinic_id=eq.'+encodeURIComponent(clinic)+'&select=dentist_id,email,status,invited_at,activated_at&order=invited_at.desc');
   return reply(req,200,{invites:rows||[]});
  }
  if(action!=='invite')return reply(req,400,{error:'Ação inválida.'});
  const dentistId=String(input?.dentist_id||''),email=String(input?.email||'').trim().toLowerCase();
  if(!dentistId||dentistId.length>200||!/^\S+@\S+\.\S+$/.test(email)||email.length>254)return reply(req,400,{error:'Informe o dentista e um e-mail válido.'});
  const encoded=encodeURIComponent(dentistId);
  const dentists=await rest('dentists?clinic_id=eq.'+encodeURIComponent(clinic)+'&legacy_id=eq.'+encoded+'&select=legacy_id,dados');
  const dentist=Array.isArray(dentists)?dentists.find((row:any)=>row?.dados?.ativo!==false):null;
  if(!dentist)return reply(req,404,{error:'Dentista ativo não encontrado nesta clínica.'});
  const existing=await rest('clinic_dentist_invites?clinic_id=eq.'+encodeURIComponent(clinic)+'&dentist_id=eq.'+encoded+'&select=dentist_id,email,status');
  if(Array.isArray(existing)&&existing.some((row:any)=>row.status==='activated'))return reply(req,409,{error:'Este dentista já ativou o acesso.'});
  const redirect=new URL(APP);redirect.searchParams.set('clinic_id',clinic);
  const invited=await fetch(BASE+'/auth/v1/invite?redirect_to='+encodeURIComponent(redirect.toString()),{method:'POST',headers:{apikey:SERVICE,Authorization:'Bearer '+SERVICE,'Content-Type':'application/json'},body:JSON.stringify({email,data:{nome:String(dentist.dados.nome||'Dentista'),clinic_id:clinic,dentist_id:dentistId,nexodent_role:'dentist'}})});
  const invitedText=await invited.text();let user:any=null;try{user=invitedText?JSON.parse(invitedText):null;}catch{}
  if(!invited.ok){const message=String(user?.msg||user?.message||user?.error_description||user?.error||'Não foi possível enviar o convite.');return reply(req,invited.status===422?409:502,{error:/already|registered|exists/i.test(message)?'Este e-mail já possui uma conta. Solicite ao administrador o vínculo da conta existente.':message});}
  const userId=user?.id||user?.user?.id;
  if(!UUID.test(String(userId||'')))return reply(req,502,{error:'O convite foi solicitado, mas o Supabase não confirmou o usuário. Verifique Auth antes de reenviar.'});
  await rest('clinic_members?on_conflict=clinic_id,user_id','POST',{clinic_id:clinic,user_id:userId,nome:String(dentist.dados.nome||'Dentista'),login:email,admin:false,perms:{ag:'view',pac:'view',dt:'view','pac.dados':'view','pac.anam':'view','pac.odo':'edit','pac.trat':'edit','pac.orc':'view','pac.arquivos':'view'},active:true});
  await rest('clinic_dentist_invites?on_conflict=clinic_id,dentist_id','POST',{clinic_id:clinic,dentist_id:dentistId,user_id:userId,email,status:'pending',invited_at:new Date().toISOString(),activated_at:null});
  return reply(req,200,{ok:true,dentist_id:dentistId,email,status:'pending'});
 }catch(error){return reply(req,503,{error:error instanceof Error?error.message:'Não foi possível concluir o convite.'});}
});
