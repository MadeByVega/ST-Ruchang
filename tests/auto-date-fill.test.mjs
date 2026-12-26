import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimeline,deriveTimelineWithMessageDates,addDays,messagesHash,fingerprint} from '../timeline.js';
import {deriveWeatherEngine,getWeatherPromptView} from '../weather-context.js';
import {getDatePromptView} from '../date-prompt.js';
import {defaultStoryYear} from '../ui.js';

const m=mes=>({mes});
const options=seed=>({autoFill:true,seed});
const derive=(messages,seed='stable-chat',extra={})=>deriveTimelineWithMessageDates(messages,null,'manual',null,false,null,{},options(seed),extra);
const weatherOptions={enabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherPlace:false,weatherCondition:true,weatherTemperature:true,weatherIndoor:true};

test('开场线索补足月日：具体月份优先，季节映射与稳定种子，不泄漏内部年',()=>{
    const spring=derive([m('乙元一〇三七年暮春 申时')],'seed-spring');
    assert.equal(spring.storyDate,'1037-05-11');
    assert.equal(spring.dateEstimated,true);assert.equal(spring.dateYearKnown,true);assert.equal(spring.storyDatePrecision,'season');
    assert.equal(spring.storyEraName,'乙元');assert.equal(spring.storyEraYear,'1037');assert.equal(spring.storyEraSeason,'春');
    assert.equal(spring.storyYear,null);assert.equal(spring.storyTime,'申时');
    assert.equal(spring.storyDateLabel,'乙元一〇三七年暮春·五月十一日');assert.doesNotMatch(spring.storyDateLabel,/2000|推算|自动补全|模拟/);
    assert.equal(spring.dateSource,'auto');
    for(const [season,date,label] of [
        ['初春','2000-03-10','初春·3月10日'],['仲春','2000-04-05','仲春·4月5日'],['暮春','2000-05-04','暮春·5月4日'],
        ['夏','2000-07-28','夏·7月28日'],['秋','2000-10-28','秋·10月28日'],['冬','2000-01-18','冬·1月18日'],
        ['初夏','2000-06-16','初夏·6月16日'],['暮冬','2000-02-14','暮冬·2月14日'],
    ]) {
        const result=derive([m(season)],'seed-season');
        assert.equal(result.storyDate,date,season);assert.equal(result.dateYearKnown,false,season);assert.equal(result.storyDatePrecision,'season',season);
        assert.equal(result.storyYear,null,season);assert.doesNotMatch(result.storyDateLabel,/2000|推算/,season);assert.equal(result.storyDateLabel,label,season);
    }
    const monthWins=derive([m('夏天 五月 晴')],'seed-month');
    assert.equal(monthWins.storyDate,'2000-05-19');assert.equal(monthWins.storyDateLabel,'5月19日');assert.equal(monthWins.storyDatePrecision,'month');
    const explicit=derive([m('五月三日')],'seed-day');
    assert.equal(explicit.storyDate,'2000-05-03');assert.equal(explicit.storyDateLabel,'5月3日','a written day is kept, no marker');assert.equal(explicit.storyDatePrecision,'exact');
    const monthOnly=derive([m('五月')],'seed-month');
    assert.equal(monthOnly.storyDate,'2000-05-19');assert.equal(monthOnly.storyDateLabel,'5月19日','the stable generated day is shown');assert.equal(monthOnly.storyDatePrecision,'month');
    const seeded=derive([m('申时')],'seed-time');
    assert.equal(seeded.storyDate,'2000-10-27');assert.equal(seeded.storyDateLabel,'10月27日');assert.equal(seeded.storyTime,'申时');assert.equal(seeded.storyDatePrecision,'unknown');
    assert.equal(seeded.storyDate,derive([m('申时')],'seed-time').storyDate);
    assert.equal(seeded.storyDate,derive([m('完全不同的普通开场')],'seed-time').storyDate,'no clue uses only the stable seed');
});

