import {calculatedReview,calculations,filingCompare,orderedReview} from './calculated.mjs';
import {balanceSheetSource,isBalanceSheetName,pageChecks,chosenPages,onlyPages,pagePhrase} from './balance-source.mjs';
import {dateChecks,longDate} from './statement-dates.mjs';
import {sfcBilling,currency} from './billing.mjs';
import {createBillingSender} from './billing-send.mjs';
import {guide,sourceLink,definitionsUrl,definitionsUrlV6,definitionWarnings,definitionIssues,requiresOtherAssetsExplanation} from './fv7.mjs';
import {mountCombined} from './combined.mjs';
import {mountAllocator} from './expenses.mjs';
import {dReviewRows,dFieldMap} from './schedule-d.mjs';
import {recall,rememberAccount,forget,savedCount,memoryKey} from './client-memory.mjs';
import {fields,equityFields,suggestEquity,balanceSheetNetIncome,amount as exactAmount,rounded,parseLines,reconcile,reportingDate,formVersion,scheduleOFieldsFor,needsOcr,amountColumns,selectAmountsByPage,tidyLabel,plural,wholeCents,usd} from './engine.mjs';
// Amounts typed or read in this section are whole dollars.
const amount=value=>wholeCents(exactAmount(value));
import * as pdfjs from './vendor/pdf.mjs';
pdfjs.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdf.worker.mjs',import.meta.url).href;
const $=id=>document.getElementById(id),money=v=>usd(v),escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let rows=[],controls={},rawLines=[],workbook=null,fileName='',busy=false,importNotes=[];
let profiles=[];try{profiles=JSON.parse(localStorage.getItem('simple-balance-clients')||'[]');if(!Array.isArray(profiles))profiles=[];}catch{}
function showClients(){ $('clients').innerHTML='<option value="">Select a client</option>'+profiles.slice().sort((a,b)=>a.company.localeCompare(b.company)).map(p=>`<option value="${escape(p.key)}">${escape(p.company)}</option>`).join('');}
showClients();
$('addClient').onclick=()=>{$('clients').value='';$('company').value='';$('nmls').value='';$('entityType').value='';$('clientStatus').textContent=' Enter the new company name and NMLS ID, then select Save client. Saved clients are stored on this device.';resetReview();$('company').focus();};
$('clients').onchange=()=>{const p=profiles.find(p=>p.key===$('clients').value);if(p){$('company').value=p.company;$('nmls').value=p.nmls;$('entityType').value=p.entity||'';applyEntity();}};
$('saveClient').onclick=()=>{const company=$('company').value.trim(),nmls=$('nmls').value.trim();if(!company){$('clientStatus').textContent=' Enter a company name first.';return;}const key=nmls||company.toLowerCase();profiles=profiles.filter(p=>p.key!==key);profiles.push({key,company,nmls,entity:$('entityType').value});try{localStorage.setItem('simple-balance-clients',JSON.stringify(profiles));showClients();$('clients').value=key;$('clientStatus').textContent=' Saved on this device.';}catch{$('clientStatus').textContent=' Browser storage is unavailable.';}};
function resetReview(){document.dispatchEvent(new Event('financialDataChanged'));}
['company','nmls','date','xmlPeriod','reportYear'].forEach(id=>$(id).addEventListener('input',resetReview));
function status(s){$('progress').textContent=s;}
function setBusy(v){busy=v;['file','sheet','parse'].forEach(id=>$(id).disabled=v);}
let sectionOrder={};
const rowKey=r=>r.deps?'calc:'+r.code:'row:'+r.id;
function sectionLayout(section){
 const items=[...rows.filter(r=>r.section===section),...calculations.filter(r=>r.section===section)].sort(filingCompare);
 const order=sectionOrder[section];if(!order)return items;
 const fallback=new Map(items.map((r,i)=>[rowKey(r),i]));
 return items.sort((a,b)=>{const rank=r=>{const i=order.indexOf(rowKey(r));return i<0?order.length+fallback.get(rowKey(r)):i;};return rank(a)-rank(b);});
}
function findLayoutRow(key){return rows.find(r=>rowKey(r)===key)||calculations.find(r=>rowKey(r)===key);}
function placeBalanceRow(key,targetKey,after=false){
 const row=findLayoutRow(key),target=findLayoutRow(targetKey);if(!row||!target||key===targetKey)return;
 if(row.section!==target.section){$('moveStatus').textContent='Move lines within the same section. To change a line’s section, open Source on that line and choose a section.';return;}
 const order=sectionLayout(row.section).map(rowKey).filter(k=>k!==key),index=order.indexOf(targetKey);order.splice(index+(after?1:0),0,key);sectionOrder[row.section]=order;table();$('moveStatus').textContent='Line moved.';
}
const sectionTotals=['A240','B220','B350','B360'];
function moveControls(r){return '<button type="button" class="drag-handle" draggable="false" data-drag-key="'+rowKey(r)+'" aria-label="Drag '+escape(r.label)+' to move" title="Drag to reorder">⠿</button>';}

