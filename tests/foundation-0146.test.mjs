import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,cleanForSmart} from '../smart.js';
import {deriveTimeline} from '../timeline.js';
import {openingLocationOf,fixedSceneFields} from '../weather-context.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const prep='<FOUNDATION mode="prep"><thinking>内嵌思考：初遇准备</thinking>准备段：初遇、第一次约会、第一次见面。2099-01-01，地点：香港·图书馆。NOW｜香港｜暴雨。</FOUNDATION>';
const content='<content>他只是笑了笑。</content>';
const messagesOf=mes=>[{mes,is_user:false}];
const local=mes=>deriveTimeline(messagesOf(mes),null,'manual',null,false,null,{user:'小满',character:'林乔'});

test('成对完整 foundation（大小写/属性/内嵌标签/多块）不进入日期、事件、天气与识别正文',async()=>{
 const real='2031年2月17日。今天他们第一次见面，他只是笑了笑。';
 const text=`${prep}\n${prep.replace('2099-01-01','2098-02-02')}\n<content>${real}</content>`;
 const timeline=local(text);
 assert.equal(timeline.storyDate,'2031-02-17','日期只来自正文');
 assert.equal(timeline.storyDate,'2031-02-17');
 assert.deepEqual(timeline.events.map(event=>[event.type,event.date]),[['first_meet','2031-02-17']],'只保留正文中的一次初见');
 const cleaned=cleanForSmart(text);
 for(const hidden of ['FOUNDATION','初遇准备','准备段','第一次约会','2099-01-01','2098-02-02','香港','图书馆','暴雨'])assert.equal(cleaned.includes(hidden),false,hidden);
 assert.ok(cleaned.includes(real));
 assert.equal(cleanForSmart(`<foundation><thinking>私稿</thinking>准备段初遇第一次约会</foundation><content>正文</content>`),'<content>正文</content>','内嵌 thinking 的结束不会截断 foundation');
 assert.equal(cleanForSmart('<foundation>左段</foundation><foundation x="1">右段</foundation><content>正文</content>'),'<content>正文</content>','多块均隔离');
 assert.equal(openingLocationOf({mes:`${prep}\n${content}`,is_user:false}),null,'天气开场地点不从 foundation 取');
 assert.equal(fixedSceneFields(`${prep}\n${content}`),null,'状态栏天气不从 foundation 取');

 const prompts=[];
 await recognize(withDirectMock({generateRaw:async request=>{prompts.push(request.prompt);return JSON.stringify({storyDate:null,events:[]});}}),{enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,weatherEnabled:false,intimacyRecord:false},messagesOf(`${prep}\n<content>2031年2月17日。今天他们第一次见面。</content>`));
 assert.equal(prompts.length,1);
 assert.match(prompts[0],/2031年2月17日。今天他们第一次见面。/);
 for(const hidden of ['准备段','初遇准备','第一次约会','2099-01-01','香港','图书馆','暴雨'])assert.equal(prompts[0].includes(hidden),false,hidden);
});

test('未闭合 foundation 在正式 content 边界停止，保留正文/日期/事件且不泄漏准备段',async()=>{
 const unclosed='<foundation data-x="1"><thinking>草稿</thinking>准备段初遇第一次约会2099-01-01\n<content>2031年2月17日。今天他们第一次见面，他只是笑了笑。</content>';
 const timeline=local(unclosed);
 assert.equal(timeline.storyDate,'2031-02-17');
 assert.deepEqual(timeline.events.map(event=>event.type),['first_meet']);
 const cleaned=cleanForSmart(unclosed);
 assert.ok(cleaned.includes('2031年2月17日。今天他们第一次见面，他只是笑了笑。'));
 for(const hidden of ['准备段','草稿','第一次约会','2099-01-01'])assert.equal(cleaned.includes(hidden),false,hidden);
 const prompts=[];
 await recognize(withDirectMock({generateRaw:async request=>{prompts.push(request.prompt);return JSON.stringify({storyDate:null,events:[]});}}),{enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,weatherEnabled:false,intimacyRecord:false},messagesOf(unclosed));
 assert.ok(prompts[0].includes('2031年2月17日。今天他们第一次见面'));
 assert.equal(prompts[0].includes('准备段'),false);
 assert.equal(prompts[0].includes('草稿'),false);
});

test('既有私有块仍被隔离，foundation 外的真实内容不被整段吞掉',()=>{
 for(const privateText of [
  '<think>初遇第一次约会</think><content>正文第一天</content>',
  `<thinking>未闭合草稿初遇第一次约会\n<content>正文第二天</content>`,
  '<GM笔记>初遇第一次约会</GM笔记><content>正文第三天</content>',
 ]){
  const cleaned=cleanForSmart(privateText);
  assert.match(cleaned,/正文第[一二三]天/);
  assert.doesNotMatch(cleaned,/初遇|第一次约会/);
 }
});
