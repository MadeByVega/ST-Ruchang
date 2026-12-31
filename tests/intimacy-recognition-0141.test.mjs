import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DEFAULT_INTIMACY_WORDS,intimacyBelongs,intimacyEvent,intimacyOf,intimacyWordsOf,isPregnancyOpportunity,smartIntimacyBelongs} from '../cycle.js';
import {recognize,parseSmartResult} from '../smart.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

test('0.1.41 本地识别：问号、标签、否定都只看那一句；思考、代码、示例、引用块、回忆段落整段不算',()=>{
 const yes=t=>assert.ok(intimacyEvent(t),t), no=t=>assert.equal(intimacyEvent(t),null,t);
 yes('我们做了爱。你还好吗？');
 yes('我们没有吵架。我们做了爱。');
 yes('<content>我们做了爱。</content>');
 yes('【NOW 3月5日 夜】\n我们做了爱。');
 yes('（他笑了笑）我们做了爱。');
 yes('【回忆】\n那时很冷。\n\n我们做了爱。');
 no('<think>我们做了爱。</think>今天下雨。');
 no('<thinking>\n我们做了爱。');
 no('<!-- 我们做了爱。 -->今天下雨。');
 no('```\n我们做了爱。\n```');
 no('`我们做了爱。`');
 no('示例：我们做了爱。\n今天下雨。');
 no('> 我们做了爱。');
 no('assistant: 我们做了爱。');
 no('【回忆】\n我们做了爱。\n今天下雨。');
 no('（回忆）我们做了爱。');
 no('回忆：我们做了爱。');
 no('我们做了爱吗？');
 no('“我们做了爱。”');
 no('{{user}}和我们做了爱。');
 no('如果我们做了爱，会怎样。');
 no('我想起我们做了爱的那晚。');
 // 原有的反例照旧
 for(const t of ['我们没有发生关系。','我们还没发生性关系。','我们准备发生性关系。','系统提示：我们发生了关系。','我们发生了关系的说法是假的。','````\n我们发生了关系。\n````'])no(t);
 // 另加的说法也按句子看
 assert.ok(intimacyEvent('他们一夜缠绵。他问你还好吗？',['一夜缠绵']));
 assert.equal(intimacyEvent('他们会一夜缠绵吗？',['一夜缠绵']),null);
});

test('0.1.41 明写的措施：戴了/没戴、没有避孕、套破了分得清；“没戴套”“没有避孕”不当作否定这次亲密',()=>{
 assert.deepEqual(intimacyEvent('我们做了爱，他戴了套。'),{protection:true});
 assert.deepEqual(intimacyEvent('我们做了爱，他射在了外面。'),{protection:true});
 assert.deepEqual(intimacyEvent('我们做了爱，他没戴套。'),{protection:false});
 assert.deepEqual(intimacyEvent('我们做了爱，没有采取避孕措施。'),{protection:false});
 assert.deepEqual(intimacyEvent('我们做了爱。套套破了。'),{protection:false});
 assert.deepEqual(intimacyEvent('我们做了爱。'),{protection:null});
 assert.deepEqual(intimacyEvent('我们做了爱，却没有安全感。'),null,'没有 here is not about protection');
 assert.equal(isPregnancyOpportunity('我们做了爱，他戴了套。'),false,'old interface: a protected scene is not an opportunity');
 assert.equal(isPregnancyOpportunity('我们做了爱，他没戴套。'),true);
});

test('本地措施看实际使用：射在套里、没用、破损和再次无保护与单纯提及分开',()=>{
 for(const [text,protection] of [
  ['我们发生了关系。全程戴套，内射在套里。',true],
  ['我们发生了关系。他把精液射进了保险套里。',true],
  ['我们发生了关系。他用了一只安全套。',true],
  ['我们发生了关系。他把安全套戴上了。',true],
  ['我们发生了关系。旁边的抽屉里放着安全套。',null],
  ['我们发生了关系。他买了安全套。',null],
  ['我们发生了关系。他拿出一只安全套。',null],
  ['我们发生了关系。他看见床边有一盒没用过的安全套。',null],
  ['我们发生了关系，他提议戴套。',null],
  ['我们发生了关系，他只提到安全套。',null],
  ['我们发生了关系。未用的安全套还在袋里。',null],
  ['我们发生了关系。安全套没破。',null],
  ['我们发生了关系。全程戴套，内射在套里，但套破了。',false],
  ['我们发生了关系。他戴了安全套但套滑脱了。',false],
  ['我们发生了关系。没有内射，但安全套滑脱了。',false],
  ['我们发生了关系。他没有用安全套。',false],
  ['我们发生了关系。全程戴套，内射在套里。后来我们又来了一次，没戴套。',false],
  ['我们发生了关系。第一次没有内射。第二次没做任何避孕措施。',false],
  ['我们发生了关系。他没戴套，但没有内射。',true],
  ['我们发生了关系。他体外射精了。',true],
 ]) assert.deepEqual(intimacyEvent(text),{protection},text);
});

