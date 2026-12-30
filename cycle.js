import { discoveryInstruction } from './discovery.js?v=0.1.51-beta.2';
import { SPECIAL_PRESETS, CHARACTER_TEMPLATES } from './profile-copy.js?v=0.1.51-beta.2';
import { getAboSettings, getAboProfile, getAboContext, getAboPhase } from './abo-cycle.js?v=0.1.51-beta.2';
export { getAboSettings, getAboProfile } from './abo-cycle.js?v=0.1.51-beta.2';
export { SPECIAL_PRESETS, ABO_PRESETS, CHARACTER_TEMPLATES, CHARACTER_DISCOVERY_TEXTS } from './profile-copy.js?v=0.1.51-beta.2';
export { DEFAULT_DISCOVERY_TEXTS } from './discovery.js?v=0.1.51-beta.2';
export { cardBirthday } from './card-birthday.js?v=0.1.51-beta.2';

// Fictional story simulation. All dates are story dates in UTC day units.
const DAY = 86400000;
const DEFAULT_NAMES = {
    period: '经期', follicular: '卵泡期', ovulation: '排卵期', luteal: '黄体期',
};
export const DEFAULT_DESCRIPTIONS = Object.freeze({
    period: '下腹发胀，容易疲倦。',
    follicular: '精力逐渐恢复，气色变好。',
    ovulation: '分泌物增多，精神较好。',
    luteal: '胸部发胀，容易困倦。',
});
export const DEFAULT_PREGNANCY_DESCRIPTIONS = Object.freeze({
    early: '身子容易乏，早些歇着会舒服些。',
    middle: '身子渐渐适应，精神和气色都好了些。',
    late: '肚子沉了，走动慢些，多半想找地方歇着。',
});
export const DEFAULT_PREGNANCY_REACTIONS = Object.freeze({
    early:Object.freeze(['早起有些反胃，吃两口清淡的才压下去。','闻到油烟或浓重的气味，胃里一阵翻腾。','胃口时好时坏，忽然很想吃点酸的。','白天也犯困，坐着坐着就想合眼。']),
    middle:Object.freeze(['胃口回来了，饭后却容易撑着。','腰背久坐后有些酸，起身要缓一缓。','安静下来时，偶尔觉得肚子里轻轻一动。','腿脚到傍晚有点发沉。']),
    late:Object.freeze(['夜里翻身费劲，常常醒来一两回。','吃一点就觉得饱，得少食多餐。','弯腰系鞋、起身下床都要扶一把，慢慢来。','肚子偶尔发紧一阵，歇一歇又松开。']),
});
export const DEFAULT_PREGNANCY_BABY = Object.freeze({
    early:'宝宝还很小，正一点点长出雏形。',
    middle:'宝宝长得快了，动静慢慢明显起来。',
    late:'宝宝已经不小，动起来更有劲，也在慢慢长结实。',
});
export const DEFAULT_LACTATION_DESCRIPTION = '胸口偶尔发胀，偶尔会渗出一点初乳，多数时候并不明显。';
export const DEFAULT_POSTPARTUM_LACTATION_DESCRIPTION = '产后起初乳汁不多，之后渐渐多起来；胸口时常发胀，喂过后会松快些。';
// Fictional game weights, not medical probabilities.
export const DEFAULT_PHASE_PROBABILITIES = Object.freeze({
    period: 0.02, follicular: 0.10, ovulation: 0.30, luteal: 0.03,
});
const MODES = new Set(['player', 'notice', 'care', 'custom']);
const SPECIAL_KINDS = new Set(['custom']);
const AUTO_DATE_SHIFT = Symbol('ruchang-auto-date-shift');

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

/** Shift only an implicit ordinary-cycle origin when an estimated story clock is first calibrated. */
export function projectAutomaticCycleDate(cycle, calibration) {
    if(!cycle || typeof cycle!=='object' || !calibration || cycle.kind==='abo' || SPECIAL_KINDS.has(cycle.kind)
        || parseDate(cycle.anchorDate)!==null || parseDate(cycle.initialAnchorDate)!==null || parseDate(cycle.initialAnchor?.date)!==null
        || (Number.isInteger(cycle.firstStartDay) && cycle.firstStartDay>=1 && cycle.firstStartDay<=31) || cycle.postpartumPaused)return cycle;
    const pregnancy=cycle.pregnancy;
    if(pregnancy?.story || parseDate(pregnancy?.conceivedDate)!==null || parseDate(pregnancy?.registration?.date)!==null)return cycle;
    const temporary=parseDate(calibration.temporaryDate),actual=parseDate(calibration.actualDate);
    if(temporary===null||actual===null||temporary===actual)return cycle;
    const projected={...cycle};
    Object.defineProperty(projected,AUTO_DATE_SHIFT,{value:actual-temporary,enumerable:true,configurable:true});
    return projected;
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

/** Normalized interval range used by both the regular-cycle engine and its UI. */
export function cycleLengthRange(cycle) {
    const base = integer(cycle?.length, 28, 14, 90);
    // A saved period equal to the base length keeps the existing host rule:
    // the period is capped one day short rather than forcing a longer cycle.
    const period = integer(cycle?.periodLength, 5, 1, Math.max(1, base - 1));
    const days = integer(cycle?.variationDays, 3, 1, 10);
    return { min: Math.max(14, period + 1, base - days), max: Math.min(90, base + days), days };
}

// Integer weights form an exact 5/10/20/30/20/10/5 bag at ±3.
// Wider settings interpolate the same centre-heavy shape; clipped boundaries
// simply omit impossible values while keeping the base the likeliest value.
function cycleVariationWeight(distance, days) {
    if (distance === 0) return 30;
    const ratio = distance / days;
    return Math.max(5, Math.round(ratio <= 2 / 3 ? 30 - 30 * ratio : 20 - 15 * ratio));
}

function irregularCyclePlan(cycle, seed, base, anchor) {
    const range = cycleLengthRange(cycle), bag = [];
    for (let offset = range.min - base; offset <= range.max - base; offset++) {
        const count = cycleVariationWeight(Math.abs(offset), range.days);
        for (let i = 0; i < count; i++) bag.push(base + offset);
    }
    const blockDays = bag.reduce((sum, length) => sum + length, 0), blocks = new Map();
    const blockLengths = block => {
        if (blocks.has(block)) return blocks.get(block);
        const lengths = bag.slice();
        for (let i = lengths.length - 1; i > 0; i--) {
            const j = Math.floor(draw(seed, 'cycle-length-block', base, range.min, range.max, range.days, block, i) * (i + 1));
            [lengths[i], lengths[j]] = [lengths[j], lengths[i]];
        }
        blocks.set(block, lengths);
        return lengths;
    };
    const start = index => {
        const block = Math.floor(index / bag.length), slot = index - block * bag.length;
        const lengths = blockLengths(block);
        let day = anchor + block * blockDays;
        for (let i = 0; i < slot; i++) day += lengths[i];
        return day;
    };
    const locate = day => {
        const block = Math.floor((day - anchor) / blockDays), lengths = blockLengths(block);
        const blockStart = anchor + block * blockDays, elapsed = day - blockStart;
        let used = 0, slot = 0;
        while (slot < lengths.length - 1 && elapsed >= used + lengths[slot]) used += lengths[slot++];
        return { index: block * bag.length + slot, periodStart: blockStart + used, length: lengths[slot] };
    };
    return { start, locate };
}

function cleanText(value, fallback = '') {
    return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 160) : fallback;
}

/** Return an independent, normalized copy. Each kind keeps its own anchor and stages. */
export function getSpecialProfile(cycle, kind = cycle?.kind) {
    if (kind==='abo') return getAboProfile(cycle);
    if (!SPECIAL_KINDS.has(kind)) return null;
    const saved = cycle?.specialProfiles?.[kind], preset = SPECIAL_PRESETS[kind];
    const source = Array.isArray(saved?.stages) && saved.stages.length ? saved.stages : preset.stages;
    // Stages saved before 易孕 existed that still equal the preset take the preset's marks;
    // once any stage carries the field (even false) the player's choice stands.
    const unmarkedPreset = source !== preset.stages && source.length === preset.stages.length
        && !source.some(stage => stage && typeof stage === 'object' && Object.hasOwn(stage, 'fertile'))
        && source.every((stage, index) => cleanText(stage?.name) === preset.stages[index].name && Number(stage?.days) === preset.stages[index].days
            && (typeof stage?.description !== 'string' || cleanText(stage.description) === preset.stages[index].description));
    const stages = source.slice(0, 12).map((stage, index) => {
        const fallback = preset.stages[index] || preset.stages[0];
        return { name: cleanText(stage?.name) || fallback.name,
            days: integer(stage?.days, fallback.days, 1, 365),
            description: typeof stage?.description === 'string' ? cleanText(stage.description) : fallback.description,
            ...(stage?.fertile === true || (unmarkedPreset && preset.stages[index].fertile === true) ? { fertile: true } : {}) };
    });
    return { anchorDate: parseDate(saved?.anchorDate) !== null ? saved.anchorDate : null,
        length: stages.reduce((total, stage) => total + stage.days, 0), stages };
}

function specialCycleInfo(cycle, storyDate, today, lactation) {
    const profile = getSpecialProfile(cycle);
    if (!profile || today === null) return null;
    // Each profile starts at a stable seeded offset until an anchor is set.
    const anchor = parseDate(profile.anchorDate) ?? (parseDate('2000-01-01')
        + Math.floor(draw(typeof cycle.seed === 'string' ? cycle.seed : 'ruchang', 'special-initial', cycle.kind) * profile.length));
    const offset = ((today - anchor) % profile.length + profile.length) % profile.length;
    let start = 0, index = 0;
    while (index < profile.stages.length - 1 && offset >= start + profile.stages[index].days) {
        start += profile.stages[index].days;
        index++;
    }
    const stage = profile.stages[index], next = profile.stages[(index + 1) % profile.stages.length];
    return { date: storyDate, kind: cycle.kind, day: offset + 1, length: profile.length, phase: 'special',
        phaseName: stage.name, phaseDay: offset - start + 1, description: stage.description,
        periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null,
        nextPhaseName: profile.stages.length > 1 ? next.name : null,
        nextPhaseDate: profile.stages.length > 1 ? formatDate(today + start + stage.days - offset) : null,
        reactions: [], pregnancy: null, postpartum: false, lactation };
}

/** Existing enabled records predate scheduling and keep their immediate behavior. */
export function lactationTiming(record, pregnancy, postpartum, available) {
    const configured=record?.startMonth;
    const startMonth=Number.isInteger(configured) && configured>=0 && configured<=10 ? configured : record?.enabled===true ? 0 : 4;
    let reached=postpartum || startMonth===0;
    if(!reached && pregnancy?.ageKind==='exact' && Number.isInteger(pregnancy.weeks) && Number.isInteger(pregnancy.days))
        reached=pregnancy.weeks*7+pregnancy.days>=startMonth*28;
    if(!reached && pregnancy?.ageKind==='approximate' && Number.isFinite(pregnancy.displayMonths))
        reached=pregnancy.displayMonths>=startMonth;
    return {startMonth,active:!!(available && record?.enabled===true && reached)};
}

