import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {detectStoryPregnancy} from '../pregnancy-story.js';
import {pregnancyOpportunityOwner} from '../pregnancy.js';
import {expectedLines,checkAssembled} from '../request-check.js';
import {characterProfileData,characterCycleData} from '../storage.js';

const names={user:'小甲',character:'乙蓝'};
test('明确孕情分别读取各自孕龄，并拒绝含糊与名字冲突',()=>{
 const chat=[{mes:'2026-01-10。乙蓝怀孕四个月，小甲怀孕两个月。',is_user:false}];
 const dates=['2026-01-10'];
 assert.equal(detectStoryPregnancy(chat,dates,'chat','u',names,[],[],'user').months,2);
 assert.equal(detectStoryPregnancy(chat,dates,'chat','c',names,[],[],'character').months,4);
 assert.equal(detectStoryPregnancy([{mes:'她怀孕四个月。'}],dates,'chat','c',names,[],[],'character'),null);
 assert.equal(detectStoryPregnancy([{mes:'你怀孕四个月。',is_user:false}],dates,'chat','c',names,[],[],'character'),null);
 assert.equal(detectStoryPregnancy([{mes:'乙蓝怀孕四个月。'}],dates,'chat','c',{user:'乙',character:'乙蓝'},[],[],'character'),null);
 const ended=[...chat,{mes:'乙蓝已经生下了宝宝。'}];
 assert.equal(detectStoryPregnancy(ended,[...dates,'2026-02-01'],'chat','c',names,[],[],'character'),null);
 const special={user:'小圆',character:'A+B[1]'};
 assert.ok(detectStoryPregnancy([{mes:'A+B[1]怀孕四个月。'}],dates,'chat','c',special,[],[],'character'));
});

test('角色孕情只在明确当前结束时清除，逗号不截断假设语境',()=>{
 const get=messages=>detectStoryPregnancy(messages,messages.map(()=> '2026-01-10'),'chat','c',names,[],[],'character');
 const initial={mes:'乙蓝怀孕四个月。',is_user:false};
 for(const text of [
  '等到乙蓝生下了孩子，我们再搬家。','等乙蓝生下了孩子，我们再搬家。','乙蓝尚未生下孩子。',
  '听说乙蓝生下了孩子。','回忆里乙蓝生下了孩子。','明天乙蓝生下了孩子。',
  '如果明天，乙蓝生下了孩子。','乙蓝没有生下孩子。','乙蓝的朋友生下了孩子。','小乙蓝生下了孩子。'
 ]) assert.equal(get([initial,{mes:text,is_user:false}])?.months,4,text);
 for(const text of ['乙蓝已经生下了孩子。','乙蓝刚刚生下了孩子。','乙蓝流产了。','乙蓝没有怀孕。'])
  assert.equal(get([initial,{mes:text,is_user:false}]),null,text);
 for(const text of ['如果明天，乙蓝怀孕四个月。','假如，乙蓝怀孕四个月。','回忆里，乙蓝怀孕四个月。'])
  assert.equal(get([{mes:text,is_user:false}]),null,text);
 const conditional={mes:'如果明天，乙蓝怀孕四个月，小甲怀孕两个月。',is_user:false};
 assert.equal(get([conditional]),null);
 assert.equal(detectStoryPregnancy([conditional],['2026-01-10'],'chat','u',names,[],[],'user'),null);
 assert.equal(get([{mes:'如果明天会下雨。乙蓝怀孕四个月。',is_user:false}])?.months,4);
});

test('特殊 avatar 键经 JSON 往返保持独立且不读取原型属性',()=>{
 const context={chatMetadata:{}};
 assert.equal(characterProfileData(context,'constructor'),null);
 characterCycleData(context,'__proto__',true).length=31;
 characterCycleData(context,'constructor',true).length=42;
 const restored={chatMetadata:JSON.parse(JSON.stringify(context.chatMetadata))};
 assert.equal(characterCycleData(restored,'__proto__').length,31);
 assert.equal(characterCycleData(restored,'constructor').length,42);
 characterCycleData(restored,'__proto__',true).length=29;
 assert.equal(characterCycleData(restored,'constructor').length,42);
 assert.equal(Object.prototype.length,undefined);
});

