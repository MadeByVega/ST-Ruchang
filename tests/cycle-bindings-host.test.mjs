import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
async function host() {
 const handlers={},injected=new Map(),shared={};
 const mk=(id,avatar,date,extra={})=>({chatId:id,characterId:0,groupId:null,characters:[{name:avatar,avatar}],name1:'小甲',name2:avatar,chat:[{mes:`${date}。`,is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt:(...args)=>injected.set(args[0],args),...extra});
 const ctx={active:mk(null,'none.png','2026-01-01',{chatId:undefined,chat:[]})};
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bindingHostApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const persona=await import(PERSONA);
 const api=globalThis.__bindingHostApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,shared,persona,injected,handlers};
}

test('默认方案一次设置，普通卡自动跟随，起点按最近的 22 号固定不漂移',async()=>{
 const {api,mk,go,shared}=await host();
 assert.equal(api.getState().cycleDefault,null);
 api.setupDefaultCycle({cycleEnabled:true,mode:'regular',firstStartDay:22,length:32,periodLength:10,regularity:'regular',variationDays:7,pregnancyEnabled:true});
 assert.equal(shared.ruchang.settings.onboardingDone,true);
 assert.deepEqual(api.getState().cycleDefault,{mode:'regular',firstStartDay:22,length:32,periodLength:10,regularity:'regular',variationDays:7,pregnancyEnabled:true});
 const a=mk('a','a.png','2026-07-13');let s=go(a);
 assert.equal(s.cycleBinding.source,'default');assert.equal(s.cycle.length,32);assert.equal(s.cycle.periodLength,10);assert.equal(s.cycle.variationDays,7);assert.equal(s.cycle.pregnancy.enabled,true);
 assert.equal(s.cycle.initialAnchorDate,'2026-06-22');assert.equal(s.cycleInfo.nextPeriodDate,'2026-07-24');assert.equal(s.cycle.anchorDate,null);
 a.chat.push({mes:'2026-07-22。',is_user:false});s=go(a);
 assert.equal(s.cycle.initialAnchorDate,'2026-06-22');assert.equal(s.cycleInfo.nextPeriodDate,'2026-07-24');
 a.chat.push({mes:'2026-10-27。',is_user:false});s=go(a);assert.equal(s.cycle.initialAnchorDate,'2026-06-22');
 const c=mk('c','c.png','2026-10-27');s=go(c);assert.equal(s.cycle.initialAnchorDate,'2026-10-22');assert.equal(s.cycle.length,32);
 const era=mk('e','e.png','0218-11-03');s=go(era);assert.equal(s.cycle.initialAnchorDate,'0218-10-22');
 // a manual period date wins and only affects this chat
 go(a);api.updateCycle({anchorDate:'2026-10-01'});s=api.getState();assert.equal(s.cycle.anchorDate,'2026-10-01');
 s=go(c);assert.equal(s.cycle.anchorDate,null);assert.equal(s.cycle.initialAnchorDate,'2026-10-22');
 assert.equal(shared.ruchang.cycleSchemes.find(x=>x.name==='我的默认').snapshot.length,32);
 // no story date yet: nothing invalid is stored, start is fixed once a date appears
 const blank=mk('blank','b.png','剧情开始');s=go(blank);
 assert.equal(s.dateEstimated,true);assert.equal(blank.chatMetadata.ruchang.cycle.initialAnchor,undefined);
 blank.chat.push({mes:'2026-07-13。',is_user:false});s=go(blank);assert.equal(s.cycle.initialAnchorDate,'2026-06-22');assert.equal(blank.chatMetadata.ruchang.cycle.initialAnchor.date,'2026-06-22');
});

test('默认方案和显式编辑贯通 variationDays，宿主拒绝越界值',async()=>{
 const {api,mk,go,shared}=await host();
 api.setupDefaultCycle({cycleEnabled:true,mode:'regular',length:28,periodLength:5,regularity:'irregular',variationDays:6,pregnancyEnabled:false});
 const a=mk('variation','variation.png','2030-04-10');let s=go(a);
 assert.equal(s.cycle.regularity,'irregular');assert.equal(s.cycle.variationDays,6);assert.equal(s.cycleDefault.variationDays,6);
 api.updateCycle({variationDays:9});s=api.getState();assert.equal(s.cycle.variationDays,9);
 assert.equal(shared.ruchang.cycleSchemes.find(x=>x.id===s.cycleBinding.defaultId).snapshot.variationDays,9);
 assert.throws(()=>api.updateCycle({variationDays:0}),/1 到 10/);
 assert.throws(()=>api.updateCycle({variationDays:11}),/1 到 10/);
});

test('旧 occasional 在宿主状态中按规律显示但不回写存档',async()=>{
 const {api,mk,go}=await host(), old=mk('legacy','legacy.png','2030-04-10');
 old.chatMetadata.ruchang={cycle:{seed:'synthetic-legacy',regularity:'occasional',variationDays:7}};
 const s=go(old);
 assert.equal(s.cycle.regularity,'regular');assert.equal(s.cycle.variationDays,7);
 assert.equal(old.chatMetadata.ruchang.cycle.regularity,'occasional');
});

test('特殊卡专属方案优先，切卡自动切换模式，改默认只影响跟随者，删除后回到默认',async()=>{
 const {api,mk,go,shared}=await host();
 api.setupDefaultCycle({cycleEnabled:true,mode:'regular',firstStartDay:null,length:28,periodLength:5,pregnancyEnabled:false});
 const a=mk('a','a.png','2026-03-01'),b=mk('b','b.png','2026-03-01'),b2=mk('b2','b.png','2026-05-01'),c=mk('c','c.png','2026-03-01');
 go(b);
 const abo=api.saveCycleScheme('ABO 卡',undefined,'user');api.setCardCycleScheme(abo);
 api.updateSettings({aboMode:true});
 let s=api.getState();assert.equal(s.cycleBinding.source,'card');assert.equal(s.cycleBinding.cardName,'ABO 卡');assert.equal(s.settings.aboMode,true);assert.equal(s.cycle.kind,'abo');
 assert.equal(shared.ruchang.settings.aboMode,undefined);assert.equal(shared.ruchang.settings.advancedMode,undefined);
 const preg=api.saveCycleScheme('可怀孕',undefined,'user');
 s=go(c);assert.equal(s.cycleBinding.source,'default');assert.equal(s.settings.aboMode,false);assert.equal(s.cycle.kind,'regular');
 api.setCardCycleScheme(preg);api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:true}});
 assert.equal(shared.ruchang.cycleSchemes.find(x=>x.id===preg).snapshot.pregnancy.enabled,true);
 s=go(a);assert.equal(s.settings.aboMode,false);assert.equal(s.cycle.pregnancy.enabled,false);assert.equal(s.cycleBinding.source,'default');
 api.updateCycle({length:30});
 s=go(b2);assert.equal(s.cycleBinding.source,'card');assert.equal(s.settings.aboMode,true);assert.equal(s.cycle.length,28);
 s=go(c);assert.equal(s.cycle.length,28);assert.equal(s.cycle.pregnancy.enabled,true);
 const fresh=mk('d','d.png','2026-03-01');s=go(fresh);assert.equal(s.cycle.length,30);
 // a card whose list position changes keeps its binding
 const moved=mk('b3','b.png','2026-03-01',{characterId:1,characters:[{name:'other',avatar:'x.png'},{name:'b',avatar:'b.png'}]});
 s=go(moved);assert.equal(s.cycleBinding.source,'card');
 // same name, different card file: not bound
 const twin=mk('t','b-copy.png','2026-03-01',{characters:[{name:'b.png',avatar:'b-copy.png'}]});s=go(twin);assert.equal(s.cycleBinding.source,'default');
 const group=mk('g','a.png','2026-03-01',{groupId:'G'});s=go(group);assert.equal(s.cycleBinding.source,'default');assert.throws(()=>api.setCardCycleScheme(abo));
 go(b);api.setCardCycleScheme(null);s=api.getState();assert.equal(s.cycleBinding.source,'default');assert.equal(s.settings.aboMode,false);
 api.setCardCycleScheme(abo);assert.equal(api.getState().settings.aboMode,true);
 api.removeCycleScheme(abo);s=api.getState();assert.equal(s.cycleBinding.source,'default');assert.equal(s.settings.aboMode,false);
 assert.equal(Object.values(shared.ruchang.cycleBindings.cards).includes(abo),false);
});

