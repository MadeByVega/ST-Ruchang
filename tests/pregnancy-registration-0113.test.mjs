import test from 'node:test';
import assert from 'node:assert/strict';
import {getCycleInfo, buildInjection, getPromptView, DEFAULT_PREGNANCY_DESCRIPTIONS, DEFAULT_PREGNANCY_BABY, DEFAULT_PREGNANCY_REACTIONS, DEFAULT_DISCOVERY_TEXTS} from '../cycle.js';
import {registerPregnancy, registerPregnancyMonths, currentRegistration, currentConception, resetPregnancy, tryManualPregnancy, considerPregnancy, judgeIntimacy} from '../pregnancy.js';

const chat=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}];
const settings={enabled:true,cycleEnabled:true,injectEnabled:true};
const base={enabled:true,mode:'notice',seed:'test',discovery:'partner',pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}};
const withRegistration=(data,person='p')=>({...base,pregnancy:{...base.pregnancy,registration:currentRegistration(data,'a',person)}});

test('按剧情日登记与校准孕龄，阶段、描述和预产期随日期计算',()=>{
 const data={};registerPregnancy(data,chat,'a','p','2026-01-10',8,3);
 let cycle=withRegistration(data), info=getCycleInfo(cycle,'2026-01-10');
 assert.deepEqual({...info.pregnancy,description:undefined},{weeks:8,days:3,dueDate:'2026-08-19',stage:'early',stageName:'孕早期',description:undefined,baby:DEFAULT_PREGNANCY_BABY.early,ageKind:'exact',months:null,elapsedDays:null,displayMonths:2});
 assert.ok(info.pregnancy.description.startsWith(DEFAULT_PREGNANCY_DESCRIPTIONS.early));
 assert.equal(info.day,null);assert.equal(info.ovulationDate,null);assert.equal(info.nextPeriodDate,null);
 assert.equal(getCycleInfo(cycle,'2026-02-17').pregnancy.stage,'early');
 assert.equal(getCycleInfo(cycle,'2026-02-18').pregnancy.stage,'middle');
 assert.equal(getCycleInfo(cycle,'2026-05-26').pregnancy.stage,'middle');
 assert.equal(getCycleInfo(cycle,'2026-05-27').pregnancy.stage,'late');
 assert.equal(getCycleInfo(cycle,'2026-08-20').pregnancy.stage,'late');
 assert.equal(getCycleInfo(cycle,'2025-11-24'),null);
 assert.equal(getCycleInfo(cycle,'2026-01-09').pregnancy.days,2);
 registerPregnancy(data,chat,'a','p','2026-01-10',10,0);cycle=withRegistration(data);
 assert.equal(getCycleInfo(cycle,'2026-01-10').pregnancy.weeks,10);
 assert.equal(data.pregnancyRegistrations.length,1);
});

test('按月登记保留约数并随剧情日期跨月，不伪造孕周和预产期',()=>{
 const data={};for(const months of [0,11,1.5,NaN])assert.throws(()=>registerPregnancyMonths(data,chat,'a','p','2026-01-10',months));
 assert.throws(()=>registerPregnancyMonths(data,chat,'a','p',null,4));
 registerPregnancyMonths(data,chat,'a','p','2026-01-10',4);
 const cycle=withRegistration(data),initial=getCycleInfo(cycle,'2026-01-10').pregnancy;
 assert.equal(initial.ageKind,'approximate');assert.equal(initial.months,4);assert.equal(initial.displayMonths,4);
 assert.equal(initial.weeks,null);assert.equal(initial.days,null);assert.equal(initial.dueDate,null);
 const next=getCycleInfo(cycle,'2026-03-12').pregnancy;assert.equal(next.displayMonths,6);assert.equal(next.months,4);
 assert.match(buildInjection({settings,cycle,storyDate:'2026-03-12',events:[]}),/约6个月/);
 assert.equal(currentRegistration(data,'b','p'),null);assert.equal(currentRegistration(data,'a','other'),null);
 const c=withRegistration(data);assert.equal(tryManualPregnancy(data,chat,'a','p',c,settings,'2026-03-12').reason,'already-conceived');
});

