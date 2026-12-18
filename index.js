import { user_avatar } from '/scripts/personas.js';
import * as stUser from '/scripts/user.js';
import * as stScript from '/script.js';
import * as stGroup from '/scripts/group-chats.js';
import * as stExtensions from '/scripts/extensions.js';
import * as stOpenAI from '/scripts/openai.js';
import * as uiModule from './ui.js?v=0.1.8';
import { getCycleInfo, buildInjection, previewPregnancy, getPromptView } from './cycle.js?v=0.1.8';
import { deriveTimeline, messagesHash, validDate } from './timeline.js?v=0.1.8';
import { settings, globalData, chatData, cycleData } from './storage.js?v=0.1.8';
import { recognize, CUSTOM_PREFIX } from './smart.js?v=0.1.8';
import { createCustomConnections } from './custom-connections.js?v=0.1.8';
import { currentConception, resetPregnancy, considerPregnancy } from './pregnancy.js?v=0.1.8';
import { getDatePromptView } from './date-prompt.js?v=0.1.8';
import { createUpdateReloadGuard } from './update-reload.js?v=0.1.8';
import { expectedLines, checkAssembled } from './request-check.js?v=0.1.8';
import { createUpdateChecker } from './update-check.js?v=0.1.8';
import { listModels, getSavedProfile } from './models.js?v=0.1.8';

