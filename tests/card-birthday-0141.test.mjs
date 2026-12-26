import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cardBirthday} from '../card-birthday.js';
import {buildInjection} from '../cycle.js';

test('0.1.41 cardBirthday：只认写明的本人生日（月日），中英文常见写法都行',()=>{
 const md=(m,d)=>({month:m,day:d});
 for(const [text,want] of [
  ['生日：3月14日',md(3,14)],['生日: 03-14',md(3,14)],['出生日期：1998年3月14日',md(3,14)],['生日：三月十四号',md(3,14)],
  ['{{char}}的生日是3月14日。',md(3,14)],['林夏的生日：12月1日',md(12,1)],['Birthday: March 14',md(3,14)],['DOB: 14 March 1998',md(3,14)],
  ['姓名：林夏\n年龄：20\n生日：2/29',md(2,29)],['- 生日：10.1',md(10,1)],
 ])assert.deepEqual(cardBirthday([text],'林夏'),want,text);
});

test('0.1.41 cardBirthday：旁人、示例、农历、不详、冲突、无效日期都不认',()=>{
 for(const text of [
  '妹妹的生日：3月14日','{{user}}的生日：3月14日','玩家生日：3月14日','示例：生日：3月14日','生日：农历三月十四',
  '生日：不详','生日：？','生日：2月30日','生日：3月','生日：1998年','她和妹妹的生日都是3月14日',
  '生日：3月14日\n生日：5月1日',
  '【家人】\n生日：3月14日',
  '```\n生日：3月14日\n```',
  '> 生日：3月14日',
  '苏白的生日：3月14日',
  '今天是3月14日。',
 ])assert.equal(cardBirthday([text],'林夏'),null,text);
 assert.deepEqual(cardBirthday(['生日：3月14日','生日：三月十四日'],'林夏'),{month:3,day:14},'same day written twice is fine');
 assert.deepEqual(cardBirthday(['【家人】\n妹妹生日：1月1日\n\n【林夏】\n生日：3月14日'],'林夏'),{month:3,day:14},'own section after others');
 assert.equal(cardBirthday([],'林夏'),null);assert.equal(cardBirthday([null,42],'林夏'),null);
});

