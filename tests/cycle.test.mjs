import test from 'node:test';
import assert from 'node:assert/strict';
import { getCycleInfo, projectAutomaticCycleDate, cycleLengthRange, buildInjection, evaluatePregnancy, isPregnancyOpportunity, getPromptView, pregnancyChance, DEFAULT_DESCRIPTIONS, DEFAULT_PREGNANCY_DESCRIPTIONS, DEFAULT_PREGNANCY_BABY, DEFAULT_PHASE_PROBABILITIES } from '../cycle.js';

const cycle = () => ({
    seed: 'story-a', enabled: true, mode: 'notice', anchorDate: '2024-01-01',
    length: 28, periodLength: 5, regularity: 'regular', ovulationEnabled: true,
    phaseNames: {}, phaseDescriptions: {}, reactions: [],
    pregnancy: { enabled: false, probability: 0, conceivedDate: null },
});

test('story dates determine phases, including dates before the anchor', () => {
    const c = cycle();
    assert.equal(getCycleInfo(c, null), null);
    assert.equal(getCycleInfo(c, '2024-02-30'), null);
    assert.equal(getCycleInfo({ ...c, enabled: false }, '2024-01-01'), null);
    assert.equal(getCycleInfo(c, '2024-01-01').phase, 'period');
    assert.equal(getCycleInfo(c, '2024-01-05').day, 5);
    assert.equal(getCycleInfo(c, '2024-01-06').phase, 'follicular');
    assert.equal(getCycleInfo(c, '2024-01-14').phase, 'ovulation');
    assert.equal(getCycleInfo(c, '2024-01-14').ovulationDate, '2024-01-14');
    assert.equal(getCycleInfo(c, '2024-01-20').phase, 'luteal');
    assert.equal(getCycleInfo(c, '2024-01-29').day, 1);
    assert.equal(getCycleInfo(c, '2023-12-31').day, 28);
    for(const ovulationEnabled of [false,undefined]) {
        const old={...c,ovulationEnabled};
        assert.equal(getCycleInfo(old,'2024-01-14').phase,'ovulation');
        assert.equal(getCycleInfo(old,'2024-01-14').ovulationDate,'2024-01-14');
    }
});

test('自动日期首次校准只平移普通隐式锚点，保留不规律序列、阶段和机会概率',()=>{
    const base={...cycle(),anchorDate:null,seed:'synthetic-calibration',regularity:'irregular',variationDays:3,
        pregnancy:{enabled:true,mode:'phase',phaseProbabilities:{period:0.1,follicular:0.2,ovulation:0.3,luteal:0.4}}};
    const calibration={temporaryDate:'2000-03-10',actualDate:'2031-04-20'},projected=projectAutomaticCycleDate(base,calibration);
    const add=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);
    for(const days of [0,1,9,35,400]) {
        const before=getCycleInfo(base,add(calibration.temporaryDate,days)),after=getCycleInfo(projected,add(calibration.actualDate,days));
        assert.deepEqual([after.day,after.length,after.phase,after.daysUntilNextPeriod,after.reactions],
            [before.day,before.length,before.phase,before.daysUntilNextPeriod,before.reactions],String(days));
        assert.deepEqual(pregnancyChance(projected,add(calibration.actualDate,days)),pregnancyChance(base,add(calibration.temporaryDate,days)),String(days));
    }
    assert.equal(base.anchorDate,null);assert.equal(JSON.stringify(projected).includes('auto-date-shift'),false);
    for(const fixed of [
        {...base,anchorDate:'2000-03-01'}, {...base,firstStartDay:12}, {...base,initialAnchorDate:'2000-03-01'},
        {...base,kind:'custom'}, {...base,pregnancy:{enabled:true,registration:{date:'2000-03-01',days:60}}},
    ])assert.equal(projectAutomaticCycleDate(fixed,calibration),fixed,'fixed or factual cycles are not projected');
});

test('不规律周期范围统一规范化，边界仍保证周期长于经期', () => {
    assert.deepEqual(cycleLengthRange({}), { min: 25, max: 31, days: 3 });
    assert.deepEqual(cycleLengthRange({ length: 14, periodLength: 14, variationDays: 10 }), { min: 14, max: 24, days: 10 });
    assert.deepEqual(cycleLengthRange({ length: 90, periodLength: 5, variationDays: 99 }), { min: 80, max: 90, days: 10 });
    assert.deepEqual(cycleLengthRange({ length: 28, periodLength: 5, variationDays: 0 }), { min: 27, max: 29, days: 1 });
    assert.deepEqual(cycleLengthRange({ length: 28, periodLength: 5, variationDays: 2.6 }), { min: 25, max: 31, days: 3 });
});

