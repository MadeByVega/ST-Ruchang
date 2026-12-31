import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,buildSmartStatusRows} from '../smart.js';
import {deriveTimelineWithMessageDates} from '../timeline.js';
import {deriveWeatherEngine,fixedSceneFields,weatherRegionId,getWeatherPromptView} from '../weather-context.js';

const opts={enabled:true,smartEnabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,calendarEnabled:true,intimacyRecord:false};
const prior={mes:'2032年4月14日。地点：上海。天气：阴。室外7℃。室内22℃。'};
const user={is_user:true,mes:'继续。'};
const bar=(clock,period,sky,inside,outside)=>`<mise-en-scene>\nNOW｜某人梦境·浮岛花园＋2032/4/14 ${clock}/${period}/${sky}（室内${inside}℃ 室外${outside}℃）\n</mise-en-scene>`;
function state(messages,result=null,extra={}) {
 const smart=result?[{...result,index:messages.length}]:[];
 const t=deriveTimelineWithMessageDates(messages);
 const engine=deriveWeatherEngine({messages,storyDate:t.storyDate,storyTime:t.storyTime,messageDates:t.messageDates,smart,smartValidated:true,seed:'dream-now',options:opts,...extra});
 return {...t,settings:opts,weather:engine.current,engine};
}
const fields=s=>{const r=s.weather.regions[0];return [r.region,r.weather,r.indoorTemperature,r.temperature];};
async function simulate(messages,reply) {
 let prompt='',calls=0;
 const result=await recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{prompt=body.messages.map(item=>item.content).join('\n');calls++;if(reply==='fail')throw new Error('synthetic');return JSON.stringify(reply);}}},opts,messages,null,{createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})},null,{playerTurn:true});
 const schema=JSON.parse(prompt.split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
 return {result,schema,calls};
}

test('梦境 NOW 只读取明确天气和双温，不搬家；正常、空和相反回包均不能覆写',async()=>{
 for(const [clock,period,sky,inside,outside] of [['00:12','凌晨','多云',18,12.5],['00:38','夜晚','晴',20,10.6],['00:38','深夜','晴',20,10.6],['00:12','青竹市','多云',18,12.5],['00:38','青竹市','晴',20,10.6]]){
  const mes=bar(clock,period,sky,inside,outside),fixed=fixedSceneFields(mes);
  assert.deepEqual([fixed.date,fixed.region,fixed.weather,fixed.indoorTemperature,fixed.temperature],['2032-04-14','',sky,inside,outside]);
  for(const context of [[],[prior]]) {
   const messages=[...context,user,{mes}],before=state(messages),expectedRegion=context.length?'上海':'';
   assert.deepEqual([before.storyDate,before.storyTime],['2032-04-14',clock]);
   assert.deepEqual(fields(before),[expectedRegion,sky,inside,outside]);
   assert.deepEqual(before.weather.regions[0].simulated,{weather:false,temperature:false,indoorTemperature:false});
   assert.match(getWeatherPromptView(before,'notice').actual,new RegExp(sky));
   for(const reply of [{events:[]},{events:[],weatherRegions:[{weather:null,weatherEvidence:null}]},
    {events:[],storyDate:'2000-01-01',weatherRegions:[{region:'东京',weather:'雪',temperature:-4,indoorTemperature:9}]}]){
    const {result,schema,calls}=await simulate(messages,reply),after=state(messages,result);
    assert.equal(calls,1);assert.equal(Object.hasOwn(schema,'storyDate'),false);
    for(const item of schema.weatherRegions||[])for(const key of ['weather','weatherEvidence','temperature','indoorTemperature'])assert.equal(Object.hasOwn(item,key),false,key);
    assert.deepEqual(fields(after),[expectedRegion,sky,inside,outside]);
    const rows=buildSmartStatusRows({result,before,after,settings:opts});
    for(const key of ['date','weather','outdoor','indoor'])assert.equal(rows.find(r=>r.key===key)?.status,'local',key);
   }
   await assert.rejects(simulate(messages,'fail'));
   assert.deepEqual(fields(state(messages)),[expectedRegion,sky,inside,outside]);
  }
 }
});

test('普通 NOW 括号中的明确室内外温度照读，不猜未标记的数字',()=>{
 const mes='<mise-en-scene>\nNOW｜上海·2032/4/14 00:38/深夜/晴（室内20℃ 室外10.6℃）\n</mise-en-scene>';
 const fixed=fixedSceneFields(mes),s=state([user,{mes}]);
 assert.deepEqual([fixed.region,fixed.weather,fixed.indoorTemperature,fixed.temperature],['上海','晴',20,10.6]);
 assert.deepEqual(fields(s),['上海','晴',20,10.6]);
 const ambiguous='<mise-en-scene>\nNOW｜上海·2032/4/14 00:38/深夜/晴（20℃ 10.6℃）\n</mise-en-scene>';
 const uncertain=fixedSceneFields(ambiguous);
 assert.equal(uncertain.indoorTemperature,null);assert.equal(uncertain.temperature,null);
});