let entityNote='';
const entityEquity=()=>equityFields[$('entityType').value]||null;
// Changing the business type re-assigns every equity line to that type's NMLS lines.
function applyEntity(){const entity=$('entityType').value;if(entity)for(const r of rows)if(r.section==='Equity')r.code=suggestEquity(r.label,entity);resetReview();table();}
$('entityType').onchange=applyEntity;
$('forgetClient').onclick=()=>{forget($('company').value,$('nmls').value);for(const r of rows)r.remembered=false;showMemoryCount();table();};
['company','nmls'].forEach(id=>$(id).addEventListener('input',showMemoryCount));$('clients').addEventListener('change',()=>setTimeout(showMemoryCount,0));
function table(){
 const subtotals=$('showSubtotals').checked;
 const renderRow=r=>`<tr data-section="${r.section}" data-layout-key="${rowKey(r)}" data-id="${r.id}" class="input-row${r.code?'':' unclassified'}${r.include?'':' excluded'}"><td class="move-cell">${moveControls(r)}<input aria-label="Include ${escape(r.label)}" title="Include this line" type="checkbox" data-key="include" ${r.include?'checked':''}></td><td><input aria-label="Description" data-key="label" value="${escape(r.label)}"><details class="row-detail"><summary aria-label="Source for ${escape(r.label)}">Source</summary><div>${escape(r.source)}<label class="section-move">Section<select aria-label="Section" data-key="section">${['Assets','Liabilities','Equity'].map(s=>`<option ${r.section===s?'selected':''}>${s}</option>`).join('')}</select></label></div></details></td><td><select aria-label="NMLS field" data-key="code"><option value="">Choose a field…</option>${Object.entries(fields).filter(([k,f])=>f[1]===r.section&&(r.section!=='Equity'||!entityEquity()||entityEquity().includes(k)||k===r.code)).sort(([a],[b])=>filingCompare({code:a},{code:b})).map(([k,f])=>`<option value="${k}" ${k===r.code?'selected':''}>${k} — ${escape(f[0])}</option>`).join('')}</select>${r.remembered?'<small class="remembered">Remembered for this client</small>':''}</td><td><input aria-label="Amount in dollars" data-key="cents" inputmode="numeric" value="${r.cents===null?'':(r.cents/100).toFixed(0)}"></td><td class="row-actions"><button type="button" aria-label="Remove row" title="Remove line" data-remove="${r.id}">×</button></td></tr>`;
 const renderCalc=r=>'<tr data-layout-key="'+rowKey(r)+'" class="calculated-row'+(sectionTotals.includes(r.code)?' section-total':'')+'" title="'+escape(r.code+' = '+r.deps.join(' + '))+'"><td></td><td>'+escape(r.label)+'</td><td>'+r.code+' <small>calculated</small></td><td data-calc="'+r.code+'"></td><td></td></tr>';
 // With subtotals hidden, each section lists its accounts and ends with its totals.
 // A field fed by several statement lines (for example fixed asset cost and accumulated
 // depreciation) gets a net line after its last account, showing what NMLS receives.
 const withNets=items=>{const counts={};for(const r of items)if(!r.deps&&r.include&&r.code)counts[r.code]=(counts[r.code]||0)+1;const last={};items.forEach((r,i)=>{if(!r.deps&&r.include&&counts[r.code]>1)last[r.code]=i;});return items.flatMap((r,i)=>last[r.code]===i&&!r.deps?[r,{net:r.code,contra:items.some(x=>!x.deps&&x.include&&x.code===r.code&&x.cents<0)&&items.some(x=>!x.deps&&x.include&&x.code===r.code&&x.cents>0)}]:[r]);};
 const renderNet=(code,contra)=>'<tr class="calculated-row field-net"><td></td><td>'+(contra?'Net ':'Total ')+escape(fields[code][0].replace(/,?\s*net$/i,'').toLowerCase())+'</td><td>'+code+' <small>sent to NMLS</small></td><td data-net="'+code+'"></td><td></td></tr>';
 const layout=section=>{const items=sectionLayout(section);return withNets(subtotals?items:[...items.filter(r=>!r.deps),...items.filter(r=>r.deps)]);};
 $('rows').innerHTML=['Assets','Liabilities','Equity'].map(section=>'<tr class="section-divider '+section.toLowerCase()+'"><th colspan="5" scope="rowgroup">'+section+' <span>Schedule '+(section==='Assets'?'A':'B')+'</span></th></tr>'+layout(section).map(r=>r.net?renderNet(r.net,r.contra):r.deps?renderCalc(r):renderRow(r)).join('')).join('');
 $('empty').hidden=rows.length>0;$('restoreOrder').hidden=!Object.keys(sectionOrder).length;checks();
}
// NMLS subtotal lines show by default; the button removes them or brings them back.
$('toggleSubtotals').onclick=()=>{const box=$('showSubtotals');box.checked=!box.checked;$('toggleSubtotals').textContent=box.checked?'Remove NMLS subtotal lines':'Show NMLS subtotal lines';table();};
let explanationEdited=false;
function otherAssetTitles(list){
 const titles=[];for(const r of list){if(!r.include||r.code!=='A230H')continue;const title=String(r.label||'').replace(/%/g,' percent').replace(/[<>]/g,'').replace(/\s+/g,' ').trim();if(title&&!titles.some(t=>t.toLowerCase()===title.toLowerCase()))titles.push(title);}
 return titles.join(', ').slice(0,4000);
}
function checks(){
 const r=reconcile(rows,controls);
 // Business type decides where equity goes: corporate lines B250–B240, or B340 for an LLC.
 if(r.count){const allowed=entityEquity();if(!allowed)r.issues.push('Choose whether the business is a corporation or an LLC in Client & reporting details. It decides which NMLS lines the equity goes to.');else for(const x of rows)if(x.include&&x.section==='Equity'&&x.code&&!allowed.includes(x.code))r.issues.push(x.label+' is assigned to '+x.code+', which is not '+($('entityType').value==='llc'?'an LLC':'a corporation')+' equity line. '+($('entityType').value==='llc'?'LLC equity goes to B340.':'Corporation equity goes to B250 through B240.'));}
 const calculated=calculatedReview(r.groups);
 for(const row of calculated)document.querySelectorAll('[data-calc="'+row.code+'"]').forEach(el=>{el.closest('tr').hidden=!row.hasInformation||(!$('showSubtotals').checked&&!sectionTotals.includes(row.code));el.innerHTML=money(row.cents)+(row.whole*100!==row.cents?'<br><small>NMLS: '+money(row.whole*100)+'</small>':'');});
 document.querySelectorAll('[data-net]').forEach(el=>{const c=r.groups[el.dataset.net]||0;el.innerHTML=money(c)+(rounded(c)*100!==c?'<br><small>NMLS: '+money(rounded(c)*100)+'</small>':'');});
 $('assetTotal').textContent=money(r.totals.Assets);$('liabilityTotal').textContent=money(r.totals.Liabilities);$('equityTotal').textContent=money(r.totals.Equity);$('difference').textContent=money(r.difference);
 const unclassified=rows.filter(x=>x.include&&!x.code).length;
 // Reading report: appears only when the app had trouble with this balance sheet.
 {const items=[];if(lastRead.loaded){
  if(!rows.length)items.push('No balance sheet accounts were found. The app looks for Assets, Liabilities and Equity headings. If the balance sheet is on one page of a longer file, tick only that page under “Pages to read”.');
  else{
   if(Math.abs(r.difference)>1000)items.push('Assets differ from liabilities plus equity by '+escape(money(Math.abs(r.difference)))+', which is more than rounding. An account is probably missing, unticked or in the wrong section.');
   const totals=r.issues.filter(x=>x.startsWith('Source '));if(totals.length)items.push('The accounts read do not add up to the totals printed on the statement: '+escape(totals.join(' '))+' Compare the section with the statement to find the missing or extra account.');
   if(unclassified>=3||unclassified&&unclassified*4>=r.count)items.push(plural(unclassified,'account')+' could not be matched to an NMLS line. Once you choose a line for each, the app remembers it for this client.');
  }
  if(lastRead.unread.length)items.push(plural(lastRead.unread.length,'line')+' with an amount '+(lastRead.unread.length===1?'was':'were')+' not read:<ul>'+lastRead.unread.slice(0,12).map(u=>'<li>'+escape(u.text.replace(/\s+/g,' '))+' <small>('+escape(u.source)+'). '+escape(u.reason)+'</small></li>').join('')+(lastRead.unread.length>12?'<li>and '+(lastRead.unread.length-12)+' more</li>':'')+'</ul>If any of these is an account, use “Add a line” to enter it.');
  if(lastRead.ocr)items.push('This file is a scanned image, so the text was read by character recognition. Check each amount against the statement; a digit can be misread. A PDF or Excel file exported from the accounting software reads more reliably.');
 }
 $('bsReport').hidden=!items.length;$('bsReport').innerHTML=items.length?'<strong>Reading report</strong><ul>'+items.map(i=>'<li>'+i+'</li>').join('')+'</ul>':'';}
 // The Other Assets explanation (A230J) is filled in from the titles of the accounts
 // assigned to A230H, without amounts. It follows those accounts until the user edits it.
 const otherTitles=otherAssetTitles(rows),box=$('otherAssetsExplanation');
 if(!explanationEdited&&box.value!==otherTitles)box.value=otherTitles;
 $('otherAssetsBox').hidden=!rows.some(x=>x.include&&x.code==='A230H')&&!box.value.trim();
 $('otherAssetsReset').hidden=!explanationEdited||!otherTitles;
 $('differenceBox').className=r.count?(r.difference===0?'in-balance':'out-of-balance'):'';
 const messages=[...r.issues.filter(s=>!s.startsWith('Review the NMLS classification')),...(unclassified?[unclassified+' account'+(unclassified===1?' needs':'s need')+' an NMLS field. '+(unclassified===1?'It is':'They are')+' highlighted below.']:[]),...definitionIssues(r.groups,{otherAssetsExplanation:$('otherAssetsExplanation').value}).map(s=>s.startsWith('FV7: complete the A230J')?'Enter the explanation of Other Assets (A230J) in the box below. NMLS requires it when Other Assets is 5% or more of total assets.':s)];
 const rounding=r.warnings.filter(s=>s.includes('rounding in a whole-dollar statement')),notes=[...r.warnings.filter(s=>!rounding.includes(s)),...(rounding.length?['The statement’s printed totals are off by a dollar or two from the sum of its own lines (rounding in the source). The detail lines are used.']:[])];
 $('checks').innerHTML=r.count?`<div class="notice ${messages.length?'':'success'}"><strong>${messages.length?'Review needed':'Balance checks passed'}</strong>${messages.length?'<ul>'+messages.map(s=>'<li>'+escape(s)+'</li>').join('')+'</ul>':'<p>Assets equal liabilities plus equity.</p>'}${notes.length?'<p class="small">Note: '+notes.map(escape).join(' ')+'</p>':''}</div>`:'';
 $('definitionWarnings').textContent=definitionWarnings(r.groups).join(' ');
 $('mapping').innerHTML='<table><thead><tr><th>NMLS field</th><th>Description</th><th>Original</th><th>NMLS whole dollars</th></tr></thead><tbody>'+['Assets','Liabilities','Equity'].map(section=>'<tr class="section-divider '+section.toLowerCase()+'"><th colspan="4">'+section+' <span>Schedule '+(section==='Assets'?'A':'B')+'</span></th></tr>'+orderedReview(r.groups).filter(row=>row.section===section).map(row=>`<tr class="${row.deps?'calculated-row':''}"><td>${row.code}</td><td>${escape(row.label)}${row.deps?' <small>Calculated</small><br><small>'+escape(row.formula)+'</small>':''}</td><td>${money(row.cents)}</td><td>${money(row.whole*100)}</td></tr>`).join('')).join('')+'</tbody></table>';
 return r;
}
function updateRow(e){const tr=e.target.closest('tr'),r=rows.find(r=>r.id===Number(tr?.dataset.id));if(!r)return;const k=e.target.dataset.key;if(!k)return;r[k]=k==='include'?e.target.checked:k==='cents'?amount(e.target.value):e.target.value;resetReview();if(k==='code'){r.remembered=false;rememberAccount($('company').value,$('nmls').value,r.label,r.section,r.code);showMemoryCount();}
 if(k==='section'){r.code=r.section==='Equity'&&$('entityType').value==='llc'?'B340':'';table();}else if(k==='code'||k==='include')table();else checks();}
