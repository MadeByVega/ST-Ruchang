import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView,weatherRegionId} from '../weather-context.js';
const options={enabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherPlace:true,weatherCondition:true,weatherTemperature:true,weatherIndoor:true};
const make=(messages,extra={})=>deriveWeatherEngine({messages:messages.map(m=>typeof m==='string'?{mes:m}:m),storyDate:'2026-01-03',storyTime:'19:15',seed:'region-test',options,...extra});
const region=(day,name)=>day.regions.find(x=>x.region===name);

test('过去的雨天不改变当前晴雨，状态栏阴闷和后续真实降雨能更新下一轮提示',()=>{
 const opts={options:{...options,weatherRegion:false,weatherPlace:false,weatherIndoor:false}};
 const view=lines=>{
  const weather=make(['2026-01-03。地点：厦门。天气：阴。',...lines],opts).current;
  return getWeatherPromptView({weather,settings:opts.options},'notice').actual;
 };
 for(const line of ['那只猫是从雨天里抱回来的。','他喜欢雨天。','他讲起了那个雪天。','昨日的大雨冲坏了小桥。','掌声如同一场大雨。']) {
  assert.match(view([line]),/当前场景：阴/,line);
 }
 const now='NOW｜书房·2026/1/3 19:15·室外18.6℃阴闷室内23℃';
 const story=['那只猫是从雨天里抱回来的。\n'+now];
 assert.match(view(['天气：晴。',now]),/当前场景：阴，室外18.6℃/);
 assert.match(view(story),/当前场景：阴，室外18.6℃/);
 assert.match(view([...story,'外头下大雨了。']),/当前场景：大雨/);
 assert.match(view([...story,'外头下大雨了。','雨过天晴。']),/当前场景：晴/);
 assert.match(view(['今天是雨天。']),/当前场景：雨/);
 assert.match(view(['天气：晴。','他心情阴闷。']),/当前场景：晴/);
});

test('紧凑状态栏：室外阴转雨，温度不变也要读到新天气且不回落到模拟',()=>{
 const status=sky=>`NOW｜书房·2026/9/20 12:05·室外${sky}20.9℃·室内21℃`;
 for(const skies of [['阴'],['阴','雨']]) {
  const r=make(skies.map(status),{storyDate:'2026-09-20'}).current.regions[0];
  assert.equal(r.weather,skies.at(-1));assert.equal(r.simulated.weather,false);
  assert.equal(r.temperature,20.9);assert.equal(r.indoorTemperature,21);
  assert.equal(r.simulated.temperature,false);assert.equal(r.simulated.indoorTemperature,false);
 }
});

test('室内位置标签不能借用室外数值；明确同温照实保留',()=>{
 const room=mes=>make([mes],{storyDate:'2026-09-20',storyTime:'16:00',seed:'autumn-0'}).current.regions[0];
 for (const mes of ['地点：室内｜天气：秋雨｜室外21℃','人在室内看着室外21℃的温度计','室内|天气：雨|温度：21℃']) {
  const r=room(mes);
  assert.equal(r.temperature,21,mes);assert.equal(r.simulated.temperature,false,mes);
  assert.equal(r.simulated.indoorTemperature,true,mes);
 }
 for(const t of [21,23]){
  const r=room(`天气：秋雨｜室外21℃｜室内${t}℃`);
  assert.equal(r.weather,'雨');assert.equal(r.temperature,21);assert.equal(r.indoorTemperature,t);
  assert.equal(r.simulated.indoorTemperature,false);
 }
});

test('秋雨只采信当前降雨或天气栏，不把人名、预报和回忆当成雨',()=>{
 const view=mes=>make(['天气：晴。',mes],{storyDate:'2026-09-20'}).current.regions[0];
 for(const text of ['窗外下起了秋雨。','窗外下秋雨了。','秋雨绵绵。','地点：室内｜天气：秋雨｜室外21℃']){
  assert.equal(view(text).weather,'雨',text);assert.equal(view(text).simulated.weather,false);
 }
 for(const text of ['秋雨推开门。','昨日下起了秋雨。','明天会下秋雨。','此时并没有下秋雨。','“下秋雨了？”'])assert.equal(view(text).weather,'晴',text);
 assert.equal(view('秋雨望着窗外的小雨。').weather,'小雨');
});