/** Return story-derived information only; never modifies the stored cycle. */
export function getCycleInfo(cycle, storyDate, pregnancyVariationKey = '', owner = 'user') {
    const today = parseDate(storyDate);
    if (!cycle || cycle.enabled === false) return null;
    const lactation=cycle.lactation?.available && cycle.lactation.enabled && cycle.lactation.active!==false
        ? cleanText(cycle.lactation.description) || (cycle.lactation.postpartum ? DEFAULT_POSTPARTUM_LACTATION_DESCRIPTION : DEFAULT_LACTATION_DESCRIPTION) : '';
    const pausedAbo=cycle.kind==='abo'?{kind:'abo',abo:getAboContext(cycle,today,owner),menstrual:null}:{};
    if (cycle.postpartumPaused || (today===null && cycle.lactation?.postpartum)) {
        const loss=cycle.postpartumLoss===true;
        return {date:storyDate || null,day:null,length:null,phase:null,phaseName:cycle.postpartumPaused?(loss?'恢复期':'产后'):null,description:loss?lossFact(cycle):'',
            periodStart:null,nextPeriodDate:null,daysUntilNextPeriod:null,ovulationDate:null,nextPhaseName:null,nextPhaseDate:null,
            reactions:[],pregnancy:null,postpartum:!!cycle.postpartumPaused,...(loss?{loss:true}:{}),lactation,...pausedAbo};
    }
    const registration=cycle.pregnancy?.registration;
    const monthRegistration=registration?.ageKind==='approximate' && parseDate(registration.date)!==null
        && Number.isInteger(registration.months) && registration.months>=1 && registration.months<=10 ? registration : null;
    const story=cycle.pregnancy?.enabled===true ? (monthRegistration || cycle.pregnancy?.story) : null;
    const knownDate=parseDate(cycle.pregnancy?.lastKnownDate);
    if(story) {
        const anchor=parseDate(story.date);
        // A confirmed date can advance an anchored record, never an undated fact.
        const last=today===null && anchor!==null && knownDate!==null && knownDate>=anchor ? knownDate : null;
        const elapsed=anchor!==null && (today!==null || last!==null) ? (today??last)-anchor : null;
        if(elapsed!==null && elapsed<0 && story!==monthRegistration)return null;
        const estimated=story.ageKind==='approximate' && Number.isFinite(story.months) && Number.isInteger(story.months*2) && story.months>0;
        const exact=story.ageKind==='exact' && Number.isSafeInteger(story.days) && story.days>=14;
        const age=exact ? story.days+(elapsed ?? 0) : estimated ? Math.round(story.months*365.2425/12)+(elapsed ?? 0) : null;
        if(story===monthRegistration && age!==null && age<14)return null;
        const stage=age===null?null:age<98?'early':age<196?'middle':'late';
        const stageName=stage?{early:'孕早期',middle:'孕中期',late:'孕晚期'}[stage]:null;
        const custom=stage?cleanText(cycle.pregnancy?.stageDescriptions?.[stage]):'';
        let description=stage?(custom||DEFAULT_PREGNANCY_DESCRIPTIONS[stage]):'';
        const options=stage?DEFAULT_PREGNANCY_REACTIONS[stage]:[],seed=typeof cycle.seed==='string'?cycle.seed:'ruchang';
        if(stage && !custom && today!==null && options.length && draw(seed,'pregnancy-daily',pregnancyVariationKey,storyDate,'show')<1/3) {
            const reaction=options[Math.floor(draw(seed,'pregnancy-daily',pregnancyVariationKey,storyDate,'pick')*options.length)];
            if(reaction)description=`${description} ${reaction}`;
        }
        const halfMonths=elapsed!==null && elapsed<0 ? Math.trunc(elapsed/15) : Math.floor((elapsed??0)/(30.44/2));
        const displayMonths=exact?Math.max(1,Math.round(age/30.44)):estimated?story.months+halfMonths*0.5:null;
        return {date:today!==null?storyDate:null,day:null,length:null,phase:null,phaseName:'孕期',description,periodStart:null,nextPeriodDate:null,
            daysUntilNextPeriod:null,ovulationDate:null,nextPhaseName:null,nextPhaseDate:null,reactions:[],postpartum:false,lactation,
            pregnancy:{weeks:exact?Math.floor(age/7):null,days:exact?age%7:null,dueDate:exact && anchor!==null?formatDate(anchor+280-story.days):null,
                stage,stageName,description,baby:stage?DEFAULT_PREGNANCY_BABY[stage]:'',ageKind:exact?'exact':estimated?'approximate':'unknown',
                months:estimated?story.months:null,elapsedDays:elapsed,displayMonths,
                ...(today===null && (anchor!==null || story.historical===true)
                    ? {lastKnown:true,lastKnownDate:anchor!==null?formatDate(last??anchor):null} : {})},...pausedAbo};
    }
    const conception = parseDate(cycle.pregnancy?.conceivedDate);
    const registeredDate=parseDate(registration?.date);
    const hasRegistration=registeredDate!==null && Number.isSafeInteger(registration?.days) && registration.days>=14;
    if (today===null && cycle.pregnancy?.enabled===true && (hasRegistration || conception!==null)) {
        const anchor=hasRegistration?registeredDate:conception;
        const last=knownDate!==null && knownDate>=anchor ? knownDate : null;
        if (!hasRegistration && last===null) return {date:null,day:null,length:null,phase:null,phaseName:'孕期',description:'',
            periodStart:null,nextPeriodDate:null,daysUntilNextPeriod:null,ovulationDate:null,nextPhaseName:null,nextPhaseDate:null,
            reactions:[],postpartum:false,lactation,pregnancy:{weeks:null,days:null,dueDate:null,stage:null,stageName:null,
                description:'',baby:'',ageKind:'unknown',months:null,elapsedDays:null,displayMonths:null,lastKnown:true,lastKnownDate:null},...pausedAbo};
        const days=(hasRegistration?registration.days:14)+((last??anchor)-anchor);
        const stage=days<98?'early':days<196?'middle':'late';
        const stageName={early:'孕早期',middle:'孕中期',late:'孕晚期'}[stage];
        const description=cleanText(cycle.pregnancy?.stageDescriptions?.[stage]) || DEFAULT_PREGNANCY_DESCRIPTIONS[stage];
        return {date:null,day:null,length:null,phase:null,phaseName:'孕期',description,
            periodStart:null,nextPeriodDate:null,daysUntilNextPeriod:null,ovulationDate:null,nextPhaseName:null,nextPhaseDate:null,
            reactions:[],postpartum:false,lactation,pregnancy:{weeks:Math.floor(days/7),days:days%7,
                dueDate:formatDate(hasRegistration?registeredDate+280-registration.days:conception+266),stage,stageName,description,baby:DEFAULT_PREGNANCY_BABY[stage],
                ageKind:'exact',months:null,elapsedDays:last===null?null:last-anchor,displayMonths:Math.max(1,Math.round(days/30.44)),
                lastKnown:true,lastKnownDate:formatDate(last??anchor)},...pausedAbo};
    }
    const aboPhase=()=>{
        const info=getAboPhase(cycle,storyDate,today,owner);
        info.lactation=lactation;
        if(getAboSettings(cycle,owner).withPeriod && today!==null)
            info.menstrual=getCycleInfo({...cycle,kind:'regular',pregnancy:null},storyDate,pregnancyVariationKey,owner);
        return info;
    };
    if (today===null) return cycle.kind==='abo'?aboPhase():null;
    const gestation = hasRegistration ? registration.days+today-registeredDate
        : conception !== null && today >= conception ? today - conception + 14 : null;
    if (cycle.pregnancy?.enabled === true && hasRegistration && gestation < 14) return null;
    if (cycle.pregnancy?.enabled === true && gestation !== null) {
        const stage=gestation<98?'early':gestation<196?'middle':'late';
        const stageName={early:'孕早期',middle:'孕中期',late:'孕晚期'}[stage];
        const custom=cleanText(cycle.pregnancy?.stageDescriptions?.[stage]);
        let description=custom || DEFAULT_PREGNANCY_DESCRIPTIONS[stage];
        const options=DEFAULT_PREGNANCY_REACTIONS[stage],seed=typeof cycle.seed==='string'?cycle.seed:'ruchang';
        if(!custom && options.length && draw(seed,'pregnancy-daily',pregnancyVariationKey,storyDate,'show')<1/3) {
            const reaction=options[Math.floor(draw(seed,'pregnancy-daily',pregnancyVariationKey,storyDate,'pick')*options.length)];
            if(reaction)description=`${description} ${reaction}`;
        }
        const baby=DEFAULT_PREGNANCY_BABY[stage];
        return {
            date: storyDate, day: null, length: null, phase: null, phaseName: '孕期', description,
            periodStart: null, nextPeriodDate: null, daysUntilNextPeriod: null, ovulationDate: null, nextPhaseName: null, nextPhaseDate: null, reactions: [],
            pregnancy: { weeks: Math.floor(gestation / 7), days: gestation % 7,
                dueDate: formatDate(hasRegistration ? registeredDate+280-registration.days : conception+266), stage, stageName, description, baby,
                ageKind:'exact',months:null,elapsedDays:null,displayMonths:Math.max(1,Math.round(gestation/30.44)) }, postpartum:false,lactation,...pausedAbo,
        };
    }
    if (cycle.kind==='abo') return aboPhase();
    if (SPECIAL_KINDS.has(cycle.kind)) return specialCycleInfo(cycle, storyDate, today, lactation);
    const seed = typeof cycle.seed === 'string' ? cycle.seed : 'ruchang';
    const baseLength = integer(cycle.length, 28, 14, 90);
    const manualAnchor = parseDate(cycle.anchorDate);
    // A fixed origin plus a seeded offset makes the initial phase stable even
    // before a player chooses a last-period date. A scheme's first-start day
    // supplies a fixed initial start once; a manual date still wins.
    const autoShift=Number.isSafeInteger(cycle[AUTO_DATE_SHIFT])?cycle[AUTO_DATE_SHIFT]:0;
    const anchor = manualAnchor ?? parseDate(cycle.initialAnchorDate) ?? (parseDate('2000-01-01') + Math.floor(draw(seed, 'initial') * baseLength) + autoShift);
    let index, periodStart, length, start;
    if (cycle.regularity === 'irregular') {
        // Each independently shuffled block has a fixed total duration. That
        // gives direct far-date lookup in either direction without replaying
        // every cycle from the anchor, while avoiding a short repeating pattern.
        const plan = irregularCyclePlan(cycle, seed, baseLength, anchor), located = plan.locate(today);
        ({ index, periodStart, length } = located);
        start = plan.start;
    } else {
        // Legacy/unknown regularity values, including occasional, are regular.
        index = Math.floor((today - anchor) / baseLength);
        periodStart = anchor + index * baseLength;
        length = baseLength;
        start = i => anchor + i * baseLength;
    }
    const periodLength = integer(cycle.periodLength, 5, 1, length - 1);
    const day = today - periodStart + 1;
    const ovulationDay = Math.max(periodLength + 1, length - 14);
    const phaseAt=(cycleDay,cycleLength)=>{
        const days=integer(cycle.periodLength,5,1,cycleLength-1), ovulation=Math.max(days+1,cycleLength-14);
        if(cycleDay<=days)return 'period';
        if(Math.abs(cycleDay-ovulation)<=1)return 'ovulation';
        return cycleDay<ovulation?'follicular':'luteal';
    };
    const phase=phaseAt(day,length);
    const phaseName = cleanText(cycle.phaseNames?.[phase]) || DEFAULT_NAMES[phase];
    let nextPhaseName=null,nextPhaseDate=null,nextIndex=index,futureStart=periodStart,futureEnd=periodStart+length;
    for(let offset=1;offset<=length+1;offset++){
        const future=today+offset;
        while(future>=futureEnd){futureStart=futureEnd;nextIndex++;futureEnd=start(nextIndex+1);}
        const next=phaseAt(future-futureStart+1,futureEnd-futureStart);
        if(next!==phase){const nextDate=formatDate(future);if(nextDate){nextPhaseName=cleanText(cycle.phaseNames?.[next])||DEFAULT_NAMES[next];nextPhaseDate=nextDate;}break;}
    }
    const description = cleanText(cycle.phaseDescriptions?.[phase]) || DEFAULT_DESCRIPTIONS[phase];
    const reactions = Array.isArray(cycle.reactions) ? cycle.reactions.flatMap((reaction, i) => {
        const name = cleanText(reaction?.name);
        if (!name || name === '新反应' || (Array.isArray(reaction.phases) && !reaction.phases.includes(phase))) return [];
        // Keep the original row index in the draw for existing saved cycles.
        return draw(seed, 'reaction', periodStart - autoShift, i, name) < probability(reaction.probability) ? [name] : [];
    }) : [];
    return {
        date: storyDate, day, length, phase, phaseName, description,
        periodStart: formatDate(periodStart),
        nextPeriodDate: formatDate(periodStart + length),
        daysUntilNextPeriod: periodStart + length - today,
        ovulationDate: formatDate(periodStart + ovulationDay - 1),
        nextPhaseName, nextPhaseDate, reactions, pregnancy: null, postpartum:false,lactation,
    };
}

/**
 * The day a pregnancy test looks back to: the latest fertile day on or before
 * the story day. Regular cycles use ovulation, custom cycles the middle of a
 * stage marked fertile and ABO the middle of the special stage; anything else
 * (no marked stage, Beta, postpartum) looks back two weeks.
 */
