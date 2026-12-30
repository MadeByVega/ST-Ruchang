import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pregnancyOpportunityEvent} from '../cycle.js';
import {considerPregnancy, currentConception, judgeIntimacy, removeIntimacyDay, pregnancyOpportunityOwner} from '../pregnancy.js';
import {parseSmartResult} from '../smart.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22";
async function host() {
 const handlers={},shared={},prompts=[];
 let reply='{"storyDate":null,"events":[]}';
 const mk=(id,avatar,date)=>(withDirectMock({chatId:id,characterId:0,groupId:null,characters:[{name:avatar,avatar,description:'卡设秘密：梦中交合会在现实留下真实感'}],name1:'小甲',name2:avatar,chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',generateRaw:async({prompt})=>{prompts.push(prompt);return reply;},
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}}));
 const ctx={active:mk(null,'none.png','2026-01-01')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(s%2Cm%2Ct%2Cmsgs)%7Breturn%20%7Bchat_completion_source%3A(s%26%26s.chat_completion_source)%7C%7C%22openai%22%2Cmodel%3Am%7C%7C%22mock-model%22%2Cmessages%3Amsgs%2Cstream%3Atrue%7D%3B%7D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__smartItyApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__smartItyApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 const say=(c,mes)=>{c.chat.push({mes,is_user:true,send_date:`${c.chatId}-${c.chat.length}`});handlers.sent(c.chat.length-1);return api.getState();};
 return {api,mk,go,say,prompts,setReply:r=>{reply=r;}};
}
const yesReply=(protection='no',dream=false)=>JSON.stringify({storyDate:null,events:[],intimacy:{happened:true,protection,dream}});
const meta=c=>c.chatMetadata.ruchang;


test('受孕机会独立于广义亲密、措施与模型声称',()=>{
 const no=['他用手指在你体内抽插了。','他的手指在你体内抽送了。','我们只是前戏。','他用嘴亲吻你。','他们在外部接触。','我们没有发生关系。','如果我们做了爱。','我们准备发生关系。','他们一夜缠绵。','我们没有戴套。','我们发生了性行为，但只是手部接触。','我们发生了性行为，并没有插入。','我们交合了，但只是手部接触。','手指在你体内抽插了。','道具在你体内抽插了。','他的玩具在你体内抽插了。','我们没有交合。','如果我们交合了。','他的手指进入你体内，他在你体内抽送了。','他的手指进入你体内，随后他在你体内抽送了。'];
 for(const text of no) assert.equal(pregnancyOpportunityEvent(text),null,text);
 for(const text of ['我们发生了性关系。','我们交合了。','我们做了爱，他戴了套。','我们做了爱，他的手指牵着我。','我们做了爱，他射在外面。','他在你体内抽插了。','他把精液射进了你的体内。','我们进行了插入式性交。','他用手指触碰你，随后我们做了爱。','我们没有发生关系，后来我们做了爱。'])assert.ok(pregnancyOpportunityEvent(text),text);
 assert.equal(pregnancyOpportunityEvent('梦里，我们做了爱。'),null);
 assert.ok(pregnancyOpportunityEvent('梦里，我们做了爱。',{dream:true}));
 assert.equal(pregnancyOpportunityEvent('如果我们没有发生关系，后来我们做了爱。'),null);
});

test('本地、关闭记录、同日后续与旧判定',()=>{
 const cycle={enabled:true,anchorDate:'2026-01-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}};
 const opts={enabled:true,cycleEnabled:true},day='2026-01-14',data={};
 const chat=[{mes:'他的手指在你体内抽送了。',is_user:true,send_date:'a'},{mes:'我们做了爱。',is_user:false,send_date:'b'}];
 assert.equal(considerPregnancy(data,chat,'c','p',cycle,opts,day,0,'normal',{unrecorded:true}),false);
 assert.equal(data.pregnancyAttempts,undefined);
 assert.equal(considerPregnancy(data,chat,'c','p',cycle,opts,day,1,'normal',{unrecorded:true}),true);
 assert.equal(data.pregnancyAttempts.length,1);assert.equal(data.pregnancyAttempts[0].unrecorded,true);
 assert.equal(currentConception(data,chat,'c','p'),day);
 assert.equal(considerPregnancy(data,chat,'c','p',cycle,opts,day,1,'normal'),false);
 const disabledBuiltin={...cycle,pregnancy:{...cycle.pregnancy,intimacyList:[]}};
 assert.equal(considerPregnancy({},chat,'c','p',disabledBuiltin,opts,day,1,'normal'),false,'旧版自定义整份清单不绕过');
 const old={pregnancyAttempts:[{chat:'c',persona:'p',token:'manual:old',date:day,conceived:true}]};
 assert.equal(currentConception(old,chat,'c','p'),day,'旧存档不重算');
 const manual={};assert.equal(judgeIntimacy(manual,chat,'c','p',cycle,opts,{date:day,token:'manual:new'}),true);
 assert.equal(currentConception(manual,chat,'c','p'),day);
});

test('智能结果可缺少新字段且保留明确布尔值',()=>{
 assert.deepEqual(parseSmartResult('{"intimacy":{"happened":true,"conceptionOpportunity":true}}').intimacy,{happened:true,protection:null,dream:false,conceptionOpportunity:true});
 assert.deepEqual(parseSmartResult('{"intimacy":{"happened":true}}').intimacy,{happened:true,protection:null,dream:false});
});

test('真实宿主智能误报不判孕，同日明确有效事件仍判定',async()=>{
 const {api,mk,go,say,setReply,prompts}=await host();
 const c=mk('eligibility','a.png','2026-03-10');go(c);api.updateSettings({smartEnabled:true});
 api.updateCycle({enabled:true,seed:'s',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(c,'他的手指在你体内抽送了。');
 setReply(JSON.stringify({storyDate:null,events:[],intimacy:{happened:true,protection:'unknown',dream:false,conceptionOpportunity:true}}));
 await api.recognizeOnce();
 assert.equal(c.chatMetadata.ruchang.intimacyRecords.length,1);
 assert.equal(c.chatMetadata.ruchang.pregnancyAttempts?.length||0,0);
 assert.match(prompts.at(-1),/conceptionOpportunity/);
 api.updateSettings({smartEnabled:false});say(c,'我们做了爱。');
 assert.equal(c.chatMetadata.ruchang.pregnancyAttempts.length,1);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,'2026-03-10');
 assert.equal(api.removeIntimacy('2026-03-10'),true);assert.equal(c.chatMetadata.ruchang.pregnancyAttempts.length,0);
 assert.equal(api.getState().cycle.pregnancy.conceivedDate,null);
});

test('智能明确无机会不判，漏字段仍核对，智能补充明确插入式事实',async()=>{
 const {api,mk,go,say,setReply}=await host();
 const setup=id=>{const c=mk(id,'a.png','2026-03-10');go(c);api.updateSettings({smartEnabled:true});api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});return c;};
 const a=setup('model-false');say(a,'他们进行了插入式性交。');
 setReply(JSON.stringify({intimacy:{happened:true,protection:'unknown',conceptionOpportunity:false}}));await api.recognizeOnce();
 assert.equal(a.chatMetadata.ruchang.intimacyRecords.length,1);assert.equal(a.chatMetadata.ruchang.pregnancyAttempts?.length||0,0);
 assert.equal(a.chatMetadata.ruchang.smartRecent.at(-1).intimacyDetails[0].verdict,'recorded-no-opportunity');
 const b=setup('model-missing');say(b,'他们进行了插入式性交。');
 setReply(JSON.stringify({intimacy:{happened:true,protection:'unknown'}}));await api.recognizeOnce();
 assert.equal(b.chatMetadata.ruchang.intimacyRecords.length,1);assert.equal(b.chatMetadata.ruchang.pregnancyAttempts.length,1);
});


