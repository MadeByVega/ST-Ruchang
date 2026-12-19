import test from 'node:test';
import assert from 'node:assert/strict';
import {sceneWeatherPeople,getWeatherPromptView,deriveWeatherEngine} from '../weather-context.js';
import {messagesHash} from '../timeline.js';

function sameScene(){return [
 {id:'user',name:'小满',region:'首尔',place:'',room:'',weather:'晴',temperature:7.2,temperatureMin:0.8,temperatureMax:8.2,indoorTemperature:null,locks:{location:true},simulated:{weather:false,temperature:true},climate:{type:'custom',weatherTypes:['clear']}},
 {id:'character',name:'沈知远',region:'',place:'',room:'',weather:'晴朗',temperature:null,temperatureMin:null,temperatureMax:null,indoorTemperature:null,locks:{location:false},simulated:{weather:false,temperature:false}},
];}

test('单一已知地区和相容天气共享展示值，不改原人物或假称个人地点',()=>{
 const input=sameScene(),before=JSON.stringify(input),view=sceneWeatherPeople(input);
 assert.equal(JSON.stringify(input),before);assert.equal(view===input,false);assert.equal(view[0]===input[0],false);
 assert.equal(view[1].weather,'晴');assert.equal(view[1].sceneRegion,'首尔');assert.equal(view[1].region,'');
 assert.equal(view[1].temperature,7.2);assert.equal(view[1].temperatureMin,0.8);assert.equal(view[1].temperatureMax,8.2);assert.equal(view[1].simulated.temperature,true);
 assert.equal(view[1].locks.location,false);assert.equal(view[1].room,'');assert.equal(view[1].indoorTemperature,null);
 view[0].locks.location=false;view[0].climate.weatherTypes.push('rain');assert.equal(input[0].locks.location,true);assert.equal(input[0].climate.weatherTypes.length,1);
});

test('不同地区、冲突天气和个人当日覆盖不被合并或传播',()=>{
 const diverse=[...sameScene(),{id:'other',name:'林乔',region:'东京',weather:'晴',temperature:12}];
 let view=sceneWeatherPeople(diverse);assert.equal(view[1].sceneRegion,'');assert.equal(view[1].temperature,null);assert.equal(view[2].region,'东京');
 const conflict=sameScene();conflict[1].weather='雨';view=sceneWeatherPeople(conflict);assert.equal(view[1].sceneRegion,'');assert.equal(view[1].weather,'雨');
 const override=sameScene();override[0].dayOverride=true;view=sceneWeatherPeople(override);assert.equal(view[1].sceneRegion,'');assert.equal(view[1].temperature,null);assert.equal(view[0].dayOverride,true);
 const personal=sameScene();personal[1].dayOverride=true;view=sceneWeatherPeople(personal);assert.equal(view[1].sceneRegion,'');assert.equal(view[1].temperature,null);
});

test('同城室外相容可补温度，零值有效，室内及房间从不共享',()=>{
 const people=[{id:'a',region:'首尔',place:'公寓',room:'卧室',weather:'晴天',temperature:0,temperatureMin:-1,temperatureMax:1,indoorTemperature:24},
  {id:'b',region:'首尔',place:'公司',room:'',weather:'晴朗',temperature:null,indoorTemperature:null}];
 const view=sceneWeatherPeople(people);assert.equal(view[0].weather,'晴');assert.equal(view[1].weather,'晴');assert.equal(view[1].temperature,0);
 assert.equal(view[1].temperatureMin,-1);assert.equal(view[1].temperatureMax,1);assert.equal(view[1].place,'公司');assert.equal(view[1].room,'');assert.equal(view[1].indoorTemperature,null);
 const hidden=sceneWeatherPeople([{id:'a',region:'',weather:null,temperature:0},{id:'b',region:'',weather:null,temperature:null}]);
 assert.equal(hidden[1].sceneRegion,'');assert.equal(hidden[1].temperature,null);assert.equal(hidden[1].weather,null);
});

