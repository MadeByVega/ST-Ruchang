import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messagesHash} from '../timeline.js';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
const cycleShape=state=>({day:state.cycleInfo?.day,length:state.cycleInfo?.length,phase:state.cycleInfo?.phase,daysUntilNextPeriod:state.cycleInfo?.daysUntilNextPeriod,reactions:state.cycleInfo?.reactions});
const cycleDateShape=state=>({...cycleShape(state),nextPeriodDate:state.cycleInfo?.nextPeriodDate});
const assertOneDay=(before,after)=>{assert.equal(after.daysUntilNextPeriod,before.daysUntilNextPeriod===1?after.length:before.daysUntilNextPeriod-1);assert.equal(after.day,before.day===before.length?1:before.day+1);};
const addDate=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);

async function host(){
 const handlers={},listeners={},shared={};let active,smartReply='{"storyDate":"2032-05-20","events":[]}',memoryDate=null,memoryBound=true,modelCalls=0;
 const mk=(id,chat)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色甲',avatar:`${id}.png`}],name1:'玩家甲',name2:'角色甲',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
  generateRaw:async()=>{modelCalls++;return smartReply;},chatCompletionSettings:{chat_completion_source:'openai'},ChatCompletionService:{sendRequest:async()=>{modelCalls++;return smartReply;}},eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',MESSAGE_SENT:'sent',MESSAGE_EDITED:'edited',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona'},eventSource:{on:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){}});
 active=mk('none',[]);active.chatId=undefined;
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.window={addEventListener:(type,fn)=>listeners[type]=fn};globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(index){
  const date=memoryDate instanceof Map?memoryDate.get(index):memoryDate;
  if(!date||!active?.chatId)return null;const message=active.chat[index];
  return {apiVersion:1,chat:{id:active.chatId,length:active.chat.length},floor:index,role:'assistant',swipe_id:memoryBound?message?.swipe_id:undefined,omitted:false,
   memory:{valid:true,swipe_id:memoryBound?message?.swipe_id:undefined,timeEnd:date}};
 }};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${PERSONA}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(s%2Cm%2Ct%2Cmsgs)%7Breturn%20%7Bchat_completion_source%3A(s%26%26s.chat_completion_source)%7C%7C%22openai%22%2Cmodel%3Am%7C%7C%22mock-model%22%2Cmessages%3Amsgs%2Cstream%3Atrue%7D%3B%7D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__cycleCalibrationApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 globalThis.__cycleTimelineCalls=0;
 const timelineUrl=new URL('../timeline.js?v=0.1.52-beta.1',import.meta.url).href;
 const timelineWrapper=`data:text/javascript,${encodeURIComponent(`import * as timeline from "${timelineUrl}";export * from "${timelineUrl}";export function deriveTimelineWithMessageDates(...args){globalThis.__cycleTimelineCalls++;return timeline.deriveTimelineWithMessageDates(...args);}`)}`;
 source=source.replace(/'\.\/timeline\.js\?v=[^']+'/,`'${timelineWrapper}'`);
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__cycleCalibrationApi,persona=await import(PERSONA);
 const go=context=>{active=context;handlers.chat?.();return api.getState();};
 const configure=()=>api.updateCycle({seed:'synthetic-cycle',length:28,periodLength:5,regularity:'irregular',variationDays:3});
 const emitMemory=async revision=>{listeners['st-baibai-book:changed']?.({type:'st-baibai-book:changed',detail:{type:'scene',revision,chatId:active.chatId}});await Promise.resolve();};
 return {api,mk,go,configure,handlers,listeners,persona,shared,emitMemory,setSmart:value=>smartReply=value,setMemory(value,bound=true){memoryDate=value;memoryBound=bound;},get active(){return active;},set active(value){active=value;},get modelCalls(){return modelCalls;},get timelineCalls(){return globalThis.__cycleTimelineCalls;}};
}

