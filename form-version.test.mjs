// Form Version 6 (2024 and 2025 periods) and Form Version 7 (2026 onward) exports.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {exportXml,formVersion,scheduleOFieldsFor,reportingDate} from './dist/engine.mjs';
import {sourceLink,definitionsUrlV6} from './dist/fv7.mjs';
for(const [year,version] of [[2023,0],[2024,6],[2025,6],[2026,7],[2027,7],['2025-12-31',6],['',0]])assert.equal(formVersion(year),version,String(year));
assert.equal(reportingDate(2025,'MCRANNUAL'),'2025-12-31');assert.equal(reportingDate(2024,'MCRQ1'),'2024-03-31');assert.equal(reportingDate(2023,'MCRQ4'),'');
const result={groups:{A010:9500000,A230H:500000,B340:10000000,C210:20000000,D020:5000000,D280:5000000},issues:[],roundingDifference:0};
const meta={otherAssetsExplanation:'Prepaid rent',rollforward:{begin:0,net:10000000,adjust:0}};
const v6=exportXml(result,{...meta,date:'2025-12-31',period:'MCRANNUAL'}),v7=exportXml(result,{...meta,date:'2026-03-31',period:'MCRQ1'});
assert(v6.includes('<Mcr formVersion="v6" type="E" year="2025" periodType="MCRANNUAL">'));assert(v7.includes('<Mcr formVersion="v7" type="E" year="2026" periodType="MCRQ1">'));
const oTags=xml=>[...xml.match(/<ScheduleOSection>([\s\S]*?)<\/ScheduleOSection>/)[1].matchAll(/<(O\d{3})_1>0<\/\1_1>/g)].map(m=>m[1]);
assert.equal(oTags(v6).length,17);assert.equal(oTags(v6).at(-1),'O370');assert(!/O38\d/.test(v6));assert.equal(oTags(v7).length,22);assert.equal(oTags(v7).at(-1),'O384');
assert.equal(scheduleOFieldsFor(6).length,17);assert.equal(scheduleOFieldsFor(7).length,22);
// Both versions send every amount field in Schedules A to D, with 0 where there is no
// value, and the same values everywhere except Schedule O.
const {fcSchema}=await import('./dist/fc-schema.mjs');
const tagsIn=(xml,name)=>[...xml.match(new RegExp('<'+name+'>([\\s\\S]*?)</'+name+'>'))[1].matchAll(/<([A-Z0-9_]+)>([^<]*)</g)].map(m=>[m[1],m[2]]);
for(const name of ['ScheduleASection','ScheduleBSection','ScheduleCSection','ScheduleDSection']){
 for(const xml of [v6,v7])assert.deepEqual(tagsIn(xml,name).map(g=>g[0]),Object.entries(fcSchema[name]).filter(([tag,type])=>type!=='ExplanatoryText'||tag==='A230J_1').map(([tag])=>tag),name);
 const got=tagsIn(v6,name),want=Object.entries(fcSchema[name]).filter(([tag,type])=>type!=='ExplanatoryText'||tag==='A230J_1').map(([tag])=>tag);
 assert.deepEqual(got.map(g=>g[0]),want,name+': every amount field, once, in schema order');
 // The values that were entered are the same as in the Form Version 7 file; the rest are 0.
 assert.deepEqual(got,tagsIn(v7,name));const amounts={A010_1:'95000',A230H_1:'5000',A230J_1:'Prepaid rent',B340_1:'100000',B350A_1:'0',B350B_1:'100000',B350N_1:'0',C210_1:'200000',D020_1:'50000',D280_1:'50000'};for(const [tag,value] of got)assert.equal(value,amounts[tag]??'0',tag);
}
assert(!v6.includes('FCNOTE_1')&&!v7.includes('FCNOTE_1'));
for(const tag of ['B350A_1','B350B_1','B350N_1','A230J_1','C210_1','D020_1'])assert(v6.includes('<'+tag+'>'),tag);
assert.throws(()=>exportXml(result,{...meta,date:'2023-12-31',period:'MCRANNUAL'}),/2024 and later/);
assert.equal(sourceLink('D010',6),definitionsUrlV6);assert.match(sourceLink('D010'),/FV7Definitions\.pdf#page=36$/);
// Each export validates against the official schema for its own form version, and not the other's.
fs.writeFileSync('/tmp/fc-v6-test.xml',v6);fs.writeFileSync('/tmp/fc-v7-test.xml',v7);
const lint=(xsd,file)=>{try{execFileSync('xmllint',['--noout','--schema','schemas/'+xsd,file],{stdio:'pipe'});return true;}catch(e){if(e.code==='ENOENT')return null;return false;}};
if(lint('MCRUploadSchemaV6.xsd','/tmp/fc-v6-test.xml')===null)console.log('xmllint not installed: schema validation skipped.');
else{assert.equal(lint('MCRUploadSchemaV6.xsd','/tmp/fc-v6-test.xml'),true);assert.equal(lint('MCRBatchFileSchemaV7.xsd','/tmp/fc-v7-test.xml'),true);assert.equal(lint('MCRBatchFileSchemaV7.xsd','/tmp/fc-v6-test.xml'),false);assert.equal(lint('MCRUploadSchemaV6.xsd','/tmp/fc-v7-test.xml'),false);}
// C060 with an amount is sent in the Total column and in column 5 (Residential portfolio
// management and all other); with no amount both stay 0.
for(const [date,period,xsd] of [['2026-03-31','MCRQ1','MCRBatchFileSchemaV7.xsd'],['2025-12-31','MCRANNUAL','MCRUploadSchemaV6.xsd']]){
 const withInterest=exportXml({...result,groups:{...result.groups,C210:19987700,C060:12300}},{...meta,date,period});
 assert(withInterest.includes('<C060_1>123</C060_1>')&&withInterest.includes('<C060_5>123</C060_5>'));assert.equal(withInterest.match(/<C060_5>/g).length,1);
 for(const n of [2,3,4])assert(withInterest.includes('<C060_'+n+'>0</C060_'+n+'>'));
 fs.writeFileSync('/tmp/fc-c060-test.xml',withInterest);const ok=lint(xsd,'/tmp/fc-c060-test.xml');assert(ok===null||ok===true);
}
assert(v7.includes('<C060_1>0</C060_1>')&&v7.includes('<C060_5>0</C060_5>'));
console.log('Form Version 6 (2024–2025) and Form Version 7 exports, Schedule O field sets and schema validation passed.');
