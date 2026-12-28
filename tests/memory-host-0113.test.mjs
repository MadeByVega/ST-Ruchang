import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messagesHash} from '../timeline.js';

test('记忆补充默认不读，缓存及事件刷新有界，手动日期和聊天隔离优先',async()=>{
 const handlers={}, listeners={}, memories=new Map();let reads=0,requests=0;
 const shared={};
 const mk=(id,chat)=>({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'阿舟',chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',GENERATION_STARTED:'gen',GENERATE_AFTER_DATA:'data',GENERATION_ENDED:'end',WORLD_INFO_ACTIVATED:'world'},eventSource:{on:(key,fn)=>handlers[key]=fn,makeLast:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},generateRaw(){requests++;throw Error('unexpected request');}});
 const a=mk('a',[{mes:'我们坐在窗边。',is_user:false}]), b=mk('b',[{mes:'没有日期。',is_user:false}]);let active=a;
 globalThis.__memoryProbe=c=>{reads++;return memories.get(c.chatId)||null;};
 const local=new Map();globalThis.localStorage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.window={addEventListener:(type,fn)=>listeners[type]=fn};globalThis.location={reload(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
  .replace("'/scripts/user.js'",`'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
  .replace("'/scripts/extensions.js'",`'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
  .replace("'/scripts/openai.js'",`'data:text/javascript,export%20const%20proxies%3D%5B%5D'`)
  .replace("'/script.js'",`'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
  .replace("'/scripts/group-chats.js'",`'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__memoryHostApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`)
  .replace("'./memory-source.js?v=0.1.45-beta.5'",`'data:text/javascript,export%20function%20readMemoryScene(c)%7Breturn%20globalThis.__memoryProbe(c)%7D'`);
 for(const name of ['cycle-schemes.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.45-beta.5'`,`'${new URL('../'+name+'?v=0.1.45-beta.5',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__memoryHostApi, emit=(type,revision,chatId='a')=>listeners[type]({type,detail:{type:'scene',revision,chatId}});
 assert.equal(api.getState().settings.readMemoryPlugins,false);assert.equal(reads,0);
 memories.set('a',{index:0,text:'日期：2026-01-10\n时间：09:20\n玩家位置：云汀',source:'通用记忆'});
 api.getState();emit('st-baibai-book:ready',1);await Promise.resolve();assert.equal(reads,0);
 memories.delete('a');api.updateSettings({readMemoryPlugins:true});assert.equal(reads,1);assert.equal(api.getState().memorySource,null);api.getState();assert.equal(reads,1);
 memories.set('a',{index:0,text:'日期：2026-01-10\n时间：09:20\n玩家位置：云汀',source:'通用记忆'});
 emit('st-baibai-book:ready',2);emit('st-baibai-book:changed',3);await Promise.resolve();
 assert.equal(reads,2);assert.equal(api.getState().storyDate,'2026-01-10');assert.equal(api.getState().memorySource,'通用记忆');
 assert.equal((api.getState().preview.match(/09:20/g)||[]).length,1);
 api.updateCycle({periodNoticeDays:5});assert.equal(api.getState().cycle.periodNoticeDays,5);assert.equal(reads,2);
 emit('st-baibai-book:changed',3);await Promise.resolve();assert.equal(reads,2);
 api.setStoryDate('2027-03-04');assert.equal(api.getState().storyDate,'2027-03-04');
 memories.set('a',{index:0,text:'日期：2028-05-06',source:'通用记忆'});emit('st-baibai-book:changed',4);await Promise.resolve();assert.equal(api.getState().storyDate,'2027-03-04');
 const before=reads;emit('st-baibai-book:changed',5,'other');await Promise.resolve();assert.equal(reads,before);
 active=b;handlers.chat();assert.equal(api.getState().memorySource,null);assert.match(api.getState().storyDate,/^2000-\d{2}-\d{2}$/);assert.equal(api.getState().dateEstimated,true);assert.equal(api.getState().dateYearKnown,false);assert.doesNotMatch(api.getState().storyDateLabel,/2000/);
 api.updateSettings({readMemoryPlugins:false});const stopped=reads;emit('st-baibai-book:changed',6,'b');await Promise.resolve();api.getState();assert.equal(reads,stopped);
 assert.equal(a.chat[0].mes,'我们坐在窗边。');assert.equal(requests,0);
 api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 const birth=mk('birth',[{mes:'2026-01-10。今天是小满的生日。',is_user:false,send_date:'birthday'}]);
 birth.chatMetadata.ruchang={smart:[{index:1,prefix:messagesHash(birth.chat),events:[{id:'smart-birthday',title:'小满生日',date:'2026-01-10',type:'birthday',source:'auto'}]}],
  events:[{id:'manual-birthday',title:'小满生日',date:'2026-01-10',type:'birthday',source:'manual'}],overrides:{},tombstones:[]};
 active=birth;handlers.chat();let birthdays=api.getState().events.filter(e=>e.type==='birthday');assert.equal(birthdays.length,2);assert.ok(birthdays.some(e=>e.id==='manual-birthday'));
 api.saveEvent({...birth.chatMetadata.ruchang.smart[0].events[0],title:'小满的庆生日'});
 birthdays=api.getState().events.filter(e=>e.type==='birthday');assert.equal(birthdays.length,2);assert.ok(birthdays.some(e=>e.title==='小满的庆生日'));
 api.deleteEvent('smart-birthday');birthdays=api.getState().events.filter(e=>e.type==='birthday');assert.deepEqual(birthdays.map(e=>e.id),['manual-birthday']);
 api.updateSettings({smartEnabled:false,smartAutoEnabled:false});
 const group=mk('group',[{mes:'2026-01-10。今天是我的生日。',is_user:false}]);group.groupId=9;group.name2='群聊';active=group;handlers.chat();
 assert.equal(api.getState().events.some(e=>e.type==='birthday'),false);
 group.chat[0]={mes:'2026-01-10。今天是我的生日。',is_user:true};handlers.chat();
 assert.ok(api.getState().events.some(e=>e.title==='小满的生日'));
 const climate=mk('climate',[{mes:'2026-01-10。小满在云汀。',is_user:false}]);active=climate;handlers.chat();
 const temp=()=>api.getState().weather.people.find(p=>p.id==='user')?.temperature;
 assert.equal(temp(),null);handlers.gen('normal',{},false);handlers.world([{content:'云汀气候：干燥',disabled:true}]);assert.equal(temp(),null);
 handlers.gen('normal',{},false);handlers.world([{content:'云汀气候：干燥',disable:true},{content:'云汀气候：干燥'}]);assert.equal(typeof temp(),'number');
 handlers.data({},false);handlers.world([{content:'云汀气候：寒冷'}]);assert.equal(typeof temp(),'number');
 handlers.gen('normal',{},false);assert.equal(temp(),null);handlers.end();
 handlers.gen('quiet',{},false);handlers.world([{content:'云汀气候：干燥'}]);assert.equal(temp(),null);
 handlers.gen('normal',{},false);active=b;handlers.chat();handlers.world([{content:'云汀气候：干燥'}]);active=climate;handlers.chat();assert.equal(temp(),null);
 assert.equal(JSON.stringify(climate.chatMetadata).includes('云汀气候'),false);assert.equal(requests,0);
});
