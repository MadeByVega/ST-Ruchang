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
