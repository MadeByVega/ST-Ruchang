// 共享测试工具（非 .test.mjs，不会被测试运行器当用例执行）。
// 默认使用合成卡。仅显式提供 RUCHANG_TEST_CARD_DIR 时才读取本机图片，模型回包一律使用测试替身。
import fs from 'node:fs';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { cardBirthday } from '../card-birthday.js';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CARD_DIR = process.env.RUCHANG_TEST_CARD_DIR?.trim() || '';

function readPngChunks(file) {
    const buf = fs.readFileSync(file);
    let off = 8;
    const texts = {};
    while (off + 8 <= buf.length) {
        const len = buf.readUInt32BE(off);
        const type = buf.toString('latin1', off + 4, off + 8);
        const s = off + 8, e = s + len;
        if (e > buf.length) break;
        if (type === 'tEXt') {
            const n = buf.indexOf(0, s);
            if (n > s && n < e) texts[buf.toString('latin1', s, n)] = buf.toString('utf8', n + 1, e);
        } else if (type === 'iTXt') {
            const n = buf.indexOf(0, s);
            if (n > s && n < e) {
                const k = buf.toString('latin1', s, n);
                let p = n + 1;
                const compressed = buf[p] === 1;
                p += 2;
                p = buf.indexOf(0, p) + 1;
                p = buf.indexOf(0, p) + 1;
                if (p > 0 && p <= e && !texts[k]) {
                    let raw = buf.subarray(p, e);
                    if (compressed) { try { raw = inflateSync(raw); } catch {} }
                    texts[k] = Buffer.from(raw).toString('utf8');
                }
            }
        }
        off = e + 4;
        if (type === 'IEND') break;
    }
    return texts;
}

let cachedCards = null;
export function loadRealCards() {
    if (!CARD_DIR) throw new Error('读取本机卡片须先指定 RUCHANG_TEST_CARD_DIR');
    if (cachedCards) return cachedCards.map(c => structuredClone(c));
    const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const p = path.join(dir, e.name);
        return e.isDirectory() ? walk(p) : (e.isFile() && e.name.toLowerCase().endsWith('.png') ? [p] : []);
    });
    const files = walk(CARD_DIR).sort();
    const out = files.map((file, idx) => {
        const t = readPngChunks(file);
        let raw = null;
        for (const k of ['ccv3', 'chara']) {
            if (t[k]) { try { const j = JSON.parse(Buffer.from(t[k], 'base64').toString('utf8')); if (j && (j.name || j.data?.name)) { raw = j; break; } } catch {} }
        }
        if (!raw) throw new Error('无法解析角色卡 PNG #' + (idx + 1));
        const d = raw.data || raw;
        const desc = d.description || '', pers = d.personality || '';
        const firstMes = d.first_mes || '';
        const alternateGreetings = Array.isArray(d.alternate_greetings) ? d.alternate_greetings.filter(x => typeof x === 'string' && x.trim()) : [];
        const book = d.character_book || null;
        const card = {
            name: d.name || raw.name || path.basename(file, '.png'),
            avatar: path.basename(file),
            description: desc, personality: pers, scenario: d.scenario || '',
            first_mes: firstMes, mes_example: d.mes_example || '',
            character_book: book,
            data: {
                description: desc, personality: pers, scenario: d.scenario || '', first_mes: firstMes,
                mes_example: d.mes_example || '', alternate_greetings: alternateGreetings,
                character_book: book, extensions: d.extensions || {}, creator_notes: d.creator_notes || '',
            },
        };
        const openings = [firstMes, ...alternateGreetings].filter(x => typeof x === 'string' && x.trim());
        return {
            index: idx, key: 'card-' + idx, file, fileName: path.basename(file),
            name: card.name, card, description: desc, personality: pers, firstMes,
            alternateGreetings, openings, localBirthday: cardBirthday([desc, pers].filter(Boolean), card.name, 'char'),
        };
    });
    cachedCards = out;
    return out.map(c => structuredClone(c));
}

