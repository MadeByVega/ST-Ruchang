import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSmartStatusRows} from '../smart-status.js';

const settings={enabled:true,calendarEnabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherCondition:true,
 weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,intimacyRecord:true,anniversaries:{enabled:true}};
const state=(patch={})=>({storyDate:null,dateMode:'auto',dateEstimated:false,dateYearKnown:true,events:[],weather:{regions:[]},...patch});
const region=(name,patch={})=>({id:`region:${name||'scene'}`,region:name,weather:null,temperature:null,indoorTemperature:null,
 locks:{location:false,weather:false,temperature:false,indoorTemperature:false},simulated:{weather:false,temperature:false,indoorTemperature:false},...patch});
const rows=args=>buildSmartStatusRows({settings,...args});
const get=(list,key)=>list.find(item=>item.key===key);

function withEvidence(result,evidence) {
 Object.defineProperty(result,'dateEvidence',{value:evidence,enumerable:false});return result;
}

test('日期只显示月日，并以落库前后投影判定校准、手动锁与未采用',()=>{
 const result={storyDate:'0007-05-12',events:[],weatherRegions:[]};
 let list=rows({result,before:state({storyDate:'0007-05-12',dateEstimated:true,dateYearKnown:false}),after:state({storyDate:'0007-05-12'})});
 assert.deepEqual(get(list,'date'),{key:'date',value:'5月12日',status:'updated'},'same coordinate becoming factual is a calibration update');
 assert.doesNotMatch(JSON.stringify(list),/0007/,'internal year is never displayed');
 list=rows({result,before:state({storyDate:'0007-05-12'}),after:state({storyDate:'0007-05-12'})});
 assert.equal(get(list,'date').status,'same');
 list=rows({result,before:state({storyDate:'0007-05-11'}),after:state({storyDate:'0007-05-13'})});
 assert.equal(get(list,'date').status,'ignored','a result differing from actual state is not called applied');
 const locked=withEvidence({storyDate:null,events:[],weatherRegions:[]},{kind:'month_day',value:'05-14'});
 list=rows({result:locked,before:state({storyDate:'0007-05-10',dateMode:'manual'}),after:state({storyDate:'0007-05-10',dateMode:'manual'})});
 assert.deepEqual(get(list,'date'),{key:'date',value:'5月14日',status:'locked'});
 const partial=withEvidence({storyDate:null,events:[],weatherRegions:[]},{kind:'relative',value:'次日'});
 assert.deepEqual(get(rows({result:partial,before:state(),after:state()}),'date'),{key:'date',value:'',status:'received'});
 assert.equal(get(rows({result:{storyDate:null,events:[]},before:state(),after:state()}),'date').status,'absent');
});

test('地区只报数量，受控天气和合理温度按真实前后状态报告更新',()=>{
 const result={storyDate:null,events:[],weatherRegions:[
  {region:'示例甲城',weather:'cloudy',temperature:18,indoorTemperature:22},
  {region:'示例乙岛',weather:'小雨',temperature:-2},
 ]};
 const before=state({weather:{regions:[region('示例甲城',{weather:'晴',temperature:17,indoorTemperature:20})]}});
 const after=state({weather:{regions:[
  region('示例甲城',{weather:'多云',temperature:18,indoorTemperature:22}),
  region('示例乙岛',{weather:'小雨',temperature:-2}),
 ]}});
 const list=rows({result,before,after});
 assert.deepEqual(get(list,'region'),{key:'region',value:'2处',status:'updated'});
 assert.deepEqual(get(list,'weather'),{key:'weather',value:'多云、小雨',status:'updated'});
 assert.deepEqual(get(list,'outdoor'),{key:'outdoor',value:'18°、-2°',status:'updated'});
 assert.deepEqual(get(list,'indoor'),{key:'indoor',value:'22°',status:'updated'});
 assert.doesNotMatch(JSON.stringify(list),/示例甲城|示例乙岛/,'location names never leave the comparison projection');
});

