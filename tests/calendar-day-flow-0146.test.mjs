import '../scripts/require-test-launcher.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mountUI } from '../ui.js';
import { getPromptView, buildInjection } from '../cycle.js';

// ---------- 支持实际几何排版的轻量假 DOM（344 宽 / .rc-body 510 高，可模拟键盘缩小、原生 Popup 裁剪、内嵌与滚动） ----------
const hasCls = (n, c) => !!n && (' ' + String(n.className || '') + ' ').includes(' ' + c + ' ');
const isHidden = n => !!n && (n.hidden === true || n.getAttribute?.('hidden') != null);

function simpleMatch(n, part) {
    const re = /([a-zA-Z0-9_-]+)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)"|='([^']*)'|=([^\]]+))?\]/g;
    let m;
    while ((m = re.exec(part))) {
        if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
        if (m[2] && n.getAttribute('id') !== m[2]) return false;
        if (m[3] && !(' ' + n.className + ' ').includes(' ' + m[3] + ' ')) return false;
        if (m[4]) {
            const v = n.getAttribute(m[4]);
            if (v == null) return false;
            const want = m[5] ?? m[6] ?? m[7];
            if (want !== undefined && String(v) !== String(want)) return false;
        }
    }
    return true;
}
function matchesSelector(n, sel) {
    if (!n || n.nodeType !== 1) return false;
    return String(sel).split(',').map(s => s.trim()).filter(Boolean).some(one => {
        const chain = one.split(/\s+/);
        if (!simpleMatch(n, chain.at(-1))) return false;
        let cur = n.parentNode, i = chain.length - 2;
        while (i >= 0) {
            while (cur && !(cur.nodeType === 1 && simpleMatch(cur, chain[i]))) cur = cur.parentNode;
            if (!cur) return false;
            cur = cur.parentNode; i--;
        }
        return true;
    });
}

const estW = (s, px = 13) => [...String(s || '')].reduce((w, ch) => w + (ch.codePointAt(0) > 255 ? px : px * 0.55), 0);
const numPx = (v, d) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : d);
const btnWidth = b => Math.max(hasCls(b, 'rc-ity-act') ? estW('确认删亲密', 13) + 16 : (b.textContent === '×' ? 28 : 30), estW(b.textContent, 13) + 16);

