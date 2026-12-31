import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {messagesHash,fingerprint} from '../timeline.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t,account=null){
 const hostId=++sequence,counterKey=`__firstDateTimelineCalls_${hostId}`;
 const keys=['SillyTavern','document','location','localStorage','fetch','__firstDateApi','__memoryProbe',counterKey];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 globalThis[counterKey]={recent:0,opening:0};
 const personaUrl=url(`export let user_avatar="fixture";export function setAvatar(v){user_avatar=v}/*${hostId}*/`);
 const handlers={},listeners={},shared=account||{};let active,calls=0,prompts=[],handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat,meta=null)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:meta||{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages[0].content,responseLength:body.max_tokens};if(typeof opts.prompt==='string'&&opts.prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});const out=Promise.resolve(handler(opts));calls++;prompts.push(opts.prompt);return out;}},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},generateRaw:async opts=>{calls++;prompts.push(opts.prompt);return handler(opts);}});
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
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__firstDateApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
  .replace("'./memory-source.js?v=0.1.51-beta.5'",`'${url('export function readMemoryScene(c){return globalThis.__memoryProbe?globalThis.__memoryProbe(c):null}')}'`);
 const timelineFile=new URL('../timeline.js',import.meta.url).href;
 const timelineWrapper=`data:text/javascript,${encodeURIComponent(`export * from "${timelineFile}";import{recentFirstDate as __recent,openingFirstDate as __opening}from"${timelineFile}";export function recentFirstDate(...a){globalThis.${counterKey}.recent++;return __recent(...a);}export function openingFirstDate(...a){globalThis.${counterKey}.opening++;return __opening(...a);}`)}`;
 source=source.replace(/'\.\/timeline\.js\?v=[^']+'/,`'${timelineWrapper}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// first-date host ${hostId}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__firstDateApi,persona=await import(personaUrl);
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat();return api.getState();};
 const finish=async text=>{handlers.generating('normal',{},false);active.chat.push({mes:text,is_user:false,send_date:'current'});const i=active.chat.length-1;handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();};
 return {api,mk,go,handlers,listeners,flush,finish,persona,setHandler:f=>handler=f,get calls(){return calls;},get prompts(){return prompts;},get timelineCalls(){return globalThis[counterKey];},get active(){return active;},set active(v){active=v;}};
}

