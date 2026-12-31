import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {normalizeWeatherFact} from '../weather.js';
import {messagesHash} from '../timeline.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t){
 const keys=['SillyTavern','document','location','localStorage','fetch','__exclusiveApi','__memoryProbe'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},listeners={},shared={};let active,calls=0,prompts=[],handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages[0].content,responseLength:body.max_tokens};if(typeof opts.prompt==='string'&&opts.prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});calls++;prompts.push(opts.prompt);return handler(opts);}},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},generateRaw:async opts=>{
   if(typeof opts?.prompt==='string'&&opts.prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});
   calls++;prompts.push(opts.prompt);return handler(opts);}});
 active=mk('boot',[]);active.chatId=undefined;
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.window={addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener(){}};
 globalThis.fetch=()=>{throw Error('离线合成测试禁止联网');};
 let source=await readFile(root+'index.js','utf8');
 source=source.replace("'/scripts/personas.js'",`'${url('export let user_avatar="fixture"')}'`)
  .replace("'/scripts/user.js'",`'${url('export function getCurrentUserHandle(){return "fixture"}')}'`)
  .replace("'/scripts/extensions.js'",`'${url('export const extensionTypes={}')}'`)
  .replace("'/scripts/openai.js'",`'${url('export const proxies=[];export function createGenerationParameters(settings,model,type,messages){return {chat_completion_source:"openai",model:model||"mock-model",messages,stream:true,max_tokens:16};}')}'`)
  .replace("'/script.js'",`'${url('export function isGenerating(){return false}')}'`)
  .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__exclusiveApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
  .replace("'./memory-source.js?v=0.1.52-beta.1'",`'${url('export function readMemoryScene(c){return globalThis.__memoryProbe?globalThis.__memoryProbe(c):null}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// exclusive host ${++sequence}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__exclusiveApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat();return api.getState();};
 const finish=async text=>{handlers.generating('normal',{},false);active.chat.push({mes:text,is_user:false,send_date:'current'});const i=active.chat.length-1;handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();};
 return {api,mk,go,handlers,listeners,flush,finish,setHandler:f=>handler=f,get calls(){return calls;},get prompts(){return prompts;},clearPrompts(){prompts=[];}};
}
const meta=c=>c.chatMetadata.ruchang;
const fullScene='<mise-en-scene>\nNOW｜2033年2月13日 09:45，香港，室外倒春寒冻雨夹雪（0℃），戏院大堂暖气充足（20℃）。\n</mise-en-scene>';
const fullReply={storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:'09:45',
 weatherRegions:[{region:'香港',weather:'雨夹雪',weatherEvidence:'雨夹雪',temperature:0,indoorTemperature:20}],
 events:[{title:'第一次一起看烟花',date:'2033-02-13',type:'other',evidence:'第一次一起看烟花'}],intimacy:{happened:false,protection:'unknown',dream:false,conceptionOpportunity:false}};

test('普通出行/性关系不被模型误报成纪念事件；有直接原文依据的首次约会与关系确立保留；空 events 不本地推断',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const run=async(id,userText,replyText,events)=>{
  const c=h.mk('event-'+id,[{mes:userText,is_user:true,send_date:'u'},{mes:replyText,is_user:false,send_date:'r'}]);
  h.go(c);
  h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events}));
  await h.api.recognizeOnce();
  assert.equal(JSON.stringify(meta(c).smart).includes('"evidence"'),false,'核验证据不入存档');
  return h.api.getState();
 };
 let state=await run('fake-meet','我同朋友小雪走进展馆。','小雪把42℃的热可可放在桌上。展馆的空调设为了24℃。NOW｜2033年2月13日 09:45，香港，户外细雨（7℃），云鲸穹舱里暖烘烘的（21℃）。',[
  {title:'初见',date:'2033-02-13',type:'first_meet',evidence:'小雪把42℃的热可可放在桌上'},
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'我同朋友小雪走进展馆'},
 ]);
 assert.equal(state.events.some(e=>['first_meet','first_date'].includes(e.type)),false);
 state=await run('fake-relationship','继续。','2033年2月13日。你和阿舟都是成年人。今天你与阿舟发生了性关系，全程使用避孕套。',[
  {title:'确立关系',date:'2033-02-13',type:'relationship',evidence:'今天你与阿舟发生了性关系'},
 ]);
 assert.equal(state.events.some(e=>e.type==='relationship'),false);
 state=await run('fake-anniversary','继续。','展馆里人来人往，大家走进大门。',[
  {title:'展馆纪念日',date:'2033-02-13',type:'anniversary',evidence:'大家走进大门'},
 ]);
 assert.equal(state.events.length,0);
 state=await run('unrelated-travel','我同朋友小雪走进展馆。','小雪把42℃的热可可放在桌上。展馆的空调设为了24℃。',[
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'展馆的空调设为了24℃'},
  {title:'三周年纪念日',date:'2033-02-13',type:'anniversary',evidence:'小雪把42℃的热可可放在桌上'},
 ]);
 assert.equal(state.events.length,0,'无关出行原文不能作为纪念日依据');
 state=await run('question-date','继续。','2033年2月13日。这算是我们的第一次约会吗？',[
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'这算是我们的第一次约会吗？'},
 ]);
 assert.equal(state.events.length,0,'疑问片段不能当肯定事件');
 state=await run('denied-date','继续。','2033年2月13日。这不是他们的第一次约会，只是普通出行。',[
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'第一次约会'},
 ]);
 assert.equal(state.events.length,0,'明确否定片段不能当肯定事件');
 state=await run('positive-date','继续。','2033年2月13日。今天是我们的第一次约会。',[
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'第一次约会'},
 ]);
 assert.equal(state.events.some(e=>e.type==='first_date'),true);
 state=await run('positive-relationship','继续。','2033年2月13日。两人正式交往。',[
  {title:'正式交往',date:'2033-02-13',type:'relationship',evidence:'正式交往'},
 ]);
 assert.equal(state.events.some(e=>e.type==='relationship'),true);
 state=await run('positive-meet','继续。','2033年2月13日。这是他们第一次见面。',[
  {title:'初次见面',date:'2033-02-13',type:'first_meet',evidence:'第一次见面'},
 ]);
 assert.equal(state.events.some(e=>e.type==='first_meet'),true);
 state=await run('positive-girlfriend','继续。','2033年2月13日。从今天起，你就是我女朋友了。',[
  {title:'确定关系',date:'2033-02-13',type:'relationship',evidence:'“从今天起，你就是我女朋友了。”'},
 ]);
 assert.equal(state.events.some(e=>e.type==='relationship'),true,'带多余引号句号的已明示关系仍采纳');
 state=await run('positive-anniversary','继续。','2033年2月13日。今天是结婚三周年纪念日。',[
  {title:'结婚纪念日',date:'2033-02-13',type:'anniversary',evidence:'“今天是结婚三周年纪念日。”'},
 ]);
 assert.equal(state.events.some(e=>e.type==='anniversary'),true,'明确纪念日采纳');
 state=await run('positive-other','继续。','2033年2月13日。今天两人领证结婚了。',[
  {title:'领证结婚',date:'2033-02-13',type:'other',evidence:'今天两人领证结婚了。'},
 ]);
 assert.equal(state.events.some(e=>e.type==='other'&&e.title==='领证结婚'),true,'有直接证据的重要其他事件采纳');
 const longSource='那是一段被详细记录下来的漫长时光，'+'他们一起走过许多街道与季节，把每一件小事都认真收好。'.repeat(8)+'今天两人领证结婚了。';
 state=await run('positive-long-evidence','继续。',`2033年2月13日。${longSource}`,[
  {title:'领证结婚',date:'2033-02-13',type:'other',evidence:longSource},
 ]);
 assert.ok(longSource.length>160);
 assert.equal(state.events.some(e=>e.title==='领证结婚'),true,'超过160字的完整实际原文仍核验通过且不截断');
 state=await run('no-local-events','继续。','2033年2月13日。两人正式交往，这是他们第一次约会。',[]);
 assert.equal(state.events.length,0,'模型返回空 events 时本地不补事件');
});

test('智能日期锚只用与 state 同筛选的当前页有效快照；无效旧记录不参与，月日年份依赖失效不防串',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const c=h.mk('anchor-valid',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'2030-01-04。第一日。',is_user:false,send_date:'r'}]);
 h.go(c);
 h.setHandler(async()=>JSON.stringify({storyDate:'2030-01-04',dateEvidence:{kind:'exact',value:'2030-01-04'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 meta(c).smart.push({index:2,prefix:'bogus',binding:'other-page',roundKey:'bad',storyDate:'2031-01-01',events:[]});
 c.chat.push({mes:'继续。',is_user:true,send_date:'u2'},{mes:'次日。',is_user:false,send_date:'r2'});h.handlers.chat();
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'次日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-05','无效旧记录不能充当锚点');

 const md=h.mk('anchor-month',[{mes:'2033年2月13日。',is_user:false,send_date:'open'}]);
 h.go(md);
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 md.chat.push({mes:'继续。',is_user:true,send_date:'u2'},{mes:'到了四月五日。',is_user:false,send_date:'r2'});h.handlers.chat();
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'month_day',value:'四月五日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2033-04-05');
 assert.ok(JSON.stringify(meta(md).smart).includes('"dateAnchor":"year:2033"'),'仅月日沿用旧年时标记年份依赖');
 const first=meta(md).smart.find(x=>x.index===1);first.storyDate='2034-02-13';
 h.handlers.chat();
 assert.equal(h.api.getState().storyDate,'2034-02-13','旧年变化后旧月日结果失效');
 assert.equal(h.api.getState().smartStatus?.rows?.find(r=>r.key==='date')?.status,'ignored');
});

test('智能模式首次日期校准仅在已授权且缺日期时使用记忆，不反复覆盖，未授权不读，切回本地恢复',async t=>{
 const h=await host(t);
 let reads=0;
 globalThis.__memoryProbe=()=>{reads++;return {index:0,text:'日期：2028-05-06\n时间：09:20\n玩家位置：云汀',source:'通用记忆'};};
 const c=h.mk('memory-switch',[{mes:'普通场景。',is_user:false,send_date:'open'}]);
 h.api.updateSettings({enabled:true,smartEnabled:false,smartAutoEnabled:false,readMemoryPlugins:true});
 h.go(c);
 assert.equal(reads,1);assert.equal(h.api.getState().memorySource,'通用记忆');assert.equal(h.api.getState().storyDate,'2028-05-06');
 // 未授权（默认关闭）时智能模式完全不读
 const plain=h.mk('memory-off',[{mes:'普通场景。',is_user:false,send_date:'open'}]);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,readMemoryPlugins:false});
 h.go(plain);
 assert.equal(reads,1);assert.equal(h.api.getState().memorySource,null);assert.equal(h.api.getState().storyDate,null);
 const beforeSmart=reads;
 h.api.updateSettings({readMemoryPlugins:true});
 const smartState=h.api.getState();
 assert.equal(reads,beforeSmart+1,'已授权且首屏空白时读取当前聊天记忆作为首次日期');
 assert.equal(smartState.memorySource,'通用记忆');assert.equal(smartState.storyDate,'2028-05-06');
 const afterFill=reads;
 h.listeners['st-baibai-book:changed']?.({detail:{chatId:'memory-off',revision:2,type:'scene'}});
 await new Promise(r=>setTimeout(r,0));
 assert.equal(reads,afterFill,'已校准后不因记忆事件反复读取或覆盖');
 // 已存在有效智能日期时不再为日期拉记忆，也不改变智能日期或来源
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 const withDate=h.mk('memory-smart-date',[{mes:'普通场景。',is_user:false,send_date:'open'}]);
 withDate.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(withDate.chat),storyDate:'2031-03-04',events:[]}]};
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true,readMemoryPlugins:true});
 const beforeSmartDate=reads;h.go(withDate);
 const dated=h.api.getState();
 assert.equal(reads,beforeSmartDate,'已有有效智能日期不再读取记忆');
 assert.equal(dated.memorySource,null);assert.equal(dated.storyDate,'2031-03-04');
 h.api.updateSettings({smartAutoEnabled:false});
 const localState=h.api.getState();
 assert.equal(localState.memorySource,'通用记忆');assert.equal(localState.storyDate,'2028-05-06');
});

test('天气窄归一只接受标准枚举与窄气象修饰前缀，不把否定人名物品当天气',()=>{
 assert.equal(normalizeWeatherFact('冻雨夹雪'),'雨夹雪');
 assert.equal(normalizeWeatherFact('倒春寒冻雨夹雪'),'雨夹雪');
 assert.equal(normalizeWeatherFact('小雨'),'小雨');
 assert.equal(normalizeWeatherFact('雨后'),'雨后');
 for(const bad of ['没有小雨','小雪的名字','小雨伞','不是暴雨','讨论下雪','小雪走过来'])assert.equal(normalizeWeatherFact(bad),null,bad);
});

test('关闭记录亲密时智能请求不含亲密字段，不靠关键词判孕，旧数据不受影响',async t=>{
 const h=await host(t);
 const c=h.mk('intimacy-off',[{mes:'继续。',is_user:true,send_date:'u'},{mes:'2033年2月13日。我们发生了性关系，全程戴套。',is_user:false,send_date:'r'}]);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 h.go(c);
 h.api.updateCycle({enabled:true,anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 const shape=JSON.parse(h.prompts.at(-1).split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
 assert.equal('intimacy' in shape,false);assert.equal('playerIntimacy' in shape,false);
 assert.equal((meta(c).intimacyRecords||[]).length,0);
 assert.equal((meta(c).pregnancyAttempts||[]).length,0);
 assert.equal(h.api.getState().cycleProfiles.user.pregnancyNotice,null);
});

test('证据核验只按证据所在子句判断，真实影院约会和子句外无雨/准备不误伤，影片/过去/否定/疑问仍拦截',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 let seq=0;
 const run=async(reply,events)=>{
  const c=h.mk('clause-'+ ++seq,[{mes:'继续。',is_user:true,send_date:'u'},{mes:reply,is_user:false,send_date:'r'}]);
  h.go(c);
  h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events}));
  await h.api.recognizeOnce();return h.api.getState();
 };
 const firstDate=[{title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'第一次正式约会'}];
 let state=await run('2033年2月13日。地点：杭州。今天你和阿舟第一次正式约会，两个人在电影院门口碰了面。',firstDate);
 assert.ok(state.events.some(e=>e.type==='first_date'),'电影院现实约会不应被当电影情节');
 state=await run('2033年2月13日。准备出门时，他们第一次约会。',[
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'第一次约会'},
 ]);assert.ok(state.events.some(e=>e.type==='first_date'),'准备在其他子句不否决事实');
 state=await run('2033年2月13日。今天没有下雨，他们第一次约会。',[
  {title:'第一次约会',date:'2033-02-13',type:'first_date',evidence:'第一次约会'},
 ]);assert.ok(state.events.some(e=>e.type==='first_date'),'没有修饰其他事不否决事实');
 for(const [id,reply,evidence] of [
  ['film','2033年2月13日。电影里的男女第一次约会。','第一次约会'],
  ['film2','2033年2月13日。影片里的男女第一次约会。','第一次约会'],
  ['discuss','2033年2月13日。他们在讨论电影里的第一次约会。','第一次约会'],
  ['past','2033年2月13日。回忆起第一次约会。','第一次约会'],
  ['neg','2033年2月13日。今天他们没有第一次约会。','第一次约会'],
  ['plan','2033年2月13日。他们准备第一次约会。','第一次约会'],
 ]){
  state=await run(reply,[{title:'第一次约会',date:'2033-02-13',type:'first_date',evidence}]);
  assert.equal(state.events.length,0,id);
 }
});

test('新智能模式接受确凿明示的新日与更早日期，时刻、事件、亲密与孕期归属当轮，重载不重发',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:true,weatherEnabled:false});
 const c=h.mk('date-advance',[{mes:'2030-01-04。08:15。清晨。',is_user:false,send_date:'open'}]);
 h.go(c);
 h.api.updateCycle({enabled:true,anchorDate:'2029-12-20',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 h.setHandler(async()=>JSON.stringify({storyDate:'2030-01-04',dateEvidence:{kind:'exact',value:'2030-01-04'},storyTime:'08:15',weatherRegions:[],events:[],intimacy:{happened:false,protection:'unknown',dream:false,conceptionOpportunity:false}}));
 await h.api.recognizeOnce();
 let s=h.api.getState();assert.equal(s.storyDate,'2030-01-04');assert.equal(s.storyTime,'08:15');
 const afterFirst=h.calls;
 c.chat.push({mes:'继续。',is_user:true,send_date:'u2'},{mes:'2030-01-05。21:30。今天两人领证结婚了。我们发生了关系。',is_user:false,send_date:'r2'});h.handlers.chat();
 h.setHandler(async()=>JSON.stringify({storyDate:'2030-01-05',dateEvidence:{kind:'exact',value:'2030-01-05'},storyTime:'21:30',weatherRegions:[],events:[{title:'领证结婚',date:'2030-01-05',type:'other',evidence:'今天两人领证结婚了'}],intimacy:{happened:true,protection:'yes',dream:false,conceptionOpportunity:true}}));
 await h.api.recognizeOnce();
 s=h.api.getState();assert.equal(h.calls,afterFirst+1);
 assert.equal(s.storyDate,'2030-01-05','上一轮旧锚不能拒绝本轮确凿明示新日');
 assert.equal(s.storyTime,'21:30');
 assert.equal(s.events.find(e=>e.title==='领证结婚')?.date,'2030-01-05');
 assert.equal(meta(c).intimacyRecords?.length,1);assert.equal(meta(c).intimacyRecords[0].date,'2030-01-05');
 assert.equal(meta(c).pregnancyAttempts?.length,1);assert.equal(meta(c).pregnancyAttempts[0].date,'2030-01-05');
 const callsBeforeReload=h.calls;
 const reloaded=h.mk('date-advance',structuredClone(c.chat));reloaded.chatMetadata=structuredClone(c.chatMetadata);h.go(reloaded);
 s=h.api.getState();assert.equal(h.calls,callsBeforeReload,'重载不重发');
 assert.equal(s.storyDate,'2030-01-05');assert.equal(s.storyTime,'21:30');
 assert.equal(s.events.find(e=>e.title==='领证结婚')?.date,'2030-01-05');
 assert.equal(meta(reloaded).intimacyRecords?.length,1);assert.equal(meta(reloaded).intimacyRecords[0].date,'2030-01-05');
 assert.equal(meta(reloaded).pregnancyAttempts?.length,1);assert.equal(meta(reloaded).pregnancyAttempts[0].date,'2030-01-05');
});

test('旧档同一生日的自动与智能来源共用删除和改名，候选/人设复核仍生效且智能模式不新增本地事件',async t=>{
 const h=await host(t);
 const makeChat=id=>{const c=h.mk(id,[{mes:'2033年2月13日。今天是小满的生日。',is_user:false,send_date:'bday-'+id}]);c.name1='小满';return c;};
 h.api.updateSettings({enabled:true,smartEnabled:false,smartAutoEnabled:false,calendarEnabled:true});
 const c=makeChat('alias-a');h.go(c);
 let s=h.api.getState();
 const localEvent=s.events.find(e=>e.type==='birthday'&&e.id.startsWith('auto-birthday-'));
 assert.ok(localEvent,'本地模式有真实生日事件');
 const localId=localEvent.id;
 h.api.saveEvent({title:'阿舟的生日',date:'2033-02-13',type:'birthday'});
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[{title:'小满的生日',date:'2033-02-13',type:'birthday',evidence:'今天是小满的生日'}]}));
 await h.api.recognizeOnce();
 s=h.api.getState();
 const smartEvent=s.events.find(e=>e.type==='birthday'&&e.id.startsWith('smart-'));
 assert.ok(smartEvent,'智能模式有同生日结果');
 const smartId=smartEvent.id;
 assert.equal(s.events.some(e=>e.id.startsWith('auto-birthday-')),false,'智能模式不恢复本地自动事件');
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 const localNow=h.api.getState().events.find(e=>e.id===localId);assert.ok(localNow);
 h.api.saveEvent({...localNow,title:'小满的庆生日'});
 assert.equal(h.api.getState().events.find(e=>e.id===localId)?.title,'小满的庆生日');
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 s=h.api.getState();assert.equal(s.events.find(e=>e.id===smartId)?.title,'小满的庆生日','本地手工改名跨来源生效');
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>e.title).sort(),['小满的庆生日','阿舟的生日'].sort());
 h.api.deleteEvent(smartId);
 s=h.api.getState();assert.equal(s.events.some(e=>e.id===smartId),false);assert.ok(s.events.some(e=>e.title==='阿舟的生日'));
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 s=h.api.getState();assert.equal(s.events.some(e=>e.id===localId),false,'智能来源删除也隐藏本地旧生日');
 assert.ok(s.events.some(e=>e.title==='阿舟的生日'),'同日不同人的手动生日不受误伤');

 const c2=makeChat('alias-b');h.go(c2);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 await h.api.recognizeOnce();
 s=h.api.getState();const smart2=s.events.find(e=>e.type==='birthday'&&e.id.startsWith('smart-'));assert.ok(smart2);
 h.api.saveEvent({...smart2,title:'小满的新名字生日'});
 assert.equal(h.api.getState().events.find(e=>e.id===smart2.id)?.title,'小满的新名字生日');
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 s=h.api.getState();const local2=s.events.find(e=>e.type==='birthday'&&e.id.startsWith('auto-birthday-'));assert.ok(local2);
 assert.equal(local2.title,'小满的新名字生日','智能手工改名跨来源作用于本地旧生日');
 h.api.deleteEvent(local2.id);
 assert.equal(h.api.getState().events.some(e=>e.id===local2.id),false);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(h.api.getState().events.some(e=>e.id===smart2.id),false,'本地来源删除也隐藏智能旧生日');
});

test('同楼两人的生日别名只校对对应人物和日期，本地删改一人不遮蔽另一人的智能生日',async t=>{
 const h=await host(t);
 const c=h.mk('two-birthdays',[{mes:'2033年2月13日。今天是小满的生日，阿舟也是同一天生日。',is_user:false,send_date:'two-bday'}]);
 c.name1='小满';
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat),storyDate:'2033-02-13',events:[
  {id:'smart-xiaoman',title:'小满的生日',date:'2033-02-13',type:'birthday',source:'auto'},
  {id:'smart-azhou',title:'阿舟的生日',date:'2033-02-13',type:'birthday',source:'auto'},
 ]}],events:[],overrides:{},tombstones:[]};
 h.api.updateSettings({enabled:true,smartEnabled:false,smartAutoEnabled:false,calendarEnabled:true});
 h.go(c);
 let s=h.api.getState();
 const local=s.events.find(e=>e.type==='birthday'&&e.id.startsWith('auto-birthday-'));
 assert.ok(local,'旧档本地生日只来自同楼真实可识别的那一人');
 const localId=local.id;
 h.api.saveEvent({...local,title:'小满的庆生日'});
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 s=h.api.getState();
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>e.title).sort(),['小满的庆生日','阿舟的生日'].sort());
 assert.ok(s.events.some(e=>e.id==='smart-azhou'&&e.title==='阿舟的生日'),'本地改名只作用于同一人');
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 assert.equal(h.api.getState().events.find(e=>e.id===localId)?.title,'小满的庆生日');
 h.api.deleteEvent(localId);
 assert.equal(h.api.getState().events.some(e=>e.id===localId),false);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 s=h.api.getState();
 assert.equal(s.events.some(e=>e.id==='smart-xiaoman'),false,'本地删除隐藏同一人的智能生日');
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>e.title),['阿舟的生日'],'另一人的智能生日不受误伤');
 assert.equal(s.events.some(e=>e.id.startsWith('auto-birthday-')),false,'智能模式不恢复本地自动事件');
});

test('模型输出的复合天气归一、室外小雨证据与回到眼前上海引用可采纳，异地电话仍隔离',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,calendarEnabled:true,intimacyRecord:false});
 const run=async(mes,weatherItem)=>{
  const c=h.mk('wx-'+Math.random(),[{mes:'继续。',is_user:true,send_date:'u'},{mes,is_user:false,send_date:'r'}]);
  h.go(c);
  h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:'09:45',weatherRegions:[weatherItem],events:[]}));
  await h.api.recognizeOnce();
  return h.api.getState();
 };
 let state=await run(fullScene,{region:'香港',weather:'冻雨夹雪',weatherEvidence:'冻雨夹雪',temperature:0,indoorTemperature:20});
 assert.deepEqual([state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['雨夹雪',0,20]);
 state=await run(fullScene,{region:'香港',weather:'倒春寒冻雨夹雪',weatherEvidence:'倒春寒冻雨夹雪',temperature:0,indoorTemperature:20});
 assert.deepEqual([state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['雨夹雪',0,20]);
 const rainScene='NOW｜2033年2月13日 09:45，香港，室外小雨（7℃），大堂温度20℃。';
 for(const proof of ['小雨','室外小雨','室外小雨（7℃）']){
  state=await run(rainScene,{region:'香港',weather:'小雨',weatherEvidence:proof,temperature:7,indoorTemperature:20});
  assert.deepEqual([state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['小雨',7,20],proof);
 }
 const phone='2033年2月13日。你在上海。电话那头说北京正在下雪，零下5℃。回到眼前，上海街头细雨蒙蒙，室外气温11℃。';
 state=await run(phone,{region:'上海',weather:'细雨',weatherEvidence:'细雨蒙蒙',temperature:11});
 assert.deepEqual([state.weather.regions[0].region,state.weather.regions[0].weather,state.weather.regions[0].temperature],['上海','细雨',11]);
 const foreign='2033年2月13日。你在上海。电话那头说北京正在下雪，零下5℃。';
 state=await run(foreign,{region:'上海',weather:'大雪',weatherEvidence:'北京正在下雪',temperature:-5});
 assert.equal(state.weather.regions[0].weather,'大雪','独占只核对引文存在，不再用本地异地句词否决模型');
 assert.equal(state.weather.regions[0].temperature,-5);
});

test('双开关智能判孕只认模型明确肯定并直接判孕；缺失或否定不判',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:true});
 const run=async(id,text,intimacy)=>{
  const c=h.mk('preg-'+id,[{mes:'继续。',is_user:true,send_date:'u'},{mes:text,is_user:false,send_date:'r'}]);
  h.go(c);
  h.api.updateCycle({enabled:true,anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
  h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[],intimacy}));
  await h.api.recognizeOnce();
  return {meta:meta(c),state:h.api.getState()};
 };
 const yes={happened:true,protection:'no',dream:false,conceptionOpportunity:true};
 for(const [id,text] of [['finger','2033年2月13日。她的手指触碰着他。'],['mouth','2033年2月13日。她用口部接触了他。'],['talk','2033年2月13日。他们谈论性交。'],['other','2033年2月13日。金鹤与银狐发生了关系。']]){
  const out=await run(id,text,yes);
  assert.equal(out.meta.pregnancyAttempts?.length,1,id+' 独占直接信任模型 conceptionOpportunity，不再本地复核');
  assert.equal(out.meta.pregnancyAttempts[0].conceived,true,id);
  assert.equal(out.state.cycleProfiles.user.pregnancyNotice?.source,'smart',id);
 }
 const positive=await run('positive','2033年2月13日。我们发生了性关系。',yes);
 assert.equal(positive.meta.pregnancyAttempts?.length,1);
 assert.equal(positive.meta.pregnancyAttempts[0].conceived,true);
 assert.equal(positive.state.cycleProfiles.user.pregnancyNotice?.source,'smart');
 const missing=await run('missing','2033年2月13日。我们发生了性关系。',{happened:true,protection:'no',dream:false});
 assert.equal((missing.meta.pregnancyAttempts||[]).length,0);
 const denied=await run('denied','2033年2月13日。我们发生了性关系。',{happened:true,protection:'no',dream:false,conceptionOpportunity:false});
 assert.equal((denied.meta.pregnancyAttempts||[]).length,0);
});

test('相对日期按模型证据和前轮锚点换算，不重复推进，锚点变失效；月日沿用已知年；storyTime只收本轮非未来时刻',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 const c=h.mk('relative-fix',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'次日。',is_user:false,send_date:'r'}]);
 // 以正式智能开场锚点（非本地 firstDate 投影）作为前轮日期基准。
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(c);
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'次日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-05');
 assert.ok(JSON.stringify(meta(c).smart).includes('datePrefix'),'相对日期保留依赖前缀');
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-05','重复识别同轮不重复推进');
 c.chat[0]={mes:'2030-02-04。清晨。',is_user:false,send_date:'open'};h.handlers.chat();
 assert.equal(h.api.getState().storyDate,'2030-02-04','前文锚点变化后旧相对日失效，首屏改用当前开场明确日期');
 assert.notEqual(h.api.getState().smartStatus.rows?.find(r=>r.key==='date')?.status,'same');

 // 仅月日：沿用前一条已确认智能日期的年份。
 const md=h.mk('month-only',[{mes:'2033年2月13日。',is_user:false,send_date:'open'}]);
 h.go(md);
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 md.chat.push({mes:'继续。',is_user:true,send_date:'u'},{mes:'到了四月五日，天气不错。',is_user:false,send_date:'r'});h.handlers.chat();
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'month_day',value:'四月五日'},storyTime:null,weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2033-04-05');

 // storyTime 只收本轮可见非未来时刻；只有时刻时沿用当天。
 const tc=h.mk('clock',[{mes:'2033年2月13日。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:`NOW｜2033年2月13日 09:45，香港，室外晴（18℃），室内21℃。\nNEXT｜明天 23:50 出发。`,is_user:false,send_date:'r'}]);
 h.go(tc);
 let clockReply={storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:'23:50',weatherRegions:[{region:'香港',weather:'晴',weatherEvidence:'晴',temperature:18,indoorTemperature:21}],events:[]};
 h.setHandler(async()=>JSON.stringify(clockReply));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyTime,null,'NEXT 未来时刻不接收');
 h.go(tc);clockReply={...clockReply,storyTime:'08:00'};h.setHandler(async()=>JSON.stringify(clockReply));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyTime,null,'本轮没有的时刻不接收');
 h.go(tc);clockReply={...clockReply,storyTime:'09:45'};h.setHandler(async()=>JSON.stringify(clockReply));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyTime,'09:45');
 tc.chat.push({mes:'继续。',is_user:true,send_date:'u2'},{mes:'傍晚18:10，安静下来。',is_user:false,send_date:'r2'});h.handlers.chat();
 h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'none',value:null},storyTime:'18:10',weatherRegions:[],events:[]}));
 await h.api.recognizeOnce();
 assert.deepEqual([h.api.getState().storyDate,h.api.getState().storyTime],['2033-02-13','18:10'],'只给时刻时沿用已有当天');
});

test('真实开关二选一：开着智能整轮同一请求问全字段，来源来自模型；关掉回到本地且不混入旧智能',async t=>{
 const h=await host(t),c=h.mk('toggle',[{mes:'上一轮。',is_user:false,send_date:'old'},{mes:'继续。',is_user:true,send_date:'user'},{mes:`${fullScene}\n他们第一次一起看烟花。\n窗外下着暴雨，室外9℃，室内99℃。`,is_user:false,send_date:'reply'}]);
 h.api.updateSettings({enabled:true,smartEnabled:false,smartAutoEnabled:false,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,calendarEnabled:true,anniversaries:{enabled:true},intimacyRecord:true});
 const local=h.go(c);
 assert.equal(local.storyDate,'2033-02-13');
 assert.equal(local.storyTime,'09:45');
 assert.equal(local.weather.regions[0].weather,'雨夹雪');
 assert.equal(local.events.some(e=>e.title==='第一次一起看烟花'),false);

 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify(fullReply));
 await h.api.recognizeOnce();
 assert.equal(h.calls,1);
 const prompt=h.prompts[0],head=prompt.split('剧情：\n')[0],shape=JSON.parse(head.trim().split('\n').at(-1).split('：').at(-1));
 assert.deepEqual(Object.keys(shape),['dateEvidence','storyDate','storyTime','events','weatherRegions','intimacy']);
 assert.deepEqual(Object.keys(shape.weatherRegions[0]).sort(),['indoorTemperature','region','temperature','weather','weatherEvidence'].sort());
 assert.match(head,/剧情时刻|storyTime/);
 assert.match(head,/只描述玩家此刻所在场景/);
 const promptExcerpt=prompt.split('剧情：\n').at(-1);
 assert.match(promptExcerpt,/NOW｜2033年2月13日 09:45/);
 assert.doesNotMatch(promptExcerpt,/上一轮/,'不发送带卡设或整段历史');
 const state=h.api.getState();
 assert.equal(state.storyDate,'2033-02-13');assert.equal(state.storyTime,'09:45');
 assert.equal(state.weather.regions[0].region,'香港');
 assert.deepEqual([state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['雨夹雪',0,20]);
 assert.deepEqual(state.weather.regions[0].simulated,{weather:false,temperature:false,indoorTemperature:false});
 assert.ok(state.events.some(e=>e.title==='第一次一起看烟花'));
 assert.equal(state.smartStatus.kind,'ok');
 assert.ok(allRows(state.smartStatus).some(r=>r.key==='weather'&&r.status==='updated'||r.status==='received'||r.status==='same'));
 assert.equal(allRows(state.smartStatus).some(r=>r.key==='weather'&&r.status==='local'),false,'模型结果不能记成状态栏本地');
 const saved=JSON.stringify(meta(c).smart);
 assert.ok(saved.includes('2033-02-13'));assert.ok(!saved.includes('fullScene'));assert.ok(!saved.includes('用户原文'));

 // 关闭智能：回本地 beta.2，不混入已保存智能，不外发；保留智能存档供切回复用。
 const calls=h.calls;
 h.api.updateSettings({smartAutoEnabled:false});
 const off=h.api.getState();
 assert.equal(h.calls,calls,'关闭不发请求');
 assert.equal(off.storyTime,'09:45');
 assert.equal(off.events.some(e=>e.title==='第一次一起看烟花'),false);
 assert.equal(JSON.stringify(meta(c).smart),saved,'智能存档保留');
 // 再打开：复用已保存结果，不新增请求/不重扫。
 h.api.updateSettings({smartAutoEnabled:true});
 const on=h.api.getState();
 assert.equal(h.calls,calls,'切回复用已保存结果');
 assert.equal(on.weather.regions[0].weather,'雨夹雪');
 assert.equal(on.weather.regions[0].temperature,0);
 assert.equal(on.weather.regions[0].indoorTemperature,20);
 assert.equal(on.storyDate,'2033-02-13');assert.equal(on.storyTime,'09:45');
 assert.ok(on.events.some(e=>e.title==='第一次一起看烟花'));
 // 保存重开零请求。
 const reopened=h.mk('reopen',structuredClone(c.chat));reopened.chatMetadata=structuredClone(c.chatMetadata);reopened.extensionSettings=c.extensionSettings;
 const re=h.go(reopened);
 assert.equal(h.calls,calls,'重开不自动补扫');
 assert.deepEqual([re.storyDate,re.storyTime,re.weather.regions[0].weather,re.weather.regions[0].temperature,re.weather.regions[0].indoorTemperature],['2033-02-13','09:45','雨夹雪',0,20]);
});
function allRows(status){return status?.rows||[];}

test('自动定时识别走同一全字段请求与二选一开关；旧档少开一个开关不外发',async t=>{
 const h=await host(t),c=h.mk('auto-full',[{mes:'开始。',is_user:false,send_date:'opening'}]);
 h.api.updateSettings({enabled:true,smartEnabled:false,smartAutoEnabled:false,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,calendarEnabled:true,anniversaries:{enabled:true},intimacyRecord:true});
 h.go(c);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify(fullReply));
 await h.finish(fullScene);
 assert.equal(h.calls,1);
 const head=h.prompts[0].split('剧情：\n')[0],shape=JSON.parse(head.trim().split('\n').at(-1).split('：').at(-1));
 assert.ok('storyDate' in shape);assert.ok('storyTime' in shape);assert.ok('weatherRegions' in shape);assert.ok('intimacy' in shape);
 assert.deepEqual(Object.keys(shape.weatherRegions[0]).sort(),['indoorTemperature','region','temperature','weather','weatherEvidence'].sort());
 const state=h.api.getState();
 assert.deepEqual([state.storyDate,state.storyTime,state.weather.regions[0].region,state.weather.regions[0].weather,state.weather.regions[0].temperature,state.weather.regions[0].indoorTemperature],['2033-02-13','09:45','香港','雨夹雪',0,20]);
 // 旧存档只开 smartEnabled 一个开关：按关闭处理，不自动外发。
 const legacy=h.mk('legacy-flags',[{mes:'开始。',is_user:false,send_date:'opening'}]);
 const before=h.calls;h.go(legacy);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
 await h.finish('2033年2月13日。窗外下雨，室外9℃，室内21℃。');
 assert.equal(h.calls,before);
 const ls=h.api.getState();
 assert.deepEqual([ls.storyDate,ls.weather.regions[0].weather,ls.weather.regions[0].temperature,ls.weather.regions[0].indoorTemperature],['2033-02-13','下雨',9,21]);
});

test('模型明确否定、空值、冲突与失败均不回落本地关键词；失败不造本地接手与本地事实',async t=>{
 const h=await host(t),body='2033年2月13日。地点：上海。窗外下着暴雨，室外9℃，室内99℃。我们发生了关系，全程戴套。';
 const c=h.mk('negation',[{mes:'继续。',is_user:true,send_date:'user'},{mes:body,is_user:false,send_date:'reply'}]);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,calendarEnabled:true,intimacyRecord:true});
 h.go(c);
 h.api.updateCycle({enabled:true,anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,
  weatherRegions:[{region:'上海',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:null}],
  events:[],intimacy:{happened:false,protection:'unknown',dream:false,conceptionOpportunity:false}}));
 await h.api.recognizeOnce();
 let state=h.api.getState();
 assert.equal(state.weather.regions[0].simulated.weather,true,'模型空天气不回退本地暴雨');
 assert.equal(state.weather.regions[0].simulated.temperature,true,'模型空温度不回退本地室外9℃');
 assert.notEqual(state.weather.regions[0].temperature,9);
 assert.equal((meta(c).intimacyRecords||[]).length,0,'模型否定亲密，本地关键词不覆盖');
 assert.equal((meta(c).pregnancyAttempts||[]).length,0);
 assert.equal(state.smartStatus.kind,'ok');

 h.setHandler(async()=>{throw Error('timeout');});
 await assert.rejects(h.api.recognizeOnce());
 state=h.api.getState();
 assert.equal(state.smartStatus.kind,'failed');
 assert.equal(state.smartStatus.localFallback,undefined);
 assert.equal(state.smartStatus.rows.some(r=>r.status==='local'),false,'失败不标本地状态栏接手');
 assert.equal(state.weather.regions[0].simulated.weather,true);
 assert.equal((meta(c).intimacyRecords||[]).length,0);
 assert.ok(!state.summary?.includes?.('本地接手'));
});

test('模型亲密/措施/受孕机会为主，不用本地保护措施改写；无机会时不判孕',async t=>{
 const h=await host(t),body='2033年2月13日。我们发生了关系，全程戴套。';
 const c=h.mk('intimacy-model',[{mes:'继续。',is_user:true,send_date:'user'},{mes:body,is_user:false,send_date:'reply'}]);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:true});
 h.go(c);
 h.api.updateCycle({enabled:true,anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[],
  intimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:false}}));
 await h.api.recognizeOnce();
 const record=(meta(c).intimacyRecords||[])[0];
 assert.equal(record?.protection,false,'模型明确措施不被本地戴套关键词改写');
 assert.equal((meta(c).pregnancyAttempts||[]).length,0,'模型机会 false 不判孕');
 assert.equal(h.api.getState().cycleProfiles.user.pregnancyNotice,null);
});

test('模型漏亲密字段、等待玩家输入、重试耗尽都不走本地兜底',async t=>{
 const h=await host(t);
 const c=h.mk('no-fallback',[{mes:'注意。',is_user:false,send_date:'opening'}]);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,smartRetryCount:1,calendarEnabled:true,intimacyRecord:true});
 h.go(c);
 h.api.updateCycle({enabled:true,anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 h.api.setStoryDate('2033-02-13');
 let attempts=0;
 h.setHandler(async()=>{attempts++;return JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[]});});
 // 玩家输入含明确亲密关键词：等待期间不记，角色漏答也不本地补。
 c.chat.push({mes:'2033年2月13日。我们发生了关系。',is_user:true,send_date:'player'});
 h.handlers.sent(1);
 assert.equal((meta(c).intimacyRecords||[]).length,0,'等待玩家输入不先写本地');
 await h.finish('角色回复。');
 assert.equal(attempts,1);
 assert.equal((meta(c).intimacyRecords||[]).length,0,'模型漏亲密字段不本地兜底');
 assert.equal((meta(c).pregnancyAttempts||[]).length,0);
 assert.equal(allRows(h.api.getState().smartStatus).length>0,true);
 assert.equal(h.api.getState().smartStatus.localFallback,undefined);
 // 重试耗尽：仍不本地写、不判孕。
 h.setHandler(async()=>{throw Object.assign(new Error('503'),{status:503});});
 c.chat.push({mes:'2033年2月13日。我们发生了关系，全程戴套。',is_user:true,send_date:'user2'});
 h.handlers.sent(c.chat.length-1);
 await h.finish('又一次发生了关系，全程戴套。').catch(()=>{});
 await new Promise(r=>setTimeout(r,400));await h.flush();
 assert.equal((meta(c).intimacyRecords||[]).length,0);
 assert.equal((meta(c).pregnancyAttempts||[]).length,0);
 assert.equal(h.api.getState().smartStatus.kind,'failed');
 assert.equal(h.api.getState().smartStatus.localFallback,undefined);
});

test('日期证据兼容仅月日与英文月份，相对日按上下文换算且拒绝重复/日记日期；关闭旧档不启用智能',async t=>{
 const h=await host(t);
 const c=h.mk('dates',[{mes:'继续。',is_user:true,send_date:'u1'},{mes:'2033年2月13日。初次见面。',is_user:false,send_date:'r1'}]);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false});
 h.go(c);
 h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:'10:00',weatherRegions:[{region:'上海',weather:'晴',weatherEvidence:'晴',temperature:12,indoorTemperature:20}],events:[]}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2033-02-13');
 // 仅月日 + 已知年份：Chinese / English evidence accepted.
 for(const [text,quote] of [['到了四月五日，天气不错。','四月五日'],['April 5 was quiet.','April 5']]){
  const cc=h.mk('date-'+quote,structuredClone(c.chat));cc.chatMetadata=structuredClone(c.chatMetadata);cc.extensionSettings=c.extensionSettings;
  h.go(cc);
  h.setHandler(async()=>JSON.stringify({storyDate:'2033-04-05',dateEvidence:{kind:'exact',value:quote},storyTime:null,weatherRegions:[],events:[]}));
  cc.chat.push({mes:'继续。',is_user:true,send_date:'u-next'},{mes:text,is_user:false,send_date:'current'});h.handlers.chat();
  await h.api.recognizeOnce();
  assert.equal(h.api.getState().storyDate,'2033-04-05',quote);
 }
 // Relative next day from reliable prior context.
 {
  const cc=h.mk('date-relative',structuredClone(c.chat));cc.chatMetadata=structuredClone(c.chatMetadata);cc.extensionSettings=c.extensionSettings;
  h.go(cc);
  h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-14',dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'第二天'},storyTime:null,weatherRegions:[],events:[]}));
  cc.chat.push({mes:'继续。',is_user:true,send_date:'u-next'},{mes:'第二天，风波平息。',is_user:false,send_date:'current'});h.handlers.chat();
  await h.api.recognizeOnce();
  assert.equal(h.api.getState().storyDate,'2033-02-14');
 }
 // 独占不再用本地「日记」句词否决模型 exact；老式无结构化 relative 仍不推进。
 for(const [reply,expected,label] of [
  [{storyDate:'2032-04-05',dateEvidence:{kind:'exact',value:'2032年4月5日'},storyTime:null,weatherRegions:[],events:[]},'2032-04-05','引文存在且一致时接受模型 exact'],
  [{storyDate:'2033-02-13',dateEvidence:{kind:'relative',value:'第二天'},storyTime:null,weatherRegions:[],events:[]},'2033-02-13','老式 relative 不推进'],
 ]){
  const cc=h.mk('date-reject',structuredClone(c.chat));cc.chatMetadata=structuredClone(c.chatMetadata);cc.extensionSettings=c.extensionSettings;
  h.go(cc);h.setHandler(async()=>JSON.stringify(reply));
  cc.chat.push({mes:'继续。',is_user:true,send_date:'u-next'},{mes:'日记里写着2032年4月5日。第二天，风波平息。',is_user:false,send_date:'current'});h.handlers.chat();
  await h.api.recognizeOnce();
  assert.equal(h.api.getState().storyDate,expected,label);
 }
 // 旧档只开一个智能开关按关闭处理：本地模式，不外发。
 const legacy=h.mk('legacy',[{mes:'2033年2月13日。地点：上海。窗外下着小雨。室外9℃。室内21℃。',is_user:false,send_date:'old'}]);
 const before=h.calls;h.go(legacy);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
 const ls=h.api.getState();
 assert.equal(h.calls,before);
 assert.equal(ls.storyDate,'2033-02-13');
 assert.equal(ls.weather.regions[0].weather,'小雨');
 assert.equal(ls.weather.regions[0].temperature,9);
 assert.equal(ls.weather.regions[0].indoorTemperature,21);
});
