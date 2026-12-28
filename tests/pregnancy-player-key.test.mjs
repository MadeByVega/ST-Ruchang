import test from 'node:test';

import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// 玩家孕期记录的聊天键：卡序号变化（前面插入一张卡）不应让孕龄消失，也不应让已结束的孕期复活。
// 合成虚构数据；不调用模型。
test('玩家孕期在卡序号变化后仍按同一聊天、同一人设读回；校准与结束不复活旧值；冲突不猜',async()=>{
 const handlers={},shared={};
 const card={name:'丁紫棠',avatar:'card.png'};
 const mk=(id,extra={})=>({chatId:id,characterId:0,groupId:null,characters:[card],name1:'小满',name2:'丁紫棠',chat:[{mes:'2026-01-10。',is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',MESSAGE_RECEIVED:'received'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},...extra});
 let active=mk('boot');
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__playerKeyApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__playerKeyApi;
 const open=c=>{active=c;handlers.chat();};
 // 同一聊天、同一人设、同一元数据：只在前面插入一张卡，characterId 0→1
 const shift=(c,n=1)=>{c.characters=[...Array.from({length:n},(_,i)=>({name:`路人${i}`,avatar:`other${i}.png`})),card];c.characterId=n;handlers.chat();};
 const unshift=c=>{c.characters=[card];c.characterId=0;handlers.chat();};
 const preg=()=>api.getState().cycleInfo?.pregnancy || null;
 const enable=()=>api.updateCycle({enabled:true,anchorDate:'2026-01-01',pregnancy:{enabled:true,mode:'fixed',probability:1}});

 // 1. 复现：新登记 12 周 3 天，前插一张卡后孕龄仍在；新记录绑定稳定的 avatar + chatId
 const fresh=mk('fresh');open(fresh);enable();
 api.registerPregnancy(12,3);assert.deepEqual([preg().weeks,preg().days],[12,3]);
 const stable=JSON.stringify(['user','fresh','card.png']);
 assert.deepEqual(fresh.chatMetadata.ruchang.pregnancyRegistrations.map(x=>x.chat),[stable]);
 shift(fresh);assert.deepEqual([preg()?.weeks,preg()?.days],[12,3],'reordered card keeps the registration');
 api.updateCycle({lactation:{enabled:true,startMonth:0}});assert.equal(api.getState().cycle.lactation.enabled,true);
 // 校准：替换同一条，不留旧值
 api.registerPregnancy(14,0);assert.deepEqual([preg().weeks,preg().days],[14,0]);
 assert.equal(fresh.chatMetadata.ruchang.pregnancyRegistrations.length,1);
 unshift(fresh);assert.deepEqual([preg().weeks,preg().days],[14,0],'calibration not reverted after moving back');
 assert.equal(api.getState().cycle.lactation.enabled,true,'lactation stays in the same scope');
 // 结束：重排后也不复活
 api.endPregnancy('cancel');assert.equal(preg(),null);
 shift(fresh,2);assert.equal(preg(),null,'ended pregnancy stays ended after reordering');
 unshift(fresh);assert.equal(preg(),null);

 // 2. 旧记录用含卡序号的旧键：原键精确命中优先；卡序号变了且只有一个旧键时兼容读回
 const legacyKey=JSON.stringify([null,0,'legacy']);
 const legacy=mk('legacy');legacy.chatMetadata={ruchang:{cycle:{enabled:true,anchorDate:'2026-01-01',pregnancy:{enabled:true,mode:'fixed',probability:1}},events:[],
  pregnancyRegistrations:[{chat:legacyKey,persona:'alice',date:'2026-01-10',days:87}],lactationPreferences:[{chat:legacyKey,persona:'alice',startMonth:0}]}};
 open(legacy);assert.deepEqual([preg().weeks,preg().days],[12,3]);
 shift(legacy);assert.deepEqual([preg()?.weeks,preg()?.days],[12,3],'unique old key read back after the card index changed');
 assert.equal(api.getState().cycle.lactation.startMonth,0,'lactation preference resolved with the same key');
 api.registerPregnancy(13,0);
 assert.deepEqual(legacy.chatMetadata.ruchang.pregnancyRegistrations.map(x=>[x.chat,x.days]),[[legacyKey,91]],'calibration replaces the old record, no second key');
 unshift(legacy);assert.deepEqual([preg().weeks,preg().days],[13,0]);
 shift(legacy,3);api.endPregnancy('cancel');assert.equal(preg(),null);
 unshift(legacy);assert.equal(preg(),null,'ended under the resolved key, not revived at the original index');
 assert.ok(legacy.chatMetadata.ruchang.pregnancyLegacySuppressed.every(x=>x.chat===legacyKey));

 // 3. 冲突不猜：两个不同旧序号都有记录，当前序号都不匹配时不读任何一个；原序号精确命中仍优先
 const conflict=mk('conflict');conflict.chatMetadata={ruchang:{cycle:{enabled:true,anchorDate:'2026-01-01',pregnancy:{enabled:true,mode:'fixed',probability:1}},events:[],
  pregnancyRegistrations:[{chat:JSON.stringify([null,0,'conflict']),persona:'alice',date:'2026-01-10',days:70},{chat:JSON.stringify([null,2,'conflict']),persona:'alice',date:'2026-01-10',days:140}]}};
 open(conflict);assert.equal(preg()?.weeks,10,'exact original key wins');
 shift(conflict);assert.equal(preg(),null,'ambiguous old keys are not guessed');
 shift(conflict,2);assert.equal(preg()?.weeks,20);

 // 4. 不跨聊天、人设、群聊：其他 chatId、其他人设或群聊键都不兼容读回
 const other=mk('other');other.chatMetadata={ruchang:{cycle:{enabled:true,anchorDate:'2026-01-01',pregnancy:{enabled:true,mode:'fixed',probability:1}},events:[],
  pregnancyRegistrations:[{chat:JSON.stringify([null,0,'another-chat']),persona:'alice',date:'2026-01-10',days:70},{chat:JSON.stringify([null,0,'other']),persona:'bob',date:'2026-01-10',days:70},
   {chat:JSON.stringify(['g1',0,'other']),persona:'alice',date:'2026-01-10',days:70}]}};
 open(other);shift(other);assert.equal(preg(),null,'no other chat, persona or group key is borrowed');
 const group=mk('grp',{groupId:'g1'});group.chatMetadata={ruchang:{cycle:{enabled:true,anchorDate:'2026-01-01',pregnancy:{enabled:true,mode:'fixed',probability:1}},events:[],
  pregnancyRegistrations:[{chat:JSON.stringify(['g1',0,'grp']),persona:'alice',date:'2026-01-10',days:70}]}};
 open(group);assert.equal(preg()?.weeks,10,'group chats keep the original key');
 group.characterId=1;handlers.chat();assert.equal(preg(),null,'group chats get no index compatibility');

 // 5. 自动机会（considerPregnancy）与读取用同一个键；剧情识别的已孕被结束后，重排也不再认回
 const auto=mk('auto');open(auto);enable();
 auto.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'attempt'});handlers.sent(1);
 assert.deepEqual(auto.chatMetadata.ruchang.pregnancyAttempts.map(x=>x.chat),[JSON.stringify(['user','auto','card.png'])]);
 assert.equal(preg()?.weeks,2);shift(auto);assert.equal(preg()?.weeks,2,'auto attempt read with the same key after reordering');
 const story=mk('story');story.chat=[{mes:'2026-01-10。你怀孕三个月了。',is_user:false}];open(story);enable();
 assert.equal(preg()?.ageKind,'approximate');
 api.endPregnancy('cancel');assert.equal(preg(),null);
 shift(story);assert.equal(preg(),null,'blocked story floor stays blocked after reordering');
 unshift(story);assert.equal(preg(),null);
});