// Editing an amount keeps focus in the field; net lines refresh through checks().
$('rows').addEventListener('change',updateRow);
$('rows').addEventListener('input',e=>{if(e.target.tagName==='INPUT'&&e.target.type!=='checkbox')updateRow(e);});
$('rows').addEventListener('click',e=>{const button=e.target.closest('button');if(e.target.dataset.remove){rows=rows.filter(r=>r.id!==Number(e.target.dataset.remove));resetReview();table();}});
let dragState=null;
function clearDrag(){dragState=null;document.querySelectorAll('#rows .drop-target,#rows .dragging').forEach(el=>el.classList.remove('drop-target','dragging'));}
$('rows').addEventListener('pointerdown',e=>{const handle=e.target.closest('[data-drag-key]');if(!handle||e.button!==0)return;e.preventDefault();handle.focus();dragState={key:handle.dataset.dragKey,x:e.clientX,y:e.clientY,active:false};handle.setPointerCapture(e.pointerId);});
$('rows').addEventListener('pointermove',e=>{if(!dragState)return;if(Math.hypot(e.clientX-dragState.x,e.clientY-dragState.y)<5&&!dragState.active)return;dragState.active=true;e.preventDefault();document.querySelector('[data-layout-key="'+dragState.key+'"]')?.classList.add('dragging');document.querySelectorAll('#rows .drop-target').forEach(el=>el.classList.remove('drop-target'));const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('#rows tr[data-layout-key]');target?.classList.add('drop-target');if(e.clientY<80)window.scrollBy(0,-25);else if(e.clientY>window.innerHeight-80)window.scrollBy(0,25);});
$('rows').addEventListener('pointerup',e=>{if(!dragState)return;const state=dragState,target=document.elementFromPoint(e.clientX,e.clientY)?.closest('#rows tr[data-layout-key]');clearDrag();if(state.active&&target){const rect=target.getBoundingClientRect();placeBalanceRow(state.key,target.dataset.layoutKey,e.clientY>rect.top+rect.height/2);}});
$('rows').addEventListener('pointercancel',clearDrag);
$('rows').addEventListener('keydown',e=>{if(e.key==='Escape')clearDrag();});
$('restoreOrder').onclick=()=>{sectionOrder={};table();$('moveStatus').textContent='NMLS filing order restored.';};
$('add').onclick=()=>{rows.push({id:Math.max(0,...rows.map(r=>r.id))+1,label:'New account',cents:0,section:'Assets',code:'',include:true,source:'Manual'});resetReview();table();};
let lastRead={unread:[],matched:0,ocr:false,loaded:false};
// Choices made for this client before are applied to accounts with the same name.
function applyMemory(){const saved=recall($('company').value,$('nmls').value).bs,allowed=entityEquity();for(const r of rows){const m=saved[memoryKey(r.label)];if(!m||!fields[m.code]||fields[m.code][1]!==m.section)continue;if(m.section==='Equity'&&allowed&&!allowed.includes(m.code))continue;r.section=m.section;r.code=m.code;r.remembered=true;}}
function showMemoryCount(){const n=savedCount($('company').value,$('nmls').value);$('memoryStatus').textContent=n?plural(n,'saved choice')+' for this client.':'';$('forgetClient').hidden=!n;}
function loadLines(lines,sheetName='',{forced=false}={}){
 let source=balanceSheetSource(lines,{sheetName});
 // A page the user picked is read even when it carries no recognizable balance sheet title.
 if(forced&&!source.matched)source={lines:[{text:'Balance Sheet',source:'Selected page'},...lines],excluded:[],supplements:[],matched:1};
 sectionOrder={};
 const result=parseLines(source.lines,{supplements:source.supplements.map(selectAmounts),entity:$('entityType').value});rows=result.rows;controls=result.controls;importNotes=[];lastRead={unread:result.unread||[],matched:source.matched,ocr:lines.some(l=>l.ocr),loaded:true};applyMemory();
 $('importNotes').hidden=!importNotes.length;$('importNotes').textContent=importNotes.join(' ');resetReview();table();
}
$('parse').onclick=()=>{rawLines=$('raw').value.split('\n').map((text,i)=>({text,source:'Edited line '+(i+1)}));loadLines(rawLines);};
function selectAmounts(lines){const v=$('amountColumn').value;return selectAmountsByPage(lines,v==='auto'?undefined:Number(v));}
// Offer a column choice when the balance sheet shows more than one amount per account.
// The worksheet and amount-column choices appear only when there is a real choice:
// an Excel file with several sheets, or a statement with several amount columns.
function showImportChoices(){$('bsPageBox').hidden=!!workbook||$('bsPage').querySelectorAll('input').length<2;$('sheet').closest('label').hidden=!workbook||$('sheet').options.length<2;$('amountColumn').closest('label').hidden=$('amountColumn').disabled;}
function showAmountColumns(lines){
 const source=balanceSheetSource(lines).lines,info=amountColumns(source.length?source:lines);
 $('amountColumn').innerHTML='<option value="auto">Automatic — '+(info.count>1?(info.index>=0?'latest period ('+escape(info.labels[info.index])+')':'Total / rightmost column'):'single amount column')+'</option>'+(info.count>1?Array.from({length:info.count},(_,i)=>'<option value="'+i+'">Column '+(i+1)+(info.labels[i]?' — '+escape(info.labels[i]):'')+'</option>').join(''):'');
 $('amountColumn').disabled=info.count<2;showImportChoices();
}
$('amountColumn').onchange=()=>{try{if(workbook)loadLines(selectAmounts(rawLines),$('sheet').value);else if(rawLines.length)importPdfLines();}catch(e){status(e.message);}};

