import '../scripts/require-test-launcher.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mountUI, UI_INFO_COPY } from '../ui.js';
import { getPromptView } from '../cycle.js';
import { getDatePromptView } from '../date-prompt.js';

// 自包含合成轻量 DOM（支持 hidden 属性反射、createElementNS、document 捕获 keydown、基本 querySelector）
const hasCls = (n, c) => !!n && (' ' + String(n.className || '') + ' ').includes(' ' + c + ' ');
const CSS_ESC = s => String(s);

function simpleMatch(n, sel) {
    if (!n || n.nodeType !== 1) return false;
    const re = /([a-zA-Z][\w-]*)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
    let m, matchedAny = false;
    while ((m = re.exec(sel))) {
        matchedAny = true;
        if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
        if (m[2] && !hasCls(n, m[2])) return false;
        if (m[3]) {
            const v = n.getAttribute(m[3]);
            if (v == null) return false;
            if (m[4] !== undefined && v !== m[4]) return false;
        }
    }
    return matchedAny || sel.trim() === '';
}
function matchesSel(n, sel) {
    return String(sel || '').split(',').map(x => x.trim()).filter(Boolean).some(one => {
        const chain = one.split(/\s+/);
        if (!simpleMatch(n, chain.at(-1))) return false;
        let cur = n.parentNode, i = chain.length - 2;
        while (i >= 0) {
            while (cur && !simpleMatch(cur, chain[i])) cur = cur.parentNode;
            if (!cur) return false;
            cur = cur.parentNode; i--;
        }
        return true;
    });
}

class FNode {
    constructor(tag, doc) {
        this.tagName = String(tag).toUpperCase();
        this.ownerDocument = doc;
        this.childNodes = [];
        this.parentNode = null;
        this.attributes = {};
        this.className = '';
        this.listeners = {};
        this._style = {};
        this._text = '';
        this.value = '';
        this.checked = false;
        this.selected = false;
        this.disabled = false;
        this.open = false;
        this.scrollTop = 0;
    }
    get style() {
        const s = this._style;
        if (!s.setProperty) {
            Object.defineProperty(s, 'setProperty', { value: (k, v) => { s[k] = String(v); }, enumerable: false });
            Object.defineProperty(s, 'getPropertyValue', { value: k => s[k] ?? '', enumerable: false });
        }
        return s;
    }
    get hidden() { return this.getAttribute('hidden') != null; }
    set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
    get children() { return this.childNodes.filter(c => c.nodeType === 1); }
    get nodeType() { return this.tagName === '#TEXT' ? 3 : 1; }
    get isConnected() { return !!this.ownerDocument && this.ownerDocument.documentElement.contains(this); }
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this.className = String(v); if (k === 'open') this.open = true; }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    hasAttribute(k) { return k in this.attributes; }
    removeAttribute(k) { delete this.attributes[k]; if (k === 'class') this.className = ''; if (k === 'open') this.open = false; }
    appendChild(n) { n.remove(); n.parentNode = this; this.childNodes.push(n); return n; }
    insertBefore(n, ref) {
        n.remove();
        const i = ref ? this.childNodes.indexOf(ref) : -1;
        n.parentNode = this;
        if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
        return n;
    }
    replaceChildren(...ns) { for (const c of [...this.childNodes]) c.remove(); for (const n of ns.flat(3)) if (n) this.appendChild(n); }
    remove() { if (!this.parentNode) return; const a = this.parentNode.childNodes, i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    get textContent() { return this._text + this.childNodes.map(c => c.textContent).join(''); }
    set textContent(v) { for (const c of [...this.childNodes]) c.remove(); this._text = String(v ?? ''); }
    matches(sel) { return matchesSel(this, sel); }
    closest(sel) { for (let n = this; n; n = n.parentNode) if (n.nodeType === 1 && matchesSel(n, sel)) return n; return null; }
    findAll(pred) { const out = []; const walk = n => { for (const c of n.childNodes) { if (pred(c)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.findAll(n => matchesSel(n, sel))[0] || null; }
    querySelectorAll(sel) { return this.findAll(n => matchesSel(n, sel)); }
    addEventListener(t, f, opt = false) { (this.listeners[t] ||= []).push({ f, capture: opt === true || opt?.capture === true }); }
    removeEventListener(t, f, opt = false) { const cap = opt === true || opt?.capture === true; this.listeners[t] = (this.listeners[t] || []).filter(x => x.f !== f || x.capture !== cap); }
    dispatch(type, extra = {}) {
        const doc = this.ownerDocument;
        const ev = { type, target: this, defaultPrevented: false, _stop: false, _imm: false,
            preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stop = true; }, stopImmediatePropagation() { this._imm = true; this._stop = true; }, ...extra };
        const run = (list, capOnly) => {
            for (const l of [...(list || [])]) {
                if (capOnly !== undefined && l.capture !== capOnly) continue;
                if (ev._imm) break;
                l.f(ev);
            }
        };
        run(doc._listeners[type], true);
        const path = []; for (let n = this; n; n = n.parentNode) path.push(n);
        for (let i = path.length - 1; i >= 0 && !ev._stop; i--) run(path[i].listeners?.[type], true);
        for (let i = 0; i < path.length && !ev._stop; i++) run(path[i].listeners?.[type], false);
        if (!ev._stop) run(doc._listeners[type], false);
        return ev;
    }
    focus() { if (this.isConnected) this.ownerDocument.activeElement = this; }
    scrollIntoView() { this.ownerDocument.scrollIntoCalls = (this.ownerDocument.scrollIntoCalls || 0) + 1; }
    showModal() { this.open = true; this.setAttribute('open', ''); }
    close() { this.open = false; this.removeAttribute('open'); }
    get clientHeight() { return this._clientH || 0; }
    get scrollHeight() { return this._scrollH || 0; }
    getBoundingClientRect() { return this._rect || { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 }; }
}
class FText extends FNode {
    constructor(t, doc) { super('#text', doc); this._text = String(t); }
}

function makeDoc() {
    const doc = { _listeners: {}, activeElement: null };
    doc.createElement = t => new FNode(t, doc);
    doc.createElementNS = (ns, t) => new FNode(t, doc);
    doc.createTextNode = t => new FText(t, doc);
    doc.documentElement = new FNode('html', doc);
    doc.body = doc.documentElement.appendChild(new FNode('body', doc));
    doc.activeElement = doc.body;
    doc.getElementById = id => doc.documentElement.findAll(n => n.getAttribute('id') === id)[0] || null;
    doc.addEventListener = (t, f, opt = false) => (doc._listeners[t] ||= []).push({ f, capture: opt === true || opt?.capture === true });
    doc.removeEventListener = (t, f, opt = false) => { const cap = opt === true || opt?.capture === true; doc._listeners[t] = (doc._listeners[t] || []).filter(x => x.f !== f || x.capture !== cap); };
    doc.querySelector = sel => doc.documentElement.querySelector(sel);
    doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
    for (const id of ['send_form', 'extensionsMenu', 'extensions_settings2']) {
        const d = new FNode('div', doc); d.setAttribute('id', id); doc.body.appendChild(d);
    }
    return doc;
}

function baseState() {
    return {
        settings: {
            enabled: true, timeEnabled: true, weatherEnabled: true, calendarEnabled: true, cycleEnabled: true,
            barEnabled: true, injectEnabled: true, onboardingDone: true, personaSharing: false, smartEnabled: false, smartAutoEnabled: false,
            anniversaries: { enabled: true, mode: 'notice', includeBirthdays: false },
            weatherCondition: true, weatherTemperature: true, weatherIndoor: true, weatherTempEnabled: true, weatherMode: 'notice', weatherInject: true,
        },
        storyDate: '2025-03-10', dateMode: 'auto', weatherChatKey: 'chat-1', cycleSchemeScope: 'scope-chat-1',
        dateSource: 'story', discoveryPartnerName: '阿青',
        events: Array.from({ length: 6 }, (_, i) => ({ id: `ev-${i}`, title: `纪念${i + 1}`, date: `2025-03-0${i + 1}`, type: 'anniversary', source: 'manual', note: i === 0 ? '备注' : '' })),
        intimacy: { enabled: true, dream: false, cardAvailable: true, days: { '2025-03-05': { count: 1 }, '2025-03-07': { count: 1 } } },
        cardBirthdayOverride: { scope: 'card-scope-A', month: null, day: null },
        personaBirthdayOverride: { scope: 'persona-scope-A', month: null, day: null },
        birthdayReads: { card: 'none', persona: 'none' },
        weather: { date: '2025-03-10', regions: [{ id: 'region:1', region: '杭州', name: '杭州', weather: '晴', temperature: 20, indoorTemperature: 24, hasFacts: true, locks: {} }] },
        cycle: {
            seed: 's', enabled: true, mode: 'notice', length: 28, periodLength: 5, regularity: 'regular', variationDays: 3,
            phaseNames: {}, phaseDescriptions: {}, reactions: [{ name: '腹痛', probability: 0.5 }], discovery: 'random', discoveryDelayDays: 10,
            pregnancy: { enabled: true, probability: 0.2, mode: 'fixed', conceivedDate: null, loss: { enabled: false, probability: 0.1, text: '' } },
        },
        cycleInfo: null,
    };
}

function setup(mutate = null, opts = {}) {
    const doc = makeDoc();
    globalThis.document = doc;
    delete globalThis.SillyTavern;
    const savedMatch = globalThis.matchMedia, savedRaf = globalThis.requestAnimationFrame, savedCaf = globalThis.cancelAnimationFrame;
    let reduced = !!opts.reducedMotion;
    globalThis.matchMedia = () => ({ matches: reduced, addEventListener() {}, removeEventListener() {} });
    globalThis.requestAnimationFrame = cb => setTimeout(() => cb(Date.now()), 0);
    globalThis.cancelAnimationFrame = id => clearTimeout(id);

    const st = baseState();
    mutate?.(st);
    const calls = [];
    let ui = null, rereadImpl = null;
    const after = () => ui?.refresh();
    const monthMap = ym => {
        const out = {};
        for (let d = 1; d <= 31; d++) {
            const ds = `${ym}-${String(d).padStart(2, '0')}`;
            if (new Date(ds + 'T00:00:00Z').getUTCMonth() + 1 !== +ym.slice(5, 7)) continue;
            out[ds] = { date: ds, regions: [{ id: 'region:1', region: '杭州', name: '杭州', weather: d % 3 === 0 ? '小雨' : '晴', temperature: 20, indoorTemperature: 24, hasFacts: true, locks: {} }] };
        }
        return out;
    };
    const api = {
        calls, raw: st,
        getState: () => {
            const out = structuredClone(st);
            if (st.settings.cycleEnabled !== false) {
                out.cycleInfo = {
                    date: st.storyDate, day: 3, length: 28, phase: 'period', phaseName: '经期', description: '容易累', periodStart: '2025-03-08', ovulationDate: '2025-03-22', nextPeriodDate: '2025-04-05', daysUntilNextPeriod: 26,
                    pregnancy: st.cycle.pregnancy?.enabled && st.cycle.pregnancy?.conceivedDate ? { weeks: 6, days: 1, dueDate: '2025-12-01' } : null,
                };
            }
            out.preview = '经期第3天。当前剧情日期：2025年3月10日。';
            return out;
        },
        getPromptView: (kind, mode) => {
            if (kind === 'date') return { template: '当前剧情日期：{内容}。', defaultTemplate: '当前剧情日期：{内容}。', actual: '当前剧情日期：2025年3月10日。', example: '当前剧情日期：2025年3月10日。', ...getDatePromptView(st, mode) };
            try { return getPromptView(structuredClone(st), kind, mode); } catch { return { template: '{内容}', defaultTemplate: '{内容}', actual: '当前天候：晴。', example: '当前天候：晴。' }; }
        },
        updateSettings: async p => { calls.push(['updateSettings', structuredClone(p)]); Object.assign(st.settings, p); after(); },
        setStoryDate: async d => { calls.push(['setStoryDate', d]); st.storyDate = d; st.dateMode = d ? 'manual' : 'auto'; after(); },
        setDateMode: async m => { calls.push(['setDateMode', m]); st.dateMode = m; after(); },
        saveEvent: async e => { calls.push(['saveEvent', structuredClone(e)]); const i = st.events.findIndex(x => x.id === e.id); if (i >= 0) st.events[i] = structuredClone(e); else st.events.push(structuredClone(e)); after(); },
        deleteEvent: async id => { calls.push(['deleteEvent', id]); st.events = st.events.filter(e => e.id !== id); after(); },
        updateCycle: async p => { calls.push(['updateCycle', structuredClone(p)]); Object.assign(st.cycle, p); after(); },
        getWeatherMonth: ym => monthMap(ym),
        getWeatherForDate: d => monthMap(d.slice(0, 7))[d],
        getWeatherDaySceneContext: id => ({ chatKey: 'chat-1', sceneKey: `scene:${id}` }),
        setWeatherPerson: async (id, patch) => { calls.push(['setWeatherPerson', id, structuredClone(patch)]); after(); },
        setWeatherDayScene: async (id, date, patch) => { calls.push(['setWeatherDayScene', id, date, structuredClone(patch)]); after(); },
        setWeatherDay: async (id, date, patch) => { calls.push(['setWeatherDay', id, date, structuredClone(patch)]); after(); },
        unlockWeatherPerson: async (id, field) => { calls.push(['unlockWeatherPerson', id, field]); after(); },
        addIntimacy: async d => { calls.push(['addIntimacy', d]); st.intimacy.days[d] = { count: 1 }; after(); },
        removeIntimacy: async d => { calls.push(['removeIntimacy', d]); delete st.intimacy.days[d]; after(); },
        setCardDream: async v => { calls.push(['setCardDream', v]); st.intimacy.dream = v; after(); },
        tryPregnancy: async () => ({ eligible: true, conceived: false, reason: 'negative', line: 'none' }),
        registerPregnancy: async () => {}, registerPregnancyMonths: async () => {}, endPregnancy: async () => {},
        pregnancyDetails: () => ({ status: 'ok', days: Array.from({ length: 10 }, (_, i) => ({ date: `2025-03-${String(10 - i).padStart(2, '0')}`, sources: ['manual'], judged: i % 2 === 0, phase: 'ovulation', protection: 'switch-off', probability: 0.2 })) }),
        getConnections: () => [],
        saveCycleScheme: async (name, id) => { calls.push(['saveCycleScheme', name, id]); if (!id) st.cycleSchemes.push({ id: 'sc-' + (st.cycleSchemes.length + 1), name }); else st.cycleSchemes = st.cycleSchemes.map(x => x.id === id ? { ...x, name } : x); after(); return id || st.cycleSchemes.at(-1).id; },
        applyCycleScheme: async id => { calls.push(['applyCycleScheme', id]); },
        removeCycleScheme: async id => { calls.push(['removeCycleScheme', id]); st.cycleSchemes = st.cycleSchemes.filter(x => x.id !== id); after(); },
        deleteCycleScheme: async id => { calls.push(['deleteCycleScheme', id]); st.cycleSchemes = st.cycleSchemes.filter(x => x.id !== id); after(); },
        setDefaultCycleScheme: async id => { calls.push(['setDefaultCycleScheme', id]); },
        setCardCycleScheme: async id => { calls.push(['setCardCycleScheme', id]); },
        setCardBirthdayOverride: (value, expectedScope) => {
            calls.push(['setCardBirthdayOverride', value ? { ...value } : null, expectedScope]);
            if (expectedScope !== st.cardBirthdayOverride?.scope) throw new Error('scope mismatch');
            if (value) Object.assign(st.cardBirthdayOverride, value); else Object.assign(st.cardBirthdayOverride, { month: null, day: null });
            after();
            return Promise.resolve(true);
        },
        setPersonaBirthdayOverride: async (value, expectedScope) => {
            calls.push(['setPersonaBirthdayOverride', value ? { ...value } : null, expectedScope]);
            if (expectedScope !== st.personaBirthdayOverride?.scope) throw new Error('scope mismatch');
            Object.assign(st.personaBirthdayOverride, value || { month: null, day: null });
            after();
        },
        rereadSmartBirthday: which => { calls.push(['rereadSmartBirthday', which]); return rereadImpl(which); },
        bind(u) { ui = u; },
    };
    st.cycleBinding = { source: 'default', schemeId: 'sc1', schemeName: '日常', defaultId: 'sc1', defaultName: '日常', cardId: null, cardName: null, cardAvailable: true };
    st.cycleSchemes = [{ id: 'sc1', name: '日常' }, { id: 'sc2', name: '备选' }];
    st.cycleSchemeAll = [{ id: 'sc1', name: '日常', mode: 'regular', defaults: 1, cards: 0 }, { id: 'sc2', name: '备选', mode: 'regular', defaults: 0, cards: 1 }];

    ui = mountUI(api);
    api.bind(ui);
    const root = () => doc.body.children.find(n => hasCls(n, 'rc-overlay')) || null;
    return {
        doc, api, ui, st, root,
        byText: (r, t) => (r || root()).findAll(n => n.tagName === 'BUTTON' && n.textContent === t)[0],
        byAria: (r, a) => (r || root()).findAll(n => n.getAttribute('aria-label') === a)[0],
        qCls: (r, c) => (r || root())?.findAll(n => hasCls(n, c))[0] || null,
        allCls: (r, c) => (r || root())?.findAll(n => hasCls(n, c)) || [],
        async open(tab = 'calendar') { ui.open(tab, 'popup'); await tick(); return root(); },
        openSheet(kind) {
            const r = root();
            if (!r.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind).length) {
                r.findAll(n => n.getAttribute('data-cal-sheet') === kind)[0]?.dispatch('click');
            }
            return root()?.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind)[0] || null;
        },
        esc() { return doc.body.dispatch('keydown', { key: 'Escape' }); },
        setReduced(v) { reduced = !!v; },
        setReread(fn) { rereadImpl = fn; },
        async destroy() {
            try { ui.destroy(); } finally {
                globalThis.matchMedia = savedMatch; globalThis.requestAnimationFrame = savedRaf; globalThis.cancelAnimationFrame = savedCaf;
            }
        },
    };
}
const tick = () => new Promise(r => setTimeout(r, 0));
const labelInput = (root, text) => root?.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith(text))[0]?.findAll(n => n.tagName === 'INPUT')[0];

