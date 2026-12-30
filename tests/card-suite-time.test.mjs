// 真实角色卡「时间日期 + 开场日期 + 柏宝书时间锚共存」离线逻辑测试。
// 仅读真实卡与真实生产模块；不发真实网络，模型回包全部由宿主钩子给出。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    validDate, addDays, deriveTimeline, bbsEndTimeAnchor,
    openingFirstDate, openingTimeConstraint, smartDateEvidence,
} from '../timeline.js';
import { getPromptView, buildInjection } from '../cycle.js';
import { loadRealCards, createHost, validDateStr, addDaysStr } from './card-suite-helper.mjs';

const cards = loadRealCards();

// 智能自动模式的稳定开关：关掉生日读取/亲密，避免额外请求噪声影响计时断言。
const AUTO = {
    enabled: true, smartEnabled: true, smartAutoEnabled: true, onboardingDone: true,
    calendarEnabled: true, weatherEnabled: true, intimacyRecord: false,
    cardBirthday: false, personaBirthday: false,
};

const fullNone = () => ({ storyDate: null, dateEvidence: { kind: 'none', value: null }, storyTime: null, weatherRegions: [], events: [] });
const fullRel = (quote, amount, unit = 'day') => ({
    storyDate: null, dateEvidence: { kind: 'relative', advanced: true, amount, unit, value: quote },
    storyTime: null, weatherRegions: [], events: [],
});
const fullExact = (date, quote) => ({
    storyDate: date, dateEvidence: { kind: 'exact', value: quote },
    storyTime: null, weatherRegions: [], events: [],
});

function assertValidAnchor(a, where) {
    assert.ok(a && typeof a === 'object' && typeof a.date === 'string', where + ' 应返回有效锚点对象');
    assert.ok(validDateStr(a.date), where + ' 日期格式非法: ' + a.date);
    const month = +a.date.slice(5, 7), day = +a.date.slice(8, 10);
    assert.ok(month >= 1 && month <= 12, where + ' 月份越界: ' + a.date);
    assert.ok(day >= 1 && day <= 31, where + ' 日期越界: ' + a.date);
    // 公历真实存在（如 2/30 会被 Date 归一化后回读不一致）
    const back = new Date(a.date + 'T00:00:00Z').toISOString().slice(0, 10);
    assert.equal(back, a.date, where + ' 该日在该月不存在: ' + a.date);
}

// 让一张真实卡进入隔离宿主一次新聊天。返回 { host, card, state }。
function cardChat(h, id, c, opening, opts = {}) {
    const card = { ...c.card, avatar: 'card-' + id + '.png', data: { ...c.card.data } };
    return h.newChat('chat-' + id, card, [{ mes: opening, is_user: false, send_date: 'open' }], opts);
}
function openingText(c) { return c.firstMes || c.openings[0] || '普通场景。'; }

// --------------------------------------------------------------
// 一、361 条真实开场的本地时间/日期读取（纯函数扫描）
// --------------------------------------------------------------
test('真实卡规模：13 张卡、361 条非空开场（工具包约定）', () => {
    assert.equal(cards.length, 13, '真实卡数量应为 13');
    const total = cards.reduce((n, c) => n + c.openings.length, 0);
    assert.equal(total, 361, '全部非空开场总数应为 361');
    for (const c of cards) assert.ok(c.openings.length >= 1, c.name + ' 至少一条开场');
});

test('全部 361 条开场：openingTimeConstraint 不抛异常且结构合法/确定', () => {
    const kinds = new Set(['exact', 'era', 'year', 'month_day', 'season', 'relative']);
    let produced = 0;
    for (const c of cards) {
        for (const text of c.openings) {
            const mes = { mes: text, is_user: false, send_date: 'o' };
            let a, b;
            assert.doesNotThrow(() => { a = openingTimeConstraint(mes); }, c.name + ' 开场解析抛错');
            assert.doesNotThrow(() => { b = openingTimeConstraint(mes); }, c.name + ' 第二次解析抛错');
            assert.deepEqual(a, b, c.name + ' 同输入应确定一致');
            if (a) {
                produced++;
                assert.ok(kinds.has(a.kind), c.name + ' 未知 kind: ' + a.kind);
                if (a.kind === 'exact' && a.calendar === 'ordinary') assertValidAnchor({ date: a.date }, c.name + ' exact');
                if (a.kind === 'month_day') assert.ok(a.month >= 1 && a.month <= 12);
            } else {
                assert.equal(a, null);
            }
        }
    }
    assert.ok(produced > 0, '至少有一条开场能读出时间线索');
});