const context = () => SillyTavern.getContext();
const customConnections=createCustomConnections(context,()=>stUser.accountsEnabled && !stUser.currentUser ? null : (stUser.getCurrentUserHandle?.() || stUser.currentUser?.handle || 'default-user'));
const hashMessages = c => messagesHash(c.chat);
const chatKey = c => JSON.stringify([c.groupId ?? null,c.characterId ?? null,c.chatId ?? null]);
let view, cachedKey='', cachedTimeline, seenChat=null, seenEvents=new Set(), observedChat=null, observedCount=0, recognizing=0, reloadGuard, updateChecker, requestCheck=null, requestCheckChat=null, activeRequest=null;
export function onExtensionUpdate() { updateChecker?.invalidate(); reloadGuard?.onUpdate(); }
function state() {
    const c=context(), opts=settings(c);
    if (!c.chatId) return {settings:opts,storyDate:null,storyYear:null,dateSource:'none',dateMode:'auto',events:[],cycle:{},cycleInfo:null,preview:'',requestCheck:null,updateStatus:reloadGuard?.getStatus() ?? null};
    const data=chatData(c), baseCycle=cycleData(c,user_avatar), hash=hashMessages(c);
    const cycle={...baseCycle,pregnancy:{...baseCycle.pregnancy,conceivedDate:currentConception(data,c.chat,chatKey(c),user_avatar,baseCycle.pregnancy?.conceivedDate)}};
    const smart=(data.smart || []).filter(x=>x.index<=c.chat.length && x.prefix===messagesHash(c.chat.slice(0,x.index)));
    const lastDate=smart.filter(x=>x.storyDate).at(-1);
    const cal=data.calibration, validCal=cal && Number.isInteger(cal.index) && cal.index>=0 && cal.index<=c.chat.length && cal.prefix===messagesHash(c.chat.slice(0,cal.index)) && validDate(cal.date) ? cal : null;
    // A pre-0.1.8 calibration becomes a manual lock at its last visible date.
    // Explicit auto mode ignores old calibration while retaining the original data.
    const legacy=!['auto','manual'].includes(data.dateMode) && !!validCal;
    const useSmart=lastDate && (!legacy || !validCal || lastDate.index>validCal.index);
    const anchor=useSmart ? {date:lastDate.storyDate,index:lastDate.index,prefix:lastDate.prefix} : (legacy ? validCal : null);
    const anchorSource=useSmart ? 'smart' : 'manual';
    if(legacy) { const old=deriveTimeline(c.chat,anchor,anchorSource); data.dateMode='manual';data.manualDate=old.storyDate;data.manualSince=c.chat.length;c.saveMetadataDebounced(); }
    const dateMode=data.dateMode==='manual' ? 'manual' : 'auto';
    const lock=dateMode==='manual' ? {date:validDate(data.manualDate)?data.manualDate:null,index:Number.isInteger(data.manualSince)&&data.manualSince>=0?data.manualSince:c.chat.length} : null;
    const key=JSON.stringify([chatKey(c),hash,anchor,anchorSource,lock]);
    if (cachedKey!==key) { cachedTimeline=deriveTimeline(c.chat,anchor,anchorSource,lock); cachedKey=key; }
    const result=cachedTimeline;
    const events=[...new Map([...result.events,...smart.flatMap(x=>x.events||[])].map(e=>[e.id,e])).values()].filter(e=>!(data.tombstones||[]).includes(e.id)).map(e=>({...e,...(data.overrides?.[e.id]||{})}));
    events.push(...(data.events||[]));
    const model={settings:opts,storyDate:result.storyDate,storyYear:result.storyYear,dateSource:result.dateSource,dateMode,events,cycle};
    model.cycleInfo=getCycleInfo(cycle,model.storyDate);
    const dateLine=getDatePromptView(model,opts.dateMode || 'notice').actual;
    model.preview=[dateLine,buildInjection(model)].filter(Boolean).join('\n');
    model.requestCheck=requestCheckChat===chatKey(c) ? requestCheck : null;
    model.updateStatus=reloadGuard?.getStatus() ?? null;
    return model;
}
function refresh() {
    const c=context(), s=state();
    c.setExtensionPrompt('ruchang',s.settings.enabled ? s.preview || '' : '',1,Math.min(1,c.chat.length),false,0);
    const current=new Set(s.events.filter(e=>e.source==='auto').map(e=>e.id));
    if (seenChat===chatKey(c) && c.chatId && s.settings.enabled && s.settings.calendarEnabled && s.settings.remindersEnabled) {
        const added=s.events.filter(e=>e.source==='auto' && !seenEvents.has(e.id));
        if (added.length && globalThis.toastr) toastr.info(`收好了：${added.map(e=>e.title).join('、')}`, '如常', {timeOut:3000,preventDuplicates:true});
    }
    seenChat=chatKey(c); seenEvents=current;
    view?.refresh();
}
function requireChat() { const c=context(); if (!c.chatId) throw new Error('请先打开聊天'); return c; }
const api={
    getState:state,
    reloadUpdated() { reloadGuard?.reloadUpdated(); },
    getPromptView(kind,mode) { const s=state(); return kind==='date' ? getDatePromptView(s,mode) : getPromptView(s,kind,mode); },
    updateSettings(patch) { const c=context(), g=globalData(c); g.settings={...g.settings,...patch}; c.saveSettingsDebounced(); refresh(); },
    setDateMode(mode) { if(!['auto','manual'].includes(mode))throw new Error('日期模式无效');const c=requireChat(), data=chatData(c), before=state();if(before.dateMode===mode)return;if(mode==='manual'){data.manualDate=validDate(before.storyDate)?before.storyDate:null;data.manualSince=c.chat.length;}data.dateMode=mode;c.saveMetadataDebounced();refresh(); },
    setStoryDate(date) { if(!date)return api.setDateMode('auto');if(!validDate(date))throw new Error('日期无效');const c=requireChat(), data=chatData(c);data.dateMode='manual';data.manualDate=date;data.manualSince=c.chat.length;c.saveMetadataDebounced();refresh(); },
    saveEvent(event) { const c=requireChat(), data=chatData(c); if (!validDate(event.date) || !String(event.title||'').trim()) throw new Error('请填写名称和有效日期'); data.events ??=[]; data.overrides ??={}; const id=event.id || `manual-${crypto.randomUUID()}`; const record={...event,id,title:String(event.title).trim(),source:event.source||'manual'}; if (record.source==='auto' || id.startsWith('auto-') || id.startsWith('smart-')) data.overrides[id]=record; else { const i=data.events.findIndex(e=>e.id===id); if(i<0) data.events.push(record); else data.events[i]=record; } c.saveMetadataDebounced(); refresh(); },
    deleteEvent(id) { const c=requireChat(), d=chatData(c); d.events=(d.events||[]).filter(e=>e.id!==id); d.tombstones ??=[]; if (!d.tombstones.includes(id)) d.tombstones.push(id); c.saveMetadataDebounced(); refresh(); },
    updateCycle(patch) { const c=requireChat(), opts=settings(c), shared=opts.personaSharing && user_avatar, target=cycleData(c,user_avatar); if (patch.pregnancy) { const old=state().cycle.pregnancy; if (old?.conceivedDate && patch.pregnancy.conceivedDate===null) { resetPregnancy(chatData(c),c.chat,chatKey(c),user_avatar); c.saveMetadataDebounced(); } patch={...patch,pregnancy:{...patch.pregnancy,conceivedDate:patch.pregnancy.conceivedDate===null ? null : (target.pregnancy?.conceivedDate || null)}}; } if (opts.enabled && opts.cycleEnabled && !Object.hasOwn(patch,'enabled') && ['notice','care'].includes(patch.mode)) patch={...patch,enabled:true}; Object.assign(target,patch); shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced(); refresh(); },
    getConnections() { let profiles=[]; try { profiles=context().ConnectionManagerRequestService.getSupportedProfiles().map(p=>({id:p.id,name:p.name})); } catch { /* 酒馆连接不可用时仍列出独立接口 */ } return [...profiles,...customConnections.list().map(({id,name})=>({id,name}))]; },
    listModels(profileId) { return listModels(context(),String(profileId || ''),customConnections,stOpenAI); },
    listCustomConnections() { return customConnections.list(); },
    saveCustomConnection(data) { const id=customConnections.save(data); refresh(); return id; },
    deleteCustomConnection(id) { customConnections.delete(id); refresh(); },
    async recognizeOnce() { const c=requireChat(), id=chatKey(c), hash=hashMessages(c), index=c.chat.length, opts=settings(c); const custom=opts.smartProfileId?.startsWith(CUSTOM_PREFIX) ? customConnections.resolve(opts.smartProfileId) : null; const saved=opts.smartProfileId && !custom ? getSavedProfile(c,opts.smartProfileId,stOpenAI) : null; recognizing++; try { const result=await recognize(c,opts,c.chat,custom,stOpenAI,saved); const now=context(); if (chatKey(now)!==id || hashMessages(now)!==hash) throw new Error('聊天已变化，识别结果未保存'); const d=chatData(now); d.smart ??=[]; d.smart=d.smart.filter(x=>x.prefix!==hash); d.smart.push({...result,index,prefix:hash}); now.saveMetadataDebounced(); refresh(); return result; } finally { recognizing--; } },
    tryPregnancy() { const s=state(); return previewPregnancy(s.cycle,Math.random,s.storyDate); },
};

