import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messagesHash} from '../timeline.js';
import {createUpdateReloadGuard} from '../update-reload.js';
import {createUpdateChecker} from '../update-check.js';
import {checkAssembled} from '../request-check.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

test('只读核对完整提示：支持聊天与文本，未知格式不误判',()=>{
 const expected={date:{off:false,actual:'当前剧情日期：2024-08-13。'},cycle:{off:false,actual:'周期：经期'},anniversaries:{off:true,actual:''}};
 const complete={prompt:[{role:'system',content:'前文\n当前剧情日期：2024-08-13。\n周期：经期'}, {role:'user',content:'普通聊天'}]};
 Object.freeze(complete.prompt[0]); Object.freeze(complete.prompt[1]); Object.freeze(complete.prompt); Object.freeze(complete);
 assert.deepEqual(checkAssembled(expected,complete,'openai'),{date:'present',cycle:'present',anniversaries:'off'});
 assert.deepEqual(checkAssembled(expected,{prompt:[{role:'user',content:'当前剧情日期：2024-08-13。'}, {role:'system',content:'周期：经'}]},'openai'),{date:'missing',cycle:'missing',anniversaries:'off'});
 assert.deepEqual(checkAssembled(expected,{input:'当前剧情日期：2024-08-13。\n周期：经期'},'novel'),{date:'present',cycle:'present',anniversaries:'off'});
 assert.deepEqual(checkAssembled(expected,{unexpected:'payload'},'openai'),{date:'unknown',cycle:'unknown',anniversaries:'off'});
 assert.equal(checkAssembled({...expected,date:{off:false,actual:'你好 {{user}}'}},complete,'openai').date,'unknown');
 assert.equal(checkAssembled(expected,complete,'openai',false).date,'unknown');
});

function reloadFixture() {
 const listeners={}, notices=[], timers=[]; let reloads=0, generation=false, busy=false, draft='', editor=false, attachment=false, ownDraft=false, streaming=null;
 const doc={addEventListener:(k,fn)=>listeners[k]=fn,removeEventListener(){},
  querySelector:s=>s==='#send_textarea'?{value:draft}:s==='#file_form_input'?{files:attachment?[1]:[]}:editor?{}:null,querySelectorAll:()=>[]};
 const guard=createUpdateReloadGuard({doc,location:{reload:()=>reloads++},getContext:()=>({streamingProcessor:streaming}),isGenerating:()=>generation,isBusy:()=>busy,hasUnsavedWork:()=>ownDraft,extensionName:'ST-Ruchang',notify:(...m)=>notices.push(m),schedule:f=>timers.push(f)});
 const click=name=>{const button={dataset:{name},querySelector:()=>({}),closest:s=>s==='.extensions_info'?{}:null};listeners.click({isTrusted:true,target:{closest:s=>s==='.btn_update'?button:null}});};
 return {guard,listeners,notices,timers,click,get reloads(){return reloads;},setDraft:v=>draft=v,setGeneration:v=>generation=v,setBusy:v=>busy=v,setEditor:v=>editor=v,setAttachment:v=>attachment=v,setOwnDraft:v=>ownDraft=v,setStreaming:v=>streaming=v};
}
test('仅本人点击本插件单次更新成功时刷新一次',()=>{
 const f=reloadFixture(); f.click('/ST-Ruchang'); f.guard.onUpdate(); f.guard.onUpdate(); assert.equal(f.timers.length,1); f.timers[0](); f.guard.onUpdate(); assert.equal(f.reloads,1);
});
test('批量、其他插件或未知操作不会触发刷新',()=>{
 for(const scenario of ['bulk','other']) {const f=reloadFixture(); if(scenario==='other')f.click('/Other'); f.guard.onUpdate(); assert.equal(f.timers.length,0);assert.equal(f.reloads,0);assert.equal(f.guard.getStatus(),'pending');}
 const f=reloadFixture(); f.listeners.click({isTrusted:true,target:{closest:s=>s==='.extensions_toolbar'?{}:null}}); f.click('/ST-Ruchang'); f.guard.onUpdate(); assert.equal(f.timers.length,0);
});
test('草稿、附件和未保存编辑交给用户确认，稍后不会自动刷新',()=>{
 for(const scenario of ['draft','attachment','editor','ownDraft']) {
  const f=reloadFixture(); f.click('/ST-Ruchang');
  if(scenario==='draft')f.setDraft('未发送'); if(scenario==='editor')f.setEditor(true); if(scenario==='attachment')f.setAttachment(true);if(scenario==='ownDraft')f.setOwnDraft(true);
  f.guard.onUpdate();
  assert.equal(f.notices.at(-1)[0],'confirm'); f.notices.at(-1)[2](); assert.equal(f.guard.getStatus(),'pending');
  f.guard.reloadUpdated(); assert.equal(f.notices.at(-1)[0],'confirm'); assert.equal(f.reloads,0);
  f.notices.at(-1)[1]();assert.equal(f.reloads,1);
 }
});
test('生成和保存结束后才自动刷新，稍后取消所有等待',()=>{
 const f=reloadFixture();f.click('/ST-Ruchang');f.setGeneration(true);f.guard.onUpdate();assert.equal(f.guard.getStatus(),'waiting');assert.equal(f.notices.length,1);
 f.setGeneration(false);f.setStreaming({isFinished:true});f.timers.shift()();assert.equal(f.reloads,0);assert.equal(f.notices.length,1);
 f.setStreaming(null);f.setBusy(true);f.timers.shift()();assert.equal(f.reloads,0);
 f.setBusy(false);f.timers.shift()();assert.equal(f.reloads,0);f.timers.shift()();assert.equal(f.reloads,1);
 const g=reloadFixture();g.click('/ST-Ruchang');g.setGeneration(true);g.guard.onUpdate();g.notices[0][2]();g.setGeneration(false);g.timers.shift()();assert.equal(g.reloads,0);assert.equal(g.guard.getStatus(),'pending');
});
test('只查本插件，重复版本不再提醒，失败静默且旧请求不能恢复提示',async()=>{
 const stored=new Map(), calls=[], notices=[];let status=null, answer={isUpToDate:false,currentBranchName:'main',currentCommitHash:'a'.repeat(40)};
 const storage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)};
 const guard={setAvailable(){if(status==='pending')return false;status='available';return true;},clearAvailable(){if(status==='available')status=null;}};
 const opts={extensionName:'ST-Ruchang',getContext:()=>({getRequestHeaders:()=>({'X-CSRF-Token':'test'})}),isGlobal:()=>false,getUser:()=>'user',storage,guard,notify:x=>notices.push(x),fetcher:async(url,req)=>{calls.push([url,JSON.parse(req.body)]);return {ok:true,json:async()=>answer};}};
 const checker=createUpdateChecker(opts);await checker.check();await checker.check();
 assert.deepEqual(calls[0],['/api/extensions/version',{extensionName:'/ST-Ruchang',global:false}]);assert.deepEqual(notices,['available']);assert.equal(status,'available');
 await createUpdateChecker(opts).check();assert.deepEqual(notices,['available']);
 answer={...answer,currentCommitHash:'b'.repeat(40)};await checker.check();assert.deepEqual(notices,['available','available']);
 let done;const slow=createUpdateChecker({...opts,fetcher:()=>new Promise(r=>done=r)});const pending=slow.check();slow.invalidate();done({ok:true,json:async()=>answer});await pending;assert.equal(status,null);
 const broken=createUpdateChecker({...opts,fetcher:async()=>{throw new Error('offline');}});await broken.check();assert.equal(notices.length,2);
});

