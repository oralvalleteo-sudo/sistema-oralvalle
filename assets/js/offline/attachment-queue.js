/* Candidate attachment queue for the experimental encrypted vault.
 * No production UI, network credentials, upload URLs, or direct Storage access.
 * Caller must supply a verified lease, authenticated server send and encrypted persist.
 * Source payload stays until a separate explicit, verified cutover.
 */
(function(root){
'use strict';
const leaseAPI=typeof module==='object'&&module.exports?require('./lease.js'):root.NexoOfflineLease;
const MAX=10*1024*1024;
function scope(lease,identity){
if(!lease||lease.user!==identity.user||lease.clinic!==identity.clinic||
 !leaseAPI.allowed(lease,'pac',true)||!leaseAPI.allowed(lease,'pac.arquivos',true))throw Error('Permission denied');
}
function validateQueue(q,id){
if(!Array.isArray(q)||q.some(x=>x.user!==id.user||x.clinic!==id.clinic))throw Error('Scope mismatch');
}
async function enqueue(queue,lease,id,entityId,revision,dataUrl){
scope(lease,id);validateQueue(queue,id);
if(typeof entityId!=='string'||!entityId||!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid attachment');
if(typeof dataUrl!=='string'||dataUrl.length>Math.ceil(MAX/3)*4+100)throw Error('Attachment too large');
const match=/^data:(image\/(?:jpeg|png|gif|webp)|application\/pdf|text\/plain);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
if(!match)throw Error('Invalid attachment');
const binary=atob(match[2]);
if(!binary.length||binary.length>MAX||btoa(binary)!==match[2])throw Error('Invalid attachment bytes');
const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));
const sha256=Array.from(new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
if(queue.some(x=>x.entityId===entityId))throw Error('Resolve existing attachment first');
return [...queue,{id:root.crypto.randomUUID(),user:id.user,clinic:id.clinic,entityId,revision,sha256,bytes:bytes.length,dataUrl,status:'pending'}];
}
async function flush(queue,lease,identity,send,persist){
scope(lease,identity);validateQueue(queue,identity);
let current=queue.slice();
for(const item of queue){
if(item.status!=='pending')continue;
scope(lease,identity);
let receipt;try{receipt=await send(JSON.parse(JSON.stringify(item)));}catch{return current;}
if(!receipt||receipt.id!==item.id||receipt.user!==item.user||receipt.clinic!==item.clinic||
 receipt.entityId!==item.entityId||receipt.revision!==item.revision||receipt.sha256!==item.sha256||receipt.bytes!==item.bytes)return current;
if(!['verified','conflict','denied'].includes(receipt.status))return current;
const next=current.map(x=>x.id===item.id?{...x,status:receipt.status}:x);
await persist(next);current=next;
if(receipt.status!=='verified')break;
}
return current;
}
const api=Object.freeze({enqueue,flush});
if(typeof module==='object'&&module.exports)module.exports=api;else root.NexoAttachmentQueue=api;
})(globalThis);