test('天气锁、实际不符、来源不确定和不受控模型值分别保守报告',()=>{
 const result={storyDate:null,events:[],weatherRegions:[{region:'示例城',weather:'多云',temperature:18,indoorTemperature:21}]};
 const same=state({weather:{regions:[region('示例城',{weather:'多云',temperature:18,indoorTemperature:21})]}});
 let after=state({weather:{regions:[region('示例城',{weather:'多云',temperature:18,indoorTemperature:21,
  locks:{location:false,weather:false,temperature:false,indoorTemperature:true}})]}});
 let list=rows({result,before:same,after});
 assert.equal(get(list,'weather').status,'same');assert.equal(get(list,'outdoor').status,'same');assert.equal(get(list,'indoor').status,'locked');
 after=state({weather:{regions:[region('示例城',{weather:'雨',temperature:19,indoorTemperature:20})]}});
 list=rows({result,before:same,after});
 for(const key of ['weather','outdoor','indoor'])assert.equal(get(list,key).status,'ignored',key);
 const lockedElsewhere=state({weather:{regions:[region('手动示例城',{weather:'雨',temperature:19,
  locks:{location:true,weather:true,temperature:false,indoorTemperature:false}})]}});
 list=rows({result,before:same,after:lockedElsewhere});
 assert.equal(get(list,'region').status,'locked');assert.equal(get(list,'weather').status,'locked');
 const hidden=state({weather:{regions:[region('',{weather:'多云',temperature:18}),region('',{weather:'雨',temperature:9})]}});
 list=rows({result:{...result,weatherRegions:[...result.weatherRegions,{region:'另一示例城',weather:'雨',temperature:9}]},before:same,after:hidden});
 for(const key of ['region','weather','outdoor'])assert.equal(get(list,key).status,'received',key);
 const unsafe={storyDate:null,events:[],weatherRegions:[{region:'示例城',weather:'输出模型原文与人物',temperature:99,indoorTemperature:-100}]};
 list=rows({result:unsafe,before:same,after:same});
 assert.deepEqual(get(list,'weather'),{key:'weather',value:'',status:'ignored'});
 assert.deepEqual(get(list,'outdoor'),{key:'outdoor',value:'',status:'ignored'});
 assert.deepEqual(get(list,'indoor'),{key:'indoor',value:'',status:'ignored'});
 assert.doesNotMatch(JSON.stringify(list),/模型原文|人物|99|-100/);
 const simulated=state({weather:{regions:[region('示例城',{weather:'多云',temperature:18,simulated:{weather:true,temperature:true,indoorTemperature:false}})]}});
 assert.equal(get(rows({result,before:state(),after:simulated}),'weather').status,'received','a coincidentally matching simulation is not claimed as an update');
});

test('各天候开关和纪念日开关产生未启用，不把隐藏结果说成采用',()=>{
 const result={storyDate:null,events:[{id:'smart-event-1',title:'示例纪念名称'}],weatherRegions:[{region:'示例城',weather:'晴',temperature:18,indoorTemperature:22}]};
 const off={...settings,weatherRegion:false,weatherCondition:false,weatherTempEnabled:false,calendarEnabled:false,anniversaries:{enabled:false},intimacyRecord:false};
 const list=buildSmartStatusRows({result,before:state(),after:state(),settings:off,intimacy:'not-asked'});
 for(const key of ['weather','outdoor','indoor','events'])assert.equal(get(list,key).status,'disabled',key);
 assert.notEqual(get(list,'region').status,'disabled','旧地区显示开关不能让地区行误报未启用');
 assert.equal(get(list,'protection'),undefined,'protection is absent when it was not asked or attributable');
 assert.doesNotMatch(JSON.stringify(list),/示例城|示例纪念名称/);
});

test('纪念日只报数量并核对真实事件 ID；措施只在应问且可归属时出现',()=>{
 const events=[{id:'smart-event-a',title:'示例秘密甲',date:'2040-06-01'},{id:'smart-event-b',title:'示例秘密乙',date:'2040-06-02'}];
 const result={storyDate:null,events,weatherRegions:[],intimacy:{happened:true,protection:true,dream:false}};
 const before=state(),after=state({events:[...events]});
 let list=rows({result,before,after,intimacyDetails:[{actor:'character',verdict:'recorded',recordedProtection:true}]});
 assert.deepEqual(get(list,'events'),{key:'events',value:'2项',status:'updated'});
 assert.deepEqual(get(list,'protection'),{key:'protection',value:'有措施',status:'updated'});
 assert.doesNotMatch(JSON.stringify(list),/示例秘密|2040-06/);
 list=rows({result,before:after,after,intimacyDetails:[{actor:'character',verdict:'exists',recordedProtection:true}]});
 assert.equal(get(list,'events').status,'same');assert.equal(get(list,'protection').status,'received','existing record does not expose whether protection matched');
 list=rows({result,before,after:state({events:[events[0]]}),intimacy:'not-own'});
 assert.equal(get(list,'events').status,'ignored');assert.equal(get(list,'protection'),undefined);
 const unknown={...result,intimacy:{happened:true,protection:null,dream:false}};
 assert.deepEqual(get(rows({result:unknown,before,after,intimacyDetails:[{actor:'character',verdict:'recorded',recordedProtection:null}]}),'protection'),{key:'protection',value:'',status:'absent'});
});

test('措施按实际记录而不是模型回答；未确认记录时不假称已保存',()=>{
 const result={intimacy:{happened:true,protection:false},events:[]};
 const list=rows({result,before:state(),after:state(),intimacyDetails:[{actor:'character',verdict:'recorded',modelProtection:false,recordedProtection:true}]});
 assert.deepEqual(get(list,'protection'),{key:'protection',value:'有措施',status:'updated'});
 assert.equal(get(rows({result,before:state(),after:state(),intimacyDetails:[{actor:'character',verdict:'not-recorded',modelProtection:false}]}),'protection'),undefined);
});