test('旧校正不创建额外地区；原地点回来仍能命中，单个旧地区可兜底',()=>{
 const manual={user:{location:{region:'北京'},weather:{value:'雪'}},character:{location:{region:'上海'}},other:{location:{region:'东京'}}};
 const original=structuredClone(manual);
 const current=make(['2026-01-03。地点：北京。天气：晴。'],{manual}).current;
 assert.deepEqual(current.regions.map(r=>r.region),['北京']);assert.equal(current.regions[0].weather,'雪');
 assert.deepEqual(make(['普通对白'],{manual}).current.regions.map(r=>r.region),['']);
 assert.deepEqual(make(['普通对白'],{manual:{user:manual.user}}).current.regions.map(r=>r.region),['北京']);
 assert.deepEqual(make(['北京下雨，上海晴。'],{manual}).current.regions.map(r=>r.region),['北京']);
 assert.deepEqual(manual,original);
});

test('Info 与结尾 NOW 指向场景，同一城市不同楼层不产生多份天气',()=>{
 const info='[Info|2026/01/03|13:50|松岚市西苑公寓二楼书房|秋日晴朗|访客|店员]';
 const now='NOW｜松岚市西山别墅三楼大主卧（有人下楼）·2026/01/03 13:50·秋日晴朗';
 for(const text of [info,now,'我在北京。他在上海。\n'+info+'\n'+now]) {
  const weather=make([text]).current;assert.deepEqual(weather.regions.map(r=>r.region),['松岚市']);
  assert.match(weather.regions[0].weather,/晴/);assert.doesNotMatch(getWeatherPromptView({weather},'notice').actual,/Info|访客|上海|北京/);
 }
 const weather=make([info+'\nNOW｜厦门·中央广场·2026/01/03 13:50·晴朗']).current;
 assert.deepEqual(weather.regions.map(r=>r.region),['厦门']);
});

test('明确天气温度优先，日历和提示只保留主场景',()=>{
 const settings={...options,weatherRegion:false,weatherPlace:false};
 for(const prefix of ['','2026-01-03。']) {
  const lines=[prefix+'北京晴14℃，上海晴15度，广州多云17℃。'];
  const weather=make(lines,{options:settings}).current;
  assert.deepEqual(weather.regions.map(r=>[r.weather,r.temperature]),[['晴',14]]);
  assert.equal(weather.regions[0].region,'北京');
  const line=getWeatherPromptView({settings,weather},'notice').actual;
  assert.match(line,/当前场景：晴，室内\d+℃ 室外14℃/);assert.doesNotMatch(line,/北京|上海|广州|地区|15℃|17℃|多云/);
  const visible=getWeatherPromptView({weather:make(lines).current},'notice').actual;
  assert.match(visible,/当前场景：晴.*14℃/);assert.doesNotMatch(visible,/北京|上海|广州|15℃|17℃/);
 }
 const weather=make(['地点：上海。'],{options:{...options,weatherCondition:false,weatherTemperature:false,weatherIndoor:false}}).current;
 assert.equal(weather.regions[0].region,'上海');
 assert.equal(getWeatherPromptView({weather},'notice').actual,'','无天气与温度项不单发地名');
 const roomOnly=make(['地点：上海。'],{options:{...options,weatherCondition:false,weatherTemperature:false}}).current;
 assert.match(getWeatherPromptView({weather:roomOnly},'notice').actual,/^当前天候：当前场景：室内\d+℃。/,'room temperature stands alone when outdoor is hidden');
 assert.doesNotMatch(getWeatherPromptView({weather:roomOnly},'notice').actual,/上海/);
});