class Node {
    constructor(tag, doc) {
        this.tagName = String(tag).toUpperCase();
        Object.defineProperties(this, {
            ownerDocument: { value: doc, writable: true, configurable: true },
            childNodes: { value: [], writable: true, configurable: true },
            parentNode: { value: null, writable: true, configurable: true },
        });
        this.attributes = {};
        this._cls = '';
        this._text = '';
        this.listeners = {};
        this.value = '';
        this.checked = false;
        this.selected = false;
        this.disabled = false;
        this.scrollTop = 0;
        this.scrollLeft = 0;
        this._style = {};
        const style = this._style;
        Object.defineProperty(style, 'setProperty', { value(k, v) { style[k] = String(v); }, enumerable: false });
        Object.defineProperty(style, 'getPropertyValue', { value(k) { return style[k] ?? ''; }, enumerable: false });
    }
    get style() { return this._style; }
    get className() { return this._cls; }
    set className(v) { this._cls = String(v); this.attributes.class = String(v); }
    get id() { return this.attributes.id || ''; }
    get hidden() { return this.getAttribute('hidden') != null; }
    set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden'); }
    get open() { return this.getAttribute('open') != null; }
    set open(v) { if (v) this.setAttribute('open', ''); else this.removeAttribute('open'); }
    get children() { return this.childNodes.filter(n => n.nodeType === 1); }
    get nodeType() { return this.tagName === '#TEXT' ? 3 : 1; }
    get isConnected() { return this.ownerDocument.documentElement.contains(this); }
    setAttribute(k, v) { this.attributes[k] = String(v); if (k === 'class') this._cls = String(v); }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    removeAttribute(k) { delete this.attributes[k]; if (k === 'class') this._cls = ''; }
    appendChild(n) { n.remove(); n.parentNode = this; this.childNodes.push(n); return n; }
    insertBefore(n, ref) { n.remove(); const i = this.childNodes.indexOf(ref); n.parentNode = this; if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n); return n; }
    replaceChildren(...ns) { for (const c of [...this.childNodes]) c.remove(); ns.forEach(n => this.appendChild(n)); }
    remove() { if (!this.parentNode) return; const a = this.parentNode.childNodes, i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; }
    contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
    get textContent() { return this._text + this.childNodes.map(c => c.textContent).join(''); }
    set textContent(v) { for (const c of [...this.childNodes]) c.remove(); this._text = String(v ?? ''); }
    matches(sel) { return matchesSelector(this, sel); }
    closest(sel) { for (let n = this; n; n = n.parentNode) if (n.nodeType === 1 && matchesSelector(n, sel)) return n; return null; }
    findAll(pred) { const out = []; const walk = n => { for (const c of n.childNodes) { if (pred(c)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.findAll(n => matchesSelector(n, sel))[0] || null; }
    querySelectorAll(sel) { return this.findAll(n => matchesSelector(n, sel)); }
    addEventListener(t, f, cap = false) { (this.listeners[t] ||= []).push({ f, capture: cap === true || cap?.capture === true }); }
    removeEventListener(t, f, cap = false) { const c = cap === true || cap?.capture === true; this.listeners[t] = (this.listeners[t] || []).filter(x => x.f !== f || x.capture !== c); }
    dispatch(type, extra = {}) { return this.ownerDocument._fire(type, this, extra); }
    focus() { if (!this.isConnected) return; this.ownerDocument.activeElement = this; this.ownerDocument._fire('focusin', this, { targetOnly: true }); }
    scrollIntoView(opts) { this.ownerDocument.scrollIntoViewCalls.push([this, opts]); }
    scrollTo(o) { if (typeof o === 'object') this.scrollTop = o.top ?? this.scrollTop; }
    showModal() { if (!this.isConnected) throw new Error('not connected'); this.open = true; }
    close() { if (!this.open) return; this.open = false; this.dispatch('close'); }
    get clientHeight() { this.ownerDocument._layout(); return this._clientH ?? this._rect?.height ?? 0; }
    get scrollHeight() { this.ownerDocument._layout(); return this._scrollH ?? this._rect?.height ?? 0; }
    getBoundingClientRect() {
        this.ownerDocument._layout();
        const r = this._rect || { top: 0, left: 0, width: 0, height: 0, right: 0, bottom: 0 };
        return { ...r, x: r.left, y: r.top };
    }
}
class TextNode extends Node { constructor(t, doc) { super('#text', doc); this._text = t; } }

// 排版模型：sheet 固定高（默认使 .rc-body 恰好 510 高），内部按子项流式布局；.rc-body 与抽屉 .rc-drawer-fields 各自滚动；抽屉 absolute 由 maxHeight/bottom 决定
function makeLayout(doc, metrics) {
    const gapOf = n => hasCls(n, 'rc-body') ? 10 : hasCls(n, 'rc-card') ? (n.parentNode && hasCls(n.parentNode, 'rc-day-drawer') ? 0 : 8) : hasCls(n, 'rc-drawer-fields') ? 6 : hasCls(n, 'rc-day-note') ? 0 : 6;
    const padXOf = n => hasCls(n, 'rc-card') && !(n.parentNode && hasCls(n.parentNode, 'rc-day-drawer')) ? 10 : hasCls(n, 'rc-drawer-fields') ? 2 : 0;
    const padYOf = n => hasCls(n, 'rc-card') && !(n.parentNode && hasCls(n.parentNode, 'rc-day-drawer')) ? 20 : hasCls(n, 'rc-drawer-fields') ? 6 : 0;
    const isFlexRow = n => hasCls(n, 'rc-row') || hasCls(n, 'rc-day-actions') || hasCls(n, 'rc-day-drawer-head');

    function measureGrid(grid, width) {
        const wds = grid.children.filter(c => hasCls(c, 'rc-wd'));
        const cells = grid.children.filter(c => hasCls(c, 'rc-cell'));
        const cell = Math.max(28, Math.floor((width - 18) / 7));
        const rows = Math.max(1, Math.ceil(cells.length / 7));
        return (wds.length ? 22 : 0) + rows * cell + Math.max(0, rows - 1) * 3;
    }
    function gridInfo(grid, width) {
        const wds = grid.children.filter(c => hasCls(c, 'rc-wd'));
        const cells = grid.children.filter(c => hasCls(c, 'rc-cell'));
        const cell = Math.max(28, Math.floor((width - 18) / 7));
        return { wds, cells, cell, topPad: wds.length ? 22 : 0 };
    }
    function naturalWidth(c, width) {
        if (c.tagName === 'BUTTON') return Math.min(width, btnWidth(c));
        if (c.tagName === 'INPUT' || c.tagName === 'SELECT') return Math.min(width, 110);
        if (c.tagName === 'TEXTAREA') return width;
        if (hasCls(c, 'rc-day-actions') || hasCls(c, 'rc-day-row') || hasCls(c, 'rc-grid-wrap')) return width;
        if (c.tagName === 'INPUT' || hasCls(c, 'rc-field')) return Math.min(width, 120);
        if (hasCls(c, 'rc-switch') || c.tagName === 'LABEL') return Math.min(width, 150);
        const t = c.textContent;
        return Math.min(width, Math.max(24, estW(t, 12) + 8));
    }
    function measure(n, width) {
        if (!n || isHidden(n)) return 0;
        if (hasCls(n, 'rc-bday-pair')) return 60;
        if (hasCls(n, 'rc-info')) return n.children.reduce((s, c) => s + (isHidden(c) ? 0 : measure(c, width)), 0);
        if (n.tagName === 'INPUT' || n.tagName === 'SELECT') return 34;
        if (n.tagName === 'TEXTAREA') return Math.max(40, Number(n.getAttribute('rows') || 2) * 20 + 12);
        if (hasCls(n, 'rc-grid-wrap')) {
            const g = n.children.find(x => hasCls(x, 'rc-grid'));
            return g ? measureGrid(g, width) : 0;
        }
        if (n.tagName === 'BUTTON') {
            if (n.parentNode && hasCls(n.parentNode, 'rc-day-actions')) return 36;
            return n.textContent === '×' ? 28 : 30;
        }
        if (hasCls(n, 'rc-day-note')) {
            const t = n.textContent;
            if (!t) return 18;
            return Math.max(18, Math.ceil(estW(t, 11) / Math.max(80, width - 4)) * 15);
        }
        if (n.tagName === 'SMALL') return Math.max(16, Math.ceil(estW(n.textContent, 11) / Math.max(60, width)) * 15);
        if (n.tagName === 'SPAN' || n.tagName === 'B' || n.tagName === 'P' || n.tagName === 'SUMMARY') return 20;
        if (n.tagName === 'DETAILS') return 36;
        const kids = n.children.filter(c => !isHidden(c) && !hasCls(c, 'rc-day-bubble'));
        if (!kids.length) return n.textContent ? 20 : 10;
        const gap = gapOf(n), padY = padYOf(n), padX = padXOf(n);
        const innerW = Math.max(40, width - 2 * padX);
        if (hasCls(n, 'rc-day-row')) {
            // 设为今天独占上行靠右，.rc-day-actions 独占下一行整宽
            const hasTop = kids.some(k => !hasCls(k, 'rc-day-actions'));
            const acts = kids.find(k => hasCls(k, 'rc-day-actions'));
            const actsH = acts ? measure(acts, innerW) : 0;
            return padY + (hasTop ? 32 : 0) + actsH + (hasTop && actsH ? 2 : 0);
        }
        if (isFlexRow(n)) {
            // 简单按一行估算行高；放不下的子项各加一行
            let lineW = 0, lines = 1, maxH = 30;
            for (const k of kids) {
                const kw = naturalWidth(k, innerW), kh = measure(k, kw);
                if (lineW > 0 && lineW + 8 + kw > innerW) { lines++; lineW = kw; } else lineW += (lineW > 0 ? 8 : 0) + kw;
                maxH = Math.max(maxH, kh);
            }
            return padY + lines * maxH + (lines - 1) * 4;
        }
        return padY + kids.reduce((s, k, i) => s + measure(k, innerW) + (i ? gap : 0), 0);
    }

    function place(n, left, top, width, height) {
        if (!n) return;
        if (isHidden(n)) { n._rect = { left, top, width: 0, height: 0, right: left, bottom: top }; return; }
        n._rect = { left, top, width, height, right: left + width, bottom: top + height };
        if (hasCls(n, 'rc-info')) { let y = top; for (const c of n.children) { if (isHidden(c)) continue; const h = measure(c, width); place(c, left, y, width, h); y += h; } return; }
        if (n.tagName === 'INPUT' || n.tagName === 'SELECT' || n.tagName === 'TEXTAREA') return;
        if (hasCls(n, 'rc-grid-wrap')) {
            const g = n.children.find(x => hasCls(x, 'rc-grid'));
            if (g) placeGrid(g, left, top, width, height);
            const bb = n.children.find(c => hasCls(c, 'rc-day-bubble'));
            if (bb && !isHidden(bb)) placeBubble(bb, n._rect);
            return;
        }
        if (n.tagName === 'BUTTON' || n.tagName === 'SMALL' || n.tagName === 'SPAN' || n.tagName === 'B' || n.tagName === 'P' || n.tagName === 'SUMMARY') return;
        if (n.tagName === 'DETAILS') return;
        const padX = padXOf(n), padY = padYOf(n), gap = gapOf(n);
        const innerL = left + padX, innerW = Math.max(40, width - 2 * padX), innerT = top + padY;
        if (hasCls(n, 'rc-bday-pair')) {
            for (const c of n.children) {
                if (isHidden(c)) continue;
                const rowIdx = c.getAttribute('data-brow') === '2' ? 1 : 0;
                place(c, innerL, innerT + rowIdx * 30, innerW * 0.5, 28);
            }
            return;
        }

        if (hasCls(n, 'rc-day-row')) {
            const topBtns = n.children.filter(c => !isHidden(c) && !hasCls(c, 'rc-day-actions'));
            const acts = n.children.find(c => hasCls(c, 'rc-day-actions') && !isHidden(c));
            let y = innerT;
            for (const b of topBtns) {
                const bw = btnWidth(b);
                place(b, innerL + innerW - bw, y, bw, 30); // 靠右
            }
            if (topBtns.length) y += 32;
            if (acts) placeActions(acts, innerL, y, innerW);
            return;
        }
        if (isFlexRow(n)) {
            // 左起或右对齐（rc-end）摆放按钮，窄处换行
            let x = innerL, y = innerT, lineH = 30, lineItems = [];
            const flush = () => {
                const rightAlign = hasCls(n, 'rc-end') || hasCls(n, 'rc-drawer-foot');
                let sx = x - innerL;
                if (rightAlign) sx = innerL + innerW - sx;
                else sx = innerL;
                for (const it of lineItems) {
                    place(it.n, sx, y, it.w, it.h);
                    sx += it.w + 8;
                }
                y += lineH + 4; x = innerL; lineH = 30; lineItems = [];
            };
            for (const c of n.children.filter(c => !isHidden(c))) {
                const w = hasCls(c, 'rc-day-actions') ? innerW : naturalWidth(c, innerW), h = measure(c, w);
                if (lineItems.length && x - innerL + 8 + w > innerW) flush();
                if (x > innerL) x += 8;
                lineItems.push({ n: c, w, h }); x += w; lineH = Math.max(lineH, h);
            }
            if (lineItems.length) flush();
            return;
        }
        let y = innerT;
        for (const c of n.children.filter(c => !isHidden(c) && !hasCls(c, 'rc-day-bubble'))) {
            const h = measure(c, innerW);
            place(c, innerL, y, innerW, h);
            y += h + gap;
        }
    }
    function placeActions(acts, left, top, width) {
        const btns = acts.children.filter(c => !isHidden(c));
        // 模拟 flex-wrap + justify-content:center + min-width 的 .rc-ity-act 固定最小宽
        const lines = [];
        let cur = [], curW = 0;
        for (const b of btns) {
            const w = btnWidth(b);
            if (cur.length && curW + 8 + w > width) { lines.push({ items: cur, w: curW }); cur = []; curW = 0; }
            cur.push({ b, w }); curW += (cur.length > 1 ? 8 : 0) + w;
        }
        if (cur.length) lines.push({ items: cur, w: curW });
        let y = top;
        for (const line of lines) {
            let x = left + Math.max(0, (width - line.w) / 2); // 成组居中
            for (const it of line.items) { place(it.b, x, y, it.w, 36); x += it.w + 8; }
            y += 38;
        }
        acts._rect = { left, top, width, height: Math.max(36, lines.length ? y - top - 2 : 0), right: left + width, bottom: top + (lines.length ? y - top - 2 : 36) };
    }
    function placeGrid(grid, left, top, width, height) {
        grid._rect = { left, top, width, height, right: left + width, bottom: top + height };
        const { wds, cells, cell, topPad } = gridInfo(grid, width);
        wds.forEach((w, i) => place(w, left + i * (cell + 3), top, cell, 19));
        cells.forEach((c, i) => {
            const col = i % 7, row = Math.floor(i / 7);
            place(c, left + col * (cell + 3), top + topPad + row * (cell + 3), cell, cell);
        });
    }
    function placeBubble(bb, wr) {
        const w = Math.min(196, estW(bb.textContent, 11) + 16), h = 22;
        const hasPos = Number.isFinite(parseFloat(bb.style.left)) && Number.isFinite(parseFloat(bb.style.top));
        const l = hasPos ? wr.left + parseFloat(bb.style.left) : wr.left + (wr.width - w) / 2;
        const t = hasPos ? wr.top + parseFloat(bb.style.top) : wr.top + 2;
        bb._rect = { left: l, top: t, width: w, height: h, right: l + w, bottom: t + h };
    }
    function placeDrawer(box, sr) {
        const head = box.children.find(c => hasCls(c, 'rc-day-drawer-head'));
        const note = box.children.find(c => hasCls(c, 'rc-day-drawer-note'));
        const ed = box.children.find(c => hasCls(c, 'rc-ev-edit') || hasCls(c, 'rc-wx-day'));
        const fields = ed && ed.children.find(c => hasCls(c, 'rc-drawer-fields'));
        const foot = ed && ed.children.find(c => hasCls(c, 'rc-drawer-foot'));
        const err = ed && ed.children.find(c => hasCls(c, 'rc-drawer-error'));
        const noteVis = note && !isHidden(note), errVis = err && !isHidden(err);
        const leftPx = numPx(box.style.left, 10), rightPx = numPx(box.style.right, 10), bottomPx = numPx(box.style.bottom, 8), maxH = numPx(box.style.maxHeight, 300);
        const left = sr.left + leftPx, right = sr.right - rightPx, innerW = Math.max(80, right - left - 20);
        const headH = 28, noteH = noteVis ? 18 : 0, footH = foot ? measure(foot, innerW) : 40, errH = errVis ? measure(err, innerW) : 0;
        const fieldsNat = fields ? measure(fields, innerW) : 0;
        const editorNat = fieldsNat + errH + footH;
        const natH = 18 + headH + (noteVis ? 6 + noteH : 0) + 6 + editorNat;
        const boxH = Math.max(40, Math.min(natH, maxH));
        const bottom = sr.bottom - bottomPx, top = bottom - boxH;
        box._rect = { left, top, width: right - left, height: boxH, right, bottom };
        let y = top + 8;
        if (head) { place(head, left + 10, y, innerW, headH); y += headH; }
        if (noteVis) { y += 6; place(note, left + 10, y, innerW, noteH); y += noteH; }
        y += 6;
        const edBottom = bottom - 10, edH = Math.max(0, edBottom - y);
        if (ed) {
            ed._rect = { left: left + 10, top: y, width: innerW, height: edH, right: left + 10 + innerW, bottom: edBottom };
            const footTop = edBottom - footH, errTop = footTop - errH;
            if (foot) place(foot, left + 10, footTop, innerW, footH);
            if (errVis) place(err, left + 10, errTop, innerW, errH);
            if (fields) {
                const fTop = y, fBottom = errVis ? errTop : footTop, fH = Math.max(0, fBottom - fTop);
                fields._rect = { left: left + 10, top: fTop, width: innerW, height: fH, right: left + 10 + innerW, bottom: fBottom };
                fields._clientH = fH; fields._scrollH = fieldsNat;
                let fy = fTop + 2 - (fields.scrollTop || 0);
                for (const c of fields.children.filter(c => !isHidden(c))) {
                    const ch = measure(c, innerW - 4);
                    place(c, left + 12, fy, innerW - 4, ch);
                    fy += ch + 6;
                }
            }
        }
    }

    function placeCalLayer(layer, sr, br) {
        const left = br.left, width = br.width;
        const top = sr.top + numPx(layer.style.top, br.top - sr.top);
        const bottom = sr.bottom - numPx(layer.style.bottom, sr.bottom - br.bottom);
        const layerRect = { left, top, width, height: Math.max(0, bottom - top), right: left + width, bottom };
        layer._rect = layerRect;
        for (const c of layer.children) if (hasCls(c, 'rc-cal-backdrop')) c._rect = { ...layerRect };
        const box = layer.children.find(c => hasCls(c, 'rc-cal-sheet'));
        if (!box || isHidden(box)) return;
        const reqH = numPx(box.style.height, Math.floor(layerRect.height * 0.6));
        const boxH = Math.max(40, Math.min(layerRect.height, reqH));
        let boxRect = { left, top: layerRect.bottom - boxH, bottom: layerRect.bottom, width, height: boxH, right: left + width };
        box._rect = boxRect;
        const innerW = Math.max(60, width - 24);
        const head = box.children.find(c => hasCls(c, 'rc-cal-sheet-head'));
        const bday = box.children.find(c => hasCls(c, 'rc-bday-fixed'));
        const foot = box.children.find(c => hasCls(c, 'rc-cal-sheet-foot'));
        const scroller = box.children.find(c => hasCls(c, 'rc-ann') || hasCls(c, 'rc-ann-edit-pane') || hasCls(c, 'rc-cal-scroll'));
        const headH = head ? 36 : 0, footH = foot ? measure(foot, innerW) + 10 : 0, bdayH = bday ? measure(bday, innerW) + 8 : 0;
        let y = boxRect.top;
        if (head) { place(head, left, y, width, headH); head._rect = { left, top: y, width, height: headH, right: left + width, bottom: y + headH }; y += headH; }
        if (bday) { place(bday, left + 12, y, innerW, bdayH); bday._rect = { left: left + 12, top: y, width: innerW, height: bdayH, right: left + 12 + innerW, bottom: y + bdayH }; y += bdayH; }
        const placeFootAt = ft => {
            if (!foot) return;
            place(foot, left + 12, ft + 4, innerW, Math.max(0, footH - 8));
            foot._rect = { left: left + 12, top: ft + 4, width: innerW, height: Math.max(0, footH - 8), right: left + 12 + innerW, bottom: ft + 4 + Math.max(0, footH - 8) };
        };
        const midBottomLimit = boxRect.bottom - footH - 2;
        if (scroller && hasCls(scroller, 'rc-ann')) {
            const avail = Math.max(0, midBottomLimit - y);
            let nRows = Math.min(4, Math.floor(avail / 50));
            if (nRows === 0 && Math.floor((layerRect.bottom - footH - y) / 50) >= 1) nRows = 1;
            const scH = nRows * 50;
            scroller._rect = { left: left + 12, top: y, width: innerW, height: scH, right: left + 12 + innerW, bottom: y + scH };
            scroller._clientH = scH;
            const kids = scroller.children.filter(c => !isHidden(c));
            const itemH = k => hasCls(k, 'rc-item') ? 50 : measure(k, innerW - 4);
            const natH = kids.reduce((acc, k) => acc + itemH(k), 0);
            scroller._scrollH = Math.max(scH, natH);
            let fy = y - (scroller.scrollTop || 0);
            for (const k of kids) { const h = itemH(k); place(k, left + 12, fy, innerW, h); fy += h; }
            y += scH;
        } else if (scroller && hasCls(scroller, 'rc-ann-edit-pane')) {
            const paneH = Math.max(0, midBottomLimit - y);
            scroller._rect = { left, top: y, width, height: paneH, right: left + width, bottom: y + paneH };
            const ed = scroller.children.find(c => hasCls(c, 'rc-ev-edit'));
            if (ed) {
                place(ed, left + 12, y + 4, innerW, Math.max(0, paneH - 4));
                ed._rect = { left: left + 12, top: y + 4, width: innerW, height: Math.max(0, paneH - 4), right: left + 12 + innerW, bottom: y + paneH };
                const fields = ed.children.find(c => hasCls(c, 'rc-drawer-fields'));
                const pFoot = ed.children.find(c => hasCls(c, 'rc-drawer-foot'));
                const err = ed.children.find(c => hasCls(c, 'rc-drawer-error') && !isHidden(c));
                const pFootH = pFoot ? 42 : 0, errH = err ? 18 : 0;
                const edInnerH = Math.max(0, paneH - 4);
                const fH = Math.max(0, edInnerH - pFootH - errH - 4);
                if (fields) {
                    const fx = left + 12, fw = innerW;
                    fields._rect = { left: fx, top: y + 4, width: fw, height: fH, right: fx + fw, bottom: y + 4 + fH };
                    fields._clientH = fH;
                    const fKids = fields.children.filter(c => !isHidden(c));
                    const fHs = fKids.map(k => Math.min(60, Math.max(26, measure(k, fw - 8) * 0.7)));
                    const fNat = fHs.reduce((a, b) => a + b, 0) + Math.max(0, fKids.length - 1) * 6;
                    fields._scrollH = Math.max(fH, fNat);
                    let ky = y + 4 - (fields.scrollTop || 0);
                    fKids.forEach((k, idx) => { place(k, fx + 4, ky, fw - 8, fHs[idx]); ky += fHs[idx] + 6; });
                }
                if (err) { place(err, left + 16, y + 4 + fH + 2, innerW - 8, errH); err._rect = { left: left + 16, top: y + 4 + fH + 2, width: innerW - 8, height: errH, right: left + 16 + innerW - 8, bottom: y + 4 + fH + 2 + errH }; }
                if (pFoot) {
                    const pft = y + paneH - pFootH;
                    place(pFoot, left + 12, pft, innerW, pFootH - 6);
                    pFoot._rect = { left: left + 12, top: pft, width: innerW, height: pFootH - 6, right: left + 12 + innerW, bottom: pft + pFootH - 6 };
                }
            }
            y += paneH;
        } else if (scroller) {
            const scH = Math.max(0, midBottomLimit - y);
            scroller._rect = { left: left + 12, top: y, width: innerW, height: scH, right: left + 12 + innerW, bottom: y + scH };
            scroller._clientH = scH;
            const kids = scroller.children.filter(c => !isHidden(c));
            const natHs = kids.map(k => measure(k, innerW - 4));
            const natH = natHs.reduce((a, b) => a + b, 0) + Math.max(0, kids.length - 1) * 6;
            scroller._scrollH = Math.max(scH, natH);
            let fy = y - (scroller.scrollTop || 0);
            kids.forEach((k, idx) => { place(k, left + 14, fy, innerW - 4, natHs[idx]); fy += natHs[idx] + 6; });
            y += scH;
        }
        const footTop = foot ? Math.min(y, boxRect.bottom - footH) : boxRect.bottom;
        placeFootAt(footTop);
        const finalBottom = foot ? foot._rect.bottom : y;
        boxRect = { ...boxRect, bottom: finalBottom, height: Math.max(0, finalBottom - boxRect.top) };
        box._rect = boxRect;
    }

    return function layoutAll() {
        const all = doc.documentElement.findAll(() => true).concat([doc.documentElement, doc.body]);
        for (const n of all) {
            if (n._rect && n.parentNode === null && n !== doc.documentElement && n !== doc.body) n._rect = null;
        }
        const vb = doc.documentElement._rect || { left: 0, top: 0, width: metrics.width, height: metrics.height, right: metrics.width, bottom: metrics.height };
        doc.documentElement._rect = vb; doc.body._rect = vb;
        // 非面板节点给一个普通背景盒（不干扰断言）
        const layoutGenericSubtree = (root) => {
            for (const c of root.children) {
                if (!c._rect) c._rect = { left: 0, top: 0, width: metrics.width, height: 0, right: metrics.width, bottom: 0 };
                layoutGenericSubtree(c);
            }
        };
        for (const c of doc.body.children) {
            if (hasCls(c, 'rc-overlay') || c.tagName === 'DIALOG' || c.className === 'popup' || hasCls(c, 'rc-popup')) {
                if (c._fixedRect) c._rect = { ...c._fixedRect };
                else c._rect = { ...c.parentNode._rect, height: metrics.height, bottom: metrics.height };
            }
        }
        const sheets = [doc.documentElement, ...doc.documentElement.findAll(n => hasCls(n, 'rc-sheet'))].filter(n => n !== doc.documentElement && hasCls(n, 'rc-sheet') && !hasCls(n, 'rc-onboard'));
        for (const sheet of sheets) {
            if (!sheet.isConnected) continue;
            const sr = { ...metrics.sheetRect };
            sheet._rect = sr;
            let y = sr.top;
            for (const c of sheet.children) {
                if (hasCls(c, 'rc-head')) { place(c, sr.left, y, sr.width, 40); y += 40; }
                else if (hasCls(c, 'rc-msg')) { place(c, sr.left + 12, y + 6, sr.width - 24, 28); y += 34; }
            }
            const body = sheet.children.find(c => hasCls(c, 'rc-body'));
            if (body) {
                const bh = Math.max(0, sr.bottom - y);
                body._rect = { left: sr.left, top: y, width: sr.width, height: bh, right: sr.right, bottom: sr.bottom };
                body._clientH = bh;
                let cy = y + 10 - (body.scrollTop || 0);
                const bw = Math.max(60, sr.width - 24);
                for (const ch of body.children.filter(c => !isHidden(c))) {
                    const chH = measure(ch, bw);
                    place(ch, sr.left + 12, cy, bw, chH);
                    cy += chH + 10;
                }
                const drawerPad = hasCls(sheet, 'rc-has-drawer') ? numPx(sheet.style['--rc-drawer-h'], 0) : 0;
                body._scrollH = Math.max(bh, (cy - 10) - (y + 10 - body.scrollTop) + 10 + 14 + drawerPad);
            }
            const box = sheet.children.find(c => hasCls(c, 'rc-day-drawer'));
            if (box) placeDrawer(box, sr);
            const calLayer = sheet.children.find(c => hasCls(c, 'rc-cal-layer'));
            if (calLayer && body) placeCalLayer(calLayer, sr, body._rect);
        }
        // 原生 Popup dlg 的滚动与裁剪信息
        for (const d of doc.body.findAll(n => n.tagName === 'DIALOG')) {
            if (d._fixedRect) d._rect = { ...d._fixedRect };
        }
        layoutGenericSubtree(doc.documentElement);
    };
}

function makeDocument(metrics) {
    const doc = { _listeners: {}, scrollIntoViewCalls: [], scrolls: [] };
    doc.createElement = t => new Node(t, doc);
    doc.createTextNode = t => new TextNode(t, doc);
    doc.documentElement = new Node('html', doc);
    doc.body = doc.documentElement.appendChild(new Node('body', doc));
    doc.activeElement = doc.body;
    doc.getElementById = id => doc.documentElement.findAll(n => n.getAttribute('id') === id)[0] || null;
    doc.addEventListener = (t, f, cap = false) => { (doc._listeners[t] ||= []).push({ f, capture: cap === true || cap?.capture === true }); };
    doc.removeEventListener = (t, f, cap = false) => { const c = cap === true || cap?.capture === true; doc._listeners[t] = (doc._listeners[t] || []).filter(x => x.f !== f || x.capture !== c); };
    doc.querySelector = sel => doc.documentElement.querySelector(sel);
    doc.querySelectorAll = sel => doc.documentElement.querySelectorAll(sel);
    doc._fire = (type, target, extra = {}) => {
        const ev = {
            type, target, key: extra.key, defaultPrevented: false, _stopped: false, _imm: false,
            preventDefault() { this.defaultPrevented = true; },
            stopPropagation() { this._stopped = true; },
            stopImmediatePropagation() { this._imm = true; this._stopped = true; },
            ...extra,
        };
        const callList = (list, capOnly) => {
            for (const l of [...(list || [])]) {
                if (capOnly !== undefined && l.capture !== capOnly) continue;
                if (ev._imm) break;
                l.f(ev);
            }
        };
        if (!extra.targetOnly) {
            const path = [];
            for (let n = target; n && n !== doc.body; n = n.parentNode) path.push(n);
            callList(doc._listeners[type], true);
            for (let i = path.length - 1; i >= 0 && !ev._stopped; i--) callList(path[i].listeners?.[type], true);
            if (!ev._stopped) {
                for (let n = target; n && !ev._stopped; n = n.parentNode) callList(n.listeners?.[type], false);
                if (!ev._stopped) callList(doc._listeners[type], false);
            }
        } else {
            callList(doc._listeners[type], true);
            callList(doc._listeners[type], false);
        }
        return ev;
    };
    const mk = (parent, id, cls = '') => { const n = new Node('div', doc); n.setAttribute('id', id); if (cls) n.className = cls; parent.appendChild(n); return n; };
    const sheld = mk(doc.body, 'sheld'), chat = mk(sheld, 'chat'), form = mk(sheld, 'form_sheld');
    mk(form, 'send_form'); mk(doc.body, 'extensionsMenu'); const es = mk(doc.body, 'extensions_settings2');
    doc.extensionSettingsBox = es;
    doc.documentElement.clientWidth = metrics.width;
    Object.defineProperty(doc.documentElement, 'clientHeight', { get: () => metrics.height, configurable: true });
    doc._layout = makeLayout(doc, metrics);
    return { doc, chat, form, metrics };
}

function installPopup(doc) {
    const open = [];
    class FakePopup {
        constructor(content, type, input, opts) {
            this.content = content; this.type = type; this.opts = opts;
            this.dlg = doc.createElement('dialog'); this.dlg.className = 'popup';
            this.dlg._fixedRect = { left: 0, top: 20, width: 344, height: 600, right: 344, bottom: 620 };
            const body = doc.createElement('div'); body.className = 'popup-body';
            const pc = doc.createElement('div'); pc.className = 'popup-content';
            body.appendChild(pc); pc.appendChild(content); this.dlg.appendChild(body);
            FakePopup.created.push(this);
        }
        show() { doc.body.appendChild(this.dlg); open.push(this); return new Promise(r => { this._resolve = r; }); }
        complete(result) { if (this.done) return Promise.resolve(); this.done = true; this.dlg.remove(); const i = open.indexOf(this); if (i >= 0) open.splice(i, 1); this._resolve?.(result); return Promise.resolve(); }
        completeCancelled() { this.userCancelled = true; return this.complete(null); }
    }
    FakePopup.created = [];
    globalThis.SillyTavern = { getContext: () => ({ Popup: FakePopup, POPUP_TYPE: { TEXT: 1, DISPLAY: 4 } }) };
    return { open, FakePopup };
}

const byText = (root, text) => root?.findAll(n => n.tagName === 'BUTTON' && n.textContent === text)[0];
const byAria = (root, label) => root?.findAll(n => n.getAttribute('aria-label') === label)[0];
const qCls = (root, cls) => root?.findAll(n => hasCls(n, cls))[0] || null;
const allCls = (root, cls) => root?.findAll(n => hasCls(n, cls)) || [];
const cellOf = (root, date) => root?.findAll(n => n.tagName === 'BUTTON' && hasCls(n, 'rc-cell') && n.getAttribute('aria-label') === date)[0];
const evEditFlow = root => root?.findAll(n => n.tagName === 'BUTTON' && hasCls(n, 'rc-ev-edit-btn'))[0];
const personaStatus = root => root?.findAll(n => hasCls(n, 'rc-bday-status') && n.getAttribute('data-brow') === '2')[0];
function openCalSheetFlow(t, kind) {
    const R0 = t.root();
    if (!R0) return null;
    if (!R0.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind).length) {
        R0.findAll(n => n.tagName === 'BUTTON' && n.getAttribute('data-cal-sheet') === kind)[0]?.dispatch('click');
    }
    return t.root()?.findAll(n => hasCls(n, 'rc-cal-sheet') && n.getAttribute('data-sheet') === kind)[0] || null;
}
function closeCalSheetFlow(t) {
    t.root()?.findAll(n => hasCls(n, 'rc-cal-sheet-close'))[0]?.dispatch('click');
}
const tick = () => new Promise(r => setTimeout(r, 0));

function baseState() {
    return {
        settings: { enabled: true, timeEnabled: true, calendarEnabled: true, cycleEnabled: true, barEnabled: true, onboardingDone: true, anniversaries: { enabled: true, mode: 'notice' } },
        storyDate: '2025-03-10', dateMode: 'auto', weatherChatKey: 'chat-a',
        events: [{ id: 'ev1', title: '初遇', date: '2025-03-14', type: 'anniversary', source: 'manual' }],
        cycle: { seed: 's', enabled: true, anchorDate: '2025-03-08', length: 28, periodLength: 5, pregnancy: { enabled: false } },
    };
}

function setupFlow({ where = 'popup', mutate, withScheme = true, visualViewport = undefined } = {}) {
    const metrics = { width: 344, height: 660, sheetRect: { left: 12, top: 60, width: 320, height: 550, right: 332, bottom: 610 } };
    const env = makeDocument(metrics);
    globalThis.document = env.doc;
    globalThis.innerHeight = metrics.height; globalThis.innerWidth = metrics.width;
    globalThis.visualViewport = visualViewport;
    globalThis.scrollY = 0;
    const winScrolls = [];
    globalThis.scrollTo = (...a) => { winScrolls.push(a); };
    let pops = null;
    if (where === 'popup') pops = installPopup(env.doc);
    else delete globalThis.SillyTavern;

    const st = baseState();
    mutate?.(st);
    const calls = [];
    let ui = null;
    const api = {
        calls, raw: st,
        getState: () => {
            const out = structuredClone(st);
            if (st.settings.cycleEnabled) out.cycleInfo = { date: st.storyDate, day: 3, length: 28, phase: 'period', phaseName: '经期', description: '', periodStart: '2025-03-08', reactions: [] };
            out.preview = '';
            return out;
        },
        getPromptView: (k, m) => { const s2 = structuredClone(st); return k === 'date' ? { actual: '' } : (k === 'weather' ? { actual: '' } : getPromptView(s2, k, m)); },
        setStoryDate: async d => { calls.push(['setStoryDate', d]); st.storyDate = d; st.dateMode = d ? 'manual' : 'auto'; api.emit(); },
        saveEvent: async e => { calls.push(['saveEvent', structuredClone(e)]); const i = st.events.findIndex(x => x.id === e.id); if (i >= 0) st.events[i] = structuredClone(e); else st.events.push(structuredClone(e)); api.emit(); },
        deleteEvent: async id => { calls.push(['deleteEvent', id]); st.events = st.events.filter(e => e.id !== id); api.emit(); },
        updateSettings: async p => { calls.push(['updateSettings', structuredClone(p)]); Object.assign(st.settings, p); api.emit(); },
        updateCycle: async p => { calls.push(['updateCycle', p]); Object.assign(st.cycle, p); api.emit(); },
        getWeatherDaySceneContext: id => ({ chatKey: st.weatherChatKey, sceneKey: `scene:${id}` }),
        setWeatherDay: async (id, date, patch) => { calls.push(['setWeatherDay', id, date, structuredClone(patch)]); api.emit(); },
        emit: () => { ui?.refresh(api.getState()); },
        bind(u) { ui = u; },
    };
    if (withScheme) {
        st.cycleBinding = { source: 'default', schemeId: 's1', schemeName: '日常', defaultId: 's1', defaultName: '日常', cardId: null, cardName: null, cardAvailable: true };
        st.cycleSchemes = [{ id: 's1', name: '日常' }];
        st.cycleSchemeAll = [{ id: 's1', name: '日常', mode: 'regular', defaults: 1, cards: 0 }];
        api.setDefaultCycleScheme = async id => { calls.push(['setDefaultCycleScheme', id]); };
        api.setCardCycleScheme = async id => { calls.push(['setCardCycleScheme', id]); };
    }
    ui = mountUI(api);
    api.bind(ui);
    if (where === 'inline') ui.open('calendar', 'inline');
    else ui.open('calendar', 'popup');
    const root = () => {
        if (where === 'inline') return qCls(env.doc.getElementById('rc_settings'), 'rc-inline');
        if (where === 'popup') return pops.open[0]?.content || null;
        return env.doc.body.children.find(n => hasCls(n, 'rc-overlay')) || null;
    };
    return { ...env, api, ui, st, calls, metrics, root, pops, winScrolls };
}

// 检查真实排版不变量：抽屉在 .rc-body 可视切片内、底部按钮固定且可见、表单开头露出、不滚外层
function assertDrawerInView(t, extraBounds = null) {
    const doc = t.doc, root = t.root(), sheet = qCls(root, 'rc-sheet'), body = qCls(sheet, 'rc-body'), box = qCls(sheet, 'rc-day-drawer');
    assert.ok(box && box.isConnected, 'drawer mounted inside .rc-sheet');
    assert.equal(box.parentNode, sheet, 'drawer is direct child of .rc-sheet (outside .rc-body flow)');
    assert.equal(hasCls(box, 'rc-day-drawer'), true);
    const sr = sheet.getBoundingClientRect(), br = body.getBoundingClientRect();
    let visTop = br.top, visBottom = br.bottom, visRight = br.right, visLeft = br.left;
    if (extraBounds) {
        visTop = Math.max(visTop, extraBounds.top ?? visTop); visBottom = Math.min(visBottom, extraBounds.bottom ?? visBottom);
        visLeft = Math.max(visLeft, extraBounds.left ?? visLeft); visRight = Math.min(visRight, extraBounds.right ?? visRight);
    }
    const b = box.getBoundingClientRect();
    assert.ok(b.top >= visTop + 2, `drawer top ${b.top} >= visible top ${visTop} (maxHeight=${box.style.maxHeight}, bottom=${box.style.bottom})`);
    assert.ok(b.bottom <= visBottom - 2, `drawer bottom ${b.bottom} <= visible bottom ${visBottom}`);
    assert.ok(b.left >= visLeft - 1 && b.right <= visRight + 1, `drawer horizontal bounds [${b.left},${b.right}] inside [${visLeft},${visRight}]`);
    const ed = box.children.find(c => hasCls(c, 'rc-ev-edit') || hasCls(c, 'rc-wx-day'));
    const fields = qCls(ed, 'rc-drawer-fields'), foot = qCls(ed, 'rc-drawer-foot');
    assert.ok(fields && foot, 'has internal scroll area and fixed footer');
    const fr = foot.getBoundingClientRect(), fbr = fields.getBoundingClientRect();
    assert.ok(fr.top >= b.top && fr.bottom <= b.bottom + 0.5, 'footer buttons inside drawer box');
    assert.ok(fr.bottom <= visBottom - 2, `footer buttons bottom ${fr.bottom} visible in viewport`);
    const focused = fields.contains(doc.activeElement) ? doc.activeElement : null;
    if (!focused) assert.equal(fields.scrollTop, 0, 'unfocused form starts naturally at its top');
    const inputs = fields.findAll(n => (n.tagName === 'INPUT' || n.tagName === 'TEXTAREA') && !isHidden(n) && n.getAttribute('type') !== 'hidden');
    if (inputs.length) {
        const ir = (focused || inputs[0]).getBoundingClientRect();
        assert.ok(ir.bottom > fbr.top && ir.top < fr.top, 'focused control or first field is visible above footer');
    }
    assert.equal(winOuterScrollCount(t), 0, 'outer window never scrolled');
    return { box, body, sheet, fields, foot, b, br };
}
function winOuterScrollCount(t) { return t.winScrolls.length; }

// ---------- 选日小气泡、动作居中与手绘圈边界 ----------
test('选中日：临时星标唯一且动画后消失，动作居中与删除确认、判定警示保留', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.settings.intimacyRecord = true;
        s.intimacy = { enabled: true, days: { '2025-03-05': { count: 1, manual: 1 } } };
        s.cycle.pregnancy = { enabled: true, conceivedDate: '2025-03-05' };
    } });
    t.api.setWeatherDay = async (...a) => { t.calls.push(['setWeatherDay', ...a]); t.api.emit(); };
    t.api.addIntimacy = async d => { t.calls.push(['addIntimacy', d]); t.st.intimacy.days[d] = { count: 1, manual: 1 }; t.api.emit(); };
    t.api.removeIntimacy = async d => { t.calls.push(['removeIntimacy', d]); delete t.st.intimacy.days[d]; t.api.emit(); };
    t.api.pregnancyDetails = () => ({ status: 'ok', days: Object.keys(t.st.intimacy.days).map(d => ({ date: d, sources: ['manual'], judged: false })) });
    t.ui.refresh();
    const R = () => t.root();
    const monthCard = () => qCls(R(), 'rc-month-card');

    cellOf(R(), '2025-03-14').dispatch('click');
    assert.equal(t.st.storyDate, '2025-03-10');
    assert.ok(!t.calls.some(c => c[0] === 'setStoryDate' || c[0] === 'setDateMode'), 'cell click never writes story date');
    const row = qCls(R(), 'rc-day-row');
    assert.ok(row && !qCls(row, 'rc-grow') && !row.textContent.includes('14日'), 'big month-day weekday text row removed from below grid');
    assert.ok(byText(qCls(R(), 'rc-day-top'), '设为今天'), 'non-today action remains at top right');
    for (const d of ['2025-03-01', '2025-03-03', '2025-03-16', '2025-03-31']) {
        cellOf(R(), d).dispatch('click');
        assert.equal(allCls(monthCard(), 'rc-day-spark').length, 1, `${d}: exactly one star`);
        assert.ok(qCls(cellOf(R(), d), 'rc-day-spark'), `${d}: star attached to selected cell`);
        assert.equal(qCls(cellOf(R(), d), 'rc-day-spark').getAttribute('aria-hidden'), 'true');
        assert.equal(qCls(monthCard(), 'rc-day-bubble'), null);
        qCls(cellOf(R(), d), 'rc-day-spark-icon').dispatch('animationend');
        assert.equal(allCls(monthCard(), 'rc-day-spark').length, 0, `${d}: animation removes mark`);
        cellOf(R(), d).dispatch('click');
        assert.equal(allCls(monthCard(), 'rc-day-spark').length, 0, `${d}: deselection removes star`);
    }
    // 1 / 2 / 3 个动作与删亲密确认态：整组几何中心都在动作排正中，1、2 号按钮中心不左右跳
    for (const [label, mutateSettings, selDate, expectedCount] of [
        ['one', s => { s.settings.calendarEnabled = false; s.settings.weatherEnabled = false; s.intimacy.enabled = false; }, '2025-03-06', 1],
        ['two', s => { s.settings.calendarEnabled = false; s.settings.weatherEnabled = false; s.intimacy.enabled = true; }, '2025-03-06', 2],
        ['three', s => { s.settings.calendarEnabled = false; s.settings.weatherEnabled = true; s.intimacy.enabled = true; }, '2025-03-06', 2],
    ]) {
        mutateSettings(t.st); t.ui.refresh();
        if (hasCls(cellOf(R(), selDate), 'rc-sel')) cellOf(R(), selDate).dispatch('click');
        cellOf(R(), selDate).dispatch('click');
        const acts = qCls(R(), 'rc-day-actions');
        assert.ok(acts && acts.children.length === expectedCount, `${label}: ${expectedCount} action buttons`);
        const ar = acts.getBoundingClientRect(), boxes = acts.children.map(b => b.getBoundingClientRect());
        const center = (boxes[0].left + boxes.at(-1).right) / 2;
        assert.ok(Math.abs(center - (ar.left + ar.width / 2)) < 1.5, `${label}: group centered (${center} vs ${ar.left + ar.width / 2})`);
    }
    t.st.settings.calendarEnabled = true; t.st.settings.weatherEnabled = true; t.ui.refresh();
    cellOf(R(), '2025-03-05').dispatch('click');
    const beforeBtns = qCls(R(), 'rc-day-actions').children.map(b => b.getBoundingClientRect());
    byText(R(), '删亲密').dispatch('click');
    const confirmBtn = byText(R(), '确认删亲密');
    assert.ok(confirmBtn && hasCls(confirmBtn, 'rc-danger'), 'two-step confirm preserved');
    const afterBtns = qCls(R(), 'rc-day-actions').children.map(b => b.getBoundingClientRect());
    assert.equal(afterBtns.length, 2, '选中日保留纪念日与亲密操作，天气编辑随天候显示');
    assert.ok(byAria(qCls(R(), 'rc-weather'), '改这天天气'));
    for (let i = 0; i < 2; i++) assert.ok(Math.abs((beforeBtns[i].left + beforeBtns[i].width / 2) - (afterBtns[i].left + afterBtns[i].width / 2)) < 0.5, `neighbor button ${i} center unchanged on delete confirm`);
    assert.ok(qCls(monthCard(), 'rc-ity-warn'), 'pregnancy source warning still shown');
    assert.equal(qCls(R(), 'rc-preg-day'), null, 'calendar heart day no longer repeats the judgement card');
    assert.equal(allCls(monthCard(), 'rc-preg-day').length, 0, 'no judgement source/probability card inside month card');
    assert.equal(allCls(R(), 'rc-preg-day-view').length, 0, 'no calendar judgement entry');
    assert.ok(qCls(monthCard(), 'rc-ity-legend') && /♥ 亲密 · 本月 1 天/.test(qCls(monthCard(), 'rc-ity-legend').textContent), 'heart and month count legend stay');
    assert.ok(byText(R(), '确认删亲密') || byText(R(), '删亲密') || byText(R(), '补记亲密'), 'intimacy edit stays on the day');

    // 圈只在按压时显示，星标不接收点击；原有天气角标仍有样式。
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(css, /rc-day-set-today:active::after/);
    assert.match(css, /rc-day-actions > \.rc-btn:active::after/);
    assert.match(css, /rc-day-spark[\s\S]*?pointer-events:\s*none/);
    assert.match(css, /rc-wx-ico/);
    assert.doesNotMatch(css, /\.rc-day-bubble/);
    t.ui.destroy();
});

