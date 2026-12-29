import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
const url=Deno.env.get("SUPABASE_URL")!, key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, anon=Deno.env.get("SUPABASE_ANON_KEY")!;
const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const origins=new Set(["https://app.nexodents.com.br","https://oralvalle.vercel.app"]);
function allowedEndpoint(value:unknown){
 if(typeof value!=="string"||value.length>2048)return false;
 try{const u=new URL(value),h=u.hostname;return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&(
 h==="fcm.googleapis.com"||h==="web.push.apple.com"||h.endsWith(".push.apple.com")||h.endsWith(".push.services.mozilla.com")||h==="push.services.mozilla.com"||h.endsWith(".notify.windows.com"));}catch{return false}
}
Deno.serve(async req=>{
 const origin=req.headers.get("Origin"), headers:Record<string,string>={"Vary":"Origin","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Cache-Control":"no-store"};
 if(origin&&origins.has(origin))headers["Access-Control-Allow-Origin"]=origin;
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{...headers,"Content-Type":"application/json"}});
 if(origin&&!origins.has(origin))return reply({error:"Origem não autorizada"},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Método inválido"},405);
 try{
 const body=await req.json();
 const authorization=req.headers.get("Authorization")||"";
 if(body.mode==="dispatch"){
  const secret=Deno.env.get("PUSH_CRON_SECRET");
  if(!secret||authorization!==`Bearer ${secret}`)return reply({error:"Não autorizado"},401);
  const {data,error}=await admin.rpc("nexodent_chat_push_claim");
  if(error){console.error("Falha na fila",error.code);return reply({error:"Fila indisponível"},500);}
  const subject=(Deno.env.get("VAPID_SUBJECT")||"").trim();
  webpush.setVapidDetails(subject.startsWith("mailto:")||subject.startsWith("https://")?subject:"mailto:"+subject,Deno.env.get("VAPID_PUBLIC_KEY")!,Deno.env.get("VAPID_PRIVATE_KEY")!);
  let sent=0,failed=0;
  for(let i=0;i<(data||[]).length;i+=8)await Promise.all(data.slice(i,i+8).map(async(d:any)=>{
   let delivered=false;
   try{
    if(!allowedEndpoint(d.endpoint))throw Error("invalid endpoint");
    await webpush.sendNotification({endpoint:d.endpoint,keys:{p256dh:d.p256dh,auth:d.auth_key}},JSON.stringify({type:"nexodent-chat",room_id:d.room_id,clinic_id:d.clinic_id}),{TTL:300,timeout:6000,urgency:"high"});
    delivered=true;sent++;
   }catch(e){failed++;const status=(e as {statusCode?:number}).statusCode;if(status===404||status===410)await admin.from("nexodent_chat_push_devices").delete().eq("id",d.device_id).eq("user_id",d.recipient_id).eq("endpoint",d.endpoint);}
   if(delivered){const {error}=await admin.from("nexodent_chat_push_deliveries").update({sent_at:new Date().toISOString()}).eq("message_id",d.message_id).eq("device_id",d.device_id).eq("recipient_id",d.recipient_id);if(error)console.error("Falha registrando entrega",error.code);}
  }));
  return reply({success:true,sent,failed});
 }
 if(!authorization.startsWith("Bearer "))return reply({error:"Login necessário"},401);
 const token=authorization.slice(7);
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user)return reply({error:"Sessão inválida"},401);
 let sid:string;try{const part=token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");sid=JSON.parse(atob(part.padEnd(Math.ceil(part.length/4)*4,"="))).session_id;}catch{return reply({error:"Sessão inválida"},401)}
 if(!uuid.test(sid))return reply({error:"Sessão inválida"},401);
 if(body.mode==="revoke"){if(!allowedEndpoint(body.endpoint))return reply({error:"Dispositivo inválido"},400);const {error}=await admin.from("nexodent_chat_push_devices").delete().eq("endpoint",body.endpoint).eq("user_id",user.id).eq("session_id",sid);return error?reply({error:"Falha ao desativar"},500):reply({success:true});}
 if(body.mode!=="register")return reply({error:"Modo inválido"},400);
 const sub=body.subscription;
 if(!allowedEndpoint(sub?.endpoint)||typeof sub?.keys?.p256dh!=="string"||!(/^[A-Za-z0-9_-]{80,100}$/).test(sub.keys.p256dh)||typeof sub?.keys?.auth!=="string"||!(/^[A-Za-z0-9_-]{20,32}$/).test(sub.keys.auth))return reply({error:"Dispositivo inválido"},400);
 const {data:members,error:me}=await admin.from("clinic_members").select("admin,perms").eq("user_id",user.id).eq("active",true);
 if(me)return reply({error:"Falha ao conferir acesso"},500);
 if(!members?.some(m=>m.admin||["edit","view"].includes(m.perms?.chat??"edit")))return reply({error:"Sem acesso ao chat"},403);
 const {data:old,error:lookup}=await admin.from("nexodent_chat_push_devices").select("user_id,session_id,registered_at").eq("endpoint",sub.endpoint).maybeSingle();
 if(lookup)return reply({error:"Falha no cadastro"},500);
 const {error}=await admin.from("nexodent_chat_push_devices").upsert({endpoint:sub.endpoint,user_id:user.id,session_id:sid,p256dh:sub.keys.p256dh,auth_key:sub.keys.auth,registered_at:old?.user_id===user.id&&old?.session_id===sid?old.registered_at:new Date().toISOString()},{onConflict:"endpoint"});
 if(error){console.error("Falha no cadastro",error.code);return reply({error:"Falha no cadastro"},500);}
 return reply({success:true});
 }catch(e){console.error("Falha no chat push",e instanceof Error?e.name:"erro");return reply({error:"Não foi possível processar"},500);}
});