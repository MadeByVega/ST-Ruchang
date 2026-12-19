import '../scripts/require-test-launcher.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountUI, describeEvent, monthGrid, addDays, diffDays, toDays, resolveAnchor, defaultStoryYear, notifyUpdate, UPDATE_HINTS } from '../ui.js';
import { getPromptView, buildInjection, getCycleInfo } from '../cycle.js';
import { getDatePromptView } from '../date-prompt.js';

// ---------- 最小假 DOM ----------
class Node {
    constructor(tag, doc) {
        this.tagName = tag.toUpperCase();
        // Node's assertion formatter ignores custom inspect hooks and traverses deeply.
        // Keep DOM graph links out of diagnostics while retaining normal access and identity.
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
    scrollIntoView(opts) { this.ownerDocument.scrolls.push([this, opts]); }
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter(x => x !== f); }
    // 模拟浏览器事件顺序：document 捕获 → 目标到根冒泡 → document 冒泡；支持 stopPropagation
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
    delete globalThis.SillyTavern; // 默认没有酒馆原生 Popup，需要时由 installNativePopup 安装
    const doc = { listeners: {}, scrolls: [] };
    doc.createElement = t => new Node(t, doc);
    doc.createTextNode = t => new TextNode(t, doc);
    doc.documentElement = new Node('html', doc);
    doc.body = doc.documentElement.appendChild(new Node('body', doc));
    doc.getElementById = id => doc.documentElement.findAll(n => n.id === id)[0] || null;
    doc.addEventListener = (t, f, capture = false) => (doc.listeners[t] ||= []).push({ f, capture: !!capture });
    doc.removeEventListener = (t, f, capture = false) => { doc.listeners[t] = (doc.listeners[t] || []).filter(x => x.f !== f || x.capture !== !!capture); };
    doc.fire = (t, ev) => { for (const l of [...(doc.listeners[t] || [])]) l.f({ target: doc.body, preventDefault() {}, stopPropagation() {}, ...ev }); };
    const mk = (parent, id) => { const n = doc.createElement('div'); n.setAttribute('id', id); parent.appendChild(n); return n; };
    const sheld = mk(doc.body, 'sheld');
    const chat = mk(sheld, 'chat');
    const form = mk(sheld, 'form_sheld');
    mk(form, 'send_form');
    mk(doc.body, 'extensionsMenu');
    mk(doc.body, 'extensions_settings2');
    return { doc, chat, form };
}

// ---------- 假 api ----------
function defaultState() {
    return {
        settings: { enabled: true, timeEnabled: true, calendarEnabled: true, cycleEnabled: true, barEnabled: true, remindersEnabled: true, injectEnabled: true, smartEnabled: false, smartProfileId: '', personaSharing: false, onboardingDone: false, anniversaries: { enabled: true, mode: 'notice', customInstruction: '' } },
        storyDate: '2025-03-10',
        events: [{ id: 'a1', title: '初遇', date: '2025-01-01', type: 'first_meet', source: 'auto' }],
        cycle: { seed: 's', enabled: true, mode: 'notice', customInstruction: '', anchorDate: '2025-03-08', length: 28, periodLength: 5, regularity: 'regular', ovulationEnabled: false, phaseNames: {}, phaseDescriptions: {}, reactions: [], pregnancy: { enabled: false, probability: 0, conceivedDate: null } },
    };
}
function makeApi(initial = defaultState()) {
    const st = structuredClone(initial);
    const calls = [];
    let ui;
    const after = () => ui?.refresh();
    const api = {
        calls,
        raw: st,
        getState: () => ({
            ...structuredClone(st),
            cycleInfo: st.settings.cycleEnabled ? { date: st.storyDate, day: 3, length: 28, phase: 'period', phaseName: '经期', description: '<b>x</b>', periodStart: '2025-03-08', ovulationDate: '2025-03-22', reactions: ['腹痛'], pregnancy: st.cycle.pregnancy?.enabled && st.cycle.pregnancy.conceivedDate ? { weeks: 3, days: 2, dueDate: '2025-11-22' } : null } : null,
            preview: [getDatePromptView(st, st.settings.dateMode || 'notice').actual, buildInjection(st)].filter(Boolean).join('\n'),
        }),
        updateSettings: async p => { calls.push(['updateSettings', p]); Object.assign(st.settings, p); after(); },
        setStoryDate: async d => { calls.push(['setStoryDate', d]); st.storyDate = d; st.dateMode = d ? 'manual' : 'auto'; after(); },
        // 与宿主一致：手动锁定当前剧情日；自动交还识别
        setDateMode: async m => { calls.push(['setDateMode', m]); st.dateMode = m; after(); },
        saveEvent: async e => { calls.push(['saveEvent', e]); const i = st.events.findIndex(x => x.id === e.id); if (i >= 0) st.events[i] = e; else st.events.push(e); after(); },
        deleteEvent: async id => { calls.push(['deleteEvent', id]); st.events = st.events.filter(e => e.id !== id); after(); },
        updateCycle: async p => { calls.push(['updateCycle', p]); Object.assign(st.cycle, p); after(); },
        recognizeOnce: async () => { calls.push(['recognizeOnce']); },
        getConnections: () => [{ id: 'p1', name: '便宜连接' }],
        // 与宿主 index.js 相同的接线：date 走 date-prompt.js，其余走 cycle.js
        getPromptView: (kind, mode) => { const s = structuredClone(st); return kind === 'date' ? getDatePromptView(s, mode) : getPromptView(s, kind, mode); },
        tryPregnancy: async () => { calls.push(['tryPregnancy']); return { eligible: true, conceived: false, reason: 'evaluated' }; },
        bind(u) { ui = u; },
    };
    return api;
}
const tick = () => new Promise(r => setTimeout(r, 0));
// 提示词模板编辑框（不含阶段描述的多行输入）
const promptAreas = root => root.findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] !== '阶段描述');
const byText = (root, text) => root.findAll(n => n.tagName === 'BUTTON' && n.textContent === text)[0];
const hasCls = (n, c) => (' ' + n.className + ' ').includes(' ' + c + ' ');
const overlays = doc => doc.body.children.filter(n => hasCls(n, 'rc-overlay'));
const drawerOf = doc => doc.getElementById('rc_settings');
const slotOf = doc => drawerOf(doc).querySelector('rc-inline');
const obCard = doc => drawerOf(doc).querySelector('rc-ob-slot').querySelector('rc-onboard');
// 紧凑年月日：按组标签找到三格输入，逐格输入（只触发 input，不触发重建）
const ymdGroup = (root, label) => root.findAll(n => n.attributes.role === 'group' && n.attributes['aria-label'] === label)[0];
const ymdVals = (root, label) => ymdGroup(root, label).findAll(n => n.tagName === 'INPUT').map(n => n.value);
function typeYmd(root, label, y, m, d) {
    const g = ymdGroup(root, label);
    assert.ok(g, 'ymd group ' + label);
    for (const [k, v] of [['年', y], ['月', m], ['日', d]]) {
        const n = g.findAll(x => x.tagName === 'INPUT' && x.attributes['aria-label'] === k)[0];
        n.value = String(v); n.dispatch('input');
    }
}
// 真实 DOM 约束：不出现系统日期框、原生下拉或第二张月历
const nativeDate = root => root.findAll(n => n.tagName === 'INPUT' && ['date', 'month', 'datetime-local'].includes(n.attributes.type));
const nativeSelect = root => root.findAll(n => n.tagName === 'SELECT');
const monthGrids = root => root.findAll(n => n.attributes.role === 'grid');

function setup(stateMut) {
    const env = makeDocument();
    globalThis.document = env.doc;
    const s = defaultState();
    stateMut?.(s);
    const api = makeApi(s);
    const ui = mountUI(api);
    api.bind(ui);
    return { ...env, api, ui };
}

// ---------- 纯函数 ----------
test('date helpers are pure and strict', () => {
    assert.equal(addDays('2024-02-28', 1), '2024-02-29');
    assert.equal(addDays('2025-12-31', 1), '2026-01-01');
    assert.equal(diffDays('2025-03-10', '2025-01-01'), 68);
    assert.equal(toDays('2025-02-30'), null);
    assert.equal(toDays(null), null);
    const g = monthGrid('2025-03');
    assert.equal(g.length % 7, 0);
    assert.equal(g.filter(Boolean).length, 31);
    assert.equal(g.indexOf('2025-03-01'), 5); // 2025-03-01 为周六，周一开头
});

test('describeEvent counts days and milestones', () => {
    const e = { title: 'x', date: '2025-01-01', type: 'relationship' };
    assert.match(describeEvent(e, '2025-01-01').text, /今天/);
    const d = describeEvent(e, '2025-04-09'); // 第99天
    assert.equal(d.next.label, '第100天');
    assert.equal(d.next.in, 1);
    const y = describeEvent(e, '2025-12-30');
    assert.equal(y.next.label, '第365天');
    assert.equal(y.next.in, 1);
    assert.match(describeEvent(e, '2026-01-01').text, /今天1周年/);
    assert.equal(describeEvent(e, '2026-01-02').next.label, '第520天');
    assert.equal(describeEvent({ ...e, date: '2025-05-01' }, '2025-04-29').text, '2天后');
    const b = describeEvent({ title: '生日', date: '2000-02-29', type: 'birthday' }, '2025-02-27');
    assert.equal(b.next.in, 1);
    assert.equal(describeEvent(e, null).text, '');
});

// ---------- 挂载与宿主接线 ----------
test('mounts bar before send_form, wand item, settings drawer and onboarding', () => {
    const { doc, form, chat, ui } = setup();
    const bar = form.children[0];
    assert.ok(hasCls(bar, 'rc-bar'), 'bar is first in form_sheld, above input');
    assert.equal(form.children[1].id, 'send_form');
    assert.equal(chat.children.length, 0, 'never writes into chat messages');
    assert.match(bar.textContent, /3月10日/);
    assert.match(bar.textContent, /经期 · 第3天/);
    assert.ok(doc.getElementById('rc_wand'));
    assert.equal(doc.getElementById('rc_wand').parentNode.id, 'extensionsMenu');
    assert.equal(doc.getElementById('rc_settings').parentNode.id, 'extensions_settings2');
    assert.equal(overlays(doc).length, 0, 'onboarding never uses a self-built overlay');
    assert.ok(obCard(doc), 'onboarding is inline in extension settings');
    ui.refresh();
    assert.equal(drawerOf(doc).findAll(n => hasCls(n, 'rc-onboard')).length, 1, 'refresh does not duplicate onboarding');
    assert.equal(overlays(doc).length, 0);
    assert.equal(doc.body.findAll(n => hasCls(n, 'rc-bar')).length, 1, 'refresh does not duplicate bar');
    ui.destroy();
    assert.equal(doc.body.findAll(n => typeof n.className === 'string' && n.className.includes('rc-')).length, 0);
    assert.equal(doc.getElementById('rc_wand'), null);
    assert.equal(doc.getElementById('rc_settings'), null);
});

test('onboarding start saves date and marks done; skip works', async () => {
    const { doc, api } = setup(s => { s.storyDate = null; s.storyYear = '2025'; });
    const ob = obCard(doc);
    assert.equal(nativeDate(ob).length, 0, 'no system date box');
    assert.equal(monthGrids(ob).length, 0, 'no month grid in onboarding');
    assert.deepEqual(ymdVals(ob, '剧情今天'), ['2025', '', ''], 'story year prefilled, never a real date');
    assert.equal(api.calls.length, 0, 'showing the editor never writes');
    typeYmd(ob, '剧情今天', 2025, 6, 1);
    assert.equal(api.calls.length, 0, 'typing only fills the draft');
    assert.ok(obCard(doc) === ob, 'typing does not rebuild the card');
    byText(ob, '直接开始').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls[0], ['updateSettings', { onboardingDone: true, cycleEnabled: true }]);
    assert.deepEqual(api.calls[1], ['setStoryDate', '2025-06-01']);
    assert.equal(obCard(doc), null);
    assert.equal(overlays(doc).length, 0);

    const t2 = setup();
    byText(obCard(t2.doc), '跳过').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls, [['updateSettings', { onboardingDone: true }]]);
    assert.equal(obCard(t2.doc), null);
});

test('onboarding adjust opens settings tab inline', async () => {
    const { doc } = setup();
    byText(obCard(doc), '调整').dispatch('click');
    await tick(); await tick();
    assert.equal(overlays(doc).length, 0);
    assert.equal(obCard(doc), null, 'onboarding gives way to panel');
    assert.equal(slotOf(doc).findAll(n => hasCls(n, 'rc-tab') && hasCls(n, 'rc-on'))[0].textContent, '设置');
});

test('bar hide persists and wand reopens panel', async () => {
    const { doc, form, api } = setup(s => { s.settings.onboardingDone = true; });
    byText(form, '×').dispatch('click');
    await tick();
    assert.deepEqual(api.calls[0], ['updateSettings', { barEnabled: false }]);
    assert.equal(form.children.filter(n => hasCls(n, 'rc-bar')).length, 0);
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(overlays(doc).length, 1);
    assert.match(overlays(doc)[0].textContent, /细栏已隐藏/);
});

test('calendar: calibrate date, auto, add/edit/delete events', async () => {
    const { doc, form, api } = setup(s => { s.settings.onboardingDone = true; });
    byText(form, '3月10日 周一').dispatch('click');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /2025年3月/);
    byText(ov, '+1').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-03-11']);
    ov = overlays(doc)[0];
    const modeSeg = root => root.findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '剧情日期')[0];
    assert.equal(modeSeg(ov).findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '手动', '+1 locks the date (manual)');
    byText(modeSeg(ov), '自动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setDateMode', 'auto']);
    assert.equal(modeSeg(overlays(doc)[0]).findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '自动');

    // 点日历格子 -> 记一笔
    ov = overlays(doc)[0];
    ov.findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    ov = overlays(doc)[0];
    byText(ov, '记一笔').dispatch('click');
    ov = overlays(doc)[0];
    const title = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    title.value = '白色情人节<script>';
    title.dispatch('input');
    byText(ov, '保存').dispatch('click');
    await tick();
    const saved = api.calls.at(-1);
    assert.equal(saved[0], 'saveEvent');
    assert.equal(saved[1].date, '2025-03-14');
    assert.equal(saved[1].source, 'manual');
    assert.equal(saved[1].type, 'anniversary');
    assert.ok(saved[1].id);
    ov = overlays(doc)[0];
    assert.ok(ov.findAll(n => n.tagName === 'SCRIPT').length === 0, 'text never becomes markup');

    // 编辑自动事件 -> 变为 manual，id 保留
    byText(ov, '改').dispatch('click');
    ov = overlays(doc)[0];
    byText(ov, '保存').dispatch('click');
    await tick();
    assert.equal(api.calls.at(-1)[1].id, 'a1');
    assert.equal(api.calls.at(-1)[1].source, 'manual');

    // 删除需二次确认
    ov = overlays(doc)[0];
    byText(ov, '删').dispatch('click');
    assert.notEqual(api.calls.at(-1)[0], 'deleteEvent');
    ov = overlays(doc)[0];
    byText(ov, '确认删').dispatch('click');
    await tick();
    assert.equal(api.calls.at(-1)[0], 'deleteEvent');
});

test('invalid event input is rejected without api call', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    let ov = overlays(doc)[0];
    byText(ov, '＋').dispatch('click');
    ov = overlays(doc)[0];
    byText(ov, '保存').dispatch('click');
    assert.equal(api.calls.length, 0);
    assert.match(overlays(doc)[0].textContent, /请填写名称/);
});

test('cycle tab: basics, reactions, modes, description as text', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /经期/);
    const sum = ov.findAll(n => hasCls(n, 'rc-sum'))[0];
    assert.deepEqual(sum.children.map(n => n.textContent), ['经期', '本次开始 2025-03-08'], 'summary: short phase title and dates only');
    assert.doesNotMatch(sum.textContent, /腹痛|第\s*\d+\s*天|共\s*\d+\s*天|天后/);
    assert.equal(ov.findAll(n => n.tagName === 'B' && n.parentNode && hasCls(n.parentNode, 'rc-desc')).length, 0);
    const len = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '99';
    len.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { length: 90 }]);
    ov = overlays(doc)[0];
    byText(ov, '＋ 反应').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions, [{ name: '', probability: 0.3 }]);
    ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '反应')[0].attributes.placeholder, '反应名称', 'new empty item has a short placeholder');
    const pct = ov.findAll(n => n.attributes['aria-label'] === '概率')[0];
    assert.equal(pct.value, '30', 'host 0..1 shown as percent');
    pct.value = '45';
    pct.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions, [{ name: '', probability: 0.45 }]);
    ov = overlays(doc)[0];
    const phaseName = ov.findAll(n => n.attributes.placeholder === '经期' && n.attributes['aria-label'] === '阶段名称')[0];
    phaseName.value = '小日子';
    phaseName.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { phaseNames: { period: '小日子' } }]);
    ov = overlays(doc)[0];
    byText(ov, '主动关心').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { mode: 'care' }]);
    ov = overlays(doc)[0];
    assert.ok(promptAreas(ov).length === 0);
    byText(ov, '自定义').dispatch('click');
    await tick();
    assert.equal(promptAreas(overlays(doc)[0]).length, 1);
});