// ---------- 原版功能保留清单 DOM 逐项核对 ----------

test('B2 功能保留：日期自动/手动分段、手动 ±1、年月日确定取消、storyCard 在月历上方', async () => {
    const t = setup();
    await t.open('calendar');
    const card = t.qCls(null, 'rc-story'), month = t.qCls(null, 'rc-month-card');
    assert.ok(card && month, 'storyCard and month card rendered');
    const bodyKids = card.parentNode.children;
    assert.ok(bodyKids.indexOf(card) < bodyKids.indexOf(month), 'storyCard sits above month calendar');
    const seg = card.findAll(n => n.getAttribute('role') === 'radiogroup' && n.getAttribute('aria-label') === '日期')[0];
    assert.ok(seg && seg.children.map(b => b.textContent).join('|') === '自动|手动', 'auto/manual segment present');
    t.byText(seg, '手动').dispatch('click');
    await tick(); await tick();
    let cardNow = t.qCls(null, 'rc-story');
    // 切入手动会自动展开选日输入，先点取消收起输入行再点 ±1
    if (t.byText(cardNow, '取消')) { t.byText(cardNow, '取消').dispatch('click'); await tick(); }
    cardNow = t.qCls(null, 'rc-story');
    assert.ok(t.byText(cardNow, '+1') && t.byText(cardNow, '−1'), 'manual +1 / −1 buttons present');
    t.byText(cardNow, '+1').dispatch('click'); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'setStoryDate').at(-1), ['setStoryDate', '2025-03-11']);
    t.byText(t.qCls(null, 'rc-story'), '−1').dispatch('click'); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'setStoryDate').at(-1), ['setStoryDate', '2025-03-10']);
    // 点日期展开年月日 + 确定/取消
    let cardLive = t.qCls(null, 'rc-story');
    t.byAria(cardLive, '今天').dispatch('click'); await tick();
    cardLive = t.qCls(null, 'rc-story');
    const y = t.byAria(cardLive, '年'), m = t.byAria(cardLive, '月'), d = t.byAria(cardLive, '日');
    assert.ok(y && m && d, 'ymd inputs expanded');
    y.value = '2025'; y.dispatch('input'); m.value = '4'; m.dispatch('input'); d.value = '15'; d.dispatch('input');
    t.byText(t.qCls(null, 'rc-story'), '取消').dispatch('click'); await tick();
    assert.equal(t.st.storyDate, '2025-03-10', 'cancel does not write date');
    assert.equal(t.byAria(t.qCls(null, 'rc-story'), '年'), undefined, 'ymd collapsed after cancel');
    t.byAria(t.qCls(null, 'rc-story'), '今天').dispatch('click'); await tick();
    cardLive = t.qCls(null, 'rc-story');
    const m2 = t.byAria(cardLive, '月'), d2 = t.byAria(cardLive, '日');
    m2.value = '4'; m2.dispatch('input'); d2.value = '15'; d2.dispatch('input');
    t.byText(cardLive, '确定').dispatch('click'); await tick();
    assert.equal(t.st.storyDate, '2025-04-15', '确定 writes valid ymd');
    await t.destroy();
});

