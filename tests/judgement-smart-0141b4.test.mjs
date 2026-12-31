import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {judgeIntimacy,considerPregnancy,pregnancyDetails,tryManualPregnancy} from '../pregnancy.js';
import {smartExcerpt,cleanForSmart,recognize,testSmartConnection,SMART_TEST_PROMPT} from '../smart.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

// 周期：1月1日来经期、28天一轮、经期5天 → 1月14日排卵
const settings={enabled:true,cycleEnabled:true},date='2026-01-28',ovulation='2026-01-14';
const cycle={enabled:true,seed:'view',anchorDate:'2026-01-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:0.5,conceivedDate:null}};
const chat=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}];

test('查看判定：新判定只存概率、阶段、措施出处和来源；不给怀没怀上和随机数；看几次都不改数据',()=>{
 const data={};
 assert.equal(considerPregnancy(data,chat,'c','p',cycle,settings,ovulation,0,'sent'),true);
 const saved=data.pregnancyAttempts[0];
 assert.deepEqual([saved.p,saved.phase,saved.prot,saved.src],[0.5,'ovulation','switch-off','story']);
 assert.doesNotMatch(JSON.stringify(saved),/性关系/,'no message text stored');
 const before=structuredClone(data);
 const view=pregnancyDetails(data,chat,'c','p',cycle,settings,date,[{date:ovulation,source:'story'}]);
 assert.equal(view.status,'ok');
 assert.deepEqual(view.days,[{date:ovulation,sources:['story'],judged:true,count:1,probability:0.5,phase:'ovulation',protection:'switch-off'}]);
 assert.doesNotMatch(JSON.stringify(view),/conceived|roll/,'never reveals the result or the die');
 pregnancyDetails(data,chat,'c','p',{...cycle,pregnancy:{...cycle.pregnancy,probability:1}},settings,date,[]);
 assert.deepEqual(data,before,'viewing writes nothing and never rolls');
 // 明写的措施和开关分得清
 const guarded={...cycle,pregnancy:{...cycle.pregnancy,protection:true,protectedRate:0.1}};
 const g={};judgeIntimacy(g,chat,'c','p',guarded,settings,{date:ovulation,token:'manual:a',source:'manual'});
 assert.deepEqual([g.pregnancyAttempts[0].p,g.pregnancyAttempts[0].prot,g.pregnancyAttempts[0].src],[0.05,'switch-on','manual']);
 const y={};judgeIntimacy(y,chat,'c','p',guarded,settings,{date:ovulation,token:'manual:b',protection:false,source:'smart'});
 assert.deepEqual([y.pregnancyAttempts[0].p,y.pregnancyAttempts[0].prot],[0.5,'story-no']);
 // 自定义或 ABO 周期只用固定概率：记作不分阶段
 const special={...cycle,kind:'custom'};const s={};judgeIntimacy(s,chat,'c','p',special,settings,{date:ovulation,token:'manual:s'});
 assert.equal(s.pregnancyAttempts[0].phase,'none');
});