test('无记忆无智能：首次正文校准平移普通不规律周期，后续日期差继续推进，撤回和重开一致',async()=>{
 const h=await host(),chat=h.mk('body',[{mes:'普通开场。',is_user:false}]);h.go(chat);h.configure();
 let state=h.api.getState();assert.equal(state.dateEstimated,true);
 chat.chat.push({mes:'次日。',is_user:false});h.handlers.received?.(1,'normal');state=h.api.getState();
 const current=cycleShape(state),estimatedDate=state.storyDate,storedCycle=JSON.stringify(chat.chatMetadata.ruchang.cycle);
 chat.chat.push({mes:'十日后。',is_user:false});h.handlers.received?.(2,'normal');const expectedFuture=cycleShape(h.api.getState());
 chat.chat.pop();h.handlers.deleted?.();assert.deepEqual(cycleShape(h.api.getState()),current);
 chat.chat.push({mes:'2031-04-10。',is_user:false});h.handlers.received?.(2,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2031-04-10');assert.equal(state.dateEstimated,false);assert.deepEqual(cycleShape(state),current,'calibration day keeps the estimated phase');
 assert.equal(JSON.stringify(chat.chatMetadata.ruchang.cycle),storedCycle,'runtime projection writes no cycle fields');
 chat.chat.push({mes:'2031-04-20。',is_user:false});h.handlers.received?.(3,'normal');state=h.api.getState();
 assert.deepEqual(cycleShape(state),expectedFuture,'later explicit difference advances instead of freezing');
 const reopened=h.mk('body',structuredClone(chat.chat));reopened.chatMetadata=structuredClone(chat.chatMetadata);h.go(reopened);assert.deepEqual(cycleShape(h.api.getState()),expectedFuture,'reopen is deterministic');
 h.active=chat;h.handlers.chat?.();chat.chat.splice(2);h.handlers.deleted?.();state=h.api.getState();
 assert.equal(state.storyDate,estimatedDate);assert.equal(state.dateEstimated,true);assert.deepEqual(cycleShape(state),current,'withdrawing calibration returns to the same estimate');
});

test('无证据智能日期不接管；既有智能锚点仍兼容并缓存影子时间线',async()=>{
 const h=await host(),chat=h.mk('smart',[{mes:'普通开场。',is_user:false}]);h.go(chat);h.configure();
 let state=h.api.getState(),before=cycleShape(state),storedCycle=JSON.stringify(chat.chatMetadata.ruchang.cycle);
 h.api.updateSettings({smartEnabled:true,smartAutoEnabled:true});await h.api.recognizeOnce();state=h.api.getState();
 assert.equal(state.storyDate,null);assert.notEqual(state.storyDate,'2032-05-20');
 assert.equal(JSON.stringify(chat.chatMetadata.ruchang.cycle),storedCycle);assert.equal(h.modelCalls,1);
 chat.chatMetadata.ruchang.smart=[{index:1,prefix:messagesHash(chat.chat),storyDate:'2032-05-20',events:[]}];h.handlers.edited?.();state=h.api.getState();
 assert.equal(state.storyDate,'2032-05-20');assert.equal(state.dateEstimated,false);
 const anchoredCycle=cycleShape(state);assert.equal(JSON.stringify(chat.chatMetadata.ruchang.cycle),storedCycle,'smart anchor projection does not rewrite stored cycle');
 const cachedCalls=h.timelineCalls;for(let i=0;i<5;i++)h.api.getState();assert.equal(h.timelineCalls,cachedCalls,'cached state does not rebuild the smart shadow');
 chat.chat.push({mes:'继续叙事。',is_user:false});h.handlers.received?.(1,'normal');state=h.api.getState();assert.equal(state.storyDate,'2032-05-20');assert.deepEqual(cycleShape(state),anchoredCycle);assert.ok(h.timelineCalls>cachedCalls,'message change invalidates both cached timelines');
 const refreshedCalls=h.timelineCalls;for(let i=0;i<3;i++)h.api.getState();assert.equal(h.timelineCalls,refreshedCalls,'new cache remains stable');
 h.api.updateSettings({smartEnabled:false,smartAutoEnabled:false});assert.deepEqual(cycleShape(h.api.getState()),before,'saved smart fact stays out of local mode when the switch closes');
 assert.equal(h.api.getState().dateEstimated,true);assert.notEqual(h.api.getState().storyDate,'2032-05-20');
 const personaA=cycleShape(h.api.getState());h.persona.setAvatar('persona-b.png');h.handlers.persona?.();h.persona.setAvatar('persona-a.png');h.handlers.persona?.();
 assert.deepEqual(cycleShape(h.api.getState()),personaA,'switching away and back is deterministic');
 chat.chatMetadata.ruchang.smart=[];h.handlers.edited?.();state=h.api.getState();assert.equal(state.dateEstimated,true);assert.deepEqual(cycleShape(state),before);
});

test('共享周期只做运行时投影，不把校准写回共享档案',async()=>{
 const h=await host(),chat=h.mk('shared',[{mes:'普通开场。',is_user:false}]);h.go(chat);h.api.updateSettings({personaSharing:true});h.configure();
 let state=h.api.getState(),before=cycleShape(state),stored=JSON.stringify(h.shared.ruchang.personas);
 chat.chat.push({mes:'2035-08-09。',is_user:false});h.handlers.received?.(1,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2035-08-09');assert.deepEqual(cycleShape(state),before);assert.equal(JSON.stringify(h.shared.ruchang.personas),stored);
});

test('连续两楼记忆日期与首次记忆后的正文次日都只校准一次并继续推进',async()=>{
 const h=await host(),chat=h.mk('memory-sequence',[{mes:'普通楼一。',is_user:false}]);h.setMemory(new Map([[0,'2036-09-10']]));h.go(chat);h.configure();h.api.updateSettings({readMemoryPlugins:true});
 let state=h.api.getState(),first=cycleShape(state);assert.equal(state.storyDate,'2036-09-10');
 chat.chat.push({mes:'普通楼二。',is_user:false});h.setMemory(new Map([[0,'2036-09-10'],[1,'2036-09-11']]));h.handlers.received?.(1,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2036-09-11');assertOneDay(first,cycleShape(state));
 const consecutive = new Map([[0,'2036-09-10'],[1,'2036-09-11']]);
 for(let i=2;i<16;i++) {
  const previous=cycleShape(state),nextDate=`2036-09-${10+i}`;
  chat.chat.push({mes:`连续场景${i}。`,is_user:false});consecutive.set(i,nextDate);h.setMemory(consecutive);
  h.handlers.received?.(i,'normal');state=h.api.getState();assert.equal(state.storyDate,nextDate);assertOneDay(previous,cycleShape(state));
 }
 const body=h.mk('memory-body',[{mes:'普通楼一。',is_user:false}]);h.setMemory(new Map([[0,'2037-10-20']]));h.go(body);h.configure();
 state=h.api.getState();first=cycleShape(state);assert.equal(state.storyDate,'2037-10-20');
 body.chat.push({mes:'2037-10-21。',is_user:false});h.handlers.received?.(1,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2037-10-21');assertOneDay(first,cycleShape(state));
 const laterMemories=new Map([[0,'2037-10-20']]);
 for(let i=2;i<16;i++) {
  const previous=cycleShape(state),date=addDate('2037-10-20',i);
  body.chat.push({mes:`后续场景${i}。`,is_user:false});laterMemories.set(i,date);h.setMemory(laterMemories);h.handlers.received?.(i,'normal');state=h.api.getState();
  assert.equal(state.storyDate,date);assertOneDay(previous,cycleShape(state));
 }
});

test('开场记忆日期被首回合明确日期纠正时只校准一次；相对推进、晚到记忆和撤回保持顺序',async()=>{
 const h=await host(),chat=h.mk('opening-memory',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true}]);h.setMemory(new Map([[0,'2038-04-10']]));h.go(chat);h.configure();h.api.updateSettings({readMemoryPlugins:true});
 let state=h.api.getState(),opening=cycleShape(state);assert.equal(state.storyDate,'2038-04-10');
 chat.chat.push({mes:'2038-04-14。仍在原处。',is_user:false});h.handlers.received?.(2,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2038-04-14');assert.deepEqual(cycleShape(state),opening,'conflicting opening memory is a correction, not four elapsed days');
 chat.chat.pop();h.handlers.deleted?.();state=h.api.getState();assert.equal(state.storyDate,'2038-04-10');assert.deepEqual(cycleShape(state),opening,'withdrawal restores the memory calibration');
 const relative=h.mk('opening-relative',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true}]);h.setMemory(new Map([[0,'2038-05-10']]));h.go(relative);h.configure();opening=cycleShape(h.api.getState());
 relative.chat[1].mes='次日。';relative.chat.push({mes:'2038-05-11。仍在原处。',is_user:false});h.handlers.edited?.();h.handlers.received?.(2,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2038-05-11');assertOneDay(opening,cycleShape(state),'explicit relative progress must not be collapsed into a correction');
 const overnight=h.mk('opening-overnight',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true}]);h.setMemory(new Map([[0,'2038-05-20']]));h.go(overnight);h.configure();opening=cycleShape(h.api.getState());
 overnight.chat[1].mes='23:30～00:30。';overnight.chat.push({mes:'2038-05-21。仍在原处。',is_user:false});h.handlers.edited?.();h.handlers.received?.(2,'normal');state=h.api.getState();
 assert.equal(state.storyDate,'2038-05-21');assertOneDay(opening,cycleShape(state),'a real overnight range must advance');
 const late=h.mk('opening-late',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true},{mes:'2038-06-14。仍在原处。',is_user:false}]);h.setMemory(null);h.go(late);h.configure();
 state=h.api.getState();const beforeMemory=cycleDateShape(state);assert.equal(state.storyDate,'2038-06-14');
 h.setMemory(new Map([[0,'2038-06-10']]));await h.emitMemory(20);state=h.api.getState();
 assert.equal(state.storyDate,'2038-06-14');assert.deepEqual(cycleDateShape(state),beforeMemory,'late opening memory does not introduce elapsed days or move the next date');
 await h.emitMemory(20);await h.emitMemory(21);state=h.api.getState();assert.equal(state.storyDate,'2038-06-14');assert.deepEqual(cycleDateShape(state),beforeMemory,'duplicate and repeated changed notices are idempotent');
 late.chat.push({mes:'2038-06-15。',is_user:false});h.handlers.received?.(3,'normal');state=h.api.getState();const nextDay=cycleDateShape(state);assert.equal(state.storyDate,'2038-06-15');assertOneDay(beforeMemory,nextDay);assert.equal(nextDay.nextPeriodDate,beforeMemory.nextPeriodDate);
 const emptyReply=h.mk('opening-late-empty',[{mes:'普通开场。',is_user:false},{mes:'继续。',is_user:true},{mes:'次日，仍在原处。',is_user:false}]);h.setMemory(null);h.go(emptyReply);h.configure();
 state=h.api.getState();const estimated=cycleShape(state);assert.equal(state.dateEstimated,true);
 h.setMemory(new Map([[0,'2038-07-10']]));await h.emitMemory(30);state=h.api.getState();const filled=cycleDateShape(state);
 assert.equal(state.storyDate,'2038-07-11');assert.deepEqual(cycleShape(state),estimated,'late opening memory preserves relative cycle progress');
 assert.equal(filled.nextPeriodDate,addDate(state.storyDate,filled.daysUntilNextPeriod),'the next period date follows the filled story date');
});

