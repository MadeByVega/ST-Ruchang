import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {historyMessageToken} from '../intimacy.js';

test('手动怀孕试算持久化在当前聊天且不污染共享周期',async()=>{
 const handlers={}, injected=new Map(), requests=[];
 const shared={};
 const mk=(id,chat)=>({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'丁紫棠',chat,chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_RECEIVED:'received',CHARACTER_MESSAGE_RENDERED:'rendered',GENERATION_ENDED:'ended',GENERATION_STARTED:'generating',GENERATE_AFTER_DATA:'data'},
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
 for(const name of ['cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.45-beta.5'`,`'${new URL('../'+name+'?v=0.1.45-beta.5',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__weatherApi;
 api.updateSettings({personaSharing:true});api.updateCycle({anchorDate:'2025-12-13',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}});
 // 0.1.41：不再由验孕棒记孕期；在月历上补记那天的亲密，按那天固定的数判一次，记在当前聊天
 assert.equal(api.tryPregnancy().reason,'no-record','the test only reads; nothing to read yet');
 api.addIntimacy('2025-12-26');assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2025-12-26');
 assert.equal(a.chatMetadata.ruchang.pregnancyAttempts[0].date,'2025-12-26');assert.equal(a.chatMetadata.ruchang.intimacyRecords[0].source,'manual');
 // Already saved by an earlier beta: show and delete it without judging again or touching the manual pregnancy.
 const oldHistory={chat:a.chatMetadata.ruchang.intimacyRecords[0].chat,persona:'alice',date:'2026-01-09',token:historyMessageToken(a.chat[0],0),source:'story'};
 a.chatMetadata.ruchang.intimacyRecords.push(oldHistory);
 const beforeRead=structuredClone(a.chatMetadata.ruchang.intimacyRecords),attempts=structuredClone(a.chatMetadata.ruchang.pregnancyAttempts);
 assert.ok(api.getState().intimacy.days['2026-01-09']);assert.deepEqual(a.chatMetadata.ruchang.intimacyRecords,beforeRead);
 assert.deepEqual(a.chatMetadata.ruchang.pregnancyAttempts,attempts);assert.equal(requests.length,0);
 assert.equal(api.removeIntimacy('2026-01-09'),true);assert.equal(api.getState().intimacy.days['2026-01-09'],undefined);
 assert.deepEqual(a.chatMetadata.ruchang.pregnancyAttempts,attempts);assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2025-12-26');
 assert.equal(a.chatMetadata.ruchang.pregnancyManual,undefined,'no test record any more');assert.equal(shared.ruchang.personas.alice.pregnancy.conceivedDate,null);
 active=b;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 const reopened=mk('a',structuredClone(a.chat));reopened.chatMetadata=structuredClone(a.chatMetadata);active=reopened;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2025-12-26');
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,conceivedDate:null}});assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0}});assert.equal(api.tryPregnancy({intimacy:true}).conceived,false);assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 api.registerPregnancy(8,3);assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);assert.equal(api.getState().cycleInfo.pregnancy.days,3);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);assert.equal(shared.ruchang.personas.alice.pregnancy.registration,undefined);
 const snapshot=structuredClone(reopened.chatMetadata);active=b;handlers.chat();assert.equal(api.getState().cycleInfo.pregnancy,null);
 active=reopened;handlers.chat();assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 api.setStoryDate('2026-02-18');assert.equal(api.getState().cycleInfo.pregnancy.stage,'middle');
 api.setStoryDate('2025-11-24');assert.equal(api.getState().cycleInfo,null);
 api.endPregnancy();api.setStoryDate('2026-01-10');assert.equal(api.getState().cycleInfo.pregnancy,null);
 const restored=mk('a',structuredClone(a.chat));restored.chatMetadata=snapshot;active=restored;handlers.chat();assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 const undated=mk('undated',[{mes:'没有日期。'}]);undated.chatMetadata.ruchang={dateMode:'manual',manualDate:null,manualSince:0};active=undated;handlers.chat();assert.equal(api.getState().storyDate,null);assert.equal(api.tryPregnancy({intimacy:true}).reason,'no-date');assert.equal(undated.chatMetadata.ruchang.pregnancyManual,undefined);
 assert.throws(()=>api.registerPregnancy(8,3),/剧情日期/);
 const lact=mk('lact',[{mes:'2026-03-01。'}]);active=lact;handlers.chat();
 assert.equal(api.getState().cycle.lactation.available,false);assert.throws(()=>api.updateCycle({lactation:{enabled:true}}));assert.throws(()=>api.endPregnancy('birth'));
 api.registerPregnancy(8,3);let pregnant=api.getState();assert.equal(pregnant.cycle.lactation.enabled,false);assert.ok(pregnant.preview.includes(pregnant.cycleInfo.pregnancy.baby));
 assert.equal(pregnant.cycleInfo.pregnancy.description,api.getState().cycleInfo.pregnancy.description);assert.ok(pregnant.preview.includes(pregnant.cycleInfo.pregnancy.description));
 api.updateCycle({lactation:{enabled:true,description:'自己的状态',startMonth:0}});assert.equal(api.getState().cycleInfo.lactation,'自己的状态');assert.equal((api.getState().preview.match(/自己的状态/g)||[]).length,1);
 assert.equal(shared.ruchang.personas.alice.lactation,undefined);api.registerPregnancy(9,0);assert.equal(api.getState().cycle.lactation.enabled,true);
 active=b;handlers.chat();assert.equal(api.getState().cycle.lactation.enabled,false);active=lact;handlers.chat();
 api.endPregnancy('birth');let post=api.getState();assert.equal(post.cycle.lactation.postpartum,true);assert.equal(post.cycleInfo.postpartum,true);assert.equal(post.cycleInfo.phase,null);assert.equal(post.cycleInfo.lactation,'自己的状态');
 assert.doesNotMatch(post.preview,/经期|卵泡|排卵|黄体/);assert.match(post.preview,/产后；泌乳：/);assert.equal((post.preview.match(/自己的状态/g)||[]).length,1);
 lact.chat.push({mes:'2026-03-02。你怀孕五个月。',is_user:false,send_date:'inferred'});handlers.received(1,'normal');assert.ok(api.getState().cycleInfo.pregnancy);assert.equal(api.getState().cycle.lactation.postpartum,false);
 api.updateCycle({lactation:{enabled:true,description:'另一段状态'}});assert.equal(api.getState().cycleInfo.lactation,'另一段状态');
 lact.chat.pop();handlers.deleted();assert.equal(api.getState().cycle.lactation.postpartum,true);assert.equal(api.getState().cycleInfo.lactation,'自己的状态');
 lact.chat.push({mes:'2026-03-02。你怀孕五个月。',is_user:false,send_date:'inferred'});handlers.received(1,'normal');assert.equal(api.getState().cycleInfo.lactation,'另一段状态');
 api.endPregnancy();assert.equal(api.getState().cycle.lactation.postpartum,true);assert.equal(api.getState().cycleInfo.lactation,'自己的状态');
 lact.chat.pop();handlers.deleted();
 api.updateCycle({mode:'player'});assert.doesNotMatch(api.getState().preview,/自己的状态/);api.updateCycle({mode:'notice'});
 api.updateSettings({enabled:false});assert.doesNotMatch(api.getState().preview,/自己的状态/);assert.equal(injected.get('ruchang')[1],'');api.updateSettings({enabled:true});
 assert.throws(()=>api.updateCycle({anchorDate:'2026-02-28'}));assert.equal(api.getState().cycleInfo.postpartum,true);
 api.updateCycle({anchorDate:'2026-03-02'});post=api.getState();assert.equal(post.cycleInfo.postpartum,false);assert.equal(post.cycle.lactation.postpartum,true);assert.equal(post.cycleInfo.lactation,'自己的状态');
 api.registerPregnancy(5,0);assert.equal(api.getState().cycle.lactation.enabled,false);assert.equal(api.getState().cycle.lactation.postpartum,false);
 api.endPregnancy('birth');assert.equal(api.getState().cycle.lactation.available,true);assert.equal(api.getState().cycle.lactation.enabled,false);assert.match(api.getState().preview,/产后/);assert.doesNotMatch(api.getState().preview,/泌乳/);
 api.updateCycle({mode:'player'});assert.doesNotMatch(api.getState().preview,/产后|泌乳/);
 api.updateCycle({mode:'custom',templates:{custom:''},customInstruction:''});assert.doesNotMatch(api.getState().preview,/产后|泌乳/);
 api.updateCycle({mode:'notice'});
 api.updateCycle({lactation:{enabled:true,description:''}});assert.ok(api.getState().cycleInfo.lactation);
 lact.chat[0].mes='没有明确日期。';api.setDateMode('auto');handlers.chat();assert.match(api.getState().storyDate,/^2000-/);assert.equal(api.getState().dateEstimated,true);assert.ok(api.getState().cycleInfo.lactation);assert.ok(api.getState().preview.includes(api.getState().cycleInfo.lactation));
 api.endPregnancy();assert.equal(api.getState().cycle.lactation.available,false);assert.doesNotMatch(api.getState().preview,/泌乳/);
 api.setStoryDate('2026-03-03');api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});
 lact.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'new-pregnancy'});handlers.sent(1);assert.ok(api.getState().cycleInfo.pregnancy);
 api.updateCycle({lactation:{enabled:true}});lact.chat.pop();handlers.deleted();assert.equal(api.getState().cycle.lactation.available,false);
 lact.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'new-pregnancy'});handlers.sent(1);assert.ok(api.getState().cycleInfo.pregnancy);assert.equal(api.getState().cycle.lactation.enabled,false);
 const fictional=mk('fictional',[{mes:'<bbs_start>岚星纪二百六十八年夏·申时四刻</bbs_start>\n<content><!-- draft: 占位内容 --></content>\n<bbs_end>岚星纪二百六十八年夏·酉时初刻</bbs_end>\n<mise-en-scene>\nNOW｜青芜殿内阁书房，岚星纪二百六十八年夏·酉时初刻，夜色初落\n</mise-en-scene>\n<GM变量>\n{"世界":{"日期":"岚星纪268-6-15"},"GM调度":{"暗线_更新":{}}}\n</GM变量>'}]);
 active=fictional;handlers.chat();let state=api.getState();assert.equal(state.storyDate,'0268-06-15');assert.match(state.storyDateLabel,/岚星纪/);assert.equal(state.storyTime,'酉时初刻');
 assert.doesNotMatch(state.preview,/0268-06-15/);
 api.setStoryDate('2026-01-10');assert.equal(api.getState().storyDateLabel,null);assert.equal(api.getState().storyDate,'2026-01-10');
 api.setDateMode('auto');assert.match(api.getState().storyDateLabel,/岚星纪/);
 fictional.chat[0].mes='<bbs_end>岚星纪二百六十八年夏·酉时初刻</bbs_end>';
 handlers.chat();state=api.getState();assert.equal(state.storyDate,'0268-07-10');assert.equal(state.dateEstimated,true);assert.equal(state.storyDateLabel,'岚星纪二百六十八年夏·七月十日');assert.equal(state.storyTime,'酉时初刻');
 fictional.chat[0].mes='NOW｜云汀·望月楼 21:45 晴 7℃';api.updateSettings({weatherPlace:true});handlers.chat();state=api.getState();
 assert.equal(state.storyTime,'21:45');assert.match(JSON.stringify(state.weather.people),/云汀/);assert.doesNotMatch(JSON.stringify(state.weather.people),/望月楼/);assert.doesNotMatch(state.preview,/望月楼/);assert.equal(requests.length,0);
 const oldShared={ruchang:{settings:{personaSharing:false},personas:{}}};
 const oldA=mk('old-a',[{mes:'2026-01-10。'}]),oldB=mk('old-b',[{mes:'2026-01-10。'}]);oldA.extensionSettings=oldShared;oldB.extensionSettings=oldShared;
 oldA.chatMetadata.ruchang={cycle:{seed:'old',enabled:true,pregnancy:{enabled:true,conceivedDate:'2026-01-01'}},events:[]};
 active=oldA;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-01-01');
 api.updateCycle({lactation:{enabled:true,description:'自定义状态',startMonth:0}});
 api.updateSettings({personaSharing:true});assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-01-01');assert.equal(api.getState().cycle.lactation.enabled,true);assert.equal(oldShared.ruchang.personas.alice.pregnancy.conceivedDate,null);
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,probability:0.4}});assert.equal(oldShared.ruchang.personas.alice.pregnancy.conceivedDate,null);
 active=oldB;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);assert.equal(api.getState().cycleInfo.pregnancy,null);
 oldShared.ruchang.personas.alice.pregnancy.conceivedDate='2025-12-01';assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,probability:0.2}});assert.equal(oldShared.ruchang.personas.alice.pregnancy.conceivedDate,'2025-12-01');
 active=oldA;handlers.chat();assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-01-01');assert.equal(api.getState().cycle.lactation.enabled,true);api.updateSettings({personaSharing:false});
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-01-01');assert.equal(oldA.chatMetadata.ruchang.cycle.pregnancy.conceivedDate,'2026-01-01');
 const story=mk('story',[{mes:'你坐在窗边，扶着腰。',is_user:false,send_date:'greeting'}]);story.extensionSettings={};
 story.chatMetadata.ruchang={dateMode:'manual',manualDate:null,manualSince:0,events:[],overrides:{},tombstones:[]};active=story;handlers.chat();
 api.updateSettings({timeEnabled:false,readMemoryPlugins:false});api.updateCycle({pregnancy:{enabled:true,mode:'phase',conceivedDate:null}});
 assert.equal(api.getState().storyDate,null);assert.equal(api.getState().cycleInfo?.pregnancy ?? null,null);
 story.chat.push({mes:'我坐下。',is_user:true,send_date:'user'});handlers.sent(1);
 story.chat.push({mes:'你怀有身孕。\n怀孕已经满四个月，需要多休息。',is_user:false,send_date:'reply'});handlers.received(2,'normal');
 assert.equal(api.getState().cycleInfo.pregnancy.ageKind,'approximate');assert.equal(api.getState().cycleInfo.pregnancy.months,4);assert.equal(api.getState().storyDate,null);
 assert.throws(()=>api.endPregnancy('birth'));api.updateCycle({lactation:{enabled:true,description:'自定'}});
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:false}});api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:true}});assert.equal(api.getState().cycle.lactation.enabled,true);
 api.setDateMode('auto');
 story.chat[2].mes+='\n2026-01-10。';handlers.rendered(2);await Promise.resolve();assert.equal(api.getState().storyDate,'2026-01-10');assert.equal(api.getState().cycleInfo.pregnancy.months,4);assert.equal(api.getPromptView('date','notice').actual,'');
 story.chat.push({mes:'2026-01-17。你怀孕满四个月。',is_user:false,send_date:'later'});handlers.received(3,'normal');assert.equal(api.getState().cycleInfo.pregnancy.elapsedDays,7);
 api.registerPregnancyMonths(4);assert.equal(api.getState().cycleInfo.pregnancy.ageKind,'approximate');assert.equal(api.getState().cycleInfo.pregnancy.dueDate,null);assert.equal(api.getState().cycle.lactation.enabled,true);
 api.setStoryDate('2026-03-19');assert.equal(api.getState().cycleInfo.pregnancy.displayMonths,6);api.setDateMode('auto');
 api.registerPregnancy(8,3);assert.equal(api.getState().cycleInfo.pregnancy.ageKind,'exact');assert.equal(api.getState().cycle.lactation.enabled,true);
 story.chat.push({mes:'2026-01-18。',is_user:true,send_date:'next'});handlers.sent(4);assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);assert.equal(api.getState().cycleInfo.pregnancy.days,4);
 api.endPregnancy();story.chat[2].mes+=' 你怀孕了。';handlers.rendered(2);await Promise.resolve();assert.equal(api.getState().cycleInfo.pregnancy,null);
 const uncertain=mk('uncertain',[{mes:'2026-01-10。你穿着宽松衣服，隐约隆起的肚子被遮住，他瞥向你尚不明显的腰腹。',is_user:false}]);uncertain.extensionSettings={};active=uncertain;handlers.chat();
 api.updateSettings({timeEnabled:false,readMemoryPlugins:false});api.updateCycle({pregnancy:{enabled:true,mode:'phase',conceivedDate:null}});
 assert.ok(api.getState().cycleInfo.phase);assert.equal(api.getState().cycleSharingSuppressed,true);assert.equal(api.getPromptView('cycle','notice').actual,'');
 handlers.generating('normal',{},false);assert.doesNotMatch(injected.get('ruchang')[1],/当前阶段|经期|卵泡|黄体|下次预计/);
 api.updateCycle({anchorDate:'2026-01-01'});assert.equal(api.getState().cycleSharingSuppressed,false);assert.ok(api.getPromptView('cycle','notice').actual);
});