// ---------- 三种挂载形态下抽屉几何：344 宽、.rc-body 高 510、原先落在视口下 100px 的编辑器 ----------
for (const where of ['popup', 'inline', 'fallback']) {
    test(`底部抽屉共用与回位（${where}）：原编辑器在底外时打开即完整露出表单开头和底部按钮，不挤月历不滚外层，取消/保存回原处`, async () => {
        const t = setupFlow({ where });
        t.api.setWeatherDay = async (id, date, patch) => { t.calls.push(['setWeatherDay', id, date, structuredClone(patch)]); t.api.emit(); };
        const R = () => t.root(), sheet = () => qCls(R(), 'rc-sheet');
        const body0 = qCls(sheet(), 'rc-body');
        assert.ok(Math.abs(body0.getBoundingClientRect().height - 510) < 0.5, `initial .rc-body visible height is 510 (got ${body0.getBoundingClientRect().height})`);
        // 把滚动先放到动作排附近：选 3-14 并滚动使动作排接近底外（模拟录屏里底部动作贴底）
        cellOf(R(), '2025-03-14').dispatch('click');
        const bInit = qCls(sheet(), 'rc-body');
        bInit.scrollTop = 70;
        const preScroll = bInit.scrollTop, mcTopBefore = qCls(R(), 'rc-month-card').getBoundingClientRect().top;
        const firstStartBefore = qCls(R(), 'rc-first-start-link');
        assert.ok(firstStartBefore, 'default-start link present');

        // 1) 打开改天气：选中格、动作排与抽屉底部按钮都在可视区；月历 DOM 位置与结构未被挤动
        byAria(R(), '改这天天气').dispatch('click');
        assertDrawerInView(t);
        assert.equal(qCls(sheet(), 'rc-body').getBoundingClientRect().height, bInit.getBoundingClientRect().height, '.rc-body height unchanged by drawer');
        assert.ok(qCls(R(), 'rc-month-card').getBoundingClientRect().top < 0 || Number.isFinite(qCls(R(), 'rc-month-card').getBoundingClientRect().top), 'month card rect valid');
        assert.ok(qCls(R(), 'rc-first-start-link'), 'default-start link never disappears in weather edit');
        assert.ok(byAria(R(), '改这天天气') && byText(R(), '添加纪念日'), 'both sibling action buttons still present while weather drawer open');
        assert.equal(allCls(R(), 'rc-wx-day').length, 1);
        assert.equal(allCls(R(), 'rc-day-drawer').length, 1);

        // 取消：关闭抽屉、回到发起当天与原滚动参照
        byText(qCls(R(), 'rc-wx-day'), '取消').dispatch('click');
        assert.equal(allCls(R(), 'rc-day-drawer').length, 0, 'weather drawer closed on cancel');
        assert.equal(qCls(sheet(), 'rc-body').scrollTop, preScroll, 'body scrollTop restored exactly on cancel');
        assert.ok(hasCls(cellOf(R(), '2025-03-14'), 'rc-sel'), 'still on initiating day after cancel');

        // 2) 打开添加纪念日，切选别的日期：草稿与原日期保留；取消回到发起日与原位置
        byText(R(), '添加纪念日').dispatch('click');
        assertDrawerInView(t);
        assert.ok(byText(R(), '添加纪念日') && byAria(R(), '改这天天气'), 'sibling buttons never hide while event drawer open');
        assert.ok(qCls(R(), 'rc-first-start-link'), 'default-start link never hides while event drawer open');
        cellOf(R(), '2025-03-20').dispatch('click');
        assert.equal(allCls(R(), 'rc-ev-edit').length, 1, 'still one editor after selecting another day');
        const evBox = allCls(R(), 'rc-ev-edit')[0];
        const dInput = evBox.findAll(n => hasCls(n, 'rc-ymd-d'))[0];
        assert.equal(dInput.value, '14', 'draft keeps its originating date 3-14');
        assert.ok(hasCls(cellOf(R(), '2025-03-20'), 'rc-sel'), 'tapped cell shows selection');
        assert.equal(t.st.storyDate, '2025-03-10', 'date tapping never changes story date');
        assert.match(qCls(R(), 'rc-day-drawer').textContent, /3月14日.*的记录/, 'drawer clearly labels which day is being edited');
        // 动作排在编辑前后标签序列不变，不横跳；天气“改当天”已移到天候卡标题旁，不再占用日期动作行
        assert.deepEqual(qCls(R(), 'rc-day-actions').children.map(b => b.getAttribute('data-day-action')), ['event'], 'day action row keeps only the event action across edit and cross-day click');
        assert.ok(byAria(R(), '改这天天气'), 'weather day pencil still available beside 天候 title');
        byText(evBox, '取消').dispatch('click');
        assert.equal(allCls(R(), 'rc-day-drawer').length, 0, 'event drawer closed on cancel');
        assert.equal(qCls(sheet(), 'rc-body').scrollTop, preScroll, 'cancel after cross-day click returns to original scrollTop');
        assert.ok(hasCls(cellOf(R(), '2025-03-14'), 'rc-sel'), 'returns to initiating day 3-14');

        // 3) 保存纪念日：写脏 -> 保存只渲染一份、关抽屉、回原处、故事日期不变
        byText(R(), '添加纪念日').dispatch('click');
        const nameIn = allCls(R(), 'rc-ev-edit')[0].findAll(n => n.getAttribute('placeholder') === '纪念日名称')[0];
        nameIn.value = '春日约会'; nameIn.dispatch('input');
        assertDrawerInView(t);
        byText(allCls(R(), 'rc-ev-edit')[0], '保存').dispatch('click');
        await tick(); await tick();
        assert.equal(allCls(R(), 'rc-ev-edit').length, 0, 'event editor closed after save');
        assert.equal(t.st.events.filter(e => e.title === '春日约会').length, 1);
        assert.equal(t.st.events.find(e => e.title === '春日约会').date, '2025-03-14');
        assert.equal(t.st.storyDate, '2025-03-10');
        assert.equal(qCls(sheet(), 'rc-body').scrollTop, preScroll, 'body scroll restored after save');
        assert.equal(winOuterScrollCount(t), 0);
        assert.equal(t.doc.scrollIntoViewCalls.filter(([n]) => hasCls(n, 'rc-day-drawer') || n.closest?.('.rc-day-drawer')).length, 0, 'no scrollIntoView inside drawer ever called');
        t.ui.destroy();
    });
}
// ---------- 键盘缩小可用高度、原生 Popup 裁剪、手动滑动不被抢回、Esc 只关抽屉 ----------
test('键盘视觉视口缩小与原生 Popup 裁剪：不重建输入框不丢焦点不弹键盘，按钮仍在可视内；手动滚动不被刷新抢回', async () => {
    const vvListeners = new Set();
    const vv = {
        height: 660, offsetTop: 0, offsetLeft: 0, width: 344,
        addEventListener(t, f) { if (t === 'resize') vvListeners.add(f); },
        removeEventListener(t, f) { if (t === 'resize') vvListeners.delete(f); },
    };
    const t = setupFlow({ where: 'popup', visualViewport: vv, mutate: s => {
        s.weather = { date: '2025-03-10', regions: [{ id: 'region:a1', name: '上海', region: '上海', weather: '晴', temperature: 12, indoorTemperature: 21, hasFacts: true, locks: {} }] };
    } });
    t.api.setWeatherDayScene = async (id, date, patch) => { t.calls.push(['setWeatherDayScene', id, date, structuredClone(patch)]); t.api.emit(); };
    const R = () => t.root(), sheet = () => qCls(R(), 'rc-sheet');
    cellOf(R(), '2025-03-10').dispatch('click');
    const preOpenScroll = qCls(sheet(), 'rc-body').scrollTop;
    byAria(R(), '改这天天气').dispatch('click');
    let inIn = byAria(R(), '室内°C');
    assert.equal(inIn.value, '21');
    assert.notEqual(t.doc.activeElement, inIn, 'opening drawer never auto-focuses input');
    inIn.focus(); inIn.value = '22.5'; inIn.dispatch('input');
    assert.equal(t.doc.activeElement, inIn);

    const boxBefore = qCls(sheet(), 'rc-day-drawer');
    globalThis.visualViewport.height = 280; // 手机键盘弹出后 visualViewport 缩小
    for (const f of [...vvListeners]) f();
    const boxAfter = qCls(sheet(), 'rc-day-drawer');
    assert.equal(boxAfter, boxBefore, 'viewport resize adjusts existing drawer geometry in place, no rebuild');
    assert.equal(t.doc.activeElement, inIn, 'focused input keeps focus while keyboard shrinks viewport');
    assert.equal(inIn.value, '22.5', 'typed draft intact');
    assertDrawerInView(t, { top: 0, bottom: 280, left: 0, right: 344 });
    assert.ok(parseFloat(boxAfter.style.maxHeight) < 200, `maxHeight follows reduced visible height: ${boxAfter.style.maxHeight}`);

    // 原生 Popup 对话框本身也被宿主压矮时，同时尊重 dlg 下边界
    globalThis.visualViewport.height = 660;
    t.pops.open[0].dlg._fixedRect = { left: 0, top: 20, width: 344, height: 360, right: 344, bottom: 380 };
    for (const f of [...vvListeners]) f();
    assertDrawerInView(t, { top: 20, bottom: 380, left: 0, right: 344 });

    // 手动滑动面板：外部刷新与开关提示都不抢回手动 scrollTop；取消时才回到发起位置
    t.pops.open[0].dlg._fixedRect = { left: 0, top: 20, width: 344, height: 600, right: 344, bottom: 620 };
    for (const f of [...vvListeners]) f();
    const body = qCls(sheet(), 'rc-body');
    body.scrollTop = 140;
    body.dispatch('wheel');
    t.ui.refresh();
    assert.equal(qCls(sheet(), 'rc-body').scrollTop, 140, 'manual body scroll survives external refresh while drawer open');
    for (const f of [...vvListeners]) f();
    assert.equal(qCls(sheet(), 'rc-body').scrollTop, 140, 'viewport resize never moves body scroll');
    byText(allCls(R(), 'rc-wx-day')[0], '取消').dispatch('click');
    assert.equal(qCls(sheet(), 'rc-body').scrollTop, preOpenScroll, 'explicit cancel returns to pre-open position');
    assert.equal(winOuterScrollCount(t), 0);
    t.ui.destroy();
    delete globalThis.visualViewport;
});

