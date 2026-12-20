import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimeline, parseDate, parseSceneClock, messagesHash} from '../timeline.js';
import {getDatePromptView} from '../date-prompt.js';

const message=mes=>({mes});
const sample=`<bbs_start>天星历四百一十七年夏·申时四刻</bbs_start>
<content><!-- draft:P1 2020-01-01 卯时 --></content>
<bbs_end>天星历四百一十七年夏·酉时初刻</bbs_end>
<mise-en-scene>
NOW｜明月宫侧厅，天星历四百一十七年夏·酉时初刻，灯影初上
NEXT｜明天 2099-12-31 12:30
</mise-en-scene>
<GM变量>{"世界":{"日期":"天星历417-6-15"},"GM调度":{"暗线_更新":{}}}</GM变量>`;

test('起止标签、当前场景与世界变量融合，草稿和计划不参与',()=>{
  const result=deriveTimeline([message(sample)]);
  assert.equal(result.storyDate,'0417-06-15');
  assert.equal(result.storyDateLabel,'天星历417年6月15日');
  assert.equal(result.storyTime,'酉时初刻');
  assert.equal(result.storyYear,null);
  assert.equal(parseDate(sample),'0417-06-15');
  assert.equal(parseSceneClock(sample),'酉时初刻');
  assert.equal(deriveTimeline([message(sample.replace(/<GM变量>[\s\S]*?<\/GM变量>/,'') )]).storyDate,null);
});
test('同纪年同季可保留完整日期，季节本身不能借旧公历造日期',()=>{
  const a=deriveTimeline([message('天星历417-6-15'),message('天星历四百一十七年夏·酉时初刻')]);
  assert.equal(a.storyDate,'0417-06-15'); assert.equal(a.storyDateLabel,'天星历417年6月15日');
  assert.equal(a.storyTime,'酉时初刻');
  const b=deriveTimeline([message('2026-02-14 09:00'),message('庆历四年暮春 辰时三刻')]);
  assert.equal(b.storyDate,null); assert.equal(b.storyDateLabel,'庆历四年暮春'); assert.equal(b.storyTime,'辰时三刻');
});
test('完整中文纪年推进与公历切换不串坐标',()=>{
  const a=deriveTimeline([message('永安三年腊月初七 卯时'),message('次日')]);
  assert.equal(a.storyDate,'0003-12-08'); assert.equal(a.storyDateLabel,'永安3年12月8日'); assert.equal(a.storyTime,null);
  assert.equal(parseDate('永安三年腊月初七。次日'),'0003-12-08');
  const b=deriveTimeline([message('永安三年腊月初七 卯时'),message('2026-2-14 08:15')]);
  assert.equal(b.storyDate,'2026-02-14'); assert.equal(b.storyDateLabel,null); assert.equal(b.storyTime,'08:15');
});
test('普通正文、中文日期和时刻，跨日清除旧时刻',()=>{
  assert.equal(parseSceneClock('正文没有时刻'),null);
  assert.equal(parseSceneClock('上午八点半，后来下午三点二十分'),'15:20');
  const a=deriveTimeline([message('二〇二六年二月十四日 8:05'),message('次日')]);
  const gregorian=deriveTimeline([message('今天2026年2月14日 08:15')]);
  assert.equal(gregorian.storyDate,'2026-02-14'); assert.equal(gregorian.storyDateLabel,null);
  assert.equal(a.storyDate,'2026-02-15'); assert.equal(a.storyTime,null);
  const b=deriveTimeline([message('<bbs_start>2026-2-14 08:00</bbs_start>\n<bbs_end>2026-2-15 19:45</bbs_end>')]);
  assert.equal(b.storyDate,'2026-02-15'); assert.equal(b.storyTime,'19:45');
});
test('忽略计划、回忆、代码和非当前状态栏',()=>{
  const text='现在 2026-02-14 08:00。回忆2020-01-01 02:00。计划明年2030-01-01 11:00\n```js\n2022-01-01 01:00\n```\nCAL｜2040-01-01 23:00\nNEXT｜2050-01-01 20:00';
  assert.equal(parseDate(text),'2026-02-14'); assert.equal(parseSceneClock(text),'08:00');
});
test('手动锁优先，跨日和重抽切聊不保留不可靠时刻',()=>{
  const before=[message('2026-02-14 08:00')];
  const locked=deriveTimeline([...before,message('2030-01-01 09:00')],null,'manual',{index:1,date:'2026-02-15'});
  assert.equal(locked.storyDate,'2026-02-15'); assert.equal(locked.storyTime,null); assert.equal(locked.storyDateLabel,null);
  assert.equal(deriveTimeline([message('2026-02-14 08:00')]).storyTime,'08:00');
  assert.equal(deriveTimeline([message('2026-02-14')]).storyTime,null);
  assert.equal(deriveTimeline([message('另一段聊天')]).storyDate,null);
  const anchor={index:1,date:'2027-01-01',prefix:messagesHash(before)};
  assert.equal(deriveTimeline(before,anchor).storyTime,null);
});
test('日期提示优先原纪年，兼容时刻、关闭及自定义模板',()=>{
  const state={storyDate:'0417-06-15',storyDateLabel:'天星历417年6月15日',storyTime:'酉时初刻',settings:{dateMode:'notice'}};
  assert.equal(getDatePromptView(state,'notice').actual,'当前剧情日期：天星历417年6月15日 酉时初刻。');
  assert.equal(getDatePromptView({...state,settings:{dateMode:'notice',dateTemplate:'今日：{内容}'}},'notice').actual,'今日：天星历417年6月15日 酉时初刻');
  assert.equal(getDatePromptView({...state,settings:{dateMode:'off'}},'off').actual,'');
  assert.equal(getDatePromptView({...state,settings:{dateMode:'player'}},'player').actual,'');
});

