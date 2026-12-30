import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import { withDirectMock } from './helpers/direct-mock.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t,account={}){
 const keys=['SillyTavern','document','location','localStorage','fetch','__noticeApi'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},listeners={},shared=account;let active,calls=0,refreshes=0,saves=0,saveMode='ok';let handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat,extra={})=>(withDirectMock({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},
  saveSettingsDebounced(){saves++;if(saveMode==='throw')throw new Error('synthetic save failure');if(saveMode==='false')return false;if(saveMode==='reject')return Promise.reject(new Error('async save failure'));},
  saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},
  generateRaw:async opts=>{calls++;return handler(opts);},...extra}));
 active=mk('boot',[]);active.chatId=undefined;
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.window={addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener(){}};
 globalThis.fetch=()=>{throw Error('离线合成测试禁止联网');};
 globalThis.__genBusy=false;
 let source=await readFile(root+'index.js','utf8');
 source=source.replace("'/scripts/personas.js'",`'${url('export let user_avatar="fixture"')}'`)
  .replace("'/scripts/user.js'",`'${url('export function getCurrentUserHandle(){return "account-a"}')}'`)
  .replace("'/scripts/extensions.js'",`'${url('export const extensionTypes={}')}'`)
  .replace("'/scripts/openai.js'",`'${url('export const proxies=[];export function createGenerationParameters(s,m,t,msgs){return {chat_completion_source:(s&&s.chat_completion_source)||"openai",model:m||"mock-model",messages:msgs,stream:true};}')}'`)
  .replace("'/script.js'",`'${url('export function isGenerating(){return globalThis.__genBusy===true}')}'`)
  .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__noticeApi=api;return {refresh(){globalThis.__noticeRefresh&&globalThis.__noticeRefresh();}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
  .replace("'./memory-source.js?v=0.1.51-beta.3'",`'${url('export function readMemoryScene(){return null}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// notice host ${++sequence}`;
 globalThis.__noticeRefresh=()=>{refreshes++;};
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__noticeApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,handlers,listeners,flush,setHandler:f=>handler=f,get calls(){return calls;},get saves(){return saves;},get refreshes(){return refreshes;},set saveMode(v){saveMode=v;},get active(){return active;},set active(v){active=v;},shared};
}

test('重要更新提示契约：仅完成引导的旧账号未读且启用时返回，状态准确且只读无请求',async t=>{
 const h=await host(t);
 const old=h.mk('old',[{mes:'普通聊天。',is_user:false}]);
 // 新装/未完成引导：不提前写入用户配置
 h.go(old);
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 const user=h.mk('new',[{mes:'普通聊天。',is_user:false}]);
 user.extensionSettings={};
 h.active=user;
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 assert.equal(user.extensionSettings.ruchang?.recognitionUpdateSeen,undefined,'未引导新装读取不写已读标记');
 assert.equal(JSON.stringify(user.extensionSettings.ruchang?.settings||{}),'{}','未引导新装读取不写用户设置');
 assert.equal(user.extensionSettings.ruchang?.onboardingDone,undefined);
 // 旧账号已完成引导
 user.extensionSettings=old.extensionSettings;
 user.extensionSettings.ruchang={settings:{onboardingDone:true,smartEnabled:false,smartAutoEnabled:false},personas:{}};
 assert.deepEqual(h.api.getRecognitionUpdateNotice(),{smartEnabled:false,busy:false});
 assert.equal(user.extensionSettings.ruchang.recognitionUpdateSeen,undefined,'仅读取不记已读');
 // 旧半开只按未开；真正双开为已开启
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false,smartProfileId:'p1',smartModels:{p1:'m'}});
 assert.deepEqual(h.api.getRecognitionUpdateNotice(),{smartEnabled:false,busy:false});
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.deepEqual(h.api.getRecognitionUpdateNotice(),{smartEnabled:true,busy:false});
 assert.equal(h.calls,0,'提示状态不发模型请求');
 // 禁用不显示且不消费；重新启用仍显示
 h.api.updateSettings({enabled:false});assert.equal(h.api.getRecognitionUpdateNotice(),null);
 h.api.updateSettings({enabled:true});assert.ok(h.api.getRecognitionUpdateNotice());
 // 换聊天/角色/人设/连接不影响资格
 const other=h.mk('other',[{mes:'另一个聊天。',is_user:false}]);
 other.characterId=1;other.characters.push({name:'角色丙',avatar:'other.png'});
 h.go(other);
 assert.deepEqual(h.api.getRecognitionUpdateNotice(),{smartEnabled:true,busy:false});
 assert.equal(h.calls,0);
});

