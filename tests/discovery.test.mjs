import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryInstruction } from '../discovery.js';
import { buildInjection, getPromptView } from '../cycle.js';

const cycle = () => ({ seed: 'story-a', enabled: true, mode: 'notice',
    pregnancy: { enabled: true, conceivedDate: '2024-01-14' } });

test('discovery requires an enabled pregnancy and a shared cycle mode', () => {
    const c = cycle();
    assert.ok(discoveryInstruction(c));
    for (const change of [{ enabled: false }, { mode: 'player' }, { mode: 'invalid' },
        { pregnancy: { enabled: false, conceivedDate: '2024-01-14' } },
        { pregnancy: { enabled: true, conceivedDate: null } },
        { pregnancy: { enabled: true, conceivedDate: '2024-02-30' } }]) {
        assert.equal(discoveryInstruction({ ...c, ...change }), '');
    }
    assert.equal(discoveryInstruction(null), '');
});

test('fixed and custom plans are conditional and never assert shared knowledge', () => {
    const c = cycle();
    for (const [choice, phrase] of [['self', '本人'], ['partner', '伴侣'], ['friend', '朋友'], ['accident', '意外线索']]) {
        c.discovery = choice;
        const instruction = discoveryInstruction(c);
        assert.ok(instruction.includes(phrase));
        assert.match(instruction, /已揭示则不重复/);
        assert.match(instruction, /其他人需经剧情得知/);
    }
    c.discovery = 'custom';
    c.discoveryText = '  在收拾旧物时\n发现线索  ';
    assert.match(discoveryInstruction(c), /在收拾旧物时 发现线索/);
    c.discoveryText = '  ';
    assert.equal(discoveryInstruction(c), '');
    c.discovery = '__proto__';
    assert.equal(discoveryInstruction(c), '');
});

test('random plans are stable for the pregnancy seed and do not mutate data', () => {
    const c = cycle();
    const original = structuredClone(c);
    const instruction = discoveryInstruction(c);
    assert.equal(discoveryInstruction({ ...c, discovery: 'random' }), instruction);
    assert.equal(discoveryInstruction(c), instruction);
    assert.deepEqual(c, original);
    const plans = new Set();
    for (let i = 0; i < 32; i++) plans.add(discoveryInstruction({ ...c, seed: `seed-${i}` }));
    assert.ok(plans.size > 1);
    assert.equal(discoveryInstruction({ ...c, mode: 'care' }), instruction);
    assert.equal(discoveryInstruction({ ...c, mode: 'custom' }), instruction);
});

test('pregnancy preview and injection share the discovery plan and custom template', () => {
    const c = { ...cycle(), mode: 'custom', discovery: 'custom', discoveryText: '由朋友在整理照片时察觉',
        templates: { custom: '场景提示：{内容}' } };
    const state = { cycle: c, storyDate: '2024-01-14', settings: {} };
    const actual = getPromptView(state, 'cycle', 'custom').actual;
    const example = getPromptView(state, 'cycle', 'custom').example;
    assert.equal(actual, buildInjection(state));
    assert.equal(example, actual);
    assert.match(actual, /^场景提示：虚构孕期：2周0天；发现安排：由朋友在整理照片时察觉/);
    state.storyDate = '2024-01-21';
    assert.ok(buildInjection(state).includes(discoveryInstruction(c)));
    assert.match(buildInjection(state), /虚构孕期：3周0天/);
    c.mode = 'player';
    assert.equal(buildInjection(state), '');
    assert.equal(getPromptView(state, 'cycle', 'player').actual, '');
    c.mode = 'notice';
    state.settings.injectEnabled = false;
    assert.equal(buildInjection(state), '');
    state.settings.injectEnabled = true;
    state.storyDate = '2024-01-13';
    assert.doesNotMatch(buildInjection(state), /发现安排|整理照片|虚构孕期/);
    state.storyDate = null;
    assert.equal(buildInjection(state), '');
});