test('全部 361 条开场：openingFirstDate 不抛异常、非空即真实公历、重复一致', () => {
    let anchored = 0;
    for (const c of cards) {
        for (const text of c.openings) {
            const mes = { mes: text, is_user: false, send_date: 'o' };
            let d1, d2;
            assert.doesNotThrow(() => { d1 = openingFirstDate(mes, 'seed'); }, c.name + ' openingFirstDate 抛错');
            assert.doesNotThrow(() => { d2 = openingFirstDate(mes, 'seed'); }, c.name + ' openingFirstDate 第二次抛错');
            assert.deepEqual(d1, d2, c.name + ' 同输入重复调用应一致');
            if (d1) { anchored++; assertValidAnchor(d1, c.name + ' openingFirstDate'); }
            else assert.equal(d1, null);
        }
    }
    // 真实开场里应有相当一部分能读出场次日期，否则说明扫描逻辑退化
    assert.ok(anchored >= 10, '应有多条开场读到开场日期，实际 ' + anchored);
});

test('开场日期不把生日/出生/预产期/示例里的日期误当当前剧情日', () => {
    const cases = [
        ['她的生日是3月14日。', '生日'],
        ['她出生于1990年7月。', '出生'],
        ['预产期是2029-07-01。', '预产期'],
        ['这是一个示例，日期写着 2020-05-05。', '示例'],
        ['这是假设：2032年1月1日 到了。', '假设'],
    ];
    for (const [text, label] of cases) {
        const mes = { mes: text, is_user: false, send_date: 'o' };
        const constraint = openingTimeConstraint(mes);
        const first = openingFirstDate(mes, 'seed');
        // 契约：这些被 SMART_DATE_BLOCKED 过滤，不产出精确当前日。
        if (constraint && constraint.kind === 'exact') {
            assert.fail(label + ' 被误判为精确当前日: ' + JSON.stringify(constraint));
        }
        if (first) {
            assert.ok(!/3月14|1990-07|2029-07-01|2020-05-05|2032-01-01/.test(
                first.date.replace(/-0?/g, '-') + '|' + String(first.label || '')), label + ' 误采信: ' + JSON.stringify(first));
        }
    }
    // 正例：真实正文完整日期应被采信
    const ok = openingFirstDate({ mes: '2031年3月17日，晴。她笑了。', is_user: false });
    assert.ok(ok && ok.date === '2031-03-17', '真实正文完整日期应采信');
});

test('openingFirstDate 忽略玩家/系统/删除/番外楼与空文本', () => {
    const body = '2031年3月17日，晴。';
    assert.equal(openingFirstDate({ mes: body, is_user: true }), null);
    assert.equal(openingFirstDate({ mes: body, is_user: false, is_system: true }), null);
    assert.equal(openingFirstDate({ mes: body, is_user: false, deleted: true }), null);
    assert.equal(openingFirstDate({ mes: body, is_user: false, extra: { bbs_omit: true } }), null);
    assert.equal(openingFirstDate({ mes: '', is_user: false }), null);
    assert.equal(openingTimeConstraint({ mes: body, is_user: true }), null);
    assert.equal(openingTimeConstraint({ mes: 123 }), null);
});

test('addDays / validDate：闰年、平年、跨年、大小月日历运算正确', () => {
    assert.equal(addDays('2028-02-28', 1), '2028-02-29', '闰年 2/28 +1 → 2/29');
    assert.equal(addDays('2028-02-29', 1), '2028-03-01', '闰日 +1 → 3/1');
    assert.equal(addDays('2027-02-28', 1), '2027-03-01', '平年 2/28 +1 → 3/1');
    assert.equal(addDays('2030-12-31', 1), '2031-01-01', '跨年 12/31 +1 → 次年 1/1');
    assert.equal(addDays('2030-01-31', 1), '2030-02-01', '1/31 +1 → 2/1');
    assert.equal(addDays('2030-04-30', 1), '2030-05-01', '4/30 +1 → 5/1');
    assert.equal(addDays('2030-12-30', 3), '2031-01-02', '跨年 +3 天');
    assert.equal(addDays('2032-02-29', 365), '2033-02-28', '闰日 +365 天夹取到 2/28');
    for (const bad of ['2028-02-30', '2027-13-01', '2027-00-10', 'abc', '', null]) {
        assert.equal(validDate(bad), false, 'validDate 应拒绝 ' + bad);
        assert.equal(addDays(bad, 1), null, 'addDays 非法输入返回 null: ' + bad);
    }
    for (const good of ['2028-02-29', '2027-12-31', '2030-01-01']) assert.equal(validDate(good), true);
});

