import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,buildSmartStatusRows} from '../smart.js';
import {deriveTimelineWithMessageDates} from '../timeline.js';
import {deriveWeatherEngine,fixedSceneFields,getWeatherPromptView} from '../weather-context.js';

const opts={enabled:true,smartEnabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,calendarEnabled:true,intimacyRecord:false};
const prior={mes:'2031年6月11日。地点：上海。天气：多云。室外18℃。'};
const pair=text=>[prior,{is_user:true,mes:'继续。'},{mes:text}];
function state(messages,smart=[]) {
 const last=[...smart].reverse().find(x=>x.storyDate);
 const anchor=last?{date:last.storyDate,index:last.index}:null;
 const t=deriveTimelineWithMessageDates(messages,anchor,anchor?'smart':'manual',null,!!anchor);
 const engine=deriveWeatherEngine({messages,storyDate:t.storyDate,storyTime:t.storyTime,messageDates:t.messageDates,smart,smartValidated:true,seed:'priority',options:opts});
 return {...t,settings:opts,weather:engine.current,engine};
}
const mockOpenAI={createGenerationParameters:(settings,model,type,messages)=>({chat_completion_source:'openai',model:model||'mock-model',messages,stream:true,max_tokens:16})};
const mockCtx=send=>({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>send(body)}});
async function result(messages,weatherRegions,extra={}) {
 return recognize(mockCtx(()=>JSON.stringify({events:[],weatherRegions,...extra})),opts,messages,null,mockOpenAI,null,{playerTurn:true});
}
const view=(messages,data)=>state(messages,data?[{...data,index:messages.length}]:[]);
const region=s=>s.weather.regions[0];

test('智能漏报不能抹掉当前明确放晴、雨停或转雨，并保留实际预览',async()=>{
 for(const [previous,text,expected] of [
  ['小雨','窗外放晴了。','晴'],['小雨','天气渐渐转晴了。','晴'],['小雨','雨过天晴。','晴'],
  ['小雨','雨停了。','雨停'],['小雨','雨停转阴。','阴'],['小雨','雨停后转多云。','多云'],
  ['晴','窗外转雨了。','雨'],['晴','天气转为小雨。','小雨'],['阴','窗外阴转小雨。','小雨'],
 ]){
  const messages=[{mes:`2031年6月11日。地点：上海。天气：${previous}。`},{is_user:true,mes:'继续。'},{mes:text}];
  const local=view(messages),empty=await result(messages,[{weather:null,weatherEvidence:null}]);
  assert.equal(empty.weatherAbsent,2,text);
  assert.equal(region(local).weather,expected,text);
  assert.equal(region(view(messages,empty)).weather,expected,text);
  assert.match(getWeatherPromptView(view(messages,empty),'notice').actual,new RegExp(expected),text);
 }
 const messages=[{mes:'2031年6月11日。地点：上海。天气：小雨。'},{is_user:true,mes:'继续。'},{mes:'窗外放晴了。'}];
 const wrong=await result(messages,[{weather:'小雨',weatherEvidence:'窗外放晴了'}]);
 assert.equal(wrong.weatherRegions[0].weather,'小雨');
 const before=view(messages),after=view(messages,wrong);
 assert.equal(region(after).weather,'晴');
 assert.equal(buildSmartStatusRows({result:wrong,before,after,settings:opts}).find(r=>r.key==='weather').status,'ignored');
});

test('天气变化的猜测、引用、预报与梦不因空判断变成现实天气',async()=>{
 for(const text of ['窗外还没有放晴。','她希望明天放晴。','天气预报说明天放晴。','“窗外放晴了。”','梦里窗外放晴了。','她仿佛看见窗外放晴。']){
  const messages=[{mes:'2031年6月11日。地点：上海。天气：小雨。'},{is_user:true,mes:'继续。'},{mes:text}];
  const empty=await result(messages,[{weather:null,weatherEvidence:null}]);
  assert.equal(empty.weatherAbsent,2,text);assert.equal(region(view(messages,empty)).weather,'小雨',text);
 }
});

