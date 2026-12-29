import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

async function host(tag) {
 const personaUrl=`data:text/javascript,${encodeURIComponent(`export let user_avatar="persona-a.png";export function setAvatar(value){user_avatar=value;} // ${tag}`)}`;
 const persona=await import(personaUrl),handlers={},shared={},power={persona_description:''},prompts=new Map();let modelCalls=0;
 const mk=(id,{date='2031-03-10',player='玩家甲',character='角色甲',card={}}={})=>({chatId:id,characterId:0,groupId:null,characters:[{name:character,avatar:`${id}.png`,...card}],name1:player,name2:character,
  chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,powerUserSettings:power,mainApi:'openai',generateRaw:async()=>{modelCalls++;throw new Error('unexpected model call');},
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(key,fn)=>handlers[key]=fn},
  saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt:(key,value)=>prompts.set(key,value),extensionPrompts:{}});
 const ctx={active:mk('none')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${personaUrl}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__personaBirthdayOverrideApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// ${tag}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__personaBirthdayOverrideApi;
 const go=chat=>{ctx.active=chat;handlers.chat?.();return api.getState();};
 const switchPersona=value=>{persona.setAvatar(value);handlers.persona?.();return api.getState();};
 return {api,mk,go,switchPersona,persona,handlers,shared,power,prompts,get modelCalls(){return modelCalls;}};
}

const personaEvents=state=>state.events.filter(event=>event.source==='persona');
const meta=chat=>chat.chatMetadata.ruchang;

test('手填月日按稳定人设跨聊天覆盖，关闭隐藏，清除恢复自动且不进入聊天或提示词',async()=>{
 const h=await host('override-storage');h.power.persona_description='我的生日：4月5日';
 const first=h.mk('chat-a');let state=h.go(first),scope=state.personaBirthdayOverride.scope;
 assert.deepEqual(state.personaBirthdayOverride,{scope,month:null,day:null});
 assert.match(scope,/^persona-[a-z0-9]+-[a-z0-9]+$/);assert.doesNotMatch(scope,/persona-a|玩家甲/);
 assert.deepEqual(personaEvents(state).map(event=>event.date),['2031-04-05'],'未手填时读取人设文本');
 const originalText=h.power.persona_description;
 h.api.setPersonaBirthdayOverride({month:2,day:29},scope);state=h.api.getState();
 assert.deepEqual(state.personaBirthdayOverride,{scope,month:2,day:29});
 assert.deepEqual(personaEvents(state).map(event=>event.date),['2028-02-29'],'平年显示最近一个有效闰年日期');
 assert.equal(h.power.persona_description,originalText);assert.equal(first.chatMetadata.ruchang.personaBirthdayOverrides,undefined);
 assert.deepEqual(h.shared.ruchang.personaBirthdayOverrides[scope],{month:2,day:29});
 assert.doesNotMatch(JSON.stringify(h.shared.ruchang.personaBirthdayOverrides),/persona-a|玩家甲|4月5日/);
 assert.doesNotMatch(state.preview,/生日|02-29|2月29/);assert.doesNotMatch(h.prompts.get('ruchang')||'',/生日|02-29|2月29/);assert.equal(h.modelCalls,0);
 const second=h.mk('chat-b');state=h.go(second);
 assert.deepEqual(state.personaBirthdayOverride,{scope,month:2,day:29});assert.deepEqual(personaEvents(state).map(event=>event.date),['2028-02-29'],'同一人设跨聊天保留');
 h.api.updateSettings({personaBirthday:false});state=h.api.getState();
 assert.deepEqual(personaEvents(state),[]);assert.equal(state.birthdayReads.persona,'off');assert.deepEqual(state.personaBirthdayOverride,{scope,month:2,day:29});
 h.api.updateSettings({personaBirthday:true});h.api.setPersonaBirthdayOverride(null,scope);state=h.api.getState();
 assert.deepEqual(state.personaBirthdayOverride,{scope,month:null,day:null});assert.deepEqual(personaEvents(state).map(event=>event.date),['2031-04-05'],'清除后恢复自动读取');
 assert.equal(h.shared.ruchang.personaBirthdayOverrides,undefined);
});

