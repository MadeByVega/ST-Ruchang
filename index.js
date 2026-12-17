import { user_avatar } from '/scripts/personas.js';
import { mountUI } from './ui.js?v=0.1.2';
import { getCycleInfo, buildInjection, evaluatePregnancy } from './cycle.js?v=0.1.2';
import { deriveTimeline, messagesHash, validDate } from './timeline.js?v=0.1.2';
import { settings, globalData, chatData, cycleData } from './storage.js?v=0.1.2';
import { recognize } from './smart.js?v=0.1.2';

const context = () => SillyTavern.getContext();
const hashMessages = c => messagesHash(c.chat);
const chatKey = c => JSON.stringify([c.groupId ?? null,c.characterId ?? null,c.chatId ?? null]);
let view, cachedKey='', cachedTimeline, seenChat=null, seenEvents=new Set();
function state() {
    const c=context(), opts=settings(c);
    if (!c.chatId) return {settings:opts,storyDate:null,events:[],cycle:{},cycleInfo:null,preview:''};
    const data=chatData(c), cycle=cycleData(c,user_avatar), hash=hashMessages(c);
    const smart=(data.smart || []).filter(x=>x.index<=c.chat.length && x.prefix===messagesHash(c.chat.slice(0,x.index)));
    const lastDate=smart.filter(x=>x.storyDate).at(-1);
    const anchor=lastDate && (!data.calibration || lastDate.index>data.calibration.index) ? {date:lastDate.storyDate,index:lastDate.index,prefix:lastDate.prefix} : data.calibration;
    const key=JSON.stringify([chatKey(c),hash,anchor]);
    if (cachedKey!==key) { cachedTimeline=deriveTimeline(c.chat,anchor); cachedKey=key; }
    const result=cachedTimeline;
    const events=[...new Map([...result.events,...smart.flatMap(x=>x.events||[])].map(e=>[e.id,e])).values()].filter(e=>!(data.tombstones||[]).includes(e.id)).map(e=>({...e,...(data.overrides?.[e.id]||{})}));
    events.push(...(data.events||[]));
    const model={settings:opts,storyDate:result.storyDate,events,cycle};
    model.cycleInfo=getCycleInfo(cycle,model.storyDate);
    const dateLine=opts.enabled && opts.injectEnabled && opts.timeEnabled && model.storyDate ? `当前剧情日期：${model.storyDate}。` : '';
    model.preview=[dateLine,buildInjection(model)].filter(Boolean).join('\n');
    return model;
}
function refresh() {
    const c=context(), s=state();
    c.setExtensionPrompt('ruchang',s.settings.enabled ? s.preview || '' : '',1,Math.min(4,c.chat.length),false,0);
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
    updateSettings(patch) { const c=context(), g=globalData(c); g.settings={...g.settings,...patch}; c.saveSettingsDebounced(); refresh(); },
    setStoryDate(date) { const c=requireChat(), data=chatData(c); if (date && !validDate(date)) throw new Error('日期无效'); data.calibration=date ? {date,index:c.chat.length,prefix:hashMessages(c)} : null; c.saveMetadataDebounced(); refresh(); },
    saveEvent(event) { const c=requireChat(), data=chatData(c); if (!validDate(event.date) || !String(event.title||'').trim()) throw new Error('请填写名称和有效日期'); data.events ??=[]; data.overrides ??={}; const id=event.id || `manual-${crypto.randomUUID()}`; const record={...event,id,title:String(event.title).trim(),source:event.source||'manual'}; if (record.source==='auto' || id.startsWith('auto-') || id.startsWith('smart-')) data.overrides[id]=record; else { const i=data.events.findIndex(e=>e.id===id); if(i<0) data.events.push(record); else data.events[i]=record; } c.saveMetadataDebounced(); refresh(); },
    deleteEvent(id) { const c=requireChat(), d=chatData(c); d.events=(d.events||[]).filter(e=>e.id!==id); d.tombstones ??=[]; if (!d.tombstones.includes(id)) d.tombstones.push(id); c.saveMetadataDebounced(); refresh(); },
    updateCycle(patch) { const c=requireChat(), shared=settings(c).personaSharing && user_avatar; Object.assign(cycleData(c,user_avatar),patch); shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced(); refresh(); },
    getConnections() { try { return context().ConnectionManagerRequestService.getSupportedProfiles().map(p=>({id:p.id,name:p.name})); } catch { return []; } },
    async recognizeOnce() { const c=requireChat(), id=chatKey(c), hash=hashMessages(c), index=c.chat.length; const result=await recognize(c,settings(c),c.chat); const now=context(); if (chatKey(now)!==id || hashMessages(now)!==hash) throw new Error('聊天已变化，识别结果未保存'); const d=chatData(now); d.smart ??=[]; d.smart=d.smart.filter(x=>x.prefix!==hash); d.smart.push({...result,index,prefix:hash}); now.saveMetadataDebounced(); refresh(); return result; },
    tryPregnancy() { const c=requireChat(), s=state(); if(!s.storyDate) throw new Error('请先校准剧情日期'); const result=evaluatePregnancy(s.cycle,{date:s.storyDate,id:`${c.chatId}:${s.storyDate}`}); if(result.conceived) { const cycle=cycleData(c,user_avatar); cycle.pregnancy={...cycle.pregnancy,conceivedDate:s.storyDate}; settings(c).personaSharing && user_avatar ? c.saveSettingsDebounced() : c.saveMetadataDebounced(); refresh(); } return result; },
};

function init() {
    const c=context(); globalData(c); view=mountUI(api);
    for(const key of ['CHAT_CHANGED','MESSAGE_SENT','MESSAGE_RECEIVED','MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED','MESSAGE_UPDATED','PERSONA_CHANGED','GENERATION_STARTED']) {
        if(c.eventTypes[key]) c.eventSource.on(c.eventTypes[key],refresh);
    }
    refresh();
}
if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