test('查看判定：同一天取实际最高概率；旧判定不回填；有记录未判定；其他聊天、人设、撤回、退回日期、关记录时判的都不算',()=>{
 const never={...cycle,pregnancy:{...cycle.pregnancy,probability:0}},sure={...cycle,pregnancy:{...cycle.pregnancy,probability:1}};
 const data={};
 judgeIntimacy(data,chat,'c','p',never,settings,{date:ovulation,token:'manual:1'});
 judgeIntimacy(data,chat,'c','p',sure,settings,{date:ovulation,token:'manual:2'});
 // 旧版判定：没有 p/phase/prot
 data.pregnancyAttempts.push({chat:'c',persona:'p',token:'manual:old',date:'2026-01-05',conceived:false});
 // 其他聊天、其他人设、撤回的消息、关记录时判的
 data.pregnancyAttempts.push({chat:'other',persona:'p',token:'manual:x',date:'2026-01-20',conceived:false,p:0.3});
 data.pregnancyAttempts.push({chat:'c',persona:'other',token:'manual:y',date:'2026-01-21',conceived:false,p:0.3});
 data.pregnancyAttempts.push({chat:'c',persona:'p',token:'msg:gone',date:'2026-01-22',conceived:false,p:0.3});
 data.pregnancyAttempts.push({chat:'c',persona:'p',token:'manual:off',date:'2026-01-23',conceived:false,p:0.3,unrecorded:true});
 const view=pregnancyDetails(data,[],'c','p',never,settings,date,[{date:'2026-01-26',source:'smart'}]);
 assert.deepEqual(view.days.map(d=>d.date),['2026-01-26',ovulation,'2026-01-05']);
 assert.deepEqual(view.days[0],{date:'2026-01-26',sources:['smart'],judged:false},'recorded but not judged');
 assert.equal(view.days[1].probability,1,'same day shows the real highest chance');
 assert.deepEqual(view.days[1].sources,['manual']);
 assert.equal(view.days[2].legacy,true);assert.equal(Object.hasOwn(view.days[2],'probability'),false,'old judgement is not back-filled');
 // 剧情日退回：之后的不算
 assert.deepEqual(pregnancyDetails(data,[],'c','p',never,settings,'2026-01-10',[]).days.map(d=>d.date),['2026-01-05']);
 assert.equal(pregnancyDetails(data,[],'c','p',never,settings,null).status,'no-date');
 assert.equal(pregnancyDetails({},[],'c','p',never,settings,date,[]).status,'no-record');
 assert.equal(pregnancyDetails(data,[],'c','p',never,{...settings,enabled:false},date).status,'disabled');
 // 验孕棒照旧
 assert.equal(tryManualPregnancy(data,[],'c','p',never,settings,date).reason,'conceived');
});

test('副 API 固定只取当前一轮，保留清洗、开场和连续回复边界，旧轮数不改变默认额度',()=>{
 const long='他们走过长街。'.repeat(500);
 const msgs=[
  {mes:'开场：2030年1月1日，甲城，晴。',is_user:false},
  {mes:'第一句',is_user:true},{mes:'回复一',is_user:false},
  {mes:'第二句',is_user:true},{mes:'回复二a',is_user:false},{mes:'回复二b',is_user:false},
  {mes:'旁白',is_system:true},
  {mes:'第三句',is_user:true},{mes:`<think>先想想剧情</think>【1月3日 · 乙城 · 小雨】\n${long}<!-- 作者备注 -->\n<draft>草稿</draft><b>正文加粗</b>`,is_user:false},
 ];
 for(const old of [1,2,5,20]) {
  const current=smartExcerpt(msgs,{smartEnabled:true,smartRounds:old});
  assert.equal(current.rounds,1);assert.equal(current.budget,20_000);assert.equal(current.omitted,0);
  assert.equal(Object.hasOwn(current,'legacy'),false);
  assert.deepEqual(current.recent.map(m=>m.mes.slice(0,4)),['第三句','【1月3'],`old value ${old} does not change the round`);
  assert.doesNotMatch(current.excerpt,/开场|第一句|回复一|第二句|回复二/);
 }
 const last=smartExcerpt(msgs,{smartEnabled:true,smartRounds:2}).recent.at(-1).mes;
 assert.ok(last.includes(long),'old settings use the full default without a per-message 2000 cut');
 assert.match(last,/【1月3日 · 乙城 · 小雨】/);assert.match(last,/<b>正文加粗<\/b>/,'story markup is kept');
 assert.doesNotMatch(last,/先想想剧情|作者备注|草稿/);assert.equal(cleanForSmart('<thinking>x</thinking>正文'),'正文');
 for(const tag of ['思考','思维链','草稿','审查','自检','计划'])
  assert.equal(cleanForSmart(`<${tag}>隐藏</${tag}>正文`),'正文',`${tag} tag is removed without relying on ASCII word boundaries`);
 assert.equal(cleanForSmart('<思考 mode="private">隐藏</思考>正文'),'正文');
 const status='<mise-en-scene>NOW｜2032-04-05｜合成城｜小雨</mise-en-scene>';
 assert.equal(cleanForSmart('~~~draft\n私稿\n~~~\n<analysis />\n<b>正文</b>\n'+status),`<b>正文</b>\n${status}`);
 assert.equal(cleanForSmart('<think>未闭合私稿\n<content><b>正文</b></content>\n'+status),`<content><b>正文</b></content>\n${status}`);
 assert.equal(cleanForSmart('```analysis\n只有未闭合的草稿'), '');
 assert.equal(cleanForSmart('<content><draft>只有草稿</draft></content>'), '');
 const opening=smartExcerpt([{mes:'开场甲',is_user:false},{mes:'连续开场乙',is_user:false}],{});
 assert.deepEqual(opening.recent.map(m=>m.mes),['开场甲','连续开场乙'],'opening and consecutive replies share their actual round');
 const unread={is_user:false,get mes(){throw new Error('older history must not be read');}};
 const bounded=smartExcerpt([unread,{mes:'当前问题',is_user:true},{mes:'当前回复',is_user:false}],{});
 assert.deepEqual(bounded.recent.map(m=>m.mes),['当前问题','当前回复'],'history before the last user boundary is not cleaned or copied');
 const emptyBoundary=smartExcerpt([{mes:'旧问',is_user:true},{mes:'旧答',is_user:false},{mes:'<think>空玩家输入</think>',is_user:true},{mes:'新答',is_user:false}],{smartRounds:5});
 assert.deepEqual(emptyBoundary.recent.map(m=>m.mes),['新答'],'a cleaned-empty user message still starts a new round');
 for(const current of ['', '<草稿>只有草稿</草稿>']) {
  const empty=smartExcerpt([{mes:'旧问',is_user:true},{mes:'旧答',is_user:false},{mes:current,is_user:true}],{});
  assert.deepEqual(empty.recent,[]);assert.equal(empty.excerpt,'','an empty current round never falls back to old history');
 }
});

