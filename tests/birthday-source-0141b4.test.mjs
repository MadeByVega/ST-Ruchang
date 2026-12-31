import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 标准酒馆：getContext() 给 powerUserSettings（即 power_user），当前人设描述在 persona_description；没有 personaDescription
const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
async function host() {
 const handlers={},shared={},power={persona_description:''};
 const mk=(id,date,card={})=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙',avatar:`${id}.png`,...card}],name1:'甲',name2:'乙',chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,powerUserSettings:power,
  mainApi:'openai',generateRaw:async()=>{throw new Error('no model call expected');},
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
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
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bdaySrcApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__bdaySrcApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,power,handlers};
}
const pevents=s=>s.events.filter(e=>e.source==='persona');
const cevents=s=>s.events.filter(e=>e.source==='card');

test('标准宿主字段：当前人设描述从 powerUserSettings.persona_description 读；空串不退回旧字段；换人设跟着换；不发模型请求',async()=>{
 const {api,mk,go,power,handlers}=await host();
 power.persona_description='我的生日：8月8日';
 const a=mk('a','2026-03-10',{description:'生日：3月14日'});
 let s=go(a);
 assert.deepEqual(pevents(s).map(e=>[e.title,e.date]),[['甲生日','2026-08-08']],'standard field is read');
 assert.deepEqual(s.birthdayReads,{card:'found',persona:'found',cardManual:null,personaManual:null,cardAutoMonthDay:{month:3,day:14},personaAutoMonthDay:{month:8,day:8}});
 // 标准字段是空串：就是没写，不拿旧的 personaDescription 顶上
 power.persona_description='';a.personaDescription='我的生日：1月1日';
 handlers.persona?.();s=go(a);
 assert.deepEqual(pevents(s),[],'empty standard description does not fall back to the old field');
 assert.equal(s.birthdayReads.persona,'none');
 // 换人设：新描述
 power.persona_description='我的生日：2月3日';handlers.persona?.();s=go(a);
 assert.deepEqual(pevents(s).map(e=>e.date),['2026-02-03']);
 // 旧宿主只有 personaDescription：照旧兼容
 delete a.powerUserSettings;a.personaDescription='我的生日：4月5日';s=go(a);
 assert.deepEqual(pevents(s).map(e=>e.date),['2026-04-05'],'legacy field still works');
 a.powerUserSettings=power;
 // 不额外请求模型、不外发：generateRaw 一调就抛错，这里整段都没有抛
 api.updateSettings({injectEnabled:true});s=api.getState();
 assert.doesNotMatch(s.preview,/甲生日|乙生日/,'neither birthday is sent');
});

test('开关状态分得清：关闭、未读到、已读到、已有同一人的记录（手动优先）、已删除；同一天两个人各自保留',async()=>{
 const {api,mk,go,power}=await host();
 power.persona_description='我的生日：3月14日';
 const a=mk('a','2026-03-10',{description:'生日：3月14日'});
 let s=go(a);
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>[e.title,e.source]).sort(),[['乙生日','card'],['甲生日','persona']],'same day, two people');
 api.updateSettings({cardBirthday:false});s=api.getState();
 assert.equal(s.birthdayReads.card,'off');assert.deepEqual(cevents(s),[]);
 api.updateSettings({cardBirthday:true});
 api.saveEvent({title:'甲生日',date:'2026-05-01',type:'birthday'});s=api.getState();
 assert.equal(s.birthdayReads.persona,'kept','a manual one for the same person wins');
 assert.deepEqual(pevents(s),[]);assert.equal(s.events.filter(e=>e.title==='甲生日').length,1,'no duplicate');
 api.deleteEvent(cevents(s)[0].id);s=api.getState();
 assert.equal(s.birthdayReads.card,'deleted');
 const b=mk('b','2026-03-10',{description:'没写生日。'});power.persona_description='没写生日。';s=go(b);
 assert.deepEqual(s.birthdayReads,{card:'none',persona:'none',cardManual:null,personaManual:null,cardAutoMonthDay:null,personaAutoMonthDay:null});
});
