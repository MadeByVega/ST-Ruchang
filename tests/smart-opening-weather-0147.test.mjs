import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {readOpeningMemoryScene,readMemoryScene} from '../memory-source.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t){
 const hostId=++sequence;
 const keys=['SillyTavern','document','location','localStorage','fetch','__openingWeatherApi'];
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
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__openingWeatherApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// opening weather host ${hostId}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__openingWeatherApi,persona=await import(personaUrl);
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
const smartOn={enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,weatherEnabled:true,weatherAuto:true,weatherPlace:true,readMemoryPlugins:true};

// Simulated STBaiBaiBook: floor 0 is valid with the given memory; later floors are ordinary.
function baiBai(book){
 const current=()=>globalThis.SillyTavern.getContext();
 return {apiVersion:1,getFloor(index){
  const c=current(),chat=c?.chat||[];
  const entry=book[c?.chatId];
  if(index!==0||!entry||!chat.length)return null;
  const message=chat[0];
  return {apiVersion:1,chat:{id:c.chatId,length:chat.length},floor:0,role:'assistant',omitted:false,
   memory:{valid:true,timeEnd:entry.timeEnd??'2032-01-31 17:32',delta:{locationPath:entry.locationPath},...(entry.id?{id:entry.id}:{}),...entry.extra}};
 }};
}

