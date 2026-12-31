import test from 'node:test';
import assert from 'node:assert/strict';
import { getCycleInfo, buildInjection } from '../cycle.js';

// 合成样例：1月1日来经期、28天一轮、经期5天 → 第6–12天卵泡期、第13–15天排卵期、第16–28天黄体期
const cycle = (extra = {}) => ({
    seed: 'story-a', enabled: true, mode: 'notice', anchorDate: '2024-01-01',
    length: 28, periodLength: 5, regularity: 'regular', ovulationEnabled: true,
    phaseNames: {}, phaseDescriptions: {}, reactions: [],
    pregnancy: { enabled: false, probability: 0, conceivedDate: null },
    ...extra,
});
const state = (storyDate, c, extra = {}) => ({ storyDate, cycle: c, settings: {}, ...extra });
const dayDiff = (from, to) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000;

test('常规非经期注入给出周期第几天、本次经期已结束几天和距下一阶段的相对天数', () => {
    const c = cycle();
    // 卵泡期：2024-01-11 是周期第11天，经期5天 → 已结束6天，距排卵期（2024-01-13）约2天
    const info = getCycleInfo(c, '2024-01-11');
    assert.deepEqual([info.phase, info.day, info.phaseName, info.nextPhaseName, info.nextPhaseDate], ['follicular', 11, '卵泡期', '排卵期', '2024-01-13']);
    const prompt = buildInjection(state('2024-01-11', c));
    assert.equal(prompt, '当前阶段：卵泡期，周期第11天，经期已结束6天，距排卵期约2天；精力逐渐恢复，气色变好。');
    assert.ok(prompt.includes('周期第11天'));
    assert.ok(prompt.includes('经期已结束6天'));
    assert.ok(prompt.includes(`距排卵期约${dayDiff('2024-01-11', info.nextPhaseDate)}天`));
    assert.equal(dayDiff('2024-01-11', info.nextPhaseDate), 2);
    assert.doesNotMatch(prompt, /仅供参考|可能[^的]|刚过/);
});

test('常规周期每个非经期日的相对数字都与界面同源天数差一致', () => {
    const c = cycle();
    for (let offset = 5; offset < 28; offset++) {
        const date = new Date(Date.UTC(2024, 0, 1 + offset)).toISOString().slice(0, 10);
        const info = getCycleInfo(c, date);
        assert.notEqual(info.phase, 'period', date);
        const ended = info.day - c.periodLength;
        assert.ok(ended >= 1, date);
        const nextDays = dayDiff(date, info.nextPhaseDate);
        assert.ok(nextDays >= 1, date);
        const noticeCovers = info.nextPhaseName === '经期' && info.daysUntilNextPeriod >= 1 && info.daysUntilNextPeriod <= 3;
        const expected = noticeCovers
            ? `当前阶段：${info.phaseName}，周期第${info.day}天，经期已结束${ended}天`
            : `当前阶段：${info.phaseName}，周期第${info.day}天，经期已结束${ended}天，距${info.nextPhaseName}约${nextDays}天`;
        const prompt = buildInjection(state(date, c));
        assert.ok(prompt.startsWith(expected), `${date}: ${prompt}`);
        // 阶段相对数字本身不带绝对日期；临近下次经期时后半段原有的“下次预计经期：日期”提醒照旧
        assert.doesNotMatch(prompt.split('；')[0], /\d{4}[-/]\d{1,2}[-/]\d{1,2}/, `${date}: 阶段相对数字段不写绝对日期`);
    }
    // 排卵期当天也带相对数字：2024-01-14 为第14天，已结束9天，距黄体期（2024-01-16）约2天
    const ovulation = buildInjection(state('2024-01-14', c));
    assert.ok(ovulation.startsWith('当前阶段：排卵期，周期第14天，经期已结束9天，距黄体期约2天'));
});

test('自定义阶段名注入跟随自定义，不硬编码卵泡期和月经', () => {
    const c = cycle({ phaseNames: { follicular: '春意', period: '月潮', ovulation: '花信', luteal: '静候' } });
    const prompt = buildInjection(state('2024-01-11', c));
    assert.equal(prompt, '当前阶段：春意，周期第11天，月潮已结束6天，距花信约2天；精力逐渐恢复，气色变好。');
    assert.ok(prompt.includes('春意'));
    assert.ok(prompt.includes('月潮已结束6天'));
    assert.doesNotMatch(prompt, /卵泡期|月经|排卵期/);
});

