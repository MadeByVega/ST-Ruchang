import test from 'node:test';
import assert from 'node:assert/strict';
import { mountUI, describeEvent, monthGrid, addDays, diffDays, toDays } from '../ui.js';

// ---------- 最小假 DOM ----------
class Node {
    constructor(tag, doc) {
        this.tagName = tag.toUpperCase();
        this.ownerDocument = doc;
        this.childNodes = [];
        this.parentNode = null;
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
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); }
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter(x => x !== f); }
    dispatch(type, extra = {}) {
        const ev = { type, target: this, key: extra.key, ...extra };
        let n = this;
        while (n) { for (const f of n.listeners[type] || []) f(ev); n = n.parentNode; }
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
    const doc = { listeners: {} };
    doc.createElement = t => new Node(t, doc);
    doc.createTextNode = t => new TextNode(t, doc);
    doc.documentElement = new Node('html', doc);
    doc.body = doc.documentElement.appendChild(new Node('body', doc));
    doc.getElementById = id => doc.documentElement.findAll(n => n.id === id)[0] || null;
    doc.addEventListener = (t, f) => (doc.listeners[t] ||= []).push(f);
    doc.removeEventListener = (t, f) => { doc.listeners[t] = (doc.listeners[t] || []).filter(x => x !== f); };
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
            cycleInfo: st.settings.cycleEnabled ? { date: st.storyDate, day: 3, length: 28, phase: 'period', phaseName: '经期', description: '<b>x</b>', periodStart: '2025-03-08', ovulationDate: '2025-03-22', reactions: ['腹痛'], pregnancy: st.cycle.pregnancy.enabled && st.cycle.pregnancy.conceivedDate ? { weeks: 3, days: 2, dueDate: '2025-11-22' } : null } : null,
            preview: '[如常] 剧情日 2025-03-10',
        }),
        updateSettings: async p => { calls.push(['updateSettings', p]); Object.assign(st.settings, p); after(); },
        setStoryDate: async d => { calls.push(['setStoryDate', d]); st.storyDate = d; after(); },
        saveEvent: async e => { calls.push(['saveEvent', e]); const i = st.events.findIndex(x => x.id === e.id); if (i >= 0) st.events[i] = e; else st.events.push(e); after(); },
        deleteEvent: async id => { calls.push(['deleteEvent', id]); st.events = st.events.filter(e => e.id !== id); after(); },
        updateCycle: async p => { calls.push(['updateCycle', p]); Object.assign(st.cycle, p); after(); },
        recognizeOnce: async () => { calls.push(['recognizeOnce']); },
        getConnections: () => [{ id: 'p1', name: '便宜连接' }],
        tryPregnancy: async () => { calls.push(['tryPregnancy']); return { eligible: true, conceived: false, reason: 'evaluated' }; },
        bind(u) { ui = u; },
    };
    return api;
}
const tick = () => new Promise(r => setTimeout(r, 0));
const byText = (root, text) => root.findAll(n => n.tagName === 'BUTTON' && n.textContent === text)[0];
const hasCls = (n, c) => (' ' + n.className + ' ').includes(' ' + c + ' ');
const overlays = doc => doc.body.children.filter(n => hasCls(n, 'rc-overlay'));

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
    assert.match(bar.textContent, /经期 D3/);
    assert.ok(doc.getElementById('rc_wand'));
    assert.equal(doc.getElementById('rc_wand').parentNode.id, 'extensionsMenu');
    assert.equal(doc.getElementById('rc_settings').parentNode.id, 'extensions_settings2');
    assert.equal(overlays(doc).length, 1, 'onboarding shown once');
    ui.refresh();
    assert.equal(overlays(doc).length, 1);
    assert.equal(doc.body.findAll(n => hasCls(n, 'rc-bar')).length, 1, 'refresh does not duplicate bar');
    ui.destroy();
    assert.equal(doc.body.findAll(n => typeof n.className === 'string' && n.className.includes('rc-')).length, 0);
    assert.equal(doc.getElementById('rc_wand'), null);
    assert.equal(doc.getElementById('rc_settings'), null);
});

test('onboarding start saves date and marks done; skip works', async () => {
    const { doc, api } = setup(s => { s.storyDate = null; });
    const ob = overlays(doc)[0];
    const date = ob.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'date')[0];
    date.value = '2025-06-01';
    date.dispatch('input');
    byText(ob, '直接开始').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(api.calls[0], ['updateSettings', { onboardingDone: true, cycleEnabled: true }]);
    assert.deepEqual(api.calls[1], ['setStoryDate', '2025-06-01']);
    assert.equal(overlays(doc).length, 0);

    const t2 = setup();
    byText(overlays(t2.doc)[0], '跳过').dispatch('click');
    await tick();
    assert.deepEqual(t2.api.calls, [['updateSettings', { onboardingDone: true }]]);
    assert.equal(overlays(t2.doc).length, 0);
});

