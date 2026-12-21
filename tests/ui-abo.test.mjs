import test from 'node:test';
import assert from 'node:assert/strict';
import { mountUI, aboProfileOf } from '../ui.js';
import { getCycleInfo } from '../cycle.js';
import { ABO_PRESETS, SPECIAL_PRESETS } from '../profile-copy.js';

// ---------- 最小假 DOM（与 ui-profiles.test.mjs 同构） ----------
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

// ---------- 假宿主：按 index.js 的契约 ----------
// updateCycle({abo}) 按字段合并：profiles[role] 按字段合并；role、scent/mark/suppressant 写入即手动，'auto' 恢复自动值
const baseCycle = (seed, enabled) => ({
    seed, enabled, mode: 'notice', customInstruction: '', anchorDate: null, length: 28, periodLength: 5, regularity: 'regular',
    ovulationEnabled: false, phaseNames: {}, phaseDescriptions: {}, reactions: [], periodNoticeDays: 3,
    pregnancy: { enabled: false, mode: 'phase', probability: 0.2, conceivedDate: null },
});
const ROLE = { alpha: 'Alpha', omega: 'Omega', beta: 'Beta' };
const MARK = { temporary: '临时标记', permanent: '永久标记' };
function aboState(mut) {
    const s = {
        settings: { enabled: true, timeEnabled: true, calendarEnabled: true, cycleEnabled: true, barEnabled: true, remindersEnabled: true, injectEnabled: true, smartEnabled: false, smartProfileId: '', personaSharing: false, onboardingDone: true, advancedMode: true, anniversaries: { enabled: true, mode: 'notice', customInstruction: '' } },
        storyDate: '2025-03-10',
        owner: 'user',
        user: { name: '小雪', cycle: { ...baseCycle('u', true), anchorDate: '2025-03-08' }, auto: {} },
        character: { name: '阿岚', available: true, cycle: baseCycle('c', false), auto: {} },
    };
    mut?.(s);
    return s;
}
function makeApi(st) {
    const calls = [];
    let ui;
    const after = () => ui?.refresh();
    const adv = () => st.settings.advancedMode === true || st.settings.aboMode === true;
    const owner = () => (adv() && st.owner === 'character' && st.character.available !== false ? 'character' : 'user');
    const profile = id => {
        const p = st[id];
        let cycle = structuredClone(p.cycle);
        if (!adv()) { const { kind, specialProfiles, abo, ...rest } = cycle; cycle = { ...rest, kind: 'regular' }; }
        // 与新版宿主一致：ABO 模式把每份档案的 kind 直接投影为 'abo'；新版进阶（aboMode:false）留原始 kind，界面自己不进 ABO
        else if (st.settings.aboMode === true) cycle = { ...cycle, kind: 'abo' };
        const available = id === 'user' || (adv() && p.available !== false);
        // p.info：合成宿主的有效 info（如剧情修正的 firstDays），不依赖识别与计算的实现
        const raw = available ? getCycleInfo(cycle, st.storyDate, id, id) : null;
        const cycleInfo = raw && typeof p.info === 'function' ? p.info(structuredClone(raw)) : raw;
        return { id, name: p.name, available, cycle, cycleInfo, pregnancyVariationKey: id,
            cycleSharingSuppressed: false, discoveryPartnerName: id === 'user' ? st.character.name : st.user.name };
    };
    const on = (id, c) => (id === 'character' ? c.enabled === true : c.enabled !== false);
    // 与 cycle.js 一致：ABO 事实带身份、信息素与标记
    const factOf = (id, info) => {
        const a = info.abo;
        const ident = a ? [`身份：${ROLE[a.role]}`, a.scent ? `信息素：${a.scent}` : '', MARK[a.mark] ? `标记：${MARK[a.mark]}` : ''] : [];
        // 与 cycle.js 一致：缺日期只发“已怀孕”与身份，不发已失效的孕龄、阶段
        if (info.pregnancy?.lastKnown === true) return ['已怀孕', ...ident].filter(Boolean).join('；');
        if (info.kind !== 'abo' || !a) return `周期事实-${id}`;
        return [`周期事实-${id}`, ...ident].filter(Boolean).join('；');
    };
    const rawLine = id => { const p = profile(id); return st.settings.cycleEnabled && p.available && on(id, p.cycle) && p.cycleInfo && p.cycle.mode !== 'player' ? factOf(id, p.cycleInfo) : ''; };
    const line = id => {
        const t = rawLine(id);
        if (!t) return '';
        if (id === 'character') return `角色（${st.character.name}）：${t}`;
        return adv() && rawLine('character') ? `玩家（${st.user.name}）：${t}` : t;
    };
    // 与宿主契约一致：profiles[role] 按字段合并（只传 anchorDate 不动阶段，stages:'auto' 清手填阶段、保留日期）；
    // role 写入即手动（roleManual），'auto' 恢复自动识别的身份
    const mergeAbo = (who, patch) => {
        const cy = st[who].cycle, cur = (cy.abo ||= {});
        cur.manual = { scent: false, mark: false, suppressant: false, ...(cur.manual || {}) };
        for (const [k, v] of Object.entries(patch)) {
            if (k === 'profiles') {
                cur.profiles ||= {};
                for (const [r, pr] of Object.entries(v)) {
                    const next = { ...(cur.profiles[r] || {}) };
                    for (const [f, x] of Object.entries(pr)) {
                        if (f === 'stages' && x === 'auto') { delete next.stages; delete next.length; } else next[f] = x;
                    }
                    cur.profiles[r] = next;
                }
                continue;
            }
            if (k === 'role') {
                if (v === 'auto') { if (st[who].auto.role) cur.role = st[who].auto.role; else delete cur.role; cur.roleManual = false; }
                else { cur.role = v; cur.roleManual = true; }
                continue;
            }
            if (['scent', 'mark', 'suppressant'].includes(k)) {
                if (v === 'auto') { cur[k] = st[who].auto[k] ?? (k === 'scent' ? '' : k === 'mark' ? 'none' : null); cur.manual[k] = false; }
                else { cur[k] = v; cur.manual[k] = true; }
                continue;
            }
            cur[k] = v;
        }
    };
    const api = {
        calls, raw: st,
        getState: () => {
            const o = owner(), user = profile('user'), character = profile('character'), sel = o === 'character' ? character : user;
            return { settings: structuredClone(st.settings), storyDate: st.storyDate, dateMode: 'auto', dateSource: 'auto', events: [], weatherChatKey: st.chatKey || 'chat-1',
                cycle: sel.cycle, cycleInfo: sel.cycleInfo, discoveryPartnerName: sel.discoveryPartnerName, cycleSharingSuppressed: false,
                cycleSchemes: [], cycleSchemeShared: false, cycleSchemeScope: JSON.stringify([st.chatKey || 'chat-1', 'alice.png', o, o === 'character' ? 'card.png' : null]),
                preview: ['user', 'character'].map(line).filter(Boolean).join('\n'), cycleOwner: o, cycleProfiles: { user, character } };
        },
        updateSettings: async p => { calls.push(['updateSettings', p]); Object.assign(st.settings, p); if (!adv()) st.owner = 'user'; after(); },
        setStoryDate: async d => { calls.push(['setStoryDate', d]); st.storyDate = d; after(); },
        saveEvent: async () => {}, deleteEvent: async () => {},
        updateCycle: async p => {
            const who = owner();
            calls.push(['updateCycle', who, structuredClone(p)]);
            const patch = structuredClone(p);
            if (!adv()) { delete patch.kind; delete patch.specialProfiles; delete patch.abo; }
            if (patch.abo) { mergeAbo(who, patch.abo); delete patch.abo; }
            Object.assign(st[who].cycle, patch); after();
        },
        getPromptView: (kind, mode, o) => {
            calls.push(['getPromptView', kind, mode, o]);
            const id = kind === 'cycle' ? (o ?? owner()) : null;
            const cur = id ? (profile(id).cycle.mode ?? 'notice') : 'notice';
            return { template: '{内容}', defaultTemplate: '{内容}', actual: id && mode === cur ? line(id) : '', example: '' };
        },
        tryPregnancy: async () => { calls.push(['tryPregnancy', owner()]); return { eligible: true, conceived: false, reason: 'evaluated' }; },
        registerPregnancy: async () => {},
        selectCycleOwner: o => {
            calls.push(['selectCycleOwner', o]);
            if (o === 'character' && (!adv() || st.character.available === false)) throw new Error('当前聊天没有可用的角色档案');
            st.owner = o; after();
        },
        bind(u) { ui = u; },
    };
    return api;
}
function setup(mut) {
    const env = makeDocument();
    globalThis.document = env.doc;
    const api = makeApi(aboState(mut));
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
const switchInput = (root, text) => root.findAll(n => n.tagName === 'LABEL' && n.findAll(x => hasCls(x, 'rc-switch-text') && x.textContent === text).length)[0]?.findAll(x => x.tagName === 'INPUT')[0];
const ownerBtn = (doc, id) => byAria(ovOf(doc), '编辑谁的周期')?.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-owner'] === id)[0];
const barText = doc => doc.body.findAll(n => hasCls(n, 'rc-bar'))[0]?.textContent || '';
const change = (n, v) => { n.value = String(v); n.dispatch('input'); n.dispatch('change'); };
const typeIn = (n, v) => { n.value = String(v); n.dispatch('input'); };
const segBtns = (root, label) => byAria(root, label).children.map(b => b.textContent);
const picked = (root, label) => byAria(root, label).children.find(b => b.getAttribute('aria-checked') === 'true')?.textContent;
const writes = api => api.calls.filter(c => c[0] === 'updateCycle' || c[0] === 'updateSettings');
const cycleWrites = api => api.calls.filter(c => c[0] === 'updateCycle');
const cycleSecs = doc => ovOf(doc).findAll(n => n.attributes['data-profile'] === 'cycle');
const profSec = (doc, key) => ovOf(doc).findAll(n => n.attributes['data-profile'] === key);
const cell = (doc, d) => ovOf(doc).findAll(n => n.attributes['aria-label'] === d && hasCls(n, 'rc-cell'))[0];
const checkOn = async (n, v) => { n.checked = v; n.dispatch('change'); await settle(); };
const sumOf = doc => ovOf(doc).findAll(n => hasCls(n, 'rc-abo-sum'))[0];
const presetCopy = role => ABO_PRESETS[role].stages.map(s => ({ name: s.name, days: s.days, description: s.description, intensity: s.intensity }));
// 玩家 ABO（Omega），发情期从 3 月 9 日开始：剧情今天 3 月 10 日为发情期第 2 天
const omega = s => { s.user.cycle.kind = 'abo'; s.user.cycle.abo = { profiles: { omega: { anchorDate: '2025-03-09' } } }; };

// ---------- 文案 ----------
test('profile-copy: ABO presets — Alpha 7 of 180, Omega 5 of 30, Beta none; custom preset untouched', () => {
    assert.deepEqual(Object.keys(SPECIAL_PRESETS), ['custom']);
    assert.deepEqual(Object.keys(ABO_PRESETS).sort(), ['alpha', 'beta', 'omega']);
    const sum = r => ABO_PRESETS[r].stages.reduce((n, s) => n + s.days, 0);
    assert.equal(ABO_PRESETS.alpha.stages[0].days, 7);
    assert.equal(sum('alpha'), 180);
    assert.equal(ABO_PRESETS.omega.stages[0].days, 5);
    assert.equal(sum('omega'), 30);
    assert.deepEqual(ABO_PRESETS.beta.stages, []);
    for (const r of ['alpha', 'omega']) {
        const st = ABO_PRESETS[r].stages;
        assert.ok(st.length >= 3 && st.length <= 12);
        assert.ok(st.some(s => /恢复/.test(s.name)) && st.some(s => /平稳/.test(s.name)), r + ' has recovery and steady stages');
        for (const s of st) {
            assert.ok(Number.isInteger(s.days) && s.days >= 1 && s.days <= 365);
            assert.ok(s.name && s.name.length <= 12);
            assert.ok(typeof s.intensity === 'string' && s.intensity.length >= 1 && s.intensity.length <= 6);
            assert.ok(typeof s.description === 'string' && s.description.length >= 1 && s.description.length <= 160);
            assert.doesNotMatch(s.name + s.intensity + s.description, /他|她|男|女|你|玩家|必须|应该|需要|不得|禁止/);
        }
    }
    assert.ok(Object.isFrozen(ABO_PRESETS.omega.stages[0]));
});

// ---------- 日常模式与类型切换 ----------
test('advanced off: an ABO kind saved earlier still shows the regular page, no ABO controls', () => {
    const { doc, api, ui } = setup(s => { omega(s); s.settings.advancedMode = false; });
    ui.open('cycle');
    const ov = ovOf(doc);
    assert.equal(byAria(ov, '周期类型'), undefined);
    assert.equal(byAria(ov, '身份'), undefined);
    // 只有页顶的周期模式单选里有“ABO”这一项（当前选中常规），其余内容没有 ABO 控件
    assert.equal(picked(ov, '周期模式'), '常规');
    const body = ov.findAll(n => hasCls(n, 'rc-card') && !hasCls(n, 'rc-cycle-mode')).map(n => n.textContent).join('');
    assert.doesNotMatch(body, /ABO|Omega|Alpha|信息素|抑制剂/);
    assert.ok(byAria(ov, '上次经期开始'));
    assert.match(barText(doc), /经期 · 第3天/);
    assert.deepEqual(writes(api), []);
    ui.destroy();
});

test('kind row offers 常规｜自定义｜ABO; ABO settings appear only after choosing ABO; switching keeps the other records', async () => {
    const { doc, api, ui } = setup(s => { s.user.cycle.specialProfiles = { custom: { anchorDate: '2025-03-01' } }; });
    ui.open('cycle');
    assert.deepEqual(segBtns(ovOf(doc), '周期类型'), ['常规', '自定义', 'ABO']);
    assert.equal(byAria(ovOf(doc), '身份'), undefined, 'no ABO settings before choosing ABO');
    assert.doesNotMatch(ovOf(doc).textContent, /Omega|信息素|抑制剂/);
    byText(byAria(ovOf(doc), '周期类型'), 'ABO').dispatch('click');
    await settle();
    assert.deepEqual(writes(api), [['updateCycle', 'user', { kind: 'abo' }]], 'only the kind is written');
    const ov = ovOf(doc);
    assert.deepEqual(segBtns(ov, '身份'), ['Omega', 'Alpha', 'Beta']);
    assert.equal(picked(ov, '身份'), 'Omega', 'player defaults to Omega');
    assert.ok(byAria(ov, `${ABO_PRESETS.omega.stages[0].name}开始`));
    for (const a of ['上次经期开始', '规律', '浴血奋战', '判定方式']) assert.equal(byAria(ov, a), undefined, a + ' hidden');
    const sw = switchInput(ov, '同时有月经');
    assert.ok(sw && !sw.checked, 'menstruation off by default');
    assert.equal(switchInput(ov, '允许怀孕情节').checked, false, 'pregnancy not switched on');
    byText(byAria(ov, '周期类型'), '自定义').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { kind: 'custom' }]);
    assert.deepEqual(allAria(ovOf(doc), '阶段名称').map(n => n.value), SPECIAL_PRESETS.custom.stages.map(s => s.name), 'custom stays the custom preset');
    assert.equal(byAria(ovOf(doc), '身份'), undefined);
    byText(byAria(ovOf(doc), '周期类型'), '常规').dispatch('click');
    await settle();
    assert.match(byAria(ovOf(doc), '上次经期开始').textContent, /2025-03-08/);
    assert.equal(api.raw.user.cycle.specialProfiles.custom.anchorDate, '2025-03-01');
    assert.equal(api.raw.user.cycle.pregnancy.enabled, false);
    assert.ok(writes(api).every(c => !('abo' in c[2]) && !('pregnancy' in c[2])), 'switching never writes ABO or pregnancy data');
    ui.destroy();
});

