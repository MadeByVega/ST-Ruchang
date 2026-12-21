import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimeline,parseDate,parseSceneClock} from '../timeline.js';
import {readMemoryScene} from '../memory-source.js';

const chat=[
 {mes:'<bbs_start>帝国历214年 12月24日 23:47</bbs_start>\n<bbs_end>214/12/24 23:47～23:59</bbs_end>',is_user:false},
 {mes:'我们继续说话。',is_user:true},
 {mes:'<bbs_start>帝国历214年</bbs_start>\n<bbs_end>214/12/25 00:20</bbs_end>',is_user:false},
];
const ctx=(messages=chat)=>({chatId:'case-a',chat:messages,name1:'小舟',name2:'阿澄'});
test('帝国历短年跨午夜以正文最新有效 bbs_end 为准，无需记忆',()=>{
 const result=deriveTimeline(chat);
 assert.equal(result.storyDate,'0214-12-25');assert.match(result.storyDateLabel,/帝国历214年12月25日/);assert.equal(result.storyTime,'00:20');
 for(const text of ['帝国历214年12月25日','帝国历214年 12月25日','帝国历214年·12月25日','帝国历２１４年　１２月２５日','帝国历 214年 12月25日','日期：帝国历 214 / 12 / 25'])assert.equal(parseDate(text),'0214-12-25',text);
 for(const text of ['日期：214/12/25','日期：２１４／１２／２５','日期：214 / 12 / 25','214/12/25 00:20'])assert.equal(parseDate(text),'0214-12-25',text);
 for(const text of ['路牌写着214/12/25号','比例为1/2/3','编号214/12/25后面的门'])assert.equal(parseDate(text),null,text);
 assert.equal(parseSceneClock('２１４／１２／２４ ２３：４７～２３：５９'),'23:59');
 const conflicting='<bbs_end>214/12/24 23:59</bbs_end>\n帝国历214年12月25日 00:20。';
 const clock=deriveTimeline([{mes:conflicting}]);assert.equal(clock.storyDate,'0214-12-25');assert.equal(clock.storyTime,'00:20');
 const omitted=[...chat,{mes:'<bbs_end>300/01/01 08:00</bbs_end>',extra:{bbs_omit:true}}];
 assert.equal(deriveTimeline(omitted).storyDate,'0214-12-25');assert.equal(deriveTimeline(omitted).storyTime,'00:20');
 const locked=deriveTimeline(chat,null,'manual',{index:0,date:'0214-12-23'});assert.equal(locked.storyDate,'0214-12-23');
 assert.equal(deriveTimeline([{mes:'帝国历214年 12月25日'}, {mes:'帝国历214年 00:20'}]).storyDate,'0214-12-25');
 const midnight='<bbs_start>帝国历214年 12月24日 23:59</bbs_start>\n<bbs_end>214/12/25 00:20</bbs_end>\n<GM变量>{"世界":{"日期":"帝国历214年12月24日"}}</GM变量>';
 assert.equal(deriveTimeline([{mes:midnight}]).storyDate,'0214-12-25');assert.equal(parseDate(midnight),'0214-12-25');
});

