import test from 'node:test';
import assert from 'node:assert/strict';
import {tryManualPregnancy,currentConception,currentPregnancySnapshot,resetPregnancy,considerPregnancy,judgeIntimacy} from '../pregnancy.js';
import {getCycleInfo,buildInjection,evaluatePregnancy,conceptionWindow,DEFAULT_DISCOVERY_TEXTS} from '../cycle.js';

// 周期：1月1日来经期、28天一轮、经期5天 → 1月14日排卵；1月28日是排卵后第14天
// 0.1.41 起验孕棒是上帝视角：只读已经判过的结果（剧情里认出的、月历上补记的），不问、不抽、不写
const date='2026-01-28',ovulation='2026-01-14',chat=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}],settings={enabled:true,cycleEnabled:true};
const cycle={enabled:true,mode:'notice',seed:'manual',discovery:'partner',anchorDate:'2026-01-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}};
const never={...cycle,pregnancy:{...cycle.pregnancy,probability:0}};

test('没有该人设的成功判定时不扫描聊天正文',()=>{
 const message={is_user:false};Object.defineProperty(message,'mes',{get(){throw new Error('不应读取正文');}});
 assert.equal(currentPregnancySnapshot({pregnancyAttempts:[{chat:'other',persona:'p',conceived:true}]},[message],'a','p').identity,null);
 assert.equal(currentConception({pregnancyAttempts:[{chat:'a',persona:'p',conceived:false}]},[message],'a','p'),null);
});

test('0.1.41 验孕棒只读：没日期、没开、没有记录、没怀上、怀上了分得清；只看当前聊天和 Persona，从不写入',()=>{
 const data={};
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,null).reason,'no-date');
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,{...settings,enabled:false},date).reason,'disabled');
 // 聊天里虽然写着亲密，但当时没有记下：验孕棒不扫正文、不补抽
 const none=tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date);
 assert.equal(none.reason,'no-record');assert.equal(none.conceived,false);assert.equal(none.line,null);assert.deepEqual(data,{},'a test writes nothing');
 // 剧情当时判过没怀上：一条线，附最近一次和剧情里测得准的日子
 assert.equal(considerPregnancy(data,chat,'chat-a','persona-a',never,settings,ovulation,0,'sent'),true);
 const before=structuredClone(data);
 const miss=tryManualPregnancy(data,chat,'chat-a','persona-a',never,settings,date);
 assert.deepEqual([miss.reason,miss.line,miss.conceived,miss.lastDate,miss.testableDate],['negative','none',false,ovulation,'2026-01-24']);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date).conceived,false,'raising the chance later never rolls that day again');
 assert.deepEqual(data,before,'still nothing written');assert.equal(data.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy(data,chat,'chat-b','persona-a',cycle,settings,date).reason,'no-record','another chat');
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-b',cycle,settings,date).reason,'no-record','another persona');
 // 月历上补记的那天判中了：怀上了，附剧情里能测出的日子
 const hitData={};
 assert.equal(judgeIntimacy(hitData,chat,'chat-a','persona-a',cycle,settings,{date:ovulation,token:'manual:a'}),true);
 const hit=tryManualPregnancy(hitData,chat,'chat-a','persona-a',cycle,settings,date);
 assert.deepEqual([hit.reason,hit.conceived,hit.line,hit.conceivedDate,hit.testableDate,hit.clearDate],['conceived',true,'clear',ovulation,'2026-01-24','2026-01-28']);
 assert.equal(currentConception(hitData,chat,'chat-a','persona-a'),ovulation);assert.equal(currentConception(hitData,chat,'chat-b','persona-a'),null);assert.equal(currentConception(hitData,chat,'chat-a','persona-b'),null);
 const reopened=structuredClone(hitData);assert.equal(currentConception(reopened,[],'chat-a','persona-a'),ovulation,'a calendar record does not depend on a message');
 assert.equal(considerPregnancy(hitData,[...chat,{mes:'我们发生了性关系。',is_user:true,send_date:'two'}],'chat-a','persona-a',cycle,settings,date,1,'sent'),false,'already pregnant');
 resetPregnancy(hitData,chat,'chat-a','persona-a');assert.equal(currentConception(hitData,chat,'chat-a','persona-a'),null);
 assert.equal(tryManualPregnancy(hitData,chat,'chat-a','persona-a',cycle,settings,date).reason,'no-record');
});