test('切换人设隔离月日并拒绝过期提交；无稳定人设不读写任何人的覆盖',async()=>{
 const h=await host('override-scope'),chat=h.mk('scope-chat');h.power.persona_description='没有填写生日。';
 let state=h.go(chat),scopeA=state.personaBirthdayOverride.scope;
 h.api.setPersonaBirthdayOverride({month:1,day:2},scopeA);
 state=h.switchPersona('persona-b.png');const scopeB=state.personaBirthdayOverride.scope;
 assert.notEqual(scopeB,scopeA);assert.deepEqual(state.personaBirthdayOverride,{scope:scopeB,month:null,day:null});
 assert.throws(()=>h.api.setPersonaBirthdayOverride({month:3,day:4},scopeA),/已切换/);
 assert.deepEqual(h.api.getState().personaBirthdayOverride,{scope:scopeB,month:null,day:null},'过期提交没有写到新人设');
 for(const value of [{month:2,day:30},{month:0,day:1},{month:13,day:1},{month:3,day:1.5},{month:'3',day:1}])
  assert.throws(()=>h.api.setPersonaBirthdayOverride(value,scopeB),/无效/);
 h.api.setPersonaBirthdayOverride({month:5,day:6},scopeB);
 assert.deepEqual(h.switchPersona('persona-a.png').personaBirthdayOverride,{scope:scopeA,month:1,day:2});
 assert.deepEqual(h.switchPersona('persona-b.png').personaBirthdayOverride,{scope:scopeB,month:5,day:6});
 const stored=structuredClone(h.shared.ruchang.personaBirthdayOverrides);
 state=h.switchPersona(null);assert.deepEqual(state.personaBirthdayOverride,{scope:null,month:null,day:null});
 assert.throws(()=>h.api.setPersonaBirthdayOverride({month:7,day:8},null),/没有稳定/);
 assert.throws(()=>h.api.setPersonaBirthdayOverride(null,null),/没有稳定/);
 assert.deepEqual(h.shared.ruchang.personaBirthdayOverrides,stored);assert.equal(Object.hasOwn(stored,'null'),false);
 state=h.switchPersona('persona-a.png');h.api.setPersonaBirthdayOverride(null,scopeA);
 assert.deepEqual(h.api.getState().personaBirthdayOverride,{scope:scopeA,month:null,day:null});
 assert.deepEqual(h.switchPersona('persona-b.png').personaBirthdayOverride,{scope:scopeB,month:5,day:6},'清除一人设不影响另一人设');
});

test('已有手动生日优先；同名同人去重，不同人同日保留且不改手动纪念日',async()=>{
 const h=await host('override-priority');h.power.persona_description='我的生日：1月1日';
 const distinct=h.mk('distinct',{card:{description:'生日：3月14日'}});let state=h.go(distinct),scope=state.personaBirthdayOverride.scope;
 h.api.setPersonaBirthdayOverride({month:3,day:14},scope);state=h.api.getState();
 assert.deepEqual(state.events.filter(event=>event.type==='birthday').map(event=>[event.title,event.source]).sort(),[['玩家甲生日','persona'],['角色甲生日','card']],'不同人同日各自保留');
 const same=h.mk('same-name',{player:'同名甲',character:'同名甲',card:{description:'生日：3月14日'}});state=h.go(same);
 assert.equal(state.events.filter(event=>event.type==='birthday').length,1,'同名同人只留一条');assert.equal(state.birthdayReads.persona,'kept');
 const priority=h.mk('manual-priority',{card:{description:'生日：3月14日'}});state=h.go(priority);scope=state.personaBirthdayOverride.scope;
 h.api.saveEvent({title:'玩家甲的生日',date:'2031-09-09',type:'birthday'});
 h.api.saveEvent({title:'合成纪念',date:'2031-08-08',type:'anniversary'});
 const before=structuredClone(priority.chatMetadata.ruchang.events);
 h.api.setPersonaBirthdayOverride({month:7,day:8},scope);state=h.api.getState();
 assert.deepEqual(priority.chatMetadata.ruchang.events,before,'覆盖只写全局设置，不改手动记录');
 assert.deepEqual(personaEvents(state),[]);assert.equal(state.birthdayReads.persona,'kept','已有同一人的手动生日优先');
 assert.equal(state.events.filter(event=>event.title==='玩家甲的生日').length,1);
 assert.equal(state.events.filter(event=>event.title==='合成纪念').length,1);
 assert.equal(state.events.filter(event=>event.title==='角色甲生日').length,1,'另一人的生日不受影响');
});

