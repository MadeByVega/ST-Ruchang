import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {messagesHash} from '../timeline.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t,{userRendered=true}={}){
 const keys=['SillyTavern','document','location','localStorage','fetch','window','__prepassApi'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},listeners={},shared={},injected=new Map();
 let active,calls=0,prompts=[],saveMeta=0,handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat,extra={})=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',...(userRendered?{USER_MESSAGE_RENDERED:'userrendered'}:{}),MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},
  saveSettingsDebounced(){},saveMetadataDebounced(){saveMeta++;},setExtensionPrompt(key,value){injected.set(key,value);this.extensionPrompts=this.extensionPrompts||{};this.extensionPrompts[key]=value;},extensionPrompts:{},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages[0].content,responseLength:body.max_tokens};const out=Promise.resolve(handler(opts,opts.prompt));calls++;prompts.push(opts.prompt);return out;}},
  generateRaw:async opts=>{calls++;prompts.push(opts.prompt);return handler(opts,opts.prompt);},...extra});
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
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__prepassApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
  .replace(/'\.\/memory-source\.js\?v=[^']+'/,`'${url('export function readMemoryScene(c){return null}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// prepass host ${++sequence}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__prepassApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat();return api.getState();};
 // 贴近 ST release 时序：MESSAGE_SENT 不阻塞气泡；USER_MESSAGE_RENDERED 返回等待 Promise。
 const sent=async(index)=>{const r=handlers.sent(index);const out={blocking:!!(r&&typeof r.then==='function'),result:r};for(let i=0;i<12;i++)await Promise.resolve();return out;};
 const render=async(index)=>{const r=handlers.userrendered?.(index);if(r&&typeof r.then==='function')await r;};
 const send=async(index)=>{const s=await sent(index);if(userRendered)await render(index);else if(s.blocking)await s.result;return s;};
 const finish=async text=>{handlers.generating('normal',{},false);active.chat.push({mes:text,is_user:false,send_date:'current'});const i=active.chat.length-1;handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();};
 return {api,mk,go,handlers,listeners,flush,send,sent,render,finish,userRendered,setHandler:f=>handler=f,get calls(){return calls;},get prompts(){return prompts;},clearPrompts(){prompts=[];},get injected(){return injected.get('ruchang')||'';},get saveMeta(){return saveMeta;},resetSaveMeta(){saveMeta=0;}};
}
const meta=c=>c.chatMetadata.ruchang;
// 周期预告、纪念日等其他条目也可能带日期，只核对注入中唯一的当前剧情日期行。
const assertInjectedDay=(h,day)=>assert.deepEqual([...h.injected.matchAll(/^当前剧情日期：(\d{4}-\d{2}-\d{2})(?=[ 。]|$)/gm)].map(m=>m[1]),[day]);
const EXCLUSIVE={enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,weatherEnabled:false};

test('智能日期新协议：模型给推进量/单位与原文，宿主只校验结构基准原文范围并做日历运算，旧回包兼容',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE});
 const run=async(id,base,user,reply,evidence,extra={})=>{
  const c=h.mk('date-'+id,[{mes:`${base}。旧楼秘密清晨。`,is_user:false,send_date:'open'},{mes:user,is_user:true,send_date:'u'},{mes:reply,is_user:false,send_date:'r'}]);
  // 模拟正式 AI 开场识别锚点（非本地 firstDate 投影）。
  c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:base,events:[]}]};
  h.go(c);
  h.setHandler(async()=>JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[],events:[],dateEvidence:evidence,...extra}));
  await h.api.recognizeOnce();
  return h.api.getState();
 };
 let s=await run('wobble','2030-01-04','继续。','一晃过了三天。',{kind:'relative',advanced:true,amount:3,unit:'day',value:'一晃过了三天'});
 assert.equal(s.storyDate,'2030-01-07','一晃过了三天按模型给的三天由宿主计算');
 const prompt=h.prompts.at(-1);
 assert.match(prompt,/advanced/);assert.match(prompt,/amount/);assert.match(prompt,/unit/);assert.match(prompt,/不自行/);
 s=await run('wobble-computed','2030-01-04','继续。','过了三天。',{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},{storyDate:'2030-01-07'});
 assert.equal(s.storyDate,'2030-01-07','模型自行算出的相同日期也采纳');
 s=await run('wobble-wrong-math','2030-01-04','继续。','一晃过了三天。',{kind:'relative',advanced:true,amount:3,unit:'day',value:'一晃过了三天'},{storyDate:'2030-01-09'});
 assert.equal(s.storyDate,'2030-01-07','宿主按量/单位重算，不接受模型心算错值');
 s=await run('week','2030-01-04','继续。','两周后风停了。',{kind:'relative',advanced:true,amount:2,unit:'week',value:'两周后'});
 assert.equal(s.storyDate,'2030-01-18');
 s=await run('cross-month','2030-01-31','继续。','跨过了一个月。',{kind:'relative',advanced:true,amount:1,unit:'month',value:'跨过了一个月'});
 assert.equal(s.storyDate,'2030-02-28','月末跨月按日历夹取');
 s=await run('cross-year','2030-12-30','继续。','过了三天。',{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'});
 assert.equal(s.storyDate,'2031-01-02','跨年由宿主日历运算');
 s=await run('leap','2032-02-29','继续。','一年后。',{kind:'relative',advanced:true,amount:1,unit:'year',value:'一年后'});
 assert.equal(s.storyDate,'2033-02-28','闰日跨年正常');
 assert.notEqual(s.storyDate,'2033-03-01');
 for(const [id,text,evidence,base='2030-01-04'] of [
  ['agreement','三天后我们约好去游乐园。',{kind:'relative',advanced:false,amount:null,unit:null,value:'三天后'},'2030-01-04'],
  ['recall','她回忆起三天前的事。',{kind:'none',advanced:false,amount:null,unit:null,value:null},'2030-01-04'],
  ['missing-quote','今天继续。',{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},'2030-01-04'],
  ['bad-unit','过了三天。',{kind:'relative',advanced:true,amount:3,unit:'fortnight',value:'过了三天'},'2030-01-04'],
  ['bad-amount','过了三天。',{kind:'relative',advanced:true,amount:0,unit:'day',value:'过了三天'},'2030-01-04'],
  ['fraction','过了三天。',{kind:'relative',advanced:true,amount:1.5,unit:'day',value:'过了三天'},'2030-01-04'],
 ]){
  s=await run(id,base,'继续。',text,evidence);
  assert.equal(s.storyDate,base,id+' 不推进');
 }
 s=await run('agreement-reply','2030-01-04','继续。','三天后我们约好去游乐园。',{kind:'relative',advanced:false,amount:null,unit:null,value:'三天后我们约好'});
 assert.equal(s.storyDate,'2030-01-04','模型判定约定不推进时宿主不采用推进');
 // 独占模式不再按本地措辞解析无结构化字段的老式 relative，保持原基准日。
 s=await run('legacy','2030-01-04','继续。','次日，风波平息。',{kind:'relative',value:'次日'},{storyDate:'2030-01-05'});
 assert.equal(s.storyDate,'2030-01-04','老式无结构 relative 在独占模式不推进');
 // No reliable base and no opening date: relative progress is not invented.
 const bare=h.mk('date-no-base',[{mes:'普通场景。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'一晃过了三天。',is_user:false,send_date:'r'}]);
 h.go(bare);
 h.setHandler(async()=>JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[],events:[],dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'一晃过了三天'}}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,null,'缺基准不臆造相对日期');
});

test('智能双轮：前置只用玩家新消息做临时投影并注入时间天气周期，后置完整识别一次，1/4→1/7→1/9且不落盘',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE,calendarEnabled:true,anniversaries:{enabled:true,mode:'notice'},cycleEnabled:true,weatherEnabled:true,weatherAuto:true,weatherInject:true,weatherMode:'notice'});
 const base=h.mk('dual-148',[{mes:'2030-01-04。旧楼秘密清晨。',is_user:false,send_date:'open'}]);
 base.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(base.chat),storyDate:'2030-01-04',events:[]}]};
 h.go(base);
 h.api.updateCycle({enabled:true,anchorDate:'2029-12-20',length:28,periodLength:5});
 h.api.saveEvent({title:'相识纪念日',date:'2030-01-09',type:'anniversary'});
 const preReply={storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'一晃过了三天'},storyTime:'18:30',weatherRegions:[{region:'上海',weather:'细雨',weatherEvidence:'细雨',temperature:11,indoorTemperature:null}],events:[]};
 const finalReply={storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:2,unit:'day',value:'又过了两天'},storyTime:'20:00',weatherRegions:[{region:'上海',weather:'细雨',weatherEvidence:'细雨',temperature:11,indoorTemperature:null}],events:[]};
 const seen=[];
 h.setHandler(async(req,prompt)=>{
  seen.push(prompt);
  assert.doesNotMatch(prompt,/playerIntimacy|"intimacy"|"playerIntimacy"/);
  if(prompt.includes('玩家新消息：\n')){
   assert.match(prompt,/玩家新消息：\n一晃过了三天，18:30我们到了上海/);
   assert.doesNotMatch(prompt,/旧楼秘密|"events"|旧状态栏正文/);
   return JSON.stringify(preReply);
  }
  assert.match(prompt,/一晃过了三天/);assert.match(prompt,/又过了两天/);
  return JSON.stringify(finalReply);
 });
 base.chat.push({mes:'一晃过了三天，18:30我们到了上海，窗外下着细雨，气温11℃。',is_user:true,send_date:'u2'});
 h.resetSaveMeta();
 const snapshot=JSON.stringify(base.chatMetadata);
 const sentResult=await h.sent(1);
 assert.equal(sentResult.blocking,false,'支持 USER_MESSAGE_RENDERED 时 MESSAGE_SENT 不阻塞气泡');
 assert.equal(h.calls,1,'发送事件已启动前置请求');
 const rendered=h.handlers.userrendered(1);
 assert.equal(typeof rendered?.then,'function','USER_MESSAGE_RENDERED 返回可 await 的 Promise');
 await rendered;
 assert.equal(h.calls,1,'前置只发一次精简识别');
 assert.ok(h.prompts[0].includes('玩家新消息：\n'));
 assert.equal(JSON.stringify(base.chatMetadata),snapshot,'前置不写聊天存档、事件、亲密或状态');
 assert.equal(h.saveMeta,0,'前置临时投影不触发保存');
 let projected=h.api.getState();
 assert.equal(projected.storyDate,'2030-01-07','前置按新日期投影');
 assert.equal(projected.weather.regions[0].region,'上海');
 assert.equal(projected.weather.regions[0].weather,'细雨');
 assert.ok(projected.cycleInfo,'前置按新日期得出周期');
 assertInjectedDay(h,'2030-01-07');
 assert.match(h.injected,/细雨/);assert.match(h.injected,/11℃|室外11/);
 assert.match(h.injected,/周期|经期|安全期|易孕|排卵|月经|第\s*\d+\s*天/,'临时视图注入周期信息');
 assert.doesNotMatch(h.injected,/相识纪念日/,'1/7当天还未到1/9纪念日');
 // Main generation and complete post-reply recognition.
 h.handlers.generating('normal',{},false);
 base.chat.push({mes:'又过了两天，20:00今天是我们的相识纪念日。夜色渐深。',is_user:false,send_date:'r2'});
 h.handlers.received(2,'normal');h.handlers.rendered(2,'normal');h.handlers.ended(3);await h.flush();
 assert.equal(h.calls,2,'前置一次 + 角色回复后完整识别一次');
 assert.equal(meta(base).smart.length,2);
 const saved=meta(base).smart.at(-1);
 assert.equal(saved.index,3);
 assert.equal(saved.storyDate,'2030-01-09','玩家推进只计一次，净推进1/4→1/9');
 assert.deepEqual(saved.dateEvidence,undefined,'证据不入存档');
 let final=h.api.getState();
 assert.equal(final.storyDate,'2030-01-09');
 assert.equal(final.weather.regions[0].region,'上海');
 assert.equal(final.weather.regions[0].weather,'细雨');
 assert.equal(final.weather.regions[0].temperature,11);
 assert.ok(final.cycleInfo);
 assertInjectedDay(h,'2030-01-09');
 assert.match(h.injected,/相识纪念日/);
 assert.match(h.injected,/细雨/);assert.match(h.injected,/11℃|室外11/);
 assert.match(h.injected,/周期|经期|安全期|易孕|排卵|月经|第\s*\d+\s*天/);
 assert.equal((meta(base).intimacyRecords||[]).length,0);
 assert.equal((meta(base).pregnancyAttempts||[]).length,0);
 assert.equal(final.events.filter(e=>e.type==='anniversary').length,1,'纪念日不重复');
});