test('专属卡在共享开启时也分开进度；跳过引导和旧用户不受影响；换人设也跟着同一套默认',async()=>{
 const {api,mk,go,shared,persona}=await host();
 const old=mk('old','a.png','2026-03-01');let s=go(old);
 assert.equal(s.cycleBinding.source,'none');assert.equal(s.cycle.length,28);
 api.updateCycle({length:33});
 api.updateSettings({onboardingDone:true});s=api.getState();assert.equal(s.cycle.length,33);assert.equal(shared.ruchang.cycleSchemes,undefined);
 // re-viewing the guide and saving keeps preferences that are not on the form
 api.updateCycle({phaseNames:{period:'月潮'}});
 api.setupDefaultCycle({cycleEnabled:true,length:33,periodLength:5});s=api.getState();assert.equal(s.cycle.phaseNames.period,'月潮');assert.equal(s.cycle.length,33);
 api.setupDefaultCycle({cycleEnabled:false});assert.equal(shared.ruchang.settings.cycleEnabled,false);assert.equal(api.getState().cycle.length,33);
 api.updateSettings({cycleEnabled:true,personaSharing:true});
 const x=mk('x','x.png','2026-03-01'),y=mk('y','y.png','2026-03-01');
 go(x);api.updateCycle({anchorDate:'2026-02-20'});
 s=go(y);assert.equal(s.cycle.anchorDate,'2026-02-20');
 const special=api.saveCycleScheme('专属',undefined,'user');api.setCardCycleScheme(special);s=api.getState();
 assert.equal(s.cycleSchemeShared,false);assert.equal(s.cycle.anchorDate,null);
 api.updateCycle({anchorDate:'2026-02-25'});s=go(x);assert.equal(s.cycle.anchorDate,'2026-02-20');
 // 0.1.38：“我的默认”只有一套，换了人设也跟着它
 persona.setAvatar('bob');s=go(x);assert.equal(s.cycleBinding.defaultName,'我的默认','another persona follows the same default');
 persona.setAvatar('alice');s=go(x);assert.equal(s.cycleBinding.defaultName,'我的默认');
});

