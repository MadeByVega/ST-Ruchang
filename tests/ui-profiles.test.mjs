import '../scripts/require-test-launcher.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mountUI, specialOf } from '../ui.js';
import { getCycleInfo } from '../cycle.js';
import { SPECIAL_PRESETS, CHARACTER_TEMPLATES, CHARACTER_DISCOVERY_TEXTS } from '../profile-copy.js';

// ---------- 最小假 DOM（与 ui.test.mjs 同构） ----------
class Node {
    constructor(tag, doc) {
        this.tagName = tag.toUpperCase();
        Object.defineProperties(this, {
            ownerDocument: { value: doc, writable: true, configurable: true },
            childNodes: { value: [], writable: true, configurable: true },
            parentNode: { value: null, writable: true, configurable: true },
        });
        this.attributes = {};
        this.listeners = {};
        this.className = '';
        this.value = '';
        this.checked = false;
        this.selected = false;
        this.scrollTop = 0;
        this._text = '';
    }
    get children() { return this.childNodes.filter(n => n.tagName !== '#TEXT'); }
    get id() { return this.attributes.id || ''; }
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.className = String(v); }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    appendChild(n) { n.remove(); n.parentNode = this; this.childNodes.push(n); return n; }
    insertBefore(n, ref) {
        n.remove();
        const i = this.childNodes.indexOf(ref);
        n.parentNode = this;
        if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
        return n;
    }
    replaceChildren(...ns) { for (const c of [...this.childNodes]) c.remove(); ns.forEach(n => this.appendChild(n)); }
    remove() {
        if (!this.parentNode) return;
        const arr = this.parentNode.childNodes;
        arr.splice(arr.indexOf(this), 1);
        this.parentNode = null;
    }
    set textContent(v) { for (const c of [...this.childNodes]) c.remove(); this._text = String(v); }
    get textContent() { return this._text + this.childNodes.map(c => c.textContent).join(''); }
    get nodeType() { return this.tagName === '#TEXT' ? 3 : 1; }
    get isConnected() { return this.ownerDocument.documentElement.contains(this); }
    contains(n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; }
    matches(sel) {
        if (sel.startsWith('[')) return sel.slice(1, -1) in this.attributes;
        if (sel.startsWith('#')) return this.id === sel.slice(1);
        return (' ' + this.className + ' ').includes(' ' + sel.replace(/^\./, '') + ' ');
    }
    closest(sel) { let n = this; while (n) { if (n.tagName !== '#TEXT' && n.matches(sel)) return n; n = n.parentNode; } return null; }
    scrollIntoView() {}
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter(x => x !== f); }
    dispatch(type, extra = {}) {
        const ev = {
            type, target: this, key: extra.key, stopped: false, defaultPrevented: false,
            stopPropagation() { this.stopped = true; }, preventDefault() { this.defaultPrevented = true; }, ...extra,
        };
        const doc = this.ownerDocument;
        for (const l of [...(doc.listeners[type] || [])]) if (l.capture && !ev.stopped) l.f(ev);
        let n = this;
        while (n && !ev.stopped) { for (const f of [...(n.listeners[type] || [])]) f(ev); n = n.parentNode; }
        if (!ev.stopped) for (const l of [...(doc.listeners[type] || [])]) if (!l.capture) l.f(ev);
        return ev;
    }
    walk(fn) { fn(this); for (const c of this.childNodes) c.walk(fn); }
    findAll(pred) { const out = []; this.walk(n => { if (n !== this && pred(n)) out.push(n); }); return out; }
    querySelector(sel) {
        const cls = sel.replace(/^\./, '');
        return this.findAll(n => (' ' + n.className + ' ').includes(' ' + cls + ' '))[0] || null;
    }
}
class TextNode extends Node {
    constructor(t, doc) { super('#text', doc); this._text = t; }
}
function makeDocument() {
    delete globalThis.SillyTavern;
    const doc = { listeners: {}, scrolls: [] };
    doc.createElement = t => new Node(t, doc);
    doc.createTextNode = t => new TextNode(t, doc);
    doc.documentElement = new Node('html', doc);
    doc.body = doc.documentElement.appendChild(new Node('body', doc));
    doc.getElementById = id => doc.documentElement.findAll(n => n.id === id)[0] || null;
    doc.addEventListener = (t, f, capture = false) => (doc.listeners[t] ||= []).push({ f, capture: !!capture });
    doc.removeEventListener = (t, f, capture = false) => { doc.listeners[t] = (doc.listeners[t] || []).filter(x => x.f !== f || x.capture !== !!capture); };
    const mk = (parent, id) => { const n = doc.createElement('div'); n.setAttribute('id', id); parent.appendChild(n); return n; };
    const sheld = mk(doc.body, 'sheld');
    mk(sheld, 'chat');
    const form = mk(sheld, 'form_sheld');
    mk(form, 'send_form');
    mk(doc.body, 'extensionsMenu');
    mk(doc.body, 'extensions_settings2');
    return { doc };
}