test('无可见文字、手动锁定与有效校准不被自动补足覆盖',()=>{
    const hidden=[m('<GM笔记>五月</GM笔记>'),m('   '),{is_system:true,mes:'五月'},m('<!-- 五月 -->'),m('```\n五月\n```'),m('<think>五月</think>')];
    const none=derive(hidden,'seed-hidden');
    assert.equal(none.storyDate,null);assert.equal(none.dateEstimated,false);assert.equal(none.storyDatePrecision,'unknown');assert.equal(none.events.length,0);
    assert.equal(deriveTimeline([m('暮春')]).storyDate,null,'raw factual path stays unchanged');
    const emptyLock=deriveTimelineWithMessageDates([m('暮春 申时')],null,'manual',{index:0,date:null},false,null,{},options('seed-lock'));
    assert.equal(emptyLock.storyDate,null);assert.equal(emptyLock.dateEstimated,false);assert.equal(emptyLock.storyDatePrecision,'unknown');
    const locked=deriveTimelineWithMessageDates([m('暮春')],null,'manual',{index:0,date:'2026-05-01'},false,null,{},options('seed-lock'));
    assert.equal(locked.storyDate,'2026-05-01');assert.equal(locked.dateEstimated,false);assert.equal(locked.storyDatePrecision,'exact');
    const messages=[m('暮春')],calibration={index:1,date:'2027-06-01',prefix:messagesHash(messages)};
    const anchored=deriveTimelineWithMessageDates(messages,calibration,'manual',null,false,null,{},options('seed-cal'));
    assert.equal(anchored.storyDate,'2027-06-01');assert.equal(anchored.dateEstimated,false);assert.equal(anchored.storyDateLabel,null);assert.equal(anchored.storyDatePrecision,'exact');
    const memory=deriveTimelineWithMessageDates([m('暮春')],null,'manual',null,false,{index:0,text:'日期：2026-06-15\n时间：酉时初刻'},{},options('seed-memory'));
    assert.equal(memory.storyDate,'2026-06-15');assert.equal(memory.dateEstimated,false);assert.equal(memory.storyTime,'酉时初刻');assert.equal(memory.storyDatePrecision,'exact');
});

test('普通持续时长不当作架空纪年，真纪年及后续真日期照常',()=>{
    const baseline=derive([m('今天举行通行仪式。')],'seed-duration');
    for(const text of ['这座桥已修了二十年，今天通车。','这座桥已修二十年，今天通车。','工程持续二十年后完成。','整整二十年过去，城门终于打开。','漫长的十八年里，城门几度修缮。','这些年，庭院一直很安静。','角色甲十八年的求学经历告一段落。','第十八年只是卷册标题。']) {
        const result=derive([m(text)],'seed-duration');
        assert.equal(result.storyDate,baseline.storyDate,text);assert.equal(result.storyEraName,null,text);assert.equal(result.dateYearKnown,false,text);
    }
    const era=derive([m('乙元二十年暮春，城门打开。')],'seed-duration');
    assert.equal(era.storyEraName,'乙元');assert.equal(era.storyEraYear,'0020');assert.equal(era.dateEstimated,true);
    const later=derive([m('这座桥已修了二十年。'),m('乙元二十一年五月三日。')],'seed-duration');
    assert.equal(later.storyDate,'0021-05-03');assert.equal(later.storyEraName,'乙元');assert.equal(later.dateEstimated,false);
});

test('孕期月数、年龄、计划、回忆、注释与 GM 暗线不被当作月份',()=>{
    const baseline=derive([m('你好')],'seed-guard');
    for(const text of ['她怀孕五个月了。','她今年二十八岁。','计划五月去旅行。','回忆起二月的事。','```\n五月\n```\n你好','<!-- 五月 -->\n你好','<GM笔记>五月</GM笔记>\n你好','NEXT｜五月｜Plan\n你好']) {
        const result=derive([m(text)],'seed-guard');
        assert.equal(result.storyDate,baseline.storyDate,text);
    }
    assert.equal(derive([m('NEXT｜五月｜Plan')],'seed-guard').storyDate,null,'hidden-only message has no visible story text');
});