test('0.1.41 同一人物同一剧情日只有一个固定的数：剧情和月历补记用同一个；同一天多次只取最高概率；明写的措施盖过开关；不同天各自独立',()=>{
 const mid={...cycle,pregnancy:{...cycle.pregnancy,probability:0.5}}, event=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}];
 const expected=evaluatePregnancy(mid,{date:ovulation,id:`chat-a:persona-a:${ovulation}`});
 const story={};assert.equal(considerPregnancy(story,event,'chat-a','persona-a',mid,settings,ovulation,0,'sent'),true);
 const manual={};assert.equal(judgeIntimacy(manual,event,'chat-a','persona-a',mid,settings,{date:ovulation,token:'manual:x'}),true);
 assert.equal(story.pregnancyAttempts[0].conceived,expected.conceived);assert.equal(manual.pregnancyAttempts[0].conceived,expected.conceived,'story and calendar share the die');
 // 同一天：先 0%，再 100% 的一次，只会按更高的那个看
 const twice={};
 judgeIntimacy(twice,event,'chat-a','persona-a',never,settings,{date:ovulation,token:'manual:1'});
 judgeIntimacy(twice,event,'chat-a','persona-a',cycle,settings,{date:ovulation,token:'manual:2'});
 assert.deepEqual(twice.pregnancyAttempts.map(a=>a.conceived),[false,true]);assert.equal(currentConception(twice,event,'chat-a','persona-a'),ovulation);
 assert.equal(judgeIntimacy(twice,event,'chat-a','persona-a',cycle,settings,{date:ovulation,token:'manual:2'}),false,'one record is judged once');
 // 措施：剧情明写戴套按措施后的比例；明写没戴盖过“做了避孕措施”开关
 const guarded={...cycle,pregnancy:{...cycle.pregnancy,protection:true,protectedRate:0}};
 const a={};judgeIntimacy(a,event,'chat-a','persona-a',guarded,settings,{date:ovulation,token:'manual:a'});assert.equal(a.pregnancyAttempts[0].conceived,false,'switch on, 0% after protection');
 const b={};judgeIntimacy(b,event,'chat-a','persona-a',guarded,settings,{date:ovulation,token:'manual:b',protection:false});assert.equal(b.pregnancyAttempts[0].conceived,true,'the story said no condom');assert.equal(b.pregnancyAttempts[0].protection,false);
 const open={...cycle,pregnancy:{...cycle.pregnancy,protectedRate:0}};
 const d={};judgeIntimacy(d,event,'chat-a','persona-a',open,settings,{date:ovulation,token:'manual:d',protection:true});assert.equal(d.pregnancyAttempts[0].conceived,false,'the story said a condom, switch off');
 // 剧情里明写戴套：照样记一次，按措施后的比例判
 const condom={};assert.equal(considerPregnancy(condom,[{mes:'我们做了爱，他戴了套。',is_user:true,send_date:'c'}],'chat-a','persona-a',open,settings,ovulation,0,'sent'),true);
 assert.deepEqual([condom.pregnancyAttempts[0].conceived,condom.pregnancyAttempts[0].protection],[false,true]);
 // 不同天互不影响：同一个概率下，有的日子中、有的不中
 const results=new Set();for(let i=1;i<=28;i++){const day=`2026-02-${String(i).padStart(2,'0')}`;results.add(evaluatePregnancy(mid,{date:day,id:`chat-a:persona-a:${day}`}).conceived);}
 assert.deepEqual([...results].sort(),[false,true]);
});