test('ABO page: summary, bar and status follow the stage; Beta hides pheromone, suppressant and special cycle', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    const [first, second] = ABO_PRESETS.omega.stages;
    const sum = sumOf(doc);
    assert.equal(sum.attributes['data-role'], 'omega');
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, first.name);
    assert.match(sum.textContent, new RegExp(`本阶段第2天 · ${first.intensity}`));
    assert.match(sum.textContent, new RegExp(`下一阶段 ${second.name} · 3月14日`));
    assert.match(sum.textContent, new RegExp(first.description.slice(0, 6)));
    assert.match(barText(doc), new RegExp(`${first.name} · 第2天`));
    assert.doesNotMatch(barText(doc), /经期/);
    byText(byAria(ovOf(doc), '身份'), 'Beta').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { role: 'beta' } }]);
    const ov = ovOf(doc);
    assert.equal(picked(ov, '身份'), 'Beta');
    for (const a of ['信息素', '抑制剂天数', `${first.name}开始`, '阶段名称']) assert.equal(byAria(ov, a), undefined, a + ' hidden for Beta');
    assert.ok(byAria(ov, '标记'), 'mark stays');
    assert.equal(sumOf(doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, 'Beta');
    assert.match(barText(doc), /Beta/);
    // Beta 可选常规月经：开启后按常规经期设置推算
    await checkOn(switchInput(ovOf(doc), '同时有月经'), true);
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { withPeriod: true } }]);
    assert.match(byAria(ovOf(doc), '上次经期开始').textContent, /2025-03-08/);
    assert.match(barText(doc), /经期 · 第3天/);
    ui.destroy();
});