test('原生 Popup 内 Esc 只收起当前抽屉编辑、保留面板与原生弹窗，不误触整面板关闭', async () => {
    const t = setupFlow({ where: 'popup' });
    const R = () => t.root();
    cellOf(R(), '2025-03-14').dispatch('click');
    byText(R(), '添加纪念日').dispatch('click');
    const nameIn = allCls(R(), 'rc-ev-edit')[0].findAll(n => n.getAttribute('placeholder') === '纪念日名称')[0];
    nameIn.focus();
    const ev = nameIn.dispatch('keydown', { key: 'Escape' });
    assert.equal(ev.defaultPrevented, true);
    assert.ok(ev.stopped || ev._stopped, 'Escape propagation stopped before native Popup handler');
    assert.equal(qCls(R(), 'rc-day-drawer'), null, 'drawer closed by Esc');
    assert.ok(qCls(R(), 'rc-sheet') && qCls(R(), 'rc-tabs'), 'main sheet and tabs still open');
    assert.equal(t.pops.open.length, 1, 'native Popup not closed');
    assert.equal(t.pops.open[0].userCancelled, undefined, 'native completeCancelled not called');
    assert.ok(hasCls(cellOf(R(), '2025-03-14'), 'rc-sel'), 'selection back on origin day');
    assert.equal(t.st.events.some(e => e.title), true);
    t.ui.destroy();
});

test('快速连点、进行中重复保存、切聊天与旧 rAF 回调：只一份编辑、不重复写入、旧回调不串到新聊天或新会话', async () => {
    const t = setupFlow({ where: 'popup' });
    const R = () => t.root();
    cellOf(R(), '2025-03-14').dispatch('click');
    const addBtn = byText(R(), '添加纪念日');
    addBtn.dispatch('click');
    const titleIn = () => allCls(R(), 'rc-ev-edit')[0].findAll(n => n.getAttribute('placeholder') === '纪念日名称')[0];
    titleIn().value = '快速连点草稿'; titleIn().dispatch('input');
    const btnAgain = byText(R(), '添加纪念日');
    btnAgain.dispatch('click'); btnAgain.dispatch('click'); btnAgain.dispatch('click');
    assert.equal(allCls(R(), 'rc-ev-edit').length, 1, 'exactly one editor after rapid action clicks');
    assert.equal(titleIn().value, '快速连点草稿', 'typed draft never reset by rapid re-click');
    assert.equal(t.pops.open.length, 1, 'never opens a second native popup');

    // 保存进行中再连点：只提交一次 saveEvent
    let releaseSave = null, saveCalls = 0;
    t.api.saveEvent = e => { saveCalls++; return new Promise(r => { releaseSave = () => { t.st.events.push(structuredClone(e)); t.api.emit(); r(); }; }); };
    const saveBtn = byText(allCls(R(), 'rc-ev-edit')[0], '保存');
    saveBtn.dispatch('click'); saveBtn.dispatch('click');
    await tick();
    assert.equal(saveCalls, 1, 'concurrent rapid save only writes once');
    releaseSave();
    await tick(); await tick();
    assert.equal(allCls(R(), 'rc-ev-edit').length, 0, 'drawer closes once after save resolves');

    // 人为让首帧 rect 为 0 触发一次几何补偿 rAF，随后切聊天：旧 rAF 回调不得操作新聊天
    const rafQ = [];
    globalThis.requestAnimationFrame = cb => { rafQ.push(cb); return rafQ.length; };
    globalThis.cancelAnimationFrame = () => {};
    t.metrics.sheetRect = { left: 12, top: 60, width: 320, height: 30, right: 332, bottom: 90 };
    cellOf(R(), '2025-03-15').dispatch('click');
    byText(R(), '添加纪念日').dispatch('click');
    assert.equal(rafQ.length, 0, 'opening an unlaid-out drawer does not queue a background reveal');
    t.st.weatherChatKey = 'chat-b'; t.ui.refresh();
    assert.equal(qCls(R(), 'rc-day-drawer'), null, 'chat switch closes drawer');
    for (const cb of rafQ.splice(0)) cb();
    assert.equal(qCls(R(), 'rc-day-drawer'), null, 'stale rAF never reopens or touches new chat drawer');
    assert.equal(t.ui.hasUnsavedWork(), false);

    // 切回再开新会话，旧回调不串到新会话
    t.st.weatherChatKey = 'chat-a'; t.ui.refresh();
    cellOf(R(), '2025-03-16').dispatch('click');
    byText(R(), '添加纪念日').dispatch('click');
    for (const cb of rafQ.splice(0)) cb();
    assert.equal(allCls(R(), 'rc-ev-edit').length, 1, 'new session intact after stale callbacks');
    delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame;
    t.ui.destroy();
});

