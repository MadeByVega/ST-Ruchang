import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView} from '../weather-context.js';
import {messagesHash} from '../timeline.js';
const names={user:'小满',character:'丁紫棠'};

test('叙事短句不会成为人物，实际人物和异地仍然保留',()=>{
 const messages=[{mes:'2026-07-10。小满在上海。丁紫棠在首尔。林乔仍在东京。'},{mes:'他必须留在首尔的办公室。屋外现在下雨。'}];
 const smart=[{index:2,prefix:messagesHash(messages),weatherPeople:[{name:'他必须留',region:'首尔'},{name:'天气',region:'北京'},{name:'林乔',region:'东京'}]}];
 const engine=deriveWeatherEngine({messages,storyDate:'2026-07-10',names,seed:'chat',smart});
 const people=engine.current.people;
 assert.equal(people.some(p=>p.name==='他必须留'),false);assert.equal(people.some(p=>p.name==='天气'),false);assert.equal(people.some(p=>p.name==='今天仍'),false);
 assert.equal(people.some(p=>p.id==='person:林乔'),false);assert.equal(people.find(p=>p.id==='user')?.region,'上海');assert.equal(people.find(p=>p.id==='character')?.region,'首尔');
});

test('日温范围随室外温度开关过滤，不增加到提示词',()=>{
 const messages=[{mes:'2026-07-10。丁紫棠在北京。'}];
 const derive=options=>deriveWeatherEngine({messages,storyDate:'2026-07-10',names,seed:'chat',options});
 const e=derive({}),p=e.current.people.find(x=>x.id==='character');
 assert.equal(Number.isFinite(p.temperatureMin),true);assert.equal(Number.isFinite(p.temperatureMax),true);assert.equal(p.temperatureMin<=p.temperature,true);assert.equal(p.temperature<=p.temperatureMax,true);
 const hidden=derive({weatherTemperature:false}),h=hidden.forDate('2026-07-10').people.find(x=>x.id==='character');
 assert.equal(h.temperature,null);assert.equal(h.temperatureMin,null);assert.equal(h.temperatureMax,null);
 const prompt=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;assert.equal(/[~～]/.test(prompt),false);
});


test('当前剧情日与日历一致，内部保留小数、零和智能日期，角色注入按整数显示',()=>{
 for(const [value,shown] of [[-1.3,-1],[0,0]]) {
  const messages=[{mes:`2026-01-10。丁紫棠在首尔。上午。室外气温${value}℃。`}];
  const engine=deriveWeatherEngine({messages,storyDate:'2026-01-10',names,seed:'chat'});
  const current=engine.current.people.find(p=>p.id==='character'),day=engine.forDate('2026-01-10').people.find(p=>p.id==='character');
  assert.equal(current.temperature,value);assert.equal(day.temperature,value);assert.equal(engine.current.time,engine.forDate('2026-01-10').time);
  const actual=getWeatherPromptView({weather:engine.current,settings:{weatherMode:'notice'}},'notice').actual;
  assert.equal(actual.includes(`室外${shown}℃`),true);
  assert.equal(actual.includes(`室外${value}℃`),value===shown);
 }
 const messages=[{mes:'丁紫棠在首尔。下雨了。室外气温-1.3℃。'}];
 const smart=[{index:1,prefix:messagesHash(messages),storyDate:'2026-01-10'}];
 for(const options of [{},{weatherManualDate:true}]) {
  const e=deriveWeatherEngine({messages,storyDate:'2026-01-10',names,seed:'chat',smart,options});
  assert.equal(e.current.people[1].weather,e.forDate('2026-01-10').people[1].weather);assert.equal(e.current.people[1].temperature,-1.3);assert.equal(e.forDate('2026-01-10').people[1].temperature,-1.3);
 }
 const manual=deriveWeatherEngine({messages,storyDate:'2026-01-10',names,seed:'chat',options:{weatherManualDate:true}});
 assert.equal(manual.current.people[1].temperature,-1.3);assert.equal(manual.forDate('2026-01-10').people[1].temperature,-1.3);
 const history=deriveWeatherEngine({messages:[{mes:'2026-01-09。丁紫棠在首尔。晴天。'}, {mes:'次日。下雨了。'}],storyDate:'2026-01-10',names,seed:'chat'});
 assert.equal(history.forDate('2026-01-09').people[1].weather,'晴天');assert.equal(history.forDate('2026-01-10').people[1].weather,'雨');
});

