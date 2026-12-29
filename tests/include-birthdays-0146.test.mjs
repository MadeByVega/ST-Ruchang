import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildInjection,getPromptView} from '../cycle.js';
import {expectedLines} from '../request-check.js';

test('includeBirthdays 严格为 true 才发送有效卡/人设生日；默认旧档/关闭都不发，手动与剧情生日仍按原开关',()=>{
 const events=[
  {id:'card-b',title:'乙生日',date:'2025-03-10',type:'birthday',source:'card'},
  {id:'persona-b',title:'甲生日',date:'2025-03-10',type:'birthday',source:'persona'},
  {id:'manual-b',title:'妈妈生日',date:'2025-03-10',type:'birthday',source:'manual'},
  {id:'manual-other',title:'朋友',date:'2025-03-10',type:'birthday'},
  {id:'story-m',title:'相遇',date:'2025-03-10',type:'first_meet',source:'auto'},
 ];
 const make=(ann={},extra={})=>({storyDate:'2025-03-10',events,settings:{enabled:true,calendarEnabled:true,injectEnabled:true,anniversaries:{enabled:true,mode:'notice',...ann},...extra}});
 for(const ann of [{},{includeBirthdays:false},{includeBirthdays:'true'},{includeBirthdays:1},{includeBirthdays:null}]){
  const state=make(ann),text=buildInjection(state);
  assert.doesNotMatch(text,/乙生日|甲生日/,JSON.stringify(ann));
  assert.match(text,/妈妈生日/);assert.match(text,/朋友：生日/);assert.match(text,/相遇：纪念日/);
  assert.equal(getPromptView(state,'anniversaries','notice').actual,text);
 }
 const on=make({includeBirthdays:true}),text=buildInjection(on);
 assert.match(text,/乙生日/);assert.match(text,/甲生日/);
 assert.doesNotMatch(text,/乙生日：生日|甲生日：生日|妈妈生日：生日/);
 assert.match(text,/妈妈生日/);assert.match(text,/朋友：生日/);assert.match(text,/相遇：纪念日/);
 assert.equal(getPromptView(on,'anniversaries','notice').actual,text);
 // 其他发送开关关闭时，包含生日也不能绕过。
 for(const state of [
  make({includeBirthdays:true},{enabled:false}),
  make({includeBirthdays:true},{calendarEnabled:false}),
  make({includeBirthdays:true},{injectEnabled:false}),
  make({includeBirthdays:true,enabled:false}),
  make({includeBirthdays:true,mode:'player'}),
 ]){
  assert.equal(buildInjection(state),'');
  assert.equal(getPromptView(state,'anniversaries','notice').actual,'');
  assert.equal(getPromptView(state,'anniversaries','player').actual,'');
 }
 const onState=make({includeBirthdays:true});
 const expected=expectedLines(onState,(kind,mode)=>getPromptView(onState,kind,mode));
 assert.equal(expected.anniversaries.off,false);
 assert.equal(expected.anniversaries.actual,buildInjection(onState));
 // 闰日生日沿用 2月29日 -> 平年2月28日约定。
 const leap=make({includeBirthdays:true});
 leap.storyDate='2025-02-28';leap.events=[{id:'card-b',title:'乙生日',date:'2024-02-29',type:'birthday',source:'card'}];
 assert.equal(buildInjection(leap),'乙生日');
 leap.storyDate='2025-03-01';assert.equal(buildInjection(leap),'');
 leap.storyDate='2028-02-29';assert.equal(buildInjection(leap),'乙生日');
 leap.storyDate='2028-02-28';assert.equal(buildInjection(leap),'');
 leap.storyDate='2026-02-28';leap.events=[{id:'persona-b',title:'甲生日',date:'2024-02-29',type:'birthday',source:'persona'}];
 assert.equal(buildInjection(leap),'甲生日');
 leap.settings.anniversaries.includeBirthdays=false;leap.storyDate='2024-02-29';assert.equal(buildInjection(leap),'');
});

