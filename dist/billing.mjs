// SFC-only billing, from the Simple Pricing Guide of December 2026 (the same fees the
// MCR XML Generator uses for its optional SFC line). Professional fees in USD.
// Shared by the page and by api/billing.mjs, which recalculates everything it is sent.
// The client type sets the fee. The wording follows the reporting period chosen in step 1,
// so a quarterly SFC is never labelled annual (Jim's rule, 2026-12-29).
export const sfcFees={broker:{rate:250,name:'Broker'},lender:{rate:150,name:'Lender'}};
export const currency=value=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value);
// `period` is the app's reporting period (MCRQ1 to MCRQ4 or MCRANNUAL). The billing period
// is the name of the Airtable reporting period the row is filed under.
export function sfcBilling({type,year,period}={}){
 const fee=sfcFees[type];if(!fee)throw Error('Choose whether the client is a broker or a lender.');
 const y=Number(year);if(!Number.isInteger(y)||y<2024||y>2100)throw Error('Enter the reporting year in step 1.');
 const quarter=/^MCRQ([1-4])$/.exec(String(period||''))?.[1],annual=period==='MCRANNUAL';
 if(!quarter&&!annual)throw Error('Choose the reporting period in step 1.');
 const billingPeriod=annual?y+' Annual':y+' Q'+quarter,label=(annual?'Annual ':'Quarterly ')+fee.name+' SFC';
 return {type,year:y,period,billingPeriod,label,total:fee.rate,pricing:'December 2026',
  description:(annual?String(y):quarter+'Q '+y)+' '+label+' - '+currency(fee.rate)+'\nTotal: '+currency(fee.rate)};
}
// The MCR reporting periods whose invoice could already carry this SFC: the same quarter,
// or for an annual SFC the fourth quarter of that year and the first quarter of the next,
// which is when the annual report is prepared.
// A fourth-quarter SFC and that year's annual SFC are the same piece of work filed two
// ways, so an SFC row under one blocks a second row under the other.
export const sameWorkPeriodsFor=billing=>billing.period==='MCRANNUAL'?[billing.year+' Q4']:billing.period==='MCRQ4'?[billing.year+' Annual']:[];
export const mcrPeriodsFor=billing=>billing.period==='MCRANNUAL'?[billing.year+' Q4',(billing.year+1)+' Q1']:[billing.billingPeriod];
