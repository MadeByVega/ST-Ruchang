import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('手动怀孕试算持久化在当前聊天且不污染共享周期',async()=>{
 const handlers={}, injected=new Map(), requests=[];
 const shared={};
 const mk=(id,chat)=>({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'沈知远',chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',GENERATION_STARTED:'generating',GENERATE_AFTER_DATA:'data'},
  eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},
  setExtensionPrompt:(...args)=>injected.set(args[0],args),
  generateRaw:async({prompt})=>{requests.push(prompt);return '{"storyDate":"2026-01-10","events":[],"weatherPeople":[{"name":"沈知远","region":"首尔","weather":"多云"}]}';},
 });
 const a=mk('a',[{mes:'2026-01-09。沈知远在首尔。晴天。'},{mes:'2026-01-10。小满在上海，窗外突然下起了雨，沈知远仍在首尔。'}]);
 const b=mk('b',[{mes:'2026-01-10。沈知远在东京。'}]);let active=a;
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
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__weatherApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.11'`,`'${new URL('../'+name+'?v=0.1.11',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__weatherApi;
 api.updateSettings({personaSharing:true});api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}});
 assert.equal(api.tryPregnancy().conceived,true);assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-01-10');
 assert.equal(a.chatMetadata.ruchang.pregnancyManual[0].date,'2026-01-10');assert.equal(shared.ruchang.personas.alice.pregnancy.conceivedDate,null);
 active=b;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 const reopened=mk('a',structuredClone(a.chat));reopened.chatMetadata=structuredClone(a.chatMetadata);active=reopened;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-01-10');
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,conceivedDate:null}});assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0}});assert.equal(api.tryPregnancy().conceived,false);assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 const undated=mk('undated',[{mes:'没有日期。'}]);active=undated;handlers.chat();assert.equal(api.tryPregnancy().reason,'no-date');assert.equal(undated.chatMetadata.ruchang.pregnancyManual,undefined);
});
