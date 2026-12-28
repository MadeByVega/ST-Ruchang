import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,sceneWeatherPeople,getWeatherPromptView,weatherRegionId} from '../weather-context.js';

const names={user:'小满',character:'丁紫棠'};
const make=(messages,extra={})=>deriveWeatherEngine({messages:messages.map(m=>typeof m==='string'?{mes:m}:m),names,seed:'groups',
 options:{weatherRegion:false,weatherPlace:false},...extra});
const by=(e,id)=>e.current.people.find(p=>p.id===id);
const prompt=e=>getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;

test('地点关闭时同城给同一短编号，提示不重复且不泄露地点或编号',()=>{
 const e=make(['2026-01-10。小满在首尔的办公室。丁紫棠在首尔的公寓。天气：晴。室外8℃。']);
 const a=by(e,'user'),b=by(e,'character'),text=prompt(e);
 assert.match(a.outdoorGroupId,/^g\d+$/);assert.equal(a.outdoorGroupId,b.outdoorGroupId);
 assert.deepEqual([a.region,a.place,b.region,b.place],['','','','']);
 assert.equal(e.current.regions[0].region,'首尔');assert.equal(e.current.regions[0].place,'');
 assert.doesNotMatch(JSON.stringify(e.current.people),/首尔|办公室|公寓/);
 assert.doesNotMatch(JSON.stringify(e.current.regions),/办公室|公寓/);
 assert.equal((text.match(/室外8℃/g)||[]).length,1);assert.doesNotMatch(text,/室外信息相同|小满|丁紫棠/);
 assert.doesNotMatch(text,/首尔|办公室|公寓|g\d+/);
});

test('旧异地同温校正仍可读，主场景只发玩家这一份',()=>{
 const manual={user:{weather:{value:'晴'},temperature:{value:8}},character:{weather:{value:'晴'},temperature:{value:8}}};
 const regionManual=Object.fromEntries(['首尔','东京'].map(name=>[weatherRegionId(name),{weather:{value:'晴'},temperature:{value:8}}]));
 const e=make(['2026-01-10。小满在首尔。丁紫棠在东京。'],{manual,regionManual});
 const a=by(e,'user'),b=by(e,'character'),text=prompt(e);
 assert.notEqual(a.outdoorGroupId,b.outdoorGroupId);assert.equal(e.current.regions.length,1);
 assert.equal((text.match(/室外8℃/g)||[]).length,1);
 const named=make(['2026-01-10。小满在首尔。丁紫棠在东京。'],{manual,regionManual,options:{weatherRegion:true,weatherPlace:false}});
 assert.equal((prompt(named).match(/室外8℃/g)||[]).length,1);assert.equal(named.current.regions[0].region,'首尔');
 assert.match(prompt(named),/当前场景/);assert.doesNotMatch(prompt(named),/首尔|东京/);
 assert.doesNotMatch(text,/室外信息相同|首尔|东京|g\d+/);
});

test('一人无位置不猜同地，不从另一人复制天气',()=>{
 const e=make(['2026-01-10。小满在首尔。天气：晴。室外8℃。']);
 const a=by(e,'user'),b=by(e,'character'),view=sceneWeatherPeople(e.current.people);
 assert.ok(a.outdoorGroupId);assert.equal(b.outdoorGroupId,null);assert.equal(b.region,'');assert.equal(b.place,'');
 assert.equal(view.find(p=>p.id==='character').temperature,null);assert.equal(view.find(p=>p.id==='character').weather,null);
 assert.doesNotMatch(prompt(e),/丁紫棠|首尔|g\d+/);
});

test('同城手动天气统一副本，同级玩家优先，原校正保留',()=>{
 const manual={user:{weather:{value:'晴'},temperature:{value:8}},character:{weather:{value:'雨'},temperature:{value:12}}};
 const regionManual={[weatherRegionId('首尔')]:{weather:{value:'晴'},temperature:{value:8}}};
 const e=make(['2026-01-10。小满在首尔。丁紫棠在首尔。'],{manual,regionManual});
 const a=by(e,'user'),b=by(e,'character'),view=sceneWeatherPeople(e.current.people),text=prompt(e);
 assert.equal(a.outdoorGroupId,b.outdoorGroupId);assert.equal(view[0].weather,'晴');assert.equal(view[1].weather,'晴');
 assert.equal(view[1].temperature,8);assert.equal(b.weather,'雨');assert.equal(b.temperature,12);
 assert.equal((text.match(/室外8℃/g)||[]).length,1);assert.doesNotMatch(text,/室外12℃|g\d+/);
 const dayView=sceneWeatherPeople([{id:'a',outdoorGroupId:'g1',weather:'晴',temperature:7},
  {id:'b',outdoorGroupId:'g1',weather:null,temperature:null,dayOverride:true}]);
 assert.equal(dayView[1].weather,'晴');assert.equal(dayView[1].temperature,7);
});

test('手动位置校正参与实际分组，不沿用自动识别的旧城市',()=>{
 const manual={character:{location:{region:'东京',place:'',room:''}}};
 const e=make(['2026-01-10。小满在首尔。丁紫棠在首尔。'],{manual});
 assert.notEqual(by(e,'user').outdoorGroupId,by(e,'character').outdoorGroupId);
 assert.equal(e.current.regions[0].region,'首尔');
 assert.doesNotMatch(JSON.stringify(e.current.people),/首尔|东京/);
});

test('无地区时只按明确的具体场所分组，通用房间不猜',()=>{
 const exact=make([{mes:'2026-01-10。地点：明月宫。',is_user:true},{mes:'NOW｜明月宫'}]);
 assert.ok(by(exact,'user').outdoorGroupId);assert.equal(by(exact,'user').outdoorGroupId,by(exact,'character').outdoorGroupId);
 assert.doesNotMatch(JSON.stringify(exact.current),/明月宫/);
 const vague=make([{mes:'2026-01-10。我在公寓。',is_user:true},{mes:'我在公寓。'}]);
 assert.equal(by(vague,'user').outdoorGroupId,null);assert.equal(by(vague,'character').outdoorGroupId,null);
});

test('新格式的未知位置不借唯一已知城市，旧格式仍按原规则呈现',()=>{
 const input=[{id:'a',region:'首尔',weather:'晴',temperature:8,outdoorGroupId:'g1'},
  {id:'b',region:'',weather:'晴',temperature:null,outdoorGroupId:null}];
 const view=sceneWeatherPeople(input);assert.equal(view[1].sceneRegion,'');assert.equal(view[1].temperature,null);
 const old=sceneWeatherPeople(input.map(({outdoorGroupId,...rest})=>rest));
 assert.equal(old[1].sceneRegion,'首尔');assert.equal(old[1].temperature,8);
});