test('pregnancy: auto judged by host after enabling; try is preview only; reset', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: false, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.equal(byText(ov, '试算一下'), undefined, 'hidden until enabled');
    assert.doesNotMatch(ov.textContent, /当前概率|细调概率|判定方式|剧情日不叠加/, 'off: only the switch');
    assert.doesNotMatch(ov.textContent, /判定本次是否怀孕|只在你点击判定时|重复判定/);
    const sw = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '允许怀孕情节')[0];
    const cb = sw.findAll(n => n.tagName === 'INPUT')[0];
    cb.checked = true;
    cb.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].pregnancy, { enabled: true, probability: 0.2, conceivedDate: null });
    assert.ok(!api.calls.some(c => c[0] === 'tryPregnancy'), 'enabling does not roll');
    ov = overlays(doc)[0];
    const prob = () => overlays(doc)[0].findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('怀孕概率%'))[0].findAll(n => n.tagName === 'INPUT')[0];
    assert.equal(prob().value, '20');
    assert.match(ov.textContent, /当前概率 20% · 固定/);
    assert.ok(ov.findAll(n => n.tagName === 'SMALL' && n.textContent === '识别到相关情节才判定，同一剧情日不叠加。').length === 1, 'one short rule line');
    assert.equal(ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '试算').length, 0, 'try is not folded');
    byText(ov, '试算一下').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['tryPregnancy']);
    assert.ok(!api.calls.some(c => c[0] === 'updateCycle' && c[1].pregnancy?.conceivedDate), 'preview never writes');
    const result = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-result'))[0];
    assert.equal(result().textContent, '试算：没怀上 · 不写入剧情');
    assert.ok(hasCls(result().parentNode, 'rc-preg-try') && result().parentNode.findAll(n => n.tagName === 'BUTTON')[0].textContent === '试算一下', 'result is on the same line as the button');
    // 更改概率清除试算
    const p = prob(); p.value = '35'; p.dispatch('change');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.probability, 0.35);
    assert.equal(result(), undefined);
    // 试算为“会怀上”时也不显示为已受孕；关闭清除试算
    api.tryPregnancy = async () => { api.calls.push(['tryPregnancy']); return { eligible: true, conceived: true, reason: 'evaluated' }; };
    byText(overlays(doc)[0], '试算一下').dispatch('click');
    await tick();
    ov = overlays(doc)[0];
    assert.equal(result().textContent, '试算：怀上了 · 不写入剧情');
    assert.doesNotMatch(ov.textContent, /受孕 |孕 \d/);
    const cb2 = labelInput(ov, '允许怀孕情节');
    cb2.checked = false; cb2.dispatch('change');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.enabled, false);
    const cb3 = labelInput(overlays(doc)[0], '允许怀孕情节');
    cb3.checked = true; cb3.dispatch('change');
    await tick();
    assert.doesNotMatch(overlays(doc)[0].textContent, /试算：/, 'toggle clears preview');
    // 宿主自动判定受孕后显示孕期，可重置
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /孕 3 周 2 天/);
    assert.match(ov.textContent, /预产期 2025-11-22/);
    assert.equal(byText(ov, '试算一下'), undefined);
    byText(ov, '重置').dispatch('click');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.conceivedDate, null);
    assert.equal(api.calls.at(-1)[1].pregnancy.enabled, true);
});

test('pregnancy probability: missing defaults to 20%, stored 0 kept', async () => {
    const t1 = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, conceivedDate: null }; });
    t1.ui.open('cycle');
    assert.equal(labelInput(overlays(t1.doc)[0], '怀孕概率%').value, '20');
    const t2 = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0, conceivedDate: null }; });
    t2.ui.open('cycle');
    assert.equal(labelInput(overlays(t2.doc)[0], '怀孕概率%').value, '0', 'old 0 preserved');
    const cb = labelInput(overlays(t2.doc)[0], '允许怀孕情节');
    cb.checked = false; cb.dispatch('change');
    await tick();
    assert.equal(t2.api.calls.at(-1)[1].pregnancy.probability, 0, 'toggling does not reset 0 to default');
    const t3 = setup(s => { s.settings.onboardingDone = true; delete s.cycle.pregnancy; });
    t3.ui.open('cycle');
    const cb3 = labelInput(overlays(t3.doc)[0], '允许怀孕情节');
    cb3.checked = true; cb3.dispatch('change');
    await tick();
    assert.equal(t3.api.calls.at(-1)[1].pregnancy.probability, 0.2);
});

test('settings: module toggles, preview, smart needs confirm with cost/scope', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    let ov = overlays(doc)[0];
    const row = (root, kind) => root.findAll(n => n.attributes['data-kind'] === kind)[0];
    assert.equal(row(ov, 'date').textContent, '剧情日准备写入：当前剧情日期：2025-03-10。');
    assert.equal(row(ov, 'cycle').textContent, '周期准备写入：' + api.getPromptView('cycle', 'notice').actual);
    assert.match(row(ov, 'anniversaries').textContent, /^纪念日不写入：今天没有纪念日或里程碑$/);
    for (const t of ['剧情日', '纪念日', '周期', '提醒', '写入提示词', '细栏', '同一玩家人设共享周期']) {
        assert.ok(ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(t)).length, t);
    }
    const inj = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '写入提示词')[0].findAll(n => n.tagName === 'INPUT')[0];
    assert.equal(inj.checked, true);
    inj.checked = false; inj.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { injectEnabled: false }]);
    ov = overlays(doc)[0];
    assert.equal(byText(ov, '识别一次'), undefined, 'smart hidden until enabled');
    const sm = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '允许智能识别')[0].findAll(n => n.tagName === 'INPUT')[0];
    sm.checked = true; sm.dispatch('change');
    await tick();
    ov = overlays(doc)[0];
    const sel = ov.findAll(n => n.tagName === 'SELECT').at(-1);
    assert.deepEqual(sel.children.map(o => o.value), ['', 'p1']);
    byText(ov, '识别一次').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'));
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /酒馆当前模型/);
    assert.match(ov.textContent, /计费/);
    byText(ov, '确认发送').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['recognizeOnce']);
});

test('disabled plugin hides bar; api errors shown, not thrown', async () => {
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.enabled = false; });
    assert.equal(form.children.filter(n => hasCls(n, 'rc-bar')).length, 0);
    assert.equal(overlays(doc).length, 0);
    api.setStoryDate = async () => { throw new Error('boom'); };
    ui.open('calendar');
    byText(overlays(doc)[0], '+1').dispatch('click');
    await tick();
    assert.match(overlays(doc)[0].textContent, /出错了：boom/);
});

test('late host mount points are picked up on refresh; Escape closes', () => {
    const doc = makeDocument().doc;
    globalThis.document = doc;
    doc.getElementById('extensionsMenu').remove();
    const api = makeApi();
    const ui = mountUI(api);
    assert.equal(doc.getElementById('rc_wand'), null);
    const m = doc.createElement('div'); m.setAttribute('id', 'extensionsMenu'); doc.body.appendChild(m);
    ui.refresh();
    assert.equal(doc.getElementById('rc_wand').parentNode, m);
    ui.open('settings');
    assert.equal(overlays(doc).length, 1);
    doc.fire('keydown', { key: 'Escape' });
    assert.equal(overlays(doc).length, 0, 'Escape closes fallback panel');
    assert.ok(byText(obCard(doc), '直接开始'), 'onboarding remains in extension settings while panel closed');
    ui.destroy();
    for (const t of ['keydown', 'click', 'change']) assert.equal((doc.listeners[t] || []).length, 0, t + ' listener removed');
});


test('works with real cycle.js shapes (phase keys, 0..1 probabilities, pregnancy)', async () => {
    const { getCycleInfo, buildInjection, evaluatePregnancy, previewPregnancy } = await import('../cycle.js');
    const env = makeDocument();
    globalThis.document = env.doc;
    const st = defaultState();
    st.settings.onboardingDone = true;
    st.cycle.reactions = [{ name: '困倦', probability: 1 }];
    st.cycle.pregnancy = { enabled: true, probability: 1, conceivedDate: null };
    const api = makeApi(st);
    api.getState = () => {
        const m = structuredClone(api.raw);
        m.cycleInfo = getCycleInfo(m.cycle, m.storyDate);
        m.preview = buildInjection(m);
        return m;
    };
    // 与 index.js 一致：tryPregnancy 只试算；正式判定由宿主在新剧情消息上完成
    api.tryPregnancy = async () => previewPregnancy(api.raw.cycle, () => 0);
    const ui = mountUI(api);
    api.bind(ui);
    const bar = env.form.children[0];
    assert.match(bar.textContent, /经期 · 第3天/);
    assert.ok(hasCls(bar.findAll(n => hasCls(n, 'rc-cycle'))[0], 'rc-period'));
    ui.open('cycle');
    let ov = overlays(env.doc)[0];
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '反应')[0].value, '困倦');
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '概率')[0].value, '100');
    byText(ov, '试算一下').dispatch('click');
    await tick();
    ov = overlays(env.doc)[0];
    assert.match(ov.textContent, /试算：怀上了 · 不写入剧情/);
    assert.equal(api.raw.cycle.pregnancy.conceivedDate, null, 'preview leaves the story untouched');
    assert.doesNotMatch(ov.textContent, /孕 \d+ 周/);
    // 宿主自动判定写入后
    const r = evaluatePregnancy(api.raw.cycle, { date: api.raw.storyDate, id: 'chat:1' });
    assert.equal(r.conceived, true);
    api.raw.cycle.pregnancy.conceivedDate = api.raw.storyDate;
    ui.refresh();
    ov = overlays(env.doc)[0];
    assert.match(ov.textContent, /孕 2 周 0 天/);
    assert.match(ov.textContent, /预产期 2025-12-01/);
    ui.open('settings');
    assert.match(overlays(env.doc)[0].textContent, /虚构孕期：2周0天/, 'preview follows the conceived state');
    ui.destroy();
});

test('onboarding without open chat still finishes and shows host error', async () => {
    const { doc, api } = setup(s => { s.storyDate = null; });
    api.setStoryDate = async () => { throw new Error('请先打开聊天'); };
    const ob = obCard(doc);
    assert.deepEqual(ymdVals(ob, '剧情今天'), ['', '', ''], 'no real-world year');
    typeYmd(ob, '剧情今天', 2025, 6, 1);
    byText(ob, '直接开始').dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.settings.onboardingDone, true);
    assert.equal(overlays(doc).length, 0);
    assert.match(slotOf(doc).textContent, /请先打开聊天/, 'error shown inline where the user clicked');
});

// ---------- 真实入口回归：原生 dialog 顶层、宿主异常诊断、引导冲突、焦点 ----------
// 为假 DOM 补上浏览器行为：dialog.showModal 需已挂载、close 异步派发 close 事件、焦点与 querySelectorAll。
function withDialogs(env) {
    const { doc } = env;
    doc.topLayer = [];
    doc.activeElement = doc.body;
    const proto = Node.prototype;
    proto.contains ??= function (n) { while (n) { if (n === this) return true; n = n.parentNode; } return false; };
    proto.querySelectorAll ??= function (sel) { const tags = sel.split(',').map(s => s.trim().toUpperCase()); return this.findAll(n => tags.includes(n.tagName)); };
    proto.focus ??= function () { this.ownerDocument.activeElement = this; };
    const create = doc.createElement;
    doc.createElement = t => {
        const n = create(t);
        if (n.tagName !== 'DIALOG') return n;
        n.open = false;
        n.showModal = function () {
            if (!doc.documentElement.contains(this)) { const e = new Error('InvalidStateError: not connected'); e.name = 'InvalidStateError'; throw e; }
            if (this.open) { const e = new Error('InvalidStateError: already open'); e.name = 'InvalidStateError'; throw e; }
            this.open = true; doc.topLayer.push(this);
        };
        n.close = function () {
            if (!this.open) return;
            this.open = false; doc.topLayer = doc.topLayer.filter(x => x !== this);
            setTimeout(() => this.dispatch('close'), 0);
        };
        const rm = n.remove;
        n.remove = function () { doc.topLayer = doc.topLayer.filter(x => x !== this); rm.call(this); };
        return n;
    };
    return env;
}
function setupReal(stateMut, apiMut) {
    const env = withDialogs(makeDocument());
    globalThis.document = env.doc;
    const s = defaultState();
    stateMut?.(s);
    const api = makeApi(s);
    apiMut?.(api);
    const ui = mountUI(api);
    api.bind(ui);
    return { ...env, api, ui };
}
const topDialog = doc => doc.topLayer.at(-1) || null;
const isPanel = n => !!n && n.findAll(x => hasCls(x, 'rc-tabs')).length === 1;

test('without native Popup, wand and bar fall back to a top-layer dialog and close it', async () => {
    const { doc, form, ui } = setupReal(s => { s.settings.onboardingDone = true; });
    assert.equal(doc.topLayer.length, 0);
    const entries = [
        ['魔法棒', () => doc.getElementById('rc_wand')],
        ['细栏日期', () => byText(form, '3月10日 周一')],
        ['细栏⋯', () => byText(form, '⋯')],
    ];
    for (const [name, get] of entries) {
        get().dispatch('click');
        const d = topDialog(doc);
        assert.ok(isPanel(d), name + ' opens panel');
        assert.equal(d.tagName, 'DIALOG');
        assert.equal(d.open, true, name + ' uses showModal');
        assert.equal(d.parentNode, doc.body);
        assert.equal(overlays(doc).length, 1);
        byText(d, '×').dispatch('click');
        assert.equal(doc.topLayer.length, 0, name + ' close leaves top layer');
        assert.equal(overlays(doc).length, 0);
        await tick();
    }
    // 点遮罩（dialog 自身）关闭，Esc 触发的 cancel 也关闭
    doc.getElementById('rc_wand').dispatch('click');
    topDialog(doc).dispatch('click');
    assert.equal(overlays(doc).length, 0);
    doc.getElementById('rc_wand').dispatch('click');
    let cancelled = false;
    topDialog(doc).dispatch('cancel', { preventDefault: () => { cancelled = true; } });
    assert.ok(cancelled, 'native cancel is intercepted');
    assert.equal(overlays(doc).length, 0);
    // 宿主刷新不会重复 showModal 或叠加弹层
    doc.getElementById('rc_wand').dispatch('click');
    const d = topDialog(doc);
    ui.refresh(); ui.refresh();
    assert.equal(topDialog(doc), d);
    assert.equal(doc.topLayer.length, 1);
    ui.destroy();
    assert.equal(doc.topLayer.length, 0);
});

test('panel opens without story date or open chat (host no-chat state)', () => {
    const { doc, form } = setupReal(s => {
        s.settings.onboardingDone = true; s.storyDate = null; s.events = []; s.cycle = {};
    }, api => {
        // 与 index.js 未打开聊天时的返回形状一致
        api.getState = () => ({ settings: structuredClone(api.raw.settings), storyDate: null, events: [], cycle: {}, cycleInfo: null, preview: '' });
    });
    byText(form, '设定剧情日').dispatch('click');
    const d = topDialog(doc);
    assert.ok(isPanel(d));
    assert.match(d.textContent, /剧情今天/);
    for (const tab of ['周期', '设置', '日历']) {
        byText(d, tab).dispatch('click');
        assert.equal(topDialog(doc), d, tab + ' keeps same dialog');
        assert.doesNotMatch(d.textContent, /无法显示|失败/, tab);
    }
});

test('native onboarding popup gives way to the panel and returns; Esc only hides it', async () => {
    const env = setupReal();
    const { doc, api } = env;
    const pops = installNativePopup(doc);
    env.ui.refresh();
    assert.equal(pops.length, 1);
    assert.ok(byText(pops[0].dlg, '直接开始'), 'onboarding shown through native Popup');
    assert.equal(doc.topLayer.length, 0, 'no self-built modal');
    doc.getElementById('rc_wand').dispatch('click');
    await tick();
    assert.equal(pops.length, 1, 'onboarding closed, never stacked with panel');
    assert.ok(isPanel(pops[0].dlg));
    byText(pops[0].dlg, '×').dispatch('click');
    await tick();
    assert.equal(pops.length, 1);
    assert.ok(byText(pops[0].dlg, '直接开始'), 'onboarding returns after panel closes');
    pops[0].complete(null); // 用户在酒馆弹窗里按 Esc
    await tick();
    assert.equal(pops.length, 0);
    assert.equal(obCard(doc), null, 'hidden for this session everywhere');
    assert.equal(api.calls.length, 0, 'Esc does not mark onboarding done');
});

test('host getState failure still opens a visible, diagnosable panel', () => {
    const toasts = [];
    globalThis.toastr = { error: (m) => toasts.push(m) };
    try {
        let fail = false;
        const { doc } = setupReal(s => { s.settings.onboardingDone = true; }, api => {
            const base = api.getState;
            api.getState = () => { if (fail) throw new Error('chat_metadata 未就绪'); return base(); };
        });
        fail = true;
        doc.getElementById('rc_wand').dispatch('click');
        const d = topDialog(doc);
        assert.ok(isPanel(d), 'panel opens with last good state');
        assert.match(d.textContent, /读取状态失败：chat_metadata 未就绪/);
        assert.match(d.textContent, /控制台/);
        assert.ok(toasts.some(t => /chat_metadata 未就绪/.test(t)), 'toast shown');
        fail = false;
        byText(d, '设置').dispatch('click');
        assert.doesNotMatch(topDialog(doc).textContent, /读取状态失败/, 'error clears after recovery');
    } finally { delete globalThis.toastr; }
});

test('first getState failure and malformed state still open from real buttons', () => {
    const t1 = setupReal(null, api => { api.getState = () => { throw new Error('宿主未初始化'); }; });
    t1.doc.getElementById('rc_wand').dispatch('click');
    assert.ok(isPanel(topDialog(t1.doc)));
    assert.match(topDialog(t1.doc).textContent, /宿主未初始化/);

    // 剧情日不是字符串会让日历页抛错：面板仍打开、显示原因，其他页可用
    const t2 = setupReal(s => { s.settings.onboardingDone = true; }, api => {
        const base = api.getState;
        api.getState = () => ({ ...base(), storyDate: 20250310 });
    });
    t2.doc.getElementById('rc_wand').dispatch('click');
    const d = topDialog(t2.doc);
    assert.ok(isPanel(d));
    assert.match(d.textContent, /这一页暂时无法显示/);
    assert.match(d.textContent, /渲染日历页失败/);
    byText(d, '设置').dispatch('click');
    assert.match(topDialog(t2.doc).textContent, /启用如常/);
});

test('without showModal falls back to open fixed layer', () => {
    const { doc } = setup(s => { s.settings.onboardingDone = true; });
    doc.getElementById('rc_wand').dispatch('click');
    const d = overlays(doc)[0];
    assert.equal(d.tagName, 'DIALOG');
    assert.equal(d.getAttribute('open'), '');
    assert.ok(hasCls(d, 'rc-fallback'));
});

