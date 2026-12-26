import { ABO_PRESETS } from './profile-copy.js?v=0.1.41-beta.11';

const DAY=86400000;
const ROLES=new Set(['alpha','omega','beta']);
const MARKS=new Set(['none','temporary','permanent']);
const text=value=>typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,160):'';
function day(value) {
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
    const ms=Date.parse(value+'T00:00:00Z');
    return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms/DAY:null;
}
function date(value) {
    const d=new Date(value*DAY);
    if(!Number.isFinite(d.getTime()))return null;
    const iso=d.toISOString();
    return /^\d{4}-/.test(iso)?iso.slice(0,10):null;
}
function offset(seed,role,length) {
    let h=2166136261;
    const input=JSON.stringify([seed,'abo-initial',role]);
    for(let i=0;i<input.length;i++){h^=input.charCodeAt(i);h=Math.imul(h,16777619);}
    h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);
    return Math.floor((((h^(h>>>16))>>>0)/4294967296)*length);
}
const positive=(value,fallback,max=365)=>Number.isSafeInteger(value)&&value>0?Math.min(max,value):fallback;
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));

// The automatic profile follows the card's role-specific rules. Manual stages
// remain a separate copy and are never rewritten by a story observation.
function autoStages(preset,rule) {
    const stages=preset.stages.map(s=>({...s}));
    if(!stages.length)return stages;
    const length=Math.max(3,positive(rule?.length,stages.reduce((n,s)=>n+s.days,0),1095));
    const low=positive(rule?.minDays,1),high=positive(rule?.maxDays,365);
    const first=clamp(positive(rule?.days,stages[0].days),Math.min(low,high),Math.max(low,high));
    stages[0].days=Math.min(first,length-2);
    const remaining=length-stages[0].days;
    stages[1].days=clamp(stages[1].days,Math.max(1,remaining-365),Math.min(365,remaining-1));
    stages[2].days=remaining-stages[1].days;
    return stages;
}

// A story observation adjusts only the cycle containing that observation.
// Later cycles resume the configured lengths from the next established start.
function observedCycle(cycle,profile,today) {
    const manual=day(profile.anchorDate);
    if(manual!==null)return {anchor:manual,stages:profile.stages};
    const a=cycle?.abo||{},s=a.storyPhase,observed=day(s?.date);
    if(observed!==null && today>=observed && ['active','ended','countdown'].includes(s.state)) {
        const first=profile.stages[0].days,manualStages=Array.isArray(a.profiles?.[a.role]?.stages)&&a.profiles[a.role].stages.length>0;
        const knownAnchor=day(s.anchor);
        let anchor=observed,firstDays=first;
        if(s.state==='active') {
            const n=positive(s.day,knownAnchor!==null&&knownAnchor<=observed?observed-knownAnchor+1:1,365);
            const used=manualStages?Math.min(n,first):n;
            anchor=observed-used+1;firstDays=manualStages?first:Math.max(first,used);
        } else if(s.state==='ended') {
            firstDays=knownAnchor!==null&&knownAnchor<observed&&!manualStages
                ?clamp(observed-knownAnchor,1,365):first;
            anchor=observed-firstDays;
        } else {
            const n=Number.isSafeInteger(s.daysUntil)&&s.daysUntil>=0?s.daysUntil:
                knownAnchor!==null&&knownAnchor>=observed?knownAnchor-observed:0;
            anchor=observed+n;
        }
        const stages=profile.stages.map(stage=>({...stage}));
        if(firstDays!==first && stages.length>1) {
            stages[0].days=firstDays;
            let delta=first-firstDays;
            // Keep the full round length where possible, adjusting the last
            // stage first and retaining at least one day for every stage.
            for(let i=stages.length-1;i>0&&delta!==0;i--) {
                const change=clamp(delta,1-stages[i].days,365-stages[i].days);
                stages[i].days+=change;delta-=change;
            }
        }
        return {anchor,stages,countdown:s.state==='countdown',observed};
    }
    const inferred=observed!==null&&today<observed?null:day(a.inferredAnchorDate??cycle?.inferredAnchorDate);
    return {anchor:inferred,stages:profile.stages};
}

/** Normalize an independent copy; defaults depend on the owner, never on gender. */
export function getAboSettings(cycle,owner='user') {
    const a=cycle?.abo||{},s=a.suppressant;
    return {role:ROLES.has(a.role)?a.role:owner==='character'?'alpha':'omega',
        scent:text(a.scent),mark:MARKS.has(a.mark)?a.mark:'none',
        suppressant:day(s?.date)!==null&&Number.isSafeInteger(s?.days)&&s.days>0?{date:s.date,days:s.days}:null,
        withPeriod:a.withPeriod===true};
}