test('identity: each archive picks its own role; the character is Alpha by default and is never switched on', async () => {
    const { doc, api, ui } = setup(s => { omega(s); s.character.cycle.kind = 'abo'; });
    ui.open('cycle');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    assert.equal(byAria(ovOf(doc), '身份'), undefined, 'character off: only picker and switch');
    assert.ok(!switchInput(ovOf(doc), '阿岚的周期').checked);
    assert.deepEqual(writes(api), [], 'viewing does not enable the character');
    await checkOn(switchInput(ovOf(doc), '阿岚的周期'), true);
    assert.deepEqual(writes(api), [['updateCycle', 'character', { enabled: true }]]);
    assert.equal(picked(ovOf(doc), '身份'), 'Alpha', 'character defaults to Alpha');
    assert.ok(byAria(ovOf(doc), `${ABO_PRESETS.alpha.stages[0].name}开始`));
    assertFlatStages(doc, 'alpha');
    change(allAria(ovOf(doc), '阶段天数')[0], 8);
    await settle();
    assert.deepEqual(Object.keys(cycleWrites(api).at(-1)[2].abo.profiles), ['alpha']);
    assert.equal(cycleWrites(api).at(-1)[1], 'character');
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.alpha.stages[0].days, 8);
    assertFlatStages(doc, 'alpha');
    byText(byAria(ovOf(doc), '身份'), 'Omega').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'character', { abo: { role: 'omega' } }]);
    assertFlatStages(doc, 'omega');
    ownerBtn(doc, 'user').dispatch('click');
    await settle();
    assertFlatStages(doc, 'omega');
    assert.equal(allAria(ovOf(doc), '阶段天数')[0].value, String(ABO_PRESETS.omega.stages[0].days), 'player stages shown, not the character draft');
    assert.equal(api.raw.user.cycle.abo.role, undefined, 'player untouched');
    ui.destroy();
});

// ---------- 信息素、标记、抑制剂 ----------
test('scent and mark: edits become manual and can return to auto', async () => {
    const { doc, api, ui } = setup(s => { omega(s); s.user.cycle.abo.scent = '白茶'; s.user.auto = { scent: '白茶', mark: 'none' }; });
    ui.open('cycle');
    const scent = byAria(ovOf(doc), '信息素');
    assert.equal(scent.value, '白茶', 'recognized scent shown');
    assert.equal(byAria(ovOf(doc), '信息素恢复自动'), undefined);
    change(scent, '雪松');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { scent: '雪松' } }]);
    byAria(ovOf(doc), '信息素恢复自动').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { scent: 'auto' } }]);
    assert.equal(byAria(ovOf(doc), '信息素').value, '白茶');
    assert.equal(picked(ovOf(doc), '标记'), '无');
    assert.deepEqual(segBtns(ovOf(doc), '标记'), ['无', '临时', '永久']);
    byText(byAria(ovOf(doc), '标记'), '临时').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { mark: 'temporary' } }]);
    assert.equal(picked(ovOf(doc), '标记'), '临时');
    byAria(ovOf(doc), '标记恢复自动').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { mark: 'auto' } }]);
    assert.equal(picked(ovOf(doc), '标记'), '无');
    assert.equal(byAria(ovOf(doc), '标记恢复自动'), undefined);
    ui.destroy();
});

test('suppressant: start today with optional days, shows until when, stop, and return to auto', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    typeIn(byAria(ovOf(doc), '抑制剂天数'), '3');
    byText(ovOf(doc), '今天起用').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { suppressant: { date: '2025-03-10', days: 3 } } }]);
    assert.match(sumOf(doc).textContent, /抑制剂生效 · 至3月12日/);
    assert.match(barText(doc), /Omega · 抑制中/);
    assert.equal(byText(ovOf(doc), '今天起用'), undefined);
    byText(ovOf(doc), '停止').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { suppressant: null } }]);
    assert.doesNotMatch(sumOf(doc).textContent, /抑制剂生效/);
    byAria(ovOf(doc), '抑制剂恢复自动').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { suppressant: 'auto' } }]);
    assert.equal(byAria(ovOf(doc), '抑制剂恢复自动'), undefined);
    // 没填天数：按 1 天
    byText(ovOf(doc), '今天起用').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { suppressant: { date: '2025-03-10', days: 1 } } }]);
    ui.destroy();
});

// ---------- 起始日 ----------
test('start date: inferred start shown as auto; days-until sets the next start from the story day; clearing returns to following', async () => {
    const first = ABO_PRESETS.omega.stages[0].name, label = `${first}开始`;
    const { doc, api, ui } = setup(s => { s.user.cycle.kind = 'abo'; s.user.cycle.abo = { inferredAnchorDate: '2025-03-09' }; });
    ui.open('cycle');
    assert.match(byAria(ovOf(doc), label).textContent, /2025-03-09（自动）/);
    assert.equal(sumOf(doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, first, 'inferred start already drives the stage');
    byAria(ovOf(doc), label).dispatch('click');
    assert.equal(byText(ovOf(doc), '清除手填'), undefined, 'nothing manual to clear');
    const until = () => byAria(ovOf(doc), '距下次天数');
    typeIn(until(), '30');
    assert.equal(ui.hasUnsavedWork(), true);
    byText(ovOf(doc), '按天数设').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api), [], 'out of range not saved');
    assert.match(ovOf(doc).textContent, /请填 0 到 29 的整数/);
    typeIn(until(), '5');
    byText(ovOf(doc), '按天数设').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api), [['updateCycle', 'user', { abo: { profiles: { omega: { anchorDate: '2025-03-15' } } } }]], 'only the date, inferred-from preset stages not frozen');
    assert.equal(api.raw.user.cycle.abo.profiles.omega.stages, undefined);
    assert.match(byAria(ovOf(doc), label).textContent, /2025-03-15/);
    assert.doesNotMatch(byAria(ovOf(doc), label).textContent, /自动/);
    byAria(ovOf(doc), label).dispatch('click');
    typeIn(until(), '0');
    byText(ovOf(doc), '按天数设').dispatch('click');
    await settle();
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.omega.anchorDate, '2025-03-10', '0 means today');
    byAria(ovOf(doc), label).dispatch('click');
    byText(ovOf(doc), '清除手填').dispatch('click');
    await settle();
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.omega.anchorDate, null);
    assert.deepEqual(Object.keys(cycleWrites(api).at(-1)[2].abo.profiles.omega), ['anchorDate'], 'clearing sends only the date');
    assert.match(byAria(ovOf(doc), label).textContent, /（自动）/, 'back to following the inferred start');
    ui.destroy();
});

test('start date: each role keeps its own start; no start at all still computes with a hint', () => {
    const { doc, ui } = setup(s => {
        s.user.cycle.kind = 'abo';
        s.user.cycle.abo = { role: 'alpha', profiles: { omega: { anchorDate: '2025-03-09' } } };
    });
    ui.open('cycle');
    const label = `${ABO_PRESETS.alpha.stages[0].name}开始`;
    assert.match(byAria(ovOf(doc), label).textContent, /未填/, 'Alpha has no start of its own');
    assert.match(ovOf(doc).textContent, /不填也会先按默认起点推算/);
    assert.equal(byAria(ovOf(doc), `${ABO_PRESETS.omega.stages[0].name}开始`), undefined);
    ui.destroy();
});

// 阶段卡直接平铺：名称、天数、强度、描述都在页面上，没有 details 祖先，无需点开
const underDetails = n => { for (let p = n.parentNode; p; p = p.parentNode) if (p.tagName === 'DETAILS') return true; return false; };
function assertFlatStages(doc, role) {
    const ov = ovOf(doc), card = ov.findAll(n => hasCls(n, 'rc-abo-phases'))[0];
    assert.ok(card && hasCls(card, 'rc-card') && hasCls(card, 'rc-phases'), 'uses the regular phases card');
    assert.equal(card.attributes['data-role'], role);
    assert.equal(ov.findAll(n => n.tagName === 'DETAILS' && n.findAll(x => hasCls(x, 'rc-abo-stages')).length).length, 0, 'no fold around the stages');
    const n = ABO_PRESETS[role].stages.length;
    for (const label of ['阶段名称', '阶段天数', '阶段强度', '阶段描述']) {
        const inputs = allAria(ov, label);
        assert.ok(inputs.length >= n, `${label} listed for every stage`);
        assert.ok(inputs.every(x => !underDetails(x)), `${label} editable without opening anything`);
    }
    return card;
}