test('不规律周期按稳定分块生成，±3 权重准确且远日期可正反查', () => {
    const c = { ...cycle(), seed: 'synthetic-cycle-seed', regularity: 'irregular', variationDays: 3 };
    const blocks = [];
    let date = c.anchorDate;
    for (let block = 0; block < 2; block++) {
        const lengths = [];
        for (let i = 0; i < 100; i++) {
            const info = getCycleInfo(c, date);
            assert.equal(info.day, 1);
            assert.equal(info.periodStart, date);
            assert.ok(info.length >= 25 && info.length <= 31);
            lengths.push(info.length);
            date = info.nextPeriodDate;
        }
        blocks.push(lengths);
    }
    const counts = new Map();
    for (const length of blocks[0]) counts.set(length, (counts.get(length) || 0) + 1);
    assert.deepEqual(Object.fromEntries([...counts].sort((a, b) => a[0] - b[0])), {
        25: 5, 26: 10, 27: 20, 28: 30, 29: 20, 30: 10, 31: 5,
    });
    assert.notDeepEqual(blocks[1], blocks[0], '相邻分块不机械重复同一排列');
    assert.ok(blocks[0].some((length, i) => i >= 2 && length !== blocks[0][i % 2]), '不是两轮交替');
    for (const storyDate of ['0100-01-01', '2024-08-19', '9000-12-31']) {
        const first = getCycleInfo(c, storyDate), again = getCycleInfo(c, storyDate);
        assert.deepEqual(again, first, storyDate);
        assert.ok(first.day >= 1 && first.day <= first.length, storyDate);
        assert.ok(first.length >= 25 && first.length <= 31, storyDate);
        assert.equal(getCycleInfo(c, first.periodStart).day, 1, storyDate);
        const next = getCycleInfo(c, first.nextPeriodDate);
        assert.equal(next.day, 1, storyDate);
        assert.equal(next.periodStart, first.nextPeriodDate, storyDate);
    }
    const fictionalAnchor = { ...c, anchorDate: null, initialAnchorDate: '0218-10-22' };
    assert.equal(getCycleInfo(fictionalAnchor, '0218-10-22').day, 1);
    assert.equal(getCycleInfo(fictionalAnchor, '0001-01-01').date, '0001-01-01');
});

test('只有 irregular 使用波动；旧 occasional 只读为规律且不改原值', () => {
    for (const regularity of ['regular', 'occasional', 'unknown']) {
        const c = { ...cycle(), regularity, variationDays: 10 };
        for (const storyDate of ['0100-01-01', '2024-01-01', '9000-12-31']) assert.equal(getCycleInfo(c, storyDate).length, 28);
        assert.equal(c.regularity, regularity);
    }
    for (const c of [
        { ...cycle(), seed: 'synthetic-low', length: 14, periodLength: 14, regularity: 'irregular', variationDays: 10 },
        { ...cycle(), seed: 'synthetic-high', length: 90, periodLength: 5, regularity: 'irregular', variationDays: 10 },
    ]) {
        const { min, max } = cycleLengthRange(c);
        for (const storyDate of ['0100-01-01', '2024-01-01', '9000-12-31']) {
            const info = getCycleInfo(c, storyDate);
            assert.ok(info.length >= min && info.length <= max, storyDate);
            assert.ok(info.length > Math.min(c.periodLength, c.length - 1), storyDate);
        }
    }
});

test('seeded initial phase, variable lengths and reactions survive rerolls', () => {
    const c = { seed: 'stable', regularity: 'irregular', reactions: [
        { name: '疲倦', probability: 1 }, { name: '头痛', probability: 0 },
    ] };
    const first = getCycleInfo(c, '2025-03-01');
    assert.deepEqual(getCycleInfo(c, '2025-03-01'), first);
    assert.deepEqual(first.reactions, ['疲倦']);
    assert.notDeepEqual(getCycleInfo({ ...c, seed: 'another' }, '2025-03-01'), first);
    const lengths = new Set();
    for (let i = 1; i <= 28; i++) {
        const info = getCycleInfo(c, `2025-03-${String(i).padStart(2, '0')}`);
        lengths.add(info.length);
        assert.ok(info.day >= 1 && info.day <= info.length);
    }
    for (let month = 4; month <= 12; month++) {
        lengths.add(getCycleInfo(c, `2025-${String(month).padStart(2, '0')}-01`).length);
    }
    assert.ok(lengths.size > 1);
    assert.equal(c.anchorDate, undefined);
});

