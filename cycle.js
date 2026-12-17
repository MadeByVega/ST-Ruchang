// Fictional story simulation. All dates are story dates in UTC day units.
const DAY = 86400000;
const DEFAULT_NAMES = {
    period: '经期', follicular: '卵泡期', ovulation: '排卵期', luteal: '黄体期',
};
const DEFAULT_DESCRIPTIONS = {
    period: '可能更容易感到疲倦，适合按自己的节奏休息。',
    follicular: '精力可能逐渐恢复。',
    ovulation: '可能更有活力，感受因角色设定而异。',
    luteal: '可能更敏感，也可能和平常一样。',
};
const MODES = new Set(['player', 'notice', 'care', 'custom']);

function parseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const ms = Date.parse(`${value}T00:00:00Z`);
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
    return ms / DAY;
}

function formatDate(day) {
    const date = new Date(day * DAY);
    if (!Number.isFinite(date.getTime())) return null;
    const iso = date.toISOString();
    return /^\d{4}-/.test(iso) ? iso.slice(0, 10) : null;
}

// A stable draw, independent of render order and host random state.
function draw(...parts) {
    let hash = 2166136261;
    const input = JSON.stringify(parts);
    for (let i = 0; i < input.length; i++) {
        hash ^= input.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    hash ^= hash >>> 16;
    hash = Math.imul(hash, 0x7feb352d);
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 0x846ca68b);
    return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

function probability(value) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

function integer(value, fallback, min, max) {
    return typeof value === 'number' && Number.isFinite(value)
        ? Math.max(min, Math.min(max, Math.round(value))) : fallback;
}

function cleanText(value, fallback = '') {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 160) : fallback;
}

/** Return story-derived information only; never modifies the stored cycle. */
export function getCycleInfo(cycle, storyDate) {
    const today = parseDate(storyDate);
    if (!cycle || cycle.enabled === false || today === null) return null;
    const seed = typeof cycle.seed === 'string' ? cycle.seed : 'ruchang';
    const baseLength = integer(cycle.length, 28, 14, 90);
    const manualAnchor = parseDate(cycle.anchorDate);
    // A fixed origin plus a seeded offset makes the initial phase stable even
    // before a player chooses a last-period date.
    const anchor = manualAnchor ?? (parseDate('2000-01-01') + Math.floor(draw(seed, 'initial') * baseLength));
    const regularity = cycle.regularity;
    const jitter = index => {
        if (regularity !== 'occasional' && regularity !== 'irregular') return 0;
        const roll = draw(seed, 'jitter', index);
        if (regularity === 'occasional') return roll < 0.75 ? 0 : (roll < 0.875 ? -2 : 2);
        return Math.floor(roll * 7) - 3;
    };
    // Jitter boundaries rather than summing random durations. This allows
    // efficient lookups in either direction with bounded, stable variation.
    const start = index => anchor + index * baseLength + (index === 0 ? 0 : jitter(index));
    let index = Math.floor((today - anchor) / baseLength);
    while (start(index) > today) index--;
    while (start(index + 1) <= today) index++;
    const periodStart = start(index);
    const length = start(index + 1) - periodStart;
    const periodLength = integer(cycle.periodLength, 5, 1, length - 1);
    const day = today - periodStart + 1;
    const ovulationDay = Math.max(periodLength + 1, length - 14);
    let phase = 'luteal';
    if (day <= periodLength) phase = 'period';
    else if (cycle.ovulationEnabled === true && Math.abs(day - ovulationDay) <= 1) phase = 'ovulation';
    else if (day < ovulationDay) phase = 'follicular';
    const phaseName = cleanText(cycle.phaseNames?.[phase]) || DEFAULT_NAMES[phase];
    const description = cleanText(cycle.phaseDescriptions?.[phase]) || DEFAULT_DESCRIPTIONS[phase];
    const reactions = Array.isArray(cycle.reactions) ? cycle.reactions.flatMap((reaction, i) => {
        const name = cleanText(reaction?.name);
        if (!name || (Array.isArray(reaction.phases) && !reaction.phases.includes(phase))) return [];
        return draw(seed, 'reaction', periodStart, i, name) < probability(reaction.probability) ? [name] : [];
    }) : [];
    const conception = parseDate(cycle.pregnancy?.conceivedDate);
    const gestation = conception !== null && today >= conception ? today - conception + 14 : null;
    const pregnancy = cycle.pregnancy?.enabled === true && gestation !== null
        ? { weeks: Math.floor(gestation / 7), days: gestation % 7, dueDate: formatDate(conception + 266) }
        : null;
    return {
        date: storyDate, day, length, phase, phaseName, description,
        periodStart: formatDate(periodStart),
        ovulationDate: cycle.ovulationEnabled === true ? formatDate(periodStart + ovulationDay - 1) : null,
        reactions, pregnancy,
    };
}