test('hideDates=true（有 storyDateLabel）仍输出相对天数且不含日期串', () => {
    const c = cycle();
    for (const [date, expected] of [
        ['2024-01-11', '当前阶段：卵泡期，周期第11天，经期已结束6天，距排卵期约2天；精力逐渐恢复，气色变好。'],
        ['2024-01-16', '当前阶段：黄体期，周期第16天，经期已结束11天，距经期约13天；胸部发胀，容易困倦。'],
    ]) {
        const hidden = { storyDateLabel: '柏宝书·春三月' };
        const prompt = buildInjection(state(date, c, hidden));
        assert.equal(prompt, expected);
        assert.ok(prompt.includes(`周期第${getCycleInfo(c, date).day}天`));
        assert.ok(prompt.includes(`距${getCycleInfo(c, date).nextPhaseName}约${dayDiff(date, getCycleInfo(c, date).nextPhaseDate)}天`));
        assert.doesNotMatch(prompt, /\d{4}[-/]\d{1,2}[-/]\d{1,2}/);
        // 同一日期不隐藏时文案一致（相对数字不依赖绝对日期）
        assert.equal(prompt, buildInjection(state(date, c)));
    }
});

test('经期中保持原有经期进度与开始日逻辑，不出现已结束或周期第', () => {
    const c = cycle();
    const first = buildInjection(state('2024-01-01', c));
    assert.equal(first, '经期第1天，本次开始于2024-01-01；下腹发胀，容易疲倦。');
    const third = buildInjection(state('2024-01-03', c, { storyDateLabel: '柏宝书·春三月' }));
    assert.equal(third, '经期第3天；下腹发胀，容易疲倦。');
    for (const date of ['2024-01-01', '2024-01-05']) {
        const prompt = buildInjection(state(date, c));
        assert.match(prompt, new RegExp(`^经期第${getCycleInfo(c, date).day}天`));
        assert.doesNotMatch(prompt, /已结束|周期第|距.+约\d+天/);
    }
});

test('special 自定义阶段分支原样保留「当前阶段：…，阶段第…天」', () => {
    const custom = {
        kind: 'custom', seed: 'custom-seed', enabled: true, mode: 'notice',
        anchorDate: '2024-01-01', length: 28, periodLength: 5,
        specialProfiles: { custom: { anchorDate: '2024-01-10', length: 999, stages: [
            { name: '甲段', days: 2, description: '甲段描述' }, { name: '乙段', days: 3, description: '乙段描述' },
        ] } },
    };
    const advanced = { settings: { advancedMode: true } };
    assert.equal(buildInjection(state('2024-01-10', custom, advanced)), '当前阶段：甲段，阶段第1天；甲段描述');
    assert.equal(buildInjection(state('2024-01-12', custom, advanced)), '当前阶段：乙段，阶段第1天；乙段描述');
    assert.doesNotMatch(buildInjection(state('2024-01-10', custom, advanced)), /周期第|已结束|距.+约\d+天/);
});

test('怀孕分支原样保留「孕期：」输出，不混入常规周期相对数字', () => {
    const c = cycle({ pregnancy: { enabled: true, probability: 1, conceivedDate: '2024-01-14' } });
    const prompt = buildInjection(state('2024-01-21', c));
    assert.match(prompt, /^孕期：3周0天；孕早期；/);
    assert.doesNotMatch(prompt, /周期第|已结束|距.+约\d+天|下次预计|当前阶段/);
});

test('黄体期临近下次经期时保留相对进度与下次预计提醒，不重复写距经期', () => {
    const c = cycle();
    // 2024-01-28：周期第28天，已结束23天；下次预计经期提醒已含还有1天，不再重复「距经期约1天」
    const prompt = buildInjection(state('2024-01-28', c));
    assert.equal(prompt, '当前阶段：黄体期，周期第28天，经期已结束23天；下次预计经期：2024-01-29（还有1天）；胸部发胀，容易困倦。');
    assert.equal((prompt.match(/下次预计/g) ?? []).length, 1);
    assert.ok(!prompt.includes('距经期约'));
    assert.ok(prompt.includes('还有1天'));
    // 隐藏日期时：相对数字保留，下次预计沿用隐藏日期的原措辞
    const hidden = buildInjection(state('2024-01-28', c, { storyDateLabel: '柏宝书·春三月' }));
    assert.equal(hidden, '当前阶段：黄体期，周期第28天，经期已结束23天；下次预计经期还有1天；胸部发胀，容易困倦。');
    assert.equal((hidden.match(/下次预计/g) ?? []).length, 1);
    assert.doesNotMatch(hidden, /\d{4}[-/]\d{1,2}[-/]\d{1,2}/);
    // 超出通知天数时没有下次预计，但仍有阶段相对数字（含距经期约N天）
    const far = buildInjection(state('2024-01-20', c));
    assert.doesNotMatch(far, /下次预计/);
    assert.match(far, /^当前阶段：黄体期，周期第20天，经期已结束15天，距经期约9天；/);
    // 关闭临近提醒（periodNoticeDays=0）时同样不出现下次预计，但保留距经期约N天
    const off = buildInjection(state('2024-01-28', cycle({ periodNoticeDays: 0 })));
    assert.doesNotMatch(off, /下次预计/);
    assert.ok(off.includes('距经期约1天'));
});