test('0.1.41 梦里：只有这张卡写明“梦里的也算”才认，仍要明写发生了关系；不凭体液之类的描写推断',()=>{
 const dream={dream:true};
 assert.equal(intimacyEvent('梦里，我们做了爱。'),null);
 assert.deepEqual(intimacyEvent('梦里，我们做了爱。',[],true,dream),{protection:null,dream:true});
 assert.deepEqual(intimacyEvent('我们在梦里做了爱。',[],true,dream),{protection:null,dream:true});
 assert.equal(intimacyEvent('【梦境】\n我们做了爱。'),null);
 assert.ok(intimacyEvent('【梦境】\n我们做了爱。',[],true,dream));
 assert.equal(intimacyEvent('【回忆】\n我们做了爱。',[],true,dream),null,'dreams on still keep memories out');
 for(const t of ['醒来时床单上残留着体液，像是真的发生过什么。','醒来时腿间黏腻，体液的痕迹还在。','梦里缠绵了一整夜，醒来身上还有痕迹。'])
  assert.equal(intimacyEvent(t,[],true,dream),null,t);
 assert.deepEqual(intimacyEvent('我们做了爱。',[],true,dream),{protection:null},'an ordinary scene is not a dream');
});

test('0.1.41 智能识别：只在原请求里加 intimacy 字段；亲密记录关着就不问；没给、给错分得清；不带卡设',async()=>{
 const prompts=[];let reply='{"storyDate":null,"events":[],"intimacy":{"happened":true,"protection":"no","dream":false}}';
 const c=withDirectMock({generateRaw:async({prompt})=>{prompts.push(prompt);return reply;}});
 const messages=[{mes:'他们一夜缠绵。'}];
 let r=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},messages);
 assert.equal(prompts.length,1,'one request only');
 assert.match(prompts[0],/"intimacy"/);assert.deepEqual(r.intimacy,{happened:true,protection:false,dream:false});
 reply='{"storyDate":null,"events":[]}';r=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},messages);assert.deepEqual(r.intimacy,{missing:true});
 reply='{"storyDate":null,"events":[],"intimacy":"yes"}';r=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},messages);assert.deepEqual(r.intimacy,{invalid:true});
 reply='{"storyDate":null,"events":[],"intimacy":{"happened":true}}';
 r=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true,intimacyRecord:false},messages);
 assert.doesNotMatch(prompts.at(-1),/intimacy/,'recording off: not asked');assert.equal(Object.hasOwn(r,'intimacy'),false,'and not accepted');
 assert.equal(prompts.length,4);
 assert.deepEqual(parseSmartResult('{"storyDate":null,"events":[],"intimacy":{"happened":false,"protection":"unknown"}}').intimacy,{happened:false,protection:null,dream:false});
 // 识别指令不挤占正文；开关两侧都只发同一轮最后 20000 字符。
 const long=Array.from({length:8},(_,i)=>({mes:String(i).repeat(3000)}));
 const off=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true,intimacyRecord:false},long);
 const on=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},long);
 assert.equal(prompts.length,6);
 assert.equal(off.inputChars,20000);assert.equal(on.inputChars,20000);
 assert.equal(prompts.at(-1).split('剧情：\n')[1],prompts.at(-2).split('剧情：\n')[1]);
 assert.equal(prompts.at(-1).split('剧情：\n')[1].replace(/\D/g,''),long.map(m=>m.mes).join('').slice(-20000));
});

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
const yesReply=(protection='no',dream=false)=>JSON.stringify({storyDate:'2026-03-10',dateEvidence:{kind:'exact',value:'2026-03-10'},events:[],intimacy:{happened:true,protection,dream}});
const meta=c=>c.chatMetadata.ruchang;

