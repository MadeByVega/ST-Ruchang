import { user_avatar } from '/scripts/personas.js';
import * as stUser from '/scripts/user.js';
import * as stScript from '/script.js';
import * as stGroup from '/scripts/group-chats.js';
import * as stExtensions from '/scripts/extensions.js';
import * as stOpenAI from '/scripts/openai.js';
import * as uiModule from './ui.js?v=0.1.41-beta.9';
import { getCycleInfo, projectAutomaticCycleDate, buildInjection, getPromptView, lactationTiming, cycleModeOf, effectiveCycleKind, intimacyEvent, intimacyOf, intimacyBelongs, smartIntimacyBelongs, cardBirthday } from './cycle.js?v=0.1.41-beta.9';
import { addDays, deriveTimeline, deriveTimelineWithMessageDates, openingTimeConstraint, fingerprint, messagesHash, messagesHashPrefixes, validDate } from './timeline.js?v=0.1.41-beta.9';
import { defaults, settings as storedSettings, globalData, chatData, cycleData, characterProfileData, characterCycleData, readAboManual, writeAboManual, mergeAboPatch, detectAboStory, extractAboTableSchema, parseAboCard } from './storage.js?v=0.1.41-beta.9';
import * as smartModule from './smart.js?v=0.1.41-beta.9';
import { createCustomConnections } from './custom-connections.js?v=0.1.41-beta.9';
import { currentPregnancySnapshot, currentPregnancyIdentity, detectStoryPregnancy, hasSuspectedStoryPregnancy, resetPregnancy, registerPregnancy, registerPregnancyMonths, considerPregnancy, judgeIntimacy, tryManualPregnancy, pregnancyDetails, pregnancyOpportunityOwner, pregnancyLossPlan, lossDismissed, dismissLoss, lossAnnounced, announceLoss, messageToken, intimacyRecords, intimacyDays, recordIntimacy, addManualIntimacy, removeIntimacyDay, isManualToken } from './pregnancy.js?v=0.1.41-beta.9';
import { getDatePromptView } from './date-prompt.js?v=0.1.41-beta.9';
import { createUpdateReloadGuard } from './update-reload.js?v=0.1.41-beta.9';
import { expectedLines, checkAssembled } from './request-check.js?v=0.1.41-beta.9';
import { createUpdateChecker } from './update-check.js?v=0.1.41-beta.9';
import { listModels, getSavedProfile } from './models.js?v=0.1.41-beta.9';
import { deriveWeatherEngine, getWeatherPromptView, principalWeatherNames, worldClimateHints, weatherRegionId, cardResidenceRegion } from './weather-context.js?v=0.1.41-beta.9';
import { readMemoryScene } from './memory-source.js?v=0.1.41-beta.9';
import { cycleSchemeSnapshot, applyCycleSchemeSnapshot, schemeModeOf, firstStartDayOf, firstStartDate } from './cycle-schemes.js?v=0.1.41-beta.9';

const {recognize,testSmartConnection,buildSmartStatusRows,smartFailureKind,CUSTOM_PREFIX}=smartModule;
const context = () => SillyTavern.getContext();
const customConnections=createCustomConnections(context,()=>stUser.accountsEnabled && !stUser.currentUser ? null : (stUser.getCurrentUserHandle?.() || stUser.currentUser?.handle || 'default-user'));
const hashMessages = c => messagesHash(c.chat);
const hashRolesOf = messages => fingerprint(messages.map(m=>m?.extra?.bbs_omit?'x':m?.is_user?'1':'0').join(''));
const hashRoles = c => hashRolesOf(c.chat);
const chatKey = c => JSON.stringify([c.groupId ?? null,c.characterId ?? null,c.chatId ?? null]);
// Avatar is the stable card identity; array indices can change when cards are reordered.
const characterIdentity = c => {const card=c.characters?.[c.characterId];return c.chatId && c.groupId==null && typeof card?.avatar==='string' && card.avatar.trim() ? card.avatar : null;};
// Local date completion seed: stable chat id plus card avatar or group id, never
// the card's array index, refresh time, latest message, or full chat content.
const storyFillSeed = c => fingerprint(JSON.stringify([c.chatId ?? null,c.groupId != null ? ['group',c.groupId] : ['card',characterIdentity(c)]]));
// Scheme bindings: one canonical default, optional card-specific scheme by stable avatar.
// Legacy per-persona defaults remain readable until the player explicitly sets the canonical default.
const personaKey = () => typeof user_avatar==='string' ? user_avatar : '';
const validScheme = x => !!x && typeof x.id==='string' && typeof x.name==='string' && !!x.snapshot && typeof x.snapshot==='object';
const cycleVariationDays=value=>typeof value==='number'&&Number.isFinite(value)?Math.max(1,Math.min(10,Math.round(value))):3;
function allSchemes(c) {const list=globalData(c).cycleSchemes;return Array.isArray(list)?list.filter(validScheme):[];}
function schemeBindings(c) {
    const root=globalData(c),b=root.cycleBindings;
    if(!b || typeof b!=='object' || Array.isArray(b))return {defaults:{},cards:{}};
    const map=v=>v && typeof v==='object' && !Array.isArray(v) ? v : {};
    return {defaults:map(b.defaults),cards:map(b.cards)};
}
function writeBindings(c,mutate) {
    const root=globalData(c),b=schemeBindings(c),next={defaults:{...b.defaults},cards:{...b.cards}};
    mutate(next);root.cycleBindings=next;c.saveSettingsDebounced();
}
function cycleBinding(c) {
    return bindingFor(c);
}
const ANY_PERSONA='*';
function fallbackDefault(defaults,find,persona) {
    // Presence is authoritative: a null/missing canonical id means “no default”
    // and must not revive an older per-persona binding.
    if(Object.hasOwn(defaults,ANY_PERSONA))return find(defaults[ANY_PERSONA]);
    if(Object.hasOwn(defaults,persona)) {const hit=find(defaults[persona]);if(hit)return hit;}
    const counts=new Map();
    for(const [k,v] of Object.entries(defaults))if(k!==ANY_PERSONA && find(v))counts.set(v,(counts.get(v)||0)+1);
    let best=null,n=0;
    for(const [v,k] of counts)if(k>n){best=v;n=k;}
    return best ? find(best) : null;
}
function bindingFor(c) {
    const list=allSchemes(c),b=schemeBindings(c),avatar=characterIdentity(c),persona=personaKey();
    const find=id=>typeof id==='string' ? list.find(x=>x.id===id) || null : null;
    const defaultScheme=fallbackDefault(b.defaults,find,persona);
    const cardScheme=avatar && Object.hasOwn(b.cards,avatar) ? find(b.cards[avatar]) : null;
    const scheme=cardScheme || defaultScheme;
    return {source:cardScheme?'card':defaultScheme?'default':'none',scheme,defaultScheme,cardScheme,avatar};
}
// A bound scheme with a mode decides the cycle mode for this chat; otherwise the global setting stays.
function withCycleMode(opts,mode) {
    if(mode==='abo')return {...opts,aboMode:true,advancedMode:false};
    if(mode==='advanced')return {...opts,advancedMode:true,aboMode:false};
    if(mode==='legacy'){const {aboMode:ignored,...rest}=opts;return {...rest,advancedMode:true};}
    if(mode==='regular')return {...opts,advancedMode:false,aboMode:false};
    return opts;
}
function settings(c) {
    const opts=storedSettings(c),scheme=cycleBinding(c).scheme;
    return scheme ? withCycleMode(opts,schemeModeOf(scheme.snapshot)) : opts;
}
// Card-specific schemes keep their own progress in each chat even when persona sharing is on.
const playerShared = c => !!(storedSettings(c).personaSharing && user_avatar && cycleBinding(c).source!=='card');
let cycleOwner='user',cycleOwnerScope='';
function selectedOwner(c) {
    const scope=JSON.stringify([chatKey(c),user_avatar ?? null,characterIdentity(c)]);
    if(scope!==cycleOwnerScope){cycleOwnerScope=scope;cycleOwner='user';}
    if(cycleOwner==='character' && (cycleModeOf(settings(c))==='regular' || !characterIdentity(c)))cycleOwner='user';
    return cycleOwner;
}
function ownerAccess(c,create=false,owner=selectedOwner(c)) {
    if(owner==='user') {const shared=playerShared(c);return {data:chatData(c),target:cycleData(c,shared?user_avatar:null),persona:user_avatar,shared};}
    const id=cycleModeOf(settings(c))!=='regular' ? characterIdentity(c) : null;if(!id)throw new Error('当前聊天没有可用的角色档案');
    const target=characterCycleData(c,id,create),data=characterProfileData(c,id,false) || {cycle:target};
    return {data,target,persona:'character',shared:false};
}

// Character facts use the stable card identity. Player records historically used chatKey, whose card
// index changes when cards are reordered; inside this chat's metadata resolve one consistent key:
// exact historic key, then the stable avatar key, then a single historic key of the same single chat
// that differs only by card index. Ambiguous historic keys are not guessed; no record is migrated.
const PLAYER_PREGNANCY_FIELDS=['pregnancyRegistrations','pregnancyManual','pregnancyAttempts','pregnancyLegacySuppressed','lactationStates','lactationPreferences','intimacyRecords'];
const movedCardKey=(key,c)=>{try{const v=JSON.parse(key);return Array.isArray(v) && v.length===3 && v[0]===null && v[2]===c.chatId
    && (Number.isSafeInteger(v[1]) && v[1]>=0 || typeof v[1]==='string' && /^\d+$/.test(v[1]));}catch{return false;}};
function playerProfileKey(data,c,persona=user_avatar) {
    const legacy=chatKey(c),avatar=characterIdentity(c);
    if(!avatar)return legacy;
    const stable=JSON.stringify(['user',c.chatId,avatar]),keys=new Set();
    for(const field of PLAYER_PREGNANCY_FIELDS)for(const x of Array.isArray(data[field])?data[field]:[])
        if(x && typeof x.chat==='string' && x.persona===persona)keys.add(x.chat);
    for(const mark of Array.isArray(data.pregnancyBlocked)?data.pregnancyBlocked:[]) {
        const m=typeof mark==='string' && /^(\[null,(?:\d+|"\d+"),"(?:[^"\\]|\\.)*"\]):/.exec(mark);
        if(m && mark.startsWith(`${m[1]}:${persona}:`))keys.add(m[1]);
    }
    for(const floor of Array.isArray(data.pregnancyStoryBlocked)?data.pregnancyStoryBlocked:[]) {
        try{const v=JSON.parse(floor);if(Array.isArray(v) && typeof v[0]==='string' && v[1]===persona)keys.add(v[0]);}catch{}
    }
    if(keys.has(legacy))return legacy;
    if(keys.has(stable))return stable;
    const moved=[...keys].filter(k=>k!==legacy && movedCardKey(k,c));
    return moved.length===1 ? moved[0] : stable;
}
const profileChatKey = (data,c) => data===chatData(c) ? playerProfileKey(data,c) : JSON.stringify(['character',c.chatId ?? null,characterIdentity(c)]);
// 亲密记录：跟着这个聊天和当前玩家人设，和怀孕开没开无关。关闭“记录亲密”时不再记下任何一次；
// 旧版怀孕判定留下的记录只读显示，不改写。这张卡写明“梦里的也算”时（玩家在亲密记录里打开），梦里的亲密照样记。
const intimacyOn = opts => opts.enabled!==false && opts.intimacyRecord!==false;
const dreamCardsOf = opts => Array.isArray(opts.intimacyDreamCards) ? opts.intimacyDreamCards.filter(x=>typeof x==='string') : [];
const dreamAllowed = (c,opts=settings(c)) => {const id=characterIdentity(c);return !!id && dreamCardsOf(opts).includes(id);};
function intimacyScope(c) {const data=chatData(c);return {data,chatId:profileChatKey(data,c),persona:user_avatar};}
function profileDatas(c) {
    const user=chatData(c),list=[{data:user,chatId:profileChatKey(user,c),persona:user_avatar}];
    const id=characterIdentity(c),record=id ? characterProfileData(c,id,false) : null;
    if(record)list.push({data:record,chatId:JSON.stringify(['character',c.chatId ?? null,id]),persona:'character'});
    return list;
}
function legacyIntimacy(c) {
    // 玩家档案的旧判定本来就按玩家人设分开。角色档案的判定不分玩家人设：
    // 同一条消息已有新版亲密记录（属于某个玩家人设）时，只由那条记录决定谁看得到，旧判定不再单独显示；
    // 没有任何新版记录的旧判定（0.1.41 之前留下的）照旧显示，不迁移
    const owned=new Set((Array.isArray(chatData(c).intimacyRecords)?chatData(c).intimacyRecords:[]).map(r=>r && r.token).filter(Boolean));
    return profileDatas(c).flatMap(({data,chatId,persona})=>(Array.isArray(data.pregnancyAttempts)?data.pregnancyAttempts:[])
        .filter(a=>a && a.chat===chatId && a.persona===persona && a.unrecorded!==true && (persona!=='character' || !owned.has(a.token))));
}
const currentIntimacy = c => {const {data,chatId,persona}=intimacyScope(c);return intimacyRecords(data,c.chat,chatId,persona,legacyIntimacy(c));};
// 谁可能因为这次亲密怀孕：明确写了是谁就是谁；否则只有一份档案允许怀孕时就是那一份；两份都允许时，
// 剧情里的那次分不清是谁就不判，玩家在月历上补记的那次算正在编辑的那一份
function intimacyRecipient(c,s,m=null,manual=false) {
    if(cycleModeOf(s.settings)==='regular')return 'user';
    const profiles=s.cycleProfiles,user=profiles.user,character=profiles.character;
    const enabled=p=>p.available && p.cycle.enabled!==false && p.cycle.pregnancy?.enabled===true;
    const explicit=m ? pregnancyOpportunityOwner(m,{user:user.name,character:character.available?character.name:''}) : null;
    if(explicit==='user' || explicit==='character')return explicit;
    if(explicit)return null;
    if(enabled(user) && !enabled(character))return 'user';
    if(enabled(character) && !enabled(user))return 'character';
    if(manual && enabled(user) && enabled(character))return selectedOwner(c);
    return null;
}
function judgeFor(c,s,recipient,input) {
    const profile=recipient && s.cycleProfiles?.[recipient];
    if(!profile?.available || profile.cycle?.enabled===false || profile.cycle?.pregnancy?.enabled!==true)return false;
    const access=ownerAccess(c,true,recipient);
    return judgeIntimacy(access.data,c.chat,profileChatKey(access.data,c),access.persona,profile.cycle,s.settings,input);
}
const NOT_APPENDED=['swipe','regenerate','continue','append','appendFinal','first_message','impersonate','quiet'];
// 按两份档案各自的“算作发生了关系的说法”认；任一份认出就记一次（亲密是两个人的事，只记一条）
// 本地识别核对是谁：当前玩家名和这张卡的角色名；群聊里说不清是哪位角色，不认写名字的第三人称
const intimacyNames=(c,s)=>({user:s.cycleProfiles?.user?.name||c.name1||'',character:c.groupId!=null?'':(s.cycleProfiles?.character?.name||c.name2||'')});
function storyIntimacyEvent(s,m,dream,names=null) {
    const kinds=[s.cycleProfiles?.user?.cycle?.pregnancy,s.cycleProfiles?.character?.available ? s.cycleProfiles.character.cycle?.pregnancy : null]
        .filter((p,i)=>i===0 || p).map(p=>intimacyOf(p));
    for(const k of kinds){const found=intimacyEvent(m.mes,k.words,k.builtin,{dream});if(found && (!names || intimacyBelongs(found,names)))return found;}
    return null;
}
function recordStoryIntimacy(c,s,n,m,type,dream) {
    if(!intimacyOn(s.settings) || NOT_APPENDED.includes(type) || !m || m.is_system || typeof m.mes!=='string' || !validDate(s.storyDate))return false;
    const found=storyIntimacyEvent(s,m,dream,intimacyNames(c,s));
    if(!found)return false;
    const {data,chatId,persona}=intimacyScope(c);
    return recordIntimacy(data,chatId,persona,{date:s.storyDate,token:messageToken(m,n),source:'story',protection:found.protection ?? null});
}
// 智能识别顺带给的亲密结果，只在本地没认出时补上：玩家删过的、本地已经记下的同一条消息都不再改；
// 写在梦里而这张卡没开“梦里的也算”的不记。只用识别时那条最新消息，不另发请求
function applySmartIntimacy(c,result,length) {
    const opts=settings(c),found=result?.intimacy;
    // 返回这次亲密结果的去向（只给“智能识别状态”用的枚举，不存原文）
    if(!intimacyOn(opts))return 'not-asked';
    if(!found)return 'missing';
    if(found.missing)return 'missing';
    if(found.invalid)return 'invalid';
    if(found.happened!==true)return 'none';
    if(!Number.isInteger(length) || length<1)return 'none';
    const n=length-1,m=c.chat[n];
    if(!m || m.is_system || typeof m.mes!=='string')return 'none';
    if(found.dream===true && !dreamAllowed(c,opts))return 'dream';
    const s=state(),date=validDate(s.messageDates?.[n]) ? s.messageDates[n] : s.storyDate;
    if(!validDate(date))return 'no-date';
    // 模型说发生了，也要本地核对是不是当前玩家和角色：写着两个配角名字的不记、不判
    if(!smartIntimacyBelongs(m.mes,intimacyNames(c,s)))return 'not-own';
    const token=messageToken(m,n),{data,chatId,persona}=intimacyScope(c);
    const protection=found.protection===true || found.protection===false ? found.protection : null;
    if(!recordIntimacy(data,chatId,persona,{date,token,source:'smart',protection}))return 'exists';
    judgeFor(c,s,intimacyRecipient(c,s,m),{date,token,protection,source:'smart'});
    return 'recorded';
}
// 设置里那一行小字：上次智能识别的亲密结果（没给出、读不懂、梦里没开）和“没认出”分得清
function smartIntimacyNote(smart,c,opts) {
    const last=[...smart].reverse().find(x=>x && Object.hasOwn(x,'intimacy'));
    const found=last?.intimacy;
    if(!found || typeof found!=='object')return '';
    if(found.missing)return '智能识别上次没给出亲密结果，照本地识别记。';
    if(found.invalid)return '智能识别上次给的亲密结果读不懂，照本地识别记。';
    if(found.happened===true && found.dream===true && !dreamAllowed(c,opts))return '智能识别说上次是在梦里，这张卡没开“梦里的也算”，没有记。';
    return '';
}
const dateFitsSeason=(date,season)=>!season || ({春:[3,4,5],夏:[6,7,8],秋:[9,10,11],冬:[12,1,2]})[season]?.includes(+date.slice(5,7))===true;
function storyCardMessageId(chat) {if(!Array.isArray(chat))return null;for(let i=chat.length-1;i>=0;i--){const m=chat[i];if(m&&!m.is_user&&!m.is_system&&typeof m.mes==='string'&&m.mes.trim())return i;}return null;}
let partnerCacheKey='',partnerCacheValue='角色';
function discoveryPartnerName(c,names,card) {
    const name=typeof names.character==='string'?names.character.trim():'';
    const key=JSON.stringify([c.groupId,names.user,name,card]);
    if(key===partnerCacheKey)return partnerCacheValue;
    partnerCacheKey=key;partnerCacheValue='角色';
    if(c.groupId!=null || !name || name.length>24 || name===names.user || /^(?:角色|玩家|我|你|character|user)$/i.test(name)
        || !/^[\p{L}\p{N}·・._ -]+$/u.test(name) || !/\p{L}/u.test(name)
        || /(?:多人|多角色|多主角|群像|合卡|双人|双主角|\band\b)/i.test(name) || /[和与]/.test(name.slice(1,-1)))return '角色';
    const principals=principalWeatherNames({user:names.user,character:name},card).filter(x=>x!==names.user);
    partnerCacheValue=principals.length===1 && principals[0]===name ? name : '角色';
    return partnerCacheValue;
}
function lactationRecord(data,c,persona=user_avatar) {return (data.lactationStates||[]).find(x=>x.chat===profileChatKey(data,c)&&x.persona===persona)||null;}
function lactationPreference(data,c,persona=user_avatar) {
    const value=(data.lactationPreferences||[]).find(x=>x.chat===profileChatKey(data,c)&&x.persona===persona)?.startMonth;
    return Number.isInteger(value) && value>=0 && value<=10 ? value : null;
}
function putLactationPreference(data,c,startMonth,persona=user_avatar) {
    data.lactationPreferences=(data.lactationPreferences||[]).filter(x=>x.chat!==profileChatKey(data,c)||x.persona!==persona);
    data.lactationPreferences.push({chat:profileChatKey(data,c),persona:persona,startMonth});
}
function cycleSchemes(c) {
    const schemes=globalData(c).cycleSchemes, mode=cycleModeOf(settings(c));
    return Array.isArray(schemes)?schemes.filter(x=>{
        if(!x || typeof x.id!=='string' || typeof x.name!=='string' || !x.snapshot || typeof x.snapshot!=='object')return false;
        const kind=x.snapshot.kind ?? 'regular';
        return effectiveCycleKind(mode,kind)===kind;
    }):[];
}
function relevantLactation(record,identity) {
    if(!record)return null;
    if(!identity)return record.postpartum ? record : null;
    if(!record.postpartum && record.pregnancyKey===identity)return record;
    return record.inferred?.pregnancyKey===identity ? record.inferred : null;
}
const schemeMark = scheme => `${scheme.id}:${Number.isSafeInteger(scheme.rev)?scheme.rev:0}`;
// The bound scheme's preferences are copied into this chat's player record once per scheme
// revision. Dates, pregnancy facts and switches outside the scheme stay with the chat. A scheme
// that does not allow pregnancy only marks the switch as pending off: the player's profile turns
// it off once no registered, recorded or story pregnancy is active, so an ongoing one is kept.
function holdPregnancySwitch(target,snapshot) {
    if(snapshot?.pregnancy?.enabled===false && target.pregnancy?.enabled===true)return true;
    return false;
}
function syncBoundScheme(c) {
    const {scheme}=cycleBinding(c);
    if(!scheme || !c.chatId)return;
    const {data,target,persona,shared}=ownerAccess(c,true,'user'),mark=schemeMark(scheme);
    if(target.schemeSync===mark)return;
    const hold=holdPregnancySwitch(target,scheme.snapshot);
    const month=applyCycleSchemeSnapshot(target,scheme.snapshot);
    if(hold){target.pregnancy.enabled=true;target.pregnancyOffPending=true;}
    else if(typeof scheme.snapshot.pregnancy?.enabled==='boolean')delete target.pregnancyOffPending;
    target.schemeSync=mark;
    putLactationPreference(data,c,month,persona);
    c.saveMetadataDebounced();
    if(shared)c.saveSettingsDebounced();
}
function replaceScheme(c,id,update) {
    const root=globalData(c),list=Array.isArray(root.cycleSchemes)?root.cycleSchemes:[],index=list.findIndex(x=>validScheme(x) && x.id===id);
    if(index<0)return null;
    const old=list[index],entry={...old,...update(old),rev:(Number.isSafeInteger(old.rev)?old.rev:0)+1},next=[...list];
    next[index]=entry;root.cycleSchemes=next;c.saveSettingsDebounced();
    return entry;
}
// Edits to the player's preferences while a scheme is bound are saved into that scheme,
// so every chat following it picks them up. Only the bound scheme changes.
// pregnancy: 'keep' keeps the scheme's own switch, 'visible' copies this chat's, a boolean sets it.
function writeBackScheme(c,{pregnancy='keep'}={}) {
    const {scheme}=cycleBinding(c);
    if(!scheme || !c.chatId)return;
    const s=state(),user=s.cycleProfiles?.user;
    if(!user?.available)return;
    const mode=cycleModeOf(s.settings),stored=scheme.snapshot,next=cycleSchemeSnapshot(user.cycle,user.cycle.lactation?.startMonth,mode);
    if(typeof pregnancy==='boolean')next.pregnancy.enabled=pregnancy;
    else if(pregnancy==='keep') {
        if(typeof stored.pregnancy?.enabled==='boolean')next.pregnancy.enabled=stored.pregnancy.enabled;else delete next.pregnancy.enabled;
    }
    const current=cycleSchemeSnapshot(stored,stored.lactationStartMonth,schemeModeOf(stored) ?? undefined);
    // The visible cycle only shows the current mode. Keep the scheme's ABO and custom-cycle
    // preferences (and its stored type) that this mode does not show, so switching back finds them.
    if(current.kind!=='regular' && effectiveCycleKind(mode,current.kind)===next.kind)next.kind=current.kind;
    if(next.kind==='abo' && !next.abo && current.abo)next.abo=current.abo;
    if(!Object.keys(next.specialProfiles || {}).length && Object.keys(current.specialProfiles || {}).length)next.specialProfiles=current.specialProfiles;
    if(JSON.stringify(next)===JSON.stringify(current))return;
    const entry=replaceScheme(c,scheme.id,()=>({snapshot:next}));
    if(!entry)return;
    const {target,shared}=ownerAccess(c,true,'user');
    target.schemeSync=schemeMark(entry);
    shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();
}
function bindingModel(c) {
    const b=cycleBinding(c),all=schemeBindings(c),list=allSchemes(c);
    const count=(map,id)=>Object.values(map).filter(x=>x===id).length;
    const draftOf=snapshot=>snapshot ? {mode:schemeModeOf(snapshot)||'regular',firstStartDay:firstStartDayOf(snapshot.firstStartDay),length:snapshot.length,periodLength:snapshot.periodLength,
        regularity:snapshot.regularity==='irregular'?'irregular':'regular',variationDays:cycleVariationDays(snapshot.variationDays),pregnancyEnabled:snapshot.pregnancy?.enabled===true} : null;
    return {
        cycleBinding:{source:b.source,schemeId:b.scheme?.id ?? null,schemeName:b.scheme?.name ?? null,defaultId:b.defaultScheme?.id ?? null,defaultName:b.defaultScheme?.name ?? null,
            cardId:b.cardScheme?.id ?? null,cardName:b.cardScheme?.name ?? null,cardAvailable:!!b.avatar},
        cycleSchemeAll:list.map(x=>({id:x.id,name:x.name,mode:schemeModeOf(x.snapshot),defaults:b.defaultScheme?.id===x.id?1:0,cards:count(all.cards,x.id)})),
        cycleDefault:draftOf(b.defaultScheme?.snapshot),
    };
}
// 意外失去了宝宝：结束这一胎，进入恢复期（不泌乳），恢复期过后周期自动恢复
function recordLoss(c,data,persona,date) {
    resetPregnancy(data,c.chat,profileChatKey(data,c),persona);
    putLactation(data,c,{postpartum:true,loss:true,periodResumed:false,birthDate:date,pregnancyKey:null,enabled:false,description:'',startMonth:4},persona);
}
function putLactation(data,c,record,persona=user_avatar) {
    data.lactationStates=(data.lactationStates||[]).filter(x=>x.chat!==profileChatKey(data,c)||x.persona!==persona);
    if(record)data.lactationStates.push({...record,chat:profileChatKey(data,c),persona:persona});
}
const validWeatherId = id => typeof id==='string' && (id==='user'||id==='character'||(/^person:.{1,80}$/u.test(id)&&!!context().chatId&&stateForRender().weather.people.some(p=>p.id===id)) || (/^region:[a-z0-9]+$/u.test(id) && !!context().chatId && !!(stateForRender() && weatherEngine?.hasRegion(id))));
export const DEFAULT_BACKGROUND_GUIDANCE='这些状态只作剧情背景，不必逐条说给玩家听；角色只知道故事里能知道的事，贴合当下时借细节自然流露，被问到或剧情需要时再准确回答，更具体的设定优先。';
let view, cachedKey='', cachedTimeline, cachedCycleDateCalibration=null, weatherKey='', weatherEngine=null, weatherMonths=new Map(), seenChat=null, seenEvents=new Set(), observedChat=null, observedCount=0, recognizing=0, reloadGuard, updateChecker, requestCheck=null, requestCheckChat=null, activeRequest=null;
// Cycle prompt helpers expect one story.date for every profile. When an estimated
// date is kept away from an incompatible pregnancy record, give each profile its
// own effective cycle date without changing the public story date.
const DATE_DAY_MS=86400000;
const dayDistance=(from,to)=>Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/DATE_DAY_MS);
// When an initially filled reference timeline receives a real date (including
// the reference floor itself being edited/swiped), project anchors onto that real
// basis while keeping relative days elapsed before the real date. Reference
// metadata on records survives edits and reloads without storing message text.
// Only a temporary cycle copy is projected; storage, identities and lactation
// bindings stay untouched.
function projectEstimatedPregnancy(cycle,result,story,reference=null) {
    const pregnancy=cycle?.pregnancy,dates=result?.messageDates;
    if(!pregnancy||!Array.isArray(dates)||!dates.length)return cycle;
    const estimated=index=>!!result.messageDateEstimated?.[index];
    const projectFrom=(baseDate,start)=>{
        if(!validDate(baseDate)||!Number.isInteger(start)||start<0||start>=dates.length)return baseDate;
        if(!validDate(dates[start]))return baseDate;
        if(!estimated(start))return dates[start];
        let real=-1;
        for(let index=start+1;index<dates.length;index++){
            if(!validDate(dates[index])||estimated(index))continue;
            real=index;break;
        }
        if(real<0)return baseDate;
        let previous=real-1;
        while(previous>=start&&!(validDate(dates[previous])&&estimated(previous)))previous--;
        if(previous<start||!validDate(dates[previous]))return baseDate;
        const shift=dayDistance(dates[previous],dates[real]);
        if(!Number.isFinite(shift)||!shift)return baseDate;
        const projected=addDays(baseDate,shift);
        return validDate(projected)?projected:baseDate;
    };
    const project=(rawDate,hintIndex,meta=null)=>{
        if(!validDate(rawDate))return rawDate;
        if(meta&&meta.date===rawDate&&Number.isInteger(meta.index)&&meta.index>=0&&meta.index<dates.length&&validDate(dates[meta.index]))
            return projectFrom(dates[meta.index],meta.index);
        let start=-1;
        if(Number.isInteger(hintIndex)&&dates[hintIndex]===rawDate&&estimated(hintIndex))start=hintIndex;
        else start=dates.findIndex((date,index)=>date===rawDate&&estimated(index));
        if(start<0)return rawDate;
        return projectFrom(rawDate,start);
    };
    const metadataOf=record=>record&&Number.isInteger(record.refIndex)&&record.refIndex>=0&&validDate(record.refDate)
        ?{index:record.refIndex,date:record.refDate}:null;
    const storyIndex=pregnancy.story&&story?.date===pregnancy.story.date&&Number.isInteger(story.index)?story.index:undefined;
    const registration=pregnancy.registration?{...pregnancy.registration,date:project(pregnancy.registration.date,undefined,metadataOf(pregnancy.registration))}:pregnancy.registration;
    const projectedStory=pregnancy.story?{...pregnancy.story,date:project(pregnancy.story.date,storyIndex)}:pregnancy.story;
    // A pregnancy test saves conception on an earlier day than the test it is anchored to: shift both together
    const anchoredTest=reference&&validDate(reference.date)&&validDate(pregnancy.conceivedDate)&&reference.date!==pregnancy.conceivedDate;
    const testShift=anchoredTest?dayDistance(reference.date,project(reference.date,undefined,{index:reference.index,date:reference.date})):0;
    const conceivedDate=anchoredTest?(testShift?addDays(pregnancy.conceivedDate,testShift):pregnancy.conceivedDate)
        :project(pregnancy.conceivedDate,undefined,reference?{index:reference.index,date:reference.date}:null);
    if(registration===pregnancy.registration&&projectedStory===pregnancy.story&&conceivedDate===pregnancy.conceivedDate)return cycle;
    return {...cycle,pregnancy:{...pregnancy,registration,story:projectedStory,conceivedDate}};
}
function withCycleDates(state) {
    const dates=state?.cyclePromptDates;
    if(!dates||!state.cycleProfiles||typeof state.cycleProfiles!=='object')return state;
    let owner=state.cycleOwner==='character'?'character':'user';
    const profiles=new Proxy(state.cycleProfiles,{get(target,prop,receiver){
        if(prop==='user'||prop==='character')owner=prop;
        return Reflect.get(target,prop,receiver);
    }});
    return new Proxy(state,{get(target,prop,receiver){
        if(prop==='cycleProfiles')return profiles;
        if(prop==='storyDate'&&Object.hasOwn(dates,owner))return dates[owner];
        return Reflect.get(target,prop,receiver);
    }});
}

