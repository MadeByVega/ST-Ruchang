import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {intimacyRecords,intimacyDays,recordIntimacy,addManualIntimacy,removeIntimacyDay,messageToken} from '../intimacy.js';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
async function host() {
 const handlers={},shared={};
 const mk=(id,avatar,date)=>({chatId:id,characterId:0,groupId:null,characters:[{name:avatar,avatar}],name1:'小甲',name2:avatar,chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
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
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__ityApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__ityApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 // 玩家真的新发一条
 const say=(c,mes,date)=>{c.chat.push({mes:date?`${date}。${mes}`:mes,is_user:true,send_date:`${c.chatId}-${c.chat.length}`});handlers.sent(c.chat.length-1);return api.getState();};
 return {api,mk,go,say,handlers,shared};
}
const regular={enabled:true,seed:'s',anchorDate:'2026-01-01',length:28,periodLength:5};
const meta=c=>c.chatMetadata.ruchang;

test('0.1.41 intimacy.js：只记日期、来源和明写的措施，不存正文；跟着原消息走，补记的一直在，删掉的不再算',()=>{
 const chat=[{mes:'我们做了爱。',is_user:true,send_date:'a'},{mes:'次日',is_user:false,send_date:'b'}];
 const data={},t0=messageToken(chat[0],0);
 assert.equal(recordIntimacy(data,'c','p',{date:'2026-03-01',token:t0,protection:true}),true);
 assert.equal(recordIntimacy(data,'c','p',{date:'2026-03-01',token:t0}),false,'one message once');
 assert.doesNotMatch(JSON.stringify(data),/做了爱/,'no message text stored');
 const manual=addManualIntimacy(data,'c','p','2026-02-20',null,'x');
 assert.equal(manual,'manual:x');
 let list=intimacyRecords(data,chat,'c','p');
 assert.deepEqual(list.map(r=>[r.date,r.source,r.protection]),[['2026-02-20','manual',null],['2026-03-01','story',true]]);
 assert.deepEqual(intimacyDays(list),{'2026-02-20':{count:1,story:0,smart:0,manual:1},'2026-03-01':{count:1,story:1,smart:0,manual:0}});
 assert.deepEqual(intimacyRecords(data,chat,'c','other'),[],'another persona');
 assert.deepEqual(intimacyRecords(data,chat,'other','p'),[],'another chat');
 // 改写、翻页换掉或撤回：剧情记录看不见；补记的不受影响
 list=intimacyRecords(data,[{...chat[0],mes:'改写'},chat[1]],'c','p');
 assert.deepEqual(list.map(r=>r.source),['manual']);
 // 旧版怀孕判定留下的记录只读显示
 const legacy=[{date:'2026-01-10',token:messageToken(chat[1],1)}];
 assert.equal(intimacyRecords(data,chat,'c','p',legacy).length,3);
 // 删掉一天：补记的删掉，剧情的记成已删（原消息还在也不再算），返回被删的标记
 assert.deepEqual(removeIntimacyDay(data,chat,'c','p','2026-03-01'),[t0]);
 assert.equal(recordIntimacy(data,'c','p',{date:'2026-03-01',token:t0}),false,'a deleted story record is not re-recorded');
 assert.deepEqual(removeIntimacyDay(data,chat,'c','p','2026-02-20'),['manual:x']);
 assert.deepEqual(intimacyRecords(data,chat,'c','p'),[]);
 assert.deepEqual(removeIntimacyDay(data,chat,'c','p','2026-01-10',legacy),[legacy[0].token]);
 assert.deepEqual(intimacyRecords(data,chat,'c','p',legacy),[],'legacy hidden after delete, nothing rewritten');
 assert.deepEqual(removeIntimacyDay(data,chat,'c','p','2026-04-01'),[]);
});

test('0.1.41 真实宿主：亲密记录不靠怀孕；关掉“记录亲密”不记任何一次，重开后旧的再显示；翻页、改写、撤回不串',async()=>{
 const {api,mk,go,say,handlers}=await host();
 const a=mk('a','a.png','2026-03-01');let s=go(a);
 assert.equal(s.intimacy.enabled,true,'on by default');assert.equal(Object.hasOwn(s.intimacy,'marks'),false,'0.1.41-beta.3: no separate calendar-mark switch');
 assert.deepEqual(s.intimacy.days,{});
 s=say(a,'我们做了爱。');
 assert.equal(s.intimacy.days['2026-03-01'].count,1,'pregnancy is off, the record is still kept');
 assert.equal(meta(a).pregnancyAttempts,undefined,'no pregnancy judgement while pregnancy is off');
 assert.doesNotMatch(JSON.stringify(meta(a).intimacyRecords),/做了爱/);
 // 关掉：不再记，也不暗存
 api.updateSettings({intimacyRecord:false});
 s=say(a,'我们发生了关系。','2026-03-02');
 assert.equal(s.intimacy.enabled,false);assert.deepEqual(s.intimacy.days,{});
 assert.equal(meta(a).intimacyRecords.length,1,'nothing stored while off');
 // 怀孕开着时，关掉记录期间的那次照样判怀孕，但不会在重新打开后冒成亲密记录
 api.updateCycle({enabled:true,seed:'s',anchorDate:'2026-02-20',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:0}});
 say(a,'我们发生了关系。','2026-03-03');
 assert.equal(meta(a).pregnancyAttempts.at(-1).unrecorded,true);
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,enabled:false}});
 api.updateSettings({intimacyRecord:true});s=api.getState();
 assert.deepEqual(Object.keys(s.intimacy.days),['2026-03-01'],'the old record is back; the one sent while off was never kept');
 assert.throws(()=>{api.updateSettings({intimacyRecord:false});api.addIntimacy('2026-02-20');},/记录亲密/);
 api.updateSettings({intimacyRecord:true});
 // 改写那条消息：记录跟着消失；改回来又出现
 const old=a.chat[1].mes;a.chat[1].mes='我们只是聊了聊天。';handlers.edited();
 assert.deepEqual(api.getState().intimacy.days,{});
 a.chat[1].mes=old;handlers.edited();assert.equal(api.getState().intimacy.days['2026-03-01'].count,1);
 // 翻页（替换最后一条）不另记，也不把旧的串到新的一页上
 const before=meta(a).intimacyRecords.length;
 a.chat[2]={...a.chat[2],mes:'2026-03-02。我们又做了爱。',send_date:'a-swipe'};handlers.received(2,'swipe');handlers.swiped?.(2);
 assert.equal(meta(a).intimacyRecords.length,before,'a swipe is not a new message');
 // 撤回：消失
 a.chat.splice(1,1);handlers.deleted();
 assert.deepEqual(api.getState().intimacy.days,{});
 // 另一个聊天互不影响
 const b=mk('b','b.png','2026-03-01');s=go(b);assert.deepEqual(s.intimacy.days,{});
});