test('custom phases and optional pregnancy are fictional and explicit', () => {
    const c = { ...cycle(), phaseNames: { period: '月潮' }, phaseDescriptions: { period: '月光暂歇' } };
    assert.equal(getCycleInfo(c, '2024-01-01').phaseName, '月潮');
    assert.equal(getCycleInfo(c, '2024-01-01').description, '月光暂歇');
    assert.deepEqual(evaluatePregnancy(c, { date: '2024-01-14', id: 'a' }),
        { eligible: false, conceived: false, reason: 'disabled' });
    c.pregnancy = { enabled: true, probability: 1, conceivedDate: null };
    const opportunity = { date: '2024-01-14', id: 'a' };
    assert.deepEqual(evaluatePregnancy(c, opportunity), { eligible: true, conceived: true, reason: 'evaluated' });
    assert.deepEqual(evaluatePregnancy(c, opportunity), evaluatePregnancy(c, opportunity));
    assert.equal(c.pregnancy.conceivedDate, null);
    assert.equal(evaluatePregnancy(c, { date: 'invalid', id: 'a' }).eligible, false);
    c.pregnancy.probability = 0;
    assert.equal(evaluatePregnancy(c, opportunity).conceived, false);
    c.pregnancy.conceivedDate = '2024-01-14';
    assert.equal(evaluatePregnancy(c, opportunity).reason, 'already-conceived');
    assert.equal(getCycleInfo(c, '2024-01-13').pregnancy, null);
    const info=getCycleInfo(c, '2024-01-21').pregnancy;
    assert.deepEqual({weeks:info.weeks,days:info.days,dueDate:info.dueDate,stage:info.stage,stageName:info.stageName,baby:info.baby},
        { weeks: 3, days: 0, dueDate: '2024-10-06', stage: 'early', stageName: '孕早期', baby: DEFAULT_PREGNANCY_BABY.early });
    assert.ok(info.description.startsWith(DEFAULT_PREGNANCY_DESCRIPTIONS.early));
});

test('injection honors independent permissions and never exposes private configuration', () => {
    const state = {
        storyDate: '2024-04-09', cycle: { ...cycle(), seed: 'SECRET-SEED', mode: 'player' },
        settings: { enabled: true, injectEnabled: true, anniversaries: { enabled: true, mode: 'notice' } },
        events: [{ id: 'private-id', title: '相遇', date: '2024-01-01', type: 'first_meet' }],
    };
    assert.equal(buildInjection(state), '相遇：第100天里程碑');
    state.cycle.mode = 'care';
    assert.match(buildInjection(state), /可自然表达关心/);
    assert.doesNotMatch(buildInjection(state), /SECRET-SEED|private-id|2024-01-01/);
    state.cycle.mode = 'custom';
    state.cycle.customInstruction = '自然带过';
    assert.match(buildInjection(state), /自然带过/);
    state.cycle.customInstruction = '';
    assert.equal(buildInjection(state), '相遇：第100天里程碑');
    state.settings.remindersEnabled = false;
    assert.equal(buildInjection(state), '相遇：第100天里程碑');
    state.settings.calendarEnabled = false;
    assert.equal(buildInjection(state), '');
    state.cycle.mode = 'notice';
    state.cycle.phaseDescriptions = { [getCycleInfo(state.cycle, state.storyDate).phase]: '自定义阶段' };
    assert.match(buildInjection(state), /当前阶段/);
    assert.match(buildInjection(state), /自定义阶段/);
    state.settings.cycleEnabled = false;
    assert.equal(buildInjection(state), '');
    state.settings.cycleEnabled = true;
    state.settings.injectEnabled = false;
    assert.equal(buildInjection(state), '');
    state.settings.injectEnabled = true;
    state.settings.enabled = false;
    assert.equal(buildInjection(state), '');
});

test('anniversaries handle milestones, leap dates, deletion and future events', () => {
    const state = { storyDate: '2025-02-28', settings: { anniversaries: { enabled: true, mode: 'notice' } },
        events: [
            { title: '生日', date: '2024-02-29', type: 'birthday' },
            { title: '删除', date: '2024-02-28', type: 'anniversary', deleted: true },
            { title: '未来', date: '2026-02-28', type: 'anniversary' },
        ] };
    assert.equal(buildInjection(state), '生日');
    const origin = new Date('2024-01-01T00:00:00Z');
    state.events = [{ title: '相遇', date: '2024-01-01', type: 'first_meet' }];
    state.storyDate = new Date(origin.getTime() + 519 * 86400000).toISOString().slice(0, 10);
    assert.equal(buildInjection(state), '相遇：第520天里程碑');
    state.settings.anniversaries.mode = 'player';
    assert.equal(buildInjection(state), '');
});

test('local opportunity recognition requires a completed first-person event', () => {
    for (const text of ['我们刚刚发生了性关系。', '刚才，我们发生了关系。', '我和你进行了性行为。', '你和我做了爱。']) {
        assert.equal(isPregnancyOpportunity(text), true, text);
    }
    for (const text of [
        '我们没有发生关系。', '我们还没发生性关系。', '如果我们发生了关系，会怎样？',
        '我想起我们发生了关系的那晚。', '我们准备发生性关系。', '我们发生了关系吗？',
        '我们发生了关系，但用了安全套。', '我们发生了关系。后来采取了避孕措施。',
        '我们拥抱、接吻。', '她看着我们发生了关系。', '我想我和你发生了关系。',
        '我们谈起怀孕。', '“我们发生了关系。”', '系统提示：我们发生了关系。',
        'assistant: 我们发生了关系。', '{{user}}和{{char}}发生了关系。',
        '示例：我们发生了关系。', '我们，发生了关系。', '我们发生了关系的说法是假的。',
        '````\n我们发生了关系。\n````', null,
    ]) assert.equal(isPregnancyOpportunity(text), false, String(text));
});

