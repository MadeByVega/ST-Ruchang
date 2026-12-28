import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('未摘要跨午夜剧情、周期、天气使用同一天和时刻，读取记忆仅补地点',async()=>{
 const handlers={},listeners={},shared={};let reads=0,summarized=false;
 const messages=[
  {mes:'<bbs_start>帝国历214年 12月24日 23:47</bbs_start>\n<bbs_end>214/12/24 23:47～23:59</bbs_end>',is_user:false},
  {mes:'我们继续说话。',is_user:true},
  {mes:'<bbs_start>帝国历214年</bbs_start>\n<bbs_end>214/12/25 00:20</bbs_end>',is_user:false},
 ];
 const c={chatId:'fictional-chat',characterId:0,groupId:null,characters:[{name:'阿澄',avatar:'card.png'}],name1:'小舟',name2:'阿澄',chat:messages,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){}};
 globalThis.SillyTavern={getContext:()=>c};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.window={addEventListener:(k,fn)=>listeners[k]=fn};globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(index){reads++;return {apiVersion:1,chat:{id:'fictional-chat',length:c.chat.length},floor:index,role:'assistant',memory:index===0?{valid:true,timeEnd:'214/12/24 23:47～23:59',delta:{location:'奥斯顿府邸-客厅壁炉旁'}}:index===2 && summarized?{valid:true,delta:{time:'214/12/25 00:20'}}:{valid:false}};}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__imperialHostApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__imperialHostApi;api.updateSettings({timeEnabled:false,weatherPlace:true});api.updateCycle({anchorDate:'0214-12-20'});
 let state=api.getState();assert.equal(reads,0);assert.equal(state.storyDate,'0214-12-25');assert.equal(state.storyTime,'00:20');
 assert.equal(state.cycleInfo.date,'0214-12-25');assert.equal(state.weather.date,'0214-12-25');assert.equal(state.weather.time,'00:20');
 api.updateSettings({readMemoryPlugins:true});state=api.getState();assert.ok(reads>0);assert.equal(state.storyDate,'0214-12-25');assert.equal(state.storyTime,'00:20');
 assert.equal(state.weather.people.find(p=>p.id==='user').hasHiddenPlace,true);
 assert.doesNotMatch(JSON.stringify(state.weather.people.find(p=>p.id==='user')),/奥斯顿府邸/);
 assert.doesNotMatch(JSON.stringify(state.weather.people.find(p=>p.id==='character')),/奥斯顿府邸/);
 summarized=true;listeners['st-baibai-book:changed']({type:'st-baibai-book:changed',detail:{chatId:'fictional-chat',revision:1}});await Promise.resolve();
 state=api.getState();assert.equal(state.storyDate,'0214-12-25');assert.equal(state.storyTime,'00:20');assert.equal(state.weather.time,'00:20');
 assert.equal(state.weather.people.find(p=>p.id==='user').hasHiddenPlace,true);
 assert.doesNotMatch(state.preview,/奥斯顿府邸/);
 c.chat.push({mes:'<bbs_end>300/01/01 08:00</bbs_end>',is_user:false,extra:{bbs_omit:true}});handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'0214-12-25');assert.equal(state.weather.date,'0214-12-25');assert.equal(state.weather.time,'00:20');
});