test('角色回复真正新增一夜再+1（4→7→8），复述旧NOW不覆盖推进',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE});
 const make=id=>{const c=h.mk(id,[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};h.go(c);return c;};
 const run=async(id,reply,evidence,storyDate=null)=>{
  const c=make('night-'+id);
  const preReply={storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'一晃过了三天'},storyTime:null,weatherRegions:[],events:[]};
  h.setHandler(async(req,prompt)=>{
   if(prompt.includes('玩家新消息：\n'))return JSON.stringify(preReply);
   return JSON.stringify({storyDate,storyTime:null,weatherRegions:[],events:[],dateEvidence:evidence});
  });
  c.chat.push({mes:'一晃过了三天。',is_user:true,send_date:'u'});
  await h.send(1);
  assert.equal(h.api.getState().storyDate,'2030-01-07');
  await h.finish(reply);
  return h.api.getState().storyDate;
 };
 assert.equal(await run('one-night','又过了一夜，天亮了。',{kind:'relative',advanced:true,amount:1,unit:'day',value:'又过了一夜'}),'2030-01-08','后置在已核实玩家日期上把角色真正新增一夜再+1');
 assert.equal(await run('copy-now','她照着旧状态栏念道：NOW｜2030-01-04。',{kind:'exact',value:'2030-01-04'},'2030-01-04'),'2030-01-07','过期NOW不覆盖玩家已写出的推进');
 assert.equal(await run('same-jump','三天后，我们终于到了。',{kind:'relative',advanced:false,amount:null,unit:null,value:'三天后'}),'2030-01-07','相同跳日复述不重复推进');
 assert.equal(await run('recall-only','她回忆起三天前的事。',{kind:'none',value:null,advanced:false,amount:null,unit:null}),'2030-01-07','回忆不重复推进');
 assert.equal(await run('reply-none','窗外安静下来。',{kind:'none',value:null,advanced:false,amount:null,unit:null}),'2030-01-07','角色没有新增时保留玩家已核实的推进');
 // 没有有效前置时保留完整本轮判断。
 const plain=h.mk('night-no-prepass',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'过了三天，我们到了。',is_user:false,send_date:'r'}]);
 plain.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(plain.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(plain);
 h.setHandler(async()=>JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[],events:[],dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'}}));
 await h.api.recognizeOnce();
 assert.equal(h.api.getState().storyDate,'2030-01-07','无前置时仍按完整本轮净推进判断');
});