test('删除人设生日后再手填同/不同日期，仅解除当前聊天当前人设的删除标记并持久化',async()=>{
 const h=await host('override-revive');h.power.persona_description='我的生日：4月5日';
 const chat=h.mk('revive-a');let state=h.go(chat),scope=state.personaBirthdayOverride.scope;
 const original=personaEvents(state)[0];assert.ok(original);const id=original.id;
 h.api.deleteEvent(id);state=h.api.getState();
 assert.deepEqual(personaEvents(state),[]);assert.ok(meta(chat).tombstones.includes(id));
 assert.equal(meta(chat).tombstones.length,1);
 h.api.setPersonaBirthdayOverride({month:4,day:5},scope);state=h.api.getState();
 assert.ok(personaEvents(state).some(e=>e.id===id&&e.date==='2031-04-05'),'保存与自动读取相同的月日也解除删除');
 assert.equal(meta(chat).tombstones.includes(id),false);
 h.api.deleteEvent(id);state=h.api.getState();assert.deepEqual(personaEvents(state),[]);
 h.api.setPersonaBirthdayOverride({month:12,day:25},scope);state=h.api.getState();
 assert.deepEqual(personaEvents(state).map(e=>e.date),['2031-12-25'],'再次手填不同日期恢复显示新日期');
 assert.equal(meta(chat).tombstones.includes(id),false);
 // 刷新/重开同一聊天仍显示，覆盖与删除状态都已持久化。
 chat.chatMetadata=structuredClone(chat.chatMetadata);chat.extensionSettings=structuredClone(chat.extensionSettings);
 state=h.go(chat);
 assert.deepEqual(personaEvents(state).map(e=>e.date),['2031-12-25']);
 assert.deepEqual(structuredClone(h.shared.ruchang.personaBirthdayOverrides[scope]),{month:12,day:25});
 assert.equal(h.power.persona_description,'我的生日：4月5日','不改卡或人设文本');
});

