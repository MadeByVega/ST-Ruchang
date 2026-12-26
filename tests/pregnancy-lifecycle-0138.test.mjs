import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {addDays} from '../timeline.js';
import {pregnancyChance,isPregnancyOpportunity,buildInjection,intimacyOf,DEFAULT_INTIMACY_WORDS} from '../cycle.js';
import {pregnancyLossPlan,tryManualPregnancy} from '../pregnancy.js';
import {cycleSchemeSnapshot} from '../cycle-schemes.js';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
async function host() {
 const handlers={},shared={};
 const mk=(id,avatar,date)=>({chatId:id,characterId:0,groupId:null,characters:[{name:avatar,avatar}],name1:'小甲',name2:avatar,chat:[{mes:`${date}。`,is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
 const ctx={active:mk(null,'none.png','2026-01-01')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__lifeApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__lifeApi,persona=await import(PERSONA);
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 const day=(c,date)=>{c.chat.push({mes:`${date}。`,is_user:false});return go(c);};
 return {api,mk,go,day,shared,persona};
}
const regular={enabled:true,seed:'s',anchorDate:'2026-01-01',length:28,periodLength:5};

test('0.1.38 做了避孕措施：剧情自动判定和验孕棒都只按剩下的比例算；剧情里明写戴套就不算这次',()=>{
 const cycle={...regular,pregnancy:{enabled:true,mode:'phase',protection:true}};
 const c=pregnancyChance(cycle,'2026-01-14');
 assert.equal(c.phase,'ovulation');assert.ok(Math.abs(c.probability-0.03)<1e-9);assert.equal(c.protected,true);
 assert.ok(Math.abs(pregnancyChance({...cycle,pregnancy:{...cycle.pregnancy,protectedRate:0.5}},'2026-01-14').probability-0.15)<1e-9);
 assert.equal(pregnancyChance({...cycle,pregnancy:{...cycle.pregnancy,protectedRate:0}},'2026-01-14').probability,0);
 const sure={...regular,pregnancy:{enabled:true,mode:'fixed',probability:1,protection:true,protectedRate:0}};
 const r=tryManualPregnancy({},[{mes:'我们发生了性关系。',is_user:true,send_date:'a'}],'c','p',sure,{enabled:true,cycleEnabled:true},'2026-01-28');
 assert.equal(r.conceived,false,'0% after protection never conceives');
 for(const s of ['我们做了爱，他戴了套。','我们发生了性关系，用了套子。','我们做了爱，他射在了外面。','我们做了爱，他最后拔了出来。'])assert.equal(isPregnancyOpportunity(s),false,s);
 assert.equal(isPregnancyOpportunity('我们发生了关系，套套破了。'),true,'a broken condom still counts');
});

test('0.1.38 另加的亲密说法：在旁白里出现就算，对白和“如果”里的不算；方案带上这些设置',()=>{
 assert.equal(isPregnancyOpportunity('他们一夜缠绵。'),false);
 assert.equal(isPregnancyOpportunity('他们一夜缠绵。',['一夜缠绵']),true);
 assert.equal(isPregnancyOpportunity('“我们一夜缠绵吧。”',['一夜缠绵']),false,'dialogue');
 assert.equal(isPregnancyOpportunity('如果他们一夜缠绵。',['一夜缠绵']),false,'hypothetical');
 const snap=cycleSchemeSnapshot({pregnancy:{enabled:true,protection:true,protectedRate:0.2,intimacyWords:['一夜缠绵'],loss:{enabled:true,probability:0.3,text:'摔了一跤'}}});
 assert.deepEqual([snap.pregnancy.protection,snap.pregnancy.protectedRate,snap.pregnancy.intimacyWords,snap.pregnancy.loss],[true,0.2,['一夜缠绵'],{enabled:true,probability:0.3,text:'摔了一跤'}]);
 assert.equal(Object.hasOwn(cycleSchemeSnapshot({pregnancy:{enabled:true}}).pregnancy,'protection'),false,'old schemes stay untouched');
});

test('0.1.39 内置说法可以改：没改过用更宽的内置认法；改过就只认玩家的清单，删掉的内置说法不再算',()=>{
 assert.deepEqual(intimacyOf({}),{builtin:true,words:[]});
 assert.ok(DEFAULT_INTIMACY_WORDS.includes('我们做了爱'));
 const mine=intimacyOf({intimacyList:['一夜缠绵']});
 assert.deepEqual(mine,{builtin:false,words:['一夜缠绵']});
 assert.equal(isPregnancyOpportunity('我们做了爱。',mine.words,mine.builtin),false,'a removed built-in phrase no longer counts');
 assert.equal(isPregnancyOpportunity('他们一夜缠绵。',mine.words,mine.builtin),true);
 assert.equal(isPregnancyOpportunity('刚刚我和你做了爱。'),true,'untouched: the wider built-in reading still works');
 assert.deepEqual(intimacyOf({intimacyList:null,intimacyWords:['一夜缠绵']}),{builtin:true,words:['一夜缠绵']},'null means back to default');
 const r=tryManualPregnancy({},[{mes:'我们做了爱。',is_user:true,send_date:'a'}],'c','p',{...regular,pregnancy:{enabled:true,mode:'fixed',probability:1,intimacyList:['一夜缠绵']}},{enabled:true,cycleEnabled:true},'2026-01-28');
 assert.equal(r.reason,'no-record','0.1.41: the phrase is not on the list, so there is nothing recorded; the test no longer asks');
 assert.deepEqual(cycleSchemeSnapshot({pregnancy:{intimacyList:['一夜缠绵']}}).pregnancy.intimacyList,['一夜缠绵'],'schemes carry the list');
 assert.equal(cycleSchemeSnapshot({pregnancy:{intimacyList:null}}).pregnancy.intimacyList,null,'a scheme on the default clears a card that had its own list');
});

test('0.1.38 孕期意外：每一胎只判一次，日子落在孕 6 到 12 周且固定不变；关着或 0% 不安排；只按月登记的不安排',()=>{
 const info=(w,d)=>({pregnancy:{ageKind:'exact',weeks:w,days:d}});
 const on={seed:'s',pregnancy:{loss:{enabled:true,probability:1}}};
 const a=pregnancyLossPlan(on,info(5,0),'id-1','2026-03-01'),b=pregnancyLossPlan(on,info(6,3),'id-1','2026-03-11');
 assert.ok(a && a.date===b.date,'same day however late it is read');
 const gap=Math.round((Date.parse(a.date)-Date.parse('2026-03-01'))/864e5)+35;
 assert.ok(gap>=42 && gap<84,`gestation ${gap}`);
 assert.equal(pregnancyLossPlan({...on,pregnancy:{loss:{enabled:true,probability:0}}},info(5,0),'id-1','2026-03-01'),null);
 assert.equal(pregnancyLossPlan({...on,pregnancy:{loss:{enabled:false,probability:1}}},info(5,0),'id-1','2026-03-01'),null);
 assert.equal(pregnancyLossPlan(on,{pregnancy:{ageKind:'approximate',months:2}},'id-1','2026-03-01'),null);
 assert.equal(pregnancyLossPlan(on,info(20,0),'id-1','2026-03-01'),null,'past 12 weeks');
 let hits=0;for(let i=0;i<4000;i++)if(pregnancyLossPlan({seed:'x'+i,pregnancy:{loss:{enabled:true,probability:0.1}}},info(5,0),'id','2026-03-01'))hits++;
 assert.ok(Math.abs(hits/4000-0.1)<0.02,`rate ${hits/4000}`);
});

test('0.1.38 真实宿主：意外提前预告日子，到那天自动结束孕期、进入恢复期并告诉角色，3 周后周期自动恢复；撤销后不再发生',async()=>{
 const {api,mk,go,day}=await host();
 const a=mk('a','a.png','2026-03-01');let s=go(a);
 api.updateSettings({injectEnabled:true});
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2,loss:{enabled:true,probability:1,text:'摔了一跤'}}});
 api.registerPregnancy(5,0);s=api.getState();
 const plan=s.cycle.pregnancy.lossPlan;assert.ok(plan && plan.date>'2026-03-01','announced ahead');
 assert.ok(s.cycleInfo.pregnancy);
 assert.doesNotMatch(s.preview,/意外中止|摔了一跤/,'the character does not know yet');
 s=day(a,addDays(plan.date,-1));assert.ok(s.cycleInfo.pregnancy,'still pregnant the day before');
 s=day(a,plan.date);
 assert.equal(s.cycleInfo.pregnancy,null,'ended on the day');
 assert.equal(s.cycleInfo.phaseName,'恢复期');assert.equal(s.cycleInfo.loss,true);
 assert.match(s.preview,/近期孕期意外中止：摔了一跤；身体和情绪还在恢复/);
 assert.equal(s.cycle.lactation.available,false,'no lactation after a loss');
 s=day(a,addDays(plan.date,20));assert.equal(s.cycleInfo.phaseName,'恢复期');
 s=day(a,addDays(plan.date,21));
 assert.equal(s.cycleInfo.phase,'period','the cycle resumes three weeks later, starting a new round');assert.equal(s.cycleInfo.periodStart,addDays(plan.date,21));
 assert.doesNotMatch(s.preview,/意外中止/);
 // 撤销：第二个聊天里撤销后，到那天也不会发生
 const b=mk('b','b.png','2026-03-01');go(b);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2,loss:{enabled:true,probability:1}}});
 api.registerPregnancy(5,0);s=api.getState();const date=s.cycle.pregnancy.lossPlan.date;
 assert.equal(api.dismissPregnancyLoss(),true);s=api.getState();assert.equal(s.cycle.pregnancy.lossPlan,undefined);
 s=day(b,date);assert.ok(s.cycleInfo.pregnancy,'dismissed: still pregnant');
});