test('busy 使用真实宿主与插件状态，未知可选属性不会永久挡住提示',async t=>{
 const h=await host(t);
 const c=h.mk('busy',[{mes:'普通聊天。',is_user:false,swipes:[],}]);
 Object.assign(h.shared,{ruchang:{settings:{enabled:true,onboardingDone:true,smartEnabled:false,smartAutoEnabled:false},personas:{}}});
 h.go(c);
 assert.equal(h.api.getRecognitionUpdateNotice().busy,false);
 // 宿主生成函数
 globalThis.__genBusy=true;
 assert.equal(h.api.getRecognitionUpdateNotice().busy,true);
 globalThis.__genBusy=false;
 assert.equal(h.api.getRecognitionUpdateNotice().busy,false);
 // 宿主流式/保存与上下文字段
 c.streamingProcessor={};
 assert.equal(h.api.getRecognitionUpdateNotice().busy,true);
 c.streamingProcessor=null;
 c.isChatSaving=true;assert.equal(h.api.getRecognitionUpdateNotice().busy,true);c.isChatSaving=false;
 const flagged=h.mk('flagged',[{mes:'普通聊天。',is_user:false}],{isGenerating:true});
 h.go(flagged);assert.equal(h.api.getRecognitionUpdateNotice().busy,true);
 const unknown=h.mk('unknown',[{mes:'普通聊天。',is_user:false}],{someUnknownOptionalFlag:true,busy:true,isStreaming:true});
 h.go(unknown);assert.equal(h.api.getRecognitionUpdateNotice().busy,false,'未知可选布尔属性不当作永久忙碌');
 // 插件识别进行中
 const smart=h.mk('plugin-busy',[{mes:'继续。',is_user:true,send_date:'u'},{mes:'回复。',is_user:false,send_date:'r'}]);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.go(smart);
 let release;h.setHandler(()=>new Promise(r=>{release=r;}));
 const pending=h.api.recognizeOnce(); for(let i=0;i<8;i++)await Promise.resolve(); 
 assert.equal(h.api.getRecognitionUpdateNotice().busy,true);
 release(JSON.stringify({storyDate:null,events:[]}));
 await pending;
 assert.equal(h.api.getRecognitionUpdateNotice().busy,false);
});