test('解除删除只限当前聊天；跨聊天保留各自删除，清除恢复自动仍不复活，其他删除与同日他人不受影响',async()=>{
 const h=await host('override-scope-delete');h.power.persona_description='我的生日：4月5日';
 const a=h.mk('scope-del-a',{card:{description:'生日：3月14日'}});
 let state=h.go(a),scope=state.personaBirthdayOverride.scope;
 const personaId=personaEvents(state)[0].id;
 const cardId=state.events.find(e=>e.source==='card').id;
 const other='manual-keep-deleted';
 h.api.saveEvent({title:'朋友生日',date:'2031-03-14',type:'birthday'});
 const friendId=h.api.getState().events.find(e=>e.title==='朋友生日').id;
 h.api.deleteEvent(personaId);h.api.deleteEvent(cardId);h.api.deleteEvent(friendId);
 h.api.saveEvent({title:'已删记录',date:'2031-07-07',type:'anniversary'});const keptId=h.api.getState().events.find(e=>e.title==='已删记录').id;
 h.api.deleteEvent(keptId);
 const b=h.mk('scope-del-b');h.go(b);h.api.deleteEvent(personaEvents(h.api.getState())[0].id);

 state=h.go(a);h.api.setPersonaBirthdayOverride({month:4,day:5},scope);state=h.api.getState();
 const tombstones=meta(a).tombstones;
 assert.ok(personaEvents(state).some(e=>e.id===personaId),'当前聊天的当前人设生日恢复');
 assert.equal(tombstones.includes(personaId),false);
 assert.ok(tombstones.includes(cardId),'其他生日删除保留');
 assert.ok(tombstones.includes(friendId),'同日不同人的删除保留');
 assert.ok(tombstones.includes(keptId),'普通纪念日删除保留');
 assert.deepEqual(state.events.filter(e=>e.source==='card'||e.title==='朋友生日'),[],'其他删除不复活');
 const bState=h.go(b);
 assert.deepEqual(personaEvents(bState),[],'其他聊天的同一人设生日仍保持删除');
 assert.ok(meta(b).tombstones.some(id=>id.startsWith('persona-birthday-')));
 // 清除覆盖只恢复自动读取，不解除删除。
 h.go(a);h.api.deleteEvent(personaId);assert.deepEqual(personaEvents(h.api.getState()),[]);
 h.api.setPersonaBirthdayOverride(null,scope);state=h.api.getState();
 assert.deepEqual(personaEvents(state),[]);assert.equal(state.birthdayReads.persona,'deleted');
 assert.ok(meta(a).tombstones.includes(personaId),'清除不解除删除标记');
 // 换人设后拒绝旧 scope，且不解除旧标记。
 const c=h.mk('scope-del-c');state=h.go(c);const scopeC=state.personaBirthdayOverride.scope;
 const cId=personaEvents(state)[0].id;h.api.deleteEvent(cId);
 h.switchPersona('persona-b.png');
 assert.throws(()=>h.api.setPersonaBirthdayOverride({month:4,day:5},scopeC),/已切换/);
 assert.ok(meta(c).tombstones.includes(cId));
 assert.equal(personaEvents(h.api.getState()).some(event=>event.id===cId),false,'旧人设删除状态未被过期提交改写');
 assert.equal(h.shared.ruchang.personaBirthdayOverrides?.[scopeC]?.month,undefined);
});

test('无聊天安全保存覆盖；旧手动记录仍优先且补录同一人不重复；不同人同日各自保留',async()=>{
 const h=await host('override-manual-dedupe');h.power.persona_description='我的生日：4月5日';
 const empty=h.mk('no-chat');empty.chatId=undefined;empty.chat=[];
 let state=h.go(empty);const scope=state.personaBirthdayOverride.scope;
 assert.doesNotThrow(()=>h.api.setPersonaBirthdayOverride({month:3,day:4},scope));
 assert.equal(empty.chatMetadata.ruchang,undefined,'无聊天不创建聊天删除数据');
 assert.deepEqual(structuredClone(h.shared.ruchang.personaBirthdayOverrides[scope]),{month:3,day:4});

 const chat=h.mk('manual-persona-bday',{card:{description:'生日：3月14日'}});state=h.go(chat);
 h.api.saveEvent({title:'玩家甲的生日',date:'2031-09-09',type:'birthday'});
 const before=structuredClone(meta(chat).events);
 h.api.deleteEvent(personaEvents(state)[0].id);
 h.api.setPersonaBirthdayOverride({month:7,day:8},scope);state=h.api.getState();
 assert.deepEqual(meta(chat).events,before,'覆盖不改动既有手动记录');
 assert.deepEqual(personaEvents(state),[],'同一人的旧手动生日优先，不重复派生');
 assert.equal(state.events.filter(e=>e.title==='玩家甲的生日').length,1);
 assert.equal(state.events.find(e=>e.title==='玩家甲的生日').date,'2031-09-09');
 assert.equal(state.birthdayReads.persona,'kept');
 assert.equal(state.events.filter(e=>e.source==='card').length,1,'另一人的角色卡生日不受影响');

 const same=h.mk('same-day-person',{card:{description:'生日：7月8日'}});state=h.go(same);
 assert.deepEqual(state.events.filter(e=>e.type==='birthday').map(e=>e.source).sort(),['card','persona'],'不同人同日各保留');
});