test('宿主时序：GENERATION_STARTED 早于 MESSAGE_SENT 仍共用一次前置并注入，副请求自身生成事件不嵌套',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE});
 const c=h.mk('order-gs-first',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(c);
 let nested=0;
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n')){
   // Another plugin / the auxiliary request itself emitting a generation event must not start a nested pass.
   if(!nested){nested++;h.handlers.generating('normal',{},false);h.handlers.generating('quiet',{},false);}
   return JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},storyTime:null,weatherRegions:[],events:[]});
  }
  return JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'又过了一夜'},storyTime:null,weatherRegions:[],events:[]});
 });
 // ST release: GENERATION_STARTED('normal') 在玩家入列前触发，MESSAGE_SENT 不阻塞气泡，USER_MESSAGE_RENDERED 才等待。
 h.handlers.generating('normal',{},false);
 assert.equal(h.calls,0,'玩家尚未入列时生成开始事件不误发前置');
 c.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 const sentResult=await h.sent(1);
 assert.equal(sentResult.blocking,false);
 assert.equal(h.calls,1,'发送事件启动一次前置');
 const rendered=h.handlers.userrendered(1);
 assert.equal(typeof rendered?.then,'function');
 await rendered;
 assert.equal(h.calls,1,'渲染事件只等待同一份前置，不重复请求');
 assert.equal(h.api.getState().storyDate,'2030-01-07');
 assertInjectedDay(h,'2030-01-07');
 await h.finish('又过了一夜。');
 assert.equal(h.calls,2,'后置完整识别仍只发一次');
 assert.equal(h.api.getState().storyDate,'2030-01-08');
});