test('审核回归：改了孕期设置后再撤销，预告也会消失；预告过的意外在剧情一下跳过 12 周时照样发生',async()=>{
 const {api,mk,go,day}=await host();
 const a=mk('a','a.png','2026-03-01');go(a);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2,loss:{enabled:true,probability:1}}});
 api.registerPregnancy(5,0);let s=api.getState();assert.ok(s.cycle.pregnancy.lossPlan);
 // 界面改设置时会把整份孕期设置摊开回写
 api.updateCycle({pregnancy:{...s.cycle.pregnancy,protectedRate:0.2}});
 assert.equal(Object.hasOwn(a.chatMetadata.ruchang?.cycle?.pregnancy || {},'lossPlan'),false,'never saved');
 assert.equal(api.dismissPregnancyLoss(),true);s=api.getState();assert.equal(s.cycle.pregnancy.lossPlan,undefined,'gone after dismiss');
 api.updateCycle({pregnancy:{...s.cycle.pregnancy}});s=api.getState();assert.equal(s.cycle.pregnancy.lossPlan,undefined);
 const b=mk('b','b.png','2026-03-01');go(b);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2,loss:{enabled:true,probability:1}}});
 api.registerPregnancy(2,0);s=api.getState();const date=s.cycle.pregnancy.lossPlan.date;
 s=day(b,'2026-06-01');
 assert.equal(s.cycleInfo.pregnancy,null,'a big time skip still settles the announced day');
 assert.ok(s.cycleInfo.phase,'past the recovery: the cycle runs again');
 assert.ok(date<'2026-06-01');
 // 关掉意外开关：预告消失，到那天也不发生
 const d=mk('d','d.png','2026-03-01');go(d);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2,loss:{enabled:true,probability:1}}});
 api.registerPregnancy(5,0);s=api.getState();const when=s.cycle.pregnancy.lossPlan.date;
 api.updateCycle({pregnancy:{...s.cycle.pregnancy,loss:{enabled:false,probability:1}}});s=api.getState();
 assert.equal(s.cycle.pregnancy.lossPlan,undefined,'switch off hides it');
 s=day(d,when);assert.ok(s.cycleInfo.pregnancy,'switch off: still pregnant');
});

