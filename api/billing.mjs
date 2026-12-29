// Send to Billing for SFC-only work: previews and saves one SFC row in the SLC Airtable
// base. Adapted from the MCR XML Generator's endpoint, with one extra rule: an SFC that
// is already on the client's MCR invoice for the period is never billed again.
// Server-only. The Airtable token lives in Vercel and is never sent to the browser.
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {sfcBilling,mcrPeriodsFor,sameWorkPeriodsFor} from '../dist/billing.mjs';

export const BASE='appwx8JuBgG94xfyS';
export const TABLE='tblL6KNA7CMYeRy4R';
export const CLIENTS='tblYId2Zok6MzEQpy';
export const F={company:'fldeDz9fpwLZHBIJu',period:'fldrnlgPcuqRsBZVf',client:'fld2ywk7ZFcEqzWSY',service:'fldzhIWjKNqcziTBb',status:'fld8wFqoZePAnhiEe',completed:'fldFN2HoBSH7cHgQ7',detail:'fldS41pa7Fiz0BDTi',total:'fld1oDnfWSdY94jmo',invoice:'fld1LaRLYwNqiYIvo',paid:'fldeGiuDfpw10KnHo',included:'fld7EMYMLSt3si7H8',key:'fld9yLqcv1CGgarJt'};
export const C={name:'fldEUowo07NhwA1Nv',nmls:'fldzUHCQSrAF3dMFc'};
export const ORIGINS=['https://simple-financial-condition-generato.vercel.app','https://simple-financial-condition-generator-getsimple.vercel.app'];
const ROW_FIELDS=Object.values(F);
const norm=value=>String(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const literal=value=>'"'+String(value).replace(/\\/g,'\\\\').replace(/"/g,'\\"')+'"';
export class BillingError extends Error {constructor(status,code,message){super(message);this.status=status;this.code=code;}}
const fail=(code,message,status=409)=>{throw new BillingError(status,code,message)};
const fingerprint=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const equal=(a,b)=>{const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb)};
const sign=(value,secret)=>createHmac('sha256',secret).update(value).digest('base64url');
function seal(data,secret){const value=Buffer.from(JSON.stringify(data)).toString('base64url');return value+'.'+sign(value,secret);}
function unseal(token,secret){try{const [value,sig,extra]=String(token||'').split('.');if(extra||!value||!sig||!equal(sig,sign(value,secret)))return null;const data=JSON.parse(Buffer.from(value,'base64url').toString());return data.exp>Date.now()?data:null}catch{return null}}

// The fee and description are always worked out here; amounts sent by the page are ignored.
export function normalizePayload(input){
 if(!input||typeof input!=='object')fail('INVALID_INPUT','Billing information is missing.',400);
 const company=String(input.company||'').trim(),nmls=String(input.nmls||'').trim();
 if(!company||company.length>200||!/^[1-9]\d{0,9}$/.test(nmls))fail('INVALID_CLIENT','Enter a company name and valid NMLS ID.',400);
 let billing;
 try{billing=sfcBilling({type:input.type,year:input.year,period:input.period})}catch(e){fail('INVALID_BILLING',e.message,400)}
 return {company,nmls,type:billing.type,year:billing.year,reportingPeriod:billing.period,period:billing.billingPeriod,mcrPeriods:mcrPeriodsFor(billing),sameWorkPeriods:sameWorkPeriodsFor(billing),total:billing.total,description:billing.description};
}

export function airtableClient(token,fetcher=fetch){
 async function request(path,{method='GET',body,query}={}){
  const url=new URL('https://api.airtable.com/v0/'+BASE+'/'+path);
  url.searchParams.set('returnFieldsByFieldId','true');
  for(const [key,value] of Object.entries(query||{}))if(Array.isArray(value))value.forEach(v=>url.searchParams.append(key,v));else url.searchParams.set(key,String(value));
  let response;
  try{response=await fetcher(url,{method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(15000)})}
  catch{fail('CONNECTION_FAILED','Airtable could not be reached. Check Airtable before retrying a save; it may have completed.',502)}
  const data=await response.json().catch(()=>({}));
  if(!response.ok){
   if(response.status===401||response.status===403)fail('AIRTABLE_ACCESS','The Airtable connection needs its permissions checked.',503);
   if(response.status===429)fail('AIRTABLE_BUSY','Airtable is busy. Wait a moment, then review and retry.',503);
   if(data.error?.type==='INVALID_MULTIPLE_CHOICE_OPTIONS')fail('PERIOD_NOT_CONFIGURED','Add this reporting period to the Report Period choices in Airtable, then retry.',409);
   fail('AIRTABLE_ERROR','Airtable did not confirm the request. Review the record before retrying.',502);
  }
  return data;
 }
 return {
  async list(table,fields,formula){
   const records=[];let offset;
   do{const data=await request(table,{query:{'fields[]':fields,filterByFormula:formula,pageSize:100,...(offset?{offset}:{})}});records.push(...data.records);offset=data.offset;if(records.length>2000)fail('TOO_MANY_MATCHES','Too many records match. Review the client and period in Airtable.')}while(offset);
   return records;
  },
  async ensureClient(p){
   // Match in the write itself. Do not rename an existing client during a simultaneous send.
   const saved=await request(CLIENTS,{method:'PATCH',body:{performUpsert:{fieldsToMergeOn:[C.nmls]},records:[{fields:{[C.nmls]:p.nmls}}],returnFieldsByFieldId:true}});
   const client=saved.records?.[0];
   if(!client?.id)fail('UNCONFIRMED_CLIENT','Airtable did not confirm the client. Review SLC Clients before retrying.',502);
   if(!String(client.fields?.[C.name]||'').trim()){
    const named=await request(CLIENTS+'/'+client.id,{method:'PATCH',body:{fields:{[C.name]:p.company},returnFieldsByFieldId:true}});
    if(named.id!==client.id)fail('UNCONFIRMED_CLIENT','Airtable did not confirm the client name. Review SLC Clients before retrying.',502);
   }
   return client.id;
  },
  patch(id,fields){return request(TABLE+'/'+id,{method:'PATCH',body:{fields,returnFieldsByFieldId:true}})},
  upsert(fields){return request(TABLE,{method:'PATCH',body:{performUpsert:{fieldsToMergeOn:[F.key]},records:[{fields}],returnFieldsByFieldId:true}})}
 };
}

export async function resolveTarget(api,p){
 let clients=await api.list(CLIENTS,Object.values(C),'{'+C.nmls+'}='+literal(p.nmls));
 if(!clients.length){
  clients=await api.list(CLIENTS,Object.values(C),'LOWER(TRIM({'+C.name+'}))='+literal(norm(p.company)));
  if(clients.some(c=>String(c.fields[C.nmls]||'').trim()&&String(c.fields[C.nmls]).trim()!==p.nmls))fail('CLIENT_MISMATCH','The matching client name has a different NMLS ID. Review the client in Airtable.');
 }
 if(clients.length>1)fail('CLIENT_MATCH','More than one SLC client matches. Resolve the duplicate client records in Airtable.');
 const client=clients[0]||{id:null,fields:{[C.name]:p.company,[C.nmls]:p.nmls}};
 const key=(client.id||'NMLS:'+p.nmls)+'|SFC|'+p.period;
 const periods=[...new Set([p.period,...p.mcrPeriods,...p.sameWorkPeriods])];
 const records=await api.list(TABLE,ROW_FIELDS,'OR('+[...periods.map(period=>'{'+F.period+'}='+literal(period)),'{'+F.key+'}='+literal(key)].join(',')+')');
 const names=new Set([norm(p.company),norm(client.fields[C.name])]);
 const mine=r=>{const links=r.fields[F.client]||[];return (client.id&&links.includes(client.id))||(!links.length&&names.has(norm(r.fields[F.company])));};
 // An SFC the MCR worksheet already put on this client's MCR invoice is left exactly as it
 // is: nothing is created or changed, whether or not that invoice has gone out.
 const onMcr=records.find(r=>mine(r)&&r.fields[F.service]!=='SFC'&&r.fields[F.key]!==key&&p.mcrPeriods.includes(r.fields[F.period])&&/\bSFC\b/i.test(String(r.fields[F.detail]||'')));
 if(onMcr){const line=String(onMcr.fields[F.detail]).split(/\r?\n/).find(l=>/\bSFC\b/i.test(l))?.trim().slice(0,120)||'SFC';fail('ON_MCR_INVOICE','The '+onMcr.fields[F.period]+' invoice row for this client already includes the SFC (“'+line+'”). Nothing was sent, and that row was not changed.');}
 // The same SFC already has its own row under the other name for the period (a fourth
 // quarter against that year's annual): one piece of work, one invoice.
 const twin=records.find(r=>mine(r)&&r.fields[F.key]!==key&&p.sameWorkPeriods.includes(r.fields[F.period])&&(r.fields[F.service]==='SFC'||/\bSFC\b/i.test(String(r.fields[F.detail]||''))));
 if(twin)fail('SFC_ALREADY_BILLED','This client already has an SFC row under “'+twin.fields[F.period]+'”, which covers the same work as “'+p.period+'”. Nothing was sent. Update that row in Airtable if the details need to change.');
 const matches=records.filter(r=>r.fields[F.key]===key||(mine(r)&&r.fields[F.period]===p.period&&r.fields[F.service]==='SFC'));
 if(matches.length>1)fail('DUPLICATE_RECORDS','Multiple SFC rows match this client and period. Resolve them in Airtable before sending.');
 const record=matches[0]||null,f=record?.fields||{};
 if(record){
  if(f[F.period]!==p.period||f[F.service]!=='SFC'||(f[F.client]?.length&&(!client.id||!f[F.client].includes(client.id)||f[F.client].length!==1))||(f[F.key]&&f[F.key]!==key))fail('RECORD_MISMATCH','The matching row has conflicting client, period or service information. Review it in Airtable.');
  if(f[F.invoice]||f[F.paid])fail('ALREADY_INVOICED','This SFC row already has an invoice number or payment date. Review it in accounting instead of overwriting its invoice details.');
  if(f[F.included])fail('INCLUDED_SERVICE','This row is marked Included in S. Series. Review its billing treatment in Airtable before sending standard charges.');
 }
 const snapshot={id:record?.id||null,fields:record?Object.fromEntries(ROW_FIELDS.map(field=>[field,f[field]??null])):null};
 return {client,record,key,snapshot};
}

export function previewResult(p,target){
 const f=target.record?.fields||{};
 return {clientAction:target.client.id?'existing':'create',action:target.record?'update':'create',company:target.client.fields[C.name]||p.company,nmls:p.nmls,period:p.period,recordUrl:target.record?'https://airtable.com/'+BASE+'/'+TABLE+'/'+target.record.id:null,
  existing:target.record?{description:f[F.detail]||'',total:f[F.total]??null}:null,
  proposed:{description:p.description,total:p.total},
  notice:f[F.completed]?'The row already has a completed date, so it stays in Accounting To Do while its invoice number is blank.':'The completed date stays blank. Fill it in when the SFC is filed so the row appears in Accounting To Do.'};
}

export async function saveBilling(api,p,target){
 const newClient=!target.client.id;
 if(newClient||!norm(target.client.fields[C.name])){
  const clientId=await api.ensureClient(p);
  const current=await resolveTarget(api,p);
  if(current.client.id!==clientId||fingerprint(current.snapshot)!==fingerprint(target.snapshot))fail('RECORD_CHANGED','The client or SFC row changed while saving. The client may now exist; review the latest billing details before retrying.');
  target=current;
 }
 const f=target.record?.fields||{};
 if(target.record){
  // Only the invoice detail, total and key change. Status, dates, invoice number, payment and notes are kept.
  if(!newClient&&f[F.detail]===p.description&&f[F.total]===p.total&&f[F.key]===target.key)return {id:target.record.id,action:'unchanged'};
  const saved=await api.patch(target.record.id,{[F.detail]:p.description,[F.total]:p.total,[F.key]:target.key,...(newClient&&!f[F.client]?.length?{[F.client]:[target.client.id]}:{})});
  if(saved.id!==target.record.id)fail('UNCONFIRMED_SAVE','Airtable did not confirm the expected record. Check Airtable before retrying.',502);
  return {id:saved.id,action:'updated'};
 }
 const fields={[F.key]:target.key,[F.company]:target.client.fields[C.name]||p.company,[F.client]:[target.client.id],[F.period]:p.period,[F.service]:'SFC',[F.detail]:p.description,[F.total]:p.total};
 // Airtable matches on the key in the write itself, so a repeated create reuses the same row.
 const saved=await api.upsert(fields),record=saved.records?.[0];
 if(!record?.id)fail('UNCONFIRMED_SAVE','Airtable did not return a record. Check Airtable before retrying.',502);
 return {id:record.id,action:saved.createdRecords?.includes(record.id)?'created':'updated'};
}

export function createHandler({env=process.env,fetcher=fetch}={}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  const send=(status,data)=>res.status(status).json(data);
  if(req.method!=='POST'){res.setHeader('Allow','POST');return send(405,{error:'Use POST.'});}
  try{
   const origins=env.BILLING_ALLOWED_ORIGIN?String(env.BILLING_ALLOWED_ORIGIN).split(',').map(s=>s.trim()).filter(Boolean):ORIGINS;
   if(!origins.includes(req.headers.origin))fail('ORIGIN_DENIED','Open billing from the SFC Generator.',403);
   if(!String(req.headers['content-type']||'').startsWith('application/json'))fail('INVALID_CONTENT','Use JSON.',415);
   const airtableToken=env.AIRTABLE_TOKEN||env.airtable_token;
   if(!airtableToken)fail('SETUP_REQUIRED','Send to Billing is not connected yet. An administrator must add the Airtable token to this app in Vercel.',503);
   let body=req.body;
   if(typeof body==='string'){if(body.length>50000)fail('TOO_LARGE','Billing request is too large.',413);body=JSON.parse(body);}
   if(!body||JSON.stringify(body).length>50000)fail('INVALID_REQUEST','Invalid billing request.',400);
   const secret=airtableToken;
   if(!['preview','send'].includes(body.action))fail('INVALID_ACTION','Choose a billing action.',400);
   const p=normalizePayload(body.payload),api=airtableClient(airtableToken,fetcher),target=await resolveTarget(api,p);
   const summary=previewResult(p,target);
   if(body.action==='preview'){
    const ticket=seal({kind:'sfc-billing-preview',exp:Date.now()+10*60000,payload:fingerprint(p),snapshot:fingerprint(target.snapshot)},secret);
    return send(200,{...summary,ticket});
   }
   const ticket=unseal(body.ticket,secret);
   if(ticket?.kind!=='sfc-billing-preview'||ticket.payload!==fingerprint(p))fail('REVIEW_REQUIRED','Review the current billing details before sending.',409);
   if(ticket.snapshot!==fingerprint(target.snapshot)){
    const f=target.record?.fields;
    if(f&&f[F.detail]===p.description&&f[F.total]===p.total&&f[F.key]===target.key)return send(200,{action:'unchanged',recordUrl:summary.recordUrl,notice:summary.notice});
    fail('RECORD_CHANGED','The Airtable row changed after your review. Review the latest details before sending.',409);
   }
   const saved=await saveBilling(api,p,target);
   return send(200,{action:saved.action,recordUrl:'https://airtable.com/'+BASE+'/'+TABLE+'/'+saved.id,notice:summary.notice});
  }catch(e){return send(e instanceof BillingError?e.status:500,{code:e instanceof BillingError?e.code:'UNEXPECTED_ERROR',error:e instanceof BillingError?e.message:'Billing could not be saved. Check Airtable before retrying.'})}
 };
}
export default createHandler();
