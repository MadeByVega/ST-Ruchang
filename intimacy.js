import { fingerprint, validDate } from './timeline.js?v=0.1.44-beta.2';

// 亲密记录：只记“哪一天、来自哪条消息（发送者+时间+正文的散列）、有没有明确的避孕措施”，不存正文。
// 剧情记录跟着原消息走：消息被改写、翻页换掉或撤回后就看不到；玩家补记的记录一直有效，删掉才消失。
// 只弱引用当前消息；每次仍核对会影响 token 的原始字段，无时间时也核对楼层索引。
const messageTokenCache = new WeakMap();
export function messageToken(message, index) {
    const isUser = message.is_user, sendDate = message.send_date, mes = message.mes;
    const fallbackIndex = sendDate ? undefined : index;
    const cached = messageTokenCache.get(message);
    if (cached && Object.is(cached.isUser, isUser) && Object.is(cached.sendDate, sendDate)
        && Object.is(cached.mes, mes) && Object.is(cached.fallbackIndex, fallbackIndex)) return cached.token;
    const token = `${isUser ? 'user' : 'character'}:${fingerprint(sendDate || `index:${index}`)}:${fingerprint(mes || '')}`;
    // 宿主有时提供可原地修改的 Date 等对象；只缓存能按值核对的输入。
    if (typeof mes === 'string' && (sendDate == null || typeof sendDate === 'string' || typeof sendDate === 'number')) {
        messageTokenCache.set(message, { isUser, sendDate, mes, fallbackIndex, token });
    }
    return token;
}
// Historical records also bind floor and selected page, including same-text
// alternatives. Existing messageToken and old records remain unchanged.
export function historyMessageToken(message,index) {
    const page=message?.swipe_id??message?.swipeId??(message?.swipes?.length>1?null:0);
    return `history:${index}:${page}:${messageToken(message,index)}`;
}
export function historicalMessageVisible(m) {
    if(!m||typeof m.mes!=='string'||m.deleted||m.extra?.bbs_omit||m.is_hidden===true||m.hidden===true||m.extra?.is_hidden===true||m.extra?.hidden===true)return false;
    if(m.isTool===true||m.tool===true||m.tool_call===true||m.tool_calls||m.tool_call_id||m.toolCallId||m.function_call||m.extra?.isTool===true||m.extra?.tool===true||m.extra?.placeholder===true||m.extra?.is_placeholder===true)return false;
    const kind=String(m.extra?.type??m.extra?.kind??m.extra?.role??'').toLowerCase();
    if(/(?:tool|command|slash|placeholder|generating)/.test(kind)||m.extra?.tool_call===true||m.extra?.isPlaceholder===true||m.extra?.is_system===true)return false;
    if(typeof m.role==='string'&&m.role.toLowerCase()==='tool')return false;
    if(typeof m.role==='string'&&m.role.toLowerCase()==='system'&&m.extra?.bbs_hidden!==true)return false;
    if(m.is_system&&m.extra?.bbs_hidden!==true)return false;
    const page=m.swipe_id??m.swipeId??(m.swipes?.length>1?null:0);
    if(!Number.isSafeInteger(page)||page<0)return false;
    if(Array.isArray(m.swipes)&&m.swipes.length>0&&(typeof m.swipes[page]!=='string'||m.swipes[page]!==m.mes))return false;
    return true;
}
export function visibleTokens(chat) {
    return new Set((Array.isArray(chat) ? chat : []).flatMap((m, i) => m && !m.is_system && typeof m.mes === 'string' ? [messageToken(m, i)] : []));
}
export const MANUAL_PREFIX = 'manual:';
export const isManualToken = token => typeof token === 'string' && token.startsWith(MANUAL_PREFIX);
const protectionOf = value => (value === true || value === false ? value : null);
const scoped = (chatId, persona) => r => !!r && typeof r === 'object' && r.chat === chatId && r.persona === persona;
const removedKey = (chatId, persona, token) => `${chatId}|${persona}|${token}`;
export const historyRemovedDayKey=(chatId,persona,date)=>removedKey(chatId,persona,`history-day:${date}`);
const SOURCES = new Set(['story', 'smart', 'manual']);

/**
 * 当前能看到的亲密记录（按日期排序）。legacy 是旧版怀孕判定留下的记录（{date, token}），只读不改写；
 * 同一条消息只算一次，玩家删掉的不再出现。
 */
