import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {buildSmartStatusRows,recognize} from '../smart.js';
import {buildInjection,getPromptView} from '../cycle.js';
import {expectedLines} from '../request-check.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t){
 const keys=['SillyTavern','document','location','localStorage','fetch','__eventsApi'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},shared={};let active,calls=0,prompts=[],handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat)=>(withDirectMock({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},generateRaw:async opts=>{calls++;prompts.push(opts.prompt);return handler(opts);}}));
 active=mk('boot',[]);active.chatId=undefined;
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.fetch=()=>{throw Error('离线合成测试禁止联网');};
 let source=await readFile(root+'index.js','utf8');
 source=source.replace("'/scripts/personas.js'",`'${url('export let user_avatar="fixture"')}'`)
  .replace("'/scripts/user.js'",`'${url('export function getCurrentUserHandle(){return "fixture"}')}'`)
  .replace("'/scripts/extensions.js'",`'${url('export const extensionTypes={}')}'`)
  .replace("'/scripts/openai.js'",`'${url('export const proxies=[];export function createGenerationParameters(s,m,t,msgs){return {chat_completion_source:(s&&s.chat_completion_source)||"openai",model:m||"mock-model",messages:msgs,stream:true};}')}'`)
  .replace("'/script.js'",`'${url('export function isGenerating(){return false}')}'`)
  .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__eventsApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// events host ${++sequence}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__eventsApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat();return api.getState();};
 const finish=async text=>{handlers.generating('normal',{},false);active.chat.push({mes:text,is_user:false,send_date:'current'});const i=active.chat.length-1;handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();};
 return {api,mk,go,handlers,flush,finish,setHandler:f=>handler=f,get calls(){return calls;},get prompts(){return prompts;}};
}
const meta=c=>c.chatMetadata.ruchang;
const all=status=>status?.rows||[];
const story='2033年2月13日。今天两人正式交往。';
const smartReply=JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[{title:'正式交往',date:'2033-02-13',type:'relationship',evidence:'今天两人正式交往'}]});

test('智能模式关闭“告诉角色纪念日”或旧 mode player 仍识别记录事件，只停止发送且不新增请求',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,weatherEnabled:false,intimacyRecord:false,anniversaries:{enabled:false,mode:'player'}});
 const c=h.mk('smart-tell-off',[{mes:'继续。',is_user:true,send_date:'u'},{mes:story,is_user:false,send_date:'r'}]);
 h.go(c);h.setHandler(async()=>smartReply);
 await h.api.recognizeOnce();
 let state=h.api.getState();
 assert.equal(h.calls,1);
 assert.match(h.prompts[0],/events/);assert.match(h.prompts[0],/evidence/);
 assert.ok(state.events.some(e=>e.title==='正式交往'&&e.type==='relationship'),'告诉角色关闭不阻断智能识别记录');
 assert.ok(all(state.smartStatus).some(row=>row.key==='events'&&row.status!=='disabled'),'诊断不误报纪念日未启用');
 assert.doesNotMatch(state.preview,/正式交往/,'关闭时不发送');
 assert.equal(h.api.getPromptView('anniversaries','notice').actual,'');
 assert.equal(JSON.stringify(meta(c).smart).includes('"evidence"'),false,'原文证据只用于核验，不写入存档');
 assert.equal(meta(c).smart.at(-1).events.some(event=>event.title==='正式交往'),true);
 const afterRecognize=h.calls;
 h.api.updateSettings({anniversaries:{enabled:true,mode:'notice'}});
 assert.equal(h.calls,afterRecognize,'打开告诉角色不新增模型请求');
 assert.match(h.api.getState().preview,/正式交往：纪念日/);
 h.api.updateSettings({anniversaries:{enabled:false,mode:'notice'}});
 assert.doesNotMatch(h.api.getState().preview,/正式交往/);
 assert.equal(h.calls,afterRecognize);
 h.api.updateSettings({anniversaries:{enabled:true,mode:'player'}});
 assert.doesNotMatch(h.api.getState().preview,/正式交往/,'旧 mode player 只关闭发送');
 assert.equal(h.calls,afterRecognize);
 assert.ok(h.api.getState().events.some(e=>e.title==='正式交往'),'切换发送不开关记录');
});

