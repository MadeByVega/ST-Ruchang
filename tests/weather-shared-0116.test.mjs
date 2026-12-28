import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,sceneWeatherPeople,getWeatherPromptView,hasSeparateOutdoorScenes} from '../weather-context.js';
import {weatherRegionId} from '../weather-context.js';

const names={user:'甲',character:'乙'};
const make=(messages,extra={})=>deriveWeatherEngine({messages:messages.map(m=>typeof m==='string'?{mes:m}:m),names,seed:'shared',
 options:{weatherRegion:false,weatherPlace:false},...extra});
const by=(engine,id)=>engine.current.people.find(p=>p.id===id);
const byView=(people,id)=>sceneWeatherPeople(people).find(p=>p.id===id);

test('同地先选可靠天气，再统一副本，原数据和个人室温不变',()=>{
 const input=[{id:'user',name:'甲',outdoorGroupId:'g1',outdoorLocationKind:'region',weather:'晴',temperature:22,temperatureMin:18,temperatureMax:25,indoorTemperature:21,simulated:{weather:true,temperature:true},outdoorSources:{weather:'simulated',temperature:'simulated'},locks:{}},
  {id:'character',name:'乙',outdoorGroupId:'g1',outdoorLocationKind:'region',weather:'阴',temperature:24,temperatureMin:null,temperatureMax:null,indoorTemperature:26,simulated:{weather:false,temperature:false},outdoorSources:{weather:'story',temperature:'story'},locks:{}}];
 const before=JSON.stringify(input),view=sceneWeatherPeople(input);
 assert.equal(JSON.stringify(input),before);
 for(const p of view){assert.equal(p.weather,'阴');assert.equal(p.temperature,24);assert.equal(p.temperatureMin,null);assert.equal(p.temperatureMax,null);}
 assert.deepEqual(view.map(p=>p.indoorTemperature),[21,26]);assert.equal(input[0].temperature,22);assert.equal(input[1].temperature,24);
 const text=getWeatherPromptView({weather:{people:input},settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal((text.match(/室外24℃/g)||[]).length,1);assert.doesNotMatch(text,/室外22℃|g1/);
});

test('单日和持续校正高于明文与模拟，同级以玩家为准',()=>{
 const data=[{id:'user',outdoorGroupId:'g1',weather:'晴',temperature:22,outdoorSources:{weather:'story',temperature:'story'},simulated:{}},
  {id:'character',outdoorGroupId:'g1',weather:'雨',temperature:18,outdoorSources:{weather:'day',temperature:'day'},dayOverride:true,simulated:{}}];
 let view=sceneWeatherPeople(data);assert.deepEqual(view.map(p=>[p.weather,p.temperature]),[['雨',18],['雨',18]]);
 data[0].outdoorSources={weather:'lock',temperature:'lock'};data[0].locks={weather:true,temperature:true};
 view=sceneWeatherPeople(data);assert.deepEqual(view.map(p=>[p.weather,p.temperature]),[['晴',22],['晴',22]]);
 assert.equal(data[1].dayOverride,true);assert.equal(data[1].weather,'雨');
});

test('明确共同 NOW 让无地点玩家看到共享天气，原玩家和隐藏地点不变',()=>{
 const e=make(['2026-06-15。NOW｜明月宫寝殿外间议事厅｜晴｜室外7℃。']);
 const user=by(e,'user'),character=by(e,'character'),view=byView(e.current.people,'user');
 assert.equal(user.temperature,null);assert.equal(user.region,'');assert.equal(user.place,'');assert.equal(character.sharedOutdoor,true);
 assert.equal(view.weather,'晴');assert.equal(view.temperature,7);assert.equal(view.region,'');assert.equal(view.place,'');assert.equal(view.hasFacts,true);
 assert.doesNotMatch(JSON.stringify(e.current),/明月宫|议事厅/);
 const text=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal((text.match(/室外7℃/g)||[]).length,1);assert.doesNotMatch(text,/明月宫|议事厅|g\d+/);
});

test('角色单独异地天气不变成没有信息的玩家天气',()=>{
 const e=make(['2026-06-15。乙在东京。天气：阴。室外24℃。']);
 assert.equal(by(e,'character').sharedOutdoor,false);assert.equal(byView(e.current.people,'user').temperature,null);
 const text=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.doesNotMatch(text,/甲/);
});

test('新格式两人各有独立天气但没有同场依据，不互相覆盖',()=>{
 const input=[{id:'user',name:'甲',outdoorGroupId:null,sharedOutdoor:false,weather:'晴',temperature:22,
  outdoorSources:{weather:'story',temperature:'story'},simulated:{weather:false,temperature:false}},
  {id:'character',name:'乙',outdoorGroupId:null,sharedOutdoor:false,weather:'雨',temperature:18,
   outdoorSources:{weather:'lock',temperature:'lock'},locks:{weather:true,temperature:true},simulated:{weather:false,temperature:false}}];
 const before=JSON.stringify(input),view=sceneWeatherPeople(input);
 assert.equal(JSON.stringify(input),before);assert.deepEqual(view.map(p=>[p.weather,p.temperature]),[['晴',22],['雨',18]]);
 assert.deepEqual(view.map(p=>p.outdoorGroupId),[null,null]);
 const text=getWeatherPromptView({weather:{people:input},settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal(hasSeparateOutdoorScenes(input),false);assert.match(text,/甲：晴，室外22℃/);assert.doesNotMatch(text,/乙：雨|室外18℃|室外信息相同/);
});

test('只在确切不同城市或明确不同人工场所时判定异地',()=>{
 const p=(id,kind,group,extra={})=>({id,outdoorLocationKind:kind,outdoorGroupId:group,...extra});
 assert.equal(hasSeparateOutdoorScenes([p('user','region','g1'),p('character','region','g2')]),true);
 assert.equal(hasSeparateOutdoorScenes([p('user','region','g1'),p('character','place','g2')]),false);
 assert.equal(hasSeparateOutdoorScenes([p('user','place','g1'),p('character','place','g2')]),false);
 assert.equal(hasSeparateOutdoorScenes([p('user',null,null),p('character',null,null)]),false);
 assert.equal(hasSeparateOutdoorScenes([{id:'user',region:'北京'},{id:'character',region:'上海'}]),true);
 assert.equal(hasSeparateOutdoorScenes([{id:'user',region:'王都'},{id:'character',region:'楼兰'}]),false);
 assert.equal(hasSeparateOutdoorScenes([p('user','place','g1',{locks:{location:true},outdoorManualPlace:true}),
  p('character','place','g2',{locks:{location:true},outdoorManualPlace:true})]),true);
});

test('不同人工场所明确分开，相同宫殿不同房间保持同场',()=>{
 const separate={user:{location:{region:'首尔',place:'青玉宫',room:''}},character:{location:{region:'首尔',place:'明月宫',room:''}}};
 const apart=make(['2026-06-15。NOW｜明月宫。'],{manual:separate});
 assert.equal(hasSeparateOutdoorScenes(apart.current.people),true);assert.notEqual(by(apart,'user').outdoorGroupId,by(apart,'character').outdoorGroupId);
 const together={user:{location:{region:'首尔',place:'明月宫',room:'寝殿'}},character:{location:{region:'首尔',place:'明月宫·外殿',room:''}}};
 const same=make(['2026-06-15。NOW｜明月宫。'],{manual:together});
 assert.equal(hasSeparateOutdoorScenes(same.current.people),false);assert.equal(by(same,'user').outdoorGroupId,by(same,'character').outdoorGroupId);
});

test('NOW 与记忆路径粗细不同仍按同宫殿识别，不把宫殿当城市',()=>{
 for(const location of ['朝晖殿·内室','王都·朝晖殿']){
  const memoryScene={index:0,source:'local',text:`玩家位置：${location}\n天气：晴\n气温：22℃`};
  const e=make(['2026-06-15。NOW｜朝晖殿西间议事厅｜戌时四刻。'],{memoryScene});
  const a=by(e,'user'),b=by(e,'character');
  assert.equal(hasSeparateOutdoorScenes(e.current.people),false);assert.equal(a.outdoorGroupId,b.outdoorGroupId);
  assert.doesNotMatch(JSON.stringify(e.current),/王都|朝晖殿|议事厅|内室/);
 }
});

test('共同场景的王城与地区粗细不同不算两个城市',()=>{
 const memoryScene={index:0,source:'local',text:'玩家位置：星汀·朝晖殿'};
 const e=make(['2026-06-15。NOW｜星汀王城·朝晖殿｜戌时四刻。'],{memoryScene});
 assert.equal(hasSeparateOutdoorScenes(e.current.people),false);assert.equal(by(e,'user').outdoorGroupId,by(e,'character').outdoorGroupId);
});

test('普通同城统一副本但保留各自校正，历史异地按当天判断',()=>{
 const manual={user:{weather:{value:'晴'},temperature:{value:22}},character:{weather:{value:'阴'},temperature:{value:24}}};
 const regionManual={[weatherRegionId('首尔')]:{weather:{value:'晴'},temperature:{value:22}}};
 const e=make(['2026-06-14。甲在首尔。乙在东京。','2026-06-15。甲和乙在首尔。'],{manual,regionManual});
 const old=e.forDate('2026-06-14'),current=e.current,before=JSON.stringify(current.people);
 assert.equal(hasSeparateOutdoorScenes(old.people),true);assert.equal(hasSeparateOutdoorScenes(current.people),false);
 assert.equal(by(e,'user').temperature,22);assert.equal(by(e,'character').temperature,24);
 const view=sceneWeatherPeople(current.people);assert.deepEqual(view.map(p=>p.temperature),[22,22]);assert.equal(JSON.stringify(current.people),before);
 const text=getWeatherPromptView({weather:current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal((text.match(/室外22℃/g)||[]).length,1);assert.doesNotMatch(text,/室外24℃|g\d+/);
});

test('明确会合或两人同在一个房间，即使没有城市也能共享天气',()=>{
 for(const clause of ['两人在房间。','甲和乙在房间。']){
  const e=make([`2026-06-15。${clause}天气：晴。室外7℃。`]);
  const a=by(e,'user'),b=by(e,'character');
  assert.equal(a.sharedOutdoor,true);assert.equal(b.sharedOutdoor,true);assert.equal(a.outdoorGroupId,b.outdoorGroupId);
  const view=sceneWeatherPeople(e.current.people);assert.deepEqual(view.map(p=>[p.weather,p.temperature]),[['晴',7],['晴',7]]);
 }
});

test('不同明确城市即使 NOW 存在也不共用天气',()=>{
 const e=make(['2026-06-15。甲在首尔。乙在东京。NOW｜宫殿｜晴。']);
 const a=by(e,'user'),b=by(e,'character');assert.notEqual(a.outdoorGroupId,b.outdoorGroupId);
 assert.equal(a.sharedOutdoor,false);assert.equal(b.sharedOutdoor,false);
 const v=sceneWeatherPeople(e.current.people);assert.notEqual(v[0].outdoorGroupId,v[1].outdoorGroupId);
});

test('相同宫殿的不同房间、或只有一方知道城市，归入同一场景',()=>{
 for(const place of ['明月宫','明月宫寝殿外间议事厅','明月宫·议事厅']){
  const manual={user:{location:{region:'首尔',place:'明月宫',room:'寝殿'},weather:{value:'晴'},temperature:{value:7}},
   character:{location:{region:'',place,room:''}}};
  const e=make(['2026-06-15。NOW｜明月宫寝殿。'],{manual});
  const a=by(e,'user'),b=by(e,'character');assert.equal(a.outdoorGroupId,b.outdoorGroupId);
  const v=sceneWeatherPeople(e.current.people);assert.equal(v[0].temperature,7);assert.equal(v[1].temperature,7);
  assert.equal(a.region,'');assert.equal(b.region,'');assert.doesNotMatch(JSON.stringify(e.current),/首尔|明月宫/);
 }
});

test('共同 NOW 中一方仅有城市、一方仅有场所仍同场，私密地点不外传',()=>{
 const e=make([{mes:'2026-06-15。甲在首尔。天气：晴。室外7℃。',is_user:true},
  'NOW｜明月宫寝殿外间议事厅｜阴｜室外9℃。']);
 const a=by(e,'user'),b=by(e,'character');assert.equal(a.outdoorGroupId,b.outdoorGroupId);assert.equal(b.sharedOutdoor,true);
 const v=sceneWeatherPeople(e.current.people);assert.deepEqual(v.map(x=>[x.weather,x.temperature]),[['晴',7],['晴',7]]);
 assert.equal(e.current.regions[0].region,'首尔');
 assert.doesNotMatch(JSON.stringify(e.current.people),/首尔|明月宫|议事厅/);
 assert.doesNotMatch(JSON.stringify(e.current.regions),/明月宫|议事厅/);
 assert.doesNotMatch(getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual,/首尔|明月宫|议事厅/);
});

test('多组明确地区与未知人物不能通过缺失地点桥接',()=>{
 const data=[{id:'user',outdoorGroupId:'g1',outdoorLocationKind:'region',weather:'晴',temperature:7},
  {id:'character',outdoorGroupId:null,outdoorLocationKind:null,weather:'雨',temperature:12},
  {id:'person:丙',outdoorGroupId:'g2',outdoorLocationKind:'region',weather:'雪',temperature:-2}];
 const view=sceneWeatherPeople(data);assert.deepEqual(view.map(p=>p.temperature),[7,12,-2]);assert.equal(view[1].outdoorGroupId,null);
});

test('旧数据不同编号与两处不同手动地点不会仅因都有天气而合并',()=>{
 const old=[{id:'user',outdoorGroupId:'g1',weather:'晴',temperature:7},
  {id:'character',outdoorGroupId:'g2',weather:'雨',temperature:12}];
 let view=sceneWeatherPeople(old);assert.deepEqual(view.map(p=>p.temperature),[7,12]);assert.notEqual(view[0].outdoorGroupId,view[1].outdoorGroupId);
 const places=[{id:'user',outdoorGroupId:'g1',outdoorLocationKind:'place',weather:'晴',temperature:7,locks:{location:true}},
  {id:'character',outdoorGroupId:'g2',outdoorLocationKind:'place',weather:'雨',temperature:12,locks:{location:true}}];
 view=sceneWeatherPeople(places);assert.deepEqual(view.map(p=>p.temperature),[7,12]);assert.notEqual(view[0].outdoorGroupId,view[1].outdoorGroupId);
 const manual={user:{location:{region:'',place:'青玉宫',room:''},temperature:{value:7}},character:{location:{region:'',place:'明月宫',room:''},temperature:{value:12}}};
 const locked=make(['2026-06-15。NOW｜明月宫。'],{manual});
 assert.notEqual(by(locked,'user').outdoorGroupId,by(locked,'character').outdoorGroupId);assert.equal(by(locked,'character').sharedOutdoor,false);
});

test('共同场景后明确一人换场所，公共标记消退',()=>{
 const e=make(['2026-06-15。NOW｜明月宫｜晴｜室外7℃。','乙来到云台客栈。']);
 assert.equal(by(e,'character').sharedOutdoor,false);assert.equal(byView(e.current.people,'user').temperature,null);
});

test('共同 NOW 按历史快照保留，之后明确分地与重抽不会沿用',()=>{
 const messages=['2026-06-14。NOW｜明月宫｜晴｜室外7℃。','2026-06-15。乙在东京。天气：雨。'];
 const e=make(messages),old=e.forDate('2026-06-14');
 assert.equal(old.people.find(p=>p.id==='character').sharedOutdoor,true);assert.equal(by(e,'character').sharedOutdoor,false);
 const withdrawn=make(['2026-06-15。乙在东京。天气：雨。']);assert.equal(by(withdrawn,'character').sharedOutdoor,false);
 assert.equal(byView(withdrawn.current.people,'user').weather,null);
});
