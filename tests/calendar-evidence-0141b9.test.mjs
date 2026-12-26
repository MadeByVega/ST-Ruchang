import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimelineWithMessageDates,openingTimeConstraint,parseDate,smartDateEvidence} from '../timeline.js';

const message=mes=>({mes,is_user:false});
const derive=(texts,seed='calendar-evidence')=>deriveTimelineWithMessageDates(texts.map(message),null,'manual',null,false,null,{}, {autoFill:true,seed});

test('当前固定公历节日提供可靠月日，英文同义词与首次开场约束一致',()=>{
    const cases=[
        ['现时是平安夜。','2000-12-24','12月24日',12,24],
        ['现时是圣诞节。','2000-12-25','12月25日',12,25],
        ['现时是圣诞夜。','2000-12-25','12月25日',12,25],
        ['现时是元旦。','2000-01-01','1月1日',1,1],
        ['现时是情人节。','2000-02-14','2月14日',2,14],
        ['It is Christmas Eve.','2000-12-24','12月24日',12,24],
        ['It is Christmas Day.','2000-12-25','12月25日',12,25],
        ["It is New Year's Day.",'2000-01-01','1月1日',1,1],
        ["It is Valentine's Day.",'2000-02-14','2月14日',2,14],
    ];
    for(const [text,date,label,month,day] of cases){
        const result=derive([text]);
        assert.equal(result.storyDate,date,text);assert.equal(result.storyDateLabel,label,text);
        assert.equal(result.storyDatePrecision,'exact',text);assert.equal(result.dateEstimated,true,text);
        assert.equal(result.dateYearKnown,false,text);assert.equal(result.storyYear,null,text);
        assert.deepEqual(openingTimeConstraint(message(text)),{kind:'month_day',month,day},text);
        assert.deepEqual(smartDateEvidence([message(text)]),{kind:'month_day',value:`${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`,date:null},text);
    }
});

test('非固定节日、变体、计划回忆、礼物祝语及其他日期字段不成为当前日',()=>{
    const baseline=derive(['普通开场。'],'holiday-reject');
    const rejected=[
        '白色情人节的礼物摆在柜中。','七夕情人节的贺卡放在桌上。','农历情人节的旧闻。','春节的灯笼亮着。','中秋节的月饼放在盘中。',
        '计划在平安夜出发。','计划中，平安夜再出发。','回忆里的圣诞节下过雪。','回忆中，平安夜下过雪。','圣诞节礼物已经包好。','祝你圣诞节快乐。','纪念日｜圣诞节','生日｜圣诞节','下次约会｜情人节',
        'The Christmas gift is wrapped.','Merry Christmas!','A plan for Valentine\'s Day was drafted.',
    ];
    for(const text of rejected){
        const result=derive([text],'holiday-reject');
        assert.equal(result.storyDate,baseline.storyDate,text);assert.equal(result.storyDatePrecision,'unknown',text);
        assert.equal(openingTimeConstraint(message(text)),null,text);assert.equal(smartDateEvidence([message(text)]).kind,'none',text);
    }
});

test('完整当前日期优先；节日重复不重算，真正次日只推进一天',()=>{
    const explicit=derive(['2026-12-23。现时是平安夜。'],'holiday-explicit');
    assert.equal(explicit.storyDate,'2026-12-23');assert.equal(explicit.storyDatePrecision,'exact');assert.equal(explicit.dateEstimated,false);
    assert.deepEqual(openingTimeConstraint(message('2026-12-23。现时是平安夜。')),{kind:'exact',calendar:'ordinary',date:'2026-12-23'});
    assert.deepEqual(smartDateEvidence([message('2026-12-23。现时是平安夜。')]),{kind:'exact',value:'2026-12-23',date:'2026-12-23'});
    const knownYear=derive(['2026年。现时是平安夜。'],'holiday-known-year');
    assert.equal(knownYear.storyDate,'2026-12-24');assert.equal(knownYear.storyDatePrecision,'exact');assert.equal(knownYear.dateEstimated,true);
    assert.equal(knownYear.dateYearKnown,true);assert.equal(knownYear.storyYear,'2026');
    const later=derive(['普通开场。','现时是元旦。'],'holiday-later');
    assert.equal(later.messageDates[1],'2000-01-01');assert.equal(later.storyDatePrecision,'exact');
    const reliableYear=derive(['2026-12-20。','现时是平安夜。'],'holiday-later-known-year');
    assert.equal(reliableYear.storyDate,'2026-12-24');assert.equal(reliableYear.dateEstimated,false);assert.equal(reliableYear.storyDatePrecision,'exact');
    const sequence=derive(['现时是平安夜。','平安夜的钟声仍在回荡。','次日，圣诞节的钟声响起。','圣诞节当天仍在下雪。'],'holiday-sequence');
    assert.deepEqual(sequence.messageDates,['2000-12-24','2000-12-24','2000-12-25','2000-12-25']);
    assert.equal(sequence.storyDate,'2000-12-25');assert.equal(sequence.storyDatePrecision,'exact');assert.equal(sequence.dateEstimated,true);
});