test('副 API 当前轮过长时只保留后 20000 字正文；新旧用户默认完全相同且提示不占正文额度',()=>{
 const messages=[{mes:'更早问题',is_user:true},{mes:'更早回复'.repeat(1000),is_user:false},{mes:'当前问题',is_user:true},{mes:'长'.repeat(40000),is_user:false}];
 const note='（当前一轮太长，只保留了后面部分）\n';
 const excerpts=[
  smartExcerpt(messages,{}),
  smartExcerpt(messages,{smartEnabled:true}),
  smartExcerpt(messages,{smartEnabled:true,smartRounds:20}),
 ];
 for(const current of excerpts){
  assert.equal(current.rounds,1);assert.equal(current.budget,20_000);assert.equal(current.inputChars,20_000);assert.equal(current.truncated,true);
  assert.ok(current.excerpt.startsWith(note));assert.equal(current.excerpt.slice(note.length).length,20_000,'截尾提示不扣正文额度');
  assert.doesNotMatch(current.excerpt,/更早问题|更早回复|当前问题/);assert.equal(Object.hasOwn(current,'legacy'),false);
 }
 assert.deepEqual(excerpts[1],excerpts[0]);assert.deepEqual(excerpts[2],excerpts[0]);
});

test('识别请求只带当前轮并要求只收当前回复新增事件；隐私开关和非枚举状态保留',async()=>{
 const prompts=[];
 const ctx=withDirectMock({generateRaw:async({prompt})=>{prompts.push(prompt);return '{"storyDate":null,"events":[]}';}});
 const msgs=[{mes:'第一句',is_user:true},{mes:'回复一',is_user:false},{mes:'第二句',is_user:true},{mes:'回复二',is_user:false}];
 const on=await recognize(withDirectMock(ctx),{enabled:true,smartEnabled:true,smartRounds:1},msgs);
 assert.doesNotMatch(prompts[0],/第一句|回复一/);assert.match(prompts[0],/第二句[\s\S]*回复二/);assert.match(prompts[0],/最后一条角色回复中新发生/);assert.match(prompts[0],/intimacy/);
 assert.deepEqual(on.intimacy,{missing:true});assert.equal(Object.keys(on).includes('omitted'),false,'range info is not enumerable');
 assert.equal(on.inputChars,'第二句回复二'.length);assert.equal(on.truncated,false);
 for(const key of ['inputChars','truncated'])assert.equal(Object.getOwnPropertyDescriptor(on,key).enumerable,false);
 const off=await recognize(withDirectMock(ctx),{enabled:true,smartEnabled:true,smartRounds:9,intimacyRecord:false},msgs);
 assert.doesNotMatch(prompts[1],/第一句|回复一|intimacy|性关系/);assert.match(prompts[1],/第二句[\s\S]*回复二/);
 assert.equal(Object.hasOwn(off,'intimacy'),false);
 const eventCtx=withDirectMock({generateRaw:async()=>JSON.stringify({storyDate:'2030-01-02',events:[
  {title:'特别的一天',date:'2029-12-31',type:'other'},
  {title:'角色甲的生日',date:'2030-01-01',type:'birthday'},
  {title:'角色甲的生日',date:'2030-01-02',type:'birthday'}]})});
 const events=await recognize(withDirectMock(eventCtx),{enabled:true,smartEnabled:true},[
  {mes:'2030-01-01。今天是角色甲的生日。',is_user:false},{mes:'继续',is_user:true},{mes:'2030-01-02。今天是角色甲的生日，两人把这一刻记在心里。',is_user:false}]);
 assert.deepEqual(events.events.map(event=>[event.title,event.date]),[
  ['特别的一天','2029-12-31'],['角色甲的生日','2030-01-02']],
 'model summaries and other historical dates stay valid; only a birthday date contradicted by this round is rejected');
});