export function conceptionWindow(cycle, storyDate, owner = 'user') {
    const today = parseDate(storyDate);
    if (today === null || !cycle) return null;
    const fallback = { date: formatDate(today - 14), source: 'fallback' };
    if (cycle.postpartumPaused) return fallback;
    const base = { ...cycle, enabled: true, pregnancy: null, lactation: null };
    const at = day => getCycleInfo(base, formatDate(day), '', owner);
    // Rounds are read from today's position only, so a story-observed ABO phase or a long round
    // is measured the same way the calendar shows it; a mid-day still ahead belongs to the last round.
    const latest = (info, mids) => {
        if (info?.phase !== 'special' || !Number.isFinite(info.day) || !Number.isFinite(info.length) || info.length < 1) return null;
        const position = info.day - 1;
        const back = mids.map(mid => position >= mid ? position - mid : position - mid + info.length).filter(n => n >= 0);
        return back.length ? formatDate(today - Math.min(...back)) : null;
    };
    if (cycle.kind === 'abo') {
        const info = at(today), first = info?.abo?.firstDays;
        const date = Number.isInteger(first) && first > 0 ? latest(info, [Math.ceil(first / 2) - 1]) : null;
        return date ? { date, source: 'special' } : fallback;
    }
    if (SPECIAL_KINDS.has(cycle.kind)) {
        const profile = getSpecialProfile(base), mids = [];
        let start = 0;
        for (const stage of profile?.stages || []) { if (stage.fertile) mids.push(start + Math.ceil(stage.days / 2) - 1); start += stage.days; }
        const date = mids.length ? latest(at(today), mids) : null;
        return date ? { date, source: 'fertile' } : fallback;
    }
    const info = at(today), ovulation = parseDate(info?.ovulationDate);
    if (ovulation === null) return fallback;
    if (ovulation <= today) return { date: info.ovulationDate, source: 'ovulation' };
    const start = parseDate(info.periodStart), previous = start === null ? null : at(start - 1);
    return parseDate(previous?.ovulationDate) !== null ? { date: previous.ovulationDate, source: 'ovulation' } : fallback;
}

/** Phase weights use the same four phases as the regular cycle. */
// protection：剧情里明写的措施（true 戴了套 / 不内射，false 明写没戴、套破了）盖过“做了避孕措施”开关；不写就跟开关
export function pregnancyChance(cycle, storyDate, protection = null) {
    const base = rawPregnancyChance(cycle, storyDate);
    const used = protection === true || protection === false ? protection : cycle?.pregnancy?.protection === true;
    // “做了避孕措施”: the chance keeps only the share the player set (default one in ten)
    if (!used || base.probability == null) return base;
    return { ...base, probability: base.probability * protectedRate(cycle?.pregnancy), protected: true };
}
export const DEFAULT_PROTECTED_RATE = 0.1;
// 孕期意外：默认的经过与恢复期说法；玩家写的经过优先
export const DEFAULT_LOSS_TEXT = '身体突然不适，送医后没能保住孩子';
export const DEFAULT_LOSS_PROBABILITY = 0.1;
export function lossFact(cycle) {
    const text = cleanText(cycle?.pregnancy?.loss?.text) || DEFAULT_LOSS_TEXT;
    return `近期孕期意外中止：${text}；身体和情绪还在恢复`;
}
export function protectedRate(pregnancy) {
    const value = pregnancy?.protectedRate;
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : DEFAULT_PROTECTED_RATE;
}
function rawPregnancyChance(cycle, storyDate) {
    const pregnancy = cycle?.pregnancy;
    // Special cycles never inherit the regular cycle's phase weights.
    if (SPECIAL_KINDS.has(cycle?.kind) || cycle?.kind==='abo') return { phase: null, probability: probability(pregnancy?.probability) };
    const phase = cycle && parseDate(storyDate) !== null
        ? getCycleInfo({ ...cycle, enabled: true, pregnancy: null }, storyDate)?.phase ?? null : null;
    if (pregnancy?.mode !== 'phase') return { phase, probability: probability(pregnancy?.probability) };
    if (!phase) return { phase: null, probability: null };
    const override = pregnancy.phaseProbabilities?.[phase];
    const weight = typeof override === 'number' && Number.isFinite(override)
        ? probability(override) : DEFAULT_PHASE_PROBABILITIES[phase];
    return { phase, probability: weight };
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
    if (cycle.pregnancy.story || parseDate(cycle.pregnancy.conceivedDate) !== null || (parseDate(cycle.pregnancy.registration?.date)!==null
        && ((Number.isSafeInteger(cycle.pregnancy.registration?.days) && cycle.pregnancy.registration.days>=14)
        || (cycle.pregnancy.registration?.ageKind==='approximate' && Number.isInteger(cycle.pregnancy.registration?.months) && cycle.pregnancy.registration.months>=1 && cycle.pregnancy.registration.months<=10)))) {
        return { eligible: false, conceived: false, reason: 'already-conceived' };
    }
    // 同一人物、同一剧情日只有这一个固定的数：同一天再多几次只会取其中最高的概率，不会多抽
    const roll = Number.isFinite(opportunity.roll) && opportunity.roll >= 0 && opportunity.roll < 1
        ? opportunity.roll : draw(cycle.seed ?? 'ruchang', 'pregnancy', opportunity.date, opportunity.id);
    const chance = pregnancyChance(cycle, opportunity.date, opportunity.protection);
    const out = { eligible: true, conceived: roll < chance.probability, reason: 'evaluated' };
    // 这次用的数：同一聊天、同一人、同一天之后再判时沿用（切换共享周期、换了周期的 seed 也不重掷）
    Object.defineProperty(out, 'roll', { value: roll, enumerable: false });
    return out;
}

