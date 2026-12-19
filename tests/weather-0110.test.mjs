import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView} from '../weather-context.js';
import {messagesHash,messagesHashPrefixes} from '../timeline.js';

const make=(texts,extra={})=>deriveWeatherEngine({messages:texts.map(m=>({mes:m})),storyDate:'2026-01-10',names:{user:'小满',character:'沈知远'},seed:'chat',...extra});
const person=e=>e.current.people.find(p=>p.id==='character');

test('手动剧情日无正文日期时，当前、月历和提示保留天气及室温',()=>{
 const e=make(['沈知远在首尔的公寓卧室。窗外下雨了。室外气温12℃。室内24℃。'],{storyDate:'2030-05-01',options:{weatherManualDate:true}});
 const p=person(e), day=e.forDate('2030-05-01').people.find(x=>x.id==='character');
 assert.equal(p.weather,'雨');assert.equal(p.temperature,12);assert.equal(p.indoorTemperature,24);
 assert.equal(day.weather,p.weather);assert.equal(day.temperature,12);assert.equal(day.indoorTemperature,24);
 const prompt=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal(prompt.includes('雨'),true);assert.equal(prompt.includes('室外12℃'),true);assert.equal(prompt.includes('室内24℃'),true);
 const stopped=make(['沈知远在首尔。下雨了。雨停了。'],{storyDate:'2030-05-01',options:{weatherManualDate:true}});
 assert.equal(/雨|rain|storm/i.test(person(stopped).weather||''),false);assert.equal(/雨|rain|storm/i.test(stopped.forDate('2030-05-01').people[1].weather||''),false);
 const dated=make(['2026-01-09。沈知远在首尔。下雨了。室内21℃。'],{storyDate:'2030-05-01',options:{weatherManualDate:true}});
 assert.equal(person(dated).weather,'雨');assert.equal(person(dated).indoorTemperature,21);
});

test('预报不污染现在，真实剧情时间跳转照常生效',()=>{
 for(const forecast of ['明天下雨','后天是晴天','下周会下雪','现在是晴天但明天气温30℃','明天下雨，气温30℃']) {
  const e=make(['2026-01-10。沈知远在首尔。晴天。室外气温8℃。',forecast]);
  assert.equal(person(e).weather,'晴天');assert.equal(person(e).temperature,8);
 }
 const transitioned=make(['2026-01-09。沈知远在首尔。晴天。','次日。下雨了。']);
 assert.equal(transitioned.forDate('2026-01-09').people[1].weather,'晴天');assert.equal(person(transitioned).weather,'雨');
});

test('进出房间保留公寓，状态栏仍可分出房间',()=>{
 const initial='2026-01-10。沈知远在首尔的公寓客厅。';
 for(const action of ['他走进卧室。','他进入卧室。','他走入卧室。']) {
  const p=person(make([initial,action]));assert.equal(p.place,'公寓');assert.equal(p.room,'卧室');
 }
 const e=make([initial,'他走进卧室。室内24℃。','他走出卧室。','他进入卧室。']);
 assert.equal(person(e).place,'公寓');assert.equal(person(e).room,'卧室');assert.equal(person(e).indoorTemperature,null);
 const status=person(make(['2026-01-10。首尔｜公寓·卧室｜晴天']));assert.equal(status.place,'公寓');assert.equal(status.room,'卧室');
});

test('前缀哈希一次遍历仍与原算法一致，编辑旧消息会改变对应结果',()=>{
 let reads=0;const messages=Array.from({length:25},(_,i)=>({get mes(){reads++;return `第${i}条✨`;},is_system:false,send_date:String(i)}));
 const indices=Array.from({length:26},(_,i)=>i);const hashes=messagesHashPrefixes(messages,indices);assert.equal(reads,25);
 for(const i of indices)assert.equal(hashes.get(i),messagesHash(messages.slice(0,i)));
 const changed=messages.map((m,i)=>({mes:i===2?'旧消息重抽':m.mes,is_system:m.is_system,send_date:m.send_date}));
 const updated=messagesHashPrefixes(changed,indices);assert.equal(updated.get(2),hashes.get(2));assert.equal(updated.get(3)===hashes.get(3),false);assert.equal(updated.get(25)===hashes.get(25),false);
});


test('智能结果先确定当条日期，历史不被跨日天气覆盖',()=>{
 const messages=[{mes:'2026-01-09。沈知远在首尔。晴天。'},{mes:'下雨了。'}];
 const prefix=messagesHash(messages), base={index:2,prefix,storyDate:'2026-01-10'};
 const engine=smart=>deriveWeatherEngine({messages,storyDate:'2026-01-10',names:{user:'小满',character:'沈知远'},seed:'chat',smart});
 for(const smart of [[base],[{...base,weatherPeople:[{name:'沈知远',weather:'暴雨'}]}]]) {
  const e=engine(smart);assert.equal(e.forDate('2026-01-09').people[1].weather,'晴天');assert.equal(e.current.people[1].weather,smart[0].weatherPeople?'暴雨':'雨');
 }
 const multi=engine([{...base,weatherPeople:[{name:'沈知远',weather:'阴天'}]},{...base,weatherPeople:[{name:'沈知远',weather:'多云'}]}]);
 assert.equal(multi.forDate('2026-01-09').people[1].weather,'晴天');assert.equal(multi.current.people[1].weather,'多云');
 const three=[...messages,{mes:'转晴。'}];
 const successive=deriveWeatherEngine({messages:three,storyDate:'2026-01-11',names:{user:'小满',character:'沈知远'},seed:'chat',smart:[base,{index:3,prefix:messagesHash(three),storyDate:'2026-01-11'}]});
 assert.equal(successive.forDate('2026-01-09').people[1].weather,'晴天');assert.equal(successive.forDate('2026-01-10').people[1].weather,'雨');assert.equal(successive.current.people[1].weather,'晴');
 const sameDay=deriveWeatherEngine({messages,storyDate:'2026-01-09',names:{user:'小满',character:'沈知远'},seed:'chat',smart:[{...base,storyDate:'2026-01-09'}]});
 assert.equal(sameDay.forDate('2026-01-09').people[1].weather,'雨');
});

test('回家以后发生的天气是叙事，明确的以后预报仍忽略',()=>{
 const e=make(['2026-01-10。沈知远在首尔。晴天。','回家以后下雨了。']);assert.equal(person(e).weather,'雨');
 const forecast=make(['2026-01-10。沈知远在首尔。晴天。','以后会下雨。']);assert.equal(person(forecast).weather,'晴天');
});