/** Only an explicit story opportunity may be evaluated; the caller saves any result. */
export function evaluatePregnancy(cycle, opportunity) {
    const date = parseDate(opportunity?.date);
    if (cycle?.enabled === false || cycle?.pregnancy?.enabled !== true) {
        return { eligible: false, conceived: false, reason: 'disabled' };
    }
    if (date === null || typeof opportunity?.id !== 'string' || !opportunity.id.trim()) {
        return { eligible: false, conceived: false, reason: 'invalid-opportunity' };
    }
    if (parseDate(cycle.pregnancy.conceivedDate) !== null) {
        return { eligible: false, conceived: false, reason: 'already-conceived' };
    }
    const roll = draw(cycle.seed ?? 'ruchang', 'pregnancy', opportunity.date, opportunity.id);
    return { eligible: true, conceived: roll < probability(cycle.pregnancy.probability), reason: 'evaluated' };
}

const MILESTONES = new Set([100, 200, 300, 365, 520, 666, 777, 999, 1000, 1314]);
const ANNIVERSARY_TYPES = new Set(['first_meet', 'first_date', 'relationship', 'birthday', 'anniversary', 'other']);

function anniversaryNotes(events, storyDate) {
    const today = parseDate(storyDate);
    if (today === null || !Array.isArray(events)) return [];
    return events.flatMap(event => {
        if (!event || event.deleted || !ANNIVERSARY_TYPES.has(event.type)) return [];
        const origin = parseDate(event.date);
        const title = cleanText(event.title);
        if (origin === null || origin > today || !title) return [];
        const days = today - origin + 1;
        if (days === 1) return [`${title}：纪念日`];
        const years = Number(storyDate.slice(0, 4)) - Number(event.date.slice(0, 4));
        const monthDay = event.date.slice(5);
        const leapFallback = monthDay === '02-29' && storyDate.slice(5) === '02-28'
            && parseDate(`${storyDate.slice(0, 4)}-02-29`) === null;
        const annual = years > 0 && (storyDate.slice(5) === monthDay || leapFallback);
        if (annual) return [`${title}：满${years}周年`];
        return MILESTONES.has(days) ? [`${title}：第${days}天里程碑`] : [];
    });
}

function permissionLine(mode, customInstruction, facts) {
    if (!facts || !MODES.has(mode) || mode === 'player') return '';
    if (mode === 'notice') return facts;
    if (mode === 'care') return `${facts}。可自然表达关心，避免生硬重复。`;
    const instruction = cleanText(customInstruction);
    return instruction ? `${facts}。${instruction}` : '';
}

/** Return only explicitly shared story facts; private settings and seeds never appear. */
export function buildInjection(state) {
    if (!state || state.settings?.enabled === false || state.settings?.injectEnabled === false
        || parseDate(state.storyDate) === null) return '';
    const lines = [];
    const info = state.settings?.cycleEnabled === false ? null : getCycleInfo(state.cycle, state.storyDate);
    if (info) {
        const details = [`剧情生理阶段：${info.phaseName}`];
        const description = cleanText(state.cycle.phaseDescriptions?.[info.phase]);
        if (description) details.push(description);
        if (info.reactions.length) details.push(`可能的感受：${info.reactions.join('、')}`);
        if (info.pregnancy) details.push(`虚构孕期：${info.pregnancy.weeks}周${info.pregnancy.days}天`);
        const line = permissionLine(state.cycle.mode ?? 'notice', state.cycle.customInstruction, details.join('；'));
        if (line) lines.push(line);
    }
    const anniversary = state.settings?.anniversaries;
    if (anniversary?.enabled === true && state.settings?.calendarEnabled !== false) {
        const notes = anniversaryNotes(state.events, state.storyDate);
        const line = permissionLine(anniversary.mode ?? 'notice', anniversary.customInstruction,
            notes.length ? notes.join('；') : '');
        if (line) lines.push(line);
    }
    return lines.join('\n');
}
