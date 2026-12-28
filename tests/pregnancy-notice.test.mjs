import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {judgeIntimacy,currentPregnancySnapshot,changePregnancyNotice,messageToken} from '../pregnancy.js';
import {cycleSchemeSnapshot,applyCycleSchemeSnapshot} from '../cycle-schemes.js';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
async function host() {
 const handlers={},shared={},prompts=[];
 let reply='{"storyDate":null,"events":[]}';
 const mk=(id,avatar,date)=>({chatId:id,characterId:0,groupId:null,characters:[{name:avatar,avatar,description:'卡设秘密：梦中交合会在现实留下真实感'}],name1:'小甲',name2:avatar,chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',generateRaw:async({prompt})=>{prompts.push(prompt);return reply;},
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
 const ctx={active:mk(null,'none.png','2026-01-01')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 const personaUrl=PERSONA+'#'+Math.random(),personas=await import(personaUrl);
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${personaUrl}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__smartItyApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__smartItyApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 const say=(c,mes)=>{c.chat.push({mes,is_user:true,send_date:`${c.chatId}-${c.chat.length}`});handlers.sent(c.chat.length-1);return api.getState();};
 return {api,mk,go,say,prompts,handlers,personas,setReply:r=>{reply=r;}};
}
const yesReply=(protection='no',dream=false)=>JSON.stringify({storyDate:null,events:[],intimacy:{happened:true,protection,dream}});
const meta=c=>c.chatMetadata.ruchang;



test('新判中提醒只对当前候选有效，读与撤销各只改变指定判定',()=>{
 const settings={enabled:true,cycleEnabled:true},cycle={enabled:true,anchorDate:'2026-01-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}};
 const message={mes:'我们发生了关系。',is_user:false,send_date:'same',swipe_id:0,swipes:['我们发生了关系。','我们发生了关系。']},chat=[message],mark=messageToken(message,0),date='2026-01-10';
 const data={intimacyRecords:[{chat:'a',persona:'p',token:mark,date}],pregnancyAttempts:[{chat:'a',persona:'p',token:'manual:old',date:'2026-01-02',conceived:false}]};
 assert.equal(judgeIntimacy(data,chat,'a','p',cycle,settings,{date,token:mark,source:'smart'}),true);
 const original=structuredClone(data),notice=currentPregnancySnapshot(data,chat,'a','p').notice;
 assert.ok(notice?.id);assert.equal(notice.floor,0);assert.equal(notice.source,'smart');
 message.swipe_id=1;assert.equal(currentPregnancySnapshot(data,chat,'a','p').notice,undefined);
 assert.equal(changePregnancyNotice(data,chat,'a','p',notice.id,'revoke'),false);assert.deepEqual(data,original);
 message.swipe_id=0;assert.equal(changePregnancyNotice(data,chat,'a','p',notice.id,'read'),true);
 assert.equal(currentPregnancySnapshot(data,chat,'a','p').notice,undefined);assert.equal(currentPregnancySnapshot(data,chat,'a','p').conceivedDate,date);
 assert.equal(changePregnancyNotice(data,chat,'a','p',notice.id,'revoke'),false);
 const other=structuredClone(original);assert.equal(changePregnancyNotice(other,chat,'a','p',notice.id,'revoke'),true);
 assert.equal(other.pregnancyAttempts.length,1);assert.deepEqual(other.intimacyRecords,original.intimacyRecords);
 assert.equal(judgeIntimacy(other,chat,'a','p',cycle,settings,{date,token:mark,source:'smart'}),false);
 assert.equal(currentPregnancySnapshot(other,chat,'a','p').conceivedDate,null);
});

test('旧档和手动登记无新提醒，方案独立复制察觉设置',()=>{
 const old={pregnancyAttempts:[{chat:'a',persona:'p',token:'manual:old',date:'2026-01-01',conceived:true}]};
 assert.equal(currentPregnancySnapshot(old,[],'a','p').notice,undefined);
 const snap=cycleSchemeSnapshot({discovery:'friend',discoveryDelayDays:123,discoveryWait:true,pregnancy:{}});
 const target={pregnancy:{}};applyCycleSchemeSnapshot(target,snap);assert.equal(target.discoveryDelayDays,123);assert.equal(target.discoveryWait,true);
});

test('宿主提醒不进发送内容，已读保留孕期，撤销只撤当前判断',async()=>{
 const {api,mk,go,say}=await host();const c=mk('notice','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,weatherEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'我们做了爱。');let state=api.getState(),notice=state.cycleProfiles.user.pregnancyNotice;
 assert.ok(notice?.id);assert.equal(notice.source,'story');assert.equal(notice.floor,1);assert.equal(state.cycle.pregnancy.conceivedDate,'2026-03-10');
 assert.doesNotMatch(state.preview,/孕|受孕|胎儿|宝宝|发现安排/);assert.doesNotMatch(JSON.stringify(api.getPromptView('cycle','notice')),/孕|受孕|胎儿|宝宝|发现安排/);
 const before=structuredClone(c.chatMetadata.ruchang.intimacyRecords);assert.equal(api.changePregnancyNotice('user',notice.id,'revoke'),true);
 assert.deepEqual(c.chatMetadata.ruchang.intimacyRecords,before);assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 assert.equal(api.changePregnancyNotice('user',notice.id,'read'),false);
 say(c,'我们发生了关系。');state=api.getState();notice=state.cycleProfiles.user.pregnancyNotice;assert.ok(notice);
 assert.equal(api.changePregnancyNotice('user',notice.id,'read'),true);assert.equal(api.getState().cycleProfiles.user.pregnancyNotice,null);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-03-10');
});

test('新判中的角色知情按剧情日、设置与明确揭晓变化',async()=>{
 const {api,mk,go,say}=await host();const c=mk('discovery','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,weatherEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,discovery:'partner',pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'我们做了爱。');const actual=()=>api.getPromptView('cycle','notice').actual;
 for(const date of ['2026-03-10','2026-03-19']){api.setStoryDate(date);assert.doesNotMatch(actual(),/孕|宝宝|胎|发现安排/);}
 api.setStoryDate('2026-03-20');assert.match(actual(),/发现安排/);assert.doesNotMatch(actual(),/孕|宝宝|胎/);
 api.updateCycle({discoveryDelayDays:11});assert.doesNotMatch(actual(),/发现安排|孕/);
 api.updateCycle({discoveryDelayDays:0});assert.match(actual(),/发现安排/);
 api.updateCycle({discoveryWait:true});assert.doesNotMatch(actual(),/发现安排|孕/);
 api.updateCycle({discoveryWait:false,discovery:'known'});assert.match(actual(),/孕/);
});


test('实际新剧情明确揭晓才放开，否定、假设和撤回不让角色提前知道',async()=>{
 const {api,mk,go,say,handlers}=await host();const c=mk('revealed','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,weatherEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,discoveryWait:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'我们做了爱。');const actual=()=>api.getPromptView('cycle','notice').actual;
 say(c,'如果我怀孕了呢？');assert.doesNotMatch(actual(),/孕|宝宝|胎|发现安排/);
 say(c,'我没有怀孕。');assert.doesNotMatch(actual(),/孕|宝宝|胎|发现安排/);
 say(c,'我怀孕了。');assert.match(actual(),/孕/);
 c.chat.pop();handlers.deleted();assert.doesNotMatch(actual(),/孕|宝宝|胎|发现安排/);
});


test('两份档案分别提醒，跨聊天与换卡后的旧引用不能作用新档案',async()=>{
 const {api,mk,go,say,personas}=await host();const a=mk('dual-notice','card.png','2026-03-10');a.name2='乙蓝';a.characters[0].name='乙蓝';go(a);
 api.updateSettings({advancedMode:true,smartEnabled:false,weatherEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',pregnancy:{enabled:true,mode:'fixed',probability:1}});
 api.selectCycleOwner('character');api.updateCycle({enabled:true,anchorDate:'2026-03-01',pregnancy:{enabled:true,mode:'fixed',probability:1}});api.selectCycleOwner('user');
 say(a,'乙蓝在小甲体内射了。');say(a,'小甲在乙蓝体内射了。');
 let state=api.getState(),user=state.cycleProfiles.user.pregnancyNotice,character=state.cycleProfiles.character.pregnancyNotice;
 assert.ok(user?.id);assert.ok(character?.id);assert.notEqual(user.id,character.id);
 personas.setAvatar('other');go(a);assert.equal(api.getState().cycleProfiles.character.pregnancyNotice,null);
 assert.equal(api.changePregnancyNotice('character',character.id,'revoke'),false);
 personas.setAvatar('alice');go(a);assert.equal(api.getState().cycleProfiles.character.pregnancyNotice.id,character.id);
 const before=structuredClone(a.chatMetadata.ruchang);
 assert.equal(api.changePregnancyNotice('character',user.id,'revoke'),false);assert.deepEqual(structuredClone(a.chatMetadata.ruchang),before);
 const b=mk('other-notice','card.png','2026-03-10');go(b);assert.equal(api.changePregnancyNotice('user',user.id,'revoke'),false);
 go(a);a.characters[0].avatar='other.png';go(a);assert.equal(api.changePregnancyNotice('user',user.id,'revoke'),false);
 a.characters[0].avatar='card.png';go(a);state=api.getState();user=state.cycleProfiles.user.pregnancyNotice;character=state.cycleProfiles.character.pregnancyNotice;
 assert.equal(api.changePregnancyNotice('user',user.id,'revoke'),true);
 state=api.getState();assert.equal(state.cycleProfiles.user.cycle.pregnancy.conceivedDate,null);assert.ok(state.cycleProfiles.character.pregnancyNotice);
 assert.equal(state.cycleProfiles.character.pregnancyNotice.id,character.id);
});

test('月历补记判中提醒，关闭记录时本地判中提醒不声称有记录',async()=>{
 const {api,mk,go,say}=await host();
 for(const [id,record] of [['manual',true],['off',false]]){
  const c=mk(id,'card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,intimacyRecord:record});
  api.updateCycle({enabled:true,anchorDate:'2026-03-01',pregnancy:{enabled:true,mode:'fixed',probability:1}});
  if(record)api.addIntimacy('2026-03-10');else say(c,'我们做了爱。');
  const n=api.getState().cycleProfiles.user.pregnancyNotice;assert.ok(n);assert.equal(n.recorded,record);
  assert.equal(n.source,record?'manual':'story');assert.equal(n.floor,record?null:1);
  assert.equal(api.changePregnancyNotice('user',n.id,'revoke'),true);assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
 }
});

test('揭晓后的撤销只撤该次判定，剧情明确孕情仍保留',async()=>{
 const {api,mk,go,say}=await host();const c=mk('reveal-revoke','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',discoveryWait:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'我们做了爱。');const notice=api.getState().cycleProfiles.user.pregnancyNotice;assert.ok(notice);
 say(c,'我怀孕了。');assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 assert.equal(api.changePregnancyNotice('user',notice.id,'revoke'),true);
 const state=api.getState();assert.ok(state.cycle.pregnancy.story);assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 assert.equal(c.chatMetadata.ruchang.intimacyRecords.length,1);
});

test('已读不影响知情门槛，个别自定义发现安排到期仍生效',async()=>{
 const {api,mk,go,say}=await host();const c=mk('ack-is-private','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',discovery:'partner',discoveryTexts:{friend:'朋友自定义'},pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'我们做了爱。');const n=api.getState().cycleProfiles.user.pregnancyNotice;assert.equal(api.changePregnancyNotice('user',n.id,'read'),true);
 assert.doesNotMatch(api.getPromptView('cycle','notice').actual,/孕|发现安排/);
 api.setStoryDate('2026-03-20');assert.match(api.getPromptView('cycle','notice').actual,/发现安排/);
 api.updateCycle({discovery:'custom',discoveryText:'留心最近的变化'});assert.match(api.getPromptView('cycle','notice').actual,/留心最近的变化/);
});


test('新判中的来源与明确揭晓 BBS 自动折叠仍生效，隐藏、omit、删改和切页失效',async()=>{
 const {api,mk,go,say,handlers}=await host();const c=mk('bbs','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,weatherEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',discoveryWait:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'我们做了爱。');const source=c.chat[1],notice=api.getState().cycleProfiles.user.pregnancyNotice;
 assert.ok(notice);assert.equal(api.getState().intimacy.days['2026-03-10'].story,1);
 source.is_system=true;source.extra={bbs_hidden:true};handlers.edited(1);
 let st=api.getState();assert.equal(st.cycleProfiles.user.pregnancyNotice?.id,notice.id);assert.equal(st.cycle.pregnancy.conceivedDate,'2026-03-10');
 assert.equal(st.intimacy.days['2026-03-10'].story,1);assert.doesNotMatch(api.getPromptView('cycle','notice').actual,/孕|发现安排/);
 source.swipes=[source.mes,source.mes];source.swipe_id=1;handlers.edited(1);
 assert.equal(api.getState().cycleProfiles.user.pregnancyNotice,null);assert.equal(api.getState().intimacy.days['2026-03-10'],undefined);
 source.swipe_id=0;handlers.edited(1);assert.equal(api.getState().cycleProfiles.user.pregnancyNotice.id,notice.id);
 say(c,'我怀孕了。');assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 const reveal=c.chat[2];reveal.is_system=true;reveal.extra={bbs_hidden:true};handlers.edited(2);assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 reveal.extra.bbs_omit=true;handlers.edited(2);assert.doesNotMatch(api.getPromptView('cycle','notice').actual,/孕|发现安排/);
 delete reveal.extra.bbs_omit;handlers.edited(2);assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 assert.equal(api.changePregnancyNotice('user',notice.id,'revoke'),true);st=api.getState();assert.equal(st.intimacy.days['2026-03-10'].story,1);
 assert.ok(st.cycle.pregnancy.story,'已揭晓的真实剧情仍保留');
 api.endPregnancy();assert.equal(api.getState().cycle.pregnancy.story,null,'结束孕期后旧的折叠揭晓不能复活');
 source.extra.bbs_omit=true;handlers.edited(1);assert.equal(api.getState().intimacy.days['2026-03-10'],undefined);
 source.extra={};handlers.edited(1);assert.equal(api.getState().intimacy.days['2026-03-10'],undefined,'普通隐藏不沿用');
 source.is_system=false;source.deleted=true;handlers.edited(1);assert.equal(api.getState().intimacy.days['2026-03-10'],undefined,'删除不沿用');
});


test('旧判定、手动登记和开场明确孕情不生成提醒或套用新门槛',async()=>{
 const {api,mk,go}=await host();
 const c=mk('legacy','card.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',pregnancy:{enabled:true,mode:'fixed',probability:1}});
 c.chatMetadata.ruchang.pregnancyAttempts=[{chat:JSON.stringify(['user','legacy','card.png']),persona:'alice',token:'manual:old',date:'2026-03-10',conceived:true}];
 go(c);assert.equal(api.getState().cycleProfiles.user.pregnancyNotice,null);assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 const d=mk('registered','card.png','2026-03-10');go(d);api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancy(5,0);
 assert.equal(api.getState().cycleProfiles.user.pregnancyNotice,null);assert.match(api.getPromptView('cycle','notice').actual,/孕/);
 const e=mk('opening','card.png','2026-03-10');e.chat[0].mes='2026年3月10日。我怀孕五个月。';e.chat[0].is_user=true;go(e);
 api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 assert.equal(api.getState().cycleProfiles.user.pregnancyNotice,null);assert.match(api.getPromptView('cycle','notice').actual,/孕/);
});
