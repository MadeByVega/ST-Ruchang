import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('manifest 和模块使用同一版本 URL，旧安装目录保持不变',async()=>{
 const manifest=JSON.parse(await readFile(new URL('../manifest.json',import.meta.url),'utf8'));
 const source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 assert.equal(manifest.version,'0.1.2');
 for(const [asset,expected] of [[manifest.js,'index.js'],[manifest.css,'style.css']]) {
  const base=new URL('https://example.test/scripts/extensions/third-party/ST-Ruchang/');
  const url=new URL(asset,base);
  assert.equal(url.pathname,base.pathname+expected); assert.equal(url.search,'?v=0.1.2');
  assert.ok((await readFile(new URL('../'+expected,import.meta.url))).length>0);
 }
 for(const name of ['ui','cycle','timeline','storage','smart']) assert.ok(source.includes(`'./${name}.js?v=0.1.2'`));
});

test('酒馆适配：隔离聊天、剧情校准、智能接续及关闭清理',async()=>{
 const handlers={}, prompts=[], notices=[];
 const shared={};
 const mk=(id,chat)=>({chatId:id,characterId:1,groupId:null,chat,chatMetadata:{},extensionSettings:shared,
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',MESSAGE_EDITED:'edited'},
  eventSource:{on:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},
  setExtensionPrompt:(...args)=>prompts.push(args),
  generateRaw:async()=>'{"storyDate":"2026-01-10","events":[{"title":"特别的一天","date":"2026-01-10","type":"other"}]}',
  ConnectionManagerRequestService:{getSupportedProfiles:()=>[{id:'p',name:'模型'}]},
 });
 const a=mk('a',[{mes:'2026-01-01'}]),b=mk('b',[{mes:'2027-01-01'}]); let active=a;
 globalThis.SillyTavern={getContext:()=>active}; globalThis.document={readyState:'complete'};
 globalThis.toastr={info:(...x)=>notices.push(x)};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
  .replace("'./ui.js?v=0.1.2'",`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__ruchangApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['cycle.js','timeline.js','storage.js','smart.js']) source=source.replace(`'./${name}?v=0.1.2'`,`'${new URL('../'+name+'?v=0.1.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__ruchangApi;
 assert.equal(api.getState().storyDate,'2026-01-01');
 api.setStoryDate('2026-01-05'); assert.equal(api.getState().storyDate,'2026-01-05');
 a.chat.push({mes:'次日'}); handlers.received(); assert.equal(api.getState().storyDate,'2026-01-06');
 assert.match(prompts.at(-1)[1],/2026-01-06/); assert.equal(prompts.at(-1)[3],2);
 assert.deepEqual(api.getConnections(),[{id:'p',name:'模型'}]);
 await assert.rejects(api.recognizeOnce()); api.updateSettings({smartEnabled:true}); await api.recognizeOnce();
 assert.equal(api.getState().storyDate,'2026-01-10');
 a.chat.push({mes:'次日'}); handlers.received(); assert.equal(api.getState().storyDate,'2026-01-11');
 assert.ok(api.getState().events.some(e=>e.title==='特别的一天'));
 api.updateSettings({smartEnabled:false}); assert.equal(api.getState().storyDate,'2026-01-11');
 api.updateSettings({calendarEnabled:false}); const n=notices.length;
 a.chat.push({mes:'2026-01-12 初次见面',send_date:'event-1'}); handlers.received(); assert.equal(notices.length,n);
 const event=api.getState().events.find(e=>e.type==='first_meet');
 api.saveEvent({...event,title:'我们相遇'}); assert.equal(api.getState().events.find(e=>e.id===event.id).title,'我们相遇');
 api.deleteEvent(event.id); a.chat.at(-1).mes='2026-01-12 第一次见面'; handlers.edited();
 assert.equal(api.getState().events.some(e=>e.id===event.id),false);
 api.updateSettings({enabled:false}); assert.equal(prompts.at(-1)[1],'');
 active=b; handlers.chat(); assert.equal(api.getState().storyDate,'2027-01-01');
 active=a; handlers.chat(); assert.equal(api.getState().storyDate,'2026-01-12');
 api.updateSettings({enabled:true,smartEnabled:true}); let complete;
 a.generateRaw=()=>new Promise(resolve=>complete=resolve);
 const pending=api.recognizeOnce(); active=b; handlers.chat();
 complete('{"storyDate":"2030-01-01","events":[]}');
 await assert.rejects(pending,/聊天已变化/); assert.equal(api.getState().storyDate,'2027-01-01');
});