// ---------- 假宿主：按 index.js 的实际契约 ----------
// 顶层 cycle/cycleInfo 是当前编辑对象的投影；进阶模式关闭时只有玩家的常规投影，角色 available=false；
// getPromptView('cycle', mode, owner) 查询指定档案，不改变编辑对象
const baseCycle = (seed, enabled) => ({
    seed, enabled, mode: 'notice', customInstruction: '', anchorDate: null, length: 28, periodLength: 5, regularity: 'regular',
    ovulationEnabled: false, phaseNames: {}, phaseDescriptions: {}, reactions: [], periodNoticeDays: 3,
    pregnancy: { enabled: false, mode: 'phase', probability: 0.2, conceivedDate: null },
});
function dualState(mut) {
    const s = {
        settings: { enabled: true, timeEnabled: true, calendarEnabled: true, cycleEnabled: true, barEnabled: true, remindersEnabled: true, injectEnabled: true, smartEnabled: false, smartProfileId: '', personaSharing: false, onboardingDone: true, advancedMode: true, anniversaries: { enabled: true, mode: 'notice', customInstruction: '' } },
        storyDate: '2025-03-10',
        owner: 'user',
        user: { name: '小雪', cycle: { ...baseCycle('u', true), anchorDate: '2025-03-08' } },
        character: { name: '阿岚', available: true, cycle: baseCycle('c', false) },
    };
    mut?.(s);
    return s;
}
function makeApi(st, { selectable = true, profilesOn = true } = {}) {
    const calls = [];
    let ui;
    const after = () => ui?.refresh();
    const adv = () => st.settings.advancedMode === true;
    const owner = () => (adv() && st.owner === 'character' && st.character.available !== false ? 'character' : 'user');
    const profile = id => {
        const p = st[id];
        let cycle = structuredClone(p.cycle);
        if (!adv()) { const { kind, specialProfiles, ...rest } = cycle; cycle = { ...rest, kind: 'regular' }; }
        const available = id === 'user' || (adv() && p.available !== false);
        return { id, name: p.name, available, cycle, cycleInfo: available ? getCycleInfo(cycle, st.storyDate, id) : null, pregnancyVariationKey: id,
            cycleSharingSuppressed: false, discoveryPartnerName: id === 'user' ? st.character.name : st.user.name };
    };
    const on = (id, c) => (id === 'character' ? c.enabled === true : c.enabled !== false);
    // 与 cycle.js cycleFacts 一致：只有上次孕期记录（lastKnown）时只发“已怀孕”，孕龄未知且没有可信日期时不发
    const factOf = (id, info) => {
        const lk = info.pregnancy?.lastKnown === true;
        if (lk && info.pregnancy.ageKind === 'unknown' && !info.pregnancy.lastKnownDate) return '';
        return lk ? `周期事实-${id}：已怀孕` : `周期事实-${id}`;
    };
    const rawLine = id => { const p = profile(id); return st.settings.cycleEnabled && p.available && on(id, p.cycle) && p.cycleInfo && p.cycle.mode !== 'player' ? factOf(id, p.cycleInfo) : ''; };
    // 与 cycle.js 一致：角色行总带身份，玩家行在角色也发送时带身份
    const line = id => {
        const t = rawLine(id);
        if (!t) return '';
        if (id === 'character') return `角色（${st.character.name}）：${t}`;
        return adv() && rawLine('character') ? `玩家（${st.user.name}）：${t}` : t;
    };
    const api = {
        calls, raw: st,
        getState: () => {
            const o = owner(), user = profile('user'), character = profile('character'), sel = o === 'character' ? character : user;
            const base = { settings: structuredClone(st.settings), storyDate: st.storyDate, dateMode: 'auto', dateSource: 'auto', events: [], weatherChatKey: st.chatKey || 'chat-1',
                cycle: sel.cycle, cycleInfo: sel.cycleInfo, discoveryPartnerName: sel.discoveryPartnerName, cycleSharingSuppressed: false,
                // 与 index.js 相同的组成：聊天 + 玩家人设 + 编辑档案 + 角色卡身份
                cycleSchemes: [], cycleSchemeShared: false, cycleSchemeScope: JSON.stringify([st.chatKey || 'chat-1', st.persona || 'alice.png', o, o === 'character' ? 'card.png' : null]),
                preview: ['user', 'character'].map(line).filter(Boolean).join('\n') };
            return profilesOn ? { ...base, cycleOwner: o, cycleProfiles: { user, character } } : base;
        },
        updateSettings: async p => { calls.push(['updateSettings', p]); Object.assign(st.settings, p); if (p.advancedMode === false) st.owner = 'user'; after(); },
        setStoryDate: async d => { calls.push(['setStoryDate', d]); st.storyDate = d; after(); },
        saveEvent: async () => {}, deleteEvent: async () => {},
        updateCycle: async p => {
            calls.push(['updateCycle', owner(), p]);
            const patch = structuredClone(p);
            if (!adv()) { delete patch.kind; delete patch.specialProfiles; }
            Object.assign(st[owner()].cycle, patch); after();
        },
        getPromptView: (kind, mode, o) => {
            calls.push(['getPromptView', kind, mode, o]);
            const id = kind === 'cycle' ? (o ?? owner()) : null;
            const cur = id ? (profile(id).cycle.mode ?? 'notice') : 'notice';
            return { template: '{内容}', defaultTemplate: '{内容}', actual: id && mode === cur ? line(id) : '', example: '' };
        },
        tryPregnancy: async () => { calls.push(['tryPregnancy', owner()]); return { eligible: true, conceived: false, reason: 'evaluated' }; },
        registerPregnancy: async (w, d) => { calls.push(['registerPregnancy', owner(), st.persona || 'alice.png', w, d]); after(); },
        bind(u) { ui = u; },
    };
    if (selectable) api.selectCycleOwner = o => {
        calls.push(['selectCycleOwner', o]);
        if (o === 'character' && (!adv() || st.character.available === false)) throw new Error('当前聊天没有可用的角色档案');
        st.owner = o; after();
    };
    return api;
}
function setup(mut, opts) {
    const env = makeDocument();
    globalThis.document = env.doc;
    const api = makeApi(dualState(mut), opts);
    const ui = mountUI(api);
    api.bind(ui);
    return { ...env, api, ui };
}
const tick = () => new Promise(r => setTimeout(r, 0));
const settle = async () => { for (let i = 0; i < 4; i++) await tick(); };
const hasCls = (n, c) => (' ' + n.className + ' ').includes(' ' + c + ' ');
const ovOf = doc => doc.body.children.filter(n => hasCls(n, 'rc-overlay'))[0];
const byAria = (root, label) => root.findAll(n => n.attributes['aria-label'] === label)[0];
const allAria = (root, label) => root.findAll(n => n.attributes['aria-label'] === label);
const byText = (root, text) => root.findAll(n => n.tagName === 'BUTTON' && n.textContent === text)[0];
const pregFold = (root, label) => root.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-preg-tell')
    && n.findAll(x => hasCls(x, 'rc-tell-k')).some(x => x.textContent === label))[0];