test('NOW 雨后初晴本地读晴并标注本地，雨后夜色仍为雨后',async()=>{
 for(const [tail,expected] of [['雨后初晴夜幕初降','晴'],['雨后初晴夜色','晴'],['雨后夜色','雨后']]){
  const mes=`<mise-en-scene>\nNOW｜杭州·2032/10/8 17:20·${tail}19℃/室内23℃\n</mise-en-scene>`;
  const messages=[{is_user:true,mes:'继续。'},{mes}],fixed=fixedSceneFields(mes),before=view(messages);
  assert.deepEqual([fixed.date,fixed.weather,fixed.temperature,fixed.indoorTemperature],['2032-10-08',expected,19,23],tail);
  assert.deepEqual([before.storyDate,before.storyTime,region(before).weather,region(before).temperature,region(before).indoorTemperature],['2032-10-08','17:20',expected,19,23],tail);
  assert.match(getWeatherPromptView(before,'notice').actual,new RegExp(expected));
  for(const reply of [{events:[]},{events:[],weatherRegions:[{weather:null,weatherEvidence:null}]},
   {events:[],weatherRegions:[{weather:'雪',temperature:-5,indoorTemperature:10}]}]){
   let prompt='';
   const data=await recognize(mockCtx(body=>{prompt=body.messages.map(item=>item.content).join('\n');return JSON.stringify(reply);}),opts,messages,null,mockOpenAI,null,{playerTurn:true});
   assert.doesNotMatch(prompt.split('剧情：\n')[0],/weatherRegions|weatherEvidence/,tail);
   const after=view(messages,data),r=region(after);
   assert.deepEqual([r.weather,r.temperature,r.indoorTemperature],[expected,19,23],tail);
   const row=buildSmartStatusRows({result:data,before,after,settings:opts}).find(x=>x.key==='weather');
   assert.deepEqual([row.status,row.value],['local',expected],tail);
  }
 }
});

test('同轮明确雨和室内外温度优先：空判断、错误答案及旧记录不可覆盖',async()=>{
 const messages=pair('2031年6月11日。地点：上海。窗外下着小雨。室外15℃。室内21℃。');
 const before=view(messages);
 assert.deepEqual([region(before).weather,region(before).temperature,region(before).indoorTemperature],['小雨',15,21]);
 const empty=await result(messages,[{region:'上海',weather:null,weatherEvidence:null,temperature:15,indoorTemperature:21}]);
 assert.equal(empty.weatherAbsent,2);
 const wrong=await result(messages,[{region:'上海',weather:'晴',weatherEvidence:'窗外下着小雨',temperature:15,indoorTemperature:21}]);
 assert.equal(wrong.weatherRegions[0].weather,'晴','模拟回包经过真实解析与原句核对');
 for(const data of [empty,wrong,{weatherAbsent:1,weatherRegions:[{region:'上海',weather:'雪',temperature:33,indoorTemperature:9}]}]){
  const after=view(messages,data),r=region(after);
  assert.deepEqual([r.weather,r.temperature,r.indoorTemperature],['小雨',15,21]);
  assert.match(getWeatherPromptView(after,'notice').actual,/小雨/);
  assert.match(getWeatherPromptView(after,'notice').actual,/室内21℃ 室外15℃/);
 }
 const after=view(messages,wrong);
 assert.equal(buildSmartStatusRows({result:wrong,before,after,settings:opts}).find(x=>x.key==='weather').status,'ignored');
});