// ---------- 阶段 ----------
test('stages: shown flat like the regular phases card; edits send only abo.profiles[role] with summed length and keep intensity; preset restore asks first', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    const card = assertFlatStages(doc, 'omega');
    assert.match(card.textContent, /一轮 30 天/);
    assert.deepEqual(allAria(ovOf(doc), '阶段名称').map(n => n.value), ABO_PRESETS.omega.stages.map(s => s.name));
    assert.deepEqual(allAria(ovOf(doc), '阶段描述').map(n => n.value), ABO_PRESETS.omega.stages.map(s => s.description));
    assert.deepEqual(allAria(ovOf(doc), '阶段强度').map(n => n.value), ABO_PRESETS.omega.stages.map(s => s.intensity));
    change(allAria(ovOf(doc), '阶段天数')[0], 6);
    await settle();
    assertFlatStages(doc, 'omega');
    assert.match(ovOf(doc).findAll(n => hasCls(n, 'rc-abo-phases'))[0].textContent, /一轮 31 天/);
    const w = cycleWrites(api).at(-1);
    assert.deepEqual(Object.keys(w[2]), ['abo']);
    assert.deepEqual(Object.keys(w[2].abo), ['profiles']);
    assert.deepEqual(Object.keys(w[2].abo.profiles), ['omega']);
    const prof = w[2].abo.profiles.omega;
    assert.ok(!('anchorDate' in prof), 'stage edits never carry the start date');
    assert.equal(api.raw.user.cycle.abo.profiles.omega.anchorDate, '2025-03-09', 'saved start kept');
    assert.equal(prof.stages[0].days, 6);
    assert.equal(prof.length, 31);
    assert.deepEqual(prof.stages.map(s => s.intensity), ABO_PRESETS.omega.stages.map(s => s.intensity));
    change(allAria(ovOf(doc), '阶段强度')[1], '轻微');
    await settle();
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.omega.stages[1].intensity, '轻微');
    change(allAria(ovOf(doc), '阶段名称')[2], '安定期');
    await settle();
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.omega.stages[2].name, '安定期');
    change(allAria(ovOf(doc), '阶段描述')[1], '还有点乏');
    await settle();
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.omega.stages[1].description, '还有点乏');
    assertFlatStages(doc, 'omega');
    change(allAria(ovOf(doc), '阶段天数')[0], 999);
    await settle();
    assert.equal(cycleWrites(api).at(-1)[2].abo.profiles.omega.stages[0].days, 365);
    byText(ovOf(doc), '恢复预设').dispatch('click');
    await settle();
    assert.match(byAria(ovOf(doc), '确认恢复预设').textContent, /把阶段换回预设？起始日不变。/, 'no card rules: same preset wording');
    byText(byAria(ovOf(doc), '确认恢复预设'), '恢复').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api).at(-1), ['updateCycle', 'user', { abo: { profiles: { omega: { stages: 'auto' } } } }], 'one restore action clears the manual stages');
    assert.equal(api.raw.user.cycle.abo.profiles.omega.anchorDate, '2025-03-09', 'start kept');
    assert.deepEqual(allAria(ovOf(doc), '阶段天数').map(n => Number(n.value)), ABO_PRESETS.omega.stages.map(s => s.days), 'back to the built-in preset');
    assert.equal(byText(ovOf(doc), '恢复预设'), undefined);
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-abo-src')).length, 0, 'no source line without card rules');
    assert.ok(!cycleWrites(api).some(c => 'specialProfiles' in c[2]), 'custom profile never written');
    ui.destroy();
});

// ---------- 手动优先、卡设与恢复自动 ----------
const srcLine = doc => ovOf(doc).findAll(n => hasCls(n, 'rc-abo-src'))[0]?.textContent || '';
const stageRowOf = (doc, i) => ovOf(doc).findAll(n => hasCls(n, 'rc-stage') && n.attributes['data-stage'] === String(i))[0];

test('identity: a hand-picked role shows 恢复自动 and returns to the recognized role; an auto role has no button', async () => {
    const { doc, api, ui } = setup(s => { omega(s); Object.assign(s.user.cycle.abo, { role: 'alpha', roleManual: true }); s.user.auto = { role: 'omega' }; });
    ui.open('cycle');
    assert.equal(picked(ovOf(doc), '身份'), 'Alpha');
    byAria(ovOf(doc), '身份恢复自动').dispatch('click');
    await settle();
    assert.deepEqual(writes(api), [['updateCycle', 'user', { abo: { role: 'auto' } }]]);
    assert.equal(picked(ovOf(doc), '身份'), 'Omega');
    assert.equal(byAria(ovOf(doc), '身份恢复自动'), undefined, 'following recognition again');
    assert.ok(byAria(ovOf(doc), `${ABO_PRESETS.omega.stages[0].name}开始`));
    byText(byAria(ovOf(doc), '身份'), 'Beta').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { role: 'beta' } }]);
    assert.ok(byAria(ovOf(doc), '身份恢复自动'), 'picking again makes it manual');
    ui.destroy();
});

test('card rules: range and estimate shown in the stages card; edits become manual; one restore follows the card again, date kept', async () => {
    const om = ABO_PRESETS.omega.stages;
    const { doc, api, ui } = setup(s => { omega(s); s.user.cycle.abo.autoRules = { omega: { minDays: 3, maxDays: 7 } }; });
    ui.open('cycle');
    assert.equal(srcLine(doc), `按卡设：${om[0].name} 3～7 天，按 ${allAria(ovOf(doc), '阶段天数')[0].value} 天推算。`, 'range vs estimate');
    assert.equal(byText(ovOf(doc), '恢复卡设'), undefined, 'already following the card');
    assert.equal(byText(ovOf(doc), '恢复预设'), undefined);
    change(allAria(ovOf(doc), '阶段天数')[1], 4);
    await settle();
    const w = cycleWrites(api).at(-1);
    assert.deepEqual(Object.keys(w[2].abo.profiles.omega).sort(), ['length', 'stages'], 'no date frozen with the stages');
    assert.equal(w[2].abo.profiles.omega.stages[1].days, 4);
    assert.equal(srcLine(doc), `已手填；卡设${om[0].name} 3～7 天。`);
    byText(ovOf(doc), '恢复卡设').dispatch('click');
    await settle();
    const ask = byAria(ovOf(doc), '确认恢复卡设');
    assert.match(ask.textContent, /清除手填阶段，改回跟随角色卡设定？起始日不变。/);
    byText(ask, '恢复').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api).at(-1), ['updateCycle', 'user', { abo: { profiles: { omega: { stages: 'auto' } } } }]);
    assert.equal(api.raw.user.cycle.abo.profiles.omega.anchorDate, '2025-03-09');
    assert.equal(byText(ovOf(doc), '恢复卡设'), undefined);
    assert.match(srcLine(doc), /^按卡设/);
    ui.destroy();
});

test('legacy stored preset stages: hidden restore without card rules (as before), offered once the card has rules', () => {
    const a = setup(s => { omega(s); s.user.cycle.abo.profiles.omega.stages = presetCopy('omega'); });
    a.ui.open('cycle');
    assert.equal(byText(ovOf(a.doc), '恢复预设'), undefined);
    assert.equal(srcLine(a.doc), '');
    a.ui.destroy();
    const b = setup(s => { omega(s); s.user.cycle.abo.profiles.omega.stages = presetCopy('omega'); s.user.cycle.abo.autoRules = { omega: { days: 4 } }; });
    b.ui.open('cycle');
    assert.ok(byText(ovOf(b.doc), '恢复卡设'));
    assert.equal(srcLine(b.doc), `已手填；卡设${ABO_PRESETS.omega.stages[0].name} 4 天。`);
    b.ui.destroy();
});

test('date and stages stay independent: date writes keep manual stages, stage writes keep an inferred date unfrozen', async () => {
    const manual = presetCopy('omega').map((x, i) => (i === 0 ? { ...x, days: 6 } : x));
    const { doc, api, ui } = setup(s => { omega(s); s.user.cycle.abo.profiles.omega.stages = manual; s.user.cycle.abo.profiles.omega.length = 31; });
    ui.open('cycle');
    const label = `${ABO_PRESETS.omega.stages[0].name}开始`;
    byAria(ovOf(doc), label).dispatch('click');
    byText(ovOf(doc), '剧情今天').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api).at(-1), ['updateCycle', 'user', { abo: { profiles: { omega: { anchorDate: '2025-03-10' } } } }]);
    assert.deepEqual(api.raw.user.cycle.abo.profiles.omega.stages, manual, 'manual stages untouched');
    byAria(ovOf(doc), label).dispatch('click');
    byText(ovOf(doc), '清除手填').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api).at(-1), ['updateCycle', 'user', { abo: { profiles: { omega: { anchorDate: null } } } }]);
    assert.deepEqual(api.raw.user.cycle.abo.profiles.omega.stages, manual);
    assert.equal(allAria(ovOf(doc), '阶段天数')[0].value, '6');
    ui.destroy();
    // 只有推算起点：改阶段不把推算日期写成手填
    const b = setup(s => { s.user.cycle.kind = 'abo'; s.user.cycle.abo = { inferredAnchorDate: '2025-03-09' }; });
    b.ui.open('cycle');
    change(allAria(ovOf(b.doc), '阶段强度')[0], '很强');
    await settle();
    assert.deepEqual(Object.keys(cycleWrites(b.api).at(-1)[2].abo.profiles.omega).sort(), ['length', 'stages']);
    assert.equal(b.api.raw.user.cycle.abo.profiles.omega.anchorDate, undefined);
    assert.match(byAria(ovOf(b.doc), label).textContent, /2025-03-09（自动）/);
    b.ui.destroy();
});