test('新开场首屏：NOW/时刻零请求，候选跟随所选页，忽略隐藏与非当前内容',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,weatherEnabled:true,weatherAuto:true});
 const opening='<mise-en-scene>\nNOW｜2030-01-04 08:15，香港，室外晴朗（18℃），室内21℃。\n</mise-en-scene>\n清晨，窗外下着暴雨，他们第一次约会，关系更进一步。';
 const c=h.mk('first-now',[{mes:opening,is_user:false,swipe_id:1,swipes:['<mise-en-scene>\nNOW｜2029-12-31 23:00\n</mise-en-scene>\n旧候选。',opening]}]);
 let state=h.go(c);
 assert.equal(state.storyDate,'2030-01-04');assert.equal(state.storyTime,'08:15');assert.equal(state.dateEstimated,false);
 assert.equal(state.dateSource,'auto');assert.equal(state.memorySource,null);assert.equal(h.calls,0);
 assert.equal(state.events.some(e=>e.source==='auto'),false,'开局有纪念日报道不等于本地事件');
 state=h.api.getState();assert.equal(state.storyDate,'2030-01-04');assert.equal(h.calls,0,'重复读取不新增请求');

 const hidden=h.mk('hidden-only',[{mes:'<draft>2030-05-06 11:11</draft>\n<NEXT>2031-01-01</NEXT>\nCAL｜2031-02-02\n旧信里写着 2032-03-04。\n只剩天气和亲密。',is_user:false}]);
 assert.equal(h.go(hidden).storyDate,null,'草稿/NEXT/CAL/旧信不作开场日期');
 const noClue=h.mk('no-clue',[{mes:'窗外下着暴雨，今天是我们结婚纪念日，两人关系更进一步。',is_user:false}]);
 const plain=h.go(noClue);assert.equal(plain.storyDate,null);assert.equal(plain.events.some(e=>e.source==='auto'),false);
 assert.notEqual(plain.weather.regions?.[0]?.weather,'暴雨');assert.notEqual(plain.weather.regions?.[0]?.temperature,9,'智能模式不因开场天气本地产出天气');

 // 月份/季节/月日沿用稳定估算与已知年/未知年标记，不把内部参考年露出
 const spring=h.mk('spring',[{mes:'2030年春，山门刚开。',is_user:false}]);
 state=h.go(spring);
 assert.equal(state.dateEstimated,true);assert.equal(state.dateYearKnown,true);assert.equal(state.storyYear,'2030');
 assert.equal(state.storyDatePrecision,'season');assert.match(state.storyDateLabel,/^2030年春/);assert.doesNotMatch(state.storyDateLabel,/2000/);
 const sunset=h.mk('unknown-year',[{mes:'暮春，窗外雨后初晴。',is_user:false}]);
 const estimated=h.go(sunset);
 assert.equal(estimated.dateEstimated,true);assert.equal(estimated.dateYearKnown,false);assert.equal(estimated.storyYear,null);
 assert.match(estimated.storyDate,/^2000-/);assert.doesNotMatch(estimated.storyDateLabel,/2000/);assert.doesNotMatch(estimated.preview,/2000/);
 const md=h.mk('month-day',[{mes:'3月14日，钟声响起。',is_user:false}]);
 const monthDay=h.go(md);
 assert.equal(monthDay.dateEstimated,true);assert.equal(monthDay.dateYearKnown,false);assert.equal(monthDay.storyDate.slice(5),'03-14');assert.equal(monthDay.storyDateLabel,'3月14日');
 assert.doesNotMatch(monthDay.preview,/2000/);
 // 切换所选开场候选跟随当前正文
 c.chat[0]={mes:'2030-02-05。夜。',is_user:false,swipe_id:0,swipes:['2030-02-05。夜。','2030-01-04 08:15。旧候选。']};
 h.active=c;h.handlers.swiped(0);
 assert.equal(h.api.getState().storyDate,'2030-02-05','所选候选变化立即跟随，不读未选页');
});