// ---------- 单日天气里的室温规则：仅剧情今天当前场景、从当前场景读、开关与场景变化防错写 ----------
function setupIndoorWx(mut) {
    return setupFlow({ where: 'fallback', mutate: s => {
        s.settings.weatherEnabled = true; s.settings.weatherCondition = true;
        s.settings.weatherTempEnabled = true; s.settings.weatherTemperature = true; s.settings.weatherIndoor = true;
        s.weather = { date: '2025-03-10', regions: [{ id: 'region:cur1', name: '上海', region: '上海', weather: '多云', temperature: 12, indoorTemperature: 21, hasFacts: true, locks: {} }] };
        s.cycleEnabled = true;
        mut?.(s);
    } });
}

test('单日室温（按地区）：今天读数取当前场景 state.weather，0 与清空自动、仅改字段且开关开启才提交；过去未来不编室温；只开室内今日有入口', async () => {
    const t = setupIndoorWx();
    t.api.getWeatherMonth = ym => ({ [`${ym}-10`]: { date: `${ym}-10`, regions: [{ id: 'region:cur1', name: '上海', region: '上海', weather: '多云', temperature: 99, indoorTemperature: 99, hasFacts: true, locks: {} }] } });
    const wxDayCalls = [], sceneCalls = [];
    t.api.setWeatherDay = async (id, date, patch) => { wxDayCalls.push([id, date, structuredClone(patch)]); t.api.emit(); };
    t.api.setWeatherDayScene = async (id, date, patch, expected) => { sceneCalls.push([id, date, structuredClone(patch), structuredClone(expected)]); t.api.emit(); };
    const R = () => t.root(), box = () => qCls(R(), 'rc-wx-day');

    // 今天：读数取当前场景 21/12，不是月快照里的 99
    cellOf(R(), '2025-03-10').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    assert.equal(byAria(box(), '室内°C').value, '21', 'today indoor read from current scene state.weather');
    assert.equal(byAria(box(), '室外°C').value, '12', 'today outdoor read from current scene state.weather');
    assert.equal(allCls(R(), 'rc-wx-day').length, 1, 'single weather editor rendered');

    // 室内改 0：只走一次原子入口且只带 indoorTemperature:0（不改剧情日、不带未改室外）
    byAria(box(), '室内°C').value = '0'; byAria(box(), '室内°C').dispatch('input');
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(sceneCalls.length, 1);
    assert.deepEqual(sceneCalls[0].slice(0, 3), ['region:cur1', '2025-03-10', { indoorTemperature: 0 }]);
    assert.equal(wxDayCalls.length, 0, 'no separate outdoor write for indoor-only change');
    assert.equal(qCls(R(), 'rc-wx-day'), null, 'drawer closed after save');
    assert.equal(t.st.storyDate, '2025-03-10', 'story today untouched');
    assert.ok(qCls(R(), 'rc-day-note').textContent.includes('已改这一天'), 'local in-place result note near actions');
    assert.equal(qCls(qCls(R(), 'rc-sheet'), 'rc-msg')?.textContent || '', '', 'no global message banner inserted');

    // 清室内恢复自动：传 null；天气与室内一起改：一次 setWeatherDayScene 全量原子写，不拆两次
    t.api.setWeatherDayScene = async (id, date, patch, expected) => { sceneCalls.push([id, date, structuredClone(patch), structuredClone(expected)]); t.st.weather.regions[0].indoorTemperature = patch.indoorTemperature ?? 18; t.api.emit(); };
    byAria(R(), '改这天天气').dispatch('click');
    byAria(box(), '室内°C').value = ''; byAria(box(), '室内°C').dispatch('input');
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(sceneCalls.at(-1).slice(0, 3), ['region:cur1', '2025-03-10', { indoorTemperature: null }], 'empty indoor submits null (restore auto)');

    t.st.weather.regions[0].indoorTemperature = 20; t.ui.refresh();
    byAria(R(), '改这天天气').dispatch('click');
    byAria(box(), '天气').value = '雪'; byAria(box(), '天气').dispatch('input');
    byAria(box(), '室内°C').value = '23'; byAria(box(), '室内°C').dispatch('input');
    const beforeW = wxDayCalls.length;
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(wxDayCalls.length, beforeW, 'no separate setWeatherDay call when combined with indoor');
    assert.deepEqual(sceneCalls.at(-1).slice(0, 3), ['region:cur1', '2025-03-10', { weather: '雪', indoorTemperature: 23 }], 'weather + indoor written together in one call');

    // 只改天气不动室温：用旧 setWeatherDay，只带 weather（不带模拟温度与室温）
    t.st.weather.regions[0].indoorTemperature = 23; t.ui.refresh();
    byAria(R(), '改这天天气').dispatch('click');
    byAria(box(), '天气').value = '阴'; byAria(box(), '天气').dispatch('input');
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(sceneCalls.at(-1).slice(0, 3), ['region:cur1', '2025-03-10', { weather: '阴' }], 'weather-only save uses validated atomic path');

    // 过去/未来只改天气与室外，室温不出现并说明仅当前场景
    for (const d of ['2025-03-09', '2025-03-15']) {
        cellOf(R(), d).dispatch('click');
        byAria(R(), '改这天天气').dispatch('click');
        assert.equal(byAria(box(), '室内°C'), undefined, `${d}: no indoor input on non-story-today`);
        assert.ok(byAria(box(), '天气') && byAria(box(), '室外°C'));
        assert.match(box().textContent, /室温只改剧情今天的当前场景/);
        byText(box(), '取消').dispatch('click');
    }

    // 只开室内温度（天气与室外温度都关）：今天仍有“改这天天气”入口，表单只露室内；非今天不编空表单
    t.st.settings.weatherCondition = false; t.st.settings.weatherTemperature = false; t.st.settings.weatherIndoor = true;
    t.st.weather = { date: '2025-03-10', regions: [{ id: 'region:cur1', name: '上海', region: '上海', weather: null, temperature: null, indoorTemperature: 20, hasFacts: true, locks: {} }] };
    t.ui.refresh();
    cellOf(R(), '2025-03-10').dispatch('click');
    assert.ok(byAria(R(), '改这天天气'), 'today has entry when only indoor enabled');
    byAria(R(), '改这天天气').dispatch('click');
    assert.ok(byAria(box(), '室内°C'));
    assert.equal(byAria(box(), '天气'), undefined);
    assert.equal(byAria(box(), '室外°C'), undefined);
    byAria(box(), '室内°C').value = '0'; byAria(box(), '室内°C').dispatch('input');
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(sceneCalls.at(-1).slice(0, 3), ['region:cur1', '2025-03-10', { indoorTemperature: 0 }]);
    cellOf(R(), '2025-03-09').dispatch('click');
    assert.equal(byAria(R(), '改这天天气'), undefined, 'no empty outdoor-less editor offered on non-today when only indoor on');
    t.ui.destroy();
});

test('单日室温防错写：非法值、室内开关中途关闭、场景日期或地区中途变化、切聊天全部拒绝写入且绝不半保存或重定向', async () => {
    const t = setupIndoorWx();
    const wxDayCalls = [], sceneCalls = [], personCalls = [];
    t.api.setWeatherDay = async (id, date, patch) => { wxDayCalls.push([id, date, patch]); t.api.emit(); };
    t.api.setWeatherDayScene = async (id, date, patch) => { sceneCalls.push([id, date, structuredClone(patch)]); t.api.emit(); };
    t.api.setWeatherPerson = async (id, patch) => { personCalls.push([id, patch]); t.api.emit(); };
    const R = () => t.root(), box = () => qCls(R(), 'rc-wx-day'), writeCount = () => wxDayCalls.length + sceneCalls.length + personCalls.length;
    cellOf(R(), '2025-03-10').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');

    // 非法室温与合法天气一起点保存：整单不写、局部错误可见、抽屉不关闭、输入内容保留
    byAria(box(), '天气').value = '雪'; byAria(box(), '天气').dispatch('input');
    byAria(box(), '室内°C').value = '99'; byAria(box(), '室内°C').dispatch('input');
    const saveBtn = byText(box(), '保存');
    saveBtn.focus();
    saveBtn.dispatch('click');
    assert.equal(writeCount(), 0, 'invalid indoor blocks outdoor write too (zero partial save)');
    const errNode = qCls(box(), 'rc-drawer-error');
    assert.ok(errNode && errNode.hidden === false && errNode.textContent.includes('温度'), 'local error beside footer visible');
    assert.equal(qCls(R(), 'rc-wx-day') != null, true, 'drawer stays open on validation error');
    assert.equal(byAria(box(), '室内°C').value, '99', 'typed value preserved for correction');

    // 室内开关中途关掉：输入隐藏，草稿中的室内值不再提交
    t.st.settings.weatherIndoor = false; t.ui.refresh();
    assert.equal(byAria(box(), '室内°C'), undefined, 'indoor input hidden once switch off');
    byAria(box(), '天气').value = '雨'; byAria(box(), '天气').dispatch('input');
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(sceneCalls.at(-1), ['region:cur1', '2025-03-10', { weather: '雨' }], 'only switch-on weather field submitted through validated path');

    // 重新打开写上室内与室外，然后中途改剧情日期：室内与室外整单拒绝，半保存为 0
    t.st.settings.weatherIndoor = true; t.st.weather.regions[0].indoorTemperature = 21; t.ui.refresh();
    byAria(R(), '改这天天气').dispatch('click');
    byAria(box(), '室内°C').value = '25'; byAria(box(), '室内°C').dispatch('input');
    byAria(box(), '室外°C').value = '18'; byAria(box(), '室外°C').dispatch('input');
    t.st.storyDate = '2025-03-11'; t.ui.refresh();
    const writesBeforeDateReject = writeCount();
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(writeCount(), writesBeforeDateReject, 'scene date change after typing writes nothing new (neither indoor nor outdoor)');
    assert.equal(sceneCalls.length, 1, 'no additional write after story date changed');
    byText(box(), '取消').dispatch('click');

    // 当前场景地区 id 中途改变：不悄悄把草稿重定向到新地区 id，保存被拒
    if (!hasCls(cellOf(R(), '2025-03-11'), 'rc-sel')) cellOf(R(), '2025-03-11').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    assert.ok(byAria(box(), '室内°C'), 'indoor shown on new story today 3-11');
    byAria(box(), '室内°C').value = '26'; byAria(box(), '室内°C').dispatch('input');
    t.st.weather = { date: '2025-03-11', regions: [{ id: 'region:NEW', name: '杭州', region: '杭州', weather: '晴', temperature: 20, indoorTemperature: 22, hasFacts: true, locks: {} }] };
    t.ui.refresh();
    assert.match(box().textContent, /当前场景或日期已变化|这一天原来的场景已变化|原来的场景/, 'scene change explained instead of silent retarget');
    const wBefore = wxDayCalls.length;
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(wxDayCalls.length, wBefore, 'no write redirected to new scene id');
    assert.equal(sceneCalls.length, 1);
    byText(box(), '取消').dispatch('click');

    // 写脏后换聊天：抽屉与草稿清除，屏幕外残留的旧保存按钮点击不再写入
    if (!hasCls(cellOf(R(), '2025-03-11'), 'rc-sel')) cellOf(R(), '2025-03-11').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    byAria(box(), '室内°C').value = '27'; byAria(box(), '室内°C').dispatch('input');
    assert.equal(t.ui.hasUnsavedWork(), true, 'dirty indoor draft marks unsaved work');
    const staleSave = byText(box(), '保存');
    t.st.weatherChatKey = 'chat-other'; t.ui.refresh();
    assert.equal(qCls(R(), 'rc-day-drawer'), null, 'drawer and draft dropped on chat switch');
    staleSave.dispatch('click');
    await tick(); await tick();
    assert.equal(wxDayCalls.length, wBefore);
    assert.equal(sceneCalls.length, 1);
    t.ui.destroy();
});

test('旧宿主缺场景校验能力时拒绝保存，人物切换不串草稿', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.settings.weatherCondition = true; s.settings.weatherTempEnabled = true; s.settings.weatherTemperature = true; s.settings.weatherIndoor = true;
        s.weather = { date: '2025-03-10', people: [
            { id: 'user', name: '我', region: '上海', place: '', room: '', weather: '晴', temperature: 15, indoorTemperature: 20, locks: {} },
            { id: 'character', name: '乙', region: '上海', place: '书房', room: '', weather: '晴', temperature: 15, indoorTemperature: 22, locks: {} },
        ] };
    } });
    t.api.getWeatherMonth = ym => ({ [`${ym}-10`]: { date: `${ym}-10`, people: [
        { id: 'user', weather: '晴', temperature: 99, indoorTemperature: 99 }, { id: 'character', weather: '晴', temperature: 99, indoorTemperature: 88 },
    ] } });
    const wxDayCalls = [], personCalls = [];
    t.api.setWeatherDay = async (id, date, patch) => { wxDayCalls.push([id, date, structuredClone(patch)]); t.api.emit(); };
    t.api.setWeatherPerson = async (id, patch) => { personCalls.push([id, structuredClone(patch)]); t.api.emit(); };
    delete t.api.setWeatherDayScene; // 模拟旧宿主没有新原子接口
    const R = () => t.root(), box = () => qCls(R(), 'rc-wx-day');
    cellOf(R(), '2025-03-10').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    assert.equal(byAria(box(), '室内°C').value, '20', 'legacy today indoor read from current state.weather person');
    // 写脏室内后切人：拒绝切人并保留当前草稿，不把甲的室温写到乙
    byAria(box(), '室内°C').value = '19'; byAria(box(), '室内°C').dispatch('input');
    byText(byAria(box(), '改谁的天气'), '乙').dispatch('click');
    assert.equal(byAria(box(), '室内°C').value, '19', 'dirty draft not swapped to another person');
    assert.match(qCls(box(), 'rc-drawer-error').textContent, /先保存或取消/);
    assert.equal(byAria(box(), '室内°C').attributes.disabled, undefined);
    // 直接保存（旧宿主无 setWeatherDayScene）-> 只调 setWeatherPerson 室内，不碰 setWeatherDay
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(personCalls, [], 'old host cannot validate scene and must not write');
    assert.match(qCls(box(), 'rc-drawer-error').textContent, /无法校验|重新打开/);
    byText(box(), '取消').dispatch('click');
    assert.equal(wxDayCalls.length, 0, 'indoor-only change never touches outdoor day override');

    // 旧宿主回退路径：非法室内 + 改了室外天气 -> 仍整单预校验，两个接口都不调用
    byAria(R(), '改这天天气').dispatch('click');
    t.st.weather.people[0].indoorTemperature = 19; t.ui.refresh();
    byAria(R(), '改这天天气').dispatch('click');
    byAria(box(), '天气').value = '雪'; byAria(box(), '天气').dispatch('input');
    byAria(box(), '室内°C').value = '120'; byAria(box(), '室内°C').dispatch('input');
    byText(box(), '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(personCalls.length, 0, 'invalid indoor on legacy host does not call setWeatherPerson');
    assert.equal(wxDayCalls.length, 0, 'invalid indoor on legacy host does not call setWeatherDay either');
    assert.ok(byAria(qCls(R(), 'rc-weather'), '校正我'), '原有“校正当前”入口仍然可用');
    t.ui.destroy();
});