test('可用更新检查：账号或版本变化才作废，提醒真正显示后才记已读，忙时等待不丢提醒',async()=>{
 const stored=new Map(), calls=[], notices=[];let user='user-a', answer={isUpToDate:false,currentBranchName:'main',currentCommitHash:'a'.repeat(40)}, status=null;
 const storage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)};
 const guard={setAvailable(){if(status==='pending'||status==='waiting')return false;status='available';return true;},clearAvailable(){if(status==='available')status=null;},getStatus:()=>status};
 const opts={extensionName:'ST-Ruchang',getContext:()=>({getRequestHeaders:()=>({'X-CSRF-Token':'test'})}),isGlobal:()=>false,getUser:()=>user,storage,guard,fetcher:async(url,req)=>{calls.push([url,JSON.parse(req.body)]);return {ok:true,json:async()=>answer};}};
 // notify 返回 deferred Promise：忙时保持等待，不写已读；期间再次检查不重复挂起
 let shownResolve, meta; const pending=createUpdateChecker({...opts,notify:(kind,info)=>{notices.push(kind);meta=info;return new Promise(r=>{shownResolve=r;});}});
 void pending.check(); await new Promise(r=>setTimeout(r,0));
 assert.deepEqual(notices,['available']); assert.equal(status,'available'); assert.equal(stored.size,0,'显示前不写已读');
 assert.equal(meta.isCurrent(),true); assert.equal(meta.onShown(),true); assert.equal(stored.size,1,'真正显示时记已读');
 shownResolve(true); await new Promise(r=>setTimeout(r,0));
 // 同账号/扩展/分支/commit 只提醒一次，包括重新创建 checker（模拟重载）
 const again=[]; await createUpdateChecker({...opts,notify:(kind,info)=>{again.push(kind);info.onShown();return true;}}).check();
 assert.deepEqual(again,[]);
 // 新 commit 才再次提醒；账号切换拒绝旧检查结果且不弹
 answer={...answer,currentCommitHash:'b'.repeat(40)};
 await pending.check(); assert.deepEqual(notices,['available','available']); assert.equal(stored.size,1,'第二次提醒尚未显示，仍未记新已读'); assert.equal(meta.onShown(),true); assert.equal(stored.size,2);
 user='user-b'; const switched=[]; const slow=createUpdateChecker({...opts,notify:(kind,info)=>{switched.push(kind);info.onShown();return true;},fetcher:async()=>({ok:true,json:async()=>{user='user-c';return answer;}})});
 await slow.check(); assert.deepEqual(switched,[],'异步检查期间切账号不弹');
 status=null; user='user-a';
 // 更新已开始（pending/waiting）不再弹，也不响应旧 meta
 status='pending'; const started=[]; await createUpdateChecker({...opts,notify:x=>started.push(x)}).check(); assert.deepEqual(started,[]);
 // 旧请求在 invalidate 后即使返回也不恢复 available；已读/未读状态保留
 let done; const stale=createUpdateChecker({...opts,fetcher:()=>new Promise(r=>done=r),notify:x=>started.push(x)}); status=null;
 const p=stale.check(); stale.invalidate(); assert.equal(status,null); done({ok:true,json:async()=>answer}); await p; assert.equal(status,null); assert.deepEqual(started,[]);
});