test('开场记忆地点在首轮、A-B-A 往返、冷启动与有无模型城市下都还原天气起点',async t=>{
 const previous=globalThis.STBaiBaiBook;
 const book={};
 globalThis.STBaiBaiBook=baiBai(book);
 t.after(()=>{if(previous===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=previous;});
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 book['chat-a']={locationPath:['乙城','XYZ店']};
 book['chat-b']={locationPath:['戊城','分店']};
 const a=h.mk('chat-a',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 let state=h.go(a);
 assert.equal(h.calls,0);
 assert.equal(state.storyDate,'2032-01-31');
 assert.equal(state.weather.regions[0].region,'乙城');
 const initial=[state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature];
 assert.ok(initial[0]);assert.ok(Number.isFinite(initial[1]));assert.ok(Number.isFinite(initial[2]));
 const respond=regions=>JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},storyTime:'17:32',events:[],weatherRegions:regions});
 // No model city.
 h.setHandler(async()=>respond([]));
 await h.addUser();
 await h.finish('他笑了笑');
 state=h.api.getState();
 assert.deepEqual([state.weather.regions[0].region,state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['乙城',...initial],'首轮后保留开场记忆城市与天气');
 assert.equal(h.calls,1);
 // A -> B -> A
 const b=h.mk('chat-b',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 h.go(b);
 assert.equal(h.api.getState().weather.regions[0].region,'戊城');
 state=h.go(a);
 assert.deepEqual([state.storyDate,state.weather.regions[0].region,state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['2032-01-31','乙城',...initial],'A-B-A 返回后城市和天气完整保留');

 // Cold start: same saved chat and metadata in a new host.
 const savedChat=JSON.parse(JSON.stringify(a.chat));
 const savedMeta=JSON.parse(JSON.stringify(a.chatMetadata));
 const h2=await host(t);
 h2.api.updateSettings({...smartOn});
 const cold=h2.mk('chat-a',savedChat,savedMeta);
 state=h2.go(cold);
 assert.deepEqual([state.storyDate,state.weather.regions[0].region,state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['2032-01-31','乙城',...initial],'冷启动新宿主恢复开场记忆城市和天气');
 assert.equal(h2.calls,0,'冷启动不追加请求');

 // Model returns only the city with blank readings.
 const h3=await host(t);
 h3.api.updateSettings({...smartOn});
 book['chat-c']={locationPath:['乙城','XYZ店']};
 const c=h3.mk('chat-c',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 const cInitial=h3.go(c).weather.regions[0];
 const cWeather=[cInitial.weather,cInitial.temperature,cInitial.indoorTemperature];
 h3.setHandler(async()=>respond([{region:'乙城',weather:'',temperature:null}]));
 await h3.addUser();
 await h3.finish('他笑了笑');
 const d=h3.mk('chat-d',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 book['chat-d']={locationPath:['戊城','分店']};
 h3.go(d);
 state=h3.go(c);
 assert.deepEqual([state.weather.regions[0].region,state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['乙城',...cWeather],'有模型城市但无天气时 A-B-A 不重抽天气');
});

test('无效0楼不把整聊快照地点当地点注入或缓存，随后有效0楼仍可读',async t=>{
 const previous=globalThis.STBaiBaiBook;
 let valid=false;
 globalThis.STBaiBaiBook={apiVersion:1,
  getFloor(index){
   const c=globalThis.SillyTavern.getContext(),chat=c?.chat||[];
   if(index!==0||!chat.length)return null;
   return {apiVersion:1,chat:{id:c.chatId,length:chat.length},floor:0,role:'assistant',omitted:false,
    memory:valid?{valid:true,timeEnd:'2032-01-31 17:32',delta:{locationPath:['乙城','XYZ店']}}:{valid:false}};
  },
  getSnapshot(){
   const c=globalThis.SillyTavern.getContext(),chat=c?.chat||[];
   return {apiVersion:1,chat:{id:c.chatId,length:chat.length},coverage:{missingAiFloors:[],complete:true},
    point:{upToExclusive:chat.length},state:{locationPath:['丙城','天际书店']}};
  }};
 t.after(()=>{if(previous===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=previous;});
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 const c=h.mk('invalid-opening',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 let state=h.go(c);
 assert.notEqual(state.weather.regions[0].region,'丙城','整聊快照地点不能冒充开场');
 assert.equal(state.storyDate,null);
 let prompt='';
 h.setHandler(async req=>{prompt=req.prompt;return JSON.stringify({storyDate:null,events:[],weatherRegions:[]});});
 await h.addUser();
 await h.finish('他笑了笑');
 assert.doesNotMatch(prompt,/丙城|天际书店/,'无效0楼不向首次识别注入整聊快照地点');
 state=h.api.getState();
 assert.notEqual(state.weather.regions[0].region,'丙城');
 valid=true;
 h.listeners['st-baibai-book:changed']?.({detail:{chatId:'invalid-opening',revision:2,type:'scene'}});
 await h.flush();
 state=h.api.getState();
 assert.equal(state.storyDate,'2032-01-31');
 assert.equal(state.weather.regions[0].region,'乙城','随后有效的0楼开场仍可读取');
});

test('开场记忆只有日期时不缓存阻塞，后续补出地点仍能作为天气起点',async t=>{
 const previous=globalThis.STBaiBaiBook;
 let locationPath=null;
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(index){
  const c=globalThis.SillyTavern.getContext(),chat=c?.chat||[];
  if(index!==0||!chat.length)return null;
  return {apiVersion:1,chat:{id:c.chatId,length:chat.length},floor:0,role:'assistant',omitted:false,
   memory:{valid:true,timeEnd:'2032-01-31 17:32',delta:locationPath?{locationPath}:{}}};
 }};
 t.after(()=>{if(previous===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=previous;});
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 const c=h.mk('date-only-opening',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 let state=h.go(c);
 assert.equal(state.storyDate,'2032-01-31');
 assert.equal(state.weather.regions[0].region,'');
 locationPath=['乙城','XYZ店'];
 h.handlers.chat();
 await h.flush();
 state=h.api.getState();
 assert.equal(state.weather.regions[0].region,'乙城','仅有日期时的空地点不应阻止后续首次可用位置');
});

test('开场记忆读取只还原有效0楼，不把最新楼、错绑候选或撤销页当作起点',()=>{
 const previous=globalThis.STBaiBaiBook;
 try {
  const chat=[
   {mes:'普通开场。',is_user:false,swipe_id:1,swipes:['旧开场。','普通开场。'],extra:{bbs_leaf:{id:'leaf-b',swipe:1,delta:{}}}},
   {mes:'继续。',is_user:true},
   {mes:'最新回复。',is_user:false},
  ];
  const floor=(index,memory)=>({apiVersion:1,chat:{id:'swipe-open',length:chat.length},floor:index,role:'assistant',omitted:false,memory});
  let zero={valid:true,id:'leaf-b',timeEnd:'2032-01-31 17:32',delta:{locationPath:['乙城','XYZ店']}};
  const latest={valid:true,id:'leaf-latest',timeEnd:'2032-02-02 08:00',delta:{locationPath:['新城市','新店']}};
  globalThis.STBaiBaiBook={apiVersion:1,getFloor:index=>index===0?floor(0,zero):index===2?floor(2,latest):null};
  const ctx={chatId:'swipe-open',chat,name1:'小满',name2:'阿舟'};
  const opening=readOpeningMemoryScene(ctx);
  assert.equal(opening.index,0);
  assert.match(opening.text,/日期：2032-01-31/);
  assert.deepEqual(opening.locationPath,['乙城','XYZ店']);
  assert.equal(readMemoryScene(ctx).index,2,'完整读取仍以最新有效楼为当前场景');
  zero={...zero,valid:false};
  assert.equal(readOpeningMemoryScene(ctx),null,'0楼无效时不拿最新楼冒充开场');
  zero={...zero,valid:true,id:'wrong-leaf'};
  assert.equal(readOpeningMemoryScene(ctx),null,'0楼叶绑定不符时拒绝');
  zero={...zero,id:'leaf-b',swipe_id:0};
  assert.equal(readOpeningMemoryScene(ctx),null,'显式候选页码冲突时拒绝');
  zero={valid:true,id:'leaf-b',swipe_id:1,timeEnd:'2032-01-31 17:32',delta:{locationPath:['乙城','XYZ店']}};
  globalThis.STBaiBaiBook={apiVersion:1,getFloor:index=>index===0?{...floor(0,zero),chat:{id:'swipe-open',length:1}}:null};
  assert.equal(readOpeningMemoryScene(ctx),null,'0楼不属于当前聊天长度时拒绝');
 } finally {if(previous===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=previous;}
});

test('开场记忆城市保留明确天气、真实转场与 swipe 绑定且迟到记忆不覆盖',async t=>{
 const previous=globalThis.STBaiBaiBook;
 const book={};
 globalThis.STBaiBaiBook=baiBai(book);
 t.after(()=>{if(previous===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=previous;});
 const h=await host(t);
 h.api.updateSettings({...smartOn});
 book['chat-explicit']={locationPath:['乙城','XYZ店']};
 const c=h.mk('chat-explicit',[{mes:'普通开场。',is_user:false,send_date:'open'}]);
 const initial=h.go(c).weather.regions[0];
 assert.ok(initial.weather&&Number.isFinite(initial.temperature));
 const respond=body=>JSON.stringify({storyDate:'2032-01-31',dateEvidence:{kind:'exact',value:'2032-01-31'},events:[],...body});
 h.setHandler(async()=>respond({weatherRegions:[{region:'乙城',weather:'雪',weatherEvidence:'窗外下着雪'}]}));
 await h.addUser();
 await h.finish('窗外下着雪。');
 let state=h.api.getState();
 assert.equal(state.weather.regions[0].region,'乙城');
 assert.equal(state.weather.regions[0].weather,'雪','明确天气覆盖开场自动天气');
 assert.notEqual(state.weather.regions[0].weather,initial.weather);
 // Late floor-0 memory change does not replace the established opening city.
 book['chat-explicit']={locationPath:['丁城','新店']};
 h.listeners['st-baibai-book:changed']?.({detail:{chatId:'chat-explicit',revision:9,type:'scene'}});
 await new Promise(r=>setTimeout(r,0));
 state=h.api.getState();
 assert.equal(state.weather.regions[0].region,'乙城','迟到记忆不覆盖开场起点');
 // Explicit transfer.
 h.setHandler(async()=>respond({weatherRegions:[{region:'东阳市'}]}));
 await h.addUser('我们出发。');
 await h.finish('他从乙城来到东阳市。');
 state=h.api.getState();
 assert.equal(state.weather.regions[0].region,'东阳市','明确转场使用目的地');

 // Swipe selection: floor-0 memory follows the selected swipe binding.
 h.setHandler(async()=>respond({weatherRegions:[]}));
 const swipes=['普通开场甲。','普通开场乙。'];
 book['chat-swipe']={locationPath:['乙城','XYZ店'],id:'leaf-open'};
 const swipe=h.mk('chat-swipe',[{mes:swipes[0],swipes,swipe_id:0,extra:{bbs_leaf:{id:'leaf-open',swipe:0,delta:{}}},is_user:false,send_date:'open'}]);
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(index){
  const ctx=globalThis.SillyTavern.getContext(),chat=ctx.chat;
  if(index!==0||ctx.chatId!=='chat-swipe')return null;
  const selected=chat[0].swipe_id;
  const locationPath=selected===0?['乙城','XYZ店']:['丙城','旧店'];
  const id=selected===0?'leaf-open':'leaf-other';
  return {apiVersion:1,chat:{id:ctx.chatId,length:chat.length},floor:0,role:'assistant',omitted:false,
   memory:{valid:true,id,timeEnd:'2032-01-31 17:32',delta:{locationPath}}};
 }};
 state=h.go(swipe);
 assert.equal(state.weather.regions[0].region,'乙城');
 swipe.chat[0].mes=swipes[1];swipe.chat[0].swipe_id=1;swipe.chat[0].extra.bbs_leaf={id:'leaf-other',swipe:1,delta:{}};
 h.handlers.swiped(0);await h.flush();
 state=h.api.getState();
 assert.equal(state.weather.regions[0].region,'丙城','换候选后只认当前候选绑定的开场地点');
});
