import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {addDays} from '../timeline.js';

test('真实宿主：无日期开场本地补足驱动日历、天候、周期与孕期，开关独立',async()=>{
 const handlers={},shared={};let active,memoryReads=0;
 const mk=(id,chat,extra={})=>{
  const ctx={chatId:id,characterId:0,groupId:null,
   characters:[{name:'阿舟',avatar:'card.png'},{name:'另一卡',avatar:'other.png'}],
   name1:'小满',name2:'阿舟',chat,chatMetadata:{},extensionSettings:shared,
   mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_EDITED:'edited',MESSAGE_DELETED:'deleted',MESSAGE_SWIPED:'swiped',GENERATION_STARTED:'generating'},
   eventSource:{on:(k,fn)=>handlers[k]=fn},
   saveSettingsDebounced(){},saveMetadataDebounced(){},
   setExtensionPrompt(key,text){ctx.sent=text;},...extra};
  return ctx;
 };
 const a=mk('main',[{mes:'乙元一〇三七年暮春 申时',is_user:false}]);active=a;
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};globalThis.location={reload(){}};
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(){memoryReads++;return null;}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__autoDateApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__autoDateApi;
 api.updateSettings({timeEnabled:false,weatherRegion:false,weatherAuto:true,weatherEnabled:true,weatherInject:true,weatherMode:'notice',dateMode:'off'});
 let state=api.getState();
 assert.match(state.storyDate,/^1037-05-\d{2}$/);
 assert.equal(state.dateEstimated,true);assert.equal(state.dateYearKnown,true);assert.equal(state.dateSource,'auto');assert.equal(state.dateMode,'auto');
 assert.equal(state.storyYear,null);assert.equal(state.storyEraYear,'1037');
 assert.equal(state.storyTime,'申时');assert.equal(state.storyDate,'1037-05-03');assert.equal(state.storyDateLabel,'乙元一〇三七年暮春·五月三日');assert.doesNotMatch(state.storyDateLabel,/2000|推算|自动补全|模拟/);
 assert.equal(memoryReads,0);
 // The filled month/day drives the calendar, cycle and weather; hidden region names stay hidden.
 assert.ok(state.cycleInfo);assert.equal(state.cycleInfo.date,state.storyDate);assert.ok(state.cycleInfo.day>0);assert.ok(state.cycleInfo.phase);
 assert.equal(state.weather.regions.length,1);
 const region=state.weather.regions[0];
 assert.equal(region.region,'');assert.equal(region.place,'');assert.ok(region.weather);assert.ok(Number.isFinite(region.temperature));
 assert.doesNotMatch(JSON.stringify(state.weather),/乙元|暮春|北京|上海|地区一/);
 const month=api.getWeatherMonth(state.storyDate.slice(0,7));
 assert.equal(month[state.storyDate].regions[0].weather,region.weather);assert.equal(month[state.storyDate].regions[0].temperature,region.temperature);
 assert.equal(a.sent,state.preview);
 assert.match(state.preview,/当前天候：当前场景：/);assert.doesNotMatch(state.preview,/当前剧情日期/);
 const weatherBefore=JSON.stringify(state.weather),dateBefore=state.storyDate;
 // Date, weather and master switches stay independent.
 api.updateSettings({dateMode:'notice',timeEnabled:true,weatherInject:false});
 state=api.getState();
 assert.match(state.preview,/日期参考：乙元一〇三七年暮春·五月三日 申时。以正文中的日期和节日为准。/);assert.doesNotMatch(state.preview,/推算|模拟|当前天候|℃/);assert.doesNotMatch(state.preview,/2000/);
 api.updateSettings({dateMode:'off',weatherInject:true});
 state=api.getState();assert.doesNotMatch(state.preview,/当前剧情日期/);assert.match(state.preview,/当前天候：/);
 api.updateSettings({injectEnabled:false});
 state=api.getState();assert.equal(state.preview,'');assert.equal(a.sent,'');
 api.updateSettings({injectEnabled:true,timeEnabled:false});
 // Refresh, no-date reply and withdrawal keep the stable result; an explicit next day advances once.
 handlers.edited();state=api.getState();assert.equal(state.storyDate,dateBefore);assert.equal(JSON.stringify(state.weather),weatherBefore);
 a.chat.push({mes:'窗外很安静。',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,dateBefore);assert.equal(JSON.stringify(state.weather),weatherBefore);
 a.chat.push({mes:'次日 申时',is_user:false});handlers.received(2,'normal');state=api.getState();
 assert.equal(state.storyDate,'1037-05-04');assert.equal(state.storyDate,addDays(dateBefore,1));assert.equal(state.dateEstimated,true);assert.equal(state.storyDateLabel,'乙元一〇三七年暮春·五月四日');
 a.chat.pop();handlers.deleted();state=api.getState();assert.equal(state.storyDate,dateBefore);assert.equal(JSON.stringify(state.weather),weatherBefore);
 // Card list order (array index) does not change the seeded date or weather.
 const reordered=mk('main',structuredClone(a.chat));reordered.chatMetadata=structuredClone(a.chatMetadata);
 reordered.characters=[...reordered.characters].reverse();reordered.characterId=1;
 active=reordered;handlers.chat();state=api.getState();
 assert.equal(state.storyDate,dateBefore);assert.equal(JSON.stringify(state.weather),weatherBefore);
 active=a;
 // New registration in an undated chat starts and advances with the filled date.
 const fresh=mk('fresh',[{mes:'暮春 申时',is_user:false}]);active=fresh;handlers.chat();
 state=api.getState();assert.match(state.storyDate,/^2000-05-\d{2}$/);assert.equal(state.dateYearKnown,false);assert.equal(state.storyYear,null);
 assert.doesNotMatch(state.storyDateLabel,/2000/);
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancy(8,3);
 state=api.getState();const freshStart=state.storyDate;assert.equal(state.cycle.pregnancy.registration.date,freshStart);
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 fresh.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,addDays(freshStart,1));
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true);
 // Existing real-progress pregnancy keeps its last trusted age when an unrelated year is filled.
 const real=mk('realpreg',[{mes:'暮春',is_user:false}]);active=real;handlers.chat();
 real.chat[0]={mes:'2026-01-01',is_user:false};handlers.edited();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});api.registerPregnancy(8,3);
 state=api.getState();assert.equal(state.storyDate,'2026-01-01');
 real.chat[0]={mes:'暮春',is_user:false};handlers.edited();state=api.getState();
 assert.match(state.storyDate,/^2000-05-\d{2}$/);assert.equal(state.dateEstimated,true);
 assert.equal(state.cycleInfo.pregnancy.lastKnown,true);assert.equal(state.cycleInfo.pregnancy.lastKnownDate,'2026-01-01');
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 real.chat[0]={mes:'2026-01-03',is_user:false};handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'2026-01-03');assert.equal(state.dateEstimated,false);
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,5]);
 // Undated story pregnancy advances, while ordinary text never invents one.
 const story=mk('story',[{mes:'暮春。你怀孕八周三天。',is_user:false}]);active=story;handlers.chat();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 story.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 const plain=mk('plain',[{mes:'暮春。今天天气不错。',is_user:false}]);active=plain;handlers.chat();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1}});state=api.getState();
 assert.ok(state.storyDate);assert.equal(state.cycleInfo.pregnancy,null);
 // Estimated dates do not fabricate anniversaries; explicit dates still do.
 const events=mk('events',[{mes:'暮春 初次见面',is_user:false}]);active=events;handlers.chat();
 state=api.getState();assert.equal(state.events.length,0);
 events.chat.push({mes:'2026-02-14 初次见面',is_user:false,send_date:'real'});handlers.received(1,'normal');state=api.getState();
 assert.ok(state.events.some(e=>e.type==='first_meet'&&e.date==='2026-02-14'));
 // A later real date, region and weather take priority over the filled opening.
 const later=mk('later',[{mes:'暮春 申时',is_user:false}]);active=later;handlers.chat();api.updateSettings({weatherRegion:true});
 state=api.getState();const openingDate=state.storyDate;assert.equal(state.dateEstimated,true);
 later.chat.push({mes:'次日 地点：北京。天气：晴。室外8℃。',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,addDays(openingDate,1));assert.equal(state.dateEstimated,true);
 assert.equal(state.weather.regions[0].region,'北京');assert.equal(state.weather.regions[0].weather,'晴');assert.equal(state.weather.regions[0].temperature,8);
 assert.equal(api.getWeatherForDate(openingDate).regions.some(r=>r.region==='北京'),false);
 later.chat.push({mes:'2026-02-14 雪',is_user:false});handlers.received(2,'normal');state=api.getState();
 assert.equal(state.storyDate,'2026-02-14');assert.equal(state.dateEstimated,false);assert.equal(state.storyDateLabel,null);
 // Explicit manual lock (including an empty lock) is never replaced by a filled date.
 const locked=mk('locked',[{mes:'暮春 申时',is_user:false}]);
 locked.chatMetadata.ruchang={dateMode:'manual',manualDate:null,manualSince:0,events:[],overrides:{},tombstones:[]};
 active=locked;handlers.chat();state=api.getState();
 assert.equal(state.storyDate,null);assert.equal(state.dateEstimated,false);
 api.setDateMode('auto');state=api.getState();assert.ok(state.storyDate);assert.equal(state.dateEstimated,true);
 api.setStoryDate('2026-05-01');state=api.getState();assert.equal(state.storyDate,'2026-05-01');assert.equal(state.dateSource,'manual');assert.equal(state.dateEstimated,false);
 // No chat open or no visible story text yields no completion.
 const empty=mk('empty',[{mes:'<GM笔记>五月</GM笔记>',is_user:false},{mes:'   ',is_user:false}]);active=empty;handlers.chat();
 state=api.getState();assert.equal(state.storyDate,null);assert.equal(state.dateEstimated,false);
 const none=mk('',[]);active=none;handlers.chat();state=api.getState();assert.equal(state.storyDate,null);assert.equal(state.dateEstimated,false);
 // First real date after a filled reference opening projects anchors onto the real date basis.
 const span=mk('span',[{mes:'窗外有风。',is_user:false}]);active=span;handlers.chat();
 state=api.getState();const refDate=state.storyDate;assert.equal(state.dateEstimated,true);assert.match(refDate,/^2000-/);assert.doesNotMatch(state.storyDateLabel,/2000/);
 api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 state=api.getState();assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 assert.equal(state.cycle.pregnancy.registration.date,refDate);assert.equal(span.chatMetadata.ruchang.pregnancyRegistrations[0].date,refDate);
 span.chat.push({mes:'<bbs_end>2026-05-20 12:34</bbs_end>',is_user:false});handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'2026-05-20');assert.equal(state.dateEstimated,false);assert.equal(state.storyTime,'12:34');
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true);
 assert.equal(state.cycle.pregnancy.registration.date,'2026-05-20');assert.equal(span.chatMetadata.ruchang.pregnancyRegistrations[0].date,refDate);
 assert.match(state.preview,/8周3天/);assert.match(api.getPromptView('cycle','notice').actual,/8周3天/);
 api.getState();state=api.getState();assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 span.chat.push({mes:'次日',is_user:false});handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'2026-05-21');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 span.chat.pop();handlers.deleted();state=api.getState();assert.equal(state.storyDate,'2026-05-20');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 span.chat.pop();handlers.deleted();state=api.getState();assert.equal(state.storyDate,refDate);assert.equal(state.dateEstimated,true);assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 span.chat.push({mes:'<bbs_end>2026-05-20 12:34</bbs_end>',is_user:false});handlers.edited();state=api.getState();assert.equal(state.storyDate,'2026-05-20');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 // A fictional real date works the same and never leaks the internal reference year.
 const spanFiction=mk('span-fic',[{mes:'窗外有风。',is_user:false}]);active=spanFiction;handlers.chat();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 spanFiction.chat.push({mes:'<bbs_end>乙元一〇三七年五月二十日 12:34</bbs_end>',is_user:false});handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'1037-05-20');assert.equal(state.dateEstimated,false);assert.equal(state.storyEraYear,'1037');
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);assert.match(state.storyDateLabel,/乙元/);assert.doesNotMatch(state.storyDateLabel,/2000/);
 spanFiction.chat.push({mes:'次日',is_user:false});handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'1037-05-21');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 // Relative days before the first real date survive the projection.
 const spanRelative=mk('span-rel',[{mes:'窗外有风。',is_user:false}]);active=spanRelative;handlers.chat();
 state=api.getState();const refRel=state.storyDate;
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 spanRelative.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,addDays(refRel,1));assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 spanRelative.chat.push({mes:'2026-05-20',is_user:false});handlers.received(2,'normal');state=api.getState();
 assert.equal(state.storyDate,'2026-05-20');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 spanRelative.chat.push({mes:'次日',is_user:false});handlers.received(3,'normal');state=api.getState();
 assert.equal(state.storyDate,'2026-05-21');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,5]);
 // Monthly registration, auto conception and the character profile are protected too.
 const spanMonth=mk('span-month',[{mes:'窗外有风。',is_user:false}]);active=spanMonth;handlers.chat();
 state=api.getState();const refMonth=state.storyDate;
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancyMonths(4);
 spanMonth.chat.push({mes:'2026-05-20',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,'2026-05-20');assert.equal(state.cycleInfo.pregnancy.ageKind,'approximate');assert.equal(state.cycleInfo.pregnancy.months,4);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true);
 assert.equal(state.cycle.pregnancy.registration.date,'2026-05-20');assert.equal(spanMonth.chatMetadata.ruchang.pregnancyRegistrations[0].date,refMonth);
 const spanConception=mk('span-conception',[{mes:'窗外有风。',is_user:false}]);active=spanConception;handlers.chat();
 state=api.getState();const refConception=state.storyDate;
 // 月历上补记剧情今天往前15天的亲密（今天是补足的日期）：按那天记受孕；真实日期出现后跟着补记时的剧情今天一起平移
 api.updateCycle({anchorDate:addDays(refConception,-28),length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}});api.addIntimacy(addDays(refConception,-15));
 state=api.getState();assert.equal(state.cycle.pregnancy.conceivedDate,addDays(refConception,-15));
 spanConception.chat.push({mes:'2026-05-20',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.cycle.pregnancy.conceivedDate,'2026-05-05');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[4,1]);
 const kept=spanConception.chatMetadata.ruchang.pregnancyAttempts[0];assert.equal(kept.date,addDays(refConception,-15));assert.equal(kept.refDate,refConception);assert.equal(spanConception.chatMetadata.ruchang.pregnancyManual,undefined);
 spanConception.chat.push({mes:'次日',is_user:false});handlers.received(2,'normal');state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[4,2]);
 const spanChar=mk('span-char',[{mes:'窗外有风。',is_user:false}]);active=spanChar;handlers.chat();
 api.updateSettings({advancedMode:true});api.selectCycleOwner('character');
 api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 spanChar.chat.push({mes:'2026-05-20',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 api.selectCycleOwner('user');state=api.getState();assert.equal(state.cycleInfo?.pregnancy??null,null);
 api.selectCycleOwner('character');spanChar.chat.push({mes:'次日',is_user:false});handlers.received(2,'normal');state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 api.selectCycleOwner('user');api.updateSettings({advancedMode:false});
 // Unknown-year reference crossing New Year advances one day without exposing 2000/2001.
 const spanYear=mk('span-year',[{mes:'十二月三十一日 申时',is_user:false}]);active=spanYear;handlers.chat();
 state=api.getState();assert.equal(state.storyDate,'2000-12-31');assert.equal(state.dateEstimated,true);assert.equal(state.dateYearKnown,false);assert.doesNotMatch(state.storyDateLabel,/2000/);
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 spanYear.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,'2001-01-01');assert.equal(state.dateEstimated,true);assert.equal(state.dateYearKnown,false);assert.equal(state.storyYear,null);
 assert.doesNotMatch(state.storyDateLabel,/2000|2001/);assert.doesNotMatch(state.preview,/2000|2001/);
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true);
 // Same-floor trusted memory date overrides only the filled month/day and keeps body time.
 const memChat=mk('memory-date',[{mes:'乙元一〇三七年暮春 申时',is_user:false}]);
 globalThis.STBaiBaiBook={apiVersion:1,getFloor(index){
  memoryReads++;
  const chat=active?.chat||[];
  if(index!==0||active?.chatId!=='memory-date')return null;
  return {apiVersion:1,chat:{id:'memory-date',length:chat.length},floor:0,role:'assistant',omitted:false,
   memory:{valid:true,timeEnd:'乙元一〇三七年五月二十九日 申时三刻'}};
 }};
 active=memChat;handlers.chat();api.updateSettings({readMemoryPlugins:true});state=api.getState();
 assert.equal(state.memorySource,'柏宝书');assert.equal(state.storyDate,'1037-05-29');assert.equal(state.dateEstimated,false);
 assert.equal(state.storyTime,'申时');assert.match(state.storyDateLabel,/五月二十九日/);assert.doesNotMatch(state.storyDateLabel,/某日|2000|推算|自动补全|模拟/);
 api.updateSettings({readMemoryPlugins:false});
 // Same-floor edit/swipe replaces the filled reference opening; metadata keeps the anchor.
 const editOpen=mk('edit-open',[{mes:'窗外有风。',is_user:false}]);active=editOpen;handlers.chat();
 state=api.getState();const editRef=state.storyDate;assert.equal(state.dateEstimated,true);
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 state=api.getState();assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 const editRec=()=>editOpen.chatMetadata.ruchang.pregnancyRegistrations[0];
 assert.equal(editRec().refIndex,0);assert.equal(editRec().refDate,editRef);assert.equal(editRec().date,editRef);
 editOpen.chat[0].mes='2026-05-20';handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'2026-05-20');assert.equal(state.dateEstimated,false);
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true);
 assert.equal(state.cycle.pregnancy.registration.date,'2026-05-20');assert.equal(editRec().date,editRef);
 assert.match(state.preview,/8周3天/);assert.match(api.getPromptView('cycle','notice').actual,/8周3天/);
 editOpen.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.equal(state.storyDate,'2026-05-21');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 // Reload keeps the reference metadata; rollback to the filled opening keeps the record.
 const editReload=mk('edit-open',structuredClone(editOpen.chat));editReload.chatMetadata=structuredClone(editOpen.chatMetadata);
 active=editReload;handlers.chat();state=api.getState();assert.equal(state.storyDate,'2026-05-21');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 editReload.chat.pop();handlers.deleted();editReload.chat[0].mes='窗外有风。';handlers.edited();state=api.getState();
 assert.equal(state.storyDate,editRef);assert.equal(state.dateEstimated,true);assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 editReload.chat[0].mes='2026-05-20';handlers.edited();state=api.getState();assert.equal(state.storyDate,'2026-05-20');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 // Swipe on the same floor to a fictional real date.
 const swiped=mk('swiped-open',[{mes:'窗外有风。',is_user:false}]);active=swiped;handlers.chat();
 state=api.getState();const swipeRef=state.storyDate;
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 swiped.chat[0]={mes:'乙元417年5月20日',is_user:false,swipe_id:1,swipes:['窗外有风。','乙元417年5月20日']};handlers.swiped();state=api.getState();
 assert.equal(state.storyDate,'0417-05-20');assert.equal(state.dateEstimated,false);assert.match(state.storyDateLabel,/乙元/);assert.doesNotMatch(state.storyDateLabel,/2000/);
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);assert.equal(swiped.chatMetadata.ruchang.pregnancyRegistrations[0].date,swipeRef);
 swiped.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();assert.equal(state.storyDate,'0417-05-21');
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,4]);
 // Monthly registration, manual conception and character profile on the edited floor.
 const editMonth=mk('edit-month',[{mes:'窗外有风。',is_user:false}]);active=editMonth;handlers.chat();
 state=api.getState();const monthRef=state.storyDate;
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancyMonths(4);
 editMonth.chat[0].mes='2026-05-20';handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'2026-05-20');assert.equal(state.cycleInfo.pregnancy.ageKind,'approximate');assert.equal(state.cycleInfo.pregnancy.months,4);assert.notEqual(state.cycleInfo.pregnancy.lastKnown,true);
 assert.equal(editMonth.chatMetadata.ruchang.pregnancyRegistrations[0].date,monthRef);assert.equal(editMonth.chatMetadata.ruchang.pregnancyRegistrations[0].refIndex,0);
 const editConception=mk('edit-conception',[{mes:'窗外有风。',is_user:false}]);active=editConception;handlers.chat();
 state=api.getState();const conceptionRef=state.storyDate;
 api.updateCycle({anchorDate:addDays(conceptionRef,-28),length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}});api.addIntimacy(addDays(conceptionRef,-15));assert.equal(api.getState().cycle.pregnancy.conceivedDate,addDays(conceptionRef,-15));
 editConception.chat[0].mes='2026-05-20';handlers.edited();state=api.getState();
 assert.equal(state.cycle.pregnancy.conceivedDate,'2026-05-05');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[4,1]);
 {const kept=editConception.chatMetadata.ruchang.pregnancyAttempts[0];assert.equal(kept.date,addDays(conceptionRef,-15));assert.equal(kept.refIndex,0);}
 editConception.chat.push({mes:'次日',is_user:false});handlers.received(1,'normal');state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[4,2]);
 const editChar=mk('edit-char',[{mes:'窗外有风。',is_user:false}]);active=editChar;handlers.chat();
 api.updateSettings({advancedMode:true});api.selectCycleOwner('character');
 api.updateCycle({enabled:true,pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);
 editChar.chat[0].mes='2026-05-20';handlers.edited();state=api.getState();
 assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[8,3]);
 api.selectCycleOwner('user');state=api.getState();assert.equal(state.cycleInfo?.pregnancy??null,null);
 api.selectCycleOwner('character');api.updateSettings({advancedMode:false});
 // Non-estimated registration keeps normal story-day arithmetic; auto conception still dies with its source floor.
 const realReg=mk('real-reg',[{mes:'2026-05-20',is_user:false}]);active=realReg;handlers.chat();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:0.2}});api.registerPregnancy(8,3);state=api.getState();
 assert.equal(state.cycleInfo.pregnancy.lastKnown,undefined);assert.equal(realReg.chatMetadata.ruchang.pregnancyRegistrations[0].refIndex,undefined);
 realReg.chat[0].mes='2026-06-01';handlers.edited();state=api.getState();
 assert.equal(state.storyDate,'2026-06-01');assert.deepEqual([state.cycleInfo.pregnancy.weeks,state.cycleInfo.pregnancy.days],[10,1]);
 const autoSource=mk('auto-source',[{mes:'窗外有风。',is_user:false}]);active=autoSource;handlers.chat();
 api.updateCycle({pregnancy:{enabled:true,mode:'fixed',probability:1,conceivedDate:null}});
 autoSource.chat.push({mes:'我们发生了性关系。',is_user:true,send_date:'p1'});handlers.sent(1);state=api.getState();
 assert.ok(state.cycleInfo.pregnancy);
 autoSource.chat[1].mes='普通对话。';handlers.edited();state=api.getState();assert.equal(state.cycleInfo.pregnancy,null);
});
