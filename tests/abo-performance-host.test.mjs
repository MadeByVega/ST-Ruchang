import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('长聊天切周期选项复用同次输入并向界面交付状态，编辑事件仍实时更新',async()=>{
 const handlers={},shared={};let reads=0,editDuringSave=false;
 const records=Array.from({length:240},(_,i)=>({value:i===0?'2026-01-01。':'普通对白。',is_user:false}));
 const messages=records.map(record=>({get mes(){reads++;return record.value;},is_user:record.is_user}));
 const c={chatId:'long-chat',characterId:0,groupId:null,characters:[{name:'乙',avatar:'card.png'}],name1:'甲',name2:'乙',chat:messages,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},
  saveSettingsDebounced(){},saveMetadataDebounced(){if(editDuringSave){editDuringSave=false;records[0].value='2027-02-01。';handlers.edited();}},setExtensionPrompt(){}};
 globalThis.SillyTavern={getContext:()=>c};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, `'data:text/javascript;base64,${Buffer.from(`export function mountUI(api){globalThis.__perfHostApi=api;return {refresh(s){if(s)globalThis.__perfPublished=s;globalThis.__perfRenderHook?.();globalThis.__perfPreview=api.getPromptView('date','notice').actual;api.getWeatherMonth('2026-01')}}}`).toString('base64')}'`);
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__perfHostApi;handlers.chat();assert.equal(api.getState().storyDate,'2026-01-01');
 reads=0;api.updateCycle({mode:'care'});assert.ok(reads<300,`应避免重复扫描聊天，实际读取 ${reads} 次`);
 assert.equal(globalThis.__perfPublished.cycle.mode,'care');assert.equal(globalThis.__perfPublished.storyDate,'2026-01-01');
 editDuringSave=true;api.updateCycle({mode:'notice'});
 assert.equal(globalThis.__perfPublished.cycle.mode,'notice');assert.equal(globalThis.__perfPublished.storyDate,'2027-02-01');
 records[1].value='2027-02-05。';handlers.edited();assert.equal(api.getState().storyDate,'2027-02-05');
 globalThis.__perfRenderHook=()=>{delete globalThis.__perfRenderHook;records[1].value='2028-03-06。';handlers.edited();};
 api.updateCycle({mode:'care'});assert.match(globalThis.__perfPreview,/2028-03-06/);
 // Outside the synchronous render, independent reads always see live edits.
 records[1].value='2029-04-07。';assert.match(api.getPromptView('date','notice').actual,/2029-04-07/);

});
