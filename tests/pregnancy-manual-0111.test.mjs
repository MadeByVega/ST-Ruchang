import test from 'node:test';
import assert from 'node:assert/strict';
import {tryManualPregnancy,currentConception,currentPregnancySnapshot,resetPregnancy,considerPregnancy} from '../pregnancy.js';
import {getCycleInfo,buildInjection,evaluatePregnancy,conceptionWindow,DEFAULT_DISCOVERY_TEXTS} from '../cycle.js';

// 周期：1月1日来经期、28天一轮、经期5天 → 1月14日排卵；1月28日是排卵后第14天
const date='2026-01-28',ovulation='2026-01-14',chat=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}],settings={enabled:true,cycleEnabled:true};
const cycle={enabled:true,mode:'notice',seed:'manual',discovery:'partner',anchorDate:'2026-01-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}};
const never={...cycle,pregnancy:{...cycle.pregnancy,probability:0}};

test('没有该人设的成功判定时不扫描聊天正文',()=>{
 const message={is_user:false};Object.defineProperty(message,'mes',{get(){throw new Error('不应读取正文');}});
 assert.equal(currentPregnancySnapshot({pregnancyAttempts:[{chat:'other',persona:'p',conceived:true}]},[message],'a','p').identity,null);
 assert.equal(currentConception({pregnancyAttempts:[{chat:'a',persona:'p',conceived:false}]},[message],'a','p'),null);
});

test('验孕棒未中不写，同一排卵日同概率固定，成功按排卵日记受孕、只记当前聊天和 Persona',()=>{
 const data={};
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,null).reason,'no-date');
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,{...settings,enabled:false},date).reason,'disabled');
 const miss=tryManualPregnancy(data,chat,'chat-a','persona-a',never,settings,date);
 assert.equal(miss.conceived,false);assert.equal(miss.line,'none');assert.equal(miss.windowDate,ovulation);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',never,settings,date).conceived,false);assert.equal(data.pregnancyManual,undefined);
 const hit=tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date);
 assert.equal(hit.conceived,true);assert.equal(hit.line,'clear');assert.equal(hit.conceivedDate,ovulation);
 assert.equal(currentConception(data,chat,'chat-a','persona-a'),ovulation);assert.equal(currentConception(data,chat,'chat-b','persona-a'),null);assert.equal(currentConception(data,chat,'chat-a','persona-b'),null);
 assert.equal(data.pregnancyManual[0].testDate,date);
 const reopened=structuredClone(data);assert.equal(currentConception(reopened,[],'chat-a','persona-a'),ovulation);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date).reason,'already-conceived');
 assert.equal(considerPregnancy(data,[...chat,{mes:'我们发生了性关系。',is_user:true,send_date:'two'}],'chat-a','persona-a',cycle,settings,date,1,'sent'),false);
 resetPregnancy(data,chat,'chat-a','persona-a');assert.equal(currentConception(data,chat,'chat-a','persona-a'),null);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date).conceived,true);
});

test('手动和自动使用相同固定数值，失败不妨碍自动并可调整概率',()=>{
 const mid={...cycle,pregnancy:{...cycle.pregnancy,probability:0.5}}, event=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}];
 const expected=evaluatePregnancy(mid,{date:ovulation,id:`chat-a:persona-a:${ovulation}`});
 for(const day of [date,'2026-01-26','2026-01-30'])assert.equal(tryManualPregnancy({},event,'chat-a','persona-a',mid,settings,day).conceived,expected.conceived,'every test of the same ovulation agrees');
 const failed={};assert.equal(tryManualPregnancy(failed,event,'chat-a','persona-a',never,settings,date).conceived,false);
 assert.equal(considerPregnancy(failed,event,'chat-a','persona-a',never,settings,date,0,'sent'),true);assert.equal(failed.pregnancyAttempts[0].conceived,false);
 assert.equal(tryManualPregnancy(failed,event,'chat-a','persona-a',never,settings,date).conceived,false);
 assert.equal(tryManualPregnancy(failed,event,'chat-a','persona-a',cycle,settings,date).conceived,true);
 const automatic={};assert.equal(considerPregnancy(automatic,event,'chat-a','persona-a',cycle,settings,date,0,'sent'),true);
 assert.equal(tryManualPregnancy(automatic,event,'chat-a','persona-a',cycle,settings,date).reason,'already-conceived');
});

