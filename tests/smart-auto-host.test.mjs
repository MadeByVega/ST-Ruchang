import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messagesHash,fingerprint} from '../timeline.js';

test('自动智能识别：每轮有效角色回复一次，串行排队，边界与失败安全',async()=>{
 const handlers={},listeners={},shared={},notices=[],prePassPrompts=[];let active,requestHandler=null,started=0,activeRequests=0,maxActive=0;
 // 前置轻量识别在本文件之外由 0148 专项测试验证；这里由合成宿主即时答完，避免干扰原有后置识别计数。
 const isPrepass=prompt=>typeof prompt==='string'&&prompt.includes('玩家新消息：\n');
 const defaultRequest=async({prompt})=>{started++;activeRequests++;maxActive=Math.max(maxActive,activeRequests);try{return JSON.stringify({storyDate:'2026-05-22',dateEvidence:{kind:'exact',value:'2026-05-22'},events:[]});}finally{activeRequests--;}};
 const mk=(id,chat,extra={})=>{
  const ctx={chatId:id,characterId:0,groupId:null,characters:[{name:'阿舟',avatar:'card.png'}],name1:'小满',name2:'阿舟',chat,chatMetadata:{},extensionSettings:shared,
   mainApi:'openai',
   eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated',WORLD_INFO_ACTIVATED:'world'},
   eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},
   saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},
   chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
   ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages[0].content,responseLength:body.max_tokens};if(isPrepass(opts.prompt)){prePassPrompts.push(opts.prompt);return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});}return (requestHandler?requestHandler(opts):defaultRequest(opts));}},
   generateRaw:opts=>isPrepass(opts?.prompt)?(prePassPrompts.push(opts.prompt),Promise.resolve(JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]}))):(requestHandler?requestHandler(opts):defaultRequest(opts)),...extra};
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
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(settings,model,type,messages)%7Breturn%20%7Bchat_completion_source%3A%22openai%22%2Cmodel%3Amodel%7C%7C%22mock-model%22%2Cmessages%2Cstream%3Atrue%2Cmax_tokens%3A16%7D%3B%7D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__smartAutoApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.51-beta.3'`,`'${new URL('../'+name+'?v=0.1.51-beta.3',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__smartAutoApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const autoOn=()=>api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,smartProfileId:'',smartModels:{}});
 const reset=async id=>{active=mk(id,[{mes:'旧回复',is_user:false}]);handlers.chat();started=0;activeRequests=0;maxActive=0;notices.length=0;prePassPrompts.length=0;requestHandler=null;};
 const smartSaved=()=>active.chatMetadata.ruchang?.smart||[];
 autoOn();

 // 同轮玩家先有非受孕亲密，角色首次出现明确关系：记录两段，只判角色新进展。
 await reset('intimacy-progress');autoOn();api.setStoryDate('2026-05-22');
 api.updateCycle({enabled:true,anchorDate:'2026-05-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 let pairPrompt='';requestHandler=async({prompt})=>{started++;pairPrompt=prompt;return JSON.stringify({events:[],playerIntimacy:{happened:true,protection:'unknown',dream:false,conceptionOpportunity:false},intimacy:{happened:true,protection:'unknown',dream:false,conceptionOpportunity:true}});};
 active.chat.push({mes:'他的手指在你体内抽送了。',is_user:true,send_date:'player-step'});handlers.sent(1);
 handlers.generating('normal',{},false);active.chat.push({mes:'我们发生了性关系。',is_user:false,send_date:'reply-step'});
 handlers.received(2,'normal');handlers.rendered(2);handlers.ended(3);await flush();
 assert.equal(started,1);assert.match(pairPrompt,/conceptionOpportunity/);
 assert.equal(active.chatMetadata.ruchang.intimacyRecords.length,2);
 assert.equal(active.chatMetadata.ruchang.pregnancyAttempts.length,1);
 assert.equal(active.chatMetadata.ruchang.pregnancyAttempts[0].src,'smart');
 assert.equal(api.getState().cycleProfiles.user.pregnancyNotice.source,'smart');
 assert.deepEqual(active.chatMetadata.ruchang.smartRecent.at(-1).intimacyDetails.map(x=>x.verdict),['recorded-no-opportunity','recorded']);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-05-22');

 // 智能漏答亲密字段时，不再由本地内置规则接手，也不写记录或判孕。
 await reset('intimacy-positive-fallback');autoOn();api.setStoryDate('2026-05-22');
 api.updateCycle({enabled:true,anchorDate:'2026-05-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 requestHandler=async()=>{started++;return JSON.stringify({storyDate:'2026-05-22',dateEvidence:{kind:'exact',value:'2026-05-22'},events:[]});};
 active.chat.push({mes:'玩家回到房间。',is_user:true,send_date:'fallback-player'});handlers.sent(1);
 handlers.generating('normal',{},false);active.chat.push({mes:'我们进行了插入式性交。',is_user:false,send_date:'fallback-reply'});
 handlers.received(2,'normal');handlers.rendered(2);handlers.ended(3);await flush();
 assert.equal(started,1);assert.equal(active.chatMetadata.ruchang.intimacyRecords?.length||0,0);
 assert.equal(active.chatMetadata.ruchang.pregnancyAttempts?.length||0,0);
 assert.equal(api.getState().smartRecent?.at(-1)?.localFallback,undefined);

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
 assert.equal(started,1);assert.notEqual(api.getState().storyDate,'2031-09-01');assert.equal(api.getState().storyDate,null);assert.equal(api.getState().dateEstimated,false);assert.doesNotMatch(openingPrompts.at(-1),/开场时间约束|合成开场没有时间/);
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
  return new Promise(resolve=>pending.push(()=>{activeRequests--;const date=`2026-05-${20+requestIndex}`;resolve(JSON.stringify({storyDate:date,dateEvidence:{kind:'exact',value:date},events:[]}));}));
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
 const serialLog=active.chatMetadata.ruchang.smartRecent;
 for(const old of serialLog.slice(0,2)){
  assert.equal(old.effectiveUnavailable,'later-replies');assert.deepEqual(old.effectiveRows,[]);
  assert.ok(!old.rows.some(row=>['date','region','weather','outdoor','indoor'].includes(row.key)),'不能把后续楼的场景冒充旧楼结果');
 }
 assert.equal(serialLog[2].effectiveUnavailable,undefined,'末楼仍可记录实际场景');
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
 requestHandler=({prompt})=>{started++;return new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-23',events:[{type:'other',title:'保留事件',date:'2026-05-23',evidence:'第一次留下纪念'}]}))));};
 handlers.generating('normal',{},false);active.chat.push({mes:'2026-05-23 处理中。第一次留下纪念。',is_user:false});handlers.received(1,'normal');handlers.rendered(1);await flush();
 assert.equal(started,1);api.setStoryDate('2030-01-02');held.shift()();await flush();assert.equal(smartSaved().length,1);
 assert.equal(smartSaved()[0].storyDate,null);assert.equal(api.getState().storyDate,'2030-01-02');assert.equal(smartSaved()[0].events[0].title,'保留事件');
 // A no-op late memory notification does not invalidate the request or its unrelated fields.
 await reset('queued-memory-refresh');api.updateSettings({readMemoryPlugins:true,weatherEnabled:true,weatherAuto:true});
 requestHandler=()=>{started++;return new Promise(resolve=>held.push(()=>resolve(JSON.stringify({storyDate:'2026-05-23',dateEvidence:{kind:'exact',value:'2026-05-23'},events:[{title:'领证结婚',date:'2026-05-23',type:'other',evidence:'今天两人领证结婚了'}],weatherRegions:[{region:'楼兰',weather:'雪',weatherEvidence:'下雪'}],intimacy:{happened:true,protection:'unknown',dream:false}}))));};
 handlers.generating('normal',{},false);active.chat.push({mes:'2026-05-23。楼兰下雪。今天两人领证结婚了，并明确发生了性关系。',is_user:false});handlers.received(1,'normal');handlers.rendered(1);await flush();assert.equal(started,1);
 listeners['st-baibai-book:changed']?.({detail:{chatId:active.chatId,revision:71}});held.shift()();await flush();
 assert.equal(started,1);assert.equal(smartSaved().length,1);assert.equal(smartSaved()[0].storyDate,'2026-05-23');assert.equal(smartSaved()[0].events[0].title,'领证结婚');assert.equal(smartSaved()[0].weatherRegions[0].weather,'雪');assert.equal(smartSaved()[0].intimacy.happened,true);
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

 assert.equal(api.getState().smartStatus.kind,'ok','成功后补空占位符也不丢结果');
 active.chat[1].mes+='<draft>后补草稿</draft>';handlers.updated(1);await flush();
 assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(started,2);
 // 旧轮变化不影响本轮；本轮改写仍会使旧结果失效。
 await reset('saved-fold');autoOn();
 active.chat.push({mes:'本轮输入',is_user:true,is_system:false},{mes:'本轮回复。第一次折叠后仍在。',is_user:false,send_date:'stamp',swipe_id:0,swipes:['本轮回复。第一次折叠后仍在。','另一页']});
 handlers.chat();
 requestHandler=async()=>{started++;return JSON.stringify({events:[{title:'折叠后仍在',date:'2026-05-22',type:'other',evidence:'第一次折叠后仍在'}]});};
 await api.recognizeOnce();
 const foldedHit=()=>api.getState().events.some(e=>e.title==='折叠后仍在');
 const fold=m=>{m.is_system=true;m.extra={bbs_hidden:true};};
 const snapshotBefore=JSON.stringify(smartSaved());
 fold(active.chat[0]);handlers.chat();await flush();
 assert.equal(api.getState().smartStatus.kind,'ok');assert.ok(api.getState().smartStatus.rows.length);
 assert.equal(foldedHit(),true);assert.equal(JSON.stringify(smartSaved()),snapshotBefore);
 const initial=structuredClone(active.chat);
 for(const change of [m=>{m.mes+='改写';},m=>{m.send_date=12;},m=>{m.is_user=true;},m=>{m.extra.bbs_hidden=false;},m=>{m.extra.bbs_omit=true;},m=>{m.deleted=true;},m=>{m.swipe_id=1;}]){
  change(active.chat[0]);assert.equal(foldedHit(),true);assert.equal(api.getState().smartStatus.kind,'ok');
  active.chat[0]=structuredClone(initial[0]);assert.equal(foldedHit(),true);
 }
 active.chat[1].mes+='改动';assert.equal(foldedHit(),false);assert.equal(api.getState().smartStatus.kind,'stale');
 active.chat[1].mes=initial[1].mes;assert.equal(foldedHit(),true);
 fold(active.chat[1]);assert.equal(foldedHit(),true);active.chat[1]=structuredClone(initial[1]);
 active.chat[2].swipe_id=1;active.chat[2].mes='另一页';handlers.swiped(2);
 active.chat[2].swipe_id=0;active.chat[2].mes='本轮回复。第一次折叠后仍在。';handlers.swiped(2);await flush();
 assert.equal(started,1,'回到折叠前已经成功的页不再计费');
 active.chat[0].is_system=false;active.chat[0].extra={};assert.equal(foldedHit(),true);
 fold(active.chat[0]);await api.recognizeOnce();assert.equal(smartSaved().length,1,'主动重新识别只替换同一结果');
 assert.equal(started,2);
 await reset('relative-fold');autoOn();
 active.chat=[{mes:'2030-01-04。清晨。',is_user:false},{mes:'继续。',is_user:true},{mes:'次日。第一次当轮事件。',is_user:false}];handlers.chat();
 requestHandler=async()=>{started++;return JSON.stringify({storyDate:'2030-01-05',dateEvidence:{kind:'relative',advanced:true,amount:1,unit:'day',value:'次日'},events:[{title:'当轮事件',date:'2030-01-05',type:'other',evidence:'第一次当轮事件'}]});};
 await api.recognizeOnce();assert.equal(smartSaved()[0].storyDate,null,'独占不再以本地 firstDate 开场锚点做相对推进');
 fold(active.chat[0]);handlers.chat();assert.equal(api.getState().storyDate,null);
 active.chat[0]={mes:'2030-02-04。',is_user:false};assert.equal(api.getState().storyDate,'2030-02-04','拒绝相对推进后首屏仍可使用新开场明确日期');
 assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(started,1);
 // 老格式回放：旧插件每两楼移动一次折叠边界。第 46 楼沿用下一轮边界，且只有旧摘要能核对归属。
 await reset('legacy-window');autoOn();
 const sample=i=>({mes:`合成第${i}楼${i%2?'':'。第一次保留纪念。'}`,is_user:!!(i%2),...(i%2?{is_system:false}:{}),send_date:`T${i}`});
 active.chat=Array.from({length:47},(_,i)=>sample(i));handlers.chat();
 for(let floor=46;floor<=58;floor+=2){
  if(floor>46)active.chat.push(sample(floor-1),sample(floor));
  for(let i=0;i<Math.max(32,floor-16);i++)fold(active.chat[i]);
  requestHandler=async()=>{started++;return JSON.stringify({events:[{title:`保留${floor}`,date:'2026-05-22',type:'other',evidence:'第一次保留纪念'}]});};
  await api.recognizeOnce();delete smartSaved().at(-1).roundKey;delete active.chatMetadata.ruchang.smartRecent.at(-1).roundKey;
  const row=active.chatMetadata.ruchang.smartRecent.at(-1),m=active.chat[floor];
  row.target=fingerprint(JSON.stringify([m.mes,m.is_user,0,m.send_date,floor]));
  smartSaved().at(-1).binding=fingerprint(JSON.stringify([row.owner,row.target]));
  if(floor===46)delete smartSaved()[0].binding;
 }
 active.chat.push(sample(59),sample(60),sample(61),sample(62));for(let i=0;i<46;i++)fold(active.chat[i]);
 active.chatMetadata.ruchang=structuredClone(active.chatMetadata.ruchang);
 const legacyBefore=JSON.stringify([smartSaved(),active.chatMetadata.ruchang.smartRecent]);
 handlers.chat();await flush();
 const kept=()=>api.getState().events.filter(e=>e.title.startsWith('保留')).length;
 assert.equal(kept(),7);const savedState=api.getState();
 for(let i=0;i<7;i++){const row=api.smartStatusAt(i,savedState);assert.equal(row.kind,'ok');assert.ok(row.rows.length);}
 assert.equal(started,7);assert.equal(JSON.stringify([smartSaved(),active.chatMetadata.ruchang.smartRecent]),legacyBefore);
 active.chat[30].mes+='真正修改';assert.equal(kept(),6,'已核实绑定的六条可在当前会话按轮复用');
 active.chatMetadata.ruchang=JSON.parse(JSON.stringify(active.chatMetadata.ruchang));assert.equal(kept(),0,'旧档未经核实不能猜测绑定');
 active.chat[30].mes=sample(30).mes;assert.equal(kept(),7);
 active.chat[58].swipe_id=1;assert.equal(kept(),6);assert.equal(api.getState().smartStatus.kind,'stale');
 active.chat[58].swipe_id=0;assert.equal(kept(),7);
 // An old fold can change the persisted prefix but not the round an in-flight call received.
 await reset('old-fold');autoOn();
 const pendingRound=async()=>{
  let release;
  requestHandler=({prompt})=>{started++;assert.doesNotMatch(prompt,/旧回复/);return new Promise(resolve=>{release=resolve;});};
  active.chat.push({mes:'这轮输入',is_user:true});handlers.sent(active.chat.length-1);
  handlers.generating('normal',{},false);active.chat.push({mes:'这轮角色的正文。第一次仍然有效。',is_user:false});
  handlers.received(active.chat.length-1,'normal');handlers.ended(active.chat.length);await flush();
  assert.equal(typeof release,'function');return async(raw='{"storyDate":null,"events":[]}')=>{release(raw);await flush();};
 };
 const early=await pendingRound();active.chat[0].mes='改了上一轮';
 await early(JSON.stringify({events:[{title:'仍然有效',date:'2026-05-23',type:'other',evidence:'第一次仍然有效'}]}));
 assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(started,1);assert.equal(smartSaved()[0].events[0].title,'仍然有效');
 await reset('old-fold-after-edit');autoOn();
 let answer=await pendingRound();
 active.chat[0].is_system=true;active.chat[0].extra={bbs_hidden:true};
 active.chat.at(-1).swipe_id=0;active.chat.at(-1).swipes=['这轮角色的正文。第一次仍然有效。'];
 autoOn();await answer();
 assert.equal(smartSaved().length,1);assert.equal(smartSaved()[0].prefix,messagesHash(active.chat));
 assert.equal(api.getState().smartStatus.kind,'ok');assert.equal(api.smartStatusAt(0).floor,2);
 answer=await pendingRound();await answer('not-json-private');
 assert.equal(api.smartStatusAt(1).kind,'failed');assert.equal(api.smartStatusAt(0).kind,'ok');
 answer=await pendingRound();active.chat.at(-2).mes='改写本轮输入';await answer();
 assert.equal(api.smartStatusAt(2).reason,'prefix');assert.equal(smartSaved().length,1);
 answer=await pendingRound();active.chat.at(-1).swipes=['这轮角色的正文','这轮角色的正文'];active.chat.at(-1).swipe_id=1;await answer();
 assert.equal(api.smartStatusAt(3).reason,'unmatched','未请求过的新候选不能继承旧候选的换页原因');
 active.chat.at(-1).swipe_id=0;assert.equal(api.smartStatusAt(3).reason,'swipe','切回原候选仍保留它自己的作废原因');
 active.chat.at(-1).swipe_id=1;assert.equal(smartSaved().length,1);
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
  assert.equal(status.kind,kind);
  if(reason==='swipe'||reason==='meta'){
   assert.equal(status.reason,'unmatched','当前候选或消息标识不同，不能借用旧回复的作废原因');
   if(reason==='swipe')active.chat.at(-1).swipe_id=0;else delete active.chat.at(-1).send_date;
   assert.equal(api.getState().smartStatus.reason,reason,'回到原回复身份后仍可查看该请求的作废原因');
  }else assert.equal(status.reason,reason);
  assert.equal(smartSaved().length,kind==='ok'?1:0);
  if(kind==='ok')assert.equal(smartSaved()[0].prefix,messagesHash(active.chat));
  assert.equal(started,1);
 }
 // RG_SYNTH
 const rgReply=()=>JSON.stringify({storyDate:'2026-05-23',events:[],playerIntimacy:{happened:false,protection:'unknown',dream:false,conceptionOpportunity:false},intimacy:{happened:false,protection:'unknown',dream:false,conceptionOpportunity:false}});
 const rgOldFinish=new Date('2026-05-22T01:02:03.004Z');
 const rgVersion=JSON.parse(await readFile(new URL('../manifest.json',import.meta.url),'utf8')).version;
 // RG_MAIN
 await reset('rg-main');autoOn();
 api.updateSettings({smartRetryCount:2});
 let rgPrompt='';requestHandler=async({prompt})=>{started++;rgPrompt=prompt;return rgReply();};
 active.chat.push({mes:'玩家本轮发言',is_user:true,send_date:'P-T'});handlers.sent(1);
 handlers.generating('normal',{},false);
 active.chat.push({mes:'',is_user:false,send_date:'SAME-T',gen_finished:rgOldFinish,swipes:['']});
 handlers.received(2,'normal');handlers.rendered(2);handlers.ended(3);await flush();
 assert.equal(started,0);
 // 删旧重建后外部监听器同步前插旧空候选，只发起一次 regenerate 请求。
 handlers.generating('regenerate',{},false);
 const i2=active.chat.length-1;active.chat.pop();handlers.deleted(i2);
 const rgFin=new Date('2026-05-23T04:05:06.789Z');
 const rgB={mes:'角色新正文B',is_user:false,send_date:'SAME-T',gen_finished:rgFin,swipe_id:0,swipes:['角色新正文B']};
 active.chat.push(rgB);
 handlers.received(i2,'regenerate');handlers.rendered(i2,'regenerate');
 rgB.swipes=['',rgB.mes];rgB.swipe_id=1;
 rgB.swipe_info=[{gen_finished:rgOldFinish},{gen_finished:rgFin}];
 assert.equal(rgB.mes,'角色新正文B');assert.equal(rgB.send_date,'SAME-T');assert.equal(rgB.gen_finished,rgFin);
 handlers.rendered(i2,'regenerate');handlers.ended(active.chat.length);handlers.ended(active.chat.length);await flush();
 assert.equal(started,1);
 // 校验主场景结果、当前版次元信息与双方智能判定来源。
 assert.match(rgPrompt,/玩家本轮发言/);assert.match(rgPrompt,/角色新正文B/);
 const stMain=api.getState().smartStatus;
 assert.equal(stMain.kind,'ok');assert.equal(stMain.floor,i2);
 assert.equal(stMain.replyPage,2);assert.equal(stMain.replyCount,2);assert.equal(stMain.replyAt,rgFin.getTime());
 assert.equal(stMain.pluginVersion,rgVersion);
 assert.equal(smartSaved().length,1);assert.equal(active.chatMetadata.ruchang.smartRecent.at(-1).pluginVersion,rgVersion);
 const rgDetails=stMain.intimacyDetails||[];
 assert.ok(rgDetails.some(d=>d.actor==='player'&&d.source==='smart'));
 assert.ok(rgDetails.some(d=>d.actor==='character'&&d.source==='smart'));
 assert.equal(active.chatMetadata.ruchang.intimacyRecords?.length??0,0);
 assert.equal(active.chatMetadata.ruchang.pregnancyAttempts?.length??0,0);
 // 普通下一轮成功，重开聊天后两条日志可回读且无额外请求。
 const n3=active.chat.length;active.chat.push({mes:'下一轮玩家',is_user:true,send_date:'P2'});handlers.sent(n3);
 handlers.generating('normal',{},false);
 active.chat.push({mes:'下一轮角色回复',is_user:false,send_date:'C2',gen_finished:new Date('2026-05-24T00:00:00Z')});
 handlers.received(n3+1,'normal');handlers.rendered(n3+1);handlers.ended(active.chat.length);await flush();
 assert.equal(started,2);assert.equal(smartSaved().length,2);
 const stNext=api.getState().smartStatus;assert.equal(stNext.kind,'ok');assert.equal(stNext.floor,n3+1);
 assert.equal(stNext.replyPage,1);assert.equal(stNext.replyCount,1);
 const rgHere=active;active=mk('rg-main-other',[{mes:'别处',is_user:false}]);handlers.chat();
 active=rgHere;handlers.chat();await flush();
 assert.equal(started,2);
 const logOne=api.smartStatusAt(0),logTwo=api.smartStatusAt(1);
 assert.equal(logOne?.kind,'ok');assert.equal(logOne.replyPage,2);assert.equal(logOne.pluginVersion,rgVersion);
 assert.equal(logTwo?.kind,'ok');assert.equal(logTwo.replyPage,1);
 // RG_MULTI
 await reset('rg-multi');autoOn();
 requestHandler=async({prompt})=>{started++;rgPrompt=prompt;return rgReply();};
 const oldPages=['旧版甲','旧版乙','旧版丙'];
 const oldInfo=[{gen_finished:new Date('2026-05-20T00:00:00Z')},{gen_finished:new Date('2026-05-20T01:00:00Z')},{gen_finished:new Date('2026-05-20T02:00:00Z')}];
 active.chat[0]={mes:'旧版乙',is_user:false,swipe_id:1,swipes:oldPages.slice(),send_date:'M-T',swipe_info:oldInfo.slice(),gen_finished:oldInfo[2].gen_finished};
 handlers.chat();handlers.generating('regenerate',{},false);
 active.chat.pop();handlers.deleted(0);
 const mFin=new Date('2026-05-23T05:06:07.008Z');
 const mB={mes:'多旧版新B',is_user:false,send_date:'M-T',gen_finished:mFin,swipe_id:0};
 active.chat.push(mB);handlers.received(0,'regenerate');
 mB.swipes=[...oldPages,mB.mes];mB.swipe_id=3;mB.swipe_info=[...oldInfo,{gen_finished:mFin}];
 handlers.rendered(0,'regenerate');handlers.ended(1);await flush();
 assert.equal(started,1);assert.match(rgPrompt,/多旧版新B/);
 const mSt=api.getState().smartStatus;assert.equal(mSt.kind,'ok');
 assert.equal(mSt.replyPage,4);assert.equal(mSt.replyCount,4);assert.equal(mSt.replyAt,mFin.getTime());
 // RG_ENDED
 await reset('rg-ended');autoOn();requestHandler=async()=>{started++;return rgReply();};
 handlers.generating('regenerate',{},false);
 active.chat.pop();handlers.deleted(0);
 const eFin=new Date('2026-05-23T06:00:00.000Z');
 active.chat.push({mes:'单页初始化B',is_user:false,send_date:'E-T',gen_finished:eFin,swipe_id:0});
 handlers.received(0,'regenerate');handlers.ended(1);
 active.chat[0].swipes=['单页初始化B'];active.chat[0].swipe_id=0;
 await flush();await flush();
 assert.equal(started,1);
 const eSt=api.getState().smartStatus;assert.equal(eSt.kind,'ok');
 assert.equal(eSt.replyPage,1);assert.equal(eSt.replyCount,1);assert.equal(eSt.replyAt,eFin.getTime());
 // RG_SAME
 await reset('rg-same');autoOn();requestHandler=async()=>{started++;return rgReply();};
 active.chat[0]={mes:'同文',is_user:false,swipe_id:1,swipes:['旧一','同文'],send_date:'S-T',swipe_info:[{gen_finished:new Date('2026-05-20T00:00:00Z')},{gen_finished:new Date('2026-05-20T01:00:00Z')}]};
 handlers.chat();await api.recognizeOnce();
 const sBefore=started,sSaved=smartSaved().length,sLogs=active.chatMetadata.ruchang.smartRecent.length;
 handlers.generating('regenerate',{},false);
 active.chat.pop();handlers.deleted(0);
 const sFin=new Date('2026-05-23T07:00:00.000Z');
 const sB={mes:'同文',is_user:false,send_date:'S-T',gen_finished:sFin,swipe_id:0,swipes:['同文']};
 active.chat.push(sB);handlers.received(0,'regenerate');
 sB.swipes=['旧一','同文'];sB.swipe_id=1;sB.mes='同文';
 handlers.swiped(0);handlers.rendered(0,'regenerate');handlers.ended(1);await flush();await flush();
 assert.equal(started,sBefore);assert.equal(smartSaved().length,sSaved);assert.equal(active.chatMetadata.ruchang.smartRecent.length,sLogs);
 // RG_DELETE
 await reset('rg-delete-pending');autoOn();requestHandler=async()=>{started++;return rgReply();};
 handlers.generating('regenerate',{},false);
 active.chat.pop();handlers.deleted(0);
 const dFin=new Date('2026-05-23T08:00:00.000Z');
 active.chat.push({mes:'删楼重建B',is_user:false,send_date:'D-T',gen_finished:dFin,swipe_id:0});
 handlers.received(0,'regenerate');
 active.chat.pop();handlers.deleted(0);
 active.chat.push({mes:'删楼重建B',is_user:false,send_date:'D-T',gen_finished:dFin,swipe_id:0,swipes:['删楼重建B']});
 handlers.rendered(0,'regenerate');handlers.ended(1);await flush();
 assert.equal(started,0);assert.equal(smartSaved().length,0);
 // RG_STOP
 await reset('rg-stop');autoOn();requestHandler=async()=>{started++;return rgReply();};
 handlers.generating('regenerate',{},false);
 active.chat.pop();handlers.deleted(0);
 active.chat.push({mes:'停止B',is_user:false,send_date:'X-T',gen_finished:new Date('2026-05-23T08:30:00.000Z'),swipe_id:0});
 handlers.received(0,'regenerate');handlers.stopped(1);
 handlers.rendered(0,'regenerate');handlers.ended(1);await flush();
 assert.equal(started,0);assert.equal(smartSaved().length,0);
 // RG_LEGACY
 await reset('rg-legacy');autoOn();requestHandler=async()=>{started++;return rgReply();};
 const lOld=new Date('2026-05-21T00:00:00.000Z'),lCur=new Date('2026-05-23T09:10:11.012Z'),lWrong=new Date('2026-05-22T00:00:00.000Z');
 active.chat[0]={mes:'当前二版B',is_user:false,swipe_id:1,swipes:['旧版甲','当前二版B'],send_date:'L-T',gen_finished:lWrong,swipe_info:[{gen_finished:lOld},{gen_finished:lCur}]};
 handlers.chat();await api.recognizeOnce();
 const lData=active.chatMetadata.ruchang;lData.smart=[];
 const lRow=lData.smartRecent.at(-1);delete lRow.pluginVersion;
 Object.assign(lRow,{kind:'stale',reason:'swipe',pageTarget:'old-page-target',target:'old-target',prefix:'old-prefix'});
 lData.smartRecent=[lRow];
 const lFrozen=JSON.stringify(lData);
 handlers.chat();await flush();
 const lSt=api.getState().smartStatus;
 assert.equal(lSt.kind,'stale');assert.equal(lSt.reason,'unmatched');
 assert.equal(lSt.replyPage,2);assert.equal(lSt.replyCount,2);assert.equal(lSt.replyAt,lCur.getTime());
 assert.equal(Object.hasOwn(lSt,'pluginVersion'),false);
 assert.equal(JSON.stringify(lData),lFrozen);
 assert.equal(started,1);
});