test('0.1.41 真实宿主：月历补记、删除和纠错；补记只到剧情今天；按剧情日固定的数，同一天取最高，不同天各自独立',async()=>{
 const {api,mk,go,say}=await host();
 const a=mk('a','a.png','2026-03-10');go(a);
 assert.throws(()=>api.addIntimacy('2026-03-11'),/剧情今天/);
 assert.throws(()=>api.addIntimacy('2026-02-30'),/日期无效/);
 api.addIntimacy('2026-03-05');let s=api.getState();
 assert.equal(s.intimacy.days['2026-03-05'].manual,1);
 assert.equal(meta(a).pregnancyAttempts,undefined,'pregnancy off: only the record');
 assert.equal(api.removeIntimacy('2026-03-05'),true);assert.deepEqual(api.getState().intimacy.days,{});
 assert.equal(api.removeIntimacy('2026-03-05'),false);
 // 怀孕开着、0%：剧情那次判过没怀上
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0}});
 s=say(a,'我们做了爱。');
 assert.equal(meta(a).pregnancyAttempts.length,1);assert.equal(meta(a).pregnancyAttempts[0].conceived,false);
 assert.equal(api.tryPregnancy().reason,'negative');
 // 同一天再补记一次、这次 100%：同一个数，只会按更高的概率看，于是怀上了
 api.updateCycle({pregnancy:{...api.getState().cycle.pregnancy,probability:1}});
 api.addIntimacy('2026-03-10');s=api.getState();
 assert.equal(s.cycle.pregnancy.conceivedDate,'2026-03-10');
 assert.equal(meta(a).pregnancyAttempts.length,2,'one judgement per record');
 // 删掉这天的记录（认错了）：这次孕期一并撤掉；剧情里那条消息还在也不会再算
 assert.equal(api.removeIntimacy('2026-03-10'),true);s=api.getState();
 assert.equal(s.cycle.pregnancy.conceivedDate,null);assert.deepEqual(s.intimacy.days,{});
 assert.equal(meta(a).pregnancyAttempts.length,0);
 // 换个聊天，不同的日子各自判
 const b=mk('b','b.png','2026-03-10');go(b);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0.5}});
 for(const d of ['2026-03-01','2026-03-02','2026-03-03','2026-03-04','2026-03-05','2026-03-06'])
  if(!api.getState().cycle.pregnancy.conceivedDate)api.addIntimacy(d);
 const judged=meta(b).pregnancyAttempts;
 assert.ok(judged.length>=1);
 assert.deepEqual(judged.map(x=>x.date),[...new Set(judged.map(x=>x.date))],'each day its own judgement');
});

