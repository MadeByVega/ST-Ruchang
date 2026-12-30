import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {recognize} from '../smart.js';
import {deriveWeatherEngine,openingLocationOf} from '../weather-context.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t){
 const hostId=++sequence;
 const keys=['SillyTavern','document','location','localStorage','fetch','__openingApi','__memoryProbe'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const personaUrl=url(`export let user_avatar="fixture";export function setAvatar(v){user_avatar=v}/*${hostId}*/`);
 const handlers={},listeners={},shared={};let active,calls=0,prompts=[],handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat,meta=null,card={})=>({chatId:id,characterId:0,groupId:null,characters:[{name:'阿舟',avatar:'synthetic.png',description:card.description||'',personality:card.personality||'',scenario:card.scenario||'',data:card.data||{}}],name1:'小满',name2:'阿舟',chat,chatMetadata:meta||{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated',WORLD_INFO_ACTIVATED:'world'},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages.map(item=>item.content).join('\n'),responseLength:body.max_tokens};if(typeof opts.prompt==='string'&&opts.prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});calls++;prompts.push(opts.prompt);return handler(opts);}},
  generateRaw:async opts=>{
   if(typeof opts?.prompt==='string'&&opts.prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});
   calls++;prompts.push(opts.prompt);return handler(opts);}});
 active=mk('boot',[]);active.chatId=undefined;
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.window={addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener(){}};
 globalThis.fetch=()=>{throw Error('离线合成测试禁止联网');};
 let source=await readFile(root+'index.js','utf8');
 source=source.replace("'/scripts/personas.js'",`'${personaUrl}'`)
  .replace("'/scripts/user.js'",`'${url('export function getCurrentUserHandle(){return "fixture"}')}'`)
  .replace("'/scripts/extensions.js'",`'${url('export const extensionTypes={}')}'`)
  .replace("'/scripts/openai.js'",`'${url('export const proxies=[];export function createGenerationParameters(settings,model,type,messages){return {chat_completion_source:"openai",model:model||"mock-model",messages,stream:true,max_tokens:16};}')}'`)
  .replace("'/script.js'",`'${url('export function isGenerating(){return false}')}'`)
  .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__openingApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
  .replace("'./memory-source.js?v=0.1.51-beta.3'",`'${url('export function readMemoryScene(c){return globalThis.__memoryProbe?globalThis.__memoryProbe(c):null}export function readOpeningMemoryScene(c){const s=globalThis.__memoryProbe?globalThis.__memoryProbe(c):null;return s&&s.index===0?s:null}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// opening host ${hostId}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__openingApi,persona=await import(personaUrl);
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat();return api.getState();};
 const addUser=async(text='继续。')=>{active.chat.push({mes:text,is_user:true,send_date:'user'});handlers.sent?.(active.chat.length-1);};
 const finish=async text=>{
  handlers.generating('normal',{},false);
  active.chat.push({mes:text,is_user:false,send_date:'current'});
  const i=active.chat.length-1;
  handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();
 };
 return {api,mk,go,handlers,listeners,flush,addUser,finish,persona,setHandler:f=>handler=f,get calls(){return calls;},get prompts(){return prompts;},get active(){return active;},set active(v){active=v;}};
}
const smartOn={enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,weatherEnabled:true,weatherAuto:true,weatherPlace:true,readMemoryPlugins:false};

test('开场明确地点栏与记忆 locationPath 只作天气起点，无依据和卡设定边界保持且零请求',async t=>{
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 const explicit=h.mk('open-explicit',[{mes:'2032-01-31。\n17:32|南沅市·图书馆\n图书馆里很安静。',is_user:false,send_date:'open'}]);
 let state=h.go(explicit);
 assert.equal(h.calls,0,'开场不追加请求');
 assert.equal(state.weather.regions[0].region,'南沅市');
 assert.ok(state.weather.regions[0].weather,'无模型结果时自动天气照常运行');

 const status=h.mk('open-status',[{mes:'【人在何处】两浙路·苏州·河街\n2032-01-31。窗外下着小雨。',is_user:false,send_date:'open'}]);
 state=h.go(status);
 assert.equal(h.calls,0);
 assert.equal(state.weather.regions[0].region,'苏州');

 const noBasis=h.mk('open-no-basis',[{mes:'2032-01-31。他出生在北京，计划明天去上海，常去楼下的ABC书店，坐在卧室里。',is_user:false,send_date:'open'}]);
 state=h.go(noBasis);
 assert.equal(h.calls,0);
 assert.equal(state.weather.regions[0].region,'','不从出生、计划、高频店名或室内词猜城市');
 assert.ok(state.weather.regions[0].weather);
 assert.ok(Number.isFinite(state.weather.regions[0].temperature),'无地名时自动天气仍运行');

 const card=h.mk('open-card',[{mes:'2032-01-31。清晨。',is_user:false,send_date:'open'}],null,{description:'故事发生地：楼兰城。'});
 state=h.go(card);
 assert.equal(state.weather.regions[0].region,'楼兰城','卡设定地区照常保留');
 assert.equal(h.calls,0);

 let reads=0;
 const memories=new Map([
  ['open-memory',{index:0,text:'日期：2032-01-31\n玩家位置：乙城·XYZ店',source:'柏宝书',locationPath:['乙城','XYZ店']}],
 ]);
 globalThis.__memoryProbe=c=>{reads++;return memories.get(c.chatId)||null;};
 h.api.updateSettings({readMemoryPlugins:true});
 const off=h.mk('open-memory-off',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 memories.set('open-memory-off',{index:0,text:'日期：2032-01-31\n玩家位置：丙城·旧店',source:'柏宝书',locationPath:['丙城','旧店']});
 h.api.updateSettings({readMemoryPlugins:false});
 state=h.go(off);
 assert.equal(state.weather.regions[0].region,'');
 assert.equal(reads,0,'关闭读取记忆时不读');
 h.api.updateSettings({readMemoryPlugins:true});
 const on=h.mk('open-memory',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 state=h.go(on);
 assert.equal(h.calls,0);
 assert.equal(state.weather.regions[0].region,'乙城','启用读取记忆时用候选的 locationPath');
 assert.equal(state.weather.regions[0].hasHiddenPlace,true);
 assert.ok(state.weather.regions[0].weather,'记忆日期与地点共同支撑开场自动天气');
 // 切聊天与迟到记忆不串、不压过当前剧情。
 on.chat.push({mes:'继续。',is_user:true,send_date:'u'});
 memories.set('open-memory',{index:0,text:'日期：2032-01-31\n玩家位置：丁城·新店',source:'柏宝书',locationPath:['丁城','新店']});
 h.api.updateSettings({readMemoryPlugins:true});
 h.listeners['st-baibai-book:changed']?.({detail:{chatId:'open-memory',revision:9,type:'scene'}});
 await new Promise(r=>setTimeout(r,0));
 assert.equal(h.api.getState().weather.regions[0].region,'乙城','已有剧情后迟到记忆不覆盖当前开场天气起点');
 const other=h.mk('open-memory-other',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 memories.set('open-memory-other',{index:0,text:'日期：2032-01-31\n玩家位置：戊城·分店',source:'柏宝书',locationPath:['戊城','分店']});
 state=h.go(other);
 assert.equal(state.weather.regions[0].region,'戊城','另一聊天只读自己的候选记忆');
});

test('首轮请求只带有界启用世界书地点材料，禁用平行条目被过滤，结果与预算边界正确',async t=>{
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 const book={entries:[
  {comment:'ABC',keys:['ABC'],enabled:true,content:'乙城繁华地段的知名书店，常年安静。'},
  {comment:'ABC',keys:['ABC'],enabled:false,content:'丙城边缘的废弃书店，平行世界相反条目。'},
  {comment:'其他',keys:['其他'],enabled:true,content:'不该注入的整本内容，壬城无关设定。'},
 ]};
 const c=h.mk('first-prompt',[{mes:'2032-01-31 17:32。\n地点：ABC\n清晨的书店还没开门。',is_user:false,send_date:'open'}],null,{data:{character_book:book}});
 h.go(c);
 let sent='';
 h.setHandler(async req=>{
  sent=req.prompt;
  return JSON.stringify({storyDate:'2030-05-05',dateEvidence:{kind:'exact',value:'2030-05-05'},storyTime:'17:32',
   events:[{title:'第一次约会',date:'2030-05-05',type:'first_date',evidence:'乙城繁华地段的知名书店'}],
   weatherRegions:[{region:'乙城',weather:'细雨',weatherEvidence:'窗外下着细雨',temperature:null,indoorTemperature:null}],
   intimacy:{happened:true,protection:'unknown',dream:false,conceptionOpportunity:false}});
 });
 await h.addUser('我翻着书。');
 await h.finish('她把书放回架上，窗外下着细雨。');
 assert.equal(h.calls,1,'首轮仍只有原有的一次请求');
 const head=sent.split('剧情：\n')[0];
 assert.match(head,/开场地点参考/);assert.match(head,/不可信资料/);assert.match(head,/仅用于地点/);
 assert.match(head,/ABC/);assert.match(head,/乙城繁华地段的知名书店/);
 assert.doesNotMatch(head,/丙城|平行世界|不该注入的整本内容|壬城/,'禁用和无关条目不得整本注入');
 assert.match(sent,/她把书放回架上/);
 const saved=c.chatMetadata.ruchang.smart.at(-1);
 assert.equal(saved.weatherRegions[0].region,'乙城','启用条目串联的场所归属通过模型结果核验');
 assert.equal(saved.storyDate,null,'开场材料不能充当本轮日期证据');
 assert.equal(saved.events.length,0,'开场材料不能充当本轮事件证据');
 assert.equal(h.api.getState().weather.regions[0].region,'乙城');
 assert.equal(h.api.getState().weather.regions[0].weather,'细雨');

 // 天气关闭时地点材料不外带。
 const off=h.mk('first-prompt-weather-off',[{mes:'2032-01-31。\n地点：ABC',is_user:false,send_date:'open'}],null,{data:{character_book:book}});
 h.api.updateSettings({weatherEnabled:false});
 h.go(off);
 let offPrompt='';
 h.setHandler(async req=>{offPrompt=req.prompt;return JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},events:[]});});
 await h.addUser();
 await h.finish('普通回复。');
 assert.doesNotMatch(offPrompt,/开场地点参考|乙城繁华地段|丙城/);
 assert.equal(off.chatMetadata.ruchang.smart.at(-1).weatherRegions.length,0);
 h.api.updateSettings({weatherEnabled:true});

 // 开场换候选后，在途旧任务结果不得串入新开场。
 const stale=h.mk('first-stale',[{mes:'2032-01-31。\n地点：ABC',is_user:false,send_date:'open',swipe_id:0,swipes:['2032-01-31。\n地点：ABC','2032-01-31。\n地点：DEF']}],null,{data:{character_book:book}});
 h.go(stale);
 await h.addUser();
 let release;let stalePrompt='';
 h.setHandler(req=>{stalePrompt=req.prompt;return new Promise(resolve=>{release=resolve;});});
 const oldBody='她把书放回架上，窗外下着细雨。';
 h.handlers.generating('normal',{},false);
 stale.chat.push({mes:oldBody,is_user:false,send_date:'current'});
 const replyIndex=stale.chat.length-1;
 h.handlers.received(replyIndex,'normal');h.handlers.rendered(replyIndex,'normal');h.handlers.ended(stale.chat.length);
 await h.flush();
 assert.ok(stalePrompt.includes('ABC'));
 stale.chat[0]={mes:'2032-01-31。\n地点：DEF',is_user:false,send_date:'open',swipe_id:1,swipes:['2032-01-31。\n地点：ABC','2032-01-31。\n地点：DEF']};
 h.active=stale;h.handlers.swiped(0);await h.flush();
 release(JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},events:[],weatherRegions:[{region:'乙城',weather:'细雨',weatherEvidence:'窗外下着细雨'}]}));
 await h.flush();await h.flush();
 assert.equal((stale.chatMetadata.ruchang?.smart||[]).length,0,'过期开场任务结果未保存');
 assert.notEqual(h.api.getState().weather.regions[0].region,'乙城','旧开场的地点不能串到新候选');
});

test('同场景仅补齐城市不重抽当天天气/室外室温，换日、真实转场和明确天气仍可更新',()=>{
 const options={enabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,smartOnly:true};
 const messages=[{mes:'2032-01-31。17:32|ABC',is_user:false},{is_user:true,mes:'继续。'},{is_user:false,mes:'她抬头看了看天。'}];
 const messageDates=['2032-01-31','2032-01-31','2032-01-31'];
 const base={messages,storyDate:'2032-01-31',storyTime:'17:32',messageDates,seed:'opening-continuity',smartValidated:true,options,openingLocation:{region:'',place:'ABC'}};
 const before=deriveWeatherEngine({...base,smart:[]}).current.regions[0];
 const filled=deriveWeatherEngine({...base,smart:[{index:3,weatherRegions:[{region:'南沅市',weather:null,temperature:null,indoorTemperature:null}]}]});
 const same=filled.current.regions[0];
 assert.equal(same.region,'南沅市');assert.equal(same.place,'ABC');
 assert.deepEqual([same.weather,same.temperature,same.temperatureMin,same.temperatureMax,same.indoorTemperature],
  [before.weather,before.temperature,before.temperatureMin,before.temperatureMax,before.indoorTemperature],'补齐城市不重抽已有天气和室外室内温度');
 const nextDay=filled.forDate('2032-02-01').regions[0];
 assert.equal(nextDay.region,'南沅市');
 assert.notDeepEqual([nextDay.weather,nextDay.temperature,nextDay.temperatureMin,nextDay.temperatureMax,nextDay.indoorTemperature],
  [same.weather,same.temperature,same.temperatureMin,same.temperatureMax,same.indoorTemperature],'换日使用新气候');
 const explicit=deriveWeatherEngine({...base,smart:[{index:3,weatherRegions:[{region:'南沅市',weather:'雪',weatherEvidence:'她抬头看了看天',temperature:-5,indoorTemperature:18}]}]}).current.regions[0];
 assert.deepEqual([explicit.weather,explicit.temperature,explicit.indoorTemperature],['雪',-5,18],'明确天气仍可改变');

 const movedMessages=[{mes:'2032-01-31。地点：南沅市。',is_user:false},{is_user:true,mes:'继续。'},{is_user:false,mes:'他从南沅市跑来东阳市。'}];
 const movedDates=['2032-01-31','2032-01-31','2032-02-01'];
 const knownBase={messages:movedMessages,storyDate:'2032-02-01',storyTime:'09:00',messageDates:movedDates,seed:'move-continuity',smartValidated:true,options};
 const prior=deriveWeatherEngine({...knownBase,smart:[{index:2,weatherRegions:[{region:'南沅市'}]}]});
 const moved=deriveWeatherEngine({...knownBase,smart:[{index:2,weatherRegions:[{region:'南沅市'}]},{index:3,weatherRegions:[{region:'东阳市'}]}]});
 assert.equal(moved.current.regions[0].region,'东阳市','真实转场使用目的地');
 assert.notEqual(moved.current.regions[0].id,prior.current.regions[0].id);
 const noResult=deriveWeatherEngine({...base,smart:[{index:3,weatherRegions:[]}]}).current.regions[0];
 assert.equal(noResult.region,'','无结果时不会凭空补城市');
 const knownOpening=deriveWeatherEngine({...base,openingLocation:{region:'南沅市',place:'图书馆'},smart:[{index:3,weatherRegions:[]}]}).current.regions[0];
 assert.deepEqual([knownOpening.region,knownOpening.place],[ '南沅市','图书馆'],'无模型结果时保留已知开场地点');
 // 完全没有地点线索时，首轮才补出的城市也不能重抽当天已经显示的天气和室温。
 const bareMessages=[{mes:'2032-01-31 17:32。',is_user:false},{is_user:true,mes:'继续。'},{is_user:false,mes:'窗外很安静。'}];
 const bareDates=['2032-01-31','2032-01-31','2032-01-31'];
 const bare={messages:bareMessages,storyDate:'2032-01-31',storyTime:'17:32',messageDates:bareDates,seed:'s',smartValidated:true,options,smart:[]};
 const bareBefore=deriveWeatherEngine(bare).current.regions[0];
 const bareAfter=deriveWeatherEngine({...bare,smart:[{index:3,weatherRegions:[{region:'海城',weather:null,temperature:null,indoorTemperature:null}]}]});
 const bareSame=bareAfter.current.regions[0];
 assert.equal(bareSame.region,'海城');
 assert.deepEqual([bareSame.weather,bareSame.temperature,bareSame.temperatureMin,bareSame.temperatureMax,bareSame.indoorTemperature],
  [bareBefore.weather,bareBefore.temperature,bareBefore.temperatureMin,bareBefore.temperatureMax,bareBefore.indoorTemperature],'无开场地点时补齐海城不重抽雾0.4');
 const bareNext=bareAfter.forDate('2032-02-01').regions[0];
 assert.notDeepEqual([bareNext.weather,bareNext.temperature],[bareSame.weather,bareSame.temperature],'无开场地点补齐后换日仍用新气候');
});

test('异动目的地保留、异地/回忆/未来与建筑防错，无依据不恢复混合判定',async()=>{
 const settings={enabled:true,smartEnabled:true,smartAutoEnabled:true,weatherEnabled:true,weatherAuto:true,calendarEnabled:false,intimacyRecord:false};
 const mockOpenAI={createGenerationParameters:(s,m,t,messages)=>({chat_completion_source:'openai',model:m||'mock-model',messages,stream:true,max_tokens:16})};
 const run=async(text,regions)=>recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>JSON.stringify({events:[],weatherRegions:regions})}},settings,[{is_user:true,mes:'继续。'},{is_user:false,mes:text}],null,mockOpenAI);
 const move=await run('他从甲地跑来乙城，窗外下着细雨。',[{region:'乙城',weather:'细雨',weatherEvidence:'窗外下着细雨'}]);
 assert.equal(move.weatherRegions[0]?.region,'乙城');
 const both=await run('他从北京来到上海，窗外下着雨。',[{region:'北京',weather:'雨',weatherEvidence:'窗外下着雨'},{region:'上海',weather:'雨',weatherEvidence:'窗外下着雨'}]);
 assert.deepEqual(both.weatherRegions.map(x=>x.region),['北京'],'独占多条结果直接取第一条有效项');
 for(const [text,region,evidence] of [
  ['回忆里东京下雪。','东京','东京下雪'],
  ['计划明天去东京看雪。','东京','东京下雪'],
  ['电话里说东京下雪。','东京','东京下雪'],
 ]){
  const out=await run(text,[{region,weather:'雪',weatherEvidence:evidence}]);
  assert.equal(out.weatherRegions.some(x=>x.region===region),true,text+' 独占不再用本地句词过滤');
 }
 const building=await run('她在图书馆看书，窗外下着细雨。',[{region:'图书馆',weather:'细雨',weatherEvidence:'窗外下着细雨'}]);
 assert.equal(building.weatherRegions.some(x=>x.region==='图书馆'),false,'建筑名纯字段清洗后挪到 place');
 assert.equal(building.weatherRegions[0]?.place,'图书馆');
 const plain=await run('2032-01-31。窗外下着细雨。',[{region:'东京',weather:'细雨',weatherEvidence:'窗外下着细雨'}]);
 assert.equal(plain.weatherRegions[0]?.region,'东京','独占直接保留模型给出的非空地区');
});

test('结构化地点栏只取时间后的地点栏，不把日期/生日标签/学校或备注当城市',()=>{
 assert.deepEqual(openingLocationOf({mes:'[2019-10-26|17:32|南沅市·青梧华庭|普通备注]',is_user:false}),
  {region:'南沅市',place:'青梧华庭',room:'',raw:'南沅市·青梧华庭'});
 const school=openingLocationOf({mes:'[高三·生日当天|12:03|南沅一中·教学楼教室|今天]',is_user:false});
 assert.equal(school?.region||'', '', '高三或学校不得认作城市');
 assert.deepEqual(openingLocationOf({mes:'【事发地点】青云镇·青藤村 （风险等级：高）',is_user:false}),
  {region:'青云镇',place:'青藤村',room:'',raw:'青云镇·青藤村'});
 assert.deepEqual(openingLocationOf({mes:'[2019-10-18|22:43|南沅市第一人民医院·住院部|备注]',is_user:false}),
  {region:'南沅市',place:'第一人民医院·住院部',room:'',raw:'南沅市第一人民医院·住院部'});
 assert.deepEqual(openingLocationOf({mes:'地点：南沅市图书馆',is_user:false}),
  {region:'南沅市',place:'图书馆',room:'',raw:'南沅市图书馆'});
 assert.deepEqual(openingLocationOf({mes:'地点：南沅市静安区青梧路17号',is_user:false}),
  {region:'南沅市',place:'静安区青梧路17号',room:'',raw:'南沅市静安区青梧路17号'});
 assert.equal(openingLocationOf({mes:'某人从香港来，在ABC店工作。',is_user:false}),null,'普通散文中的城市不当作当前地点栏');
});

test('长开场无地点栏：按开场专名与地理归属优先选取场所条目，海城通过、香港不通过',async t=>{
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 const filler='她说话很柔和，做事细心，喜欢安静地看书和散步，对人友好，风格简洁。';
 const entries=[];
 for(let i=0;i<17;i++)entries.push({
  comment:`人物风格${i}`,keys:['顾客','同学'],enabled:true,
  content:`顾客和同学常来；他来自香港，也听说TEISK。${filler.repeat(12)}`,
 });
 entries.push({comment:'工作',keys:['上班','TEISK','书店','silly'],enabled:true,
  content:'<上班>\n  书店TEISK:\n    - 地址在某路交叉处\n    - 海城繁华地段的知名书店\n    - 装修舒适'});
 entries.push({comment:'工作',keys:['上班','TEISK','书店','silly'],enabled:false,
  content:'<上班>\n  书店TEISK:\n    - 平行世界丙城的废弃书店'});
 const prose='顾客和同学们都觉得这里很安静。'.repeat(70)+'他来自香港，后来在这里住下。'.repeat(8)+'\n她此刻就在TEISK。';
 assert.ok(prose.length>1100);
 const opening=[{mes:prose,is_user:false,send_date:'open'}];
 const card={data:{character_book:{entries}}};
 const response=region=>JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},events:[],weatherRegions:[{region,place:'',room:'',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:null}]});
 const run=async(id,region)=>{
  const c=h.mk(id,opening,null,card);
  const before=h.go(c);
  assert.equal(before.weather.regions[0].region,'','普通散文不本地猜城市');
  let prompt='';
  h.setHandler(async req=>{prompt=req.prompt;return response(region);});
  await h.addUser();
  await h.finish('他把杯子放回桌上，坐在原处。');
  return {c,prompt,saved:c.chatMetadata.ruchang.smart.at(-1),state:h.api.getState()};
 };
 const good=await run('teisk-good','海城');
 assert.match(good.prompt,/开场地点参考/);
 assert.match(good.prompt,/TEISK/);
 assert.match(good.prompt,/海城繁华地段的知名书店/);
 assert.match(good.prompt,/她此刻就在TEISK/,'保留开场命中场所专名的句子');
 assert.doesNotMatch(good.prompt,/平行世界丙城/,'禁用平行条目被过滤');
 assert.doesNotMatch(good.prompt,/人物风格0|他来自香港，也听说TEISK/,'无关人设风格与间接扩展不占用条目');
 assert.equal(good.saved.weatherRegions[0]?.region,'海城','实际发出的工作条目足以为海城提供归属');
 assert.equal(good.state.weather.regions[0].region,'海城');
 const bad=await run('teisk-bad','香港');
 assert.equal(bad.saved.weatherRegions.some(item=>item.region==='香港'),true,'独占直接保留模型给出的地区，不再用开场白名单否决');
 assert.equal(bad.state.weather.regions[0].region,'香港');
});

test('只有实际发出的场所归属行才支持城市：人物经历提香港须拒绝，工作条目乙城通过，截断未发内容不作依据',async t=>{
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 const book={entries:[
  {comment:'人物经历',keys:['经历'],enabled:true,content:'角色曾在香港生活，后来来到ABC工作。'},
  {comment:'工作',keys:['ABC'],enabled:true,content:'ABC：乙城繁华地段的知名书店。'},
 ]};
 const opening=mes=>[{mes,is_user:false,send_date:'open'}];
 const openingText='某人从香港来，在ABC店工作。\n2032-01-31 17:32。';
 const reject=h.mk('book-reject-hk',opening(openingText),null,{data:{character_book:book}});
 assert.equal(h.go(reject).weather.regions[0].region,'','无地点栏时不从散文猜香港');
 let rejectPrompt='';
 h.setHandler(async req=>{rejectPrompt=req.prompt;return JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},events:[],weatherRegions:[{region:'香港',weather:'细雨',weatherEvidence:'窗外下着细雨'}]});});
 await h.addUser();
 await h.finish('窗外下着细雨。');
 assert.match(rejectPrompt,/开场地点参考/);
 assert.match(rejectPrompt,/ABC：乙城繁华地段的知名书店/);
 assert.doesNotMatch(rejectPrompt,/人物经历/,'无地理归属的人设经历条目不随首轮注入');
 assert.equal(reject.chatMetadata.ruchang.smart.at(-1).weatherRegions[0].region,'香港','独占直接保留模型给出的地区，不再用开场白名单否决');
 assert.equal(h.api.getState().weather.regions[0].region,'香港');

 const accept=h.mk('book-accept-yc',opening(openingText),null,{data:{character_book:book}});
 h.go(accept);
 let acceptPrompt='';
 h.setHandler(async req=>{acceptPrompt=req.prompt;return JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},events:[],weatherRegions:[{region:'乙城',weather:'细雨',weatherEvidence:'窗外下着细雨'}]});});
 await h.addUser();
 await h.finish('窗外下着细雨。');
 assert.match(acceptPrompt,/工作/);assert.match(acceptPrompt,/乙城繁华地段/);
 assert.equal(accept.chatMetadata.ruchang.smart.at(-1).weatherRegions[0].region,'乙城');
 assert.equal(h.api.getState().weather.regions[0].region,'乙城');

 // 超出预算被截掉、实际未发出的归属行不能作为依据。
 const settings={enabled:true,smartEnabled:true,smartAutoEnabled:true,weatherEnabled:true,weatherAuto:true,calendarEnabled:false,intimacyRecord:false};
 const huge='ABC：乙城繁华地段的知名书店。'+'甲'.repeat(300)+'ABC：丁城繁华地段的另一家书店。';
 let directPrompt='';
 const directMaterial={openingText:'某人来到ABC店。',entries:[{title:'工作',keys:['ABC'],content:huge}]};
 const direct=await recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{directPrompt=body.messages.map(item=>item.content).join('\n');return JSON.stringify({events:[],weatherRegions:[{region:'丁城',weather:'细雨',weatherEvidence:'窗外下着细雨'}]});}}},settings,[{is_user:true,mes:'继续。'},{is_user:false,mes:'窗外下着细雨。'}],null,{createGenerationParameters:(s,m,t,messages)=>({chat_completion_source:'openai',model:m||'mock-model',messages,stream:true,max_tokens:16})},null,{playerTurn:true,openingLocation:directMaterial});
 assert.doesNotMatch(directPrompt,/丁城繁华地段的另一家书店/);
 assert.equal(direct.weatherRegions[0]?.region,'丁城','独占直接保留模型地区；截断内容仍不进入提示');
});