function expandPreg(doc, label) {
    if (label === '已经怀孕？') {
        const entry = byText(ovOf(doc), '已经怀孕？直接登记');
        assert.ok(entry, 'preg registration link');
        entry.dispatch('click');
        return ovOf(doc);
    }
    const d = pregFold(ovOf(doc), label);
    assert.ok(d, 'preg fold: ' + label);
    d.open = true; d.dispatch('toggle');
    return ovOf(doc);
}
// 验孕棒一行不折叠：直接点“测一下”
async function tapPregTest(doc) {
    const row = ovOf(doc).findAll(n => hasCls(n, 'rc-preg-peek'))[0];
    assert.ok(row, 'preg peek row: 验孕棒');
    const one = byText(row, '测一下');
    assert.ok(one, '测一下 button');
    one.dispatch('click');
    await settle();
}
const switchInput = (root, text) => root.findAll(n => n.tagName === 'LABEL' && n.findAll(x => hasCls(x, 'rc-switch-text') && x.textContent === text).length)[0]?.findAll(x => x.tagName === 'INPUT')[0];
const ownerSeg = doc => byAria(ovOf(doc), '编辑谁的周期');
const ownerBtn = (doc, id) => ownerSeg(doc)?.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-owner'] === id)[0];
const barText = doc => doc.body.findAll(n => hasCls(n, 'rc-bar'))[0]?.textContent || '';
const cycleChip = doc => doc.body.findAll(n => hasCls(n, 'rc-bar'))[0]?.findAll(n => hasCls(n, 'rc-cycle'))[0];
const change = (n, v) => { n.value = String(v); n.dispatch('input'); n.dispatch('change'); };
const segBtns = (root, label) => byAria(root, label).children.map(b => b.textContent);
const picked = (root, label) => byAria(root, label).children.find(b => b.getAttribute('aria-checked') === 'true')?.textContent;
const writes = api => api.calls.filter(c => c[0] === 'updateCycle' || c[0] === 'updateSettings');
const cycleSecs = doc => ovOf(doc).findAll(n => n.attributes['data-profile'] === 'cycle');
const cell = (doc, d) => ovOf(doc).findAll(n => n.attributes['aria-label'] === d && hasCls(n, 'rc-cell'))[0];
const checkOn = async (n, v) => { n.checked = v; n.dispatch('change'); await settle(); };

// ---------- 文案 ----------
test('profile-copy: only the custom preset; short editable stages; character copy', () => {
    assert.deepEqual(Object.keys(SPECIAL_PRESETS), ['custom']);
    const p = SPECIAL_PRESETS.custom;
    assert.ok(!('scent' in p));
    assert.ok(p.stages.length >= 1 && p.stages.length <= 12);
    for (const s of p.stages) {
        assert.ok(Number.isInteger(s.days) && s.days >= 1 && s.days <= 365);
        assert.ok(s.name && s.name.length <= 12);
        assert.ok(s.description.length <= 160);
        assert.doesNotMatch(s.name + s.description, /他|她|男|女|必须|应该|需要/);
    }
    assert.equal(CHARACTER_TEMPLATES.notice, '{内容}');
    assert.match(CHARACTER_TEMPLATES.care, /\{内容\}/);
    assert.equal(CHARACTER_TEMPLATES.custom, '');
    assert.deepEqual(Object.keys(CHARACTER_DISCOVERY_TEXTS).sort(), ['accident', 'friend', 'partner', 'self']);
    assert.match(CHARACTER_DISCOVERY_TEXTS.partner, /玩家/);
    for (const t of Object.values(CHARACTER_DISCOVERY_TEXTS)) { assert.ok(t.length <= 40); assert.doesNotMatch(t, /你/); }
});

test('specialOf: custom only, normalized copy with summed length', () => {
    const p = specialOf({ kind: 'custom' }, 'custom');
    assert.equal(p.stages[0].name, SPECIAL_PRESETS.custom.stages[0].name);
    assert.equal(p.length, p.stages.reduce((n, s) => n + s.days, 0));
    assert.ok(!('scent' in p));
    for (const k of ['regular', 'alpha', 'omega']) assert.equal(specialOf({}, k), null);
    const saved = specialOf({ specialProfiles: { custom: { anchorDate: '2025-01-02', stages: [{ name: '热潮', days: 2, description: '' }] } } }, 'custom');
    assert.equal(saved.anchorDate, '2025-01-02');
    assert.equal(saved.length, 2);
});

test('ui.js imports cycle/weather plus the canonical smart connection prefix', async () => {
    const src = await readFile(new URL('../ui.js', import.meta.url), 'utf8');
    const imports = [...src.matchAll(/^import[^;]*from\s+'([^']+)'/gm)].map(m => m[1]);
    assert.deepEqual([...new Set(imports)].sort(), ['./cycle.js?v=0.1.51-beta.4', './smart.js?v=0.1.51-beta.4', './weather-context.js?v=0.1.51-beta.4']);
    assert.doesNotMatch(src, /profile-copy/);
});