test('末条角色回复只剩草稿时不提升玩家或同轮早先回复，仍保留本轮日期和天候',async()=>{
 const prompts=[],opts={enabled:true,smartEnabled:true,smartInputChars:200};
 const context=withDirectMock({generateRaw:async({prompt})=>{prompts.push(prompt);return {
  storyDate:'2032-04-05',events:[{title:'初见',date:'2032-04-05',type:'first_meet'}],
  weatherRegions:[{region:'合成城',weather:'晴'}],intimacy:{happened:true,protection:'no',dream:false},
 };}});
 const user={mes:'2032-04-05。地点：合成城。天气晴。',is_user:true};
 const last={mes:'<content><think>私稿</think></content>',is_user:false};
 for(const messages of [[user,last],[user,{mes:'同轮早先的回复',is_user:false},last]]){
  const result=await recognize(withDirectMock(context),opts,messages);
  assert.equal(result.storyDate,'2032-04-05');assert.deepEqual(result.events,[]);
  assert.deepEqual(result.weatherRegions,[{region:'合成城',place:'',room:'',weather:'晴',temperature:null}]);
  assert.deepEqual(result.intimacy,{happened:false,protection:null,dream:false});
  assert.match(prompts.at(-1),/最后没有可用的角色回复/);assert.doesNotMatch(prompts.at(-1),/"intimacy"|私稿/);
 }
 const manual=await recognize(withDirectMock(context),opts,[{mes:'我们一夜缠绵。',is_user:true}]);
 assert.match(prompts.at(-1),/只判断“当前玩家输入（不是角色回复）”这一段/);
 assert.deepEqual(manual.intimacy,{happened:true,protection:false,dream:false});
 assert.deepEqual(manual.events,[]);
 await assert.rejects(recognize(withDirectMock(context),opts,[last]),/没有可识别的聊天内容/);
 assert.equal(prompts.length,3,'only calls with readable current-round content are sent');
});

