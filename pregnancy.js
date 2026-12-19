import { evaluatePregnancy, isPregnancyOpportunity } from './cycle.js?v=0.1.12';
import { fingerprint, validDate } from './timeline.js?v=0.1.12';

// A result belongs to the exact visible character message in this chat/persona.
function token(message,index) { return `${message.is_user?'user':'character'}:${fingerprint(message.send_date || `index:${index}`)}:${fingerprint(message.mes || '')}`; }
function visibleTokens(chat) { return new Set(chat.flatMap((m,i)=>m && !m.is_system && typeof m.mes==='string' ? [token(m,i)] : [])); }
export function currentConception(data, chat, chatId, persona, fallback=null) {
    const manual=(data.pregnancyManual || []).find(a=>a.chat===chatId && a.persona===persona && validDate(a.date));
    if(manual)return manual.date;
    const visible=visibleTokens(chat);
    const found=(data.pregnancyAttempts || []).find(a=>a.chat===chatId && a.persona===persona && a.conceived && visible.has(a.token));
    return found?.date || fallback || null;
}
export function resetPregnancy(data, chat, chatId, persona) {
    const marks=[...visibleTokens(chat)].map(t=>`${chatId}:${persona}:${t}`);
    data.pregnancyBlocked=[...new Set([...(data.pregnancyBlocked || []),...marks])];
    data.pregnancyAttempts=(data.pregnancyAttempts || []).filter(a=>a.chat!==chatId || a.persona!==persona);
    data.pregnancyManual=(data.pregnancyManual || []).filter(a=>a.chat!==chatId || a.persona!==persona);
}
export function considerPregnancy(data, chat, chatId, persona, cycle, settings, date, index, type) {
    if (!settings.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled || !date) return false;
    if (['swipe','regenerate','continue','append','appendFinal','first_message','impersonate','quiet'].includes(type)) return false;
    const m=chat[index];
    if (!m || m.is_system || typeof m.mes!=='string' || !isPregnancyOpportunity(m.mes)) return false;
    const mark=token(m,index);
    if ((data.pregnancyBlocked || []).includes(`${chatId}:${persona}:${mark}`)) return false;
    const attempts=data.pregnancyAttempts || [];
    if (attempts.some(a=>a.chat===chatId && a.persona===persona && a.token===mark)) return false;
    if (currentConception(data,chat,chatId,persona,cycle.pregnancy.conceivedDate)) return false;
    const result=evaluatePregnancy(cycle,{date,id:`${chatId}:${persona}:${date}`});
    if (!result.eligible) return false;
    data.pregnancyAttempts=[...attempts,{chat:chatId,persona,token:mark,date,conceived:result.conceived}];
    return true;
}

// An explicit player attempt persists only a success, scoped to this chat and persona.
export function tryManualPregnancy(data,chat,chatId,persona,cycle,settings,date) {
    if (!settings.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled) return {eligible:false,conceived:false,reason:'disabled'};
    if (!validDate(date)) return {eligible:false,conceived:false,reason:'no-date'};
    if (currentConception(data,chat,chatId,persona,cycle.pregnancy.conceivedDate)) return {eligible:false,conceived:false,reason:'already-conceived'};
    const result=evaluatePregnancy(cycle,{date,id:`${chatId}:${persona}:${date}`});
    if(result.conceived) data.pregnancyManual=[...(data.pregnancyManual||[]),{chat:chatId,persona,date}];
    return result;
}
