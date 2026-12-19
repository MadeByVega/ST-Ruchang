import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine, getWeatherPromptView} from '../weather-context.js';
const names={user:'小满',character:'沈知远'};
const make=(texts,extra={})=>deriveWeatherEngine({messages:texts.map(x=>typeof x==='string'?{mes:x}:x),storyDate:'2026-01-10',names,seed:'chat-one',...extra});
const people=e=>Object.fromEntries(e.current.people.map(p=>[p.id,p]));

test('separate locations, status line, and named people do not create spurious identities',()=>{
 let p=people(make(['2026-01-10。沈知远在首尔的办公室里，小满在上海的公寓卧室。']));
 assert.deepEqual([p.user.region,p.user.place,p.user.room],['上海','公寓','卧室']);
 assert.deepEqual([p.character.region,p.character.place],['首尔','办公室']);
 p=people(make(['2026-01-10。首尔｜江南区｜公寓·卧室｜小雪 -2°C｜室内24℃']));
 assert.deepEqual([p.character.region,p.character.place,p.character.room,p.character.weather,p.character.temperature,p.character.indoorTemperature],['首尔','公寓','卧室','小雪',-2,24]);
 p=people(make(['2026-01-10。此时小满在上海。']));assert.deepEqual(Object.keys(p),['user','character']);
});

test('current facts exclude memories, forecasts, plans, and phone destinations',()=>{
 const p=people(make(['2026-01-10。小满在上海，给首尔的沈知远打电话。','我想去东京。','回忆里我们在北京下雨。','天气预报说明天曼谷下雨。']));
 assert.equal(p.user.region,'上海');assert.equal(p.character.region,'');assert.equal(p.character.weather,null);
 const q=people(make([{mes:'2026-01-10。我在北京，没下雨',is_user:true}]));
 assert.equal(q.user.region,'北京');assert.ok(!/雨|rain|storm/i.test(q.user.weather||''));
 const r=people(make(['2026-01-10。我们离开首尔抵达曼谷。']));assert.equal(r.user.region,'曼谷');assert.equal(r.character.region,'曼谷');
});

test('rain is observed today, stops or clears, and is shared only within the city',()=>{
 for(const rain of ['窗外突然下起了雨','突如其来的雨','雨点砸在窗上']) {
  let e=make(['2026-01-10。沈知远在首尔的办公室。小满在上海的卧室。',rain]);
  let p=people(e);assert.equal(p.character.weather,'雨');assert.equal(p.character.simulated.weather,false);assert.notEqual(p.user.simulated.weather,false);
  p=people(make(['2026-01-10。沈知远在首尔。',rain,'雨停了。']));assert.ok(!/雨|rain|storm/i.test(p.character.weather||''));
  p=people(make(['2026-01-10。沈知远在首尔。',rain,'转晴。']));assert.equal(p.character.weather,'晴');
 }
 const p=people(make(['2026-01-10。沈知远在首尔的办公室。窗外突然下起了雨。小满在首尔的公寓。']));
 assert.equal(p.user.weather,'雨');assert.equal(p.character.weather,'雨');assert.equal(p.user.temperature,p.character.temperature);
});

test('day override, persistent locks, story and simulation precedence; historical dates',()=>{
 const manual={character:{weather:{value:'多云'},temperature:{value:12}}};
 const days={'2026-01-10':{character:{weather:'雪',temperature:0}}};
 const e=make(['2026-01-09。沈知远在首尔。晴天，气温8℃。','次日。下雨了。'],{manual,days});
 const p=people(e).character;assert.equal(p.weather,'雪');assert.equal(p.temperature,0);assert.equal(p.dayOverride,true);
 assert.equal(e.forDate('2026-01-09').people[1].weather,'多云');
 const u=make(['2026-01-09。沈知远在首尔。晴天，气温8℃。','次日。下雨了。']);
 assert.equal(u.forDate('2026-01-09').people[1].weather,'晴天');assert.equal(u.current.people[1].weather,'雨');
 assert.notEqual(u.forDate('2026-01-11').people[1].weather,'雨');
});

