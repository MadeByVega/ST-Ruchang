import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('故事卡目标随聊天和渲染变化，不修改正文或注入',async()=>{
 const handlers={}, injected=new Map(), requests=[];
 const shared={};
 const mk=(id,chat)=>({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'丁紫棠',chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_DELETED:'deleted',CHARACTER_MESSAGE_RENDERED:'characterRendered',USER_MESSAGE_RENDERED:'userRendered',MORE_MESSAGES_LOADED:'more',GENERATION_ENDED:'ended',GENERATION_STARTED:'generating',GENERATE_AFTER_DATA:'data'},
  eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},
  setExtensionPrompt:(...args)=>injected.set(args[0],args),
  generateRaw:async({prompt})=>{requests.push(prompt);return '{"storyDate":"2026-01-10","events":[],"weatherPeople":[{"name":"丁紫棠","region":"首尔","weather":"多云"}]}';},
 });
 const a=mk('a',[{mes:'2026-01-09。丁紫棠在首尔。晴天。'},{mes:'2026-01-10。小满在上海，窗外突然下起了雨，丁紫棠仍在首尔。'}]);
 const b=mk('b',[{mes:'2026-01-10。丁紫棠在东京。'}]);let active=a;
 const localData=new Map();globalThis.localStorage={getItem:k=>localData.get(k)||null,setItem:(k,v)=>localData.set(k,v),removeItem:k=>localData.delete(k)};
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.toastr={info(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
  .replace("'/scripts/user.js'",`'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
  .replace("'/scripts/extensions.js'",`'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
  .replace("'/scripts/openai.js'",`'data:text/javascript,export%20const%20proxies%3D%5B%5D'`)
  .replace("'/script.js'",`'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
  .replace("'/scripts/group-chats.js'",`'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI%28api%29%7BglobalThis.__weatherApi%3Dapi%3Breturn%20%7Brefresh%28%29%7B%7D%2CrefreshStoryCard%28%29%7BglobalThis.__storyRefresh%3D%28globalThis.__storyRefresh%7C%7C0%29%2B1%7D%7D%7D'`);
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__weatherApi;
 assert.equal(api.getState().settings.storyCardEnabled,false);assert.equal(api.getState().settings.barEnabled,true);
 const before=JSON.stringify(a.chat),preview=api.getState().preview;api.updateSettings({storyCardEnabled:true,barEnabled:false});
 assert.equal(api.getState().settings.storyCardEnabled,true);assert.equal(api.getState().settings.barEnabled,false);assert.equal(api.getState().preview,preview);assert.equal(JSON.stringify(a.chat),before);assert.equal(requests.length,0);
 const zero=mk('zero',[{mes:'角色开场'}, {mes:'玩家消息',is_user:true}, {mes:'   '}, {mes:'系统',is_system:true}]);active=zero;handlers.chat();assert.equal(api.getState().storyCardMessageId,0);
 zero.chat.push({mes:'新的角色回复'});handlers.received(4);assert.equal(api.getState().storyCardMessageId,4);
 const beforeRender=globalThis.__storyRefresh||0,promptBefore=injected.get('ruchang');handlers.characterRendered(4);
 assert.equal(globalThis.__storyRefresh,beforeRender+1);assert.equal(injected.get('ruchang'),promptBefore);assert.equal(requests.length,0);
 handlers.userRendered(1);handlers.more();handlers.ended();assert.equal(globalThis.__storyRefresh,beforeRender+4);
 zero.chat.pop();handlers.deleted();assert.equal(api.getState().storyCardMessageId,0);
 zero.chat[0].mes=' ';handlers.edited(0);assert.equal(api.getState().storyCardMessageId,null);
 zero.chat[0].mes='重抽后';handlers.swiped(0);assert.equal(api.getState().storyCardMessageId,0);
 active=b;handlers.chat();assert.equal(api.getState().storyCardMessageId,0);
 active=mk(null,[]);handlers.chat();assert.equal(api.getState().storyCardMessageId,null);
});
