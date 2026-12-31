import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 合成宿主和虚构聊天；模型回复、存储和更新检查均为本地桩。
const DATE='2026-03-10',CARD='linxia.png';
const moduleUrl=source=>'data:text/javascript,'+encodeURIComponent(source);
let hostSequence=0;

async function host(t) {
 const globals=['SillyTavern','document','location','localStorage','fetch','__logicCrossApi'];
 const descriptors=new Map(globals.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 t.after(()=>{for(const [key,descriptor] of descriptors)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 const handlers={},shared={},prompts=[],modelReplies=[];
 const personaUrl=moduleUrl('export let user_avatar="alice";export function setAvatar(value){user_avatar=value;}')+`#cross-${++hostSequence}`;
 const personas=await import(personaUrl);
 const reply=JSON.stringify({storyDate:null,events:[],intimacy:{happened:true,protection:'no',dream:false}});
 const mk=id=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙蓝',avatar:CARD}],name1:'小甲',name2:'乙蓝',
  chat:[{mes:`${DATE}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',MESSAGE_UPDATED:'updated',MESSAGE_SWIPED:'swiped',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered'},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages.map(item=>item.content).join('\n'),responseLength:body.max_tokens};return ctx.active.generateRaw(opts);}},
  eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},
  generateRaw:async({prompt})=>{prompts.push(prompt);modelReplies.push(JSON.parse(reply));return reply;}});
 const ctx={active:mk('boot')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};
 globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.fetch=()=>{throw new Error('合成宿主禁止联网');};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${personaUrl}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(settings,model,type,messages)%7Breturn%20%7Bchat_completion_source%3A%22openai%22%2Cmodel%3Amodel%7C%7C%22mock-model%22%2Cmessages%2Cstream%3Atrue%2Cmax_tokens%3A16%7D%3B%7D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${moduleUrl('export function mountUI(api){globalThis.__logicCrossApi=api;return {refresh(){}}} ')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${moduleUrl('export function createUpdateChecker(){return {check(){},invalidate(){}}} ')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// logic-cross host ${hostSequence}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__logicCrossApi;
 const go=c=>{ctx.active=c;handlers.chat();return api.getState();};
 const say=(c,text,user=false)=>{
  const index=c.chat.length;
  c.chat.push({mes:text,is_user:user,send_date:`${c.chatId}-${index}`});
  if(user)handlers.sent(index);else handlers.received(index,'normal');
  return api.getState();
 };
 const persona=(avatar,name)=>{personas.setAvatar(avatar);ctx.active.name1=name;handlers.persona();return api.getState();};
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(resolve=>setTimeout(resolve,0));for(let i=0;i<15;i++)await Promise.resolve();};
 return {api,mk,go,say,persona,shared,prompts,modelReplies,handlers,flush};
}
const meta=c=>c.chatMetadata.ruchang;


function speedRetry(t){const real=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>real(fn,ms===300?0:ms,...args));}
const reply=()=>JSON.stringify({events:[],intimacy:{happened:false,protection:'unknown',dream:false}});

test('手动当轮网络失败后只重试原输入，成功摘要记录实际次数',async t=>{
 speedRetry(t);const {api,mk,go,say}=await host(t),c=mk('retry-manual');go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartRetryCount:1});say(c,'普通合成剧情。');
 const prompts=[];c.generateRaw=async({prompt})=>{prompts.push(prompt);if(prompts.length===1)throw new Error('network');return reply();};
 await api.recognizeOnce();assert.equal(prompts.length,2);assert.equal(prompts[0],prompts[1]);
 assert.equal(meta(c).smartRecent.at(-1).kind,'ok');assert.equal(meta(c).smartRecent.at(-1).retryCount,1);
});

test('自动当轮用尽重试后不本地接手，只留下失败次数',async t=>{
 speedRetry(t);const {api,mk,go,handlers,flush}=await host(t),c=mk('retry-fallback');go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true,smartRetryCount:1});api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:0}});
 let calls=0;c.generateRaw=async()=>{calls++;throw new Error('network');};
 handlers.generating('normal',{},false);c.chat.push({mes:'我们发生了关系。',is_user:false,send_date:'new'});handlers.received(1,'normal');handlers.rendered(1);handlers.ended(2);
 for(let i=0;i<5;i++)await flush();assert.equal(calls,2);assert.equal((meta(c).intimacyRecords||[]).length,0);assert.equal((meta(c).pregnancyAttempts||[]).length,0);
 assert.equal(meta(c).smartRecent.at(-1).kind,'failed');assert.equal(meta(c).smartRecent.at(-1).retryCount,1);assert.equal(meta(c).smartRecent.at(-1).localFallback,undefined);
});

test('鉴权、余额、限流、主动取消与格式错误都只发一次，连接测试也不重试',async t=>{
 speedRetry(t);const {api,mk,go,say}=await host(t);
 for(const [id,result] of [['auth',Object.assign(new Error('auth'),{status:403})],['balance',Object.assign(new Error('insufficient_quota'),{status:503})],['nested-429',Object.assign(new Error('outer'),{status:503,response:{status:429}})],['nested-401',Object.assign(new Error('outer'),{status:503,cause:{status:401}})],['nested-403',Object.assign(new Error('outer'),{status:503,response:{status:403}})],['nested-402',Object.assign(new Error('outer'),{status:503,response:{status:402}})],['nested-abort',Object.assign(new Error('outer'),{status:503,cause:{name:'AbortError'}})],['nested-format',Object.assign(new Error('outer'),{status:503,cause:{smartFailureKind:'format'}})],['code-rate',Object.assign(new Error('rate_limit_exceeded'),{status:503})],['code-auth',Object.assign(new Error('invalid_api_key'),{status:503})],['wrapped-format',Object.assign(new Error('格式错误'),{status:503})],['wrapped-empty',Object.assign(new Error('回复为空'),{status:503})],['wrapped-truncated',Object.assign(new Error('达到输出上限'),{status:503})],['wrapped-setup',Object.assign(new Error('请重新选择连接'),{status:503})],['rate',Object.assign(new Error('rate'),{status:429})],['abort',Object.assign(new Error('aborted'),{name:'AbortError'})],['format','not-json'],['empty',''],['truncated',{choices:[{finish_reason:'length',message:{content:'{}'}}]}]]){
  const c=mk('permanent-'+id);go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartRetryCount:3});say(c,'合成剧情。');
  let calls=0;c.generateRaw=async()=>{calls++;if(result instanceof Error)throw result;return result;};
  if(id==='truncated')await api.recognizeOnce();else await assert.rejects(api.recognizeOnce(),id);assert.equal(calls,1,id);assert.equal(meta(c).smartRecent.at(-1)?.retryCount,undefined,id);
 }
 const c=mk('connection-test');go(c);api.updateSettings({smartEnabled:true,smartRetryCount:3});let calls=0;c.generateRaw=async()=>{calls++;throw new Error('network');};
 assert.equal((await api.testSmartConnection()).status,'failed');assert.equal(calls,1);
});

test('重试等待时无事件改楼或改次数，不发下一次也不写过期日志',async t=>{
 const real=globalThis.setTimeout;let wake=null;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>ms===300?(wake=fn,0):real(fn,ms,...args));
 const {api,mk,go,say,flush}=await host(t);
 for(const mode of ['body','count','off']){
  const c=mk('stale-'+mode);go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartRetryCount:1});say(c,'旧正文。');
  let calls=0;c.generateRaw=async()=>{calls++;throw new Error('network');};wake=null;const pending=api.recognizeOnce();await flush();assert.ok(wake,mode);
  if(mode==='body')c.chat[1].mes='新正文。';else if(mode==='count')api.updateSettings({smartRetryCount:0});else api.updateSettings({smartEnabled:false});
  wake();await assert.rejects(pending,e=>e.code==='RUCHANG_SMART_STALE');assert.equal(calls,1,mode);assert.equal(meta(c).smartRecent?.length||0,0,mode);
 }
});

test('单次超时后可重试，原请求迟到不能再次写入',async t=>{
 const real=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>real(fn,ms===300?0:ms===1000?10:ms,...args));
 const {api,mk,go,say,flush}=await host(t),c=mk('retry-timeout');go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartRetryCount:1,smartTimeoutSeconds:1});say(c,'合成回复。');
 let calls=0,release;c.generateRaw=()=>{calls++;return calls===1?new Promise(resolve=>{release=resolve;}):Promise.resolve(reply());};
 await api.recognizeOnce();assert.equal(calls,2);assert.equal(meta(c).smartRecent.length,1);assert.equal(meta(c).smartRecent[0].retryCount,1);
 const snapshot=JSON.stringify(meta(c).smart);release(reply());await flush();assert.equal(JSON.stringify(meta(c).smart),snapshot);assert.equal(meta(c).smartRecent.length,1);
});

test('纯上游 503 在宿主中仍按设置重试一次',async t=>{
 speedRetry(t);const {api,mk,go,say}=await host(t),c=mk('pure-503');go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartRetryCount:1});say(c,'合成剧情。');
 let calls=0;c.generateRaw=async()=>{calls++;if(calls===1)throw Object.assign(new Error('upstream'),{status:503});return reply();};
 await api.recognizeOnce();assert.equal(calls,2);assert.equal(meta(c).smartRecent.at(-1).retryCount,1);
});

test('空响应分类贯穿真实宿主状态且不保存思考，不扩大重试',async t=>{
 const {api,mk,go,say}=await host(t),secret='synthetic private reasoning';
 const cases=[
  ['emptyReply',{choices:[{message:{content:''},finish_reason:'stop'}]}],
  ['reasoningOnly',{choices:[{message:{content:'',reasoning_content:secret},finish_reason:'stop'}]}],
  ['truncated',{choices:[{message:{content:'',reasoning_content:secret},finish_reason:'length'}]}],
  ['filtered',{choices:[{message:{content:null,refusal:'synthetic refusal'},finish_reason:'content_filter'}]}],
 ];
 for(const [reason,raw] of cases){
  const c=mk('empty-'+reason);go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartRetryCount:3});say(c,'合成剧情。');
  let calls=0;c.generateRaw=async()=>{calls++;return raw;};
  await assert.rejects(api.recognizeOnce(),error=>error.smartFailureKind===reason);
  assert.equal(calls,1);assert.equal(meta(c).smartRecent.at(-1).reason,reason);
  assert.doesNotMatch(JSON.stringify(meta(c)),/synthetic private reasoning|synthetic refusal/);
  const before=JSON.stringify(meta(c));assert.deepEqual(await api.testSmartConnection(),{status:'failed',reason});
  assert.equal(calls,2);assert.equal(JSON.stringify(meta(c)),before,'connection test writes no recognition state');
 }
});
