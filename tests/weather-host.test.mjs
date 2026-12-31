import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { withDirectMock } from './helpers/direct-mock.mjs';

test('天候宿主 API：隔离、锁定、日历、开关与单次识别',async()=>{
 const handlers={}, injected=new Map(), requests=[];
 const shared={};
 const mk=(id,chat)=>(withDirectMock({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'丁紫棠',chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',GENERATION_STARTED:'generating',GENERATE_AFTER_DATA:'data'},
  eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},
  setExtensionPrompt:(...args)=>injected.set(args[0],args),
  generateRaw:async({prompt})=>{requests.push(prompt);return '{"storyDate":"2026-01-10","events":[],"weatherPeople":[{"name":"丁紫棠","region":"首尔","weather":"多云"}]}';},
 }));
 const a=mk('a',[{mes:'2026-01-09。丁紫棠在首尔。晴天。'},{mes:'2026-01-10。小满在上海，窗外突然下起了雨，丁紫棠仍在首尔。'}]);
 const b=mk('b',[{mes:'2026-01-10。丁紫棠在东京。'}]);let active=a;
 const localData=new Map();globalThis.localStorage={getItem:k=>localData.get(k)||null,setItem:(k,v)=>localData.set(k,v),removeItem:k=>localData.delete(k)};
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.toastr={info(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
  .replace("'/scripts/user.js'",`'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
  .replace("'/scripts/extensions.js'",`'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
  .replace("'/scripts/openai.js'",`'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(s%2Cm%2Ct%2Cmsgs)%7Breturn%20%7Bchat_completion_source%3A(s%26%26s.chat_completion_source)%7C%7C%22openai%22%2Cmodel%3Am%7C%7C%22mock-model%22%2Cmessages%3Amsgs%2Cstream%3Atrue%7D%3B%7D'`)
  .replace("'/script.js'",`'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
  .replace("'/scripts/group-chats.js'",`'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__weatherApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.52-beta.1'`,`'${new URL('../'+name+'?v=0.1.52-beta.1',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__weatherApi,person=(id)=>api.getState().weather.people.find(p=>p.id===id);
 assert.equal(api.getState().settings.weatherEnabled,true);assert.equal(person('user').weather,'雨');assert.equal(person('character').region,'首尔');
 assert.equal(requests.length,0);
 const month=api.getWeatherMonth('2026-01');assert.equal(month===api.getWeatherMonth('2026-01'),true);assert.equal(api.getWeatherForDate('2026-01-09').people.find(p=>p.id==='character').weather,'晴天');
 api.setWeatherPerson('character',{region:'东京',place:'公寓',room:'卧室',weather:'多云',temperature:12,indoorTemperature:24});
 assert.equal(person('character').region,'东京');assert.equal(person('character').weather,'多云');assert.equal(person('character').indoorTemperature,24);
 api.setWeatherDay('character','2026-01-10',{weather:'雪',temperature:0});assert.equal(person('character').weather,'雪');assert.equal(person('character').temperature,0);assert.equal(person('character').dayOverride,true);
 api.setWeatherDay('character','2026-01-10',null);assert.equal(person('character').weather,'多云');assert.equal(person('character').temperature,12);
 api.unlockWeatherPerson('character','weather');assert.equal(person('character').locks.weather,false);assert.equal(person('character').region,'东京');
 api.setWeatherPerson('character',{region:'东京',place:'公寓',room:'书房'});assert.equal(person('character').indoorTemperature,null);
 const prompt=api.getPromptView('weather','notice').actual;assert.equal(!!prompt,true);assert.equal(api.getState().preview.includes(prompt),true);
 handlers.generating('normal');assert.equal(injected.get('ruchang')[1].includes(prompt),true);handlers.data({prompt:[{role:'system',content:api.getState().preview}]},false);assert.equal(api.getState().requestCheck.weather,'present');
 api.updateSettings({weatherRegion:false,weatherPlace:false,weatherIndoor:false});const hidden=api.getPromptView('weather','notice').actual;
 assert.equal(hidden.includes('东京'),false);assert.equal(hidden.includes('公寓'),false);assert.equal(hidden.includes('室内'),false);
 api.updateSettings({weatherEnabled:false});assert.equal(api.getState().weather.people.length,0);assert.equal(api.getWeatherForDate('2026-01-10').people.length,0);assert.equal(api.getPromptView('weather','notice').actual,'');
 api.updateSettings({weatherEnabled:true,weatherRegion:true,weatherPlace:true,weatherIndoor:true,smartEnabled:true});
 await api.recognizeOnce();assert.equal(requests.length,1);assert.equal(requests[0].includes('weatherRegions'),true);
 active=b;handlers.chat();assert.equal(person('character').region,'东京');assert.equal(person('character').locks.location,false);
 active=a;handlers.chat();assert.equal(person('character').locks.location,true);assert.equal(person('character').region,'东京');
});