test('0.1.41 角色卡生日不进提示词：只给玩家看',()=>{
 const state={storyDate:'2026-03-14',settings:{enabled:true,calendarEnabled:true,injectEnabled:true,anniversaries:{enabled:true,mode:'notice'}},cycle:{enabled:false},
  events:[{id:'card-birthday-x',title:'林夏生日',date:'2026-03-14',type:'birthday',source:'card'},{id:'m',title:'初遇',date:'2026-03-14',type:'first_meet',source:'manual'}]};
 const text=buildInjection(state);
 assert.match(text,/初遇/);assert.doesNotMatch(text,/林夏生日/);
});

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22alice%22";
async function host() {
 const handlers={},shared={};
 const mk=(id,avatar,date,card={})=>({chatId:id,characterId:0,groupId:null,characters:[{name:'林夏',avatar,...card}],name1:'汤圆',name2:'林夏',chat:[{mes:`${date}。`,is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',generateRaw:async()=>{throw new Error('no model call expected');},
  eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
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
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bdayApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__bdayApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,handlers};
}
const cardEvents=s=>s.events.filter(e=>e.source==='card');

test('0.1.41 真实宿主：默认开；按剧情年份派生一条，不当剧情今天，不改卡、不外发、不进提示词；关掉或换卡就没了',async()=>{
 const {api,mk,go}=await host();
 const card={description:'林夏，二十岁。\n生日：3月14日\n妹妹生日：5月1日',personality:'温柔'};
 const a=mk('a','a.png','2026-03-10',card);const before=JSON.stringify(a.characters);
 let s=go(a);
 assert.equal(cardEvents(s).length,1,'on by default');
 api.updateSettings({injectEnabled:true});s=api.getState();
 assert.deepEqual(cardEvents(s).map(e=>[e.title,e.date,e.type]),[['林夏生日','2026-03-14','birthday']]);
 assert.equal(s.storyDate,'2026-03-10','not taken as story today');
 assert.equal(JSON.stringify(a.characters),before,'card untouched');
 assert.equal(a.chatMetadata.ruchang.events?.length||0,0,'nothing saved into the chat');
 assert.doesNotMatch(s.preview,/林夏生日/);
 // 跨年：剧情到了下一年，照样在今年显示
 a.chat.push({mes:'2027-03-14。',is_user:false,send_date:'a-1'});api.setDateMode('auto');s=api.getState();
 assert.equal(cardEvents(s)[0].date,'2027-03-14');assert.doesNotMatch(s.preview,/林夏生日/);
 // 换一张没写生日的卡：没有派生项
 const b=mk('b','b.png','2026-03-10',{description:'苏白的生日：3月14日'});s=go(b);assert.deepEqual(cardEvents(s),[]);
 // 群聊不读
 const g=mk('g','g.png','2026-03-10',card);g.groupId='grp';s=go(g);assert.deepEqual(cardEvents(s),[]);
 // 关掉：去掉
 go(a);api.updateSettings({cardBirthday:false});assert.deepEqual(cardEvents(api.getState()),[]);
});

test('0.1.41 真实宿主：剧情或手动已有生日时以它们为准；改了变成手动记录；删掉不再出现；原有生日不丢',async()=>{
 const {api,mk,go}=await host();
 const card={description:'生日：3月14日'};
 // 剧情里认出同一天的生日：不重复
 const a=mk('a','a.png','2026-03-14',card);a.chat[0].mes='2026-03-14。今天是林夏的生日。';
 api.updateSettings({cardBirthday:true});let s=go(a);
 assert.equal(s.events.filter(e=>e.type==='birthday').length,1);assert.deepEqual(cardEvents(s),[]);
 // 手动加过这个角色的生日（另一天）：手动优先
 const b=mk('b','b.png','2026-03-10',card);go(b);
 api.saveEvent({title:'林夏生日',date:'2026-04-02',type:'birthday'});s=api.getState();
 assert.deepEqual(cardEvents(s),[]);assert.equal(s.events.find(e=>e.type==='birthday').date,'2026-04-02');
 // 改一下：变成手动记录，卡生日不再重复出现
 const c=mk('c','c.png','2026-03-10',card);s=go(c);const ev=cardEvents(s)[0];
 api.saveEvent({...ev,title:'小夏生日'});s=api.getState();
 assert.deepEqual(cardEvents(s),[]);assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>[e.title,e.source]),[['小夏生日','manual']]);
 // 删掉：不再出现；关掉再开也不回来；原有手动生日不受影响
 const d=mk('d','d.png','2026-03-10',card);go(d);
 api.saveEvent({title:'汤圆生日',date:'2025-08-08',type:'birthday'});s=api.getState();
 api.deleteEvent(cardEvents(s)[0].id);s=api.getState();
 assert.deepEqual(cardEvents(s),[]);
 api.updateSettings({cardBirthday:false});api.updateSettings({cardBirthday:true});s=api.getState();
 assert.deepEqual(cardEvents(s),[]);assert.ok(s.events.some(e=>e.title==='汤圆生日'));
 // 没有剧情日期时不派生
 const e=mk('e','e.png','',card);e.chat[0].mes='窗外有风。';e.chatMetadata.ruchang={dateMode:'manual',manualDate:null,manualSince:0};s=go(e);
 assert.equal(s.storyDate,null);assert.deepEqual(cardEvents(s),[]);
});


test('0.1.41 cardBirthday 读人设：认“我的生日”“{{user}}的生日”，角色和旁人的不认',()=>{
 assert.deepEqual(cardBirthday(['我的生日：8月8日'],'汤圆','user'),{month:8,day:8});
 assert.deepEqual(cardBirthday(['{{user}}的生日是八月八号'],'汤圆','user'),{month:8,day:8});
 assert.deepEqual(cardBirthday(['汤圆，生日：8/8'],'汤圆','user'),{month:8,day:8});
 for(const t of ['{{char}}的生日：3月14日','角色生日：3月14日','妹妹生日：3月14日','林夏的生日：3月14日'])assert.equal(cardBirthday([t],'汤圆','user'),null,t);
 assert.equal(cardBirthday(['{{user}}的生日：8月8日'],'林夏','char'),null,'reading the card still skips the player');
});

test('0.1.41 真实宿主：我的人设生日默认开、可单独关；换人设不串；旧的显式关闭照旧关着；与角色卡生日互不影响',async()=>{
 const {api,mk,go}=await host();
 const persona=(c,text)=>{c.personaDescription=text;return c;};
 const pevents=s=>s.events.filter(e=>e.source==='persona');
 const a=persona(mk('a','a.png','2026-03-10',{description:'生日：3月14日'}),'我是汤圆。我的生日：8月8日');
 let s=go(a);
 assert.deepEqual(pevents(s).map(e=>[e.title,e.date]),[['汤圆生日','2026-08-08']]);
 assert.equal(cardEvents(s).length,1,'card birthday too');
 api.updateSettings({injectEnabled:true});assert.doesNotMatch(api.getState().preview,/汤圆生日|林夏生日/,'neither is sent');
 api.updateSettings({personaBirthday:false});s=api.getState();
 assert.deepEqual(pevents(s),[]);assert.equal(cardEvents(s).length,1,'switches are independent');
 api.updateSettings({personaBirthday:true,cardBirthday:false});s=api.getState();
 assert.equal(pevents(s).length,1);assert.deepEqual(cardEvents(s),[]);
 api.updateSettings({cardBirthday:true});
 // 换人设：按新人设读，旧的那条不留
 a.personaDescription='汤圆，生日：1月2日';s=go(a);
 assert.deepEqual(pevents(s).map(e=>e.date),['2026-01-02']);
 a.personaDescription='没写生日。';s=go(a);assert.deepEqual(pevents(s),[]);
 // 人设和角色卡同一天：是两个人，两条都留
 const b=persona(mk('b','b.png','2026-03-10',{description:'生日：3月14日'}),'我的生日：3月14日');s=go(b);
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>[e.title,e.date,e.source]).sort(),[['林夏生日','2026-03-14','card'],['汤圆生日','2026-03-14','persona']]);
 // 第三人手动加在同一天：三条都在，手动的不压别人，别人也不压手动的
 api.saveEvent({title:'苏白生日',date:'2026-03-14',type:'birthday'});s=api.getState();
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>e.title).sort(),['林夏生日','汤圆生日','苏白生日']);
 // 同一个人手动加过（哪天都算）：只留手动的；另一个人不受影响
 api.saveEvent({title:'汤圆的生日',date:'2026-09-09',type:'birthday'});s=api.getState();
 assert.deepEqual(pevents(s),[],'the manual one wins for the same person');
 assert.equal(cardEvents(s).length,1,'the card person is untouched');
 // 只关一边：另一边照常
 api.updateSettings({cardBirthday:false});s=api.getState();
 assert.deepEqual(cardEvents(s),[]);assert.equal(s.events.filter(e=>e.title==='苏白生日').length,1);
 api.updateSettings({cardBirthday:true});
});