// ---------- 进阶模式关闭：原版体验 ----------
test('advanced off (missing flag): player UI as before, mode picker on the cycle page reads 常规, no mode switch in settings', async () => {
    const { doc, api, ui } = setup(s => { delete s.settings.advancedMode; s.character.cycle.enabled = true; s.user.cycle.kind = 'custom'; s.owner = 'character'; });
    ui.open('cycle');
    const ov = ovOf(doc);
    assert.equal(ownerSeg(doc), undefined);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-owner')).length, 0);
    assert.equal(byAria(ov, '周期类型'), undefined, 'no kind row');
    assert.doesNotMatch(ov.textContent, /阿岚|小雪|自定义周期|阶段第/);
    for (const a of ['上次经期开始', '规律', '浴血奋战']) assert.ok(byAria(ov, a), a);
    assert.ok(byAria(ov, '怎么告诉角色'));
    // 周期模式在周期页顶部，缺字段时选中常规
    assert.equal(picked(ov, '周期模式'), '常规', 'mode off by default');
    assert.match(barText(doc), /^.*经期 · 距卵泡期约3天/);
    assert.doesNotMatch(barText(doc), /阿岚/);
    ui.open('settings');
    await settle();
    assert.equal(switchInput(ovOf(doc), '进阶模式'), undefined, 'no mode switch in settings');
    assert.equal(cycleSecs(doc).length, 1);
    assert.doesNotMatch(cycleSecs(doc)[0].textContent, /小雪|阿岚/);
    assert.ok(!api.calls.some(c => c[0] === 'getPromptView' && c[3]), 'no per-owner queries');
    assert.deepEqual(writes(api), [], 'opening never writes');
    ui.destroy();
});

test('old host without cycleProfiles/selectCycleOwner: no profile picker even in advanced mode', () => {
    const { doc, api, ui } = setup(null, { selectable: false, profilesOn: false });
    ui.open('cycle');
    const ov = ovOf(doc);
    assert.equal(ownerSeg(doc), undefined);
    assert.doesNotMatch(ov.textContent, /阿岚|小雪/);
    assert.match(barText(doc), /经期 · 距卵泡期约3天/);
    assert.deepEqual(writes(api), []);
    ui.destroy();
});

test('advanced on/off: switch only toggles the setting; off hides the archive, keeps its data and leaves no residue', async () => {
    const { doc, api, ui } = setup(s => { s.settings.advancedMode = false; s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-01'; });
    ui.open('cycle');
    await settle();
    byText(byAria(ovOf(doc), '周期模式'), '进阶').dispatch('click');
    await settle();
    assert.deepEqual(writes(api), [['updateSettings', { advancedMode: true }]]);
    assert.equal(api.raw.character.cycle.enabled, true, 'mode pick never touches the character switch');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    // 角色页留一份未保存的年月日草稿，再改回常规
    byAria(ovOf(doc), '上次经期开始').dispatch('click');
    const y = byAria(ovOf(doc), '上次经期开始').findAll(n => n.attributes['aria-label'] === '月')[0];
    y.value = '11'; y.dispatch('input');
    byText(byAria(ovOf(doc), '周期模式'), '常规').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateSettings', { advancedMode: false }]);
    assert.equal(writes(api).filter(c => c[0] === 'updateCycle').length, 0, 'turning off never writes a cycle');
    assert.equal(api.raw.character.cycle.anchorDate, '2025-03-01', 'data kept');
    assert.equal(ui.hasUnsavedWork(), false, 'draft cleared');
    ui.open('cycle');
    await settle();
    assert.equal(ownerSeg(doc), undefined);
    assert.doesNotMatch(ovOf(doc).textContent, /阿岚/);
    assert.match(byAria(ovOf(doc), '上次经期开始').textContent, /3月8日/, 'back on the player archive');
    ui.destroy();
});

test('group chat / no card (character.available=false): never offers or binds the character archive', async () => {
    const { doc, api, ui } = setup(s => { s.character.available = false; s.character.cycle.enabled = true; });
    ui.open('cycle');
    assert.equal(ownerSeg(doc), undefined);
    assert.doesNotMatch(ovOf(doc).textContent, /阿岚/);
    assert.doesNotMatch(barText(doc), /阿岚/);
    ui.open('settings');
    await settle();
    assert.doesNotMatch(ovOf(doc).textContent, /阿岚/);
    assert.equal(api.calls.filter(c => c[0] === 'selectCycleOwner').length, 0);
    ui.destroy();
});

// ---------- 双人档案：选择、启停、归属 ----------
test('dual: picker shows both names, character is off by default and can be switched on right away', async () => {
    const { doc, api, ui } = setup();
    ui.open('cycle');
    assert.deepEqual(ownerSeg(doc).children.map(b => b.attributes['data-owner']), ['user', 'character']);
    assert.equal(ownerBtn(doc, 'user').getAttribute('aria-checked'), 'true');
    assert.equal(ownerBtn(doc, 'character').attributes['aria-label'], '阿岚（未开启）');
    assert.ok(switchInput(ovOf(doc), '小雪的周期').checked);
    const bar0 = barText(doc);
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    assert.deepEqual(writes(api), [], 'switching writes nothing');
    const sw = switchInput(ovOf(doc), '阿岚的周期');
    assert.ok(sw && !sw.checked, 'off by default');
    assert.equal(byAria(ovOf(doc), '上次经期开始'), undefined, 'off: only the picker and switch');
    assert.equal(barText(doc), bar0, 'bar keeps the player view while editing someone else');
    await checkOn(sw, true);
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'character', { enabled: true }]);
    assert.equal(api.raw.user.cycle.enabled, true, 'player untouched');
    assert.ok(byAria(ovOf(doc), '上次经期开始'), 'character page opens');
    assert.equal(barText(doc), bar0, 'both on: bar stays on the player, no name');
    api.raw.character.cycle.anchorDate = '2025-03-01';
    await checkOn(switchInput(ovOf(doc), '阿岚的周期'), false);
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'character', { enabled: false }]);
    assert.equal(api.raw.character.cycle.anchorDate, '2025-03-01', 'off keeps records');
    ui.destroy();
});

