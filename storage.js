export { parseAboCard } from './abo-card.js?v=0.1.50-beta.2';
export { detectAboStory, detectProfileScent, extractAboTableSchema } from './abo-story.js?v=0.1.50-beta.2';
export const defaults = { enabled:true,advancedMode:false,timeEnabled:true,dateMode:'notice',dateTemplate:'当前剧情日期：{内容}。',calendarEnabled:true,cycleEnabled:true,barEnabled:true,storyCardEnabled:false,remindersEnabled:true,injectEnabled:true,smartEnabled:false,smartAutoEnabled:false,smartProfileId:'',smartModels:{},readMemoryPlugins:false,personaSharing:false,onboardingDone:false,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherPlace:false,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,weatherInject:true,weatherMode:'notice',weatherTemplate:'',intimacyRecord:true,cardBirthday:true,personaBirthday:true,anniversaries:{enabled:true,mode:'notice',customInstruction:'',includeBirthdays:false} };
export function globalData(context) {
    const root=context.extensionSettings;
    root.ruchang ??= { settings:{}, personas:{} };
    root.ruchang.settings ??= {}; root.ruchang.personas ??= {};
    return root.ruchang;
}
export function settings(context) { const saved=globalData(context).settings; return {...defaults,...saved,weatherRegion:true,weatherPlace:false,weatherAuto:true,anniversaries:{...defaults.anniversaries,...saved.anniversaries}}; }
export function chatData(context) {
    const meta=context.chatMetadata;
    meta.ruchang ??= { calibration:null, cycle:{}, events:[], overrides:{}, tombstones:[] };
    return meta.ruchang;
}
export function cycleData(context, persona) {
    const global=globalData(context), local=chatData(context), shared=settings(context).personaSharing && persona;
    if (shared && global.personas[persona]==null) {
        const initial=structuredClone(local.cycle || {});
        if(initial.pregnancy && typeof initial.pregnancy==='object')initial.pregnancy.conceivedDate=null;
        // A new shared record has not received any scheme yet; a bound scheme is applied to it afresh.
        delete initial.schemeSync;delete initial.pregnancyOffPending;
        const opts=settings(context);
        if(opts.advancedMode!==true && opts.aboMode!==true){delete initial.kind;delete initial.specialProfiles;delete initial.abo;}
        else if(initial.abo && typeof initial.abo==='object') {const {mark,suppressant,manual,inferredAnchorDate,autoRules,storyPhase,roleManual,...preferences}=initial.abo;initial.abo=preferences;}
        global.personas[persona]=initial;
    }
    const cycle=shared ? global.personas[persona] : (local.cycle ??= {});
    let changed=false;
    for (const [key,value] of Object.entries({enabled:true,mode:'notice',customInstruction:'',anchorDate:null,length:28,periodLength:5,regularity:'regular',variationDays:3,phaseNames:{},phaseDescriptions:{},reactions:[],periodNoticeDays:3,pregnancy:{enabled:false,mode:'phase',probability:0.2,conceivedDate:null}})) if (!(key in cycle)) {cycle[key]=value;changed=true;}
    if(cycle.pregnancy && typeof cycle.pregnancy==='object' && !Object.hasOwn(cycle.pregnancy,'mode')) {cycle.pregnancy.mode=cycle.pregnancy.enabled || cycle.pregnancy.conceivedDate ? 'fixed' : 'phase';changed=true;}
    if (!cycle.seed) { cycle.seed=globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;changed=true; }
    if(changed) shared ? context.saveSettingsDebounced() : context.saveMetadataDebounced();
    return cycle;
}

// Character facts live only in this chat and under the card's stable avatar identity.
// Reading an unopened profile must not create or persist a record.
export function characterProfileData(context, identity, create=false) {
    const local=chatData(context);
    if (!identity) return null;
    let record=Object.hasOwn(local.characterCycleProfiles || {},identity) ? local.characterCycleProfiles[identity] : null;
    if (!record && create) {
        local.characterCycleProfiles ??= Object.create(null);
        record={cycle:{}};
        Object.defineProperty(local.characterCycleProfiles,identity,{value:record,writable:true,enumerable:true,configurable:true});
    }
    return record || null;
}
export function characterCycleData(context, identity, create=false) {
    const record=characterProfileData(context,identity,create);
    const cycle=create ? (record.cycle ??= {}) : structuredClone(record?.cycle || {});
    const defaults={enabled:false,mode:'notice',customInstruction:'',anchorDate:null,length:28,periodLength:5,regularity:'regular',variationDays:3,phaseNames:{},phaseDescriptions:{},reactions:[],periodNoticeDays:3,pregnancy:{enabled:false,mode:'phase',probability:0.2,conceivedDate:null}};
    for(const [key,value] of Object.entries(defaults)) if(!(key in cycle))cycle[key]=value;
    if(cycle.pregnancy && typeof cycle.pregnancy==='object' && !Object.hasOwn(cycle.pregnancy,'mode'))cycle.pregnancy.mode=cycle.pregnancy.enabled || cycle.pregnancy.conceivedDate ? 'fixed' : 'phase';
    if(!cycle.seed)cycle.seed=`character:${identity}`;
    return cycle;
}

