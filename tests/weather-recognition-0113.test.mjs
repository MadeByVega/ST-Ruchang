import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine, getWeatherPromptView, worldClimateHints} from '../weather-context.js';
import {simulateWeather} from '../weather.js';

const names={user:'小满',character:'丁紫棠'};
const make=(messages,extra={})=>deriveWeatherEngine({messages:messages.map(m=>typeof m==='string'?{mes:m}:m),names,seed:'local',...extra});
const person=(engine,id='character')=>engine.current.people.find(p=>p.id===id);
const generic=(date,region,place)=>simulateWeather({date,location:{region,place},seed:'local',estimate:true}).temperature;

test('架空地点状态行和 NOW 可直接读取，不需要公历日期',()=>{
 for(const text of ['地点：楼兰·王宫｜晴｜室外-3℃｜室内24℃','楼兰｜永安三年腊月初七｜卯时｜晴｜室外-3℃｜室内24℃']){
  const p=person(make([text]));
  assert.equal(p.region,'楼兰');assert.equal(p.weather,'晴');assert.equal(p.temperature,-3);assert.equal(p.indoorTemperature,24);
 }
 const p=person(make(['NOW｜楼兰王城·王宫 21:45 晴 7℃']));
 assert.deepEqual([p.region,p.place,p.weather,p.temperature],['楼兰王城','王宫','晴',7]);
 assert.equal(p.simulated.weather,false);assert.equal(p.simulated.temperature,false);
});

test('NOW 不要求地点在首项，时间天气和标签都不能变成地区',()=>{
 for(const text of ['NOW｜2026-06-15 21:30｜楼兰·王宫｜晴｜7℃','NOW｜酉时初刻｜楼兰·王宫']){
  const p=person(make([text]));assert.equal(p.region,'楼兰');assert.equal(p.place,'王宫');
 }
 for(const text of ['NOW｜晴 7℃','NOW｜酉时初刻｜天气：晴｜7℃','NOW｜地点｜晴 7℃']){
  const p=person(make([text]));assert.equal(p.region,'');assert.equal(p.place,'');
 }
 const e=make(['GM笔记｜地点：旧城·王宫｜室外39℃\n暗线｜地点：暗城·书院｜室外35℃\nNOW｜楼兰·王宫｜晴｜7℃']);
 assert.deepEqual([person(e).region,person(e).place,person(e).temperature],['楼兰','王宫',7]);
});

test('直接读到的室内室外温度相互独立，体温不作为天气',()=>{
 const p=person(make(['地点：楼兰·王宫。室内24℃ 室外-3℃。体温37℃。']));
 assert.equal(p.temperature,-3);assert.equal(p.indoorTemperature,24);
 const q=person(make(['地点：楼兰·王宫。体温37℃。']));assert.equal(q.temperature,null);
});