test('智能日期只接受本轮时间证据，旧响应兼容且拒绝日期不影响其他字段',async()=>{
 const run=async(text,reply,dateContext={})=>recognize(withDirectMock({generateRaw:async({prompt})=>{assert.match(prompt,/dateEvidence/);return JSON.stringify(reply);}}),{enabled:true,smartEnabled:true},[{mes:text,is_user:false}],null,null,null,{dateContext});
 let result=await run('2032-04-05。钟声响起。',{storyDate:'2032-04-05',events:[]});
 assert.equal(result.storyDate,'2032-04-05','old response without evidence remains compatible when locally proven');
 result=await run('高三开学，众人来到礼堂。',{storyDate:'2032-09-01',dateEvidence:{kind:'exact',value:'2032-09-01'},events:[{title:'特别的一天',date:'2032-09-01',type:'other'}],intimacy:{happened:false,protection:'unknown'}});
 assert.equal(result.storyDate,null);assert.equal(result.events[0].title,'特别的一天');assert.equal(result.intimacy.happened,false);assert.equal(Object.keys(result).includes('dateEvidence'),false);
 result=await run('地点：合成城。天气晴。',{storyDate:'2032-09-01',events:[],weatherRegions:[{region:'合成城',weather:'晴'}]});
 assert.equal(result.storyDate,null);assert.deepEqual(result.weatherRegions,[{region:'合成城',place:'',room:'',weather:'晴',temperature:null}]);
 for(const text of ['生日：2032-04-05。','回忆起2032-04-05。','计划在2032-04-05出发。','梦里来到2032-04-05。','示例：2032-04-05。']) {
  result=await run(text,{storyDate:'2032-04-05',events:[]});assert.equal(result.storyDate,null,text);
 }
 result=await run('3月14日，窗外有风。',{storyDate:'2026-03-14',dateEvidence:{kind:'month_day',value:'3月14日'},events:[]},{date:'2026-03-14',reliable:true,locked:false});
 assert.equal(result.storyDate,'2026-03-14');
 result=await run('3月14日，窗外有风。',{storyDate:'2030-03-14',events:[]},{date:'2026-03-14',reliable:true,locked:false});assert.equal(result.storyDate,null,'month/day cannot invent another year');
 result=await run('次日，众人继续前行。',{storyDate:'2026-03-15',events:[]},{date:'2026-03-15',reliable:true,locked:false});assert.equal(result.storyDate,'2026-03-15');
 result=await run('次日，众人继续前行。',{storyDate:'2026-03-16',events:[]},{date:'2026-03-15',reliable:true,locked:false});assert.equal(result.storyDate,null,'locally advanced day is not counted twice');
 result=await run('暮春，花开正盛。',{storyDate:'2026-05-01',events:[]},{date:'2026-05-01',reliable:true,locked:false});assert.equal(result.storyDate,null,'season alone is not an exact date');
 result=await run('2032-04-05。',{storyDate:'2032-04-05',events:[]},{date:'2026-01-01',reliable:true,locked:true});assert.equal(result.storyDate,null,'manual lock rejects smart date only');
 let sent='';await recognize(withDirectMock({generateRaw:async({prompt})=>{sent=prompt;return '{"storyDate":null,"events":[]}';}}),{enabled:true,smartEnabled:true},
  [{mes:'继续',is_user:true},{mes:'长'.repeat(10000),is_user:false}],null,null,null,{dateContext:{date:'2030-04-01',reliable:false,locked:false},openingTime:{kind:'year',year:2030,season:'春'}});
 const [rules,story]=sent.split('剧情：\n');
 assert.match(rules,/2030/,'开场时间约束仍生效');
 assert.equal(story,'继续\n---\n'+'长'.repeat(10000),'旧开关用户的一万字正文不应被开场提示挤掉或截断');
});