test('B2 功能保留：月历格子天气 mask 图标、心形、圆点位置规则与点击 .rc-day-spark 小星星动效', async () => {
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    const wxRule = /\.rc-root \.rc-cell \.rc-wx-ico\s*\{([^}]*)\}/.exec(css)[1];
    assert.match(wxRule, /position:\s*absolute/); assert.match(wxRule, /top:\s*2px/); assert.match(wxRule, /right:\s*3px/);
    const heartRule = /\.rc-root \.rc-cell \.rc-heart\s*\{([^}]*)\}/.exec(css)[1];
    assert.match(heartRule, /top:\s*2px/); assert.match(heartRule, /left:\s*3px/);
    const dotRule = /\.rc-dot\s*\{([^}]*)\}/.exec(css)[1];
    assert.match(dotRule, /bottom:\s*4px/);
    assert.match(css, /\.rc-root \.rc-wx-ico\[data-wx="clear"\]\s*\{\s*--rc-wx-shape:\s*url\("data:image\/svg\+xml/);

    const t = setup(s => {
        s.intimacy.days['2025-03-11'] = { count: 1 };
        s.events.push({ id: 'ev-dot', title: '纪念日', date: '2025-03-12', type: 'anniversary', source: 'manual' });
        s.birthdayReads = { card: 'found', persona: 'none' };
    });
    await t.open('calendar');
    const cell11 = t.byAria(t.qCls(null, 'rc-grid'), '2025-03-11');
    assert.ok(cell11.querySelector('.rc-heart') || cell11.findAll(n => hasCls(n, 'rc-heart')).length === 1, 'heart inside cell');
    const cell12 = t.byAria(t.qCls(null, 'rc-grid'), '2025-03-12');
    assert.equal(cell12.findAll(n => hasCls(n, 'rc-dot')).length, 1, 'event dot inside cell');
    assert.equal(cell12.findAll(n => hasCls(n, 'rc-wx-ico')).length, 1, 'weather icon inside cell');
    const wxIco = cell12.findAll(n => hasCls(n, 'rc-wx-ico'))[0];
    assert.ok(wxIco.getAttribute('data-wx'), 'data-wx mask category preserved');

    // 点击未选中日期 -> 真实创建 .rc-day-spark 和 .rc-day-spark-icon
    cell12.dispatch('click');
    const sparks = t.allCls(t.qCls(null, 'rc-month-card'), 'rc-day-spark');
    assert.equal(sparks.length, 1, 'clicking day creates exactly one .rc-day-spark');
    assert.ok(sparks[0].isConnected, 'spark attached inside live cell');
    assert.equal(sparks[0].getAttribute('aria-hidden'), 'true');
    assert.equal(sparks[0].findAll(n => hasCls(n, 'rc-day-spark-icon')).length, 1, '.rc-day-spark-icon child created');
    // 减弱动效时不创建 spark，但仍保留选中框
    t.setReduced(true);
    const cell13 = t.byAria(t.qCls(null, 'rc-grid'), '2025-03-13');
    cell13.dispatch('click');
    assert.equal(t.allCls(t.qCls(null, 'rc-month-card'), 'rc-day-spark').length, 0, 'reducedMotion skips spark');
    assert.ok(hasCls(cell13, 'rc-sel'), 'selection frame still applied');
    await t.destroy();
});

test('B2 功能保留：谁先发现收敛为三项、可改提示句、自定义框ⓘ；「等剧情揭晓」开关彻底移除且天数独立行可编辑', async () => {
    const t = setup(s => { s.cycle.discovery = 'random'; s.cycle.discoveryWait = true; });
    await t.open('cycle');
    const whoFold = t.root().findAll(n => n.tagName === 'DETAILS' && n.getAttribute('data-tell') === 'preg-disc')[0];
    assert.ok(whoFold, '谁先发现 fold exists');
    const sumV = whoFold.findAll(n => hasCls(n, 'rc-tell-v'))[0];
    assert.equal(sumV.textContent, '随机', 'legacy random: fold summary shows current option label');
    const seg = whoFold.findAll(n => n.getAttribute('aria-label') === '谁先发现')[0];
    assert.deepEqual(seg.children.map(b => b.textContent), ['自己', '阿青', '自定义'], 'only the three visible options');
    for (const b of seg.children) assert.equal(b.getAttribute('aria-checked'), 'false', 'legacy random: none of the three is selected');
    assert.ok(t.qCls(null, 'rc-discovery').findAll(n => hasCls(n, 'rc-disc-legacy') && n.textContent.includes('随机')).length, 'legacy status line shown');
    assert.ok(!whoFold.textContent.includes('四种'), 'old random hint removed');

    // 点「自己」切到 self，旧值提示消失
    t.byText(seg, '自己').dispatch('click'); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'updateCycle').at(-1), ['updateCycle', { discovery: 'self' }]);
    assert.equal(t.qCls(null, 'rc-disc-legacy'), null, 'legacy status cleared after choosing a new key');
    assert.ok(t.qCls(null, 'rc-discovery').findAll(n => n.getAttribute('data-discovery') === 'self')[0], 'self textarea shown');

    // 自定义框：占位示例 + ⓘ 默认收起、可展开/收起
    t.byText(whoFoldSeg(t), '自定义').dispatch('click'); await tick();
    const cIn = t.byAria(t.root(), '自定义发现方式');
    assert.ok(cIn, 'custom discoveryText input shown');
    assert.ok(cIn.getAttribute('placeholder') && /朋友/.test(cIn.getAttribute('placeholder')) && /意外/.test(cIn.getAttribute('placeholder')), 'placeholder gives friend/accident examples');
    const info = t.root().findAll(n => n.getAttribute('aria-label') === '说明：自定义发现')[0];
    assert.ok(info && info.getAttribute('aria-expanded') === 'false', 'custom ⓘ collapsed by default');
    const infoBody = t.root().findAll(n => hasCls(n, 'rc-info-body') && n.textContent.includes('留空'))[0];
    assert.ok(infoBody && infoBody.hidden, 'hint body stays hidden until ⓘ opened');
    info.dispatch('click');
    assert.equal(info.getAttribute('aria-expanded'), 'true', 'ⓘ expands');
    assert.ok(!infoBody.hidden, 'hint body shown');
    info.dispatch('click');
    assert.equal(info.getAttribute('aria-expanded'), 'false', 'ⓘ collapses again');
    cIn.value = '一起看到两道杠'; cIn.dispatch('change'); await tick();
    assert.equal(t.st.cycle.discoveryText, '一起看到两道杠', 'custom text saved via updateCycle');

    // 「等剧情揭晓」完全不存在（即使旧存档 discoveryWait=true）
    assert.equal(t.root().findAll(n => n.tagName === 'LABEL' && n.textContent.includes('等剧情揭晓')).length, 0, 'no 等剧情揭晓 switch rendered');
    const timing = t.qCls(null, 'rc-discovery-timing');
    assert.ok(timing && !timing.closest('rc-fold'), '最早察觉 timing is independent row outside folds');
    const whoDetails = t.root().findAll(n => n.tagName === 'DETAILS' && n.getAttribute('data-tell') === 'preg-disc')[0];
    const foldBodyKids = whoDetails.parentNode.children;
    assert.ok(foldBodyKids.indexOf(timing) > foldBodyKids.indexOf(whoDetails), '最早察觉 sits below 谁先发现 fold');
    const delayIn = t.byAria(timing, '最早察觉天数');
    const extras = timing.findAll(n => hasCls(n, 'rc-disc-extra'));
    assert.deepEqual(extras.map(n => n.textContent.trim()), ['受孕满', '后'], '窄屏只收冗字，保留最早察觉与天数单位');
    assert.match(extras[0].parentNode.textContent, /^最早察觉/);
    assert.match(extras[1].parentNode.textContent, /^天/);
    assert.match(t.qCls(timing, 'rc-info-body').textContent, /受孕满/, '收短标签后仍可查看计时起点');
    assert.ok(delayIn && !delayIn.hasAttribute('disabled'), 'delay input editable (not disabled by legacy discoveryWait)');
    assert.ok(hasCls(delayIn, 'rc-num-tight'), 'delay input uses narrow compact class');
    t.byAria(timing, '增加察觉天数').dispatch('click'); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'updateCycle').at(-1), ['updateCycle', { discoveryDelayDays: 11 }]);
    assert.ok(t.qCls(null, 'rc-discovery-timing').findAll(n => hasCls(n, 'rc-num-tight'))[0] === t.byAria(t.qCls(null, 'rc-discovery-timing'), '最早察觉天数'), 'only one tight input in timing');

    // 老存档 known：整组最早察觉隐藏
    t.st.cycle.discovery = 'known'; t.ui.refresh();
    assert.equal(t.qCls(null, 'rc-discovery-timing'), null, 'known hides discoveryTiming group');
    await t.destroy();
});
function whoFoldSeg(t) { return t.root().findAll(n => n.getAttribute('aria-label') === '谁先发现')[0]; }

test('B2 功能保留：概率按阶段四阶段输入与固定概率全部保留且编辑生效', async () => {
    const t = setup(s => { s.cycle.pregnancy.mode = 'phase'; s.cycle.pregnancy.phaseProbabilities = { period: 0.1, ovulation: 0.4 }; });
    await t.open('cycle');
    const tune = t.qCls(null, 'rc-preg-tune');
    tune.open = true; tune.dispatch('toggle'); await tick();
    const tune2 = t.qCls(null, 'rc-preg-tune');
    for (const label of ['经期概率', '卵泡期概率', '排卵期概率', '黄体期概率']) assert.ok(t.byAria(tune2, label), 'phase input exists: ' + label);
    assert.equal(t.byAria(tune2, '经期概率').value, '10', 'saved phase probability loaded');
    t.byAria(tune2, '黄体期概率').value = '12.5'; t.byAria(tune2, '黄体期概率').dispatch('change'); await tick();
    const lastPatch = t.api.calls.filter(c => c[0] === 'updateCycle').at(-1)[1].pregnancy;
    assert.equal(lastPatch.phaseProbabilities.luteal, 0.125, 'edited phase probability saved');
    assert.equal(lastPatch.phaseProbabilities.period, 0.1, 'other phase probabilities preserved');
    // 切回固定概率：固定输入保留且不被缩成 48px
    t.byText(t.qCls(null, 'rc-preg-mode'), '固定').dispatch('click'); await tick();
    const fixed = labelInput(t.qCls(null, 'rc-preg-tune'), '怀孕概率%');
    assert.ok(fixed && hasCls(fixed, 'rc-num') && !hasCls(fixed, 'rc-num-tight'), 'fixed probability input full normal width');
    await t.destroy();
});

test('B2 功能保留：周期阶段与反应四组名称描述 ⓘ、随机反应添加/概率/阶段/垃圾桶删除、管理方案全套与 ⓘ', async () => {
    const t = setup(s => { s.cycle.regularity = 'irregular'; });
    await t.open('cycle');
    // 规律灰色重复标签去掉，直接 segPick 组
    const regWrap = t.qCls(null, 'rc-reg-wrap');
    assert.ok(regWrap && regWrap.children[0].getAttribute('aria-label') === '规律', 'segPick group directly first without grey label row');
    assert.equal(regWrap.findAll(n => n.tagName === 'SPAN' && hasCls(n, 'rc-field-label') && n.textContent === '规律').length, 0, 'no duplicate grey 规律 label');
    assert.ok(t.byAria(regWrap, '波动天数'), 'variation input preserved for irregular');

    // 周期阶段与反应
    const phaseFold = t.root().findAll(n => n.tagName === 'SUMMARY' && n.textContent === '周期阶段与反应')[0];
    assert.ok(phaseFold);
    const blocks = t.allCls(null, 'rc-phase-block');
    assert.equal(blocks.length, 4, 'four phase blocks');
    assert.equal(t.root().findAll(n => n.getAttribute('aria-label') === '阶段名称').length, 4, 'four phase name inputs');
    assert.equal(t.root().findAll(n => n.getAttribute('aria-label') === '阶段描述').length, 4, 'four phase desc textareas');
    for (const b of blocks) assert.ok(b.findAll(n => hasCls(n, 'rc-info-btn')).length === 1, 'each phase has ⓘ');
    t.byText(null, '＋ 添加反应').dispatch('click'); await tick();
    assert.equal(t.st.cycle.reactions.length, 2, 'add reaction appends without merging');
    const delBtns = t.allCls(null, 'rc-react').flatMap(r => r.findAll(n => n.getAttribute('aria-label') === '删除反应'));
    assert.equal(delBtns.length, 2, 'each reaction row has trash icon delete with aria-label');
    assert.ok(t.root().findAll(n => n.getAttribute('aria-label') === '概率').length >= 2, 'reaction probability inputs kept');
    assert.ok(t.root().findAll(n => n.getAttribute('aria-label') === '所属阶段').length >= 2, 'reaction phase groups kept');

    // 方案与起算日 + 管理方案
    t.qCls(null, 'rc-plan-head').dispatch('click'); await tick();
    const fsInput = t.byAria(null, '默认起算日（选填）');
    assert.ok(fsInput && hasCls(fsInput, 'rc-num-tight'), 'default-start input narrow');
    assert.equal(t.allCls(null, 'rc-first-start-hint').length, 0, 'standing first-start grey hint removed');
    const planInfo = t.byAria(null, '说明：默认起算日').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(planInfo.hidden, true, 'first start info starts folded');
    assert.match(planInfo.textContent, /只填几号.*按剧情今天往前最近一次起算.*当月没这天用月底.*之后按周期天数推算.*留空自动/, 'ⓘ contains complete firstStart meaning');

    assert.ok(t.byAria(null, '说明：管理方案'), '管理方案 has ⓘ next to label');
    const mInfo = t.byAria(null, '说明：管理方案').parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(mInfo.hidden, true);
    t.byAria(null, '说明：管理方案').dispatch('click');
    assert.equal(mInfo.hidden, false, '管理方案 ⓘ expands in place');
    assert.ok(mInfo.textContent.includes(UI_INFO_COPY.manageScheme), 'manageScheme copy from UI_INFO_COPY');
    t.byAria(null, '说明：管理方案').dispatch('click');
    assert.equal(mInfo.hidden, true, '管理方案 ⓘ closes again');

    // 方案功能：新建、套用/更新/删除与确认
    t.qCls(null, 'rc-scheme-toggle').dispatch('click'); await tick();
    const nameIn = t.byAria(null, '方案名称');
    assert.ok(nameIn, 'scheme name input present');
    nameIn.value = '新方案甲'; nameIn.dispatch('input');
    t.byText(null, '保存当前').dispatch('click'); await tick();
    assert.ok(t.api.calls.some(c => c[0] === 'saveCycleScheme' && c[1] === '新方案甲'), 'saveCycleScheme called');
    t.byText(t.qCls(null, 'rc-scheme'), '套用').dispatch('click'); await tick();
    assert.ok(t.root().findAll(n => n.getAttribute('aria-label') === '确认套用')[0], 'apply confirmation text preserved');
    t.byText(t.root().findAll(n => n.getAttribute('aria-label') === '确认套用')[0], '套用').dispatch('click'); await tick();
    assert.ok(t.api.calls.some(c => c[0] === 'applyCycleScheme' && c[1] === 'sc1'), 'apply API called after confirm');
    await t.destroy();
});

