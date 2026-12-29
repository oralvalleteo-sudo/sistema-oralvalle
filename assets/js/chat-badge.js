(()=>{'use strict';
let count='0',key='',busy=false,initialized=false;
const label=()=>BigInt(count)>99n?'99+':count;
function apply(){for(const el of document.querySelectorAll('[data-chat-unread]')){el.hidden=count==='0';el.style.display=count==='0'?'none':'';el.textContent=label();el.setAttribute('aria-label',count+' mensagem(ns) não lida(s)');}window.dispatchEvent(new CustomEvent('nexodent:chat-unread',{detail:{count}}));}
window.NexoChatBadge={get count(){return count},label};
async function tick(){const cloud=window.OralCloud,clinic=window.NexoChatContext?.clinicId||cloud?.clinicId;if(!cloud?.request||!cloud.session?.access_token||!clinic||busy||!document.querySelector('[data-chat-unread]'))return;
 const current=clinic+':'+cloud.session?.user?.id;if(current!==key){key=current;count='0';initialized=false;apply();}busy=true;
 try{const result=await cloud.request('/rest/v1/rpc/nexodent_chat_unread',{method:'POST',body:{p_clinic:clinic}});if(key!==current||(window.NexoChatContext?.clinicId||cloud.clinicId)!==clinic)return;if(/^\d+$/.test(String(result))){const next=String(result);if(initialized&&BigInt(next)>BigInt(count)&&!window.NexoChatWidget?.isOpen)window.NexoNotificationSound?.play();count=next;initialized=true;apply();}}
 catch(error){if(error.status===403){count='0';apply();}}finally{busy=false;}}
window.addEventListener('nexodent:chat-session',()=>{key='';count='0';initialized=false;apply();tick();});
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data?.type==='nexodent:chat-push-received')tick();});
setInterval(tick,20000);tick();document.addEventListener('DOMContentLoaded',tick);window.addEventListener('nexodent:clinic-data-loaded',tick);document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
})();