test('quick archive switch: a stale stage restore from the other page is not written anywhere', async () => {
    const { doc, api, ui } = setup(s => {
        omega(s); s.user.cycle.abo.profiles.omega.stages = presetCopy('omega').map((x, i) => (i === 1 ? { ...x, days: 4 } : x));
        s.character.cycle.enabled = true; s.character.cycle.kind = 'abo';
        s.character.cycle.abo = { profiles: { alpha: { anchorDate: '2025-03-01', stages: presetCopy('alpha').map((x, i) => (i === 0 ? { ...x, days: 6 } : x)) } } };
    });
    ui.open('cycle');
    byText(ovOf(doc), '恢复预设').dispatch('click');
    await settle();
    const stale = byText(byAria(ovOf(doc), '确认恢复预设'), '恢复');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    const n = cycleWrites(api).length;
    stale.dispatch('click');
    await settle();
    assert.equal(cycleWrites(api).length, n);
    assert.match(ovOf(doc).textContent, /档案已切换，这次修改没有保存/);
    assert.equal(api.raw.character.cycle.abo.profiles.alpha.stages[0].days, 6, 'character stages kept');
    assert.equal(api.raw.user.cycle.abo.profiles.omega.stages[1].days, 4, 'player stages kept');
    // 角色页自己的日期写入只落在角色身份上
    byAria(ovOf(doc), `${ABO_PRESETS.alpha.stages[0].name}开始`).dispatch('click');
    byText(ovOf(doc), '剧情今天').dispatch('click');
    await settle();
    assert.deepEqual(cycleWrites(api).at(-1), ['updateCycle', 'character', { abo: { profiles: { alpha: { anchorDate: '2025-03-10' } } } }]);
    assert.equal(api.raw.character.cycle.abo.profiles.alpha.stages[0].days, 6);
    assert.equal(api.raw.user.cycle.abo.profiles.omega.anchorDate, '2025-03-09');
    ui.destroy();
});

// ---------- 宿主有效 info：剧情修正本轮首阶段 ----------
const om = ABO_PRESETS.omega.stages;
// 预估 5 天，剧情明确仍在持续：第 6 天仍是首阶段，倒计时 0
const lasting = s => {
    omega(s); s.storyDate = '2025-03-14';
    s.user.info = i => {
        Object.assign(i, { day: 6, length: 31, phase: 'special', phaseName: om[0].name, phaseDay: 6, description: om[0].description, nextPhaseName: om[1].name, nextPhaseDate: '2025-03-15' });
        Object.assign(i.abo, { intensity: om[0].intensity, daysUntil: 0, active: true, firstDays: 6 });
        return i;
    };
};
// 剧情明确第 3 天后结束：第 4 天已是恢复期
const ended = s => {
    omega(s); s.storyDate = '2025-03-12';
    s.user.info = i => {
        Object.assign(i, { day: 4, length: 30, phase: 'special', phaseName: om[1].name, phaseDay: 1, description: om[1].description, nextPhaseName: om[2].name, nextPhaseDate: '2025-03-15' });
        Object.assign(i.abo, { intensity: om[1].intensity, daysUntil: 27, active: false, firstDays: 3 });
        return i;
    };
};

test('host firstDays: countdown 0 lasting to day 6 — summary, bar, stages card, calendar and preview follow the effective info', async () => {
    const { doc, ui } = setup(lasting);
    ui.open('cycle');
    const sum = sumOf(doc);
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, om[0].name);
    assert.match(sum.textContent, new RegExp(`本阶段第6天 · ${om[0].intensity}`));
    assert.match(sum.textContent, new RegExp(`下一阶段 ${om[1].name} · 3月15日`));
    assert.doesNotMatch(sum.textContent, /距下次/);
    assert.match(barText(doc), new RegExp(`${om[0].name} · 第6天`));
    assert.ok(hasCls(stageRowOf(doc, 0), 'rc-cur') && !hasCls(stageRowOf(doc, 1), 'rc-cur'), 'still the first stage');
    assert.equal(srcLine(doc), `本轮${om[0].name}按剧情 6 天。`);
    ui.open('calendar');
    await settle();
    for (const d of ['2025-03-09', '2025-03-13', '2025-03-14']) assert.ok(hasCls(cell(doc, d), 'rc-abo'), d);
    assert.ok(!hasCls(cell(doc, '2025-03-15'), 'rc-abo') && !hasCls(cell(doc, '2025-03-15'), 'rc-abopred'));
    ui.open('settings');
    await settle();
    assert.match(cycleSecs(doc)[0].textContent, new RegExp(`小雪：${om[0].name} · 第6天 · ${om[0].intensity}`));
    ui.destroy();
});

test('host firstDays: first stage ended early — recovery shown with countdown; calendar marks only the real days', async () => {
    const { doc, ui } = setup(ended);
    ui.open('cycle');
    const sum = sumOf(doc);
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, om[1].name);
    assert.match(sum.textContent, new RegExp(`本阶段第1天 · ${om[1].intensity}`));
    assert.match(sum.textContent, new RegExp(`距下次${om[0].name} 27 天`));
    assert.match(barText(doc), new RegExp(`${om[1].name} · 距${om[0].name}27天`));
    assert.ok(hasCls(stageRowOf(doc, 1), 'rc-cur') && !hasCls(stageRowOf(doc, 0), 'rc-cur'));
    assert.equal(srcLine(doc), `本轮${om[0].name}按剧情 3 天。`);
    ui.open('calendar');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-11'), 'rc-abo'));
    for (const d of ['2025-03-12', '2025-03-13']) assert.ok(!hasCls(cell(doc, d), 'rc-abo'), d + ' no longer marked');
    ui.open('settings');
    await settle();
    assert.match(cycleSecs(doc)[0].textContent, new RegExp(`小雪：${om[1].name} · 第1天 · ${om[1].intensity}`));
    assert.doesNotMatch(cycleSecs(doc)[0].textContent, new RegExp(`${om[0].name} · 第`));
    ui.destroy();
});

test('aboProfileOf: normalized copy per role; Beta has no stages', () => {
    const p = aboProfileOf({ kind: 'abo' }, 'alpha');
    assert.equal(p.stages[0].name, ABO_PRESETS.alpha.stages[0].name);
    assert.equal(p.length, 180);
    assert.equal(p.anchorDate, null);
    assert.deepEqual(aboProfileOf({ kind: 'abo' }, 'beta').stages, []);
    assert.equal(aboProfileOf({}, 'custom'), null);
});

// ---------- 月历 ----------
test('calendar: first ABO stage marked with its own class; a shared period day carries both marks', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('calendar');
    await settle();
    for (const d of ['2025-03-09', '2025-03-13']) assert.ok(hasCls(cell(doc, d), 'rc-abo'), d);
    assert.ok(!hasCls(cell(doc, '2025-03-14'), 'rc-abo'));
    assert.ok(!ovOf(doc).findAll(n => hasCls(n, 'rc-cell') && (hasCls(n, 'rc-period') || hasCls(n, 'rc-special'))).length, 'no period or custom marks');
    const legend = ovOf(doc).findAll(n => hasCls(n, 'rc-legend'))[0];
    assert.match(legend.textContent, new RegExp(ABO_PRESETS.omega.stages[0].name));
    assert.doesNotMatch(legend.textContent, /经期/);
    api.raw.user.cycle.abo.withPeriod = true;
    ui.refresh();
    await settle();
    const both = cell(doc, '2025-03-09');
    assert.ok(hasCls(both, 'rc-abo') && hasCls(both, 'rc-period'), 'same day keeps both');
    assert.ok(hasCls(cell(doc, '2025-03-08'), 'rc-period') && !hasCls(cell(doc, '2025-03-08'), 'rc-abo'));
    assert.ok(hasCls(cell(doc, '2025-03-13'), 'rc-abo') && !hasCls(cell(doc, '2025-03-13'), 'rc-period'));
    assert.match(ovOf(doc).findAll(n => hasCls(n, 'rc-legend'))[0].textContent, /经期/);
    assert.match(barText(doc), /第2天 · 经期第3天/);
    ui.destroy();
});