test('旧账号迟到回调不清新账号提示，静默换号在检查开始时作废旧提醒',async()=>{
 const stored=new Map(), notices=[], infos=[]; let user='user-a', status=null, fail=false;
 let answer={isUpToDate:false,currentBranchName:'main',currentCommitHash:'d'.repeat(40)};
 const storage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v)};
 const guard={setAvailable(){if(status==='pending'||status==='waiting')return false;status='available';return true;},clearAvailable(){if(status==='available')status=null;},getStatus:()=>status};
 const opts={extensionName:'ST-Ruchang',getContext:()=>({getRequestHeaders:()=>({'X-CSRF-Token':'test'})}),isGlobal:()=>false,getUser:()=>user,storage,guard,
  fetcher:async()=>{if(fail)throw new Error('offline');return {ok:true,json:async()=>answer};}};
 const checker=createUpdateChecker({...opts,notify:(kind,info)=>{notices.push(kind);infos.push(info);return new Promise(()=>{});}});
 await checker.check();
 assert.deepEqual(notices,['available']); assert.equal(status,'available');
 const oldA=infos[0];
 // 静默换号后旧 A 的迟到回调先发现换号：不写已读，也不把旧状态当新提示
 user='user-b'; answer={...answer,currentCommitHash:'e'.repeat(40)};
 await checker.check();
 assert.deepEqual(notices,['available','available'],'静默换号后重新检查并提醒新账号');
 assert.equal(status,'available');
 assert.equal(oldA.isCurrent(),false);
 assert.equal(oldA.onShown(),false);
 assert.equal(status,'available','A 迟到回调不能清掉 B 的新提示');
 assert.equal([...stored.keys()].some(k=>k.includes(encodeURIComponent('user-a'))),false,'A 不能把 B 的提示记成已读');
 assert.equal(infos[1].isCurrent(),true,'B 的新提示保持有效');
 // 新一轮检查开始时发现静默换号：清掉旧账号状态，即使新检查失败也不保留旧提醒
 let seenUser='user-x', state2=null, fail2=false;
 const guard2={setAvailable(){state2='available';return true;},clearAvailable(){if(state2==='available')state2=null;},getStatus:()=>state2};
 const visible=[]; const c2=createUpdateChecker({...opts,getUser:()=>seenUser,guard:guard2,fetcher:async()=>{if(fail2)throw new Error('offline');return {ok:true,json:async()=>answer};},notify:(kind,info)=>{visible.push(info);return true;}});
 await c2.check(); assert.equal(state2,'available'); assert.equal(visible.length,1);
 seenUser='user-y'; fail2=true; const oldMeta=visible[0];
 await c2.check(); assert.equal(state2,null,'静默换号后旧 A 的 available 被清掉'); assert.equal(oldMeta.isCurrent(),false);
});

const POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null };
function spyToastr(){const toasts=[];globalThis.toastr={info:m=>toasts.push(['info',m]),warning:m=>toasts.push(['warning',m])};return toasts;}
test('通知只由当前有效提示的显示动作写已读；过期的按钮不打开管理扩展',async()=>{
 const created=[];
 function installConfirmPopup({failShow=false,failCtor=false}={}){
  class ConfirmPopup{constructor(content,type,input,opts){if(failCtor)throw new Error('构造失败');Object.assign(this,{content,type,input,opts});created.push(this);}show(){if(failShow)return Promise.reject(new Error('失败'));return new Promise(r=>{this.answer=r;});}}
  globalThis.SillyTavern={getContext:()=>({Popup:ConfirmPopup,POPUP_TYPE:{TEXT:1,CONFIRM:2,DISPLAY:4},POPUP_RESULT})};
  return created;
 }
 const tick=()=>new Promise(r=>setTimeout(r,0));
 globalThis.document={createElement:t=>({tagName:t.toUpperCase(),children:[],className:'',textContent:'',appendChild(n){this.children.push(n);return n;}})};
 installConfirmPopup(); const toasts=spyToastr(); let opened=0, saves=0;
 const { notifyUpdate } = await import('../ui.js');
 const mkMeta=over=>({isCurrent:()=>true,onShown:()=>true,onSkipped:()=>{saves++;},openManager:()=>{opened++;return true;},...over});
 try{
  for(const result of [null,undefined,POPUP_RESULT.NEGATIVE,POPUP_RESULT.CANCELLED,false,0,'x',{result:POPUP_RESULT.NEGATIVE}]){
   const r=await notifyUpdate('available',null,null,mkMeta()); assert.equal(r,true);
   created.at(-1).answer(result); await tick(); await tick();
   assert.equal(opened,0,`close ${String(result)} does not open manager`);
  }
  for(const result of [POPUP_RESULT.AFFIRMATIVE,true,'AFFIRMATIVE',{result:POPUP_RESULT.AFFIRMATIVE}]){
   const before=opened; await notifyUpdate('available',null,null,mkMeta()); created.at(-1).answer(result); await tick(); await tick();
   assert.equal(opened,before+1,`affirmative ${String(result)} opens manager only after close`); assert.equal(saves,0);
  }
  // 失效后点击确认：不打开；关闭也不改设置
  let current=true; const staleMeta=mkMeta({isCurrent:()=>current});
  await notifyUpdate('available',null,null,staleMeta); current=false; created.at(-1).answer(POPUP_RESULT.AFFIRMATIVE); await tick(); await tick();
  assert.equal(opened,4,'stale confirm ignored');
  // 无 Popup / 构造或 show 失败 -> 退回原短提示，不打开管理扩展，不卡住
  let r; delete globalThis.SillyTavern; r=await notifyUpdate('available',null,null,mkMeta()); assert.equal(r,true);
  assert.ok(toasts.some(([,m])=>/新版本.*管理扩展.*不会自动安装/.test(m)));
  installConfirmPopup({failCtor:true}); r=await notifyUpdate('available',null,null,mkMeta()); assert.equal(r,true);
  installConfirmPopup({failShow:true}); r=await notifyUpdate('available',null,null,mkMeta()); assert.equal(r,true);
  assert.equal(opened,4);
 } finally { delete globalThis.toastr; delete globalThis.SillyTavern; }
});

test('管理扩展入口缺失/不可用只给简短手动指路，不触达更新按钮或自动安装',async()=>{
 let clicked=0, guessed=0;
 const details={id:'extensions_details',disabled:false,present:false,getAttribute:k=>k==='id'?'extensions_details':null,click(){clicked++;}};
 globalThis.document={getElementById:id=>id==='extensions_details'&&details.present?details:null,querySelector:()=>null,createElement:t=>({tagName:t.toUpperCase(),children:[],className:'',textContent:'',appendChild(n){this.children.push(n);return n;}})};
 const toasts=spyToastr();
 try{
  delete globalThis.SillyTavern;
  const {openExtensionsManager}=await import('../ui.js');
  assert.equal(openExtensionsManager(),false,'入口和按钮都不存在'); assert.equal(clicked,0);
  details.present=true; details.disabled=true;
  assert.equal(openExtensionsManager(),false,'入口禁用不可用'); assert.equal(clicked,0);
  details.disabled=false; assert.equal(openExtensionsManager(),true,'可用原生入口打开'); assert.equal(clicked,1);
  // 宿主没有猜出来的管理函数：只有真实入口缺失时返回 false
  details.present=false;
  globalThis.SillyTavern={getContext:()=>({showExtensionsDetails:()=>{guessed++;}})};
  assert.equal(openExtensionsManager(),false,'不调用猜测的宿主函数'); assert.equal(guessed,0); assert.equal(clicked,1);
 } finally { delete globalThis.toastr; delete globalThis.SillyTavern; }
});

test('manifest 和模块使用同一版本 URL，旧安装目录保持不变',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../manifest.json',import.meta.url),'utf8'));
 const source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 assert.equal(manifest.version,'0.1.51-beta.4'); assert.equal(manifest.hooks.update,'onExtensionUpdate');
 for(const [asset,expected] of [[manifest.js,'index.js'],[manifest.css,'style.css']]) {
  const base=new URL('https://example.test/scripts/extensions/third-party/ST-Ruchang/');
  const url=new URL(asset,base);
  assert.equal(url.pathname,base.pathname+expected); assert.equal(url.search,'?v=0.1.51-beta.4');
  assert.ok((await readFile(new URL('../'+expected,import.meta.url))).length>0);
 }
 for(const name of ['ui','cycle','timeline','storage','smart','custom-connections','pregnancy','date-prompt','update-reload','request-check','update-check','models','memory-source','cycle-schemes']) assert.ok(source.includes(`'./${name}.js?v=0.1.51-beta.4'`));
});