test('<bbs_end> 权威锚点纯解析：只取最后一个闭合标签并全串验证', () => {
    const parse = mes => bbsEndTimeAnchor({ mes });
    assert.deepEqual(parse('<bbs_start>2028/3/14 23:50</bbs_start>正文…<bbs_end>2028/3/15 08:00</bbs_end>'), { date: '2028-03-15', time: '08:00' });
    assert.deepEqual(parse('<bbs_end>2028-03-15 08:00</bbs_end>'), { date: '2028-03-15', time: '08:00' });
    assert.deepEqual(parse('<bbs_end>2028.3.15 08:00</bbs_end>'), { date: '2028-03-15', time: '08:00' });
    assert.deepEqual(parse('<bbs_end>2028年3月15日·08:00</bbs_end>'), { date: '2028-03-15', time: '08:00' });
    assert.deepEqual(parse('<bbs_end>2028/3/15</bbs_end>'), { date: '2028-03-15', time: null });
    assert.deepEqual(parse('<BBS_END data-x="1">2028/3/15 08:00</BBS_END>'), { date: '2028-03-15', time: '08:00' });
    assert.deepEqual(parse('<bbs_end>2028/3/14 23:59</bbs_end>中间<bbs_end>2028/3/15 08:00</bbs_end>'), { date: '2028-03-15', time: '08:00' });
    // <bbs_start> 的开始时刻绝不当作结束时刻
    assert.equal(parse('<bbs_start>2028/3/14 23:50</bbs_start>正文，没有结束标签。'), null);
    for (const bad of ['<bbs_end>2028/3/15 08:00', '<bbs_end>稍后</bbs_end>', '<bbs_end></bbs_end>', '<bbs_end>2028/2/30 08:00</bbs_end>', '<bbs_end>2028/3/15 与 2028/3/16</bbs_end>']) {
        assert.equal(parse(bad), null, '应拒绝 ' + bad);
    }
    assert.equal(bbsEndTimeAnchor({ mes: '<bbs_end>2028/3/15 08:00</bbs_end>', is_user: true }), null);
    assert.equal(bbsEndTimeAnchor({ mes: '<bbs_end>2028/3/15 08:00</bbs_end>', is_system: true }), null);
    assert.equal(bbsEndTimeAnchor({ mes: '<bbs_end>2028/3/15 08:00</bbs_end>', is_system: true, extra: { bbs_hidden: true } }).date, '2028-03-15');
    assert.equal(bbsEndTimeAnchor({ mes: '<bbs_end>2028/3/15 08:00</bbs_end>', extra: { bbs_omit: true } }), null);
    assert.equal(bbsEndTimeAnchor({ mes: '<bbs_end>2028/3/15 08:00</bbs_end>', deleted: true }), null);
    assert.equal(bbsEndTimeAnchor(null), null);
});

test('deriveTimeline 基础契约：正文明确日期被认同，非法日期不落盘', () => {
    const r = deriveTimeline([{ mes: '2031年3月17日，晴。她笑了。', is_user: false }], null, 'auto');
    assert.equal(r.storyDate, '2031-03-17');
    assert.notEqual(r.dateSource, 'none');
    const bad = deriveTimeline([{ mes: '2028年2月30日，不存在的日子。', is_user: false }], null, 'auto');
    assert.equal(validDate(bad.storyDate), false, '非法日期不应成为 storyDate');
});

test('smartDateEvidence：生日/示例被阻断，相对推进被识别为 relative 而非 exact', () => {
    const bd = smartDateEvidence([{ mes: '她的生日是3月14日。', is_user: false }]);
    assert.notEqual(bd.kind, 'exact', '生日不得当作精确日期: ' + JSON.stringify(bd));
    assert.equal(bd.date, null, '生日不得产出具体 storyDate');
    const ex = smartDateEvidence([{ mes: '这是一个示例，2030-05-05。', is_user: false }]);
    assert.notEqual(ex.kind, 'exact', '示例日期不得当作精确日期');
    const rel = smartDateEvidence([{ mes: '三天后，雨停了。', is_user: false }]);
    assert.equal(rel.kind, 'relative', '相对推进应为 relative: ' + JSON.stringify(rel));
    const exact = smartDateEvidence([{ mes: '2031年3月17日，晴。', is_user: false }]);
    assert.equal(exact.kind, 'exact');
    assert.equal(exact.date, '2031-03-17');
});

