import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('额外人物可持续校正和单日覆盖',async()=>{
 const handlers={}, injected=new Map(), requests=[];
 const shared={};
 const mk=(id,chat)=>({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'丁紫棠',chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',GENERATION_STARTED:'generating',GENERATE_AFTER_DATA:'data'},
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
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__weatherApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__weatherApi;
 a.characters={1:{description:'主角：林乔'}};a.chat.push({mes:'林乔在东京的公寓。'});handlers.received(2);
 const extra=()=>api.getState().weather.people.find(p=>p.id==='person:林乔');
 assert.equal(extra().region,'东京');api.setWeatherPerson('person:林乔',{weather:'雪',temperature:2});
 assert.equal(extra().weather,'雪');assert.equal(extra().temperature,2);assert.equal(extra().locks.weather,true);
 api.setWeatherDay('person:林乔','2026-01-10',{weather:'雨',temperature:0});assert.equal(extra().weather,'雨');assert.equal(extra().temperature,0);
 assert.equal(api.getWeatherForDate('2026-01-10').people.find(p=>p.id==='person:林乔').temperature,0);
 api.setWeatherDay('person:林乔','2026-01-10',null);assert.equal(extra().weather,'雪');assert.equal(extra().temperature,2);
 assert.throws(()=>api.setWeatherPerson('person:王晴',{weather:'雨'}));assert.throws(()=>api.setWeatherDay('person:王晴','2026-01-10',{weather:'雨'}));
});