test('确认已读幂等且不改其他设置/不重绘/不发请求；保存失败可重试；同账户重载不重复、不同账户独立',async t=>{
 const account={};
 const h=await host(t,account);
 const c=h.mk('ack',[{mes:'普通聊天。',is_user:false}]);
 Object.assign(account,{ruchang:{settings:{enabled:true,onboardingDone:true,smartEnabled:true,smartAutoEnabled:false,smartProfileId:'p1',smartModels:{p1:'m'},dateTemplate:'保留模板'},personas:{}}});
 h.go(c);
 const before=structuredClone(account.ruchang.settings);
 const savesBefore=h.saves,refreshesBefore=h.refreshes,callsBefore=h.calls;
 globalThis.__noticeRefresh=()=>{};
 // 同步保存失败：不记已读，可重试，不假装成功
 h.saveMode='throw';
 assert.equal(h.api.acknowledgeRecognitionUpdate(),false);
 assert.ok(h.api.getRecognitionUpdateNotice(),'保存失败后仍未读');
 assert.equal(account.ruchang.recognitionUpdateSeen,undefined);
 h.saveMode='false';
 assert.equal(h.api.acknowledgeRecognitionUpdate(),false);
 assert.ok(h.api.getRecognitionUpdateNotice());
 h.saveMode='reject';
 assert.equal(await h.api.acknowledgeRecognitionUpdate(),false);
 assert.ok(h.api.getRecognitionUpdateNotice(),'异步保存失败同样可重试');
 // 恢复正常后确认一次
 h.saveMode='ok';
 const savesRetry=h.saves;
 assert.equal(h.api.acknowledgeRecognitionUpdate(),true);
 assert.equal(h.saves,savesRetry+1,'恢复后重试保存一次');
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 assert.equal(h.api.acknowledgeRecognitionUpdate(),true);
 assert.equal(h.saves,savesRetry+1,'二次确认不重复保存');
 assert.deepEqual(account.ruchang.settings,before,'不改其他设置或自动切模式');
 assert.equal(h.calls,callsBefore,'不发模型请求');
 assert.equal(h.refreshes,refreshesBefore,'确认不触发整个面板重绘');
 assert.equal(h.saves,savesBefore+4);
 // 关闭/恢复默认/选择连接/切卡/切聊天不能让已读重置
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true,smartProfileId:'p2',smartModels:{p2:'m2'}});
 h.api.resetSettings();
 const other=h.mk('other-chat',[{mes:'别处。',is_user:false}]);other.characterId=0;other.characters[0].avatar='other.png';
 h.go(other);
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 // 同账户重新载入同一全局配置：不重复提示
 const reloaded=await host(t,account);
 reloaded.go(reloaded.mk('other-chat',[{mes:'别处。',is_user:false}]));
 assert.equal(reloaded.api.getRecognitionUpdateNotice(),null);
 // 不同账户独立：未读旧账号仍提示
 const accountB={};
 const hb=await host(t,accountB);
 const cb=hb.mk('b',[{mes:'另一个账号。',is_user:false}]);
 hb.go(cb);
 hb.api.updateSettings({enabled:true,onboardingDone:false,smartEnabled:false,smartAutoEnabled:false});
 assert.equal(hb.api.getRecognitionUpdateNotice(),null,'未完成引导不提示');
 hb.shared.ruchang.settings.onboardingDone=true;
 assert.ok(hb.api.getRecognitionUpdateNotice(),'不同账户不受已读影响');
 assert.equal(accountB.ruchang.recognitionUpdateSeen,undefined);
});

test('新手保存/跳过与重看引导同时标记已读并合并保存；禁用或重置开关不误写',async t=>{
 // updateSettings 引导完成路径：一次保存同时写 onboardingDone 与已读，不再弹
 const h=await host(t);
 const c=h.mk('onboard-save',[{mes:'新聊天。',is_user:false}]);
 h.api.updateSettings({enabled:true,onboardingDone:false,smartEnabled:false,smartAutoEnabled:false});
 h.go(c);
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 const savesBefore=h.saves;
 h.api.updateSettings({onboardingDone:true,cycleEnabled:true});
 assert.equal(h.saves,savesBefore+1,'引导完成沿用原保存动作');
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 assert.equal(c.extensionSettings.ruchang.recognitionUpdateSeen,'anniversary-birthdays-v2');
 // 次日/重载同一账户仍不补弹
 const reload=await host(t,c.extensionSettings);
 reload.go(reload.mk('onboard-save',[{mes:'新聊天。',is_user:false}]));
 assert.equal(reload.api.getRecognitionUpdateNotice(),null);
 // setupDefaultCycle 保存与跳过两条路径都标记，且不额外保存
 for(const cycleEnabled of [true,false]){
  const s=await host(t);
  const chat=s.mk('setup-'+cycleEnabled,[{mes:'新聊天。',is_user:false}]);
  s.api.updateSettings({enabled:true,onboardingDone:false});
  s.go(chat);
  const before=s.saves;
  s.api.setupDefaultCycle({cycleEnabled,length:28,periodLength:5});
  assert.equal(s.saves,before+(cycleEnabled?2:1),'setupDefaultCycle 沿用原有保存动作，不为已读另加保存');
  assert.equal(s.api.getRecognitionUpdateNotice(),null);
  assert.equal(chat.extensionSettings.ruchang.recognitionUpdateSeen,'anniversary-birthdays-v2');
 }
 // 重看引导（已有旧账号未读）也标记，不让关掉后立刻又弹
 const review=await host(t);
 const rc=review.mk('review',[{mes:'旧聊天。',is_user:false}]);
 Object.assign(review.shared,{ruchang:{settings:{enabled:true,onboardingDone:true,smartEnabled:true,smartAutoEnabled:true},personas:{}}});
 review.go(rc);
 assert.ok(review.api.getRecognitionUpdateNotice());
 const savesReview=review.saves;
 review.api.setupDefaultCycle({cycleEnabled:false});
 assert.equal(review.saves,savesReview+1);
 assert.equal(review.api.getRecognitionUpdateNotice(),null);
 // 仅关闭/重置开关、修改连接不写已读
 const untouched=await host(t);
 const uc=untouched.mk('untouched',[{mes:'旧聊天。',is_user:false}]);
 Object.assign(untouched.shared,{ruchang:{settings:{enabled:true,onboardingDone:true,smartEnabled:true,smartAutoEnabled:true},personas:{}}});
 untouched.go(uc);
 assert.ok(untouched.api.getRecognitionUpdateNotice());
 untouched.api.updateSettings({smartEnabled:false,smartAutoEnabled:false,smartProfileId:'p',smartModels:{p:'m'}});
 untouched.api.resetSettings();
 assert.equal(uc.extensionSettings.ruchang.recognitionUpdateSeen,undefined,'关闭/重置开关不写已读');
 assert.ok(untouched.api.getRecognitionUpdateNotice());
});

