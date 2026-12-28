import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('泌乳计划随孕龄生效、回退和出生，旧档与聊天人设隔离',async()=>{
 const handlers={},shared={},local=new Map();
 const mk=(id,text)=>({chatId:id,characterId:1,groupId:null,name1:'小满',name2:'阿舟',chat:[{mes:text,is_user:false}],chatMetadata:{},extensionSettings:shared,
  eventTypes:{CHAT_CHANGED:'chat',PERSONA_CHANGED:'persona'},eventSource:{on:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){}});
 const a=mk('a','2026-01-10。'),b=mk('b','2026-01-10。'),unknown=mk('unknown','你怀孕了。');let active=a;
 globalThis.localStorage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};globalThis.location={reload(){}};
 const personas='data:text/javascript,'+encodeURIComponent('export let user_avatar="alice"; export function setAvatar(value){user_avatar=value;}');
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${personas}'`)
  .replace("'/scripts/user.js'",`'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
  .replace("'/scripts/extensions.js'",`'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
  .replace("'/scripts/openai.js'",`'data:text/javascript,export%20const%20proxies%3D%5B%5D'`)
  .replace("'/script.js'",`'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
  .replace("'/scripts/group-chats.js'",`'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
  .replace(/'\.\/ui\.js\?v=[^']+'/,`'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__lactationTimingApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'`);
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js'])source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__lactationTimingApi,persona=await import(personas);
 api.updateSettings({personaSharing:true});api.updateCycle({pregnancy:{enabled:true,mode:'phase',conceivedDate:null}});api.registerPregnancy(15,6);
 assert.match(api.getState().preview,/孕期：15周6天/);assert.match(api.getPromptView('cycle','notice').actual,/孕期：15周6天/);
 api.updateCycle({discovery:'partner'});assert.equal(api.getState().discoveryPartnerName,'阿舟');assert.match(api.getState().preview,/阿舟留意到/);
 a.name2='合卡';assert.equal(api.getState().discoveryPartnerName,'角色');assert.match(api.getState().preview,/角色留意到/);a.name2='阿舟';
 a.characters=[];a.characters[1]={description:'主角：阿舟、青宁'};assert.equal(api.getState().discoveryPartnerName,'角色');delete a.characters;
 a.groupId=9;assert.equal(api.getState().discoveryPartnerName,'角色');a.groupId=null;assert.equal(api.getState().discoveryPartnerName,'阿舟');
 assert.equal(api.getState().cycle.lactation.startMonth,4);assert.equal(api.getState().cycle.lactation.enabled,false);
 api.updateCycle({lactation:{enabled:true,description:'自填状态'}});let state=api.getState();
 assert.equal(state.cycle.lactation.startMonth,4);assert.equal(state.cycle.lactation.enabled,true);assert.equal(state.cycle.lactation.active,false);
 assert.equal(state.cycleInfo.lactation,'');assert.doesNotMatch(state.preview,/自填状态/);
 api.setStoryDate('2026-01-11');assert.equal(api.getState().cycle.lactation.active,true);assert.match(api.getState().preview,/自填状态/);
 api.setStoryDate('2026-01-10');assert.equal(api.getState().cycle.lactation.active,false);
 api.updateCycle({lactation:{startMonth:3}});assert.equal(api.getState().cycle.lactation.active,true);assert.equal(api.getState().cycle.lactation.description,'自填状态');
 api.updateCycle({lactation:{startMonth:4}});assert.equal(api.getState().cycle.lactation.active,false);assert.throws(()=>api.updateCycle({lactation:{startMonth:11}}));
 const scopeA=api.getState().cycleSchemeScope;api.updateSettings({weatherEnabled:false});assert.equal(api.getState().cycleSchemeScope,scopeA);api.updateSettings({weatherEnabled:true});
 active=b;handlers.chat();assert.equal(api.getState().cycle.lactation.enabled,false);assert.notEqual(api.getState().cycleSchemeScope,scopeA);active=a;handlers.chat();assert.equal(api.getState().cycleSchemeScope,scopeA);
 persona.setAvatar('bob');handlers.persona();assert.equal(api.getState().cycle.lactation.enabled,false);assert.notEqual(api.getState().cycleSchemeScope,scopeA);persona.setAvatar('alice');handlers.persona();assert.equal(api.getState().cycle.lactation.startMonth,4);assert.equal(api.getState().cycleSchemeScope,scopeA);
 const saved=a.chatMetadata.ruchang.lactationStates[0];delete saved.startMonth;state=api.getState();assert.equal(state.cycle.lactation.startMonth,0);assert.equal(state.cycle.lactation.active,true);
 api.updateCycle({lactation:{description:'旧档文字'}});assert.equal(api.getState().cycle.lactation.startMonth,0);
 active=unknown;handlers.chat();assert.equal(api.getState().cycleInfo.pregnancy.ageKind,'unknown');
 api.updateCycle({lactation:{enabled:true}});assert.equal(api.getState().cycle.lactation.startMonth,4);assert.equal(api.getState().cycle.lactation.active,false);
 api.updateCycle({lactation:{startMonth:0}});assert.equal(api.getState().cycle.lactation.active,true);
 api.updateCycle({lactation:{startMonth:10}});api.setStoryDate('2026-01-10');api.endPregnancy('birth');assert.equal(api.getState().cycle.lactation.postpartum,true);assert.equal(api.getState().cycle.lactation.active,true);
 api.endPregnancy();assert.equal(api.getState().cycle.lactation.available,false);
 active=a;handlers.chat();api.updateCycle({mode:'player',length:29});api.updateCycle({lactation:{startMonth:6}});
 const id=api.saveCycleScheme('  我的方案  ');assert.deepEqual(api.getState().cycleSchemes,[{id,name:'我的方案'}]);assert.equal(api.getState().cycleSchemeShared,true);
 assert.throws(()=>api.saveCycleScheme('我的方案'),/已有同名方案/);assert.throws(()=>api.saveCycleScheme(''),/请先填写方案名称/);assert.throws(()=>api.saveCycleScheme('字'.repeat(41)),/最多 40/);assert.throws(()=>api.saveCycleScheme('另一个','missing'),/找不到这个方案/);
 const stored=JSON.stringify(shared.ruchang.cycleSchemes);assert.doesNotMatch(stored,/2026-01-10|阿舟|自填状态|旧档文字|registration|conceivedDate/);
 api.updateCycle({length:33,lactation:{startMonth:0}});assert.equal(api.getState().cycle.lactation.active,true);
 api.applyCycleScheme(id);state=api.getState();assert.equal(state.cycle.length,29);assert.equal(state.cycle.mode,'player');assert.equal(state.cycle.lactation.startMonth,0);assert.equal(state.cycle.lactation.nextStartMonth,6);assert.equal(state.cycle.lactation.active,true);
 api.updateCycle({lactation:{enabled:false}});api.updateCycle({lactation:{enabled:true}});assert.equal(api.getState().cycle.lactation.startMonth,6);assert.equal(api.getState().cycle.lactation.active,false);
 active=b;handlers.chat();assert.equal(api.getState().cycle.length,29);assert.equal(api.getState().cycle.lactation.startMonth,4);
 api.applyCycleScheme(id);assert.equal(api.getState().cycle.lactation.available,false);assert.equal(api.getState().cycle.lactation.startMonth,6);
 api.registerPregnancy(15,6);api.updateCycle({lactation:{enabled:true}});assert.equal(api.getState().cycle.lactation.startMonth,6);assert.equal(api.getState().cycle.lactation.active,false);
 active=a;handlers.chat();assert.equal(api.saveCycleScheme('我的方案',id),id);api.deleteCycleScheme(id);assert.deepEqual(api.getState().cycleSchemes,[]);assert.throws(()=>api.applyCycleScheme(id));
 const separate=mk('separate','2026-01-10。');separate.extensionSettings={};active=separate;handlers.chat();assert.deepEqual(api.getState().cycleSchemes,[]);
});
