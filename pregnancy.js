import { conceptionWindow, evaluatePregnancy, isPregnancyOpportunity, intimacyOf, DEFAULT_LOSS_PROBABILITY } from './cycle.js?v=0.1.39';
import { addDays, fingerprint, messagesHashPrefixes, validDate } from './timeline.js?v=0.1.39';
import { pregnancyStoryFloorKey } from './pregnancy-story.js?v=0.1.39';
export { detectStoryPregnancy, hasSuspectedStoryPregnancy } from './pregnancy-story.js?v=0.1.39';

// A result belongs to the exact visible character message in this chat/persona.
function token(message,index) { return `${message.is_user?'user':'character'}:${fingerprint(message.send_date || `index:${index}`)}:${fingerprint(message.mes || '')}`; }
function visibleTokens(chat) { return new Set(chat.flatMap((m,i)=>m && !m.is_system && typeof m.mes==='string' ? [token(m,i)] : [])); }
function referenceOf(record) {
    return record && Number.isInteger(record.refIndex) && record.refIndex >= 0 && validDate(record.refDate)
        ? {index:record.refIndex,date:record.refDate,era:typeof record.refEra==='string'?record.refEra:null} : null;
}
function referenceFields(meta,date) {
    if (!meta || !Number.isInteger(meta.index) || meta.index < 0 || meta.date !== date || !validDate(meta.date)) return {};
    return {refIndex:meta.index,refDate:meta.date,refEra:typeof meta.era==='string'?meta.era:null};
}
export function currentPregnancySnapshot(data, chat, chatId, persona, fallback=null) {
    const registration=currentRegistration(data,chatId,persona);
    if(registration) {
        const reference=referenceOf(registration);
        return {registration,conceivedDate:null,identity:registration.ageKind==='approximate'
            ? JSON.stringify(['registration-months',registration.date,registration.months])
            : JSON.stringify(['registration',registration.date,registration.days]),...(reference?{reference}:{})};
    }
    const manual=(data.pregnancyManual || []).find(a=>a.chat===chatId && a.persona===persona && validDate(a.date));
    const candidates=manual ? [] : (data.pregnancyAttempts || []).filter(a=>a.chat===chatId && a.persona===persona && a.conceived);
    const visible=candidates.length ? visibleTokens(chat) : null;
    const found=visible ? candidates.find(a=>visible.has(a.token)) : null;
    const suppressed=(data.pregnancyLegacySuppressed || []).some(a=>a.chat===chatId && a.persona===persona);
    const conceivedDate=manual?.date || found?.date || (suppressed ? null : fallback) || null;
    const identity=manual ? JSON.stringify(['manual',manual.date])
        : found ? JSON.stringify(['attempt',found.token,found.date])
        : conceivedDate ? JSON.stringify(['legacy',conceivedDate]) : null;
    const reference=manual ? referenceOf(manual) : null;
    return {registration,conceivedDate,identity,...(reference?{reference}:{})};
}
export function currentConception(data, chat, chatId, persona, fallback=null) {
    return currentPregnancySnapshot(data,chat,chatId,persona,fallback).conceivedDate;
}
export function currentRegistration(data, chatId, persona) {
    return (data.pregnancyRegistrations || []).find(a=>a.chat===chatId && a.persona===persona
        && validDate(a.date) && ((Number.isSafeInteger(a.days) && a.days>=14)
            || (a.ageKind==='approximate' && Number.isInteger(a.months) && a.months>=1 && a.months<=10))) || null;
}
// Identifies the underlying pregnancy, not merely its date, so a replaced story
// message cannot inherit state from an earlier result on the same day.
export function currentPregnancyIdentity(data,chat,chatId,persona,fallback=null) {
    return currentPregnancySnapshot(data,chat,chatId,persona,fallback).identity;
}
export function resetPregnancy(data, chat, chatId, persona) {
    const marks=[...visibleTokens(chat)].map(t=>`${chatId}:${persona}:${t}`);
    data.pregnancyBlocked=[...new Set([...(data.pregnancyBlocked || []),...marks])];
    const prefixes=messagesHashPrefixes(chat,chat.map((_,i)=>i));
    const floors=chat.flatMap((m,i)=>m && !m.is_system && typeof m.mes==='string' ? [pregnancyStoryFloorKey(chatId,persona,m,i,prefixes.get(i))] : []);
    data.pregnancyStoryBlocked=[...new Set([...(data.pregnancyStoryBlocked || []),...floors])];
    data.pregnancyAttempts=(data.pregnancyAttempts || []).filter(a=>a.chat!==chatId || a.persona!==persona);
    data.pregnancyManual=(data.pregnancyManual || []).filter(a=>a.chat!==chatId || a.persona!==persona);
    data.pregnancyRegistrations=(data.pregnancyRegistrations || []).filter(a=>a.chat!==chatId || a.persona!==persona);
    data.pregnancyLegacySuppressed=(data.pregnancyLegacySuppressed || []).filter(a=>a.chat!==chatId || a.persona!==persona);
    data.pregnancyLegacySuppressed.push({chat:chatId,persona});
}
export function registerPregnancy(data, chat, chatId, persona, date, weeks, days, reference=null) {
    if (!validDate(date)) throw new Error('先设好剧情日期，再登记孕周');
    if (!Number.isSafeInteger(weeks) || weeks<2 || !Number.isInteger(days) || days<0 || days>6)
        throw new Error('孕周至少 2 周，天数填 0 到 6');
    const gestation=weeks*7+days, due=new Date(Date.parse(`${date}T00:00:00Z`)+(280-gestation)*86400000);
    if (!Number.isSafeInteger(gestation) || !Number.isFinite(due.getTime()) || !/^\d{4}-/.test(due.toISOString()))
        throw new Error('这个孕周推不出预产期，请检查剧情日期');
    resetPregnancy(data,chat,chatId,persona);
    data.pregnancyRegistrations.push({chat:chatId,persona,date,days:gestation,...referenceFields(reference,date)});
}
export function registerPregnancyMonths(data,chat,chatId,persona,date,months,reference=null) {
    if(!validDate(date))throw new Error('孕期从剧情今天算起，先设剧情日。');
    if(!Number.isInteger(months) || months<1 || months>10)throw new Error('月数 1 到 10');
    resetPregnancy(data,chat,chatId,persona);
    data.pregnancyRegistrations.push({chat:chatId,persona,date,ageKind:'approximate',months,...referenceFields(reference,date)});
}
export function considerPregnancy(data, chat, chatId, persona, cycle, settings, date, index, type) {
    if (!settings.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled || !date) return false;
    if (['swipe','regenerate','continue','append','appendFinal','first_message','impersonate','quiet'].includes(type)) return false;
    const m=chat[index];
    if (!m || m.is_system || typeof m.mes!=='string' || !(()=>{const k=intimacyOf(cycle.pregnancy);return isPregnancyOpportunity(m.mes,k.words,k.builtin);})()) return false;
    const mark=token(m,index);
    if ((data.pregnancyBlocked || []).includes(`${chatId}:${persona}:${mark}`)) return false;
    const attempts=data.pregnancyAttempts || [];
    if (attempts.some(a=>a.chat===chatId && a.persona===persona && a.token===mark)) return false;
    if (cycle.pregnancy.story || currentRegistration(data,chatId,persona) || currentConception(data,chat,chatId,persona,cycle.pregnancy.conceivedDate)) return false;
    const result=evaluatePregnancy(cycle,{date,id:`${chatId}:${persona}:${date}`});
    if (!result.eligible) return false;
    data.pregnancyAttempts=[...attempts,{chat:chatId,persona,token:mark,date,conceived:result.conceived}];
    return true;
}