test('同轮玩家输入的明确事实被保留，后续明确变化优先且不把旧天气锁到次日',async()=>{
 const messages=[prior,{is_user:true,mes:'窗外下着小雨。室外15℃。'},{mes:'她靠在窗边。'}];
 const wrong=await result(messages,[{weather:'晴',weatherEvidence:'窗外下着小雨',temperature:15}]);
 assert.equal(region(view(messages,wrong)).weather,'小雨');
 const changed=[...messages,{is_user:true,mes:'继续。'},{mes:'天气：晴。室外20℃。'}];
 const next=state(changed,[{...wrong,index:messages.length}]);
 assert.equal(region(next).weather,'晴');assert.equal(region(next).temperature,20);
 const day=[...changed,{is_user:true,mes:'继续。'},{mes:'次日。地点：上海。天气：大雪。室外-2℃。'}];
 const later=state(day,[{...wrong,index:messages.length}]);
 assert.equal(later.storyDate,'2031-06-12');assert.equal(region(later).weather,'大雪');assert.equal(region(later).temperature,-2);
 assert.equal(later.engine.forDate('2031-06-11').regions[0].weather,'晴');
});

test('固定 NOW、异地与同城温度边界：不挪用另一处读数',async()=>{
 const fixed=pair('地点：东京。天气：晴。\n<mise-en-scene>\nNOW｜上海·2031/06/11 18:45·小雨 室外15℃/室内21℃\n</mise-en-scene>');
 const data=await result(fixed,[{region:'东京',weather:'晴',temperature:30,indoorTemperature:10}]);
 assert.deepEqual([region(view(fixed,data)).region,region(view(fixed,data)).weather,region(view(fixed,data)).temperature,region(view(fixed,data)).indoorTemperature],['上海','小雨',15,21]);
 const split=pair('2031年6月11日。你在上海。窗外下着小雨，室外15℃。电话里说东京大雪，零下5℃。');
 const away=await result(split,[{region:'东京',weather:'大雪',weatherEvidence:'东京大雪',temperature:-5}]);
 const r=region(view(split,away));assert.equal(r.region,'上海');assert.equal(r.weather,'小雨');assert.equal(r.temperature,15);
});

test('未知地区已有明确天气时，旧记录不能凭空搬到别处；有原文的地区可补上',()=>{
 const unknown=[{mes:'2031年6月11日。窗外下着小雨。室外15℃。室内21℃。'}];
 const fabricated={index:1,weatherRegions:[{region:'东京',weather:'晴',temperature:30,indoorTemperature:10}]};
 const first=state(unknown,[fabricated]),r=region(first);
 assert.equal(r.region,'');assert.deepEqual([r.weather,r.temperature,r.indoorTemperature],['小雨',15,21]);
 const named=[{mes:'2031年6月11日。在青禾谷。窗外下着小雨。室外15℃。室内21℃。'}];
 const supported={index:1,weatherRegions:[{region:'青禾谷',weather:'晴',temperature:30,indoorTemperature:10}]};
 const next=region(state(named,[supported]));
 assert.equal(next.region,'青禾谷');assert.deepEqual([next.weather,next.temperature,next.indoorTemperature],['小雨',15,21]);
});

test('弱词仍可过滤，语义补全仍可用，失败与缺字段保留本地',async()=>{
 const weak=pair('地点：上海。助理的代号是小雨。');
 const absent=await result(weak,[{region:'上海',weather:null,weatherEvidence:null}]);
 assert.equal(region(view(weak,absent)).weather,'多云');
 for(const phrase of ['窗外小雪走来。','窗外小雨挥手。']){
  const person=pair(`地点：上海。${phrase}`);
  assert.equal(region(view(person)).weather,'多云',phrase);
  assert.equal(region(view(person,await result(person,[{region:'上海',weather:null,weatherEvidence:null}]))).weather,'多云',phrase);
 }
 const semantic=pair('地点：上海。窗外乌云密布。');
 const filled=await result(semantic,[{region:'上海',weather:'阴',weatherEvidence:'窗外乌云密布'}]);
 assert.equal(region(view(semantic,filled)).weather,'阴');
 const strong=pair('地点：上海。窗外下着小雨。');
 const missing=await result(strong,[]);assert.equal(region(view(strong,missing)).weather,'小雨');
 await assert.rejects(recognize(mockCtx(()=>{throw new Error('synthetic');}),opts,strong,null,mockOpenAI));
 assert.equal(region(view(strong)).weather,'小雨');
});
