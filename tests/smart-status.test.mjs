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
 for(const key of ['region','weather','outdoor','indoor','events'])assert.equal(get(list,key).status,'disabled',key);
 assert.equal(get(list,'protection'),undefined,'protection is absent when it was not asked or attributable');
 assert.doesNotMatch(JSON.stringify(list),/示例城|示例纪念名称/);
});

test('纪念日只报数量并核对真实事件 ID；措施只在应问且可归属时出现',()=>{
 const events=[{id:'smart-event-a',title:'示例秘密甲',date:'2040-06-01'},{id:'smart-event-b',title:'示例秘密乙',date:'2040-06-02'}];
 const result={storyDate:null,events,weatherRegions:[],intimacy:{happened:true,protection:true,dream:false}};
 const before=state(),after=state({events:[...events]});
 let list=rows({result,before,after,intimacy:'recorded'});
 assert.deepEqual(get(list,'events'),{key:'events',value:'2项',status:'updated'});
 assert.deepEqual(get(list,'protection'),{key:'protection',value:'有措施',status:'updated'});
 assert.doesNotMatch(JSON.stringify(list),/示例秘密|2040-06/);
 list=rows({result,before:after,after,intimacy:'exists'});
 assert.equal(get(list,'events').status,'same');assert.equal(get(list,'protection').status,'received','existing record does not expose whether protection matched');
 list=rows({result,before,after:state({events:[events[0]]}),intimacy:'not-own'});
 assert.equal(get(list,'events').status,'ignored');assert.equal(get(list,'protection'),undefined);
 const unknown={...result,intimacy:{happened:true,protection:null,dream:false}};
 assert.deepEqual(get(rows({result:unknown,before,after,intimacy:'recorded'}),'protection'),{key:'protection',value:'',status:'absent'});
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
