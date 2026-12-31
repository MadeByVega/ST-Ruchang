import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSmartResult,recognize} from '../smart.js';
import {deriveWeatherEngine} from '../weather-context.js';
const reading=(v,kind='indoorTemperature')=>parseSmartResult({weatherRegions:[{[kind]:v}]}).weatherRegions[0]?.[kind]??null;
test('识别模型返回完整的摄氏字符串、数值与零时按同一量纲读取',()=>{
 for(const [from,to] of [[20,20],[-10.5,-10.5],[0,0],['0',0],[' +19.5 ℃ ',19.5],['20℃',20],['17 °C',17],['-12.5°C',-12.5],['-4.5',-4.5]]){
  for(const k of ['temperature','indoorTemperature'])assert.equal(reading(from,k),to,k+' '+from);
 }
});
test('不从模糊措辞、范围、华氏、设备设置和超界值里取数字',()=>{
 for(const v of [null,[],true,{},false,'','  ','NaN','45°F','70F','90.1℃','-91','约20℃','21~22℃','室内20℃','设备设定16℃','1e1','-','12楼','冷气很足','20/15','20℃\n30℃'])assert.equal(reading(v),null,JSON.stringify(v));
});
const options={enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:false,intimacyRecord:false,weatherEnabled:true,weatherAuto:true,weatherIndoor:true,weatherTemperature:true,weatherCondition:true,smartOnly:true,smartProfileId:'mock',smartModels:{mock:'deepseek-flash'},smartThinkingLevel:'high',smartThinkingLevelPicked:true,smartMaxTokens:16384};
const chat=[{is_user:false,mes:'前厅。'},{is_user:true,mes:'上楼。'},{is_user:false,mes:'换到楼上，冷气很足。\n<mise-en-scene>\nNOW｜石榴旅馆楼上＋2032/06/02 14:00/阴/室内19℃室外27℃\n</mise-en-scene>'}];
const sync=async response=>{
 let n=0;
 const service={sendRequest:async(id,prompt,tokenLimit,request,override)=>{
  n++;assert.equal(tokenLimit,16384);assert.ok(prompt.includes('室内19℃室外27℃'));assert.equal(override.reasoning_effort,'high');
  return {choices:[{message:{content:JSON.stringify({storyDate:null,events:[],weatherRegions:response})},finish_reason:'stop'}]};
 }};
 const r=await recognize({ConnectionManagerRequestService:service},options,chat,null,null,{route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash'}},{ignoreGlobalStop:true});
 assert.equal(n,1);
 const engine=deriveWeatherEngine({messages:chat,storyDate:'2032-06-02',storyTime:'14:00',messageDates:chat.map(()=>'2032-06-02'),smartOnly:true,options,smartValidated:true,smart:[{index:1,weatherRegions:[{region:'山城',temperature:27,weather:'雨',indoorTemperature:22}]},{...r,index:3}]});
 return engine.current.regions[0];
};
test('选用已存连接时，带单位的新读数正确覆盖上一个房间，不改室外值',async()=>{
 const next=await sync([{region:'',weather:'阴',weatherEvidence:'阴',indoorTemperature:'19℃',temperature:'27°C'}]);
 assert.equal(next.indoorTemperature,19);assert.equal(next.temperature,27);assert.equal(next.weather,'阴');
});
test('智能结果确实未给新读数时，沿用已确认值，不靠本地猜温度',async()=>{
 const next=await sync([]);assert.equal(next.indoorTemperature,22);assert.equal(next.temperature,27);assert.equal(next.weather,'雨');
});
test('状态栏提醒只跟随实际发送的本轮角色文本，关闭天气、裁剪和私有块均不会漏发多余提示',async()=>{
 const inspect=async (player,reply,patch={})=>{
  let prompt='',count=0;
  const sender={sendRequest:async(id,text)=>{
   prompt=text;count++;
   return {choices:[{message:{content:JSON.stringify({storyDate:null,events:[],weatherRegions:[]})},finish_reason:'stop'}]};
  }};
  await recognize({ConnectionManagerRequestService:sender},{...options,...patch},[{is_user:true,mes:player},{is_user:false,mes:reply}],null,null,{route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash'}},{ignoreGlobalStop:true});
  assert.equal(count,1);
  return prompt.split('剧情：\n')[0];
 };
 const now='NOW｜中厅＋2032/06/02 14:00/阴/室内19℃室外27℃';
 const trigger='最新角色回复若带 NOW';
 for(const example of [now,'【'+now+'】','['+now.replace('｜','|')+']',now.replace('｜','|'),'<mise-en-scene class="bar">室内18℃</mise-en-scene>']){
  const prompt=await inspect('继续。',example);
  assert.ok(prompt.includes(trigger));assert.equal(prompt.split(trigger).length,2);
  assert.ok(prompt.includes('华氏')&&prompt.includes('摄氏'));
 }
 for(const [u,r,patch] of [[now,'我回房了。'],['继续。','旧的标签是 SNOW|。'],['继续。','<think>'+now+'</think>下楼了。'],['继续。',now+'。一个很长的段落。',{smartInputChars:7}],['继续。',now,{weatherEnabled:false}],['继续。',now,{weatherAuto:false}]]){
  assert.equal((await inspect(u,r,patch)).includes(trigger),false);
 }
});