// 多卡用例按下标选取不同档案。常规回归不依赖本机文件，额外回放也可使用不足 13 张的目录。
export function loadSuiteCards() {
    const cards = CARD_DIR ? loadRealCards() : [];
    if (CARD_DIR && !cards.length) throw new Error('指定目录中没有 PNG 角色卡');
    const cities = ['香港', '北京', '南京', '杭州', '上海', '广州', '成都', '哈尔滨', '三亚', '昆明', '武汉', '台北', '深圳'];
    for (let i = cards.length; i < cities.length; i++) {
        const city = cities[i], name = '测试角色' + (i + 1);
        const description = '现居：' + city + '\n生日：5月' + (i + 1) + '日';
        const firstMes = '2031年3月' + (i + 1) + '日。地点：' + city + '。天气：小雨。';
        const alternateGreetings = ['地点：' + city + '市中心医院。', '地点：' + city + '咖啡馆。', '清晨，窗边放着一束花。', '2032年2月29日，地点：' + city + '。'];
        const data = { name, description, personality: '', first_mes: firstMes, alternate_greetings: alternateGreetings };
        const card = { ...data, avatar: 'fixture-' + i + '.png', data };
        cards.push({ index: i, key: 'fixture-' + i, name, card, description, personality: '', firstMes,
            alternateGreetings, openings: [firstMes, ...alternateGreetings] });
    }
    return cards;
}

const url = s => 'data:text/javascript,' + encodeURIComponent(s);
let hostSeq = 0;

export function makeDefaultReplies() {
    return {
        birthday: () => ({ month: null, day: null, evidence: '' }),
        prepass: () => ({ storyDate: null, dateEvidence: { kind: 'none', value: null }, storyTime: null, weatherRegions: [] }),
        full: () => ({ storyDate: null, dateEvidence: { kind: 'none', value: null }, storyTime: null, weatherRegions: [], events: [] }),
    };
}

/**
 * 加载真实 index.js 的隔离宿主实例。ui.js / 更新检查 / 记忆插件接口用桩，业务模块全是仓库真实代码。
 * 模型回包分三类：birthday（只找...）、prepass（含 玩家新消息：\n）、full（其余）。
 * 钩子签名：fn({ prompt, body, kind, sendDateIndex }) 可返回对象或 JSON 字符串；抛错即模拟接口失败。
 */