test('老存档：已授权记忆优先/未授权不读/已有智能日期或手动锁不拉，迟到记忆只补空白',async t=>{
 const h=await host(t);
 let reads=0;const memories=new Map();
 globalThis.__memoryProbe=c=>{reads++;return memories.get(c.chatId)||null;};
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:false});
 const chat=h.mk('old-memory',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true},{mes:'旧回复。',is_user:false}]);
 memories.set('old-memory',{index:2,text:'日期：2035-06-07\n时间：18:30\n玩家位置：云汀\n天气：暴雨\n气温：9°C',source:'柏宝书'});
 let state=h.go(chat);
 assert.equal(reads,0);assert.equal(state.storyDate,null);assert.equal(state.memorySource,null,'默认关闭不读记忆');
 h.api.updateSettings({readMemoryPlugins:true});
 state=h.api.getState();
 assert.equal(reads,1);assert.equal(state.storyDate,'2035-06-07');assert.equal(state.storyTime,'18:30');assert.equal(state.memorySource,'柏宝书');
 assert.equal(state.events.some(e=>e.source==='auto'),false,'记忆只用日期时刻不产本地事件');
 assert.doesNotMatch(state.preview,/云汀|暴雨/);assert.notEqual(state.weather.regions?.[0]?.weather,'暴雨','记忆场景原文不进入提示或天气语义');
 // 记忆选择器先未命中后随修订就绪：只补空白日期时刻，之后不反复覆盖
 const late=h.mk('late-memory',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true},{mes:'仍在原处。',is_user:false}]);
 state=h.go(late);assert.equal(state.storyDate,null);
 memories.set('late-memory',{index:0,text:'玩家位置：云汀\n天气：暴雨',source:'通用记忆'});
 h.listeners['st-baibai-book:ready']?.({detail:{chatId:'late-memory',revision:1,type:'scene'}});
 await new Promise(r=>setTimeout(r,0));
 state=h.api.getState();assert.equal(state.storyDate,null);assert.equal(state.memorySource,null,'只有地点天气仍不作日期');
 memories.set('late-memory',{index:0,text:'日期：2036-08-09\n时间：07:10',source:'通用记忆'});
 h.listeners['st-baibai-book:changed']?.({detail:{chatId:'late-memory',revision:2,type:'scene'}});
 await new Promise(r=>setTimeout(r,0));
 state=h.api.getState();assert.equal(state.storyDate,'2036-08-09');assert.equal(state.memorySource,'通用记忆','memoryRevision 变化后未命中缓存可刷新');
 // 智能给出确凿日期后接管，之后记忆变化不覆盖新智能日期也不反复读
 h.setHandler(async()=>JSON.stringify({storyDate:'2036-08-10',dateEvidence:{kind:'exact',value:'2036年8月10日'},storyTime:'09:00',weatherRegions:[],events:[]}));
 late.chat.push({mes:'2036年8月10日。新的一天。',is_user:false,send_date:'new'});
 h.handlers.chat();await h.api.recognizeOnce();
 state=h.api.getState();assert.equal(state.storyDate,'2036-08-10');assert.equal(state.memorySource,null);
 const afterSmart=reads;
 memories.set('late-memory',{index:0,text:'日期：2037-01-01',source:'通用记忆'});
 h.listeners['st-baibai-book:changed']?.({detail:{chatId:'late-memory',revision:3,type:'scene'}});
 await new Promise(r=>setTimeout(r,0));
 assert.equal(h.api.getState().storyDate,'2036-08-10');assert.equal(reads,afterSmart,'已有新智能日期不再因记忆事件读取');
 // 已有手动锁不拉记忆
 const locked=h.mk('locked',[{mes:'普通开场。',is_user:false}]);memories.set('locked',{index:0,text:'日期：2038-01-01',source:'通用记忆'});
 state=h.go(locked);
 locked.chatMetadata.ruchang={...(locked.chatMetadata.ruchang||{}),dateMode:'manual',manualDate:'2038-02-02',manualSince:1};
 const beforeLocked=reads;state=h.api.getState();
 assert.equal(state.storyDate,'2038-02-02');assert.equal(state.dateSource,'manual');assert.equal(reads,beforeLocked);
 // 解除手动后重新可用校验后的记忆校准
 h.api.setDateMode('auto');
 state=h.api.getState();assert.equal(state.storyDate,'2038-01-01');assert.equal(state.memorySource,'通用记忆');
 // 仅地点天气无有效日期不当作记忆日期，退回开场季节参考且不显示 memorySource
 const placeOnly=h.mk('place-only',[{mes:'2030年春，山门刚开。',is_user:false}]);memories.set('place-only',{index:0,text:'玩家位置：云汀\n天气：晴\n气温：20°C',source:'通用记忆'});
 state=h.go(placeOnly);
 assert.equal(state.memorySource,null);assert.equal(state.dateEstimated,true);assert.equal(state.storyDatePrecision,'season');
 // 新开场正文优先于陈旧记忆（且不读旧记忆）
 const readsBeforeFresh=reads;
 const fresh=h.mk('fresh-priority',[{mes:'2030-01-04。清晨。',is_user:false}]);memories.set('fresh-priority',{index:0,text:'日期：2038-09-09',source:'通用记忆'});
 state=h.go(fresh);
 assert.equal(state.storyDate,'2030-01-04');assert.equal(state.memorySource,null);assert.equal(reads,readsBeforeFresh,'开场已有日期时不拉记忆');
});