// Manual story facts are local to this chat and the selected profile. Presence
// matters: null and the empty string are deliberate overrides, not auto mode.
export function readAboManual(data,persona) {
    return (data.aboManual || []).find(entry=>entry.persona===persona)?.values || {};
}
export function writeAboManual(data,persona,patch) {
    const values={...readAboManual(data,persona)};
    for(const [key,value] of Object.entries(patch)) {
        if(value==='auto')delete values[key];else values[key]=value;
    }
    data.aboManual=(data.aboManual||[]).filter(entry=>entry.persona!==persona);
    if(Object.keys(values).length)data.aboManual.push({persona,values});
}

const ABO_ROLES=['alpha','omega','beta'];
// Returns a new preference object and the independent per-chat fact patch.
export function mergeAboPatch(existing,patch,validDate) {
    if(!patch || typeof patch!=='object' || Array.isArray(patch))throw new Error('ABO 设置无效');
    const current=existing && typeof existing==='object' && !Array.isArray(existing) ? existing : {};
    const {mark:ignoredMark,suppressant:ignoredSuppression,manual:ignoredManual,inferredAnchorDate:ignoredInference,autoRules:ignoredRules,storyPhase:ignoredPhase,roleManual:ignoredRoleManual,...next}=current;
    const manual={};
    if(Object.hasOwn(patch,'role')) {if(patch.role==='auto')delete next.role;else if(ABO_ROLES.includes(patch.role))next.role=patch.role;else throw new Error('ABO 身份无效');}
    if(Object.hasOwn(patch,'scent')) {
        if(patch.scent==='auto')delete next.scent;
        else if(typeof patch.scent==='string')next.scent=patch.scent;
        else throw new Error('信息素气味无效');
    }
    if(Object.hasOwn(patch,'withPeriod')) {if(typeof patch.withPeriod!=='boolean')throw new Error('周期叠加设置无效');next.withPeriod=patch.withPeriod;}
    if(Object.hasOwn(patch,'mark')) {if(!['auto','none','temporary','permanent'].includes(patch.mark))throw new Error('标记状态无效');manual.mark=patch.mark;}
    if(Object.hasOwn(patch,'suppressant')) {
        const value=patch.suppressant;
        if(value!=='auto' && value!==null && (!value || typeof value!=='object' || !validDate(value.date) || !Number.isSafeInteger(value.days) || value.days<=0))throw new Error('抑制剂日期或天数无效');
        manual.suppressant=value && typeof value==='object' ? {date:value.date,days:value.days} : value;
    }
    if(Object.hasOwn(patch,'profiles')) {
        if(!patch.profiles || typeof patch.profiles!=='object' || Array.isArray(patch.profiles))throw new Error('ABO 周期资料无效');
        const profiles={...(current.profiles||{})};
        for(const [role,profile] of Object.entries(patch.profiles)) {
            if(!ABO_ROLES.includes(role) || !profile || typeof profile!=='object' || Array.isArray(profile))throw new Error('ABO 周期资料无效');
            const partial={};
            if(Object.hasOwn(profile,'anchorDate')) {if(profile.anchorDate!==null && !validDate(profile.anchorDate))throw new Error('周期起始日无效');partial.anchorDate=profile.anchorDate;}
            if(Object.hasOwn(profile,'length')) {if(!Number.isSafeInteger(profile.length) || profile.length<0)throw new Error('周期天数无效');partial.length=profile.length;}
            const resetStages=profile.stages==='auto';
            if(Object.hasOwn(profile,'stages') && !resetStages) {
                if(!Array.isArray(profile.stages) || profile.stages.length>12)throw new Error('周期阶段无效');
                partial.stages=profile.stages.map(stage=>{
                    if(!stage || typeof stage!=='object' || !Number.isSafeInteger(stage.days) || stage.days<1 || stage.days>365
                        || (stage.name!==undefined && typeof stage.name!=='string') || (stage.description!==undefined && typeof stage.description!=='string')
                        || (stage.intensity!==undefined && typeof stage.intensity!=='string'))throw new Error('周期阶段无效');
                    return {name:stage.name||'',days:stage.days,description:stage.description||'',intensity:stage.intensity||''};
                });
            }
            profiles[role]={...(profiles[role]||{}),...partial};
            if(resetStages){delete profiles[role].stages;delete profiles[role].length;}
        }
        next.profiles=profiles;
    }
    return {preferences:next,manual};
}