function importPdfLines(){const pages=chosenPages($('bsPage')),selected=selectAmounts(onlyPages(rawLines,pages));$('raw').value=selected.map(l=>l.text).join('\n');loadLines(selected,'',{forced:pages!==null});if(pages!==null)status(pages.length?`${plural(rows.filter(r=>r.include).length,'detail line')} read from ${pagePhrase(pages)} of ${fileName} only.`:'Tick at least one page to read.');}
$('bsPage').onchange=()=>{try{showAmountColumns(onlyPages(rawLines,chosenPages($('bsPage'))));importPdfLines();if(chosenPages($('bsPage'))===null)status(`${plural(rows.filter(r=>r.include).length,'detail line')} extracted from ${fileName}. Review every extracted line.`);}catch(e){status(e.message);}};
async function pdfLines(file,progress=status,options={}){
 const doc=await pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 let lines=[],worker;
 try{
 for(let p=1;p<=doc.numPages;p++){
  progress(`Reading PDF page ${p} of ${doc.numPages}…`);const page=await doc.getPage(p),content=await page.getTextContent();let pageLines=[];
  const entries=content.items.filter(i=>i.str?.trim()).map(i=>({text:i.str,x:i.transform[4],y:i.transform[5],width:i.width||0})).sort((a,b)=>b.y-a.y||a.x-b.x);const groups=[];
  for(const item of entries){let g=groups.find(g=>Math.abs(g.y-item.y)<3);if(!g){g={y:item.y,items:[]};groups.push(g);}g.items.push(item);}
  const totalHeader=entries.find(i=>/^(grand\s+)?total$/i.test(i.text.trim()))||(options.mode==='expenses'?entries.find(i=>i.x>page.view[2]*.45&&/^(?:expenses?|amount)$/i.test(i.text.trim())):null);
  const percentHeader=entries.find(i=>/^(?:percent|%)$/i.test(i.text.trim())&&i.x>page.view[2]*.5);
  pageLines=groups.sort((a,b)=>b.y-a.y).map(g=>{
   const items=g.items.sort((a,b)=>a.x-b.x);
   if(percentHeader&&items.some(i=>amount(i.text)!==null&&i.x+i.width<percentHeader.x+percentHeader.width-10)){
    return items.filter(i=>i.x+i.width<percentHeader.x+percentHeader.width-10).map(i=>i.text).join('  ');
   }
   if(options.mode==='expenses'&&items.some(i=>i.x>page.view[2]*.45&&/^expenses?$/i.test(i.text.trim())))return 'Expenses';
   const numeric=items.filter(i=>amount(i.text)!==null);
   if(totalHeader&&numeric.length>1){const anchor=totalHeader.x+totalHeader.width;const selected=numeric.reduce((best,i)=>Math.abs(i.x+i.width-anchor)<Math.abs(best.x+best.width-anchor)?i:best);return items.filter(i=>i.x<numeric[0].x).map(i=>i.text).join('  ')+'  '+selected.text;}
   return items.map(i=>i.text).join('  ');
  });
  let ocr=false;
  if(needsOcr(pageLines)){ocr=true;
   progress(`Recognizing scanned text on page ${p} of ${doc.numPages}…`);
   if(!worker)worker=await Tesseract.createWorker('eng',1,{workerPath:new URL('./vendor/worker.min.js',import.meta.url).href,corePath:new URL('./vendor/ocr-core',import.meta.url).href,langPath:new URL('./vendor',import.meta.url).href,gzip:false,logger:m=>{if(m.status==='recognizing text')progress(`OCR page ${p}: ${Math.round(m.progress*100)}%`);}});
   const viewport=page.getViewport({scale:2}),canvas=document.createElement('canvas');canvas.width=viewport.width;canvas.height=viewport.height;await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
   const {data}=await worker.recognize(canvas);pageLines=data.text.split('\n');
  }
  pageLines.forEach((text,i)=>lines.push({text,source:`Page ${p}, line ${i+1}`,page:p,...(ocr?{ocr:true}:{})}));
  page.cleanup();
 }
 }finally{if(worker)await worker.terminate();await doc.destroy();}
 return lines;
}
function excelLines(){
 if(!workbook)return;const sheet=workbook.Sheets[$('sheet').value];if(!sheet)return;
 const titleCells=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''}).flat().map(v=>({text:String(v)}));
 if(!balanceSheetSource(titleCells,{sheetName:$('sheet').value}).matched){rows=[];controls={};rawLines=[];$('raw').value='';resetReview();table();throw Error('Select a worksheet that contains a balance sheet heading or Assets, Liabilities and Equity sections.');}
 const data=XLSX.utils.sheet_to_json(sheet,{defval:''});
 if(data.length&&Object.hasOwn(data[0],'NMLS Field')&&Object.hasOwn(data[0],'Amount')){
  sectionOrder={};rows=data.map((r,i)=>({id:i+1,code:String(r['NMLS Field']).trim(),label:String(r.Description||r['NMLS Field']),cents:amount(r.Amount),section:fields[String(r['NMLS Field']).trim()]?.[1]||'',include:true,source:$('sheet').value+' row '+(i+2)}));
  controls={};const first=data[0];if(first['Company Name'])$('company').value=String(first['Company Name']);if(first['NMLS ID'])$('nmls').value=String(first['NMLS ID']);if(/^\d{4}-\d{2}-\d{2}$/.test(String(first['As Of Date']))){$('date').value=first['As Of Date'];$('reportYear').value=String(first['As Of Date']).slice(0,4);$('xmlPeriod').value='MCRQ'+Math.ceil(Number(String(first['As Of Date']).slice(5,7))/3);}
  $('raw').value='';rawLines=[];resetReview();table();return;
 }
 const range=XLSX.utils.decode_range(sheet['!ref']||'A1');if(range.e.r>100000||range.e.c>1000)throw Error('Worksheet range is too large. Use a balance-sheet-only worksheet.');
 let totalColumn=null;
 for(let r=range.s.r;r<=Math.min(range.e.r,range.s.r+20);r++)for(let c=range.s.c;c<=range.e.c;c++){const cell=sheet[XLSX.utils.encode_cell({r,c})];if(typeof cell?.v==='string'&&/^(grand\s+)?total$/i.test(cell.v.trim())){totalColumn=c;break;}if(totalColumn!==null)break;}
 rawLines=[];
 for(let r=range.s.r;r<=range.e.r;r++){
  const cells=[];for(let c=range.s.c;c<=range.e.c;c++){const cell=sheet[XLSX.utils.encode_cell({r,c})];if(cell&&cell.v!==undefined)cells.push({v:cell.v,c});}
  const values=cells.filter(c=>typeof c.v==='number'),labels=cells.filter(c=>typeof c.v!=='number').map(c=>String(c.v));
  let text=labels.join('  ');if(totalColumn!==null){const n=amount(sheet[XLSX.utils.encode_cell({r,c:totalColumn})]?.v);if(n!==null)text+='  $'+(n/100).toFixed(2);}else text+=values.map(v=>'  $'+v.v.toFixed(2)).join('');
  if(text)rawLines.push({text,source:$('sheet').value+' row '+(r+1)});
 }
 showAmountColumns(rawLines);const chosen=selectAmounts(rawLines);$('raw').value=chosen.map(l=>l.text).join('\n');loadLines(chosen,$('sheet').value);
}
$('sheet').onchange=()=>{try{excelLines();}catch(e){status(e.message);}};

$('file').onchange=async()=>{
 const file=$('file').files[0];if(!file)return;if(file.size>40*1024*1024){status('Please upload a file under 40 MB.');return;}
 setBusy(true);resetReview();sectionOrder={};rows=[];controls={};explanationEdited=false;lastRead={unread:[],matched:0,ocr:false,loaded:false};table();workbook=null;fileName=file.name;$('bsPage').innerHTML='';status('Reading '+file.name+'…');
 try{
  if(/\.pdf$/i.test(file.name)){rawLines=await pdfLines(file);$('bsPage').innerHTML=pageChecks(rawLines,escape,tidyLabel).html;showAmountColumns(rawLines);importPdfLines();$('sheet').innerHTML='<option>PDF document</option>';}
  else if(/\.(xlsx|xls|csv)$/i.test(file.name)){workbook=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:false,raw:/\.csv$/i.test(file.name)});$('sheet').innerHTML=workbook.SheetNames.map(s=>`<option>${escape(s)}</option>`).join('');const match=workbook.SheetNames.find(s=>isBalanceSheetName(s));if(match)$('sheet').value=match;excelLines();}
  else throw Error('Choose PDF, XLSX, XLS, or CSV.');
  if(!$('company').value){const first=rawLines.find(l=>l.text.trim());if(first&&!/assets|balance sheet/i.test(first.text)&&first.text.length<130){$('company').value=tidyLabel(first.text.trim());applyMemory();table();}}
  // When the business type has not been chosen, take it from the company name if the name says it.
  if(!$('entityType').value){const name=$('company').value,guess=/\bL\.?L\.?C\b\.?/i.test(name)?'llc':/\b(?:inc|incorporated|corp|corporation)\b\.?/i.test(name)?'corporation':'';if(guess){$('entityType').value=guess;applyEntity();entityNote=' Business type set to '+(guess==='llc'?'LLC':'Corporation')+' from the company name; change it in Client & reporting details if that is wrong.';}}
  status(`${plural(rows.filter(r=>r.include).length,'detail line')} extracted from ${file.name}. Review every extracted line.`+entityNote);entityNote='';
 }catch(e){status('Unable to import: '+String(e.message).replace(/\.$/,'')+'. You can paste text or add lines manually.');}
 finally{setBusy(false);showImportChoices();}
};
table();
// The reporting year decides the NMLS form version: 2024 and 2025 are filed on Form
// Version 6, 2026 onward on Form Version 7. The note, the definitions links and the
// Schedule O lines follow it.
function renderGuidance(version){$('expenseGuidance').innerHTML='<ul>'+['C210','C220','C230','C240','C770','D010','D020','D030','D040','D050','D060','D110','D150','D160','D200','D210','D220','D230','D280','C150','D310','D510'].map(c=>'<li><a target="_blank" rel="noopener" href="'+sourceLink(c,version)+'">'+c+'</a> — '+escape(guide(c))+'</li>').join('')+'</ul>';}
function showFormVersion(){const year=$('reportYear').value,version=formVersion(year);
 $('formVersionNote').textContent=version?'Form Version '+version+(version===6?' (2024 and 2025 periods).':' (2026 periods onward).'):/^\d{4}$/.test(year)?'Years before 2024 are not supported.':'';
 $('formVersionNote').classList.toggle('warn',!version&&/^\d{4}$/.test(year));
 const link=$('definitionsLink');link.href=version===6?definitionsUrlV6:definitionsUrl;link.textContent='NMLS FV'+(version||7)+' field definitions';renderGuidance(version||7);}
function updateReportingDate(){$('date').value=reportingDate($('reportYear').value,$('xmlPeriod').value);showFormVersion();resetReview();}
$('xmlPeriod').addEventListener('change',updateReportingDate);
$('reportYear').addEventListener('input',updateReportingDate);
updateReportingDate();