test('未知地区有剧情日和明确读数时，只补稳定的今日区间',()=>{
 const lines=['2026-01-03。室外28.8℃，室内24℃。'];
 const e=make(lines),first=e.current.regions[0];
 const range=r=>[r.temperatureMin,r.temperatureMax];
 assert.equal(first.id,'region:scene');
 assert.equal(first.temperature,28.8);assert.equal(first.indoorTemperature,24);
 assert.equal(first.locks.temperature,false);assert.equal(first.simulated.temperature,false);
 assert.ok(range(first).every(Number.isFinite));
 assert.ok(first.temperatureMin<=28.8 && 28.8<=first.temperatureMax && first.temperatureMin<first.temperatureMax);
 assert.deepEqual(range(e.forDate('2026-01-03').regions[0]),range(first));
 assert.deepEqual(make(lines,{storyTime:'03:00'}).current.regions[0],first);
 const hidden=make(lines,{options:{...options,weatherTemperature:false}}).current.regions[0];
 assert.deepEqual([hidden.temperature,...range(hidden),hidden.indoorTemperature,hidden.weather],[null,null,null,24,first.weather]);
});

test('已锁定和单日校正的室外温度不补日区间',()=>{
 const date='2026-01-03',lines=[`${date}。地点：北京。天气：晴。室外28.8℃。`];
 const id=weatherRegionId('北京'),regionManual={[id]:{location:{region:'北京'},temperature:{value:15,startDate:date}}};
 for(const weatherAuto of [true,false]) {
  const r=make(lines,{regionManual,options:{...options,weatherAuto}}).current.regions[0];
  assert.equal(r.id,id);
  assert.deepEqual([r.temperature,r.locks.temperature,r.temperatureMin,r.temperatureMax],[15,true,null,null]);
 }
 const corrected=make(lines,{regionManual,regionDays:{[date]:{[id]:{temperature:0}}}}).current.regions[0];
 assert.deepEqual([corrected.temperature,corrected.dayOverride,corrected.temperatureMin,corrected.temperatureMax],[0,true,null,null]);
});

test('无地名换楼、换房间不换室外天气，明确转晴或下雨仍能覆盖',()=>{
 const extra={storyDate:'1037-05-27',storyTime:'申时',seed:'demo',options:{...options,weatherPlace:false}};
 const lines=['地点：明月宫。','地点：星河府邸。','地点：藏经阁。','地点：客厅。'];
 const outdoor=r=>[r.id,r.weather,r.temperature,r.temperatureMin,r.temperatureMax];
 const first=outdoor(make(lines.slice(0,1),extra).current.regions[0]);
 for(let end=2;end<=lines.length;end++)assert.deepEqual(outdoor(make(lines.slice(0,end),extra).current.regions[0]),first);
 assert.equal(make([...lines,'窗外下雨了。'],extra).current.regions[0].weather,'雨');
 assert.equal(make([...lines,'窗外下雨了。','雨过天晴。'],extra).current.regions[0].weather,'晴');
 const city=make(['地点：厦门。','屋内很安静。'],{...extra,smartValidated:true,smart:[{index:2,weatherRegions:[{region:'',indoorTemperature:22}]}]}).current.regions[0];
 assert.equal(city.region,'厦门');assert.equal(city.indoorTemperature,22);
});