test('0.1.41 真实宿主：剧情里认出同一个人的生日只留一条；同一天别人的剧情生日不吞角色卡生日',async()=>{
 const {api,mk,go}=await host();
 const card={description:'生日：3月14日'};
 const a=mk('a','a.png','2026-03-14',card);a.chat[0].mes='2026-03-14。今天是林夏的生日。';
 let s=go(a);
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>e.title),['林夏的生日'],'same person: the story one');
 const b=mk('b','b.png','2026-03-14',card);b.chat[0].mes='2026-03-14。今天是苏白的生日。';
 s=go(b);
 assert.deepEqual(s.events.filter(e=>e.type==='birthday').map(e=>e.title).sort(),['林夏生日','苏白的生日'],'different person on the same day: both kept');
});

test('0.1.41 旧存档：显式关过的照旧关着；没设过的按新的默认开',async()=>{
 const {api,mk,go}=await host();
 const a=mk('a','a.png','2026-03-10',{description:'生日：3月14日'});a.personaDescription='我的生日：8月8日';
 a.extensionSettings.ruchang={settings:{cardBirthday:false,onboardingDone:true},personas:{}};
 let s=go(a);
 assert.deepEqual(cardEvents(s),[],'an explicit off wins');
 assert.equal(s.events.filter(e=>e.source==='persona').length,1,'never set: on');
 assert.equal(s.settings.cardBirthday,false);assert.equal(s.settings.personaBirthday,true);
});