test('手动成功沿用孕周、预产期、发现安排及仅用户权限',()=>{
 const data={};judgeIntimacy(data,chat,'chat-a','persona-a',cycle,settings,{date:ovulation,token:'manual:a'});
 const effective={...cycle,pregnancy:{...cycle.pregnancy,conceivedDate:currentConception(data,chat,'chat-a','persona-a')}};
 const state={settings:{...settings,injectEnabled:true},cycle:effective,storyDate:date,events:[]};
 // 补记在排卵日、排卵后第14天：孕4周0天，预产期从那天算
 const info=getCycleInfo(effective,state.storyDate);assert.equal(info.pregnancy.weeks,4);assert.equal(info.pregnancy.days,0);assert.equal(info.pregnancy.dueDate,'2026-10-07');
 const prompt=buildInjection(state);assert.equal(prompt.includes('孕期：4周0天'),true);assert.equal(prompt.includes(`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`),true);assert.equal(prompt.includes('虚构孕期'),false);
 assert.equal(buildInjection({...state,cycle:{...effective,mode:'player'}}),'');
});

test('验孕棒：受孕后不到10天直接说剧情里哪天能测出，10到13天淡淡两条线，14天起两条线；没怀上也给出测得准的日子',()=>{
 const data={};judgeIntimacy(data,chat,'chat-a','persona-a',cycle,settings,{date:ovulation,token:'manual:a'});
 const early=tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,'2026-01-20');
 assert.deepEqual([early.reason,early.conceived,early.line,early.testableDate,early.clearDate],['conceived',true,null,'2026-01-24','2026-01-28']);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,'2026-01-24').line,'faint');
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,'2026-01-28').line,'clear');
 // 剧情日退回受孕之前：那次还没发生
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,'2026-01-10').reason,'no-record');
 const miss={};considerPregnancy(miss,chat,'chat-a','persona-a',never,settings,'2026-02-10',0,'sent');
 const soon=tryManualPregnancy(miss,chat,'chat-a','persona-a',never,settings,'2026-02-15');
 assert.deepEqual([soon.reason,soon.line,soon.lastDate,soon.testableDate],['negative','none','2026-02-10','2026-02-20']);
});

test('验孕棒看哪一天：自定义标了易孕的阶段取中间那天，没标就看两周前；ABO 看特殊期中间，Beta 看两周前',()=>{
 const custom=(stages)=>({enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages}}});
 assert.deepEqual(conceptionWindow(custom([{name:'甲',days:5,fertile:true},{name:'乙',days:25}]),'2026-01-20'),{date:'2026-01-03',source:'fertile'});
 assert.deepEqual(conceptionWindow(custom([{name:'甲',days:5},{name:'乙',days:25,fertile:true}]),'2026-01-20'),{date:'2026-01-18',source:'fertile'});
 assert.deepEqual(conceptionWindow(custom([{name:'甲',days:5},{name:'乙',days:25}]),'2026-01-20'),{date:'2026-01-06',source:'fallback'});
 assert.equal(conceptionWindow({enabled:true,kind:'custom',seed:'c'},'2026-01-20').source,'fertile','the default preset marks its active stage');
 // 0.1.41：验孕棒不再看易孕日，只读那次亲密的判定；自定义周期一样
 const fertileCycle={...custom([{name:'甲',days:5,fertile:true},{name:'乙',days:25}]),pregnancy:{enabled:true,mode:'fixed',probability:1}};
 const data={};judgeIntimacy(data,chat,'chat-a','persona-a',fertileCycle,settings,{date:'2026-02-03',token:'manual:a'});
 const tooSoon=tryManualPregnancy(data,chat,'chat-a','persona-a',fertileCycle,settings,'2026-02-05');
 assert.deepEqual([tooSoon.reason,tooSoon.line,tooSoon.testableDate],['conceived',null,'2026-02-13']);
 const omega=conceptionWindow({enabled:true,kind:'abo',abo:{role:'omega'},seed:'x'},'2026-03-01');
 assert.equal(omega.source,'special');assert.ok(omega.date<='2026-03-01');
 assert.deepEqual(conceptionWindow({enabled:true,kind:'abo',abo:{role:'beta'},seed:'x'},'2026-03-01'),{date:'2026-02-15',source:'fallback'});
 assert.equal(conceptionWindow({enabled:true,anchorDate:'2026-01-01',length:28,periodLength:5},null),null);
});