// 补充说法保留旧分隔符和数组；单字“射”只走语境规则，不进入字面匹配。
export function intimacyWordsOf(value) {
    const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\r\n,，、;；]/) : [];
    return [...new Set(list.map(x => typeof x === 'string' ? x.trim() : '').filter(x => x === '射' || (x.length >= 2 && x.length <= 20)))].slice(0, 30);
}
// 旧清单里的默认字面说法（设置页也用来鉴别旧清单）。新语境规则不要加进这个名单。
export const DEFAULT_INTIMACY_WORDS = Object.freeze(['我们发生了关系', '我们发生了性关系', '我们做了爱', '我们做爱了', '我们进行了性行为']);
// 这份档案现在认哪些说法：改过就是玩家的整份清单（不再用内置认法）；没改过是内置认法加另加的说法
export function intimacyOf(pregnancy) {
    if (Array.isArray(pregnancy?.intimacyList)) return { builtin: false, words: intimacyWordsOf(pregnancy.intimacyList) };
    return { builtin: true, words: intimacyWordsOf(pregnancy?.intimacyWords) };
}
// 措施需要已发生的动作；只出现“安全套”“避孕”等名词，不等于当场用了。
const CONDOM = '(?:(?:安全|避孕|保险)套|套套|套子|套)(?![装盒袋住路头])';
const WEAR_CONDOM = `(?:戴(?:了|上了?|好了?|着)?|(?:使)?用(?:了|上了?|着)?)(?:一[个只枚])?${CONDOM}|(?:把|将)${CONDOM}戴(?:上|好)了?`;
const PRECAUTION = '(?:避孕(?:措施)?|安全措施|防护措施)';
const CONDOM_SHOT = `(?:内射了?(?:都|只)?(?:在|进|入|到)|(?:把精液)?射(?:在|进|入|到)了?)${CONDOM}(?:里[面头]?|中|内)|(?:在${CONDOM}(?:里[面头]?|中|内)|隔着${CONDOM})(?:内射|射精|射了)`;
const FAILED_CONDOM = `${CONDOM}(?:不慎|突然)?(?:破(?:了|裂|掉|损|(?=\\s*$))|滑(?:脱|落|掉|出)|脱落|掉(?:了|下来))`;
const NO_CONDOM = `(?:双方|两人|二人|彼此)?(?:都|均)?(?:并未|没(?:有)?|未|不|忘了|忘记)(?:有)?(?:${WEAR_CONDOM}|(?:采取|做了?|用|使用)?(?:任何)?${PRECAUTION})|(?:没做|没有|无)(?:任何)?保护(?:措施)?|无套(?=做爱|发生|进行|交合|来了一次|又来)`;
// “不内射”同一次里仍算措施；套破、明确射进体内或另一次明确没有措施优先。
const NO_INNER_RE = /(?:并没有|并未|没有|没|未|不)(?:有)?(?:内射|射精|射进去|射(?:在|进|入)(?:了)?(?:里面|里头|体内|深处|里))/g;
const INNER_SHOT = '射(?:在|进|入|到)了?(?:里面|里头|体内|深处)|在体内(?:内射|射精|射了)';
const OTHER_PROTECTION = `(?:采取|采用|做|使用)(?:了|过了)?(?:有效的?|必要的?)?${PRECAUTION}|(?:做了|已经)?结扎(?:了|手术)?|外射|射在了?(?:外面|外边|外头)|(?:及时|最后|赶紧|赶在|抽身)[^，,。！？!?]{0,4}拔(?:了)?出(?:来)?|(?:选择|采取|采用)(?:了)?体外射精|体外(?:(?:射精|排精)了?)?(?=\\s*$)`;
const MEASURE_ACTIONS = {
    contained: CONDOM_SHOT, failed: FAILED_CONDOM, withdrawal: NO_INNER_RE.source,
    unused: NO_CONDOM, inside: INNER_SHOT, inner: '内射', used: `${WEAR_CONDOM}|${OTHER_PROTECTION}`,
};
const PROTECTION_PHRASES = new RegExp(Object.values(MEASURE_ACTIONS).map(rule => `(?:${rule})`).join('|'), 'g');
// 先移除整块草稿、代码、引用、状态等，再找正文；不能先拿原楼字数判断。
const NON_STORY_BLOCK = /<!--[\s\S]*?(?:-->|$)|(`{3,}|~{3,})[\s\S]*?(?:\1|$)|<(think|thinking|reasoning|reason|thought|thoughts|analysis|draft|scratchpad|思考|思维链|推理|分析|草稿|内心草稿|blockquote|status|state|scene|mise-en-scene|bbs_start|bbs_end|calendar|date-card|weather-card|状态栏|状态卡|场景卡|GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|character_card|character_description|world_info|lorebook|system|developer|examples?)(?:\s[^<>]*?)?(?<!\/)>[\s\S]*?(?:<\/\2\s*>|$)/gi;
const UNMATCHED_THOUGHT = /<(think|thinking|reasoning|reason|thought|thoughts|analysis|思考|思维链|推理|分析)(?:\s[^<>]*?)?>/gi;
const RECOVERY_EXCLUDED_TAGS = 'draft|scratchpad|blockquote|status|state|scene|mise-en-scene|calendar|date-card|weather-card|状态栏|状态卡|场景卡|GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|character_card|character_description|world_info|lorebook|system|developer|examples?';
const blankMarkup = value => value.replace(/[^\r\n]/g, ' ');
function maskedRecoveryText(text) {
    return text
        .replace(/<!--[\s\S]*?(?:-->|$)|(`{3,}|~{3,})[\s\S]*?(?:\1|$)|“[^“”]*”|‘[^‘’]*’|「[^「」]*」|『[^『』]*』|"[^"\n]*"/g, blankMarkup);
}
function recoveryPrefixIsIndependent(prefix) {
    if (prefix.lastIndexOf('<!--') > prefix.lastIndexOf('-->')) return false;
    for (const [open, close] of [['“', '”'], ['‘', '’'], ['「', '」'], ['『', '』']]) {
        if ((prefix.split(open).length - 1) > (prefix.split(close).length - 1)) return false;
    }
    const markerPattern = /^\s*(`{3,}|~{3,})/gm;
    let fence = null, marker;
    while ((marker = markerPattern.exec(prefix))) {
        const value = marker[1];
        if (!fence) fence = { char: value[0], length: value.length };
        else if (value[0] === fence.char && value.length >= fence.length) fence = null;
    }
    if (fence) return false;
    const tags = new RegExp(`<(${RECOVERY_EXCLUDED_TAGS})(?:\\s[^<>]*?)?>|<\\/(${RECOVERY_EXCLUDED_TAGS})\\s*>`, 'gi');
    const depth = new Map(); let match;
    while ((match = tags.exec(prefix))) {
        const name = (match[1] || match[2]).toLowerCase(), count = depth.get(name) || 0;
        depth.set(name, match[1] ? count + 1 : Math.max(0, count - 1));
    }
    return ![...depth.values()].some(count => count > 0);
}
function pairedBbsContentResume(text, masked, afterThought) {
    const start = /(?:^|\r?\n)[ \t]*(?:-[ \t][\u4e00-\u9fff]{2})?<bbs_start(?:\s[^<>]*?)?>[\s\S]*?<\/bbs_start\s*>[ \t]*(?:\r?\n|$)/gi;
    start.lastIndex = afterThought;
    let candidate;
    while ((candidate = start.exec(masked))) {
        const markerAt = candidate.index + candidate[0].indexOf('<bbs_start');
        if (!recoveryPrefixIsIndependent(text.slice(afterThought, markerAt))) continue;
        const afterStart = start.lastIndex, tail = masked.slice(afterStart);
        const contentOpen = /^(?:[ \t]*\r?\n)*[ \t]*<content(?:\s[^<>]*?)?>/i.exec(tail);
        if (!contentOpen) continue;
        const contentAt = afterStart + contentOpen[0].lastIndexOf('<content');
        const end = /(?:^|\r?\n)[ \t]*<bbs_end(?:\s[^<>]*?)?>[\s\S]*?<\/bbs_end\s*>[ \t]*(?:\r?\n|$)/gi;
        end.lastIndex = contentAt + contentOpen[0].length;
        const closingBbs = end.exec(masked);
        if (!closingBbs) continue;
        const closingContentAt = masked.lastIndexOf('</content', closingBbs.index);
        if (closingContentAt < contentAt + contentOpen[0].length) continue;
        const closingContentEnd = masked.indexOf('>', closingContentAt);
        if (closingContentEnd < 0 || /[^\s]/.test(masked.slice(closingContentEnd + 1, closingBbs.index))) continue;
        const afterBbsEnd = closingBbs.index + closingBbs[0].length;
        const scene = /^(?:[ \t]*\r?\n)*[ \t]*<mise-en-scene(?:\s[^<>]*?)?>([\s\S]*?)<\/mise-en-scene\s*>[ \t]*(?:\r?\n|$)/i.exec(masked.slice(afterBbsEnd));
        if (!scene || !/^\s*NOW\s*[|｜:：]/im.test(scene[1])) continue;
        return afterStart;
    }
    return null;
}
function recoverBbsAfterUnclosedThought(text) {
    if (!/<(?:think|thinking|reasoning|reason|thought|thoughts|analysis|思考|思维链|推理|分析)(?:\s|>)/i.test(text)
        || !/<bbs_start\b/i.test(text) || !/<content\b/i.test(text) || !/<bbs_end\b/i.test(text) || !/<mise-en-scene\b/i.test(text)) return text;
    const masked = maskedRecoveryText(text);
    UNMATCHED_THOUGHT.lastIndex = 0;
    let open;
    while ((open = UNMATCHED_THOUGHT.exec(masked))) {
        const close = new RegExp(`<\\/${open[1]}\\s*>`, 'i');
        if (close.test(masked.slice(open.index + open[0].length))) continue;
        const resume = pairedBbsContentResume(text, masked, open.index + open[0].length);
        if (resume != null) return text.slice(0, open.index) + '\n' + text.slice(resume);
    }
    return text;
}
function intimacyBody(text) {
    const visible = recoverBbsAfterUnclosedThought(text).replace(NON_STORY_BLOCK, '\n').replace(/`[^`\n]*`/g, ' ')
        // 先排除引用里的伪正文标签；跳过真正标签的属性引号。
        .replace(/<[^<>\n]*>|“[^“”]*”|‘[^‘’]*’|「[^「」]*」|『[^『』]*』|"[^"\n]*"|'[^'\n]*'/g, part => part.startsWith('<') ? part : part.replace(/[^\r\n]+/g, ' '))
        .split(/\r?\n/).map(line => /^\s*>/.test(line) || META_LINE_RE.test(line) ? '' : line).join('\n');
    const blocks = [...visible.matchAll(/<content(?:\s[^<>]*?)?>([\s\S]*?)(?:<\/content\s*>|$)/gi)];
    return (blocks.length ? blocks.map(m => m[1]).join('\n\n') : visible).replace(/<[^>\n]{0,200}>/g, '\n').trim();
}
const META_LINE_RE = /^\s*(?:\b(?:system|assistant|developer|prompt|instructions?|example)\s*[:：]|(?:NOW|NEXT|CAL|日期|时间|地点|位置|天气|气温|草稿|内心草稿|思考|状态(?:栏|卡)?|场景(?:卡)?|GM(?:变量|笔记|暗线|调度))\s*[|｜:：]|(?:系统提示|提示词|系统指令|角色设定|示例|举例|例如|输出格式|格式要求|注意事项)\s*[:：]?)/i;
const INTIMACY_NAME = '[\\u4e00-\\u9fff·A-Za-z]{1,6}?';
// 配对与动作之间常见的短暂时间和语气位置，只放在固定句式里，不改角色名本体。
const INTIMACY_WHEN = '(?:(?:今天|今日|今早|今晚|当天|当日|当晚|当夜|那晚|在当晚|在那晚|刚刚|刚才|刚|此刻|还是|其实|确实|已经|终于)\\s*){0,2}';
// 只认明确的场景标题、入场和场内叙述；剧本、副本、异世界本身不代表非现实。
const SPECIAL_PLACE = '(?:梦境|幻境|全息(?:虚拟)?(?:世界|空间|场景)|虚拟(?:世界|空间)|意识空间|精神空间|精神连接)';
const SPECIAL_LABEL = `(?:${SPECIAL_PLACE}|梦[里中])`;
function nowIsSpecialScene(text) {
    if (typeof text !== 'string' || !/<mise-en-scene\b/i.test(text)) return false;
    for (const match of text.matchAll(/<mise-en-scene(?:\s[^<>]*?)?>([\s\S]*?)<\/mise-en-scene\s*>/gi)) {
        for (const line of match[1].replace(/<!--[\s\S]*?(?:-->|$)/g, ' ').split(/\r?\n/)) {
            const now = /^\s*NOW\s*[|｜:：](.*)$/i.exec(line);
            if (now && new RegExp(SPECIAL_LABEL, 'i').test(now[1])) return true;
        }
    }
    return false;
}
const SECTION_RE = new RegExp(`^\\s*(?:[【\\[（(]\\s*([^】\\]）)]{1,12})\\s*[】\\]）)]|(回忆|闪回|往事|${SPECIAL_LABEL}|现实(?:中)?)\\s*[:：])`);
const SPECIAL_HEADING = new RegExp(`^${SPECIAL_LABEL}(?:[里中内])?(?:\\s*[:：｜|·—-]|\\s*$)`);
const REAL_HEADING = /^(?:现实(?:[里中]|世界)?|回到现实|梦醒)(?:\s*[:：｜|·—-]|\s*$)/;
const MEMORY_WORD = /回忆|闪回|往事|过去|从前|前世|番外|假设|假如|如果|IF线|if线|设想|计划|预告|回放/;
const NOT_HAPPENED = /回忆|回想|想起|曾经|以前|那一晚|那晚|假设|假如|如果|倘若|要是|可能|也许|似乎|好像|仿佛|大概|或许|以为|怀疑|将会|以后|明天|将来|打算|准备|想要|没有|并未|还没|未曾|不曾|并非|否认|不会|不能|不要|不想|没发生|讨论|提到|听说|询问|怀孕|受孕|是否|是不是|谎言|假的/;
const NOT_CONTEXT_ACT = /当年|从前|往事|要是|幻想|想象|尚未|差点|险些|并不是/;
const SCENE_ACTOR = `(?:[我你他她咱](?:们|俩)?|两(?:个)?人|二人|俩人|${INTIMACY_NAME}(?:[和与跟]${INTIMACY_NAME})?)`;
const SCENE_LEAD = '(?:这时|随后|接着|然后|此刻|刚刚|现在)';
const SCENE_AT = new RegExp(`^\\s*${SCENE_LEAD}?\\s*(${SCENE_ACTOR}?)\\s*(?:(?:正在|身处(?:于)?|身在|置身(?:于)?|在|于)(?:梦[里中]|${SPECIAL_PLACE}(?:之?[里中内]|(?=[，,：:\\s]|$)))|(?:睡)?梦[里中]|${SPECIAL_PLACE}之?[里中内])的?\\s*[，,：:]?\\s*`);
const ENTER_SPECIAL = new RegExp(`^\\s*${SCENE_LEAD}?\\s*${SCENE_ACTOR}?(?:一同|一起)?(?:进入|走进|进到|进|踏入|坠入|陷入|接入|潜入|沉入|置身于|来到|传送到)了?${SPECIAL_PLACE}(?:之?[里中内])?(?:之后|后)?(?=[，,：:\\s]|$)\\s*[，,：:]?\\s*`);
const TRAILING_LOCATION = new RegExp(`[,，]\\s*(?:在|于)?(?:梦[中里]|${SPECIAL_PLACE}(?:之?[里中内])?)\\s*$`);
const DREAM_ENTRY = /^\s*(?:[我你他她咱]们?)?(?:梦[见到]了?|做了(?:一)?个梦)\s*[，,：:]?\s*/;
const INLINE_MEMORY = /^\s*(?:在)?(?:回忆|往事|闪回)[里中]/;
const SPECIAL_MEMORY = /^\s*(?:[我你他她咱]们?)?(?:回忆|回想|想起|曾经|当年|从前|那时|昨天|昨[晚夜]|前天|去年|上次|假如|如果|假设)/;
const SCENE_MENTION = new RegExp(`${SPECIAL_LABEL}|梦[见到]|做了(?:一)?个梦`);
const SCENE_REPORT = /回放|过去|那天|昨天|昨[晚夜]|前天|去年|(?:多|数|[一二两三四五六七八九十百\d]{1,6})(?:天|周|个月|年)前|上(?:一次|次|一回|回)|曾(?:在|进入|经)|谈论|谈起|说起|聊起|聊到|提及|介绍|讲述|传闻|听到|看见|看到|看着|观看|围观|(?:屏幕|画面|录像|影像|投影)(?:上|里|中|(?:正在)?(?:显示|播放))/;
const BACK_TO_NOW = new RegExp(`^\\s*(?:${SCENE_LEAD}\\s*)?(?:(?:[我你他她咱]们?)\\s*)?(?:(?:从(?:那场|这场|那个|那片|这片)?(?:梦|${SPECIAL_PLACE})(?:之?[中里内])?)?(?:醒来|醒过来|醒了|惊醒|苏醒|脱离出来|退了出来)|梦醒|(?:回到|回归|返回)了?现实(?:世界)?|现实[里中]|回过神|(?:退出|离开|走出|脱离)了?${SPECIAL_PLACE}(?:之?[中里内])?|(?:断开|解除|结束)了?精神连接|精神连接(?:断开|解除|中断|结束)了?)(?:之后|以后|后|时)?\\s*[，,：:]?\\s*`);
function* storyLines(text) {
    let skip = false, newParagraph = true;
    for (let line of text.split(/\r?\n/)) {
        if (!line.trim()) { skip = false; newParagraph = true; continue; }
        const head = SECTION_RE.exec(line);
        const section = (head?.[1] || head?.[2] || '').trim();
        if (head) {
            skip = MEMORY_WORD.test(section) || /^(?:草稿|内心草稿|思考|状态栏|状态卡|场景卡|示例)(?:\s*[｜|:：]|$)/.test(section);
            newParagraph = true;
            line = line.slice(head[0].length);
        }
        if (skip || /^\s*>/.test(line) || META_LINE_RE.test(line)) continue;
        yield { line, section, newParagraph };
        newParagraph = false;
    }
}
// 只在明确换场的逗号处分段，保留普通分句供动作和措施规则一起判断。
function* storySentences(line) {
    for (const [raw] of line.matchAll(/(?:[^。！？!?；;.]|\.(?!\s|$))+[。！？!?；;.]?/g)) {
        if (/[？?]$/.test(raw) || /\{\{|\}\}/.test(raw)) continue;
        const text = raw.replace(/[。！？!?；;.]$/, '');
        const trailing = TRAILING_LOCATION.exec(text);
        let start = 0;
        for (const comma of text.matchAll(/[，,]/g)) {
            if (comma.index === trailing?.index) continue;
            const next = text.slice(comma.index + 1);
            if (!BACK_TO_NOW.test(next) && !SCENE_AT.test(next) && !ENTER_SPECIAL.test(next)) continue;
            const before = text.slice(start, comma.index);
            const plain = before.replace(PROTECTION_PHRASES, ' ');
            if (BACK_TO_NOW.test(before) || NOT_HAPPENED.test(plain) || MEMORY_WORD.test(plain)
                || SCENE_REPORT.test(plain) || NOT_CONTEXT_ACT.test(plain)) continue;
            yield before;
            start = comma.index + 1;
        }
        yield text.slice(start);
    }
}
const INTIMACY_PAIR = `(?:(我们|你们|咱们|我[和与跟][你他她]|你[和与跟][我他她]|[他她][和与跟][我你])|(他们|她们|他俩|她俩|两人|二人|俩人|两个人)|(${INTIMACY_NAME})[和与跟](${INTIMACY_NAME}))`;
const INTIMACY_LEAD = '(?:刚刚|刚才|此刻|终于|(?:在)?(?:当晚|当夜|那晚|当天|当日)|(?:在)?(?:今天|今日|今早|今晚|昨天|昨日|昨晚|昨夜)|这一夜|那一夜|(?:次日|翌日|隔日|隔天|第二天|第二日)(?:清晨|早晨|早上|上午|中午|下午|傍晚|晚上|夜里)?|(?:当日|当天)(?:傍晚|晚上|夜里)?|当晚|当夜|那晚|(?:在)?(?:睡)?梦(?:里|中|境里))';
const CLASSIC_INTIMACY = new RegExp(`^\\s*(?:${INTIMACY_LEAD}[，,\\s]*)?${INTIMACY_PAIR}${INTIMACY_WHEN}(?:(?:在梦里|在梦中|在床上|在房里|自愿|一起)\\s*){0,2}(?:发生了(?:性关系|性行为|关系)|进行了性行为|做了爱|做爱了|圆了房|行了房|共度了春宵|共度春宵|云雨了一番|行了云雨之事)(?=[，,]|$)`);
const BAD_SUBJECT = /想|觉得|以为|看|听|说|梦见|梦到|希望|担心|怕|猜/;
const BAD_CONTEXT_SUBJECT = /(?:[我你他她]们?(?:没|未|不|把|将|被|让|给|在|用))|(?:把|被|用).+/;
const NON_INTIMATE_SHOT = /折射|反射|照射|投射|辐射|射击|灯光|光线|光束|枪口|子弹|箭矢|一箭|嘴[里中内]|口[中内里腔]|喉咙/;
const REPORTED_ACT = /(?:旁观|目睹|看见|看到|看着|望着|注视|听见|听到|说起|写道|记载|传闻)[：:\s]*$/;
const CONTEXT_LEAD = `\\s*(?:(?:${INTIMACY_LEAD}|这时|随后|接着|然后|最后|最终|紧接着|醒来后)\\s*)?`;
const MANNER = '\\s*(?:(?:已经|终于|刚刚|此刻|确实|自愿|一起|一同|正(?:在)?|仍在|还在|在(?:梦[里中]|床上|房里)?|又|再次|继续|开始|反复|持续|来回|慢慢|缓缓|用力|一下一下|一次次)地?\\s*){0,4}';
const TWO_PERSON_BODY_CONTACT = /(?:两人|两个人|二人|俩人)(?:的)?\s*交合的\s*(?:根部|腿根|部位)(?:处)?/g;
const NAMED_PAIR_ACT = new RegExp(`(${INTIMACY_NAME})[和与跟](${INTIMACY_NAME})${INTIMACY_WHEN}${MANNER}(?:发生了(?:性关系|性行为|关系)|进行了性行为|做了?爱|共赴云雨|共度了?春宵|一夜缠绵|缠绵了|交合|圆了房|行了房|内射)`, 'g');
function explicitTwoPersonBodyContact(sentence, names, neighbors = []) {
    const user = typeof names?.user === 'string' ? names.user.trim() : '';
    const character = typeof names?.character === 'string' ? names.character.trim() : '';
    if (!user || !character) return false;
    const contacts = [...sentence.matchAll(TWO_PERSON_BODY_CONTACT)];
    if (!contacts.length) return false;
    const context = [sentence, ...neighbors.filter(Boolean)];
    for (const part of context) for (const match of part.matchAll(NAMED_PAIR_ACT)) {
        const current = (match[1].endsWith(user) && match[2].endsWith(character))
            || (match[1].endsWith(character) && match[2].endsWith(user));
        if (!current) return false;
    }
    const currentPairContext = part => {
        const escapedCharacter = character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const directGazeMatch = new RegExp(`^\\s*(?:随后|接着|然后)?\\s*${escapedCharacter}(?:正(?:在)?|仍在)?(?:看着|看向|望着|望向|注视着?|凝视着?|盯着)(?:你|我)(?=$|[，,。！？!?；;\\s])`).exec(part);
        const directGaze = !!directGazeMatch;
        const checkText = directGaze ? part.slice(0, directGazeMatch.index) + part.slice(directGazeMatch.index + directGazeMatch[0].length) : part;
        if (NOT_HAPPENED.test(checkText) || INLINE_MEMORY.test(checkText) || NOT_CONTEXT_ACT.test(checkText) || SCENE_REPORT.test(checkText)) return false;
        if (directGaze && /(?:屏幕|画面|录像|影像|投影|旁观|围观|别人|另一个|另一对|配角|第三者)/.test(checkText)) return false;
        return part.split(/[，,]/).some(clause => {
            const player = /[我你]/.test(clause) || clause.includes(user);
            const role = /[他她]/.test(clause) || clause.includes(character);
            return player && role || directGaze;
        }) || directGaze;
    };
    return context.some(currentPairContext);
}
const ACT_END = '(?:了|着|起来)?(?:好?[一二三四五六七八九十几两数\\d]+(?:下|次|回|阵)|一会儿|一整夜|片刻|许久)?\\s*$';
const MOTION = '(?:抽插|抽送|律动|顶入)';
const BODY_LOCATION = '(?:体内|身体(?:[里内]|深处))';
const PAIRED_ACT = new RegExp(`^${CONTEXT_LEAD}${INTIMACY_PAIR}${INTIMACY_WHEN}${MANNER}(?:交合|内射)${ACT_END}`);
const SPECIAL_CUSTOM_SUBJECT = new RegExp(`^${CONTEXT_LEAD}${INTIMACY_PAIR}${MANNER}`);
const CONTACT = new RegExp(`^${CONTEXT_LEAD}${INTIMACY_PAIR}的?交合处(.*)$`);
const BARE_CONTACT = /^\s*交合处(.*)$/;
const TOUCHING = '(?:(?:还|仍|依旧)?(?:相贴|紧贴(?:在一起)?|连在一起|贴合(?:着)?|贴得很紧))';
const CONTACTING_PAIR = new RegExp(`^${CONTEXT_LEAD}${INTIMACY_PAIR}${TOUCHING}\\s*$`);
const CONTACT_STATE = new RegExp(`^${TOUCHING}?\\s*$`);
const WITH_MOTION = new RegExp(`^\\s*(?:随着?|伴随着?)(?:[我你他她]的?)?${MANNER}的?${MOTION}(?:的节奏)?(?:而)?(?:起伏|颤动|晃动)着?\\s*$`);
const NEXT_MOTION = new RegExp(`^${CONTEXT_LEAD}[我你他她]?${MANNER}${MOTION}${ACT_END}`);
// “射进”本身不说明是什么；只认体内的直接动作，或明确射入体内的对象是精液。
const IN_BODY = new RegExp(`^${CONTEXT_LEAD}(${INTIMACY_NAME})${MANNER}在(${INTIMACY_NAME})的?${BODY_LOCATION}${MANNER}(${MOTION}|内射|射精|射(?=了))${ACT_END}`);
const INTO_BODY = new RegExp(`^${CONTEXT_LEAD}(${INTIMACY_NAME})${MANNER}(顶[入进]|(?:把|将)精液射[进入])了?(${INTIMACY_NAME})(?:的?${BODY_LOCATION}|的深处)\\s*$`);
const TOWARD_INNER = new RegExp(`^${CONTEXT_LEAD}(${INTIMACY_NAME})${MANNER}[对向](${INTIMACY_NAME})${MANNER}内射${ACT_END}`);
// 不要求旧亲密词表命中：明确的插入式行为可单独核验。
const EXPLICIT_PENETRATION = new RegExp(`^${CONTEXT_LEAD}(${INTIMACY_NAME})${MANNER}(?:把|将)?(?:自己(?:的)?)?(?:性器|阴茎|生殖器)?(?:插入|进入|贯穿)了?(${INTIMACY_NAME})(?:的?(?:体内|身体|阴道|身体深处|深处))${ACT_END}`);
const EXPLICIT_PAIRED_SEX = new RegExp(`^${CONTEXT_LEAD}${INTIMACY_PAIR}${INTIMACY_WHEN}${MANNER}(?:进行了?|发生了?)(?:插入式性交|性交|交媾)${ACT_END}`);
const MEASURE_LEAD = '(?:但(?:是)?|却|而且|并且|而后|不过|后来|之后|随后|接着|然后|紧接着|最后|当时|第[一二]次|下一次|另一次|这一次|这次|再次|又|再|也|还是|始终|一直|全程|已经|确实|特意|认真地|都)';
const MEASURE_ACTOR = `(?:我们俩|你们俩|咱们俩|我们|你们|咱们|他们|她们|他俩|她俩|两个人|两人|二人|俩人|${INTIMACY_NAME})`;
const ACTION_AT = `(?:${Object.entries(MEASURE_ACTIONS).map(([kind, rule]) => `(?<${kind}>${rule})`).join('|')})`;
const BARE_MEASURE = new RegExp(`^${MEASURE_LEAD}*${ACTION_AT}`);
const NAMED_MEASURE = new RegExp(`^${MEASURE_LEAD}*(?<actor>${MEASURE_ACTOR})(?:[和与跟给为对向替帮](?<other>${MEASURE_ACTOR}))?(?:的(?=${CONDOM}))?${MEASURE_LEAD}*${ACTION_AT}`);
const NON_FACTUAL_MEASURE = /想|建议|提议|提到|提起|提及|提醒|说|问|要求|打算|准备|应该|可以|需要|必须|要|是否|考虑|记得|担心|希望|买|拿|取|放|看|听|讨论|研究|拒绝|决定|选择|叫|让|适合|似乎|忘不了/;
const MEASURE_TOPIC = new RegExp(`${CONDOM}|${PRECAUTION}|内射|外射`);
const MEASURE_TAIL = /^(?:的(?:话|建议|提议|事|方案|打算)|与否|[或与和]不|是(?:个|一|不|更|好)|这件事|这个(?:建议|话题|词)|更(?:好|舒服|安全))/;
const MEASURE_CONTRAST = /(?<=.)(?=但是|但(?!是)|不过|却(?=(?:没有|没戴|未戴|[安全避孕保险]*套)))/;
const MEASURE_REPEAT = /(?:第二次|下一次|另一次|又(?:来|做|发生|没|无)|再(?:次|来|做|发生)|(?:后来|随后|接着)[^，,]{0,12}(?:又|没戴|没用|无保护))/;
const MEASURE_SCOPE_PAIR = new RegExp(`^${INTIMACY_PAIR}(?=则|也|又|再(?:次)?|在|一起|一同|发生了|做了|来了一次|交合了)`);
const THIRD_PAIR = /^(?:他们|她们|他俩|她俩|两个人|两人|二人|俩人)$/;
const FIRST_PAIR = /^(?:[我你咱]们俩?)$/;
const PERSON_PRONOUN = /^[我你他她]$/;
const newParties = () => ({ first: false, custom: false, pronoun: false, pairs: [] });

function addIntimacyPair(parties, a, b, contextual) {
    if (a === b || [a, b].some(p => BAD_SUBJECT.test(p) || (contextual && BAD_CONTEXT_SUBJECT.test(p)))) return false;
    // “我/你”直接与“他/她”构成动作双方；“他和她”或不明姓名不自动归给当前玩家。
    if (/^[我你]$/.test(a) && /^[我你他她]$/.test(b) || /^[我你]$/.test(b) && /^[我你他她]$/.test(a)) parties.first = true;
    else parties.pairs.push(contextual ? [a, b, true] : [a, b]);
    return true;
}
function addIntimacySubject(parties, match, contextual) {
    if (match[1]) { parties.first = true; return true; }
    if (match[2]) { parties.pronoun = true; return true; }
    return addIntimacyPair(parties, match[3], match[4], contextual);
}
function contextualIntimacy(clauses, parties, onlyShot, anchors, opportunityOnly = false, previousSentence = '') {
    let hit = false;
    for (const [i, clause] of clauses.entries()) {
        if (REPORTED_ACT.test(clauses[i - 1] || '')) continue;
        // 手、口和外部接触也可能带动作词，不能据此推断受孕机会。
        const nonConceivingPart = /手指|指尖|指节|手掌|舌|嘴|口腔|口中|嘴里|口交|道具|玩具|器具|器械|假体|体外|外部|外面|外侧|隔着|未进入|没有进入|尚未进入|并未进入/;
        if (opportunityOnly && nonConceivingPart.test(clause)) continue;
        // 紧邻的动作若仍可能沿用手指/口部，不把省略的主语猜成插入行为。
        if (opportunityOnly && nonConceivingPart.test(clauses[i-1] || previousSentence)
            && !/性器|阴茎|生殖器|精液|交合|性交/.test(clause)) continue;
        const inBody = IN_BODY.exec(clause);
        const into = INTO_BODY.exec(clause);
        const toward = TOWARD_INNER.exec(clause);
        const penetration = opportunityOnly && EXPLICIT_PENETRATION.exec(clause);
        const pairedSex = !onlyShot && (EXPLICIT_PAIRED_SEX.exec(clause) || opportunityOnly && PAIRED_ACT.exec(clause));
        if (pairedSex && addIntimacySubject(parties, pairedSex, true)) {
            const owner = newParties(); addIntimacySubject(owner, pairedSex, true);
            anchors.set(i, {owner}); hit = true;
        }
        // 动作与受者紧邻绑定，不能把另一个分句的“我/你”“体内”借过来。
        const directed = inBody && [inBody[1], inBody[2], /射/.test(inBody[3])]
            || into && [into[1], into[3], /射/.test(into[2])]
            || toward && [toward[1], toward[2], true]
            || penetration && [penetration[1], penetration[2], false];
        if (directed && (!onlyShot || directed[2]) && (!directed[2] || !NON_INTIMATE_SHOT.test(clause))
            && addIntimacyPair(parties, directed[0], directed[1], true)) {
            const owner = newParties();
            addIntimacyPair(owner, directed[0], directed[1], true);
            anchors.set(i, { owner, inside: directed[2] });
            hit = true;
        }
        if (onlyShot || opportunityOnly) continue;
        const explicit = CONTACT.exec(clause), bare = BARE_CONTACT.exec(clause);
        const contact = explicit || (bare && CONTACTING_PAIR.exec(clauses[i - 1] || ''));
        const detail = explicit?.[5] ?? bare?.[1];
        // “交合处”本身不算；同句紧贴的分句可补明是谁或动作，不能从整段借词。
        const paired = PAIRED_ACT.exec(clause) || (contact && (WITH_MOTION.test(detail) || NEXT_MOTION.test(detail)
            || (CONTACT_STATE.test(detail) && NEXT_MOTION.test(clauses[i + 1] || ''))) && contact);
        if (paired && addIntimacySubject(parties, paired, true)) {
            const owner = newParties();
            addIntimacySubject(owner, paired, true);
            anchors.set(i, { owner });
            hit = true;
        }
    }
    return hit;
}

function collectMeasures(scene, clauses, anchors) {
    for (const [i, clause] of clauses.entries()) {
        if (REPORTED_ACT.test(clauses[i - 1] || '')) continue;
        // 后续分句里的具名行为只用于划分措施归属，不新增可记录的亲密。
        const anchor = anchors.get(i);
        const scopedClause = clause.replace(/^(?:后来|随后|接着|然后)\s*/, '');
        const subject = !anchor && (CLASSIC_INTIMACY.exec(scopedClause) || MEASURE_SCOPE_PAIR.exec(scopedClause));
        const owner = anchor?.owner || (subject && newParties());
        if (owner && (anchor || addIntimacySubject(owner, subject, false))) {
            scene.owner = owner;
            scene.firstOwner ??= owner;
            scene.actors = [];
        }
        if (MEASURE_REPEAT.test(clause)) scene.encounter++;
        if (anchor?.inside) scene.measures.push({ kind: 'inside', owner: anchor.owner, actors: [], encounter: scene.encounter });
        for (const part of clause.split(MEASURE_CONTRAST)) {
            if (part.includes('射') && NON_INTIMATE_SHOT.test(part)) continue;
            const action = BARE_MEASURE.exec(part) || NAMED_MEASURE.exec(part);
            if (!action || MEASURE_TAIL.test(part.slice(action[0].length))) continue;
            const { actor, other } = action.groups;
            if (NON_FACTUAL_MEASURE.test(actor || '') || NON_FACTUAL_MEASURE.test(other || '')) continue;
            const kind = Object.keys(MEASURE_ACTIONS).find(key => action.groups[key]);
            // 裸措施和“他/她”沿用紧邻动作的参与者，不回跳到本楼另一对人。
            const actors = [actor, other].filter(Boolean);
            if (actors.length > 1 || actors[0] && !PERSON_PRONOUN.test(actors[0])) scene.actors = actors;
            scene.measures.push({ kind, owner: scene.owner, actors: scene.actors, encounter: scene.encounter });
        }
    }
}

function pairMatches(a, b) {
    return a[0] === b[0] && a[1] === b[1] || a[0] === b[1] && a[1] === b[0];
}
function protectionIn(scene, names) {
    const parties = scene.parties;
    const fallback = parties.first || parties.custom ? { first: true }
        : parties.pairs.length ? { pairs: [parties.pairs[0]] } : { pronoun: parties.pronoun };
    const owns = owner => {
        if (names) return ownsIntimacy(owner, names);
        if (owner.first || owner.custom) return !!fallback.first;
        return owner.pairs?.some(p => fallback.pairs?.some(q => pairMatches(p, q))) || owner.pronoun && fallback.pronoun;
    };
    const defaultOwner = names && parties.pairs.length && !parties.first && !parties.custom ? parties : fallback;
    const applicable = ({ owner, actors }) => {
        const context = owner || scene.firstOwner || defaultOwner;
        if (!actors.length) return owns(context);
        const [a, b] = actors;
        if (actors.some(p => THIRD_PAIR.test(p))) return owns(context) && context.pronoun;
        if (!b && FIRST_PAIR.test(a) || b && [a, b].every(p => PERSON_PRONOUN.test(p)) && /[我你]/.test(a + b)) {
            return names ? ownsIntimacy(parties, names) : !!fallback.first;
        }
        if (b) return names ? ownsIntimacy({ pairs: [[a, b, true]] }, names)
            : !!fallback.pairs?.some(p => pairMatches(p, [a, b]));
        if (!owns(context)) return false;
        if (PERSON_PRONOUN.test(a)) return true;
        if (!names) return !!fallback.pairs?.some(p => p[0] === a || p[1] === a);
        return a === names.user || a === names.character;
    };
    const encounters = new Map();
    for (const measure of scene.measures) {
        if (!applicable(measure)) continue;
        if (measure.kind === 'failed' || measure.kind === 'inside') return false;
        if (!encounters.has(measure.encounter)) encounters.set(measure.encounter, new Set());
        encounters.get(measure.encounter).add(measure.kind);
    }
    let used = false;
    for (const kinds of encounters.values()) {
        if (kinds.has('inner') && !kinds.has('contained') || kinds.has('unused') && !kinds.has('withdrawal')) return false;
        used ||= kinds.has('used') || kinds.has('contained') || kinds.has('withdrawal');
    }
    return used ? true : null;
}

/** 剧情里明写的亲密；归属由 intimacyBelongs 另核。沿用 dream 传递特殊场景。 */
export function intimacyEvent(text, extraWords = [], builtin = true, options = {}) {
    if (typeof text !== 'string') return null;
    if (nowIsSpecialScene(text) && options?.dream !== true) return null;
    const body = intimacyBody(text);
    if (!body || body.length > 20000) return null;
    const dream = options?.dream === true;
    const words = intimacyWordsOf(extraWords);
    const singleShot = words.includes('射');
    const scene = () => ({ parties: newParties(), measures: [], hit: false, owner: null, firstOwner: null, actors: [], encounter: 0, evidence: [] });
    const real = scene(), special = scene();
    let inside = false, memory = false;
    const lines = [...storyLines(body)]; let paragraph = 0;
    const sentencesByLine = lines.map((row, lineIndex) => {
        if (row.newParagraph) paragraph++;
        return [...storySentences(row.line)].flatMap(text => {
            if ((!options?.opportunityOnly && !builtin) || /假如|如果|假设|倘若|想象|要是/.test(text)) return [{text,lineIndex,paragraph}];
            // 原有相贴、动作跨分句的记录不能拆开；本地仅在后段明确是新事件时拆分。
            const parts=text.split(/[,，](?=\s*(?:随后|接着|然后|后来|紧接着))/);
            if (!options?.opportunityOnly && !parts.slice(1).some(part=>{
                const later=part.replace(/^\s*(?:随后|接着|然后|后来|紧接着)\s*/, '');
                return CLASSIC_INTIMACY.test(later) || EXPLICIT_PAIRED_SEX.test(later) || PAIRED_ACT.test(later);
            })) return [{text,lineIndex,paragraph}];
            return parts.map(text => ({text,lineIndex,paragraph}));
        });
    });
    const sentences = sentencesByLine.flat();
    for (let i = 0; i < sentences.length; i++) {
        const row = sentences[i];
        row.previous = sentences[i - 1]?.paragraph === row.paragraph ? sentences[i - 1].text : '';
        row.next = sentences[i + 1]?.paragraph === row.paragraph ? sentences[i + 1].text : '';
        row.neighbors = [sentences[i - 1], sentences[i + 1]]
            .filter(item => item && item.paragraph === row.paragraph).map(item => item.text);
    }
    for (const [lineIndex, row] of lines.entries()) {
        const { line, section, newParagraph } = row;
        if (newParagraph) memory = false;
        if (SPECIAL_HEADING.test(section) && !SCENE_REPORT.test(section)) inside = true;
        else if (REAL_HEADING.test(section)) inside = false;
        for (const sentenceRow of sentencesByLine[lineIndex]) {
            let sentence = sentenceRow.text;
            if (!sentence.trim()) continue;
            const back = BACK_TO_NOW.exec(sentence);
            if (back) {
                inside = memory = false;
                const rest = sentence.slice(back[0].length);
                // 回归时提及刚才的场景，不是重新入场；同句明写现实新动作仍照常判断。
                if (!rest.trim() || SCENE_MENTION.test(rest)) continue;
                sentence = rest;
            }
            // 措施的否定不等于没发生；明确事实后的措施讨论也不推翻前面的事实。
            const completed = CLASSIC_INTIMACY.exec(sentence);
            const remainder = completed && sentence.slice(completed[0].length);
            const plain = (completed ? completed[0] + remainder.replace(/([，,])([^，,]+)/g, (part, separator, clause) =>
                MEASURE_TOPIC.test(clause) && NON_FACTUAL_MEASURE.test(clause) ? separator : part) : sentence).replace(PROTECTION_PHRASES, ' ');
            const mention = SCENE_MENTION.test(plain);
            const location = SCENE_AT.exec(sentence), entry = location || ENTER_SPECIAL.exec(sentence) || DREAM_ENTRY.exec(sentence);
            const trailing = TRAILING_LOCATION.exec(sentence);
            const scoped = inside || mention || !!entry;
            const action = entry ? (location?.[1] || '') + sentence.slice(entry[0].length)
                : trailing ? sentence.slice(0, trailing.index) : sentence;
            if (INLINE_MEMORY.test(plain) || (scoped && SPECIAL_MEMORY.test(plain))) memory = true;
            const reported = scoped && (SCENE_REPORT.test(plain.split(/[，,]/, 1)[0]) || SCENE_REPORT.test(action.split(/[，,]/, 1)[0]));
            if (memory || NOT_HAPPENED.test(plain) || reported || (scoped && NOT_CONTEXT_ACT.test(plain))) continue;
            if (entry || trailing) inside = true;
            if (inside && !dream) continue;
            const current = inside ? special : real;
            const { parties } = current;
            sentence = action;
            const clauses = sentence.split(/[，,]/).map(clause => clause.trim());
            const anchors = new Map();
            const classicSentence = sentence.replace(/^\s*(?:随后|接着|然后|后来|紧接着)\s*/, '');
            const ev = builtin ? CLASSIC_INTIMACY.exec(classicSentence) : null;
            const onlyNonConceiving = /(?:只有|只是|只(?:是|用|有)?|仅(?:仅|限于|限)?|全程(?:都是|只(?:用|是)?|用了|使用|用|为))(?:\s*(?:发生|进行|使用|用|有|是|于|的|了)){0,5}\s*(?:手部|手指|指尖|手掌|口部|口交|前戏|外部|玩具|道具|器具|器械)|(?:没|没有|并未|未曾|尚未|不曾)插入/;
            const nextClarifies = /^(?:但|不过|其实|全程|这次|那次|仅|只是|只有|只)/.test(sentenceRow.next.trim()) && onlyNonConceiving.test(sentenceRow.next);
            const nonConceiving = onlyNonConceiving.test(sentence) || nextClarifies;
            if (options?.opportunityOnly && nonConceiving) continue;
            const classic = !!ev && addIntimacySubject(parties, ev, false);
            if (classic) {
                const owner = newParties();
                addIntimacySubject(owner, ev, false);
                anchors.set(ev[0].split(/[，,]/).length - 1, { owner });
            }
            const context = (builtin || singleShot) && !NOT_CONTEXT_ACT.test(plain)
                && contextualIntimacy(clauses.map(clause => clause.replace(NO_INNER_RE, ' ').trim()), parties, !builtin, anchors, options?.opportunityOnly === true, sentenceRow.previous);
            const twoPersonContact = !options?.opportunityOnly && explicitTwoPersonBodyContact(sentence, options?.names, sentenceRow.neighbors);
            if (twoPersonContact) parties.first = true;
            let custom = !options?.opportunityOnly && sentence.length <= 100 && words.some(w => w !== '射' && sentence.includes(w));
            if (custom && inside) {
                const subject = SPECIAL_CUSTOM_SUBJECT.exec(sentence);
                custom = !!subject && words.some(w => w !== '射' && (sentence.trimStart().startsWith(w)
                    || sentence.slice(subject[0].length).startsWith(w))) && addIntimacySubject(parties, subject, false);
            }
            if (custom && !inside) parties.custom = true;
            if (classic || context || custom || twoPersonContact) {
                current.hit = true;
                if (options?.opportunityOnly) current.evidence.push(sentence);
            }
            collectMeasures(current, clauses, anchors);
        }
    }
    // 同一条消息仍只返回一条；现实命中优先，但不让无归属的“他们”盖过特殊场景里的明确双方。
    const { first, custom, pairs } = real.parties;
    const selected = real.hit && (first || custom || pairs.length || !special.hit) ? real : special;
    if (!selected.hit) return null;
    const out = { protection: protectionIn(selected), ...(selected === special ? { dream: true } : {}) };
    Object.defineProperties(out, { who: { value: selected.parties }, measureScene: { value: selected }, evidence: { value: selected.evidence } });
    return out;
}
/**
 * 智能识别说“发生了”时，本地再核对一次是谁：消息里有第一人称（我们、我和你……），或同一句里同时写着
 * 玩家名和角色名（或玩家名配“我/你”）就算当前双方；只写了别的两个人名字连在一起（“丙青与丁紫棠”）的不算；
 * 什么名字都没写（“他们”“两人”）时交给模型的判断。
 */
export function smartIntimacyBelongs(text, names = {}) {
    if (typeof text !== 'string' || !text.trim()) return false;
    const user = typeof names.user === 'string' ? names.user.trim() : '', character = typeof names.character === 'string' ? names.character.trim() : '';
    // A conjunction anywhere in a long story is not evidence of another couple.
    // Only reject an explicit third-party pairing tied to the act or its scene heading.
    const direct = new RegExp(`${INTIMACY_PAIR}${INTIMACY_WHEN}${MANNER}(?:发生了?(?:性关系|性行为|关系)|进行了性行为|做了?爱|共赴云雨|共度了?春宵|一夜缠绵|缠绵了|交合|圆了房|行了房|内射)`);
    const heading = new RegExp(`^${INTIMACY_PAIR}$`);
    const action = /发生过?(?:性关系|性行为|关系)|进行了性行为|做过了?爱|做爱了|圆了房|行了房|共度了?春宵|共赴云雨|一夜缠绵|缠绵了|交合|内射/;
    const nonfactual = s => NOT_HAPPENED.test(s) || NOT_CONTEXT_ACT.test(s) || MEMORY_WORD.test(s) || /希望|愿意|渴望|计划/.test(s);
    let visible = false, other = false, factual = false, denied = false;
    for (const {line,section} of storyLines(intimacyBody(text))) {
        if (!line.trim()) continue;
        visible = true;
        const parts = line.split(/[。！？!?；;，,：:]/);
        const pairs = [heading.exec(section) && { m: heading.exec(section), part: section }, ...parts.map(part => ({ m: direct.exec(part), part }))].filter(x => x && x.m);
        for (const { m, part } of pairs) {
            if (nonfactual(part) || NOT_HAPPENED.test(part)) { denied = true; continue; }
            if (m[1] || m[2]) { factual = true; if (m[1]) return true; continue; }
            if (!m[3] || !m[4]) continue;
            // 没有标点的叙述前缀可能被算进左侧姓名；右侧仍须完整匹配。
            const left = m[3], right = m[4];
            const leftOwn = [user, character, '我', '你'].some(name => name && left.endsWith(name));
            if (leftOwn && [user, character, '我', '你'].includes(right)) { factual = true; return true; }
            if ((/[我你]$/.test(left) && /^[他她]$/.test(right)) || (/[他她]$/.test(left) && /^[我你]$/.test(right))) { factual = true; return true; }
            if (!/[他她]$/.test(left) || !/^[他她]$/.test(right)) other = true;
        }
        for (const part of parts) if (action.test(part) && nonfactual(part)) denied = true;
    }
    if (denied && !factual) return false;
    return visible && !other;
}
function ownsIntimacy(who, { user, character }) {
    if (who.first || who.custom) return true;
    // 旧句式保留姓名后缀匹配；新句式在长叙述里取到的双方必须与当前名字相同。
    const named = (p, name, contextual) => !!name && (contextual ? p === name : p.endsWith(name));
    const isUser = (p, contextual) => p === '我' || p === '你' || named(p, user, contextual);
    const self = (p, contextual) => isUser(p, contextual) || named(p, character, contextual);
    return !!who.pairs?.some(([a, b, contextual]) => self(a, contextual) && self(b, contextual) && (isUser(a, contextual) || isUser(b, contextual)) && a !== b);
}
/** 本地归属：“我/你”、当前双方或既有多字补充词；纯第三人称代词和只在别处出现的人名不算。 */
export function intimacyBelongs(found, names = {}) {
    if (!found) return false;
    if (!found.who) return true;
    const user = typeof names.user === 'string' ? names.user.trim() : '', character = typeof names.character === 'string' ? names.character.trim() : '';
    const participants = { user, character };
    if (!ownsIntimacy(found.who, participants)) return false;
    // 名字只在归属核对时可用；不让同楼另一个配对的措施进入当前这条记录。
    if (found.measureScene) found.protection = protectionIn(found.measureScene, participants);
    return true;
}
// 判孕与亲密记录分开：只接受本地能确认的完整关系或明确体内行为。
// 措施在判定概率时另算，不用缺失措施当作行为证据。
export function pregnancyOpportunityEvent(text, options = {}) {
    return intimacyEvent(text, [], true, { ...options, opportunityOnly: true });
}
// 旧接口：明写了措施的那次不算“可能怀孕的机会”（新的判定按措施后的比例另算，见 pregnancy.js）
export function isPregnancyOpportunity(text, extraWords = [], builtin = true) {
    const found = intimacyEvent(text, extraWords, builtin);
    return !!found && found.protection !== true;
}

const MILESTONES = new Set([100, 200, 300, 365, 520, 666, 777, 999, 1000, 1314]);
const ANNIVERSARY_TYPES = new Set(['first_meet', 'first_date', 'relationship', 'birthday', 'anniversary', 'other']);

function anniversaryNotes(events, storyDate, includeBirthdays = false) {
    const today = parseDate(storyDate);
    if (today === null || !Array.isArray(events)) return [];
    return events.flatMap(event => {
        if (!event || event.deleted || !ANNIVERSARY_TYPES.has(event.type)) return [];
        // 从角色卡/人设读到的生日（含保存为手动后保留 persona-birthday-/card-birthday- 的稳定 id）
        // 默认只在日历和细栏显示；仅显式选择 includeBirthdays === true 且其他发送开关全部允许时才随纪念日发送。
        const id = typeof event.id === 'string' ? event.id : '';
        const derivedBirthday = event.source === 'card' || event.source === 'persona'
            || id.startsWith('card-birthday-') || id.startsWith('persona-birthday-');
        if (derivedBirthday) {
            if (event.type !== 'birthday' || includeBirthdays !== true) return [];
        }
        const origin = parseDate(event.date);
        const title = cleanText(event.title);
        if (origin === null || origin > today || !title) return [];
        const note = typeof event.note === 'string' ? event.note.trim() : '';
        const withNote = fact => note ? `${fact}：${note}` : fact;
        const days = today - origin + 1;
        const years = Number(storyDate.slice(0, 4)) - Number(event.date.slice(0, 4));
        const monthDay = event.date.slice(5);
        const leapFallback = monthDay === '02-29' && storyDate.slice(5) === '02-28'
            && parseDate(`${storyDate.slice(0, 4)}-02-29`) === null;
        const annual = years > 0 && (storyDate.slice(5) === monthDay || leapFallback);
        if (event.type === 'birthday') {
            // Birthdays are annual month-day reminders; never add ages, generic
            // milestone counts or full-year anniversary wording. A title that
            // already names a birthday ("小满生日") is used as-is.
            return days === 1 || annual ? [withNote(title.endsWith('生日') ? title : `${title}：生日`)] : [];
        }
        if (days === 1) return [withNote(`${title}：纪念日`)];
        // 自定义(other)只在记录原日期提醒一次，不按周年/里程碑重复，闰日也不在次年回落；
        // 数据与类型原样保留，玩家想每年提醒可自行改为纪念日类型。
        if (event.type === 'other') return [];
        if (annual) return [withNote(`${title}：满${years}周年`)];
        return MILESTONES.has(days) ? [withNote(`${title}：第${days}天里程碑`)] : [];
    });
}

// Old dual profiles could mix ABO and custom kinds. Keep that choice until an explicit mode switch.
export function cycleModeOf(settings) {
    if (settings?.aboMode === true) return 'abo';
    if (settings?.advancedMode !== true) return 'regular';
    return settings.aboMode === undefined ? 'legacy' : 'advanced';
}

export function effectiveCycleKind(mode, storedKind) {
    if (mode === 'abo' || (mode === 'legacy' && storedKind === 'abo')) return 'abo';
    if ((mode === 'advanced' || mode === 'legacy') && storedKind === 'custom') return 'custom';
    return 'regular';
}

function profileFor(state, owner) {
    const mode = cycleModeOf(state?.settings), dual = mode !== 'regular';
    if (owner === undefined) owner = dual && state?.cycleOwner === 'character' ? 'character' : 'user';
    if (!dual && owner === 'character') return null;
    const profile = state?.cycleProfiles?.[owner] ?? (!state?.cycleProfiles && owner === 'user' ? state : null);
    if (!profile?.cycle || profile.available === false) return null;
    const kind = effectiveCycleKind(mode, profile.cycle.kind);
    return { ...profile, owner, identified: dual && !!state.cycleProfiles,
        cycle: profile.cycle.kind === kind ? profile.cycle : { ...profile.cycle, kind } };
}

function profileLabel(profile, identifyUser) {
    if (!profile?.identified) return '';
    if (profile.owner === 'user' && !identifyUser) return '';
    const role = profile.owner === 'character' ? '角色' : '玩家';
    const name = cleanText(profile.name).slice(0, 40);
    return name ? `${role}（${name}）：` : `${role}：`;
}

function profileFacts(state, profile) {
    if (!profile || state?.settings?.enabled === false || state?.settings?.injectEnabled === false
        || state?.settings?.cycleEnabled === false) return '';
    const info = getCycleInfo(profile.cycle, state.storyDate, profile.pregnancyVariationKey, profile.owner);
    if (!info || (profile.cycleSharingSuppressed && info.phase)) return '';
    if (info.pregnancy && profile.pregnancyKnowledge?.restricted) {
        const identity=aboIdentity(info.abo);
        const clue=profile.pregnancyKnowledge.clue ? discoveryInstruction(profile.cycle,profile.discoveryPartnerName,profile.owner) : '';
        return [...identity,clue].filter(Boolean).join('；');
    }
    return cycleFacts(info, profile.cycle, !!state.storyDateLabel, profile.discoveryPartnerName, profile.owner);
}

function sharedFacts(state, includeCycle = true) {
    const facts = { cycle: includeCycle ? profileFacts(state, profileFor(state)) : '', anniversaries: '' };
    if (!state || state.settings?.enabled === false || state.settings?.injectEnabled === false) return facts;
    const anniversary = state.settings?.anniversaries;
    if (anniversary?.enabled !== false && state.settings?.calendarEnabled !== false && parseDate(state.storyDate)!==null) {
        const notes = anniversaryNotes(state.events, state.storyDate, anniversary?.includeBirthdays === true);
        facts.anniversaries = notes.join('；');
    }
    return facts;
}

function aboIdentity(abo) {
    if (!abo) return [];
    const role={alpha:'Alpha',omega:'Omega',beta:'Beta'}[abo.role];
    const mark={temporary:'临时标记',permanent:'永久标记'}[abo.mark];
    return [role?`身份：${role}`:'',abo.scent?`信息素：${abo.scent}`:'',mark?`标记：${mark}`:''].filter(Boolean);
}

function cycleFacts(info, cycle, hideDates = false, partnerName = '角色', owner = 'user') {
    const lactation=info.lactation ? `泌乳：${info.lactation}` : '';
    const identity=aboIdentity(info.abo);
    if (info.pregnancy) {
        // Without a current story day, a recorded age is historical, not today's age.
        if (info.pregnancy.lastKnown && info.pregnancy.ageKind==='unknown' && !info.pregnancy.lastKnownDate
            && cycle.pregnancy?.story?.historical!==true) return '';
        if (info.pregnancy.lastKnown) return ['已怀孕',...identity].join('；');
        const discoveryDate=cycle.pregnancy?.registration?.date || cycle.pregnancy?.story?.date;
        const discoveryCycle=discoveryDate ? {...cycle,pregnancy:{...cycle.pregnancy,conceivedDate:discoveryDate}} : cycle;
        const discovery = discoveryInstruction(discoveryCycle,partnerName,owner);
        const pregnancy=info.pregnancy;
        const months=pregnancy.displayMonths;
        const monthText=Number.isInteger(months) ? `${months}个月` : `${Math.floor(months)}个半月`;
        const age=pregnancy.ageKind==='approximate' ? `约${monthText}` : `${pregnancy.weeks}周${pregnancy.days}天`;
        const pregnancyLine=pregnancy.ageKind==='unknown' ? '已怀孕' : `孕期：${age}`;
        return [pregnancyLine,pregnancy.stageName,pregnancy.description,pregnancy.baby,lactation,discovery,...identity].filter(Boolean).join('；');
    }
    if (info.kind==='abo' && info.abo) {
        const details=[...identity];
        if (info.abo.suppressed) details.push('抑制剂生效，周期反应被压低');
        else if (info.phase==='special') {
            details.push(`当前阶段：${info.phaseName}，阶段第${info.phaseDay}天`);
            if (info.abo.intensity) details.push(`强度：${info.abo.intensity}`);
            if (info.description) details.push(info.description);
        }
        if (info.menstrual) details.push(cycleFacts({...info.menstrual,lactation:''},cycle,hideDates,partnerName,owner));
        if (info.postpartum) details.push(info.loss ? lossFact(cycle) : '产后');
        if (lactation) details.push(lactation);
        return details.filter(Boolean).join('；');
    }
    if (!info.phase) return info.postpartum ? [info.loss ? lossFact(cycle) : '产后',lactation].filter(Boolean).join('；') : lactation;
    const details = [];
    const periodName = cleanText(cycle?.phaseNames?.period) || DEFAULT_NAMES.period;
    if (info.phase === 'special') {
        details.push(`当前阶段：${info.phaseName}，阶段第${info.phaseDay}天`);
    } else if (info.phase === 'period') {
        const start = info.periodStart && !hideDates ? `，本次开始于${info.periodStart}` : '';
        details.push(`${periodName}第${info.day}天${start}`);
        if (cycle?.periodPreference === 'allow') details.push(`${periodName}期间可接受插入式情节`);
    } else {
        // 常规非经期用相对天数说清周期进度，避免把卵泡期/黄体期误写成“刚过月经”；hideDates 下同样保留（不含绝对日期）。
        const periodLength = integer(cycle?.periodLength, 5, 1, info.length - 1);
        const endedDays = info.day - periodLength;
        const nextDays = parseDate(info.nextPhaseDate) !== null && parseDate(info.date) !== null
            ? parseDate(info.nextPhaseDate) - parseDate(info.date) : null;
        const progress = [`周期第${info.day}天`];
        if (endedDays >= 1) progress.push(`${periodName}已结束${endedDays}天`);
        const noticeDaysNow = integer(cycle?.periodNoticeDays, 3, 0, 90);
        const noticeCoversPeriod = info.nextPhaseName === periodName && info.nextPeriodDate
            && info.daysUntilNextPeriod >= 1 && info.daysUntilNextPeriod <= noticeDaysNow;
        if (!noticeCoversPeriod && typeof info.nextPhaseName === 'string' && info.nextPhaseName.trim() && Number.isFinite(nextDays) && nextDays >= 1)
            progress.push(`距${info.nextPhaseName}约${nextDays}天`);
        details.push(`当前阶段：${info.phaseName}，${progress.join('，')}`);
    }
    const noticeDays=integer(cycle?.periodNoticeDays,3,0,90);
    if (info.phase!=='period' && info.nextPeriodDate && info.daysUntilNextPeriod>=1 && info.daysUntilNextPeriod<=noticeDays) {
        details.push(hideDates ? `下次预计${periodName}还有${info.daysUntilNextPeriod}天`
            : `下次预计${periodName}：${info.nextPeriodDate}（还有${info.daysUntilNextPeriod}天）`);
    }
    if (info.description) details.push(info.description);
    if (info.reactions.length) details.push(`可能的感受：${info.reactions.join('、')}`);
    if (lactation) details.push(lactation);
    return details.join('；');
}

function promptConfig(state, kind) {
    if (kind === 'cycle') return profileFor(state)?.cycle;
    if (kind === 'anniversaries') return state?.settings?.anniversaries;
    return null;
}

function defaultTemplate(config, mode, owner = 'user') {
    if (owner === 'character' && Object.hasOwn(CHARACTER_TEMPLATES, mode)) return CHARACTER_TEMPLATES[mode];
    if (mode === 'player' || mode === 'notice') return '{内容}';
    if (mode === 'care') return '{内容}。可自然表达关心，避免生硬重复。';
    if (mode === 'custom') {
        const legacy = cleanText(config?.customInstruction);
        return legacy ? `{内容}。${legacy}` : '';
    }
    return '';
}

function renderPrompt(template, facts) {
    if (!template || !facts) return '';
    const marker = '{内容}';
    if (!template.includes(marker)) return `${facts}。${template}`;
    // A repeated marker must not duplicate the same story facts.
    let inserted = false;
    return template.replaceAll(marker, () => {
        if (inserted) return '';
        inserted = true;
        return facts;
    });
}

function configuredLine(config, mode, facts, profile, identifyUser = false) {
    if (!config || !MODES.has(mode) || mode === 'player') return '';
    // A saved free-text template may itself reveal the pregnancy, so while
    // undisclosed only the already-filtered identity and clue may be sent.
    if (profile?.pregnancyKnowledge?.restricted) return facts ? `${profileLabel(profile, identifyUser)}${facts}` : '';
    const saved = typeof config.templates?.[mode] === 'string' ? config.templates[mode].trim() : '';
    const line = renderPrompt(saved || defaultTemplate(config, mode, profile?.owner), facts);
    return line ? `${profileLabel(profile, identifyUser)}${line}` : '';
}

function characterLine(state) {
    const profile = profileFor(state, 'character'), config = profile?.cycle;
    return configuredLine(config, config?.mode ?? 'notice', profileFacts(state, profile), profile);
}

/** View editable templates and the exact currently shared line for one module. */
export function getPromptView(state, kind, mode) {
    const config = promptConfig(state, kind);
    if (!config || !MODES.has(mode)) return { template: '', defaultTemplate: '', actual: '', example: '' };
    const profile = kind === 'cycle' ? profileFor(state) : null;
    const fallback = defaultTemplate(config, mode, profile?.owner);
    const saved = typeof config.templates?.[mode] === 'string' ? config.templates[mode].trim() : '';
    const template = saved || fallback;
    const activeMode = config.mode ?? 'notice';
    const facts = sharedFacts(state)[kind];
    const identifyUser = profile?.identified && profile.owner === 'user' && !!characterLine(state);
    const actual = mode === activeMode && mode !== 'player' ? configuredLine(config, mode, facts, profile, identifyUser) : '';
    if (profile?.identified || profile?.pregnancyKnowledge?.restricted) {
        const example = mode === 'player' ? '仅玩家查看，不发送提示词。' : configuredLine(config, mode, facts, profile, identifyUser);
        return { template, defaultTemplate: fallback, actual, example };
    }
    const exampleCycle = { anchorDate: '2024-01-01', length: config.length,
        periodLength: config.periodLength, phaseNames: config.phaseNames,
        phaseDescriptions: config.phaseDescriptions, periodPreference: config.periodPreference,
        kind: config.kind, specialProfiles: config.specialProfiles };
    const currentCycleInfo = kind === 'cycle' ? getCycleInfo(config, state?.storyDate, profile?.pregnancyVariationKey) : null;
    let exampleDate = '2024-01-01';
    if (currentCycleInfo?.pregnancy) {
        exampleCycle.seed = config.seed;
        exampleCycle.discovery = config.discovery;
        exampleCycle.discoveryText = config.discoveryText;
        exampleCycle.discoveryTexts = config.discoveryTexts;
        exampleCycle.pregnancy = { ...config.pregnancy, enabled: true };
        exampleDate = state.storyDate;
    }
    const exampleFacts = kind === 'cycle'
        ? cycleFacts(getCycleInfo(exampleCycle, exampleDate, profile?.pregnancyVariationKey), exampleCycle, !!state?.storyDateLabel, profile?.discoveryPartnerName) : '相遇：第100天里程碑';
    const example = mode === 'player' ? '仅玩家查看，不发送提示词。' : renderPrompt(template, exampleFacts);
    return { template, defaultTemplate: fallback, actual, example };
}

/** Return only explicitly shared story facts; examples and private settings never appear. */
export function buildInjection(state) {
    const facts = sharedFacts(state, false);
    const character = characterLine(state), profile = profileFor(state, 'user'), config = profile?.cycle;
    const user = configuredLine(config, config?.mode ?? 'notice', profileFacts(state, profile), profile, !!character);
    const lines = [user, character].filter(Boolean);
    const anniversaries = promptConfig(state, 'anniversaries');
    const line = configuredLine(anniversaries, anniversaries?.mode ?? 'notice', facts.anniversaries);
    if (line) lines.push(line);
    return lines.join('\n');
}