// ---------- automatic smart recognition (per valid character reply) ----------
const AUTO_SMART_TYPES=new Set(['normal','regenerate','swipe','continue','group_chat']);
const AUTO_REPLY_BLOCKED=new Set(['quiet','first_message','impersonate','command','slash']);
let smartSyncDepth=0,smartControlEpoch=0,autoSession=0,autoRound=null,autoRoundSeq=0,autoJobSeq=0,autoQueue=[],autoProcessing=false;
const smartIdleWaiters=[];
function autoSettingsEnabled(c) {
    const opts=settings(c);
    return opts.enabled!==false&&opts.smartEnabled===true&&opts.smartAutoEnabled===true;
}
function smartSettingsSignature(opts) {
    const id=opts?.smartProfileId||'';
    return JSON.stringify([opts?.enabled!==false,opts?.smartEnabled===true,opts?.smartAutoEnabled===true,id,
        typeof opts?.smartModels?.[id]==='string'?opts.smartModels[id].trim():'',opts?.weatherEnabled!==false,opts?.weatherAuto!==false]);
}
function staleSmartError(message) {
    const error=new Error(message);error.code='RUCHANG_SMART_STALE';return error;
}
// 智能识别状态：只记每个聊天最近一次（内存里，不写存档）。失败原因只给一个安全分类，
// 不保存、不显示请求报错原文：服务商或连接返回的报错可能回显地址、密钥或发出去的内容
const smartStatus=new Map();
let smartTesting=0;
function smartErrorKind(error) {return smartFailureKind(error);}
function setSmartStatus(chat,status) {
    smartStatus.set(chat,{...status,at:Date.now()});
    if(smartStatus.size>20)smartStatus.delete(smartStatus.keys().next().value);
}
function notifySmartFailure(reason='other') {
    const messages={auth:'智能识别鉴权失败，已保留本地结果。',notfound:'智能识别服务或模型不存在，已保留本地结果。',rate:'智能识别请求过多或额度不足，已保留本地结果。',
        server:'上游服务异常，已保留本地结果。',http:'智能识别请求被拒绝，已保留本地结果。',network:'智能识别暂时无法连接，已保留本地结果。',timeout:'智能识别等待超时，已保留本地结果。',
        format:'智能识别返回内容无法读取，已保留本地结果。',setup:'智能识别连接或模型设置不可用，已保留本地结果。',busy:'智能识别正在进行，已保留本地结果。',
        empty:'没有可识别的聊天内容，已保留本地结果。',other:'智能识别失败，已保留本地结果。'};
    const text=messages[reason]||messages.other;
    for(const kind of ['warning','error','info']){
        if(typeof globalThis.toastr?.[kind]!=='function')continue;
        try { globalThis.toastr[kind](text,'潮汐月信',{timeOut:5000,preventDuplicates:true}); return; } catch { /* notification must not break chat */ }
    }
}
function replyToken(message,index) {
    return fingerprint(JSON.stringify([message?.mes,message?.is_user??null,message?.swipe_id??message?.swipeId??null,message?.send_date??null,index]));
}
function autoContextKey(c) {
    const character=c?.characters?.[c?.characterId];
    return JSON.stringify([chatKey(c),user_avatar??null,c?.name1||c?.userName||'玩家',c?.name2||character?.name||'角色',characterIdentity(c)]);
}
function isAutoCharacterReply(c,index) {
    if(!c?.chatId||!Array.isArray(c.chat))return false;
    const n=Number(index);if(!Number.isInteger(n)||n<0||n>=c.chat.length)return false;
    const m=c.chat[n];if(!m||typeof m!=='object'||m.is_user||m.is_system)return false;
    if(m.is_hidden===true||m.hidden===true||m.deleted===true||m.isTool===true||m.tool===true||m.tool_call===true||m.tool_calls||m.tool_call_id||m.toolCallId||m.function_call)return false;
    if(typeof m.role==='string'&&['user','system','tool'].includes(m.role.toLowerCase()))return false;
    const extra=m.extra;
    if(extra&&typeof extra==='object'){
        const kind=String(extra.type??extra.kind??extra.role??'').toLowerCase();
        if(/(?:tool|system|command|slash|placeholder|generating)/.test(kind))return false;
        if(extra.isTool===true||extra.tool===true||extra.tool_call===true||extra.placeholder===true||extra.is_placeholder===true||extra.isPlaceholder===true||extra.is_system===true)return false;
    }
    if(typeof m.mes!=='string')return false;
    const text=m.mes.trim();
    if(!text||/^(?:\.{2,3}|…+|·+|\[?(?:正在生成|生成中|generating|loading)(?:中|\.{2,3}|…)?\]?)$/i.test(text))return false;
    return true;
}
function autoReplyQuiet(type,options,dryRun) {
    return dryRun===true||options?.dryRun===true||AUTO_REPLY_BLOCKED.has(type)||options?.quiet_prompt===true||options?.quiet===true||options?.isDryRun===true;
}
function beginAutoGeneration(c,type,options,dryRun) {
    const chat=Array.isArray(c?.chat)?c.chat:[];
    const lastIndex=chat.length-1,last=chat[lastIndex]&&typeof chat[lastIndex]==='object'?chat[lastIndex]:null;
    autoRound={id:++autoRoundSeq,chat:chatKey(c),persona:user_avatar,type,
        baselineLength:chat.length,
        baselineLast:last?{index:lastIndex,token:replyToken(last,lastIndex)}:null,
        valid:AUTO_SMART_TYPES.has(type)&&!autoReplyQuiet(type,options,dryRun)&&smartSyncDepth===0,
        enabled:autoSettingsEnabled(c),stopped:false,ended:false,invoked:false};
}
function autoCandidate(c,round,index,source,incomingType,previousCount) {
    if(incomingType&&AUTO_REPLY_BLOCKED.has(incomingType))return null;
    if(source==='received'&&incomingType&&!AUTO_SMART_TYPES.has(incomingType))return null;
    if(!isAutoCharacterReply(c,index))return null;
    const chat=c.chat,n=Number(index),last=chat.length-1;
    if(n!==last)return null;
    const token=replyToken(chat[n],n);
    if(round){
        if(!round.valid||!round.enabled||round.stopped||round.invoked||(round.closed&&source!=='received'))return null;
        if(round.type==='normal'||round.type==='group_chat'){
            if(n<round.baselineLength){
                if(!round.baselineLast||round.baselineLast.index!==n||round.baselineLast.token===token)return null;
            }
        } else if(round.type==='regenerate'||round.type==='swipe'||round.type==='continue'){
            if(round.baselineLast&&round.baselineLast.index===n&&round.baselineLast.token===token)return null;
        } else return null;
        return {index:n,token,type:round.type};
    }
    if(source!=='received'||!AUTO_SMART_TYPES.has(incomingType||''))return null;
    if(incomingType!=='normal'&&incomingType!=='group_chat')return null;
    if(Number.isInteger(previousCount)&&n<previousCount)return null;
    return {index:n,token,type:incomingType};
}
function smartDateContext() {
    const snapshot=state();
    return {date:validDate(snapshot.storyDate)?snapshot.storyDate:null,reliable:validDate(snapshot.storyDate)&&snapshot.dateEstimated!==true,locked:snapshot.dateMode==='manual',memoryRevision};
}
function smartDateControlSignature(c) {
    const data=chatData(c);
    return JSON.stringify([data.dateMode??null,data.manualDate??null,data.manualSince??null]);
}
function firstAutoOpeningTime(c,messages,type) {
    if(type!=='normal'||(Array.isArray(chatData(c).smart)&&chatData(c).smart.length))return null;
    let lastUser=-1;for(let i=messages.length-1;i>=0;i--)if(messages[i]?.is_user){lastUser=i;break;}
    if(lastUser<=0)return null;
    return openingTimeConstraint(messages[0]);
}
function enqueueAutoJob(c,candidate) {
    const messages=c.chat.slice(0,candidate.index+1);
    const job={chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index:candidate.index,length:messages.length,token:candidate.token,
        prefixHash:messagesHash(messages),prefixRoles:hashRolesOf(messages),type:candidate.type,dateContext:smartDateContext(),openingTime:firstAutoOpeningTime(c,messages,candidate.type),dateControlSig:smartDateControlSignature(c),
        settingsSig:smartSettingsSignature(settings(c)),controlEpoch:smartControlEpoch,session:autoSession,created:++autoJobSeq};
    autoQueue.push(job);
    kickAutoQueue();
}
function autoJobReady(job,c=context()) {
    if(!c?.chatId||!autoSettingsEnabled(c)||smartControlEpoch!==job.controlEpoch||autoSession!==job.session)return false;
    if(chatKey(c)!==job.chat||user_avatar!==job.persona||autoContextKey(c)!==job.contextKey)return false;
    if(smartSettingsSignature(settings(c))!==job.settingsSig||smartDateControlSignature(c)!==job.dateControlSig)return false;
    if(!Array.isArray(c.chat)||c.chat.length<job.length)return false;
    const messages=c.chat.slice(0,job.length);
    if(messagesHash(messages)!==job.prefixHash||hashRolesOf(messages)!==job.prefixRoles)return false;
    if(!isAutoCharacterReply(c,job.index)||replyToken(c.chat[job.index],job.index)!==job.token)return false;
    return true;
}
function maybeAutoTrigger(c,index,source,incomingType,previousCount=null) {
    if(smartSyncDepth>0)return;
    const key=chatKey(c),round=autoRound&&autoRound.chat===key&&autoRound.persona===user_avatar?autoRound:null;
    if(!round&&source!=='received')return;
    if(round?.invoked||(round?.closed&&source!=='received'))return;
    const target=source==='received'?(index===undefined||index===null?NaN:Number(index)):(index===undefined||index===null?(Array.isArray(c.chat)?c.chat.length-1:NaN):Number(index));
    const candidate=autoCandidate(c,round,target,source,incomingType,previousCount);
    if(!candidate)return;
    if(!autoSettingsEnabled(c)){if(round)round.invoked=true;return;}
    if(round)round.invoked=true;
    enqueueAutoJob(c,candidate);
}
function onAutoGenerationEnded(c) {
    if(!autoRound||autoRound.chat!==chatKey(c)||autoRound.persona!==user_avatar)return;
    const round=autoRound;
    if(round.ended)return;
    round.ended=true;
    if(round.stopped)return;
    // Defer the ended-only decision one microtask so a synchronous STOPPED signal
    // from stopGeneration wins before any request can start.
    queueMicrotask(()=>{
        if(autoRound!==round||round.stopped||round.invoked)return;
        maybeAutoTrigger(context(),null,'ended');
        if(!round.invoked)round.closed=true;
    });
}
function onAutoGenerationStopped(c) {
    if(autoRound&&autoRound.chat===chatKey(c)&&autoRound.persona===user_avatar){autoRound.stopped=true;autoRound.invoked=true;}
}
function resetAutoSmart() {autoSession++;autoRound=null;autoQueue=[];}
// 恢复默认设置会重置的通用开关；其余（连接、模型、模板、方案、周期模式、共享、梦境卡、引导状态）原样保留
const RESET_KEYS=['enabled','timeEnabled','dateMode','calendarEnabled','cycleEnabled','barEnabled','storyCardEnabled','remindersEnabled','injectEnabled',
    'weatherEnabled','weatherAuto','weatherRegion','weatherPlace','weatherCondition','weatherTempEnabled','weatherTemperature','weatherIndoor','weatherInject','weatherMode',
    'intimacyRecord','cardBirthday','personaBirthday'];
