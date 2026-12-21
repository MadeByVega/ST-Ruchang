import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine, sceneWeatherPeople} from '../weather-context.js';
import {dayWeather, monthGrid, weatherIcon} from '../ui.js';

const names={user:'甲',character:'乙'};
const today='0417-06-15';
const palace='0417-06-15。NOW｜明月宫寝殿外间议事厅｜亥时初刻。';
const make=(messages=[palace],extra={})=>deriveWeatherEngine({
 messages:messages.map(m=>({mes:m})),storyDate:today,names,seed:'calendar-palace',
 options:{weatherRegion:false,weatherPlace:false},...extra,
});
const person=(day,id)=>day.people.find(p=>p.id===id);
const view=(day,id)=>sceneWeatherPeople(day.people).find(p=>p.id===id);

test('0417 年 6 月共同场景逐日天气与月历格子一致',()=>{
 const e=make();
 const dates=monthGrid('0417-06',{noWeek:true}).filter(Boolean);
 assert.equal(dates.length,30);
 for(const date of dates){
  const day=e.forDate(date);
  const shared=view(day,'user').weather;
  const actual=person(day,'character').weather;
  assert.ok(shared,`${date} 应有共同天气`);
  assert.ok(actual,`${date} 应有实际模拟天气`);
  assert.equal(shared,actual,`${date} 共同天气来自当天实际场景`);
  assert.equal(dayWeather(day),shared,`${date} 格子读取当日共同天气`);
  assert.equal(weatherIcon(dayWeather(day)),weatherIcon(actual),`${date} 格子图标对应当天的天气`);
  assert.ok(weatherIcon(actual),`${date} 格子应有图标`);
  assert.equal(person(day,'character').sharedOutdoor,true,`${date} 同场标记`);
  assert.doesNotMatch(JSON.stringify(day),/明月宫|议事厅/,'地点关闭时不显示地点');
 }
 assert.equal(e.current.time,'亥时初刻');
 assert.equal(dayWeather(e.current),dayWeather(e.forDate(today)));
});

test('异地和已有历史快照优先，不把角色独有天气借给玩家',()=>{
 const remote=make(['0417-06-15。乙在东京。天气：雨。']);
 for(const date of ['0417-06-14',today,'0417-06-16']){
  const day=remote.forDate(date);
  assert.equal(person(day,'character').sharedOutdoor,false);
  assert.equal(dayWeather(day),'');
 }
 const e=make(['0417-06-14。乙在东京。天气：雨。',palace]);
 const old=e.forDate('0417-06-14');
 assert.equal(person(old,'character').weather,'雨');
 assert.equal(person(old,'character').sharedOutdoor,false);
 assert.equal(dayWeather(old),'');
 assert.equal(person(e.forDate('0417-06-16'),'character').sharedOutdoor,true);
 const apart=make(['0417-06-14。甲在首尔。乙在东京。',palace]);
 const previous=apart.forDate('0417-06-14');
 assert.notEqual(person(previous,'user').outdoorGroupId,person(previous,'character').outdoorGroupId);
 assert.equal(person(previous,'character').sharedOutdoor,false);
 assert.equal(dayWeather(previous),view(previous,'user').weather);
 const locked=make([palace],{manual:{
  user:{location:{region:'首尔',place:'青玉宫',room:''},weather:{value:'晴'}},
  character:{location:{region:'东京',place:'明月宫',room:''},weather:{value:'雨'}},
 }});
 for(const date of ['0417-06-14',today,'0417-06-16']){
  const day=locked.forDate(date);
  assert.equal(person(day,'character').sharedOutdoor,false);
  assert.equal(dayWeather(day),'晴');
  assert.equal(view(day,'character').weather,'雨');
 }
});

test('单日修正、玩家优先及天气开关仍作用于实际格子',()=>{
 const date='0417-06-16';
 const days={[date]:{user:{weather:'雪'},character:{weather:'雨'}}};
 const e=make([palace],{days});
 assert.equal(dayWeather(e.forDate(date)),'雪');
 assert.equal(weatherIcon(dayWeather(e.forDate(date))),weatherIcon('雪'));
 assert.equal(dayWeather(e.forDate('0417-06-17')),dayWeather(make().forDate('0417-06-17')));
 const disabled=make([palace],{options:{weatherEnabled:false,weatherRegion:false,weatherPlace:false}});
 assert.equal(dayWeather(disabled.forDate(date)),'');
 const conditionOff=make([palace],{options:{weatherCondition:false,weatherRegion:false,weatherPlace:false}});
 assert.equal(dayWeather(conditionOff.forDate(date)),'');
 assert.equal(weatherIcon(dayWeather(conditionOff.forDate(date))),'');
});
