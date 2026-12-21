// A scheme contains preferences only. Runtime facts and sharing permissions stay outside it.
const PHASES=['period','follicular','ovulation','luteal'];
const STAGES=['early','middle','late'];
const DISCOVERY=['self','partner','friend','accident'];
const MODES=['player','notice','care','custom'];
const SPECIAL=['custom'];
const record=value=>value && typeof value==='object' && !Array.isArray(value) ? value : {};
const strings=(value,keys)=>Object.fromEntries(keys.flatMap(key=>typeof record(value)[key]==='string'?[[key,record(value)[key]]]:[]));
const numeric=(value,keys)=>Object.fromEntries(keys.flatMap(key=>typeof record(value)[key]==='number' && Number.isFinite(record(value)[key])?[[key,record(value)[key]]]:[]));
const text=value=>typeof value==='string'?value:'';
const num=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;

// Only editable preferences travel with a scheme; anchors remain with the target.
function specialPreferences(value) {
    return Object.fromEntries(SPECIAL.flatMap(kind=>{
        const profile=record(record(value)[kind]);
        if (!Array.isArray(profile.stages) || !profile.stages.length) return [];
        const stages=profile.stages.slice(0,12).map(stage=>({name:text(stage?.name),
            days:Math.max(1,Math.min(365,Math.round(num(stage?.days,1)))),description:text(stage?.description)}));
        return [[kind,{length:stages.reduce((n,stage)=>n+stage.days,0),stages}]];
    }));
}

export function cycleSchemeSnapshot(cycle,startMonth=4) {
    const c=record(cycle),p=record(c.pregnancy);
    return {
        kind:SPECIAL.includes(c.kind)?c.kind:'regular',specialProfiles:specialPreferences(c.specialProfiles),
        length:num(c.length,28),periodLength:num(c.periodLength,5),regularity:text(c.regularity)||'regular',
        ovulationEnabled:c.ovulationEnabled===true,periodPreference:text(c.periodPreference),periodNoticeDays:num(c.periodNoticeDays,3),
        phaseNames:strings(c.phaseNames,PHASES),phaseDescriptions:strings(c.phaseDescriptions,PHASES),
        reactions:Array.isArray(c.reactions)?c.reactions.map(item=>{
            const r=record(item),result={name:text(r.name),probability:num(r.probability,0)};
            if(Array.isArray(r.phases))result.phases=r.phases.filter(x=>typeof x==='string');
            return result;
        }):[],
        templates:strings(c.templates,MODES),customInstruction:text(c.customInstruction),
        discovery:text(c.discovery)||'random',discoveryText:text(c.discoveryText),discoveryTexts:strings(c.discoveryTexts,DISCOVERY),
        pregnancy:{mode:p.mode==='fixed'?'fixed':'phase',probability:num(p.probability,0.2),
            phaseProbabilities:numeric(p.phaseProbabilities,PHASES),stageDescriptions:strings(p.stageDescriptions,STAGES)},
        lactationStartMonth:Number.isInteger(startMonth)&&startMonth>=0&&startMonth<=10?startMonth:4,
    };
}

export function applyCycleSchemeSnapshot(target,snapshot) {
    const safe=cycleSchemeSnapshot(snapshot,snapshot?.lactationStartMonth),pregnancy={...record(target.pregnancy),...safe.pregnancy};
    const {lactationStartMonth,specialProfiles,...preferences}=safe;
    const existing=record(target.specialProfiles), merged={...existing};
    for (const kind of SPECIAL) if (specialProfiles[kind]) {
        merged[kind]={...specialProfiles[kind],anchorDate:record(existing[kind]).anchorDate??null};
    }
    Object.assign(target,preferences,{pregnancy});
    if (Object.keys(merged).length) target.specialProfiles=merged;
    return lactationStartMonth;
}
