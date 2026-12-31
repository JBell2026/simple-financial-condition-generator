// Reading statement dates from heading lines and checking them against the reporting period.
import assert from 'node:assert/strict';
import {parseDate,findPeriod,statementDates,expectedPeriod,dateChecks,longDate} from './dist/statement-dates.mjs';
import {corpus} from './fixtures/statement-layouts.mjs';
for(const [text,want] of [['As of September 30, 2026','2026-09-30'],['Sep. 30, 2026','2026-09-30'],['30 September 2026','2026-09-30'],['As of 30th Sept 2026','2026-09-30'],['12/31/2025','2025-12-31'],['9/30/26','2026-09-30'],['2026-06-30','2026-06-30'],['December 31st, 2025','2025-12-31'],['February 30, 2026',null],['Total Assets $85,100.10',null],['Checking 1234',null]])assert.equal(parseDate(text),want,text);
for(const [text,start,end] of [
 ['January - September, 2026','2026-01-01','2026-09-30'],['January 1 - September 30, 2026','2026-01-01','2026-09-30'],['July through September 2026','2026-07-01','2026-09-30'],['Jan - Dec 2025','2025-01-01','2025-12-31'],
 ['For the Period 1 July 2026 to 30 September 2026','2026-07-01','2026-09-30'],['July 1, 2026 through September 30, 2026','2026-07-01','2026-09-30'],['7/1/2026 - 9/30/2026','2026-07-01','2026-09-30'],['1 July to 30 September 2026','2026-07-01','2026-09-30'],
 ['For the nine months ended September 30, 2026','2026-01-01','2026-09-30'],['For the Year Ended December 31, 2025','2025-01-01','2025-12-31'],['Quarter ended June 30, 2026','2026-04-01','2026-06-30'],['Three Months Ending 9/30/2026','2026-07-01','2026-09-30'],['For the 12 months ended December 31, 2025','2025-01-01','2025-12-31'],
 ['FOR 3RD QUARTER 2026','2026-07-01','2026-09-30'],['Q4 2026','2026-10-01','2026-12-31'],['Second quarter of 2026','2026-04-01','2026-06-30'],['2026 Q1','2026-01-01','2026-03-31'],
 ['September 2026','2026-09-01','2026-09-30'],['February 2024','2024-02-01','2024-02-29'],['Fiscal Year 2025','2025-01-01','2025-12-31'],['FY2025','2025-01-01','2025-12-31'],['Year to date through June 30, 2026','2026-01-01','2026-06-30'],
])assert.deepEqual(findPeriod(text),{start,end},text);
for(const text of ['Profit and Loss','Total Income $320,000.00','Acme Mortgage LLC','As of September 30, 2026'])assert.equal(findPeriod(text),null,text);
// Every synthetic layout that prints dates is read; a combined statement is read from one set of lines.
const lines=s=>s.split('\n').map(text=>({text}));
const q=statementDates(lines(corpus.qbo.bs),lines(corpus.qbo.pl));assert.equal(q.balanceSheet.asOf,'2026-09-30');assert.deepEqual([q.profitLoss.start,q.profitLoss.end],['2026-01-01','2026-09-30']);
const n=statementDates(lines(corpus.netassets.bs),lines(corpus.netassets.pl));assert.equal(n.balanceSheet.asOf,'2026-09-30');assert.deepEqual([n.profitLoss.start,n.profitLoss.end],['2026-07-01','2026-09-30']);
const both=lines(corpus.netassets.bs+'\n'+corpus.netassets.pl),one=statementDates(both,both);assert.equal(one.balanceSheet.asOf,'2026-09-30');assert.equal(one.profitLoss.start,'2026-07-01');
let read=0;for(const [name,layout] of Object.entries(corpus)){const d=statementDates(lines(layout.bs||''),lines(layout.pl||''));if(d.balanceSheet)read++;if(d.profitLoss)read++;}assert.ok(read>=8,'dates read from the corpus: '+read);
assert.deepEqual(statementDates([],[]),{balanceSheet:null,profitLoss:null});assert.equal(statementDates(lines('Balance Sheet\nAssets\nCash 100'),lines('Income 5')).balanceSheet,null);
// Expected periods: a quarter is that quarter only; Annual is the whole year.
assert.deepEqual(expectedPeriod(2026,'MCRQ3'),{start:'2026-07-01',end:'2026-09-30',label:'Quarter 3 of 2026',quarter:3});assert.deepEqual(expectedPeriod('2025','MCRANNUAL'),{start:'2025-01-01',end:'2025-12-31',label:'the 2025 annual report',quarter:0});assert.equal(expectedPeriod(2026,''),null);
const check=(year,period,layout)=>{const c=dateChecks(year,period,lines(layout.bs),lines(layout.pl));return [c.balanceSheet.state,c.profitLoss.state];};
assert.deepEqual(check(2026,'MCRQ3',corpus.netassets),['ok','ok']);            // quarter-only P&L for a quarter
assert.deepEqual(check(2026,'MCRQ3',corpus.qbo),['ok','wrong']);               // year-to-date P&L for a quarter
assert.deepEqual(check(2026,'MCRQ2',corpus.netassets),['wrong','wrong']);       // wrong quarter altogether
assert.deepEqual(check(2026,'MCRANNUAL',corpus.qbo),['wrong','wrong']);         // September statements for an annual report
const annual={bs:'Example Co\nBalance Sheet\nAs of December 31, 2025\nAssets',pl:'Example Co\nProfit and Loss\nJanuary - December 2025\nIncome'};
assert.deepEqual(check(2025,'MCRANNUAL',annual),['ok','ok']);assert.deepEqual(check(2026,'MCRANNUAL',annual),['wrong','wrong']);assert.deepEqual(check(2025,'MCRQ4',annual),['ok','wrong']);
assert.deepEqual(check(2026,'MCRQ3',{bs:'Balance Sheet\nAssets',pl:'Profit and Loss\nIncome'}),['unknown','unknown']);
assert.equal(longDate('2026-09-30'),'September 30, 2026');
console.log('Statement dates: heading dates read in '+read+' corpus statements; quarter and annual period checks passed.');