test('calendar: two archives never mix ABO and regular marks', async () => {
    const { doc, ui } = setup(s => { omega(s); s.character.cycle.enabled = true; s.character.cycle.anchorDate = '2025-03-01'; });
    ui.open('calendar');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-09'), 'rc-abo'));
    assert.ok(!hasCls(cell(doc, '2025-03-02'), 'rc-period'));
    ovOf(doc).findAll(n => hasCls(n, 'rc-lg-owner'))[0].dispatch('click');
    await settle();
    assert.ok(hasCls(cell(doc, '2025-03-02'), 'rc-period'));
    assert.ok(!ovOf(doc).findAll(n => hasCls(n, 'rc-cell') && hasCls(n, 'rc-abo')).length);
    ui.destroy();
});

// ---------- 会发给角色 ----------
test('preview: ABO stage, intensity and identity per archive; a 不告诉 archive is not listed', async () => {
    const { doc, ui } = setup(s => {
        omega(s);
        Object.assign(s.user.cycle.abo, { scent: '雪松', mark: 'temporary' });
        s.character.cycle.enabled = true; s.character.cycle.kind = 'abo'; s.character.cycle.abo = { scent: '琥珀' };
    });
    ui.open('settings');
    await settle();
    const first = ABO_PRESETS.omega.stages[0];
    let secs = cycleSecs(doc);
    assert.deepEqual(secs.map(n => n.attributes['data-owner']), ['user', 'character']);
    assert.match(secs[0].textContent, new RegExp(`小雪：${first.name} · 第2天 · ${first.intensity}`));
    const ids = profSec(doc, 'abo');
    assert.equal(ids.length, 2);
    assert.match(ids[0].textContent, /Omega · 信息素 雪松 · 临时标记/);
    assert.match(ids[1].textContent, /Alpha · 信息素 琥珀/);
    assert.doesNotMatch(ids[1].textContent, /标记/);
    ui.destroy();
    const b = setup(s => {
        omega(s);
        s.character.cycle.enabled = true; s.character.cycle.kind = 'abo'; s.character.cycle.mode = 'player'; s.character.cycle.abo = { scent: '琥珀' };
    });
    b.ui.open('settings');
    await settle();
    secs = cycleSecs(b.doc);
    assert.deepEqual(secs.map(n => n.attributes['data-owner']), ['user']);
    assert.doesNotMatch(b.doc.body.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /Alpha|琥珀|阿岚/);
    b.ui.destroy();
});

test('preview: suppressed ABO says so instead of the stage; menstruation listed separately', async () => {
    const { doc, ui } = setup(s => {
        omega(s);
        Object.assign(s.user.cycle.abo, { suppressant: { date: '2025-03-10', days: 2 }, withPeriod: true });
    });
    ui.open('settings');
    await settle();
    const send = doc.body.findAll(n => hasCls(n, 'rc-sendview'))[0];
    assert.match(cycleSecs(doc)[0].textContent, /抑制剂生效/);
    assert.doesNotMatch(cycleSecs(doc)[0].textContent, new RegExp(ABO_PRESETS.omega.stages[0].name));
    assert.match(profSec(doc, 'menstrual-cycle')[0].textContent, /月经.*经期 · 第3天/);
    assert.ok(send);
    ui.destroy();
});

// ---------- 孕期优先 ----------
test('pregnancy comes first on ABO: pregnancy page, bar and calendar; identity record kept', async () => {
    const { doc, api, ui } = setup(s => {
        omega(s);
        s.user.cycle.abo.scent = '雪松';
        s.user.cycle.pregnancy = { enabled: true, mode: 'fixed', probability: 0.2, conceivedDate: '2025-02-01' };
    });
    ui.open('cycle');
    const ov = ovOf(doc);
    assert.ok(ov.findAll(n => hasCls(n, 'rc-preg-sum')).length, 'pregnancy page');
    assert.equal(byAria(ov, '身份'), undefined);
    assert.equal(sumOf(doc), undefined);
    assert.match(barText(doc), /孕/);
    assert.doesNotMatch(barText(doc), new RegExp(ABO_PRESETS.omega.stages[0].name));
    ui.open('calendar');
    await settle();
    assert.ok(!ovOf(doc).findAll(n => hasCls(n, 'rc-cell') && (hasCls(n, 'rc-abo') || hasCls(n, 'rc-abopred'))).length);
    assert.equal(api.raw.user.cycle.abo.scent, '雪松');
    assert.deepEqual(writes(api), []);
    ui.destroy();
});

test('preview: pregnancy without a story date (lastKnown) lists 已怀孕 plus the sent ABO identity, no stale age or stage', async () => {
    const { doc, ui } = setup(s => {
        omega(s);
        Object.assign(s.user.cycle.abo, { scent: '雪松', mark: 'temporary' });
        s.storyDate = null;
        s.user.cycle.pregnancy = { enabled: true, mode: 'fixed', probability: 0.2, conceivedDate: null,
            registration: { date: '2025-02-01', days: 56, ageKind: 'exact' } };
    });
    ui.open('settings');
    await settle();
    const secs = cycleSecs(doc);
    assert.equal(secs.length, 1);
    assert.equal(secs[0].findAll(n => hasCls(n, 'rc-profile-line'))[0].textContent, '小雪：已怀孕');
    const ids = profSec(doc, 'abo');
    assert.equal(ids.length, 1);
    assert.equal(ids[0].findAll(n => hasCls(n, 'rc-profile-line'))[0].textContent, 'Omega · 信息素 雪松 · 临时标记');
    const send = doc.body.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent;
    assert.doesNotMatch(send, /\d+\s*周|\d+\s*个半?月|半个月|孕早期|孕中期|孕晚期|发情期/);
    for (const k of ['state', 'baby']) assert.equal(profSec(doc, k).length, 0, k + ' not listed');
    ui.destroy();
});

test('ABO pregnancy card: opt-in with a fixed probability only', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    const sw = switchInput(ovOf(doc), '允许怀孕情节');
    assert.equal(sw.checked, false);
    await checkOn(sw, true);
    assert.equal(writes(api).at(-1)[2].pregnancy.enabled, true);
    assert.match(ovOf(doc).findAll(n => hasCls(n, 'rc-preg-now'))[0].textContent, /固定/);
    assert.equal(byAria(ovOf(doc), '判定方式'), undefined);
    assert.ok(byText(ovOf(doc), '验孕棒'));
    ui.destroy();
});

// ---------- 双档隔离 ----------
test('dual isolation: a write before switching lands on the old archive; drafts and stale controls never cross over', async () => {
    const { doc, api, ui } = setup(s => { omega(s); s.character.cycle.enabled = true; s.character.cycle.kind = 'abo'; });
    ui.open('cycle');
    const userScent = byAria(ovOf(doc), '信息素');
    userScent.value = '雪松'; userScent.dispatch('change');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle' || c[0] === 'selectCycleOwner'),
        [['updateCycle', 'user', { abo: { scent: '雪松' } }], ['selectCycleOwner', 'character']]);
    assert.equal(api.raw.character.cycle.abo, undefined, 'character untouched');
    assert.equal(picked(ovOf(doc), '身份'), 'Alpha');
    assert.equal(byAria(ovOf(doc), '信息素').value, '');
    // 角色页留一份“距下次”草稿，切回玩家后丢弃
    byAria(ovOf(doc), `${ABO_PRESETS.alpha.stages[0].name}开始`).dispatch('click');
    typeIn(byAria(ovOf(doc), '距下次天数'), '4');
    typeIn(byAria(ovOf(doc), '抑制剂天数'), '5');
    assert.equal(ui.hasUnsavedWork(), true);
    const charMark = byText(byAria(ovOf(doc), '标记'), '永久');
    ownerBtn(doc, 'user').dispatch('click');
    await settle();
    assert.equal(ui.hasUnsavedWork(), false);
    assert.equal(byAria(ovOf(doc), '距下次天数'), undefined);
    assert.equal(byAria(ovOf(doc), '抑制剂天数').value, '1', 'suppressant days draft not carried over');
    // 角色页的旧按钮晚到：按旧作用域判定，不写进玩家档案
    const n = cycleWrites(api).length;
    charMark.dispatch('click');
    await settle();
    assert.equal(cycleWrites(api).length, n);
    assert.match(ovOf(doc).textContent, /档案已切换，这次修改没有保存/);
    assert.equal(api.raw.user.cycle.abo.mark, undefined);
    ui.destroy();
});


// ---------- 排卵日固定标出（不再有“显示排卵日”开关） ----------
const legendText = doc => ovOf(doc).findAll(n => hasCls(n, 'rc-legend'))[0]?.textContent || '';
const ovuCells = doc => ovOf(doc).findAll(n => hasCls(n, 'rc-cell') && hasCls(n, 'rc-ovu')).map(n => n.attributes['aria-label']);