const allocator=mountAllocator({getBalance:()=>({...reconcile(rows,controls),sources:rows.filter(r=>r.include).reduce((m,r)=>{m[r.code]=m[r.code]?m[r.code]+'; '+r.source:r.source;return m;},{})}),readPdf:pdfLines,getSource:()=>({lines:selectAmounts(rawLines),name:fileName}),getMeta:()=>({company:$('company').value.trim(),nmls:$('nmls').value.trim(),date:$('date').value}),onChange:resetReview});

// Equity rollforward (Schedule B-350R): beginning equity is typed in; net income comes from
// Schedules C & D; ending equity from the balance sheet; B350N is what remains.
let lastRollforward={begin:null,net:null,adjust:null,ending:null},lastTies=[null,null,null];
function renderRollforward(){
 const begin=$('beginEquity').value.trim()?amount($('beginEquity').value):null,ending=rows.some(r=>r.include&&r.section==='Equity')?reconcile(rows,controls).totals.Equity:null;
 let net=null;try{net=allocator.getNet();}catch{}
 const signed=v=>v<0?'('+money(-v)+')':money(v);
 const adjust=begin!==null&&ending!==null&&net!==null?ending-begin-net:null;lastRollforward={begin,net,adjust,ending};
 const row=(code,name,value,from,cls='')=>'<tr class="'+cls+'"><td>'+code+'</td><td>'+name+'<br><small>'+from+'</small></td><td>'+(value===null?'—':money(value))+'</td></tr>';
 $('rollforwardTable').innerHTML='<table><thead><tr><th>NMLS line</th><th>What goes there</th><th>Amount</th></tr></thead><tbody>'
  +row('B350A','Balance at beginning of period',begin,begin===null?'Type it in the box above. It is the Total Equity (B350) from the prior period’s filing.':'The amount you typed above. It should equal Total Equity (B350) on the prior period’s filing.')
  +row('B350B','Net income / (loss)',net,net===null?'Comes from the Schedules C &amp; D section once income and expenses are in. NMLS requires it to equal D600.':'Net income from the Schedules C &amp; D section above. NMLS requires it to equal D600.')
  +row('B350N','Equity adjustments',adjust,adjust===null?'Worked out once the beginning balance, net income and the balance sheet’s equity are all in.':'Ending equity minus the beginning balance minus net income: '+escape(signed(ending)+' − '+signed(begin)+' − '+signed(net))+'. This covers every change in equity that is not net income, such as money the owners put in or took out.')
  +row('B350T','Balance at end of period',ending,ending===null?'Total equity from the balance sheet review.':'Total equity from the balance sheet review above. NMLS adds this up itself and checks that it equals Total Equity (B350).','calculated-row')
  +'</tbody></table>';
}
$('beginEquity').addEventListener('input',()=>{renderRollforward();resetReview();});
// Rounding checks: the three ties NMLS flags when whole-dollar amounts are a dollar or two
// off. Each shows both sides, whether they tie, and which line to move by how much. The
// change is made only when the user clicks the button.
const ROUNDING_LIMIT=1000; // differences above $10 are not rounding
let roundingFixes=[];
function renderRoundingChecks(){
 roundingFixes=[];lastTies=[null,null,null];const out=[],r=reconcile(rows,controls);let lines=[],figures={},report=null;try{lines=allocator.getLines();figures=allocator.getFigures();report=allocator.getReport();}catch{}
 const tick=ok=>'<span class="check-status '+(ok?'ok':'off')+'">'+(ok?'Ties':'Does not tie')+'</span>',dollars=d=>money(Math.abs(d)),fixButton=(label,apply)=>{roundingFixes.push(apply);return ' <button type="button" class="secondary fix-button" data-fix="'+(roundingFixes.length-1)+'">'+label+'</button>';};
 const block=(title,formula,status,body)=>'<div class="rounding-check"><h3>'+title+'</h3><p class="formula">'+formula+'</p>'+status+(body?'<p>'+body+'</p>':'')+'</div>';
 const pending=text=>'<span class="check-status wait">'+text+'</span>';
 // 1. D310 = C160 + D180 + D300 + D440
 if(!lines.length)out.push(block('1. Total expenses','D310 = C160 + D180 + D300 + D440',pending('Waiting for the expense list'),''));
 else{const part=c=>report.calculated.find(x=>x.code===c)?.cents||0,parts=['C160','D180','D300','D440'].map(part),sum=parts.reduce((a,b)=>a+b,0),adj=['D520','D540','D560'],all=lines.filter(l=>!adj.includes(l.field)).reduce((t,l)=>t+l.cents,0),unassigned=lines.filter(l=>!l.field);
  lastTies[0]=all===sum;out.push(block('1. Total expenses','D310 = C160 + D180 + D300 + D440<br>'+escape(money(all)+' = '+parts.map(money).join(' + ')+' ('+money(sum)+')'),tick(all===sum),all===sum?'':unassigned.length?plural(unassigned.length,'expense line')+' totalling '+escape(money(unassigned.reduce((t,l)=>t+l.cents,0)))+' '+(unassigned.length===1?'has':'have')+' no NMLS field yet: '+escape(unassigned.map(l=>l.label).join(', '))+'. Assign '+(unassigned.length===1?'it':'them')+' in the Schedules C &amp; D review and this will tie.':'The expense list and the NMLS subtotals differ by '+escape(dollars(all-sum))+'. Check the field on each expense line.'));}
 // 2. D510 = C800 − D310, against the P&L's net income
 const net=(()=>{try{return allocator.getNet();}catch{return null;}})();
 if(net===null||!Number.isSafeInteger(figures.reportedNet))out.push(block('2. Net income','D510 = C800 − D310, and it must match the P&amp;L’s net income',pending('Waiting for income, expenses and the P&amp;L’s net income'),''));
 else{const diff=net-figures.reportedNet,adj=['D520','D540','D560'],pool=lines.filter(l=>!adj.includes(l.field)&&l.cents>Math.abs(diff)),target=([pool.filter(l=>l.field==='D280'),pool.filter(l=>l.category==='I'),pool].find(g=>g.length)||[]).sort((a,b)=>b.cents-a.cents)[0];
  let body='';if(diff&&Math.abs(diff)<=ROUNDING_LIMIT&&target)body='Recommendation: '+(diff>0?'add ':'take ')+escape(dollars(diff))+(diff>0?' to “':' off “')+escape(target.label)+'” ('+escape(money(target.cents))+(target.field?', '+target.field:'')+'), making it '+escape(money(target.cents+diff))+'. '+(target.field==='D280'?'It is an Other expenses line, the usual place for a rounding dollar.':'There is no Other expenses (D280) line, so this is the largest suitable line.')+fixButton('Make this change',()=>allocator.adjustLine(target.id,diff));
  else if(diff)body='The difference is '+escape(dollars(diff))+', which is too large to be rounding. Look for an expense that is missing, counted twice or misread.';
  lastTies[1]=diff===0;out.push(block('2. Net income','D510 = C800 − D310, and it must match the P&amp;L’s net income<br>'+escape(money(figures.gross)+' − '+money(figures.gross-net)+' = '+money(net)+'; the P&L shows '+money(figures.reportedNet)),tick(diff===0),body));}
 // 3. A240 = B220 + B350
 if(!r.count)out.push(block('3. Balance sheet','A240 = B220 + B350',pending('Waiting for the balance sheet'),''));
 else{const d=r.difference,t=r.totals,included=rows.filter(x=>x.include&&Number.isSafeInteger(x.cents));let body='';
  if(d&&Math.abs(d)<=ROUNDING_LIMIT){
   // The section whose lines no longer add to the statement's own printed total is where the dollar drifted.
   const drift={Assets:controls.assets===undefined?null:t.Assets-controls.assets,Liabilities:controls.liabilities===undefined?null:t.Liabilities-controls.liabilities,Equity:controls.equity===undefined?null:t.Equity-controls.equity};
   const section=drift.Assets===d?'Assets':drift.Liabilities===-d?'Liabilities':drift.Equity===-d?'Equity':'Equity',pointed=drift[section]===(section==='Assets'?d:-d),delta=section==='Assets'?-d:d;
   const prefer={Assets:['A230H'],Liabilities:['B120','B100'],Equity:['B280','B340']}[section],pool=included.filter(x=>x.section===section&&Math.abs(x.cents)>Math.abs(d)),target=([pool.filter(x=>prefer.includes(x.code)),pool].find(g=>g.length)||[]).sort((a,b)=>Math.abs(b.cents)-Math.abs(a.cents))[0];
   if(target)body='Recommendation: '+(delta>0?'add ':'take ')+escape(dollars(delta))+(delta>0?' to “':' off “')+escape(target.label)+'” ('+escape(money(target.cents))+(target.code?', '+target.code:'')+'), making it '+escape(money(target.cents+delta))+'. '+(pointed?section+' no longer add up to the total printed on the statement, so the rounding dollar is in that section.':'The statement’s printed totals do not point to one section, so this uses the main equity line.')+fixButton('Make this change',()=>{target.cents+=delta;resetReview();table();});
  }else if(d)body='The difference is '+escape(dollars(d))+', which is too large to be rounding. Look for an account that is missing, unticked or in the wrong section.';
  lastTies[2]=d===0;out.push(block('3. Balance sheet','A240 = B220 + B350<br>'+escape(money(t.Assets)+' = '+money(t.Liabilities)+' + '+money(t.Equity)+' ('+money(t.Liabilities+t.Equity)+')'),tick(d===0),body));}
 $('roundingList').innerHTML=out.join('');
}
$('roundingList').addEventListener('click',e=>{const i=e.target.dataset?.fix;if(i!==undefined&&roundingFixes[Number(i)]){roundingFixes[Number(i)]();setTimeout(renderRoundingChecks,0);}});
document.addEventListener('financialDataChanged',()=>setTimeout(renderRoundingChecks,0));
document.addEventListener('financialDataChanged',()=>setTimeout(renderRollforward,0));
$('otherAssetsExplanation').addEventListener('input',()=>{explanationEdited=true;resetReview();checks();});
$('otherAssetsReset').onclick=()=>{explanationEdited=false;resetReview();checks();};
mountCombined(()=>({rollforward:(renderRollforward(),{begin:lastRollforward.begin,net:lastRollforward.net,adjust:lastRollforward.adjust}),otherAssetsExplanation:$('otherAssetsExplanation').value.trim(),company:$('company').value.trim(),nmls:$('nmls').value.trim(),date:$('date').value,period:$('xmlPeriod').value}),()=>{const result=checks();if(!result.count)throw Error('Review and include the balance sheet accounts in the Schedules A & B review first.');return {...result,meta:{company:$('company').value.trim(),nmls:$('nmls').value.trim(),date:$('date').value}};},()=>allocator.getReport());

