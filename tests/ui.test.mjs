import '../scripts/require-test-launcher.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mountUI, describeEvent, eventOnDay, monthGrid, addDays, diffDays, toDays, fromDays, ymdParts, ymdDate, resolveAnchor, defaultStoryYear, notifyUpdate, UPDATE_HINTS } from '../ui.js';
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
// 提示词模板编辑框（不含阶段描述与设置页那条共同叙事提示）
const promptAreas = root => root.findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] !== '阶段描述' && n.attributes['aria-label'] !== '共同叙事提示' && n.attributes['aria-label'] !== '补充识别词');
const byText = (root, text) => root.findAll(n => n.tagName === 'BUTTON' && n.textContent === text)[0];
const hasCls = (n, c) => (' ' + n.className + ' ').includes(' ' + c + ' ');
const overlays = doc => doc.body.children.filter(n => hasCls(n, 'rc-overlay'));
const drawerOf = doc => doc.getElementById('rc_settings');
const slotOf = doc => drawerOf(doc).querySelector('rc-inline');
const obCard = doc => drawerOf(doc).querySelector('rc-ob-slot').querySelector('rc-onboard');
// 打开日历底部浮层（模拟真实点击底部入口按钮；容器支持内嵌 slot 或原生弹窗根）
function openCalSheet(doc, kind, container) {
    const root = container || overlays(doc)[0];
    if (!root || !root.findAll) return null;
    if (!root.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind).length) {
        const entry = root.findAll(n => n.tagName === 'BUTTON' && n.getAttribute('data-cal-sheet') === kind)[0];
        if (!entry) return null;
        entry.dispatch('click');
    }
    const scopeRoot = container || overlays(doc)[0];
    return scopeRoot?.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind)[0] || null;
}
function closeCalSheetInTest(doc, container) {
    const root = container || overlays(doc)[0];
    root?.findAll(n => hasCls(n, 'rc-cal-sheet-close'))[0]?.dispatch('click');
}
function annSheet(doc) { return openCalSheet(doc, 'ann'); }
function evEditBtn(root) { return root?.findAll(n => n.tagName === 'BUTTON' && (hasCls(n, 'rc-ev-edit-btn') || n.getAttribute('data-act') === 'edit-event'))[0]; }
function firstStartLink(root) { return root?.findAll(n => hasCls(n, 'rc-first-start-link'))[0]; }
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
// 怀孕卡只有“亲密与判定”是一行折叠；已有孕情登记是安静文字入口。
const pregFold = (root, label) => root.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-preg-tell')
    && n.findAll(x => hasCls(x, 'rc-tell-k')).some(x => x.textContent === label))[0];
function expandPreg(doc, label) {
    if (label === '已经怀孕？') {
        const entry = byText(overlays(doc)[0], '已经怀孕？直接登记');
        assert.ok(entry, 'preg registration link');
        entry.dispatch('click');
        return overlays(doc)[0];
    }
    const d = pregFold(overlays(doc)[0], label);
    assert.ok(d, 'preg fold: ' + label);
    d.open = true; d.dispatch('toggle');
    return overlays(doc)[0];
}
// 验孕棒一行不折叠：直接点“测一下”（有结果时同一按钮仍叫“测一下”）
const pregPeek = root => root.findAll(n => hasCls(n, 'rc-preg-peek'))[0];
function tapPregTest(doc) {
    const row = pregPeek(overlays(doc)[0]);
    assert.ok(row, 'preg peek row: 验孕棒');
    assert.equal(row.tagName, 'DIV', 'not a fold');
    const one = byText(row, '测一下');
    assert.ok(one, '测一下 button');
    one.dispatch('click');
}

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
    // 与原生魔法棒菜单项同构：i 图标带 extensionsMenuExtensionButton，外层不加 flexGap5，靠原生间距对齐
    const wandEl = doc.getElementById('rc_wand');
    assert.ok(!hasCls(wandEl, 'flexGap5'), 'native menu spacing, no flexGap5');
    assert.ok(hasCls(wandEl, 'list-group-item') && hasCls(wandEl, 'flex-container'));
    assert.equal(wandEl.attributes.tabindex, '0', 'keyboard reachable');
    assert.equal(wandEl.attributes.role, 'button');
    assert.equal(wandEl.children[0].tagName, 'I', 'icon is an <i> like native items');
    assert.ok(hasCls(wandEl.children[0], 'extensionsMenuExtensionButton') && hasCls(wandEl.children[0], 'fa-calendar-days'), 'native 20px centred icon class');
    assert.equal(wandEl.children[1].textContent, '潮汐月信');
    assert.equal(wandEl.findAll(n => n.attributes.style).length + (wandEl.attributes.style ? 1 : 0), 0, 'no hand-tuned offsets');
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

// 新版宿主提供 setupDefaultCycle：引导一屏存好“我的默认周期”
const withSetup = api => { api.setupDefaultCycle = async d => { api.calls.push(['setupDefaultCycle', d]); Object.assign(api.raw.settings, { onboardingDone: true, cycleEnabled: d.cycleEnabled !== false }); api.raw.cycleDefault = { ...d }; }; };
const obInput = (root, label) => root.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === label)[0];
const typeIn = (n, v) => { n.value = String(v); n.dispatch('input'); n.dispatch('change'); };

test('onboarding needs no story date; older host only marks done; skip writes nothing else', async () => {
    const { doc, api } = setup(s => { s.storyDate = null; s.storyYear = '2025'; });
    const ob = obCard(doc);
    assert.equal(nativeDate(ob).length, 0, 'no system date box');
    assert.equal(monthGrids(ob).length, 0, 'no month grid in onboarding');
    assert.equal(ymdGroup(ob, '今天'), undefined, 'no story date to fill');
    assert.equal(obInput(ob, '周期(天)'), undefined, 'older host: no default-cycle form');
    assert.equal(api.calls.length, 0, 'showing the guide never writes');
    byText(ob, '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls, [['updateSettings', { onboardingDone: true, cycleEnabled: true }]]);
    assert.equal(obCard(doc), null);
    assert.equal(overlays(doc).length, 0);

    const t2 = setupReal(null, withSetup);
    byText(obCard(t2.doc), '跳过').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls, [['updateSettings', { onboardingDone: true }]]);
    assert.equal(obCard(t2.doc), null);
});

test('onboarding saves my default cycle in one step without rebuilding while typing', async () => {
    const { doc, api } = setupReal(s => { s.storyDate = null; }, withSetup);
    const ob = obCard(doc);
    assert.equal(obInput(ob, '周期(天)').value, '28');
    assert.equal(obInput(ob, '经期(天)').value, '5');
    assert.equal(obInput(ob, '默认起算日（选填）').value, '');
    typeIn(obInput(ob, '周期(天)'), 32);
    typeIn(obInput(ob, '经期(天)'), 10);
    typeIn(obInput(ob, '默认起算日（选填）'), 22);
    assert.equal(obInput(ob, '波动天数'), undefined);
    byText(ob, '不规律').dispatch('click');
    const days = obInput(ob, '波动天数');
    assert.equal(days.value, '3');
    typeIn(days, 10);
    assert.match(ob.textContent, /周期范围22～42天/);
    const preg = ob.findAll(n => n.tagName === 'LABEL' && n.textContent === '允许怀孕')[0].findAll(n => n.tagName === 'INPUT')[0];
    preg.checked = true; preg.dispatch('change');
    assert.equal(api.calls.length, 0, 'typing only fills the draft');
    assert.ok(obCard(doc) === ob, 'the card is not rebuilt');
    byText(ob, '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls, [['setupDefaultCycle', { mode: 'regular', firstStartDay: 22, length: 32, periodLength: 10, regularity: 'irregular', variationDays: 10, pregnancyEnabled: true, cycleEnabled: true }]]);
    assert.equal(obCard(doc), null);
});

test('onboarding: turning the cycle off hides the default fields and saves only that choice', async () => {
    const { doc, api } = setupReal(null, withSetup);
    const ob = obCard(doc);
    const body = ob.querySelector('rc-ob-cycle');
    assert.ok(body && !body.hidden, 'fields shown while the cycle is on');
    const sw = ob.findAll(n => n.tagName === 'LABEL' && n.textContent === '启用周期')[0].findAll(n => n.tagName === 'INPUT')[0];
    sw.checked = false; sw.dispatch('change');
    assert.equal(body.hidden, true);
    byText(ob, '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls[0][0], 'setupDefaultCycle');
    assert.equal(api.calls[0][1].cycleEnabled, false);
});

test('bar hide persists and wand reopens panel', async () => {
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    // 第一下只变成“隐藏”，不写入；细栏还在
    byText(form, '×').dispatch('click');
    await tick();
    assert.equal(api.calls.filter(c => c[0] === 'updateSettings').length, 0, 'one tap never hides');
    const armed = byText(form, '隐藏');
    assert.ok(armed && armed.attributes['aria-label'] === '再点一次隐藏细栏');
    armed.dispatch('click');
    await tick();
    assert.deepEqual(api.calls[0], ['updateSettings', { barEnabled: false }]);
    assert.equal(form.children.filter(n => hasCls(n, 'rc-bar')).length, 0);
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(overlays(doc).length, 1);
    assert.match(overlays(doc)[0].textContent, /细栏已隐藏/);
    ui.destroy();
});

test('bar ×: the armed state falls back to × after 3 seconds without hiding', async () => {
    const realSet = globalThis.setTimeout;
    const timers = [];
    globalThis.setTimeout = (fn, ms) => { if (ms === 3000) { timers.push(fn); return 0; } return realSet(fn, ms); };
    try {
        const { form, api, ui } = setup(s => { s.settings.onboardingDone = true; });
        byText(form, '×').dispatch('click');
        await tick();
        assert.ok(byText(form, '隐藏'));
        timers.forEach(fn => fn());
        assert.ok(byText(form, '×'), 'back to ×');
        byText(form, '×').dispatch('click');
        await tick();
        assert.equal(api.calls.filter(c => c[0] === 'updateSettings').length, 0, 'a later single tap still only arms');
        ui.destroy();
    } finally { globalThis.setTimeout = realSet; }
});

test('calendar: calibrate date, auto, add/edit/delete events', async () => {
    const { doc, form, api } = setup(s => { s.settings.onboardingDone = true; s.dateMode = 'manual'; });
    byText(form, '3月10日 周一').dispatch('click');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /2025年3月/);
    byText(ov, '+1').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-03-11']);
    ov = overlays(doc)[0];
    const modeSeg = root => root.findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '日期')[0];
    assert.equal(modeSeg(ov).findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '手动', '+1 locks the date (manual)');
    byText(modeSeg(ov), '自动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setDateMode', 'auto']);
    assert.equal(modeSeg(overlays(doc)[0]).findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '自动');

    // 点日历格子 -> 添加纪念日
    ov = overlays(doc)[0];
    ov.findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    ov = overlays(doc)[0];
    assert.equal(byText(ov, '记一笔'), undefined, 'renamed');
    byText(ov, '添加纪念日').dispatch('click');
    ov = overlays(doc)[0];
    const title = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    assert.equal(title.attributes.maxlength,undefined);
    const fullTitle = '白色情人节<script>' + '完整保留标题'.repeat(12);
    title.value = fullTitle;
    title.dispatch('input');
    byText(ov, '保存').dispatch('click');
    await tick();
    const saved = api.calls.at(-1);
    assert.equal(saved[0], 'saveEvent');
    assert.equal(saved[1].title,fullTitle);
    assert.equal(saved[1].date, '2025-03-14');
    assert.equal(saved[1].source, 'manual');
    assert.equal(saved[1].type, 'anniversary');
    assert.ok(saved[1].id);
    ov = overlays(doc)[0];
    assert.ok(ov.findAll(n => n.tagName === 'SCRIPT').length === 0, 'text never becomes markup');

    // 编辑自动事件 -> 变为 manual，id 保留（列表在「纪念日与亲密」浮层内，点铅笔编辑）
    openCalSheet(doc, 'ann');
    const firstEditPencil = evEditBtn(openCalSheet(doc, 'ann'));
    assert.ok(firstEditPencil && firstEditPencil.textContent === '', 'pencil edit icon, no 改 text');
    firstEditPencil.dispatch('click');
    ov = overlays(doc)[0];
    byText(ov, '保存').dispatch('click');
    await tick();
    assert.equal(api.calls.at(-1)[1].id, 'a1');
    assert.equal(api.calls.at(-1)[1].source, 'manual');

    // 删除需二次确认（垃圾桶图标 -> 确认删短文字按钮）
    ov = openCalSheet(doc, 'ann');
    byAria(ov, '删除').dispatch('click');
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
    byAria(openCalSheet(doc, 'ann'), '添加纪念日').dispatch('click');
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
    assert.deepEqual(sum.children.map(n => n.textContent), ['经期'], 'summary: phase only; start date is edited below, not repeated');
    assert.doesNotMatch(sum.textContent, /腹痛|第\s*\d+\s*天|共\s*\d+\s*天|天后/);
    assert.equal(ov.findAll(n => n.tagName === 'B' && n.parentNode && hasCls(n.parentNode, 'rc-desc')).length, 0);
    const len = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '99';
    len.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { length: 90 }]);
    ov = overlays(doc)[0];
    byText(ov, '＋ 添加反应').dispatch('click');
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
    assert.equal(byText(ov, '自定义'), undefined, 'no mode picker');
    assert.equal(byText(ov, '主动关心'), undefined, 'no way to pick between wordings');
    setMode(api, ui, 'care');
    ov = overlays(doc)[0];
    assert.equal(promptAreas(ov).length, 1, 'an old caring wording: one template editor in place');
    assert.match(ov.textContent, /\{内容\}换成实际内容，留空用默认。/);
    const tplHeadBody = ov.findAll(n => hasCls(n, 'rc-tpl-edit-head'))[0]?.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.ok(tplHeadBody && tplHeadBody.hidden === true, '模板说明收在 ⓘ 内且默认收起');
});

// 与宿主 index.js 一致：验孕棒命中时当场把剧情今天登记为受孕日并刷新；未中不留记录
function hostPregnancyTest(api, ui, conceived) {
    api.tryPregnancy = async () => {
        api.calls.push(['tryPregnancy']);
        if (conceived) { api.raw.cycle.pregnancy.conceivedDate = api.raw.storyDate; ui.refresh(); }
        return { eligible: true, conceived, reason: 'evaluated' };
    };
}
// 旧存档选过的说法：界面上不再切换，直接设定后看编辑器跟着走
function setMode(api, ui, m) { api.raw.cycle.mode = m; ui.refresh(); }
function tellOff(ov) { const i = labelInput(ov, '告诉角色周期'); i.checked = false; i.dispatch('change'); }
function tellOn(ov) { const i = labelInput(ov, '告诉角色周期'); i.checked = true; i.dispatch('change'); }
const OUT_OF_STORY = /试算|不写入剧情|可再抽|反复随机|医学|虚构|模拟/;

test('pregnancy: auto judged by host after enabling; pregnancy test registers a hit at once; reset', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: false, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.equal(byText(ov, '验孕棒'), undefined, 'hidden until enabled');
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
    assert.ok(byAria(ov, '说明：验孕棒怎么算'), 'the rules sit next to the test');
    assert.ok(pregPeek(ov) && pregPeek(ov).tagName === 'DIV', 'pregnancy test is one open row, no fold');
    assert.equal(pregFold(ov, '验孕棒'), undefined, 'no 验孕棒 fold to open first');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-preg-result')).length, 0, 'no result before tapping: no spoiler');
    assert.equal(byText(ov, '试算一下'), undefined, 'old name gone');
    assert.doesNotMatch(ov.textContent, OUT_OF_STORY);
    // 未中：只显示暂未怀孕，不写受孕
    tapPregTest(doc);
    await tick();
    assert.deepEqual(api.calls.at(-1), ['tryPregnancy']);
    assert.ok(!api.calls.some(c => c[0] === 'updateCycle' && c[1].pregnancy?.conceivedDate), 'a miss writes nothing');
    const result = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-result'))[0];
    assert.equal(result().textContent, '暂未怀孕');
    assert.ok(result().closest('rc-preg-out'), 'result kept together');
    const btnRow = overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-try'))[0];
    assert.equal(result().closest('rc-preg-peek'), btnRow.closest('rc-preg-peek'), 'result right under the 验孕棒 row');
    // 收起：清掉结果，不再抽、不写
    const callsBefore = api.calls.length;
    byText(overlays(doc)[0], '收起').dispatch('click');
    assert.equal(result(), undefined, '收起 hides the result');
    assert.equal(api.calls.length, callsBefore, '收起 writes nothing');
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '暂未怀孕');
    assert.doesNotMatch(overlays(doc)[0].textContent, OUT_OF_STORY);
    // 更改概率清除结果
    const p = prob(); p.value = '35'; p.dispatch('change');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.probability, 0.35);
    assert.equal(result(), undefined);
    // 剧情换日后旧结果不串到新的一天
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '暂未怀孕');
    api.raw.storyDate = '2025-03-11';
    ui.refresh();
    assert.equal(result(), undefined, 'result belongs to the day it was used');
    api.raw.storyDate = '2025-03-10';
    ui.refresh();
    assert.equal(result(), undefined, 'not revived when the day comes back');
    // 关闭再开启也清除结果
    tapPregTest(doc);
    await tick();
    const cb2 = labelInput(overlays(doc)[0], '允许怀孕情节');
    cb2.checked = false; cb2.dispatch('change');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.enabled, false);
    const cb3 = labelInput(overlays(doc)[0], '允许怀孕情节');
    cb3.checked = true; cb3.dispatch('change');
    await tick();
    assert.equal(result(), undefined, 'toggle clears the result');
    // 命中：宿主当场登记为孕期，卡片显示“已怀孕”、孕期与重置
    hostPregnancyTest(api, ui, true);
    tapPregTest(doc);
    await tick();
    ov = overlays(doc)[0];
    assert.equal(api.raw.cycle.pregnancy.conceivedDate, '2025-03-10', 'hit registered on story today');
    assert.equal(result().textContent, '已怀孕');
    assert.match(ov.textContent, /受孕 2025-03-10/);
    assert.match(ov.textContent, /（3 周 2 天）/);
    assert.ok(byText(ov, '结束孕期'), 'end visible');
    assert.equal(byText(ov, '重置'), undefined, 'old reset button replaced by a confirmed end');
    assert.equal(byText(ov, '验孕棒'), undefined, 'no second test once pregnant');
    assert.doesNotMatch(ov.textContent, OUT_OF_STORY);
    assert.doesNotMatch(ov.textContent, /暂未怀孕/, 'no stale miss');
    // 结束（需确认）后不残留“已怀孕”
    await endPreg(doc);
    assert.equal(api.calls.at(-1)[1].pregnancy.conceivedDate, null);
    assert.equal(api.calls.at(-1)[1].pregnancy.enabled, true);
    assert.equal(result(), undefined, 'end clears the result');
    // 宿主自动判定受孕后同样显示孕期，但不冒出“已怀孕”
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /（3 周 2 天）/);
    assert.match(ov.textContent, /预产期 2025-11-22/);
    assert.equal(result(), undefined, 'auto conception has no test result');
    await endPreg(doc);
    assert.equal(api.calls.at(-1)[1].pregnancy.conceivedDate, null);
});
// 结束孕期：先点“结束孕期”，再选“撤销孕期”（或“宝宝出生了”）；第一步不写入
async function endPreg(doc, choice = '撤销孕期') {
    byText(overlays(doc)[0], '结束孕期').dispatch('click');
    assert.ok(byText(overlays(doc)[0], '撤销孕期') && byText(overlays(doc)[0], '取消'), 'asks to choose');
    byText(overlays(doc)[0], choice).dispatch('click');
    await tick();
}

test('0.1.41 phase-based pregnancy: the card shows today only; the test no longer reads a fertile day', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-testnow')).length, 0, 'no second line about a fertile day');
    assert.doesNotMatch(overlays(doc)[0].textContent, /验孕棒看/);
    ui.destroy();
});
test('0.1.41 pregnancy test (god view): no question and no 记下孕期; no record and a miss read differently; too early names the story day; lines come with plain words', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const result = () => ov().findAll(n => hasCls(n, 'rc-preg-result'))[0];
    const meaning = () => ov().findAll(n => hasCls(n, 'rc-preg-meaning'))[0];
    const when = () => ov().findAll(n => hasCls(n, 'rc-preg-when'))[0];
    const god = () => ov().findAll(n => hasCls(n, 'rc-preg-god'))[0];
    const strip = () => ov().findAll(n => hasCls(n, 'rc-stick'))[0];
    const asked = [];
    let reply = () => ({ eligible: true, conceived: false, reason: 'no-record', line: null });
    api.tryPregnancy = async (...args) => { asked.push(args); return reply(); };
    tapPregTest(doc);
    await tick();
    assert.deepEqual(asked[0], [], 'a tap only reads; no options');
    assert.equal(result().textContent, '暂无亲密记录');
    assert.equal(when().textContent, '近 12 周没有记录。');
    assert.ok(byText(ov(), '去月历补记'), 'no record offers an explicit calendar entry');
    assert.equal(god(), undefined, 'no extra god-view sentence');
    assert.doesNotMatch(ov().textContent, /上帝视角|角色不知道/);
    assert.equal(strip(), undefined, 'no strip without a record');
    for (const t of ['还没有', '有过', '记下孕期', '先不记']) assert.equal(byText(ov(), t), undefined, 'no question and nothing to keep: ' + t);
    // 判过、没怀上：一条线，写明截至哪天判定，并保留剧情里测得准的日子
    reply = () => ({ eligible: true, conceived: false, reason: 'negative', line: 'none', lastDate: '2025-03-08', testableDate: '2025-03-18' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '一条线');
    assert.equal(meaning().textContent, '未怀孕');
    assert.equal(when().textContent, '截至 3月8日 判定未怀孕；3月18日 起结果可靠。');
    assert.equal(strip().attributes['data-line'], 'none');
    assert.ok(hasCls(strip().parentNode, 'rc-anim'), 'lines appear slowly the first time');
    await new Promise(r => setTimeout(r, 450));
    ui.refresh();
    assert.ok(!hasCls(strip().parentNode, 'rc-anim'), 'a redraw does not replay');
    // 有记录但当时没判
    reply = () => ({ eligible: true, conceived: false, reason: 'unjudged', line: null, lastDate: '2025-03-01' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '有记录，未判定');
    assert.match(when().textContent, /3月1日.*不补判/);
    // 怀上了但剧情里还测不出：直接写哪天能测
    reply = () => ({ eligible: true, conceived: true, reason: 'conceived', line: null, conceivedDate: '2025-03-06', testableDate: '2025-03-16', clearDate: '2025-03-20' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '已怀孕，暂测不出');
    assert.equal(when().textContent, '受孕日 3月6日；3月16日 起可测出浅两条线，3月20日 起两条线。');
    assert.equal(strip(), undefined, 'no strip before the story can read it');
    // 淡淡两条线
    reply = () => ({ eligible: true, conceived: true, reason: 'conceived', line: 'faint', conceivedDate: '2025-02-27', testableDate: '2025-03-09', clearDate: '2025-03-13' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '浅两条线');
    assert.equal(meaning().textContent, '已怀孕');
    assert.equal(when().textContent, '受孕日 2月27日；3月9日 起可测出浅两条线，3月13日 起两条线。');
    // 两条线同样明确写受孕日和两档可测日期，不把已确定结果写成“可能”
    reply = () => ({ eligible: true, conceived: true, reason: 'conceived', line: 'clear', conceivedDate: '2025-02-24', testableDate: '2025-03-06', clearDate: '2025-03-10' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '两条线');
    assert.equal(meaning().textContent, '已怀孕');
    assert.equal(when().textContent, '受孕日 2月24日；3月6日 起可测出浅两条线，3月10日 起两条线。');
    // 宿主没给受孕日时不倒推，只显示它确实给出的可测日期
    reply = () => ({ eligible: true, conceived: true, reason: 'conceived', line: 'clear', testableDate: '2025-03-06', clearDate: '2025-03-10' });
    tapPregTest(doc);
    await tick();
    assert.equal(when().textContent, '3月6日 起可测出浅两条线，3月10日 起两条线。');
    assert.doesNotMatch(when().textContent, /受孕日/);
    assert.equal(api.calls.filter(c => c[0] === 'updateCycle').length, 0, 'reading writes nothing');
    // 旧宿主的“太早”照旧能读
    reply = () => ({ eligible: false, conceived: false, reason: 'too-early', testableDate: '2025-03-14' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '太早了，再过4天能测（3月14日）');
    ui.destroy();
});

test('pregnancy result dates only link to a visible current-profile judgement and locate it directly', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    let details = { status: 'record-off', days: [] };
    api.pregnancyDetails = () => details;
    api.tryPregnancy = async () => ({ eligible: true, conceived: true, reason: 'conceived', line: 'faint', conceivedDate: '2025-03-06', testableDate: '2025-03-16', clearDate: '2025-03-20' });
    ui.open('cycle');
    tapPregTest(doc); await tick();
    const ov = () => overlays(doc)[0];
    const when = () => ov().findAll(n => hasCls(n, 'rc-preg-when'))[0];
    assert.equal(when().textContent, '受孕日 3月6日；3月16日 起可测出浅两条线，3月20日 起两条线。', 'nested date content renders as text, never as an object string');
    assert.equal(byAria(when(), '查看3月6日的判定'), undefined, 'record off: pure text, no false entry');
    details = { status: 'ok', days: [{ date: '2025-03-05', sources: ['story'], judged: true }] };
    ui.refresh();
    assert.equal(byAria(when(), '查看3月6日的判定'), undefined, 'no matching visible day: pure text');
    details = { status: 'ok', days: [{ date: '2025-03-06', sources: ['story'], judged: true, probability: 0.2, phase: 'ovulation', protection: 'switch-off' }] };
    ui.refresh();
    const dateLink = byAria(when(), '查看3月6日的判定');
    assert.ok(dateLink, 'matching current-profile day is linked');
    const storyBefore = api.raw.storyDate;
    dateLink.dispatch('click');
    assert.equal(ov().querySelector('rc-sheet').getAttribute('data-tab'), 'cycle', 'goes straight to the judgement list, not calendar first');
    const row = ov().findAll(n => n.attributes['data-preg-date'] === '2025-03-06')[0];
    assert.ok(row && hasCls(row, 'rc-cur'), 'the exact day is located');
    assert.equal(api.raw.storyDate, storyBefore, 'navigation does not change story day');
    assert.ok(!api.calls.some(c => ['updateCycle', 'updateSettings', 'addIntimacy'].includes(c[0])), 'navigation neither writes nor supplements a record');
    ui.destroy();
});

test('no-record pregnancy result only offers calendar supplement while recording is available, and never auto-writes', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    let details = { status: 'record-off', days: [] };
    api.pregnancyDetails = () => details;
    api.tryPregnancy = async () => ({ eligible: true, conceived: false, reason: 'no-record', line: null });
    ui.open('cycle'); tapPregTest(doc); await tick();
    const ov = () => overlays(doc)[0];
    assert.equal(byText(ov(), '去月历补记'), undefined, 'recording off has no unusable supplement entry');
    details = { status: 'no-record', days: [] }; ui.refresh();
    const entry = byText(ov(), '去月历补记');
    assert.ok(entry, 'empty but available recording offers the calendar entry');
    const storyBefore = api.raw.storyDate;
    entry.dispatch('click');
    assert.equal(ov().querySelector('rc-sheet').getAttribute('data-tab'), 'calendar');
    assert.equal(api.raw.storyDate, storyBefore);
    assert.ok(!api.calls.some(c => c[0] === 'addIntimacy'), 'jumping never creates a record');
    ui.destroy();
});

test('pregnancy test: missing story date asks to set it; other refusals show only 暂未怀孕; a result never crosses chats', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; s.weatherChatKey = 'chat-a'; });
    ui.open('cycle');
    api.tryPregnancy = async () => ({ eligible: false, conceived: false, reason: 'disabled' });
    tapPregTest(doc);
    await tick();
    const result = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-result'))[0];
    assert.equal(result().textContent, '暂未怀孕');
    api.tryPregnancy = async () => ({ eligible: false, conceived: false, reason: 'no-date' });
    tapPregTest(doc);
    await tick();
    assert.equal(result().textContent, '先设日期', 'no-date is not reported as 暂未怀孕');
    assert.doesNotMatch(overlays(doc)[0].textContent, /缺少剧情日期，无法判定|无法判定|不写入剧情/);
    api.raw.weatherChatKey = 'chat-b';
    ui.refresh();
    assert.equal(result(), undefined, 'other chat shows no old result');
    ui.destroy();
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

test('纪念日提醒开关已撤掉；告诉角色纪念日在日历纪念日卡里，关闭保留原方式，旧“不告诉”不会被误开', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.remindersEnabled = false; s.events.push({ id: 'b1', title: '约会', date: '2025-03-20', type: 'other' }); s.settings.anniversaries.mode = 'care'; });
    ui.open('settings');
    assert.equal(overlays(doc)[0].findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('纪念日提醒')).length, 0, 'no reminders switch in settings');
    assert.doesNotMatch(overlays(doc)[0].textContent, /纪念日提醒/);
    // 0.1.46-beta.2：旧档隐藏的 remindersEnabled:false 不再挡住细栏近 30 天的提醒，也不重新出现开关
    assert.match(doc.body.findAll(n => hasCls(n, 'rc-bar'))[0].textContent, /约会 10天/);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings' && Object.hasOwn(c[1], 'remindersEnabled')), 'the old value is not rewritten');
    ui.open('calendar');
    const tell = () => annTell(openCalSheet(doc, 'ann'));
    assert.ok(tell().closest('rc-tell-block'), 'same tell block as date and weather');
    assert.ok(byAria(tell().closest('rc-ann-tell'), '怎么告诉角色'), 'one editor, no mode picker');
    assert.equal(byText(tell().closest('rc-ann-tell'), '主动关心'), undefined);
    assert.equal(byText(tell().closest('rc-ann-tell'), '自定义'), undefined);
    assert.equal(tell().checked, true); tell().checked = false; tell().dispatch('change'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { anniversaries: { enabled: false, mode: 'care', customInstruction: '' } }], 'off keeps the way');
    assert.equal(byAria(tell().closest('rc-ann-tell'), '怎么告诉角色'), undefined);
    tell().checked = true; tell().dispatch('change'); await tick();
    assert.equal(api.raw.settings.anniversaries.mode, 'care', 'back on restores the way');
    assert.equal(api.raw.settings.calendarEnabled, true);
    ui.destroy();
    // 旧的“不告诉”（mode:'player'）显示为关；打开时一次写入开与“仅告知”
    const b = setup(s => { s.settings.onboardingDone = true; s.settings.anniversaries.mode = 'player'; });
    b.ui.open('calendar');
    const t2 = annTell(openCalSheet(b.doc, 'ann'));
    assert.equal(t2.checked, false, 'legacy player shown off');
    assert.equal(b.api.calls.filter(c => c[0] === 'updateSettings').length, 0, 'not rewritten on open');
    t2.checked = true; t2.dispatch('change'); await tick();
    assert.deepEqual(b.api.calls.filter(c => c[0] === 'updateSettings'), [['updateSettings', { anniversaries: { enabled: true, mode: 'notice', customInstruction: '' } }]], 'turning it on never decides about card and persona birthdays');
    b.ui.destroy();
});

test('settings: module toggles, preview, smart recognition one switch writes both fields, no per-turn button', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    let ov = overlays(doc)[0];
    const row = (root, kind) => root.findAll(n => n.attributes['data-kind'] === kind)[0];
    assert.equal(row(ov, 'date'), undefined, 'diagnostics are not on the everyday view');
    ov = openAdvanced(doc);
    assert.deepEqual(injParts(row(ov, 'date')), ['日期', '发送', '当前剧情日期：2025-03-10。']);
    assert.deepEqual(injParts(row(ov, 'cycle')), ['周期', '发送', api.getPromptView('cycle', 'notice').actual]);
    assert.deepEqual(injParts(row(ov, 'anniversaries')), ['纪念日', '不发送', '今天没有纪念日']);
    // 会发给角色：日期、周期各一行，开始日并进周期行；状态把描述和反应合成一行
    const sendBox = ov.findAll(n => hasCls(n, 'rc-sendview'))[0];
    assert.ok(sendBox && hasCls(sendBox.parentNode, 'rc-control'), 'lower half of the same control card');
    assert.ok(!sendBox.closest('rc-fold'), 'always visible');
    assert.deepEqual(profileText(ov, 'date'), ['2025年3月10日 周一']);
    assert.deepEqual(profileText(ov, 'cycle'), ['经期 · 第3天（3月8日开始）']);
    assert.equal(profileOf(ov, 'period-start'), undefined, 'start date not repeated on its own row');
    assert.equal(profileOf(ov, 'next-period'), undefined, 'no next date: not listed');
    assert.deepEqual(profileText(ov, 'state'), ['<b>x</b>；腹痛'], 'one 状态 line, text only');
    assert.equal(profileOf(ov, 'state').findAll(n => hasCls(n, 'rc-profile-k'))[0].textContent, '状态');
    assert.equal(profileOf(ov, 'reactions'), undefined, 'reactions merged into 状态');
    assert.equal(profileOf(ov, 'anniversaries'), undefined, 'nothing today: not listed');
    assert.doesNotMatch(sendBox.textContent, /附：/, 'default templates add nothing');
    assert.doesNotMatch(profileOf(ov, 'date').textContent, /准备写入|当前剧情日期/);
    assert.equal(ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '发给角色').length, 0, 'sending is decided on each page');
    for (const t of ['启用潮汐月信', '聊天日期', '天候', '纪念日', '周期', '细栏', '剧情状态栏']) {
        assert.ok(ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(t)).length, t);
    }
    // 各项告知与周期共享不在设置页：日期回日历日期区，共享与方案在周期页
    for (const t of ['纪念日提醒', '告诉角色日期', '同一玩家人设共享周期', '进阶模式', 'ABO 模式']) {
        assert.equal(ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(t)).length, 0, t + ' not in settings');
    }
    // 旧版关过总开关：设置页写明暂停，并能一键恢复
    api.raw.settings.injectEnabled = false; ui.refresh();
    ov = overlays(doc)[0];
    assert.match(ov.findAll(n => hasCls(n, 'rc-inject-off'))[0].textContent, /现在暂停发给角色。/);
    byText(ov, '恢复发送').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { injectEnabled: true }]);
    ov = overlays(doc)[0];
    assert.equal(byText(ov, '识别一次'), undefined, 'no per-turn button');
    const sm = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '开启智能识别（强烈推荐）')[0].findAll(n => n.tagName === 'INPUT')[0];
    assert.equal(sm.checked, false);
    sm.checked = true; sm.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartEnabled: true, smartAutoEnabled: true }], 'one write for both fields');
    api.raw.settings.smartAutoEnabled = true; ui.refresh();
    ov = overlays(doc)[0];
    const sel = ov.findAll(n => n.tagName === 'SELECT' && !hasCls(n, 'rc-smart-thinking')).at(-1);
    assert.deepEqual(sel.children.map(o => o.value), ['', 'p1']);
    for (const gone of ['识别一次', '确认发送']) assert.equal(byText(ov, gone), undefined, gone);
    assert.doesNotMatch(ov.textContent, /(?<!不额外)收费|最近 4 条|读取范围|仅在你确认后/);
    const smartInfo = byAria(ov, '说明：智能识别');
    const smartInfoBody = smartInfo.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.ok(smartInfo.closest('rc-explained'), 'the info button shares the switch row');
    assert.equal(smartInfoBody.hidden, true, 'long explanation is folded');
    assert.match(smartInfoBody.textContent, /每轮内容通常分两次发给所选模型，可能计费/);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-smart-cost'))[0].textContent, '可能计费', 'only the short cost warning stays visible beside the switch');
    const callsBeforeInfo = api.calls.length;
    smartInfo.dispatch('click');
    assert.equal(api.calls.length, callsBeforeInfo, 'opening info does not toggle or request');
    assert.equal(sm.checked, true);
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'), 'the page never calls the model itself');
    const sm2 = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '开启智能识别（强烈推荐）')[0].findAll(n => n.tagName === 'INPUT')[0];
    sm2.checked = false; sm2.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartEnabled: false, smartAutoEnabled: false }]);
});

test('disabled plugin hides bar; api errors shown, not thrown', async () => {
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.enabled = false; s.dateMode = 'manual'; });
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
    assert.ok(byText(obCard(doc), '保存并开始'), 'onboarding remains in extension settings while panel closed');
    ui.destroy();
    for (const t of ['keydown', 'click', 'change']) assert.equal((doc.listeners[t] || []).length, 0, t + ' listener removed');
});


test('works with real cycle.js shapes (phase keys, 0..1 probabilities, pregnancy)', async () => {
    const { getCycleInfo, buildInjection, evaluatePregnancy } = await import('../cycle.js');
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
    // 与 index.js 一致：验孕棒和自动判定用同一抽签（同聊天、同人设、同剧情日），命中当场登记为受孕日
    const opportunity = () => ({ date: api.raw.storyDate, id: `chat:persona:${api.raw.storyDate}` });
    api.tryPregnancy = async () => {
        api.calls.push(['tryPregnancy']);
        const r = evaluatePregnancy(api.raw.cycle, opportunity());
        if (r.conceived) { api.raw.cycle.pregnancy.conceivedDate = api.raw.storyDate; ui.refresh(); }
        return r;
    };
    const ui = mountUI(api);
    api.bind(ui);
    const bar = env.form.children[0];
    assert.match(bar.textContent, /经期 · 距卵泡期约3天/);
    assert.ok(hasCls(bar.findAll(n => hasCls(n, 'rc-cycle'))[0], 'rc-period'));
    ui.open('cycle');
    let ov = overlays(env.doc)[0];
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '反应')[0].value, '困倦');
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '概率')[0].value, '100');
    // 同日同概率：再次判定结果相同
    const first = evaluatePregnancy(api.raw.cycle, opportunity());
    assert.deepEqual(evaluatePregnancy(api.raw.cycle, opportunity()), first, 'same day and chance give the same result');
    assert.equal(first.conceived, true);
    tapPregTest(env.doc);
    await tick();
    ov = overlays(env.doc)[0];
    assert.equal(api.raw.cycle.pregnancy.conceivedDate, '2025-03-10', 'hit is registered at once');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-preg-result'))[0].textContent, '已怀孕');
    assert.match(ov.textContent, /（2 周 0 天）/);
    assert.match(ov.textContent, /预产期 2025-12-01/);
    assert.doesNotMatch(ov.textContent, /试算|不写入剧情|虚构/);
    ui.open('settings');
    ov = overlays(env.doc)[0];
    const cycleProfile = ov.findAll(n => n.attributes['data-profile'] === 'cycle')[0];
    assert.ok(cycleProfile, 'cycle shown in the profile');
    // 发送档案按真实 actual：有孕周时默认提示始终给模型精确周天（不足一个月也一样）；档案页上面已核对精确周天
    const sentCycle = api.getPromptView('cycle', 'notice').actual;
    assert.match(sentCycle, /2\s*周\s*0\s*天/, 'default prompt sends the exact weeks and days');
    assert.match(cycleProfile.textContent, /约孕 1 个月（2 周 0 天） · 孕早期/, 'profile follows the conceived state as actually sent');
    assert.equal(profileOf(ov, 'next-period'), undefined, 'no period dates while pregnant');
    const info = getCycleInfo(api.raw.cycle, api.raw.storyDate);
    assert.deepEqual(profileText(ov, 'state'), [info.pregnancy.description.replace(/[。.]+$/, '')], 'state is the pregnancy stage description, not a cycle phase');
    assert.doesNotMatch(profileOf(ov, 'state').textContent, /经期|排卵|腹痛/);
    assert.doesNotMatch(ov.textContent, /虚构|剧情生理/);
    ui.destroy();
});

test('onboarding without open chat still finishes; a host error is shown where the user clicked', async () => {
    const { doc, api } = setupReal(s => { s.storyDate = null; }, withSetup);
    byText(obCard(doc), '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.settings.onboardingDone, true);
    assert.equal(overlays(doc).length, 0);
    const t2 = setupReal(s => { s.storyDate = null; }, a => { a.setupDefaultCycle = async () => { throw new Error('设置暂时保存不了'); }; });
    byText(obCard(t2.doc), '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.match(drawerOf(t2.doc).textContent, /设置暂时保存不了/, 'error shown in the extension settings');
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
    byText(form, '设定日期').dispatch('click');
    const d = topDialog(doc);
    assert.ok(isPanel(d));
    assert.match(d.textContent, /未设定/);
    for (const tab of ['周期', '设置', '日历']) {
        byText(d, tab).dispatch('click');
        assert.equal(topDialog(doc), d, tab + ' keeps same dialog');
        const explanatory = d.textContent.replace('失败默认不重试，可在识别参数里设置自动重试。', '')
            .replace('失败或没给出结果时不改用关键词识别。', '')
            .replace('前置失败或超时照常生成。', '')
            .replace('失败或超时不会卡住主聊天，也不会改用本地关键词或旧状态。', '');
        assert.doesNotMatch(explanatory, /无法显示|失败/, tab);
    }
});

test('native onboarding popup gives way to the panel and returns; Esc only hides it', async () => {
    const env = setupReal();
    const { doc, api } = env;
    const pops = installNativePopup(doc);
    env.ui.refresh();
    assert.equal(pops.length, 1);
    assert.ok(byText(pops[0].dlg, '保存并开始'), 'onboarding shown through native Popup');
    // 引导沿用原有滚动行为，不被主面板的 containment 影响
    assert.equal(pops[0].opts.allowVerticalScrolling, true, 'onboarding keeps native vertical scrolling');
    assert.equal(hasCls(pops[0].dlg, 'rc-native-contained'), false, 'onboarding dialog not contained');
    assert.equal(doc.topLayer.length, 0, 'no self-built modal');
    doc.getElementById('rc_wand').dispatch('click');
    await tick();
    assert.equal(pops.length, 1, 'onboarding closed, never stacked with panel');
    assert.ok(isPanel(pops[0].dlg));
    byText(pops[0].dlg, '×').dispatch('click');
    await tick();
    assert.equal(pops.length, 1);
    assert.ok(byText(pops[0].dlg, '保存并开始'), 'onboarding returns after panel closes');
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
    assert.match(topDialog(t2.doc).textContent, /启用潮汐月信/);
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
    const { doc, ui } = setupReal(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    let d = topDialog(doc);
    // 先展开折叠（日历天候已常显，改用周期页仍存在的“谁先发现 · 概率”折叠），再输入模板草稿，最后由宿主事件触发刷新
    const fold = d.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-preg-tune'))[0];
    fold.open = true; fold.dispatch('toggle');
    const area = d.findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '提示词模板')[0];
    area.focus();
    area.value = '初雪{内容}';
    area.dispatch('input');
    ui.refresh(); // 宿主事件触发的刷新
    assert.equal(topDialog(doc), d, 'same dialog reused');
    const now = doc.activeElement;
    assert.equal(now.tagName, 'TEXTAREA');
    assert.equal(now.attributes['aria-label'], '提示词模板');
    assert.ok(d.contains(now), 'focus stays inside panel');
    assert.equal(now.value, '初雪{内容}');
    assert.equal(d.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-preg-tune'))[0].getAttribute('open'), '', 'fold stays open');
    // 日历页纪念日草稿同样保留焦点与已输入内容
    ui.open('calendar');
    d = topDialog(doc);
    byAria(openCalSheet(doc, 'ann', d), '添加纪念日').dispatch('click');
    const title = d.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
    title.focus(); title.value = '初雪'; title.dispatch('input');
    ui.refresh();
    assert.equal(doc.activeElement.attributes.placeholder, '纪念日名称');
    assert.equal(doc.activeElement.value, '初雪');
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
    const main = byText(drawer, '打开潮汐月信');
    const settingsBtn = byText(drawer, '设置');
    main.focus();
    const ev = main.dispatch('click');
    assert.ok(ev.stopped, 'click is not passed on to theme/host handlers');
    assert.equal(overlays(doc).length, 0, 'no overlay');
    assert.equal(doc.topLayer.length, 0, 'no modal');
    const slot = slotOf(doc);
    assert.ok(isPanel(slot), 'full panel rendered below the drawer buttons');
    assert.equal(slot.parentNode, main.parentNode.parentNode, 'inside the same drawer');
    assert.equal(byText(drawer, '收起潮汐月信'), main, 'button node kept, only text changes');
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
    const inj = slot.findAll(n => n.tagName === 'LABEL' && n.textContent === '细栏')[0].findAll(n => n.tagName === 'INPUT')[0];
    inj.checked = false; inj.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { barEnabled: false }]);
    assert.ok(isPanel(slotOf(doc)), 'stays open after host refresh');
    assert.equal(byText(drawer, '收起潮汐月信'), main);
    // 关闭后焦点回到按钮；开关可反复进入
    slot.findAll(n => hasCls(n, 'rc-tab'))[0].focus();
    byText(slot, '×').dispatch('click');
    assert.equal(slot.childNodes.length, 0);
    assert.equal(doc.activeElement, main);
    assert.equal(main.textContent, '打开潮汐月信');
    for (let i = 0; i < 3; i++) {
        main.dispatch('click');
        assert.ok(isPanel(slotOf(doc)), 'reopen ' + i);
        main.dispatch('click');
        assert.equal(slotOf(doc).childNodes.length, 0, 'collapse ' + i);
    }
    assert.equal(drawerOf(doc).findAll(n => n.tagName === 'BUTTON' && n.textContent === '打开潮汐月信')[0], main);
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
    byText(clone, '打开潮汐月信').dispatch('click');
    assert.equal(hijacked, 0, 'delegated in capture phase before theme handler');
    assert.ok(isPanel(clone.querySelector('rc-inline')), 'panel renders inside the clone that was clicked');
    assert.equal(byText(clone, '收起潮汐月信').tagName, 'BUTTON');
    ui.refresh();
    assert.equal(doc.documentElement.findAll(n => n.id === 'rc_settings').length, 1, 'no duplicate drawer');
    // 宿主整体替换扩展设置容器：刷新后重新挂回
    const fresh = doc.createElement('div'); fresh.setAttribute('id', 'extensions_settings2');
    host.parentNode.insertBefore(fresh, host); host.remove();
    ui.refresh();
    assert.equal(drawerOf(doc).parentNode, fresh);
    assert.ok(isPanel(slotOf(doc)), 'open inline panel kept after remount');
    byText(drawerOf(doc), '收起潮汐月信').dispatch('click');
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
    // 主面板：关掉宿主的纵向滚动参数，整条弹窗链加专用类，只有 .rc-body 滚（避免右侧两根粗长条）
    assert.equal(p.opts.allowVerticalScrolling, false, '主面板不让 .popup-content 再出一条外层滚动');
    assert.ok(hasCls(p.content, 'rc-native-contained'), 'host tagged for the contained chain');
    assert.ok(hasCls(p.dlg, 'rc-native-contained'), 'dialog layer tagged');
    assert.equal(overlays(doc).length, 0, 'no self-built dialog');
    assert.equal(doc.topLayer.length, 0);
    // 已打开时再点：复用同一个弹窗，只切换内容
    byText(form, '经期 · 第3天').dispatch('click');
    assert.equal(pops.length, 1);
    assert.equal(pops.created.length, 1);
    assert.match(p.dlg.textContent, /上次经期开始/);
    byText(p.dlg, '设置').dispatch('click');
    assert.match(p.dlg.textContent, /启用潮汐月信/);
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
    byText(drawerOf(doc), '打开潮汐月信').dispatch('click');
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

test('原生主弹窗：真实 popup-body>popup-content>host 中间层都被标记，父容器与酒馆根不被污染', async () => {
    const env = setupReal(s => { s.settings.onboardingDone = true; });
    const { doc } = env;
    const created = [];
    class WrappedPopup {
        constructor(content, type, input, opts) {
            this.content = content; this.opts = opts;
            this.dlg = doc.createElement('dialog'); this.dlg.className = 'popup'; this.dlg.setAttribute('open', '');
            const body = doc.createElement('div'); body.className = 'popup-body';
            const pc = doc.createElement('div'); pc.className = 'popup-content';
            body.appendChild(pc); pc.appendChild(content); this.dlg.appendChild(body);
            created.push(this);
        }
        show() { doc.body.appendChild(this.dlg); return new Promise(r => { this.resolve = r; }); }
        complete() { return Promise.resolve(); }
        completeCancelled() { return Promise.resolve(); }
    }
    globalThis.SillyTavern = { getContext: () => ({ Popup: WrappedPopup, POPUP_TYPE: { TEXT: 1, DISPLAY: 4 } }) };
    doc.getElementById('rc_wand').dispatch('click');
    await tick();
    assert.equal(created.length, 1);
    const p = created[0];
    assert.equal(p.opts.allowVerticalScrolling, false, '主面板关外层滚动');
    assert.ok(hasCls(p.content, 'rc-native-contained'), 'host tagged');
    assert.ok(hasCls(p.dlg, 'rc-native-contained'), 'dialog tagged');
    const pc = p.content.parentNode, pb = pc.parentNode;
    assert.ok(pc && hasCls(pc, 'rc-native-contained'), 'popup-content tagged');
    assert.ok(pb && hasCls(pb, 'rc-native-contained'), 'popup-body tagged');
    assert.equal(hasCls(doc.body, 'rc-native-contained'), false, 'does not tag tavern root');
    env.ui.destroy();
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
        byText(form, '隐藏').dispatch('click');
        await tick();
        const msg = drawerOf(doc).querySelector('rc-drawer-msg');
        assert.equal(msg.hidden, false);
        assert.match(msg.textContent, /出错了：保存失败/);
        // 下一次成功操作清掉提示
        byText(drawerOf(doc), '打开潮汐月信').dispatch('click');
        assert.equal(msg.hidden, true);
    } finally { delete globalThis.toastr; }
});

// ---------- 0.1.3：文案、经期月日选择、独立 API ----------
// 纪念日卡里的开关看得见的字是“告诉角色”，读屏名称写明“告诉角色纪念日”
const annTell = root => root?.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '告诉角色纪念日')[0];
const labelInput = (root, text) => root?.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(text))[0]?.findAll(n => n.tagName === 'INPUT')[0];
const byAria = (root, label) => root.findAll(n => n.attributes['aria-label'] === label)[0];
// 日历页天候常显：没有折叠标题与箭头，内容直接在
function weatherShown(doc) {
    const box = overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    assert.ok(box, 'weather card on the calendar page');
    assert.notEqual(box.tagName, 'DETAILS');
    assert.equal(box.findAll(n => n.tagName === 'SUMMARY' && !hasCls(n, 'rc-tell-sum')).length, 0, 'no fold head; only the one-line 显示 / 告诉角色 rows fold');
    assert.ok(box.findAll(n => hasCls(n, 'rc-wx-head')).length === 1, 'content shown directly');
    return box;
}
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

function typeMd(root, label, m, d) {
    const g = ymdGroup(root, label);
    assert.ok(g, 'md group ' + label);
    for (const [k, v] of [['月', m], ['日', d]]) {
        const n = g.findAll(x => x.tagName === 'INPUT' && x.attributes['aria-label'] === k)[0];
        n.value = String(v); n.dispatch('input');
    }
}

test('last period: month/day only, story today prefilled, saved as the nearest date not after story today; no system or big calendar, open is not a write', async () => {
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
    assert.equal(byAria(anchor, '年'), undefined, 'no year box');
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['3', '10'], 'story today prefilled');
    // 12月20日晚于剧情今天（3月10日）所在年的同一天：按上一年
    typeMd(ov, '上次经期开始', 12, 20);
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-anchor'))[0], anchor, 'typing keeps the same nodes');
    assert.equal(api.calls.length, 0);
    byText(anchor, '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: '2024-12-20' }]);
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /上次经期开始 12月20日/);
    assert.doesNotMatch(ov.textContent, /上次经期开始 2024/);
    assert.equal(ymdGroup(ov, '上次经期开始'), undefined, 'closes after saving');
    // 再次打开：已存日期优先
    anchorHead(ov).dispatch('click');
    ov = overlays(doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['12', '20']);
    // 同年更早的日子留在本年
    typeMd(ov, '上次经期开始', 3, 1);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: '2025-03-01' }]);
    // 一键剧情今天
    anchorHead(overlays(doc)[0]).dispatch('click');
    byText(overlays(doc)[0], '今天').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: '2025-03-10' }]);
    // 清除
    anchorHead(overlays(doc)[0]).dispatch('click');
    byText(overlays(doc)[0], '清除').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { anchorDate: null }]);
    assert.match(overlays(doc)[0].textContent, /上次经期开始 未填/);
});

test('last period: saved record not overwritten by story; Feb 30 rejected, Feb 29 finds the nearest leap year; no story date asks to set it first; cancel no write', async () => {
    const { nearestMonthDay } = await import('../ui.js');
    assert.equal(nearestMonthDay(1, 5, '2025-01-10'), '2025-01-05');
    assert.equal(nearestMonthDay(12, 28, '2025-01-05'), '2024-12-28', 'across the year');
    assert.equal(nearestMonthDay(2, 29, '2025-03-10'), '2024-02-29', 'nearest leap year');
    assert.equal(nearestMonthDay(2, 29, '2024-02-28'), '2020-02-29');
    assert.equal(nearestMonthDay(2, 30, '2025-03-10'), null);
    assert.equal(nearestMonthDay(5, 6, null), null, 'no story date, no year guessed');
    assert.equal(nearestMonthDay(6, 13, '0417-07-01'), '0417-06-13', 'era year kept');
    assert.equal(nearestMonthDay(6, 13, '2000-05-12'), '1999-06-13', 'filled internal year used, never a real year');
    const t1 = setup(s => { s.settings.onboardingDone = true; });
    t1.ui.open('cycle');
    anchorHead(overlays(t1.doc)[0]).dispatch('click');
    t1.api.raw.storyDate = '2025-04-02'; // 剧情推进
    t1.ui.refresh();
    let ov = overlays(t1.doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['3', '8'], 'saved anchor stays');
    assert.equal(t1.api.calls.length, 0, 'story change never rewrites the saved anchor');
    typeMd(ov, '上次经期开始', 2, 30);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    assert.equal(t1.api.calls.length, 0, 'invalid date not saved');
    assert.match(overlays(t1.doc)[0].textContent, /请填写有效的月日/);
    const n = t1.api.calls.length;
    byText(overlays(t1.doc)[0].findAll(n => hasCls(n, 'rc-anchor'))[0], '取消').dispatch('click');
    assert.equal(t1.api.calls.length, n);
    assert.equal(ymdGroup(overlays(t1.doc)[0], '上次经期开始'), undefined);

    const t3 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.storyYear = '2031'; s.cycle.anchorDate = null; });
    t3.ui.open('cycle');
    anchorHead(overlays(t3.doc)[0]).dispatch('click');
    ov = overlays(t3.doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['', ''], 'no year or real date default');
    assert.equal(byText(ov, '今天'), undefined);
    assert.ok(byText(ov, '去设日期'), 'leads to setting the story date');
    typeMd(ov, '上次经期开始', 5, 6);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.ok(!t3.api.calls.some(c => c[0] === 'updateCycle'), 'no year guessed, nothing written');
    assert.match(overlays(t3.doc)[0].textContent, /先设日期/);
});

test('plain Chinese copy: tell-character modes, sharing, pregnancy wording', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.15, conceivedDate: null }; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /告诉角色周期会告诉/, 'one-line 告诉角色周期 row says it is on');
    assert.ok(hasCls(ov.findAll(n => n.attributes['data-tell'] === 'tell:cycle')[0].findAll(n => hasCls(n, 'rc-tell-v'))[0], 'rc-on'), 'and lights up');
    assert.doesNotMatch(ov.textContent, /写入方式|剧情模拟|健康/);
    assert.ok(labelInput(ov, '告诉角色周期'), 'one switch');
    assert.equal(byText(ov, '仅用户'), undefined, 'old wording gone');
    assert.ok(ov.findAll(n => hasCls(n, 'rc-preg')).length, 'pregnancy card');
    assert.equal(labelInput(ov, '允许怀孕情节').checked, true, 'existing data kept');
    assert.equal(labelInput(ov, '怀孕概率%').value, '15', 'probability from host');
    assert.ok(byAria(ov, '说明：验孕棒怎么算'), 'rules are one tap away');
    assert.doesNotMatch(ov.textContent, /同一剧情日重复判定/);
    tellOff(ov);
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { mode: 'player' }]);
    assert.equal(promptBox(doc), undefined, 'player: no editor');
    assert.doesNotMatch(overlays(doc)[0].textContent, /不向角色发送该项|本项不发送给角色/, 'player: no explanation');
    ui.open('settings');
    ov = overlays(doc)[0];
    assert.doesNotMatch(ov.textContent, /Persona/i);
    // 共享周期属于周期：在周期页底部
    ui.open('cycle');
    ov = overlays(doc)[0];
    assert.doesNotMatch(ov.textContent, /Persona/i);
    assert.match(ov.findAll(n => hasCls(n, 'rc-share'))[0].textContent, /同一玩家人设共享周期/);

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
    s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true;
    stateMut?.(s);
    const api = withCustomApi(makeApi(s), rows);
    const ui = mountUI(api);
    api.bind(ui);
    ui.open('settings');
    return { ...env, api, ui, ov: () => overlays(env.doc)[0] };
}
const leaks = (root, secret) => root.findAll(n => n.textContent.includes(secret) || Object.values(n.attributes).some(v => v.includes(secret)) || String(n.value).includes(secret));
// 独立 API 编辑卡（含 名称 输入框的 rc-edit）
const connEdit = root => root.findAll(n => hasCls(n, 'rc-edit') && n.findAll(x => x.tagName === 'LABEL' && x.textContent.startsWith('地址')).length)[0];
const browseSmartSource = (root, label) => byText(byAria(root, '连接方式'), label).dispatch('click');

test('custom API: add with hidden key and remember on by default, select, exact target before sending', async () => {
    const { api, ov } = setupCustom();
    browseSmartSource(ov(), '独立 API');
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
    // 设置页还有共同叙事提示的“保存”：限定在连接编辑卡里点
    byText(connEdit(ov()), '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['saveCustomConnection', { name: '识别专用', url: 'https://api.example.com/v1', model: 'mini-1', rememberKey: true, key: 'sk-SECRET-123' }]);
    assert.equal(leaks(ov(), 'SECRET').length, 0, 'key never echoed after save');
    assert.match(ov().textContent, /mini-1 · api\.example\.com · 已存密钥/);
    const sel = ov().findAll(n => n.tagName === 'SELECT' && !hasCls(n, 'rc-smart-thinking')).at(-1);
    assert.deepEqual(sel.children.map(o => o.value), ['__none__', 'ruchang-custom:1'], 'independent connection is listed once in its own group');
    byText(ov(), '选用').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartProfileId: 'ruchang-custom:1' }]);
    assert.match(ov().textContent, /使用中/);
    assert.equal(byText(ov(), '识别一次'), undefined, 'no per-turn button');
});

test('smart source groups browse without switching; only an explicitly selected valid source can test', async () => {
    const t = setupCustom(s => { s.settings.smartProfileId = 'p1'; }, [{ id: 'ruchang-custom:one', name: '独立一', url: 'https://one.invalid/v1', model: 'm', key: 'k' }]);
    const { api, ui, doc } = t;
    const ov = t.ov;
    const tests = [];
    let pending;
    api.testSmartConnection = () => { tests.push(api.raw.settings.smartProfileId); pending = deferred(); return pending.p; };
    ui.refresh();
    const sourceTabs = byAria(ov(), '连接方式');
    assert.deepEqual(sourceTabs.children.map(n => n.textContent), ['酒馆 API', '独立 API']);
    const connectionRow = ov().findAll(n => hasCls(n, 'rc-smart-connection'))[0];
    assert.equal(connectionRow.parentNode, sourceTabs.parentNode, 'connection selector has its own row after the tabs');
    assert.deepEqual(connectionRow.children.map(n => n.tagName), ['SPAN', 'SELECT']);
    assert.doesNotMatch(ov().textContent, /使用酒馆已有连接/);
    browseSmartSource(ov(), '独立 API');
    assert.equal(api.raw.settings.smartProfileId, 'p1', 'browsing does not switch the real connection');
    assert.doesNotMatch(ov().textContent, /在插件内单独配置/);
    assert.equal((ov().textContent.match(/这组尚未选用/g) || []).length, 1, 'selection warning is not duplicated');
    const disabledTest = byText(ov(), '测试连接');
    assert.equal(disabledTest.disabled, true);
    disabledTest.dispatch('click');
    assert.equal(tests.length, 0, 'an unselected group cannot test another connection');
    const connection = ov().findAll(n => n.tagName === 'SELECT' && n.parentNode?.textContent.startsWith('使用连接'))[0];
    pick(connection, 'ruchang-custom:one');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartProfileId: 'ruchang-custom:one' }]);
    const testButton = byText(ov(), '测试连接');
    const testInfo = byAria(ov(), '说明：测试连接');
    const testHelp = testInfo.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    const testLine = testButton.parentNode;
    assert.equal(testLine.children.indexOf(testInfo.parentNode), testLine.children.indexOf(testButton) + 1, 'ⓘ sits immediately right of the test button');
    assert.equal(testHelp.hidden, true);
    assert.match(testHelp.textContent, /仅发一条示例消息.*不会发送真实聊天内容.*可能产生一次费用/);
    assert.equal(ov().findAll(n => hasCls(n, 'rc-smart-test-cost'))[0].textContent, '可能计费');
    testInfo.dispatch('click');
    assert.equal(testHelp.hidden, false);
    assert.equal(tests.length, 0, 'test info never sends a request');
    byText(ov(), '测试连接').dispatch('click');
    await tick();
    assert.deepEqual(tests, ['ruchang-custom:one'], 'test uses the explicitly selected current connection');
    pending.resolve({ status: 'ok' });
    await tick(); await tick();
    const testRow = byText(ov(), '测试连接').parentNode;
    assert.ok(hasCls(testRow, 'rc-center'));
    assert.equal(testRow.children.find(n => hasCls(n, 'rc-smart-testres'))?.textContent, '已连接');
    // 结果只核对结果节点，避免与相邻“思考/跟随连接”“失败后自动重试”文案拼接误伤
    const testResultText = () => (ov().findAll(n => hasCls(n, 'rc-smart-testres'))[0]?.textContent) || '';
    let model = byAria(ov(), '识别模型');
    model.focus();
    model.value = 'm-hand'; model.dispatch('input');
    assert.equal(doc.activeElement, model, 'model input keeps focus while invalidating the test');
    assert.equal(byText(ov(), '测试连接').disabled, true, 'test stays disabled while the model draft is unsaved');
    assert.doesNotMatch(testResultText(), /已连接/, 'typing a model clears the old success immediately');
    byAria(ov(), '识别模型').dispatch('change');
    await tick(); await tick();
    byText(ov(), '测试连接').dispatch('click'); await tick(); pending.resolve({ status: 'ok' }); await tick(); await tick();
    api.listModels = async () => ({ models: ['m-list'] }); ui.refresh();
    const fetch = byText(ov(), '获取模型');
    assert.ok(hasCls(fetch.parentNode, 'rc-smart-model-row') && fetch.parentNode.contains(byAria(ov(), '识别模型')));
    fetch.dispatch('click'); await tick(); await tick();
    byText(ov(), 'm-list').dispatch('click'); await tick(); await tick();
    assert.doesNotMatch(testResultText(), /已连接/, 'choosing a listed model clears the old success');
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { 'ruchang-custom:one': 'm-list' } }]);

    byText(ov(), '测试连接').dispatch('click');
    await tick();
    byAria(ov(), '编辑连接').dispatch('click');
    assert.doesNotMatch(testResultText(), /已连接|连接失败/, 'editing the current connection clears its result');
    pending.resolve({ status: 'failed', reason: 'auth' });
    await tick(); await tick();
    assert.doesNotMatch(ov().textContent, /鉴权失败/, 'an in-flight result is invalid after editing current connection');
    byText(connEdit(ov()), '取消').dispatch('click');
    byText(ov(), '测试连接').dispatch('click');
    await tick();
    browseSmartSource(ov(), '酒馆 API');
    assert.doesNotMatch(testResultText(), /已连接|连接失败/, 'switching groups clears the old result');
    pending.resolve({ status: 'failed', reason: 'auth' });
    await tick(); await tick();
    assert.doesNotMatch(ov().textContent, /鉴权失败/, 'a late result is not attributed to the other group');
    browseSmartSource(ov(), '独立 API');
    api.testSmartConnection = async () => ({ status: 'busy' });
    byText(ov(), '测试连接').dispatch('click');
    await tick(); await tick();
    assert.match(ov().textContent, /连接正忙，请稍后再试/);
    assert.equal(byText(ov(), '测试连接').disabled, false, 'busy response restores a retryable button');
    ui.destroy();

    const missing = setupCustom(s => { s.settings.smartProfileId = 'ruchang-custom:gone'; });
    missing.api.testSmartConnection = async () => ({ status: 'ok' }); missing.ui.refresh();
    assert.match(missing.ov().textContent, /原选连接已不存在/);
    assert.equal(byText(missing.ov(), '测试连接').disabled, true, 'missing connection cannot fall back or test');
    assert.ok(byText(missing.ov(), '＋ 添加'), 'independent group without a saved connection offers add');
    missing.ui.destroy();

    const lostTavern = setupCustom(s => { s.settings.smartProfileId = 'gone-tavern'; }, [{ id: 'ruchang-custom:other', name: '独立二', url: 'https://two.invalid/v1', model: 'm', key: 'k' }]);
    assert.equal(byAria(lostTavern.ov(), '连接方式').children.find(n => n.attributes['aria-checked'] === 'true').textContent, '酒馆 API');
    browseSmartSource(lostTavern.ov(), '独立 API');
    assert.equal(lostTavern.api.raw.settings.smartProfileId, 'gone-tavern');
    assert.match(lostTavern.ov().textContent, /这组尚未选用/);
    assert.doesNotMatch(lostTavern.ov().textContent, /原选连接已不存在/, 'browsing independent does not reclassify a missing tavern connection');
    lostTavern.ui.destroy();
});

test('custom API: edit keeps key on empty, changed address needs key, remember off explained, delete needs confirm', async () => {
    const { api, ov } = setupCustom(s => { s.settings.smartProfileId = 'ruchang-custom:c1'; }, [{ id: 'ruchang-custom:c1', name: '甲', url: 'https://a.example/v1', model: 'm1', key: 'sk-OLD' }]);
    byAria(ov(), '编辑连接').dispatch('click');
    assert.equal(byAria(ov(), '密钥').value, '', 'stored key not loaded into the form');
    assert.match(byAria(ov(), '密钥').attributes.placeholder, /留空沿用已存密钥/);
    pick(labelInput(ov(), '模型'), 'm2', 'input');
    byText(connEdit(ov()), '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['saveCustomConnection', { name: '甲', url: 'https://a.example/v1', model: 'm2', rememberKey: true, id: 'ruchang-custom:c1' }], 'empty key not sent');
    assert.match(ov().textContent, /m2 · a\.example · 已存密钥/);
    // 换地址不填密钥：宿主拒绝，草稿保留
    byAria(ov(), '编辑连接').dispatch('click');
    pick(labelInput(ov(), '地址'), 'https://b.example/v1', 'input');
    byText(connEdit(ov()), '保存').dispatch('click');
    await tick();
    assert.match(ov().textContent, /地址已更改，请重新填写密钥/);
    assert.equal(labelInput(ov(), '地址').value, 'https://b.example/v1');
    const rk = labelInput(ov(), '记住密钥');
    rk.checked = false; rk.dispatch('change');
    assert.match(ov().textContent, /刷新后需重填/);
    pick(byAria(ov(), '密钥'), 'sk-NEW', 'input');
    byText(connEdit(ov()), '保存').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1], { name: '甲', url: 'https://b.example/v1', model: 'm2', rememberKey: false, id: 'ruchang-custom:c1', key: 'sk-NEW' });
    assert.equal(leaks(ov(), 'sk-').length, 0);
    // 删除使用中的连接：需二次确认；之后只提示，不悄悄改回主连接
    byAria(ov(), '删除').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'deleteCustomConnection'));
    byText(ov(), '确认删').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['deleteCustomConnection', 'ruchang-custom:c1']);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'), 'selection not silently changed');
    const sel = ov().findAll(n => n.tagName === 'SELECT' && !hasCls(n, 'rc-smart-thinking')).at(-1);
    assert.equal(sel.children.find(o => o.selected).value, 'ruchang-custom:c1');
    assert.match(ov().textContent, /原选连接已不存在.*不会自动改用酒馆主连接/);
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'));
});

test('missing old profile and keyless custom API block sending; hosts without custom API still work', async () => {
    const t1 = setupCustom(s => { s.settings.smartProfileId = 'gone'; });
    assert.equal(t1.ov().findAll(n => n.tagName === 'SELECT' && !hasCls(n, 'rc-smart-thinking')).at(-1).children.find(o => o.selected).textContent, '原连接已不存在');
    pick(t1.ov().findAll(n => n.tagName === 'SELECT' && !hasCls(n, 'rc-smart-thinking')).at(-1), '');
    await tick();
    assert.deepEqual(t1.api.calls.at(-1), ['updateSettings', { smartProfileId: '' }], 'user chooses main model explicitly');

    const t2 = setupCustom(s => { s.settings.smartProfileId = 'c2'; }, [{ id: 'c2', name: '乙', url: 'https://c.example', model: 'm', rememberKey: false }]);
    assert.match(t2.ov().textContent, /未填密钥（不记住，刷新后需重填）/);
    assert.match(t2.ov().textContent, /还没有密钥/);

    const t3 = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.settings.smartProfileId = 'p1'; });
    t3.ui.open('settings');
    let ov = overlays(t3.doc)[0];
    browseSmartSource(ov, '独立 API');
    ov = overlays(t3.doc)[0];
    assert.match(ov.textContent, /未提供独立 API 管理/);
    assert.equal(byText(ov, '识别一次'), undefined);
    // 旧版只开了 smartEnabled：不当作同意自动调用，开关显示为关；已选连接保留
    const legacy = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartProfileId = 'p1'; });
    legacy.ui.open('settings');
    assert.equal(labelInput(overlays(legacy.doc)[0], '开启智能识别（强烈推荐）').checked, false, 'legacy smartEnabled alone is off');
    assert.equal(legacy.api.raw.settings.smartProfileId, 'p1', 'chosen connection kept');
    assert.ok(!legacy.api.calls.some(c => c[0] === 'updateSettings'), 'opening never rewrites');
});

// ---------- 提示词模板：选项下方原位一份，直接编辑（宿主 getPromptView 真实实现） ----------
// key 形如 'cycle:'、'date:'，限定到某一项的编辑框；不给时取页面上第一个
const promptBox = (doc, key = '') => {
    let ov = overlays(doc)[0];
    if (!ov) return undefined;
    if (key.startsWith('anniversaries:') || key.startsWith('weather:')) {
        const kind = key.startsWith('weather:') ? 'wx' : 'ann';
        if (!ov.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind).length) openCalSheet(doc, kind);
        ov = overlays(doc)[0];
    }
    return ov.findAll(n => hasCls(n, 'rc-prompt') && String(n.attributes['data-prompt'] || '').startsWith(key))[0];
};
const tplArea = d => d.findAll(n => n.tagName === 'TEXTAREA');
const typeTpl = (d, text) => pick(tplArea(d)[0], text, 'input');
// 设置页“高级设置”按需展开（日期模板与故障排查都在里面）
const ADV_TITLE = '故障排查';
function openAdvanced(doc) {
    const s = overlays(doc)[0].findAll(n => n.tagName === 'SUMMARY' && n.textContent === ADV_TITLE)[0];
    assert.ok(s, 'advanced fold exists');
    if (!('open' in s.parentNode.attributes)) { s.parentNode.open = true; s.parentNode.dispatch('toggle'); }
    return overlays(doc)[0];
}
const advancedFold = doc => overlays(doc)[0].findAll(n => n.tagName === 'SUMMARY' && n.textContent === ADV_TITLE)[0]?.parentNode;
// 0.1.41-beta.4：亲密识别词和梦境开关在日历“亲密记录”组里（不再另设折叠）；展开该组后返回那一段
const specialFold = doc => {
    const sh = openCalSheet(doc, 'ann');
    if (!sh) return null;
    if (!sh.findAll(n => hasCls(n, 'rc-special')).length) {
        sh.findAll(n => hasCls(n, 'rc-ity-month-btn'))[0]?.dispatch('click');
    }
    return overlays(doc)[0].findAll(n => hasCls(n, 'rc-special'))[0];
};
// 不再有“查看→编辑→原文”的旧流程
const noOldPromptFlow = root => root.findAll(n => n.tagName === 'SUMMARY' && /查看和编辑提示词|原文|注入预览|告诉角色今天的日期/.test(n.textContent)).length === 0
    && root.findAll(n => hasCls(n, 'rc-actual')).length === 0
    && !byText(root, '编辑');
// 不再有虚构示例块，也没有“示例/虚构/例如”字样
const noSample = root => root.findAll(n => hasCls(n, 'rc-sample') || hasCls(n, 'rc-example')).length === 0
    && !/示例|虚构|例如/.test(root.textContent)
    && root.findAll(n => /例如|示例/.test(n.attributes.placeholder || '')).length === 0;
// 真实 cycle.js 对默认测试状态（剧情日 2025-03-10，上次 2025-03-08，经期描述“容易累”）生成的周期事实；
// 默认文案由周期模块负责，这里只取真实结果，并确认不带出戏前缀
const CYCLE_FACTS = (() => { const s = defaultState(); s.cycle.phaseDescriptions = { period: '容易累' }; return getPromptView(s, 'cycle', 'notice').actual; })();
test('cycle facts used by UI tests come from the real module without old prefixes', () => {
    for (const part of [/经期第3天/, /2025-03-08/, /容易累/]) assert.match(CYCLE_FACTS, part);
    assert.doesNotMatch(CYCLE_FACTS, /2025-04-05|下次预计/, 'during the period the next date is not sent');
    // 经期中不再发下次日期：剩“经期第几天+开始日”与“状态描述”两段，仍分行
    const parts = CYCLE_FACTS.split('；');
    assert.ok(parts.length >= 2, 'several facts to show on separate lines');
    assert.ok(parts.findIndex(p => /2025-03-08/.test(p)) !== parts.findIndex(p => /容易累/.test(p)), 'date and state on different lines');
    assert.doesNotMatch(CYCLE_FACTS, /剧情生理|虚构/);
});

test('cycle prompt: one template edited in place, save/restore per mode keeps other keys, revert draft, no samples, player hides editor', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.templates = { care: '关心{内容}' }; s.cycle.phaseDescriptions = { period: '容易累' }; });
    ui.open('cycle');
    let d = promptBox(doc, 'cycle:');
    assert.ok(d, 'template shown right under the choices, no view/edit step');
    assert.ok(d.closest('rc-tell-fold'), 'inside the one-line 告诉角色 row, built right away');
    assert.equal(tplArea(d).length, 1);
    assert.equal(tplArea(d)[0].value, '{内容}');
    assert.equal(promptAreas(overlays(doc)[0]).length, 1, 'exactly one template on the page');
    assert.ok(noOldPromptFlow(overlays(doc)[0]), 'no preview, raw text or edit step');
    assert.ok(noSample(overlays(doc)[0]), 'no fictional sample');
    // 没改直接保存：不写入
    const n0 = api.calls.length;
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.equal(api.calls.length, n0, 'unchanged save writes nothing');
    assert.match(overlays(doc)[0].textContent, /没有改动/);
    d = promptBox(doc, 'cycle:');
    typeTpl(d, '轻轻提一句');
    assert.equal(promptBox(doc, 'cycle:'), d, 'typing does not rebuild');
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { care: '关心{内容}', notice: '轻轻提一句' } }]);
    d = promptBox(doc, 'cycle:');
    assert.equal(tplArea(d)[0].value, '轻轻提一句', 'saved template stays editable in place');
    assert.equal(api.getPromptView('cycle', 'notice').actual, CYCLE_FACTS + '。轻轻提一句', 'host renders facts first without placeholder');
    byText(d, '恢复默认模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { care: '关心{内容}' } }]);
    d = promptBox(doc, 'cycle:');
    assert.equal(tplArea(d)[0].value, '{内容}');
    // 清空后保存同样恢复默认
    typeTpl(d, '   ');
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { care: '关心{内容}' } }]);
    // 撤销丢弃草稿
    d = promptBox(doc, 'cycle:');
    const undo = byText(d, '撤销');
    assert.equal(undo.hidden, true, 'undo hidden without a draft');
    typeTpl(d, '草稿');
    assert.equal(undo.hidden, false, 'undo appears while typing, without rebuilding');
    assert.equal(ui.hasUnsavedWork(), true);
    undo.dispatch('click');
    assert.equal(tplArea(promptBox(doc, 'cycle:'))[0].value, '{内容}');
    assert.equal(ui.hasUnsavedWork(), false, 'undo discards the draft');
    setMode(api, ui, 'care');
    assert.equal(tplArea(promptBox(doc, 'cycle:'))[0].value, '关心{内容}', 'each mode edits its own template');
    assert.equal(promptAreas(overlays(doc)[0]).length, 1, 'still one template after switching');
    assert.equal(api.getPromptView('cycle', 'care').actual, '关心' + CYCLE_FACTS);
    tellOff(overlays(doc)[0]);
    await tick();
    assert.equal(promptBox(doc), undefined, 'player: no editor');
    assert.equal(promptAreas(overlays(doc)[0]).length, 0);
});

test('custom mode: legacy customInstruction shown in the single editor, saved to templates.custom', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'custom'; s.cycle.customInstruction = '旧说法'; s.cycle.phaseDescriptions = { period: '容易累' }; });
    ui.open('cycle');
    const d = promptBox(doc, 'cycle:');
    assert.equal(promptAreas(overlays(doc)[0]).length, 1, 'only one editor');
    assert.equal(tplArea(d)[0].value, '{内容}。旧说法');
    typeTpl(d, '{内容}，新说法');
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { templates: { custom: '{内容}，新说法' } }]);
    assert.equal(api.raw.cycle.customInstruction, '旧说法', 'legacy field untouched');
    assert.equal(api.getPromptView('cycle', 'custom').actual, CYCLE_FACTS + '，新说法');
    assert.equal(tplArea(promptBox(doc, 'cycle:'))[0].value, '{内容}，新说法');
});

test('anniversary prompt: editor shown under the choices, save keeps settings and other templates', async () => {
    const t1 = setup(s => { s.settings.onboardingDone = true; });
    t1.ui.open('calendar');
    const first = promptBox(t1.doc, 'anniversaries:');
    assert.ok(first && first.closest('rc-tell-fold'), 'inside the anniversary 告诉角色 row');
    assert.equal(tplArea(first)[0].value, '{内容}');
    assert.ok(noOldPromptFlow(overlays(t1.doc)[0]));
    assert.ok(noSample(overlays(t1.doc)[0]), 'no fictional sample');
    t1.ui.destroy();

    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2025-04-10'; s.settings.anniversaries.templates = { care: 'C' }; });
    ui.open('calendar');
    assert.equal(api.getPromptView('anniversaries', 'notice').actual, '初遇：第100天里程碑');
    let d = promptBox(doc, 'anniversaries:');
    typeTpl(d, '记得{内容}');
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { anniversaries: { enabled: true, mode: 'notice', customInstruction: '', templates: { care: 'C', notice: '记得{内容}' } } }]);
    assert.equal(api.getPromptView('anniversaries', 'notice').actual, '记得初遇：第100天里程碑');
    d = promptBox(doc, 'anniversaries:');
    byText(d, '恢复默认模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].anniversaries.templates, { care: 'C' });
    assert.equal(api.getPromptView('anniversaries', 'notice').actual, '初遇：第100天里程碑');
});

// 日历日期区的“日期模板”按需展开
function openDateTpl(doc) {
    const f = overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.attributes['data-tell'] === 'tell:date')[0];
    assert.ok(f, 'date 告诉角色 row exists');
    if (!('open' in f.attributes)) { f.open = true; f.dispatch('toggle'); }
    return overlays(doc)[0];
}
test('date tell: 告诉角色日期 lives in the calendar date area, template one fold below, old template kept; settings only previews', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.dateTemplate = '今天：{内容}'; });
    ui.open('settings');
    let ov = overlays(doc)[0];
    assert.ok(noOldPromptFlow(ov), 'no separate date fold, preview or raw text');
    assert.equal(ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('告诉角色日期')).length, 0, 'not in settings');
    assert.equal(promptBox(doc, 'date:'), undefined, 'no date template in settings');
    openAdvanced(doc);
    assert.equal(promptBox(doc, 'date:'), undefined, 'not in 高级设置 any more');
    ui.open('calendar');
    ov = overlays(doc)[0];
    const story = ov.findAll(n => hasCls(n, 'rc-story'))[0];
    const dateBox = () => labelInput(overlays(doc)[0].findAll(n => hasCls(n, 'rc-story'))[0], '告诉角色日期');
    assert.ok(story.contains(dateBox()) && dateBox().closest('rc-tell-block'), 'in the date card, same tell block as the others');
    assert.equal(dateBox().checked, true, 'default notice');
    assert.ok(!('open' in promptBox(doc, 'date:').closest('rc-tell-fold').attributes), 'template folded by default');
    openDateTpl(doc);
    let d = promptBox(doc, 'date:');
    assert.equal(tplArea(d)[0].value, '今天：{内容}', 'existing template kept');
    assert.equal(tplArea(d)[0].attributes['aria-label'], '日期模板');
    typeTpl(d, '今天是{内容}');
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateTemplate: '今天是{内容}' }]);
    assert.equal(api.getPromptView('date', 'notice').actual, '今天是2025-03-10');
    d = promptBox(doc, 'date:');
    typeTpl(d, '');
    byText(d, '保存模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateTemplate: '' }]);
    assert.equal(tplArea(promptBox(doc, 'date:'))[0].value, '当前剧情日期：{内容}。');
    byText(promptBox(doc, 'date:'), '恢复默认模板').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateTemplate: '' }]);
    // 关掉“告诉角色日期”：只停发日期，日历与其他项不变；“会发给角色”里少掉日期一行
    const off = dateBox(); off.checked = false; off.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateMode: 'off' }]);
    assert.equal(dateBox().checked, false);
    assert.equal(promptBox(doc, 'date:'), undefined, 'off: no template under the switch');
    assert.equal(api.getState().preview.includes('当前剧情日期'), false, 'off sends no date');
    assert.equal(api.getState().storyDate, '2025-03-10', 'story calendar unaffected');
    assert.equal(api.raw.settings.timeEnabled, true, 'calendar feature untouched');
    assert.equal(api.raw.settings.injectEnabled, true, 'global switch untouched');
    ui.open('settings');
    ov = openAdvanced(doc);
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '不发送', '“告诉角色日期”已关闭']);
    assert.equal(profileOf(ov, 'date'), undefined, 'date row gone from what is sent');
    assert.ok(profileOf(ov, 'cycle'), 'cycle still sent');
    assert.equal(injParts(injRow(ov, 'cycle'))[1], '发送', 'cycle unaffected');
    ui.open('calendar');
    const on = dateBox(); on.checked = true; on.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { dateMode: 'notice' }]);
    assert.equal(api.getPromptView('date', 'notice').actual, '当前剧情日期：2025-03-10。');
    // 聊天日期关闭：日期区只有说明，没有告知开关
    api.raw.settings.timeEnabled = false; ui.refresh();
    assert.equal(overlays(doc)[0].findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('告诉角色日期')).length, 0);
    assert.match(overlays(doc)[0].findAll(n => hasCls(n, 'rc-story'))[0].textContent, /聊天日期已关闭/);
});

test('date mode: legacy player shows as off without rewriting; unchanged toggle does nothing', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.dateMode = 'player'; });
    ui.open('calendar');
    const cb = labelInput(overlays(doc)[0], '告诉角色日期');
    assert.equal(cb.checked, false, 'legacy player counts as not telling');
    cb.checked = false; cb.dispatch('change');
    await tick();
    assert.equal(api.calls.length, 0, 'no rewrite of the stored value');
    assert.equal(api.raw.settings.dateMode, 'player');
    ui.open('settings');
    const ov = openAdvanced(doc);
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '不发送', '“告诉角色日期”已关闭']);
});

test('cycle bar and detail: countdown instead of D-number, period day, custom names, pregnancy', async () => {
    const base = { date: '2025-03-30', day: 23, length: 28, phase: 'luteal', phaseName: '黄体期', description: '', periodStart: '2025-03-08', nextPeriodDate: '2025-04-05', daysUntilNextPeriod: 6, ovulationDate: null, nextPhaseName: '经期', nextPhaseDate: '2025-04-05', reactions: [], pregnancy: null };
    const mk = (info, mut) => {
        const t = setup(s => { s.settings.onboardingDone = true; mut?.(s); });
        const get = t.api.getState;
        t.api.getState = () => ({ ...get(), cycleInfo: info });
        t.ui.refresh();
        return t;
    };
    let t = mk(base);
    const chip = () => t.form.children[0].findAll(n => hasCls(n, 'rc-cycle'))[0].textContent;
    assert.equal(chip(), '黄体期 · 距经期约6天');
    assert.doesNotMatch(t.form.children[0].textContent, /D23/);
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    const sumLines = root => root.findAll(n => hasCls(n, 'rc-sum'))[0].children.map(n => n.textContent);
    assert.deepEqual(sumLines(ov), ['黄体期', '下一阶段 经期 · 4月5日'], 'current and next phase only');
    assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-sum'))[0].textContent, /本次开始|下次预计|2025-03-08/, 'start date not repeated at the top');
    assert.doesNotMatch(ov.textContent, /今天是那天起|本周期共|天后|第 23/, 'no day-count restatement');
    t.ui.destroy();
    // 下一阶段只看 nextPhase*，不拿下次经期顶替；没有就不显示
    t = mk({ ...base, phase: 'follicular', phaseName: '卵泡期', nextPhaseName: '低潮', nextPhaseDate: '2025-03-31' });
    assert.equal(chip(), '卵泡期 · 距低潮约1天');
    t.ui.open('cycle');
    assert.deepEqual(sumLines(overlays(t.doc)[0]), ['卵泡期', '下一阶段 低潮 · 3月31日'], 'custom next name from host');
    t.ui.destroy();
    t = mk({ ...base, nextPhaseName: null, nextPhaseDate: null });
    assert.equal(chip(), '黄体期');
    t.ui.open('cycle');
    assert.deepEqual(sumLines(overlays(t.doc)[0]), ['黄体期'], 'never falls back to the next period date');
    t.ui.destroy();

    t = mk({ ...base, day: 2, phase: 'period', phaseName: '月事', daysUntilNextPeriod: 27, nextPhaseName: '卵泡期', nextPhaseDate: '2025-04-03' }, s => { s.cycle.phaseNames = { period: '月事' }; });
    assert.equal(chip(), '月事 · 距卵泡期约4天');
    t.ui.destroy();
    t = mk({ ...base, phase: 'ovulation', phaseName: '排卵期', nextPhaseName: '黄体期', nextPhaseDate: '2025-04-01' });
    assert.equal(chip(), '排卵期 · 距黄体期约2天');
    t.ui.destroy();
    t = mk({ ...base, phaseName: '低潮', nextPhaseName: '月事' }, s => { s.cycle.phaseNames = { period: '月事', luteal: '低潮' }; });
    assert.equal(chip(), '低潮 · 距月事约6天');
    t.ui.destroy();
    t = mk({ ...base, day: null, phase: null, phaseName: '孕期', periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, pregnancy: { weeks: 5, days: 1, dueDate: '2025-11-01' } });
    assert.equal(chip(), '约孕 1 个月（5 周 1 天）', 'bar shows months with the exact weeks');
    t.ui.open('cycle');
    ov = overlays(t.doc)[0];
    assert.match(ov.textContent, /预产期 2025-11-01/);
    assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-sum'))[0].textContent, /下次预计|下一阶段/);
    t.ui.destroy();
});

test('cycle detail with real cycle.js info shows the next phase, ovulation always shown', () => {
    const { doc, ui } = realSetup();
    ui.open('cycle');
    const ov = overlays(doc)[0];
    const lines = ov.findAll(n => hasCls(n, 'rc-sum'))[0].children.map(n => n.textContent);
    // 2024-08-13 为第 13 天：排卵固定显示（旧存档关过也照样），当天是排卵期，下一阶段是 8 月 16 日的黄体期，而不是下次经期
    assert.deepEqual(lines, ['排卵期', '下一阶段 黄体期 · 8月16日']);
    assert.match(byAria(ov, '上次经期开始').textContent, /上次经期开始 8月1日/, 'start date stays editable below');
    ui.destroy();
});

test('sent content sits under the switches; raw text, reasons and last assembly check only in 高级设置 → 故障排查, one level', () => {
    const t = setup(s => { s.settings.onboardingDone = true; });
    t.ui.open('settings');
    let ov = overlays(t.doc)[0];
    const prof = ov.findAll(n => hasCls(n, 'rc-sendview'))[0];
    assert.ok(prof && !prof.closest('rc-fold'), 'sent content is not folded');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-control')).length, 1, 'one control card, no separate preview card');
    assert.ok(ov.findAll(n => hasCls(n, 'rc-control'))[0].contains(prof), 'same card as the switches');
    assert.equal(prof.findAll(n => hasCls(n, 'rc-sub'))[0].textContent, '会发给角色');
    assert.doesNotMatch(prof.textContent, /准备写入|不写入|上次组装|尚未核对|当前剧情日期：|仅自己可见/, 'no technical wording in the profile');
    assert.equal(injRow(ov, 'date'), undefined, 'no diagnostics before opening');
    assert.ok(noOldPromptFlow(ov), 'no old preview/raw folds');
    const adv = advancedFold(t.doc);
    assert.ok(adv && !('open' in adv.attributes), '高级设置 collapsed by default');
    ov = openAdvanced(t.doc);
    const advNow = advancedFold(t.doc);
    assert.ok(advNow.contains(injRow(ov, 'date')), 'diagnostics live in 高级设置');
    assert.equal(advNow.findAll(n => n.tagName === 'DETAILS').length, 0, 'no nested folds');
    assert.equal(advNow.findAll(n => n.tagName === 'SUMMARY')[0].textContent, ADV_TITLE, 'the fold title says what is inside');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-inject-check')).length, 0, 'no per-row check before any check');
    assert.match(advNow.textContent, /上次组装：尚未核对。/);
    assert.ok(!advNow.contains(ov.findAll(n => hasCls(n, 'rc-sendview'))[0]), 'profile outside the fold');
    t.ui.destroy();

    const t2 = setup(s => { s.settings.onboardingDone = true; });
    const get = t2.api.getState;
    t2.api.getState = () => ({ ...get(), requestCheck: { date: 'present', cycle: 'missing', anniversaries: 'off' } });
    t2.ui.open('settings');
    ov = openAdvanced(t2.doc);
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '发送', '当前剧情日期：2025-03-10。', '上次组装：已包含']);
    assert.equal(injParts(injRow(ov, 'cycle')).at(-1), '上次组装：未包含');
    assert.deepEqual(injParts(injRow(ov, 'anniversaries')), ['纪念日', '不发送', '今天没有纪念日', '上次组装：当时不发送']);
    assert.ok(hasCls(injRow(ov, 'date'), 'rc-inject-on') && hasCls(injRow(ov, 'anniversaries'), 'rc-inject-off'), 'states are distinguishable');
    assert.match(ov.textContent, /只表示酒馆组装请求时包含了这段，不代表角色已读/);
    assert.doesNotMatch(ov.textContent, /尚未核对/);
    t2.ui.destroy();

    const t3 = setup(s => { s.settings.onboardingDone = true; });
    const get3 = t3.api.getState;
    t3.api.getState = () => ({ ...get3(), requestCheck: { date: 'unknown', cycle: 'weird' } });
    t3.ui.open('settings');
    ov = openAdvanced(t3.doc);
    assert.equal(injParts(injRow(ov, 'date')).at(-1), '上次组装：未知');
    assert.equal(injParts(injRow(ov, 'cycle')).at(-1), '上次组装：未知');
    assert.equal(injParts(injRow(ov, 'anniversaries')).at(-1), '上次组装：未知');
    t3.ui.destroy();
});

test('sent content: only what is really sent; turning items off removes their rows at once', async () => {
    // 宿主本次写入里没有的原文：不显示；诊断里标“待刷新”
    const t = setup(s => { s.settings.onboardingDone = true; });
    const get = t.api.getState;
    t.api.getState = () => ({ ...get(), preview: '' });
    t.ui.open('settings');
    let ov = overlays(t.doc)[0];
    assert.equal(profileOf(ov, 'date'), undefined, 'not in this prompt: not shown');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-sendview'))[0].findAll(n => hasCls(n, 'rc-none'))[0].textContent, '现在不发送任何内容。');
    ov = openAdvanced(t.doc);
    assert.equal(injParts(injRow(ov, 'date'))[1], '待刷新');
    t.ui.destroy();
    // 周期“不告诉”、纪念日提醒关闭：这两项都不出现
    const t2 = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'player'; s.storyDate = '2025-04-10'; s.settings.anniversaries.enabled = false; });
    t2.ui.open('settings');
    ov = overlays(t2.doc)[0];
    assert.deepEqual(profileText(ov, 'date'), ['2025年4月10日 周四']);
    for (const k of ['cycle', 'state', 'next-period', 'anniversaries']) assert.equal(profileOf(ov, k), undefined, k);
    assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /经期|卵泡|黄体|排卵|初遇/);
    ov = openAdvanced(t2.doc);
    assert.deepEqual(injParts(injRow(ov, 'cycle')), ['周期', '不发送', '选了“不告诉”']);
    assert.deepEqual(injParts(injRow(ov, 'anniversaries')), ['纪念日', '不发送', '已关闭纪念日的“告诉角色”']);
    t2.ui.destroy();
    // 关周期：周期、状态（含描述与反应）一起消失；纪念日提醒开着且今天有里程碑就出现
    const t3 = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2025-04-10'; });
    t3.ui.open('settings');
    ov = overlays(t3.doc)[0];
    assert.deepEqual(profileText(ov, 'anniversaries'), ['初遇 第100天']);
    assert.ok(profileOf(ov, 'state'), 'state shown while cycle is on');
    const cyc = labelInput(ov.findAll(n => hasCls(n, 'rc-modules'))[0], '周期');
    cyc.checked = false; cyc.dispatch('change');
    await tick();
    ov = overlays(t3.doc)[0];
    for (const k of ['cycle', 'state', 'next-period', 'pref']) assert.equal(profileOf(ov, k), undefined, k + ' gone with the switch');
    assert.ok(profileOf(ov, 'date'), 'other rows stay');
    t3.ui.destroy();
});

test('sent content: care instruction and custom template text appear exactly once', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'care'; });
    ui.open('settings');
    let lines = profileText(overlays(doc)[0], 'state');
    const extras = lines.filter(l => l.startsWith('附：'));
    assert.deepEqual(extras, ['附：可自然表达关心，避免生硬重复'], 'care instruction once, not twice');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-sendview'))[0].textContent.split('可自然表达关心').length - 1, 1);
    await api.updateCycle({ mode: 'notice', templates: { notice: '{内容}。轻轻提一句' } });
    lines = profileText(overlays(doc)[0], 'state');
    assert.deepEqual(lines.filter(l => l.startsWith('附：')), ['附：轻轻提一句'], 'custom text once');
    assert.doesNotMatch(lines.join(''), /可自然表达关心/, 'mode instruction gone after switching');
    ui.destroy();
});

test('current profile: weather merges people at the same place with the same weather; others on their own lines', () => {
    const people = [
        { id: 'user', name: '甲', region: '首尔', place: '', room: '', weather: '晴', temperature: 8, indoorTemperature: null, locks: {} },
        { id: 'character', name: '乙', region: '首尔', place: '', room: '卧室', weather: '晴', temperature: 8, indoorTemperature: 22, locks: {} },
        { id: 'person:丙', name: '丙', region: '釜山', place: '', room: '', weather: '小雨', temperature: -3, indoorTemperature: null, locks: {} },
    ];
    const t = setup(s => { s.settings.onboardingDone = true; s.weather = { date: '2025-03-10', time: null, people }; });
    const actual = '当前天候：甲：首尔，晴，室外8℃；乙：首尔，卧室，晴，室外8℃，室内22℃；丙：釜山，小雨，室外-3℃。';
    const view = t.api.getPromptView;
    t.api.getPromptView = (kind, mode) => (kind === 'weather' ? { template: '当前天候：{内容}。', defaultTemplate: '当前天候：{内容}。', actual: mode === 'notice' ? actual : '', example: '' } : view(kind, mode));
    const get = t.api.getState;
    t.api.getState = () => { const s = get(); return { ...s, preview: [s.preview, actual].join('\n') }; };
    t.ui.open('settings');
    let ov = overlays(t.doc)[0];
    assert.deepEqual(profileText(ov, 'weather'), ['甲、乙：首尔 · 晴 室外 8°', '乙：卧室 · 室内 22°', '丙：釜山 · 小雨 室外 -3°']);
    assert.equal(profileOf(ov, 'weather').findAll(n => hasCls(n, 'rc-profile-k'))[0].textContent, '天气');
    assert.ok(hasCls(profileOf(ov, 'weather').findAll(n => hasCls(n, 'rc-profile-line'))[1], 'rc-profile-sub'), 'room/indoor difference as a sub line');
    assert.doesNotMatch(profileOf(ov, 'weather').textContent, /当前天候|模拟/);
    ov = openAdvanced(t.doc);
    assert.deepEqual(injParts(injRow(ov, 'weather')), ['天气', '发送', actual], 'raw text kept for checking');
    t.ui.destroy();
    // 天候不告诉角色：这一项不出现，诊断给出原因，原文不出现
    const t2 = setup(s => { s.settings.onboardingDone = true; s.settings.weatherInject = false; s.weather = { date: '2025-03-10', time: null, people }; });
    t2.ui.open('settings');
    let ov2 = overlays(t2.doc)[0];
    assert.equal(profileOf(ov2, 'weather'), undefined);
    ov2 = openAdvanced(t2.doc);
    assert.deepEqual(injParts(injRow(ov2, 'weather')), ['天气', '不发送', '已关闭“告诉角色天候”']);
    assert.doesNotMatch(ov2.findAll(n => hasCls(n, 'rc-inject-wrap'))[0].textContent, /釜山|首尔/);
    t2.ui.destroy();
});

test('ui.js imports cycle.js, smart.js and weather-context.js with the 0.1.51-beta.5 cache key', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../ui.js', import.meta.url), 'utf8');
    assert.match(src, /from '\.\/cycle\.js\?v=0\.1\.51-beta\.5'/);
    assert.match(src, /from '\.\/weather-context\.js\?v=0\.1\.51-beta\.5'/);
    assert.match(src, /from '\.\/smart\.js\?v=0\.1\.51-beta\.5'/);
    assert.doesNotMatch(src, /\?v=0\.1\.50'/);
    assert.doesNotMatch(src, /\?v=0\.1\.48'/);
    assert.doesNotMatch(src, /\?v=0\.1\.45'/);
});

test('prompt editor degrades when host lacks getPromptView', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    delete api.getPromptView;
    ui.open('cycle');
    assert.match(promptBox(doc).textContent, /当前版本不能编辑提示词/);
    assert.equal(promptAreas(overlays(doc)[0]).length, 0);
});

test('空发送预览不把示例或模板当作本轮事实，空状态下仍能编辑', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'notice'; });
    api.getPromptView = () => ({ actual: '', example: '示例剧情第100天', template: '{内容}', defaultTemplate: '{内容}' });
    ui.open('cycle');
    const panel = overlays(doc)[0];
    const preview = panel.findAll(n => hasCls(n, 'rc-tpl-preview'))[0];
    assert.ok(preview && preview.textContent.trim());
    assert.doesNotMatch(preview.textContent, /示例剧情|100天|\{内容\}/);
    assert.equal(preview.attributes['aria-expanded'], 'false');
    preview.dispatch('click');
    assert.equal(preview.attributes['aria-expanded'], 'true');
    ui.destroy();
});

// ---------- 0.1.4：剧情今天主题月历、阶段默认描述、数字框、反应所属阶段 ----------
const noDateBox = root => root.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'date').length === 0;
const storyCard = root => root.findAll(n => hasCls(n, 'rc-story'))[0];
const storyModeOf = root => root.findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '日期')[0]
    .findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent;

test('calendar story today: picks in place on the single month calendar or compact y/m/d; never a second calendar', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    let ov = overlays(doc)[0];
    assert.ok(noDateBox(ov) && nativeSelect(ov).length === 0, 'no native date input or select on the calendar page');
    assert.equal(monthGrids(ov).length, 1, 'exactly one month calendar');
    assert.equal(byAria(ov, '今天'), undefined, 'auto with a complete date drops the duplicate read-only today row');
    assert.ok(hasCls(ov.findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === '2025-03-10')[0], 'rc-today'), 'month calendar still highlights today');
    assert.equal(storyModeOf(ov), '自动');
    const before = ov.findAll(n => hasCls(n, 'rc-card')).length;
    // 自动只显示识别结果：再点自动也不弹输入
    byText(storyCard(overlays(doc)[0]), '自动').dispatch('click');
    await tick();
    assert.equal(ymdGroup(overlays(doc)[0], '今天'), undefined, 'auto never opens the y/m/d inputs');
    assert.equal(api.calls.length, 0, 'auto taps never write');
    // 显式切到手动：原位展开年月日，月历可点选
    byText(storyCard(overlays(doc)[0]), '手动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls, [['setDateMode', 'manual']], 'opening writes only the mode');
    ov = overlays(doc)[0];
    assert.equal(monthGrids(ov).length, 1, 'still one calendar while picking');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-card')).length, before, 'no extra card pushes the page down');
    assert.deepEqual(ymdVals(storyCard(ov), '今天'), ['2025', '3', '10']);
    assert.ok(hasCls(ov.findAll(n => hasCls(n, 'rc-month-card'))[0], 'rc-picking'));
    // 浏览月份不写入
    byText(ov.findAll(n => hasCls(n, 'rc-month-card'))[0], '‹').dispatch('click');
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /2025年2月/);
    assert.equal(api.calls.length, 1, 'browsing never changes the date');
    // 点月历上的日子即设为今天（手动）
    ov.findAll(n => n.attributes['aria-label'] === '2025-02-14')[0].dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-02-14']);
    ov = overlays(doc)[0];
    assert.equal(ymdGroup(ov, '今天'), undefined, 'closes after picking');
    assert.equal(storyModeOf(ov), '手动', 'a concrete date means manual');
    // 年月日直接填写，跨年
    byAria(ov, '今天').dispatch('click');
    typeYmd(storyCard(overlays(doc)[0]), '今天', 2030, 12, 24);
    assert.equal(api.calls.length, 2, 'typing never writes');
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
    byAria(overlays(t1.doc)[0], '今天').dispatch('click');
    assert.equal(ymdGroup(overlays(t1.doc)[0], '今天'), undefined, 'auto: tapping story today does not open inputs');
    byText(storyCard(overlays(t1.doc)[0]), '手动').dispatch('click');
    await tick();
    let ov = overlays(t1.doc)[0];
    assert.deepEqual(ymdVals(storyCard(ov), '今天'), ['2031', '', '']);
    assert.match(ov.textContent, /2031年1月/, 'story year locates the single calendar');
    ov.findAll(n => n.attributes['aria-label'] === '2031-01-05')[0].dispatch('click');
    await tick();
    assert.deepEqual(t1.api.calls, [['setDateMode', 'manual'], ['setStoryDate', '2031-01-05']]);

    const t2 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.events = []; s.cycle.anchorDate = null; });
    t2.ui.open('calendar');
    ov = overlays(t2.doc)[0];
    assert.equal(monthGrids(ov).length, 0, 'no calendar without any year');
    byText(storyCard(ov), '手动').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls, [['setDateMode', 'manual']]);
    ov = overlays(t2.doc)[0];
    assert.deepEqual(ymdVals(storyCard(ov), '今天'), ['', '', ''], 'no real-world year');
    typeYmd(storyCard(ov), '今天', 1999, 9, 9);
    byText(storyCard(overlays(t2.doc)[0]), '确定').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls.at(-1), ['setStoryDate', '1999-09-09']);
});

test('onboarding prefills from the saved default, otherwise from the current cycle', () => {
    const a = setupReal(s => { s.cycleDefault = { mode: 'regular', firstStartDay: 22, length: 32, periodLength: 10, regularity: 'occasional', pregnancyEnabled: true }; }, withSetup);
    let ob = obCard(a.doc);
    assert.ok(noDateBox(ob));
    assert.equal(obInput(ob, '周期(天)').value, '32');
    assert.equal(obInput(ob, '默认起算日（选填）').value, '22');
    assert.equal(ob.findAll(n => n.tagName === 'LABEL' && n.textContent === '允许怀孕')[0].findAll(n => n.tagName === 'INPUT')[0].checked, true);
    const b = setupReal(s => { s.cycle.length = 30; s.cycle.periodLength = 6; }, withSetup);
    ob = obCard(b.doc);
    assert.equal(obInput(ob, '周期(天)').value, '30');
    assert.equal(obInput(ob, '经期(天)').value, '6');
    assert.equal(a.api.calls.length + b.api.calls.length, 0);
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
    const title = t => ov.findAll(n => n.tagName === 'B' && n.textContent === t)[0];
    const phaseHead = ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '周期阶段与反应')[0];
    assert.ok(phaseHead && phaseHead.closest('rc-phases'), 'descriptions and reactions folded together in one row');
    const phaseCard = ov.findAll(n => hasCls(n, 'rc-phases'))[0];
    const reacts = phaseCard.findAll(n => hasCls(n, 'rc-reacts'))[0];
    assert.ok(reacts, 'reactions live in the phase card');
    assert.equal(phaseCard.querySelector('rc-fold-body').children.at(-1), reacts, 'at the very bottom of the same card');
    assert.equal(reacts.findAll(n => hasCls(n, 'rc-sub'))[0].textContent, '随机反应');
    assert.equal(ov.findAll(n => n.tagName === 'SUMMARY' && n.textContent === '随机反应').length, 0, 'no fold');
    assert.equal(ov.findAll(n => n.tagName === 'B' && n.textContent === '随机反应').length, 0, 'no separate card');
    assert.ok(reacts.contains(byText(ov, '＋ 添加反应')), 'add button right there');
    assert.equal(reacts.findAll(n => n.attributes['aria-label'] === '概率').length, 2, 'probability per reaction kept');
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

test('smart recognition keeps one short billing warning visible and folds auto-send, reuse, outbound, fallback and calibration details beside the switch', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    const ov = overlays(doc)[0];
    const info = byAria(ov, '说明：智能识别');
    const body = info.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.ok(info.closest('rc-explained'));
    assert.equal(body.hidden, true);
    assert.match(body.textContent, /每轮内容通常分两次发给所选模型，可能计费/);
    const cost = ov.findAll(n => hasCls(n, 'rc-smart-cost'))[0];
    assert.equal(cost.textContent, '可能计费');
    assert.equal(cost.parentNode, info.closest('rc-explained'), 'the short warning stays in the switch/info row');
    assert.doesNotMatch(ov.children.filter(n => hasCls(n, 'rc-card')).map(n => n.children.filter(x => hasCls(x, 'rc-hint')).map(x => x.textContent).join('')).join(''), /每次角色回复读取当前一轮/);
    const before = api.calls.length;
    info.dispatch('click');
    assert.equal(body.hidden, false);
    assert.equal(api.calls.length, before, 'info is read-only');
    assert.equal(labelInput(ov, '开启智能识别（强烈推荐）').checked, false);
    assert.doesNotMatch(ov.textContent, /读取范围|最近 4 条|手动点|识别一次”|6000/);
    ui.destroy();
});
test('smart recognition legacy weatherAuto flag is irrelevant to the page', () => {
    const disabled = setup(s => { s.settings.onboardingDone = true; s.settings.weatherAuto = false; });
    disabled.ui.open('settings');
    assert.equal(overlays(disabled.doc)[0].findAll(n => hasCls(n, 'rc-smart-cost'))[0].textContent, '可能计费');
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
// 原文与核对：每项 [标签, 状态, 原文或原因, 上次组装?]
const injParts = row => row.children.map(n => n.textContent);
// 易读档案：某项的各行文字
const profileOf = (root, kind) => root.findAll(n => n.attributes['data-profile'] === kind)[0];
const profileText = (root, kind) => profileOf(root, kind)?.findAll(n => hasCls(n, 'rc-profile-line')).map(n => n.textContent);

test('custom with empty template: preview and cycle tab say why; switching to notice survives blur→change and shows cycle countdown', async () => {
    const { doc, api, ui } = realSetup();
    ui.open('settings');
    let ov = openAdvanced(doc);
    assert.equal(api.getState().preview, '当前剧情日期：2024-08-13。', 'real host preview has only the date');
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '发送', '当前剧情日期：2024-08-13。']);
    assert.deepEqual(injParts(injRow(ov, 'cycle')), ['周期', '不发送', '自定义模板未填写']);
    assert.ok(hasCls(injRow(ov, 'cycle'), 'rc-inject-off'));
    assert.equal(profileOf(ov, 'cycle'), undefined, 'not sent: not listed');
    assert.equal(ov.findAll(n => n.tagName === 'PRE').length, 0, 'no theme-styled pre in settings');

    ui.open('cycle');
    ov = overlays(doc)[0];
    // 同一个提醒只出现一次：在“怎么告诉角色”选项下面
    assert.equal(ov.textContent.split('模板未填写').length - 1, 1, 'empty custom template warned once');
    assert.match(ov.textContent, /自定义模板未填写，本项暂不发送。/);

    // 正在编辑阶段描述时按下“恢复默认模板”：blur 引起的 change 写入不能在 click 前换掉按钮；恢复后回到默认说法
    const notice = byText(promptBox(doc, 'cycle:'), '恢复默认模板');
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
    assert.match(ov.textContent, /已恢复默认/);
    assert.doesNotMatch(ov.textContent, /模板未填写/);
    assert.equal(byAria(ov, '怎么告诉角色').attributes['data-mode'], 'notice');

    ui.open('settings');
    ov = overlays(doc)[0];
    const actual = api.getPromptView('cycle', 'notice').actual;
    // 排卵期距下次经期超出默认提前 3 天：只说当下，不发预计日期
    assert.doesNotMatch(actual, /下次预计/);
    assert.ok(api.getState().preview.includes(actual));
    assert.deepEqual(injParts(injRow(ov, 'cycle')), ['周期', '发送', actual]);
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '发送', '当前剧情日期：2024-08-13。']);
    // 会发给角色：周期、状态各一行；下次经期与实际发送一致，不列（排卵固定显示：8 月 13 日为排卵期）
    assert.deepEqual(profileText(ov, 'cycle'), ['排卵期']);
    assert.equal(profileOf(ov, 'next-period'), undefined, 'not sent, not listed');
    assert.deepEqual(profileText(ov, 'state'), ['分泌物增多，精神较好']);
    assert.equal(profileOf(ov, 'state').findAll(n => hasCls(n, 'rc-profile-k'))[0].textContent, '状态');
    assert.equal(profileOf(ov, 'period-start'), undefined);
    assert.deepEqual(profileText(ov, 'date'), ['2024年8月13日 周二']);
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
    tellOff(ov);
    await tick();
    assert.equal(api.raw.cycle.mode, 'custom', 'waits for the pending write');
    unblock();
    await tick(); await tick(); await tick();
    assert.equal(api.raw.settings.barEnabled, false);
    assert.equal(api.raw.cycle.mode, 'player', 'queued switch applied');

    // 宿主未真正写入时给出可见原因
    api.updateCycle = async () => {};
    ov = overlays(doc)[0];
    tellOn(ov);
    await tick(); await tick();
    assert.match(overlays(doc)[0].textContent, /切换到“仅告知”未写入，请重试/);
    ui.destroy();
});

test('diagnostic reasons: player only, no story date, module off, inject off', () => {
    let env = realSetup(s => { s.cycle.mode = 'player'; s.settings.dateMode = 'player'; s.settings.anniversaries.enabled = false; });
    env.ui.open('settings');
    let ov = openAdvanced(env.doc);
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '不发送', '“告诉角色日期”已关闭'], 'legacy player shown as off');
    assert.deepEqual(injParts(injRow(ov, 'cycle')), ['周期', '不发送', '选了“不告诉”']);
    assert.deepEqual(injParts(injRow(ov, 'anniversaries')), ['纪念日', '不发送', '已关闭纪念日的“告诉角色”']);
    // 什么都不发送：上半部开关下面直接说明，不列任何项
    for (const kind of ['date', 'cycle']) assert.equal(profileOf(ov, kind), undefined, kind);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-sendview'))[0].findAll(n => hasCls(n, 'rc-none'))[0].textContent, '现在不发送任何内容。');
    assert.equal(env.api.getState().preview, '', 'nothing sent');
    env.ui.destroy();
    env = realSetup(s => { s.storyDate = null; s.settings.cycleEnabled = false; });
    env.ui.open('settings');
    ov = openAdvanced(env.doc);
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '不发送', '没有剧情日期']);
    assert.deepEqual(injParts(injRow(ov, 'cycle')), ['周期', '不发送', '周期已关闭']);
    assert.equal(profileOf(ov, 'cycle'), undefined, 'module off: not listed');
    env.ui.destroy();
    env = realSetup(s => { s.settings.injectEnabled = false; });
    env.ui.open('settings');
    ov = openAdvanced(env.doc);
    assert.match(ov.textContent, /已暂停发给角色，不发送。/);
    assert.equal(injRow(ov, 'cycle'), undefined);
    assert.equal(profileOf(ov, 'date'), undefined, 'global switch off: nothing listed as sent');
    env.ui.destroy();
});

// ---------- 0.1.6 更新提示 ----------
// 模拟酒馆 Popup 的 CONFIRM：show() 在用户点按钮或关闭时兑现 POPUP_RESULT
const POPUP_RESULT = { AFFIRMATIVE: 1, NEGATIVE: 0, CANCELLED: null };
function installConfirmPopup({ failShow = false, failCtor = false, created = [] } = {}) {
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

test('notifyUpdate available uses native CONFIRM popup; waiting only toasts, never opens a dialog or runs callbacks', async () => {
    const { doc } = makeDocument();
    globalThis.document = doc;
    const created = installConfirmPopup();
    const toasts = spyToastr();
    let opened = 0;
    const entry = doc.createElement('button');
    entry.setAttribute('id', 'extensions_details');
    entry.click = () => { opened++; };
    doc.body.appendChild(entry);
    try {
        const k = counters();
        const r = await notifyUpdate('available', k.onReload, k.onLater);
        assert.equal(r, true, 'shown');
        assert.equal(created.length, 1, 'one native confirm popup');
        const p = created[0];
        assert.equal(p.type, 2, 'CONFIRM type');
        assert.equal(p.opts.okButton, '前往管理扩展');
        assert.equal(p.opts.cancelButton, '知道了');
        assert.equal(p.content.findAll(n => n.tagName === 'B')[0].textContent, '潮汐月信有新版本');
        assert.match(p.content.textContent, /管理扩展.*潮汐月信/);
        assert.doesNotMatch(p.content.textContent, /刷新|必须|版本号/);
        assert.equal(opened, 0, 'not opened while popup is open');
        p.answer(POPUP_RESULT.NEGATIVE);
        await tick();
        assert.equal(opened, 0, 'dismiss does not open manager');
        assert.deepEqual(k.c, { reload: 0, later: 0 });
        assert.equal(toasts.length, 0, 'no simultaneous toast');
        await notifyUpdate('waiting', k.onReload, k.onLater);
        assert.equal(created.length, 1, 'waiting never opens a popup');
        assert.deepEqual(k.c, { reload: 0, later: 0 });
        assert.equal(toasts.length, 1);
        assert.match(toasts[0][1], /已更新，生成结束后自动刷新/);
        await notifyUpdate('bogus', k.onReload, k.onLater);
        assert.equal(toasts.length, 1, 'unknown status ignored');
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

        for (const result of [POPUP_RESULT.NEGATIVE, POPUP_RESULT.CANCELLED, undefined, 'x', 'yes', 'true', { value: 1 }, { result: 1 }, true]) {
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
    byText(drawer, '打开潮汐月信').dispatch('click');
    byAria(openCalSheet(doc, 'ann', slotOf(doc)), '添加纪念日').dispatch('click');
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

test('available update drawer/settings hint offers manage-extensions entry, never reload; only click opens host entry', async () => {
    const toasts = spyToastr();
    const { doc, api, ui } = setupReal(s => { s.settings.onboardingDone = true; s.updateStatus = null; });
    const calls = [];
    api.openExtensionsManager = () => { calls.push('open'); return true; };
    const drawer = drawerOf(doc);
    const box = drawer.querySelector('rc-drawer-update');
    ui.updateStatus('available');
    assert.equal(box.hidden, false);
    assert.equal(box.querySelector('rc-update-btn').hidden, true, 'no reload button for available');
    const manage = () => box.querySelector('rc-update-manage');
    assert.equal(manage().hidden, false);
    assert.equal(manage().textContent, '管理扩展');
    assert.equal(calls.length, 0, 'showing hint never opens manager');
    manage().dispatch('click');
    assert.deepEqual(calls, ['open']);
    byText(drawer, '设置').dispatch('click');
    const card = slotOf(doc).querySelector('rc-settings-update');
    assert.equal(card.querySelector('rc-update-btn').hidden, true);
    const sm = card.querySelector('rc-update-manage');
    assert.equal(sm.hidden, false);
    sm.dispatch('click');
    assert.deepEqual(calls, ['open', 'open']);
    // 入口缺失时给简短手动指路，不触发刷新
    api.openExtensionsManager = () => false;
    sm.dispatch('click');
    assert.ok(toasts.some(([kind, text]) => kind === 'info' && /打开酒馆.*管理扩展.*更新潮汐月信/.test(text)));
    assert.deepEqual(api.calls, [], 'no settings writes, no reload');
    ui.destroy();
    delete globalThis.toastr;
});

test('available update popup waits for idle, onboarding/other popups/drafts/generation, marks read only when shown', async () => {
    for (const scenario of ['busy-generating', 'draft', 'open-panel', 'onboarding', 'recognition-notice']) {
        const t = setupReal(s => { s.settings.onboardingDone = scenario !== 'onboarding'; });
        const send = t.doc.createElement('textarea'); send.setAttribute('id', 'send_textarea'); t.doc.getElementById('send_form').appendChild(send);
        if (scenario === 'draft') { send.value = '未发送'; t.doc.querySelector = sel => sel === '#send_textarea' ? send : null; }
        if (scenario === 'open-panel') t.ui.open('calendar');
        const created = scenario === 'recognition-notice' ? [] : installConfirmPopup();
        const toasts = spyToastr();
        const panelOpen = scenario === 'open-panel';
        if (panelOpen) assert.ok(t.doc.body.findAll(n => hasCls(n, 'rc-sheet')).length > 0, 'panel is open');
        if (scenario === 'recognition-notice') {
            // 老用户的旧更新提示同一时刻待显示：先显示旧提示，更新可用提醒必须让开
            delete globalThis.SillyTavern;
            t.api.getRecognitionUpdateNotice = () => ({ smartEnabled: false, busy: false });
            t.api.acknowledgeRecognitionUpdate = () => { t.api.getRecognitionUpdateNotice = () => null; return true; };
            t.ui.refresh();
            assert.ok(recNotice(t.doc) || t.doc.body.findAll(n => hasCls(n, 'rc-recnotice')).length === 1, 'old notice takes precedence');
            installConfirmPopup({ created });
        }
        let shown = 0, skipped = 0, current = true, busy = scenario === 'busy-generating';
        const meta = { key: scenario, isCurrent: () => current, isBusy: () => busy, onShown: () => { shown++; return true; }, onSkipped: () => { skipped++; }, openManager: () => true };
        const p = t.ui.notifyUpdateAvailable(meta);
        await tick(); await tick();
        const updateToastsBeforeIdle = toasts.filter(([, text]) => /新版本/.test(text)).length;
        if (scenario === 'busy-generating') {
            assert.equal(shown, 0, scenario + ': never marks read while not shown');
            assert.equal(created.length, 0, scenario + ': not shown yet');
            assert.equal(toasts.length, 0, scenario + ': no simultaneous toast');
            // 在真正空闲前先切走账号/版本：过期后不弹，也不能提前记已读
            current = false;
            t.ui.refresh();
            assert.equal(await p, false);
            assert.equal(created.length, 0);
            assert.equal(skipped, 1);
            assert.equal(shown, 0);
            t.ui.destroy(); delete globalThis.toastr; delete globalThis.SillyTavern;
            continue;
        }
        assert.equal(shown, 0, scenario + ': never marks read while not shown');
        assert.equal(created.length, 0, scenario + ': not shown yet');
        assert.equal(toasts.length, 0, scenario + ': no simultaneous toast');
        if (scenario === 'draft') {
            send.value = ''; t.ui.refresh();
        } else if (panelOpen) {
            const sheet = t.doc.body.findAll(n => hasCls(n, 'rc-sheet')).find(n => byText(n, '×'));
            assert.ok(sheet);
            byText(sheet, '×').dispatch('click');
            await tick(); await tick();
        } else if (scenario === 'onboarding') {
            byText(obCard(t.doc), '跳过').dispatch('click');
            await tick(); await tick();
        } else if (scenario === 'recognition-notice') {
            const old = recNotice(t.doc) || t.doc.body.findAll(n => hasCls(n, 'rc-recnotice'))[0];
            assert.ok(old);
            byText(old, '保持原样').dispatch('click');
            await tick(); await tick();
            assert.equal(recNotice(t.doc), null, 'old notice must close before marking ready');
            t.ui.updateStatus('available');
        }
        await Promise.resolve(); await tick();
        assert.equal(shown, 1, scenario + ': marks read once when actually shown');
        assert.equal(created.length, 1, scenario + ': one popup after idle');
        assert.equal(await p, true);
        const popup = created[0];
        assert.equal(popup.opts.okButton, '前往管理扩展');
        assert.equal(popup.opts.cancelButton, '知道了');
        assert.equal(toasts.filter(([, text]) => /新版本/.test(text)).length, updateToastsBeforeIdle, 'never update toast + popup for the same event');
        // 重复同一事件不再叠第二层
        const dup = t.ui.notifyUpdateAvailable(meta);
        await tick();
        assert.equal(created.length, 1, 'same event while open does not duplicate');
        assert.equal(await dup, true);
        popup.answer(POPUP_RESULT.NEGATIVE);
        await tick(); await tick();
        assert.equal(t.ui.hasUnsavedWork(), false);
        t.ui.destroy();
        delete globalThis.toastr; delete globalThis.SillyTavern;
    }
});

test('available update popup opens manager only after confirm close; 知道了/Esc/close dismiss without writes or refresh', async () => {
    const t = setupReal(s => { s.settings.onboardingDone = true; });
    const created = installConfirmPopup();
    const toasts = spyToastr();
    let opened = 0, closedBeforeOpen = false, lastPopup = null;
    const meta = key => ({
        key, isCurrent: () => true, onShown: () => true, onSkipped: () => {},
        openManager: () => { closedBeforeOpen = lastPopup?.__closed === true; opened++; return true; },
    });
    // 模拟酒馆 Popup：用户点按钮/Esc 后先关闭对话框，再兑现 show()，所以打开管理页发生在关闭之后
    class WrappedPopup {
        constructor(content, type, input, opts) {
            this.content = content; this.type = type; this.input = input; this.opts = opts;
            this.dlg = t.doc.createElement('dialog'); this.dlg.open = true;
            lastPopup = this;
        }
        show() {
            return new Promise(r => {
                this.answer = v => { this.dlg.open = false; this.__closed = true; r(v); };
            });
        }
    }
    globalThis.SillyTavern = { getContext: () => ({ Popup: WrappedPopup, POPUP_TYPE: { TEXT: 1, CONFIRM: 2, DISPLAY: 4 }, POPUP_RESULT }) };
    const before = structuredClone(t.api.calls);
    // 知道了：收起，不打开管理扩展，不改设置，不刷新
    const p = t.ui.notifyUpdateAvailable(meta('dismiss'));
    await tick();
    assert.equal(await p, true);
    assert.equal(lastPopup.opts.okButton, '前往管理扩展');
    assert.equal(lastPopup.opts.cancelButton, '知道了');
    lastPopup.answer(POPUP_RESULT.NEGATIVE);
    await tick(); await tick();
    assert.equal(opened, 0);
    assert.deepEqual(t.api.calls, before);
    // Esc / 取消同样
    const p2 = t.ui.notifyUpdateAvailable(meta('cancel'));
    await tick();
    lastPopup.answer(POPUP_RESULT.CANCELLED);
    await tick(); await tick();
    assert.equal(opened, 0);
    assert.deepEqual(t.api.calls, before);
    // 明确确认：先关闭提醒窗，再打开宿主管理页
    const p3 = t.ui.notifyUpdateAvailable(meta('go'));
    await tick();
    lastPopup.answer(POPUP_RESULT.AFFIRMATIVE);
    await tick(); await tick(); await tick();
    assert.equal(opened, 1, 'confirm opens manager once');
    assert.equal(closedBeforeOpen, true, 'only after reminder popup closes');
    assert.equal(toasts.length, 0);
    assert.deepEqual(t.api.calls, before, 'no settings writes, no reload');
    t.ui.destroy();
    delete globalThis.toastr; delete globalThis.SillyTavern;
});

test('available update popup falls back to short toast when native Popup missing/fails and never blocks usage', async () => {
    for (const mode of ['missing', 'failCtor', 'failShow']) {
        const t = setupReal(s => { s.settings.onboardingDone = true; });
        const toasts = spyToastr();
        if (mode === 'missing') delete globalThis.SillyTavern;
        else if (mode === 'failCtor') {
            globalThis.SillyTavern = { getContext: () => ({ Popup: class { constructor() { throw new Error('x'); } }, POPUP_TYPE: { CONFIRM: 2 } }) };
        } else if (mode === 'failShow') {
            globalThis.SillyTavern = { getContext: () => ({ Popup: class { show() { return Promise.reject(new Error('x')); } }, POPUP_TYPE: { CONFIRM: 2 } }) };
        }
        let shown = 0, skipped = 0;
        const meta = { key: mode, isCurrent: () => true, onShown: () => { shown++; return true; }, onSkipped: () => { skipped++; }, openManager: () => { throw new Error('must not open'); } };
        const r = await t.ui.notifyUpdateAvailable(meta);
        await tick(); await tick();
        assert.equal(r, true, mode + ': fallback counts as shown');
        assert.equal(shown, 1, mode + ': fallback marks read and does not re-notify');
        assert.equal(skipped, 0);
        assert.ok(toasts.some(([kind, text]) => kind === 'info' && /新版本.*管理扩展.*不会自动安装/.test(text)), mode + ': original short hint');
        // 面板仍可正常打开，不被卡住
        byText(drawerOf(t.doc), '打开潮汐月信').dispatch('click');
        assert.ok(isPanel(slotOf(t.doc)));
        t.ui.destroy();
        delete globalThis.toastr; delete globalThis.SillyTavern;
    }
});

test('available update popup does not layer over existing host Popup; stale/up-to-date/update-started cancels pending prompt', async () => {
    const t = setupReal(s => { s.settings.onboardingDone = true; });
    const created = installConfirmPopup();
    const host = t.doc.createElement('dialog');
    host.className = 'popup'; host.setAttribute('open', '');
    t.doc.body.appendChild(host);
    t.doc.querySelector = sel => host.parentNode && /dialog\[open\]|\.popup/.test(sel) ? host : null;
    t.ui.updateStatus('available');
    t.ui.refresh();
    let shown = 0, skipped = 0, current = true;
    const meta = { key: 'host-popup', isCurrent: () => current, onShown: () => { shown++; return true; }, onSkipped: () => { skipped++; } };
    const p = t.ui.notifyUpdateAvailable(meta);
    await tick();
    assert.equal(created.length, 0, 'existing host popup blocks');
    assert.equal(shown, 0);
    host.remove();
    t.ui.refresh();
    assert.equal(await p, true);
    assert.equal(created.length, 1);
    assert.equal(shown, 1);
    created[0].answer(POPUP_RESULT.CANCELLED);
    await tick(); await tick();
    // 更新已无新版：updateStatus(null) 令过期待办取消且不写已读
    let shownS = 0, skippedS = 0;
    const pCancel = t.ui.notifyUpdateAvailable({ key: 'cancel', isCurrent: () => true, isBusy: () => true, onShown: () => { shownS++; return true; }, onSkipped: () => { skippedS++; } });
    t.ui.updateStatus(null);
    t.ui.refresh();
    assert.equal(await pCancel, false);
    assert.equal(created.length, 1);
    assert.equal(shownS, 0); assert.equal(skippedS, 1);
    // 更新已开始 pending/waiting：不弹新提醒，也不提前写已读
    t.ui.updateStatus('pending');
    t.ui.refresh();
    let shown2 = 0, skipped2 = 0, statusNow2 = 'pending';
    const p2 = t.ui.notifyUpdateAvailable({ key: 'pending', isCurrent: () => statusNow2 === 'available', isBusy: () => true, onShown: () => { shown2++; return true; }, onSkipped: () => { skipped2++; } });
    t.ui.refresh();
    assert.equal(created.length, 1);
    statusNow2 = 'available';
    t.ui.updateStatus('pending');
    assert.equal(await p2, false);
    assert.equal(shown2, 0); assert.equal(skipped2, 1);
    // 临时忙时：保持待办，不提前写已读；恢复空闲再弹
    let shownB = 0, skippedB = 0, busyNow = true;
    t.ui.updateStatus('available');
    t.ui.refresh();
    const pBusy = t.ui.notifyUpdateAvailable({ key: 'busy-start', isCurrent: () => true, isBusy: () => busyNow, onShown: () => { shownB++; return true; }, onSkipped: () => { skippedB++; } });
    await tick();
    assert.equal(created.length, 1, 'busy keeps pending without popup');
    assert.equal(shownB, 0); assert.equal(skippedB, 0);
    busyNow = false;
    t.ui.updateStatus('available');
    t.ui.refresh();
    assert.equal(await pBusy, true, 'after idle the reminder shows');
    created[1].answer(POPUP_RESULT.CANCELLED); await tick(); await tick();
    assert.equal(shownB, 1); assert.equal(skippedB, 0);
    assert.equal(created.length, 2);
    // 首次打开新手引导：不重叠，也不提前写已读；完成或跳过后才可提醒
    t.ui.destroy();
    const n = setupReal(s => { s.settings.onboardingDone = false; });
    const createdN = installConfirmPopup();
    let shownN = 0, skippedN = 0;
    const pn = n.ui.notifyUpdateAvailable({ key: 'new', isCurrent: () => true, onShown: () => { shownN++; return true; }, onSkipped: () => { skippedN++; } });
    await tick();
    assert.equal(createdN.length, 0, 'no overlap with first-run onboarding');
    assert.equal(shownN, 0);
    byText(obCard(n.doc), '跳过').dispatch('click');
    await tick(); await tick();
    assert.equal(await pn, true);
    assert.equal(createdN.length, 1);
    assert.equal(shownN, 1);
    createdN[0].answer(POPUP_RESULT.NEGATIVE);
    await tick();
    n.ui.destroy();
    delete globalThis.toastr; delete globalThis.SillyTavern;
});

// ---------- 0.1.6 供主线调用：hasUnsavedWork / updateStatus ----------
test('hasUnsavedWork: opening panels or saved state is clean; real drafts and busy count', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    assert.equal(ui.hasUnsavedWork(), false, 'fresh mount');
    ui.open('settings');
    assert.equal(ui.hasUnsavedWork(), false, 'just opening settings');
    ui.open('calendar');
    let ov = overlays(doc)[0];
    byAria(openCalSheet(doc, 'ann'), '添加纪念日').dispatch('click');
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
    evEditBtn(overlays(doc)[0]).dispatch('click');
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

    const period = overlays(doc)[0].findAll(n => n.tagName === 'INPUT' && n.attributes.min === '1' && n.attributes.max === '14')[0];
    period.value = '6'; period.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, 'period length preview is still an uncommitted field');
    period.dispatch('change');
    await tick(); await tick();
    assert.equal(api.raw.cycle.periodLength, 6);
    assert.equal(ui.hasUnsavedWork(), false, 'period length committed');

    byText(byAria(overlays(doc)[0], '规律'), '不规律').dispatch('click');
    await tick(); await tick();
    const variation = byAria(overlays(doc)[0], '波动天数');
    variation.value = '7'; variation.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, 'variation preview is still an uncommitted field');
    variation.dispatch('change');
    await tick(); await tick();
    assert.equal(api.raw.cycle.variationDays, 7);
    assert.equal(ui.hasUnsavedWork(), false, 'variation committed');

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
    let d = promptBox(env.doc, 'cycle:');
    assert.equal(env.ui.hasUnsavedWork(), false, 'template shown, untouched');
    pick(tplArea(d)[0], '轻轻提一句', 'input');
    assert.equal(env.ui.hasUnsavedWork(), true, 'prompt draft');
    byText(promptBox(env.doc, 'cycle:'), '保存模板').dispatch('click');
    await tick(); await tick();
    assert.equal(env.ui.hasUnsavedWork(), false, 'prompt saved');
    pick(tplArea(promptBox(env.doc, 'cycle:'))[0], '轻轻提一句', 'input');
    assert.equal(env.ui.hasUnsavedWork(), false, 'draft equal to saved template');
    // 日历日期区的日期模板同样计入草稿
    env.ui.open('calendar');
    openDateTpl(env.doc);
    pick(tplArea(promptBox(env.doc, 'date:'))[0], '今天{内容}', 'input');
    assert.equal(env.ui.hasUnsavedWork(), true, 'date template draft');
    byText(promptBox(env.doc, 'date:'), '撤销').dispatch('click');
    assert.equal(env.ui.hasUnsavedWork(), false, 'undo clears the date draft');
    env.ui.destroy();

    // 独立连接
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    const store = [{ id: 'c1', name: '识别', url: 'https://a.example/v1', model: 'm', hasKey: true, rememberKey: true }];
    Object.assign(api, {
        listCustomConnections: () => structuredClone(store),
        saveCustomConnection: async p => { store.push({ ...p, id: 'c2', hasKey: !!p.key }); ui.refresh(); },
        deleteCustomConnection: async () => {},
    });
    ui.open('settings');
    assert.equal(overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.textContent.startsWith('智能识别')).length, 0, '0.1.41-beta.3: smart recognition is not folded');
    browseSmartSource(overlays(doc)[0], '独立 API');
    const inner = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-custom-manager'))[0];
    byAria(inner(), '编辑连接').dispatch('click');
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
    env = setupReal(s => { s.settings.onboardingDone = false; }, withSetup);
    assert.equal(env.ui.hasUnsavedWork(), false, 'onboarding shown, untouched');
    const ob = obCard(env.doc);
    typeIn(obInput(ob, '周期(天)'), 30);
    assert.equal(env.ui.hasUnsavedWork(), true, 'typed onboarding cycle length');
    typeIn(obInput(ob, '周期(天)'), 28);
    assert.equal(env.ui.hasUnsavedWork(), false, 'typed back to the original value');
    const obSwitch = label => ob.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(label))[0].findAll(n => n.tagName === 'INPUT')[0];
    for (const label of ['天气与温度', '纪念日', '读取角色卡生日', '读取我的人设生日', '亲密记录', '读取记忆插件']) {
        const input = obSwitch(label), initial = input.checked;
        input.checked = !initial; input.dispatch('change');
        assert.equal(env.ui.hasUnsavedWork(), true, `${label} feature draft`);
        input.checked = initial; input.dispatch('change');
        assert.equal(env.ui.hasUnsavedWork(), false, `${label} restored to initial value`);
    }
    const weather = obSwitch('天气与温度');
    weather.checked = !weather.checked; weather.dispatch('change');
    byText(obCard(env.doc), '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.equal(env.api.raw.settings.onboardingDone, true);
    assert.equal(env.ui.hasUnsavedWork(), false, 'onboarding saved');
    env.ui.destroy();

    env = setupReal(s => { s.settings.onboardingDone = false; }, withSetup);
    const skipOb = obCard(env.doc);
    const intimacy = skipOb.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('亲密记录'))[0].findAll(n => n.tagName === 'INPUT')[0];
    intimacy.checked = !intimacy.checked; intimacy.dispatch('change');
    assert.equal(env.ui.hasUnsavedWork(), true, 'feature draft before skip');
    byText(skipOb, '跳过').dispatch('click');
    await tick(); await tick();
    assert.equal(env.ui.hasUnsavedWork(), false, 'onboarding skip discards the feature draft');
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
    byText(storyCard(overlays(doc)[0]), '手动').dispatch('click');
    await tick();
    assert.ok(ymdGroup(overlays(doc)[0], '今天'), 'manual opens the compact y/m/d');
    byAria(openCalSheet(doc, 'ann'), '添加纪念日').dispatch('click');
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
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.settings.smartModels = { other: 'keep-me' }; });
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
    assert.equal(modelSel().tagName, 'DIV', 'not a native select that only shows the fallback');
    assert.equal(modelSel().attributes.role, 'listbox');
    assert.deepEqual(modelSel().children.map(o => o.value), ['', 'gpt-a', 'gpt-b']);
    assert.deepEqual(modelSel().children.map(o => o.textContent), ['✓ 沿用酒馆当前模型', 'gpt-a', 'gpt-b'], 'list expanded right away, current choice marked');
    assert.match(ov().textContent, /只能列出部分模型，没列出的可以手填/);
    const opt = v => modelSel().children.find(o => o.value === v);
    opt('gpt-b').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { other: 'keep-me', '': 'gpt-b' } }], 'current connection saved under "" and other keys kept');
    assert.equal(modelInput().value, 'gpt-b');
    assert.equal(modelSel(), undefined, 'list folds after choosing');
    byText(ov(), '从 2 个模型中选择').dispatch('click');
    assert.equal(opt('gpt-b').attributes['aria-selected'], 'true', 'chosen model clearly selected');
    assert.ok(hasCls(opt('gpt-b'), 'rc-on'));
    assert.equal(opt('').attributes['aria-selected'], 'false');
    assert.equal(ui.hasUnsavedWork(), false);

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
    assert.ok(modelSel(), 'current connection list kept as the user left it (expanded)');
    assert.equal(modelSel().children.find(o => o.value === 'gpt-b').attributes['aria-selected'], 'true');
    assert.ok(!modelSel().children.some(o => o.value === 'p1-only'), 'p1 result not shown under current connection');
    pick(ov().findAll(n => n.tagName === 'SELECT' && !n.attributes['aria-label'])[0], 'p1');
    await tick();
    assert.deepEqual(modelSel().children.map(o => o.value), ['', 'p1-only']);
    assert.match(ov().textContent, /只获取到 1 个模型，没有更多。可重试或直接手填/);
    // 失败：说明原因，可重试，仍可手填；清空即删除该连接的键，沿用默认
    byText(ov(), '获取模型').dispatch('click');
    await tick();
    reqs.at(-1).reject(new Error('该连接不能列出模型'));
    await tick(); await tick();
    assert.match(ov().textContent, /获取模型失败：该连接不能列出模型。可点“获取模型”重试，或直接手填模型名/);
    assert.ok(byText(ov(), '获取模型'), 'retry available');
    assert.equal(modelSel(), undefined);
    pick(modelInput(), '  hand-1  ', 'input');
    modelInput().dispatch('change');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { other: 'keep-me', '': 'gpt-b', p1: 'hand-1' } }]);
    pick(modelInput(), '', 'input');
    modelInput().dispatch('change');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { other: 'keep-me', '': 'gpt-b' } }]);
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'), 'the page never calls the model itself');
    ui.destroy();
});

test('smart model: custom API target shows chosen model; hosts without listModels allow manual entry only', async () => {
    const t = setupCustom(s => { s.settings.smartProfileId = 'c1'; s.settings.smartModels = { c1: 'big-2' }; }, [{ id: 'c1', name: '甲', url: 'https://a.example/v1', model: 'm1', key: 'sk-1' }]);
    assert.equal(byText(t.ov(), '获取模型'), undefined, 'no fetch button without api.listModels');
    assert.equal(byAria(t.ov(), '识别模型').value, 'big-2');
    assert.match(byAria(t.ov(), '识别模型').attributes.placeholder, /连接默认（m1）/);
    t.ui.destroy();
});

test('period preference (浴血奋战): one switch, allow or unspecified, old avoid shows off, never enables pregnancy', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    const sw = () => byAria(overlays(doc)[0], '浴血奋战');
    assert.equal(sw().tagName, 'INPUT');
    assert.equal(sw().attributes.type, 'checkbox', 'a single switch, not a segmented choice');
    assert.equal(overlays(doc)[0].findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '浴血奋战').length, 0);
    assert.ok(!overlays(doc)[0].findAll(n => n.tagName === 'BUTTON').some(b => ['不干预', '避免', '允许'].includes(b.textContent)), 'old choices gone');
    assert.equal(sw().checked, false, 'default off (unspecified)');
    assert.ok(!sw().closest('rc-fold'), 'directly visible, not inside a fold');
    assert.doesNotMatch(overlays(doc)[0].textContent, /经期插入式情节偏好：只影响/, 'no long explanation');
    const prob = api.raw.cycle.pregnancy.probability;
    sw().checked = true; sw().dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { periodPreference: 'allow' }]);
    assert.equal(api.raw.cycle.pregnancy.enabled, false);
    assert.equal(api.raw.cycle.pregnancy.probability, prob, 'probability untouched');
    assert.match(api.getPromptView('cycle', 'notice').actual, /可接受插入式情节/);
    assert.equal(sw().checked, true);
    sw().checked = false; sw().dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { periodPreference: 'unspecified' }]);
    assert.doesNotMatch(api.getPromptView('cycle', 'notice').actual, /插入式/);
    assert.equal(api.raw.cycle.pregnancy.probability, prob);
    // 旧存档“避免”：显示为关，不发避免类提示；预览里也不出现
    api.raw.cycle.periodPreference = 'avoid';
    ui.refresh();
    assert.equal(sw().checked, false, 'old avoid shows off');
    assert.doesNotMatch(api.getPromptView('cycle', 'notice').actual, /避免/);
    await api.updateCycle({ periodPreference: 'allow' });
    // 周期“不告诉”：短句说明不会发送
    await api.updateCycle({ mode: 'player' });
    assert.match(overlays(doc)[0].textContent, /周期选了“不告诉”，这项不发送/);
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
    assert.doesNotMatch(ov.textContent, /概率只是剧情参数|医学数值/, 'no out-of-story disclaimer');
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

    // 缺剧情日：按阶段无法计算；验孕棒提示先设剧情日期，不报“暂未怀孕”
    const t2 = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null }; });
    t2.api.tryPregnancy = async () => ({ eligible: false, conceived: false, reason: 'no-date' });
    t2.ui.open('cycle');
    ov = overlays(t2.doc)[0];
    assert.match(ov.textContent, /当前概率：缺少日期，无法按阶段计算/);
    assert.equal(byText(ov, '试算一下'), undefined, 'old name gone');
    tapPregTest(t2.doc);
    await tick();
    assert.equal(overlays(t2.doc)[0].findAll(n => hasCls(n, 'rc-preg-result'))[0].textContent, '先设日期');
    assert.doesNotMatch(overlays(t2.doc)[0].textContent, /暂未怀孕/);
    assert.equal(t2.api.raw.cycle.pregnancy.conceivedDate, null, 'no-date never registers');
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
        s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true;
        s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null };
        s.cycle.reactions = [{ name: '腹痛', probability: 0.6 }];
    });
    for (const tab of ['calendar', 'cycle', 'settings']) {
        ui.open(tab);
        expandAll(doc);
        if (tab === 'calendar') {
            byAria(openCalSheet(doc, 'ann'), '添加纪念日').dispatch('click');
            assert.ok(noSample(overlays(doc)[0]), 'calendar ann sheet with editor: no sample / example');
            closeCalSheetInTest(doc);
            openCalSheet(doc, 'wx');
            assert.ok(noSample(overlays(doc)[0]), 'calendar wx sheet: no sample / example');
            closeCalSheetInTest(doc);
        }
        const ov = overlays(doc)[0];
        assert.ok(noSample(overlays(doc)[0]), tab + ': no sample / example');
        assert.doesNotMatch(overlays(doc)[0].textContent, /不会发送）|虚构内容/, tab);
    }
    ui.destroy();
    // 独立 API 编辑框同样不用举例占位
    const t = setupCustom();
    browseSmartSource(t.ov(), '独立 API');
    byText(t.ov(), '＋ 添加').dispatch('click');
    assert.ok(noSample(t.ov()), 'connection editor has no example placeholders');
    t.ui.destroy();
});

test('0.1.12: each page shows its template in place, one per item; settings diagnostics with last-assembly check only in 高级设置', () => {
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; });
    const get = api.getState;
    api.getState = () => ({ ...get(), requestCheck: { date: 'present', cycle: 'present', anniversaries: 'off', weather: 'missing' } });
    // 各项模板就在各自的告知开关下：日历有天候与纪念日两份（日期模板在日期区，收起），周期页一份，设置页没有
    for (const [tab, keys] of [['calendar', ['date:']], ['cycle', ['cycle:']], ['settings', []]]) {
        ui.open(tab);
        const ov = overlays(doc)[0];
        const boxes = ov.findAll(n => hasCls(n, 'rc-prompt'));
        assert.deepEqual(boxes.map(b => String(b.attributes['data-prompt']).replace(/[^:]*$/, '')), keys, tab + ': main page prompt editors match');
        assert.equal(promptAreas(ov).length, keys.length, tab + ': one editor each, no second copy');
        assert.ok(noOldPromptFlow(ov), tab + ': no view → edit → raw steps');
        assert.equal(ov.findAll(n => hasCls(n, 'rc-inject')).length, 0, tab + ': no diagnostics on the everyday view');
    }
    ui.open('calendar');
    for (const [kind, key] of [['wx', 'weather:'], ['ann', 'anniversaries:']]) {
        const sh = openCalSheet(doc, kind);
        assert.ok(sh, 'calendar sheet opens: ' + kind);
        const prompts = sh.findAll(n => hasCls(n, 'rc-prompt'));
        assert.deepEqual(prompts.map(b => String(b.attributes['data-prompt']).replace(/[^:]*$/, '')), [key], key + ' lives once in its sheet');
        assert.equal(promptAreas(sh).length, 1, key + ': one editor in its sheet');
        closeCalSheetInTest(doc);
    }
    ui.open('settings');
    const ov = openAdvanced(doc);
    assert.deepEqual(ov.findAll(n => hasCls(n, 'rc-prompt')).map(n => n.attributes['data-prompt']), [], '高级设置 holds only diagnostics');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-inject')).length, 1);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-inject-check')).length, 4, 'last assembly once per row');
    for (const kind of ['date', 'cycle', 'anniversaries', 'weather']) {
        assert.equal(injRow(ov, kind).findAll(n => hasCls(n, 'rc-inject-check')).length, 1, kind + ': one assembly check');
    }
    assert.deepEqual(injParts(injRow(ov, 'weather')), ['天气', '不发送', '暂无天候内容', '上次组装：未包含']);
    ui.destroy();
});

test('0.1.8: off / player / tell-anniversaries off show only the switch, no explanation, no editor', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'player'; s.settings.anniversaries.enabled = false; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.equal(labelInput(ov, '告诉角色周期').checked, false);
    assert.equal(promptBox(doc), undefined);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-mode')).length, 0, 'off: only the switch, no editor or hint');
    ui.open('calendar');
    openCalSheet(doc, 'ann'); ov = overlays(doc)[0];
    const annBox = () => annSheet(doc)?.findAll(n => hasCls(n, 'rc-ann-tell'))[0];
    assert.equal(annTell(annSheet(doc)).checked, false);
    assert.equal(annBox().findAll(n => hasCls(n, 'rc-mode')).length, 0, 'tell off: no mode block');
    const cb = annTell(annSheet(doc));
    cb.checked = true; cb.dispatch('change');
    await tick();
    ov = overlays(doc)[0];
    assert.equal(annBox().findAll(n => hasCls(n, 'rc-mode')).length, 1, 'tell on: modes back');
    assert.ok(promptBox(doc, 'anniversaries:'), 'and the template right below');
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
    assert.deepEqual(reg.children.map(b => b.textContent), ['规律', '不规律']);
    assert.equal(byText(reg, '规律').getAttribute('aria-checked'), 'true');
    byText(reg, '不规律').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { regularity: 'irregular' }]);
    assert.equal(byText(byAria(ov(), '规律'), '不规律').getAttribute('aria-checked'), 'true');
    assert.match(ov().textContent, /周期范围25～31天/);
    // 上次经期：一行年月日，全程无原生 select / 日期框，也没有月历；打开不写入
    const n = api.calls.length;
    anchorHead(ov()).dispatch('click');
    assert.ok(noSelect(), 'anchor editor has no select');
    assert.equal(nativeDate(ov()).length + monthGrids(ov()).length, 0);
    assert.ok(ymdGroup(ov(), '上次经期开始'));
    assert.equal(api.calls.length, n, 'opening never writes');
    // 周期跟剧情日，没有独立的自动/手动
    assert.equal(byAria(ov(), '日期'), undefined, 'no auto/manual switch on the cycle page');
    // 基础编辑直接露出：怎么告诉角色、阶段描述、随机反应常显；只有细调概率收起
    assert.ok(ov().findAll(x => hasCls(x, 'rc-tell'))[0].findAll(x => hasCls(x, 'rc-tell-sum')).length === 1, '告诉角色 is one row');
    assert.ok(ov().findAll(x => x.tagName === 'SUMMARY' && x.textContent === '周期阶段与反应')[0], '周期阶段与反应 is one row');
    const reactHead = ov().findAll(x => hasCls(x, 'rc-sub') && x.textContent === '随机反应')[0];
    assert.ok(reactHead && reactHead.closest('rc-phases'), '随机反应 inside the phase card');
    assert.equal(ov().findAll(x => x.tagName === 'SUMMARY' && x.textContent === '随机反应').length, 0);
    assert.equal(ov().findAll(n => n.attributes['aria-label'] === '阶段名称').length, 4, 'four phase names always editable');
    assert.equal(ov().findAll(n => n.attributes['aria-label'] === '阶段描述').length, 4, 'four descriptions always editable');
    const fine = ov().findAll(x => x.tagName === 'SUMMARY' && x.parentNode && hasCls(x.parentNode, 'rc-preg-tune'))[0];
    assert.ok(fine && !('open' in fine.parentNode.attributes), 'probability fold collapsed by default');
    assert.match(fine.textContent, /^概率(按阶段|固定)$/, 'one line: 概率 and the current way');
    const who = byAria(ov(), '谁先发现');
    assert.ok(who && who.closest('rc-fold'), 'discovery is one folded line');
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
    assert.equal(now.textContent, '当前概率 2%（经期） · 按阶段', '0.1.41: one line for today only; the test no longer reads a fertile day');
    assert.equal(c.findAll(n => hasCls(n, 'rc-preg-rule')).length, 0, 'no rule paragraph on the card');
    const howBtn = byAria(c, '说明：验孕棒怎么算');
    howBtn.dispatch('click');
    const rules = c.findAll(n => hasCls(n, 'rc-preg-rule-row')).map(n => n.textContent);
    assert.deepEqual(rules, ['亲密后不到 10 天暂测不出，显示可测日期', '第 10～13 天浅两条线', '第 14 天起两条线', '未怀孕一条线', '无记录可在月历上补记'], 'rules listed one per row');
    const rulesNode = c.findAll(n => hasCls(n, 'rc-preg-rules'))[0];
    assert.ok(rulesNode && rulesNode.closest('rc-preg-peek'), 'in the 验孕棒 row, under the test');
    assert.equal(rulesNode.hidden, false, 'shown after tapping how');
    howBtn.dispatch('click');
    assert.equal(rulesNode.hidden, true, 'tap again to hide');
    // 细调在折叠里；验孕棒是互斥折叠行，展开后点“测一下”
    const tune = c.findAll(n => hasCls(n, 'rc-preg-tune'))[0];
    assert.ok(byAria(tune, '经期概率'), 'phase inputs in the same fold');
    assert.ok(byAria(tune, '判定方式'), 'mode switch in the same fold');
    assert.ok(byAria(c, '谁先发现') && !byAria(c, '谁先发现').closest('rc-preg-tune'), 'discovery is not in the probability fold');
    assert.equal(tune.findAll(n => n.tagName === 'DETAILS').length, 0, 'no fold inside the fold');
    assert.ok(pregPeek(c), 'pregnancy test is one open row');
    tapPregTest(doc);
    await tick();
    assert.deepEqual(api.calls.at(-1), ['tryPregnancy']);
    const res = overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-result'));
    assert.equal(res.length, 1);
    assert.equal(res[0].textContent, '暂未怀孕');
    // 已受孕：显示状态和重置，不再显示当前概率与验孕棒
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    c = card(overlays(doc)[0]);
    assert.match(c.textContent, /受孕 2025-03-01/);
    assert.match(overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-sum'))[0].textContent, /预产期 2025-11-22/);
    assert.match(overlays(doc)[0].textContent, /（3 周 2 天）/);
    assert.equal(c.findAll(n => hasCls(n, 'rc-preg-now')).length, 0);
    assert.equal(byText(c, '验孕棒'), undefined);
    assert.doesNotMatch(overlays(doc)[0].textContent, /暂未怀孕|已怀孕/, 'old miss does not leak into the pregnancy view');
    await endPreg(doc);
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
    assert.doesNotMatch(/\n\.rc-prompt\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border/);
    assert.match(/\.rc-root \.rc-btn\[hidden\]\s*\{([^}]*)\}/.exec(css)?.[1] || '', /display:\s*none/, 'hidden undo button really hidden despite theme button styles');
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
    // 原生主弹窗：专用类限定整链限高禁滚，只有 .rc-body 滚；不再用单侧 gutter，桌面细条、粗指针/窄屏隐藏滚动条但保留可滚。
    assert.match(css, /dialog\.popup\[open\]\.rc-native-contained\s*\{[^}]*overflow:\s*hidden/, 'open main dialog forbids outer scrolling');
    assert.match(css, /dialog\.popup\[open\]\.rc-native-contained\s*\{[^}]*height:\s*min\(76vh, 76dvh\)/, 'open main dialog keeps the three-page equal height');
    assert.doesNotMatch(css, /\.rc-native-contained\.popup\s*\{[^}]*display:\s*flex/, 'closed dialog is not forced to flex');
    assert.match(css, /\.rc-native-contained \.rc-sheet\s*\{[^}]*flex:\s*1 1 auto/, 'contained sheet fills the limited chain');
    assert.match(css, /\.rc-root \.rc-row\.rc-smart-actions\s*\{[^}]*justify-content:\s*center/, 'restore/save group is horizontally centred');
    assert.doesNotMatch(css, /\.rc-body\s*\{[^}]*scrollbar-gutter/, 'no one-sided scrollbar gutter reservation');
    assert.match(css, /\.rc-body\s*\{[^}]*scrollbar-width:\s*thin/, 'desktop keeps a thin themed scrollbar');
    assert.match(css, /@media \(pointer: coarse\)[^{]*\{[\s\S]*?\.rc-body\s*\{[^}]*scrollbar-width:\s*none/, 'coarse pointer hides the bar but keeps scrolling');
    assert.match(css, /\.rc-smart-think-token\s*\{[^}]*white-space:\s*nowrap/, 'collapsed summary keeps 思考 together');
});

// ---------- 0.1.8 收尾：谁先发现、切页滚动与折叠、焦点、默认阶段描述、编辑不重复 ----------
test('0.1.8: discovery choice is inline, defaults to self, custom text editable; hidden while pregnancy is off', async () => {
    const off = setup(s => { s.settings.onboardingDone = true; });
    off.ui.open('cycle');
    assert.equal(byAria(overlays(off.doc)[0], '谁先发现'), undefined, 'off: only the switch');
    off.ui.destroy();

    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    const seg = () => byAria(overlays(doc)[0], '谁先发现');
    assert.equal(seg().attributes.role, 'radiogroup');
    assert.deepEqual(seg().children.map(b => b.textContent), ['自己', '角色', '自定义'], 'only three visible options');
    assert.equal(byText(seg(), '自己').getAttribute('aria-checked'), 'true', 'unset discovery defaults to self');
    assert.equal(nativeSelect(overlays(doc)[0]).length, 0);
    byText(seg(), '角色').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'partner' }]);
    assert.equal(byText(seg(), '角色').getAttribute('aria-checked'), 'true');
    assert.equal(byAria(overlays(doc)[0], '自定义发现方式'), undefined);
    byText(seg(), '自定义').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'custom' }]);
    const box = byAria(overlays(doc)[0], '自定义发现方式');
    assert.ok(box.attributes.placeholder && box.attributes.placeholder.includes('朋友') && box.attributes.placeholder.includes('意外'), 'placeholder gives friend/accident examples');
    pick(box, '  体检时医生说的  ');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discoveryText: '体检时医生说的' }]);
    assert.equal(byAria(overlays(doc)[0], '自定义发现方式').value, '体检时医生说的', 'custom text kept');
    // 受孕后仍可改：折成“谁先发现 [当前值]”，点开才是选项，选择与已写文字不变
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    assert.equal(seg(), undefined, 'folded once pregnant');
    const curBtn = byAria(overlays(doc)[0], '修改谁先发现');
    assert.equal(curBtn.textContent, '自定义', 'current value shown');
    curBtn.dispatch('click');
    assert.ok(seg(), 'discovery stays editable after conception');
    assert.equal(byText(seg(), '自定义').getAttribute('aria-checked'), 'true', 'choice unchanged');
    assert.equal(byAria(overlays(doc)[0], '自定义发现方式').value, '体检时医生说的', 'text kept');
    byText(seg(), '角色').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'partner' }]);
    ui.destroy();
});

test('0.1.51 discovery player labels: 自己 / dynamic character name / 自定义', async () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; s.discoveryPartnerName = '丁紫棠'; });
    ui.open('cycle');
    const seg = byAria(overlays(doc)[0], '谁先发现');
    assert.deepEqual(seg.children.map(b => b.textContent), ['自己', '丁紫棠', '自定义']);
    ui.destroy();
});

test('0.1.51 discovery legacy random: three buttons unselected, current value shown, render never rewrites', async () => {
    const { discoveryInstruction } = await import('../discovery.js');
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.discovery = 'random'; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    // 后端旧值 random 稳定，多次调用一致
    const cycle = { ...api.raw.cycle, mode: 'notice', seed: 'seed-legacy', pregnancy: { enabled: true, conceivedDate: '2025-03-01' }, discovery: 'random' };
    const first = discoveryInstruction(cycle);
    for (let i = 0; i < 8; i++) assert.equal(discoveryInstruction(cycle), first, 'legacy random stays stable');
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const seg = () => byAria(ov(), '谁先发现');
    assert.deepEqual(seg().children.map(b => b.textContent), ['自己', '角色', '自定义']);
    for (const b of seg().children) assert.equal(b.getAttribute('aria-checked'), 'false', 'legacy random: none highlighted');
    assert.ok(ov().findAll(n => hasCls(n, 'rc-disc-legacy') && n.textContent.includes('随机')).length, 'status line shows 随机');
    const foldValue = ov().findAll(n => n.tagName === 'DETAILS' && n.getAttribute('data-tell') === 'preg-disc')[0].findAll(n => hasCls(n, 'rc-tell-v'))[0];
    assert.equal(foldValue.textContent, '随机', 'collapsed value shows 随机');
    assert.equal(api.calls.filter(c => c[0] === 'updateCycle').length, 0, 'render never rewrites legacy discovery');
    assert.equal(api.raw.cycle.discovery, 'random', 'stored value not washed');
    byText(seg(), '自己').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle').at(-1), ['updateCycle', { discovery: 'self' }]);
    assert.equal(ov().findAll(n => hasCls(n, 'rc-disc-legacy')).length, 0, 'status cleared after choosing 自己');
    ui.destroy();
});

test('0.1.51 discovery legacy friend: backend still injects friend plan, UI keeps editable friend text, switching to custom keeps edits', async () => {
    const { discoveryInstruction } = await import('../discovery.js');
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.discovery = 'friend'; s.cycle.discoveryTexts = { friend: '老朋友酒桌上一句' }; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    const cycle = { ...api.raw.cycle, mode: 'notice', pregnancy: { enabled: true, conceivedDate: '2025-03-01' }, discovery: 'friend', discoveryTexts: { friend: '老朋友酒桌上一句' } };
    assert.ok(discoveryInstruction(cycle).includes('老朋友酒桌上一句'), 'friend sentence still injected');
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const seg = () => byAria(ov(), '谁先发现');
    for (const b of seg().children) assert.equal(b.getAttribute('aria-checked'), 'false', 'legacy friend: none highlighted');
    assert.ok(ov().findAll(n => hasCls(n, 'rc-disc-legacy') && n.textContent.includes('朋友')).length, 'status line shows 朋友');
    const friendBox = ov().findAll(n => n.attributes['data-discovery'] === 'friend')[0];
    assert.ok(friendBox && friendBox.tagName === 'TEXTAREA', 'friend text still editable');
    assert.equal(friendBox.value, '老朋友酒桌上一句');
    byText(seg(), '自定义').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle').at(-1), ['updateCycle', { discovery: 'custom' }]);
    assert.deepEqual(api.raw.cycle.discoveryTexts, { friend: '老朋友酒桌上一句' }, 'friend edits preserved after switching to custom');
    ui.destroy();
});

test('0.1.8: each tab remembers its own scroll; folds keep state across tab switches and close/reopen', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, dream: false, cardAvailable: true, days: {} }; });
    ui.open('calendar');
    const body = () => overlays(doc)[0].querySelector('rc-body');
    const tab = t => overlays(doc)[0].findAll(n => hasCls(n, 'rc-tab') && n.textContent === t)[0];
    assert.equal(overlays(doc)[0].querySelector('rc-sheet').getAttribute('data-tab'), 'calendar');
    body().scrollTop = 120;
    // 日历页：展开“亲密记录”，原生 details 自己展开，不重建面板
    const sheetBefore = overlays(doc)[0].querySelector('rc-sheet');
    const sum = overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.attributes['data-tell'] === 'tell:date')[0].findAll(n => n.tagName === 'SUMMARY')[0];
    sum.parentNode.open = true; sum.parentNode.dispatch('toggle');
    assert.equal(overlays(doc)[0].querySelector('rc-sheet'), sheetBefore, 'toggling a fold does not rebuild');
    assert.equal(body().scrollTop, 120, 'toggling a fold does not jump');
    tab('周期').dispatch('click');
    assert.equal(body().scrollTop, 0, 'new tab starts at its own top');
    body().scrollTop = 40;
    tab('设置').dispatch('click');
    assert.equal(body().scrollTop, 0, 'settings starts at its own top');
    body().scrollTop = 25;
    tab('日历').dispatch('click');
    assert.equal(body().scrollTop, 120, 'calendar scroll restored');
    tab('周期').dispatch('click');
    assert.equal(body().scrollTop, 40, 'cycle scroll restored');
    tab('设置').dispatch('click');
    assert.equal(body().scrollTop, 25, 'settings scroll restored');
    tab('日历').dispatch('click');
    const isOpen = () => 'open' in overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.attributes['data-tell'] === 'tell:date')[0].attributes;
    assert.ok(isOpen(), 'fold stays open after switching tabs');
    // 刷新（宿主状态变化）不改滚动与折叠
    ui.refresh();
    assert.equal(body().scrollTop, 120);
    assert.ok(isOpen());
    // 关掉再打开，折叠状态仍保留
    byText(overlays(doc)[0], '×').dispatch('click');
    assert.equal(overlays(doc).length, 0);
    ui.open('calendar');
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
    const b = byText(reg(), '不规律');
    b.focus();
    b.dispatch('click');
    await tick(); await tick();
    assert.equal(doc.activeElement.textContent, '不规律', 'focus restored on the rebuilt button');
    assert.ok(overlays(doc)[0].contains(doc.activeElement));
    const tab = overlays(doc)[0].findAll(n => hasCls(n, 'rc-tab') && n.textContent === '设置')[0];
    tab.focus();
    tab.dispatch('click');
    assert.equal(doc.activeElement.textContent, '设置', 'tab keeps focus after switching');
    assert.ok(overlays(doc)[0].contains(doc.activeElement));
    ui.destroy();
});

test('0.1.36 an old caring / joined-in wording: 恢复默认模板 goes back to the default wording in one write, for the cycle, weather and anniversaries', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.mode = 'care'; s.settings.weatherMode = 'care'; s.settings.anniversaries.mode = 'care'; });
    ui.open('cycle');
    byText(promptBox(doc, 'cycle:'), '恢复默认模板').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle').at(-1)[1], { templates: {}, mode: 'notice' });
    ui.open('calendar');
    byText(promptBox(doc, 'weather:'), '恢复默认模板').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherTemplate: '', weatherMode: 'notice' }]);
    byText(promptBox(doc, 'anniversaries:'), '恢复默认模板').dispatch('click');
    await tick(); await tick();
    const ann = api.calls.at(-1)[1].anniversaries;
    assert.equal(ann.mode, 'notice');
    assert.equal(Object.hasOwn(ann.templates || {}, 'care'), false);
    ui.destroy();
});

test('0.1.41-beta.2 补充识别词: lives in 高级设置, empty by default, adds to the built-in reading; an old list is kept, shown and switched on save', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, dream: false, cardAvailable: true, days: {} }; s.cycle.pregnancy = { enabled: true, mode: 'phase', probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    assert.equal(byAria(overlays(doc)[0], '算作发生了关系的说法'), undefined, 'gone from the pregnancy card');
    assert.doesNotMatch(overlays(doc)[0].textContent, /算作发生了关系的说法/);
    ui.open('settings');
    assert.equal(byAria(overlays(doc)[0], '补充识别词'), undefined, '0.1.41-beta.4: no longer at the bottom of settings');
    ui.open('calendar');
    assert.equal(byAria(overlays(doc)[0], '补充识别词'), undefined, '日历只留日常开关');
    ui.open('settings');
    let ov = openAdvanced(doc);
    const box = () => byAria(overlays(doc)[0], '补充识别词');
    assert.ok(advancedFold(doc).contains(box()), '补充词在故障排查里');
    assert.equal(box().value, '', 'empty by default, no built-in phrases prefilled');
    assert.equal(box().getAttribute('rows'), '1');
    box().value = '共赴巫山,一夜缠绵，巫山云雨'; box().dispatch('change'); await tick();
    assert.deepEqual(api.calls.at(-1)[1].pregnancy.intimacyWords, ['共赴巫山','一夜缠绵','巫山云雨']);
    assert.equal(box().value, '共赴巫山，一夜缠绵，巫山云雨');
    box().value = '一夜缠绵\n我们做了爱'; box().dispatch('change');
    await tick();
    let p = api.calls.at(-1)[1].pregnancy;
    assert.deepEqual([p.intimacyList, p.intimacyWords], [null, ['一夜缠绵']], 'built-ins stay on; a built-in phrase is not duplicated');
    api.raw.cycle.pregnancy = { ...api.raw.cycle.pregnancy, intimacyList: ['一夜缠绵', '我们做了爱'], intimacyWords: [] };
    ui.refresh();
    ov = overlays(doc)[0];
    assert.equal(box().value, '一夜缠绵', 'the old list is shown (without built-ins)');
    assert.match(ov.textContent, /旧版清单仍在使用/);
    box().value = '一夜缠绵\n共赴巫山'; box().dispatch('change');
    await tick();
    p = api.calls.at(-1)[1].pregnancy;
    assert.deepEqual([p.intimacyList, p.intimacyWords], [null, ['一夜缠绵', '共赴巫山']], 'saving switches to built-in + extra');
    byText(box().closest('rc-preg-words'), '清空').dispatch('click');
    await tick();
    p = api.calls.at(-1)[1].pregnancy;
    assert.deepEqual([p.intimacyList, p.intimacyWords], [null, []]);
    ui.destroy();
});


test('0.1.12: one template box per item, never a preview copy beside it, across mode switches', async () => {
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    const count = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-prompt')).length;
    assert.equal(count(), 1);
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-actual') || hasCls(n, 'rc-pre')).length, 0, 'no preview copy');
    for (const m of ['care', 'notice']) {
        setMode(api, ui, m);
        assert.equal(count(), 1, m + ': still one');
        assert.equal(promptAreas(overlays(doc)[0]).length, 1, m + ': one textarea');
    }
    // 切换模式不丢草稿：各模式草稿各自保留，切回来还在
    pick(tplArea(promptBox(doc, 'cycle:'))[0], '仅告知草稿', 'input');
    setMode(api, ui, 'care');
    assert.equal(tplArea(promptBox(doc, 'cycle:'))[0].value, '{内容}。可自然表达关心，避免生硬重复。', 'care shows its own template');
    assert.equal(ui.hasUnsavedWork(), true, 'draft of the other mode still counts');
    setMode(api, ui, 'notice');
    assert.equal(tplArea(promptBox(doc, 'cycle:'))[0].value, '仅告知草稿', 'draft kept across mode switches');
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
    assert.equal(chip.textContent, '晴 · 室外 12°');
    chip.dispatch('click');
    let ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-weather')).length, 1, 'chip opens the weather fold');
    byAria(ov, '校正我').dispatch('click');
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
// Mirror the current host's scene-bound day write for the synthetic UI hosts.
function installDayScene(api) {
    api.getWeatherDaySceneContext = id => ({ chatKey: api.raw.weatherChatKey, sceneKey: `synthetic:${id}` });
    api.setWeatherDayScene = async (id, date, patch, expected) => {
        assert.equal(expected?.dayDraft, true);
        assert.equal(expected.chatKey, api.raw.weatherChatKey);
        assert.equal(expected.sceneKey, `synthetic:${id}`);
        assert.equal(expected.date, date);
        assert.equal(expected.storyDate, api.raw.storyDate);
        return api.setWeatherDay(id, date, patch);
    };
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
    installDayScene(api);
    return env;
}
const wxDayBox = doc => overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day'))[0];
const wxDayInput = (doc, label) => wxDayBox(doc).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === label)[0];
function openWxDay(doc) {
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    byAria(overlays(doc)[0], '改这天天气').dispatch('click');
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
    byAria(overlays(doc)[0], '改这天天气').dispatch('click');
    const wxIn = wxDayInput(doc, '天气');
    wxIn.value = '雪'; wxIn.dispatch('input');
    byText(wxDayBox(doc), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(dayCalls(api).length, 1);
    assert.equal(dayCalls(api)[0][1], 'user');
    assert.equal(dayCalls(api)[0][2], '2025-03-14');
    assert.equal(dayCalls(api)[0][3], '{"weather":"雪"}');
    // 清空温度：只传 temperature:null
    byAria(overlays(doc)[0], '改这天天气').dispatch('click');
    const tIn = wxDayInput(doc, '室外°C');
    tIn.value = ''; tIn.dispatch('input');
    byText(wxDayBox(doc), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(dayCalls(api).length, 2);
    assert.equal(dayCalls(api)[1][3], '{"temperature":null}');
    // 有当日覆盖时可恢复：整日传 null
    byAria(overlays(doc)[0], '改这天天气').dispatch('click');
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
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-sel')).length, 0, 'old selected day dropped too');
    assert.equal(byAria(overlays(doc)[0], '改这天天气'), undefined, 'no editor entry without a selection');
    openWxDay(doc); // 在新聊天里重新选日再打开
    assert.equal(wxDayInput(doc, '天气').value, '晴', 'fresh value, no leaked draft');
    const again = wxDayInput(doc, '天气');
    again.value = '雾'; again.dispatch('input');
    api.raw.weatherChatKey = null; // 关闭聊天
    ui.refresh();
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day')).length, 0, 'no open chat drops day draft');
    assert.equal(dayCalls(api).length, 0, 'nothing was saved');
});

// ---------- 0.1.11 天候详情：分人合并、日内范围、无模拟标签、日期标明 ----------
test('weather detail: same place and weather merged with separate edit entries; range shown; no simulated tag', async () => {
    const people = [
        { id: 'user', name: '甲', region: '首尔', place: '', room: '', weather: '晴', temperature: -2, temperatureMin: -5, temperatureMax: 4, simulated: { weather: true, temperature: true }, locks: {} },
        { id: 'character', name: '乙', region: '首尔', place: '', room: '卧室', weather: '晴', temperature: -2, temperatureMin: -5, temperatureMax: 4, indoorTemperature: 21, simulated: { weather: true, temperature: true }, locks: {} },
        { id: 'person:丙', name: '丙', region: '釜山', place: '', room: '', weather: '小雨', temperature: 6, temperatureMin: null, temperatureMax: null, simulated: { weather: true, temperature: true }, locks: {} },
    ];
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; s.weather = { date: '2025-03-10', time: '18:00', people }; });
    api.setWeatherPerson = async (id, patch) => { api.calls.push(['setWeatherPerson', id, JSON.stringify(patch)]); };
    const barChips = form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather');
    assert.deepEqual(barChips.map(n => n.textContent), ['晴 · 室外 -2°'], 'bar: the player\'s own scene readings, without places');
    assert.equal(barChips[0].attributes.title, '天候');
    assert.doesNotMatch(barChips.map(n => n.textContent + (n.attributes.title || '')).join('|'), /另有|\+\d|釜山|小雨/, 'no count or other place in the bar chip or its title');
    const chip = barChips[0];
    chip.dispatch('click');
    const box = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    assert.doesNotMatch(box().textContent, /模拟|约-?\d/, 'no simulated tag or approximate mark');
    const wxHead = box().findAll(n => hasCls(n, 'rc-wx-head'))[0];
    assert.equal(box().findAll(n => hasCls(n, 'rc-wx-head')).length, 1, 'only one weather head');
    assert.equal(box().findAll(n => hasCls(n, 'rc-wx-title')).length, 1, 'single 天候 title inside head');
    assert.ok(wxHead.findAll(n => hasCls(n, 'rc-wx-title'))[0] && wxHead.findAll(n => hasCls(n, 'rc-wx-when'))[0]);
    assert.match(wxHead.findAll(n => hasCls(n, 'rc-wx-when'))[0].textContent, /^今天 · 3月10日 周一/);
    assert.ok(box().findAll(n => hasCls(n, 'rc-wx-body')).every(b => b.findAll(n => hasCls(n, 'rc-wx-head')).length === 0 && b.findAll(n => hasCls(n, 'rc-sub') && /^今天 ·/.test(n.textContent)).length === 0), 'date subtitle is not repeated in .rc-wx-body');
    assert.doesNotMatch(wxHead.textContent, /18:00/);
    const group = box().findAll(n => hasCls(n, 'rc-wx-scene'));
    assert.equal(group.length, 2, 'one block per scene');
    assert.equal(group[0].attributes['data-people'], 'user,character', 'same place and weather merged');
    assert.equal(group[0].findAll(n => hasCls(n, 'rc-item-title'))[0].textContent, '首尔', 'place written once');
    assert.equal(group[0].findAll(n => hasCls(n, 'rc-wx-sky'))[0].textContent, '晴 · 室外 -2°', 'current outdoor stays on the first line');
    assert.equal(group[0].findAll(n => hasCls(n, 'rc-wx-today'))[0].textContent, '今日-5~4°', 'today range has its own next line');
    assert.equal(group[0].textContent.split('晴').length - 1, 1, 'weather written once');
    // 多人场景：地点与天气在同一行，下面每人一整行，名字在左、差异在中、“校正”在最右
    const line = group[0].findAll(n => hasCls(n, 'rc-wx-line'))[0];
    assert.ok(line.contains(group[0].findAll(n => hasCls(n, 'rc-item-title'))[0]) && line.contains(group[0].findAll(n => hasCls(n, 'rc-wx-sky'))[0]), 'weather beside the place');
    const rows = group[0].findAll(n => hasCls(n, 'rc-wx-person'));
    assert.deepEqual(rows.map(n => n.attributes['data-person']), ['user', 'character'], 'one row per person');
    assert.deepEqual(rows.map(r => r.findAll(n => hasCls(n, 'rc-wx-name'))[0].textContent), ['甲', '乙'], 'names alone, not buttons');
    assert.ok(rows.every(r => r.findAll(n => hasCls(n, 'rc-wx-name'))[0].tagName === 'SPAN'));
    assert.deepEqual(rows.map(r => (r.findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent || '')), ['', '卧室 · 室内 21°'], 'room and indoor difference kept on the person');
    for (const r of rows) {
        const prow = r.findAll(n => hasCls(n, 'rc-wx-prow'))[0];
        assert.ok(prow.children.at(-1) && hasCls(prow.children.at(-1), 'rc-wx-fix') && prow.children.at(-1).textContent === '', 'pencil 校正 icon at the far right');
    }
    for (const name of ['甲', '乙', '丙']) assert.ok(byAria(box(), '校正' + name) && byAria(box(), '校正' + name).textContent === '', name + ' has its own pencil edit entry');
    // 异地的人单独一块；单人场景把地点与天气直接放在名字旁；范围为空时不显示
    assert.equal(group[1].attributes['data-people'], 'person:丙');
    assert.equal(group[1].findAll(n => hasCls(n, 'rc-wx-line')).length, 0, 'single-person scene: no separate line');
    const solo = group[1].findAll(n => hasCls(n, 'rc-wx-prow'))[0];
    assert.equal(solo.findAll(n => hasCls(n, 'rc-item-title'))[0].textContent, '釜山');
    assert.equal(solo.findAll(n => hasCls(n, 'rc-wx-sky'))[0].textContent, '小雨 · 室外 6°');
    // 点“校正”：只打开这一人的编辑框，用他自己的原值，编辑框不再重复姓名
    byAria(box(), '校正乙').dispatch('click');
    assert.equal(box().findAll(n => hasCls(n, 'rc-wx-edit')).length, 1);
    const ed = box().findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(ed.attributes['data-person'], 'character');
    assert.ok(rows[1].attributes['data-person'] === 'character' && box().findAll(n => hasCls(n, 'rc-wx-person') && n.attributes['data-person'] === 'character')[0].contains(ed), 'editor opens under its own row');
    assert.equal(ed.findAll(n => n.tagName === 'B' && n.textContent === '乙').length, 0, 'no repeated name in the editor');
    assert.equal(byAria(box(), '校正乙').attributes['aria-expanded'], 'true');
    assert.equal(byAria(ed, '房间'), undefined, '房间 no longer edited (场所 removed)');
    assert.equal(byAria(ed, '场所'), undefined);
    assert.equal(byAria(ed, '室内°C').value, '21');
    assert.ok(byAria(box(), '校正甲'), 'other member still editable');
    ui.destroy();
});

test('weather range only when both ends are meaningful; everyday text rounds to whole degrees without -0', async () => {
    const { rangeText, tempText, skyText } = await import('../ui.js');
    assert.equal(rangeText({ temperatureMin: -5, temperatureMax: 4 }), '-5~4°');
    assert.equal(rangeText({ temperatureMin: 3.25, temperatureMax: 9 }), '3~9°');
    assert.equal(rangeText({ temperatureMin: 0.8, temperatureMax: 8.2 }), '1~8°');
    assert.equal(rangeText({ temperatureMin: -0.4, temperatureMax: 2 }), '0~2°', 'no negative zero');
    for (const p of [{}, { temperatureMin: null, temperatureMax: 4 }, { temperatureMin: 4, temperatureMax: 4 }, { temperatureMin: 6, temperatureMax: 2 }, { temperatureMin: '1', temperatureMax: '5' }, { temperatureMin: NaN, temperatureMax: 5 }, { temperatureMin: 3.2, temperatureMax: 3.4 }]) {
        assert.equal(rangeText(p), '', JSON.stringify(p));
    }
    assert.equal(tempText(7.2), '7°');
    assert.equal(tempText(-0.4), '0°');
    assert.equal(tempText(-0.6), '-1°');
    assert.equal(tempText(-3.4), '-3°', 'negative rounds by degree magnitude');
    assert.equal(tempText(-3.8), '-4°');
    assert.equal(tempText(-0.2), '0°', 'never displays -0');
    assert.equal(tempText(-3.5), '-4°');
    assert.equal(tempText(2.5), '3°');
    assert.equal(tempText(null), '');
    assert.equal(skyText({ weather: '晴', temperature: -0.2 }), '晴 室外 0°');
});

test('weather detail for another calendar day is labelled with that date', () => {
    const { doc, api, ui } = setupWxDay();
    ui.open('calendar');
    ui.refresh();
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    weatherShown(doc);
    const head = overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-head'))[0];
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-head')).length, 1, 'single weather head');
    assert.match(head.textContent, /天候/);
    assert.match(head.findAll(n => hasCls(n, 'rc-wx-when'))[0].textContent, /^3月14日 周五/);
    assert.doesNotMatch(head.textContent, /剧情今天/);
    assert.ok(byText(head, '回到今天'));
    assert.equal(api.calls.length, 0);
    ui.destroy();
});

// ---------- 0.1.11 多人天候：按地点合并、只列有事实的人、按真实人物校正 ----------
test('weather grouping helpers: same place one outdoor weather, different places apart even at the same temperature', async () => {
    const { barWeather, outdoorGroups, hasWeatherFacts, factPeople } = await import('../ui.js');
    const P = (id, name, region, weather, temperature, extra = {}) => ({ id, name, region, place: '', room: '', weather, temperature, ...extra });
    // 同城三人：一份室外天气，不带名字
    assert.deepEqual(barWeather({ people: [P('user', '甲', '首尔', '晴', 8), P('character', '乙', '首尔', '晴', 8), P('person:丙', '丙', '首尔', '晴', 8)] }).map(x => x.text), ['晴 · 室外 8°']);
    // 异地同温不合并：细栏只放玩家所在地，不计其他地方个数
    assert.deepEqual(barWeather({ people: [P('user', '甲', '东京', '晴', 20), P('person:乙', '乙', '北京', '晴', 20)] }).map(x => [x.text, x.more]), [['晴 · 室外 20°', undefined]]);
    // 玩家没有天候时不借当前角色或配角的天气来填
    assert.deepEqual(barWeather({ people: [P('person:丙', '丙', '北京', '雪', 1), P('character', '乙', '首尔', '晴', 8)] }), [], 'no one else\'s weather stands in for the player');
    assert.equal(outdoorGroups([P('user', '甲', '东京', '晴', 20), P('person:乙', '乙', '北京', '晴', 20)]).length, 2, 'different cities stay apart');
    // 同地一方缺天气：看同一份室外天气
    const g = outdoorGroups([P('user', '甲', '首尔', '晴', 8), P('character', '乙', '首尔', '', null, { room: '卧室' })]);
    assert.equal(g.length, 1);
    assert.deepEqual([g[0].sky.weather, g[0].sky.temperature], ['晴', 8]);
    // 同地但读数冲突：仍是同一份室外天气，由副本按来源归一（同级时玩家优先）
    const clash = outdoorGroups([P('user', '甲', '首尔', '晴', 8), P('character', '乙', '首尔', '雨', 8)]);
    assert.equal(clash.length, 1);
    assert.equal(clash[0].sky.weather, '晴', 'same source level: the player\'s reading');
    // 都没有地点：没有异地证据，读数只差数值也合并
    assert.equal(outdoorGroups([P('user', '甲', '', '晴', 8), P('character', '乙', '', '晴', 8)]).length, 1);
    assert.equal(outdoorGroups([P('user', '甲', '', '晴', 8), P('character', '乙', '', '晴', null)]).length, 1);
    // hasFacts:false 隐藏，即使带着旧地点也不显示
    assert.equal(hasWeatherFacts(P('character', '群像合集', '东京', '', null, { hasFacts: false })), false);
    assert.equal(hasWeatherFacts({ id: 'character', name: '卡名' }), false, 'no facts at all');
    assert.equal(hasWeatherFacts(P('person:林乔', '林乔', '东京', '', null)), true);
    assert.deepEqual(factPeople({ people: [P('person:林乔', '林乔', '东京', '晴', 1), P('character', '卡', '东京', '', null, { hasFacts: false }), P('user', '我', '东京', '晴', 1)] }).map(p => p.id), ['user', 'person:林乔'], 'user first, hidden card dropped');
    assert.deepEqual(barWeather({ people: [P('character', '卡', '东京', '晴', 1, { hasFacts: false })] }), [], 'nothing leaks from hidden people');
});

function setupMulti(people, days = {}) {
    const env = setup(s => { s.settings.onboardingDone = true; s.weatherChatKey = 'chat-m'; s.weather = { date: '2025-03-10', time: null, people }; });
    const { api, ui } = env;
    api.getWeatherMonth = ym => (ym === '2025-03' ? structuredClone(days) : {});
    api.setWeatherPerson = async (id, patch) => { api.calls.push(['setWeatherPerson', id, JSON.stringify(patch)]); };
    api.setWeatherDay = async (id, date, patch) => { api.calls.push(['setWeatherDay', id, date, JSON.stringify(patch)]); ui.refresh(); };
    installDayScene(api);
    return env;
}
const MP = () => [
    { id: 'user', name: '小满', region: '上海', place: '', room: '', weather: '晴', temperature: 20, hasFacts: true, locks: {} },
    { id: 'character', name: '群像合集', region: '东京', place: '', room: '', weather: null, temperature: null, hasFacts: false, locks: {} },
    { id: 'person:林乔', name: '林乔', region: '东京', place: '', room: '', weather: '晴', temperature: 20, hasFacts: true, locks: {} },
    { id: 'person:王晴', name: '王晴', region: '北京', place: '', room: '', weather: '晴', temperature: 20, hasFacts: true, locks: {} },
];

test('multi-character card: bar, weather fold and profile list real people only; no card name without facts', () => {
    const people = MP();
    const { doc, form, api, ui } = setupMulti(people);
    const chips = form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather').map(n => n.textContent);
    assert.deepEqual(chips, ['晴 · 室外 20°'], 'bar keeps the player\'s own readings without any place');
    assert.doesNotMatch(form.textContent, /群像合集/);
    form.findAll(n => n.attributes['data-rc-focus'] === 'weather')[0].dispatch('click');
    const box = overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    assert.deepEqual(box.findAll(n => hasCls(n, 'rc-wx-scene')).map(n => n.findAll(x => hasCls(x, 'rc-item-title'))[0].textContent), ['上海', '东京', '北京'], 'everyone in the expanded weather');
    assert.doesNotMatch(box.textContent, /群像合集|他必须留/);
    for (const n of ['小满', '林乔', '王晴']) assert.ok(byAria(box, '校正' + n), n + ' editable');
    assert.equal(byAria(box, '校正群像合集'), undefined, 'hidden card name has no entry');
    // 档案预览同样只列有事实的人
    const actual = '当前天候：小满：上海，晴，室外20℃；林乔：东京，晴，室外20℃；王晴：北京，晴，室外20℃。';
    const view = api.getPromptView;
    api.getPromptView = (kind, mode) => (kind === 'weather' ? { template: '当前天候：{内容}。', defaultTemplate: '当前天候：{内容}。', actual: mode === 'notice' ? actual : '', example: '' } : view(kind, mode));
    const get = api.getState;
    api.getState = () => { const s = get(); return { ...s, preview: [s.preview, actual].join('\n') }; };
    ui.open('settings');
    const ov = overlays(doc)[0];
    assert.deepEqual(profileText(ov, 'weather'), ['小满：上海 · 晴 室外 20°', '林乔：东京 · 晴 室外 20°', '王晴：北京 · 晴 室外 20°']);
    assert.doesNotMatch(profileOf(ov, 'weather').textContent, /群像合集|东京 · 东京/);
    ui.destroy();
});

// 0.1.17：月历下的“天气 [玩家] [角色]”整排切换已删除；格子只按那一天自己的名单取玩家的天气
test('month view: no per-person picker even with several real scenes; each cell shows that day\'s player weather; others\' weather is not borrowed', () => {
    const day = MP().map(p => ({ ...p, weather: p.id === 'person:林乔' ? '雪' : p.weather }));
    const { doc, api, ui } = setupMulti(MP(), { '2025-03-14': { date: '2025-03-14', time: null, people: day } });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    assert.equal(byAria(ov(), '看谁的天气'), undefined, 'no picker');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-wx-who')).length, 0, 'no picker row under the legend');
    const cell = () => ov().findAll(n => n.attributes['aria-label'] === '2025-03-14')[0];
    assert.equal(cell().attributes.title, '晴', 'the player\'s weather, not the snowy friend in another city');
    // 今天的名单变了：格子仍按那一天自己的名单
    api.raw.weather.people = api.raw.weather.people.filter(p => p.id !== 'person:林乔');
    ui.refresh();
    assert.equal(cell().attributes.title, '晴');
    for (const p of api.raw.weather.people) p.region = '上海';
    ui.refresh();
    assert.equal(byAria(ov(), '看谁的天气'), undefined, 'single group: no picker either');
    assert.equal(cell().attributes.title, '晴');
    assert.equal(api.calls.length, 0, 'browsing never writes');
    ui.destroy();
});

test('day edit chooses real people including recognised side characters', async () => {
    const { doc, api, ui } = setupMulti(MP(), { '2025-03-14': { date: '2025-03-14', time: null, people: MP() } });
    ui.open('calendar');
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    byAria(overlays(doc)[0], '改这天天气').dispatch('click');
    const dayBox = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-day'))[0];
    const seg = byAria(dayBox(), '改谁的天气');
    assert.deepEqual(seg.children.map(b => b.textContent), ['小满', '林乔', '王晴'], 'no hidden card name, side characters present');
    byText(seg, '林乔').dispatch('click');
    const wx = dayBox().findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '天气')[0];
    assert.equal(wx.value, '晴');
    wx.value = '雨'; wx.dispatch('input');
    byText(dayBox(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'setWeatherDay').at(-1), ['setWeatherDay', 'person:林乔', '2025-03-14', '{"weather":"雨"}']);
    ui.destroy();
});

test('empty chat keeps manual calibration for user and character without inventing facts', () => {
    const { doc, ui } = setupMulti([]);
    ui.open('calendar');
    weatherShown(doc);
    const box = overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    assert.ok(byAria(box, '校正我') && byAria(box, '校正角色'), 'manual calibration kept');
    assert.match(box.textContent, /还没识别到天候和地点/);
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-group')).length, 0);
    ui.destroy();
});

// ---------- 0.1.11 获取模型：按钮下直接可见、可点列表、空结果与筛选 ----------
test('fetch models for the tavern current model (empty id): visible list, empty result says so, many models filterable', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.settings.smartProfileId = ''; });
    let next;
    api.listModels = id => { api.calls.push(['listModels', id]); return new Promise(r => { next = r; }); };
    ui.open('settings');
    const ov = () => overlays(doc)[0];
    const list = () => byAria(ov(), '从列表选择模型');
    // 空结果：清楚说明，可重试、可手填
    byText(ov(), '获取模型').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['listModels', '']);
    assert.ok(byText(ov(), '获取中…'), 'loading visible on the button');
    next({ models: [] });
    await tick(); await tick();
    assert.match(ov().textContent, /没有获取到更多模型。可点“获取模型”重试，或直接手填/);
    assert.equal(list(), undefined);
    assert.ok(byAria(ov(), '识别模型'), 'manual entry still there');
    // 很多模型：直接展开，可筛选，长名完整保存在 title 里
    const many = Array.from({ length: 12 }, (_, i) => `vendor/model-${i}-` + 'x'.repeat(i === 11 ? 120 : 1));
    byText(ov(), '获取模型').dispatch('click');
    await tick();
    next({ models: many });
    await tick(); await tick();
    assert.equal(list().children.length, 13, 'fallback plus every model');
    const filter = byAria(ov(), '筛选模型');
    assert.ok(filter, 'filter shown for many models');
    filter.value = 'model-1'; filter.dispatch('input');
    const visible = () => list().children.filter(b => !b.hidden).map(b => b.value);
    assert.deepEqual(visible(), ['', many[1], many[10], many[11]]);
    assert.equal(list().children.at(-1).attributes.title, many[11]);
    list().children.find(b => b.value === many[10]).dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartModels: { '': many[10] } }]);
    assert.equal(list(), undefined, 'folds after choosing');
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce' || (c[0] === 'updateSettings' && 'smartProfileId' in c[1])), 'main connection untouched');
    assert.doesNotMatch(ov().textContent, /sk-|密钥：/);
    ui.destroy();
});

test('model list style: capped height with scroll, long names ellipsised, selected obvious', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const box = /\.rc-model-list\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/max-height:\s*min\(40vh/, /overflow-y:\s*auto/]) assert.match(box, p);
    const opt = /\.rc-root \.rc-model-list \.rc-model-opt\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/text-overflow:\s*ellipsis/, /white-space:\s*nowrap/, /min-width:\s*0/]) assert.match(opt, p);
    assert.match(/\.rc-model-opt\.rc-on\s*\{([^}]*)\}/.exec(css)?.[1] || '', /var\(--rc-accent\)/);
});

test('same region with different places shares one outdoor weather and keeps each place', async () => {
    const { barWeather, outdoorGroups } = await import('../ui.js');
    const people = [
        { id: 'user', name: '甲', region: '首尔', place: '公寓', room: '', weather: '晴', temperature: 8 },
        { id: 'character', name: '乙', region: '首尔', place: '咖啡馆', room: '', weather: '晴', temperature: 8 },
        { id: 'person:丙', name: '丙', region: '首尔', place: '公寓', room: '', weather: '晴', temperature: 8 },
    ];
    const g = outdoorGroups(people);
    assert.equal(g.length, 1, 'one city, one outdoor weather');
    assert.deepEqual(g[0].loc, ['首尔', '']);
    assert.deepEqual(barWeather({ people }).map(x => x.text), ['晴 · 室外 8°']);
    // 不同地区同温仍分开
    assert.equal(outdoorGroups([people[0], { ...people[1], region: '釜山' }]).length, 2);
    // 天候栏保留各人场所
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.weather = { date: '2025-03-10', time: null, people: people.map(p => ({ ...p, locks: {} })) }; });
    ui.open('calendar');
    weatherShown(doc);
    const grp = overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-scene'));
    assert.equal(grp.length, 1);
    assert.equal(grp[0].findAll(n => hasCls(n, 'rc-item-title'))[0].textContent, '首尔');
    const head = overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-head'))[0];
    assert.equal(head.findAll(n => hasCls(n, 'rc-wx-now'))[0].textContent, '晴 室外 8°', 'shared weather right after the date');
    assert.equal(grp[0].findAll(n => hasCls(n, 'rc-wx-sky')).length, 0, 'not repeated in the scene');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0].textContent.split('晴').length - 1, 1, 'weather reported once');
    const line = id => grp[0].findAll(n => hasCls(n, 'rc-wx-person') && n.attributes['data-person'] === id)[0]?.findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent;
    assert.deepEqual(['user', 'character', 'person:丙'].map(line), ['公寓', '咖啡馆', '公寓'], 'each place kept on the person row');
    ui.destroy();
});

test('天候并列读数统一取整数：不同小数取整撞值也显示相同整数，负数不出现 -0', async () => {
    const { barWeather, skyTempText, regionSky, tempPair } = await import('../ui.js');
    const r = { id: 'region:scene', weather: '雨', temperature: 20.9, indoorTemperature: 21 };
    const show = (patch = {}, settings = {}) => barWeather({ regions: [{ ...r, ...patch }] }, settings)[0].text.replace(/\s+/g, ' ');
    assert.equal(show(), '雨 · 室内 21° 室外 21°');
    assert.equal(skyTempText(regionSky(r)).replace(/\s+/g, ' '), '雨 室内 21° 室外 21°');
    assert.equal(show({ temperature: 21 }), '雨 · 室内 21° 室外 21°');
    assert.equal(show({ temperature: 18.6 }), '雨 · 室内 21° 室外 19°');
    assert.equal(show({}, { weatherIndoor: false }), '雨 · 室外 21°');
    assert.equal(tempPair(-3.4, -3.8), '室内 -3°　室外 -4°');
    assert.equal(tempPair(-0.2, 0.4), '室内 0°　室外 0°');
    assert.equal(regionSky(r).temperature, 20.9, 'raw calculation precision stays available');
});

// ---------- 0.1.12：按场景合并天候、锁定一眼可见、取整温度、设置基础直达 ----------
test('0.1.12 scene weather: a person with no place but the same weather joins the scene for display only; editor keeps own values', async () => {
    const people = [
        { id: 'user', name: '小甲', region: '首尔', place: '', room: '', weather: '晴', temperature: 7.2, temperatureMin: 0.8, temperatureMax: 8.2, indoorTemperature: 21.6, hasFacts: true, locks: { location: true } },
        { id: 'character', name: '阿九', region: '', place: '', room: '', weather: '晴朗', temperature: null, temperatureMin: null, temperatureMax: null, indoorTemperature: null, hasFacts: true, locks: {} },
    ];
    const { doc, form, api, ui } = setupMulti(people);
    api.unlockWeatherPerson = async (id, field) => { api.calls.push(['unlockWeatherPerson', id, field]); };
    const chips = () => form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather');
    assert.deepEqual(chips().map(n => n.textContent), ['晴 · 室外 7°'], 'bar: one scene, whole degrees, no names');
    chips()[0].dispatch('click');
    const box = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    const scenes = box().findAll(n => hasCls(n, 'rc-wx-scene'));
    assert.equal(scenes.length, 1, 'one scene instead of two weather lines');
    assert.equal(box().findAll(n => hasCls(n, 'rc-wx-head'))[0].findAll(n => hasCls(n, 'rc-wx-now'))[0].textContent, '晴 室外 7°', 'shared weather and outdoor temperature after the date');
    assert.equal(scenes[0].findAll(n => hasCls(n, 'rc-wx-line'))[0].textContent, '首尔今日1~8°', 'place and today range on the next line');
    assert.doesNotMatch(box().textContent, /7\.2|0\.8|8\.2|-0°|晴朗/, 'no decimals squeezed together, one weather word');
    const personText = r => [r.findAll(n => hasCls(n, 'rc-wx-name'))[0].textContent, r.findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent].filter(Boolean).join(' · ');
    assert.deepEqual(scenes[0].findAll(n => hasCls(n, 'rc-wx-person')).map(personText), ['小甲 · 室内 22°', '阿九'], 'indoor kept apart from outdoor');
    assert.equal(byAria(overlays(doc)[0], '看谁的天气'), undefined, 'same scene: no month picker');
    // 同城合并时不在场景上挂锁，免得看成两人都被固定；只在校正页对应字段旁显示
    assert.equal(scenes[0].findAll(n => hasCls(n, 'rc-lock')).length, 0, 'no lock on a merged scene');
    assert.doesNotMatch(box().textContent, /手动固定|锁/, 'no text label for locks');
    byAria(box(), '校正小甲').dispatch('click');
    let ed = box().findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    const locks = ed.findAll(n => hasCls(n, 'rc-lock'));
    assert.deepEqual(locks.map(n => n.attributes['data-lock']), ['location'], 'only the locked field has a lock');
    assert.equal(locks[0].tagName, 'BUTTON');
    assert.equal(locks[0].attributes['aria-label'], '地区已手动固定，点按恢复自动');
    assert.equal(locks[0].attributes.title, '地区已手动固定，点按恢复自动');
    assert.equal(locks[0].textContent, '', 'icon drawn by CSS, no emoji');
    assert.ok(locks[0].parentNode.parentNode.contains(byAria(ed, '地区')), 'sits beside 地区');
    assert.equal(byAria(ed, '室外°C').value, '7.2', 'raw precision stays in the editor');
    assert.equal(byAria(ed, '室内°C').value, '21.6');
    assert.equal(byAria(ed, '地区').value, '首尔');
    locks[0].dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['unlockWeatherPerson', 'user', 'location']);
    // 编辑框用各人原值：阿九的地区仍为空、天气仍是原文；只提交改过的字段；没锁就没有锁图标
    byAria(box(), '校正阿九').dispatch('click');
    ed = box().findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(ed.attributes['data-person'], 'character');
    assert.equal(ed.findAll(n => hasCls(n, 'rc-lock')).length, 0, 'nothing fixed for 阿九');
    assert.equal(byAria(ed, '地区').value, '', 'shared scene region is not put into the editor');
    assert.equal(byAria(ed, '天气').value, '晴朗');
    assert.equal(byAria(ed, '室外°C').value, '', 'borrowed outdoor value is not put into the editor');
    pick(byAria(ed, '天气'), '小雨', 'input');
    byText(ed, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setWeatherPerson', 'character', '{"weather":"小雨"}'], 'never saves the shared region');
    // 会发给角色的天气与细栏同一写法
    const actual = '当前天候：首尔，晴，室外7℃，室内22℃。';
    const view = api.getPromptView;
    api.getPromptView = (kind, mode) => (kind === 'weather' ? { template: '当前天候：{内容}。', defaultTemplate: '当前天候：{内容}。', actual: mode === 'notice' ? actual : '', example: '' } : view(kind, mode));
    const get = api.getState;
    api.getState = () => { const s = get(); return { ...s, preview: [s.preview, actual].join('\n') }; };
    ui.open('settings');
    assert.deepEqual(profileText(overlays(doc)[0], 'weather'), ['首尔 · 晴 室外 7°', '小甲：室内 22°']);
    ui.destroy();
});

test('0.1.12 scene weather: different places or different weather stay apart; a different-place person is never moved', () => {
    const people = [
        { id: 'user', name: '甲', region: '首尔', place: '', room: '', weather: '晴', temperature: 8, hasFacts: true, locks: {} },
        { id: 'character', name: '乙', region: '', place: '', room: '', weather: '雨', temperature: null, hasFacts: true, locks: {} },
        { id: 'person:丙', name: '丙', region: '釜山', place: '', room: '', weather: '晴', temperature: 8, hasFacts: true, locks: {} },
    ];
    const { doc, form, ui } = setupMulti(people, { '2025-03-14': { date: '2025-03-14', time: null, people } });
    const barTexts = form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather').map(n => n.textContent);
    assert.deepEqual(barTexts, ['晴 · 室外 8°'], 'bar: player readings only; other scenes are not counted');
    ui.open('calendar');
    weatherShown(doc);
    const scenes = overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-scene'));
    assert.deepEqual(scenes.map(n => n.findAll(x => hasCls(x, 'rc-item-title'))[0]?.textContent ?? ''), ['首尔', '', '釜山'], 'no 地点未知 placeholder');
    assert.doesNotMatch(overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0].textContent, /地点未知|场所已隐藏/);
    assert.equal(scenes[1].findAll(n => hasCls(n, 'rc-wx-sky'))[0].textContent, '雨', 'different weather beside 乙');
    assert.equal(byAria(overlays(doc)[0], '看谁的天气'), undefined, 'no month picker even across real scenes');
    assert.equal(overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].attributes.title, '晴', 'the cell shows the player\'s own weather');
    ui.destroy();
});

test('0.1.12 locks: a small lock sits beside each locked field only, with accurate labels, and unlocks that field', async () => {
    const people = [{ id: 'user', name: '我', region: '上海', place: '公寓', room: '', weather: '雪', temperature: -3, indoorTemperature: 20, hasFacts: true, climate: { type: 'cold' }, locks: { weather: true, temperature: true, indoorTemperature: true } }];
    const { doc, api, ui } = setupMulti(people);
    api.unlockWeatherPerson = async (id, field) => { api.calls.push(['unlockWeatherPerson', id, field]); };
    ui.open('calendar');
    weatherShown(doc);
    const box = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    // 只有一个人时可准确标：天气与室外温度旁各一把锁（共同场景的天气在日期后），地点没锁就没有
    const scene = box().findAll(n => hasCls(n, 'rc-wx-scene'))[0];
    const now = box().findAll(n => hasCls(n, 'rc-wx-head'))[0].findAll(n => hasCls(n, 'rc-wx-now'))[0];
    const shown = box().findAll(n => hasCls(n, 'rc-lock'));
    assert.deepEqual(shown.map(n => n.attributes['data-lock']), ['weather', 'temperature']);
    assert.ok(shown.every(n => now.contains(n) && n.closest('rc-wx-sky')), 'beside the weather after the date');
    assert.deepEqual(shown.map(n => n.attributes['aria-label']), ['天气已手动固定', '室外温度已手动固定']);
    assert.ok(shown.every(n => n.attributes.role === 'img' && n.textContent === ''), 'icon, not text or emoji');
    assert.equal(scene.findAll(n => hasCls(n, 'rc-item-title'))[0].findAll(n => hasCls(n, 'rc-lock')).length, 0, 'location not locked: no lock');
    assert.doesNotMatch(box().findAll(n => hasCls(n, 'rc-wx-body'))[0].textContent, /手动固定|恢复/, 'no text labels');
    // 校正页：每个锁住的字段旁一把可点的锁，各自解锁；温度按“室内和室外”排在同一行
    const open = () => { byAria(box(), '校正我').dispatch('click'); return box().findAll(n => hasCls(n, 'rc-wx-edit'))[0]; };
    let ed = open();
    assert.deepEqual(ed.findAll(n => hasCls(n, 'rc-lock')).map(n => n.attributes['data-lock']), ['weather', 'indoorTemperature', 'temperature']);
    for (const field of ['weather', 'temperature', 'indoorTemperature']) {
        ed = open();
        ed.findAll(n => n.attributes['data-lock'] === field)[0].dispatch('click');
        await tick(); await tick();
        assert.deepEqual(api.calls.at(-1), ['unlockWeatherPerson', 'user', field], field);
    }
    assert.equal(api.calls.length, 3, 'each unlock is one separate call');
    // 气候：直接可选，没有第二层折叠；选“自动”保存即恢复
    ed = open();
    assert.equal(ed.findAll(n => n.tagName === 'DETAILS').length, 0, 'no nested climate fold');
    const climate = byAria(ed, '气候');
    assert.equal(climate.attributes.role, 'radiogroup');
    assert.equal(byText(climate, '寒冷').getAttribute('aria-checked'), 'true');
    assert.equal(byAria(ed, '最低°C'), undefined, 'custom details hidden until 自定义');
    byText(climate, '自定义').dispatch('click');
    ed = box().findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.ok(byAria(ed, '最低°C') && byAria(ed, '天气类型'), 'custom details appear');
    byText(byAria(ed, '气候'), '自动').dispatch('click');
    ed = box().findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    byText(ed, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setWeatherPerson', 'user', '{"climate":null}']);
    ui.destroy();
});

test('0.1.12 weather editor: with 场所 off only 地区 is shown and saved; hidden place and room are not sent', async () => {
    const people = [{ id: 'user', name: '我', region: '上海', place: '', room: '', weather: '晴', temperature: 10, hasFacts: true, locks: { location: true } }];
    const { doc, api, ui } = setupMulti(people);
    api.raw.settings.weatherPlace = false;
    ui.refresh();
    ui.open('calendar');
    weatherShown(doc);
    const box = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    byAria(box(), '校正我').dispatch('click');
    const ed = box().findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.ok(byAria(ed, '地区'), 'region editable');
    assert.equal(byAria(ed, '场所'), undefined);
    assert.equal(byAria(ed, '房间'), undefined);
    assert.equal(ed.findAll(n => n.attributes['data-lock'] === 'location').length, 1, 'location lock beside 地区');
    pick(byAria(ed, '地区'), '杭州', 'input');
    byText(ed, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setWeatherPerson', 'user', '{"region":"杭州"}'], 'only the visible field');
    ui.destroy();
});

// 天候设置：日历天候卡底部，与“告诉角色纪念日”同一写法
const wxSettings = doc => { openCalSheet(doc, 'wx'); return overlays(doc)[0]?.findAll(n => hasCls(n, 'rc-wx-settings'))[0]; };
const inDetails = n => { for (let p = n; p; p = p.parentNode) if (p.tagName === 'DETAILS') return true; return false; };

test('weather settings live at the bottom of the calendar weather card: 天气, then 温度 beside 室外/室内; 告诉角色天候 with modes below; 跟随剧情 not here; no 地区/场所', async () => {
    const { doc, api, ui } = setupCustom();
    let ov = overlays(doc)[0];
    const top = ov.findAll(n => hasCls(n, 'rc-modules'))[0];
    assert.ok(top && !top.closest('rc-fold'), 'module switches are direct');
    assert.ok(labelInput(top, '天候'), 'weather switch with the other modules');
    assert.equal(wxSettings(doc), undefined, 'no weather settings card in settings');
    assert.doesNotMatch(ov.textContent, /天候与地点|场所/);
    ui.open('calendar');
    // 天候识别不再有单独开关：日常开关和校正里都没有
    assert.equal(wxSettings(doc).findAll(n => n.attributes['data-k'] === 'weatherAuto').length, 0, 'no separate recognition switch');
    let card = wxSettings(doc);
    const wxCard = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    assert.ok(card && card.closest('rc-cal-sheet') && !inDetails(card), 'weather settings live in the 天候与设置 bottom sheet, root block not folded');
    assert.ok(hasCls(card, 'rc-tell-block'), 'same tell block as anniversaries');
    const labels = card.findAll(n => hasCls(n, 'rc-wx-toggles'))[0].findAll(n => hasCls(n, 'rc-switch-text')).map(n => n.textContent);
    assert.deepEqual(labels, ['天气'], 'first row: 天气 only; 地区 and 场所 removed, no 自动识别');
    assert.equal(card.findAll(n => hasCls(n, 'rc-switch')).some(n => n.textContent.trim() === '地区'), false, 'no region display switch');
    assert.doesNotMatch(card.textContent, /自动识别|跟随剧情/, 'the follow-story switch lives in 校正, not among daily switches');
    const kids = card.children.map(n => hasCls(n, 'rc-wx-show') ? 'show' : n.attributes['data-tell'] === 'tell:weather' ? 'tell' : null).filter(Boolean);
    assert.deepEqual(kids, ['show', 'tell'], '显示 row, then 告诉角色 row');
    const showBody = card.findAll(n => hasCls(n, 'rc-wx-show'))[0];
    assert.deepEqual(showBody.findAll(n => hasCls(n, 'rc-wx-toggles') || hasCls(n, 'rc-wx-temp-group')).map(n => hasCls(n, 'rc-wx-toggles') ? 'row1' : 'temp'), ['row1', 'temp'], 'inside 显示: 地区｜天气, then temperature');
    const group = card.findAll(n => hasCls(n, 'rc-wx-temp-group'))[0];
    assert.deepEqual(group.findAll(n => hasCls(n, 'rc-switch-text')).map(n => n.textContent), ['温度', '室外温度', '室内温度'], 'parent then the indented pair');
    assert.ok(group.findAll(n => hasCls(n, 'rc-wx-temp-kids'))[0].findAll(n => hasCls(n, 'rc-switch')).length === 2);
    assert.doesNotMatch(card.textContent, /模拟|室内外温度/, 'no extra simulation switch');
    assert.doesNotMatch(wxCard().textContent, /场所|天候与地点/);
    const tellLabel = () => wxSettings(doc).findAll(n => n.tagName === 'LABEL' && n.textContent === '告诉角色天候')[0];
    assert.ok(tellLabel(), '告诉角色天候 switch');
    assert.ok(byAria(wxSettings(doc), '怎么告诉角色'), 'one editor, no mode picker');
    assert.equal(byText(wxSettings(doc), '参与剧情'), undefined);
    assert.ok(card.contains(promptBox(doc, 'weather:')) && promptBox(doc, 'weather:').closest('rc-tell-fold'), 'template inside the 告诉角色 row, built right away');
    // 草稿：输入后切换温度总开关，草稿仍在；总开关只写自己
    typeTpl(promptBox(doc, 'weather:'), '天候草稿{内容}');
    const temp = labelInput(wxSettings(doc), '温度');
    assert.equal(temp.checked, true);
    temp.checked = false; temp.dispatch('change');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherTempEnabled: false }], 'parent writes only its own field');
    assert.equal(tplArea(promptBox(doc, 'weather:'))[0].value, '天候草稿{内容}', 'draft kept across refresh');
    assert.equal(ui.hasUnsavedWork(), true);
    byText(promptBox(doc, 'weather:'), '保存模板').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherTemplate: '天候草稿{内容}' }]);
    // 告诉角色天候：关只写 weatherInject，原方式保留；再开恢复
    api.raw.settings.weatherMode = 'care'; ui.refresh();
    let inj = tellLabel().findAll(n => n.tagName === 'INPUT')[0];
    inj.checked = false; inj.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherInject: false }]);
    assert.equal(promptBox(doc, 'weather:'), undefined, 'off: no modes or template');
    assert.ok(tellLabel(), 'switch stays in the card');
    inj = tellLabel().findAll(n => n.tagName === 'INPUT')[0];
    inj.checked = true; inj.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherInject: true }]);
    assert.equal(byAria(wxSettings(doc), '怎么告诉角色').attributes['data-mode'], 'care', 'way restored');
    // 关掉天候：整卡不再出现；再开回来，细项保持
    ui.open('settings');
    const topWx = () => labelInput(overlays(doc)[0].findAll(n => hasCls(n, 'rc-modules'))[0], '天候');
    let wx = topWx(); wx.checked = false; wx.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherEnabled: false }]);
    ui.open('calendar');
    assert.equal(wxSettings(doc), undefined, 'weather off: whole section hidden');
    ui.open('settings');
    wx = topWx(); wx.checked = true; wx.dispatch('change');
    await tick();
    ui.open('calendar');
    card = wxSettings(doc);
    assert.ok(card && !inDetails(card), 'back');
    assert.equal(labelInput(card, '温度').checked, false, 'temperature parent kept off');
    assert.equal(labelInput(card, '室外温度').checked, true, 'children keep their ticks while the parent is off');
    ui.open('settings');
    ov = overlays(doc)[0];
    // 智能识别说明仍在开关旁；独立接口仍说明密钥保存位置
    assert.equal(ov.findAll(n => hasCls(n, 'rc-smart-cost'))[0].textContent, '可能计费');
    assert.doesNotMatch(ov.textContent, /可能收费/);
    browseSmartSource(ov, '独立 API');
    ov = overlays(doc)[0];
    byText(ov, '＋ 添加').dispatch('click');
    assert.match(overlays(doc)[0].textContent, /密钥存在本浏览器，同一网站的其他脚本可以读取/);
    ui.destroy();
});

test('anniversary preview excludes card/persona birthdays when a sendable event shares the day', () => {
    const { doc, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.storyDate = '2025-03-14';
        s.events = [
            { id: 'manual-day', title: '普通纪念日', date: '2025-03-14', type: 'anniversary', source: 'manual' },
            { id: 'card-day', title: '角色生日', date: '2025-03-14', type: 'birthday', source: 'card' },
            { id: 'persona-day', title: '人设生日', date: '2025-03-14', type: 'birthday', source: 'persona' },
        ];
    });
    ui.open('settings');
    assert.deepEqual(profileText(overlays(doc)[0], 'anniversaries'), ['普通纪念日']);
    assert.doesNotMatch(profileOf(overlays(doc)[0], 'anniversaries').textContent, /角色生日|人设生日/);
    ui.destroy();
});

test('temperature: an old save with only outdoor on keeps it; each child writes only itself; the parent greys both out and restores them; legacy 不告诉 weather is shown off and opens as 仅告知', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.weatherIndoor = false; s.settings.weatherMode = 'player'; });
    ui.open('calendar');
    const card = () => wxSettings(doc);
    const parent = () => labelInput(card(), '温度'), out = () => labelInput(card(), '室外温度'), inn = () => labelInput(card(), '室内温度');
    const label = text => card().findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(text))[0];
    assert.deepEqual([parent().checked, out().checked, inn().checked], [true, true, false], 'old save: outdoor only, as before');
    assert.equal(api.calls.filter(c => c[0] === 'updateSettings').length, 0, 'not rewritten on open');
    inn().checked = true; inn().dispatch('change'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherIndoor: true }], 'child writes only itself');
    parent().checked = false; parent().dispatch('change'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherTempEnabled: false }]);
    assert.deepEqual([out().checked, inn().checked], [true, true], 'ticks kept');
    for (const t of ['室外温度', '室内温度']) {
        assert.ok(hasCls(label(t), 'rc-disabled') && label(t).attributes['aria-disabled'] === 'true', `${t} greyed out`);
        assert.ok(Object.hasOwn(label(t).findAll(n => n.tagName === 'INPUT')[0].attributes, 'disabled'), `${t} not tappable`);
    }
    const before = api.calls.length;
    out().checked = false; out().dispatch('change'); await tick();
    assert.equal(api.calls.length, before, 'a greyed child writes nothing');
    ui.refresh();
    parent().checked = true; parent().dispatch('change'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherTempEnabled: true }]);
    assert.deepEqual([out().checked, inn().checked], [true, true], 'restored as they were');
    assert.ok(!hasCls(label('室外温度'), 'rc-disabled'));
    const tell = () => labelInput(card(), '告诉角色天候');
    assert.equal(tell().checked, false, 'legacy player shown off');
    tell().checked = true; tell().dispatch('change'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { weatherInject: true, weatherMode: 'notice' }], 'one write, never back to 不告诉');
    ui.destroy();
});

test('0.1.12 style: scene names are small wrapping chips, profile labels fit four characters, hidden buttons stay hidden', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-row\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*wrap/, 'name row wraps on phones');
    assert.match(/\.rc-wx-names\s*\{([^}]*)\}/.exec(css)?.[1] || '', /gap:\s*4px/);
    assert.match(/\.rc-root \.rc-wx-names \.rc-chip\s*\{([^}]*)\}/.exec(css)?.[1] || '', /text-overflow:\s*ellipsis/);
    assert.match(/\n\.rc-profile-sec\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-template-columns:\s*4\.4em 1fr/, '本次开始 / 下次预计 fit the label column');
    assert.match(/\.rc-root \.rc-btn\[hidden\]\s*\{([^}]*)\}/.exec(css)?.[1] || '', /display:\s*none/);
    assert.doesNotMatch(css, /rc-wx-member|rc-wx-group|rc-fold\.rc-prompt|rc-wx-lock|rc-local/, 'old per-person rows, lock text rows and prompt fold rules removed');
    // 小锁：CSS 画出，颜色跟随主题文字色
    const lock = /\.rc-root \.rc-lock\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(lock, /border:\s*1\.5px solid currentColor/);
    assert.match(lock, /color:\s*var\(--rc-muted\)/);
    assert.match(/\.rc-root \.rc-lock::before\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border-bottom:\s*0/, 'shackle');
    assert.match(/\.rc-sendview\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border-top/, 'sent content is the lower half of the control card');
});

// ---------- 剧情状态栏：最新角色消息正文下方一张小卡 ----------
// 照酒馆 release 模板：#chat > .mes[mesid][is_user][is_system] > .mes_block > .mes_text，正文后还有其他兄弟节点
function addMes(doc, chat, id, { user = false, system = false } = {}) {
    const mes = doc.createElement('div');
    mes.setAttribute('class', 'mes');
    mes.setAttribute('mesid', String(id));
    mes.setAttribute('is_user', String(user));
    mes.setAttribute('is_system', String(system));
    const block = mes.appendChild(doc.createElement('div'));
    block.setAttribute('class', 'mes_block');
    const text = block.appendChild(doc.createElement('div'));
    text.setAttribute('class', 'mes_text');
    text.appendChild(doc.createTextNode(`第${id}楼正文`));
    const after = block.appendChild(doc.createElement('div'));
    after.setAttribute('class', 'mes_bias');
    chat.appendChild(mes);
    return { mes, block, text, after };
}
const scCards = doc => doc.documentElement.findAll(n => hasCls(n, 'rc-story-card'));
const scTexts = card => card.findAll(n => hasCls(n, 'rc-sc-chip')).map(n => n.textContent);
function setupCard(mut, msgs = [[0], [1, { user: true }], [2]]) {
    const env = makeDocument();
    globalThis.document = env.doc;
    const rows = msgs.map(([id, o]) => addMes(env.doc, env.chat, id, o));
    const s = defaultState();
    s.settings.onboardingDone = true; s.settings.storyCardEnabled = true; s.storyCardMessageId = 2;
    mut?.(s);
    const api = makeApi(s);
    const ui = mountUI(api);
    api.bind(ui);
    return { ...env, rows, api, ui };
}

test('story card: off by default; its switch sits next to 细栏 in the drawer and settings and only writes storyCardEnabled', async () => {
    const env = makeDocument();
    globalThis.document = env.doc;
    addMes(env.doc, env.chat, 0);
    const s = defaultState(); s.settings.onboardingDone = true; s.storyCardMessageId = 0;
    const api = makeApi(s);
    const ui = mountUI(api); api.bind(ui);
    assert.equal(scCards(env.doc).length, 0, 'default off');
    assert.ok(env.form.children.some(n => hasCls(n, 'rc-bar')), 'input bar unaffected');
    const drawerSw = drawerOf(env.doc).querySelector('rc-set-storyCardEnabled');
    assert.equal(drawerSw.checked, false);
    const labels = drawerOf(env.doc).findAll(n => n.tagName === 'LABEL').map(n => n.textContent);
    assert.equal(labels.indexOf('剧情状态栏'), labels.indexOf('聊天下方细栏') + 1, 'adjacent in the drawer');
    ui.open('settings');
    const top = overlays(env.doc)[0].findAll(n => hasCls(n, 'rc-display'))[0];
    const names = top.findAll(n => n.tagName === 'LABEL').map(n => n.textContent);
    assert.equal(names.indexOf('剧情状态栏'), names.indexOf('细栏') + 1, 'adjacent in settings');
    const cb = labelInput(top, '剧情状态栏');
    cb.checked = true; cb.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { storyCardEnabled: true }], 'only its own flag');
    assert.equal(api.raw.settings.injectEnabled, true, 'send settings untouched');
    assert.equal(scCards(env.doc).length, 1, 'shows at once');
    // 抽屉开关同样可关，细栏不受影响
    drawerSw.checked = false; drawerSw.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { storyCardEnabled: false }]);
    assert.equal(scCards(env.doc).length, 0);
    assert.ok(env.form.children.some(n => hasCls(n, 'rc-bar')));
    ui.destroy();
});

test('story card: right after the latest character message text, outside it; text and siblings untouched; date and phase first', () => {
    const { doc, rows, api, ui } = setupCard(s => { s.weather = { date: '2025-03-10', time: null, people: [{ id: 'user', name: '我', region: '上海', place: '', room: '', weather: '小雨', temperature: 12.4, hasFacts: true, locks: {} }] }; });
    const cards = scCards(doc);
    assert.equal(cards.length, 1, 'exactly one card');
    const { block, text, after } = rows[2];
    assert.equal(cards[0].parentNode, block, 'sibling inside .mes_block');
    assert.deepEqual(block.children.map(n => n.className.split(' ').at(-1)), ['mes_text', 'rc-story-card', 'mes_bias'], 'directly after the text, other nodes kept');
    assert.equal(text.textContent, '第2楼正文', 'message text untouched');
    assert.equal(text.children.length, 0, 'nothing inserted into the text');
    assert.ok(after.isConnected);
    const main = cards[0].findAll(n => hasCls(n, 'rc-sc-main'))[0];
    assert.deepEqual(scTexts(main), ['3月10日 周一', '经期 · 第3天'], 'first line: date and phase');
    assert.ok(hasCls(main.children[1], 'rc-period'));
    const extra = cards[0].findAll(n => hasCls(n, 'rc-sc-extra'))[0];
    assert.deepEqual(scTexts(extra), ['小雨 · 室外 12°'], 'weather without the city on the quieter second line');
    assert.equal(cards[0].attributes['aria-label'], '剧情状态');
    assert.doesNotMatch(cards[0].textContent, /模拟|发送|提示词|潮汐月信/, 'no technical words');
    assert.ok(!api.calls.length, 'showing writes nothing');
    ui.destroy();
    assert.equal(scCards(doc).length, 0, 'destroy removes the card');
});

test('story card: tapping date opens the calendar, phase opens cycle, weather opens the weather view; message handlers not triggered', () => {
    const { doc, rows, ui } = setupCard(s => { s.weather = { date: '2025-03-10', time: null, people: [
        { id: 'user', name: '我', region: '上海', place: '', room: '', weather: '晴', temperature: 20, hasFacts: true, locks: {} },
        { id: 'character', name: '他', region: '东京', place: '', room: '', weather: '雨', temperature: 9, hasFacts: true, locks: {} }] }; });
    let bubbled = 0;
    rows[2].mes.addEventListener('click', () => { bubbled++; });
    const chip = t => scCards(doc)[0].findAll(n => hasCls(n, 'rc-sc-chip') && n.textContent === t)[0];
    assert.ok(chip('晴 · 室外 20°'), 'player\'s own weather only');
    assert.doesNotMatch(scCards(doc)[0].textContent, /另有|上海|东京|雨/, 'no places and no count in the card');
    chip('3月10日 周一').dispatch('click');
    let ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-tab') && hasCls(n, 'rc-on'))[0].textContent, '日历');
    byText(ov, '×').dispatch('click');
    chip('经期 · 第3天').dispatch('click');
    ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-tab') && hasCls(n, 'rc-on'))[0].textContent, '周期');
    byText(ov, '×').dispatch('click');
    chip('晴 · 室外 20°').dispatch('click');
    ov = overlays(doc)[0];
    assert.ok(ov.findAll(n => hasCls(n, 'rc-weather'))[0].findAll(n => hasCls(n, 'rc-wx-scene')).length > 0, 'weather view shown');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-wx-scene')).length, 2, 'both places viewable there');
    assert.equal(bubbled, 0, 'clicks do not reach the message');
    assert.equal(scCards(doc).length, 1, 'still one card after the panel renders');
    ui.destroy();
});

test('story card: only on a character message; floor 0 works; user, system, null or missing floors show nothing', () => {
    let t = setupCard(s => { s.storyCardMessageId = 0; });
    assert.equal(scCards(t.doc)[0]?.parentNode, t.rows[0].block, 'floor 0');
    t.ui.destroy();
    for (const [id, why] of [[1, 'user floor'], [3, 'system floor'], [null, 'no floor'], [9, 'not rendered'], ['2', 'not an integer'], [-1, 'negative']]) {
        t = setupCard(s => { s.storyCardMessageId = id; }, [[0], [1, { user: true }], [2], [3, { system: true }]]);
        assert.equal(scCards(t.doc).length, 0, why);
        t.ui.destroy();
    }
});

test('story card: follows the latest floor, never duplicates, and clears on delete, chat switch, disable and module switches', () => {
    const { doc, chat, rows, api, ui } = setupCard();
    const first = scCards(doc)[0];
    ui.refresh(); ui.refresh(); ui.refreshStoryCard();
    assert.equal(scCards(doc)[0], first, 'unchanged state: same node, no rebuild');
    // 新回复：卡移到新楼，旧楼不留
    const r4 = addMes(doc, chat, 4);
    api.raw.storyCardMessageId = 4;
    ui.refresh();
    assert.equal(scCards(doc).length, 1);
    assert.equal(scCards(doc)[0].parentNode, r4.block);
    assert.equal(rows[2].block.findAll(n => hasCls(n, 'rc-story-card')).length, 0);
    // 删掉该楼：与宿主 MESSAGE_DELETED 一致，先常规 refresh 读入新状态（指回上一楼）
    r4.mes.remove();
    api.raw.storyCardMessageId = 2;
    ui.refresh();
    assert.equal(scCards(doc).length, 1);
    assert.equal(scCards(doc)[0].parentNode, rows[2].block);
    // 渲染补挂只用已读状态：再调一次不重建、不重复
    const kept = scCards(doc)[0];
    ui.refreshStoryCard();
    assert.equal(scCards(doc).length, 1);
    assert.equal(scCards(doc)[0], kept);
    // 酒馆重绘同一楼（换了正文节点）：重新挂到新正文后面
    const fresh = doc.createElement('div'); fresh.setAttribute('class', 'mes_text');
    rows[2].block.replaceChildren(fresh, rows[2].after);
    ui.refreshStoryCard();
    assert.deepEqual(rows[2].block.children.map(n => n.className.split(' ').at(-1)), ['mes_text', 'rc-story-card', 'mes_bias']);
    assert.equal(scCards(doc).length, 1);
    // 状态变化：日期变了就地更新
    api.raw.storyDate = '2025-03-11';
    ui.refresh();
    assert.equal(scTexts(scCards(doc)[0])[0], '3月11日 周二');
    assert.equal(scCards(doc).length, 1);
    // 模块开关：关剧情日少日期，关周期少阶段，全关则不挂卡
    api.raw.settings.timeEnabled = false; ui.refresh();
    assert.deepEqual(scTexts(scCards(doc)[0]), ['经期 · 第3天']);
    api.raw.settings.cycleEnabled = false; ui.refresh();
    assert.equal(scCards(doc).length, 0, 'nothing to show: no empty card');
    api.raw.settings.timeEnabled = true; api.raw.settings.cycleEnabled = true; ui.refresh();
    assert.equal(scCards(doc).length, 1);
    // 切聊天（无角色楼）与停用
    api.raw.storyCardMessageId = null; ui.refresh();
    assert.equal(scCards(doc).length, 0);
    api.raw.storyCardMessageId = 2; ui.refresh();
    api.raw.settings.enabled = false; ui.refresh();
    assert.equal(scCards(doc).length, 0, 'plugin off');
    api.raw.settings.enabled = true; api.raw.settings.storyCardEnabled = false; ui.refresh();
    assert.equal(scCards(doc).length, 0, 'card off');
    assert.equal(api.calls.length, 0, 'never writes');
    ui.destroy();
});

test('story card: pregnancy uses the existing text; refreshStoryCard mounts late-rendered messages and is safe without a chat DOM', () => {
    const t = setupCard(s => { s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-02-01' }; s.storyCardMessageId = 5; });
    assert.equal(scCards(t.doc).length, 0, 'floor not rendered yet');
    const r5 = addMes(t.doc, t.chat, 5);
    t.ui.refreshStoryCard();
    assert.equal(scCards(t.doc)[0].parentNode, r5.block, 'mounted once the message renders');
    assert.deepEqual(scTexts(scCards(t.doc)[0]), ['3月10日 周一', '约孕 1 个月（3 周 2 天） · 孕早期']);
    assert.ok(!hasCls(scCards(t.doc)[0].children[0].children[1], 'rc-period'));
    t.chat.remove();
    assert.doesNotThrow(() => t.ui.refreshStoryCard());
    t.ui.destroy();
    assert.doesNotThrow(() => t.ui.refreshStoryCard(), 'safe after destroy');
});

test('story card style: light, theme colors, wraps on narrow screens', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const card = /\n\.rc-story-card\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(card, /font-size:\s*calc\(var\(--mainFontSize/);
    assert.doesNotMatch(card, /background|box-shadow|#[0-9a-f]{3}/i, 'no heavy box or fixed colors');
    assert.match(/\.rc-sc-main, \.rc-sc-extra\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*wrap/);
    const chip = /\.rc-root \.rc-sc-chip\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/color:\s*inherit/, /background:\s*none/, /text-overflow:\s*ellipsis/]) assert.match(chip, p);
    assert.match(/\.rc-sc-extra \.rc-sc-chip\s*\{([^}]*)\}/.exec(css)?.[1] || '', /var\(--rc-muted\)/);
});

// ---------- 0.1.13：开局已孕登记、孕期档案、阶段状态、确认结束 ----------
// 与宿主约定一致：registerPregnancy(周, 天) 按剧情今天登记；endPregnancy() 结束；info.pregnancy 带阶段与状态
function pregSetup(mut) {
    const t = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; mut?.(s); });
    const { api, ui } = t;
    const get = api.getState;
    const STAGE = { early: '孕早期', middle: '孕中期', late: '孕晚期' };
    api.getState = () => {
        const m = get();
        const r = api.raw.cycle.pregnancy?.registration;
        if (r && m.storyDate) {
            const days = r.days + diffDays(m.storyDate, r.date);
            const stage = days < 98 ? 'early' : days < 196 ? 'middle' : 'late';
            const description = api.raw.cycle.pregnancy.stageDescriptions?.[stage] || `${stage}默认。`;
            m.cycleInfo = { date: m.storyDate, day: null, length: null, phase: null, phaseName: '孕期', description, periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null, nextPhaseName: null, nextPhaseDate: null, reactions: [],
                pregnancy: { weeks: Math.floor(days / 7), days: days % 7, dueDate: addDays(r.date, 280 - r.days), stage, stageName: STAGE[stage], description } };
        }
        return m;
    };
    api.registerPregnancy = async (weeks, days) => {
        api.calls.push(['registerPregnancy', weeks, days]);
        if (!api.raw.storyDate) throw new Error('请先设置有效的剧情日期');
        api.raw.cycle.pregnancy.registration = { date: api.raw.storyDate, days: weeks * 7 + days };
        ui.refresh();
    };
    api.endPregnancy = async kind => {
        api.calls.push(['endPregnancy', kind]);
        delete api.raw.cycle.pregnancy.registration;
        // 与宿主约定：出生保留泌乳开关与自定义并进入产后；撤销清除
        api.raw.cycle.lactation = kind === 'birth' ? { ...(api.raw.cycle.lactation || {}), available: true, postpartum: true } : { available: false, postpartum: false, enabled: false, description: '' };
        ui.refresh();
    };
    ui.refresh();
    return t;
}
const sumOf = doc => overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-sum'))[0];

test('0.1.13: an already-pregnant start registers weeks+days on story today; archive replaces cycle forms; stage text editable; end needs confirm', async () => {
    const { doc, form, api, ui } = pregSetup();
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.ok(pregPeek(ov), 'pregnancy test unchanged before registering');
    assert.equal(byAria(ov, '孕周'), undefined, 'registration folded behind one button');
    expandPreg(doc, '已经怀孕？');
    ov = overlays(doc)[0];
    assert.match(ov.findAll(n => hasCls(n, 'rc-preg-reg'))[0].textContent, /3月10日是/, 'counts from story today');
    // 无效输入：不调用宿主
    pick(byAria(ov, '孕周'), '1', 'input');
    byText(ov, '登记').dispatch('click');
    await tick();
    assert.ok(!api.calls.some(c => c[0] === 'registerPregnancy'), 'under 2 weeks is rejected locally');
    assert.match(overlays(doc)[0].textContent, /孕周至少 2，天数 0 到 6/);
    ov = overlays(doc)[0];
    assert.equal(byAria(ov, '孕周').value, '1', 'draft kept after a refresh');
    pick(byAria(ov, '孕周'), '8x', 'input');
    assert.equal(byAria(ov, '孕周').value, '8', 'digits only');
    pick(byAria(ov, '天数'), '3', 'input');
    byText(ov, '登记').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'registerPregnancy'), [['registerPregnancy', 8, 3]], 'integers to the host');

    // 档案：阶段、周天、预产期、状态一眼可见
    ov = overlays(doc)[0];
    const sum = sumOf(doc);
    assert.equal(sum.findAll(n => hasCls(n, 'rc-preg-stage'))[0].textContent, '孕早期');
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 2 个月（8 周 3 天）');
    assert.match(sum.textContent, /预产期 2025-10-17 · 还有221天/);
    assert.match(sum.textContent, /early默认/);
    assert.doesNotMatch(ov.textContent, /受孕 /, 'no invented conception date for a registration');
    // 无关表单都藏起
    for (const gone of ['验孕棒', '已经怀孕', '＋ 添加反应']) assert.equal(byText(ov, gone), undefined, gone);
    assert.doesNotMatch(ov.textContent, /当前概率|细调概率|判定方式|浴血奋战|显示排卵日|上次经期开始|周期\(天\)|随机反应|识别到相关情节才判定/);
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '阶段描述').length, 0, 'four cycle phases hidden');
    // 保留：告诉角色、开关；谁先发现只在“告诉角色”这一行里露当前值，不占主操作区
    assert.match(ov.textContent, /告诉角色/);
    assert.equal(byAria(ov, '谁先发现'), undefined, 'discovery options not spread out once pregnant');
    const tell = ov.findAll(n => hasCls(n, 'rc-tell'))[0];
    assert.ok(byAria(tell, '修改谁先发现'), 'current discovery value inside 怎么告诉角色');
    assert.equal(byAria(ov.findAll(n => hasCls(n, 'rc-preg'))[0], '修改谁先发现'), undefined, 'not in the main pregnancy card');
    assert.ok(labelInput(ov, '孕期记录').checked);
    assert.equal(ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '允许怀孕情节').length, 0, 'no second permission switch once pregnant');
    assert.equal(promptAreas(ov).filter(n => !/状态$/.test(n.attributes['aria-label'] || '')).length, 1, 'one template editor');

    // 细栏、状态栏、月历
    assert.equal(form.children[0].findAll(n => hasCls(n, 'rc-cycle'))[0].textContent, '约孕 2 个月（8 周 3 天）');
    // 三个阶段状态：当前阶段标出，改后写入 stageDescriptions，其余字段保留
    const rows = ov.findAll(n => hasCls(n, 'rc-preg-stages'))[0].findAll(n => n.attributes['data-stage']);
    assert.deepEqual(rows.map(n => n.attributes['data-stage']), ['early', 'middle', 'late']);
    assert.ok(hasCls(rows[0], 'rc-cur') && !hasCls(rows[1], 'rc-cur'));
    const mid = byAria(ov, '孕中期状态');
    assert.ok(mid.value.length > 0, 'filled with the default');
    pick(mid, '  胃口回来了。  ');
    await tick();
    const last = api.calls.at(-1);
    assert.equal(last[0], 'updateCycle');
    assert.deepEqual(last[1].pregnancy.stageDescriptions, { middle: '胃口回来了。' });
    assert.equal(last[1].pregnancy.enabled, true);
    assert.equal(last[1].pregnancy.probability, 0.2, 'probability untouched');
    // 剧情日推进到孕中期：档案跟着走
    api.raw.storyDate = '2025-05-20';
    ui.refresh();
    assert.equal(sumOf(doc).findAll(n => hasCls(n, 'rc-preg-stage'))[0].textContent, '孕中期');
    assert.match(sumOf(doc).textContent, /（18 周 4 天）[\s\S]*胃口回来了/);
    // 校准：同一入口重新登记
    byText(overlays(doc)[0], '校准孕期').dispatch('click');
    ov = overlays(doc)[0];
    assert.deepEqual([byAria(ov, '孕周').value, byAria(ov, '天数').value], ['18', '4'], 'calibration prefilled with the current week/day');
    pick(byAria(ov, '孕周'), '20', 'input'); pick(byAria(ov, '天数'), '0', 'input');
    byText(ov, '登记').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['registerPregnancy', 20, 0]);
    assert.equal(sumOf(doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 5 个月（20 周 0 天）');
    // 结束：先确认，取消不写入
    byText(overlays(doc)[0], '结束孕期').dispatch('click');
    byText(overlays(doc)[0], '取消').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'endPregnancy'), 'cancel writes nothing');
    await endPreg(doc);
    assert.deepEqual(api.calls.at(-1), ['endPregnancy', 'cancel']);
    ov = overlays(doc)[0];
    assert.equal(sumOf(doc), undefined, 'archive gone');
    assert.ok(pregPeek(ov) && byText(ov, '已经怀孕？直接登记'), 'back to the normal pregnancy card');
    ui.destroy();
});

test('0.1.13: calendar marks only the due date while pregnant; profile and story card show the stage', async () => {
    const { doc, api, ui } = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 59 }; s.cycle.pregnancy.stageDescriptions = {early:'early默认。'}; s.settings.storyCardEnabled = true; });
    ui.open('calendar');
    let ov = overlays(doc)[0];
    const legend = ov.findAll(n => hasCls(n, 'rc-legend'))[0];
    assert.deepEqual(legend.children.filter(n => hasCls(n, 'rc-lg')).map(n => n.textContent), ['预产期 10月17日']);
    assert.ok(byAria(legend, '说明：月历图例'), 'legend ⓘ present');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-cell') && (hasCls(n, 'rc-period') || hasCls(n, 'rc-pred'))).length, 0, 'no period marks');
    for (let i = 0; i < 7; i++) byText(overlays(doc)[0], '›').dispatch('click');
    const cell = overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-10-17')[0];
    assert.ok(hasCls(cell, 'rc-due'), 'due date marked');
    ui.open('settings');
    ov = openAdvanced(doc);
    // 发送档案按真实 actual（默认按约月数，不写周天）；档案页的精确周天前面已核对
    assert.match(api.getPromptView('cycle', 'notice').actual, /8\s*周\s*3\s*天/, 'default prompt sends exact weeks');
    assert.deepEqual(profileText(ov, 'cycle'), ['约孕 2 个月（8 周 3 天） · 孕早期']);
    assert.deepEqual(profileText(ov, 'state'), ['early默认']);
    assert.equal(profileOf(ov, 'next-period'), undefined);
    ui.open('cycle');
    assert.equal(sumOf(doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 2 个月（8 周 3 天）', 'archive keeps exact weeks');
    ui.destroy();
});

test('0.1.13: without a story date registration leads to setting it; a stored pregnancy without one keeps the archive and its end', async () => {
    let t = pregSetup(s => { s.storyDate = null; });
    t.ui.open('cycle');
    expandPreg(t.doc, '已经怀孕？');
    let ov = overlays(t.doc)[0];
    assert.equal(byAria(ov, '孕周'), undefined, 'no week inputs without a story date');
    assert.match(ov.textContent, /先设日期/);
    byText(ov, '去设日期').dispatch('click');
    ov = overlays(t.doc)[0];
    assert.equal(ov.querySelector('rc-sheet').getAttribute('data-tab'), 'calendar');
    // 自动模式下跳转不擅自锁定：先提示点“手动”，点了才展开年月日
    assert.equal(storyModeOf(ov), '自动');
    assert.equal(ymdGroup(ov, '今天'), undefined, 'jumping alone does not open inputs');
    assert.match(storyCard(ov).textContent, /先点“手动”/);
    assert.ok(!t.api.calls.some(c => c[0] === 'setDateMode' || c[0] === 'setStoryDate'), 'jumping neither locks nor writes a date');
    byText(storyCard(ov), '手动').dispatch('click');
    await tick();
    ov = overlays(t.doc)[0];
    assert.ok(ymdGroup(ov, '今天'), 'story date inputs open in place after choosing manual');
    assert.doesNotMatch(storyCard(ov).textContent, /先点“手动”/);
    assert.ok(!t.api.calls.some(c => c[0] === 'registerPregnancy' || c[0] === 'setStoryDate'), 'nothing written');
    t.ui.destroy();

    t = pregSetup(s => { s.storyDate = null; s.cycle.pregnancy.registration = { date: '2025-03-10', days: 59 }; });
    t.ui.open('cycle');
    ov = overlays(t.doc)[0];
    assert.match(sumOf(t.doc).textContent, /先设日期，才能推算孕期/);
    assert.equal(byText(ov, '验孕棒'), undefined, 'still pregnant, no test');
    assert.equal(byText(ov, '校准孕期'), undefined, 'cannot calibrate without a date');
    assert.ok(byText(ov, '结束孕期'));
    t.ui.destroy();
});

test('0.1.13 style: archive pieces use theme colors and the week inputs stay on one line', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-preg-stage\s*\{([^}]*)\}/.exec(css)?.[1] || '', /var\(--rc-accent\)/);
    assert.match(/\.rc-preg-desc\s*\{([^}]*)\}/.exec(css)?.[1] || '', /overflow-wrap:\s*anywhere/);
    assert.match(/\.rc-preg-reg-row\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*wrap/, 'date label may wrap above the numbers on a narrow screen');
    assert.match(/\.rc-preg-age\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*nowrap/, 'month (weeks days) group stays on one line');
    assert.match(/\.rc-preg-reg-row input\.rc-input\.rc-num\s*\{([^}]*)\}/.exec(css)?.[1] || '', /width:\s*3em/);
    assert.match(/\.rc-root \.rc-cell\.rc-due\s*\{([^}]*)\}/.exec(css)?.[1] || '', /var\(--rc-accent\)/);
});

// ---------- 0.1.13：剧情纪年与时刻、小年份、读取记忆插件、生日标题（合成样例） ----------
test('0.1.13 dates: years 1–99 are not shifted to 1900+; y/m/d drafts drop leading zeros and pad back', () => {
    assert.equal(fromDays(toDays('0003-01-03')), '0003-01-03');
    assert.equal(fromDays(toDays('0417-06-15')), '0417-06-15');
    assert.equal(addDays('0003-01-31', 1), '0003-02-01');
    assert.equal(addDays('0099-12-31', 1), '0100-01-01');
    assert.equal(diffDays('0003-01-03', '0002-12-31'), 3);
    assert.equal(toDays('0003-02-29'), null, 'year 3 is not a leap year');
    assert.equal(toDays('0004-02-29') != null, true);
    assert.equal(monthGrid('0003-02').filter(Boolean).length, 28);
    assert.equal(monthGrid('0003-02', { noWeek: true })[0], '0003-02-01', 'no weekday offset when asked');
    assert.deepEqual(ymdParts('0417-06-15'), { y: '417', m: '6', d: '15' });
    assert.equal(ymdDate({ y: '417', m: '6', d: '15' }), '0417-06-15');
    assert.equal(ymdDate({ y: '3', m: '1', d: '3' }), '0003-01-03');
    assert.equal(ymdDate({ y: '0', m: '1', d: '3' }), null);
    assert.equal(ymdDate({ y: '2025', m: '3', d: '10' }), '2025-03-10', 'plain years unchanged');
    assert.equal(defaultStoryYear({ storyDate: '0417-06-15' }), '417');
    assert.deepEqual(resolveAnchor({ month: '12', day: '1', year: '417' }, '0417-06-15'), { date: '0416-12-01', crossed: true });
});

function labelSetup(mut) {
    return setup(s => {
        s.settings.onboardingDone = true;
        s.storyDate = '0417-06-15'; s.storyDateLabel = '天星历417年6月15日'; s.storyTime = '辰时';
        s.cycle.anchorDate = '0417-06-13';
        s.events = [{ id: 'b1', title: '阿青生日', date: '0400-06-15', type: 'birthday', source: 'auto' }];
        mut?.(s);
    });
}
const WEEKDAY = /周[一二三四五六日]/;

test('0.1.13 story label: calendar, bar and settings show the original era and time; no internal year or weekday', async () => {
    const { doc, form, ui } = labelSetup();
    const bar = form.children[0];
    const dateChip = bar.findAll(n => n.attributes['data-rc-tab'] === 'calendar')[0];
    assert.equal(dateChip.textContent, '6月15日', '0.1.41-beta.3: compact month/day, no time, no weekday');
    assert.doesNotMatch(bar.textContent, /0417/);
    assert.doesNotMatch(bar.textContent, WEEKDAY);
    assert.match(bar.textContent, /今天 阿青生日/, 'real birthday title, not just 生日');
    ui.open('calendar');
    let ov = overlays(doc)[0];
    assert.match(byAria(ov, '今天').textContent, /^天星历417年6月15日$/);
    assert.doesNotMatch(ov.textContent, /0417|0400|\b1900\b/, 'internal years never shown');
    assert.doesNotMatch(ov.textContent, WEEKDAY, 'no weekday imposed');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-wd')).length, 0, 'no weekday header');
    assert.match(ov.textContent, /417年6月/, 'month title without leading zero');
    openCalSheet(doc, 'ann'); ov = overlays(doc)[0];
    assert.match(ov.textContent, /阿青生日/);
    assert.match(ov.textContent, /400年6月15日/);
    closeCalSheetInTest(doc); ov = overlays(doc)[0];
    // 选日后编辑：年份去前导零，保存补回四位（显式切到手动再填）
    byText(storyCard(ov), '手动').dispatch('click');
    await tick();
    ov = overlays(doc)[0];
    assert.deepEqual(ymdVals(ov, '今天'), ['417', '6', '15']);
    ui.open('cycle');
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /上次经期开始 6月13日/);
    assert.doesNotMatch(ov.textContent, /上次经期开始 417年/, 'month and day only');
    assert.doesNotMatch(ov.textContent, /0417/);
    ui.open('settings');
    ov = openAdvanced(doc);
    assert.deepEqual(profileText(ov, 'date'), ['天星历417年6月15日 辰时']);
    ui.destroy();
});

test('0.1.13 story label without a computable date: shown as recognized, not as missing; calendar not faked', () => {
    const { doc, form, ui } = labelSetup(s => { s.storyDate = null; s.storyDateLabel = '天星历四百一十七年夏'; s.storyTime = ''; s.dateSource = 'none'; s.events = []; s.settings.storyCardEnabled = true; s.storyCardMessageId = 0; });
    const chip = form.children[0].findAll(n => n.attributes['data-rc-tab'] === 'calendar')[0];
    assert.equal(chip.textContent, '天星历四百一十七年夏');
    assert.ok(!hasCls(chip, 'rc-dim'));
    ui.open('calendar');
    const ov = overlays(doc)[0];
    assert.match(byAria(ov, '今天').textContent, /天星历四百一十七年夏/);
    assert.doesNotMatch(ov.textContent, /还没有可识别的日期|未设定/);
    assert.match(ov.textContent, /还缺完整年月日/);
    ui.destroy();
});

test('0.1.13 story card: date chip carries era label and time once; weather line does not repeat the time', () => {
    const t = setupCard(s => {
        s.storyDate = '0003-01-03'; s.storyDateLabel = '天星历3年1月3日'; s.storyTime = '08:30'; s.events = [];
        s.weather = { date: '0003-01-03', time: '08:30', people: [{ id: 'user', name: '我', region: '云城', place: '', room: '', weather: '小雪', temperature: -2, hasFacts: true, locks: {} }] };
    });
    const card = scCards(t.doc)[0];
    const main = card.findAll(n => hasCls(n, 'rc-sc-main'))[0];
    assert.equal(scTexts(main)[0], '天星历3年1月3日', '0.1.41-beta.3: the story card shows the era date without the time');
    assert.equal(card.textContent.split('08:30').length - 1, 0, 'no time in the story card');
    assert.doesNotMatch(card.textContent, /0003|1903/);
    assert.doesNotMatch(card.textContent, WEEKDAY);
    t.ui.destroy();
});

test('0.1.13 plain Gregorian dates keep year and weekday; time added when present', () => {
    const { doc, form, ui } = setup(s => { s.settings.onboardingDone = true; s.storyTime = '21:05'; });
    assert.equal(form.children[0].findAll(n => n.attributes['data-rc-tab'] === 'calendar')[0].textContent, '3月10日 周一');
    ui.open('calendar');
    const ov = overlays(doc)[0];
    assert.equal(byAria(ov, '今天'), undefined, 'auto complete date drops the duplicate read-only today row');
    assert.ok(hasCls(ov.findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === '2025-03-10')[0], 'rc-today'), 'today still highlighted in month');
    assert.ok(ov.findAll(n => hasCls(n, 'rc-wd')).length === 7);
    ui.destroy();
});

test('0.1.13 read memory plugins: own switch, off by default, independent of smart recognition; shows only the real source', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    const sw = () => labelInput(overlays(doc)[0], '读取记忆插件');
    assert.equal(sw().checked, false, 'default off');
    assert.ok(!sw().closest('rc-fold'), 'not inside the smart-recognition fold');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-memory-src')).length, 0, 'nothing shown while off');
    const s = sw(); s.checked = true; s.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { readMemoryPlugins: true }], 'only its own flag');
    assert.equal(api.raw.settings.smartEnabled, false, 'smart recognition untouched');
    assert.ok(!api.calls.some(c => c[0] === 'recognizeOnce'), 'no model call');
    const src = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-memory-src'))[0].textContent;
    assert.equal(src(), '暂未读到，照常识别', 'no source: does not pretend');
    assert.match(byAria(overlays(doc)[0], '说明：读取记忆插件').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent, /读取日期和地点，智能识别时可能发送开场地点，不另发请求。/);
    api.raw.memorySource = '通用记忆';
    ui.refresh();
    assert.equal(src(), '已读取：通用记忆');
    api.raw.memorySource = '柏宝书';
    ui.refresh();
    assert.equal(src(), '已读取：柏宝书');
    api.raw.settings.readMemoryPlugins = 'yes';
    ui.refresh();
    assert.equal(sw().checked, false, 'only === true counts');
    ui.destroy();
});

// ---------- 0.1.13：提前提醒天数、阶段位置小字、切卡月历、天候常显 ----------
const noticeInput = doc => byAria(overlays(doc)[0], '提前天数');
test('0.1.13 period notice days: default 3, editable 0..90 under 怎么告诉角色; profile next-period matches what is really sent', async () => {
    // 默认 3：距下次 16 天（排卵期）不发；改到 16 才发，profile 同步
    const { doc, api, ui } = realSetup(s => { s.cycle.mode = 'notice'; });
    ui.open('cycle');
    const box = noticeInput(doc);
    assert.ok(box, 'shown for notice');
    assert.equal(box.value, '3', 'default 3');
    assert.ok(box.closest('rc-tell'), 'inside 怎么告诉角色');
    assert.match(overlays(doc)[0].findAll(n => hasCls(n, 'rc-notice-hint'))[0].textContent, /3 天内/);
    const view = () => api.getPromptView('cycle', 'notice').actual;
    assert.doesNotMatch(view(), /下次预计/);
    // 用户看的信息仍在：细栏倒计时与周期页下一阶段
    assert.match(overlays(doc)[0].findAll(n => hasCls(n, 'rc-sum'))[0].textContent, /下一阶段/);
    box.value = '16'; box.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { periodNoticeDays: 16 }]);
    assert.match(view(), /下次预计经期：2024-08-29（还有16天）/);
    ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(doc), 'next-period'), ['8月29日 · 还有16天'], 'listed once actually sent');
    ui.open('cycle');
    const b2 = noticeInput(doc); b2.value = '15'; b2.dispatch('change');
    await tick();
    assert.doesNotMatch(view(), /下次预计/, '16 days left > 15: not sent');
    ui.open('settings');
    assert.equal(profileOf(openAdvanced(doc), 'next-period'), undefined);
    // 0：不提前；越界取整夹住
    ui.open('cycle');
    const b3 = noticeInput(doc); b3.value = '0'; b3.dispatch('change');
    await tick();
    assert.equal(api.raw.cycle.periodNoticeDays, 0);
    assert.match(overlays(doc)[0].findAll(n => hasCls(n, 'rc-notice-hint'))[0].textContent, /不提前/);
    const b4 = noticeInput(doc); b4.value = '120'; b4.dispatch('change');
    await tick();
    assert.equal(api.raw.cycle.periodNoticeDays, 90);
    // 隐私：“不告诉”时不显示；切回仅告知又出现
    tellOff(overlays(doc)[0]);
    await tick();
    assert.equal(noticeInput(doc), undefined, 'player: hidden');
    tellOn(overlays(doc)[0]);
    await tick();
    assert.equal(noticeInput(doc).value, '90');
    ui.destroy();
});

test('0.1.13 period notice days: 4 days before sends the date with notice 4; hidden while pregnant', async () => {
    const t = realSetup(s => { s.cycle.mode = 'notice'; s.storyDate = '2024-08-25'; s.cycle.periodNoticeDays = 4; });
    t.ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'next-period'), ['8月29日 · 还有4天']);
    t.ui.destroy();
    const p = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-02-01' }; });
    p.ui.open('cycle');
    assert.equal(noticeInput(p.doc), undefined, 'pregnant: no notice days');
    p.ui.destroy();
});

test('0.1.27 phase notes: hidden by default under both boxes; each opens and closes on its own; names and states stay editable; not sent, saved or in bars; focus kept', async () => {
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.storyCardEnabled = true; s.cycle.phaseNames = { follicular: '回暖期' }; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const block = k => ov().findAll(n => hasCls(n, 'rc-phase-block') && n.attributes['data-phase'] === k)[0];
    const info = k => block(k).findAll(n => hasCls(n, 'rc-phase-info'))[0];
    const tog = k => block(k).findAll(n => hasCls(n, 'rc-info-btn'))[0];
    const keys = ['period', 'follicular', 'ovulation', 'luteal'];
    for (const k of keys) {
        assert.equal(info(k).hidden, true, k + ' hidden by default');
        assert.equal(tog(k).attributes['aria-expanded'], 'false');
        assert.equal(tog(k).textContent, 'ⓘ');
        const kids = block(k).children;
        assert.ok(hasCls(kids[0], 'rc-phase-edit'), 'fields wrap stays first');
        assert.equal(info(k).parentNode, tog(k).parentNode, 'info and its dot share the shared info component');
        assert.ok(kids.indexOf(info(k).parentNode) > 0, 'note sits after both boxes');
        assert.ok(byAria(block(k), '阶段名称') && byAria(block(k), '阶段描述'), 'name and state both editable');
    }
    const phasesCard = ov().findAll(n => hasCls(n, 'rc-phases'))[0];
    assert.ok(phasesCard, 'phases container present');
    assert.doesNotMatch(phasesCard.textContent, /左边是名称|留空用默认|这个时期会怎样/, 'old constant hint and text links gone in phase card');
    assert.equal(byAria(block('follicular'), '阶段名称').value, '回暖期');
    // 输入框正在输入时点开科普：同一个节点，不重建，草稿和焦点保留
    const desc = byAria(block('ovulation'), '阶段描述');
    desc.value = '草稿'; doc.activeElement = desc;
    const before = api.calls.length;
    tog('ovulation').dispatch('click');
    assert.equal(byAria(block('ovulation'), '阶段描述'), desc, 'no rebuild');
    assert.equal(desc.value, '草稿'); assert.equal(doc.activeElement, desc, 'focus kept');
    assert.equal(api.calls.length, before, 'opening writes nothing');
    assert.equal(info('ovulation').hidden, false);
    assert.equal(tog('ovulation').attributes['aria-expanded'], 'true');
    assert.match(info('ovulation').textContent, /最容易怀孕/);
    assert.equal(info('period').hidden, true, 'others stay closed');
    for (const k of ['period', 'follicular', 'luteal']) tog(k).dispatch('click');
    assert.match(info('period').textContent, /经血/);
    assert.match(info('follicular').textContent, /卵泡/);
    assert.match(info('luteal').textContent, /孕激素/);
    for (const k of keys) assert.doesNotMatch(info(k).textContent, /你/, 'objective wording');
    tog('ovulation').dispatch('click');
    assert.equal(info('ovulation').hidden, true); assert.equal(tog('ovulation').attributes['aria-expanded'], 'false');
    assert.equal(info('period').hidden, false, 'closing one leaves others open');
    assert.equal(api.calls.length, before, 'toggling never saves');
    assert.ok(!api.getState().preview.includes('经血') && !form.textContent.includes('经血'), 'not sent or in the bar');
    assert.ok(!JSON.stringify(api.raw.cycle).includes('经血'), 'not stored');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-phase-info\s*\{([^}]*)\}/.exec(css)?.[1] || '', /display:\s*none[^}]*overflow-wrap:\s*anywhere/);
    assert.match(/\.rc-phase-info\.rc-open\s*\{([^}]*)\}/.exec(css)?.[1] || '', /display:\s*block/);
    ui.destroy();
});

test('beta.3 常规周期阶段局部排版：独立 ⓘ、四组不互斥、无旧提示文字链，窄屏与输入样式按规格', async () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    const ov = overlays(doc)[0];
    const card = ov.findAll(n => hasCls(n, 'rc-phases'))[0];
    const blocks = card.findAll(n => hasCls(n, 'rc-phase-block'));
    assert.equal(blocks.length, 4);
    assert.equal(card.findAll(n => hasCls(n, 'rc-phase-info-btn')).length, 0, '旧文字链已移除');
    assert.equal(byText(card, '这个时期会怎样'), undefined);
    assert.doesNotMatch(card.textContent, /左边是名称|右边是身体状态/);
    const keys = ['period', 'follicular', 'ovulation', 'luteal'];
    for (const [i, k] of keys.entries()) {
        const b = blocks[i];
        const dots = b.findAll(n => hasCls(n, 'rc-info-btn'));
        const bodies = b.findAll(n => hasCls(n, 'rc-phase-info'));
        assert.equal(dots.length, 1, k + ' one info dot');
        assert.equal(dots[0].textContent, 'ⓘ');
        assert.ok(dots[0].getAttribute('aria-label').startsWith('说明：'));
        assert.equal(dots[0].parentNode.getAttribute('data-info-group'), 'cycle-phase:' + k, k + ' independent group');
        assert.equal(bodies.length, 1);
        assert.equal(bodies[0].hidden, true);
        assert.equal(bodies[0].parentNode, dots[0].parentNode);
    }
    // 各自独立收展，互不关闭；不重建输入框和焦点
    const dot = (k) => blocks[keys.indexOf(k)].findAll(n => hasCls(n, 'rc-info-btn'))[0];
    const body = (k) => blocks[keys.indexOf(k)].findAll(n => hasCls(n, 'rc-phase-info'))[0];
    const desc = byAria(blocks[2], '阶段描述');
    desc.value = '草稿'; doc.activeElement = desc;
    dot('period').dispatch('click'); dot('ovulation').dispatch('click');
    assert.equal(body('period').hidden, false); assert.equal(body('ovulation').hidden, false, 'two groups stay open');
    assert.equal(byAria(blocks[2], '阶段描述'), desc); assert.equal(doc.activeElement, desc, 'focus kept');
    dot('period').dispatch('click');
    assert.equal(body('period').hidden, true); assert.equal(body('ovulation').hidden, false, 'closing one leaves other open');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const blockRule = /\.rc-phases \.rc-phase-block\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/display:\s*grid/, /grid-template-columns:\s*92px minmax\(0, 1fr\)/, /column-gap:\s*8px/, /row-gap:\s*4px/, /align-items:\s*start/]) assert.match(blockRule, re);
    assert.match(/\.rc-phases \.rc-phase-block \+ \.rc-phase-block\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border-top:\s*1px solid var\(--rc-line\)/);
    assert.match(/\.rc-phases \.rc-phase-block \+ \.rc-phase-block\s*\{([^}]*)\}/.exec(css)?.[1] || '', /padding-top:\s*8px/);
    assert.match(css, /\.rc-phases \.rc-phase-block > \.rc-phase-edit\s*\{\s*display:\s*contents/);
    const nameRule = /\.rc-phases \.rc-phase-block > \.rc-phase-edit > \.rc-input:first-child\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/grid-column:\s*1/, /grid-row:\s*1/, /width:\s*100%/, /height:\s*34px/, /min-height:\s*34px/, /color:\s*var\(--rc-fg\)/, /background:\s*color-mix\(in srgb, var\(--rc-fg\) 5%, transparent\)/, /background-image:\s*none/, /border:\s*1px solid var\(--rc-line\)/, /border-radius:\s*8px/, /padding:\s*6px 8px/, /box-shadow:\s*none/]) assert.match(nameRule, re);
    const descRule = /\.rc-phases \.rc-phase-block > \.rc-phase-edit > textarea\.rc-desc-input\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/grid-column:\s*2/, /grid-row:\s*1 \/ span 2/, /min-height:\s*54px/, /resize:\s*none/, /overflow-y:\s*auto/, /line-height:\s*1\.35/, /background-image:\s*none/, /box-shadow:\s*none/]) assert.match(descRule, re);
    const infoRule = /\.rc-root \.rc-phases \.rc-phase-block \.rc-info-body\.rc-phase-info\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/grid-column:\s*1 \/ -1/, /grid-row:\s*3/, /font-size:\s*0\.88em/, /line-height:\s*1\.45/, /color:\s*var\(--rc-muted\)/, /border:\s*0/, /background:\s*none/, /overflow-wrap:\s*anywhere/]) assert.match(infoRule, re);
    const narrow = /@media \(max-width: 360px\)\s*\{([\s\S]*?)\n\}/.exec(css.slice(css.indexOf('.rc-phases .rc-phase-block {')))?.[1] || '';
    assert.match(narrow, /grid-template-columns:\s*92px 24px minmax\(0, 1fr\)/, 'narrow three columns with 92px name');
    assert.match(narrow, /column-gap:\s*6px/);
    assert.match(narrow, /row-gap:\s*6px/);
    assert.match(narrow, /grid-column:\s*2/);
    assert.match(narrow, /grid-column:\s*1 \/ -1/);
    ui.destroy();
});

const monthTitle = doc => overlays(doc)[0].findAll(n => hasCls(n, 'rc-month-card'))[0]?.findAll(n => n.tagName === 'B')[0]?.textContent;
test('0.1.13 switching chats: month follows the new story, old selection and drafts never carry over (closed panel, same name, late date)', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2026-01-15'; s.weatherChatKey = 'chat-a'; });
    ui.open('calendar');
    assert.equal(monthTitle(doc), '2026年1月');
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2026-01-20')[0].dispatch('click');
    byText(storyCard(overlays(doc)[0]), '手动').dispatch('click'); // 切到手动，打开日期编辑草稿
    await tick();
    typeYmd(overlays(doc)[0], '今天', '2026', '1', '9');
    byText(overlays(doc)[0], '×').dispatch('click'); // 关闭面板后切卡
    api.raw.weatherChatKey = 'chat-b'; api.raw.storyDate = '2024-06-03'; api.raw.events = [];
    ui.refresh();
    ui.open('calendar');
    let ov = overlays(doc)[0];
    assert.equal(monthTitle(doc), '2024年6月', 'follows the new chat');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-sel')).length, 0, 'old selection gone');
    assert.equal(ymdGroup(ov, '今天'), undefined, 'old date draft gone');
    // 同名不同聊天、面板开着：仍按聊天切；新聊天先没日期，不显示旧月
    api.raw.weatherChatKey = 'chat-c'; api.raw.storyDate = null; api.raw.cycle.anchorDate = null;
    ui.refresh();
    assert.equal(monthTitle(doc), undefined, 'no stale month while unset');
    // 延迟识别到日期：跟过去
    api.raw.storyDate = '2023-11-02';
    ui.refresh();
    assert.equal(monthTitle(doc), '2023年11月');
    ui.destroy();
});

test('0.1.13 month follows story today across months, but not while the player browses another month; set and back to today resync', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2025-03-30'; });
    ui.open('calendar');
    assert.equal(monthTitle(doc), '2025年3月');
    api.raw.storyDate = '2025-04-02'; ui.refresh();
    assert.equal(monthTitle(doc), '2025年4月', 'auto cross-month followed');
    byText(overlays(doc)[0], '‹').dispatch('click');
    byText(overlays(doc)[0], '‹').dispatch('click');
    assert.equal(monthTitle(doc), '2025年2月');
    api.raw.storyDate = '2025-05-01'; ui.refresh();
    assert.equal(monthTitle(doc), '2025年2月', 'manual browsing kept');
    ui.refresh();
    assert.equal(monthTitle(doc), '2025年2月', 'not forced on every refresh');
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-02-10')[0].dispatch('click');
    byText(overlays(doc)[0], '设为今天').dispatch('click');
    await tick();
    assert.equal(api.raw.storyDate, '2025-02-10');
    assert.equal(monthTitle(doc), '2025年2月');
    api.raw.storyDate = '2025-06-07'; ui.refresh();
    assert.equal(monthTitle(doc), '2025年6月', 'following again after setting the date');
    byText(overlays(doc)[0], '›').dispatch('click');
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-07-04')[0].dispatch('click');
    byText(weatherShown(doc), '回到今天').dispatch('click');
    assert.equal(monthTitle(doc), '2025年6月', 'back to today resyncs the month');
    ui.destroy();
});

test('0.1.13 calendar weather is always shown, no fold; calibration still opens on tap; off hides it; its settings sit at the bottom of the card', async () => {
    const wx = { date: '2025-03-10', time: null, people: [{ id: 'user', name: '我', region: '上海', place: '', room: '', weather: '晴', temperature: 12, hasFacts: true, locks: {} }] };
    const { doc, form, api, ui } = setup(s => { s.settings.onboardingDone = true; s.weather = wx; });
    api.setWeatherPerson = async () => {};
    ui.open('calendar');
    const box = weatherShown(doc);
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-edit')).length, 0, 'editor hidden until tapped');
    byAria(box, '校正我').dispatch('click');
    const ed = overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.ok(ed && byAria(ed, '气候'), 'editor with climate directly visible');
    byText(overlays(doc)[0], '×').dispatch('click');
    doc.scrolls.length = 0;
    form.findAll(n => n.attributes['data-rc-focus'] === 'weather')[0].dispatch('click');
    assert.ok(overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather')).length === 1, 'bar chip opens weather card');
    assert.equal(doc.scrolls.filter(([n]) => hasCls(n, 'rc-weather')).length, 0, 'weather focus only uses .rc-body, never outer scrollIntoView');
    assert.ok(wxSettings(doc) && !inDetails(wxSettings(doc)), 'weather settings in 天候与设置 sheet, root block not folded');
    assert.ok(labelInput(wxSettings(doc), '告诉角色天候'), 'tell switch visible without expanding');
    ui.open('settings');
    assert.equal(wxSettings(doc), undefined, 'not repeated in settings');
    api.raw.settings.weatherEnabled = false; ui.refresh();
    ui.open('calendar');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather')).length, 0, 'off: not shown');
    assert.equal(wxSettings(doc), undefined, 'off: settings hidden with it');
    ui.destroy();
});

// ---------- 0.1.13：谁先发现单句可编辑、与概率合并折叠 ----------
test('0.1.13 discovery: one editable line for the chosen way, clear restores default, random shows no boxes and keeps edits', async () => {
    const { DEFAULT_DISCOVERY_TEXTS } = await import('../cycle.js');
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    // 与真实宿主一致：提供登记/结束接口（缺接口时 UI 按设计不显示“已经怀孕”）
    api.registerPregnancy = async (w, d) => { api.calls.push(['registerPregnancy', w, d]); };
    api.endPregnancy = async () => { api.calls.push(['endPregnancy']); };
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const tune = () => ov().findAll(n => hasCls(n, 'rc-preg-tune'))[0];
    const boxes = () => ov().findAll(n => n.attributes['data-discovery']);
    // 未怀孕：先验孕、后亲密与判定；已有孕情登记降成文字链接，低频设置直接以分隔线起组
    assert.ok(pregPeek(ov()) && byText(ov(), '已经怀孕？直接登记'), 'test is one open row, register is a quiet link');
    assert.equal(pregFold(ov(), '已经怀孕？'), undefined, 'registration is no longer a folded row');
    const tryRow = ov().findAll(n => hasCls(n, 'rc-preg-try'))[0];
    assert.equal(byText(tryRow, '测一下').textContent, '测一下', 'the test action sits in the 验孕棒 row');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-fine-head')).length, 0, '细调 heading removed');
    const folds = ov().findAll(n => hasCls(n, 'rc-preg-folds'))[0];
    assert.ok(folds && folds.parentNode.children.indexOf(folds) > folds.parentNode.children.indexOf(ov().findAll(n => hasCls(n, 'rc-preg-reg-wrap'))[0]), 'settings follow the registration link');
    assert.ok(byAria(tryRow, '说明：验孕棒怎么算'), 'its rules ⓘ sits next to the test');
    assert.ok(!ov().findAll(n => hasCls(n, 'rc-preg-now'))[0].closest('rc-fold'), 'current chance outside');
    assert.equal(tune().attributes.open, undefined, 'collapsed by default');
    assert.match(tune().findAll(n => n.tagName === 'SUMMARY')[0].textContent, /^概率(按阶段|固定)$/);
    assert.equal(byAria(tune(), '谁先发现'), undefined, 'discovery not in the probability fold');
    assert.ok(byAria(ov(), '谁先发现').closest('rc-fold'), 'discovery is its own folded line');
    assert.equal(boxes().length, 1, 'default self shows its editable line');
    assert.equal(boxes()[0].attributes['data-discovery'], 'self', 'unset discovery defaults to self');
    byText(byAria(ov(), '谁先发现'), '角色').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'partner' }]);
    assert.equal(byText(byAria(ov(), '谁先发现'), '角色').getAttribute('aria-checked'), 'true', 'current way shown');
    assert.ok(boxes()[0].closest('rc-fold') === byAria(ov(), '谁先发现').closest('rc-fold'), 'its line sits with the choice');
    // 已经怀孕的登记表单：点安静文字入口后直接出现，不再套第二层入口
    expandPreg(doc, '已经怀孕？');
    const reg = ov().findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    assert.ok(reg && !reg.closest('rc-preg-try') && !reg.closest('rc-fold'), 'form appears directly under the text link');
    assert.ok(byText(reg, '取消'), 'registration form ready, no second entry');
    byText(reg, '取消').dispatch('click');
    assert.equal(boxes().length, 1, 'only one line');
    assert.equal(boxes()[0].value, DEFAULT_DISCOVERY_TEXTS.partner.replace(/^(角色|对方)/, '角色'), 'default shown and editable, opening with 角色 when no name');
    pick(boxes()[0], '  端汤时手一抖，对方先察觉不对  ');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discoveryTexts: { partner: '端汤时手一抖，对方先察觉不对' } }]);
    // 切到自定义：换行输入框，已改内容不丢
    byText(byAria(ov(), '谁先发现'), '自定义').dispatch('click');
    await tick();
    assert.equal(boxes().length, 0, 'custom uses an input, not a data-discovery textarea');
    assert.deepEqual(api.raw.cycle.discoveryTexts, { partner: '端汤时手一抖，对方先察觉不对' }, 'edits kept');
    byText(byAria(ov(), '谁先发现'), '角色').dispatch('click');
    await tick();
    assert.equal(boxes()[0].value, '端汤时手一抖，对方先察觉不对');
    // 清空恢复默认
    pick(boxes()[0], '');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discoveryTexts: {} }]);
    assert.equal(boxes()[0].value, DEFAULT_DISCOVERY_TEXTS.partner.replace(/^(角色|对方)/, '角色'));
    // 自定义：一行输入框
    byText(byAria(ov(), '谁先发现'), '自定义').dispatch('click');
    await tick();
    assert.equal(boxes().length, 0);
    assert.ok(byAria(ov(), '自定义发现方式'));
    // 已怀孕：仍能改发现方式，没有概率、验孕棒或经期设置；四个周期阶段在未孕时常显
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    api.raw.cycle.discovery = 'self';
    ui.refresh();
    assert.equal(byAria(ov(), '谁先发现'), undefined, 'pregnant: folded into the current value');
    assert.equal(byAria(ov(), '修改谁先发现').textContent, '自己', 'current value shown, choice unchanged');
    byAria(ov(), '修改谁先发现').dispatch('click');
    assert.ok(byAria(ov(), '谁先发现'));
    assert.equal(boxes()[0].attributes['data-discovery'], 'self');
    assert.doesNotMatch(ov().textContent, /当前概率|判定方式|验孕棒|上次经期开始/);
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-tune')).length, 0);
    ui.destroy();
});

// ---------- 0.1.13：宝宝变化（档案顶部单独一行，发送档案与实际内容一致） ----------
test('0.1.13 baby: its own light line beside the body state in the archive; summary lists it only when sent', async () => {
    const t = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 59 }; });
    const get = t.api.getState;
    let baby = '宝宝还很小，正一点点长出雏形。';
    t.api.getState = () => { const m = get(); if (m.cycleInfo?.pregnancy) m.cycleInfo.pregnancy.baby = baby; return m; };
    t.ui.refresh();
    t.ui.open('cycle');
    const sum = () => sumOf(t.doc);
    const line = () => sum().findAll(n => hasCls(n, 'rc-preg-baby'))[0];
    assert.ok(line(), 'baby line in the archive top');
    assert.equal(line().textContent, '宝宝' + baby);
    assert.notEqual(line(), sum().findAll(n => hasCls(n, 'rc-preg-desc'))[0], 'separate from the body state');
    assert.match(sum().findAll(n => hasCls(n, 'rc-preg-desc'))[0].textContent, /early默认/, 'body state kept');
    // 三个阶段状态仍可编辑，宝宝不进编辑框
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-stages'))[0].findAll(n => n.tagName === 'TEXTAREA').length, 3);
    assert.ok(!overlays(t.doc)[0].findAll(n => n.tagName === 'TEXTAREA').some(n => n.value.includes(baby)));
    t.ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'baby'), ['宝宝还很小，正一点点长出雏形'], 'summary row');
    // 没有宝宝内容：不显示，不列
    baby = '';
    t.ui.refresh();
    assert.equal(profileOf(openAdvanced(t.doc), 'baby'), undefined);
    t.ui.open('cycle');
    assert.equal(line(), undefined);
    t.ui.destroy();
});

test('0.1.13 baby with real cycle.js: summary matches the facts actually sent; a custom stage state is shown as written', async () => {
    const { getCycleInfo, getPromptView: view } = await import('../cycle.js');
    const env = makeDocument();
    globalThis.document = env.doc;
    const st = defaultState();
    st.settings.onboardingDone = true;
    st.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-01-01', stageDescriptions: { early: '只想安静坐会儿。' } };
    const api = makeApi(st);
    api.getState = () => { const m = structuredClone(api.raw); m.cycleInfo = getCycleInfo(m.cycle, m.storyDate); m.preview = buildInjection(m); return m; };
    const ui = mountUI(api);
    api.bind(ui);
    const info = getCycleInfo(api.raw.cycle, api.raw.storyDate);
    assert.equal(info.pregnancy.description, '只想安静坐会儿。', 'custom state is not extended with a random reaction');
    ui.open('cycle');
    assert.equal(overlays(env.doc)[0].findAll(n => hasCls(n, 'rc-preg-desc'))[0].textContent, '只想安静坐会儿。');
    ui.open('settings');
    const ov = openAdvanced(env.doc);
    const sent = view(api.raw, 'cycle', 'notice').actual;
    if (info.pregnancy.baby) {
        assert.deepEqual(profileText(ov, 'baby'), [info.pregnancy.baby.replace(/[。.]+$/, '')]);
        assert.ok(sent.includes(info.pregnancy.baby), 'baby is in what is sent');
    } else assert.equal(profileOf(ov, 'baby'), undefined, 'no baby text: nothing listed');
    ui.destroy();
});

// ---------- 0.1.13：宝宝出生 / 撤销孕期、泌乳、产后（合成样例） ----------
const lactBox = doc => byAria(overlays(doc)[0], '泌乳状态');
const lactSwitch = doc => overlays(doc)[0].findAll(n => n.tagName === 'LABEL' && n.textContent === '泌乳')[0];
// 与宿主一致：泌乳的 enabled/description/startMonth 合并进已有对象，available/postpartum 由宿主保留；
// 未给 startMonth 时新记录为 4、旧的已开启记录为 0；active 按登记孕龄是否到开始月（每月按 28 天）
function mergeLact(api, ui) {
    const raw = api.updateCycle;
    api.updateCycle = async p => {
        if (!p.lactation) return raw(p);
        api.calls.push(['updateCycle', p]);
        const prev = api.raw.cycle.lactation || {};
        const startMonth = Object.hasOwn(p.lactation, 'startMonth') ? p.lactation.startMonth
            : Number.isInteger(prev.startMonth) ? prev.startMonth : prev.enabled === true ? 0 : 4;
        const next = { ...prev, ...p.lactation, startMonth };
        const r = api.raw.cycle.pregnancy?.registration;
        const age = r && api.raw.storyDate ? r.days + diffDays(api.raw.storyDate, r.date) : null;
        next.active = next.enabled === true && (next.postpartum === true || startMonth === 0 || (age != null && age >= startMonth * 28));
        api.raw.cycle.lactation = next;
        ui.refresh();
    };
}
test('0.1.13 end pregnancy: inline choice between birth and cancel, cancel button writes nothing', async () => {
    const { doc, api, ui } = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 200 }; });
    ui.open('cycle');
    byText(overlays(doc)[0], '结束孕期').dispatch('click');
    const box = overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-end'))[0];
    assert.deepEqual(box.findAll(n => n.tagName === 'BUTTON').map(b => b.textContent), ['取消', '撤销孕期', '意外失去了宝宝', '宝宝出生了']);
    assert.match(box.textContent, /撤销会当作没有怀过/);
    byText(box, '取消').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'endPregnancy'), 'cancel writes nothing');
    await endPreg(doc, '宝宝出生了');
    assert.deepEqual(api.calls.at(-1), ['endPregnancy', 'birth']);
    ui.destroy();
});

test('0.1.13 end pregnancy without a story date: only cancel is offered; no lactation without a valid pregnancy', async () => {
    const { doc, api, ui } = pregSetup(s => { s.storyDate = null; s.cycle.pregnancy.registration = { date: '2025-03-10', days: 59 }; s.cycle.lactation = { available: false, postpartum: false, enabled: false, description: '' }; });
    ui.open('cycle');
    byText(overlays(doc)[0], '结束孕期').dispatch('click');
    assert.equal(byText(overlays(doc)[0], '宝宝出生了'), undefined, 'birth needs a valid pregnancy');
    assert.equal(lactSwitch(doc), undefined);
    byText(overlays(doc)[0], '撤销孕期').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['endPregnancy', 'cancel']);
    ui.destroy();
});

test('0.1.13 lactation: switch only when the host says available; off shows just the switch; on edits one line, blank restores default', async () => {
    const dflt = (await import('../cycle.js')).DEFAULT_LACTATION_DESCRIPTION || '';
    // 未孕：不出现
    let t = setup(s => { s.settings.onboardingDone = true; });
    t.ui.open('cycle');
    assert.equal(lactSwitch(t.doc), undefined, 'not pregnant: hidden');
    t.ui.destroy();
    // 孕期中、宿主开放：开关默认关，关时无说明
    t = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 120 }; s.cycle.lactation = { available: true, postpartum: false, enabled: false, description: '' }; });
    mergeLact(t.api, t.ui);
    t.ui.open('cycle');
    const ovL = () => overlays(t.doc)[0];
    const pregCard = () => ovL().findAll(n => hasCls(n, 'rc-preg'))[0];
    const row = () => pregCard().findAll(n => hasCls(n, 'rc-preg-switches'))[0];
    assert.ok(lactSwitch(t.doc), 'pregnant with available: shown');
    assert.ok(row() && labelInput(row(), '孕期记录') && labelInput(row(), '泌乳'), '孕期记录 and 泌乳 share one row in the archive card');
    assert.equal(row().findAll(n => n.tagName === 'LABEL').length, 2);
    assert.equal(labelInput(row(), '泌乳').checked, false, 'default off');
    assert.equal(ovL().findAll(n => hasCls(n, 'rc-lactation')).length, 0, 'off: no settings');
    assert.equal(byAria(ovL(), '开始孕月'), undefined);
    assert.equal(lactBox(t.doc), undefined);
    const cb = labelInput(row(), '泌乳'); cb.checked = true; cb.dispatch('change');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '' } }]);
    const body = () => pregCard().findAll(n => hasCls(n, 'rc-lact-body'))[0];
    const month = () => byAria(ovL(), '开始孕月');
    assert.ok(body() && body().contains(month()), 'settings right under the switches');
    assert.equal(month().value, '4', 'new record starts at month 4');
    assert.equal(body().findAll(n => n.tagName === 'INPUT' && n.attributes.type !== 'checkbox').length, 1, 'one small number box, no month list');
    assert.equal(body().findAll(n => n.tagName === 'DETAILS' || n.attributes.role === 'radiogroup').length, 0, 'no extra fold or options');
    assert.match(body().textContent, /从孕/);
    assert.match(body().textContent, /个月开始/);
    assert.match(body().textContent, /0 表示立即生效/);
    assert.doesNotMatch(body().textContent, /还没到开始月/, '120 days reached month 4');
    // 输入不重建（焦点不丢）；无效值不写入，恢复原值并提示
    const m0 = month(); m0.value = '1'; m0.dispatch('input');
    assert.equal(month(), m0, 'typing does not rebuild');
    const n0 = t.api.calls.length;
    for (const bad of ['11', 'x', '-1', '']) { pick(month(), bad); await tick(); }
    assert.equal(t.api.calls.length, n0, 'invalid start month writes nothing');
    assert.equal(month().value, '4');
    assert.match(ovL().textContent, /开始孕月请填 0 到 10 的整数，0 表示立即生效。/);
    pick(month(), '6');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '', startMonth: 6 } }]);
    assert.equal(month().value, '6');
    assert.match(body().textContent, /还没到开始月，暂不生效/, 'not reached: still editable, host decides');
    assert.ok(lactBox(t.doc), 'state editable before the start month');
    pick(month(), '0');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '', startMonth: 0 } }]);
    assert.doesNotMatch(body().textContent, /还没到开始月/);
    assert.equal(lactBox(t.doc).value, dflt, 'default from cycle.js, nothing invented');
    assert.equal(lactBox(t.doc).attributes.maxlength, '160');
    pick(lactBox(t.doc), '  晨起胸口发胀  ');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '晨起胸口发胀' } }]);
    pick(lactBox(t.doc), '');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '' } }], 'blank restores default');
    // 细栏里没有泌乳
    assert.doesNotMatch(t.form.textContent, /泌乳|胸口/);
    t.ui.destroy();
    // 宿主不开放：即使已启用也不出现
    t = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 120 }; s.cycle.lactation = { available: false, enabled: true, description: 'x' }; });
    t.ui.open('cycle');
    assert.equal(lactSwitch(t.doc), undefined);
    t.ui.destroy();
});

test('0.1.15 lactation: old enabled record without startMonth reads 0; postpartum has no month box and uses its own default; own text kept, blank restores the stage default', async () => {
    const mod = await import('../cycle.js');
    const preDflt = mod.DEFAULT_LACTATION_DESCRIPTION || '';
    const ppDflt = mod.DEFAULT_POSTPARTUM_LACTATION_DESCRIPTION || preDflt;
    // 旧的已开启记录：没有 startMonth，按 0 显示，不写入
    let t = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 30 }; s.cycle.lactation = { available: true, postpartum: false, enabled: true, description: '' }; });
    mergeLact(t.api, t.ui);
    t.ui.open('cycle');
    assert.equal(byAria(overlays(t.doc)[0], '开始孕月').value, '0', 'old enabled record: immediate');
    assert.ok(!t.api.calls.some(c => c[0] === 'updateCycle'), 'reading writes nothing');
    assert.equal(byAria(overlays(t.doc)[0], '泌乳状态').value, preDflt, 'pregnancy default');
    t.ui.destroy();
    // 宿主给出 startMonth：原样显示
    t = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 30 }; s.cycle.lactation = { available: true, postpartum: false, enabled: true, description: '', startMonth: 7, active: false }; });
    t.ui.open('cycle');
    assert.equal(byAria(overlays(t.doc)[0], '开始孕月').value, '7');
    assert.match(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-lact-body'))[0].textContent, /还没到开始月/);
    t.ui.destroy();
    // 产后：独立卡片，没有数字框；默认用产后文字，自改的不覆盖，清空恢复产后默认
    const pp = { date: '2025-03-10', day: null, length: null, phase: null, phaseName: '产后', description: '', periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null, nextPhaseName: null, nextPhaseDate: null, reactions: [], pregnancy: null, postpartum: true, lactation: '' };
    t = setup(s => { s.settings.onboardingDone = true; s.cycle.lactation = { available: true, postpartum: true, enabled: true, description: '', startMonth: 4 }; });
    const get = t.api.getState;
    t.api.getState = () => { const m = get(); m.cycleInfo = pp; return m; };
    mergeLact(t.api, t.ui);
    t.ui.refresh();
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    assert.ok(ov.findAll(n => hasCls(n, 'rc-card') && hasCls(n, 'rc-lactation')).length === 1, 'postpartum lactation card');
    assert.equal(byAria(ov, '开始孕月'), undefined, 'no start month after birth');
    assert.equal(byAria(ov, '泌乳状态').value, ppDflt, 'postpartum default');
    pick(byAria(ov, '泌乳状态'), '夜里醒来胸口发胀');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '夜里醒来胸口发胀' } }]);
    assert.equal(byAria(overlays(t.doc)[0], '泌乳状态').value, '夜里醒来胸口发胀', 'own text kept');
    pick(byAria(overlays(t.doc)[0], '泌乳状态'), '  ');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { lactation: { enabled: true, description: '' } }]);
    assert.equal(byAria(overlays(t.doc)[0], '泌乳状态').value, ppDflt, 'blank restores the postpartum default');
    t.ui.destroy();
    // 孕期里自己写的文字出生后保留
    t = setup(s => { s.settings.onboardingDone = true; s.cycle.lactation = { available: true, postpartum: true, enabled: true, description: '孕期写的一句' }; });
    t.api.getState = (g => () => { const m = g(); m.cycleInfo = pp; return m; })(t.api.getState);
    t.ui.refresh();
    t.ui.open('cycle');
    assert.equal(byAria(overlays(t.doc)[0], '泌乳状态').value, '孕期写的一句');
    t.ui.destroy();
});

test('0.1.15 pregnant discovery: current value inside 怎么告诉角色, tap to open and close, choices and texts kept, never changed by itself', async () => {
    const { doc, api, ui } = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 59 }; s.cycle.discovery = 'partner'; s.cycle.discoveryTexts = { partner: '对方先看出来' }; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const cur = () => byAria(ov(), '修改谁先发现') || byAria(ov(), '收起谁先发现');
    assert.equal(cur().textContent, '角色', 'no reliable name: 角色');
    assert.equal(cur().getAttribute('aria-expanded'), 'false');
    assert.equal(byAria(ov(), '谁先发现'), undefined);
    assert.ok(ov().findAll(n => hasCls(n, 'rc-tell'))[0].contains(cur()));
    cur().dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'updateCycle'), 'opening writes nothing');
    assert.equal(cur().getAttribute('aria-expanded'), 'true');
    const seg = () => byAria(ov(), '谁先发现');
    for (const t of ['自己', '角色', '自定义']) assert.ok(byText(seg(), t), t);
    assert.equal(ov().findAll(n => n.attributes['data-discovery'] === 'partner')[0].value, '对方先看出来', 'edited text kept');
    byText(seg(), '自定义').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'custom' }]);
    assert.equal(cur().textContent, '自定义');
    byText(seg(), '自己').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'self' }]);
    cur().dispatch('click');
    assert.equal(seg(), undefined, 'closed again');
    const n = api.calls.length;
    ui.refresh(); ui.refresh();
    assert.equal(api.calls.length, n, 'refresh never changes the choice');
    assert.equal(cur().textContent, '自己');
    ui.destroy();
});

test('0.1.15 style: pregnancy switches share one two-column row; discovery value ellipsizes on narrow phones', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-preg-switches\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(/\.rc-lact-start\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*nowrap/);
    assert.match(/\.rc-root \.rc-discovery-cur\s*\{([^}]*)\}/.exec(css)?.[1] || '', /text-overflow:\s*ellipsis/);
});

test('0.1.13 postpartum: no period countdown or empty phase lines, anchor entry kept with a hint, lactation shown even without a story date', async () => {
    const pp = { date: null, day: null, length: null, phase: null, phaseName: '产后', description: '', periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null, nextPhaseName: null, nextPhaseDate: null, reactions: [], pregnancy: null, postpartum: true, lactation: '胸口偶尔发胀' };
    const t = setup(s => { s.settings.onboardingDone = true; s.settings.storyCardEnabled = true; s.cycle.lactation = { available: true, postpartum: true, enabled: true, description: '胸口偶尔发胀' }; });
    const get = t.api.getState;
    let info = pp;
    t.api.getState = () => { const m = get(); m.cycleInfo = info ? { ...info, date: m.storyDate } : null; return m; };
    t.ui.refresh();
    const chip = t.form.children[0].findAll(n => hasCls(n, 'rc-cycle'))[0];
    assert.equal(chip.textContent, '产后', 'bar: no countdown, no lactation');
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-postpartum'))[0].findAll(n => hasCls(n, 'rc-big'))[0].textContent, '产后');
    assert.doesNotMatch(ov.textContent, /第null天|null|下一阶段|距下次/);
    assert.match(ov.textContent, /出生当天或之后/);
    assert.ok(byAria(ov, '上次经期开始'), 'anchor entry kept');
    assert.ok(lactSwitch(t.doc) && lactBox(t.doc).value === '胸口偶尔发胀', 'custom kept after birth');
    t.ui.open('calendar');
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-lg')).length, 0, 'no period legend while postpartum');
    // 发给角色：只有真的写进发送内容时列一次
    t.ui.open('settings');
    ov = openAdvanced(t.doc);
    const actual = t.api.getPromptView('cycle', 'notice').actual;
    if (actual.includes('胸口偶尔发胀')) assert.deepEqual(profileText(ov, 'lactation'), ['胸口偶尔发胀']);
    else assert.equal(profileOf(ov, 'lactation'), undefined, 'not in what is sent: not listed');
    // 暂无剧情日：宿主仍开放时照样可改
    t.api.raw.storyDate = null; info = null;
    t.ui.refresh();
    t.ui.open('cycle');
    assert.ok(lactSwitch(t.doc), 'shown by availability even without a story date');
    t.ui.destroy();
});

test('0.1.13 lactation in the sent summary follows the real sent text and privacy', async () => {
    const t = setup(s => { s.settings.onboardingDone = true; });
    const get = t.api.getState;
    let sentText = '经期第3天；胸口偶尔发胀';
    t.api.getState = () => { const m = get(); m.cycleInfo = { ...m.cycleInfo, lactation: '胸口偶尔发胀' }; m.preview = sentText; return m; };
    const view = t.api.getPromptView;
    t.api.getPromptView = (k, mode) => (k === 'cycle' ? { ...view(k, mode), actual: mode === (t.api.raw.cycle.mode || 'notice') && mode !== 'player' ? sentText : '' } : view(k, mode));
    t.ui.refresh();
    t.ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'lactation'), ['胸口偶尔发胀'], 'listed once when sent');
    assert.equal(openAdvanced(t.doc).findAll(n => n.attributes['data-profile'] === 'lactation').length, 1);
    sentText = '经期第3天'; t.ui.refresh();
    assert.equal(profileOf(openAdvanced(t.doc), 'lactation'), undefined, 'not in the sent text: not listed');
    sentText = '经期第3天；胸口偶尔发胀'; t.api.raw.cycle.mode = 'player'; t.ui.refresh();
    assert.equal(profileOf(openAdvanced(t.doc), 'lactation'), undefined, '不告诉: not listed');
    t.ui.destroy();
});

// ---------- 0.1.13 收尾：产后暂停只留恢复入口；“已经知道了” ----------
test('0.1.13 postpartum pause hides notice days, daily phases, ovulation and probability; settings come back on recovery', async () => {
    const pp = { date: '2025-03-10', day: null, length: null, phase: null, phaseName: '产后', description: '', periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null, nextPhaseName: null, nextPhaseDate: null, reactions: [], pregnancy: null, postpartum: true, lactation: '' };
    const t = setup(s => { s.settings.onboardingDone = true; s.cycle.length = 31; s.cycle.periodNoticeDays = 5; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; s.cycle.lactation = { available: true, postpartum: true, enabled: false, description: '' }; });
    const get = t.api.getState;
    let info = pp;
    t.api.getState = () => { const m = get(); m.cycleInfo = info; return m; };
    t.ui.refresh();
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    assert.equal(noticeInput(t.doc), undefined, 'no notice days');
    assert.doesNotMatch(ov.textContent, /天内才告诉日期|显示排卵日|周期\(天\)|浴血奋战|阶段描述|随机反应|当前概率|验孕棒/);
    assert.ok(byAria(ov, '上次经期开始'), 'recovery entry kept');
    assert.ok(byAria(ov, '怎么告诉角色'), 'tell mode kept');
    assert.ok(lactSwitch(t.doc), 'lactation kept');
    // 暂无剧情日：仍按宿主产后状态显示
    t.api.raw.storyDate = null; info = null; t.ui.refresh();
    ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-postpartum')).length, 1);
    assert.ok(byAria(ov, '上次经期开始') && lactSwitch(t.doc));
    assert.equal(noticeInput(t.doc), undefined);
    // 恢复：原设置都在
    t.api.raw.storyDate = '2025-03-10'; t.api.raw.cycle.lactation.postpartum = false; info = { ...pp, postpartum: false, phase: 'follicular', phaseName: '卵泡期', day: 8 };
    t.ui.refresh();
    ov = overlays(t.doc)[0];
    assert.equal(noticeInput(t.doc).value, '5');
    assert.equal(ov.findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0].value, '31');
    assert.ok(lactSwitch(t.doc), 'lactation still editable after recovery');
    t.ui.destroy();
});

test('0.1.13 discovery 开场已知 legacy: not one of the three buttons, current value shown, no box or explanation, switching keeps edited text', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; s.cycle.discovery = 'known'; s.cycle.discoveryTexts = { partner: '对方先看出来' }; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const block = () => ov().findAll(n => hasCls(n, 'rc-discovery'))[0];
    const seg = () => byAria(ov(), '谁先发现');
    // 老存档 known：三个新按钮都不亮，另给当前值提示
    for (const t of ['自己', '角色', '自定义']) assert.equal(byText(seg(), t).getAttribute('aria-checked'), 'false', `${t} not highlighted`);
    assert.ok(block().findAll(n => hasCls(n, 'rc-disc-legacy') && n.textContent.includes('开场已知')).length, 'legacy status line shows current value');
    assert.equal(block().findAll(n => n.tagName === 'TEXTAREA' || n.tagName === 'INPUT').length, 0, 'no edit box');
    assert.equal(block().findAll(n => hasCls(n, 'rc-hint')).length, 0, 'no explanation');
    assert.match(block().closest('rc-fold').querySelector('rc-tell-v').textContent, /开场已知/, 'the folded line shows the current way');
    assert.deepEqual(api.raw.cycle.discoveryTexts, { partner: '对方先看出来' }, 'edits kept');
    // 点「角色」切走后正常，旧值提示消失
    byText(seg(), '角色').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'partner' }]);
    assert.equal(ov().findAll(n => n.attributes['data-discovery'] === 'partner')[0].value, '对方先看出来');
    assert.equal(block().findAll(n => hasCls(n, 'rc-disc-legacy')).length, 0, 'legacy status cleared after choosing a new key');
    // 已怀孕同样显示旧值
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01'; api.raw.cycle.discovery = 'known'; ui.refresh();
    assert.equal(byAria(ov(), '修改谁先发现').textContent, '开场已知');
    byAria(ov(), '修改谁先发现').dispatch('click');
    for (const t of ['自己', '角色', '自定义']) assert.equal(byText(seg(), t).getAttribute('aria-checked'), 'false', `pregnant ${t} not highlighted`);
    assert.ok(block().findAll(n => hasCls(n, 'rc-disc-legacy') && n.textContent.includes('开场已知')).length, 'legacy status shown after opening');
    assert.match(ov().textContent, /（3 周 2 天）/, 'pregnancy state unchanged');
    ui.destroy();
});

// ---------- 0.1.13：剧情识别已孕（cycle.pregnancy.story），孕龄只按 ageKind 显示；虚构例句 ----------
// 与宿主 cycle.pregnancy.story 同形；虚构例句：“怀孕满四个月了。”
const STORY_PREG = { date: '2025-02-26', ageKind: 'approximate', months: 4, days: null, quote: '（虚构例句）阿禾抚着肚子说：“怀孕满四个月了。”' };
const pregInfo = (date, pregnancy) => ({ date, day: null, length: null, phase: null, phaseName: '孕期', description: '', periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null, nextPhaseName: null, nextPhaseDate: null, reactions: [], pregnancy });
// pregnancy 为 undefined 时沿用假宿主默认的 cycleInfo（旧宿主只给经期信息）；keepInfo 时无剧情日也给孕期信息（与宿主一致）
function storyPregSetup(pregnancy, mut, keepInfo = false) {
    const t = setupCard(s => { s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null, story: STORY_PREG }; mut?.(s); });
    if (pregnancy !== undefined) {
        const get = t.api.getState;
        t.api.getState = () => { const m = get(); m.cycleInfo = m.storyDate || keepInfo ? pregInfo(m.storyDate || null, pregnancy) : null; return m; };
    }
    t.api.endPregnancy = async kind => { t.api.calls.push(['endPregnancy', kind]); };
    t.api.registerPregnancy = async (w, d) => { t.api.calls.push(['registerPregnancy', w, d]); };
    t.ui.refresh();
    return t;
}
const FAKE_AGE = /null|undefined|NaN|孕 ?0 ?周|0周|预产期/;
const cycleChip = form => form.children[0].findAll(n => hasCls(n, 'rc-cycle'))[0];

test('0.1.13 story pregnancy: months only shows the original months with approximate weeks everywhere it is displayed, sends months only, never a due date', async () => {
    const P = { ageKind: 'approximate', months: 4, elapsedDays: 12, weeks: null, days: null, dueDate: null, stage: null, stageName: null, description: '腰有点酸。' };
    const { doc, form, api, ui } = storyPregSetup(P, s => { s.cycle.discovery = 'known'; });
    // 细栏与状态栏
    assert.equal(cycleChip(form).textContent, '孕 4 个月（约 19 周 1 天）', 'months only: weeks/days approximated from months plus elapsed story days');
    assert.ok(!hasCls(cycleChip(form), 'rc-period'), 'no period style');
    assert.deepEqual(scTexts(scCards(doc)[0]), ['3月10日 周一', '孕 4 个月（约 19 周 1 天）']);
    // 周期页直接是孕期档案，无需填写
    ui.open('cycle');
    let ov = overlays(doc)[0];
    const sum = sumOf(doc);
    assert.ok(sum, 'archive shown without any form');
    assert.equal(sum.attributes['data-age'], 'months');
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, '孕 4 个月（约 19 周 1 天）');
    assert.doesNotMatch(sum.textContent, /此后|12天/, 'elapsed days since the line are not shown');
    assert.match(sum.textContent, /腰有点酸/);
    assert.doesNotMatch(sum.textContent, FAKE_AGE);
    for (const gone of ['验孕棒', '已经怀孕？直接登记']) assert.equal(byText(ov, gone), undefined, gone);
    assert.doesNotMatch(ov.textContent, /上次经期开始|浴血奋战|当前概率/);
    assert.equal(byAria(ov, '修改谁先发现').textContent, '开场已知', 'known kept');
    assert.equal(byAria(ov, '谁先发现'), undefined, 'options closed until tapped');
    // 有剧情日可校准，但不预填虚构周数
    byText(ov, '校准孕期').dispatch('click');
    ov = overlays(doc)[0];
    assert.deepEqual([byAria(ov, '孕周').value, byAria(ov, '天数').value], ['', '']);
    byText(ov, '取消').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'registerPregnancy'), 'nothing registered by itself');
    // 有日期可结束：出生与撤销都在
    byText(overlays(doc)[0], '结束孕期').dispatch('click');
    assert.ok(byText(overlays(doc)[0], '宝宝出生了') && byText(overlays(doc)[0], '撤销孕期'));
    byText(overlays(doc)[0], '取消').dispatch('click');
    // 日历：不标经期，也没有预产期
    ui.open('calendar');
    ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-lg')).length, 0, 'no legend');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-cell') && ['rc-period', 'rc-pred', 'rc-ovu', 'rc-due'].some(c => hasCls(n, c))).length, 0, 'no marks');
    // 设置里实际发送的档案
    ui.open('settings');
    ov = openAdvanced(doc);
    assert.deepEqual(profileText(ov, 'cycle'), ['孕 4 个月']);
    assert.equal(profileOf(ov, 'next-period'), undefined);
    assert.doesNotMatch(profileOf(ov, 'cycle').textContent, FAKE_AGE);
    ui.destroy();
});

test('0.1.13 story pregnancy: exact age shows weeks/days and due date; approximate weeks say 约 and hide the due date; unknown says 已怀孕', () => {
    let t = storyPregSetup({ ageKind: 'exact', months: null, elapsedDays: 3, weeks: 8, days: 3, dueDate: '2025-10-17', stage: 'early', stageName: '孕早期' });
    assert.equal(cycleChip(t.form).textContent, '约孕 2 个月（8 周 3 天）');
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 2 个月（8 周 3 天）');
    assert.match(sumOf(t.doc).textContent, /预产期 2025-10-17/);
    byText(overlays(t.doc)[0], '校准孕期').dispatch('click');
    assert.deepEqual([byAria(overlays(t.doc)[0], '孕周').value, byAria(overlays(t.doc)[0], '天数').value], ['8', '3'], 'exact age may prefill');
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'approximate', months: null, elapsedDays: null, weeks: 8, days: 2, dueDate: '2025-10-18', stage: null, stageName: null });
    assert.equal(cycleChip(t.form).textContent, '约孕 2 个月（约 8 周）');
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 2 个月（约 8 周）');
    assert.doesNotMatch(sumOf(t.doc).textContent, /预产期|2 天/);
    t.ui.open('calendar');
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-lg')).length, 0, 'no due legend');
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'unknown', months: null, elapsedDays: null, weeks: null, days: null, dueDate: null, stage: null, stageName: null });
    assert.equal(cycleChip(t.form).textContent, '已怀孕');
    assert.deepEqual(scTexts(scCards(t.doc)[0]), ['3月10日 周一', '已怀孕']);
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '已怀孕');
    assert.doesNotMatch(sumOf(t.doc).textContent, FAKE_AGE);
    t.ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'cycle'), ['已怀孕']);
    t.ui.destroy();
});

test('0.1.13 story pregnancy: a host that still sends period info never shows the period; without a story date it stays pregnant, no birth, cancel kept', async () => {
    // 宿主只给了经期信息：界面仍按已孕显示
    let t = storyPregSetup(undefined);
    assert.equal(cycleChip(t.form).textContent, '已怀孕');
    assert.ok(!hasCls(cycleChip(t.form), 'rc-period'));
    t.ui.open('calendar');
    let ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-cell') && (hasCls(n, 'rc-period') || hasCls(n, 'rc-pred'))).length, 0);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-lg')).length, 0);
    t.ui.open('settings');
    ov = openAdvanced(t.doc);
    assert.deepEqual(profileText(ov, 'cycle'), ['已怀孕']);
    assert.equal(profileOf(ov, 'next-period'), undefined);
    assert.doesNotMatch(profileOf(ov, 'cycle').textContent, /经期/);
    t.ui.destroy();

    // 关闭怀孕时剧情识别结果不生效
    t = storyPregSetup(undefined, s => { s.cycle.pregnancy.enabled = false; });
    assert.notEqual(cycleChip(t.form).textContent, '已怀孕');
    t.ui.destroy();

    // 无剧情日：照样是已怀孕的档案，不能点出生，可撤销
    t = storyPregSetup(null, s => { s.storyDate = null; });
    t.ui.open('cycle');
    ov = overlays(t.doc)[0];
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '已怀孕');
    assert.doesNotMatch(sumOf(t.doc).textContent, /才能推算孕(?:周|期)|null/);
    assert.equal(byText(ov, '验孕棒'), undefined);
    assert.equal(byText(ov, '校准孕期'), undefined);
    assert.ok(byText(ov, '去设日期'));
    byText(ov, '结束孕期').dispatch('click');
    ov = overlays(t.doc)[0];
    assert.equal(byText(ov, '宝宝出生了'), undefined, 'no birth without a date');
    byText(ov, '撤销孕期').dispatch('click');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['endPregnancy', 'cancel']);
    t.ui.destroy();

    // 宿主在无剧情日时仍给出孕期信息：细栏、状态栏照样已孕，仍不能点出生或校准
    t = storyPregSetup({ ageKind: 'approximate', months: 4, elapsedDays: null, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期' }, s => { s.storyDate = null; }, true);
    assert.equal(cycleChip(t.form).textContent, '孕 4 个月（约 17 周 3 天）');
    assert.deepEqual(scTexts(scCards(t.doc)[0]), ['孕 4 个月（约 17 周 3 天） · 孕中期']);
    t.ui.open('cycle');
    ov = overlays(t.doc)[0];
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '孕 4 个月（约 17 周 3 天）');
    assert.doesNotMatch(sumOf(t.doc).textContent, FAKE_AGE);
    assert.equal(byText(ov, '校准孕期'), undefined);
    byText(ov, '结束孕期').dispatch('click');
    assert.equal(byText(overlays(t.doc)[0], '宝宝出生了'), undefined);
    assert.ok(byText(overlays(t.doc)[0], '撤销孕期'));
    t.ui.destroy();
});

test('0.1.13 story date: manual without a date shows the lock and the way back to auto; time only is visible and does not ask for memory plugins', async () => {
    let t = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.dateMode = 'manual'; s.dateSource = 'manual'; s.storyTime = ''; });
    t.ui.open('calendar');
    let ov = overlays(t.doc)[0];
    let card = ov.findAll(n => hasCls(n, 'rc-story'))[0];
    assert.equal(card.attributes['data-mode'], 'manual');
    assert.equal(byAria(card, '日期').findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '手动');
    assert.match(card.textContent, /已手动锁定，还没选日子；点“自动”恢复识别。/);
    byText(card, '自动').dispatch('click');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['setDateMode', 'auto']);
    card = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-story'))[0];
    assert.equal(card.attributes['data-mode'], 'auto');
    assert.doesNotMatch(card.textContent, /已手动锁定/);
    t.ui.destroy();

    // 只有时刻：细栏、状态栏、剧情今天都能看到
    const c = setupCard(s => { s.storyDate = null; s.storyTime = '14:20'; s.dateSource = 'none'; s.events = []; });
    const chip = c.form.children[0].findAll(n => n.attributes['data-rc-tab'] === 'calendar')[0];
    assert.equal(chip.textContent, '设定日期', '0.1.41-beta.3: the bar never shows a time alone');
    assert.ok(hasCls(chip, 'rc-dim'));
    assert.doesNotMatch(scCards(c.doc)[0].textContent, /14:20/, '0.1.41-beta.3: a time alone is not shown on the story card');
    c.ui.open('calendar');
    ov = overlays(c.doc)[0];
    assert.match(byAria(ov, '今天').textContent, /^未设定$/);
    assert.match(ov.findAll(n => hasCls(n, 'rc-story'))[0].textContent, /还缺完整年月日/);
    assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-story'))[0].textContent, /记忆|14:20/);
    c.api.raw.dateMode = 'manual'; c.ui.refresh();
    assert.match(overlays(c.doc)[0].findAll(n => hasCls(n, 'rc-story'))[0].textContent, /还缺完整年月日[\s\S]*已手动锁定/);
    c.ui.destroy();
});

// ---------- 0.1.13：关闭聊天日期（timeEnabled）后日历控制仍在；孕期按钮行与发现方式常显；场所隐藏 ----------
test('0.1.13 chat date off (memory off): calendar keeps story today, auto/manual, y/m/d and 设为今天; chat shows no date and nothing claims it is sent', async () => {
    const t = setupCard(s => { s.settings.timeEnabled = false; s.settings.readMemoryPlugins = false; s.dateMode = 'auto'; });
    const { doc, form, api, ui } = t;
    const dateChips = () => form.children[0].findAll(n => ['剧情日历', '设定剧情日'].includes(n.attributes.title));
    assert.equal(dateChips().length, 0, 'bar: no date chip');
    assert.doesNotMatch(form.children[0].textContent, /3月10日|设定剧情日/);
    assert.doesNotMatch(scCards(doc)[0].textContent, /3月10日/, 'story card: no date');
    ui.open('calendar');
    let card = storyCard(overlays(doc)[0]);
    assert.ok(card && storyModeOf(overlays(doc)[0]), 'story today and auto/manual kept');
    assert.equal(byAria(card, '今天'), undefined, 'auto complete date: no duplicate read-only today row');
    assert.ok(hasCls(overlays(doc)[0].findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === '2025-03-10')[0], 'rc-today'), 'month calendar still highlights today');
    assert.match(card.textContent, /聊天日期已关闭：聊天里不显示，也不告诉角色。/);
    // 手动 → 自动
    byText(card, '手动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setDateMode', 'manual']);
    byText(storyCard(overlays(doc)[0]), '自动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setDateMode', 'auto']);
    // 自动时不弹输入；校准：切到手动后填年月日
    assert.equal(ymdGroup(storyCard(overlays(doc)[0]), '今天'), undefined, 'auto never opens y/m/d');
    byText(storyCard(overlays(doc)[0]), '手动').dispatch('click');
    await tick();
    typeYmd(storyCard(overlays(doc)[0]), '今天', 2025, 3, 12);
    byText(storyCard(overlays(doc)[0]), '确定').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-03-12']);
    // 月历选日后设为今天
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-15')[0].dispatch('click');
    byText(overlays(doc)[0], '设为今天').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-03-15']);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'), 'never turns the chat date back on');
    assert.equal(api.raw.settings.timeEnabled, false);
    assert.equal(dateChips().length, 0, 'still no chat date');
    // 设置：开关名短而清楚，关闭时说明隐私；日期不列入发送，也没有“告诉角色日期”
    ui.open('settings');
    const ov = openAdvanced(doc);
    const sw = ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('聊天日期'))[0];
    assert.equal(sw.findAll(n => n.tagName === 'INPUT')[0].checked, false);
    assert.equal(sw.textContent, '聊天日期', 'no note inside the switch: columns stay level');
    const note = ov.findAll(n => hasCls(n, 'rc-row-note'))[0];
    assert.match(note.textContent, /日历照常；聊天不显示，不发给角色。/);
    assert.ok(hasCls(note.parentNode, 'rc-control') && !note.parentNode.findAll(n => hasCls(n, 'rc-toggles'))[0].contains(note), 'note is its own full row under the switches');
    assert.equal(ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('告诉角色日期')).length, 0);
    assert.equal(profileOf(ov, 'date'), undefined, 'date not listed as sent');
    assert.deepEqual(injParts(injRow(ov, 'date')), ['日期', '不发送', '聊天日期已关闭']);
    assert.doesNotMatch(ov.textContent, /剧情日已关闭/);
    ui.destroy();
});

test('0.1.13 chat date and anniversaries both off: calendar controls stay; no story date leads from the cycle page to the y/m/d inputs', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.timeEnabled = false; s.settings.calendarEnabled = false; s.storyDate = null; s.events = []; s.cycle.anchorDate = null; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    api.registerPregnancy = async () => {};
    ui.open('calendar');
    let ov = overlays(doc)[0];
    assert.ok(storyCard(ov) && storyModeOf(ov));
    assert.doesNotMatch(ov.textContent, /都已关闭/);
    ui.open('cycle');
    expandPreg(doc, '已经怀孕？');
    byText(overlays(doc)[0], '去设日期').dispatch('click');
    ov = overlays(doc)[0];
    assert.equal(ov.querySelector('rc-sheet').getAttribute('data-tab'), 'calendar');
    assert.equal(ymdGroup(storyCard(ov), '今天'), undefined, 'auto stays auto until manual is chosen');
    byText(storyCard(ov), '手动').dispatch('click');
    await tick();
    ov = overlays(doc)[0];
    assert.ok(ymdGroup(storyCard(ov), '今天'), 'y/m/d opens in place');
    typeYmd(storyCard(ov), '今天', 2025, 4, 1);
    byText(storyCard(overlays(doc)[0]), '确定').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-04-01']);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'));
    ui.destroy();
});

test('0.1.13 pregnancy card style: the test row keeps an equal-width tappable button and lets the rules wrap below', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    // 测一下与 ⓘ 同一行；“怎么算”展开的规则换到下一行、占满整行，窄屏不裁切
    assert.match(/\n\.rc-preg-try\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*wrap/);
    const b = /\.rc-root \.rc-preg-try > \.rc-btn\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/flex:\s*1 1 0/, /min-width:\s*0/, /min-height:\s*36px/, /text-overflow:\s*ellipsis/]) assert.match(b, p);
    assert.match(/\.rc-root \.rc-info-body\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex:\s*1 1 100%/);
});

test('0.1.13 weather: a fully empty day whose place is hidden by the switches does not say nothing was recognized, and shows no place', () => {
    const people = [{ id: 'user', name: '小满', region: '', place: '', room: '', weather: null, temperature: null, hasFacts: false, hasHiddenPlace: true, locks: {} }];
    let t = setupMulti(people);
    t.ui.open('calendar');
    let box = weatherShown(t.doc);
    assert.doesNotMatch(box.textContent, /隐藏|地点未知/, 'no placeholder for a hidden place');
    assert.doesNotMatch(box.textContent, /没识别|未识别|可补填/);
    const rowU = box.findAll(n => hasCls(n, 'rc-wx-person') && n.attributes['data-person'] === 'user')[0];
    assert.ok(rowU && rowU.findAll(n => hasCls(n, 'rc-wx-name'))[0].textContent === '小满', 'one full row for the person');
    assert.ok(byAria(box, '校正小满') && byAria(box, '校正小满').textContent === '', 'still correctable with a visible pencil button');
    assert.ok(!t.api.calls.some(c => c[0] === 'updateSettings'), 'switches untouched');
    t.ui.destroy();
    t = setupMulti([{ ...people[0], hasHiddenPlace: false }]);
    t.ui.open('calendar');
    box = weatherShown(t.doc);
    assert.match(box.textContent, /还没识别到天候和地点/);
    assert.doesNotMatch(box.textContent, /隐藏/);
    t.ui.destroy();
});

// ---------- 0.1.14：孕期以月份为主、按月登记；真实天候引擎下隐藏场所；疑似孕期暂停周期发送 ----------
test('0.1.14 months first: host displayMonths, old data estimate, under one month; weeks stay visible in the archive and profile only', () => {
    // 宿主 getPromptView 依据 cycle.pregnancy.story：给与 cycleInfo 一致的精确孕龄（17 周 3 天 = 122 天，记于当天剧情日）
    let t = storyPregSetup({ ageKind: 'exact', months: null, elapsedDays: 0, weeks: 17, days: 3, dueDate: '2025-08-15', stage: 'middle', stageName: '孕中期' },
        s => { s.cycle.pregnancy.story = { ...STORY_PREG, ageKind: 'exact', days: 122, months: null, date: s.storyDate }; });
    assert.equal(cycleChip(t.form).textContent, '约孕 4 个月（17 周 3 天）', 'old data without displayMonths: (17w3d)/30.44 rounded');
    assert.deepEqual(scTexts(scCards(t.doc)[0]), ['3月10日 周一', '约孕 4 个月（17 周 3 天） · 孕中期']);
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 4 个月（17 周 3 天）');
    assert.match(sumOf(t.doc).textContent, /预产期 2025-08-15/);
    t.ui.open('settings');
    assert.match(t.api.getPromptView('cycle', 'notice').actual, /17\s*周\s*3\s*天/, 'default prompt sends exact weeks');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'cycle'), ['约孕 4 个月（17 周 3 天） · 孕中期'], 'sent profile matches the actual exact text');
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'exact', months: null, elapsedDays: 0, weeks: 17, days: 3, dueDate: '2025-08-15', stage: 'middle', stageName: '孕中期', displayMonths: 5 });
    assert.equal(cycleChip(t.form).textContent, '约孕 5 个月（17 周 3 天）', 'host value wins');
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'exact', months: null, elapsedDays: 0, weeks: 2, days: 4, dueDate: '2025-12-01', stage: 'early', stageName: '孕早期', displayMonths: 0 });
    assert.equal(cycleChip(t.form).textContent, '孕不足 1 个月（2 周 4 天）');
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '孕不足 1 个月（2 周 4 天）');
    t.ui.destroy();

    // 原著/手动只有月数：月份为准，宿主随剧情日推进的值优先；周天按“月数×365.2425/12 取整 + 此后天数”约算并标“约”，没有预产期；发送仍只写月份
    t = storyPregSetup({ ageKind: 'approximate', months: 4, elapsedDays: 40, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期', displayMonths: 5 });
    assert.equal(cycleChip(t.form).textContent, '孕 5 个月（约 23 周 1 天）', '122 + 40 days');
    t.ui.open('cycle');
    const sum = sumOf(t.doc);
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, '孕 5 个月（约 23 周 1 天）');
    assert.doesNotMatch(sum.textContent, /此后|40天|预产期/);
    t.ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'cycle'), ['孕 5 个月 · 孕中期'], 'approximate weeks are not shown as sent');
    t.ui.destroy();

    // 只有宿主推进后的 displayMonths：它已含过去的天数，不再另加 elapsedDays
    t = storyPregSetup({ ageKind: 'approximate', months: null, elapsedDays: 40, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期', displayMonths: 5 });
    assert.equal(cycleChip(t.form).textContent, '孕 5 个月（约 21 周 5 天）', 'round(5×365.2425/12)=152, elapsed not added twice');
    t.ui.destroy();
});

test('0.1.14 register: 已经怀孕 shows one line 孕[月]个月（[周]周[天]天）; either side links the other as 约 and only the typed side is registered; old host stays on weeks', async () => {
    const { doc, api, ui } = pregSetup();
    api.registerPregnancyMonths = async m => { api.calls.push(['registerPregnancyMonths', m]); };
    ui.open('cycle');
    expandPreg(doc, '已经怀孕？');
    let reg = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    const row = () => reg().findAll(n => hasCls(n, 'rc-preg-reg-row'))[0];
    assert.equal(reg().attributes['data-src'], 'none');
    assert.ok(byAria(reg(), '孕月') && byAria(reg(), '孕周') && byAria(reg(), '天数'), 'months and weeks on one line');
    assert.equal(row().findAll(n => n.tagName === 'INPUT').length, 3);
    assert.match(row().textContent, /^3月10日是孕个月（周天）$/);
    for (const gone of ['按周', '按月']) assert.equal(byText(reg(), gone), undefined, `no ${gone} switch`);
    // 空着登记：不调用宿主
    byText(reg(), '登记').dispatch('click');
    await tick();
    assert.ok(!api.calls.some(c => /^registerPregnancy/.test(c[0])), 'nothing typed, nothing registered');
    assert.match(overlays(doc)[0].textContent, /填孕几个月，或孕几周几天/);
    // 只填月份：周天按约数联动，登记走按月接口
    pick(byAria(reg(), '孕月'), '3', 'input');
    assert.equal(reg().attributes['data-src'], 'month');
    assert.deepEqual([byAria(reg(), '孕周').value, byAria(reg(), '天数').value], ['13', '0'], 'round(3×365.2425/12)=91 days');
    assert.ok(hasCls(byAria(reg(), '孕周'), 'rc-preg-auto') && !hasCls(byAria(reg(), '孕月'), 'rc-preg-auto'));
    assert.match(row().textContent, /孕个月（约周天）/);
    assert.match(reg().textContent, /周天为约数/);
    pick(byAria(reg(), '孕月'), '11', 'input');
    assert.deepEqual([byAria(reg(), '孕周').value, byAria(reg(), '天数').value], ['', ''], 'out of range: nothing linked');
    byText(reg(), '登记').dispatch('click');
    await tick();
    assert.ok(!api.calls.some(c => c[0] === 'registerPregnancyMonths'), 'out of range rejected');
    assert.match(overlays(doc)[0].textContent, /月数 1 到 10/);
    assert.equal(byAria(reg(), '孕月').value, '11', 'draft kept after a refresh');
    pick(byAria(reg(), '孕月'), '4', 'input');
    byText(reg(), '登记').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['registerPregnancyMonths', 4]);
    assert.ok(!api.calls.some(c => c[0] === 'registerPregnancy'), 'auto weeks never registered as exact');
    ui.destroy();

    // 只填周天：月份按约数联动，登记走按周接口，精确值优先
    const w = pregSetup();
    w.api.registerPregnancyMonths = async m => { w.api.calls.push(['registerPregnancyMonths', m]); };
    w.ui.open('cycle');
    expandPreg(w.doc, '已经怀孕？');
    reg = () => overlays(w.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    pick(byAria(reg(), '孕月'), '2', 'input');
    pick(byAria(reg(), '孕周'), '12', 'input'); pick(byAria(reg(), '天数'), '3', 'input');
    assert.equal(reg().attributes['data-src'], 'week');
    assert.equal(byAria(reg(), '孕月').value, '3', 'months follow the weeks: round(87/30.44)');
    assert.ok(hasCls(byAria(reg(), '孕月'), 'rc-preg-auto') && !hasCls(byAria(reg(), '孕周'), 'rc-preg-auto'));
    assert.match(reg().findAll(n => hasCls(n, 'rc-preg-reg-row'))[0].textContent, /约孕个月（周天）/);
    byText(reg(), '登记').dispatch('click');
    await tick();
    assert.deepEqual(w.api.calls.filter(c => /^registerPregnancy/.test(c[0])), [['registerPregnancy', 12, 3]], 'typed weeks win, months not registered');
    w.ui.destroy();

    // 旧宿主没有按月接口：只有周+天，不联动
    const old = pregSetup();
    old.ui.open('cycle');
    expandPreg(old.doc, '已经怀孕？');
    const r = overlays(old.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    assert.ok(byAria(r, '孕周'));
    assert.equal(byAria(r, '孕月'), undefined);
    assert.equal(byText(r, '按月'), undefined);
    old.ui.destroy();
});

test('0.1.14 calibrate: exact age prefills weeks with 约 months; months-only prefills months with 约 weeks; unchanged save keeps the record; switching chats drops the draft', async () => {
    let t = pregSetup(s => { s.cycle.pregnancy.registration = { date: '2025-03-10', days: 59 }; });
    t.api.registerPregnancyMonths = async m => { t.api.calls.push(['registerPregnancyMonths', m]); };
    t.ui.open('cycle');
    byText(overlays(t.doc)[0], '校准孕期').dispatch('click');
    let r = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    assert.equal(r.attributes['data-src'], 'week');
    assert.deepEqual([byAria(r, '孕周').value, byAria(r, '天数').value, byAria(r, '孕月').value], ['8', '3', '2']);
    assert.ok(hasCls(byAria(r, '孕月'), 'rc-preg-auto'), 'months only approximate');
    assert.equal(byText(r, '按月'), undefined, 'no switch');
    // 无改动保存：不重新登记，精确记录不降为按月
    byText(r, '登记').dispatch('click');
    await tick();
    assert.ok(!t.api.calls.some(c => /^registerPregnancy/.test(c[0])), 'unchanged save writes nothing');
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg')).length, 0, 'form closed');
    // 只看月份那侧被联动、没动周天：仍按原精确值，不调用宿主
    byText(overlays(t.doc)[0], '校准孕期').dispatch('click');
    r = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    pick(byAria(r, '天数'), '3', 'input');
    byText(r, '登记').dispatch('click');
    await tick();
    assert.ok(!t.api.calls.some(c => /^registerPregnancy/.test(c[0])), 'same exact value is not re-registered');
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'approximate', months: 4, elapsedDays: 0, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期', displayMonths: 4 }, s => { s.weatherChatKey = 'chat-a'; });
    t.api.registerPregnancyMonths = async m => { t.api.calls.push(['registerPregnancyMonths', m]); };
    t.ui.open('cycle');
    byText(overlays(t.doc)[0], '校准孕期').dispatch('click');
    r = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    assert.equal(r.attributes['data-src'], 'month');
    assert.equal(byAria(r, '孕月').value, '4');
    assert.deepEqual([byAria(r, '孕周').value, byAria(r, '天数').value], ['17', '3'], 'approximate weeks shown, marked auto');
    assert.ok(hasCls(byAria(r, '孕周'), 'rc-preg-auto'));
    byText(r, '登记').dispatch('click');
    await tick();
    assert.ok(!t.api.calls.some(c => /^registerPregnancy/.test(c[0])), 'auto weeks never become an exact registration');
    byText(overlays(t.doc)[0], '校准孕期').dispatch('click');
    t.api.raw.weatherChatKey = 'chat-b'; t.ui.refresh();
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg')).length, 0, 'draft not carried to another chat');
    assert.ok(!t.api.calls.some(c => c[0] === 'registerPregnancyMonths' || c[0] === 'registerPregnancy'));
    t.ui.destroy();
});

test('0.1.14 real weather engine: place hidden, chat date and memory off; bar, story card and calendar show weather and temperature, never the hidden place; date still set from the calendar', async () => {
    const { deriveWeatherEngine } = await import('../weather-context.js');
    // 合成虚构场景
    const mes = '<bbs_start>天星历四百一十七年夏·申时四刻</bbs_start>\n<content>（虚构）斜阳。你坐在寝殿。</content>\n<bbs_end>天星历四百一十七年夏·酉时初刻</bbs_end>\n<mise-en-scene>\nNOW｜明月宫寝殿外间议事厅，天星历四百一十七年夏·酉时初刻，暮色掌灯\n</mise-en-scene>';
    const engine = deriveWeatherEngine({ messages: [{ mes }], storyDate: '0417-06-15', names: { user: '小满', character: '丁紫棠' }, seed: 'ui-0114', options: { weatherPlace: false } });
    const weather = structuredClone(engine.current);
    const shown = weather.people.filter(p => p.weather && Number.isFinite(p.temperature));
    assert.ok(shown.length && shown.every(p => p.hasHiddenPlace === true && !p.place && !p.room), 'engine gives weather and hides the place');
    const SECRET = /明月宫|议事厅|寝殿/;
    const t = setupCard(s => {
        s.storyDate = '0417-06-15'; s.storyDateLabel = '天星历四百一十七年夏'; s.storyTime = '酉时初刻'; s.events = []; s.cycle.anchorDate = '0417-06-13';
        Object.assign(s.settings, { weatherEnabled: true, weatherPlace: false, timeEnabled: false, readMemoryPlugins: false });
        s.weather = weather;
    });
    const { doc, form, api, ui } = t;
    const temp = `${Math.round(shown[0].temperature) || 0}°`;
    const wxChip = form.children[0].findAll(n => n.attributes['data-rc-focus'] === 'weather')[0];
    assert.ok(wxChip && wxChip.textContent.includes(temp), 'bar: weather and temperature');
    assert.equal(form.children[0].findAll(n => ['剧情日历', '设定剧情日'].includes(n.attributes.title)).length, 0, 'bar: no chat date');
    const card = scCards(doc)[0];
    assert.ok(card.findAll(n => hasCls(n, 'rc-sc-weather'))[0].textContent.includes(temp), 'story card: weather');
    assert.doesNotMatch(card.textContent, /天星历|酉时/, 'story card: no chat date');
    ui.open('calendar');
    const ov = overlays(doc)[0];
    const box = weatherShown(doc);
    assert.ok(box.textContent.includes(temp));
    assert.doesNotMatch(box.textContent, /场所已隐藏|没识别|地点未知/, 'no placeholder: just the scene weather');
    assert.doesNotMatch(doc.documentElement.textContent, SECRET, 'hidden place never shown anywhere');
    assert.match(storyCard(ov).textContent, /天星历四百一十七年夏/);
    assert.doesNotMatch(storyCard(ov).textContent, /酉时初刻/);
    ov.findAll(n => n.attributes['aria-label'] === '0417-06-20')[0].dispatch('click');
    byText(overlays(doc)[0], '设为今天').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '0417-06-20']);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'), 'switches untouched');
    ui.destroy();
});

test('0.1.14 suspected pregnancy (cycleSharingSuppressed): the normal phase is not sent and the send preview lists no cycle; bar and card stay normal', () => {
    const { doc, form, api, ui } = setupCard(s => { s.cycleSharingSuppressed = true; });
    assert.equal(api.getPromptView('cycle', 'notice').actual, '', 'host sends no ordinary phase');
    assert.equal(cycleChip(form).textContent, '经期 · 第3天', 'bar normal');
    assert.deepEqual(scTexts(scCards(doc)[0]), ['3月10日 周一', '经期 · 第3天']);
    ui.open('settings');
    const ov = openAdvanced(doc);
    assert.equal(profileOf(ov, 'cycle'), undefined, 'cycle not listed as sent');
    assert.equal(profileOf(ov, 'next-period'), undefined);
    assert.deepEqual(injParts(injRow(ov, 'cycle')).slice(0, 3), ['周期', '不发送', '疑似孕期，暂不发送']);
    assert.ok(profileOf(ov, 'date'), 'date still sent');
    assert.equal(ov.findAll(n => n.tagName === 'LABEL' && /疑似/.test(n.textContent)).length, 0, 'no new switch');
    ui.destroy();
    const ctl = setupCard();
    assert.ok(ctl.api.getPromptView('cycle', 'notice').actual, 'control: sent without the flag');
    ctl.ui.destroy();
});

// ---------- 0.1.15：谁先发现用角色名与“开场已知”；我的方案；设置顶部；天候场景一行 ----------
test('0.1.15 discovery: partner shows the host partner name in options, title, aria and the default line only; own text and storage untouched; switching cards drops the old name', async () => {
    const { DEFAULT_DISCOVERY_TEXTS } = await import('../cycle.js');
    const long = '阿尔忒弥斯·月影·长长长长的名字';
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; s.discoveryPartnerName = '丁紫棠'; s.weatherChatKey = 'chat-a'; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    const seg = () => byAria(ov(), '谁先发现');
    assert.deepEqual(seg().children.map(b => b.textContent), ['自己', '丁紫棠', '自定义']);
    assert.doesNotMatch(ov().textContent, /四种里选一种/, 'old random hint removed');
    byText(seg(), '丁紫棠').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { discovery: 'partner' }], 'logic key unchanged');
    const box = () => ov().findAll(n => n.attributes['data-discovery'] === 'partner')[0];
    assert.equal(box().attributes['aria-label'], '丁紫棠发现的方式');
    assert.ok(box().value.startsWith('丁紫棠'), 'default line opens with the name');
    assert.equal(box().value, DEFAULT_DISCOVERY_TEXTS.partner.replace(/^(角色|对方)/, '丁紫棠'));
    const n0 = api.calls.length;
    pick(box(), box().value);
    await tick();
    assert.equal(api.calls.length, n0, 'unchanged default with the name is never saved');
    assert.equal(api.raw.cycle.discoveryTexts, undefined, 'name not written into storage');
    // 自己改过的原样保留，不替换名字
    api.raw.cycle.discoveryTexts = { partner: '对方先看出来' }; ui.refresh();
    assert.equal(box().value, '对方先看出来');
    // 已孕：当前值同样显示名字；长名省略但完整名在 title
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01'; api.raw.discoveryPartnerName = long; ui.refresh();
    const cur = byAria(ov(), '修改谁先发现');
    assert.equal(cur.textContent, long);
    cur.dispatch('click');
    assert.equal(byText(seg(), long).attributes.title, long, 'full name kept for narrow screens');
    // 切卡：宿主没给可靠名字时只写“角色”，不沿用上一张卡
    api.raw.weatherChatKey = 'chat-b'; api.raw.discoveryPartnerName = ''; ui.refresh();
    assert.equal(byAria(ov(), '修改谁先发现').textContent, '角色', 'no stale name, folded again on a new chat');
    assert.doesNotMatch(ov().textContent, /丁紫棠|阿尔忒弥斯/);
    ui.destroy();
});

function schemeSetup(mut) {
    const t = setup(s => { s.settings.onboardingDone = true; s.cycleSchemes = [{ id: 'k1', name: '温柔经期' }]; s.cycleSchemeShared = false; s.personaName = '小满'; mut?.(s); });
    const { api, ui } = t;
    api.saveCycleScheme = async (name, replaceId) => {
        api.calls.push(replaceId == null ? ['saveCycleScheme', name] : ['saveCycleScheme', name, replaceId]);
        if (replaceId == null) api.raw.cycleSchemes = [...api.raw.cycleSchemes, { id: 'k' + (api.raw.cycleSchemes.length + 1), name }];
        ui.refresh();
        return 'id';
    };
    api.applyCycleScheme = async id => { api.calls.push(['applyCycleScheme', id]); ui.refresh(); };
    api.deleteCycleScheme = async id => { api.calls.push(['deleteCycleScheme', id]); api.raw.cycleSchemes = api.raw.cycleSchemes.filter(x => x.id !== id); ui.refresh(); };
    // 共享周期与我的方案属于周期：在周期页底部
    ui.open('cycle');
    return t;
}
const schemeCalls = api => api.calls.filter(c => /CycleScheme$/.test(c[0]));

test('0.1.15 schemes: share and schemes are the last card of the cycle page, not in settings; one collapsed line; save 1–40 chars, duplicate and empty rejected locally', async () => {
    const { doc, api, ui } = schemeSetup();
    const ov = () => overlays(doc)[0];
    const share = ov().findAll(n => hasCls(n, 'rc-share'))[0];
    assert.ok(share && labelInput(share, '同一玩家人设共享周期'), 'share switch in its own card');
    const cards = ov().querySelector('rc-body').children.filter(n => hasCls(n, 'rc-card'));
    assert.equal(cards.at(-1), share, 'last card of the cycle page');
    ui.open('settings');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-share')).length, 0, 'not in settings');
    ui.open('cycle');
    const tg = () => byAria(ov(), '展开我的方案') || byAria(ov(), '收起我的方案');
    assert.equal(tg().attributes['aria-expanded'], 'false');
    assert.equal(byAria(ov(), '方案名称'), undefined, 'collapsed by default: no form');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-scheme-item')).length, 0);
    tg().dispatch('click');
    const name = () => byAria(ov(), '方案名称');
    assert.equal(name().attributes.maxlength, '40');
    for (const [v, msg] of [['  ', '请先填写方案名称。'], ['温柔经期', '已有同名方案，请换个名称，或选择更新原方案。']]) {
        pick(name(), v, 'input');
        byText(ov(), '保存当前').dispatch('click');
        await tick();
        assert.match(ov().textContent, new RegExp(msg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    assert.equal(schemeCalls(api).length, 0, 'invalid names never reach the host');
    // 输入只改草稿，不重建（焦点不丢）
    const box = name(); box.value = '日常'; box.dispatch('input');
    assert.equal(name(), box);
    assert.equal(ui.hasUnsavedWork(), true, 'typed name is a draft');
    byText(ov(), '保存当前').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(schemeCalls(api).at(-1), ['saveCycleScheme', '日常']);
    assert.equal(name().value, '', 'cleared after saving');
    assert.deepEqual(ov().findAll(n => hasCls(n, 'rc-scheme-name')).map(n => n.textContent), ['温柔经期', '日常']);
    ui.destroy();
});

test('0.1.15 schemes: apply, update and delete each ask in place, cancel writes nothing; shared persona warned; switching persona drops drafts and confirms', async () => {
    const { doc, api, ui } = schemeSetup(s => { s.cycleSchemeShared = true; });
    const ov = () => overlays(doc)[0];
    byAria(ov(), '展开我的方案').dispatch('click');
    const item = () => ov().findAll(n => n.attributes['data-scheme'] === 'k1')[0];
    for (const [btnText, label, ok, call] of [
        ['套用', '确认套用', '套用', ['applyCycleScheme', 'k1']],
        ['更新', '确认更新', '覆盖', ['saveCycleScheme', '温柔经期', 'k1']],
        ['删除', '确认删除', '删除', ['deleteCycleScheme', 'k1']],
    ]) {
        byText(item(), btnText).dispatch('click');
        assert.equal(schemeCalls(api).length, 0, btnText + ': first tap only asks');
        const box = byAria(item(), label);
        assert.ok(box, label + ' shown in place');
        assert.equal(globalThis.confirm, undefined, 'no native dialog');
        if (btnText === '套用') {
            assert.match(box.textContent, /同一玩家人设的其他聊天也会跟着改/, 'shared range explained before applying');
            assert.match(box.textContent, /日期和孕期记录不变/);
        }
        byText(box, '取消').dispatch('click');
        assert.equal(byAria(item(), label), undefined);
        assert.equal(schemeCalls(api).length, 0, 'cancel writes nothing');
        byText(item(), btnText).dispatch('click');
        byText(byAria(item(), label), ok).dispatch('click');
        await tick(); await tick();
        assert.deepEqual(schemeCalls(api).at(-1), call);
        api.calls.length = 0;
        if (btnText === '删除') break;
    }
    assert.equal(item(), undefined, 'deleted from the list');
    // 不共享时套用不提共享范围
    api.raw.cycleSchemes = [{ id: 'k2', name: '另一套' }]; api.raw.cycleSchemeShared = false; ui.refresh();
    byText(ov().findAll(n => n.attributes['data-scheme'] === 'k2')[0], '套用').dispatch('click');
    assert.doesNotMatch(byAria(ov(), '确认套用').textContent, /其他聊天/);
    // 换玩家人设：方案草稿与确认都取消
    pick(byAria(ov(), '方案名称'), '半截', 'input');
    api.raw.personaName = '阿九'; ui.refresh();
    assert.equal(byAria(ov(), '确认套用'), undefined, 'confirm dropped');
    assert.equal(byAria(ov(), '方案名称'), undefined, 'collapsed again');
    assert.equal(ui.hasUnsavedWork(), false, 'draft dropped');
    assert.equal(schemeCalls(api).length, 0);
    ui.destroy();
});

test('settings top: only global and paired switches — 启用｜发给角色, 聊天日期｜天候, 纪念日｜周期, 细栏｜剧情状态栏; date-off note on its own row; preview last; shortcuts after the card', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    let ctl = overlays(doc)[0].findAll(n => hasCls(n, 'rc-control'))[0];
    const glob = () => ctl.children.find(n => hasCls(n, 'rc-global'));
    const grid = () => ctl.children.find(n => hasCls(n, 'rc-modules'));
    const names = () => grid().children.map(n => n.textContent);
    const ORDER = ['聊天日期', '天候', '纪念日', '周期'];
    const shown = () => ctl.children.find(n => hasCls(n, 'rc-display'));
    assert.deepEqual(ctl.children.filter(n => hasCls(n, 'rc-ctl-head')).map(n => n.textContent), ['总开关', '功能（具体显示由日历和周期页设置）', '聊天里显示'], 'three labelled groups');
    assert.deepEqual(shown().children.map(n => n.attributes['data-k']), ['barEnabled', 'storyCardEnabled'], '细栏｜剧情状态栏 as their own pair');
    assert.deepEqual(glob().children.map(n => n.attributes['data-k']), ['enabled'], 'only the master switch; sending is decided on each page');
    assert.ok(glob().children.every(n => hasCls(n, 'rc-master')), 'master stands out');
    assert.deepEqual(names(), ORDER, 'three even pairs, no mode switches or reminders');
    assert.deepEqual(grid().children.map(n => n.attributes['data-k']), ['timeEnabled', 'weatherEnabled', 'calendarEnabled', 'cycleEnabled']);
    assert.equal(grid().children.length % 2, 0, 'no orphan switch');
    assert.ok(grid().findAll(n => hasCls(n, 'rc-switch')).every(n => n.findAll(x => hasCls(x, 'rc-hint')).length === 0), 'no notes inside switches');
    assert.equal(ctl.children[1], glob(), 'global pair first, under its label');
    assert.ok(hasCls(ctl.children.at(-1), 'rc-sendview'), 'preview last in the card');
    assert.equal(ctl.findAll(n => n.tagName === 'DETAILS').length, 0, 'nothing folded in between');
    assert.equal(ctl.findAll(n => n.tagName === 'TEXTAREA').length, 0, 'no editor on the first screen');
    const body = overlays(doc)[0].querySelector('rc-body');
    assert.equal(body.children.filter(n => hasCls(n, 'rc-shortcuts')).length, 0, 'no shortcut row');
    // 关闭聊天日期：说明另起整行，开关仍只有名字；不会留下一颗孤零零的“发给角色”
    const date = labelInput(grid(), '聊天日期'); date.checked = false; date.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { timeEnabled: false }]);
    ctl = overlays(doc)[0].findAll(n => hasCls(n, 'rc-control'))[0];
    assert.equal(grid().children[0].textContent, '聊天日期');
    const note = ctl.children.find(n => hasCls(n, 'rc-row-note'));
    assert.ok(note && ctl.children.indexOf(note) === ctl.children.indexOf(grid()) + 1, 'note right under the switch grid');
    assert.deepEqual(names(), ORDER, 'order unchanged when off');
    assert.equal(glob().children.length, 1, 'master switch unchanged');
    // 剧情状态栏仍只改自己的开关
    const scb = labelInput(shown(), '剧情状态栏'); scb.checked = true; scb.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { storyCardEnabled: true }]);
    ui.destroy();
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-control > \.rc-toggles\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/, 'two equal columns');
    assert.match(/\.rc-control > \.rc-toggles\s*\{([^}]*)\}/.exec(css)?.[1] || '', /align-items:\s*center/);
    assert.match(/\.rc-control > \.rc-toggles > \.rc-switch\s*\{([^}]*)\}/.exec(css)?.[1] || '', /min-height:\s*32px/, 'same row height, touchable');
    assert.match(/\.rc-control > \.rc-toggles \.rc-switch-text\s*\{([^}]*)\}/.exec(css)?.[1] || '', /white-space:\s*nowrap/, 'labels on one baseline');
    assert.doesNotMatch(css.split('\n').filter(l => /^\.rc-(control|guide|sendview|toggles)\b/.test(l)).join('\n'), /dashed/, 'no dashed divider lines in the control card');
    assert.doesNotMatch(css, /rc-cycle-row|rc-pair-start|\.rc-master\s*\{[^}]*border-bottom/, 'old mixed row and master divider gone');
});

// 天候截图场景：地区和场所全关，只有角色有天气，玩家无记录
const wxRows = doc => overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-person'));
const rowOf = (doc, id) => wxRows(doc).find(n => n.attributes['data-person'] === id);
const rowName = r => r.findAll(n => hasCls(n, 'rc-wx-name'))[0].textContent;
test('0.1.15 weather screenshot: location off, one person has weather, the other none: one current scene, no placeholders, each person a full row with a visible 校正', async () => {
    const people = [
        { id: 'user', name: '小满', region: '', place: '', room: '', weather: null, temperature: null, hasFacts: false, hasHiddenPlace: true, locks: {} },
        { id: 'character', name: '丁紫棠', region: '', place: '', room: '', weather: '雨', temperature: 24, temperatureMin: 18, temperatureMax: 25, hasFacts: true, hasHiddenPlace: true, outdoorGroupId: 'g1', locks: {} },
    ];
    const t = setupMulti(people);
    Object.assign(t.api.raw.settings, { weatherRegion: false, weatherPlace: false });
    t.ui.refresh();
    t.ui.open('calendar');
    const box = weatherShown(t.doc);
    assert.doesNotMatch(box.textContent, /地点未知|场所已隐藏|已按设置隐藏|未识别|可补填|位置暂不可校正/, 'no fake placeholders or repeats');
    const scenes = box.findAll(n => hasCls(n, 'rc-wx-scene'));
    assert.equal(scenes.length, 1);
    assert.ok(hasCls(scenes[0], 'rc-wx-shared'), 'shown as the current scene');
    const line = scenes[0].findAll(n => hasCls(n, 'rc-wx-line'))[0];
    assert.ok(line && !line.closest('rc-wx-person'), 'scene line on its own, not owned by one name');
    assert.equal(line.textContent, '今日18~25°', 'no place: only the day range on the scene line');
    const now = box.findAll(n => hasCls(n, 'rc-wx-head'))[0].findAll(n => hasCls(n, 'rc-wx-now'))[0];
    assert.equal(now.textContent, '雨 室外 24°', 'scene weather once, right after the date');
    assert.equal(box.textContent.split('雨').length - 1, 1, 'weather written once');
    assert.equal(t.form.findAll(n => n.attributes['data-rc-focus'] === 'weather').length, 0, 'bar: the player has no weather, the other person\'s is not borrowed');
    assert.deepEqual(wxRows(t.doc).map(rowName), ['小满', '丁紫棠'], 'both on full rows, player first');
    for (const id of ['user', 'character']) {
        const prow = rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-wx-prow'))[0];
        assert.equal(prow.children[0].textContent, rowName(rowOf(t.doc, id)), 'name on the left');
        assert.equal(prow.children.at(-1).tagName, 'BUTTON');
        assert.ok(prow.children.at(-1) && hasCls(prow.children.at(-1), 'rc-wx-fix') && prow.children.at(-1).textContent === '', 'pencil 校正 icon on the right');
    }
    assert.equal(rowOf(t.doc, 'user').findAll(n => hasCls(n, 'rc-item-title') || hasCls(n, 'rc-wx-sky')).length, 0, 'no place or weather invented for the player');
    assert.doesNotMatch(box.textContent, /g1/, 'group id never shown');
    // 名字本身不是按钮；点“校正”才编辑，编辑框不重复名字，可取消、可保存
    assert.equal(rowOf(t.doc, 'user').findAll(n => hasCls(n, 'rc-wx-name'))[0].tagName, 'SPAN');
    byAria(box, '校正小满').dispatch('click');
    let ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.ok(rowOf(t.doc, 'user').contains(ed));
    assert.equal(ed.findAll(n => n.tagName === 'B').length, 0, 'no repeated name');
    assert.ok(byAria(ed, '地区'), 'unknown region stays correctable even with old hidden switch');
    assert.equal(byAria(ed, '地区').value, ''); assert.equal(byAria(ed, '场所'), undefined);
    assert.doesNotMatch(ed.textContent, /已关闭/, 'no long explanation for retired switches');
    assert.ok(byAria(ed, '天气') && byAria(ed, '室外°C') && byAria(ed, '室内°C') && byAria(ed, '气候'), 'weather, temperature, indoor and climate directly');
    byText(ed, '取消').dispatch('click');
    assert.equal(weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit')).length, 0);
    byAria(weatherShown(t.doc), '校正小满').dispatch('click');
    ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    pick(byAria(ed, '天气'), '雨', 'input');
    byText(ed, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(t.api.calls.at(-1), ['setWeatherPerson', 'user', '{"weather":"雨"}'], 'only the changed field, own id');
    t.ui.destroy();
});

test('0.1.15 weather groups: same outdoorGroupId merges even with regions hidden; different ids stay apart at the same weather; legacy without ids unchanged', async () => {
    const { outdoorGroups } = await import('../ui.js');
    const P = (id, gid, extra = {}) => ({ id, name: id, region: '', place: '', room: '', weather: '晴', temperature: 20, hasFacts: true, locks: {}, ...(gid ? { outdoorGroupId: gid } : {}), ...extra });
    assert.equal(outdoorGroups([P('user', 'a'), P('character', 'a')]).length, 1, 'same city, hidden region: one scene');
    assert.equal(outdoorGroups([P('user', 'a'), P('character', 'b')]).length, 2, 'two hidden cities with the same weather are not merged');
    const same = outdoorGroups([P('user', 'a'), P('character', 'a', { weather: '阴', temperature: 24 })]);
    assert.equal(same.length, 1, 'same id: one scene even with different readings');
    assert.deepEqual([same[0].sky.weather, same[0].sky.temperature], ['晴', 20], 'same source level: the player\'s reading first');
    const day = outdoorGroups([P('user', 'a'), P('character', 'a', { weather: '阴', temperature: 24, dayOverride: true })]);
    assert.equal(day.length, 1, 'a day correction does not split the scene');
    assert.deepEqual([day[0].sky.weather, day[0].sky.temperature], ['阴', 24], 'the day correction outranks the player\'s ordinary reading');
    assert.equal(outdoorGroups([P('user', 'a'), P('character', 'a'), { ...P('person:丙'), outdoorGroupId: null }]).length, 2, 'a third person without a known place is not pulled into the scene');
    assert.equal(outdoorGroups([P('user'), P('character')]).length, 1, 'legacy: same weather without place merges as before');
    assert.equal(outdoorGroups([P('user', '', { region: '东京' }), P('character', '', { region: '北京' })]).length, 2, 'legacy: different cities apart');
    // 界面：异地同温各自一行，名字旁是各自的地点和天气
    const t = setupMulti([P('user', 'a', { name: '小满', region: '上海' }), P('person:林乔', 'b', { name: '林乔', region: '东京' })]);
    t.ui.open('calendar');
    const box = weatherShown(t.doc);
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-scene')).length, 2);
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-line')).length, 0, 'single-person scenes: details beside the name');
    for (const [id, city] of [['user', '上海'], ['person:林乔', '东京']]) {
        const r = rowOf(t.doc, id);
        assert.equal(r.findAll(n => hasCls(n, 'rc-item-title'))[0].textContent, city);
        assert.equal(r.findAll(n => hasCls(n, 'rc-wx-sky'))[0].textContent, '晴 · 室外 20°');
    }
    t.ui.destroy();
});

test('0.1.15 weather: same city different places and rooms keep personal differences; long names stay readable; a solo lock sits beside its field', async () => {
    const long = '阿尔忒弥斯·月影·长长长长的名字';
    const people = [
        { id: 'user', name: '小满', region: '首尔', place: '公寓', room: '卧室', weather: '晴', temperature: 8, indoorTemperature: 22, hasFacts: true, outdoorGroupId: 's', locks: {} },
        { id: 'character', name: long, region: '首尔', place: '咖啡馆', room: '', weather: '晴', temperature: 8, hasFacts: true, outdoorGroupId: 's', locks: {} },
    ];
    let t = setupMulti(people);
    t.ui.open('calendar');
    let box = weatherShown(t.doc);
    const line = box.findAll(n => hasCls(n, 'rc-wx-line'))[0];
    assert.equal(line.textContent, '首尔', 'place on the scene line');
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-head'))[0].findAll(n => hasCls(n, 'rc-wx-now'))[0].textContent, '晴 室外 8°', 'shared weather right after the date');
    assert.equal(line.findAll(n => hasCls(n, 'rc-item-title'))[0].textContent, '首尔');
    const extra = id => rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent;
    assert.equal(extra('user'), '公寓 · 卧室 · 室内 22°');
    assert.equal(extra('character'), '咖啡馆');
    const nm = rowOf(t.doc, 'character').findAll(n => hasCls(n, 'rc-wx-name'))[0];
    assert.equal(nm.attributes.title, long, 'full long name kept');
    assert.ok(byAria(box, '校正' + long), 'long name still has its 校正');
    t.ui.destroy();
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-wx-name\s*\{([^}]*)\}/.exec(css)?.[1] || '', /text-overflow:\s*ellipsis/);
    const prow = /\.rc-wx-prow\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(prow, /grid-template-columns:\s*minmax\(0, max-content\) minmax\(0, 1fr\) auto/, 'name left, info middle, 校正 right');
    assert.match(/^\.rc-wx-info\s*\{([^}]*)\}/m.exec(css)?.[1] || '', /flex-wrap:\s*wrap/, 'info wraps on narrow phones instead of clipping');
    assert.match(/\.rc-wx-region \.rc-wx-info\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-direction:\s*column/, 'regional range stays on its own line');
    // 一个人且锁了地点：锁在地点旁
    t = setupMulti([{ ...people[0], locks: { location: true } }]);
    t.ui.open('calendar');
    box = weatherShown(t.doc);
    assert.equal(box.findAll(n => hasCls(n, 'rc-item-title'))[0].findAll(n => n.attributes['data-lock'] === 'location').length, 1);
    t.ui.destroy();
});

// ---------- 0.1.15 收尾：共同叙事提示、发送档案按实际原文写孕龄、方案提示、魔法棒 ----------
test('0.1.15 guidance: one editable line at the end of the send preview; default, custom, restore and off; drafts kept without rebuilding', async () => {
    const DF = '这些状态只作剧情背景。';
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.defaultBackgroundGuidance = DF; s.backgroundGuidance = DF; });
    ui.open('settings');
    const ov = () => overlays(doc)[0];
    const sendBox = () => ov().findAll(n => hasCls(n, 'rc-sendview'))[0];
    const area = () => byAria(ov(), '共同叙事提示');
    const guide = () => sendBox().findAll(n => hasCls(n, 'rc-guide'))[0];
    assert.ok(guide() && sendBox().children.at(-1) === guide(), 'at the end of the preview');
    // 默认收起：开关旁的说明在“修改”之前，解释“上方”但不写进提示词
    assert.equal(area(), undefined, 'editor folded by default');
    assert.match(guide().textContent, /附在发送内容末尾一次/);
    const edit = () => byAria(guide(), '修改共同叙事提示') || byAria(guide(), '收起共同叙事提示');
    const guideInfo = () => byAria(guide(), '说明：共同叙事提示');
    const infoBody = () => guideInfo().parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    const head = guide().findAll(n => hasCls(n, 'rc-guide-head'))[0];
    assert.equal(head.children.indexOf(guideInfo().parentNode), head.children.indexOf(edit()) - 1, 'ⓘ is beside the name and before 修改');
    assert.equal(infoBody().hidden, true);
    assert.match(infoBody().textContent, /提示接在发给角色的背景后，“上方”指实际发送的背景。/);
    const beforeInfo = api.calls.length;
    guideInfo().dispatch('click');
    assert.equal(labelInput(guide(), '共同叙事提示').checked, true, 'info does not toggle the switch');
    assert.equal(api.calls.length, beforeInfo, 'info does not save or send');
    assert.doesNotMatch(api.getState().preview, /“上方”指实际发送的背景|『上方』指|『这些背景』/, 'UI help is not injected');
    guideInfo().dispatch('click');
    assert.equal(edit().attributes['aria-expanded'], 'false');
    edit().dispatch('click');
    assert.equal(edit().attributes['aria-expanded'], 'true');
    assert.equal(ov().findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '共同叙事提示').length, 1, 'shown once');
    assert.equal(guide().findAll(n => n.tagName === 'DETAILS').length, 0, 'no fold');
    assert.equal(area().value, DF, 'null/missing: default text');
    assert.equal(labelInput(guide(), '共同叙事提示').checked, true);
    assert.match(guide().textContent, /附在发送内容末尾一次/);
    assert.equal(sendBox().textContent.split(DF).length - 1, 0, 'not repeated as a preview row (only in the box value)');
    // 草稿：输入与查看说明都不重建，刷新保留，可撤销
    const a0 = area(); a0.value = '少报数字，多写感受。'; a0.dispatch('input');
    assert.equal(area(), a0, 'typing does not rebuild');
    guideInfo().dispatch('click');
    assert.equal(area(), a0, 'opening the help keeps the editor node');
    assert.equal(area().value, '少报数字，多写感受。', 'opening the help keeps the draft');
    assert.equal(ui.hasUnsavedWork(), true);
    ui.refresh();
    assert.equal(area().value, '少报数字，多写感受。', 'draft kept across refresh');
    // 收起不丢草稿，再展开还在
    edit().dispatch('click');
    assert.equal(area(), undefined);
    assert.equal(ui.hasUnsavedWork(), true, 'folded draft still counts');
    edit().dispatch('click');
    assert.equal(area().value, '少报数字，多写感受。', 'draft back when reopened');
    byText(guide(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: '少报数字，多写感受。' }]);
    assert.equal(ui.hasUnsavedWork(), false);
    // 自定义后可恢复默认（传 null）
    byText(guide(), '恢复默认').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: null }]);
    assert.equal(area().value, DF);
    assert.equal(byText(guide(), '恢复默认'), undefined, 'default: no restore button');
    // 清空保存也恢复默认，不当作停用
    pick(area(), '  ', 'input');
    byText(guide(), '保存').dispatch('click');
    await tick();
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings' && c[1].backgroundGuidance === ''), 'blank never disables');
    // 停用：只留开关，明确写入 ''
    const cb = labelInput(guide(), '共同叙事提示'); cb.checked = false; cb.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: '' }]);
    assert.equal(area(), undefined, 'off: no editor');
    assert.ok(labelInput(guide(), '共同叙事提示'));
    const cb2 = labelInput(guide(), '共同叙事提示'); cb2.checked = true; cb2.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: null }]);
    // 本次没附带：不说“附在末尾”
    api.raw.backgroundGuidance = ''; ui.refresh();
    assert.doesNotMatch(guide().textContent, /附在发送内容末尾/);
    // 总发送关闭：不出现
    api.raw.settings.injectEnabled = false; ui.refresh();
    assert.equal(guide(), undefined, 'send off: hidden');
    // 预览仍是控制卡最后一项
    const ctl = ov().findAll(n => hasCls(n, 'rc-control'))[0];
    assert.ok(hasCls(ctl.children.at(-1), 'rc-sendview'));
    ui.destroy();
});

test('long prompt editors use the full mobile row, grow with content up to a viewport cap, and keep old-WebView input fallback', async () => {
    const long = '甲'.repeat(272);
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.defaultBackgroundGuidance = long; s.backgroundGuidance = long; });
    ui.open('settings');
    const ov = () => overlays(doc)[0];
    byAria(ov(), '修改共同叙事提示').dispatch('click');
    const guide = byAria(ov(), '共同叙事提示');
    assert.ok(hasCls(guide, 'rc-long-text'));
    assert.equal(guide.attributes.rows, '4', 'older WebViews get a useful fallback height');
    assert.equal(guide.attributes.maxlength, '300', 'the approved 272-character guidance fits');
    guide.style = {};
    guide.scrollHeight = 196;
    guide.value = long + '乙';
    guide.dispatch('input');
    assert.equal(guide.style.height, '196px', 'fallback grows the same node without rebuilding');
    assert.equal(byAria(ov(), '共同叙事提示'), guide, 'typing keeps the editor node and draft');

    ui.open('cycle');
    assert.ok(hasCls(tplArea(promptBox(doc, 'cycle:'))[0], 'rc-long-text'), 'cycle template uses the long editor');
    ui.open('calendar');
    for (const key of ['date:', 'weather:', 'anniversaries:']) {
        assert.ok(hasCls(tplArea(promptBox(doc, key))[0], 'rc-long-text'), `${key} template uses the long editor`);
    }

    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = /\.rc-root textarea\.rc-input\.rc-long-text\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/box-sizing:\s*border-box/, /width:\s*100%/, /min-height:\s*7\.25em/, /max-height:\s*42vh/, /max-height:\s*min\(42dvh, 22em\)/, /field-sizing:\s*content/, /overflow-y:\s*auto/, /white-space:\s*pre-wrap/]) assert.match(rule, p);
    assert.match(/\.rc-guide-foot\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*wrap/, 'save controls remain reachable on narrow screens');
    ui.destroy();
});

test('0.1.15 sent profile writes the pregnancy age as actually sent: months when the text has no weeks, weeks only when sent; archive keeps exact weeks', () => {
    const P = { ageKind: 'exact', months: null, elapsedDays: 0, weeks: 16, days: 2, dueDate: '2025-08-20', stage: 'middle', stageName: '孕中期', displayMonths: 4 };
    const run = sent => {
        const t = storyPregSetup(P);
        const view = t.api.getPromptView;
        t.api.getPromptView = (k, mode) => (k === 'cycle' ? { ...view(k, mode), actual: mode === 'notice' ? sent : '' } : view(k, mode));
        const get = t.api.getState;
        t.api.getState = () => ({ ...get(), preview: sent });
        t.ui.refresh();
        t.ui.open('settings');
        const out = profileText(overlays(t.doc)[0], 'cycle');
        t.ui.open('cycle');
        const big = sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent;
        t.ui.destroy();
        return [out, big];
    };
    let [out, big] = run('孕期：约4个月；孕中期');
    assert.deepEqual(out, ['约孕 4 个月 · 孕中期'], 'default prompt: months only');
    assert.doesNotMatch(out.join(), /16 ?周/, 'no weeks that were not sent');
    assert.equal(big, '约孕 4 个月（16 周 2 天）', 'archive keeps exact weeks');
    [out] = run('孕期：16周2天；孕中期');
    assert.deepEqual(out, ['约孕 4 个月（16 周 2 天） · 孕中期'], 'custom template with weeks: shown as sent');
    [out] = run('已怀孕；孕中期');
    assert.deepEqual(out, ['已怀孕 · 孕中期'], 'under a month or unknown: only pregnant');
});

test('0.1.15 schemes: applying tells when the lactation start month waits for the next switch-on; null says nothing; switching chat drops the confirm', async () => {
    const { doc, api, ui } = schemeSetup(s => { s.weatherChatKey = 'chat-a'; s.cycle.lactation = { available: true, enabled: true, nextStartMonth: null }; });
    const ov = () => overlays(doc)[0];
    api.applyCycleScheme = async id => { api.calls.push(['applyCycleScheme', id]); api.raw.cycle.lactation.nextStartMonth = api.nextMonth ?? null; ui.refresh(); };
    byAria(ov(), '展开我的方案').dispatch('click');
    const item = () => ov().findAll(n => n.attributes['data-scheme'] === 'k1')[0];
    const apply = async () => { byText(item(), '套用').dispatch('click'); byText(byAria(item(), '确认套用'), '套用').dispatch('click'); await tick(); await tick(); };
    await apply();
    assert.equal(ov().findAll(n => hasCls(n, 'rc-scheme-note')).length, 0, 'null: no note');
    api.nextMonth = 5;
    await apply();
    assert.equal(ov().findAll(n => hasCls(n, 'rc-scheme-note'))[0].textContent, '泌乳从孕 5 个月开始，下次开启泌乳时生效。');
    // 切卡：旧确认与提示不带过去
    byText(item(), '删除').dispatch('click');
    assert.ok(byAria(item(), '确认删除'));
    api.raw.weatherChatKey = 'chat-b'; ui.refresh();
    assert.equal(byAria(ov(), '确认删除'), undefined, 'confirm dropped on chat switch');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-scheme-note')).length, 0);
    assert.ok(!api.calls.some(c => c[0] === 'deleteCycleScheme'));
    ui.destroy();
});

test('0.1.15 wand: an adopted old menu item loses flexGap5; still one item, click opens, destroy removes it', async () => {
    const env = makeDocument();
    globalThis.document = env.doc;
    const menu = env.doc.getElementById('extensionsMenu');
    const old = env.doc.createElement('div');
    old.setAttribute('id', 'rc_wand'); old.className = 'list-group-item flex-container flexGap5 interactable';
    menu.appendChild(old);
    const s = defaultState(); s.settings.onboardingDone = true;
    const api = makeApi(s);
    const ui = mountUI(api); api.bind(ui);
    const items = menu.findAll(n => n.attributes.id === 'rc_wand' || n.id === 'rc_wand');
    assert.equal(items.length, 1, 'no duplicate');
    assert.ok(!hasCls(env.doc.getElementById('rc_wand'), 'flexGap5'));
    assert.equal(env.doc.getElementById('rc_wand').parentNode, menu, 'direct parent kept');
    ui.destroy();
    assert.equal(env.doc.getElementById('rc_wand'), null);
});

test('0.1.15 guidance: turning back on restores the custom text the host backed up; without a backup it is null; restore default sends null', async () => {
    const DF = '这些状态只作剧情背景。';
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.defaultBackgroundGuidance = DF; s.settings.backgroundGuidance = '少报数字。'; });
    ui.open('settings');
    const guide = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-guide'))[0];
    const flip = async v => { const cb = labelInput(guide(), '共同叙事提示'); cb.checked = v; cb.dispatch('change'); await tick(); };
    await flip(false);
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: '' }]);
    // 宿主在从非空自定义关闭时备份
    api.raw.settings.backgroundGuidanceSaved = '少报数字。'; ui.refresh();
    await flip(true);
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: '少报数字。' }], 'custom text comes back');
    byAria(guide(), '修改共同叙事提示').dispatch('click');
    assert.equal(byAria(overlays(doc)[0], '共同叙事提示').value, '少报数字。');
    byText(guide(), '恢复默认').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: null }]);
    // 宿主在恢复默认时清空备份：再关再开即默认
    delete api.raw.settings.backgroundGuidanceSaved; ui.refresh();
    await flip(false);
    await flip(true);
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { backgroundGuidance: null }], 'no backup: default');
    ui.destroy();
});

test('0.1.15 schemes: confirm and draft follow host cycleSchemeScope; same persona name and no weather still drops them on a scope change; old hosts fall back', async () => {
    const { doc, api, ui } = schemeSetup(s => { s.cycleSchemeScope = 'chat-a|avatar-1'; s.personaName = '小满'; delete s.weather; });
    const ov = () => overlays(doc)[0];
    byAria(ov(), '展开我的方案').dispatch('click');
    const item = () => ov().findAll(n => n.attributes['data-scheme'] === 'k1')[0];
    pick(byAria(ov(), '方案名称'), '草稿', 'input');
    byText(item(), '套用').dispatch('click');
    // 同一范围的刷新不丢
    ui.refresh();
    assert.ok(byAria(ov(), '确认套用') && byAria(ov(), '方案名称').value === '草稿', 'kept within the same scope');
    // 人设名不变、也没有天候，只是宿主范围变了：确认与草稿都取消
    api.raw.cycleSchemeScope = 'chat-b|avatar-1'; ui.refresh();
    assert.equal(byAria(ov(), '确认套用'), undefined, 'confirm dropped on scope change');
    assert.equal(byAria(ov(), '方案名称'), undefined);
    assert.equal(ui.hasUnsavedWork(), false);
    assert.ok(!api.calls.some(c => c[0] === 'applyCycleScheme'), 'never applied to the other chat');
    // 范围为 null 也算一次变化
    byAria(ov(), '展开我的方案').dispatch('click');
    byText(item(), '删除').dispatch('click');
    api.raw.cycleSchemeScope = null; ui.refresh();
    assert.equal(byAria(ov(), '确认删除'), undefined);
    ui.destroy();
    // 旧宿主没有 cycleSchemeScope：仍按人设名回退
    const old = schemeSetup();
    byAria(overlays(old.doc)[0], '展开我的方案').dispatch('click');
    byText(overlays(old.doc)[0].findAll(n => n.attributes['data-scheme'] === 'k1')[0], '套用').dispatch('click');
    old.api.raw.personaName = '阿九'; old.ui.refresh();
    assert.equal(byAria(overlays(old.doc)[0], '确认套用'), undefined, 'legacy fallback still works');
    old.ui.destroy();
});

test('0.1.15 half months: 4.5 reads 孕 4 个半月 on the bar, story card, archive and sent profile, with no invented weeks or due date; exact ages keep whole months', () => {
    const P = { ageKind: 'approximate', months: 4.5, elapsedDays: 0, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期', displayMonths: 4.5 };
    let t = storyPregSetup(P);
    const view = t.api.getPromptView;
    t.api.getPromptView = (k, mode) => (k === 'cycle' ? { ...view(k, mode), actual: mode === 'notice' ? '孕期：约4个半月；孕中期' : '' } : view(k, mode));
    const get = t.api.getState;
    t.api.getState = () => ({ ...get(), preview: '孕期：约4个半月；孕中期' });
    t.ui.refresh();
    assert.equal(cycleChip(t.form).textContent, '孕 4 个半月（约 19 周 4 天）', 'bar keeps the half month; weeks only approximate');
    assert.deepEqual(scTexts(scCards(t.doc)[0]), ['3月10日 周一', '孕 4 个半月（约 19 周 4 天） · 孕中期']);
    t.ui.open('cycle');
    const sum = sumOf(t.doc);
    assert.equal(sum.findAll(n => hasCls(n, 'rc-big'))[0].textContent, '孕 4 个半月（约 19 周 4 天）');
    assert.doesNotMatch(sum.textContent, /预产期|孕 5 个月|孕 4 个月/, 'not rounded, no due date');
    t.ui.open('settings');
    assert.deepEqual(profileText(openAdvanced(t.doc), 'cycle'), ['孕 4 个半月 · 孕中期']);
    t.ui.destroy();
    // 准确周天那档：约月数仍是整数，附真实周天
    t = storyPregSetup({ ageKind: 'exact', months: null, elapsedDays: 0, weeks: 19, days: 4, dueDate: '2025-07-31', stage: 'middle', stageName: '孕中期', displayMonths: 4.6 });
    assert.equal(cycleChip(t.form).textContent, '约孕 5 个月（19 周 4 天）');
    t.ui.destroy();
});

test('0.1.15 sent profile with a fake actual of only 已怀孕 or 约4个月 still shows the real text, archive keeps the exact weeks', () => {
    const P = { ageKind: 'exact', months: null, elapsedDays: 0, weeks: 17, days: 3, dueDate: '2025-08-15', stage: 'middle', stageName: '孕中期', displayMonths: 4 };
    for (const [sent, want] of [['已怀孕；孕中期', '已怀孕 · 孕中期'], ['孕期：约4个月；孕中期', '约孕 4 个月 · 孕中期']]) {
        const t = storyPregSetup(P);
        const view = t.api.getPromptView;
        t.api.getPromptView = (k, mode) => (k === 'cycle' ? { ...view(k, mode), actual: mode === 'notice' ? sent : '' } : view(k, mode));
        const get = t.api.getState;
        t.api.getState = () => ({ ...get(), preview: sent });
        t.ui.refresh();
        t.ui.open('settings');
        assert.deepEqual(profileText(openAdvanced(t.doc), 'cycle'), [want], sent);
        t.ui.open('cycle');
        assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 4 个月（17 周 3 天）');
        t.ui.destroy();
    }
});

test('0.1.15 calibrating a half month: months box left empty with a hint to fill weeks; 4.5 is rejected, never rounded or turned into 45', async () => {
    const t = storyPregSetup({ ageKind: 'approximate', months: 4.5, elapsedDays: 0, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期', displayMonths: 4.5 });
    t.api.registerPregnancyMonths = async m => { t.api.calls.push(['registerPregnancyMonths', m]); };
    t.ui.open('cycle');
    byText(overlays(t.doc)[0], '校准孕期').dispatch('click');
    const reg = () => overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-preg-reg'))[0];
    assert.equal(reg().attributes['data-src'], 'none');
    assert.equal(byAria(reg(), '孕月').value, '', 'half month not prefilled as a whole number');
    assert.deepEqual([byAria(reg(), '孕周').value, byAria(reg(), '天数').value], ['', ''], 'no weeks invented from a half month');
    assert.match(reg().textContent, /现在是孕 4 个半月；月份只能填整数，也可填周天/);
    pick(byAria(reg(), '孕月'), '4.5', 'input');
    assert.equal(byAria(reg(), '孕月').value, '4.5', 'not stripped to 45');
    byText(reg(), '登记').dispatch('click');
    await tick();
    assert.ok(!t.api.calls.some(c => c[0] === 'registerPregnancyMonths'), 'not rounded and submitted');
    assert.match(overlays(t.doc)[0].textContent, /半个月请填周天/);
    pick(byAria(reg(), '孕周'), '19', 'input'); pick(byAria(reg(), '天数'), '4', 'input');
    assert.equal(reg().attributes['data-src'], 'week');
    byText(reg(), '登记').dispatch('click');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['registerPregnancy', 19, 4]);
    assert.ok(!t.api.calls.some(c => c[0] === 'registerPregnancyMonths'));
    t.ui.destroy();
});

// ---------- 0.1.16 真机反馈：共同场景天气紧接时刻、细栏只放玩家自己的天气 ----------
// 截图同构（公开虚构名字）：地点全关，两人同一共同场景，读数不同
const sameSceneWx = (charExtra = {}) => {
    const people = [
        { id: 'user', name: '小满', region: '', place: '', room: '', weather: '晴', temperature: 22, temperatureMin: 18, temperatureMax: 25, hasFacts: true, hasHiddenPlace: true, outdoorGroupId: 'g1', outdoorSources: { weather: 'story', temperature: 'story' }, locks: {} },
        { id: 'character', name: '丁紫棠', region: '', place: '', room: '', weather: '阴', temperature: 24, indoorTemperature: 21, hasFacts: true, hasHiddenPlace: true, outdoorGroupId: 'g1', outdoorSources: { weather: 'story', temperature: 'story' }, locks: { indoorTemperature: true }, ...charExtra },
    ];
    const t = setupMulti(people);
    Object.assign(t.api.raw.settings, { weatherRegion: false, weatherPlace: false });
    t.api.raw.weather = { date: '2025-06-15', time: '戌时三刻', people };
    t.ui.refresh();
    return t;
};
const wxBarTexts = form => form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather').map(n => n.textContent);
test('0.1.16 same scene with places hidden and different readings of the same level: the player\'s weather once right after the time; rows keep own corrections; bar the same', async () => {
    const t = sameSceneWx();
    const chips = t.form.findAll(n => n.tagName === 'BUTTON' && n.attributes['data-rc-focus'] === 'weather');
    assert.deepEqual(chips.map(n => n.textContent), ['晴 · 室外 22°'], 'bar: the player\'s reading at the same source level, no +1');
    assert.equal(chips[0].attributes.title, '天候');
    t.ui.open('calendar');
    const box = weatherShown(t.doc);
    const head = box.findAll(n => hasCls(n, 'rc-wx-head'))[0];
    const when = head.findAll(n => hasCls(n, 'rc-wx-when'))[0];
    assert.match(when.children[0].textContent, /^今天 · 6月15日(?: 周.)?$/);
    assert.equal(when.children[1].textContent, '晴 室外 22°', 'shared weather and outdoor temperature right after the time');
    assert.ok(hasCls(when.children[1], 'rc-wx-now'));
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-scene')).length, 1, 'one scene');
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-line'))[0].textContent, '今日18~25°', 'day range on the next line');
    assert.doesNotMatch(box.textContent, /阴|24°|g1/, 'the other reading is not shown as a second weather');
    assert.equal(box.textContent.split('晴').length - 1, 1, 'weather written once');
    assert.equal(box.findAll(n => hasCls(n, 'rc-lock')).length, 0, 'a merged scene carries no personal lock');
    assert.deepEqual(wxRows(t.doc).map(rowName), ['小满', '丁紫棠'], 'player first');
    for (const id of ['user', 'character']) assert.equal(rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-wx-sky')).length, 0, id + ': no weather on the personal row');
    assert.equal(rowOf(t.doc, 'character').findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent, '室内 21°', 'own indoor temperature kept');
    byAria(box, '校正丁紫棠').dispatch('click');
    const ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(ed.attributes['data-person'], 'character');
    assert.equal(byAria(ed, '天气').value, '阴', 'editor keeps the person\'s own value');
    assert.equal(byAria(ed, '室外°C').value, '24');
    assert.deepEqual(ed.findAll(n => hasCls(n, 'rc-lock')).map(n => n.attributes['data-lock']), ['indoorTemperature'], 'own lock in the editor');
    assert.ok(byAria(ed, '地区'), 'unknown region stays correctable');
    assert.equal(byAria(ed, '地区').value, '');
    assert.equal(byAria(ed, '场所'), undefined, 'hidden place never offered');
    byAria(weatherShown(t.doc), '校正小满').dispatch('click');
    const ed2 = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.deepEqual([byAria(ed2, '天气').value, byAria(ed2, '室外°C').value], ['晴', '22']);
    t.ui.destroy();
});

test('0.1.16 same scene: a manual lock outranks the player\'s story reading; the old range is dropped; bar and calendar show the same weather; editors keep own values', async () => {
    const t = sameSceneWx({ outdoorSources: { weather: 'lock', temperature: 'lock' }, locks: { weather: true, temperature: true, indoorTemperature: true } });
    assert.deepEqual(wxBarTexts(t.form), ['阴 · 室外 24°'], 'bar shows the shared scene weather the character also sees');
    t.ui.open('calendar');
    const box = weatherShown(t.doc);
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-now'))[0].textContent, '阴 室外 24°');
    assert.doesNotMatch(box.textContent, /晴|22°|今日|18°|25°/, 'the player\'s old reading and its range are gone');
    assert.equal(box.findAll(n => hasCls(n, 'rc-wx-scene')).length, 1);
    assert.equal(box.findAll(n => hasCls(n, 'rc-lock')).length, 0, 'merged scene: locks only in the editor');
    byAria(box, '校正小满').dispatch('click');
    let ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.deepEqual([byAria(ed, '天气').value, byAria(ed, '室外°C').value], ['晴', '22'], 'player editor keeps own values');
    byAria(weatherShown(t.doc), '校正丁紫棠').dispatch('click');
    ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.deepEqual([byAria(ed, '天气').value, byAria(ed, '室外°C').value], ['阴', '24']);
    assert.deepEqual(ed.findAll(n => hasCls(n, 'rc-lock')).map(n => n.attributes['data-lock']), ['weather', 'indoorTemperature', 'temperature']);
    t.ui.destroy();
});

test('0.1.16 bar and story card: player only; different cities at the same weather not counted; character-only facts not borrowed; shared scene without place shown', async () => {
    const { barWeather } = await import('../ui.js');
    const P = (id, gid, extra = {}) => ({ id, name: id, region: '', place: '', room: '', weather: '晴', temperature: 20, hasFacts: true, locks: {}, outdoorGroupId: gid, ...extra });
    // 朋友在别的城市（同温）：只放玩家所在地
    assert.deepEqual(barWeather({ people: [P('user', 'a', { region: '上海' }), P('person:林乔', 'b', { region: '东京' })] }), [{ id: 'user', text: '晴 · 室外 20°' }]);
    // 只有角色有独立地点，玩家不明：不借
    assert.deepEqual(barWeather({ people: [P('user', null, { weather: null, temperature: null, hasFacts: false }), P('character', 'a', { region: '东京', weather: '雨', temperature: 9 })] }), []);
    assert.deepEqual(barWeather({ people: [P('character', 'a', { region: '东京' })] }), [], 'no user at all: nothing');
    // 玩家地点不明、另一人有独立城市：显示玩家自己的读数，不带出对方的城市或天气
    const own = barWeather({ people: [P('user', null, { weather: '晴', temperature: 18 }), P('character', 'a', { region: '东京', weather: '雨', temperature: 9 })] });
    assert.deepEqual(own.map(x => x.text), ['晴 · 室外 18°']);
    assert.doesNotMatch(JSON.stringify(own.map(x => x.text)), /东京|雨|\+\d|另有/);
    // 玩家本身没有事实，但主线标明是共同 NOW 场景：显示共同天气，不显示对方的地名
    assert.deepEqual(barWeather({ people: [P('user', 'g1', { weather: null, temperature: null, hasFacts: false, sharedOutdoor: true }), P('character', 'g1', { region: '东京', weather: '雨', temperature: 9, sharedOutdoor: true })] }).map(x => x.text), ['雨 · 室外 9°']);
    // 只有共同场景（如 NOW）而没有地区：共同场景的天气照常显示
    assert.deepEqual(barWeather({ people: [P('user', 'g1', { weather: null, temperature: null, room: '卧室' }), P('character', 'g1')] }).map(x => x.text), ['晴 · 室外 20°']);
    // 剧情卡同样只放玩家自己的
    const { doc, ui } = setupCard(s => { s.weather = { date: '2025-03-10', time: null, people: [
        P('user', 'a', { name: '我', region: '上海' }), P('character', 'b', { name: '他', region: '东京', weather: '雨', temperature: 9 }), P('person:丙', 'c', { name: '丙', region: '北京' })] }; });
    const chip = scCards(doc)[0].findAll(n => hasCls(n, 'rc-sc-chip') && n.textContent.includes('晴'))[0];
    assert.equal(chip.textContent, '晴 · 室外 20°');
    assert.equal(chip.attributes.title, '天候');
    assert.doesNotMatch(scCards(doc)[0].textContent, /另有|\+\d|上海|东京|北京/);
    ui.destroy();
    // 窄屏：日期时刻与天气整体换行，天气本身不拆开
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-wx-when\s*\{([^}]*)\}/.exec(css)?.[1] || '', /flex-wrap:\s*wrap/);
    assert.match(/\.rc-wx-when\s*\{([^}]*)\}/.exec(css)?.[1] || '', /min-width:\s*0/);
    assert.match(/\.rc-wx-now\s*\{([^}]*)\}/.exec(css)?.[1] || '', /white-space:\s*nowrap/);
});

// ---------- 0.1.17 真机反馈：没有确认异地时日历天候只放一份玩家的天气；月历不再切换人物 ----------
// 截图同构（公开虚构名字）：同在宫殿，地区与场所都关，主线分组不一致，玩家晴22°（今日18至25°），角色阴24°
const PALACE_SRC = { weather: 'story', temperature: 'story' };
const palacePeople = (user = {}, char = {}) => [
    { id: 'user', name: '小满', region: '', place: '', room: '', weather: '晴', temperature: 22, temperatureMin: 18, temperatureMax: 25, hasFacts: true, hasHiddenPlace: true, outdoorGroupId: 'g1', outdoorLocationKind: 'place', outdoorSources: { ...PALACE_SRC }, locks: {}, ...user },
    { id: 'character', name: '丁紫棠', region: '', place: '', room: '', weather: '阴', temperature: 24, indoorTemperature: 21, hasFacts: true, hasHiddenPlace: true, outdoorGroupId: 'g2', outdoorLocationKind: 'place', outdoorSources: { ...PALACE_SRC }, locks: {}, ...char },
];
const noGroupIds = list => list.map(p => { const q = { ...p }; delete q.outdoorGroupId; delete q.outdoorLocationKind; delete q.outdoorSources; return q; });
function palaceSetup(people = palacePeople(), { days = {}, settings = { weatherRegion: false, weatherPlace: false }, mut } = {}) {
    const t = setup(s => {
        s.settings.onboardingDone = true; Object.assign(s.settings, settings);
        s.weatherChatKey = 'chat-palace'; s.storyDate = '2025-06-15';
        s.weather = { date: '2025-06-15', time: '戌时四刻', people };
        mut?.(s);
    });
    const month = { '2025-06-15': { date: '2025-06-15', time: '戌时四刻', people }, ...days };
    t.api.getWeatherMonth = ym => (ym === '2025-06' ? structuredClone(month) : {});
    t.api.setWeatherPerson = async (id, patch) => { t.api.calls.push(['setWeatherPerson', id, JSON.stringify(patch)]); };
    t.api.setWeatherDay = async (id, date, patch) => { t.api.calls.push(['setWeatherDay', id, date, JSON.stringify(patch)]); };
    t.ui.refresh();
    return t;
}
const wxNow = box => box.findAll(n => hasCls(n, 'rc-wx-head'))[0].findAll(n => hasCls(n, 'rc-wx-now'))[0];
const cellOf = (doc, d) => overlays(doc)[0].findAll(n => hasCls(n, 'rc-cell') && n.attributes['aria-label'] === d)[0];

test('0.1.17 palace screenshot: different groups without confirmed separation show the player\'s weather once after the time; rows keep own values; with or without group ids', async () => {
    const { separateOutdoor } = await import('../ui.js');
    assert.equal(separateOutdoor(palacePeople()), false, 'different group ids alone are not a confirmed separation');
    for (const [label, people] of [['with group ids', palacePeople()], ['without group ids', noGroupIds(palacePeople())]]) {
        const t = palaceSetup(people);
        t.ui.open('calendar');
        const box = weatherShown(t.doc);
        const when = box.findAll(n => hasCls(n, 'rc-wx-when'))[0];
        assert.match(when.children[0].textContent, /^今天 · 6月15日(?: 周.)?$/, label);
        assert.equal(when.children[1].textContent, '晴 室外 22°', label + ': the player\'s weather right after the time');
        assert.ok(hasCls(when.children[1], 'rc-wx-now'), label);
        const scenes = box.findAll(n => hasCls(n, 'rc-wx-scene'));
        assert.equal(scenes.length, 1, label + ': one block');
        assert.ok(hasCls(scenes[0], 'rc-wx-shared'), label);
        assert.equal(scenes[0].findAll(n => hasCls(n, 'rc-wx-line'))[0].textContent, '今日18~25°', label + ': the player\'s day range');
        assert.doesNotMatch(box.textContent, /阴|24°|g1|g2/, label + ': no second weather, no group id');
        assert.equal(box.textContent.split('晴').length - 1, 1, label + ': weather once');
        assert.deepEqual(wxRows(t.doc).map(rowName), ['小满', '丁紫棠'], label + ': nobody dropped, player first');
        for (const id of ['user', 'character']) assert.equal(rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-wx-sky') || hasCls(n, 'rc-item-title')).length, 0, label + ': no weather or place on ' + id);
        assert.equal(rowOf(t.doc, 'character').findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent, '室内 21°', label + ': own indoor kept');
        assert.equal(rowOf(t.doc, 'user').findAll(n => hasCls(n, 'rc-wx-extra')).length, 0, label);
        // 校正用各人原值
        byAria(box, '校正丁紫棠').dispatch('click');
        let ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
        assert.equal(ed.attributes['data-person'], 'character');
        assert.deepEqual([byAria(ed, '天气').value, byAria(ed, '室外°C').value, byAria(ed, '室内°C').value], ['阴', '24', '21'], label);
        pick(byAria(ed, '天气'), '小雨', 'input');
        byText(ed, '保存').dispatch('click');
        await tick(); await tick();
        assert.deepEqual(t.api.calls.at(-1), ['setWeatherPerson', 'character', '{"weather":"小雨"}'], label + ': own id, changed field only');
        byAria(weatherShown(t.doc), '校正小满').dispatch('click');
        ed = weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-edit'))[0];
        assert.deepEqual([byAria(ed, '天气').value, byAria(ed, '室外°C').value], ['晴', '22'], label);
        t.ui.destroy();
    }
});

test('0.1.17 no confirmed separation: an unknown player is not placed in the other person\'s city; each visible place stays on its own row', () => {
    const t = palaceSetup(palacePeople({}, { region: '京城', outdoorLocationKind: 'region' }), { settings: { weatherRegion: true, weatherPlace: false } });
    t.ui.open('calendar');
    const box = weatherShown(t.doc);
    assert.equal(wxNow(box).textContent, '晴 室外 22°');
    const line = box.findAll(n => hasCls(n, 'rc-wx-line'))[0];
    assert.equal(line.textContent, '今日18~25°', 'no shared place on the scene line');
    assert.doesNotMatch(rowOf(t.doc, 'user').textContent, /京城/, 'the player is not put in 京城');
    assert.equal(rowOf(t.doc, 'character').findAll(n => hasCls(n, 'rc-wx-extra'))[0]?.textContent, '京城 · 室内 21°', 'own place kept on the character row');
    assert.doesNotMatch(box.textContent, /阴|24°/);
    t.ui.destroy();
});

test('0.1.17 confirmed separation: different cities (visible or hidden) put weather on each person\'s row', async () => {
    const { separateOutdoor } = await import('../ui.js');
    const cities = palacePeople({ region: '上海', outdoorLocationKind: 'region' }, { region: '东京', outdoorLocationKind: 'region' });
    const hidden = palacePeople({ outdoorLocationKind: 'region' }, { outdoorLocationKind: 'region' });
    assert.equal(separateOutdoor(cities), true);
    assert.equal(separateOutdoor(hidden), true, 'two hidden cities from region groups');
    for (const [label, people, settings, spots] of [
        ['visible cities', cities, { weatherRegion: true, weatherPlace: false }, ['上海', '东京']],
        ['hidden cities', hidden, { weatherRegion: false, weatherPlace: false }, [undefined, undefined]],
    ]) {
        const t = palaceSetup(people, { settings });
        t.ui.open('calendar');
        const box = weatherShown(t.doc);
        assert.equal(wxNow(box), undefined, label + ': nothing shared after the time');
        assert.equal(box.findAll(n => hasCls(n, 'rc-wx-scene')).length, 2, label);
        const sky = id => rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-wx-sky'))[0]?.textContent;
        assert.equal(sky('user'), '晴 · 室外 22°', label);
        assert.equal(sky('character'), '阴 · 室外 24°', label);
        assert.deepEqual(['user', 'character'].map(id => rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-item-title'))[0]?.textContent), spots, label);
        assert.equal(cellOf(t.doc, '2025-06-15').attributes.title, '晴', label + ': the cell keeps the player\'s weather');
        t.ui.destroy();
    }
});

test('0.1.17 month cells: each day uses its own people, never today\'s grouping; others in explicit places are not borrowed; selecting a day and 改天气 default to the player', () => {
    const today = [
        { id: 'user', name: '小满', region: '', place: '', room: '', weather: null, temperature: null, hasFacts: false, locks: {} },
        { id: 'character', name: '丁紫棠', region: '东京', place: '', room: '', weather: '晴', temperature: 26, hasFacts: true, outdoorGroupId: 'g1', outdoorLocationKind: 'region', locks: {} },
    ];
    const days = {
        '2025-06-14': { date: '2025-06-14', time: '午时', people: palacePeople({ weather: '雨', temperature: 19, temperatureMin: null, temperatureMax: null }) },
        '2025-06-16': { date: '2025-06-16', time: null, people: [{ id: 'character', name: '丁紫棠', region: '', place: '', room: '', weather: '雾', temperature: 15, hasFacts: true, locks: {} }] },
        '2025-06-17': { date: '2025-06-17', time: null, people: palacePeople({ region: '上海', outdoorLocationKind: 'region' }, { region: '东京', outdoorLocationKind: 'region', weather: '雪', temperature: 1 }) },
    };
    const t = palaceSetup(today, { days, settings: { weatherRegion: true, weatherPlace: false } });
    t.ui.open('calendar');
    const title = d => cellOf(t.doc, d).attributes.title ?? '';
    assert.equal(title('2025-06-14'), '雨', 'that day\'s player weather, not the character today\'s group');
    // 0.1.21 起：只有角色在明确城市、玩家没有天气时，详情把角色这一份放在日期后，格子也画同一份并在 title 注明来源（不算作玩家的天气，细栏仍不借）
    assert.equal(title('2025-06-15'), '晴（丁紫棠）', 'the player is unknown and only the character is in an explicit city: same single weather as the detail, source in the title');
    assert.deepEqual(wxBarTexts(t.form), [], 'the bar still does not borrow the character\'s weather');
    assert.equal(title('2025-06-16'), '雾', 'no player record and one place-less scene: kept as before');
    assert.equal(title('2025-06-17'), '晴', 'different cities: the player\'s own');
    assert.equal(byAria(overlays(t.doc)[0], '看谁的天气'), undefined);
    // 选日：所选日期一样只放一份玩家的天气
    cellOf(t.doc, '2025-06-14').dispatch('click');
    const box = weatherShown(t.doc);
    assert.match(box.findAll(n => hasCls(n, 'rc-wx-when'))[0].children[0].textContent, /^6月14日(?: 周.)?$/);
    assert.equal(wxNow(box).textContent, '雨 室外 19°');
    assert.doesNotMatch(box.textContent, /阴|24°/);
    for (const id of ['user', 'character']) assert.equal(rowOf(t.doc, id).findAll(n => hasCls(n, 'rc-wx-sky')).length, 0, id);
    // 改天气：仍按人编辑，默认玩家
    byAria(overlays(t.doc)[0], '改这天天气').dispatch('click');
    const seg = byAria(wxDayBox(t.doc), '改谁的天气');
    assert.deepEqual(seg.children.map(b => b.textContent), ['小满', '丁紫棠']);
    assert.deepEqual(seg.children.filter(b => b.attributes['aria-checked'] === 'true').map(b => b.textContent), ['小满'], 'player by default');
    assert.equal(wxDayInput(t.doc, '天气').value, '雨');
    byText(seg, '丁紫棠').dispatch('click');
    assert.equal(wxDayInput(t.doc, '天气').value, '阴', 'the other person\'s own day value');
    assert.equal(t.api.calls.length, 0, 'browsing never writes');
    t.ui.destroy();
});

test('0.1.17 calendar only: the chat bar and story card keep 晴 22° with the original date, 约孕 4 个月 and 黄体期; no 剧情今天, no +1, no picker styles', async () => {
    const people = palacePeople();
    const checkBar = (t, phase) => {
        const bar = t.form.children[0];
        assert.deepEqual(wxBarTexts(t.form), ['晴 · 室外 22°'], 'bar: the player\'s weather');
        assert.doesNotMatch(bar.textContent, /剧情今天|\+1|阴|24°/);
        assert.match(bar.textContent, /3月10日/, 'original date chip');
        assert.match(cycleChip(t.form).textContent, phase);
        const card = scCards(t.doc)[0];
        const texts = scTexts(card);
        assert.equal(texts[0], '3月10日 周一', 'story card date unchanged');
        assert.ok(texts.includes('晴 · 室外 22°'), 'story card weather');
        assert.ok(texts.some(x => phase.test(x)), 'story card phase kept');
        assert.doesNotMatch(card.textContent, /剧情今天|\+1/);
    };
    // 孕期：约孕 4 个月
    let t = storyPregSetup({ ageKind: 'exact', months: null, elapsedDays: 0, weeks: 17, days: 3, dueDate: '2025-08-15', stage: 'middle', stageName: '孕中期' },
        s => { s.cycle.pregnancy.story = { ...STORY_PREG, ageKind: 'exact', days: 122, months: null, date: s.storyDate }; s.weather = { date: '2025-03-10', time: null, people }; });
    assert.equal(cycleChip(t.form).textContent, '约孕 4 个月（17 周 3 天）');
    checkBar(t, /^约孕 4 个月（17 周 3 天）/);
    assert.ok(scTexts(scCards(t.doc)[0]).includes('约孕 4 个月（17 周 3 天） · 孕中期'));
    t.ui.destroy();
    // 黄体期
    t = setupCard(s => { s.weather = { date: '2025-03-10', time: null, people }; });
    const get = t.api.getState;
    t.api.getState = () => { const m = get(); m.cycleInfo = { ...m.cycleInfo, day: 20, phase: 'luteal', phaseName: '黄体期', description: '' }; return m; };
    t.ui.refresh();
    checkBar(t, /黄体期/);
    t.ui.destroy();
    // 整排人物切换与它的样式已删除；单日按人编辑的分段样式保留
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../ui.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /wxWho|看谁的天气|rc-wx-who|viewerGroups|groupWeather/);
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.doesNotMatch(css, /\.rc-wx-who/);
    assert.match(/\.rc-root \.rc-wx-day \.rc-seg \.rc-btn\s*\{([^}]*)\}/.exec(css)?.[1] || '', /text-overflow:\s*ellipsis/);
});

// ---------- 0.1.19 实机反馈：自动不弹年月日、缺完整日期只浏览、只有上次孕期记录 ----------
test('0.1.19 story date: auto never opens y/m/d; the y/m/d error is cleared by auto, cancel, tab and chat switches', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = null; s.events = []; s.cycle.anchorDate = null; s.weatherChatKey = 'chat-a'; });
    ui.open('calendar');
    const card = () => storyCard(overlays(doc)[0]);
    const err = () => /请填写有效的年月日/.test(overlays(doc)[0].textContent);
    const failEmpty = () => { byText(card(), '确定').dispatch('click'); assert.ok(err(), 'empty y/m/d is rejected'); };
    byAria(card(), '今天').dispatch('click');
    assert.equal(ymdGroup(card(), '今天'), undefined, 'auto: tapping story today only shows the result');
    assert.equal(api.calls.length, 0);
    // 手动 → 空着确定报错 → 自动：收起输入，报错不留
    byText(card(), '手动').dispatch('click'); await tick();
    assert.deepEqual(ymdVals(card(), '今天'), ['', '', '']);
    failEmpty();
    byText(card(), '自动').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['setDateMode', 'auto']);
    assert.equal(ymdGroup(card(), '今天'), undefined);
    assert.ok(!err(), 'auto clears the field error');
    byText(card(), '自动').dispatch('click'); await tick();
    assert.equal(ymdGroup(card(), '今天'), undefined, 'tapping auto again opens nothing');
    // 取消
    byText(card(), '手动').dispatch('click'); await tick();
    failEmpty();
    byText(card(), '取消').dispatch('click');
    assert.equal(ymdGroup(card(), '今天'), undefined);
    assert.ok(!err(), 'cancel clears the field error');
    // 手动没有日期时点剧情今天可再打开；切页后回来不留输入和报错
    byAria(card(), '今天').dispatch('click');
    failEmpty();
    ui.open('cycle');
    assert.ok(!err(), 'tab switch clears the field error');
    ui.open('calendar');
    assert.equal(ymdGroup(card(), '今天'), undefined);
    // 换聊天
    byAria(card(), '今天').dispatch('click');
    failEmpty();
    api.raw.weatherChatKey = 'chat-b';
    ui.refresh();
    assert.equal(ymdGroup(card(), '今天'), undefined);
    assert.ok(!err(), 'chat switch clears the field error');
    // 宿主改回自动时，残留的输入一并收起
    byAria(card(), '今天').dispatch('click');
    assert.ok(ymdGroup(card(), '今天'));
    api.raw.dateMode = 'auto';
    ui.refresh();
    assert.equal(ymdGroup(card(), '今天'), undefined, 'host back to auto closes stale inputs');
    ui.destroy();
});

test('0.1.19 story date: a manual date can still be changed; auto with a date keeps ±1 and setting a tapped day', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.dateMode = 'manual'; s.dateSource = 'manual'; });
    ui.open('calendar');
    byAria(storyCard(overlays(doc)[0]), '今天').dispatch('click');
    assert.deepEqual(ymdVals(storyCard(overlays(doc)[0]), '今天'), ['2025', '3', '10'], 'manual with a date opens prefilled');
    typeYmd(storyCard(overlays(doc)[0]), '今天', 2025, 3, 18);
    byText(storyCard(overlays(doc)[0]), '确定').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-03-18']);
    byText(storyCard(overlays(doc)[0]), '自动').dispatch('click'); await tick();
    assert.equal(storyModeOf(overlays(doc)[0]), '自动');
    assert.equal(byText(storyCard(overlays(doc)[0]), '+1'), undefined, '0.1.41-beta.3: auto mode has no ±1');
    assert.equal(byText(storyCard(overlays(doc)[0]), '−1'), undefined);
    byText(storyCard(overlays(doc)[0]), '自动').dispatch('click'); await tick();
    overlays(doc)[0].findAll(n => n.attributes['aria-label'] === '2025-03-25')[0].dispatch('click');
    byText(overlays(doc)[0], '设为今天').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '2025-03-25']);
    ui.destroy();
});

test('0.1.19 story date: era and time without a full date keep the label, the month is browse-only, manual prefills only the era year', async () => {
    assert.equal(defaultStoryYear({ storyDate: null, storyEraYear: 417 }), '417');
    assert.equal(defaultStoryYear({ storyDate: null, storyEraYear: '417' }), '417');
    assert.equal(defaultStoryYear({ storyDate: null, storyEraYear: '0417' }), '417');
    assert.equal(defaultStoryYear({ storyDate: null, storyEraYear: '夏' }), '');
    assert.equal(defaultStoryYear({ storyDate: null, storyEraYear: 0 }), '');
    assert.equal(defaultStoryYear({ storyDate: null, storyYear: '2031', storyEraYear: 417 }), '2031', 'four-digit story year first');
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '0417-06-15'; s.storyDateLabel = '赫炎历417年6月15日'; s.events = []; s.cycle.anchorDate = null; });
    ui.open('calendar');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-browse')).length, 0, 'a full date shows the normal month');
    api.raw.storyDate = null; api.raw.storyDateLabel = '赫炎历四百一十七年夏'; api.raw.storyTime = '子时二刻'; api.raw.storyEraYear = 417; api.raw.dateSource = 'auto';
    ui.refresh();
    let ov = overlays(doc)[0];
    assert.match(byAria(ov, '今天').textContent, /^赫炎历四百一十七年夏$/);
    assert.match(storyCard(ov).textContent, /还缺完整年月日/);
    assert.doesNotMatch(storyCard(ov).textContent, /月历/, 'does not claim the month is gone while showing it');
    assert.equal(ymdGroup(ov, '今天'), undefined, 'auto does not open inputs');
    assert.match(ov.textContent, /417年6月/, 'month kept for browsing');
    assert.match(ov.findAll(n => hasCls(n, 'rc-month-card'))[0].textContent, /仅浏览/);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-today')).length, 0, 'no day marked as today');
    ov.findAll(n => n.attributes['aria-label'] === '0417-06-20')[0].dispatch('click');
    assert.ok(byText(overlays(doc)[0], '设为今天'), 'a tapped day can still be set explicitly');
    assert.equal(api.calls.length, 0, 'browsing writes nothing');
    byText(storyCard(overlays(doc)[0]), '手动').dispatch('click'); await tick();
    ov = overlays(doc)[0];
    assert.deepEqual(ymdVals(storyCard(ov), '今天'), ['417', '', ''], 'era year only; the season makes up no month or day');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-browse')).length, 0, 'picking is not browse-only');
    typeYmd(storyCard(ov), '今天', 417, 7, 2);
    byText(storyCard(overlays(doc)[0]), '确定').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', '0417-07-02']);
    ui.destroy();
});

test('0.1.20 era year only: other-year anchor, events and old month are not shown as the story month; late date follows unless browsing', async () => {
    const asked = [];
    const eraOnly = s => {
        s.settings.onboardingDone = true; s.storyDate = null; s.storyEraYear = '0214'; s.storyDateLabel = '帝国历214年'; s.storyTime = '00:20'; s.dateSource = 'auto';
        s.events = [{ id: 'e1', title: '旧纪念', date: '2024-07-22', type: 'anniversary', source: 'manual' }]; s.cycle.anchorDate = '2024-07-22';
    };
    let t = setup(eraOnly);
    t.api.getWeatherMonth = ym => { asked.push(ym); return {}; };
    t.ui.open('calendar');
    let ov = overlays(t.doc)[0];
    assert.equal(monthTitle(t.doc), undefined, 'no 2024 month from the old anchor or event');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-month-card')).length, 0, 'no month card or cells');
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '2024-07-22').length, 0, 'no 2024 day cell');
    assert.doesNotMatch(storyCard(ov).textContent, /2024/, 'story today does not borrow the old year');
    // 纪念日自身照常列出
    openCalSheet(t.doc, 'ann'); ov = overlays(t.doc)[0];
    const evItem = ov.findAll(n => hasCls(n, 'rc-item')).find(n => /旧纪念/.test(n.textContent));
    assert.ok(evItem, 'old anniversary still listed');
    assert.match(evItem.textContent, /2024年7月22日/);
    assert.deepEqual(asked, [], 'no month weather for another year');
    byText(storyCard(ov), '手动').dispatch('click'); await tick();
    ov = overlays(t.doc)[0];
    assert.deepEqual(ymdVals(storyCard(ov), '今天'), ['214', '', ''], 'manual prefills only the era year');
    assert.equal(monthTitle(t.doc), '214年1月');
    assert.ok(!asked.includes('2024-07'));
    // 切回自动：选日用的 214 年 1 月不留作浏览页，也不回到 2024 年
    byText(storyCard(overlays(t.doc)[0]), '自动').dispatch('click'); await tick();
    assert.equal(ymdGroup(overlays(t.doc)[0], '今天'), undefined);
    assert.equal(monthTitle(t.doc), undefined, 'picking month dropped after back to auto');
    assert.ok(!asked.includes('2024-07'));
    assert.ok(!t.api.calls.some(c => c[0] === 'setStoryDate' || c[0] === 'updateCycle' || c[0] === 'saveEvent'), 'nothing written');
    t.ui.destroy();

    // 同一聊天先有异年完整日期、之后只剩纪年：旧月份不留；日期晚到时跟到 214 年 12 月并标 25 日
    t = setup(s => { eraOnly(s); s.storyDate = '2024-07-22'; delete s.storyEraYear; });
    t.ui.open('calendar');
    assert.equal(monthTitle(t.doc), '2024年7月');
    t.api.raw.storyDate = null; t.api.raw.storyEraYear = '0214'; t.ui.refresh();
    assert.equal(monthTitle(t.doc), undefined, 'stale other-year month dropped');
    t.api.raw.storyDate = '0214-12-25'; t.ui.refresh();
    assert.equal(monthTitle(t.doc), '214年12月');
    assert.deepEqual(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-today')).map(n => n.attributes['aria-label']), ['0214-12-25']);
    t.ui.destroy();

    // 同纪年的页面仍可浏览；玩家翻月时晚到的日期不打断
    t = setup(s => { eraOnly(s); s.events = [{ id: 'e2', title: '同年', date: '0214-03-05', type: 'other', source: 'manual' }]; });
    t.ui.open('calendar');
    assert.equal(monthTitle(t.doc), '214年3月');
    assert.match(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-month-card'))[0].textContent, /仅浏览/);
    byText(overlays(t.doc)[0], '›').dispatch('click');
    assert.equal(monthTitle(t.doc), '214年4月');
    t.api.raw.storyDate = '0214-12-25'; t.ui.refresh();
    assert.equal(monthTitle(t.doc), '214年4月', 'browsing kept');
    assert.equal(t.api.calls.length, 0);
    t.ui.destroy();
});

test('0.1.27 last period start in another era: month/day only, no saved-year warning; saving uses the story era year', async () => {
    const t = setup(s => { s.settings.onboardingDone = true; s.storyDate = '0214-12-20'; s.storyEraYear = '0214'; s.storyDateLabel = '帝国历214年12月20日'; s.cycle.anchorDate = '2024-07-22'; });
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    const era = root => root.findAll(n => hasCls(n, 'rc-anchor-era')).map(n => n.textContent);
    assert.equal(era(ov).length, 0, 'no saved-year conflict hint');
    assert.match(anchorHead(ov).textContent, /上次经期开始 7月22日/);
    anchorHead(ov).dispatch('click');
    ov = overlays(t.doc)[0];
    assert.deepEqual(ymdVals(ov, '上次经期开始'), ['7', '22'], 'saved date not silently replaced');
    assert.equal(t.api.calls.length, 0, 'opening writes nothing');
    typeMd(ov, '上次经期开始', 12, 1);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.deepEqual(t.api.calls.at(-1), ['updateCycle', { anchorDate: '0214-12-01' }]);
    t.ui.destroy();
});

test('0.1.20 empty weather text stays the same for retired region switches and never invents readings', () => {
    const { doc, api, ui } = setupMulti([]);
    api.raw.settings.weatherPlace = false;
    ui.open('calendar');
    const emptyOf = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-empty'))[0]?.textContent;
    for (const legacy of [undefined, true, false]) {
        if (legacy === undefined) delete api.raw.settings.weatherRegion; else api.raw.settings.weatherRegion = legacy;
        ui.refresh();
        assert.equal(emptyOf(), '还没识别到天候和地点。');
    }
    ui.destroy();
});

test('0.1.19 pregnancy: only the last known progress is labelled as a record, unknown stays 已怀孕, a full date shows it normally', async () => {
    const exact = { ageKind: 'exact', weeks: 8, days: 3, displayMonths: 2, dueDate: '2025-10-17', stage: 'early', stageName: '孕早期' };
    let t = storyPregSetup({ ...exact, lastKnown: true }, s => { s.storyDate = null; s.storyDateLabel = '赫炎历四百一十七年夏'; }, true);
    assert.equal(cycleChip(t.form).textContent, '上次记录 约孕 2 个月（8 周 3 天）');
    assert.deepEqual(scTexts(scCards(t.doc)[0]).slice(-1), ['上次记录 约孕 2 个月（8 周 3 天） · 孕早期']);
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '上次记录 约孕 2 个月（8 周 3 天）');
    assert.match(sumOf(t.doc).textContent, /还缺完整日期，显示上次记录。/);
    assert.equal(byText(ov, '校准孕期'), undefined, 'no calibration without a date');
    byText(sumOf(t.doc), '去设日期').dispatch('click');
    ov = overlays(t.doc)[0];
    assert.equal(ov.querySelector('rc-sheet').getAttribute('data-tab'), 'calendar');
    assert.equal(storyModeOf(ov), '自动', 'jumping does not lock the date');
    assert.ok(!t.api.calls.some(c => c[0] === 'setDateMode' || c[0] === 'setStoryDate'));
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'approximate', months: 4, displayMonths: 4, weeks: null, days: null, dueDate: null, stage: 'middle', stageName: '孕中期', lastKnown: true }, s => { s.storyDate = null; }, true);
    assert.equal(cycleChip(t.form).textContent, '上次记录 孕 4 个月（约 17 周 3 天）', 'months only: weeks are approximate');
    t.ui.destroy();

    t = storyPregSetup({ ageKind: 'unknown', weeks: null, days: null, dueDate: null, lastKnown: true }, s => { s.storyDate = null; }, true);
    assert.equal(cycleChip(t.form).textContent, '已怀孕');
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '已怀孕');
    assert.doesNotMatch(sumOf(t.doc).textContent, FAKE_AGE);
    t.ui.destroy();

    t = storyPregSetup(exact);
    assert.equal(cycleChip(t.form).textContent, '约孕 2 个月（8 周 3 天）');
    t.ui.open('cycle');
    assert.equal(sumOf(t.doc).findAll(n => hasCls(n, 'rc-big'))[0].textContent, '约孕 2 个月（8 周 3 天）');
    assert.doesNotMatch(sumOf(t.doc).textContent, /上次记录/);
    t.ui.destroy();
});


test('0.1.19 pregnancy preview: with only the last record, 会发给角色 lists just what is sent, not the old stage, state or baby', () => {
    const last = { ageKind: 'exact', weeks: 20, days: 1, displayMonths: 5, dueDate: '2025-07-20', stage: 'middle', stageName: '孕中期',
        description: '腰有点酸', baby: '会踢腿了', lastKnown: true, lastKnownDate: '2025-02-01' };
    const t = storyPregSetup(last, s => { s.storyDate = null; s.storyDateLabel = '赫炎历四百一十七年夏'; s.cycle.mode = 'custom'; s.cycle.templates = { custom: '{内容}。请温柔一些' }; }, true);
    const actual = '当前周期：已怀孕。请温柔一些';
    const get = t.api.getState, view = t.api.getPromptView;
    t.api.getState = () => { const m = get(); m.cycleInfo.lactation = '有少量乳汁'; m.preview = actual; return m; };
    t.api.getPromptView = (kind, mode) => (kind === 'cycle' ? { ...view(kind, mode), template: '{内容}。请温柔一些', actual, example: actual } : view(kind, mode));
    t.ui.refresh();
    t.ui.open('settings');
    const ov = openAdvanced(t.doc);
    assert.deepEqual(profileText(ov, 'cycle'), ['已怀孕', '附：请温柔一些'], 'only the sent fact and the user template addition');
    for (const k of ['state', 'baby', 'lactation']) assert.equal(profileOf(ov, k), undefined, `${k} not listed as sent`);
    assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /孕中期|腰有点酸|会踢腿了|20\s*周|5 个月|预产期|乳汁/);
    // 孕期详情页仍显示上次记录
    t.ui.open('cycle');
    assert.match(sumOf(t.doc).textContent, /上次记录[\s\S]*（20 周 1 天）[\s\S]*腰有点酸[\s\S]*会踢腿了/);
    t.ui.destroy();

    // 纯受孕日、没有可信日期：宿主什么都不发，预览也不列周期
    const u = storyPregSetup({ ageKind: 'unknown', weeks: null, days: null, dueDate: null, stageName: '孕早期', description: '犯困', baby: '小豆子', lastKnown: true, lastKnownDate: null }, s => { s.storyDate = null; }, true);
    const g2 = u.api.getState, v2 = u.api.getPromptView;
    u.api.getState = () => { const m = g2(); m.preview = ''; return m; };
    u.api.getPromptView = (kind, mode) => (kind === 'cycle' ? { ...v2(kind, mode), actual: '' } : v2(kind, mode));
    u.ui.refresh();
    u.ui.open('settings');
    const ov2 = openAdvanced(u.doc);
    assert.equal(profileOf(ov2, 'cycle'), undefined, 'nothing sent, nothing listed');
    assert.doesNotMatch(ov2.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /孕早期|犯困|小豆子/);
    u.ui.destroy();
});

// ---------- 0.1.21 实机反馈：点开日期有天气，月历格子却没有图标 ----------
const wxIco = cell => cell.findAll(n => hasCls(n, 'rc-wx-ico'))[0];
// 详情里那一份天气：旧宿主读日期后的 nowSky；按地区时读主地区（第一行）的天气，与格子同一份。
// 两处都取 title 首项；没有或只有温度时为空串
const skyTitleWeather = n => { const t = n?.attributes.title || ''; return t && !/^(?:室外|室内|-?\d)/.test(t) ? t.split(' · ')[0] : ''; };
const nowWeather = box => {
    const main = box.findAll(n => hasCls(n, 'rc-wx-region'))[0];
    if (main) return skyTitleWeather(main.findAll(n => hasCls(n, 'rc-wx-sky'))[0]);
    return skyTitleWeather(wxNow(box));
};
const cellWeather = cell => (cell.attributes.title || '').replace(/（[^）]*）$/, '');
function calSetup(months, { story = '2025-06-15', today, settings = {}, mut } = {}) {
    const t = setup(s => {
        s.settings.onboardingDone = true; Object.assign(s.settings, settings);
        s.weatherChatKey = 'chat-cal'; s.storyDate = story;
        s.weather = structuredClone(today || months[story.slice(0, 7)]?.[story] || { date: story, time: null, people: [] });
        mut?.(s);
    });
    t.api.getWeatherMonth = ym => { t.api.calls.push(['getWeatherMonth', ym]); return structuredClone(months[ym] || {}); };
    t.api.setWeatherDay = async (...a) => { t.api.calls.push(['setWeatherDay', ...a]); };
    t.api.setWeatherPerson = async (...a) => { t.api.calls.push(['setWeatherPerson', ...a]); };
    installDayScene(t.api);
    t.ui.refresh();
    return t;
}
// 逐日：先读没点开的格子（图标、类别、title），再点开比对下方天候那一份天气，最后取消选中
async function checkCells(t, dates) {
    const { weatherKind, weatherIcon } = await import('../ui.js');
    assert.equal(weatherKind('雨停'),'cloud');assert.notEqual(weatherIcon('雨停'),weatherIcon('雨'));
    assert.equal(weatherKind('雨后'),'cloud');assert.notEqual(weatherIcon('雨后'),weatherIcon('雨'));
    const out = {};
    for (const d of dates) {
        const cell = cellOf(t.doc, d);
        assert.ok(cell, d + ' cell');
        assert.ok(!hasCls(cell, 'rc-sel'), d + ': read before it is opened');
        const wx = cellWeather(cell), ico = wxIco(cell);
        assert.equal(!!ico, !!wx, d + ': icon exactly when the cell has weather');
        cell.dispatch('click');
        const shown = nowWeather(weatherShown(t.doc));
        assert.equal(wx, shown, d + ': unopened cell matches the opened day');
        if (ico) {
            assert.equal(ico.attributes['data-wx'], weatherKind(shown), d + ': icon kind');
            assert.equal(ico.textContent, weatherIcon(shown), d + ': text fallback');
            assert.equal(ico.attributes['aria-hidden'], 'true');
        }
        out[d] = cell.attributes.title || '';
        cellOf(t.doc, d).dispatch('click');
        assert.ok(!hasCls(cellOf(t.doc, d), 'rc-sel'), d + ': deselected');
    }
    return out;
}
const oneSide = (char, user = {}) => [
    { id: 'user', name: '小满', region: '', place: '', room: '', weather: null, temperature: null, hasFacts: false, outdoorGroupId: null, outdoorLocationKind: null, locks: {}, ...user },
    { id: 'character', name: '丁紫棠', region: '', place: '', room: '', weather: '雪', temperature: -1, hasFacts: true, hasHiddenPlace: true, outdoorGroupId: 'g1', outdoorLocationKind: 'place', outdoorSources: { weather: 'simulated', temperature: 'simulated' }, locks: {}, ...char },
];
const dayOf = (date, people, time = null) => ({ date, time, people });
function juneMonths() {
    const june = {
        // 只有角色一侧有天气、场所被隐藏：详情只放这一份，格子也画，title 注明来源
        '2025-06-12': dayOf('2025-06-12', oneSide({})),
        // 单日手动校正（角色一侧、没有地点）
        '2025-06-13': dayOf('2025-06-13', oneSide({ weather: '雾', temperature: 9, dayOverride: true, hasHiddenPlace: false, outdoorGroupId: null, outdoorLocationKind: null, outdoorSources: { weather: 'day', temperature: 'day' } })),
        // 玩家单日改成雪，角色同场仍是雨：玩家优先
        '2025-06-14': dayOf('2025-06-14', palacePeople({ weather: '雪', temperature: 0, dayOverride: true, outdoorSources: { weather: 'day', temperature: 'day' } }, { weather: '雨', outdoorGroupId: 'g1' })),
        '2025-06-15': dayOf('2025-06-15', oneSide({ weather: '阴', temperature: 24 }), '戌时四刻'),
        // 有可见场所、没有地区：仍是唯一场景
        '2025-06-16': dayOf('2025-06-16', oneSide({ weather: '晴', temperature: 26, place: '茶馆', hasHiddenPlace: false })),
        // 玩家有事实（地区）却没有天气，角色在另一城市：确认异地，不画，详情分人也没有共同天气
        '2025-06-17': dayOf('2025-06-17', oneSide({ region: '东京', outdoorGroupId: 'g2', outdoorLocationKind: 'region', hasHiddenPlace: false }, { region: '上海', hasFacts: true, outdoorGroupId: 'g1', outdoorLocationKind: 'region' })),
        '2025-06-18': dayOf('2025-06-18', []),
        // 只有路人在隐藏场所有天气：不当作玩家的天气，不画
        '2025-06-19': dayOf('2025-06-19', [oneSide({})[0], { ...oneSide({ weather: '雨' })[1], id: 'person:丙', name: '丙' }]),
        // 只有角色在明确城市、玩家没有天气：没有确认异地，详情放这一份，格子也画并注明来源
        '2025-06-20': dayOf('2025-06-20', oneSide({ weather: '晴', region: '东京', outdoorLocationKind: 'region', hasHiddenPlace: false })),
    };
    const july = { '2025-07-03': dayOf('2025-07-03', oneSide({ weather: '小雨', temperature: 18 })) };
    return { '2025-06': june, '2025-07': july };
}

test('0.1.21 month cells: a single scene shown when a day is opened also shows on the unopened cell, with the same icon', async () => {
    const months = juneMonths();
    const before = structuredClone(months);
    const t = calSetup(months, { settings: { weatherRegion: true, weatherPlace: true } });
    t.ui.open('calendar');
    const titles = await checkCells(t, ['2025-06-12', '2025-06-13', '2025-06-14', '2025-06-15', '2025-06-16', '2025-06-17', '2025-06-18', '2025-06-20']);
    assert.deepEqual(titles, {
        '2025-06-12': '雪（丁紫棠）', '2025-06-13': '雾', '2025-06-14': '雪', '2025-06-15': '阴（丁紫棠）',
        '2025-06-16': '晴（丁紫棠）', '2025-06-17': '', '2025-06-18': '', '2025-06-20': '晴（丁紫棠）',
    });
    for (const d of ['2025-06-12', '2025-06-13', '2025-06-14', '2025-06-15', '2025-06-16', '2025-06-20']) assert.ok(wxIco(cellOf(t.doc, d)), d + ' has rc-wx-ico');
    assert.equal(wxIco(cellOf(t.doc, '2025-06-12')).attributes['data-wx'], 'snow');
    assert.equal(wxIco(cellOf(t.doc, '2025-06-14')).attributes['data-wx'], 'snow');
    // 隐藏场所不露出；只有路人的天气不画到格子上
    cellOf(t.doc, '2025-06-12').dispatch('click');
    assert.doesNotMatch(weatherShown(t.doc).textContent, /g1|g2/);
    cellOf(t.doc, '2025-06-12').dispatch('click');
    for (const d of ['2025-06-19']) {
        assert.equal(wxIco(cellOf(t.doc, d)), undefined, d + ': no icon');
        assert.equal(cellOf(t.doc, d).attributes.title, undefined, d + ': no title');
    }
    // 细栏仍不借角色的天气；浏览不写数据，宿主给的月数据没被改动；整月只取一次
    assert.deepEqual(wxBarTexts(t.form), []);
    assert.equal(t.api.calls.filter(c => c[0] !== 'getWeatherMonth').length, 0, 'browsing never writes');
    assert.deepEqual(months, before);
    t.ui.destroy();
});

test('0.1.21 month cells: flipping months keeps icons per day; weather off or the weather type off draws none', async () => {
    const t = calSetup(juneMonths(), { settings: { weatherRegion: true, weatherPlace: true } });
    t.ui.open('calendar');
    byAria(overlays(t.doc)[0], '下个月').dispatch('click');
    const titles = await checkCells(t, ['2025-07-03', '2025-07-04']);
    assert.deepEqual(titles, { '2025-07-03': '小雨（丁紫棠）', '2025-07-04': '' });
    assert.equal(wxIco(cellOf(t.doc, '2025-07-03')).attributes['data-wx'], 'rain');
    cellOf(t.doc, '2025-07-03').dispatch('click');
    assert.match(weatherShown(t.doc).findAll(n => hasCls(n, 'rc-wx-when'))[0].children[0].textContent, /^7月3日/);
    byAria(overlays(t.doc)[0], '上个月').dispatch('click');
    assert.ok(wxIco(cellOf(t.doc, '2025-06-12')), 'back in June the icon is still there');
    t.ui.destroy();
    for (const settings of [{ weatherEnabled: false }, { weatherCondition: false }]) {
        const t2 = calSetup(juneMonths(), { settings: { weatherRegion: true, weatherPlace: true, ...settings } });
        t2.ui.open('calendar');
        const ov = overlays(t2.doc)[0];
        assert.ok(cellOf(t2.doc, '2025-06-12'), JSON.stringify(settings) + ': calendar still shown');
        assert.equal(ov.findAll(n => hasCls(n, 'rc-wx-ico')).length, 0, JSON.stringify(settings) + ': no icon');
        assert.equal(ov.findAll(n => hasCls(n, 'rc-cell') && n.attributes.title).length, 0, JSON.stringify(settings) + ': no weather title');
        t2.ui.destroy();
    }
});

test('0.1.21 imperial calendar 0214-12: every unopened cell has the icon of the weather shown when it is opened', async () => {
    const { deriveWeatherEngine } = await import('../weather-context.js');
    const story = '0214-12-03';
    const e = deriveWeatherEngine({
        messages: [{ mes: '0214-12-03。NOW｜明月宫寝殿外间议事厅｜亥时初刻。' }], storyDate: story,
        names: { user: '甲', character: '乙' }, seed: 'imperial-0214', options: { weatherRegion: false, weatherPlace: false },
    });
    const dates = monthGrid('0214-12', { noWeek: true }).filter(Boolean);
    assert.equal(dates.length, 31);
    const month = Object.fromEntries(dates.map(d => [d, e.forDate(d)]));
    const t = calSetup({ '0214-12': month }, { story, today: e.current, settings: { weatherRegion: false, weatherPlace: false }, mut: s => { s.storyDateLabel = '帝国历214年12月3日'; } });
    t.ui.open('calendar');
    const ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-wd')).length, 0, 'fictional era: no weekday header');
    const titles = await checkCells(t, dates);
    for (const d of dates) assert.ok(titles[d], d + ': the cell has weather');
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-ico')).length, 31, 'all 31 unopened cells have rc-wx-ico');
    assert.doesNotMatch(overlays(t.doc)[0].textContent, /明月宫|议事厅/, 'hidden place stays hidden');
    t.ui.destroy();
});

// 截图同形：0218 年 11 月 3 日 21:50，多云 7°；玩家没有天候信息，只有角色在城市（地区与场所开关关闭时主线清空地名，仍给天气）
const LOCKS_OFF = { location: false, weather: false, temperature: false, indoorTemperature: false };
const WX_CYCLE = ['晴', '阴', '多云', '小雨', '雾', '雪'];
function cityMonth({ city = '', userLockFrom = null, extra = {} } = {}) {
    const dates = monthGrid('0218-11', { noWeek: true }).filter(Boolean);
    const month = {};
    dates.forEach((d, i) => {
        const day3 = d === '0218-11-03';
        const locked = !!userLockFrom && d >= userLockFrom;
        const user = { id: 'user', name: '小满', region: '', place: '', room: '', weather: locked ? '晴' : null, temperature: null, temperatureMin: null, temperatureMax: null,
            hasFacts: locked, outdoorGroupId: null, outdoorLocationKind: null, outdoorManualPlace: false, outdoorSources: { weather: locked ? 'lock' : 'none', temperature: 'none' },
            sharedOutdoor: false, hasHiddenPlace: false, simulated: { weather: false, temperature: false }, dayOverride: false, indoorTemperature: null,
            // 主线：设了天气锁就标 locks.weather，锁起始日之前天气为空
            locks: { ...LOCKS_OFF, weather: !!userLockFrom } };
        const character = { id: 'character', name: '丁紫棠', region: city, place: '', room: '', weather: day3 ? '多云' : WX_CYCLE[i % WX_CYCLE.length], temperature: day3 ? 7 : 5 + (i % 4), temperatureMin: null, temperatureMax: null,
            hasFacts: true, outdoorGroupId: 'g1', outdoorLocationKind: 'region', outdoorManualPlace: false, outdoorSources: { weather: day3 ? 'story' : 'simulated', temperature: day3 ? 'story' : 'simulated' },
            sharedOutdoor: false, hasHiddenPlace: false, simulated: { weather: !day3, temperature: !day3 }, dayOverride: false, indoorTemperature: null, locks: { ...LOCKS_OFF } };
        month[d] = { date: d, time: day3 ? '21:50' : null, people: extra[d] || [user, character] };
    });
    return { dates, month };
}
const imperialSetup = (month, settings) => calSetup({ '0218-11': month }, { story: '0218-11-03', settings, mut: s => { s.storyDateLabel = '帝国历218年11月3日'; } });

test('0.1.21 0218-11 screenshot: only the character in a (hidden or visible) city, player empty: all 30 unopened cells show the detail\'s single weather', async () => {
    for (const [label, city, settings] of [['hidden city', '', { weatherRegion: false, weatherPlace: false }], ['visible city', '长安', { weatherRegion: true, weatherPlace: true }]]) {
        const { dates, month } = cityMonth({ city });
        assert.equal(dates.length, 30, label);
        const before = structuredClone(month);
        const t = imperialSetup(month, settings);
        t.ui.open('calendar');
        const ov = () => overlays(t.doc)[0];
        assert.equal(ov().findAll(n => hasCls(n, 'rc-wd')).length, 0, label + ': fictional era, no weekday header');
        // 一格都没点开就有 30 个图标
        assert.equal(ov().findAll(n => hasCls(n, 'rc-sel')).length, 0, label);
        assert.equal(ov().findAll(n => hasCls(n, 'rc-wx-ico')).length, 30, label + ': 30 icons before any click');
        assert.equal(cellOf(t.doc, '0218-11-03').attributes.title, '多云（丁紫棠）', label + ': source in the title only');
        assert.equal(wxIco(cellOf(t.doc, '0218-11-03')).attributes['data-wx'], 'cloud', label);
        // 3 日（剧情今天）：天气跟在日期后，与格子一致
        const box = weatherShown(t.doc);
        assert.doesNotMatch(box.findAll(n => hasCls(n, 'rc-wx-when'))[0].children[0].textContent, /21:50/, label);
        assert.equal(wxNow(box).textContent, '多云 室外 7°', label);
        if (!city) assert.doesNotMatch(box.textContent, /长安|g1/, label + ': no hidden place or group id');
        const titles = await checkCells(t, dates);
        for (const d of dates) assert.match(titles[d], /（丁紫棠）$/, label + ' ' + d);
        assert.doesNotMatch(ov().findAll(n => hasCls(n, 'rc-grid'))[0].textContent, /长安/, label + ': no city text in the grid');
        assert.deepEqual(wxBarTexts(t.form), [], label + ': the bar still does not borrow the character\'s weather');
        assert.equal(t.api.calls.filter(c => c[0] !== 'getWeatherMonth').length, 0, label + ': browsing never writes');
        assert.deepEqual(month, before, label + ': host data untouched');
        t.ui.destroy();
    }
});

test('0.1.21 0218-11: a player weather lock from a later day keeps the earlier days\' character weather; locked days show the player\'s own', async () => {
    const { dates, month } = cityMonth({ userLockFrom: '0218-11-25' });
    const t = imperialSetup(month, { weatherRegion: false, weatherPlace: false });
    t.ui.open('calendar');
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-ico')).length, 30, 'no day lost before the lock starts');
    const titles = await checkCells(t, dates);
    for (const d of dates) assert.equal(titles[d], d >= '0218-11-25' ? '晴' : `${month[d].people[1].weather}（丁紫棠）`, d);
    assert.equal(titles['0218-11-24'].endsWith('（丁紫棠）'), true, 'the 24 days before the lock are kept');
    t.ui.destroy();
});

test('0.1.21 0218-11: side characters alone and confirmed separate cities are still not shown as the player\'s weather', async () => {
    const base = cityMonth().month;
    const [user, character] = base['0218-11-05'].people;
    const extra = {
        // 确认两地：两人各在一个城市（组号不同）
        '0218-11-05': [{ ...user, region: '洛阳', hasFacts: true, outdoorGroupId: 'g2', outdoorLocationKind: 'region' }, { ...character, region: '长安' }],
        // 只有配角有天气
        '0218-11-06': [user, { ...character, id: 'person:丙', name: '丙' }],
    };
    const { month } = cityMonth({ extra });
    const t = imperialSetup(month, { weatherRegion: true, weatherPlace: true });
    t.ui.open('calendar');
    for (const d of ['0218-11-05', '0218-11-06']) {
        assert.equal(wxIco(cellOf(t.doc, d)), undefined, d + ': no icon');
        assert.equal(cellOf(t.doc, d).attributes.title, undefined, d + ': no title');
    }
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-ico')).length, 28);
    await checkCells(t, ['0218-11-05']);
    t.ui.destroy();
});

test('0.1.21 story today: when the month entry is missing or has no weather, the today cell uses the same state.weather as its detail; never other days', async () => {
    const today = dayOf('2025-06-15', oneSide({ weather: '阴', temperature: 24 }), '戌时四刻');
    const empty = dayOf('2025-06-15', oneSide({ weather: null, temperature: null, hasFacts: false }));
    for (const [label, june] of [['missing', {}], ['no weather', { '2025-06-15': empty }]]) {
        const t = calSetup({ '2025-06': structuredClone(june) }, { today });
        t.ui.open('calendar');
        assert.equal(cellOf(t.doc, '2025-06-15').attributes.title, '阴（丁紫棠）', label);
        await checkCells(t, ['2025-06-15']);
        assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-ico')).length, 1, label + ': today\'s weather is not given to other days');
        t.ui.destroy();
    }
    // 这天在月数据里有单日校正、天气锁或确认异地时不覆盖；state.weather 不是剧情今天时也不用
    const blocked = {
        override: dayOf('2025-06-15', oneSide({ weather: null, temperature: null, hasFacts: false }, { dayOverride: true })),
        lock: dayOf('2025-06-15', oneSide({ weather: null, temperature: null, hasFacts: false }, { locks: { weather: true } })),
        apart: dayOf('2025-06-15', oneSide({ weather: null, temperature: null, region: '上海', outdoorLocationKind: 'region' }, { region: '东京', hasFacts: true, outdoorGroupId: 'g2', outdoorLocationKind: 'region', hasHiddenPlace: false })),
    };
    for (const [label, day] of Object.entries(blocked)) {
        const t = calSetup({ '2025-06': { '2025-06-15': day } }, { today });
        t.ui.open('calendar');
        assert.equal(wxIco(cellOf(t.doc, '2025-06-15')), undefined, label);
        t.ui.destroy();
    }
    const t = calSetup({ '2025-06': {} }, { today: { ...today, date: '2025-06-14' } });
    t.ui.open('calendar');
    assert.equal(overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-ico')).length, 0, 'state.weather of another day is not used');
    t.ui.destroy();
});

test('0.1.21 month icon style: font-free single-colour shapes following the theme, with the text symbol as fallback', async () => {
    const { weatherKind } = await import('../ui.js');
    assert.deepEqual(['雷阵雨', '小雪', '小雨', '雾', '晴', '多云', '热', ''].map(weatherKind), ['storm', 'snow', 'rain', 'fog', 'clear', 'cloud', 'other', '']);
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const base = /\.rc-root \.rc-cell \.rc-wx-ico\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(base, /position:\s*absolute/, 'still overlays the corner without changing the cell');
    assert.match(base, /pointer-events:\s*none/);
    const sup = css.slice(css.indexOf('@supports ((-webkit-mask-image'));
    assert.ok(sup.length > 0, 'mask shapes only where masks are supported');
    const shape = /\.rc-root \.rc-cell \.rc-wx-ico\[data-wx\]\s*\{([^}]*)\}/.exec(sup)?.[1] || '';
    assert.match(shape, /background-color:\s*var\(--rc-muted\)/, 'colour follows the theme');
    assert.match(shape, /-webkit-mask:/);
    assert.match(shape, /text-indent:/, 'text symbol moved out of view, still present');
    assert.doesNotMatch(shape, /font-family/);
    for (const k of ['storm', 'snow', 'rain', 'fog', 'clear', 'cloud', 'other']) assert.match(sup, new RegExp(`\\[data-wx="${k}"\\]\\s*\\{\\s*--rc-wx-shape:\\s*url\\("data:image/svg\\+xml,`), k + ' shape');
});

// ---------- 天候按地区（宿主 weather.regions；无人名） ----------
const R = (id, name, extra = {}) => ({ id, name, region: name === '当前场景' ? '' : name, place: '', room: '', weather: '晴', temperature: 15, temperatureMin: 10, temperatureMax: 18,
    indoorTemperature: null, locks: {}, climate: null, dayOverride: false, hasFacts: true, ...extra });
const SCENE = extra => R('region:scene', '当前场景', extra);
const regionDay = (date, regions, extra = {}) => ({ date, time: null, regions, people: [
    { id: 'user', name: '旧人名甲', region: '旧城', weather: '雪', temperature: -9, locks: {} },
    { id: 'character', name: '旧人名乙', region: '旧城', weather: '雪', temperature: -9, locks: {} },
], ...extra });
const regRows = doc => overlays(doc)[0].findAll(n => hasCls(n, 'rc-wx-region'));
const wxNames = doc => regRows(doc).map(r => r.findAll(n => hasCls(n, 'rc-wx-name'))[0].textContent);
const wxInfos = doc => regRows(doc).map(r => r.findAll(n => hasCls(n, 'rc-wx-info'))[0].textContent);
const OLD_NAMES = /旧人名|旧城|雪|-9/;
function regionSetup(today, { months = {}, settings = {}, preview } = {}) {
    const t = calSetup(months, { story: today.date, today, settings });
    t.api.setWeatherPerson = async (id, patch) => { t.api.calls.push(['setWeatherPerson', id, structuredClone(patch)]); };
    t.api.unlockWeatherPerson = async (id, field) => { t.api.calls.push(['unlockWeatherPerson', id, field]); };
    if (preview) {
        const view = t.api.getPromptView;
        t.api.getPromptView = (kind, mode) => (kind === 'weather' ? { template: '{内容}', defaultTemplate: '{内容}', actual: mode === 'notice' ? preview : '', example: '' } : view(kind, mode));
        const get = t.api.getState;
        t.api.getState = () => { const s = get(); return { ...s, preview: [s.preview, preview].join('\n') }; };
        t.ui.refresh();
    }
    return t;
}

test('regions: unknown region shows one 当前场景 row with the full line and 校正; no person names', async () => {
    const t = regionSetup(regionDay('2025-06-15', [SCENE()]));
    t.ui.open('calendar');
    assert.deepEqual(wxNames(t.doc), ['当前场景']);
    assert.equal(wxInfos(t.doc)[0], '晴 室外 15°今日10~18°');
    assert.ok(byAria(overlays(t.doc)[0], '校正当前场景'));
    assert.doesNotMatch(weatherShown(t.doc).textContent, OLD_NAMES, 'legacy people never shown');
    assert.deepEqual(wxBarTexts(t.form), ['晴 · 室外 15°'], 'bar: no region name for the unknown scene');
    t.ui.destroy();
    // 一个地区都没有：仍留“当前场景”可校正，写入 region:scene
    const e = regionSetup({ date: '2025-06-15', time: null, regions: [] });
    e.ui.open('calendar');
    assert.deepEqual(wxNames(e.doc), ['当前场景']);
    assert.match(weatherShown(e.doc).textContent, /还没识别到/);
    byAria(overlays(e.doc)[0], '校正当前场景').dispatch('click');
    const reg = overlays(e.doc)[0].findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '地区')[0];
    reg.value = '上海'; reg.dispatch('input');
    byText(overlays(e.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0], '保存').dispatch('click');
    await tick(); await tick();
    const last = e.api.calls.filter(c => c[0] === 'setWeatherPerson').at(-1);
    assert.equal(last[1], 'region:scene', 'written to the current-scene id');
    assert.equal(last[2].region, '上海');
    e.ui.destroy();
});

test('regions: calendar and preview keep just the current scene of an old multi-row snapshot', () => {
    const one = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { place: '公寓' })]), { settings: { weatherPlace: true } });
    one.ui.open('calendar');
    assert.deepEqual(wxNames(one.doc), ['北京']);
    assert.deepEqual(wxBarTexts(one.form), ['晴 · 室外 15°']);
    one.ui.destroy();
    const two = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京'), R('region:b2', '上海')]),
        { preview: '北京：晴，室外15℃。' });
    two.form.findAll(n => n.attributes['data-rc-focus'] === 'weather')[0].dispatch('click');
    assert.deepEqual(wxNames(two.doc), ['北京'], 'only the first row even when the weather matches');
    assert.deepEqual(wxInfos(two.doc), ['晴 室外 15°今日10~18°']);
    assert.ok(byAria(overlays(two.doc)[0], '校正北京'));
    assert.equal(byAria(overlays(two.doc)[0], '校正上海'), undefined);
    assert.deepEqual(wxBarTexts(two.form), ['晴 · 室外 15°'], 'bar shows the current weather without the city');
    two.ui.open('settings');
    assert.deepEqual(profileText(overlays(two.doc)[0], 'weather'), ['晴 室外 15°'], 'send preview has no region name');
    assert.doesNotMatch(profileOf(overlays(two.doc)[0], 'weather').textContent, /北京|上海|旧人名|旧城/);
    two.ui.destroy();
});

test('regions: story card shares the bar reading and link without any city or place', () => {
    const { doc, form, api, ui } = setupCard(s => { s.weather = regionDay('2025-03-10', [
        R('region:a1', '北京', { place: '公寓', indoorTemperature: 22 }), R('region:b2', '上海', { weather: '雪' }),
    ]); });
    const storyWeather = () => scCards(doc)[0].findAll(n => n.attributes['data-rc-focus'] === 'weather');
    assert.deepEqual(storyWeather().map(n => n.textContent), ['晴 · 室内 22°　室外 15°']);
    assert.deepEqual(wxBarTexts(form), ['晴 · 室内 22°　室外 15°']);
    storyWeather()[0].dispatch('click');
    assert.deepEqual(wxNames(doc), ['北京'], 'the link still opens calendar weather with its city');
    api.raw.settings.weatherEnabled = false; ui.refresh();
    assert.deepEqual(storyWeather(), []);
    assert.deepEqual(wxBarTexts(form), []);
    ui.destroy();
});

test('regions: 校正 targets the region id; a renamed region gets a new id and the old editor never writes to it', async () => {
    const t = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { weather: '小雨' }), R('region:b2', '上海')]));
    t.ui.open('calendar');
    byAria(overlays(t.doc)[0], '校正北京').dispatch('click');
    const edit = () => overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(edit().attributes['data-region'], 'region:a1');
    assert.equal(edit().attributes['aria-label'], '校正北京的天候');
    const wx = edit().findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '天气')[0];
    assert.equal(wx.value, '小雨', 'own values of the current scene');
    wx.value = '阴'; wx.dispatch('input');
    byText(edit(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'setWeatherPerson'), [['setWeatherPerson', 'region:a1', { weather: '阴' }]]);
    // 当前场景换了 id；即使旧 id 还在第二行，草稿也要收起，之后只按第一行写。
    byAria(overlays(t.doc)[0], '校正北京').dispatch('click');
    assert.ok(edit());
    t.api.raw.weather = regionDay('2025-06-15', [R('region:c3', '广州'), R('region:a1', '北京', { weather: '阴' })]);
    t.ui.refresh();
    assert.equal(edit(), undefined, 'stale editor for the old id closed');
    assert.deepEqual(wxNames(t.doc), ['广州']);
    byAria(overlays(t.doc)[0], '校正广州').dispatch('click');
    const w2 = edit().findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '天气')[0];
    w2.value = '多云'; w2.dispatch('input');
    byText(edit(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'setWeatherPerson'), [
        ['setWeatherPerson', 'region:a1', { weather: '阴' }], ['setWeatherPerson', 'region:c3', { weather: '多云' }],
    ], 'no later write to the old or secondary id');
    t.ui.destroy();
});

test('regions: old region switch no longer hides real region; places stay hidden, correction and climate remain editable', () => {
    const day = regionDay('2025-06-15', [R('region:a1', '北京', { place: '公寓' }), R('region:b2', '上海', { place: '咖啡馆' })]);
    const t = regionSetup(day, { settings: { weatherRegion: false, weatherPlace: false }, preview: '当前场景：晴，室外15℃。' });
    t.ui.open('calendar');
    assert.deepEqual(wxNames(t.doc), ['北京'], 'panel keeps the real current region');
    assert.doesNotMatch(weatherShown(t.doc).textContent, /上海|公寓|咖啡馆/);
    assert.deepEqual(wxBarTexts(t.form), ['晴 · 室外 15°']);
    byAria(overlays(t.doc)[0], '校正北京').dispatch('click');
    const edit = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(byAria(edit, '地区').value, '北京');
    assert.equal(byAria(edit, '场所'), undefined, 'place stays hidden');
    assert.equal(byAria(edit, '房间'), undefined, 'room stays hidden');
    assert.ok(byAria(edit, '气候'), 'climate still editable');
    t.ui.open('settings');
    assert.doesNotMatch(profileOf(overlays(t.doc)[0], 'weather').textContent, /北京|上海|公寓|咖啡馆/);
    assert.deepEqual(profileText(overlays(t.doc)[0], 'weather'), ['晴 室外 15°'], 'send preview has no region name');
    t.ui.destroy();
    // 场所已撤掉：旧数据里的场所不论旧开关如何都不显示、不可编辑；地区仍保留在面板并可校正
    const p = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { place: '公寓', room: '卧室' })]), { settings: { weatherRegion: false, weatherPlace: true } });
    p.ui.open('calendar');
    assert.deepEqual(wxNames(p.doc), ['北京']);
    assert.doesNotMatch(weatherShown(p.doc).textContent, /公寓|卧室|场所|房间/);
    byAria(overlays(p.doc)[0], '校正北京').dispatch('click');
    const ed2 = overlays(p.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(byAria(ed2, '地区').value, '北京');
    assert.equal(byAria(ed2, '场所'), undefined, 'no place input');
    assert.equal(byAria(ed2, '房间'), undefined, 'no room input');
    assert.deepEqual(wxBarTexts(p.form), ['晴 · 室外 15°'], 'bar never uses the place');
    p.ui.destroy();
});

test('regions: indoor/outdoor stay labelled, today range gets its own line, and the bar uses the same wording', async () => {
    const day = regionDay('2025-06-15', [R('region:a1', '北京', { indoorTemperature: 22, temperature: 14, locks: { indoorTemperature: true } })]);
    const t = regionSetup(day, { preview: '北京，晴，室内22℃，室外14℃。' });
    t.api.raw.settings.weatherIndoor = true; t.ui.refresh();
    t.ui.open('calendar');
    assert.equal(wxInfos(t.doc)[0], '晴 室内 22°　室外 14°今日10~18°');
    const regionRow = regRows(t.doc)[0];
    assert.equal(regionRow.findAll(n => hasCls(n, 'rc-wx-sky'))[0].textContent, '晴 室内 22°　室外 14°');
    assert.equal(regionRow.findAll(n => hasCls(n, 'rc-wx-today'))[0].textContent, '今日10~18°', 'today range is a separate second line');
    assert.deepEqual(wxBarTexts(t.form), ['晴 · 室内 22°　室外 14°'], 'bar uses the same complete labels without the city');
    byAria(overlays(t.doc)[0], '校正北京').dispatch('click');
    const ed = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    const row = ed.findAll(n => hasCls(n, 'rc-wx-temps'))[0];
    assert.ok(row && row.contains(byAria(ed, '室内°C')) && row.contains(byAria(ed, '室外°C')), 'both readings in one row');
    assert.equal(byAria(ed, '室内°C').value, '22');
    assert.equal(byAria(ed, '室外°C').value, '14');
    assert.deepEqual(row.findAll(n => hasCls(n, 'rc-lock')).map(n => n.attributes['data-lock']), ['indoorTemperature'], 'each lock stays with its own reading');
    pick(byAria(ed, '室外°C'), '9', 'input');
    byText(ed, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'setWeatherPerson').at(-1), ['setWeatherPerson', 'region:a1', { temperature: 9 }], 'outdoor edit never rewrites the locked indoor value');
    t.ui.open('settings');
    assert.deepEqual(profileText(overlays(t.doc)[0], 'weather'), ['晴 室内 22°　室外 14°']);
    t.ui.destroy();
    // 缺室内：只写室外，不补造；只有室内：只写室内
    const o = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { temperature: 14, temperatureMin: null, temperatureMax: null })]));
    o.ui.open('calendar');
    assert.equal(wxInfos(o.doc)[0], '晴 室外 14°');
    assert.deepEqual(wxBarTexts(o.form), ['晴 · 室外 14°']);
    o.ui.destroy();
    const i = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { indoorTemperature: 22, temperature: 14, temperatureMin: null, temperatureMax: null })]), { settings: { weatherTemperature: false } });
    i.ui.open('calendar');
    assert.equal(wxInfos(i.doc)[0], '晴 室内 22°');
    assert.deepEqual(wxBarTexts(i.form), ['晴 · 室内 22°'], 'outdoor off: the outdoor value never leaks');
    i.ui.destroy();
    // 温度总开关关闭：两项都不显示，天气与地区照常；校正里也没有温度输入
    const m = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { indoorTemperature: 22, temperature: 14 })]), { settings: { weatherTempEnabled: false }, preview: '北京，晴。' });
    m.ui.open('calendar');
    assert.equal(wxInfos(m.doc)[0], '晴');
    assert.deepEqual(wxBarTexts(m.form), ['晴']);
    byAria(overlays(m.doc)[0], '校正北京').dispatch('click');
    const ed2 = overlays(m.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.equal(byAria(ed2, '室内°C'), undefined); assert.equal(byAria(ed2, '室外°C'), undefined);
    assert.ok(byAria(ed2, '天气') && byAria(ed2, '地区'), 'weather and region still editable');
    m.ui.open('settings');
    assert.deepEqual(profileText(overlays(m.doc)[0], 'weather'), ['晴']);
    m.ui.destroy();
    // 天气按预报写法简写，校正框保留原值
    const w = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { weather: '晴朗', temperature: 14, temperatureMin: 6, temperatureMax: 20 })]));
    w.ui.open('calendar');
    assert.equal(wxInfos(w.doc)[0], '晴 室外 14°今日6~20°');
    byAria(overlays(w.doc)[0], '校正北京').dispatch('click');
    assert.equal(byAria(overlays(w.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0], '天气').value, '晴朗');
    w.ui.destroy();
});

test('regions: calendar icon, details and day editor all use the selected date’s first row', async () => {
    const months = { '2025-06': {
        '2025-06-12': regionDay('2025-06-12', [R('region:a1', '北京', { weather: '小雨' }), R('region:b2', '上海', { weather: '雪' })]),
        '2025-06-15': regionDay('2025-06-15', [R('region:c3', '广州', { weather: null }), R('region:b2', '上海', { weather: '雪', dayOverride: true })]),
    } };
    const today = regionDay('2025-06-15', [R('region:c3', '广州')]);
    const t = regionSetup(today, { months });
    t.ui.open('calendar');
    assert.equal(cellOf(t.doc, '2025-06-15').attributes.title, '晴', 'a secondary override does not block the current weather');
    const c12 = cellOf(t.doc, '2025-06-12');
    assert.equal(c12.findAll(n => hasCls(n, 'rc-wx-ico')).length, 1, 'one icon, not stacked');
    assert.equal(wxIco(c12).attributes['data-wx'], 'rain', 'first row');
    assert.equal(c12.attributes.title, '小雨');
    c12.dispatch('click');
    assert.deepEqual(wxNames(t.doc), ['北京'], 'the selected day keeps its own first row');
    assert.deepEqual(wxInfos(t.doc), ['小雨 室外 15°当天10~18°']);
    assert.equal(byAria(overlays(t.doc)[0], '校正北京'), undefined, 'history rows are read-only; use the day editor');
    byAria(overlays(t.doc)[0], '改这天天气').dispatch('click');
    const box = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-day'))[0];
    assert.equal(box.findAll(n => n.tagName === 'B')[0].textContent, '北京');
    assert.equal(byAria(box, '改哪个地区的天气'), undefined);
    assert.doesNotMatch(box.textContent, /旧人名|旧城|-9|上海|广州/);
    assert.ok(box.findAll(n => n.tagName === 'INPUT').every(i => !String(i.value || '').includes('雪')), 'no other-city snow value borrowed into inputs');
    const wx = byAria(box, '天气');
    assert.equal(wx.value, '小雨');
    assert.equal(byAria(box, '室外°C').value, '15');
    wx.value = '晴'; wx.dispatch('input');
    byText(box, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'setWeatherDay'), [['setWeatherDay', 'region:a1', '2025-06-12', { weather: '晴' }]]);
    t.ui.destroy();
});

test('weather template: the full default fits the taller editor and its wording can be edited, removed and restored', async () => {
    const { DEFAULT_WEATHER_TEMPLATE, getWeatherPromptView } = await import('../weather-context.js');
    const { doc, api, ui } = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京')]));
    const getView = api.getPromptView;
    api.getPromptView = (kind, mode) => kind === 'weather' ? getWeatherPromptView(api.raw, mode) : getView(kind, mode);
    ui.open('calendar');
    const tell = wxSettings(doc).findAll(n => n.attributes['data-tell'] === 'tell:weather')[0];
    tell.open = true; tell.dispatch('toggle');
    const box = () => promptBox(doc, 'weather:');
    const area = () => tplArea(box())[0];
    assert.ok(tell.contains(area()), 'editable in the existing 告诉角色天候 row');
    assert.equal(area().getAttribute('rows'), '5');
    assert.equal(area().value, DEFAULT_WEATHER_TEMPLATE);
    assert.match(area().value, /同城.*室温.*异地时/);
    assert.equal(tplArea(promptBox(doc, 'date:'))[0].getAttribute('rows'), '4', 'the date template has the long-text fallback height');
    assert.equal(tplArea(promptBox(doc, 'anniversaries:'))[0].getAttribute('rows'), '4', 'the anniversary template has the long-text fallback height');
    const save = async text => {
        typeTpl(box(), text);
        byText(box(), '保存模板').dispatch('click');
        await tick(); await tick();
        assert.deepEqual(api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { weatherTemplate: text }]);
        assert.equal(area().value, text);
    };
    const edited = '当前天候：{内容}。\n同城只共用室外天气。';
    await save(edited);
    assert.match(getWeatherPromptView(api.raw, 'notice').actual, /同城只共用室外天气/);
    await save('当前天候：{内容}。');
    assert.doesNotMatch(getWeatherPromptView(api.raw, 'notice').actual, /同城|异地时/, 'deleting the wording does not leave it appended');
    byText(box(), '恢复默认模板').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { weatherTemplate: '' }]);
    assert.equal(area().value, DEFAULT_WEATHER_TEMPLATE);
    ui.open('cycle');
    assert.equal(tplArea(promptBox(doc, 'cycle:'))[0].getAttribute('rows'), '4', 'the cycle template has the long-text fallback height');
    ui.destroy();
});

// ---------- 会发给角色：只列当前场景 ----------
test('regions preview: only the current scene weather is sent, without region names or extra-scenes note', () => {
    const day = regionDay('2025-06-15', [R('region:a1', '北京', { place: '公寓' }), R('region:b2', '上海', { weather: '小雨', temperature: 20 }), R('region:c3', '广州', { weather: '多云', temperature: 17 })]);
    const t = regionSetup(day, { settings: { weatherRegion: false, weatherPlace: false }, preview: '当前场景：晴，室外15℃。' });
    t.ui.open('calendar');
    assert.deepEqual(wxNames(t.doc), ['北京'], 'panel keeps the real current region even with old hidden switch');
    assert.doesNotMatch(weatherShown(t.doc).textContent, /上海|广州|公寓/);
    t.ui.open('settings');
    const ov = overlays(t.doc)[0];
    assert.deepEqual(profileText(ov, 'weather'), ['晴 室外 15°'], 'only the current scene weather, as sent');
    assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /北京|上海|广州|公寓|小雨|多云|另 \d+ 处/, 'no region names, unsent rows or note');
    t.ui.destroy();
});

test('regions preview: an unnamed first row stays unnamed, and turning off sending removes the weather preview', () => {
    const t = regionSetup(regionDay('2025-06-15', [R('region:x1', ''), R('region:b2', '上海', { weather: '雪' })]),
        { preview: '当前场景：晴，室外15℃。' });
    t.ui.open('settings');
    assert.deepEqual(profileText(overlays(t.doc)[0], 'weather'), ['晴 室外 15°']);
    t.api.raw.settings.weatherInject = false; t.ui.refresh();
    assert.equal(profileOf(overlays(t.doc)[0], 'weather'), undefined);
    t.ui.destroy();
});

test('0.1.45-beta.2 weather panel: region switch absent for true/false/missing, panel correction/unlock stays, no city in bar/preview, temp master keeps children', async () => {
    for (const weatherRegion of [true, false, undefined]) {
        const settings = { onboardingDone: true, weatherPlace: false, weatherTemperature: true, weatherIndoor: true, weatherTempEnabled: true };
        if (weatherRegion !== undefined) settings.weatherRegion = weatherRegion;
        const day = regionDay('2025-06-15', [R('region:a1', '北京', { weather: '晴', temperature: 15, indoorTemperature: 22 })]);
        const t = regionSetup(day, { settings, preview: '当前场景：晴，室内22℃ 室外15℃。' });
        t.ui.open('calendar');
        const card = wxSettings(t.doc);
        assert.deepEqual(card.findAll(n => hasCls(n, 'rc-wx-toggles'))[0].findAll(n => hasCls(n, 'rc-switch-text')).map(n => n.textContent), ['天气']);
        assert.equal(card.findAll(n => n.attributes['data-k'] === 'weatherRegion').length, 0);
        assert.equal(card.findAll(n => hasCls(n, 'rc-switch')).some(n => n.textContent.trim() === '地区'), false);
        assert.deepEqual(wxNames(t.doc), ['北京']);
        assert.ok(byAria(overlays(t.doc)[0], '校正北京'));
        assert.deepEqual(wxBarTexts(t.form), ['晴 · 室内 22°　室外 15°']);
        assert.doesNotMatch(t.form.children[0].textContent, /北京/);
        t.ui.open('settings');
        const ov = overlays(t.doc)[0];
        assert.deepEqual(profileText(ov, 'weather'), ['晴 室内 22°　室外 15°']);
        assert.doesNotMatch(ov.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent, /北京/);
        t.ui.destroy();
    }
    const locked = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { weather: '小雨', temperature: 15, locks: { location: true } })]), { settings: { onboardingDone: true, weatherRegion: false, weatherPlace: false } });
    locked.ui.open('calendar');
    byAria(overlays(locked.doc)[0], '校正北京').dispatch('click');
    let ed = overlays(locked.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    const lock = ed.findAll(n => n.attributes['data-lock'] === 'location')[0];
    assert.ok(lock, 'region lock stays available with old hidden switch');
    lock.dispatch('click');
    await tick(); await tick();
    assert.deepEqual(locked.api.calls.filter(c => c[0] === 'unlockWeatherPerson').at(-1), ['unlockWeatherPerson', 'region:a1', 'location']);
    byAria(overlays(locked.doc)[0], '校正北京').dispatch('click');
    ed = overlays(locked.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    const regionInput = byAria(ed, '地区');
    assert.equal(regionInput.value, '北京');
    regionInput.value = '上海'; regionInput.dispatch('input');
    byText(ed, '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(locked.api.calls.filter(c => c[0] === 'setWeatherPerson').at(-1), ['setWeatherPerson', 'region:a1', { region: '上海' }]);
    locked.ui.destroy();
    const master = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { weather: '晴', temperature: 15, indoorTemperature: 22 })]),
        { settings: { onboardingDone: true, weatherRegion: false, weatherPlace: false, weatherTemperature: true, weatherIndoor: false, weatherTempEnabled: true } });
    master.ui.open('calendar');
    let temp = labelInput(wxSettings(master.doc), '温度');
    assert.equal(temp.checked, true);
    temp.checked = false; temp.dispatch('change');
    await tick(); await tick();
    assert.deepEqual(master.api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { weatherTempEnabled: false }]);
    assert.equal(labelInput(wxSettings(master.doc), '室外温度').checked, true);
    assert.equal(labelInput(wxSettings(master.doc), '室内温度').checked, false);
    temp = labelInput(wxSettings(master.doc), '温度');
    temp.checked = true; temp.dispatch('change');
    await tick(); await tick();
    assert.deepEqual(master.api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { weatherTempEnabled: true }]);
    assert.equal(labelInput(wxSettings(master.doc), '室外温度').checked, true);
    assert.equal(labelInput(wxSettings(master.doc), '室内温度').checked, false);
    master.ui.destroy();
    const named = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京', { weather: null, temperature: null, temperatureMin: null, temperatureMax: null, indoorTemperature: null })]),
        { settings: { onboardingDone: true, weatherRegion: false, weatherPlace: false } });
    named.ui.open('calendar');
    assert.deepEqual(wxNames(named.doc), ['北京']);
    assert.deepEqual(wxBarTexts(named.form), [], 'no empty reading in bar');
    assert.doesNotMatch(regRows(named.doc)[0].textContent, /°|晴|，|·/, 'no empty weather or degree separators');
    named.ui.open('settings');
    const send = overlays(named.doc)[0].findAll(n => hasCls(n, 'rc-sendview'))[0]?.textContent || '';
    assert.doesNotMatch(send, /°|晴|undefined|NaN|北京/);
    named.ui.destroy();
});

// ---------- 0.1.33：设置页不再放“周期 / 校正天候”直达按钮 ----------
test('0.1.33 settings has no shortcut buttons and no back link', () => {
    const t = regionSetup(regionDay('2025-06-15', [R('region:a1', '北京')]));
    t.ui.open('settings');
    const ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-shortcuts') || n.attributes['data-go']).length, 0);
    assert.equal(byAria(ov, '返回设置'), undefined);
    t.ui.destroy();
});

// ---------- 0.1.27：开场未写明日子不露出戏标签；更新日志随插件内置 ----------
test('0.1.27 an opening without a written day reads like the story: no 推算 or internal year in the bar, calendar and weather head', () => {
    const t = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2000-05-12'; s.dateEstimated = true; s.dateYearKnown = false; s.storyDatePrecision = 'exact'; s.storyDateLabel = '暮春·5月12日'; s.dateMode = 'auto'; s.dateSource = 'auto'; });
    const barText = t.form.children[0].textContent;
    assert.match(barText, /暮春·5月12日/);
    assert.doesNotMatch(barText, /推算|自动补全|模拟|2000|周[一二三四五六日]/, 'estimated date shows no virtual year or weekday');
    t.ui.open('calendar');
    const ov = overlays(t.doc)[0];
    assert.doesNotMatch(ov.textContent, /推算|自动补全|模拟|2000/);
    assert.match(ov.textContent, /暮春·5月12日/);
    assert.doesNotMatch(ov.textContent, /日期还未完全确定|开场没写明日子/, 'an exact month/day with a hidden year is not presented as uncertain');
    assert.ok(ov.findAll(n => n.tagName === 'B' && n.textContent === '5月').length, 'month header without a marker');
    t.ui.destroy();
    const monthOnly = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2000-05-12'; s.dateEstimated = true; s.dateYearKnown = false; s.storyDatePrecision = 'month'; s.storyDateLabel = '暮春·5月12日'; s.dateMode = 'auto'; });
    monthOnly.ui.open('calendar');
    assert.match(overlays(monthOnly.doc)[0].textContent, /日期还未完全确定，当前月日仅作参考/);
    monthOnly.ui.destroy();
    const era = setup(s => { s.settings.onboardingDone = true; s.storyDate = '1037-05-08'; s.dateEstimated = true; s.dateYearKnown = true; s.storyDateLabel = '乙元一〇三七年暮春·五月8日'; });
    assert.match(era.form.children[0].textContent, /暮春·五月8日/);
    assert.doesNotMatch(era.form.children[0].textContent, /推算|乙元/, 'bar stays compact: no era year');
    era.ui.destroy();
});

test('0.1.27 settings: 更新日志 is a folded row at the bottom, offline, newest first, plain words only', async () => {
    const { CHANGELOG } = await import('../ui.js');
    assert.deepEqual(CHANGELOG.map(x => x[0]), ['0.1.51-beta.5', '0.1.51-beta.4', '0.1.51-beta.3', '0.1.51-beta.2', '0.1.51-beta.1', '0.1.50', '0.1.49', '0.1.48', '0.1.47', '0.1.46', '0.1.45', '0.1.44', '0.1.43', '0.1.42', '0.1.41', '0.1.40', '0.1.39', '0.1.38', '0.1.37', '0.1.36', '0.1.35', '0.1.34', '0.1.33', '0.1.32', '0.1.31', '0.1.30', '0.1.29', '0.1.28', '0.1.27', '0.1.26', '0.1.25']);
    const all = CHANGELOG.flatMap(x => x[1]).join('');
    // 不含私人信息或技术细节：路径、邮箱、网址、账号句柄、模型名
    assert.doesNotMatch(all, /[A-Za-z]:[\\/]|\/(?:home|Users)\/|@[\w-]+\.\w|https?:\/\/|\bwww\.|@\w{2,}|Claude|GPT|聊天记录/);
    // 只写功能：不带状态栏原样条目或剧情里的天气猜测原句
    assert.doesNotMatch(all, /失控｜|待办｜…|说不定会下雨/);
    const t = setup(s => { s.settings.onboardingDone = true; });
    t.ui.open('settings');
    let ov = overlays(t.doc)[0];
    const fold = ov.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-changelog'))[0];
    assert.ok(fold, 'folded row');
    const folds = ov.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-fold'));
    assert.equal(folds.at(-1), fold, 'last fold on the settings page');
    assert.equal(fold.findAll(n => hasCls(n, 'rc-log')).length, 0, 'closed by default');
    const summary = fold.children.find(n => n.tagName === 'SUMMARY');
    const currentVersion = summary.findAll(n => hasCls(n, 'rc-current-version'))[0];
    assert.equal(currentVersion.textContent, `v${CHANGELOG[0][0]}`, 'collapsed row derives the visible version from the newest changelog entry');
    assert.equal(summary.textContent, `更新日志v${CHANGELOG[0][0]}`, 'the whole summary row remains the disclosure control');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-title'))[0].textContent, '潮汐月信', 'plugin title has no version');
    fold.open = true; fold.dispatch('toggle');
    ov = overlays(t.doc)[0];
    const [beta55, beta54, beta53, beta52, beta51, stable50, newestLog, betaLog, newLog, stableLog, currentLog, previous, latest, release, ...logs] = ov.findAll(n => hasCls(n, 'rc-log'));
    assert.equal(beta55.attributes['data-version'], '0.1.51-beta.5');
    assert.deepEqual(beta55.findAll(n => n.tagName === 'LI').map(n => n.textContent), [
        '日历、周期和设置的同级文字一起跟随酒馆字号，保留标题、正文和小提示的区别。',
        '对齐周期页的验孕、亲密记录和察觉天数，调整天气编辑框里的字号和间距，单日天气说明移到地点旁。',
    ]);
    assert.equal(beta54.attributes['data-version'], '0.1.51-beta.4');
    assert.deepEqual(beta54.findAll(n => n.tagName === 'LI').map(n => n.textContent), [
        '点选日历上的日期时，面板会按需滑到当天的天气。「改当天」移到天候旁，已确定的自动日期不再重复显示。',
        '细栏改回小圆角，统一周期页字号，缩小三处天数框。周期模式说明直接显示，窄屏大字下也能看清「最早察觉」和亲密记录摘要。',
        '关闭纪念日后不再自动读取生日。切换聊天或手填生日后，先前的识别结果不会覆盖新设置。',
        '改善世界书里的生日归属判断，修复超长人设的生日读取可能一直显示加载中的问题。',
    ]);
    assert.equal(beta53.attributes['data-version'], '0.1.51-beta.3');
    assert.deepEqual(beta53.findAll(n => n.tagName === 'LI').map(n => n.textContent), [
        '面板、细栏与状态栏恢复原来的大小和字号，设置页保持原样。',
        '「谁先发现」收为自己、角色和自定义三项，自定义可直接写朋友、意外或其他发现方式，说明收进 ⓘ。',
        '智能识别下「今天」的生日与纪念日更不易漏记，配角生日不混入，生日里的月日不再带偏剧情日期。',
        '角色卡生日支持读取世界书里的生日条目；已下线的「等剧情揭晓」旧值不再挡住老存档线索。',
    ]);
    assert.equal(beta52.attributes['data-version'], '0.1.51-beta.2');
    assert.deepEqual(beta52.findAll(n => n.tagName === 'LI').map(n => n.textContent), [
        '开启智能识别时，角色卡和人设生日由所选模型读取，资料不变不重复发送；没读到可用小铅笔手填或智能重读，本地生日也支持资料代码块。',
        '对齐记忆插件正文结束时间标签，剧情日期与天气同步更新；开启智能识别后本地不篡改模型判断，识别请求不再改动全局连接参数。',
        '周期阶段补充周期第几天、本次经期结束天数和距下一阶段天数，减少把卵泡期误写成刚过月经。',
        '界面统一字级和小图标：修改与校正改用小铅笔，编辑与模板保存按钮固定在可见处，列表内滚底栏不动，说明收进 ⓘ，去掉「等剧情揭晓」开关（旧设置仍兼容）。',
    ]);
    assert.equal(beta51.attributes['data-version'], '0.1.51-beta.1');
    assert.deepEqual(beta51.findAll(n => n.tagName === 'LI').map(n => n.textContent), [
        '编辑生日时，标题和关闭键留在原位。',
        '日历只保留亲密记录，判定详情在周期页查看。',
        '补全城市后，自动估温按当地气候计算。',
    ]);
    for (const internal of ['scrollIntoView', 'overflow', 'pregnancyDayBlock', 'DOM', 'rc-body', 'CSS']) assert.equal(beta51.textContent.includes(internal), false, internal);
    assert.equal(stable50.attributes['data-version'], '0.1.50');
    for (const change of ['思考', '默认高', '关闭可能降低识别准确率', '阶段名称', 'ⓘ']) assert.ok(stable50.textContent.includes(change), change);
    for (const internal of ['reasoning_effort', 'custom_include_body', '16384', 'JSON', '自动输出上限', '预算']) assert.equal(stable50.textContent.includes(internal), false, internal);
    assert.match(stable50.textContent, /发现新版本.*管理扩展.*不会自动安装/);
    for (const change of ['Flash', '跟随', '高', '低', '关闭', '兼容的 Flash 默认高', '已选过的档位不变', '1991.10.11', '两条滚动条', '出生', '出生年月', '表格', '引号', '家人', '识别参数', 'ⓘ']) assert.ok(stable50.textContent.includes(change), change);
    for (const internal of ['reasoning_effort', 'custom_include_body', 'generateRaw', 'JSON', '16384', 'popup-content', 'slot']) assert.equal(stable50.textContent.includes(internal), false, internal);
    assert.doesNotMatch(stable50.textContent, /第三方连接默认跟随|更清爽|不会再误读|一定|保证|只保留一条/, 'no marketing tail, no absolute promises');
    assert.equal(newestLog.attributes['data-version'], '0.1.49');
    assert.deepEqual(newestLog.findAll(n => n.tagName === 'LI').map(n => n.textContent), [
        '智能识别会先找出时间依据，再判断剧情过了多久。修正了跨年时从十二月三十一日走到一月一日可能退回旧年的问题。',
        '支持的连接默认使用高档思考。可在识别参数的超时旁选低档或关闭，关闭后可能降低识别准确率。',
        '开启思考时自动预留更多输出空间，可能增加等待和费用。已手填的上限继续生效。',
    ]);
    for (const internal of ['PREPASS', 'dateEvidence', 'reasoning_effort', '16384', 'JSON', 'generateRaw']) assert.equal(newestLog.textContent.includes(internal), false, internal);
    assert.equal(betaLog.attributes['data-version'], '0.1.48');
    for (const change of ['关闭纪念日功能', '选中日期', '手动', '不会自动记录', '告诉角色']) assert.ok(betaLog.textContent.includes(change), change);
    for (const change of ['过了三天', '同一次跳日', '只算一次', '月信会在角色回复前先读你的新消息', '本轮对话', '通常每轮共两次识别', '额外费用', '天候温度改为显示整数', '零下保留负号']) assert.ok(betaLog.textContent.includes(change), change);
    for (const internal of ['PREPASS', 'advanced', 'amount', 'ISO', 'JSON', '本地正则']) assert.equal(betaLog.textContent.includes(internal), false, internal);
    assert.equal(newLog.attributes['data-version'], '0.1.47');
    for (const change of ['思考', '输出达到上限', '过滤或拒绝', '原因不明', '4096', '手动保存', '浅色月历']) assert.ok(newLog.textContent.includes(change), change);
    assert.equal(stableLog.attributes['data-version'], '0.1.46');
    for (const change of ['小星星', '短暂', '消失', '面板底部', '当前场景', '室温', '天气', '室外温度', '补记亲密', '再次确认']) assert.ok(stableLog.textContent.includes(change), change);
    for (const change of ['月历', '日期下方', '剧情今天', '纪念日', '生日', '自定义', '其他', '选填内容', '告诉角色', '生日也告诉角色', '只在记录当天', '细栏', '引导']) assert.ok(stableLog.textContent.includes(change), change);
    for (const change of ['照常记录', '只给我看', '2 月 29 日', '重新保存', '月历下方', '默认起算日', '统一更新提示', 'TT', '另选模型', '误报', '自定义连接', '第一次见面', '第一次约会', '周年纪念']) assert.ok(stableLog.textContent.includes(change), change);
    for (const internal of ['note', 'id', 'includeBirthdays', 'remindersEnabled', '里程碑', '分稿', '旧版平铺', '不会替你开启或改动任何功能']) assert.equal(stableLog.textContent.includes(internal), false, internal);
    for (const change of ['闰日也不会提前', '每年提醒', '随时改回', '每年同一天', '不编年龄', '手动生日仍优先']) assert.ok(stableLog.textContent.includes(change), change);
    assert.doesNotMatch(stableLog.textContent, /[：；:;]/, 'release notes use plain sentences');
    assert.equal(currentLog.attributes['data-version'], '0.1.45');
    for (const change of ['智能识别', '本地识别', '二选一', '可能计费', '开场白', '角色卡', '世界书', '记忆开场地点', '关闭读取记忆', '明确日期', '不额外发请求', '不会多发一次请求', '不猜城市', '不会重抽', '真实转场', '默认起算日', '方案', '玩家输入', '角色回复', '单独判断', '今天', '不再单列地区开关', '小雪', '小雨', 'NOW', '第几版', '重新生成', '重要更新提示', '只看到一次']) assert.ok(currentLog.textContent.includes(change), change);
    assert.equal(previous.attributes['data-version'], '0.1.44');
    for (const change of ['亲密照常记录', '受孕机会', '无需额外确认', '角色最早察觉', '等剧情揭晓', '失败后自动重试', '默认 0 次']) assert.ok(previous.textContent.includes(change), change);
    assert.equal(latest.attributes['data-version'], '0.1.43');
    for (const change of ['状态栏优先', '双温', '智能漏答', '当前轮和候选页', '玩家输入', '角色回复', '实际记录', '措施', '相对日/时段', '未闭合思考', '当时来源']) assert.ok(latest.textContent.includes(change), change);
    assert.equal(release.attributes['data-version'], '0.1.42');
    for (const change of ['长聊天', '补识别当前一轮', '额外计费', '不会自动重试', '每楼只显示当前回复', '空状态栏占位符', '重复请求', '采取避孕措施']) {
        assert.ok(release.textContent.includes(change), change);
    }
    assert.deepEqual(logs.map(n => n.attributes['data-version']), CHANGELOG.slice(14).map(([version]) => version));
    assert.equal(logs[0].attributes['data-version'], '0.1.41');
    for (const change of ['生日', '不规律', '明天下雨，后天放晴', '亲密记录', '受孕日', '可能计费', '最近 10 轮', '诊断摘要', '共同叙事提示']) {
        assert.ok(logs[0].textContent.includes(change), change);
    }
    assert.match(logs[1].textContent, /对白/);
    assert.match(logs[2].textContent, /怎么算/);
    assert.match(logs[3].textContent, /避孕措施/);
    assert.match(logs[4].textContent, /副 API/);
    assert.match(logs[5].textContent, /会告诉/);
    assert.match(logs[6].textContent, /同一轮/);
    assert.match(logs[7].textContent, /有过亲密/);
    assert.match(logs[8].textContent, /验孕棒/);
    assert.match(logs[9].textContent, /我的默认/);
    assert.match(logs[10].textContent, /雨停/);
    assert.match(logs[11].textContent, /阴天的写法/);
    assert.match(logs[12].textContent, /晴雨保持稳定/);
    assert.match(logs[13].textContent, /室内外温度/);
    assert.match(logs[14].textContent, /孕几个月（几周几天）/);
    assert.equal(logs[1].attributes['data-version'], '0.1.40');
    assert.doesNotMatch(fold.textContent, /0\.1\.4[123]-beta/);
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-log-list li\s*\{([^}]*)\}/.exec(css)?.[1] || '', /overflow-wrap:\s*anywhere/, 'wraps on narrow screens');
    t.ui.destroy();
});

test('0.1.27 an opening without a year: due date and conception date show month/day only, the countdown stays; a known year is kept', () => {
    const hidden = s => { s.storyDate = '2000-03-10'; s.dateEstimated = true; s.dateYearKnown = false; s.storyDateLabel = '3月某日'; s.cycle.pregnancy.registration = { date: '2000-03-10', days: 59 }; s.cycle.pregnancy.conceivedDate = '2000-01-25'; };
    let t = pregSetup(hidden);
    t.ui.open('cycle');
    let ov = overlays(t.doc)[0];
    assert.match(sumOf(t.doc).textContent, /预产期 \d+月\d+日 · 还有\d+天/);
    assert.match(ov.textContent, /受孕 1月25日/);
    assert.doesNotMatch(ov.textContent, /2000|2001/, 'internal reference year never shown');
    t.ui.destroy();
    t = pregSetup(s => { hidden(s); s.dateYearKnown = true; s.storyDateLabel = null; });
    t.ui.open('cycle');
    ov = overlays(t.doc)[0];
    assert.match(sumOf(t.doc).textContent, /预产期 2000-\d{2}-\d{2}/, 'a known year keeps the full date');
    assert.match(ov.textContent, /受孕 2000-01-25/);
    t.ui.destroy();
});

test('0.1.27 no separate weather recognition switch anywhere: not in the daily switches nor in 校正; a legacy weatherAuto:false shows no off note', async () => {
    const t = regionSetup(regionDay('2025-06-15', []), { settings: { weatherAuto: false, weatherRegion: false, weatherCondition: false, weatherTempEnabled: false } });
    t.ui.open('calendar');
    let ov = overlays(t.doc)[0];
    assert.doesNotMatch(ov.textContent, /自动识别|跟随剧情|已关闭/);
    assert.equal(ov.findAll(n => n.attributes['data-k'] === 'weatherAuto').length, 0);
    byAria(ov, '校正当前场景').dispatch('click');
    const ed = overlays(t.doc)[0].findAll(n => hasCls(n, 'rc-wx-edit'))[0];
    assert.ok(ed, 'still correctable with every display item off');
    assert.doesNotMatch(ed.textContent, /自动识别|跟随剧情/);
    assert.equal(overlays(t.doc)[0].findAll(n => n.attributes['data-k'] === 'weatherAuto').length, 0);
    t.ui.destroy();
});

test('0.1.27 style: weather switch is single column; temperature master sits above a two-column indoor/outdoor pair', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const toggles = /\.rc-wx-show-body > \.rc-wx-toggles\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(toggles, /grid-template-columns:\s*minmax\(0, 1fr\)/);
    const group = /\.rc-wx-temp-group\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(group, /display:\s*flex/); assert.match(group, /flex-direction:\s*column/); assert.match(group, /gap:\s*2px/);
    const kids = /\.rc-wx-temp-kids\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.match(kids, /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    assert.match(kids, /border-left:/); assert.match(kids, /margin-left:/);
    assert.doesNotMatch(kids, /background|box-shadow/, 'no card inside the settings rows');
});

// ---------- 周期方案：默认 / 当前角色卡 / 管理 ----------
function setupPlan(mut) {
    const env = setup(s => {
        s.settings.onboardingDone = true; s.weatherChatKey = 'chat-1';
        s.cycleBinding = { source: 'default', schemeId: 's1', schemeName: '日常', defaultId: 's1', defaultName: '日常', cardId: null, cardName: null, cardAvailable: true };
        s.cycleSchemeAll = [{ id: 's1', name: '日常', mode: 'regular', defaults: 1, cards: 0 }, { id: 's2', name: 'ABO 卡', mode: 'abo', defaults: 0, cards: 1 }];
        s.cycleSchemes = [{ id: 's1', name: '日常' }];
        mut?.(s);
    });
    const { api } = env;
    let next = 0;
    Object.assign(api, {
        setDefaultCycleScheme: async id => { api.calls.push(['setDefaultCycleScheme', id]); api.raw.cycleBinding.defaultId = id; api.ui?.refresh?.(); },
        setCardCycleScheme: async id => { api.calls.push(['setCardCycleScheme', id]); },
        saveCycleScheme: async (...args) => { api.calls.push(['saveCycleScheme', ...args]); return 'new' + (++next); },
        applyCycleScheme: async id => { api.calls.push(['applyCycleScheme', id]); },
        removeCycleScheme: async id => { api.calls.push(['removeCycleScheme', id]); },
    });
    return env;
}
const planOf = doc => overlays(doc)[0].querySelector('rc-plan');

test('plan: one collapsed line on top of the cycle page, expands to default and this card', async () => {
    const { doc, ui, api } = setupPlan();
    ui.open('cycle');
    let plan = planOf(doc);
    assert.ok(plan, 'plan card shown');
    const cards = overlays(doc)[0].querySelector('rc-body').children.filter(n => hasCls(n, 'rc-card'));
    assert.ok(hasCls(cards[0], 'rc-cycle-mode') && cards[1] === plan, 'the mode row stays visible on top, the plan is one line under it');
    assert.match(plan.textContent, /^方案与起算日跟随默认「日常」/, 'the title says the start day lives here (0.1.46)');
    assert.equal(plan.findAll(n => hasCls(n, 'rc-plan-row')).length, 0, 'collapsed');
    plan.querySelector('rc-plan-head').dispatch('click');
    plan = planOf(doc);
    const rows = plan.findAll(n => hasCls(n, 'rc-plan-row')).map(n => n.textContent.replace(/[›‹]/g, ''));
    assert.deepEqual(rows, ['我的默认日常', '当前角色卡跟随默认']);
    assert.match(plan.textContent, /改动会同步到所有跟随默认的卡/);
    assert.ok(plan.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('同一玩家人设共享周期')).length === 1, 'sharing lives with the schemes');
    assert.equal(api.calls.length, 0, 'opening never writes');
});

test('plan: picking a scheme for this card binds it; a new card scheme is saved from the player and bound', async () => {
    const { doc, ui, api } = setupPlan();
    ui.open('cycle');
    planOf(doc).querySelector('rc-plan-head').dispatch('click');
    planOf(doc).findAll(n => n.attributes['data-pick'] === 'card')[0].dispatch('click');
    let bind = planOf(doc).querySelector('rc-bind');
    assert.ok(bind, 'picker open');
    assert.deepEqual(bind.findAll(n => hasCls(n, 'rc-bind-item')).map(n => n.textContent), ['跟随默认', '日常常规', 'ABO 卡ABO']);
    bind.findAll(n => n.attributes['data-scheme'] === 's2')[0].dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setCardCycleScheme', 's2']);
    planOf(doc).findAll(n => n.attributes['data-pick'] === 'card')[0].dispatch('click');
    bind = planOf(doc).querySelector('rc-bind');
    const name = bind.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '新方案名称')[0];
    assert.equal(name.value, '这张卡专属', 'suggested name');
    byText(bind, '存为新方案').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.slice(-2), [['saveCycleScheme', '这张卡专属', undefined, 'user'], ['setCardCycleScheme', 'new1']]);
});

test('plan: default picker can clear the default; duplicate names are refused before writing', async () => {
    const { doc, ui, api } = setupPlan();
    ui.open('cycle');
    planOf(doc).querySelector('rc-plan-head').dispatch('click');
    planOf(doc).findAll(n => n.attributes['data-pick'] === 'default')[0].dispatch('click');
    let bind = planOf(doc).querySelector('rc-bind');
    const name = bind.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '新方案名称')[0];
    assert.equal(name.value, '我的默认');
    name.value = '日常'; name.dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, 'typed scheme name counts as a draft');
    byText(bind, '存为新方案').dispatch('click');
    await tick();
    assert.equal(api.calls.length, 0);
    assert.match(overlays(doc)[0].textContent, /已有同名方案/);
    byText(planOf(doc).querySelector('rc-bind'), '不设默认').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setDefaultCycleScheme', null]);
});

test('plan: group chats follow the default; old hosts keep sharing and schemes at the bottom', () => {
    const g = setupPlan(s => { s.cycleBinding.cardAvailable = false; });
    g.ui.open('cycle');
    planOf(g.doc).querySelector('rc-plan-head').dispatch('click');
    assert.equal(planOf(g.doc).findAll(n => n.attributes['data-pick'] === 'card').length, 0);
    assert.match(planOf(g.doc).textContent, /群聊和没有角色卡的聊天跟随默认/);
    const old = setup(s => { s.settings.onboardingDone = true; });
    old.ui.open('cycle');
    assert.equal(planOf(old.doc), null);
    assert.ok(overlays(old.doc)[0].querySelector('rc-share'), 'old sharing card');
    assert.equal(overlays(old.doc)[0].findAll(n => hasCls(n, 'rc-first-start')).length, 0, 'no first-start field on old hosts');
});

test('plan: regular players have one start-day entry inside 方案; collapsed row shows 22号起算 or 自动起算 and the old month/day picker is absent', async () => {
    const { doc, ui, api } = setupPlan(s => { s.cycle.anchorDate = '2030-03-22'; s.cycle.firstStartDay = 22; s.cycle.initialAnchorDate = '2025-02-22'; });
    ui.open('cycle');
    let page = overlays(doc)[0];
    assert.match(planOf(doc).textContent, /22号起算/);
    assert.equal(page.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）').length, 0, 'collapsed 方案 does not show the start-day input');
    assert.equal(page.findAll(n => n.attributes['aria-label'] === '上次经期开始').length, 0, 'regular plan player has no separate month/day entry');
    assert.doesNotMatch(page.textContent, /上次经期开始/);
    assert.doesNotMatch(page.textContent, /默认起算日/);
    planOf(doc).querySelector('rc-plan-head').dispatch('click');
    page = overlays(doc)[0];
    const box = page.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）')[0];
    assert.equal(box.value, '22');
    assert.equal(page.findAll(n => hasCls(n, 'rc-plan-start')).length, 1, 'only one default-start field, inside the plan');
    assert.equal(page.findAll(n => n.attributes['aria-label'] === '上次经期开始').length, 0, 'still no old month/day picker when expanded');
    assert.equal(page.findAll(n => hasCls(n, 'rc-first-start-hint')).length, 0, 'no standing grey hint outside');
    const fsInfo = byAria(page, '说明：默认起算日').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent;
    assert.match(fsInfo, /按剧情今天往前最近一次起算/);
    assert.match(fsInfo, /当月没这天用月底.*留空自动/);
    assert.doesNotMatch(page.textContent, /填 22|平年|闰年|首次起点/);
    assert.equal(page.findAll(n => n.tagName === 'INPUT' && ['月', '年'].includes(n.attributes['aria-label'])).length, 0, '月份自动选择，不出现手填月份或年份');
    for (const gone of ['恢复默认', '选择旧版', '改用旧日期']) assert.equal(byText(page, gone), undefined, gone);
    box.value = ''; box.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { firstStartDay: null }]);
    assert.match(planOf(doc).textContent, /自动起算/);
    const box2 = overlays(doc)[0].findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）')[0];
    box2.value = '40'; box2.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { firstStartDay: 31 }]);
});

test('default-start days 29 to 31 show the short month-end hint and never ask for a manual month', async () => {
    for (const day of [29, 30, 31]) {
        const { doc, ui } = setupPlan(s => { s.cycle.firstStartDay = day; });
        ui.open('cycle');
        assert.match(planOf(doc).textContent, new RegExp(`${day}号起算`));
        planOf(doc).querySelector('rc-plan-head').dispatch('click');
        const page = overlays(doc)[0];
        assert.equal(page.findAll(n => hasCls(n, 'rc-first-start-hint')).length, 0, 'no standing month-end grey hint outside');
        const info = byAria(page, '说明：默认起算日').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent;
        assert.match(info, /按剧情今天往前最近一次起算/);
        assert.match(info, /当月没这天用月底/);
        assert.match(info, /之后按周期天数推算.*留空自动/);
        assert.doesNotMatch(info, /填 22|平年|闰年|手填月份/);
        assert.equal(page.findAll(n => n.tagName === 'INPUT' && ['月', '年'].includes(n.attributes['aria-label'])).length, 0, 'no manual month/year input');
        assert.equal(page.findAll(n => n.attributes['aria-label'] === '默认起算日（选填）').length, 1, 'only the day-of-month entry');
    }
    const modernNoChat = setupPlan(s => { delete s.weatherChatKey; s.cycle.firstStartDay = 22; });
    modernNoChat.ui.open('cycle');
    const page = overlays(modernNoChat.doc)[0];
    assert.equal(page.findAll(n => n.attributes['aria-label'] === '上次经期开始').length, 0, 'modern regular page hides the old month/day entry even without an open chat');
    assert.doesNotMatch(page.textContent, /上次经期开始/);
    planOf(modernNoChat.doc).querySelector('rc-plan-head').dispatch('click');
    assert.equal(planOf(modernNoChat.doc).findAll(n => n.attributes['aria-label'] === '上次经期开始').length, 0);
});

test('default-start field stays inside expanded 方案 for default, card-only and unbound plans; editing writes only firstStartDay and never rewrites a manual anchorDate', async () => {
    for (const source of ['default', 'card', 'none']) {
        const { doc, ui, api } = setupPlan(s => {
            s.cycle.anchorDate = '2025-03-01';
            s.cycle.firstStartDay = null;
            s.cycleBinding = { ...s.cycleBinding, source, cardId: source === 'card' ? 's2' : null, cardName: source === 'card' ? 'ABO 卡' : null };
        });
        ui.open('cycle');
        assert.equal(planOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）').length, 0, source + ': collapsed');
        assert.match(planOf(doc).textContent, /自动起算/, source + ': collapsed brief');
        planOf(doc).querySelector('rc-plan-head').dispatch('click');
        const box = planOf(doc).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）')[0];
        assert.ok(box, source + ': shown in expanded plan');
        assert.equal(planOf(doc).findAll(n => hasCls(n, 'rc-plan-start')).length, 1, source + ': one field');
        assert.doesNotMatch(planOf(doc).textContent, /首次起点/);
        box.value = '15'; box.dispatch('change');
        await tick();
        assert.deepEqual(api.calls.filter(c => c[0] === 'updateCycle'), [['updateCycle', { firstStartDay: 15 }]], source);
        assert.equal(api.raw.cycle.anchorDate, '2025-03-01', source + ': manual anchorDate stays');
        assert.equal(api.raw.cycle.firstStartDay, 15, source);
        assert.match(planOf(doc).textContent, /15号起算/, source + ': collapsed brief updates');
    }
    const switching = setupPlan(s => { s.cycle.anchorDate = '2025-03-01'; });
    switching.ui.open('cycle');
    planOf(switching.doc).querySelector('rc-plan-head').dispatch('click');
    planOf(switching.doc).findAll(n => n.attributes['data-pick'] === 'card')[0].dispatch('click');
    planOf(switching.doc).querySelector('rc-bind').findAll(n => n.attributes['data-scheme'] === 's2')[0].dispatch('click');
    await tick(); await tick();
    assert.deepEqual(switching.api.calls.at(-1), ['setCardCycleScheme', 's2']);
    assert.equal(switching.api.raw.cycle.anchorDate, '2025-03-01', 'switching scheme never rewrites anchorDate');
    assert.equal(switching.api.calls.some(c => c[0] === 'updateCycle'), false);
});

test('0.1.46 日历“默认起算日 ›”：一点到周期页展开方案并滚到这一项，不写任何数据、不改剧情日和档案；标题写方案与起算日', async () => {
    for (const noDate of [false, true]) {
        const { doc, ui, api } = setupPlan(s => { if (noDate) s.storyDate = null; s.cycle.firstStartDay = 22; });
        ui.open('calendar');
        const month = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-month-card'))[0];
        const link = firstStartLink(month());
        assert.ok(link && hasCls(link, 'rc-first-start-link'), (noDate ? 'no story date: ' : '') + 'quiet link inside the month card');
        assert.ok(!hasCls(link, 'rc-link'), 'no underline rc-link class');
        assert.equal(link.attributes['aria-label'], '去周期页方案里设默认起算日');
        const story = api.raw.storyDate, owner = api.raw.cycleOwner;
        ui.open('cycle'); ui.open('calendar');
        firstStartLink(month()).dispatch('click');
        const page = overlays(doc)[0];
        assert.equal(page.querySelector('rc-sheet').getAttribute('data-tab'), 'cycle');
        assert.ok(hasCls(planOf(doc), 'rc-open'), '方案 expanded');
        const target = planOf(doc).findAll(n => hasCls(n, 'rc-plan-start'))[0];
        assert.ok(target, 'the existing field is there');
        assert.equal(target.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）')[0].value, '22');
        assert.equal(doc.scrolls.filter(([node]) => node === target || hasCls(node, 'rc-plan-start')).length, 0, 'field focus only uses .rc-body, never outer scrollIntoView');
        assert.notEqual(doc.activeElement?.attributes?.['aria-label'], '默认起算日（选填）', 'no auto focus, no phone keyboard');
        assert.equal(planOf(doc).querySelector('rc-plan-k').textContent, '方案与起算日');
        assert.deepEqual(api.calls, [], 'pure navigation');
        assert.equal(api.raw.storyDate, story);
        assert.equal(api.raw.cycleOwner, owner);
        ui.refresh();
        ui.destroy();
    }
    // 正在填纪念日时链接也不消失（位置不动、日历不上移）；写脏时点链接不跳走、不丢草稿
    {
        const { doc, ui, api } = setupPlan();
        ui.open('calendar');
        const ov = () => overlays(doc)[0];
        const ann = () => annSheet(doc);
        const monthCard = () => ov().findAll(n => hasCls(n, 'rc-month-card'))[0];
        const linkBefore = firstStartLink(monthCard());
        const idxBefore = monthCard().children.indexOf(linkBefore.parentNode);
        byAria(ann(), '添加纪念日').dispatch('click');
        const name = ann().findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
        name.value = '第一次约会'; name.dispatch('input');
        const linkDuring = firstStartLink(monthCard());
        assert.ok(linkDuring, 'still rendered while an anniversary draft is open');
        assert.equal(monthCard().children.indexOf(linkDuring.parentNode), idxBefore, 'month-card position unchanged by opening an editor');
        linkDuring.dispatch('click');
        assert.equal(ov().findAll(n => hasCls(n, 'rc-sheet'))[0].getAttribute('data-tab'), 'calendar', 'dirty draft blocks navigation instead of jumping to cycle tab');
        assert.equal(ann().findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0].value, '第一次约会', 'draft untouched');
        byText(ann(), '取消').dispatch('click');
        assert.ok(firstStartLink(monthCard()), 'still present once the draft is closed');
        assert.deepEqual(api.calls, []);
        ui.destroy();
    }
    // 没有这一项时：日历不给链接，方案标题照旧
    const cases = [
        ['ABO', s => { s.settings.aboMode = true; s.cycle.kind = 'abo'; }],
        ['pregnant', s => { s.cycle.pregnancy = { enabled: true, probability: 1, conceivedDate: '2025-03-01' }; }],
        ['no chat', s => { delete s.weatherChatKey; }],
        ['cycle off', s => { s.settings.cycleEnabled = false; }],
        // 月历画的是角色的标记：不带人去改玩家的起算日（周期页编辑玩家时方案里照样有这一项）
        ['character shown', s => {
            s.settings.advancedMode = true; s.cycleOwner = 'user';
            s.cycleProfiles = { user: { available: true, name: '小满', cycle: { ...s.cycle, enabled: false } }, character: { available: true, name: '阿舟', cycle: { ...s.cycle, enabled: true } } };
        }],
    ];
    for (const [name, mut] of cases) {
        const env = setupPlan(mut);
        env.api.selectCycleOwner = async () => {}; // 双人档案需要宿主能切换编辑对象
        env.ui.refresh();
        env.ui.open('calendar');
        assert.equal(firstStartLink(overlays(env.doc)[0]), undefined, name + ': no link');
        env.ui.open('cycle');
        const plan = planOf(env.doc);
        if (plan && name !== 'character shown') assert.equal(plan.querySelector('rc-plan-k').textContent, '方案', name + ': title unchanged');
        env.ui.destroy();
    }
    // 旧宿主没有方案接口：不给链接
    const old = setup(s => { s.settings.onboardingDone = true; s.weatherChatKey = 'chat-1'; });
    old.ui.open('calendar');
    assert.equal(firstStartLink(overlays(old.doc)[0]), undefined);
    old.ui.destroy();
});

test('default-start field is absent without writes for character profile, ABO, custom, pregnant and postpartum pages', async () => {
    const cases = [
        ['character profile', env => { env.api.selectCycleOwner = async () => {}; }, s => {
            s.settings.advancedMode = true; s.cycleOwner = 'character';
            s.cycleProfiles = { user: { available: true, name: '小满', cycle: { ...s.cycle } }, character: { available: true, name: '阿舟', cycle: { ...s.cycle } } };
        }],
        ['ABO', null, s => { s.settings.aboMode = true; s.cycle.kind = 'abo'; }],
        ['custom cycle', null, s => { s.settings.advancedMode = true; s.cycle.kind = 'custom'; s.cycle.specialProfiles = { custom: { anchorDate: '2025-03-01', stages: [{ name: '一', days: 5 }] } }; }],
        ['pregnant', null, s => { s.cycle.pregnancy = { enabled: true, probability: 1, conceivedDate: '2025-03-01' }; }],
        ['postpartum', env => { const base = env.api.getState; env.api.getState = () => { const st = base(); return { ...st, cycleInfo: { ...st.cycleInfo, postpartum: true } }; }; }, s => { s.cycle.lactation = { postpartum: true }; }],
    ];
    for (const [name, apiMut, stateMut] of cases) {
        const env = setupPlan(s => { s.cycle.anchorDate = '2025-03-01'; stateMut(s); });
        apiMut?.(env);
        env.ui.open('cycle');
        planOf(env.doc).querySelector('rc-plan-head').dispatch('click');
        assert.equal(planOf(env.doc).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）').length, 0, name + ': no editable default-start field');
        assert.equal(planOf(env.doc).findAll(n => hasCls(n, 'rc-first-start')).length, 0, name);
        assert.equal(env.api.calls.filter(c => c[0] === 'updateCycle').length, 0, name + ': opening writes nothing');
        assert.equal(env.api.raw.cycle.anchorDate, '2025-03-01', name);
    }
    const dualUser = setupPlan(s => {
        s.settings.advancedMode = true; s.cycleOwner = 'user';
        s.cycleProfiles = { user: { available: true, name: '小满', cycle: { ...s.cycle } }, character: { available: true, name: '阿舟', cycle: { ...s.cycle } } };
    });
    dualUser.api.selectCycleOwner = async () => {};
    dualUser.ui.open('cycle');
    planOf(dualUser.doc).querySelector('rc-plan-head').dispatch('click');
    assert.ok(planOf(dualUser.doc).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）')[0], 'the player profile in dual mode still has the field');
});

test('onboarding uses the same single 默认起算日（选填） entry and no old 首次起点 wording; narrow layout keeps plan controls reachable', async () => {
    const ob = setupReal(s => { s.storyDate = null; }, withSetup).doc;
    assert.ok(obInput(obCard(ob), '默认起算日（选填）'));
    assert.equal(obInput(obCard(ob), '首次起点（每月几号）'), undefined);
    assert.equal(obCard(ob).findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '上次经期开始').length, 0, 'onboarding has no separate month/day entry');
    assert.doesNotMatch(obCard(ob).textContent, /首次起点/);
    const info = byAria(obCard(ob), '说明：默认起算日').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent;
    assert.match(info, /按剧情今天往前最近一次起算/);
    assert.match(info, /当月没这天用月底.*留空自动/);
    assert.doesNotMatch(info, /填 22|平年|闰年|手填月份/);
    assert.equal(obCard(ob).findAll(n => n.tagName === 'INPUT' && ['月', '年'].includes(n.attributes['aria-label'])).length, 0, 'onboarding never asks for a manual month or year');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const block = sel => new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] || '';
    assert.match(block('.rc-plan-start'), /display:\s*flex/);
    assert.match(block('.rc-plan-start'), /flex-direction:\s*column/);
    assert.match(block('.rc-anchor'), /flex-direction:\s*column/);
    assert.match(block('.rc-ymd'), /min-width:\s*0/);
    assert.match(block('.rc-root .rc-ymd > .rc-ymd-m, .rc-root .rc-ymd > .rc-ymd-d'), /min-width:\s*0/);
    assert.match(block('.rc-plan-v'), /min-width:\s*0/);
    assert.doesNotMatch(css, /\.rc-plan-start[^{]*\{[^}]*display:\s*none/);
});

test('manual period month/day picker still exists in character profile and postpartum flows and saves the nearest date', async () => {
    const char = setupPlan(s => {
        s.settings.advancedMode = true; s.cycleOwner = 'character';
        s.cycleProfiles = { user: { available: true, name: '小满', cycle: { ...s.cycle } }, character: { available: true, name: '阿舟', cycle: { ...s.cycle } } };
    });
    char.api.selectCycleOwner = async () => {};
    char.ui.open('cycle');
    let ov = overlays(char.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-first-start')).length, 0, 'character profile has no regular plan default-start input');
    assert.ok(anchorHead(ov), 'character profile keeps the manual month/day picker');
    anchorHead(ov).dispatch('click');
    ov = overlays(char.doc)[0];
    typeMd(ov, '上次经期开始', 3, 22);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.deepEqual(char.api.calls.at(-1), ['updateCycle', { anchorDate: '2024-03-22' }]);

    const pp = setupPlan(s => { s.cycle.lactation = { postpartum: true }; });
    const base = pp.api.getState;
    pp.api.getState = () => { const st = base(); return { ...st, cycleInfo: { ...st.cycleInfo, postpartum: true } }; };
    pp.ui.open('cycle');
    ov = overlays(pp.doc)[0];
    assert.ok(anchorHead(ov), 'postpartum keeps the manual month/day picker');
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '默认起算日（选填）').length, 0, 'postpartum has no regular plan default-start input');
    anchorHead(ov).dispatch('click');
    ov = overlays(pp.doc)[0];
    typeMd(ov, '上次经期开始', 3, 1);
    byText(ov.findAll(n => hasCls(n, 'rc-anchor'))[0], '保存').dispatch('click');
    await tick();
    assert.deepEqual(pp.api.calls.at(-1), ['updateCycle', { anchorDate: '2025-03-01' }]);
});

test('39-day cycle with 9-day period arithmetic stays intact for flows that keep a manual period date', () => {
    const manual = { seed: 's', enabled: true, anchorDate: '2025-03-01', length: 39, periodLength: 9, regularity: 'regular', pregnancy: { enabled: false } };
    const period = getCycleInfo(manual, '2025-03-08');
    assert.deepEqual([period.day, period.phase, period.periodStart, period.nextPeriodDate, period.daysUntilNextPeriod], [8, 'period', '2025-03-01', '2025-04-09', 32]);
    const later = getCycleInfo(manual, '2025-03-14');
    assert.deepEqual([later.day, later.phase, later.periodStart, later.ovulationDate, later.nextPeriodDate], [14, 'follicular', '2025-03-01', '2025-03-25', '2025-04-09']);
});

test('plan: delete warns when cards use the scheme and uses the full list', async () => {
    const { doc, ui, api } = setupPlan();
    ui.open('cycle');
    planOf(doc).querySelector('rc-plan-head').dispatch('click');
    const head = planOf(doc).querySelector('rc-scheme-toggle');
    head.dispatch('click');
    const item = planOf(doc).findAll(n => n.attributes['data-scheme'] === 's2' && hasCls(n, 'rc-scheme-item'))[0];
    assert.ok(item, 'scheme of another mode listed');
    assert.equal(byText(item, '套用'), undefined, 'cannot apply a scheme of another mode here');
    byText(item, '删除').dispatch('click');
    assert.match(planOf(doc).textContent, /用它的专属卡会改回跟随默认/);
    byText(planOf(doc).querySelector('rc-scheme-confirm'), '删除').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['removeCycleScheme', 's2']);
});

test('0.1.41 calendar: intimacy hearts; tap a day to 补记 (up to story today) or 删 in two taps; one folded row with only the recording switch', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, marks: true, dream: false, cardAvailable: true, days: { '2025-03-05': { count: 1, story: 1, smart: 0, manual: 0 } } }; });
    api.addIntimacy = async d => { api.calls.push(['addIntimacy', d]); api.raw.intimacy.days[d] = { count: 1, story: 0, smart: 0, manual: 1 }; ui.refresh(); return 'manual:x'; };
    api.removeIntimacy = async d => { api.calls.push(['removeIntimacy', d]); delete api.raw.intimacy.days[d]; ui.refresh(); return true; };
    api.setCardDream = async v => { api.calls.push(['setCardDream', v]); api.raw.intimacy.dream = v; ui.refresh(); };
    const settingsWrite = api.updateSettings;
    api.updateSettings = async p => { if (Object.hasOwn(p, 'intimacyMarks')) api.raw.intimacy.marks = p.intimacyMarks; if (Object.hasOwn(p, 'intimacyRecord')) api.raw.intimacy.enabled = p.intimacyRecord; return settingsWrite(p); };
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    const hearts = d => cell(d).findAll(n => hasCls(n, 'rc-heart')).length;
    assert.equal(hearts('2025-03-05'), 1);
    assert.equal(hearts('2025-03-06'), 0);
    assert.ok(ov().findAll(n => hasCls(n, 'rc-ity-legend'))[0], 'a small legend while the month has one');
    // 没记过的一天：日期与操作分行，三个操作共用一排。
    api.setWeatherDay = async () => {};
    cell('2025-03-06').dispatch('click');
    const actions = byText(ov(), '补记亲密').parentNode;
    assert.ok(hasCls(actions, 'rc-day-actions'));
    assert.deepEqual(actions.children.map(x => x.getAttribute('data-day-action')), ['event', 'ity']);
    assert.equal(actions.findAll(n => n.getAttribute?.('data-day-action') === 'weather').length, 0, 'day action row no longer holds the weather pencil');
    const dayPencils = ov().findAll(n => n.getAttribute?.('data-day-action') === 'weather');
    assert.equal(dayPencils.length, 1);
    const dayPencil = dayPencils[0];
    assert.ok(hasCls(dayPencil.parentNode, 'rc-wx-head'));
    assert.ok(dayPencil && hasCls(dayPencil, 'rc-day-wx-pencil') && /改当天/.test(dayPencil.textContent), 'weather day entry sits beside 天候 title with 改当天');
    assert.ok(!actions.contains(byText(ov(), '设为今天')));
    byText(ov(), '补记亲密').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['addIntimacy', '2025-03-06']);
    assert.equal(hearts('2025-03-06'), 1);
    // 剧情今天以后：不能补记
    cell('2025-03-12').dispatch('click');
    assert.equal(byText(ov(), '补记亲密'), undefined);
    // 记过的一天：删要点两下
    cell('2025-03-05').dispatch('click');
    byText(ov(), '删亲密').dispatch('click');
    assert.ok(!api.calls.some(c => c[0] === 'removeIntimacy'), 'first tap only asks');
    byText(ov(), '确认删亲密').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['removeIntimacy', '2025-03-05']);
    assert.equal(hearts('2025-03-05'), 0);
    // 新布局：「记录亲密」开关+ⓘ 与「本月 N 天」在「纪念日与亲密」浮层底部固定栏；梦境开关在亲密月子视图内
    const sh = openCalSheet(doc, 'ann');
    const bar = () => openCalSheet(doc, 'ann').findAll(n => hasCls(n, 'rc-ity-bar'))[0];
    assert.ok(bar() && bar().getAttribute('data-tell') === 'ity');
    assert.equal(labelInput(bar(), '记录亲密').checked, true);
    const ityInfo = byAria(bar(), '说明：亲密记录');
    assert.ok(ityInfo && ityInfo.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].hidden === true, 'ⓘ starts folded');
    assert.match(ityInfo.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent, /记录日期和措施，智能识别下关闭后不再记录亲密或自动判孕。/);
    bar().findAll(n => hasCls(n, 'rc-ity-month-btn'))[0].dispatch('click');
    const ityView = openCalSheet(doc, 'ann');
    assert.equal(ityView.findAll(n => n.tagName === 'LABEL' && /特殊场景也算亲密/.test(n.textContent)).length, 1, 'dream switch in intimacy sub-view');
    assert.equal(ityView.findAll(n => n.tagName === 'LABEL' && /在月历上标出/.test(n.textContent)).length, 0, 'no marks switch');
    ityView.findAll(n => hasCls(n, 'rc-sheet-back'))[0].dispatch('click');
    const rec = labelInput(openCalSheet(doc, 'ann'), '记录亲密'); rec.checked = false; rec.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { intimacyRecord: false }]);
    assert.equal(labelInput(openCalSheet(doc, 'ann'), '记录亲密').checked, false, 'record switch reflects off');
    closeCalSheetInTest(doc);
    assert.equal(ov().findAll(n => hasCls(n, 'rc-heart') || hasCls(n, 'rc-ity-legend')).length, 0, 'off: hearts and legend hidden');
    assert.equal(byText(ov(), '删亲密'), undefined, 'off: no day intimacy buttons');
    ui.destroy();
});
test('日历只保留逐轮亲密记录与手动补记，不再启动历史回溯', () => {
    const {doc,ui,api}=setup(s=>{s.settings.onboardingDone=true;s.intimacy={enabled:true,dream:false,cardAvailable:true,days:{}};});
    let calls=0;api.scanIntimacyHistory=()=>{calls++;};api.reviewIntimacyHistory=()=>{calls++;};
    ui.open('calendar');
    const annSh = openCalSheet(doc, 'ann');
    const section=annSh.findAll(n=>n.attributes['data-tell']==='ity')[0];
    assert.match(section.textContent,/记录亲密/);
    assert.doesNotMatch(section.textContent,/回溯识别|智能复查|同时补判|补记以前的剧情|从历史补记|智能复核疑似/);assert.equal(calls,0);
    ui.destroy();
});

test('0.1.41 calendar: a host without intimacy shows no hearts, buttons or fold', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    const ov = overlays(doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-heart')).length, 0);
    assert.equal(ov.findAll(n => n.attributes['data-tell'] === 'ity').length, 0);
    ui.destroy();
});
test('0.1.41 pregnancy archive: right after conception it names the story days a test can read, without saying 验孕棒', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2025-03-05'; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-03-01' }; });
    ui.open('cycle');
    const w = overlays(doc)[0].findAll(n => hasCls(n, 'rc-preg-when'))[0];
    assert.equal(w.textContent, '3月11日 起可测出浅两条线，3月15日 起两条线。');
    ui.destroy();
});


test('0.1.41 bar: one line when it fits, wraps to full rows when crowded; no hidden horizontal scroll; long chips break inside; buttons stay out of the way', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = sel => new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] || '';
    const chips = rule('.rc-bar-chips');
    assert.match(chips, /flex-wrap:\s*wrap/);
    assert.doesNotMatch(chips, /overflow-x:\s*auto|nowrap/, 'no horizontal scroll that hides items');
    assert.doesNotMatch(css, /\.rc-bar-chips::-webkit-scrollbar/, 'no hidden scrollbar trick');
    const chip = rule('.rc-root.rc-bar .rc-bar-chips .rc-chip');
    assert.match(chip, /white-space:\s*normal/);assert.match(chip, /overflow-wrap:\s*anywhere/);assert.match(chip, /max-width:\s*100%/);assert.match(chip, /min-width:\s*0/);
    assert.doesNotMatch(chip, /text-overflow:\s*ellipsis/);
    assert.match(chip, /border-radius:\s*6px/, 'bar chips are small rounded rectangles (~5-6px), not pills');
    assert.doesNotMatch(chip, /border-radius:\s*999px/, 'bar chips are not pills');
    assert.match(rule('.rc-root.rc-bar > .rc-icon'), /flex:\s*0 0 auto/, '⋯ and × never shrink or wrap away');
    assert.match(rule('.rc-bar'), /max-width:\s*100%/);
    assert.doesNotMatch(rule('.rc-bar'), /position:\s*(?:fixed|absolute)/, 'stays in the normal flow above the input');
    // 东西多时每一项都在细栏里
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.events.push({ id: 'b', title: '一个很长很长的纪念日名字用来测试窄屏换行', date: '2025-03-20', type: 'anniversary' }); });
    const bar = doc.body.findAll(n => hasCls(n, 'rc-bar'))[0];
    const items = bar.findAll(n => hasCls(n, 'rc-chip'));
    assert.ok(items.length >= 3);
    assert.equal(items.every(n => n.parentNode && hasCls(n.parentNode, 'rc-bar-chips')), true);
    assert.equal(bar.children.at(-1).tagName, 'BUTTON', 'the × stays the last control');
    ui.destroy();
});
test('0.1.41 calendar anniversaries: 读取角色卡生日 and 读取我的人设生日 are two switches, on by default; a derived birthday is tagged and shows month/day only', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    let ov = openCalSheet(doc, 'ann');
    assert.equal(labelInput(ov, '读取我的人设生日').checked, true);
    const sw = labelInput(ov, '读取角色卡生日');
    assert.equal(sw.checked, true);
    sw.checked = false; sw.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { cardBirthday: false }]);
    assert.equal(labelInput(overlays(doc)[0], '读取角色卡生日').checked, false, 'an explicit off shows off');
    api.raw.events.push({ id: 'card-birthday-x', title: '乙蓝生日', date: '2025-03-14', type: 'birthday', source: 'card' },
        { id: 'persona-birthday-x', title: '小甲生日', date: '2025-08-08', type: 'birthday', source: 'persona' });
    ui.refresh();
    ov = openCalSheet(doc, 'ann');
    const item = ov.findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('乙蓝生日'))[0];
    assert.ok(item);
    assert.match(item.textContent, /角色卡/);
    assert.match(item.textContent, /3月14日/);
    assert.doesNotMatch(item.textContent, /2025/, 'the derived year is not shown');
    assert.match(ov.findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('小甲生日'))[0].textContent, /我的人设.*8月8日/);
    ui.destroy();
});
test('persona birthday status opens an inline month/day override without toggling the source switch', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.personaBirthdayOverride = { scope: 'scope-a', month: null, day: null };
        s.birthdayReads = { persona: 'found' };
        s.events = [{ id: 'persona-auto', title: '生日', date: '2025-04-12', type: 'birthday', source: 'persona' }];
    });
    api.setPersonaBirthdayOverride = async (value, expectedScope) => {
        api.calls.push(['setPersonaBirthdayOverride', value, expectedScope]);
        if (expectedScope !== api.raw.personaBirthdayOverride.scope) return;
        Object.assign(api.raw.personaBirthdayOverride, value || { month: null, day: null });
        ui.refresh();
    };
    ui.open('calendar');
    let ov = openCalSheet(doc, 'ann');
    const sourceSwitch = () => labelInput(openCalSheet(doc, 'ann'), '读取我的人设生日');
    const status = text => openCalSheet(doc, 'ann').findAll(n => hasCls(n, 'rc-bday-status') && n.textContent === text)[0];
    const pPencil = () => openCalSheet(doc, 'ann').findAll(n => n.getAttribute('data-bday-pencil') === 'persona')[0];
    const edNode = () => openCalSheet(doc, 'ann').findAll(n => hasCls(n, 'rc-persona-bday-edit'))[0];
    assert.ok(status('4月12日'), 'read month-day shown without 改 suffix');
    assert.doesNotMatch(openCalSheet(doc, 'ann').findAll(n => hasCls(n, 'rc-bday-pair'))[0].textContent, /改|编辑/);
    pPencil().dispatch('click');
    assert.equal(sourceSwitch().checked, true, 'pencil click does not toggle the source');
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'));
    let editor = edNode();
    assert.ok(editor, 'editor opened');
    assert.equal(byText(editor, '清除'), undefined, 'automatic value has nothing stored to clear');
    const selectFor = label => edNode().findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(label))[0].findAll(n => n.tagName === 'SELECT')[0];
    pick(selectFor('月'), '2');
    assert.equal(ui.hasUnsavedWork(), true, 'changed birthday draft is protected');
    byText(edNode(), '取消').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'cancel discards the birthday draft');
    assert.equal(edNode(), undefined, 'editor closed by cancel');
    pPencil().dispatch('click');
    pick(selectFor('月'), '2');
    pick(edNode().findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('日'))[0].findAll(n => n.tagName === 'SELECT')[0], '29');
    byText(edNode(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setPersonaBirthdayOverride', { month: 2, day: 29 }, 'scope-a']);
    api.raw.birthdayReads.persona = 'found'; ui.refresh();
    assert.ok(status('手选2/29'), 'manual override status shown');
    pPencil().dispatch('click');
    assert.ok(byText(edNode(), '清除'), 'stored override can be cleared');
    byText(edNode(), '清除').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['setPersonaBirthdayOverride', null, 'scope-a']);
    assert.ok(status('4月12日'), 'back to auto status after clear');

    api.raw.birthdayReads.persona = 'kept'; api.raw.events = [{ id: 'manual', title: '生日', date: '2025-06-18', type: 'birthday', source: 'manual' }]; ui.refresh();
    assert.ok(status('已有记录'), 'host-kept manual record is reported honestly');
    api.raw.birthdayReads.persona = 'deleted'; ui.refresh();
    assert.ok(status('已删除'), 'host-deleted state is shown');
    pPencil().dispatch('click');
    assert.ok(byText(edNode(), '保存'), 'a deleted persona birthday reopens the same editor to save again');
    byText(edNode(), '取消').dispatch('click');
    api.raw.birthdayReads.persona = 'found'; api.raw.events = [{ id: 'persona-auto', title: '生日', date: '2025-04-12', type: 'birthday', source: 'persona' }]; ui.refresh();
    pPencil().dispatch('click');
    let sw = sourceSwitch(); sw.checked = false; sw.dispatch('change');
    await tick(); await tick();
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-persona-bday-edit')).length, 0, 'turning the source off closes its draft');
    api.raw.settings.personaBirthday = true; ui.refresh();
    pPencil().dispatch('click');
    byAria(overlays(doc)[0], '关闭').dispatch('click');
    ui.open('calendar');
    assert.equal(openCalSheet(doc, 'ann').findAll(n => hasCls(n, 'rc-persona-bday-edit')).length, 0, 'closing the panel discards the birthday editor');

    pPencil().dispatch('click');
    editor = edNode();
    pick(editor.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('月'))[0].findAll(n => n.tagName === 'SELECT')[0], '7');
    const late = deferred();
    api.setPersonaBirthdayOverride = async (value, expectedScope) => { api.calls.push(['setPersonaBirthdayOverride', value, expectedScope]); await late.p; if (expectedScope === api.raw.personaBirthdayOverride.scope) Object.assign(api.raw.personaBirthdayOverride, value || { month: null, day: null }); };
    byText(edNode(), '保存').dispatch('click');
    api.raw.personaBirthdayOverride = { scope: 'scope-b', month: null, day: null }; ui.refresh();
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-persona-bday-edit')).length, 0, 'persona switch clears the old draft');
    late.resolve(); await tick(); await tick();
    assert.deepEqual(api.raw.personaBirthdayOverride, { scope: 'scope-b', month: null, day: null }, 'late save cannot contaminate the new scope');
    api.raw.personaBirthdayOverride = { scope: null, month: null, day: null }; ui.refresh();
    ov = openCalSheet(doc, 'ann');
    const noIdentity = ov.findAll(n => n.getAttribute('data-bday-pencil') === 'persona')[0];
    assert.ok('disabled' in noIdentity.attributes, 'no identity disables persona birthday pencil');
    noIdentity.dispatch('click');
    assert.equal(edNode(), undefined, 'no identity never opens editor');
    assert.equal(api.calls.filter(c => c[0] === 'setPersonaBirthdayOverride').length, 3, 'no identity never saves');
    ui.destroy();
});
test('0.1.41 onboarding: one screen of feature switches with current values; cycle details folded; nothing written until 保存并开始; only changes saved', async () => {
    const { doc, api } = setupReal(s => { s.storyDate = null; s.settings.weatherEnabled = true; }, withSetup);
    const ob = obCard(doc);
    for (const t of ['天气与温度', '纪念日', '读取角色卡生日', '读取我的人设生日', '启用周期', '允许怀孕', '亲密记录', '读取记忆插件'])
        assert.ok(ob.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(t))[0], t);
    for (const t of ['天气与温度', '纪念日', '读取角色卡生日', '读取我的人设生日', '亲密记录', '读取记忆插件']) assert.equal(obInput(ob, t), undefined, 'switch, not a number box');
    const sw = t => ob.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(t))[0].findAll(n => n.tagName === 'INPUT')[0];
    assert.equal(sw('读取角色卡生日').checked, true); assert.equal(sw('亲密记录').checked, true);
    assert.equal(sw('读取记忆插件').checked, false, 'memory reading defaults off');
    assert.match(ob.textContent, /按剧情记日期、天气、纪念日和周期。/, 'a one-line intro');
    assert.match(ob.textContent, /只记日期和是否明写措施，随聊天存档保存。/);
    assert.match(ob.textContent, /装了记录场景的记忆插件再开，只读本地。/);
    // 发不发给角色写在底部一行可见文字里，不再是孤零零一个 ⓘ
    const foot = ob.querySelector('rc-ob-foot');
    assert.match(foot.querySelector('rc-ob-tell').textContent, /^以后都能在各页改；发不发给角色，看各页的「告诉角色」。$/);
    assert.equal(byAria(ob, '说明：告诉角色'), undefined, 'no orphan ⓘ');
    assert.ok(foot.querySelector('rc-ob-actions') && byText(foot, '保存并开始') && byText(foot, '跳过'), 'actions live in the footer');
    // 三组各有小标题：记什么、周期、其他；开关各归各组
    const secs = ob.findAll(n => hasCls(n, 'rc-ob-sec'));
    assert.deepEqual(secs.map(n => n.querySelector('rc-ob-h').textContent), ['记什么', '周期', '其他']);
    const inSec = (i, label) => !!secs[i].findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(label))[0];
    for (const t of ['天气与温度', '纪念日', '读取角色卡生日', '读取我的人设生日']) assert.ok(inSec(0, t), t);
    for (const t of ['启用周期', '允许怀孕']) assert.ok(inSec(1, t), t);
    assert.ok(secs[1].findAll(n => hasCls(n, 'rc-ob-details')).length, 'cycle details inside the cycle group');
    for (const t of ['亲密记录', '读取记忆插件']) assert.ok(inSec(2, t), t);
    const infoBody = name => {
        const b = byAria(ob, `说明：${name}`);
        assert.ok(b, `onboarding info: ${name}`);
        const body = b.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
        assert.equal(body.hidden, true, `${name} explanation folded by default`);
        return body;
    };
    assert.match(infoBody('亲密记录').textContent, /随聊天存档保存/);
    assert.match(infoBody('读取记忆插件').textContent, /只读本地/);
    assert.match(infoBody('默认起算日').textContent, /按剧情今天往前最近一次起算/);
    assert.match(infoBody('默认起算日').textContent, /当月没这天用月底.*留空自动/);
    assert.doesNotMatch(infoBody('默认起算日').textContent, /填 22|平年|闰年/);
    assert.doesNotMatch(ob.textContent, /只在本机|都在本机/, 'never claims the records stay on this device');
    const OB_SMART_OFF = /推荐开启智能识别更分得清人物和地点、计划和已经发生的事，识别后可手动校正。开启后正常每轮会发两次：玩家发送后先等一次只含玩家新消息与必要剧情日期基准的精简识别，角色回复后再完整识别一次，可能计费；前置失败、超时或排队超时照常生成。/;
    assert.match(ob.textContent, OB_SMART_OFF, 'smart recognition states why, scope, recipient and possible billing');
    assert.doesNotMatch(ob.textContent, /不开也没关系|基础本地识别/, 'no hedging that talks the player out of it');
    assert.ok(ob.children.indexOf(ob.querySelector('rc-ob-smart')) < ob.children.indexOf(ob.querySelector('rc-ob-feats')), 'the recommendation sits above the switches');
    assert.equal(ob.querySelector('rc-ob-smart-k').textContent, '推荐开启智能识别', 'the recommendation is its own bold line');
    assert.ok(ob.querySelector('rc-ob-smart').children.indexOf(byText(ob, '去配置智能识别')) > ob.querySelector('rc-ob-smart').children.indexOf(ob.querySelector('rc-ob-smart').querySelector('rc-hint')), 'button sits under the text, not squeezed beside it');
    assert.match(ob.querySelector('rc-ob-bday-note').textContent, /^纪念日和你记下的生日当天会告诉角色；从卡和人设读到的生日只给你看。$/, 'one line on what is sent, naming each source');
    assert.doesNotMatch(ob.textContent, /但也会认错/);
    // 生日这一行跟着实际设置：纳入、关闭、暂停都不暗示正在发
    const bdayNote = mut => { const e = setupReal(s => { s.storyDate = null; mut(s); }, withSetup); const t = obCard(e.doc).querySelector('rc-ob-bday-note').textContent; e.ui.destroy(); return t; };
    assert.equal(bdayNote(s => { s.settings.anniversaries.includeBirthdays = true; }), '纪念日和生日当天会告诉角色，从卡和人设读到的生日也算。');
    assert.equal(bdayNote(s => { s.settings.anniversaries.enabled = false; }), '纪念日和生日照常记录，现在不发给角色。');
    assert.equal(bdayNote(s => { s.settings.injectEnabled = false; }), '现在暂停发给角色，纪念日和生日照常记录。');
    assert.doesNotMatch(ob.textContent, /调用次数不变|不一定会省钱|自己的额度|不花钱/);
    const det = ob.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-ob-details'))[0];
    assert.ok(det && !det.open, 'cycle details folded by default');
    assert.equal(det.children[0].textContent, '周期细节 · 自动起算 ›', 'folded summary already says where the start day lives');
    assert.equal(sw('纪念日').attributes['aria-label'], '记录纪念日', 'the switch names what it controls');
    // 起算日改动与 ABO：收起的标题跟着变；ABO 藏起这一项但保留草稿
    const startBox = det.findAll(n => n.tagName === 'INPUT' && n.attributes['aria-label'] === '默认起算日（选填）')[0];
    startBox.value = '15'; startBox.dispatch('input');
    assert.equal(det.children[0].textContent, '周期细节 · 15号起算 ›');
    const aboSeg = det.findAll(n => n.tagName === 'BUTTON' && n.textContent === 'ABO')[0];
    if (aboSeg) {
        aboSeg.dispatch('click');
        assert.equal(det.children[0].textContent, '周期细节 ›', 'ABO has no start day');
        assert.equal(det.findAll(n => hasCls(n, 'rc-ob-start'))[0].hidden, true, 'field hidden for ABO');
        det.findAll(n => n.tagName === 'BUTTON' && n.textContent === '常规')[0].dispatch('click');
        assert.equal(det.children[0].textContent, '周期细节 · 15号起算 ›', 'draft value kept after leaving ABO');
        assert.equal(det.findAll(n => hasCls(n, 'rc-ob-start'))[0].hidden, false);
    }
    startBox.value = ''; startBox.dispatch('input');
    assert.equal(det.children[0].textContent, '周期细节 · 自动起算 ›');
    assert.ok(det.findAll(n => n.attributes['aria-label'] === '周期(天)').length, 'numbers live inside the fold');
    // 智能识别不在这里替你打开，只给入口
    assert.equal(ob.findAll(n => n.tagName === 'LABEL' && /智能识别/.test(n.textContent)).length, 0, 'no switch that would start paid calls');
    assert.ok(hasCls(byText(ob, '去配置智能识别'), 'rc-primary'), 'a clear action to set it up');
    assert.equal(byText(ob, '跳过，使用默认值'), undefined);
    assert.equal(ob.findAll(n => hasCls(n, 'rc-ob-later')).length, 0, 'no orphan footer line');
    // 纪念日关掉时生日两项收起
    const sub = ob.querySelector('rc-ob-sub');
    const cal = sw('纪念日'); cal.checked = false; cal.dispatch('change');
    assert.equal(sub.hidden, true);
    const ity = sw('亲密记录'); ity.checked = false; ity.dispatch('change');
    const memory = sw('读取记忆插件'); memory.checked = true; memory.dispatch('change');
    assert.equal(api.calls.length, 0, 'toggling only fills the draft');
    byText(ob, '保存并开始').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls[0][0], 'setupDefaultCycle');
    assert.deepEqual(api.calls[1], ['updateSettings', { calendarEnabled: false, intimacyRecord: false, readMemoryPlugins: true }], 'only the changed switches');
    assert.equal(api.calls.length, 2);
});
test('0.1.41 onboarding: smart recognition already on just says so; a re-view that skips writes nothing else and shows no entry hint', async () => {
    const toasts = [];
    globalThis.toastr = { info: t => toasts.push(t) };
    try {
        const { doc, api } = setupReal(s => { s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.settings.barEnabled = true; }, withSetup);
        let ob = obCard(doc);
        assert.match(ob.textContent, /智能识别已开启每轮会发两次：玩家发送后先等一次只含玩家新消息与必要剧情日期基准的精简识别，角色回复后再完整识别一次，可能计费；前置失败、超时或排队超时照常生成。/);
        assert.doesNotMatch(ob.textContent, /调用次数不变|不一定会省钱|自己的额度|不花钱/);
        assert.equal(byText(ob, '去配置智能识别'), undefined);
        const partial = setupReal(s => { s.settings.smartEnabled = true; s.settings.smartAutoEnabled = false; }, withSetup);
        assert.match(obCard(partial.doc).textContent, /推荐开启智能识别更分得清人物和地点、计划和已经发生的事/, 'both smart switches are required for the enabled state');
        assert.ok(byText(obCard(partial.doc), '去配置智能识别'));
        // 去配置：打开设置页并滚到智能识别开关，不替你打开
        byText(obCard(partial.doc), '去配置智能识别').dispatch('click');
        await tick();
        const setPanel = slotOf(partial.doc); // 扩展设置里的引导就地打开设置页
        const smartToggle = setPanel?.querySelector('rc-smart-toggle');
        assert.ok(smartToggle, 'lands on the settings page');
        assert.equal(partial.doc.scrolls.filter(([node]) => node === smartToggle).length, 0, 'smart switch focus only uses .rc-body, never outer scrollIntoView');
        assert.equal(partial.api.raw.settings.smartAutoEnabled, false, 'never switched on for the player');
        assert.ok(!partial.api.calls.some(c => c[0] === 'updateSettings'));
        partial.ui.destroy();
        byText(ob, '保存并开始').dispatch('click');
        await tick(); await tick();
        assert.equal(toasts.length, 1, 'one light hint after the first finish');
        assert.match(toasts[0], /细栏.*魔法棒.*扩展设置/);
        const t2 = setupReal(s => { s.settings.barEnabled = false; }, withSetup);
        byText(obCard(t2.doc), '跳过').dispatch('click');
        await tick(); await tick();
        assert.deepEqual(t2.api.calls, [['updateSettings', { onboardingDone: true }]], 'skip keeps every setting');
        assert.doesNotMatch(toasts.at(-1), /细栏/, 'the hint names only visible entries');
        // 重看引导：从设置页点开，跳过不覆盖，也不再提示
        const t3 = setupReal(s => { s.settings.onboardingDone = true; s.settings.readMemoryPlugins = true; }, withSetup);
        t3.ui.open('settings');
        byText(overlays(t3.doc)[0], '重新看引导').dispatch('click');
        await tick(); await tick();
        const n = toasts.length;
        const review = obCard(t3.doc);
        const reviewMemory = review.findAll(x => x.tagName === 'LABEL' && x.textContent.startsWith('读取记忆插件'))[0].findAll(x => x.tagName === 'INPUT')[0];
        assert.equal(reviewMemory.checked, true, 're-view follows the saved memory setting');
        reviewMemory.checked = false; reviewMemory.dispatch('change');
        byText(review, '跳过').dispatch('click');
        await tick(); await tick();
        assert.deepEqual(t3.api.calls.slice(-1), [['updateSettings', { onboardingDone: true }]]);
        assert.equal(t3.api.raw.settings.readMemoryPlugins, true, 'skip does not apply re-view drafts');
        assert.equal(toasts.length, n, 'no hint on a re-view');
    } finally { delete globalThis.toastr; }
});
test('0.1.41 onboarding style: one narrow column, wraps and never forces horizontal scrolling', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = sel => new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] || '';
    assert.equal(rule('.rc-root.rc-onboard'), '', 'the guide is a descendant sheet, not the rc-root itself');
    assert.match(rule('.rc-root .rc-onboard'), /max-width:\s*560px/);
    assert.match(rule('.rc-root .rc-onboard'), /padding:[^;]*safe-area-inset-bottom/);
    assert.match(rule('.rc-root .rc-onboard'), /overflow-y:\s*auto/);
    assert.match(rule('.rc-ob-slot .rc-sheet.rc-onboard, .rc-popup > .rc-sheet.rc-onboard'), /max-height:\s*min\(86vh, 86dvh\)/, 'inline and popup guides scroll');
    assert.match(rule('.rc-root .rc-ob-feats'), /flex-direction:\s*column/);
    assert.match(rule('.rc-root .rc-ob-feats'), /gap:\s*8px/);
    assert.match(rule('.rc-root .rc-ob-feats'), /min-width:\s*0/);
    assert.match(rule('.rc-root .rc-ob-sub, .rc-root .rc-ob-cycle'), /padding:\s*0 0 0 44px/, 'children share one-switch indent');
    assert.match(rule('.rc-root .rc-ob-bdays'), /flex-direction:\s*column/, 'birthday switches stack so long names never break to a lone character');
    assert.match(rule('.rc-root .rc-ob-sec'), /border-top:\s*1px solid var\(--rc-line\)/, 'groups split by a theme line');
    assert.match(rule('.rc-root .rc-onboard > .rc-ob-smart'), /flex-direction:\s*column/, 'smart text and button stack');
    assert.match(rule('.rc-root .rc-onboard > .rc-ob-smart'), /background:\s*var\(--rc-soft\)/);
    assert.match(rule('.rc-root .rc-ob-details'), /background:\s*none/);
    assert.match(rule('.rc-root .rc-onboard .rc-hint'), /white-space:\s*normal/);
    assert.match(rule('.rc-root .rc-ob-actions'), /flex-wrap:\s*wrap/);
});

test('0.1.41-beta.2 folded rows: one arrow on the right, no grey bar behind the value; card fold titles share one weight and colour', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    // 最后写的规则生效：tell-fold 的左箭头关掉，值的底色去掉，收起标题统一用正文色和粗体
    const last = sel => { const all = [...css.matchAll(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}', 'g'))]; return all.at(-1)?.[1] || ''; };
    assert.match(last('.rc-root .rc-tell-fold > summary.rc-tell-sum::before'), /content:\s*none/);
    assert.match(last('.rc-root .rc-tell-v.rc-on'), /background:\s*none/);
    const fold = last('.rc-root .rc-fold > summary');
    assert.match(fold, /color:\s*var\(--rc-fg\)/); assert.match(fold, /font-weight:\s*600/);
    assert.match(last('.rc-root .rc-preg-out .rc-preg-result'), /white-space:\s*normal/, 'pregnancy result never cut to 最近没…');
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    const ov = overlays(doc)[0];
    const phases = ov.findAll(n => n.tagName === 'SUMMARY' && /阶段与反应/.test(n.textContent))[0];
    assert.ok(phases && hasCls(phases.parentNode, 'rc-fold'), 'the phases fold uses the shared fold title style');
    ui.destroy();
});
test('0.1.41-beta.2 calendar hearts: none without records; with records a heart and a legend with this month\'s count; an old marks:false no longer hides them; recording off shows neither', () => {
    const base = days => s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, marks: true, dream: false, cardAvailable: true, days }; };
    let t = setup(base({}));
    t.ui.open('calendar');
    let ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-heart')).length, 0);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-ity-legend')).length, 0, 'no legend without records');
    t.ui.destroy();
    t = setup(base({ '2025-03-05': { count: 1, story: 1, smart: 0, manual: 0 }, '2025-03-08': { count: 2, story: 1, smart: 0, manual: 1 }, '2025-02-01': { count: 1, story: 1, smart: 0, manual: 0 } }));
    t.ui.open('calendar');
    ov = overlays(t.doc)[0];
    const cell = d => ov.findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    assert.equal(cell('2025-03-05').findAll(n => hasCls(n, 'rc-heart')).length, 1);
    // 同一格里还标着经期（3月8日是经期起点），心形不挤掉经期标记
    assert.ok(hasCls(cell('2025-03-08'), 'rc-period'));
    assert.equal(cell('2025-03-08').findAll(n => hasCls(n, 'rc-heart')).length, 1);
    assert.equal(ov.findAll(n => hasCls(n, 'rc-ity-legend'))[0].textContent, '♥ 亲密 · 本月 2 天', 'only this month counted');
    t.ui.destroy();
    // 旧版存过“不在月历上标出”（宿主仍可能带 marks:false）：不再单独控制，记录开着就照常显示
    t = setup(s => { base({ '2025-03-05': { count: 1, story: 1, smart: 0, manual: 0 } })(s); s.intimacy.marks = false; s.settings.intimacyMarks = false; });
    t.ui.open('calendar');
    ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-heart')).length, 1, 'an old marks:false no longer hides hearts');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-ity-legend')).length, 1);
    t.ui.destroy();
    t = setup(s => { base({ '2025-03-05': { count: 1, story: 1, smart: 0, manual: 0 } })(s); s.intimacy.enabled = false; });
    t.ui.open('calendar');
    ov = overlays(t.doc)[0];
    assert.equal(ov.findAll(n => hasCls(n, 'rc-heart') || hasCls(n, 'rc-ity-legend')).length, 0, 'recording off: nothing');
    t.ui.destroy();
});
test('0.1.41-beta.4 dream switch lives in 日历 → 亲密记录 → 特殊场景与识别词, explains what it changes and writes for this card only; no card says so', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, dream: false, cardAvailable: true, days: {} }; });
    api.setCardDream = async v => { api.calls.push(['setCardDream', v]); api.raw.intimacy.dream = v; ui.refresh(); };
    ui.open('calendar');
    const fold = () => specialFold(doc);
    assert.equal(fold().findAll(n => hasCls(n, 'rc-special-head')).length, 0, 'no redundant inner heading');
    assert.match(fold().textContent, /仅限此卡的梦境、幻境、全息等，允许怀孕且明确有受孕机会时也会判定。/);
    const dream = labelInput(overlays(doc)[0], '特殊场景也算亲密'); dream.checked = true; dream.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setCardDream', true]);
    assert.equal(labelInput(overlays(doc)[0], '特殊场景也算亲密').checked, true);
    const group = openCalSheet(doc, 'ann').findAll(n => n.getAttribute('data-tell') === 'ity')[0];
    assert.ok(group && fold(), 'intimacy sub-view and dream switch stay open after the write');
    api.raw.intimacy.cardAvailable = false; ui.refresh();
    assert.equal(labelInput.length && overlays(doc)[0].findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('特殊场景也算亲密')).length, 0, 'no card: no switch');
    assert.match(fold().textContent, /群聊或没有角色卡时不能设/);
    ui.destroy();
});

test('0.1.41-beta.2 calendar top: no 今天/日期 prefix; 自动｜手动 is one full-width group of equal buttons; the date box and ±1 share one centred row; names kept for screen readers', async () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    const card = overlays(doc)[0].findAll(n => hasCls(n, 'rc-story'))[0];
    const seg = card.findAll(n => n.attributes.role === 'radiogroup')[0];
    assert.equal(seg.attributes['aria-label'], '日期', 'the group keeps its accessible name');
    assert.ok(hasCls(seg.parentNode, 'rc-story-mode'), 'no left label beside the group');
    assert.equal(card.findAll(n => hasCls(n, 'rc-opt')).length, 0, 'no label row');
    assert.equal(card.findAll(n => n.attributes['aria-label'] === '今天').length, 0, 'auto complete date: duplicate read-only today row removed');
    assert.doesNotMatch(seg.parentNode.textContent, /剧情|今天/);
    assert.ok(hasCls(card.children[1], 'rc-date-tell'), '确定的自动日期下直接显示告诉角色日期');
    assert.equal(card.findAll(n => hasCls(n, 'rc-story-row')).length, 0, 'auto: no read-only date/±1 row');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = sel => new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(css)?.[1] || '';
    assert.match(rule('.rc-root .rc-story-mode > .rc-seg'), /width:\s*100%/);
    assert.match(rule('.rc-root .rc-story-mode > .rc-seg > .rc-btn'), /flex:\s*1 1 0/, 'equal widths');
    assert.match(rule('.rc-root .rc-story-mode > .rc-seg > .rc-btn'), /justify-content:\s*center/);
    assert.match(rule('.rc-root .rc-story-row'), /align-items:\s*center/);
    ui.destroy();
});
test('通用入口从日历顶部打开，不沿用抽屉里的设置页或上次滚动位置', () => {
    const { doc, form, ui } = setupReal(s => { s.settings.onboardingDone = true; });
    const tab = root => root.findAll(n => hasCls(n, 'rc-tab') && hasCls(n, 'rc-on'))[0].textContent;
    byText(drawerOf(doc), '设置').dispatch('click');
    assert.equal(tab(slotOf(doc)), '设置');
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(tab(topDialog(doc)), '日历');
    topDialog(doc).querySelector('rc-body').scrollTop = 500;
    byText(topDialog(doc), '周期').dispatch('click');
    byText(topDialog(doc), '×').dispatch('click');
    byText(form, '⋯').dispatch('click');
    assert.equal(tab(topDialog(doc)), '日历');
    ui.refresh();
    assert.equal(topDialog(doc).querySelector('rc-body').scrollTop, 0);
    byText(topDialog(doc), '设置').dispatch('click');
    byText(drawerOf(doc), '打开潮汐月信').dispatch('click');
    assert.equal(tab(slotOf(doc)), '日历');
    ui.destroy();
});

test('0.1.41-beta.2 every reopen from a general entry starts on 日历; an entry naming a page still goes there; refreshing an open panel keeps the page', async () => {
    const { doc, form, ui } = setup(s => { s.settings.onboardingDone = true; });
    const tab = () => overlays(doc)[0].findAll(n => n.attributes.role === 'tab' && n.attributes['aria-selected'] === 'true')[0]?.textContent;
    ui.open('cycle');
    assert.equal(tab(), '周期');
    ui.refresh();
    assert.equal(tab(), '周期', 'a refresh does not jump');
    byText(overlays(doc)[0], '×').dispatch('click');
    await tick();
    byText(form, '⋯').dispatch('click');
    await tick();
    assert.equal(tab(), '日历', 'the ⋯ entry reopens on the calendar');
    byText(overlays(doc)[0], '设置').dispatch('click');
    byText(overlays(doc)[0], '×').dispatch('click');
    await tick();
    doc.getElementById('rc_wand').dispatch('click');
    await tick();
    assert.equal(tab(), '日历', 'the wand reopens on the calendar');
    byText(overlays(doc)[0], '×').dispatch('click');
    await tick();
    form.findAll(n => hasCls(n, 'rc-cycle'))[0]?.dispatch('click');
    await tick();
    assert.equal(tab(), '周期', 'the cycle chip still opens the cycle page');
    ui.destroy();
});
test('0.1.41-beta.2 one cell can show a heart, a weather icon and the period at once; none of them replaces another', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, marks: true, dream: false, cardAvailable: true, days: { '2025-03-08': { count: 1, story: 1, smart: 0, manual: 0 } } }; s.weather = { date: '2025-03-10', time: null, people: wxPeople('甲') }; });
    const days = { '2025-03-08': { date: '2025-03-08', time: null, people: wxPeople('甲') } };
    api.getWeatherMonth = ym => (ym === '2025-03' ? structuredClone(days) : {});
    ui.open('calendar');
    const cell = overlays(doc)[0].findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === '2025-03-08')[0];
    assert.ok(hasCls(cell, 'rc-period'), 'period mark');
    assert.equal(cell.findAll(n => hasCls(n, 'rc-heart')).length, 1, 'heart');
    assert.equal(cell.findAll(n => hasCls(n, 'rc-wx-ico')).length, 1, 'weather icon');
    assert.equal(cell.attributes.title, '晴');
    ui.destroy();
});

test('irregular calendar marks follow each real varying cycle for period starts and ovulation', () => {
    let cycle, current, next, after;
    for (let i = 0; i < 200; i++) {
        const candidate = { seed: `vary-${i}`, enabled: true, kind: 'regular', anchorDate: '2025-03-01', length: 28, periodLength: 5, regularity: 'irregular', variationDays: 10, pregnancy: { enabled: false } };
        const a = getCycleInfo(candidate, '2025-03-10');
        const b = getCycleInfo(candidate, a.nextPeriodDate);
        const c = getCycleInfo(candidate, b.nextPeriodDate);
        if ((b.length - a.length) * (c.length - b.length) < 0) { cycle = candidate; current = a; next = b; after = c; break; }
    }
    assert.ok(cycle, 'fixture includes both a longer and a shorter adjacent cycle');
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.storyDate = '2025-03-10'; s.cycle = cycle; });
    api.getState = () => { const s = structuredClone(api.raw); s.cycleInfo = getCycleInfo(s.cycle, s.storyDate); return s; };
    ui.open('calendar');
    const cell = date => overlays(doc)[0].findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === date)[0];
    const go = date => {
        while (!cell(date)) byText(overlays(doc)[0], '›').dispatch('click');
        return cell(date);
    };
    assert.ok(hasCls(go(current.periodStart), 'rc-period'));
    assert.ok(hasCls(go(current.ovulationDate), 'rc-ovu'));
    assert.equal(next.periodStart, current.nextPeriodDate);
    assert.ok(hasCls(go(next.periodStart), 'rc-pred'));
    assert.ok(hasCls(go(next.ovulationDate), 'rc-ovu'));
    assert.equal(after.periodStart, next.nextPeriodDate);
    assert.ok(hasCls(go(after.periodStart), 'rc-pred'));
    assert.ok(hasCls(go(after.ovulationDate), 'rc-ovu'));
    ui.destroy();
});

test('0.1.41-beta.3 copy: 孕期意外 says 流产; one protection info gives the original share and priority; the words box names intimacy', () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; s.intimacy = { enabled: true, dream: false, cardAvailable: true, days: {} }; s.cycle.pregnancy = { enabled: true, mode: 'fixed', probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    const ov = overlays(doc)[0];
    assert.match(ov.textContent, /孕期意外（流产）/);
    const info = byAria(ov, '说明：默认避孕措施').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(info.hidden, true);
    assert.match(info.textContent, /剧情没写明时才看这个开关.*开启：按已避孕算.*原来的 10%.*关闭：按未避孕算.*使用原概率.*剧情写明有无措施时，以剧情为准/);
    assert.doesNotMatch(ov.textContent, /概率只剩/);
    ui.open('settings');
    const adv = openAdvanced(doc);
    assert.match(adv.textContent, /亲密补充识别词/);
    // 写明它只给本地补漏、什么时候才用，不宣称能推翻智能识别
    const help = adv.findAll(n => hasCls(n, 'rc-words-help'))[0];
    assert.ok(help, 'the words box explains itself in plain words');
    assert.match(help.textContent, /只在没开智能识别时给基础本地识别补漏/);
    assert.match(help.textContent, /开启智能识别后不使用.*识别失败或没给出亲密结果时也不会用它补判/);
    assert.match(help.textContent, /常见写法已内置/);
    assert.match(help.textContent, /留空即可/);
    assert.doesNotMatch(adv.textContent, /漏认时补充识别词/, 'old vague title gone');
    assert.equal(byAria(adv, '补充识别词').getAttribute('placeholder'), '用逗号隔开');
    assert.doesNotMatch(adv.textContent, /平时不用开/);
    ui.destroy();
});

test('0.1.41-beta.3 settings: smart recognition is an open card; the diagnostics fold says what it is; 恢复默认设置 asks once, says what stays, then calls the host', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    api.resetSettings = async () => { api.calls.push(['resetSettings']); };
    ui.open('settings');
    let ov = overlays(doc)[0];
    const smart = ov.findAll(n => hasCls(n, 'rc-smart'))[0];
    assert.ok(smart && !smart.closest('rc-fold'), 'not folded');
    assert.equal(smart.findAll(n => hasCls(n, 'rc-smart-cost'))[0].textContent, '可能计费');
    assert.ok(advancedFold(doc), 'diagnostics fold keeps only 发送内容核对');
    const actions = byText(ov, '重新看引导').parentNode;
    assert.ok(hasCls(actions, 'rc-settings-actions'));
    assert.equal(byText(ov, '恢复默认设置').parentNode, actions, '引导和重置是同一行的两个按钮');
    byText(ov, '恢复默认设置').dispatch('click');
    ov = overlays(doc)[0];
    assert.equal(api.calls.filter(c => c[0] === 'resetSettings').length, 0, 'the first tap only asks');
    const ask = ov.findAll(n => hasCls(n, 'rc-reset-ask'))[0];
    assert.equal(ask.parentNode, byText(ov, '重新看引导').parentNode.parentNode, '确认在按钮行之外展开');
    assert.match(ask.textContent, /智能识别和读取记忆插件会关掉/);
    assert.match(ask.textContent, /已关掉的“记录亲密”保持关闭/);
    assert.match(ask.textContent, /不会动：聊天记录.*连接、密钥和模型选择.*模板.*方案/);
    byText(ask, '取消').dispatch('click');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-reset-ask')).length, 0);
    byText(overlays(doc)[0], '恢复默认设置').dispatch('click');
    // 换页后确认收起，不会把旧确认带过去
    byText(overlays(doc)[0], '日历').dispatch('click');
    byText(overlays(doc)[0], '设置').dispatch('click');
    assert.equal(overlays(doc)[0].findAll(n => hasCls(n, 'rc-reset-ask')).length, 0, 'leaving the page drops the question');
    byText(overlays(doc)[0], '恢复默认设置').dispatch('click');
    byText(overlays(doc)[0], '恢复默认').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['resetSettings']);
    ui.destroy();
});

test('bar weather: readings keep their dot and spacing; no city, place or empty group; the date chip has no time', async () => {
    const { barWeather } = await import('../ui.js');
    const current = (region, extra = {}) => regionDay('2025-03-10', [R('region:a', region, { weather: '多云', temperature: 10, indoorTemperature: 19, ...extra })]);
    for (const name of ['示例市', '示例家原', '样本家界', '旧档卧室被窝']) {
        assert.deepEqual(barWeather(current(name)).map(x => x.text), ['多云 · 室内 19°　室外 10°'], `no location: ${name}`);
    }
    assert.deepEqual(barWeather(current('示例市', { indoorTemperature: -2, temperature: 0 })).map(x => x.text), ['多云 · 室内 -2°　室外 0°'], 'zero and negative readings are kept');
    assert.deepEqual(barWeather(current('示例市', { weather: null })).map(x => x.text), ['室内 19°　室外 10°'], 'no empty dot for missing weather');
    assert.deepEqual(barWeather(current('示例市', { temperature: null, indoorTemperature: null })).map(x => x.text), ['多云']);
    assert.deepEqual(barWeather(current('示例市'), { weatherCondition: false, weatherTempEnabled: false }), [], 'hidden readings do not leave an empty chip');
    const onlyPlace = current('示例市', { weather: null, temperature: null, indoorTemperature: null });
    onlyPlace.regions.push(R('region:b', '上海'));
    assert.deepEqual(barWeather(onlyPlace), [], 'no button for a location-only first row, even if the next row has readings');
    onlyPlace.regions[0].hasFacts = false;
    assert.deepEqual(barWeather(onlyPlace), [], 'a hidden first row does not promote the next one');
    for (const place of ['卧室被窝', '床铺', '咖啡馆']) {
        assert.deepEqual(barWeather({ people: [{ id: 'user', name: '我', region: '示例市', place, weather: '晴', temperature: 8 }] }).map(x => x.text), ['晴 · 室外 8°']);
    }
    assert.deepEqual(barWeather({ people: [{ id: 'user', region: '示例市', place: '咖啡馆' }] }), [], 'old hosts: no button for a location alone');
    const { form, ui } = setup(s => { s.settings.onboardingDone = true; s.storyTime = '00:12'; });
    const chip = form.children[0].findAll(n => n.attributes['data-rc-tab'] === 'calendar')[0];
    assert.equal(chip.textContent, '3月10日 周一');
    ui.destroy();
});

test('0.1.41-beta.3 folded rows name what they tell; 周期阶段与反应; the day button and the weather fix say which day they change; ±1 only when manual; the story card has no time', async () => {
    const { doc, form, ui, api } = setup(s => { s.settings.onboardingDone = true; s.storyTime = '08:30'; s.settings.storyCardEnabled = true; s.weather = { date: '2025-03-10', time: null, regions: [{ id: 'region:a', name: '上海', region: '上海', weather: '晴', temperature: 12 }] }; });
    api.setWeatherDay = async () => {};
    api.setWeatherPerson = async () => {};
    const sum = key => overlays(doc)[0].findAll(n => n.tagName === 'DETAILS' && n.attributes['data-tell'] === key)[0]?.findAll(n => n.tagName === 'SUMMARY')[0]?.textContent;
    ui.open('calendar');
    assert.match(sum('tell:date'), /^告诉角色日期/);
    openCalSheet(doc, 'wx');
    assert.match(sum('tell:weather'), /^告诉角色天候/);
    openCalSheet(doc, 'ann');
    assert.match(sum('tell:anniversaries'), /^告诉角色(会告诉|不告诉)/, 'inside the 纪念日 sheet the fold just says 告诉角色');
    closeCalSheetInTest(doc);
    const card = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-story'))[0];
    assert.equal(byText(card(), '+1'), undefined, 'auto: no ±1');
    const wxCard = overlays(doc)[0].findAll(n => hasCls(n, 'rc-weather'))[0];
    assert.ok(wxCard.findAll(n => hasCls(n, 'rc-wx-fix')).length > 0, 'the weather card has pencil fix entry');
    overlays(doc)[0].findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === '2025-03-12')[0].dispatch('click');
    assert.ok(byAria(overlays(doc)[0], '改这天天气'), 'a picked day exposes the weather edit pencil');
    ui.open('cycle');
    assert.match(sum('tell:cycle'), /^告诉角色周期/);
    assert.ok(overlays(doc)[0].findAll(n => n.tagName === 'SUMMARY' && n.textContent === '周期阶段与反应')[0]);
    ui.destroy();
    const m = setup(s => { s.settings.onboardingDone = true; s.dateMode = 'manual'; });
    m.ui.open('calendar');
    const mc = overlays(m.doc)[0].findAll(n => hasCls(n, 'rc-story'))[0];
    assert.ok(byText(mc, '+1') && byText(mc, '−1'), 'manual keeps ±1');
    m.ui.destroy();
});

// ---------- 0.1.41-beta.4（工单）：查看判定、智能识别状态、读取范围、测试连接 ----------
test('设置页底部只有一处静态作者署名，重看引导、切页和刷新不会把署名带到别处', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    api.resetSettings = async () => { api.calls.push(['resetSettings']); };
    const signatures = () => doc.documentElement.findAll(n => hasCls(n, 'rc-byline'));
    ui.open('settings');
    for (let pass = 0; pass < 2; pass++) {
        const ov = overlays(doc)[0];
        const footer = byText(ov, '重新看引导').parentNode;
        assert.equal(byText(ov, '恢复默认设置').parentNode, footer);
        assert.equal(signatures().length, 1);
        const [line] = signatures();
        assert.equal(line.parentNode, footer);
        assert.equal(line.tagName, 'SMALL');
        assert.equal(line.textContent, 'by MadeByVega');
        assert.equal(line.findAll(n => ['BUTTON', 'A'].includes(n.tagName)).length, 0);
        assert.ok(!line.listeners.click?.length);
        for (const attr of ['href', 'role', 'tabindex']) assert.ok(!Object.hasOwn(line.attributes, attr));
        ui.refresh();
    }
    for (const tab of ['周期', '日历']) {
        byText(overlays(doc)[0], tab).dispatch('click');
        assert.equal(signatures().length, 0);
    }
    byText(overlays(doc)[0], '设置').dispatch('click');
    assert.equal(signatures().length, 1);
    byText(overlays(doc)[0], '重新看引导').dispatch('click');
    await tick(); await tick();
    assert.ok(obCard(doc));
    assert.equal(signatures().length, 0);
    assert.ok(!api.calls.some(c => c[0] === 'resetSettings'));
    ui.destroy();
});

test('验孕棒一行直接点，亲密与判定可展开，登记文字入口互斥；查看判定不含结果与随机数', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    api.registerPregnancy = async () => {};
    api.pregnancyDetails = () => { api.calls.push(['pregnancyDetails']); return { status: 'ok', days: [
        { date: '2025-03-09', sources: ['smart'], judged: false },
        { date: '2025-03-05', sources: ['story', 'manual'], judged: true, count: 2, probability: 0.3, phase: 'ovulation', protection: 'switch-on' },
        { date: '2025-02-20', sources: ['story'], judged: true, count: 1, legacy: true },
    ] }; };
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    // 摘要：近 12 周有几天、最近哪一天；折叠默认收起
    const summary = pregFold(ov(), '亲密与判定').findAll(n => hasCls(n, 'rc-tell-v'))[0];
    assert.equal(summary.textContent, '近12周 3 天 · 最近 3月9日');
    assert.equal(summary.findAll(n => hasCls(n, 'rc-tell-recent'))[0].textContent, ' · 最近 3月9日', '窄屏能整段收起日期和分隔符');
    assert.equal(summary.parentNode.attributes['aria-label'], '亲密与判定，近12周 3 天 · 最近 3月9日', '窄屏读屏仍能取得完整日期');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-judge')).length, 0, 'folded by default');
    // 展开亲密与判定：列出日期、来源、阶段、措施、概率和是否判定
    expandPreg(doc, '亲密与判定');
    const panel = ov().findAll(n => hasCls(n, 'rc-preg-judge'))[0];
    assert.ok(panel);
    const rows = panel.findAll(n => hasCls(n, 'rc-preg-judge-row')).map(n => n.textContent);
    assert.deepEqual(rows, ['3月9日 · 智能 · 未判定', '3月5日 · 本地、手动 · 排卵期 · 未写明，按开关：开 · 30% · 已判定', '2月20日 · 本地 · 阶段未知 · 措施未知 · 概率未知 · 已判定']);
    assert.match(panel.textContent, /最近 3月9日 · 智能 · 有记录未判定/);
    assert.match(panel.textContent, /旧版判定没存这些数/);
    assert.doesNotMatch(panel.textContent, /怀上|未怀孕|两条线|随机/, 'no spoiler, no die');
    assert.ok(!api.calls.some(c => c[0] === 'tryPregnancy'), 'viewing never rolls');
    // 验孕棒是一行直接点的按钮，不是折叠；点之前不显示结果
    assert.equal(pregFold(ov(), '验孕棒'), undefined, '验孕棒 is not a fold');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-result')).length, 0, 'no result until tapped');
    // 怎么算：验孕棒一行里点 ⓘ，规则原位展开、再点收起；不影响亲密与判定
    const howBtn = byAria(ov(), '说明：验孕棒怎么算');
    howBtn.dispatch('click');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-rules'))[0].hidden, false, 'rules open in place');
    howBtn.dispatch('click');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-rules'))[0].hidden, true, 'tap again hides');
    assert.ok('open' in pregFold(ov(), '亲密与判定').attributes, 'the rules ⓘ does not close 亲密与判定');
    // 登记文字链接：点开表单时收起亲密与判定；登记本身不再伪装成折叠项
    expandPreg(doc, '已经怀孕？');
    assert.equal(pregFold(ov(), '已经怀孕？'), undefined);
    assert.ok(ov().findAll(n => hasCls(n, 'rc-preg-reg'))[0], 'registration form opens in place');
    assert.ok(!('open' in pregFold(ov(), '亲密与判定').attributes), 'opening registration closes 亲密与判定');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-judge')).length, 0);
    // 状态：没识别到 + 智能识别失败；记录亲密关着
    api.pregnancyDetails = () => ({ status: 'no-record', days: [] });
    api.raw.smartStatus = { kind: 'failed', error: 'HTTP 500' };
    expandPreg(doc, '亲密与判定');
    const judge = () => ov().findAll(n => hasCls(n, 'rc-preg-judge'))[0].textContent;
    assert.match(judge(), /近 12 周未识别到亲密.*上次智能识别失败/);
    assert.doesNotMatch(judge(), /本地接手/);
    api.raw.smartStatus.localFallback = true; ui.refresh();
    assert.match(judge(), /亲密由本地接手/);
    api.pregnancyDetails = () => ({ status: 'record-off', days: [] }); ui.refresh();
    assert.match(ov().findAll(n => hasCls(n, 'rc-preg-judge'))[0].textContent, /记录亲密.*已关闭/);
});

test('最近识别显示版次、生成与识别时间、插件版本，旧记录未记录且待返回不借字段', () => {
    const currentYear = new Date().getFullYear();
    const previousYear = currentYear - 1;
    const singleGen = new Date(currentYear, 4, 1, 9, 5).getTime();
    const singleAt = new Date(currentYear, 4, 1, 9, 6).getTime();
    const gen = new Date(previousYear, 4, 23, 12, 34).getTime();
    const at = new Date(previousYear, 4, 23, 13, 5).getTime();
    const onlyAt = new Date(previousYear, 5, 2, 8, 9).getTime();
    const history = [
        { kind: 'ok', floor: 2, position: 0, replyPage: 1, replyCount: 1, replyAt: singleGen, at: singleAt, pluginVersion: '0.1.45-beta.1', rows: [] },
        { kind: 'ok', floor: 4, position: 1, replyPage: 2, replyCount: 2, replyAt: singleGen, at: singleAt, rows: [] },
        { kind: 'ok', floor: 6, position: 2, at: onlyAt, rows: [] },
        { kind: 'ok', floor: 8, position: 3, replyPage: 2, replyCount: 2, replyAt: 0, at: 'bad', pluginVersion: '0.1.45-beta.1', rows: [] },
        { kind: 'pending', floor: 10, position: 4, replyPage: 2, replyCount: 2, replyAt: gen, at, pluginVersion: '9.9.9', rows: [{ key: 'weather', value: '旧天气', status: 'updated' }] },
        { kind: 'ok', floor: 12, position: 5, replyPage: 2, replyCount: 2, replyAt: gen, at, pluginVersion: '0.2.0-beta.2', rows: [] },
    ];
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.weatherChatKey = 'chat-a'; s.smartStatus = history[5]; });
    api.smartStatusAt = index => history[index];
    assert.equal(api.calls.length, 0);
    ui.open('settings');
    const recent = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-smart-recent'))[0];
    const rounds = () => recent().findAll(n => hasCls(n, 'rc-smart-round'));
    const roundAt = floor => rounds().find(n => n.findAll(x => hasCls(x, 'rc-smart-round-floor'))[0].textContent === floor);
    const headAt = floor => roundAt(floor).findAll(x => hasCls(x, 'rc-smart-round-head'))[0];
    recent().open = true; recent().dispatch('toggle');
    const hSingle = headAt('第 2 楼').textContent;
    assert.ok(hSingle.includes('生成 5月1日 09:05'));
    assert.doesNotMatch(hSingle, /第\s*\d+\/\d+\s*版/);
    const hMulti = headAt('第 12 楼').textContent;
    assert.ok(hMulti.includes('第 2/2 版'));
    assert.ok(hMulti.includes(`生成 ${previousYear}年5月23日 12:34`));
    assert.ok(!hMulti.includes('13:05'));
    const hAt = headAt('第 6 楼').textContent;
    assert.ok(hAt.includes(`识别 ${previousYear}年6月2日 08:09`));
    assert.ok(!hAt.includes('生成'));
    const hPending = headAt('第 10 楼').textContent;
    assert.equal(hPending, '第 10 楼识别中▸');
    assert.doesNotMatch(hPending, /版|生成|\d{1,2}月|\d{1,2}日|9\.9\.9/);
    const open = floor => { headAt(floor).dispatch('click'); return roundAt(floor); };
    const metaText = (round, key) => round.findAll(n => n.attributes?.['data-key'] === `meta-${key}`)[0]?.textContent || '';
    const rSingle = open('第 2 楼');
    assert.ok(metaText(rSingle, 'reply').includes('只有 1 版'));
    assert.ok(metaText(rSingle, 'reply').includes('回复版次'));
    assert.ok(metaText(rSingle, 'reply-at').includes(`生成时间${currentYear}年5月1日 09:05`));
    assert.ok(metaText(rSingle, 'at').includes(`识别时间${currentYear}年5月1日 09:06`));
    assert.ok(metaText(rSingle, 'version').includes('v0.1.45-beta.1'));
    const rMulti = open('第 12 楼');
    assert.ok(metaText(rMulti, 'reply').includes('第 2 版，共 2 版'));
    assert.ok(metaText(rMulti, 'reply-at').includes(`生成时间${previousYear}年5月23日 12:34`));
    assert.ok(metaText(rMulti, 'at').includes(`识别时间${previousYear}年5月23日 13:05`));
    assert.ok(metaText(rMulti, 'version').includes('v0.2.0-beta.2'));
    const rOld = open('第 4 楼');
    assert.ok(metaText(rOld, 'version').includes('未记录'));
    const rAt = open('第 6 楼');
    assert.ok(metaText(rAt, 'reply-at').includes('未记录'));
    assert.ok(!metaText(rAt, 'reply-at').includes('年'));
    assert.ok(metaText(rAt, 'at').includes(`${previousYear}年6月2日 08:09`));
    assert.ok(metaText(rAt, 'version').includes('未记录'));
    const rBad = open('第 8 楼');
    assert.ok(metaText(rBad, 'reply-at').includes('未记录'));
    assert.equal(metaText(rBad, 'at'), '');
    assert.ok(metaText(rBad, 'version').includes('v0.1.45-beta.1'));
    const rPending = open('第 10 楼');
    assert.equal(rPending.findAll(n => hasCls(n, 'rc-smart-meta-row')).length, 0);
    assert.ok(!recent().textContent.includes('9.9.9'));
    assert.equal(api.calls.length, 0);
});

test('最近识别竖排列楼号和当前回复结论，点楼号才展开原因，不发送新请求', () => {
    const history = Array.from({ length: 12 }, (_, position) => ({ kind: 'ok', floor: 2 + position * 2, position, rows: [{ key: 'weather', value: '小雨', status: 'updated' }] }));
    history[7] = { kind: 'pending', floor: 16, position: 7, rows: [{ key: 'weather', value: '旧天气', status: 'updated' }] };
    history[8] = { kind: 'stale', floor: 18, position: 8, reason: 'swipe' };
    history[9] = { kind: 'stale', floor: 20, position: 9, reason: 'edited' };
    history[10] = { kind: 'failed', floor: 22, position: 10, reason: 'server' };
    history[11] = { kind: 'stale', floor: 24, position: 11, reason: 'reply' };
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.weatherChatKey = 'chat-a'; s.smartStatus = history[11]; });
    const snapshots = [];
    api.smartStatusAt = (index, snapshot) => { snapshots.push(snapshot); return history[index]; };
    ui.open('settings');
    const recent = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-smart-recent'))[0];
    const rounds = () => recent().findAll(n => hasCls(n, 'rc-smart-round'));
    const head = floor => rounds().find(n => n.findAll(x => hasCls(x, 'rc-smart-round-floor'))[0].textContent === floor).findAll(x => hasCls(x, 'rc-smart-round-head'))[0];
    assert.equal(recent().children[0].textContent, '最近识别 · 当前回复未识别');
    recent().open = true; recent().dispatch('toggle');
    assert.equal(recent().children[0].textContent, '最近识别');
    // 只列最近十轮，从新到旧竖着排，没有左右翻页按钮
    assert.deepEqual(rounds().map(n => n.findAll(x => hasCls(x, 'rc-smart-round-floor'))[0].textContent),
        ['第 24 楼', '第 22 楼', '第 20 楼', '第 18 楼', '第 16 楼', '第 14 楼', '第 12 楼', '第 10 楼', '第 8 楼', '第 6 楼']);
    assert.equal(byText(recent(), '上一轮'), undefined); assert.equal(byText(recent(), '下一轮'), undefined);
    assert.equal(head('第 24 楼').attributes['aria-expanded'], 'false');
    assert.doesNotMatch(recent().textContent, /上游|改写|换页|变化|未写入|旧记录/);
    head('第 24 楼').dispatch('click');
    assert.equal(head('第 24 楼').attributes['aria-expanded'], 'true');
    assert.equal(rounds()[0].findAll(n => hasCls(n, 'rc-smart-round-s'))[0].textContent, '当前回复未识别');
    assert.match(rounds()[0].findAll(n => hasCls(n, 'rc-smart-round-body'))[0].textContent, /原回复已变化.*结果未写入/);
    assert.equal((recent().textContent.match(/原回复已变化/g) || []).length, 1, 'the open round shows its reason once');
    const failRow = rounds()[1].findAll(n => hasCls(n, 'rc-smart-round-s'))[0];
    assert.equal(failRow.textContent, '旧摘要 · 识别失败');
    assert.equal(head('第 20 楼').textContent, '第 20 楼当前回复未识别▸');
    assert.equal(head('第 18 楼').textContent, '第 18 楼当前回复未识别▸');
    assert.equal(head('第 16 楼').textContent, '第 16 楼识别中▸');
    for (const h of rounds().map(n => n.findAll(x => hasCls(x, 'rc-smart-round-head'))[0])) {
        assert.doesNotMatch(h.textContent, /上游|改写|换页|变化|未写入|旧记录/, 'collapsed floor line has no technical reason');
    }
    assert.ok(hasCls(failRow, 'rc-warn'));
    assert.equal(rounds()[1].findAll(n => hasCls(n, 'rc-smart-round-body')).length, 0, 'other rounds stay one line');
    // 点开第 6 楼：只展开这一轮的详情
    head('第 6 楼').dispatch('click');
    assert.equal(rounds().filter(n => n.findAll(x => hasCls(x, 'rc-smart-round-body')).length).length, 1);
    assert.match(rounds()[9].textContent, /第 6 楼.*识别成功.*天气已更新小雨/);
    assert.equal(head('第 24 楼').attributes['aria-expanded'], 'false');
    // 再点收起，全部只剩一行
    head('第 6 楼').dispatch('click');
    assert.equal(recent().findAll(n => hasCls(n, 'rc-smart-round-body')).length, 0);
    // 关闭再打开，仍只显示结论。
    recent().open = false; recent().dispatch('toggle'); recent().open = true; recent().dispatch('toggle');
    assert.equal(head('第 24 楼').attributes['aria-expanded'], 'false');
    // 同一次绘制把同一份 state 快照传给每次历史读取，不让宿主逐条重算。
    snapshots.length = 0; ui.refresh();
    assert.ok(snapshots.length > 1);
    assert.equal(new Set(snapshots).size, 1);
    assert.equal(snapshots[0].smartStatus.position, 11);
    // 列表位置滚动后仍按楼号找回展开项；换聊天则回到新聊天最新楼，不跳到同楼旧光标。
    head('第 10 楼').dispatch('click');
    const shifted = new Map(history.map((st, p) => [p + 1, { ...st, position: p + 1 }]));
    const next = { kind: 'ok', floor: 26, position: 13, rows: [{ key: 'weather', value: '晴', status: 'updated' }] };
    api.raw.smartStatus = next;
    api.smartStatusAt = (position, snapshot) => { snapshots.push(snapshot); return position === 13 ? next : shifted.get(position); };
    ui.refresh();
    assert.equal(head('第 10 楼').attributes['aria-expanded'], 'true', 'cursor follows the same floor after positions move');
    assert.equal(rounds().find(n => n.findAll(x => hasCls(x, 'rc-smart-round-floor'))[0].textContent === '第 10 楼').attributes['data-position'], '5');
    api.raw.weatherChatKey = 'chat-b'; api.raw.smartStatus = { ...next, floor: 10 };
    api.smartStatusAt = () => undefined;
    ui.refresh();
    assert.equal(head('第 10 楼').attributes['aria-expanded'], 'false', 'new chat does not carry the old cursor');
    assert.equal(api.calls.length, 0); ui.destroy();
});

test('识别参数统一用新默认，三项长说明共用一个 ⓘ，草稿只在显式保存时提交', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    ui.open('settings');
    const panel = () => overlays(doc)[0].findAll(n => n.attributes['data-tell'] === 'smart-limits')[0];
    const fields = ['正文上限（字符）', '输出上限（Token）', '超时（秒）'];
    const values = () => fields.map(name => byAria(panel(), name).value);
    const type = (i, v) => { const input = byAria(panel(), fields[i]); input.value = v; input.dispatch('input'); };
    assert.ok(!('open' in panel().attributes), '参数默认收起');
    assert.equal(panel().children[0].textContent, '识别参数正文 20000 字 · 输出 4096 Token · 180 秒 · 思考 跟随连接');
    assert.equal(api.calls.length, 0, '查看不写设置');
    panel().open = true; panel().dispatch('toggle');
    // 三行思考说明已收起：可见区不再常驻灰字，展开后的简明要点收进“识别参数”ⓘ。
    assert.equal(panel().findAll(n => hasCls(n, 'rc-smart-thinking-hint') || hasCls(n, 'rc-smart-thinking-cost') || hasCls(n, 'rc-smart-thinking-range')).length, 0, 'no permanent thinking explanation rows');
    assert.doesNotMatch(panel().textContent, /建议保留思考，关闭后可能降低识别准确率。/);
    assert.doesNotMatch(panel().textContent, /开启思考可能多等，用量和费用也会增加。/);
    const thinkingSelect = byAria(panel(), '思考');
    assert.equal(thinkingSelect.tagName, 'SELECT', '不支持的连接也能保存偏好');
    assert.deepEqual(thinkingSelect.findAll(n => n.tagName === 'OPTION').map(n => n.textContent), ['跟随连接', '高（推荐）', '低', '关闭']);
    assert.equal(thinkingSelect.findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value, 'high', '未主动选默认高');
    const actualFollow = panel().findAll(n => hasCls(n, 'rc-smart-thinking-follow'))[0];
    assert.equal(actualFollow.textContent, '实际跟随连接', '不支持的连接明确显示实际跟随');
    assert.match(byAria(panel(), '说明：识别参数').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent, /当前连接：.*跟随连接/, '具体原因放进同一个 ⓘ');
    assert.doesNotMatch(panel().textContent, /generateRaw|代理、中转|请求体覆盖/, '正常页面不显示代码词或长技术清单');
    // 三项长说明统一藏进一个小 ⓘ；实际值仍在摘要和输入框，说明保留外发、费用与默认值
    assert.equal(panel().findAll(n => hasCls(n, 'rc-smart-limit-help')).length, 0);
    const info = byAria(panel(), '说明：识别参数');
    assert.ok(info, 'one shared info button');
    const help = info.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(help.hidden, true);
    assert.match(help.textContent, /正文上限.*超长保留后段.*输入费用/);
    assert.match(help.textContent, /输出上限.*不影响角色回复/);
    assert.match(help.textContent, /输出自动.*留空自动、手填优先/);
    assert.match(help.textContent, /思考.*关闭可能降低识别准确率.*开启可能多等或计费/);
    assert.match(help.textContent, /超时.*不自动改用本地识别/);
    assert.match(help.textContent, /默认.*正文 20000 字符.*超时 180 秒/);
    // 精简：不再把三行原文打包成一大段
    assert.ok(help.textContent.length < 200, '识别参数说明精简');
    assert.doesNotMatch(panel().textContent, /旧版|沿用|改用新默认|每轮正文、输出与超时/);
    assert.deepEqual(panel().findAll(n => n.tagName === 'BUTTON').map(n => n.textContent), ['ⓘ', 'ⓘ', '恢复默认', '保存']);
    assert.deepEqual(values(), ['20000', '4096', '180']);
    const current = panel();
    type(0, '1234567890123456'); type(1, String(Number.MAX_SAFE_INTEGER)); type(2, '2147483');
    assert.ok(current === panel(), '输入期间不重建');
    assert.equal(ui.hasUnsavedWork(), true);
    assert.equal(api.calls.length, 0);
    ui.refresh();
    assert.ok('open' in panel().attributes, '宿主重绘保留展开状态');
    assert.deepEqual(values(), ['1234567890123456', '9007199254740991', '2147483']);
    assert.match(panel().children[0].textContent, /正文 20000 字/, '摘要仍是实际保存值');
    for (const [i, bad] of [[0, '0'], [0, '9007199254740992'], [1, '1.5'], [2, '2147484']]) {
        const before = values()[i];
        type(i, bad); byText(panel(), '保存').dispatch('click');
        assert.equal(api.calls.length, 0);
        assert.equal(values()[i], bad, '错误值仍可就地修改');
        assert.equal(panel().findAll(n => n.attributes.role === 'alert')[0].hidden, false);
        type(i, before);
    }
    byText(panel(), '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartInputChars: 1234567890123456, smartMaxTokens: Number.MAX_SAFE_INTEGER, smartTimeoutSeconds: 2147483 }]);
    assert.equal(ui.hasUnsavedWork(), false);
    assert.match(panel().children[0].textContent, /正文 1234567890123456 字/);
    byText(panel(), '恢复默认').dispatch('click'); await tick();
    const defaults = ['updateSettings', { smartInputChars: 20000, smartMaxTokens: null, smartTimeoutSeconds: 180, smartRetryCount: 0, smartThinkingLevel: null }];
    assert.deepEqual(api.calls.at(-1), defaults);
    assert.deepEqual(values(), ['20000', '4096', '180']);
    // 旧版存档（没写过正文上限、选过旧轮数）也直接显示新默认，不再提示旧版
    delete api.raw.settings.smartInputChars; api.raw.settings.smartRounds = 4; ui.refresh();
    assert.match(panel().children[0].textContent, /正文 20000 字/);
    assert.doesNotMatch(panel().textContent, /旧版|改用新默认/);
    type(2, '75'); byText(panel(), '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartTimeoutSeconds: 75 }], '只写改动的那一项');
    assert.equal(api.raw.settings.smartRounds, 4, '不改写旧轮数设置');
    ui.destroy();
});

test('思考档位：可控连接用小型原生下拉三档、与数值同草稿一次保存、关闭保留且恢复默认回高', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    api.getSmartThinkingSupport = () => { const level = api.raw.settings.smartThinkingLevel || 'high'; return { level, controllable: true, active: level !== 'off' }; };
    ui.open('settings');
    const panel = () => overlays(doc)[0].findAll(n => n.attributes['data-tell'] === 'smart-limits')[0];
    const open = () => { const p = panel(); if (!p.open) { p.open = true; p.dispatch('toggle'); } return panel(); };
    assert.match(panel().children[0].textContent, /思考 高（推荐）/, '缺省按推荐高档显示');
    assert.match(panel().children[0].textContent, /输出 16384 Token/);
    let p = open();
    const picker = () => byAria(p, '思考');
    const picked = () => picker().findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value;
    assert.equal(picker().tagName, 'SELECT', '原生小型下拉');
    assert.deepEqual(picker().findAll(n => n.tagName === 'OPTION').map(n => n.textContent), ['跟随连接', '高（推荐）', '低', '关闭']);
    assert.equal(picked(), 'high');
    assert.equal(byAria(p, '输出上限（Token）').value, '16384', '未手填输出显示自动跟随值');
    assert.ok(picker().closest('rc-thinking-field') === p.findAll(n => hasCls(n, 'rc-smart-limit-fields'))[0].children[3], '思考紧邻超时成对在同一行');
    assert.equal(p.findAll(n => hasCls(n, 'rc-smart-thinking-hint')).length, 0, '三行思考说明不再常驻');
    assert.match(byAria(p, '说明：识别参数').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0].textContent, /关闭可能降低识别准确率/);
    assert.equal(api.calls.length, 0, '查看不写设置');
    const timeout = byAria(p, '超时（秒）');
    timeout.value = '75'; timeout.dispatch('input');
    picker().value = 'low'; picker().dispatch('change');
    assert.equal(ui.hasUnsavedWork(), true);
    assert.equal(api.calls.length, 0, '下拉只改草稿不立即写');
    assert.match(p.children[0].textContent, /思考 高（推荐）/, '保存前摘要仍是实际值');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartTimeoutSeconds: 75, smartThinkingLevel: 'low' }], '数值与思考同组一次保存，不把自动输出写成手填');
    assert.equal(ui.hasUnsavedWork(), false);
    assert.equal(api.raw.settings.smartThinkingLevel, 'low');
    assert.equal(Object.hasOwn(api.raw.settings, 'smartMaxTokens'), false);
    assert.match(panel().children[0].textContent, /输出 16384 Token · 75 秒 · 思考 低/);
    // 明确关闭保存后，自动输出回到旧预算，关开智能与重绘都不覆盖。
    p = open(); byAria(p, '思考').value = 'off'; byAria(p, '思考').dispatch('change');
    assert.equal(byAria(p, '输出上限（Token）').value, '4096', '下拉关闭时自动输出预览与保存一致');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartThinkingLevel: 'off' }]);
    assert.equal(api.raw.settings.smartThinkingLevel, 'off');
    assert.match(panel().children[0].textContent, /输出 4096 Token · 75 秒 · 思考 关闭/);
    await api.updateSettings({ smartEnabled: false, smartAutoEnabled: false }); ui.refresh();
    await api.updateSettings({ smartEnabled: true, smartAutoEnabled: true }); ui.refresh();
    assert.equal(api.raw.settings.smartThinkingLevel, 'off', '关开智能不覆盖明确关闭');
    p = open(); assert.equal(picked(), 'off');
    assert.equal(byAria(p, '输出上限（Token）').value, '4096');
    // 未保存草稿关闭面板即丢弃，不改变实际档位。
    byAria(p, '思考').value = 'high'; byAria(p, '思考').dispatch('change');
    assert.equal(ui.hasUnsavedWork(), true);
    assert.equal(byAria(p, '输出上限（Token）').value, '16384');
    byText(overlays(doc)[0], '×').dispatch('click'); ui.open('settings');
    p = open(); assert.equal(picked(), 'off', '关闭面板丢弃草稿');
    assert.equal(api.raw.settings.smartThinkingLevel, 'off');
    // 恢复默认把思考交回连接（官方默认高），输出恢复自动跟随而不是写入固定手填值。
    byText(p, '恢复默认').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartInputChars: 20000, smartMaxTokens: null, smartTimeoutSeconds: 180, smartRetryCount: 0, smartThinkingLevel: null }]);
    assert.equal(api.raw.settings.smartThinkingLevel, null);
    assert.equal(byAria(panel(), '输出上限（Token）').value, '16384');
    ui.destroy();
});

test('思考自动输出预算：手填优先、切换连接不亮假档且保留草稿、全局重置/保存重载/摘要显示实际值', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    let controllable = true;
    api.getSmartThinkingSupport = () => { const level = api.raw.settings.smartThinkingLevel || 'high'; return { level, controllable, active: controllable && level !== 'off' }; };
    api.resetSettings = async () => { api.calls.push(['resetSettings']); Object.assign(api.raw.settings, { smartEnabled: false, smartAutoEnabled: false }); ui.refresh(); };
    ui.open('settings');
    const panel = () => overlays(doc)[0].findAll(n => n.attributes['data-tell'] === 'smart-limits')[0];
    const open = () => { const p = panel(); if (!p.open) { p.open = true; p.dispatch('toggle'); } return panel(); };
    let p = open();
    assert.match(p.children[0].textContent, /输出 16384 Token · 180 秒 · 思考 高（推荐）/);
    const output = () => byAria(p, '输出上限（Token）');
    assert.equal(output().value, '16384');
    // 手填输出草稿后切换思考档位，不被自动默认值覆盖；同一草稿一次保存。
    output().value = '8000'; output().dispatch('input');
    byAria(p, '思考').value = 'off'; byAria(p, '思考').dispatch('change');
    assert.equal(output().value, '8000', '手填输出草稿不被下拉切换覆盖');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartMaxTokens: 8000, smartThinkingLevel: 'off' }]);
    assert.equal(api.raw.settings.smartMaxTokens, 8000);
    assert.equal(api.raw.settings.smartThinkingLevel, 'off');
    assert.match(panel().children[0].textContent, /输出 8000 Token · 180 秒 · 思考 关闭/);
    // 已手填值时切换思考档位只写思考，不改写手填输出值。
    p = open(); byAria(p, '思考').value = 'high'; byAria(p, '思考').dispatch('change');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartThinkingLevel: 'high' }]);
    assert.equal(api.raw.settings.smartMaxTokens, 8000);
    assert.match(panel().children[0].textContent, /输出 8000 Token · 180 秒 · 思考 高（推荐）/);
    // 恢复默认后自动跟随高 = 16384（不写入 4096 手填值）。
    const reset = open(); byText(reset, '恢复默认').dispatch('click'); await tick();
    assert.equal(api.calls.at(-1)[1].smartMaxTokens, null);
    api.raw.settings.smartMaxTokens = null;
    assert.equal(byAria(panel(), '输出上限（Token）').value, '16384');
    // 切到不支持通道：仍可选偏好并显示实际跟随，自动输出按实际跟跟随显示 4096，已有草稿不丢；切回可控恢复草稿。
    p = open();
    const timeout = byAria(p, '超时（秒）'); timeout.value = '99'; timeout.dispatch('input');
    byAria(p, '思考').value = 'low'; byAria(p, '思考').dispatch('change');
    controllable = false; api.raw.settings.smartProfileId = 'other'; ui.refresh();
    p = open();
    assert.equal(byAria(p, '思考').tagName, 'SELECT', '不支持通道仍显示可选档位');
    assert.equal(byAria(p, '思考').findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value, 'low', '保留偏好草稿');
    assert.equal(p.findAll(n => hasCls(n, 'rc-smart-thinking-follow'))[0].textContent, '实际跟随连接');
    assert.equal(byAria(p, '输出上限（Token）').value, '4096', '不可控通道实际跟随连接，自动输出 4096');
    assert.equal(byAria(p, '超时（秒）').value, '99', '切换通道保留已有数值草稿');
    // 切回可控通道：保留思考草稿与数值草稿，未保存不写设置。
    controllable = true; api.raw.settings.smartProfileId = ''; ui.refresh();
    p = open();
    assert.equal(byAria(p, '思考').tagName, 'SELECT');
    assert.equal(byAria(p, '思考').findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value, 'low', '思考草稿未丢');
    assert.equal(byAria(p, '超时（秒）').value, '99');
    assert.equal(byAria(p, '输出上限（Token）').value, '16384', '自动输出随当前草稿档位显示');
    // 关闭面板丢弃草稿；全局重置设置保留已保存档位与输出自动跟随，不写参数。
    byText(overlays(doc)[0], '×').dispatch('click'); ui.open('settings');
    await api.updateSettings({ smartThinkingLevel: 'off', smartMaxTokens: 3072 });
    ui.refresh();
    const beforeReset = api.calls.length;
    await api.resetSettings();
    assert.equal(api.calls.at(-1)[0], 'resetSettings');
    assert.equal(api.raw.settings.smartThinkingLevel, 'off', '全局重置不改识别参数');
    assert.equal(api.raw.settings.smartMaxTokens, 3072, '全局重置不改手填输出');
    assert.equal(api.raw.settings.smartEnabled, false);
    await api.updateSettings({ smartEnabled: true, smartAutoEnabled: true }); ui.refresh();
    ui.open('settings');
    const afterReload = open();
    assert.match(afterReload.children[0].textContent, /输出 3072 Token · 180 秒 · 思考 关闭/);
    assert.equal(byAria(afterReload, '输出上限（Token）').value, '3072', '保存重载后显示实际手填值');
    assert.equal(byAria(afterReload, '思考').findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value, 'off');
    // 复制摘要写实际生效输出值（这里手填 3072）。
    let copied = '';
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async text => { copied = text; } } } });
    try {
        openAdvanced(doc); byAria(overlays(doc)[0], '复制诊断摘要').dispatch('click'); await tick(); await tick();
        assert.match(copied, /识别参数：正文 20000 · 输出 3072 · 超时 180 秒 · 思考 关闭/);
        assert.doesNotMatch(copied, /sk-|Bearer|https?:/);
    } finally { ui.destroy(); if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav); else delete globalThis.navigator; }
});

test('输出上限手填与自动区分：填相同值存为手填、留空恢复自动、清空后切档同存、不误判dirty', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    api.getSmartThinkingSupport = () => { const level = api.raw.settings.smartThinkingLevel || 'high'; return { level, controllable: true, active: level !== 'off' }; };
    ui.open('settings');
    const panel = () => overlays(doc)[0].findAll(n => n.attributes['data-tell'] === 'smart-limits')[0];
    const open = () => { const p = panel(); if (!p.open) { p.open = true; p.dispatch('toggle'); } return panel(); };
    let p = open();
    const output = () => byAria(p, '输出上限（Token）');
    const thinking = () => byAria(p, '思考');
    assert.equal(output().value, '16384', '未手填显示自动值');
    // 主动填入与自动显示相同的 16384：算未保存修改，并作为手填值保存，不被只切档位覆盖。
    output().value = '16384'; output().dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, '手填相同值也应标记未保存');
    thinking().value = 'off'; thinking().dispatch('change');
    assert.equal(output().value, '16384', '手填草稿不被自动 4096 覆盖');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartMaxTokens: 16384, smartThinkingLevel: 'off' }]);
    assert.equal(api.raw.settings.smartMaxTokens, 16384);
    assert.equal(api.raw.settings.smartThinkingLevel, 'off');
    // 关开智能与重绘/重载后，手填相同值仍保留，不重回自动。
    await api.updateSettings({ smartEnabled: false, smartAutoEnabled: false }); ui.refresh();
    await api.updateSettings({ smartEnabled: true, smartAutoEnabled: true }); ui.refresh();
    p = open();
    assert.equal(output().value, '16384');
    assert.match(p.children[0].textContent, /输出 16384 Token · 180 秒 · 思考 关闭/);
    // 清空已保存手填输出并切换思考后一次保存：恢复自动跟随且按新档位显示。
    output().value = ''; output().dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true);
    thinking().value = 'high'; thinking().dispatch('change');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartMaxTokens: null, smartThinkingLevel: 'high' }]);
    assert.equal(api.raw.settings.smartMaxTokens, null);
    assert.match(panel().children[0].textContent, /输出 16384 Token · 180 秒 · 思考 高（推荐）/);
    // 自动状态下清空输入框再切思考保存：同样恢复自动跟随，不报错也不存空值。
    p = open();
    output().value = ''; output().dispatch('input');
    thinking().value = 'off'; thinking().dispatch('change');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartMaxTokens: null, smartThinkingLevel: 'off' }]);
    assert.equal(api.raw.settings.smartMaxTokens, null);
    assert.equal(byAria(panel(), '输出上限（Token）').value, '4096', '清空后切关闭显示自动 4096');
    // 其他非法数值仍被拒绝，不会写成空/非法值。
    p = open();
    const before = api.calls.length;
    for (const bad of ['1.5', '0', '-1', 'abc']) {
        output().value = bad; output().dispatch('input');
        byText(p, '保存').dispatch('click');
        assert.equal(api.calls.length, before, bad + ' 被拒绝');
        assert.equal(p.findAll(n => n.attributes.role === 'alert')[0].hidden, false);
    }
    ui.destroy();
});

test('beta.3 思考偏好始终可保存：未选默认高，手选高保存偏好非有效档，不支持连接保存低并显示实际跟随', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    let controllable = false;
    api.getSmartThinkingSupport = () => { const level = api.raw.settings.smartThinkingLevel || 'high'; return { level, controllable, active: controllable && (level === 'high' || level === 'low') }; };
    ui.open('settings');
    const panel = () => overlays(doc)[0].findAll(n => n.attributes['data-tell'] === 'smart-limits')[0];
    const open = () => { const p = panel(); if (!p.open) { p.open = true; p.dispatch('toggle'); } return panel(); };
    let p = open();
    const picker = () => byAria(p, '思考');
    const output = () => byAria(p, '输出上限（Token）');
    assert.equal(picker().tagName, 'SELECT');
    assert.equal(picker().findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value, 'high', '未主动选显示默认高');
    const followNode = p.findAll(n => hasCls(n, 'rc-smart-thinking-follow'))[0];
    assert.equal(followNode.textContent, '实际跟随连接');
    assert.ok(hasCls(picker().parentNode, 'rc-thinking-control'));
    assert.equal(picker().parentNode.children[0], picker(), '选择框独占一行');
    assert.equal(picker().parentNode.children[1], followNode, '短状态放在控件下面，不挤占选择框');
    assert.equal(output().value, '4096', '不支持连接自动按实际跟随 4096');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const controlRule = /\.rc-thinking-control\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/flex-direction:\s*column/, /align-items:\s*stretch/, /gap:\s*4px/, /width:\s*100%/, /max-width:\s*100%/, /min-width:\s*0/]) assert.match(controlRule, re);
    const selectRule = /\.rc-thinking-control \.rc-smart-thinking\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/width:\s*100%/, /max-width:\s*100%/, /min-width:\s*0/]) assert.match(selectRule, re);
    const followRule = /\.rc-root \.rc-smart-limit-fields \.rc-smart-thinking-follow\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const re of [/display:\s*block/, /min-height:\s*0/, /white-space:\s*normal/, /overflow-wrap:\s*anywhere/, /line-height:\s*1\.25/]) assert.match(followRule, re);
    assert.match(/\.rc-smart-limit-fields\s*\{([^}]*)\}/.exec(css)?.[1] || '', /align-items:\s*start/, '同一行超时与思考输入框顶部对齐');
    assert.match(css, /@media \(max-width: 520px\) \{ \.rc-smart-limit-fields \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\); \} \}/, '320px 仍是可收缩的两列布局');
    // 未选过偏好时主动选高：比较偏好（null→high）而不是有效档高，保存偏好
    picker().value = 'high'; picker().dispatch('change');
    assert.equal(ui.hasUnsavedWork(), true, '主动选高应标记未保存');
    byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartThinkingLevel: 'high' }]);
    assert.equal(api.raw.settings.smartThinkingLevel, 'high');
    assert.match(panel().children[0].textContent, /思考 跟随连接/, '不支持时段要显示实际跟随');
    assert.equal(output().value, '4096');
    // 不支持连接仍能保存偏好低，摘要仍如实显示实际跟随
    p = open(); picker().value = 'low'; picker().dispatch('change'); byText(p, '保存').dispatch('click'); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { smartThinkingLevel: 'low' }]);
    assert.equal(api.raw.settings.smartThinkingLevel, 'low');
    assert.equal(panel().children[0].textContent.includes('实际跟随连接') || panel().findAll(n => hasCls(n, 'rc-smart-thinking-follow')).length === 1, true);
    assert.equal(output().value, '4096');
    // 切回支持连接：已保存偏好低真实生效，自动输出 16384，不再显示实际跟随短状态
    controllable = true; ui.refresh(); p = open();
    assert.equal(picker().findAll(n => n.tagName === 'OPTION').find(n => n.selected)?.value, 'low');
    assert.match(panel().children[0].textContent, /思考 低/);
    assert.equal(panel().findAll(n => hasCls(n, 'rc-smart-thinking-follow')).length, 0);
    assert.equal(output().value, '16384');
    // 恢复默认回高（null 偏好），继续按默认高自动 16384
    byText(p, '恢复默认').dispatch('click'); await tick();
    assert.equal(api.raw.settings.smartThinkingLevel, null);
    assert.equal(panel().children[0].textContent.includes('思考 高（推荐）'), true);
    assert.equal(output().value, '16384');
    ui.destroy();
});

test('最近识别区分过期原因、明确否定、真实接手和正文截取', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    const recent = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-smart-recent'))[0];
    recent().open = true; recent().dispatch('toggle');
    for (const [reason, text] of Object.entries({
        reply: '原回复已变化（旧记录未区分原因）', edited: '原回复正文已改写', deleted: '原回复已删除', swipe: '原回复已换页',
        hidden: '原回复已隐藏', meta: '原回复的楼层标识已变化', prefix: '本轮或旧记录的依据已变化', date: '日期设置或开场时间已变化',
        chat: '已切换聊天、角色或人设', connection: '连接或模型已变化', settings: '识别设置已变化', changed: '聊天或识别设置已变化',
        unmatched: '当前回复没有可确认的识别结果',
    })) {
        api.raw.smartStatus = { kind: 'stale', reason }; ui.refresh();
        assert.equal(recent().findAll(n => hasCls(n, 'rc-smart-outcome'))[0].textContent, `${text}，这次结果未写入。`);
        assert.doesNotMatch(recent().textContent, /未识别到亲密|本地接手|未采用/);
    }
    recent().open = false; recent().dispatch('toggle');
    assert.equal(recent().children[0].textContent, '最近识别 · 当前回复未识别');
    assert.doesNotMatch(recent().children[0].textContent, /没有可确认|未写入|改写/);
    recent().open = true; recent().dispatch('toggle');
    assert.match(recent().textContent, /当前回复没有可确认的识别结果.*结果未写入/);
    api.raw.smartStatus = { kind: 'pending', reason: 'edited', rows: [{ key: 'weather', value: '旧天气', status: 'updated' }], localFallback: true, truncated: true, inputChars: 23700 }; ui.refresh();
    assert.equal(recent().findAll(n => hasCls(n, 'rc-smart-outcome'))[0].textContent, '识别中');
    assert.doesNotMatch(recent().textContent, /旧天气|原回复正文已改写|结果未写入|本地接手|23700|截取/, 'pending never exposes stale result fields');
    recent().open = false; recent().dispatch('toggle');
    assert.equal(recent().children[0].textContent, '最近识别 · 识别中');
    recent().open = true; recent().dispatch('toggle');
    api.raw.smartStatus = { kind: 'failed', detailVersion: 1, reason: 'timeout', localFallback: true, intimacy: 'none', truncated: true, inputChars: 23700,
        intimacyDetails: [
            { actor: 'player', source: 'local', verdict: 'none' },
            { actor: 'character', source: 'local', verdict: 'none' },
        ] }; ui.refresh();
    assert.match(recent().textContent, /失败：等待超时.*玩家输入 · 本地接手 · 本地未找到.*角色回复 · 本地接手 · 本地未找到.*本轮用于识别的正文：23700 字符.*已截取/);
    assert.doesNotMatch(recent().textContent, /未识别到亲密/);
    api.raw.smartStatus = { kind: 'failed', reason: 'auth', localFallback: 'true' }; ui.refresh();
    assert.doesNotMatch(recent().textContent, /本地接手|本轮用于识别的正文|未识别到亲密/);
    api.raw.smartStatus = { kind: 'ok', localFallback: true, intimacy: 'none' }; ui.refresh();
    assert.match(recent().textContent, /旧摘要 · 亲密由本地接手 · 本地未找到（反映当时识别）/);
    assert.doesNotMatch(recent().textContent, /未识别到亲密/, '本地没找到线索不是智能否定');
    api.raw.smartStatus = { kind: 'ok', intimacy: 'none', rows: [{ key: 'date', status: 'ignored', value: '5月12日' }] }; ui.refresh();
    assert.match(recent().textContent, /日期识别值未写入5月12日.*未识别到亲密/);
    assert.doesNotMatch(recent().textContent, /本地接手|未采用|已截取/);
    api.raw.smartStatus = {kind:'ok',partial:true,rows:[{key:'weather',status:'updated',value:'晴'}]}; ui.refresh();
    assert.match(recent().textContent,/回复被截断.*天气已更新晴/);
    recent().open=false;recent().dispatch('toggle');assert.match(recent().textContent,/部分返回/);
    api.raw.smartStatus={kind:'ok',localOnly:true,rows:[{key:'weather',status:'local',value:'雨后'},{key:'indoor',status:'local',value:'24°'}]};ui.refresh();
    assert.match(recent().textContent,/本地读取/);recent().open=true;recent().dispatch('toggle');
    assert.match(recent().textContent,/未请求接口.*天气状态栏雨后.*室内温度状态栏24°/);
    assert.doesNotMatch(recent().textContent,/识别成功|未给出/);
    ui.destroy();
});

test('最近识别按亲密细项显示实际记录、模型差异、失败接手和旧摘要', () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    const recent = () => overlays(doc)[0].findAll(n => hasCls(n, 'rc-smart-recent'))[0];
    recent().open = true; recent().dispatch('toggle');
    api.raw.smartStatus = {
        kind: 'ok', detailVersion: 1,
        intimacyDetails: [
            { actor: 'player', source: 'smart', verdict: 'recorded', modelVerdict: 'yes', modelProtection: true, recordedProtection: true, recordSource: 'smart' },
            { actor: 'character', source: 'smart', verdict: 'none', modelVerdict: 'none', recordedProtection: false, recordSource: 'story' },
        ],
        rows: [
            { key: 'date', value: '6月11日', status: 'updated' },
            { key: 'weather', value: '晴', status: 'ignored' },
        ],
        effectiveRows: [
            { key: 'date', value: '6月11日', source: 'existing' },
            { key: 'weather', value: '雨后', source: 'fixed' },
            { key: 'outdoor', value: '18°', source: 'simulated' },
        ],
    };
    ui.refresh();
    assert.match(recent().textContent, /玩家输入 · 模型判发生 · 已记录 · 有措施/);
    assert.match(recent().textContent, /角色回复 · 模型判未发生 · 原本地记录保留 · 无措施/);
    const note = recent().findAll(n => hasCls(n, 'rc-smart-intimacy-note'));
    assert.equal(note.length, 1, 'both lines of one round get one shared explanation');
    assert.equal(note[0].attributes['data-key'], 'intimacy-note');
    assert.match(note[0].textContent, /同一轮的玩家输入和角色回复各单独判断一次亲密，每段是否记入看该行结果，两段都可能有新的记录/);
    assert.ok(note[0].parentNode === recent().findAll(n => hasCls(n, 'rc-smart-recent-body'))[0], 'note sits with the actual judgment rows');
    assert.match(recent().textContent, /日期当时保留6月11日/);
    assert.equal((recent().textContent.match(/6月11日/g) || []).length, 1, 'actual values share one row with their source');
    assert.match(recent().textContent, /天气当时状态栏雨后 · 模型晴未采用/);
    assert.match(recent().textContent, /室外温度月信推算18°/);
    assert.doesNotMatch(recent().textContent, /智能成功/);

    api.raw.smartStatus = { kind: 'ok', detailVersion: 1, intimacyDetails: [
        { actor: 'player', source: 'smart', verdict: 'not-written', modelVerdict: 'yes' },
    ] }; ui.refresh();
    assert.match(recent().textContent, /模型判发生 · 未记（本段未写明发生）/);
    assert.equal(recent().findAll(n => hasCls(n, 'rc-smart-intimacy-note')).length, 0, 'a single segment gets no two-line note');

    api.raw.smartStatus = {
        kind: 'failed', reason: 'timeout', detailVersion: 1,
        intimacyDetails: [{ actor: 'character', source: 'local', verdict: 'recorded', modelVerdict: 'missing', recordedProtection: null, recordSource: 'story' }],
        rows: [{ key: 'date', value: '6月11日', status: 'local' }],
        effectiveRows: [{ key: 'date', value: '6月11日', source: 'fixed' }],
    };
    ui.refresh();
    assert.match(recent().textContent, /识别失败：等待超时/);
    assert.match(recent().textContent, /角色回复 · 本地接手 · 模型漏项 · 已记录 · 措施未写明/);
    assert.match(recent().textContent, /日期当时状态栏6月11日/);

    api.raw.smartStatus = { kind: 'failed', detailVersion: 1, reason: 'timeout', effectiveUnavailable: 'later-replies' }; ui.refresh();
    assert.match(recent().textContent, /后面已有新回复，这轮的日期与天候未能核实/);

    api.raw.smartStatus = { kind: 'ok', intimacy: 'recorded' }; ui.refresh();
    assert.match(recent().textContent, /旧摘要 · 亲密已记录（反映当时识别）/);
    recent().open = false; recent().dispatch('toggle');
    api.raw.smartStatus = { kind: 'ok', detailUnavailable: true }; ui.refresh();
    assert.equal(recent().children[0].textContent, '最近识别 · 详情不可用');
    recent().open = true; recent().dispatch('toggle');
    assert.match(recent().textContent, /详情不可用（结果仍可复用）/);
    assert.doesNotMatch(recent().textContent, /旧摘要|识别成功/);
    ui.destroy();
});

test('最近识别 is separate from connection testing and 故障排查 keeps sending checks', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.smartStatus = { kind: 'failed', reason: 'auth', error: 'HTTP 401 回显 sk-raw' }; });
    const d = deferred(); let tests = 0;
    api.testSmartConnection = () => { tests++; api.calls.push(['testSmartConnection']); return d.p; };
    ui.open('settings');
    const ov = () => overlays(doc)[0];
    assert.equal(ov().findAll(n => n.attributes['aria-label'] === '读取范围').length, 0, 'no range selector');
    assert.equal(labelInput(ov(), '轮数'), undefined, 'no custom round draft');
    assert.doesNotMatch(ov().textContent, /最近 4 条|自定义轮数/);
    assert.match(byAria(ov(), '说明：智能识别').parentNode.textContent, /每轮内容通常分两次发给所选模型，可能计费/);
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'), 'opening never rewrites');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-smart-cost'))[0].textContent, '可能计费');
    assert.match(byAria(ov(), '说明：测试连接').parentNode.textContent, /仅发一条示例消息.*不会发送真实聊天内容.*可能产生一次费用/);
    const recent = () => ov().findAll(n => hasCls(n, 'rc-smart-recent'))[0];
    assert.equal(recent().children[0].textContent, '最近识别 · 旧摘要 · 识别失败');
    recent().open = true; recent().dispatch('toggle');
    assert.match(recent().textContent, /识别失败：鉴权失败（密钥或权限）/);
    assert.doesNotMatch(recent().textContent, /HTTP 401|sk-raw/, 'recognition status never shows raw errors');
    api.raw.smartStatus = null; ui.refresh();
    assert.match(recent().textContent, /暂无结果/);
    api.raw.smartStatus = { kind: 'failed', reason: 'auth', error: 'HTTP 401 回显 sk-raw' }; ui.refresh();
    byText(ov(), '测试连接').dispatch('click');
    await tick();
    byText(ov(), '测试连接').dispatch('click');
    await tick();
    assert.equal(tests, 1, 'a running test ignores repeat clicks');
    assert.match(ov().textContent, /测试中/);
    d.resolve({ status: 'format' });
    await tick(); await tick();
    const testLine = () => byText(ov(), '测试连接').parentNode;
    assert.equal(testLine().children.find(n => hasCls(n, 'rc-smart-testres'))?.textContent, '已连接');
    assert.equal(testLine().parentNode.children[1].textContent, '返回格式不对');
    api.testSmartConnection = async () => ({ status: 'failed', reason: 'network', message: 'raw https://x.example sk-raw' });
    byText(ov(), '测试连接').dispatch('click');
    await tick(); await tick();
    assert.equal(testLine().parentNode.children[1].textContent, '连接失败：连不上（网络或跨域）');
    api.testSmartConnection = async () => ({ status: 'failed', reason: 'timeout', message: 'sk-raw' });
    byText(ov(), '测试连接').dispatch('click');
    await tick(); await tick();
    assert.match(ov().textContent, /连接失败：等待超时/);
    assert.doesNotMatch(ov().textContent, /x\.example|sk-raw/, 'raw error text never shown');
    assert.match(recent().textContent, /失败：鉴权失败/, 'connection test result does not replace recognition status');
    const adv = openAdvanced(doc);
    const heads = adv.findAll(n => hasCls(n, 'rc-adv-head')).map(n => n.textContent);
    assert.deepEqual(heads, ['发送内容核对']);
    assert.equal(adv.findAll(n => hasCls(n, 'rc-smart-status')).length, 0, 'recognition status is not duplicated in diagnostics');
    api.raw.smartStatus = { kind: 'ok', intimacy: 'recorded', truncated: true, rows: [
        { key: 'date', value: '5月12日', status: 'updated' },
        { key: 'region', value: '', status: 'absent' },
        { key: 'weather', value: '多云', status: 'same' },
        { key: 'outdoor', value: '18°', status: 'received' },
        { key: 'indoor', value: '', status: 'locked' },
        { key: 'events', value: '', status: 'disabled' },
        { key: 'protection', value: '已说明', status: 'updated' },
    ] }; ui.refresh();
    const result = recent();
    assert.equal(result.children[0].textContent, '最近识别');
    assert.equal(result.findAll(n => hasCls(n, 'rc-smart-outcome'))[0].textContent, '旧摘要 · 识别成功');
    for (const text of ['日期已更新5月12日', '地区未给出', '天气无变化多云', '室外温度已识别18°', '室内温度手动锁定', '纪念日未启用', '措施已更新已说明', '亲密已记录', '本轮内容过长，已截取后段识别。']) assert.match(result.textContent.replace(/\s/g, ''), new RegExp(text));
    assert.doesNotMatch(result.textContent, /省略.*轮/);
    result.dispatch('toggle');
    assert.ok(overlays(doc)[0].contains(result), 'native toggle emitted for a rebuilt open details does not redraw');
    api.raw.smartStatus = { kind: 'failed', reason: 'server' }; ui.refresh();
    assert.match(recent().textContent, /失败：上游服务异常/);
    api.raw.smartStatus = { kind: 'failed', reason: 'other' }; ui.refresh();
    assert.match(recent().textContent, /失败：原因暂不明确/);
    assert.doesNotMatch(recent().textContent, /设置有问题/);
    for (const [reason, text] of [['emptyReply', '未返回可用正文，原因不明'], ['reasoningOnly', '只返回了思考，没有正文'], ['filtered', '接口已过滤或拒绝生成'], ['truncated', '输出达到上限，未生成完整结果'], ['format', '返回格式不符'], ['timeout', '等待超时']]) {
        api.raw.smartStatus = { kind: 'failed', reason }; ui.refresh();
        assert.ok(recent().textContent.includes(text));
    }
});

test('已保存的 2048 输出额度保持不变，改其他参数不会覆盖它', async () => {
    const {doc,api,ui}=setup(s=>{s.settings.onboardingDone=true;s.settings.smartEnabled=true;s.settings.smartAutoEnabled=true;s.settings.smartMaxTokens=2048;});
    ui.open('settings'); const panel=()=>overlays(doc)[0].findAll(n=>n.attributes['data-tell']==='smart-limits')[0];
    assert.match(panel().children[0].textContent,/输出 2048 Token/);assert.equal(api.calls.length,0);
    panel().open=true;panel().dispatch('toggle');
    const input=byAria(panel(),'超时（秒）');input.value='75';input.dispatch('input');
    byText(panel(),'保存').dispatch('click');await tick();
    assert.deepEqual(api.calls.at(-1),['updateSettings',{smartTimeoutSeconds:75}]);
    assert.equal(api.raw.settings.smartMaxTokens,2048);ui.destroy();
});

test('空响应分类在测试、最近识别和摘要中统一且不带原始内容', async () => {
    const secret = '合成推理与密钥 sk-example';
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; });
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator'); let copied = '';
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async text => { copied = text; } } } });
    try {
        api.testSmartConnection = async () => ({status:'failed',reason:'other'});
        ui.open('settings'); const ov = () => overlays(doc)[0];
        const cases = [['emptyReply','未返回可用正文，原因不明'], ['reasoningOnly','只返回了思考，没有正文'], ['filtered','接口已过滤或拒绝生成'], ['truncated','输出达到上限，未生成完整结果']];
        for (const [reason, text] of cases) {
            api.raw.smartStatus = { kind:'failed', detailVersion:1, reason, error:secret }; ui.refresh();
            const recent = ov().findAll(n => hasCls(n,'rc-smart-recent'))[0]; recent.open = true; recent.dispatch('toggle');
            assert.ok(ov().textContent.includes(text), reason+' recent status');
            api.testSmartConnection = async () => ({status:'failed',reason,message:secret});
            byText(ov(),'测试连接').dispatch('click'); await tick(); await tick();
            assert.ok(ov().textContent.includes(text), reason+' connection test');
            assert.doesNotMatch(ov().textContent,/合成推理与密钥|sk-example/);
            openAdvanced(doc); byAria(ov(),'复制诊断摘要').dispatch('click'); await tick(); await tick();
            assert.ok(copied.includes(text), reason+' diagnostic'); assert.doesNotMatch(copied,/合成推理与密钥|sk-example/);
        }
    } finally { ui.destroy(); if (prevNav) Object.defineProperty(globalThis,'navigator',prevNav); else delete globalThis.navigator; }
});

// ---------- 重要更新提示（宿主 getRecognitionUpdateNotice / acknowledgeRecognitionUpdate） ----------
function noticeApi(api, notice) {
    const state = { notice, acks: 0, failNext: 0, gets: 0 };
    api.getRecognitionUpdateNotice = () => { state.gets++; return state.notice; };
    api.acknowledgeRecognitionUpdate = () => {
        state.acks++;
        if (state.failNext > 0) { state.failNext--; return false; }
        state.notice = null;
        return true;
    };
    return state;
}
const recNotice = doc => doc.body.findAll(n => hasCls(n, 'rc-recnotice'))[0] || null;

test('0.1.46 重要更新提示：智能开或关的旧账号看到同一份内容，两个选择；保持原样不改设置、只确认一次、不重复弹', async () => {
    const texts = [];
    for (const smart of [false, true]) {
        const t = setupReal(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = smart; s.settings.smartAutoEnabled = smart; });
        const before = structuredClone(t.api.raw.settings);
        const state = noticeApi(t.api, { smartEnabled: smart, busy: false });
        t.ui.refresh();
        const sheet = recNotice(t.doc);
        assert.ok(sheet, '旧账号看到更新提示');
        assert.equal(sheet.attributes['data-smart'], undefined, '不再按智能开关分两套');
        assert.ok(sheet.querySelector('rc-recnotice-keep') && sheet.querySelector('rc-recnotice-birthdays'), '两种选择');
        for (const old of ['rc-recnotice-local', 'rc-recnotice-config', 'rc-recnotice-ok']) assert.equal(sheet.querySelector(old), null, '旧按钮不再出现：' + old);
        assert.equal(byText(sheet, '保持原样')?.textContent, '保持原样');
        assert.equal(byText(sheet, '生日也告诉角色')?.textContent, '生日也告诉角色');
        assert.match(sheet.textContent, /纪念日照常记。只有在日历里打开「告诉角色」，才会发给角色。/);
        assert.match(sheet.textContent, /从角色卡和你的人设里读到的生日，默认只给你看/);
        assert.match(sheet.textContent, /两个选择都不会替你打开「告诉角色」/);
        assert.match(sheet.textContent, /默认起算日/);
        assert.doesNotMatch(sheet.textContent, /智能识别|DeepSeek|本地识别|开场/, '不写识别方式或开场相关的话');
        texts.push(sheet.textContent);
        assert.equal(state.acks, 1, '弹层真正显示后确认已读');
        byText(sheet, '保持原样').dispatch('click');
        await tick();
        assert.equal(state.acks, 1, '关闭不重复确认');
        assert.deepEqual(t.api.calls, [], '保持原样不改设置、不发请求');
        assert.deepEqual(t.api.raw.settings, before);
        t.ui.refresh(); t.ui.refresh();
        assert.equal(document.body.findAll(n => hasCls(n, 'rc-recnotice')).length, 0, '已读后刷新不再弹');
        t.ui.destroy();
    }
    assert.equal(texts[0], texts[1], '所有人同一份内容');
});

test('0.1.46 重要更新提示：生日也告诉角色只写 includeBirthdays，不动告诉角色开关和方式；告诉角色开或关都是同一份文案；× 与遮罩不改设置', async () => {
    const t = setupReal(s => { s.settings.onboardingDone = true; s.settings.anniversaries = { enabled: true, mode: 'custom', customInstruction: 'x', templates: { custom: 'y' } }; });
    const state = noticeApi(t.api, { smartEnabled: false, busy: false });
    t.ui.refresh();
    const sheet = recNotice(t.doc);
    const onText = sheet.textContent;
    byText(sheet, '生日也告诉角色').dispatch('click');
    await tick();
    assert.equal(state.acks, 1);
    assert.deepEqual(t.api.calls, [['updateSettings', { anniversaries: { enabled: true, mode: 'custom', customInstruction: 'x', templates: { custom: 'y' }, includeBirthdays: true } }]]);
    assert.equal(recNotice(t.doc), null, '选完即关');
    t.ui.destroy();

    // 旧设置关着：同一份文案和按钮；选了也不打开
    const off = setupReal(s => { s.settings.onboardingDone = true; s.settings.anniversaries = { enabled: false, mode: 'notice' }; });
    noticeApi(off.api, { smartEnabled: true, busy: false });
    off.ui.refresh();
    const offSheet = recNotice(off.doc);
    assert.equal(offSheet.textContent, onText, '不按告诉角色开关分稿');
    byText(offSheet, '生日也告诉角色').dispatch('click');
    await tick();
    assert.equal(off.api.raw.settings.anniversaries.enabled, false, '绝不自动打开');
    assert.equal(off.api.raw.settings.anniversaries.mode, 'notice');
    assert.equal(off.api.raw.settings.anniversaries.includeBirthdays, true);
    off.ui.destroy();

    // × 关闭：已读但不改设置
    const x = setupReal(s => { s.settings.onboardingDone = true; });
    const xs = noticeApi(x.api, { smartEnabled: false, busy: false });
    x.ui.refresh();
    byAria(recNotice(x.doc), '关闭').dispatch('click');
    await tick();
    assert.equal(xs.acks, 1);
    assert.deepEqual(x.api.calls, [], '× 不改设置');
    assert.equal(recNotice(x.doc), null);
    x.ui.destroy();

    // 原生弹窗失败后的备用弹层：点遮罩关闭，同样不改设置
    const m = setupReal(s => { s.settings.onboardingDone = true; });
    installNativePopup(m.doc, { failShow: true });
    noticeApi(m.api, { smartEnabled: false, busy: false });
    m.ui.refresh(); await tick();
    const layer = m.doc.body.findAll(n => hasCls(n, 'rc-recnotice-layer'))[0];
    assert.ok(layer);
    assert.equal(layer.attributes['aria-label'], '潮汐月信已更新');
    layer.dispatch('click');
    await tick();
    assert.equal(m.doc.body.findAll(n => hasCls(n, 'rc-recnotice-layer')).length, 0, '点遮罩关闭');
    assert.deepEqual(m.api.calls, [], '遮罩关闭不改设置');
    m.ui.destroy();
});

test('重要更新提示：busy/输入草稿时让开，关闭失败可重试，原生 Popup 与异步失败回退只弹一次', async () => {
    const t = setupReal(s => { s.settings.onboardingDone = true; });
    const state = noticeApi(t.api, { smartEnabled: false, busy: true });
    t.ui.refresh();
    assert.equal(recNotice(t.doc), null, 'busy 暂时不弹');
    state.notice = { smartEnabled: false, busy: false };
    const previousActive = t.doc.activeElement;
    const input = t.doc.createElement('input');
    input.setAttribute('id', 'draft_input');
    t.doc.activeElement = input;
    t.ui.refresh();
    assert.equal(recNotice(t.doc), null, '输入草稿时不打扰');
    t.doc.activeElement = previousActive;
    t.ui.refresh();
    assert.ok(recNotice(t.doc), '让开后显示');
    t.ui.destroy();
    assert.equal(document.body.findAll(n => hasCls(n, 'rc-recnotice')).length, 0);

    // 保存失败：关闭时再试一次，不假装已读
    const tf = setupReal(s => { s.settings.onboardingDone = true; });
    const failState = noticeApi(tf.api, { smartEnabled: false, busy: false });
    failState.failNext = 1;
    tf.ui.refresh();
    assert.equal(failState.acks, 1, '显示确认尝试一次');
    tf.ui.refresh();
    assert.equal(document.body.findAll(n => hasCls(n, 'rc-recnotice')).length, 1, '打开期间刷新不叠加第二层');
    byText(recNotice(tf.doc), '保持原样').dispatch('click');
    await tick();
    assert.equal(failState.acks, 2, '保存失败后关闭再重试');
    assert.equal(recNotice(tf.doc), null);
    tf.ui.destroy();

    // 原生 Popup 正常挂载：真正打开后确认，刷新不再重复
    const tn = setupReal(s => { s.settings.onboardingDone = true; });
    const pops = installNativePopup(tn.doc);
    const nativeState = noticeApi(tn.api, { smartEnabled: true, busy: false });
    tn.ui.refresh(); await tick();
    assert.equal(pops.length, 1);
    assert.ok(pops[0].content.querySelector?.('.rc-recnotice') || pops[0].content.findAll(n => hasCls(n, 'rc-recnotice')).length === 1, '原生 Popup 承载更新提示');
    assert.equal(nativeState.acks, 0, '仅创建还没确认真正打开时不急着记已读');
    pops[0].dlg.open = true;
    await new Promise(r => setTimeout(r, 320));
    assert.equal(nativeState.acks, 1, '原生真正打开后确认已读');
    tn.ui.refresh(); await tick();
    assert.equal(pops.length, 1, '原生打开期间刷新不重复弹');
    pops[0].complete({});
    await tick(); await tick();
    assert.equal(nativeState.acks, 1, '正常关闭不重复确认');
    tn.ui.refresh(); await tick();
    assert.equal(pops.created.length, 1, '关闭后刷新不再弹');
    tn.ui.destroy();

    // 原生未挂载/show 失败：不消费、改走备用 dialog 一次
    const ta = setupReal(s => { s.settings.onboardingDone = true; });
    installNativePopup(ta.doc, { failShow: true });
    const failPopup = noticeApi(ta.api, { smartEnabled: false, busy: false });
    ta.ui.refresh(); await tick();
    const layer = ta.doc.body.findAll(n => hasCls(n, 'rc-recnotice-layer'))[0];
    assert.ok(layer && layer.querySelector('rc-recnotice'), '原生失败后用备用弹层显示一次');
    assert.equal(failPopup.acks, 1, '备用弹层挂载后才确认');
    ta.ui.refresh(); await tick();
    assert.equal(ta.doc.body.findAll(n => hasCls(n, 'rc-recnotice-layer')).length, 1, '回退弹层不重复');
    byText(layer, '保持原样').dispatch('click');
    await tick();
    assert.equal(ta.doc.body.findAll(n => hasCls(n, 'rc-recnotice-layer')).length, 0);
    ta.ui.destroy();
});

test('重要更新提示：新手引导期间不叠加，仍走原引导入口', async () => {
    const t = setupReal(s => { s.settings.onboardingDone = false; });
    let gets = 0;
    noticeApi(t.api, { smartEnabled: false, busy: false });
    const orig = t.api.getRecognitionUpdateNotice;
    t.api.getRecognitionUpdateNotice = () => { gets++; return orig(); };
    t.ui.refresh();
    assert.equal(recNotice(t.doc), null, '未完成引导不弹更新提示');
    assert.ok(obCard(t.doc), '仍走原引导入口');
    assert.equal(t.api.calls.length, 0, '不写设置、不发请求');
    t.ui.destroy();
});

test('0.1.46 重要更新提示：新装只看引导，保存、跳过或重看引导后都不补弹', async () => {
    for (const action of ['跳过', '保存并开始']) {
        const t = setupReal(s => { s.settings.onboardingDone = false; });
        // 即使宿主一时还报有提示，这次看过引导的也不再弹（宿主随完成引导记已读）
        const state = noticeApi(t.api, { smartEnabled: false, busy: false });
        t.ui.refresh();
        assert.equal(recNotice(t.doc), null, '引导期间不弹');
        byText(obCard(t.doc), action).dispatch('click');
        await tick(); await tick();
        t.ui.refresh(); await tick();
        assert.equal(t.api.raw.settings.onboardingDone, true, action + '后已完成引导');
        assert.equal(t.doc.body.findAll(n => hasCls(n, 'rc-recnotice')).length, 0, action + '后不补弹更新提示');
        assert.equal(state.acks, 0, '没显示就不记已读');
        t.ui.destroy();
    }
    // 老用户从设置里重看引导：跳过后也不补弹
    const r = setupReal(s => { s.settings.onboardingDone = true; });
    const rs = noticeApi(r.api, { smartEnabled: true, busy: true });
    r.ui.refresh();
    assert.equal(recNotice(r.doc), null, '忙时先不弹');
    r.ui.open('settings');
    byText(overlays(r.doc)[0] || topDialog(r.doc), '重新看引导').dispatch('click');
    await tick(); await tick();
    byText(obCard(r.doc), '跳过').dispatch('click');
    await tick(); await tick();
    rs.notice = { smartEnabled: true, busy: false };
    r.ui.refresh(); await tick();
    assert.equal(r.doc.body.findAll(n => hasCls(n, 'rc-recnotice')).length, 0, '重看引导后不补弹');
    r.ui.destroy();
});

test('0.1.41-beta.4 纪念日与亲密浮层: 生日来源两行同构对齐在固定顶部，记录列表与告诉角色在中间滚动区，行尾铅笔/垃圾桶', async () => {
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; s.birthdayReads = { card: 'found', persona: 'none' };
        s.events = [{ id: 'card-birthday-x', title: '乙生日', date: '2025-03-14', type: 'birthday', source: 'card' },
            { id: 'card-birthday-x', title: '乙生日', date: '2025-03-14', type: 'birthday', source: 'card' },
            { id: 'm1', title: '初遇', date: '2025-02-01', type: 'first_meet', source: 'manual' }]; });
    ui.open('calendar');
    const sheet = () => annSheet(doc);
    const s0 = sheet();
    const kids = s0.children;
    const bdayIdx = kids.findIndex(n => hasCls(n, 'rc-bday-fixed')), listIdx = kids.findIndex(n => hasCls(n, 'rc-ann'));
    assert.ok(bdayIdx >= 0 && listIdx > bdayIdx, 'fixed birthday block above anniversary list container');
    const list = kids[listIdx];
    const firstItemIdx = list.children.findIndex(n => hasCls(n, 'rc-item')), tellIdx = list.children.findIndex(n => hasCls(n, 'rc-ann-tell'));
    assert.ok(firstItemIdx >= 0 && tellIdx > firstItemIdx, 'records above 告诉角色 inside list');
    const g = s0.findAll(n => hasCls(n, 'rc-card-bday'))[0];
    const pair = g.findAll(n => hasCls(n, 'rc-bday-pair'))[0];
    assert.deepEqual(pair.findAll(n => hasCls(n, 'rc-switch-text')).map(n => n.textContent), ['读取角色卡生日', '读取我的人设生日'], 'two rows top to bottom');
    assert.equal(pair.findAll(n => n.getAttribute('data-bday-pencil')).length, 2, 'two pencil buttons');
    assert.equal(g.findAll(n => n.tagName === 'LABEL' && n.findAll(x => x.tagName === 'BUTTON').length > 0).length, 0, 'no button nested inside switch label');
    const statuses = pair.findAll(n => hasCls(n, 'rc-bday-status')).map(n => n.textContent);
    assert.deepEqual(statuses, ['3月14日', '未读到'], 'status column texts aligned without 改');
    assert.ok(pair.findAll(n => hasCls(n, 'rc-bday-status')).every(n => n.tagName !== 'BUTTON') && pair.findAll(n => n.tagName === 'BUTTON').length === 3, '2 pencil buttons + 1 info button; status is plain text not button');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-bday-pair\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-template-columns:\s*minmax\(0, 1fr\) 58px 32px 22px/, 'shared column grid for both rows');
    assert.ok(labelInput(g, '读取角色卡生日') && labelInput(g, '读取我的人设生日'), 'both switches in group');
    assert.match(g.textContent, /读取角色卡生日[\s\S]*3月14日[\s\S]*读取我的人设生日[\s\S]*未读到/);
    assert.equal(list.findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('乙生日')).length, 1, 'listed once');
    assert.ok(list.findAll(n => hasCls(n, 'rc-ev-edit-btn')).length >= 1 && list.findAll(n => hasCls(n, 'rc-ev-del-btn')).length >= 1, 'pencil and trash icons on rows');
    const fold = list.findAll(n => n.tagName === 'DETAILS' && n.attributes['data-tell'] === 'tell:anniversaries')[0];
    assert.equal(fold.findAll(n => hasCls(n, 'rc-tell-k'))[0].textContent, '告诉角色', 'inside the 纪念日 sheet the fold says 告诉角色');
    assert.equal(fold.findAll(n => n.tagName === 'SUMMARY')[0].attributes['aria-label'], '告诉角色纪念日：会告诉', 'screen readers still hear what is told');
    assert.doesNotMatch(fold.findAll(n => n.tagName === 'SUMMARY')[0].textContent, /生日/, 'the folded row never claims birthdays are left out');
    assert.match(fold.textContent, /剧情今天是纪念日或你记下的生日时告诉角色；从角色卡和人设读到的生日只给你看。/, 'tell on: sources told apart where it is expanded');
    assert.ok(fold.findAll(n => hasCls(n, 'rc-ann-bdays'))[0], 'one-tap entry to include them in place');
    api.raw.settings.personaBirthday = false; ui.refresh();
    assert.match(sheet().findAll(n => hasCls(n, 'rc-card-bday'))[0].textContent, /读取我的人设生日[\s\S]*已关闭/, 'off and not found read differently');
    const titles = [];
    for (const kind of ['wx', 'ann']) { openCalSheet(doc, kind); titles.push(...overlays(doc)[0].findAll(n => hasCls(n, 'rc-tell-k')).map(n => n.textContent).filter(t => t.startsWith('告诉角色'))); }
    closeCalSheetInTest(doc);
    ui.open('cycle'); titles.push(...overlays(doc)[0].findAll(n => hasCls(n, 'rc-tell-k')).map(n => n.textContent).filter(t => t.startsWith('告诉角色')));
    assert.ok(titles.length >= 4 && titles.every(t => /^告诉角色(日期|天候|周期)?$/.test(t)), titles.join(','));
    assert.equal(titles.filter(t => t === '告诉角色').length, 1, 'only the anniversary card uses the bare title');
    assert.ok(!api.calls.some(c => ['recognizeOnce', 'testSmartConnection'].includes(c[0])), 'no smart call');
});

test('0.1.46 纪念日：生日当天就是今天、不算里程碑；告诉角色只管发不发，只有主动点“生日也告诉”才含卡和人设生日，关了再开不改这个选择', async () => {
    assert.deepEqual(describeEvent({ type: 'birthday', date: '2025-03-10' }, '2025-03-10'), { text: '就是今天', next: { in: 0, label: '生日' } }, 'same-year birthday on the day');
    assert.equal(describeEvent({ type: 'birthday', date: '2024-03-10' }, '2025-03-10').text, '就是今天');
    assert.equal(describeEvent({ type: 'birthday', date: '2025-03-09' }, '2025-03-10').text, '还有364天');
    assert.equal(describeEvent({ type: 'birthday', date: '2025-03-11' }, '2025-03-10').text, '1天后');
    assert.doesNotMatch(describeEvent({ type: 'birthday', date: '2024-12-01' }, '2025-03-10').text, /第\d+天|百日/, 'birthdays get no day-count milestones');
    assert.match(describeEvent({ type: 'anniversary', date: '2024-12-01' }, '2025-03-10').text, /今天第100天/, 'ordinary anniversaries keep milestones');

    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; s.birthdayReads = { card: 'found', persona: 'none' };
        s.events = [{ id: 'card-birthday-x', title: '乙生日', date: '2025-03-10', type: 'birthday', source: 'card' }, { id: 'm1', title: '初遇', date: '2024-03-10', type: 'first_meet', source: 'manual' }]; });
    // 让“会发给角色”认为纪念日这项本次确实发送，只看界面列出的那几条
    const pv = api.getPromptView;
    api.getPromptView = (kind, mode) => (kind === 'anniversaries' ? { actual: '今天是纪念日。', template: '' } : pv(kind, mode));
    const gs = api.getState;
    api.getState = () => { const st = gs(); st.preview += '\n今天是纪念日。'; return st; };
    ui.refresh();
    ui.open('calendar');
    const card = () => annSheet(doc);
    const fold = () => card().findAll(n => n.tagName === 'DETAILS' && n.attributes['data-tell'] === 'tell:anniversaries')[0];
    const sum = () => fold().findAll(n => hasCls(n, 'rc-tell-v'))[0]?.textContent;
    const bday = card().findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('乙生日'))[0];
    assert.match(bday.textContent, /就是今天/, 'list says today, not 365 days');
    assert.doesNotMatch(bday.textContent, /365/);
    const sendText = () => { ui.open('settings'); const t = overlays(doc)[0].findAll(n => hasCls(n, 'rc-sendview'))[0].textContent; ui.open('calendar'); return t; };
    assert.match(sendText(), /初遇/);
    assert.doesNotMatch(sendText(), /乙生日/, 'derived birthday stays out of the preview until included');
    assert.equal(sum(), '会告诉');
    // 就地纳入：只加 includeBirthdays，不动开关和方式
    byText(fold(), '也告诉角色').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { anniversaries: { enabled: true, mode: 'notice', customInstruction: '', includeBirthdays: true } }]);
    assert.equal(sum(), '会告诉', 'the folded row stays plain');
    assert.match(fold().textContent, /从角色卡和人设读到的生日也算。/);
    assert.equal(fold().findAll(n => hasCls(n, 'rc-ann-bdays')).length, 0, 'entry swaps for the undo once included');
    assert.match(sendText(), /乙生日/, 'preview follows includeBirthdays');
    // 原处撤回：轻量文字操作，只写 includeBirthdays:false，“告诉角色”开关不变
    byText(fold(), '改回只给我看').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { anniversaries: { enabled: true, mode: 'notice', customInstruction: '', includeBirthdays: false } }]);
    assert.equal(api.raw.settings.anniversaries.enabled, true);
    assert.doesNotMatch(sendText(), /乙生日/, 'undo takes them out again');
    byText(fold(), '也告诉角色').dispatch('click');
    await tick(); await tick();
    // 关掉：照常记录，写明不发送
    const tellSwitch = () => annTell(fold());
    assert.equal(tellSwitch().closest('rc-switch').findAll(n => hasCls(n, 'rc-switch-text'))[0].textContent, '告诉角色', 'visible switch text is short');
    tellSwitch().checked = false; tellSwitch().dispatch('change');
    await tick(); await tick();
    assert.equal(api.raw.settings.anniversaries.enabled, false);
    assert.equal(api.raw.settings.anniversaries.includeBirthdays, true, 'turning off keeps the birthday choice');
    assert.equal(sum(), '不告诉');
    assert.match(fold().textContent, /关着：照常记录，不发给角色。/);
    assert.ok(card().findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('乙生日'))[0], 'records stay visible when telling is off');
    // 没选过纳入的，关了再开也不会偷偷带上生日；旧的“不告诉”方式一并改回仅告知
    api.raw.settings.anniversaries = { enabled: true, mode: 'player', customInstruction: '' }; ui.refresh();
    tellSwitch().checked = true; tellSwitch().dispatch('change');
    await tick(); await tick();
    assert.deepEqual(api.calls.at(-1), ['updateSettings', { anniversaries: { enabled: true, mode: 'notice', customInstruction: '' } }]);
    assert.equal(sum(), '会告诉');
    assert.ok(byText(fold(), '也告诉角色'), 'still not included after off and on');
    assert.doesNotMatch(sendText(), /乙生日/);
    // 总发送暂停时不说“会告诉”的范围，避免和暂停冲突
    api.raw.settings.injectEnabled = false; ui.refresh();
    assert.match(fold().textContent, /现在暂停发给角色，可在设置里恢复。/);
    assert.doesNotMatch(fold().textContent, /剧情今天是纪念日/);
    assert.equal(fold().findAll(n => hasCls(n, 'rc-ann-bdays') || hasCls(n, 'rc-ann-bdays-off')).length, 0);
    api.raw.settings.injectEnabled = true; ui.refresh();
    // 设置页的纪念日开关写明管的是记录
    ui.open('settings');
    const mod = overlays(doc)[0].findAll(n => n.tagName === 'LABEL' && n.attributes['data-k'] === 'calendarEnabled')[0];
    assert.equal(mod.findAll(n => n.tagName === 'INPUT')[0].attributes['aria-label'], '记录纪念日');
    ui.destroy();
});


test('0.1.41-beta.4 浴血奋战 explains itself in brackets; 共同叙事提示 is on in the first frame by default and a manual off stays off', async () => {
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true; delete s.settings.backgroundGuidance; });
    ui.open('cycle');
    const pref = overlays(doc)[0].findAll(n => hasCls(n, 'rc-period-pref'))[0];
    assert.equal(pref.findAll(n => hasCls(n, 'rc-switch-text'))[0].textContent, '浴血奋战（经期允许插入式性生活）');
    ui.open('settings');
    assert.equal(labelInput(overlays(doc)[0], '共同叙事提示').checked, true, 'default on, first frame');
    assert.ok(!api.calls.some(c => c[0] === 'updateSettings'), 'showing it writes nothing');
    ui.destroy();
    const off = setup(s => { s.settings.onboardingDone = true; s.settings.backgroundGuidance = ''; });
    off.ui.open('settings');
    assert.equal(labelInput(overlays(off.doc)[0], '共同叙事提示').checked, false, 'a manual off is kept');
    assert.ok(!off.api.calls.some(c => c[0] === 'updateSettings'), 'never forced back on');
    off.ui.destroy();
});

// ---------- 0.1.41（工单）：共享 ⓘ、月历爱心日判定详情、互斥与不剧透 ----------
test('共享 ⓘ：24px 热区、14px 图形，aria-label 说明、aria-expanded 跟随；同卡只开一个，不触发外层开关', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; });
    ui.open('cycle');
    const ov = overlays(doc)[0];
    const btn = byAria(ov, '说明：验孕棒怎么算');
    const protection = byAria(ov, '说明：默认避孕措施');
    assert.ok(btn && protection && hasCls(btn, 'rc-info-btn'), 'shared ⓘ buttons');
    assert.equal(btn.attributes['aria-label'], '说明：验孕棒怎么算', 'aria-label names it');
    assert.equal(btn.attributes['aria-expanded'], 'false', 'collapsed by default');
    assert.equal(btn.parentNode.tagName, 'DIV', 'valid wrapper for a block explanation in real DOM');
    assert.ok(!['LABEL', 'BUTTON'].includes(btn.parentNode.parentNode?.tagName), 'not nested in a switch label or button');
    const rules = ov.findAll(n => hasCls(n, 'rc-preg-rules'))[0];
    const protectionBody = protection.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(rules.hidden, true, 'body starts hidden');
    protection.dispatch('click');
    assert.equal(protectionBody.hidden, false, 'one explanation opens in place');
    btn.dispatch('click');
    assert.equal(btn.attributes['aria-expanded'], 'true');
    assert.equal(rules.hidden, false, 'another explanation opens in place');
    assert.equal(protection.attributes['aria-expanded'], 'false', 'opening another closes the previous explanation in the same card');
    assert.equal(protectionBody.hidden, true, 'same-card explanations are mutually exclusive');
    btn.dispatch('click');
    assert.equal(btn.attributes['aria-expanded'], 'false');
    assert.equal(rules.hidden, true, 'tap again closes');
    // 点 ⓘ 不会触发验孕：没有调用、没有结果
    assert.ok(!api.calls.some(c => c[0] === 'tryPregnancy'), 'the rules ⓘ never tests');
    assert.equal(ov.findAll(n => hasCls(n, 'rc-preg-result')).length, 0);
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const hit = /\.rc-root \.rc-btn\.rc-info-btn\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/width:\s*24px/, /height:\s*24px/, /min-width:\s*24px/, /min-height:\s*24px/]) assert.match(hit, p, '24px hit area: ' + p);
    const ico = /\.rc-root \.rc-info-ico\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/width:\s*14px/, /height:\s*14px/, /font-size:\s*14px/]) assert.match(ico, p, '14px glyph: ' + p);
    // 窄屏不裁切：怀孕折叠的值允许换行
    assert.match(/\.rc-root \.rc-preg-tell > summary\.rc-tell-sum > \.rc-tell-v\s*\{([^}]*)\}/.exec(css)?.[1] || '', /white-space:\s*normal/);
    // 有内部虚线分隔的列表子项拉直；普通 rc-fold 外框仍保留 12px 圆角
    assert.match(css, /\.rc-root \.rc-wx-settings > \.rc-tell-fold,[\s\S]*\.rc-root \.rc-preg-tells > \.rc-tell-fold,[\s\S]*\.rc-root \.rc-preg-folds > \.rc-tell-fold\s*\{\s*border-radius:\s*0/);
    assert.match(/\.rc-fold\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border-radius:\s*12px/);
    assert.match(/\.rc-root \.rc-cell\s*\{([^}]*)\}/.exec(css)?.[1] || '', /border-radius:\s*9px/, 'calendar cells keep their outer rounding');
    for (const marker of ['rc-pred', 'rc-due', 'rc-spred']) {
        assert.match(new RegExp(`\\.rc-root \\.rc-cell\\.${marker}\\s*\\{([^}]*)\\}`).exec(css)?.[1] || '', /border[^;]*dashed|border-style:\s*dashed/, `${marker} prediction marker stays dashed`);
    }
    ui.destroy();
});

test('月历爱心日只保留亲密记录、月计数、补记/删除，不再显示“这天的判定”卡或入口；周期页判定详情与日期跳转不变', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null };
        s.intimacy = { enabled: true, days: { '2025-03-05': { source: 'story' }, '2025-03-03': { source: 'story' } } };
    });
    api.registerPregnancy = async () => {};
    api.addIntimacy = async () => {};
    api.removeIntimacy = async () => {};
    api.pregnancyDetails = () => { api.calls.push(['pregnancyDetails']); return { status: 'ok', days: [
        { date: '2025-03-05', sources: ['story'], judged: true, count: 1, probability: 0.3, phase: 'ovulation', protection: 'switch-on' },
        { date: '2025-03-03', sources: ['story'], judged: false },
    ] }; };
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const cell = ov().findAll(n => n.attributes['aria-label'] === '2025-03-05')[0];
    assert.ok(cell, 'the heart day cell');
    assert.equal(cell.findAll(n => hasCls(n, 'rc-heart')).length, 1, 'heart mark stays');
    cell.dispatch('click');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-day')).length, 0, 'no day judgement card on calendar');
    assert.doesNotMatch(ov().textContent, /这天的判定|来源未知|已判定|未判定|查看判定/, 'no source/probability/judged text or judgement entry on calendar');
    assert.ok(byText(ov(), '删亲密'), 'calendar keeps intimacy delete action');
    const cell2 = ov().findAll(n => n.attributes['aria-label'] === '2025-03-03')[0];
    cell2.dispatch('click');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-day')).length, 0, 'unjudged heart day also has no judgement card');
    const legend = ov().findAll(n => hasCls(n, 'rc-ity-legend'))[0];
    assert.ok(legend && /♥ 亲密 · 本月 2 天/.test(legend.textContent), 'month count legend stays');
    // 周期页“亲密与判定”详情仍在：展开后列出这两天，并可点日期跳回对应月历（只选中查看，不改剧情日期）
    ui.open('cycle');
    expandPreg(doc, '亲密与判定');
    const panel = ov().findAll(n => hasCls(n, 'rc-preg-judge'))[0];
    assert.ok(panel, 'cycle judgement details intact');
    const row = panel.findAll(n => n.attributes['data-preg-date'] === '2025-03-05')[0];
    assert.ok(row && /本地 · 排卵期 · 未写明，按开关：开 · 30% · 已判定/.test(row.textContent), 'cycle detail still shows source/phase/protection/probability/judged');
    assert.ok(panel.findAll(n => n.attributes['data-preg-date'] === '2025-03-03')[0], 'unjudged day still listed on cycle page');
    const before = api.raw.storyDate;
    row.findAll(n => n.tagName === 'BUTTON')[0].dispatch('click');
    assert.equal(ov().querySelector('rc-sheet').getAttribute('data-tab'), 'calendar', 'date jumps to the calendar');
    assert.equal(ov().findAll(n => n.attributes['aria-label'] === '2025-03-05')[0] && hasCls(ov().findAll(n => n.attributes['aria-label'] === '2025-03-05')[0], 'rc-sel'), true, 'jumped to the selected day');
    assert.equal(api.raw.storyDate, before, 'story date unchanged');
});

test('real conceivedDate pregnancy archive and cycle page locate the existing judgement; calendar heart day omits the judgement card; hidden cycle details stay plain text', () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-03-05' };
        s.intimacy = { enabled: true, days: { '2025-03-05': { source: 'story' } } };
    });
    let details = { status: 'ok', days: [
        { date: '2025-03-05', sources: ['story'], judged: true, probability: 0.2, phase: 'ovulation', protection: 'switch-off' },
    ] };
    api.pregnancyDetails = () => details;
    api.addIntimacy = async () => {};
    api.removeIntimacy = async () => {};
    const ov = () => overlays(doc)[0];
    const storyBefore = api.raw.storyDate;
    ui.open('cycle');
    const conceived = byAria(ov(), '查看3月5日的判定');
    assert.ok(conceived && conceived.closest('rc-preg-on'), 'stored conception day is linked from the real pregnancy archive');
    conceived.dispatch('click');
    let panel = ov().findAll(n => hasCls(n, 'rc-preg-judge'))[0];
    let row = panel?.findAll(n => n.attributes['data-preg-date'] === '2025-03-05')[0];
    assert.ok(row && hasCls(row, 'rc-cur'), 'archive link reuses the visible judgement list and locates the day');
    assert.ok(!doc.scrolls.some(([n]) => hasCls(n, 'rc-preg-judge-row') || n === row), 'locating never uses outer scrollIntoView');
    ui.open('calendar');
    ov().findAll(n => n.attributes['aria-label'] === '2025-03-05')[0].dispatch('click');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-day')).length, 0, 'calendar no longer shows the judgement card');
    assert.equal(byText(ov(), '查看判定'), undefined, 'calendar no longer shows the judgement entry');
    assert.ok(byText(ov(), '删亲密') || byText(ov(), '补记亲密'), 'calendar intimacy actions stay');
    // 周期页本身仍能定位到已判定的这一天（复用已展开的“亲密与判定”）
    ui.open('cycle');
    panel = ov().findAll(n => hasCls(n, 'rc-preg-judge'))[0];
    row = panel?.findAll(n => n.attributes['data-preg-date'] === '2025-03-05')[0];
    assert.ok(panel && row, 'cycle judgement list still shows this day');
    assert.equal(api.raw.storyDate, storyBefore);
    assert.ok(!api.calls.some(c => ['updateCycle', 'updateSettings', 'addIntimacy', 'tryPregnancy'].includes(c[0])), 'all archive navigation is read-only and does not test again');
    details = { status: 'record-off', days: [] }; ui.refresh();
    assert.equal(byAria(ov(), '查看3月5日的判定'), undefined, 'record-off archive keeps the conception date as plain text');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-preg-judge')).length, 0, 'no hidden or stale target');
    ui.destroy();
});

test('静态原理、示例和范围说明统一收进 ⓘ；周期、天气、特殊场景与设置均有覆盖', () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true;
        s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null };
        s.intimacy = { enabled: true, dream: false, cardAvailable: true, days: {} };
    });
    api.setCardDream = async () => {};
    api.setWeatherDay = async () => {};
    const bodyOf = (root, name) => {
        const b = byAria(root, `说明：${name}`);
        assert.ok(b, `info button: ${name}`);
        const body = b.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
        assert.ok(body && body.hidden === true, `${name} starts folded`);
        return [b, body];
    };
    ui.open('cycle');
    let ov = overlays(doc)[0];
    // 周期模式：三个说明随选择常显一条，无 ⓘ、不堆三条
    assert.equal(byAria(ov, '说明：周期模式'), undefined, '周期模式 has no ⓘ');
    const modeNotes = ov.findAll(n => hasCls(n, 'rc-mode-note'));
    assert.equal(modeNotes.length, 1, 'exactly one visible mode explanation');
    assert.match(modeNotes[0].textContent, /只记录玩家的常规周期/);
    assert.match(bodyOf(ov, '默认避孕措施')[1].textContent, /原来的 10%.*戴套、体外射精都算.*剧情.*为准/);

    ui.open('calendar'); openCalSheet(doc, 'ann'); ov = overlays(doc)[0];
    assert.match(bodyOf(ov, '生日来源')[1].textContent, /智能读取.*角色卡.*世界书生日片段.*人设.*分开发给所选模型.*可能计费/);
    ov.findAll(n => n.attributes['aria-label'] === '2025-03-09')[0].dispatch('click');
    byAria(overlays(doc)[0], '改这天天气').dispatch('click');
    assert.match(bodyOf(overlays(doc)[0], '单日天气')[1].textContent, /只改所选这天，不改今天日期，恢复时保留室温。/);
    const special = specialFold(doc);
    assert.ok(special, 'special-scene setting available');
    assert.match(bodyOf(overlays(doc)[0], '特殊场景')[1].textContent, /梦境、幻境、全息/);

    ui.open('settings'); ov = overlays(doc)[0];
    assert.match(bodyOf(ov, '读取记忆插件')[1].textContent, /读取日期和地点，智能识别时可能发送开场地点，不另发请求。/);
    const [first, firstBody] = bodyOf(ov, '智能识别');
    first.dispatch('click');
    assert.equal(firstBody.hidden, false);
    first.dispatch('click');
    assert.equal(firstBody.hidden, true, 'tap again closes');
    // 识别参数三项长说明共用一个 ⓘ
    const [limitInfo, limitBody] = bodyOf(ov, '识别参数');
    assert.ok(limitInfo && limitBody.hidden === true);
    assert.match(limitBody.textContent, /正文上限.*输入费用.*默认.*正文 20000 字符.*超时 180 秒/);
    assert.equal(api.calls.length, 0, 'reading explanations never writes settings');
    ui.destroy();
});

test('重要实值保持可见，措施长解释统一收进一个 ⓘ；发送、费用与失败状态仍准确', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true;
        s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: null }; s.smartStatus = { kind: 'failed', reason: 'timeout' }; });
    ui.open('cycle');
    const ov = () => overlays(doc)[0];
    // 当前实际概率直显；措施例子、比例与剧情优先规则统一收进同一个 ⓘ
    const protection = ov().findAll(n => hasCls(n, 'rc-protection'))[0];
    assert.match(ov().findAll(n => hasCls(n, 'rc-preg-now'))[0].textContent, /当前概率 20%/);
    assert.equal(protection.findAll(n => hasCls(n, 'rc-protection-live')).length, 0, 'no permanent long grey explanation');
    assert.ok(labelInput(protection, '采取避孕措施'));
    const examples = byAria(protection, '说明：默认避孕措施').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(examples.hidden, true, 'the one long explanation starts folded');
    assert.match(examples.textContent, /开启：按已避孕算.*原来的 10%.*关闭：按未避孕算.*使用原概率.*戴套、体外射精都算.*剧情写明.*为准/);
    // 每轮发送：告诉角色的可见提示
    const pvLine = ov().findAll(n => hasCls(n, 'rc-tpl-preview'))[0];
    assert.ok(pvLine && pvLine.textContent.startsWith('发送预览：'), 'short send preview shown instead of standing prompt text');
    ui.open('settings');
    assert.match(overlays(doc)[0].textContent, /可能计费/, 'billing note stays visible');
    // 智能识别失败状态在“最近识别”摘要里直接可见
    const recent = overlays(doc)[0].findAll(n => hasCls(n, 'rc-smart-recent'))[0];
    assert.equal(recent.children[0].textContent, '最近识别 · 旧摘要 · 识别失败', 'older failures are visibly marked as old summaries');
    ui.destroy();
});

test('故障排查：复制摘要只在主动点击时写剪贴板，内容只取白名单，失败可手动复制，不发请求', async () => {
    const secret = ['小满秘名', '江城路88号', 'sk-secret-key', 'https://api.private.example', '原文偷看', 'HTTP 500 raw'];
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true; s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.settings.smartInputChars = 30000;
        s.personaName = secret[0]; s.storyDate = '2025-03-10';
        s.smartStatus = { kind: 'pending', reason: 'edited', floor: 28, position: 2, error: secret[5], rows: [{ key: 'region', value: secret[1], status: 'updated' }], localFallback: true, truncated: true, inputChars: 999 };
        s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-03-01' };
        s.weather = { date: '2025-03-10', regions: [{ id: 'region:a', name: secret[1], region: secret[1], weather: '晴', temperature: 12 }] };
    });
    api.smartStatusAt = p => p === 1
        ? { kind: 'failed', reason: 'server', floor: 26, position: 1, error: secret[5], localFallback: true, truncated: true, inputChars: 999 }
        : { kind: 'ok', floor: 24, position: 0, rows: [{ key: 'region', value: secret[1], status: 'updated' }], intimacy: 'recorded' };
    let written = null, writes = 0;
    const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async t => { writes++; written = t; } } } });
    try {
        ui.open('settings');
        const adv = openAdvanced(doc);
        assert.equal(writes, 0, 'opening never copies');
        const copyBtn = byAria(adv, '复制诊断摘要');
        assert.ok(copyBtn, 'a small copy icon button');
        assert.match(copyBtn.textContent, /⧉/);
        const before = api.calls.length;
        copyBtn.dispatch('click'); await tick(); await tick();
        assert.equal(writes, 1);
        assert.equal(api.calls.length, before, 'copying writes no settings and sends no request');
        const { CHANGELOG } = await import('../ui.js');
        assert.equal(written.split('\n')[0], `潮汐月信 v${CHANGELOG[0][0]} 诊断摘要`);
        assert.match(written, /智能识别：开 · 酒馆 API/);
        assert.match(written, /识别参数：正文 30000 · 输出 4096 · 超时 180 秒/);
        assert.match(written, /最近识别（新→旧）：识别中；失败\(上游服务异常\)·截取；成功/);
        assert.doesNotMatch(written, /识别中[^\n]*未写入/, 'pending is not misreported as unwritten');
        for (const bad of [...secret, '2025', '3月', '26 楼', '晴', '怀孕', '亲密', 'recorded']) assert.ok(!written.includes(bad), 'no private text: ' + bad);
        const note = overlays(doc)[0].findAll(n => hasCls(n, 'rc-diag-copy-note'))[0];
        assert.equal(note.textContent, '已复制诊断摘要。');
        // 剪贴板不可用：提示失败并给出可手动复制的同一段文字
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async () => { throw new Error('denied'); } } } });
        byAria(overlays(doc)[0], '复制诊断摘要').dispatch('click'); await tick(); await tick();
        const ov = overlays(doc)[0];
        assert.match(ov.findAll(n => hasCls(n, 'rc-diag-copy-note'))[0].textContent, /没能写入剪贴板/);
        const box = byAria(ov, '诊断摘要');
        assert.ok(box && box.value === written, 'fallback shows the same whitelisted text');
    } finally {
        if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav); else delete globalThis.navigator;
        ui.destroy();
    }
});


test('新孕情入口同步，小卡关闭不读，切换后旧撤销按钮不能操作另一项',async()=>{
 const notice=(id,owner,floor,recorded=true)=>({id,owner,date:'2025-03-10',source:'story',floor,recorded});
 const t=setupCard(s=>{
  s.settings.advancedMode=true;s.settings.remindersEnabled=false;
  s.cycleProfiles={user:{available:true,name:'玩家甲',cycle:s.cycle,cycleInfo:null,pregnancyNotice:notice('u','user',1)},character:{available:true,name:'角色乙',cycle:s.cycle,cycleInfo:null,pregnancyNotice:notice('c','character',2,false)}};
 });
 const calls=[];t.api.changePregnancyNotice=async(owner,id,action)=>{calls.push([owner,id,action]);t.api.raw.cycleProfiles[owner].pregnancyNotice=null;return true;};
 assert.equal(overlays(t.doc).length,0,'不自动弹出');
 assert.ok(byText(t.form,'● 新孕情 2'));assert.ok(scTexts(scCards(t.doc)[0]).includes('● 新孕情 2'));
 byText(t.form,'● 新孕情 2').dispatch('click');let card=overlays(t.doc).at(-1);
 assert.match(card.textContent,/怀孕判定 · 待确认/);assert.match(card.textContent,/玩家甲（玩家）/);assert.match(card.textContent,/本地识别 · 第 1 楼/);
 byText(card,'撤销误判').dispatch('click');card=overlays(t.doc).at(-1);const stale=byText(card,'再点一次撤销');assert.ok(stale);
 byText(card,'下一条').dispatch('click');card=overlays(t.doc).at(-1);assert.match(card.textContent,/角色乙（角色）/);assert.ok(byText(card,'撤销误判'));
 stale.dispatch('click');await tick();assert.deepEqual(calls,[],'旧按钮不影响新卡片');
 card.findAll(n=>n.attributes['aria-label']==='关闭')[0].dispatch('click');assert.equal(overlays(t.doc).length,0);assert.deepEqual(calls,[]);
 scCards(t.doc)[0].findAll(n=>n.textContent==='● 新孕情 2')[0].dispatch('click');card=overlays(t.doc).at(-1);
 byText(card,'知道了').dispatch('click');await tick();assert.deepEqual(calls,[['user','u','read']]);assert.equal(overlays(t.doc).length,0);
 assert.ok(byText(t.form,'● 新孕情 1'));
 t.ui.open('cycle');const panel=overlays(t.doc)[0];assert.match(panel.textContent,/有 1 条新孕情/);assert.ok(byText(panel,'查看'));
 t.ui.destroy();
});

test('最早察觉非负输入、不再出现等剧情揭晓开关且天数始终可编辑、开场已知隐藏',async()=>{
 const t=setup(s=>{s.cycle.pregnancy.enabled=true;s.cycle.discoveryDelayDays=123;s.cycle.discoveryWait=true;});t.ui.open('cycle');let panel=overlays(t.doc)[0];
 assert.equal(panel.findAll(n=>n.tagName==='LABEL'&&n.textContent.includes('等剧情揭晓')).length,0,'等剧情揭晓 switch removed even when legacy discoveryWait true');
 let input=panel.findAll(n=>n.attributes['aria-label']==='最早察觉天数')[0];assert.equal(input.value,'123');assert.equal(input.attributes.max,undefined);
 assert.ok(!Object.hasOwn(input.attributes,'disabled'),'day count input enabled despite legacy discoveryWait=true');
 input.value='200';input.dispatch('change');await tick();assert.deepEqual(t.api.calls.at(-1),['updateCycle',{discoveryDelayDays:200}]);
 panel=overlays(t.doc)[0];input=panel.findAll(n=>n.attributes['aria-label']==='最早察觉天数')[0];assert.equal(input.value,'200');assert.ok(!Object.hasOwn(input.attributes,'disabled'),'still editable after save');
 byAria(panel,'增加察觉天数').dispatch('click');await tick();assert.deepEqual(t.api.calls.at(-1),['updateCycle',{discoveryDelayDays:201}]);
 t.api.raw.cycle.discovery='known';t.ui.refresh();assert.equal(overlays(t.doc)[0].findAll(n=>n.attributes['aria-label']==='最早察觉天数').length,0);
 t.ui.destroy();
});

test('新孕情小卡仅局部自适应，察觉输入在窄屏允许折行',async()=>{
 const css=await (await import('node:fs/promises')).readFile(new URL('../style.css',import.meta.url),'utf8');
 assert.match(css,/\.rc-sheet\.rc-preg-notice\s*\{[^}]*height:\s*auto[^}]*max-height/s);
 assert.match(css,/\.rc-preg-notice \.rc-body\s*\{[^}]*overflow-wrap:\s*anywhere/s);
 assert.match(css,/\.rc-discovery-timing \.rc-variation\s*\{[^}]*flex-wrap:\s*wrap/s);
});


test('仅发送发现线索时会发给角色不反填孕期、孕周与宝宝',()=>{
 const t=setup(s=>{s.cycle.pregnancy.enabled=true;s.cycle.pregnancy.conceivedDate='2025-03-10';});
 const base=t.api.getState,view=t.api.getPromptView,clue='发现安排：角色留意到最近饭量变了。尚未揭示时自然推进。';
 t.api.getState=()=>{const v=base();v.preview=clue;v.cycleInfo.pregnancy={weeks:3,days:2,stageName:'孕早期',description:'孕期反应',baby:'宝宝的变化'};return v;};
 t.api.getPromptView=(kind,mode,owner)=>kind==='cycle'?{template:'{内容}',defaultTemplate:'{内容}',actual:clue,example:clue}:view(kind,mode,owner);
 t.ui.refresh();t.ui.open('settings');const panel=overlays(t.doc)[0],sent=panel.findAll(n=>hasCls(n,'rc-sendview'))[0];
 assert.match(sent.textContent,/发现安排/);assert.doesNotMatch(sent.textContent,/孕早期|孕期反应|宝宝的变化|3周2天/);
 t.ui.destroy();
});


test('新孕情撤销确认在三秒后失效，遮罩和返回仅关闭',async()=>{
 const realSetTimeout=globalThis.setTimeout;let expire=null;
 globalThis.setTimeout=(fn,ms,...args)=>ms===3000?(expire=fn,{}) : realSetTimeout(fn,ms,...args);
 try {
  const t=setup(s=>{s.cycleProfiles={user:{available:true,name:'玩家',cycle:s.cycle,pregnancyNotice:{id:'one',owner:'user',date:'2025-03-10',source:'manual',floor:null,recorded:true}}};});
  const calls=[];t.api.changePregnancyNotice=async(...args)=>{calls.push(args);return true;};
  byText(t.form,'● 新孕情 1').dispatch('click');let card=overlays(t.doc).at(-1);
  byText(card,'撤销误判').dispatch('click');assert.ok(byText(overlays(t.doc).at(-1),'再点一次撤销'));assert.ok(expire);
  expire();card=overlays(t.doc).at(-1);assert.ok(byText(card,'撤销误判'));assert.deepEqual(calls,[]);
  card.dispatch('click',{target:card});assert.equal(overlays(t.doc).length,0);assert.deepEqual(calls,[]);
  byText(t.form,'● 新孕情 1').dispatch('click');t.doc.fire('keydown',{key:'Escape'});assert.equal(overlays(t.doc).length,0);assert.deepEqual(calls,[]);
  t.ui.destroy();
 } finally {globalThis.setTimeout=realSetTimeout;}
});


test('失败后重试设置默认零、独立说明、非负整数保存与恢复默认',async()=>{
 const t=setup(s=>{s.settings.smartEnabled=true;s.settings.smartAutoEnabled=true;});t.ui.open('settings');
 const panel=()=>overlays(t.doc)[0].findAll(n=>n.attributes['data-tell']==='smart-limits')[0];panel().open=true;panel().dispatch('toggle');
 const input=()=>byAria(panel(),'失败后自动重试（次）');assert.equal(input().value,'0');
 const info=byAria(panel(),'说明：失败后自动重试');assert.ok(info);const help=info.parentNode.findAll(n=>hasCls(n,'rc-info-body'))[0];
 assert.match(help.textContent,/填 0 不重试，每次重试都可能单独计费。/);
 for(const raw of ['-1','1.5','9007199254740992','x']){input().value=raw;input().dispatch('input');byText(panel(),'保存').dispatch('click');assert.equal(t.api.calls.length,0);assert.match(panel().textContent,/请填 0 或正整数/);}
 input().value='2';input().dispatch('input');assert.equal(t.ui.hasUnsavedWork(),true);byText(panel(),'保存').dispatch('click');await tick();
 assert.deepEqual(t.api.calls.at(-1),['updateSettings',{smartRetryCount:2}]);assert.equal(t.ui.hasUnsavedWork(),false);
 byText(panel(),'恢复默认').dispatch('click');await tick();assert.equal(t.api.calls.at(-1)[1].smartRetryCount,0);t.ui.destroy();
});

test('最近识别只有实际重试才显示次数和最终结果',()=>{
 const t=setup();t.ui.open('settings');const panel=()=>overlays(t.doc)[0];
 t.api.raw.smartStatus={kind:'ok',detailVersion:1,retryCount:2,floor:3};t.ui.refresh();
 let recent=panel().findAll(n=>hasCls(n,'rc-smart-recent'))[0];assert.match(recent.textContent,/重试 2 次后成功/);
 recent.open=true;recent.dispatch('toggle');
 assert.match(panel().textContent,/请求次数 3（首次 1 次，重试 2 次）/);
 t.api.raw.smartStatus={kind:'failed',detailVersion:1,retryCount:2,reason:'network',floor:3};t.ui.refresh();assert.match(panel().textContent,/重试 2 次仍失败/);
 t.api.raw.smartStatus={kind:'ok',detailVersion:1,floor:3};t.ui.refresh();assert.doesNotMatch(panel().textContent,/重试 2 次|请求次数 3/);t.ui.destroy();
});

// ---------- 0.1.46-beta.2 纪念日：选中日下方就地添加、三类、可选内容、细栏提醒 ----------
const evEdits = root => root.findAll(n => hasCls(n, 'rc-ev-edit'));
const evTitle = root => root.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '纪念日名称')[0];
const evNote = root => root.findAll(n => n.tagName === 'TEXTAREA' && n.attributes['aria-label'] === '纪念日内容')[0];
const evYmd = (root, k) => root.findAll(n => n.tagName === 'INPUT' && hasCls(n, 'rc-ymd-' + k) && n.closest('rc-ev-edit'))[0];
const evKinds = root => root.findAll(n => n.attributes.role === 'radiogroup' && n.attributes['aria-label'] === '类型')[0];

test('0.1.46-beta.3 选中日“添加纪念日”在面板底部抽屉展开、带入日期、不挤月历不聚焦；不改剧情日；保存后回到原处', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const monthCard = () => ov().findAll(n => hasCls(n, 'rc-month-card'))[0];
    const ann = () => annSheet(doc);
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    cell('2025-03-14').dispatch('click');
    doc.scrolls.length = 0;
    byText(ov(), '添加纪念日').dispatch('click');
    const edit = evEdits(ov());
    assert.equal(edit.length, 1, 'one editor, no duplicate form');
    const drawer = ov().findAll(n => hasCls(n, 'rc-day-drawer'))[0];
    assert.ok(drawer && drawer.contains(edit[0]), 'opens in the shared bottom drawer');
    assert.equal(drawer.getAttribute('role'), 'dialog');
    assert.ok(hasCls(drawer.parentNode, 'rc-sheet') && drawer.parentNode === monthCard().parentNode.parentNode, 'drawer floats inside .rc-sheet outside .rc-body flow');
    assert.ok(!monthCard().contains(edit[0]), 'does not push or expand the month card');
    assert.ok(!ov().findAll(n => hasCls(n, 'rc-ann'))[0]?.contains(edit[0]), 'not duplicated in bottom list');
    assert.equal(overlays(doc).filter(n => n.tagName === 'DIALOG').length, 1, 'no second dialog/popup created for the editor');
    assert.ok(hasCls(edit[0], 'rc-ev-day'));
    const fields = edit[0].findAll(n => hasCls(n, 'rc-drawer-fields'))[0], foot = edit[0].findAll(n => hasCls(n, 'rc-drawer-foot'))[0];
    assert.ok(fields && foot && fields.contains(evTitle(ov())) && foot.contains(byText(edit[0], '保存')) && foot.contains(byText(edit[0], '取消')), 'form scrolls internally while footer buttons stay fixed');
    assert.equal(evYmd(ov(), 'y').value, '2025'); assert.equal(evYmd(ov(), 'm').value, '3'); assert.equal(evYmd(ov(), 'd').value, '14');
    assert.equal(doc.scrolls.filter(([n]) => n === edit[0] || hasCls(n, 'rc-ev-edit')).length, 0, 'never uses scrollIntoView to drag outer containers');
    assert.ok(!['INPUT', 'TEXTAREA'].includes(doc.activeElement?.tagName), 'no auto focus, no phone keyboard');
    const addBtn = byText(ov(), '添加纪念日');
    assert.ok(addBtn && hasCls(addBtn.parentNode, 'rc-day-actions'), 'day button stays mounted in its action row');
    assert.equal(addBtn.getAttribute('aria-expanded'), 'true');

    ui.refresh();
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(doc.scrolls.filter(([n]) => hasCls(n, 'rc-ev-edit')).length, 0, 'no repeated outer scrolling');
    evTitle(ov()).value = '第一次看海'; evTitle(ov()).dispatch('input');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    const saved = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(saved.date, '2025-03-14');
    assert.equal(saved.type, 'anniversary');
    assert.equal(Object.hasOwn(saved, 'note'), false, 'empty note adds no new field');
    assert.equal(api.raw.storyDate, '2025-03-10', 'story date untouched');
    assert.ok(!api.calls.some(c => ['setStoryDate', 'setDateMode'].includes(c[0])));
    assert.equal(evEdits(ov()).length, 0, 'closed after saving');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-day-drawer')).length, 0, 'drawer removed after saving');
    assert.ok(hasCls(cell('2025-03-14'), 'rc-sel'), 'selection returns to the originating day');
    ui.destroy();
});

test('0.1.46-beta.3 抽屉草稿：宿主刷新保留；换选日保留原编辑与原日期；改天气、＋ 和 改 不覆盖；换聊天丢弃', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.weatherChatKey = 'chat-1'; });
    api.setWeatherDay = async () => {};
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    const ann = () => annSheet(doc);
    cell('2025-03-14').dispatch('click');
    byText(ov(), '添加纪念日').dispatch('click');
    // 打开抽屉后点别的日子：选中反馈变了，正在编辑的草稿与日期保留
    cell('2025-03-16').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(evYmd(ov(), 'd').value, '14', 'open draft keeps its originating date when another day is tapped');
    assert.ok(hasCls(cell('2025-03-16'), 'rc-sel'), 'newly tapped cell shows selection');
    assert.equal(api.raw.storyDate, '2025-03-10', 'tapping dates never writes story date');
    // 写了内容：再点别的日子，草稿留在原日期
    evTitle(ov()).value = '搬家'; evTitle(ov()).dispatch('input');
    evNote(ov()).value = '第一晚吃了泡面'; evNote(ov()).dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true);
    cell('2025-03-20').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(evYmd(ov(), 'd').value, '14', 'a written draft keeps its own date');
    assert.equal(evTitle(ov()).value, '搬家');
    // 宿主刷新
    api.raw.storyDate = '2025-03-11'; ui.refresh();
    assert.equal(evTitle(ov()).value, '搬家'); assert.equal(evNote(ov()).value, '第一晚吃了泡面');
    // 改这天天气：不覆盖纪念日草稿，也不同时开第二个编辑器
    byAria(ov(), '改这天天气').dispatch('click');
    assert.equal(evTitle(ov()).value, '搬家', 'weather click does not drop event draft');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-wx-day')).length, 0, 'no second editor rendered at the same time');
    // 纪念日卡的 ＋ 与 改：不覆盖写了的草稿，抽屉就地提示且不动外层滚动
    doc.scrolls.length = 0;
    byAria(ann(), '添加纪念日').dispatch('click');
    assert.equal(evEdits(ov()).length, 1, 'no second form');
    assert.equal(evTitle(ov()).value, '搬家');
    assert.match(ov().findAll(n => hasCls(n, 'rc-day-drawer'))[0].textContent, /先保存或取消正在写的纪念日/, 'conflict hint shown locally in drawer');
    assert.equal(doc.scrolls.filter(([n]) => n !== ov() && n.isConnected && hasCls(n, 'rc-ev-edit')).length, 0, 'no scrollIntoView jump');
    evEditBtn(ann()).dispatch('click');
    assert.equal(evTitle(ov()).value, '搬家');
    assert.ok(!api.calls.some(c => c[0] === 'saveEvent'));
    // 取消选中这天：写了的草稿仍在
    cell('2025-03-20').dispatch('click');
    assert.equal(evTitle(ov()).value, '搬家');
    // 换聊天：草稿丢弃，不带到新聊天
    api.raw.weatherChatKey = 'chat-2'; ui.refresh();
    assert.equal(evEdits(ov()).length, 0, 'dropped on chat switch');
    assert.equal(ui.hasUnsavedWork(), false);
    ui.destroy();
});

test('0.1.46-beta.2 纪念日卡 ＋ 就近展开；列表记录原处编辑；选中日抽屉草稿反选不丢、显式取消才收起', async () => {
    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const ann = () => annSheet(doc);
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    doc.scrolls.length = 0;
    byAria(ann(), '添加纪念日').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.ok(ann().contains(evEdits(ov())[0]), '＋ opens in the anniversary card');
    assert.equal(evYmd(ov(), 'd').value, '10', 'defaults to story today');
    assert.equal(doc.scrolls.filter(([n]) => hasCls(n, 'rc-ev-edit')).length, 0, 'list editor reveal only scrolls .rc-body, never outer scrollIntoView');
    byText(evEdits(ov())[0], '取消').dispatch('click');
    evEditBtn(ann()).dispatch('click');
    const item = evEdits(ov())[0];
    assert.ok(ann().contains(item) && !hasCls(item, 'rc-ev-day'), 'existing record edits in place');
    byText(item, '取消').dispatch('click');
    cell('2025-03-14').dispatch('click');
    byText(ov(), '添加纪念日').dispatch('click');
    cell('2025-03-14').dispatch('click'); // 反选：抽屉草稿不丢，归属日仍是 3-14
    assert.equal(evEdits(ov()).length, 1, 'open day drawer draft survives unselecting the day');
    assert.equal(evYmd(ov(), 'd').value, '14');
    byText(evEdits(ov())[0], '取消').dispatch('click');
    assert.equal(evEdits(ov()).length, 0, 'explicit cancel closes the drawer draft');
    ui.destroy();
});

test('0.1.46-beta.2 类型只有 纪念日｜生日｜自定义；旧初遇等归纪念日、未改类别原样保存；具体名称和天数保留', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true;
        s.events = [{ id: 'a1', title: '初遇', date: '2025-01-01', type: 'first_meet', source: 'auto' },
            { id: 'r1', title: '在一起', date: '2024-12-01', type: 'relationship', source: 'manual' },
            { id: 'o1', title: '搬家', date: '2025-02-01', type: 'other', source: 'manual' }]; });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const ann = () => annSheet(doc);
    const items = () => ann().findAll(n => hasCls(n, 'rc-item'));
    const hint = t => items().find(n => n.textContent.includes(t)).findAll(n => hasCls(n, 'rc-hint'))[0].textContent;
    assert.match(hint('初遇'), /2025-01-01 · 纪念日 · 第69天/);
    assert.match(hint('在一起'), / · 纪念日 · 第100天/);
    assert.match(hint('搬家'), / · 自定义 · /);
    for (const word of ['初次约会', '其他', 'first_meet', 'relationship']) assert.doesNotMatch(ann().textContent, new RegExp(word));
    evEditBtn(items().find(n => n.textContent.includes('初遇'))).dispatch('click');
    const kinds = evKinds(ov());
    assert.deepEqual(kinds.children.map(n => n.textContent), ['纪念日', '生日', '自定义']);
    assert.equal(kinds.findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '纪念日', 'old first_meet shows as 纪念日');
    assert.equal(ui.hasUnsavedWork(), false, 'opening is not a change');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    let saved = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(saved.type, 'first_meet', 'unchanged kind keeps the original type');
    assert.equal(saved.title, '初遇');
    // 改成生日再改回纪念日：仍是原类型
    evEditBtn(items().find(n => n.textContent.includes('在一起'))).dispatch('click');
    byText(evKinds(ov()), '生日').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), true);
    byText(evKinds(ov()), '纪念日').dispatch('click');
    assert.equal(ui.hasUnsavedWork(), false, 'back to the same kind is no change');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1].type, 'relationship');
    // 真改类别才转换
    evEditBtn(items().find(n => n.textContent.includes('搬家'))).dispatch('click');
    assert.equal(evKinds(ov()).findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '自定义');
    byText(evKinds(ov()), '纪念日').dispatch('click');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    saved = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(saved.type, 'anniversary');
    ui.destroy();
});

test('0.1.46-beta.2 内容：选填多行纯文本，空不带字段、编辑清空即清掉；列表可回看且不撑破窄屏；说明跟“告诉角色”与暂停走，不加开关', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; s.events = [{ id: 'n1', title: '第一次牵手', date: '2025-03-10', type: 'anniversary', source: 'manual', note: '在桥上\n下着小雨' }]; });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const ann = () => annSheet(doc);
    const shownRow = ann().findAll(n => n.getAttribute('data-event-id') === 'n1' && hasCls(n, 'rc-item'))[0];
    const shown = shownRow.findAll(n => hasCls(n, 'rc-ev-sub'))[0];
    assert.ok(shown.textContent.includes('在桥上\n下着小雨'), 'note shown in single-line review subtitle, raw text kept');
    assert.ok(shown.tagName !== 'TEXTAREA' && shown.findAll(n => n.tagName === 'SCRIPT').length === 0);
    const switches = () => ov().findAll(n => n.tagName === 'INPUT' && n.type === 'checkbox').length;
    const before = switches();
    evEditBtn(ann()).dispatch('click');
    assert.equal(switches(), before, 'no new switch');
    assert.equal(evNote(ov()).value, '在桥上\n下着小雨');
    const hintText = () => ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0].textContent;
    assert.equal(hintText(), '提醒时，内容会一起告诉角色。');
    evNote(ov()).value = '在桥上\n下着小雨\n<b>伞</b>'; evNote(ov()).dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true, 'note edit is unsaved work');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1].note, '在桥上\n下着小雨\n<b>伞</b>', 'plain text as typed');
    const shownNote = ann().findAll(n => n.getAttribute('data-event-id') === 'n1' && hasCls(n, 'rc-item'))[0].findAll(n => hasCls(n, 'rc-ev-sub'))[0];
    assert.ok(shownNote.textContent.includes('在桥上\n下着小雨\n<b>伞</b>'));
    assert.equal(shownNote.findAll(n => n.tagName === 'B').length, 0, 'never markup');
    evEditBtn(ann()).dispatch('click');
    evNote(ov()).value = '   '; evNote(ov()).dispatch('input');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    const cleared = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(Object.hasOwn(cleared, 'note'), false, 'clearing removes the field');
    assert.equal(Object.hasOwn(api.raw.events[0], 'note'), false);
    // 说明跟随“告诉角色”与全局暂停
    evEditBtn(ann()).dispatch('click');
    api.raw.settings.anniversaries.enabled = false; ui.refresh();
    assert.equal(hintText(), '“告诉角色”关着，内容只给你看。');
    api.raw.settings.anniversaries.enabled = true; api.raw.settings.injectEnabled = false; ui.refresh();
    assert.equal(hintText(), '现在暂停发给角色，内容只给你看。');
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = /\.rc-root \.rc-ev-note-text\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    for (const p of [/white-space:\s*pre-wrap/, /overflow-wrap:\s*anywhere/, /max-height:/, /overflow-y:\s*auto/]) assert.match(rule, p);
    ui.destroy();
});

test('0.1.46-beta.2 会发给角色：内容只在实际发送原文里有时列在纪念日下；卡和人设生日仍要“也告诉角色”', async () => {
    const { doc, ui, api } = setup(s => { s.settings.onboardingDone = true;
        s.events = [{ id: 'n1', title: '第一次牵手', date: '2025-03-10', type: 'anniversary', source: 'manual', note: '在桥上' },
            { id: 'card-birthday-x', title: '乙生日', date: '2025-03-10', type: 'birthday', source: 'card', note: '卡里写的' }]; });
    let actual = '今天是第一次牵手。';
    const pv = api.getPromptView;
    api.getPromptView = (kind, mode) => (kind === 'anniversaries' ? { actual, template: '' } : pv(kind, mode));
    const gs = api.getState;
    api.getState = () => { const st = gs(); st.preview += '\n' + actual; return st; };
    ui.refresh();
    const sendText = () => { ui.open('settings'); return overlays(doc)[0].findAll(n => hasCls(n, 'rc-sendview'))[0].textContent; };
    assert.match(sendText(), /第一次牵手/);
    assert.doesNotMatch(sendText(), /在桥上/, 'not listed while the real text lacks it');
    actual = '今天是第一次牵手：在桥上。卡里写的'; ui.refresh();
    assert.match(sendText(), /在桥上/, 'listed once the real text carries it');
    assert.doesNotMatch(sendText(), /卡里写的|乙生日/, 'derived birthday stays out until included');
    ui.destroy();
});

test('0.1.46-beta.2 细栏近 30 天提醒：旧 remindersEnabled:false 不挡；仍守总开关、细栏和纪念日功能', () => {
    const bar = doc => doc.body.findAll(n => hasCls(n, 'rc-bar'))[0];
    const t = setup(s => { s.settings.onboardingDone = true; s.settings.remindersEnabled = false; s.events.push({ id: 'b1', title: '约会', date: '2025-03-20', type: 'other' }); });
    assert.match(bar(t.doc).textContent, /约会 10天/);
    t.api.raw.settings.calendarEnabled = false; t.ui.refresh();
    assert.doesNotMatch(bar(t.doc).textContent, /约会/, 'calendar off hides it');
    t.api.raw.settings.calendarEnabled = true; t.api.raw.settings.barEnabled = false; t.ui.refresh();
    assert.equal(bar(t.doc), undefined, 'bar off');
    t.api.raw.settings.barEnabled = true; t.api.raw.settings.enabled = false; t.ui.refresh();
    assert.equal(bar(t.doc), undefined, 'plugin off');
    t.api.raw.settings.enabled = true; delete t.api.raw.settings.calendarEnabled; t.ui.refresh();
    assert.match(bar(t.doc).textContent, /约会 10天/, 'missing calendarEnabled counts as on, like elsewhere');
    t.ui.destroy();
});

// ---------- 0.1.46-beta.2 收尾回归：同日原处只一份编辑器、换日/跨年保存可见、生日私密范围、当天细栏 ----------
const dayEventsNode = (ov, date) => ov.findAll(n => hasCls(n, 'rc-day-events') && (date === undefined || n.attributes['data-date'] === date))[0];
const dayItem = (root, id) => root?.findAll(n => n.attributes['data-ev-id'] === id)[0];
const dayOpenBtn = (root, id) => dayItem(root, id)?.findAll(n => hasCls(n, 'rc-day-ev-open'))[0];

test('0.1.46-beta.3 同日记录查看与抽屉编辑：点记录只渲染一份抽屉编辑器，底部仅全列表，顺序月历→天候→纪念日，保存/取消回到该日', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.events = [
            { id: 'e1', title: '一起搬家', date: '2025-03-14', type: 'anniversary', source: 'manual', note: '打包纸箱\n下午出发' },
            { id: 'e2', title: '旧事', date: '2024-03-14', type: 'first_meet', source: 'manual' },
            { id: 'e3', title: '远方聚会', date: '2025-03-20', type: 'other', source: 'manual' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const monthCard = () => ov().findAll(n => hasCls(n, 'rc-month-card'))[0];
    const ann = () => annSheet(doc);
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];

    cell('2025-03-14').dispatch('click');
    const bodyKids = monthCard().parentNode.children;
    const idxMonth = bodyKids.indexOf(monthCard()), idxWx = bodyKids.findIndex(n => hasCls(n, 'rc-weather')), idxFoot = bodyKids.findIndex(n => hasCls(n, 'rc-foot-bar'));
    assert.ok(idxMonth >= 0 && idxMonth < idxWx && idxWx < idxFoot, 'calendar order: month calendar -> weather -> bottom light entries');
    const footBtns = bodyKids[idxFoot].findAll(n => n.tagName === 'BUTTON');
    assert.deepEqual(footBtns.map(b => b.textContent), ['纪念日与亲密', '天候与设置'], 'two bottom light entries');
    const idxDaily = bodyKids.indexOf(dayEventsNode(ov(), '2025-03-14'));
    assert.ok(idxWx < idxDaily && idxDaily < idxFoot, '天气就在月历下，长记录放在天气与底部入口之间');
    assert.ok(ann() && ann().findAll(n => hasCls(n, 'rc-item')).length >= 3, 'full anniversary list lives in 纪念日与亲密 sheet');
    const dayList = dayEventsNode(ov(), '2025-03-14');
    assert.ok(dayList && !monthCard().contains(dayList));
    assert.ok(dayItem(dayList, 'e1') && dayItem(dayList, 'e2'), 'same-day and yearly-mapped record both visible below the day');
    assert.ok(!dayItem(dayList, 'e3'), 'other day record not pulled in');
    assert.ok(dayList.textContent.includes('打包纸箱\n下午出发'), 'note visible right under selected day');
    assert.ok(dayList.textContent.includes('原记录 2024-03-14'), 'cross-year occurrence labels original date');
    const openE1 = dayOpenBtn(dayList, 'e1');
    const editWord = openE1.findAll(n => hasCls(n, 'rc-day-ev-edit-word'))[0];
    assert.equal(openE1.tagName, 'BUTTON');
    assert.ok(editWord && editWord.textContent === '' && editWord.findAll(n => n.tagName === 'SVG').length === 1, 'inline SVG pencil icon, no 编辑 text');
    assert.equal(editWord.parentNode, openE1, 'lightweight 编辑 sits inside the same single button');
    assert.ok(openE1.findAll(n => hasCls(n, 'rc-day-ev-title')).length === 1, 'title span kept');
    assert.equal(ann().findAll(n => hasCls(n, 'rc-item')).length, 3, 'bottom list still lists every record');
    assert.equal(evEdits(ann()).length, 0);

    // 点该记录在底部抽屉改：只有这一份编辑器，原列表行不抽走，底部不渲染第二份
    dayOpenBtn(dayList, 'e1').dispatch('click');
    assert.equal(evEdits(ov()).length, 1, 'clicking a day record renders exactly one editor');
    const drawerOfOv = ov().findAll(n => hasCls(n, 'rc-day-drawer'))[0];
    assert.ok(drawerOfOv && drawerOfOv.contains(evEdits(ov())[0]), 'editor opens inside the bottom drawer');
    assert.ok(!dayEventsNode(ov(), '2025-03-14').contains(evEdits(ov())[0]), 'day list does not swap row for inline form');
    assert.ok(dayItem(dayEventsNode(ov(), '2025-03-14'), 'e1'), 'original record row stays visible without height jump');
    assert.equal(evEdits(ann()).length, 0, 'bottom full list has no second editor');
    assert.equal(ann().findAll(n => hasCls(n, 'rc-item')).length, 3, 'bottom full list still shows all records while editing');
    assert.equal(evNote(ov()).value, '打包纸箱\n下午出发');

    evNote(ov()).value = '改了又取消'; evNote(ov()).dispatch('input');
    byText(evEdits(ov())[0], '取消').dispatch('click');
    assert.equal(evEdits(ov()).length, 0, 'cancel closes editor');
    assert.ok(!api.calls.some(c => c[0] === 'saveEvent'), 'cancel writes nothing');
    assert.ok(hasCls(cell('2025-03-14'), 'rc-sel'), 'still on the same selected day after cancel');
    assert.ok(dayEventsNode(ov(), '2025-03-14').textContent.includes('打包纸箱\n下午出发'), 'original note restored in day view');

    // 就地保存：选中日下方当场看到新内容，不复制记录，也不多加编辑器
    dayOpenBtn(dayEventsNode(ov(), '2025-03-14'), 'e1').dispatch('click');
    evNote(ov()).value = '就地保存的新内容\n第二行'; evNote(ov()).dispatch('input');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(evEdits(ov()).length, 0, 'editor closed after save');
    assert.ok(hasCls(cell('2025-03-14'), 'rc-sel'), 'selected day unchanged after saving on it');
    const afterDay = dayEventsNode(ov(), '2025-03-14');
    assert.ok(afterDay?.textContent.includes('就地保存的新内容\n第二行'), 'saved content immediately visible under selected day');
    assert.equal(api.raw.events.filter(e => e.id === 'e1').length, 1, 'no duplicate record');
    assert.equal(ann().findAll(n => hasCls(n, 'rc-item')).length, 3);
    assert.equal(evEdits(ann()).length, 0);

    // 长内容轻量展开：默认收起两行样式，点展开看全文，再点收起；DOM 文本始终完整
    const longNote = '很长的内容第一行\n第二行\n' + '补充细节'.repeat(30);
    api.raw.events.find(e => e.id === 'e2').note = longNote; ui.refresh();
    const e2box = () => dayItem(dayEventsNode(ov(), '2025-03-14'), 'e2').findAll(n => hasCls(n, 'rc-ev-note-text'))[0];
    const moreBtn = () => dayItem(dayEventsNode(ov(), '2025-03-14'), 'e2').findAll(n => hasCls(n, 'rc-ev-note-more'))[0];
    assert.ok(hasCls(e2box(), 'rc-ev-note-clamp') && moreBtn().textContent === '展开');
    assert.equal(e2box().textContent, longNote, 'clamping is visual only, never text loss');
    moreBtn().dispatch('click');
    assert.ok(!hasCls(e2box(), 'rc-ev-note-clamp') && moreBtn().textContent === '收起' && moreBtn().attributes['aria-expanded'] === 'true');
    moreBtn().dispatch('click');
    assert.ok(hasCls(e2box(), 'rc-ev-note-clamp'));
    ui.destroy();
});

test('0.1.46-beta.2 列表改在选中日时不重出第二份；脏草稿换日不串记录、保存回到原日并当场可见', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.events = [
            { id: 'r1', title: 'A记录', date: '2025-03-14', type: 'anniversary', source: 'manual' },
            { id: 'r2', title: 'B记录', date: '2025-03-20', type: 'anniversary', source: 'manual' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const monthCard = () => ov().findAll(n => hasCls(n, 'rc-month-card'))[0];
    const ann = () => annSheet(doc);
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];

    cell('2025-03-14').dispatch('click');
    dayOpenBtn(ov(), 'r1').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(evEdits(monthCard()).length, 0, 'month card never renders an inline editor');
    assert.equal(evEdits(ov().findAll(n => hasCls(n, 'rc-day-drawer'))[0]).length, 1, 'editor lives once in drawer');
    assert.equal(evEdits(ann()).length, 0, 'day edit no longer duplicates into list editor');

    // 切到别的日子：抽屉草稿与原日期保留，新选日列表照常显示
    cell('2025-03-20').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(evYmd(ov(), 'd').value, '14', 'editor keeps original day 3-14');
    assert.ok(dayItem(dayEventsNode(ov(), '2025-03-20'), 'r2'));
    byText(evEdits(ov())[0], '取消').dispatch('click');
    if (!hasCls(cell('2025-03-14'), 'rc-sel')) cell('2025-03-14').dispatch('click');

    // 改了内容的 day 草稿换日不丢、不串进新选日列表，保存后回到原记录所在选中日
    if (!hasCls(cell('2025-03-14'), 'rc-sel')) cell('2025-03-14').dispatch('click');
    dayOpenBtn(ov(), 'r1').dispatch('click');
    evNote(ov()).value = '原日草稿'; evNote(ov()).dispatch('input');
    cell('2025-03-20').dispatch('click');
    assert.equal(evEdits(ov()).length, 1, 'still exactly one editor');
    assert.equal(evEdits(ann()).length, 0, 'never duplicated in bottom list');
    const d20List = dayEventsNode(ov(), '2025-03-20');
    assert.ok(d20List && !d20List.textContent.includes('原日草稿') && !evEdits(d20List).length, 'draft is not written or rendered inside the newly selected day list');
    assert.match(ov().findAll(n => hasCls(n, 'rc-day-drawer'))[0].textContent, /正在改 3月14日.*的记录/, 'origin day clearly labelled in drawer');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.events.find(e => e.id === 'r1').note, '原日草稿');
    assert.equal(Object.hasOwn(api.raw.events.find(e => e.id === 'r2'), 'note'), false, 'other day record untouched');
    assert.ok(hasCls(cell('2025-03-14'), 'rc-sel'), 'returned to the day that owns the saved record');
    assert.ok(dayEventsNode(ov(), '2025-03-14')?.textContent.includes('原日草稿'), 'saved record visible under selected day');

    // 底部列表点改：只在列表原位渲染一份，选中日下方不跟着复制编辑器
    cell('2025-03-20').dispatch('click');
    const r2Row = ann().findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('B记录'))[0];
    evEditBtn(r2Row).dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.ok(ann().contains(evEdits(ov())[0]), 'list edit stays in list');
    assert.equal(evEdits(monthCard()).length, 0, 'month card does not also render an editor for list edit');
    byText(evEdits(ov())[0], '取消').dispatch('click');
    assert.equal(evEdits(ov()).length, 0);

    // 换聊天时即使 day 编辑写脏也直接丢弃，不带入新聊天
    dayOpenBtn(ov(), 'r2').dispatch('click');
    evTitle(ov()).value = '聊天一草稿'; evTitle(ov()).dispatch('input');
    assert.equal(ui.hasUnsavedWork(), true);
    api.raw.weatherChatKey = 'chat-other'; ui.refresh();
    assert.equal(evEdits(ov()).length, 0, 'day edit draft dropped on chat switch');
    assert.equal(ui.hasUnsavedWork(), false);
    ui.destroy();
});

test('0.1.46-beta.2 闰日/跨年/老类型/other 与月历点同映射：原 date 不改；换日期保存后当前选中日能看到该记录', async () => {
    const leap = { type: 'anniversary', date: '2024-02-29' };
    assert.equal(eventOnDay(leap, '2024-02-29'), true);
    assert.equal(eventOnDay(leap, '2025-02-28'), true, '2/29 maps to 2/28 in non-leap year like month dots');
    assert.equal(eventOnDay(leap, '2025-03-01'), false);
    assert.equal(leap.date, '2024-02-29', 'mapping never mutates original date');
    assert.equal(eventOnDay({ type: 'other', date: '2024-02-29' }, '2025-02-28'), false, 'manual 自定义/other never repeats yearly');
    assert.equal(eventOnDay({ type: 'first_date', date: '2024-02-29' }, '2025-02-28'), true, 'old type maps like month dot');
    assert.equal(eventOnDay({ type: 'relationship', date: '2023-05-01' }, '2025-05-01'), true);

    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = '2025-02-27';
        s.events = [
            { id: 'leap1', title: '闰日纪念', date: '2024-02-29', type: 'anniversary', source: 'manual' },
            { id: 'oth1', title: '一次性聚餐', date: '2024-02-15', type: 'other', source: 'manual' },
            { id: 'old1', title: '初次约会那天', date: '2024-02-28', type: 'first_date', source: 'auto' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    assert.ok(!cell('2025-02-15').findAll(n => hasCls(n, 'rc-dot')).length, 'other does not draw a dot next year');
    assert.ok(cell('2025-02-28').findAll(n => hasCls(n, 'rc-dot')).length, 'non-other yearly dot drawn');

    cell('2025-02-28').dispatch('click');
    let dayList = dayEventsNode(ov(), '2025-02-28');
    assert.ok(dayItem(dayList, 'leap1') && dayItem(dayList, 'old1') && !dayItem(dayList, 'oth1'), 'day list matches month dot mapping');

    dayOpenBtn(dayList, 'leap1').dispatch('click');
    assert.equal(evYmd(ov(), 'y').value, '2024');
    assert.equal(evYmd(ov(), 'm').value, '2');
    assert.equal(evYmd(ov(), 'd').value, '29', 'editor keeps original leap date, not rewritten to current year');
    evNote(ov()).value = '闰日补注'; evNote(ov()).dispatch('input');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    const savedLeap = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(savedLeap.date, '2024-02-29');
    assert.equal(savedLeap.type, 'anniversary');
    assert.equal(savedLeap.note, '闰日补注');
    assert.ok(hasCls(cell('2025-02-28'), 'rc-sel'), 'after saving yearly occurrence stays on the day the user was viewing');
    assert.ok(dayEventsNode(ov(), '2025-02-28')?.textContent.includes('闰日补注'), 'record still visible on selected mapped day');

    // 新建后改日期跨月保存：当前选中日落到新日期并当场显示这条记录，剧情今天不变
    cell('2025-02-27').dispatch('click');
    byText(ov(), '添加纪念日').dispatch('click');
    evTitle(ov()).value = '改期看雪'; evTitle(ov()).dispatch('input');
    typeYmd(evEdits(ov())[0], '纪念日日期', '2025', '3', '2');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.ok(hasCls(cell('2025-03-02'), 'rc-sel'), 'selected day follows the saved new date');
    assert.ok(dayEventsNode(ov(), '2025-03-02')?.textContent.includes('改期看雪'), 'saved record visible right below the selected day');
    assert.equal(api.raw.storyDate, '2025-02-27', 'story today never changed');
    ui.destroy();
});

test('0.1.46-beta.2 卡/人设生日（含已存成 manual 的派生 id）：只改内容不改私密范围、保留 id 与 type、提示变手动与授权、note 无 maxlength 不截尾、无新开关', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.settings.anniversaries.includeBirthdays = false;
        s.events = [
            { id: 'card-birthday-abc', title: '乙生日', date: '2025-03-14', type: 'birthday', source: 'card' },
            { id: 'persona-birthday-def', title: '我生日', date: '2025-03-14', type: 'birthday', source: 'persona' },
            { id: 'card-birthday-saved', title: '旧存卡生日', date: '2025-03-14', type: 'birthday', source: 'manual', note: '原本只给自己看' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    const checkboxes = () => ov().findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'checkbox').length;
    const hintText = () => ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0].textContent;

    cell('2025-03-14').dispatch('click');
    const beforeSwitches = checkboxes();
    dayOpenBtn(ov(), 'card-birthday-abc').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(checkboxes(), beforeSwitches, 'no new switch added');
    assert.equal(evKinds(ov()), undefined, 'card birthday type is not switchable into a bypassing kind');
    assert.ok(ov().findAll(n => hasCls(n, 'rc-fixed-kind'))[0].textContent === '生日');
    const bdayHint = ov().findAll(n => hasCls(n, 'rc-ev-bday-hint'))[0].textContent;
    assert.match(bdayHint, /会成为手动记录/);
    assert.doesNotMatch(bdayHint, /发送|主开关|告诉角色|只给你看|会随/);
    assert.equal(bdayHint.split('。').filter(Boolean).length, 1, 'bdayNotice is one short sentence without repeating send rules');
    assert.equal(hintText(), '“生日也告诉角色”未开，这条生日的内容只给你看。');
    assert.equal(evNote(ov()).attributes.maxlength, undefined, 'no maxlength on note');

    const longNote = Array.from({ length: 80 }, (_, i) => `第${i + 1}行：记住这一天的细节`).join('\n') + '\n最后一行绝不能被吞掉';
    assert.ok(longNote.length > 1000);
    evNote(ov()).value = longNote; evNote(ov()).dispatch('input');
    assert.equal(evNote(ov()).value, longNote, 'input is never cut to 500 chars');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();

    const saved = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(saved.id, 'card-birthday-abc', 'card birthday id prefix preserved');
    assert.equal(saved.type, 'birthday', 'original birthday type kept');
    assert.equal(saved.source, 'manual', 'host save turns derived birthday into manual record');
    assert.equal(saved.note, longNote, 'every line and the final line saved intact');
    assert.equal(Object.hasOwn(api.raw.events.find(e => e.id === 'card-birthday-saved'), 'note') && api.raw.events.find(e => e.id === 'card-birthday-saved').note, '原本只给自己看');

    // 保存成 manual 后身份标签与私密提示仍按派生 id 识别，第一次编辑前后“只给自己看”范围不变
    const savedDayItem = ov().findAll(n => hasCls(n, 'rc-day-ev') && n.textContent.includes('乙生日'))[0];
    assert.ok(savedDayItem.textContent.includes('角色卡'), 'still tagged as card birthday after becoming manual');
    const annCard = annSheet(doc);
    const savedListItem = annCard.findAll(n => hasCls(n, 'rc-item') && n.textContent.includes('乙生日'))[0];
    assert.ok(savedListItem.textContent.includes('角色卡') && !savedListItem.textContent.includes('2025'), 'list tag and month-day stay like derived birthday');
    dayOpenBtn(dayEventsNode(ov(), '2025-03-14'), 'card-birthday-abc').dispatch('click');
    assert.equal(evNote(ov()).value, longNote, 'long note reopens complete, no swallowed tail');
    assert.equal(hintText(), '“生日也告诉角色”未开，这条生日的内容只给你看。', 'privacy unchanged after first save');

    api.raw.settings.anniversaries.includeBirthdays = true; ui.refresh();
    assert.equal(hintText(), '提醒时，内容会一起告诉角色。');
    assert.doesNotMatch(ov().findAll(n => hasCls(n, 'rc-ev-bday-hint'))[0].textContent, /告诉角色|发送/);
    api.raw.settings.injectEnabled = false; ui.refresh();
    assert.equal(hintText(), '现在暂停发给角色，内容只给你看。', 'pause wins even when birthday sharing allowed');
    api.raw.settings.injectEnabled = true; api.raw.settings.anniversaries.enabled = false; ui.refresh();
    assert.equal(hintText(), '“告诉角色”关着，内容只给你看。');
    api.raw.settings.anniversaries.enabled = true;
    byText(evEdits(ov())[0], '取消').dispatch('click');

    // 人设生日同样保留 persona-birthday- 前缀与原生日类型
    dayOpenBtn(dayEventsNode(ov(), '2025-03-14'), 'persona-birthday-def').dispatch('click');
    evNote(ov()).value = '人设生日小注'; evNote(ov()).dispatch('input');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    const savedP = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(savedP.id, 'persona-birthday-def');
    assert.equal(savedP.type, 'birthday');
    assert.equal(savedP.note, '人设生日小注');
    assert.equal(evEdits(ov()).length, 0, 'closed after saving');
    ui.destroy();
});

test('0.1.46-beta.2 内容提示与“会发给角色”预览：当天/周年/里程碑同规则、多行原样、跟随告诉角色/暂停/includeBirthdays/customEmpty 与真实原文', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = '2031-03-20';
        s.events = [
            { id: 'mDay', title: '今天聚会', date: '2031-03-20', type: 'anniversary', source: 'manual', note: '带伞\n穿外套' },
            { id: 'y1', title: '初遇纪念', date: '2030-03-20', type: 'relationship', source: 'manual', note: '周年回看' },
            { id: 'ms1', title: '百天旧约', date: addDays('2031-03-20', -99), type: 'anniversary', source: 'manual', note: '百日快乐' },
            { id: 'card-birthday-xyz', title: '卡生日', date: '2031-03-20', type: 'birthday', source: 'manual', note: '卡生日秘密' },
        ];
    });
    // 模拟与后端约定的发送契约：派生生日 id 前缀仍受 includeBirthdays 约束；note 随各条原有提醒一起拼入，内部换行不动
    let simState = null, simActual = '';
    const factsFor = (st, onlyEv) => {
        const one = structuredClone(st);
        one.settings.anniversaries = { ...(one.settings.anniversaries || {}), mode: 'notice', templates: {}, customInstruction: '' };
        one.events = onlyEv ? [{ ...onlyEv, note: undefined }] : onlyEv === undefined ? one.events.map(e => ({ ...e, note: undefined })) : [];
        return getPromptView(one, 'anniversaries', 'notice').actual;
    };
    const buildSim = (includeNotes = true) => {
        simState = structuredClone(api.raw);
        const clean = structuredClone(simState);
        clean.events = (clean.events || []).filter(ev => {
            const id = typeof ev.id === 'string' ? ev.id : '';
            const derived = id.startsWith('card-birthday-') || id.startsWith('persona-birthday-');
            return !derived || (ev.type === 'birthday' && simState.settings.anniversaries?.includeBirthdays === true);
        });
        let facts = factsFor(clean);
        if (facts) {
            for (const ev of clean.events) {
                const f = factsFor(clean, ev);
                if (f && facts.includes(f) && includeNotes && typeof ev.note === 'string' && ev.note.trim()) facts = facts.replace(f, `${f}：${ev.note.trim()}`);
            }
        }
        const mode = simState.settings.anniversaries?.mode || 'notice';
        const tpl = getPromptView(simState, 'anniversaries', mode).template || '';
        simActual = !facts || !tpl || mode === 'player' ? '' : (tpl.includes('{内容}') ? tpl.replace('{内容}', facts) : `${facts}。${tpl}`);
    };
    const origPv = api.getPromptView, origGs = api.getState;
    api.getPromptView = (kind, mode) => kind === 'anniversaries'
        ? { ...origPv(kind, mode), actual: (mode || 'notice') === (simState.settings.anniversaries?.mode || 'notice') ? simActual : '' }
        : origPv(kind, mode);
    api.getState = () => { const st = origGs(); st.preview = [st.preview, simActual].filter(Boolean).join('\n'); return st; };
    const refreshSim = (notes = true) => { buildSim(notes); ui.refresh(); };
    const sendLines = () => { ui.open('settings'); const t = profileText(overlays(doc)[0], 'anniversaries'); ui.open('calendar'); return t; };
    const ov = () => overlays(doc)[0];

    refreshSim(true);
    assert.deepEqual(sendLines(), ['今天聚会', '带伞\n穿外套', '初遇纪念 1周年', '周年回看', '百天旧约 第100天', '百日快乐'],
        'notes accompany day, yearly and milestone reminders when really in sent text, keeping line breaks');
    assert.ok(!sendLines().join('\n').includes('卡生日秘密'), 'saved-as-manual card birthday id stays private without includeBirthdays');

    api.raw.settings.anniversaries.includeBirthdays = true; refreshSim(true);
    assert.ok(sendLines().includes('卡生日') && sendLines().includes('卡生日秘密'), 'authorized birthday note appears when actually sent');
    api.raw.settings.anniversaries.includeBirthdays = false; refreshSim(true);

    // 原文里还没带 note（如旧原文/未刷新）：只读预览不把内容冒充成已发送
    refreshSim(false);
    const withoutNoteLines = sendLines();
    assert.ok(withoutNoteLines.includes('今天聚会') && withoutNoteLines.includes('初遇纪念 1周年') && !withoutNoteLines.some(x => x.includes('穿外套') || x.includes('周年回看') || x.includes('百日快乐')));

    // 打开选中日编辑器核对提示文案（不写工程说明、不提“只在当天”）
    ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === '2031-03-20')[0].dispatch('click');
    dayOpenBtn(dayEventsNode(ov(), '2031-03-20'), 'mDay').dispatch('click');
    const hintText = () => ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0]?.textContent;
    assert.equal(hintText(), '提醒时，内容会一起告诉角色。');
    assert.doesNotMatch(hintText(), /500|字|里程碑|当天.*才|只在当天/);

    api.raw.settings.anniversaries.enabled = false; refreshSim(true);
    assert.equal(hintText(), '“告诉角色”关着，内容只给你看。');
    assert.equal(profileOf((ui.open('settings'), ov()), 'anniversaries'), undefined, 'tell off: no preview section');
    ui.open('calendar');
    api.raw.settings.anniversaries.enabled = true; api.raw.settings.injectEnabled = false; refreshSim(true);
    assert.equal(hintText(), '现在暂停发给角色，内容只给你看。');
    assert.equal(profileOf((ui.open('settings'), ov()), 'anniversaries'), undefined, 'paused: no preview section');
    ui.open('calendar');

    // 自定义模板留空：customEmpty 命中，提示与真实预览一致；填上模板后恢复随提醒发送
    api.raw.settings.injectEnabled = true;
    Object.assign(api.raw.settings.anniversaries, { mode: 'custom', templates: { custom: '' }, customInstruction: '' });
    refreshSim(true);
    assert.equal(hintText(), '自定义模板未填写，现在不会发给角色。');
    assert.equal(profileOf((ui.open('settings'), ov()), 'anniversaries'), undefined, 'empty custom template not previewed as sent');
    ui.open('calendar');
    api.raw.settings.anniversaries.templates = { custom: '请记得：{内容}' };
    refreshSim(true);
    assert.equal(hintText(), '提醒时，内容会一起告诉角色。');
    assert.ok(sendLines().includes('带伞\n穿外套'), 'custom template carrying note is previewed once it really sends');
    ui.destroy();
});

test('0.1.46-beta.2 细栏当天也提醒具体名称：不带0天不丢名字、周年/里程碑语义保留、仍按最近一条', () => {
    const barEvent = doc => doc.body.findAll(n => hasCls(n, 'rc-bar'))[0]?.findAll(n => hasCls(n, 'rc-event'))[0];
    // 工单实测场景：2031-02-17 只有 2031-02-19「一起搬家」这一条，remindersEnabled 为 false
    const t = setup(s => {
        s.settings.onboardingDone = true; s.settings.remindersEnabled = false; s.storyDate = '2031-02-17';
        s.events = [{ id: 'move', title: '一起搬家', date: '2031-02-19', type: 'anniversary', source: 'manual' }];
    });
    assert.equal(barEvent(t.doc)?.textContent, '一起搬家 2天', '2 days before');
    t.api.raw.storyDate = '2031-02-18'; t.ui.refresh();
    assert.equal(barEvent(t.doc)?.textContent, '一起搬家 1天', '1 day before');
    t.api.raw.storyDate = '2031-02-19'; t.ui.refresh();
    assert.equal(barEvent(t.doc)?.textContent, '今天 一起搬家', 'on the day itself the specific name stays and no 0天 appears');
    assert.doesNotMatch(barEvent(t.doc).textContent, /0天|第100天/);

    // 周年当天：保留周年语义与具体名称
    t.api.raw.events = [{ id: 'yr', title: '一起看海', date: '2030-02-19', type: 'anniversary', source: 'manual' }]; t.ui.refresh();
    assert.equal(barEvent(t.doc).textContent, '今天 一起看海 1周年');

    // 里程碑当天：保留里程碑语义与具体名称
    t.api.raw.events = [{ id: 'ms', title: '初遇那天', date: addDays('2031-02-19', -99), type: 'anniversary', source: 'manual' }]; t.ui.refresh();
    assert.equal(barEvent(t.doc).textContent, '今天 初遇那天 第100天');

    // 仍只展示最近一条：今天的优先于两天后的，只画一颗事件 chip
    t.api.raw.events.push({ id: 'soon', title: '后天吃饭', date: '2031-02-21', type: 'anniversary', source: 'manual' }); t.ui.refresh();
    const chips = t.doc.body.findAll(n => hasCls(n, 'rc-bar'))[0].findAll(n => hasCls(n, 'rc-chip') && hasCls(n, 'rc-event'));
    assert.equal(chips.length, 1, 'only the nearest event chip is shown');
    assert.match(chips[0].textContent, /初遇那天/);
    t.ui.destroy();
});

test('0.1.46-beta.2 窄屏 CSS：390 保存区留滚动余量、长标题断行、内容展开与长文滚动规则齐全；类型标签不被注入 KIND_LABELS 覆盖', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const rule = sel => new RegExp(`\\.rc-root ${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] || '';
    const editRule = rule('.rc-ev-edit');
    const sm = /scroll-margin-bottom:\s*(\d+)px/.exec(editRule);
    assert.ok(sm && Number(sm[1]) >= 20, 'editor scroll margin leaves room below Save button on 390px screens');
    assert.match(rule('textarea.rc-input.rc-long-text.rc-ev-note-input'), /max-height:/);
    assert.match(rule('textarea.rc-input.rc-long-text'), /overflow-y:\s*auto/);
    assert.match(rule('.rc-day-ev-open'), /white-space:\s*normal/);
    assert.match(rule('.rc-day-ev-open'), /flex-wrap:\s*nowrap/);
    assert.match(rule('.rc-day-ev-title'), /flex:\s*1 1 auto/);
    assert.match(rule('.rc-day-ev-title'), /overflow-wrap:\s*anywhere/);
    assert.match(rule('.rc-day-ev-edit-word'), /flex:\s*0 0 auto/);
    assert.match(rule('.rc-ev-note-text'), /overflow-y:\s*auto/);
    assert.match(rule('.rc-ev-note-text.rc-ev-note-clamp'), /overflow:\s*hidden/);

    const { doc, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('calendar');
    byAria(openCalSheet(doc, 'ann'), '添加纪念日').dispatch('click');
    assert.deepEqual(evKinds(overlays(doc)[0]).children.map(n => n.textContent), ['纪念日', '生日', '自定义'], 'editor type labels never become date/cycle/weather injection labels');
    ui.open('settings');
    const injLabels = openAdvanced(doc).findAll(n => hasCls(n, 'rc-inject-k')).map(n => n.textContent);
    for (const label of ['日期', '周期', '纪念日', '天气']) assert.ok(injLabels.includes(label), `injection label ${label} intact`);
    ui.destroy();
});

test('引导“其他”ⓘ：内嵌与原生弹出都沿用通用 explained 网格，标签/开关/ⓘ 同行不挤，说明另起一行；默认起算日输入不受影响', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.doesNotMatch(css, /\.rc-onboard \.rc-explained\s*\{[^}]*display:\s*flex/, 'onboarding must not override the shared explained grid with flex');
    assert.match(/\.rc-root \.rc-explained\s*\{([^}]*)\}/.exec(css)?.[1] || '', /display:\s*grid/);
    assert.match(/\.rc-root \.rc-explained\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-template-columns:\s*minmax\(0, 1fr\) 24px/);
    assert.match(/\.rc-root \.rc-explained \.rc-info-btn\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-column:\s*2;\s*grid-row:\s*1/);
    assert.match(/\.rc-root \.rc-explained \.rc-info-body\s*\{([^}]*)\}/.exec(css)?.[1] || '', /grid-column:\s*1 \/ -1/);

    const inlineEnv = setupReal(s => { s.storyDate = null; }, withSetup);
    const inlineOb = obCard(inlineEnv.doc);

    const popEnv = setupReal(s => { s.storyDate = null; }, withSetup);
    const pops = installNativePopup(popEnv.doc);
    popEnv.ui.refresh();
    assert.equal(pops.length, 1);
    const roots = [['inline', inlineOb], ['popup', pops[0].dlg]];

    for (const [where, ob] of roots) {
        for (const [label, initiallyOn] of [['亲密记录', true], ['读取记忆插件', false]]) {
            const exp = ob.findAll(n => hasCls(n, 'rc-explained') && n.children.some(c => c.tagName === 'LABEL' && c.textContent.startsWith(label)))[0];
            assert.ok(exp, `${where}: ${label} uses .rc-explained`);
            const swLabel = exp.children.find(c => c.tagName === 'LABEL');
            const input = swLabel.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'checkbox')[0];
            const infoBtn = byAria(exp, `说明：${label}`);
            const infoWrap = infoBtn.parentNode;
            const body = infoWrap.findAll(n => hasCls(n, 'rc-info-body'))[0];
            assert.equal(exp.children.filter(c => c.tagName === 'LABEL').length, 1, `${where}: one switch label`);
            assert.equal(body.hidden, true, `${where}: folded initially`);
            assert.equal(input.checked, initiallyOn);
            infoBtn.dispatch('click');
            assert.equal(body.hidden, false, `${where}: explanation opens`);
            assert.equal(input.checked, initiallyOn, `${where}: opening info never toggles switch`);
            infoBtn.dispatch('click');
            assert.equal(body.hidden, true, `${where}: explanation closes again`);
        }
        const startExp = ob.findAll(n => hasCls(n, 'rc-explained') && hasCls(n, 'rc-first-start'))[0];
        assert.ok(startExp && byAria(startExp, '说明：默认起算日'), `${where}: start-day explained block intact`);
        assert.ok(startExp.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'number').length === 1, `${where}: start-day number input intact`);
    }
    popEnv.ui.destroy();
    inlineEnv.ui.destroy();
});

test('纪念日发送预览不虚报：第2000天等非固定档不算里程碑，子串 note/同名事件不混入，真实固定档仍列出', () => {
    const story = '2031-02-17';
    const day2000 = addDays(story, -1999); // 1999 天前 -> 第 2000 天
    assert.equal(diffDays(story, day2000), 1999);
    assert.equal(describeEvent({ title: '纪念两千天', date: day2000, type: 'anniversary' }, story).next.in, 0, 'old describeEvent next alone would falsely flag day 2000');
    assert.notEqual(day2000.slice(5), story.slice(5), 'not a yearly anniversary');

    const { doc, ui, api } = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = story;
        s.events = [
            { id: 't1', title: '合影留念', date: story, type: 'anniversary', source: 'manual', note: '公园长椅' },
            { id: 't2', title: '纪念两千天', date: day2000, type: 'anniversary', source: 'manual', note: '长椅' },
            { id: 't3', title: '合影留念', date: addDays(story, -500), type: 'other', source: 'manual', note: '五百天悄悄话' },
            { id: 't4', title: '一三一四', date: addDays(story, -1313), type: 'anniversary', source: 'manual', note: '纪念日那天' },
        ];
    });
    ui.open('settings');
    const ov = overlays(doc)[0];
    const lines = profileText(ov, 'anniversaries');
    assert.deepEqual(lines, ['合影留念', '公园长椅', '一三一四 第1314天', '纪念日那天'], 'preview lists exactly the real reminders and their actually-sent notes');
    const sendviewText = ov.findAll(n => hasCls(n, 'rc-sendview'))[0].textContent;
    assert.ok(!sendviewText.includes('纪念两千天') && !sendviewText.includes('2000') && !sendviewText.includes('五百天') && !sendviewText.includes('悄悄话'));
    assert.equal(api.getPromptView('anniversaries', 'notice').actual, '合影留念：纪念日：公园长椅；一三一四：第1314天里程碑：纪念日那天');
    ui.destroy();
});

test('纪念日发送预览的闰日回落与生日边界：平年 2/28 提醒 2/29，闰年 2/28 不提前，生日不算里程碑', () => {
    const { doc, ui, api } = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = '2025-02-28';
        s.events = [
            { id: 'la', title: '闰日之约', date: '2024-02-29', type: 'anniversary', source: 'manual' },
            { id: 'lb', title: '小满生日', date: '2024-02-29', type: 'birthday', source: 'manual' },
            { id: 'ms', title: '非档一千五', date: addDays('2025-02-28', -1499), type: 'anniversary', source: 'manual' },
        ];
    });
    ui.open('settings');
    const lines = () => profileText(overlays(doc)[0], 'anniversaries');
    assert.deepEqual(lines(), ['闰日之约 1周年', '小满生日'], '2/29 falls back to 2/28 in non-leap year for both anniversary and birthday');

    api.raw.storyDate = '2028-02-28'; ui.refresh(); // 2028 是闰年，2/28 不是 2/29 的回落提醒日
    assert.equal(profileText(overlays(doc)[0], 'anniversaries'), undefined, 'no anniversary row on 2/28 of a leap year');
    api.raw.storyDate = '2028-02-29'; ui.refresh();
    assert.deepEqual(lines(), ['闰日之约 4周年', '小满生日'], 'leap day itself reminds 4th anniversary and birthday');
    ui.destroy();
});

test('P1 纪念日编辑中底部不可删同一条；外部已删目标保存不复活不假报已保存；新建与普通删除不受影响', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true;
        s.events = [
            { id: 'm-active', title: '当前在改', date: '2025-03-14', type: 'anniversary', source: 'manual', note: '原注' },
            { id: 'm-other', title: '另一条记录', date: '2025-03-15', type: 'anniversary', source: 'manual' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const ann = () => annSheet(doc);
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    const rowOf = t => ann().findAll(n => hasCls(n, 'rc-item') && n.textContent.includes(t))[0];
    const delBtns = row => row.findAll(n => n.tagName === 'BUTTON' && (n.getAttribute('data-act') === 'del-event' || n.getAttribute('data-act') === 'confirm-del-event'));

    cell('2025-03-14').dispatch('click');
    dayOpenBtn(ov(), 'm-active').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    evNote(ov()).value = '写到一半的修改'; evNote(ov()).dispatch('input');

    assert.equal(delBtns(rowOf('当前在改')).length, 0, 'bottom row hides delete/confirm-delete while this id is being edited');
    assert.equal(delBtns(rowOf('另一条记录')).length, 1, 'other rows keep normal delete');
    byAria(rowOf('另一条记录'), '删除').dispatch('click');
    assert.ok(byText(rowOf('另一条记录'), '确认删'), 'two-step confirm still used for other rows');
    byText(rowOf('另一条记录'), '确认删').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls.filter(c => c[0] === 'deleteEvent').map(c => c[1]), ['m-other']);
    assert.deepEqual(api.raw.events.map(e => e.id), ['m-active']);
    assert.equal(evEdits(ov()).length, 1, 'single editor stays open');
    assert.equal(evNote(ov()).value, '写到一半的修改');

    // 外部已删（尚未推送 refresh），点保存：重新读取最新状态核对，不写、不复活、不假称已保存
    api.raw.events = [];
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.filter(c => c[0] === 'saveEvent').length, 0, 'saveEvent never called for deleted target');
    assert.equal(api.raw.events.length, 0, 'manual record stays deleted (no 0->1 resurrection)');
    const msgTexts = ov().findAll(n => hasCls(n, 'rc-msg') && n.attributes.role === 'status').map(n => n.textContent);
    const localErrs = ov().findAll(n => hasCls(n, 'rc-drawer-error') && n.hidden === false).map(n => n.textContent);
    assert.ok(localErrs.some(t => t.includes('已被删除或不存在')), 'shows explicit not-saved reason beside drawer buttons');
    assert.ok(!msgTexts.includes('已保存') && !ov().textContent.includes('已保存'), 'does not show 已保存');
    assert.deepEqual(msgTexts, ['已删除'], 'failed drawer save adds no new top banner; only earlier list-delete notice remains');
    assert.equal(evEdits(ov()).length, 1, 'draft stays open so player can cancel');
    byText(evEdits(ov())[0], '取消').dispatch('click');
    assert.equal(evEdits(ov()).length, 0);

    // deleted:true 标记也视为已失效目标
    api.raw.events = [{ id: 'm-flag', title: '带删除标记', date: '2025-03-14', type: 'anniversary', source: 'manual' }];
    ui.refresh();
    dayOpenBtn(ov(), 'm-flag')?.dispatch('click'); // 选中日是 3-16 时 dayOpenBtn 不在选日列表则从底部列表改
    if (!evEdits(ov()).length) evEditBtn(rowOf('带删除标记')).dispatch('click');
    evNote(ov()).value = '改了再被标删'; evNote(ov()).dispatch('input');
    api.raw.events[0].deleted = true;
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.filter(c => c[0] === 'saveEvent').length, 0, 'deleted-flagged record also not saved');
    byText(evEdits(ov())[0], '取消').dispatch('click');

    // 新建草稿首次保存正常
    cell('2025-03-16').dispatch('click');
    if (!cell('2025-03-16').className.includes('rc-sel')) cell('2025-03-16').dispatch('click');
    byText(ov(), '添加纪念日').dispatch('click');
    evTitle(ov()).value = '全新第一条'; evTitle(ov()).dispatch('input');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.filter(c => c[0] === 'saveEvent').length, 1, 'new draft still saves on first try');
    assert.equal(api.raw.events.filter(e => e.title === '全新第一条').length, 1);
    assert.equal(evEdits(ov()).length, 0);
    ui.destroy();
});

test('P2 编辑中取消选日/换选日/设为今天/手动改剧情今天均有唯一可操作编辑器，原日期与草稿不丢，换聊天不写错', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = '2025-03-10'; s.dateMode = 'manual'; s.weatherChatKey = 'chat-1';
        s.events = [
            { id: 'ev-a', title: '原记录A', date: '2025-03-14', type: 'anniversary', source: 'manual', note: '原注' },
            { id: 'ev-b', title: '原记录B', date: '2025-03-20', type: 'anniversary', source: 'manual' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const cell = d => ov().findAll(n => n.tagName === 'BUTTON' && n.attributes['aria-label'] === d)[0];
    const selectDay = d => { if (!hasCls(cell(d), 'rc-sel')) cell(d).dispatch('click'); };
    const ymdOf = () => ['y', 'm', 'd'].map(k => evYmd(ov(), k).value);

    // 1) 已有记录写脏后取消选日：编辑器不消失、能点取消/保存；点 ＋/改 不覆盖且滚向真实存在的编辑器
    selectDay('2025-03-14');
    dayOpenBtn(ov(), 'ev-a').dispatch('click');
    evNote(ov()).value = '取消选日也不丢的注'; evNote(ov()).dispatch('input');
    cell('2025-03-14').dispatch('click'); // 反选 -> ui.selected = null
    assert.equal(evEdits(ov()).length, 1, 'editor stays rendered when selection cleared');
    assert.equal(evNote(ov()).value, '取消选日也不丢的注');
    assert.deepEqual(ymdOf(), ['2025', '3', '14']);
    doc.scrolls.length = 0;
    byAria(annSheet(doc), '添加纪念日').dispatch('click');
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(evNote(ov()).value, '取消选日也不丢的注');
    const openDrawer = ov().findAll(n => hasCls(n, 'rc-day-drawer'))[0];
    assert.ok(openDrawer && openDrawer.isConnected && openDrawer.contains(evEdits(ov())[0]), 'already-open drawer editor stays connected and visible');
    assert.ok(!doc.scrolls.some(([n]) => hasCls(n, 'rc-ev-edit')), 're-opening never scrolls outer containers');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.events.find(e => e.id === 'ev-a').note, '取消选日也不丢的注');
    assert.equal(api.raw.events.length, 2);
    assert.equal(evEdits(ov()).length, 0);

    // 2) 写脏后点日期行的“设为今天”（内部把 ui.selected 清空）：编辑器仍在，取消后不写入
    selectDay('2025-03-14');
    dayOpenBtn(ov(), 'ev-a').dispatch('click');
    evTitle(ov()).value = '改名草稿'; evTitle(ov()).dispatch('input');
    const dayTop = ov().findAll(n => hasCls(n, 'rc-day-top'))[0];
    byText(dayTop, '设为今天').dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.storyDate, '2025-03-14');
    assert.equal(evEdits(ov()).length, 1, 'editor survives 设为今天 clearing ui.selected');
    assert.equal(evTitle(ov()).value, '改名草稿');
    assert.deepEqual(ymdOf(), ['2025', '3', '14']);
    byText(evEdits(ov())[0], '取消').dispatch('click');
    assert.equal(evEdits(ov()).length, 0);
    assert.equal(api.raw.events.find(e => e.id === 'ev-a').title, '原记录A', 'cancelled draft never written');

    // 3) 手动选日调整剧情今天（picking）：过程中与选完后编辑器都唯一可见，保存仍落原记录原日期
    selectDay('2025-03-20');
    dayOpenBtn(ov(), 'ev-b').dispatch('click');
    evNote(ov()).value = '改剧情日期间写的内容'; evNote(ov()).dispatch('input');
    byAria(storyCard(ov()), '今天').dispatch('click'); // 打开 storyPick（手动模式）
    assert.equal(evEdits(ov()).length, 1, 'editor stays reachable even while picking story date');
    cell('2025-03-22').dispatch('click'); // picking 点格设剧情今天，宿主回调后 ui.storyPick/ui.selected 清空
    await tick(); await tick();
    assert.equal(api.raw.storyDate, '2025-03-22');
    assert.equal(evEdits(ov()).length, 1, 'editor still visible after story date pick cleared selection');
    assert.equal(evNote(ov()).value, '改剧情日期间写的内容');
    assert.deepEqual(ymdOf(), ['2025', '3', '20'], 'record date untouched by story date change');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    const evB = api.raw.events.find(e => e.id === 'ev-b');
    assert.equal(evB.note, '改剧情日期间写的内容');
    assert.equal(evB.date, '2025-03-20', 'saved to original record date, not new story day');
    assert.equal(api.raw.events.length, 2, 'no extra record created');

    // 4) 新建写脏草稿：反选与改选其他日子都保留原草稿日期和内容，保存落自己日期
    selectDay('2025-03-21');
    byText(ov(), '添加纪念日').dispatch('click');
    evTitle(ov()).value = '跨日新建草稿'; evTitle(ov()).dispatch('input');
    evNote(ov()).value = '新建细节'; evNote(ov()).dispatch('input');
    cell('2025-03-21').dispatch('click'); // 反选
    assert.equal(evEdits(ov()).length, 1);
    cell('2025-03-25').dispatch('click'); // 改选 3-25
    assert.equal(evEdits(ov()).length, 1);
    assert.equal(evTitle(ov()).value, '跨日新建草稿');
    assert.deepEqual(ymdOf(), ['2025', '3', '21'], 'dirty new draft keeps its own date instead of following selection');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    const added = api.raw.events.find(e => e.title === '跨日新建草稿');
    assert.ok(added && added.date === '2025-03-21' && added.note === '新建细节');
    assert.equal(api.raw.events.length, 3);

    // 5) 换聊天：写脏草稿丢弃，旧 DOM 按钮也不会再写入
    selectDay('2025-03-14');
    dayOpenBtn(ov(), 'ev-a').dispatch('click');
    evNote(ov()).value = '聊天一未存草稿'; evNote(ov()).dispatch('input');
    const staleSave = byText(evEdits(ov())[0], '保存');
    const savesBefore = api.calls.filter(c => c[0] === 'saveEvent').length;
    api.raw.weatherChatKey = 'chat-2'; ui.refresh();
    assert.equal(evEdits(ov()).length, 0, 'draft dropped on chat switch');
    assert.equal(ui.hasUnsavedWork(), false);
    staleSave.dispatch('click');
    await tick(); await tick();
    assert.equal(api.calls.filter(c => c[0] === 'saveEvent').length, savesBefore, 'stale editor save button after chat switch writes nothing');
    assert.equal(api.raw.events.find(e => e.id === 'ev-a').note, '取消选日也不丢的注', 'stored event note unchanged');
    ui.destroy();
});

test('自定义(other)一次性：保留原日倒计时/提醒与原日发送，过期无周年/里程碑/闰日回落，不在他人提醒日混入预览', async () => {
    const o = { title: '闰日自定义', date: '2024-02-29', type: 'other' };
    assert.equal(describeEvent(o, '2024-02-25').text, '4天后');
    assert.equal(describeEvent(o, '2024-02-25').next.in, 4, 'future countdown kept');
    assert.equal(describeEvent(o, '2024-02-29').text, '就是今天');
    assert.equal(describeEvent(o, '2024-02-29').next.in, 0, 'original day still today');
    for (const d of ['2024-03-01', addDays('2024-02-29', 99), '2025-02-28', '2025-03-01']) {
        const r = describeEvent(o, d);
        assert.equal(r.next, null, `no next reminder for other after original day (${d})`);
        assert.doesNotMatch(r.text, /周年|还有\d+天|第\d+天/);
    }
    const normalLeap = describeEvent({ title: '普通纪念', date: '2024-02-29', type: 'anniversary' }, '2025-02-28');
    assert.match(normalLeap.text, /1周年/); // 其他类型的周年与闰日回落不受影响

    // 细栏：临近首次倒计时与原日提醒保留，过后不再出现
    const bar = doc => doc.body.findAll(n => hasCls(n, 'rc-bar'))[0];
    const evChip = doc => bar(doc).findAll(n => hasCls(n, 'rc-chip') && hasCls(n, 'rc-event'))[0];
    const t = setup(s => {
        s.settings.onboardingDone = true; s.settings.remindersEnabled = false; s.storyDate = '2031-02-17';
        s.events = [{ id: 'bar-other', title: '一起搬家', date: '2031-02-19', type: 'other', source: 'manual' }];
    });
    assert.equal(evChip(t.doc)?.textContent, '一起搬家 2天');
    t.api.raw.storyDate = '2031-02-19'; t.ui.refresh();
    assert.equal(evChip(t.doc)?.textContent, '今天 一起搬家');
    t.api.raw.storyDate = '2031-02-20'; t.ui.refresh();
    assert.equal(evChip(t.doc), undefined, 'no bar reminder after one-time custom day passed');
    t.ui.destroy();

    // 预览：原日真实发送时按原模板/开关显示名称与内容；过期周年日与第100天（含子串 note）不混入
    const p = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = '2031-02-17';
        s.events = [
            { id: 'ot-today', title: '今天自定义', date: '2031-02-17', type: 'other', source: 'manual', note: '只原日这次' },
            { id: 'ot-ann', title: '去年自定义', date: '2030-02-17', type: 'other', source: 'manual', note: '旧周年附注' },
            { id: 'ot-100', title: '百日自定义', date: addDays('2031-02-17', -99), type: 'other', source: 'manual', note: '只原日' },
        ];
    });
    const actualNotice = p.api.getPromptView('anniversaries', 'notice').actual;
    assert.match(actualNotice, /今天自定义/);
    assert.ok(!actualNotice.includes('去年自定义') && !actualNotice.includes('百日自定义'), 'real backend excludes past other on anniversary/day100');
    const lines = () => { p.ui.open('settings'); return profileText(overlays(p.doc)[0], 'anniversaries'); };
    assert.deepEqual(lines(), ['今天自定义', '只原日这次'], 'expired other titles and substring notes never enter preview alongside real reminders');

    p.api.raw.settings.anniversaries.enabled = false; p.ui.refresh(); // 「告诉角色」关
    assert.equal(profileText(overlays(p.doc)[0], 'anniversaries'), undefined, 'tell off -> nothing sent or previewed');
    p.api.raw.settings.anniversaries.enabled = true; p.api.raw.settings.anniversaries.mode = 'care'; p.ui.refresh();
    assert.ok(lines().includes('今天自定义') && lines().includes('只原日这次'), 'follows existing template/mode when original day reminder is sent');
    p.ui.destroy();
});

test('自定义列表不显示错误下次里程碑，极短提示只提醒原日；不改类别时保留 type/id，改为“纪念日”后恢复周年', async () => {
    const { doc, api, ui } = setup(s => {
        s.settings.onboardingDone = true; s.storyDate = '2025-03-10';
        s.events = [
            { id: 'o-keep', title: '旧自定义', date: '2024-03-10', type: 'other', source: 'manual' },
            { id: 'o-next', title: '快满百日', date: addDays('2025-03-10', -90), type: 'other', source: 'manual' },
        ];
    });
    ui.open('calendar');
    const ov = () => overlays(doc)[0];
    const ann = () => annSheet(doc);
    const itemOf = title => ann().findAll(n => hasCls(n, 'rc-item') && n.textContent.includes(title))[0];

    const keepText = itemOf('旧自定义').textContent;
    assert.match(keepText, /自定义/);
    assert.match(keepText, /365天前/);
    assert.doesNotMatch(keepText, /周年|还有\d+天|第\d+天/, 'historical custom shows elapsed date only, not wrong next milestone');
    assert.doesNotMatch(itemOf('快满百日').textContent, /还有9天|第100天/);

    evEditBtn(itemOf('旧自定义')).dispatch('click');
    assert.equal(evKinds(ov()).findAll(n => n.attributes['aria-checked'] === 'true')[0].textContent, '自定义');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0].textContent, '只在记录当天把内容告诉角色。');
    api.raw.settings.anniversaries.enabled = false; ui.refresh();
    assert.equal(ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0].textContent, '“告诉角色”关着，内容只给你看。', 'off switch still wins over custom one-time hint');
    api.raw.settings.anniversaries.enabled = true; ui.refresh();
    assert.equal(ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0].textContent, '只在记录当天把内容告诉角色。');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    let saved = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(saved.type, 'other', 'unchanged custom keeps type other');
    assert.equal(saved.id, 'o-keep', 'id unchanged');

    evEditBtn(itemOf('旧自定义')).dispatch('click');
    byText(evKinds(ov()), '纪念日').dispatch('click');
    assert.equal(ov().findAll(n => hasCls(n, 'rc-ev-note-hint'))[0].textContent, '提醒时，内容会一起告诉角色。');
    byText(evEdits(ov())[0], '保存').dispatch('click');
    await tick(); await tick();
    saved = api.calls.filter(c => c[0] === 'saveEvent').at(-1)[1];
    assert.equal(saved.type, 'anniversary', 'switching to 纪念日 sets type anniversary');
    assert.equal(saved.id, 'o-keep');
    const savedHintLine = itemOf('旧自定义').findAll(n => hasCls(n, 'rc-hint'))[0].textContent;
    assert.match(savedHintLine, / · 纪念日 · /, 'list kind label becomes 纪念日');
    assert.doesNotMatch(savedHintLine, /自定义/, 'kind label no longer says 自定义');
    const onAnniv = describeEvent(saved, '2026-03-10');
    assert.equal(onAnniv.next.in, 0);
    assert.equal(onAnniv.next.label, '2周年', 'yearly anniversary reminder restored after switching type (2024->2026)');
    assert.equal(describeEvent(saved, '2025-03-10').next.label, '1周年');
    assert.ok(api.raw.events.every(e => e.id !== 'o-keep' || e.type === 'anniversary'));
    ui.destroy();
});

test('选中日操作区 CSS：三个动作居中、按压手绘圈、确认槽稳定且不改按钮字体', async () => {
    const css = await (await import('node:fs/promises')).readFile(new URL('../style.css', import.meta.url), 'utf8');
    const marker = css.indexOf('/* 选中日操作区（最终选定稿合并值）');
    const endMarker = css.indexOf('/* 选中日原位轻提示行', marker);
    assert.ok(marker > 0 && endMarker > marker);
    const section = css.slice(marker, endMarker);
    assert.doesNotMatch(section, /span\.rc-grow/);
    assert.match(section, /\.rc-day-actions\s*\{[^}]*display:\s*flex[^}]*justify-content:\s*center[^}]*gap:/s);
    assert.match(section, /\.rc-day-actions:empty\s*\{\s*display:\s*none/);
    assert.match(section, /rc-day-set-today:active::after/);
    assert.match(section, /rc-day-actions > \.rc-btn:active::after/);
    assert.doesNotMatch(section, /:hover::after|:focus-visible::after/);
    assert.match(section, /rc-ity-act::before\s*\{[^}]*确认删亲密[^}]*visibility:\s*hidden/s);
    assert.equal((section.match(/(?:^|\n)\.rc-root \.rc-day-row\s*\{/g) || []).length, 1);
    assert.match(section, /\.rc-day-actions\s*\{[^}]*flex-wrap:\s*wrap/s);
    assert.match(section, /\.rc-day-actions > \.rc-btn\s*\{[^}]*min-height:\s*36px[^}]*white-space:\s*nowrap/s);
    assert.equal((section.match(/M22%2010\.6/g) || []).length, 2, 'one ring shape with prefixed and standard masks');
    const support = section.indexOf('@supports ((');
    assert.ok(support > 0); assert.doesNotMatch(section.slice(0, support), /::after/);
    assert.match(section.slice(support), /rc-btn\.rc-danger::after/);
    assert.match(section.slice(support), /\[aria-disabled="true"\]\)::after\s*\{\s*content:\s*none/);
    assert.match(section, /pointer-events:\s*none/);
    assert.match(css, /\.rc-day-top[^}]*justify-content:\s*space-between/);
    const footer = /\.rc-drawer-foot > \.rc-btn\s*\{([^}]*)\}/.exec(css)?.[1] || '';
    assert.ok(footer); assert.doesNotMatch(footer, /font-size|font-weight|font-family/);
});