test('external refresh keeps focus, typed draft and open folds', () => {
    const { doc, ui } = setupReal(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    let d = topDialog(doc);
    byText(d, '＋').dispatch('click');
    const title = d.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    title.focus();
    title.value = '初雪';
    title.dispatch('input');
    const fold = d.findAll(n => n.tagName === 'DETAILS')[0];
    fold.open = true; fold.dispatch('toggle');
    ui.refresh(); // 宿主事件触发的刷新
    assert.equal(topDialog(doc), d, 'same dialog reused');
    const now = doc.activeElement;
    assert.equal(now.tagName, 'INPUT');
    assert.equal(now.attributes.placeholder, '纪念日名称');
    assert.ok(d.contains(now), 'focus stays inside panel');
    assert.equal(now.value, '初雪');
    assert.equal(d.findAll(n => n.tagName === 'DETAILS')[0].getAttribute('open'), '', 'fold stays open');
});

// ---------- 0.1.1 真机回归：扩展设置内嵌、原生 Popup、事件委托 ----------
// 模拟 SillyTavern.getContext().Popup：内容为 HTMLElement，show() 返回关闭时兑现的 Promise，关闭动画异步结束后移除 dlg。
function installNativePopup(doc, { failShow = false } = {}) {
    const open = [];
    class FakePopup {
        constructor(content, type, input, opts) {
            this.content = content; this.type = type; this.opts = opts;
            this.dlg = doc.createElement('dialog');
            this.dlg.className = 'popup';
            this.dlg.appendChild(content);
            FakePopup.created.push(this);
        }
        show() {
            if (failShow) throw new Error('popup_template 缺失');
            doc.body.appendChild(this.dlg);
            open.push(this);
            return new Promise(r => { this.resolve = r; });
        }
        complete(result) {
            if (this.done) return Promise.resolve();
            this.done = true;
            this.dlg.setAttribute('closing', '');
            setTimeout(() => { this.dlg.remove(); open.splice(open.indexOf(this), 1); this.resolve(result); }, 0);
            return Promise.resolve();
        }
        completeCancelled() { return this.complete(null); }
    }
    FakePopup.created = [];
    globalThis.SillyTavern = { getContext: () => ({ Popup: FakePopup, POPUP_TYPE: { TEXT: 1, DISPLAY: 4 } }) };
    open.created = FakePopup.created;
    return open;
}
// 宿主/主题用 cloneNode 或 innerHTML 重建：结构和属性一样，但监听全部丢失
function cloneDeep(n) {
    if (n.tagName === '#TEXT') return n.ownerDocument.createTextNode(n._text);
    const c = n.ownerDocument.createElement(n.tagName.toLowerCase());
    for (const [k, v] of Object.entries(n.attributes)) c.setAttribute(k, v);
    c.className = n.className; c._text = n._text; c.checked = n.checked;
    for (const k of n.childNodes) c.appendChild(cloneDeep(k));
    return c;
}

test('extension settings buttons open the full panel inline, keep button nodes and scroll it into view', async () => {
    const { doc, api } = setupReal(s => { s.settings.onboardingDone = true; });
    const drawer = drawerOf(doc);
    const main = byText(drawer, '打开如常');
    const settingsBtn = byText(drawer, '设置');
    main.focus();
    const ev = main.dispatch('click');
    assert.ok(ev.stopped, 'click is not passed on to theme/host handlers');
    assert.equal(overlays(doc).length, 0, 'no overlay');
    assert.equal(doc.topLayer.length, 0, 'no modal');
    const slot = slotOf(doc);
    assert.ok(isPanel(slot), 'full panel rendered below the drawer buttons');
    assert.equal(slot.parentNode, main.parentNode.parentNode, 'inside the same drawer');
    assert.equal(byText(drawer, '收起如常'), main, 'button node kept, only text changes');
    assert.equal(main.getAttribute('aria-expanded'), 'true');
    assert.equal(doc.activeElement, main, 'focus stays on the button');
    assert.equal(doc.scrolls.at(-1).length, 2, 'scroll record has node and options');
    assert.equal(doc.scrolls.at(-1)[0], slot, 'panel scrolled into view');
    assert.deepEqual(doc.scrolls.at(-1)[1], { block: 'start', inline: 'nearest' }, 'scroll options');
    // 面板里的操作照常工作，抽屉按钮不重建
    byText(slot, '周期').dispatch('click');
    assert.match(slot.textContent, /上次经期开始/);
    settingsBtn.dispatch('click');
    assert.equal(byText(drawer, '收起设置'), settingsBtn);
    assert.equal(slot.findAll(n => hasCls(n, 'rc-tab') && hasCls(n, 'rc-on'))[0].textContent, '设置');
    const inj = slot.findAll(n => n.tagName === 'LABEL' && n.textContent === '写入提示词')[0].findAll(n => n.tagName === 'INPUT')[0];
    inj.checked = false; inj.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { injectEnabled: false }]);
    assert.ok(isPanel(slotOf(doc)), 'stays open after host refresh');
    assert.equal(byText(drawer, '收起如常'), main);
    // 关闭后焦点回到按钮；开关可反复进入
    slot.findAll(n => hasCls(n, 'rc-tab'))[0].focus();
    byText(slot, '×').dispatch('click');
    assert.equal(slot.childNodes.length, 0);
    assert.equal(doc.activeElement, main);
    assert.equal(main.textContent, '打开如常');
    for (let i = 0; i < 3; i++) {
        main.dispatch('click');
        assert.ok(isPanel(slotOf(doc)), 'reopen ' + i);
        main.dispatch('click');
        assert.equal(slotOf(doc).childNodes.length, 0, 'collapse ' + i);
    }
    assert.equal(drawerOf(doc).findAll(n => n.tagName === 'BUTTON' && n.textContent === '打开如常')[0], main);
    // 抽屉开关通过委托写设置
    const en = drawer.querySelector('rc-set-enabled');
    assert.equal(en.checked, true);
    en.checked = false; en.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { enabled: false }]);
    assert.equal(doc.getElementById('rc_settings'), drawer);
});

test('entries survive host DOM clone/replacement and theme handlers that stop propagation', async () => {
    const { doc, ui } = setupReal(s => { s.settings.onboardingDone = true; });
    const host = doc.getElementById('extensions_settings2');
    // 主题在祖先上拦截冒泡并把页面滚回顶部
    let hijacked = 0;
    host.addEventListener('click', e => { hijacked++; e.stopPropagation(); });
    // 宿主把抽屉替换成无监听的克隆
    const clone = cloneDeep(drawerOf(doc));
    host.replaceChildren(clone);
    byText(clone, '打开如常').dispatch('click');
    assert.equal(hijacked, 0, 'delegated in capture phase before theme handler');
    assert.ok(isPanel(clone.querySelector('rc-inline')), 'panel renders inside the clone that was clicked');
    assert.equal(byText(clone, '收起如常').tagName, 'BUTTON');
    ui.refresh();
    assert.equal(doc.documentElement.findAll(n => n.id === 'rc_settings').length, 1, 'no duplicate drawer');
    // 宿主整体替换扩展设置容器：刷新后重新挂回
    const fresh = doc.createElement('div'); fresh.setAttribute('id', 'extensions_settings2');
    host.parentNode.insertBefore(fresh, host); host.remove();
    ui.refresh();
    assert.equal(drawerOf(doc).parentNode, fresh);
    assert.ok(isPanel(slotOf(doc)), 'open inline panel kept after remount');
    byText(drawerOf(doc), '收起如常').dispatch('click');
    assert.equal(slotOf(doc).childNodes.length, 0);
    // 魔法棒项被克隆替换后仍可打开
    const menu = doc.getElementById('extensionsMenu');
    const wandClone = cloneDeep(doc.getElementById('rc_wand'));
    menu.replaceChildren(wandClone);
    wandClone.dispatch('click');
    assert.ok(isPanel(topDialog(doc)));
    byText(topDialog(doc), '×').dispatch('click');
    // 键盘：Enter 打开 div 形式的魔法棒项
    let prevented = false;
    doc.fire('keydown', { key: 'Enter', target: wandClone, preventDefault() { prevented = true; } });
    assert.ok(prevented);
    assert.ok(isPanel(topDialog(doc)));
});

test('wand and bar use native SillyTavern Popup with HTMLElement content; reentry and close stay consistent', async () => {
    const env = setupReal(s => { s.settings.onboardingDone = true; });
    const { doc, form, ui } = env;
    const pops = installNativePopup(doc);
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(pops.length, 1);
    const p = pops[0];
    assert.equal(p.type, 1);
    assert.equal(p.opts.okButton, false, 'only our own controls');
    assert.ok(hasCls(p.content, 'rc-popup') && hasCls(p.content, 'rc-root'), 'HTMLElement content');
    assert.ok(isPanel(p.dlg));
    assert.equal(overlays(doc).length, 0, 'no self-built dialog');
    assert.equal(doc.topLayer.length, 0);
    // 已打开时再点：复用同一个弹窗，只切换内容
    byText(form, '经期 · 第3天').dispatch('click');
    assert.equal(pops.length, 1);
    assert.equal(pops.created.length, 1);
    assert.match(p.dlg.textContent, /上次经期开始/);
    byText(p.dlg, '设置').dispatch('click');
    assert.match(p.dlg.textContent, /启用如常/);
    // Esc 由酒馆弹窗处理，我们的按键监听不重复关闭
    doc.fire('keydown', { key: 'Escape' });
    assert.equal(p.done, undefined);
    // 关闭动画未结束就再次点击：开新弹窗，旧的结束后不影响新状态
    byText(p.dlg, '×').dispatch('click');
    assert.equal(p.done, true);
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(pops.created.length, 2);
    await tick();
    assert.equal(pops.length, 1);
    assert.ok(isPanel(pops[0].dlg), 'new popup still open after old one finished closing');
    // 用户用酒馆的关闭/Esc 关掉后可以再次打开
    pops[0].complete(null);
    await tick();
    assert.equal(pops.length, 0);
    byText(form, '⋯').dispatch('click');
    assert.equal(pops.length, 1);
    assert.ok(isPanel(pops[0].dlg));
    // 从抽屉打开会让出原生弹窗，改为内嵌
    byText(drawerOf(doc), '打开如常').dispatch('click');
    await tick();
    assert.equal(pops.length, 0);
    assert.ok(isPanel(slotOf(doc)));
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(slotOf(doc).childNodes.length, 0);
    assert.equal(pops.length, 1);
    ui.destroy();
    await tick();
    assert.equal(pops.length, 0, 'destroy closes native popup');
});

test('native Popup failure falls back visibly; action errors are shown in extension settings', async () => {
    const toasts = [];
    globalThis.toastr = { error: m => toasts.push(m) };
    try {
        const env = setupReal(s => { s.settings.onboardingDone = true; });
        const { doc, api, form } = env;
        installNativePopup(doc, { failShow: true });
        doc.getElementById('rc_wand').dispatch('click');
        const d = topDialog(doc);
        assert.ok(isPanel(d), 'falls back to own dialog');
        assert.match(d.textContent, /打开酒馆弹窗失败：popup_template 缺失/);
        assert.ok(toasts.some(t => /popup_template/.test(t)));
        byText(d, '×').dispatch('click');
        await tick();
        // 面板未打开时的操作失败：在抽屉里就地显示
        api.updateSettings = async () => { throw new Error('保存失败'); };
        byText(form, '×').dispatch('click');
        await tick();
        const msg = drawerOf(doc).querySelector('rc-drawer-msg');
        assert.equal(msg.hidden, false);
        assert.match(msg.textContent, /出错了：保存失败/);
        // 下一次成功操作清掉提示
        byText(drawerOf(doc), '打开如常').dispatch('click');
        assert.equal(msg.hidden, true);
    } finally { delete globalThis.toastr; }
});

// ---------- 0.1.3：文案、经期月日选择、独立 API ----------
const labelInput = (root, text) => root.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(text))[0].findAll(n => n.tagName === 'INPUT')[0];
const byAria = (root, label) => root.findAll(n => n.attributes['aria-label'] === label)[0];
const pick = (node, value, type = 'change') => { node.value = value; node.dispatch(type); };

test('anchor year helpers: story year only, nearest past date across year end', () => {
    assert.equal(defaultStoryYear({ storyDate: '2025-03-10', storyYear: '1999' }), '2025');
    assert.equal(defaultStoryYear({ storyDate: null, storyYear: '2031' }), '2031');
    assert.equal(defaultStoryYear({ storyDate: null, storyYear: 2031 }), '', 'only four-digit strings');
    assert.equal(defaultStoryYear({ storyDate: null, storyYear: '31' }), '');
    assert.equal(defaultStoryYear({}), '', 'never falls back to the real year');
    assert.deepEqual(resolveAnchor({ month: '12', day: '20', year: '2025' }, '2025-03-10'), { date: '2024-12-20', crossed: true });
    assert.deepEqual(resolveAnchor({ month: '3', day: '10', year: '2025' }, '2025-03-10'), { date: '2025-03-10', crossed: false });
    assert.deepEqual(resolveAnchor({ month: '12', day: '20', year: '2025', yearTouched: true }, '2025-03-10'), { date: '2025-12-20', crossed: false }, 'manual year wins');
    assert.equal(resolveAnchor({ month: '2', day: '30', year: '2025' }, null), null);
    assert.equal(resolveAnchor({ month: '', day: '', year: '2025' }, null), null);
    assert.equal(resolveAnchor({ month: '1', day: '2', year: '' }, null), null);
});

const anchorHead = root => byAria(root, '上次经期开始');

test('last period: one-line year/month/day, story today prefilled, no system or big calendar, open is not a write', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.anchorDate = null; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /上次经期开始 未填/);
    assert.equal(anchorHead(ov).tagName, 'BUTTON');
    assert.equal(ymdGroup(ov, '上次经期开始'), undefined, 'collapsed until tapped');
    anchorHead(ov).dispatch('click');
    ov = overlays(doc)[0];
    assert.equal(api.calls.length, 0, 'opening never writes');
    const anchor = ov.findAll(n => hasCls(n, 'rc-anchor'))[0];
    assert.equal(nativeDate(anchor).length + nativeSelect(anchor).length, 0, 'no system date picker or select');
    assert.equal(monthGrids(ov).length, 0, 'no month grid on the cycle page');
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['2025', '3', '10'], 'story today prefilled');
    // 输入只改草稿，不重建也不写入
    typeYmd(ov, '上次经期开始', 2024, 12, 20);
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-anchor'))[0], anchor, 'typing keeps the same nodes');
    assert.equal(api.calls.length, 0);
    byText(anchor, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: '2024-12-20' }]);
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /上次经期开始 2024-12-20/);
    assert.equal(ymdGroup(ov, '上次经期开始'), undefined, 'closes after saving');
    // 再次打开：已存日期优先，不被剧情今天覆盖
    anchorHead(ov).dispatch('click');
    ov = overlays(doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['2024', '12', '20']);
    // 一键剧情今天
    byText(ov, '剧情今天').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: '2025-03-10' }]);
    // 清除
    anchorHead(overlays(doc)[0]).dispatch('click');
    byText(overlays(doc)[0], '清除').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: null }]);
    assert.match(overlays(doc)[0].textContent, /上次经期开始 未填/);
});

test('last period: saved record not overwritten by story; invalid input rejected; storyYear only; no date at all; cancel no write', async () => {
    const t1 = setup(s => { s.settings.onboardingDone = true; });
    t1.ui.open('cycle');
    anchorHead(overlays(t1.doc)[0]).dispatch('click');
    t1.api.raw.storyDate = '2025-04-02'; // 剧情推进
    t1.ui.refresh();
    let ov = overlays(t1.doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['2025', '3', '8'], 'saved anchor stays');
    assert.equal(t1.api.calls.length, 0, 'story change never rewrites the saved anchor');
    typeYmd(ov, '上次经期开始', 2019, 2, 30);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    assert.equal(t1.api.calls.length, 0, 'invalid date not saved');
    assert.match(overlays(t1.doc)[0].textContent, /请填写有效的年月日/);
    const n = t1.api.calls.length;
    byText(overlays(t1.doc)[0].findAll(n => hasCls(n, 'rc-anchor'))[0], '取消').dispatch('click');
    assert.equal(t1.api.calls.length, n);
    assert.equal(ymdGroup(overlays(t1.doc)[0], '上次经期开始'), undefined);

    const t2 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.storyYear = '2031'; s.cycle.anchorDate = null; });
    t2.ui.open('cycle');
    anchorHead(overlays(t2.doc)[0]).dispatch('click');
    ov = overlays(t2.doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['2031', '', ''], 'storyYear prefills only the year');
    assert.equal(byText(ov, '剧情今天'), undefined);
    typeYmd(ov, '上次经期开始', 2031, 1, 2);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls.at(-1), ['updateCycle', { anchorDate: '2031-01-02' }]);

    const t3 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.cycle.anchorDate = null; });
    t3.ui.open('cycle');
    anchorHead(overlays(t3.doc)[0]).dispatch('click');
    ov = overlays(t3.doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['', '', ''], 'no real-world year default');
    typeYmd(ov, '上次经期开始', 1998, 5, 6);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.deepEqual(t3.api.calls.at(-1), ['updateCycle', { anchorDate: '1998-05-06' }]);
});

test('plain Chinese copy: tell-character modes, sharing, pregnancy wording', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.15, conceivedDate: null }; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /怎么告诉角色/);
    assert.doesNotMatch(ov.textContent, /写入方式|剧情模拟|健康/);
    for (const t of ['仅用户', '仅告知', '主动关心', '自定义']) assert.ok(byText(ov, t), t);
    assert.ok(ov.findAll(n => hasCls(n, 'rc-preg')).length, 'pregnancy card');
    assert.equal(labelInput(ov, '允许怀孕情节').checked, true, 'existing data kept');
    assert.equal(labelInput(ov, '怀孕概率%').value, '15', 'probability from host');
    assert.match(ov.textContent, /同一剧情日不叠加/);
    assert.doesNotMatch(ov.textContent, /同一剧情日重复判定/);
    byText(ov, '仅用户').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { mode: 'player' }]);
    assert.equal(promptBox(doc), undefined, 'player: no editor');
    assert.doesNotMatch(overlays(doc)[0].textContent, /不向角色发送该项|本项不发送给角色/, 'player: no explanation');
    ui.open('settings');
    ov = overlays(doc)[0];
    assert.doesNotMatch(ov.textContent, /Persona/i);
    assert.match(ov.textContent, /同一玩家人设共享周期/);

    const t2 = setup(s => { s.settings.onboardingDone = true; });
    t2.ui.open('cycle');
    const sw = labelInput(overlays(t2.doc)[0], '允许怀孕情节');
    assert.equal(sw.checked, false, 'never enabled on the user\'s behalf');
    assert.equal(byText(overlays(t2.doc)[0], '试算一下'), undefined);
    assert.equal(t2.api.calls.length, 0);
});