async function host(t){
 const keys=['SillyTavern','document','location','localStorage','fetch','__includeBirthdayApi'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},shared={},prompts=new Map();let active;
 const mk=(id,{date='2031-03-10',persona='甲',card='乙',cardDesc='乙\n生日：3月10日\n卡片额外描述不应发送。',personaDesc='我的生日：3月10日\n人设额外描述不应发送。',extraSettings={}}={})=>{
  const c={chatId:id,characterId:0,groupId:null,characters:[{name:card,avatar:`${id}.png`,description:cardDesc}],name1:persona,name2:card,
   chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
   powerUserSettings:{persona_description:personaDesc},mainApi:'openai',generateRaw:async()=>{throw new Error('no model');},
   eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},
   eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt:(k,v)=>prompts.set(k,v),extensionPrompts:{}};
  c.extensionSettings.ruchang??={settings:{onboardingDone:true,...extraSettings},personas:{}};
  return c;
 };
 active=mk('boot');active.chatId=undefined;active.chat=[];
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 const personaUrl=`data:text/javascript,${encodeURIComponent('export let user_avatar="persona-a.png";export function setAvatar(v){user_avatar=v;}')}`;
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${personaUrl}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__includeBirthdayApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// include ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__includeBirthdayApi;
 const go=c=>{active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,handlers,shared,prompts};
}

test('真实宿主：旧档默认不发送卡/人设生日，显式纳入后随纪念日发送且不泄露人设描述，开关与删除、切档、重置不扩大权限',async t=>{
 const h=await host(t);
 const chat=h.mk('include-a',{extraSettings:{}});
 let state=h.go(chat);
 assert.equal(state.settings.anniversaries.includeBirthdays,false,'旧档默认不包含');
 const cardEvent=state.events.find(e=>e.source==='card'),personaEvent=state.events.find(e=>e.source==='persona');
 assert.ok(cardEvent&&personaEvent);
 assert.doesNotMatch(state.preview,/乙生日|甲生日|卡片额外描述不应发送|人设额外描述不应发送/);
 assert.doesNotMatch(h.prompts.get('ruchang')||'',/乙生日|甲生日|卡片额外描述不应发送|人设额外描述不应发送/);
 h.api.saveEvent({title:'妈妈',date:'2031-03-10',type:'birthday'});
 state=h.api.getState();
 assert.match(state.preview,/妈妈：生日/);
 assert.doesNotMatch(state.preview,/乙生日|甲生日|卡片额外描述不应发送|人设额外描述不应发送/);
 // 显式纳入（与界面写入一致）
 h.api.updateSettings({anniversaries:{enabled:true,mode:'notice',includeBirthdays:true}});
 state=h.api.getState();
 assert.match(state.preview,/乙生日/);assert.match(state.preview,/甲生日/);
 assert.doesNotMatch(state.preview,/乙生日：生日|甲生日：生日/);
 assert.doesNotMatch(state.preview,/卡片额外描述不应发送|人设额外描述不应发送/,'包含生日不发送额外人设或角色卡描述');
 const actual=h.api.getPromptView('anniversaries','notice').actual;
 assert.match(actual,/乙生日/);assert.match(actual,/甲生日/);
 assert.ok(state.preview.split('\n').includes(actual),'预览与实际发送行一致');
 assert.match(h.prompts.get('ruchang')||'',/乙生日/);
 // 关掉告诉角色保留 includeBirthdays，重新打开不丢；player 模式不发送。
 h.api.updateSettings({anniversaries:{enabled:false,mode:'notice',includeBirthdays:true}});
 state=h.api.getState();
 assert.equal(state.settings.anniversaries.includeBirthdays,true);
 assert.doesNotMatch(state.preview,/乙生日|甲生日|妈妈/);
 assert.deepEqual(state.events.filter(e=>e.type==='birthday').length,3,'关闭发送不删记录');
 h.api.updateSettings({anniversaries:{enabled:true,mode:'player',includeBirthdays:true}});
 assert.doesNotMatch(h.api.getState().preview,/乙生日|甲生日/);
 h.api.updateSettings({anniversaries:{enabled:true,mode:'notice',includeBirthdays:true}});
 assert.match(h.api.getState().preview,/乙生日/);
 // 撤回/关闭：卡与人设生日退出发送，手动生日仍在。
 h.api.updateSettings({anniversaries:{enabled:true,mode:'notice',includeBirthdays:false}});
 state=h.api.getState();
 assert.doesNotMatch(state.preview,/乙生日|甲生日/);assert.match(state.preview,/妈妈：生日/);
 // 删除卡生日不因切换 includeBirthdays 复活；其他生日不受影响。
 h.api.deleteEvent(cardEvent.id);
 state=h.api.getState();assert.equal(state.events.some(e=>e.id===cardEvent.id),false);
 h.api.updateSettings({anniversaries:{enabled:true,mode:'notice',includeBirthdays:true}});
 state=h.api.getState();
 assert.equal(state.events.some(e=>e.id===cardEvent.id),false);
 assert.ok(state.events.some(e=>e.id===personaEvent.id));
 assert.match(state.preview,/甲生日/);assert.doesNotMatch(state.preview,/乙生日/);
 // 切人设不串旧生日，新的当前人设按自己的月日发送。
 chat.powerUserSettings.persona_description='我的生日：8月8日\n新人设额外描述不应发送。';
 h.handlers.persona?.();
 state=h.api.getState();
 assert.equal(state.events.find(e=>e.source==='persona')?.date,'2031-08-08');
 assert.doesNotMatch(state.preview,/甲生日|新人设额外描述不应发送/,'今天不是新月的生日，不借用旧日期发送');
 const other=h.mk('include-b',{date:'2031-08-08',persona:'丙',card:'乙',cardDesc:'没有生日。',personaDesc:'我的生日：8月8日\n新人设额外描述不应发送。',extraSettings:{}});
 state=h.go(other);
 assert.match(state.preview,/丙生日/);assert.doesNotMatch(state.preview,/甲生日|新人设额外描述不应发送/);
 assert.ok(state.events.some(e=>e.source==='persona'&&e.title==='丙生日'),'不同聊天按当前人设名字发送，不串旧标题');
 // 重置不会把未开启的 includeBirthdays 变成 true。
 const reset=h.mk('include-reset',{extraSettings:{anniversaries:{enabled:true,mode:'notice'}}});
 h.shared.ruchang={settings:{enabled:true,onboardingDone:true,anniversaries:{enabled:true,mode:'notice'}},personas:{}};
 h.go(reset);h.api.resetSettings();
 assert.notEqual(h.shared.ruchang.settings.anniversaries.includeBirthdays,true);
 assert.doesNotMatch(h.api.getState().preview,/乙生日|甲生日/);
});

