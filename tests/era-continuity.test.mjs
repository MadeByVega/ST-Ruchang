import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimeline,deriveTimelineWithMessageDates} from '../timeline.js';
import {readMemoryScene} from '../memory-source.js';

const m=(mes,extra)=>({mes,...(extra?{extra}: {})});
test('楼兰场景中同年同季的季节与 GM 完整日期互补，不凭季节造日期',()=>{
 const first='<bbs_start>赫炎历四百一十七年夏·子时二刻</bbs_start>\n<GM变量>{"世界":{"日期":"0417-6-15"}}</GM变量>';
 const result=deriveTimelineWithMessageDates([m(first),m('<bbs_end>赫炎历四百一十七年夏·丑时初刻</bbs_end>')]);
 assert.equal(result.storyDate,'0417-06-15');assert.equal(result.storyEraYear,'0417');assert.equal(result.storyYear,null);
 assert.match(result.storyDateLabel,/赫炎历/);assert.equal(result.storyTime,'丑时初刻');
 assert.deepEqual(result.messageDates,['0417-06-15','0417-06-15']);
 const structured=deriveTimeline([m('赫炎历四百一十七年夏。<GM变量>{\"世界\":{\"年\":417,\"月\":6,\"日\":15}}</GM变量>')]);
 assert.equal(structured.storyDate,'0417-06-15');assert.match(structured.storyDateLabel,/赫炎历/);
 assert.equal(deriveTimeline([m('<GM变量>{\"世界\":{\"年\":417,\"月\":6,\"日\":15}}</GM变量>')]).storyDate,null);
 const reverse=deriveTimeline([m('0417-6-15。赫炎历四百一十七年夏·子时二刻。')]);
 assert.equal(reverse.storyDate,'0417-06-15');assert.match(reverse.storyDateLabel,/赫炎历/);
 const partial=deriveTimeline([m('赫炎历四百一十七年夏·子时二刻')]);
 assert.equal(partial.storyDate,null);assert.equal(partial.storyYear,null);assert.equal(partial.storyEraYear,'0417');assert.equal(partial.storyTime,'子时二刻');
 const calendar=deriveTimeline([m('公历0417-6-15。赫炎历四百一十七年夏。')]);assert.equal(calendar.storyDate,null);
 const conflict=deriveTimeline([m('赫炎历417-6-15'),m('赫炎历四百一十八年夏·子时二刻')]);
 assert.equal(conflict.storyDate,null);assert.equal(conflict.storyEraYear,'0418');
});

test('同楼记忆只补兼容年月日与缺失时刻，正文时刻和手动日期优先',()=>{
 const mem={index:0,text:'日期：赫炎历417-6-15\n时间：子时二刻',source:'通用记忆'};
 const onlySeason=deriveTimeline([m('赫炎历四百一十七年夏')],null,'manual',null,false,mem);
 assert.equal(onlySeason.storyDate,'0417-06-15');assert.equal(onlySeason.storyTime,'子时二刻');
 const numeric={...mem,text:'日期：0417-6-15\n时间：丑时初刻'};
 const body=deriveTimeline([m('赫炎历四百一十七年夏·子时二刻')],null,'manual',null,false,numeric);
 assert.equal(body.storyDate,'0417-06-15');assert.equal(body.storyTime,'子时二刻');assert.match(body.storyDateLabel,/赫炎历/);
 const laterMemory={index:1,text:'日期：赫炎历417-6-16\n时间：寅时',source:'通用记忆'};
 const later=deriveTimeline([m('赫炎历417-6-15'),m('赫炎历四百一十七年夏')],null,'manual',null,false,laterMemory);
 assert.equal(later.storyDate,'0417-06-16');assert.equal(later.storyTime,'寅时');
 const explicit=deriveTimeline([m('赫炎历417-6-15'),m('赫炎历417-6-17')],null,'manual',null,false,laterMemory);
 assert.equal(explicit.storyDate,'0417-06-17');
 const relative=deriveTimeline([m('赫炎历417-6-15'),m('赫炎历四百一十七年夏，次日')],null,'manual',null,false,{...laterMemory,text:'日期：赫炎历417-6-18'});
 assert.equal(relative.storyDate,'0417-06-16');
 const mismatch=deriveTimeline([m('赫炎历四百一十八年夏')],null,'manual',null,false,mem);
 assert.equal(mismatch.storyDate,null);assert.equal(mismatch.storyTime,null);
 const locked=deriveTimeline([m('赫炎历四百一十七年夏')],null,'manual',{index:0,date:'0417-06-20'},false,mem);
 assert.equal(locked.storyDate,'0417-06-20');
});

test('有限记忆中最近楼只有时刻时，仍可用有效旧楼的完整日期',()=>{
 const messages=[m('没有日期的正文',{scene:{date:'赫炎历417-6-15',chatId:'x'}}),m('赫炎历四百一十七年夏',{scene:{time:'子时二刻',chatId:'x'}})];
 const context={chatId:'x',chat:messages,name1:'舟'};const memory=readMemoryScene(context);
 assert.equal(memory.index,1);assert.equal(memory.dateHistory.index,0);
 const state=deriveTimeline(messages,null,'manual',null,false,memory);
 assert.equal(state.storyDate,'0417-06-15');assert.equal(state.storyTime,'子时二刻');
 const wrong=[m('旧楼',{scene:{date:'赫炎历417-6-15',chatId:'old'}}),messages[1]];
 assert.equal(readMemoryScene({...context,chat:wrong}).dateHistory,undefined);
 const changed=[m('旧楼',{scene:{date:'赫炎历417-6-15',swipe_id:0}}),messages[1]];
 changed[0].swipes=['a','b'];changed[0].swipe_id=1;
 assert.equal(readMemoryScene({...context,chat:changed}).dateHistory,undefined);
 const long=[messages[0],...Array.from({length:12},()=>m('正文')),messages[1]];
 assert.equal(readMemoryScene({...context,chat:long}).dateHistory,undefined);
});