test('验孕棒：12周以前判过的没怀上不再算这一轮（如半年一轮的 ABO），不会突然测出好几个月的孕期',()=>{
 const long={enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'甲',days:5,fertile:true},{name:'乙',days:175}]}},pregnancy:{enabled:true,mode:'fixed',probability:0}};
 const data={};considerPregnancy(data,chat,'chat-a','persona-a',long,settings,'2026-01-03',0,'sent');
 const r=tryManualPregnancy(data,chat,'chat-a','persona-a',long,settings,'2026-04-15');
 assert.equal(r.reason,'no-record');assert.equal(r.line,null);assert.equal(r.conceived,false);assert.equal(data.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',long,settings,'2026-03-20').reason,'negative','within 12 weeks it still counts');
});

test('审核回归：剧情里写明的 ABO 特殊期按剧情推算；超长一轮的自定义周期不会退回“两周前”而误测出怀孕',()=>{
 const observed={enabled:true,kind:'abo',seed:'x',abo:{role:'omega',storyPhase:{state:'active',date:'2026-03-10',day:6}}};
 assert.deepEqual(conceptionWindow(observed,'2026-03-10'),{date:'2026-03-07',source:'special'},'the story says day 6 today: the middle is three days back');
 assert.deepEqual(conceptionWindow(observed,'2026-03-12'),{date:'2026-03-07',source:'special'});
 const huge={enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'甲',days:5,fertile:true},{name:'乙',days:365},{name:'丙',days:365}]}},pregnancy:{enabled:true,mode:'fixed',probability:1}};
 assert.deepEqual(conceptionWindow(huge,'2026-06-01'),{date:'2026-01-03',source:'fertile'});
 const data={},r=tryManualPregnancy(data,chat,'chat-a','persona-a',huge,settings,'2026-06-01');
 assert.equal(r.reason,'no-record');assert.equal(r.conceived,false);assert.deepEqual(data,{},'the test never conceives on its own');
 const two={enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'甲',days:5,fertile:true},{name:'乙',days:3},{name:'丙',days:4,fertile:true},{name:'丁',days:8}]}}};
 assert.equal(conceptionWindow(two,'2026-01-12').date,'2026-01-10','the nearer of two marked stages');
 assert.equal(conceptionWindow(two,'2026-01-02').date,'2025-12-21','before the first middle: the nearest middle of the last round');
});

test('审核回归：旧版存下、和预设一样的自定义阶段自动带上活跃期的“易孕”；用户明确关掉的不补回',()=>{
 const old={enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'活跃期',days:5,description:'状态有些起伏，比平时更在意身边的动静。'},{name:'平稳期',days:25,description:'状态平稳，和平常一样。'}]}}};
 assert.equal(conceptionWindow(old,'2026-01-20').source,'fertile');
 const edited={...old,specialProfiles:{custom:{...old.specialProfiles.custom,stages:[{...old.specialProfiles.custom.stages[0],days:6},old.specialProfiles.custom.stages[1]]}}};
 assert.equal(conceptionWindow(edited,'2026-01-20').source,'fallback','an edited old round is not guessed');
 const off={...old,specialProfiles:{custom:{...old.specialProfiles.custom,stages:old.specialProfiles.custom.stages.map(s=>({...s,fertile:false}))}}};
 assert.equal(conceptionWindow(off,'2026-01-20').source,'fallback','an explicit off stays off');
});


