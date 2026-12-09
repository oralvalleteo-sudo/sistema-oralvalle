const test=require('node:test');
const assert=require('node:assert/strict');
const model=require('../crm/js/base-leads-model.js');
const meta=row=>row.extra||{};

test('ano usa o ano da data sem deslocamento de fuso e separa registros sem data',()=>{
 assert.equal(model.yearOf('2026-01-01T01:30:00.000Z'),'2026');
 assert.equal(model.yearOf('2025-12-31'),'2025');
 assert.equal(model.yearOf(null),'');
 assert.equal(model.yearOf('data inválida'),'');
});

test('triagem deriva o estado inicial dos campos comerciais e respeita a preferência de não contato',()=>{
 assert.equal(model.inferStatus({stage:'Novo lead'}),'novo');
 assert.equal(model.inferStatus({stage:'Contatado'}),'primeiro_contato');
 assert.ok(model.statusLabels.segundo_contato);
 assert.ok(model.statusLabels.terceiro_contato);
 assert.equal(model.inferStatus({stage:'Novo lead',notes:'[12/12/2026] WhatsApp: Não respondeu'}),'sem_resposta');
 assert.equal(model.inferStatus({stage:'Orçamento'}),'em_negociacao');
 assert.equal(model.inferStatus({stage:'Avaliado'}),'em_negociacao');
 assert.equal(model.inferStatus({stage:'Agendado'}),'agendado');
 assert.equal(model.inferStatus({stage:'Fechado'}),'convertido');
 assert.equal(model.inferStatus({stage:'Perdida'}),'perdido');
 assert.equal(model.inferStatus({stage:'Fechado',notes:'[NEXODENT_NO_CONTACT]'}),'nao_deseja_contato');
});

test('Sem contato contém apenas leads novos e o primeiro registro de contato os move da fila',()=>{
 assert.equal(model.statusLabels.novo,'Sem contato');
 assert.equal(model.statusAfterContact('novo','Ligação realizada'),'primeiro_contato');
 assert.equal(model.statusAfterContact('novo','WhatsApp: Não respondeu'),'sem_resposta');
 assert.equal(model.statusAfterContact('primeiro_contato','Novo contato registrado'),'primeiro_contato');
 const rows=[
  {name:'Ainda não contatado',created_at:'2026-12-01',triage_status:'novo'},
  {name:'Contato feito',created_at:'2026-12-02',triage_status:'primeiro_contato'},
  {name:'Não respondeu',created_at:'2026-12-03',triage_status:'sem_resposta'}
 ];
 assert.deepEqual(model.filterRows(rows,{year:'todos',status:'novo'},meta).map(x=>x.name),['Ainda não contatado']);
 assert.equal(model.filterRows(rows,{year:'todos',status:'todos'},meta).length,3);
});

test('filtros por ano e aba funcionam juntos sem alterar os totais anuais',()=>{
 const rows=[
  {name:'Ana',created_at:'2026-01-01',stage:'Novo lead',triage_status:'novo',extra:{response:'Não Foi Respondido'}},
  {name:'Bia',created_at:'2026-04-01',stage:'Contatado',triage_status:'sem_resposta',extra:{response:'Não Foi Respondido'}},
  {name:'Caio',created_at:'2025-04-01',stage:'Fechado',triage_status:'realizado',extra:{response:'Foi Respondido',interest:'Quer Seguir'}},
  {name:'Duda',created_at:null,stage:'Novo lead',triage_status:'novo',extra:{}}
 ];
 assert.deepEqual(model.filterRows(rows,{year:'2026',status:'sem_resposta'},meta).map(x=>x.name),['Bia']);
 assert.deepEqual(model.filterRows([{name:'Eva',created_at:'2026-05-01',triage_status:'segundo_contato'}],{year:'2026',status:'segundo_contato'},meta).map(x=>x.name),['Eva']);
 assert.deepEqual(model.filterRows([{name:'Ivo',created_at:'2026-06-01',triage_status:'terceiro_contato'}],{year:'2026',status:'terceiro_contato'},meta).map(x=>x.name),['Ivo']);
 assert.deepEqual(model.filterRows(rows,{year:'sem-data',status:'todos'},meta).map(x=>x.name),['Duda']);
 assert.deepEqual(model.stats(rows.filter(x=>model.yearOf(x.created_at)==='2026'),meta),{total:2,answered:0,unanswered:2,interested:0});
});

let pgliteAvailable=!!process.env.PGLITE_MODULE;
if(!pgliteAvailable){try{require.resolve('@electric-sql/pglite');pgliteAvailable=true}catch{}}
test('migration adiciona triagem idempotente e preserva data, notas e campos existentes', {skip:!pgliteAvailable}, async()=>{
 const {PGlite}=await import(process.env.PGLITE_MODULE||'@electric-sql/pglite');
 const db=new PGlite();
 try{
  await db.exec(`create role authenticated; create table public.nexodent_crm_leads(id uuid primary key,clinic_id uuid not null,stage text,notes text,created_at timestamptz);`);
  await db.exec(`insert into public.nexodent_crm_leads(id,clinic_id,stage,notes,created_at) values
   ('11111111-1111-1111-1111-111111111111','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Novo lead','nota preservada','2024-03-10T12:00:00Z'),
   ('22222222-2222-2222-2222-222222222222','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Fechado','nota convertida','2025-03-10T12:00:00Z'),
   ('33333333-3333-3333-3333-333333333333','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Contatado','[NEXODENT_NO_CONTACT]','2026-03-10T12:00:00Z'),
   ('44444444-4444-4444-4444-444444444444','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Novo lead','[12/12/2026] WhatsApp: Não respondeu',null);`);
  const sql=require('node:fs').readFileSync('supabase/migrations/202612080031_crm_lead_triage.sql','utf8');
  await db.exec(sql);await db.exec(sql);
  const result=(await db.query('select id,stage,notes,created_at,triage_status from public.nexodent_crm_leads order by id')).rows;
  assert.deepEqual(result.map(x=>x.triage_status),['novo','convertido','nao_deseja_contato','sem_resposta']);
  assert.equal(result[0].notes,'nota preservada');
  assert.equal(new Date(result[0].created_at).toISOString(),'2024-03-10T12:00:00.000Z');
  assert.equal(result[3].created_at,null);
  await db.query("insert into public.nexodent_crm_leads(id,clinic_id,stage) values('55555555-5555-5555-5555-555555555555','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Novo lead')");
  assert.ok((await db.query("select created_at from public.nexodent_crm_leads where id='55555555-5555-5555-5555-555555555555'")).rows[0].created_at);
  assert.equal((await db.query("select column_default from information_schema.columns where table_name='nexodent_crm_leads' and column_name='triage_status'")).rows[0].column_default,"'novo'::text");
 }finally{await db.close()}
});