test('indoor readings expire with date, place or room; visibility filters affect prompt',()=>{
 let e=make(['2026-01-10。沈知远在首尔的公寓卧室。室内24℃。']);
 const scene=e.sceneKey('character');assert.equal(people(e).character.indoorTemperature,24);
 e=make(['2026-01-10。沈知远在首尔的公寓卧室。室内24℃。'],{manual:{character:{indoorTemperature:{value:26,scene}}}});assert.equal(people(e).character.indoorTemperature,26);
 assert.equal(e.forDate('2026-01-11').people[1].indoorTemperature,null);
 e=make(['2026-01-10。沈知远在首尔的公寓卧室。室内24℃。他来到办公室。'],{manual:{character:{indoorTemperature:{value:26,scene}}}});assert.equal(people(e).character.indoorTemperature,null);
 e=make(['2026-01-10。沈知远在首尔的公寓卧室。室内24℃。'],{options:{weatherRegion:false,weatherPlace:false,weatherIndoor:false}});
 const p=people(e).character;assert.deepEqual([p.region,p.place,p.room,p.indoorTemperature],['','','',null]);
 const view=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice');assert.doesNotMatch(view.actual,/首尔|公寓|卧室|室内/);
 assert.deepEqual(make(['2026-01-10。我们在首尔。'],{options:{weatherEnabled:false}}).current.people,[]);
});

test('prompt modes and full template text',()=>{
 const weather={people:[{name:'角色',weather:'晴'}]};
 const notice=getWeatherPromptView({weather,settings:{weatherMode:'notice'}},'notice');
 const care=getWeatherPromptView({weather,settings:{weatherMode:'care'}},'care');assert.notEqual(notice.actual,care.actual);assert.match(care.actual,/剧情/);
 assert.equal(getWeatherPromptView({weather,settings:{weatherMode:'custom'}},'custom').actual,'');
 const long='甲'.repeat(100)+'{内容}';assert.match(getWeatherPromptView({weather,settings:{weatherMode:'custom',weatherTemplate:long}},'custom').actual,/甲{100}/);
});


test('逗号后的天气归最近人物，地点锁不带走原城市的天气',()=>{
 const e=make(['2026-01-10。小满在上海，窗外突然下起了雨，沈知远仍在首尔。']);
 const p=people(e);assert.equal(p.user.weather,'雨');assert.equal(p.user.simulated.weather,false);assert.equal(p.character.region,'首尔');assert.equal(p.character.simulated.weather,true);
 const locked=make(['2026-01-10。沈知远在首尔。下雨了。室内24℃。'],{manual:{character:{location:{region:'上海',place:'',room:''}}}});
 assert.equal(people(locked).character.region,'上海');assert.equal(people(locked).character.simulated.weather,true);assert.equal(people(locked).character.indoorTemperature,null);
});

test('手动剧情日保留最近明确天候，额外人物数量有上限',()=>{
 const e=make(['2026-01-09。沈知远在首尔。下雨了。'],{storyDate:'2030-05-01',options:{weatherManualDate:true}});
 assert.equal(people(e).character.weather,'雨');assert.equal(people(e).character.simulated.weather,false);assert.equal(e.forDate('2030-05-01').people[1].weather,'雨');
 const messages=Array.from({length:80},(_,i)=>({name:'unused',mes:`甲${String.fromCodePoint(0x4e00+i)}在上海。`}));
 const bounded=deriveWeatherEngine({messages,storyDate:'2026-01-10',names,seed:'chat'});
 assert.equal(bounded.current.people.length<=32,true);
});


test('角色卡明确天气先于模拟，正文可更新',()=>{
 const first=make(['2026-01-10。没有新天气。'],{card:'在首尔。晴天。气温8℃。'});
 assert.equal(people(first).character.weather,'晴天');assert.equal(people(first).character.temperature,8);
 const updated=make(['2026-01-10。下雨了。'],{card:'在首尔。晴天。气温8℃。'});
 assert.equal(people(updated).character.weather,'雨');
});