test('提示合并重复天气，未知地点不被写成已知地点，模板和关闭开关仍生效',()=>{
 const people=sameScene(),state={weather:{people},settings:{weatherMode:'notice'}};
 const actual=getWeatherPromptView(state,'notice').actual;
 assert.equal(actual.includes('小满：首尔，晴，室外7.2℃'),true);assert.equal(actual.includes('沈知远：室外信息相同'),true);
 assert.equal(actual.includes('沈知远：首尔'),false);assert.equal((actual.match(/晴/g)||[]).length,1);
 const custom=getWeatherPromptView({...state,settings:{weatherMode:'custom',weatherTemplate:'天候记录：{内容}'}},'custom').actual;assert.equal(custom.startsWith('天候记录：'),true);
 assert.equal(getWeatherPromptView({...state,settings:{weatherMode:'notice',weatherInject:false}},'notice').actual,'');
});


const departureNames={user:'小满',character:'沈知远'};
const departureBase=[{mes:'2026-01-10。小满是女主。',is_user:true},{mes:'我在首尔的办公室。室内24℃。',is_user:true},{mes:'我在东京的公寓。室内19℃。',is_user:false}];
const departureEngine=(messages,extra={})=>deriveWeatherEngine({messages,storyDate:'2026-01-10',names:departureNames,seed:'chat',...extra});
const byId=(e,id)=>e.current.people.find(p=>p.id===id);

test('被请出、赶出或带离只清除对应人物旧场所，保留城市',()=>{
 for(const text of ['我在被保安请出办公室后站住。','我被保安请出了办公室。','被保安请出办公室。','我被赶出办公室。','我被带离办公室。']) {
  const e=departureEngine([...departureBase,{mes:text,is_user:true}]),p=byId(e,'user'),other=byId(e,'character');
  assert.equal(p.region,'首尔');assert.equal(p.place,'');assert.equal(p.room,'');assert.equal(p.indoorTemperature,null);
  assert.equal(other.region,'东京');assert.equal(other.place,'公寓');assert.equal(other.indoorTemperature,19);
  assert.equal(getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual.includes('被保安请出办公室'),false);
 }
 const she=departureEngine([...departureBase,{mes:'她在被保安请出办公室。',is_user:false}]);
 assert.equal(byId(she,'user').place,'');assert.equal(byId(she,'character').place,'公寓');
});

test('离场后明确新场所才落到干净地点，进入动作不作为地点',()=>{
 const e=departureEngine([...departureBase,{mes:'我被保安请出了办公室后进入商场。',is_user:true}]);
 assert.equal(byId(e,'user').region,'首尔');assert.equal(byId(e,'user').place,'商场');assert.equal(byId(e,'user').indoorTemperature,null);
 const entering=departureEngine([...departureBase,{mes:'我在缓缓进入办公室。',is_user:true}]);
 assert.equal(byId(entering,'user').place,'办公室');assert.equal(byId(entering,'user').place.includes('进入'),false);
});

test('否定和计划离场不清当前位置或室温',()=>{
 for(const text of ['我没有被保安请出办公室。','我不离开办公室。','我准备被保安带离办公室。','我不会被赶出办公室。','我没有被请出位于东京的办公室。']) {
  const e=departureEngine([...departureBase,{mes:text,is_user:true}]);
  assert.equal(byId(e,'user').region,'首尔');assert.equal(byId(e,'user').place,'办公室');assert.equal(byId(e,'user').indoorTemperature,24);
  assert.equal(byId(e,'character').place,'公寓');
 }
});

test('旧智能提取的动作片段不当地点，手动位置锁不被清洗',()=>{
 const messages=[...departureBase,{mes:'我被保安请出办公室。',is_user:true}];
 const smart=[{index:messages.length,prefix:messagesHash(messages),weatherPeople:[{name:'小满',region:'首尔',place:'被保安请出办公室',room:'被赶出卧室'}]}];
 const auto=departureEngine(messages,{smart});assert.equal(byId(auto,'user').place,'');assert.equal(byId(auto,'user').room,'');
 assert.equal(getWeatherPromptView({weather:auto.current,settings:{weatherMode:'notice'}},'notice').actual.includes('被保安请出办公室'),false);
 const manual={user:{location:{region:'首尔',place:'被保安请出办公室',room:''}}};
 const locked=departureEngine(messages,{manual});assert.equal(byId(locked,'user').place,'被保安请出办公室');assert.equal(byId(locked,'user').locks.location,true);
 assert.equal(getWeatherPromptView({weather:locked.current,settings:{weatherMode:'notice'}},'notice').actual.includes('被保安请出办公室'),false);
});