test('0.1.41 真实宿主：本地没认出时智能识别补上并按那天判；本地明确的、玩家删过的优先；不另发请求、不带卡设',async()=>{
 const {api,mk,go,say,prompts,setReply}=await host();
 const a=mk('a','a.png','2026-03-10');go(a);api.updateSettings({smartEnabled:true});
 api.updateCycle({enabled:true,seed:'s',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(a,'他们一夜缠绵。');
 assert.deepEqual(api.getState().intimacy.days,{},'the local words do not cover it');
 setReply(yesReply('no'));await api.recognizeOnce();
 assert.equal(prompts.length,1,'the one recognition request');
 assert.doesNotMatch(prompts[0],/卡设秘密/,'card settings are not sent');
 let s=api.getState();
 assert.equal(s.intimacy.days['2026-03-10'].smart,1);
 assert.equal(meta(a).intimacyRecords[0].source,'smart');assert.equal(meta(a).intimacyRecords[0].protection,false);
 assert.equal(s.cycle.pregnancy.conceivedDate,null,'仅含糊亲密不自动判孕');
 // 再识别一次同一条：不重复记、不再判
 await api.recognizeOnce();assert.equal(meta(a).intimacyRecords.length,1);assert.equal(meta(a).pregnancyAttempts?.length||0,0);
 // 本地明确的优先：同一条消息模型说法不同也不改
 const b=mk('b','b.png','2026-03-10');go(b);
 say(b,'我们做了爱，他戴了套。');
 assert.equal(meta(b).intimacyRecords[0].protection,true);
 setReply(yesReply('no'));await api.recognizeOnce();
 assert.equal(meta(b).intimacyRecords.length,1);assert.equal(meta(b).intimacyRecords[0].source,'story');assert.equal(meta(b).intimacyRecords[0].protection,true);
 // 玩家删过的优先
 api.removeIntimacy('2026-03-10');await api.recognizeOnce();
 assert.deepEqual(api.getState().intimacy.days,{},'a deleted record is not brought back by the model');
 // 模型说“没有”：什么都不记，也不提示错误
 const d=mk('d','d.png','2026-03-10');go(d);say(d,'今天下雨。');
 setReply(JSON.stringify({storyDate:null,events:[],intimacy:{happened:false}}));await api.recognizeOnce();
 s=api.getState();assert.deepEqual(s.intimacy.days,{});assert.equal(s.intimacy.smartNote,'');
});

test('0.1.41 真实宿主：模型说在梦里，只有这张卡开了“梦里的也算”才记；没给、给错有单独一行说明',async()=>{
 const {api,mk,go,say,setReply}=await host();
 const a=mk('a','a.png','2026-03-10');go(a);api.updateSettings({smartEnabled:true,smartAutoEnabled:true});
 say(a,'2026-03-10。梦里他们缠绵了一夜。');
 setReply(yesReply('unknown',true));await api.recognizeOnce();
 let s=api.getState();
 assert.deepEqual(s.intimacy.days,{});assert.equal(s.intimacy.smartNote,'上次是梦境、幻境等特殊场景，这张卡未开启计入，没有记录。');
 api.setCardDream(true);await api.recognizeOnce();
 s=api.getState();assert.equal(s.intimacy.days['2026-03-10'].smart,1);assert.equal(s.intimacy.smartNote,'');
 setReply('{"storyDate":"2026-03-10","dateEvidence":{"kind":"exact","value":"2026-03-10"},"events":[]}');await api.recognizeOnce();
 assert.match(api.getState().intimacy.smartNote,/智能识别没给出亲密结果，这一轮未记录亲密/);
 setReply('{"storyDate":"2026-03-10","dateEvidence":{"kind":"exact","value":"2026-03-10"},"events":[],"intimacy":[1]}');await api.recognizeOnce();
 assert.match(api.getState().intimacy.smartNote,/格式不对，这一轮未记录亲密/);
 // 旧单开关存档只保留梦境提醒说明，不把旧智能结果接进真实模式。
 const legacy=mk('legacy','legacy.png','2026-03-10');go(legacy);api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
 setReply(yesReply('unknown',true));await api.recognizeOnce();
 assert.equal(api.getState().intimacy.smartNote,'上次是梦境、幻境等特殊场景，这张卡未开启计入，没有记录。');
 setReply('{"storyDate":null,"events":[]}');await api.recognizeOnce();
 assert.match(api.getState().intimacy.smartNote,/照本地识别记/);
 api.updateSettings({smartEnabled:false});assert.equal(api.getState().intimacy.smartNote,'','smart off: no note');
});

test('0.1.41 本地：这张卡开了“梦里的也算”，剧情里梦中明写的亲密照样记；没开不记',async()=>{
 const {api,mk,go,say}=await host();
 const a=mk('a','a.png','2026-03-10');go(a);
 say(a,'梦里，我们做了爱。');assert.deepEqual(api.getState().intimacy.days,{});
 api.setCardDream(true);
 say(a,'梦里，我们做了爱。醒来身上还有痕迹。');assert.equal(api.getState().intimacy.days['2026-03-10'].story,1);
});


test('0.1.41-beta.2 本地识别：小说常见的第三人称明写也算；同床、拥抱、猜测、回忆、旁观都不算',()=>{
 for(const t of ['他们发生了关系。','两人终于做了爱。','乙蓝与丁紫棠发生了关系，窗外下着雨。','这一夜，他和她圆了房。','他们共度春宵。'])assert.ok(intimacyEvent(t),t);
 for(const t of ['他们同床共枕，一夜无话。','两人相拥而眠。','他们睡在了一起。','他们好像发生了关系。','她以为他们发生了关系。','他们似乎做了爱。','她看着他和丁紫棠发生了关系。','我想我和你发生了关系。','回忆里，他们发生了关系。','“他们做了爱。”'])assert.equal(intimacyEvent(t),null,t);
 // 归属照旧：只有写明“射入某人体内”这类说法才指定是谁
 assert.equal(intimacyEvent('乙蓝与丁紫棠发生了关系。').protection,null);
});


test('0.1.41-beta.2 明写没有内射算措施：未/没有/没/并未/不内射、没有射在里面；否定片段不再当成内射，也不让整句被当成“没发生”',()=>{
 for(const t of ['我们发生了关系，未内射。','我们发生了关系，没有内射。','我们做了爱，他没内射。','我们做了爱，并未内射。','我们做了爱，他不内射。','我们做了爱，他没有射在里面。','我们做了爱，并没有射进体内。'])
  assert.deepEqual(intimacyEvent(t),{protection:true},t);
 // 明确肯定照旧是没措施
 for(const t of ['我们做了爱，他内射了。','我们做了爱，射在了里面。','我们发生了关系，没有内射。后来他又射在了里面。'])assert.deepEqual(intimacyEvent(t),{protection:false},t);
 // 避孕措施的否定、没发生、问句和假设照旧
 assert.deepEqual(intimacyEvent('我们做了爱，没有采取避孕措施。'),{protection:false});
 assert.equal(intimacyEvent('我们没有发生关系，也没有内射。'),null);
 assert.equal(intimacyEvent('我们发生了关系，没有内射吗？'),null);
 assert.equal(intimacyEvent('如果我们发生了关系，没有内射。'),null);
 assert.deepEqual(intimacyEvent('我们做了爱，他戴了套。'),{protection:true});
 assert.deepEqual(intimacyEvent('我们做了爱。'),{protection:null});
});

test('本地新语境：长句里有明确动作与双方，或交合处紧邻动作，才算',()=>{
 const long=`${'墙上的钟走得很慢，窗外还下着雨，'.repeat(10)}你们的交合处随着一下一下的抽送而起伏，雨声渐渐小了。`;
 assert.ok(long.length>100);
 for(const text of [long,'你们交合处还连在一起，随后又反复抽插了两下。','你们的交合处仍在律动。',
  '你们依旧紧贴，交合处随着他一次次的抽送而起伏。','我与她交合了两次。','他顶入了你的体内。',
  '风把窗帘掀起，他在你的体内缓缓抽插着。']) {
  assert.deepEqual(intimacyEvent(text),{protection:null},text);
 }
 assert.deepEqual(intimacyEvent('你和他交合了，未内射。'),{protection:true});
 const namedWithdrawal=intimacyEvent('我们做了爱，乙蓝向小甲没内射。');
 assert.equal(intimacyBelongs(namedWithdrawal,{user:'小甲',character:'乙蓝'}),true);
 assert.deepEqual(namedWithdrawal,{protection:true});
 for(const text of ['他在你的体内射了。','他在我体内射精了。','他把精液射进了你的体内。','她对我内射了。']) {
  assert.deepEqual(intimacyEvent(text),{protection:false},text);
 }
 assert.deepEqual(intimacyEvent('你们交合了，他戴了套。灯光投射在了里面。'),{protection:true});
 assert.deepEqual(intimacyEvent('他在我体内抽送了几下。套套破了。'),{protection:false});
});

test('本地新语境：射击、照明、口部、余痕、高潮、回忆和否定不触发',()=>{
 for(const text of ['射。','你们射了。','他射进你的体内。','投射在了里面。','阳光从窗户射进房间。',
  '你们看着光线折射、反射，再照射到墙上。','他端起枪向你射击。','他把精液射进你的嘴里。',
  '他把精液射进你的口腔深处。','你看到精液的痕迹。','他射精了，你只站在门口。','你们达到了高潮。',
  '你们的交合处留有精液。','他们聊过交合处，你见到水面深处的律动。','你们把闩顶入孔中。',
  '你们的交合处紧贴。随后又抽送了两下。','你们只站在门边，交合处随着抽送起伏。','想起当年他在你体内抽插的情形。',
  '回忆里，窗外雨声很大。你们交合了。','我没和他交合。','他没有在你体内射精。',
  '他在你体内射了么？','要是你们交合了，后面再说。','她看见，他在我体内抽插。',
  '“他顶入了你的体内。”','<blockquote>你们交合了。</blockquote>']) {
  assert.equal(intimacyEvent(text),null,text);
  assert.equal(isPregnancyOpportunity(text),false,text);
 }
});

test('本地新语境：明确梦境受当前卡开关控制；醒来后的实事单独判断',()=>{
 for(const text of ['梦里，他在你体内抽送了几下。','【梦境】\n你们的交合处紧贴，仍然连在一起。\n他在你的体内缓缓抽插。',
  '梦里，窗外在下雨。随后你们交合了。','我做了一个梦。\n你们交合了。','你们在梦里交合了。']) {
  assert.equal(intimacyEvent(text),null,text);
  assert.deepEqual(intimacyEvent(text,[],true,{dream:true}),{protection:null,dream:true},text);
 }
 assert.equal(intimacyEvent('梦里你们达到了高潮，醒来时只有精液的痕迹。',[],true,{dream:true}),null);
 assert.deepEqual(intimacyEvent('梦里你们交合了。醒来后他在你体内抽送了几下。'),{protection:null});
 assert.deepEqual(intimacyEvent('我做了一个梦。\n我从梦中醒来。\n他在我体内抽送了几下。'),{protection:null});
});

test('特殊场景沿用卡开关和 dream 标记：场内明确发生才算，换段不等于回归现实',()=>{
 const on={dream:true};
 for(const [text,protection] of [
  ['【幻境】\n周围升起薄雾。\n\n我们做了爱。',null],
  ['我们在全息虚拟世界里发生了性关系，没有内射。',true],
  ['进入意识空间后，你们交合了。',null],
  ['【意识空间】我们发生了关系。全程戴套，内射在套里。',true],
  ['【意识空间】我们发生了关系。回到现实后，安全套滑脱了。',null],
  ['我们戴好头显，随后进入了全息虚拟世界。我们做了爱。',null],
  ['我们做了爱，在幻境里。',null],
  ['在精神连接中，他在你体内射了。',false],
  ['梦里我们做了爱，醒来后现实中并没有发生。',null],
  ['我们走进了幻境。过了一会儿。我们做了爱。回到现实后，他戴了套。',null],
 ]) {
  assert.equal(intimacyEvent(text),null,text);
  assert.deepEqual(intimacyEvent(text,[],true,on),{protection,dream:true},text);
 }
 const names={user:'小甲',character:'乙蓝'};
 assert.equal(intimacyBelongs(intimacyEvent('意识空间：小甲与乙蓝做了爱。',[],true,on),names),true);
 assert.equal(intimacyBelongs(intimacyEvent('意识空间：丁紫棠与丙青做了爱。',[],true,on),names),false);
 assert.equal(intimacyBelongs(intimacyEvent('【幻境】他们共赴云雨。',['共赴云雨'],true,on),names),false);
 assert.equal(intimacyBelongs(intimacyEvent('【幻境】我们共赴云雨。',['共赴云雨'],true,on),names),true);
});

test('特殊场景不把旧事、假设、对话、观察设备或回归现实本身当成场内行为',()=>{
 const on={dream:true};
 for(const text of [
  '【回忆：幻境】\n我们做了爱。', '我回想起在幻境里遇到你。那时我们做了爱。',
  '昨天我们在意识空间里做了爱。','我们曾在精神连接中做了爱。',
  '如果我们进入幻境，我们就做了爱。','【假设】\n精神连接中我们做了爱。',
  '我们聊起了全息虚拟世界里的经历。','她说：“我们在全息虚拟世界里做了爱。”',
  '我们看向头显。屏幕里的全息虚拟世界中，你们交合了。',
  '屏幕正在播放录像，幻境里，我们做了爱。',
  '【全息虚拟世界】\n我们只看了设备上的录像。',
  '【幻境】\n什么也没发生。回到现实后，只记得我们在幻境里做了爱。',
  '我从梦中醒来，床上只有体液的痕迹。',
 ]) for(const options of [{},on]) assert.equal(intimacyEvent(text,[],true,options),null,text);
 for(const [text,protection] of [
  ['【剧本副本】\n我们做了爱。',null],['【异世界】\n我们做了爱。',null],
  ['我们聊起幻境。我们做了爱，后来又聊起幻境。',null],
  ['【幻境】\n我们交合了，他没戴套。\n退出幻境后，我们做了爱，他戴了套。',true],
  ['【精神连接】\n四周十分安静。\n【现实】\n我们做了爱。',null],
 ]) for(const options of [{},on]) assert.deepEqual(intimacyEvent(text,[],true,options),{protection},text);
});

test('特殊场景真实宿主：既有开关按卡生效，关闭时本地不记也不判，打开后仍核对双方',async()=>{
 const {api,mk,go,say}=await host();
 const a=mk('a','a.png','2026-03-10');go(a);
 api.updateCycle({enabled:true,seed:'s',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
 say(a,'我们在全息虚拟世界里做了爱。');
 assert.deepEqual(api.getState().intimacy.days,{});
 assert.equal(meta(a).pregnancyAttempts?.length??0,0);
 api.setCardDream(true);
 say(a,'【意识空间】丁紫棠与丙青做了爱。');
 assert.deepEqual(api.getState().intimacy.days,{});
 assert.equal(meta(a).pregnancyAttempts?.length??0,0);
 say(a,'【意识空间】我们做了爱，他没戴套。');
 assert.equal(api.getState().intimacy.days['2026-03-10'].story,1);
 assert.equal(meta(a).pregnancyAttempts.length,1);
 const b=mk('b','b.png','2026-03-10');go(b);
 assert.equal(api.getState().intimacy.dream,false);
 say(b,'【幻境】我们做了爱。');
 assert.deepEqual(api.getState().intimacy.days,{});
});

test('本地先取完整正文，再限可见字数；草稿、状态、引用里的伪正文不算',()=>{
 const draft=`<thinking>${'占位草稿。'.repeat(4100)}<content>我们做了爱，他内射了。</content></thinking>`;
 const prose='屋里很安静。'.repeat(600);
 const tail='你们的交合处紧贴，随后他又抽送了两下。';
 const raw=`${draft}<status>我们做了爱，他内射了。</status><content class="body">${prose}${tail}</content>`;
 assert.ok(raw.length>20000);
 assert.deepEqual(intimacyEvent(raw),{protection:null});
 for(const text of [`${draft}<content>${prose}</content>我们做了爱。`,
  '<content><草稿>我们做了爱。</草稿>屋里很安静。<mise-en-scene>你们交合了。</mise-en-scene></content>',
  '<草稿>我们做了爱。</草稿>屋里很安静。<状态栏>你们交合了。</状态栏>',
  '状态栏｜你们交合了。','> <content>你们交合了。</content>','“<content>你们交合了。</content>”']) {
  assert.equal(intimacyEvent(text),null,text.slice(0,80));
 }
 assert.ok(intimacyEvent('<content>窗外还下着雨。</content><content>你们交合了。</content>'));
});

test('补充词兼容中英文逗号和换行；旧默认名单与旧清单仍只按原字面认',()=>{
 assert.deepEqual(intimacyWordsOf('一夜缠绵，射,共赴云雨\r\n一夜缠绵、爱'),['一夜缠绵','射','共赴云雨']);
 assert.deepEqual(intimacyOf({intimacyWords:'一夜缠绵，射\n共赴云雨'}),{builtin:true,words:['一夜缠绵','射','共赴云雨']});
 assert.deepEqual(DEFAULT_INTIMACY_WORDS,['我们发生了关系','我们发生了性关系','我们做了爱','我们做爱了','我们进行了性行为']);
 const old=intimacyOf({intimacyList:[...DEFAULT_INTIMACY_WORDS,'一夜缠绵'],intimacyWords:['共赴云雨']});
 assert.deepEqual(old,{builtin:false,words:[...DEFAULT_INTIMACY_WORDS,'一夜缠绵']});
 for(const text of ['我们做了爱。','他们一夜缠绵。'])assert.ok(intimacyEvent(text,old.words,old.builtin),text);
 for(const text of ['我和他交合了。','他在我体内射了。','两人共赴云雨。'])assert.equal(intimacyEvent(text,old.words,old.builtin),null,text);
 for(const text of ['你们射了。','你们看光线投射在地上。','他把精液射进你的嘴里。','你们交合了。']){
  assert.equal(intimacyEvent(text,['射'],false),null,text);
 }
 assert.deepEqual(intimacyEvent('他在我体内射了。',['射'],false),{protection:false});
});

test('明确的相对日和时段前缀不挡住后面的明确亲密行为；否定、计划和讨论仍不算',()=>{
 for(const text of [
  '次日，我们发生了关系。',
  '翌日清晨，我们做了爱。',
  '第二天晚上，我们做了爱，全程使用安全套。',
  '当晚，我们进行了性行为。',
 ]) {
  const found=intimacyEvent(text);
  assert.ok(found,text);
  assert.equal(intimacyBelongs(found,{user:'玩家甲',character:'角色甲'}),true,text);
 }
 assert.deepEqual(intimacyEvent('第二天晚上，我们做了爱，全程使用安全套。'),{protection:true});
 for(const text of [
  '次日，我们没有发生关系。',
  '如果第二天晚上我们发生了关系。',
  '翌日清晨，我们讨论了是否发生关系。',
 ]) assert.equal(intimacyEvent(text),null,text);
});

test('“两人交合的部位”只在邻近当前双方代词且名称无第三方冲突时作本地正例',()=>{
 const names={user:'玩家甲',character:'角色甲'};
 const text='你倚在他身侧，两人交合的根部贴合，全程使用安全套。';
 const found=intimacyEvent(text,[],true,{names});
 assert.deepEqual(found,{protection:true});
 assert.equal(intimacyBelongs(found,names),true);
 assert.equal(smartIntimacyBelongs(text,names),true);
 assert.equal(intimacyEvent(text),null,'without current card names the new narrow reading is disabled');
 const direct=intimacyEvent('你倚在他身侧，两人交合了。');
 assert.deepEqual(direct,{protection:null},'the original explicit action remains recognized');
 for(const value of [
  '两人交合的根部贴合。',
  '如果你倚在他身侧，两人交合的根部贴合。',
  '回忆里，你倚在他身侧，两人交合的根部贴合。',
  '你和他讨论两人交合的部位。',
  '“你倚在他身侧，两人交合的根部贴合。”',
 ]) assert.equal(intimacyEvent(value,[],true,{names}),null,value);
 const withThirdParty='你倚在他身侧，两人交合的根部贴合；玩家乙与角色乙发生了关系。';
 const thirdParty=intimacyEvent(withThirdParty,[],true,{names});
 assert.ok(thirdParty,'an explicit NPC event can still be recognized as an event');
 assert.equal(intimacyBelongs(thirdParty,names),false,'the NPC event is never assigned to the current pair');
 const adjacent=`<thinking>未闭合思考
<bbs_start>2026-04-14 20:00</bbs_start>
<content>两人交合的腿根贴合。角色甲看着你，神色温柔。</content>
<bbs_end>2026-04-14 20:30</bbs_end>
<mise-en-scene>\nNOW｜2026-04-14｜20:30\n</mise-en-scene>`;
 assert.ok(intimacyEvent(adjacent,[],true,{names}),'an immediately adjacent current-role gaze completes the pair context');
 for(const text of [
  '两人交合的腿根贴合。角色甲看着屏幕。',
  '两人交合的腿根贴合。角色甲看着你，屏幕里有另一对人在旁边。',
  '两人交合的腿根贴合。路人看着你。',
  '两人交合的腿根贴合。角色甲看着玩家乙。',
 ]) assert.equal(intimacyEvent(text,[],true,{names}),null,text);
 const dream='<content>你倚在他身侧，两人交合的腿根贴合。</content>\n<mise-en-scene>\nNOW｜梦境·夜色\n</mise-en-scene>';
 assert.equal(intimacyEvent(dream,[],true,{names}),null,'a NOW-marked special scene is off by default');
 assert.ok(intimacyEvent(dream,[],true,{dream:true,names}),'the same explicit event counts when special scenes are enabled');
});

test('smart ownership keeps “确实” in the action manner and still rejects named third parties',()=>{
 const names={user:'玩家甲',character:'角色甲'};
 assert.equal(smartIntimacyBelongs('旁白写道，你和他刚刚确实发生了关系。',names),true);
 assert.equal(smartIntimacyBelongs('旁白写道，玩家乙与角色乙刚刚确实发生了关系。',names),false);
});

test('未闭合思考后仅从成对 BBS 正文恢复识别；示例块仍排除，当前双方有效、配角仍拦截',()=>{
 const names={user:'玩家甲',character:'角色甲'};
 const current=`<thinking>示例中的伪正文：<content>玩家乙与角色乙发生了关系。</content>
 - 甲乙<bbs_start>2026-04-14 20:00</bbs_start>
<content>玩家甲与角色甲发生了关系，全程使用安全套。<!-- draft: 玩家乙与角色乙发生了关系。<content>玩家乙与角色乙发生了关系。</content> --></content>
<bbs_end>2026-04-14 20:30</bbs_end>
<mise-en-scene>
NOW｜2026-04-14｜20:30
<content>玩家乙与角色乙发生了关系。</content>
</mise-en-scene>`;
 const found=intimacyEvent(current);
 assert.deepEqual(found,{protection:true});
 assert.equal(intimacyBelongs(found,names),true);
 assert.equal(smartIntimacyBelongs(current,names),true);

 const thirdParty=`<thinking>示例不算正文。
<bbs_start>2026-04-14 20:00</bbs_start>
<content>玩家乙与角色乙发生了关系。</content>
<bbs_end>2026-04-14 20:30</bbs_end>
<mise-en-scene>
NOW｜2026-04-14｜20:30
</mise-en-scene>`;
 const other=intimacyEvent(thirdParty);
 assert.ok(other);
 assert.equal(intimacyBelongs(other,names),false);
 assert.equal(smartIntimacyBelongs(thirdParty,names),false);

 for(const text of [
  '<thinking><content>玩家甲与角色甲发生了关系。</content>',
  '<thinking>示例：\n<examples>\n<bbs_start>2026-04-14</bbs_start>\n<content>玩家甲与角色甲发生了关系。</content>\n<bbs_end>2026-04-14</bbs_end>\n<mise-en-scene>\nNOW｜2026-04-14｜20:30\n</mise-en-scene>\n</examples>',
  '<thinking>示例：\n```html\n<bbs_start>2026-04-14</bbs_start>\n<content>玩家甲与角色甲发生了关系。</content>\n<bbs_end>2026-04-14</bbs_end>\n```',
 ]) {
  assert.equal(intimacyEvent(text),null,text);
  assert.equal(smartIntimacyBelongs(text,names),false,text);
 }
});