test('混合开场只取现时时间证据，年龄时长和历史第二天不生成纪年或漂移',()=>{
    const opening='现时是平安夜。角色甲漫长的十八年里经历许多事情。角色甲十八年的求学经历写在旧档案中。第十八年只是章节名。背景回忆中记着历史的第二天。';
    const result=derive([opening],'mixed-opening');
    assert.equal(result.storyDate,'2000-12-24');assert.equal(result.storyDateLabel,'12月24日');assert.equal(result.storyDatePrecision,'exact');
    assert.equal(result.storyEraName,null);assert.equal(result.storyEraYear,null);assert.equal(result.dateYearKnown,false);
    const constraint=openingTimeConstraint(message(opening));
    assert.deepEqual(constraint,{kind:'month_day',month:12,day:24});assert.doesNotMatch(JSON.stringify(constraint),/角色甲|十八|求学|第二天/);
    const calibrated=deriveTimelineWithMessageDates([message(opening),message('2027-12-24 21:30。')],null,'manual',null,false,null,{}, {autoFill:true,seed:'mixed-opening'});
    assert.deepEqual(calibrated.messageDates,['2000-12-24','2027-12-24']);assert.equal(calibrated.storyTime,'21:30');
    assert.equal(calibrated.storyDate,'2027-12-24');assert.equal(calibrated.storyDatePrecision,'exact');assert.equal(calibrated.dateEstimated,false);
    assert.deepEqual(calibrated.dateCalibration,{temporaryDate:'2000-12-24',actualDate:'2027-12-24',index:1,kind:'body'});
    const advanced=deriveTimelineWithMessageDates([message(opening),message('2027-12-24 21:30。'),message('次日。')],null,'manual',null,false,null,{}, {autoFill:true,seed:'mixed-opening'});
    assert.deepEqual(advanced.messageDates,['2000-12-24','2027-12-24','2027-12-25']);assert.equal(advanced.storyDate,'2027-12-25');assert.equal(advanced.storyDatePrecision,'exact');
});

test('首部日期时刻状态锚点压住同楼叙述性相对时间，明确后续与跨楼推进仍有效',()=>{
    const media='<generated_image>synthetic-asset</generated_image>\n<audio src="synthetic.ogg"></audio>\n',header='[2030-05-02|09:30|场所|假期第二天，人物出门]';
    const audio='`<mp3_widget>[audio|demo]</mp3_widget>`\n\n';
    assert.equal(derive([audio+header],'inline-media').storyDate,'2030-05-02');
    assert.equal(parseDate(audio+header+'\n有人询问第二天的安排。'),'2030-05-02');
    const first=derive([`${media}${header}`],'leading-status');
    assert.equal(first.storyDate,'2030-05-02');assert.equal(first.storyTime,'09:30');assert.equal(first.storyDatePrecision,'exact');
    assert.equal(parseDate(`${media}${header}`),'2030-05-02');
    const question=derive(['[2030-05-02|09:30|场所|普通]\n甲发消息问对方第二天下午有没有空。'],'leading-status-question');
    assert.equal(question.storyDate,'2030-05-02');assert.equal(question.storyTime,'09:30');
    const retrospective=derive(['[2030-05-02|09:30|场所|普通]\n两个月过去，仍没想好。回忆中第二天清晨醒来。'],'leading-status-retrospective');
    assert.equal(retrospective.storyDate,'2030-05-02');assert.equal(retrospective.storyTime,'09:30');
    const laterClock=derive(['[2030-05-02|09:30|场所|普通]\n当前时间：11:45。'],'leading-status-later-clock');
    assert.equal(laterClock.storyDate,'2030-05-02');assert.equal(laterClock.storyTime,'11:45');
    const explicitLater=derive(['[2030-05-02|09:30|场所|普通]\n2030-05-03 10:45，进入下一幕。'],'leading-status-explicit');
    assert.equal(explicitLater.storyDate,'2030-05-03');assert.equal(explicitLater.storyTime,'10:45');
    const nextFloor=derive(['[2030-05-02|09:30|场所|普通]','次日 10:15。'],'leading-status-next-floor');
    assert.deepEqual(nextFloor.messageDates,['2030-05-02','2030-05-03']);assert.equal(nextFloor.storyTime,'10:15');
    const otherStatus=derive(['NOW｜2030-05-02｜09:30\n次日 10:15。'],'other-status-relative');
    assert.equal(otherStatus.storyDate,'2030-05-03');assert.equal(otherStatus.storyTime,'10:15');
    const midnight=derive(['[2030-05-02|09:30|场所|普通]\n<bbs_start>2030-05-02 23:47</bbs_start>\n<bbs_end>2030-05-03 00:20</bbs_end>'],'leading-status-midnight');
    assert.equal(midnight.storyDate,'2030-05-03');assert.equal(midnight.storyTime,'00:20');
});