test('相同地点天气的提示合并人名，不串异地或隐藏内容',()=>{
 const people=[{name:'小满',region:'首尔',place:'公寓',room:'卧室',weather:'雨',temperature:12},{name:'丁紫棠',region:'首尔',place:'公寓',room:'卧室',weather:'雨',temperature:12},{name:'林乔',region:'东京',place:'',room:'',weather:'晴',temperature:20}];
 const view=getWeatherPromptView({weather:{people},settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal(view.includes('小满、丁紫棠：首尔，雨，室外12℃'),true);assert.equal(view.includes('林乔：东京，晴，室外20℃'),true);
 assert.doesNotMatch(view,/公寓|卧室/);
 const custom=getWeatherPromptView({weather:{people},settings:{weatherMode:'custom',weatherTemplate:'天气记录：{内容}'}},'custom').actual;assert.equal(custom.startsWith('天气记录：'),true);assert.doesNotMatch(custom,/公寓|卧室/);
 const anonymous=people.slice(0,2).map(p=>({...p,region:'',place:'',room:''}));const hidden=getWeatherPromptView({weather:{people:anonymous},settings:{weatherMode:'notice'}},'notice').actual;assert.equal(hidden.includes('小满、丁紫棠'),false);
});


test('多人卡按实际人物而非卡名归档，明确多人不会组成伪名字',()=>{
 const card='主角：林乔、王晴\n林乔在东京的公寓。王晴在北京的办公室。';
 const e=deriveWeatherEngine({messages:[{mes:'2026-07-10。林乔和王晴在上海。'}],storyDate:'2026-07-10',names:{user:'小满',character:'群像合集'},card,seed:'chat'});
 const people=e.current.people;assert.equal(people.find(p=>p.id==='character').hasFacts,false);
 assert.equal(people.find(p=>p.id==='person:林乔')?.region,'上海');assert.equal(people.find(p=>p.id==='person:王晴')?.region,'上海');
 assert.equal(people.some(p=>p.name==='林乔和王晴'),false);
 const cardOnly=deriveWeatherEngine({messages:[{mes:'2026-07-10。'}],storyDate:'2026-07-10',names:{user:'小满',character:'群像合集'},card,seed:'chat'});
 assert.equal(cardOnly.current.people.find(p=>p.id==='character').hasFacts,false);assert.equal(cardOnly.current.people.find(p=>p.id==='person:林乔')?.region,'东京');assert.equal(cardOnly.current.people.find(p=>p.id==='person:王晴')?.region,'北京');
});


test('同在首尔不同地点后会合，不把角色卡中的伦敦背景误作当前位置',()=>{
 const messages=[
  {mes:'2026-07-10。小满是女主。丁紫棠是男主。'},
  {mes:'我在首尔的公司。气温8℃。你在首尔的江南区商场。',is_user:false},
  {mes:'你出去逛街。',is_user:false},
  {mes:'后来相遇了。',is_user:false},
 ];
 const card='小时候在首尔长大。曾在伦敦留学。喜欢伦敦品牌。现在住在首尔的公寓。';
 const e=deriveWeatherEngine({messages,storyDate:'2026-07-10',names,card,seed:'chat'}),user=e.current.people.find(p=>p.id==='user'),character=e.current.people.find(p=>p.id==='character');
 assert.equal(user.region,'首尔');assert.equal(character.region,'首尔');assert.equal(user.place,character.place);assert.equal(user.temperature,character.temperature);
 for(const text of ['她提到伦敦。','伦敦品牌很好看。','伦敦天气晴天。','接到伦敦的电话，你在伦敦。']) {
  const result=deriveWeatherEngine({messages:[...messages,{mes:text,is_user:false}],storyDate:'2026-07-10',names,card,seed:'chat'});
  assert.equal(result.current.people.find(p=>p.id==='user').region,'首尔');
 }
 const moved=deriveWeatherEngine({messages:[...messages,{mes:'她抵达伦敦。',is_user:false}],storyDate:'2026-07-10',names,card,seed:'chat'});
 assert.equal(moved.current.people.find(p=>p.id==='user').region,'伦敦');assert.equal(moved.current.people.find(p=>p.id==='character').region,'首尔');
});

test('第一第二人称依照发信者归属，明确会合不继承异地旧天气',()=>{
 const messages=[{mes:'2026-01-10。我在首尔的商场。下雨了。',is_user:true},{mes:'我在东京的办公室。晴天。',is_user:false},{mes:'我来到你身边。',is_user:false}];
 const e=deriveWeatherEngine({messages,storyDate:'2026-01-10',names,seed:'chat'}),user=e.current.people.find(p=>p.id==='user'),character=e.current.people.find(p=>p.id==='character');
 assert.equal(user.region,'首尔');assert.equal(character.region,'首尔');assert.equal(character.place,user.place);assert.equal(character.weather,'雨');
});

test('没有见面、约好见面及电话不会强行合并地点',()=>{
 const base=[{mes:'2026-01-10。小满在上海。丁紫棠在首尔。'}];
 for(const text of ['两人没有见面。','两人不能在一起。','两人不在一起。','他们约好在伦敦见面。','打电话说，你在伦敦。']) {
  const e=deriveWeatherEngine({messages:[...base,{mes:text,is_user:false}],storyDate:'2026-01-10',names,seed:'chat'});
  assert.equal(e.current.people.find(p=>p.id==='user').region,'上海');assert.equal(e.current.people.find(p=>p.id==='character').region,'首尔');
 }
});

test('角色卡历史和孤立城市提及不覆盖当前地点',()=>{
 const story=[{mes:'2026-01-10。丁紫棠在首尔。'}];
 for(const card of ['老家在上海。曾在伦敦留学。','大学在伦敦。伦敦品牌。','例如在伦敦工作。']) {
  const e=deriveWeatherEngine({messages:story,storyDate:'2026-01-10',names,card,seed:'chat'});assert.equal(e.current.people.find(p=>p.id==='character').region,'首尔');
 }
 const noStory=deriveWeatherEngine({messages:[{mes:'2026-01-10。'}],storyDate:'2026-01-10',names,card:'老家在上海。曾在伦敦留学。',seed:'chat'});assert.equal(noStory.current.people.find(p=>p.id==='character').region,'');
 const mentions=deriveWeatherEngine({messages:[...story,{mes:'他说喜欢伦敦品牌。'},{mes:'Londoner是个名字。'}],storyDate:'2026-01-10',names,seed:'chat'});assert.equal(mentions.current.people.find(p=>p.id==='character').region,'首尔');
});
