export const defaults = { enabled:true,advancedMode:false,timeEnabled:true,dateMode:'notice',dateTemplate:'当前剧情日期：{内容}。',calendarEnabled:true,cycleEnabled:true,barEnabled:true,storyCardEnabled:false,remindersEnabled:true,injectEnabled:true,smartEnabled:false,smartProfileId:'',smartModels:{},readMemoryPlugins:false,personaSharing:false,onboardingDone:false,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherPlace:false,weatherCondition:true,weatherTemperature:true,weatherIndoor:true,weatherInject:true,weatherMode:'notice',weatherTemplate:'',anniversaries:{enabled:true,mode:'notice',customInstruction:''} };
export function globalData(context) {
    const root=context.extensionSettings;
    root.ruchang ??= { settings:{}, personas:{} };
    root.ruchang.settings ??= {}; root.ruchang.personas ??= {};
    return root.ruchang;
}
export function settings(context) { const saved=globalData(context).settings; return {...defaults,...saved,anniversaries:{...defaults.anniversaries,...saved.anniversaries}}; }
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
        if(settings(context).advancedMode!==true){delete initial.kind;delete initial.specialProfiles;}
        global.personas[persona]=initial;
    }
    const cycle=shared ? global.personas[persona] : (local.cycle ??= {});
    let changed=false;
    for (const [key,value] of Object.entries({enabled:true,mode:'notice',customInstruction:'',anchorDate:null,length:28,periodLength:5,regularity:'regular',ovulationEnabled:false,phaseNames:{},phaseDescriptions:{},reactions:[],periodNoticeDays:3,pregnancy:{enabled:false,mode:'phase',probability:0.2,conceivedDate:null}})) if (!(key in cycle)) {cycle[key]=value;changed=true;}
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
    const defaults={enabled:false,mode:'notice',customInstruction:'',anchorDate:null,length:28,periodLength:5,regularity:'regular',ovulationEnabled:false,phaseNames:{},phaseDescriptions:{},reactions:[],periodNoticeDays:3,pregnancy:{enabled:false,mode:'phase',probability:0.2,conceivedDate:null}};
    for(const [key,value] of Object.entries(defaults)) if(!(key in cycle))cycle[key]=value;
    if(cycle.pregnancy && typeof cycle.pregnancy==='object' && !Object.hasOwn(cycle.pregnancy,'mode'))cycle.pregnancy.mode=cycle.pregnancy.enabled || cycle.pregnancy.conceivedDate ? 'fixed' : 'phase';
    if(!cycle.seed)cycle.seed=`character:${identity}`;
    return cycle;
}
