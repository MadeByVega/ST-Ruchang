import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimeline,deriveTimelineWithMessageDates,messagesHash} from '../timeline.js';

const m=mes=>({mes});
test('逐楼剧情日单向推进，系统与无效楼为空，后文不能倒填开场白',()=>{
 const messages=[m('开场白没有日期'),m('2026-02-14'),{is_system:true,mes:'2030-01-01'},m('次日'),null,{mes:'普通玩家说话',is_user:true}];
 const result=deriveTimelineWithMessageDates(messages);
 assert.deepEqual(result.messageDates,[null,'2026-02-14',null,'2026-02-15',null,'2026-02-15']);
 assert.equal(result.storyDate,'2026-02-15');
 assert.equal('messageDates' in deriveTimeline(messages),false);
});
test('手动锁和经过校验的智能锚点按照楼号生效',()=>{
 const messages=[m('2026-01-01'),m('次日'),m('2028-01-01'),m('次日')];
 const locked=deriveTimelineWithMessageDates(messages,null,'manual',{index:2,date:'2027-06-01'});
 assert.deepEqual(locked.messageDates,['2026-01-01','2026-01-02','2027-06-01','2027-06-01']);
 const calibration={date:'2027-06-01',index:2,prefix:messagesHash(messages.slice(0,2))};
 const anchored=deriveTimelineWithMessageDates(messages,calibration,'smart');
 assert.deepEqual(anchored.messageDates,['2026-01-01','2026-01-02','2028-01-01','2028-01-02']);
 const follow=deriveTimelineWithMessageDates([messages[0],messages[1],m('次日')],calibration,'smart');
 assert.deepEqual(follow.messageDates,['2026-01-01','2026-01-02','2027-06-02']);
});
test('架空日期同年季节、普通正文与系统隐藏楼不抹掉已有完整日期',()=>{
 const messages=[m('开场白'),m('天星历417-6-15'),m('没有日期的正文'),{is_system:true,mes:'2028-12-31'},m('天星历四百一十七年夏·酉时初刻')];
 const result=deriveTimelineWithMessageDates(messages);
 assert.deepEqual(result.messageDates,[null,'0417-06-15','0417-06-15',null,'0417-06-15']);
 assert.equal(result.storyDateLabel,'天星历417年6月15日');assert.equal(result.storyTime,'酉时初刻');
});
test('GM 变量中解析 JSON 围栏、分开的世界年月日及世界日期，不读暗线',()=>{
 const enclosed='<GM变量>\n```json\n{"世界":{"年":"天星历四百一十七","月":6,"日":15,"时间":"酉时初刻"},"GM笔记":"2030-12-31"}\n```\n</GM变量>';
 let result=deriveTimeline([m(enclosed)]);
 assert.equal(result.storyDate,'0417-06-15');assert.equal(result.storyDateLabel,'天星历四百一十七年6月15日');assert.equal(result.storyTime,'酉时初刻');
 result=deriveTimeline([m('<GM变量>{"世界":{"日期":{"年":2026,"月":2,"日":14}},"暗线":{"日期":"2030-12-31"}}</GM变量>')]);
 assert.equal(result.storyDate,'2026-02-14');
 result=deriveTimeline([m('<GM变量>{"世界日期":"2026-2-14","暗线日期":"2030-12-31"}</GM变量>')]);
 assert.equal(result.storyDate,'2026-02-14');
 assert.equal(deriveTimeline([m('<GM变量>{"GM笔记":{"年":2026,"月":2,"日":14}}</GM变量>')]).storyDate,null);
 assert.equal(deriveTimeline([m('<GM变量>{"世界":{"年":417,"月":6,"日":15}}</GM变量>')]).storyDate,null);
});