test('纪念日设置 calendarEnabled 控制智能自动记录；关闭后不问事件且诊断禁用，重新开启恢复',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:false,weatherEnabled:false,intimacyRecord:false,anniversaries:{enabled:true,mode:'notice'}});
 const c=h.mk('smart-calendar-off',[{mes:'继续。',is_user:true,send_date:'u'},{mes:story,is_user:false,send_date:'r'}]);
 h.go(c);h.setHandler(async()=>smartReply);
 await h.api.recognizeOnce();
 let state=h.api.getState();
 assert.equal(h.calls,1);
 assert.doesNotMatch(h.prompts[0],/"events"/);
 assert.equal(state.events.some(e=>e.title==='正式交往'),false);
 assert.ok(all(state.smartStatus).some(row=>row.key==='events'&&row.status==='disabled'));
 assert.doesNotMatch(state.preview,/正式交往/);
 h.api.updateSettings({calendarEnabled:true});
 assert.equal(h.calls,1,'打开纪念日不自动补发请求');
 // 已存结果没有事件；重新识别才按开启请求记录。
 h.setHandler(async()=>smartReply);
 await h.api.recognizeOnce();
 state=h.api.getState();
 assert.equal(h.calls,2);
 assert.ok(state.events.some(e=>e.title==='正式交往'));
 assert.ok(all(state.smartStatus).some(row=>row.key==='events'&&row.status!=='disabled'));
});

test('本地模式按 calendarEnabled 自动记事件，告诉角色只控发送；手动记录与删除保留；未开智能不调模型',async t=>{
 const h=await host(t);
 h.api.updateSettings({enabled:true,smartEnabled:false,smartAutoEnabled:false,calendarEnabled:true,intimacyRecord:false,anniversaries:{enabled:false,mode:'player'}});
 const c=h.mk('local-events',[{mes:'2033年2月13日。今天两人正式交往。',is_user:false,send_date:'local'}]);
 let state=h.go(c);
 const auto=state.events.find(e=>e.type==='relationship');
 assert.ok(auto,'本地模式不因告诉角色关闭而阻断自动记录');
 assert.equal(h.calls,0,'未开智能不调用模型');
 assert.doesNotMatch(state.preview,/正式交往/);
 h.api.updateSettings({calendarEnabled:false});
 state=h.api.getState();
 assert.equal(state.events.some(e=>e.id===auto.id),false,'纪念日关闭不自动记/显示本地事件');
 h.api.saveEvent({title:'手纪念日',date:'2033-02-13',type:'anniversary'});
 state=h.api.getState();
 const manual=state.events.find(e=>e.title==='手纪念日');assert.ok(manual,'手动记录不受自动记录开关影响');
 assert.equal(h.calls,0);
 h.api.deleteEvent(manual.id);
 state=h.api.getState();
 assert.equal(state.events.some(e=>e.id===manual.id),false);
 assert.ok(meta(c).tombstones.includes(manual.id),'删除标记保留');
 h.api.updateSettings({calendarEnabled:true});
 state=h.api.getState();
 assert.ok(state.events.some(e=>e.id===auto.id),'重新开启纪念日后本地自动事件可恢复');
 assert.equal(state.events.some(e=>e.id===manual.id),false,'手动删除不复活');
 assert.equal(h.calls,0,'全程不调模型');
});

test('预览、注入与请求核对对总开关、calendarEnabled、告诉角色和 mode player 一致',()=>{
 const event={id:'m',title:'相遇',date:'2033-02-13',type:'first_meet',source:'manual'};
 const base={storyDate:'2033-02-13',cycle:{enabled:false},events:[event]};
 const check=(settings,wantOff,wantText)=>{
  const state={...base,settings:{timeEnabled:false,cycleEnabled:false,weatherEnabled:false,anniversaries:{enabled:true,mode:'notice'},...settings}};
  const actual=buildInjection(state);
  const expected=expectedLines(state,(kind,mode)=>getPromptView(state,kind,mode));
  if(wantOff){assert.equal(actual,'');assert.equal(expected.anniversaries.off,true);assert.equal(getPromptView(state,'anniversaries','notice').actual,'');}
  else {assert.equal(actual,wantText);assert.equal(expected.anniversaries.off,false);assert.equal(expected.anniversaries.actual,actual);}
 };
 check({enabled:true,calendarEnabled:true,anniversaries:{enabled:true,mode:'notice'}},false,'相遇：纪念日');
 check({enabled:true,calendarEnabled:true,anniversaries:{enabled:false,mode:'notice'}},true);
 check({enabled:true,calendarEnabled:true,anniversaries:{enabled:false,mode:'player'}},true);
 check({enabled:true,calendarEnabled:true,anniversaries:{enabled:true,mode:'player'}},true);
 check({enabled:true,calendarEnabled:false,anniversaries:{enabled:true,mode:'notice'}},true);
 check({enabled:true,injectEnabled:false,calendarEnabled:true,anniversaries:{enabled:true,mode:'notice'}},true);
 check({enabled:false,calendarEnabled:true,anniversaries:{enabled:true,mode:'notice'}},true);
});