test('丢弃的相对日期不显示为采用；保留真实有效值并标出可信来源',()=>{
 const result=withEvidence({storyDate:null,events:[],weatherRegions:[{weather:'晴'}]},{kind:'relative',value:'次日'});
 const before=state({storyDate:'2031-06-11',weather:{regions:[region('',{weather:'小雨',temperature:15})]}});
 const list=rows({result,before,after:before,rejectedDate:'2031-06-12'});
 assert.deepEqual(get(list,'date'),{key:'date',value:'6月12日',status:'ignored'});
 assert.equal(get(list,'weather').status,'ignored');
 assert.deepEqual(list.effectiveRows,[{key:'date',value:'6月11日',source:'existing'},{key:'weather',value:'小雨',source:'existing'},{key:'outdoor',value:'15°',source:'existing'}]);
 const locked=state({storyDate:'2031-06-11',dateMode:'manual',weather:{regions:[region('',{weather:'晴',locks:{weather:true}})]}});
 assert.equal(get(rows({result,before:locked,after:locked,rejectedDate:'2031-06-12'}),'date').status,'locked');
 assert.equal(rows({result,before:locked,after:locked}).effectiveRows.find(x=>x.key==='weather').source,'manual');
 const day=state({weather:{regions:[region('',{weather:'小雨',temperature:15,dayOverride:true,outdoorSources:{weather:'day',temperature:'story'}})]}});
 const dayRows=rows({result,before:day,after:day});
 assert.equal(get(dayRows,'weather').status,'locked');assert.equal(dayRows.effectiveRows.find(x=>x.key==='weather').source,'manual');
 assert.equal(dayRows.effectiveRows.find(x=>x.key==='outdoor').source,'existing','单日天气校正不把温度也说成手动');
 const futureLock=state({weather:{regions:[region('',{weather:'小雨',locks:{weather:true},outdoorSources:{weather:'story'}})]}});
 assert.equal(get(rows({result,before:futureLock,after:futureLock}),'weather').status,'ignored','尚未生效的锁不能称为手动锁定');
});

test('天气和室内外温度只按引擎明确标记报告推算，状态栏明写不误标',()=>{
 const auto=state({storyDate:'2031-06-11',weather:{regions:[region('',{
  weather:'小雨',temperature:15,indoorTemperature:21,
  simulated:{weather:true,temperature:true,indoorTemperature:true},
  locks:{location:false,weather:false,temperature:false,indoorTemperature:true},
 })]}});
 const output=rows({result:{events:[]},before:auto,after:auto}).effectiveRows;
 assert.deepEqual(output.filter(x=>x.key!=='date'),[
  {key:'weather',value:'小雨',source:'simulated'},
  {key:'outdoor',value:'15°',source:'simulated'},
  {key:'indoor',value:'21°',source:'simulated'},
 ],'旧房间的室温锁未生效时，引擎明确标记的推算值优先');
 const fixedScene={date:'2031-06-11',weather:'小雨',temperature:15,indoorTemperature:21};
 const fixed=state({storyDate:'2031-06-11',weather:{regions:[region('',{weather:'小雨',temperature:15,indoorTemperature:21})]}});
 assert.deepEqual(rows({result:{fixedScene,events:[]},before:fixed,after:fixed}).effectiveRows.map(x=>x.source),['fixed','fixed','fixed','fixed']);
 const unknown=state({weather:{regions:[region('',{indoorTemperature:21,simulated:{}})]}});
 assert.notEqual(rows({result:{events:[]},before:unknown,after:unknown}).effectiveRows.find(x=>x.key==='indoor').source,'simulated','没有来源标识时不能猜测室温是推算的');
 const legacy=state({weather:{regions:[region('',{weather:'晴',temperature:19,simulated:{},outdoorSources:{weather:'simulated',temperature:'simulated'}})]}});
 assert.deepEqual(rows({result:{events:[]},before:legacy,after:legacy}).effectiveRows.map(x=>x.source),['simulated','simulated']);
});

test('兼容 weatherPeople 旧结果但不读取人物名；明确空 weatherRegions 不回退，输入保持只读',()=>{
 const result={storyDate:null,events:[],weatherPeople:[{name:'示例人物私名',region:'示例城',weather:'晴',temperature:16}]};
 const before=state(),after=state({weather:{regions:[region('示例城',{weather:'晴',temperature:16})]}});
 const beforeJson=JSON.stringify({result,before,after}),list=rows({result,before,after});
 assert.equal(get(list,'region').status,'updated');assert.equal(get(list,'weather').status,'updated');assert.equal(get(list,'outdoor').status,'updated');
 assert.doesNotMatch(JSON.stringify(list),/示例人物私名|示例城/);
 assert.equal(JSON.stringify({result,before,after}),beforeJson,'builder mutates no input');
 const explicitEmpty={...result,weatherRegions:[]};
 list.splice(0,list.length,...rows({result:explicitEmpty,before,after}));
 for(const key of ['region','weather','outdoor','indoor'])assert.equal(get(list,key).status,'absent',key);
});
