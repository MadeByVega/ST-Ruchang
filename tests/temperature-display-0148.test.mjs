import test from 'node:test';
import assert from 'node:assert/strict';
import {displayTemperature, weatherWord} from '../weather.js';
import {getWeatherPromptView} from '../weather-context.js';
import {buildSmartStatusRows} from '../smart-status.js';

test('displayTemperature 四舍五入为整数度数，负温保留负号且不会出现 -0',()=>{
 for(const [input,expected] of [[-3.4,-3],[-3.8,-4],[-0.2,0],[0.2,0],[-0.5,-1],[0.5,1],[2.5,3],[-3.5,-4],[20.9,21],[21.6,22],[18.6,19],[7.2,7],[-0.4,0],[0,0]]){
  assert.equal(displayTemperature(input),expected,String(input));
  assert.equal(Object.is(displayTemperature(input),-0),false,String(input));
 }
 assert.equal(displayTemperature(NaN),null);assert.equal(displayTemperature('3'),null);
});

test('两条天候注入路径都把温度呈现为整数，保留原始对象精度',()=>{
 const regionState={weather:{regions:[{id:'region:scene',region:'测试城',weather:'冻雨',temperature:-3.4,indoorTemperature:20.9,hasFacts:true}]},settings:{enabled:true,weatherEnabled:true,weatherInject:true,weatherMode:'notice',weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true}};
 const regionView=getWeatherPromptView(regionState,'notice');
 assert.match(regionView.actual,/室内21℃/);assert.match(regionView.actual,/室外-3℃/);
 assert.doesNotMatch(regionView.actual,/-0℃|20\.9|3\.4/);
 assert.deepEqual([regionState.weather.regions[0].temperature,regionState.weather.regions[0].indoorTemperature],[-3.4,20.9],'原始精度不被展示改动');
 const cold=getWeatherPromptView({weather:{regions:[{id:'region:scene',region:'冷城',weather:'雪',temperature:-3.8,indoorTemperature:-0.2,hasFacts:true}]},settings:regionState.settings},'notice');
 assert.match(cold.actual,/室内0℃/);assert.match(cold.actual,/室外-4℃/);assert.doesNotMatch(cold.actual,/-0℃/);
 const legacyState={weather:{people:[{id:'user',name:'小甲',region:'首尔',place:'',room:'',weather:'晴',temperature:7.2,indoorTemperature:21.6,outdoorGroupId:'g1'}]},settings:{enabled:true,weatherEnabled:true,weatherInject:true,weatherMode:'notice',weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,weatherRegion:true}};
 const legacy=getWeatherPromptView(legacyState,'notice');
 assert.match(legacy.actual,/室外7℃/);assert.match(legacy.actual,/室内22℃/);
 assert.doesNotMatch(legacy.actual,/7\.2|21\.6/);
 assert.deepEqual([legacyState.weather.people[0].temperature,legacyState.weather.people[0].indoorTemperature],[7.2,21.6]);
});

test('最近识别日志摘要的读数文本取整，同时保留比较与内部精度',()=>{
 const before={present:true,date:'2026-01-03',dateMode:'auto',regions:[],events:new Set()};
 const after={present:true,date:'2026-01-03',dateMode:'auto',regions:[{region:'测试城',weather:'雨',outdoor:-3.4,indoor:-0.2,locks:{location:false,weather:false,outdoor:false,indoor:false},simulated:{weather:false,outdoor:false,indoor:false}}],events:new Set()};
 const result={storyDate:'2026-01-03',weatherRegions:[{region:'测试城',weather:'雨',weatherEvidence:'雨',temperature:-3.4,indoorTemperature:-0.2}],events:[]};
 const rows=buildSmartStatusRows({result,before,after,settings:{enabled:true,weatherEnabled:true,weatherAuto:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,weatherCondition:true}});
 assert.equal(rows.find(r=>r.key==='outdoor')?.value,'-3°');
 assert.equal(rows.find(r=>r.key==='indoor')?.value,'0°');
 assert.doesNotMatch(JSON.stringify(rows.map(r=>r.value)),/-0°|-3\.4|0\.2/);
 assert.equal(after.regions[0].outdoor,-3.4);
});
