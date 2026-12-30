import {weatherWord,displayTemperature} from './weather.js?v=0.1.50-beta.3';
const record=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:null;
const text=value=>typeof value==='string'?value.trim().slice(0,80):'';
const row=(key,status,value='')=>({key,value:typeof value==='string'?value.slice(0,48):'',status});
const leap=year=>year%4===0&&(year%100!==0||year%400===0);
function isoDate(value) {
 const match=typeof value==='string'&&value.match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!match)return '';
 const year=+match[1],month=+match[2],day=+match[3],days=[31,leap(year)?29:28,31,30,31,30,31,31,30,31,30,31];
 return year>=1&&month>=1&&month<=12&&day>=1&&day<=days[month-1]?value:'';
}
function monthDay(value) {
 let match=typeof value==='string'&&value.match(/^(?:\d{4}-)?(\d{2})-(\d{2})$/);
 if(!match)match=typeof value==='string'&&value.match(/^(?:\d{1,4}年)?(\d{1,2})月(\d{1,2})日?$/);
 if(!match)return '';
 const month=+match[1],day=+match[2],days=[31,29,31,30,31,30,31,31,30,31,30,31];
 return month>=1&&month<=12&&day>=1&&day<=days[month-1]?`${month}月${day}日`:'';
}
function temperature(value) {return typeof value==='number'&&Number.isFinite(value)&&value>=-90&&value<=60?Math.round(value*10)/10:null;}
const tempText=value=>{const rounded=displayTemperature(value);return rounded==null?'':`${rounded}°`;};
function resultWeather(result) {
 const source=record(result);
 if(!source)return [];
 const list=Object.hasOwn(source,'weatherRegions')?source.weatherRegions:source.weatherPeople;
 return (Array.isArray(list)?list:[]).slice(0,12).filter(record).map(item=>({
  region:text(item.region),rawRegion:item.region,weather:item.weather,outdoor:item.temperature,indoor:item.indoorTemperature,
 }));
}
function stateProjection(value) {
 const source=record(value),weather=record(source?.weather),list=Array.isArray(weather?.regions)?weather.regions:null;
 const regions=list&&list.slice(0,12).filter(record).map(item=>({
  region:text(item.region),weather:weatherWord(item.weather),outdoor:temperature(item.temperature),indoor:temperature(item.indoorTemperature),
  locks:{location:item.locks?.location===true,
   weather:typeof item.outdoorSources?.weather==='string'?['day','lock'].includes(item.outdoorSources.weather):item.locks?.weather===true,
   outdoor:typeof item.outdoorSources?.temperature==='string'?['day','lock'].includes(item.outdoorSources.temperature):item.locks?.temperature===true,
   indoor:item.locks?.indoorTemperature===true},
  simulated:{weather:item.simulated?.weather===true||item.outdoorSources?.weather==='simulated',
   outdoor:item.simulated?.temperature===true||item.outdoorSources?.temperature==='simulated',
   indoor:item.simulated?.indoorTemperature===true},
  dayOverride:item.dayOverride===true,
 }));
 const events=Array.isArray(source?.events)?new Set(source.events.map(event=>typeof event?.id==='string'?event.id:'').filter(Boolean)):null;
 return {present:!!source,date:isoDate(source?.storyDate),dateMode:source?.dateMode,dateEstimated:source?.dateEstimated===true,
  dateYearKnown:source?.dateYearKnown!==false,regions,events};
}
function dateFact(result) {
 const source=record(result),date=isoDate(source?.storyDate);
 if(date)return {given:true,date,value:monthDay(date)};
 const evidence=record(source?.dateEvidence),kind=evidence?.kind;
 if(['exact','month_day','season','relative'].includes(kind))return {given:true,date:'',value:monthDay(evidence.value)};
 return {given:typeof source?.storyDate==='string'&&!!source.storyDate.trim(),date:'',value:''};
}
function dateRow(result,before,after,enabled,rejectedDate) {
 if(!enabled)return row('date','disabled');
 const fact=dateFact(result);
 if(before.dateMode==='manual'||after.dateMode==='manual')return fact.given||rejectedDate?row('date','locked',monthDay(rejectedDate)||fact.value):row('date','absent');
 if(rejectedDate)return row('date','ignored',monthDay(rejectedDate)||fact.value);
 if(!fact.given)return row('date','absent');
 if(!fact.date)return row('date','received',fact.value);
 if(!after.present)return row('date','received',fact.value);
 if(after.date!==fact.date||after.dateEstimated)return row('date','ignored',fact.value);
 if(!before.present)return row('date','received',fact.value);
 const same=before.date===after.date&&before.dateEstimated===after.dateEstimated&&before.dateYearKnown===after.dateYearKnown;
 return row('date',same?'same':'updated',fact.value);
}
const sameSet=(left,right)=>left.size===right.size&&[...left].every(value=>right.has(value));
function regionRow(entries,before,after,enabled) {
 if(!enabled)return row('region','disabled');
 const names=new Set(entries.map(item=>item.region).filter(Boolean));
 const raw=entries.some(item=>item.rawRegion!==undefined&&item.rawRegion!==null&&item.rawRegion!=='');
 if(!names.size)return row('region',raw?'ignored':'absent');
 const value=`${names.size}处`;if(!after.regions)return row('region','received',value);
 const afterNames=new Set(after.regions.map(item=>item.region).filter(Boolean));
 if(after.regions.some(item=>item.locks.location))return row('region','locked',value);
 if(!sameSet(names,afterNames))return row('region',after.regions.some(item=>!item.region)?'received':'ignored',value);
 if(!before.regions)return row('region','received',value);
 const beforeNames=new Set(before.regions.map(item=>item.region).filter(Boolean));
 return row('region',sameSet(names,beforeNames)?'same':'updated',value);
}
function observations(entries,field) {
 const found=[],seen=new Set();let raw=false;
 for(const item of entries) {
  const original=item[field];raw ||= field==='weather'?typeof original==='string'&&!!original.trim():original!==undefined&&original!==null;
  const value=field==='weather'?weatherWord(original):temperature(original);if(value===''||value===null)continue;
  const key=JSON.stringify([item.region,value]);if(seen.has(key))continue;seen.add(key);found.push({region:item.region,value});
 }
 return {found,raw};
}
function pairObservations(candidates,regions) {
 if(!regions)return {kind:'unknown',pairs:[]};
 if(!regions.length)return {kind:'mismatch',pairs:[]};
 if(candidates.length===1&&regions.length===1) {
  if(candidates[0].region&&regions[0].region&&candidates[0].region!==regions[0].region)return {kind:'mismatch',pairs:[]};
  return {kind:'complete',pairs:[[candidates[0],regions[0]]]};
 }
 if(candidates.every(item=>item.region)&&regions.every(item=>item.region)) {
  const used=new Set(),pairs=[];
  for(const candidate of candidates) {
   const index=regions.findIndex((item,i)=>!used.has(i)&&item.region===candidate.region);
   if(index<0)return {kind:'mismatch',pairs:[]};used.add(index);pairs.push([candidate,regions[index]]);
  }
  return {kind:'complete',pairs};
 }
 return {kind:'unknown',pairs:[]};
}
function valuesText(candidates,field) {
 const values=[...new Set(candidates.map(item=>field==='weather'?item.value:tempText(item.value)))];
 return values.length<=3?values.join('、'):`${values.length}${field==='weather'?'种天气':'个读数'}`;
}
function observationRow(key,field,entries,before,after,enabled) {
 if(!enabled)return row(key,'disabled');
 const facts=observations(entries,field);if(!facts.found.length)return row(key,facts.raw?'ignored':'absent');
 const value=valuesText(facts.found,field);if(after.regions?.some(item=>item.locks[field]))return row(key,'locked',value);
 const matched=pairObservations(facts.found,after.regions);
 if(matched.kind==='unknown')return row(key,'received',value);
 if(matched.kind==='mismatch')return row(key,'ignored',value);
 if(matched.pairs.some(([expected,actual])=>actual[field]!==expected.value))return row(key,'ignored',value);
 const prior=pairObservations(facts.found,before.regions);
 if(prior.kind==='complete'&&prior.pairs.every(([expected,actual])=>actual[field]===expected.value))return row(key,'same',value);
 if(!before.regions||prior.kind==='unknown'||matched.pairs.some(([,actual])=>actual.dayOverride||actual.simulated[field]))return row(key,'received',value);
 return row(key,'updated',value);
}
function eventsRow(result,before,after,enabled) {
 if(!enabled)return row('events','disabled');
 const events=(Array.isArray(result?.events)?result.events:[]).filter(record),ids=[...new Set(events.map(event=>typeof event.id==='string'?event.id:'').filter(Boolean))];
 const count=ids.length+events.filter(event=>typeof event.id!=='string'||!event.id).length;if(!count)return row('events','absent');
 const value=`${count}项`;if(ids.length!==count||!after.events)return row('events','received',value);
 if(!ids.every(id=>after.events.has(id)))return row('events','ignored',value);
 if(!before.events)return row('events','received',value);
 return row('events',ids.every(id=>before.events.has(id))?'same':'updated',value);
}
function protectionRow(intimacyDetails,enabled) {
 if(!enabled||!Array.isArray(intimacyDetails))return null;
 const detail=intimacyDetails.find(item=>item.actor==='character'&&['recorded','recorded-no-opportunity','exists'].includes(item.verdict));
 if(!detail||!Object.hasOwn(detail,'recordedProtection'))return null;
 if(detail.recordedProtection!==true&&detail.recordedProtection!==false)return row('protection','absent');
 return row('protection',detail.verdict.startsWith('recorded')?'updated':'received',detail.recordedProtection?'有措施':'无措施');
}
// Snapshot actual values separately from model output; do not identify a prior
// value as local when it might have come from an earlier smart result.
const fixedReliable=(fixed,key)=>!fixed?.reliable||fixed.reliable[key]!==false;
function effectiveRows(before,after,opts,fixed){
 const out=[];
 if(opts.enabled!==false&&after.date&&!after.dateEstimated){
  const source=after.dateMode==='manual'?'manual':fixedReliable(fixed,'date')&&fixed?.date===after.date?'fixed':before.date===after.date&&!before.dateEstimated?'existing':'current';
  out.push({key:'date',value:monthDay(after.date),source});
 }
 if(opts.enabled===false||opts.weatherEnabled===false||opts.weatherAuto===false||after.regions?.length!==1)return out;
 const scene=after.regions[0],prior=before.regions?.length===1?before.regions[0]:null;
 for(const [key,enabled] of [['weather',opts.weatherCondition!==false],['outdoor',opts.weatherTempEnabled!==false&&opts.weatherTemperature!==false],['indoor',opts.weatherTempEnabled!==false&&opts.weatherIndoor!==false]]){
  const value=scene[key];if(!enabled||value===null||value==='')continue;
  const field=key==='weather'?'weather':key==='outdoor'?'temperature':'indoorTemperature';
  const fixedValue=fixedReliable(fixed,field)?(key==='weather'?weatherWord(fixed?.weather):temperature(key==='outdoor'?fixed?.temperature:fixed?.indoorTemperature)):null;
  // The weather engine explicitly reports simulation, including when an old
  // indoor lock belongs to a different room and did not actually take effect.
  const source=scene.simulated[key]?'simulated':scene.locks[key]?'manual':fixedValue!==null&&fixedValue!==''&&fixedValue===value?'fixed':prior&&!prior.simulated[key]&&prior[key]===value?'existing':'current';
  out.push({key,value:key==='weather'?value:tempText(value),source});
 }
 return out;
}
/**
 * Integration contract: capture `before = state()` immediately before appending
 * the validated smart result, then recompute `after = state()` after storage and
 * `applySmartIntimacy`. No separate snapshot helper is needed: this pure function
 * synchronously reduces both projections to whitelisted scalars/counts, retains
 * nothing, mutates nothing, and returns fresh rows intended only for the in-memory
 * latest-recognition status.
 */
