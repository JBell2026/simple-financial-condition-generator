// Send to Billing: nothing is saved until the server's preview has been shown and confirmed.
// `getPayload` returns the client, period and company type, or throws with what is missing.
export function createBillingSender(getPayload){
 const $=id=>document.getElementById(id);
 let revision=0,ticket=null,previewPayload=null,busy=false;
 const message=text=>{$('sendBillingStatus').textContent=text;};
 function invalidate(){
  revision++;ticket=null;previewPayload=null;
  $('billingReview').hidden=true;
  $('confirmBillingSend').disabled=true;$('airtableRecord').hidden=true;
  message('');$('sendBilling').disabled=busy;
 }
 async function request(action,data={}){
  const response=await fetch('/api/billing',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data})});
  const result=await response.json().catch(()=>({error:'The billing service did not return a response. Check Airtable before retrying.'}));
  if(!response.ok){const error=new Error(result.error||'Billing request failed.');error.code=result.code;throw error;}
  return result;
 }
 function error(e){
  message(e.message||'Unable to reach billing. Check Airtable before retrying.');
  if(e.code==='RECORD_CHANGED'||e.code==='REVIEW_REQUIRED'){ticket=null;$('confirmBillingSend').disabled=true;}
 }
 async function review(){
  if(busy)return;
  let payload;
  try{payload=getPayload();}catch(e){invalidate();error(e);return;}
  const version=revision;busy=true;$('sendBilling').disabled=true;$('billingReview').hidden=true;$('airtableRecord').hidden=true;message('Checking the client and reporting period in Airtable…');
  try{
   const result=await request('preview',{payload});
   if(version!==revision)return;
   previewPayload=payload;ticket=result.ticket;
   $('billingReviewTitle').textContent=result.clientAction==='create'?(result.action==='create'?'Create a client and an SFC row':'Create a client and update the SFC row'):(result.action==='create'?'Create an SFC row':'Update the existing SFC row');
   $('billingReviewClient').textContent=result.company+' · NMLS '+result.nmls+' · '+result.period;
   $('billingExistingWrap').hidden=!result.existing;
   $('billingExisting').textContent=result.existing?(result.existing.description||'No invoice description')+'\nInvoice total: '+(result.existing.total===null?'Not set':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(result.existing.total)):'';
   $('billingProposed').textContent=result.proposed.description;
   $('billingViewNotice').textContent=(result.clientAction==='create'?'A new SLC client will be added with this company name and NMLS ID when you confirm. ':'')+result.notice;
   $('billingReview').hidden=false;
   $('confirmBillingSend').textContent=result.clientAction==='create'?'Create client and save billing':(result.action==='create'?'Create billing row':'Update invoice information');
   $('confirmBillingSend').disabled=false;
   message(result.existing?'Review the existing invoice details before replacing them.':'Review the new billing row before sending.');
  }catch(e){if(version===revision)error(e)}
  finally{busy=false;$('sendBilling').disabled=false;}
 }
 $('sendBilling').onclick=review;
 $('cancelBillingSend').onclick=()=>{invalidate();message('Nothing was sent.');};
 $('confirmBillingSend').onclick=async()=>{
  if(busy||!ticket||!previewPayload)return;
  let current;try{current=getPayload()}catch(e){invalidate();error(e);return;}
  if(JSON.stringify(current)!==JSON.stringify(previewPayload)){invalidate();message('Billing changed. Review it again before sending.');return;}
  const version=revision;busy=true;$('confirmBillingSend').disabled=true;$('sendBilling').disabled=true;
  message('Saving invoice information to Airtable…');
  try{
   const result=await request('send',{payload:previewPayload,ticket});
   if(version!==revision)return;
   ticket=null;$('billingReview').hidden=true;
   const action={created:'Created the SFC row.',updated:'Updated the invoice information.',unchanged:'This billing information is already saved.'}[result.action]||'Saved.';
   message(action+' '+result.notice);
   const link=$('airtableRecord');
   if(result.recordUrl?.startsWith('https://airtable.com/')){link.href=result.recordUrl;link.hidden=false;}
  }catch(e){if(version===revision){error(e);$('confirmBillingSend').disabled=!ticket;}}
  finally{busy=false;$('sendBilling').disabled=false;}
 };
 return {invalidate};
}