test('旧宿主无 USER_MESSAGE_RENDERED 时 MESSAGE_SENT 返回可 await Promise 作为 fallback',async t=>{
 const h=await host(t,{userRendered:false});
 h.api.updateSettings({...EXCLUSIVE});
 const c=h.mk('fallback-sent',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(c);
 let release;
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n'))return new Promise(resolve=>{release=()=>resolve(JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},storyTime:null,weatherRegions:[],events:[]}));});
  return JSON.stringify({events:[]});
 });
 c.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 const sentResult=await h.sent(1);
 assert.equal(sentResult.blocking,true,'无渲染事件时回退为在 MESSAGE_SENT 等待');
 assert.equal(h.calls,1);assert.equal(h.api.getState().storyDate,'2030-01-04','前置尚未返回时不提前冒充新日期');
 release();
 await sentResult.result;
 assert.equal(h.api.getState().storyDate,'2030-01-07');
 assertInjectedDay(h,'2030-01-07');
});

test('前置月日按基准年份换算、prepassNeeds 组合准确且不白发',async t=>{
 const { prepassNeeds } = await import('../smart.js');
 const base={enabled:true,smartEnabled:true,smartAutoEnabled:true,injectEnabled:true,timeEnabled:false,dateMode:'off',calendarEnabled:false,anniversaries:{enabled:false},cycleEnabled:false,weatherEnabled:false,weatherAuto:false,weatherInject:false,weatherMode:'notice'};
 // 天气独开也依赖日期。
 let n=prepassNeeds({...base,weatherEnabled:true,weatherAuto:true,weatherInject:true,weatherMode:'notice'});
 assert.deepEqual([n.any,n.date,n.weather],[true,true,true]);
 // 周期仅玩家查看、纪念日仅玩家查看不可白发。
 n=prepassNeeds({...base,cycleEnabled:true},{cycleSends:false});
 assert.equal(n.any,false);
 n=prepassNeeds({...base,calendarEnabled:true,anniversaries:{enabled:true,mode:'player'}});
 assert.equal(n.any,false);
 n=prepassNeeds({...base,dateMode:'player'});
 assert.equal(n.any,false);
 // 多开组合：周期发给角色或纪念日通知开启才需要；总开关关闭或暂停发送不需要。
 assert.equal(prepassNeeds({...base,cycleEnabled:true},{cycleSends:true}).any,true);
 assert.equal(prepassNeeds({...base,calendarEnabled:true,anniversaries:{enabled:true,mode:'notice'}}).any,true);
 assert.equal(prepassNeeds({...base,cycleEnabled:true,calendarEnabled:true,anniversaries:{enabled:true,mode:'player'},weatherEnabled:true,weatherAuto:true,weatherInject:true,weatherMode:'notice'},{cycleSends:false}).any,true,'天气开启时仍需要日期');
 assert.equal(prepassNeeds({...base,cycleEnabled:true,injectEnabled:false},{cycleSends:true}).any,false);
 assert.equal(prepassNeeds({...base,weatherEnabled:true,weatherAuto:true,weatherInject:true,weatherMode:'notice'},{cycleSends:false,manualDate:true}).date,false,'手动锁定时只问天候');
 assert.equal(prepassNeeds({...base,weatherEnabled:true,weatherAuto:true,weatherInject:true,weatherMode:'notice'},{cycleSends:false,manualDate:true}).weather,true);
 // 宿主不发前置的组合：周期仅玩家查看。
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE,dateMode:'off',timeEnabled:false,cycleEnabled:true,calendarEnabled:false,anniversaries:{enabled:false},weatherEnabled:false});
 const chat=h.mk('cycle-player-only',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 chat.chatMetadata.ruchang={calibration:null,cycle:{enabled:true,mode:'player'},events:[],overrides:{},tombstones:[]};
 h.go(chat);const before=h.calls;
 chat.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});await h.send(1);
 assert.equal(h.calls,before,'周期仅玩家查看且无其他告知时不发前置');
 // 月日+可靠基准年份：模型给 storyDate:null + month_day 证据也应换算并临时注入。
 h.api.updateSettings({...EXCLUSIVE,dateMode:'notice',timeEnabled:true,cycleEnabled:true,calendarEnabled:true,anniversaries:{enabled:true,mode:'notice'}});
 const md=h.mk('prepass-month-day',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 md.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(md.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(md);
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,dateEvidence:{kind:'month_day',value:'4月5日',advanced:false,amount:null,unit:null},storyTime:null,weatherRegions:[],events:[]});
  return JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'第二天'},storyTime:null,weatherRegions:[],events:[]});
 });
 md.chat.push({mes:'4月5日，清明节。',is_user:true,send_date:'u'});
 await h.send(1);
 assert.equal(h.api.getState().storyDate,'2030-04-05','前置 month_day 按基准年 2030 换算');
 assertInjectedDay(h,'2030-04-05');
 await h.finish('第二天，我们启程。');
 assert.equal(h.api.getState().storyDate,'2030-04-06');
 assert.equal(meta(md).smart.at(-1).storyDate,'2030-04-06');
});