export function buildSmartStatusRows({result,before,after,settings,intimacyDetails,rejectedDate}={}) {
 const parsed=record(result)||{},prior=stateProjection(before),current=stateProjection(after),opts=record(settings)||record(record(after)?.settings)||{};
 const weatherOn=opts.enabled!==false&&opts.weatherEnabled!==false&&opts.weatherAuto!==false,entries=resultWeather(parsed);
 const temperatureOn=weatherOn&&opts.weatherTempEnabled!==false;
 const rows=[
  dateRow(parsed,prior,current,opts.enabled!==false,rejectedDate),
  regionRow(entries,prior,current,weatherOn),
  observationRow('weather','weather',entries,prior,current,weatherOn&&opts.weatherCondition!==false),
  observationRow('outdoor','outdoor',entries,prior,current,temperatureOn&&opts.weatherTemperature!==false),
  observationRow('indoor','indoor',entries,prior,current,temperatureOn&&opts.weatherIndoor!==false),
  eventsRow(parsed,prior,current,opts.enabled!==false&&opts.calendarEnabled!==false),
 ];
 // 固定状态栏在请求之前就已生效。只把确实进入当前场景的值标作本地读取，手动值仍优先。
 const fixed=parsed.fixedScene;
 if(fixed){
  const scene=current.regions?.[0];
  for(const item of rows){
   if(item.status==='disabled'||item.status==='locked')continue;
   if(item.key==='date'&&fixed.date&&fixedReliable(fixed,'date')){
    if(prior.dateMode==='manual'||current.dateMode==='manual')item.status='locked';
    else if(current.date===fixed.date&&!current.dateEstimated)item.status='local';
    else item.status='ignored';
    item.value=monthDay(fixed.date);continue;
   }
   if(!scene)continue;
   if(item.key==='region'&&fixed.region&&fixedReliable(fixed,'region')&&scene.region===fixed.region&&!scene.locks.location){item.status='local';item.value='1处';continue;}
   if(!['weather','outdoor','indoor'].includes(item.key))continue;
   const key=item.key,field=key==='weather'?'weather':key==='outdoor'?'temperature':'indoorTemperature';
   if(!fixedReliable(fixed,field))continue;
   const value=key==='weather'?weatherWord(fixed.weather):temperature(key==='outdoor'?fixed.temperature:fixed.indoorTemperature);
   if(value===''||value===null)continue;
   if(scene.locks[key]){item.status='locked';continue;}
   if(!scene.simulated[key]&&scene[key]===value){item.status='local';item.value=key==='weather'?value:tempText(value);}
  }
 }
 const protection=protectionRow(intimacyDetails,opts.enabled!==false&&opts.intimacyRecord!==false);if(protection)rows.push(protection);
 Object.defineProperty(rows,'effectiveRows',{value:effectiveRows(prior,current,opts,fixed),enumerable:false});
 return rows;
}