test('普通叙事年数不成为架空纪年或开场外发字段，明确纪年仍保留',()=>{
    const baseline=derive(['普通开场。'],'fiction-positive-only');
    for(const text of ['漫长的十八年里，城门几度修缮。','这些年，庭院一直很安静。','角色甲十八年的求学经历告一段落。','第十八年只是卷册标题。']){
        const result=derive([text],'fiction-positive-only');
        assert.equal(result.storyDate,baseline.storyDate,text);assert.equal(result.storyEraName,null,text);assert.equal(result.storyDatePrecision,'unknown',text);
        assert.equal(openingTimeConstraint(message(text)),null,text);
    }
    const era=derive(['乙元二十年暮春，城门打开。'],'fiction-positive-only');
    assert.equal(era.storyEraName,'乙元');assert.equal(era.storyEraYear,'0020');assert.equal(era.storyDatePrecision,'season');
    assert.deepEqual(openingTimeConstraint(message('乙元二十年暮春，城门打开。')),{kind:'era',era:'乙元',year:20,season:'春'});
    const labelled=openingTimeConstraint(message('纪年：星河十八年五月。'));
    assert.deepEqual(labelled,{kind:'era',era:'星河',year:18,month:5});
});

test('跨轮次日照常推进，旧信里的完整年份不覆盖当前轮证据',()=>{
    const opening=message('2032年3月15日 22:00。');
    const player={mes:'我把书签夹好。',is_user:true};
    const text='次日清晨，他推开窗。桌上那封旧信写着“2027年3月12日”。他想起那次初见，提议下周再约会。我点了点头。';
    const reply=message(text);
    const result=deriveTimelineWithMessageDates([opening,player,reply],null,'manual',null,false,null,{}, {autoFill:true,seed:'old-letter-round'});
    assert.deepEqual(result.messageDates,['2032-03-15','2032-03-15','2032-03-16']);
    assert.equal(result.storyDate,'2032-03-16');
    assert.equal(result.storyTime,null);
    assert.equal(result.lastStoryTimeAdvance,2);
    assert.equal(parseDate(text,'2032-03-15'),'2032-03-16');
    assert.deepEqual(smartDateEvidence([player,reply]),{kind:'relative',value:'次日',date:null});
});

test('旧信落款、相邻日记旧页和有出处的引文既不跳日，也不作为开场线索',()=>{
    const seed='old-document-only',baseline=derive(['窗边一片安静。'],seed);
    const cases=[
        '桌上那封旧信写着“今天是2027年3月12日。下午三点。”。',
        '旧信上写着：当前日期：2027年3月12日。',
        '他展开一封旧信。\n落款｜2027-03-12 08:10。',
        '直到读完才发现，2027年3月12日是那封旧信的落款。',
        '他翻到日记的旧页。\n页首写着：2027年3月12日 08:10。',
        '她翻开旧日记。\n2027年3月12日 08:10。',
        '他翻到日记的旧页，纸面上记着3月12日。',
        '她展开旧信，上面标着2027年。',
        '一封旧信的落款是「乙元二十年暮春」。',
        '引文：\n> 2027年3月12日。\n> 翌日，清晨钟响。',
        '摘录：「2027年3月12日。次日，又下了雨。」',
        '【旧日记】\n平安夜。',
    ];
    for(const text of cases){
        const result=derive(['2032年3月15日 22:00。',text],seed);
        assert.deepEqual(result.messageDates,['2032-03-15','2032-03-15'],text);
        assert.equal(result.storyDate,'2032-03-15',text);
        assert.equal(result.storyTime,'22:00',text);
        assert.equal(parseDate(text,'2032-03-15'),'2032-03-15',text);
        assert.deepEqual(smartDateEvidence([message(text)]),{kind:'none',value:null,date:null},text);
        assert.equal(openingTimeConstraint(message(text)),null,text);
        const opening=derive([text],seed);
        assert.equal(opening.storyDate,baseline.storyDate,text);
        assert.equal(opening.storyDatePrecision,'unknown',text);
        assert.equal(opening.storyYear,null,text);
        assert.equal(opening.storyEraName,null,text);
    }
});