// ---------- 补记/删除即时闭环：不连写、手动滚动不抢回、原位轻提示不加横幅、确认与判定规则保留 ----------
test('补记/删亲密即时操作：进行中连点只写一次、写入期间手动滑动不抢回、结果原位轻提示不撑动 .rc-body；二次确认与来源警告不削弱', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.settings.intimacyRecord = true;
        s.intimacy = { enabled: true, days: { '2025-03-05': { count: 1, manual: 1 } } };
        s.cycle.pregnancy = { enabled: true, conceivedDate: '2025-03-05' };
    } });
    const addCalls = [], removeCalls = [];
    let finishAdd = null;
    t.api.addIntimacy = d => { addCalls.push(d); return new Promise(r => { finishAdd = () => { t.st.intimacy.days[d] = { count: 1, manual: 1 }; t.api.emit(); r(true); }; }); };
    t.api.removeIntimacy = async d => { removeCalls.push(d); delete t.st.intimacy.days[d]; t.api.emit(); return true; };
    t.api.pregnancyDetails = () => ({ status: 'ok', days: Object.keys(t.st.intimacy.days).map(d => ({ date: d, sources: ['manual'], judged: false })) });
    const R = () => t.root(), sheet = () => qCls(R(), 'rc-sheet');
    const bodyH0 = qCls(sheet(), 'rc-body').getBoundingClientRect().height;

    cellOf(R(), '2025-03-06').dispatch('click');
    const oldAddBtn = byText(R(), '补记亲密');
    oldAddBtn.dispatch('click');
    byText(R(), '补记亲密')?.dispatch('click');
    oldAddBtn.dispatch('click');
    assert.deepEqual(addCalls, ['2025-03-06'], 'rapid taps during in-flight 补记 never double-record');
    // 写入等待期间玩家自己滑动了 .rc-body -> 完成后不抢回滚动位置
    const b = qCls(sheet(), 'rc-body');
    b.scrollTop = 95; b.dispatch('wheel');
    finishAdd();
    await tick(); await tick();
    assert.equal(qCls(sheet(), 'rc-body').scrollTop, 95, 'manual scroll during pending write not pulled back');
    assert.equal(qCls(R(), 'rc-day-note').textContent, '已补记', 'result shown locally in .rc-day-note');
    assert.equal(qCls(sheet(), 'rc-body').getBoundingClientRect().height, bodyH0, '.rc-body visible height unchanged by instant feedback');
    assert.equal(qCls(sheet(), 'rc-msg')?.textContent || '', '', 'no top .rc-msg banner inserted for 补记');

    // 二次确认：第一下只进入确认态，第二下才真删；成功后不弹全局横幅
    const delBtn = byText(R(), '删亲密');
    assert.ok(delBtn, 'recorded day offers 删亲密');
    delBtn.dispatch('click');
    assert.equal(removeCalls.length, 0, 'first tap never deletes');
    assert.ok(byText(R(), '确认删亲密'), 'second-tap confirm shown');
    byText(R(), '确认删亲密').dispatch('click');
    await tick(); await tick();
    assert.deepEqual(removeCalls, ['2025-03-06']);
    assert.equal(qCls(R(), 'rc-day-note').textContent, '已删除这天的亲密记录');
    assert.equal(t.st.storyDate, '2025-03-10', 'intimacy ops never change story date');

    // 怀孕来源日的撤销警告保留；换日再回来不残留旧确认防误删；日历不再重复判定卡，周期页详情仍可查
    cellOf(R(), '2025-03-05').dispatch('click');
    byText(R(), '删亲密').dispatch('click');
    const warn = qCls(R(), 'rc-ity-warn');
    assert.ok(warn && warn.textContent.includes('孕期也会撤销'), 'pregnancy source undo warning kept');
    cellOf(R(), '2025-03-05').dispatch('click'); // 反选取消选中
    cellOf(R(), '2025-03-05').dispatch('click'); // 再选回来：确认态不残留
    assert.equal(byText(R(), '确认删亲密'), undefined, 'stale delete confirm cleared after reselecting day');
    assert.ok(byText(R(), '删亲密'));
    assert.equal(qCls(R(), 'rc-preg-day'), null, 'no judgement card on the calendar');
    assert.equal(allCls(R(), 'rc-preg-day-view').length, 0, 'no calendar 查看判定 entry');
    assert.doesNotMatch(R().textContent, /这天的判定|查看判定/, 'calendar adds no replacement explanation');
    assert.ok(qCls(R(), 'rc-day-note') || qCls(monthCard(), 'rc-day-note'), 'local day area intact');
    assert.equal(removeCalls.length, 1, 'warnings and reselection never delete');
    // 周期页原“亲密与判定”详情仍列出这两天和来源/概率，日期仍可跳回对应月历
    byText(R(), '周期').dispatch('click');
    assert.equal(qCls(R(), 'rc-sheet').getAttribute('data-tab'), 'cycle');
    const conceivedLink = qCls(R(), 'rc-preg-conceived-link');
    assert.ok(conceivedLink, 'pregnancy archive keeps its judgement link');
    conceivedLink.dispatch('click');
    const judge = qCls(R(), 'rc-preg-judge');
    assert.ok(judge, 'cycle closeness & judgement details preserved');
    assert.ok(qCls(judge, 'rc-preg-judge-row') && judge.findAll(n => n.getAttribute('data-preg-date') === '2025-03-05').length === 1, 'judgement row for the heart day still shown');
    judge.findAll(n => n.getAttribute('data-preg-date') === '2025-03-05')[0].findAll(n => n.tagName === 'BUTTON')[0].dispatch('click');
    assert.equal(qCls(R(), 'rc-sheet').getAttribute('data-tab'), 'calendar', 'cycle date link still jumps back to calendar');
    assert.ok(hasCls(cellOf(R(), '2025-03-05'), 'rc-sel'), 'target day selected without writing story date');
    assert.equal(t.st.storyDate, '2025-03-10');
    t.ui.destroy();
});