test('ovulation: regular cycle always marks the ovulation day with a legend, even for an old save with the switch off; no switch on the page', async () => {
    const { doc, api, ui } = setup(s => { s.user.cycle.ovulationEnabled = false; });
    const ovu = api.getState().cycleInfo.ovulationDate;
    assert.ok(ovu, 'host computed an ovulation day');
    ui.open('cycle');
    assert.equal(switchInput(ovOf(doc), '显示排卵日'), undefined, 'switch removed');
    assert.doesNotMatch(ovOf(doc).textContent, /显示排卵日/);
    assert.ok(byAria(ovOf(doc), '浴血奋战'), 'period preference kept');
    assert.ok(byAria(ovOf(doc), '规律'));
    ui.open('calendar');
    await settle();
    assert.ok(ovuCells(doc).includes(ovu), 'ovulation day marked');
    assert.match(legendText(doc), /排卵/);
    assert.deepEqual(writes(api), [], 'nothing written to turn it on');
    ui.destroy();
    for (const v of [true, undefined]) {
        const b = setup(s => { s.user.cycle.ovulationEnabled = v; });
        b.ui.open('calendar');
        await settle();
        assert.ok(ovuCells(b.doc).includes(ovu), `ovulationEnabled=${v}`);
        b.ui.destroy();
    }
});

test('ovulation: ABO with menstruation marks it with the regular part; pure ABO, custom and pregnancy add no ovulation mark', async () => {
    const a = setup(s => { omega(s); s.user.cycle.abo.withPeriod = true; s.user.cycle.ovulationEnabled = false; });
    const ovu = a.api.getState().cycleInfo.menstrual?.ovulationDate;
    assert.ok(ovu);
    a.ui.open('cycle');
    assert.equal(switchInput(ovOf(a.doc), '显示排卵日'), undefined);
    a.ui.open('calendar');
    await settle();
    assert.ok(ovuCells(a.doc).includes(ovu));
    assert.match(legendText(a.doc), /排卵/);
    a.ui.destroy();
    for (const [name, mut] of [
        ['pure ABO', s => { omega(s); s.user.cycle.ovulationEnabled = true; }],
        ['custom', s => { s.user.cycle.kind = 'custom'; s.user.cycle.ovulationEnabled = true; }],
        ['pregnancy', s => { s.user.cycle.ovulationEnabled = true; s.user.cycle.pregnancy = { enabled: true, mode: 'fixed', probability: 0.2, conceivedDate: '2025-02-01' }; }],
    ]) {
        const b = setup(mut);
        b.ui.open('calendar');
        await settle();
        assert.deepEqual(ovuCells(b.doc), [], name + ': no ovulation mark');
        assert.doesNotMatch(legendText(b.doc), /排卵/, name + ': no ovulation legend');
        b.ui.destroy();
    }
});

// ---------- 方形分段选择：即时反馈、少读宿主、少重绘 ----------
// 记 getState 次数；重绘次数以周期页每次重建都会读的提示词视图次数为准
function countHost(api) {
    const real = api.getState;
    const n = { get: 0 };
    api.getState = () => { n.get++; return real(); };
    const pv = () => api.calls.filter(c => c[0] === 'getPromptView').length;
    return { n, pv };
}
// 一次完整重绘会读几次提示词视图（宿主推送算好的状态，不再 getState）
function perRender(api, ui, h) {
    const s = api.getState(), g = h.n.get, p = h.pv();
    ui.refresh(s);
    assert.equal(h.n.get, g, 'refresh(state) reuses the pushed state');
    const k = h.pv() - p;
    assert.ok(k > 0, 'render reads the prompt view');
    return k;
}

test('segmented pick: the tapped option is marked at once; one host read and one render per pick', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    const h = countHost(api), k = perRender(api, ui, h);
    const g0 = h.n.get, p0 = h.pv();
    const alpha = byText(byAria(ovOf(doc), '身份'), 'Alpha');
    alpha.dispatch('click');
    // 写入尚未结束：原地已标出选中
    assert.equal(alpha.getAttribute('aria-checked'), 'true');
    assert.ok(hasCls(alpha, 'rc-on'));
    assert.equal(byText(byAria(ovOf(doc), '身份'), 'Omega').getAttribute('aria-checked'), 'false');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'user', { abo: { role: 'alpha' } }]);
    assert.equal(picked(ovOf(doc), '身份'), 'Alpha');
    assert.equal(h.n.get - g0, 1, 'only the host push reads state; no extra getState after the write');
    assert.equal(h.pv() - p0, k, 'rendered once');
    // 标记、怎么告诉角色同样一次
    for (const [label, text] of [['标记', '临时'], ['怎么告诉角色', '主动关心']]) {
        const g1 = h.n.get, p1 = h.pv();
        byText(byAria(ovOf(doc), label), text).dispatch('click');
        await settle();
        assert.equal(picked(ovOf(doc), label), text);
        assert.equal(h.n.get - g1, 1, label + ': one host read');
        assert.equal(h.pv() - p1, k, label + ': one render');
    }
    assert.deepEqual(writes(api).slice(-2).map(c => c[2]), [{ abo: { mark: 'temporary' } }, { mode: 'care' }]);
    // 点已选中的一项：不写入、不重绘
    const n = writes(api).length, p2 = h.pv();
    byText(byAria(ovOf(doc), '标记'), '临时').dispatch('click');
    await settle();
    assert.equal(writes(api).length, n);
    assert.equal(h.pv(), p2);
    ui.destroy();
});

test('segmented pick: a host push with the computed state is reused without getState; old no-argument refresh still reads', async () => {
    const { doc, api, ui } = setup();
    ui.open('cycle');
    const h = countHost(api);
    // 宿主 publishState(s) → view.refresh(s)
    const real = api.updateCycle;
    api.updateCycle = async p => {
        api.calls.push(['updateCycle', 'user', structuredClone(p)]);
        mergeInto(api, p);
        ui.refresh(api.getState());
    };
    const g0 = h.n.get;
    byText(byAria(ovOf(doc), '规律'), '偶有波动').dispatch('click');
    await settle();
    assert.equal(api.raw.user.cycle.regularity, 'occasional');
    assert.equal(picked(ovOf(doc), '规律'), '偶有波动');
    assert.equal(h.n.get - g0, 1, 'only the host computed the state');
    const g2 = h.n.get;
    const pref = byAria(ovOf(doc), '浴血奋战');
    pref.checked = true; pref.dispatch('change');
    await settle();
    assert.equal(h.n.get - g2, 1, 'period preference switch: one host read');
    assert.equal(api.raw.user.cycle.periodPreference, 'allow');
    assert.equal(byAria(ovOf(doc), '浴血奋战').checked, true);
    api.updateCycle = real;
    const g1 = h.n.get;
    ui.refresh();
    assert.equal(h.n.get - g1, 1, 'no-argument refresh reads once');
    ui.destroy();
});
// 只改普通字段的写入（供上面的假宿主用）
function mergeInto(api, p) { Object.assign(api.raw.user.cycle, structuredClone(p)); }

test('segmented pick: quick taps keep the last choice, including going back to the original; one render at the end', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    const h = countHost(api), k = perRender(api, ui, h);
    const p0 = h.pv();
    const grp = byAria(ovOf(doc), '身份');
    byText(grp, 'Alpha').dispatch('click');
    byText(grp, 'Beta').dispatch('click');
    byText(grp, 'Omega').dispatch('click');        // 改回原值也要写
    assert.equal(byText(grp, 'Omega').getAttribute('aria-checked'), 'true');
    await settle();
    assert.deepEqual(cycleWrites(api).map(c => c[2]), [{ abo: { role: 'alpha' } }, { abo: { role: 'beta' } }, { abo: { role: 'omega' } }]);
    assert.equal(api.raw.user.cycle.abo.role, 'omega');
    assert.equal(picked(ovOf(doc), '身份'), 'Omega');
    assert.equal(h.pv() - p0, k, 'intermediate states not rendered');
    ui.destroy();
});

test('segmented pick: a rejected or failed write puts the real selection back', async () => {
    const { doc, api, ui } = setup(omega);
    ui.open('cycle');
    api.updateCycle = async () => { throw new Error('保存失败'); };
    byText(byAria(ovOf(doc), '标记'), '永久').dispatch('click');
    assert.equal(picked(ovOf(doc), '标记'), '永久', 'optimistic');
    await settle();
    assert.equal(picked(ovOf(doc), '标记'), '无', 'restored from host state');
    assert.match(ovOf(doc).textContent, /出错了：保存失败/);
    ui.destroy();
});

test('owner switch: marked at once, one host read and one render; the other archive stays editable', async () => {
    const { doc, api, ui } = setup(s => { omega(s); s.character.cycle.enabled = true; s.character.cycle.kind = 'abo'; });
    ui.open('cycle');
    const h = countHost(api), k = perRender(api, ui, h);
    const g0 = h.n.get, p0 = h.pv();
    const b = ownerBtn(doc, 'character');
    b.dispatch('click');
    assert.equal(b.getAttribute('aria-checked'), 'true');
    assert.equal(ownerBtn(doc, 'user').getAttribute('aria-checked'), 'false');
    await settle();
    assert.equal(h.n.get - g0, 1);
    assert.equal(h.pv() - p0, k);
    assert.equal(picked(ovOf(doc), '身份'), 'Alpha');
    assertFlatStages(doc, 'alpha');
    byText(byAria(ovOf(doc), '标记'), '临时').dispatch('click');
    await settle();
    assert.deepEqual(writes(api).at(-1), ['updateCycle', 'character', { abo: { mark: 'temporary' } }]);
    ui.destroy();
});

