// SFC-only billing: fees, the Airtable row it targets, and the rule that an SFC already on
// the client's MCR invoice is never billed again. Airtable is mocked; no network is used.
import assert from 'node:assert/strict';
import {sfcBilling,mcrPeriodsFor} from './dist/billing.mjs';
import {normalizePayload,resolveTarget,previewResult,saveBilling,createHandler,BASE,TABLE,CLIENTS,F,C,ORIGINS} from './api/billing.mjs';
let passed=0;const test=async(name,fn)=>{await fn();passed++;};
const input=(extra={})=>({company:'Example Mortgage LLC',nmls:'123456',type:'broker',year:2025,period:'MCRANNUAL',...extra});
const client={id:'recExampleClient1',fields:{[C.name]:'Example Mortgage LLC',[C.nmls]:'123456'}};
const row=(extra={})=>({id:'recExampleRecord1',fields:{[F.client]:[client.id],[F.period]:'2025 Annual',[F.service]:'SFC',[F.detail]:'Old SFC notes',[F.total]:200,...extra}});
function mockApi({clients=[client],rows=[]}={}){
 return {writes:[],formulas:[],async list(table,fields,formula){this.formulas.push(formula);return structuredClone(table===CLIENTS?clients:rows)},
 async ensureClient(p){this.writes.push({table:CLIENTS,nmls:p.nmls});clients=[{id:'recNewClient00001',fields:{[C.name]:p.company,[C.nmls]:p.nmls}}];return clients[0].id},
 async patch(id,fields){this.writes.push({id,fields});return {id,fields}},
 async upsert(fields){this.writes.push({fields});return {records:[{id:'recNewRecord00001',fields}],createdRecords:['recNewRecord00001']}}};
}
await test('fees and descriptions',()=>{
 const annual=sfcBilling({type:'broker',year:2025,period:'MCRANNUAL'});assert.equal(annual.total,250);assert.equal(annual.billingPeriod,'2025 Annual');assert.equal(annual.description,'2025 Annual Broker SFC - $250\nTotal: $250');assert.deepEqual(mcrPeriodsFor(annual),['2025 Q4','2026 Q1']);
 const quarter=sfcBilling({type:'lender',year:'2026',period:'MCRQ3'});assert.equal(quarter.total,150);assert.equal(quarter.billingPeriod,'2026 Q3');assert.equal(quarter.description,'3Q 2026 Quarterly Lender SFC - $150\nTotal: $150');assert.deepEqual(mcrPeriodsFor(quarter),['2026 Q3']);
 // The wording follows the period, whatever the client type: a quarterly SFC is never called annual.
 const brokerQuarter=sfcBilling({type:'broker',year:2026,period:'MCRQ3'});assert.equal(brokerQuarter.description,'3Q 2026 Quarterly Broker SFC - $250\nTotal: $250');assert.equal(brokerQuarter.billingPeriod,'2026 Q3');assert.deepEqual(mcrPeriodsFor(brokerQuarter),['2026 Q3']);
 const lenderAnnual=sfcBilling({type:'lender',year:2025,period:'MCRANNUAL'});assert.equal(lenderAnnual.description,'2025 Annual Lender SFC - $150\nTotal: $150');assert.equal(lenderAnnual.billingPeriod,'2025 Annual');
 assert.throws(()=>sfcBilling({type:'',year:2026,period:'MCRQ1'}),/broker or a lender/);assert.throws(()=>sfcBilling({type:'broker',year:2023,period:'MCRQ1'}),/year/);assert.throws(()=>sfcBilling({type:'broker',year:2026,period:''}),/period/);
});
await test('server recalculates the fee and rejects bad input',()=>{
 const p=normalizePayload({...input(),total:1,description:'Wrong'});assert.equal(p.total,250);assert.equal(p.period,'2025 Annual');assert.ok(p.description.endsWith('Total: $250'));
 assert.throws(()=>normalizePayload(input({nmls:'nope'})),/NMLS/);assert.throws(()=>normalizePayload(input({company:' '})),/company/);assert.throws(()=>normalizePayload(input({type:'bank'})),/broker or a lender/);
});
await test('no existing row: creates an SFC row and never an MCR row',async()=>{
 const api=mockApi(),p=normalizePayload(input()),target=await resolveTarget(api,p);assert.equal(target.record,null);assert.equal(target.key,client.id+'|SFC|2025 Annual');
 assert.equal(previewResult(p,target).action,'create');
 const saved=await saveBilling(api,p,target);assert.equal(saved.action,'created');assert.equal(api.writes.length,1);const f=api.writes[0].fields;
 assert.equal(f[F.service],'SFC');assert.equal(f[F.period],'2025 Annual');assert.equal(f[F.total],250);assert.equal(f[F.detail],p.description);assert.deepEqual(f[F.client],[client.id]);assert.equal(f[F.completed],undefined);assert.equal(f[F.status],undefined);
});
await test('SFC already on the MCR invoice: nothing is sent and the MCR row is untouched',async()=>{
 for(const [period,detail,invoiced] of [['2025 Q4','4Q 2025 Full Activity - MI - $250\nAnnual Broker SFC - $250\nTotal: $500',false],['2026 Q1','1Q 2026 Minimal Activity - MI - $50\nAnnual Broker SFC - $250\nTotal: $300',true]]){
  const mcr={id:'recMcrRow0000001',fields:{[F.client]:[client.id],[F.period]:period,[F.service]:'MCR',[F.detail]:detail,[F.total]:500,...(invoiced?{[F.invoice]:'INV-1'}:{})}};
  const api=mockApi({rows:[mcr]});await assert.rejects(resolveTarget(api,normalizePayload(input())),e=>e.code==='ON_MCR_INVOICE'&&e.message.includes(period+' invoice row')&&e.message.includes('Annual Broker SFC - $250')&&/Nothing was sent/.test(e.message));assert.equal(api.writes.length,0);
 }
 // A lender quarter looks only at the same quarter's MCR invoice.
 const q3=normalizePayload(input({type:'lender',year:2026,period:'MCRQ3'}));
 await assert.rejects(resolveTarget(mockApi({rows:[{id:'recMcrRow0000002',fields:{[F.client]:[client.id],[F.period]:'2026 Q3',[F.service]:'MCR',[F.detail]:'3Q 2026 Full Activity - MI - $250\nQuarterly Lender SFC - $150\nTotal: $400'}}]}),q3),e=>e.code==='ON_MCR_INVOICE');
});
await test('MCR row without an SFC line: a separate SFC row is created and the MCR row is left alone',async()=>{
 const mcr={id:'recMcrRow0000001',fields:{[F.client]:[client.id],[F.period]:'2025 Q4',[F.service]:'MCR',[F.detail]:'4Q 2025 Full Activity - MI - $250\nTotal: $250',[F.total]:250}};
 const api=mockApi({rows:[mcr]}),p=normalizePayload(input()),target=await resolveTarget(api,p);assert.equal(target.record,null);
 await saveBilling(api,p,target);assert.equal(api.writes.length,1);assert.equal(api.writes[0].id,undefined);assert.equal(api.writes[0].fields[F.service],'SFC');
 // Another client's MCR invoice with an SFC line does not block this client.
 const other={id:'recMcrRow0000009',fields:{[F.client]:['recSomeoneElse001'],[F.period]:'2025 Q4',[F.service]:'MCR',[F.detail]:'Annual Broker SFC - $250'}};
 assert.equal((await resolveTarget(mockApi({rows:[other]}),p)).record,null);
});
await test('one invoice per client and SFC: every path that could make a second one stops or reuses the row',async()=>{
 const p=normalizePayload(input()),key=client.id+'|SFC|2025 Annual';
 // Sending twice: the second send finds the first row and reuses it (unchanged), never a new row.
 const first=mockApi();await saveBilling(first,p,await resolveTarget(first,p));const created=first.writes[0].fields;assert.equal(created[F.key],key);
 const again=mockApi({rows:[{id:'recNewRecord00001',fields:created}]}),target=await resolveTarget(again,p);assert.equal(target.record.id,'recNewRecord00001');assert.equal((await saveBilling(again,p,target)).action,'unchanged');assert.equal(again.writes.length,0);
 // A new row is always written as a keyed upsert, so two people sending at the same moment share one row.
 assert.equal(first.writes[0].id,undefined);assert.ok(created[F.key]);
 // The same client typed with a different company spelling still matches by NMLS ID and the same key.
 assert.equal((await resolveTarget(mockApi({rows:[{id:'recNewRecord00001',fields:created}]}),normalizePayload(input({company:'EXAMPLE MORTGAGE, L.L.C.'})))).record.id,'recNewRecord00001');
 // Annual and fourth quarter of the same year are the same work: a row under one blocks the other.
 const q4Row={id:'recSfcQ4Row00001',fields:{[F.client]:[client.id],[F.period]:'2025 Q4',[F.service]:'SFC',[F.detail]:'4Q 2025 Quarterly Broker SFC - $250\nTotal: $250',[F.total]:250}};
 const blocked=mockApi({rows:[q4Row]});await assert.rejects(resolveTarget(blocked,p),e=>e.code==='SFC_ALREADY_BILLED'&&e.message.includes('2025 Q4'));assert.equal(blocked.writes.length,0);
 const annualRow={id:'recSfcAnnual0001',fields:{[F.client]:[client.id],[F.period]:'2025 Annual',[F.service]:'SFC',[F.detail]:'2025 Annual Broker SFC - $250',[F.total]:250,[F.invoice]:'INV-7'}};
 await assert.rejects(resolveTarget(mockApi({rows:[annualRow]}),normalizePayload(input({period:'MCRQ4'}))),e=>e.code==='SFC_ALREADY_BILLED'&&e.message.includes('2025 Annual'));
 // Other quarters are separate work and are not blocked by each other.
 assert.equal((await resolveTarget(mockApi({rows:[q4Row]}),normalizePayload(input({period:'MCRQ3'})))).record,null);
 // A hand-made row with no service chosen but an SFC line for the period also blocks.
 await assert.rejects(resolveTarget(mockApi({rows:[{id:'recHandMade000001',fields:{[F.company]:'Example Mortgage LLC',[F.period]:'2025 Q4',[F.detail]:'Annual SFC $250'}}]}),p),e=>e.code==='ON_MCR_INVOICE');
});
await test('existing SFC row: updated unless invoiced, paid or included',async()=>{
 const api=mockApi({rows:[row()]}),p=normalizePayload(input()),target=await resolveTarget(api,p);assert.equal(target.record.id,'recExampleRecord1');
 const preview=previewResult(p,target);assert.equal(preview.action,'update');assert.equal(preview.existing.total,200);assert.ok(preview.recordUrl.endsWith(BASE+'/'+TABLE+'/recExampleRecord1'));
 const saved=await saveBilling(api,p,target);assert.equal(saved.action,'updated');assert.deepEqual(Object.keys(api.writes[0].fields).sort(),[F.detail,F.total,F.key].sort());
 const same=mockApi({rows:[row({[F.detail]:p.description,[F.total]:250,[F.key]:client.id+'|SFC|2025 Annual'})]});assert.equal((await saveBilling(same,p,await resolveTarget(same,p))).action,'unchanged');assert.equal(same.writes.length,0);
 await assert.rejects(resolveTarget(mockApi({rows:[row({[F.invoice]:'INV-9'})]}),p),e=>e.code==='ALREADY_INVOICED');
 await assert.rejects(resolveTarget(mockApi({rows:[row({[F.paid]:'2026-01-05'})]}),p),e=>e.code==='ALREADY_INVOICED');
 await assert.rejects(resolveTarget(mockApi({rows:[row({[F.included]:true})]}),p),e=>e.code==='INCLUDED_SERVICE');
 await assert.rejects(resolveTarget(mockApi({rows:[row(),{...row(),id:'recExampleRecord2'}]}),p),e=>e.code==='DUPLICATE_RECORDS');
});
await test('unknown client is created only on save; conflicting client stops',async()=>{
 const api=mockApi({clients:[]}),p=normalizePayload(input()),target=await resolveTarget(api,p);assert.equal(previewResult(p,target).clientAction,'create');assert.equal(api.writes.length,0);
 await saveBilling(api,p,target);assert.equal(api.writes[0].table,CLIENTS);assert.deepEqual(api.writes[1].fields[F.client],['recNewClient00001']);
 await assert.rejects(resolveTarget(mockApi({clients:[client,{...client,id:'recExampleClient2'}]}),p),e=>e.code==='CLIENT_MATCH');
});
await test('handler: origin, missing token, preview then confirmed send',async()=>{
 const call=async(handler,{origin=ORIGINS[0],body,method='POST'}={})=>{const res={headers:{},setHeader(k,v){this.headers[k]=v},status(c){this.code=c;return this},json(d){this.data=d;return this}};await handler({method,headers:{origin,'content-type':'application/json'},body},res);return res;};
 const calls=[];const fetcher=async(url,options={})=>{const u=new URL(url),table=u.pathname.split('/')[3];calls.push({method:options.method,table,body:options.body});if(options.method==='PATCH')return {ok:true,status:200,json:async()=>({records:[{id:'recNewRecord00001',fields:JSON.parse(options.body).records[0].fields}],createdRecords:['recNewRecord00001']})};return {ok:true,status:200,json:async()=>({records:table===CLIENTS?[client]:[]})};};
 const handler=createHandler({env:{AIRTABLE_TOKEN:'test-token'},fetcher});
 assert.equal((await call(handler,{origin:'https://example.com',body:{action:'preview',payload:input()}})).code,403);
 assert.equal((await call(createHandler({env:{},fetcher}),{body:{action:'preview',payload:input()}})).data.code,'SETUP_REQUIRED');
 assert.equal((await call(handler,{method:'GET'})).code,405);
 const preview=await call(handler,{body:{action:'preview',payload:input()}});assert.equal(preview.code,200);assert.equal(preview.data.action,'create');assert.equal(preview.data.proposed.total,250);assert.ok(preview.data.ticket);assert.ok(!calls.some(c=>c.method==='PATCH'),'preview writes nothing');
 assert.equal((await call(handler,{body:{action:'send',payload:input()}})).data.code,'REVIEW_REQUIRED');
 assert.equal((await call(handler,{body:{action:'send',payload:input({type:'lender',period:'MCRQ4'}),ticket:preview.data.ticket}})).data.code,'REVIEW_REQUIRED');
 const sent=await call(handler,{body:{action:'send',payload:input(),ticket:preview.data.ticket}});assert.equal(sent.code,200);assert.equal(sent.data.action,'created');
 const write=calls.filter(c=>c.method==='PATCH');assert.equal(write.length,1);assert.equal(write[0].table,TABLE);assert.equal(JSON.parse(write[0].body).records[0].fields[F.service],'SFC');
});
console.log('SFC billing: '+passed+' groups passed (fees, MCR-invoice protection, SFC row create/update, handler).');
