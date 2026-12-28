import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {intimacyEvent,intimacyBelongs,smartIntimacyBelongs} from '../cycle.js';

const names={user:'小甲',character:'乙蓝'};
test('0.1.41-beta.2 intimacyBelongs：第一人称和补充识别词算；写名字的两人都得是玩家和这张卡的角色；纯代词、两个配角不算',()=>{
 const ok=(t,w=[])=>assert.equal(intimacyBelongs(intimacyEvent(t,w),names),true,t);
 const no=(t,w=[])=>assert.equal(intimacyBelongs(intimacyEvent(t,w),names),false,t);
 ok('我们做了爱。');ok('乙蓝与小甲发生了关系。');ok('小甲和乙蓝圆了房。');ok('乙蓝和我发生了关系。');ok('他们一夜缠绵。',['一夜缠绵']);
 no('他们发生了关系。');no('两人终于做了爱。');no('他和她发生了关系。');
 no('丙青与丁紫棠发生了关系。');
 no('小甲看着窗外。丙青与丁紫棠发生了关系。','the player named elsewhere does not count');
 no('乙蓝与丁紫棠发生了关系。','a pair needs the player');
 assert.equal(intimacyBelongs(intimacyEvent('乙蓝与小甲发生了关系。'),{user:'小甲',character:''}),false,'group chat: no single character');
});

test('本地新语境：按参与动作的人核对归属，不借附近的玩家名或代词',()=>{
 for(const t of ['我和他自愿发生了性关系。','你与她交合了。','她在我体内抽插了。','乙蓝在小甲体内反复抽送。',
  '窗外下着雨，你们的交合处还连在一起，随后她缓缓抽插。']){
  assert.equal(intimacyBelongs(intimacyEvent(t),names),true,t);
 }
 for(const t of ['你和他的朋友交合了。','他们的交合处贴合，接着又抽送了几下。','乙蓝在丁紫棠体内抽送了。',
  '我和你并肩看雨，丙青与丁紫棠交合了。','小甲等在门口。丙青把精液射进了丁紫棠的体内。',
  '配角乙蓝在小甲体内抽送了。']){
  assert.equal(intimacyBelongs(intimacyEvent(t),names),false,t);
 }
 assert.equal(intimacyBelongs(intimacyEvent('乙蓝在小甲体内抽送了。'),{user:'小甲',character:''}),false);
 assert.equal(intimacyBelongs(intimacyEvent('乙蓝在丁紫棠体内射了。',['射'],false),names),false);
});

test('同一楼只用当前两人的措施，别把配角的套、破损或体内动作合并进来',()=>{
 for(const [text,protection] of [
  ['我们发生了关系。丙青给丁紫棠戴了套。',null],
  ['我们发生了关系。丙青向丁紫棠没内射。',null],
  ['我们发生了关系。丙青戴了套，后来又内射了。',null],
  ['我们发生了关系。后来丙青与丁紫棠也发生了关系，他戴了套。',null],
  ['我们发生了关系。丙青与丁紫棠则在隔壁亲热，戴了套。',null],
  ['套破了。丙青与丁紫棠发生了关系。我们发生了关系。',null],
  ['我们发生了关系，他们戴了套。',null],
  ['我们发生了关系。全程戴套，内射在套里。丙青与丁紫棠发生了关系，安全套滑脱了。',true],
  ['我们发生了关系。全程戴套，内射在套里。丙青把精液射进了丁紫棠的体内。',true],
  ['我们发生了关系。乙蓝戴了套。',true],
  ['丙青与丁紫棠发生了关系，他没戴套。小甲跟乙蓝发生了关系，他戴了套。',true],
  ['小甲跟乙蓝发生了关系，他没戴套。丙青与丁紫棠发生了关系，他戴了套。',false],
  ['丙青与丁紫棠发生了关系，他戴了套。小甲跟乙蓝发生了关系。',null],
 ]) {
  const result=intimacyEvent(text);
  assert.equal(intimacyBelongs(result,names),true,text);
  assert.equal(result.protection,protection,text);
 }
 assert.deepEqual(intimacyEvent('我们发生了关系。丙青与丁紫棠发生了关系，他戴了套。'),{protection:null});
 assert.deepEqual(intimacyEvent('我们发生了关系。丙青把精液射进了丁紫棠的体内。'),{protection:null});
});