test('老存档无记忆：近处明确日期优先于第1楼陈年日期，不回灌旧楼，短开场月份季节可补足',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:false});
 const chat=[{mes:'2001-01-01。古老的开场。',is_user:false,send_date:'open'}];
 for(let i=1;i<18;i++)chat.push({mes:i%2?'继续。':'普通回复。',is_user:i%2===1,send_date:`m${i}`});
 chat.push({mes:'2035-08-09 12:30。到了新城。',is_user:false,send_date:'recent'});
 chat.push({mes:'2035-08-10 12:45。清晨。',is_user:false,send_date:'last'});
 const c=h.mk('old-recent',chat);
 let state=h.go(c);
 assert.equal(state.storyDate,'2035-08-10','采用近处明确时间线，不被第1楼陈年日期重置');
 assert.equal(state.storyTime,'12:45');
 assert.equal(state.messageDates[0],null,'不把近处新日倒灌到之前的楼');
 assert.equal(state.messageDates.at(-1),'2035-08-10');
 assert.equal(state.events.some(e=>e.source==='auto'),false);
 // 旧档仅有开场月份/季节参考时合理补足
 const oldSeason=[{mes:'2030年春，山门刚开。',is_user:false},...Array.from({length:16},(_,i)=>({mes:'普通继续。',is_user:i%2===0})),{mes:'仍在门内。',is_user:false}];
 state=h.go(h.mk('old-season',oldSeason));
 assert.equal(state.dateEstimated,true);assert.equal(state.storyDatePrecision,'season');assert.match(state.storyDateLabel,/^2030年春/);
 // beta.3 已有快照但缺日期不阻止首屏
 const beta=h.mk('beta-snapshot',[{mes:'2030-01-04。清晨。',is_user:false},{mes:'继续。',is_user:true},{mes:'当日无事。',is_user:false}]);
 beta.chatMetadata.ruchang={smart:[{index:2,prefix:messagesHash(beta.chat.slice(0,2)),events:[]}]};
 state=h.go(beta);
 assert.equal(state.storyDate,'2030-01-04');
 assert.equal(state.dateEstimated,false);
});