test('同地 NOW 状态栏、纯时间、场内移动及隐藏或非当前模板不把开场纠正误判为跨日',async()=>{
 const h=await host();h.api.updateSettings({readMemoryPlugins:true});
 const cases=[
  ['same-now','<mise-en-scene>NOW｜云汀·望月楼·寝殿｜20:00</mise-en-scene>\n普通开场。','<bbs_end>NOW｜云汀·望月楼·寝殿｜21:00｜2038-08-14</bbs_end>\n仍在原处。'],
  ['time-only','NOW｜20:00\n普通开场。','NOW｜21:00｜2038-08-14\n仍在原处。'],
  ['local-move','NOW｜云汀·望月楼·寝殿｜20:00\n普通开场。','她离开床边，来到窗边；房间另一边摆着矮柜，各自回到座位，仍在寝殿。\nNOW｜云汀·望月楼·窗边｜21:00｜2038-08-14'],
  ['hidden-draft','NOW｜云汀·望月楼｜20:00\n普通开场。','<draft>四天后离开王宫，前往边城。</draft>\nNOW｜云汀·望月楼｜21:00｜2038-08-14'],
  ['non-current-template','NOW｜云汀·望月楼｜20:00\n普通开场。','计划｜次日离开王宫前往边城\n回忆：四天后抵达边城。\nNOW｜云汀·望月楼｜21:00｜2038-08-14'],
 ];
 let revision=100;
 for(const [id,opening,reply] of cases) {
  const chat=h.mk(id,[{mes:opening,is_user:false},{mes:'继续。',is_user:true},{mes:reply,is_user:false}]);h.setMemory(null);h.go(chat);h.configure();
  let state=h.api.getState();const before=cycleDateShape(state);assert.equal(state.storyDate,'2038-08-14',id);
  h.setMemory(new Map([[0,'2038-08-10']]));await h.emitMemory(revision++);state=h.api.getState();
  assert.equal(state.storyDate,'2038-08-14',id);assert.deepEqual(cycleDateShape(state),before,`${id} must remain one opening calibration`);
 }
 const moved=h.mk('real-scene-change',[{mes:'NOW｜云汀·望月楼｜20:00\n普通开场。',is_user:false},{mes:'继续。',is_user:true}]);h.setMemory(new Map([[0,'2038-09-10']]));h.go(moved);h.configure();
 const atOpening=cycleShape(h.api.getState());moved.chat.push({mes:'场景切换至边城。\nNOW｜边城·驿站｜21:00｜2038-09-14',is_user:false});h.handlers.received?.(2,'normal');const changed=h.api.getState();
 assert.equal(changed.storyDate,'2038-09-14');assert.notDeepEqual(cycleShape(changed),atOpening,'a real scene change keeps the elapsed date difference');
 const statusMoved=h.mk('structured-scene-change',[{mes:'NOW｜云汀·望月楼｜20:00\n普通开场。',is_user:false},{mes:'继续。',is_user:true}]);h.setMemory(new Map([[0,'2038-10-10']]));h.go(statusMoved);h.configure();
 const beforeMove=cycleShape(h.api.getState());statusMoved.chat.push({mes:'NOW｜边城·驿站｜21:00｜2038-10-14',is_user:false});h.handlers.received?.(2,'normal');const afterMove=h.api.getState();
 assert.equal(afterMove.storyDate,'2038-10-14');assert.notDeepEqual(cycleShape(afterMove),beforeMove,'different structured locations remain real scene-change evidence');
});

test('延后有效记忆校准保留阶段；无绑定多候选页不参与校准',async()=>{
 const h=await host(),chat=h.mk('memory',[{mes:'普通开场。',is_user:false}]);h.go(chat);h.configure();h.api.updateSettings({readMemoryPlugins:true});
 let state=h.api.getState(),before=cycleShape(state);assert.equal(state.dateEstimated,true);
 h.setMemory('2033-06-15');await h.emitMemory(1);state=h.api.getState();
 assert.equal(state.storyDate,'2033-06-15');assert.equal(state.dateEstimated,false);assert.deepEqual(cycleShape(state),before);
 const ambiguous=h.mk('ambiguous',[{mes:'普通开场。',is_user:false,swipes:['甲','乙'],swipe_id:1}]);h.setMemory('2034-07-16',false);h.active=ambiguous;h.handlers.chat?.();h.configure();
 before=cycleShape(h.api.getState());await h.emitMemory(2);state=h.api.getState();
 assert.equal(state.dateEstimated,true);assert.deepEqual(cycleShape(state),before);assert.equal(state.memorySource,null,'unbound multi-candidate memory stays rejected');
});