test('测试连接：同一条请求路径、固定短文；连上、格式不对、失败分开；不重试，进行中再点无效',async()=>{
 const seen=[];let reply='{"storyDate":null,"events":[]}';let gate=null;
 const ctx=withDirectMock({generateRaw:async({prompt})=>{seen.push(prompt);if(gate)await gate;if(reply instanceof Error)throw reply;return reply;}});
 const opts={enabled:true,smartEnabled:true};
 assert.deepEqual(await testSmartConnection(ctx,opts),{status:'ok'});
 assert.equal(seen[0],SMART_TEST_PROMPT);assert.ok(SMART_TEST_PROMPT.length<120);
 reply='好的';assert.deepEqual(await testSmartConnection(ctx,opts),{status:'format'});
 reply=new Error('HTTP 401');const failed=await testSmartConnection(ctx,opts);
 assert.equal(failed.status,'failed');assert.equal(seen.length,3,'no automatic retry');
 let open;gate=new Promise(r=>open=r);reply='{}';
 const first=testSmartConnection(ctx,opts);
 assert.deepEqual(await testSmartConnection(ctx,opts),{status:'busy'});
 open();assert.equal((await first).status,'ok');assert.equal(seen.length,4);
 await assert.rejects(testSmartConnection(ctx,{enabled:true,smartEnabled:false}),/开启智能识别/);
 // 所选模型照样生效：独立接口带上该连接的模型
 const bodies=[];const oldFetch=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{bodies.push(JSON.parse(init.body));return {ok:true,json:async()=>({choices:[{message:{content:'{"storyDate":null}'}}]})};};
 try {
  const r=await testSmartConnection({}, {enabled:true,smartEnabled:true,smartProfileId:'ruchang-custom:1',smartModels:{'ruchang-custom:1':'picked-model'}},{url:'https://api.example.com/v1',model:'base',key:'k'});
  assert.equal(r.status,'ok');assert.equal(bodies[0].model,'picked-model');assert.equal(bodies[0].messages[0].content,SMART_TEST_PROMPT);
 } finally { globalThis.fetch=oldFetch; }
});

// ---------- 真实宿主 ----------
const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
async function host() {
 const handlers={},shared={};
 const mk=(id,date)=>withDirectMock({chatId:id,characterId:0,groupId:null,characters:[{name:'乙',avatar:'b.png'}],name1:'甲',name2:'乙',chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',generateRaw:async()=>'{"storyDate":null,"events":[]}',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
 const ctx={active:mk(null,'2026-01-01')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(s%2Cm%2Ct%2Cmsgs)%7Breturn%20%7Bchat_completion_source%3A(s%26%26s.chat_completion_source)%7C%7C%22openai%22%2Cmodel%3Am%7C%7C%22mock-model%22%2Cmessages%3Amsgs%2Cstream%3Atrue%7D%3B%7D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__judgeApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__judgeApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 const say=(c,mes,date)=>{c.chat.push({mes:date?`${date}。${mes}`:mes,is_user:true,send_date:`${c.chatId}-${c.chat.length}`});handlers.sent(c.chat.length-1);return api.getState();};
 return {api,mk,go,say,handlers};
}
const regular={enabled:true,seed:'s',anchorDate:'2026-02-20',length:28,periodLength:5};

test('真实宿主：查看判定按聊天与档案分开，补记标手动；关掉记录亲密时不列出',async()=>{
 const {api,mk,go,say}=await host();
 const a=mk('a','2026-03-01');go(a);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0}});
 say(a,'我们发生了关系。','2026-03-02');
 api.addIntimacy('2026-03-01');
 const view=api.pregnancyDetails();
 assert.deepEqual(view.days.map(d=>[d.date,d.sources,d.judged,d.probability]),[['2026-03-02',['story'],true,0],['2026-03-01',['manual'],true,0]]);
 assert.doesNotMatch(JSON.stringify(view),/conceived|roll/);
 const b=mk('b','2026-03-05');go(b);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0}});
 assert.equal(api.pregnancyDetails().status,'no-record','another chat sees nothing');
 go(a);api.updateSettings({intimacyRecord:false});
 assert.deepEqual(api.pregnancyDetails(),{status:'record-off',days:[]});
});