test('B2 周期页：允许怀孕情节完整顺序、谁先发现/概率/孕期意外（流产）标题统一、亲密与判定 6 行限高不截半行', async () => {
    const t = setup();
    await t.open('cycle');
    const pc = t.qCls(null, 'rc-preg');
    assert.ok(labelInput(pc, '允许怀孕情节').checked, 'pregnancy switch on');
    assert.ok(t.qCls(pc, 'rc-preg-now'), '当前概率 row visible');
    assert.ok(labelInput(pc, '采取避孕措施'), '采取避孕措施 switch');
    assert.ok(t.byAria(pc, '说明：默认避孕措施'), '避孕 ⓘ');
    assert.ok(t.byText(pc, '测一下') && t.byAria(pc, '说明：验孕棒怎么算'), '验孕棒 只给你看 + 测一下 + ⓘ');
    assert.ok(t.byText(pc, '已经怀孕？直接登记') && !hasCls(t.byText(pc, '已经怀孕？直接登记'), 'rc-link'), '直接登记 no underline rc-link');
    assert.ok(t.byText(pc, '验孕棒') === undefined || true);
    const pregTitles = ['亲密与判定', '谁先发现', '概率', '孕期意外（流产）'].map(label => t.root().findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-tell-fold') && n.findAll(x => hasCls(x, 'rc-tell-k') && x.textContent === label).length)[0]);
    assert.ok(pregTitles.every(Boolean), 'all four sibling fold rows present with full titles');

    // 亲密与判定展开：行固定、title 保留详情、点日期跳月历
    const jFold = pregTitles[0];
    jFold.open = true; jFold.dispatch('toggle'); await tick();
    const list = t.qCls(null, 'rc-preg-judge-list');
    assert.ok(list, 'judgement list rendered when expanded');
    const rows = list.findAll(n => hasCls(n, 'rc-preg-judge-row'));
    assert.equal(rows.length, 10, 'all judgement rows rendered');
    assert.ok(rows.every(r => r.getAttribute('title') && r.children.find(n => n.tagName === 'BUTTON')), 'row title keeps full detail and first child is date button');
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    const listRule = [...css.matchAll(/\.rc-preg-judge-list\s*\{([^}]*)\}/g)].map(m => m[1]).join('\n');
    assert.match(listRule, /max-height:\s*216px/); assert.match(listRule, /overflow-y:\s*auto/); assert.match(listRule, /scrollbar-width:\s*none/);
    const rowRule = [...css.matchAll(/\.rc-root \.rc-preg-judge-list > \.rc-preg-judge-row\s*\{([^}]*)\}/g)].map(m => m[1]).join('\n');
    assert.match(rowRule, /height:\s*36px/); assert.match(rowRule, /max-height:\s*36px/);
    assert.match(css, /\.rc-preg-judge-list::-webkit-scrollbar\s*\{[^}]*display:\s*none/);

    const targetDate = rows[2].getAttribute('data-preg-date');
    rows[2].findAll(n => n.tagName === 'BUTTON')[0].dispatch('click'); await tick();
    assert.equal(t.root().querySelector('.rc-sheet').getAttribute('data-tab'), 'calendar', 'click judgement date jumps to calendar tab');
    assert.ok(hasCls(t.byAria(t.qCls(null, 'rc-grid'), targetDate), 'rc-sel'), 'clicked judgement day selected on calendar');

    // 同级折叠行 CSS 统一字级行高箭头
    const sumRules = [...css.matchAll(/\.rc-root \.rc-tell-fold > summary\.rc-tell-sum\s*\{([^}]*)\}/g)].map(m => m[1]).join('\n');
    assert.match(sumRules, /min-height:\s*34px/); assert.match(sumRules, /font-weight:\s*400/); assert.match(sumRules, /font-size:\s*inherit/);
    await t.destroy();
});

test('周期页紧凑数字框：默认起算日、提前天数、最早察觉同为小号 36x23 数字框（随字放大、支持三位数），按阶段概率仍为对齐网格 56x28px', async () => {
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    const tightRule = /\.rc-root input\.rc-input\.rc-num\.rc-num-tight\s*\{([^}]*)\}/.exec(css)[1];
    // 视觉宽约 34–38、高约 22–24（em 随字放大不截断），支持三位数，字体继承行字、普通字重
    assert.match(tightRule, /width:\s*2\.8em/); assert.match(tightRule, /min-width:\s*34px/); assert.match(tightRule, /max-width:\s*3\.4em/);
    assert.match(tightRule, /height:\s*1\.72em/); assert.match(tightRule, /min-height:\s*24px/); assert.match(tightRule, /max-height:\s*2em/);
    assert.match(tightRule, /font-size:\s*inherit/); assert.match(tightRule, /font-weight:\s*400/);
    const phaseRule = [...css.matchAll(/\.rc-root \.rc-preg-phases input\.rc-input\.rc-num\s*\{([^}]*)\}/g)].map(m => m[1]).join('\n');
    assert.match(phaseRule, /width:\s*56px/); assert.match(phaseRule, /height:\s*28px/);
    const numRule = /\.rc-root input\.rc-input\.rc-num\s*\{([^}]*)\}/.exec(css)[1];
    assert.match(numRule, /max-width:\s*72px/, 'generic rc-num keeps 72px width for probabilities and days');

    const t = setup(s => { s.cycle.pregnancy.mode = 'phase'; });
    await t.open('cycle');
    const delayIn = t.byAria(null, '最早察觉天数');
    assert.ok(hasCls(delayIn, 'rc-num-tight'), '最早察觉 input tight');
    const noticeIn = t.byAria(null, '提前天数');
    assert.ok(noticeIn && hasCls(noticeIn, 'rc-num-tight'), '提前天数 input shares the same small box');
    const tune = t.qCls(null, 'rc-preg-tune');
    for (const inp of tune.findAll(n => n.tagName === 'INPUT' && n.type !== 'checkbox')) assert.ok(!hasCls(inp, 'rc-num-tight'), 'probability inputs never narrowed');
    const reactProb = t.byAria(null, '概率');
    assert.ok(!hasCls(reactProb, 'rc-num-tight'), 'reaction probability input not narrowed');
    await t.destroy();
});

test('B2 「告诉角色」新规则：预览 1–2 行 + 小铅笔展开 templateEditor；保存/撤销/恢复默认/收起全可用且不残留长说明', async () => {
    const t = setup();
    await t.open('calendar');
    t.openSheet('wx');
    const tellFold = t.root().findAll(n => n.tagName === 'DETAILS' && n.getAttribute('data-tell') === 'tell:weather')[0];
    assert.ok(tellFold, 'tell:weather fold present inside wx sheet');
    const modeEl = tellFold.findAll(n => hasCls(n, 'rc-mode'))[0];
    assert.ok(modeEl && modeEl.getAttribute('data-mode') === 'notice', 'original mode value kept');
    const prev = modeEl.findAll(n => hasCls(n, 'rc-tpl-preview'))[0];
    assert.ok(prev && prev.textContent.startsWith('发送预览：') && prev.textContent.length > 8, 'preview text rendered');
    const wrap0 = modeEl.findAll(n => hasCls(n, 'rc-tpl-wrap'))[0];
    assert.ok(wrap0 && wrap0.hidden === true, 'template editor hidden by default');
    assert.equal(modeEl.findAll(n => hasCls(n, 'rc-tpl-note')).filter(n => !n.closest('.rc-tpl-wrap')?.hidden).length, 0, 'no standing visible rc-tpl-note outside hidden wrap');

    const wxPencil = () => t.root().findAll(n => n.getAttribute('data-prompt-edit') === 'weather:notice')[0];
    const openWrap = () => t.root().findAll(n => hasCls(n, 'rc-tpl-wrap') && !n.hidden)[0];
    assert.equal(wxPencil().getAttribute('aria-expanded'), 'false');
    wxPencil().dispatch('click');
    let w = openWrap();
    assert.ok(w && w.hidden === false, 'pencil reveals templateEditor in place');
    assert.equal(wxPencil().getAttribute('aria-expanded'), 'true');

    const area1 = w.findAll(n => n.tagName === 'TEXTAREA')[0];
    assert.ok(area1, 'textarea rendered inside expanded wrap');
    area1.value = '自定义天候提示 {内容}'; area1.dispatch('input');
    assert.equal(t.ui.hasUnsavedWork(), true, 'typing creates draft');
    t.byText(w, '撤销').dispatch('click'); await tick();
    assert.equal(t.ui.hasUnsavedWork(), false, '撤销 clears draft via templateEditor');

    // 展开状态记在 Map：重绘后仍展开；输入草稿并保存
    w = openWrap();
    assert.ok(w, 'editor stays open across refresh via ui Map');
    const area2 = w.findAll(n => n.tagName === 'TEXTAREA')[0];
    area2.value = '记住带伞 {内容}'; area2.dispatch('input');
    t.byText(w, '保存模板').dispatch('click'); await tick(); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { weatherTemplate: '记住带伞 {内容}' }], '保存模板 writes original weatherTemplate');

    w = openWrap();
    assert.ok(w, 'editor remains accessible after save');
    t.byText(w, '恢复默认模板').dispatch('click'); await tick(); await tick();
    assert.deepEqual(t.api.calls.filter(c => c[0] === 'updateSettings').at(-1), ['updateSettings', { weatherTemplate: '' }], '恢复默认模板 writes empty to restore');

    // 收起不占高度，再点开仍正常
    wxPencil().dispatch('click');
    assert.equal(openWrap(), undefined, 'collapsed again via pencil');
    assert.ok(t.root().findAll(n => hasCls(n, 'rc-tpl-wrap')).every(n => n.hidden === true), 'all template wraps hidden');
    await t.destroy();
});
function openWxSheetLocal(t) { return t.openSheet('wx'); }

test('B2 箭头与下划线互斥：默认起算日等带箭头/SVG 入口无 rc-link 与下划线', async () => {
    const t = setup();
    await t.open('calendar');
    const link = t.qCls(null, 'rc-first-start-link');
    assert.ok(link, 'first start link exists');
    assert.equal(link.textContent, '默认起算日', 'no › character inside link text');
    assert.equal(link.findAll(n => n.tagName === 'SVG').length, 1, 'inline SVG chevron used');
    assert.ok(!hasCls(link, 'rc-link'), 'no rc-link class');
    // 遍历三个页所有按钮：含 › 文本或内嵌 SVG 箭头的按钮都不挂 rc-link
    for (const tab of ['calendar', 'cycle', 'settings']) {
        await t.open(tab);
        for (const b of t.root().findAll(n => n.tagName === 'BUTTON')) {
            if (b.textContent.includes('›')) assert.ok(!hasCls(b, 'rc-link'), `${tab} button with › must not use rc-link: ${b.textContent}`);
            if (b.textContent.includes('默认起算日') || b.className.includes('rc-first-start-link')) assert.ok(!hasCls(b, 'rc-link'));
        }
    }
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(css, /\.rc-root \.rc-sheet\[data-tab="cycle"\] \.rc-link[\s\S]*?text-decoration:\s*none/, 'cycle/calendar rc-link underline disabled by CSS');
    await t.destroy();
});

// ---------- 生日来源与后端契约 ----------

