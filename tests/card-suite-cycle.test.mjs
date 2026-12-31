// 样例卡综合用例：周期数学 / 注入与隐私 / 多轮亲密受孕 / 纪念日生日 / 方案与多卡隔离。
// 全部使用共享宿主工具，禁止真实 fetch 外发；宿主 generateRaw 必须为 0 次。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
    loadSuiteCards, createHost, validDateStr, dayDiff, addDaysStr,
    exactDateEvidence, relDateEvidence,
} from './card-suite-helper.mjs';
import {
    getCycleInfo, buildInjection, getPromptView,
    pregnancyChance, protectedRate, DEFAULT_PROTECTED_RATE,
} from '../cycle.js';

const CARDS = loadSuiteCards();
const card = i => CARDS[i % CARDS.length].card;

// ---- 通用宿主：开一个手动日期的普通周期聊天 ----
async function bootCycle(tag, { cycle = {}, settings = {}, storyDate = '2031-03-10', cardIndex = 0 } = {}) {
    const h = await createHost(tag);
    h.newChat('chat-' + tag, card(cardIndex), [{ mes: '占位开场。', is_user: false, send_date: 'm0' }]);
    h.api.updateSettings({
        enabled: true, cycleEnabled: true, injectEnabled: true, calendarEnabled: true,
        weatherEnabled: false, smartEnabled: false, onboardingDone: true, ...settings,
    });
    h.api.setDateMode('manual');
    h.api.setStoryDate(storyDate);
    h.api.updateCycle({ enabled: true, length: 28, periodLength: 5, ...cycle });
    return h;
}

// =====================================================================================
// 1. 周期数学与默认起算日
// =====================================================================================
test('getCycleInfo 全年扫描：day 在 [1,length]、period 与 day<=periodLength 一致、nextPhaseDate 非负', () => {
    for (const length of [21, 28, 35]) {
        for (const periodLength of [3, 5, 7]) {
            for (const regularity of ['regular', 'irregular']) {
                const cycle = {
                    enabled: true, length, periodLength, regularity,
                    anchorDate: '2031-01-01', seed: `s-${length}-${periodLength}-${regularity}`,
                };
                for (let i = 0; i < 365; i++) {
                    const date = addDaysStr('2031-01-01', i);
                    const info = getCycleInfo(cycle, date);
                    const tag = `${length}/${periodLength}/${regularity}/${date}`;
                    assert.ok(info, 'info ' + tag);
                    assert.ok(info.day >= 1 && info.day <= info.length, `day范围 ${tag} day=${info.day} len=${info.length}`);
                    assert.equal(info.phase === 'period', info.day <= periodLength, `经期一致 ${tag} day=${info.day} pl=${periodLength}`);
                    if (info.nextPhaseDate) {
                        assert.ok(validDateStr(info.nextPhaseDate), 'nextPhaseDate 合法 ' + tag);
                        assert.ok(dayDiff(date, info.nextPhaseDate) >= 0, `nextPhaseDate 非负 ${tag} ${info.nextPhaseDate}`);
                    }
                }
            }
        }
    }
});

test('getCycleInfo 同输入同种子多次完全相等（稳定）', () => {
    const cases = [
        { enabled: true, length: 28, periodLength: 5, regularity: 'regular', anchorDate: '2031-01-01', seed: 'stable-a' },
        { enabled: true, length: 31, periodLength: 4, regularity: 'irregular', anchorDate: '2030-06-01', seed: 'stable-b' },
        { enabled: true, length: 24, periodLength: 6, regularity: 'regular', anchorDate: '2032-02-15', seed: 'stable-c' },
    ];
    for (const cycle of cases) {
        for (const date of ['2031-03-01', '2031-07-19', '2032-01-31', '2033-11-05']) {
            const a = getCycleInfo(cycle, date);
            const b = getCycleInfo(cycle, date);
            assert.deepEqual(a, b, `稳定 ${cycle.seed}/${date}`);
        }
    }
});

