import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messageToken} from '../intimacy.js';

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
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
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

function fixture(c){
 c.chat=[
  {mes:'2031年5月1日。',is_user:false,send_date:'opening'},
  {mes:'我们发生了关系。',is_user:true,send_date:'one'},
  {mes:'两人一夜缠绵。',is_user:false,send_date:'maybe'},
  {mes:'次日。我们做了爱。',is_user:false,send_date:'two',is_system:true,extra:{bbs_hidden:true}},
  {mes:'次日。两人一夜缠绵。',is_user:false,send_date:'candidate'},
  {mes:'我们没有发生关系。',is_user:true,send_date:'neg'},
  {mes:'又一日。我们做了爱。',is_system:true,send_date:'hidden'},
 ];return c;
}

test('真实宿主历史本地扫描按楼日期合并，提交只写记录且不判孕',async t=>{
 const {api,mk,go,prompts}=await host(t),c=fixture(mk('history-local'));go(c);
 api.updateSettings({smartEnabled:false,intimacyRecord:true});api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 const before=structuredClone(meta(c).pregnancyAttempts||[]),progress=[];
 const result=await api.scanIntimacyHistory(p=>progress.push(p));
 assert.equal(result.status,'complete');assert.equal(prompts.length,0);assert.ok(progress.length>0);
 assert.deepEqual(result.groups.map(x=>[x.date,x.count,x.source]),[['2031-05-01',2,'story'],['2031-05-02',1,'story'],['2031-05-03',1,'candidate']]);
 assert.ok(result.groups[0].excerpts.length);assert.doesNotMatch(JSON.stringify(meta(c)),/一夜缠绵|发生了关系/);
 const out=api.commitIntimacyHistory(result.id,['2031-05-01','2031-05-02']);assert.deepEqual(out,{status:'complete',count:2});
 assert.deepEqual(meta(c).pregnancyAttempts||[],before);assert.equal(meta(c).intimacyRecords.length,2);
 assert.equal(api.getState().intimacy.days['2031-05-01'].count,1);assert.equal(api.getState().intimacy.days['2031-05-02'].count,1);
 assert.equal(api.commitIntimacyHistory(result.id,['2031-05-01']).status,'stale');
 api.removeIntimacy('2031-05-01');const next=await api.scanIntimacyHistory();
 assert.deepEqual(next.groups.map(x=>x.date),['2031-05-03'],'主动删过和已有日期不补');
});

test('宿主复核计划与实际请求相同，已本地确认日期的疑似不外发',async t=>{
 const {api,mk,go}=await host(t),c=fixture(mk('history-review'));go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false,intimacyRecord:true});
 const prompts=[];c.generateRaw=async({prompt})=>{prompts.push(prompt);return JSON.stringify({items:[{index:0,happened:true,belongs:true,dream:false,protection:'unknown'}]});};
 const result=await api.scanIntimacyHistory(),plan=api.historyReviewPlan(result.id);
 assert.deepEqual([plan.count,plan.batches,plan.available],[1,1,true]);
 const reviewed=await api.reviewIntimacyHistory(result.id,()=>{},plan);
 assert.equal(reviewed.status,'complete');assert.equal(prompts.length,1);
 assert.match(prompts[0],/一夜缠绵/);assert.doesNotMatch(prompts[0],/发生了关系|做了爱/);
 assert.equal(reviewed.groups.find(g=>g.date==='2031-05-03').source,'smart');
 assert.equal(api.historyReviewPlan(result.id).count,0,'已复核不再次计费');
});

test('已失效候选不占旧日期，扫描后改写、切人设、取消均不能写入',async t=>{
 const {api,mk,go,persona}=await host(t),c=fixture(mk('history-stale'));go(c);api.updateSettings({smartEnabled:false,intimacyRecord:true});
 let r=await api.scanIntimacyHistory();assert.equal(api.commitIntimacyHistory(r.id,['2031-05-01']).count,1);
 c.chat[1].mes='旧候选已改写。';let next=await api.scanIntimacyHistory();
 assert.ok(next.groups.some(g=>g.date==='2031-05-01'),'失效记录不占当前日期');
 c.chat[2].mes='又改写了。';assert.equal(api.commitIntimacyHistory(next.id,['2031-05-01']).status,'stale');
 next=await api.scanIntimacyHistory();persona('another','别的玩家');assert.equal(api.commitIntimacyHistory(next.id,['2031-05-02']).status,'stale');
 const pending=api.scanIntimacyHistory();assert.equal(api.cancelIntimacyHistory(null),true);assert.ok(['stale','cancelled'].includes((await pending).status));
});