test('受孕机会只在同一句有明确接收者时归属',()=>{
 assert.equal(pregnancyOpportunityOwner({mes:'我们发生了性关系，射入乙蓝体内。'},names),'character');
 assert.equal(pregnancyOpportunityOwner({mes:'我们发生了性关系，射入小甲体内。'},names),'user');
 assert.equal(pregnancyOpportunityOwner({mes:'我们发生了性关系。乙蓝在房间里。'},names),null);
 assert.equal(pregnancyOpportunityOwner({mes:'我们发生了性关系，射入乙蓝体内。'}, {user:'乙',character:'乙蓝'}),'ambiguous');
});

test('核对发送内容需要包含两个实际周期片段',()=>{
 const state={settings:{enabled:true,injectEnabled:true,cycleEnabled:true},cycleProfiles:{user:{id:'user',available:true,cycle:{enabled:true,mode:'notice'}},character:{id:'character',available:true,cycle:{enabled:true,mode:'notice'}}}};
 const expected=expectedLines(state,(kind,mode,p)=>({actual:kind==='cycle' ? p.id+' line' : ''}));
 assert.equal(checkAssembled(expected,{prompt:[{role:'system',content:'user line\ncharacter line'}]},'openai').cycle,'present');
 assert.equal(checkAssembled(expected,{prompt:[{role:'system',content:'user line'}]},'openai').cycle,'missing');
});