test('随剧情推进次日、三日后与半个月后，后续无日期不重抽，纪年跨年连续',()=>{
    const messages=[m('天星历四百一十七年腊月 卯时'),m('次日'),m('三日后'),m('半个月后'),m('普通回复 酉时')];
    const result=derive(messages,'seed-progress');
    const start=result.messageDates[0];
    assert.match(start,/^0417-12-\d{2}$/);
    assert.equal(result.messageDates[1],addDays(start,1));
    assert.equal(result.messageDates[2],addDays(start,4));
    assert.equal(result.messageDates[3],addDays(start,19));
    assert.equal(result.messageDates[4],addDays(start,19));
    assert.equal(result.storyDate,addDays(start,19));
    assert.equal(result.dateEstimated,true);assert.equal(result.storyEraName,'天星历');assert.equal(result.storyDatePrecision,'month');
    assert.equal(result.storyTime,'酉时');assert.equal(result.storyDate,'0418-01-12');assert.equal(result.storyDateLabel,'天星历418年1月12日');
    const winter=derive([m('天星历四百一十七年腊月'),m('三十日后')],'seed-progress');
    assert.equal(winter.storyDate,'0418-01-23');assert.equal(winter.storyEraYear,'0418');assert.equal(winter.storyEraName,'天星历');
    assert.equal(winter.storyDateLabel,'天星历418年1月23日','after the year turns the era year is counted, not the opening text');
    const later=derive([m('暮春'),m('天星历四百一十八年夏 酉时')],'seed-era');
    assert.equal(later.storyDate,'0418-07-02');assert.equal(later.storyDateLabel,'天星历四百一十八年夏·七月二日');assert.equal(later.storyEraName,'天星历');assert.equal(later.storyTime,'酉时');
});

test('后来出现的真实日期优先，撤回后回到同一推算结果，不凭空生成纪念日',()=>{
    const opening=m('暮春 初次见面');
    const real=m('2026-02-14 08:15 初次见面'),next=m('次日');
    const base=derive([opening],'seed-real');
    assert.equal(base.events.length,0,'estimated date does not create anniversaries');
    const withReal=derive([opening,real,next],'seed-real');
    assert.equal(withReal.storyDate,'2026-02-15');assert.equal(withReal.dateEstimated,false);assert.equal(withReal.storyDateLabel,null);assert.equal(withReal.storyDatePrecision,'exact');
    assert.deepEqual(withReal.dateCalibration,{temporaryDate:base.storyDate,actualDate:'2026-02-14',index:1,kind:'body'});
    assert.deepEqual(withReal.messageDates,[base.storyDate,'2026-02-14','2026-02-15']);
    assert.equal(withReal.events.some(e=>e.type==='first_meet'),true);
    const withdrawn=derive([opening,real],'seed-real');
    assert.equal(withdrawn.storyDate,'2026-02-14');assert.equal(withdrawn.dateEstimated,false);
    const removed=derive([opening],'seed-real');
    assert.equal(removed.storyDate,base.storyDate);assert.equal(removed.storyDateLabel,base.storyDateLabel);
});

