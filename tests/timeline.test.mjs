import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDate, parseStoryYear, deriveTimeline, messagesHash} from '../timeline.js';
import {parseSmartResult} from '../smart.js';
test('明确日期、次日和半个月后按剧情而非现实时间推进',()=>{
  assert.equal(parseDate('2026年2月27日。次日。半个月后'), '2026-03-15');
  assert.equal(parseDate('February 28, 2024. The next day'), '2024-02-29');
  assert.equal(parseDate('回忆起2020年1月1日。次日','2026-03-01'),'2026-03-02');
  assert.equal(parseDate('次日'),null);
  assert.equal(parseDate('明天见','2026-01-01'),'2026-01-01');
  assert.equal(parseDate('三天后再来','2026-01-01'),'2026-01-01');
  assert.equal(parseDate('半个月过去了','2026-01-01'),'2026-01-16');
  assert.equal(parseDate('3月1日','2026-02-01'),'2026-03-01');
});
test('重抽、编辑、删除和校准通过当前内容重算',()=>{
  let msgs=[{mes:'2026-01-01 初次见面'},{mes:'次日 第一次约会'}];
  let a=deriveTimeline(msgs); assert.equal(a.storyDate,'2026-01-02'); assert.equal(a.events.length,2);
  msgs[1]={mes:'三天后'}; a=deriveTimeline(msgs); assert.equal(a.storyDate,'2026-01-04'); assert.equal(a.events.length,1);
  const calibration={date:'2027-02-01',index:2,prefix:messagesHash(msgs)};
  assert.equal(deriveTimeline([...msgs,{mes:'次日'}],calibration).storyDate,'2027-02-02');
  msgs[0]={mes:'2028-02-01'}; assert.equal(deriveTimeline(msgs,calibration).storyDate,'2028-02-04');
});
test('剧情日期来源按有效锚点和之后消息推进',()=>{
 const prefix=[{mes:'背景信息'}], anchor={date:'2024-01-01',index:1,prefix:messagesHash(prefix)};
 assert.equal(deriveTimeline(prefix).dateSource,'none');
 assert.equal(deriveTimeline([{mes:'2024-01-01'}]).dateSource,'auto');
 assert.equal(deriveTimeline([...prefix,{mes:'次日'}],anchor,'manual').dateSource,'manual');
 assert.equal(deriveTimeline([...prefix,{mes:'次日'}],anchor,'smart').dateSource,'smart');
 assert.equal(deriveTimeline([...prefix,{mes:'2025-02-03'}],anchor,'manual').dateSource,'auto');
 assert.equal(deriveTimeline([{mes:'已改写'},{mes:'次日'}],anchor,'manual').dateSource,'none');
 const systemThenNext=[...prefix,{is_system:true,mes:'system'},{mes:'次日'}];
 assert.equal(deriveTimeline(systemThenNext,anchor,'manual').storyDate,'2024-01-02');
});
test('手动锁定后相对与绝对日期不改动，历史事件保留原日',()=>{
 const initial=[{mes:'2026-01-01 初次见面'}], extra=[{mes:'次日 第一次约会'},{mes:'2030-02-03 确定关系'}];
 const locked=deriveTimeline([...initial,...extra],null,'manual',{date:'2026-05-10',index:1});
 assert.equal(locked.storyDate,'2026-05-10');assert.equal(locked.dateSource,'manual');
 assert.deepEqual(locked.events.map(x=>x.date),['2026-01-01','2026-05-10','2026-05-10']);
 const noDate=deriveTimeline([...initial,...extra],null,'manual',{date:null,index:1});
 assert.equal(noDate.storyDate,null);assert.equal(noDate.dateSource,'none');assert.equal(noDate.events.length,1);
 assert.equal(deriveTimeline([...initial,...extra]).storyDate,'2030-02-03');
});
test('智能结果只接受有效日期并限长',()=>{
  assert.deepEqual(parseSmartResult('{"storyDate":"2026-02-30","events":[{"title":"初见","date":"2026-01-01","type":"first_meet"}]}').storyDate,null);
  assert.equal(parseSmartResult('{"storyDate":null,"events":[{"title":"初见","date":"2026-01-01"}]}').events.length,1);
});
test('只明确当前背景年份，不虚构月日，也忽略回忆或计划',()=>{
  assert.equal(parseStoryYear('故事背景：2028年'), '2028');
  assert.equal(parseStoryYear('Current year: 2032'), '2032');
  assert.equal(parseStoryYear('回忆起当年2021年。计划明年2034年去旅行'),null);
  assert.equal(parseStoryYear('曾经是2019年，现在是2026年'), '2026');
  const a=deriveTimeline([{mes:'现在是2028年'}]); assert.equal(a.storyYear,'2028'); assert.equal(a.storyDate,null);
  const b=deriveTimeline([{mes:'2027-01-01'},{mes:'背景年份：2028'}]); assert.equal(b.storyYear,'2027');
});

test('生日、纪念日、上次下次和状态栏里的别的日子不改剧情今天，今天的生日照样记下',()=>{
 const today=t=>deriveTimeline([{mes:'2026-04-13，细雨。'},{mes:t}],null,'manual',null,true).storyDate;
 for(const t of ['生日｜3月5日','纪念日｜4月20日','上次见面｜2026-04-01','经期｜4月10日','约会｜4月14日晚上','下次经期｜4月30日','截止日期｜2026-05-01','预产期｜2026年12月1日','他的生日是3月5日。','上个月3月5日他来过。','好感度｜85｜生日：3月5日','昨天是他的生日，4月12日。','生日定在4月12日。','出生于2026年4月12日。','他生于2026年4月12日。'])
  assert.equal(today(t),'2026-04-13',t);
 assert.equal(today('日期｜2026-04-14'),'2026-04-14');
 assert.equal(today('时间：2026年4月15日 周三'),'2026-04-15');
 assert.equal(today('三天后'),'2026-04-16');
 const events=deriveTimeline([{mes:'2026-04-13。乙蓝的生日就是今天。'}],null,'manual',null,true,null,{user:'小甲',character:'乙蓝'}).events;
 assert.ok(events.some(e=>e.type==='birthday' && e.date==='2026-04-13'));
});