renderRollforward();
renderRoundingChecks();
showMemoryCount();

// ---- Drag and drop: a file dropped on an upload box is handed to that box's file input,
// so it is read exactly as if it had been chosen with the button. ----
function dropFile(input,files){
 const allowed=input.accept.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean),list=[...files];
 const file=list.find(f=>allowed.some(ext=>f.name.toLowerCase().endsWith(ext)));
 if(!file)return list.length?'That file type cannot be read here. Use '+allowed.join(', ').replace(/, ([^,]*)$/,' or $1')+'.':'';
 const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
 return list.length>1?'Several files were dropped. Only '+file.name+' was read.':'';
}
document.querySelectorAll('label.upload').forEach(box=>{
 const input=box.querySelector('input[type=file]'),note=document.createElement('small');note.className='drop-note';note.setAttribute('role','status');box.append(note);
 let depth=0;const lit=on=>box.classList.toggle('dragging',on);
 box.addEventListener('dragenter',e=>{e.preventDefault();depth++;lit(true);});
 box.addEventListener('dragover',e=>{e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect=input.disabled?'none':'copy';});
 box.addEventListener('dragleave',()=>{depth=Math.max(0,depth-1);if(!depth)lit(false);});
 box.addEventListener('drop',e=>{e.preventDefault();depth=0;lit(false);if(input.disabled){note.textContent='Wait for the current file to finish reading.';return;}note.textContent=dropFile(input,e.dataTransfer?.files||[]);});
 input.addEventListener('change',()=>{if(document.activeElement===input)note.textContent='';});
});
// A file dropped anywhere else would make the browser open it and leave the page, losing the work in progress.
['dragover','drop'].forEach(type=>window.addEventListener(type,e=>{if(e.dataTransfer&&[...e.dataTransfer.types].includes('Files'))e.preventDefault();}));

// ---- Initial checks. Both statements can be added in step 1; before any other work the
// app checks (1) that they cover the right dates for the reporting period and (2) that the
// P&L's net income agrees with the balance sheet's. Each failure is its own "contact the
// client" alert. Neither blocks the download. ----
function netIncomeState(){
 const bs=balanceSheetNetIncome(rows);let pl=null;try{pl=allocator.getFigures().reportedNet;}catch{}
 const hasBs=rows.some(r=>r.include),hasPl=Number.isSafeInteger(pl);
 if(!hasBs||!hasPl)return {state:'waiting',hasBs,hasPl,pl,bs};
 if(!bs)return {state:'none',pl,bs,hasBs,hasPl};
 const diff=pl-bs.cents,line=bs.labels.length>1?'lines “'+bs.labels.join('”, “')+'”':'line “'+bs.labels[0]+'”';
 return {state:Math.abs(diff)<=100?'ok':'wrong',pl,bs,diff,line,hasBs,hasPl};
}
function datesState(){let plLines=[];try{plLines=allocator.getSourceLines();}catch{}return {...dateChecks($('reportYear').value,$('xmlPeriod').value,rawLines,plLines),hasBs:rawLines.length>0,hasPl:plLines.length>0};}
const range=p=>p.start&&p.end?longDate(p.start)+' to '+longDate(p.end):p.end?'a period ending '+longDate(p.end):'a period starting '+longDate(p.start);
// The date alert, or '' when the dates are right or could not be read.
function dateAlertHtml(d,which){
 const lines=[];
 if(which!=='pl'&&d.balanceSheet.state==='wrong')lines.push('The balance sheet is dated '+escape(longDate(d.balanceSheet.found.asOf))+'. For '+escape(d.expected.label)+' it should be dated '+escape(longDate(d.expected.end))+'.');
 if(which!=='bs'&&d.profitLoss.state==='wrong')lines.push('The P&amp;L covers '+escape(range(d.profitLoss.found))+'. For '+escape(d.expected.label)+' it should cover '+escape(longDate(d.expected.start))+' to '+escape(longDate(d.expected.end))+(d.expected.quarter?', that quarter only':', the full year')+'.');
 return lines.length?'<div class="net-check alert" role="alert"><strong>Contact the client: the statements do not cover the right dates.</strong>'+lines.map(l=>'<span>'+l+'</span>').join('')+'<span>Check the reporting year and period in step 1 first. If they are right, ask the client for statements covering these dates.</span></div>':'';
}
function netAlertHtml(n,d){
 const partYear=d.expected&&d.expected.quarter>1;
 return '<div class="net-check alert" role="alert"><strong>Contact the client: net income does not match.</strong><span>The P&amp;L shows net income of '+escape(usd(n.pl))+'. The balance sheet '+escape(n.line)+' shows '+escape(usd(n.bs.cents))+'. The difference is '+escape(usd(Math.abs(n.diff)))+'.</span>'+(partYear?'<span>A balance sheet usually shows net income for the year to date, while a P&amp;L for one quarter shows that quarter only, so the two can differ for this period. Confirm with the client which the balance sheet figure is.</span>':'<span>The two statements should agree for the same period. Ask the client which figure is right before filing.</span>')+'</div>';
}
function renderNetIncomeCheck(){
 const box=$('netIncomeCheck'),n=netIncomeState(),d=datesState();
 for(const [id,which] of [['dateAlert2','bs'],['dateAlert3','pl']]){const html=dateAlertHtml(d,which);$(id).innerHTML=html;$(id).hidden=!html;}
 box.className='net-check';box.setAttribute('role','status');
 if(!n.hasBs&&!n.hasPl){box.hidden=true;box.innerHTML='';}
 else{box.hidden=false;
  if(n.state==='waiting')box.innerHTML='<strong>Net income check.</strong> Waiting for '+(!n.hasBs?'the balance sheet (step 2)':'the net income from the P&amp;L')+'.';
  else if(n.state==='none')box.innerHTML='<strong>Net income check.</strong> The balance sheet has no net income line in its equity section, so it cannot be compared with the P&amp;L’s '+escape(usd(n.pl))+'.';
  else if(n.state==='ok'){box.classList.add('ok');box.innerHTML='<strong>Net income matches.</strong> The P&amp;L shows '+escape(usd(n.pl))+' and the balance sheet '+escape(n.line)+' shows '+escape(usd(n.bs.cents))+(n.diff?' (a $1 rounding difference)':'')+'.';}
  else{box.className='';box.removeAttribute('role');box.innerHTML=netAlertHtml(n,d);}
 }
 renderInitialChecks(n,d);
}
// The step 1 panel: alerts first, then one line per check.
function renderInitialChecks(n=netIncomeState(),d=datesState()){
 const panel=$('initialChecks');if(!d.hasBs&&!d.hasPl&&!n.hasBs){panel.hidden=true;panel.innerHTML='';return;}
 let lineCount=0,gross=null;try{lineCount=allocator.getLines().length;gross=allocator.getFigures().gross;}catch{}
 const item=(state,title,text)=>'<li class="check-'+state+'"><b>'+({ok:'OK',wrong:'Contact client',wait:'Waiting',info:'Note'}[state])+'</b><span><strong>'+title+'</strong> '+text+'</span></li>',bsCount=rows.filter(r=>r.include).length,r=reconcile(rows,controls);
 const items=[
  item(bsCount?'ok':'wait','Balance sheet file.',bsCount?escape(plural(bsCount,'line'))+' read from '+escape(fileName||'the pasted text')+'.':d.hasBs?'No balance sheet lines were found in '+escape(fileName)+'. Open step 2 to see why.':'Not added yet.'),
  item(lineCount?'ok':'wait','P&amp;L file.',lineCount?escape(plural(lineCount,'expense line'))+' read'+(Number.isSafeInteger(gross)?', total income '+escape(usd(gross)):'')+'.':d.hasPl&&d.hasBs?'No P&amp;L was found in the balance sheet file. Add the P&amp;L file above.':'Not added yet.'),
  !d.hasBs?item('wait','Balance sheet date.','Waiting for the balance sheet.'):d.balanceSheet.state==='ok'?item('ok','Balance sheet date.','Dated '+escape(longDate(d.balanceSheet.found.asOf))+', the last day of '+escape(d.expected.label)+'.'):d.balanceSheet.state==='wrong'?item('wrong','Balance sheet date.','Dated '+escape(longDate(d.balanceSheet.found.asOf))+'; it should be '+escape(longDate(d.expected.end))+'.'):item('info','Balance sheet date.',d.expected?'The date could not be read from the statement. Check that it is dated '+escape(longDate(d.expected.end))+'.':'Choose the reporting year and period above.'),
  !d.hasPl?item('wait','P&amp;L dates.','Waiting for the P&amp;L.'):d.profitLoss.state==='ok'?item('ok','P&amp;L dates.','Covers '+escape(range(d.profitLoss.found))+'.'):d.profitLoss.state==='wrong'?item('wrong','P&amp;L dates.','Covers '+escape(range(d.profitLoss.found))+'; it should cover '+escape(longDate(d.expected.start))+' to '+escape(longDate(d.expected.end))+'.'):item('info','P&amp;L dates.',d.expected?'The dates could not be read from the statement. Check that it covers '+escape(longDate(d.expected.start))+' to '+escape(longDate(d.expected.end))+'.':'Choose the reporting year and period above.'),
  n.state==='waiting'?item('wait','Net income.','Waiting for '+(!n.hasBs?'the balance sheet':'the P&amp;L’s net income')+'.'):n.state==='none'?item('info','Net income.','The balance sheet has no net income line, so it cannot be compared with the P&amp;L’s '+escape(usd(n.pl))+'.'):n.state==='ok'?item('ok','Net income.','The P&amp;L and the balance sheet both show '+escape(usd(n.bs.cents))+(n.diff?' (within $1)':'')+'.'):item('wrong','Net income.','The P&amp;L shows '+escape(usd(n.pl))+' and the balance sheet shows '+escape(usd(n.bs.cents))+'.'),
  !bsCount?'':r.difference===0?item('ok','Balance sheet balances.','Assets equal liabilities plus equity.'):item('info','Balance sheet balances.','Not yet: the difference is '+escape(usd(r.difference))+'. This is worked through in step 2 and is not a client question until then.'),
 ];
 panel.hidden=false;
 panel.innerHTML=dateAlertHtml(d,'both')+(n.state==='wrong'?netAlertHtml(n,d):'')+'<h3>Initial checks</h3><ul class="check-list">'+items.join('')+'</ul>';
}
document.addEventListener('financialDataChanged',()=>setTimeout(renderNetIncomeCheck,0));
['scheduleNet','reportYear','xmlPeriod'].forEach(id=>['input','change'].forEach(type=>$(id).addEventListener(type,()=>setTimeout(renderNetIncomeCheck,20))));
setTimeout(renderNetIncomeCheck,0);