test('智能诊断的纪念日行只认 calendarEnabled 与总开关，不被告诉角色开关禁用；坏事件仍按实际记录核对',()=>{
 const settings={enabled:true,calendarEnabled:true,weatherEnabled:false,anniversaries:{enabled:false,mode:'player'}};
 const result={events:[{id:'smart-event-a',title:'正式交往'}]};
 const before={storyDate:'2033-02-13',dateMode:'auto',events:[]};
 const after={...before,events:[...result.events]};
 let row=buildSmartStatusRows({result,before,after,settings}).find(item=>item.key==='events');
 assert.deepEqual(row,{key:'events',value:'1项',status:'updated'});
 assert.equal(buildSmartStatusRows({result,before,after,settings:{...settings,calendarEnabled:false}}).find(item=>item.key==='events').status,'disabled');
 assert.equal(buildSmartStatusRows({result,before,after,settings:{...settings,enabled:false}}).find(item=>item.key==='events').status,'disabled');
 const ignored=buildSmartStatusRows({result,before,after:{...before},settings}).find(item=>item.key==='events');
 assert.equal(ignored.status,'ignored');
});

test('直接识别保留日期原文证据和事件核验；日历关闭不问事件，告诉角色关闭仍问事件',async()=>{
 let prompt='';let calls=0;
 const context=withDirectMock({generateRaw:async request=>{calls++;prompt=request.prompt;return JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},events:[{title:'正式交往',date:'2033-02-13',type:'relationship',evidence:'今天两人正式交往'}]});}});
 const messages=[{mes:story,is_user:false}];
 const base={enabled:true,smartEnabled:true,smartAutoEnabled:true,weatherEnabled:false,intimacyRecord:false};
 let result=await recognize(withDirectMock(context),{...base,calendarEnabled:true,anniversaries:{enabled:false,mode:'player'}},messages);
 assert.equal(calls,1);assert.match(prompt,/evidence/);assert.deepEqual(result.events.map(event=>event.title),['正式交往']);
 assert.equal(JSON.stringify(result).includes('"evidence"'),false,'原文证据仍不落入可序列化结果');
 const forged=await recognize(withDirectMock({generateRaw:async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},events:[{title:'正式交往',date:'2033-02-13',type:'relationship',evidence:'不存在的原文'}]})}),{...base,calendarEnabled:true,anniversaries:{enabled:false,mode:'player'}},messages);
 assert.deepEqual(forged.events,[],'关闭告诉角色不能绕过原文证据核验');
 let offPrompt='';
 const off=await recognize(withDirectMock({generateRaw:async request=>{offPrompt=request.prompt;return '{"storyDate":"2033-02-13","events":[]}';}}),{...base,calendarEnabled:false,anniversaries:{enabled:true,mode:'notice'}},messages);
 assert.doesNotMatch(offPrompt,/"events"/);assert.deepEqual(off.events,[]);
});

test('纪念日关闭时手动保存不改开关、不调用模型也不发送记录',async t=>{
 const h=await host(t),c=h.mk('off-manual',[{mes:'2033年2月13日。',is_user:false,send_date:'synthetic'}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:false,anniversaries:{enabled:true,mode:'notice'}});
 const beforeCalls=h.calls,beforeSettings=structuredClone(h.api.getState().settings);
 h.api.saveEvent({id:'m-synthetic',title:'只在本地的手动日子',date:'2033-02-13',type:'anniversary',source:'manual'});
 const state=h.api.getState(),record=state.events.find(e=>e.id==='m-synthetic');
 assert.ok(record);assert.equal(record.source,'manual');assert.deepEqual(state.settings,beforeSettings);assert.equal(state.settings.calendarEnabled,false);
 assert.doesNotMatch(state.preview,/只在本地的手动日子/);assert.equal(h.calls,beforeCalls,'manual save sends no recognition request');
 h.api.deleteEvent(record.id);assert.equal(h.api.getState().events.some(e=>e.id===record.id),false);assert.equal(h.calls,beforeCalls);
});
