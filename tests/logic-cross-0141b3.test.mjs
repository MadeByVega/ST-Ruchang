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
 const reply=JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:true}});
 const mk=id=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙蓝',avatar:CARD}],name1:'小甲',name2:'乙蓝',
  chat:[{mes:`${DATE}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',MESSAGE_UPDATED:'updated',MESSAGE_SWIPED:'swiped',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered'},
  eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const prompt=body.messages.map(item=>item.content).join('\n');return ctx.active.generateRaw({prompt,responseLength:body.max_tokens});}},
  generateRaw:async({prompt})=>{
   if(typeof prompt==='string'&&prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});
   prompts.push(prompt);modelReplies.push(JSON.parse(reply));return reply;}});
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
const cycle=(seed='cross',probability=1,enabled=true)=>({enabled,seed,anchorDate:'2026-03-01',length:28,periodLength:5,
 pregnancy:{enabled:true,mode:'fixed',probability}});

// 只用于挑选与 0.1.41 旧掷骰实现相反的两个合成 seed，不用生产判定函数作为断言的预言机。
function legacyRoll(seed,chatId) {
 const key=JSON.stringify(['user',chatId,CARD]);
 const input=JSON.stringify([seed,'pregnancy',DATE,`${key}:alice:${DATE}`]);
 let hash=2166136261;
 for(let i=0;i<input.length;i++){hash^=input.charCodeAt(i);hash=Math.imul(hash,16777619);}
 hash^=hash>>>16;hash=Math.imul(hash,0x7feb352d);hash^=hash>>>15;hash=Math.imul(hash,0x846ca68b);
 return ((hash^(hash>>>16))>>>0)/4294967296;
}
function opposingSeeds(chatId) {
 let negative=null,positive=null;
 for(let n=0;n<1024 && (!negative || !positive);n++) {
  const seed=`cross-seed-${n}`;
  if(legacyRoll(seed,chatId)<0.5)positive??=seed;else negative??=seed;
 }
 assert.ok(negative && positive && negative!==positive,'fixture needs opposing legacy results at 50%');
 return {negative,positive};
}

test('logic-cross-0141b3 智能认出两个有名配角时不记玩家也不判孕',async t=>{
 const {api,mk,go,say,prompts,modelReplies}=await host(t);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false,weatherEnabled:false});
 const side=mk('smart-side');go(side);api.updateCycle(cycle());
 say(side,'丙青与丁紫棠发生了关系。');
 assert.deepEqual(api.getState().intimacy.days,{},'本地先拒绝两个配角');
 assert.equal((meta(side).pregnancyAttempts ?? []).length,0);
 await api.recognizeOnce();
 assert.equal(prompts.length,1);assert.match(prompts[0],/"intimacy"/);
 assert.equal(modelReplies[0].intimacy.happened,true,'模型桩确实说发生了');
 const state=api.getState();
 assert.deepEqual({days:state.intimacy.days,recordCount:(meta(side).intimacyRecords ?? []).length,
  attempts:(meta(side).pregnancyAttempts ?? []).map(x=>x.conceived),conceivedDate:state.cycle.pregnancy.conceivedDate},
 {days:{},recordCount:0,attempts:[],conceivedDate:null},'模型不能把配角亲密归给玩家或替玩家判孕');
});

test('logic-cross-0141b3 智能识别当前双方的有名正例和第一人称正例照常记并判孕',async t=>{
 const {api,mk,go,say,prompts}=await host(t);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false,weatherEnabled:false});
 for(const [id,text] of [['smart-named','乙蓝与小甲发生了关系。'],['smart-first','我们发生了关系。']]) {
  const c=mk(id);go(c);api.updateCycle(cycle());c.chat.push({mes:text,is_user:false,send_date:'smart-input'});
  assert.deepEqual(api.getState().intimacy.days,{},'未触发本地新增事件，交给智能识别');
  assert.equal((meta(c).pregnancyAttempts ?? []).length,0);
  const before=prompts.length,recognized=await api.recognizeOnce();
  assert.equal(prompts.length,before+1);assert.equal(recognized.intimacy.happened,true);
  assert.equal(api.getState().intimacy.days[DATE].smart,1,text);
  assert.equal(meta(c).intimacyRecords[0].source,'smart');
  assert.equal(meta(c).pregnancyAttempts.length,1);
  assert.equal(meta(c).pregnancyAttempts[0].conceived,true);
  assert.equal(api.getState().cycle.pregnancy.conceivedDate,DATE);
 }
});

async function finishAuto(c,handlers,flush,type,text) {
 handlers.generating(type,{},false);
 const index=c.chat.length-1;
 const stamped=String(text).startsWith(DATE)?text:`${DATE}。${text}`;
 if(type==='normal')c.chat.push({mes:stamped,is_user:false,send_date:'auto-floor'});
 else c.chat[index]={...c.chat[index],mes:stamped};
 const floor=c.chat.length-1;
 handlers.received(floor,type);handlers.received(floor,type);
 handlers.rendered(floor,type);handlers.rendered(floor,type);
 handlers.ended(c.chat.length);handlers.ended(c.chat.length);
 await flush();
}

test('自动智能先判角色回复，等待期间不提前掷骰，明确否定不让关键词翻案，失败才接手',async t=>{
 const {api,mk,go,handlers,flush}=await host(t);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(Object.hasOwn(api.getState().settings,'smartInputChars'),false,'开启时不把运行时默认值写进存档');
 for(const [id,text,result,source,protectedValue] of [
  ['body-no','我们发生了关系，没有采取避孕措施。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'yes',dream:false,conceptionOpportunity:true}},'smart',true],
  ['body-used','我们发生了关系。全程戴套，内射在套里。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:true}},'smart',false],
  ['model-only','他们进行了插入式性交。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'yes',dream:false,conceptionOpportunity:true}},'smart',true],
  ['side-measure','我们发生了关系。丙青与丁紫棠发生了关系，他没戴套。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'yes',dream:false,conceptionOpportunity:true}},'smart',true],
  ['negative','我们发生了关系，没有采取避孕措施。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:false,protection:'unknown',dream:false}},null,null],
  ['missing','我们发生了关系，没有采取避孕措施。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[]},null,null],
  ['invalid','我们发生了关系，没有采取避孕措施。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:'bad'},null,null],
  ['failure','我们发生了关系，没有采取避孕措施。',null,null,null],
  ['timeout','我们发生了关系，没有采取避孕措施。',new Error('timeout'),null,null],
  ['special','我们发生了关系，没有采取避孕措施。',{storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'no',dream:true,conceptionOpportunity:false}},null,null],
 ]){
  const c=mk('priority-'+id);go(c);api.updateCycle(cycle('once',0));
  let settle,started=0;c.generateRaw=()=>new Promise((resolve,reject)=>{started++;settle=()=>result instanceof Error?reject(result):resolve(result?JSON.stringify(result):'not json');});
  handlers.generating('normal',{},false);c.chat.push({mes:text,is_user:false,send_date:'current'});
  handlers.received(1,'normal');handlers.rendered(1,'normal');handlers.ended(2);await flush();
  assert.equal(started,1,id);assert.equal(meta(c).intimacyRecords?.length||0,0,id);assert.equal(meta(c).pregnancyAttempts?.length||0,0,id);
  settle();await flush();const st=api.getState().smartStatus;
  assert.equal(started,1);assert.equal(meta(c).intimacyRecords?.length||0,source?1:0,id);assert.equal(meta(c).pregnancyAttempts?.length||0,source?1:0,id);
  if(source){assert.equal(meta(c).intimacyRecords[0].source,source,id);assert.equal(meta(c).intimacyRecords[0].protection,protectedValue,id);}
  assert.equal(!!st.localFallback,false,id);
  assert.ok(st.inputChars>0,'请求失败也能看到送去识别的字符数');
 }
});

test('等待中追加空状态栏占位符：只发一次，结果与亲密判定均绑定最终页面',async t=>{
 const {api,mk,go,handlers,flush}=await host(t);
 const c=mk('late-placeholder');go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:true});api.updateCycle(cycle('marker',0));
 let release,calls=0;c.generateRaw=()=>new Promise(resolve=>{calls++;release=resolve;});
 const body='<content>我们发生了关系。</content>\n<StatusBar>雨</StatusBar>\n<finish>结束</finish>';
 const m={mes:body,is_user:false,swipes:[body],swipe_id:0,send_date:'same'};
 handlers.generating('normal',{},false);c.chat.push(m);handlers.received(1,'normal');await flush();
 m.mes+='\n\n<StatusPlaceHolderImpl/>';m.swipes[0]=m.mes;
 handlers.rendered(1,'normal');handlers.ended(2);await flush();
 release(JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:true}}));await flush();
 assert.equal(calls,1);assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(meta(c).smart.length,1);
 assert.equal(meta(c).intimacyRecords.length,1);assert.equal(meta(c).intimacyRecords[0].source,'smart');
 assert.equal(meta(c).pregnancyAttempts.length,1);assert.equal(api.tryPregnancy().reason,'negative');
 assert.equal(meta(c).pregnancyAttempts[0].token,meta(c).intimacyRecords[0].token);
 assert.equal(m.mes,body+'\n\n<StatusPlaceHolderImpl/>','不改写酒馆消息');
});

test('玩家先写明的事件也由同一请求判断，不会在角色回答前先判孕；续写不再回判玩家楼',async t=>{
 const {api,mk,go,handlers,flush,say}=await host(t);
 const no={happened:false,protection:'unknown',dream:false};
 for(const [id,player,source] of [['yes',{happened:true,protection:'yes',dream:false,conceptionOpportunity:true},'smart'],['no',no,null],['omitted',undefined,null]]){
  const c=mk('player-first-'+id);go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:true});api.updateCycle(cycle('actor',0));
  const sent=[];c.generateRaw=async({prompt})=>{
   if(prompt.includes('玩家新消息：\n')){assert.doesNotMatch(prompt,/playerIntimacy|"intimacy"|"events"/);return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});}
   sent.push(prompt);return JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:no,playerIntimacy:player});};
  say(c,'我们发生了关系。',true);assert.equal(meta(c).pregnancyAttempts?.length||0,0);
  await finishAuto(c,handlers,flush,'normal','后来我们一起去散步。');
  assert.equal(sent.length,1);assert.match(sent[0],/playerIntimacy/);assert.match(sent[0],/我们发生了关系。/);
  assert.equal(meta(c).intimacyRecords?.length||0,source?1:0,id);
  if(source){assert.equal(meta(c).intimacyRecords[0].source,source);assert.match(meta(c).intimacyRecords[0].token,/^user:/);}
  assert.equal(meta(c).pregnancyAttempts?.length||0,source?1:0,id);
  assert.equal(Object.hasOwn(meta(c).smart[0],'playerIntimacy'),false);
  await finishAuto(c,handlers,flush,'continue','回家后各自读书。');
  assert.equal(sent.length,2);assert.doesNotMatch(sent[1],/playerIntimacy/);
  assert.equal(meta(c).pregnancyAttempts?.length||0,source?1:0,id);
 }
});

test('玩家目标随未决普通回复移交给重生成或划页替代，完成或明确否定后不再交给续写',async t=>{
 const {api,mk,go,handlers,flush,say}=await host(t);
 const no={happened:false,protection:'unknown',dream:false};
 for(const [type,player,records] of [['regenerate',{happened:true,protection:'no',dream:false,conceptionOpportunity:true},1],['swipe',no,0],['continue',{happened:true,protection:'no',dream:false,conceptionOpportunity:true},1]]){
  const c=mk('player-transfer-'+type);go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:true});api.updateCycle(cycle('transfer',0));
  const prompts=[],releases=[];
  c.generateRaw=({prompt})=>{
   if(prompt.includes('玩家新消息：\n'))return Promise.resolve(JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]}));
   prompts.push(prompt);return new Promise(resolve=>releases.push(resolve));};
  say(c,'我们发生了关系，没有采取避孕措施。',true);
  handlers.generating('normal',{},false);c.chat.push({mes:`${DATE}。第一版普通回复。`,is_user:false,send_date:'same-reply',swipe_id:0,swipes:[`${DATE}。第一版普通回复。`]});
  handlers.received(2,'normal');handlers.rendered(2,'normal');handlers.ended(3);await flush();
  assert.equal(prompts.length,1);assert.match(prompts[0],/playerIntimacy/);
  handlers.generating(type,{},false);
  c.chat[2]={...c.chat[2],mes:`${DATE}。有效替代回复。`,...(type==='swipe'?{swipe_id:1,swipes:[`${DATE}。第一版普通回复。`,`${DATE}。有效替代回复。`]}: {})};
  handlers.received(2,type);handlers.rendered(2,type);handlers.ended(3);await flush();
  assert.equal(prompts.length,1,'替代 job 在旧请求完成前只排队');
  releases.shift()(JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:no,playerIntimacy:no}));await flush();
  assert.equal(prompts.length,2,'旧 job 失效后只启动已有替代 job');assert.match(prompts[1],/playerIntimacy/);
  releases.shift()(JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:no,playerIntimacy:player}));await flush();
  assert.equal(meta(c).intimacyRecords?.length||0,records,type);
  if(records)assert.match(meta(c).intimacyRecords[0].token,/^user:/);
  c.generateRaw=async({prompt})=>{
   if(prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});
   prompts.push(prompt);return JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[],intimacy:no,playerIntimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:true}});};
  await finishAuto(c,handlers,flush,'continue','续写完成。');
  assert.equal(prompts.length,3);assert.doesNotMatch(prompts[2],/playerIntimacy/);
  assert.equal(meta(c).intimacyRecords?.length||0,records,type);
 }
});

test('同楼切换候选只补缺失版本，复用成功页且不重复记亲密或判孕',async t=>{
 const {api,mk,go,prompts,handlers,flush}=await host(t);
 const c=mk('existing-swipes'),m={mes:`${DATE}。甲版正文。我们发生了关系。`,swipes:[`${DATE}。甲版正文。我们发生了关系。`,`${DATE}。乙版正文。我们发生了关系。`,`${DATE}。丙版正文。我们发生了关系。`],swipe_id:0,send_date:'same',is_user:false};
 c.chat.push({mes:'仅这一轮输入',is_user:true},m);go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true,weatherEnabled:false});api.updateCycle(cycle('one-per-page',0));
 const select=i=>{m.mes=m.swipes[i];m.swipe_id=i;handlers.swiped(2);handlers.updated(2);handlers.rendered(2);};
 assert.equal(prompts.length,0,'打开聊天不扫旧楼');
 select(1);await flush();assert.equal(prompts.length,1);assert.match(prompts[0],/仅这一轮输入.*乙版正文/s);assert.doesNotMatch(prompts[0],/甲版正文|丙版正文/);
 select(0);await flush();assert.equal(prompts.length,2);assert.match(prompts[1],/甲版正文/);
 select(1);await flush();select(0);await flush();assert.equal(prompts.length,2);
 assert.equal(meta(c).intimacyRecords.length,2);assert.equal(meta(c).pregnancyAttempts.length,2);
 assert.equal(api.getState().intimacy.days[DATE].count,1);assert.equal(api.getState().smartStatus.kind,'ok');
 meta(c).smartRecent=[];go(c);select(1);await flush();assert.equal(prompts.length,2,'摘要离开最近十条后仍可复用');
 assert.equal(api.getState().smartStatus.kind,'ok');
 m.mes=`${DATE}。乙版保存后的正文。我们发生了关系。`;m.swipes[1]=m.mes;handlers.edited(2);handlers.updated(2);await flush();
 assert.equal(prompts.length,3);assert.match(prompts[2],/乙版保存后的正文/);assert.equal(meta(c).pregnancyAttempts.length,3);
 handlers.edited(2);handlers.updated(2);await flush();assert.equal(prompts.length,3);
 select(2);go(mk('different-chat'));await flush();assert.equal(prompts.length,3,'切聊天绝不追发');
});

test('有可核对摘要的旧结果不能借给另一个人设，切回仍然可见且不补发',async t=>{
 const {api,mk,go,persona}=await host(t);const c=mk('old-binding');go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true});let calls=0;
 c.generateRaw=async()=>{calls++;return JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[{title:'原人设标记',type:'other',date:DATE,evidence:DATE}]});};
 await api.recognizeOnce();delete meta(c).smart[0].binding;
 const has=()=>api.getState().events.some(e=>e.title==='原人设标记');
 assert.equal(has(),true);persona('other','另一人');assert.equal(has(),false);
 persona('alice','小甲');assert.equal(has(),true);assert.equal(calls,1);
 assert.equal(Object.hasOwn(meta(c).smart[0],'binding'),false);
});

test('正文和时间相同的不同候选各识别一次；翻回旧页恢复各自结果，不重复判定',async t=>{
 const {api,mk,go,handlers,flush}=await host(t);
 const c=mk('matching-pages'),m={mes:`${DATE}。相同正文。我们发生了关系。`,is_user:false,swipes:[`${DATE}。相同正文。我们发生了关系。`,`${DATE}。相同正文。我们发生了关系。`],swipe_id:0,send_date:'same'};
 c.chat.push({mes:'玩家输入',is_user:true},m);go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true,weatherEnabled:false});api.updateCycle(cycle('same',0));
 let calls=0;c.generateRaw=async()=>{calls++;return JSON.stringify({storyDate:DATE,dateEvidence:{kind:'exact',value:DATE},events:[{title:`候选${m.swipe_id}`,type:'other',date:DATE,evidence:'相同正文'}],intimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:true}});};
 await api.recognizeOnce();
 for(const i of [1,0,1,0]){
  m.swipe_id=i;handlers.swiped(2);await flush();const state=api.getState();
  assert.equal(state.smartStatus.kind,'ok');assert.equal(calls,2);
  assert.deepEqual(state.events.filter(e=>e.title.startsWith('候选')).map(e=>e.title),[`候选${i}`]);
  assert.equal(meta(c).pregnancyAttempts.length,1);
 }
});

test('切页后单次请求失败只本地接手，不重试；占位页、关闭和非当前编辑均不发',async t=>{
 const {api,mk,go,handlers,flush}=await host(t);const c=mk('no-auto-retry');
 const m={mes:'原页',swipes:['原页','我们发生了关系。'],swipe_id:0,is_user:false};
 c.chat.push({mes:'这一轮输入',is_user:true},m);go(c);api.updateSettings({smartEnabled:true,smartAutoEnabled:true});api.updateCycle(cycle('fallback',0));
 let calls=0;c.generateRaw=async()=>{calls++;throw new Error('timeout');};
 c.chat[0].mes='旧楼编辑';handlers.edited(0);handlers.updated(0);await flush();assert.equal(calls,0);
 m.swipe_id=2;handlers.swiped(2);await flush();assert.equal(calls,0,'只预留页码不发');
 m.swipe_id=1;m.mes=m.swipes[1];handlers.swiped(2);handlers.swiped(2);await flush();
 handlers.updated(2);handlers.swiped(2);await flush();await flush();assert.equal(calls,1);
 assert.equal(api.getState().smartStatus.kind,'failed');assert.equal(!!api.getState().smartStatus.localFallback,false);
 assert.equal(meta(c).intimacyRecords?.length||0,0);assert.equal(meta(c).pregnancyAttempts?.length||0,0,'智能失败不切本地接手');
 m.swipe_id=0;m.mes=m.swipes[0];handlers.swiped(2);api.updateSettings({smartEnabled:false});await flush();assert.equal(calls,1);
});

test('logic-cross-0141b3 自动智能重生成当前双方正文：重复宿主事件不重复，旧页不与新页重复显示',async t=>{
 const {api,mk,go,prompts,handlers,flush}=await host(t);
 const c=mk('auto-regenerate-own');go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true,weatherEnabled:false});
 api.updateCycle(cycle('auto-regenerate-own-seed',0));
 await finishAuto(c,handlers,flush,'normal','他们进行了插入式性交。');
 assert.equal(prompts.length,1,'一轮重复宿主事件只发一次智能请求');
 assert.equal(api.getState().intimacy.days[DATE].smart,1);
 assert.equal(meta(c).intimacyRecords.length,1);
 assert.equal(meta(c).pregnancyAttempts.length,1);
 assert.equal(meta(c).pregnancyAttempts[0].conceived,false);
 const firstToken=meta(c).intimacyRecords[0].token;
 assert.equal(meta(c).pregnancyAttempts[0].token,firstToken);

 await finishAuto(c,handlers,flush,'regenerate','乙蓝与小甲发生了关系。');
 const state=api.getState();
 assert.equal(prompts.length,2,'重生成的新正文仍只识别一次');
 assert.equal(state.intimacy.days[DATE].smart,1);
 assert.equal(state.intimacy.days[DATE].count,1,'当前楼层不与已替换旧页重复显示');
 assert.equal(meta(c).intimacyRecords.length,2,'两份正文各留一个 token，只有当前 token 可见');
 assert.equal(meta(c).pregnancyAttempts.length,2,'两次属于当前双方的正文各判一次');
 assert.deepEqual(meta(c).pregnancyAttempts.map(x=>x.conceived),[false,false]);
 assert.equal(meta(c).pregnancyAttempts[1].token,meta(c).intimacyRecords[1].token);
 assert.notEqual(meta(c).intimacyRecords[1].token,firstToken);
 assert.equal(api.tryPregnancy().reason,'negative');
});

test('logic-cross-0141b3 自动智能重生成到配角正文：不新增或错归亲密记录和判孕',async t=>{
 const {api,mk,go,prompts,handlers,flush}=await host(t);
 const c=mk('auto-regenerate-side');go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true,weatherEnabled:false});
 api.updateCycle(cycle('auto-regenerate-side-seed',0));
 await finishAuto(c,handlers,flush,'normal','他们进行了插入式性交。');
 assert.equal(prompts.length,1);assert.equal(api.getState().intimacy.days[DATE].smart,1);
 const firstRecord=structuredClone(meta(c).intimacyRecords[0]),firstAttempt=structuredClone(meta(c).pregnancyAttempts[0]);
 assert.equal(firstAttempt.token,firstRecord.token);

 await finishAuto(c,handlers,flush,'regenerate','丙青与丁紫棠一夜缠绵。');
 const state=api.getState();
 assert.equal(prompts.length,2,'配角重生成正文识别一次');
 assert.deepEqual({days:state.intimacy.days,recordCount:meta(c).intimacyRecords.length,
  attemptCount:meta(c).pregnancyAttempts.length,attempts:meta(c).pregnancyAttempts.map(x=>x.conceived),testReason:api.tryPregnancy().reason},
 {days:{[DATE]:{story:0,smart:1,manual:0,count:1}},recordCount:2,attemptCount:2,attempts:[firstAttempt.conceived,firstAttempt.conceived],testReason:'negative'},
 '智能独占直接信任模型 happened/conceptionOpportunity，不再用本地配角名正则否决');
 assert.notEqual(meta(c).intimacyRecords[1].token,firstRecord.token);assert.notEqual(meta(c).pregnancyAttempts[1].token,firstAttempt.token);
 assert.equal(meta(c).pregnancyAttempts[1].token,meta(c).intimacyRecords[1].token);
});

test('logic-cross-0141b3 角色判孕留下的旧记录不得跨玩家人设，切回原人设恢复',async t=>{
 const {api,mk,go,say,persona}=await host(t);
 const c=mk('persona-legacy');go(c);
 api.updateSettings({advancedMode:true,personaSharing:false,weatherEnabled:false});
 api.updateCycle({enabled:false,pregnancy:{enabled:false,mode:'fixed',probability:0}});
 api.selectCycleOwner('character');api.updateCycle(cycle('character-seed',0));
 const ready=api.getState();
 assert.equal(ready.cycleProfiles.user.cycle.enabled,false);
 assert.equal(ready.cycleProfiles.character.cycle.pregnancy.enabled,true);
 assert.equal(ready.cycleProfiles.character.cycle.pregnancy.probability,0);
 let state=say(c,'我们做了爱。',true);
 assert.equal(state.intimacy.days[DATE].story,1);
 assert.equal(meta(c).intimacyRecords.length,1);
 assert.equal(meta(c).intimacyRecords[0].persona,'alice');
 assert.equal((meta(c).pregnancyAttempts ?? []).length,0,'只有角色档案判孕');
 const character=meta(c).characterCycleProfiles[CARD];
 assert.equal(character.pregnancyAttempts.length,1);
 assert.equal(character.pregnancyAttempts[0].conceived,false);
 assert.equal(character.pregnancyAttempts[0].token,meta(c).intimacyRecords[0].token);
 const saved=structuredClone(character.pregnancyAttempts);
 state=persona('bob','小柏');
 assert.deepEqual(state.intimacy.days,{},'Bob 不能从角色判孕记录看到 Alice 的亲密');
 assert.deepEqual(character.pregnancyAttempts,saved,'切换人设不删除原判定');
 state=persona('alice','小甲');
 assert.equal(state.intimacy.days[DATE].story,1,'切回 Alice 恢复');
 assert.equal(state.intimacy.days[DATE].count,1,'旧判定与原记录不能重复计数');
 assert.deepEqual(character.pregnancyAttempts,saved);
});

for(const sharedFirst of [false,true]) {
 const direction=sharedFirst?'共享到本地':'本地到共享';
 test(`logic-cross-0141b3 ${direction}已有不同 seed：同一天同概率不重掷，更高概率仍生效`,async t=>{
  const {api,mk,go,say,shared}=await host(t);
  const id=sharedFirst?'seed-shared-local':'seed-local-shared',c=mk(id),{negative,positive}=opposingSeeds(id);
  const localSeed=sharedFirst?positive:negative,sharedSeed=sharedFirst?negative:positive;
  assert.ok(legacyRoll(negative,id)>=0.5 && legacyRoll(positive,id)<0.5,'旧算法下先阴后阳的夹具');
  go(c);api.updateSettings({personaSharing:false,weatherEnabled:false});
  api.updateCycle(cycle(localSeed,0.5));
  api.updateSettings({personaSharing:true});api.updateCycle(cycle(sharedSeed,0.5));
  assert.equal(meta(c).cycle.seed,localSeed);assert.equal(shared.ruchang.personas.alice.seed,sharedSeed);
  assert.notEqual(localSeed,sharedSeed,'两份周期在第一次判定前都已经存在');
  api.updateSettings({personaSharing:sharedFirst});
  assert.equal(api.getState().cycle.seed,negative);
  let state=say(c,'我们做了爱。',true);
  assert.equal(meta(c).pregnancyAttempts.length,1);
  assert.equal(meta(c).pregnancyAttempts[0].conceived,false,'第一个 seed 在 50% 时为阴性');
  assert.equal(state.cycle.pregnancy.conceivedDate,null);
  assert.equal(api.tryPregnancy().reason,'negative');
  api.updateSettings({personaSharing:!sharedFirst});
  assert.equal(api.getState().cycle.seed,positive,'切到旧算法会阳性的另一份周期');
  assert.equal(api.getState().cycle.pregnancy.probability,0.5);
  state=say(c,'我们发生了关系。',true);
  assert.equal(state.intimacy.days[DATE].story,2);
  const sameProbability={attempts:meta(c).pregnancyAttempts.map(a=>a.conceived),conceivedDate:state.cycle.pregnancy.conceivedDate,
   testReason:api.tryPregnancy().reason};
  api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:true,mode:'fixed',probability:1}});
  api.addIntimacy(DATE);state=api.getState();
  const higherProbability={attempts:meta(c).pregnancyAttempts.map(a=>a.conceived),conceivedDate:state.cycle.pregnancy.conceivedDate,
   manual:state.intimacy.days[DATE].manual};
  assert.deepEqual({sameProbability,higherProbability},{
   sameProbability:{attempts:[false,false],conceivedDate:null,testReason:'negative'},
   higherProbability:{attempts:[false,false,true],conceivedDate:DATE,manual:1}},
  '同日同人同聊天同概率沿用原数，更高概率仍按同一个数生效');
  api.updateSettings({personaSharing:sharedFirst});
  assert.equal(api.getState().cycle.pregnancy.conceivedDate,DATE,'切回也保留同一聊天的结果');
 });
}

for(const globalOff of [true,false]) {
 const label=globalOff?'全局周期关闭':'玩家周期档案关闭';
 test(`logic-cross-0141b3 ${label}仍记亲密、不判孕，重新开启不追判`,async t=>{
  const {api,mk,go,say}=await host(t);
  const c=mk(globalOff?'global-cycle-off':'profile-cycle-off');go(c);
  api.updateSettings({cycleEnabled:!globalOff,weatherEnabled:false});
  api.updateCycle(cycle('disabled-cycle',1,globalOff));
  const ready=api.getState();
  if(globalOff){assert.equal(ready.settings.cycleEnabled,false);assert.equal(ready.cycle.enabled,true);}
  else {assert.equal(ready.settings.cycleEnabled,true);assert.equal(ready.cycle.enabled,false);}
  let state=say(c,'我们做了爱。',true);
  assert.equal(state.intimacy.days[DATE].story,1);
  assert.equal(meta(c).intimacyRecords.length,1);
  assert.deepEqual(meta(c).pregnancyAttempts ?? [],[]);
  assert.equal(api.tryPregnancy().reason,'disabled');
  if(globalOff)api.updateSettings({cycleEnabled:true});else api.updateCycle({enabled:true});
  state=api.getState();
  assert.equal(state.intimacy.days[DATE].story,1);
  assert.deepEqual(meta(c).pregnancyAttempts ?? [],[],'打开周期不补判旧记录');
  assert.equal(state.cycle.pregnancy.conceivedDate,null);
  assert.equal(api.tryPregnancy().reason,'unjudged');
 });
}

test('logic-cross-0141b3 关闭记录时本地仍判孕但不显示，智能请求不问也不收亲密字段',async t=>{
 const {api,mk,go,say,prompts}=await host(t);
 const c=mk('record-off');go(c);
 api.updateSettings({intimacyRecord:false,cycleEnabled:true,smartEnabled:true,smartAutoEnabled:false,weatherEnabled:false});
 api.updateCycle(cycle());
 let state=say(c,'我们做了爱。',true);
 assert.equal(state.intimacy.enabled,false);assert.deepEqual(state.intimacy.days,{});
 assert.deepEqual(meta(c).intimacyRecords ?? [],[]);
 assert.equal(meta(c).pregnancyAttempts.length,1);
 assert.equal(meta(c).pregnancyAttempts[0].unrecorded,true);
 assert.equal(meta(c).pregnancyAttempts[0].conceived,true,'仅本地判孕成功');
 assert.equal(state.cycle.pregnancy.conceivedDate,DATE);
 const result=await api.recognizeOnce();
 assert.equal(prompts.length,1);assert.doesNotMatch(prompts[0],/intimacy/,'关闭记录不向模型询问亲密字段');
 assert.equal(Object.hasOwn(result,'intimacy'),false,'模型桩即使多返回也不接收');
 assert.equal(Object.hasOwn(meta(c).smart.at(-1),'intimacy'),false);
 assert.equal(meta(c).pregnancyAttempts.length,1,'智能识别不另判一次');
 api.updateSettings({intimacyRecord:true});state=api.getState();
 assert.deepEqual(state.intimacy.days,{},'重新打开也不显示关闭期间的记录');
 assert.deepEqual(meta(c).intimacyRecords ?? [],[]);
 assert.equal(state.cycle.pregnancy.conceivedDate,DATE,'已有的本地判孕结果保留');
});