test('真实宿主：最近识别只保留十轮摘要，失败原因去掉地址和密钥；测试连接不写记录也不改状态',async()=>{
 const {api,mk,go}=await host();
 const a=mk('a','2026-03-01');a.chat.push({mes:'第一句',is_user:true,send_date:'a-1'},{mes:'回复',is_user:false,send_date:'a-2'});
 const prompts=[];let reply='{"storyDate":null,"events":[]}';
 a.generateRaw=async({prompt})=>{prompts.push(prompt);if(reply instanceof Error)throw reply;return reply;};
 go(a);
 // 新打开智能识别不生成读取轮数或默认额度字段；运行时缺参直接取统一默认。
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(Object.hasOwn(api.getState().settings,'smartRounds'),false);
 assert.equal(Object.hasOwn(api.getState().settings,'smartInputChars'),false);
 assert.equal(api.getState().smartStatus,null);
 await api.recognizeOnce();
 let st=api.getState().smartStatus;
 assert.equal(st.kind,'ok');assert.equal(st.intimacy,'missing');
 assert.deepEqual(st.rows.map(r=>r.key),['date','region','weather','outdoor','indoor','events']);
 assert.equal(st.rows[0].status,'absent');
 assert.ok(a.chatMetadata.ruchang.smart.every(r=>!Object.hasOwn(r,'rows')),'diagnostic rows are separate from persistent story facts');
 const before=JSON.stringify(a.chatMetadata);
 reply='不是 JSON';
 assert.deepEqual(await api.testSmartConnection(),{status:'format'});
 assert.equal(api.getState().smartStatus.kind,'ok','a test never overwrites the real status');
 assert.equal(JSON.stringify(a.chatMetadata),before,'a test writes no records');
 assert.equal(prompts.at(-1).includes('第一句'),false,'no chat text in a test');
 reply=new Error('请求失败 https://secret.example.com/v1 Bearer sk-abcdefgh12345 回显：第一句');
 await assert.rejects(api.recognizeOnce());
 st=api.getState().smartStatus;
 assert.equal(st.kind,'failed');assert.equal(st.reason,'other');
 assert.doesNotMatch(JSON.stringify(st),/secret\.example|sk-abcdefgh|第一句|请求失败/,'only a safe category, never the raw error');
 const t=await api.testSmartConnection();
 assert.deepEqual(t,{status:'failed',reason:'other'});
 reply=new Error('独立接口请求失败（HTTP 401）；回显 sk-zzzzzzzz9999');
 assert.deepEqual(await api.testSmartConnection(),{status:'failed',reason:'auth'});
 reply=new Error('独立接口连接失败；请检查地址、网络与浏览器跨域设置。');
 await assert.rejects(api.recognizeOnce());
 assert.equal(api.getState().smartStatus.reason,'network');
 assert.equal(a.chatMetadata.ruchang.smartRecent.length,3);
 assert.doesNotMatch(JSON.stringify(a.chatMetadata.ruchang.smartRecent),/第一句|secret\.example|sk-abcdefgh|Bearer|请求失败/);
 reply='{"storyDate":null,"events":[]}';
 for(let n=0;n<11;n++){
  a.chat.push({mes:`合成楼层${n}`,is_user:false,send_date:`t${n}`});
  await api.recognizeOnce();
 }
 const log=a.chatMetadata.ruchang.smartRecent;
 assert.equal(log.length,10);assert.equal(log[0].floor,a.chat.length-10);
 assert.doesNotMatch(JSON.stringify(log),/合成楼层|第一句/);
 const loaded=await host(),clone=loaded.mk('a','2026-03-01');
 clone.chat=structuredClone(a.chat);clone.chatMetadata=JSON.parse(JSON.stringify(a.chatMetadata));
 loaded.go(clone);loaded.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(loaded.api.getState().smartStatus.position,9);
 assert.equal(loaded.api.smartStatusAt(0).floor,log[0].floor);
 assert.equal(loaded.api.smartStatusAt(10),null);
 go(a);
 api.updateSettings({smartRounds:3});assert.equal(Object.hasOwn(api.getState().settings,'smartRounds'),false,'removed selector backend ignores new writes');
});

test('真实宿主：旧范围数据不迁移也不再影响额度，且不接受修改',async()=>{
 const {api,mk,go}=await host();
 const a=mk('a','2026-03-01');a.extensionSettings.ruchang={settings:{smartEnabled:true,smartAutoEnabled:true},personas:{}};
 go(a);api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(Object.hasOwn(api.getState().settings,'smartRounds'),false,'never-selected stays unselected');
 const b=mk('b','2026-03-01');b.extensionSettings={ruchang:{settings:{smartEnabled:true,smartAutoEnabled:true,smartRounds:4},personas:{}}};
 go(b);assert.equal(api.getState().settings.smartRounds,4,'old value remains stored');
 api.updateSettings({smartRounds:1});assert.equal(api.getState().settings.smartRounds,4,'removed backend does not rewrite old data');
});
