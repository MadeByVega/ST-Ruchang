// A scheme contains preferences only. Runtime facts and sharing permissions stay outside it.
const PHASES=['period','follicular','ovulation','luteal'];
const STAGES=['early','middle','late'];
const DISCOVERY=['self','partner','friend','accident'];
const MODES=['player','notice','care','custom'];
const record=value=>value && typeof value==='object' && !Array.isArray(value) ? value : {};
const strings=(value,keys)=>Object.fromEntries(keys.flatMap(key=>typeof record(value)[key]==='string'?[[key,record(value)[key]]]:[]));
const numeric=(value,keys)=>Object.fromEntries(keys.flatMap(key=>typeof record(value)[key]==='number' && Number.isFinite(record(value)[key])?[[key,record(value)[key]]]:[]));
const text=value=>typeof value==='string'?value:'';
const num=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;

export function cycleSchemeSnapshot(cycle,startMonth=4) {
    const c=record(cycle),p=record(c.pregnancy);
    return {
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
    const {lactationStartMonth,...preferences}=safe;
    Object.assign(target,preferences,{pregnancy});
    return lactationStartMonth;
}