test('旧楼有效位置可留给未摘要末楼，日期时刻仍属于原楼',()=>{
 const old=globalThis.STBaiBaiBook;let reads=0;
 try {
  globalThis.STBaiBaiBook={apiVersion:1,getFloor(index){reads++;return {apiVersion:1,chat:{id:'case-a',length:3},floor:index,role:'assistant',memory:index===0?{valid:true,timeEnd:'２１４／１２／２４　２３：４７～２３：５９',delta:{location:'奥斯顿府邸-客厅壁炉旁'}}:{valid:false}};}};
  const scene=readMemoryScene(ctx());assert.equal(scene.index,0);assert.match(scene.text,/日期：214\/12\/24/);assert.match(scene.text,/时间：23:59/);
  assert.deepEqual(scene.locationTail,{index:2,text:'玩家位置：奥斯顿府邸-客厅壁炉旁'});assert.ok(reads<=3);
  const result=deriveTimeline(chat,null,'manual',null,false,scene);assert.equal(result.storyDate,'0214-12-25');assert.equal(result.storyTime,'00:20');
  for(const text of ['阿澄离开了府邸，前往街上。','小舟在另一个房间。','他们分头出发。']) {
   const changed=[chat[0],chat[1],{mes:text,is_user:false}];assert.equal(readMemoryScene(ctx(changed)).locationTail,undefined,text);
  }
  const hidden=[chat[0],chat[1],{...chat[2],extra:{bbs_omit:true}}];assert.equal(readMemoryScene(ctx(hidden)).locationTail,undefined);
 } finally {if(old===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=old;}
});

test('有摘要时短年、时段与 delta.time 只读可信楼，重抽不误绑',()=>{
 const old=globalThis.STBaiBaiBook;
 try {
  const message={mes:'帝国历214年 00:20',is_user:false};
  globalThis.STBaiBaiBook={apiVersion:1,getFloor:index=>({apiVersion:1,chat:{id:'case-a',length:1},floor:index,role:'assistant',memory:{valid:true,delta:{time:'２１４／１２／２５　００：２０',location:'奥斯顿府邸-客厅壁炉旁'}}})};
  const scene=readMemoryScene(ctx([message]));assert.match(scene.text,/日期：214\/12\/25/);assert.match(scene.text,/时间：00:20/);
  assert.equal(deriveTimeline([message],null,'manual',null,false,scene).storyDate,'0214-12-25');
  const swiped={...message,swipes:['a','b'],swipe_id:1};assert.equal(readMemoryScene(ctx([swiped])),null);
  const omitted={...message,extra:{bbs_omit:true}};assert.equal(readMemoryScene(ctx([omitted])),null);
 } finally {if(old===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=old;}
});

test('明确时间区间跨夜按结束时间换日，明确结束日期优先且普通时刻不推日',()=>{
 const old=globalThis.STBaiBaiBook;
 try {
  const message={mes:'普通正文',is_user:false};
  const read=value=>{globalThis.STBaiBaiBook={apiVersion:1,getFloor:index=>({apiVersion:1,chat:{id:'case-a',length:1},floor:index,role:'assistant',memory:{valid:true,timeEnd:value}})};return readMemoryScene(ctx([message])).text;};
  assert.match(read('214/12/24 23:47～23:59'),/日期：214\/12\/24/);
  assert.match(read('214/12/24 23:47～00:20'),/日期：0214-12-25/);
  assert.match(read('214/12/31 23:47～00:20'),/日期：0215-01-01/);
  const ranged=readMemoryScene(ctx([{mes:'帝国历214年'}]));
  const nextYear=deriveTimeline([{mes:'帝国历214年'}],null,'manual',null,false,ranged);
  assert.equal(nextYear.storyDate,'0215-01-01');assert.match(nextYear.storyDateLabel,/帝国历215年1月1日/);
  assert.match(read('214/12/24 23:47～214/12/26 00:20'),/日期：214\/12\/26/);
  for(const [text,expected] of [
   ['<bbs_end>214/12/24 23:47～23:59</bbs_end>','0214-12-24'],
   ['<bbs_end>214/12/24 23:47～00:20</bbs_end>','0214-12-25'],
   ['<bbs_end>帝国历214年12月31日 23:47～00:20</bbs_end>','0215-01-01'],
   ['<bbs_end>214/12/24 23:47～214/12/26 00:20</bbs_end>','0214-12-26'],
   ['<bbs_end>214/12/24 23:47 后来 00:20</bbs_end>','0214-12-24'],
  ]) {assert.equal(parseDate(text),expected,text);assert.equal(deriveTimeline([{mes:text}]).storyDate,expected,text);}
 } finally {if(old===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=old;}
});

test('仅同聊天完整覆盖的柏宝书快照可补位置，不带旧日期',()=>{
 const old=globalThis.STBaiBaiBook;
 try {
  const message={mes:'<bbs_end>214/12/25 00:20</bbs_end>',is_user:false};
  const snapshot={apiVersion:1,chat:{id:'case-a',length:1},point:{upToExclusive:1},coverage:{complete:true,missingAiFloors:[]},state:{time:'214/12/24 23:59',location:'奥斯顿府邸-客厅壁炉旁'}};
  globalThis.STBaiBaiBook={apiVersion:1,getFloor:()=>null,getSnapshot:()=>snapshot};
  const scene=readMemoryScene(ctx([message]));assert.deepEqual(scene.locationTail,{index:0,text:'玩家位置：奥斯顿府邸-客厅壁炉旁'});assert.doesNotMatch(scene.locationTail.text,/日期|时间/);
  assert.equal(deriveTimeline([message],null,'manual',null,false,scene).storyDate,'0214-12-25');
  for(const change of [{coverage:{complete:false,missingAiFloors:[0]}},{chat:{id:'other',length:1}},{point:{upToExclusive:0}}]) {
   globalThis.STBaiBaiBook.getSnapshot=()=>({...snapshot,...change});assert.equal(readMemoryScene(ctx([message])),null);
  }
 } finally {if(old===undefined)delete globalThis.STBaiBaiBook;else globalThis.STBaiBaiBook=old;}
});