test('无地点且自动补足月日时默认温带模拟，开关与明确值仍有效，月历与当前一致',()=>{
    const messages=[{mes:'暮春 申时'}],seed='chat-weather';
    const timeline=derive(messages,'seed-weather');
    const engine=deriveWeatherEngine({messages,storyDate:timeline.storyDate,storyTime:timeline.storyTime,messageDates:timeline.messageDates,seed,options:weatherOptions});
    const current=engine.current,region=current.regions[0];
    assert.equal(current.regions.length,1);assert.equal(region.region,'');assert.equal(region.place,'');assert.equal(region.name,'当前场景');
    assert.ok(region.weather);assert.ok(Number.isFinite(region.temperature));assert.equal(region.simulated.temperature,true);
    assert.equal(engine.forDate(timeline.storyDate).regions[0].weather,region.weather);
    assert.equal(engine.forDate(timeline.storyDate).regions[0].temperature,region.temperature);
    const again=deriveWeatherEngine({messages,storyDate:timeline.storyDate,storyTime:timeline.storyTime,messageDates:timeline.messageDates,seed,options:weatherOptions});
    assert.deepEqual(again.current,current);
    const other=`${timeline.storyDate.slice(0,7)}-01`,otherDay=other===timeline.storyDate?`${timeline.storyDate.slice(0,7)}-02`:other;
    const month1=engine.forDate(otherDay),month2=again.forDate(otherDay);
    assert.ok(Number.isFinite(month1.regions[0].temperature));assert.deepEqual(month1,month2);
    const hidden=getWeatherPromptView({weather:current,settings:{...weatherOptions,weatherRegion:false}}, 'notice').actual;
    assert.match(hidden,/当前场景：/);assert.doesNotMatch(hidden,/地区一|北京|上海/);
    const explicit=deriveWeatherEngine({messages:[{mes:'暮春 下雨'}],storyDate:timeline.storyDate,messageDates:timeline.messageDates,seed,options:weatherOptions});
    assert.match(explicit.current.regions[0].weather,/雨/);
    const manual=deriveWeatherEngine({messages,storyDate:timeline.storyDate,messageDates:timeline.messageDates,seed,options:weatherOptions,regionManual:{'region:scene':{weather:{value:'雪'},temperature:{value:-2}}}});
    assert.equal(manual.current.regions[0].weather,'雪');assert.equal(manual.current.regions[0].temperature,-2);
    const off=deriveWeatherEngine({messages,storyDate:timeline.storyDate,messageDates:timeline.messageDates,seed,options:{...weatherOptions,weatherAuto:false}});
    assert.equal(off.current.regions.every(r=>r.weather==null&&r.temperature==null),true);
    const disabled=deriveWeatherEngine({messages,storyDate:timeline.storyDate,messageDates:timeline.messageDates,seed,options:{...weatherOptions,weatherEnabled:false}});
    assert.deepEqual(disabled.current.regions,[]);
});

test('默认月日提示不带出戏标记，保留时辰，不输出内部参考年',()=>{
    const timeline=derive([m('申时')],'seed-prompt');
    const state={storyDate:timeline.storyDate,storyDateLabel:timeline.storyDateLabel,dateEstimated:true,storyTime:timeline.storyTime,settings:{dateMode:'notice'}};
    const actual=getDatePromptView(state,'notice').actual;
    assert.equal(timeline.storyDate,'2000-07-19');assert.equal(actual,'当前剧情日期：7月19日 申时。');assert.doesNotMatch(actual,/推算|自动补全|模拟|2000/);
    assert.equal(getDatePromptView({storyDate:'2000-05-12',dateEstimated:true,dateYearKnown:false,settings:{dateMode:'notice'}},'notice').actual,'当前剧情日期：5月12日。');
    assert.doesNotMatch(getDatePromptView({storyDate:'2000-05-12',dateEstimated:true,dateYearKnown:false,settings:{dateMode:'notice'}},'notice').actual,/2000/);
    assert.equal(defaultStoryYear({storyDate:'2000-05-12',dateEstimated:true,dateYearKnown:false,storyYear:null,storyEraYear:null}),'');
    assert.equal(defaultStoryYear({storyDate:'0417-05-12',dateEstimated:true,dateYearKnown:true,storyEraYear:'0417'}),'417');
    assert.equal(defaultStoryYear({storyDate:'2028-05-12',dateEstimated:true,dateYearKnown:true,storyYear:'2028'}),'2028');
    assert.equal(fingerprint('x'),fingerprint('x'));
});