test('明确姓名的架空地区与温度分开，同城天气合并提示',()=>{
 const e=make(['小满在楼兰·王宫，室外-3℃，室内24℃。丁紫棠在玉京·书院，室外7℃，室内20℃。']);
 const u=person(e,'user'),c=person(e);
 assert.deepEqual([u.region,u.place,u.temperature,u.indoorTemperature],['楼兰','王宫',-3,24]);
 assert.deepEqual([c.region,c.place,c.temperature,c.indoorTemperature],['玉京','书院',7,20]);
 const shared=make(['小满在楼兰·王宫，室外-3℃。丁紫棠在楼兰·书院。']);
 assert.equal(person(shared,'user').temperature,-3);assert.equal(person(shared).temperature,-3);
 const text=getWeatherPromptView({weather:shared.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.equal((text.match(/室外-3℃/g)||[]).length,1);
});

test('旁人、计划、回忆、电话与 NEXT/CAL 不改变当前人物',()=>{
 const e=make(['小满在楼兰·王宫，室外-3℃。丁紫棠在玉京·书院，室外7℃。',
  '路人在沙州·客栈，室外40℃。王晴：地点：沙州·客栈｜室外40℃。回忆里丁紫棠在旧都·皇宫。小满准备去月城·酒馆。小满不在水城·王宫。',
  '小满给丁紫棠打电话，丁紫棠在云城·王宫。',
  'NEXT｜风城·王宫｜晴｜室外30℃\nCAL｜水城·王宫｜雨｜室外25℃']);
 assert.deepEqual([person(e,'user').region,person(e,'user').temperature],['楼兰',-3]);
 assert.deepEqual([person(e).region,person(e).temperature],['玉京',7]);
 assert.equal(e.current.people.length,2);
});

test('场所独立识别，注释草稿和变量中的暗线不覆盖 NOW',()=>{
 const msg='<bbs_start>炎曜历四百一十七年夏·申时四刻</bbs_start>\n<content><!-- draft:P1 地点：暗城·王宫｜雨｜室外38℃ --></content>\n<bbs_end>炎曜历四百一十七年夏·酉时初刻</bbs_end>\n<mise-en-scene>\nNOW｜金曜宫寝殿外间议事厅，炎曜历四百一十七年夏·酉时初刻，暮色掌灯\nNEXT｜旧城·王宫｜晴｜室外30℃\n</mise-en-scene>\n<GM变量>{"世界":{"日期":"炎曜历417-6-15"},"GM调度":{"暗线_更新":{"地点":"暗城·王宫","温度":"38℃"}}}</GM变量>';
 const e=make([msg]),p=person(e);
 assert.equal(p.region,'');assert.equal(p.place,'金曜宫寝殿外间议事厅');assert.equal(p.simulated.temperature,true);assert.notEqual(p.temperature,38);
 assert.equal(e.current.date,'0417-06-15');assert.equal(e.current.time,'酉时初刻');
});

test('状态字段中的动作不成为地区',()=>{
 const p=person(make(['NOW｜我站在楼兰王宫 21:45 晴 7℃']));
 assert.equal(p.region,'');assert.doesNotMatch(p.place,/我站在/);
});

test('单人卡前文路人不屏蔽独立 NOW，合卡无指向不强派人物',()=>{
 const msg='<content>路人在沙州。远处的侍卫仍在门外。</content>\n<bbs_end>炎曜历四百一十七年夏·酉时初刻</bbs_end>\n<mise-en-scene>\nGM笔记｜稍后再议\nNOW｜金曜宫寝殿外间议事厅，炎曜历四百一十七年夏·酉时初刻，暮色掌灯\n</mise-en-scene>';
 const single=make([msg],{storyDate:'0417-06-15',options:{weatherPlace:true}});
 assert.equal(person(single).place,'金曜宫寝殿外间议事厅');assert.equal(single.current.time,'酉时初刻');
 const group=make([msg],{names:{user:'小满',character:'群像合集'},card:'主角：林乔、霖',storyDate:'0417-06-15',options:{weatherPlace:true}});
 assert.equal(group.current.people.every(p=>!p.region&&!p.place&&!p.room),true);
});

test('隐私开关、手动地点锁与历史仍按现有规则生效',()=>{
 const messages=['2026-01-09。丁紫棠在楼兰·王宫。天气：晴。室外-3℃。',
  '2026-01-10。丁紫棠在玉京·书院。天气：阴。室外7℃。'];
 const e=make(messages);assert.equal(e.forDate('2026-01-09').people.find(p=>p.id==='character').region,'楼兰');
 assert.equal(person(e).region,'玉京');
 const hidden=make(messages,{options:{weatherRegion:false,weatherPlace:false,weatherTemperature:false}});
 const view=getWeatherPromptView({weather:hidden.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.doesNotMatch(view,/玉京|书院|7℃/);
 const locked=make(messages,{manual:{character:{location:{region:'手动城',place:'居所',room:''}}}});
 assert.equal(person(locked).region,'手动城');assert.equal(person(locked).place,'居所');
});

test('时辰参与模拟，真实读数始终优先',()=>{
 const args={date:'2026-01-10',location:{region:'楼兰'},seed:'clock',climate:{type:'temperate'}};
 assert.notEqual(simulateWeather({...args,time:'卯时'}).temperature,simulateWeather({...args,time:'酉时初刻'}).temperature);
 assert.equal(simulateWeather({...args,time:'酉时初刻',temperature:-3}).temperature,-3);
 const e=make(['2026-01-09。地点：楼兰·王宫｜卯时。','2026-01-10。地点：楼兰·王宫｜酉时初刻。'],{manual:{character:{climate:{type:'temperate'}}}});
 assert.equal(e.forDate('2026-01-09').time,'卯时');assert.equal(e.current.time,'酉时初刻');
});

test('可选记忆只补同楼缺项，后续剧情继续推进并保留历史',()=>{
 const messages=[{mes:'小满在楼兰。'},{mes:'2026-06-16。小满在玉京·书院。天气：阴。室外8℃。'}];
 const memoryScene={index:0,source:'local',text:'日期：2026-06-15\n时间：酉时初刻\n场景位置：楼兰·王宫\n天气：晴\n气温：7°C'};
 const before=JSON.stringify(messages),e=make(messages,{memoryScene}),old=e.forDate('2026-06-15');
 assert.equal(JSON.stringify(messages),before);assert.equal(old.time,'酉时初刻');
 const p=old.people.find(x=>x.id==='user');assert.deepEqual([p.region,p.place,p.weather,p.temperature],['楼兰','王宫','晴',7]);
 const current=person(e,'user');assert.deepEqual([current.region,current.place,current.weather,current.temperature],['玉京','书院','阴',8]);
});

test('记忆不能覆盖同楼明确事实或手动锁，地点冲突不拼接',()=>{
 const memoryScene={index:0,source:'local',text:'日期：2026-06-15\n时间：卯时\n玩家位置：玉京·书院\n场景位置：玉京·书院\n天气：雪\n气温：-3°C'};
 const e=make(['2026-06-15。小满在楼兰·王宫。天气：晴。室外7℃。晚上。'],{memoryScene});
 const p=person(e,'user');assert.deepEqual([p.region,p.place,p.weather,p.temperature],['楼兰','王宫','晴',7]);assert.equal(e.current.time,'晚上');
 const locked=make(['小满在楼兰。'],{memoryScene,manual:{user:{location:{region:'手动城',place:'居所',room:''},temperature:{value:12}}}});
 assert.equal(person(locked,'user').region,'手动城');assert.equal(person(locked,'user').temperature,12);
});

test('记忆中的玩家位置只属于玩家，未指向人物的场景不强行归属',()=>{
 const memoryScene={index:0,source:'local',text:'日期：2026-06-15\n时间：卯时\n玩家位置：明月宫\n场景位置：楼兰·王宫\n天气：晴\n气温：7°C'};
 const e=make(['普通聊天。'],{memoryScene});
 assert.equal(person(e,'user').place,'明月宫');assert.equal(person(e,'user').region,'');
 assert.equal(person(e).region,'');assert.equal(person(e).place,'');assert.equal(person(e).weather,null);
 assert.equal(e.current.date,'2026-06-15');assert.equal(e.current.time,'卯时');
 const missing=make(['普通聊天。'],{memoryScene:{...memoryScene,index:1}});
 assert.equal(person(missing,'user').place,'');assert.equal(missing.current.date,null);
 const disabled=make(['普通聊天。'],{memoryScene,options:{weatherAuto:false}});
 assert.equal(person(disabled,'user').place,'');
});

test('架空地区明确气候优先，缺少气候时使用场景估算',()=>{
 for(const hint of ['当地气候：干燥','这里是沙漠气候','当地常年炎热']){
  const p=person(make([`0003-12-07。NOW｜楼兰·王宫｜卯时｜${hint}`]));
  assert.ok(Number.isFinite(p.temperature));assert.equal(p.simulated.temperature,true);
 }
 const noHint=person(make(['0003-12-07。NOW｜楼兰·王宫｜夏']));assert.equal(noHint.temperature,generic('0003-12-07','楼兰','王宫'));
 const noRegion=person(make(['0003-12-07。NOW｜王宫｜当地气候：干燥']));assert.equal(noRegion.region,'');assert.equal(noRegion.temperature,generic('0003-12-07','','王宫'));
 const remembered=person(make(['0003-12-07。NOW｜楼兰·王宫。回忆里当地常年炎热。']));assert.equal(remembered.temperature,generic('0003-12-07','楼兰','王宫'));
 const card=person(make(['0003-12-07。NOW｜楼兰·王宫。'],{card:'家乡在楼兰，那里当地气候：干燥。'}));assert.equal(card.temperature,generic('0003-12-07','楼兰','王宫'));
});

test('场景气候只随明确人物及地区生效，换地区清除并保留历史',()=>{
 const e=make(['2026-06-15。小满在楼兰·王宫。当地气候：干燥。丁紫棠在玉京·书院。',
  '2026-06-16。小满在青城·客栈。']);
 const old=e.forDate('2026-06-15'),u=old.people.find(x=>x.id==='user'),c=old.people.find(x=>x.id==='character');
 assert.ok(Number.isFinite(u.temperature));assert.equal(c.temperature,generic('2026-06-15','玉京','书院'));assert.equal(person(e,'user').region,'青城');assert.equal(person(e,'user').temperature,generic('2026-06-16','青城','客栈'));
 const blocked=make(['2026-06-15。小满在楼兰·王宫。路人在玉京·书院。当地气候：干燥。']);
 assert.equal(person(blocked,'user').temperature,generic('2026-06-15','楼兰','王宫'));
});

test('明确地区的自然气候描述可用，角色卡只作用于匹配地区的角色',()=>{
 for(const text of ['楼兰常年炎热，昼夜温差大。','楼兰地处沙漠，气候干燥。']){
  const e=make(['2026-06-15。丁紫棠在楼兰·王宫。',text]);assert.ok(Number.isFinite(person(e).temperature));
  const c=make(['2026-06-15。NOW｜楼兰·王宫。'],{card:text});assert.ok(Number.isFinite(person(c).temperature));
  const other=make(['2026-06-15。NOW｜玉京·书院。'],{card:text});assert.equal(person(other).temperature,generic('2026-06-15','玉京','书院'));
 }
 const noRegion=make(['2026-06-15。NOW｜王宫。'],{card:'楼兰常年炎热。'});assert.equal(person(noRegion).temperature,generic('2026-06-15','','王宫'));
 const user=make([{mes:'2026-06-15。小满在楼兰·王宫。',is_user:true}],{card:'楼兰常年炎热。'});assert.equal(person(user,'user').temperature,generic('2026-06-15','楼兰','王宫'));
});

test('气候后备不覆盖已知城市、明文温度、手动气候或隐私开关',()=>{
 const date='2026-06-15';
 const known=person(make([`${date}。NOW｜北京·王宫｜当地气候：炎热`]));
 assert.equal(known.temperature,simulateWeather({date,location:{region:'北京',place:'王宫'},seed:'local'}).temperature);
 const observed=person(make([`${date}。NOW｜楼兰·王宫｜当地气候：干燥｜室外-3℃`]));assert.equal(observed.temperature,-3);
 const manual={character:{climate:{type:'cold'}}};
 const controlled=person(make([`${date}。NOW｜楼兰·王宫｜当地气候：炎热`],{manual}));
 assert.equal(controlled.temperature,simulateWeather({date,location:{region:'楼兰',place:'王宫'},seed:'local',climate:{type:'cold'}}).temperature);
 const hidden=person(make([`${date}。NOW｜楼兰·王宫｜当地气候：干燥`],{options:{weatherTemperature:false}}));assert.equal(hidden.temperature,null);
});

test('激活世界书只输出有限地区气候事实，歧义和非当前内容不猜',()=>{
 const entries=[{content:'楼兰的气候：干燥'}, {content:'地区：玉京\n气候：湿润'},
  {content:'沙城常年炎热，昼夜温差大。'}, {content:'荒漠城地处沙漠，气候干燥。'},
  {content:'星城气候：干燥'}, {content:'星城气候：寒冷'}, {content:'故乡的旧城气候：炎热'},
  {content:'计划去雾城，雾城气候：寒冷'}, {content:'地区：风城\n地区：月城\n气候：炎热'},
  {content:'楼兰是一座古城，有许多宫殿。'}];
 const hints=worldClimateHints(entries);
 assert.deepEqual(hints,[{region:'楼兰',type:'dry'},{region:'玉京',type:'wet'},{region:'沙城',type:'hot'},{region:'荒漠城',type:'dry'}]);
 assert.doesNotMatch(JSON.stringify(hints),/古城|宫殿|故乡|计划/);
});

test('世界书只影响当前匹配地区的自动预设，不回填历史或影响其他人',()=>{
 const worldClimateHints=[{region:'楼兰',type:'dry'}];
 const e=make(['2026-06-14。NOW｜楼兰·王宫。','2026-06-15。NOW｜楼兰·王宫。'],{worldClimateHints});
 assert.equal(e.forDate('2026-06-14').people.find(x=>x.id==='character').temperature,generic('2026-06-14','楼兰','王宫'));
 assert.ok(Number.isFinite(person(e).temperature));assert.equal(person(e,'user').temperature,null);
 const mismatch=person(make(['2026-06-15。NOW｜玉京·书院。'],{worldClimateHints}));assert.equal(mismatch.temperature,generic('2026-06-15','玉京','书院'));
 const conflict=person(make(['2026-06-15。NOW｜楼兰·王宫。'],{worldClimateHints:[...worldClimateHints,{region:'楼兰',type:'cold'}]}));assert.equal(conflict.temperature,generic('2026-06-15','楼兰','王宫'));
 const disabled=person(make(['2026-06-15。普通聊天。'],{storyDate:'2026-06-15',worldClimateHints,options:{weatherAuto:false},manual:{character:{location:{region:'楼兰',place:'王宫',room:''}}}}));assert.equal(disabled.temperature,null);
});

test('世界书已确认的架空地区可识别明确主角在该地，不吞相似地名或计划',()=>{
 const hints=worldClimateHints([{content:'云汀气候：干燥'}]);
 const e=make(['2026-01-10。小满在云汀。'],{worldClimateHints:hints});
 assert.equal(person(e,'user').region,'云汀');assert.ok(Number.isFinite(person(e,'user').temperature));
 assert.equal(person(e).region,'');assert.equal(person(e).temperature,null);
 const other=person(make(['2026-01-10。小满在云汀城。'],{worldClimateHints:hints}),'user');
 assert.equal(other.region,'云汀城');assert.equal(other.temperature,generic('2026-01-10','云汀城',''));
 for(const text of ['小满计划在云汀。','回忆里小满在云汀。','路人在云汀。']){
  const p=person(make([`2026-01-10。${text}`],{worldClimateHints:hints}),'user');assert.equal(p.region,'');assert.equal(p.temperature,null);
 }
});