test('登记值需要有效剧情日和至少两周，不破坏已有记录',()=>{
 const data={};registerPregnancy(data,chat,'a','p','2026-01-10',8,3);
 for(const [date,w,d] of [[null,8,3],['2026-02-30',8,3],['2026-01-10',1,6],['2026-01-10',2,7],['2026-01-10',2,-1],['2026-01-10',2.5,0],['2026-01-10',Number.MAX_SAFE_INTEGER,0]])
  assert.throws(()=>registerPregnancy(data,chat,'a','p',date,w,d));
 assert.equal(currentRegistration(data,'a','p').days,59);
 const gap=getCycleInfo(withRegistration(data),null);
 assert.equal(gap.date,null);assert.equal(gap.pregnancy.lastKnown,true);
 assert.deepEqual([gap.pregnancy.weeks,gap.pregnancy.days],[8,3]);
});

test('阶段描述进入提示词，尊重发现方式、仅玩家和全局开关',()=>{
 const data={};registerPregnancy(data,chat,'a','p','2026-01-10',14,0);
 const cycle=withRegistration(data);cycle.pregnancy.stageDescriptions={middle:'按自己的节奏休息。'};
 const state={settings,cycle,storyDate:'2026-01-10',events:[]};
 const prompt=buildInjection(state);
 assert.match(prompt,/孕期：14周0天/);assert.match(prompt,/孕中期/);assert.match(prompt,/按自己的节奏休息/);assert.ok(prompt.includes(`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`));
 assert.doesNotMatch(prompt,/经期|排卵|下次预计/);
 assert.match(getPromptView(state,'cycle','notice').example,/孕中期/);
 assert.equal(buildInjection({...state,cycle:{...cycle,mode:'player'}}),'');
 assert.equal(buildInjection({...state,settings:{...settings,injectEnabled:false}}),'');
 assert.equal(buildInjection({...state,settings:{...settings,cycleEnabled:false}}),'');
});

test('登记和结束隔离聊天及人设，结束后旧判定和旧共享受孕日期不会复活',()=>{
 const data={pregnancyAttempts:[{chat:'a',persona:'p',date:'2026-01-01',token:'old',conceived:true}]};
 registerPregnancy(data,chat,'a','p','2026-01-10',8,3);
 assert.equal(currentRegistration(data,'a','other'),null);assert.equal(currentRegistration(data,'b','p'),null);
 registerPregnancy(data,chat,'a','other','2026-01-10',20,0);
 assert.equal(tryManualPregnancy(data,chat,'a','p',withRegistration(data),settings,'2026-01-10').reason,'already-conceived');
 assert.equal(considerPregnancy(data,chat,'a','p',withRegistration(data),settings,'2026-01-10',0,'sent'),false);
 resetPregnancy(data,chat,'a','p');
 assert.equal(currentRegistration(data,'a','p'),null);assert.equal(currentRegistration(data,'a','other').days,140);
 assert.equal(currentConception(data,chat,'a','p','2025-12-01'),null);
 assert.equal(currentConception(data,chat,'b','p','2025-12-01'),'2025-12-01');
 assert.equal(considerPregnancy(data,chat,'a','p',base,settings,'2026-01-10',0,'sent'),false);
 // 结束后旧楼不复活；之后新补记的一次照样能判
 assert.equal(tryManualPregnancy(data,chat,'a','p',base,settings,'2026-01-10').conceived,false,'the test never rolls');
 assert.equal(judgeIntimacy(data,chat,'a','p',base,settings,{date:'2026-01-10',token:'manual:new'}),true);
 assert.equal(currentConception(data,chat,'a','p'),'2026-01-10');
});