// A scene from five days before to one day after the fertile day belongs to this round.
function nearWindow(windowDate,d) {
    if(!validDate(d) || !validDate(windowDate))return false;
    const gap=Math.round((Date.parse(`${windowDate}T00:00:00Z`)-Date.parse(`${d}T00:00:00Z`))/86400000);
    return gap>=-1 && gap<=5;
}
// Visible automatic story rolls for this round. Only used with story dates, so an older round never counts.
function storyJudged(data,chat,chatId,persona,windowDate,messageDates) {
    if(!Array.isArray(messageDates) || !messageDates.length)return false;
    const attempts=(data.pregnancyAttempts||[]).filter(a=>a.chat===chatId && a.persona===persona && nearWindow(windowDate,a.date));
    if(!attempts.length)return false;
    const visible=visibleTokens(chat);
    return attempts.some(a=>visible.has(a.token));
}
// Whether the visible story already shows intimacy this test can rely on. With story dates
// only a scene near the fertile day counts, so a scene from an earlier round never makes every
// later test positive.
function storyIntimacy(data,chat,chatId,persona,windowDate,messageDates,kind={builtin:true,words:[]}) {
    const dated=Array.isArray(messageDates) && messageDates.length>0;
    const near=d=>nearWindow(windowDate,d);
    const attempts=(data.pregnancyAttempts||[]).filter(a=>a.chat===chatId && a.persona===persona && (!dated || near(a.date)));
    if(attempts.length){const visible=visibleTokens(chat);if(attempts.some(a=>visible.has(a.token)))return true;}
    return (chat||[]).some((m,i)=>m && !m.is_system && typeof m.mes==='string' && (!dated || near(messageDates[i])) && isPregnancyOpportunity(m.mes,kind.words,kind.builtin));
}
// A pregnancy test looks back to the latest fertile day (see conceptionWindow) and
// reads it from ten days later. Without recognised intimacy it first asks the player
// (intimacy true/false); "not yet" is always one line. A positive result is saved with
// that day as conception only when commit is true, scoped to this chat and persona.
export function tryManualPregnancy(data,chat,chatId,persona,cycle,settings,date,reference=null,owner='user',options={}) {
    const {intimacy,commit=true,expect,messageDates}=options && typeof options==='object' ? options : {};
    if (!settings.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled) return {eligible:false,conceived:false,reason:'disabled'};
    if (!validDate(date)) return {eligible:false,conceived:false,reason:'no-date'};
    if (cycle.pregnancy.story || currentRegistration(data,chatId,persona) || currentConception(data,chat,chatId,persona,cycle.pregnancy.conceivedDate)) return {eligible:false,conceived:false,reason:'already-conceived'};
    const window=conceptionWindow(cycle,date,owner);
    if (!window || !validDate(window.date)) return {eligible:false,conceived:false,reason:'no-date'};
    const since=Math.round((Date.parse(`${date}T00:00:00Z`)-Date.parse(`${window.date}T00:00:00Z`))/86400000);
    if (since<10) return {eligible:false,conceived:false,reason:'too-early',windowDate:window.date,testableDate:addDays(window.date,10)};
    if (intimacy===false) return {eligible:true,conceived:false,reason:'no-intimacy',line:'none',windowDate:window.date,conceivedDate:null};
    // The story already rolled for a scene in this window (and it did not take): the test reads that same result, never a second roll
    if (storyJudged(data,chat,chatId,persona,window.date,messageDates)) return {eligible:true,conceived:false,reason:'story-judged',line:'none',windowDate:window.date,conceivedDate:null};
    if (intimacy!==true && !storyIntimacy(data,chat,chatId,persona,window.date,messageDates,intimacyOf(cycle.pregnancy))) return {eligible:false,conceived:false,reason:'ask-intimacy',windowDate:window.date};
    // A fertile day more than 12 weeks back (long ABO or custom rounds) is not a recent chance: one line, nothing saved
    if (since>84) return {eligible:true,conceived:false,reason:'no-recent',line:'none',windowDate:window.date,conceivedDate:null};
    const result=evaluatePregnancy(cycle,{date:window.date,id:`${chatId}:${persona}:${window.date}`});
    if (!result.eligible) return result;
    // Keeping a previewed result only saves that same result: if the cycle changed in between, show the new one instead
    const changed=commit && typeof expect==='string' && (!result.conceived || window.date!==expect);
    const save=result.conceived && commit && !changed;
    if (save) data.pregnancyManual=[...(data.pregnancyManual||[]),{chat:chatId,persona,date:window.date,testDate:date,...referenceFields(reference,date)}];
    return {...result,line:!result.conceived?'none':since<14?'faint':'clear',windowDate:window.date,conceivedDate:result.conceived?window.date:null,saved:save,...(changed?{changed:true}:{})};
}

