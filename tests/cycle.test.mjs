import test from 'node:test';
import assert from 'node:assert/strict';
import { getCycleInfo, buildInjection, evaluatePregnancy } from '../cycle.js';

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
    assert.equal(getCycleInfo({ ...c, ovulationEnabled: false }, '2024-01-14').ovulationDate, null);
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
    assert.deepEqual(getCycleInfo(c, '2024-01-21').pregnancy,
        { weeks: 3, days: 0, dueDate: '2024-10-06' });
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
    assert.match(buildInjection(state), /剧情生理阶段/);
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
    assert.equal(buildInjection(state), '生日：满1周年');
    const origin = new Date('2024-01-01T00:00:00Z');
    state.events = [{ title: '相遇', date: '2024-01-01', type: 'first_meet' }];
    state.storyDate = new Date(origin.getTime() + 519 * 86400000).toISOString().slice(0, 10);
    assert.equal(buildInjection(state), '相遇：第520天里程碑');
    state.settings.anniversaries.mode = 'player';
    assert.equal(buildInjection(state), '');
});