test('dual: same names stay apart by role in picker, preview and calendar', async () => {
    const { doc, ui } = setup(s => { s.character.name = '小雪'; s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-01'; });
    ui.open('cycle');
    assert.deepEqual(ownerSeg(doc).children.map(b => b.textContent), ['玩家（小雪）', '角色（小雪）']);
    ui.open('settings');
    await settle();
    assert.deepEqual(cycleSecs(doc).map(n => n.textContent.match(/^周期(.+?)：/)?.[1]), ['玩家（小雪）', '角色（小雪）']);
    ui.open('calendar');
    await settle();
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-lg-owner'))[0].textContent, '玩家（小雪）');
    ui.destroy();
});

test('dual: a change made before switching lands on the old archive; drafts do not cross over', async () => {
    const { doc, api, ui } = setup(s => { s.character.cycle.enabled = true; });
    ui.open('cycle');
    const len = ovOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '30';
    len.dispatch('change');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle' || c[0] === 'selectCycleOwner').slice(0, 2), [['updateCycle', 'user', { length: 30 }], ['selectCycleOwner', 'character']]);
    assert.equal(api.raw.character.cycle.length, 28);
    byAria(ovOf(doc), '上次经期开始').dispatch('click');
    const y = byAria(ovOf(doc), '上次经期开始').findAll(n => n.attributes['aria-label'] === '月')[0];
    y.value = '11'; y.dispatch('input');
    const tpl = ovOf(doc).findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '提示词模板')[0];
    tpl.value = '阿岚的草稿'; tpl.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true);
    ownerBtn(doc, 'user').dispatch('click');
    await settle();
    assert.equal(ui.hasUnsavedWork(), false, 'drafts of the other archive dropped');
    assert.notEqual(byAria(ovOf(doc), '上次经期开始')?.attributes.role, 'group', 'anchor editor closed');
    assert.equal(ovOf(doc).findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '提示词模板')[0].value, '{内容}');
    assert.equal(api.calls.filter(c => c[0] === 'updateCycle').length, 1, 'nothing extra saved');
    ui.destroy();
});

test('dual: a queued cycle write is dropped when the chat changes before it runs', async () => {
    const { doc, api, ui } = setup(s => { s.character.cycle.enabled = true; });
    ui.open('cycle');
    const real = api.updateCycle;
    let release = null;
    api.updateCycle = p => (release ? real(p) : new Promise(r => { release = () => r(real(p)); }));
    const len = ovOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '30'; len.dispatch('change');            // 占住队列
    const plen = ovOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes.min === '1' && n.attributes.max === '14')[0];
    plen.value = '6'; plen.dispatch('change');           // 排队等待
    api.raw.chatKey = 'chat-2';                          // 执行前换了聊天
    ui.refresh();
    release();
    await settle();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle'), [['updateCycle', 'user', { length: 30 }]], 'stale write not sent to the new chat');
    assert.match(ovOf(doc).textContent, /档案已切换，这次修改没有保存/);
    ui.destroy();
});

test('dual: character archive uses its own wording; pregnancy test and result stay with the archive', async () => {
    const { doc, api, ui } = setup(s => { s.owner = 'character'; s.character.cycle.enabled = true; s.character.cycle.pregnancy.enabled = true; s.character.cycle.discovery = 'random'; s.user.cycle.pregnancy.enabled = true; });
    ui.open('cycle');
    const ov = ovOf(doc);
    assert.ok(byAria(ov, '怎么告诉角色'), 'one editor for the character too');
    const disc = segBtns(ov, '谁先发现');
    assert.deepEqual(disc, ['本人', '小雪', '自定义'], 'character: self / player name / custom only');
    byText(byAria(ov, '谁先发现'), '本人').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'character', { discovery: 'self' }]);
    assert.equal(ovOf(doc).findAll(n => n.attributes['data-discovery'] === 'self')[0].value, CHARACTER_DISCOVERY_TEXTS.self);
    await tapPregTest(doc);
    assert.deepEqual(api.calls.filter(c => c[0] === 'tryPregnancy'), [['tryPregnancy', 'character']]);
    assert.ok(ovOf(doc).findAll(n => hasCls(n, 'rc-preg-result') && n.textContent === '暂未怀孕').length);
    ownerBtn(doc, 'user').dispatch('click');
    await settle();
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-preg-result')).length, 0, 'result not shown on the player archive');
    assert.deepEqual(segBtns(ovOf(doc), '谁先发现'), ['自己', '阿岚', '自定义'], 'player wording back');
    ui.destroy();
});

