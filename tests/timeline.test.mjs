import test from 'node:test';
import assert from 'node:assert/strict';
import {parseDate, deriveTimeline, messagesHash} from '../timeline.js';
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
test('智能结果只接受有效日期并限长',()=>{
  assert.deepEqual(parseSmartResult('{"storyDate":"2026-02-30","events":[{"title":"初见","date":"2026-01-01","type":"first_meet"}]}').storyDate,null);
  assert.equal(parseSmartResult('{"storyDate":null,"events":[{"title":"初见","date":"2026-01-01"}]}').events.length,1);
});