test('智能归属只看干净叙事：草稿和状态栏里的配角不挡，正文里的明确配角仍拦',()=>{
 const neutral='两人一夜缠绵。';
 for(const pair of ['小甲与乙蓝','乙蓝和小甲','我和他','他和你','他和她','两人']){
  assert.equal(smartIntimacyBelongs(`夜色渐深之后${pair}一夜缠绵。`,names),true,pair);
 }
 assert.equal(smartIntimacyBelongs('夜色渐深之后丙青与丁紫棠一夜缠绵。',names),false);
 for(const text of [
  `房间里有灯和书。你和他都没有说话。${neutral}`,
  `窗帘跟着风晃动，茶与咖啡都凉了。${neutral}`,
  `【清晨与傍晚之外的长标题】你们之间的事只有彼此知道。`,
  `<draft>丙青与丁紫棠共度春宵。</draft>${neutral}`,
  `<thinking><content>丙青与丁紫棠共度春宵。</content></thinking><content>${neutral}</content>`,
  `<状态栏>丙青与丁紫棠在客房。</状态栏>\n${neutral}`,
  `状态栏｜丙青与丁紫棠在客房。\n${neutral}`,
  `【草稿】丙青与丁紫棠在客房。\n\n${neutral}`,
  '<status>丙青与丁紫棠在客房。</status><content>小甲与乙蓝共赴云雨。</content>',
 ]) assert.equal(smartIntimacyBelongs(text,names),true,text);
 for(const text of [
  '我们坐在窗前读书。丙青与丁紫棠发生了关系。',
  '<draft>我们共度春宵。</draft>丙青与丁紫棠共赴云雨。',
  '<status>小甲与乙蓝在客房。</status><content>丙青与丁紫棠共赴云雨。</content>',
  '<content>【丙青与丁紫棠】两人一夜缠绵。</content>',
  '<draft>我们共度春宵。</draft>',
 ]) assert.equal(smartIntimacyBelongs(text,names),false,text);
});

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22";
async function host() {
 const handlers={},shared={};
 const mk=(id,date)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙蓝',avatar:`${id}.png`}],name1:'小甲',name2:'乙蓝',chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
 const ctx={active:mk('none','2026-01-01')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__ownApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__ownApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 const say=(c,mes,user=false)=>{c.chat.push({mes,is_user:user,send_date:`${c.chatId}-${c.chat.length}`});if(user)handlers.sent(c.chat.length-1);else handlers.received(c.chat.length-1,'normal');return api.getState();};
 return {api,mk,go,say};
}
const meta=c=>c.chatMetadata.ruchang;
const sure={enabled:true,seed:'s',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}};

test('0.1.41-beta.2 真实宿主：两个配角、纯代词的第三人称不记亲密、不判怀孕；玩家与角色写名字的、第一人称的照常记和判',async()=>{
 const {api,mk,go,say}=await host();
 for(const [id,t] of [['a','丙青与丁紫棠发生了关系。'],['b','小甲在楼下等着。丙青与丁紫棠发生了关系。'],['c','他们发生了关系。'],['d','两人终于做了爱。']]) {
  const c=mk(id,'2026-03-10');go(c);api.updateCycle(sure);
  const s=say(c,t);
  assert.deepEqual(s.intimacy.days,{},t+' not recorded');
  assert.equal(meta(c).pregnancyAttempts,undefined,t+' not judged');
  assert.equal(s.cycle.pregnancy.conceivedDate,null);
 }
 for(const [id,t,user] of [['e','乙蓝与小甲发生了关系。',false],['f','我们做了爱。',true]]) {
  const c=mk(id,'2026-03-10');go(c);api.updateCycle(sure);
  const s=say(c,t,user);
  assert.equal(s.intimacy.days['2026-03-10'].story,1,t);
  assert.equal(s.cycle.pregnancy.conceivedDate,'2026-03-10',t);
 }
 // 补充识别词照旧算
 const g=mk('g','2026-03-10');go(g);api.updateCycle({...sure,pregnancy:{...sure.pregnancy,intimacyWords:['一夜缠绵']}});
 assert.equal(say(g,'他们一夜缠绵。').intimacy.days['2026-03-10'].story,1);
});

test('合成宿主：新说法仍要过归属和措施，才按原规则判怀孕',async()=>{
 const {api,mk,go,say}=await host();
 const date='2026-03-10';
 const opts={...sure,pregnancy:{...sure.pregnancy,protection:false,protectedRate:0,intimacyWords:['射']}};
 for(const [i,t] of ['我和你并肩看雨，丙青在丁紫棠体内抽送。','他把精液射进你的嘴里。',
  '灯光投射进了房间。','梦里，你们交合了。'].entries()){
  const c=mk(`context-no-${i}`,date);go(c);api.updateCycle(opts);
  const s=say(c,t);
  assert.deepEqual(s.intimacy.days,{},t);
  assert.equal(meta(c).pregnancyAttempts,undefined,t);
  assert.equal(s.cycle.pregnancy.conceivedDate,null,t);
 }
 const contact=mk('contact-only',date);go(contact);api.updateCycle(opts);
 const contactState=say(contact,'你们的交合处相贴，仍在反复抽送。他戴了套。');
 assert.equal(contactState.intimacy.days[date].story,1);
 assert.equal(meta(contact).pregnancyAttempts,undefined,'仅外部接触和动作未明确受孕机会');
 for(const [i,t,protection] of [[1,'风吹动窗帘，乙蓝在小甲体内射了。',false],
  [3,'我们发生了关系。全程戴套，内射在套里。丙青与丁紫棠发生了关系，他没戴套。',true],
  [4,'丙青与丁紫棠发生了关系，他戴了套。小甲跟乙蓝发生了关系。',null]]){
  const c=mk(`context-yes-${i}`,date);go(c);api.updateCycle(opts);
  const s=say(c,t);
  assert.equal(s.intimacy.days[date].story,1,t);
  assert.equal(meta(c).intimacyRecords[0].protection,protection??undefined,t);
  assert.equal(meta(c).pregnancyAttempts[0].protection,protection??undefined,t);
  assert.equal(s.cycle.pregnancy.conceivedDate,protection?null:date,t);
 }
});