test('dual: player off shows the named character in bar; clicking it edits that archive', async () => {
    const { doc, api, ui } = setup(s => { s.user.cycle.enabled = false; s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-09'; });
    assert.match(barText(doc), /阿岚 · 经期 · 距卵泡期约4天/);
    const chip = cycleChip(doc);
    assert.equal(chip.attributes['data-rc-owner'], 'character');
    chip.dispatch('click');
    await settle();
    assert.ok(api.calls.some(c => c[0] === 'selectCycleOwner' && c[1] === 'character'));
    assert.equal(ownerBtn(doc, 'character').getAttribute('aria-checked'), 'true');
    ui.destroy();
});

// ---------- 会发给角色：两方真实发送 ----------
test('preview lists both archives that really send, user first, each named; no switch-page hint', async () => {
    const { doc, api, ui } = setup(s => { s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-09'; });
    ui.open('settings');
    await settle();
    const secs = cycleSecs(doc);
    assert.deepEqual(secs.map(n => n.attributes['data-owner']), ['user', 'character']);
    assert.match(secs[0].textContent, /小雪：经期 · 第3天/);
    assert.match(secs[1].textContent, /阿岚：经期 · 第2天/);
    assert.doesNotMatch(ovOf(doc).textContent, /周期页切换/);
    assert.equal(api.raw.owner, 'user', 'querying the other archive does not change selection');
    assert.ok(api.calls.some(c => c[0] === 'getPromptView' && c[1] === 'cycle' && c[3] === 'character'));
    ui.destroy();
});

test('preview: only the character sends while the player is selected', async () => {
    const { doc, ui } = setup(s => { s.user.cycle.mode = 'player'; s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-09'; });
    ui.open('settings');
    await settle();
    const secs = cycleSecs(doc);
    assert.equal(secs.length, 1);
    assert.equal(secs[0].attributes['data-owner'], 'character');
    assert.doesNotMatch(ovOf(doc).textContent, /现在不发送任何内容/);
    assert.doesNotMatch(ovOf(doc).querySelector('rc-sendview').textContent, /小雪：/);
    ui.destroy();
});

test('preview: a sent pregnancy shows even without a story date', async () => {
    const { doc, ui } = setup(s => {
        s.settings.advancedMode = false; s.storyDate = null;
        s.user.cycle.pregnancy = { enabled: true, mode: 'fixed', probability: 0.2, conceivedDate: null, story: { date: '2025-03-01', ageKind: 'unknown' } };
    });
    ui.open('settings');
    await settle();
    assert.equal(cycleSecs(doc).length, 1);
    assert.match(cycleSecs(doc)[0].textContent, /已怀孕/);
    ui.destroy();
});

// ---------- 月历 ----------
test('calendar: both on follows the edited archive with its name and one tap switches; marks never mix', async () => {
    const { doc, api, ui } = setup(s => { s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-01'; });
    ui.open('calendar');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-09'), 'rc-period'), 'player marks');
    assert.ok(!hasCls(cell(doc, '2025-03-02'), 'rc-period'), 'no character marks mixed in');
    const tag = ovOf(doc).findAll(n => hasCls(n, 'rc-lg-owner'))[0];
    assert.equal(tag.textContent, '小雪');
    tag.dispatch('click');
    await settle();
    assert.deepEqual(api.calls.filter(c => c[0] === 'selectCycleOwner'), [['selectCycleOwner', 'character']]);
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-lg-owner'))[0].textContent, '阿岚');
    assert.ok(hasCls(cell(doc, '2025-03-02'), 'rc-period'));
    assert.ok(!hasCls(cell(doc, '2025-03-09'), 'rc-period'));
    assert.match(barText(doc), /经期 · 距卵泡期约3天/, 'bar still the player');
    assert.doesNotMatch(barText(doc), /阿岚/);
    assert.deepEqual(writes(api), []);
    ui.destroy();
});

test('calendar: only the character on shows its marks, named', async () => {
    const { doc, ui } = setup(s => { s.user.cycle.enabled = false; s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-01'; });
    ui.open('calendar');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-02'), 'rc-period'));
    const tag = ovOf(doc).findAll(n => hasCls(n, 'rc-lg-owner'))[0];
    assert.equal(tag.textContent, '阿岚');
    assert.equal(tag.tagName, 'SPAN', 'no switch when only one is on');
    ui.destroy();
});

// ---------- 自定义周期 ----------
const custom = s => { s.user.cycle.kind = 'custom'; s.user.cycle.specialProfiles = { custom: { anchorDate: '2025-03-09' } }; };

test('custom: choosing 自定义 writes only kind; page shows stage, day and next stage without period items', async () => {
    const { doc, api, ui } = setup();
    ui.open('cycle');
    assert.deepEqual(segBtns(ovOf(doc), '周期类型'), ['常规', '自定义', 'ABO']);
    byText(byAria(ovOf(doc), '周期类型'), '自定义').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { kind: 'custom' }]);
    const ov = ovOf(doc);
    assert.deepEqual(allAria(ov, '阶段名称').map(n => n.value), SPECIAL_PRESETS.custom.stages.map(s => s.name));
    for (const a of ['上次经期开始', '规律', '浴血奋战', '提前天数', '判定方式']) assert.equal(byAria(ov, a), undefined, a + ' hidden');
    assert.doesNotMatch(ov.textContent, /经期|排卵/);
    // 切回常规只写 kind，原来的经期设置都在
    byText(byAria(ov, '周期类型'), '常规').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { kind: 'regular' }]);
    assert.match(byAria(ovOf(doc), '上次经期开始').textContent, /3月8日/);
    ui.destroy();
});

test('custom: summary, bar and calendar follow the stage', async () => {
    const { doc, ui } = setup(custom);
    ui.open('cycle');
    const ov = ovOf(doc);
    const first = SPECIAL_PRESETS.custom.stages[0].name, second = SPECIAL_PRESETS.custom.stages[1].name;
    const sum = ov.findAll(n => hasCls(n, 'rc-special-sum'))[0];
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, first);
    assert.match(sum.textContent, /本阶段第2天/);
    assert.match(sum.textContent, new RegExp(`下一阶段 ${second} · 3月\\d+日`));
    assert.ok(byAria(ov, `${first}开始`));
    assert.ok(ov.findAll(n => hasCls(n, 'rc-stage'))[0].className.includes('rc-cur'));
    assert.match(barText(doc), new RegExp(`${first} · 距${second}约4天`));
    ui.open('calendar');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-09'), 'rc-special'));
    assert.ok(!ovOf(doc).findAll(n => hasCls(n, 'rc-cell') && (hasCls(n, 'rc-period') || hasCls(n, 'rc-ovu'))).length);
    ui.destroy();
});

test('custom: advanced off shows the regular page even if a custom kind is saved', () => {
    const { doc, ui } = setup(s => { custom(s); s.settings.advancedMode = false; });
    ui.open('cycle');
    assert.ok(byAria(ovOf(doc), '上次经期开始'));
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-stage')).length, 0);
    assert.match(barText(doc), /经期 · 距卵泡期约3天/);
    ui.destroy();
});

test('custom: stage edits save the whole profile with summed length; preset restore asks first', async () => {
    const { doc, api, ui } = setup(custom);
    ui.open('cycle');
    const days = () => allAria(ovOf(doc), '阶段天数');
    change(days()[0], 6);
    await settle();
    let prof = writes(api).at(-1)[2].specialProfiles.custom;
    assert.equal(writes(api).at(-1)[1], 'user');
    assert.equal(prof.anchorDate, '2025-03-09');
    assert.equal(prof.stages[0].days, 6);
    assert.equal(prof.length, prof.stages.reduce((n, s) => n + s.days, 0));
    assert.ok(!('scent' in prof));
    change(days()[0], 0);
    await settle();
    assert.equal(writes(api).at(-1)[2].specialProfiles.custom.stages[0].days, 1);
    change(days()[0], 999);
    await settle();
    assert.equal(writes(api).at(-1)[2].specialProfiles.custom.stages[0].days, 365);
    const n = writes(api).length;
    const name = allAria(ovOf(doc), '阶段名称')[1];
    change(name, '  ');
    await settle();
    assert.equal(writes(api).length, n, 'empty name not saved');
    change(allAria(ovOf(doc), '阶段描述')[1], '想一个人待着。');
    await settle();
    assert.equal(writes(api).at(-1)[2].specialProfiles.custom.stages[1].description, '想一个人待着。');
    byText(ovOf(doc), '＋ 添加阶段').dispatch('click');
    await settle();
    prof = writes(api).at(-1)[2].specialProfiles.custom;
    assert.equal(prof.stages.length, 3);
    byText(ovOf(doc), '恢复预设').dispatch('click');
    await settle();
    byText(byAria(ovOf(doc), '确认恢复预设'), '恢复').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1)[2].specialProfiles.custom.stages, SPECIAL_PRESETS.custom.stages.map(s => ({ ...s, fertile: s.fertile === true })));
    assert.equal(byText(ovOf(doc), '恢复预设'), undefined);
    ui.destroy();
});

test('custom: 1 to 12 stages — delete disabled at one, add disabled at twelve', () => {
    const { doc, api, ui } = setup(s => { custom(s); s.user.cycle.specialProfiles.custom.stages = [{ name: '唯一', days: 10, description: '' }]; });
    ui.open('cycle');
    assert.equal(byAria(ovOf(doc), '删除唯一').attributes.disabled, '');
    api.raw.user.cycle.specialProfiles.custom.stages = Array.from({ length: 12 }, (_, i) => ({ name: `段${i + 1}`, days: 2, description: '' }));
    ui.refresh();
    assert.equal(allAria(ovOf(doc), '阶段名称').length, 12);
    assert.equal(byText(ovOf(doc), '＋ 添加阶段').attributes.disabled, '');
    assert.equal(byAria(ovOf(doc), '删除段1').attributes.disabled, undefined);
    ui.destroy();
});

test('0.1.33 custom: with pregnancy on, each stage has a 易孕 switch that saves; off hides it', async () => {
    const { doc, api, ui } = setup(s => { custom(s); s.user.cycle.specialProfiles.custom.stages = [{ name: '甲', days: 5, description: '' }, { name: '乙', days: 20, description: '' }]; s.user.cycle.pregnancy = { enabled: false, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    assert.equal(byAria(ovOf(doc), '甲容易怀上'), undefined, 'hidden while pregnancy is off');
    api.raw.user.cycle.pregnancy.enabled = true;
    ui.refresh();
    const sw = byAria(ovOf(doc), '乙容易怀上');
    assert.equal(sw.attributes['aria-pressed'], 'false');
    assert.equal(sw.textContent, '易孕');
    sw.dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1)[2].specialProfiles.custom.stages.map(s => s.fertile === true), [false, true]);
    assert.match(ovOf(doc).textContent, /标了“易孕”的阶段，验孕棒测的就是它。/);
    ui.destroy();
});

test('0.1.34 pregnant with a custom cycle: the archive keeps a folded 周期阶段 with the same stage editor', async () => {
    const { doc, api, ui } = setup(s => { custom(s); s.user.cycle.specialProfiles.custom.stages = [{ name: '甲', days: 5, description: '' }, { name: '乙', days: 20, description: '' }]; s.user.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-02-20' }; });
    ui.open('cycle');
    const fold = () => ovOf(doc).findAll(n => n.tagName === 'DETAILS' && n.findAll(x => x.tagName === 'SUMMARY' && x.textContent === '周期阶段').length)[0];
    assert.ok(byText(ovOf(doc), '结束孕期'), 'the pregnancy archive is shown');
    assert.ok(fold() && fold().attributes.open === undefined, 'folded by default');
    fold().open = true; fold().dispatch('toggle');
    ui.refresh();
    const names = allAria(fold(), '阶段名称').map(n => n.value);
    assert.deepEqual(names, ['甲', '乙']);
    byAria(fold(), '乙容易怀上').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1)[2].specialProfiles.custom.stages.map(s => s.fertile === true), [false, true]);
    ui.destroy();
});

test('custom: first-stage start date saves into the custom profile; postpartum keeps it reachable', async () => {
    const { doc, api, ui } = setup(s => {
        custom(s);
        s.user.cycle.postpartumPaused = true;
        s.user.cycle.lactation = { available: true, postpartum: true, enabled: false, description: '' };
    });
    ui.open('cycle');
    const first = SPECIAL_PRESETS.custom.stages[0].name;
    assert.match(ovOf(doc).findAll(n => hasCls(n, 'rc-postpartum'))[0].textContent, /产后/);
    byAria(ovOf(doc), `${first}开始`).dispatch('click');
    byText(ovOf(doc), '今天').dispatch('click');
    await settle();
    assert.equal(writes(api).at(-1)[2].specialProfiles.custom.anchorDate, '2025-03-10');
    ui.destroy();
});

test('custom: pregnancy is opt-in with a fixed probability only', async () => {
    const { doc, api, ui } = setup(custom);
    ui.open('cycle');
    const sw = switchInput(ovOf(doc), '允许怀孕情节');
    assert.equal(sw.checked, false);
    await checkOn(sw, true);
    const p = writes(api).at(-1)[2].pregnancy;
    assert.equal(p.enabled, true);
    assert.equal(p.mode, 'phase', 'saved regular mode left alone for switching back');
    const ov = ovOf(doc);
    assert.match(ov.findAll(n => hasCls(n, 'rc-preg-now'))[0].textContent, /当前概率 20% · 固定/);
    assert.equal(byAria(ov, '判定方式'), undefined);
    ui.destroy();
});


// ---------- 同一聊天换玩家人设：周期作用域 ----------
// 与宿主一致：换人设后玩家档案换成另一个人设的周期（共享开启时取该人设的共享周期），聊天键不变
function switchPersona(api, ui, persona, name) {
    const st = api.raw;
    st.bag ??= {};
    st.bag[st.persona || 'alice.png'] = st.user;
    st.persona = persona;
    st.user = st.bag[persona] ?? { name, cycle: { ...baseCycle('p-' + persona, true), anchorDate: '2025-03-01' } };
    ui.refresh();
}
const shared = s => { s.settings.personaSharing = true; };

test('persona switch in the same chat: a queued cycle write is dropped, not saved into the new persona', async () => {
    const { doc, api, ui } = setup(shared);
    ui.open('cycle');
    const real = api.updateCycle;
    let release = null;
    // 宿主同步写入、稍后才返回：第一条写入落在当时的人设上，并占住队列
    api.updateCycle = p => { const r = real(p); if (release) return r; return new Promise(res => { release = () => res(r); }); };
    const len = ovOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '30'; len.dispatch('change');
    const plen = ovOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes.min === '1' && n.attributes.max === '14')[0];
    plen.value = '6'; plen.dispatch('change');             // 排在队列里，尚未执行
    switchPersona(api, ui, 'bob.png', '小月');
    release();
    await settle();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle'), [['updateCycle', 'user', { length: 30 }]]);
    assert.equal(api.raw.bag['alice.png'].cycle.length, 30, 'first write stayed with persona A');
    assert.equal(api.raw.user.cycle.length, 28, 'persona B untouched');
    assert.equal(api.raw.user.cycle.periodLength, 5, 'queued write not applied to persona B');
    assert.match(ovOf(doc).textContent, /档案已切换，这次修改没有保存/);
    ui.destroy();
});

test('persona switch in the same chat: unsaved cycle template draft is dropped and an old editor cannot write it', async () => {
    const { doc, api, ui } = setup(shared);
    ui.open('cycle');
    const tplOf = () => ovOf(doc).findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '提示词模板')[0];
    const oldTpl = tplOf();
    const oldSave = byText(ovOf(doc), '保存模板');
    oldTpl.value = 'A 的草稿'; oldTpl.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true);
    switchPersona(api, ui, 'bob.png', '小月');
    await settle();
    assert.equal(ui.hasUnsavedWork(), false, 'draft of persona A dropped');
    assert.equal(tplOf().value, '{内容}', 'persona B editor not prefilled with A\'s draft');
    // 旧编辑框晚到的输入与保存：不写进 B 的草稿，也不保存到 B
    oldTpl.value = 'A 的草稿2'; oldTpl.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), false);
    oldSave.dispatch('click');
    await settle();
    assert.equal(api.calls.filter(c => c[0] === 'updateCycle').length, 0);
    assert.equal(api.raw.user.cycle.templates, undefined);
    ui.destroy();
});