test('智能接管与失败不兜底：相对/月日换算一次，未确认新楼和失败重开不抢首屏锚点，手动优先并解除',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const c=h.mk('takeover',[{mes:'<mise-en-scene>\nNOW｜2030-01-04 08:15\n</mise-en-scene>\n清晨。',is_user:false},{mes:'继续。',is_user:true,send_date:'u'}]);
 let state=h.go(c);
 assert.equal(state.storyDate,'2030-01-04');assert.equal(state.storyTime,'08:15');
 // 手动最高优先；解除后回到首屏校准
 h.api.setStoryDate('2031-06-01');
 state=h.api.getState();assert.equal(state.storyDate,'2031-06-01');assert.equal(state.dateSource,'manual');
 h.api.setDateMode('auto');
 state=h.api.getState();assert.equal(state.storyDate,'2030-01-04');assert.equal(state.dateSource,'auto');
 // 模拟正式 AI 开场识别锚点（非本地 firstDate 投影）供后续相对推进与月日年份使用。
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',storyTime:'08:15',events:[]}]};
 // 正常生成：相对次日以正式智能日期上下文换算一次；新回复本地日期关键词不兜底
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'次日'},storyTime:'07:00',weatherRegions:[],events:[]}));
 await h.finish('07:00，天亮了。次日。');
 assert.equal(h.api.getState().storyDate,'2030-01-05');assert.equal(h.api.getState().storyTime,'07:00');
 assert.equal(h.api.getState().events.some(e=>e.source==='auto'),false);
 // 月日沿用智能日期年份，不重复推进
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'month_day',value:'四月五日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.finish('到了四月五日，城外踏青。');
 assert.equal(h.api.getState().storyDate,'2030-04-05');
 // 报错/空回包的新楼即使正文有日期，也不能拿本地关键词当兜底或抢锚点
 const beforeFail=h.api.getState().storyDate;
 h.setHandler(async()=>{throw new Error('合成失败');});
 await h.finish('2035-01-01。这是失败的新日。');
 assert.equal(h.api.getState().storyDate,beforeFail);
 assert.equal(h.api.getState().events.some(e=>e.source==='auto'),false);
 // 刷新/重开（保留失败日志与聊天）仍不抢首屏锚点
 const failedChat=structuredClone(c.chat),failedMeta=structuredClone(c.chatMetadata);
 const reopened=h.mk('takeover',failedChat,failedMeta);h.go(reopened);
 assert.equal(h.api.getState().storyDate,beforeFail,'重开后失败新楼不抢锚点');
 // 再打开一条没有智能日期的新聊天：未确认新楼不抢开场锚点
 const fresh=h.mk('fresh-fail',[{mes:'2030-03-01 10:00。开场。',is_user:false},{mes:'继续。',is_user:true}]);
 h.go(fresh);assert.equal(h.api.getState().storyDate,'2030-03-01');
 h.setHandler(async()=>JSON.stringify({storyDate:'2031-09-09',dateEvidence:{kind:'exact',value:'2031年9月9日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.finish('2031年9月9日。确凿新日。');
 assert.equal(h.api.getState().smartStatus?.kind,'ok',JSON.stringify(h.api.getState().smartStatus));
 assert.equal(fresh.chatMetadata.ruchang.smart?.length,1);
 assert.equal(fresh.chatMetadata.ruchang.smart[0].storyDate,'2031-09-09');
 assert.equal(h.api.getState().storyDate,'2031-09-09','智能给出确凿日期后自然接管');
 // 编辑/切换尾楼为未识别的新日期正文：旧智能结果失效后回到首屏锚点，不把新关键词当兜底
 fresh.chat[2].mes='2039-12-31。编辑成未识别的新楼。';
 h.handlers.edited(2);await h.flush();
 assert.equal(h.api.getState().storyDate,'2030-03-01');assert.notEqual(h.api.getState().storyDate,'2039-12-31');
 // 切回纯本地模式可区分：本地识别会解析本地事件与关键词，智能模式不混入
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 const local=h.api.getState();
 assert.equal(local.dateMode,'auto');
 assert.equal(c.chat[0].mes.includes('NOW'),true,'运行时不改写聊天正文');
});

test('切回纯本地与智能模式边界：智能不产出本地事件，本地照常',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const text='2030-01-04。今天两人第一次约会，正式交往，窗外暴雨（9℃）。';
 const smart=h.mk('mode-boundary',[{mes:text,is_user:false}]);
 let state=h.go(smart);
 assert.equal(state.storyDate,'2030-01-04');assert.equal(state.events.some(e=>e.source==='auto'),false,'智能模式不本地识别事件');
 assert.notEqual(state.weather.regions?.[0]?.weather,'暴雨');assert.notEqual(state.weather.regions?.[0]?.temperature,9,'智能模式不本地识别天气');
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 state=h.api.getState();
 assert.equal(state.storyDate,'2030-01-04');
 assert.equal(state.events.some(e=>e.type==='first_date'),true,'纯本地照常识别');
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 state=h.api.getState();
 assert.equal(state.storyDate,'2030-01-04');assert.equal(state.events.some(e=>e.source==='auto'),false);
});

test('日期性能与负缓存：排除只在近12楼，重复读取不重扫，编辑/删除源日可正确失效',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:false});
 const messages=[{mes:'普通开场。',is_user:false,send_date:'open'}];
 for(let i=1;i<999;i++)messages.push({mes:i%2?'继续。':'普通回应。',is_user:i%2===1,send_date:`m${i}`});
 messages.push({mes:'普通回应。',is_user:false,send_date:'last'});
 const c=h.mk('perf-negative',messages);
 let state=h.go(c);
 assert.equal(state.storyDate,null);
 assert.equal(h.timelineCalls.recent,1);assert.equal(h.timelineCalls.opening,1);
 for(let i=0;i<8;i++){state=h.api.getState();assert.equal(state.storyDate,null);}
 assert.equal(h.timelineCalls.recent,1,'负缓存避免每次 state 重扫近期窗口');
 assert.equal(h.timelineCalls.opening,1);
 c.chat[c.chat.length-1].mes='2035-08-09 12:30。到了新城。';
 state=h.api.getState();
 assert.equal(state.storyDate,'2035-08-09');assert.equal(state.storyTime,'12:30');
 assert.equal(h.timelineCalls.recent,2,'近期尾部变化使负缓存失效');
 assert.equal(h.timelineCalls.opening,1,'非开场改动不重算开场');
 assert.equal(state.messageDates[0],null);assert.equal(state.messageDates.at(-1),'2035-08-09');
 for(let i=0;i<5;i++)state=h.api.getState();
 assert.equal(state.storyDate,'2035-08-09');assert.equal(h.timelineCalls.recent,2,'正缓存稳定');
 c.chat[c.chat.length-1].mes='普通回应。';
 state=h.api.getState();
 assert.equal(state.storyDate,null);assert.equal(h.timelineCalls.recent,3,'删除源日后失效并回退');
 for(let i=0;i<5;i++)state=h.api.getState();
 assert.equal(state.storyDate,null);assert.equal(h.timelineCalls.recent,3,'新的负缓存稳定');
});