test('剧情日模板始终保留事实，未启用或仅自己看不注入',async()=>{
 const {getDatePromptView}=await import('../date-prompt.js');
 const state={settings:{enabled:true,timeEnabled:true,injectEnabled:true,dateMode:'notice',dateTemplate:''},storyDate:'2028-05-06'};
 assert.equal(getDatePromptView(state,'notice').actual,'当前剧情日期：2028-05-06。');
 assert.equal(getDatePromptView(state,'player').actual,'');
 assert.equal(getDatePromptView({...state,settings:{...state.settings,dateMode:'off'}},'off').actual,'');
 assert.equal(getDatePromptView({...state,storyDate:null},'notice').actual,'');
 for(const key of ['enabled','timeEnabled','injectEnabled']) assert.equal(getDatePromptView({...state,settings:{...state.settings,[key]:false}},'notice').actual,'');
 assert.equal(getDatePromptView({...state,settings:{...state.settings,dateTemplate:'请留意剧情时间'}},'notice').actual,'2028-05-06 请留意剧情时间');
});

test('上游倒序注入与截断顺序：深度1保留最新用户消息和提示',()=>{
 // SillyTavern release openai.js: populationInjectionPrompts splices into
 // newest-first messages then reverses; populateChatHistory budgets newest first.
 function assemble(depth,budget) {
  let messages=[{role:'user',content:'latest'},{role:'assistant',content:'old1'}, {role:'user',content:'old2'}, {role:'assistant',content:'old3'}, {role:'user',content:'old4'}];
  let totalInsertedMessages=0;
  for(let i=0;i<=4;i++) { const roleMessages=i===depth?[{role:'system',content:'ruchang',injected:true}]:[];
   if(roleMessages.length){const injectIdx=i+totalInsertedMessages;messages.splice(injectIdx,0,...roleMessages);totalInsertedMessages+=roleMessages.length;}
  }
  messages=messages.reverse(); return [...messages].reverse().slice(0,budget);
 }
 assert.deepEqual(assemble(1,2).map(m=>m.content),['latest','ruchang']);
 assert.equal(assemble(1,2)[1].role,'system'); assert.equal(assemble(4,2).some(m=>m.content==='ruchang'),false);
 // release script.js doChatInject uses the same reverse/splice/reverse,
 // with a clamp and depth-zero adjustment for continuation.
 function textAssemble(depth,isContinue,messages) {
  const arr=[...messages].reverse();let inserted=0;
  for(let i=0;i<=4;i++) { const roleMessages=i===depth?[{role:'system',content:'ruchang'}]:[];
   if(roleMessages.length){const d=isContinue&&i===0?1:i;const idx=Math.min(d+inserted,arr.length);arr.splice(idx,0,...roleMessages);inserted+=roleMessages.length;}
  } return arr.reverse();
 }
 for(const continuation of [false,true]) {
  const arr=textAssemble(1,continuation,[{role:'user',content:'latest'}]);
  assert.deepEqual(arr.map(m=>m.content),['ruchang','latest']);
 }
});