test('人物口语不是钟点，计划与 GM 笔记不能覆盖场景',()=>{
  for (const text of ['有一点困','点了两点水','给我一点时间','吃点心','三点建议','二点五度','计划明天三点见']) assert.equal(parseSceneClock(text),null);
  const text=`<bbs_end>2026年2月14日 08:15</bbs_end>
  人物有一点困，说了三点建议。
  <GM变量>{"世界":{"日期":"2026-2-14"},"GM调度":{"暗线_更新":"2030-01-01 22:00"},"GM笔记":"2040-01-01 23:00"}</GM变量>`;
  const result=deriveTimeline([message(text)]);
  assert.equal(result.storyDate,'2026-02-14'); assert.equal(result.storyDateLabel,null); assert.equal(result.storyTime,'08:15');
  assert.equal(parseSceneClock(text),'08:15');
  const nextDay=deriveTimeline([message('<bbs_end>2026-2-14 08:15</bbs_end>\n<GM变量>{"世界":{"日期":"2026-2-15"}}</GM变量>')]);
  assert.equal(nextDay.storyDate,'2026-02-15'); assert.equal(nextDay.storyTime,null);
});


test('普通经历、年龄和关系时长不会被误读为架空纪年',()=>{
  for (const line of ['我们认识三年了','两人结婚已有五年','已经过去两年','在一起一年','交往满两周年','她二十八岁','他们经历三年']) {
    const result=deriveTimeline([{mes:'2026-02-14'}, {mes:line}]);
    assert.equal(result.storyDate,'2026-02-14',line);
    assert.equal(result.storyDateLabel,null,line);
    assert.equal(parseDate(line,'2026-02-14'),'2026-02-14',line);
  }
  assert.equal(deriveTimeline([{mes:'2026-02-14'},{mes:'庆历四年暮春'}]).storyDateLabel,'庆历四年暮春');
  assert.equal(deriveTimeline([{mes:'2026-02-14'},{mes:'永安三年腊月初七'}]).storyDate,'0003-12-07');
  assert.equal(deriveTimeline([{mes:'2026-02-14'},{mes:'日期：永安三年'}]).storyDateLabel,'永安三年');
  assert.equal(deriveTimeline([{mes:'2026-02-14'},{mes:'<bbs_end>永安三年</bbs_end>'}]).storyDateLabel,'永安三年');
  assert.equal(deriveTimeline([{mes:'2026-02-14'},{mes:'天星历四百一十七年'}]).storyDateLabel,'天星历四百一十七年');
});