test('回放边界：旧快照缺字段可作旧档首屏；当前模式明确返回无日期不当本地新猜，本次与真实重开都不覆盖',async t=>{
 const account={};
 const h=await host(t,account);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:false});
 const old=h.mk('old-missing-field',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true},{mes:'2031-02-03。旧记录回复。',is_user:false}]);
 old.chatMetadata.ruchang={smart:[{index:3,prefix:messagesHash(old.chat),events:[]}]};
 assert.equal(h.go(old).storyDate,'2031-02-03','旧快照缺少 storyDate 字段不阻止旧档明确日期首屏');
 // 当前流程：开场无日期，后续回复正文有明确日期但模型明确返回 storyDate:null
 const cur=h.mk('current-nodate',[{mes:'普通开场。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'}]);
 h.go(cur);assert.equal(h.api.getState().storyDate,null);
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'none',value:null},storyTime:null,weatherRegions:[],events:[]}));
 await h.finish('2035-01-01。正文写了新日期，但模型明确返回没有日期。');
 assert.equal(h.api.getState().storyDate,null,'智能明确没认定日期，不当成本地新日期');
 assert.equal(cur.chatMetadata.ruchang.smart.at(-1).storyDate,null);
 const recentAfter=h.timelineCalls.recent;
 for(let i=0;i<4;i++)assert.equal(h.api.getState().storyDate,null,'重复读取仍不凭本地日期覆盖');
 assert.equal(h.timelineCalls.recent,recentAfter,'当轮完成后重复读取不重扫负缓存');
 // 真实重开：新模块实例、同一账户与克隆后的聊天/智能记录
 const h2=await host(t,account);
 const reopened=h2.mk('current-nodate',structuredClone(cur.chat),structuredClone(cur.chatMetadata));
 assert.equal(h2.go(reopened).storyDate,null,'真实重开后已确认无日期的当轮仍不被本地新猜覆盖');
 assert.equal(reopened.chatMetadata.ruchang.smart.at(-1).storyDate,null);
 // 更换到未识别候选：本次与重开都不得把另一候选的日期当旧档首屏
 cur.chat[2]={mes:'2036-06-06。另一个候选。',is_user:false,send_date:'r',swipe_id:1,swipes:['2035-01-01。正文写了新日期，但模型明确返回没有日期。','2036-06-06。另一个候选。']};
 h.handlers.swiped(2);await h.flush();
 assert.equal(h.api.getState().storyDate,null,'切换未识别候选不凭本地新日期兜底');
 const reopenedB=h2.mk('current-nodate',structuredClone(cur.chat),structuredClone(cur.chatMetadata));
 h2.go(reopenedB);
 assert.equal(h2.api.getState().storyDate,null,'重开时候选归属不符的旧记录仍标记该楼不借本地日期');
});