test('onboarding adjust opens settings tab', async () => {
    const { doc } = setup();
    byText(overlays(doc)[0], '调整').dispatch('click');
    await tick(); await tick();
    const ov = overlays(doc);
    assert.equal(ov.length, 1);
    assert.ok(ov[0].findAll(n => hasCls(n, 'rc-tab') && hasCls(n, 'rc-on'))[0].textContent === '设置');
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
    byText(ov, '交还自动').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['setStoryDate', null]);

    // 点日历格子 -> 记一笔
    ov = overlays(doc)[0];
    ov.findAll(n => n.attributes['aria-label'] === '2025-03-14')[0].dispatch('click');
    ov = overlays(doc)[0];
    byText(ov, '记一笔').dispatch('click');
    ov = overlays(doc)[0];
    const title = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '例如：第一次见面')[0];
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
    assert.match(ov.textContent, /腹痛/);
    assert.equal(ov.findAll(n => n.tagName === 'B' && n.parentNode && hasCls(n.parentNode, 'rc-desc')).length, 0);
    const len = ov.findAll(n => n.tagName === 'INPUT' && n.attributes.min === '14')[0];
    len.value = '99';
    len.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { length: 90 }]);
    ov = overlays(doc)[0];
    byText(ov, '＋ 反应').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions, [{ name: '新反应', probability: 0.3 }]);
    ov = overlays(doc)[0];
    const pct = ov.findAll(n => n.attributes['aria-label'] === '概率')[0];
    assert.equal(pct.value, '30', 'host 0..1 shown as percent');
    pct.value = '45';
    pct.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1)[1].reactions, [{ name: '新反应', probability: 0.45 }]);
    ov = overlays(doc)[0];
    const phaseName = ov.findAll(n => n.attributes.placeholder === '经期' && n.attributes['aria-label'] === '阶段名称')[0];
    phaseName.value = '小日子';
    phaseName.dispatch('change');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { phaseNames: { period: '小日子' } }]);
    ov = overlays(doc)[0];
    byText(ov, '关怀').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['updateCycle', { mode: 'care' }]);
    ov = overlays(doc)[0];
    assert.ok(ov.findAll(n => n.tagName === 'TEXTAREA').length === 0);
    byText(ov, '自定义').dispatch('click');
    await tick();
    assert.equal(overlays(doc)[0].findAll(n => n.tagName === 'TEXTAREA').length, 1);
});

test('pregnancy only via explicit enable and manual try; reset', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('cycle');
    let ov = overlays(doc)[0];
    assert.equal(byText(ov, '尝试一次'), undefined, 'hidden until enabled');
    const sw = ov.findAll(n => n.tagName === 'LABEL' && n.textContent === '允许怀孕情节')[0];
    const cb = sw.findAll(n => n.tagName === 'INPUT')[0];
    cb.checked = true;
    cb.dispatch('change');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.enabled, true);
    assert.ok(!api.calls.some(c => c[0] === 'tryPregnancy'));
    ov = overlays(doc)[0];
    const prob = ov.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('成功概率%'))[0].findAll(n => n.tagName === 'INPUT')[0];
    prob.value = '20'; prob.dispatch('change');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.probability, 0.2);
    ov = overlays(doc)[0];
    byText(ov, '尝试一次').dispatch('click');
    await tick();
    assert.deepEqual(api.calls.at(-1), ['tryPregnancy']);
    assert.match(overlays(doc)[0].textContent, /这次没有怀上/);
    api.raw.cycle.pregnancy.conceivedDate = '2025-03-01';
    ui.refresh();
    ov = overlays(doc)[0];
    assert.match(ov.textContent, /孕 3 周 2 天/);
    assert.match(ov.textContent, /预产期 2025-11-22/);
    byText(ov, '重置').dispatch('click');
    await tick();
    assert.equal(api.calls.at(-1)[1].pregnancy.conceivedDate, null);
    assert.equal(api.calls.at(-1)[1].pregnancy.enabled, true);
});

