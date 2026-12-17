export const defaults = { enabled:true,timeEnabled:true,dateMode:'notice',dateTemplate:'当前剧情日期：{内容}。',calendarEnabled:true,cycleEnabled:true,barEnabled:true,remindersEnabled:true,injectEnabled:true,smartEnabled:false,smartProfileId:'',personaSharing:false,onboardingDone:false,anniversaries:{enabled:true,mode:'notice',customInstruction:''} };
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
    if (shared) global.personas[persona] ??= structuredClone(local.cycle || {});
    const cycle=shared ? global.personas[persona] : (local.cycle ??= {});
    for (const [key,value] of Object.entries({enabled:true,mode:'notice',customInstruction:'',anchorDate:null,length:28,periodLength:5,regularity:'regular',ovulationEnabled:false,phaseNames:{},phaseDescriptions:{},reactions:[],pregnancy:{enabled:false,probability:0.2,conceivedDate:null}})) if (!(key in cycle)) cycle[key]=value;
    if (!cycle.seed) { cycle.seed=globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`; shared ? context.saveSettingsDebounced() : context.saveMetadataDebounced(); }
    return cycle;
}