export function intimacyRecords(data, chat, chatId, persona, legacy = []) {
    const own = (Array.isArray(data?.intimacyRecords) ? data.intimacyRecords : []).filter(scoped(chatId, persona));
    const old = Array.isArray(legacy) ? legacy : [];
    if (!own.length && !old.length) return [];
    const removed = new Set(Array.isArray(data?.intimacyRemoved) ? data.intimacyRemoved : []);
    // Build both visibility views in one pass; old records retain their old rules.
    const selectedPage=m=>Number.isSafeInteger(m?.swipe_id ?? m?.swipeId) ? (m.swipe_id ?? m.swipeId) : Array.isArray(m?.swipes)&&m.swipes.length>1 ? null : 0;
    const relevant=new Map(own.filter(r=>r?.bbsKeep===true && typeof r.token==='string').map(r=>[r.token,r.bbsPage]));
    const history=own.some(r=>typeof r?.token==='string'&&r.token.startsWith('history:'));
    const visible=new Set(),current=new Set();
    for(const [i,m] of (Array.isArray(chat)?chat:[]).entries()) {
        if(!m || typeof m.mes!=='string')continue;
        if(m.is_system && (m.extra?.bbs_hidden!==true || relevant.size===0 && !history))continue;
        const mark=messageToken(m,i);
        if(history && historicalMessageVisible(m))visible.add(historyMessageToken(m,i));
        if(!m.is_system)visible.add(mark);
        if(relevant.has(mark) && relevant.get(mark)!==null && relevant.get(mark)===selectedPage(m)
            && (!m.is_system || m.extra?.bbs_hidden===true) && !m.extra?.bbs_omit && !m.deleted)current.add(mark);
    }
    const out = new Map();
    const add = (r, source) => {
        if (!r || !validDate(r.date) || typeof r.token !== 'string' || out.has(r.token)) return;
        if (removed.has(removedKey(chatId, persona, r.token))) return;
        if (!isManualToken(r.token) && (r.bbsKeep===true ? r.bbsPage===null || !current.has(r.token) : !visible.has(r.token))) return;
        out.set(r.token, { date: r.date, token: r.token, source, protection: protectionOf(r.protection) });
    };
    for (const r of own)
        add(r, isManualToken(r.token) ? 'manual' : SOURCES.has(r.source) ? r.source : 'story');
    for (const r of old) add(r, 'story');
    return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}
/** 月历用：每天几条、各来自哪里。 */
export function intimacyDays(records) {
    const days = {};
    for (const r of Array.isArray(records) ? records : []) {
        const d = days[r.date] ??= { count: 0, story: 0, smart: 0, manual: 0 };
        d.count++; d[r.source] = (d[r.source] || 0) + 1;
    }
    return days;
}
/** 记下一条剧情（或智能识别）里认出的亲密；同一条消息只记一次，玩家删过的不再记。 */
export function recordIntimacy(data, chatId, persona, { date, token, source = 'story', protection = null }) {
    if (!validDate(date) || typeof token !== 'string' || !token || isManualToken(token)) return false;
    const list = Array.isArray(data.intimacyRecords) ? data.intimacyRecords : [];
    if (list.some(r => scoped(chatId, persona)(r) && r.token === token)) return false;
    if ((Array.isArray(data.intimacyRemoved) ? data.intimacyRemoved : []).includes(removedKey(chatId, persona, token))) return false;
    const p = protectionOf(protection);
    data.intimacyRecords = [...list, { chat: chatId, persona, date, token, source: source === 'smart' ? 'smart' : 'story', ...(p !== null ? { protection: p } : {}) }];
    return true;
}
/** 玩家在月历上补记一次；返回这条记录的标记。 */
export function addManualIntimacy(data, chatId, persona, date, protection = null, id = null) {
    if (!validDate(date)) throw new Error('日期无效');
    const token = MANUAL_PREFIX + (typeof id === 'string' && id ? id : (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`));
    const p = protectionOf(protection);
    data.intimacyRecords = [...(Array.isArray(data.intimacyRecords) ? data.intimacyRecords : []), { chat: chatId, persona, date, token, source: 'manual', ...(p !== null ? { protection: p } : {}) }];
    return token;
}
/**
 * 删掉这一天的全部亲密记录：补记的直接删，剧情里认出的记成“已删”，原消息还在也不再算。
 * 返回被删的标记，由调用方一并去掉对应的怀孕判定。
 */
export function removeIntimacyDay(data, chat, chatId, persona, date, legacy = []) {
    const tokens = intimacyRecords(data, chat, chatId, persona, legacy).filter(r => r.date === date).map(r => r.token);
    if (!tokens.length) return [];
    const drop = new Set(tokens);
    data.intimacyRecords = (Array.isArray(data.intimacyRecords) ? data.intimacyRecords : []).filter(r => !(scoped(chatId, persona)(r) && drop.has(r.token)));
    const story = tokens.filter(t => !isManualToken(t)).map(t => removedKey(chatId, persona, t));
    data.intimacyRemoved = [...new Set([...(Array.isArray(data.intimacyRemoved) ? data.intimacyRemoved : []), ...story, historyRemovedDayKey(chatId,persona,date)])];
    return tokens;
}