test('复核取消后已完成批次保留，不重复请求，迟到结果不写入',async t=>{
 const {api,mk,go,flush}=await host(t),c=mk('history-cancel');
 c.chat=[{mes:'2031年5月1日。',is_user:false,send_date:'start'},...Array.from({length:5},(_,i)=>({mes:`${i?'次日。':''}两人一夜缠绵。`,is_user:false,send_date:`part-${i}`}))];go(c);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:false,intimacyRecord:true});
 let calls=0,release;const prompts=[];
 c.generateRaw=({prompt})=>{prompts.push(prompt);calls++;const rows=JSON.parse(prompt.split('records：').at(-1));
  if(calls===2)return new Promise(resolve=>{release=()=>resolve(JSON.stringify({items:rows.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:'unknown'}))}));});
  return Promise.resolve(JSON.stringify({items:rows.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:'unknown'}))}));};
 const scan=await api.scanIntimacyHistory(),plan=api.historyReviewPlan(scan.id);assert.equal(plan.count,5);assert.equal(plan.batches,2);
 const first=api.reviewIntimacyHistory(scan.id,()=>{},plan);await flush();assert.equal(calls,2);
 assert.equal((await api.reviewIntimacyHistory(scan.id)).status,'busy');assert.equal(api.cancelIntimacyHistory(scan.id),true);
 release();const stopped=await first;assert.equal(stopped.status,'cancelled');assert.equal(stopped.completed,1);assert.equal(stopped.groups.filter(g=>g.source==='smart').length,4);
 const remaining=api.historyReviewPlan(scan.id);assert.equal(remaining.count,1);assert.equal(remaining.batches,1);
 await api.reviewIntimacyHistory(scan.id,()=>{},remaining);assert.equal(calls,3);
 assert.equal(JSON.stringify(meta(c)).includes('缠绵'),false);
});

test('复核中切换聊天后迟到结果失效，不能写入新聊天',async t=>{
 const {api,mk,go,flush}=await host(t),a=fixture(mk('history-old'));go(a);api.updateSettings({smartEnabled:true,smartAutoEnabled:false,intimacyRecord:true});
 let release;a.generateRaw=()=>new Promise(resolve=>{release=resolve;});
 const scan=await api.scanIntimacyHistory(),plan=api.historyReviewPlan(scan.id),pending=api.reviewIntimacyHistory(scan.id,()=>{},plan);await flush();
 const b=mk('history-new');go(b);release(JSON.stringify({items:[{index:0,happened:true,belongs:true,dream:false,protection:'unknown'}]}));
 assert.equal((await pending).status,'stale');assert.equal(meta(b).intimacyRecords,undefined);
 assert.equal(api.commitIntimacyHistory(scan.id,['2031-05-03']).status,'stale');
});


test('旧版只存来源标记的删除可核对时排除整天',async t=>{
 const {api,mk,go}=await host(t),c=fixture(mk('history-old-delete'));go(c);api.updateSettings({smartEnabled:false,intimacyRecord:true});
 const chatId=JSON.stringify(['user','history-old-delete',CARD]);
 meta(c).intimacyRemoved=[`${chatId}|alice|${messageToken(c.chat[1],1)}`];
 const result=await api.scanIntimacyHistory();assert.equal(result.status,'complete');
 assert.equal(result.groups.some(g=>g.date==='2031-05-01'),false,'同日其他片段也不补回');
 assert.ok(result.groups.some(g=>g.date==='2031-05-02'));
});


test('两批之间无宿主事件直接改楼，绝不发送失效批次',async t=>{
 for(const field of ['mes','hidden','swipe_id','type','kind','role','is_system','tool_call','isPlaceholder']){
  const {api,mk,go,flush}=await host(t),c=mk('silent-'+field);
  c.chat=[{mes:'2031年5月1日。',is_user:false,send_date:'start'},...Array.from({length:5},(_,i)=>({mes:`${i?'次日。':''}两人一夜缠绵。`,is_user:false,send_date:`part-${i}`}))];go(c);
  api.updateSettings({smartEnabled:true,smartAutoEnabled:false,intimacyRecord:true});
  let release,calls=0;c.generateRaw=({prompt})=>{calls++;const rows=JSON.parse(prompt.split('records：').at(-1));return new Promise(resolve=>{release=()=>resolve(JSON.stringify({items:rows.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:'unknown'}))}));});};
  const scan=await api.scanIntimacyHistory(),plan=api.historyReviewPlan(scan.id),pending=api.reviewIntimacyHistory(scan.id,()=>{},plan);await flush();assert.equal(calls,1,field);
  const next=c.chat[5];if(field==='mes')next.mes='改写';else if(field==='hidden')next.hidden=true;else if(field==='swipe_id')next.swipe_id=1;else next.extra={...next.extra,[field]:field==='is_system'||field==='tool_call'||field==='isPlaceholder'?true:'tool'};
  release();assert.equal((await pending).status,'stale',field);assert.equal(calls,1,field);assert.equal(meta(c).intimacyRecords,undefined,field);
 }
});
