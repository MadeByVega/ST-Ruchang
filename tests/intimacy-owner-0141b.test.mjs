import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {intimacyEvent,intimacyBelongs} from '../cycle.js';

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
