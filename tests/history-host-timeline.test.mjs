import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimelineWithMessageDates,deriveTimelineWithMessageDatesAsync} from '../timeline.js';

test('历史逐楼日期分批重放与现有同步时间线等价，并先上报进度',async()=>{
 const chat=[{mes:'2031年6月1日。',is_user:false},...Array.from({length:43},(_,i)=>({mes:i%8===0?'次日。':'平常的一天。',is_user:i%2===0}))];
 for(const [anchor,mode,lock,options] of [[null,'manual',null,{autoFill:true,seed:'fixture'}],
  [{date:'2031-06-03',index:2},'smart',null,{}],[null,'manual',{index:20,date:'2031-07-01'},{}]]){
  const expected=deriveTimelineWithMessageDates(chat,anchor,mode,lock,true,null,{},options),progress=[];
  const pending=deriveTimelineWithMessageDatesAsync(chat,anchor,mode,lock,true,null,{},options,{onProgress:p=>progress.push(p)});
  assert.deepEqual(progress[0],{done:0,total:chat.length},'首次进度在执行逐楼工作前报告');
  const actual=await pending;assert.deepEqual(actual,expected);
  assert.deepEqual(actual.dateCalibration,expected.dateCalibration);assert.deepEqual(actual.cycleDateCalibration,expected.cycleDateCalibration);
  assert.equal(progress.at(-1).done,chat.length);assert.ok(progress.length>=3,'长聊天会分批让出主线程');
 }
});

test('逐楼日期回放在下一批前响应取消，不继续遍历剩余楼',async()=>{
 let live=true,reads=0;const chat=Array.from({length:100},()=>({get mes(){reads++;return '2031-06-01。';},is_user:false}));
 const pending=deriveTimelineWithMessageDatesAsync(chat,null,'manual',null,false,null,{}, {},{
  isCurrent:()=>live,onProgress:p=>{if(p.done>=20)live=false;},
 });
 await assert.rejects(pending,error=>error.code==='RUCHANG_HISTORY_STALE');
 assert.ok(reads<100,'取消后不能继续处理后续楼');
});


test('历史日期快路径逐楼与同步结果一致，覆盖叙事、架空、节日与时间锁',async()=>{
 const phrases=[
  '窗帘轻轻晃动。','2031年5月1日 18:20。','次日清晨。','三天后他们出门。',
  '【日期：星河纪二百六十八年夏】','星河纪268年六月初三。','<bbs_start>星河纪268年六月初三</bbs_start>日常叙事。<bbs_end>星河纪268年六月初四</bbs_end>',
  '2032-12-24 23:40-00:30。','Christmas Day。','我们在房间里说话。','2026年4月18日。',
  '回忆里是2020年，明天见。','January 12, 2033。','后天再去。','两周后她回来了。',
 ];
 const chat=Array.from({length:180},(_,i)=>({mes:phrases[i%phrases.length],is_user:i%3===0}));
 for(const [anchor,mode,lock,options] of [[null,'manual',null,{autoFill:true,seed:'fixture'}],[{date:'2030-05-02',index:4},'smart',null,{}],[null,'manual',{index:30,date:'2033-07-01'},{}]]){
  const baseline=deriveTimelineWithMessageDates(chat,anchor,mode,lock,true,null,{},options);
  const fast=await deriveTimelineWithMessageDatesAsync(chat,anchor,mode,lock,true,null,{},{...options,historyDatesOnly:true});
  for(const key of ['messageDates','messageDateEstimated','messageDateEra','storyDate','storyYear','storyEraYear','storyEraName','dateEstimated','dateYearKnown','storyTime','storyDatePrecision'])assert.deepEqual(fast[key],baseline[key],key);
  assert.deepEqual(fast.dateCalibration,baseline.dateCalibration);assert.deepEqual(fast.cycleDateCalibration,baseline.cycleDateCalibration);
 }
});