// Only a clear named recipient can override the single-profile legacy behavior.
// 孕期意外：打开后每一胎只判一次；抽中就在孕 6 到 12 周之间定一个日子，剧情到那天才发生。
// info.pregnancy 是当天的精确孕龄；没有精确孕龄（只按月登记）或已过 12 周时不安排。
function unit(...parts) {
    let hash=2166136261;
    for (const ch of JSON.stringify(parts)) {hash^=ch.codePointAt(0);hash=Math.imul(hash,16777619)>>>0;}
    return hash/4294967296;
}
export function pregnancyLossPlan(cycle,info,identity,date) {
    const loss=cycle?.pregnancy?.loss,p=info?.pregnancy;
    if (loss?.enabled!==true || !identity || !validDate(date) || p?.ageKind!=='exact' || !Number.isInteger(p.weeks) || !Number.isInteger(p.days)) return null;
    const chance=typeof loss.probability==='number' && Number.isFinite(loss.probability) ? Math.min(1,Math.max(0,loss.probability)) : DEFAULT_LOSS_PROBABILITY;
    const seed=typeof cycle.seed==='string' ? cycle.seed : 'ruchang';
    if (!(unit(seed,'loss',identity)<chance)) return null;
    const gestation=p.weeks*7+p.days,day=42+Math.floor(unit(seed,'loss-day',identity)*42);
    const lossDate=addDays(date,day-gestation);
    // 登记时已超过 12 周：这一胎不再安排（已过那天才打开开关的情况由宿主按“是否预告过”处理）
    if (gestation>=84 && day<=gestation) return null;
    return validDate(lossDate) ? {date:lossDate,identity} : null;
}
const lossKey=(chatId,persona,identity)=>`${chatId}:${persona}:${identity}`;
export function lossDismissed(data,chatId,persona,identity) { return (data.pregnancyLossDismissed||[]).includes(lossKey(chatId,persona,identity)); }
// 预告过的意外：存下日子，返回那天（没预告过返回 null）
export function lossAnnounced(data,chatId,persona,identity) {
    const key=lossKey(chatId,persona,identity);
    const hit=(data.pregnancyLossAnnounced||[]).find(x=>x && typeof x==='object' && x.key===key && validDate(x.date));
    return hit ? hit.date : null;
}
export function announceLoss(data,chatId,persona,identity,date) {
    const key=lossKey(chatId,persona,identity);
    if(!validDate(date))return;
    data.pregnancyLossAnnounced=[...(data.pregnancyLossAnnounced||[]).filter(x=>!x || typeof x!=='object' || x.key!==key),{key,date}];
}
export function dismissLoss(data,chatId,persona,identity) {
    const key=lossKey(chatId,persona,identity);
    if(!(data.pregnancyLossDismissed||[]).includes(key))data.pregnancyLossDismissed=[...(data.pregnancyLossDismissed||[]),key];
}
// Only a clear named recipient can override the single-profile legacy behavior.
// Mentioning two participants does not identify who could become pregnant.
export function pregnancyOpportunityOwner(message,names={}) {
    const text=typeof message?.mes==='string'?message.mes:'';
    const named=(name)=>{
        if(typeof name!=='string' || !name.trim())return false;
        const escaped=name.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const target=new RegExp(`(?:${escaped}(?:的体内|体内|的身体里)|(?:射入|进入|注入|留在)${escaped}(?:的体内|体内|的身体里)|${escaped}被[^。！？!?；;\\n]{0,35}(?:射入|内射|注入|贯穿))`);
        return text.split(/[。！？!?；;\n]/).some(sentence=>isPregnancyOpportunity(sentence) && target.test(sentence));
    };
    if(names.user && names.character && (names.user.includes(names.character)||names.character.includes(names.user)))return 'ambiguous';
    const user=named(names.user),character=named(names.character);
    return user===character ? null : user ? 'user' : 'character';
}