// 与 custom-connections.js 行为一致的假实现：不返回 key；空密钥同地址沿用；换地址必须重填
function withCustomApi(api, rows = []) {
    const keys = new Map();
    api.custom = rows.map(r => ({ rememberKey: true, ...r }));
    for (const r of rows) if (r.key) keys.set(r.id, { url: r.url, key: r.key });
    api.custom.forEach(r => delete r.key);
    let n = 0;
    api.getConnections = () => [{ id: 'p1', name: '便宜连接' }, ...api.custom.map(r => ({ id: r.id, name: r.name }))];
    api.listCustomConnections = () => api.custom.map(r => ({ id: r.id, name: r.name, url: r.url, model: r.model, rememberKey: r.rememberKey, hasKey: keys.get(r.id)?.url === r.url }));
    api.saveCustomConnection = input => {
        api.calls.push(['saveCustomConnection', structuredClone(input)]);
        const old = input.id ? api.custom.find(r => r.id === input.id) : null;
        if (input.id && !old) throw new Error('独立接口不存在');
        const prev = old ? keys.get(old.id) : null;
        if (old && old.url !== input.url && !input.key) throw new Error('地址已更改，请重新填写密钥');
        const id = old?.id || `ruchang-custom:${++n}`;
        const row = { id, name: input.name, url: input.url, model: input.model, rememberKey: input.rememberKey };
        api.custom = old ? api.custom.map(r => r.id === id ? row : r) : [...api.custom, row];
        const key = input.key || (prev && prev.url === input.url ? prev.key : '');
        if (key) keys.set(id, { url: input.url, key }); else keys.delete(id);
        return id;
    };
    api.deleteCustomConnection = id => { api.calls.push(['deleteCustomConnection', id]); api.custom = api.custom.filter(r => r.id !== id); keys.delete(id); };
    return api;
}
function setupCustom(stateMut, rows) {
    const env = makeDocument();
    globalThis.document = env.doc;
    const s = defaultState();
    s.settings.onboardingDone = true; s.settings.smartEnabled = true;
    stateMut?.(s);
    const api = withCustomApi(makeApi(s), rows);
    const ui = mountUI(api);
    api.bind(ui);
    ui.open('settings');
    return { ...env, api, ui, ov: () => overlays(env.doc)[0] };
}
const leaks = (root, secret) => root.findAll(n => n.textContent.includes(secret) || Object.values(n.attributes).some(v => v.includes(secret)) || String(n.value).includes(secret));

test('custom API: add with hidden key and remember on by default, select, exact target before sending', async () => {
    const { api, ov } = setupCustom();
    byText(ov(), '＋ 添加').dispatch('click');
    const ed = ov();
    pick(labelInput(ed, '名称'), '识别专用', 'input');
    pick(labelInput(ov(), '地址'), 'https://api.example.com/v1', 'input');
    pick(labelInput(ov(), '模型'), 'mini-1', 'input');
    const key = byAria(ov(), '密钥');
    assert.equal(key.attributes.type, 'password', 'key hidden by default');
    pick(key, 'sk-SECRET-123', 'input');
    assert.equal(labelInput(ov(), '记住密钥').checked, true, 'remember key on by default');
    assert.match(ov().textContent, /同一网站的其他脚本可以读取/);
    byText(ov(), '显示').dispatch('click');
    assert.equal(byAria(ov(), '密钥').attributes.type, 'text');
    assert.equal(byAria(ov(), '密钥').value, 'sk-SECRET-123', 'draft survives refresh');
    byText(ov(), '隐藏').dispatch('click');
    assert.equal(byAria(ov(), '密钥').attributes.type, 'password');
    byText(ov(), '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['saveCustomConnection', { name: '识别专用', url: 'https://api.example.com/v1', model: 'mini-1', rememberKey: true, key: 'sk-SECRET-123' }]);
    assert.equal(leaks(ov(), 'SECRET').length, 0, 'key never echoed after save');
    assert.match(ov().textContent, /mini-1 · api\.example\.com · 已存密钥/);
    const sel = ov().findAll(n => n.tagName === 'SELECT').at(-1);
    assert.deepEqual(sel.children.map(o => o.value), ['', 'p1', 'ruchang-custom:1'], 'custom listed once');
    byText(ov(), '选用').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartProfileId: 'ruchang-custom:1' }]);
    assert.match(ov().textContent, /使用中/);
    byText(ov(), '识别一次').dispatch('click');
    assert.match(ov().textContent, /发给 独立 API「识别专用」（模型 mini-1，地址 api\.example\.com） 一次/);
    byText(ov(), '确认发送').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['recognizeOnce']);
});

test('custom API: edit keeps key on empty, changed address needs key, remember off explained, delete needs confirm', async () => {
    const { api, ov } = setupCustom(s => { s.settings.smartProfileId = 'c1'; }, [{ id: 'c1', name: '甲', url: 'https://a.example/v1', model: 'm1', key: 'sk-OLD' }]);
    byText(ov(), '改').dispatch('click');
    assert.equal(byAria(ov(), '密钥').value, '', 'stored key not loaded into the form');
    assert.match(byAria(ov(), '密钥').attributes.placeholder, /留空沿用已存密钥/);
    pick(labelInput(ov(), '模型'), 'm2', 'input');
    byText(ov(), '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['saveCustomConnection', { name: '甲', url: 'https://a.example/v1', model: 'm2', rememberKey: true, id: 'c1' }], 'empty key not sent');
    assert.match(ov().textContent, /m2 · a\.example · 已存密钥/);
    // 换地址不填密钥：宿主拒绝，草稿保留
    byText(ov(), '改').dispatch('click');
    pick(labelInput(ov(), '地址'), 'https://b.example/v1', 'input');
    byText(ov(), '保存').dispatch('click');
    await tick();
    assert.match(ov().textContent, /地址已更改，请重新填写密钥/);
    assert.equal(labelInput(ov(), '地址').value, 'https://b.example/v1');
    const rk = labelInput(ov(), '记住密钥');
    rk.checked = false; rk.dispatch('change');
    assert.match(ov().textContent, /刷新后需重填/);
    pick(byAria(ov(), '密钥'), 'sk-NEW', 'input');
    byText(ov(), '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1], { name: '甲', url: 'https://b.example/v1', model: 'm2', rememberKey: false, id: 'c1', key: 'sk-NEW' });
    assert.equal(leaks(ov(), 'sk-').length, 0);
    // 删除使用中的连接：需二次确认；之后只提示，不悄悄改回主连接
    byText(ov(), '删').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'deleteCustomConnection'));
    byText(ov(), '确认删').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['deleteCustomConnection', 'c1']);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'), 'selection not silently changed');
    const sel = ov().findAll(n => n.tagName === 'SELECT').at(-1);
    assert.equal(sel.children.find(o => o.selected).value, 'c1');
    assert.match(ov().textContent, /原选连接已不存在.*不会自动改用酒馆主连接/);
    assert.equal(byText(ov(), '识别一次').getAttribute('disabled'), '');
    byText(ov(), '识别一次').dispatch('click');
    assert.equal(byText(ov(), '确认发送'), undefined);
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'));
});

test('missing old profile and keyless custom API block sending; hosts without custom API still work', async () => {
    const t1 = setupCustom(s => { s.settings.smartProfileId = 'gone'; });
    assert.equal(t1.ov().findAll(n => n.tagName === 'SELECT').at(-1).children.find(o => o.selected).textContent, '原连接已不存在');
    byText(t1.ov(), '识别一次').dispatch('click');
    assert.equal(byText(t1.ov(), '确认发送'), undefined);
    pick(t1.ov().findAll(n => n.tagName === 'SELECT').at(-1), '');
    await tick();
    assert.deepEqual(t1.api.calls.at(-1), ['updateSettings', { smartProfileId: '' }], 'user chooses main model explicitly');
    byText(t1.ov(), '识别一次').dispatch('click');
    assert.match(t1.ov().textContent, /发给 酒馆当前模型 一次/);

    const t2 = setupCustom(s => { s.settings.smartProfileId = 'c2'; }, [{ id: 'c2', name: '乙', url: 'https://c.example', model: 'm', rememberKey: false }]);
    assert.match(t2.ov().textContent, /未填密钥（不记住，刷新后需重填）/);
    assert.match(t2.ov().textContent, /还没有密钥/);
    byText(t2.ov(), '识别一次').dispatch('click');
    assert.equal(byText(t2.ov(), '确认发送'), undefined);

    const t3 = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartProfileId = 'p1'; });
    t3.ui.open('settings');
    const ov = overlays(t3.doc)[0];
    assert.match(ov.textContent, /未提供独立 API 管理/);
    byText(ov, '识别一次').dispatch('click');
    assert.match(overlays(t3.doc)[0].textContent, /发给 已保存的连接「便宜连接」 一次/);
});

// ---------- 查看和编辑提示词（宿主 getPromptView 真实实现） ----------
const dateFold = doc => overlays(doc)[0].findAll(n => n.tagName === 'SUMMARY' && n.textContent === '告诉角色今天的日期')[0]?.parentNode;
const promptBox = doc => {
    const overlay = overlays(doc)[0];
    // Settings can contain both date and weather editors; these tests target date.
    return (dateFold(doc) || overlay).findAll(n => hasCls(n, 'rc-prompt'))[0];
};
function openPrompt(doc) {
    const d = promptBox(doc);
    d.open = true; d.dispatch('toggle');
    return promptBox(doc);
}
// 展开后先看实际发送；点“编辑”才出现模板
function editPrompt(doc) {
    const b = byText(openPrompt(doc), '编辑');
    if (b) b.dispatch('click');
    return promptBox(doc);
}
const actualOf = d => d.findAll(n => hasCls(n, 'rc-actual'))[0]?.textContent;
const tplArea = d => d.findAll(n => n.tagName === 'TEXTAREA');
// 不再有虚构示例块，也没有“示例/虚构/例如”字样
const noSample = root => root.findAll(n => hasCls(n, 'rc-sample') || hasCls(n, 'rc-example')).length === 0
    && !/示例|虚构|例如/.test(root.textContent)
    && root.findAll(n => /例如|示例/.test(n.attributes.placeholder || '')).length === 0;
// 真实 cycle.js 对默认测试状态（剧情日 2025-03-10，上次 2025-03-08）生成的周期事实
const CYCLE_FACTS = '剧情生理阶段：经期；经期第3天，本次开始于2025-03-08；下次预计经期：2025-04-05（还有26天）；容易累';

test('cycle prompt: actual first, template on demand, save/restore per mode keeps other keys, no samples, player hides editor', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.templates = { care: '关心{内容}' }; s.cycle.phaseDescriptions = { period: '容易累' }; });
    ui.open('cycle');
    assert.equal(tplArea(promptBox(doc)).length, 0, 'collapsed by default');
    assert.equal(actualOf(promptBox(doc)), undefined, 'nothing rendered while collapsed');
    let d = openPrompt(doc);
    assert.equal(actualOf(d), CYCLE_FACTS);
    assert.equal(tplArea(d).length, 0, 'actual and template are not shown together');
    assert.ok(noSample(overlays(doc)[0]), 'no fictional sample');
    d = editPrompt(doc);
    assert.equal(actualOf(d), undefined, 'editing replaces the actual view');
    assert.equal(tplArea(d).length, 1);
    assert.equal(tplArea(d)[0].value, '{内容}');
    assert.ok(noSample(overlays(doc)[0]), 'editor has no example placeholder');
    pick(tplArea(d)[0], '轻轻提一句', 'input');
    byText(d, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { care: '关心{内容}', notice: '轻轻提一句' } }]);
    d = promptBox(doc);
    assert.equal(tplArea(d).length, 0, 'saving closes the editor');
    assert.equal(actualOf(d), CYCLE_FACTS + '。轻轻提一句', 'missing placeholder: facts first');
    d = editPrompt(doc);
    assert.equal(tplArea(d)[0].value, '轻轻提一句');
    byText(d, '恢复默认').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { care: '关心{内容}' } }]);
    d = editPrompt(doc);
    assert.equal(tplArea(d)[0].value, '{内容}');
    // 清空后保存同样恢复默认
    pick(tplArea(d)[0], '   ', 'input');
    byText(d, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { care: '关心{内容}' } }]);
    // 取消丢弃草稿，回到实际发送
    d = editPrompt(doc);
    pick(tplArea(d)[0], '草稿', 'input');
    assert.equal(ui.hasUnsavedWork(), true);
    byText(d, '取消').dispatch('click');
    assert.equal(tplArea(promptBox(doc)).length, 0);
    assert.equal(ui.hasUnsavedWork(), false, 'cancel discards the draft');
    byText(overlays(doc)[0], '主动关心').dispatch('click');
    await tick();
    assert.equal(actualOf(promptBox(doc)), '关心' + CYCLE_FACTS);
    assert.equal(tplArea(editPrompt(doc))[0].value, '关心{内容}', 'each mode edits its own template');
    byText(overlays(doc)[0], '仅用户').dispatch('click');
    await tick();
    assert.equal(promptBox(doc), undefined, 'player: no editor');
    assert.equal(promptAreas(overlays(doc)[0]).length, 0);
});

test('custom mode: legacy customInstruction shown in the single editor, saved to templates.custom', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'custom'; s.cycle.customInstruction = '旧说法'; s.cycle.phaseDescriptions = { period: '容易累' }; });
    ui.open('cycle');
    const d = editPrompt(doc);
    assert.equal(promptAreas(overlays(doc)[0]).length, 1, 'only one editor');
    assert.equal(tplArea(d)[0].value, '{内容}。旧说法');
    pick(tplArea(d)[0], '{内容}，新说法', 'input');
    byText(d, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { custom: '{内容}，新说法' } }]);
    assert.equal(api.raw.cycle.customInstruction, '旧说法', 'legacy field untouched');
    assert.equal(actualOf(promptBox(doc)), CYCLE_FACTS + '，新说法');
});

test('anniversary prompt: empty facts say not sent, save keeps settings and other templates', async () => {
    const t1 = setup(s => { s.settings.onboardingDone = true; });
    t1.ui.open('calendar');
    assert.equal(actualOf(openPrompt(t1.doc)), '现在没有可发送的剧情内容，本项暂不发送。');
    assert.ok(noSample(overlays(t1.doc)[0]), 'no fictional sample');

    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2025-04-10'; s.settings.anniversaries.templates = { care: 'C' }; });
    ui.open('calendar');
    assert.equal(actualOf(openPrompt(doc)), '初遇：第100天里程碑');
    let d = editPrompt(doc);
    pick(tplArea(d)[0], '记得{内容}', 'input');
    byText(d, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { anniversaries: { enabled: true, mode: 'notice', customInstruction: '', templates: { care: 'C', notice: '记得{内容}' } } }]);
    assert.equal(actualOf(promptBox(doc)), '记得初遇：第100天里程碑');
    d = editPrompt(doc);
    byText(d, '恢复默认').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].anniversaries.templates, { care: 'C' });
    assert.equal(actualOf(promptBox(doc)), '初遇：第100天里程碑');
});

test('date prompt in settings: off/notice only, default notice, save/clear dateTemplate, full preview kept', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    let ov = overlays(doc)[0];
    assert.ok(ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '告诉角色今天的日期').length, 'renamed fold');
    assert.equal(ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '剧情日提示').length, 0);
    assert.equal(injRow(ov, 'date').textContent, '剧情日准备写入：当前剧情日期：2025-03-10。', 'full injection preview kept');
    assert.equal(injRow(ov, 'cycle').textContent, '周期准备写入：' + api.getPromptView('cycle', 'notice').actual);
    const seg = promptBox(doc).parentNode.findAll(n => hasCls(n, 'rc-seg'))[0];
    assert.deepEqual(seg.children.map(b => b.textContent), ['关闭', '仅告知']);
    assert.ok(hasCls(byText(seg, '仅告知'), 'rc-on'), 'default notice');
    assert.equal(actualOf(openPrompt(doc)), '当前剧情日期：2025-03-10。');
    assert.ok(noSample(overlays(doc)[0]), 'no sample in settings');
    let d = editPrompt(doc);
    pick(tplArea(d)[0], '今天是{内容}', 'input');
    byText(d, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateTemplate: '今天是{内容}' }]);
    assert.equal(actualOf(promptBox(doc)), '今天是2025-03-10');
    d = editPrompt(doc);
    pick(tplArea(d)[0], '', 'input');
    byText(d, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateTemplate: '' }]);
    assert.equal(actualOf(promptBox(doc)), '当前剧情日期：2025-03-10。');
    byText(editPrompt(doc), '恢复默认').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateTemplate: '' }]);
    byText(promptBox(doc).parentNode, '关闭').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateMode: 'off' }]);
    ov = overlays(doc)[0];
    assert.equal(promptBox(doc), undefined, 'off hides the template editor');
    assert.ok(hasCls(byText(dateFold(doc), '关闭'), 'rc-on'));
    assert.doesNotMatch(dateFold(doc).findAll(n => hasCls(n, 'rc-mode'))[0].textContent, /不把剧情日期发给角色/, 'off: no explanation under the modes');
    assert.equal(injRow(ov, 'date').textContent, '剧情日不写入：已关闭，不告诉角色日期');
    assert.equal(api.getState().preview.includes('当前剧情日期'), false, 'off sends no date');
    assert.equal(api.getState().storyDate, '2025-03-10', 'story calendar unaffected');
    assert.match(injRow(ov, 'cycle').textContent, /^周期准备写入：/, 'cycle unaffected');
    byText(dateFold(doc), '仅告知').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateMode: 'notice' }]);
    assert.equal(actualOf(promptBox(doc)), '当前剧情日期：2025-03-10。');
});

test('date mode: legacy player shows as off without rewriting; clicking off again does nothing', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.dateMode = 'player'; });
    ui.open('settings');
    const ov = overlays(doc)[0];
    const off = byText(dateFold(doc), '关闭');
    assert.equal(off.getAttribute('aria-checked'), 'true');
    assert.equal(byText(dateFold(doc), '仅用户'), undefined, 'date has no separate player option');
    assert.equal(promptBox(doc), undefined);
    off.dispatch('click');
    await tick();
    assert.equal(api.calls.length, 0);
    assert.equal(injRow(ov, 'date').textContent, '剧情日不写入：已关闭，不告诉角色日期');
});