test('settings: module toggles, preview, smart needs confirm with cost/scope', async () => {
    const { doc, api, ui } = setup(s => { s.settings.onboardingDone = true; });
    ui.open('settings');
    let ov = overlays(doc)[0];
    assert.match(ov.textContent, /\[如常\] 剧情日 2025-03-10/);
    for (const t of ['剧情日', '纪念日', '周期', '提醒', '写入提示词', '细栏', '同一 Persona 共享周期设置']) {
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
    doc.listeners.keydown.forEach(f => f({ key: 'Escape' }));
    assert.equal(overlays(doc).length, 1, 'onboarding remains while panel closed');
    assert.ok(byText(overlays(doc)[0], '直接开始'));
    ui.destroy();
    assert.equal((doc.listeners.keydown || []).length, 0);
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
    api.tryPregnancy = async () => {
        const r = evaluatePregnancy(api.raw.cycle, { date: api.raw.storyDate, id: 'chat:1' });
        if (r.conceived) api.raw.cycle.pregnancy.conceivedDate = api.raw.storyDate;
        return r;
    };
    const ui = mountUI(api);
    api.bind(ui);
    const bar = env.form.children[0];
    assert.match(bar.textContent, /经期 D3/);
    assert.ok(hasCls(bar.findAll(n => hasCls(n, 'rc-cycle'))[0], 'rc-period'));
    ui.open('cycle');
    let ov = overlays(env.doc)[0];
    assert.match(ov.textContent, /困倦/);
    assert.equal(ov.findAll(n => n.attributes['aria-label'] === '概率')[0].value, '100');
    byText(ov, '尝试一次').dispatch('click');
    await tick();
    ui.refresh();
    ov = overlays(env.doc)[0];
    assert.match(ov.textContent, /孕 2 周 0 天/);
    assert.match(ov.textContent, /预产期 2025-12-01/);
    ui.open('settings');
    assert.match(overlays(env.doc)[0].textContent, /剧情生理阶段/);
    ui.destroy();
});

test('onboarding without open chat still finishes and shows host error', async () => {
    const { doc, api } = setup(s => { s.storyDate = null; });
    api.setStoryDate = async () => { throw new Error('请先打开聊天'); };
    const ob = overlays(doc)[0];
    const date = ob.findAll(n => n.tagName === 'INPUT' && n.attributes.type === 'date')[0];
    date.value = '2025-06-01';
    date.dispatch('input');
    byText(ob, '直接开始').dispatch('click');
    await tick(); await tick();
    assert.equal(api.raw.settings.onboardingDone, true);
    const ov = overlays(doc);
    assert.equal(ov.length, 1);
    assert.match(ov[0].textContent, /请先打开聊天/);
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

test('real entry buttons open the panel as top-layer modal and close it', async () => {
    const { doc, form, ui } = setupReal(s => { s.settings.onboardingDone = true; });
    assert.equal(doc.topLayer.length, 0);
    const entries = [
        ['魔法棒', () => doc.getElementById('rc_wand')],
        ['扩展设置', () => byText(doc.getElementById('rc_settings'), '打开如常')],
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

test('onboarding and panel never stack; panel from wand replaces onboarding', async () => {
    const { doc, api } = setupReal();
    assert.equal(doc.topLayer.length, 1);
    assert.ok(byText(topDialog(doc), '直接开始'), 'onboarding is modal');
    doc.getElementById('rc_wand').dispatch('click');
    assert.equal(doc.topLayer.length, 1);
    assert.ok(isPanel(topDialog(doc)));
    assert.equal(overlays(doc).length, 1);
    byText(topDialog(doc), '×').dispatch('click');
    await tick();
    assert.equal(doc.topLayer.length, 1);
    assert.ok(byText(topDialog(doc), '直接开始'), 'onboarding returns after panel closes');
    // Esc 只隐藏本次引导，不写设置
    topDialog(doc).dispatch('cancel', { preventDefault() {} });
    await tick();
    assert.equal(doc.topLayer.length, 0);
    assert.equal(overlays(doc).length, 0);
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
    const title = d.findAll(n => n.tagName === 'INPUT' && n.attributes.placeholder === '例如：第一次见面')[0];
    title.focus();
    title.value = '初雪';
    title.dispatch('input');
    const fold = d.findAll(n => n.tagName === 'DETAILS')[0];
    fold.open = true; fold.dispatch('toggle');
    ui.refresh(); // 宿主事件触发的刷新
    assert.equal(topDialog(doc), d, 'same dialog reused');
    const now = doc.activeElement;
    assert.equal(now.tagName, 'INPUT');
    assert.equal(now.attributes.placeholder, '例如：第一次见面');
    assert.ok(d.contains(now), 'focus stays inside panel');
    assert.equal(now.value, '初雪');
    assert.equal(d.findAll(n => n.tagName === 'DETAILS')[0].getAttribute('open'), '', 'fold stays open');
});