test('多个裸天气读数只采用主场景；名字变化不改变结果',()=>{
 const lines=['2026-01-03。北京下雨，上海晴。'];
 const a=make(lines,{names:{user:'甲',character:'乙'}}),b=make(lines,{names:{user:'新名字',character:'另一张卡'}});
 assert.equal(a.current.regions.length,1);assert.match(region(a.current,'北京').weather,/雨/);assert.equal(region(a.current,'上海'),undefined);
 assert.deepEqual(a.current.regions,b.current.regions);
 const prompt=getWeatherPromptView({weather:a.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.match(prompt,/当前场景/);assert.doesNotMatch(prompt,/北京|上海/);assert.doesNotMatch(prompt,/甲|乙|新名字/);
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
 assert.equal(hidden.current.regions[0].region,'首都星');
 const prompt=getWeatherPromptView({weather:hidden.current,settings:{weatherMode:'notice'}},'notice').actual;
 assert.match(prompt,/当前场景：晴/);assert.doesNotMatch(prompt,/首都星|某别墅|客厅/);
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

test('室温：自动由室外读数稳定得出，明确室温与当日手动锁优先，手动 0℃ 有效，自动识别关闭不补',()=>{
 const base=['2026-01-03。地点：北京。晴，-6℃。'];
 const auto=make(base).current.regions[0];
 assert.equal(auto.temperature,-6);assert.ok(Number.isFinite(auto.indoorTemperature));
 assert.ok(auto.indoorTemperature>-6 && auto.indoorTemperature<22,'between outside and the neutral 22℃');
 assert.equal(auto.simulated.indoorTemperature,true);
 assert.deepEqual(make(base).current.regions[0],auto,'stable on recompute');
 const heated=make(['2026-01-03。地点：北京。晴，-6℃。屋里烧着暖气。']).current.regions[0];
 assert.ok(heated.indoorTemperature>=20,'explicit heating keeps the room warm');
 const broken=make(['2026-01-03。地点：北京。晴，-6℃。暖气坏了。']).current.regions[0];
 assert.ok(broken.indoorTemperature<20,'a broken heater is not heating');
 for(const text of ['暖气没有开。','暖气没开。','暖气也没开。','暖气不热。','没开暖气。'])
  assert.equal(make([`2026-01-03。地点：北京。晴，-6℃。${text}`]).current.regions[0].indoorTemperature,auto.indoorTemperature,text);
 const hotBase=make(['2026-07-03。地点：广州。晴，36℃。'],{storyDate:'2026-07-03'}).current.regions[0];
 for(const text of ['空调没有开。','空调没开。','空调坏了。','没开空调。'])
  assert.equal(make([`2026-07-03。地点：广州。晴，36℃。${text}`],{storyDate:'2026-07-03'}).current.regions[0].indoorTemperature,hotBase.indoorTemperature,text);
 const cooled=make(['2026-07-03。地点：广州。晴，36℃。开着空调。'],{storyDate:'2026-07-03'}).current.regions[0];
 const hot=make(['2026-07-03。地点：广州。晴，36℃。'],{storyDate:'2026-07-03'}).current.regions[0];
 assert.ok(cooled.indoorTemperature<=26 && cooled.indoorTemperature<hot.indoorTemperature);
 const explicit=make(['2026-01-03。地点：北京。晴，-6℃，室内温度18℃。']).current.regions[0];
 assert.equal(explicit.indoorTemperature,18);assert.equal(explicit.simulated.indoorTemperature,false);
 const id=auto.id,scene=JSON.stringify([id,'北京','','']);
 const locked=make(base,{regionManual:{[id]:{indoorTemperature:{value:0,scene,startDate:'2026-01-03'}}}}).current.regions[0];
 assert.equal(locked.indoorTemperature,0,'manual 0℃ is a real value');
 const lockedOverExplicit=make(['2026-01-03。地点：北京。晴，-6℃，室内温度18℃。'],{regionManual:{[id]:{indoorTemperature:{value:25,scene,startDate:'2026-01-03'}}}}).current.regions[0];
 assert.equal(lockedOverExplicit.indoorTemperature,25);
 assert.equal(make(base,{options:{...options,weatherAuto:false},regionManual:{[id]:{temperature:{value:-6}}}}).current.regions[0].indoorTemperature,null,'automatic recognition off: nothing filled');
 const outdoorOff=make(base,{options:{...options,weatherTemperature:false}}).current.regions[0];
 assert.equal(outdoorOff.temperature,null);assert.equal(outdoorOff.indoorTemperature,auto.indoorTemperature,'room shown on its own');
 const line=getWeatherPromptView({settings:{...options,weatherTemperature:false},weather:make(base,{options:{...options,weatherTemperature:false}}).current},'notice').actual;
 assert.match(line,/室内\d+℃/);assert.doesNotMatch(line,/室外|-6℃|→/);
 assert.equal(make(base,{options:{...options,weatherIndoor:false}}).current.regions[0].indoorTemperature,null);
 const master=make(base,{options:{...options,weatherTempEnabled:false}}).current.regions[0];
 assert.equal(master.temperature,null);assert.equal(master.indoorTemperature,null);assert.equal(master.temperatureMax,null);assert.equal(master.weather,'晴');
 assert.doesNotMatch(getWeatherPromptView({settings:{...options,weatherTempEnabled:false},weather:make(base).current},'notice').actual,/℃/,'prompt respects the master switch');
});

test('地区天气保留雨停语义，后续状态与手动优先级正确，次日释放',()=>{
 const stopped=make(['2026-01-03。外面下大雨。','NOW｜书房·2026/01/03 01:50·室外19℃雨停微凉室内22℃'],{storyTime:'01:50'});
 assert.equal(stopped.current.regions[0].weather,'雨停');
 assert.equal(stopped.current.regions[0].temperature,19);
 assert.equal(stopped.current.regions[0].indoorTemperature,22);
 for(const [text,expected] of [['雨停转晴。','晴'],['雨停转阴。','阴'],['雨停转多云。','多云']])
  assert.equal(make(['2026-01-03。地点：北京。下雨了。',text]).current.regions[0].weather,expected,text);
 const id=weatherRegionId('北京');
 assert.equal(make(['2026-01-03。地点：北京。雨停了。'],{regionDays:{'2026-01-03':{[id]:{weather:'雪'}}}}).current.regions[0].weather,'雪');
 assert.equal(make(['2026-01-03。地点：北京。雨停了。'],{regionManual:{[id]:{weather:{value:'晴'}}}}).current.regions[0].weather,'晴');
 const negative=make(['2026-01-03。地点：北京。下雨了。','没有下雨。']).current.regions[0];
 assert.ok(negative.weather && !/雨|rain|storm/i.test(negative.weather),negative.weather);
 const next=make(['2026-01-03。地点：北京。雨停了。','次日。'],{storyDate:'2026-01-04'}).current.regions[0];
 assert.notEqual(next.weather,'雨停');
 assert.equal(make(['2026-01-03。地点：北京。雨停了。','又下雨了。']).current.regions[0].weather,'雨');
});

test('天气按预报写法简写，编辑数据保留原值',()=>{
 const weather=make(['2026-01-03。地点：北京。天气晴朗。']).current;
 assert.equal(weather.regions[0].weather,'晴朗','stored value kept for editing');
 for(const [text,expected] of [['晴朗','晴'],['阴天','阴'],['小雨','小雨']]){
  const shown=getWeatherPromptView({weather:make([`2026-01-03。地点：北京。${text}。`]).current},'notice').actual;
  assert.match(shown,new RegExp(`当前场景：${expected}，`),text);assert.doesNotMatch(shown,/北京/,text);
 }
});

test('状态栏里的数值、待办和动作行不被当成地区',()=>{
 const status='示例市·家中｜4月13日 周日｜细雨 14℃\n数值甲｜20%\n数值乙｜35/100\n待办｜交一份稿\n厨房里正在蒸点心｜下午3点\n事件甲｜第3天';
 const names=make(['2026-01-03。地点：示例市。',status]).current.regions.map(x=>x.region);
 assert.deepEqual(names,['示例市']);
 assert.ok(region(make(['楼兰｜永安三年腊月初七｜卯时｜晴｜室外-3℃']).current,'楼兰'));
});

test('常见状态栏字段不当地区，“地点｜”“所在｜”这类竖线写法照样认出地点',()=>{
 const names=text=>make(['2026-01-03。',text]).current.regions.map(x=>[x.region,x.place].filter(Boolean).join('/'));
 for(const text of ['第1天｜4月13日｜细雨','周日｜4月13日｜细雨','上午｜4月13日','体温｜36.5℃','状态｜发烧 38℃','生日｜3月5日','经期｜4月10日','上次见面｜2026-04-01','纪念日｜4月20日','天气｜细雨','心情｜开心\n好感度｜85','备注｜1月3日｜晴','日程｜1月3日｜细雨','姓名｜1月3日｜晴','乙蓝｜1月3日｜心情不错'])
  assert.deepEqual(names(text).filter(x=>x),[],text);
 assert.deepEqual(names('日期｜2026-01-03\n地点｜示例市\n天气｜细雨'),['示例市']);
 assert.deepEqual(names('当前时间｜2026年1月3日 10:00\n所在｜示例市·咖啡店\n天气｜细雨 14℃'),['示例市/咖啡店']);
 assert.deepEqual(names('首尔｜1月3日｜晴'),['首尔']);
});
test('方括号标题里的地点照样认出，状态标题和章节不当地区',()=>{
 const names=text=>make(['2026-01-03。',text]).current.regions.map(x=>[x.region,x.place].filter(Boolean).join('/')).filter(Boolean);
 assert.deepEqual(names('【示例市】1月3日 细雨 14℃'),['示例市']);
 assert.deepEqual(names('【示例市·家中】1月3日 晴'),['示例市/家中']);
 assert.deepEqual(names('[首尔] 1月3日 小雪 -2℃'),['首尔']);
 assert.deepEqual(names('【2026年1月3日 周六 14:00】【示例市·家中】'),['示例市/家中']);
 assert.deepEqual(names('【1月3日 14:00】【好感度】85'),[]);
 for(const text of ['【好感度】85','【第一章】1月3日 晴','【系统提示】1月3日','【状态】发烧 38℃','【回忆】那年冬天下雪'])assert.deepEqual(names(text),[],text);
});
test('对白、问句、猜测和比喻里的天气不改当天天气，旁白里写明的下雨照常更新',()=>{
 const sky=lines=>make(['2026-01-03。地点：厦门。天气：晴。',...lines]).current.regions[0].weather;
 for(const line of ['“今天会下雨吗？”我问。','“说不定会下雪呢。”他开玩笑。','会不会下雨？','看样子快要下雨了。','他说也许会下雪。','他担心明天下雨。','恐怕要下雪了。','她的心情像阴天一样。'])
  assert.equal(sky([line]),'晴',line);
 assert.equal(sky(['窗外忽然下起了雨。']),'雨');
 assert.equal(sky(['他可能累了，窗外下起了雨。']),'雨');
 assert.equal(sky(['“别淋着。”她说。窗外下起了雨。']),'雨');
 assert.equal(sky(['窗外忽然下起了雨。','“明天说不定会放晴。”']),'雨');
 for(const line of ['他担心地望着窗外的暴雨。','他可能没注意到外面在下雨。','也许是因为下雨，他心情低落。'])assert.notEqual(sky([line]),'晴',line);
 assert.equal(sky(['她低声道：“外面下雨了，\n快进来。”']),'晴','dialogue across lines');
 const now=lines=>make(['2026-01-03。地点：厦门。天气：晴。',...lines]).current.regions[0];
 assert.deepEqual([now(['NOW｜书房·2026/1/3 19:15·"室外18.6℃阴闷"室内23℃']).weather,now(['NOW｜书房·2026/1/3 19:15·"室外18.6℃阴闷"室内23℃']).temperature],['阴',18.6],'quoted status field kept');
 assert.equal(now(['室外“18.6℃”，天气：阴。']).temperature,18.6);
});