test('cycle bar and detail: countdown instead of D-number, period day, custom names, pregnancy', async () => {
    const base = { date: '2025-03-30', day: 23, length: 28, phase: 'luteal', phaseName: '黄体期', description: '', periodStart: '2025-03-08', nextPeriodDate: '2025-04-05', daysUntilNextPeriod: 6, ovulationDate: null, reactions: [], pregnancy: null };
    const mk = (info, mut) => {
        const t = setup(s => { s.settings.onboardingDone = true; mut?.(s); });
        const get = t.api.getState;
        t.api.getState = () => ({ ...get(), cycleInfo: info });
        t.ui.refresh();
        return t;
    };
    let t = mk(base);
    const chip = () => t.form.children[0].findAll(n => hasCls(n, 'rc-cycle'))[0].textContent;
    assert.equal(chip(), '黄体期 · 距下次经期约6天');
    assert.doesNotMatch(t.form.children[0].textContent, /D23/);
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    const sumLines = root => root.findAll(n => hasCls(n, 'rc-sum'))[0].children.map(n => n.textContent);
    assert.deepEqual(sumLines(ov), ['黄体期', '本次开始 2025-03-08', '下次预计 2025-04-05'], 'title and two date lines only');
    assert.doesNotMatch(ov.textContent, /今天是那天起|本周期共|天后|第 23/, 'no day-count restatement');
    t.ui.destroy();

    t = mk({ ...base, day: 2, phase: 'period', phaseName: '月事', daysUntilNextPeriod: 27 }, s => { s.cycle.phaseNames = { period: '月事' }; });
    assert.equal(chip(), '月事 · 第2天');
    t.ui.destroy();
    t = mk({ ...base, phaseName: '低潮' }, s => { s.cycle.phaseNames = { period: '月事', luteal: '低潮' }; });
    assert.equal(chip(), '低潮 · 距下次月事约6天');
    t.ui.destroy();
    t = mk({ ...base, day: null, phase: null, phaseName: '孕期', periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, pregnancy: { weeks: 5, days: 1, dueDate: '2025-11-01' } });
    assert.equal(chip(), '孕5周+1');
    t.ui.open('cycle');
    ov = overlays(t.doc)[0];
    assert.match(ov.textContent, /预产期 2025-11-01/);
    assert.doesNotMatch(ov.textContent, /下次预计/);
    t.ui.destroy();
});

test('cycle detail with real cycle.js info uses periodStart and nextPeriodDate', () => {
    const { doc, ui } = realSetup();
    ui.open('cycle');
    const ov = overlays(doc)[0];
    const lines = ov.findAll(n => hasCls(n, 'rc-sum'))[0].children.map(n => n.textContent);
    assert.equal(lines.length, 3);
    assert.match(lines[1], /^本次开始 \d{4}-\d{2}-\d{2}$/);
    assert.match(lines[2], /^下次预计 \d{4}-\d{2}-\d{2}$/);
    ui.destroy();
});

test('injection preview separates prepared content from last assembly check', () => {
    const t = setup(s => { s.settings.onboardingDone = true; });
    t.ui.open('settings');
    let ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-inject-check')).length, 0, 'no per-row check before any check');
    assert.match(ov.textContent, /上次组装：尚未核对。/);
    t.ui.destroy();

    const t2 = setup(s => { s.settings.onboardingDone = true; });
    const get = t2.api.getState;
    t2.api.getState = () => ({ ...get(), requestCheck: { date: 'present', cycle: 'missing', anniversaries: 'off' } });
    t2.ui.open('settings');
    ov = overlays(t2.doc)[0];
    assert.equal(injRow(ov, 'date').textContent, '剧情日准备写入：当前剧情日期：2025-03-10。上次组装：已找到');
    assert.match(injRow(ov, 'cycle').textContent, /^周期准备写入：.*上次组装：未找到$/);
    assert.equal(injRow(ov, 'anniversaries').textContent, '纪念日不写入：今天没有纪念日或里程碑上次组装：当时未写入');
    assert.match(ov.textContent, /只表示酒馆组装请求时是否包含，不代表角色已读/);
    assert.doesNotMatch(ov.textContent, /尚未核对/);
    t2.ui.destroy();

    const t3 = setup(s => { s.settings.onboardingDone = true; });
    const get3 = t3.api.getState;
    t3.api.getState = () => ({ ...get3(), requestCheck: { date: 'unknown', cycle: 'weird' } });
    t3.ui.open('settings');
    ov = overlays(t3.doc)[0];
    assert.match(injRow(ov, 'date').textContent, /上次组装：无法核对$/);
    assert.match(injRow(ov, 'cycle').textContent, /上次组装：无法核对$/);
    assert.match(injRow(ov, 'anniversaries').textContent, /上次组装：无法核对$/);
    t3.ui.destroy();
});

test('ui.js imports cycle.js with the 0.1.10 cache key', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../ui.js', import.meta.url), 'utf8');
    assert.match(src, /from '\.\/cycle\.js\?v=0\.1\.10'/);
    assert.doesNotMatch(src, /\?v=0\.1\.[678]/);
});

test('prompt editor degrades when host lacks getPromptView', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    delete api.getPromptView;
    ui.open('cycle');
    assert.match(openPrompt(doc).textContent, /未提供提示词查看/);
});

// ---------- 0.1.4：剧情今天主题月历、阶段默认描述、数字框、反应所属阶段 ----------
const noDateBox = root => root.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'date').length === 0;
const storyCard = root => root.findAll(n => hasCls(n, 'rc-story'))[0];
const storyModeOf = root => root.findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '剧情日期')[0]
    .findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent;

test('calendar story today: picks in place on the single month calendar or compact y/m/d; never a second calendar', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    let ov = overlays(doc)[0];
    assert.ok(noDateBox(ov) && nativeSelect(ov).length === 0, 'no native date input or select on the calendar page');
    assert.equal(monthGrids(ov).length, 1, 'exactly one month calendar');
    assert.match(byAria(ov, '剧情今天').textContent, /2025-03-10/);
    assert.equal(storyModeOf(ov), '自动');
    const before = ov.findAll(n => hasCls(n, 'rc-card')).length;
    byAria(ov, '剧情今天').dispatch('click');
    assert.equal(api.calls.length, 0, 'opening never writes');
    ov = overlays(doc)[0];
    assert.equal(monthGrids(ov).length, 1, 'still one calendar while picking');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-card')).length, before, 'no extra card pushes the page down');
    assert.deepEqual(ymdVals(storyCard(ov), '剧情今天'), ['2025', '3', '10']);
    assert.ok(hasCls(ov.findAll(n => hasCls(n, 'rc-month-card'))[0], 'rc-picking'));
    // 浏览月份不写入
    byText(ov.findAll(n => hasCls(n, 'rc-month-card'))[0], '‹').dispatch('click');
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /2025年2月/);
    assert.equal(api.calls.length, 0, 'browsing never changes the date');
    // 点月历上的日子即设为剧情今天（手动）
    ov.findAll(n => n.attributes['aria-label'] === '2025-02-14')[0].dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-02-14']);
    ov = overlays(doc)[0];
    assert.equal(ymdGroup(ov, '剧情今天'), undefined, 'closes after picking');
    assert.equal(storyModeOf(ov), '手动', 'a concrete date means manual');
    // 年月日直接填写，跨年
    byAria(ov, '剧情今天').dispatch('click');
    typeYmd(storyCard(overlays(doc)[0]), '剧情今天', 2030, 12, 24);
    assert.equal(api.calls.length, 1, 'typing never writes');
    byText(storyCard(overlays(doc)[0]), '确定').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2030-12-24']);
    // 浏览时点日子只是选中，不会改剧情日
    ov = overlays(doc)[0];
    const n = api.calls.length;
    ov.findAll(n => n.attributes['aria-label'] === '2025-02-20')[0]?.dispatch('click');
    ov = overlays(doc)[0];
    assert.equal(api.calls.length, n, 'tapping a day while not picking does not change the date');
    assert.ok(byText(ov, '+1'), '±1 kept');
});

test('calendar story today: year-only and no date at all; manual without a date opens y/m/d; never fills a real date', async () => {
    const t1 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.storyYear = '2031'; s.events = []; s.cycle.anchorDate = null; });
    t1.ui.open('calendar');
    byAria(overlays(t1.doc)[0], '剧情今天').dispatch('click');
    let ov = overlays(t1.doc)[0];
    assert.deepEqual(ymdVals(storyCard(ov), '剧情今天'), ['2031', '', '']);
    assert.match(ov.textContent, /2031年1月/, 'story year locates the single calendar');
    ov.findAll(n => n.attributes['aria-label'] === '2031-01-05')[0].dispatch('click');
    await tick();
    assert.deepEqual(t1.api.calls, [['setStoryDate', '2031-01-05']]);

    const t2 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.events = []; s.cycle.anchorDate = null; });
    t2.ui.open('calendar');
    ov = overlays(t2.doc)[0];
    assert.equal(monthGrids(ov).length, 0, 'no calendar without any year');
    byText(storyCard(ov), '手动').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls, [['setDateMode', 'manual']]);
    ov = overlays(t2.doc)[0];
    assert.deepEqual(ymdVals(storyCard(ov), '剧情今天'), ['', '', ''], 'no real-world year');
    typeYmd(storyCard(ov), '剧情今天', 1999, 9, 9);
    byText(storyCard(overlays(t2.doc)[0]), '确定').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls.at(-1), ['setStoryDate', '1999-09-09']);
});

test('onboarding story today is one compact y/m/d row, prefilled from the story date', () => {
    const { doc, api } = setup();
    const ob = obCard(doc);
    assert.ok(noDateBox(ob));
    assert.equal(monthGrids(ob).length, 0);
    assert.deepEqual(ymdVals(ob, '剧情今天'), ['2025', '3', '10']);
    assert.equal(api.calls.length, 0);
});

test('phase descriptions: defaults from cycle.js fill missing/blank, custom kept, editable', async () => {
    const { DEFAULT_DESCRIPTIONS } = await import('../cycle.js');
    assert.ok(DEFAULT_DESCRIPTIONS && DEFAULT_DESCRIPTIONS.period, 'cycle.js exports DEFAULT_DESCRIPTIONS');
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.phaseDescriptions = { period: '自定义经期', follicular: '   ' }; });
    ui.open('cycle');
    const descs = () => overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '阶段描述');
    const vals = descs().map(n => n.value);
    assert.equal(vals[0], '自定义经期', 'non-empty custom not overwritten');
    assert.equal(vals[1], DEFAULT_DESCRIPTIONS.follicular, 'blank filled with default');
    assert.equal(vals[2], DEFAULT_DESCRIPTIONS.ovulation, 'missing filled with default');
    assert.equal(vals[3], DEFAULT_DESCRIPTIONS.luteal);
    assert.equal(descs()[0].tagName, 'TEXTAREA', 'multi-line for short phone rows');
    assert.equal(api.calls.length, 0, 'showing defaults does not write');
    pick(descs()[3], '想吃甜的');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { phaseDescriptions: { period: '自定义经期', follicular: '   ', luteal: '想吃甜的' } }]);
});

test('pregnancy probability: label and input on one row with bounded number box; 0 kept', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0, conceivedDate: null }; });
    ui.open('cycle');
    const ov = overlays(doc)[0];
    const lab = ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('怀孕概率%'))[0];
    assert.ok(hasCls(lab, 'rc-preg-prob'));
    const inp = labelInput(ov, '怀孕概率%');
    assert.ok(hasCls(inp, 'rc-num'));
    assert.equal(inp.value, '0');
});

test('style: number boxes bounded against theme height; pregnancy row inline', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = /\.rc-root input\.rc-input\.rc-num\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/max-width:\s*72px/, /height:\s*34px/, /max-height:\s*34px/, /min-height:\s*0/]) assert.match(rule, p);
    assert.match(/\.rc-field\.rc-preg-prob\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-direction:\s*row/);
});

test('reactions: optional with example; all phases by default, single or multi phase, existing kept', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.reactions = [{ name: '腹痛', probability: 0.6 }, { name: '嘴馋', probability: 0.4, phases: ['luteal', 'period'] }]; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.ok(ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '随机反应').length, 'reactions in their own fold');
    assert.ok(ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '阶段描述').length, 'descriptions in their own fold');
    assert.doesNotMatch(ov.textContent, /例如|每个周期按概率/, 'no tutorial or examples');
    const groups = () => overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '所属阶段');
    const pressed = g => g.children.filter(b => b.attributes['aria-pressed'] === 'true').map(b => b.textContent);
    assert.deepEqual(pressed(groups()[0]), ['全部'], 'missing phases means all');
    assert.deepEqual(pressed(groups()[1]).sort(), ['经期', '黄体期'].sort(), 'existing multi-select kept');
    assert.equal(api.calls.length, 0, 'no reaction added automatically');
    byText(groups()[0], '经期').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions[0], { name: '腹痛', probability: 0.6, phases: ['period'] });
    assert.deepEqual(api.calls.at(-1)[1].reactions[1], { name: '嘴馋', probability: 0.4, phases: ['luteal', 'period'] });
    byText(groups()[0], '卵泡期').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions[0].phases, ['period', 'follicular']);
    byText(groups()[0], '全部').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions[0], { name: '腹痛', probability: 0.6 }, 'all phases drops the key');
    byText(groups()[1], '经期').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions[1].phases, ['luteal']);
    byText(groups()[1], '黄体期').dispatch('click');
    await tick();
    assert.equal('phases' in api.calls.at(-1)[1].reactions[1], false, 'deselecting the last returns to all');
});

test('smart recognition: one plain sentence on scope, manual and cost, not pregnancy', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    const t = overlays(doc)[0].textContent;
    assert.match(t, /只提取剧情日期、纪念日、天气和地点/);
    assert.match(t, /不影响怀孕/);
    assert.match(t, /手动/);
    assert.match(t, /可能收费/);
    ui.destroy();
    const disabled = setup(s => { s.settings.onboardingDone = true; s.settings.weatherAuto = false; });
    disabled.ui.open('settings');
    assert.match(overlays(disabled.doc)[0].textContent, /只提取剧情日期和纪念日/);
    disabled.ui.destroy();
});

// ---------- 0.1.5：自定义空模板 → 仅告知，注入预览分行（真实 cycle.js / date-prompt.js） ----------
function realSetup(mut) {
    const env = makeDocument();
    globalThis.document = env.doc;
    const st = defaultState();
    st.settings.onboardingDone = true;
    st.settings.personaSharing = true;
    st.storyDate = '2024-08-13';
    st.events = [];
    st.cycle.mode = 'custom';
    st.cycle.anchorDate = '2024-08-01';
    mut?.(st);
    const api = makeApi(st);
    // 与 index.js state() 相同：cycleInfo 与 preview 都来自真实模块
    api.getState = () => {
        const m = structuredClone(api.raw);
        m.cycleInfo = getCycleInfo(m.cycle, m.storyDate);
        m.preview = [getDatePromptView(m, m.settings.dateMode || 'notice').actual, buildInjection(m)].filter(Boolean).join('\n');
        return m;
    };
    const ui = mountUI(api);
    api.bind(ui);
    return { ...env, api, ui };
}
const injRow = (root, kind) => root.findAll(n => n.attributes['data-kind'] === kind)[0];

test('custom with empty template: preview and cycle tab say why; switching to notice survives blur→change and shows cycle countdown', async () => {
    const { doc, api, ui } = realSetup();
    ui.open('settings');
    let ov = overlays(doc)[0];
    assert.equal(api.getState().preview, '当前剧情日期：2024-08-13。', 'real host preview has only the date');
    assert.equal(injRow(ov, 'date').textContent, '剧情日准备写入：当前剧情日期：2024-08-13。');
    assert.equal(injRow(ov, 'cycle').textContent, '周期不写入：自定义模板未填写');
    assert.ok(hasCls(injRow(ov, 'cycle'), 'rc-inject-off'));
    assert.equal(ov.findAll(n => n.tagName === 'PRE').length, 0, 'no theme-styled pre in settings');

    ui.open('cycle');
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /周期自定义模板未填写，暂不发送/);
    assert.match(ov.textContent, /自定义模板未填写，本项暂不发送。/);

    // 正在编辑阶段描述时按下“仅告知”：blur 引起的 change 写入不能在 click 前换掉按钮
    const notice = byText(ov, '仅告知');
    const desc = ov.findAll(n => n.attributes['aria-label'] === '阶段描述')[0];
    notice.dispatch('pointerdown');
    desc.value = '想喝热水';
    desc.dispatch('change');
    await tick();
    assert.ok(api.calls.some(c => c[0] === 'updateCycle' && c[1].phaseDescriptions), 'blur edit saved');
    assert.ok(notice.isConnected, 'pressed button not replaced before click');
    notice.dispatch('pointerup');
    notice.dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.cycle.mode, 'notice');
    assert.equal(api.raw.cycle.phaseDescriptions.period, '想喝热水');
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /已切换为“仅告知”/);
    assert.doesNotMatch(ov.textContent, /模板未填写/);
    assert.equal(byText(ov, '仅告知').getAttribute('aria-checked'), 'true');

    ui.open('settings');
    ov = overlays(doc)[0];
    const actual = api.getPromptView('cycle', 'notice').actual;
    assert.match(actual, /下次预计经期：\d{4}-\d{2}-\d{2}（还有\d+天）/);
    assert.ok(api.getState().preview.includes(actual));
    assert.equal(injRow(ov, 'cycle').textContent, '周期准备写入：' + actual);
    assert.equal(injRow(ov, 'date').textContent, '剧情日准备写入：当前剧情日期：2024-08-13。');
    ui.destroy();
});

test('mode switch while another write is pending is queued, not dropped; reread mismatch is reported', async () => {
    const { doc, api, ui } = realSetup();
    let unblock;
    const slow = api.updateSettings;
    api.updateSettings = p => new Promise(r => { unblock = () => { slow(p).then(r); }; });
    let ov;
    // 先发起一个慢写入（设置页的开关走 updateSettings）
    ui.open('settings');
    ov = overlays(doc)[0];
    const bar = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '细栏')[0].findAll(n => n.tagName === 'INPUT')[0];
    bar.checked = false; bar.dispatch('change');
    ui.open('cycle');
    ov = overlays(doc)[0];
    byText(ov, '仅告知').dispatch('click');
    await tick();
    assert.equal(api.raw.cycle.mode, 'custom', 'waits for the pending write');
    unblock();
    await tick(); await tick(); await tick();
    assert.equal(api.raw.settings.barEnabled, false);
    assert.equal(api.raw.cycle.mode, 'notice', 'queued switch applied');

    // 宿主未真正写入时给出可见原因
    api.updateCycle = async () => {};
    ov = overlays(doc)[0];
    byText(ov, '主动关心').dispatch('click');
    await tick(); await tick();
    assert.match(overlays(doc)[0].textContent, /切换到“主动关心”未写入，请重试/);
    ui.destroy();
});