// --------------------------------------------------------------
// 二、<bbs_end> 权威层级（真实宿主）
// --------------------------------------------------------------
test('宿主：bbs_end 结束日优先于模型 storyDate，storyDate 与 weather.date 同步', async () => {
    const h = await createHost('bbs-auth');
    h.api.updateSettings(AUTO);
    let s = cardChat(h, 'auth', cards[0], '<bbs_start>2028/3/14 23:50</bbs_start>正文开始。<bbs_end>2028/3/15 08:00</bbs_end>');
    assert.equal(s.storyDate, '2028-03-15', '开场即由 bbs_end 结束日生成');
    assert.equal(s.storyTime, '08:00');
    assert.equal(s.weather?.date, '2028-03-15', '天气快照日期同步');
    h.onKind('full', () => fullExact('2028-03-14', '2028/3/14'));
    await h.api.recognizeOnce();
    s = h.api.getState();
    assert.equal(s.storyDate, '2028-03-15', 'bbs_end 权威优先于模型给的回退日期');
    assert.equal(s.weather?.date, '2028-03-15');
    assert.equal(h.rawCalls, 0);
});

test('宿主：bbs_hidden 隐藏角色楼可读、bbs_omit 忽略、deleted 忽略、更晚楼优先', async () => {
    const h = await createHost('bbs-flags');
    h.api.updateSettings({ ...AUTO, weatherEnabled: false });
    const card = { ...cards[1].card, avatar: 'flags.png', data: { ...cards[1].card.data } };
    let s = h.newChat('flags-1', card, [
        { mes: '<bbs_end>2028/3/15 08:00</bbs_end>隐藏旧正文。', is_user: false, send_date: 'a', is_system: true, extra: { bbs_hidden: true } },
        { mes: '<bbs_end>2028/3/16 09:30</bbs_end>后续正文。', is_user: false, send_date: 'b' },
        { mes: '<bbs_end>2028/3/14 07:00</bbs_end>番外楼。', is_user: false, send_date: 'c', extra: { bbs_omit: true } },
        { mes: '<bbs_end>2028/3/13 07:00</bbs_end>被删除楼。', is_user: false, send_date: 'd', deleted: true },
    ]);
    assert.equal(s.storyDate, '2028-03-16', '隐藏旧楼可读、番外与删除楼忽略、更晚可见楼胜出');
    assert.equal(s.storyTime, '09:30');
});

test('宿主：<bbs_start> 开始时刻不被当作当前结束时刻（同时有 <bbs_end> 时以结束为准）', async () => {
    const h = await createHost('bbs-start');
    h.api.updateSettings({ ...AUTO, weatherEnabled: false });
    const card = { ...cards[3].card, avatar: 'startonly.png', data: { ...cards[3].card.data } };
    let s = h.newChat('start-vs-end', card, [{ mes: '<bbs_start>2028/3/14 23:50</bbs_start>正文开始。<bbs_end>2028/3/15 08:00</bbs_end>', is_user: false, send_date: 'open' }]);
    assert.equal(s.storyDate, '2028-03-15', '结束日应接管开始日的日期');
    assert.equal(s.storyTime, '08:00', '结束时刻应接管开始时刻');
    assert.notEqual(s.storyTime, '23:50', '<bbs_start> 的开始时刻不得被当作当前结束时刻');
    // 开始时刻所在楼本身（有结束标签）也不得把开始日期当作结束日期
    assert.notEqual(s.storyDate, '2028-03-14');
    assert.equal(h.rawCalls, 0);
});

