import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { withDirectMock } from './helpers/direct-mock.mjs';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22";
async function host() {
 const handlers={},shared={};let saves=0;
 const mk=id=>(withDirectMock({chatId:id,characterId:0,groupId:null,characters:[{name:'乙蓝',avatar:`${id}.png`}],name1:'小甲',name2:'乙蓝',chat:[{mes:'2026-03-10。',is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',generateRaw:async()=>'{"storyDate":null,"events":[]}',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){saves++;},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}}));
 const ctx={active:mk('none')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(s%2Cm%2Ct%2Cmsgs)%7Breturn%20%7Bchat_completion_source%3A(s%26%26s.chat_completion_source)%7C%7C%22openai%22%2Cmodel%3Am%7C%7C%22mock-model%22%2Cmessages%3Amsgs%2Cstream%3Atrue%7D%3B%7D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__resetApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__resetApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,shared,saves:()=>saves};
}

test('0.1.41-beta.3 恢复默认设置：只重置通用开关；智能识别和记忆插件关；关过的记录亲密不重开；连接、模型、模板、方案、模式、共享、梦境卡、引导、聊天数据都保留',async()=>{
 const {api,mk,go,shared}=await host();
 const a=mk('a');go(a);
 api.updateCycle({enabled:true,seed:'s',anchorDate:'2026-03-01',length:30,periodLength:6,pregnancy:{enabled:true,mode:'fixed',probability:0.4,intimacyWords:['一夜缠绵']}});
 api.saveEvent({title:'初遇',date:'2026-03-01',type:'first_meet'});
 api.setCardDream(true);
 api.updateSettings({barEnabled:false,storyCardEnabled:true,weatherEnabled:false,weatherIndoor:false,cardBirthday:false,timeEnabled:false,dateMode:'off',injectEnabled:false,
  smartEnabled:true,smartAutoEnabled:true,smartProfileId:'p1',smartModels:{p1:'m1'},smartThinkingLevel:'off',smartMaxTokens:3072,readMemoryPlugins:true,intimacyRecord:false,intimacyMarks:false,
  dateTemplate:'今天是{内容}。',weatherTemplate:'天候：{内容}',backgroundGuidance:'自己的提示',personaSharing:true,onboardingDone:true,
  anniversaries:{enabled:false,mode:'player',customInstruction:'',templates:{notice:'纪念：{内容}'}}});
 const chatBefore=JSON.stringify(a.chatMetadata);
 api.resetSettings();
 const g=shared.ruchang.settings,s=api.getState();
 for(const [k,v] of Object.entries({barEnabled:true,storyCardEnabled:false,weatherEnabled:true,weatherIndoor:true,cardBirthday:true,timeEnabled:true,dateMode:'notice',injectEnabled:true}))assert.equal(g[k],v,k);
 assert.deepEqual([g.smartEnabled,g.smartAutoEnabled,g.readMemoryPlugins],[false,false,false],'outgoing and memory reading back off');
 assert.equal(g.intimacyRecord,false,'a turned-off privacy record stays off');
 assert.equal(Object.hasOwn(g,'intimacyMarks'),false,'old marks setting dropped');
 assert.deepEqual([g.anniversaries.enabled,g.anniversaries.mode],[true,'notice']);
 assert.deepEqual(g.anniversaries.templates,{notice:'纪念：{内容}'},'anniversary templates kept');
 for(const [k,v] of Object.entries({smartProfileId:'p1',dateTemplate:'今天是{内容}。',weatherTemplate:'天候：{内容}',backgroundGuidance:'自己的提示',personaSharing:true,onboardingDone:true}))assert.equal(g[k],v,k+' kept');
 assert.deepEqual(g.smartModels,{p1:'m1'});
 assert.equal(g.smartThinkingLevel,'off','全局重置保留明确关闭的思考档位');
 assert.equal(g.smartMaxTokens,3072,'全局重置保留手填输出值');
 assert.deepEqual(g.intimacyDreamCards,['a.png'],'dream card rule kept');
 assert.equal(JSON.stringify(a.chatMetadata),chatBefore,'chat data untouched');
 assert.equal(s.cycle.length,30);assert.deepEqual(s.cycle.pregnancy.intimacyWords,['一夜缠绵']);
 assert.ok(s.events.some(e=>e.title==='初遇'));
 // 记录亲密原来开着：重置后仍是默认开
 api.updateSettings({intimacyRecord:true});api.resetSettings();assert.equal(shared.ruchang.settings.intimacyRecord,true);
});

test('0.1.41-beta.3 恢复默认后，重置前发出的智能识别请求回来也不保存',async()=>{
 const {api,mk,go}=await host();
 const a=mk('a');let done;a.generateRaw=()=>new Promise(r=>done=r);go(a);
 api.updateSettings({smartEnabled:true});
 const pending=api.recognizeOnce(); for(let i=0;i<8;i++)await Promise.resolve(); api.resetSettings();
 done('{"storyDate":"2030-01-01","events":[]}');
 await assert.rejects(pending,/设置已变化/);
 assert.equal(api.getState().storyDate,'2026-03-10');
 assert.equal(a.chatMetadata.ruchang.smart,undefined);
});