test('injection preview reasons: player only, no story date, module off, inject off', () => {
    let env = realSetup(s => { s.cycle.mode = 'player'; s.settings.dateMode = 'player'; s.settings.anniversaries.enabled = false; });
    env.ui.open('settings');
    let ov = overlays(env.doc)[0];
    assert.equal(injRow(ov, 'date').textContent, '剧情日不写入：已关闭，不告诉角色日期', 'legacy player shown as off');
    assert.equal(injRow(ov, 'cycle').textContent, '周期不写入：仅用户，不发送');
    assert.equal(injRow(ov, 'anniversaries').textContent, '纪念日不写入：纪念日提醒已关闭');
    env.ui.destroy();
    env = realSetup(s => { s.storyDate = null; s.settings.cycleEnabled = false; });
    env.ui.open('settings');
    ov = overlays(env.doc)[0];
    assert.equal(injRow(ov, 'date').textContent, '剧情日不写入：无剧情日期');
    assert.equal(injRow(ov, 'cycle').textContent, '周期不写入：周期已关闭');
    env.ui.destroy();
    env = realSetup(s => { s.settings.injectEnabled = false; });
    env.ui.open('settings');
    ov = overlays(env.doc)[0];
    assert.match(ov.textContent, /写入提示词已关闭，不写入。/);
    assert.equal(injRow(ov, 'cycle'), undefined);
    env.ui.destroy();
});

// ---------- 0.1.6 更新提示 ----------
// 模拟酒馆 Popup 的 CONFIRM：show() 在用户点按钮或关闭时兑现 POPUP_RESULT
const POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null };
function installConfirmPopup({ failShow = false, failCtor = false } = {}) {
    const created = [];
    class ConfirmPopup {
        constructor(content, type, input, opts) {
            if (failCtor) throw new Error('Popup 构造失败');
            Object.assign(this, { content, type, input, opts });
            created.push(this);
        }
        show() {
            if (failShow) return Promise.reject(new Error('popup_template 缺失'));
            return new Promise(r => { this.answer = r; });
        }
    }
    globalThis.SillyTavern = { getContext: () => ({ Popup: ConfirmPopup, POPUP_TYPE: { TEXT: 1, CONFIRM: 2, DISPLAY: 4 }, POPUP_RESULT }) };
    return created;
}
function spyToastr() {
    const toasts = [];
    globalThis.toastr = { info: m => toasts.push(['info', m]), warning: m => toasts.push(['warning', m]), error: m => toasts.push(['error', m]) };
    return toasts;
}
function counters() {
    const c = { reload: 0, later: 0 };
    return { c, onReload: () => { c.reload++; }, onLater: () => { c.later++; } };
}

test('notifyUpdate available/waiting only toast, never open a dialog or run callbacks', async () => {
    makeDocument();
    const created = installConfirmPopup();
    const toasts = spyToastr();
    try {
        const k = counters();
        await notifyUpdate('available', k.onReload, k.onLater);
        await notifyUpdate('waiting', k.onReload, k.onLater);
        assert.equal(created.length, 0, 'no popup');
        assert.deepEqual(k.c, { reload: 0, later: 0 });
        assert.equal(toasts.length, 2);
        assert.match(toasts[0][1], /新版本.*管理扩展.*不会自动安装/);
        assert.match(toasts[1][1], /已更新，生成结束后自动刷新/);
        await notifyUpdate('bogus', k.onReload, k.onLater);
        assert.equal(toasts.length, 2, 'unknown status ignored');
    } finally { delete globalThis.toastr; delete globalThis.SillyTavern; }
});

test('notifyUpdate confirm uses native confirm popup; only "立即刷新" reloads, each callback once', async () => {
    const { doc } = makeDocument();
    globalThis.document = doc;
    const created = installConfirmPopup();
    try {
        const k = counters();
        const r = notifyUpdate('confirm', k.onReload, k.onLater);
        assert.equal(created.length, 1);
        const p = created[0];
        assert.equal(p.type, 2, 'CONFIRM type');
        assert.equal(p.opts.okButton, '立即刷新');
        assert.equal(p.opts.cancelButton, '稍后刷新');
        assert.match(p.content.textContent, /更新完成，刷新后生效/);
        assert.match(p.content.textContent, /立即刷新可能丢失未保存的内容/);
        p.answer(POPUP_RESULT.AFFIRMATIVE);
        assert.equal(await r, 'reload');
        p.answer(POPUP_RESULT.AFFIRMATIVE);
        await tick();
        assert.deepEqual(k.c, { reload: 1, later: 0 }, 'reload exactly once');

        for (const result of [POPUP_RESULT.NEGATIVE, POPUP_RESULT.CANCELLED, undefined, 'x']) {
            const k2 = counters();
            const r2 = notifyUpdate('confirm', k2.onReload, k2.onLater);
            created.at(-1).answer(result);
            assert.equal(await r2, 'later', `result ${String(result)} means later`);
            assert.deepEqual(k2.c, { reload: 0, later: 1 });
        }
    } finally { delete globalThis.SillyTavern; }
});

test('notifyUpdate confirm defaults to later when popup is missing or fails; concurrent asks share one dialog', async () => {
    const { doc } = makeDocument();
    globalThis.document = doc;
    const toasts = spyToastr();
    try {
        for (const opts of [null, { failShow: true }, { failCtor: true }]) {
            if (opts) installConfirmPopup(opts); else delete globalThis.SillyTavern;
            const k = counters();
            assert.equal(await notifyUpdate('confirm', k.onReload, k.onLater), 'later');
            assert.deepEqual(k.c, { reload: 0, later: 1 }, JSON.stringify(opts));
        }
        assert.ok(toasts.every(([t, m]) => t === 'warning' && /刷新后生效/.test(m)), 'tells user to refresh manually');
        // 回调抛错不影响结果，也不会再调另一个
        installConfirmPopup({ failShow: true });
        let n = 0;
        assert.equal(await notifyUpdate('confirm', () => { n += 10; }, () => { n++; throw new Error('x'); }), 'later');
        assert.equal(n, 1);

        const created = installConfirmPopup();
        const a = counters(), b = counters();
        const ra = notifyUpdate('confirm', a.onReload, a.onLater);
        const rb = notifyUpdate('confirm', b.onReload, b.onLater);
        assert.equal(created.length, 1, 'second ask reuses the open dialog');
        created[0].answer(POPUP_RESULT.NEGATIVE);
        assert.deepEqual([await ra, await rb], ['later', 'later']);
        assert.deepEqual([a.c, b.c], [{ reload: 0, later: 1 }, { reload: 0, later: 1 }]);
        const rc = notifyUpdate('confirm', a.onReload, a.onLater);
        assert.equal(created.length, 2, 'a new ask after close opens a new dialog');
        created[1].answer(POPUP_RESULT.AFFIRMATIVE);
        assert.equal(await rc, 'reload');
    } finally { delete globalThis.toastr; delete globalThis.SillyTavern; }
});

test('update hint shows in drawer and settings page, pending button calls reloadUpdated, edits survive', async () => {
    const reloads = [];
    const { doc, api, ui } = setupReal(s => { s.settings.onboardingDone = true; s.updateStatus = null; },
        a => { a.reloadUpdated = async () => { reloads.push(1); }; });
    const drawer = drawerOf(doc);
    const box = drawer.querySelector('rc-drawer-update');
    const text = () => box.querySelector('rc-update-text').textContent;
    const rbtn = box.querySelector('rc-update-btn');
    assert.equal(box.hidden, true, 'no status, no hint');

    // 打开内嵌纪念日编辑并输入草稿
    byText(drawer, '打开如常').dispatch('click');
    byText(slotOf(doc), '＋').dispatch('click');
    const title = () => slotOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    title().value = '草稿'; title().dispatch('input');

    api.raw.updateStatus = 'available';
    ui.refresh();
    assert.equal(drawerOf(doc), drawer, 'drawer not rebuilt');
    assert.equal(box.hidden, false);
    assert.equal(text(), UPDATE_HINTS.available);
    assert.equal(rbtn.hidden, true, 'no reload button before update');
    assert.equal(title().value, '草稿', 'inline draft kept across status change');

    api.raw.updateStatus = 'waiting';
    ui.refresh();
    assert.equal(text(), UPDATE_HINTS.waiting);
    assert.equal(rbtn.hidden, true);

    api.raw.updateStatus = 'pending';
    ui.refresh();
    assert.equal(text(), UPDATE_HINTS.pending);
    assert.equal(rbtn.hidden, false);
    assert.doesNotMatch(drawer.textContent, /pending|waiting|available/, 'no technical labels');
    assert.equal(title().value, '草稿');
    rbtn.dispatch('click');
    await tick(); await tick();
    assert.equal(reloads.length, 1, 'reloadUpdated called once');

    // 设置页显示同一句提示与按钮
    byText(drawer, '设置').dispatch('click');
    const card = slotOf(doc).querySelector('rc-update');
    assert.ok(card, 'settings page hint');
    assert.match(card.textContent, new RegExp(UPDATE_HINTS.pending));
    byText(card, '刷新').dispatch('click');
    await tick(); await tick();
    assert.equal(reloads.length, 2);

    api.raw.updateStatus = null;
    ui.refresh();
    assert.equal(box.hidden, true, 'hint cleared');
    assert.equal(slotOf(doc).querySelector('rc-update'), null);
    assert.equal(doc.getElementById('send_form').parentNode.children[0].textContent.includes('刷新后生效'), false, 'chat bar untouched');
    ui.destroy();
});

test('pending without host reloadUpdated shows hint but no button', () => {
    const { doc, ui } = setupReal(s => { s.settings.onboardingDone = true; s.updateStatus = 'pending'; });
    const box = drawerOf(doc).querySelector('rc-drawer-update');
    assert.equal(box.hidden, false);
    assert.equal(box.querySelector('rc-update-btn').hidden, true);
    ui.destroy();
});

// ---------- 0.1.6 供主线调用：hasUnsavedWork / updateStatus ----------
test('hasUnsavedWork: opening panels or saved state is clean; real drafts and busy count', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    assert.equal(ui.hasUnsavedWork(), false, 'fresh mount');
    ui.open('settings');
    assert.equal(ui.hasUnsavedWork(), false, 'just opening settings');
    ui.open('calendar');
    let ov = overlays(doc)[0];
    byText(ov, '＋').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'empty new event editor');
    ov = overlays(doc)[0];
    const title = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    title.value = '第一次牵手'; title.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, 'typed event title');
    title.dispatch('change');
    assert.equal(ui.hasUnsavedWork(), true, 'still in editor after blur');
    byText(overlays(doc)[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.at(-1)[0], 'saveEvent');
    assert.equal(ui.hasUnsavedWork(), false, 'saved event');

    // 编辑已有事件：未改动不算，改了才算
    byText(overlays(doc)[0], '改').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'opened existing event unchanged');
    const t2 = overlays(doc)[0].findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    t2.value = '改名'; t2.dispatch('input'); t2.dispatch('change');
    assert.equal(ui.hasUnsavedWork(), true);
    byText(overlays(doc)[0], '取消').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'cancel discards');

    // onchange 才保存的输入：输入后未 change 为未保存；change 后写入完成即干净
    ui.open('cycle');
    const len = overlays(doc)[0].findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '30'; len.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, 'typed but not committed');
    len.dispatch('change');
    await tick(); await tick();
    assert.equal(api.raw.cycle.length, 30);
    assert.equal(ui.hasUnsavedWork(), false, 'committed');

    // 上次经期的年月日草稿：未保存前只是草稿，取消即丢弃
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '上次经期开始' && n.tagName === 'BUTTON')[0].dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'opening the y/m/d editor is clean');
    byText(overlays(doc)[0].findAll(n => hasCls(n, 'rc-anchor'))[0], '取消').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false);

    // 写入进行中
    let release;
    api.updateSettings = p => new Promise(r => { release = () => { Object.assign(api.raw.settings, p); r(); }; });
    ui.open('settings');
    const firstToggle = overlays(doc)[0].findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'checkbox')[0];
    firstToggle.checked = false; firstToggle.dispatch('change');
    assert.equal(ui.hasUnsavedWork(), true, 'busy write');
    release(); await tick(); await tick();
    assert.equal(ui.hasUnsavedWork(), false);
    ui.destroy();
    assert.equal(ui.hasUnsavedWork(), false);
});

test('hasUnsavedWork: prompt template draft, custom connection draft, onboarding draft', async () => {
    let env = setup(s => { s.settings.onboardingDone = true; });
    env.ui.open('cycle');
    let d = editPrompt(env.doc);
    assert.equal(env.ui.hasUnsavedWork(), false, 'opened prompt editor');
    pick(tplArea(d)[0], '轻轻提一句', 'input');
    assert.equal(env.ui.hasUnsavedWork(), true, 'prompt draft');
    byText(promptBox(env.doc), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(env.ui.hasUnsavedWork(), false, 'prompt saved');
    pick(tplArea(editPrompt(env.doc))[0], '轻轻提一句', 'input');
    assert.equal(env.ui.hasUnsavedWork(), false, 'draft equal to saved template');
    env.ui.destroy();

    // 独立连接
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; });
    const store = [{ id: 'c1', name: '识别', url: 'https://a.example/v1', model: 'm', hasKey: true, rememberKey: true }];
    Object.assign(api, {
        listCustomConnections: () => structuredClone(store),
        saveCustomConnection: async p => { store.push({ ...p, id: 'c2', hasKey: !!p.key }); ui.refresh(); },
        deleteCustomConnection: async () => {},
    });
    ui.open('settings');
    const fold = overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.textContent.startsWith('智能识别'))[0];
    fold.open = true; fold.dispatch('toggle');
    const inner = () => overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.textContent.startsWith('独立 API'))[0];
    inner().open = true; inner().dispatch('toggle');
    byText(inner(), '改').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'opened existing connection unchanged');
    const keyBox = inner().findAll(n => n.attributes['aria-label'] === '密钥')[0];
    pick(keyBox, 'sk-new', 'input');
    assert.equal(ui.hasUnsavedWork(), true, 'typed key');
    byText(inner(), '取消').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false);
    byText(inner(), '＋ 添加').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'empty add form');
    const nameBox = inner().findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '自己起个名字')[0];
    pick(nameBox, '备用', 'input');
    assert.equal(ui.hasUnsavedWork(), true, 'typed new connection');
    ui.destroy();

    // 引导草稿
    env = setup(s => { s.settings.onboardingDone = false; });
    assert.equal(env.ui.hasUnsavedWork(), false, 'onboarding shown, untouched');
    const ob = obCard(env.doc);
    typeYmd(ob, '剧情今天', 2025, 3, 12);
    assert.equal(env.ui.hasUnsavedWork(), true, 'typed onboarding date');
    byText(obCard(env.doc), '直接开始').dispatch('click');
    await tick(); await tick();
    assert.equal(env.api.raw.settings.onboardingDone, true);
    assert.equal(env.ui.hasUnsavedWork(), false, 'onboarding saved');
    env.ui.destroy();
});

test('updateStatus patches drawer and open settings hint in place, keeps panel, focus and typed text', async () => {
    const reloads = [];
    const { doc, ui } = setupReal(s => { s.settings.onboardingDone = true; }, a => { a.reloadUpdated = async () => { reloads.push(1); }; });
    const drawer = drawerOf(doc);
    const box = drawer.querySelector('rc-drawer-update');
    byText(drawer, '设置').dispatch('click');
    const slot = slotOf(doc);
    const sheet = slot.querySelector('rc-sheet');
    const body = sheet.querySelector('rc-body');
    const area = () => slot.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'checkbox')[0];
    const input = area();
    input.focus();
    assert.equal(slot.querySelector('rc-settings-update'), null);

    ui.updateStatus('available');
    assert.equal(drawerOf(doc), drawer);
    assert.equal(box.hidden, false);
    assert.equal(box.querySelector('rc-update-text').textContent, UPDATE_HINTS.available);
    assert.equal(slot.querySelector('rc-sheet'), sheet, 'panel not rebuilt');
    assert.equal(area(), input, 'controls not rebuilt');
    assert.equal(doc.activeElement, input, 'focus kept');
    let card = slot.querySelector('rc-settings-update');
    assert.ok(card, 'settings hint inserted');
    assert.equal(body.children[0], card, 'at top of settings page');
    assert.equal(card.querySelector('rc-update-btn').hidden, true);

    ui.updateStatus('pending');
    assert.equal(slot.querySelector('rc-settings-update'), card, 'same card updated');
    assert.equal(card.querySelector('rc-update-text').textContent, UPDATE_HINTS.pending);
    assert.equal(card.querySelector('rc-update-btn').hidden, false);
    assert.equal(box.querySelector('rc-update-btn').hidden, false);
    assert.equal(slot.querySelector('rc-sheet'), sheet);
    card.querySelector('rc-update-btn').dispatch('click');
    await tick(); await tick();
    assert.equal(reloads.length, 1);

    // 推送值优先于 getState；未知值视为无
    ui.refresh();
    assert.equal(slot.querySelector('rc-settings-update').querySelector('rc-update-text').textContent, UPDATE_HINTS.pending, 'refresh keeps pushed status');
    ui.updateStatus('bogus');
    assert.equal(box.hidden, true);
    assert.equal(slot.querySelector('rc-settings-update'), null, 'hint removed');
    assert.equal(slot.querySelector('rc-sheet').querySelector('rc-tabs') != null, true);

    // 设置页未打开时只改抽屉
    byText(drawer, '收起设置').dispatch('click');
    ui.updateStatus('waiting');
    assert.equal(box.querySelector('rc-update-text').textContent, UPDATE_HINTS.waiting);
    assert.equal(slotOf(doc).children.length, 0, 'closed panel not opened');
    ui.destroy();
    ui.updateStatus('pending'); // 销毁后调用不报错
});

// ---------- 0.1.7：剧情日来源、月历对齐、识别模型、浴血奋战、按阶段怀孕概率 ----------
const labelSelect = (root, text) => root.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(text))[0]?.findAll(n => n.tagName === 'SELECT')[0];
const deferred = () => { let resolve, reject; const p = new Promise((a, b) => { resolve = a; reject = b; }); return { p, resolve, reject }; };

