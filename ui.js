// 如常 UI 模块：只通过注入的 api 读写状态；所有节点用 createElement/textContent 构建，不使用 innerHTML。

const TYPE_LABELS = {
    first_meet: '初遇',
    first_date: '初次约会',
    relationship: '在一起',
    birthday: '生日',
    anniversary: '纪念日',
    other: '其他',
};
const MODE_LABELS = {
    player: '仅我可见',
    notice: '轻提示',
    care: '关怀',
    custom: '自定义',
};
const MODE_HINTS = {
    player: '只在细栏和面板里显示，不写进提示词。',
    notice: '在提示词里简短告知角色。',
    care: '提醒角色自然地体贴、照顾。',
    custom: '按你写的指令注入。',
};
const REGULARITY_LABELS = { regular: '规律', occasional: '偶有波动', irregular: '不规律' };
const DEFAULT_PHASES = { period: '经期', follicular: '卵泡期', ovulation: '排卵期', luteal: '黄体期' };
const MILESTONES = [100, 200, 300, 365, 520, 666, 777, 999, 1000, 1314];
const PREG_REASONS = { disabled: '未开启', 'invalid-opportunity': '缺少剧情日', 'already-conceived': '已受孕' };
const MODULES = [
    ['timeEnabled', '剧情日'],
    ['calendarEnabled', '纪念日'],
    ['cycleEnabled', '周期'],
    ['remindersEnabled', '提醒'],
    ['injectEnabled', '写入提示词'],
    ['barEnabled', '细栏'],
];
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const DAY_MS = 86400000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// ---------- 纯日期工具（只处理剧情日期字符串，不读现实时间） ----------