// ---------- 常规、进阶与 ABO：周期页顶部同一组平级单选 ----------
const modeSw = (doc, text) => switchInput(ovOf(doc).findAll(n => hasCls(n, 'rc-control'))[0], text);
const pickMode = async (doc, t) => { byText(byAria(ovOf(doc), '周期模式'), t).dispatch('click'); await settle(); };
test('cycle page: 常规｜进阶｜ABO are one radio group at the top; each pick is one atomic updateSettings; settings has no mode switches', async () => {
    const { doc, api, ui } = setup(s => { s.settings.advancedMode = false; });
    ui.open('settings');
    await settle();
    assert.equal(modeSw(doc, '进阶模式'), undefined, 'no 进阶 switch in settings');
    assert.equal(modeSw(doc, 'ABO 模式'), undefined, 'no ABO switch in settings');
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-cycle-row')).length, 0, 'no mixed 3-column row');
    ui.open('cycle');
    await settle();
    const card = ovOf(doc).findAll(n => hasCls(n, 'rc-cycle-mode'))[0];
    assert.ok(card, 'mode card');
    assert.equal(ovOf(doc).findAll(n => hasCls(n, 'rc-card'))[0], card, 'mode card first on the cycle page');
    assert.equal(card.closest('rc-fold'), null, 'not folded');
    assert.deepEqual(segBtns(ovOf(doc), '周期模式'), ['常规', '进阶', 'ABO']);
    assert.equal(picked(ovOf(doc), '周期模式'), '常规', 'both off: regular');
    const steps = [
        ['ABO', { aboMode: true, advancedMode: false }],
        ['进阶', { advancedMode: true, aboMode: false }],
        ['ABO', { aboMode: true, advancedMode: false }],
        ['常规', { aboMode: false }],
        ['进阶', { advancedMode: true }],
        ['常规', { advancedMode: false }],
    ];
    for (const [t, patch] of steps) {
        const n = writes(api).length;
        await pickMode(doc, t);
        assert.deepEqual(writes(api).slice(n), [['updateSettings', patch]], `→ ${t}`);
        assert.equal(picked(ovOf(doc), '周期模式'), t, `→ ${t}: marked`);
    }
    // 再点当前项不写
    const n = writes(api).length;
    await pickMode(doc, '常规');
    assert.equal(writes(api).length, n, 'same mode writes nothing');
    assert.equal(cycleWrites(api).length, 0, 'switching modes never writes a cycle');
    ui.destroy();
});

test('ABO mode alone: cycle page goes straight to ABO with no kind row; player/character picker, character off by default', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.advancedMode = false; s.settings.aboMode = true;
        s.user.cycle.abo = { profiles: { omega: { anchorDate: '2025-03-09' } } };
    });
    ui.open('cycle');
    let ov = ovOf(doc);
    assert.equal(byAria(ov, '周期类型'), undefined, 'no type choice in ABO mode');
    assert.deepEqual(segBtns(ov, '身份'), ['Omega', 'Alpha', 'Beta']);
    assert.equal(picked(ov, '身份'), 'Omega');
    assert.equal(sumOf(doc).attributes['data-role'], 'omega');
    assert.match(barText(doc), new RegExp(ABO_PRESETS.omega.stages[0].name));
    for (const a of ['上次经期开始', '规律', '浴血奋战']) assert.equal(byAria(ov, a), undefined, a + ' hidden');
    assert.ok(ownerBtn(doc, 'user') && ownerBtn(doc, 'character'), 'player and character picker');
    assert.equal(ownerBtn(doc, 'character').attributes['aria-label'], '阿岚（未开启）', 'character off by default');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    assert.equal(api.calls.filter(c => c[0] === 'selectCycleOwner').at(-1)[1], 'character');
    assert.equal(byAria(ovOf(doc), '身份'), undefined, 'off archive: only picker and switch');
    await checkOn(switchInput(ovOf(doc), '阿岚的周期'), true);
    assert.deepEqual(cycleWrites(api).at(-1), ['updateCycle', 'character', { enabled: true }]);
    ov = ovOf(doc);
    assert.equal(byAria(ov, '周期类型'), undefined);
    assert.equal(picked(ov, '身份'), 'Alpha', 'character defaults to Alpha');
    assert.ok(writes(api).every(c => c[0] !== 'updateSettings' && !('kind' in c[2])), 'never writes kind or settings');
    ui.open('settings');
    await settle();
    assert.match(ovOf(doc).findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /Omega/, 'preview lists the ABO identity actually sent');
    assert.equal(ovOf(doc).findAll(n => n.attributes['data-go'] === 'cycle')[0].attributes['aria-label'], '周期：阿岚 · ABO', 'shortcut names the mode');
    ui.open('cycle');
    await settle();
    assert.equal(picked(ovOf(doc), '周期模式'), 'ABO');
    assert.match(ovOf(doc).findAll(n => hasCls(n, 'rc-cycle-mode'))[0].textContent, /ABO：玩家和当前角色各自选身份/);
    ui.destroy();
});

test('ABO mode in a group chat / no card: player-only ABO page, no picker', () => {
    const { doc, api, ui } = setup(s => { s.settings.advancedMode = false; s.settings.aboMode = true; s.character.available = false; });
    ui.open('cycle');
    assert.equal(byAria(ovOf(doc), '编辑谁的周期'), undefined);
    assert.equal(picked(ovOf(doc), '身份'), 'Omega');
    assert.deepEqual(writes(api), []);
    ui.destroy();
});

test('new advanced mode (aboMode:false): kind row is 常规｜自定义 only; a leftover ABO kind shows the regular page', () => {
    const { doc, api, ui } = setup(s => { omega(s); s.settings.aboMode = false; });
    ui.open('cycle');
    const ov = ovOf(doc);
    assert.deepEqual(segBtns(ov, '周期类型'), ['常规', '自定义']);
    assert.equal(byAria(ov, '身份'), undefined);
    assert.ok(byAria(ov, '上次经期开始'));
    assert.ok(ownerBtn(doc, 'character'), 'character archive still offered');
    assert.deepEqual(writes(api), []);
    ui.destroy();
});

test('mode switch drops a queued cycle write bound to the old mode', async () => {
    const { doc, api, ui } = setup(s => { omega(s); });
    ui.open('cycle');
    // 旧版混合进阶里的 ABO 页：在宿主写入前切到 ABO 模式，排队中的修改不落到新模式
    const scent = ovOf(doc).findAll(n => hasCls(n, 'rc-abo-scent'))[0];
    let release;
    const orig = api.updateSettings;
    api.updateSettings = p => new Promise(r => { release = () => r(orig(p)); });
    byText(byAria(ovOf(doc), '周期模式'), 'ABO').dispatch('click');
    change(scent, '雪松');
    await tick();
    release();
    await settle();
    assert.deepEqual(writes(api).filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { aboMode: true, advancedMode: false }]);
    assert.equal(cycleWrites(api).length, 0, 'stale write not saved');
    ui.destroy();
});


test('settings shortcut: the cycle button names the mode and the archive being edited, and opens that same ABO page', async () => {
    const { doc, api, ui } = setup(s => { s.settings.advancedMode = false; s.settings.aboMode = true; });
    ui.open('settings');
    await settle();
    const go = () => ovOf(doc).findAll(n => n.attributes['data-go'] === 'cycle')[0];
    assert.equal(go().attributes['aria-label'], '周期：小雪 · ABO');
    go().dispatch('click');
    await settle();
    await pickMode(doc, '进阶');
    byAria(ovOf(doc), '返回设置').dispatch('click');
    await settle();
    assert.equal(go().attributes['aria-label'], '周期：小雪 · 进阶 · 常规');
    go().dispatch('click');
    await settle();
    await pickMode(doc, 'ABO');
    assert.equal(picked(ovOf(doc), '身份'), 'Omega', 'the ABO editor itself');
    assert.ok(byAria(ovOf(doc), '返回设置'), 'back link kept after a mode pick');
    ownerBtn(doc, 'character').dispatch('click');
    await settle();
    byAria(ovOf(doc), '返回设置').dispatch('click');
    await settle();
    assert.equal(go().attributes['aria-label'], '周期：阿岚 · 未开启', 'an off archive says so');
    assert.deepEqual(cycleWrites(api), [], 'shortcuts never write');
    ui.destroy();
});