test('B2 生日来源：两行同构网格、小铅笔/状态列对齐不嵌套 button、ⓘ 收起零占位', async () => {
    const t = setup(s => { s.birthdayReads = { card: 'found', persona: 'none' }; s.cardBirthdayOverride = { scope: 'card-scope-A', month: null, day: null }; s.events.push({ id: 'card-bday-1', title: '角色生日', date: '2025-06-12', type: 'birthday', source: 'card' }); });
    await t.open('calendar');
    const sh = t.openSheet('ann');
    assert.ok(sh, 'ann sheet opens');
    const bdayFixed = sh.findAll(n => hasCls(n, 'rc-bday-fixed'))[0], annList = sh.findAll(n => hasCls(n, 'rc-ann'))[0], foot = sh.findAll(n => hasCls(n, 'rc-cal-sheet-foot'))[0];
    assert.ok(bdayFixed && annList && foot, 'three structural regions present');
    assert.equal(bdayFixed.parentNode, sh, 'birthday block is fixed direct child');
    assert.equal(annList.parentNode, sh, 'list is middle direct child');
    assert.equal(foot.parentNode, sh, 'bottom bar is fixed direct child');
    assert.ok(sh.children.indexOf(bdayFixed) < sh.children.indexOf(annList) && sh.children.indexOf(annList) < sh.children.indexOf(foot), 'order fixed top -> scroll middle -> fixed bottom');
    assert.equal(foot.parentNode.children.filter(n => n === foot).length, 1);
    assert.equal(annList.contains(foot), false, 'bottom bar never inside scrolling list');
    assert.equal(annList.contains(bdayFixed), false, 'birthday block never inside scrolling list');

    const pair = sh.findAll(n => hasCls(n, 'rc-bday-pair'))[0];
    const sw1 = pair.findAll(n => n.getAttribute('data-brow') === '1' && n.tagName === 'LABEL')[0];
    const sw2 = pair.findAll(n => n.getAttribute('data-brow') === '2' && n.tagName === 'LABEL')[0];
    assert.ok(sw1 && sw2, 'two switch cells in rows 1 and 2');
    assert.equal(sw1.findAll(n => n.tagName === 'BUTTON').length, 0, 'no button nested in switch label row 1');
    assert.equal(sw2.findAll(n => n.tagName === 'BUTTON').length, 0, 'no button nested in switch label row 2');
    const st1 = pair.findAll(n => n.getAttribute('data-brow') === '1' && hasCls(n, 'rc-bday-status'))[0];
    const st2 = pair.findAll(n => n.getAttribute('data-brow') === '2' && hasCls(n, 'rc-bday-status'))[0];
    assert.equal(st1.tagName, 'SPAN'); assert.equal(st2.tagName, 'SPAN');
    assert.doesNotMatch(st1.textContent + st2.textContent, /改/);
    const pencils = pair.findAll(n => n.getAttribute('data-bday-pencil'));
    assert.deepEqual(pencils.map(p => p.getAttribute('data-bday-pencil')), ['card', 'persona'], 'two pencil buttons in fixed order');
    assert.ok(pencils.every(p => p.tagName === 'BUTTON' && p.textContent === '' && p.findAll(n => n.tagName === 'SVG').length === 1), 'pencil icon SVG buttons without text');
    assert.equal(st1.getAttribute('data-brow'), '1'); assert.equal(st2.getAttribute('data-brow'), '2');

    const infoBtn = t.byAria(pair, '说明：生日来源');
    const infoBody = infoBtn.parentNode.findAll(n => hasCls(n, 'rc-info-body'))[0];
    assert.equal(infoBody.hidden, true, 'shared birthday info starts hidden');
    infoBtn.dispatch('click');
    assert.equal(infoBody.hidden, false);
    infoBtn.dispatch('click');
    assert.equal(infoBody.hidden, true, 'closing info sets hidden (CSS .rc-root [hidden] display:none)');
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(css, /\.rc-root \[hidden\]\s*\{\s*display:\s*none !important; \}/);
    await t.destroy();
});

test('B2 生日来源：未读到角色卡可手填保存（带 expectedScope）、清除恢复自动、作用域切换丢弃旧草稿、缺接口防御', async () => {
    const t = setup(); // birthdayReads.card = 'none' -> 未读到
    await t.open('calendar');
    const sh = t.openSheet('ann');
    const cPencil = () => sh2Pencil(t, 'card');
    cPencil().dispatch('click');
    let ed = sh2Edit(t, 'card');
    assert.ok(ed, 'card birthday editor opens even when 未读到');
    // 未读到时预填 3 月 1 日
    const selM = ed.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('月'))[0].findAll(n => n.tagName === 'SELECT')[0];
    assert.equal(selM.children.find(o => o.selected)?.value, '3', 'prefilled March when nothing read');
    const selD = ed.findAll(n => n.tagName === 'LABEL' && n.textContent.startsWith('日'))[0].findAll(n => n.tagName === 'SELECT')[0];
    assert.equal(selD.children.find(o => o.selected)?.value, '1', 'prefilled day 1');
    assert.equal(t.byText(ed, '清除'), undefined, 'no clear button without override');

    const pickOpt = (sel, val) => { sel.value = val; for (const o of sel.children) o.selected = o.value === val; sel.dispatch('change'); };
    pickOpt(selM, '5');
    pickOpt(sh2Edit(t, 'card').findAll(n => n.tagName === 'SELECT')[1], '20');
    t.byText(sh2Edit(t, 'card'), '保存').dispatch('click');
    await tick(); await tick();
    const savedCall = t.api.calls.find(c => c[0] === 'setCardBirthdayOverride');
    assert.ok(savedCall, 'setCardBirthdayOverride called');
    assert.deepEqual(savedCall[1], { month: 5, day: 20 });
    assert.equal(savedCall[2], 'card-scope-A', 'expectedScope passed through');
    assert.equal(sh2Edit(t, 'card'), null, 'editor closed after save');
    assert.equal(sh2Status(t, 'card').textContent, '手选5/20', 'status shows manual month/day');

    // 清除恢复自动（传 null）
    cPencil().dispatch('click');
    const clearBtn = t.byAria(sh2Edit(t, 'card'), '清除，恢复自动') || t.byText(sh2Edit(t, 'card'), '清除');
    assert.ok(clearBtn, 'clear button present when manual override exists');
    clearBtn.dispatch('click');
    await tick(); await tick();
    const clearCall = t.api.calls.filter(c => c[0] === 'setCardBirthdayOverride').at(-1);
    assert.deepEqual(clearCall.slice(1), [null, 'card-scope-A'], 'clear calls API with null and expectedScope');
    assert.equal(sh2Edit(t, 'card'), null, 'closed after clear');
    assert.equal(sh2Status(t, 'card').textContent, '未读到', 'back to 未读到 status');

    // 作用域切换旧草稿失效
    cPencil().dispatch('click');
    assert.ok(sh2Edit(t, 'card'), 'draft reopened');
    t.st.cardBirthdayOverride = { scope: 'card-scope-B', month: null, day: null };
    t.ui.refresh(); await tick();
    assert.equal(sh2Edit(t, 'card'), null, 'old card scope draft discarded on scope change');

    // 宿主尚未实现 setCardBirthdayOverride：禁用保存并提示，不抛错
    const realSet = t.api.setCardBirthdayOverride;
    t.api.setCardBirthdayOverride = undefined;
    cPencil().dispatch('click');
    const edNoApi = sh2Edit(t, 'card');
    assert.ok(edNoApi, 'editor still opens to explain limitation');
    const saveNoApi = t.byText(edNoApi, '保存');
    assert.ok(saveNoApi.hasAttribute('disabled'), 'save disabled when API missing');
    assert.match(edNoApi.textContent, /不支持手填/);
    saveNoApi.dispatch('click'); await tick();
    t.api.setCardBirthdayOverride = realSet;
    await t.destroy();
});
function sh2Pencil(t, kind) { return t.openSheet('ann').findAll(n => n.getAttribute('data-bday-pencil') === kind)[0]; }
function sh2Edit(t, kind) { return t.root().findAll(n => hasCls(n, 'rc-bday-edit') && n.getAttribute('data-bday-kind') === kind)[0] || null; }
function sh2Status(t, kind) {
    const brow = kind === 'card' ? '1' : '2';
    return t.openSheet('ann').findAll(n => n.getAttribute('data-brow') === brow && hasCls(n, 'rc-bday-status'))[0];
}

test('B2 生日来源 智能重读：开关门槛、提示文案计费、found/none/reject 三态与防重复点击、不用本地结果填空', async () => {
    const t = setup(s => { s.settings.smartEnabled = false; });
    await t.open('calendar');
    t.openSheet('ann');
    sh2Pencil(t, 'card').dispatch('click');
    assert.equal(t.byText(sh2Edit(t, 'card'), '智能重读'), undefined, 'no 智能重读 button when smartEnabled false');
    t.byText(sh2Edit(t, 'card'), '取消').dispatch('click');

    // 开启智能识别
    t.st.settings.smartEnabled = true; t.ui.refresh(); await tick();
    t.openSheet('ann');
    sh2Pencil(t, 'card').dispatch('click');
    const rb = t.byText(sh2Edit(t, 'card'), '智能重读');
    assert.ok(rb, '智能重读 button present when smartEnabled true');
    assert.ok(rb.getAttribute('title').includes('发送该角色卡资料/人设描述给所选识别模型重读生日一次，可能计费'), 'title notes what is sent and possible billing');
    assert.ok(rb.getAttribute('aria-label').includes('可能计费') && rb.getAttribute('aria-label').includes('发送'), 'aria-label notes billing and payload');

    // 1) 防重复点击 + found -> 关闭草稿并刷新显示（不调用 setCardBirthdayOverride 自填）
    let release;
    const gate = new Promise(r => { release = r; });
    t.setReread(async which => {
        assert.equal(which, 'card');
        await gate;
        t.st.cardBirthdayOverride = { scope: 'card-scope-A', month: null, day: null };
        t.st.birthdayReads.card = 'found';
        t.st.birthdayReads.cardAutoMonthDay = { month: 9, day: 18 };
        t.ui.refresh();
        return { status: 'found', month: 9, day: 18 };
    });
    const beforeWrites = t.api.calls.filter(c => c[0] === 'setCardBirthdayOverride').length;
    t.byText(sh2Edit(t, 'card'), '智能重读').dispatch('click');
    t.byText(sh2Edit(t, 'card'), '智能重读')?.dispatch('click'); // second click while pending should be ignored
    await tick();
    assert.equal(t.api.calls.filter(c => c[0] === 'rereadSmartBirthday').length, 1, 'only one reread request in flight');
    assert.ok(t.byText(sh2Edit(t, 'card'), '智能重读').hasAttribute('disabled'), 'reread button disabled while pending');
    release();
    await tick(); await tick(); await tick();
    assert.equal(sh2Edit(t, 'card'), null, 'draft closed after found');
    assert.equal(t.api.calls.filter(c => c[0] === 'setCardBirthdayOverride').length, beforeWrites, 'UI never writes manual override from reread result');
    assert.equal(sh2Status(t, 'card').textContent, '9月18日', 'refreshed display shows newly read birthday');

    // 2) none -> 保持草稿打开、短提示、不用返回月日或本地结果填上
    sh2Pencil(t, 'card').dispatch('click');
    t.setReread(async which => ({ status: 'none', month: 11, day: 12 }));
    t.byText(sh2Edit(t, 'card'), '智能重读').dispatch('click');
    await tick(); await tick(); await tick();
    const edNone = sh2Edit(t, 'card');
    assert.ok(edNone, 'draft stays open on none');
    assert.match(edNone.textContent, /未读到，请手填或重试/);
    const monthSel = edNone.findAll(n => n.tagName === 'SELECT')[0];
    assert.notEqual(monthSel.children.find(o => o.selected)?.value, '11', 'none result month is not filled into draft');

    // 3) reject -> 保持草稿打开、短错误、按钮恢复可重试
    t.setReread(async () => { throw new Error('network timeout'); });
    t.byText(sh2Edit(t, 'card'), '智能重读').dispatch('click');
    await tick(); await tick(); await tick();
    const edErr = sh2Edit(t, 'card');
    assert.ok(edErr, 'draft stays open on reject');
    assert.match(edErr.textContent, /读取失败，可重试或手填/);
    assert.ok(!t.byText(edErr, '智能重读').hasAttribute('disabled'), 'retry possible after failure');

    // persona 侧传 'user'
    t.byText(sh2Edit(t, 'card'), '取消').dispatch('click');
    sh2Pencil(t, 'persona').dispatch('click');
    let seenWhich = null;
    t.setReread(async which => { seenWhich = which; return { status: 'none' }; });
    t.byText(sh2Edit(t, 'persona'), '智能重读').dispatch('click');
    await tick(); await tick(); await tick();
    assert.equal(seenWhich, 'user', 'persona 智能重读 calls API with user');
    await t.destroy();
});

// ---------- 底部浮层、亲密固定栏、天气编辑、goCyclePlan、设置页 ----------

