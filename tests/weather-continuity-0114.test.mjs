import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView} from '../weather-context.js';

const names={user:'小满',character:'丁紫棠'};
const make=(messages,extra={})=>deriveWeatherEngine({messages:messages.map(m=>typeof m==='string'?{mes:m}:m),names,seed:'continuity',...extra});
const p=(engine,id='character')=>engine.current.people.find(x=>x.id===id);

test('隐藏场所的真实形状有当地天气，不暴露场所',()=>{
 const text='<bbs_start>天星历四百一十七年夏·申时四刻</bbs_start>\n<content>斜阳。你坐在寝殿。</content>\n<bbs_end>天星历四百一十七年夏·酉时初刻</bbs_end>\n<mise-en-scene>\nNOW｜明月宫寝殿外间议事厅，天星历四百一十七年夏·酉时初刻，暮色掌灯\n</mise-en-scene>\n<GM变量>{"世界":{"日期":"天星历417-6-15"}}</GM变量>';
 const e=make([text],{options:{weatherPlace:false}}),v=p(e);
 assert.equal(e.current.date,'0417-06-15');assert.equal(e.current.time,'酉时初刻');
 assert.equal(v.region,'');assert.equal(v.place,'');assert.equal(v.room,'');assert.equal(v.hasHiddenPlace,true);
 assert.ok(v.weather);assert.ok(Number.isFinite(v.temperature));assert.equal(v.simulated.temperature,true);
 assert.doesNotMatch(JSON.stringify(e.current),/明月宫|议事厅|寝殿/);
});

test('只有季节时辰也能稳定估算，不虚构剧情日期或地址',()=>{
 const messages=['NOW｜夏｜酉时初刻'],a=make(messages),b=make(messages);
 assert.equal(a.current.date,null);assert.equal(p(a).region,'');assert.equal(p(a).place,'');
 assert.ok(p(a).weather);assert.ok(Number.isFinite(p(a).temperature));assert.equal(p(a).temperature,p(b).temperature);
 const without=make(['随便聊聊天。']);assert.equal(p(without).temperature,null);assert.equal(p(without,'user').temperature,null);
});

test('确定日期和当前地点可估算；明文与手动值优先',()=>{
 const base=['2026-06-15。NOW｜明月宫寝殿外间议事厅。'];
 const inferred=p(make(base));assert.ok(Number.isFinite(inferred.temperature));assert.equal(inferred.simulated.temperature,true);
 const observed=p(make(['2026-06-15。NOW｜明月宫寝殿外间议事厅｜晴｜室外7℃。']));
 assert.equal(observed.temperature,7);assert.equal(observed.simulated.temperature,false);
 const locked=p(make(base,{manual:{character:{weather:{value:'雪'},temperature:{value:-5}}}}));
 assert.equal(locked.weather,'雪');assert.equal(locked.temperature,-5);
});

test('人物沿用自己的城市，换场所不串异地或丢同一天气',()=>{
 const messages=[{mes:'2026-06-15。小满在首尔的办公室。天气：晴。室外8℃。',is_user:true},
  {mes:'丁紫棠在东京的公寓。'},{mes:'NOW｜书房',is_user:true}];
 const e=make(messages),u=p(e,'user'),c=p(e);
 assert.equal(u.region,'首尔');assert.equal(u.weather,'晴');assert.equal(u.temperature,8);assert.equal(c.region,'东京');
 const left=make([...messages,{mes:'小满离开首尔。',is_user:true}]);assert.equal(p(left,'user').region,'');assert.equal(p(left).region,'东京');
 const rollback=make(messages.slice(0,2));assert.equal(p(rollback,'user').region,'首尔');assert.equal(p(rollback,'user').place,'办公室');
 const newChat=make(['NOW｜夏｜酉时初刻']);assert.equal(p(newChat,'user').region,'');assert.equal(p(newChat).region,'');
});

test('合卡没有明确人物时只提供当前场景天候，不把地点写入任何人',()=>{
 const options={names:{user:'小满',character:'群像合集'},card:'主角：林乔、霖',options:{weatherPlace:false}};
 const e=make(['NOW｜明月宫寝殿外间议事厅，天星历四百一十七年夏·酉时初刻'],options),u=p(e,'user');
 assert.equal(u.region,'');assert.equal(u.place,'');assert.equal(u.hasHiddenPlace,true);assert.ok(Number.isFinite(u.temperature));
 assert.equal(e.current.people.filter(x=>x.id!=='user').every(x=>!x.region&&!x.place&&x.temperature==null),true);
 assert.doesNotMatch(JSON.stringify(e.current),/明月宫|议事厅/);
});

test('合卡已有玩家位置或明确天气时，不用无主语场景覆盖',()=>{
 const options={names:{user:'小满',character:'群像合集'},card:'主角：林乔、霖'};
 const e=make([{mes:'2026-06-15。小满在首尔。',is_user:true},'NOW｜明月宫寝殿外间议事厅，天星历四百一十七年夏·酉时初刻'],options);
 assert.equal(p(e,'user').region,'首尔');assert.equal(p(e,'user').place,'');
 assert.equal(e.current.people.filter(x=>x.id!=='user').every(x=>!x.region&&!x.place),true);
});

test('背景开场和唯一场所映射可补城市，冲突与无匹配不猜',()=>{
 const text='2026-06-15。NOW｜月华宫寝殿外间议事厅。';
 assert.equal(p(make([text],{card:'故事开场在楼兰。'})).region,'楼兰');
 assert.equal(p(make([text],{card:'月华宫位于楼兰，另一个王宫在长安。'})).region,'楼兰');
 assert.equal(p(make([text],{card:'月华宫位于楼兰。月华宫位于长安。'})).region,'');
 assert.equal(p(make([text],{card:'地区：楼兰、长安。'})).region,'');
 assert.equal(p(make([text],{card:'明光宫位于楼兰。'})).region,'');
 assert.equal(p(make([text],{card:'明光宫位于北京。'})).region,'');
 assert.equal(p(make([text],{card:'月华宫位于北京，明光宫位于上海。'})).region,'北京');
 assert.equal(p(make([text],{card:'曾经月华宫位于楼兰。'})).region,'');
});

test('隐私开关和关闭自动识别仍生效',()=>{
 const text='2026-06-15。NOW｜楼兰·王宫。';
 const e=make([text],{options:{weatherPlace:false,weatherRegion:false,weatherTemperature:false,weatherCondition:false}}),v=p(e);
 assert.equal(v.region,'');assert.equal(v.place,'');assert.equal(v.weather,null);assert.equal(v.temperature,null);assert.equal(v.hasHiddenPlace,true);
 assert.equal(e.current.regions[0].region,'楼兰');assert.equal(e.current.regions[0].weather,null);assert.equal(e.current.regions[0].temperature,null);
 assert.doesNotMatch(JSON.stringify(e.current.regions),/王宫/);
 assert.doesNotMatch(JSON.stringify(e.current.people),/楼兰|王宫/);
 assert.doesNotMatch(getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice',weatherCondition:false,weatherTemperature:false,weatherIndoor:false}},'notice').actual,/楼兰|王宫/);
 const disabled=make([text],{options:{weatherAuto:false}});assert.equal(p(disabled).temperature,null);assert.equal(p(disabled).region,'');
});
