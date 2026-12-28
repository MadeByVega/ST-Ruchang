// A scheme contains preferences only. Runtime facts and sharing permissions stay outside it.
const PHASES=['period','follicular','ovulation','luteal'];
const STAGES=['early','middle','late'];
const DISCOVERY=['self','partner','friend','accident'];
const MODES=['player','notice','care','custom'];
const SPECIAL=['custom'];
const ABO_ROLES=['omega','alpha','beta'];
// Cycle modes a scheme can switch to. Older schemes have no mode and follow the global setting.
export const SCHEME_MODES=['regular','advanced','abo','legacy'];
const record=value=>value && typeof value==='object' && !Array.isArray(value) ? value : {};
const strings=(value,keys)=>Object.fromEntries(keys.flatMap(key=>typeof record(value)[key]==='string'?[[key,record(value)[key]]]:[]));
const numeric=(value,keys)=>Object.fromEntries(keys.flatMap(key=>typeof record(value)[key]==='number' && Number.isFinite(record(value)[key])?[[key,record(value)[key]]]:[]));
const text=value=>typeof value==='string'?value:'';
const num=(value,fallback)=>typeof value==='number'&&Number.isFinite(value)?value:fallback;
const variationDaysOf=value=>Math.max(1,Math.min(10,Math.round(num(value,3))));
// First-start day of month (1-31); anything else means automatic.
export const firstStartDayOf=value=>Number.isInteger(value)&&value>=1&&value<=31?value:null;
const monthDays=(y,m)=>m===2 ? (y%4===0 && (y%100!==0 || y%400===0) ? 29 : 28) : [4,6,9,11].includes(m) ? 30 : 31;
const isDate=s=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))return false;const d=new Date(`${s}T00:00:00Z`);return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0,10)===s;};
// Latest given day of month not after `date` (any four-digit year, including short era years).
// A month without that day uses its last day, so 31 means June 30 in June.
export function firstStartDate(date,day) {
    if(!isDate(date) || !firstStartDayOf(day))return null;
    let y=+date.slice(0,4),m=+date.slice(5,7),d=Math.min(day,monthDays(y,m));
    if(d>+date.slice(8,10)){m--;if(m<1){m=12;y--;}d=Math.min(day,monthDays(y,m));}
    const result=`${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
    return isDate(result) ? result : null;
}

// Saved schemes carry their mode; older ones are inferred from the stored kind only where unambiguous.
export function schemeModeOf(snapshot) {
    const s=record(snapshot);
    if(SCHEME_MODES.includes(s.mode))return s.mode;
    if(s.kind==='abo')return 'abo';
    if(SPECIAL.includes(s.kind))return 'advanced';
    return null;
}

// Only editable preferences travel with a scheme; anchors remain with the target.
function specialPreferences(value) {
    return Object.fromEntries(SPECIAL.flatMap(kind=>{
        const profile=record(record(value)[kind]);
        if (!Array.isArray(profile.stages) || !profile.stages.length) return [];
        const stages=profile.stages.slice(0,12).map(stage=>({name:text(stage?.name),
            days:Math.max(1,Math.min(365,Math.round(num(stage?.days,1)))),description:text(stage?.description),...(typeof stage?.fertile==='boolean'?{fertile:stage.fertile}:{})}));
        return [[kind,{length:stages.reduce((n,stage)=>n+stage.days,0),stages}]];
    }));
}

function aboPreferences(value) {
    const abo=record(value),profiles=record(abo.profiles),result={withPeriod:abo.withPeriod===true,profiles:{}};
    // A role inferred from a card or story is not a transferable preference.
    const manualRole=Object.hasOwn(abo,'roleManual') ? abo.roleManual===true : Object.hasOwn(abo,'role');
    if(manualRole && ABO_ROLES.includes(abo.role))result.role=abo.role;
    // Effective auto-detected scent belongs to its own card, not a reusable scheme.
    const flags=record(abo.manual);
    const manual=Object.hasOwn(flags,'scent') ? flags.scent===true : Object.hasOwn(abo,'scent');
    if(manual)result.scent=text(abo.scent);
    for(const role of ABO_ROLES) {
        const profile=record(profiles[role]);if(!Array.isArray(profile.stages))continue;
        const stages=profile.stages.slice(0,12).map(stage=>({name:text(stage?.name),days:Math.max(1,Math.min(365,Math.round(num(stage?.days,1)))),description:text(stage?.description),intensity:text(stage?.intensity)}));
        result.profiles[role]={length:stages.reduce((sum,stage)=>sum+stage.days,0),stages};
    }
    return result;
}
export function cycleSchemeSnapshot(cycle,startMonth=4,mode=undefined) {
    const c=record(cycle),p=record(c.pregnancy);
    // cycle.mode is the telling mode, never the cycle mode; the caller passes the cycle mode.
    const savedMode=SCHEME_MODES.includes(mode) ? mode : null;
    return {
        ...(savedMode?{mode:savedMode}:{}),
        kind:c.kind==='abo'?'abo':SPECIAL.includes(c.kind)?c.kind:'regular',specialProfiles:specialPreferences(c.specialProfiles),
        ...(c.kind==='abo'?{abo:aboPreferences(c.abo)}:{}),
        length:num(c.length,28),periodLength:num(c.periodLength,5),regularity:c.regularity==='irregular'?'irregular':'regular',variationDays:variationDaysOf(c.variationDays),
        firstStartDay:firstStartDayOf(c.firstStartDay),
        periodPreference:c.periodPreference==='allow'?'allow':'unspecified',periodNoticeDays:num(c.periodNoticeDays,3),
        phaseNames:strings(c.phaseNames,PHASES),phaseDescriptions:strings(c.phaseDescriptions,PHASES),
        reactions:Array.isArray(c.reactions)?c.reactions.map(item=>{
            const r=record(item),result={name:text(r.name),probability:num(r.probability,0)};
            if(Array.isArray(r.phases))result.phases=r.phases.filter(x=>typeof x==='string');
            return result;
        }):[],
        templates:strings(c.templates,MODES),customInstruction:text(c.customInstruction),
        discovery:text(c.discovery)||'random',discoveryText:text(c.discoveryText),discoveryTexts:strings(c.discoveryTexts,DISCOVERY),
        discoveryDelayDays:Number.isSafeInteger(c.discoveryDelayDays)&&c.discoveryDelayDays>=0?c.discoveryDelayDays:10,discoveryWait:c.discoveryWait===true,
        // Older schemes have no switch and leave the target's choice untouched; an explicit false is kept.
        pregnancy:{...(typeof p.enabled==='boolean'?{enabled:p.enabled}:{}),mode:p.mode==='fixed'?'fixed':'phase',probability:num(p.probability,0.2),
            phaseProbabilities:numeric(p.phaseProbabilities,PHASES),stageDescriptions:strings(p.stageDescriptions,STAGES),
            // 0.1.38：避孕措施、措施后剩下的比例、另加的亲密说法、孕期意外；旧方案没有这些就不写，套用时不动对方的选择
            ...(typeof p.protection==='boolean'?{protection:p.protection}:{}),
            ...(typeof p.protectedRate==='number'&&Number.isFinite(p.protectedRate)?{protectedRate:Math.min(1,Math.max(0,p.protectedRate))}:{}),
            ...(Array.isArray(p.intimacyWords)?{intimacyWords:p.intimacyWords.filter(x=>typeof x==='string').slice(0,30)}:{}),
            ...(Array.isArray(p.intimacyList)?{intimacyList:p.intimacyList.filter(x=>typeof x==='string').slice(0,30)}:p.intimacyList===null?{intimacyList:null}:{}),
            ...(record(p.loss)===p.loss&&p.loss?{loss:{enabled:p.loss.enabled===true,probability:num(p.loss.probability,0.1),text:text(p.loss.text)}}:{})},
        lactationStartMonth:Number.isInteger(startMonth)&&startMonth>=0&&startMonth<=10?startMonth:4,
    };
}

export function applyCycleSchemeSnapshot(target,snapshot) {
    const safe=cycleSchemeSnapshot(snapshot,snapshot?.lactationStartMonth),pregnancy={...record(target.pregnancy),...safe.pregnancy};
    const {lactationStartMonth,specialProfiles,abo,mode:ignoredMode,...preferences}=safe;
    const existing=record(target.specialProfiles), merged={...existing};
    for (const kind of SPECIAL) if (specialProfiles[kind]) {
        merged[kind]={...specialProfiles[kind],anchorDate:record(existing[kind]).anchorDate??null};
    }
    if(abo) {
        const current=record(target.abo),profiles={...record(current.profiles)};
        for(const role of ABO_ROLES)if(abo.profiles[role]) {
            const prior=record(profiles[role]);profiles[role]={...prior,...abo.profiles[role]};
        }
        target.abo={...current,...(Object.hasOwn(abo,'role')?{role:abo.role}:{}),...(Object.hasOwn(abo,'scent')?{scent:abo.scent}:{}),withPeriod:abo.withPeriod,profiles};
    }
    Object.assign(target,preferences,{pregnancy});
    if (Object.keys(merged).length) target.specialProfiles=merged;
    return lactationStartMonth;
}
