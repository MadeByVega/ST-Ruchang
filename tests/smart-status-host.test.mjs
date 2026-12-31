import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';

// 只用合成聊天、内存宿主和本地模拟回包。必须从项目根经 scripts/test.mjs 调用。
const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
async function host(t){
 const keys=['SillyTavern','document','location','localStorage','fetch','__diagnoseLogApi'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},shared={};let active,calls=0,handler=async()=>JSON.stringify({events:[]});
 const mk=(id,chat=[{mes:'2031-06-11。',is_user:false,send_date:'opening'}])=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
  chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
  ChatCompletionService:{sendRequest:async body=>{const opts={prompt:body.messages[0].content,responseLength:body.max_tokens};if(typeof opts.prompt==='string'&&opts.prompt.includes('玩家新消息：\n'))return JSON.stringify({storyDate:null,storyTime:null,weatherRegions:[]});calls++;return handler(opts);}},
  eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},generateRaw:async opts=>{calls++;return handler(opts);}});
 active=mk('boot',[]);active.chatId=undefined;
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.fetch=()=>{throw Error('离线合成测试禁止联网');};
 let source=await readFile(root+'index.js','utf8');
 source=source.replace("'/scripts/personas.js'",`'${url('export let user_avatar="fixture"')}'`)
  .replace("'/scripts/user.js'",`'${url('export function getCurrentUserHandle(){return "fixture"}')}'`)
  .replace("'/scripts/extensions.js'",`'${url('export const extensionTypes={}')}'`)
  .replace("'/scripts/openai.js'",`'${url('export const proxies=[];export function createGenerationParameters(settings,model,type,messages){return {chat_completion_source:"openai",model:model||"mock-model",messages,stream:true,max_tokens:16};}')}'`)
  .replace("'/script.js'",`'${url('export function isGenerating(){return false}')}'`)
  .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__diagnoseLogApi=api;return {refresh(){}}}')}'`)
  .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// diagnostic host ${++sequence}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__diagnoseLogApi;
 const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
 const go=c=>{active=c;handlers.chat();return api.getState();};
 const finish=async text=>{handlers.generating('normal',{},false);active.chat.push({mes:text,is_user:false,send_date:'current'});const i=active.chat.length-1;handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();};
 return {api,mk,go,handlers,flush,finish,setHandler:f=>handler=f,get calls(){return calls;}};
}
const meta=c=>c.chatMetadata.ruchang;
const all=status=>status?.rows||[];
const sample='<mise-en-scene>\nNOW｜示例城·2031/06/11 18:45·小雨 室外15℃/室内21℃\n</mise-en-scene>';

test('诊断：模型措施与正文冲突时，日志应反映实际记录',async t=>{
 const h=await host(t),c=h.mk('protection');h.go(c);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2031-06-11',dateEvidence:{kind:'exact',value:'2031-06-11'},events:[],intimacy:{happened:true,protection:'no',dream:false}}));
 await h.finish('我们发生了关系。全程戴套，内射在套里。');
 const record=meta(c).intimacyRecords?.[0],status=h.api.getState().smartStatus,row=all(status).find(x=>x.key==='protection');
 assert.equal(record?.protection,false,'智能模式下模型明确措施不被本地关键词改写');
 assert.equal(row?.value,'无措施','日志应显示模型实际记录的措施');
 assert.deepEqual(status.intimacyDetails,[{actor:'character',source:'smart',verdict:'recorded-no-opportunity',modelVerdict:'yes',modelProtection:false,recordedProtection:false,recordSource:'smart'}]);
 await h.api.recognizeOnce();
 const again=h.api.getState().smartStatus.intimacyDetails[0];
 assert.equal(again.verdict,'exists');assert.equal(again.recordedProtection,false);assert.equal(again.modelProtection,false);
});

test('玩家输入和角色回复分别记录判断来源，不把本地回退混成智能否定',async t=>{
 const h=await host(t),c=h.mk('two-segments');h.go(c);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2031-06-11',dateEvidence:{kind:'exact',value:'2031-06-11'},events:[],intimacy:{happened:false,protection:'unknown',dream:false}}));
 c.chat.push({mes:'合成输入。',is_user:true,send_date:'input'});h.handlers.sent(1);
 await h.finish('后来一起散步。');
 assert.deepEqual(h.api.getState().smartStatus.intimacyDetails,[
  {actor:'player',source:'smart',verdict:'missing',modelVerdict:'missing'},
  {actor:'character',source:'smart',verdict:'none',modelVerdict:'none'},
 ]);
 assert.doesNotMatch(JSON.stringify(meta(c).smartRecent),/合成输入|一起散步/,'诊断只保存枚举，不保存原文');
});

test('整段玩家输入只是继续时，模型错给的玩家肯定走未记且保留原判断和纪要，长句里的继续与真实行为照常记录',async t=>{
 const h=await host(t);
 const answer=flag=>({happened:flag,protection:'no',dream:false,conceptionOpportunity:flag});
 const run=async(id,playerText,playerYes,roleYes=true)=>{
  const c=h.mk(id);h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,intimacyRecord:true});
  h.api.updateCycle({enabled:true,anchorDate:'2031-06-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
  h.setHandler(async()=>JSON.stringify({storyDate:'2031-06-11',dateEvidence:{kind:'exact',value:'2031-06-11'},events:[],playerIntimacy:answer(playerYes),intimacy:answer(roleYes)}));
  c.chat.push({mes:playerText,is_user:true,send_date:'input'});h.handlers.sent(1);
  const longReply='2031-06-11。'+'窗外的风安静地吹过。'.repeat(80)+'我们发生了关系，没有采取避孕措施。';
  await h.finish(longReply);
  return {c,details:h.api.getState().smartStatus.intimacyDetails};
 };
 for(const [i,text] of ['继续。',' 继续 ','继续！！','继续……'].entries()){
  const {c,details}=await run('continue-only-'+i,text,true);
  const records=meta(c).intimacyRecords||[];
  assert.equal(records.length,1,text);assert.match(records[0].token,/^character:/,text);
  assert.deepEqual([details[0].actor,details[0].modelVerdict,details[0].verdict,details[0].modelProtection],['player','yes','not-written',false],text);
  assert.deepEqual([details[1].actor,details[1].verdict],['character','recorded'],text);
  assert.equal((meta(c).pregnancyAttempts||[]).length,1,text);assert.match(meta(c).pregnancyAttempts[0].token,/^character:/,text);
 }
 for(const [i,text] of ['继续深入，我们发生了关系。','别停，继续。','继续。我们发生了关系。'].entries()){
  const {c,details}=await run('continue-inside-'+i,text,true,false);
  const records=meta(c).intimacyRecords||[];
  assert.equal(records.length,1,text);assert.match(records[0].token,/^user:/,text);
  assert.ok(details[0].verdict.startsWith('recorded'),text);
 }
});

test('同轮双方显式假名只绑定当前实际发生的角色段，不把身份介绍误记到前一天',async t=>{
 const h=await host(t),intro='我是假面舞会上的白鸽，他是用假名到场的灰狼。';
 const reply='2032年6月11日。谁都没有认出对方。白鸽与灰狼发生了关系。清晨面具掉了，你才发现，原来昨晚的人就是他。';
 const deniedAfter='2032年6月11日。白鸽与灰狼发生了关系。之后他说：“我们什么也没发生。”他在撒谎。';
 const neutralPrefix='2032年6月11日。两人互不认识，白鸽与灰狼发生了关系。';
 for(const [id,playerYes,roleYes,expected,text] of [['both',true,true,1,reply],['role',false,true,1,reply],['no',false,false,0,reply],['player-only-mistake',true,false,0,reply],['deny-after',false,true,1,deniedAfter],['neutral-prefix',false,true,1,neutralPrefix]]){
  const c=h.mk('aliases-'+id);h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
  h.api.updateCycle({enabled:true,anchorDate:'2032-06-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
  const answer=flag=>({happened:flag,protection:'unknown',dream:false,conceptionOpportunity:flag});
  h.setHandler(async()=>JSON.stringify({storyDate:'2032-06-11',dateEvidence:{kind:'exact',value:'2032年6月11日'},events:[],playerIntimacy:answer(playerYes),intimacy:answer(roleYes)}));
  c.chat.push({mes:intro,is_user:true,send_date:'input'});h.handlers.sent(1);await h.finish(text);
  const records=meta(c).intimacyRecords||[];assert.equal(records.length,expected,id);
  if(expected){assert.match(records[0].token,/^character:/,id);assert.equal(records[0].date,'2032-06-11',id);assert.equal(meta(c).pregnancyAttempts?.length,1,id);assert.equal(meta(c).pregnancyAttempts[0].conceived,true,id);}else assert.equal(meta(c).pregnancyAttempts?.length||0,0,id);
  const details=h.api.getState().smartStatus.intimacyDetails;
  if(playerYes){assert.equal(details[0].modelVerdict,'yes');assert.equal(details[0].verdict,'not-written');}
  if(roleYes)assert.equal(details[1].verdict,'recorded');
  assert.doesNotMatch(JSON.stringify(meta(c).smartRecent),/白鸽|灰狼/,'临时假名不进入摘要');
 }
});

test('智能独占直接信任模型 happened=true 的归属判断；更早的显式假名否定/对白路由保持原样',async t=>{
 const h=await host(t),intro='我是假面舞会上的白鸽，他是用假名到场的灰狼。';
 const cases=[
  ['unknown','我到了舞会，他不愿说名字。','白鸽与灰狼发生了关系。',1],
  ['conditional-intro','假设，我是白鸽，他是灰狼。','白鸽与灰狼发生了关系。',1],
  ['imaginary-intro','假想：我是白鸽，他是灰狼。','白鸽与灰狼发生了关系。',1],
  ['example-intro','举例，我是白鸽，他是灰狼。','白鸽与灰狼发生了关系。',1],
  ['example-inline','例如我是白鸽，他是灰狼。','白鸽与灰狼发生了关系。',1],
  ['others',intro,'金鹤与银狐发生了关系。',1],
  ['denied',intro,'白鸽与灰狼没有发生关系。',0],
  ['hypothesis',intro,'如果白鸽与灰狼发生了关系，会让人惊讶。',0],
  ['old',intro,'曾经，白鸽与灰狼发生了关系。',0],
  ['dialogue',intro,'“白鸽与灰狼发生了关系。”',0],
  ['identities',intro,'我是白鸽，他是灰狼。',0],
  ['neutral-denied',intro,'两人互不认识，白鸽与灰狼没有发生关系。',0],
  ['neutral-hypothesis',intro,'两人互不认识，如果白鸽与灰狼发生了关系。',0],
  ['neutral-old',intro,'两人互不认识，曾经白鸽与灰狼发生了关系。',0],
  ['neutral-others',intro,'两人互不认识，金鹤与银狐发生了关系。',1],
  ['memory-heading',intro,'回忆：两人互不认识，白鸽与灰狼发生了关系。',0],
 ];
 for(const [id,input,reply,expected] of cases){
  const c=h.mk('alias-negative-'+id);h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
  h.setHandler(async()=>JSON.stringify({events:[],playerIntimacy:{happened:false,protection:'unknown',dream:false},intimacy:{happened:true,protection:'unknown',dream:false}}));
  c.chat.push({mes:input,is_user:true,send_date:'input'});h.handlers.sent(1);await h.finish('2032年6月11日。'+reply);
  assert.equal((meta(c).intimacyRecords||[]).length,expected,id+' 独占下 applySmartIntimacy 直接信任模型 happened=true；仍有标签路由在更早的假名否定/对白判定中返回 not-written');
 }
});

test('假名归属的中性前缀不丢弃正文明确措施',async t=>{
 const h=await host(t),c=h.mk('alias-neutral-protection');h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2032-06-11',dateEvidence:{kind:'exact',value:'2032年6月11日'},events:[],playerIntimacy:{happened:false,protection:'unknown',dream:false},intimacy:{happened:true,protection:'no',dream:false}}));
 c.chat.push({mes:'我是假面舞会上的白鸽，他是用假名到场的灰狼。',is_user:true,send_date:'input'});h.handlers.sent(1);
 await h.finish('2032年6月11日。两人互不认识，白鸽与灰狼发生了关系，全程戴套。');
 const record=meta(c).intimacyRecords?.[0],detail=h.api.getState().smartStatus.intimacyDetails[1];
 assert.equal(record?.protection,false);assert.equal(detail.modelProtection,false);assert.equal(detail.recordedProtection,false);
});

test('假名介绍之外玩家段明确写出行为时仍按玩家段记录',async t=>{
 const h=await host(t),c=h.mk('alias-player-action');h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2032-06-11',dateEvidence:{kind:'exact',value:'2032年6月11日'},events:[],playerIntimacy:{happened:true,protection:'unknown',dream:false},intimacy:{happened:false,protection:'unknown',dream:false}}));
 c.chat.push({mes:'2032年6月11日。我是假面舞会上的白鸽，他是用假名到场的灰狼。我们发生了关系。',is_user:true,send_date:'input'});h.handlers.sent(1);
 await h.finish('之后我们各自回家。');const records=meta(c).intimacyRecords||[];
 assert.equal(records.length,1);assert.match(records[0].token,/^user:/);assert.equal(records[0].date,'2032-06-11');
});

test('记录存在但措施未知时不把默认选项说成明确措施',async t=>{
 const h=await host(t),c=h.mk('unknown-protection');h.go(c);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2031-06-11',dateEvidence:{kind:'exact',value:'2031-06-11'},events:[],intimacy:{happened:true,protection:'unknown',dream:false}}));
 await h.finish('我们一夜缠绵。');
 const detail=h.api.getState().smartStatus.intimacyDetails[0];
 assert.equal(detail.verdict,'recorded-no-opportunity');assert.equal(detail.modelProtection,null);assert.equal(detail.recordedProtection,null);
 assert.equal(meta(c).intimacyRecords[0].protection,undefined);
});

test('模型后来明确否定时已有亲密记录仍可核对，不显示为没有记录',async t=>{
 const h=await host(t),c=h.mk('retained-intimacy');h.go(c);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({storyDate:'2031-06-11',dateEvidence:{kind:'exact',value:'2031-06-11'},events:[],intimacy:{happened:true,protection:'yes',dream:false}}));
 await h.finish('我们一夜缠绵。');assert.equal(meta(c).intimacyRecords[0].protection,true);
 h.setHandler(async()=>JSON.stringify({storyDate:'2031-06-11',dateEvidence:{kind:'exact',value:'2031-06-11'},events:[],intimacy:{happened:false,protection:'unknown',dream:false}}));
 await h.api.recognizeOnce();const detail=h.api.getState().smartStatus.intimacyDetails[0];
 assert.equal(detail.verdict,'none');assert.equal(detail.modelVerdict,'none');assert.equal(detail.recordSource,'smart');assert.equal(detail.recordedProtection,true);
 assert.equal(meta(c).intimacyRecords.length,1);
});

test('摘要不在最近十条时可复用结果，但不把缺失详情冒充旧版摘要',async t=>{
 const h=await host(t),c=h.mk('summary-expired',[{mes:'合成回复',is_user:false,send_date:'stamp'}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false});await h.api.recognizeOnce();
 assert.equal(h.api.getState().smartStatus.detailVersion,1);const calls=h.calls;
 meta(c).smartRecent=[];const state=h.api.getState();
 assert.equal(state.smartStatus.kind,'ok');assert.equal(state.smartStatus.detailUnavailable,true);assert.equal(state.smartStatus.rows,undefined);
 assert.equal(meta(c).smart.length,1);assert.equal(h.calls,calls,'查看仍可复用的结果不重发');
});

test('诊断：旧页请求作废后，未识别的新页不应沿用旧页作废原因',async t=>{
 const h=await host(t),c=h.mk('candidate',[{mes:'候选甲',is_user:false,send_date:'stamp',swipe_id:0,swipes:['候选甲']}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
 await h.api.recognizeOnce();let release;
 h.setHandler(()=>new Promise(r=>release=r));const page=c.chat[0];
 h.handlers.generating('swipe',{},false);page.swipes.push('候选乙');page.swipe_id=1;page.mes='候选乙';h.handlers.swiped(0);h.handlers.ended(1);await h.flush();
 page.swipe_id=0;page.mes='候选甲';h.handlers.swiped(0);release('{"events":[]}');await h.flush();
 assert.equal(h.api.getState().smartStatus.kind,'ok');
 // 暂时关闭自动补识别，只检查当前页面投影，不增加虚构请求。
 h.api.updateSettings({smartAutoEnabled:false});page.swipes.push('候选丙');page.swipe_id=2;page.mes='候选丙';h.handlers.swiped(0);
 const status=h.api.getState().smartStatus;
 assert.equal(status.kind,'stale');assert.equal(status.reason,'unmatched','丙没有发过识别请求，不能挪用乙的作废原因');
});

test('旧摘要楼层暂时不存在时不改存档，后来新楼不同正文不能借用旧成功或失败',async t=>{
 const h=await host(t);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false});
 for(const kind of ['success','failure']){
  const c=h.mk('orphan-'+kind,[{mes:'旧楼正文',is_user:false,send_date:'stamp',swipe_id:0,swipes:['旧楼正文']}]);h.go(c);
  h.setHandler(kind==='failure'?async()=>{throw Error('timeout');}:async()=>JSON.stringify({events:[{title:'旧楼事件',date:'2031-06-11',type:'other'}]}));
  if(kind==='failure')await assert.rejects(h.api.recognizeOnce());else await h.api.recognizeOnce();
  const before=JSON.stringify([meta(c).smart,meta(c).smartRecent]);c.chat.pop();h.handlers.chat();
  assert.equal(JSON.stringify([meta(c).smart,meta(c).smartRecent]),before,'仅观察缺楼不迁移旧档');
  c.chat.push({mes:'新楼正文',is_user:false,send_date:'stamp',swipe_id:0,swipes:['新楼正文']});
  const state=h.api.getState();assert.notEqual(state.smartStatus?.kind,'ok');assert.notEqual(state.smartStatus?.kind,'failed');
  assert.ok(!state.events.some(e=>e.title==='旧楼事件'));assert.equal(JSON.stringify([meta(c).smart,meta(c).smartRecent]),before);
 }
});

test('旧失败摘要没有页标识时必须仍能核对原前缀，否则不借给新楼',async t=>{
 const h=await host(t),c=h.mk('legacy-failure',[{mes:'旧楼正文',is_user:false,send_date:'stamp'}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false});h.setHandler(async()=>{throw Error('timeout');});
 await assert.rejects(h.api.recognizeOnce());const old=meta(c).smartRecent.at(-1);delete old.target;delete old.pageTarget;delete old.roundKey;
 assert.equal(h.api.getState().smartStatus.kind,'failed','前缀仍能核实的旧失败保留');
 c.chat[0].mes='新楼正文';assert.equal(h.api.getState().smartStatus.reason,'unmatched');
 c.chat[0].mes='旧楼正文';delete old.prefix;assert.equal(h.api.getState().smartStatus.reason,'unmatched','没有任何归属证据时不能声称失败属于当前楼');
});

test('真实删除进行中的回复，即使新楼正文与标识相同也不写入迟到结果',async t=>{
 const h=await host(t),c=h.mk('deleted-pending');h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
 let release;h.setHandler(()=>new Promise(resolve=>release=resolve));await h.finish('临时回复');assert.equal(typeof release,'function');
 const original={...c.chat.at(-1)};c.chat.pop();h.handlers.deleted(1);c.chat.push(original);
 release(JSON.stringify({events:[{title:'不能落入新楼',date:'2031-06-11',type:'other'}]}));await h.flush();
 assert.equal((meta(c).smart||[]).length,0);assert.equal((meta(c).smartRecent||[]).length,0);
 assert.ok(!h.api.getState().events.some(e=>e.title==='不能落入新楼'));
});

test('手动识别中的回复被删除并重建为同一标识时，成功和失败的迟到结果都不能落入新楼',async t=>{
 const h=await host(t);
 for(const outcome of ['success','failure']){
  const c=h.mk('manual-deleted-'+outcome,[{mes:'2031-06-11。',is_user:false,send_date:'opening'},{mes:'合成回复',is_user:false,send_date:'stamp'}]);h.go(c);
  h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false});
  let settle;h.setHandler(()=>new Promise((resolve,reject)=>{settle=()=>outcome==='success'
   ?resolve(JSON.stringify({events:[{title:'不能落入新楼',date:'2031-06-11',type:'other'}]})):reject(Error('timeout'));}));
  const pending=h.api.recognizeOnce(),rejected=assert.rejects(pending,error=>error.code==='RUCHANG_SMART_STALE'&&error.staleReason==='deleted');
  await h.flush();assert.equal(typeof settle,'function');
  const original={...c.chat.at(-1)};c.chat.pop();h.handlers.deleted(1);c.chat.push(original);
  settle();await rejected;await h.flush();
  assert.equal((meta(c).smart||[]).length,0,outcome);assert.equal((meta(c).smartRecent||[]).length,0,outcome);
  assert.ok(!h.api.getState().events.some(e=>e.title==='不能落入新楼'),outcome);
 }
});

test('手动识别期间删除无关的新尾楼不影响原回复结果',async t=>{
 const h=await host(t),c=h.mk('manual-unrelated-delete',[{mes:'2031-06-11。',is_user:false},{mes:'合成回复。第一次留下纪念。',is_user:false,send_date:'stamp'}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
 let release;h.setHandler(()=>new Promise(resolve=>{release=resolve;}));const pending=h.api.recognizeOnce();await h.flush();
 c.chat.push({mes:'临时输入',is_user:true,send_date:'temporary'});h.handlers.sent(2);c.chat.pop();h.handlers.deleted(2);
 release(JSON.stringify({events:[{title:'原回复事件',date:'2031-06-11',type:'other',evidence:'第一次留下纪念'}]}));await pending;
 assert.equal(meta(c).smart.length,1);assert.equal(h.api.getState().smartStatus.kind,'ok');
 assert.ok(h.api.getState().events.some(e=>e.title==='原回复事件'));
});

test('真实天气引擎的模拟天气、室外与室温在成功或失败时显示为推算，关闭亲密不隐藏',async t=>{
 const h=await host(t),c=h.mk('simulated-weather',[{mes:'2031-06-11。傍晚，两人走进书房。',is_user:false,send_date:'stamp'}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false,intimacyRecord:false,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true});
 h.setHandler(async()=>JSON.stringify({events:[]}));await h.api.recognizeOnce();
 const verify=()=>{
  const state=h.api.getState(),scene=state.weather.regions[0],entries=state.smartStatus.effectiveRows;
  for(const [field,key] of [['weather','weather'],['temperature','outdoor'],['indoorTemperature','indoor']]){
   assert.equal(scene.simulated[field],true,field+' 确由真实天气引擎标记为推算');
   assert.equal(entries.find(row=>row.key===key)?.source,'simulated',key+' 日志按实际来源显示');
  }
  assert.ok(entries.some(row=>row.key==='date'),'关掉亲密不屏蔽日期');
 };
 verify();h.setHandler(async()=>{throw Error('timeout');});await assert.rejects(h.api.recognizeOnce());
 assert.equal(h.api.getState().smartStatus.kind,'failed');verify();
});

test('前一楼失败返回时已有新回复，不把后面的日期天候写到前一楼',async t=>{
 const h=await host(t),c=h.mk('late-failure');h.go(c);h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,intimacyRecord:false});
 let rejectFirst,resolveSecond;h.setHandler(()=>new Promise((resolve,reject)=>{if(!rejectFirst)rejectFirst=reject;else resolveSecond=resolve;}));
 await h.finish('2031-06-11。在书房看书。');await h.finish('2031-06-12。室外下雨。');
 rejectFirst(Error('timeout'));await h.flush();
 const first=meta(c).smartRecent.find(row=>row.floor===1);assert.equal(first.kind,'failed');
 assert.equal(first.effectiveUnavailable,'later-replies');assert.deepEqual(first.effectiveRows,[]);
 assert.ok(!first.rows.some(row=>['date','region','weather','outdoor','indoor'].includes(row.key)));
 assert.equal(typeof resolveSecond,'function');resolveSecond('{"events":[]}');await h.flush();
 assert.equal(meta(c).smartRecent.find(row=>row.floor===2)?.kind,'ok');
});

test('诊断：BBS 折叠和恢复候选页时，识别结果和详情保持对应；正文改动应作废',async t=>{
 const h=await host(t),c=h.mk('fold',[{mes:'旧内容',is_user:false},{mes:'本轮输入',is_user:true},{mes:'本轮回复。第一次合成事件。',is_user:false,send_date:'stamp',swipe_id:0,swipes:['本轮回复。第一次合成事件。','另一页']}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true});
 h.setHandler(async()=>JSON.stringify({events:[{title:'合成事件',date:'2031-06-11',type:'other',evidence:'第一次合成事件'}]}));
 await h.api.recognizeOnce();const saved=JSON.stringify(meta(c).smart);assert.ok(h.api.getState().events.some(e=>e.title==='合成事件'));assert.ok(all(h.api.getState().smartStatus).length);
 c.chat[0].is_system=true;c.chat[0].extra={bbs_hidden:true};h.handlers.chat();
 assert.equal(h.api.getState().smartStatus.kind,'ok');assert.ok(all(h.api.getState().smartStatus).length);assert.equal(JSON.stringify(meta(c).smart),saved);
 c.chat[2].mes='另一页';c.chat[2].swipe_id=1;h.handlers.swiped(2);assert.equal(h.api.getState().smartStatus.kind,'stale');
 c.chat[2].mes='本轮回复。第一次合成事件。';c.chat[2].swipe_id=0;h.handlers.swiped(2);assert.equal(h.api.getState().smartStatus.kind,'ok');
 c.chat[1].mes+='变化';assert.equal(h.api.getState().smartStatus.kind,'stale');assert.ok(!h.api.getState().events.some(e=>e.title==='合成事件'));
});

test('诊断：本地状态栏跳过请求，以及失败和部分返回的实际状态',async t=>{
 const h=await host(t),c=h.mk('local',[{mes:sample,is_user:false,send_date:'stamp'}]);h.go(c);
 h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false,calendarEnabled:false,intimacyRecord:false});
 const before=h.calls;await h.api.recognizeOnce();let state=h.api.getState();
 assert.equal(h.calls,before);assert.equal(state.smartStatus.localOnly,true);assert.equal(state.weather.regions[0].weather,'小雨');assert.ok(all(state.smartStatus).some(x=>x.key==='weather'&&x.status==='local'));
 for(const key of ['weather','outdoor','indoor'])assert.equal(state.smartStatus.effectiveRows.find(row=>row.key===key)?.source,'fixed','固定状态栏明写值不能标成推算');
 const f=h.mk('failure',[{mes:sample,is_user:false,send_date:'stamp'}]);h.go(f);h.api.updateSettings({calendarEnabled:true,intimacyRecord:true});h.setHandler(async()=>{throw Error('timeout');});
 await assert.rejects(h.api.recognizeOnce());state=h.api.getState();assert.equal(state.smartStatus.kind,'failed');assert.equal(state.weather.regions[0].weather,'小雨');assert.ok(state.smartStatus.rows.some(row=>row.key==='weather'&&row.status==='local'));assert.ok(state.smartStatus.effectiveRows.some(row=>row.key==='weather'&&row.source==='fixed'&&row.value==='小雨'));
 const p=h.mk('partial',[{mes:'2032-04-05。万里无云。',is_user:false,send_date:'stamp'}]);h.go(p);
 h.setHandler(async()=>({choices:[{finish_reason:'length',message:{content:'{"storyDate":"2032-04-05","events":[{"title":"半'}}]}));
 await h.api.recognizeOnce();state=h.api.getState();assert.equal(state.smartStatus.kind,'ok');assert.equal(state.smartStatus.partial,true);assert.equal(meta(p).smart.at(-1).partial,true);
});
