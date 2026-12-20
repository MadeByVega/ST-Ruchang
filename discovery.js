// Story-only discovery instructions. The caller also gates on global settings
// and the current story date before including this in a cycle notification.
export const DEFAULT_DISCOVERY_TEXTS = Object.freeze({
    self: '晨起又一阵恶心，掐着日子一算，自己先起了疑心',
    partner: '对方留意到最近饭量变了、闻到某些气味就皱眉，先开了口',
    friend: '相熟的朋友见最近总犯困、口味也变了，半开玩笑地点破',
    accident: '一次意外的不适或诊脉、检查，旁人先一步知道了结果',
});
const cleanText=value=>typeof value==='string' ? value.trim().replace(/\s+/g,' ').slice(0,160) : '';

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
export function discoveryInstruction(cycle) {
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
        plan = cleanText(cycle.discoveryTexts?.[selected]) || DEFAULT_DISCOVERY_TEXTS[selected];
    } else if (Object.hasOwn(DEFAULT_DISCOVERY_TEXTS, choice)) {
        plan = cleanText(cycle.discoveryTexts?.[choice]) || DEFAULT_DISCOVERY_TEXTS[choice];
    } else {
        return '';
    }
    return `发现安排：${plan}。尚未揭示时自然推进，已揭示则不重复；其他人需经剧情得知。`;
}