test('重生成/切页不额外发前置但复用正确玩家投影，不沿用旧回复的额外进展',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE});
 const c=h.mk('reuse-projection',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(c);
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},storyTime:null,weatherRegions:[],events:[]});
  return JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'又过了一夜'},storyTime:null,weatherRegions:[],events:[]});
 });
 c.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 await h.send(1);
 await h.finish('又过了一夜。');
 assert.equal(h.api.getState().storyDate,'2030-01-08');
 assert.equal(h.calls,2);
 h.handlers.generating('regenerate',{},false);
 assert.equal(h.calls,2,'重生成不额外发前置');
 assert.equal(h.api.getState().storyDate,'2030-01-07','复用玩家已核实的1/7投影，不继承旧回复的1/8');
 assertInjectedDay(h,'2030-01-07');
 h.handlers.stopped();
 h.handlers.generating('swipe',{},false);
 assert.equal(h.calls,2,'切页不额外发前置');
 assert.equal(h.api.getState().storyDate,'2030-01-07');
 h.handlers.stopped();
});

test('上一轮后置未完时新玩家有序等待，完成后按新日期推前置且不丢结果',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE});
 const c=h.mk('order-after-post',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 c.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(c.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(c);
 let fullCalls=0,preCalls=0,holdResolve=null;
 const prePrompts=[];
 const noneEvidence={kind:'none',value:null,advanced:false,amount:null,unit:null};
 // 第一轮：玩家无日期变化，角色回复真正新增一天 -> 后置应存 2030-01-05。
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n')){preCalls++;prePrompts.push(prompt);return JSON.stringify({storyDate:null,dateEvidence:noneEvidence,storyTime:null,weatherRegions:[],events:[]});}
  return JSON.stringify({events:[]});
 });
 c.chat.push({mes:'继续。',is_user:true,send_date:'u1'});
 await h.send(1);
 // 劫持后置请求使其保持未决；第二轮玩家消息的前置也要等它完成。
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n')){
   preCalls++;prePrompts.push(prompt);
   const ok=/又过了一天/.test(prompt);
   return JSON.stringify({storyDate:null,dateEvidence:ok?{kind:'relative',advanced:true,amount:1,unit:'day',value:'又过了一天'}:noneEvidence,storyTime:null,weatherRegions:[],events:[]});
  }
  fullCalls++;
  if(fullCalls===1)return new Promise(resolve=>{holdResolve=()=>resolve(JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'第二天'},storyTime:null,weatherRegions:[],events:[]}));});
  return JSON.stringify({storyDate:null,dateEvidence:noneEvidence,storyTime:null,weatherRegions:[],events:[]});
 });
 // 第一轮 player1 之前已用旧 handler 完成前置，现让角色回复触发挂起的后置。
 c.chat.push({mes:'第二天，天亮了。',is_user:false,send_date:'r1'});
 h.handlers.received(2,'normal');h.handlers.rendered(2);h.handlers.ended(3);
 await h.flush();
 assert.equal(fullCalls,1,'第一轮后置正在等待模型');
 const beforeSecond=h.calls;
 c.chat.push({mes:'又过了一天。',is_user:true,send_date:'u2'});
 const secondSent=await h.sent(3);
 assert.equal(secondSent.blocking,false);
 const secondRendered=h.handlers.userrendered(3);
 await h.flush();
 assert.equal(h.calls,beforeSecond,'后置未完成时不并发发前置');
 assert.equal(holdResolve?true:false,true,'后置请求可被放行');
 holdResolve();
 await h.flush();
 await secondRendered;
 assert.equal(fullCalls,1,'第一轮后置完成后不重复');
 assert.equal(meta(c).smart.some(x=>x.index===3&&x.storyDate==='2030-01-05'),true,'上一轮后置结果不丢');
 assert.equal(preCalls,2,'第二轮前置最终按顺序发出');
 assert.match(prePrompts.at(-1),/当前可靠基准日期[^。]*：2030-01-05/,'第二轮前置以第一轮已保存的2030-01-05为基准，不从旧日期推');
 assert.equal(h.api.getState().storyDate,'2030-01-06','第二轮投影在2030-01-05上推进到2030-01-06');
 assertInjectedDay(h,'2030-01-06');
 await h.finish('同一天下午。');
 assert.equal(meta(c).smart.some(x=>x.index===5&&x.storyDate==='2030-01-06'),true);
});

