// Story-only discovery instructions. The caller also gates on global settings
// and the current story date before including this in a cycle notification.
const DISCOVERY = Object.freeze({
    self: '由本人先察觉',
    partner: '由伴侣先察觉',
    friend: '由朋友先察觉',
    accident: '通过意外线索发现',
});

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
    let plan;
    if (choice === 'custom') {
        const text = typeof cycle.discoveryText === 'string'
            ? cycle.discoveryText.trim().replace(/\s+/g, ' ').slice(0, 160) : '';
        if (!text) return '';
        plan = text;
    } else if (choice === 'random') {
        const seed = typeof cycle.seed === 'string' ? cycle.seed : 'ruchang';
        const options = Object.values(DISCOVERY);
        plan = options[discoveryIndex(seed, cycle.pregnancy.conceivedDate)];
    } else if (Object.hasOwn(DISCOVERY, choice)) {
        plan = DISCOVERY[choice];
    } else {
        return '';
    }
    return `发现安排：${plan}。尚未揭示时自然推进，已揭示则不重复；其他人需经剧情得知。`;
}
