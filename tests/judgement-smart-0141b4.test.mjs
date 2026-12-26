import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {judgeIntimacy,considerPregnancy,pregnancyDetails,tryManualPregnancy} from '../pregnancy.js';
import {smartExcerpt,cleanForSmart,recognize,testSmartConnection,SMART_TEST_PROMPT} from '../smart.js';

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

test('读取范围：按轮取，含开场白和连续消息；去掉思考和草稿但保留正文与日期地点天气；不再每条截 2000 字',()=>{
 const long='他们走过长街。'.repeat(500);
 const msgs=[
  {mes:'开场：2030年1月1日，甲城，晴。',is_user:false},
  {mes:'第一句',is_user:true},{mes:'回复一',is_user:false},
  {mes:'第二句',is_user:true},{mes:'回复二a',is_user:false},{mes:'回复二b',is_user:false},
  {mes:'旁白',is_system:true},
  {mes:'第三句',is_user:true},{mes:`<think>先想想剧情</think>【1月3日 · 乙城 · 小雨】\n${long}<!-- 作者备注 -->\n<draft>草稿</draft><b>正文加粗</b>`,is_user:false},
 ];
 const two=smartExcerpt(msgs,{smartRounds:2});
 assert.equal(two.legacy,false);assert.equal(two.omitted,0);
 assert.deepEqual(two.recent.map(m=>m.mes.slice(0,4)),['第二句','回复二a','回复二b','第三句','【1月3'],'a round is the player line plus every reply after it; system lines skipped');
 const last=two.recent.at(-1).mes;
 assert.ok(last.includes(long),'no 2000-char cut');
 assert.match(last,/【1月3日 · 乙城 · 小雨】/);assert.match(last,/<b>正文加粗<\/b>/,'story markup is kept');
 assert.doesNotMatch(two.excerpt,/先想想剧情|作者备注|草稿/);
 assert.deepEqual(smartExcerpt(msgs,{smartRounds:5}).recent[0].mes,'开场：2030年1月1日，甲城，晴。','the opening message is its own round');
 assert.equal(smartExcerpt(msgs,{smartRounds:1}).recent[0].mes,'第三句');
 assert.equal(cleanForSmart('<thinking>x</thinking>正文'),'正文');
 // 旧版就开着、没选过轮数：沿用最近 4 条、每条 2000 字
 const legacy=smartExcerpt(msgs,{});
 assert.equal(legacy.legacy,true);assert.equal(legacy.recent.length,4);assert.equal(legacy.recent.at(-1).mes.length,2000);
});

test('读取范围：太长时保留最近完整的轮，并写明省略了几轮',()=>{
 const block='字'.repeat(7000);
 const msgs=[{mes:'甲',is_user:true},{mes:block,is_user:false},{mes:'乙',is_user:true},{mes:block,is_user:false},{mes:'丙',is_user:true},{mes:block,is_user:false}];
 const r=smartExcerpt(msgs,{smartRounds:3});
 assert.equal(r.omitted,1);assert.match(r.excerpt,/^（前面还有 1 轮因篇幅省略）/);
 assert.deepEqual(r.recent.map(m=>m.mes.length),[1,7000,1,7000]);
 const huge=smartExcerpt([{mes:'问',is_user:true},{mes:'长'.repeat(40000),is_user:false}],{smartRounds:2});
 assert.equal(huge.truncated,true);assert.match(huge.excerpt,/最近一轮太长/);
 assert.ok(huge.excerpt.length<=17000);
});

test('识别请求：前几轮只作上下文；记录亲密关着时不问亲密；省略信息不写进结果的存档字段',async()=>{
 const prompts=[];
 const ctx={generateRaw:async({prompt})=>{prompts.push(prompt);return '{"storyDate":null,"events":[]}';}};
 const msgs=[{mes:'第一句',is_user:true},{mes:'回复一',is_user:false},{mes:'第二句',is_user:true},{mes:'回复二',is_user:false}];
 const on=await recognize(ctx,{enabled:true,smartEnabled:true,smartRounds:1},msgs);
 assert.doesNotMatch(prompts[0],/回复一/);assert.match(prompts[0],/第二句[\s\S]*回复二/);assert.match(prompts[0],/intimacy/);
 assert.deepEqual(on.intimacy,{missing:true});
 assert.equal(Object.keys(on).includes('omitted'),false,'range info is not enumerable');
 const off=await recognize(ctx,{enabled:true,smartEnabled:true,smartRounds:2,intimacyRecord:false},msgs);
 assert.doesNotMatch(prompts[1],/intimacy|性关系/);assert.match(prompts[1],/回复一/);
 assert.equal(Object.hasOwn(off,'intimacy'),false);
});

test('测试连接：同一条请求路径、固定短文；连上、格式不对、失败分开；不重试，进行中再点无效',async()=>{
 const seen=[];let reply='{"storyDate":null,"events":[]}';let gate=null;
 const ctx={generateRaw:async({prompt})=>{seen.push(prompt);if(gate)await gate;if(reply instanceof Error)throw reply;return reply;}};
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
 const mk=(id,date)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙',avatar:'b.png'}],name1:'甲',name2:'乙',chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
 const ctx={active:mk(null,'2026-01-01')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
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

test('真实宿主：智能识别状态只记最近一次真实识别，失败原因去掉地址和密钥；测试连接不写记录也不改状态',async()=>{
 const {api,mk,go}=await host();
 const a=mk('a','2026-03-01');a.chat.push({mes:'第一句',is_user:true,send_date:'a-1'},{mes:'回复',is_user:false,send_date:'a-2'});
 const prompts=[];let reply='{"storyDate":null,"events":[]}';
 a.generateRaw=async({prompt})=>{prompts.push(prompt);if(reply instanceof Error)throw reply;return reply;};
 go(a);
 // 新打开智能识别：默认最近 2 轮；以前就开着的不改
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(api.getState().settings.smartRounds,2);
 assert.equal(api.getState().smartStatus,null);
 await api.recognizeOnce();
 let st=api.getState().smartStatus;
 assert.equal(st.kind,'ok');assert.equal(st.intimacy,'missing');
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
 api.updateSettings({smartRounds:3});assert.equal(api.getState().settings.smartRounds,3);
 assert.throws(()=>api.updateSettings({smartRounds:0}),/1 到 20/);
});

test('真实宿主：旧版已开智能识别的不悄悄改读取范围',async()=>{
 const {api,mk,go}=await host();
 const a=mk('a','2026-03-01');a.extensionSettings.ruchang={settings:{smartEnabled:true,smartAutoEnabled:true}};
 go(a);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 assert.equal(Object.hasOwn(api.getState().settings,'smartRounds'),false);
});
