import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView,weatherRegionId} from '../weather-context.js';
const options={enabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherPlace:true,weatherCondition:true,weatherTemperature:true,weatherIndoor:true};
const make=(messages,extra={})=>deriveWeatherEngine({messages:messages.map(m=>typeof m==='string'?{mes:m}:m),storyDate:'2026-01-03',storyTime:'19:15',seed:'region-test',options,...extra});
const region=(day,name)=>day.regions.find(x=>x.region===name);

test('明确多地按地区各显示一次，不需人名；名字变化不改变结果',()=>{
 const lines=['2026-01-03。北京下雨，上海晴。'];
 const a=make(lines,{names:{user:'甲',character:'乙'}}),b=make(lines,{names:{user:'新名字',character:'另一张卡'}});
 assert.equal(a.current.regions.length,2);assert.match(region(a.current,'北京').weather,/雨/);assert.match(region(a.current,'上海').weather,/晴/);
 assert.deepEqual(a.current.regions,b.current.regions);
 const prompt=getWeatherPromptView({weather:a.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.match(prompt,/北京/);assert.match(prompt,/上海/);assert.doesNotMatch(prompt,/甲|乙|新名字/);
 for(const text of ['计划前往北京。','回忆里在上海。','北京是一座城市。'])assert.ok(!make([`2026-01-03。${text}`]).current.regions.some(x=>x.region==='北京'||x.region==='上海'),text);
});

test('架空地区 NOW 与当天气候是一份，同城不同房间不改变室外模拟',()=>{
 const scene='帝国历218年10月17日 19:15。NOW｜首都星高层区某别墅一楼餐厅·帝国历218年10月17日19:15·夜晚晴朗。';
 const e=make([scene],{storyDate:'0218-10-17'});assert.equal(e.current.regions.length,1);assert.equal(e.current.regions[0].region,'首都星');assert.match(e.current.regions[0].weather,/晴/);
 const first=make(['2026-01-03。地点：北京·星宫·客厅。']).current.regions[0];
 const second=make(['2026-01-03。地点：北京·星宫·卧室。']).current.regions[0];
 assert.equal(first.id,second.id);assert.equal(first.weather,second.weather);assert.equal(first.temperature,second.temperature);
 assert.equal(first.temperatureMin,second.temperatureMin);assert.equal(first.temperatureMax,second.temperatureMax);
});

test('地区与场所隐藏后不从名称、提示或标识泄露',()=>{
 const hidden=make(['2026-01-03。地点：首都星·某别墅·客厅。天气：晴。'],{options:{...options,weatherRegion:false,weatherPlace:true}});
 assert.doesNotMatch(JSON.stringify(hidden.current.regions),/首都星/);
 const prompt=getWeatherPromptView({weather:hidden.current,settings:{weatherMode:'notice'}},'notice').actual;assert.doesNotMatch(prompt,/首都星/);
 const off=make(['2026-01-03。北京下雨。'],{options:{...options,weatherEnabled:false}});assert.deepEqual(off.current.regions,[]);
});

test('日期回退只取当日地区与已有当时校正，单日覆盖最高',()=>{
 const bj=weatherRegionId('北京'),sh=weatherRegionId('上海');
 const regionManual={[bj]:{weatherHistory:[{startDate:'2026-01-01',value:{value:'雪',startDate:'2026-01-01'}},{startDate:'2026-01-02',value:{value:'晴',startDate:'2026-01-02'}}]},
  [sh]:{weatherHistory:[{startDate:'2026-01-02',value:{value:'阴',startDate:'2026-01-02'}}]}};
 const regionDays={'2026-01-03':{[bj]:{weather:'雨',temperature:0}}};
 const e=make(['2026-01-01。地点：北京。天气：晴。','2026-01-02。地点：上海。天气：雨。','2026-01-03。地点：北京。天气：多云。'],{regionManual,regionDays});
 assert.equal(e.forDate('2026-01-01').regions[0].id,bj);assert.equal(e.forDate('2026-01-01').regions[0].weather,'雪');
 assert.equal(e.forDate('2026-01-02').regions[0].id,sh);assert.equal(e.forDate('2026-01-02').regions[0].weather,'阴');
 assert.equal(e.current.regions[0].id,bj);assert.equal(e.current.regions[0].weather,'雨');assert.equal(e.current.regions[0].temperature,0);
 const rewind=make(['2026-01-01。地点：北京。天气：晴。','2026-01-02。地点：上海。天气：雨。'],{storyDate:'2026-01-01',options:{...options,weatherManualDate:true},regionManual});
 assert.equal(rewind.current.regions[0].id,bj);assert.equal(rewind.current.regions[0].weather,'雪');
});

test('智能新地区优先于旧人物数据，旧项可兼容但不生成姓名',()=>{
 const msg=[{mes:'2026-01-03。'}];
 const e=deriveWeatherEngine({messages:msg,storyDate:'2026-01-03',smartValidated:true,options,smart:[{index:1,weatherRegions:[{region:'首都星',weather:'晴'}],weatherPeople:[{name:'某人',region:'北京',weather:'雨'}]}]});
 assert.equal(e.current.regions.length,1);assert.equal(e.current.regions[0].region,'首都星');assert.doesNotMatch(JSON.stringify(e.current.regions),/某人/);
 const old=deriveWeatherEngine({messages:msg,storyDate:'2026-01-03',smartValidated:true,options,smart:[{index:1,weatherPeople:[{name:'某人',region:'北京',weather:'雨'}]}]});
 assert.equal(old.current.regions[0].region,'北京');assert.equal(old.current.regions[0].weather,'雨');
});


test('关闭天气自动识别时不采纳新旧智能结果，手动校正仍可用',()=>{
 const messages=[{mes:'2026-01-03。'}],snapshot={index:1,weatherRegions:[{region:'北京',weather:'雨'}],weatherPeople:[{name:'乙',region:'上海',weather:'雪'}]};
 const base={messages,storyDate:'2026-01-03',smartValidated:true,smart:[snapshot],options:{...options,weatherAuto:false}};
 const off=deriveWeatherEngine(base);assert.doesNotMatch(JSON.stringify(off.current.regions),/北京|上海|雨|雪/);
 const scene=weatherRegionId(''),manual=deriveWeatherEngine({...base,regionManual:{[scene]:{weather:{value:'晴'}}}});
 assert.equal(manual.current.regions[0].weather,'晴');
 const old=deriveWeatherEngine({...base,smart:[{index:1,weatherPeople:[{name:'乙',region:'上海',weather:'雪'}]}]});
 assert.doesNotMatch(JSON.stringify(old.current.regions),/上海|雪/);
});


test('剧情正文日期回退时恢复当时地区，不沿用较晚地区',()=>{
 const e=make(['2026-01-01。地点：北京。天气：晴。','2026-01-02。地点：上海。天气：雨。','2026-01-01。'],{storyDate:'2026-01-01'});
 assert.equal(e.current.regions.length,1);assert.equal(e.current.regions[0].region,'北京');assert.match(e.current.regions[0].weather,/晴/);
});
