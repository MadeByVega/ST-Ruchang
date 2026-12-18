// 如常 UI 模块：只通过注入的 api 读写状态；所有节点用 createElement/textContent 构建，不使用 innerHTML。
import { DEFAULT_DESCRIPTIONS, DEFAULT_PHASE_PROBABILITIES, pregnancyChance } from './cycle.js?v=0.1.7';

const TYPE_LABELS = {
    first_meet: '初遇',
    first_date: '初次约会',
    relationship: '在一起',
    birthday: '生日',
    anniversary: '纪念日',
    other: '其他',
};
const MODE_LABELS = {
    player: '仅用户',
    notice: '仅告知',
    care: '主动关心',
    custom: '自定义',
};
const MODE_HINTS = {
    off: '不把剧情日期发给角色；日历、周期和纪念日照常推算。',
    player: '只在你的细栏与日历显示，不向角色发送该项。',
    notice: '简短告诉角色，不要求角色回应。',
    care: '告诉角色，并请角色自然地关心你。',
    custom: '按你写的话告诉角色。',
};
const REGULARITY_LABELS = { regular: '规律', occasional: '偶有波动', irregular: '不规律' };
// 剧情日只给“关闭/仅告知”；旧的 player（仅用户）同样不发送，合并显示为关闭
const DATE_MODE_LABELS = { off: '关闭', notice: '仅告知' };
const dateModeOf = s => (s?.dateMode === 'off' || s?.dateMode === 'player' ? 'off' : 'notice');
const CHECK_LABELS = { present: '已找到', missing: '未找到', off: '当时未写入', unknown: '无法核对' };
const DEFAULT_PHASES = { period: '经期', follicular: '卵泡期', ovulation: '排卵期', luteal: '黄体期' };
const MILESTONES = [100, 200, 300, 365, 520, 666, 777, 999, 1000, 1314];
const PREG_REASONS = { disabled: '未开启允许怀孕', 'invalid-opportunity': '缺少剧情日', 'already-conceived': '已受孕', 'no-date': '缺少剧情日期，无法按阶段计算' };
// 剧情今天的来源（宿主 state.dateSource）；未知来源不显示
const DATE_SOURCE_LABELS = { manual: '手动校准（仍随剧情推进）', auto: '自动识别', smart: '智能识别', none: '未识别' };
// 经期插入式情节偏好（“浴血奋战”），只影响经期时给角色的提示
const PERIOD_PREF_LABELS = { unspecified: '不干预（默认）', avoid: '避免', allow: '允许' };
const PREG_MODE_LABELS = { phase: '按阶段', fixed: '固定' };
const PREG_PHASES = ['period', 'follicular', 'ovulation', 'luteal'];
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
// 怀孕概率：未设置时初始 20%；已存的 0 等有效值原样保留
const DEFAULT_PREG_P = 0.2;
function pregProb(preg) {
    const n = preg?.probability;
    return n == null || n === '' || !Number.isFinite(Number(n)) ? DEFAULT_PREG_P : Math.min(1, Math.max(0, Number(n)));
}
function newId() {
    return 'm-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

/** 剧情默认年份：剧情日的年份优先，其次宿主识别出的四位年份字符串；都没有则为空，不用现实年份。 */
export function defaultStoryYear(state) {
    if (toDays(state?.storyDate) != null) return state.storyDate.slice(0, 4);
    const y = state?.storyYear;
    return typeof y === 'string' && /^\d{4}$/.test(y) ? y : '';
}
/**
 * 由月日与年份得出经期开始日。年份未手动改过且日期晚于剧情今天时，改用上一年（剧情今天前最近的一次）。
 * 返回 { date, crossed } 或 null（缺项或日期无效）。
 */
export function resolveAnchor({ month, day, year, yearTouched }, storyDate) {
    const mo = +month, d = +day;
    if (!/^\d{4}$/.test(String(year ?? '')) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return null;
    const pad = n => String(n).padStart(2, '0');
    let date = `${year}-${pad(mo)}-${pad(d)}`;
    let crossed = false;
    if (!yearTouched && toDays(storyDate) != null && toDays(date) != null && toDays(date) > toDays(storyDate)) {
        date = `${String(+year - 1).padStart(4, '0')}-${pad(mo)}-${pad(d)}`;
        crossed = true;
    }
    return toDays(date) == null ? null : { date, crossed };
}
function hostOf(url) {
    try { return new URL(String(url)).host || String(url || ''); } catch { return String(url || ''); }
}

// ---------- 更新提示（检查与刷新逻辑由主线负责；这里只负责告诉用户） ----------
// 扩展抽屉与设置页共用的简短提示；未知状态不显示
export const UPDATE_HINTS = {
    available: '如常有新版本，可到酒馆“管理扩展”里更新。',
    waiting: '如常已更新，生成结束后自动刷新。',
    pending: '如常已更新，刷新后生效。',
};
function toast(kind, text, timeOut) {
    try {
        const t = globalThis.toastr;
        if (typeof t?.[kind] === 'function') { t[kind](text, '如常', { timeOut, preventDuplicates: true }); return; }
    } catch { /* 提示失败不影响流程 */ }
    globalThis.console?.info?.('[如常]', text);
}
// 同一时间只开一个确认弹窗；期间再次请求的回调挂到同一结果上，各自只执行一次
let updateAsk = null;
/**
 * status：available=发现新版（只提醒，不安装）；waiting=已更新，等生成结束后刷新；
 * confirm=有草稿或编辑，用酒馆原生弹窗确认。只有点“立即刷新”才调用 onReload，关闭/取消/异常都调用 onLater。
 * 返回 Promise<'reload'|'later'|undefined>。
 */
export function notifyUpdate(status, onReload, onLater) {
    if (status === 'available') { toast('info', UPDATE_HINTS.available + '不会自动安装。', 6000); return Promise.resolve(); }
    if (status === 'waiting') { toast('info', UPDATE_HINTS.waiting, 4000); return Promise.resolve(); }
    if (status !== 'confirm') return Promise.resolve();
    let done = false;
    const once = choice => {
        if (done) return choice;
        done = true;
        const fn = choice === 'reload' ? onReload : onLater;
        try { if (typeof fn === 'function') fn(); } catch (err) { globalThis.console?.error?.('[如常] 更新回调失败', err); }
        return choice;
    };
    if (!updateAsk) updateAsk = askReload().finally(() => { updateAsk = null; });
    return updateAsk.then(once, () => once('later'));
}
async function askReload() {
    let ctx = null;
    try { ctx = globalThis.SillyTavern?.getContext?.() || null; } catch { ctx = null; }
    const doc = globalThis.document;
    if (!ctx || typeof ctx.Popup !== 'function' || !ctx.POPUP_TYPE || !doc?.createElement) {
        toast('warning', '如常更新完成，刷新后生效。请保存好内容后手动刷新页面。', 8000);
        return 'later';
    }
    try {
        const box = doc.createElement('div');
        box.className = 'rc-root rc-update-ask';
        const title = doc.createElement('b');
        title.textContent = '如常更新完成，刷新后生效';
        const p = doc.createElement('p');
        p.textContent = '现在有草稿或未完成的编辑，立即刷新可能丢失未保存的内容。';
        box.appendChild(title);
        box.appendChild(p);
        const type = ctx.POPUP_TYPE.CONFIRM ?? ctx.POPUP_TYPE.TEXT;
        const popup = new ctx.Popup(box, type, '', { okButton: '立即刷新', cancelButton: '稍后刷新' });
        const result = await popup.show();
        const yes = ctx.POPUP_RESULT?.AFFIRMATIVE ?? 1;
        return result === yes ? 'reload' : 'later';
    } catch (err) {
        globalThis.console?.warn?.('[如常] 刷新确认弹窗不可用，视作稍后刷新', err);
        toast('warning', '如常更新完成，刷新后生效。请在方便时手动刷新页面。', 8000);
        return 'later';
    }
}

// ---------- 挂载 ----------

export function mountUI(api) {
    const doc = globalThis.document;
    if (!doc || !api) throw new Error('如常: mountUI 需要 document 与 api');

    const ui = {
        open: false, tab: 'calendar', view: null, selected: null, editing: null, confirmDel: null,
        smartAsk: false, busy: false, msg: '', pregResult: null, onboardHidden: false, destroyed: false,
        hostError: '', errors: {}, folds: new Set(),
        anchor: null, conn: null, confirmConn: null,
        // where：inline=扩展设置抽屉内嵌；popup=酒馆原生 Popup（不可用时退回自建弹层）
        where: 'popup', scrollTo: false, ob: null, notice: '', obNativeFailed: false,
    };
    let state = null;
    // 只在 change 时保存的输入框（oninput 草稿另有状态检查）；用于 hasUnsavedWork
    const commitOnChange = new WeakSet();
    let bar = null, overlay = null, wand = null, drawer = null, popup = null, obPopup = null;

    function el(tag, attrs, ...kids) {
        const n = doc.createElement(tag);
        if (typeof attrs?.onchange === 'function' && typeof attrs.oninput !== 'function') commitOnChange.add(n);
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

    const q = (root, cls) => root?.querySelector?.('.' + cls) || null;
    const connected = n => !!n && (n.isConnected ?? !!doc.documentElement?.contains?.(n));
    const clear = n => { if (n) n.replaceChildren ? n.replaceChildren() : (n.textContent = ''); };

    // 酒馆原生弹窗：运行时从 SillyTavern.getContext() 取 Popup / POPUP_TYPE，不静态导入宿主模块
    function nativeApi() {
        try {
            const ctx = globalThis.SillyTavern?.getContext?.();
            if (ctx && typeof ctx.Popup === 'function' && ctx.POPUP_TYPE) return ctx;
        } catch (err) { globalThis.console?.warn?.('[如常] 读取酒馆弹窗接口失败', err); }
        return null;
    }
    // 把 HTMLElement 内容交给原生 Popup；关闭（含 Esc 与我们主动关闭）后调用 onClosed(rec)
    function openNative(content, onClosed) {
        const ctx = nativeApi();
        if (!ctx) return null;
        const host = el('div', { class: 'rc-root rc-popup' }, content);
        const type = ctx.POPUP_TYPE.TEXT ?? ctx.POPUP_TYPE.DISPLAY;
        const p = new ctx.Popup(host, type, '', { okButton: false, cancelButton: false, wide: true, leftAlign: true, allowVerticalScrolling: true, animation: 'fast' });
        const rec = { p, host, closing: false, byUs: false };
        let shown;
        try { shown = p.show(); } catch (err) {
            try { p.dlg?.remove?.(); } catch { /* 清理失败不影响退路 */ }
            throw err;
        }
        const done = () => { rec.closing = true; onClosed(rec); };
        Promise.resolve(shown).then(done, err => { report('原生弹窗', err); done(); });
        return rec;
    }
    function closeNative(rec) {
        if (!rec || rec.closing) return;
        rec.closing = true; rec.byUs = true;
        try {
            const r = typeof rec.p.completeCancelled === 'function' ? rec.p.completeCancelled() : rec.p.complete(null);
            Promise.resolve(r).catch(err => report('关闭弹窗', err));
        } catch (err) {
            report('关闭弹窗', err);
            try { rec.p.dlg?.remove?.(); } catch { /* 忽略 */ }
        }
    }
    // 只换容器里的 .rc-sheet：保留外层节点、滚动位置与焦点
    function placeSheet(container, sheet) {
        const old = q(container, 'rc-sheet');
        const prevScroll = q(container, 'rc-body')?.scrollTop || 0;
        const fk = focusKey(old);
        if (old && old.parentNode) { old.parentNode.insertBefore(sheet, old); old.remove(); }
        else container.appendChild(sheet);
        const body = q(sheet, 'rc-body');
        if (body) body.scrollTop = prevScroll;
        restoreFocus(sheet, fk);
    }

    // 备用弹层（仅在酒馆原生 Popup 不可用时）：原生 dialog.showModal，不支持时退回固定定位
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

    // 操作串行执行：设置写入（queue）在忙时排队，不丢；其他操作忙时给出可见提示
    let pending = 0, chain = Promise.resolve();
    function act(fn, okMsg = '', { queue = false } = {}) {
        if (pending && !queue) { ui.msg = '上一步还在处理，请稍后再点。'; refresh(); return Promise.resolve(); }
        const idle = pending === 0;
        pending++;
        ui.busy = true;
        const run = async () => {
            try {
                await fn();
                ui.msg = okMsg;
            } catch (err) {
                ui.msg = '出错了：' + (err?.message || String(err));
                if (!ui.open) ui.notice = ui.msg; // 面板未打开时在扩展设置里就地显示
                globalThis.console?.error?.('[如常]', err);
            } finally {
                pending--;
                ui.busy = pending > 0;
                if (!ui.destroyed) refresh();
            }
        };
        chain = idle ? run() : chain.then(run);
        return chain;
    }
    const S = () => state?.settings || {};
    const C = () => state?.cycle || {};
    const setS = patch => act(() => api.updateSettings(patch), '', { queue: true });
    const setC = patch => act(() => api.updateCycle(patch), '', { queue: true });

    // 提示词视图：只读宿主真实结果，失败返回 null
    function promptView(kind, mode) {
        try { return typeof api.getPromptView === 'function' ? api.getPromptView(kind, mode) || null : null; } catch (err) { report('读取提示词', err); return null; }
    }
    // 各项当前模式与写入方式；切换后重读宿主状态确认已写入
    const MODE_IO = {
        date: { read: st => st?.settings?.dateMode || 'notice', write: m => api.updateSettings({ dateMode: m }) },
        cycle: { read: st => st?.cycle?.mode ?? 'notice', write: m => api.updateCycle({ mode: m }) },
        anniversaries: { read: st => st?.settings?.anniversaries?.mode ?? 'notice', write: m => api.updateSettings({ anniversaries: { ...(S().anniversaries || {}), mode: m } }) },
    };
    function switchMode(kind, m, label) {
        return act(async () => {
            await MODE_IO[kind].write(m);
            const fresh = await api.getState();
            if (fresh && typeof fresh === 'object') state = fresh;
            if (MODE_IO[kind].read(fresh) !== m) throw new Error(`切换到“${label}”未写入，请重试`);
        }, `已切换为“${label}”`, { queue: true });
    }
    const customEmpty = (kind, mode) => mode === 'custom' && !promptView(kind, 'custom')?.template;
    const CUSTOM_EMPTY = '自定义模板未填写，本项暂不发送。';

    function openPanel(tab, where = 'popup') {
        ui.open = true;
        ui.where = where === 'inline' ? 'inline' : 'popup';
        if (ui.where === 'inline') ui.scrollTo = true;
        if (tab) ui.tab = tab;
        refresh();
    }
    function closePanel() {
        const inlineFocus = ui.where === 'inline' && !!q(drawer, 'rc-inline')?.contains?.(doc.activeElement);
        ui.open = false;
        ui.msg = '';
        ui.editing = null; ui.confirmDel = null; ui.smartAsk = false;
        ui.conn = null; ui.confirmConn = null; ui.modelDrafts = {}; // 关闭面板即丢弃未保存的密钥与模型草稿
        ui.anchor = null; ui.storyPick = null; ui.pregResult = null; // 收起小月历；试算结果不跨次保留
        refresh();
        // 内嵌面板收起后把焦点交还给抽屉按钮，不滚动页面
        if (inlineFocus) { try { q(drawer, 'rc-open-main')?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ } }
    }

    // ---------- 小组件 ----------
    function toggle(label, checked, onChange, hint) {
        return el('label', { class: 'rc-switch' },
            el('input', { type: 'checkbox', checked, onchange: e => onChange(!!e.target.checked) }),
            el('span', { class: 'rc-switch-track', 'aria-hidden': 'true' }),
            el('span', { class: 'rc-switch-text', text: label }),
            hint ? el('small', { class: 'rc-hint', text: hint }) : null);
    }
    function field(label, control, cls = '') {
        return el('label', { class: 'rc-field' + (cls ? ' ' + cls : '') }, el('span', { class: 'rc-field-label', text: label }), control);
    }
    // 可多选的小按钮：用 aria-pressed 表示选中
    function pressBtn(text, on, onClick, title) {
        const b = btn(text, onClick, on ? 'rc-on' : '', title);
        b.setAttribute('aria-pressed', String(!!on));
        return b;
    }
    function select(value, options, onChange, cls = '') {
        return el('select', { class: 'rc-input' + (cls ? ' ' + cls : ''), onchange: e => onChange(e.target.value) },
            (Array.isArray(options) ? options : Object.entries(options)).map(([v, t]) => {
                const o = el('option', { value: v, text: t });
                if (v === value) o.selected = true;
                return o;
            }));
    }
    const labeled = (n, label) => { n.setAttribute('aria-label', label); return n; };
    function btn(text, onClick, cls = '', title, disabled = false) {
        return el('button', { type: 'button', class: 'rc-btn ' + cls, text, title, 'aria-label': title, disabled, onclick: onClick });
    }
    // 入口按钮不挂直接监听，由 document 捕获阶段按 data-rc-act 委托处理：宿主克隆/替换节点或主题拦截冒泡时仍有效
    function actBtn(text, actName, tab, cls = '', title) {
        return el('button', { type: 'button', class: 'rc-btn ' + cls, text, title, 'aria-label': title, 'data-rc-act': actName, 'data-rc-tab': tab });
    }
    function fold(title, ...body) {
        const d = el('details', { class: 'rc-fold', open: ui.folds.has(title) }, el('summary', { text: title }), el('div', { class: 'rc-fold-body' }, body));
        // 刷新重建面板时保留展开状态
        d.addEventListener('toggle', () => { if (d.open) ui.folds.add(title); else ui.folds.delete(title); });
        return d;
    }
    // 模板按模式独立保存：留空即删除该模式的键（恢复默认），保留其他模式
    function withTemplate(templates, mode, text) {
        const next = { ...(templates && typeof templates === 'object' ? templates : {}) };
        if (text) next[mode] = text; else delete next[mode];
        return next;
    }
    // 查看和编辑当前所选模式的提示词；内容只在展开时渲染，草稿跨刷新保留
    function promptEditor(kind, mode, onSave) {
        const key = `prompt:${kind}`;
        // 自定义没有默认内容，默认展开；用户收起后尊重收起
        const open = ui.folds.has(key) || (mode === 'custom' && !ui.folds.has(key + ':closed'));
        const d = el('details', { class: 'rc-fold rc-prompt', open }, el('summary', { text: '查看和编辑提示词' }));
        d.addEventListener('toggle', () => {
            if (d.open === open) return;
            if (d.open) { ui.folds.add(key); ui.folds.delete(key + ':closed'); } else { ui.folds.delete(key); ui.folds.add(key + ':closed'); }
            refresh();
        });
        if (!open) return d;
        let view = null, err = '';
        try {
            if (typeof api.getPromptView !== 'function') err = '当前如常主程序未提供提示词查看。';
            else view = api.getPromptView(kind, mode) || null;
        } catch (e) { err = '读取提示词失败：' + errText(e); }
        const body = el('div', { class: 'rc-fold-body' });
        d.appendChild(body);
        if (!view) { body.appendChild(el('small', { class: 'rc-hint rc-warn', role: 'alert', text: err || '读取提示词失败。' })); return d; }
        const sending = mode !== 'player' && !!view.actual;
        const none = mode === 'player' ? '仅用户：本项不发送给角色。'
            : mode === 'custom' && !view.template ? CUSTOM_EMPTY : '现在没有可发送的剧情内容，本项暂不发送。';
        body.appendChild(el('div', { class: 'rc-sub', text: '实际发送' }));
        body.appendChild(el('div', { class: 'rc-pre rc-actual' + (sending ? '' : ' rc-none'), text: sending ? view.actual : none }));
        if (mode === 'player') return d;
        const dk = `${kind}:${mode}`;
        ui.drafts ??= {};
        const value = dk in ui.drafts ? ui.drafts[dk] : view.template;
        body.appendChild(el('div', { class: 'rc-sub', text: `模板（${MODE_LABELS[mode] || mode}）` }));
        body.appendChild(labeled(el('textarea', { class: 'rc-input', rows: '3', maxlength: '500', placeholder: '例如：{内容}。用一句话自然带过', value,
            oninput: e => { ui.drafts[dk] = e.target.value; } }), '提示词模板'));
        body.appendChild(el('small', { class: 'rc-hint', text: '{内容} 会自动换成当前剧情事实；没写时事实自动放在最前。留空保存即恢复默认。' }));
        body.appendChild(el('div', { class: 'rc-row rc-end' },
            btn('恢复默认', () => act(async () => { await onSave(''); delete ui.drafts[dk]; }, '已恢复默认'), 'rc-ghost'),
            btn('保存', () => act(async () => { await onSave(String(ui.drafts[dk] ?? value).trim()); delete ui.drafts[dk]; }, '已保存'), 'rc-primary')));
        if (view.example) {
            body.appendChild(el('div', { class: 'rc-example' },
                el('div', { class: 'rc-sub', text: '示例（虚构内容，不会发送）' }),
                el('div', { class: 'rc-pre rc-sample', text: view.example })));
        }
        return d;
    }
    function modeBlock(kind, mode, onSave, labels = MODE_LABELS) {
        return el('div', { class: 'rc-mode' },
            el('div', { class: 'rc-sub', text: '怎么告诉角色' }),
            el('div', { class: 'rc-seg', role: 'radiogroup', 'aria-label': '怎么告诉角色' },
                Object.entries(labels).map(([k, t]) => {
                    const b = btn(t, () => { if (k !== mode) switchMode(kind, k, t); }, k === mode ? 'rc-on' : '');
                    b.setAttribute('role', 'radio');
                    b.setAttribute('aria-checked', String(k === mode));
                    return b;
                })),
            el('small', { class: 'rc-hint', text: MODE_HINTS[mode] || '' }),
            customEmpty(kind, mode) ? el('small', { class: 'rc-hint rc-warn', role: 'alert', text: CUSTOM_EMPTY + '请填写模板并保存，或改选其他方式。' }) : null,
            mode === 'off' ? null : promptEditor(kind, mode, onSave));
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
    // 经期阶段的显示名（可自定义），用于“距下次经期”等说法
    const periodName = () => (typeof C().phaseNames?.period === 'string' && C().phaseNames.period.trim()) || DEFAULT_PHASES.period;
    const phaseText = info => info.phaseName || DEFAULT_PHASES[info.phase] || info.phase || '周期';
    // 细栏：经期显示第几天；其他阶段显示距下次经期天数，避免“D23”被看成日期
    function cycleChipText(info) {
        const name = phaseText(info);
        if (info.phase === 'period' && Number.isFinite(info.day)) return `${name} · 第${info.day}天`;
        if (Number.isFinite(info.daysUntilNextPeriod)) return `${name} · 距下次${periodName()}约${info.daysUntilNextPeriod}天`;
        return name;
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
                ? actBtn(`${shortDate(state.storyDate)} ${weekday(state.storyDate)}`, 'popup', 'calendar', 'rc-chip', '剧情日历')
                : actBtn('设定剧情日', 'popup', 'calendar', 'rc-chip rc-dim', '设定剧情日'));
        }
        const info = state?.cycleInfo;
        if (s.cycleEnabled !== false && info) {
            const p = info.pregnancy;
            const text = p ? `孕${p.weeks}周${p.days ? '+' + p.days : ''}` : cycleChipText(info);
            chips.push(actBtn(text, 'popup', 'cycle', 'rc-chip rc-cycle' + (info.phase === 'period' ? ' rc-period' : ''), '周期'));
        }
        const ne = s.remindersEnabled !== false ? nextEvent() : null;
        if (ne) chips.push(actBtn(ne.in === 0 ? `今天 ${ne.label}` : `${ne.title || ne.label} ${ne.in}天`, 'popup', 'calendar', 'rc-chip rc-event', '纪念日'));
        if (!chips.length) chips.push(actBtn('如常', 'popup', null, 'rc-chip', '打开如常'));
        const node = el('div', { class: 'rc-root rc-bar', role: 'toolbar', 'aria-label': '如常' },
            el('div', { class: 'rc-bar-chips' }, chips),
            actBtn('⋯', 'popup', null, 'rc-icon', '打开如常'),
            actBtn('×', 'hide-bar', null, 'rc-icon', '隐藏细栏'));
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
    // 剧情今天的来源与“交还自动”：只有手动校准时交还自动才有意义；旧宿主未提供来源时保持原样
    function dateSourceRow(story) {
        const src = state?.dateSource;
        const known = Object.hasOwn(DATE_SOURCE_LABELS, src);
        const canReturn = known ? src === 'manual' : !!story;
        const hint = !known ? (story ? '会随剧情自动推进；手动改动即为校准。' : '未设定时会从剧情中自动识别。')
            : src === 'manual' ? '已按你的校准为准，之后仍随剧情推进。'
                : src === 'none' ? '剧情里还没有可识别的日期，可手动校准。' : '会随剧情自动推进；手动改动即为校准。';
        return el('div', { class: 'rc-date-src' },
            known ? el('div', { class: 'rc-row rc-center' },
                el('span', { class: 'rc-field-label', text: '来源' }),
                el('span', { class: 'rc-tag rc-src-' + src, role: 'status', text: DATE_SOURCE_LABELS[src] })) : null,
            el('small', { class: 'rc-hint', text: hint }),
            canReturn ? btn('交还自动', () => act(() => api.setStoryDate(null), '已改回自动'), 'rc-link') : null);
    }
    function renderCalendar() {
        const s = S();
        const story = state?.storyDate || null;
        const out = [];
        if (s.timeEnabled !== false) {
            const sp = ui.storyPick;
            const head = el('button', { type: 'button', class: 'rc-datefield' + (sp ? ' rc-on' : ''), 'aria-expanded': String(!!sp), 'aria-label': '剧情今天',
                onclick: () => { ui.storyPick = sp ? null : calAt(story); refresh(); } },
                el('span', { class: 'rc-field-label', text: story ? `剧情今天 ${story} ${weekday(story)}` : '剧情今天（未设定，自动识别）' }),
                el('span', { class: 'rc-datefield-icon', 'aria-hidden': 'true', text: sp ? '▴' : '▾' }));
            const pickStory = d => act(async () => { if (d !== story) await api.setStoryDate(d); ui.storyPick = null; }, '已校准');
            out.push(el('div', { class: 'rc-card' },
                el('div', { class: 'rc-row rc-center rc-story-row' },
                    head,
                    story ? btn('−1', () => act(() => api.setStoryDate(addDays(story, -1))), 'rc-ghost', '前一天') : null,
                    story ? btn('+1', () => act(() => api.setStoryDate(addDays(story, 1))), 'rc-ghost', '后一天') : null),
                sp ? el('div', { class: 'rc-pick rc-story-pick' }, miniCal(sp, {
                    pre: story, today: story, onPick: pickStory,
                    hint: ym => !ym ? '剧情里还没有日期，请先填写四位年份，再点日期。'
                        : story ? `当前 ${shortDate(story)}，点其他日期即可校准。` : '点日期即设为剧情今天。',
                    actions: [btn('收起', () => { ui.storyPick = null; refresh(); }, 'rc-ghost')],
                })) : null,
                dateSourceRow(story)));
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
                modeBlock('anniversaries', ann.mode || 'notice',
                    t => api.updateSettings({ anniversaries: { ...ann, templates: withTemplate(ann.templates, ann.mode || 'notice', t) } }))));
            out.push(list);
        }
        if (!out.length) out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint', text: '剧情日与纪念日都已关闭，可在“设置”打开。' })));
        return out;
    }

    // ---------- 主题内小月历（剧情今天、引导、上次经期共用；不调用系统日期框） ----------
    // 定位：已有日期所在月 > 剧情年份 1 月 > 空年份（待手填）。只用于显示，不写入，不读现实日期。
    function calAt(date) {
        const base = toDays(date) != null ? date : (defaultStoryYear(state) ? `${defaultStoryYear(state)}-01` : '');
        return { year: base.slice(0, 4), month: base ? +base.slice(5, 7) : 1 };
    }
    // cal={year,month} 由调用方保存在 ui 上；pre=预选日；today=剧情今天高亮；点日调用 onPick(d)；redraw 用于局部重绘
    function miniCal(cal, { pre, today, onPick, hint, actions, redraw = refresh }) {
        const validYear = /^\d{4}$/.test(cal.year);
        const ym = validYear ? `${cal.year}-${String(cal.month).padStart(2, '0')}` : null;
        const go = n => {
            if (!/^\d{4}$/.test(cal.year)) { redraw(); return; } // 年份尚未填完整
            const v = shiftMonth(`${cal.year}-${String(cal.month).padStart(2, '0')}`, n);
            cal.year = v.slice(0, 4); cal.month = +v.slice(5, 7); redraw(); };
        const nav = el('div', { class: 'rc-row rc-center rc-mc-nav' },
            btn('‹', () => go(-1), 'rc-icon', '上个月'),
            el('input', { class: 'rc-input rc-year', type: 'text', inputmode: 'numeric', maxlength: '4', 'aria-label': '年份', placeholder: '年份', value: cal.year,
                oninput: e => { cal.year = e.target.value.replace(/\D/g, '').slice(0, 4); },
                onchange: () => redraw() }),
            labeled(select(String(cal.month), Array.from({ length: 12 }, (_, i) => [String(i + 1), `${i + 1}月`]), v => { cal.month = +v; redraw(); }, 'rc-month'), '月'),
            btn('›', () => go(1), 'rc-icon', '下个月'));
        const grid = ym ? el('div', { class: 'rc-grid rc-mc-grid', role: 'grid', 'aria-label': `${cal.year}年${cal.month}月` },
            ['一', '二', '三', '四', '五', '六', '日'].map(w => el('span', { class: 'rc-wd', text: w })),
            monthGrid(ym).map(d => {
                if (!d) return el('span', { class: 'rc-cell rc-blank' });
                const cls = ['rc-cell'];
                if (d === today) cls.push('rc-today');
                if (d === pre) cls.push('rc-sel');
                return el('button', { type: 'button', class: cls.join(' '), 'aria-label': d, 'aria-pressed': String(d === pre), onclick: () => onPick(d) }, String(+d.slice(8)));
            })) : null;
        return el('div', { class: 'rc-minical' },
            nav, grid,
            el('small', { class: 'rc-hint rc-anchor-hint', text: hint(ym) }),
            el('div', { class: 'rc-row rc-end' }, actions));
    }

    // ---------- 周期页 ----------
    // 上次经期开始：点字段原地展开主题内小月历，不调用系统日期框。
    // 已存日期优先；未存时预选剧情今天；只有剧情年份时定位到该年；都没有则手填年份。展开不写入，点日或“使用剧情今天”才保存。
    function anchorPicker(c) {
        const saved = toDays(c.anchorDate) != null ? c.anchorDate : null;
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        const pre = saved || story; // 预选日（仅显示）
        const a = ui.anchor;
        const openPicker = () => { ui.anchor = calAt(pre); refresh(); };
        const closePicker = () => { ui.anchor = null; refresh(); };
        const save = d => act(async () => { if (d !== saved) await api.updateCycle({ anchorDate: d }); ui.anchor = null; }, '已保存');
        const head = el('button', { type: 'button', class: 'rc-datefield' + (a ? ' rc-on' : ''), 'aria-expanded': String(!!a), 'aria-label': '上次经期开始', onclick: () => (a ? closePicker() : openPicker()) },
            el('span', { class: 'rc-field-label', text: '上次经期开始' + (saved ? `：${saved}` : '（未填，自动推算）') }),
            el('span', { class: 'rc-datefield-icon', 'aria-hidden': 'true', text: a ? '▴' : '▾' }));
        if (!a) return el('div', { class: 'rc-anchor' }, head);
        const hint = ym => {
            if (!ym) return '剧情里还没有日期，请先填写四位年份。';
            if (saved) return `已记 ${saved}，点其他日期即可修改。`;
            if (story) return `已预选剧情今天 ${shortDate(story)}，尚未保存；点日期或“使用剧情今天”保存。`;
            return '点日期即可保存。';
        };
        return el('div', { class: 'rc-anchor rc-open' }, head,
            miniCal(a, { pre, today: story, onPick: save, hint, actions: [
                saved ? btn('清除，改回自动', () => act(async () => { await api.updateCycle({ anchorDate: null }); ui.anchor = null; }, '已清除，改为自动推算'), 'rc-link') : null,
                btn('收起', closePicker, 'rc-ghost'),
                story ? btn('使用剧情今天', () => save(story), 'rc-primary') : null,
            ] }));
    }
    // 浴血奋战：经期插入式情节偏好。只改经期时给角色的提示，不开启怀孕；周期“仅用户”时不发送
    function periodPrefBlock(c) {
        const v = Object.hasOwn(PERIOD_PREF_LABELS, c.periodPreference) ? c.periodPreference : 'unspecified';
        const player = (c.mode || 'notice') === 'player';
        return el('div', { class: 'rc-period-pref' },
            field('浴血奋战', select(v, PERIOD_PREF_LABELS, x => setC({ periodPreference: x }), 'rc-period-pref-input')),
            el('small', { class: 'rc-hint', text: '经期插入式情节偏好：只影响经期时告诉角色的偏好，不会开启怀孕。' }),
            player && v !== 'unspecified' ? el('small', { class: 'rc-hint', text: '周期选了“仅用户”，这项偏好不会发送。' }) : null);
    }
    // 怀孕判定方式：按阶段（四阶段概率可改）或固定概率。旧数据缺 mode 视为固定，原概率（含 0）不变
    const pct1 = p => Math.round(Math.min(1, Math.max(0, Number(p) || 0)) * 1000) / 10;
    function pregModeBlock(preg, setPreg, pProb) {
        const mode = preg.mode === 'phase' ? 'phase' : 'fixed';
        const c = C();
        const seg = el('div', { class: 'rc-seg', role: 'radiogroup', 'aria-label': '判定方式' },
            Object.entries(PREG_MODE_LABELS).map(([k, t]) => {
                const b = btn(t, () => { if (k !== mode) setPreg({ mode: k }); }, k === mode ? 'rc-on' : '');
                b.setAttribute('role', 'radio');
                b.setAttribute('aria-checked', String(k === mode));
                return b;
            }));
        let chance = null;
        try { chance = pregnancyChance({ ...c, pregnancy: { ...preg, probability: pProb } }, state?.storyDate ?? null); } catch (err) { report('计算模拟概率', err); }
        const phaseName = k => (typeof c.phaseNames?.[k] === 'string' && c.phaseNames[k].trim()) || DEFAULT_PHASES[k];
        const now = !chance || chance.probability == null
            ? (mode === 'phase' ? '当前模拟概率：缺少剧情日期，无法按阶段计算。' : '')
            : `当前模拟概率：${pct1(chance.probability)}%${mode === 'phase' && chance.phase ? `（${phaseName(chance.phase)}）` : ''}`;
        const out = [el('div', { class: 'rc-sub', text: '判定方式' }), seg];
        if (mode === 'fixed') {
            out.push(field('怀孕概率%', el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', value: toPct(pProb), onchange: e => setPreg({ probability: fromPct(e.target.value) }) }), 'rc-preg-prob'));
        } else {
            const saved = preg.phaseProbabilities && typeof preg.phaseProbabilities === 'object' ? preg.phaseProbabilities : {};
            const valueOf = k => (typeof saved[k] === 'number' && Number.isFinite(saved[k]) ? saved[k] : DEFAULT_PHASE_PROBABILITIES[k]);
            const custom = PREG_PHASES.some(k => typeof saved[k] === 'number' && Number.isFinite(saved[k]));
            const setPhase = (k, v) => {
                const n = Number(v);
                const p = Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 10) / 1000 : valueOf(k);
                setPreg({ phaseProbabilities: { ...saved, [k]: p } });
            };
            const reset = () => {
                const rest = { ...saved };
                for (const k of PREG_PHASES) delete rest[k];
                setPreg({ phaseProbabilities: rest });
            };
            out.push(el('div', { class: 'rc-preg-phases' }, PREG_PHASES.map(k =>
                field(`${phaseName(k)}%`, el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', step: '0.1', inputmode: 'decimal', 'aria-label': `${phaseName(k)}概率`, value: pct1(valueOf(k)),
                    onchange: e => setPhase(k, e.target.value) }), 'rc-preg-prob'))));
            out.push(el('div', { class: 'rc-row rc-center' },
                el('small', { class: 'rc-hint rc-grow', text: `默认：${PREG_PHASES.map(k => `${phaseName(k)} ${pct1(DEFAULT_PHASE_PROBABILITIES[k])}%`).join('、')}` }),
                btn('恢复默认', reset, 'rc-ghost', '恢复默认阶段概率', !custom)));
        }
        if (now) out.push(el('small', { class: 'rc-hint rc-preg-now', role: 'status', text: now }));
        out.push(el('small', { class: 'rc-hint', text: '概率只是剧情参数，不是医学数值。' }));
        return el('div', { class: 'rc-preg-mode' }, out);
    }
    function renderCycle() {
        const s = S(), c = C(), info = state?.cycleInfo;
        if (s.cycleEnabled === false) {
            return [el('div', { class: 'rc-card' },
                el('small', { class: 'rc-hint', text: '周期未开启。' }),
                toggle('开启周期', false, v => setS({ cycleEnabled: v })))];
        }
        const out = [];
        if (info) {
            const names = reactionNames(info.reactions);
            const p = info.pregnancy;
            const pn = periodName();
            const detail = p ? [`预产期 ${p.dueDate}`] : [
                info.periodStart && Number.isFinite(info.day) ? `本次${pn}从 ${info.periodStart} 开始，今天是那天起第 ${info.day} 天（本周期共 ${info.length} 天）` : null,
                info.nextPeriodDate ? `下次${pn}预计 ${info.nextPeriodDate}${Number.isFinite(info.daysUntilNextPeriod) ? `（约${info.daysUntilNextPeriod}天后）` : ''}` : null,
                info.ovulationDate && c.ovulationEnabled ? `排卵 ${shortDate(info.ovulationDate)}` : null,
            ].filter(Boolean);
            out.push(el('div', { class: 'rc-card rc-sum' },
                el('div', { class: 'rc-big', text: p ? `孕 ${p.weeks} 周 ${p.days || 0} 天` : phaseText(info) }),
                detail.map(t => el('small', { class: 'rc-hint rc-cycle-detail', text: t })),
                info.description ? el('p', { class: 'rc-desc', text: info.description }) : null,
                names.length ? el('div', { class: 'rc-tags' }, names.map(n => el('span', { class: 'rc-tag', text: n }))) : null));
        } else {
            out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint', text: '有剧情日后即可推算。' })));
        }
        if (customEmpty('cycle', c.mode || 'notice')) {
            out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint rc-warn', role: 'alert',
                text: '周期选了“自定义”但模板未填写，暂不发送给角色。请在“高级”里填写并保存，或改选“仅告知”。' })));
        }
        out.push(el('div', { class: 'rc-card' },
            anchorPicker(c),
            el('div', { class: 'rc-row' },
                field('周期(天)', el('input', { class: 'rc-input', type: 'number', min: '14', max: '90', inputmode: 'numeric', value: c.length ?? 28, onchange: e => setC({ length: clampNum(e.target.value, 14, 90, 28) }) })),
                field('经期(天)', el('input', { class: 'rc-input', type: 'number', min: '1', max: '14', inputmode: 'numeric', value: c.periodLength ?? 5, onchange: e => setC({ periodLength: clampNum(e.target.value, 1, 14, 5) }) })))));

        const phaseKeys = [...new Set([...Object.keys(DEFAULT_PHASES), ...Object.keys(c.phaseNames || {}), ...Object.keys(c.phaseDescriptions || {}), info?.phase].filter(Boolean))];
        const reactions = Array.isArray(c.reactions) ? c.reactions : [];
        const saveReactions = list => setC({ reactions: list });
        const phaseLabel = k => (typeof c.phaseNames?.[k] === 'string' && c.phaseNames[k].trim()) || DEFAULT_PHASES[k] || k;
        // 阶段描述：非空自定义原样显示；缺失或空白时填入真实默认描述，可直接改
        const phaseDesc = k => {
            const v = c.phaseDescriptions?.[k];
            return typeof v === 'string' && v.trim() ? v : (DEFAULT_DESCRIPTIONS?.[k] || '');
        };
        // r.phases 缺省为全部阶段；选空即回到全部；保留已有的多选与未知阶段键
        const setPhases = (i, list) => saveReactions(reactions.map((x, j) => {
            if (j !== i) return x;
            const { phases, ...rest } = x || {};
            return list && list.length ? { ...rest, phases: list } : rest;
        }));
        const reactionRow = (r, i) => {
            const all = !Array.isArray(r?.phases);
            const cur = all ? [] : r.phases;
            const keys = [...new Set([...phaseKeys, ...cur])];
            const flip = k => setPhases(i, cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k]);
            return el('div', { class: 'rc-react' },
                el('div', { class: 'rc-phase' },
                    el('input', { class: 'rc-input rc-grow', type: 'text', maxlength: '20', 'aria-label': '反应', value: r?.name || '', onchange: e => saveReactions(reactions.map((x, j) => j === i ? { ...x, name: e.target.value.trim() } : x)) }),
                    el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', 'aria-label': '概率', value: toPct(r?.probability), onchange: e => saveReactions(reactions.map((x, j) => j === i ? { ...x, probability: fromPct(e.target.value) } : x)) }),
                    btn('×', () => saveReactions(reactions.filter((_, j) => j !== i)), 'rc-icon', '删除反应')),
                el('div', { class: 'rc-seg rc-react-phases', role: 'group', 'aria-label': '所属阶段' },
                    pressBtn('全部阶段', all, () => setPhases(i, null), '全部阶段'),
                    keys.map(k => pressBtn(phaseLabel(k), cur.includes(k), () => flip(k), phaseLabel(k)))));
        };
        out.push(fold('高级',
            field('规律性', select(c.regularity || 'regular', REGULARITY_LABELS, v => setC({ regularity: v }))),
            toggle('显示排卵日', !!c.ovulationEnabled, v => setC({ ovulationEnabled: v })),
            modeBlock('cycle', c.mode || 'notice',
                t => api.updateCycle({ templates: withTemplate(c.templates, c.mode || 'notice', t) })),
            periodPrefBlock(c),
            el('div', { class: 'rc-sub', text: '阶段名称与描述' }),
            phaseKeys.map(k => el('div', { class: 'rc-phase rc-phase-edit' },
                el('input', { class: 'rc-input', type: 'text', maxlength: '12', 'aria-label': '阶段名称', placeholder: DEFAULT_PHASES[k] || k, value: c.phaseNames?.[k] || '', onchange: e => setC({ phaseNames: { ...(c.phaseNames || {}), [k]: e.target.value.trim() } }) }),
                el('textarea', { class: 'rc-input rc-desc-input', rows: '2', maxlength: '160', 'aria-label': '阶段描述', placeholder: '描述（可空，留空用默认）', value: phaseDesc(k), onchange: e => setC({ phaseDescriptions: { ...(c.phaseDescriptions || {}), [k]: e.target.value.trim() } }) }))),
            el('div', { class: 'rc-sub', text: '可能的反应（可选）· 概率%' }),
            el('small', { class: 'rc-hint', text: '给周期加随机小状态：每个周期按概率抽一次，抽中时显示在上方，并按上面“怎么告诉角色”发送。可选全部阶段或单独阶段，例如“腹痛 60% · 经期”“嘴馋 40% · 黄体期”。' }),
            reactions.map(reactionRow),
            btn('＋ 反应', () => saveReactions([...reactions, { name: '新反应', probability: 0.3 }]), 'rc-ghost')));

        const preg = c.pregnancy || { enabled: false, probability: DEFAULT_PREG_P, conceivedDate: null };
        const pProb = pregProb(preg);
        const pr = ui.pregResult;
        const setPreg = patch => { ui.pregResult = null; setC({ pregnancy: { ...preg, probability: pProb, ...patch } }); };
        let prText = '';
        if (pr) {
            prText = pr.eligible
                ? `试算结果：${pr.conceived ? '这次会怀上' : '这次不会怀上'}（仅试算，剧情没有变化）`
                : `无法试算（${PREG_REASONS[pr.reason] || pr.reason || '条件不足'}）`;
        }
        out.push(fold('怀孕',
            el('small', { class: 'rc-hint', text: '开启后，新发的剧情里出现明确已发生的相关情节时，会按概率自动判定一次，无需再点；写得隐晦时可能识别不到。同一剧情日结果固定。' }),
            toggle('允许怀孕情节', !!preg.enabled, v => setPreg({ enabled: v })),
            preg.enabled ? [
                pregModeBlock(preg, setPreg, pProb),
                preg.conceivedDate
                    ? el('div', { class: 'rc-row rc-center' },
                        el('span', { class: 'rc-grow', text: `受孕 ${preg.conceivedDate}${info?.pregnancy ? ` · 预产期 ${info.pregnancy.dueDate}` : ''}` }),
                        btn('重置', () => act(async () => { await api.updateCycle({ pregnancy: { ...preg, conceivedDate: null } }); ui.pregResult = null; }, '已重置'), 'rc-danger'))
                    : [
                        el('small', { class: 'rc-hint', text: '已开启：等待剧情中的相关情节自动判定。' }),
                        el('div', { class: 'rc-row rc-center' },
                            btn('试算一下', () => act(async () => { ui.pregResult = await api.tryPregnancy(); }), 'rc-ghost'),
                            el('small', { class: 'rc-hint', text: '仅试算，不会改变剧情' })),
                        prText ? el('small', { class: 'rc-hint rc-preg-result', role: 'status', text: prText }) : null,
                    ],
            ] : null));
        return out;
    }

    // ---------- 设置页 ----------
    // 智能识别目标：酒馆当前模型、已保存连接、独立 API。选中项不存在时只提示，不悄悄改用主连接。
    function smartParts(s) {
        let listErr = '';
        const list = (fn, where) => {
            try { const v = fn(); return Array.isArray(v) ? v.filter(x => x && x.id) : []; } catch (err) { listErr = report(where, err); return []; }
        };
        const manage = ['listCustomConnections', 'saveCustomConnection', 'deleteCustomConnection'].every(k => typeof api[k] === 'function');
        const conns = typeof api.getConnections === 'function' ? list(() => api.getConnections(), '读取连接') : [];
        const customs = manage ? list(() => api.listCustomConnections(), '读取独立 API') : [];
        const customById = new Map(customs.map(x => [x.id, x]));
        const opts = [['', '酒馆当前模型']];
        const seen = new Set(['']);
        const add = (id, name) => { if (!seen.has(id)) { seen.add(id); opts.push([id, name]); } };
        for (const c of conns) add(c.id, customById.has(c.id) ? `${customById.get(c.id).name || c.name || c.id}（独立 API）` : String(c.name || c.id));
        for (const c of customs) add(c.id, `${c.name || c.id}（独立 API）`);
        const sel = String(s.smartProfileId || '');
        const missing = !seen.has(sel);
        if (missing) opts.push([sel, '原连接已不存在']);
        const cur = customById.get(sel);
        let blocked = '';
        if (missing) blocked = '原选连接已不存在，请重新选择。不会自动改用酒馆主连接。';
        else if (cur && !cur.hasKey) blocked = `独立 API「${cur.name}」还没有密钥，请先编辑填写。`;
        const chosen = smartModelOf(s, sel);
        const target = sel === '' ? `酒馆当前模型${chosen ? `（模型 ${chosen}）` : ''}`
            : cur ? `独立 API「${cur.name}」（模型 ${chosen || cur.model}，地址 ${hostOf(cur.url)}）`
                : `已保存的连接「${new Map(opts).get(sel)}」${chosen ? `（模型 ${chosen}）` : ''}`;
        return { opts, sel, blocked, target, customs, manage, listErr, cur, chosen };
    }
    // 每个连接各自记住的识别模型；空值表示沿用连接自己的模型
    function smartModelOf(s, id) {
        const v = s?.smartModels && typeof s.smartModels === 'object' ? s.smartModels[id] : '';
        return typeof v === 'string' ? v.trim() : '';
    }
    function saveSmartModel(id, model) {
        ui.smartAsk = false;
        return act(() => api.updateSettings({ smartModels: nextModels(id, model) }), '', { queue: true });
    }
    // 获取模型列表：结果按连接 id 存放，只显示当前所选连接的结果；旧请求晚到不会覆盖新请求
    let modelSeq = 0;
    function fetchModels(id) {
        if (typeof api.listModels !== 'function') return;
        const req = ++modelSeq;
        ui.models ??= {};
        ui.models[id] = { status: 'loading', models: [], partial: false, error: '', req };
        refresh();
        Promise.resolve().then(() => api.listModels(id)).then(res => {
            if (ui.destroyed || ui.models?.[id]?.req !== req) return;
            const list = Array.isArray(res?.models) ? [...new Set(res.models.filter(m => typeof m === 'string' && m.trim()).map(m => m.trim()))] : [];
            ui.models[id] = { status: 'ok', models: list, partial: res?.partial === true, error: '', req };
        }, err => {
            if (ui.destroyed || ui.models?.[id]?.req !== req) return;
            globalThis.console?.warn?.('[如常] 获取模型失败', err);
            ui.models[id] = { status: 'error', models: [], partial: false, error: errText(err), req };
        }).finally(() => { if (!ui.destroyed && ui.models?.[id]?.req === req) refresh(); });
    }
    function modelBlock(smart, s) {
        const id = smart.sel;
        const saved = smartModelOf(s, id);
        ui.modelDrafts ??= {};
        const draft = Object.hasOwn(ui.modelDrafts, id) ? ui.modelDrafts[id] : saved;
        const info = ui.models?.[id] || null;
        const fallback = id === '' ? '酒馆当前模型' : smart.cur ? `连接默认（${smart.cur.model}）` : '该连接自己的模型';
        const canList = typeof api.listModels === 'function';
        const input = el('input', { class: 'rc-input rc-grow rc-model-input', type: 'text', maxlength: '200', autocomplete: 'off', spellcheck: 'false', 'aria-label': '识别模型',
            placeholder: `留空沿用${fallback}`, value: draft,
            oninput: e => { ui.modelDrafts[id] = e.target.value; },
            onchange: e => { const v = e.target.value; ui.smartAsk = false; act(async () => { await api.updateSettings({ smartModels: nextModels(id, v) }); delete ui.modelDrafts[id]; }, '', { queue: true }); } });
        let status = null;
        if (info?.status === 'loading') status = el('small', { class: 'rc-hint', role: 'status', text: '正在获取模型列表…' });
        else if (info?.status === 'error') status = el('small', { class: 'rc-hint rc-warn', role: 'alert', text: `获取模型失败：${info.error}。可以直接手填模型名。` });
        else if (info?.status === 'ok' && !info.models.length) status = el('small', { class: 'rc-hint', role: 'status', text: '这个连接没有列出模型，可以直接手填。' });
        else if (info?.status === 'ok' && info.partial) status = el('small', { class: 'rc-hint', role: 'status', text: '这个连接只能列出部分模型，没列出的可以手填。' });
        let list = null;
        if (info?.status === 'ok' && info.models.length) {
            const opts = [['', `沿用${fallback}`], ...info.models.map(m => [m, m])];
            if (saved && !info.models.includes(saved)) opts.push([saved, `${saved}（手填）`]);
            list = labeled(select(saved, opts, v => { delete ui.modelDrafts[id]; saveSmartModel(id, v); }, 'rc-model-select'), '从列表选择模型');
        }
        return el('div', { class: 'rc-field rc-smart-model' },
            el('span', { class: 'rc-field-label', text: '识别模型' }),
            el('div', { class: 'rc-row rc-center' }, input,
                canList ? btn(info?.status === 'loading' ? '获取中…' : '获取模型', () => fetchModels(id), 'rc-ghost', '获取该连接支持的模型', info?.status === 'loading') : null),
            list, status,
            el('small', { class: 'rc-hint', text: '只用于智能识别，不会更改酒馆主连接的模型。' }));
    }
    function nextModels(id, model) {
        const next = { ...(S().smartModels && typeof S().smartModels === 'object' ? S().smartModels : {}) };
        const v = String(model ?? '').trim().slice(0, 200);
        if (v) next[id] = v; else delete next[id];
        return next;
    }
    function connEditor(d, old) {
        const input = (label, key, attrs) => field(label, el('input', { class: 'rc-input', type: 'text', autocomplete: 'off', spellcheck: 'false', value: d[key] || '', oninput: e => { d[key] = e.target.value; }, ...attrs }));
        return el('div', { class: 'rc-card rc-edit' },
            input('名称', 'name', { maxlength: '40', placeholder: '例如：识别专用' }),
            input('地址', 'url', { inputmode: 'url', placeholder: 'https://api.example.com/v1' }),
            input('模型', 'model', { maxlength: '120', placeholder: '例如：gpt-4o-mini' }),
            el('div', { class: 'rc-field' },
                el('span', { class: 'rc-field-label', text: '密钥' }),
                el('div', { class: 'rc-row rc-center' },
                    el('input', { class: 'rc-input rc-grow', type: d.show ? 'text' : 'password', autocomplete: 'new-password', spellcheck: 'false', 'aria-label': '密钥', value: d.key || '',
                        placeholder: old?.hasKey ? '留空沿用已存密钥；换地址须重填' : '填写密钥',
                        oninput: e => { d.key = e.target.value; } }),
                    btn(d.show ? '隐藏' : '显示', () => { d.show = !d.show; refresh(); }, 'rc-ghost', d.show ? '隐藏密钥' : '显示密钥'))),
            toggle('记住密钥', d.rememberKey !== false, v => { d.rememberKey = v; refresh(); },
                d.rememberKey !== false ? '密钥存在本浏览器，同一网站的其他脚本可以读取。' : '密钥只留在本页，刷新后需重填。'),
            el('div', { class: 'rc-row rc-end' },
                btn('取消', () => { ui.conn = null; refresh(); }, 'rc-ghost'),
                btn('保存', () => {
                    const name = String(d.name || '').trim(), url = String(d.url || '').trim(), model = String(d.model || '').trim();
                    if (!name || !url || !model) { ui.msg = '请填写名称、地址和模型'; refresh(); return; }
                    const payload = { name, url, model, rememberKey: d.rememberKey !== false };
                    if (d.id) payload.id = d.id;
                    const key = String(d.key || '').trim();
                    if (key) payload.key = key; // 空密钥不传：同地址由主程序沿用，换地址由主程序拒绝
                    act(async () => { await api.saveCustomConnection(payload); ui.conn = null; }, '已保存');
                }, 'rc-primary')));
    }
    function customManager(smart) {
        const items = smart.customs.map(c => {
            if (ui.conn?.id === c.id) return connEditor(ui.conn, c);
            const keyText = c.hasKey ? '已存密钥' : (c.rememberKey === false ? '未填密钥（不记住，刷新后需重填）' : '未填密钥');
            return el('div', { class: 'rc-item' },
                el('div', { class: 'rc-grow' },
                    el('div', { class: 'rc-item-title' }, el('span', { text: c.name || c.id }),
                        smart.sel === c.id ? el('span', { class: 'rc-tag', text: '使用中' }) : null),
                    el('small', { class: 'rc-hint', text: [c.model, hostOf(c.url), keyText].filter(Boolean).join(' · ') })),
                smart.sel !== c.id ? btn('选用', () => { ui.smartAsk = false; setS({ smartProfileId: c.id }); }, 'rc-ghost') : null,
                btn('改', () => { ui.conn = { id: c.id, name: c.name || '', url: c.url || '', model: c.model || '', key: '', rememberKey: c.rememberKey !== false, show: false }; ui.confirmConn = null; refresh(); }, 'rc-ghost', '编辑'),
                ui.confirmConn === c.id
                    ? btn('确认删', () => act(async () => { await api.deleteCustomConnection(c.id); ui.confirmConn = null; ui.smartAsk = false; }, '已删除'), 'rc-danger')
                    : btn('删', () => { ui.confirmConn = c.id; refresh(); }, 'rc-ghost', '删除'));
        });
        return fold('独立 API（OpenAI 兼容）',
            el('small', { class: 'rc-hint', text: '直接从浏览器请求，不经过酒馆主连接。' }),
            items,
            ui.conn && !ui.conn.id ? connEditor(ui.conn, null) : null,
            !ui.conn ? btn('＋ 添加', () => { ui.conn = { name: '', url: '', model: '', key: '', rememberKey: true, show: false }; refresh(); }, 'rc-ghost') : null);
    }
    // 注入预览：逐项显示宿主真实的实际发送内容；未注入时给出原因
    function injectPreview() {
        const s = S(), c = C(), ann = s.anniversaries || {};
        if (s.enabled === false) return el('small', { class: 'rc-hint', text: '如常已停用，不写入。' });
        if (s.injectEnabled === false) return el('small', { class: 'rc-hint', text: '写入提示词已关闭，不写入。' });
        const preview = String(state?.preview || '');
        const noDate = toDays(state?.storyDate) == null;
        const rows = [
            ['date', '剧情日', dateModeOf(s),
                s.timeEnabled === false ? '剧情日已关闭' : null, '无剧情日期'],
            ['cycle', '周期', c.mode ?? 'notice',
                s.cycleEnabled === false || c.enabled === false ? '周期已关闭' : null, '暂无可发送内容'],
            ['anniversaries', '纪念日', ann.mode ?? 'notice',
                s.calendarEnabled === false ? '纪念日已关闭' : ann.enabled !== true ? '纪念日提醒已关闭' : null, '今天没有纪念日或里程碑'],
        ];
        const check = state?.requestCheck && typeof state.requestCheck === 'object' ? state.requestCheck : null;
        const list = el('div', { class: 'rc-inject' }, rows.map(([kind, label, mode, off, empty]) => {
            const view = off ? null : promptView(kind, mode);
            let reason = off;
            if (!reason && mode === 'off') reason = '已关闭，不告诉角色日期';
            if (!reason && mode === 'player') reason = '仅用户，不发送';
            if (!reason && noDate) reason = '无剧情日期';
            if (!reason && mode === 'custom' && !view?.template) reason = '自定义模板未填写';
            const actual = reason ? '' : String(view?.actual || '');
            let text = reason || (actual ? actual : empty);
            if (actual && !preview.includes(actual)) text = actual + '（未出现在本次写入中，请重新打开面板）';
            const last = check ? CHECK_LABELS[check[kind]] || CHECK_LABELS.unknown : null;
            return el('div', { class: 'rc-inject-row' + (actual ? '' : ' rc-inject-off'), 'data-kind': kind },
                el('span', { class: 'rc-inject-k', text: label }),
                el('span', { class: 'rc-inject-v', text: actual ? `准备写入：${text}` : `不写入：${text}` }),
                last ? el('span', { class: 'rc-inject-check rc-check-' + (CHECK_LABELS[check[kind]] ? check[kind] : 'unknown'), text: `上次组装：${last}` }) : null);
        }));
        return el('div', { class: 'rc-inject-wrap' }, list,
            el('small', { class: 'rc-hint rc-inject-note', text: check ? '“上次组装”只表示酒馆组装请求时是否包含，不代表角色已读。' : '上次组装：尚未核对。' }));
    }
    function renderSettings() {
        const s = S();
        const out = [];
        const up = updateHint();
        if (up) out.push(fillUpdate(settingsUpdateCard(), up));
        out.push(el('div', { class: 'rc-card' },
            toggle('启用如常', s.enabled !== false, v => setS({ enabled: v })),
            el('div', { class: 'rc-toggles' }, MODULES.map(([k, t]) => toggle(t, s[k] !== false, v => setS({ [k]: v })))),
            toggle('同一玩家人设共享周期', !!s.personaSharing, v => setS({ personaSharing: v }), '换角色或聊天时沿用同一玩家人设的周期。')));
        if (s.timeEnabled !== false) {
            out.push(fold('告诉角色今天的日期',
                modeBlock('date', dateModeOf(s), t => api.updateSettings({ dateTemplate: t }), DATE_MODE_LABELS)));
        }
        out.push(fold('注入预览', injectPreview()));

        const smart = smartParts(s);
        out.push(fold('智能识别（可选）',
            el('small', { class: 'rc-hint', text: '只提取剧情日期和纪念日，不影响怀孕判定；开启后仅在你手动点“识别一次”时调用模型，可能收费。' }),
            toggle('允许智能识别', !!s.smartEnabled, v => { ui.smartAsk = false; setS({ smartEnabled: v }); }),
            smart.listErr ? el('small', { class: 'rc-hint rc-warn', role: 'alert', text: smart.listErr }) : null,
            s.smartEnabled ? [
                field('使用连接', select(smart.sel, smart.opts, v => { ui.smartAsk = false; setS({ smartProfileId: v }); })),
                smart.blocked ? el('small', { class: 'rc-hint rc-warn', role: 'alert', text: smart.blocked }) : null,
                smart.blocked ? null : modelBlock(smart, s),
                ui.smartAsk && !smart.blocked
                    ? el('div', { class: 'rc-confirm' },
                        el('small', { text: `仅在你确认后，把最近 4 条聊天（合计最多 6000 字）发给 ${smart.target} 一次，识别剧情日期与纪念日。可能按该连接计费；失败时保留本地结果。` }),
                        el('div', { class: 'rc-row rc-end' },
                            btn('取消', () => { ui.smartAsk = false; refresh(); }, 'rc-ghost'),
                            btn('确认发送', () => act(async () => { ui.smartAsk = false; await api.recognizeOnce(); }, '识别完成'), 'rc-primary')))
                    : btn('识别一次', () => { if (smart.blocked) return; ui.smartAsk = true; refresh(); }, 'rc-ghost', null, !!smart.blocked),
                smart.manage ? customManager(smart) : el('small', { class: 'rc-hint', text: '当前酒馆版本的如常主程序未提供独立 API 管理。' }),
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

    function buildSheet() {
        const tabs = { calendar: '日历', cycle: '周期', settings: '设置' };
        const notes = [ui.notice, ui.hostError, ...Object.values(ui.errors)].filter(Boolean);
        const body = el('div', { class: 'rc-body' }, panelBody());
        return el('div', { class: 'rc-sheet' },
            el('div', { class: 'rc-head' },
                el('b', { class: 'rc-title', text: '如常' }),
                el('div', { class: 'rc-tabs', role: 'tablist' },
                    Object.entries(tabs).map(([k, t]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(ui.tab === k), class: 'rc-tab' + (ui.tab === k ? ' rc-on' : ''), text: t, onclick: () => { ui.tab = k; ui.msg = ''; ui.editing = null; ui.anchor = null; ui.storyPick = null; ui.pregResult = null; refresh(); } }))),
                btn('×', closePanel, 'rc-icon rc-close', '关闭')),
            notes.length ? el('div', { class: 'rc-msg rc-error', role: 'alert', text: notes.join('；') + '（详情见控制台 [如常]）' }) : null,
            ui.msg ? el('div', { class: 'rc-msg', role: 'status', text: ui.msg }) : null,
            body);
    }
    function closeFloating() {
        if (popup) { const r = popup; popup = null; closeNative(r); }
        if (overlay) { const n = overlay; overlay = null; hideLayer(n); }
    }
    function onPanelPopupClosed(r) {
        if (popup !== r) return;
        popup = null;
        // 用户用原生关闭/Esc 关掉：同步面板状态，下次点击可重新打开
        if (!r.byUs && ui.open && ui.where === 'popup') closePanel();
    }
    function placeInline(sheet) {
        const slot = q(drawer, 'rc-inline');
        if (!slot || !connected(slot)) return false;
        placeSheet(slot, sheet);
        if (ui.scrollTo) {
            ui.scrollTo = false;
            // 明确把面板顶端滚到可见处；按钮节点不重建，焦点与页面位置不会被重置
            try { slot.scrollIntoView?.({ block: 'start', inline: 'nearest' }); } catch { /* 旧 WebView 忽略 */ }
        }
        return true;
    }
    function renderPanel() {
        const want = ui.open ? ui.where : null;
        if (want !== 'inline') clear(q(drawer, 'rc-inline'));
        if (want !== 'popup') closeFloating();
        if (!want) return;
        const sheet = buildSheet();
        if (want === 'inline') {
            if (placeInline(sheet)) return;
            ui.where = 'popup'; // 扩展设置不在页面上时改用弹窗
        }
        if (popup && !popup.closing) { placeSheet(popup.host, sheet); return; }
        if (overlay && overlay.parentNode) { placeSheet(overlay, sheet); return; }
        let fallbackSheet = sheet;
        try {
            const rec = openNative(sheet, onPanelPopupClosed);
            if (rec) { popup = rec; return; }
        } catch (err) {
            ui.notice = report('打开酒馆弹窗', err) + '，已改用备用弹层';
            fallbackSheet = buildSheet(); // 带上失败原因
        }
        // 备用：酒馆原生 Popup 不可用时才用自建 dialog
        const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-modal': 'true', 'aria-label': '如常', onclick: e => { if (e.target === node) closePanel(); } }, fallbackSheet);
        overlay = node;
        showLayer(node, closePanel, () => { if (overlay === node && ui.open) closePanel(); });
        try { fallbackSheet.querySelector?.('.rc-tab.rc-on')?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ }
    }

    // ---------- 首次引导：扩展设置内嵌一份；原生 Popup 可用时另弹一份，打开面板时让位 ----------
    function onboardWanted() {
        const s = S();
        return !!state && s.enabled !== false && !s.onboardingDone && !ui.onboardHidden && !ui.open;
    }
    function onboardCard(where) {
        const draft = ui.ob || (ui.ob = { date: state?.storyDate || '', cycle: S().cycleEnabled !== false });
        const finish = tab => act(async () => {
            ui.onboardHidden = true;
            if (tab) { ui.open = true; ui.tab = tab; ui.where = where; ui.scrollTo = where === 'inline'; }
            await api.updateSettings({ onboardingDone: true, cycleEnabled: draft.cycle });
            if (draft.date && toDays(draft.date) != null && draft.date !== state?.storyDate) {
                // 尚未打开聊天时宿主会拒绝，打开面板显示原因
                try { await api.setStoryDate(draft.date); } catch (err) { ui.open = true; ui.tab = 'calendar'; ui.where = where; throw err; }
            }
        });
        const skip = () => act(async () => { ui.onboardHidden = true; await api.updateSettings({ onboardingDone: true }); });
        // 剧情今天：点开主题小月历选日，只记在草稿里，“直接开始/调整”时才保存；只重绘本卡片的日期区，保留其余输入
        const dateBox = el('div', { class: 'rc-ob-date' });
        let cal = null; // 每张引导卡片各自的展开状态
        const drawDate = () => {
            const open = !!cal;
            const head = el('button', { type: 'button', class: 'rc-datefield' + (open ? ' rc-on' : ''), 'aria-expanded': String(open), 'aria-label': '剧情今天',
                onclick: () => { cal = open ? null : calAt(draft.date); drawDate(); } },
                el('span', { class: 'rc-field-label', text: draft.date ? `剧情今天：${draft.date}` : '剧情今天（可空，自动识别）' }),
                el('span', { class: 'rc-datefield-icon', 'aria-hidden': 'true', text: open ? '▴' : '▾' }));
            clear(dateBox);
            dateBox.appendChild(head);
            if (open) {
                dateBox.appendChild(miniCal(cal, {
                    pre: toDays(draft.date) != null ? draft.date : null, today: state?.storyDate || null, redraw: drawDate,
                    onPick: d => { draft.date = d; cal = null; drawDate(); },
                    hint: ym => (ym ? '点日期即选中，开始时保存。' : '剧情里还没有日期，可先填写四位年份再点日期，或留空自动识别。'),
                    actions: [
                        draft.date ? btn('不设定', () => { draft.date = ''; cal = null; drawDate(); }, 'rc-link') : null,
                        btn('收起', () => { cal = null; drawDate(); }, 'rc-ghost'),
                    ],
                }));
            }
        };
        drawDate();
        return el('div', { class: 'rc-sheet rc-onboard', 'aria-label': '如常 引导' },
            el('div', { class: 'rc-big', text: '如常' }),
            el('p', { class: 'rc-desc', text: '记住剧情里的日子：今天几号、纪念日、周期。默认本地运行，不额外调用模型。' }),
            dateBox,
            toggle('启用周期', draft.cycle, v => { draft.cycle = v; }),
            el('div', { class: 'rc-row rc-end' },
                btn('跳过', skip, 'rc-link'),
                btn('调整', () => finish('settings'), 'rc-ghost'),
                btn('直接开始', () => finish(null), 'rc-primary')));
    }
    function renderOnboarding() {
        const show = onboardWanted();
        const slot = q(drawer, 'rc-ob-slot');
        if (!show) {
            if (S().onboardingDone) ui.ob = null;
            clear(slot);
            if (obPopup) { const r = obPopup; obPopup = null; closeNative(r); }
            return;
        }
        if (slot && !q(slot, 'rc-onboard')) slot.appendChild(onboardCard('inline')); // 已有则保留正在填写的内容
        if (obPopup || ui.obNativeFailed) return;
        try {
            obPopup = openNative(onboardCard('popup'), r => {
                if (obPopup !== r) return;
                obPopup = null;
                // 用户 Esc/关闭只隐藏本次引导，不改设置
                if (!r.byUs) { ui.onboardHidden = true; refresh(); }
            });
        } catch (err) {
            ui.obNativeFailed = true;
            ui.errors['引导弹窗'] = report('打开引导弹窗', err) + '，可在扩展设置里完成引导';
        }
    }

    // ---------- 魔法棒与扩展设置 ----------
    function renderWand() {
        const menu = byId('extensionsMenu');
        if (!menu) return;
        if (!connected(wand)) {
            // 宿主/主题克隆替换了菜单项：接管页面上已有的那个，避免出现两个“如常”
            const found = byId('rc_wand');
            if (found && found !== wand) wand = found;
        }
        if (!wand) {
            wand = el('div', { id: 'rc_wand', class: 'list-group-item flex-container flexGap5 interactable', tabindex: '0', role: 'button', title: '如常', 'data-rc-act': 'popup' },
                el('div', { class: 'fa-solid fa-calendar-days extensionsMenuExtension' }),
                el('span', { text: '如常' }));
        }
        if (wand.parentNode !== menu) menu.appendChild(wand);
    }
    function drawerToggle(label, key) {
        return el('label', { class: 'rc-switch' },
            el('input', { type: 'checkbox', class: 'rc-set-' + key, 'data-rc-set': key }),
            el('span', { class: 'rc-switch-track', 'aria-hidden': 'true' }),
            el('span', { class: 'rc-switch-text', text: label }));
    }
    function buildDrawer() {
        return el('div', { id: 'rc_settings', class: 'inline-drawer' },
            el('div', { class: 'inline-drawer-toggle inline-drawer-header' },
                el('b', { text: '如常' }),
                el('div', { class: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
            el('div', { class: 'inline-drawer-content' },
                el('div', { class: 'rc-root rc-drawer' },
                    drawerToggle('启用', 'enabled'),
                    drawerToggle('聊天下方细栏', 'barEnabled'),
                    el('div', { class: 'rc-row' },
                        actBtn('打开如常', 'inline', null, 'rc-primary rc-open-main'),
                        actBtn('设置', 'inline', 'settings', 'rc-ghost rc-open-settings')),
                    el('div', { class: 'rc-msg rc-error rc-drawer-msg', role: 'status', hidden: true }),
                    el('div', { class: 'rc-msg rc-update rc-drawer-update', role: 'status', hidden: true },
                        el('span', { class: 'rc-update-text' }),
                        el('button', { type: 'button', class: 'rc-btn rc-ghost rc-update-btn', text: '刷新', title: '刷新页面使更新生效', 'aria-label': '刷新页面使更新生效', 'data-rc-act': 'reload-update', hidden: true })),
                    el('div', { class: 'rc-ob-slot' }),
                    el('div', { class: 'rc-inline' }))));
    }
    // 抽屉只建一次，之后原地更新；宿主替换/克隆后接管页面上现有的 #rc_settings
    function renderDrawer() {
        const host = byId('extensions_settings2');
        if (!connected(drawer)) {
            const found = byId('rc_settings');
            if (found && found !== drawer && q(found, 'rc-inline')) drawer = found;
        }
        if (!drawer && !host) return;
        if (!drawer) drawer = buildDrawer();
        if (!connected(drawer)) { if (!host) return; host.appendChild(drawer); }
        const s = S();
        for (const [k, v] of [['enabled', s.enabled !== false], ['barEnabled', s.barEnabled !== false]]) {
            const cb = q(drawer, 'rc-set-' + k);
            if (cb && cb.checked !== v) cb.checked = v;
        }
        const inline = ui.open && ui.where === 'inline';
        for (const [cls, on, text, openText] of [['rc-open-main', inline, '打开如常', '收起如常'], ['rc-open-settings', inline && ui.tab === 'settings', '设置', '收起设置']]) {
            const b = q(drawer, cls);
            if (!b) continue;
            const t = on ? openText : text;
            if (b.textContent !== t) b.textContent = t; // 只改文字，不换节点
            b.setAttribute('aria-expanded', String(on));
        }
    }
    // 更新提示：只认宿主给出的已知状态；pending 时才给刷新按钮
    // 宿主经 updateStatus() 推送的状态优先于 getState().updateStatus
    let pushedStatus, statusPushed = false;
    function updateHint() {
        const st = statusPushed ? pushedStatus : state?.updateStatus;
        if (!Object.hasOwn(UPDATE_HINTS, st)) return null;
        return { text: UPDATE_HINTS[st], reload: st === 'pending' && typeof api.reloadUpdated === 'function' };
    }
    // 交给主线重新确认刷新（主线决定是否弹出确认）；不经 act 排队，避免被其他操作挡住
    let reloading = false;
    function reloadUpdated() {
        if (reloading || typeof api.reloadUpdated !== 'function') return;
        reloading = true;
        Promise.resolve().then(() => api.reloadUpdated())
            .catch(err => { ui.notice = report('刷新', err); })
            .finally(() => { reloading = false; if (!ui.destroyed) refresh(); });
    }
    // 抽屉里的更新提示原地改文字与显隐，不重建抽屉，内嵌面板里的编辑不受影响
    function renderUpdateBox() {
        if (!drawer) return;
        let box = q(drawer, 'rc-drawer-update');
        const up = updateHint();
        if (!box) {
            if (!up) return;
            const root = q(drawer, 'rc-drawer');
            if (!root) return;
            box = el('div', { class: 'rc-msg rc-update rc-drawer-update', role: 'status' }, el('span', { class: 'rc-update-text' }),
                el('button', { type: 'button', class: 'rc-btn rc-ghost rc-update-btn', text: '刷新', title: '刷新页面使更新生效', 'aria-label': '刷新页面使更新生效', 'data-rc-act': 'reload-update' }));
            root.insertBefore(box, q(root, 'rc-ob-slot'));
        }
        const text = q(box, 'rc-update-text'), b = q(box, 'rc-update-btn');
        const t = up ? up.text : '';
        if (text && text.textContent !== t) text.textContent = t;
        setHidden(box, !up);
        if (b) setHidden(b, !up?.reload);
    }
    function setHidden(n, h) { if (n.hidden !== h) n.hidden = h; }
    function settingsUpdateCard() {
        return el('div', { class: 'rc-card rc-update rc-settings-update', role: 'status' },
            el('span', { class: 'rc-update-text' }),
            actBtn('刷新', 'reload-update', null, 'rc-ghost rc-update-btn', '刷新页面使更新生效'));
    }
    function fillUpdate(card, up) {
        const text = q(card, 'rc-update-text'), b = q(card, 'rc-update-btn');
        if (text && text.textContent !== up.text) text.textContent = up.text;
        if (b) setHidden(b, !up.reload);
        return card;
    }
    // 打开中的设置页：只增删改顶部提示卡，不重建面板
    function patchSettingsUpdate() {
        if (!ui.open || ui.tab !== 'settings') return;
        const root = ui.where === 'inline' ? q(drawer, 'rc-inline') : (popup && !popup.closing ? popup.host : overlay);
        const body = q(root, 'rc-body');
        if (!body) return;
        const card = q(body, 'rc-settings-update');
        const up = updateHint();
        if (!up) { card?.remove(); return; }
        if (card) fillUpdate(card, up);
        else body.insertBefore(fillUpdate(settingsUpdateCard(), up), body.childNodes?.[0] ?? null);
    }
    function pushUpdateStatus(status) {
        if (ui.destroyed) return;
        statusPushed = true;
        pushedStatus = Object.hasOwn(UPDATE_HINTS, status) ? status : null;
        try { renderUpdateBox(); patchSettingsUpdate(); } catch (err) { report('显示更新提示', err); }
    }

    // ---------- 未保存内容检测（供主线决定能否自动刷新） ----------
    // 输入了但还没触发 change 的字段（周期天数、阶段名等 onchange 才保存的输入框）
    const dirtyFields = new Set();
    const isField = t => !!t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && !['checkbox', 'radio', 'button'].includes(t.type ?? t.getAttribute?.('type'));
    function eventDirty(d) {
        if (!d) return false;
        if (!d.id) return !!String(d.title || '').trim();
        const ev = (state?.events || []).find(x => x.id === d.id);
        return !ev || ['title', 'date', 'type'].some(k => String(d[k] ?? '') !== String(ev[k] ?? ''));
    }
    function connDirty(d) {
        if (!d) return false;
        if (String(d.key || '').trim()) return true;
        if (!d.id) return ['name', 'url', 'model'].some(k => String(d[k] || '').trim());
        let old = null;
        try { old = (api.listCustomConnections?.() || []).find(x => x?.id === d.id); } catch { return true; }
        if (!old) return true;
        return ['name', 'url', 'model'].some(k => String(d[k] || '') !== String(old[k] || '')) || (d.rememberKey !== false) !== (old.rememberKey !== false);
    }
    function draftsDirty() {
        for (const [dk, v] of Object.entries(ui.drafts || {})) {
            const i = dk.indexOf(':');
            let view;
            try { view = api.getPromptView?.(dk.slice(0, i), dk.slice(i + 1)); } catch { return true; }
            if (String(v ?? '').trim() !== String(view?.template ?? '').trim()) return true;
        }
        return false;
    }
    function onboardDirty() {
        const d = ui.ob;
        if (!d || S().onboardingDone) return false;
        return (!!d.date && d.date !== (state?.storyDate || '')) || d.cycle !== (S().cycleEnabled !== false);
    }
    function hasUnsavedWork() {
        if (ui.destroyed) return false;
        if (pending > 0 || reloading) return true;
        for (const n of dirtyFields) { if (connected(n)) return true; dirtyFields.delete(n); }
        return eventDirty(ui.editing) || connDirty(ui.conn) || draftsDirty() || onboardDirty() || modelDraftsDirty();
    }
    function modelDraftsDirty() {
        return Object.entries(ui.modelDrafts || {}).some(([id, v]) => String(v ?? '').trim() !== smartModelOf(S(), id));
    }
    function renderStatus() {
        renderUpdateBox();
        const box = q(drawer, 'rc-drawer-msg');
        if (!box) return;
        const text = [ui.notice, ui.hostError, ...Object.values(ui.errors)].filter(Boolean).join('；');
        if (box.textContent !== text) box.textContent = text;
        box.hidden = !text;
    }

    function render() {
        if (ui.destroyed) return;
        // 各部件独立渲染：一处异常不会连带入口、面板一起失效；抽屉先建好，内嵌面板与引导才有位置
        const parts = { 扩展设置: renderDrawer, 细栏: renderBar, 面板: renderPanel, 引导: renderOnboarding, 魔法棒入口: renderWand };
        for (const [name, fn] of Object.entries(parts)) {
            try {
                fn();
                delete ui.errors[name];
            } catch (err) {
                ui.errors[name] = report('渲染' + name, err);
                if (name === '面板' && ui.open) renderPanelFallback();
            }
        }
        try { renderStatus(); } catch (err) { report('显示状态', err); }
    }
    // 面板主体都无法构建时的最小可关闭面板，保证点击入口一定有可见反馈
    function renderPanelFallback() {
        try {
            const sheet = el('div', { class: 'rc-sheet' },
                el('div', { class: 'rc-head' }, el('b', { class: 'rc-title', text: '如常' }), btn('×', closePanel, 'rc-icon rc-close', '关闭')),
                el('div', { class: 'rc-body' },
                    el('div', { class: 'rc-card rc-error', role: 'alert' },
                        el('b', { text: '面板无法显示' }),
                        el('small', { class: 'rc-hint', text: [ui.hostError, ui.errors['面板']].filter(Boolean).join('；') + '（详情见控制台 [如常]）' }))));
            if (ui.where === 'inline' && placeInline(sheet)) return;
            closeFloating();
            const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-label': '如常' }, sheet);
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
    // 指针按在面板内时推迟重绘：输入框 blur→change 写入引起的重建不会换掉正被点的按钮而吞掉点击
    let holdTimer = null;
    function hold(e) {
        let t = e?.target;
        if (t && t.nodeType === 3) t = t.parentNode;
        if (!t?.closest?.('.rc-root')) return;
        clearTimeout(holdTimer);
        ui.hold = true;
    }
    function release(delay) {
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
            ui.hold = false;
            if (ui.deferred && !ui.destroyed) { ui.deferred = false; render(); }
        }, delay);
    }
    const draw = () => { if (ui.hold) ui.deferred = true; else render(); };
    function refresh() {
        if (ui.destroyed) return;
        let s;
        try { s = api.getState(); } catch (err) {
            // 宿主状态读取失败：保留上次状态继续渲染，面板内显示原因
            ui.hostError = report('读取状态', err);
            draw();
            return;
        }
        if (s && typeof s.then === 'function') {
            s.then(v => { readState(v); draw(); }, err => { ui.hostError = report('读取状态', err); draw(); });
            return;
        }
        readState(s);
        draw();
    }

    // ---------- 入口事件委托（document 捕获阶段，先于主题与宿主的冒泡处理） ----------
    function actTarget(e) {
        let t = e?.target;
        if (t && t.nodeType === 3) t = t.parentNode;
        return t?.closest?.('[data-rc-act]') || null;
    }
    function runAct(node, e) {
        const name = node.getAttribute('data-rc-act');
        const tab = node.getAttribute('data-rc-tab') || null;
        ui.notice = '';
        if (name === 'inline') {
            // 抽屉按钮的点击不再交给其他处理器，避免被主题/宿主当作别的操作而滚回顶部
            e?.preventDefault?.();
            e?.stopPropagation?.();
            const d = node.closest?.('#rc_settings');
            if (d && d !== drawer && q(d, 'rc-inline')) { if (drawer && drawer !== d) drawer.remove(); drawer = d; }
            const inline = ui.open && ui.where === 'inline';
            if (inline && (tab === 'settings' ? ui.tab === 'settings' : !tab)) closePanel();
            else openPanel(tab, 'inline');
        } else if (name === 'popup') {
            openPanel(tab, 'popup');
        } else if (name === 'hide-bar') {
            act(() => api.updateSettings({ barEnabled: false }), '细栏已隐藏，可从魔法棒或扩展设置打开');
        } else if (name === 'reload-update') {
            e?.preventDefault?.();
            e?.stopPropagation?.();
            reloadUpdated();
        }
    }
    function guarded(fn) {
        return e => {
            if (ui.destroyed) return;
            try { fn(e); } catch (err) {
                ui.notice = report('响应点击', err);
                try { render(); } catch { /* 已上报 */ }
            }
        };
    }
    const onClick = guarded(e => { if (ui.hold) release(0); const n = actTarget(e); if (n) runAct(n, e); });
    const onChange = guarded(e => {
        const t = e?.target;
        const key = t?.getAttribute?.('data-rc-set');
        if (key === 'enabled' || key === 'barEnabled') setS({ [key]: !!t.checked });
    });
    const onKey = guarded(e => {
        const n = actTarget(e);
        // div 形式的魔法棒项需要自己响应 Enter/空格；button 由浏览器转成 click
        if (n && n.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault?.(); runAct(n, e); return; }
        // 原生 Popup 自己处理 Esc
        if (e.key === 'Escape' && ui.open && !(ui.where === 'popup' && popup)) closePanel();
    });
    doc.addEventListener?.('click', onClick, true);
    doc.addEventListener?.('change', onChange, true);
    doc.addEventListener?.('keydown', onKey, true);
    // 记录面板内已输入但尚未 change 的字段（仅 change 时保存的那类）；change 后移除
    const onFieldInput = e => {
        const t = e?.target;
        if (!ui.destroyed && commitOnChange.has(t) && isField(t)) dirtyFields.add(t);
    };
    const onFieldChange = e => { dirtyFields.delete(e?.target); };
    doc.addEventListener?.('input', onFieldInput, true);
    doc.addEventListener?.('change', onFieldChange, true);
    const onDown = e => { if (!ui.destroyed) hold(e); };
    const onUp = () => { if (ui.hold) release(400); }; // 没有后续 click（如拖动）时稍后放开
    const onCancel = () => { if (ui.hold) release(0); };
    const PTR = [['pointerdown', onDown], ['mousedown', onDown], ['touchstart', onDown], ['pointerup', onUp], ['mouseup', onUp], ['touchend', onUp], ['pointercancel', onCancel], ['touchcancel', onCancel]];
    for (const [t, f] of PTR) doc.addEventListener?.(t, f, true);

    refresh();
    return {
        refresh,
        open: openPanel,
        hasUnsavedWork,
        updateStatus: pushUpdateStatus,
        destroy() {
            ui.destroyed = true;
            doc.removeEventListener?.('input', onFieldInput, true);
            doc.removeEventListener?.('change', onFieldChange, true);
            dirtyFields.clear();
            doc.removeEventListener?.('click', onClick, true);
            doc.removeEventListener?.('change', onChange, true);
            doc.removeEventListener?.('keydown', onKey, true);
            for (const [t, f] of PTR) doc.removeEventListener?.(t, f, true);
            clearTimeout(holdTimer);
            for (const r of [popup, obPopup]) closeNative(r);
            hideLayer(overlay);
            for (const n of [bar, wand, drawer]) n?.remove();
            bar = overlay = wand = drawer = popup = obPopup = null;
        },
    };
}
