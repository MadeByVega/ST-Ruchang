import { evaluatePregnancy, pregnancyChance, pregnancyOpportunityEvent, intimacyEvent, intimacyOf, intimacyBelongs, DEFAULT_LOSS_PROBABILITY } from './cycle.js?v=0.1.51-beta.5';
import { addDays, messagesHashPrefixes, validDate } from './timeline.js?v=0.1.51-beta.5';
import { pregnancyStoryFloorKey } from './pregnancy-story.js?v=0.1.51-beta.5';
import { messageToken, visibleTokens, isManualToken } from './intimacy.js?v=0.1.51-beta.5';
export { detectStoryPregnancy, hasSuspectedStoryPregnancy } from './pregnancy-story.js?v=0.1.51-beta.5';
export { messageToken, intimacyRecords, intimacyDays, recordIntimacy, addManualIntimacy, removeIntimacyDay, isManualToken } from './intimacy.js?v=0.1.51-beta.5';

// A result belongs to the exact visible character message in this chat/persona.
// Results from a day the player added on the calendar (manual:…) stay until that record is deleted.
const token = messageToken;
const seen = (visible, t) => visible.has(t) || isManualToken(t);
// Keep candidate identity separate from the historical message token: two pages
// can have identical text and time but only one produced this new judgement.
const selectedPage = m => {
    const page=m?.swipe_id ?? m?.swipeId;
    if(Number.isSafeInteger(page) && page>=0)return page;
    return Array.isArray(m?.swipes) && m.swipes.length>1 ? null : 0;
};
function noticeMessage(chat,mark,page) {
    if(isManualToken(mark))return {floor:null};
    const matches=(Array.isArray(chat)?chat:[]).flatMap((m,i)=>m && (!m.is_system || m.extra?.bbs_hidden===true) && !m.deleted && !m.extra?.bbs_omit && typeof m.mes==='string'
        && token(m,i)===mark && selectedPage(m)===page && page!==null ? [i] : []);
    return matches.length===1 ? {floor:matches[0]} : null;
}
function newNotice(chat,mark,viewer) {
    const random=globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const matches=(Array.isArray(chat)?chat:[]).flatMap((m,i)=>m && !m.is_system && typeof m.mes==='string' && token(m,i)===mark ? [i] : []);
    const floor=matches.length===1?matches[0]:null;
    return {id:random,read:false,page:floor===null?null:selectedPage(chat[floor]),revealStart:isManualToken(mark)?chat.length:floor,...(typeof viewer==='string'?{viewer}:{})};
}
function referenceOf(record) {
    return record && Number.isInteger(record.refIndex) && record.refIndex >= 0 && validDate(record.refDate)
        ? {index:record.refIndex,date:record.refDate,era:typeof record.refEra==='string'?record.refEra:null} : null;
}
function referenceFields(meta,date) {
    if (!meta || !Number.isInteger(meta.index) || meta.index < 0 || meta.date !== date || !validDate(meta.date)) return {};
    return {refIndex:meta.index,refDate:meta.date,refEra:typeof meta.era==='string'?meta.era:null};
}
export function currentPregnancySnapshot(data, chat, chatId, persona, fallback=null, viewer=undefined) {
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
    let located=null;
    const found=visible ? candidates.find(a=>{
        if(!a.notice?.id)return seen(visible,a.token);
        const match=noticeMessage(chat,a.token,a.notice.page);
        if(match){located=match;return true;}
        return false;
    }) : null;
    const suppressed=(data.pregnancyLegacySuppressed || []).some(a=>a.chat===chatId && a.persona===persona);
    const conceivedDate=manual?.date || found?.date || (suppressed ? null : fallback) || null;
    const identity=manual ? JSON.stringify(['manual',manual.date])
        : found ? JSON.stringify(['attempt',found.token,found.date])
        : conceivedDate ? JSON.stringify(['legacy',conceivedDate]) : null;
    const reference=manual ? referenceOf(manual) : found ? referenceOf(found) : null;
    const notice=found?.notice;
    const source=notice?.read===false && (viewer===undefined || notice.viewer===undefined || notice.viewer===viewer) ? located : null;
    const event=notice && typeof notice.id==='string' ? {
        id:notice.id,date:found.date,manual:isManualToken(found.token),revealStart:notice.revealStart,
        floor:located?.floor ?? null,visible:!!located,
    } : null;
    return {registration,conceivedDate,identity,...(reference?{reference}:{}),
        ...(event?{conceptionEvent:event}:{}),
        ...(source?{notice:{id:notice.id,token:found.token,date:found.date,source:found.src||'story',floor:source.floor,recorded:found.unrecorded!==true}}:{})};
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
// Only the exact, still visible new conception may be acknowledged or undone.
export function changePregnancyNotice(data,chat,chatId,persona,noticeId,action) {
    if(!['read','revoke'].includes(action) || typeof noticeId!=='string')return false;
    const snapshot=currentPregnancySnapshot(data,chat,chatId,persona);
    if(snapshot.notice?.id!==noticeId)return false;
    const attempts=data.pregnancyAttempts || [];
    const index=attempts.findIndex(a=>a && a.chat===chatId && a.persona===persona && a.conceived===true
        && a.notice?.id===noticeId && a.notice.read===false && a.token===snapshot.notice.token);
    if(index<0)return false;
    const attempt=attempts[index];
    if(action==='read')data.pregnancyAttempts=attempts.map((a,i)=>i===index?{...a,notice:{...a.notice,read:true}}:a);
    else {
        data.pregnancyAttempts=attempts.filter((_,i)=>i!==index);
        const mark=`${chatId}:${persona}:${attempt.token}`;
        data.pregnancyBlocked=[...new Set([...(data.pregnancyBlocked||[]),mark])];
    }
    return true;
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
    if(Array.isArray(data.pregnancyRevealLinks))data.pregnancyRevealLinks=data.pregnancyRevealLinks.filter(a=>a.chat!==chatId || a.persona!==persona);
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
const dayGap=(from,to)=>Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/86400000);
/**
 * One intimacy record gets one judgement. The die belongs to this chat, person and story day
 * (the same number the story has always used), so a second record on the same day can only use
 * the higher of the two chances, and swipes, edits or tests never roll again. A record says its
 * own protection when the story was explicit (true/false); otherwise the card's switch applies.
 */
export function judgeIntimacy(data,chat,chatId,persona,cycle,settings,{date,token:mark,protection=null,reference=null,unrecorded=false,source=null,viewer=undefined}={}) {
    if (!settings?.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled || !validDate(date) || typeof mark!=='string' || !mark) return false;
    if ((data.pregnancyBlocked || []).includes(`${chatId}:${persona}:${mark}`)) return false;
    const attempts=data.pregnancyAttempts || [];
    if (attempts.some(a=>a.chat===chatId && a.persona===persona && a.token===mark)) return false;
    if (cycle.pregnancy.story || currentRegistration(data,chatId,persona) || currentConception(data,chat,chatId,persona,cycle.pregnancy.conceivedDate)) return false;
    const explicit=protection===true || protection===false ? protection : null;
    // 同一聊天、同一人、同一天已判过：沿用那次的数（旧记录没存数时按当前 seed 重算，与旧版一致）
    const earlier=attempts.find(a=>a && a.chat===chatId && a.persona===persona && a.date===date && Number.isFinite(a.roll));
    const result=evaluatePregnancy(cycle,{date,id:`${chatId}:${persona}:${date}`,protection:explicit,...(earlier?{roll:earlier.roll}:{})});
    if (!result.eligible) return false;
    // 判定时实际用的值只存几个数和枚举，供“查看判定”回看：概率、当时阶段、措施来自哪里、记录来源。
    // 不存正文、不存模型原文；随机数本身不显示
    const used=pregnancyChance(cycle,date,explicit);
    const facts={...(Number.isFinite(used?.probability)?{p:Math.round(used.probability*10000)/10000}:{}),
        phase:typeof used?.phase==='string'?used.phase:'none',
        prot:explicit===true?'story-yes':explicit===false?'story-no':cycle.pregnancy.protection===true?'switch-on':'switch-off',
        ...(['story','smart','manual'].includes(source)?{src:source}:{})};
    // 补记时剧情今天还是补足的日期：记下那时的楼层，真实日期出现后受孕日跟着一起平移
    // “记录亲密”关着时判过的这次只算怀孕判定，不在月历上显示成亲密记录
    data.pregnancyAttempts=[...attempts,{chat:chatId,persona,token:mark,date,conceived:result.conceived,...(result.conceived?{notice:newNotice(chat,mark,viewer)}:{}),...(Number.isFinite(result.roll)?{roll:result.roll}:{}),...(explicit!==null?{protection:explicit}:{}),...(unrecorded===true?{unrecorded:true}:{}),...facts,...referenceFields(reference,reference?.date)}];
    return true;
}
// A new story message (really appended, not a swipe or regeneration) that shows intimacy.
// options.event is an already recognised event ({protection}); options.dream lets this card's dreams count.
export function considerPregnancy(data, chat, chatId, persona, cycle, settings, date, index, type, options={}) {
    if (!settings.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled || !date) return false;
    if (['swipe','regenerate','continue','append','appendFinal','first_message','impersonate','quiet'].includes(type)) return false;
    const m=chat[index];
    if (!m || m.is_system || typeof m.mes!=='string') return false;
    const k=intimacyOf(cycle.pregnancy);
    const opportunity=pregnancyOpportunityEvent(m.mes,{dream:options?.dream===true,names:options?.names});
    const found=options && Object.hasOwn(options,'event') ? options.event : intimacyEvent(m.mes,k.words,k.builtin,{dream:options?.dream===true});
    if (!found) return false;
    if (!opportunity || options?.names && !intimacyBelongs(opportunity,options.names)) return false;
    // 宿主给了玩家和角色名时，写名字的第三人称要核对是不是他们俩；只写“他们、两人”的不判
    if (options?.names && !intimacyBelongs(found,options.names)) return false;
    return judgeIntimacy(data,chat,chatId,persona,cycle,settings,{date,token:token(m,index),protection:opportunity.protection ?? null,unrecorded:options?.unrecorded===true,source:'story',viewer:options?.viewer});
}

/**
 * 查看判定：近 12 周里每一天的亲密记录和实际生效的判定（取当天实际用过的最高概率）。
 * 只给日期、来源、当时阶段、措施出处、实际概率和“已判定/未判定”，不给怀孕与否、不给随机数，不抽也不写。
 * 旧版判定没存的字段原样留空（legacy），不拿现在的设置倒推。records 是当前看得到的亲密记录（{date,source}）。
 * “记录亲密”关着时判过的那几次（unrecorded）不列出，和月历一致。
 */
export function pregnancyDetails(data,chat,chatId,persona,cycle,settings,date,records=[]) {
    if (!settings?.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled) return {status:'disabled',days:[]};
    if (!validDate(date)) return {status:'no-date',days:[]};
    const recent=d=>validDate(d) && d<=date && dayGap(d,date)<=84;
    const visible=visibleTokens(chat);
    const attempts=(data.pregnancyAttempts||[]).filter(a=>a && a.chat===chatId && a.persona===persona && typeof a.token==='string' && a.unrecorded!==true && (a.notice?.id ? !!noticeMessage(chat,a.token,a.notice.page) : seen(visible,a.token)) && recent(a.date));
    const days=new Map();
    const day=d=>{if(!days.has(d))days.set(d,{date:d,sources:new Set(),attempts:[]});return days.get(d);};
    for (const r of Array.isArray(records)?records:[]) if (recent(r?.date)) day(r.date).sources.add(['story','smart','manual'].includes(r.source)?r.source:'story');
    for (const a of attempts) {const d=day(a.date);d.attempts.push(a);if(['story','smart','manual'].includes(a.src))d.sources.add(a.src);else if(isManualToken(a.token))d.sources.add('manual');}
    const out=[...days.values()].sort((a,b)=>b.date.localeCompare(a.date)).map(d=>{
        if (!d.attempts.length) return {date:d.date,sources:[...d.sources],judged:false};
        const known=d.attempts.filter(a=>Number.isFinite(a.p));
        const best=known.length ? known.reduce((x,y)=>y.p>x.p?y:x) : null;
        return {date:d.date,sources:[...d.sources],judged:true,count:d.attempts.length,
            ...(best?{probability:best.p,phase:typeof best.phase==='string'?best.phase:null,protection:typeof best.prot==='string'?best.prot:null}:{legacy:true})};
    });
    return {status:out.length?'ok':'no-record',days:out};
}

/**
 * 验孕棒（上帝视角）：只读已经判过的结果，不抽、不写、不问，结果不进剧情。
 * options.records 是这个聊天里看得到的亲密记录（{date}），用来区分“没有记录”和“有记录但当时没判”。
 * 结果：怀上了（附剧情里验孕棒能测出的日子）、没怀上（附最近一次）、没判定、没有记录。
 */
export function tryManualPregnancy(data,chat,chatId,persona,cycle,settings,date,reference=null,owner='user',options={}) {
    const {records}=options && typeof options==='object' ? options : {};
    if (!settings.enabled || !settings.cycleEnabled || !cycle?.enabled || !cycle.pregnancy?.enabled) return {eligible:false,conceived:false,reason:'disabled'};
    if (!validDate(date)) return {eligible:false,conceived:false,reason:'no-date'};
    if (cycle.pregnancy.story || currentRegistration(data,chatId,persona)) return {eligible:false,conceived:false,reason:'already-conceived'};
    const conceivedDate=currentConception(data,chat,chatId,persona,cycle.pregnancy.conceivedDate);
    // 剧情日退回受孕之前时，那次还没发生，照下面没怀上的情况看
    if (validDate(conceivedDate) && conceivedDate<=date) {
        const since=dayGap(conceivedDate,date);
        return {eligible:true,conceived:true,reason:'conceived',conceivedDate,testableDate:addDays(conceivedDate,10),clearDate:addDays(conceivedDate,14),line:since<10?null:since<14?'faint':'clear'};
    }
    // 只看剧情今天之前 12 周内的：更早的、或剧情日退回后还“没发生”的都不算
    const recent=d=>validDate(d) && d<=date && dayGap(d,date)<=84;
    const visible=visibleTokens(chat);
    const judged=(data.pregnancyAttempts||[]).filter(a=>a && a.chat===chatId && a.persona===persona && typeof a.token==='string' && (a.notice?.id ? !!noticeMessage(chat,a.token,a.notice.page) : seen(visible,a.token)) && recent(a.date))
        .map(a=>a.date).sort();
    const listed=(Array.isArray(records)?records:[]).map(r=>r?.date).filter(recent).sort();
    const lastJudged=judged.at(-1)||null, lastRecord=[lastJudged,listed.at(-1)].filter(Boolean).sort().at(-1)||null;
    if (lastJudged && lastJudged>=lastRecord) return {eligible:true,conceived:false,reason:'negative',line:'none',lastDate:lastJudged,testableDate:addDays(lastJudged,10)};
    if (lastRecord) return {eligible:true,conceived:false,reason:'unjudged',line:null,lastDate:lastRecord};
    return {eligible:true,conceived:false,reason:'no-record',line:null};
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
export function pregnancyOpportunityOwner(message,names={},options={}) {
    const text=typeof message?.mes==='string'?message.mes:'';
    const opportunity=pregnancyOpportunityEvent(text,{dream:options.dream===true,names});
    if(!opportunity || typeof options.sceneDream==='boolean' && (opportunity.dream===true)!==options.sceneDream)return null;
    const named=(name)=>{
        if(typeof name!=='string' || !name.trim())return false;
        const escaped=name.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
        const target=new RegExp(`(?:${escaped}(?:的体内|体内|的身体里)|(?:射入|进入|注入|留在)${escaped}(?:的体内|体内|的身体里)|${escaped}被[^。！？!?；;\\n]{0,35}(?:射入|内射|注入|贯穿))`);
        return opportunity.evidence.some(sentence=>target.test(sentence));
    };
    if(names.user && names.character && (names.user.includes(names.character)||names.character.includes(names.user)))return 'ambiguous';
    const user=named(names.user),character=named(names.character);
    return user===character ? null : user ? 'user' : 'character';
}
