import { ABO_PRESETS } from './profile-copy.js?v=0.1.23';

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
    const source=Array.isArray(saved?.stages)&&saved.stages.length?saved.stages:preset.stages;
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
    const p=getAboProfile(cycle,abo.role);
    const inferred=cycle?.abo?.inferredAnchorDate??cycle?.inferredAnchorDate;
    const anchor=day(p.anchorDate)??day(inferred)??(day('2000-01-01')+
        offset(typeof cycle.seed==='string'?cycle.seed:'ruchang',abo.role,p.length));
    const n=((today-anchor)%p.length+p.length)%p.length;
    let index=0,start=0;
    while(index<p.stages.length-1&&n>=start+p.stages[index].days){start+=p.stages[index].days;index++;}
    const stage=p.stages[index],next=p.stages[(index+1)%p.stages.length];
    return {...base,day:n+1,length:p.length,phase:'special',phaseName:stage.name,phaseDay:n-start+1,
        description:abo.suppressed?'抑制剂生效，周期反应被压低。':stage.description,
        nextPhaseName:p.stages.length>1?next.name:null,
        nextPhaseDate:p.stages.length>1?date(today+start+stage.days-n):null,
        abo:{...abo,intensity:abo.suppressed?'':stage.intensity,daysUntil:index===0?0:p.length-n,
            active:index===0&&!abo.suppressed}};
}
