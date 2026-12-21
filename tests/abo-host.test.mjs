import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('ABO 双档默认、独立事实、共享周期、方案与普通模式隔离',async()=>{
 const handlers={},shared={};
 const mk=id=>({chatId:id,characterId:0,groupId:null,characters:[{name:'阿澄',avatar:'card.png',description:'信息素：雪松'}],name1:'小舟',name2:'阿澄',personaDescription:'信息素：白茶',
  chat:[{mes:'2026-01-10。',is_user:false}],chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_EDITED:'edited',MESSAGE_DELETED:'deleted'},eventSource:{on:(k,fn)=>handlers[k]=fn},
  saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){}});
 const a=mk('a'),b=mk('b');let active=a;
 const header='<ztl><time>\n|日期|时间|联系人|\n<message>消息</message><schedule>\n|任务1|任务2|任务3|任务4|\n<health>\n|易感期|发情期|当前情绪|\n<music>\n|音乐|歌手|歌词|\n<notes>\n|备注1|备注2|\n</ztl>';
 a.characters[0].data={character_book:{entries:[{content:header}]}};
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__aboHostApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.24'`,`'${new URL('../'+name+'?v=0.1.24',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__aboHostApi;
 assert.equal(api.getState().cycle.kind,'regular');assert.equal(api.getState().cycle.abo,undefined);
 api.updateSettings({advancedMode:true});let state=api.getState();
 assert.equal(state.cycleProfiles.user.cycle.abo.role,'omega');assert.equal(state.cycleProfiles.character.cycle.abo.role,'alpha');assert.equal(state.cycleProfiles.character.cycle.enabled,false);
 api.updateCycle({kind:'abo'});assert.equal(api.getState().cycle.abo.scent,'白茶');assert.equal(api.getState().cycle.abo.withPeriod,false);
 api.selectCycleOwner('character');api.updateCycle({enabled:true,kind:'abo'});assert.equal(api.getState().cycle.abo.scent,'雪松');
 api.updateCycle({abo:{role:'omega',scent:'薄荷'}});assert.equal(api.getState().cycle.abo.role,'omega');assert.equal(api.getState().cycle.abo.manual.scent,true);
 api.selectCycleOwner('user');api.updateCycle({abo:{role:'alpha',withPeriod:true,profiles:{alpha:{anchorDate:'2026-01-04',length:4,stages:[{name:'阶段甲',days:4,description:'状态甲',intensity:'轻'}]}}}});
 api.updateCycle({abo:{profiles:{omega:{anchorDate:'2026-01-05',length:3,stages:[{name:'阶段乙',days:3,description:'状态乙',intensity:'中'}]}}}});
 state=api.getState();assert.equal(state.cycle.abo.profiles.alpha.anchorDate,'2026-01-04');assert.equal(state.cycle.abo.profiles.omega.anchorDate,'2026-01-05');
 assert.equal(state.cycle.abo.withPeriod,true);assert.equal(state.cycle.abo.role,'alpha');assert.equal(state.cycleProfiles.character.cycle.abo.role,'omega');
 const live='<ztl><time>\n|2026-01-10|15:47|联系人|\n<message>信息</message><schedule>\n|任务1|任务2|任务3|任务4|\n<health>\n|3|4|平静|\n<music>\n|歌曲|歌手|歌词|\n<notes>\n|备注1|备注2|\n</ztl>';
 a.chat.push({mes:`旁白有疑问吗？\n${live}`,is_user:false});handlers.edited();state=api.getState();
 assert.equal(state.cycleProfiles.user.cycle.abo.inferredAnchorDate,'2026-01-13');
 assert.equal(state.cycleProfiles.character.cycle.abo.inferredAnchorDate,'2026-01-14');
 a.chat.pop();handlers.deleted();assert.equal(api.getState().cycle.abo.inferredAnchorDate,null);
 // A scheme saved from an automatic scent must not carry it to another card.
 const automaticScheme=api.saveCycleScheme('自动气味方案');
 assert.equal(Object.hasOwn(shared.ruchang.cycleSchemes.find(x=>x.id===automaticScheme).snapshot.abo,'scent'),false);
 b.characters[0].description='信息素：乌龙';active=b;handlers.chat();api.selectCycleOwner('character');api.updateCycle({enabled:true,kind:'abo'});
 assert.equal(api.getState().cycle.abo.scent,'乌龙');assert.equal(api.getState().cycle.abo.manual.scent,false);
 api.applyCycleScheme(automaticScheme);assert.equal(api.getState().cycle.abo.scent,'乌龙');assert.equal(api.getState().cycle.abo.manual.scent,false);
 active=a;handlers.chat();api.selectCycleOwner('character');assert.equal(api.getState().cycle.abo.scent,'薄荷');
 api.applyCycleScheme(automaticScheme);assert.equal(api.getState().cycle.abo.scent,'薄荷');assert.equal(api.getState().cycle.abo.manual.scent,true);
 api.updateCycle({abo:{role:'omega'}});api.selectCycleOwner('user');
 a.chat.push({mes:'小舟被临时标记。阿澄服用了抑制剂，持续3天。',is_user:false});handlers.edited();
 assert.equal(api.getState().cycle.abo.mark,'temporary');assert.deepEqual(api.getState().cycleProfiles.character.cycle.abo.suppressant,{date:'2026-01-10',days:3});
 api.updateCycle({abo:{scent:'自填香气',mark:'permanent',suppressant:{date:'2026-01-10',days:2}}});
 assert.deepEqual(api.getState().cycle.abo.manual,{scent:true,mark:true,suppressant:true});
 assert.equal(a.chatMetadata.ruchang.cycle.abo.mark,undefined);assert.equal(a.chatMetadata.ruchang.cycle.abo.suppressant,undefined);
 api.updateSettings({personaSharing:true});assert.equal(api.getState().cycle.abo.mark,'permanent');
 assert.equal(shared.ruchang.personas.alice.abo.mark,undefined);assert.equal(shared.ruchang.personas.alice.abo.suppressant,undefined);
 const scheme=api.saveCycleScheme('ABO 偏好'),snapshot=shared.ruchang.cycleSchemes.find(x=>x.id===scheme).snapshot;
 assert.equal(snapshot.kind,'abo');assert.equal(snapshot.abo.role,'alpha');assert.equal(snapshot.abo.scent,'自填香气');
 assert.doesNotMatch(JSON.stringify(snapshot.abo),/2026-01-04|2026-01-05|2026-01-10|suppressant|mark|inferredAnchorDate|manual/);
 active=b;handlers.chat();state=api.getState();assert.equal(state.cycle.abo.role,'alpha');assert.equal(state.cycle.abo.scent,'自填香气');
 assert.equal(state.cycle.abo.mark,'none');assert.equal(state.cycle.abo.suppressant,null);assert.equal(state.cycle.abo.profiles.alpha.anchorDate,'2026-01-04');
 api.updateCycle({abo:{mark:'temporary',suppressant:null}});api.applyCycleScheme(scheme);
 assert.equal(api.getState().cycle.abo.mark,'temporary');assert.equal(api.getState().cycle.abo.suppressant,null);assert.equal(api.getState().cycle.abo.profiles.alpha.anchorDate,'2026-01-04');
 active=a;handlers.chat();assert.equal(api.getState().cycle.abo.mark,'permanent');
 api.updateCycle({abo:{mark:'auto',suppressant:'auto',scent:'auto'}});state=api.getState();
 assert.equal(state.cycle.abo.mark,'temporary');assert.equal(state.cycle.abo.suppressant,null);assert.equal(state.cycle.abo.scent,'白茶');
 assert.deepEqual(state.cycle.abo.manual,{scent:false,mark:false,suppressant:false});
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);assert.equal(api.getState().cycleInfo.pregnancy.weeks,8);
 api.endPregnancy('birth');assert.equal(api.getState().cycle.postpartumPaused,true);
 api.updateCycle({abo:{profiles:{alpha:{anchorDate:'2026-01-04',length:4,stages:[{name:'阶段甲',days:4,description:'修改状态',intensity:'轻'}]}}}});
 assert.equal(api.getState().cycle.postpartumPaused,true);
 api.updateCycle({abo:{profiles:{alpha:{anchorDate:'2026-01-10'}}}});assert.equal(api.getState().cycle.postpartumPaused,false);
 const saved=structuredClone(shared.ruchang.personas.alice.abo);api.updateSettings({advancedMode:false});
 assert.equal(api.getState().cycle.abo,undefined);assert.equal(api.getState().cycleSchemes.some(x=>x.id===scheme),false);
 assert.throws(()=>api.applyCycleScheme(scheme));api.updateCycle({kind:'abo',abo:{role:'beta',scent:'覆盖'}});
 assert.deepEqual(shared.ruchang.personas.alice.abo,saved);api.updateSettings({advancedMode:true});assert.equal(api.getState().cycle.abo.role,'alpha');
 // Card rules and current story are projections, never copied into storage.
 const inferred=mk('card-source');inferred.personaDescription='ABO身份：Alpha\n信息素：白茶';
 inferred.characters[0].description='ABO身份：Omega\n信息素：雪松';
 inferred.characters[0].data={character_book:{entries:[{content:'易感期：每40天一次，持续7天\n发情期：约每月一次，持续3-7天'}]}};
 inferred.chat.push({mes:'你是Omega。你今天进入发情期。',is_user:false});active=inferred;handlers.chat();api.updateSettings({personaSharing:false,advancedMode:true});api.updateCycle({kind:'abo'});
 state=api.getState();assert.equal(state.cycle.abo.role,'omega');assert.equal(state.cycle.abo.roleManual,false);
 assert.deepEqual(state.cycle.abo.autoRules.omega,{length:30,minDays:3,maxDays:7});
 assert.equal(state.cycle.abo.storyPhase.state,'active');assert.equal(state.cycle.abo.scent,'白茶');
 assert.equal(inferred.chatMetadata.ruchang.cycle.abo?.role,undefined);assert.equal(inferred.chatMetadata.ruchang.cycle.abo?.autoRules,undefined);
 api.updateCycle({abo:{role:'beta'}});assert.equal(api.getState().cycle.abo.role,'beta');assert.equal(api.getState().cycle.abo.roleManual,true);
 api.updateCycle({abo:{role:'auto'}});assert.equal(api.getState().cycle.abo.role,'omega');assert.equal(api.getState().cycle.abo.roleManual,false);
 api.updateCycle({abo:{profiles:{alpha:{anchorDate:'2026-01-02',length:4,stages:[{name:'阶段',days:4,description:'状态',intensity:'轻'}]}}}});
 api.updateCycle({abo:{profiles:{alpha:{anchorDate:'2026-01-04'}}}});assert.equal(api.getState().cycle.abo.profiles.alpha.stages[0].days,4);
 api.updateCycle({abo:{profiles:{alpha:{stages:'auto'}}}});state=api.getState();assert.equal(state.cycle.abo.profiles.alpha.anchorDate,'2026-01-04');assert.equal(state.cycle.abo.profiles.alpha.stages,undefined);
 const cardScheme=api.saveCycleScheme('自动身份方案');assert.equal(Object.hasOwn(shared.ruchang.cycleSchemes.find(x=>x.id===cardScheme).snapshot.abo,'role'),false);
});
