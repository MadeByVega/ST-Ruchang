import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize} from '../smart.js';
import {deriveTimeline} from '../timeline.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const date='2031-02-17',dateText='2031年2月17日';
const local=mes=>deriveTimeline([{mes}],null,'manual',null,false,null,{user:'小满',character:'林乔'});
const smartSettings={enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,weatherEnabled:false,intimacyRecord:false};
async function smart(mes,events){
 let calls=0;
 const result=await recognize(withDirectMock({generateRaw:async()=>{calls++;return JSON.stringify({storyDate:date,dateEvidence:{kind:'exact',value:dateText},storyTime:null,weatherRegions:[],events});}}),smartSettings,[{mes:'继续。',is_user:true,send_date:'u'},{mes,is_user:false,send_date:'r'}]);
 assert.equal(calls,1);
 return result;
}

test('多年以前已发生的初见/初次约会/情侣关系不能拿当前剧情日新建（本地与智能）',async()=>{
 const cases=[
  ['我们第一次见面已经是七年前的事了。','first_meet','第一次见面'],
  ['那是我们三年前的第一次约会。','first_date','第一次约会'],
  ['七年前的今天，我们第一次见面。','first_meet','我们第一次见面'],
  ['我们已经在一起七年了。','relationship','我们已经在一起七年了'],
  ['我们已经是情侣很多年了。','relationship','我们已经是情侣很多年了'],
  ['回忆起三年前的初次见面。','first_meet','初次见面'],
 ];
 for(const [line,type,evidence] of cases){
  const mes=`${dateText}。${line}`;
  const found=local(mes).events;
  assert.equal(found.some(e=>e.type===type),false,'本地不应新建：'+line);
  const result=await smart(mes,[{title:'合成旧事',date,type,evidence}]);
  assert.equal(result.events.some(e=>e.type===type),false,'智能不应回填今天：'+line);
 }
});

test('历史时间只约束所属分句/背景，不因前一分句多年前否掉今天的新事件；回顾、昨晚、上月、未来计划与命名来源不成事件',async()=>{
 for(const [line,type,evidence] of [
  ['我先生第一次见面时，还穿着校服。','first_meet','第一次见面'],
  ['昨晚他给初次见面的客人指路。','first_meet','初次见面'],
  ['上个月的第一次约会，我还记得。','first_date','第一次约会'],
  ['七年前的今天，我们第一次见面。','first_meet','第一次见面'],
  ['我们上周刚过了结婚纪念日。','anniversary','结婚纪念日'],
  ['我们已经很期待明年的结婚纪念日了。','anniversary','结婚纪念日'],
  ['门牌号取自我们的结婚纪念日。','anniversary','结婚纪念日'],
  ['我们约好周末第一次约会。','first_date','第一次约会'],
  ['他邀请我说明天第一次约会。','first_date','第一次约会'],
  ['我们早就是情侣了，已经像老夫老妻。','relationship','情侣'],
 ]){
  const mes=`${dateText}。${line}`;
  const localEvents=local(mes).events;
  assert.equal(localEvents.some(event=>event.type===type),false,'本地不新建：'+line);
  const result=await smart(mes,[{title:'合成旧事',date,type,evidence}]);
  assert.equal(result.events.some(event=>event.type===type),false,'智能不新建：'+line);
 }
 const firstDate='我们三年前认识，今天是我们的第一次约会。';
 assert.equal(local(`${dateText}。${firstDate}`).events.some(event=>event.type==='first_date'&&event.date===date),true,'本地保留前一历史分句后的今天首次约会');
 let result=await smart(`${dateText}。${firstDate}`,[{title:'第一次约会',date,type:'first_date',evidence:'第一次约会'}]);
 assert.equal(result.events.some(event=>event.type==='first_date'&&event.date===date),true,'智能保留前一历史分句后的今天首次约会');
 const anniversary='七年前我们结婚，今天是我们的结婚七周年。';
 result=await smart(`${dateText}。${anniversary}`,[{title:'结婚纪念日',date,type:'anniversary',evidence:'结婚七周年'}]);
 assert.equal(result.events.some(event=>event.type==='anniversary'&&event.date===date),true,'周年纪念从 anniversary 放行，不被前句七年前挡掉');
 result=await smart(`${dateText}。${anniversary}`,[{title:'结婚纪念日',date,type:'anniversary',evidence:'七年前我们结婚，今天是我们的结婚七周年'}]);
 assert.equal(result.events.some(event=>event.type==='anniversary'&&event.date===date),true,'即使证据摘录包含前句历史时间，明确周年仍放行');
 assert.equal(local(`${dateText}。${anniversary}`).events.some(event=>['first_meet','first_date','relationship'].includes(event.type)),false,'周年句本地不误生其他事件');
 const todayMeet='今天是我们第一次见面。';
 assert.equal(local(`${dateText}。${todayMeet}`).events.some(event=>event.type==='first_meet'&&event.date===date),true,'本地保留今天的真实初见');
 result=await smart(`${dateText}。${todayMeet}`,[{title:'初次见面',date,type:'first_meet',evidence:'第一次见面'}]);
 assert.equal(result.events.some(event=>event.type==='first_meet'&&event.date===date),true,'智能保留今天的真实初见');
});

