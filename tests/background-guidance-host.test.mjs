import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('共同叙事提示仅在有发送项目时追加一次，保留原模板与隐私开关',async()=>{
 let sent='';const local=new Map(),ctx={chatId:'guidance',characterId:1,groupId:null,name1:'小满',name2:'阿舟',chat:[{mes:'2026-01-10。',is_user:false}],chatMetadata:{},extensionSettings:{},
  eventTypes:{},eventSource:{on(){}},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(_key,value){sent=value;}};
 globalThis.localStorage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
 globalThis.SillyTavern={getContext:()=>ctx};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};globalThis.location={reload(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
  .replace("'/scripts/user.js'",`'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
  .replace("'/scripts/extensions.js'",`'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
  .replace("'/scripts/openai.js'",`'data:text/javascript,export%20const%20proxies%3D%5B%5D'`)
  .replace("'/script.js'",`'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
  .replace("'/scripts/group-chats.js'",`'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__guidanceApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js'])source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);const api=globalThis.__guidanceApi;
 let state=api.getState();assert.ok(state.defaultBackgroundGuidance);assert.equal(state.backgroundGuidance,state.defaultBackgroundGuidance);
 assert.equal(state.backgroundGuidance.split('\n').length,3);
 assert.match(state.backgroundGuidance,/默认让它们安静存在/);
 assert.match(state.backgroundGuidance,/不复述数字、日期或原句/);
 assert.match(state.backgroundGuidance,/角色卡若规定状态栏，按原格式照常填写对应字段，正文无需重复。$/);
 assert.equal(state.preview,sent);assert.equal(state.preview.split(state.backgroundGuidance).length-1,1);assert.ok(state.preview.endsWith(state.backgroundGuidance));
 for(const kind of ['date','cycle','anniversaries','weather']) {const mode=kind==='date'?state.settings.dateMode:kind==='weather'?state.settings.weatherMode:kind==='cycle'?state.cycle.mode:state.settings.anniversaries.mode;const actual=api.getPromptView(kind,mode).actual;if(actual)assert.ok(state.preview.includes(actual));}
 api.updateSettings({backgroundGuidance:''});state=api.getState();assert.equal(state.backgroundGuidance,'');assert.equal(state.preview.includes(state.defaultBackgroundGuidance),false);
 api.updateSettings({backgroundGuidance:'自定义共同提示',dateTemplate:'日期自定：{内容}'});state=api.getState();assert.match(state.preview,/日期自定：2026-01-10/);assert.equal(state.backgroundGuidance,'自定义共同提示');assert.equal(state.preview.split('自定义共同提示').length-1,1);
 api.updateSettings({backgroundGuidance:''});state=api.getState();assert.equal(state.settings.backgroundGuidanceSaved,'自定义共同提示');assert.equal(state.backgroundGuidance,'');assert.doesNotMatch(state.preview,/自定义共同提示/);
 api.updateSettings({backgroundGuidance:state.settings.backgroundGuidanceSaved || null});assert.equal(api.getState().backgroundGuidance,'自定义共同提示');
 api.updateSettings({backgroundGuidance:null});state=api.getState();assert.equal(state.settings.backgroundGuidanceSaved,undefined);assert.equal(state.backgroundGuidance,state.defaultBackgroundGuidance);
 api.updateSettings({backgroundGuidance:''});state=api.getState();assert.equal(state.settings.backgroundGuidanceSaved,undefined);
 api.updateSettings({backgroundGuidance:state.settings.backgroundGuidanceSaved || null});assert.equal(api.getState().backgroundGuidance,api.getState().defaultBackgroundGuidance);
 // 只有一项时，“上方”也必须是这次实际发送的背景，同一段内先事实、再提示。
 api.updateSettings({timeEnabled:false,cycleEnabled:false,calendarEnabled:false,weatherEnabled:true,weatherInject:true,weatherMode:'notice'});
 state=api.getState();const sky=api.getPromptView('weather','notice').actual;
 assert.ok(sky);assert.equal(sent,`${sky}\n${state.defaultBackgroundGuidance}`);
 api.updateSettings({timeEnabled:false,cycleEnabled:false,calendarEnabled:false,weatherEnabled:false});state=api.getState();assert.equal(state.preview,'');assert.equal(state.backgroundGuidance,'');assert.equal(sent,'');
 api.updateSettings({timeEnabled:true,backgroundGuidance:null});state=api.getState();assert.equal(state.backgroundGuidance,state.defaultBackgroundGuidance);assert.ok(state.preview.includes('日期自定：2026-01-10'));
 api.updateSettings({enabled:false});assert.equal(api.getState().preview,'');assert.equal(api.getState().backgroundGuidance,'');assert.equal(sent,'');
});