test('手动成功沿用孕周、预产期、发现安排及仅用户权限',()=>{
 const data={};tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date);
 const effective={...cycle,pregnancy:{...cycle.pregnancy,conceivedDate:currentConception(data,chat,'chat-a','persona-a')}};
 const state={settings:{...settings,injectEnabled:true},cycle:effective,storyDate:date,events:[]};
 // 排卵后第14天测出：孕4周0天，预产期从排卵日算
 const info=getCycleInfo(effective,state.storyDate);assert.equal(info.pregnancy.weeks,4);assert.equal(info.pregnancy.days,0);assert.equal(info.pregnancy.dueDate,'2026-10-07');
 const prompt=buildInjection(state);assert.equal(prompt.includes('孕期：4周0天'),true);assert.equal(prompt.includes(`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`),true);assert.equal(prompt.includes('虚构孕期'),false);
 assert.equal(buildInjection({...state,cycle:{...effective,mode:'player'}}),'');
});

test('验孕棒：排卵后不到10天说太早并给出能测的日子，10到13天淡淡两条线，14天起两条线；还没排卵时测上一轮',()=>{
 const early=tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,'2026-01-20');
 assert.equal(early.reason,'too-early');assert.equal(early.testableDate,'2026-01-24');assert.equal(early.conceived,false);
 const faintData={},faint=tryManualPregnancy(faintData,chat,'chat-a','persona-a',cycle,settings,'2026-01-24');
 assert.equal(faint.line,'faint');assert.equal(currentConception(faintData,chat,'chat-a','persona-a'),ovulation,'a faint line is still saved');
 assert.equal(tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,'2026-01-29').windowDate,ovulation,'new cycle before its ovulation reads the last one');
 const fresh=tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,'2026-02-15');
 assert.equal(fresh.reason,'too-early');assert.equal(fresh.testableDate,'2026-02-21');
});

test('验孕棒看哪一天：自定义标了易孕的阶段取中间那天，没标就看两周前；ABO 看特殊期中间，Beta 看两周前',()=>{
 const custom=(stages)=>({enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages}}});
 assert.deepEqual(conceptionWindow(custom([{name:'甲',days:5,fertile:true},{name:'乙',days:25}]),'2026-01-20'),{date:'2026-01-03',source:'fertile'});
 assert.deepEqual(conceptionWindow(custom([{name:'甲',days:5},{name:'乙',days:25,fertile:true}]),'2026-01-20'),{date:'2026-01-18',source:'fertile'});
 assert.deepEqual(conceptionWindow(custom([{name:'甲',days:5},{name:'乙',days:25}]),'2026-01-20'),{date:'2026-01-06',source:'fallback'});
 assert.equal(conceptionWindow({enabled:true,kind:'custom',seed:'c'},'2026-01-20').source,'fertile','the default preset marks its active stage');
 const fertileCycle={...custom([{name:'甲',days:5,fertile:true},{name:'乙',days:25}]),pregnancy:{enabled:true,mode:'fixed',probability:1}};
 const tooSoon=tryManualPregnancy({},chat,'chat-a','persona-a',fertileCycle,settings,'2026-02-05');
 assert.equal(tooSoon.reason,'too-early');assert.equal(tooSoon.testableDate,'2026-02-12');
 const omega=conceptionWindow({enabled:true,kind:'abo',abo:{role:'omega'},seed:'x'},'2026-03-01');
 assert.equal(omega.source,'special');assert.ok(omega.date<='2026-03-01');
 assert.deepEqual(conceptionWindow({enabled:true,kind:'abo',abo:{role:'beta'},seed:'x'},'2026-03-01'),{date:'2026-02-15',source:'fallback'});
 assert.equal(conceptionWindow({enabled:true,anchorDate:'2026-01-01',length:28,periodLength:5},null),null);
});

test('验孕棒：易孕的日子已经过去12周以上（如半年一轮的 ABO），只显示一条线，不会突然测出好几个月的孕期',()=>{
 const long={enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'甲',days:5,fertile:true},{name:'乙',days:175}]}},pregnancy:{enabled:true,mode:'fixed',probability:1}};
 const data={},r=tryManualPregnancy(data,chat,'chat-a','persona-a',long,settings,'2026-04-15');
 assert.equal(r.reason,'no-recent');assert.equal(r.line,'none');assert.equal(r.conceived,false);assert.equal(data.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy({},chat,'chat-a','persona-a',long,settings,'2026-03-20').line,'clear','within 12 weeks it still counts');
});

test('审核回归：剧情里写明的 ABO 特殊期按剧情推算；超长一轮的自定义周期不会退回“两周前”而误测出怀孕',()=>{
 const observed={enabled:true,kind:'abo',seed:'x',abo:{role:'omega',storyPhase:{state:'active',date:'2026-03-10',day:6}}};
 assert.deepEqual(conceptionWindow(observed,'2026-03-10'),{date:'2026-03-07',source:'special'},'the story says day 6 today: the middle is three days back');
 assert.deepEqual(conceptionWindow(observed,'2026-03-12'),{date:'2026-03-07',source:'special'});
 const huge={enabled:true,kind:'custom',seed:'c',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'甲',days:5,fertile:true},{name:'乙',days:365},{name:'丙',days:365}]}},pregnancy:{enabled:true,mode:'fixed',probability:1}};
 assert.deepEqual(conceptionWindow(huge,'2026-06-01'),{date:'2026-01-03',source:'fertile'});
 const data={},r=tryManualPregnancy(data,chat,'chat-a','persona-a',huge,settings,'2026-06-01');
 assert.equal(r.reason,'no-recent');assert.equal(data.pregnancyManual,undefined);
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

