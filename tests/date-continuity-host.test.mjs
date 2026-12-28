import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('楼兰缺完整日时保留纪年，孕期仅回看同档案有效前缀',async()=>{
 const handlers={},shared={},injected=new Map();let memoryReads=0;
 const mk=(id,avatar='card.png')=>({chatId:id,characterId:0,groupId:null,characters:[{name:'阿舟',avatar}],name1:'小满',name2:'阿舟',
  chat:[{mes:'<bbs_end>赫炎历四百一十七年夏·子时二刻</bbs_end>',is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_EDITED:'edited',MESSAGE_DELETED:'deleted'},eventSource:{on:(k,fn)=>handlers[k]=fn},
  saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt:(...v)=>injected.set(v[0],v[1])});
 const a=mk('a'),b=mk('b','other.png');let active=a;
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};globalThis.location={reload(){}};
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(){memoryReads++;return null;}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__dateContinuityApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__dateContinuityApi;api.updateSettings({timeEnabled:false,weatherEnabled:false});
 let state=api.getState();assert.match(state.storyDate,/^0417-07-\d{2}$/);assert.equal(state.dateEstimated,true);assert.equal(state.storyEraYear,'0417');assert.equal(state.storyTime,'子时二刻');
 assert.equal(state.storyDate,'0417-07-22');assert.equal(state.storyDateLabel,'赫炎历四百一十七年夏·七月二十二日');assert.doesNotMatch(state.storyDateLabel,/推算/);
 assert.equal(state.settings.readMemoryPlugins,false);assert.equal(memoryReads,0);
 const estimatedDate=state.storyDate;
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});api.setStoryDate('0417-06-15');api.registerPregnancy(8,3);
 api.updateSettings({advancedMode:true});api.selectCycleOwner('character');api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancyMonths(4);
 api.setStoryDate('0417-06-25');api.setDateMode('auto');state=api.getState();
 assert.equal(state.storyDate,estimatedDate);assert.equal(state.dateEstimated,true);
 assert.equal(state.cycle.pregnancy.lastKnownDate,'0417-06-25');
 assert.equal(state.cycleInfo.pregnancy.months,4);assert.equal(state.cycleInfo.pregnancy.lastKnown,true);
 api.selectCycleOwner('user');state=api.getState();assert.equal(state.cycle.pregnancy.lastKnownDate,'0417-06-25');
 assert.equal(state.cycleInfo.pregnancy.weeks,9);assert.equal(state.cycleInfo.pregnancy.days,6);assert.equal(state.cycleInfo.pregnancy.lastKnown,true);
 assert.equal(a.chatMetadata.ruchang.cycle.pregnancy.lastKnownDate,undefined);
 assert.doesNotMatch(injected.get('ruchang'),/当前剧情日期/);
 a.chat.push({mes:'赫炎历四百一十八年夏·丑时初刻',is_user:false});handlers.edited();state=api.getState();
 assert.match(state.storyDate,/^0418-07-\d{2}$/);assert.equal(state.dateEstimated,true);assert.equal(state.storyEraYear,'0418');assert.equal(state.cycle.pregnancy.lastKnownDate,null);
 assert.equal(state.cycleInfo.pregnancy.weeks,8);assert.equal(state.cycleInfo.pregnancy.days,3);assert.equal(state.cycleInfo.pregnancy.lastKnown,true);
 a.chat.pop();handlers.deleted();state=api.getState();assert.equal(state.storyDate,estimatedDate);assert.equal(state.cycle.pregnancy.lastKnownDate,'0417-06-25');
 assert.equal(state.cycleInfo.pregnancy.weeks,9);assert.equal(state.cycleInfo.pregnancy.days,6);
 a.chat[0].mes='<bbs_end>赫炎历四百一十七年夏·卯时</bbs_end>';handlers.edited();state=api.getState();
 assert.equal(state.cycle.pregnancy.lastKnownDate,null);assert.equal(state.cycleInfo.pregnancy.weeks,8);assert.equal(state.cycleInfo.pregnancy.days,3);
 active=b;handlers.chat();assert.equal(api.getState().cycleInfo?.pregnancy ?? null,null);
 active=a;handlers.chat();assert.equal(api.getState().cycle.pregnancy.lastKnownDate,null);assert.equal(memoryReads,0);
 api.selectCycleOwner('character');api.endPregnancy();assert.equal(api.getState().cycleInfo?.pregnancy ?? null,null);
 api.selectCycleOwner('user');assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 // An undated opening gains a stable filled day: same-era time shifts advance it,
 // while an unrelated year or era keeps the last trusted pregnancy age.
 const h=mk('historical');h.chat[0].mes='赫炎历四百一十七年夏。你怀孕八周三天。';active=h;handlers.chat();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});
 state=api.getState();assert.match(state.storyDate,/^0417-07-\d{2}$/);assert.equal(state.dateEstimated,true);assert.equal(state.cycleInfo.pregnancy.weeks,8);
 assert.notEqual(state.cycle.pregnancy.story.historical,true);assert.match(state.preview,/8周3天/);
 h.chat.push({mes:'赫炎历四百一十七年夏。我们坐在窗边。',is_user:false});handlers.edited();
 state=api.getState();assert.notEqual(state.cycle.pregnancy.story.historical,true);assert.match(state.preview,/8周3天/);
 for(const moved of ['赫炎历四百一十七年秋。','赫炎历四百一十八年夏。','次日，花香飘进窗。']) {
  h.chat[1].mes=moved;handlers.edited();state=api.getState();
  assert.equal(state.dateEstimated,true,moved);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true,moved);
  const elapsed=Math.round((Date.parse(state.storyDate+'T00:00:00Z')-Date.parse(state.cycle.pregnancy.story.date+'T00:00:00Z'))/86400000),total=59+elapsed;
  assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[Math.floor(total/7),total%7],moved);
  assert.match(state.preview,new RegExp(`${Math.floor(total/7)}周${total%7}天`),moved);
 }
 for(const moved of ['苍天历四百一十七年夏。']) {
  h.chat[1].mes=moved;handlers.edited();state=api.getState();
  assert.equal(state.dateEstimated,true,moved);assert.equal(state.cycleInfo.pregnancy.lastKnown,true,moved);
  assert.equal(state.cycleInfo.pregnancy.weeks,8,moved);assert.equal(state.cycleInfo.pregnancy.days,3,moved);
  assert.match(state.preview,/已怀孕/,moved);assert.doesNotMatch(state.preview,/8周3天/,moved);
 }
 h.chat.push({mes:'你怀孕九周。',is_user:false});handlers.edited();state=api.getState();
 assert.notEqual(state.cycle.pregnancy.story.historical,true);assert.equal(state.cycleInfo.pregnancy.weeks,9);assert.match(state.preview,/9周0天/);
});