test('persona switch in the same chat: unsaved pregnancy weeks are dropped and the old form cannot register', async () => {
    const { doc, api, ui } = setup(s => { shared(s); s.user.cycle.pregnancy.enabled = true; });
    ui.open('cycle');
    expandPreg(doc, '已经怀孕？');
    const w = byAria(ovOf(doc), '孕周');
    w.value = '8'; w.dispatch('input');
    const oldReg = byText(ovOf(doc), '登记');
    assert.equal(ui.hasUnsavedWork(), true);
    switchPersona(api, ui, 'bob.png', '小月');
    api.raw.user.cycle.pregnancy.enabled = true;
    ui.refresh();
    await settle();
    assert.equal(ui.hasUnsavedWork(), false, 'weeks draft dropped');
    assert.equal(byAria(ovOf(doc), '孕周'), undefined, 'registration form closed');
    oldReg.dispatch('click');
    await settle();
    assert.equal(api.calls.filter(c => c[0] === 'registerPregnancy').length, 0, 'old form never registers for persona B');
    ui.destroy();
});

test('scope change keeps ordinary settings and calendar state working', async () => {
    const { doc, api, ui } = setup(shared);
    ui.open('settings');
    await settle();
    const oldInject = switchInput(ovOf(doc), '细栏');
    switchPersona(api, ui, 'bob.png', '小月');
    await checkOn(oldInject, false);
    assert.deepEqual(writes(api).at(-1), ['updateSettings', { barEnabled: false }], 'plain settings are not blocked');
    ui.open('calendar');
    await settle();
    cell(doc, '2025-03-12').dispatch('click');
    switchPersona(api, ui, 'alice.png', '小雪');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-12'), 'rc-sel'), 'selected day survives a persona switch');
    ui.destroy();
});

test('chat switch while editing the player drops the cycle template draft', async () => {
    const { doc, api, ui } = setup();
    ui.open('cycle');
    const tpl = ovOf(doc).findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '提示词模板')[0];
    tpl.value = '旧聊天的草稿'; tpl.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true);
    api.raw.chatKey = 'chat-2';
    ui.refresh();
    await settle();
    assert.equal(ui.hasUnsavedWork(), false);
    assert.equal(ovOf(doc).findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '提示词模板')[0].value, '{内容}');
    ui.destroy();
});
