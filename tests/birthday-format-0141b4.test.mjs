import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cardBirthday} from '../card-birthday.js';

// 全部是合成写法；人名一律用“甲”“乙”占位
const md=(m,d)=>({month:m,day:d});

test('人设生日：粗体字段、方括号字段、带空格的分隔符、“出生于”都能读',()=>{
 for(const [text,want] of [
  ['**生日**：5月8日',md(5,8)],['**生日：** 5月8日',md(5,8)],['- **生日**: 05-08',md(5,8)],['__生日__：五月八日',md(5,8)],
  ['【生日】5月8日',md(5,8)],['【生日】：5月8日',md(5,8)],['[生日] 5月8日',md(5,8)],
  ['生日：5 月 8 日',md(5,8)],['生日：05 - 08',md(5,8)],['生日：1998 / 5 / 8',md(5,8)],['生日：1998 . 05 . 08',md(5,8)],
  ['我出生于1998年5月8日。',md(5,8)],['甲出生于5月8日',md(5,8)],['出生于：5月8日',md(5,8)],
  ['姓名：甲\n**生日**：5月8日\n身高：165',md(5,8)],
 ])assert.deepEqual(cardBirthday([text],'甲','user'),want,text);
});

test('人设生日：新写法照样不认旁人、示例、只写到月或年、冲突和角色的',()=>{
 for(const text of [
  '**妹妹生日**：5月1日','【示例】\n**生日**：5月8日','**生日**：5月','生日：1998 年','我出生于1998年。','我出生于一个小镇。',
  '奶奶出生于5月1日。','她的哥哥出生于5月1日','**{{char}}的生日**：5月8日','【角色】乙\n【生日】5月8日',
  '**生日**：5月8日\n我出生于6月1日。','生日：05 - 08 - 09','生日：5 月 32 日','【生日】农历五月初八',
 ])assert.equal(cardBirthday([text],'甲','user'),null,text);
 // 读角色卡时，玩家那行照样不算
 assert.equal(cardBirthday(['**{{user}}的生日**：5月8日'],'乙','char'),null);
 assert.deepEqual(cardBirthday(['【生日】5月8日'],'乙','char'),md(5,8),'the same written forms work for the card');
});

// 真实宿主：标准字段里的新写法也读到；不请求模型、不发给角色
const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22";
test('真实宿主：标准人设描述里写成粗体或方括号的生日也能读到，不发送',async()=>{
 const handlers={},shared={},power={persona_description:'**生日**：5 月 8 日'};
 const mk=(id,date)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙',avatar:`${id}.png`,description:'【生日】：3月14日'}],name1:'甲',name2:'乙',chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,powerUserSettings:power,
  mainApi:'openai',generateRaw:async()=>{throw new Error('no model call expected');},
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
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
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bdayFmtApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__bdayFmtApi;
 ctx.active=mk('a','2026-03-10');handlers.chat?.();
 api.updateSettings({injectEnabled:true});const s=api.getState();
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>[e.title,e.date,e.source]).sort(),[['乙生日','2026-03-14','card'],['甲生日','2026-05-08','persona']]);
 assert.deepEqual(s.birthdayReads,{card:'found',persona:'found',cardManual:null,personaManual:null,cardAutoMonthDay:{month:3,day:14},personaAutoMonthDay:{month:5,day:8}});
 assert.doesNotMatch(s.preview,/甲生日|乙生日/);
 // 共同叙事提示：新设置缺省即开启，有内容发送时附在末尾
 assert.equal(Object.hasOwn(s.settings,'backgroundGuidance'),false);
 assert.ok(s.backgroundGuidance && s.backgroundGuidance===s.defaultBackgroundGuidance,'default guidance is attached');
 assert.ok(s.preview.endsWith(s.backgroundGuidance));
});