test('pregnancy evaluation is deterministic and does not modify the cycle', () => {
    const c = { ...cycle(), pregnancy: { enabled: true, probability: 0.5, conceivedDate: null } };
    const original = structuredClone(c), opportunity={date:'2024-01-14',id:'message-1'};
    const result=evaluatePregnancy(c,opportunity);
    assert.deepEqual(evaluatePregnancy(c,opportunity),result);assert.deepEqual(c,original);
    assert.equal(evaluatePregnancy(cycle(),opportunity).reason,'disabled');
    assert.equal(evaluatePregnancy(c,{date:null,id:'message-1'}).reason,'invalid-opportunity');
    c.pregnancy.conceivedDate='2024-01-14';assert.equal(evaluatePregnancy(c,opportunity).reason,'already-conceived');
});

test('pregnancy replaces cycle phases and shares only permitted pregnancy information', () => {
    const c = { ...cycle(), reactions: [{ name: '疲倦', probability: 1 }],
        phaseDescriptions: { period: '私密描述' },
        pregnancy: { enabled: true, probability: 1, conceivedDate: '2024-01-14' } };
    const info = getCycleInfo(c, '2024-01-21');
    assert.equal(info.phase, null);
    assert.equal(info.day, null);
    assert.equal(info.ovulationDate, null);
    assert.equal(info.periodStart, null);
    assert.deepEqual(info.reactions, []);
    assert.equal(info.pregnancy.weeks, 3);
    assert.equal(getCycleInfo(c, '2024-01-13').phase, 'ovulation');
    const state = { storyDate: '2024-01-21', cycle: c, settings: {} };
    assert.match(buildInjection(state), /^孕期：3周0天；孕早期；.*；发现安排：/);
    assert.doesNotMatch(buildInjection(state), /私密描述|可能的感受|下次预计|排卵期/);
    c.mode = 'player';
    assert.equal(buildInjection(state), '');
    c.mode = 'care';
    assert.match(buildInjection(state), /3周0天.*关心/);
    c.mode = 'custom';
    c.customInstruction = '轻轻带过';
    assert.match(buildInjection(state), /^孕期：3周0天；孕早期；.*；发现安排：.*。轻轻带过$/);
    c.pregnancy.conceivedDate = null;
    assert.equal(getCycleInfo(c, '2024-01-21').phase, 'luteal');
});

test('默认和自定义孕期提示均保留精确孕周',()=>{
 const c={...cycle(),mode:'notice',pregnancy:{enabled:true,registration:{date:'2024-01-01',days:16*7}}};
 const state={storyDate:'2024-01-01',cycle:c,settings:{enabled:true,cycleEnabled:true,injectEnabled:true}};
 assert.equal(getCycleInfo(c,state.storyDate).pregnancy.weeks,16);
 assert.match(buildInjection(state),/孕期：16周0天/);
 assert.equal(getPromptView(state,'cycle','notice').actual,buildInjection(state));
 c.mode='care';assert.match(buildInjection(state),/孕期：16周0天/);
 c.templates={care:'自定：{内容}'};assert.match(buildInjection(state),/孕期：16周0天/);
 c.templates.care='{内容}';assert.match(buildInjection(state),/孕期：16周0天/);
 c.templates.care='';assert.match(buildInjection(state),/孕期：16周0天/);
 c.mode='custom';c.customInstruction='轻轻带过';assert.match(buildInjection(state),/孕期：16周0天/);
 c.mode='notice';c.pregnancy.registration.days=4*7;assert.match(buildInjection(state),/^孕期：4周0天/);
});

test('prompt views share the exact injection and keep templates independent', () => {
    const state = {
        storyDate: '2024-04-09', cycle: { ...cycle(), mode: 'care', templates: { care: '先看{内容}，再回应{内容}' } },
        settings: { anniversaries: { enabled: true, mode: 'custom', customInstruction: '轻轻带过',
            templates: { custom: '请记住这一天' } } },
        events: [{ title: '相遇', date: '2024-01-01', type: 'first_meet' }],
    };
    const cycleView = getPromptView(state, 'cycle', 'care');
    const anniversaryView = getPromptView(state, 'anniversaries', 'custom');
    assert.equal(cycleView.template, '先看{内容}，再回应{内容}');
    assert.equal(cycleView.defaultTemplate, '{内容}。可自然表达关心，避免生硬重复。');
    assert.equal((cycleView.actual.match(/当前阶段/g) ?? []).length, 1);
    assert.equal(anniversaryView.actual, '相遇：第100天里程碑。请记住这一天');
    assert.equal(buildInjection(state), `${cycleView.actual}\n${anniversaryView.actual}`);
    assert.equal(getPromptView(state, 'cycle', 'notice').actual, '');
    assert.equal(getPromptView(state, 'cycle', 'player').actual, '');
    assert.doesNotMatch(buildInjection(state), /第100天里程碑.*第100天里程碑/);
    assert.match(cycleView.example, /经期/);
    assert.doesNotMatch(buildInjection(state), /2024-01-29/);
    state.cycle.templates.care = '';
    assert.equal(getPromptView(state, 'cycle', 'care').template, cycleView.defaultTemplate);
    state.settings.anniversaries.templates.custom = '  ';
    assert.equal(getPromptView(state, 'anniversaries', 'custom').actual, '相遇：第100天里程碑。轻轻带过');
    assert.equal(state.settings.anniversaries.customInstruction, '轻轻带过');
});