test('固定梦境状态字段齐全且没有其他判断时，不发送空请求',async()=>{
 const messages=[user,{mes:bar('00:12','青竹市','多云',18,12.5)}];let calls=0;
 const result=await recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>{calls++;return '{}';}}},
  {...opts,weatherRegion:false,calendarEnabled:false,intimacyRecord:false},messages);
 assert.equal(calls,0);assert.equal(result.localOnly,true);
});

test('未闭合的 thinking 不吞掉后续可见正文与 NOW，闭合思考和 GM 笔记仍排除',async()=>{
 const now=bar('00:12','凌晨','多云',18,12.5);
 const unclosed=`<thinking>先处理不可见的草稿。\n<bbs_start>2032年4月14日 00:12</bbs_start>\n<content>她安静地睡着了。</content>\n<bbs_end>2032年4月14日 00:12</bbs_end>\n${now}`;
 const messages=[prior,user,{mes:unclosed}],fixed=fixedSceneFields(unclosed),before=state(messages);
 assert.deepEqual([fixed.date,fixed.region,fixed.weather,fixed.indoorTemperature,fixed.temperature],['2032-04-14','', '多云',18,12.5]);
 assert.deepEqual(fields(before),['上海','多云',18,12.5]);
 const {result}=await simulate(messages,{events:[]});assert.deepEqual(fields(state(messages,result)),['上海','多云',18,12.5]);
 const hidden=`<thinking>\n${bar('00:38','深夜','晴',20,10.6)}\n</thinking>\n${now}`;
 assert.deepEqual(fields(state([prior,user,{mes:hidden}])),['上海','多云',18,12.5]);
 const hiddenGM=`<GM笔记>\n${now}`;
 assert.equal(fixedSceneFields(hiddenGM),null);
 assert.equal(state([prior,user,{mes:hiddenGM}]).weather.regions[0].weather,'阴');
});

test('改写和切回重新读取；后续醒来天气与原有现实地区优先',()=>{
 const initial=bar('00:12','凌晨','多云',18,12.5),changed=bar('00:38','深夜','晴',20,10.6);
 const latest={mes:initial},messages=[prior,user,latest];
 assert.deepEqual(fields(state(messages)),['上海','多云',18,12.5]);
 latest.mes=changed;assert.deepEqual(fields(state(messages)),['上海','晴',20,10.6]);
 latest.mes=initial;assert.deepEqual(fields(state(messages)),['上海','多云',18,12.5]);
 const wake=[...messages,user,{mes:'醒来后，窗外下着小雨。'}];
 assert.equal(state(wake).weather.regions[0].region,'上海');assert.equal(state(wake).weather.regions[0].weather,'小雨');
 const realNow=[...messages,user,{mes:'NOW｜上海·2032/4/14 01:10·阴｜室内21℃｜室外11℃'}];
 assert.deepEqual(fields(state(realNow)),['上海','阴',21,11]);
});

test('手动校正优先；梦境叙述、引用、GM 笔记与不合格式的行不冒充固定状态',()=>{
 const id=weatherRegionId('上海');
 const manual={[id]:{weather:{value:'晴'},temperature:{value:8},indoorTemperature:{value:24,scene:JSON.stringify([id,'上海','',''])}}};
 const messages=[prior,user,{mes:bar('00:12','凌晨','多云',18,12.5)}];
 assert.deepEqual(fields(state(messages,null,{regionManual:manual})),['上海','晴',24,8]);
 for(const mes of ['梦里，她来到东京，窗外下着雪。',
  `“${bar('00:12','凌晨','多云',18,12.5)}”`,
  `<GM笔记>\n${bar('00:12','凌晨','多云',18,12.5)}\n</GM笔记>`,
  bar('00:12','明天预报','多云',18,12.5),
  bar('00:12','他处天气','多云',18,12.5),
  'NOW｜某人梦境·浮岛花园＋2032/4/14 00:12/凌晨/多云（室内18℃ 室外12.5℃ 这是明天的预报）']) {
  assert.equal(fixedSceneFields(mes),null,mes);
  assert.equal(state([prior,user,{mes}]).weather.regions[0].region,'上海');
  assert.equal(state([prior,user,{mes}]).weather.regions[0].weather,'阴');
 }
});