/** The stored anchor is manual only; inferred dates never enter this copy. */
export function getAboProfile(cycle,role=cycle?.abo?.role||'omega') {
    if(!ROLES.has(role))role='omega';
    if(role==='beta')return {anchorDate:null,length:0,stages:[]};
    const preset=ABO_PRESETS[role],saved=cycle?.abo?.profiles?.[role];
    const manual=Array.isArray(saved?.stages)&&saved.stages.length;
    const source=manual?saved.stages:autoStages(preset,cycle?.abo?.autoRules?.[role]);
    const stages=source.slice(0,12).map((s,i)=>{
        const fallback=preset.stages[i]||preset.stages[0];
        return {name:text(s?.name)||fallback.name,
            days:typeof s?.days==='number'&&Number.isFinite(s.days)?Math.max(1,Math.min(365,Math.round(s.days))):fallback.days,
            description:typeof s?.description==='string'?text(s.description):fallback.description,
            intensity:typeof s?.intensity==='string'?text(s.intensity):text(fallback.intensity)};
    });
    return {anchorDate:day(saved?.anchorDate)!==null?saved.anchorDate:null,
        length:stages.reduce((n,s)=>n+s.days,0),stages};
}

/** Identity remains available during pregnancy, postpartum or a date gap. */
export function getAboContext(cycle,today,owner='user') {
    const a=getAboSettings(cycle,owner),s=a.suppressant,start=day(s?.date);
    const suppressed=a.role!=='beta'&&today!==null&&start!==null&&today>=start&&today-start<s.days;
    return {role:a.role,scent:a.role==='beta'?'':a.scent,intensity:'',mark:a.mark,
        suppressed,suppressantUntil:suppressed?date(start+s.days-1):null,daysUntil:null,active:false};
}

export function getAboPhase(cycle,storyDate,today,owner='user') {
    const abo=getAboContext(cycle,today,owner),base={date:today===null?null:storyDate,kind:'abo',
        day:null,length:null,phase:null,phaseName:null,phaseDay:null,description:'',
        periodStart:null,nextPeriodDate:null,daysUntilNextPeriod:null,ovulationDate:null,
        nextPhaseName:null,nextPhaseDate:null,reactions:[],pregnancy:null,postpartum:false,abo,menstrual:null};
    if(abo.role==='beta'||today===null)return base;
    const p=getAboProfile(cycle,abo.role),resolved=observedCycle(cycle,p,today);
    const anchor=resolved.anchor??(day('2000-01-01')+
        offset(typeof cycle.seed==='string'?cycle.seed:'ruchang',abo.role,p.length));
    let stages=resolved.stages,length=stages.reduce((sum,s)=>sum+s.days,0),relative=today-anchor,n;
    if(resolved.countdown && today<anchor) {
        const until=anchor-today;
        if(stages.length===1)return {...base,nextPhaseName:stages[0].name,nextPhaseDate:date(anchor),
            abo:{...abo,firstDays:stages[0].days,daysUntil:until}};
        // A long countdown extends the preceding quiet stage, never wraps
        // into the first stage before the explicitly observed next start.
        const priorLength=Math.max(length,anchor-resolved.observed+stages[0].days);
        stages=stages.map(s=>({...s}));
        stages[stages.length-1].days+=priorLength-length;
        length=priorLength;n=length-until;
    } else if(relative>=length) {
        relative-=length;stages=p.stages;length=p.length;
    }
    if(n===undefined)n=((relative%length)+length)%length;
    let index=0,start=0;
    while(index<stages.length-1&&n>=start+stages[index].days){start+=stages[index].days;index++;}
    const stage=stages[index],next=stages[(index+1)%stages.length];
    return {...base,day:n+1,length,phase:'special',phaseName:stage.name,phaseDay:n-start+1,
        description:abo.suppressed?'抑制剂生效，周期反应被压低。':stage.description,
        nextPhaseName:stages.length>1?next.name:null,
        nextPhaseDate:stages.length>1?date(today+start+stage.days-n):null,
        abo:{...abo,firstDays:stages[0].days,intensity:abo.suppressed?'':stage.intensity,daysUntil:resolved.countdown&&today<anchor?anchor-today:index===0?0:length-n,
            active:index===0&&!abo.suppressed}};
}