test('prompt views never send samples or facts when disabled or unavailable', () => {
    const state = { storyDate: null, cycle: cycle(), settings: { anniversaries: { enabled: true, mode: 'notice' } }, events: [] };
    assert.equal(getPromptView(state, 'cycle', 'notice').actual, '');
    assert.equal(getPromptView(state, 'anniversaries', 'notice').actual, '');
    assert.equal(buildInjection(state), '');
    state.storyDate = '2024-01-01';
    state.settings.injectEnabled = false;
    assert.equal(getPromptView(state, 'cycle', 'notice').actual, '');
    assert.equal(buildInjection(state), '');
    state.settings.injectEnabled = true;
    state.settings.cycleEnabled = false;
    assert.equal(getPromptView(state, 'cycle', 'notice').actual, '');
    assert.equal(getPromptView(state, 'anniversaries', 'notice').actual, '');
    assert.deepEqual(getPromptView(state, 'unknown', 'notice'), { template: '', defaultTemplate: '', actual: '', example: '' });
});

test('phase descriptions fall back for missing or blank values in views and injections', () => {
    const c = { ...cycle(), phaseDescriptions: { period: '  ', follicular: '自定义描述' } };
    const state = { storyDate: '2024-01-01', cycle: c, settings: {} };
    assert.equal(getCycleInfo(c, state.storyDate).description, DEFAULT_DESCRIPTIONS.period);
    assert.ok(buildInjection(state).includes(DEFAULT_DESCRIPTIONS.period));
    assert.ok(getPromptView(state, 'cycle', 'notice').example.includes(DEFAULT_DESCRIPTIONS.period));
    state.storyDate = '2024-01-06';
    assert.equal(getCycleInfo(c, state.storyDate).description, '自定义描述');
    assert.ok(buildInjection(state).includes('自定义描述'));
    c.mode = 'player';
    assert.equal(buildInjection(state), '');
    c.mode = 'notice';
    c.pregnancy = { enabled: true, conceivedDate: '2024-01-01' };
    assert.match(buildInjection(state), /^孕期：2周5天；孕早期；.*；发现安排：/);
    state.settings.injectEnabled = false;
    assert.equal(buildInjection(state), '');
});

test('reactions respect phases and ignore placeholders without rerolling on refresh', () => {
    const c = { ...cycle(), reactions: [
        { name: '经期反应', probability: 1, phases: ['period'] },
        { name: '卵泡反应', probability: 1, phases: ['follicular'] },
        { name: '排卵反应', probability: 1, phases: ['ovulation'] },
        { name: '黄体反应', probability: 1, phases: ['luteal'] },
        { name: '不适用', probability: 1, phases: [] },
        { name: '新反应', probability: 1 }, { name: '  ', probability: 1 },
        { name: '概率反应', probability: 0.5 }, { name: '不会出现', probability: 0 },
    ] };
    for (const [date, expected] of [['2024-01-01', '经期反应'], ['2024-01-06', '卵泡反应'],
        ['2024-01-14', '排卵反应'], ['2024-01-20', '黄体反应']]) {
        const result = getCycleInfo(c, date).reactions;
        assert.ok(result.includes(expected));
        assert.ok(result.every(name => name === expected || name === '概率反应'));
        assert.deepEqual(getCycleInfo(c, date).reactions, result);
        const withBlank = { ...c, reactions: [...c.reactions, { name: '新反应', probability: 1 }, { name: '' }] };
        assert.deepEqual(getCycleInfo(withBlank, date).reactions, result);
    }
    const outcomes = new Set();
    for (let year = 2024; year < 2030; year++) {
        const date = `${year}-01-01`;
        const a = getCycleInfo(c, date).reactions.includes('概率反应');
        outcomes.add(a);
        assert.equal(getCycleInfo(c, date).reactions.includes('概率反应'), a);
    }
    assert.equal(outcomes.size, 2);
});

test('saved reaction rolls keep the original row index algorithm', () => {
    const c = { ...cycle(), reactions: [
        { name: '疲倦', probability: 0.5 }, { name: '头痛', probability: 0.5 }, { name: '困倦', probability: 0.5 },
    ] };
    assert.deepEqual(getCycleInfo(c, '2024-01-01').reactions, ['头痛', '困倦']);
    assert.deepEqual(getCycleInfo(c, '2024-01-29').reactions, ['头痛']);
    assert.deepEqual(getCycleInfo(c, '2024-02-26').reactions, ['疲倦']);
    assert.deepEqual(getCycleInfo(c, '2024-03-25').reactions, []);
});