test('0.1.38 真实宿主：中途才打开意外开关、那天已经过去时不会突然补发；手动“意外失去了宝宝”立刻进入恢复期',async()=>{
 const {api,mk,go,day}=await host();
 const a=mk('a','a.png','2026-03-01');go(a);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2}});
 api.registerPregnancy(11,6);let s=day(a,'2026-03-01');
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,loss:{enabled:true,probability:1}}});s=api.getState();
 assert.ok(s.cycleInfo.pregnancy,'a day already past is never sprung on the player');
 s=day(a,'2026-03-20');assert.ok(s.cycleInfo.pregnancy);
 api.endPregnancy('loss');s=api.getState();
 assert.equal(s.cycleInfo.pregnancy,null);assert.equal(s.cycleInfo.phaseName,'恢复期');
 assert.match(s.preview,/近期孕期意外中止：身体突然不适，送医后没能保住孩子/);
});

test('0.1.38 真实宿主：宝宝出生后不填新经期，6 周后周期自动恢复；填了新经期照旧优先',async()=>{
 const {api,mk,go,day}=await host();
 const a=mk('a','a.png','2026-03-01');go(a);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2}});
 api.registerPregnancy(39,0);api.endPregnancy('birth');let s=api.getState();
 assert.equal(s.cycleInfo.phaseName,'产后');
 s=day(a,'2026-04-11');assert.equal(s.cycleInfo.phaseName,'产后','five weeks: still postpartum');
 s=day(a,'2026-04-12');assert.equal(s.cycleInfo.phase,'period');assert.equal(s.cycleInfo.periodStart,'2026-04-12');
 assert.equal(s.cycle.lactation.available,true,'lactation stays available after birth');
 const b=mk('b','b.png','2026-03-01');go(b);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.2}});
 api.registerPregnancy(39,0);api.endPregnancy('birth');
 day(b,'2026-03-20');api.updateCycle({anchorDate:'2026-03-18'});s=api.getState();
 assert.equal(s.cycleInfo.periodStart,'2026-03-18','a filled date wins');
});