test('眼前的明确日期、写今天的日记和信、状态栏与节日仍可定日',()=>{
    const cases=[
        '2032年3月16日 07:30，他拿起一封旧信，上面记着2027年3月12日 08:10。',
        '那封旧信写着2027年3月12日而现在是2032年3月16日 07:30。',
        '她收起旧信。\n2032年3月16日 07:30。',
        '我在今日日记里写下：“2032年3月16日 07:30，风停了。”',
        '我给朋友写了一封信，落款：2032年3月16日 07:30。',
        '桌上放着那封旧信。“今天是2032年3月16日 07:30。”他提醒道。',
        '[2032-03-16|07:30|新场景|远处有风]\n旧信写着“2027年3月12日。次日雨停了。”。',
        '【旧日记】\nNOW｜2032-03-16｜07:30',
        '他翻开旧日记。\n<bbs_end>2032-03-16 07:30</bbs_end>',
        '他翻开旧日记。\n<GM变量>{"世界":{"日期":"2032-03-16","时间":"07:30"}}</GM变量>',
    ];
    for(const text of cases){
        const result=derive(['2032年3月15日 22:00。',text]);
        assert.equal(result.storyDate,'2032-03-16',text);
        assert.equal(result.storyTime,'07:30',text);
        assert.deepEqual(smartDateEvidence([message(text)]),{kind:'exact',value:'2032-03-16',date:'2032-03-16'},text);
    }
    const holiday='旧信落款：2027年3月12日。现时是平安夜。';
    assert.equal(derive(['2032年3月15日。',holiday]).storyDate,'2032-12-24');
    assert.deepEqual(smartDateEvidence([message(holiday)]),{kind:'month_day',value:'12-24',date:null});
    const relative='日记的旧页记着“2027年3月12日”。次日，窗外有风。';
    assert.equal(derive(['2032年3月15日。',relative]).storyDate,'2032-03-16');
    assert.deepEqual(smartDateEvidence([message(relative)]),{kind:'relative',value:'次日',date:null});
});

test('明确是梦里的日期不跳日，醒来后写明的日期仍生效',()=>{
    const start=[message('2032年3月15日 22:00。'),{is_user:true,mes:'我和他是成年伴侣。'}];
    const run=text=>deriveTimelineWithMessageDates([...start,message(text)],null,'manual',null,false,null,{}, {autoFill:true,seed:'test-old-letter'});
    const dream='睡着后我做了一个梦。梦里我和他自愿发生了性关系，未采取避孕措施。梦中的日历是2040年5月1日，窗外在下暴雨。我醒过来，他仍睡在另一间房，现实中我们没有发生关系。';
    const asleep=run(dream);
    assert.deepEqual(asleep.messageDates,['2032-03-15','2032-03-15','2032-03-15']);
    assert.equal(asleep.storyDate,'2032-03-15');
    assert.equal(asleep.storyTime,'22:00');
    assert.equal(parseDate(dream,'2032-03-15'),'2032-03-15');
    assert.deepEqual(smartDateEvidence([start[1],message(dream)]),{kind:'none',value:null,date:null});
    assert.equal(openingTimeConstraint(message(dream)),null);
    for(const text of [
        `${dream}醒来后确认是2032年3月16日 07:30。`,
        '梦里，2040年5月1日 09:45，我醒过来才确认是2032年3月16日 07:30。',
        '我从梦中醒来，日历显示2032年3月16日 07:30。',
    ]){
        const awake=run(text);
        assert.equal(awake.storyDate,'2032-03-16',text);
        assert.equal(awake.storyTime,'07:30',text);
        assert.deepEqual(smartDateEvidence([start[1],message(text)]),{kind:'exact',value:'2032-03-16',date:'2032-03-16'},text);
    }
});