export function toDays(date) {
    const m = DATE_RE.exec(String(date ?? ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = Date.UTC(y, mo - 1, d);
    const back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return Math.round(t / DAY_MS);
}
export function fromDays(n) {
    const d = new Date(n * DAY_MS);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
export function addDays(date, n) {
    const d = toDays(date);
    return d == null ? null : fromDays(d + n);
}
export function diffDays(a, b) {
    const x = toDays(a), y = toDays(b);
    return x == null || y == null ? null : x - y;
}
function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
function yearly(date, year) {
    const m = DATE_RE.exec(date);
    let mo = +m[2], d = +m[3];
    if (mo === 2 && d === 29 && !isLeap(year)) d = 28;
    return `${year}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function shortDate(date) {
    const m = DATE_RE.exec(String(date ?? ''));
    return m ? `${+m[2]}月${+m[3]}日` : '';
}
function weekday(date) {
    const d = toDays(date);
    return d == null ? '' : '周' + WEEK[(new Date(d * DAY_MS).getUTCDay())];
}

/** 事件相对剧情日的描述：已过天数、倒数与下一个里程碑。 */
export function describeEvent(event, storyDate) {
    const e = toDays(event?.date), s = toDays(storyDate);
    if (e == null || s == null) return { text: '', next: null };
    const diff = s - e;
    const eYear = +event.date.slice(0, 4);
    const sYear = +storyDate.slice(0, 4);
    let nextYearly = null;
    for (let y = Math.max(sYear, eYear + 1); y <= sYear + 1; y++) {
        const occ = yearly(event.date, y);
        if (toDays(occ) >= s) { nextYearly = { date: occ, years: y - eYear }; break; }
    }
    if (event.type === 'birthday') {
        if (diff < 0) return { text: `${-diff}天后`, next: { in: -diff, label: TYPE_LABELS.birthday } };
        if (!nextYearly) return { text: '', next: null };
        const left = toDays(nextYearly.date) - s;
        return { text: left === 0 ? '就是今天' : `还有${left}天`, next: { in: left, label: '生日' } };
    }
    if (diff < 0) return { text: `${-diff}天后`, next: { in: -diff, label: event.title || TYPE_LABELS[event.type] || '' } };
    const dayNo = diff + 1;
    const candidates = [];
    const ms = MILESTONES.find(m => m >= dayNo) ?? Math.ceil(dayNo / 1000) * 1000;
    candidates.push({ in: ms - dayNo, label: `第${ms}天` });
    if (nextYearly && nextYearly.years > 0) candidates.push({ in: toDays(nextYearly.date) - s, label: `${nextYearly.years}周年` });
    candidates.sort((a, b) => a.in - b.in);
    const next = candidates[0];
    const tail = next.in === 0 ? ` · 今天${next.label}` : ` · ${next.label}还有${next.in}天`;
    return { text: diff === 0 ? '就是今天' : `第${dayNo}天${tail}`, next };
}

/** 生成周一开头的月历格子：null 为占位。 */
export function monthGrid(ym) {
    const m = /^(\d{4})-(\d{2})$/.exec(ym || '');
    if (!m) return [];
    const y = +m[1], mo = +m[2];
    const first = toDays(`${m[1]}-${m[2]}-01`);
    const lead = (new Date(first * DAY_MS).getUTCDay() + 6) % 7;
    const len = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const cells = Array(lead).fill(null);
    for (let i = 0; i < len; i++) cells.push(fromDays(first + i));
    while (cells.length % 7) cells.push(null);
    return cells;
}
function shiftMonth(ym, n) {
    const y = +ym.slice(0, 4), mo = +ym.slice(5, 7) - 1 + n;
    const yy = y + Math.floor(mo / 12), mm = ((mo % 12) + 12) % 12;
    return `${yy}-${String(mm + 1).padStart(2, '0')}`;
}

function cycleMarks(info, cycle) {
    const marks = new Map();
    if (!info || info.pregnancy || toDays(info.periodStart) == null) return marks;
    const len = Math.max(1, Number(info.length || cycle?.length) || 28);
    const plen = Math.max(1, Number(cycle?.periodLength) || 5);
    const ps = toDays(info.periodStart);
    const ov = toDays(info.ovulationDate);
    for (let k = -1; k <= 2; k++) {
        const pred = k > 0;
        for (let i = 0; i < plen; i++) marks.set(ps + k * len + i, pred ? 'pred' : 'period');
        if (ov != null && cycle?.ovulationEnabled) marks.set(ov + k * len, 'ovu');
    }
    return marks;
}
function reactionNames(list) {
    return (Array.isArray(list) ? list : []).map(r => (typeof r === 'string' ? r : r?.name)).filter(Boolean);
}
function clampNum(v, lo, hi, dflt) {
    const n = Number(v);
    if (!Number.isFinite(n)) return dflt;
    return Math.min(hi, Math.max(lo, Math.round(n)));
}
// 宿主以 0..1 保存概率，界面以百分比编辑
function toPct(p) {
    const n = Number(p);
    return Number.isFinite(n) ? Math.round(Math.min(1, Math.max(0, n)) * 100) : 0;
}
function fromPct(v) { return clampNum(v, 0, 100, 0) / 100; }
function newId() {
    return 'm-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

// ---------- 挂载 ----------

export function mountUI(api) {
    const doc = globalThis.document;
    if (!doc || !api) throw new Error('如常: mountUI 需要 document 与 api');

    const ui = {
        open: false, tab: 'calendar', view: null, selected: null, editing: null, confirmDel: null,
        smartAsk: false, busy: false, msg: '', pregResult: null, onboardHidden: false, destroyed: false,
        hostError: '', errors: {}, folds: new Set(),
    };
    let state = null;
    let bar = null, overlay = null, onboard = null, wand = null, drawer = null;

    function el(tag, attrs, ...kids) {
        const n = doc.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (v == null || v === false) continue;
            if (k === 'class') n.className = v;
            else if (k === 'text') n.textContent = String(v);
            else if (k === 'value') n.value = String(v);
            else if (k === 'checked') n.checked = !!v;
            else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
            else n.setAttribute(k, v === true ? '' : String(v));
        }
        for (const c of kids.flat(3)) {
            if (c == null || c === false) continue;
            n.appendChild(typeof c === 'string' || typeof c === 'number' ? doc.createTextNode(String(c)) : c);
        }
        return n;
    }
    const byId = id => (doc.getElementById ? doc.getElementById(id) : null);
    const errText = err => err?.message || String(err);

    // 出错时既写控制台也给可见提示，避免点击后“无反应”
    const toasted = new Set();
    function report(where, err) {
        const text = `${where}失败：${errText(err)}`;
        globalThis.console?.error?.('[如常]', where, err);
        if (!toasted.has(text)) {
            toasted.add(text);
            try { globalThis.toastr?.error?.(text + '（详情见控制台 [如常]）', '如常', { preventDuplicates: true }); } catch { /* 提示失败不影响渲染 */ }
        }
        return text;
    }

    // 弹层优先用原生 dialog.showModal 进入顶层，避免被宿主层级或其他弹窗遮住；不支持时退回固定定位
    function showLayer(node, onCancel, onClosed) {
        node.addEventListener('cancel', e => { e.preventDefault?.(); onCancel(); });
        node.addEventListener('close', () => onClosed());
        doc.body.appendChild(node);
        let modal = false;
        if (typeof node.showModal === 'function') {
            try { if (!node.open) node.showModal(); modal = true; } catch (err) { globalThis.console?.warn?.('[如常] showModal 不可用，改用普通弹层', err); }
        }
        if (!modal) {
            node.setAttribute('open', '');
            node.className += ' rc-fallback';
        }
        return node;
    }
    function hideLayer(node) {
        if (!node) return;
        try { if (node.open && typeof node.close === 'function') node.close(); } catch { /* 已关闭 */ }
        node.remove();
    }
    const FOCUSABLE = 'input,select,textarea,button,summary';
    function focusKey(root) {
        const a = doc.activeElement;
        if (!a || !root?.contains?.(a) || !root.querySelectorAll) return null;
        const i = [...root.querySelectorAll(FOCUSABLE)].indexOf(a);
        if (i < 0) return null;
        let start = null, end = null;
        try { start = a.selectionStart; end = a.selectionEnd; } catch { /* 日期等输入框不支持选区 */ }
        return { i, tag: a.tagName, label: a.getAttribute?.('aria-label') ?? null, start, end };
    }
    function restoreFocus(root, key) {
        if (!key || !root?.querySelectorAll) return;
        const n = [...root.querySelectorAll(FOCUSABLE)][key.i];
        if (!n || n.tagName !== key.tag || (n.getAttribute?.('aria-label') ?? null) !== key.label) return;
        try { n.focus({ preventScroll: true }); } catch { return; }
        try { if (key.start != null) n.setSelectionRange(key.start, key.end); } catch { /* 忽略 */ }
    }

    async function act(fn, okMsg = '') {
        if (ui.busy) return;
        ui.busy = true;
        try {
            await fn();
            ui.msg = okMsg;
        } catch (err) {
            ui.msg = '出错了：' + (err?.message || String(err));
            globalThis.console?.error?.('[如常]', err);
        } finally {
            ui.busy = false;
            if (!ui.destroyed) refresh();
        }
    }
    const S = () => state?.settings || {};
    const C = () => state?.cycle || {};
    const setS = patch => act(() => api.updateSettings(patch));
    const setC = patch => act(() => api.updateCycle(patch));

    function openPanel(tab) {
        ui.open = true;
        if (tab) ui.tab = tab;
        refresh();
    }
    function closePanel() {
        ui.open = false;
        ui.msg = '';
        ui.editing = null; ui.confirmDel = null; ui.smartAsk = false;
        refresh();
    }

    // ---------- 小组件 ----------
    function toggle(label, checked, onChange, hint) {
        return el('label', { class: 'rc-switch' },
            el('input', { type: 'checkbox', checked, onchange: e => onChange(!!e.target.checked) }),
            el('span', { class: 'rc-switch-track', 'aria-hidden': 'true' }),
            el('span', { class: 'rc-switch-text', text: label }),
            hint ? el('small', { class: 'rc-hint', text: hint }) : null);
    }
    function field(label, control) {
        return el('label', { class: 'rc-field' }, el('span', { class: 'rc-field-label', text: label }), control);
    }
    function select(value, options, onChange) {
        return el('select', { class: 'rc-input', onchange: e => onChange(e.target.value) },
            Object.entries(options).map(([v, t]) => {
                const o = el('option', { value: v, text: t });
                if (v === value) o.selected = true;
                return o;
            }));
    }
    function btn(text, onClick, cls = '', title) {
        return el('button', { type: 'button', class: 'rc-btn ' + cls, text, title, 'aria-label': title, onclick: onClick });
    }
    function fold(title, ...body) {
        const d = el('details', { class: 'rc-fold', open: ui.folds.has(title) }, el('summary', { text: title }), el('div', { class: 'rc-fold-body' }, body));
        // 刷新重建面板时保留展开状态
        d.addEventListener('toggle', () => { if (d.open) ui.folds.add(title); else ui.folds.delete(title); });
        return d;
    }
    function modeBlock(mode, custom, onMode, onCustom) {
        return el('div', { class: 'rc-mode' },
            el('div', { class: 'rc-seg', role: 'radiogroup' },
                Object.entries(MODE_LABELS).map(([k, t]) => btn(t, () => onMode(k), k === mode ? 'rc-on' : ''))),
            el('small', { class: 'rc-hint', text: MODE_HINTS[mode] || '' }),
            mode === 'custom'
                ? el('textarea', { class: 'rc-input', rows: '2', maxlength: '500', placeholder: '例如：用一句话提醒角色今天的特别之处', value: custom || '', onchange: e => onCustom(e.target.value.trim()) })
                : null);
    }

    // ---------- 常驻细栏 ----------
    function nextEvent() {
        if (!S().calendarEnabled || !state?.storyDate) return null;
        let best = null;
        for (const ev of state.events || []) {
            const d = describeEvent(ev, state.storyDate);
            if (d.next && d.next.in <= 30 && (!best || d.next.in < best.in)) best = { ...d.next, title: ev.title };
        }
        return best;
    }
    function renderBar() {
        const s = S();
        const want = s.enabled !== false && s.barEnabled !== false;
        const host = byId('send_form');
        if (!want || !host || !host.parentNode) {
            if (bar) { bar.remove(); bar = null; }
            return;
        }
        const chips = [];
        if (s.timeEnabled !== false) {
            chips.push(state?.storyDate
                ? btn(`${shortDate(state.storyDate)} ${weekday(state.storyDate)}`, () => openPanel('calendar'), 'rc-chip', '剧情日历')
                : btn('设定剧情日', () => openPanel('calendar'), 'rc-chip rc-dim', '设定剧情日'));
        }
        const info = state?.cycleInfo;
        if (s.cycleEnabled !== false && info) {
            const p = info.pregnancy;
            const text = p ? `孕${p.weeks}周${p.days ? '+' + p.days : ''}` : `${info.phaseName || DEFAULT_PHASES[info.phase] || info.phase || '周期'} D${info.day}`;
            chips.push(btn(text, () => openPanel('cycle'), 'rc-chip rc-cycle' + (info.phase === 'period' ? ' rc-period' : ''), '周期'));
        }
        const ne = s.remindersEnabled !== false ? nextEvent() : null;
        if (ne) chips.push(btn(ne.in === 0 ? `今天 ${ne.label}` : `${ne.title || ne.label} ${ne.in}天`, () => openPanel('calendar'), 'rc-chip rc-event', '纪念日'));
        if (!chips.length) chips.push(btn('如常', () => openPanel(), 'rc-chip', '打开如常'));
        const node = el('div', { class: 'rc-root rc-bar', role: 'toolbar', 'aria-label': '如常' },
            el('div', { class: 'rc-bar-chips' }, chips),
            btn('⋯', () => openPanel(), 'rc-icon', '打开如常'),
            btn('×', () => act(() => api.updateSettings({ barEnabled: false }), '细栏已隐藏，可从魔法棒或扩展设置打开'), 'rc-icon', '隐藏细栏'));
        if (bar) bar.remove();
        host.parentNode.insertBefore(node, host);
        bar = node;
    }

    // ---------- 日历页 ----------
    function eventEditor(draft) {
        // 直接编辑 ui.editing，外部刷新重建面板时保留已输入内容
        return el('div', { class: 'rc-card rc-edit' },
            field('名称', el('input', { class: 'rc-input', type: 'text', maxlength: '40', value: draft.title || '', placeholder: '例如：第一次见面', oninput: e => { draft.title = e.target.value; } })),
            el('div', { class: 'rc-row' },
                field('日期', el('input', { class: 'rc-input', type: 'date', value: draft.date || '', oninput: e => { draft.date = e.target.value; } })),
                field('类型', select(draft.type || 'anniversary', TYPE_LABELS, v => { draft.type = v; }))),
            el('div', { class: 'rc-row rc-end' },
                btn('取消', () => { ui.editing = null; refresh(); }, 'rc-ghost'),
                btn('保存', () => {
                    const title = String(draft.title || '').trim();
                    if (!title || toDays(draft.date) == null) { ui.msg = '请填写名称和有效日期'; refresh(); return; }
                    act(async () => {
                        await api.saveEvent({ id: draft.id || newId(), title: title.slice(0, 40), date: draft.date, type: TYPE_LABELS[draft.type] ? draft.type : 'other', source: 'manual' });
                        ui.editing = null;
                    }, '已保存');
                }, 'rc-primary')));
    }
    function renderCalendar() {
        const s = S();
        const story = state?.storyDate || null;
        const out = [];
        if (s.timeEnabled !== false) {
            out.push(el('div', { class: 'rc-card' },
                el('div', { class: 'rc-row rc-center' },
                    el('span', { class: 'rc-field-label', text: '剧情今天' }),
                    el('input', { class: 'rc-input rc-grow', type: 'date', value: story || '', 'aria-label': '剧情日', onchange: e => { if (toDays(e.target.value) != null) act(() => api.setStoryDate(e.target.value), '已校准'); } }),
                    story ? btn('−1', () => act(() => api.setStoryDate(addDays(story, -1))), 'rc-ghost', '前一天') : null,
                    story ? btn('+1', () => act(() => api.setStoryDate(addDays(story, 1))), 'rc-ghost', '后一天') : null),
                el('small', { class: 'rc-hint', text: story ? '会随剧情自动推进；手动改动即为校准。' : '未设定时会从剧情中自动识别。' }),
                story ? btn('交还自动', () => act(() => api.setStoryDate(null), '已改回自动'), 'rc-link') : null));
        }
        const events = (state?.events || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
        if (!ui.view) ui.view = (story || events[0]?.date || C().anchorDate || '').slice(0, 7) || null;
        if (ui.view) {
            const marks = s.cycleEnabled !== false ? cycleMarks(state?.cycleInfo, C()) : new Map();
            const viewYear = +ui.view.slice(0, 4);
            const evDays = new Set();
            if (s.calendarEnabled !== false) {
                for (const e of events) {
                    if (toDays(e.date) == null) continue;
                    evDays.add(e.date);
                    // 除“其他”外的纪念类事件每年重复标记
                    if (e.type !== 'other' && +e.date.slice(0, 4) < viewYear) evDays.add(yearly(e.date, viewYear));
                }
            }
            const grid = el('div', { class: 'rc-grid', role: 'grid' },
                ['一', '二', '三', '四', '五', '六', '日'].map(w => el('span', { class: 'rc-wd', text: w })),
                monthGrid(ui.view).map(d => {
                    if (!d) return el('span', { class: 'rc-cell rc-blank' });
                    const cls = ['rc-cell'];
                    const mk = marks.get(toDays(d));
                    if (mk) cls.push('rc-' + mk);
                    if (d === story) cls.push('rc-today');
                    if (d === ui.selected) cls.push('rc-sel');
                    return el('button', { type: 'button', class: cls.join(' '), 'aria-label': d, onclick: () => { ui.selected = ui.selected === d ? null : d; refresh(); } },
                        String(+d.slice(8)), evDays.has(d) ? el('i', { class: 'rc-dot' }) : null);
                }));
            out.push(el('div', { class: 'rc-card' },
                el('div', { class: 'rc-row rc-center rc-between' },
                    btn('‹', () => { ui.view = shiftMonth(ui.view, -1); refresh(); }, 'rc-icon', '上个月'),
                    el('b', { text: `${ui.view.slice(0, 4)}年${+ui.view.slice(5)}月` }),
                    btn('›', () => { ui.view = shiftMonth(ui.view, 1); refresh(); }, 'rc-icon', '下个月')),
                grid,
                s.cycleEnabled !== false && state?.cycleInfo ? el('div', { class: 'rc-legend' },
                    el('span', { class: 'rc-lg rc-period', text: '经期' }), el('span', { class: 'rc-lg rc-pred', text: '预计' }),
                    C().ovulationEnabled ? el('span', { class: 'rc-lg rc-ovu', text: '排卵' }) : null) : null,
                ui.selected ? el('div', { class: 'rc-row rc-center' },
                    el('span', { class: 'rc-grow', text: `${shortDate(ui.selected)} ${weekday(ui.selected)}` }),
                    s.timeEnabled !== false ? btn('设为剧情日', () => act(() => api.setStoryDate(ui.selected), '已校准'), 'rc-ghost') : null,
                    s.calendarEnabled !== false ? btn('记一笔', () => { ui.editing = { date: ui.selected, type: 'anniversary', title: '' }; refresh(); }, 'rc-ghost') : null) : null));
        }
        if (s.calendarEnabled !== false) {
            const list = el('div', { class: 'rc-card' },
                el('div', { class: 'rc-row rc-center rc-between' }, el('b', { text: '纪念日' }),
                    btn('＋', () => { ui.editing = { date: ui.selected || story || '', type: 'anniversary', title: '' }; refresh(); }, 'rc-icon', '添加纪念日')));
            if (ui.editing && !ui.editing.id) list.appendChild(eventEditor(ui.editing));
            if (!events.length && !ui.editing) list.appendChild(el('small', { class: 'rc-hint', text: '还没有记录。剧情里出现的初遇、生日等会自动加入。' }));
            for (const ev of events) {
                if (ui.editing?.id === ev.id) { list.appendChild(eventEditor(ui.editing)); continue; }
                const d = describeEvent(ev, story);
                list.appendChild(el('div', { class: 'rc-item' },
                    el('div', { class: 'rc-grow' },
                        el('div', { class: 'rc-item-title' }, el('span', { text: ev.title || TYPE_LABELS[ev.type] || '未命名' }),
                            ev.source === 'auto' ? el('span', { class: 'rc-tag', text: '自动' }) : null),
                        el('small', { class: 'rc-hint', text: [ev.date, TYPE_LABELS[ev.type], d.text].filter(Boolean).join(' · ') })),
                    btn('改', () => { ui.editing = { ...ev }; ui.confirmDel = null; refresh(); }, 'rc-ghost', '编辑'),
                    ui.confirmDel === ev.id
                        ? btn('确认删', () => act(async () => { await api.deleteEvent(ev.id); ui.confirmDel = null; }, '已删除'), 'rc-danger')
                        : btn('删', () => { ui.confirmDel = ev.id; refresh(); }, 'rc-ghost', '删除')));
            }
            const ann = s.anniversaries || {};
            list.appendChild(fold('提醒方式',
                toggle('纪念日提醒', ann.enabled !== false, v => setS({ anniversaries: { ...ann, enabled: v } })),
                modeBlock(ann.mode || 'notice', ann.customInstruction,
                    m => setS({ anniversaries: { ...ann, mode: m } }),
                    t => setS({ anniversaries: { ...ann, customInstruction: t } }))));
            out.push(list);
        }
        if (!out.length) out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint', text: '剧情日与纪念日都已关闭，可在“设置”打开。' })));
        return out;
    }

    // ---------- 周期页 ----------
    function renderCycle() {
        const s = S(), c = C(), info = state?.cycleInfo;
        if (s.cycleEnabled === false) {
            return [el('div', { class: 'rc-card' },
                el('small', { class: 'rc-hint', text: '周期模块未开启。仅作剧情模拟，不是健康建议。' }),
                toggle('开启周期', false, v => setS({ cycleEnabled: v })))];
        }
        const out = [];
        if (info) {
            const names = reactionNames(info.reactions);
            const p = info.pregnancy;
            out.push(el('div', { class: 'rc-card rc-sum' },
                el('div', { class: 'rc-big', text: p ? `孕 ${p.weeks} 周 ${p.days || 0} 天` : (info.phaseName || DEFAULT_PHASES[info.phase] || info.phase || '') }),
                el('small', { class: 'rc-hint', text: p ? `预产期 ${p.dueDate}` : `第 ${info.day} / ${info.length} 天${info.ovulationDate && c.ovulationEnabled ? ' · 排卵 ' + shortDate(info.ovulationDate) : ''}` }),
                info.description ? el('p', { class: 'rc-desc', text: info.description }) : null,
                names.length ? el('div', { class: 'rc-tags' }, names.map(n => el('span', { class: 'rc-tag', text: n }))) : null));
        } else {
            out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint', text: state?.storyDate ? '填上次经期开始日即可推算。' : '需要先有剧情日，并填上次经期开始日。' })));
        }
        out.push(el('div', { class: 'rc-card' },
            field('上次经期开始', el('input', { class: 'rc-input', type: 'date', value: c.anchorDate || '', onchange: e => setC({ anchorDate: toDays(e.target.value) != null ? e.target.value : null }) })),
            el('div', { class: 'rc-row' },
                field('周期(天)', el('input', { class: 'rc-input', type: 'number', min: '14', max: '90', inputmode: 'numeric', value: c.length ?? 28, onchange: e => setC({ length: clampNum(e.target.value, 14, 90, 28) }) })),
                field('经期(天)', el('input', { class: 'rc-input', type: 'number', min: '1', max: '14', inputmode: 'numeric', value: c.periodLength ?? 5, onchange: e => setC({ periodLength: clampNum(e.target.value, 1, 14, 5) }) })))));

        const phaseKeys = [...new Set([...Object.keys(DEFAULT_PHASES), ...Object.keys(c.phaseNames || {}), ...Object.keys(c.phaseDescriptions || {}), info?.phase].filter(Boolean))];
        const reactions = Array.isArray(c.reactions) ? c.reactions : [];
        const saveReactions = list => setC({ reactions: list });
        out.push(fold('高级',
            field('规律性', select(c.regularity || 'regular', REGULARITY_LABELS, v => setC({ regularity: v }))),
            toggle('显示排卵日', !!c.ovulationEnabled, v => setC({ ovulationEnabled: v })),
            el('div', { class: 'rc-sub', text: '写入方式' }),
            modeBlock(c.mode || 'notice', c.customInstruction, m => setC({ mode: m }), t => setC({ customInstruction: t })),
            el('div', { class: 'rc-sub', text: '阶段名称与描述' }),
            phaseKeys.map(k => el('div', { class: 'rc-phase' },
                el('input', { class: 'rc-input', type: 'text', maxlength: '12', 'aria-label': '阶段名称', placeholder: DEFAULT_PHASES[k] || k, value: c.phaseNames?.[k] || '', onchange: e => setC({ phaseNames: { ...(c.phaseNames || {}), [k]: e.target.value.trim() } }) }),
                el('input', { class: 'rc-input rc-grow', type: 'text', maxlength: '80', 'aria-label': '阶段描述', placeholder: '描述（可空）', value: c.phaseDescriptions?.[k] || '', onchange: e => setC({ phaseDescriptions: { ...(c.phaseDescriptions || {}), [k]: e.target.value.trim() } }) }))),
            el('div', { class: 'rc-sub', text: '可能的反应 · 概率%' }),
            reactions.map((r, i) => el('div', { class: 'rc-phase' },
                el('input', { class: 'rc-input rc-grow', type: 'text', maxlength: '20', 'aria-label': '反应', value: r?.name || '', onchange: e => saveReactions(reactions.map((x, j) => j === i ? { ...x, name: e.target.value.trim() } : x)) }),
                el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', 'aria-label': '概率', value: toPct(r?.probability), onchange: e => saveReactions(reactions.map((x, j) => j === i ? { ...x, probability: fromPct(e.target.value) } : x)) }),
                btn('×', () => saveReactions(reactions.filter((_, j) => j !== i)), 'rc-icon', '删除反应'))),
            btn('＋ 反应', () => saveReactions([...reactions, { name: '新反应', probability: 0.3 }]), 'rc-ghost')));

        const preg = c.pregnancy || { enabled: false, probability: 0, conceivedDate: null };
        const pr = ui.pregResult;
        out.push(fold('怀孕（剧情模拟）',
            el('small', { class: 'rc-hint', text: '默认关闭。只在你点“尝试一次”时判定，不会自动发生。' }),
            toggle('允许怀孕情节', !!preg.enabled, v => setC({ pregnancy: { ...preg, enabled: v } })),
            preg.enabled ? [
                field('成功概率%', el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', value: toPct(preg.probability), onchange: e => setC({ pregnancy: { ...preg, probability: fromPct(e.target.value) } }) })),
                preg.conceivedDate
                    ? el('div', { class: 'rc-row rc-center' },
                        el('span', { class: 'rc-grow', text: `受孕 ${preg.conceivedDate}${info?.pregnancy ? ` · 预产期 ${info.pregnancy.dueDate}` : ''}` }),
                        btn('重置', () => act(async () => { await api.updateCycle({ pregnancy: { ...preg, conceivedDate: null } }); ui.pregResult = null; }, '已重置'), 'rc-danger'))
                    : btn('尝试一次', () => act(async () => { ui.pregResult = await api.tryPregnancy(); }), 'rc-primary'),
                pr ? el('small', { class: 'rc-hint', text: pr.conceived ? '结果：受孕' : `结果：${pr.eligible ? '这次没有怀上' : '未判定（' + (PREG_REASONS[pr.reason] || pr.reason || '条件不足') + '）'}` }) : null,
            ] : null));
        return out;
    }

    // ---------- 设置页 ----------
    function renderSettings() {
        const s = S();
        const out = [];
        out.push(el('div', { class: 'rc-card' },
            toggle('启用如常', s.enabled !== false, v => setS({ enabled: v })),
            el('div', { class: 'rc-toggles' }, MODULES.map(([k, t]) => toggle(t, s[k] !== false, v => setS({ [k]: v })))),
            toggle('同一 Persona 共享周期设置', !!s.personaSharing, v => setS({ personaSharing: v }), '换角色/聊天时沿用当前 Persona 的周期。')));
        out.push(fold('注入预览',
            el('pre', { class: 'rc-pre', text: s.injectEnabled === false ? '（写入提示词已关闭）' : (state?.preview || '（当前没有要写入的内容）') })));

        const conns = (() => { try { return api.getConnections?.() || []; } catch { return []; } })();
        const opts = { '': '酒馆当前模型' };
        for (const c of Array.isArray(conns) ? conns : []) if (c && c.id) opts[c.id] = c.name || c.id;
        const prof = Object.prototype.hasOwnProperty.call(opts, s.smartProfileId || '') ? (s.smartProfileId || '') : '';
        out.push(fold('智能识别（可选）',
            el('small', { class: 'rc-hint', text: '默认只在本地识别，不花费额度。开启后仅在你点击时调用一次模型。' }),
            toggle('允许智能识别', !!s.smartEnabled, v => { ui.smartAsk = false; setS({ smartEnabled: v }); }),
            s.smartEnabled ? [
                field('使用连接', select(prof, opts, v => setS({ smartProfileId: v }))),
                ui.smartAsk
                    ? el('div', { class: 'rc-confirm' },
                        el('small', { text: `仅在你确认后，把最近 4 条聊天（合计最多 6000 字）发给「${opts[prof]}」一次，识别剧情日期与纪念日。会按该连接计费；失败时保留本地结果。` }),
                        el('div', { class: 'rc-row rc-end' },
                            btn('取消', () => { ui.smartAsk = false; refresh(); }, 'rc-ghost'),
                            btn('确认发送', () => act(async () => { ui.smartAsk = false; await api.recognizeOnce(); }, '识别完成'), 'rc-primary')))
                    : btn('识别一次', () => { ui.smartAsk = true; refresh(); }, 'rc-ghost'),
            ] : null));
        out.push(el('div', { class: 'rc-row rc-end' },
            btn('重新看引导', () => { ui.onboardHidden = false; ui.open = false; setS({ onboardingDone: false }); }, 'rc-link')));
        return out;
    }

    function panelBody() {
        try {
            return ui.tab === 'cycle' ? renderCycle() : ui.tab === 'settings' ? renderSettings() : renderCalendar();
        } catch (err) {
            // 某页渲染异常时仍打开面板并显示原因，其他页可切换
            return [el('div', { class: 'rc-card rc-error', role: 'alert' },
                el('b', { text: '这一页暂时无法显示' }),
                el('small', { class: 'rc-hint', text: report('渲染' + ({ cycle: '周期', settings: '设置' }[ui.tab] || '日历') + '页', err) }))];
        }
    }
    function renderPanel() {
        if (!ui.open) {
            if (overlay) { const n = overlay; overlay = null; hideLayer(n); }
            return;
        }
        const tabs = { calendar: '日历', cycle: '周期', settings: '设置' };
        const notes = [ui.hostError, ...Object.values(ui.errors)].filter(Boolean);
        const body = el('div', { class: 'rc-body' }, panelBody());
        const sheet = el('div', { class: 'rc-sheet' },
            el('div', { class: 'rc-head' },
                el('b', { class: 'rc-title', text: '如常' }),
                el('div', { class: 'rc-tabs', role: 'tablist' },
                    Object.entries(tabs).map(([k, t]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(ui.tab === k), class: 'rc-tab' + (ui.tab === k ? ' rc-on' : ''), text: t, onclick: () => { ui.tab = k; ui.msg = ''; ui.editing = null; refresh(); } }))),
                btn('×', closePanel, 'rc-icon', '关闭')),
            notes.length ? el('div', { class: 'rc-msg rc-error', role: 'alert', text: notes.join('；') + '（详情见控制台 [如常]）' }) : null,
            ui.msg ? el('div', { class: 'rc-msg', role: 'status', text: ui.msg }) : null,
            body);
        if (overlay && overlay.parentNode) {
            // 复用同一个弹层，只换内容：保留顶层状态、滚动位置和焦点
            const old = overlay.querySelector?.('.rc-sheet');
            const prevScroll = overlay.querySelector?.('.rc-body')?.scrollTop || 0;
            const fk = focusKey(old);
            if (old) overlay.replaceChild ? overlay.replaceChild(sheet, old) : (old.remove(), overlay.appendChild(sheet));
            else overlay.appendChild(sheet);
            body.scrollTop = prevScroll;
            restoreFocus(sheet, fk);
            return;
        }
        const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-modal': 'true', 'aria-label': '如常', onclick: e => { if (e.target === node) closePanel(); } }, sheet);
        overlay = node;
        showLayer(node, closePanel, () => { if (overlay === node && ui.open) closePanel(); });
        // 首次打开时把焦点放进面板，方便键盘与读屏
        try { sheet.querySelector?.('.rc-tab.rc-on')?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ }
    }

    // ---------- 首次引导 ----------
    function renderOnboarding() {
        const s = S();
        const show = state && s.enabled !== false && !s.onboardingDone && !ui.onboardHidden && !ui.open;
        if (!show) {
            if (onboard) { const n = onboard; onboard = null; hideLayer(n); }
            return;
        }
        if (onboard && onboard.parentNode) return; // 保留用户正在填写的内容
        const draft = { date: state.storyDate || '', cycle: s.cycleEnabled !== false };
        const finish = tab => act(async () => {
            ui.onboardHidden = true;
            if (tab) { ui.open = true; ui.tab = tab; }
            await api.updateSettings({ onboardingDone: true, cycleEnabled: draft.cycle });
            if (draft.date && toDays(draft.date) != null && draft.date !== state?.storyDate) {
                // 尚未打开聊天时宿主会拒绝，打开面板显示原因
                try { await api.setStoryDate(draft.date); } catch (err) { ui.open = true; ui.tab = 'calendar'; throw err; }
            }
        });
        const skip = () => act(async () => { ui.onboardHidden = true; await api.updateSettings({ onboardingDone: true }); });
        const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-label': '如常 引导' },
            el('div', { class: 'rc-sheet rc-onboard' },
                el('div', { class: 'rc-big', text: '如常' }),
                el('p', { class: 'rc-desc', text: '记住剧情里的日子：今天几号、纪念日、周期。默认本地运行，不额外调用模型。' }),
                field('剧情今天（可空，自动识别）', el('input', { class: 'rc-input', type: 'date', value: draft.date, oninput: e => { draft.date = e.target.value; } })),
                toggle('启用周期', draft.cycle, v => { draft.cycle = v; }),
                el('div', { class: 'rc-row rc-end' },
                    btn('跳过', skip, 'rc-link'),
                    btn('调整', () => finish('settings'), 'rc-ghost'),
                    btn('直接开始', () => finish(null), 'rc-primary'))));
        onboard = node;
        // Esc 只隐藏本次引导，不改设置；宿主意外关闭时同样只隐藏
        const hide = () => { if (onboard === node) { ui.onboardHidden = true; refresh(); } };
        showLayer(node, hide, hide);
    }

    // ---------- 魔法棒与扩展设置 ----------
    function renderWand() {
        const menu = byId('extensionsMenu');
        if (!menu) return;
        if (!wand) {
            wand = el('div', { id: 'rc_wand', class: 'list-group-item flex-container flexGap5 interactable', tabindex: '0', role: 'button', title: '如常', onclick: () => openPanel(), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); openPanel(); } } },
                el('div', { class: 'fa-solid fa-calendar-days extensionsMenuExtension' }),
                el('span', { text: '如常' }));
        }
        if (wand.parentNode !== menu) menu.appendChild(wand);
    }
    function renderDrawer() {
        const host = byId('extensions_settings2');
        if (!host) return;
        const s = S();
        const content = el('div', { class: 'rc-root rc-drawer' },
            toggle('启用', s.enabled !== false, v => setS({ enabled: v })),
            toggle('聊天下方细栏', s.barEnabled !== false, v => setS({ barEnabled: v })),
            el('div', { class: 'rc-row' },
                btn('打开如常', () => openPanel(), 'rc-primary'),
                btn('设置', () => openPanel('settings'), 'rc-ghost')));
        if (!drawer) {
            drawer = el('div', { id: 'rc_settings', class: 'inline-drawer' },
                el('div', { class: 'inline-drawer-toggle inline-drawer-header' },
                    el('b', { text: '如常' }),
                    el('div', { class: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
                el('div', { class: 'inline-drawer-content' }, content));
        } else {
            const box = drawer.querySelector('.inline-drawer-content');
            box.replaceChildren ? box.replaceChildren(content) : (box.textContent = '', box.appendChild(content));
        }
        if (drawer.parentNode !== host) host.appendChild(drawer);
    }

    function render() {
        if (ui.destroyed) return;
        // 各部件独立渲染：一处异常不会连带入口、面板一起失效
        const parts = { 细栏: renderBar, 面板: renderPanel, 引导: renderOnboarding, 魔法棒入口: renderWand, 扩展设置: renderDrawer };
        for (const [name, fn] of Object.entries(parts)) {
            try {
                fn();
                delete ui.errors[name];
            } catch (err) {
                ui.errors[name] = report('渲染' + name, err);
                if (name === '面板' && ui.open) renderPanelFallback();
            }
        }
    }
    // 面板主体都无法构建时的最小可关闭弹层，保证点击入口一定有可见反馈
    function renderPanelFallback() {
        try {
            if (overlay) { const n = overlay; overlay = null; hideLayer(n); }
            const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-label': '如常' },
                el('div', { class: 'rc-sheet' },
                    el('div', { class: 'rc-head' }, el('b', { class: 'rc-title', text: '如常' }), btn('×', closePanel, 'rc-icon', '关闭')),
                    el('div', { class: 'rc-body' },
                        el('div', { class: 'rc-card rc-error', role: 'alert' },
                            el('b', { text: '面板无法显示' }),
                            el('small', { class: 'rc-hint', text: [ui.hostError, ui.errors['面板']].filter(Boolean).join('；') + '（详情见控制台 [如常]）' })))));
            overlay = node;
            showLayer(node, closePanel, () => { if (overlay === node && ui.open) closePanel(); });
        } catch (err) {
            globalThis.console?.error?.('[如常] 备用面板也无法显示', err);
        }
    }
    function readState(v) {
        state = v && typeof v === 'object' ? v : state;
        ui.hostError = v && typeof v === 'object' ? '' : report('读取状态', new Error('宿主返回了空状态'));
    }
    function refresh() {
        if (ui.destroyed) return;
        let s;
        try { s = api.getState(); } catch (err) {
            // 宿主状态读取失败：保留上次状态继续渲染，面板内显示原因
            ui.hostError = report('读取状态', err);
            render();
            return;
        }
        if (s && typeof s.then === 'function') {
            s.then(v => { readState(v); render(); }, err => { ui.hostError = report('读取状态', err); render(); });
            return;
        }
        readState(s);
        render();
    }
    const onKey = e => { if (e.key === 'Escape' && ui.open) closePanel(); };
    doc.addEventListener?.('keydown', onKey);

    refresh();
    return {
        refresh,
        open: openPanel,
        destroy() {
            ui.destroyed = true;
            doc.removeEventListener?.('keydown', onKey);
            for (const n of [overlay, onboard]) hideLayer(n);
            for (const n of [bar, wand, drawer]) n?.remove();
            bar = overlay = onboard = wand = drawer = null;
        },
    };
}