function kickAutoQueue() {
    if(autoProcessing||!autoQueue.length)return;
    processAutoQueue().catch(()=>{});
}
async function processAutoQueue() {
    if(autoProcessing)return;
    autoProcessing=true;
    try {
        while(autoQueue.length){
            const job=autoQueue.shift();
            if(!autoJobReady(job))continue;
            if(recognizing>0)await new Promise(resolve=>smartIdleWaiters.push(resolve));
            if(!autoJobReady(job))continue;
            try { await runSmartRecognition(true,job); }
            catch(error){ if(error?.code==='RUCHANG_SMART_STALE')continue; notifySmartFailure(smartErrorKind(error)); }
        }
    } finally {
        autoProcessing=false;
        if(autoQueue.length)kickAutoQueue();
    }
}
function smartConnectionSnapshot(opts,custom,saved) {
    const id=opts?.smartProfileId||'';
    const selected=typeof opts?.smartModels?.[id]==='string'?opts.smartModels[id].trim():'';
    const customPrint=id.startsWith(CUSTOM_PREFIX)
        ? (custom==='missing'?'!':custom?fingerprint(JSON.stringify([custom.url,custom.model,custom.key])):'') : '';
    let savedPrint='';
    try { savedPrint=saved==='missing'?'!':saved?fingerprint(JSON.stringify(saved)):''; } catch { savedPrint='?'; }
    return JSON.stringify([opts?.enabled!==false,opts?.smartEnabled===true,opts?.smartAutoEnabled===true,id,selected,
        opts?.weatherEnabled!==false,opts?.weatherAuto!==false,customPrint,savedPrint]);
}
async function runSmartRecognition(auto, job=null) {
    const c=requireChat();
    const length=job?job.length:c.chat.length;
    const messages=c.chat.slice(0,length);
    const id=chatKey(c),persona=user_avatar,hash=job?job.prefixHash:messagesHash(messages),roles=job?job.prefixRoles:hashRolesOf(messages),index=length,opts=settings(c),controlEpoch=smartControlEpoch;
    if(auto&&(!opts.enabled||opts.smartEnabled!==true||opts.smartAutoEnabled!==true))throw staleSmartError('智能识别设置已变化，识别结果未保存');
    if(auto&&job&&!autoJobReady(job,c))throw staleSmartError('聊天或设置已变化，识别结果未保存');
    let custom=null,saved=null;
    try {
        custom=opts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(opts.smartProfileId):null;
        saved=opts.smartProfileId&&!custom?getSavedProfile(c,opts.smartProfileId,stOpenAI):null;
    } catch (error) {
        setSmartStatus(id,{kind:'failed',reason:smartErrorKind(error)});
        if(auto){const failure=new Error(error?.message||'智能识别连接不可用');throw failure;}
        throw error;
    }
    const connection=smartConnectionSnapshot(opts,custom,saved);
    const character=c.characters?.[c.characterId],names={user:c.name1||c.userName||'玩家',character:c.name2||character?.name||'角色'};
    const dateContext=job?.dateContext||smartDateContext();
    recognizing++;
    try {
        let request;
        smartSyncDepth++;
        try { request=recognize(c,opts,messages,custom,stOpenAI,saved,{identity:{user:names.user,character:c.groupId!=null?'':names.character},dateContext,openingTime:job?.openingTime||null}); }
        finally { smartSyncDepth--; }
        const result=await request;
        // A memory refresh alone must not discard the request. Only reject its date when
        // the effective local date basis actually changed; events/weather/intimacy survive.
        if(dateContext.memoryRevision!==memoryRevision) {
            const currentDateContext=smartDateContext();
            if(currentDateContext.date!==dateContext.date||currentDateContext.reliable!==dateContext.reliable||currentDateContext.locked!==dateContext.locked)result.storyDate=null;
        }
        const now=context();
        if(auto&&job){
            if(!autoJobReady(job,now))throw staleSmartError('聊天或设置已变化，识别结果未保存');
        } else {
            if(chatKey(now)!==id||hashMessages(now)!==hash||hashRoles(now)!==roles)throw staleSmartError('聊天已变化，识别结果未保存');
            const nowCharacter=now.characters?.[now.characterId],nowNames={user:now.name1||now.userName||'玩家',character:now.name2||nowCharacter?.name||'角色'};
            if(user_avatar!==persona||nowNames.user!==names.user||nowNames.character!==names.character)throw staleSmartError('玩家或角色已变化，识别结果未保存');
        }
        const nowOpts=settings(now);
        if(smartControlEpoch!==controlEpoch||nowOpts.enabled===false||nowOpts.smartEnabled!==true||(auto&&nowOpts.smartAutoEnabled!==true))throw staleSmartError('智能识别设置已变化，识别结果未保存');
        let nowCustom=null,nowSaved=null;
        try {
            nowCustom=nowOpts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(nowOpts.smartProfileId):null;
            nowSaved=nowOpts.smartProfileId&&!nowCustom?getSavedProfile(now,nowOpts.smartProfileId,stOpenAI):null;
        } catch { throw staleSmartError('智能识别连接已变化，识别结果未保存'); }
        if(smartConnectionSnapshot(nowOpts,nowCustom,nowSaved)!==connection)throw staleSmartError('智能识别连接已变化，识别结果未保存');
        if(auto&&job&&!autoJobReady(job,now))throw staleSmartError('聊天或设置已变化，识别结果未保存');
        const before=state();
        const d=chatData(now);d.smart??=[];d.smart=d.smart.filter(x=>x.prefix!==hash);d.smart.push({...result,index,prefix:hash});
        const intimacy=applySmartIntimacy(now,result,index);
        now.saveMetadataDebounced();
        const after=state();
        const rows=buildSmartStatusRows({result,before,after,settings:nowOpts,intimacy});
        setSmartStatus(id,{kind:'ok',intimacy,rows,...(result.omitted?{omitted:result.omitted}:{}),...(result.truncated?{truncated:true}:{}),...(result.legacyWindow?{legacy:true}:{})});
        after.smartStatus=smartStatus.get(id);
        publishState(after);return result;
    } catch (error) {
        setSmartStatus(id,error?.code==='RUCHANG_SMART_STALE'?{kind:'stale'}:{kind:'failed',reason:smartErrorKind(error)});
        throw error;
    } finally {
        recognizing--;
        if(!recognizing){while(smartIdleWaiters.length)smartIdleWaiters.shift()();}
    }
}
let memoryKey='', memoryScene=null, memoryRevision=0, memoryEventKey='', memoryRefreshPending=false, memoryReading=false;
const storyPregnancyCache={user:{key:'',value:null},character:{key:'',value:null}};
let aboStoryCacheKey='',aboStoryCache=null,aboCardCacheKey='',aboCardCache=null;
let pregnancyDateScope='',pregnancyDateCache={user:null,character:null};
const lossSettling=new Set();
let publishedTail='',lateRefreshPending=false,messageRevision=0;
function tailSignature(c) {
    if(!c.chatId || !Array.isArray(c.chat))return '';
    return JSON.stringify([chatKey(c),c.chat.length,c.chat.slice(-2).map(m=>[m?.mes,m?.is_user,m?.is_system,m?.send_date,m?.swipe_id])]);
}
function refreshLateMessage() {
    if(tailSignature(context())===publishedTail) {refreshStoryCard();return;}
    if(lateRefreshPending)return;
    lateRefreshPending=true;
    queueMicrotask(()=>{lateRefreshPending=false;if(tailSignature(context())!==publishedTail)refresh();refreshStoryCard();});
}
let climateGeneration=null;
function memoryFor(c,opts,hash,roles) {
    if (!c.chatId || !opts.enabled || opts.readMemoryPlugins!==true) {memoryKey='';memoryScene=null;return null;}
    const key=JSON.stringify([chatKey(c),user_avatar,hash,roles,memoryRevision]);
    if (key!==memoryKey) {
        memoryReading=true;
        try {memoryScene=readMemoryScene(c);} catch {memoryScene=null;} finally {memoryReading=false;}
        memoryKey=key;
    }
    return memoryScene;
}
function onMemoryChanged(event) {
    if (memoryReading) return;
    const c=context(),opts=settings(c),detail=event?.detail || {};
    if (!c.chatId || !opts.enabled || opts.readMemoryPlugins!==true) return;
    if (detail.chatId!=null && String(detail.chatId)!==String(c.chatId)) return;
    const fingerprint=detail.revision==null ? '' : JSON.stringify([chatKey(c),event.type,detail.type,detail.revision]);
    if (fingerprint && fingerprint===memoryEventKey) return;
    memoryEventKey=fingerprint;memoryRevision++;
    if (memoryRefreshPending) return;
    memoryRefreshPending=true;
    queueMicrotask(()=>{memoryRefreshPending=false;const now=context(),current=settings(now);if(now.chatId && current.enabled && current.readMemoryPlugins===true)refresh();});
}
// 读取角色卡生日（默认关）：只读当前单人卡的描述与性格，派生一条只显示的生日，不写入聊天、不改卡、不发给角色。
// 年份取剧情今天的年份（2 月 29 日在平年用前一个闰年），月历从那年起每年显示；剧情或手动已有同一天的生日、
// 或手动已有这个角色的生日时让给它们；删掉后不再出现；关掉开关、换卡后这一条就没了
let cardBirthdayKey='',cardBirthdayValue=null,personaBirthdayKey='',personaBirthdayValue=null;
// 这条生日是谁的：“乙蓝的生日”“乙蓝生日”都读成“乙蓝”；读不出就不算任何人
const birthdayOwner=title=>typeof title==='string' ? title.trim().replace(/(?:的)?生日$/,'').trim() : '';
const BIRTHDAY_DAYS=[31,29,31,30,31,30,31,31,30,31,30,31];
const validBirthdayMonthDay=value=>!!value && typeof value==='object' && !Array.isArray(value)
    && Number.isInteger(value.month) && Number.isInteger(value.day) && value.month>=1 && value.month<=12 && value.day>=1 && value.day<=BIRTHDAY_DAYS[value.month-1];
