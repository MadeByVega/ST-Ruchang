import test from 'node:test';
import assert from 'node:assert/strict';
import { discoveryInstruction, DEFAULT_DISCOVERY_TEXTS } from '../discovery.js';
import { buildInjection, getPromptView, DEFAULT_DISCOVERY_TEXTS as cycleDefaults } from '../cycle.js';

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
    for (const [choice, phrase] of Object.entries(DEFAULT_DISCOVERY_TEXTS)) {
        c.discovery = choice;
        const instruction = discoveryInstruction(c);
        assert.ok(instruction.includes(choice==='partner' ? `角色${phrase.slice(2)}` : phrase));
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
    c.discovery='known';assert.equal(discoveryInstruction(c),'');
    c.discovery='self';assert.ok(discoveryInstruction(c).includes(DEFAULT_DISCOVERY_TEXTS.self));
});

test('random plans are stable for the pregnancy seed and do not mutate data', () => {
    const c = { ...cycle(), discovery: 'random' };
    const original = structuredClone(c);
    const instruction = discoveryInstruction(c);
    assert.equal(discoveryInstruction(c), instruction);
    assert.deepEqual(c, original);
    const plans = new Set();
    for (let i = 0; i < 32; i++) plans.add(discoveryInstruction({ ...c, seed: `seed-${i}` }));
    assert.ok(plans.size > 1);
    assert.equal(discoveryInstruction({ ...c, mode: 'care' }), instruction);
    assert.equal(discoveryInstruction({ ...c, mode: 'custom' }), instruction);
});

test('unset discovery defaults to self; explicit empty custom sends nothing', () => {
    const c = cycle();
    assert.equal(c.discovery, undefined);
    assert.ok(discoveryInstruction(c).includes(DEFAULT_DISCOVERY_TEXTS.self), 'unset discovery defaults to self plan');
    const empty = { ...cycle(), discovery: 'custom', discoveryText: '' };
    assert.equal(discoveryInstruction(empty), '', 'custom with empty text injects nothing');
});

test('四种发现方式可分别编辑，空白恢复默认，随机保留原来的稳定选择',()=>{
    const c=cycle();assert.deepEqual(cycleDefaults,DEFAULT_DISCOVERY_TEXTS);
    for(const choice of Object.keys(DEFAULT_DISCOVERY_TEXTS)) {
        c.discovery=choice;c.discoveryTexts={[choice]:`  自定义 ${choice}\n发现  `};
        assert.match(discoveryInstruction(c),new RegExp(`自定义 ${choice} 发现`));
        c.discoveryTexts[choice]='  ';assert.ok(discoveryInstruction(c).includes(choice==='partner'?`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`:DEFAULT_DISCOVERY_TEXTS[choice]));
    }
    c.discovery='random';delete c.discoveryTexts;
    const original=discoveryInstruction(c),selected=Object.keys(DEFAULT_DISCOVERY_TEXTS).find(k=>original.includes(k==='partner'?`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`:DEFAULT_DISCOVERY_TEXTS[k]));
    c.discoveryTexts=Object.fromEntries(Object.keys(DEFAULT_DISCOVERY_TEXTS).map(k=>[k,`编辑 ${k}`]));
    const saved=structuredClone(c);assert.ok(discoveryInstruction(c).includes(`编辑 ${selected}`));assert.equal(discoveryInstruction(c),discoveryInstruction(c));assert.deepEqual(c,saved);
    const state={cycle:c,storyDate:'2024-01-21',settings:{}};
    assert.ok(buildInjection(state).includes(`编辑 ${selected}`));assert.ok(getPromptView(state,'cycle','notice').example.includes(`编辑 ${selected}`));
    c.discovery='custom';c.discoveryText='独立的自定义安排';assert.ok(discoveryInstruction(c).includes(c.discoveryText));
    c.mode='player';assert.equal(discoveryInstruction(c),'');
    c.mode='notice';c.discovery='self';c.discoveryTexts.self='长'.repeat(170);assert.ok(!discoveryInstruction(c).includes('长'.repeat(161)));
});

test('默认伴侣发现使用安全的当前角色名，自定义保持原文且随机同理',()=>{
 const c={...cycle(),discovery:'partner'};
 assert.ok(discoveryInstruction(c,'阿舟').includes(`阿舟${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`));
 assert.ok(discoveryInstruction(c,'甲和乙').includes(`角色${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`));
 c.discoveryTexts={partner:'对方自定义线索'};assert.ok(discoveryInstruction(c,'阿舟').includes('对方自定义线索'));
 delete c.discoveryTexts;c.discovery='random';
 let found=false;for(let i=0;i<64;i++) {const candidate={...c,seed:`name-${i}`};
  if(discoveryInstruction(candidate,'阿舟').includes(`阿舟${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`)) {
   assert.ok(discoveryInstruction(candidate,'其他').includes(`其他${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`));found=true;break;
  }
 }
 assert.equal(found,true);
 const state={cycle:{...c,discovery:'partner'},storyDate:'2024-01-14',settings:{},discoveryPartnerName:'阿舟'};
 assert.ok(buildInjection(state).includes(`阿舟${DEFAULT_DISCOVERY_TEXTS.partner.slice(2)}`));
 assert.equal(getPromptView(state,'cycle','notice').actual,buildInjection(state));
 assert.equal(buildInjection({...state,cycle:{...state.cycle,mode:'player'}}),'');
});

test('pregnancy preview and injection share the discovery plan and custom template', () => {
    const c = { ...cycle(), mode: 'custom', discovery: 'custom', discoveryText: '由朋友在整理照片时察觉',
        templates: { custom: '场景提示：{内容}' } };
    const state = { cycle: c, storyDate: '2024-01-14', settings: {} };
    const actual = getPromptView(state, 'cycle', 'custom').actual;
    const example = getPromptView(state, 'cycle', 'custom').example;
    assert.equal(actual, buildInjection(state));
    assert.equal(example, actual);
    assert.match(actual, /^场景提示：孕期：2周0天；孕早期；.*；发现安排：由朋友在整理照片时察觉/);
    state.storyDate = '2024-01-21';
    assert.ok(buildInjection(state).includes(discoveryInstruction(c)));
    assert.match(buildInjection(state), /孕期：3周0天/);
    c.mode = 'player';
    assert.equal(buildInjection(state), '');
    assert.equal(getPromptView(state, 'cycle', 'player').actual, '');
    c.mode = 'notice';
    state.settings.injectEnabled = false;
    assert.equal(buildInjection(state), '');
    state.settings.injectEnabled = true;
    state.storyDate = '2024-01-13';
    assert.doesNotMatch(buildInjection(state), /发现安排|整理照片|孕期/);
    state.storyDate = null;
    assert.equal(buildInjection(state), '');
});