test('前置失败/超时/重复事件/切档/非正常生成/关闭日期但周期纪念日开/手动锁/无通知功能均按边界处理',async t=>{
 const h=await host(t);
 h.api.updateSettings({...EXCLUSIVE,cycleEnabled:true,calendarEnabled:true,anniversaries:{enabled:true},weatherEnabled:false,dateMode:'off',smartTimeoutSeconds:1});
 // Date prompt off but cycle/anniversary on: still needed (without weather).
 const cyc=h.mk('cycle-only',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 cyc.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(cyc.chat.slice(0,1)),storyDate:'2030-01-04',events:[]}]};
 h.go(cyc);
 h.api.updateCycle({enabled:true,anchorDate:'2029-12-20',length:28,periodLength:5});
 const preOk={storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},storyTime:null,weatherRegions:[],events:[]};
 h.setHandler(async(req,prompt)=>prompt.includes('玩家新消息：\n')?JSON.stringify(preOk):JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'},storyTime:null,weatherRegions:[],events:[]}));
 cyc.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 const before=JSON.stringify(cyc.chatMetadata);
 const s1=await h.sent(1);
 assert.equal(s1.blocking,false);
 h.handlers.sent(1);
 await h.render(1);
 assert.equal(h.calls,1,'重复发送事件复用同一前置结果，不多发');
 assert.equal(h.api.getState().storyDate,'2030-01-07','日期发送关闭但周期/纪念日开仍做前置');
 assert.equal(JSON.stringify(cyc.chatMetadata),before);
 // Regenerate/continue/quiet non-normal generation never adds another pre-pass.
 const callsAfter=h.calls;
 h.handlers.generating('regenerate',{},false);h.handlers.ending?.();
 h.handlers.stopped();
 assert.equal(h.calls,callsAfter,'重生成等非正常生成不多发前置');
 // Failure: never blocks, no retries, no local semantic fallback, no fake new state.
 const fail=h.mk('pre-fail',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 h.go(fail);
 let failCalls=0,fullCalls=0;
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n')){failCalls++;throw new Error('timeout');}
  fullCalls++;return JSON.stringify({storyDate:'2030-01-05',dateEvidence:{kind:'exact',value:'2030-01-05'},storyTime:null,weatherRegions:[],events:[]});
 });
 fail.chat.push({mes:'2030-01-05。过了三天。',is_user:true,send_date:'u'});
 await h.send(1);
 assert.equal(failCalls,1,'前置失败不重试');
 assert.equal(h.api.getState().storyDate,'2030-01-04','前置失败不用本地语义或旧状态冒充新日期');
 assert.equal(h.injected,'','前置失败实际注入不冒充旧日为当日');
 await h.finish('2030-01-05，清晨醒来。');
 assert.equal(fullCalls,1,'后置完整识别仍正常执行一次');
 assert.equal(h.api.getState().storyDate,'2030-01-05');
 assert.doesNotMatch(h.injected,/当前剧情日期：2030-01-04/,'后置成功后不再保留失败时旧日期注入');
 assert.ok(h.injected.length>0,'后置成功后恢复正常注入通道');
 // Real timeout: bounded by pre-pass cap, main chat proceeds afterwards.
 const slow=h.mk('pre-timeout',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 h.go(slow);
 let slowPre=0;
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n')){slowPre++;return new Promise(()=>{});}
  return JSON.stringify({events:[],storyDate:'2030-01-04',dateEvidence:{kind:'exact',value:'2030-01-04'},storyTime:null,weatherRegions:[]});
 });
 slow.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 const started=Date.now();
 await h.send(1);
 assert.equal(slowPre,1);assert.ok(Date.now()-started<4000,'前置超时有限不死等');
 assert.equal(h.api.getState().storyDate,'2030-01-04');
 // Chat switch while pre-pass in flight: late result cannot leak into either chat.
 const raceA=h.mk('race-a',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 h.go(raceA);
 let releaseRace;
 h.setHandler(async(req,prompt)=>{
  if(prompt.includes('玩家新消息：\n'))return new Promise(resolve=>{releaseRace=resolve;});
  return JSON.stringify({events:[]});
 });
 raceA.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 await h.sent(1);
 assert.equal(typeof releaseRace,'function');
 const raceRendered=h.handlers.userrendered(1);
 const raceB=h.mk('race-b',[{mes:'2030-02-01。另一处。',is_user:false,send_date:'open'}]);
 h.go(raceB);
 releaseRace(JSON.stringify(preOk));
 await raceRendered;
 assert.equal(JSON.stringify(raceB.chatMetadata.ruchang?.smart||[]),'[]','切换后的聊天不接住旧前置');
 assert.equal(h.api.getState().storyDate,'2030-02-01','旧聊天投影不串入新聊天');
 // Manual lock wins over any pre-pass date; with no weather and manual date there is nothing to pre-recognize.
 h.api.updateSettings({...EXCLUSIVE,dateMode:'notice',weatherEnabled:false,cycleEnabled:true,calendarEnabled:true});
 const locked=h.mk('manual-lock',[{mes:'2030-01-04。清晨。',is_user:false,send_date:'open'}]);
 h.go(locked);
 h.api.setStoryDate('2030-01-10');
 const lockCalls=h.calls;
 locked.chat.push({mes:'一晃过了三天。',is_user:true,send_date:'u'});
 await h.send(1);
 assert.equal(h.calls,lockCalls,'手动锁定时无需前置日期识别');
 assert.equal(h.api.getState().storyDate,'2030-01-10','手动锁优先');
 // Structurally no relevant notification feature: no pre-pass request.
 h.api.updateSettings({...EXCLUSIVE,dateMode:'off',timeEnabled:false,cycleEnabled:false,calendarEnabled:false,anniversaries:{enabled:false},weatherEnabled:false});
 const none=h.mk('no-feature',[{mes:'2030-01-04。',is_user:false,send_date:'open'}]);
 h.go(none);const noneCalls=h.calls;
 none.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});
 await h.send(1);
 assert.equal(h.calls,noneCalls,'无可注入告知功能时不发前置');
 // Smart off / empty message / quiet normal never pre-recognize.
 h.api.updateSettings({...EXCLUSIVE,smartAutoEnabled:false});
 const off=h.mk('smart-off',[{mes:'2030-01-04。',is_user:false,send_date:'open'}]);
 h.go(off);const offCalls=h.calls;
 off.chat.push({mes:'过了三天。',is_user:true,send_date:'u'});await h.send(1);
 assert.equal(h.calls,offCalls);
 h.api.updateSettings({...EXCLUSIVE});
 const empty=h.mk('empty-msg',[{mes:'2030-01-04。',is_user:false,send_date:'open'}]);
 h.go(empty);const emptyCalls=h.calls;
 empty.chat.push({mes:'   ',is_user:true,send_date:'u'});await h.send(1);
 assert.equal(h.calls,emptyCalls,'空消息不发前置');
 h.handlers.generating('continue',{},false);assert.equal(h.calls,emptyCalls,'续写不发前置');
});