// UI receives only this opaque stable scope, never the persona id itself.
function personaBirthdayScope() {
    const identity=typeof user_avatar==='string' ? user_avatar.trim() : '';
    return identity ? `persona-${fingerprint(identity)}-${fingerprint(`persona-scope:${identity}`)}` : null;
}
function readPersonaBirthdayOverride(c) {
    const scope=personaBirthdayScope(),stored=globalData(c).personaBirthdayOverrides;
    const value=scope && stored && typeof stored==='object' && !Array.isArray(stored) && Object.hasOwn(stored,scope) ? stored[scope] : null;
    return validBirthdayMonthDay(value) ? {scope,month:value.month,day:value.day} : {scope,month:null,day:null};
}
function derivedBirthday({id,md,who,fallback},data,events,storyDate) {
    if(!md || (data.tombstones||[]).includes(id))return null;
    const mmdd=`${String(md.month).padStart(2,'0')}-${String(md.day).padStart(2,'0')}`;
    // 只和同一个人的生日去重：剧情里认出的、手动加的（哪天都算，手动优先），或改过这一条本身；
    // 别人（角色卡、人设或手动加的第三人）同一天过生日照样保留
    const taken=events.some(e=>e && !e.deleted && e.type==='birthday' && typeof e.date==='string'
        && (e.id===id || (!!who && birthdayOwner(e.title)===who)));
    if(taken)return null;
    let year=+storyDate.slice(0,4),date=`${String(year).padStart(4,'0')}-${mmdd}`;
    while(!validDate(date) && year>1){year--;date=`${String(year).padStart(4,'0')}-${mmdd}`;}
    if(!validDate(date))return null;
    return {id,title:`${who||fallback}生日`,date,type:'birthday',source:'card'};
}
// 默认开启，玩家关过（存了 false）就照旧关着。read 记下这一项的读取情况，只给界面区分“关闭”“未读到”“已读到”“已有记录”
const birthdayStatus=(md,event,data,id)=>!md?'none':event?'found':(data.tombstones||[]).includes(id)?'deleted':'kept';
function cardBirthdayEvent(c,opts,data,events,storyDate,name,read={}) {
    if(opts.cardBirthday===false){read.card='off';return null;}
    if(opts.enabled===false || opts.calendarEnabled===false || !validDate(storyDate))return null;
    const avatar=characterIdentity(c),card=avatar ? c.characters?.[c.characterId] : null;
    if(!card){read.card='na';return null;}
    const fields=[card.description,card.personality,card.data?.description,card.data?.personality].filter(x=>typeof x==='string');
    const key=JSON.stringify([avatar,name,fields]);
    if(key!==cardBirthdayKey){cardBirthdayKey=key;cardBirthdayValue=cardBirthday(fields,name,'char');}
    const id=`card-birthday-${fingerprint(avatar)}`;
    const event=derivedBirthday({id,md:cardBirthdayValue,who:typeof name==='string'?name.trim():'',fallback:'角色'},data,events,storyDate);
    read.card=birthdayStatus(cardBirthdayValue,event,data,id);
    return event;
}
// 当前玩家人设的描述：标准酒馆把它放在 power_user.persona_description（getContext().powerUserSettings），
// 不提供 personaDescription；有标准字段时以它为准（空串就是没写，不退回旧值），旧宿主才读 personaDescription。
// 只读当前这一份，不查其他人设
function personaText(c) {
    const standard=c?.powerUserSettings?.persona_description;
    if(typeof standard==='string')return standard;
    return typeof c?.personaDescription==='string' ? c.personaDescription : '';
}
// 读取我的人设生日：手填月日只覆盖当前稳定人设的自动读取；清除后仍从人设描述读取。
function personaBirthdayEvent(c,opts,data,events,storyDate,name,override,read={}) {
    if(opts.personaBirthday===false){read.persona='off';return null;}
    if(opts.enabled===false || opts.calendarEnabled===false || !validDate(storyDate) || !c.chatId)return null;
    let md=validBirthdayMonthDay(override) ? {month:override.month,day:override.day} : null;
    if(!md) {
        const text=personaText(c);
        if(!text.trim()){read.persona='none';return null;}
        const key=JSON.stringify([user_avatar ?? null,name,text]);
        if(key!==personaBirthdayKey){personaBirthdayKey=key;personaBirthdayValue=cardBirthday([text],name,'user');}
        md=personaBirthdayValue;
    }
    const id=`persona-birthday-${fingerprint(String(user_avatar ?? name ?? ''))}`;
    const event=derivedBirthday({id,md,who:typeof name==='string'?name.trim():'',fallback:'我'},data,events,storyDate);
    read.persona=birthdayStatus(md,event,data,id);
    return event;
}
function mergeDerivedEvents(localEvents,smartEvents,data) {
    const all=[...new Map([...localEvents,...smartEvents].map(e=>[e.id,e])).values()];
    const groups=new Map();
    for(const event of all) {
        if(event.type!=='birthday' || typeof event.title!=='string') continue;
        const origin=typeof event.id==='string' && event.id.startsWith('smart-') ? 'smart' : typeof event.id==='string' && event.id.startsWith('auto-') ? 'local' : null;
        if(!origin)continue;
        const key=JSON.stringify([event.date,event.title.trim().replace(/的生日$/,'生日')]);
        if(!groups.has(key))groups.set(key,{local:[],smart:[]});
        groups.get(key)[origin].push(event);
    }
    const excluded=new Set(),tombstones=new Set(data.tombstones||[]),overrides=data.overrides||{};
    for(const group of groups.values()) {
        if(!group.local.length || !group.smart.length)continue;
        const duplicates=[...group.local,...group.smart];
        if(duplicates.some(e=>tombstones.has(e.id))) {duplicates.forEach(e=>excluded.add(e.id));continue;}
        const keep=duplicates.find(e=>Object.hasOwn(overrides,e.id)) || duplicates[0];
        duplicates.filter(e=>e!==keep).forEach(e=>excluded.add(e.id));
    }
    return all.filter(e=>!tombstones.has(e.id)&&!excluded.has(e.id)).map(e=>({...e,...overrides[e.id]}));
}
export function onExtensionUpdate() { updateChecker?.invalidate(); reloadGuard?.onUpdate(); }
const STATE_INPUT=Symbol('state input');
let renderFrame=null,publishSerial=0;
function stateForRender() {
    const f=renderFrame,c=context();
    return f && f.serial===publishSerial && f.revision===messageRevision && f.memoryRevision===memoryRevision
        && f.chat===c.chat && f.metadata===c.chatMetadata && f.settings===globalData(c).settings
        && f.scope===JSON.stringify([chatKey(c),user_avatar ?? null,characterIdentity(c),c.name1,c.name2]) && f.tail===tailSignature(c)
        ? f.state : state();
}
function state(previous=null) {
    const c=context(),opts=settings(c),owner=selectedOwner(c),birthdayOverride=readPersonaBirthdayOverride(c);
    const cycleMode=cycleModeOf(opts),dual=cycleMode!=='regular',allowsCustom=dual && cycleMode!=='abo';
    const dateScope=JSON.stringify([chatKey(c),user_avatar ?? null,characterIdentity(c)]);
    if(dateScope!==pregnancyDateScope){pregnancyDateScope=dateScope;pregnancyDateCache={user:null,character:null};}
    if (!c.chatId) {memoryFor(c,opts,null);weatherKey='';weatherEngine=null;weatherMonths.clear();return {settings:opts,cycleOwner:'user',cycleProfiles:{user:{id:'user',name:c.name1||c.userName||'玩家',available:false,cycle:{},cycleInfo:null,pregnancyVariationKey:null,cycleSharingSuppressed:false,discoveryPartnerName:'角色'},character:{id:'character',name:c.name2||'角色',available:false,cycle:{enabled:false},cycleInfo:null,pregnancyVariationKey:null,cycleSharingSuppressed:false,discoveryPartnerName:c.name1||c.userName||'玩家'}},weatherChatKey:'',memorySource:null,personaBirthdayOverride:birthdayOverride,cycleSchemes:cycleSchemes(c).map(({id,name})=>({id,name})),cycleSchemeShared:false,cycleSchemeScope:null,discoveryPartnerName:'角色',defaultBackgroundGuidance:DEFAULT_BACKGROUND_GUIDANCE,backgroundGuidance:'',storyCardMessageId:null,storyDate:null,storyYear:null,storyEraYear:null,storyDateLabel:null,dateEstimated:false,dateYearKnown:true,storyTime:null,dateSource:'none',dateMode:'auto',events:[],cycle:{},cycleInfo:null,weather:{date:null,time:null,people:[]},preview:'',requestCheck:null,updateStatus:reloadGuard?.getStatus() ?? null,...bindingModel(c)};}
    syncBoundScheme(c);
    const data=chatData(c), cal=data.calibration,prior=previous?.[STATE_INPUT];
    // Reuse only inside the same synchronous cycle edit, before invoking host
    // save callbacks. All independent reads still hash the live conversation.
    const reusable=prior && prior.chat===c.chat && prior.metadata===c.chatMetadata && prior.length===c.chat.length
        && prior.scope===dateScope;
    const hashes=reusable ? prior.hashes : messagesHashPrefixes(c.chat,[c.chat.length,cal?.index,...(data.smart||[]).map(x=>x.index),pregnancyDateCache.user?.index,pregnancyDateCache.character?.index]);
    const hash=reusable ? prior.hash : hashes.get(c.chat.length),roles=reusable ? prior.roles : hashRoles(c);
    const memory=memoryFor(c,opts,hash,roles);
    const character=c.characters?.[c.characterId], card=[character?.description,character?.personality,character?.scenario,character?.data?.description,character?.data?.scenario].filter(Boolean).join('\n');
    const names={user:c.name1||c.userName||'玩家',character:c.name2||character?.name||'角色'};
    const residenceFields=[character?.description,character?.personality,character?.data?.description,character?.data?.personality];
    const initialWeatherRegion=c.groupId==null&&characterIdentity(c)?cardResidenceRegion(residenceFields,names):'';
    const birthdayNames={user:names.user,character:c.groupId!=null?'':names.character};
    const smart=(data.smart || []).filter(x=>Number.isInteger(x.index)&&x.index>=0&&x.index<=c.chat.length && x.prefix===hashes.get(x.index));
    const smartDates=smart.filter(x=>validDate(x.storyDate)),lastDate=smartDates.at(-1),firstSmartDate=[...smartDates].sort((a,b)=>a.index-b.index)[0]||null;
    const validCal=cal && Number.isInteger(cal.index) && cal.index>=0 && cal.index<=c.chat.length && cal.prefix===hashes.get(cal.index) && validDate(cal.date) ? cal : null;
    // A pre-0.1.8 calibration becomes a manual lock at its last visible date.
    // Explicit auto mode ignores old calibration while retaining the original data.
    const legacy=!['auto','manual'].includes(data.dateMode) && !!validCal;
    const useSmart=lastDate && (!legacy || !validCal || lastDate.index>validCal.index);
    const anchor=useSmart ? {date:lastDate.storyDate,index:lastDate.index,prefix:lastDate.prefix} : (legacy ? validCal : null);
    const anchorSource=useSmart ? 'smart' : 'manual';
    if(legacy) { const old=deriveTimeline(c.chat,anchor,anchorSource,null,true); data.dateMode='manual';data.manualDate=old.storyDate;data.manualSince=c.chat.length;c.saveMetadataDebounced(); }
    const dateMode=data.dateMode==='manual' ? 'manual' : 'auto';
    const lock=dateMode==='manual' ? {date:validDate(data.manualDate)?data.manualDate:null,index:Number.isInteger(data.manualSince)&&data.manualSince>=0?data.manualSince:c.chat.length} : null;
    const fillSeed=storyFillSeed(c),fillOptions=dateMode==='auto' ? {autoFill:true,seed:fillSeed} : {};
    const smartCalibrationKey=firstSmartDate?[firstSmartDate.index,firstSmartDate.storyDate,firstSmartDate.prefix]:null;
    const key=JSON.stringify([chatKey(c),hash,roles,anchor,anchorSource,lock,memory,birthdayNames,fillOptions,smartCalibrationKey]);
    if (cachedKey!==key) {
        cachedTimeline=deriveTimelineWithMessageDates(c.chat,anchor,anchorSource,lock,true,memory,birthdayNames,fillOptions);
        cachedCycleDateCalibration=cachedTimeline.cycleDateCalibration||cachedTimeline.dateCalibration||null;
        // A smart anchor intentionally disables fill in the factual timeline. Build
        // its deterministic shadow only on the same cache miss as the real timeline.
        if(dateMode==='auto'&&useSmart&&!cachedCycleDateCalibration&&firstSmartDate) {
            const shadow=deriveTimelineWithMessageDates(c.chat,null,'manual',null,false,memory,birthdayNames,fillOptions);
            const shadowCalibration=shadow.cycleDateCalibration||shadow.dateCalibration;
            if(shadowCalibration&&shadowCalibration.index<firstSmartDate.index)cachedCycleDateCalibration=shadowCalibration;
            if(!cachedCycleDateCalibration) {
                const end=Math.min(firstSmartDate.index,shadow.messageDates.length);
                for(let i=end-1;i>=0;i--)if(shadow.messageDateEstimated?.[i]&&validDate(shadow.messageDates[i])) {
                    cachedCycleDateCalibration={temporaryDate:shadow.messageDates[i],actualDate:firstSmartDate.storyDate,index:firstSmartDate.index,kind:'smart'};break;
                }
            }
        }
        cachedKey=key;
    }
    const result=cachedTimeline,cycleDateCalibration=cachedCycleDateCalibration;
    const pregnancyDates=result.messageDates;
    const estimatedStoryDates=new Map();
    if(result.dateEstimated)for(let i=0;i<result.messageDates.length;i++){
        const date=result.messageDates[i];
        if(!date||!result.messageDateEstimated?.[i])continue;
        if(!estimatedStoryDates.has(date))estimatedStoryDates.set(date,new Set());
        estimatedStoryDates.get(date).add(result.messageDateEra?.[i]||null);
    }
    // One cached local pass for both profiles; card facts remain read-only.
    let aboProjection=null;
    function aboInference() {
        if(aboProjection)return aboProjection;
        const userCycle=ownerAccess(c,false,'user').target;
        const charCycle=characterIdentity(c) ? ownerAccess(c,false,'character').target : null;
        const userDescription=personaText(c);
        const characterDescription=[character?.description,character?.personality,character?.data?.description,character?.data?.personality].filter(x=>typeof x==='string').join('\n');
        const bookEntries=character?.data?.character_book?.entries;
        const entries=Array.isArray(bookEntries)?bookEntries:Object.values(bookEntries||{});
        const cardKey=JSON.stringify([user_avatar,characterIdentity(c),names,userDescription,characterDescription,entries.map(e=>[e?.enabled,e?.disable,e?.disabled,e?.content])]);
        if(cardKey!==aboCardCacheKey) {aboCardCache={facts:parseAboCard({userDescription,characterDescription,bookEntries,names}),bookSchema:extractAboTableSchema(bookEntries)};aboCardCacheKey=cardKey;}
        const {facts,bookSchema}=aboCardCache;
        const manualFor=cycle=>['alpha','omega','beta'].includes(cycle?.abo?.role);
        const roleFor=(cycle,id,fallback)=>cycle && cycle.enabled!==false && effectiveCycleKind(cycleMode,cycle.kind)==='abo'
            ? (manualFor(cycle)?cycle.abo.role:facts[id].role||fallback) : null;
        const roles={user:roleFor(userCycle,'user','omega'),character:roleFor(charCycle,'character','alpha')};
        const manualRoles={user:manualFor(userCycle),character:manualFor(charCycle)};
        const cacheKey=JSON.stringify([key,user_avatar,characterIdentity(c),names,roles,manualRoles,card,bookSchema,facts]);
        if(cacheKey!==aboStoryCacheKey) {aboStoryCache=detectAboStory({messages:c.chat,dates:result.messageDates,names,roles,manualRoles,card,bookSchema,today:result.storyDate});aboStoryCacheKey=cacheKey;}
        return aboProjection={story:aboStoryCache,card:facts};
    }
    const cyclePromptDates={user:result.storyDate,character:result.storyDate};
    function makeProfile(id) {
        const profileAvailable=id==='user' || (dual && !!characterIdentity(c));
        if(!profileAvailable)return {id,name:names.character,available:false,cycle:{enabled:false},cycleInfo:null,pregnancyVariationKey:null,cycleSharingSuppressed:false,discoveryPartnerName:names.user};
        const access=ownerAccess(c,false,id);
        const {data:profileData,target:baseCycle,persona}=access;
        const pregnancySnapshot=currentPregnancySnapshot(profileData,c.chat,profileChatKey(profileData,c),persona,id==='user' ? data.cycle?.pregnancy?.conceivedDate : baseCycle.pregnancy?.conceivedDate),registration=pregnancySnapshot.registration;
        let story=null;
        if(opts.enabled && opts.cycleEnabled && baseCycle.enabled!==false && baseCycle.pregnancy?.enabled===true && !pregnancySnapshot.identity) {
            const storyNames={...names,character:dual && characterIdentity(c)?names.character:''};
            const storyKey=JSON.stringify([key,profileChatKey(profileData,c),id,persona,user_avatar,dual?characterIdentity(c):null,storyNames,profileData.pregnancyStoryBlocked||[],profileData.pregnancyBlocked||[]]);
            const cache=storyPregnancyCache[id];
            if(cache.key!==storyKey) {cache.value=detectStoryPregnancy(c.chat,pregnancyDates,profileChatKey(profileData,c),persona,storyNames,profileData.pregnancyStoryBlocked||[],profileData.pregnancyBlocked||[],id);cache.key=storyKey;}
            story=cache.value;
            if(!result.storyDate && story && !story.date && story.ageKind!=='unknown'
                && Number.isInteger(story.index) && result.lastStoryTimeAdvance>story.index)story={...story,historical:true};
        }
        // Advanced data remains stored; the ordinary view never exposes or changes it.
        // A scheme switched pregnancy off while one was ongoing: apply it once nothing is active.
        if(id==='user' && baseCycle.pregnancyOffPending===true && opts.enabled && opts.cycleEnabled && baseCycle.enabled!==false) {
            if(baseCycle.pregnancy?.enabled!==true)delete baseCycle.pregnancyOffPending;
            else if(!pregnancySnapshot.identity && !story?.identity) {
                baseCycle.pregnancy.enabled=false;delete baseCycle.pregnancyOffPending;story=null;
                access.shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();
            }
        }
        const {kind:storedKind,specialProfiles:storedSpecial,abo:storedAbo,...ordinaryCycle}=baseCycle;
        const custom=storedSpecial?.custom;
        const cleanCustom=custom && typeof custom==='object' && !Array.isArray(custom)
            ? Object.fromEntries(['anchorDate','length','stages'].filter(k=>Object.hasOwn(custom,k)).map(k=>[k,k==='stages' && Array.isArray(custom[k]) ? custom[k].map(stage=>Object.fromEntries(['name','days','description','fertile'].filter(field=>Object.hasOwn(stage || {},field)).map(field=>[field,stage[field]]))) : custom[k]])) : null;
        const visibleCycle={...ordinaryCycle,regularity:ordinaryCycle.regularity==='irregular'?'irregular':'regular',kind:effectiveCycleKind(cycleMode,storedKind),
            ...(allowsCustom && cleanCustom?{specialProfiles:{custom:cleanCustom}}:{})};
        if(cycleMode==='abo' || cycleMode==='legacy') {
            const preferences=storedAbo && typeof storedAbo==='object' && !Array.isArray(storedAbo) ? storedAbo : {};
            const {mark:ignoredMark,suppressant:ignoredSuppression,manual:ignoredManual,inferredAnchorDate:ignoredInference,autoRules:ignoredRules,storyPhase:ignoredPhase,roleManual:ignoredRoleManual,...safe}=preferences;
            const manual=readAboManual(profileData,persona),enabled=visibleCycle.enabled!==false && visibleCycle.kind==='abo';
            const projection=enabled ? aboInference() : null,inferred=projection?.story?.[id],cardInfo=projection?.card?.[id];
            const roleManual=['omega','alpha','beta'].includes(safe.role);
            visibleCycle.abo={...safe,role:roleManual?safe.role:(inferred?.role || cardInfo?.role || (id==='user'?'omega':'alpha')),roleManual,
                scent:Object.hasOwn(safe,'scent')?safe.scent:(inferred?.scent || cardInfo?.scent || ''),withPeriod:safe.withPeriod===true,
                autoRules:structuredClone(cardInfo?.autoRules || {}),storyPhase:inferred?.storyPhase || null,
                profiles:safe.profiles && typeof safe.profiles==='object'?structuredClone(safe.profiles):{},
                mark:Object.hasOwn(manual,'mark')?manual.mark:(inferred?.mark||'none'),
                suppressant:structuredClone(Object.hasOwn(manual,'suppressant')?manual.suppressant:(inferred?.suppressant||null)),
                inferredAnchorDate:inferred?.inferredAnchorDate||null,
                manual:{scent:Object.hasOwn(safe,'scent'),mark:Object.hasOwn(manual,'mark'),suppressant:Object.hasOwn(manual,'suppressant')}};
        }
        let cycle={...visibleCycle,pregnancy:{...baseCycle.pregnancy,conceivedDate:pregnancySnapshot.conceivedDate,registration,story,lastKnownDate:null}};
        // First-start day: without a period date of its own, the player's cycle starts on the latest
        // such day not after the story date. It is fixed once and does not move with later days.
        const startDay=id==='user' ? firstStartDayOf(baseCycle.firstStartDay) : null;
        if(startDay && !validDate(baseCycle.anchorDate)) {
            const savedStart=baseCycle.initialAnchor;
            if(savedStart && savedStart.day===startDay && validDate(savedStart.date))cycle.initialAnchorDate=savedStart.date;
            else {
                const date=firstStartDate(result.storyDate,startDay);
                // An automatically filled story date is only used for now; the start is fixed on a real date.
                if(date && result.dateEstimated)cycle.initialAnchorDate=date;
                else if(date) {
                    baseCycle.initialAnchor={day:startDay,date};cycle.initialAnchorDate=date;
                    access.shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();
                }
            }
        }
        cycle=projectEstimatedPregnancy(cycle,result,story,pregnancySnapshot.reference||null);
        if(dateMode==='auto')cycle=projectAutomaticCycleDate(cycle,cycleDateCalibration);
        const pregnancyVariationKey=fingerprint(JSON.stringify(id==='user' ? [profileChatKey(profileData,c),persona] : [profileChatKey(profileData,c),characterIdentity(c),'character']));
        const pregnancyIdentity=pregnancySnapshot.identity || story?.identity || null;
        const pregnancyAnchors=[cycle.pregnancy.registration?.date,cycle.pregnancy.story?.date,cycle.pregnancy.conceivedDate].filter(validDate);
        const currentEra=result.storyEraName||null;
        const compatibleEstimatedAnchor=date=>{
            if(!estimatedStoryDates.has(date))return false;
            if(cycle.pregnancy.story?.date===date&&Number.isInteger(story?.index)&&story.date===date)
                return result.messageDates?.[story.index]===date&&(result.messageDateEra?.[story.index]||null)===currentEra;
            return estimatedStoryDates.get(date).has(currentEra);
        };
        const cycleDate=result.storyDate && (!result.dateEstimated || !pregnancyAnchors.length
            || pregnancyAnchors.some(compatibleEstimatedAnchor)) ? result.storyDate : null;
        cyclePromptDates[id]=cycleDate;
        let coreInfo=cycleDate ? getCycleInfo(cycle,cycleDate,pregnancyVariationKey) : null;
        const previousDate=pregnancyDateCache[id], memorySignature=JSON.stringify(memory);
        if(!pregnancyIdentity)pregnancyDateCache[id]=null;
        else if(cycleDate && opts.enabled && opts.cycleEnabled && cycle.enabled!==false && cycle.pregnancy?.enabled===true
            && coreInfo?.pregnancy) {
            pregnancyDateCache[id]={identity:pregnancyIdentity,date:cycleDate,index:c.chat.length,prefix:hash,roles,era:result.storyEraName,memorySignature};
        } else if(cycleDate)pregnancyDateCache[id]=null;
        else if(previousDate && previousDate.identity===pregnancyIdentity && previousDate.index<=c.chat.length
            && hashes.get(previousDate.index)===previousDate.prefix
            && fingerprint(c.chat.slice(0,previousDate.index).map(m=>m?.extra?.bbs_omit?'x':m?.is_user?'1':'0').join(''))===previousDate.roles
            && previousDate.memorySignature===memorySignature
            && (result.storyEraName ? previousDate.era===result.storyEraName && +previousDate.date.slice(0,4)===+result.storyEraYear && dateFitsSeason(previousDate.date,result.storyEraSeason)
                : !result.storyYear || +previousDate.date.slice(0,4)===+result.storyYear)) {
            cycle.pregnancy.lastKnownDate=previousDate.date;
        }
        // 孕期意外：剧情到了安排好的那天，就按“意外失去了宝宝”结束孕期；在那之前孕期档案上预告日子（只给玩家看）。
        // 第一次看到时那天已经过去（中途才打开开关），这一胎就不再安排，不会突然补发
        const lossChat=profileChatKey(profileData,c);
        const lossOn=opts.enabled && opts.cycleEnabled && cycle.enabled!==false && cycle.pregnancy?.enabled===true && cycle.pregnancy?.loss?.enabled===true && cycleDate && coreInfo?.pregnancy;
        // 预告过的日子存下来：之后剧情一下跳过 12 周，也按那天结算，不会悄悄消失
        const announcedDate=lossOn && pregnancyIdentity ? lossAnnounced(profileData,lossChat,persona,pregnancyIdentity) : null;
        const lossPlan=!lossOn ? null : announcedDate ? {date:announcedDate,identity:pregnancyIdentity} : pregnancyLossPlan(cycle,coreInfo,pregnancyIdentity,cycleDate);
        if(lossPlan && !lossDismissed(profileData,lossChat,persona,lossPlan.identity)) {
            if(cycleDate<lossPlan.date) {
                if(!announcedDate){announceLoss(profileData,lossChat,persona,lossPlan.identity,lossPlan.date);c.saveMetadataDebounced();}
                // 只给界面看的派生状态：不可枚举，界面摊开回写孕期设置时不会把它存进档案
                Object.defineProperty(cycle.pregnancy,'lossPlan',{value:{date:lossPlan.date,identity:lossPlan.identity},enumerable:false,configurable:true});
            } else if(announcedDate && !lossSettling.has(id)) {
                recordLoss(c,profileData,persona,lossPlan.date);c.saveMetadataDebounced();
                lossSettling.add(id);
                try {return makeProfile(id);} finally {lossSettling.delete(id);}
            } else if(!announcedDate) {dismissLoss(profileData,lossChat,persona,lossPlan.identity);c.saveMetadataDebounced();}
        }
        let rootLactation=lactationRecord(profileData,c,persona);
        // A saved natural-probability result really disappears when its source
        // message is removed; inference alone must never erase other records.
        if(rootLactation && !rootLactation.postpartum && typeof rootLactation.pregnancyKey==='string'
            && rootLactation.pregnancyKey.startsWith('["attempt",') && rootLactation.pregnancyKey!==pregnancySnapshot.identity) {
            putLactation(profileData,c,rootLactation.inferred || null,persona);c.saveMetadataDebounced();rootLactation=lactationRecord(profileData,c,persona);
        }
        const savedLactation=relevantLactation(rootLactation,pregnancyIdentity);
        if(!cycleDate)coreInfo=getCycleInfo(cycle,cycleDate,pregnancyVariationKey);
        const pregnancyInfo=coreInfo?.pregnancy || null;
        const activePregnancy=!!pregnancyInfo;
        const postpartum=!!savedLactation?.postpartum,lost=postpartum && savedLactation.loss===true,available=activePregnancy||(postpartum && !lost);
        const preferredMonth=lactationPreference(profileData,c,persona);
        const timingRecord=savedLactation?.enabled===true ? savedLactation : preferredMonth!==null ? {...savedLactation,startMonth:preferredMonth} : savedLactation;
        const timing=lactationTiming(timingRecord,pregnancyInfo,postpartum,available);
        cycle.lactation={available,postpartum,enabled:available && savedLactation?.enabled===true,description:available ? savedLactation?.description || '' : '',...timing,
            nextStartMonth:savedLactation?.enabled===true && preferredMonth!==null && preferredMonth!==timing.startMonth ? preferredMonth : null};
        // 产后 6 周、意外后 3 周没有新经期记录时自动恢复推算，从那天算起一轮；手动填的经期日照旧优先
        const resumeDate=postpartum && validDate(savedLactation.birthDate) ? addDays(savedLactation.birthDate,lost?21:42) : null;
        const autoResumed=postpartum && !savedLactation.periodResumed && !!resumeDate && !!cycleDate && cycleDate>=resumeDate;
        cycle.postpartumPaused=postpartum && !savedLactation.periodResumed && !autoResumed;
        if(cycle.postpartumPaused && lost)cycle.postpartumLoss=true;
        if(autoResumed) {
            const after=d=>validDate(d) && d>=savedLactation.birthDate;
            if(cycle.kind==='abo') {
                const role=cycle.abo?.role,profile=cycle.abo?.profiles?.[role];
                // 剧情里出生后已经写明了特殊期，就按剧情走，不用恢复日盖住
                const observed=after(cycle.abo?.storyPhase?.date) || after(cycle.abo?.inferredAnchorDate);
                if(role && !observed && !after(profile?.anchorDate))cycle.abo={...cycle.abo,profiles:{...cycle.abo.profiles,[role]:{...profile,anchorDate:resumeDate}}};
            } else if(cycle.kind==='custom') {
                const custom=cycle.specialProfiles?.custom;
                if(!after(custom?.anchorDate))cycle.specialProfiles={...cycle.specialProfiles,custom:{...custom,anchorDate:resumeDate}};
            } else if(!after(cycle.anchorDate))cycle.anchorDate=resumeDate;
        }
        const activeSpecialAnchor=cycle.kind==='abo' ? cycle.abo?.profiles?.[cycle.abo.role]?.anchorDate : cycle.kind==='custom' ? cycle.specialProfiles?.custom?.anchorDate : null;
        const manualPeriod=validDate(activeSpecialAnchor) || validDate(profileData.cycle?.anchorDate) || (profileData.periodManualAnchors||[]).some(x=>x.persona===persona && validDate(x.date));
        const cycleSharingSuppressed=!!(opts.enabled && opts.cycleEnabled && cycle.enabled!==false && cycle.pregnancy?.enabled===true
            && !pregnancyIdentity && !postpartum && !manualPeriod && id==='user' && hasSuspectedStoryPregnancy(c.chat,names));
        const cycleInfo=!baseCycle.lactation && !baseCycle.postpartumPaused && !savedLactation?.enabled && !postpartum ? coreInfo : getCycleInfo(cycle,cycleDate,pregnancyVariationKey);
        return {id,name:id==='user'?names.user:names.character,available:profileAvailable,cycle,cycleInfo,pregnancyVariationKey,cycleSharingSuppressed,discoveryPartnerName:id==='user'?discoveryPartnerName(c,names,card):names.user};
    }
    const cycleProfiles={user:makeProfile('user'),character:makeProfile('character')};
    const selected=cycleProfiles[owner];
    const {cycle,cycleInfo,pregnancyVariationKey,cycleSharingSuppressed,discoveryPartnerName:partnerName}=selected;
    const events=mergeDerivedEvents(result.events,smart.flatMap(x=>x.events||[]),data);
    events.push(...(data.events||[]));
    const birthdayReads={};
    const cardEvent=cardBirthdayEvent(c,opts,data,events,result.storyDate,names.character,birthdayReads);
    if(cardEvent)events.push(cardEvent);
    const personaEvent=personaBirthdayEvent(c,opts,data,events,result.storyDate,names.user,birthdayOverride,birthdayReads);
    if(personaEvent)events.push({...personaEvent,source:'persona'});
    const storyDateLabel=dateMode==='auto' && (result.dateSource==='auto' || !result.storyDate) ? result.storyDateLabel ?? null : null;
    const model={settings:opts,cycleOwner:owner,cycleProfiles,weatherChatKey:chatKey(c),memorySource:memory?.source || null,personaBirthdayOverride:birthdayOverride,cycleSchemes:cycleSchemes(c).map(({id,name})=>({id,name})),cycleSchemeShared:owner==='user' && playerShared(c),cycleSchemeScope:JSON.stringify([chatKey(c),user_avatar ?? null,owner,owner==='character'?characterIdentity(c):null,cycleMode,owner==='user' && playerShared(c)]),...bindingModel(c),storyCardMessageId:storyCardMessageId(c.chat),storyDate:result.storyDate,storyYear:result.storyYear,storyEraYear:result.storyEraYear,storyDateLabel,storyDatePrecision:result.storyDatePrecision,dateEstimated:result.dateEstimated===true,dateYearKnown:result.dateYearKnown!==false,storyTime:result.storyTime ?? null,pregnancyVariationKey,cycleSharingSuppressed,discoveryPartnerName:partnerName,dateSource:result.dateSource,dateMode,events,birthdayReads,cycle};
    const climate=opts.enabled && opts.weatherEnabled && opts.weatherAuto && climateGeneration?.chat===chatKey(c) ? climateGeneration.hints : [];
    const wk=JSON.stringify([chatKey(c),fillSeed,hash,roles,model.storyDate,model.storyTime,names,card,initialWeatherRegion,data.weatherManual,data.weatherDays,data.weatherRegionManual,data.weatherRegionDays,data.weatherRegionCurrent,smart,dateMode,opts.enabled,opts.weatherEnabled,opts.weatherAuto,opts.weatherRegion,opts.weatherPlace,opts.weatherCondition,opts.weatherTempEnabled,opts.weatherTemperature,opts.weatherIndoor,memory,climate]);
    if(wk!==weatherKey) {weatherEngine=deriveWeatherEngine({messages:c.chat,storyDate:model.storyDate,storyTime:model.storyTime,messageDates:result.messageDates,names,card,initialRegion:initialWeatherRegion,smart,smartValidated:true,memoryScene:memory,worldClimateHints:climate,manual:data.weatherManual||{},days:data.weatherDays||{},regionManual:data.weatherRegionManual||{},regionDays:data.weatherRegionDays||{},regionCurrent:data.weatherRegionCurrent||null,seed:fillSeed,options:{...opts,weatherManualDate:dateMode==='manual'}});weatherKey=wk;weatherMonths=new Map();}
    model.weather=weatherEngine.current;
    model.cycleInfo=cycleInfo;
    {
        const on=intimacyOn(opts),records=on ? currentIntimacy(c) : [];
        model.intimacy={enabled:on,dream:dreamAllowed(c,opts),cardAvailable:!!characterIdentity(c),days:intimacyDays(records),smartNote:on && opts.smartEnabled===true ? smartIntimacyNote(smart,c,opts) : ''};
    }
    Object.defineProperty(model,'cyclePromptDates',{value:cyclePromptDates,enumerable:false});
    Object.defineProperty(model,'messageDates',{value:Array.isArray(result.messageDates)?result.messageDates:[],enumerable:false});
    const referenceIndex=result.dateEstimated&&result.storyDate
        ? result.messageDates.reduce((found,date,index)=>date===result.storyDate&&result.messageDateEstimated?.[index]?index:found,-1) : -1;
    Object.defineProperty(model,'storyReference',{value:referenceIndex>=0?{index:referenceIndex,date:result.storyDate,era:result.storyEraName||null}:null,enumerable:false});
    const dateLine=getDatePromptView(model,opts.dateMode || 'notice').actual;
    const lines=[dateLine,buildInjection(withCycleDates(model)),getWeatherPromptView(model,opts.weatherMode || 'notice').actual].filter(Boolean);
    const configured=typeof opts.backgroundGuidance==='string' ? opts.backgroundGuidance.trim() : DEFAULT_BACKGROUND_GUIDANCE;
    model.defaultBackgroundGuidance=DEFAULT_BACKGROUND_GUIDANCE;
    model.backgroundGuidance=lines.length ? configured : '';
    model.preview=[...lines,model.backgroundGuidance].filter(Boolean).join('\n');
    model.requestCheck=requestCheckChat===chatKey(c) ? requestCheck : null;
    model.updateStatus=reloadGuard?.getStatus() ?? null;
    model.smartStatus=opts.smartEnabled===true ? smartStatus.get(chatKey(c)) || null : null;
    Object.defineProperty(model,STATE_INPUT,{value:{chat:c.chat,metadata:c.chatMetadata,length:c.chat.length,scope:dateScope,hashes,hash,roles}});
    return model;
}
function refresh() { return publishState(state()); }
function publishState(s) {
    const c=context();
    publishedTail=tailSignature(c);
    c.setExtensionPrompt('ruchang',s.settings.enabled ? s.preview || '' : '',1,Math.min(1,c.chat.length),false,0);
    const current=new Set(s.events.filter(e=>e.source==='auto').map(e=>e.id));
    if (seenChat===chatKey(c) && c.chatId && s.settings.enabled && s.settings.calendarEnabled && s.settings.remindersEnabled) {
        const added=s.events.filter(e=>e.source==='auto' && !seenEvents.has(e.id));
        if (added.length && globalThis.toastr) toastr.info(`收好了：${added.map(e=>e.title).join('、')}`, '潮汐月信', {timeOut:3000,preventDuplicates:true});
    }
    seenChat=chatKey(c); seenEvents=current;
    const previous=renderFrame,serial=++publishSerial;
    renderFrame={state:s,serial,revision:messageRevision,memoryRevision,chat:c.chat,metadata:c.chatMetadata,settings:globalData(c).settings,
        scope:JSON.stringify([chatKey(c),user_avatar ?? null,characterIdentity(c),c.name1,c.name2]),tail:tailSignature(c)};
    try {view?.refresh(s);} finally {renderFrame=previous;}
    return s;
}
function refreshStoryCard() {try{view?.refreshStoryCard?.();}catch{/* 卡片挂载失败不能影响聊天与生成 */}}
function requireChat() { const c=context(); if (!c.chatId) throw new Error('请先打开聊天'); return c; }
function addRegionEvent(item,field,date,value) {
    const key=`${field}History`;item[key]=[...(item[key]||[]),{startDate:validDate(date)?date:null,value}];
}
function activeRegionBinding(history,date,id) {
    const bindings=new Map(),ranks=new Map();
    for(const event of Array.isArray(history)?history:[]) {
        const value=event?.value,source=value?.sourceId,start=validDate(event?.startDate)?event.startDate:'';
        if(!source || !value.id || (validDate(date) && start && start>date))continue;
        if(!bindings.has(source) || start>=ranks.get(source)){bindings.set(source,value);ranks.set(source,start);}
    }
    return [...bindings.values()].find(value=>value.id===id) || bindings.get(id) || null;
}
function setRegionWeather(id,patch) {
    const c=requireChat(),snapshot=state(),data=chatData(c),day=snapshot.storyDate;
    if(!weatherEngine?.hasRegion(id) || !patch || typeof patch!=='object' || Array.isArray(patch))throw new Error('地区或天候无效');
    const hasLocation=['region','place','room'].some(k=>Object.hasOwn(patch,k));
    const previous=weatherEngine.regionInfo(id),location=Object.fromEntries(['region','place','room'].map(k=>{
        const value=Object.hasOwn(patch,k)?patch[k]:previous[k];return [k,typeof value==='string'?value.trim().slice(0,80):''];
    }));
    let target=id;
    if(hasLocation && Object.hasOwn(patch,'region'))target=weatherRegionId(location.region);
    if(Object.hasOwn(patch,'temperature') && patch.temperature!==null && patch.temperature!=='' && !(typeof patch.temperature==='number'&&Number.isFinite(patch.temperature)&&patch.temperature>=-90&&patch.temperature<=60))throw new Error('室外温度无效');
    if(Object.hasOwn(patch,'indoorTemperature') && patch.indoorTemperature!==null && patch.indoorTemperature!=='' && !(typeof patch.indoorTemperature==='number'&&Number.isFinite(patch.indoorTemperature)&&patch.indoorTemperature>=-90&&patch.indoorTemperature<=60))throw new Error('室内温度无效');
    if(Object.hasOwn(patch,'climate') && patch.climate!==null) {
        const v=patch.climate,types=['auto','temperate','hot','cold','wet','dry','custom'],weatherTypes=['clear','cloudy','overcast','rain','snow','storm','fog'];
        if(!v||!types.includes(v.type)||(v.type==='custom'&&(!Number.isFinite(v.min)||!Number.isFinite(v.max)||v.min < -90||v.max > 60||v.min>v.max))||(v.weatherTypes!==undefined&&(!Array.isArray(v.weatherTypes)||v.weatherTypes.some(x=>!weatherTypes.includes(x)))))throw new Error('气候设置无效');
    }
    data.weatherRegionManual??={};const item=data.weatherRegionManual[target]??={};
    if(hasLocation) {
        addRegionEvent(item,'location',day,Object.values(location).some(Boolean)?{...location,startDate:day}:null);
        if(target!==id) {const prior=activeRegionBinding(data.weatherRegionCurrent,day,id);data.weatherRegionCurrent??=[];data.weatherRegionCurrent.push({startDate:day,value:{sourceId:prior?.id===id?prior.sourceId:id,id:target,startDate:day}});}
    }
    if(Object.hasOwn(patch,'weather')) {const value=typeof patch.weather==='string'?patch.weather.trim().slice(0,80):'';addRegionEvent(item,'weather',day,value?{value,startDate:day}:null);}
    if(Object.hasOwn(patch,'temperature'))addRegionEvent(item,'temperature',day,patch.temperature===null||patch.temperature===''?null:{value:patch.temperature,startDate:day});
    if(Object.hasOwn(patch,'indoorTemperature'))addRegionEvent(item,'indoorTemperature',day,patch.indoorTemperature===null||patch.indoorTemperature===''?null:{value:patch.indoorTemperature,startDate:day,scene:JSON.stringify([target,location.region,location.place,location.room])});
    if(Object.hasOwn(patch,'climate')) {const v=patch.climate;addRegionEvent(item,'climate',day,v===null?null:{type:v.type,...(v.type==='custom'?{min:v.min,max:v.max,weatherTypes:v.weatherTypes||[]}:{}) ,startDate:day});}
    c.saveMetadataDebounced();refresh();
}
function unlockRegionWeather(id,field) {
    const c=requireChat(),snapshot=state(),data=chatData(c),day=snapshot.storyDate;
    if(!weatherEngine?.hasRegion(id) || !['location','weather','temperature','indoorTemperature'].includes(field))throw new Error('锁定类型无效');
    data.weatherRegionManual??={};const item=data.weatherRegionManual[id]??={};addRegionEvent(item,field,day,null);
    if(field==='location') {const prior=activeRegionBinding(data.weatherRegionCurrent,day,id);if(prior?.id===id){data.weatherRegionCurrent??=[];data.weatherRegionCurrent.push({startDate:day,value:{sourceId:prior.sourceId,id:prior.sourceId,startDate:day}});}}
    c.saveMetadataDebounced();refresh();
}
const INTIMACY_HISTORY_MODES=new Set(['local','smart']),INTIMACY_HISTORY_SMART_SEGMENT=1600,INTIMACY_HISTORY_SMART_FLOOR=12000,INTIMACY_HISTORY_LOCAL_FLOOR=20000,INTIMACY_HISTORY_BATCH_LIMIT=4800,INTIMACY_HISTORY_LOCAL_BATCH=16;
const INTIMACY_HISTORY_ERRORS={'invalid-mode':'历史回溯方式无效。','record-off':'请先打开“记录亲密”。','invalid-plan':'这次历史回溯计划已失效。',stale:'聊天、角色或连接已经变化，请重新开始历史回溯。',canceled:'历史回溯已取消。',used:'这次历史回溯计划已经使用过。','not-scanned':'请先完成历史扫描。','invalid-selection':'选择的历史楼层无效。','scan-failed':'历史扫描失败，请稍后重试。','commit-failed':'历史记录保存失败，请刷新后重试。',setup:'智能识别连接或模型设置不可用。',auth:'智能识别鉴权失败。',notfound:'智能识别服务或模型不存在。',rate:'智能识别请求过多或额度不足。',server:'上游服务异常。',http:'智能识别请求被拒绝。',network:'智能识别暂时无法连接。',timeout:'智能识别等待超时。',emptyReply:'智能识别返回内容为空。',truncated:'智能识别输出被截断。',format:'智能识别返回内容无法读取。',busy:'智能识别正在进行。',empty:'没有可识别的历史正文。',other:'智能历史识别失败。'};
function intimacyHistoryError(kind){const safe=Object.hasOwn(INTIMACY_HISTORY_ERRORS,kind)?kind:'other',error=new Error(INTIMACY_HISTORY_ERRORS[safe]);error.code=`RUCHANG_INTIMACY_HISTORY_${safe.toUpperCase().replaceAll('-','_')}`;error.reason=safe;return error;}
function intimacyHistoryErrorKind(error){
    const key=error?.reason;
    return typeof key==='string'&&Object.hasOwn(INTIMACY_HISTORY_ERRORS,key)&&error.code===`RUCHANG_INTIMACY_HISTORY_${key.toUpperCase().replaceAll('-','_')}`?key:null;
}
const INTIMACY_HIDDEN_TAGS='(?:think|thinking|thought|analysis|draft|scratchpad|reasoning|思考|思维链|推理|分析|草稿|GM笔记|GM暗线|GM调度|NEXT|CAL|character_card|character_description|world_info|lorebook|system|developer|examples?)';
function stripIntimacyHistoryHidden(value){return String(value||'').replace(/<!--[\s\S]*?-->/g,'\n').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n').replace(/`[^`\n]*`/g,' ')
    .replace(new RegExp(`<${INTIMACY_HIDDEN_TAGS}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${INTIMACY_HIDDEN_TAGS}\\s*>`,'gi'),'\n').replace(new RegExp(`<${INTIMACY_HIDDEN_TAGS}(?:\\s[^>]*)?>[\\s\\S]*$`,'gi'),'\n');}