test('经期提示只报一次阶段，保留天数、自定义名称和模板',()=>{
 const state={storyDate:'2026-01-10',settings:{enabled:true,cycleEnabled:true,injectEnabled:true},cycle:{...cycle,anchorDate:'2026-01-10',pregnancy:{enabled:false},phaseNames:{period:'月潮'},templates:{notice:'请记住：{内容}'}}};
 const prompt=buildInjection(state);assert.equal(prompt.startsWith('请记住：'),true);assert.equal(prompt.includes('月潮第1天'),true);assert.equal(prompt.includes('当前阶段：月潮'),false);
});

test('0.1.41 验孕棒不再问“有过亲密吗”：旧参数（有过、记下）一律不起作用，不写入；没认出就去月历补记',()=>{
 const quiet=[{mes:'今天下了一整天的雨。',send_date:'q1'}];
 assert.equal(tryManualPregnancy({},quiet,'chat-a','persona-a',cycle,settings,date).reason,'no-record');
 const data={};
 for(const opts of [{intimacy:false},{intimacy:true},{intimacy:true,commit:true},{intimacy:true,commit:false}]) {
  const r=tryManualPregnancy(data,quiet,'chat-a','persona-a',cycle,settings,date,null,'user',opts);
  assert.equal(r.reason,'no-record');assert.equal(r.conceived,false);
 }
 assert.deepEqual(data,{},'old options never write');
 // 有记录但当时没判（比如还没开怀孕）：说清楚没判，不补抽
 const unjudged=tryManualPregnancy({},quiet,'chat-a','persona-a',cycle,settings,date,null,'user',{records:[{date:'2026-01-20'}]});
 assert.deepEqual([unjudged.reason,unjudged.lastDate,unjudged.conceived],['unjudged','2026-01-20',false]);
});

test('审核回归：判过之后改周期或概率，验孕棒照旧读那次的结果，不会因改设置换结果',()=>{
 const data={};considerPregnancy(data,chat,'chat-a','persona-a',never,settings,ovulation,0,'sent');
 const moved={...cycle,anchorDate:'2026-01-05'};
 for(const c of [moved,cycle,{...cycle,pregnancy:{...cycle.pregnancy,mode:'phase'}}]) {
  const r=tryManualPregnancy(data,chat,'chat-a','persona-a',c,settings,date);
  assert.deepEqual([r.reason,r.conceived,r.lastDate],['negative',false,ovulation]);
 }
 assert.equal(data.pregnancyManual,undefined);assert.equal(data.pregnancyAttempts.length,1);
});

test('0.1.41 验孕棒只看剧情今天往前 12 周内的记录：更早的不算，剧情日退回后“还没发生”的也不算',()=>{
 const records=[{date:'2025-10-20'},{date:'2026-01-20'}];
 assert.equal(tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,date,null,'user',{records:[records[0]]}).reason,'no-record','older than 12 weeks');
 assert.equal(tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,date,null,'user',{records}).lastDate,'2026-01-20');
 assert.equal(tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,'2026-01-15',null,'user',{records:[records[1]]}).reason,'no-record','after a rewind it has not happened yet');
});

test('0.1.36 验孕棒：这一轮剧情已经自动判定过没怀上，验孕棒照那次结果给一条线，不再另抽一次',()=>{
 const story=[{mes:'我们发生了性关系。',is_user:true,send_date:'a'}];
 const data={},sure={...cycle,pregnancy:{...cycle.pregnancy,probability:0}};
 assert.equal(considerPregnancy(data,story,'chat-a','persona-a',sure,settings,'2026-01-13',0,'sent'),true);
 assert.equal(data.pregnancyAttempts[0].conceived,false);
 const r=tryManualPregnancy(data,story,'chat-a','persona-a',cycle,settings,date);
 assert.equal(r.reason,'negative');assert.equal(r.line,'none');assert.equal(r.conceived,false);assert.equal(data.pregnancyManual,undefined);
 assert.equal(data.pregnancyAttempts.length,1,'no second roll');
 // 那条消息被改写或撤回后，这次判定也就不在了
 assert.equal(tryManualPregnancy(data,[{...story[0],mes:'改写'}],'chat-a','persona-a',cycle,settings,date).reason,'no-record');
});