test('同楼可信完整日期覆盖本地填充并保留正文时辰，不同纪年/旧楼/手动锁/正文日期不被覆盖',()=>{
    const body=m('乙元一〇三七年暮春 申时'),seed='seed-memory',opts=options(seed);
    const baseline=derive([body],seed);
    assert.equal(baseline.dateEstimated,true);assert.equal(baseline.storyTime,'申时');
    const memory={index:0,text:'日期：乙元一〇三七年五月二十九日\n时间：申时三刻',source:'柏宝书'};
    const filled=deriveTimelineWithMessageDates([body],null,'manual',null,false,memory,{},opts);
    assert.equal(filled.storyDate,'1037-05-29');assert.equal(filled.dateEstimated,false);assert.equal(filled.storyTime,'申时');
    assert.deepEqual(filled.dateCalibration,{temporaryDate:baseline.storyDate,actualDate:'1037-05-29',index:0,kind:'memory'});
    assert.equal(filled.storyEraYear,'1037');assert.match(filled.storyDateLabel,/五月二十九日/);
    assert.doesNotMatch(filled.storyDateLabel,/某日|推算|自动补全|模拟/);
    assert.deepEqual(filled.messageDates,['1037-05-29']);assert.equal(filled.messageDateEstimated[0],false);
    // A different era is not trusted to overwrite the filled date.
    const otherEra=deriveTimelineWithMessageDates([body],null,'manual',null,false,{...memory,text:'日期：苍天历一〇三七年五月二十九日\n时间：申时三刻'},{},opts);
    assert.equal(otherEra.storyDate,'1037-05-16');assert.equal(otherEra.storyDate,baseline.storyDate);assert.equal(otherEra.dateEstimated,true);assert.equal(otherEra.storyEraYear,'1037');assert.equal(otherEra.storyDateLabel,'乙元一〇三七年暮春·五月十六日');
    // Manual lock is never overwritten.
    const locked=deriveTimelineWithMessageDates([body],null,'manual',{index:0,date:'2026-05-01'},false,memory,{},opts);
    assert.equal(locked.storyDate,'2026-05-01');assert.equal(locked.dateEstimated,false);assert.equal(locked.storyDateLabel,null);
    // A real body date wins over memory.
    const realBody=deriveTimelineWithMessageDates([m('乙元一〇三七年五月二十日 申时')],null,'manual',null,false,memory,{},opts);
    assert.equal(realBody.storyDate,'1037-05-20');assert.equal(realBody.dateEstimated,false);assert.equal(realBody.storyTime,'申时');assert.match(realBody.storyDateLabel,/五月二十日/);
    // Memory from another floor index does not replace this floor's filled date.
    const oldFloor=deriveTimelineWithMessageDates([body],null,'manual',null,false,{...memory,index:2},{},opts);
    assert.equal(oldFloor.storyDate,baseline.storyDate);assert.equal(oldFloor.dateEstimated,true);
});

test('公历年配季节、架空年配月保留已知年月；出生与回忆年份不当剧情年',()=>{
    const gregorian=derive([m('2026年暮春 申时')],'seed-year-season');
    assert.equal(gregorian.storyDate,'2026-05-21');assert.equal(gregorian.dateEstimated,true);assert.equal(gregorian.dateYearKnown,true);assert.equal(gregorian.storyDatePrecision,'season');
    assert.equal(gregorian.storyYear,'2026');assert.equal(gregorian.storyTime,'申时');
    assert.equal(gregorian.storyDateLabel,'2026年暮春·5月21日');assert.doesNotMatch(gregorian.storyDateLabel,/2000|推算|自动补全|模拟/);
    const fictional=derive([m('乙元一〇三七年五月 申时')],'seed-era-month');
    assert.equal(fictional.storyDate,'1037-05-22');assert.equal(fictional.dateEstimated,true);assert.equal(fictional.dateYearKnown,true);assert.equal(fictional.storyDatePrecision,'month');
    assert.equal(fictional.storyEraYear,'1037');assert.equal(fictional.storyEraName,'乙元');assert.equal(fictional.storyYear,null);assert.equal(fictional.storyTime,'申时');
    assert.equal(fictional.storyDateLabel,'乙元一〇三七年五月二十二日');assert.doesNotMatch(fictional.storyDateLabel,/2000|推算|自动补全|模拟/);
    for(const text of ['她出生于1998年。','她1998年出生。','她回忆起1998年。','她1998年结婚。','两人认识于1996年。','1998年，她出生在一座小城。','1998年，她回忆起往事。','1998年，她那时才五岁。']){
        const result=derive([m(text)],'seed-birth-year');
        assert.equal(result.dateYearKnown,false,text);assert.equal(result.storyYear,null,text);
        assert.doesNotMatch(result.storyDateLabel,/1998|1996|2000/,text);
        assert.match(result.storyDate,/^2000-\d{2}-\d{2}$/,text);
    }
    const current=derive([m('2026年，雨停了。')],'seed-current-year');
    assert.match(current.storyDate,/^2026-\d{2}-\d{2}$/);assert.equal(current.dateYearKnown,true);assert.equal(current.storyYear,'2026');assert.match(current.storyDateLabel,/2026年/);
});