test('宿主：手动锁 setStoryDate/setDateMode 高于 bbs_end，切回 auto 恢复', async () => {
    const h = await createHost('bbs-manual');
    h.api.updateSettings(AUTO);
    const card = { ...cards[2].card, avatar: 'manual.png', data: { ...cards[2].card.data } };
    h.newChat('manual-1', card, [{ mes: '<bbs_end>2028-03-15 08:00</bbs_end>第一天。', is_user: false, send_date: 'open' }]);
    h.api.setStoryDate('2028-03-01');
    let s = h.api.getState();
    assert.equal(s.storyDate, '2028-03-01', '手动锁日期');
    // 模型给别的日期也改不动
    h.onKind('full', () => fullExact('2028-03-14', '2028年3月14日'));
    await h.api.recognizeOnce();
    s = h.api.getState();
    assert.equal(s.storyDate, '2028-03-01', '手动锁下模型不能改日期');
    // 追加一条更晚的 bbs_end 楼，手动锁仍不被改
    h.active.chat.push({ mes: '<bbs_end>2028-03-20 10:00</bbs_end>更晚正文。', is_user: false, send_date: 'late' });
    s = h.api.getState();
    assert.equal(s.storyDate, '2028-03-01', '手动锁下 bbs_end 不能改日期');
    // 切回自动后按消息重算到最新 bbs_end
    h.api.setDateMode('auto');
    s = h.api.getState();
    assert.equal(s.storyDate, '2028-03-20', '切回 auto 后恢复按 bbs_end 重算');
    assert.equal(s.storyTime, '10:00');
    assert.equal(h.rawCalls, 0);
});

// --------------------------------------------------------------
// 三、多轮时间推进（sendPlayer / receiveChar 连续剧情）
// --------------------------------------------------------------
test('多轮推进（8 轮）：12 月 31 日 +1 天跨年到次年 1 月 1 日并连续累积', async () => {
    const h = await createHost('multiyear');
    h.api.updateSettings(AUTO);
    let s = cardChat(h, 'year', cards[3], '<bbs_end>2030-12-29 20:00</bbs_end>年末的夜晚。');
    assert.equal(s.storyDate, '2030-12-29');
    // 8 轮连续剧情：每轮给正文里确实出现过的相对推进
    const plan = [
        ['又过了一天。', 1], ['又过了一天。', 1],
        ['又过了一天。', 1], ['过了两天。', 2],
        ['又过了一天。', 1], ['又过了一天。', 1],
        ['过了两天。', 2], ['又过了一天。', 1],
    ];
    let expected = '2030-12-29';
    let crossedNewYear = false;
    for (let i = 0; i < plan.length; i++) {
        const [text, amount] = plan[i];
        h.onKind('prepass', () => fullNone());
        h.onKind('full', () => fullRel(text.replace(/。$/, ''), amount));
        await h.sendPlayer('继续。');
        s = await h.receiveChar(text);
        expected = addDaysStr(expected, amount);
        assert.equal(s.storyDate, expected, '第 ' + (i + 1) + ' 轮后应为 ' + expected);
        if (expected === '2031-01-01') { crossedNewYear = true; assert.equal(s.storyDate, '2031-01-01', '12/31 +1 天跨年 → 次年 1/1'); }
    }
    assert.ok(crossedNewYear, '8 轮推演中应真实越过 2031-01-01');
    // 明确验证：从 12-30 起两天即到次年 1-1
    assert.equal(addDays('2030-12-31', 1), '2031-01-01');
    assert.equal(h.rawCalls, 0);
});