test('酒馆适配：隔离聊天、剧情校准、智能接续及关闭清理',async()=>{
 const handlers={}, prompts=[], notices=[], injected=new Map();
 const shared={};
 const mk=(id,chat)=>(withDirectMock({chatId:id,characterId:1,groupId:null,chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai', eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_EDITED:'edited',MESSAGE_DELETED:'deleted',MESSAGE_SWIPED:'swiped',GENERATION_STARTED:'generating',GENERATE_AFTER_DATA:'data',GENERATION_ENDED:'ended'},
  eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},
  setExtensionPrompt:(...args)=>{prompts.push(args);injected.set(args[0],args);},
  generateRaw:async()=>'{"storyDate":"2026-01-10","events":[{"title":"领证结婚","date":"2026-01-10","type":"other","evidence":"今天两人领证结婚了"}]}',
  ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'p',name:'模型'}]},
 }));
 const a=mk('a',[{mes:'2026-01-01'}]),b=mk('b',[{mes:'2027-01-01'}]); let active=a;
 const localData=new Map(); globalThis.localStorage={getItem:k=>localData.get(k)||null,setItem:(k,v)=>localData.set(k,v),removeItem:k=>localData.delete(k)};
 globalThis.SillyTavern={getContext:()=>active}; globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};
 globalThis.toastr={info:(...x)=>notices.push(x)};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
  .replace("'/scripts/user.js'",`'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
  .replace("'/scripts/extensions.js'",`'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
  .replace("'/scripts/openai.js'",`'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(s%2Cm%2Ct%2Cmsgs)%7Breturn%20%7Bchat_completion_source%3A(s%26%26s.chat_completion_source)%7C%7C%22openai%22%2Cmodel%3Am%7C%7C%22mock-model%22%2Cmessages%3Amsgs%2Cstream%3Atrue%7D%3B%7D'`)
  .replace("'/script.js'",`'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
  .replace("'/scripts/group-chats.js'",`'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__ruchangApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.51-beta.4'`,`'${new URL('../'+name+'?v=0.1.51-beta.4',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__ruchangApi;
 assert.equal(api.getState().storyDate,'2026-01-01'); assert.equal(api.getState().dateSource,'auto');assert.equal(api.getState().dateMode,'auto');
 api.setDateMode('manual');assert.equal(api.getState().storyDate,'2026-01-01');assert.equal(api.getState().dateSource,'manual');
 api.setDateMode('auto');assert.equal(api.getState().storyDate,'2026-01-01');assert.equal(api.getState().dateSource,'auto');
 api.updateSettings({dateMode:'off'}); assert.equal(api.getPromptView('date','off').actual,'');
 assert.equal(api.getState().storyDate,'2026-01-01'); assert.ok(api.getPromptView('cycle','notice').actual);
 assert.equal(api.getState().preview.includes('当前剧情日期'),false); api.updateSettings({dateMode:'notice'});
 injected.clear(); handlers.generating('normal'); assert.equal(injected.size,1);assert.match(injected.get('ruchang')[1],/2026-01-01/);
 assert.equal(api.getState().requestCheck.date,'unknown');
 handlers.data({prompt:[{role:'system',content:api.getState().preview}]},false);
 assert.equal(api.getState().requestCheck.date,'present'); assert.equal(api.getState().requestCheck.cycle,'present');
 handlers.generating('quiet',{},false); assert.equal(api.getState().requestCheck.date,'present');
 handlers.generating('normal',{},true); assert.equal(api.getState().requestCheck.date,'present');
 handlers.generating('swipe'); assert.equal(injected.size,1);
 // Legacy hidden cycle.enabled=false should not defeat an explicit notice/care selection.
 api.updateSettings({personaSharing:true}); api.updateCycle({enabled:false,mode:'custom'});
 api.updateCycle({mode:'player'}); assert.equal(api.getState().cycle.enabled,false);
 api.updateSettings({cycleEnabled:false}); api.updateCycle({mode:'notice'}); assert.equal(api.getState().cycle.enabled,false);
 api.updateSettings({cycleEnabled:true}); api.updateSettings({enabled:false}); api.updateCycle({mode:'care'}); assert.equal(api.getState().cycle.enabled,false);
 api.updateSettings({enabled:true}); api.updateCycle({mode:'care'}); assert.equal(api.getState().cycle.enabled,true);
 api.updateCycle({enabled:false,mode:'custom'}); api.updateCycle({mode:'notice'}); assert.equal(api.getState().cycle.enabled,true);
 assert.ok(api.getPromptView('cycle','notice').actual); assert.ok(api.getState().preview.includes(api.getPromptView('cycle','notice').actual));
 active=b; handlers.chat(); assert.equal(api.getState().cycle.enabled,true); assert.ok(api.getPromptView('cycle','notice').actual);
 active=a; handlers.chat(); api.updateSettings({personaSharing:false});
 const cyclePreview=api.getPromptView('cycle','notice');
 assert.ok(cyclePreview.actual); assert.ok(api.getState().preview.split('\n').includes(cyclePreview.actual));
 assert.equal(api.getPromptView('cycle','player').actual,'');
 api.updateCycle({mode:'player'}); assert.equal(api.getPromptView('cycle','player').actual,'');
 assert.equal(api.getState().preview.includes('当前阶段'),false);
 api.updateSettings({dateMode:'off'}); handlers.generating('normal'); assert.doesNotMatch(injected.get('ruchang')[1],/当前剧情日期|当前阶段/);assert.match(injected.get('ruchang')[1],/当前天候：当前场景：/);assert.equal(injected.get('ruchang')[1],api.getState().preview);
 api.updateSettings({dateMode:'notice'});
 api.updateCycle({mode:'notice',anchorDate:'2026-01-01'});
 assert.equal(api.getPromptView('date','notice').actual,'当前剧情日期：2026-01-01。');
 assert.equal(api.getState().preview.split('\n')[0],api.getPromptView('date','notice').actual);
 api.updateSettings({dateMode:'player'}); assert.equal(api.getPromptView('date','player').actual,'');
 const cycleOnSameDate=api.getPromptView('cycle','notice').actual;
 assert.match(cycleOnSameDate,/本次开始于2026-01-01/);
 assert.ok(api.getState().preview.split('\n').includes(cycleOnSameDate));
 assert.equal(api.getState().preview.split('\n').includes('当前剧情日期：2026-01-01。'),false);
 api.updateSettings({dateMode:'notice',dateTemplate:'今天：{内容}'});
 assert.equal(api.getPromptView('date','notice').actual,'今天：2026-01-01');
 api.updateSettings({dateTemplate:'请记住剧情日期'}); assert.equal(api.getPromptView('date','notice').actual,'2026-01-01 请记住剧情日期');
 api.updateSettings({dateTemplate:''}); assert.equal(api.getPromptView('date','notice').actual,'当前剧情日期：2026-01-01。');
 api.setStoryDate('2026-01-05'); assert.equal(api.getState().storyDate,'2026-01-05');assert.equal(api.getState().dateSource,'manual');assert.equal(api.getState().dateMode,'manual');
 a.chat.push({mes:'次日'}); handlers.received(); assert.equal(api.getState().storyDate,'2026-01-05');assert.equal(api.getState().dateSource,'manual');assert.equal(api.getState().cycleInfo.date,'2026-01-05');
 a.chat.push({mes:'2030-02-03。今天两人领证结婚了。'}); handlers.received();assert.equal(api.getState().storyDate,'2026-01-05');
 active=b;handlers.chat();assert.equal(api.getState().dateMode,'auto');active=a;handlers.chat();assert.equal(api.getState().storyDate,'2026-01-05');
 const reopened=mk('a',structuredClone(a.chat));reopened.chatMetadata=structuredClone(a.chatMetadata);active=reopened;handlers.chat();assert.equal(api.getState().storyDate,'2026-01-05');assert.equal(api.getState().dateMode,'manual');active=a;handlers.chat();
 assert.match(prompts.at(-1)[1],/2026-01-05/); assert.equal(prompts.at(-1)[3],1);
 assert.deepEqual(api.getConnections(),[{id:'p',name:'模型'}]);
 await assert.rejects(api.recognizeOnce()); api.updateSettings({smartEnabled:true}); await api.recognizeOnce();
 assert.equal(api.getState().storyDate,'2026-01-05'); assert.equal(api.getState().dateSource,'manual');
 a.chat.push({mes:'次日'}); handlers.received(); assert.equal(api.getState().storyDate,'2026-01-05');
 api.setDateMode('auto');assert.equal(api.getState().dateMode,'auto');assert.equal(api.getState().dateSource,'auto');assert.equal(api.getState().storyDate,'2030-02-04','smart date returned during a manual lock is not allowed to take over');
 const modelEvents=JSON.stringify(a.chatMetadata.ruchang?.smart||[]);
 assert.ok(modelEvents.includes('领证结婚'));
 assert.equal(modelEvents.includes('"evidence"'),false);
 assert.equal(api.getState().events.some(e=>e.title==='领证结婚'),false,'旧档只开一个开关时不混入已存智能事件');
 api.updateSettings({smartEnabled:false}); assert.equal(api.getState().storyDate,'2030-02-04');
 api.updateSettings({calendarEnabled:false}); const n=notices.length;
 a.chat.push({mes:'2026-01-12 初次见面',send_date:'event-1'}); handlers.received(); assert.equal(notices.length,n);
 assert.equal(api.getState().events.some(e=>e.type==='first_meet'),false,'纪念日关闭不自动记');
 api.updateSettings({calendarEnabled:true});
 const event=api.getState().events.find(e=>e.type==='first_meet'); assert.ok(event,'重新开启纪念日后恢复本地自动记录');
 api.saveEvent({...event,title:'我们相遇'}); assert.equal(api.getState().events.find(e=>e.id===event.id).title,'我们相遇');
 api.deleteEvent(event.id); a.chat.at(-1).mes='2026-01-12 第一次见面'; handlers.edited();
 assert.equal(api.getState().events.some(e=>e.id===event.id),false);
 api.updateSettings({enabled:false}); assert.equal(prompts.at(-1)[1],'');
 active=b; assert.equal(api.getState().requestCheck,null); handlers.chat(); assert.equal(api.getState().storyDate,'2027-01-01'); assert.equal(api.getState().requestCheck,null);
 active=a; handlers.chat(); assert.equal(api.getState().storyDate,'2026-01-12');
 api.updateSettings({enabled:true,smartEnabled:true}); let complete;
 a.generateRaw=()=>new Promise(resolve=>complete=resolve);
 const pending=api.recognizeOnce(); for(let i=0;i<8;i++)await Promise.resolve(); active=b; handlers.chat();
 complete('{"storyDate":"2030-01-01","events":[]}');
 await assert.rejects(pending,/聊天已变化/); assert.equal(api.getState().storyDate,'2027-01-01');
 // 月历补记亲密立即按那天判定并记入当前聊天；重置后仍可使用自然判定。
 api.updateCycle({anchorDate:'2026-12-04',length:28,periodLength:5,pregnancy:{enabled:true,probability:1,conceivedDate:null}});
 api.addIntimacy('2026-12-17'); assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-12-17');
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,conceivedDate:null}});
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 b.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'p1'}); handlers.sent(1);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2027-01-01');
 b.chat.push({mes:'次日',is_user:true,send_date:'p2'}); handlers.sent(2);
 assert.equal(api.getState().cycleInfo.pregnancy.weeks,2);
 const clone=mk('branch',structuredClone(b.chat)); clone.chatMetadata=structuredClone(b.chatMetadata);
 active=clone; handlers.chat(); assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 active=b; handlers.chat(); assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2027-01-01');
 b.chat.splice(1,1); handlers.deleted(); assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 b.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'p3'}); handlers.sent(2);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2027-01-02');
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,conceivedDate:null}});
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 handlers.sent(2); assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 b.chat.push({mes:'我们发生了性关系。',is_system:true,send_date:'sys'}); handlers.received(3,'normal');
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 // 独立接口只在手动识别时请求，配置与列表不暴露密钥。
 const conn=api.saveCustomConnection({name:'独立',url:'https://model.test/v1',model:'m',key:'test-key'});
 assert.equal(api.listCustomConnections()[0].hasKey,true); assert.equal(JSON.stringify(api.listCustomConnections()).includes('test-key'),false);
 assert.ok(api.getConnections().some(x=>x.id===conn)); api.updateSettings({smartProfileId:conn});
 let requestCount=0; const oldFetch=globalThis.fetch;
 globalThis.fetch=async (url,opts)=>{ requestCount++; assert.equal(url,'https://model.test/v1/chat/completions'); assert.equal(opts.headers.Authorization,'Bearer test-key'); return {ok:true,json:async()=>({choices:[{message:{content:'{"storyDate":null,"events":[]}'}}]})}; };
 await api.recognizeOnce(); assert.equal(requestCount,1); globalThis.fetch=oldFetch;
 // Saved connection selection is used only for this request, with its own model.
 let sent; b.ConnectionManagerRequestService.getProfile=()=>({id:'p',api:'openai',model:'base'});
 b.ConnectionManagerRequestService.validateProfile=()=>({selected:'openai',source:'openai'});
 b.ConnectionManagerRequestService.sendRequest=async(...args)=>{sent=args;return {content:'{"storyDate":null,"events":[]}'};};
 api.updateSettings({smartProfileId:'p',smartModels:{p:'chosen',[conn]:'independent-model'}});await api.recognizeOnce();
 assert.equal(sent[0],'p');assert.deepEqual(sent[4],{model:'chosen'});assert.equal(b.mainApi,'openai');
 // Manual mode can be selected before any date exists; old calibrations remain recoverable.
 const empty=mk('empty',[{mes:''}]);active=empty;handlers.chat();api.setDateMode('manual');
 assert.equal(api.getState().dateMode,'manual');assert.equal(api.getState().storyDate,null);
 empty.chat.push({mes:'2031-03-04'});handlers.received();assert.equal(api.getState().storyDate,null);
 api.setStoryDate('2028-01-02');assert.equal(api.getState().storyDate,'2028-01-02');api.setDateMode('auto');assert.equal(api.getState().storyDate,'2031-03-04');
 const old=mk('old',[{mes:'2020-01-01'},{mes:'次日'}]);old.chatMetadata.ruchang={calibration:{date:'2023-01-01',index:1,prefix:messagesHash(old.chat.slice(0,1))},cycle:{},events:[],overrides:{},tombstones:[]};
 active=old;handlers.chat();assert.equal(api.getState().storyDate,'2023-01-02');assert.equal(api.getState().dateMode,'manual');
 old.chat.push({mes:'次日'});handlers.received();assert.equal(api.getState().storyDate,'2023-01-02');
 api.setStoryDate(null);assert.equal(api.getState().dateMode,'auto');assert.equal(api.getState().storyDate,'2020-01-03');
});