test('四位低年份跨世纪时周期、孕龄和预产期使用同一日期口径',()=>{
 const ordinary={...base,anchorDate:'0099-12-31',length:28,periodLength:5,pregnancy:{enabled:false}};
 const period=getCycleInfo(ordinary,'0099-12-31');
 assert.equal(period.phase,'period');assert.equal(period.periodStart,'0099-12-31');assert.equal(period.nextPeriodDate,'0100-01-28');
 const data={};registerPregnancy(data,chat,'a','p','0099-12-31',2,0);
 const pregnancy=getCycleInfo(withRegistration(data),'0100-01-01').pregnancy;
 assert.equal(pregnancy.weeks,2);assert.equal(pregnancy.days,1);assert.equal(pregnancy.dueDate,'0100-09-23');
});

test('架空纪年只将相对周期天数放入提示，不暴露内部计算日期',()=>{
 const cycle={...base,anchorDate:'0099-12-31',length:28,periodLength:5,pregnancy:{enabled:false}};
 const state={settings,cycle,storyDate:'0099-12-31',storyDateLabel:'景和九十九年十二月三十一日',events:[]};
 const prompt=buildInjection(state);
 assert.match(prompt,/经期第1天/);assert.doesNotMatch(prompt,/下次预计|0099|0100/);
 assert.doesNotMatch(getPromptView(state,'cycle','notice').actual,/0099|0100/);
 state.storyDate='0100-01-25';assert.match(buildInjection(state),/还有3天/);assert.doesNotMatch(buildInjection(state),/0099|0100/);
});

test('孕期每日反应稳定稀疏，阶段自填时不叠加，宝宝变化按权限发送',()=>{
 for(const [stage,weeks] of [['early',5],['middle',17],['late',29]]) {
  const data={};registerPregnancy(data,chat,'a','p','2026-01-01',weeks,0);
  const cycle=withRegistration(data),base=DEFAULT_PREGNANCY_DESCRIPTIONS[stage],seen=new Set();let extra=0,differentContext=false;
  assert.ok(DEFAULT_PREGNANCY_REACTIONS[stage].length>=3);assert.ok(DEFAULT_PREGNANCY_BABY[stage]);
  for(let i=0;i<60;i++) {
   const date=new Date(Date.parse('2026-01-01T00:00:00Z')+i*86400000).toISOString().slice(0,10);
   const info=getCycleInfo(cycle,date,'chat-a-persona-a');assert.equal(info.pregnancy.stage,stage);
   assert.equal(info.pregnancy.description,getCycleInfo(cycle,date,'chat-a-persona-a').pregnancy.description);
   assert.equal(info.description,info.pregnancy.description);assert.equal(info.pregnancy.baby,DEFAULT_PREGNANCY_BABY[stage]);
   assert.ok(info.pregnancy.description.startsWith(base));
   if(info.pregnancy.description!==base) {extra++;const reaction=info.pregnancy.description.slice(base.length).trim();assert.ok(DEFAULT_PREGNANCY_REACTIONS[stage].includes(reaction));seen.add(reaction);}
   if(info.pregnancy.description!==getCycleInfo(cycle,date,'chat-b-persona-a').pregnancy.description)differentContext=true;
   const state={settings,cycle,storyDate:date,pregnancyVariationKey:'chat-a-persona-a',events:[]};
   const prompt=buildInjection(state);assert.ok(prompt.includes(info.pregnancy.description));assert.equal(prompt.split(info.pregnancy.baby).length-1,1);
   assert.equal(getPromptView(state,'cycle','notice').actual,prompt);
   assert.equal(buildInjection({...state,cycle:{...cycle,mode:'player'}}),'');
  }
  assert.ok(extra>=5 && extra<=35);assert.ok(seen.size>=2);assert.equal(differentContext,true);
  cycle.pregnancy.stageDescriptions={[stage]:'自定义状态'};
  for(const day of ['2026-01-01','2026-01-02','2026-01-03'])assert.equal(getCycleInfo(cycle,day,'chat-a-persona-a').pregnancy.description,'自定义状态');
 }
});
