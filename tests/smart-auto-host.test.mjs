import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messagesHash} from '../timeline.js';

test('自动智能识别：每轮有效角色回复一次，串行排队，边界与失败安全',async()=>{
 const handlers={},listeners={},shared={},notices=[];let active,requestHandler=null,started=0,activeRequests=0,maxActive=0;
 const defaultRequest=async({prompt})=>{started++;activeRequests++;maxActive=Math.max(maxActive,activeRequests);try{return JSON.stringify({storyDate:'2026-05-22',events:[]});}finally{activeRequests--;}};
 const mk=(id,chat,extra={})=>{
  const ctx={chatId:id,characterId:0,groupId:null,characters:[{name:'阿舟',avatar:'card.png'}],name1:'小满',name2:'阿舟',chat,chatMetadata:{},extensionSettings:shared,
   mainApi:'openai',
   eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated',WORLD_INFO_ACTIVATED:'world'},
   eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},
   saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},
   generateRaw:opts=>requestHandler?requestHandler(opts):defaultRequest(opts),...extra};
  return ctx;
 };
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.window={addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener(){}};
 globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};globalThis.location={reload(){}};
 globalThis.toastr={info:(...x)=>notices.push(['info',...x]),warning:(...x)=>notices.push(['warning',...x]),error:(...x)=>notices.push(['error',...x])};
 const a=mk('smart-a',[{mes:'旧回复',is_user:false}]);active=a;
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__smartAutoApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.43-beta.2'`,`'${new URL('../'+name+'?v=0.1.43-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__smartAutoApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const autoOn=()=>api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,smartProfileId:'',smartModels:{}});
 const reset=async id=>{active=mk(id,[{mes:'旧回复',is_user:false}]);handlers.chat();started=0;activeRequests=0;maxActive=0;notices.length=0;requestHandler=null;};
 const smartSaved=()=>active.chatMetadata.ruchang?.smart||[];
 autoOn();

 // 1. Non-streaming order: received before ended. Duplicate events stay one request.
 await reset('normal-a');
 handlers.generating('normal',{},false);
 active.chat.push({mes:'今天是 2026-05-22 的新回复',is_user:false});
 handlers.received(1,'normal');handlers.received(1,'normal');handlers.rendered(1);handlers.ended(active.chat.length);handlers.ended(active.chat.length);
 await flush();
 assert.equal(started,1);assert.equal(activeRequests,0);assert.equal(smartSaved().length,1);
 assert.equal(api.getState().storyDate,'2026-05-22');

 // 2. Streaming order: ended before received; message may land between them.
 await reset('stream-a');
 handlers.generating('normal',{},false);
 handlers.ended(active.chat.length);
 active.chat.push({mes:'流式完成的新回复',is_user:false});
 handlers.received(1,'normal');handlers.rendered(1);
 await flush();
 assert.equal(started,1);assert.equal(smartSaved().length,1);

 // 3. Regenerate, swipe and continue each get one request for the new body.
 await reset('regen-a');
 handlers.generating('regenerate',{},false);
 active.chat[0].mes='重生成后的回复';
 handlers.received(0,'regenerate');handlers.rendered(0);handlers.ended(1);
 await flush();
 assert.equal(started,1);
 await reset('swipe-a');
 active.chat[0]={mes:'旧划',is_user:false,swipe_id:0,swipes:['旧划']};
 handlers.generating('swipe',{},false);
 active.chat[0]={mes:'新划回复',is_user:false,swipe_id:1,swipes:['旧划','新划回复']};
 handlers.received(0,'swipe');handlers.rendered(0);handlers.ended(1);
 await flush();
 assert.equal(started,1);
 // 已生成但没有有效结果的候选页：没有生成上下文时也应自动补一次。
 await reset('swipe-browse');
 active.chat[0]={mes:'已有划',is_user:false,swipe_id:1,swipes:['旧','已有划']};
 handlers.swiped();handlers.swiped(0);handlers.rendered(0);await flush();assert.equal(started,1);
 assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(smartSaved().length,1);
 // A completed swipe event during an active swipe generation also triggers once.
 await reset('swipe-event');
 handlers.generating('swipe',{},false);
 active.chat[0]={mes:'仅划动事件的新回复',is_user:false,swipe_id:1,swipes:['旧回复','仅划动事件的新回复']};
 handlers.swiped(0);handlers.swiped(0);await flush();assert.equal(started,1);
 // 页号、正文、候选数组并不总是同时落地。中间态不提交，也不消费本轮。
 for(const order of ['body-first','page-first','reserved-slot','late-array']){
  await reset('swipe-'+order);autoOn();
  const m=active.chat[0]={mes:'甲页',is_user:false,swipe_id:order==='reserved-slot'?1:0,swipes:['甲页']};
  let sent='';requestHandler=async({prompt})=>{started++;sent=prompt;return '{"events":[]}';};
  handlers.generating('swipe',{},false);
  if(order==='body-first'){
   m.mes='乙页';m.swipes.push(m.mes);handlers.received(0,'swipe');handlers.ended(1);
  }else{
   m.swipe_id=1;if(order==='late-array'||order==='reserved-slot')m.mes='乙页';
   handlers.swiped(0);handlers.rendered(0,'swipe');
  }
  await flush();assert.equal(started,0,order+' 半成品不能外发');
  m.swipe_id=1;m.mes='乙页';m.swipes[1]=m.mes;
  if(order==='late-array')handlers.ended(1);
  else {handlers.swiped(0);handlers.received(0,'swipe');handlers.rendered(0,'swipe');handlers.ended(1);}
  await flush();assert.equal(started,1,order);assert.match(sent,/乙页/);assert.doesNotMatch(sent,/甲页/);
  assert.equal(smartSaved()[0].prefix,messagesHash(active.chat));assert.equal(api.getState().smartStatus.kind,'ok');
 }
 await reset('swipe-change-while-unsettled');autoOn();
 active.chat[0]={mes:'甲页',is_user:false,swipe_id:0,swipes:['甲页']};handlers.generating('swipe',{},false);
 active.chat[0].mes='乙页';handlers.received(0,'swipe');handlers.ended(1);await flush();
 let selectedPrompt='';requestHandler=async({prompt})=>{started++;selectedPrompt=prompt;return '{"events":[]}';};
 active.chat[0]={mes:'另一个候选',is_user:false,swipe_id:1,swipes:['甲页','另一个候选']};handlers.swiped(0);await flush();
 assert.equal(started,1,'只对明确切到的另一完整候选发起补识别');
 assert.match(selectedPrompt,/另一个候选/);assert.doesNotMatch(selectedPrompt,/甲页|乙页/);

 // 同楼只投影当前页。旧页的成功和迟到的作废都不能决定其他页的状态。
 await reset('current-page-only');autoOn();
 const page=active.chat[0]={mes:'A正文',is_user:false,send_date:'stamp',swipe_id:0,swipes:['A正文']};
 await api.recognizeOnce();assert.equal(api.getState().smartStatus.kind,'ok');
 const show=i=>{page.mes=page.swipes[i];page.swipe_id=i;handlers.swiped(0);};
 const current=()=>{const snapshot=api.getState();assert.equal(snapshot.smartStatus.position,0);assert.equal(api.smartStatusAt(1,snapshot),null);return snapshot.smartStatus;};
 let releaseB;requestHandler=()=>{started++;return new Promise(resolve=>{releaseB=resolve;});};
 handlers.generating('swipe',{},false);page.swipes.push('B正文');show(1);handlers.ended(1);await flush();
 assert.equal(current().kind,'pending');assert.equal(active.chatMetadata.ruchang.smartRecent.length,1,'等待不写存档');
 show(0);assert.equal(current().kind,'ok');releaseB('{"events":[]}');await flush();
 assert.equal(current().kind,'ok','B失效不覆盖A');assert.equal(started,2,'回到有结果的 A 不额外发');
 requestHandler=async({prompt})=>{started++;assert.match(prompt,/B正文/);throw new Error('timeout');};
 show(1);assert.equal(current().kind,'stale');assert.equal(current().reason,'swipe');assert.equal(current().rows,undefined);
 await flush();assert.equal(current().kind,'failed');assert.equal(started,3,'回到未识别的 B 自动补识别');
 handlers.swiped(0);handlers.updated(0);await flush();await flush();assert.equal(started,3,'失败不重试，重复通知也不重发');
 show(0);await flush();assert.equal(current().kind,'ok');assert.equal(started,3);
 requestHandler=null;page.swipes.push('C正文');show(2);assert.equal(current().reason,'unmatched');assert.equal(current().rows,undefined);
 await flush();assert.equal(current().kind,'ok');assert.equal(started,4);
 show(0);await flush();assert.equal(current().kind,'ok');show(2);await flush();assert.equal(current().kind,'ok');assert.equal(started,4);
 page.swipes.push('C正文');show(3);assert.equal(current().kind,'stale','不同页即使正文相同也不借用成功');
 show(2);page.mes='修改后的C';handlers.edited();assert.equal(current().kind,'stale');assert.equal(current().rows,undefined);
 show(2);await flush();assert.equal(current().kind,'ok');assert.equal(started,4,'快速切回原页不再发送已离开的版本');
 // 旧版同楼一成功、一作废：没有页标识时按实际存下的前缀判定，不迁移也不展示其他页的数据。
 const data=active.chatMetadata.ruchang;data.smartRecent=data.smartRecent.slice(0,2).map(({target,prefix,...row})=>row);
 data.smart=data.smart.map(({binding,...old})=>old);
 const preserved=JSON.stringify(data.smartRecent);show(1);assert.equal(current().kind,'stale');show(0);assert.equal(current().kind,'ok');
 assert.equal(current().rows,undefined);assert.equal(JSON.stringify(data.smartRecent),preserved);assert.equal(started,4);
 await reset('failed-selection');autoOn();
 const reply=active.chat[0]={mes:'原内容',swipe_id:0,swipes:['原内容','选中的内容'],is_user:false};handlers.chat();
 let failSelection;requestHandler=()=>{started++;return new Promise((resolve,reject)=>{failSelection=()=>reject(new Error('timeout'));});};
 const selectPage=n=>{reply.swipe_id=n;reply.mes=reply.swipes[n];handlers.swiped(0);};
 selectPage(1);await flush();assert.equal(started,1);
 selectPage(0);selectPage(1);failSelection();await flush();await flush();
 assert.equal(started,1,'在途切回同页后失败，不允许定时器再发送');assert.equal(api.getState().smartStatus.kind,'failed');
 requestHandler=null;selectPage(0);await flush();selectPage(1);await flush();
 assert.equal(started,3,'失败后主动重新选中无有效结果的候选是一次新切页');
 assert.equal(api.getState().smartStatus.kind,'ok');
 await reset('continue-a');
 handlers.generating('continue',{},false);
 active.chat[0].mes='已有开头续写完成';
 handlers.received(0,'continue');handlers.rendered(0);handlers.ended(1);
 await flush();
 assert.equal(started,1);
 // Fallback reply event without a generation start still works only for a freshly appended kept character body.
 await reset('fallback-a');
 active.chat.push({mes:'直接到达的新回复',is_user:false});
 handlers.received(1,'normal');await flush();assert.equal(started,1);

 // 4. No auto trigger for opening/redraw/history/user/first/quiet/impersonate/dryRun/empty/placeholder/system/tool/stopped.
 await reset('none-a');
 active.chat.push({mes:'历史角色楼',is_user:false});
 handlers.chat();handlers.rendered(1);handlers.userrendered(1);handlers.received(1,'quiet');await flush();assert.equal(started,0);
 for(const type of ['quiet','first_message','impersonate']){
  await reset('quiet-'+type);
  handlers.generating(type,{},false);
  active.chat.push({mes:'不应识别的回复 '+type,is_user:false});
  handlers.received(1,type);handlers.rendered(1);handlers.ended(active.chat.length);await flush();
  assert.equal(started,0,type);
 }
 await reset('dryrun-a');
 handlers.generating('normal',{},true);
 active.chat.push({mes:'试算回复',is_user:false});
 handlers.received(1,'normal');handlers.rendered(1);handlers.ended(2);await flush();assert.equal(started,0);
 await reset('user-a');
 handlers.generating('normal',{},false);
 active.chat.push({mes:'用户消息',is_user:true});
 handlers.sent(1);handlers.received(1,'normal');await flush();assert.equal(started,0);
 const badBodies=[{mes:'',is_user:false},{mes:'   ',is_user:false},{mes:'…',is_user:false},{mes:'...',is_user:false},{mes:'系统楼',is_user:false,is_system:true},{mes:'工具楼',is_user:false,extra:{type:'tool'}},{mes:'占位楼',is_user:false,extra:{placeholder:true}},{mes:'工具角色',is_user:false,role:'tool'}];
 for(let i=0;i<badBodies.length;i++){
  await reset('bad-'+i);
  handlers.generating('normal',{},false);
  active.chat.push(badBodies[i]);
  handlers.received(1,'normal');handlers.rendered(1);handlers.ended(2);await flush();
  assert.equal(started,0,'bad body '+i);
 }
 await reset('stopped-a');
 handlers.generating('normal',{},false);
 active.chat.push({mes:'被停止的回复',is_user:false});
 handlers.stopped(2);handlers.received(1,'normal');handlers.ended(2);await flush();assert.equal(started,0);
 // Real SillyTavern stop order: ended -> stopped -> received -> rendered must send nothing.
 await reset('stopped-real');
 handlers.generating('normal',{},false);
 active.chat.push({mes:'流式回复到一半',is_user:false});
 handlers.ended(active.chat.length);
 handlers.stopped();
 handlers.received(1,'normal');
 handlers.rendered(1,'normal');
 await flush();
 assert.equal(started,0);assert.equal(smartSaved().length,0);
 // 异步监听器在 ended 与 stopped 之间让出微任务时，不能把未完成的正文送出去。
 await reset('stopped-after-microtask');autoOn();
 handlers.generating('normal',{},false);
 active.chat.push({mes:'被中断的流式内容',is_user:false});
 handlers.ended(active.chat.length);await Promise.resolve();handlers.stopped();await flush();
 assert.equal(started,0);assert.equal(smartSaved().length,0);
 // 生成没有产出时不发送；随后实际切到另一条有正文且没有识别结果的候选才发送。
 await reset('ended-browse');
 active.chat[0]={mes:'旧回复A',is_user:false,swipe_id:0,swipes:['旧回复A','旧回复B']};
 handlers.generating('normal',{},false);
 handlers.ended(active.chat.length);
 await flush();
 assert.equal(started,0);
 active.chat[0].mes='旧回复B';active.chat[0].swipe_id=1;
 handlers.swiped(0);handlers.rendered(0);
 await flush();
 assert.equal(started,1);assert.equal(smartSaved().length,1);

 // 5. Legacy/manual-only settings and plugin disabled never auto-send.
 await reset('legacy-a');
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
 handlers.generating('normal',{},false);active.chat.push({mes:'旧档回复',is_user:false});handlers.received(1,'normal');handlers.ended(2);await flush();assert.equal(started,0);
 active.chat.push({mes:'旧档直接事件',is_user:false});handlers.received(2,'normal');await flush();assert.equal(started,0);
 await reset('disabled-a');
 api.updateSettings({enabled:false,smartEnabled:true,smartAutoEnabled:true});
 handlers.generating('normal',{},false);active.chat.push({mes:'停用插件回复',is_user:false});handlers.received(1,'normal');handlers.ended(2);await flush();assert.equal(started,0);
 autoOn();

 // 6.5 The first normal run may receive only a bounded local opening-time constraint, never greeting prose or extra messages.
 await reset('opening-time');active.chat=[{mes:'2030年春，合成开场。',is_user:false},{mes:'继续。',is_user:true}];handlers.chat();
 const openingPrompts=[];requestHandler=async({prompt})=>{started++;openingPrompts.push(prompt);return JSON.stringify({storyDate:'2030-03-14',dateEvidence:{kind:'month_day',value:'3月14日'},events:[]});};
 handlers.generating('normal',{},false);active.chat.push({mes:'3月14日，钟声响起。',is_user:false});handlers.received(2,'normal');handlers.rendered(2);handlers.ended(3);await flush();
 assert.equal(started,1);assert.equal(api.getState().storyDate,'2030-03-14');assert.equal(api.getState().dateEstimated,false);
 assert.doesNotMatch(openingPrompts[0],/2030年春，合成开场/);assert.match(openingPrompts[0],/开场时间约束/);assert.match(openingPrompts[0],/"kind":"year"/);assert.match(openingPrompts[0],/3月14日/);
 await reset('opening-none');active.chat=[{mes:'合成开场没有时间。',is_user:false},{mes:'继续。',is_user:true}];handlers.chat();
 requestHandler=async({prompt})=>{started++;openingPrompts.push(prompt);return JSON.stringify({storyDate:'2031-09-01',events:[]});};
 handlers.generating('normal',{},false);active.chat.push({mes:'众人走进礼堂。',is_user:false});handlers.received(2,'normal');handlers.rendered(2);handlers.ended(3);await flush();
 assert.equal(started,1);assert.notEqual(api.getState().storyDate,'2031-09-01');assert.equal(api.getState().dateEstimated,true);assert.doesNotMatch(openingPrompts.at(-1),/开场时间约束|合成开场没有时间/);
 await reset('opening-current');active.chat=[{mes:'2031年春，当前轮开场。',is_user:false}];handlers.chat();
 requestHandler=async({prompt})=>{started++;openingPrompts.push(prompt);return JSON.stringify({storyDate:null,events:[]});};
 handlers.generating('normal',{},false);active.chat.push({mes:'连续开场回复。',is_user:false});handlers.received(1,'normal');handlers.rendered(1);handlers.ended(2);await flush();
 assert.equal(started,1);assert.equal((openingPrompts.at(-1).match(/2031年春，当前轮开场/g)||[]).length,1);assert.doesNotMatch(openingPrompts.at(-1),/开场时间约束/);
 autoOn();

 // 6. Failure gives a short generic visible notice without prompt or credentials.
 await reset('fail-a');
 requestHandler=async()=>{started++;throw new Error('SECRET-TOKEN 不应外泄的请求正文');};
 handlers.generating('normal',{},false);active.chat.push({mes:'失败回复正文',is_user:false});handlers.received(1,'normal');handlers.ended(2);
 await flush();
 assert.equal(started,1);assert.equal(notices.length,1);
 assert.match(notices[0][1],/智能识别失败/);assert.doesNotMatch(JSON.stringify(notices),/SECRET-TOKEN|请求正文|失败回复正文/);
 assert.equal(smartSaved().length,0);
 autoOn();

 // 7. Three valid replies arriving while the first request is in flight run serially,
 // each against the prefix ending at its own floor, in arrival order, without merging rounds.
 await reset('serial-a');
 const pending=[],prompts=[];
 requestHandler=({prompt})=>{
  const requestIndex=started++;
  prompts.push(prompt);
  activeRequests++;maxActive=Math.max(maxActive,activeRequests);
  return new Promise(resolve=>pending.push(()=>{activeRequests--;resolve(JSON.stringify({storyDate:`2026-05-${20+requestIndex}`,events:[]}));}));
 };
 handlers.generating('normal',{},false);
 active.chat.push({mes:'2026-05-20 回复一',is_user:false});
 handlers.received(1,'normal');handlers.rendered(1);await flush();
 assert.equal(started,1);assert.equal(maxActive,1);assert.equal(pending.length,1);
 handlers.generating('normal',{},false);
 active.chat.push({mes:'2026-05-21 回复二',is_user:false});
 handlers.received(2,'normal');handlers.rendered(2);await flush();
 assert.equal(started,1,'second request waits for the first');assert.equal(maxActive,1);
 handlers.generating('normal',{},false);
 active.chat.push({mes:'2026-05-22 回复三',is_user:false});
 handlers.received(3,'normal');handlers.rendered(3);handlers.received(3,'normal');await flush();
 assert.equal(started,1,'third request also waits');assert.equal(maxActive,1);assert.equal(pending.length,1);
 pending.shift()();await flush();
 assert.equal(started,2);assert.equal(maxActive,1);assert.equal(pending.length,1);
 pending.shift()();await flush();
 assert.equal(started,3);assert.equal(maxActive,1);assert.equal(pending.length,1);
 pending.shift()();await flush();
 assert.equal(started,3);assert.equal(maxActive,1);assert.equal(pending.length,0);
 assert.equal(prompts.length,3);
 assert.match(prompts[0],/回复一(?:。)?\s*$/);assert.doesNotMatch(prompts[0],/回复二|回复三/);
 assert.match(prompts[1],/回复二(?:。)?\s*$/);assert.doesNotMatch(prompts[1],/回复三/);
 assert.match(prompts[2],/回复三(?:。)?\s*$/);
 assert.deepEqual(smartSaved().map(entry=>entry.index),[2,3,4]);
 assert.equal(smartSaved()[0].prefix,messagesHash(active.chat.slice(0,2)));
 assert.equal(smartSaved()[1].prefix,messagesHash(active.chat.slice(0,3)));
 assert.equal(smartSaved()[2].prefix,messagesHash(active.chat.slice(0,4)));
 assert.equal(api.getState().storyDate,'2026-05-22');
 // Queued work is discarded when settings are turned off and on again (no old backlog).
 await reset('queued-off');
 const held=[];
 requestHandler=({prompt})=>{started++;return new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-24',events:[]}))));};
 handlers.generating('normal',{},false);active.chat.push({mes:'排队一',is_user:false});handlers.received(1,'normal');handlers.rendered(1);await flush();
 handlers.generating('normal',{},false);active.chat.push({mes:'排队二',is_user:false});handlers.received(2,'normal');handlers.rendered(2);await flush();
 assert.equal(started,1);
 api.updateSettings({smartEnabled:false,smartAutoEnabled:false});autoOn();
 held.shift()();await flush();
 assert.equal(started,1);assert.equal(held.length,0);assert.equal(smartSaved().length,0);
 // A manual date change while a request is in flight invalidates its captured date evidence context.
 await reset('queued-date-lock');
 requestHandler=({prompt})=>{started++;return new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-23',events:[]}))));};
 handlers.generating('normal',{},false);active.chat.push({mes:'2026-05-23 处理中',is_user:false});handlers.received(1,'normal');handlers.rendered(1);await flush();
 assert.equal(started,1);api.setStoryDate('2030-01-02');held.shift()();await flush();assert.equal(smartSaved().length,0);
 // A no-op late memory notification does not invalidate the request or its unrelated fields.
 await reset('queued-memory-refresh');api.updateSettings({readMemoryPlugins:true,weatherEnabled:true,weatherAuto:true});
 requestHandler=()=>{started++;return new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-23',dateEvidence:{kind:'exact',value:'2026-05-23'},events:[{title:'途中确认',date:'2026-05-23',type:'other'}],weatherRegions:[{region:'楼兰',weather:'雪'}],intimacy:{happened:true,protection:'unknown',dream:false}}))));};
 handlers.generating('normal',{},false);active.chat.push({mes:'2026-05-23。楼兰下雪。途中确认，并明确发生了性关系。',is_user:false});handlers.received(1,'normal');handlers.rendered(1);await flush();assert.equal(started,1);
 listeners['st-baibai-book:changed']?.({detail:{chatId:active.chatId,revision:71}});held.shift()();await flush();
 assert.equal(started,1);assert.equal(smartSaved().length,1);assert.equal(smartSaved()[0].storyDate,'2026-05-23');assert.equal(smartSaved()[0].events[0].title,'途中确认');assert.equal(smartSaved()[0].weatherRegions[0].weather,'雪');assert.equal(smartSaved()[0].intimacy.happened,true);
 api.updateSettings({readMemoryPlugins:false,weatherAuto:false});
 // An edit to a queued round's prefix skips that stale round without blocking the earlier valid one.
 await reset('queued-edit');
 requestHandler=({prompt})=>new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-25',events:[]}))));
 started=0;requestHandler=({prompt})=>{started++;return new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-25',events:[]}))));};
 handlers.generating('normal',{},false);active.chat.push({mes:'可保留一',is_user:false});handlers.received(1,'normal');handlers.rendered(1);await flush();
 handlers.generating('normal',{},false);active.chat.push({mes:'将被改写二',is_user:false});handlers.received(2,'normal');handlers.rendered(2);await flush();
 active.chat[2].mes='已经被改写二';handlers.edited(2);handlers.updated(2);
 held.shift()();await flush();
 assert.equal(started,2);assert.equal(held.length,1);
 assert.deepEqual(smartSaved().map(entry=>entry.index),[2]);
 held.shift()();await flush();assert.equal(started,2);
 assert.deepEqual(smartSaved().map(entry=>entry.index),[2,3]);
 assert.equal(smartSaved()[1].prefix,messagesHash(active.chat));

 // 8. Turning off, switching chat or changing connection/text while in flight discards the stale result.
 const inflight=async id=>{
  await reset(id);
  const hold=[];
  requestHandler=()=>{started++;return new Promise(resolve=>hold.push(()=>resolve(JSON.stringify({storyDate:'2026-05-23',events:[]}))));};
  handlers.generating('normal',{},false);
  active.chat.push({mes:'处理中的回复',is_user:false});
  handlers.received(1,'normal');handlers.rendered(1);await flush();
  assert.equal(started,1);return hold[0];
 };
 let finish=await inflight('stale-off');
 api.updateSettings({smartEnabled:false,smartAutoEnabled:false});finish();await flush();
 assert.equal(smartSaved().length,0);
 autoOn();
 finish=await inflight('stale-chat');
 const other=mk('other-chat',[{mes:'别处',is_user:false}]);active=other;handlers.chat();finish();await flush();
 assert.equal(active.chatMetadata.ruchang?.smart,undefined);
 autoOn();
 // An unresolved player target is cancelled with the chat session and cannot be revived on return.
 await reset('player-chat-a');autoOn();
 const playerPrompts=[];let releasePlayer;
 requestHandler=({prompt})=>{started++;playerPrompts.push(prompt);return new Promise(resolve=>{releasePlayer=resolve;});};
 active.chat.push({mes:'我们发生了关系。',is_user:true});handlers.sent(1);
 handlers.generating('normal',{},false);active.chat.push({mes:'第一版回复',is_user:false});handlers.received(2,'normal');handlers.rendered(2);await flush();
 assert.match(playerPrompts[0],/playerIntimacy/);
 const playerChat=active;active=mk('player-chat-b',[{mes:'别处',is_user:false}]);handlers.chat();releasePlayer(JSON.stringify({events:[],playerIntimacy:{happened:true,protection:'no',dream:false}}));await flush();
 active=playerChat;handlers.chat();requestHandler=async({prompt})=>{started++;playerPrompts.push(prompt);return JSON.stringify({events:[]});};
 handlers.generating('regenerate',{},false);active.chat.at(-1).mes='返回后替换';handlers.received(2,'regenerate');handlers.rendered(2);await flush();
 assert.equal(playerPrompts.length,2);assert.doesNotMatch(playerPrompts[1],/playerIntimacy/);
 autoOn();
 finish=await inflight('stale-connection');
 api.updateSettings({smartModels:{'':'changed-model'}});finish();await flush();
 assert.equal(smartSaved().length,0);
 autoOn();
 finish=await inflight('stale-text');
 active.chat[active.chat.length-1].mes='处理中的回复（已改写）';handlers.edited(1);handlers.updated(1);
 let editedPrompt,completeEdit;requestHandler=({prompt})=>{started++;editedPrompt=prompt;return new Promise(r=>{completeEdit=r;});};
 finish();await flush();
 assert.equal(smartSaved().length,0);
 assert.equal(notices.length,0,'stale results are discarded silently');
 assert.equal(active.chatMetadata.ruchang.smartRecent.at(-1).reason,'edited');
 assert.equal(api.getState().smartStatus.kind,'pending');assert.equal(started,2);assert.match(editedPrompt,/已改写/);
 completeEdit('{"events":[]}');await flush();assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(smartSaved().length,1);
 active.chat[1].mes+='\n\n<StatusPlaceHolderImpl/>';handlers.updated(1);await flush();assert.equal(started,2);

 // An old fold can change the persisted prefix but not the round an in-flight call received.
 await reset('old-fold');autoOn();
 const pendingRound=async()=>{
  let release;
  requestHandler=({prompt})=>{started++;assert.doesNotMatch(prompt,/旧回复/);return new Promise(resolve=>{release=resolve;});};
  active.chat.push({mes:'这轮输入',is_user:true});handlers.sent(active.chat.length-1);
  handlers.generating('normal',{},false);active.chat.push({mes:'这轮角色的正文',is_user:false});
  handlers.received(active.chat.length-1,'normal');handlers.ended(active.chat.length);await flush();
  assert.equal(typeof release,'function');return async(raw='{"storyDate":null,"events":[]}')=>{release(raw);await flush();};
 };
 let answer=await pendingRound();
 active.chat[0].is_system=true;active.chat[0].extra={bbs_hidden:true};
 active.chat.at(-1).swipe_id=0;active.chat.at(-1).swipes=['这轮角色的正文'];
 autoOn();await answer();
 assert.equal(smartSaved().length,1);assert.equal(smartSaved()[0].prefix,messagesHash(active.chat));
 assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(api.smartStatusAt(0).floor,2);
 answer=await pendingRound();await answer('not-json-private');
 assert.equal(api.smartStatusAt(1).kind,'failed');assert.equal(api.smartStatusAt(0).kind,'ok');
 answer=await pendingRound();active.chat.at(-2).mes='改写本轮输入';await answer();
 assert.equal(api.smartStatusAt(2).reason,'prefix');assert.equal(smartSaved().length,1);
 answer=await pendingRound();active.chat.at(-1).swipes=['这轮角色的正文','这轮角色的正文'];active.chat.at(-1).swipe_id=1;await answer();
 assert.equal(api.smartStatusAt(3).reason,'swipe');assert.equal(smartSaved().length,1);
 assert.equal(started,4);assert.doesNotMatch(JSON.stringify([0,1,2,3].map(i=>api.smartStatusAt(i))),/这轮角色|not-json-private|这轮输入/);
 const here=active;active=mk('other-place',[]);handlers.chat();assert.equal(api.smartStatusAt(0),null);
 active=here;handlers.chat();assert.equal(api.smartStatusAt(0).kind,'ok');assert.equal(api.getState().smartStatus.position,3);
 for(const [change,kind,reason] of [
  [c=>{c.chat.at(-1).mes+='<draft>后补的草稿</draft>';},'ok',undefined],
  [c=>{c.chat.at(-1).mes+='\n\n<StatusPlaceHolderImpl/>';},'ok',undefined],
  [c=>{c.chat.at(-1).mes+='\r\n\r\n<StatusPlaceHolderImpl />\r\n';},'ok',undefined],
  [c=>{c.chat.at(-1).mes+='改写了\n\n<StatusPlaceHolderImpl/>';},'stale','edited'],
  [c=>{c.chat.at(-1).mes+='<StatusBar>小雨</StatusBar>\n\n<StatusPlaceHolderImpl/>';},'stale','edited'],
  [c=>{c.chat.at(-1).mes+='<StatusPlaceHolderImpl data="有内容"/>';},'stale','edited'],
  [c=>{c.chat.at(-1).mes='<StatusPlaceHolderImpl/>'+c.chat.at(-1).mes;},'stale','edited'],
  [c=>{c.chat.at(-1).mes+='\n\n<StatusPlaceHolderImpl/>';c.chat.at(-1).swipe_id=1;},'stale','swipe'],
  [c=>{c.chat.at(-1).mes+='\n\n<StatusPlaceHolderImpl/>';c.chat.at(-2).mes='玩家改写';},'stale','prefix'],
  [c=>{c.chat.at(-1).is_system=true;},'stale','hidden'],
  [c=>{c.chat.pop();},'stale','deleted'],
  [c=>{c.chat.at(-1).send_date='another timestamp';},'stale','meta'],
 ]){
  await reset('check-'+kind+'-'+(reason||'body'));autoOn();
  const done=await pendingRound();change(active);await done();
  const status=api.getState().smartStatus;
  assert.equal(status.kind,kind);assert.equal(status.reason,reason);
  assert.equal(smartSaved().length,kind==='ok'?1:0);
  if(kind==='ok')assert.equal(smartSaved()[0].prefix,messagesHash(active.chat));
  assert.equal(started,1);
 }
});