test('cycle facts include current and next dates with stable countdowns and custom names', () => {
    const c = { ...cycle(), phaseNames: { period: '月潮' } };
    const state = { storyDate: '2024-01-01', cycle: c, settings: {} };
    let info = getCycleInfo(c, state.storyDate);
    assert.equal(info.nextPeriodDate, '2024-01-29');
    assert.equal(info.daysUntilNextPeriod, 28);
    assert.match(buildInjection(state), /月潮第1天，本次开始于2024-01-01/);
    assert.doesNotMatch(buildInjection(state), /下次预计月潮/);
    assert.equal(getPromptView(state, 'cycle', 'notice').actual, getPromptView(state, 'cycle', 'notice').example);
    state.storyDate = '2024-01-28';
    info = getCycleInfo(c, state.storyDate);
    assert.equal(info.daysUntilNextPeriod, 1);
    assert.match(buildInjection(state), /还有1天/);
    assert.doesNotMatch(buildInjection(state), /本次开始于|月潮第\d+天/);
    state.storyDate = '2024-01-29';
    assert.match(buildInjection(state), /月潮第1天，本次开始于2024-01-29/);
    for (const regularity of ['occasional', 'irregular']) {
        const variable = { ...c, regularity };
        for (const date of ['2023-12-01', '2024-01-01', '2024-02-15', '2025-07-23']) {
            const current = getCycleInfo(variable, date);
            const next = getCycleInfo(variable, current.nextPeriodDate);
            assert.equal(next.day, 1);
            assert.equal(next.periodStart, current.nextPeriodDate);
            assert.equal((Date.parse(current.nextPeriodDate) - Date.parse(date)) / 86400000, current.daysUntilNextPeriod);
        }
    }
    c.mode = 'player';
    assert.equal(buildInjection(state), '');
    c.mode = 'notice';
    c.pregnancy = { enabled: true, conceivedDate: '2024-01-01' };
    assert.equal(getCycleInfo(c, state.storyDate).nextPeriodDate, null);
    assert.doesNotMatch(buildInjection(state), /月潮|2024-01-29|还有/);
    state.settings.cycleEnabled = false;
    assert.equal(buildInjection(state), '');
});

test('下次经期提示默认只提前三天，可自定义且经期孕期不发送',()=>{
    const c={...cycle(),anchorDate:'2024-01-01',length:28,periodLength:5,mode:'notice'};
    const state={storyDate:'2024-01-15',cycle:c,settings:{enabled:true,injectEnabled:true}};
    for(const date of ['2024-01-15','2024-01-23','2024-01-24','2024-01-25']) {
        state.storyDate=date;
        assert.doesNotMatch(buildInjection(state),/下次预计经期/);
        assert.ok(getCycleInfo(c,date).daysUntilNextPeriod>3);
    }
    for(const [date,days] of [['2024-01-26',3],['2024-01-28',1]]) {
        state.storyDate=date;const prompt=buildInjection(state);
        assert.match(prompt,new RegExp(`下次预计经期：2024-01-29（还有${days}天）`));
        assert.equal(getPromptView(state,'cycle','notice').actual,prompt);
        c.templates={notice:'请记住：{内容}'};assert.match(buildInjection(state),new RegExp(`还有${days}天`));delete c.templates;
    }
    state.storyDate='2024-01-24';c.periodNoticeDays=5;assert.match(buildInjection(state),/还有5天/);
    c.periodNoticeDays=0;state.storyDate='2024-01-28';assert.doesNotMatch(buildInjection(state),/下次预计经期/);
    c.periodNoticeDays=90;state.storyDate='2024-01-29';assert.doesNotMatch(buildInjection(state),/下次预计经期/);
    c.pregnancy={enabled:true,conceivedDate:'2024-01-01'};state.storyDate='2024-01-28';assert.doesNotMatch(buildInjection(state),/下次预计经期/);
});

test('period preference is opt in and only shared during the period', () => {
    const c = cycle();
    const state = { storyDate: '2024-01-01', cycle: c, settings: {} };
    const before = structuredClone(c.pregnancy);
    assert.doesNotMatch(buildInjection(state), /插入式情节/);
    c.periodPreference = 'avoid';
    assert.doesNotMatch(buildInjection(state), /插入式情节/);
    assert.doesNotMatch(getPromptView(state, 'cycle', 'notice').actual, /插入式情节/);
    c.periodPreference = 'allow';
    assert.match(buildInjection(state), /经期期间可接受插入式情节/);
    assert.equal(getPromptView(state, 'cycle', 'notice').actual, buildInjection(state));
    assert.deepEqual(c.pregnancy, before);
    state.storyDate = '2024-01-06';
    assert.doesNotMatch(buildInjection(state), /插入式情节/);
    state.storyDate = '2024-01-01';
    c.mode = 'player';
    assert.equal(buildInjection(state), '');
    c.mode = 'notice';
    state.settings.cycleEnabled = false;
    assert.equal(buildInjection(state), '');
    state.settings.cycleEnabled = true;
    c.pregnancy = { enabled: true, conceivedDate: '2024-01-01' };
    assert.match(buildInjection(state), /^孕期：2周0天；孕早期；.*；发现安排：/);
    state.storyDate = null;
    assert.equal(buildInjection(state), '');
});