test('宿主档案切换、登记、跨聊天与自动机会互不串写',async()=>{
 const handlers={},injected=new Map(),shared={};
 const mk=id=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙蓝',avatar:'card+[1].png'}],name1:'小甲',name2:'乙蓝',chat:[{mes:'2026-01-10。',is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt:(...args)=>injected.set(args[0],args)});
 const a=mk('a'),b=mk('b');let active=a;
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__profileHostApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__profileHostApi;
 assert.equal(api.getState().settings.advancedMode,false);
 assert.equal(api.getState().cycleProfiles.character.available,false);
 assert.throws(()=>api.selectCycleOwner('character'));
 api.updateSettings({advancedMode:true});
 const localScope=api.getState().cycleSchemeScope;assert.equal(api.getState().cycleSchemeShared,false);
 api.updateSettings({personaSharing:true});assert.equal(api.getState().cycleSchemeShared,true);assert.notEqual(api.getState().cycleSchemeScope,localScope);
 api.updateSettings({personaSharing:false});assert.equal(api.getState().cycleSchemeScope,localScope);
 api.selectCycleOwner('character');const characterScope=api.getState().cycleSchemeScope;
 api.updateSettings({personaSharing:true});assert.equal(api.getState().cycleOwner,'character');assert.equal(api.getState().cycleSchemeScope,characterScope);
 api.updateSettings({personaSharing:false});assert.equal(api.getState().cycleSchemeScope,characterScope);api.selectCycleOwner('user');
 api.updateCycle({anchorDate:'2026-01-01',pregnancy:{enabled:true,mode:'fixed',probability:1}});
 const previous=structuredClone(a.chatMetadata),prompt=injected.get('ruchang')[1];
 api.selectCycleOwner('character');
 assert.deepEqual(a.chatMetadata,previous);assert.equal(injected.get('ruchang')[1],prompt);
 assert.equal(api.getState().cycle.enabled,false);assert.equal(api.getState().cycleProfiles.character.name,'乙蓝');
 api.updateCycle({enabled:true,anchorDate:'2026-01-05',pregnancy:{enabled:true,mode:'fixed',probability:1}});
 const both=api.getState(),beforeViews=structuredClone(a.chatMetadata);
 const userLine=api.getPromptView('cycle','notice','user').actual,charLine=api.getPromptView('cycle','notice','character').actual;
 assert.ok(userLine && charLine);assert.ok(both.preview.includes(userLine));assert.ok(both.preview.includes(charLine));
 assert.equal(api.getState().cycleOwner,'character');assert.deepEqual(structuredClone(a.chatMetadata),beforeViews);
 assert.equal(api.getPromptView('cycle','notice').actual,charLine);
 api.selectCycleOwner('user');api.updateCycle({mode:'player'});
 const privateState=api.getState(),privateSnapshot=structuredClone(a.chatMetadata);
 assert.equal(api.getPromptView('cycle','player','user').actual,'');
 const onlyChar=api.getPromptView('cycle','notice','character').actual;
 assert.ok(onlyChar);assert.ok(privateState.preview.includes(onlyChar));
 assert.equal(api.getState().cycleOwner,'user');assert.deepEqual(structuredClone(a.chatMetadata),privateSnapshot);
 api.updateCycle({mode:'notice'});api.selectCycleOwner('character');
 api.registerPregnancy(8,3);assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 assert.equal(api.getState().cycleProfiles.user.cycle.pregnancy.registration,null);
 api.updateCycle({lactation:{enabled:true,startMonth:0}});assert.equal(api.getState().cycle.lactation.enabled,true);
 api.endPregnancy('birth');assert.equal(api.getState().cycle.lactation.postpartum,true);
 a.characters=[{avatar:'other.png'},a.characters[0]];a.characterId=1;handlers.chat();api.selectCycleOwner('character');
 assert.equal(api.getState().cycle.lactation.postpartum,true);assert.equal(api.getState().cycle.lactation.enabled,true);
 a.characters=[a.characters[1]];a.characterId=0;handlers.chat();api.selectCycleOwner('character');
 assert.equal(api.getState().cycle.lactation.postpartum,true);
 api.updateCycle({kind:'custom',specialProfiles:{custom:{anchorDate:'2026-01-10',stages:[{name:'阶段一',days:2,description:''}]}}});
 assert.equal(api.getState().cycle.postpartumPaused,false);
 api.updateCycle({specialProfiles:{custom:{stages:[{name:'阶段二',days:3,description:''}]}}});
 assert.equal(api.getState().cycle.specialProfiles.custom.anchorDate,'2026-01-10');
 api.selectCycleOwner('user');assert.equal(api.getState().cycle.anchorDate,'2026-01-01');
 // Both enabled: an ambiguous event must not create either attempt.
 const userAttempts=structuredClone(a.chatMetadata.ruchang.pregnancyAttempts ?? []);
 const charAttempts=structuredClone(a.chatMetadata.ruchang.characterCycleProfiles['card+[1].png'].pregnancyAttempts ?? []);
 a.chat.push({mes:'我们发生了性关系。',is_user:true});handlers.sent(1);
 assert.deepEqual(a.chatMetadata.ruchang.pregnancyAttempts ?? [],userAttempts);
 assert.deepEqual(a.chatMetadata.ruchang.characterCycleProfiles['card+[1].png'].pregnancyAttempts ?? [],charAttempts);
 active=b;handlers.chat();assert.equal(api.getState().cycleOwner,'user');assert.equal(api.getState().cycleProfiles.character.cycle.enabled,false);
 active=a;handlers.chat();assert.equal(api.getState().cycleOwner,'user');assert.equal(api.getState().cycleProfiles.character.cycle.lactation.postpartum,true);
 const solo=mk('solo');active=solo;handlers.chat();
 api.updateSettings({personaSharing:true});api.updateCycle({enabled:false});
 const sharedPlayer=structuredClone(shared.ruchang.personas.alice);
 api.selectCycleOwner('character');api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 solo.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'attempt'});handlers.sent(1);
 let charData=solo.chatMetadata.ruchang.characterCycleProfiles['card+[1].png'];
 assert.equal(charData.pregnancyAttempts.length,1);assert.equal(charData.pregnancyAttempts[0].conceived,true);
 assert.equal(api.getState().cycleInfo.pregnancy.weeks,2);assert.deepEqual(shared.ruchang.personas.alice,sharedPlayer);
 api.updateCycle({lactation:{enabled:true,startMonth:0}});
 solo.characters=[{avatar:'different.png'},solo.characters[0]];solo.characterId=1;handlers.chat();api.selectCycleOwner('character');
 assert.equal(api.getState().cycleInfo.pregnancy.weeks,2);assert.equal(api.getState().cycle.lactation.enabled,true);
 assert.deepEqual(shared.ruchang.personas.alice,sharedPlayer);
 assert.equal(solo.chatMetadata.ruchang.pregnancyAttempts,undefined);
 solo.chat[1].mes='今天天气晴朗。';handlers.edited(1);
 assert.equal(api.getState().cycleInfo.pregnancy,null);
 solo.chat[1].mes='我们发生了性关系。';handlers.edited(1);
 assert.equal(api.getState().cycleInfo.pregnancy.weeks,2);
 solo.chat.pop();handlers.deleted();assert.equal(api.getState().cycleInfo.pregnancy,null);
 assert.deepEqual(shared.ruchang.personas.alice,sharedPlayer);
 solo.chat.push({mes:'乙蓝怀孕四个月。',is_user:false,send_date:'story'});handlers.edited(1);
 assert.equal(api.getState().cycleInfo.pregnancy.months,4);
 const charPreview=api.getState().preview;api.selectCycleOwner('user');assert.equal(api.getState().preview,charPreview);
 api.selectCycleOwner('character');assert.equal(api.getState().preview,charPreview);
 api.endPregnancy();assert.equal(api.getState().cycleInfo.pregnancy,null);
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:false}});
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:true}});
 assert.equal(api.getState().cycleInfo.pregnancy,null);
 api.selectCycleOwner('user');api.selectCycleOwner('character');assert.equal(api.getState().cycleInfo.pregnancy,null);
 const toggle=mk('toggle');active=toggle;handlers.chat();
 api.updateSettings({advancedMode:true,personaSharing:false,weatherEnabled:false,timeEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-01-01',kind:'custom',specialProfiles:{custom:{anchorDate:'2026-01-05',stages:[{name:'自定义阶段',days:8,description:'只属于自定义'}]}},pregnancy:{enabled:true,mode:'fixed',probability:1}});
 const customId=api.saveCycleScheme('自定义方案');
 api.selectCycleOwner('character');api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancy(8,0);
 const characterBefore=structuredClone(toggle.chatMetadata.ruchang.characterCycleProfiles);
 const customBefore=structuredClone(toggle.chatMetadata.ruchang.cycle.specialProfiles);
 api.updateSettings({advancedMode:false});
 let ordinary=api.getState();assert.equal(ordinary.cycleOwner,'user');assert.equal(ordinary.cycle.kind,'regular');
 assert.equal(ordinary.cycle.specialProfiles,undefined);assert.equal(ordinary.cycleProfiles.character.available,false);
 assert.equal(api.getPromptView('cycle','notice','character').actual,'');assert.throws(()=>api.selectCycleOwner('character'));
 assert.equal(ordinary.cycleSchemes.some(s=>s.id===customId),false);assert.throws(()=>api.applyCycleScheme(customId));
 assert.deepEqual(structuredClone(toggle.chatMetadata.ruchang.characterCycleProfiles),characterBefore);
 const regularId=api.saveCycleScheme('普通方案');
 const regularSnapshot=shared.ruchang.cycleSchemes.find(s=>s.id===regularId).snapshot;
 assert.equal(regularSnapshot.kind,'regular');assert.deepEqual(regularSnapshot.specialProfiles ?? {},{});
 api.updateCycle({kind:'regular',specialProfiles:{custom:{anchorDate:'2026-02-01'}},anchorDate:'2026-01-03'});
 assert.equal(toggle.chatMetadata.ruchang.cycle.kind,'custom');
 assert.deepEqual(toggle.chatMetadata.ruchang.cycle.specialProfiles,customBefore);
 api.applyCycleScheme(regularId);assert.equal(toggle.chatMetadata.ruchang.cycle.kind,'custom');
 assert.deepEqual(toggle.chatMetadata.ruchang.cycle.specialProfiles,customBefore);
 toggle.name2='小甲';toggle.characters[0].name='小甲';
 toggle.chat.push({mes:'我们发生了性关系，射入乙蓝体内。',is_user:true,send_date:'legacy'});handlers.sent(1);
 toggle.name2='乙蓝';toggle.characters[0].name='乙蓝';
 assert.ok(api.getState().cycleInfo.pregnancy);assert.deepEqual(structuredClone(toggle.chatMetadata.ruchang.characterCycleProfiles),characterBefore);
 api.updateSettings({advancedMode:true});assert.equal(api.getState().cycle.kind,'custom');
 assert.deepEqual(api.getState().cycle.specialProfiles,customBefore);assert.ok(api.getState().cycleSchemes.some(s=>s.id===customId));
 api.selectCycleOwner('character');assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 api.updateSettings({advancedMode:false});api.updateCycle({enabled:false});
 api.updateSettings({advancedMode:true});assert.equal(api.getState().cycleOwner,'user');assert.equal(api.getState().cycle.enabled,false);
 // Sharing first enabled in ordinary mode must not copy hidden custom settings.
 api.updateSettings({advancedMode:false});delete shared.ruchang.personas.alice;
 api.updateSettings({personaSharing:true});api.getState();
 assert.equal(shared.ruchang.personas.alice.kind,undefined);assert.equal(shared.ruchang.personas.alice.specialProfiles,undefined);
 api.updateSettings({personaSharing:false,advancedMode:true});assert.equal(api.getState().cycle.kind,'custom');
 active=b;handlers.chat();assert.equal(api.getState().cycleOwner,'user');assert.equal(api.getState().cycleProfiles.character.cycle.enabled,false);
 active=toggle;handlers.chat();assert.equal(api.getState().cycle.kind,'custom');assert.equal(api.getState().cycleOwner,'user');
 api.selectCycleOwner('character');assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 // Both people can have independent pregnancies; the host uses names, not gender.
 const duo=mk('duo');duo.name1='行舟';duo.name2='澄';duo.characters[0].name='澄';
 active=duo;handlers.chat();api.updateSettings({advancedMode:true,personaSharing:false,weatherEnabled:false,timeEnabled:false});
 api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancy(8,3);
 api.selectCycleOwner('character');api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancyMonths(4);
 let dual=api.getState();assert.equal(dual.cycleInfo.pregnancy.ageKind,'approximate');assert.equal(dual.cycleInfo.pregnancy.months,4);
 const dualPreview=dual.preview;assert.match(dualPreview,/玩家（行舟）：[^\n]*8周3天/);assert.match(dualPreview,/角色（澄）：[^\n]*约4个月/);
 assert.ok(dualPreview.includes(api.getPromptView('cycle','notice','user').actual));
 assert.ok(dualPreview.includes(api.getPromptView('cycle','notice','character').actual));
 api.selectCycleOwner('user');assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);assert.equal(api.getState().cycleInfo.pregnancy.days,3);
 assert.equal(api.getState().preview,dualPreview);
 api.setStoryDate('2026-02-10');dual=api.getState();assert.equal(dual.cycleInfo.pregnancy.weeks,12);assert.equal(dual.cycleInfo.pregnancy.days,6);
 api.selectCycleOwner('character');dual=api.getState();assert.equal(dual.cycleInfo.pregnancy.displayMonths,5);
 assert.match(dual.preview,/玩家（行舟）：[^\n]*12周6天/);assert.match(dual.preview,/角色（澄）：[^\n]*约5个月/);
 api.endPregnancy('birth');assert.equal(api.getState().cycle.lactation.postpartum,true);
 api.selectCycleOwner('user');assert.equal(api.getState().cycleInfo.pregnancy.weeks,12);assert.equal(api.getState().cycleInfo.pregnancy.days,6);
 // A regular cycle can coexist with the other person's pregnancy.
 api.selectCycleOwner('character');api.updateCycle({anchorDate:'2026-02-10'});
 assert.ok(api.getState().cycleInfo.phase);assert.equal(api.getState().cycleInfo.pregnancy,null);
 api.selectCycleOwner('user');assert.equal(api.getState().cycleInfo.pregnancy.weeks,12);
 api.updateCycle({mode:'player'});let privateUser=api.getState();
 assert.equal(api.getPromptView('cycle','player','user').actual,'');assert.doesNotMatch(privateUser.preview,/12周6天/);
 assert.ok(privateUser.preview.includes(api.getPromptView('cycle','notice','character').actual));
 api.updateCycle({mode:'notice'});api.selectCycleOwner('character');api.updateCycle({mode:'player'});
 const privateCharacter=api.getState();assert.equal(api.getPromptView('cycle','player','character').actual,'');
 assert.ok(privateCharacter.preview.includes(api.getPromptView('cycle','notice','user').actual));assert.doesNotMatch(privateCharacter.preview,/角色（澄）：/);
 // Both explicitly named story facts in the same sentence are attributed separately.
 const storyDuo=mk('story-duo');storyDuo.chat[0].mes='2026-01-10。乙蓝怀孕四个月，小甲怀孕两个月。';
 active=storyDuo;handlers.chat();api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});
 api.selectCycleOwner('character');api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 const storyState=api.getState();assert.equal(storyState.cycleProfiles.user.cycleInfo.pregnancy.months,2);
 assert.equal(storyState.cycleProfiles.character.cycleInfo.pregnancy.months,4);
 assert.match(storyState.preview,/玩家（小甲）：[^\n]*约2个月/);assert.match(storyState.preview,/角色（乙蓝）：[^\n]*约4个月/);
 active=a;a.groupId='group';handlers.chat();assert.equal(api.getState().cycleProfiles.character.available,false);assert.equal(api.getPromptView('cycle','notice','character').actual,'');assert.equal(api.getState().cycleOwner,'user');assert.throws(()=>api.selectCycleOwner('character'));
});