test('不允许怀孕的方案不会关掉正在进行的孕期，模式改动存进当前方案',async()=>{
 const {api,mk,go,shared}=await host();
 api.setupDefaultCycle({cycleEnabled:true,length:28,periodLength:5,pregnancyEnabled:true});
 const a=mk('a','a.png','2026-03-01');go(a);
 api.registerPregnancy(8,0);let s=api.getState();assert.ok(s.cycleInfo?.pregnancy);
 const id=s.cycleBinding.defaultId;
 const b=mk('b','b.png','2026-03-01');go(b);api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:false}});
 assert.equal(shared.ruchang.cycleSchemes.find(x=>x.id===id).snapshot.pregnancy.enabled,false);
 s=go(a);assert.equal(s.cycle.pregnancy.enabled,true);assert.ok(s.cycleInfo?.pregnancy);
 api.updateCycle({length:29});assert.equal(shared.ruchang.cycleSchemes.find(x=>x.id===id).snapshot.pregnancy.enabled,false);
 api.updateSettings({advancedMode:true});
 assert.equal(shared.ruchang.cycleSchemes.find(x=>x.id===id).snapshot.mode,'advanced');assert.equal(shared.ruchang.settings.advancedMode,undefined);
 s=go(b);assert.equal(s.settings.advancedMode,true);assert.equal(s.cycle.length,29);
});
test('审核回归：套用或同步不允许怀孕的方案都不会藏掉正在进行的孕期，结束后才按方案关闭',async()=>{
 const {api,mk,go,shared}=await host();
 const a=mk('a','a.png','2026-03-01');go(a);
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:true}});
 api.saveCycleScheme('不怀孕',undefined,'user');
 api.registerPregnancy(8,0);assert.ok(api.getState().cycleInfo?.pregnancy);
 const off=shared.ruchang.cycleSchemes.find(x=>x.name==='不怀孕');off.snapshot.pregnancy.enabled=false;
 api.applyCycleScheme(off.id);let s=api.getState();
 assert.equal(s.cycle.pregnancy.enabled,true,'manual apply keeps an ongoing pregnancy');assert.ok(s.cycleInfo?.pregnancy);
 api.endPregnancy('cancel');s=api.getState();assert.equal(s.cycle.pregnancy.enabled,false,'pending off applies once it ended');
 // story pregnancy with a bound default that later disallows pregnancy
 api.setupDefaultCycle({cycleEnabled:true,pregnancyEnabled:true});
 const b=mk('b','b.png','2026-03-01');b.chat.push({mes:'小甲怀孕四个月了。',is_user:false});s=go(b);
 assert.ok(s.cycleInfo?.pregnancy,'story pregnancy shown');
 const c=mk('c','c.png','2026-03-01');go(c);api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:false}});
 s=go(b);assert.equal(s.cycle.pregnancy.enabled,true);assert.ok(s.cycleInfo?.pregnancy,'story pregnancy kept');
 b.chat.splice(1,1);s=go(b);assert.equal(s.cycle.pregnancy.enabled,false,'off once the story pregnancy is gone');
});

test('审核回归：ABO 默认方案开启人设共享、往返切换模式都不丢身份和月经设置',async()=>{
 const {api,mk,go,shared}=await host();
 api.setupDefaultCycle({cycleEnabled:true,mode:'abo'});
 const a=mk('a','a.png','2026-03-01');go(a);
 api.updateCycle({abo:{role:'alpha',withPeriod:true}});
 let s=api.getState();assert.equal(s.cycle.abo.role,'alpha');assert.equal(s.cycle.abo.withPeriod,true);
 api.updateSettings({personaSharing:true});s=api.getState();
 assert.equal(s.cycleSchemeShared,true);assert.equal(s.cycle.kind,'abo');assert.equal(s.cycle.abo.role,'alpha');assert.equal(s.cycle.abo.withPeriod,true);
 api.updateSettings({personaSharing:false});
 api.updateSettings({aboMode:false});s=api.getState();assert.equal(s.settings.aboMode,false);
 api.updateCycle({length:30});
 const b=mk('b','b.png','2026-03-01');go(b);api.updateSettings({aboMode:true});
 const id=api.getState().cycleBinding.defaultId,snap=shared.ruchang.cycleSchemes.find(x=>x.id===id).snapshot;
 assert.equal(snap.kind,'abo');assert.equal(snap.abo.role,'alpha');assert.equal(snap.abo.withPeriod,true);assert.equal(snap.length,30);
 s=api.getState();assert.equal(s.cycle.abo.role,'alpha');assert.equal(s.cycle.abo.withPeriod,true);
});