// ---- Statements intake (step 1): each box hands its file to the existing upload in step 2
// or step 3, so the file is read exactly as before. The balance sheet is read first because
// the P&L uses the company name it supplies. With no separate P&L file, the P&L is read
// from the balance sheet file. ----
function handFile(input,file){const t=new DataTransfer();t.items.add(file);input.files=t.files;input.dispatchEvent(new Event('change',{bubbles:true}));}
const whenIdle=id=>new Promise(done=>{const tick=()=>$(id).disabled?setTimeout(tick,150):done();setTimeout(tick,250);});
let intakeQueue=Promise.resolve();const intakeSay=text=>{$('intakeStatus').textContent=text;};
async function intakeProfitLoss(){const pl=$('intakePl').files[0];if(pl){intakeSay('Reading the P&L…');handFile($('expenseFile'),pl);}else{if(!rawLines.length)return;intakeSay('Looking for the P&L in the balance sheet file…');$('useStatement').click();}await whenIdle('expenseFile');}
$('intakeBs').addEventListener('change',()=>{const file=$('intakeBs').files[0];if(!file)return;intakeQueue=intakeQueue.then(async()=>{intakeSay('Reading the balance sheet…');handFile($('file'),file);await whenIdle('file');await intakeProfitLoss();intakeSay('Both statements were read. Review the initial checks, then continue to step 2.');renderNetIncomeCheck();}).catch(e=>intakeSay(String(e.message||e)));});
$('intakePl').addEventListener('change',()=>{if(!$('intakePl').files[0])return;intakeQueue=intakeQueue.then(async()=>{await whenIdle('file');await intakeProfitLoss();intakeSay(rawLines.length?'Both statements were read. Review the initial checks, then continue to step 2.':'The P&L was read. Add the balance sheet to finish the initial checks.');renderNetIncomeCheck();}).catch(e=>intakeSay(String(e.message||e)));});

// ---- Billing for SFC-only work (step 5). The fee comes from the client type; the row is
// saved in Airtable only after the server's preview is confirmed. ----
function billingNow(){return sfcBilling({type:$('billingType').value,year:$('reportYear').value,period:$('xmlPeriod').value});}
const billingSender=createBillingSender(()=>{const b=billingNow(),company=$('company').value.trim(),nmls=$('nmls').value.trim();if(!company)throw Error('Enter the company name in step 1.');if(!/^[1-9]\d{0,9}$/.test(nmls))throw Error('Enter the client’s NMLS ID in step 1. Billing matches the client by NMLS ID.');return {company,nmls,type:b.type,year:b.year,period:b.period};});
function renderBilling(){
 billingSender.invalidate();$('billingStatus').textContent='';
 let b;try{b=billingNow();}catch(e){$('billingDetail').hidden=true;$('billingDescription').value='';$('billingSummary').textContent=$('billingType').value?e.message:'Choose the client type to see the fee.';return;}
 $('billingSummary').textContent=b.label+': '+currency(b.total)+'. It will be recorded under the reporting period “'+b.billingPeriod+'”.';$('billingDescription').value=b.description;$('billingDetail').hidden=false;
}
['billingType','reportYear','xmlPeriod','company','nmls'].forEach(id=>['input','change'].forEach(type=>$(id).addEventListener(type,renderBilling)));
$('copyBilling').onclick=async()=>{const text=$('billingDescription').value;if(!text)return;try{await navigator.clipboard.writeText(text);$('billingStatus').textContent='Copied. Paste it into the Airtable description field.';}catch{$('billingDescription').focus();$('billingDescription').select();$('billingStatus').textContent='Press Ctrl+C (or Cmd+C) to copy the selected text.';}};
renderBilling();