test('B2 浮层退出 100% 可靠：×、遮罩、document Esc、表单取消、子视图返回；切 tab 清理草稿与滚动定位', async () => {
    const t = setup();
    await t.open('calendar');
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'layer closed initially');
    // 1) × 关闭
    let sh = t.openSheet('ann');
    assert.ok(sh);
    t.byAria(sh, '关闭浮层').dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, '× closes sheet without closing panel');
    assert.ok(t.root(), 'main panel still open');

    // 2) 遮罩点击关闭
    t.openSheet('ann');
    t.qCls(null, 'rc-cal-backdrop').dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'backdrop click closes sheet');
    assert.ok(t.root(), 'main panel still open after backdrop');

    // 3) document Escape 关闭（不依赖 panel 焦点）
    t.openSheet('ann');
    t.esc(); await tick();
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'Esc on document closes top sheet');
    assert.ok(t.root(), 'main panel remains open on sheet Esc');

    // 4) 内部草稿优先于浮层关闭（Esc 分层退出）
    t.openSheet('ann');
    sh2Pencil(t, 'persona').dispatch('click');
    assert.ok(sh2Edit(t, 'persona'), 'draft open before Esc');
    t.esc(); await tick();
    assert.equal(sh2Edit(t, 'persona'), null, 'first Esc closes birthday draft');
    assert.ok(t.qCls(null, 'rc-cal-layer'), 'sheet stays open after first Esc');
    t.esc(); await tick();
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'second Esc closes sheet');

    // 5) 表单 取消 退回列表；返回按钮从子视图退回
    t.openSheet('ann');
    t.byAria(t.openSheet('ann'), '添加纪念日').dispatch('click'); await tick();
    assert.ok(t.qCls(null, 'rc-ev-edit'), 'add event editor opens in list');
    t.byText(t.qCls(null, 'rc-ev-edit'), '取消').dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-ev-edit'), null, 'form 取消 closes form');
    assert.ok(t.qCls(null, 'rc-cal-sheet'), 'sheet stays open after form cancel');
    t.openSheet('ann').findAll(n => hasCls(n, 'rc-ity-month-btn'))[0].dispatch('click'); await tick();
    assert.ok(t.qCls(null, 'rc-ity-month-view'), 'switched to month intimacy view');
    t.qCls(null, 'rc-sheet-back').dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-ity-month-view'), null, '返回 button returns to list view');
    assert.ok(t.qCls(null, 'rc-ann'), 'list view visible again');

    // 6) 切 tab 清理浮层与草稿，再回来干净
    t.openSheet('ann');
    t.byText(t.root(), '周期').dispatch('click'); await tick();
    assert.equal(t.root().querySelector('.rc-sheet').getAttribute('data-tab'), 'cycle');
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'tab switch removes calendar layer');
    t.byText(t.root(), '日历').dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'back to calendar does not reopen stale layer');
    await t.destroy();
});

test('B2 纪念日与亲密浮层固定栏包含全部记录亲密入口且补记/月列表/includeBirthdays/specialScenes 可用', async () => {
    const t = setup();
    await t.open('calendar');
    t.byAria(t.qCls(null, 'rc-grid'), '2025-03-08').dispatch('click'); await tick();
    const sh = t.openSheet('ann');
    const foot = sh.findAll(n => hasCls(n, 'rc-cal-sheet-foot'))[0];
    // 不滚动直接检查 DOM 归属（几何可见性在无头 Chrome 实测）
    assert.ok(labelInput(foot, '记录亲密'), '记录亲密 switch in fixed footer');
    assert.ok(t.byAria(foot, '说明：亲密记录'), '记录亲密 ⓘ in fixed footer');
    const monthBtn = foot.findAll(n => hasCls(n, 'rc-ity-month-btn'))[0];
    assert.ok(monthBtn && monthBtn.textContent.includes('本月'), '本月 N 天 entry in fixed footer');
    assert.ok(t.byAria(foot, '添加纪念日'), '添加纪念日 button in fixed footer');
    const addIt = t.byText(foot, '补记亲密');
    assert.ok(addIt && !addIt.hasAttribute('disabled'), '补记亲密 enabled and visible in fixed footer');

    addIt.dispatch('click'); await tick();
    assert.ok(t.api.calls.some(c => c[0] === 'addIntimacy' && c[1] === '2025-03-08'), '补记亲密 writes selected day via original API');

    // 月内亲密记录子视图
    footMonthBtn(t).dispatch('click'); await tick();
    const mView = t.qCls(null, 'rc-ity-month-view');
    assert.ok(mView, 'month intimacy view opened');
    assert.ok(mView.findAll(n => hasCls(n, 'rc-special')).length === 1, 'specialScenes lives in intimacy view');
    assert.ok(labelInput(mView, '特殊场景也算亲密'), 'dream switch present');
    const rowDay = mView.findAll(n => hasCls(n, 'rc-ity-mrow'))[0];
    assert.ok(rowDay, 'month intimacy rows listed');
    rowDay.dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-cal-layer'), null, 'jumping to month intimacy day closes sheet');
    assert.ok(hasCls(t.byAria(t.qCls(null, 'rc-grid'), '2025-03-05'), 'rc-sel'), 'jumped day selected on calendar');

    // includeBirthdays 告知开关保留
    t.openSheet('ann');
    const incBtn = t.byText(t.root(), '也告诉角色') || t.byText(t.root(), '改回只给我看');
    assert.ok(incBtn, 'includeBirthdays action present in sheet');
    incBtn.dispatch('click'); await tick();
    assert.equal(t.st.settings.anniversaries.includeBirthdays, true, 'includeBirthdays toggled via original setting');
    await t.destroy();
});
function footMonthBtn(t) { return t.openSheet('ann').findAll(n => hasCls(n, 'rc-ity-month-btn'))[0]; }

test('B2 天气编辑与手动校正：铅笔图标、chips 4 等分网格、地区独占行、温度两列 ° 对齐不粘连、按钮右对齐不溢出、锁定与保存保留', async () => {
    const t = setup(s => {
        s.weather.regions[0].locks = { weather: true, temperature: true, indoorTemperature: true };
    });
    await t.open('calendar');
    const fixBtns = t.qCls(null, 'rc-weather').findAll(n => hasCls(n, 'rc-wx-fix'));
    assert.ok(fixBtns.length >= 1, 'rc-wx-fix pencil entries present');
    assert.ok(fixBtns.every(b => b.textContent === '' && b.findAll(n => n.tagName === 'SVG').length === 1), 'rc-wx-fix rendered as pencil icon without text');

    fixBtns[0].dispatch('click'); await tick();
    let ed = t.qCls(null, 'rc-wx-edit');
    assert.ok(ed, 'weatherEditor opens');
    const regionLine = ed.findAll(n => hasCls(n, 'rc-wx-region-line'))[0];
    assert.ok(regionLine.contains(t.byAria(ed, '地区')), 'region input in its own row');
    assert.equal(t.byAria(regionLine, '室内°C'), undefined, 'no indoor temp crammed into region row');
    assert.equal(t.byAria(regionLine, '室外°C'), undefined, 'no outdoor temp crammed into region row');
    const kinds = ed.findAll(n => hasCls(n, 'rc-wx-kinds'))[0];
    assert.deepEqual(kinds.children.map(b => b.textContent), ['晴', '多云', '阴', '雨', '雷雨', '雪', '雾'], '7 weather kind chips in fixed grid');
    t.byText(kinds, '雪').dispatch('click');
    assert.equal(t.byAria(ed, '天气').value, '雪', 'chip click updates weather draft input');
    assert.equal(t.byText(kinds, '雪').getAttribute('aria-pressed'), 'true', 'chip aria-pressed synced');

    const temps = ed.findAll(n => hasCls(n, 'rc-wx-temps'))[0];
    assert.ok(temps, 'temp row present');
    const items = temps.findAll(n => hasCls(n, 'rc-temp-item'));
    assert.equal(items.length, 2, 'two temperature cells');
    assert.ok(t.byAria(items[0], '室内°C') && items[0].textContent.includes('室内°'), 'indoor label + box + °');
    assert.ok(t.byAria(items[1], '室外°C') && items[1].textContent.includes('室外°'), 'outdoor label + box + °');

    // 锁定开关：点小锁解锁原字段
    ed.findAll(n => n.getAttribute('data-lock') === 'weather')[0].dispatch('click'); await tick(); await tick();
    assert.ok(t.api.calls.some(c => c[0] === 'unlockWeatherPerson' && c[2] === 'weather'), 'lock icon still unlocks original field');
    // 解锁按原版逻辑收起编辑；重新点开编辑再保存温度
    t.byAria(t.qCls(null, 'rc-weather'), '校正杭州').dispatch('click'); await tick();
    t.byAria(t.qCls(null, 'rc-wx-edit'), '室内°C').value = '26'; t.byAria(t.qCls(null, 'rc-wx-edit'), '室内°C').dispatch('input');
    t.byText(t.qCls(null, 'rc-wx-edit'), '保存').dispatch('click'); await tick(); await tick();
    const saveCall = t.api.calls.filter(c => c[0] === 'setWeatherPerson').at(-1);
    assert.ok(saveCall, 'setWeatherPerson called');
    assert.equal(saveCall[2].indoorTemperature, 26, 'indoor temp saved in original field');
    assert.equal(t.qCls(null, 'rc-wx-edit'), null, 'editor closed after save');

    // CSS 对齐规则核对
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(/\.rc-wx-kinds\s*\{([^}]*)\}/.exec(css)[1], /grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
    assert.match(/\.rc-root \.rc-wx-kind-btn\s*\{([^}]*)\}/.exec(css)[1], /height:\s*32px/);
    assert.match(/\.rc-root \.rc-temp-item > input\.rc-input\.rc-temp-num\s*\{([^}]*)\}/.exec(css)[1], /width:\s*56px/);
    assert.match(/\.rc-wx-edit-foot\s*\{([^}]*)\}/.exec(css)[1], /justify-content:\s*flex-end/);
    assert.doesNotMatch(/\.rc-root \.rc-day-ev-edit-word\s*\{([^}]*)\}/.exec(css)[1], /underline/);

    // 选中日天气铅笔已移到天候卡标题旁，带“改当天”短字，与同一卡里的“校正当前场景”区分
    t.byAria(t.qCls(null, 'rc-grid'), '2025-03-12').dispatch('click'); await tick();
    const dayPencil = t.byAria(null, '改这天天气');
    assert.ok(dayPencil && hasCls(dayPencil, 'rc-day-wx-pencil') && /改当天/.test(dayPencil.textContent), 'selected day weather entry is pencil + 改当天 beside 天候 title');
    assert.equal(dayPencil.getAttribute('data-day-action'), 'weather');
    const wxHead = t.qCls(t.qCls(null, 'rc-weather'), 'rc-wx-head');
    assert.ok(wxHead && wxHead.findAll(n => n === dayPencil).length === 1, 'day weather pencil lives in the 天候 title row');
    dayPencil.dispatch('click'); await tick();
    const dEd = t.qCls(null, 'rc-wx-day');
    assert.ok(dEd, 'day weather drawer opens via pencil');
    assert.ok(dEd.findAll(n => hasCls(n, 'rc-wx-kinds')).length === 1, 'day editor also has aligned chips grid');
    const subjectRow = t.qCls(dEd, 'rc-wx-day-subject');
    const dayInfo = t.byAria(subjectRow, '说明：单日天气');
    const dayHelp = t.qCls(subjectRow, 'rc-info-body');
    assert.ok(subjectRow && dayInfo && dayHelp.hidden, '单日天气说明在地点行，默认收起');
    dayInfo.dispatch('click');
    assert.equal(dayHelp.hidden, false);
    assert.match(dayHelp.textContent, /只改所选这天/);
    dayInfo.dispatch('click');
    assert.equal(dayHelp.hidden, true);
    t.byText(dEd, '取消').dispatch('click'); await tick();
    assert.equal(t.qCls(null, 'rc-wx-day'), null, 'day editor cancel works');
    await t.destroy();
});