function onChatChanged() { const c=context(); observedChat=chatKey(c); observedCount=c.chat.length; requestCheck=null; requestCheckChat=null; activeRequest=null; refresh(); }
function expectedFor(s) { return expectedLines(s,(kind,mode)=>kind==='date' ? getDatePromptView(s,mode) : getPromptView(s,kind,mode)); }
function showRequestCheck() { try { view?.refresh(); } catch { /* 核对结果不能影响生成 */ } }
function onGenerationStarted(type,options,dryRun) {
    refresh();
    if (dryRun || type==='quiet' || options?.quiet_prompt || !['normal','regenerate','swipe','continue','group_chat'].includes(type)) { activeRequest=null; return; }
    try {
        const c=context(), s=state(), event=c.eventTypes.GENERATE_AFTER_DATA;
        requestCheckChat=chatKey(c);
        const ambiguous=!!activeRequest;
        activeRequest=recognizing ? null : {chat:chatKey(c),api:c.mainApi,ambiguous};
        requestCheck=checkAssembled(expectedFor(s),null,c.mainApi,false);
        if (activeRequest && event && typeof c.eventSource.makeLast==='function') c.eventSource.makeLast(event,onGenerationData);
        else activeRequest=null;
    } catch { activeRequest=null; requestCheck={date:'unknown',cycle:'unknown',anniversaries:'unknown'}; }
    showRequestCheck();
}
function onGenerationData(data,dryRun) {
    try {
        const c=context(), active=activeRequest;
        if (!active || dryRun || recognizing || active.chat!==chatKey(c) || active.api!==c.mainApi) return;
        activeRequest=null;
        if (active.ambiguous) return;
        const s=state(); requestCheck=checkAssembled(expectedFor(s),data,c.mainApi,true);
        showRequestCheck();
    } catch { activeRequest=null; requestCheck={date:'unknown',cycle:'unknown',anniversaries:'unknown'}; showRequestCheck(); }
}
function onNewMessage(index,type,fromUser) {
    const c=context(), key=chatKey(c), n=Number(index);
    if (key!==observedChat) { observedChat=key; observedCount=c.chat.length; refresh(); return; }
    const m=c.chat[n];
    if (Number.isInteger(n) && n>=observedCount && n===c.chat.length-1 && m && !!m.is_user===fromUser) {
        const s=state();
        if (considerPregnancy(chatData(c),c.chat,key,user_avatar,s.cycle,s.settings,s.storyDate,n,type)) c.saveMetadataDebounced();
    }
    observedCount=c.chat.length; refresh();
}
function init() {
    const c=context(); globalData(c); observedChat=chatKey(c); observedCount=c.chat.length; view=uiModule.mountUI(api);
    let extensionName=''; try { extensionName=decodeURIComponent(new URL(import.meta.url).pathname.split('/').at(-2) || ''); } catch { /* 不确定扩展目录时不会自动刷新 */ }
    const notifyUpdate=(status,onReload,onLater)=>{
        if(typeof uiModule.notifyUpdate==='function') {try{const pending=uiModule.notifyUpdate(status,onReload,onLater);pending?.catch?.(()=>{if(status==='confirm')onLater?.();});return;}catch{/* 旧版界面退回酒馆提示 */}}
        if(status==='confirm'){if(globalThis.confirm?.('如常已更新，现在刷新可能丢失未保存内容。立即刷新吗？'))onReload?.();else onLater?.();}
        else if(globalThis.toastr?.info) globalThis.toastr.info(status==='available'?'如常有可用更新，可在酒馆扩展管理中更新。':'如常已更新，正在等待当前工作完成。','如常',{timeOut:5000});
    };
    reloadGuard=createUpdateReloadGuard({doc:document,location:globalThis.location,getContext:context,extensionName,
        isGenerating:()=>typeof stScript.isGenerating==='function' ? stScript.isGenerating() : (typeof stScript.is_send_press==='boolean' && typeof stGroup.is_group_generating==='boolean' ? stScript.is_send_press || stGroup.is_group_generating : true),
        isBusy:()=>recognizing>0 ? true : (typeof stScript.isChatSaving==='boolean' ? stScript.isChatSaving : null),
        hasUnsavedWork:()=>typeof view?.hasUnsavedWork==='function' ? view.hasUnsavedWork() : null,
        notify:notifyUpdate,onStatus:status=>{try{view?.updateStatus?.(status);}catch{/* 状态提醒不打断工作 */}}});
    updateChecker=createUpdateChecker({extensionName,getContext:context,isGlobal:()=>{const type=stExtensions.extensionTypes?.[`third-party/${extensionName}`];return type==='global'?true:type==='local'?false:null;},
        getUser:()=>stUser.getCurrentUserHandle?.() || stUser.currentUser?.handle || 'default-user',guard:reloadGuard,notify:notifyUpdate});
    const firstCheck=setTimeout(()=>updateChecker.check(),15000); firstCheck?.unref?.();
    const periodicCheck=setInterval(()=>updateChecker.check(),6*60*60*1000); periodicCheck?.unref?.();
    if (c.eventTypes.CHAT_CHANGED) c.eventSource.on(c.eventTypes.CHAT_CHANGED,onChatChanged);
    if (c.eventTypes.MESSAGE_SENT) c.eventSource.on(c.eventTypes.MESSAGE_SENT,(index)=>onNewMessage(index,'sent',true));
    if (c.eventTypes.MESSAGE_RECEIVED) c.eventSource.on(c.eventTypes.MESSAGE_RECEIVED,(index,type)=>onNewMessage(index,type,false));
    if (c.eventTypes.MESSAGE_DELETED) c.eventSource.on(c.eventTypes.MESSAGE_DELETED,()=>{ const now=context();observedCount=now.chat.length;if(now.chatId){const d=chatData(now);if(d.dateMode==='manual' && Number.isInteger(d.manualSince) && d.manualSince>now.chat.length){d.manualSince=now.chat.length;now.saveMetadataDebounced();}}refresh(); });
    if (c.eventTypes.PERSONA_CHANGED) c.eventSource.on(c.eventTypes.PERSONA_CHANGED,()=>{requestCheck=null;requestCheckChat=null;activeRequest=null;refresh();});
    if (c.eventTypes.GENERATION_STARTED) c.eventSource.on(c.eventTypes.GENERATION_STARTED,onGenerationStarted);
    for(const key of ['GENERATION_ENDED','GENERATION_STOPPED']) if(c.eventTypes[key]) c.eventSource.on(c.eventTypes[key],()=>{activeRequest=null;});
    for(const key of ['MESSAGE_EDITED','MESSAGE_SWIPED','MESSAGE_UPDATED']) {
        if(c.eventTypes[key]) c.eventSource.on(c.eventTypes[key],refresh);
    }
    refresh();
}
if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