test('明确成对行为在本地与仅判孕均生效，旧整份词表关闭内置不绕过',async()=>{
 const {api,mk,go,say}=await host();
 for(const [index,text] of ['我们交合了。','我们进行了插入式性交。'].entries())for(const record of [true,false]){
  const c=mk(`local-positive-${index}-${record}`,'a.png','2026-03-10');go(c);
  api.updateSettings({smartEnabled:false,intimacyRecord:record});
  api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
  say(c,text);
  assert.equal(c.chatMetadata.ruchang.pregnancyAttempts?.length,1,text);
  assert.equal(c.chatMetadata.ruchang.pregnancyAttempts[0].unrecorded===true,!record);
  assert.equal(c.chatMetadata.ruchang.intimacyRecords?.length||0,record?1:0);
 }
 const c=mk('legacy-list','a.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,intimacyRecord:true});
 api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1,intimacyList:[]}});
 say(c,'我们进行了插入式性交。');
 assert.equal(c.chatMetadata.ruchang.intimacyRecords?.length||0,0);
 assert.equal(c.chatMetadata.ruchang.pregnancyAttempts?.length||0,0);
});


test('同一行为的后置限定不判，后来的明确进展依然记与判',async()=>{
 const {api,mk,go,say}=await host();
 const setup=id=>{const c=mk(id,'a.png','2026-03-10');go(c);api.updateSettings({smartEnabled:false,intimacyRecord:true});api.updateCycle({enabled:true,anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});return c;};
 for(const [i,text] of [
  '我们发生了性行为，但全程只用了玩具。',
  '我们发生了性行为，但仅限于口交。',
  '我们发生了性行为，但全程都是前戏。',
  '我们发生了性行为。全程只用了玩具。',
  '我们发生了性行为。仅限于口交。',
  '我们发生了性行为。全程都是前戏。',
  '如果我们没有发生关系，后来我们做了爱。',
 ].entries()){
  const c=setup('limit-'+i);say(c,text);assert.equal(c.chatMetadata.ruchang.pregnancyAttempts?.length||0,0,text);
 }
 for(const [i,text] of [
  '他用手指触碰你，随后我们做了爱。',
  '我们没有发生关系，后来我们做了爱。',
  '我们做了爱，他的手指牵着我。',
  '我们做了爱，他射在外面。',
  '我们发生了性行为，但全程只用了玩具。随后我们做了爱。',
 ].entries()){
  const c=setup('progress-'+i);say(c,text);
  assert.equal(c.chatMetadata.ruchang.intimacyRecords?.length,1,text);
  assert.equal(c.chatMetadata.ruchang.pregnancyAttempts?.length,1,text);
 }
});

test('受孕对象跟随允许的实际场景，不借关闭的梦境或其他场景',()=>{
 const names={user:'小甲',character:'乙蓝'};
 const mixed='梦里，乙蓝在小甲体内射了。醒来，乙蓝在小甲身旁。我们发生了关系，射入乙蓝体内。';
 assert.equal(pregnancyOpportunityOwner({mes:mixed},names,{dream:false}),'character');
 assert.equal(pregnancyOpportunityOwner({mes:mixed},names,{dream:true}),'character');
 assert.equal(pregnancyOpportunityOwner({mes:'梦里，乙蓝在小甲体内射了。'},names,{dream:false}),null);
 assert.equal(pregnancyOpportunityOwner({mes:'梦里，乙蓝在小甲体内射了。'},names,{dream:true}),'user');
});