test('允许生日发送后再关告诉角色仍保留选择；恢复默认显式关闭 includeBirthdays 并保留模板，卡/人设生日不再发送但手动记录保留',async t=>{
 const h=await host(t);
 const chat=h.mk('reset-include-true',{date:'2031-03-10'});
 let state=h.go(chat);
 h.api.updateSettings({anniversaries:{enabled:true,mode:'custom',customInstruction:'x',templates:{custom:'请记住{内容}'},includeBirthdays:true}});
 h.api.saveEvent({title:'妈妈',date:'2031-03-10',type:'birthday'});
 state=h.api.getState();
 assert.match(state.preview,/乙生日/);assert.match(state.preview,/甲生日/);assert.match(state.preview,/妈妈：生日/);
 h.api.updateSettings({anniversaries:{enabled:false,mode:'custom',customInstruction:'x',templates:{custom:'请记住{内容}'},includeBirthdays:true}});
 state=h.api.getState();
 assert.equal(state.settings.anniversaries.includeBirthdays,true,'切换告诉角色开关不等同重置');
 assert.doesNotMatch(state.preview,/乙生日|甲生日|妈妈/);
 h.api.resetSettings();
 state=h.api.getState();
 const saved=h.shared.ruchang.settings;
 assert.equal(saved.anniversaries.includeBirthdays,false,'恢复默认显式关闭生日也发送');
 assert.deepEqual([saved.anniversaries.enabled,saved.anniversaries.mode],[true,'notice']);
 assert.deepEqual(saved.anniversaries.templates,{custom:'请记住{内容}'},'已有模板保留');
 assert.equal(saved.anniversaries.customInstruction,'x');
 assert.doesNotMatch(state.preview,/乙生日|甲生日/,'重置后不误发卡或人设生日');
 assert.match(state.preview,/妈妈：生日/,'已有手动生日记录保留');
 assert.equal(state.events.filter(event=>event.type==='birthday').length,3);
});