test('getCycleInfo 边界 length 21/35 与 periodLength 极值仍自洽', () => {
    for (const [length, periodLength] of [[21, 3], [21, 7], [35, 3], [35, 7]]) {
        const cycle = { enabled: true, length, periodLength, regularity: 'regular', anchorDate: '2031-01-01', seed: `edge-${length}-${periodLength}` };
        for (let i = 0; i < 60; i++) {
            const date = addDaysStr('2031-01-01', i);
            const info = getCycleInfo(cycle, date);
            assert.ok(info.day >= 1 && info.day <= length, `edge day ${length}/${periodLength}/${date}`);
            assert.equal(info.phase === 'period', info.day <= periodLength, `edge period ${length}/${periodLength}/${date}`);
        }
    }
});

test('firstStartDay 1/15/28/31/null 写入后 cycleInfo 自洽，2月31号与6月31号按真实契约夹取', async () => {
    for (const day of [1, 15, 28, 31, null]) {
        const h = await createHost('fsd-' + day);
        h.newChat('fsd-' + day, card(0), [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
        h.api.updateSettings({ enabled: true, cycleEnabled: true, smartEnabled: false, onboardingDone: true });
        h.api.setDateMode('manual');
        h.api.setStoryDate('2031-06-20');
        h.api.updateCycle({ enabled: true, length: 28, periodLength: 5, firstStartDay: day });
        const st = h.api.getState();
        assert.equal(st.cycle.firstStartDay ?? null, day ?? null, 'firstStartDay 保存 ' + day);
        assert.ok(st.cycleInfo && st.cycleInfo.day >= 1 && st.cycleInfo.day <= st.cycleInfo.length, 'day范围 ' + day);
        assert.equal(h.rawCalls, 0);
    }
    // 2 月没有 31 号：取当月末 28 号（2031 非闰年）作为本周期起算日。
    const feb = await createHost('fsd-feb');
    feb.newChat('fsd-feb', card(0), [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
    feb.api.updateSettings({ enabled: true, cycleEnabled: true, smartEnabled: false, onboardingDone: true });
    feb.api.setDateMode('manual');
    feb.api.setStoryDate('2031-02-28');
    feb.api.updateCycle({ enabled: true, length: 28, periodLength: 5, firstStartDay: 31 });
    assert.equal(feb.api.getState().cycleInfo.periodStart, '2031-02-28');
    // 6 月只有 30 天：6 月 31 号夹取为 6 月 30 号。
    const jun = await createHost('fsd-jun');
    jun.newChat('fsd-jun', card(0), [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
    jun.api.updateSettings({ enabled: true, cycleEnabled: true, smartEnabled: false, onboardingDone: true });
    jun.api.setDateMode('manual');
    jun.api.setStoryDate('2031-06-30');
    jun.api.updateCycle({ enabled: true, length: 28, periodLength: 5, firstStartDay: 31 });
    assert.equal(jun.api.getState().cycleInfo.periodStart, '2031-06-30');
    assert.equal(feb.rawCalls, 0);
    assert.equal(jun.rawCalls, 0);
});

// =====================================================================================
// 2. 周期注入与隐私开关
// =====================================================================================
test('非经期注入含相对位置：周期第D天 / 经期已结束N天 / 距下阶段天数与 dayDiff 一致', async () => {
    const h = await bootCycle('rel', { cycle: { anchorDate: '2031-03-01', length: 28, periodLength: 5 } });
    const info = h.state.cycleInfo;
    assert.equal(info.phase !== 'period', true, '应为非经期');
    const text = buildInjection(h.state);
    assert.match(text, new RegExp(`周期第${info.day}天`), '周期第D天: ' + text);
    const ended = info.day - 5;
    if (ended >= 1) assert.match(text, new RegExp(`经期已结束${ended}天`), '经期已结束N天: ' + text);
    if (info.nextPhaseDate) {
        const n = dayDiff('2031-03-10', info.nextPhaseDate);
        assert.ok(n >= 1, 'nextDays>=1');
        assert.match(text, new RegExp(`距${info.nextPhaseName}约${n}天`), '距下阶段: ' + text);
    }
    assert.equal(h.rawCalls, 0);
});

test('传 storyDateLabel 的注入不含 YYYY-MM-DD 绝对日期串', async () => {
    const h = await bootCycle('label', { cycle: { anchorDate: '2031-03-01', length: 28, periodLength: 5 } });
    const hidden = buildInjection({ ...h.state, storyDateLabel: true });
    assert.ok(hidden.length > 0, '隐藏日期时仍有相对事实');
    assert.doesNotMatch(hidden, /\d{4}-\d{2}-\d{2}/, '不应含绝对日期: ' + hidden);
    assert.match(hidden, /周期第\d+天/, '仍保留相对位置');
    assert.equal(h.rawCalls, 0);
});

test('cycle.mode===player（不告诉角色）时注入不含玩家周期事实', async () => {
    const h = await bootCycle('privacy', { cycle: { anchorDate: '2031-03-01', length: 28, periodLength: 5 } });
    assert.match(buildInjection(h.state), /周期第|当前阶段/, '默认告知时含周期');
    h.api.updateCycle({ mode: 'player' });
    const text = buildInjection(h.state);
    assert.doesNotMatch(text, /周期第|当前阶段|经期|卵泡期|黄体期|排卵期/, '不告诉时不注入: ' + text);
    assert.equal(getPromptView(h.state, 'cycle', 'player').actual, '');
    assert.equal(h.rawCalls, 0);
});

test('phaseNames 自定义名称替换默认名（经期→小日子）', async () => {
    const h = await bootCycle('phaseNames', {
        cycle: { anchorDate: '2031-03-01', length: 28, periodLength: 5, phaseNames: { period: '小日子' } },
        storyDate: '2031-03-03',
    });
    assert.equal(h.state.cycleInfo.phase, 'period', '应处于经期');
    const text = buildInjection(h.state);
    assert.match(text, /小日子第3天/, '自定义名称: ' + text);
    assert.doesNotMatch(text, /经期第3天/, '不硬写默认名');
    assert.equal(h.rawCalls, 0);
});

// =====================================================================================
// 3. 纪念日与生日（纯 buildInjection）
// =====================================================================================
function annState(events, storyDate, ann = {}, extra = {}) {
    return {
        storyDate, events,
        settings: { enabled: true, calendarEnabled: true, injectEnabled: true, anniversaries: { enabled: true, mode: 'notice', ...ann }, ...extra },
    };
}

test('includeBirthdays 默认不发送卡/人设生日，手动与剧情事件仍按原开关', () => {
    const events = [
        { id: 'card-b', title: '乙生日', date: '2025-03-10', type: 'birthday', source: 'card' },
        { id: 'persona-b', title: '甲生日', date: '2025-03-10', type: 'birthday', source: 'persona' },
        { id: 'manual-b', title: '妈妈生日', date: '2025-03-10', type: 'birthday', source: 'manual' },
        { id: 'story-m', title: '相遇', date: '2025-03-10', type: 'first_meet', source: 'auto' },
    ];
    for (const ann of [{}, { includeBirthdays: false }, { includeBirthdays: 'true' }, { includeBirthdays: 1 }, { includeBirthdays: null }]) {
        const text = buildInjection(annState(events, '2025-03-10', ann));
        assert.doesNotMatch(text, /乙生日|甲生日/, '默认不发卡/人设生日 ' + JSON.stringify(ann));
        assert.match(text, /妈妈生日/);
        assert.match(text, /相遇：纪念日/);
    }
    const on = buildInjection(annState(events, '2025-03-10', { includeBirthdays: true }));
    assert.match(on, /乙生日/);
    assert.match(on, /甲生日/);
    assert.match(on, /妈妈生日/);
});

test('includeBirthdays 严格为 true 才把卡/人设生日并入纪念日（手动显式打开）', () => {
    const events = [
        { id: 'card-b', title: '乙生日', date: '2025-03-10', type: 'birthday', source: 'card' },
        { id: 'persona-b', title: '甲生日', date: '2025-03-10', type: 'birthday', source: 'persona' },
    ];
    assert.equal(buildInjection(annState(events, '2025-03-10', { includeBirthdays: false })), '');
    const on = buildInjection(annState(events, '2025-03-10', { includeBirthdays: true }));
    assert.match(on, /乙生日/);
    assert.match(on, /甲生日/);
    // 其他发送开关关闭时，包含生日也不能绕过。
    for (const extra of [{ enabled: false }, { calendarEnabled: false }, { injectEnabled: false }]) {
        assert.equal(buildInjection(annState(events, '2025-03-10', { includeBirthdays: true }, extra)), '');
    }
});

test('2/29 生日在平年与闰年的提醒规则（平年 2/28，闰年 2/29）', () => {
    const leap = annState([{ id: 'card-b', title: '乙生日', date: '2024-02-29', type: 'birthday', source: 'card' }], '2025-02-28', { includeBirthdays: true });
    assert.equal(buildInjection(leap), '乙生日');
    leap.storyDate = '2025-03-01';
    assert.equal(buildInjection(leap), '');
    leap.storyDate = '2028-02-29';
    assert.equal(buildInjection(leap), '乙生日');
    leap.storyDate = '2028-02-28';
    assert.equal(buildInjection(leap), '');
});

test("type 'other' 一次性事件当天出现、过后不周年", () => {
    const ev = [{ id: 'o1', title: '搬家', date: '2031-03-20', type: 'other', source: 'manual' }];
    assert.equal(buildInjection(annState(ev, '2031-03-20')), '搬家：纪念日');
    assert.equal(buildInjection(annState(ev, '2032-03-20')), '');
    assert.equal(buildInjection(annState(ev, '2031-03-19')), '');
});

// =====================================================================================
// 4. 多轮亲密与受孕判定
// =====================================================================================
function fullIntimacy(date, extra = {}) {
    return { storyDate: date, dateEvidence: { kind: 'exact', value: date }, storyTime: null, weatherRegions: [], events: [],
        intimacy: { happened: true, protection: 'no', dream: false, conceptionOpportunity: true }, ...extra };
}

const SMART_YES = { happened: true, protection: 'no', dream: false, conceptionOpportunity: true };

// 智能独占：推一条角色消息后显式 recognizeOnce，让模型回包结果落库（对齐现有 intimacy-time 用例）。
// 消息文本需点名双方，宿主据此判定亲密归属到当前玩家档案。
async function smartIntimacyRun(tag, pregnancyPatch, { text = '你与阿舟今天发生了性关系，双方都没有使用任何避孕措施。', intimacy, cardIndex = 0 } = {}) {
    const h = await createHost(tag);
    const named = { ...card(cardIndex), name: '阿舟', data: { ...card(cardIndex).data, name: '阿舟' } };
    const chat = h.mkChat('smart-' + tag, named, [
        { mes: '2031年3月9日。', is_user: false, send_date: 'm0' },
        { mes: text, is_user: false, send_date: 'm1' },
    ], { name1: '小满' });
    h.go(chat);
    h.api.updateSettings({ enabled: true, cycleEnabled: true, calendarEnabled: true, intimacyRecord: true,
        smartEnabled: true, smartAutoEnabled: true, weatherEnabled: false, onboardingDone: true });
    h.api.updateCycle({ enabled: true, anchorDate: '2031-03-01', length: 28, periodLength: 5, pregnancy: pregnancyPatch });
    h.onKind('full', () => ({
        storyDate: '2031-03-10', dateEvidence: { kind: 'exact', value: '2031年3月10日' },
        storyTime: null, weatherRegions: [], events: [],
        ...(intimacy === undefined ? {} : { intimacy }),
    }));
    await h.api.recognizeOnce();
    return h;
}

test('pregnancy 关闭 vs 开启：pregnancyAttempts / notice / conceivedDate 行为', async () => {
    const off = await smartIntimacyRun('preg-off', { enabled: false, mode: 'fixed', probability: 1 }, { intimacy: SMART_YES });
    assert.equal((off.meta().pregnancyAttempts || []).length, 0, '关闭时不记受孕判定');
    assert.equal(off.state.cycle.pregnancy.conceivedDate ?? null, null, '关闭时不落 conceivedDate');
    assert.equal(off.rawCalls, 0);

    const on = await smartIntimacyRun('preg-on', { enabled: true, mode: 'fixed', probability: 1 }, { intimacy: SMART_YES });
    const onAttempts = on.meta().pregnancyAttempts || [];
    assert.ok(onAttempts.length >= 1, '开启且明确机会时记录判定');
    assert.equal(onAttempts[0].conceived, true, '概率 1 时判定为受孕');
    assert.ok((on.meta().intimacyRecords || []).length >= 1, '受孕判定同时留下亲密记录');
    assert.equal(on.rawCalls, 0);
});

test('避孕开关 pregnancy.protection=true 时概率按 protectedRate 折减', () => {
    assert.equal(protectedRate({}), DEFAULT_PROTECTED_RATE);
    assert.equal(protectedRate({ protectedRate: 0.25 }), 0.25);
    assert.equal(protectedRate({ protectedRate: 2 }), 1);
    assert.equal(protectedRate({ protectedRate: -1 }), 0);
    const base = { enabled: true, kind: 'regular', length: 28, periodLength: 5, anchorDate: '2031-03-01', pregnancy: { enabled: true, mode: 'fixed', probability: 0.5 } };
    assert.equal(pregnancyChance(base, '2031-03-10').probability, 0.5, '未避孕保持原概率');
    const protectedCycle = { ...base, pregnancy: { enabled: true, mode: 'fixed', probability: 0.5, protection: true } };
    const p = pregnancyChance(protectedCycle, '2031-03-10');
    assert.equal(p.protected, true);
    assert.equal(p.probability, 0.5 * DEFAULT_PROTECTED_RATE, '避孕默认折减到一成');
    const custom = { ...base, pregnancy: { enabled: true, mode: 'fixed', probability: 0.8, protection: true, protectedRate: 0.25 } };
    assert.equal(pregnancyChance(custom, '2031-03-10').probability, 0.8 * 0.25, '自定义折减率');
    // 剧情明写未避孕(protection:false)盖过开关。
    assert.equal(pregnancyChance(protectedCycle, '2031-03-10', false).probability, 0.5, '明写没戴套时按原概率');
});

test('智能独占下模型亲密漏答/空回时不拿本地正则补亲密', async () => {
    const h = await smartIntimacyRun('preg-empty', { enabled: true, mode: 'fixed', probability: 1 },
        { intimacy: undefined });
    const meta = h.meta();
    assert.equal((meta.pregnancyAttempts || []).length, 0, '不得用本地关键词补亲密判定');
    assert.equal((meta.intimacyRecords || []).length, 0, '不得用本地关键词补亲密记录');
    assert.equal(h.state.cycle.pregnancy.conceivedDate ?? null, null);
    assert.equal(h.rawCalls, 0);
});

test('discovery 选项值写入 updateCycle 后都能保存读回', async (t) => {
    const h = await bootCycle('disc-keys', { cycle: { anchorDate: '2031-03-01', length: 28, periodLength: 5 } });
    for (const k of ['self', 'partner', 'friend', 'accident', 'known']) {
        h.api.updateCycle({ discovery: k });
        assert.equal(h.api.getState().cycle.discovery, k, '读回 discovery=' + k);
    }
    assert.equal(h.rawCalls, 0);
});

test('discoveryDelayDays 与旧档 discoveryWait 按真实契约影响角色知情', async () => {
    const h = await createHost('disc-delay');
    h.newChat('disc-delay', card(0), [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
    h.api.updateSettings({ enabled: true, cycleEnabled: true, injectEnabled: true, smartEnabled: false, weatherEnabled: false, onboardingDone: true });
    h.api.setDateMode('manual');
    h.api.setStoryDate('2026-03-10');
    h.api.updateCycle({ enabled: true, anchorDate: '2026-03-01', length: 28, periodLength: 5, discovery: 'partner',
        pregnancy: { enabled: true, mode: 'fixed', probability: 1 } });
    await h.receiveChar('我们做了爱。');
    const actual = () => h.api.getPromptView('cycle', 'notice').actual;
    for (const date of ['2026-03-10', '2026-03-19']) {
        h.api.setStoryDate(date);
        assert.doesNotMatch(actual(), /孕|宝宝|胎|发现安排/, '尚早不揭晓 ' + date);
    }
    h.api.setStoryDate('2026-03-20');
    assert.match(actual(), /发现安排/, '可测出后出现发现安排');
    assert.doesNotMatch(actual(), /孕|宝宝|胎/, '发现安排不等于直接说怀孕');
    h.api.setStoryDate('2026-03-20');
    h.api.updateCycle({ discoveryDelayDays: 11 });
    assert.doesNotMatch(actual(), /发现安排|孕/, '延迟 11 天时未到');
    h.api.updateCycle({ discoveryDelayDays: 0 });
    assert.match(actual(), /发现安排/, '延迟归零后恢复');
    h.api.updateCycle({ discoveryWait: true });
    assert.match(actual(), /发现安排/, '旧档 discoveryWait=true 残留不再阻断线索');
    h.api.updateCycle({ discoveryWait: false, discovery: 'known' });
    assert.match(actual(), /孕/, '已知/明确揭晓后放开');
    assert.equal(h.rawCalls, 0);
});

test('tryPregnancy 只读：调用前后怀孕记录与元数据不变', async () => {
    const h = await createHost('trypreg');
    h.newChat('trypreg', card(0), [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
    h.api.updateSettings({ enabled: true, cycleEnabled: true, injectEnabled: true, smartEnabled: false, weatherEnabled: false, onboardingDone: true });
    h.api.setDateMode('manual');
    h.api.setStoryDate('2026-03-10');
    h.api.updateCycle({ enabled: true, anchorDate: '2026-03-01', length: 28, periodLength: 5, pregnancy: { enabled: true, mode: 'fixed', probability: 1 } });
    await h.receiveChar('我们做了爱。');
    const conceivedBefore = h.api.getState().cycle.pregnancy.conceivedDate;
    assert.equal(conceivedBefore, '2026-03-10', '本地明确亲密且概率 1 时已受孕');
    const beforeMeta = JSON.stringify(h.meta());
    const beforeAttempts = JSON.stringify(h.meta().pregnancyAttempts || []);
    const result = h.api.tryPregnancy();
    assert.ok(result && typeof result === 'object', 'tryPregnancy 返回结果对象');
    assert.equal(result.conceived, true, '已受孕时只读判定为怀上');
    assert.equal(JSON.stringify(h.meta()), beforeMeta, '调用后元数据不变（只读）');
    assert.equal(JSON.stringify(h.meta().pregnancyAttempts || []), beforeAttempts, '不改怀孕判定记录');
    assert.equal(h.api.getState().cycle.pregnancy.conceivedDate, conceivedBefore, '受孕日期不被改写');
    assert.equal(h.rawCalls, 0);
});

// =====================================================================================
// 5. 事件墓碑 / 方案 / 多卡隔离
// =====================================================================================
test('saveEvent 后 deleteEvent：被删 id 进 tombstones 且注入不再出现', async () => {
    const h = await bootCycle('tomb', { storyDate: '2031-03-20' });
    h.api.saveEvent({ id: 'ev1', title: '搬家', date: '2031-03-20', type: 'other' });
    assert.ok(h.api.getState().events.some(e => e.id === 'ev1'), '保存后存在');
    h.api.deleteEvent('ev1');
    const st = h.api.getState();
    assert.ok(!st.events.some(e => e.id === 'ev1'), '删除后不在 events');
    assert.ok((h.meta().tombstones || []).includes('ev1'), '进入 tombstones');
    assert.doesNotMatch(buildInjection(h.state), /搬家/, '注入中不再出现');
    assert.equal(h.rawCalls, 0);
});

test('方案函数存在；applyCycleScheme 只恢复偏好不改目标聊天已存 anchor 事实', async () => {
    const h = await bootCycle('scheme', { cycle: { anchorDate: '2031-03-01', length: 28, periodLength: 5 } });
    for (const fn of ['saveCycleScheme', 'applyCycleScheme', 'deleteCycleScheme', 'setDefaultCycleScheme', 'setCardCycleScheme']) {
        assert.equal(typeof h.api[fn], 'function', '存在方法 ' + fn);
    }
    const id = h.api.saveCycleScheme('方案A');
    assert.ok(id, 'saveCycleScheme 返回 id');
    h.api.updateCycle({ anchorDate: '2031-04-01', length: 35 });
    assert.equal(h.api.getState().cycle.length, 35, '改动生效');
    h.api.applyCycleScheme(id);
    const st = h.api.getState();
    assert.equal(st.cycle.length, 28, '方案恢复偏好 length=28');
    assert.equal(st.cycle.anchorDate, '2031-04-01', '方案不含 anchor，保留聊天已存事实');
    h.api.setCardCycleScheme(id);
    h.api.setDefaultCycleScheme(id);
    assert.equal(h.rawCalls, 0);
});

test('多卡切换：卡A写入的 anchor/手填周期不串到卡B的独立记录', async () => {
    const h = await createHost('iso');
    const a = { ...card(0), avatar: 'iso-a.png', data: { ...card(0).data } };
    const b = { ...card(1), avatar: 'iso-b.png', data: { ...card(1).data } };
    const chatA = h.mkChat('iso-a', a, [{ mes: '甲。', is_user: false, send_date: 'm0' }]);
    const chatB = h.mkChat('iso-b', b, [{ mes: '乙。', is_user: false, send_date: 'm0' }]);

    h.go(chatA);
    h.api.updateSettings({ enabled: true, cycleEnabled: true, smartEnabled: false, onboardingDone: true });
    h.api.setDateMode('manual');
    h.api.setStoryDate('2031-03-10');
    h.api.updateCycle({ enabled: true, anchorDate: '2031-03-01', length: 28, periodLength: 5 });
    assert.equal(h.api.getState().cycle.anchorDate, '2031-03-01', '卡A anchor');

    h.go(chatB);
    h.api.updateSettings({ enabled: true, cycleEnabled: true, smartEnabled: false, onboardingDone: true });
    h.api.setDateMode('manual');
    h.api.setStoryDate('2031-05-10');
    h.api.updateCycle({ enabled: true, anchorDate: '2031-05-01', length: 30, periodLength: 6 });
    assert.equal(h.api.getState().cycle.anchorDate, '2031-05-01', '卡B anchor 独立');

    h.go(chatA);
    assert.equal(h.api.getState().cycle.anchorDate, '2031-03-01', '卡A 记录保持');
    assert.equal(h.api.getState().cycle.length, 28, '卡A 长度保持');
    assert.equal(h.rawCalls, 0);
});

test('所有已建宿主实例 generateRaw 必须为 0 次（汇总）', async () => {
    for (let i = 0; i < 3; i++) {
        const h = await createHost('raw-' + i);
        h.newChat('raw-' + i, card(0), [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
        h.api.updateSettings({ enabled: true, cycleEnabled: true, smartEnabled: false, onboardingDone: true });
        h.api.setDateMode('manual');
        h.api.setStoryDate('2031-03-10');
        h.api.updateCycle({ enabled: true, anchorDate: '2031-03-01', length: 28, periodLength: 5 });
        assert.equal(h.rawCalls, 0, 'rawCalls 应为 0');
    }
});

test('getCycleInfo 关闭返回 null，登记孕期给出「孕期」阶段与周数', () => {
    assert.equal(getCycleInfo({ enabled: false, length: 28 }, '2031-03-10'), null);
    assert.equal(getCycleInfo(null, '2031-03-10'), null);
    const cycle = {
        enabled: true, length: 28, periodLength: 5, anchorDate: '2031-01-01',
        pregnancy: { enabled: true, registration: { date: '2031-03-01', days: 70 } },
    };
    const info = getCycleInfo(cycle, '2031-03-10');
    assert.ok(info, '孕期应返回信息');
    assert.equal(info.phaseName, '孕期');
    assert.equal(info.phase, null);
    assert.ok(info.pregnancy && info.pregnancy.weeks >= 10, '孕周按登记天数+经过天数计算');
    assert.equal(info.pregnancy.stage, 'early');
});

test('pregnancyChance phase 模式按当天阶段概率取权重', () => {
    const cycle = {
        enabled: true, kind: 'regular', length: 28, periodLength: 5, anchorDate: '2031-01-01',
        pregnancy: { enabled: true, mode: 'phase', phaseProbabilities: { period: 0.02, follicular: 0.1, ovulation: 0.3, luteal: 0.03 } },
    };
    const periodDay = getCycleInfo({ ...cycle, pregnancy: null }, '2031-01-03');
    assert.equal(periodDay.phase, 'period');
    const p = pregnancyChance(cycle, '2031-01-03');
    assert.equal(p.phase, 'period');
    assert.equal(p.probability, 0.02, '经期阶段取经期权重');
    const ov = getCycleInfo({ ...cycle, pregnancy: null }, '2031-01-14');
    assert.equal(ov.phase, 'ovulation');
    assert.equal(pregnancyChance(cycle, '2031-01-14').probability, 0.3, '排卵阶段取排卵权重');
});