test('0.1.41 真实宿主：验孕棒是上帝视角，只读不写，不改发给角色的内容；剧情日退回后“还没发生”的不算',async()=>{
 const {api,mk,go,say}=await host();
 const a=mk('a','a.png','2026-03-10');go(a);
 api.updateCycle({...regular,pregnancy:{enabled:true,mode:'fixed',probability:0}});
 assert.equal(api.tryPregnancy().reason,'no-record');
 say(a,'我们做了爱。');
 const snapshot=JSON.stringify(meta(a)),preview=api.getState().preview;
 for(let i=0;i<3;i++){const r=api.tryPregnancy();assert.deepEqual([r.reason,r.lastDate,r.testableDate],['negative','2026-03-10','2026-03-20']);}
 assert.equal(JSON.stringify(meta(a)),snapshot,'reading writes nothing');
 assert.equal(api.getState().preview,preview,'nothing new is told to the character');
 assert.doesNotMatch(preview,/验孕|一条线|两条线/);
 // 怀上了：剧情里的发现照常按“发现安排”自然推进，验孕棒不改它
 const b=mk('b','b.png','2026-03-10');go(b);
 api.updateCycle({...regular,discoveryDelayDays:0,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(b,'我们做了爱。');
 const told=api.getState().preview;
 const r=api.tryPregnancy();
 assert.deepEqual([r.reason,r.line,r.testableDate,r.clearDate],['conceived',null,'2026-03-20','2026-03-24']);
 assert.equal(api.getState().preview,told);assert.match(told,/发现安排/);
 // 剧情日退回到那次之前：不能补记以后的日子
 api.setStoryDate('2026-03-05');
 assert.throws(()=>api.addIntimacy('2026-03-08'),/剧情今天/);
 api.setDateMode('auto');
});

test('0.1.41 真实宿主：“梦里的也算”只对这张卡生效，群聊或没卡不能设',async()=>{
 const {api,mk,go,shared}=await host();
 const a=mk('a','a.png','2026-03-10');let s=go(a);
 assert.equal(s.intimacy.dream,false);assert.equal(s.intimacy.cardAvailable,true);
 api.setCardDream(true);s=api.getState();assert.equal(s.intimacy.dream,true);
 assert.deepEqual(shared.ruchang.settings.intimacyDreamCards,['a.png']);
 const b=mk('b','b.png','2026-03-10');s=go(b);assert.equal(s.intimacy.dream,false,'another card');
 const again=mk('a2','a.png','2026-03-10');s=go(again);assert.equal(s.intimacy.dream,true,'same card, new chat');
 api.setCardDream(false);assert.equal(api.getState().intimacy.dream,false);
 const group=mk('g','g.png','2026-03-10');group.groupId='grp';s=go(group);
 assert.equal(s.intimacy.cardAvailable,false);assert.throws(()=>api.setCardDream(true),/群聊/);
});