test('手填孕龄随剧情日回退并恢复，按月保持约数且不足两周不显示',()=>{
 const c={...cycle(),pregnancy:{enabled:true,registration:{date:'2024-02-01',days:70}}};
 const age=d=>getCycleInfo(c,d)?.pregnancy;
 assert.deepEqual([age('2024-02-01').weeks,age('2024-02-01').days],[10,0]);
 assert.deepEqual([age('2024-01-02').weeks,age('2024-01-02').days],[5,5]);
 assert.equal(getCycleInfo(c,'2023-12-01'),null);
 assert.deepEqual([age('2024-02-01').weeks,age('2024-02-01').days],[10,0]);
 c.pregnancy.registration={ageKind:'approximate',date:'2024-02-01',months:4};
 assert.equal(age('2024-01-31').displayMonths,4);
 assert.equal(age('2024-01-15').displayMonths,3.5);
 assert.equal(age('2024-01-02').displayMonths,3);
 assert.match(buildInjection({cycle:c,storyDate:'2024-01-02',settings:{}}),/约3个月/);
 assert.deepEqual([age('2024-01-15').weeks,age('2024-01-15').days,age('2024-01-15').dueDate],[null,null,null]);
 assert.match(buildInjection({cycle:c,storyDate:'2024-01-15',settings:{}}),/约3个半月/);
 c.pregnancy.registration={ageKind:'approximate',date:'2024-02-01',months:1};
 assert.equal(getCycleInfo(c,'2024-01-01'),null);
 c.pregnancy={enabled:true,story:{ageKind:'approximate',date:'2024-02-01',months:4}};
 assert.equal(getCycleInfo(c,'2024-01-15'),null);
});

test('phase pregnancy weights use the same four phases for old records', () => {
    const c = { ...cycle(), ovulationEnabled: false, pregnancy: { enabled: true, mode: 'phase', probability: 1 } };
    assert.deepEqual(DEFAULT_PHASE_PROBABILITIES, { period: 0.02, follicular: 0.10, ovulation: 0.30, luteal: 0.03 });
    for (const [date, phase] of [['2024-01-01', 'period'], ['2024-01-06', 'follicular'],
        ['2024-01-14', 'ovulation'], ['2024-01-20', 'luteal']]) {
        assert.deepEqual(pregnancyChance(c, date), { phase, probability: DEFAULT_PHASE_PROBABILITIES[phase] });
    }
    assert.equal(getCycleInfo(c, '2024-01-14').phase, 'ovulation');
    assert.equal(getCycleInfo(c, '2024-01-14').ovulationDate, '2024-01-14');
    c.pregnancy.phaseProbabilities = { period: 0, ovulation: 1 };
    assert.deepEqual(pregnancyChance(c, '2024-01-01'), { phase: 'period', probability: 0 });
    assert.equal(evaluatePregnancy(c, { date: '2024-01-01', id: 'a' }).conceived, false);
    assert.equal(evaluatePregnancy(c, { date: '2024-01-14', id: 'a' }).conceived, true);
    assert.deepEqual(pregnancyChance(c, null), { phase: null, probability: null });
    assert.deepEqual(evaluatePregnancy(c, { date: '2024-01-10', id: 'a' }),
        evaluatePregnancy(c, { date: '2024-01-10', id: 'a' }));
});

test('legacy fixed pregnancy probability, including zero, remains unchanged', () => {
    const c = { ...cycle(), pregnancy: { enabled: true, probability: 0 } };
    assert.equal(pregnancyChance(c, null).probability, 0);
    assert.equal(evaluatePregnancy(c, { date: '2024-01-01', id: 'a' }).conceived, false);
    c.pregnancy.probability = 1;
    assert.equal(evaluatePregnancy(c, { date: '2024-01-01', id: 'a' }).conceived, true);
    c.pregnancy.enabled = false;
    assert.equal(evaluatePregnancy(c, { date: '2024-01-01', id: 'a' }).reason, 'disabled');
});


test('下一个阶段日期与名称遵循当前周期，包括旧开关和跨年',()=>{
 const c=cycle();let info=getCycleInfo(c,'2024-01-01');assert.equal(info.nextPhaseName,'卵泡期');assert.equal(info.nextPhaseDate,'2024-01-06');
 info=getCycleInfo(c,'2024-01-12');assert.equal(info.nextPhaseName,'排卵期');assert.equal(info.nextPhaseDate,'2024-01-13');
 info=getCycleInfo(c,'2024-01-13');assert.equal(info.nextPhaseName,'黄体期');assert.equal(info.nextPhaseDate,'2024-01-16');
 info=getCycleInfo({...c,ovulationEnabled:false},'2024-01-12');assert.equal(info.nextPhaseName,'排卵期');assert.equal(info.nextPhaseDate,'2024-01-13');
 info=getCycleInfo({...c,anchorDate:'2024-12-28',phaseNames:{follicular:'晨光'}},'2024-12-31');assert.equal(info.nextPhaseName,'晨光');assert.equal(info.nextPhaseDate,'2025-01-02');
});