function normalizeIntimacyHistoryText(value){return String(value||'').split('\n').filter(line=>!/^\s*(?:>|(?:assistant|system|developer)\s*:|(?:NEXT|CAL|GM笔记|GM暗线|GM调度)(?:\b|[|｜:：]))/i.test(line)).join('\n').replace(/<[^>]*>/g,' ').replace(/[ \t]+/g,' ').replace(/\n{3,}/g,'\n\n').trim();}
function cleanLocalIntimacyHistoryText(value){return normalizeIntimacyHistoryText(stripIntimacyHistoryHidden(value));}
function cleanSmartIntimacyHistoryText(value){
    const raw=stripIntimacyHistoryHidden(value),content=[...raw.matchAll(/<content(?:\s[^>]*)?>([\s\S]*?)<\/content\s*>/gi)].map(match=>match[1]);let text=content.length?content.join('\n'):raw;
    text=stripIntimacyHistoryHidden(text).replace(/<(?:status|state|scene|mise-en-scene|bbs_start|bbs_end|calendar|date-card|weather-card|状态栏|状态卡|场景卡)(?:\s[^>]*)?>[\s\S]*?<\/(?:status|state|scene|mise-en-scene|bbs_start|bbs_end|calendar|date-card|weather-card|状态栏|状态卡|场景卡)\s*>/gi,'\n');
    return normalizeIntimacyHistoryText(text.split('\n').filter(line=>!/^\s*(?:NOW|日期|时间|地点|位置|天气|气温|状态|场景)\s*[|｜:：]/i.test(line)).join('\n'));
}
function splitSmartIntimacyHistoryText(text){
    if(!text||text.length>INTIMACY_HISTORY_SMART_FLOOR)return null;if(text.length<=INTIMACY_HISTORY_SMART_SEGMENT)return [text];
    const units=text.match(/[^。！？!?；;\n]+[。！？!?；;]?|\n+/g)||[text],parts=[];let current='';
    const push=()=>{const value=current.trim();if(value)parts.push(value);current='';};
    for(let unit of units){if(/^\n+$/.test(unit)){if(current.length>INTIMACY_HISTORY_SMART_SEGMENT/2)push();continue;}unit=unit.trim();if(unit.length<=INTIMACY_HISTORY_SMART_SEGMENT){if(current&&current.length+unit.length>INTIMACY_HISTORY_SMART_SEGMENT)push();current+=unit;continue;}if(current){const room=INTIMACY_HISTORY_SMART_SEGMENT-current.length;current+=unit.slice(0,room);unit=unit.slice(room);push();}while(unit.length>INTIMACY_HISTORY_SMART_SEGMENT){parts.push(unit.slice(0,INTIMACY_HISTORY_SMART_SEGMENT));unit=unit.slice(INTIMACY_HISTORY_SMART_SEGMENT);}current=unit;}
    push();return parts.length&&parts.length<=Math.ceil(INTIMACY_HISTORY_SMART_FLOOR/INTIMACY_HISTORY_SMART_SEGMENT)?parts:null;
}
function createIntimacyHistoryController({capture,currentScope,detectLocal,requestSmart,commit}){
    const plans=new Map();let serial=0;const count=value=>Number.isInteger(value)&&value>=0?value:0,protect=value=>value===true||value===false?value:null;
    const makeId=()=>{for(let attempt=0;attempt<20;attempt++){const id=globalThis.crypto?.randomUUID?.()||`history-${Date.now().toString(36)}-${(++serial).toString(36)}-${Math.random().toString(36).slice(2)}`;if(typeof id==='string'&&id&&!plans.has(id))return id;}throw intimacyHistoryError('invalid-plan');};
    const clear=plan=>{plan.candidates=null;plan.batches=null;},cancelPlan=plan=>{if(!plan||['committed','canceled'].includes(plan.status))return false;plan.status='canceled';plan.items=[];clear(plan);return true;};
    const live=plan=>{if(plan.status==='canceled')throw intimacyHistoryError('canceled');if(currentScope(plan.mode)!==plan.scope){plan.status='stale';plan.items=[];clear(plan);throw intimacyHistoryError('stale');}};
    const progress=(fn,done,total)=>{if(typeof fn==='function')try{fn({done:Math.min(total,Math.max(0,done)),total});}catch{/* progress UI is isolated */}};
    const publicResult=plan=>({id:plan.id,items:plan.items.map(item=>({index:item.index,date:item.date,estimated:item.estimated===true})),skipped:plan.skipped,canJudge:plan.items.some(item=>item.canJudge===true)});
    const smartWork=items=>{const units=[],max=items.reduce((value,item)=>Math.max(value,item.segments.length),0);for(let segment=0;segment<max;segment++)for(const item of items)if(item.segments[segment])units.push({index:item.index,segment,text:item.segments[segment]});return units;};
    const batchesOf=units=>{const out=[];let batch=[],chars=0,indices=new Set();for(const unit of units){if(batch.length&&(batch.length>=6||chars+unit.text.length>INTIMACY_HISTORY_BATCH_LIMIT||indices.has(unit.index))){out.push(batch);batch=[];chars=0;indices=new Set();}batch.push(unit);indices.add(unit.index);chars+=unit.text.length;}if(batch.length)out.push(batch);return out;};
    const accepted=(candidate,result)=>!result||result.happened!==true||result.belongs!==true||result.dream===true&&candidate.allowDream!==true?null:{...candidate,text:undefined,segments:undefined,protection:protect(result.protection),dream:result.dream===true};
    const validSmartResponse=(response,payload)=>{if(!Array.isArray(response)||response.length!==payload.length)throw intimacyHistoryError('format');const expected=new Set(payload.map(item=>item.index)),seen=new Set();for(const item of response){if(!item||!Number.isInteger(item.index)||!expected.has(item.index)||seen.has(item.index)||typeof item.happened!=='boolean'||typeof item.dream!=='boolean'||typeof item.belongs!=='boolean'||![true,false,null].includes(item.protection))throw intimacyHistoryError('format');seen.add(item.index);}return new Map(response.map(item=>[item.index,item]));};
    const yieldHistory=()=>new Promise(resolve=>setTimeout(resolve,0));
    function plan(mode){
        if(!INTIMACY_HISTORY_MODES.has(mode))throw intimacyHistoryError('invalid-mode');for(const old of plans.values())if(['planned','scanning','scanned'].includes(old.status))cancelPlan(old);
        let snapshot;try{snapshot=capture(mode);}catch{throw intimacyHistoryError('invalid-plan');}if(!snapshot?.enabled)throw intimacyHistoryError('record-off');if(mode==='smart'&&snapshot.smartAvailable!==true)throw intimacyHistoryError('setup');const scanned=count(snapshot.scanned),prepared=[];let skipped=count(snapshot.skipped);
        for(const raw of Array.isArray(snapshot.items)?snapshot.items:[]){if(!raw||!Number.isInteger(raw.index)||raw.index<0||typeof raw.date!=='string'||typeof raw.token!=='string'){skipped++;continue;}const text=mode==='smart'?cleanSmartIntimacyHistoryText(raw.text):cleanLocalIntimacyHistoryText(raw.text),segments=mode==='smart'?splitSmartIntimacyHistoryText(text):null;if(!text||mode==='smart'&&!segments||mode==='local'&&text.length>INTIMACY_HISTORY_LOCAL_FLOOR){skipped++;continue;}prepared.push({...raw,text,segments,estimated:raw.estimated===true,allowDream:raw.allowDream===true,canJudge:raw.canJudge===true});}
        const requestBatches=mode==='smart'?batchesOf(smartWork(prepared)):[],id=makeId();
        const entry={id,mode,scope:snapshot.scope,status:'planned',scanned,skipped,candidates:prepared.map(({text,segments,...item})=>({...item,segmentCount:segments?.length||0})),batches:requestBatches.map(batch=>batch.map(item=>({index:item.index,segment:item.segment}))),items:[],promise:null};plans.set(id,entry);
        while(plans.size>20){const first=plans.keys().next().value;if(first===id)break;plans.delete(first);}return {id,requests:requestBatches.length,scanned,skipped,canJudge:prepared.some(item=>item.canJudge)};
    }
    const hydrate=entry=>{const fail=()=>{entry.status='stale';entry.items=[];clear(entry);throw intimacyHistoryError('stale');},snapshot=capture(entry.mode);if(snapshot?.scope!==entry.scope)fail();const available=new Map((Array.isArray(snapshot.items)?snapshot.items:[]).map(item=>[`${item?.index}|${item?.token}`,item])),items=[];
        for(const meta of entry.candidates){const raw=available.get(`${meta.index}|${meta.token}`),text=entry.mode==='smart'?cleanSmartIntimacyHistoryText(raw?.text):cleanLocalIntimacyHistoryText(raw?.text),segments=entry.mode==='smart'?splitSmartIntimacyHistoryText(text):null;if(!raw||raw.date!==meta.date||(raw.estimated===true)!==meta.estimated||!text||entry.mode==='local'&&text.length>INTIMACY_HISTORY_LOCAL_FLOOR||entry.mode==='smart'&&segments?.length!==meta.segmentCount)fail();items.push({...meta,text,...(entry.mode==='smart'?{segments}: {})});}return {items,localContext:snapshot.localContext||null};};
    async function perform(entry,onProgress){try{live(entry);const hydrated=hydrate(entry),candidates=hydrated.items,byCandidate=new Map(candidates.map(item=>[item.index,item])),total=entry.scanned;let done=Math.min(total,entry.skipped),found=[];progress(onProgress,done,total);
            if(entry.mode==='local'){for(let offset=0;offset<candidates.length;offset+=INTIMACY_HISTORY_LOCAL_BATCH){if(offset)live(entry);const batch=candidates.slice(offset,offset+INTIMACY_HISTORY_LOCAL_BATCH);for(const candidate of batch){const item=accepted(candidate,detectLocal(candidate,hydrated.localContext));if(item)found.push(item);}done+=batch.length;progress(onProgress,done,total);if(offset+batch.length<candidates.length)await yieldHistory();}}
            else {const units=new Map();for(const candidate of candidates)candidate.segments.forEach((text,segment)=>units.set(`${candidate.index}:${segment}`,{candidate,text}));const remaining=new Map(candidates.map(item=>[item.index,item.segments.length])),foundByIndex=new Map();
                for(let batchIndex=0;batchIndex<entry.batches.length;batchIndex++){if(batchIndex)live(entry);const refs=entry.batches[batchIndex],batch=refs.map(ref=>({ref,unit:units.get(`${ref.index}:${ref.segment}`)}));if(batch.some(item=>!item.unit))throw intimacyHistoryError('stale');const payload=batch.map(({ref,unit})=>({index:ref.index,text:unit.text})),response=await requestSmart(payload);live(entry);const byIndex=validSmartResponse(response,payload);
                    for(const {ref,unit} of batch){if(!foundByIndex.has(ref.index)){const item=accepted(unit.candidate,byIndex.get(ref.index));if(item)foundByIndex.set(ref.index,item);}const left=(remaining.get(ref.index)||1)-1;remaining.set(ref.index,left);if(left===0)done++;}progress(onProgress,done,total);}
                found=[...foundByIndex.values()];}
            live(entry);entry.items=found;entry.status='scanned';clear(entry);if(done<total)progress(onProgress,total,total);return publicResult(entry);
        }catch(error){if(entry.status!=='canceled'&&entry.status!=='stale')entry.status='failed';clear(entry);const kind=intimacyHistoryErrorKind(error);throw intimacyHistoryError(kind||'scan-failed');}}
    function scan(id,onProgress){const entry=plans.get(id);if(!entry)throw intimacyHistoryError('invalid-plan');if(entry.status==='scanned')return Promise.resolve(publicResult(entry));if(entry.status==='scanning')return entry.promise;if(entry.status==='committed')throw intimacyHistoryError('used');if(entry.status==='canceled')throw intimacyHistoryError('canceled');if(entry.status!=='planned')throw intimacyHistoryError('invalid-plan');entry.status='scanning';entry.promise=perform(entry,onProgress);return entry.promise;}
    function commitPlan(id,options={}){const entry=plans.get(id);if(!entry)throw intimacyHistoryError('invalid-plan');if(entry.status==='committed')throw intimacyHistoryError('used');if(entry.status==='canceled')throw intimacyHistoryError('canceled');if(entry.status!=='scanned')throw intimacyHistoryError('not-scanned');live(entry);const raw=Array.isArray(options?.indices)?options.indices:[],indices=[...new Set(raw)];if(indices.some(index=>!Number.isInteger(index)||!entry.items.some(item=>item.index===index)))throw intimacyHistoryError('invalid-selection');let result;try{result=commit(entry.items.filter(item=>indices.includes(item.index)),{judge:options?.judge===true,mode:entry.mode});}catch(error){const kind=intimacyHistoryErrorKind(error);throw intimacyHistoryError(kind||'commit-failed');}entry.status='committed';entry.items=[];return {days:count(result?.days),judged:count(result?.judged)};}
    return {plan,scan,cancel:id=>cancelPlan(plans.get(id)),commit:commitPlan};
}
function intimacyHistoryConnection(c,opts=settings(c)) {
    let custom=null,saved=null,signature='unavailable',ready=false;
    try {
        custom=opts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(opts.smartProfileId):null;
        saved=opts.smartProfileId&&!custom?getSavedProfile(c,opts.smartProfileId,stOpenAI):null;
        signature=smartConnectionSnapshot(opts,custom,saved);ready=opts.enabled!==false&&opts.smartEnabled===true&&typeof c.generateRaw==='function'&&typeof smartModule.requestIntimacyBatch==='function';
    } catch {signature='unavailable';}
    return {custom,saved,signature,ready};
}
function intimacyHistoryScopeKey(mode,resolvedConnection=null) {
    const c=context();if(!c?.chatId||!Array.isArray(c.chat))return '';
    const opts=settings(c),connection=resolvedConnection||intimacyHistoryConnection(c,opts),data=chatData(c),card=characterIdentity(c);
    const chatPrint=fingerprint(JSON.stringify(c.chat.map(m=>[m?.mes,m?.is_user,m?.is_system,m?.send_date,m?.swipe_id,m?.swipeId,m?.is_hidden,m?.hidden,m?.deleted,m?.isTool,m?.tool_call_id,m?.extra?.bbs_omit,m?.extra?.type,m?.extra?.is_hidden,m?.extra?.placeholder,m?.extra?.isTool,m?.role])));
    const cyclePrint=fingerprint(JSON.stringify([data.cycle,data.periodManualAnchors,card?characterProfileData(c,card,false)?.cycle:null,selectedOwner(c)]));
    const datePrint=fingerprint(JSON.stringify([data.dateMode??null,data.manualDate??null,data.manualSince??null,data.calibration??null,memoryRevision,(Array.isArray(data.smart)?data.smart:[]).map(item=>[item?.index,item?.prefix,item?.storyDate])]));
    return JSON.stringify([mode,chatKey(c),card,user_avatar??null,c.name1||'',c.name2||'',chatPrint,opts.enabled!==false,opts.intimacyRecord!==false,opts.cycleEnabled!==false,dreamAllowed(c,opts),smartControlEpoch,connection.signature,cyclePrint,datePrint]);
}
function intimacyHistoryFloor(message) {
    const extra=message?.extra;
    if(!message||message.is_system||message.is_hidden===true||message.hidden===true||message.deleted===true||message.isTool===true||message.tool===true||message.tool_call===true||message.tool_calls||message.tool_call_id||extra?.bbs_omit||extra?.is_hidden===true||extra?.hidden===true||extra?.placeholder===true||extra?.is_placeholder===true||extra?.isTool===true||extra?.tool===true||typeof message.mes!=='string')return false;
    if(typeof message.role==='string'&&['system','tool'].includes(message.role.toLowerCase()))return false;
    const kind=String(extra?.type??extra?.kind??extra?.role??'').toLowerCase();
    return !/(?:system|tool|command|placeholder)/.test(kind);
}
const dateDistance=(from,to)=>validDate(from)&&validDate(to)?Math.round((Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`))/86400000):null;
function intimacyHistoryDate(timeline,index) {
    const date=timeline?.messageDates?.[index];if(!validDate(date))return null;
    if(timeline.messageDateEstimated?.[index]!==true)return {date,estimated:false};
    const calibration=timeline.dateCalibration,gap=calibration?dateDistance(calibration.temporaryDate,calibration.actualDate):null;
    if(Number.isInteger(gap)&&Number.isInteger(calibration?.index)&&index<calibration.index){const projected=addDays(date,gap);return validDate(projected)?{date:projected,estimated:true}:null;}
    const messageEra=timeline.messageDateEra?.[index]||null,currentEra=timeline.storyEraName||null;
    return !calibration&&timeline.dateEstimated===true&&validDate(timeline.storyDate)&&messageEra===currentEra&&date<=timeline.storyDate?{date,estimated:true}:null;
}
function intimacyHistoryHandled(c,data,chatId,persona) {
    const records=(Array.isArray(data.intimacyRecords)?data.intimacyRecords:[]).filter(r=>r&&r.chat===chatId&&r.persona===persona),tokens=new Set(records.map(r=>r.token).filter(Boolean));
    const manualDays=new Set(records.filter(r=>isManualToken(r.token)&&validDate(r.date)).map(r=>r.date)),removed=new Set(Array.isArray(data.intimacyRemoved)?data.intimacyRemoved:[]),judged=new Set();
    for(const profile of profileDatas(c))for(const attempt of Array.isArray(profile.data.pregnancyAttempts)?profile.data.pregnancyAttempts:[])if(attempt?.chat===profile.chatId&&attempt.persona===profile.persona&&typeof attempt.token==='string')judged.add(attempt.token);
    return {tokens,manualDays,judged,removed,removedKey:token=>`${chatId}|${persona}|${token}`};
}
function intimacyHistoryJudgeTarget(c,s,message,date) {
    if(!validDate(s.storyDate)||!validDate(date))return {recipient:null,canJudge:false};
    const days=dateDistance(date,s.storyDate),recipient=intimacyRecipient(c,s,message),profile=recipient&&s.cycleProfiles?.[recipient];
    const canJudge=Number.isInteger(days)&&days>=0&&days<=84&&s.settings.enabled!==false&&s.settings.cycleEnabled!==false&&profile?.available&&profile.cycle?.enabled!==false&&profile.cycle?.pregnancy?.enabled===true;
    return {recipient,canJudge:!!canJudge};
}
function captureIntimacyHistory(mode) {
    const c=requireChat(),s=state(),timeline=cachedTimeline,{data,chatId,persona}=intimacyScope(c),handled=intimacyHistoryHandled(c,data,chatId,persona),items=[];let scanned=0,skipped=0;
    for(let index=0;index<c.chat.length;index++) {
        const message=c.chat[index];if(!intimacyHistoryFloor(message))continue;scanned++;
        const time=intimacyHistoryDate(timeline,index);if(!time||(validDate(s.storyDate)&&time.date>s.storyDate)){skipped++;continue;}
        const token=messageToken(message,index);
        if(handled.tokens.has(token)||handled.judged.has(token)||handled.removed.has(handled.removedKey(token))||handled.manualDays.has(time.date)){skipped++;continue;}
        const judgement=intimacyHistoryJudgeTarget(c,s,message,time.date);
        items.push({index,date:time.date,estimated:time.estimated,text:message.mes,token,allowDream:dreamAllowed(c,s.settings),canJudge:judgement.canJudge,recipient:judgement.recipient,era:timeline?.messageDateEra?.[index]||null});
    }
    const connection=intimacyHistoryConnection(c,s.settings),scope=intimacyHistoryScopeKey(mode,connection);
    return {scope,enabled:intimacyOn(s.settings),smartAvailable:connection.ready,scanned,skipped,items,...(mode==='local'?{localContext:{state:s,names:intimacyNames(c,s),dream:dreamAllowed(c,s.settings)}}:{})};
}
function detectLocalIntimacyHistory(item,scan) {
    const c=requireChat(),message=c.chat[item.index];if(!message||messageToken(message,item.index)!==item.token||!scan?.state)return null;
    const found=storyIntimacyEvent(scan.state,{...message,mes:item.text},scan.dream,scan.names);
    return found?{index:item.index,happened:true,protection:found.protection??null,dream:found.dream===true,belongs:true}: {index:item.index,happened:false,protection:null,dream:false,belongs:false};
}
async function requestSmartIntimacyHistory(items) {
    const c=requireChat(),opts=settings(c),connection=intimacyHistoryConnection(c,opts);if(!connection.ready)throw intimacyHistoryError('setup');
    const names=intimacyNames(c,state()),texts=new Map(items.map(item=>[item.index,item.text]));let result;
    try{result=await smartModule.requestIntimacyBatch(c,opts,items,connection.custom,stOpenAI,connection.saved);}catch(error){throw intimacyHistoryError(smartErrorKind(error));}
    return Array.isArray(result)?result.map(item=>({...item,belongs:item?.belongs===true&&smartIntimacyBelongs(texts.get(item.index)||'',names)})):result;
}
function commitIntimacyHistory(items,{judge,mode}) {
    const c=requireChat(),s=state(),{data,chatId,persona}=intimacyScope(c),handled=intimacyHistoryHandled(c,data,chatId,persona),days=new Set();let judged=0;
    for(const item of items) {
        const message=c.chat[item.index];if(!message||messageToken(message,item.index)!==item.token)continue;
        if(handled.tokens.has(item.token)||handled.judged.has(item.token)||handled.removed.has(handled.removedKey(item.token))||handled.manualDays.has(item.date))continue;
        if(!recordIntimacy(data,chatId,persona,{date:item.date,token:item.token,source:mode==='smart'?'smart':'story',protection:item.protection}))continue;
        handled.tokens.add(item.token);days.add(item.date);
        if(judge===true) {
            const target=intimacyHistoryJudgeTarget(c,s,message,item.date);
            if(target.canJudge&&target.recipient&&judgeFor(c,s,target.recipient,{date:item.date,token:item.token,protection:item.protection,reference:item.estimated?{index:item.index,date:item.date,era:item.era}:null,source:mode==='smart'?'smart':'story'}))judged++;
        }
    }
    if(days.size||judged){c.saveMetadataDebounced();refresh();}
    return {days:days.size,judged};
}
const intimacyHistory=createIntimacyHistoryController({capture:captureIntimacyHistory,currentScope:intimacyHistoryScopeKey,detectLocal:detectLocalIntimacyHistory,requestSmart:requestSmartIntimacyHistory,commit:commitIntimacyHistory});
const api={
    getState:state,
    planIntimacyHistory(mode='local') {return intimacyHistory.plan(mode);},
    scanIntimacyHistory(id,onProgress) {return intimacyHistory.scan(id,onProgress);},
    cancelIntimacyHistory(id) {return intimacyHistory.cancel(id);},
    commitIntimacyHistory(id,options={}) {return intimacyHistory.commit(id,options);},
    selectCycleOwner(owner) {
        const c=requireChat();selectedOwner(c);
        if(!['user','character'].includes(owner))throw new Error('档案无效');
        if(owner==='character' && (cycleModeOf(settings(c))==='regular' || !characterIdentity(c)))throw new Error('当前聊天没有可用的角色档案');
        cycleOwner=owner;view?.refresh();
    },
    saveCycleScheme(name,replaceId,owner) {
        const c=requireChat(),s=state(),root=globalData(c),clean=typeof name==='string'?name.trim():'';
        if(owner!==undefined && !['user','character'].includes(owner))throw new Error('档案无效');
        const source=owner ? s.cycleProfiles?.[owner] : {cycle:s.cycle};
        if(!source?.cycle || source.available===false)throw new Error('当前聊天没有可用的角色档案');
        if(!clean)throw new Error('请先填写方案名称。');
        if([...clean].length>40)throw new Error('方案名称最多 40 个字。');
        const list=Array.isArray(root.cycleSchemes)?root.cycleSchemes:[],replacing=replaceId!=null,index=replacing ? list.findIndex(x=>x?.id===replaceId) : -1;
        if(replacing && (index<0 || !cycleSchemes(c).some(x=>x.id===replaceId)))throw new Error('找不到这个方案，可能已被删除，请刷新后重试。');
        const normalized=clean.normalize('NFKC').toLocaleLowerCase();
        if(list.some((x,i)=>i!==index && typeof x?.name==='string' && x.name.trim().normalize('NFKC').toLocaleLowerCase()===normalized))throw new Error('已有同名方案，请换个名称，或选择更新原方案。');
        const id=index>=0 ? list[index].id : (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);
        const rev=index>=0 && Number.isSafeInteger(list[index].rev) ? list[index].rev+1 : index>=0 ? 1 : 0;
        const entry={id,name:clean,rev,snapshot:cycleSchemeSnapshot(source.cycle,source.cycle.lactation?.startMonth,cycleModeOf(s.settings))},next=[...list];
        if(index>=0)next[index]=entry;else next.push(entry);
        root.cycleSchemes=next;c.saveSettingsDebounced();
        // Updating the scheme this chat follows from its own settings keeps the chat in step.
        if(cycleBinding(c).scheme?.id===id && (owner ?? s.cycleOwner)==='user') {const {target,shared}=ownerAccess(c,true,'user');target.schemeSync=schemeMark(entry);shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();}
        refresh();return id;
    },
    applyCycleScheme(id) {
        const c=requireChat(),before=state(),{data,target,persona,shared}=ownerAccess(c,true),entry=cycleSchemes(c).find(x=>x.id===id);
        if(!entry)throw new Error('找不到这个方案，可能已被删除，请刷新后重试。');
        const mode=cycleModeOf(before.settings);
        const keepKinds=mode==='regular'||mode==='abo';
        const hadKind=Object.hasOwn(target,'kind'),savedKind=target.kind,hadSpecial=Object.hasOwn(target,'specialProfiles'),savedSpecial=target.specialProfiles;
        const snapshot=entry.snapshot;
        // Applying a scheme that does not allow pregnancy never hides an ongoing pregnancy.
        const owner=selectedOwner(c),hold=holdPregnancySwitch(target,snapshot);
        const active=hold && !!(before.cycleInfo?.pregnancy || before.cycle.pregnancy?.story || before.cycle.pregnancy?.registration
            || currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona,owner==='user' ? data.cycle?.pregnancy?.conceivedDate : target.pregnancy?.conceivedDate));
        const month=applyCycleSchemeSnapshot(target,snapshot),root=lactationRecord(data,c,persona);
        if(hold && owner==='user'){target.pregnancy.enabled=true;target.pregnancyOffPending=true;}
        else if(active)target.pregnancy.enabled=true;
        if(keepKinds) {if(hadKind)target.kind=savedKind;else delete target.kind;if(hadSpecial)target.specialProfiles=savedSpecial;else delete target.specialProfiles;}
        const identity=before.cycle.pregnancy.story?.identity || currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona,data.cycle?.pregnancy?.conceivedDate);
        const saved=relevantLactation(root,identity);
        if(saved?.enabled===true && lactationTiming({...saved,startMonth:month},before.cycleInfo?.pregnancy,before.cycle.lactation.postpartum,before.cycle.lactation.available).active===before.cycle.lactation.active) {
            if(root!==saved)putLactation(data,c,{...root,inferred:{...saved,startMonth:month}},persona);
            else putLactation(data,c,{...saved,startMonth:month},persona);
        }
        putLactationPreference(data,c,month,persona);c.saveMetadataDebounced();
        shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();
        if(persona===user_avatar && selectedOwner(c)==='user')writeBackScheme(c,{pregnancy:typeof snapshot.pregnancy?.enabled==='boolean' ? snapshot.pregnancy.enabled : 'keep'});
        refresh();
    },
    deleteCycleScheme(id) {
        const c=context(),root=globalData(c),list=Array.isArray(root.cycleSchemes)?root.cycleSchemes:[],wasDefault=cycleBinding(c).defaultScheme?.id===id;
        if(!cycleSchemes(c).some(x=>x.id===id))throw new Error('找不到这个方案，可能已被删除，请刷新后重试。');
        root.cycleSchemes=list.filter(x=>x?.id!==id);
        writeBindings(c,b=>{for(const map of [b.defaults,b.cards])for(const [k,v] of Object.entries(map))if(v===id)delete map[k];if(wasDefault)b.defaults[ANY_PERSONA]=null;});
        refresh();
    },
    // Remove any scheme from the full list; cards go back to the current default, while deleting
    // that default leaves it explicitly unset. Preferences already copied into chats stay as they are.
    removeCycleScheme(id) {
        const c=context(),root=globalData(c),list=Array.isArray(root.cycleSchemes)?root.cycleSchemes:[],wasDefault=cycleBinding(c).defaultScheme?.id===id;
        if(!allSchemes(c).some(x=>x.id===id))throw new Error('找不到这个方案，可能已被删除，请刷新后重试。');
        root.cycleSchemes=list.filter(x=>x?.id!==id);
        writeBindings(c,b=>{for(const map of [b.defaults,b.cards])for(const [k,v] of Object.entries(map))if(v===id)delete map[k];if(wasDefault)b.defaults[ANY_PERSONA]=null;});
        refresh();
    },
    setDefaultCycleScheme(id) {
        const c=context();
        if(id!==null && !allSchemes(c).some(x=>x.id===id))throw new Error('找不到这个方案，可能已被删除，请刷新后重试。');
        const before=cycleModeOf(settings(c));
        writeBindings(c,b=>{b.defaults[ANY_PERSONA]=id;});
        if(cycleModeOf(settings(c))!==before)cycleOwner='user';
        refresh();
    },
    setCardCycleScheme(id) {
        const c=requireChat(),avatar=characterIdentity(c);
        if(!avatar)throw new Error('群聊和没有角色卡的聊天跟随默认方案。');
        if(id!==null && !allSchemes(c).some(x=>x.id===id))throw new Error('找不到这个方案，可能已被删除，请刷新后重试。');
        const before=cycleModeOf(settings(c));
        writeBindings(c,b=>{if(id===null)delete b.cards[avatar];else b.cards[avatar]=id;});
        if(cycleModeOf(settings(c))!==before)cycleOwner='user';
        refresh();
    },
    // Onboarding: save "my default" in one step. Fields not on the form keep the current
    // default's values, so viewing the guide again never resets other preferences.
    setupDefaultCycle(draft) {
        const c=context(),g=globalData(c),d=draft && typeof draft==='object' ? draft : {};
        const cycleEnabled=d.cycleEnabled!==false;
        g.settings={...g.settings,onboardingDone:true,cycleEnabled};
        if(!cycleEnabled){c.saveSettingsDebounced();refresh();return null;}
        // The old mixed advanced mode stays as it is unless the guide picks another mode.
        const mode=['regular','advanced','abo','legacy'].includes(d.mode) ? d.mode : 'regular';
        const int=(v,min,max,fallback)=>Number.isInteger(v) && v>=min && v<=max ? v : fallback;
        const current=cycleBinding(c).defaultScheme;
        const player=!current && c.chatId ? state().cycleProfiles?.user?.cycle : null;
        const base=current ? cycleSchemeSnapshot(current.snapshot,current.snapshot.lactationStartMonth)
            : player ? cycleSchemeSnapshot(player,player.lactation?.startMonth) : cycleSchemeSnapshot({});
        const length=int(d.length,14,90,28);
        const snapshot={...base,mode,kind:mode==='abo'?'abo':base.kind==='abo' && mode!=='legacy'?'regular':base.kind,firstStartDay:firstStartDayOf(d.firstStartDay),length,periodLength:Math.min(int(d.periodLength,1,14,5),length-1),
            regularity:d.regularity==='irregular'?'irregular':'regular',variationDays:int(d.variationDays,1,10,cycleVariationDays(base.variationDays)),
            pregnancy:{...base.pregnancy,enabled:d.pregnancyEnabled===true}};
        if(mode==='abo' && !snapshot.abo)snapshot.abo={withPeriod:false,profiles:{}};
        const list=Array.isArray(g.cycleSchemes)?g.cycleSchemes:[],baseName='我的默认',norm=value=>String(value||'').trim().normalize('NFKC').toLocaleLowerCase();
        let name=baseName;
        if(!current) {
            const used=new Set(list.flatMap(x=>typeof x?.name==='string'?[norm(x.name)]:[]));
            for(let suffix=2;used.has(norm(name));suffix++)name=`${baseName} ${suffix}`;
        }
        let id;
        if(current) {id=current.id;replaceScheme(c,id,()=>({snapshot}));}
        else {id=globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;g.cycleSchemes=[...list,{id,name,rev:0,snapshot}];}
        writeBindings(c,b=>{b.defaults[ANY_PERSONA]=id;});
        cycleOwner='user';
        c.saveSettingsDebounced();refresh();return id;
    },
    reloadUpdated() { reloadGuard?.reloadUpdated(); },
    getPromptView(kind,mode,owner) {
        const s=stateForRender();
        if(kind==='date')return getDatePromptView(s,mode);
        if(kind==='weather')return getWeatherPromptView(s,mode);
        if(kind==='cycle' && owner!==undefined) {
            if(!['user','character'].includes(owner))throw new Error('档案无效');
            if(!s.cycleProfiles?.[owner]?.available)return {template:'',defaultTemplate:'',actual:'',example:''};
            return getPromptView(withCycleDates({...s,cycleOwner:owner,cyclePromptDates:s.cyclePromptDates}),kind,mode);
        }
        return getPromptView(kind==='cycle'?withCycleDates({...s,cyclePromptDates:s.cyclePromptDates}):s,kind,mode);
    },
    getWeatherMonth(month) {if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month))throw new Error('月份无效');stateForRender();if(!weatherEngine)return {};if(weatherMonths.has(month))return weatherMonths.get(month);const result={};for(let day=1;day<=31;day++){const date=`${month}-${String(day).padStart(2,'0')}`;if(validDate(date))result[date]=weatherEngine.forDate(date);}if(weatherMonths.size>=12)weatherMonths.delete(weatherMonths.keys().next().value);weatherMonths.set(month,result);return result;},
    getWeatherForDate(date) {if(!validDate(date))throw new Error('日期无效');return api.getWeatherMonth(date.slice(0,7))[date] || {date,time:null,people:[]};},
    setWeatherPerson(id,patch) {if(typeof id==='string' && id.startsWith('region:'))return setRegionWeather(id,patch);const c=requireChat(), d=chatData(c);if(!validWeatherId(id)||!patch||typeof patch!=='object')throw new Error('人物或天候无效');const startDate=(Object.hasOwn(patch,'weather')||Object.hasOwn(patch,'temperature'))?state().storyDate:null;d.weatherManual??={};const item=d.weatherManual[id]??={};
        if(['region','place','room'].some(k=>Object.hasOwn(patch,k))) {const previous=item.location||{},location=Object.fromEntries(['region','place','room'].map(k=>{const value=Object.hasOwn(patch,k)?patch[k]:previous[k];return [k,typeof value==='string'?value.trim().slice(0,80):''];}));if(Object.values(location).some(Boolean))item.location=location;else delete item.location;}
        if(Object.hasOwn(patch,'weather')){const value=typeof patch.weather==='string'?patch.weather.trim().slice(0,80):'';if(value)item.weather={value,startDate:validDate(startDate)?startDate:null};else delete item.weather;}
        if(Object.hasOwn(patch,'temperature')){const value=patch.temperature;if(value===null||value==='')delete item.temperature;else if(typeof value==='number'&&Number.isFinite(value)&&value>=-90&&value<=60)item.temperature={value,startDate:validDate(startDate)?startDate:null};else throw new Error('室外温度无效');}
        if(Object.hasOwn(patch,'indoorTemperature')){const value=patch.indoorTemperature;if(value===null||value==='')delete item.indoorTemperature;else if(typeof value==='number'&&Number.isFinite(value)&&value>=-90&&value<=60){state();item.indoorTemperature={value,scene:weatherEngine?.sceneKey(id)};}else throw new Error('室内温度无效');}
        if(Object.hasOwn(patch,'climate')){const v=patch.climate, types=['auto','temperate','hot','cold','wet','dry','custom'], weatherTypes=['clear','cloudy','overcast','rain','snow','storm','fog'];if(v===null)delete item.climate;else {if(!v||!types.includes(v.type)||(v.type==='custom'&&(!Number.isFinite(v.min)||!Number.isFinite(v.max)||v.min < -90||v.max > 60||v.min>v.max))||(v.weatherTypes!==undefined&&(!Array.isArray(v.weatherTypes)||v.weatherTypes.some(x=>!weatherTypes.includes(x)))))throw new Error('气候设置无效');item.climate={type:v.type,...(v.type==='custom'?{min:v.min,max:v.max,weatherTypes:v.weatherTypes||[]}:{})};}}
        c.saveMetadataDebounced();refresh();},
    unlockWeatherPerson(id,field) {if(typeof id==='string' && id.startsWith('region:'))return unlockRegionWeather(id,field);if(!validWeatherId(id)||!['location','weather','temperature','indoorTemperature'].includes(field))throw new Error('锁定类型无效');const c=requireChat(), d=chatData(c);if(d.weatherManual?.[id])delete d.weatherManual[id][field];c.saveMetadataDebounced();refresh();},
    setWeatherDay(id,date,patch) {
        const c=requireChat();if(!validDate(date)||!validWeatherId(id))throw new Error('日期或人物无效');
        if(patch!==null&&(!patch||typeof patch!=='object'||Array.isArray(patch)))throw new Error('天候无效');
        const d=chatData(c), field=id.startsWith('region:')?'weatherRegionDays':'weatherDays',previous=d[field]?.[date]?.[id]||{}, next={...previous};
        if(patch!==null) {
            if(Object.hasOwn(patch,'weather')) {if(patch.weather!==null&&typeof patch.weather!=='string')throw new Error('天气无效');const value=patch.weather?.trim().slice(0,80);if(value)next.weather=value;else delete next.weather;}
            if(Object.hasOwn(patch,'temperature')) {const value=patch.temperature;if(value===null)delete next.temperature;else if(typeof value==='number'&&Number.isFinite(value)&&value>=-90&&value<=60)next.temperature=value;else throw new Error('室外温度无效');}
        }
        if(patch===null||(!next.weather&&next.temperature==null)) {if(d[field]?.[date]){delete d[field][date][id];if(!Object.keys(d[field][date]).length)delete d[field][date];}}
        else {d[field]??={};d[field][date]??={};d[field][date][id]=next;}
        c.saveMetadataDebounced();refresh();
    },
    // 恢复默认设置：只重置下面这些插件通用开关（白名单）。智能识别和读取记忆插件回到默认关；
    // 已关掉的“记录亲密”保持关闭，不因重置重新开始记录。连接、密钥、模型选择、模板、方案、绑定、
    // 周期模式和共享方式、梦境卡、引导状态以及所有聊天数据都不动
    resetSettings() {
        const c=context(),g=globalData(c),old=g.settings||{},next={...old};
        for(const key of RESET_KEYS){if(Object.hasOwn(defaults,key))next[key]=structuredClone(defaults[key]);else delete next[key];}
        delete next.intimacyMarks;
        next.smartEnabled=false;next.smartAutoEnabled=false;next.readMemoryPlugins=false;
        if(old.intimacyRecord===false)next.intimacyRecord=false;
        const ann=old.anniversaries && typeof old.anniversaries==='object' ? old.anniversaries : {};
        next.anniversaries={...ann,enabled:defaults.anniversaries.enabled,mode:defaults.anniversaries.mode};
        smartControlEpoch++;resetAutoSmart();
        g.settings=next;c.saveSettingsDebounced();refresh();
    },
    updateSettings(patch) {
        const c=context(),g=globalData(c),previous=g.settings.backgroundGuidance;
        // 读取范围已固定为当前一轮；旧 smartRounds 只保留作既有外发上限授权，不再接受修改或迁移。
        if(patch && Object.hasOwn(patch,'smartRounds')) {const {smartRounds:ignored,...rest}=patch;patch=rest;}
        // While a scheme is in use the cycle mode belongs to that scheme; other settings stay global.
        const bound=cycleBinding(c).scheme;
        if(bound && patch && (Object.hasOwn(patch,'advancedMode') || Object.hasOwn(patch,'aboMode'))) {
            const {advancedMode,aboMode,...rest}=patch,effective=settings(c),wanted={...effective};
            if(advancedMode!==undefined)wanted.advancedMode=advancedMode;
            if(aboMode!==undefined)wanted.aboMode=aboMode;
            if(aboMode===true)wanted.advancedMode=false;
            else if(advancedMode===true && (wanted.aboMode===true || effective.advancedMode!==true))wanted.aboMode=false;
            const mode=cycleModeOf(wanted),old=cycleModeOf(effective);
            if(mode!==old || schemeModeOf(bound.snapshot)!==mode) {
                const entry=replaceScheme(c,bound.id,old=>({snapshot:{...old.snapshot,mode}}));
                if(entry && c.chatId){const {target,shared}=ownerAccess(c,true,'user');target.schemeSync=schemeMark(entry);shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();}
                if(mode!==old)cycleOwner='user';
            }
            patch=rest;
            if(!Object.keys(patch).length){refresh();return;}
        }
        const next={...g.settings,...patch};
        if(['enabled','smartEnabled','smartAutoEnabled','smartProfileId','smartModels','weatherEnabled','weatherAuto'].some(key=>Object.hasOwn(patch||{},key)))smartControlEpoch++;
        // Distinguish explicit new choices from 0.1.24's saved mixed profiles.
        if(patch.aboMode===true)next.advancedMode=false;
        else if(patch.advancedMode===true && (next.aboMode===true || g.settings.advancedMode!==true))next.aboMode=false;
        if(cycleModeOf(next)!==cycleModeOf(g.settings))cycleOwner='user';
        if(Object.hasOwn(patch,'backgroundGuidance')) {
            if(patch.backgroundGuidance===null)delete next.backgroundGuidanceSaved;
            else if(patch.backgroundGuidance==='') {
                const custom=typeof previous==='string'?previous.trim():'';
                if(custom && custom!==DEFAULT_BACKGROUND_GUIDANCE)next.backgroundGuidanceSaved=previous;
                else if(previous==null || custom===DEFAULT_BACKGROUND_GUIDANCE)delete next.backgroundGuidanceSaved;
            }
        }
        g.settings=next;c.saveSettingsDebounced();refresh();
    },
    setPersonaBirthdayOverride(value,expectedScope) {
        const c=context(),current=readPersonaBirthdayOverride(c),scope=current.scope;
        if(expectedScope!==scope)throw new Error('玩家人设已切换，请重新选择生日。');
        if(!scope)throw new Error('当前没有稳定的玩家人设，不能保存生日。');
        if(value!==null && !validBirthdayMonthDay(value))throw new Error('生日月日无效。');
        const root=globalData(c),stored=root.personaBirthdayOverrides;
        const next=stored && typeof stored==='object' && !Array.isArray(stored) ? {...stored} : {};
        if(value===null)delete next[scope];else next[scope]={month:value.month,day:value.day};
        if(Object.keys(next).length)root.personaBirthdayOverrides=next;else delete root.personaBirthdayOverrides;
        c.saveSettingsDebounced();refresh();
    },
    setDateMode(mode) { if(!['auto','manual'].includes(mode))throw new Error('日期模式无效');const c=requireChat(), data=chatData(c), before=state();if(before.dateMode===mode)return;if(mode==='manual'){data.manualDate=validDate(before.storyDate)?before.storyDate:null;data.manualSince=c.chat.length;}data.dateMode=mode;c.saveMetadataDebounced();refresh(); },
    setStoryDate(date) { if(!date)return api.setDateMode('auto');if(!validDate(date))throw new Error('日期无效');const c=requireChat(), data=chatData(c);data.dateMode='manual';data.manualDate=date;data.manualSince=c.chat.length;c.saveMetadataDebounced();refresh(); },
    saveEvent(event) { const c=requireChat(), data=chatData(c); if (!validDate(event.date) || !String(event.title||'').trim()) throw new Error('请填写名称和有效日期'); data.events ??=[]; data.overrides ??={}; const id=event.id || `manual-${crypto.randomUUID()}`; const record={...event,id,title:String(event.title).trim(),source:event.source==='card'||event.source==='persona'?'manual':event.source||'manual'}; if (record.source==='auto' || id.startsWith('auto-') || id.startsWith('smart-')) data.overrides[id]=record; else { const i=data.events.findIndex(e=>e.id===id); if(i<0) data.events.push(record); else data.events[i]=record; } c.saveMetadataDebounced(); refresh(); },
    deleteEvent(id) { const c=requireChat(), d=chatData(c); d.events=(d.events||[]).filter(e=>e.id!==id); d.tombstones ??=[]; if (!d.tombstones.includes(id)) d.tombstones.push(id); c.saveMetadataDebounced(); refresh(); },
    updateCycle(patch) {
        const c=requireChat(),opts=settings(c),before=state(),{shared,target,data,persona}=ownerAccess(c,true);
        const {ovulationEnabled:ignoredOvulation,...currentPatch}=patch;patch=currentPatch;
        const {initialAnchor:ignoredStart,schemeSync:ignoredSync,initialAnchorDate:ignoredStartDate,pregnancyOffPending:ignoredPending,...cleanPatch}=patch;patch=cleanPatch;
        if(Object.hasOwn(patch,'firstStartDay') && patch.firstStartDay!==null && !firstStartDayOf(patch.firstStartDay))throw new Error('起算日请填 1 到 31 号。');
        if(Object.hasOwn(patch,'regularity'))patch.regularity=patch.regularity==='irregular'?'irregular':'regular';
        if(Object.hasOwn(patch,'variationDays') && (!Number.isInteger(patch.variationDays) || patch.variationDays<1 || patch.variationDays>10))throw new Error('波动天数请填 1 到 10 的整数。');
        const pregnancySwitch=Object.hasOwn(patch.pregnancy || {},'enabled') && patch.pregnancy.enabled!==target.pregnancy?.enabled;
        if(pregnancySwitch)delete target.pregnancyOffPending;
        const mode=cycleModeOf(opts);
        if(mode==='regular' || mode==='abo') {delete patch.kind; delete patch.specialProfiles;}
        if(mode==='regular' || mode==='advanced')delete patch.abo;
        if(Object.hasOwn(patch,'kind') && effectiveCycleKind(mode,patch.kind)!==patch.kind)throw new Error('周期类型无效');
        const inputAbo=patch.abo,aboPatch=Object.hasOwn(patch,'abo') ? mergeAboPatch(target.abo,inputAbo,validDate) : null;
        if(aboPatch) {
            const {abo:ignored,...remaining}=patch;patch=remaining;
            if(['role','scent','withPeriod','profiles'].some(k=>Object.hasOwn(inputAbo,k)))patch={...patch,abo:aboPatch.preferences};
        }
        let metadataChanged=false;
        const previousLactation=lactationRecord(data,c,persona);
        const activeKind=effectiveCycleKind(mode,patch.kind ?? target.kind);
        const activeRole=patch.abo?.role || before.cycle.abo?.role || target.abo?.role || (before.cycleOwner==='user'?'omega':'alpha');
        const incomingAboAnchor=inputAbo?.profiles?.[activeRole]?.anchorDate;
        const currentAboAnchor=target.abo?.profiles?.[activeRole]?.anchorDate ?? null;
        const specialAnchor=activeKind==='abo' ? (incomingAboAnchor!==currentAboAnchor ? incomingAboAnchor : undefined)
            : activeKind==='custom' ? patch.specialProfiles?.custom?.anchorDate : undefined;
        const periodAnchor=Object.hasOwn(patch,'anchorDate') ? patch.anchorDate : specialAnchor;
        if(previousLactation?.postpartum && validDate(periodAnchor) && periodAnchor<previousLactation.birthDate)
            throw new Error('经期开始日不能早于宝宝出生那天');
        if(periodAnchor!==undefined && (periodAnchor===null || validDate(periodAnchor))) {
            data.periodManualAnchors=(data.periodManualAnchors||[]).filter(x=>x.persona!==persona);
            if(validDate(periodAnchor))data.periodManualAnchors.push({persona:persona,date:periodAnchor});
            metadataChanged=true;
        }
        if(Object.hasOwn(patch,'lactation')) {
            const value=patch.lactation;
            if(!value || typeof value!=='object' || (Object.hasOwn(value,'enabled') && typeof value.enabled!=='boolean')
                || (Object.hasOwn(value,'description') && typeof value.description!=='string'))throw new Error('泌乳状态无效，请重新填写');
            if(Object.hasOwn(value,'startMonth') && (!Number.isInteger(value.startMonth) || value.startMonth<0 || value.startMonth>10))
                throw new Error('开始孕月请填 0 到 10 的整数，0 表示立即生效。');
            if(!before.cycle.lactation.available)throw new Error('现在还不能设置泌乳');
            const root=lactationRecord(data,c,persona),pregnancyKey=before.cycle.pregnancy.story?.identity || currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona,data.cycle?.pregnancy?.conceivedDate);
            const saved=relevantLactation(root,pregnancyKey);
            const preferred=lactationPreference(data,c,persona);
            const startMonth=Object.hasOwn(value,'startMonth') ? value.startMonth
                : value.enabled===true && saved?.enabled!==true && preferred!==null ? preferred
                : lactationTiming(saved,null,!!saved?.postpartum,true).startMonth;
            const next={...saved,pregnancyKey:saved?.postpartum ? null : pregnancyKey,postpartum:!!saved?.postpartum,
                enabled:Object.hasOwn(value,'enabled') ? value.enabled : !!saved?.enabled,
                description:Object.hasOwn(value,'description') ? value.description.trim().slice(0,160) : saved?.description || '',
                startMonth};
            if(pregnancyKey && root && (root.postpartum || root.pregnancyKey!==pregnancyKey))putLactation(data,c,{...root,inferred:next},persona);
            else putLactation(data,c,next,persona);
            if(Object.hasOwn(value,'startMonth'))putLactationPreference(data,c,startMonth,persona);
            metadataChanged=true;
            const {lactation:ignored,...remaining}=patch;patch=remaining;
        }
        const saved=lactationRecord(data,c,persona);
        if(saved?.postpartum && !saved.periodResumed && validDate(periodAnchor) && periodAnchor>=saved.birthDate) {
            putLactation(data,c,{...saved,periodResumed:true},persona);metadataChanged=true;
        }
        if (patch.pregnancy) {
            const old=before.cycle.pregnancy;
            if (old?.conceivedDate && patch.pregnancy.conceivedDate===null) {resetPregnancy(data,c.chat,profileChatKey(data,c),persona);putLactation(data,c,null,persona);metadataChanged=true;}
            const {registration:ignored,story:ignoredStory,lastKnownDate:ignoredLastKnownDate,lossPlan:ignoredLossPlan,...pregnancy}=patch.pregnancy;
            patch={...patch,pregnancy:{...pregnancy,conceivedDate:shared ? (target.pregnancy?.conceivedDate ?? null)
                : patch.pregnancy.conceivedDate===null && !old?.registration ? null : (target.pregnancy?.conceivedDate || null)}};
        }
        if (opts.enabled && opts.cycleEnabled && !Object.hasOwn(patch,'enabled') && ['notice','care'].includes(patch.mode)) patch={...patch,enabled:true};
        if(patch.specialProfiles && typeof patch.specialProfiles==='object') {
            const value=patch.specialProfiles.custom;
            const {specialProfiles:ignored,...remaining}=patch;patch=remaining;
            if(value && typeof value==='object' && !Array.isArray(value)) {
                const safe=Object.fromEntries(['anchorDate','length','stages'].filter(k=>Object.hasOwn(value,k)).map(k=>[k,k==='stages' && Array.isArray(value[k]) ? value[k].map(stage=>Object.fromEntries(['name','days','description','fertile'].filter(field=>Object.hasOwn(stage || {},field)).map(field=>[field,stage[field]]))) : value[k]]));
                patch={...patch,specialProfiles:{...target.specialProfiles,custom:{...target.specialProfiles?.custom,...safe}}};
            }
        }
        const targetChanged=Object.keys(patch).length>0;
        if(targetChanged)Object.assign(target,patch);
        if(aboPatch && Object.keys(aboPatch.manual).length) {writeAboManual(data,persona,aboPatch.manual);metadataChanged=true;}
        const revision=messageRevision,tail=tailSignature(c);
        if(targetChanged)shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();
        if(metadataChanged)c.saveMetadataDebounced();
        if(persona===user_avatar && before.cycleOwner==='user')writeBackScheme(c,{pregnancy:pregnancySwitch ? 'visible' : 'keep'});
        const unchanged=revision===messageRevision && tailSignature(context())===tail;
        publishState(state(unchanged?before:null));
    },
    getConnections() { let profiles=[]; try { profiles=context().ConnectionManagerRequestService.getSupportedProfiles().map(p=>({id:p.id,name:p.name})); } catch { /* 酒馆连接不可用时仍列出独立接口 */ } return [...profiles,...customConnections.list().map(({id,name})=>({id,name}))]; },
    listModels(profileId) { return listModels(context(),String(profileId || ''),customConnections,stOpenAI); },
    listCustomConnections() { return customConnections.list(); },
    saveCustomConnection(data) { const id=customConnections.save(data); refresh(); return id; },
    deleteCustomConnection(id) { customConnections.delete(id); refresh(); },
    async recognizeOnce() { return runSmartRecognition(false); },
    // 测试智能识别连接：走所选连接和实际生效的模型，只发一段固定的合成短文，不带聊天、卡设或人设；
    // 不写任何记录、不改主模型、不自动重试。点着时再点无效；设置或连接中途变了，结果作废
    async testSmartConnection() {
        if(smartTesting)return {status:'busy'};
        const c=context(),opts=settings(c);
        if(opts.enabled===false || opts.smartEnabled!==true)return {status:'off'};
        const epoch=smartControlEpoch;smartTesting=1;
        let out;
        try {
            let custom=null,saved=null;
            custom=opts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(opts.smartProfileId):null;
            saved=opts.smartProfileId&&!custom?getSavedProfile(c,opts.smartProfileId,stOpenAI):null;
            const connection=smartConnectionSnapshot(opts,custom,saved);
            out=await testSmartConnection(c,opts,custom,stOpenAI,saved);
            if(out?.status==='failed')out={status:'failed',reason:out.reason||smartErrorKind(out.message)};
            const nowOpts=settings(context());
            let nowCustom=null,nowSaved=null;
            try{nowCustom=nowOpts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(nowOpts.smartProfileId):null;nowSaved=nowOpts.smartProfileId&&!nowCustom?getSavedProfile(context(),nowOpts.smartProfileId,stOpenAI):null;}catch{}
            if(smartControlEpoch!==epoch || smartConnectionSnapshot(nowOpts,nowCustom,nowSaved)!==connection)out={status:'stale'};
        } catch (error) {
            out={status:'failed',reason:smartErrorKind(error)};
        } finally { smartTesting=0; }
        return out;
    },
    // 验孕棒：上帝视角，只读已判过的结果，不抽、不写、不进剧情
    tryPregnancy() {const c=requireChat(),s=state(),{data,persona}=ownerAccess(c,false);return tryManualPregnancy(data,c.chat,profileChatKey(data,c),persona,s.cycle,s.settings,s.storyDate,null,selectedOwner(c),{records:intimacyOn(s.settings)?currentIntimacy(c):[]});},
    // 查看判定：近 12 周的亲密记录和实际生效的判定，不含怀孕与否和随机数；“记录亲密”关着时不列出
    pregnancyDetails() {
        const c=requireChat(),s=state(),{data,persona}=ownerAccess(c,false);
        if(!intimacyOn(s.settings))return {status:'record-off',days:[]};
        return pregnancyDetails(data,c.chat,profileChatKey(data,c),persona,s.cycle,s.settings,s.storyDate,currentIntimacy(c));
    },
    // 月历上补记一次亲密：记在这一天；允许怀孕的那份档案按这一天固定的数判一次（同一天已判过就取较高的概率）
    addIntimacy(date) {
        const c=requireChat(),s=state();
        if(!intimacyOn(s.settings))throw new Error('先打开“记录亲密”。');
        if(!validDate(date))throw new Error('日期无效');
        if(validDate(s.storyDate) && date>s.storyDate)throw new Error('只能补记剧情今天和以前的日子。');
        const {data,chatId,persona}=intimacyScope(c),token=addManualIntimacy(data,chatId,persona,date);
        judgeFor(c,s,intimacyRecipient(c,s,null,true),{date,token,protection:null,reference:s.storyReference||null,source:'manual'});
        c.saveMetadataDebounced();refresh();return token;
    },
    // 删掉这一天的亲密记录（认错了）：这一天的怀孕判定一并撤掉，原消息还在也不再算
    removeIntimacy(date) {
        const c=requireChat();
        if(!validDate(date))throw new Error('日期无效');
        const {data,chatId,persona}=intimacyScope(c),tokens=removeIntimacyDay(data,c.chat,chatId,persona,date,legacyIntimacy(c));
        if(!tokens.length)return false;
        const drop=new Set(tokens);
        for(const p of profileDatas(c)) {
            const mine=a=>a && a.chat===p.chatId && a.persona===p.persona && drop.has(a.token);
            if(!(p.data.pregnancyAttempts||[]).some(mine))continue;
            p.data.pregnancyAttempts=p.data.pregnancyAttempts.filter(a=>!mine(a));
            const marks=tokens.filter(t=>!isManualToken(t)).map(t=>`${p.chatId}:${p.persona}:${t}`);
            if(marks.length)p.data.pregnancyBlocked=[...new Set([...(p.data.pregnancyBlocked||[]),...marks])];
        }
        c.saveMetadataDebounced();refresh();return true;
    },
    // 这张卡写明了梦里的亲密会留在现实：只对这张角色卡生效
    setCardDream(on) {
        const c=requireChat(),id=characterIdentity(c);
        if(!id)throw new Error('群聊和没有角色卡的聊天不能单独设置。');
        const g=globalData(c),list=dreamCardsOf(g.settings).filter(x=>x!==id);
        g.settings={...g.settings,intimacyDreamCards:on===true?[...list,id]:list};
        c.saveSettingsDebounced();refresh();
    },
    registerPregnancy(weeks,days) {
        const c=requireChat(),s=state(),{data,persona}=ownerAccess(c,true),root=lactationRecord(data,c,persona);
        const oldKey=s.cycle.pregnancy.story?.identity || currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona,data.cycle?.pregnancy?.conceivedDate);
        const saved=relevantLactation(root,oldKey);
        registerPregnancy(data,c.chat,profileChatKey(data,c),persona,s.storyDate,weeks,days,s.storyReference||null);
        if(oldKey && saved && !saved.postpartum)putLactation(data,c,{...saved,pregnancyKey:currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona)},persona);
        else if(root)putLactation(data,c,null,persona);
        c.saveMetadataDebounced();refresh();
    },
    registerPregnancyMonths(months) {
        const c=requireChat(),s=state(),{data,persona}=ownerAccess(c,true),root=lactationRecord(data,c,persona);
        const oldKey=s.cycle.pregnancy.story?.identity || currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona,data.cycle?.pregnancy?.conceivedDate);
        const saved=relevantLactation(root,oldKey);
        registerPregnancyMonths(data,c.chat,profileChatKey(data,c),persona,s.storyDate,months,s.storyReference||null);
        if(oldKey && saved && !saved.postpartum)putLactation(data,c,{...saved,pregnancyKey:currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona)},persona);
        else if(root)putLactation(data,c,null,persona);
        c.saveMetadataDebounced();refresh();
    },
    endPregnancy(kind='cancel') {
        const c=requireChat(),s=state(),{data,persona}=ownerAccess(c,true);
        if(!['birth','cancel','loss'].includes(kind))throw new TypeError();
        if(kind!=='cancel' && (!s.cycleInfo?.pregnancy || !validDate(s.storyDate)))throw new Error('当前没有进行中的孕期');
        if(kind==='loss') {recordLoss(c,data,persona,s.storyDate);c.saveMetadataDebounced();refresh();return;}
        const root=lactationRecord(data,c,persona),pregnancyKey=s.cycle.pregnancy.story?.identity || currentPregnancyIdentity(data,c.chat,profileChatKey(data,c),persona,data.cycle?.pregnancy?.conceivedDate);
        const saved=relevantLactation(root,pregnancyKey);
        resetPregnancy(data,c.chat,profileChatKey(data,c),persona);
        if(kind==='birth')putLactation(data,c,{postpartum:true,periodResumed:false,birthDate:s.storyDate,pregnancyKey:null,enabled:!!saved?.enabled,description:saved?.description || '',startMonth:s.cycle.lactation.startMonth},persona);
        else if(root?.inferred?.pregnancyKey===pregnancyKey && pregnancyKey) {const {inferred:ignored,...preserved}=root;putLactation(data,c,preserved,persona);}
        else if(root?.postpartum && pregnancyKey)putLactation(data,c,root,persona);
        else putLactation(data,c,null,persona);
        c.saveMetadataDebounced();refresh();
    },
    // 撤销还没发生的孕期意外：这一胎不再安排
    dismissPregnancyLoss() {
        const c=requireChat(),s=state(),{data,persona}=ownerAccess(c,true);
        const identity=s.cycle.pregnancy?.lossPlan?.identity;
        if(typeof identity!=='string' || !identity)return false;
        dismissLoss(data,profileChatKey(data,c),persona,identity);c.saveMetadataDebounced();refresh();return true;
    },
};

function onChatChanged() { messageRevision++;const c=context(); climateGeneration=null;resetAutoSmart();observedChat=chatKey(c); observedCount=c.chat.length; requestCheck=null; requestCheckChat=null; activeRequest=null; refresh(); }
function expectedFor(s) { return expectedLines(s,(kind,mode,profile)=>kind==='date' ? getDatePromptView(s,mode) : kind==='weather'?getWeatherPromptView(s,mode):getPromptView(withCycleDates(profile ? {...s,...profile,cycleOwner:profile.id,cyclePromptDates:s.cyclePromptDates} : {...s,cyclePromptDates:s.cyclePromptDates}),kind,mode)); }
function showRequestCheck() { try { view?.refresh(); } catch { /* 核对结果不能影响生成 */ } }
function onGenerationStarted(type,options,dryRun) {
    const c=context();
    beginAutoGeneration(c,type,options,dryRun);
    climateGeneration=!dryRun && type!=='quiet' && !options?.quiet_prompt && !recognizing && ['normal','regenerate','swipe','continue','group_chat'].includes(type)
        ? {chat:chatKey(c),collecting:true,captured:false,hints:[]} : null;
    const refreshed=refresh();
    if (dryRun || type==='quiet' || options?.quiet_prompt || !['normal','regenerate','swipe','continue','group_chat'].includes(type)) { activeRequest=null; return; }
    try {
        const c=context(), s=refreshed, event=c.eventTypes.GENERATE_AFTER_DATA;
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
    if(climateGeneration?.chat===chatKey(context()))climateGeneration.collecting=false;
    try {
        const c=context(), active=activeRequest;
        if (!active || dryRun || recognizing || active.chat!==chatKey(c) || active.api!==c.mainApi) return;
        activeRequest=null;
        if (active.ambiguous) return;
        const s=state(); requestCheck=checkAssembled(expectedFor(s),data,c.mainApi,true);
        showRequestCheck();
    } catch { activeRequest=null; requestCheck={date:'unknown',cycle:'unknown',anniversaries:'unknown'}; showRequestCheck(); }
}
function onWorldInfoActivated(entries) {
    const c=context(),opts=settings(c),run=climateGeneration;
    if(!run?.collecting || run.captured || run.chat!==chatKey(c) || recognizing || !opts.enabled || !opts.weatherEnabled || !opts.weatherAuto || !Array.isArray(entries))return;
    run.captured=true;
    try {run.hints=worldClimateHints(entries.filter(e=>e && e.disabled!==true && e.disable!==true));} catch {run.hints=[];}
    if(run.hints.length)refresh();
}
function onNewMessage(index,type,fromUser) {
    messageRevision++;const c=context(), key=chatKey(c), n=Number(index);
    if (key!==observedChat) { observedChat=key; observedCount=c.chat.length; refresh(); return; }
    const m=c.chat[n];
    if (Number.isInteger(n) && n>=observedCount && n===c.chat.length-1 && m && !!m.is_user===fromUser) {
        const s=state(),dream=dreamAllowed(c,s.settings),unrecorded=!intimacyOn(s.settings);
        // 亲密记录先记（只在真的新发了一条时；翻页、重新生成、继续写不另记），再看要不要判怀孕
        const recorded=recordStoryIntimacy(c,s,n,m,type,dream);
        if(cycleModeOf(s.settings)==='regular') {
            const changed=considerPregnancy(chatData(c),c.chat,profileChatKey(chatData(c),c),user_avatar,s.cycle,s.settings,s.storyDate,n,type,{dream,unrecorded,names:intimacyNames(c,s)});
            if(changed||recorded)c.saveMetadataDebounced();
            observedCount=c.chat.length;if(changed||recorded)refresh();else publishState(s);return;
        }
        const profiles=s.cycleProfiles;
        const recipient=intimacyRecipient(c,s,m);
        const access=recipient && profiles[recipient] && profiles[recipient].available && profiles[recipient].cycle.enabled!==false && profiles[recipient].cycle.pregnancy?.enabled===true ? ownerAccess(c,true,recipient) : null;
        const changed=!!access && considerPregnancy(access.data,c.chat,profileChatKey(access.data,c),access.persona,profiles[recipient].cycle,s.settings,s.storyDate,n,type,{dream,unrecorded,names:intimacyNames(c,s)});
        if (changed||recorded) c.saveMetadataDebounced();
        observedCount=c.chat.length;if(changed||recorded)refresh();else publishState(s);return;
    }
    observedCount=c.chat.length; refresh();
}
function init() {
    const c=context(); globalData(c); observedChat=chatKey(c); observedCount=c.chat.length; view=uiModule.mountUI(api);
    globalThis.window?.addEventListener?.('st-baibai-book:ready',onMemoryChanged);
    globalThis.window?.addEventListener?.('st-baibai-book:changed',onMemoryChanged);
    let extensionName=''; try { extensionName=decodeURIComponent(new URL(import.meta.url).pathname.split('/').at(-2) || ''); } catch { /* 不确定扩展目录时不会自动刷新 */ }
    const notifyUpdate=(status,onReload,onLater)=>{
        if(typeof uiModule.notifyUpdate==='function') {try{const pending=uiModule.notifyUpdate(status,onReload,onLater);pending?.catch?.(()=>{if(status==='confirm')onLater?.();});return;}catch{/* 旧版界面退回酒馆提示 */}}
        if(status==='confirm'){if(globalThis.confirm?.('潮汐月信已更新，现在刷新可能丢失未保存内容。立即刷新吗？'))onReload?.();else onLater?.();}
        else if(globalThis.toastr?.info) globalThis.toastr.info(status==='available'?'潮汐月信有可用更新，可在酒馆扩展管理中更新。':'潮汐月信已更新，正在等待当前工作完成。','潮汐月信',{timeOut:5000});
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
    if (c.eventTypes.MESSAGE_RECEIVED) c.eventSource.on(c.eventTypes.MESSAGE_RECEIVED,(index,type)=>{
        const before=context(),sameChat=!!before&&chatKey(before)===observedChat,previousCount=observedCount;
        onNewMessage(index,type,false);
        if(sameChat)maybeAutoTrigger(context(),index,'received',type,previousCount);
    });
    if (c.eventTypes.MESSAGE_DELETED) c.eventSource.on(c.eventTypes.MESSAGE_DELETED,()=>{ messageRevision++;const now=context();observedCount=now.chat.length;if(now.chatId){const d=chatData(now);if(d.dateMode==='manual' && Number.isInteger(d.manualSince) && d.manualSince>now.chat.length){d.manualSince=now.chat.length;now.saveMetadataDebounced();}}refresh(); });
    if (c.eventTypes.PERSONA_CHANGED) c.eventSource.on(c.eventTypes.PERSONA_CHANGED,()=>{messageRevision++;resetAutoSmart();requestCheck=null;requestCheckChat=null;activeRequest=null;refresh();});
    if (c.eventTypes.GENERATION_STARTED) c.eventSource.on(c.eventTypes.GENERATION_STARTED,onGenerationStarted);
    if (c.eventTypes.WORLD_INFO_ACTIVATED) c.eventSource.on(c.eventTypes.WORLD_INFO_ACTIVATED,onWorldInfoActivated);
    if(c.eventTypes.GENERATION_ENDED) c.eventSource.on(c.eventTypes.GENERATION_ENDED,()=>{activeRequest=null;if(climateGeneration)climateGeneration.collecting=false;refreshLateMessage();onAutoGenerationEnded(context());});
    if(c.eventTypes.GENERATION_STOPPED) c.eventSource.on(c.eventTypes.GENERATION_STOPPED,()=>{activeRequest=null;if(climateGeneration)climateGeneration.collecting=false;refreshLateMessage();onAutoGenerationStopped(context());});
    if(c.eventTypes.CHARACTER_MESSAGE_RENDERED) c.eventSource.on(c.eventTypes.CHARACTER_MESSAGE_RENDERED,(index,type)=>{refreshLateMessage();maybeAutoTrigger(context(),index,'rendered',type);});
    if(c.eventTypes.USER_MESSAGE_RENDERED) c.eventSource.on(c.eventTypes.USER_MESSAGE_RENDERED,refreshLateMessage);
    if(c.eventTypes.MORE_MESSAGES_LOADED)c.eventSource.on(c.eventTypes.MORE_MESSAGES_LOADED,refreshStoryCard);
    for(const key of ['MESSAGE_EDITED','MESSAGE_UPDATED']) {
        if(c.eventTypes[key]) c.eventSource.on(c.eventTypes[key],()=>{messageRevision++;refresh();});
    }
    if(c.eventTypes.MESSAGE_SWIPED) c.eventSource.on(c.eventTypes.MESSAGE_SWIPED,(index)=>{messageRevision++;refresh();maybeAutoTrigger(context(),index,'swiped');});
    refresh();
}
if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