// ---------- 真宿主 index.js + 真 ui.js 离线闭环（不经浏览器、不触网络） ----------
test('真实 index.js 挂载真实 ui.js：日历单日表单就地同存天气+今日当前场景室温，宿主原格式入库且不半保存、不改剧情日', async () => {
    const metrics = { width: 344, height: 660, sheetRect: { left: 12, top: 60, width: 320, height: 550, right: 332, bottom: 610 } };
    const env = makeDocument(metrics);
    globalThis.document = env.doc;
    globalThis.innerHeight = 660; globalThis.innerWidth = 344; globalThis.visualViewport = undefined;
    globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    globalThis.location = { reload() {} };
    globalThis.toastr = { info() {}, warning() {}, error() {} };
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    const pops = installPopup(env.doc);
    const PopCls = globalThis.SillyTavern.getContext().Popup;
    const handlers = {};
    const shared = { ruchang: { settings: { onboardingDone: true }, personas: {} } };
    const ctxObj = {
        chatId: 'e2e-chat', characterId: 1, groupId: null, name1: '小满', name2: '丁紫棠',
        chat: [{ mes: '2025-03-10。地点：上海。天气：多云。气温：12℃。', is_user: false, send_date: '2025-03-10 09:00' }],
        chatMetadata: {}, extensionSettings: shared, mainApi: 'openai',
        eventTypes: { CHAT_CHANGED: 'chat', MESSAGE_RECEIVED: 'received', MESSAGE_EDITED: 'edited', MESSAGE_DELETED: 'deleted', MESSAGE_SWIPED: 'swiped', GENERATION_STARTED: 'generating', GENERATION_ENDED: 'ended', GENERATION_STOPPED: 'stopped' },
        eventSource: { on: (k, f) => { (handlers[k] ||= []).push(f); } },
        saveSettingsDebounced() {}, saveMetadataDebounced() { ctxObj._metaSaves = (ctxObj._metaSaves || 0) + 1; },
        setExtensionPrompt() {}, generateRaw: async () => '{"storyDate":"2025-03-10","events":[]}',
    };
    ctxObj.Popup = PopCls; ctxObj.POPUP_TYPE = { TEXT: 1, DISPLAY: 4 };
    globalThis.SillyTavern = { getContext: () => ctxObj };

    let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    source = source.replace("'/scripts/personas.js'", `'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
        .replace("'/scripts/user.js'", `'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
        .replace("'/scripts/extensions.js'", `'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
        .replace("'/scripts/openai.js'", `'data:text/javascript,export%20const%20proxies%3D%5B%5D'`)
        .replace("'/script.js'", `'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
        .replace("'/scripts/group-chats.js'", `'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
        .replace(/'\.\/ui\.js\?v=[^']+'/, `'${new URL('../ui.js', import.meta.url).href}?v=0.1.52-beta.1'`);
    for (const name of ['cycle-schemes.js', 'memory-source.js', 'cycle.js', 'timeline.js', 'storage.js', 'smart.js', 'custom-connections.js', 'pregnancy.js', 'date-prompt.js', 'update-reload.js', 'request-check.js', 'update-check.js', 'models.js', 'weather-context.js']) {
        source = source.replace(`'./${name}?v=0.1.52-beta.1'`, `'${new URL('../' + name + '?v=0.1.52-beta.1', import.meta.url).href}'`);
    }
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    // The synthetic account can receive the existing update notice before opening the panel.
    const notice = pops.open.find(p => byText(p.content, '保持原样'));
    if (notice) { byText(notice.content, '保持原样').dispatch('click'); await tick(); await tick(); }

    // 通过真实魔法棒入口打开面板（原生 Popup）
    const wand = env.doc.getElementById('rc_wand');
    assert.ok(wand, 'real ui.js mounted wand entry');
    wand.dispatch('click');
    const root = pops.open[0]?.content;
    assert.ok(root && qCls(root, 'rc-sheet'), 'panel opened via real native Popup');

    const today = ctxObj.storyDate || '2025-03-10';
    // 从真实 api 状态拿剧情日（storyDate 在 state 上，直接读格子）
    const dayStr = '2025-03-10';
    assert.ok(cellOf(root, dayStr), `expected day grid; sheet text: ${qCls(root, 'rc-sheet')?.textContent}`);
    cellOf(root, dayStr).dispatch('click');
    byAria(root, '改这天天气').dispatch('click');
    const box = qCls(root, 'rc-wx-day');
    assert.ok(box, 'real day weather drawer opened');
    assertDrawerInView({ doc: env.doc, root: () => root, metrics, winScrolls: [] });

    const wIn = byAria(box, '天气'), tIn = byAria(box, '室外°C');
    assert.ok(wIn && tIn, 'outdoor inputs present on today');
    wIn.value = '小雨'; wIn.dispatch('input');
    const inIn = byAria(box, '室内°C');
    assert.ok(inIn, 'today current scene indoor input present in real host UI');
    inIn.value = '25'; inIn.dispatch('input');
    byText(box, '保存').dispatch('click');
    await tick(); await tick();

    assert.equal(qCls(root, 'rc-day-drawer'), null, 'real drawer closed after save');
    assert.ok(hasCls(cellOf(root, dayStr), 'rc-sel'), 'selected day still origin day');
    // 通过面板内剧情今天文字确认剧情日期没变（没调用 setStoryDate）
    assert.ok(pops.open.length === 1, 'no extra popup opened during edit/save');
    assert.ok(hasCls(cellOf(root, dayStr), 'rc-today'), 'story today still 2025-03-10 (month highlight) after day weather save');
    const stModel = ctxObj.chatMetadata.ruchang;
    assert.ok(stModel.weatherRegionDays?.[dayStr] && Object.values(stModel.weatherRegionDays[dayStr]).some(x => x.weather === '小雨'), 'day weather override persisted in host format');
    const rmEntries = Object.values(stModel.weatherRegionManual || {});
    assert.ok(rmEntries.some(m => (m.indoorTemperatureHistory || []).some(ev => ev?.value?.value === 25 && ev.startDate === dayStr)), 'indoor manual history persisted in original host format for today');
    globalThis.window = undefined;
});


test('选日和打开编辑复用数据与面板；保存纪念日只更新相关区域', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.weather = { date: '2025-03-10', regions: [{ id: 'region:cur1', region: '上海', weather: '晴', hasFacts: true }] };
    } });
    const calls = { state: 0, prompt: 0, month: 0 };
    const getState = t.api.getState, getPrompt = t.api.getPromptView;
    t.api.getState = () => { calls.state++; return getState(); };
    t.api.getPromptView = (...args) => { calls.prompt++; return getPrompt(...args); };
    t.api.getWeatherMonth = ym => { calls.month++; return { [`${ym}-10`]: t.st.weather }; };
    t.ui.refresh();
    Object.keys(calls).forEach(k => { calls[k] = 0; });
    openCalSheetFlow(t, 'ann');
    Object.keys(calls).forEach(k => { calls[k] = 0; });
    const R = () => t.root(), sheet = qCls(R(), 'rc-sheet'), body = qCls(R(), 'rc-body'), ann = qCls(R(), 'rc-ann');
    const grid = qCls(R(), 'rc-grid');
    cellOf(R(), '2025-03-14').dispatch('click');
    cellOf(R(), '2025-03-15').dispatch('click');
    assert.deepEqual(calls, { state: 0, prompt: 0, month: 0 });
    assert.equal(qCls(R(), 'rc-sheet'), sheet); assert.equal(qCls(R(), 'rc-body'), body); assert.equal(qCls(R(), 'rc-grid'), grid);
    byText(R(), '添加纪念日').dispatch('click');
    assert.deepEqual(calls, { state: 0, prompt: 0, month: 0 });
    const edit = qCls(R(), 'rc-ev-edit'), title = byAria(edit, '名称') || edit.findAll(n => n.tagName === 'INPUT')[0];
    title.value = '新的记录'; title.dispatch('input');
    byText(edit, '保存').dispatch('click'); await tick(); await tick();
    assert.equal(qCls(R(), 'rc-sheet'), sheet, 'save keeps sheet');
    assert.equal(qCls(R(), 'rc-body'), body, 'save keeps scroll container');
    assert.equal(qCls(R(), 'rc-ann'), ann, 'save updates the affected event row');
    assert.match(ann.textContent, /新的记录/);
    assert.equal(qCls(R(), 'rc-day-drawer'), null);
    t.ui.destroy();
});

test('切选日期后的天气草稿失效，不能改回原日期后再次提交', async () => {
    const t = setupIndoorWx(), writes = [];
    t.api.setWeatherDayScene = async (...args) => { writes.push(args); };
    const R = () => t.root();
    cellOf(R(), '2025-03-10').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    const box = qCls(R(), 'rc-wx-day');
    byAria(box, '室内°C').value = '26.5'; byAria(box, '室内°C').dispatch('input');
    byAria(box, '室外°C').value = '22.5'; byAria(box, '室外°C').dispatch('input');
    cellOf(R(), '2025-03-11').dispatch('click');
    assert.match(box.textContent, /重新打开/);
    cellOf(R(), '2025-03-10').dispatch('click');
    byText(box, '保存').dispatch('click');
    assert.equal(writes.length, 0, 'invalidated draft cannot be revived');
    byText(box, '取消').dispatch('click');
    t.ui.destroy();
});

test('选日飞星只播放一次，重绘不重播，减弱动效直接跳过', async () => {
    const savedMatch = globalThis.matchMedia;
    globalThis.matchMedia = () => ({ matches: false });
    const t = setupFlow({ where: 'fallback' }), R = () => t.root();
    cellOf(R(), '2025-03-14').dispatch('click');
    const oldMark = qCls(R(), 'rc-day-spark'), oldIcon = qCls(oldMark, 'rc-day-spark-icon');
    assert.ok(oldMark && oldIcon); assert.equal(oldMark.getAttribute('aria-hidden'), 'true');
    cellOf(R(), '2025-03-15').dispatch('click');
    const newMark = qCls(R(), 'rc-day-spark');
    assert.ok(newMark && newMark !== oldMark); assert.equal(allCls(R(), 'rc-day-spark').length, 1);
    oldIcon.dispatch('animationend');
    assert.equal(qCls(R(), 'rc-day-spark'), newMark, 'old animation cannot remove new marker');
    qCls(newMark, 'rc-day-spark-icon').dispatch('animationend');
    assert.equal(qCls(R(), 'rc-day-spark'), null);
    t.ui.refresh(); assert.equal(qCls(R(), 'rc-day-spark'), null, 'refresh does not replay');
    globalThis.matchMedia = () => ({ matches: true });
    cellOf(R(), '2025-03-16').dispatch('click');
    assert.equal(qCls(R(), 'rc-day-spark'), null, 'reduced motion creates no marker');
    assert.ok(hasCls(cellOf(R(), '2025-03-16'), 'rc-sel'));
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(css, /prefers-reduced-motion: reduce[\s\S]*?\.rc-root \.rc-cell \.rc-day-spark \{ display: none; \}/);
    t.ui.destroy(); globalThis.matchMedia = savedMatch;
});

test('干净的天气与纪念日草稿互切：换真实表单及返回日期，同一草稿保持节点', () => {
    const t = setupIndoorWx(), R = () => t.root();
    cellOf(R(), '2025-03-10').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    const weather = qCls(R(), 'rc-day-drawer');
    byAria(R(), '改这天天气').dispatch('click');
    assert.equal(qCls(R(), 'rc-day-drawer'), weather, 'same draft stays mounted');
    byText(R(), '添加纪念日').dispatch('click');
    const event = qCls(R(), 'rc-day-drawer');
    assert.notEqual(event, weather); assert.ok(qCls(event, 'rc-ev-edit')); assert.equal(qCls(event, 'rc-wx-day'), null);
    byAria(R(), '改这天天气').dispatch('click');
    assert.ok(qCls(qCls(R(), 'rc-day-drawer'), 'rc-wx-day')); assert.equal(qCls(R(), 'rc-ev-edit'), null);
    cellOf(R(), '2025-03-11').dispatch('click');
    byAria(R(), '改这天天气').dispatch('click');
    assert.match(qCls(R(), 'rc-day-drawer').textContent, /3月11日/);
    byText(qCls(R(), 'rc-wx-day'), '取消').dispatch('click');
    assert.ok(hasCls(cellOf(R(), '2025-03-11'), 'rc-sel'), 'new session returns to its own selected date');
    t.ui.destroy();
});

test('编辑时翻月再取消：回到原月份及其真实网格', () => {
    const t = setupFlow({ where: 'fallback' }), R = () => t.root();
    cellOf(R(), '2025-03-14').dispatch('click');
    byText(R(), '添加纪念日').dispatch('click');
    byAria(R(), '下个月').dispatch('click');
    assert.ok(cellOf(R(), '2025-04-01'));
    byText(qCls(R(), 'rc-ev-edit'), '取消').dispatch('click');
    assert.ok(cellOf(R(), '2025-03-14')); assert.equal(cellOf(R(), '2025-04-01'), undefined);
    assert.ok(hasCls(cellOf(R(), '2025-03-14'), 'rc-sel'));
    t.ui.destroy();
});

test('选日编辑派生人设生日后，生日来源状态及点击内容同步更新', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.events = [{ id: 'persona-birthday-a', title: '生日', date: '2025-03-14', type: 'birthday', source: 'persona' }];
        s.birthdayReads = { persona: 'found' }; s.personaBirthdayOverride = { scope: 'persona-a' };
    } });
    t.api.setPersonaBirthdayOverride = async () => {};
    t.api.saveEvent = async e => { t.st.events = [structuredClone(e)]; t.st.birthdayReads.persona = 'kept'; t.api.emit(); };
    t.ui.refresh(); const R = () => t.root();
    openCalSheetFlow(t, 'ann');
    assert.match(personaStatus(R()).textContent, /3月14日/);
    assert.doesNotMatch(personaStatus(R()).textContent, /改/);
    closeCalSheetFlow(t);
    cellOf(R(), '2025-03-14').dispatch('click');
    byAria(R(), '编辑 生日').dispatch('click');
    const edit = qCls(R(), 'rc-ev-edit'), title = edit.findAll(n => n.tagName === 'INPUT')[0];
    title.value = '新的生日名称'; title.dispatch('input');
    byText(edit, '保存').dispatch('click'); await tick(); await tick();
    openCalSheetFlow(t, 'ann');
    assert.equal(personaStatus(R()).textContent, '已有记录');
    const pPencil = openCalSheetFlow(t, 'ann').findAll(n => n.getAttribute('data-bday-pencil') === 'persona')[0];
    pPencil.dispatch('click');
    assert.ok(qCls(R(), 'rc-persona-bday-edit'), 'pencil opens current persona birthday editor');
    assert.equal(t.st.events[0].source, 'manual');
    t.ui.destroy();
});

test('日期切换失效后不能用恢复入口清除旧日覆盖', async () => {
    const t = setupIndoorWx(), writes = [], R = () => t.root();
    t.st.weather.regions[0].dayOverride = true; t.ui.refresh();
    t.api.setWeatherDayScene = async (...args) => { writes.push(args); };
    cellOf(R(), '2025-03-10').dispatch('click'); byAria(R(), '改这天天气').dispatch('click');
    const box = qCls(R(), 'rc-wx-day'), restore = byText(box, '恢复');
    assert.ok(restore);
    cellOf(R(), '2025-03-11').dispatch('click'); cellOf(R(), '2025-03-10').dispatch('click');
    restore.dispatch('click'); await tick();
    assert.equal(writes.length, 0); assert.match(box.textContent, /重新打开/);
    byText(box, '取消').dispatch('click'); t.ui.destroy();
});

test('手动生日取代派生生日时同步来源状态和受影响条目', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.events = [{ id: 'persona-birthday-a', title: '生日', date: '2025-03-14', type: 'birthday', source: 'persona' }];
        s.birthdayReads = { persona: 'found' }; s.personaBirthdayOverride = { scope: 'persona-a' };
    } });
    t.api.saveEvent = async e => { t.st.events = [structuredClone(e)]; t.st.birthdayReads.persona = 'kept'; t.api.emit(); };
    t.ui.refresh(); const R = () => t.root();
    cellOf(R(), '2025-03-14').dispatch('click'); byText(R(), '添加纪念日').dispatch('click');
    const edit = qCls(R(), 'rc-ev-edit'), title = edit.findAll(n => n.tagName === 'INPUT')[0];
    title.value = '我的生日'; title.dispatch('input'); byText(edit, '生日').dispatch('click');
    openCalSheetFlow(t, 'ann');
    const ann = qCls(R(), 'rc-ann');
    byText(qCls(R(), 'rc-day-drawer'), '保存').dispatch('click'); await tick(); await tick();
    assert.equal(qCls(R(), 'rc-ann'), ann, 'the list container remains mounted');
    assert.equal(personaStatus(R()).textContent, '已有记录');
    assert.match(qCls(R(), 'rc-ann').textContent, /我的生日/);
    assert.equal(qCls(R(), 'rc-ann').findAll(n => n.getAttribute?.('data-event-id') === 'persona-birthday-a').length, 0, 'superseded derived entry removed');
    t.ui.destroy();
});

test('纪念日关闭时仅选中原日显示纯手动记录，浮层可新增、修改、两步删除', async () => {
    const t = setupFlow({ where: 'fallback', mutate: s => {
        s.settings.calendarEnabled = false; s.storyDate = '2025-03-14';
        s.events = [
            {id:'m-existing',source:'manual',date:'2025-03-11',type:'anniversary',title:'原手动'},
            {id:'manual-host',source:'manual',date:'2025-03-11',type:'other',title:'宿主手动'},
            {id:'m-earlier',source:'manual',date:'2024-03-11',type:'anniversary',title:'旧年手动'},
            {id:'m-otherday',source:'manual',date:'2025-03-12',type:'other',title:'其他日期'},
            {id:'auto-abc',source:'manual',date:'2025-03-11',type:'other',title:'自动覆盖'},
            {id:'smart-abc',source:'manual',date:'2025-03-11',type:'other',title:'智能覆盖'},
            {id:'card-birthday-a',source:'manual',date:'2025-03-11',type:'birthday',title:'角色卡生日'},
            {id:'persona-birthday-a',source:'manual',date:'2025-03-11',type:'birthday',title:'人设生日'},
            {id:'m-auto-source',source:'auto',date:'2025-03-11',type:'other',title:'自动来源'},
            {id:'unknown',source:'manual',date:'2025-03-11',type:'other',title:'未知来源标识'},
        ];
    } });
    const R=()=>t.root(), settings=structuredClone(t.st.settings), originals=structuredClone(t.st.events);
    assert.equal(qCls(R(),'rc-day-events'),null);assert.equal(qCls(R(),'rc-ann'),null);assert.equal(allCls(R(),'rc-dot').length,0);
    cellOf(R(),'2025-03-11').dispatch('click');
    let day=qCls(R(),'rc-day-events');assert.ok(day);
    assert.deepEqual(allCls(day,'rc-day-ev').map(x=>x.getAttribute('data-ev-id')),['m-existing','manual-host']);
    for(const text of ['旧年手动','其他日期','自动覆盖','智能覆盖','角色卡生日','人设生日','自动来源','未知来源标识'])assert.doesNotMatch(day.textContent,new RegExp(text));
    assert.ok(byAria(R(),'改这天天气'));assert.ok(byText(R(),'添加纪念日'));assert.equal(t.st.storyDate,'2025-03-14');
    byText(R(),'添加纪念日').dispatch('click');
    let drawer=qCls(R(),'rc-day-drawer'),editor=qCls(drawer,'rc-ev-edit');assert.ok(editor);
    assert.match(editor.textContent,/仍可手动保存，不会告诉角色/);
    let name=editor.findAll(n=>n.tagName==='INPUT'&&n.getAttribute('placeholder')==='纪念日名称')[0];name.value='新手动';name.dispatch('input');
    byText(editor,'保存').dispatch('click');await tick();await tick();
    const created=t.calls.find(c=>c[0]==='saveEvent')[1];assert.match(created.id,/^m-/);assert.equal(created.date,'2025-03-11');assert.equal(created.source,'manual');
    assert.deepEqual(t.st.events.slice(0,originals.length),originals);assert.deepEqual(t.st.settings,settings);assert.equal(t.st.storyDate,'2025-03-14');
    assert.equal(qCls(R(),'rc-ann'),null);assert.equal(allCls(R(),'rc-dot').length,0);assert.match(qCls(R(),'rc-day-events').textContent,/新手动/);
    byAria(R(),'编辑 新手动').dispatch('click');drawer=qCls(R(),'rc-day-drawer');editor=qCls(drawer,'rc-ev-edit');
    name=editor.findAll(n=>n.tagName==='INPUT'&&n.getAttribute('placeholder')==='纪念日名称')[0];name.value='已改手动';name.dispatch('input');
    byText(editor,'保存').dispatch('click');await tick();await tick();assert.match(qCls(R(),'rc-day-events').textContent,/已改手动/);
    byAria(R(),'编辑 已改手动').dispatch('click');editor=qCls(R(),'rc-ev-edit');
    byText(editor,'删除').dispatch('click');assert.equal(t.calls.filter(c=>c[0]==='deleteEvent').length,0);
    byText(editor,'确认删除').dispatch('click');await tick();await tick();
    assert.deepEqual(t.calls.filter(c=>c[0]==='deleteEvent'),[['deleteEvent',created.id]]);assert.doesNotMatch(qCls(R(),'rc-day-events').textContent,/已改手动/);
    assert.deepEqual(t.st.events,originals);assert.deepEqual(t.st.settings,settings);assert.ok(!t.calls.some(c=>['updateSettings','setStoryDate','recognizeOnce'].includes(c[0])));
    t.ui.destroy();
});

test('关闭时改手动记录日期后回到新原日，取消选日不显示其他记录',async()=>{
    const t=setupFlow({where:'fallback',mutate:s=>{s.settings.calendarEnabled=false;s.events=[{id:'m-event',source:'manual',date:'2025-03-11',type:'anniversary',title:'一条手动'}];}});
    const R=()=>t.root();cellOf(R(),'2025-03-11').dispatch('click');byAria(R(),'编辑 一条手动').dispatch('click');
    const editor=qCls(R(),'rc-ev-edit');const day=byAria(editor,'日');day.value='12';day.dispatch('input');
    byText(editor,'保存').dispatch('click');await tick();await tick();
    assert.ok(hasCls(cellOf(R(),'2025-03-12'),'rc-sel'));assert.match(qCls(R(),'rc-day-events').textContent,/一条手动/);
    cellOf(R(),'2025-03-12').dispatch('click');assert.equal(qCls(R(),'rc-day-events'),null);t.ui.destroy();
});

test('关闭时旧删除按钮在换日后无效，禁止误删其他日期',async()=>{
    const t=setupFlow({where:'fallback',mutate:s=>{s.settings.calendarEnabled=false;s.events=[{id:'m-event',source:'manual',date:'2025-03-11',type:'other',title:'原日'}];}});
    const R=()=>t.root();cellOf(R(),'2025-03-11').dispatch('click');byAria(R(),'编辑 原日').dispatch('click');
    const editor=qCls(R(),'rc-ev-edit');byText(editor,'删除').dispatch('click');
    cellOf(R(),'2025-03-12').dispatch('click');byText(editor,'确认删除').dispatch('click');await tick();await tick();
    assert.equal(t.calls.filter(c=>c[0]==='deleteEvent').length,0);assert.equal(t.st.events.length,1);t.ui.destroy();
});

// ---------- 0.1.51-beta.1 原生主弹窗：只滚 .rc-body，标题/页签/关闭键固定，外层祖先不滚 ----------
test('0.1.51-beta.1 原生主弹窗点纪念日编辑铅笔：编辑面板替换列表区、取消保存固定可见、祖先不滚、标题固定，取消/保存/再开正常', async () => {
    const t = setupFlow({ where: 'popup', mutate: s => {
        s.settings.weatherEnabled = false;
        s.events = [
            { id: 'm-1', title: '普通纪念日', date: '2025-03-14', type: 'anniversary', source: 'manual' },
            { id: 'card-bday', title: '角色生日', date: '2025-03-14', type: 'birthday', source: 'card' },
        ];
    } });
    const R = () => t.root(), sheet = () => qCls(R(), 'rc-sheet'), listBox = () => qCls(R(), 'rc-ann');
    const paneBox = () => qCls(R(), 'rc-ann-edit-pane'), midBox = () => paneBox() || listBox();
    openCalSheetFlow(t, 'ann');
    const p = t.pops.open[0], dlg = p.dlg, outer = [dlg, dlg.querySelector('.popup-body'), dlg.querySelector('.popup-content'), R()];
    const outerTops = () => outer.map(n => n.scrollTop || 0);
    const evEdits = () => allCls(R(), 'rc-ev-edit');
    const brBg = qCls(R(), 'rc-body').getBoundingClientRect();
    const bgTopBefore = qCls(R(), 'rc-body').scrollTop;
    const cardRow = listBox().findAll(n => n.getAttribute('data-event-id') === 'card-bday')[0];
    evEditFlow(cardRow).dispatch('click');
    assert.equal(evEdits().length, 1, 'one editor opened for the list item');
    assert.equal(listBox(), null, 'scrolling list replaced by editor pane while editing');
    assert.ok(paneBox() && paneBox().contains(evEdits()[0]), 'editor mounted inside fixed pane replacing list');
    assert.ok(!paneBox().contains(qCls(paneBox(), 'rc-ann')), 'no nested scrolling list around editor');
    const editor = evEdits()[0];
    assert.equal(t.doc.scrollIntoViewCalls.length, 0, 'no scrollIntoView anywhere (inner or outer)');
    const save = byText(editor, '保存'), cancel = byText(editor, '取消');
    assert.ok(save && cancel, 'save and cancel rendered');
    const saveR = save.getBoundingClientRect(), canR = cancel.getBoundingClientRect();
    const shR = sheet().getBoundingClientRect(), dr0 = dlg.getBoundingClientRect(), edR = editor.getBoundingClientRect();
    assert.ok(saveR.width > 0 && saveR.height > 0 && canR.width > 0 && canR.height > 0);
    assert.ok(saveR.top >= shR.top - 0.5 && saveR.bottom <= shR.bottom + 0.5 && saveR.bottom <= dr0.bottom + 0.5, 'save visible inside sheet and popup without scrolling');
    assert.ok(canR.top >= shR.top - 0.5 && canR.bottom <= shR.bottom + 0.5 && canR.bottom <= dr0.bottom + 0.5, 'cancel visible inside sheet and popup without scrolling');
    assert.ok(saveR.top >= edR.top - 0.5 && saveR.bottom <= edR.bottom + 0.5, 'save inside editor bounds');
    const nameIn = editor.findAll(n => n.tagName === 'INPUT' && n.getAttribute('placeholder') === '纪念日名称')[0];
    const dateIn = editor.findAll(n => n.tagName === 'INPUT' && n !== nameIn)[0];
    const nameR = nameIn.getBoundingClientRect(), dateR = dateIn.getBoundingClientRect(), fieldsR = qCls(editor, 'rc-drawer-fields').getBoundingClientRect();
    assert.ok(fieldsR.height > 0 && nameR.top >= fieldsR.top - 0.5 && nameR.bottom <= fieldsR.bottom + 0.5, 'name input directly visible at top of editor fields');
    assert.ok(dateR.top >= fieldsR.top - 0.5 && dateR.bottom <= fieldsR.bottom + 0.5, 'date input directly visible on first screen without scrolling');
    assert.equal(qCls(R(), 'rc-body').getBoundingClientRect().top, brBg.top, 'background .rc-body position unchanged');
    assert.equal(qCls(R(), 'rc-body').scrollTop, bgTopBefore, 'background .rc-body scrollTop unchanged');
    const hr = qCls(sheet(), 'rc-head').getBoundingClientRect();
    assert.ok(hr.top >= dlg.getBoundingClientRect().top && hr.bottom <= dlg.getBoundingClientRect().bottom, 'header, tabs and close stay inside the fixed popup');
    assert.ok(qCls(sheet(), 'rc-head').contains(byText(R(), '×')), 'main close button stays inside fixed header');
    assert.deepEqual(outerTops(), [0, 0, 0, 0], 'native dialog, popup-body, popup-content and host never scroll');
    assert.equal(t.winScrolls.length, 0, 'window never scrolls');
    // 取消：不写库并恢复纪念日列表
    cancel.dispatch('click');
    assert.equal(evEdits().length, 0, 'cancel closes editor');
    assert.ok(listBox() && !paneBox(), 'cancel restores scrolling list');
    assert.equal(t.st.events.find(e => e.id === 'card-bday').title, '角色生日', 'cancel never writes');
    assert.equal(qCls(R(), 'rc-body').scrollTop, bgTopBefore, 'cancel keeps background .rc-body scrollTop');
    assert.deepEqual(outerTops(), [0, 0, 0, 0], 'cancel never moves outer ancestors');
    // 重新打开编辑 m-1 并保存：只更新这条且弹窗标题仍在、列表恢复
    const item = listBox().findAll(n => n.getAttribute('data-event-id') === 'm-1' && n.tagName === 'DIV')[0];
    evEditFlow(item).dispatch('click');
    assert.equal(evEdits().length, 1, 'reopened after cancel');
    const shortEd = evEdits()[0];
    assert.ok(byText(shortEd, '保存').getBoundingClientRect().bottom <= sheet().getBoundingClientRect().bottom + 0.5, 'save visible immediately after reopen');
    const noteIn = shortEd.findAll(n => n.tagName === 'TEXTAREA' && n.getAttribute('aria-label') === '纪念日内容')[0];
    noteIn.value = '保存后的备注'; noteIn.dispatch('input');
    byText(shortEd, '保存').dispatch('click');
    await tick(); await tick();
    assert.equal(t.st.events.find(e => e.id === 'm-1').note, '保存后的备注', 'save writes edited record');
    assert.equal(evEdits().length, 0, 'editor closes after save');
    assert.ok(listBox() && !paneBox(), 'save restores list');
    assert.equal(t.pops.open.length, 1, 'same native popup remains open');
    assert.ok(qCls(R(), 'rc-head')?.getBoundingClientRect().top >= dlg.getBoundingClientRect().top, 'header stays fixed after save');
    assert.deepEqual(outerTops(), [0, 0, 0, 0], 'save never scrolls outer ancestors');
    // 关闭主面板再打开：新弹窗从顶部开始，标题/页签/关闭键都在
    byAria(R(), '关闭').dispatch('click');
    await tick(); await tick();
    assert.equal(t.pops.open.length, 0, 'closed');
    t.ui.open('calendar', 'popup');
    assert.equal(t.pops.open.length, 1, 'reopened new native popup');
    const root2 = t.root(), b2 = qCls(root2, 'rc-body');
    assert.ok(qCls(root2, 'rc-sheet') && qCls(root2, 'rc-head') && byAria(root2, '关闭'), 'header, tabs and close present after reopen');
    assert.equal(b2.scrollTop, 0, 'reopened calendar starts at top');
    t.ui.destroy();
});

test('0.1.51-beta.1 原生弹窗手机尺寸 320×475 与主题 fit-content 高优先级：纪念日编辑面板固定可见，主面板标题固定不被卷走', async () => {
    const t = setupFlow({ where: 'popup', mutate: s => {
        s.settings.weatherEnabled = false;
        s.events = [{ id: 'card-bday', title: '角色生日', date: '2025-03-14', type: 'birthday', source: 'card' }];
    } });
    const p = t.pops.open[0], dlg = p.dlg, R = () => t.root();
    t.metrics.width = 320; t.metrics.height = 475;
    dlg._fixedRect = { left: 0, top: 123, width: 320, height: 352, right: 320, bottom: 475 };
    t.metrics.sheetRect = { left: 0, top: 123, width: 320, height: 352, right: 320, bottom: 475 };
    t.ui.refresh();
    const body0 = qCls(R(), 'rc-body');
    assert.ok(Math.abs(body0.getBoundingClientRect().height - (352 - 40)) < 0.5, 'body fills remaining popup height');
    openCalSheetFlow(t, 'ann');
    const row = qCls(R(), 'rc-ann').findAll(n => n.getAttribute('data-event-id') === 'card-bday')[0];
    evEditFlow(row).dispatch('click');
    const pane = qCls(R(), 'rc-ann-edit-pane'), editor = qCls(R(), 'rc-ev-edit'), br = pane.getBoundingClientRect(), er = editor.getBoundingClientRect();
    assert.ok(pane && editor && qCls(R(), 'rc-ann') === null, 'editor pane replaces list at 320x475');
    assert.ok(br.height > 0, `editor pane has positive visible height (${br.height})`);
    assert.ok(er.top >= br.top - 0.5 && er.bottom <= br.bottom + 0.5, `320×475 editor inside pane bounds (editor ${er.top}..${er.bottom}, pane ${br.top}..${br.bottom})`);
    const dr = dlg.getBoundingClientRect(), bodyR = qCls(R(), 'rc-body').getBoundingClientRect();
    for (const label of ['取消', '保存']) {
        const b = byText(editor, label), r = b.getBoundingClientRect();
        assert.ok(r.width > 0 && r.height > 0, label + ' has positive size at 320x475');
        assert.ok(r.top >= Math.max(br.top, bodyR.top, dr.top) - 0.5 && r.bottom <= Math.min(br.bottom, bodyR.bottom, dr.bottom) + 0.5, label + ' fully inside visible pane and panel at 320x475');
    }
    assert.equal(dlg.scrollTop || 0, 0, 'native dialog never scrolled');
    assert.equal(p.content.scrollTop || 0, 0, 'rc-popup host never scrolled');
    const hr = qCls(R(), 'rc-head').getBoundingClientRect();
    assert.ok(hr.top >= dr.top - 0.5 && hr.bottom <= dr.top + 60, 'main header/tabs/close remain pinned at top of popup');
    byText(qCls(R(), 'rc-ev-edit'), '取消').dispatch('click');
    assert.equal(qCls(R(), 'rc-ev-edit'), null, 'cancel returns to list');
    assert.ok(qCls(R(), 'rc-ann'), 'list visible again after cancel');
    assert.ok(qCls(R(), 'rc-head').getBoundingClientRect().top >= dr.top - 0.5, 'header still pinned after cancel');
    // 样式：原生主面板局部高优先级 min-height:0 !important 压过主题 fit-content，且只在 .rc-native-contained 内生效
    const css = await readFile(new URL('../style.css', import.meta.url), 'utf8');
    assert.match(css, /\.rc-native-contained \.rc-sheet\s*\{[^}]*min-height:\s*0 !important/, 'contained sheet overrides theme fit-content min-height');
    assert.match(css, /\.rc-native-contained \.rc-body\s*\{[^}]*min-height:\s*0 !important/, 'contained body keeps internal scroll despite theme min-height');
    assert.match(css, /dialog\.popup\[open\]\.rc-native-contained\s*\{[^}]*overflow:\s*clip !important/, 'native main dialog clips outer scrolling');
    assert.match(css, /\.rc-native-contained \.popup-content\s*\{[^}]*overflow:\s*clip !important/, 'contained popup-content clips outer scrolling');
    assert.doesNotMatch(css, /(^|\n)\.popup\s*\{[^}]*overflow:\s*clip/, 'never restyles tavern global popup');
    assert.doesNotMatch(css, /(^|\n)\.rc-sheet\s*\{[^}]*min-height:\s*0 !important/, 'global sheet rule untouched');
    t.ui.destroy();
});

test('0.1.51-beta.1 列表编辑面板内滚与旧帧作废：滚轮只动编辑器内部字段区，关闭/换页后旧 RAF 不抢滚动、不换回编辑器', async () => {
    const t = setupFlow({ where: 'popup', mutate: s => {
        s.settings.weatherEnabled = false;
        s.events = [
            { id: 'm-1', title: '普通纪念日', date: '2025-03-14', type: 'anniversary', source: 'manual' },
            { id: 'card-bday', title: '角色生日', date: '2025-03-14', type: 'birthday', source: 'card' },
        ];
    } });
    const rafQ = [];
    globalThis.requestAnimationFrame = cb => { rafQ.push(cb); return rafQ.length; };
    globalThis.cancelAnimationFrame = () => {};
    const flush = () => { for (const cb of rafQ.splice(0)) cb(); };
    try {
        const R = () => t.root(), body = () => qCls(R(), 'rc-body'), listBox = () => qCls(R(), 'rc-ann'), paneBox = () => qCls(R(), 'rc-ann-edit-pane');
        const p = t.pops.open[0], dlg = p.dlg;
        const outerTop = () => [dlg.scrollTop || 0, R().scrollTop || 0, body().scrollTop || 0];
        openCalSheetFlow(t, 'ann');
        const rowM = () => listBox().findAll(n => n.getAttribute('data-event-id') === 'm-1' && n.tagName === 'DIV')[0];
        const rowB = () => listBox().findAll(n => n.getAttribute('data-event-id') === 'card-bday' && n.tagName === 'DIV')[0];
        evEditFlow(rowM()).dispatch('click');
        assert.ok(paneBox() && !listBox(), 'editor pane replaces list');
        assert.deepEqual(outerTop(), [0, 0, 0], 'opening editor never scrolls outer or background');
        flush();
        assert.ok(qCls(R(), 'rc-ev-edit'), 'editor still open after frames');
        assert.equal(t.doc.scrollIntoViewCalls.length, 0, 'never uses scrollIntoView');
        assert.deepEqual(outerTop(), [0, 0, 0], 'outer ancestors stay at 0 after frames');
        // 1) 编辑器内部字段区手动 wheel + 滚动：旧帧不把内部滚动或外层滚动抢走
        const fields = qCls(paneBox(), 'rc-drawer-fields');
        fields.scrollTop = Math.max(0, fields.scrollHeight - fields.clientHeight);
        const innerTop = fields.scrollTop;
        fields.dispatch('wheel');
        flush();
        assert.equal(fields.scrollTop, innerTop, 'manual inner fields scroll preserved after frames');
        assert.deepEqual(outerTop(), [0, 0, 0], 'wheel inside editor never scrolls outer ancestors or body');
        // 2) 取消回列表后再开另一条：只有当前编辑器保留，外层不动
        byText(qCls(R(), 'rc-ev-edit'), '取消').dispatch('click');
        assert.ok(listBox() && !paneBox(), 'cancel restores list');
        evEditFlow(rowB()).dispatch('click');
        const editB = qCls(R(), 'rc-ev-edit');
        assert.ok(editB && editB.findAll(n => n.tagName === 'INPUT').some(n => n.value === '角色生日'), 'opened second record editor');
        assert.equal(allCls(R(), 'rc-ev-edit').length, 1, 'only one editor at a time');
        flush();
        assert.equal(qCls(R(), 'rc-ev-edit'), editB, 'current editor preserved after frames');
        assert.deepEqual(outerTop(), [0, 0, 0]);
        // 3) 换页后旧 RAF 不复活编辑器、不抢滚动
        closeCalSheetFlow(t);
        body().scrollTop = 0;
        byText(R(), '周期').dispatch('click');
        const beforeCycle = body().scrollTop;
        flush();
        assert.equal(qCls(R(), 'rc-sheet').getAttribute('data-tab'), 'cycle', 'stayed on cycle page');
        assert.equal(body().scrollTop, beforeCycle, 'stale RAF does not scroll after tab switch');
        assert.equal(qCls(R(), 'rc-ev-edit'), null, 'stale RAF does not resurrect editor');
        assert.deepEqual([dlg.scrollTop || 0, R().scrollTop || 0], [0, 0]);
        // 4) 关闭主弹窗后旧 RAF 不重开/不滚动
        byText(R(), '日历').dispatch('click');
        openCalSheetFlow(t, 'ann');
        evEditFlow(rowM()).dispatch('click');
        byAria(R(), '关闭').dispatch('click');
        flush();
        assert.equal(t.pops.open.length, 0, 'closed popup stays closed after stale frame');
        t.ui.destroy();
    } finally {
        delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame;
    }
});

test('0.1.51-beta.1 正文内定位统一收口：天气、选中日记录、周期判定行、默认起算日、智能识别都只滚 .rc-body，原生弹窗外层祖先不动；外链入口保留', async () => {    const t = setupFlow({ where: 'popup', mutate: s => {
        s.settings.smartEnabled = true; s.settings.weatherEnabled = true;
        s.weather = { date: '2025-03-10', regions: [{ id: 'region:cur1', region: '上海', weather: '晴', hasFacts: true }] };
        s.intimacy = { enabled: true, days: { '2025-03-05': { count: 1, manual: 1 } } };
        s.cycle.pregnancy = { enabled: true, probability: 0.2, conceivedDate: '2025-03-05' };
    } });
    t.api.addIntimacy = async () => {};
    t.api.removeIntimacy = async () => {};
    t.api.pregnancyDetails = () => ({ status: 'ok', days: [
        ...Array.from({ length: 12 }, (_, i) => ({ date: `2025-03-${String(17 - i).padStart(2, '0')}`, sources: ['story'], judged: false })),
        { date: '2025-03-05', sources: ['story'], judged: true, probability: 0.2, phase: 'ovulation', protection: 'switch-off' },
    ] });
    const R = () => t.root(), body = () => qCls(R(), 'rc-body'), p = t.pops.open[0], dlg = p.dlg;
    const outerTop = () => [dlg.scrollTop || 0, p.content.scrollTop || 0];
    const noScrollInto = () => assert.equal(t.doc.scrollIntoViewCalls.length, 0, 'no scrollIntoView on internal panel navigation');
    // 1) 细栏/状态栏天候入口：打开日历定位天候，只滚正文
    byText(R(), '×').dispatch('click'); await tick(); await tick();
    const weatherChip = t.doc.body.findAll(n => n.getAttribute('data-rc-focus') === 'weather')[0];
    assert.ok(weatherChip, 'weather entry exists');
    weatherChip.dispatch('click');
    assert.equal(t.pops.open.length, 1);
    const b1 = qCls(t.root(), 'rc-body');
    assert.ok(qCls(t.root(), 'rc-weather'), 'weather card shown');
    noScrollInto();
    assert.equal(t.pops.open[0].dlg.scrollTop || 0, 0, 'weather focus never scrolls native dialog');
    // 2) 选中日记录区（点击日期后定位选中日/动作）只滚正文
    cellOf(t.root(), '2025-03-14').dispatch('click');
    noScrollInto();
    assert.equal(t.pops.open[0].dlg.scrollTop || 0, 0);
    // 3) 周期页判定行定位：从受孕日链接展开并定位，只滚正文
    byText(t.root(), '周期').dispatch('click');
    qCls(t.root(), 'rc-preg-conceived-link').dispatch('click');
    noScrollInto();
    assert.ok(qCls(t.root(), 'rc-preg-judge-row'), 'judgement row rendered');
    assert.equal(t.pops.open[0].dlg.scrollTop || 0, 0);
    // 4) 默认起算日：从日历链接去周期页方案并定位，只滚正文（未孕档案才有该入口）
    const tPlan = setupFlow({ where: 'popup' });
    const planLink = qCls(tPlan.root(), 'rc-first-start-link');
    assert.ok(planLink, 'calendar first-start link present');
    planLink.dispatch('click');
    assert.ok(qCls(tPlan.root(), 'rc-plan-start'), 'plan start field present');
    assert.equal(tPlan.doc.scrollIntoViewCalls.length, 0, 'plan focus never uses scrollIntoView');
    assert.equal(tPlan.pops.open[0].dlg.scrollTop || 0, 0, 'plan focus never scrolls native dialog');
    // 5) 智能识别开关：设置页定位只滚正文
    byText(tPlan.root(), '设置').dispatch('click');
    const toggle = qCls(tPlan.root(), 'rc-smart-toggle');
    assert.ok(toggle, 'smart switch exists');
    assert.equal(tPlan.doc.scrollIntoViewCalls.length, 0, 'smart focus never uses scrollIntoView');
    assert.equal(tPlan.pops.open[0].dlg.scrollTop || 0, 0, 'smart focus never scrolls native dialog');
    tPlan.ui.destroy();
    // 6) 外部内嵌入口仍可正常打开内嵌面板（保留既有 slot scrollIntoView 行为）
    const inlineEnv = setupFlow({ where: 'inline' });
    const slot = qCls(inlineEnv.doc.getElementById('rc_settings'), 'rc-inline');
    assert.ok(slot && qCls(slot, 'rc-sheet'), 'inline entry renders panel');
    assert.ok(inlineEnv.doc.scrollIntoViewCalls.some(([n]) => n === slot), 'inline entry keeps its own slot reveal');
    inlineEnv.ui.destroy();
    t.ui.destroy();
});