test('多轮推进：跨 2028 闰年 2/28 +1 → 2/29，2027 平年 2/28 +1 → 3/1', async () => {
    const h = await createHost('leap');
    h.api.updateSettings(AUTO);
    // 闰年
    let s = cardChat(h, 'leap28', cards[4], '<bbs_end>2028-02-28 08:00</bbs_end>冬末。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullRel('又过了一天', 1));
    await h.sendPlayer('继续。');
    s = await h.receiveChar('又过了一天。');
    assert.equal(s.storyDate, '2028-02-29', '2028 闰年 2/28 +1 天 → 2/29');
    // 平年
    let s2 = cardChat(h, 'common27', cards[5], '<bbs_end>2027-02-28 08:00</bbs_end>冬末。');
    h.onKind('full', () => fullRel('又过了一天', 1));
    await h.sendPlayer('继续。');
    s2 = await h.receiveChar('又过了一天。');
    assert.equal(s2.storyDate, '2027-03-01', '2027 平年 2/28 +1 天 → 3/1');
    assert.notEqual(s2.storyDate, '2027-02-29');
    assert.equal(h.rawCalls, 0);
});

test('多轮推进：跨 31 天/30 天大小月，unit=day/week/month 由宿主日历计算', async () => {
    const h = await createHost('units');
    h.api.updateSettings(AUTO);
    // 1/31 +1 天 → 2/1
    let s = cardChat(h, 'jan', cards[6], '<bbs_end>2030-01-31 20:00</bbs_end>月末。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullRel('又过了一天', 1));
    await h.sendPlayer('继续。');
    s = await h.receiveChar('又过了一天。');
    assert.equal(s.storyDate, '2030-02-01', '1/31 +1 → 2/1');
    // 4/30 +1 天 → 5/1，再 +2 周 → 5/15
    let s2 = cardChat(h, 'apr', cards[7], '<bbs_end>2030-04-30 20:00</bbs_end>月末。');
    h.onKind('full', () => fullRel('又过了一天', 1));
    await h.sendPlayer('继续。');
    s2 = await h.receiveChar('又过了一天。');
    assert.equal(s2.storyDate, '2030-05-01');
    h.onKind('full', () => fullRel('两周后', 2, 'week'));
    await h.sendPlayer('然后呢？');
    s2 = await h.receiveChar('两周后，我们回来了。');
    assert.equal(s2.storyDate, '2030-05-15', '4/30 +1 +2 周 → 5/15');
    // 月末 +1 个月 → 按日历夹取 2 月末
    let s3 = cardChat(h, 'mmm', cards[8], '<bbs_end>2030-01-31 20:00</bbs_end>月末。');
    h.onKind('full', () => fullRel('一个月后', 1, 'month'));
    await h.sendPlayer('继续。');
    s3 = await h.receiveChar('一个月后。');
    assert.equal(s3.storyDate, '2030-02-28', '1/31 +1 月按日历夹取到 2/28');
    assert.equal(h.rawCalls, 0);
});

test('无推进依据（storyDate null + kind none）保持已确认日期，不退回开场', async () => {
    const h = await createHost('keep');
    h.api.updateSettings(AUTO);
    let s = cardChat(h, 'keep', cards[9], '<bbs_end>2030-06-10 09:00</bbs_end>夏天。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullRel('又过了一天', 1));
    await h.sendPlayer('继续。');
    s = await h.receiveChar('又过了一天。');
    assert.equal(s.storyDate, '2030-06-11');
    // 无推进
    h.onKind('full', () => fullNone());
    await h.sendPlayer('随便聊聊。');
    s = await h.receiveChar('我们聊了聊天气。');
    assert.equal(s.storyDate, '2030-06-11', '无推进依据保持当前已确认日期，不跳回开场 06-10');
    assert.equal(h.rawCalls, 0);
});

test('模型给出正文里不存在的 exact 日期引文时不采纳，保留基准日', async () => {
    const h = await createHost('badquote');
    h.api.updateSettings(AUTO);
    let s = cardChat(h, 'bq', cards[10], '<bbs_end>2030-01-04 08:00</bbs_end>早晨。');
    assert.equal(s.storyDate, '2030-01-04');
    // 引用「五月一日」并不在正文出现，日期 2030-05-01 不应被采纳
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullExact('2030-05-01', '五月一日'));
    await h.sendPlayer('继续。');
    s = await h.receiveChar('今天天气不错，我们去逛街。');
    assert.notEqual(s.storyDate, '2030-05-01', '正文无该引文，不应采信模型日期');
    assert.equal(s.storyDate, '2030-01-04', '保留基准日');
    assert.equal(h.rawCalls, 0);
});

test('模型给出正文里不存在的相对推进引文时不采纳，保留基准日', async () => {
    const h = await createHost('badrel');
    h.api.updateSettings(AUTO);
    let s = cardChat(h, 'br', cards[11] || cards[0], '<bbs_end>2030-01-04 08:00</bbs_end>早晨。');
    assert.equal(s.storyDate, '2030-01-04');
    h.onKind('prepass', () => fullNone());
    // 引用「过了三天」不在正文出现，amount 与 unit 再合理也不应推进
    h.onKind('full', () => fullRel('过了三天', 3));
    await h.sendPlayer('继续。');
    s = await h.receiveChar('我们继续向前走，没有写具体天数。');
    assert.equal(s.storyDate, '2030-01-04', '引文缺失不推进，保留基准日');
    assert.equal(h.rawCalls, 0);
});

test('宿主多卡回放：至少 8 张不同真实卡，每卡多轮连续剧情日期累积推进', async () => {
    const h = await createHost('replay');
    h.api.updateSettings(AUTO);
    const picks = cards.slice(0, 8);
    assert.equal(picks.length, 8);
    for (let i = 0; i < picks.length; i++) {
        const c = picks[i];
        const opening = openingText(c) + '\n<bbs_end>2030-03-01 09:00</bbs_end>';
        let s = cardChat(h, 'r' + i, c, opening);
        assert.equal(s.storyDate, '2030-03-01', c.name + ' 卡基准日');
        h.onKind('prepass', () => fullNone());
        h.onKind('full', () => fullRel('又过了一天', 1));
        await h.sendPlayer('继续。');
        s = await h.receiveChar('又过了一天。');
        assert.equal(s.storyDate, '2030-03-02', c.name + ' 第 1 轮 +1 天');
        h.onKind('full', () => fullRel('两天后', 2));
        await h.sendPlayer('然后呢？');
        s = await h.receiveChar('两天后。');
        assert.equal(s.storyDate, '2030-03-04', c.name + ' 第 2 轮 +2 天累积');
    }
    assert.equal(h.rawCalls, 0);
});

// --------------------------------------------------------------
// 四、柏宝书提示词条件追加与隐藏日期注入
// --------------------------------------------------------------
test('提示词条件追加时间锚：本轮正文含 bbs 标签才追加，且位于日期指令之后、输出格式要求之前', async () => {
    const h = await createHost('note');
    h.api.updateSettings(AUTO);
    // 有标签的回复：开场不带日期，令完整识别走非「前置已确认」分支，日期指令含完整措辞
    cardChat(h, 'tag', cards[0], '普通开场，没有日期。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullNone());
    await h.sendPlayer('继续。');
    await h.receiveChar('<bbs_start>2028/3/14 23:50</bbs_start>正文内容开始。<bbs_end>2028/3/15 08:00</bbs_end>');
    assert.ok(h.fullPrompts.length >= 1, '完整识别应发送');
    const tagged = h.fullPrompts.at(-1);
    assert.match(tagged, /时间锚/, '本轮正文含标签时应追加时间锚说明');
    assert.match(tagged, /<bbs_end>/);
    const datePos = tagged.indexOf('多来源冲突取指向此刻');
    const notePos = tagged.indexOf('为正文记忆时间锚');
    const shapePos = tagged.indexOf('只返回一个JSON对象');
    assert.ok(datePos >= 0 && notePos > datePos && shapePos > notePos,
        '时间锚说明应在日期指令之后、输出格式要求之前（' + datePos + ',' + notePos + ',' + shapePos + '）');

    // 无标签的回复：不追加
    cardChat(h, 'plain', cards[1], '普通剧情开场，没有标签。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullNone());
    await h.sendPlayer('继续。');
    await h.receiveChar('好的，今天就这样。');
    const plain = h.fullPrompts.at(-1);
    assert.doesNotMatch(plain, /时间锚|正文记忆时间锚/, '本轮正文无标签不得追加时间锚说明');
});

test('隐藏日期注入：storyDateLabel 触发时注入不漏绝对日期串，但保留周期相对进度', () => {
    const baseCycle = {
        enabled: true, kind: 'regular', length: 28, periodLength: 5,
        anchorDate: '2031-03-01', regularity: 'regular', mode: 'notice', phaseNames: { period: '经期' },
    };
    const mkState = (storyDate, storyDateLabel) => ({
        settings: { enabled: true, cycleEnabled: true, injectEnabled: true, dateMode: 'notice', anniversaries: { enabled: false } },
        cycleProfiles: { user: { id: 'user', available: true, name: '汤圆', cycle: { ...baseCycle } } },
        storyDate, storyDateLabel, storyTime: null, events: [],
    });
    // 临近下次经期：非隐藏给出绝对下次日期，隐藏只给相对天数
    const shown = getPromptView(mkState('2031-03-27', null), 'cycle', 'notice');
    const hidden = getPromptView(mkState('2031-03-27', '2031年3月'), 'cycle', 'notice');
    assert.ok(shown.actual.includes('2031-03-29'), '非隐藏应含绝对下次经期日期: ' + shown.actual);
    assert.ok(hidden.actual.includes('还有2天'), '隐藏仍保留相对进度: ' + hidden.actual);
    assert.ok(!hidden.actual.includes('2031-03-29'), '隐藏不得漏出绝对下次日期: ' + hidden.actual);
    assert.doesNotMatch(hidden.actual, /\d{4}-\d{2}-\d{2}/, '隐藏注入不得含绝对日期串');
    // buildInjection 同样不泄露
    const inj = buildInjection(mkState('2031-03-27', '2031年3月'));
    assert.ok(!inj.includes('2031-03-29'), '注入文本不得泄露绝对日期: ' + inj);
    assert.ok(inj.includes('还有2天'), '注入文本仍含相对进度: ' + inj);
    // 经期开始日也应被隐藏
    const periodShown = getPromptView(mkState('2031-03-03', null), 'cycle', 'notice');
    const periodHidden = getPromptView(mkState('2031-03-03', '2031年3月'), 'cycle', 'notice');
    assert.ok(periodShown.actual.includes('本次开始于'), '非隐藏经期应含本次开始日: ' + periodShown.actual);
    assert.ok(!periodHidden.actual.includes('本次开始于'), '隐藏经期不得含开始日: ' + periodHidden.actual);
    assert.ok(periodHidden.actual.includes('第3天'), '隐藏经期仍保留第几天进度');
});

// --------------------------------------------------------------
// 五、请求安全与缓存
// --------------------------------------------------------------
test('请求安全：多轮跑完 generateRaw 零调用，全局 openai_max_tokens 不被改写', async () => {
    const h = await createHost('safety');
    h.api.updateSettings(AUTO);
    const before = globalThis.oai_settings?.openai_max_tokens;
    assert.equal(before, 55555, '宿主初始全局 max_tokens 桩为 55555');
    let s = cardChat(h, 'safe', cards[0], '<bbs_end>2030-08-01 09:00</bbs_end>夏。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullRel('又过了一天', 1));
    for (let i = 0; i < 3; i++) {
        await h.sendPlayer('继续。');
        s = await h.receiveChar('又过了一天。');
    }
    assert.equal(s.storyDate, '2030-08-04');
    assert.equal(h.rawCalls, 0, '任何路径都不得调用 generateRaw');
    assert.equal(globalThis.oai_settings.openai_max_tokens, 55555, '全局 openai_max_tokens 未被改写');
});

test('缓存去重：同一条已识别回复重复 received/ended 事件不再重复发送识别请求', async () => {
    const h = await createHost('dedupe');
    h.api.updateSettings(AUTO);
    cardChat(h, 'dd', cards[1], '<bbs_end>2030-09-01 09:00</bbs_end>秋。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullRel('又过了一天', 1));
    await h.sendPlayer('继续。');
    const s = await h.receiveChar('又过了一天。');
    assert.equal(s.storyDate, '2030-09-02');
    const idx = h.active.chat.length - 1;
    const nonBirthday = () => h.sends.filter(x => x.kind !== 'birthday').length;
    const baseline = nonBirthday();
    // 重复触发同一楼的 received/rendered/ended
    for (let k = 0; k < 3; k++) {
        h.emit('received', idx, 'normal');
        h.emit('rendered', idx, 'normal');
        h.emit('ended', h.active.chat.length);
        await h.flush();
    }
    assert.equal(nonBirthday(), baseline, '重复事件不得追加识别请求');
    assert.equal(h.rawCalls, 0);
});

test('缓存去重：连续多次 getState 与记忆元数据变化不额外发送识别请求', async () => {
    const h = await createHost('getstate');
    h.api.updateSettings(AUTO);
    cardChat(h, 'gs', cards[2], '<bbs_end>2030-10-01 09:00</bbs_end>秋。');
    h.onKind('prepass', () => fullNone());
    h.onKind('full', () => fullNone());
    await h.sendPlayer('继续。');
    await h.receiveChar('好的。');
    const nonBirthday = () => h.sends.filter(x => x.kind !== 'birthday').length;
    const baseline = nonBirthday();
    for (let i = 0; i < 6; i++) h.api.getState();
    await h.flush();
    assert.equal(nonBirthday(), baseline, '连续 getState 不应发出识别请求');
    // 写入并改动记忆/摘要元数据，不应触发付费识别
    const meta = h.meta();
    meta.smartRecent = [{ text: '新记忆摘要版本', at: 1 }];
    meta.memoryVersion = (meta.memoryVersion || 0) + 1;
    for (let i = 0; i < 3; i++) h.api.getState();
    await h.flush();
    assert.equal(nonBirthday(), baseline, '记忆/摘要版本变化不应追加付费识别请求');
    assert.equal(h.rawCalls, 0);
});