test('0.1.34 验孕棒：剧情里没认出亲密时先问；“还没有”一定是一条线；只测不记时不写入，再记下才写',()=>{
 const quiet=[{mes:'今天下了一整天的雨。',send_date:'q1'}];
 assert.equal(tryManualPregnancy({},quiet,'chat-a','persona-a',cycle,settings,date).reason,'ask-intimacy');
 const none={},no=tryManualPregnancy(none,quiet,'chat-a','persona-a',cycle,settings,date,null,'user',{intimacy:false});
 assert.equal(no.line,'none');assert.equal(no.conceived,false);assert.equal(none.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy({},quiet,'chat-a','persona-a',cycle,settings,'2026-01-20').reason,'too-early','too early is said before asking');
 const data={},peek=tryManualPregnancy(data,quiet,'chat-a','persona-a',cycle,settings,date,null,'user',{intimacy:true,commit:false});
 assert.equal(peek.conceived,true);assert.equal(peek.saved,false);assert.equal(data.pregnancyManual,undefined,'a peek writes nothing');
 const kept=tryManualPregnancy(data,quiet,'chat-a','persona-a',cycle,settings,date,null,'user',{intimacy:true});
 assert.equal(kept.saved,true);assert.equal(currentConception(data,quiet,'chat-a','persona-a'),ovulation);
 assert.equal(tryManualPregnancy({},chat,'chat-a','persona-a',cycle,settings,date).conceived,true,'a recognised scene needs no question');
});

test('审核回归：看到两条线后改了周期再“记下孕期”，只记看到的那个结果，对不上就不写并给出新结果',()=>{
 const data={},peek=tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date,null,'user',{commit:false});
 const moved={...cycle,anchorDate:'2026-01-05'};
 const r=tryManualPregnancy(data,chat,'chat-a','persona-a',moved,settings,date,null,'user',{expect:peek.conceivedDate});
 assert.equal(r.changed,true);assert.equal(r.saved,false);assert.equal(data.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date,null,'user',{expect:peek.conceivedDate}).saved,true,'unchanged cycle saves');
});

test('0.1.35 验孕棒：有剧情日期时，只有排卵前5天到后1天的亲密戏算数；更早一轮的不算，要再问一句',()=>{
 const story=[{mes:'我们发生了性关系。',is_user:true,send_date:'a'},{mes:'日子一天天过去。',send_date:'b'}];
 const early=tryManualPregnancy({},story,'chat-a','persona-a',cycle,settings,date,null,'user',{messageDates:['2025-12-20','2026-01-28']});
 assert.equal(early.reason,'ask-intimacy','a scene from an earlier round does not count');assert.equal(early.windowDate,ovulation);
 const near=tryManualPregnancy({},story,'chat-a','persona-a',cycle,settings,date,null,'user',{messageDates:['2026-01-12','2026-01-28']});
 assert.equal(near.conceived,true,'two days before ovulation counts');
 const after=tryManualPregnancy({},story,'chat-a','persona-a',cycle,settings,date,null,'user',{messageDates:['2026-01-20','2026-01-28']});
 assert.equal(after.reason,'ask-intimacy','a week after ovulation is too late');
});

test('0.1.36 验孕棒：这一轮剧情已经自动判定过没怀上，验孕棒照那次结果给一条线，不再另抽一次',()=>{
 const story=[{mes:'我们发生了性关系。',is_user:true,send_date:'a'}],dates=['2026-01-13'];
 const data={},sure={...cycle,pregnancy:{...cycle.pregnancy,probability:0}};
 assert.equal(considerPregnancy(data,story,'chat-a','persona-a',sure,settings,'2026-01-13',0,'sent'),true);
 assert.equal(data.pregnancyAttempts[0].conceived,false);
 const r=tryManualPregnancy(data,story,'chat-a','persona-a',cycle,settings,date,null,'user',{messageDates:dates});
 assert.equal(r.reason,'story-judged');assert.equal(r.line,'none');assert.equal(r.conceived,false);assert.equal(data.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy(data,story,'chat-a','persona-a',cycle,settings,'2026-02-25',null,'user',{messageDates:dates}).reason,'ask-intimacy','the next round is its own');
});
