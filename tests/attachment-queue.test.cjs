const test=require('node:test');const assert=require('node:assert/strict');globalThis.crypto=require('node:crypto').webcrypto;
const queue=require('../assets/js/offline/attachment-queue.js');
const vault=require('../assets/js/offline/vault.js');
const id={user:'synthetic-u',clinic:'synthetic-a'};
const lease={...id,expires:Math.floor(Date.now()/1000)+120,perms:{pac:'edit','pac.arquivos':'edit'}};
const url='data:application/pdf;base64,'+Buffer.from('synthetic-private-file').toString('base64');
const receipt=(item,status)=>({...item,status});
test('encrypted restart preserves attachment and same id after connection loss',async()=>{
let q=await queue.enqueue([],lease,id,'file-1',1,url);
const stored=await vault.seal('synthetic unique passphrase',id.user,id.clinic,q);
assert.equal(Buffer.from(stored.ciphertext).includes(Buffer.from(url)),false);
q=await vault.unseal('synthetic unique passphrase',id.user,id.clinic,stored);
let sent=[];
let out=await queue.flush(q,lease,id,async item=>{sent.push(item.id);throw Error('lost');},async()=>assert.fail('unexpected persist'));
assert.deepEqual(out,q);
out=await queue.flush(out,lease,id,async item=>{sent.push(item.id);return receipt(item,'verified');},async state=>assert.equal(state[0].status,'verified'));
assert.equal(sent[0],sent[1]);assert.equal(out[0].dataUrl,url);assert.equal(out[0].status,'verified');
});
test('reject scope and permission mismatch before network',async()=>{
const q=await queue.enqueue([],lease,id,'file-1',1,url);
await assert.rejects(queue.flush(q,lease,{...id,clinic:'other'},async()=>assert.fail(),async()=>assert.fail()));
await assert.rejects(queue.enqueue([], {...lease,perms:{pac:'view','pac.arquivos':'edit'}},id,'x',1,url));
await assert.rejects(queue.enqueue(q,lease,id,'file-1',1,url));
await assert.rejects(queue.enqueue([],lease,id,'x',1,'data:application/pdf;base64,???'));
});
test('reject wrong receipt and preserve payload after conflict or failed persistence',async()=>{
const q=await queue.enqueue([],lease,id,'file-1',1,url);
assert.deepEqual(await queue.flush(q,lease,id,async item=>({...receipt(item,'verified'),sha256:'wrong'}),async()=>assert.fail()),q);
const conflict=await queue.flush(q,lease,id,async item=>receipt(item,'conflict'),async()=>{});
assert.equal(conflict[0].dataUrl,url);assert.equal(conflict[0].status,'conflict');
await assert.rejects(queue.flush(q,lease,id,async item=>receipt(item,'verified'),async()=>{throw Error('disk failure');}));
assert.equal(q[0].status,'pending');
});
