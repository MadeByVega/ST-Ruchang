import test from 'node:test';
import assert from 'node:assert/strict';
import {cardResidenceRegion,deriveWeatherEngine,getWeatherPromptView,weatherRegionId} from '../weather-context.js';

const day='2035-05-10',nextDay='2035-05-11',scene=weatherRegionId('');
const venue='示例旅馆二层·候场区',floor='示例旅馆二层',zone='示例酒店4F转角寄存区';
const residence='样本常驻城';
const make=(lines,extra={})=>deriveWeatherEngine({messages:lines.map(mes=>({mes})),storyDate:day,seed:'venue-boundary',options:{weatherPlace:false},...extra});
const names=weather=>weather.regions.map(row=>row.region);
const prompt=weather=>getWeatherPromptView({weather},'notice').actual;

function assertUnknown(weather,indoor,label) {
 assert.deepEqual(names(weather),[''],label);
 const [row]=weather.regions;
 assert.equal(row.id,scene,label);
 assert.equal(row.name,'当前场景',label);
 assert.equal(row.hasHiddenPlace,true,label);
 assert.equal(row.indoorTemperature,indoor,label);
 assert.match(prompt(weather),new RegExp(`当前场景.*室内${indoor}℃`),label);
 assert.doesNotMatch(JSON.stringify(weather.regions)+prompt(weather),/示例旅馆|示例酒店|候场区|寄存区|占位星/,label);
}

test('建筑楼层和功能区在状态栏、地点字段和正文都只作室温场所',()=>{
 for(const text of [
  `NOW｜${venue}｜小雨｜室内温度21℃`,
  `[Info|2035/05/10|15:00|${zone}|室内温度21℃]`,
  `【${day} 15:00】【${floor}】。室内温度21℃。`,
  `地点：${zone}。室内温度21℃。`,
  `她走进${zone}等待。室内温度21℃。`,
  'NOW｜占位星光旅馆二层｜室内温度21℃',
 ])assertUnknown(make([`${day}。${text}`],{initialRegion:residence}).current,21,text);
});

test('可分辨的城市、架空和行政地区前缀保留，换场所不覆盖已知地区和历史',()=>{
 for(const [text,region] of [
  [`NOW｜样本市${zone}`,'样本市'],
  [`地点：样本自治区·${venue}`,'样本自治区'],
  [`她来到样本县·${venue}。`,'样本县'],
  [`NOW｜样本星北岸区${floor}`,'样本星'],
  ['地点：样本新区','样本新区'],
 ]) {
  const weather=make([`${day}。${text}。室内温度21℃。`]).current;
  assert.deepEqual(names(weather),[region],text);
  assert.match(prompt(weather),/当前场景/,text);
  assert.doesNotMatch(prompt(weather),new RegExp(region),text);
  assert.doesNotMatch(prompt(weather),/示例旅馆|示例酒店|候场区|寄存区/,text);
 }
 const e=make([`${day}。地点：样本市。`,`${nextDay}。地点：${zone}。室内温度23℃。`],{storyDate:nextDay});
 assert.deepEqual(names(e.forDate(day)),['样本市']);
 assert.deepEqual(names(e.current),['样本市']);
 assert.equal(e.current.regions[0].indoorTemperature,23);
});

test('记忆与新旧智能结果也只把楼层场所用于室温，有地区前缀则保留',()=>{
 for(const source of [
  {memoryScene:{index:0,text:`场景位置：${venue}\n室内温度：20℃`}},
  {smartValidated:true,smart:[{index:1,weatherRegions:[{region:zone,indoorTemperature:20}]}]},
  {smartValidated:true,smart:[{index:1,weatherPeople:[{name:'占位角色',region:floor,indoorTemperature:20}]}]},
 ])assertUnknown(make([`${day}。`],{initialRegion:residence,...source}).current,20);
 const memoryScene={index:0,text:`玩家位置：样本新区·${zone}`};
 assert.deepEqual(names(make([`${day}。`],{initialRegion:residence,memoryScene}).current),['样本新区']);
 const smart=[{index:1,weatherRegions:[{region:`样本市${zone}`,indoorTemperature:20}]}];
 assert.deepEqual(names(make([`${day}。`],{initialRegion:residence,smartValidated:true,smart}).current),['样本市']);
 const unlabelled=[{index:1,weatherRegions:[{region:venue},{region:zone}]}];
 const known=make([`${day}。地点：样本新区。`],{smartValidated:true,smart:unlabelled}).current;
 assert.deepEqual(names(known),['样本新区']);
});

test('beta.6 的常住地仅给可用的家中开局兜底，具名场所不从卡片猜地区',()=>{
 assert.equal(cardResidenceRegion('常住地：占位星光旅馆二层'),'');
 const initialRegion=cardResidenceRegion(`常住地：${residence}·样本路1号`);
 assert.equal(initialRegion,residence);
 assert.deepEqual(names(make([`${day}。在家里醒来。`],{initialRegion}).current),[residence]);
 assert.deepEqual(names(make([`${day}。地点：${venue}。`],{initialRegion}).current),['']);
});

test('手动地区和天气仍优先，旧场所 ID 上的校正只沿用到对应场所',()=>{
 const region='校正区',id=weatherRegionId(region);
 const regionManual={[id]:{location:{region},weather:{value:'雪'}}};
 const binding=sourceId=>[{startDate:day,value:{sourceId,id}}];
 const first=`${day}。地点：${venue}。天气：晴。`;
 const current=make([first],{regionManual,regionCurrent:binding(scene)}).current;
 assert.deepEqual(names(current),[region]);
 assert.equal(current.regions[0].weather,'雪');
 const previous=make([first,`${nextDay}。地点：${zone}。`],{storyDate:nextDay,regionManual,regionCurrent:binding(weatherRegionId(floor))});
 assert.deepEqual(names(previous.forDate(day)),[region]);
 assert.equal(previous.forDate(day).regions[0].weather,'雪');
 assert.deepEqual(names(previous.current),['']);
});
