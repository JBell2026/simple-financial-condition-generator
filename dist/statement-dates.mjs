// Reads the dates a statement says it covers (the balance sheet's "as of" date and the
// P&L's period) from its heading lines, and compares them with the reporting period.
// Jim's rule (2026-12-31): the balance sheet is dated the last day of the reporting period;
// the P&L covers only the quarter when a quarter is chosen, and the whole year for Annual.
import {isBalanceSheetTitle} from './balance-source.mjs';
const MONTH='(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const SEP='\\s*(?:-|–|—|to|through|thru|until)\\s*',ORD='(?:st|nd|rd|th)?';
const monthIndex=name=>['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(String(name).slice(0,3).toLowerCase())+1;
const pad=n=>String(n).padStart(2,'0'),lastDay=(y,m)=>new Date(Date.UTC(y,m,0)).getUTCDate();
const iso=(y,m,d)=>{y=Number(y);m=Number(m);d=Number(d);if(y<100)y+=2000;return y>=1990&&y<=2100&&m>=1&&m<=12&&d>=1&&d<=lastDay(y,m)?y+'-'+pad(m)+'-'+pad(d):null;};
const DATE='(?:'+MONTH+'\\s+(\\d{1,2})'+ORD+',?\\s+(\\d{4})|(\\d{1,2})'+ORD+'\\s+'+MONTH+',?\\s+(\\d{4})|(\\d{4})-(\\d{2})-(\\d{2})|(\\d{1,2})[\\/.](\\d{1,2})[\\/.](\\d{4}|\\d{2}))';
const DATE_GROUPS=12;
function fromGroups(g){ // g: the twelve capture groups of one DATE match
 if(g[0])return iso(g[2],monthIndex(g[0]),g[1]);if(g[4])return iso(g[5],monthIndex(g[4]),g[3]);if(g[6])return iso(g[6],g[7],g[8]);if(g[9])return iso(g[11],g[9],g[10]);return null;
}
export function parseDate(text){const m=new RegExp('\\b'+DATE+'\\b','i').exec(String(text||''));return m?fromGroups(m.slice(1,1+DATE_GROUPS)):null;}
const addMonths=(date,months)=>{const [y,m,d]=date.split('-').map(Number),t=new Date(Date.UTC(y,m-1+months,1));const yy=t.getUTCFullYear(),mm=t.getUTCMonth()+1;return iso(yy,mm,d===lastDay(y,m)?lastDay(yy,mm):Math.min(d,lastDay(yy,mm)));}; // a month end stays a month end
const nextDay=date=>{const t=new Date(date+'T00:00:00Z');t.setUTCDate(t.getUTCDate()+1);return t.toISOString().slice(0,10);};
const WORDS={one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
const QUARTER={first:1,second:2,third:3,fourth:4};
const quarterRange=(y,q)=>({start:iso(y,q*3-2,1),end:iso(y,q*3,lastDay(Number(y),q*3))});
// The period one heading line describes, or null. Returns {start,end}; either may be null.
export function findPeriod(text){
 const s=String(text||'').replace(/\s+/g,' ').trim();let m;
 if((m=new RegExp('\\b'+DATE+SEP+DATE+'\\b','i').exec(s))){const a=fromGroups(m.slice(1,1+DATE_GROUPS)),b=fromGroups(m.slice(1+DATE_GROUPS,1+2*DATE_GROUPS));if(a&&b)return {start:a,end:b};}
 if((m=new RegExp('\\b(\\d{1,2})'+ORD+'\\s+'+MONTH+SEP+'(\\d{1,2})'+ORD+'\\s+'+MONTH+',?\\s+(\\d{4})\\b','i').exec(s))){const a=iso(m[5],monthIndex(m[2]),m[1]),b=iso(m[5],monthIndex(m[4]),m[3]);if(a&&b)return {start:a,end:b};}
 if((m=new RegExp('\\b'+MONTH+'(?:\\s+(\\d{1,2})'+ORD+')?'+SEP+MONTH+'(?:\\s+(\\d{1,2})'+ORD+')?,?\\s+(\\d{4})\\b','i').exec(s))){const y=Number(m[5]),m1=monthIndex(m[1]),m2=monthIndex(m[3]),a=iso(y,m1,m[2]||1),b=iso(y,m2,m[4]||lastDay(y,m2));if(a&&b)return {start:a,end:b};}
 if((m=new RegExp('\\b(?:(year|quarter|month)|(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\\s-]+months?)\\s+(?:then\\s+)?(?:ended|ending)\\s+'+DATE,'i').exec(s))){const end=fromGroups(m.slice(3,3+DATE_GROUPS)),n=m[1]?{year:12,quarter:3,month:1}[m[1].toLowerCase()]:WORDS[m[2].toLowerCase()]||Number(m[2]);if(end&&n>=1&&n<=12)return {start:nextDay(addMonths(end,-n)),end};}
 if((m=/\b(?:q([1-4])|([1-4])(?:st|nd|rd|th)\s+quarter|(first|second|third|fourth)\s+quarter),?\s*(?:of\s+)?(\d{4})\b/i.exec(s)))return quarterRange(m[4],Number(m[1]||m[2]||QUARTER[m[3].toLowerCase()]));
 if((m=/\b(\d{4})\s*[-,]?\s*(?:q([1-4])|([1-4])(?:st|nd|rd|th)\s+quarter)\b/i.exec(s)))return quarterRange(m[1],Number(m[2]||m[3]));
 if((m=/\b(?:(?:fiscal|calendar|tax)\s+year|fy|year)\s*(\d{4})\b/i.exec(s))||(m=/^(\d{4})$/.exec(s)))return {start:iso(m[1],1,1),end:iso(m[1],12,31)};
 if((m=new RegExp('^(?:for\\s+)?(?:the\\s+month\\s+of\\s+)?'+MONTH+',?\\s+(\\d{4})$','i').exec(s))){const y=Number(m[2]),mm=monthIndex(m[1]);return {start:iso(y,mm,1),end:iso(y,mm,lastDay(y,mm))};}
 if((m=new RegExp('\\b(?:ytd|year[\\s-]to[\\s-]date)\\b.*?'+DATE,'i').exec(s))){const end=fromGroups(m.slice(1,1+DATE_GROUPS));if(end)return {start:end.slice(0,4)+'-01-01',end};}
 return null;
}
const PL_TITLE=/profit\s*(?:and|&|or)\s*loss|income\s*statement|statements?\s+of\s+(?:income|operations|earnings|activities|comprehensive income|revenues?(?:\s*(?:and|&)\s*expenses?)?)|\bp\s*&\s*l\b/i;
const textOf=line=>String(typeof line==='string'?line:line?.text||'').replace(/\s+/g,' ').trim();
// The heading lines around a statement's title: a few lines either side, short lines only.
function heading(lines,isTitle){const texts=(lines||[]).map(textOf),at=texts.findIndex(t=>t&&isTitle(t));if(at<0)return null;return texts.slice(Math.max(0,at-3),at+5).filter(t=>t&&t.length<140);}
// {balanceSheet:{asOf,text}|null, profitLoss:{start,end,text}|null}. `text` is the line the date came from.
export function statementDates(balanceLines,profitLines){
 const out={balanceSheet:null,profitLoss:null};
 const bs=heading(balanceLines,t=>isBalanceSheetTitle(t)||/^(?:statement of )?(?:financial position|assets,? liabilities)/i.test(t))||(balanceLines||[]).slice(0,8).map(textOf).filter(Boolean);
 for(const pass of [t=>/\bas\s+(?:of|at)\b/i.test(t),t=>!findPeriod(t)||/^\D*$/.test(t)]){if(out.balanceSheet)break;for(const t of bs){if(!pass(t))continue;const after=/\bas\s+(?:of|at)\b(.*)$/i.exec(t),asOf=parseDate(after?after[1]:t);if(asOf){out.balanceSheet={asOf,text:t};break;}}}
 const pl=heading(profitLines,t=>PL_TITLE.test(t));
 if(pl)for(const t of pl){const p=findPeriod(t);if(p&&(p.start||p.end)){out.profitLoss={...p,text:t};break;}}
 return out;
}
// What the statements should cover for the reporting period chosen in step 1.
export function expectedPeriod(year,period){
 const y=Number(year),q=/^MCRQ([1-4])$/.exec(String(period||''))?.[1];
 if(!Number.isInteger(y)||y<1990||y>2100)return null;
 if(q)return {...quarterRange(y,Number(q)),label:'Quarter '+q+' of '+y,quarter:Number(q)};
 return period==='MCRANNUAL'?{start:iso(y,1,1),end:iso(y,12,31),label:'the '+y+' annual report',quarter:0}:null;
}
export const longDate=date=>{if(!date)return '';const [y,m,d]=date.split('-').map(Number);return ['January','February','March','April','May','June','July','August','September','October','November','December'][m-1]+' '+d+', '+y;};
// state: 'ok', 'wrong' (a question for the client) or 'unknown' (dates not found on the statement).
export function dateChecks(year,period,balanceLines,profitLines){
 const expected=expectedPeriod(year,period),found=statementDates(balanceLines,profitLines);
 const result={expected,balanceSheet:{state:'unknown',found:found.balanceSheet},profitLoss:{state:'unknown',found:found.profitLoss}};
 if(!expected)return result;
 if(found.balanceSheet)result.balanceSheet.state=found.balanceSheet.asOf===expected.end?'ok':'wrong';
 const p=found.profitLoss;
 if(p&&p.start&&p.end)result.profitLoss.state=p.start===expected.start&&p.end===expected.end?'ok':'wrong';
 else if(p&&p.end&&p.end!==expected.end)result.profitLoss.state='wrong';
 return result;
}
