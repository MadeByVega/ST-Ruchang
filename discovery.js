import { CHARACTER_DISCOVERY_TEXTS } from './profile-copy.js?v=0.1.41-beta.13';

// Story-only discovery instructions. The caller also gates on global settings
// and the current story date before including this in a cycle notification.
export const DEFAULT_DISCOVERY_TEXTS = Object.freeze({
    self: '晨起又一阵恶心，掐着日子一算，自己先起了疑心',
    partner: '角色留意到最近饭量变了、闻到某些气味就皱眉，先开了口',
    friend: '相熟的朋友见最近总犯困、口味也变了，半开玩笑地点破',
    accident: '一次意外的不适或诊脉、检查，旁人先一步知道了结果',
});
const cleanText=value=>typeof value==='string' ? value.trim().replace(/\s+/g,' ').slice(0,160) : '';
function safePartnerName(value) {
    const name=typeof value==='string'?value.trim():'';
    return name && name.length<=24 && /^[\p{L}\p{N}·・._ -]+$/u.test(name) && /\p{L}/u.test(name)
        && !/(?:多人|多角色|多主角|群像|合卡|双人|双主角|\band\b)/i.test(name) && !/[和与]/.test(name.slice(1,-1)) ? name : '角色';
}
function defaultPlan(choice,partnerName,owner) {
    if (owner === 'character') return CHARACTER_DISCOVERY_TEXTS[choice];
    return choice==='partner' ? safePartnerName(partnerName)+DEFAULT_DISCOVERY_TEXTS.partner.slice(2) : DEFAULT_DISCOVERY_TEXTS[choice];
}

function validDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function discoveryIndex(seed, date) {
    let hash = 2166136261;
    const input = JSON.stringify([seed, 'discovery', date]);
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x7feb352d);
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 0x846ca68b);
    return ((hash ^ (hash >>> 16)) >>> 0) % 4;
}

/** A conditional narrative plan, never a claim that anyone already knows. */
export function discoveryInstruction(cycle,partnerName='角色',owner='user') {
    if (!cycle || cycle.enabled === false || cycle.pregnancy?.enabled !== true
        || !validDate(cycle.pregnancy.conceivedDate)
        || !['notice', 'care', 'custom'].includes(cycle.mode ?? 'notice')) return '';

    const choice = cycle.discovery ?? 'random';
    if (choice === 'known') return '';
    let plan;
    if (choice === 'custom') {
        const text = cleanText(cycle.discoveryText);
        if (!text) return '';
        plan = text;
    } else if (choice === 'random') {
        const seed = typeof cycle.seed === 'string' ? cycle.seed : 'ruchang';
        const keys = Object.keys(DEFAULT_DISCOVERY_TEXTS);
        const selected=keys[discoveryIndex(seed, cycle.pregnancy.conceivedDate)];
        plan = cleanText(cycle.discoveryTexts?.[selected]) || defaultPlan(selected,partnerName,owner);
    } else if (Object.hasOwn(DEFAULT_DISCOVERY_TEXTS, choice)) {
        plan = cleanText(cycle.discoveryTexts?.[choice]) || defaultPlan(choice,partnerName,owner);
    } else {
        return '';
    }
    return `发现安排：${plan}。尚未揭示时自然推进，已揭示则不重复；其他人需经剧情得知。`;
}