test('正式智能开场锚点：同轮手动再识别“次日”不掉回原日也不重复推进；本地记忆首屏锚不作相对基准',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const c=h.mk('relative-rerecognize',[{mes:'<mise-en-scene>\nNOW｜2030-01-04 08:15\n</mise-en-scene>\n清晨。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'次日。',is_user:false,send_date:'r'}]);
 // 模拟 AI 开场识别结果作为正式 smart 锚点（非本地 firstDate 投影）。
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(c);
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'次日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-05');
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-05','同轮手动再识别仍是次日，不退原日也不重复推进');
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-05','多次同轮再识别结果稳定');
 assert.equal(h.api.getState().storyTime,null,'跨到新日后不保留前一日时刻');
 // 本地记忆首屏锚仍是 firstDate，独占相对推进不得以本地首屏锚点做加法。
 const memory=h.mk('relative-memory',[{mes:'普通开场。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'次日。',is_user:false,send_date:'r'}]);
 globalThis.__memoryProbe=ctx=>ctx.chatId==='relative-memory'?{index:0,text:'日期：2035-06-07\n时间：18:30',source:'通用记忆'}:null;
 h.api.updateSettings({readMemoryPlugins:true});
 h.go(memory);
 await h.api.recognizeOnce();assert.equal(h.api.getState().storyDate,'2035-06-07','本地记忆首屏锚不作相对推进基准');
 await h.api.recognizeOnce();assert.equal(h.api.getState().storyDate,'2035-06-07');
});

test('人设/聊天/候选隔离：首屏缓存不跨人设或聊天串用',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const a=h.mk('isolation-a',[{mes:'2030-01-04。清晨。',is_user:false}]);
 assert.equal(h.go(a).storyDate,'2030-01-04');assert.equal(h.timelineCalls.opening,1);
 h.persona.setAvatar('persona-b');h.handlers.persona();
 assert.equal(h.api.getState().storyDate,'2030-01-04');assert.equal(h.timelineCalls.opening,2,'换人设后独立重算');
 h.persona.setAvatar('fixture');h.handlers.persona();
 assert.equal(h.api.getState().storyDate,'2030-01-04');
 const b=h.mk('isolation-b',[{mes:'没有任何日期。',is_user:false}]);
 assert.equal(h.go(b).storyDate,null,'换聊天不沿用旧聊天首屏日期');
 const old=h.mk('isolation-old',[{mes:'2001-01-01。古老开场。',is_user:false},...Array.from({length:14},(_,i)=>({mes:'普通继续。',is_user:i%2===0})),{mes:'2035-08-09。近期日期。',is_user:false}]);
 assert.equal(h.go(old).storyDate,'2035-08-09');
 const fresh=h.mk('isolation-fresh',[{mes:'普通开场。',is_user:false}]);
 assert.equal(h.go(fresh).storyDate,null);
 a.chat[0]={mes:'2030-02-05。夜。',is_user:false,swipe_id:1,swipes:['2030-01-04。清晨。','2030-02-05。夜。']};
 h.active=a;h.handlers.swiped(0);
 assert.equal(h.api.getState().storyDate,'2030-02-05');
 assert.equal(h.go(fresh).storyDate,null,'更换候选后切回无日期聊天仍隔离');
});

test('旧 beta.2 固定 NOW 本地快照（storyDate:null）可作首屏，当前模型空日期与无关旧摘要不可',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:false});
 const owner=fingerprint(JSON.stringify(['fixture',null,'synthetic.png']));
 const chat=[{mes:'2019-01-01 08:00。旧日开场。',is_user:false,send_date:'open'}];
 for(let i=1;i<14;i++)chat.push({mes:'普通继续。',is_user:i%2===1,send_date:`m${i}`});
 chat.push({mes:'<mise-en-scene>\nNOW｜2035-08-09 21:15，云汀，晴（20℃）。\n</mise-en-scene>\n新日期。',is_user:false,send_date:'last',
  swipe_id:1,swipes:['2030-01-01 06:00。旧候选。','<mise-en-scene>\nNOW｜2035-08-09 21:15，云汀，晴（20℃）。\n</mise-en-scene>\n新日期。']});
 const prefix=messagesHash(chat);
 // 实际旧快照：明确 storyDate:null，localOnly 标记
 const c1=h.mk('beta2-localonly',structuredClone(chat));
 c1.chatMetadata.ruchang={smart:[{index:c1.chat.length,prefix,storyDate:null,localOnly:true,events:[]}]};
 let state=h.go(c1);
 assert.equal(state.storyDate,'2035-08-09','旧 beta.2 本地读取 NOW 的日期可用');assert.equal(state.storyTime,'21:15');
 assert.equal(state.messageDates.at(-1),'2035-08-09');assert.equal(state.messageDates[0],null,'不把末条新日倒灌到第1楼');
 assert.equal(h.calls,0,'旧档首屏不新增请求');
 // 真实旧版 date local 摘要：同楼同页且 pluginVersion 为旧版
 const c2=h.mk('beta2-old-summary',structuredClone(chat));
 c2.chatMetadata.ruchang={smart:[{index:c2.chat.length,prefix,storyDate:null,events:[]}],
  smartRecent:[{kind:'ok',owner,floor:c2.chat.length-1,pluginVersion:'0.1.45-beta.2',prefix,
   rows:[{key:'date',status:'local',value:'08-09'}]}]};
 state=h.go(c2);
 assert.equal(state.storyDate,'2035-08-09');assert.equal(state.storyTime,'21:15');
 // 新版模型明确无日期：即使正文有 NOW、旧版式摘要也不当本地新猜
 const c3=h.mk('beta4-current-nodate',structuredClone(chat));
 c3.chatMetadata.ruchang={smart:[{index:c3.chat.length,prefix,storyDate:null,events:[]}],
  smartRecent:[{kind:'ok',owner,floor:c3.chat.length-1,pluginVersion:'0.1.45-beta.4',prefix,
   rows:[{key:'date',status:'absent',value:''}]}]};
 assert.equal(h.go(c3).storyDate,null,'新版模型确认无日期不从正文本地补猜');
 // 只有楼号对但旧摘要不属于同页/同前缀：不得凭无关旧摘要救回当前无日期快照
 const c4=h.mk('beta4-unrelated-summary',structuredClone(chat));
 c4.chatMetadata.ruchang={smart:[{index:c4.chat.length,prefix,storyDate:null,events:[]}],
  smartRecent:[{kind:'ok',owner,floor:c4.chat.length-1,pluginVersion:'0.1.45-beta.2',prefix:'other-page-prefix',
   rows:[{key:'date',status:'local',value:'08-09'}]}]};
 assert.equal(h.go(c4).storyDate,null,'无关旧摘要不证明该楼被旧版本地读取');
 // 重开克隆后的旧版快照仍可用，不用运行时未确认集合兜底
 const reopened=h.mk('beta2-localonly',structuredClone(c1.chat),structuredClone(c1.chatMetadata));
 assert.equal(h.go(reopened).storyDate,'2035-08-09');
});