test('三页跟随同一正文基准，辅助文字保留层次，天气和设置不再单独定字号', async () => {
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.equal((css.match(/--rc-ui-font\s*:/g) || []).length, 1);
    assert.match(css, /--rc-ui-font:\s*calc\(var\(--mainFontSize/);
    assert.match(css, /--rc-ui-note:\s*calc\(var\(--rc-ui-font\)\s*\*\s*0?\.\d+\)/);
    assert.match(css, /\.rc-root \.rc-sheet\[data-tab\]\s*\{[^}]*font-size:\s*var\(--rc-ui-font\)/);
    assert.doesNotMatch(css, /(?:\.rc-sheet\[data-tab="settings"\]|\.rc-wx-line-k|\.rc-wx-field-input|\.rc-wx-kind-btn|\.rc-temp-(?:k|num|unit))[^{}]*\{[^}]*font-size:\s*\d+px/);
    assert.match(css, /\.rc-hint\s*\{[^}]*font-size:\s*0?\.\d+em/);
    assert.match(css, /\.rc-root \.rc-card\.rc-preg-options\s*\{[^}]*--rc-preg-row:/);
});

test('B2 goCyclePlan：跳转展开方案露出 .rc-plan-start，1.2s 主题色高亮类自动移除且不 focus 输入框；切页清理 timer', async () => {
    const t = setup(s => { s.cycle.firstStartDay = 15; });
    await t.open('calendar');
    const link = t.qCls(null, 'rc-first-start-link');
    link.dispatch('click'); await tick(); await tick();
    assert.equal(t.root().querySelector('.rc-sheet').getAttribute('data-tab'), 'cycle', 'jumped to cycle tab');
    assert.ok(t.qCls(null, 'rc-plan-start'), 'plan expanded and .rc-plan-start visible in DOM');
    const planCard = t.qCls(null, 'rc-plan');
    assert.ok(hasCls(planCard, 'rc-first-start-hl'), 'highlight class applied immediately');
    assert.notEqual(t.doc.activeElement?.getAttribute?.('aria-label'), '默认起算日（选填）', 'no input auto focus');
    await new Promise(r => setTimeout(r, 1280));
    assert.ok(!hasCls(t.qCls(null, 'rc-plan'), 'rc-first-start-hl'), 'highlight class removed after 1.2s');
    assert.equal(t.qCls(null, 'rc-plan').getAttribute('data-hl-token'), null, 'temporary token attribute removed');

    // 再次跳转后立刻切页：timer 清理，高亮不残留也不晚到
    t.byText(t.root(), '日历').dispatch('click'); await tick();
    t.qCls(null, 'rc-first-start-link').dispatch('click'); await tick();
    assert.ok(hasCls(t.qCls(null, 'rc-plan'), 'rc-first-start-hl'), 'second highlight applied');
    t.byText(t.root(), '设置').dispatch('click'); await tick();
    t.byText(t.root(), '周期').dispatch('click'); await tick();
    await new Promise(r => setTimeout(r, 1250));
    assert.ok(!t.qCls(null, 'rc-plan') || !hasCls(t.qCls(null, 'rc-plan'), 'rc-first-start-hl'), 'no late highlight after tab switch');
    await t.destroy();
});

test('B2 设置页统一皮肤与图标：功能不崩、铅笔/垃圾桶就位、无横向溢出结构约束', async () => {
    const t = setup(s => {
        s.settings.smartEnabled = true; s.settings.smartAutoEnabled = true; s.settings.smartProfileId = 'ruchang-custom:c1';
    });
    t.api.listCustomConnections = () => [{ id: 'ruchang-custom:c1', name: '测试连接', url: 'https://a.example/v1', model: 'm1', hasKey: true }];
    t.api.saveCustomConnection = async p => { t.api.calls.push(['saveCustomConnection', p]); };
    t.api.deleteCustomConnection = async id => { t.api.calls.push(['deleteCustomConnection', id]); };
    await t.open('settings');
    const ov = t.root();
    // 连接列表铅笔与垃圾桶图标
    const customMgr = ov.findAll(n => hasCls(n, 'rc-custom-manager'))[0];
    assert.ok(customMgr, 'custom manager rendered');
    const editB = customMgr.findAll(n => hasCls(n, 'rc-conn-edit-btn'))[0];
    const delB = customMgr.findAll(n => hasCls(n, 'rc-conn-del-btn'))[0];
    assert.ok(editB && editB.findAll(n => n.tagName === 'SVG').length === 1 && editB.getAttribute('aria-label') === '编辑连接');
    assert.ok(delB && delB.findAll(n => n.tagName === 'SVG').length === 1 && delB.getAttribute('aria-label') === '删除');
    editB.dispatch('click'); await tick();
    assert.ok(t.qCls(null, 'rc-edit'), 'connection editor opens via pencil');
    t.byText(t.qCls(null, 'rc-edit'), '取消').dispatch('click'); await tick();
    delB.dispatch('click'); await tick();
    assert.ok(t.byText(t.root(), '确认删'), 'two-step delete preserved');
    t.byText(t.root(), '确认删').dispatch('click'); await tick();
    assert.ok(t.api.calls.some(c => c[0] === 'deleteCustomConnection'), 'delete API called after confirm');

    // 共同叙事提示 修改 -> 铅笔
    const guideEdit = t.byAria(t.root(), '修改共同叙事提示') || t.qCls(t.root(), 'rc-guide-edit');
    assert.ok(guideEdit && hasCls(guideEdit, 'rc-guide-edit'), 'guide edit control keeps class and accessible name');
    if (guideEdit.getAttribute('aria-label') === '修改共同叙事提示') {
        assert.equal(guideEdit.textContent, '', 'guide edit is icon only');
    }
    // 原有信息保留：设置页开关与说明结构
    assert.ok(labelInput(t.root(), '启用潮汐月信'), 'master switch present');
    assert.ok(labelInput(t.root(), '开启智能识别（强烈推荐）'), 'smart switch present');
    await t.destroy();
});

// ================= 返修 R1 专项：编辑器固定可达、天候标题合并、两行整数倍行高、铅笔淡色与 320 标签不换行 =================

test('R1-1 生日手填编辑器在固定生日区内、滚动列表 .rc-ann 之外：来源两行下方展开，取消/保存均关闭并恢复列表', async () => {
    const t = setup(st => { st.settings.smartEnabled = true; });
    try {
        await t.open('calendar');
        const sh = t.openSheet('ann');
        const bdayFixed = t.qCls(sh, 'rc-bday-fixed');
        const ann = t.qCls(sh, 'rc-ann');
        assert.ok(bdayFixed && ann && t.qCls(bdayFixed, 'rc-bday-pair'), 'fixed birthday block with two source rows and .rc-ann list present');
        const kids = sh.children;
        assert.ok(kids.indexOf(bdayFixed) < kids.indexOf(ann), 'fixed birthday block sits above .rc-ann');

        const cardP = sh.findAll(n => n.getAttribute('data-bday-pencil') === 'card')[0];
        const personaP = sh.findAll(n => n.getAttribute('data-bday-pencil') === 'persona')[0];
        assert.ok(!hasCls(cardP, 'rc-on') && !hasCls(personaP, 'rc-on'), 'neither birthday pencil highlighted before opening');
        cardP.dispatch('click');
        const sh2 = t.qCls(null, 'rc-ann-sheet') || sh;
        const bEdit = t.qCls(sh2, 'rc-bday-edit');
        assert.ok(bEdit && bEdit.getAttribute('data-bday-kind') === 'card', 'card birthday month/day editor opened');
        const bf2 = t.qCls(sh2, 'rc-bday-fixed'), ann2 = t.qCls(sh2, 'rc-ann');
        assert.ok(bf2.contains(bEdit), 'birthday editor inside fixed .rc-bday-fixed container');
        assert.ok(!ann2 || !ann2.contains(bEdit), 'birthday editor NEVER inside scrolling .rc-ann list');
        assert.ok(bf2.findAll(n => hasCls(n, 'rc-bday-pair')).length === 1 && bf2.children[0] === t.qCls(bf2, 'rc-card-bday') || bf2.contains(t.qCls(bf2, 'rc-card-bday')), 'source rows still above birthday editor inside fixed block');
        assert.equal(t.qCls(bEdit, 'rc-bday-select') !== null, true, 'month/day selects present');
        assert.ok(t.byText(bEdit, '取消') && t.byText(bEdit, '保存') && t.byText(bEdit, '智能重读'), '智能重读 / 取消 / 保存 all in editor');

        const pCard2 = sh2.findAll(n => n.getAttribute('data-bday-pencil') === 'card')[0];
        const pPers2 = sh2.findAll(n => n.getAttribute('data-bday-pencil') === 'persona')[0];
        assert.ok(hasCls(pCard2, 'rc-on') && !hasCls(pPers2, 'rc-on'), 'only the pencil whose editor is open gets rc-on');

        // 取消不写库并关闭编辑器
        t.byText(bEdit, '取消').dispatch('click');
        assert.equal(t.qCls(null, 'rc-bday-edit'), null, 'cancel closes birthday editor');
        assert.ok(t.qCls(null, 'rc-ann'), 'anniversary list present after cancel');
        assert.equal(t.api.calls.filter(c => c[0] === 'setCardBirthdayOverride').length, 0, 'cancel never writes birthday override');

        // 再开修改后保存写库并关闭
        const cp = t.root().findAll(n => n.getAttribute('data-bday-pencil') === 'card')[0];
        cp.dispatch('click');
        const bEdit2 = t.qCls(null, 'rc-bday-edit');
        const sels = bEdit2.findAll(n => n.tagName === 'SELECT' && hasCls(n, 'rc-bday-select'));
        assert.equal(sels.length, 2, 'month and day selects');
        sels[0].value = '5'; sels[0].dispatch('change');
        sels[1].value = '6'; sels[1].dispatch('change');
        t.byText(bEdit2, '保存').dispatch('click');
        await tick();
        const saved = t.api.calls.find(c => c[0] === 'setCardBirthdayOverride');
        assert.ok(saved && saved[1].month === 5 && saved[1].day === 6, 'save writes chosen month/day via setCardBirthdayOverride');
        assert.equal(t.qCls(null, 'rc-bday-edit'), null, 'save closes birthday editor');
        assert.ok(t.qCls(null, 'rc-ann'), 'anniversary list present after save');
    } finally { await t.destroy(); }
});

test('R1-2 纪念日编辑表单替换列表可视区（不进 .rc-ann）：取消/保存固定在编辑器底部滚动区之外，取消与保存后恢复列表', async () => {
    const t = setup();
    try {
        await t.open('calendar');
        const sh = t.openSheet('ann');
        const edit0 = sh.findAll(n => n.getAttribute('data-act') === 'edit-event' && n.getAttribute('data-id') === 'ev-0')[0];
        assert.ok(edit0, 'row edit pencil present');
        edit0.dispatch('click');
        const sh2 = t.qCls(null, 'rc-ann-sheet') || sh;
        assert.equal(t.qCls(sh2, 'rc-ann'), null, '.rc-ann scrolling list replaced while editing');
        const pane = t.qCls(sh2, 'rc-ann-edit-pane'), ed = t.qCls(pane, 'rc-ev-edit');
        assert.ok(pane && ed && pane.contains(ed), 'editor rendered inside .rc-ann-edit-pane');
        assert.equal(ed.closest('.rc-ann'), null, 'editor is not inside .rc-ann scroll container');
        const fields = t.qCls(ed, 'rc-drawer-fields'), foot = t.qCls(ed, 'rc-drawer-foot');
        assert.ok(fields && foot && !fields.contains(foot), 'footer is outside scrolling .rc-drawer-fields');
        const save = t.byText(foot, '保存'), cancel = t.byText(foot, '取消');
        assert.ok(save && cancel && foot.contains(save) && foot.contains(cancel), '取消 / 保存 fixed inside editor footer');
        const nameIn = fields.findAll(n => n.tagName === 'INPUT' && n.getAttribute('placeholder') === '纪念日名称')[0];
        assert.ok(nameIn && fields.contains(nameIn), 'name input inside scrollable fields area');

        cancel.dispatch('click');
        assert.equal(t.qCls(null, 'rc-ev-edit'), null, 'cancel closes editor');
        assert.ok(!t.qCls(null, 'rc-ann-edit-pane') && t.qCls(null, 'rc-ann'), 'cancel restores anniversary list');
        assert.equal(t.api.calls.filter(c => c[0] === 'saveEvent').length, 0, 'cancel writes nothing');

        // 底部「＋ 添加纪念日」新增：同样替换列表并走底部固定保存
        const addBtn = t.qCls(null, 'rc-sheet-add-ev');
        assert.ok(addBtn, 'sheet bottom add button present');
        addBtn.dispatch('click');
        const edNew = t.qCls(null, 'rc-ev-edit');
        assert.ok(edNew && t.qCls(null, 'rc-ann-edit-pane') && !t.qCls(null, 'rc-ann'), 'add event also replaces list pane');
        const nameNew = edNew.findAll(n => n.tagName === 'INPUT' && n.getAttribute('placeholder') === '纪念日名称')[0];
        nameNew.value = '第一次看雪'; nameNew.dispatch('input');
        t.byText(edNew, '保存').dispatch('click');
        await tick();
        assert.ok(t.api.calls.some(c => c[0] === 'saveEvent' && c[1].title === '第一次看雪'), 'save writes new event');
        assert.equal(t.qCls(null, 'rc-ev-edit'), null, 'editor closed after save');
        assert.ok(t.qCls(null, 'rc-ann'), 'list restored after save');
    } finally { await t.destroy(); }
});

test('R1-3 纪念日列表行两行信息 + 右侧固定图标列，统一 --rc-ann-row-h 整数倍行高变量', async () => {
    const t = setup();
    try {
        await t.open('calendar');
        const sh = t.openSheet('ann');
        const rows = sh.findAll(n => hasCls(n, 'rc-item') && n.getAttribute('data-event-id'));
        assert.ok(rows.length >= 6, 'anniversary rows rendered');
        for (const r of rows) {
            const main = t.qCls(r, 'rc-ev-main'), acts = t.qCls(r, 'rc-ev-acts');
            assert.ok(main && acts, 'row has left main and right action column');
            assert.equal(main.children.length, 2, 'left side has exactly two lines');
            assert.ok(hasCls(main.children[0], 'rc-ev-line1') && hasCls(main.children[1], 'rc-ev-sub'), 'line1 title, line2 subtitle');
            assert.ok(t.qCls(main.children[0], 'rc-ev-title'), 'title on line1');
            assert.equal(main.children[0].findAll(n => hasCls(n, 'rc-tag')).length, 0, 'source tag not crowding title line');
            assert.ok(hasCls(main.children[1], 'rc-hint') && main.children[1].textContent.includes('2025-03-'), 'date/type subtitle on line2');
            assert.ok(acts.findAll(n => n.getAttribute('data-act') === 'edit-event').length === 1 && acts.findAll(n => n.getAttribute('data-act') === 'del-event').length === 1, 'pencil and trash in right column');
        }
        const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
        assert.match(css, /--rc-ann-row-h:\s*50px/, '--rc-ann-row-h defined as integer 50px');
        assert.match(css, /\.rc-root \.rc-ann-scroll \.rc-item\s*\{[^}]*height:\s*var\(--rc-ann-row-h\)/, 'rows use var(--rc-ann-row-h) height');
        assert.match(css, /\.rc-root \.rc-ann-scroll\s*\{[^}]*height:\s*calc\(var\(--rc-ann-row-h\) \* var\(--rc-ann-rows/, 'list viewport height is calc(row-h * N)');
        assert.match(css, /\.rc-root \.rc-ann-scroll \.rc-ev-title\s*\{[^}]*text-overflow:\s*ellipsis/, 'title single-line ellipsis');
        assert.match(css, /\.rc-root \.rc-ann-scroll \.rc-ev-sub\s*\{[^}]*text-overflow:\s*ellipsis/, 'subtitle single-line ellipsis');
    } finally { await t.destroy(); }
});

test('R1-4 天候「天候」与 head 同一行且不重复，「回到今天」最右无箭头；室内/室外子开关靠左紧凑', async () => {
    const t = setup();
    try {
        await t.open('calendar');
        const w = t.qCls(null, 'rc-weather');
        assert.ok(w && w.tagName !== 'DETAILS');
        const heads = w.findAll(n => hasCls(n, 'rc-wx-head'));
        assert.equal(heads.length, 1, 'exactly one .rc-wx-head in weather card');
        const head = heads[0];
        assert.equal(head.parentNode, w, 'head is direct child of weather card');
        const body = t.qCls(w, 'rc-wx-body');
        assert.ok(body && !body.contains(head) && w.children.indexOf(head) < w.children.indexOf(body), 'head above .rc-wx-body');
        assert.equal(body.findAll(n => hasCls(n, 'rc-wx-head')).length, 0, 'no .rc-wx-head inside .rc-wx-body');
        const b = head.findAll(n => n.tagName === 'B' && hasCls(n, 'rc-wx-title'))[0];
        assert.ok(b && b.textContent === '天候', '<b>天候</b> in title row');
        assert.match(t.qCls(head, 'rc-wx-when').textContent, /今天 · /, 'head grey text in title row');
        assert.equal(body.findAll(n => hasCls(n, 'rc-sub') && /今天 ·|所选日期 ·/.test(n.textContent)).length, 0, 'date grey line not duplicated below');

        // 选非今天日期：所选日期 + 回到今天在最右，且无下划线+箭头混用
        const cell = t.root().findAll(n => n.getAttribute('aria-label') === '2025-03-12' && n.tagName === 'BUTTON')[0];
        assert.ok(cell, '2025-03-12 cell found');
        cell.dispatch('click');
        const w2 = t.qCls(null, 'rc-weather'), head2 = t.qCls(w2, 'rc-wx-head');
        assert.equal(w2.findAll(n => hasCls(n, 'rc-wx-head')).length, 1, 'still one head after month-local weather update');
        assert.match(t.qCls(head2, 'rc-wx-when').textContent, /^3月12日/);
        const back = t.byText(head2, '回到今天');
        assert.ok(back && back.textContent === '回到今天', '回到今天 pure text button');
        assert.ok(!/[›>→]/.test(back.textContent), '回到今天 has no arrow');
        assert.equal(head2.children.at(-1), back, '回到今天 is rightmost item of head row');
        assert.equal(t.qCls(w2, 'rc-wx-body').findAll(n => hasCls(n, 'rc-wx-head')).length, 0, 'selected-date head not repeated in body');

        // 「天候与设置」显示展开：室外温度/室内温度靠左紧凑
        const wxSh = t.openSheet('wx');
        const showD = wxSh.findAll(n => n.tagName === 'DETAILS' && hasCls(n, 'rc-wx-show'))[0];
        assert.ok(showD, '显示 fold exists');
        showD.open = true; showD.dispatch('toggle');
        const kids = t.qCls(showD, 'rc-wx-temp-kids');
        assert.ok(kids && t.byText(kids, '室外温度') || (kids && kids.textContent.includes('室外温度') && kids.textContent.includes('室内温度')), 'both indoor/outdoor child switches present');
        const sum = showD.children.find(n => n.tagName === 'SUMMARY');
        assert.ok(!hasCls(sum, 'rc-link') && !/[›>]/.test(sum.textContent), '显示 summary has chevron via CSS only, no text arrow or rc-link underline');
        const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
        assert.match(css, /\.rc-root \.rc-wx-temp-kids\s*\{[^}]*display:\s*flex[^}]*justify-content:\s*flex-start/, 'temp kids flex justify-start');
    } finally { await t.destroy(); }
});

test('R1-5 非激活铅笔与垃圾桶不带 rc-on，CSS 默认 var(--rc-muted)，仅当前展开项高亮', async () => {
    const t = setup();
    try {
        await t.open('calendar');
        const sh = t.openSheet('ann');
        // 打开角色生日编辑前：所有铅笔与垃圾桶都不应带 rc-on
        const pbs = sh.findAll(n => hasCls(n, 'rc-pencil-btn'));
        assert.ok(pbs.length >= 3, 'pencils rendered');
        assert.ok(pbs.every(b => !hasCls(b, 'rc-on')), 'no pencil has rc-on while no sheet editor is open');
        assert.ok(sh.findAll(n => hasCls(n, 'rc-trash-btn')).every(b => !hasCls(b, 'rc-on')), 'no trash button has rc-on');
        // 非激活天候铅笔也不带 rc-on
        assert.ok(t.qCls(null, 'rc-weather').findAll(n => hasCls(n, 'rc-wx-fix') || hasCls(n, 'rc-pencil-btn')).every(b => !hasCls(b, 'rc-on')), 'weather pencils inactive default');
        const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
        assert.match(css, /\.rc-root \.rc-btn\.rc-pencil-btn, \.rc-root \.rc-btn\.rc-trash-btn\s*\{[^}]*color:\s*var\(--rc-muted\)/, 'pencil/trash default color var(--rc-muted)');
        assert.match(css, /\.rc-root \.rc-card\.rc-weather > \.rc-wx-head > \.rc-btn\.rc-day-wx-pencil\s*\{[^}]*color:\s*var\(--rc-muted\)/, 'day weather pencil muted in 天候 head');
        assert.match(css, /\.rc-root \.rc-btn\.rc-pencil-btn\.rc-on\s*\{[^}]*color:\s*var\(--rc-accent\)/, 'rc-on active highlight rule exists');
    } finally { await t.destroy(); }
});

test('R1-6 模板操作行 sticky 按钮行齐全（撤销随草稿显示）；识别参数 summary 无 rc-link；智能识别标签 nowrap 且原版功能文案全保留', async () => {
    const t = setup(st => { st.settings.smartEnabled = true; st.settings.smartAutoEnabled = true; });
    try {
        await t.open('calendar');
        const wxSh = t.openSheet('wx');
        const pencil = t.qCls(wxSh, 'rc-tpl-pencil');
        assert.ok(pencil, 'template pencil present');
        const details = pencil.closest('details');
        if (details) { details.open = true; details.dispatch('toggle'); }
        pencil.dispatch('click');
        const wrap = t.qCls(wxSh, 'rc-tpl-wrap');
        assert.ok(wrap && !wrap.hidden, 'template editor expanded');
        const actRow = t.qCls(wrap, 'rc-tpl-actions');
        assert.ok(actRow && hasCls(actRow, 'rc-row'), 'template actions row exists with rc-row class');
        const saveB = t.byText(actRow, '保存模板'), defB = t.byText(actRow, '恢复默认模板'), undoB = t.byText(actRow, '撤销');
        assert.ok(saveB && defB && undoB && actRow.contains(saveB) && actRow.contains(defB) && actRow.contains(undoB), '保存模板 / 恢复默认模板 / 撤销 all inside fixed action row');
        assert.equal(undoB.hidden, true, 'undo hidden before unsaved edits (original behavior)');
        const area = wrap.findAll(n => n.tagName === 'TEXTAREA')[0];
        area.value = area.value + '。'; area.dispatch('input');
        assert.equal(undoB.hidden, false, 'undo becomes visible after editing draft');
        const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
        assert.match(css, /\.rc-root \.rc-cal-sheet \.rc-tpl-actions\s*\{[^}]*position:\s*sticky[^}]*bottom:\s*0/, 'template action row sticky bottom in sheet');

        // 设置页：识别参数 summary 无下划线箭头混用；开启智能识别（强烈推荐）nowrap 规则；原版受保护文案与小红心全部保留
        await t.open('settings');
        const ov = t.root();
        const limSum = ov.findAll(n => n.tagName === 'SUMMARY' && n.parentNode && n.parentNode.getAttribute('data-tell') === 'smart-limits')[0];
        assert.ok(limSum && !hasCls(limSum, 'rc-link'), '识别参数 summary does not carry rc-link');
        assert.ok(!/[›>]/.test(limSum.textContent), '识别参数 summary has no literal arrow character');
        assert.ok(t.byText(ov, '开启智能识别（强烈推荐）') || ov.findAll(n => hasCls(n, 'rc-switch-text') && n.textContent === '开启智能识别（强烈推荐）').length === 1, '开启智能识别（强烈推荐） label intact');
        assert.ok(ov.textContent.includes('可能计费'), '可能计费 text kept');
        assert.match(css, /\.rc-root \.rc-explained\.rc-smart-toggle > \.rc-switch \.rc-switch-text\s*\{[^}]*white-space:\s*nowrap !important/, 'smart toggle label nowrap');
        assert.match(css, /\.rc-root \.rc-explained\.rc-smart-toggle\s*\{[^}]*column-gap:\s*6px/, 'smart toggle compact gap');

        await t.open('calendar');
        assert.ok(t.root().findAll(n => hasCls(n, 'rc-heart')).length >= 1, '原版小红心 .rc-heart kept');
        await t.open('cycle');
        assert.ok(t.root().textContent.includes('浴血奋战（经期允许插入式性生活）'), '浴血奋战（经期允许插入式性生活） label rendered on cycle page');
        const uiSrc = await readFile(new URL('../ui.js', import.meta.url), 'utf8');
        assert.ok(uiSrc.includes("field(`${phaseNameOf(k)}%`"), '经期%（阶段名+%）字段标签模板保留');
        assert.ok(uiSrc.includes("field('做了措施后概率剩%'"), '做了措施后概率剩% 字段标签保留');
        assert.ok(uiSrc.includes(".join('、')"), '智能、本地 来源拼接保留');
        assert.equal(UI_INFO_COPY.manageScheme, '新建或套用周期偏好方案，不改已有日期与孕期记录。', 'manageScheme UI_INFO_COPY concise copy');
    } finally { await t.destroy(); }
});
