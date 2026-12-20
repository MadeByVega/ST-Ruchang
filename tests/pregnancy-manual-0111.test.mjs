import test from 'node:test';
import assert from 'node:assert/strict';
import {tryManualPregnancy,currentConception,currentPregnancySnapshot,resetPregnancy,considerPregnancy} from '../pregnancy.js';
import {getCycleInfo,buildInjection,evaluatePregnancy,DEFAULT_DISCOVERY_TEXTS} from '../cycle.js';

const date='2026-01-10',chat=[{mes:'普通聊天',send_date:'one'}],settings={enabled:true,cycleEnabled:true};
const cycle={enabled:true,mode:'notice',seed:'manual',discovery:'partner',pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}};
const never={...cycle,pregnancy:{...cycle.pregnancy,probability:0}};

test('没有该人设的成功判定时不扫描聊天正文',()=>{
 const message={is_user:false};Object.defineProperty(message,'mes',{get(){throw new Error('不应读取正文');}});
 assert.equal(currentPregnancySnapshot({pregnancyAttempts:[{chat:'other',persona:'p',conceived:true}]},[message],'a','p').identity,null);
 assert.equal(currentConception({pregnancyAttempts:[{chat:'a',persona:'p',conceived:false}]},[message],'a','p'),null);
});

test('手动试算未中不写，同日同概率固定，成功只记当前聊天和 Persona',()=>{
 const data={};
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,null).reason,'no-date');
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,{...settings,enabled:false},date).reason,'disabled');
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',never,settings,date).conceived,false);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',never,settings,date).conceived,false);assert.equal(data.pregnancyManual,undefined);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date).conceived,true);
 assert.equal(currentConception(data,chat,'chat-a','persona-a'),date);assert.equal(currentConception(data,chat,'chat-b','persona-a'),null);assert.equal(currentConception(data,chat,'chat-a','persona-b'),null);
 const reopened=structuredClone(data);assert.equal(currentConception(reopened,[],'chat-a','persona-a'),date);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date).reason,'already-conceived');
 assert.equal(considerPregnancy(data,[...chat,{mes:'我们发生了性关系。',is_user:true,send_date:'two'}],'chat-a','persona-a',cycle,settings,date,1,'sent'),false);
 resetPregnancy(data,chat,'chat-a','persona-a');assert.equal(currentConception(data,chat,'chat-a','persona-a'),null);
 assert.equal(tryManualPregnancy(data,chat,'chat-a','persona-a',cycle,settings,date).conceived,true);
});

test('手动和自动使用相同固定数值，失败不妨碍自动并可调整概率',()=>{
 const mid={...cycle,pregnancy:{...cycle.pregnancy,probability:0.5}}, event=[{mes:'我们发生了性关系。',is_user:true,send_date:'one'}];
 const expected=evaluatePregnancy(mid,{date,id:`chat-a:persona-a:${date}`});
 for(let i=0;i<3;i++)assert.equal(tryManualPregnancy({},event,'chat-a','persona-a',mid,settings,date).conceived,expected.conceived);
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
 const state={settings:{...settings,injectEnabled:true},cycle:effective,storyDate:'2026-01-17',events:[]};
 const info=getCycleInfo(effective,state.storyDate);assert.equal(info.pregnancy.weeks,3);assert.equal(info.pregnancy.dueDate,'2026-10-03');
 const prompt=buildInjection(state);assert.equal(prompt.includes('孕期：3周0天'),true);assert.equal(prompt.includes(`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`),true);assert.equal(prompt.includes('虚构孕期'),false);
 assert.equal(buildInjection({...state,cycle:{...effective,mode:'player'}}),'');
});


test('经期提示只报一次阶段，保留天数、自定义名称和模板',()=>{
 const state={storyDate:'2026-01-10',settings:{enabled:true,cycleEnabled:true,injectEnabled:true},cycle:{...cycle,anchorDate:'2026-01-10',pregnancy:{enabled:false},phaseNames:{period:'月潮'},templates:{notice:'请记住：{内容}'}}};
 const prompt=buildInjection(state);assert.equal(prompt.startsWith('请记住：'),true);assert.equal(prompt.includes('月潮第1天'),true);assert.equal(prompt.includes('当前阶段：月潮'),false);
});
