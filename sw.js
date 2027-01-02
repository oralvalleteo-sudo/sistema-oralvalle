/* NexoDent — notificações Web Push com conteúdo mínimo, sem dados de pacientes. */
function agendaNotification(payload) {
  // Aceitar apenas o formato conhecido do lembrete automático do servidor.
  const time = payload?.title === 'Oral Valle — Consulta em 15 minutos' &&
    typeof payload.body === 'string' &&
    /^Você tem um atendimento agendado para ((?:[01]\d|2[0-3]):[0-5]\d)\. Abra o Oral Valle para visualizar\.$/.exec(payload.body);
  if (time) return {title:'Próxima consulta em 15 minutos',body:'Atendimento às '+time[1]+'. Toque para abrir a agenda.'};
  return {title:'Lembrete de agenda',body:'Toque para consultar sua agenda.'};
}
self.addEventListener('push', (event) => {
  let payload = null;
  try { payload = event.data?.json(); } catch (_) {}
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const chat=payload?.type==='nexodent-chat'&&uuid.test(payload.room_id)&&uuid.test(payload.clinic_id);
  const message=chat?{title:'Nova mensagem no chat',body:'Você recebeu uma mensagem da equipe. Toque para abrir a conversa.'}:agendaNotification(payload);
  const options = {
    body: message.body,
    tag: chat?'nexodent-chat-'+payload.room_id:'nexodent-agenda',
    data: chat?{type:'nexodent:open-chat',room_id:payload.room_id,clinic_id:payload.clinic_id}:{type:'nexodent:open-agenda'},
    icon: new URL('apple-touch-icon.png',self.registration.scope).href,
    silent: false,
    vibrate: [200,100,200],
  };
  event.waitUntil((async()=>{await self.registration.showNotification(message.title,options);const windows=await clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows)if(client.url.startsWith(self.registration.scope))client.postMessage({type:chat?'nexodent:chat-push-received':'nexodent:push-received'});})());
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = new URL(self.registration.scope);
    const agenda = new URL(scope.href);
    const data=event.notification.data;
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const chat=data?.type==='nexodent:open-chat'&&uuid.test(data.room_id)&&uuid.test(data.clinic_id);
    if(chat){agenda.searchParams.set('chat_room',data.room_id);agenda.searchParams.set('chat_clinic',data.clinic_id);}
    else agenda.searchParams.set('tab','ag');
    const clientsList = await clients.matchAll({ type:'window', includeUncontrolled:true });
    for (const client of clientsList) {
      const url = new URL(client.url);
      if (url.origin === scope.origin && [scope.pathname, scope.pathname+'index.html'].includes(url.pathname)) {
        try {
          await client.focus();
          client.postMessage(chat?{type:'nexodent:open-chat',room_id:data.room_id,clinic_id:data.clinic_id}:{type:'nexodent:open-agenda'});
          return;
        } catch (_) {}
      }
    }
    await clients.openWindow(agenda.href);
  })());
});

// O shell contém apenas arquivos públicos. Respostas clínicas nunca entram no Cache Storage.
const STATIC_CACHE = 'nexodent-public-static-530';
const SHELL_CACHE = 'nexodent-public-shell-530';
const publicPath = /^(?:assets\/|legal\/)[a-zA-Z0-9_./-]+\.(?:js|css|woff2?|png|webp|svg|ico|mp3|wav)$|^(?:favicon[^/]*|apple-touch-icon\.png|icon-(?:192|512)\.png|manifest\.webmanifest)$/;
function shellAsset(value, base) {
  const url = new URL(value, base);
  return url.origin === base.origin && url.pathname.startsWith(base.pathname) &&
    publicPath.test(url.pathname.slice(base.pathname.length)) && !url.username && !url.password &&
    [...url.searchParams].every(([key, value]) => ['build', 'v'].includes(key) && /^\d+$/.test(value));
}
async function installShell() {
  const base = new URL(self.registration.scope);
  const index = new URL('index.html', base).href;
  const request = { cache: 'reload', credentials: 'omit', redirect: 'error' };
  const html = await fetch(index, request);
  if (!html.ok || !html.headers.get('content-type')?.includes('text/html')) throw new Error('Shell indisponível.');
  const markup = await html.clone().text();
  const assets = new Set();
  for (const match of markup.matchAll(/(?:src|href)=["']([^"'\s]+)["']/g)) {
    if (shellAsset(match[1], base)) assets.add(new URL(match[1], base).href);
  }
  const cache = await caches.open(SHELL_CACHE);
  // Validar os recursos públicos sem forçar a transferência integral.
  const pending = assets.values();
  const options = { ...request, cache: 'no-cache', priority: 'low' };
  async function download() {
   for (const url of pending) {
    const response = await fetch(url, options);
    if (!response.ok || /private|no-store/i.test(response.headers.get('cache-control') || ''))
      throw new Error('Recurso público indisponível para abrir offline.');
    await cache.put(url, response);
   }
  }
  const connection = self.navigator?.connection;
  const limit = connection?.saveData || /2g$/.test(connection?.effectiveType || '') ? 1 : 3;
  await Promise.all(Array.from({ length: Math.min(limit, assets.size) }, download));
  await cache.put(index, html);
}
self.addEventListener('install', event => event.waitUntil(installShell().then(() => self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const name of await caches.keys())if((name.startsWith('nexodent-public-static-')&&name!==STATIC_CACHE)||(name.startsWith('nexodent-public-shell-')&&name!==SHELL_CACHE))await caches.delete(name);
 await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
 const request = event.request;
 const url = new URL(request.url);
 const scope = new URL(self.registration.scope);
 if (request.method !== 'GET' || url.origin !== scope.origin ||
     request.headers.has('authorization') || request.headers.has('range')) return;
 if (request.mode === 'navigate' && [scope.pathname, scope.pathname + 'index.html'].includes(url.pathname)) {
   event.respondWith((async () => {
     try {
       const response = await fetch(request);
       if (response.status < 500) return response;
     } catch (_) {}
     const shell = await caches.open(SHELL_CACHE);
     return await shell.match(new URL('index.html', scope).href) || Response.error();
   })());
   return;
 }
 if (!shellAsset(url.href, scope)) return;
 const versioned = url.searchParams.has('build') || url.searchParams.has('v');
 const asset = url.pathname.startsWith(scope.pathname + 'assets/');
 // Non-asset and unversioned URLs are served only if they were part of the installed shell.
 if (!asset || !versioned) {
   if (request.destination === '') return;
   event.respondWith((async () => {
     const cache = await caches.open(SHELL_CACHE);
     return await cache.match(request) || fetch(request);
   })());
   return;
 }
 event.respondWith((async () => {
   const cache = await caches.open(STATIC_CACHE);
   const hit = await cache.match(request);
   if (hit) return hit;
   const shell = await caches.open(SHELL_CACHE);
   const installed = await shell.match(request);
   if (installed) return installed;
   const response = await fetch(request, { credentials: 'omit' });
   if (response.ok && response.type !== 'opaque' && !response.redirected &&
       !/no-store|private/i.test(response.headers.get('cache-control') || '')) {
     await cache.put(request, response.clone());
   }
   return response;
 })());
});