test('自然判定严格依赖开启、剧情日和真实追加；零概率有效',async()=>{
 const {considerPregnancy,currentConception,resetPregnancy}=await import('../pregnancy.js');
 const msg={mes:'我们发生了性关系。',is_user:true,send_date:'one'}, chat=[msg], data={};
 const cycle={seed:'x',enabled:true,pregnancy:{enabled:true,probability:1,conceivedDate:null}};
 const on={enabled:true,cycleEnabled:true};
 assert.equal(considerPregnancy(data,chat,'chat','persona',cycle,{...on,enabled:false},'2027-01-01',0,'sent'),false);
 assert.equal(considerPregnancy(data,chat,'chat','persona',cycle,on,null,0,'sent'),false);
 assert.equal(considerPregnancy(data,chat,'chat','persona',cycle,on,'2027-01-01',0,'first_message'),false);
 assert.equal(considerPregnancy(data,chat,'chat','persona',cycle,on,'2027-01-01',0,'swipe'),false);
 assert.equal(considerPregnancy(data,chat,'chat','persona',cycle,on,'2027-01-01',0,'sent'),true);
 assert.equal(currentConception(data,chat,'chat','persona'),'2027-01-01');
 assert.equal(currentConception(data,chat,'chat','other-persona'),null);
 assert.equal(currentConception(data,[{...msg,mes:'改写'}],'chat','persona'),null);
 resetPregnancy(data,chat,'chat','persona');
 assert.equal(considerPregnancy(data,chat,'chat','persona',cycle,on,'2027-01-01',0,'sent'),false);
 const zero={...cycle,pregnancy:{enabled:true,probability:0,conceivedDate:null}}, fresh={};
 assert.equal(considerPregnancy(fresh,chat,'chat','persona',zero,on,'2027-01-01',0,'sent'),true);
 assert.equal(currentConception(fresh,chat,'chat','persona'),null);
});