test('story date mode: state.dateMode drives the auto/manual switch, api.setDateMode writes it, separate from settings.dateMode', async () => {
    for (const [mode, label] of [['auto', '自动'], ['manual', '手动']]) {
        const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.dateMode = mode; s.settings.dateMode = 'off'; });
        ui.open('calendar');
        let ov = overlays(doc)[0];
        assert.equal(storyModeOf(ov), label);
        assert.doesNotMatch(ov.textContent, /交还自动|手动校准|来源/, 'no old source/return wording');
        const other = mode === 'auto' ? 'manual' : 'auto';
        byText(storyCard(ov), other === 'auto' ? '自动' : '手动').dispatch('click');
        await tick();
        assert.deepEqual(api.calls.at(-1), ['setDateMode', other]);
        assert.equal(api.raw.settings.dateMode, 'off', 'injection setting untouched');
        assert.equal(storyModeOf(overlays(doc)[0]), other === 'auto' ? '自动' : '手动');
        // 再点当前项不重复写入
        const n = api.calls.length;
        byText(storyCard(overlays(doc)[0]), other === 'auto' ? '自动' : '手动').dispatch('click');
        await tick();
        assert.equal(api.calls.length, n);
        ui.destroy();
    }
    // 宿主未写入时给出可见错误
    const t = setup(s => { s.settings.onboardingDone = true; s.dateMode = 'auto'; });
    t.api.setDateMode = async m => { t.api.calls.push(['setDateMode', m]); };
    t.ui.open('calendar');
    byText(storyCard(overlays(t.doc)[0]), '手动').dispatch('click');
    await tick(); await tick();
    assert.match(overlays(t.doc)[0].textContent, /切换到“手动”未写入/);
    t.ui.destroy();
    // 旧宿主没有 setDateMode：手动=锁定当前日，自动=交还识别
    const o = setup(s => { s.settings.onboardingDone = true; s.dateSource = 'auto'; });
    delete o.api.setDateMode;
    o.ui.open('calendar');
    byText(storyCard(overlays(o.doc)[0]), '手动').dispatch('click');
    await tick();
    assert.deepEqual(o.api.calls.at(-1), ['setStoryDate', '2025-03-10']);
    byText(storyCard(overlays(o.doc)[0]), '自动').dispatch('click');
    await tick();
    assert.deepEqual(o.api.calls.at(-1), ['setStoryDate', null]);
    o.ui.destroy();
});

test('no system date box, native select or second calendar on calendar, cycle, onboarding and anniversary editor; CSS keeps y/m/d compact', async () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('calendar');
    byAria(overlays(doc)[0], '剧情今天').dispatch('click');
    byText(overlays(doc)[0], '＋').dispatch('click');
    let ov = overlays(doc)[0];
    assert.equal(nativeDate(ov).length + nativeSelect(ov).length, 0, 'calendar page');
    assert.equal(monthGrids(ov).length, 1);
    assert.ok(ymdGroup(ov, '纪念日日期'), 'anniversary date is compact y/m/d');
    assert.ok(ov.findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '类型').length, 'event type is inline');
    ui.open('cycle');
    anchorHead(overlays(doc)[0]).dispatch('click');
    ov = overlays(doc)[0];
    for (const d of ov.findAll(n => n.tagName === 'DETAILS')) { d.open = true; d.dispatch('toggle'); }
    ov = overlays(doc)[0];
    assert.equal(nativeDate(ov).length + nativeSelect(ov).length + monthGrids(ov).length, 0, 'cycle page');
    ui.destroy();
    const t2 = setup();
    assert.equal(nativeDate(obCard(t2.doc)).length + nativeSelect(obCard(t2.doc)).length + monthGrids(obCard(t2.doc)).length, 0, 'onboarding');
    t2.ui.destroy();

    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = /\.rc-root \.rc-ymd > input\.rc-input\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/(^|\s|;)height:\s*34px/, /max-height:\s*34px/, /min-height:\s*0/, /margin:\s*0/]) assert.match(rule, p);
    assert.doesNotMatch(css, /rc-mc-nav|rc-minical/, 'old mini calendar rules removed');
});

test('smart model: fetch list per connection, manual entry, partial/error notes, no cross-talk, real target', async () => {
    const reqs = [];
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartModels = { other: 'keep-me' }; });
    api.listModels = id => { const d = deferred(); reqs.push({ id, ...d }); api.calls.push(['listModels', id]); return d.p; };
    ui.open('settings');
    const ov = () => overlays(doc)[0];
    const modelSel = () => byAria(ov(), '从列表选择模型');
    const modelInput = () => byAria(ov(), '识别模型');
    assert.equal(modelSel(), undefined, 'no list before fetching');
    assert.equal(modelInput().value, '');
    assert.match(modelInput().attributes.placeholder, /留空沿用酒馆当前模型/);

    byText(ov(), '获取模型').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['listModels', '']);
    assert.match(ov().textContent, /正在获取模型列表/);
    // 加载中输入的手填内容不会被异步结果的重绘冲掉
    pick(modelInput(), 'typed-x', 'input');
    assert.equal(ui.hasUnsavedWork(), true, 'typed model draft');
    reqs[0].resolve({ models: ['gpt-a', 'gpt-b', 'gpt-a', '', 3], partial: true });
    await tick(); await tick();
    assert.equal(modelInput().value, 'typed-x', 'draft survives async refresh');
    assert.deepEqual(modelSel().children.map(o => o.value), ['', 'gpt-a', 'gpt-b']);
    assert.match(ov().textContent, /只能列出部分模型，没列出的可以手填/);
    pick(modelSel(), 'gpt-b');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { other: 'keep-me', '': 'gpt-b' } }], 'current connection saved under "" and other keys kept');
    assert.equal(modelInput().value, 'gpt-b');
    assert.equal(ui.hasUnsavedWork(), false);
    byText(ov(), '识别一次').dispatch('click');
    assert.match(ov().textContent, /发给 酒馆当前模型（模型 gpt-b） 一次/);
    byText(ov(), '取消').dispatch('click');

    // 切换连接：旧连接的列表不显示在新连接下，晚到的结果也不串
    pick(ov().findAll(n => n.tagName === 'SELECT' && !n.attributes['aria-label'])[0], 'p1');
    await tick();
    assert.equal(api.raw.settings.smartProfileId, 'p1');
    assert.equal(modelSel(), undefined, 'p1 has no fetched list yet');
    assert.equal(modelInput().value, '', 'p1 has no saved model');
    byText(ov(), '获取模型').dispatch('click');
    byText(ov(), '获取中…') || assert.fail('button shows loading');
    await tick();
    const p1req = reqs.at(-1);
    assert.equal(p1req.id, 'p1');
    pick(ov().findAll(n => n.tagName === 'SELECT' && !n.attributes['aria-label'])[0], '');
    await tick();
    p1req.resolve({ models: ['p1-only'], partial: false });
    await tick(); await tick();
    assert.ok(!modelSel().children.some(o => o.value === 'p1-only'), 'p1 result not shown under current connection');
    pick(ov().findAll(n => n.tagName === 'SELECT' && !n.attributes['aria-label'])[0], 'p1');
    await tick();
    assert.deepEqual(modelSel().children.map(o => o.value), ['', 'p1-only']);
    // 失败：说明原因，仍可手填；清空即删除该连接的键，沿用默认
    byText(ov(), '获取模型').dispatch('click');
    await tick();
    reqs.at(-1).reject(new Error('该连接不能列出模型'));
    await tick(); await tick();
    assert.match(ov().textContent, /获取模型失败：该连接不能列出模型。可以直接手填模型名/);
    pick(modelInput(), '  hand-1  ', 'input');
    modelInput().dispatch('change');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { other: 'keep-me', '': 'gpt-b', p1: 'hand-1' } }]);
    byText(ov(), '识别一次').dispatch('click');
    assert.match(ov().textContent, /发给 已保存的连接「便宜连接」（模型 hand-1） 一次/);
    byText(ov(), '取消').dispatch('click');
    pick(modelInput(), '', 'input');
    modelInput().dispatch('change');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { other: 'keep-me', '': 'gpt-b' } }]);
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'), 'never sends without confirm');
    ui.destroy();
});

test('smart model: custom API target shows chosen model; hosts without listModels allow manual entry only', async () => {
    const t = setupCustom(s => { s.settings.smartProfileId = 'c1'; s.settings.smartModels = { c1: 'big-2' }; }, [{ id: 'c1', name: '甲', url: 'https://a.example/v1', model: 'm1', key: 'sk-1' }]);
    assert.equal(byText(t.ov(), '获取模型'), undefined, 'no fetch button without api.listModels');
    assert.equal(byAria(t.ov(), '识别模型').value, 'big-2');
    assert.match(byAria(t.ov(), '识别模型').attributes.placeholder, /连接默认（m1）/);
    byText(t.ov(), '识别一次').dispatch('click');
    assert.match(t.ov().textContent, /发给 独立 API「甲」（模型 big-2，地址 a\.example） 一次/);
    t.ui.destroy();
});

test('period preference (浴血奋战): three inline choices, default unspecified, never enables pregnancy', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    const seg = () => byAria(overlays(doc)[0], '浴血奋战');
    const checked = () => seg().children.filter(b => b.attributes['aria-checked'] === 'true').map(b => b.textContent);
    assert.equal(seg().attributes.role, 'radiogroup');
    assert.ok(!seg().findAll(() => true).some(n => n.tagName === 'SELECT' || n.tagName === 'OPTION'), 'no native select');
    assert.deepEqual(seg().children.map(b => b.textContent), ['不干预', '避免', '允许']);
    assert.deepEqual(checked(), ['不干预']);
    assert.ok(!seg().parentNode.closest('rc-fold'), 'directly visible, not inside a fold');
    assert.doesNotMatch(overlays(doc)[0].textContent, /经期插入式情节偏好：只影响/, 'no long explanation');
    byText(seg(), '避免').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { periodPreference: 'avoid' }]);
    assert.equal(api.raw.cycle.pregnancy.enabled, false);
    assert.match(api.getPromptView('cycle', 'notice').actual, /避免插入式情节/);
    assert.deepEqual(checked(), ['避免']);
    const n = api.calls.length;
    byText(seg(), '避免').dispatch('click');
    await tick();
    assert.equal(api.calls.length, n, 'clicking the current choice does not write');
    // 周期“仅用户”：短句说明不会发送
    await api.updateCycle({ mode: 'player' });
    assert.match(overlays(doc)[0].textContent, /周期为“仅用户”，这项不发送/);
    assert.equal(buildInjection(structuredClone(api.raw)).includes('插入式'), false);
    ui.destroy();
});

test('pregnancy mode: legacy missing mode stays fixed with 0; phase mode edits four phases, reset, current chance, no-date', async () => {
    // 旧数据：没有 mode、概率 0 => 固定 0%
    const t1 = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0, conceivedDate: null }; });
    t1.ui.open('cycle');
    let ov = overlays(t1.doc)[0];
    assert.equal(byText(ov, '固定').getAttribute('aria-checked'), 'true');
    assert.equal(labelInput(ov, '怀孕概率%').value, '0');
    assert.match(ov.textContent, /当前概率 0% · 固定/);
    assert.match(ov.textContent, /概率只是剧情参数，不是医学数值/);
    byText(ov, '按阶段').dispatch('click');
    await tick();
    assert.deepEqual(t1.api.calls.at(-1), ['updateCycle', { pregnancy: { enabled: true, probability: 0, conceivedDate: null, mode: 'phase' } }], 'switching keeps the old fixed value');
    ov = overlays(t1.doc)[0];
    assert.equal(ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('怀孕概率%')).length, 0, 'fixed input hidden in phase mode');
    const phaseVal = k => byAria(overlays(t1.doc)[0], k + '概率').value;
    assert.deepEqual(['经期', '卵泡期', '排卵期', '黄体期'].map(phaseVal), ['2', '10', '30', '3'], 'defaults from cycle.js');
    // 剧情日 2025-03-10 为经期第 3 天
    assert.match(ov.textContent, /当前概率 2%（经期） · 按阶段/);
    assert.equal(byText(ov, '恢复默认').getAttribute('disabled'), '', 'nothing to reset yet');
    pick(byAria(ov, '经期概率'), '7.5');
    await tick();
    assert.deepEqual(t1.api.calls.at(-1)[1].pregnancy.phaseProbabilities, { period: 0.075 });
    ov = overlays(t1.doc)[0];
    assert.equal(phaseVal('经期'), '7.5');
    assert.match(ov.textContent, /当前概率 7\.5%（经期） · 按阶段/);
    pick(byAria(ov, '排卵期概率'), '150');
    await tick();
    assert.deepEqual(t1.api.calls.at(-1)[1].pregnancy.phaseProbabilities, { period: 0.075, ovulation: 1 }, 'clamped to 0..1, other phases kept');
    t1.api.raw.cycle.pregnancy.phaseProbabilities.extra = 0.5;
    t1.ui.refresh();
    byText(overlays(t1.doc)[0], '恢复默认').dispatch('click');
    await tick();
    assert.deepEqual(t1.api.calls.at(-1)[1].pregnancy.phaseProbabilities, { extra: 0.5 }, 'reset clears only the four phases');
    assert.equal(t1.api.calls.at(-1)[1].pregnancy.mode, 'phase');
    assert.equal(t1.api.calls.at(-1)[1].pregnancy.enabled, true);
    t1.ui.destroy();

    // 缺剧情日：按阶段无法计算；试算 no-date 有说明
    const t2 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null }; });
    t2.api.tryPregnancy = async () => ({ eligible: false, conceived: false, reason: 'no-date' });
    t2.ui.open('cycle');
    ov = overlays(t2.doc)[0];
    assert.match(ov.textContent, /当前概率：缺少剧情日期，无法按阶段计算/);
    byText(ov, '试算一下').dispatch('click');
    await tick();
    assert.equal(overlays(t2.doc)[0].findAll(n => hasCls(n, 'rc-preg-result'))[0].textContent, '试算：无法判定（缺少剧情日期，无法按阶段计算）');
    t2.ui.destroy();

    // 总开关保持关闭时不显示判定方式
    const t3 = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: false, mode: 'phase', probability: 0.2, conceivedDate: null }; });
    t3.ui.open('cycle');
    assert.equal(byText(overlays(t3.doc)[0], '按阶段'), undefined);
    t3.ui.destroy();
});

// ---------- 0.1.8：去掉示例与长解释、周期页内嵌分段选择、怀孕按需展开 ----------
// 把面板里所有折叠和提示词编辑器都展开，确保“看得到的一切”里都没有示例
function expandAll(doc) {
    for (let i = 0; i < 6; i++) {
        const closed = overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && !('open' in n.attributes));
        const edit = byText(overlays(doc)[0], '编辑');
        if (!closed.length && !edit) return;
        for (const d of closed) { d.setAttribute('open', ''); d.open = true; d.dispatch('toggle'); }
        if (edit) edit.dispatch('click');
    }
}

test('0.1.8: calendar, cycle and settings show no fictional samples or example text, even fully expanded', () => {
    const { doc, ui } = setup(s => {
        s.settings.onboardingDone = true; s.settings.smartEnabled = true;
        s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null };
        s.cycle.reactions = [{ name: '腹痛', probability: 0.6 }];
    });
    for (const tab of ['calendar', 'cycle', 'settings']) {
        ui.open(tab);
        expandAll(doc);
        const ov = overlays(doc)[0];
        if (tab === 'calendar') byText(ov, '＋').dispatch('click');
        assert.ok(noSample(overlays(doc)[0]), tab + ': no sample / example');
        assert.doesNotMatch(overlays(doc)[0].textContent, /不会发送）|虚构内容/, tab);
    }
    ui.destroy();
    // 独立 API 编辑框同样不用举例占位
    const t = setupCustom();
    byText(t.ov(), '＋ 添加').dispatch('click');
    assert.ok(noSample(t.ov()), 'connection editor has no example placeholders');
    t.ui.destroy();
});

test('0.1.8: prompt editors start collapsed on all three pages; settings keeps one injection preview with last-assembly check', () => {
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; });
    const get = api.getState;
    api.getState = () => ({ ...get(), requestCheck: { date: 'present', cycle: 'present', anniversaries: 'off', weather: 'missing' } });
    for (const tab of ['calendar', 'cycle', 'settings']) {
        ui.open(tab);
        const ov = overlays(doc)[0];
        assert.equal(promptAreas(ov).length, 0, tab + ': no template editor by default');
        assert.equal(ov.findAll(n => hasCls(n, 'rc-actual')).length, 0, tab + ': no actual preview by default');
        assert.ok(ov.findAll(n => hasCls(n, 'rc-prompt')).every(d => !('open' in d.attributes)), tab + ': prompt folds collapsed');
    }
    const ov = overlays(doc)[0];
    const preview = ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '注入预览');
    assert.equal(preview.length, 1, 'one folded injection preview');
    assert.ok(preview[0].parentNode.tagName === 'DETAILS' && !('open' in preview[0].parentNode.attributes), 'folded by default');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-inject')).length, 1);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-inject-check')).length, 4, 'last assembly once per row');
    for (const kind of ['date', 'cycle', 'anniversaries', 'weather']) {
        assert.equal(injRow(ov, kind).findAll(n => hasCls(n, 'rc-inject-check')).length, 1, kind + ': one assembly check');
    }
    assert.equal(injRow(ov, 'weather').textContent, '天候不写入：暂无天候内容上次组装：未找到');
    ui.destroy();
});

test('0.1.8: off / player / reminders off show only the switch, no explanation, no editor', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'player'; s.settings.anniversaries.enabled = false; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.equal(byText(ov, '仅用户').getAttribute('aria-checked'), 'true');
    assert.equal(promptBox(doc), undefined);
    const mode = ov.findAll(n => hasCls(n, 'rc-mode'))[0];
    assert.equal(mode.findAll(n => hasCls(n, 'rc-hint')).length, 0, 'no hint under modes');
    ui.open('calendar');
    ov = overlays(doc)[0];
    assert.equal(labelInput(ov, '纪念日提醒').checked, false);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-mode')).length, 0, 'reminders off: no mode block');
    const cb = labelInput(ov, '纪念日提醒');
    cb.checked = true; cb.dispatch('change');
    await tick();
    ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-mode')).length, 1, 'reminders on: modes back');
    assert.ok(promptBox(doc), 'and the collapsed prompt view');
    for (const t of ['简短告诉角色', '请角色自然地关心你', '按你写的话告诉角色']) assert.doesNotMatch(ov.textContent, new RegExp(t));
    assert.equal(api.raw.cycle.mode, 'player', 'nothing else rewritten');
    ui.destroy();
});