test('旧 v1 已读标识视为未读新版：只展示一次并写新标识，不因切卡/开关/连接变化重复，也不擅自开启功能',async t=>{
 const account={ruchang:{recognitionUpdateSeen:'smart-exclusive-choice-v1',settings:{enabled:true,onboardingDone:true,smartEnabled:false,smartAutoEnabled:false,smartProfileId:'p1',smartModels:{p1:'keep'},dateTemplate:'保留模板'},personas:{}}};
 const h=await host(t,account);
 const c=h.mk('legacy-v1',[{mes:'旧聊天。',is_user:false}]);h.go(c);
 const before=structuredClone(account.ruchang.settings);
 assert.ok(h.api.getRecognitionUpdateNotice(),'旧 v1 账号应再看到一次新版提示');
 assert.equal(account.ruchang.recognitionUpdateSeen,'smart-exclusive-choice-v1','仅读取不改旧标识');
 assert.equal(h.api.acknowledgeRecognitionUpdate(),true);
 assert.equal(account.ruchang.recognitionUpdateSeen,'anniversary-birthdays-v2','确认后写入新标识');
 assert.deepEqual(account.ruchang.settings,before,'不擅自开启或改动任何功能');
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 // 切聊天、切角色、开关识别、改连接、重置设置后重载都不重复。
 const other=h.mk('legacy-v1-other',[{mes:'别处。',is_user:false}]);other.characterId=1;other.characters.push({name:'角色丙',avatar:'other2.png'});
 h.go(other);
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true,smartProfileId:'p2',smartModels:{p2:'m2'}});
 h.api.updateSettings({enabled:false});h.api.updateSettings({enabled:true});
 h.api.resetSettings();
 assert.equal(h.api.getRecognitionUpdateNotice(),null);
 const reloaded=await host(t,account);
 reloaded.go(reloaded.mk('legacy-v1',[{mes:'旧聊天。',is_user:false}]));
 assert.equal(reloaded.api.getRecognitionUpdateNotice(),null,'重开后已读新标识不重复');
 // 忙碌仍暂缓，失败确认可重试。
 const busyAccount={ruchang:{settings:{enabled:true,onboardingDone:true,smartEnabled:false,smartAutoEnabled:false},personas:{}}};
 const hb=await host(t,busyAccount);
 const bc=hb.mk('v2-busy',[{mes:'旧聊天。',is_user:false}]);hb.go(bc);
 globalThis.__genBusy=true;
 assert.equal(hb.api.getRecognitionUpdateNotice().busy,true);
 globalThis.__genBusy=false;
 assert.equal(hb.api.getRecognitionUpdateNotice().busy,false);
 hb.saveMode='false';
 assert.equal(hb.api.acknowledgeRecognitionUpdate(),false);
 assert.ok(hb.api.getRecognitionUpdateNotice(),'保存失败不消费');
 hb.saveMode='ok';
 assert.equal(hb.api.acknowledgeRecognitionUpdate(),true);
 assert.equal(hb.api.getRecognitionUpdateNotice(),null);
});