export async function createHost(tag = 'h') {
    const idTag = (++hostSeq) + '-' + tag.replace(/[^a-zA-Z0-9_-]/g, '');
    const listeners = {};
    const shared = {};
    const power = { persona_description: '' };
    const sends = [], prepassPrompts = [], fullPrompts = [], birthdayPrompts = [];
    let active = null;
    let rawCalls = 0;
    const hooks = makeDefaultReplies();
    const globalSent = { chat: 0, received: 0 };

    const openaiStub = url('export const proxies=[];export function createGenerationParameters(settings,model,type,messages){return {chat_completion_source:settings.chat_completion_source||"deepseek",model:model||"deepseek-flash",messages,stream:true,max_tokens:9,reverse_proxy:""};}export function getChatCompletionModel(){return "deepseek-flash";}');
    const eventTypes = {
        CHAT_CHANGED: 'chat', MESSAGE_SENT: 'sent', MESSAGE_RECEIVED: 'received', MESSAGE_DELETED: 'deleted',
        MESSAGE_EDITED: 'edited', PERSONA_CHANGED: 'persona', GENERATION_STARTED: 'generating', GENERATION_ENDED: 'ended',
        GENERATION_STOPPED: 'stopped', CHARACTER_MESSAGE_RENDERED: 'rendered', USER_MESSAGE_RENDERED: 'userrendered',
        MESSAGE_SWIPED: 'swiped', MESSAGE_UPDATED: 'updated', WORLD_INFO_ACTIVATED: 'world', GENERATION_ENDED_TRANSCRIPTION: 'ended2',
    };
    const emit = (key, ...args) => {
        for (const fn of [...(listeners[key] || [])]) fn(...args);
    };
    const mkChat = (chatId, cardObj, chat, opts = {}) => {
      const extPrompts = {};
      return {
        chatId, characterId: opts.characterId ?? 0, groupId: opts.groupId ?? null,
        characters: [cardObj], name1: opts.name1 || '汤圆', name2: cardObj.name || '角色',
        chat: chat || [{ mes: '2031年3月14日，晴。', is_user: false, send_date: chatId + '-0' }],
        chatMetadata: {}, extensionSettings: shared, powerUserSettings: power,
        mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'deepseek', reverse_proxy: '', ...(opts.chatCompletionSettings || {}) },
        getChatCompletionModel: () => 'deepseek-flash',
        ChatCompletionService: {
            sendRequest: async (body, stream, signal) => {
                const prompt = body.messages?.[0]?.content || '';
                const kind = prompt.startsWith('只找') ? 'birthday' : (prompt.includes('玩家新消息：\n') ? 'prepass' : 'full');
                sends.push({ body, prompt, kind, stream });
                if (kind === 'prepass') prepassPrompts.push(prompt);
                else if (kind === 'birthday') birthdayPrompts.push(prompt);
                else fullPrompts.push(prompt);
                const out = await hooks[kind]({ prompt, body, kind, chatId: active?.chatId });
                return typeof out === 'string' ? out : JSON.stringify(out ?? {});
            },
        },
        generateRaw: async () => { rawCalls++; throw new Error('generateRaw forbidden'); },
        eventTypes, eventSource: {
            on: (k, fn) => { (listeners[k] = listeners[k] || []).push(fn); },
            makeLast: (k, fn) => { (listeners[k] = listeners[k] || []).unshift(fn); },
            emit, removeListener: (k, fn) => { listeners[k] = (listeners[k] || []).filter(f => f !== fn); },
        },
        saveSettingsDebounced() {}, saveMetadataDebounced() {},
        setExtensionPrompt(k, v, ...rest) { extPrompts[k] = { value: v, args: rest }; },
        extensionPrompts: extPrompts,
        ...(opts.extraContext || {}),
      };
    };

    active = mkChat('boot-' + idTag, { name: '测试角色', avatar: 'boot.png' }, []);
    active.chatId = undefined;
    globalThis.SillyTavern = { getContext: () => active };
    globalThis.document = { readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
    globalThis.location = { reload() {} };
    globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    globalThis.toastr = { info() {}, warning() {}, error() {} };
    globalThis.fetch = () => { throw new Error('离线宿主测试禁止真实 fetch 外发'); };
    if (globalThis.oai_settings) globalThis.oai_settings.openai_max_tokens = 55555;
    else globalThis.oai_settings = { openai_max_tokens: 55555 };

    let source = fs.readFileSync(path.join(REPO_ROOT, 'index.js'), 'utf8');
    source = source.replace("'/scripts/personas.js'", `'${url('export let user_avatar="persona-fixture.png"; export function setAvatar(v){user_avatar=v;}')}'`)
        .replace("'/scripts/user.js'", `'${url('export function getCurrentUserHandle(){return "account"}')}'`)
        .replace("'/scripts/extensions.js'", `'${url('export const extensionTypes={}')}'`)
        .replace("'/scripts/openai.js'", `'${openaiStub}'`)
        .replace("'/script.js'", `'${url('export function isGenerating(){return false}')}'`)
        .replace("'/scripts/group-chats.js'", `'${url('export const is_group_generating=false')}'`)
        .replace(/'\.\/ui\.js\?v=[^']+'/, "'" + url(`export function mountUI(api){globalThis["RC_SUITE_API_${idTag}"]=api;return {refresh(){}}}`) + "'")
        .replace(/'\.\/update-check\.js\?v=[^']+'/, `'${url('export function createUpdateChecker(){return {check(){},invalidate(){},getStatus(){return null}}}')}'`)
        .replace(/'\.\/memory-source\.js\?v=[^']+'/, `'${url('export function readMemoryScene(c){return null}')}'`);
    source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (_, name, v) => `'${pathToFileURL(path.join(REPO_ROOT, name)).href}?v=${v}'`)
        + `\n// host-${idTag}-${Math.random()}`;
    try {
        await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    } catch (err) {
        console.error('HOST_IMPORT_ERROR:', err?.message || String(err));
        process.exit(2);
    }
    const api = globalThis['RC_SUITE_API_' + idTag];

    const flush = async () => {
        for (let i = 0; i < 20; i++) await Promise.resolve();
        await new Promise(r => setTimeout(r, 0));
        for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    const go = chatCtx => {
        active = chatCtx;
        for (const fn of (listeners.chat || [])) fn();
        return api.getState();
    };
    const newChat = (chatId, cardObj, messages, opts = {}) => {
        const ctx = mkChat(chatId, cardObj, messages, opts);
        return go(ctx);
    };
    // 模拟玩家发一条消息（走宿主真实 MESSAGE_SENT 流程）
    const sendPlayer = async text => {
        const idx = active.chat.length;
        active.chat.push({ mes: text, is_user: true, send_date: 'p-' + (++globalSent.chat) });
        for (const fn of (listeners.sent || [])) fn(idx);
        await flush();
        return api.getState();
    };
    // 模拟一轮角色回复（默认 非流式 received→rendered→ended；mode='stream' 或 'regenerate' 可选）
    const receiveChar = async (text, { mode = 'normal', eventType = 'normal' } = {}) => {
        const type = eventType || 'normal';
        let idx;
        if (mode === 'regenerate') {
            idx = active.chat.length - 1;
            for (const fn of (listeners.generating || [])) fn('regenerate', {}, false);
            active.chat[idx].mes = text;
        } else {
            for (const fn of (listeners.generating || [])) fn('normal', {}, false);
            idx = active.chat.length;
            active.chat.push({ mes: text, is_user: false, send_date: 'r-' + (++globalSent.received) });
        }
        const fire = name => { for (const fn of (listeners[name] || [])) fn(idx, type); };
        if (mode === 'stream') {
            for (const fn of (listeners.ended || [])) fn(active.chat.length);
            fire('received'); fire('rendered');
        } else {
            fire('received'); fire('rendered');
            for (const fn of (listeners.ended || [])) fn(active.chat.length);
        }
        await flush();
        await api.flushSmartBirthdays?.();
        await flush();
        return api.getState();
    };
    const promptsSent = () => Object.values(active?.extensionPrompts || {}).map(v => (typeof v === 'string' ? v : v?.value)).filter(Boolean).map(String);
    const meta = () => active?.chatMetadata?.ruchang || {};

    return {
        api, mkChat, go, newChat, sendPlayer, receiveChar, flush, emit,
        onKind(kind, fn) { hooks[kind] = fn; },
        setPersonaDescription(text) { power.persona_description = text; },
        get state() { return api.getState(); },
        get active() { return active; },
        get sends() { return sends; },
        get fullPrompts() { return fullPrompts; },
        get prepassPrompts() { return prepassPrompts; },
        get birthdayPrompts() { return birthdayPrompts; },
        get rawCalls() { return rawCalls; },
        promptsSent, meta,
        get shared() { return shared; },
    };
}

export function validDateStr(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')); }
export const dayDiff = (from, to) => (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
export const addDaysStr = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// 智能日期回包的两种正确形状（relative 时 storyDate 传 null，由宿主按日历加减计算）
export const exactDateEvidence = (dateStr, quote) => ({ storyDate: dateStr, dateEvidence: { kind: 'exact', value: quote || dateStr } });
export const relDateEvidence = (quote, amount, unit = 'day', advanced = true) => ({ storyDate: null, dateEvidence: { kind: 'relative', value: quote, amount, unit, advanced } });