test('0.1.8: cycle page has no native select; regularity, period preference and month are inline segmented choices', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const noSelect = () => ov().findAll(n => n.tagName === 'SELECT' || n.tagName === 'OPTION').length === 0;
    assert.ok(noSelect(), 'no select on the cycle page');
    // 常用项一屏可见：不在任何折叠里
    const basics = ov().findAll(n => hasCls(n, 'rc-basics'))[0];
    assert.ok(basics && !basics.closest('rc-fold'), 'basics card is not folded');
    for (const a of ['上次经期开始', '规律', '浴血奋战']) assert.ok(byAria(basics, a), a + ' visible in basics');
    assert.ok(basics.findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14').length, 'cycle length visible');
    const reg = byAria(ov(), '规律');
    assert.equal(reg.attributes.role, 'radiogroup');
    assert.deepEqual(reg.children.map(b => b.textContent), ['规律', '偶有波动', '不规律']);
    assert.equal(byText(reg, '规律').getAttribute('aria-checked'), 'true');
    byText(reg, '偶有波动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { regularity: 'occasional' }]);
    assert.equal(byText(byAria(ov(), '规律'), '偶有波动').getAttribute('aria-checked'), 'true');
    // 上次经期：一行年月日，全程无原生 select / 日期框，也没有月历；打开不写入
    const n = api.calls.length;
    anchorHead(ov()).dispatch('click');
    assert.ok(noSelect(), 'anchor editor has no select');
    assert.equal(nativeDate(ov()).length + monthGrids(ov()).length, 0);
    assert.ok(ymdGroup(ov(), '上次经期开始'));
    assert.equal(api.calls.length, n, 'opening never writes');
    // 周期跟剧情日，没有独立的自动/手动
    assert.equal(byAria(ov(), '剧情日期'), undefined, 'no auto/manual switch on the cycle page');
    // 阶段描述、反应、提示词各自收起
    for (const t of ['怎么告诉角色', '阶段描述', '随机反应', '细调概率']) {
        const s = ov().findAll(x => x.tagName === 'SUMMARY' && x.textContent === t)[0];
        assert.ok(s, t + ' fold exists');
        assert.ok(!('open' in s.parentNode.attributes), t + ' collapsed by default');
    }
    assert.equal(ov().findAll(x => x.tagName === 'SUMMARY' && ['高级', '试算'].includes(x.textContent)).length, 0, 'no catch-all advanced fold, try not folded');
    ui.destroy();
});

test('0.1.8: pregnancy off is just a switch; on shows current chance and one-line rule, details on demand, status and reset kept', async () => {
    const t1 = setup(s => { s.settings.onboardingDone = true; });
    t1.ui.open('cycle');
    const card = root => root.findAll(n => hasCls(n, 'rc-preg'))[0];
    let c = card(overlays(t1.doc)[0]);
    assert.equal(c.findAll(n => n.tagName === 'DETAILS').length, 0, 'off: no folds');
    assert.equal(c.findAll(n => hasCls(n, 'rc-hint')).length, 0, 'off: no explanation');
    assert.equal(labelInput(c, '允许怀孕情节').checked, false);
    t1.ui.destroy();

    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    c = card(overlays(doc)[0]);
    const now = c.findAll(n => hasCls(n, 'rc-preg-now'))[0];
    assert.ok(now && !now.closest('rc-fold'), 'current chance outside folds');
    assert.equal(now.textContent, '当前概率 2%（经期） · 按阶段');
    const rule = c.findAll(n => hasCls(n, 'rc-preg-rule'));
    assert.equal(rule.length, 1, 'one rule line');
    assert.equal(rule[0].textContent, '识别到相关情节才判定，同一剧情日不叠加。');
    // 细调在折叠里；试算直接可点，结果单行
    const foldOf = t => c.findAll(n => n.tagName === 'SUMMARY' && n.textContent === t)[0].parentNode;
    assert.ok(byAria(foldOf('细调概率'), '经期概率'), 'phase inputs in 细调');
    assert.ok(byAria(foldOf('细调概率'), '判定方式'), 'mode switch in 细调');
    const tryBtn = byText(c, '试算一下');
    assert.ok(tryBtn && !tryBtn.closest('rc-fold'), 'try is directly visible');
    tryBtn.dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['tryPregnancy']);
    const res = overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-result'));
    assert.equal(res.length, 1);
    assert.equal(res[0].textContent, '试算：没怀上 · 不写入剧情');
    // 已受孕：显示状态和重置，不再显示当前概率与试算
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    c = card(overlays(doc)[0]);
    assert.match(c.textContent, /受孕 2025-03-01 · 预产期 2025-11-22/);
    assert.match(overlays(doc)[0].textContent, /孕 3 周 2 天/);
    assert.equal(c.findAll(n => hasCls(n, 'rc-preg-now')).length, 0);
    assert.equal(byText(c, '试算一下'), undefined);
    byText(c, '重置').dispatch('click');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.conceivedDate, null);
    ui.destroy();
});

test('0.1.8 style: segmented choice follows theme colors; prompt fold and mini calendar drop extra borders; no sample rules', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const seg = /\.rc-seg\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(seg, /background:\s*var\(--rc-soft\)/);
    const on = /\.rc-root \.rc-seg \.rc-btn\.rc-on\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(on, /var\(--rc-accent\)/);
    assert.match(on, /color:\s*var\(--rc-fg\)/);
    assert.doesNotMatch(css, /rc-sample|rc-example/);
    assert.doesNotMatch(/\.rc-fold\.rc-prompt\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border/);
    // 三页同高：面板固定高度，标题不收缩，中间可滚动；内嵌与原生 Popup 都不再把滚动交出去
    const sheet = /\n\.rc-sheet\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(sheet, /(^|\s|;)height:\s*min\(86vh, 86dvh\)/);
    assert.match(/\n\.rc-head\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex:\s*0 0 auto/);
    const body = /\n\.rc-body\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/flex:\s*1 1 auto/, /min-height:\s*0/, /overflow-y:\s*auto/, /overflow-anchor:\s*none/]) assert.match(body, p);
    assert.match(/\.rc-popup \.rc-sheet\s*\{([^}]*)\}/.exec(css)?.[1] || '', /(^|\s|;)height:\s*min\(76vh, 76dvh\)/);
    assert.match(/\.rc-inline \.rc-sheet\s*\{([^}]*)\}/.exec(css)?.[1] || '', /(^|\s|;)height:\s*min\(70vh, 70dvh\)/);
    assert.doesNotMatch(css, /\.rc-(popup|inline) \.rc-body\s*\{[^}]*overflow:\s*visible/, 'body keeps its own scroll in every host');
    assert.match(css, /\.rc-popup > \.rc-sheet\.rc-onboard\s*\{[^}]*height:\s*auto/, 'onboarding popup sizes to content');
});

// ---------- 0.1.8 收尾：谁先发现、切页滚动与折叠、焦点、默认阶段描述、编辑不重复 ----------
test('0.1.8: discovery choice is inline, defaults to random, custom text editable; hidden while pregnancy is off', async () => {
    const off = setup(s => { s.settings.onboardingDone = true; });
    off.ui.open('cycle');
    assert.equal(byAria(overlays(off.doc)[0], '谁先发现'), undefined, 'off: only the switch');
    off.ui.destroy();

    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    const seg = () => byAria(overlays(doc)[0], '谁先发现');
    assert.equal(seg().attributes.role, 'radiogroup');
    assert.deepEqual(seg().children.map(b => b.textContent), ['随机', '自己', '对方', '朋友', '意外', '自定义']);
    assert.equal(byText(seg(), '随机').getAttribute('aria-checked'), 'true', 'default random');
    assert.equal(nativeSelect(overlays(doc)[0]).length, 0);
    byText(seg(), '朋友').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'friend' }]);
    assert.equal(byText(seg(), '朋友').getAttribute('aria-checked'), 'true');
    assert.equal(byAria(overlays(doc)[0], '自定义发现方式'), undefined);
    byText(seg(), '自定义').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'custom' }]);
    const box = byAria(overlays(doc)[0], '自定义发现方式');
    assert.equal(box.attributes.placeholder, '谁、怎样发现');
    pick(box, '  体检时医生说的  ');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discoveryText: '体检时医生说的' }]);
    assert.equal(byAria(overlays(doc)[0], '自定义发现方式').value, '体检时医生说的', 'custom text kept');
    // 受孕后仍可改
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    assert.ok(seg(), 'discovery stays editable after conception');
    ui.destroy();
});

test('0.1.8: each tab remembers its own scroll; folds keep state across tab switches and close/reopen', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    const body = () => overlays(doc)[0].querySelector('rc-body');
    const tab = t => overlays(doc)[0].findAll(n => hasCls(n, 'rc-tab') && n.textContent === t)[0];
    assert.equal(overlays(doc)[0].querySelector('rc-sheet').getAttribute('data-tab'), 'calendar');
    body().scrollTop = 120;
    tab('周期').dispatch('click');
    assert.equal(body().scrollTop, 0, 'new tab starts at its own top');
    body().scrollTop = 40;
    // 展开“随机反应”，原生 details 自己展开，不重建面板
    const sheetBefore = overlays(doc)[0].querySelector('rc-sheet');
    const sum = overlays(doc)[0].findAll(n => n.tagName === 'SUMMARY' && n.textContent === '随机反应')[0];
    sum.parentNode.open = true; sum.parentNode.dispatch('toggle');
    assert.equal(overlays(doc)[0].querySelector('rc-sheet'), sheetBefore, 'toggling a fold does not rebuild');
    assert.equal(body().scrollTop, 40, 'toggling a fold does not jump');
    tab('日历').dispatch('click');
    assert.equal(body().scrollTop, 120, 'calendar scroll restored');
    tab('周期').dispatch('click');
    assert.equal(body().scrollTop, 40, 'cycle scroll restored');
    const isOpen = () => 'open' in overlays(doc)[0].findAll(n => n.tagName === 'SUMMARY' && n.textContent === '随机反应')[0].parentNode.attributes;
    assert.ok(isOpen(), 'fold stays open after switching tabs');
    // 刷新（宿主状态变化）不改滚动与折叠
    ui.refresh();
    assert.equal(body().scrollTop, 40);
    assert.ok(isOpen());
    // 关掉再打开，折叠状态仍保留
    byText(overlays(doc)[0], '×').dispatch('click');
    assert.equal(overlays(doc).length, 0);
    ui.open('cycle');
    assert.ok(isOpen(), 'fold kept after close and reopen');
    ui.destroy();
});

test('0.1.8: rebuilding after a write keeps focus on the same control; switching tabs keeps focus on the tab', async () => {
    const env = withDialogs(makeDocument());
    globalThis.document = env.doc;
    const s = defaultState(); s.settings.onboardingDone = true;
    const api = makeApi(s);
    const ui = mountUI(api); api.bind(ui);
    const { doc } = env;
    ui.open('cycle');
    const reg = () => byAria(overlays(doc)[0], '规律');
    const b = byText(reg(), '偶有波动');
    b.focus();
    b.dispatch('click');
    await tick(); await tick();
    assert.equal(doc.activeElement.textContent, '偶有波动', 'focus restored on the rebuilt button');
    assert.ok(overlays(doc)[0].contains(doc.activeElement));
    const tab = overlays(doc)[0].findAll(n => hasCls(n, 'rc-tab') && n.textContent === '设置')[0];
    tab.focus();
    tab.dispatch('click');
    assert.equal(doc.activeElement.textContent, '设置', 'tab keeps focus after switching');
    assert.ok(overlays(doc)[0].contains(doc.activeElement));
    ui.destroy();
});

test('0.1.8: prompt editor shows either the real preview or the template, never both', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    const d = openPrompt(doc);
    assert.equal(d.findAll(n => hasCls(n, 'rc-actual')).length, 1, 'real preview first');
    assert.equal(promptAreas(d).length, 0);
    byText(d, '编辑').dispatch('click');
    const d2 = promptBox(doc);
    assert.equal(d2.findAll(n => hasCls(n, 'rc-actual')).length, 0, 'editing hides the preview');
    assert.equal(promptAreas(d2).length, 1);
    byText(d2, '取消').dispatch('click');
    assert.equal(promptBox(doc).findAll(n => hasCls(n, 'rc-actual')).length, 1, 'cancel returns to preview');
    ui.destroy();
});

test('0.1.8: default phase descriptions are short and concrete; custom text still wins', async () => {
    const { DEFAULT_DESCRIPTIONS } = await import('../cycle.js');
    for (const [k, v] of Object.entries(DEFAULT_DESCRIPTIONS)) {
        assert.ok(v.length <= 14, k + ' short');
        assert.doesNotMatch(v, /可能|因人而异|角色设定|也可能/, k + ' no hedging');
    }
    assert.match(DEFAULT_DESCRIPTIONS.period, /下腹发胀/);
    assert.match(DEFAULT_DESCRIPTIONS.ovulation, /分泌物增多/);
    assert.match(DEFAULT_DESCRIPTIONS.luteal, /胸部发胀/);
    const info = getCycleInfo({ seed: 's', anchorDate: '2025-03-08', length: 28, periodLength: 5, phaseDescriptions: { period: '自定义' } }, '2025-03-10');
    assert.equal(info.description, '自定义');
});


// ---------- 天候：换角色不串草稿（追加） ----------
test('weather draft is dropped when the current character changes', async () => {
    const wx = (name) => ({ date: '2025-03-10', time: null, people: [
        { id: 'user', name: '我', region: '上海', place: '', room: '', weather: '晴', temperature: 12, simulated: { weather: false, temperature: false }, locks: {} },
        { id: 'character', name, region: '上海', place: '', room: '', weather: '晴', temperature: 12, simulated: { weather: false, temperature: false }, locks: {} },
    ] });
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; s.weather = wx('甲'); });
    api.setWeatherPerson = async (id, patch) => { api.calls.push(['setWeatherPerson', id, JSON.stringify(patch)]); };
    const chip = form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather')[0];
    assert.ok(chip, 'bar has a weather chip');
    assert.equal(chip.textContent, '上海 晴 12°');
    chip.dispatch('click');
    let ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-weather')).length, 1, 'chip opens the weather fold');
    byText(ov, '校正').dispatch('click');
    ov = overlays(doc)[0];
    const regionInputs = root => root.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '地区');
    assert.equal(regionInputs(ov).length, 1);
    const region = regionInputs(ov)[0];
    region.value = '北京';
    region.dispatch('input');
    ui.refresh();
    ov = overlays(doc)[0];
    assert.equal(regionInputs(ov).length, 1, 'draft survives a plain refresh');
    assert.equal(regionInputs(ov)[0].value, '北京');
    api.raw.weather = wx('乙');
    ui.refresh();
    ov = overlays(doc)[0];
    assert.equal(regionInputs(ov).length, 0, 'switching character closes the editor');
    assert.equal(api.calls.filter(c => c[0] === 'setWeatherPerson').length, 0, 'nothing was saved');
});


// ---------- 天候：单日只提交改动字段、恢复整日、同名跨聊天清草稿（追加） ----------
function wxPeople(name, extra = {}) {
    return [
        { id: 'user', name: '我', region: '上海', place: '', room: '', weather: '晴', temperature: 20, simulated: { weather: true, temperature: true }, locks: {}, ...extra },
        { id: 'character', name, region: '上海', place: '', room: '', weather: '晴', temperature: 20, simulated: { weather: true, temperature: true }, locks: {}, ...extra },
    ];
}
function setupWxDay() {
    const env = setup(s => { s.settings.onboardingDone = true; s.weather = { date: '2025-03-10', time: null, people: wxPeople('甲') }; s.weatherChatKey = 'chat-a'; });
    const { api, ui } = env;
    const days = { '2025-03-14': { date: '2025-03-14', time: null, people: wxPeople('甲') } };
    api.getWeatherMonth = ym => (ym === '2025-03' ? structuredClone(days) : {});
    api.setWeatherDay = async (id, date, patch) => {
        api.calls.push(['setWeatherDay', id, date, JSON.stringify(patch)]);
        for (const p of days[date].people) if (p.id === id) p.dayOverride = patch !== null;
        ui.refresh();
    };
    return env;
}
const wxDayBox = doc => overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day'))[0];
const wxDayInput = (doc, label) => wxDayBox(doc).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === label)[0];
function openWxDay(doc) {
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    byText(overlays(doc)[0], '改天气').dispatch('click');
    assert.ok(wxDayBox(doc), 'day editor open');
}
const dayCalls = api => api.calls.filter(c => c[0] === 'setWeatherDay');

test('weather day save sends only edited fields and restore clears the day', async () => {
    const { doc, api, ui } = setupWxDay();
    ui.open('calendar');
    openWxDay(doc);
    assert.equal(wxDayInput(doc, '天气').value, '晴');
    assert.equal(wxDayInput(doc, '室外°C').value, '20');
    // 没改直接保存：不调用，不锁模拟值
    byText(wxDayBox(doc), '保存').dispatch('click');
    await tick();
    assert.equal(dayCalls(api).length, 0, 'unchanged save makes no call');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day')).length, 0);
    // 晴改雪：只带天气，不带模拟温度
    byText(overlays(doc)[0], '改天气').dispatch('click');
    const wxIn = wxDayInput(doc, '天气');
    wxIn.value = '雪'; wxIn.dispatch('input');
    byText(wxDayBox(doc), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(dayCalls(api).length, 1);
    assert.equal(dayCalls(api)[0][1], 'user');
    assert.equal(dayCalls(api)[0][2], '2025-03-14');
    assert.equal(dayCalls(api)[0][3], '{"weather":"雪"}');
    // 清空温度：只传 temperature:null
    byText(overlays(doc)[0], '改天气').dispatch('click');
    const tIn = wxDayInput(doc, '室外°C');
    tIn.value = ''; tIn.dispatch('input');
    byText(wxDayBox(doc), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(dayCalls(api).length, 2);
    assert.equal(dayCalls(api)[1][3], '{"temperature":null}');
    // 有当日覆盖时可恢复：整日传 null
    byText(overlays(doc)[0], '改天气').dispatch('click');
    const restore = byText(wxDayBox(doc), '恢复');
    assert.ok(restore, 'restore shown when day override exists');
    restore.dispatch('click');
    await tick(); await tick();
    assert.equal(dayCalls(api).length, 3);
    assert.equal(dayCalls(api)[2][3], 'null');
});

test('weather drafts clear across chats with the same names and survive same-chat refresh', () => {
    const { doc, api, ui } = setupWxDay();
    ui.open('calendar');
    openWxDay(doc);
    const wxIn = wxDayInput(doc, '天气');
    wxIn.value = '雨'; wxIn.dispatch('input');
    ui.refresh();
    assert.equal(wxDayInput(doc, '天气').value, '雨', 'same chat refresh keeps draft');
    api.raw.weatherChatKey = 'chat-b'; // 人名不变，换了聊天
    ui.refresh();
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day')).length, 0, 'other chat drops day draft');
    byText(overlays(doc)[0], '改天气').dispatch('click'); // 所选日期仍在，直接重新打开
    assert.equal(wxDayInput(doc, '天气').value, '晴', 'fresh value, no leaked draft');
    const again = wxDayInput(doc, '天气');
    again.value = '雾'; again.dispatch('input');
    api.raw.weatherChatKey = null; // 关闭聊天
    ui.refresh();
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day')).length, 0, 'no open chat drops day draft');
    assert.equal(dayCalls(api).length, 0, 'nothing was saved');
});