// ---- Steps: the page is worked through five steps, each showing where it stands ----
const stepNames=['Client and statements','Balance sheet','Profit and loss','Checks and equity','Enter in NMLS'];
let currentStep=1;
function stepStates(){
 const r=reconcile(rows,controls),meta={company:$('company').value.trim(),date:$('date').value,entity:$('entityType').value};
 let lines=[],figures={},classificationIssues=[];try{lines=allocator.getLines();figures=allocator.getFigures();classificationIssues=allocator.getReport().issues;}catch{}
 const bsIssues=r.count?[...r.issues,...definitionIssues(r.groups,{otherAssetsExplanation:$('otherAssetsExplanation').value})]:[];
 const allowed=entityEquity(),equityOff=rows.some(x=>x.include&&x.section==='Equity'&&x.code&&allowed&&!allowed.includes(x.code));
 const one=!meta.company&&!meta.entity?'todo':meta.company&&meta.date&&meta.entity?'done':'attention';
 const two=!r.count?'todo':bsIssues.length||equityOff||rows.some(x=>x.include&&!x.code)?'attention':'done';
 const three=!lines.length?'todo':Number.isSafeInteger(figures.gross)&&Number.isSafeInteger(figures.reportedNet)&&!classificationIssues.length?'done':'attention';
 const four=lastTies.some(t=>t===false)?'attention':lastTies.some(t=>t===null)?'todo':lastRollforward.begin===null?'attention':'done';
 const five=[one,two,three,four].every(x=>x==='done')?'done':[one,two,three,four].some(x=>x==='attention')?'attention':'todo';
 return [one,two,three,four,five];
}
function stepNote(i,state){
 if(state==='done')return i===4?'Ready':'Done';if(state==='todo')return i>=3&&stepStates().slice(0,i).some(x=>x!=='todo')?'Waiting on earlier steps':'Not started';
 return ['Finish the client details','Needs attention','Review income, classifications and allocations',lastTies.some(t=>t===false)?'A check does not tie':lastTies.some(t=>t===null)?'Waiting on earlier steps':'Enter beginning equity','Earlier steps need attention'][i];
}
function renderSteps(){
 const states=stepStates();
 $('steps').innerHTML=stepNames.map((name,i)=>'<button type="button" class="step '+states[i]+(i+1===currentStep?' current':'')+'" data-go="'+(i+1)+'"'+(i+1===currentStep?' aria-current="step"':'')+'><span class="step-number">'+(i+1)+'</span><span class="step-text"><strong>'+name+'</strong><small>'+stepNote(i,states[i])+'</small></span></button>').join('');
 document.querySelector('main').dataset.current=String(currentStep);
 $('stepBack').hidden=currentStep===1;$('stepNext').hidden=currentStep===stepNames.length;$('newReport').hidden=currentStep!==stepNames.length;$('stepNext').textContent=currentStep<stepNames.length?'Next: '+stepNames[currentStep]:'';
 if(currentStep===5)renderSheet();
}
function goToStep(n){currentStep=Math.min(stepNames.length,Math.max(1,n));renderSteps();window.scrollTo({top:0});
 // Arriving at the last step runs the combined review, so anything blocking the XML shows at once.
 if(currentStep===5&&rows.some(r=>r.include)&&$('combinedXml').disabled&&!$('combinedConfirm').checked)$('reviewCombined').click();}
$('steps').addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)goToStep(Number(b.dataset.go));});
// Starting over clears every figure on screen by loading a fresh page, which opens on step 1.
// Saved clients and remembered choices live in browser storage and are kept.
$('newReport').onclick=()=>{if(!window.confirm('Start a new report? This clears the client details, statements and every figure on screen. Saved clients and remembered choices are kept.'))return;document.querySelectorAll('input,select,textarea').forEach(el=>{if(el.type==='checkbox'||el.type==='radio')el.checked=el.defaultChecked;else if(el.tagName==='SELECT')[...el.options].forEach(o=>o.selected=o.defaultSelected);else el.value=el.defaultValue;});window.scrollTo({top:0});location.replace(location.pathname);};
$('stepBack').onclick=()=>goToStep(currentStep-1);$('stepNext').onclick=()=>goToStep(currentStep+1);
document.addEventListener('financialDataChanged',()=>setTimeout(renderSteps,10));
['beginEquity','otherAssetsExplanation','scheduleGross','scheduleNet'].forEach(id=>$(id).addEventListener('input',()=>setTimeout(renderSteps,10)));
$('roundingList').addEventListener('click',()=>setTimeout(renderSteps,30));

// ---- Enter in NMLS: one sheet with every line and amount, in NMLS screen order ----
function renderSheet(){
 const r=reconcile(rows,controls),states=stepStates(),meta={company:$('company').value.trim(),nmls:$('nmls').value.trim(),date:$('date').value,period:$('xmlPeriod').selectedOptions[0]?.textContent||'',entity:$('entityType').selectedOptions[0]?.textContent||''};
 let report=null,lines=[];try{lines=allocator.getLines();report=lines.length?allocator.getReport():null;}catch{}
 const open=states.slice(0,4).map((st,i)=>st==='done'?'':stepNames[i]+' ('+stepNote(i,st).toLowerCase()+')').filter(Boolean);
 $('sheetStatus').hidden=!open.length;$('sheetStatus').innerHTML=open.length?'<strong>Not final yet</strong><p>These steps are not finished, so some amounts below may change: '+escape(open.join('; '))+'.</p>':'';
 const row=(code,name,value,kind)=>'<tr class="'+(kind==='calc'?'calculated-row':'')+'"><td>'+code+'</td><td>'+name+'</td><td>'+(value===null||value===undefined?'—':typeof value==='string'?value:money(value))+'</td><td>'+(kind==='calc'?'Calculated by NMLS':kind==='text'?'Type this text':'Enter')+'</td></tr>';
 const head=title=>'<tr class="group-row"><th colspan="4">'+title+'</th></tr>';
 let body='';
 const balance=orderedReview(r.groups);
 for(const [section,title] of [['Assets','Schedule A — Assets'],['Liabilities','Schedule B — Liabilities'],['Equity','Schedule B — Equity']]){const list=balance.filter(x=>x.section===section);if(!list.length)continue;body+=head(title)+list.map(x=>row(x.code,escape(x.label),x.cents,x.deps?'calc':'enter')).join('');
  if(section==='Assets'&&r.groups.A230H&&$('otherAssetsExplanation').value.trim())body+=row('A230J','Explanation of Other Assets',escape($('otherAssetsExplanation').value.trim()),'text');}
 const rf=lastRollforward;if(rf.ending!==null)body+=head('Schedule B-350R — Equity rollforward')+row('B350A','Balance at beginning of period',rf.begin,'enter')+row('B350B','Net income / (loss)',rf.net,'enter')+row('B350N','Equity adjustments',rf.adjust,'enter')+row('B350T','Balance at end of period',rf.ending,'calc');
 if(report){const g=report.groups,incomeNames={C210:'Origination fees',C220:'Fees from correspondents and brokers',C230:'Broker fees',C240:'Other origination income',C770:'Other non-interest income'},hasGross=Number.isSafeInteger(report.options.gross);
  body+=head('Schedule C — Income')+Object.keys(incomeNames).filter(c=>g[c]!==undefined).map(c=>row(c,incomeNames[c],hasGross?g[c]:null,'enter')).join('')+row('C060','Other interest income',hasGross?g.C060:null,'enter')+row('C800','Total gross income',hasGross?report.gross:null,'calc');
  const detail=dReviewRows(report),interest=detail.filter(x=>/^C1/.test(x.code)),expense=detail.filter(x=>/^D/.test(x.code));
  if(interest.length)body+=head('Schedule C — Interest expense')+interest.map(x=>row(x.code,escape(x.label),x.cents,x.deps?'calc':'enter')).join('');
  if(expense.length)body+=head('Schedule D — Non-interest expenses and net income')+expense.map(x=>row(x.code,escape(x.label),hasGross||!['D510','D530','D550','D600'].includes(x.code)?x.cents:null,x.deps||x.code==='D310'||x.code==='D510'?'calc':'enter')).join('');}
 if(body){const o=scheduleOFieldsFor(formVersion($('reportYear').value)||7);body+=head('Schedule O')+row(o[0].replace('_1','')+'–'+o.at(-1).replace('_1',''),'All '+o.length+' Schedule O lines','$0','enter');}
 $('nmlsSheet').innerHTML=body?'<div class="sheet-heading"><strong>'+escape(meta.company||'Company not entered')+'</strong>'+(meta.nmls?' · NMLS ID '+escape(meta.nmls):'')+'<br>'+escape([meta.period&&meta.period!=='Select reporting period'?meta.period:'',$('reportYear').value,meta.date?'as of '+meta.date:'',meta.entity&&!/^Choose/.test(meta.entity)?meta.entity:''].filter(Boolean).join(' · '))+'</div><div class="table-wrap reconcile breakdown sheet-table"><table><thead><tr><th>NMLS line</th><th>Description</th><th>Amount</th><th></th></tr></thead><tbody>'+body+'</tbody></table></div>':'<p>Upload a balance sheet and a P&amp;L in the earlier steps and the lines to enter will be listed here.</p>';
}
$('printSheet').onclick=()=>{renderSheet();$('sheetFold').open=true;document.body.classList.add('print-sheet');window.print();setTimeout(()=>document.body.classList.remove('print-sheet'),500);};
renderSteps();