test('前置时间状语继承到事件分句，昨天/明天无当前锚点拒绝；期待已久的今天真事件放行；同句多次命中不遮蔽后一个有效事件',async()=>{
 for(const [line,type,evidence] of [
  ['昨天，我们第一次见面。','first_meet','第一次见面'],
  ['明天，我们第一次约会。','first_date','第一次约会'],
  ['回忆中，我们第一次见面。','first_meet','第一次见面'],
  ['如果，我们第一次约会。','first_date','第一次约会'],
 ]){
  const mes=`${dateText}。${line}`;
  assert.equal(local(mes).events.some(event=>event.type===type),false,'本地拒绝：'+line);
  const result=await smart(mes,[{title:'合成事件',date,type,evidence}]);
  assert.equal(result.events.some(event=>event.type===type),false,'智能拒绝：'+line);
 }
 const eager=`${dateText}。今天终于迎来了期待已久的第一次约会。`;
 assert.equal(local(eager).events.some(event=>event.type==='first_date'&&event.date===date),true,'本地放行期待已久的今天首次约会');
 let result=await smart(eager,[{title:'第一次约会',date,type:'first_date',evidence:'第一次约会'}]);
 assert.equal(result.events.some(event=>event.type==='first_date'&&event.date===date),true,'智能放行期待已久的今天首次约会');

 const repeated=`${dateText}。昨天我们第一次见面，今天终于迎来了我们的第一次见面。`;
 assert.equal(local(repeated).events.some(event=>event.type==='first_meet'&&event.date===date),true,'本地同句旧事后仍有今天有效初见');
 result=await smart(repeated,[{title:'初次见面',date,type:'first_meet',evidence:'第一次见面'}]);
 assert.equal(result.events.some(event=>event.type==='first_meet'&&event.date===date),true,'智能证据第二次命中今天有效初见');
});

test('当前明确发生的初次约会、开始交往、周年纪念与标题月份不被历史语义误杀',async()=>{
 const firstDate='认识七年后，今天是我们的第一次约会。';
 assert.equal(local(`${dateText}。${firstDate}`).events.some(e=>e.type==='first_date'&&e.date===date),true,'本地保留今天的第一次约会');
 let result=await smart(`${dateText}。${firstDate}`,[{title:'第一次约会',date,type:'first_date',evidence:'第一次约会'}]);
 assert.equal(result.events.some(e=>e.type==='first_date'&&e.date===date),true,'智能保留今天的第一次约会');

 const together='今天我们正式开始交往。';
 assert.equal(local(`${dateText}。${together}`).events.some(e=>e.type==='relationship'&&e.date===date),true,'本地保留今天的正式开始交往');
 result=await smart(`${dateText}。${together}`,[{title:'正式交往',date,type:'relationship',evidence:'今天我们正式开始交往'}]);
 assert.equal(result.events.some(e=>e.type==='relationship'&&e.date===date),true,'智能保留今天的正式开始交往');

 const anniversary='今天是我们的结婚七周年纪念日。';
 const localAnn=local(`${dateText}。${anniversary}`).events;
 assert.equal(localAnn.some(e=>e.type==='first_meet'||e.type==='first_date'||e.type==='relationship'),false,'周年句不会误生其他事件');
 result=await smart(`${dateText}。${anniversary}`,[{title:'结婚纪念日',date,type:'anniversary',evidence:'结婚七周年纪念日'}]);
 assert.equal(result.events.some(e=>e.type==='anniversary'&&e.date===date),true,'智能保留今天的周年纪念日');
});