test('同文不同 swipe/生成版本按独立页隔离记忆首屏，不串页也不串缓存',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:true});
 let reads=0;
 globalThis.__memoryProbe=ctx=>{
  reads++;const m=ctx.chat[ctx.chat.length-1],tag=Number(m?.swipe_id??m?.swipeId??0),gen=m?.send_date==='v2'?2:0;
  return {index:ctx.chat.length-1,text:`日期：2035-06-0${1+tag+gen}\n时间：09:15`,source:'通用记忆'};
 };
 const c=h.mk('memory-page-identity',[{mes:'普通开场。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},
  {mes:'相同正文。',is_user:false,send_date:'v1',swipe_id:0,swipes:['相同正文。','相同正文。']}]);
 assert.equal(h.go(c).storyDate,'2035-06-01');
 const readsAfterFirst=reads;
 c.chat[2]={mes:'相同正文。',is_user:false,send_date:'v1',swipe_id:1,swipes:['相同正文。','相同正文。']};
 h.active=c;h.handlers.swiped(2);await h.flush();
 assert.equal(h.api.getState().storyDate,'2035-06-02','同文不同 swipe 页读取各自记忆');
 assert.ok(reads>readsAfterFirst);
 c.chat[2]={...c.chat[2],send_date:'v2'};
 h.active=c;h.handlers.edited(2);await h.flush();
 assert.equal(h.api.getState().storyDate,'2035-06-04','同文不同生成版本读取各自记忆');
 assert.equal(h.api.getState().memorySource,'通用记忆');
});

test('最近12楼无明确日期的长期老存档不拿第1楼古老日期或时刻硬填；季节参考不露隐含年',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,readMemoryPlugins:false});
 const ancient=[{mes:'2001-05-06 07:30。古老开场。',is_user:false,send_date:'open'}];
 for(let i=1;i<18;i++)ancient.push({mes:'普通继续。',is_user:i%2===1,send_date:`m${i}`});
 const c=h.mk('long-ancient',ancient);
 let state=h.go(c);
 assert.equal(state.storyDate,null);assert.equal(state.storyTime,null,'第1楼古老明确日期与时刻不硬填长期老档');
 const season=[{mes:'暮春 07:30。古老开场。',is_user:false,send_date:'open'}];
 for(let i=1;i<18;i++)season.push({mes:'普通继续。',is_user:i%2===1,send_date:`m${i}`});
 state=h.go(h.mk('long-season',season));
 assert.equal(state.dateEstimated,true);assert.equal(state.storyDatePrecision,'season');assert.equal(state.storyTime,null,'长期老档参考日期不带第1楼古老时刻');
 assert.equal(state.dateYearKnown,false);assert.equal(state.storyYear,null);assert.doesNotMatch(state.storyDateLabel,/2000/);assert.doesNotMatch(state.preview,/2000/);
});