test('ABO同时有月经使用常规四阶段，旧排卵开关不影响独立月经',()=>{
 const c={...cycle(),kind:'abo',ovulationEnabled:false,abo:{role:'beta',withPeriod:true}};
 const menstrual=getCycleInfo(c,'2024-01-14').menstrual;
 assert.equal(menstrual.phase,'ovulation');assert.equal(menstrual.ovulationDate,'2024-01-14');
 delete c.ovulationEnabled;
 assert.deepEqual(getCycleInfo(c,'2024-01-14').menstrual,menstrual);
});

test('波动周期的下阶段与实际阶段边界一致，孕期无下一阶段',()=>{
 const c={...cycle(),regularity:'irregular',phaseNames:{period:'月潮',luteal:'夜色'}};
 for(const date of ['2024-01-08','2024-01-29','2024-12-30']){
  const now=getCycleInfo(c,date),next=getCycleInfo(c,now.nextPhaseDate);
  const previous=new Date(Date.parse(`${now.nextPhaseDate}T00:00:00Z`)-86400000).toISOString().slice(0,10);
  assert.equal(getCycleInfo(c,previous).phase,now.phase);assert.equal(next.phase===now.phase,false);assert.equal(next.phaseName,now.nextPhaseName);
 }
 const pregnancy=getCycleInfo({...c,pregnancy:{enabled:true,conceivedDate:'2024-01-01'}},'2024-01-14');assert.equal(pregnancy.nextPhaseName,null);assert.equal(pregnancy.nextPhaseDate,null);
});

test('手加生日当天与每年按月日提醒生日，不算里程碑或周年且不虚构年龄；普通纪念日规则保留',()=>{
 const base=state=>buildInjection({storyDate:'2024-02-29',settings:{enabled:true,calendarEnabled:true,injectEnabled:true,anniversaries:{enabled:true,mode:'notice'}},...state});
 const birthday={title:'小满的生日',date:'2024-02-29',type:'birthday'};
 const addDays=(date,days)=>new Date(Date.parse(`${date}T00:00:00Z`)+days*86400000).toISOString().slice(0,10);
 const at=(date,event=birthday)=>base({storyDate:date,events:[event]});
 assert.equal(at('2024-02-29'),'小满的生日','当天表达生日而不是通用纪念日');
 for(const text of ['纪念日','周年','里程碑','岁'])assert.doesNotMatch(at('2024-02-29'),new RegExp(text));
 assert.equal(at(addDays('2024-02-29',99),birthday),'','第100天不算生日里程碑');
 assert.equal(at(addDays('2024-02-29',519),birthday),'','第520天不算生日里程碑');
 assert.equal(at('2025-02-28',birthday),'小满的生日','平年2月28日延续闰日约定');
 assert.equal(at('2026-02-28',birthday),'小满的生日');
 assert.equal(at('2027-02-28',birthday),'小满的生日');
 assert.equal(at('2028-02-29',birthday),'小满的生日','闰年2月29日当天提醒');
 assert.equal(at('2028-02-28',birthday),'','闰年2月28日不提前提醒');
 assert.equal(at('2025-03-01',birthday),'');
 assert.equal(at('2024-03-01',birthday),'');
 for(const year of ['2025-02-28','2028-02-29'])assert.doesNotMatch(at(year,{title:'小满',date:'2024-02-29',type:'birthday'}),/满\d+周年|周年|岁|\d+岁/);
 assert.equal(at('2026-03-10',{title:'妈妈',date:'2026-03-10',type:'birthday'}),'妈妈：生日','玩家手动添加的生日当天表达生日');
 assert.equal(at('2026-03-10',{title:'小满的生日',date:'2024-02-29',type:'birthday',source:'card'}),'','旧角色卡生日暂不发送');
 assert.equal(at('2026-03-10',{title:'玩家甲的生日',date:'2024-02-29',type:'birthday',source:'persona'}),'','旧人设生日暂不发送');
 // 普通纪念日仍按天里程碑与满年规则。
 const ordinary={title:'相遇',date:'2024-01-01',type:'first_meet'};
 assert.equal(at('2024-01-01',ordinary),'相遇：纪念日');
 assert.equal(at('2024-04-09',ordinary),'相遇：第100天里程碑');
 assert.equal(at(addDays('2024-01-01',519),ordinary),'相遇：第520天里程碑');
 assert.equal(at('2025-01-01',ordinary),'相遇：满1周年');
 const bdayState={storyDate:'2026-03-10',events:[{title:'妈妈',date:'2026-03-10',type:'birthday'}],settings:{enabled:true,calendarEnabled:true,injectEnabled:true,anniversaries:{enabled:true,mode:'notice'}}};
 assert.equal(getPromptView(bdayState,'anniversaries','notice').actual,'妈妈：生日');
 bdayState.settings.anniversaries.mode='player';assert.equal(buildInjection(bdayState),'');assert.equal(getPromptView(bdayState,'anniversaries','player').actual,'');
 bdayState.settings.anniversaries.mode='notice';bdayState.settings.anniversaries.enabled=false;assert.equal(buildInjection(bdayState),'');
});
