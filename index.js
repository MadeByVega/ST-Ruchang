import { user_avatar } from '/scripts/personas.js';
import * as stUser from '/scripts/user.js';
import * as stScript from '/script.js';
import * as stGroup from '/scripts/group-chats.js';
import * as stExtensions from '/scripts/extensions.js';
import * as stOpenAI from '/scripts/openai.js';
import * as uiModule from './ui.js?v=0.1.51-beta.5';
import { getCycleInfo, projectAutomaticCycleDate, buildInjection, getPromptView, lactationTiming, cycleModeOf, effectiveCycleKind, intimacyEvent, pregnancyOpportunityEvent, intimacyOf, intimacyBelongs, smartIntimacyBelongs, cardBirthday } from './cycle.js?v=0.1.51-beta.5';
import { addDays, deriveTimeline, deriveTimelineWithMessageDates, openingTimeConstraint, openingFirstDate, memoryFirstDate, recentFirstDate, fingerprint, messagesHashPrefixes, legacyFoldMatches, validDate, stripHiddenSceneBlocks, bbsEndTimeAnchor } from './timeline.js?v=0.1.51-beta.5';
import { defaults, settings as storedSettings, globalData, chatData, cycleData, characterProfileData, characterCycleData, readAboManual, writeAboManual, mergeAboPatch, detectAboStory, extractAboTableSchema, parseAboCard } from './storage.js?v=0.1.51-beta.5';
import * as smartModule from './smart.js?v=0.1.51-beta.5';
import { createCustomConnections } from './custom-connections.js?v=0.1.51-beta.5';
import { currentPregnancySnapshot, currentPregnancyIdentity, changePregnancyNotice, detectStoryPregnancy, hasSuspectedStoryPregnancy, resetPregnancy, registerPregnancy, registerPregnancyMonths, considerPregnancy, judgeIntimacy, tryManualPregnancy, pregnancyDetails, pregnancyOpportunityOwner, pregnancyLossPlan, lossDismissed, dismissLoss, lossAnnounced, announceLoss, messageToken, intimacyRecords, intimacyDays, recordIntimacy, addManualIntimacy, removeIntimacyDay, isManualToken } from './pregnancy.js?v=0.1.51-beta.5';
import { getDatePromptView } from './date-prompt.js?v=0.1.51-beta.5';
import { createUpdateReloadGuard } from './update-reload.js?v=0.1.51-beta.5';
import { expectedLines, checkAssembled } from './request-check.js?v=0.1.51-beta.5';
import { createUpdateChecker } from './update-check.js?v=0.1.51-beta.5';
import { listModels, getSavedProfile } from './models.js?v=0.1.51-beta.5';
import { deriveWeatherEngine, getWeatherPromptView, principalWeatherNames, worldClimateHints, weatherRegionId, cardResidenceRegion, fixedSceneFields, openingLocationOf, openingLocationFromScene } from './weather-context.js?v=0.1.51-beta.5';
import * as memorySource from './memory-source.js?v=0.1.51-beta.5';
import { cycleSchemeSnapshot, applyCycleSchemeSnapshot, schemeModeOf, firstStartDayOf, firstStartDate } from './cycle-schemes.js?v=0.1.51-beta.5';
const readMemoryScene=memorySource.readMemoryScene;

const {recognize,testSmartConnection,buildSmartStatusRows,smartFailureKind,smartFailureText,CUSTOM_PREFIX}=smartModule;
// The version belongs to the running code, not to the currently selected reply.
const PLUGIN_VERSION='0.1.51-beta.5';
// One stable account-scoped id for the "smart recognition is now either/or" notice.
// It intentionally contains no version, chat, card or persona identity.
const RECOGNITION_UPDATE_SEEN='anniversary-birthdays-v2';
const context = () => SillyTavern.getContext();
const customConnections=createCustomConnections(context,()=>stUser.accountsEnabled && !stUser.currentUser ? null : (stUser.getCurrentUserHandle?.() || stUser.currentUser?.handle || 'default-user'));
const hashMessages = c => prefixOf(c.chat);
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
const PLAYER_PREGNANCY_FIELDS=['pregnancyRegistrations','pregnancyManual','pregnancyAttempts','pregnancyLegacySuppressed','pregnancyRevealLinks','lactationStates','lactationPreferences','intimacyRecords'];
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
function intimacyRecipient(c,s,m=null,manual=false,sceneDream=undefined) {
    if(cycleModeOf(s.settings)==='regular')return 'user';
    const profiles=s.cycleProfiles,user=profiles.user,character=profiles.character;
    const enabled=p=>p.available && p.cycle.enabled!==false && p.cycle.pregnancy?.enabled===true;
    const explicit=m ? pregnancyOpportunityOwner(m,{user:user.name,character:character.available?character.name:''},{dream:dreamAllowed(c,s.settings),sceneDream}) : null;
    if(explicit==='user' || explicit==='character')return explicit;
    if(explicit)return null;
    if(enabled(user) && !enabled(character))return 'user';
    if(enabled(character) && !enabled(user))return 'character';
    if(manual && enabled(user) && enabled(character))return selectedOwner(c);
    return null;
}
function keepNewConceptionRecord(c,profileData,persona,mark) {
    const attempt=(profileData?.pregnancyAttempts||[]).find(a=>a?.chat===profileChatKey(profileData,c) && a.persona===persona && a.token===mark && a.conceived===true && a.notice?.id);
    if(!attempt)return;
    const scope=intimacyScope(c),list=scope.data.intimacyRecords;
    if(!Array.isArray(list))return;
    scope.data.intimacyRecords=list.map(r=>r && r.chat===scope.chatId && r.persona===scope.persona && r.token===mark ? {...r,bbsKeep:true,bbsPage:attempt.notice.page} : r);
}
function judgeFor(c,s,recipient,input) {
    const profile=recipient && s.cycleProfiles?.[recipient];
    if(!profile?.available || profile.cycle?.enabled===false || profile.cycle?.pregnancy?.enabled!==true)return false;
    const access=ownerAccess(c,true,recipient);
    const changed=judgeIntimacy(access.data,c.chat,profileChatKey(access.data,c),access.persona,profile.cycle,s.settings,{...input,viewer:user_avatar});
    if(changed)keepNewConceptionRecord(c,access.data,access.persona,input.token);
    return changed;
}
const NOT_APPENDED=['swipe','regenerate','continue','append','appendFinal','first_message','impersonate','quiet'];
// 按两份档案各自的“算作发生了关系的说法”认；任一份认出就记一次（亲密是两个人的事，只记一条）
// 本地识别核对是谁：当前玩家名和这张卡的角色名；群聊里说不清是哪位角色，不认写名字的第三人称
const intimacyNames=(c,s)=>({user:s.cycleProfiles?.user?.name||c.name1||'',character:c.groupId!=null?'':(s.cycleProfiles?.character?.name||c.name2||'')});
// Only two unambiguous identity declarations from this round may introduce
// temporary aliases. Do not infer names from generic third-person references.
function explicitAliasIntroductions(text){
    if(typeof text!=='string'||text.length>20000||/[“”‘’「」『』"'<>]/u.test(text)
        ||/(?:不是|并非|不叫|冒充|他人|别人|配角|第三者|假如|如果|假设|假想|设想|假定|假使|倘若|想象|举例|示例|例如|譬如|比如|虚构|也许|可能)/u.test(text))return null;
    const clauses=text.split(/[，,。；;！？!?\r\n]+/u).map(part=>part.trim()).filter(Boolean),found=[];
    for(const clause of clauses){
        const match=/^(我|本人|他|她)(?:的(?:假名|代号|身份))?(?:是|叫|为|化名(?:为)?)(.{1,36})$/u.exec(clause);
        if(!match)continue;
        const tail=match[2],alias=tail.includes('的')?tail.slice(tail.lastIndexOf('的')+1):tail;
        if(!/^(?:[\u4e00-\u9fff]{2,6}|[A-Za-z]{2,20})$/u.test(alias)
            ||/^(?:本人|自己|对方|角色|玩家|朋友|同伴|陌生人|假名|代号)$/u.test(alias))return null;
        found.push({side:match[1]==='我'||match[1]==='本人'?'user':'character',alias});
    }
    if(found.length!==2||found[0].side===found[1].side||found[0].alias===found[1].alias)return null;
    return {names:{user:found.find(x=>x.side==='user').alias,character:found.find(x=>x.side==='character').alias},only:clauses.length===2};
}
function explicitRoundAliases(c,job){
    if(c.groupId!=null||!characterIdentity(c)||!Number.isInteger(job?.index))return null;
    let playerIndex=job.playerIndex;
    if(playerIndex==null){
        for(let i=job.index-1;i>=0;i--)if(c.chat[i]?.is_user){playerIndex=i;break;}
    }
    const player=c.chat[playerIndex],reply=c.chat[job.index];
    if(!player?.is_user||player.is_system||player.deleted||player.extra?.bbs_omit||!reply||reply.is_user)return null;
    const intro=explicitAliasIntroductions(smartModule.cleanForSmart(player.mes));if(!intro)return null;
    const s=state(),dream=dreamAllowed(c,s.settings),replyText=smartModule.cleanForSmart(reply.mes);
    // Ignore only a standalone date header when deciding whether the rest is
    // pure dialogue or identity introductions; never strip a narrative clause.
    const replyContent=replyText.replace(/^\s*(?:\d{1,4}年\s*\d{1,2}月\s*\d{1,2}[日号]|\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:\s*[。；;]\s*|\s*\r?\n\s*)/u,'');
    let found=storyIntimacyEvent(s,reply,dream,intro.names);
    const ownsPair=event=>event?.who?.pairs?.some(([a,b])=>a===intro.names.user&&b===intro.names.character||a===intro.names.character&&b===intro.names.user);
    let pair=ownsPair(found);
    if(!pair){
        // Only discard a self-contained statement that the two people have not
        // recognized one another. The following clause still passes the normal
        // local fact, ownership, negation, memory and dream checks.
        const neutral=/^(?:两人|二人|双方|他们|她们|谁都|谁也)(?:互不认识|互不相识|彼此不认识|互相不认识|彼此不相识|互相不相识|没有认出对方|没有认出彼此|没认出对方|没认出彼此)\s*[，,]\s*([^。！？!?；;\r\n]+)(?:[。！？!?；;\r\n]|$)/u.exec(replyContent);
        if(neutral&&!/[“”‘’「」『』"'<>]/u.test(neutral[1])){
            const candidate=storyIntimacyEvent(s,{...reply,mes:neutral[1]},dream,intro.names);
            if(ownsPair(candidate)){
                found=candidate;pair=true;
                const opportunity=pregnancyOpportunityEvent(neutral[1],{dream,names:intro.names});
                if(opportunity && intimacyBelongs(opportunity,intro.names))Object.defineProperty(found,'opportunity',{value:opportunity});
            }
        }
    }
    const replyIntro=explicitAliasIntroductions(replyContent);
    const onlyIntroductions=replyIntro?.only&&[replyIntro.names.user,replyIntro.names.character].includes(intro.names.user)
        &&[replyIntro.names.user,replyIntro.names.character].includes(intro.names.character);
    const onlyDialogue=/^\s*(?:(?:我|你|他|她)(?:说|问|答|说道|回答)[：:]\s*)?[“「『"][\s\S]*[”」』"]\s*[。！？!?]*\s*$/u.test(replyContent);
    const explicitNonfact=replyText.split(/[。！？!?；;\r\n]+/u).some(part=>part.includes(intro.names.user)&&part.includes(intro.names.character)
        &&/(?:发生.{0,4}关系|性行为|做爱|做了爱|交合|圆房|云雨|春宵|缠绵)/u.test(part)
        &&/(?:没有|并未|未曾|不曾|尚未|假如|如果|假设|可能|也许|想象|回忆|曾经|以前|去年)/u.test(part));
    const actualOwn=!pair&&explicitNonfact?storyIntimacyEvent(s,reply,dream,intimacyNames(c,s)):null;
    return {playerIndex,only:intro.only,replyNotWritten:!pair&&(onlyIntroductions||onlyDialogue||explicitNonfact&&!actualOwn),
        ...(pair?{replyNames:intro.names,replyDream:found.dream===true,replyLocal:found}:{})};
}
function storyIntimacyEvent(s,m,dream,names=null) {
    const kinds=[s.cycleProfiles?.user?.cycle?.pregnancy,s.cycleProfiles?.character?.available ? s.cycleProfiles.character.cycle?.pregnancy : null]
        .filter((p,i)=>i===0 || p).map(p=>intimacyOf(p));
    for(const k of kinds){const found=intimacyEvent(m.mes,k.words,k.builtin,{dream,names});if(found && (!names || intimacyBelongs(found,names)))return found;}
    return null;
}
function recordStoryIntimacy(c,s,n,m,type,dream) {
    if(!intimacyOn(s.settings) || NOT_APPENDED.includes(type) || !m || m.is_system || typeof m.mes!=='string' || !validDate(s.storyDate))return false;
    const found=storyIntimacyEvent(s,m,dream,intimacyNames(c,s));
    if(!found)return false;
    const {data,chatId,persona}=intimacyScope(c);
    return recordIntimacy(data,chatId,persona,{date:s.storyDate,token:messageToken(m,n),source:'story',protection:found.protection ?? null});
}
const emptyContinuePlayer=text=>/^\s*继续[\s。．.!！?？…~～,，、]*$/.test(String(text??''));
// Resolve a new role turn only once. Existing records, explicit deletions and actual
// page changes are never overwritten, even if a later recognition disagrees.
function applySmartIntimacy(c,result,length,source='smart',aliases=null,aliasLocal=null) {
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
    // A whole player turn that is only an empty “继续” cannot itself establish a new act;
    // keep the model's own judgment and detail but route the mistaken affirmative to not-written.
    if(m.is_user && emptyContinuePlayer(m.mes))return 'not-written';
    if(found.dream===true && !dreamAllowed(c,opts))return 'dream';
    const s=state(),date=validDate(s.messageDates?.[n]) ? s.messageDates[n] : s.storyDate;
    if(!validDate(date))return 'no-date';
    const smartExclusive=autoSettingsEnabled(c);
    // 模型说发生了，也要本地核对是不是当前玩家和角色：写着两个配角名字的不记、不判。
    // 智能独占模式由模型负责归属判断，宿主不再用本地词表否决。
    const names=intimacyNames(c,s),own=source!=='smart'||smartExclusive||smartIntimacyBelongs(m.mes,names);
    const aliasOwn=!own&&aliases&&smartIntimacyBelongs(m.mes,aliases);
    if(!own&&!aliasOwn)return 'not-own';
    const token=messageToken(m,n),{data,chatId,persona}=intimacyScope(c);
    let protection=found.protection===true || found.protection===false ? found.protection : null;
    if(source==='smart'&&!smartExclusive){
        const local=aliasOwn&&aliasLocal?aliasLocal:storyIntimacyEvent(s,m,dreamAllowed(c,opts),aliasOwn?aliases:names);
        if(local&&(local.dream===true)===(found.dream===true)&&(local.protection===true||local.protection===false))protection=local.protection;
    }
    if(!recordIntimacy(data,chatId,persona,{date,token,source,protection}))return 'exists';
    if(smartExclusive&&source==='smart'){
        if(found.conceptionOpportunity===true){
            judgeFor(c,s,intimacyRecipient(c,s,m,false,found.dream===true),{date,token,protection,source});
            return 'recorded';
        }
        return 'recorded-no-opportunity';
    }
    const opportunity=aliasOwn && aliasLocal?.opportunity || pregnancyOpportunityEvent(m.mes,{dream:dreamAllowed(c,opts),names:aliasOwn?aliases:names});
    const belongs=found.conceptionOpportunity!==false && opportunity && (intimacyBelongs(opportunity,aliasOwn?aliases:names)
        || source==='smart' && opportunity.who?.pronoun && smartIntimacyBelongs(m.mes,aliasOwn?aliases:names));
    if(belongs && (opportunity.dream===true)===(found.dream===true))
        judgeFor(c,s,intimacyRecipient(c,s,m,false,opportunity.dream===true),{date,token,protection:opportunity.protection ?? protection,source});
    return belongs && (opportunity.dream===true)===(found.dream===true) ? 'recorded' : 'recorded-no-opportunity';
}
function localIntimacyFallback(c,job,index=job?.index){
    if(autoSettingsEnabled(c)||!job?.askIntimacy||!intimacyOn(settings(c)))return null;
    const s=state(),m=c.chat[index];
    const found=storyIntimacyEvent(s,m,dreamAllowed(c,s.settings),intimacyNames(c,s));
    if(!found)return 'none';
    return applySmartIntimacy(c,{intimacy:{...found,happened:true}},index+1,'story');
}
// A player action is asked once. If its first normal reply is replaced before the
// answer lands, the unchanged target may move to that regenerate/swipe job only.
let waitingPlayer=null,pendingPlayer=null;
function waitingPlayerIndex(c){
    const p=waitingPlayer,m=c?.chat?.[p?.index];
    return p&&m?.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&p.context===autoContextKey(c)&&p.token===messageToken(m,p.index)?p.index:null;
}
function pendingPlayerIndex(c,target=pendingPlayer){
    const p=target,m=c?.chat?.[p?.index];
    // 后一轮可能已入队，早先的 job 仍独立持有自己未结算的玩家目标。
    return p&&!p.resolved&&!p.cancelled&&p.session===autoSession&&p.controlEpoch===smartControlEpoch
        &&p.settingsSig===smartSettingsSignature(settings(c))&&p.dateControlSig===smartDateControlSignature(c)
        &&m?.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&p.context===autoContextKey(c)&&p.token===messageToken(m,p.index)?p.index:null;
}
function cancelPendingPlayer(target=pendingPlayer){
    if(!target)return;
    target.cancelled=true;if(pendingPlayer===target)pendingPlayer=null;
}
function finishUnansweredPlayer(c){
    const n=waitingPlayerIndex(c);waitingPlayer=null;
    if(n==null||!settings(c).enabled||autoSettingsEnabled(c))return;
    if(localIntimacyFallback(c,{askIntimacy:true},n)?.startsWith('recorded')){c.saveMetadataDebounced();refresh();}
}
function resolveIntimacy(c,job,result){
    const targets=job.playerIndex==null?[job.index]:[job.playerIndex,job.index];
    let localFallback=false,intimacy='none';const intimacyDetails=[],aliases=result&&job.askIntimacy?explicitRoundAliases(c,job):null;
    for(const n of targets){
        const answer=n===job.index?result?.intimacy:result?.playerIntimacy;
        const missing=!answer||answer.missing||answer.invalid;
        const fallback=missing?localIntimacyFallback(c,job,n):null;
        const introOnly=answer?.happened===true&&(n===aliases?.playerIndex&&aliases.only||n===job.index&&aliases?.replyNotWritten);
        const replyAliases=n===job.index&&aliases?.replyNames&&(answer?.dream===true)===aliases.replyDream?aliases.replyNames:null;
        const verdict=introOnly?'not-written':fallback||applySmartIntimacy(c,{intimacy:answer},n+1,'smart',replyAliases,replyAliases?aliases.replyLocal:null);
        const replyIncluded=!!smartModule.cleanForSmart(c.chat[job.index]?.mes);
        const modelAsked=!!result&&job.askIntimacy&&replyIncluded&&!!smartModule.cleanForSmart(c.chat[n]?.mes)
            &&!(n===job.playerIndex&&result.truncated===true);
        intimacyDetails.push(intimacyDetail(c,n,answer,verdict,fallback?'local':modelAsked?'smart':'not-asked',modelAsked));
        if(intimacy==='none'||verdict.startsWith('recorded')){intimacy=verdict;localFallback=!!fallback;}
    }
    if(job.playerIndex!=null&&job.playerTarget){job.playerTarget.resolved=true;if(pendingPlayer===job.playerTarget)pendingPlayer=null;}
    return {intimacy,intimacyDetails,...(localFallback?{localFallback:true}:{})};
}
function intimacyDetail(c,index,answer,verdict,source,modelAsked=false){
    const m=c.chat[index],detail={actor:m?.is_user?'player':'character',source,verdict};
    if(modelAsked)detail.modelVerdict=answer?.invalid?'invalid':!answer||answer.missing?'missing':answer.happened===true?'yes':answer.happened===false?'none':'invalid';
    if(source==='smart'&&answer?.happened===true)detail.modelProtection=answer.protection===true||answer.protection===false?answer.protection:null;
    if(m){
        const token=messageToken(m,index),record=currentIntimacy(c).find(item=>item.token===token);
        if(record){detail.recordedProtection=record.protection;detail.recordSource=record.source;}
        else if(verdict==='exists')detail.verdict='not-recorded';
    }
    return detail;
}
// 设置里那一行小字：上次智能识别的亲密结果（没给出、读不懂、梦里没开）和“没认出”分得清
function smartIntimacyNote(smart,c,opts) {
    const last=[...smart].reverse().find(x=>x && Object.hasOwn(x,'intimacy'));
    const found=last?.intimacy;
    if(!found || typeof found!=='object')return '';
    if(opts?.smartAutoEnabled===true){
        if(found.missing)return '智能识别没给出亲密结果，这一轮未记录亲密。';
        if(found.invalid)return '智能识别返回的亲密结果格式不对，这一轮未记录亲密。';
    }else{
        if(found.missing)return '智能识别上次没给出亲密结果，照本地识别记。';
        if(found.invalid)return '智能识别上次给的亲密结果读不懂，照本地识别记。';
    }
    if(found.happened===true && found.dream===true && !dreamAllowed(c,opts))return '上次是梦境、幻境等特殊场景，这张卡未开启计入，没有记录。';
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
export const DEFAULT_BACKGROUND_GUIDANCE=`上方列出的是本次的日期时间、天气、身体周期、纪念日等背景，仅作把握情境与氛围的参考，不是要逐条播报的台词。
默认让它们安静存在：不必每轮提及，不复述数字、日期或原句，与情节无关时完全不提；也别逢天气就催穿衣、逢日子就送关怀。只在玩家主动问起、剧情确实需要、或角色能自然感知时，才用角色口吻带出——能答则答准，能融入则自然融入，不刻意渲染。
角色只掌握其身份、处境与感官能合理得知的信息，不凭空知道隐私或未察觉的细节，也不替玩家行动、决定感受；在不违背角色原有设定的前提下自然推进剧情。角色卡若规定状态栏，按原格式照常填写对应字段，正文无需重复。`;
// 只在有候选的聊天暂留相邻一次计算。键包含正文、设置及相关上下文，换聊天即释放。
function recentPair(){
    let scope,current,previous;
    function clear(){scope=current=previous=undefined;}
    function read(owner,key,hasChoices,build){
        if(scope!==owner){clear();scope=owner;}
        if(!hasChoices)previous=undefined;
        if(current?.key===key)return current.value;
        const next=previous?.key===key?previous:{key,value:build()};
        previous=hasChoices?current:undefined;
        current=next;
        return next.value;
    }
    return {read,clear};
}
const timelineVariants=recentPair(),weatherVariants=recentPair();
let view, weatherKey='', weatherEngine=null, weatherMonths=new Map(), seenChat=null, seenEvents=new Set(), seenToastOn=false, observedChat=null, observedCount=0, recognizing=0, reloadGuard, updateChecker, requestCheck=null, requestCheckChat=null, activeRequest=null;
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
const manualSmartRequests=new Set();
// ---------- lightweight pre-generation recognition (player message only, non-persistent projection) ----------
let provisionalPrepass=null,prepassFlow=null,prepassInFlightPromise=null,prepassDeferred=null,failedPrepass=null,pendingRenderWait=null,knownUserTail=null,projectionMode=false;
const prepassCache=new Map(),PREPASS_CACHE_LIMIT=16,smartIdleResolvers=[];
const PREPASS_PLACEHOLDER=/^(?:\.{2,3}|…+|·+|\[?(?:正在生成|生成中|generating|loading)(?:中|\.{2,3}|…)?\]?)$/i;
function smartIdleReady(){return recognizing===0&&!autoProcessing&&!activeAutoJob&&!autoQueue.length&&!prepassInFlightPromise;}
function releaseSmartIdleWaiters(){if(!smartIdleReady())return;while(smartIdleResolvers.length)smartIdleResolvers.shift()();}
function waitForSmartIdle(){if(smartIdleReady())return Promise.resolve();return new Promise(resolve=>smartIdleResolvers.push(resolve));}
function isPreReplyPlaceholder(m){return !m||(!m.is_user&&!m.is_system&&(typeof m.mes!=='string'||!m.mes.trim()||PREPASS_PLACEHOLDER.test(m.mes.trim())));}
function tailStillPlayer(c,index,token){
    const chat=c?.chat;if(!Array.isArray(chat)||!Number.isInteger(index)||index<0||index>=chat.length)return false;
    const m=chat[index];if(!m||!m.is_user||m.is_system||m.is_deleted||m.deleted||m.extra?.bbs_omit||replyToken(m,index)!==token)return false;
    return chat.length===index+1||(chat.length===index+2&&isPreReplyPlaceholder(chat[index+1]));
}
function prepassTailValid(c,flow){
    if(tailStillPlayer(c,flow.index,flow.token))return true;
    if(flow.reuseRound&&Array.isArray(c?.chat)&&c.chat.length===flow.index+2){
        const reply=c.chat[flow.index+1];
        return !!reply&&!reply.is_user&&!reply.is_system&&!reply.deleted&&!reply.extra?.bbs_omit;
    }
    return false;
}
function markKnownUserTail(c,index,m){knownUserTail={chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index,token:replyToken(m,index)};}
function isNewUserTail(c,index,m){
    const t=knownUserTail;
    return !t||t.chat!==chatKey(c)||t.persona!==user_avatar||t.contextKey!==autoContextKey(c)||t.index!==index||t.token!==replyToken(m,index);
}
function syncKnownUserTail(c){const chat=Array.isArray(c?.chat)?c.chat:[];for(let i=chat.length-1;i>=0;i--){const m=chat[i];if(m&&m.is_user&&!m.is_system&&typeof m.mes==='string'&&m.mes.trim()){markKnownUserTail(c,i,m);return;}}knownUserTail=null;}
function clearProvisionalPrepass(){provisionalPrepass=null;failedPrepass=null;pendingRenderWait=null;}
function cycleSendsToCharacter(c,opts,data){
    if(!opts||opts.enabled===false||opts.injectEnabled===false||opts.cycleEnabled===false)return false;
    const telling=['notice','care','custom'];
    const sends=cycle=>{
        if(!cycle)return false;
        if(cycle.enabled===false)return false;
        return telling.includes(cycle.mode||'notice');
    };
    if(sends(data?.cycle||{enabled:true,mode:'notice'}))return true;
    if(cycleModeOf(opts)!=='regular'){
        const id=characterIdentity(c);if(!id)return false;
        const record=c.chatMetadata?.ruchang?.characterCycleProfiles?.[id];
        if(record&&sends(record.cycle))return true;
    }
    return false;
}
function prepassInputs(c,index,m,{allowNotTail=false}={}){
    if(!c?.chatId||!autoSettingsEnabled(c))return null;
    if(!Number.isInteger(index)||index<0||(!allowNotTail&&index!==c.chat.length-1))return null;
    if(!m||!m.is_user||m.is_system||m.deleted||m.is_deleted||m.extra?.bbs_omit||typeof m.mes!=='string'||!m.mes.trim())return null;
    if(!smartModule.cleanForSmart(m.mes))return null;
    const opts=settings(c),data=chatData(c);
    const needs=smartModule.prepassNeeds(opts,{cycleSends:cycleSendsToCharacter(c,opts,data),manualDate:data.dateMode==='manual'});
    if(!needs.any)return null;
    return {opts,data,needs,token:replyToken(m,index)};
}
function currentPrepassFlow(c){
    const flow=provisionalPrepass;
    if(!flow||!flow.result||!c?.chatId||!autoSettingsEnabled(c))return null;
    const opts=settings(c);
    if(flow.controlEpoch!==smartControlEpoch||flow.chat!==chatKey(c)||flow.persona!==user_avatar||flow.contextKey!==autoContextKey(c))return null;
    if(flow.settingsSig!==smartSettingsSignature(opts)||flow.dateControlSig!==smartDateControlSignature(c))return null;
    if(!prepassTailValid(c,flow))return null;
    return flow;
}
function activePrepassFor(c){return currentPrepassFlow(c)?.result||null;}
function prepassCurrent(flow,c){
    if(!flow||!c?.chatId||!autoSettingsEnabled(c))return false;
    const opts=settings(c);
    if(flow.controlEpoch!==smartControlEpoch||flow.chat!==chatKey(c)||flow.persona!==user_avatar||flow.contextKey!==autoContextKey(c))return false;
    if(flow.settingsSig!==smartSettingsSignature(opts)||flow.dateControlSig!==smartDateControlSignature(c))return false;
    return prepassTailValid(c,flow);
}
function prepassApplyCurrent(flow,c){return prepassFlow===flow&&!flow?.cancelled&&!!flow?.result&&prepassCurrent(flow,c);}
function prepassFailureSuppressesInjection(c){
    const flow=failedPrepass;
    return !!flow&&!flow.reuseRound&&prepassCurrent(flow,c);
}
function prepassDeadline(c){
    const seconds=smartModule.smartLimits(settings(c)).timeoutSeconds;
    return Date.now()+Math.min(seconds,20)*1000;
}
function markPrepassFailed(c,index,m,input){
    const opts=settings(c);
    const flow={key:null,tailKey:null,chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index,token:replyToken(m,index),
        settingsSig:smartSettingsSignature(opts),dateControlSig:smartDateControlSignature(c),controlEpoch:smartControlEpoch,
        needs:input?.needs||{},result:null,status:'failed',promise:Promise.resolve(null),reuseRound:false,cancelled:false};
    prepassFlow=flow;provisionalPrepass=null;failedPrepass=flow;pendingRenderWait=null;
    if(prepassCurrent(flow,c))publishState(state());
    return flow.promise;
}
function cancelPrepassFlow(){
    if(prepassFlow)prepassFlow.cancelled=true;
    if(prepassDeferred){prepassDeferred.cancelled=true;prepassDeferred.cancel?.();prepassDeferred=null;}
    provisionalPrepass=null;failedPrepass=null;pendingRenderWait=null;
}
function startPrepassNow(c,index,m,deadline=Infinity){
    const input=prepassInputs(c,index,m);if(!input)return null;
    const remainingMs=Number.isFinite(deadline)?deadline-Date.now():null;
    if(remainingMs!==null&&remainingMs<=0)return markPrepassFailed(c,index,m,input);
    const {opts,needs,token}=input;
    const baseContext=smartDateContext(c.chat.length,prefixOf(c.chat));
    const baseKey=JSON.stringify([baseContext.date??null,baseContext.reliable===true,baseContext.locked===true]);
    const settingsSig=smartSettingsSignature(opts),dateControlSig=smartDateControlSignature(c),controlEpoch=smartControlEpoch;
    const key=JSON.stringify([chatKey(c),user_avatar??null,autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,baseKey,needs.date,needs.weather]);
    const tailKey=JSON.stringify([chatKey(c),user_avatar??null,autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,needs.date,needs.weather]);
    if(prepassFlow&&!prepassFlow.cancelled&&prepassFlow.key===key&&prepassFlow.status==='pending'&&prepassFlow.promise)return prepassFlow.promise;
    if(prepassFlow&&!prepassFlow.cancelled&&prepassFlow.key===key&&prepassFlow.status==='ok'&&prepassFlow.result){
        if(prepassCurrent(prepassFlow,c)&&!provisionalPrepass){provisionalPrepass=prepassFlow;failedPrepass=null;publishState(state());}
        return prepassFlow.promise;
    }
    if(prepassCache.has(key)){
        const result=prepassCache.get(key);
        if(!Object.hasOwn(result,'index'))Object.defineProperty(result,'index',{value:index+1,configurable:true,enumerable:false});
        const flow={key,tailKey,chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,baseContext,needs,result,status:'ok',promise:Promise.resolve(result),reuseRound:false,cancelled:false};
        prepassFlow=flow;failedPrepass=null;
        if(prepassCurrent(flow,c)){provisionalPrepass=flow;publishState(state());}
        return flow.promise;
    }
    const flow={key,tailKey,chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,baseContext,needs,result:null,status:'pending',promise:null,reuseRound:false,cancelled:false};
    let custom=null,saved=null;
    try {
        custom=opts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(opts.smartProfileId):null;
        saved=opts.smartProfileId&&!custom?getSavedProfile(c,opts.smartProfileId,stOpenAI):null;
    } catch {
        flow.status='failed';flow.promise=Promise.resolve(null);prepassFlow=flow;
        if(prepassCurrent(flow,c)){provisionalPrepass=null;failedPrepass=flow;publishState(state());}
        return flow.promise;
    }
    const names={user:c.name1||c.userName||'玩家',character:c.name2||c.characters?.[c.characterId]?.name||'角色'};
    prepassFlow=flow;failedPrepass=null;
    flow.promise=(async()=>{
        try {
            let request;
            const requestBudget=Number.isFinite(deadline)?Math.max(1,deadline-Date.now()):undefined;
            const scope={baseContext,names,needDate:needs.date,needWeather:needs.weather,...(requestBudget!==undefined?{timeoutMs:requestBudget}:{})};
            smartSyncDepth++;
            try {request=smartModule.recognizePrepass(context(),opts,m,scope,custom,stOpenAI,saved);}
            finally {smartSyncDepth--;}
            const raw=await request;
            if(flow.cancelled)return null;
            const result=raw&&typeof raw==='object'?raw:{storyDate:null,storyTime:null,weatherRegions:[]};
            Object.defineProperty(result,'index',{value:flow.index+1,configurable:true,enumerable:false});
            flow.result=result;flow.status='ok';
            prepassCache.delete(key);
            if(prepassCache.size>=PREPASS_CACHE_LIMIT)prepassCache.delete(prepassCache.keys().next().value);
            prepassCache.set(key,result);
            const now=context();
            if(prepassApplyCurrent(flow,now)){
                provisionalPrepass=flow;failedPrepass=null;
                publishState(state());
            }
            return result;
        } catch (error) {
            if(flow.cancelled)return null;
            flow.status='failed';flow.error=error;
            const now=context();
            if(prepassFlow===flow&&prepassCurrent(flow,now)&&!flow.reuseRound){
                provisionalPrepass=null;failedPrepass=flow;
                publishState(state());
            }
            return null;
        } finally {
            if(prepassFlow===flow)prepassInFlightPromise=null;
            releaseSmartIdleWaiters();
        }
    })();
    prepassInFlightPromise=flow.promise;
    return flow.promise;
}
function startPrepass(c,index,m,{reuse=false,deadline=null}={}){
    if(smartSyncDepth>0)return null;
    if(reuse)return reusePrepassProjection(c);
    const input=prepassInputs(c,index,m);if(!input)return null;
    if(deadline==null)deadline=prepassDeadline(c);
    const {opts,needs,token}=input;
    const tailKey=JSON.stringify([chatKey(c),user_avatar??null,autoContextKey(c),index,token,smartSettingsSignature(opts),smartDateControlSignature(c),smartControlEpoch,needs.date,needs.weather]);
    if(prepassDeferred&&!prepassDeferred.cancelled&&prepassDeferred.tailKey===tailKey)return prepassDeferred.promise;
    if(prepassInFlightPromise&&prepassFlow&&!prepassFlow.cancelled&&prepassFlow.tailKey===tailKey)return prepassInFlightPromise;
    if(prepassFlow&&!prepassFlow.cancelled&&prepassFlow.tailKey===tailKey&&prepassFlow.status==='ok'&&prepassFlow.result)return startPrepassNow(c,index,m,deadline);
    if(!smartIdleReady()){
        const deferred={tailKey,chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index,token,promise:null,cancelled:false,settled:false,cancel:null};
        let resolveDeferred;
        deferred.promise=new Promise(resolve=>{resolveDeferred=resolve;});
        let timer=null;
        const settle=value=>{
            if(deferred.settled)return;
            deferred.settled=true;
            if(timer)clearTimeout(timer);
            if(prepassDeferred===deferred)prepassDeferred=null;
            resolveDeferred(value);
        };
        deferred.cancel=()=>{deferred.cancelled=true;settle(null);};
        const expire=()=>{
            if(deferred.settled||deferred.cancelled)return;
            deferred.cancelled=true;
            const now=context();
            if(now?.chatId&&autoSettingsEnabled(now)&&chatKey(now)===deferred.chat&&user_avatar===deferred.persona&&autoContextKey(now)===deferred.contextKey){
                const cur=now.chat?.[deferred.index];
                if(cur&&replyToken(cur,deferred.index)===deferred.token&&tailStillPlayer(now,deferred.index,deferred.token)){
                    markPrepassFailed(now,deferred.index,cur,input);
                }
            }
            settle(null);
        };
        const remaining=Number.isFinite(deadline)?deadline-Date.now():null;
        if(remaining!==null&&remaining<=0){expire();return deferred.promise;}
        prepassDeferred=deferred;
        if(remaining!==null)timer=setTimeout(expire,remaining);
        waitForSmartIdle().then(()=>{
            if(deferred.cancelled||deferred.settled)return;
            const now=context();
            if(!now?.chatId||!autoSettingsEnabled(now)||chatKey(now)!==deferred.chat||user_avatar!==deferred.persona||autoContextKey(now)!==deferred.contextKey){settle(null);return;}
            const cur=now.chat?.[deferred.index];
            if(!cur||!tailStillPlayer(now,deferred.index,deferred.token)){settle(null);return;}
            if(Number.isFinite(deadline)&&deadline-Date.now()<=0){expire();return;}
            if(timer){clearTimeout(timer);timer=null;}
            const pending=startPrepassNow(now,deferred.index,cur,deadline);
            Promise.resolve(pending).then(value=>settle(value),()=>settle(null));
        }).catch(()=>settle(null));
        return deferred.promise;
    }
    return startPrepassNow(c,index,m,deadline);
}
function lastRoundPlayer(chat){
    if(!Array.isArray(chat))return null;
    for(let i=chat.length-1;i>=0;i--){const m=chat[i];if(m&&m.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&typeof m.mes==='string'&&m.mes.trim())return {index:i,message:m};}
    return null;
}
function reusePrepassProjection(c){
    if(!c?.chatId||!autoSettingsEnabled(c))return null;
    const chat=Array.isArray(c.chat)?c.chat:[],found=lastRoundPlayer(chat);
    if(!found)return null;
    const {index,message:m}=found;
    if(!prepassTailValid(c,{index,token:replyToken(m,index),reuseRound:true}))return null;
    const input=prepassInputs(c,index,m,{allowNotTail:true});if(!input)return null;
    const {opts,needs,token}=input;
    const baseContext=smartDateContext(index+1,prefixOf(chat.slice(0,index+1)));
    const baseKey=JSON.stringify([baseContext.date??null,baseContext.reliable===true,baseContext.locked===true]);
    const settingsSig=smartSettingsSignature(opts),dateControlSig=smartDateControlSignature(c),controlEpoch=smartControlEpoch;
    const key=JSON.stringify([chatKey(c),user_avatar??null,autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,baseKey,needs.date,needs.weather]);
    let flow=null;
    if(prepassFlow&&!prepassFlow.cancelled&&prepassFlow.key===key&&prepassFlow.status==='ok'&&prepassFlow.result)flow=prepassFlow;
    else if(prepassCache.has(key)){
        const result=prepassCache.get(key);
        if(!Object.hasOwn(result,'index'))Object.defineProperty(result,'index',{value:index+1,configurable:true,enumerable:false});
        flow={key,chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,baseContext,needs,result,status:'ok',promise:Promise.resolve(result),reuseRound:true};
    }
    if(!flow)return null;
    flow.reuseRound=true;prepassFlow=flow;failedPrepass=null;provisionalPrepass=flow;
    return flow.promise;
}
function prepassForRound(c,messages){
    const opts=settings(c);
    if(opts.enabled===false||opts.smartEnabled!==true||opts.smartAutoEnabled!==true)return null;
    const chat=Array.isArray(messages)?messages:[],found=lastRoundPlayer(chat);
    if(!found)return null;
    const {index,message:m}=found;
    const raw=c.chatMetadata?.ruchang;
    if(!raw||raw.dateMode==='manual')return null;
    const needs=smartModule.prepassNeeds(opts,{cycleSends:cycleSendsToCharacter(c,opts,raw),manualDate:false});
    if(!needs.date)return null;
    const token=replyToken(m,index);
    const baseContext=smartDateContext(index+1,prefixOf(chat.slice(0,index+1)));
    const baseKey=JSON.stringify([baseContext.date??null,baseContext.reliable===true,baseContext.locked===true]);
    const settingsSig=smartSettingsSignature(opts),dateControlSig=smartDateControlSignature(c),controlEpoch=smartControlEpoch;
    const key=JSON.stringify([chatKey(c),user_avatar??null,autoContextKey(c),index,token,settingsSig,dateControlSig,controlEpoch,baseKey,needs.date,needs.weather]);
    if(prepassFlow&&!prepassFlow.cancelled&&prepassFlow.key===key&&prepassFlow.status==='ok'&&prepassFlow.result)return {result:prepassFlow.result,baseContext,key,index,token};
    if(prepassCache.has(key))return {result:prepassCache.get(key),baseContext,key,index,token};
    return null;
}
function autoSettingsEnabled(c) {
    const opts=settings(c);
    return opts.enabled!==false&&opts.smartEnabled===true&&opts.smartAutoEnabled===true;
}
function smartSettingsSignature(opts) {
    const id=opts?.smartProfileId||'';
    return JSON.stringify([opts?.enabled!==false,opts?.smartEnabled===true,opts?.smartAutoEnabled===true,id,
        typeof opts?.smartModels?.[id]==='string'?opts.smartModels[id].trim():'',opts?.weatherEnabled!==false,opts?.weatherAuto!==false,smartModule.smartRetryCount(opts),smartModule.smartThinkingChoice(opts),opts?.smartThinkingLevelPicked===true]);
}
function staleSmartError(message,reason='changed') {
    const error=new Error(message);error.code='RUCHANG_SMART_STALE';error.staleReason=reason;return error;
}
// Per-chat diagnostic summaries are separate from the story's actual smart results.
// Only display rows and safe categories are retained, never prompts or API replies.
const SMART_RECENT_LIMIT=10;
const SMART_SCENE_KEYS=new Set(['date','region','weather','outdoor','indoor']);
const smartOwner=c=>fingerprint(JSON.stringify([user_avatar??null,c.groupId??null,characterIdentity(c)]));
function smartLog(data){return Array.isArray(data?.smartRecent)?data.smartRecent.slice(-SMART_RECENT_LIMIT):[];}
// 保留原有最多十条请求摘要；列表只展示各楼当前选中的回复，不把旧页详情移到新页。
let activeAutoJob=null;
// 结果可比十条诊断摘要保留得更久。只保存人设及候选的组合标识，不存正文。
const resultBinding=(owner,target)=>fingerprint(JSON.stringify([owner,target]));
// 新记录的正文已由本轮核对，不再用未经清理的正文做第二次否决。旧记录保留原签名。
const roundTarget=(m,index)=>fingerprint(JSON.stringify([m?.is_user??null,replyPage(m),m?.send_date??null,index]));
const resultTarget=(item,m,index)=>item.roundKey?roundTarget(m,index):replyToken(m,index);
// 旧结果只有部分版本能从摘要核对归属。null 表示无确切依据，保留旧聊天事实但不据此宣称该页识别成功。
function matchesBinding(item,recent,owner,message){
    const floor=item.index-1;
    if(item.binding)return item.binding===resultBinding(owner,resultTarget(item,message,floor));
    const source=recent.findLast(r=>r?.kind==='ok'&&r.floor===floor&&r.prefix===item.prefix&&r.target&&r.owner);
    // 旧结果可能只有新格式摘要可供核对，按摘要自身的格式读页签名。
    return source?source.owner===owner&&source.target===resultTarget(source,message,floor):null;
}
// 只比较从玩家输入到这条回复的内容和页码。人设、角色和目标回复另由 binding 核对。
// BBS 折叠不会改写这轮曾经收到的文本；普通隐藏仍按识别时的可见性处理。
const roundBodies=new WeakMap();
function smartRoundKey(messages,end){
    const parts=[];
    for(let i=end-1;i>=0;i--){
        const m=messages[i];
        if(!m||m.deleted||m.extra?.bbs_omit||(m.is_system&&!m.extra?.bbs_hidden))continue;
        let cached=roundBodies.get(m);
        if(!cached||cached.mes!==m.mes){
            cached={mes:m.mes,body:replyBody(m)};
            roundBodies.set(m,cached);
        }
        parts.push([!!m.is_user,replyPage(m),cached.body]);
        if(m.is_user)break;
    }
    return fingerprint(JSON.stringify(parts));
}
// 状态、历史和补识别共用判据；仅无本轮标识的旧档需要回放折叠边界。
const legacyFoldChecks=new WeakMap();
// 已精确核对归属和旧前缀的结果只在内存中记住本轮，绝不在读取时改写旧档。
const verifiedLegacy=new WeakMap();
function datePrefixes(messages,indices){return messagesHashPrefixes(messages,indices,messages.length);}
function smartPrefixCheck(c,hashes){
    const messages=c.chat,rows=smartLog(c.chatMetadata?.ruchang),items=c.chatMetadata?.ruchang?.smart||[];
    const indices=[messages.length,...items.map(x=>x.index),...rows.map(r=>r.floor+1)];
    hashes??=messagesHashPrefixes(messages,indices);
    const rounds=new Map();let foldEnd;
    return (item,index)=>{
        if(!Number.isInteger(index)||index<0||index>messages.length)return false;
        const prior=verifiedLegacy.get(item);
        const round=item.roundKey||(prior?.prefix===item.prefix&&prior?.binding===item.binding&&prior?.roundKey);
        if(round){
            if(!rounds.has(index))rounds.set(index,smartRoundKey(messages,index));
            return round===rounds.get(index);
        }
        if(item.prefix===hashes.get(index))return true;
        if(!item.prefix||!index)return false;
        // 旧格式需有同页、同人设的绑定或可核对的摘要，不凭楼号猜测归属。
        if(!item.binding&&!item.target&&!rows.some(r=>r.kind==='ok'&&r.floor===index-1&&r.prefix===item.prefix&&r.target&&r.owner))return false;
        foldEnd??=messages.findIndex(m=>!(m?.is_system&&m.extra?.bbs_hidden===true&&!m.extra?.bbs_omit&&!m.deleted));
        if(foldEnd<=0)return false;
        const key=[index,item.prefix,hashes.get(index),foldEnd,messages.length].join(':');
        const cached=legacyFoldChecks.get(item);
        if(cached?.key===key)return cached.ok;
        const ok=legacyFoldMatches(messages,index,item.prefix,foldEnd);
        legacyFoldChecks.set(item,{key,ok});
        return ok;
    };
}
function validSmartResults(c,data,{hashes=null,recent=null,ownerKey=null,check=null}={}) {
    const smartExclusive=autoSettingsEnabled(c);
    if(!smartExclusive)return {smart:[],check:null,dateKey:()=>undefined};
    hashes??=messagesHashPrefixes(c.chat,[c.chat.length,...(data.smart||[]).map(x=>x.index),...smartLog(data).map(x=>x?.floor+1)]);
    recent??=smartLog(data);ownerKey??=smartOwner(c);check??=smartPrefixCheck(c,hashes);
    let dates;
    const dateKey=index=>(dates??=datePrefixes(c.chat,(data.smart||[]).map(x=>x.index))).get(index);
    const ordered=(data.smart||[]).map((x,i)=>({x,i})).sort((a,b)=>(a.x?.index??0)-(b.x?.index??0)||a.i-b.i).map(v=>v.x);
    const smart=[];
    let lastDate=null,lastDateIndex=-1;
    for(const x of ordered){
        if(!x||!check(x,x.index))continue;
        const floor=x.index-1;
        const bound=matchesBinding(x,recent,ownerKey,c.chat[floor]);
        if(bound===false)continue;
        if(bound===true&&x.binding&&!x.roundKey&&!verifiedLegacy.has(x)){
            verifiedLegacy.set(x,{prefix:x.prefix,binding:x.binding,roundKey:smartRoundKey(c.chat,x.index),datePrefix:x.storyDate?dateKey(x.index):null});
        }
        let item=x;
        // A later <bbs_end> anchor is an authoritative base, just like a later smart date.
        let earlierBbs=null;
        for(let i=Math.min(floor-1,c.chat.length-1);i>=0;i--){const anchor=bbsEndTimeAnchor(c.chat[i]);if(anchor){earlierBbs={date:anchor.date,index:i+1};break;}}
        const baseDate=lastDate&&lastDateIndex>=(earlierBbs?.index??-1)?lastDate:(earlierBbs?.date||lastDate);
        const key=x.datePrefix||verifiedLegacy.get(x)?.datePrefix;
        if(key&&key!==dateKey(x.index))item={...item,storyDate:null,storyTime:null};
        else if(item.storyDate&&item.dateAnchor){
            const anchor=String(item.dateAnchor);
            const matches=anchor.startsWith('date:')?!!baseDate&&anchor.slice(5)===baseDate:anchor.startsWith('year:')?!!baseDate&&anchor.slice(5)===baseDate.slice(0,4):true;
            if(!matches)item={...item,storyDate:null,storyTime:null};
        }
        const bbsAnchor=bbsEndTimeAnchor(c.chat[floor]);
        if(bbsAnchor)item={...item,storyDate:bbsAnchor.date,storyTime:bbsAnchor.time||item.storyTime||null};
        if(validDate(item.storyDate)){lastDate=item.storyDate;lastDateIndex=item.index;}
        smart.push(item);
    }
    return {smart,hashes,recent,ownerKey,check,dateKey};
}
function selectedResult(c,floor,check,owner){
    const data=c.chatMetadata?.ruchang,log=smartLog(data),m=c.chat[floor];
    return data?.smart?.findLast(x=>{
        if(x?.index!==floor+1||!check(x,floor+1))return false;
        const match=matchesBinding(x,log,owner,m);
        if(match!=null)return match;
        return log.some(r=>r?.owner===owner&&r.floor===floor&&r.kind==='ok'&&!r.target&&(!r.prefix||check(r,floor+1)))
            &&!(Array.isArray(m?.swipes)&&m.swipes.filter(s=>s===m.mes).length>1);
    });
}
function smartHistory(c,check=smartPrefixCheck(c)){
    const data=c.chatMetadata?.ruchang,owner=smartOwner(c),byFloor=new Map();
    const add=(floor,item)=>{
        if(!Number.isSafeInteger(floor)||floor<0)return;
        const group=byFloor.get(floor)||[];
        byFloor.delete(floor);byFloor.set(floor,[item,...group]);
    };
    for(const row of smartLog(data))if(row?.owner===owner&&['ok','failed','stale'].includes(row.kind))add(row.floor,row);
    const last=c.chat.length-1;
    if(!byFloor.has(last)&&last>=0&&data?.smart?.some(x=>x?.binding&&x.index===last+1)){
        const target=replyToken(c.chat[last],last);
        const result=selectedResult(c,last,check,owner);
        if(result)add(last,{kind:'ok',floor:last,target,detailUnavailable:true,partial:result.partial,localOnly:result.localOnly});
    }
    for(const job of [activeAutoJob,...autoQueue]){
        if(!job||job.reported||job.session!==autoSession||job.contextKey!==autoContextKey(c))continue;
        add(job.index,{floor:job.index,kind:'pending',target:job.token});
    }
    if(!byFloor.size)return [];
    const rows=[];let dateHashes;
    for(const [floor,group] of [...byFloor].slice(-SMART_RECENT_LIMIT)){
        const m=c.chat[floor],latest=group[0];
        if(!m||m.deleted||m.is_user){
            if(latest.reason==='deleted')rows.push({floor,kind:'stale',reason:'deleted'});
            continue;
        }
        const target=replyToken(m,floor);
        const samePage=x=>x.target===resultTarget(x,m,floor);
        const bound=group.find(x=>samePage(x)&&x.kind!=='stale'&&(!x.prefix||check(x,floor+1)));
        // 旧版本没有页签名。只有对应楼层的实际识别结果仍与当前聊天前缀一致，才承认旧成功。
        const saved=()=>selectedResult(c,floor,check,owner);
        let row=bound;
        if(row?.kind==='ok'&&!saved())row=null;
        if(!row){
            const legacy=group.filter(x=>!x.target&&x.kind==='ok');
            const result=saved();
            if(result)row=legacy.length&&group.length===1?legacy[0]:{floor,kind:'ok',detailUnavailable:true,...(result.partial?{partial:true}:{}),...(result.localOnly?{localOnly:true}:{})};
            else if(!latest.target&&latest.kind==='failed'&&latest.prefix&&check(latest,floor+1)&&!(m.swipes?.length>1))row=latest;
            // A stale attempt belongs to the original page, not whichever page is
            // selected now. Old rows can only be attributed by their exact token.
            else if(latest.kind==='stale'&&(latest.pageTarget?latest.pageTarget===roundTarget(m,floor):latest.target===target))row=latest;
            else row={floor,kind:'stale',reason:group.some(x=>samePage(x)&&!check(x,floor+1))?'prefix':'unmatched'};
        }
        if(row.kind==='ok'&&Array.isArray(row.rows)){
            const result=saved(),datePrefix=result?.datePrefix||verifiedLegacy.get(result)?.datePrefix;
            let invalidDate=false;
            if(datePrefix){
                dateHashes??=datePrefixes(c.chat,(data?.smart||[]).map(item=>item.index));
                invalidDate=datePrefix!==dateHashes.get(floor+1);
            }
            if(!invalidDate&&result?.storyDate&&result.dateAnchor){
                const effective=validSmartResults(c,data).smart.findLast(x=>x.index===floor+1&&matchesBinding(x,smartLog(data),owner,m)!==false);
                invalidDate=!!effective&&!effective.storyDate;
            }
            if(invalidDate)row={...row,
                rows:row.rows.map(item=>item.key==='date'&&item.status!=='disabled'&&item.status!=='locked'?{...item,status:'ignored'}:item),
                ...(Array.isArray(row.effectiveRows)?{effectiveRows:row.effectiveRows.filter(item=>item.key!=='date')}:{})};
        }
        const {replyPage:ignoredPage,replyCount:ignoredCount,replyAt:ignoredReplyAt,...clean}=row;
        rows.push({...clean,...replyMetadata(m)});
    }
    return rows.map((row,position)=>({...row,position}));
}
function attachSmartHistory(c,model){
    const input=model[STATE_INPUT];
    input.smartOwner=smartOwner(c);
    input.history=smartHistory(c,input.check);
    model.smartStatus=input.history.at(-1)??null;
}
let smartTesting=0;
function smartErrorKind(error) {return smartFailureKind(error);}
function setSmartStatus(c,floor,status) {
    const data=chatData(c),log=smartLog(data);
    log.push({...status,owner:smartOwner(c),at:Date.now(),floor,pluginVersion:PLUGIN_VERSION});
    data.smartRecent=log.slice(-SMART_RECENT_LIMIT);
    c.saveMetadataDebounced();
}
function notifySmartFailure(reason='other') {
    const messages={auth:'智能识别鉴权失败，已保留本地结果。',notfound:'智能识别服务或模型不存在，已保留本地结果。',rate:'智能识别请求过多或额度不足，已保留本地结果。',
        server:'上游服务异常，已保留本地结果。',http:'智能识别请求被拒绝，已保留本地结果。',network:'智能识别暂时无法连接，已保留本地结果。',timeout:'智能识别等待超时，已保留本地结果。',
        format:'智能识别返回内容无法读取，已保留本地结果。',setup:'智能识别连接或模型设置不可用，已保留本地结果。',busy:'智能识别正在进行，已保留本地结果。',
        empty:'没有可识别的聊天内容，已保留本地结果。',other:'智能识别失败，已保留本地结果。'};
    const text=['emptyReply','reasoningOnly','filtered','truncated'].includes(reason)?smartFailureText(reason)+'。':Object.hasOwn(messages,reason)?messages[reason]:messages.other;
    for(const kind of ['warning','error','info']){
        if(typeof globalThis.toastr?.[kind]!=='function')continue;
        try { globalThis.toastr[kind](text,'潮汐月信',{timeOut:5000,preventDuplicates:true}); return; } catch { /* notification must not break chat */ }
    }
}
const replyPage=m=>m?.swipe_id??m?.swipeId??(m?.swipes?.length>1?null:0);
function finishedAt(value) {
    if(value instanceof Date) {const n=value.getTime();return Number.isFinite(n)&&n>0?n:null;}
    if(typeof value==='number')return Number.isFinite(value)&&value>=100000000000&&value<=8640000000000000?value:null;
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
    const n=Date.parse(value);return Number.isFinite(n)&&n>0?n:null;
}
function replyMetadata(m) {
    if(!m||typeof m.mes!=='string')return {};
    const page=replyPage(m),pages=m.swipes;
    if(!Number.isSafeInteger(page)||page<0)return {};
    const count=Array.isArray(pages)&&pages.length ? pages.length : 1;
    if(page>=count || Array.isArray(pages)&&pages.length && (typeof pages[page]!=='string'||pages[page]!==m.mes))return {};
    const info=Array.isArray(m.swipe_info)?m.swipe_info[page]:null;
    // A message-level completion time is not attributable to an older swipe.
    const value=info?.gen_finished ?? (count===1?m.gen_finished:null),at=finishedAt(value);
    return {replyPage:page+1,replyCount:count,...(at?{replyAt:at}:{})};
}
// 反复查看同页时复用标识，仍逐一核对页码、楼号、发言者、正文和时间。
const replyTokens=new WeakMap();
function replyToken(message,index) {
    const body=message?.mes,user=message?.is_user??null,page=replyPage(message),date=message?.send_date??null;
    const prior=replyTokens.get(message);
    if(prior&&prior.index===index&&prior.body===body&&prior.user===user&&prior.page===page&&prior.date===date)return prior.token;
    const token=fingerprint(JSON.stringify([body,user,page,date,index]));
    if(typeof body==='string'&&(typeof user==='boolean'||user===null)&&Number.isSafeInteger(page)
        &&(typeof date==='string'||typeof date==='number'||date===null))replyTokens.set(message,{index,body,user,page,date,token});
    return token;
}
// 只在核对待返回的角色回复时忽略末尾空占位符。保留实际状态栏、正文和原始存档指纹。
function replyBody(m){
    const text=smartModule.cleanForSmart(m.mes).replace(/\r\n?/g,'\n');
    return fingerprint(text.replace(/<StatusPlaceHolderImpl[ \t]*\/>$/,'').trimEnd());
}
const prefixOf=messages=>messagesHashPrefixes(messages,[messages.length]).get(messages.length);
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
    if(autoRound?.settling?.timer)clearTimeout(autoRound.settling.timer);
    const chat=Array.isArray(c?.chat)?c.chat:[];
    const lastIndex=chat.length-1,last=chat[lastIndex]&&typeof chat[lastIndex]==='object'?chat[lastIndex]:null;
    autoRound={id:++autoRoundSeq,chat:chatKey(c),persona:user_avatar,type,
        baselineLength:chat.length,
        baselineLast:last?{index:lastIndex,token:replyToken(last,lastIndex),...(type==='regenerate'?{oldPages:Array.isArray(last.swipes)?last.swipes.slice():[last.mes]}:{}),...(type==='swipe'?{
            body:replyBody(last),page:replyPage(last),next:Math.max(1,last.swipes?.length||0),
        }:{})}:null,
        valid:AUTO_SMART_TYPES.has(type)&&!autoReplyQuiet(type,options,dryRun)&&smartSyncDepth===0,
        enabled:autoSettingsEnabled(c),stopped:false,ended:false,invoked:false};
}
// 酒馆可能先预留新页号，或先派发正文事件再把正文写进 swipes。
// 仅等待本次生成的新槽位；返回后的检查仍严格匹配页号、正文和时间。
function swipeReady(round,m,source){
    const base=round.baselineLast,page=replyPage(m),body=replyBody(m);
    const stop=()=>{round.stopped=true;return false;};
    if(page!=null&&page!==base.next&&page!==base.page)return stop();
    if(round.waitBody&&round.waitBody!==body)return stop();
    if(body===base.body)return false;
    const slot=m.swipes?.[base.next];
    if(page===base.next&&typeof slot==='string'&&replyBody({mes:slot})===body)return true;
    // 只有已经出现新正文、还差页号或候选数组的情况才允许结束事件之后补齐。
    if(source==='received'||source==='ended'||(page!==base.next&&slot===m.mes))round.waitBody=body;
    return false;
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
        } else if(round.type==='swipe'){
            if(round.baselineLast?.index!==n||!swipeReady(round,chat[n],source))return null;
        } else if(round.type==='regenerate'||round.type==='continue'){
            if(round.baselineLast&&round.baselineLast.index===n&&round.baselineLast.token===token)return null;
        } else return null;
        return {index:n,token,type:round.type};
    }
    if(source!=='received'||!AUTO_SMART_TYPES.has(incomingType||''))return null;
    if(incomingType!=='normal'&&incomingType!=='group_chat')return null;
    if(Number.isInteger(previousCount)&&n<previousCount)return null;
    return {index:n,token,type:incomingType};
}
function smartDateContext(beforeIndex=null,hash=null) {
    const c=context(),opts=settings(c),data=chatData(c),manual=validDate(data.manualDate)?data.manualDate:null;
    if(data.dateMode==='manual')return {date:manual,reliable:!!manual,locked:true,memoryRevision};
    const {smart}=validSmartResults(c,data);
    let last=null;
    for(const item of smart){
        if(beforeIndex!=null&&item.index>=beforeIndex)continue;
        if(validDate(item.storyDate))last=item;
    }
    // Authoritative Baibai Book <bbs_end> anchor beats the model's inferred date, but not a manual lock.
    const chat=Array.isArray(c.chat)?c.chat:[],end=beforeIndex==null?chat.length:Math.min(chat.length,Math.max(0,beforeIndex-1));
    let bbs=null;
    for(let i=end-1;i>=0;i--){const anchor=bbsEndTimeAnchor(chat[i]);if(anchor){bbs={...anchor,index:i+1};break;}}
    if(bbs&&validDate(bbs.date)&&(!last||bbs.index>=last.index))return {date:bbs.date,reliable:true,locked:false,memoryRevision};
    if(last)return {date:last.storyDate,reliable:true,locked:false,memoryRevision};
    const anchor=autoSettingsEnabled(c)?firstDateAnchor(c,opts,data,{smart,hash,ignoreSmartFrom:beforeIndex??null}):null;
    if(anchor&&validDate(anchor.date)&&(beforeIndex==null||anchor.index<beforeIndex-1))
        return {date:anchor.date,reliable:anchor.estimated!==true,locked:false,firstDate:true,memoryRevision};
    return {date:null,reliable:false,locked:false,memoryRevision};
}
// First-screen calibration in smart-exclusive mode is a runtime projection only:
// it never writes chat text/metadata and never becomes a local recognition fallback.
let smartMemoryKey='',smartMemoryScene=null,firstDateScope='',firstDateState=null;
const unconfirmedReplies=new WeakSet(),sourceSigCache=new WeakMap();
function anchorSourceSig(message) {
    if(!message||typeof message!=='object'||typeof message.mes!=='string')return '';
    const body=message.mes;
    const meta=JSON.stringify([!!message.is_user,!!message.is_system,message.deleted===true,message.extra?.bbs_omit===true,
        message.swipe_id??message.swipeId??null,Array.isArray(message.swipes)?message.swipes.length:0,
        message.send_date??null,message.gen_finished??null,message.extra?.bbs_leaf?.swipe??null,message.extra?.bbs_leaf?.id??null]);
    const cached=sourceSigCache.get(message);
    if(cached&&cached.body===body&&cached.meta===meta)return cached.sig;
    const sig=fingerprint(`${body}\u0000${meta}`);
    sourceSigCache.set(message,{body,meta,sig});
    return sig;
}
function floorUnconfirmed(c,floor,data) {
    if(floor<=0)return false;
    const m=c.chat?.[floor],key=chatKey(c);
    if(m&&unconfirmedReplies.has(m))return true;
    if(activeAutoJob&&activeAutoJob.chat===key&&activeAutoJob.index===floor)return true;
    if(autoQueue.some(job=>job&&job.chat===key&&job.index===floor))return true;
    const rows=smartLog(data);
    for(let i=rows.length-1;i>=0;i--){
        const row=rows[i];if(!row||row.floor!==floor)continue;
        return row.kind==='failed'||row.kind==='pending'||row.kind==='stale';
    }
    return false;
}
function memoryPageSig(c) {
    const chat=Array.isArray(c.chat)?c.chat:[],n=chat.length,parts=[],seen=new Set();
    for(let i=0;i<Math.min(12,n);i++){seen.add(i);parts.push([i,anchorSourceSig(chat[i])]);}
    for(let i=Math.max(0,n-12);i<n;i++)if(!seen.has(i))parts.push([i,anchorSourceSig(chat[i])]);
    return fingerprint(JSON.stringify(parts));
}
function smartMemoryFor(c,opts,hash) {
    if(!c.chatId||!opts.enabled||opts.readMemoryPlugins!==true){smartMemoryKey='';smartMemoryScene=null;return null;}
    hash??=hashMessages(c);
    const key=JSON.stringify([chatKey(c),user_avatar??null,hash,memoryPageSig(c),memoryRevision]);
    if(key!==smartMemoryKey){
        memoryReading=true;
        try {smartMemoryScene=readMemoryScene(c);} catch {smartMemoryScene=null;} finally {memoryReading=false;}
        smartMemoryKey=key;
    }
    return smartMemoryScene;
}
// Bounded opening-scene cache: only accepted opening locations stay stable for
// this opening candidate without growing across chats. Invalid or location-less
// floor-0 reads are never cached, so a later valid opening can still be used.
const OPENING_MEMORY_CACHE_LIMIT=8;
const openingMemoryScenes=new Map();
function openingCandidateSignature(c) {
    const m=c.chat?.[0];
    if(!m||m.is_user||m.is_system||m.deleted||m.extra?.bbs_omit||typeof m.mes!=='string'||!m.mes.trim())return '';
    return anchorSourceSig(m);
}
function openingBindingSignature(c,messages,type='normal') {
    if(type!=='normal'||!Array.isArray(messages)||!messages.length)return '';
    const m0=messages[0];
    if(!m0||m0.is_user||m0.is_system||m0.deleted||m0.extra?.bbs_omit||typeof m0.mes!=='string'||!m0.mes.trim())return '';
    if(openingLocationOf(m0))return anchorSourceSig(m0);
    const text=m0.mes.slice(0,4000);
    for(const entry of openingCardEntries(c)){
        const keys=Array.isArray(entry.key)?entry.key:Array.isArray(entry.keys)?entry.keys:typeof entry.key==='string'?[entry.key]:typeof entry.keys==='string'?[entry.keys]:[];
        const names=[entry.comment,entry.name,entry.title,...keys].filter(x=>typeof x==='string'&&x.trim().length>=2);
        if(names.some(name=>text.includes(name.trim())))return anchorSourceSig(m0);
    }
    return '';
}
function openingMemoryLocation(c,opts) {
    if(!c.chatId||!opts.enabled||opts.readMemoryPlugins!==true||!Array.isArray(c.chat)||!c.chat.length)return null;
    const sig=openingCandidateSignature(c);if(!sig)return null;
    // Preserve the existing no-read boundary when the opening already supplies an explicit date.
    if(openingTimeConstraint(c.chat[0]))return null;
    const key=JSON.stringify([chatKey(c),user_avatar??null,sig]);
    let scene=openingMemoryScenes.get(key);
    if(!scene){
        scene=typeof memorySource.readOpeningMemoryScene==='function'?memorySource.readOpeningMemoryScene(c):null;
        if(!scene||scene.index!==0)return null;
    }
    const location=openingLocationFromScene(scene);
    if(!location)return null;
    if(!openingMemoryScenes.has(key)){
        if(openingMemoryScenes.size>=OPENING_MEMORY_CACHE_LIMIT)openingMemoryScenes.delete(openingMemoryScenes.keys().next().value);
        openingMemoryScenes.set(key,scene);
    }
    return {...location,...(Array.isArray(scene.locationPath)&&scene.locationPath.length?{locationPath:scene.locationPath.slice(0,8)}:{})};
}
function openingWeatherLocation(c,opts,hash) {
    if(!c.chatId||!opts.enabled||opts.weatherEnabled===false||opts.weatherAuto===false||!Array.isArray(c.chat)||!c.chat.length)return null;
    const opening=openingLocationOf(c.chat[0]);
    const memory=openingMemoryLocation(c,opts);
    if(!opening&&!memory)return null;
    const merged={};
    if(opening)Object.assign(merged,opening);
    if(memory){
        if(!merged.region&&memory.region)merged.region=memory.region;
        if(!merged.place&&memory.place)merged.place=memory.place;
        if(!merged.room&&memory.room)merged.room=memory.room;
        if(!merged.raw&&memory.raw)merged.raw=memory.raw;
        if(Array.isArray(memory.locationPath)&&!merged.locationPath)merged.locationPath=memory.locationPath;
    }
    return merged.region||merged.place||merged.room?merged:null;
}
function openingCardEntries(c) {
    const character=c.characters?.[c.characterId];
    if(!character||c.groupId!=null)return [];
    const raw=character.data?.character_book?.entries??character.character_book?.entries;
    const list=Array.isArray(raw)?raw:Object.values(raw||{});
    return list.slice(0,160).filter(entry=>entry&&typeof entry==='object'&&entry.enabled!==false&&entry.disable!==true&&entry.disabled!==true);
}
function openingPlaceMaterial(c,messages,opts,hash) {
    const opening=openingLocationOf(messages?.[0]);
    const memory=openingMemoryLocation(c,opts);
    const character=c.characters?.[c.characterId];
    const names={user:c.name1||c.userName||'玩家',character:c.name2||character?.name||'角色'};
    const cardFields=[character?.description,character?.personality,character?.scenario,character?.data?.description,character?.data?.scenario,character?.data?.personality].filter(x=>typeof x==='string'&&x.trim());
    const cardRegion=c.groupId==null&&characterIdentity(c)?cardResidenceRegion(cardFields,names):'';
    const openingRaw=typeof messages?.[0]?.mes==='string'?stripHiddenSceneBlocks(messages[0].mes).trim():'';
    const openingScan=openingRaw.slice(0,4000);
    const tokens=[opening?.region,opening?.place,opening?.room,opening?.raw,memory?.region,memory?.place,memory?.room,memory?.raw,...(Array.isArray(memory?.locationPath)?memory.locationPath:[])]
        .filter(x=>typeof x==='string'&&x.trim()).flatMap(x=>x.split(/[·>＞|｜\s,/／-]+/)).map(x=>x.trim()).filter(x=>x.length>=2&&!/^(?:地点|位置|所在地|场景|玩家|当前|今天|今日)$/.test(x));
    const uniqueTokens=[...new Set(tokens)];
    const locationLine=/常住|现居|居住|住在|故事(?:发生|舞台|开场|背景|设定)|舞台|发生地|主要舞台|所处环境|地理位置|地区|城市|位于|地处|场所|学院|学校|店|馆|宫|府|城|镇|村/;
    const cardText=cardFields.join('\n').split(/\r?\n/).map(x=>x.trim()).filter(line=>line&&locationLine.test(line)
        &&!/出生|家乡|故乡|老家|原籍|籍贯|祖籍|曾经|曾在|以前|过去|回忆|计划|打算|将来|未来|想去/.test(line))
        .slice(0,8).join('；').slice(0,240);
    const entryTitle=entry=>{
        const keys=Array.isArray(entry.key)?entry.key:Array.isArray(entry.keys)?entry.keys:typeof entry.key==='string'?[entry.key]:typeof entry.keys==='string'?[entry.keys]:[];
        return {title:typeof entry.comment==='string'&&entry.comment.trim()?entry.comment.trim():(typeof entry.name==='string'&&entry.name.trim()?entry.name.trim():(typeof entry.title==='string'&&entry.title.trim()?entry.title.trim():String(keys.find(k=>typeof k==='string'&&k.trim())||'').trim())),
            keys:keys.filter(k=>typeof k==='string'&&k.trim()).map(k=>k.trim().slice(0,60)).slice(0,6)};
    };
    const geographic=/^(?:[-*•\s]*)(?:(?:位于|坐落于|地处|归属|属于|地址|位置|地点)\s*[：:]?\s*)?[\u4e00-\u9fa5A-Za-z]{1,9}?(?:市|城|州|郡|县|镇|村|岛|星|省)|(?:^|[：:，,\s])(?:位于|坐落于|地处|归属|属于|地址|位置|地点)\s*[：:]?/;
    const geoLine=/[：:]\s*[\u4e00-\u9fa5]{1,9}?(?:市|城|州|郡|县|镇|村|岛|星|省)/;
    const entryLines=content=>content.split(/\r?\n|(?<=[。；;])/).map(x=>x.trim()).filter(Boolean);
    const boundedEntry=(content,names=[])=>{
        const sentences=entryLines(content);
        const score=line=>{
            let value=0;
            if(names.some(name=>name.length>=2&&line.includes(name)))value+=4;
            if(geographic.test(line))value+=2;
            if(geoLine.test(line))value+=2;
            return value;
        };
        const ordered=sentences.map((line,index)=>({line,index,score:score(line)})).sort((a,b)=>b.score-a.score||a.index-b.index);
        let text='';
        for(const {line} of ordered){
            const next=(text?'\n':'')+line;
            if((text+next).length>240){if(!text)text=line.slice(0,240);break;}
            text+=next;
        }
        return text.slice(0,240);
    };
    const entries=[];
    if(opening||memory||openingScan.trim()){
        const ranked=[];
        for(const entry of openingCardEntries(c)){
            if(!entry||typeof entry.content!=='string'||!entry.content.trim()||entry.content.length>12000)continue;
            const {title,keys}=entryTitle(entry);if(!title)continue;
            const namesToMatch=[title,...keys].filter(x=>x.length>=2);
            const content=entry.content.trim();
            const lines=entryLines(content);
            const geoLines=lines.filter(line=>geographic.test(line)||geoLine.test(line));
            if(!geoLines.length)continue;
            const matchNames=namesToMatch.filter(name=>openingScan.includes(name)||uniqueTokens.some(token=>token===name||name.includes(token)||token.includes(name)));
            if(!matchNames.length)continue;
            const score=matchNames.length*4+geoLines.length*2+geoLines.filter(line=>matchNames.some(name=>line.includes(name))).length*3;
            ranked.push({title,keys,content,matchNames,score});
        }
        ranked.sort((a,b)=>b.score-a.score);
        for(const item of ranked.slice(0,4)){
            entries.push({title:item.title.slice(0,60),...(item.keys.length?{keys:item.keys.slice(0,4)}:{}),content:boundedEntry(item.content,item.matchNames)});
        }
    }
    const material={};
    if(openingRaw&&(opening||memory||entries.length)){
        const entryNames=entries.flatMap(entry=>[entry.title,...(entry.keys||[])]).filter(name=>name.length>=2);
        const lines=openingRaw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
        const meaningful=lines.filter(line=>entryNames.some(name=>line.includes(name))||/地点|位置|所在地|场景|人在何处|事发/.test(line));
        material.openingText=[...(meaningful.length?meaningful:lines)].join('\n').slice(0,240);
    }
    if(opening||memory){
        if(opening)material.opening={...opening,raw:opening.raw||[opening.region,opening.place].filter(Boolean).join('·')};
        if(memory)material.memory={...memory,raw:memory.raw||[memory.region,memory.place].filter(Boolean).join('·'),...(Array.isArray(memory.locationPath)?{locationPath:memory.locationPath.slice(0,6)}:{})};
    }
    if(cardRegion)material.cardRegion=cardRegion;
    if(cardText)material.cardText=cardText;
    if(entries.length)material.entries=entries;
    return Object.keys(material).length?material:null;
}
function firstAutoOpeningMaterial(c,messages,type='normal',hash=null) {
    if(type!=='normal'||!Array.isArray(messages)||!messages.length)return null;
    const data=chatData(c);
    if(Array.isArray(data.smart)&&data.smart.some(x=>Number.isInteger(x?.index)&&x.index<messages.length))return null;
    const m0=messages[0];
    if(!m0||m0.is_user||m0.is_system||m0.deleted||m0.extra?.bbs_omit||typeof m0.mes!=='string'||!m0.mes.trim())return null;
    return openingPlaceMaterial(c,messages,settings(c),hash);
}
function legacyLocalDateResult(c,data,item) {
    if(item?.localOnly===true)return true;
    if(!item||!Number.isInteger(item.index)||!Array.isArray(data?.smartRecent))return false;
    const floor=item.index-1,m=c.chat?.[floor],owner=smartOwner(c),targets=new Set([resultTarget(item,m,floor),roundTarget(m,floor)]);
    return smartLog(data).some(row=>row&&row.kind==='ok'&&row.floor===floor
        && (!row.owner||row.owner===owner)
        && (!row.prefix||row.prefix===item.prefix)
        && (!row.target||targets.has(row.target))
        && typeof row.pluginVersion==='string'&&row.pluginVersion!==PLUGIN_VERSION
        && Array.isArray(row.rows)&&row.rows.some(r=>r?.key==='date'&&r?.status==='local'));
}
function openingFreshChat(c) {
    const chat=c.chat;
    if(!Array.isArray(chat)||!chat.length)return false;
    const m0=chat[0];
    if(!m0||m0.is_user||m0.is_system||m0.deleted||m0.extra?.bbs_omit||typeof m0.mes!=='string'||!m0.mes.trim())return false;
    for(let i=1;i<chat.length;i++){
        const m=chat[i];
        if(!m||m.is_system||m.deleted||m.extra?.bbs_omit)continue;
        return false;
    }
    return true;
}
function firstDateAnchor(c,opts,data,{smart=null,hash=null,ignoreSmartFrom=null}={}) {
    const active=opts.enabled!==false&&opts.smartEnabled===true&&opts.smartAutoEnabled===true;
    if(!active||opts.readMemoryPlugins!==true){smartMemoryKey='';smartMemoryScene=null;}
    const scope=JSON.stringify([chatKey(c),user_avatar??null,characterIdentity(c),c.name1||c.userName||'',active,opts.readMemoryPlugins===true]);
    if(scope!==firstDateScope){firstDateScope=scope;firstDateState=null;}
    if(!active||!c.chatId||!Array.isArray(c.chat)||!c.chat.length)return null;
    if(data?.dateMode==='manual'){if(firstDateState){firstDateState.anchor=null;firstDateState.checkedKey=null;}return null;}
    const smartList=smart??validSmartResults(c,data).smart;
    if(smartList.some(x=>validDate(x.storyDate)&&(ignoreSmartFrom==null||x.index<ignoreSmartFrom))){if(firstDateState){firstDateState.anchor=null;firstDateState.checkedKey=null;}return null;}
    const noDateSmart=new Set(),validIndexes=new Set();
    for(const x of smartList){
        if(!Number.isInteger(x?.index))continue;
        validIndexes.add(x.index);
        if(x.index>1&&Object.hasOwn(x,'storyDate')&&x.storyDate===null&&!legacyLocalDateResult(c,data,x))noDateSmart.add(x.index-1);
    }
    // A stored result that no longer belongs to this candidate/page still marks
    // the floor as previously smart-handled: the new body is not an old-save date source.
    // Old beta.2-and-earlier local-read snapshots are excluded from this marker.
    for(const x of Array.isArray(data?.smart)?data.smart:[]){
        if(Number.isInteger(x?.index)&&x.index>1&&!validIndexes.has(x.index)&&Object.hasOwn(x,'storyDate')&&x.storyDate===null&&!legacyLocalDateResult(c,data,x))
            noDateSmart.add(x.index-1);
    }
    if(!firstDateState)firstDateState={openingSig:null,opening:null,anchor:null,checkedKey:null};
    const m0=c.chat[0],openingSig=m0&&typeof m0.mes==='string'?anchorSourceSig(m0):'';
    if(firstDateState.openingSig!==openingSig){
        firstDateState.openingSig=openingSig;
        firstDateState.opening=m0?openingFirstDate(m0,storyFillSeed(c)):null;
        firstDateState.anchor=null;firstDateState.checkedKey=null;
    }
    const opening=firstDateState.opening,fresh=openingFreshChat(c),memoryAllowed=opts.readMemoryPlugins===true;
    const withSourceSig=anchor=>anchor?{...anchor,sourceSig:anchorSourceSig(c.chat[anchor.index])}:null;
    const validAnchor=()=>{
        const a=firstDateState.anchor;
        if(!a||!validDate(a.date))return false;
        if(a.source==='opening')return !!opening&&opening.date===a.date&&opening.time===a.time&&opening.estimated===a.estimated&&opening.precision===a.precision&&opening.label===a.label&&opening.yearKnown===a.yearKnown;
        if(a.source==='history'){
            const m=c.chat[a.index];
            return !!m&&!m.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&!unconfirmedReplies.has(m)&&!floorUnconfirmed(c,a.index,data)&&!noDateSmart.has(a.index)&&anchorSourceSig(m)===a.sourceSig;
        }
        if(a.source==='memory'){
            if(!memoryAllowed||a.index<0||a.index>=c.chat.length)return false;
            return !a.sourceSig||anchorSourceSig(c.chat[a.index])===a.sourceSig;
        }
        return false;
    };
    const memoryAnchor=()=>{
        if(!memoryAllowed)return null;
        const scene=smartMemoryFor(c,opts,hash),anchor=memoryFirstDate(scene);
        if(!anchor)return null;
        return withSourceSig({...anchor,index:Math.min(Math.max(0,anchor.index),c.chat.length-1),memorySource:scene?.source||null});
    };
    const historyAnchor=excluded=>{
        const anchor=recentFirstDate(c.chat,{excluded});
        if(!anchor)return null;
        return withSourceSig({...anchor,index:Math.min(Math.max(0,anchor.index),c.chat.length-1)});
    };
    if(fresh){
        if(validAnchor()&&firstDateState.anchor.source==='opening')return firstDateState.anchor;
        if(opening){firstDateState.anchor={...opening};firstDateState.checkedKey=null;return firstDateState.anchor;}
        if(validAnchor()&&firstDateState.anchor.source==='memory')return firstDateState.anchor;
        firstDateState.anchor=memoryAnchor();firstDateState.checkedKey=null;
        return firstDateState.anchor;
    }
    if(memoryAllowed){
        if(firstDateState.anchor&&firstDateState.anchor.source==='memory'&&validAnchor())return firstDateState.anchor;
        // Late memory only fills an empty first screen; it never replaces an existing anchor.
        if(!firstDateState.anchor||firstDateState.anchor.source==='memory'){
            const memory=memoryAnchor();
            if(memory){firstDateState.anchor=memory;firstDateState.checkedKey=null;return memory;}
        }
    }
    if(validAnchor()&&firstDateState.anchor.source==='opening')return firstDateState.anchor;
    if(validAnchor()&&firstDateState.anchor.source==='history')return firstDateState.anchor;
    // Exclusions and the negative cache stay inside the same bounded recent window.
    const tailStart=Math.max(0,c.chat.length-12),excluded=new Set();
    let tailKey='';
    for(let i=tailStart;i<c.chat.length;i++){
        const unconfirmed=i>0&&(floorUnconfirmed(c,i,data)||noDateSmart.has(i));
        if(unconfirmed)excluded.add(i);
        tailKey+=`${i}:${anchorSourceSig(c.chat[i])}:${unconfirmed?1:0}|`;
    }
    if(firstDateState.checkedKey===tailKey&&firstDateState.anchor===null)return null;
    const history=historyAnchor(excluded);
    if(history){firstDateState.anchor=history;firstDateState.checkedKey=null;return history;}
    const fallback=opening&&opening.estimated===true?{...opening,...(c.chat.length>12?{time:null}:{})}:null;
    firstDateState.anchor=fallback;firstDateState.checkedKey=fallback?null:tailKey;
    return fallback;
}
function smartDateControlSignature(c) {
    const data=chatData(c);
    return JSON.stringify([data.dateMode??null,data.manualDate??null,data.manualSince??null]);
}
function firstAutoOpeningTime(c,messages,type) {
    if(type!=='normal'||(Array.isArray(chatData(c).smart)&&chatData(c).smart.some(x=>Number.isInteger(x?.index)&&x.index<messages.length)))return null;
    let lastUser=-1;for(let i=messages.length-1;i>=0;i--)if(messages[i]?.is_user){lastUser=i;break;}
    if(lastUser<=0)return null;
    return openingTimeConstraint(messages[0]);
}
function enqueueAutoJob(c,candidate) {
    const messages=c.chat.slice(0,candidate.index+1);
    const roundStart=Math.max(0,messages.findLastIndex(m=>m?.is_user&&!m.is_system&&typeof m.mes==='string'));
    const m=messages.at(-1),settingsSig=smartSettingsSignature(settings(c)),dateControlSig=smartDateControlSignature(c);
    let playerTarget=null;
    if(['normal','group_chat','regenerate'].includes(candidate.type)&&waitingPlayerIndex(c)===roundStart){
        playerTarget=pendingPlayer={...waitingPlayer,session:autoSession,controlEpoch:smartControlEpoch,settingsSig,dateControlSig,resolved:false};
        waitingPlayer=null;
    } else if(['regenerate','swipe','continue','select','edit'].includes(candidate.type)&&pendingPlayerIndex(c)===roundStart)playerTarget=pendingPlayer;
    const prefixHash=prefixOf(messages),dateContext=smartDateContext(messages.length,prefixHash);
    const job={playerTarget,playerIndex:playerTarget?.index??null,chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index:candidate.index,length:messages.length,token:candidate.token,pageTarget:roundTarget(m,candidate.index),
        page:replyPage(m),body:replyBody(m),sentAt:m.send_date??null,askIntimacy:intimacyOn(settings(c)),
        roundKey:smartRoundKey(messages,messages.length),prefixHash,type:candidate.type,dateContext,openingTime:firstAutoOpeningTime(c,messages,candidate.type),openingSig:openingBindingSignature(c,messages,candidate.type),dateControlSig,
        settingsSig,controlEpoch:smartControlEpoch,session:autoSession,created:++autoJobSeq};
    // 同一保存/切页可能有多个事件；已在队列或请求中的同一版本不能重复排队。
    if([activeAutoJob,...autoQueue].some(x=>x&&!x.reported&&x.session===job.session&&x.contextKey===job.contextKey
        &&x.index===job.index&&x.page===job.page&&x.body===job.body&&x.sentAt===job.sentAt&&x.controlEpoch===job.controlEpoch
        &&x.roundKey===job.roundKey&&(x.openingSig||'')===job.openingSig))return;
    autoQueue.push(job);
    kickAutoQueue();
}
function prepareJobPlayer(job,c){
    if(!job.playerTarget)return;
    const index=pendingPlayerIndex(c,job.playerTarget);
    if(index==null){job.playerTarget=null;job.playerIndex=null;return;}
    job.playerIndex=index;
}
function autoJobReason(job,c=context()) {
    if(job.retired)return 'deleted';
    if(!c?.chatId||chatKey(c)!==job.chat||user_avatar!==job.persona||autoContextKey(c)!==job.contextKey||autoSession!==job.session)return 'chat';
    if(!autoSettingsEnabled(c)||smartControlEpoch!==job.controlEpoch||smartSettingsSignature(settings(c))!==job.settingsSig)return 'settings';
    if(smartDateControlSignature(c)!==job.dateControlSig)job.dateChanged=true;
    if(!Array.isArray(c.chat)||c.chat.length<job.length||!c.chat[job.index]||c.chat[job.index].deleted)return 'deleted';
    const target=c.chat[job.index];
    if(!isAutoCharacterReply(c,job.index))return 'hidden';
    if(replyPage(target)!==job.page)return 'swipe';
    if((target.send_date??null)!==job.sentAt)return 'meta';
    if(replyToken(target,job.index)!==job.token&&replyBody(target)!==job.body)return 'edited';
    if(job.openingSig&&job.openingSig!==openingCandidateSignature(c))return 'prefix';
    const messages=c.chat.slice(0,job.length);
    if(smartRoundKey(messages,job.length)!==job.roundKey)return 'prefix';
    const currentHash=prefixOf(messages);
    if(currentHash!==job.prefixHash){
        if(job.openingTime&&JSON.stringify(openingTimeConstraint(messages[0]))!==JSON.stringify(job.openingTime))job.dateChanged=true;
        job.historyChanged=true;job.prefixHash=currentHash;
    }
    return null;
}
const autoJobReady=(job,c)=>!autoJobReason(job,c);
const samePages=(a,b)=>a===null ? !Array.isArray(b) : Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const emptyPages=pages=>pages==null||(Array.isArray(pages)&&pages.length===0);
function regeneratePagesMatch(pending,m,round) {
    if(!m||m.mes!==pending.body||(m.send_date??null)!==pending.sentAt)return false;
    const pages=m.swipes,page=replyPage(m),old=round?.baselineLast?.oldPages;
    const unchanged=(samePages(pending.pages,pages)||(emptyPages(pending.pages)&&emptyPages(pages)))&&page===pending.page;
    const prepended=Array.isArray(old)&&Array.isArray(pages)&&pages.length===old.length+1
        &&page===old.length&&pages[page]===pending.body&&old.every((value,i)=>pages[i]===value);
    const initialized=emptyPages(pending.pages)&&Array.isArray(pages)&&pages.length===1
        &&pages[0]===pending.body&&page===0&&pending.page===0;
    const singleSlot=Array.isArray(old)&&old.length===1&&Array.isArray(pending.pages)&&pending.pages.length===1
        &&pending.page===0&&Array.isArray(pages)&&pages.length===1&&page===0
        &&(pages[0]===old[0]||pages[0]===pending.body);
    if(!unchanged&&!prepended&&!initialized&&!singleSlot)return false;
    return singleSlot||!(Array.isArray(pages)&&pages.length&&(typeof pages[page]!=='string'||pages[page]!==pending.body));
}
function releaseRegenerate(round,pending) {
    if(round?.settling===pending)round.settling=null;
    if(pending)pending.timer=null;
}
function scheduleRegenerate(c,round,rendered=false) {
    const pending=round.settling;if(!pending)return;
    if(pending.timer) {
        if(!rendered)return;
        clearTimeout(pending.timer);
    }
    pending.timer=setTimeout(()=>{
        pending.timer=null;
        const now=context(),m=now?.chat?.[pending.index];
        if(autoRound!==round||round.stopped||round.invoked||autoSession!==pending.session||smartControlEpoch!==pending.epoch
            ||!now?.chatId||autoContextKey(now)!==pending.context||now.chatMetadata!==pending.metadata
            ||now.chat.length!==pending.length||!m||m.mes!==pending.body||(m.send_date??null)!==pending.sentAt
            ||!isAutoCharacterReply(now,pending.index)||!autoSettingsEnabled(now)){
            if(autoRound===round&&!round.invoked)round.stopped=true;
            releaseRegenerate(round,pending);return;
        }
        if(!regeneratePagesMatch(pending,m,round)){
            if(autoRound===round)round.stopped=true;
            releaseRegenerate(round,pending);return;
        }
        const original={...m,swipe_id:pending.page,swipeId:pending.page};
        if(smartRoundKey([...now.chat.slice(0,pending.index),original],pending.index+1)!==pending.roundKey){
            if(autoRound===round)round.stopped=true;
            releaseRegenerate(round,pending);return;
        }
        pending.ready=true;
        maybeAutoTrigger(now,pending.index,'received','regenerate');
        if(round.invoked)releaseRegenerate(round,pending);
    },0);
}
function maybeAutoTrigger(c,index,source,incomingType,previousCount=null) {
    if(smartSyncDepth>0)return;
    const key=chatKey(c),round=autoRound&&autoRound.chat===key&&autoRound.persona===user_avatar?autoRound:null;
    if(!round&&source!=='received')return;
    if(round?.invoked)return round.accepted?.index===Number(index)&&round.accepted.token===replyToken(c.chat[index],Number(index));
    if(round?.closed&&source!=='received'&&!round.settling)return;
    const target=source==='received'?(index===undefined||index===null?NaN:Number(index)):(index===undefined||index===null?(Array.isArray(c.chat)?c.chat.length-1:NaN):Number(index));
    if(round?.type==='regenerate' && round.settling && !round.settling.ready) {
        if(source==='rendered' && target===round.settling.index)scheduleRegenerate(c,round,true);
        else if(source==='ended')scheduleRegenerate(c,round,false);
        return true;
    }
    const candidate=autoCandidate(c,round,target,source,incomingType,previousCount);
    if(!candidate)return;
    if(!autoSettingsEnabled(c)){if(round)round.invoked=true;return;}
    if(round?.type==='regenerate' && !round.settling && ['received','rendered','ended'].includes(source)) {
        const m=c.chat[candidate.index];
        round.waitBody=replyBody(m);
        round.settling={index:candidate.index,body:m.mes,sentAt:m.send_date??null,page:replyPage(m),
            pages:Array.isArray(m.swipes)?m.swipes.slice():null,roundKey:smartRoundKey(c.chat,candidate.index+1),length:c.chat.length,
            context:autoContextKey(c),metadata:c.chatMetadata,session:autoSession,epoch:smartControlEpoch};
        if(source==='rendered')scheduleRegenerate(c,round,true);
        else if(source==='ended'||round.ended)scheduleRegenerate(c,round,false);
        return true;
    }
    if(round){round.invoked=true;round.accepted=candidate;}
    enqueueAutoJob(c,candidate);
    return true;
}
// 酒馆的切页和保存编辑不一定产生新生成轮。只处理当前末楼的实际版本变化，
// 不在打开聊天、刷新、编辑旧楼或请求失败时扫描/重发历史。
let selectedTail=null, selectionTimer=null;
function onSelectedReplyChange(index,type){
    const c=context(),last=c.chat.length-1,n=index==null?last:Number(index),m=c.chat[n];
    clearProvisionalPrepass();
    const pending=autoRound?.type==='regenerate'&&!autoRound.invoked?autoRound.settling:null;
    const pendingMatch=!!pending&&pending.index===n&&regeneratePagesMatch(pending,m,autoRound);
    const changedPending=!!pending&&pending.index===n&&!pendingMatch;
    if(changedPending){if(pending.timer)clearTimeout(pending.timer);autoRound.stopped=true;releaseRegenerate(autoRound,pending);}
    const previous=selectedTail;
    if(n>0&&n===last&&m&&!m.is_user&&(!previous||previous.session!==autoSession||previous.index!==n||previous.key!==autoContextKey(c)||previous.page!==replyPage(m)||replyBody(previous)!==replyBody(m)))
        unconfirmedReplies.add(m);
    messageRevision++;
    const snapshot=refresh();
    const sequence=autoJobSeq;
    if(type==='select')maybeAutoTrigger(c,n,'swiped');
    if(sequence!==autoJobSeq||smartSyncDepth||!c.chatId||n!==last||last<0||!autoSettingsEnabled(c)
        ||!isAutoCharacterReply(c,n)||m.extra?.bbs_omit||!previous||previous.session!==autoSession
        ||previous.index!==n||previous.key!==autoContextKey(c))return;
    const page=replyPage(m),body=replyBody(m);
    if(pendingMatch)return;
    if(previous.page===page&&replyBody(previous)===body&&!changedPending)return;
    clearTimeout(selectionTimer);
    if(!Number.isSafeInteger(page)||page<0||!smartModule.cleanForSmart(m.mes))return;
    // 新生成前可能先发出新页号（此时尚没有这一页）。它由生成事件处理。
    if(type==='select'&&(!Array.isArray(m.swipes)||m.swipes.length<2||typeof m.swipes[page]!=='string'
        ||replyBody({mes:m.swipes[page]})!==body))return;
    const token=replyToken(m,n),owner=smartOwner(c),prefix=snapshot[STATE_INPUT]?.hash;
    if(!prefix||selectedResult(c,n,snapshot[STATE_INPUT].check,owner))return;
    const session=autoSession,epoch=smartControlEpoch,key=autoContextKey(c);
    // 同页请求还在返回途中时切走又切回，继续等它；不要在它失败的瞬间再次发出。
    if([activeAutoJob,...autoQueue].some(job=>job&&!job.reported&&job.session===session&&job.contextKey===key
        &&job.token===token&&job.roundKey===smartRoundKey(c.chat,n+1)&&job.controlEpoch===epoch))return;
    // 一次保存常连发 EDITED 和 UPDATED；等事件处理完再核对，快速切页只认最终停留的正文。
    selectionTimer=setTimeout(()=>{
        selectionTimer=null;
        const now=context();
        if(sequence!==autoJobSeq||session!==autoSession||epoch!==smartControlEpoch||!now?.chatId||autoContextKey(now)!==key||!autoSettingsEnabled(now)
            ||now.chat.length!==n+1||!isAutoCharacterReply(now,n)||now.chat[n].extra?.bbs_omit
            ||replyToken(now.chat[n],n)!==token||selectedResult(now,n,smartPrefixCheck(now),owner))return;
        enqueueAutoJob(now,{index:n,type,token});
        view?.refresh?.();
    },0);
}
function onAutoGenerationEnded(c) {
    if(!autoRound||autoRound.chat!==chatKey(c)||autoRound.persona!==user_avatar)return;
    const round=autoRound;
    if(round.ended)return;
    round.ended=true;
    if(round.stopped)return;
    // 仅结束事件兜底时让出本轮事件处理：酒馆可能在异步监听器之后才发 STOPPED。
    if(round.invoked)return;
    setTimeout(()=>{
        if(autoRound!==round||round.stopped||round.invoked)return;
        maybeAutoTrigger(context(),null,'ended');
        if(!round.invoked&&!round.waitBody)round.closed=true;
    },0);
}
function onAutoGenerationStopped(c) {
    if(autoRound?.settling?.timer)clearTimeout(autoRound.settling.timer);
    if(autoRound&&autoRound.chat===chatKey(c)&&autoRound.persona===user_avatar){
        releaseRegenerate(autoRound,autoRound.settling);
        autoRound.stopped=true;autoRound.invoked=true;
    }else if(autoRound?.settling)autoRound.settling.timer=null;
    if(waitingPlayer)finishUnansweredPlayer(c);
}
function resetAutoSmart() {
    if(autoRound?.settling?.timer)clearTimeout(autoRound.settling.timer);
    clearTimeout(selectionTimer);selectionTimer=null;selectedTail=null;
    autoSession++;autoRound=null;autoQueue=[];waitingPlayer=null;cancelPendingPlayer();
    if(prepassFlow)prepassFlow.cancelled=true;
    if(prepassDeferred){prepassDeferred.cancelled=true;prepassDeferred.cancel?.();prepassDeferred=null;}
    clearProvisionalPrepass();prepassFlow=null;prepassInFlightPromise=null;
}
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
            activeAutoJob=job;
            if(prepassInFlightPromise)await Promise.resolve(prepassInFlightPromise).catch(()=>null);
            if(recognizing>0)await new Promise(resolve=>smartIdleWaiters.push(resolve));
            // runSmartRecognition checks the snapshot immediately before dispatch.
            // Avoid serializing the full history again twice on long chats.
            try { await runSmartRecognition(true,job); }
            catch(error){ if(error?.code==='RUCHANG_SMART_STALE')continue; notifySmartFailure(smartErrorKind(error)); }
            finally {activeAutoJob=null;}
        }
    } finally {
        autoProcessing=false;
        if(autoQueue.length)kickAutoQueue();
        releaseSmartIdleWaiters();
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
        opts?.weatherEnabled!==false,opts?.weatherAuto!==false,customPrint,savedPrint,smartModule.smartThinkingChoice(opts),opts?.smartThinkingLevelPicked===true]);
}
function smartRetryConnection(c,opts) {
    if(opts.enabled===false || opts.smartEnabled!==true)return null;
    try {
        const id=opts.smartProfileId||'',custom=id.startsWith(CUSTOM_PREFIX)?customConnections.resolve(id):null,saved=id&&!custom?getSavedProfile(c,id,stOpenAI):null;
        if(id && !custom && !saved)return null;
        if(custom) {const selected=typeof opts.smartModels?.[id]==='string'?opts.smartModels[id].trim():'';if(!custom.key || !(selected||custom.model))return null;smartModule.customEndpoint(custom.url);}
        if(!id && typeof c.generateRaw!=='function' && !c.ChatCompletionService && !c.TextCompletionService)return null;
        return {custom,saved};
    } catch {return null;}
}
function retryRouteKey(c,opts,custom,saved) {
    if(opts?.smartProfileId)return smartConnectionSnapshot(opts,custom,saved);
    let model='';try{model=c.getChatCompletionModel?.()||stOpenAI.getChatCompletionModel?.()||c.getTextGenModel?.()||'';}catch{}
    const chat=c.chatCompletionSettings||{},text=c.textCompletionSettings||{};
    return fingerprint(JSON.stringify([c.mainApi,model,chat.chat_completion_source,chat.reverse_proxy,chat.custom_url,text.type,text.server_urls]));
}
async function runSmartRecognition(auto, job=null) {
    if(!auto&&prepassInFlightPromise)await Promise.resolve(prepassInFlightPromise).catch(()=>null);
    const c=requireChat();
    if(auto&&job)prepareJobPlayer(job,c);
    const length=job?job.length:c.chat.length;
    const messages=c.chat.slice(0,length);
    const id=chatKey(c),persona=user_avatar,hash=job?job.prefixHash:prefixOf(messages),index=length,opts=settings(c),controlEpoch=smartControlEpoch;
    const roundKey=job?.roundKey??smartRoundKey(messages,length),dateControl=smartDateControlSignature(c);
    if(auto&&(!opts.enabled||opts.smartEnabled!==true||opts.smartAutoEnabled!==true))throw staleSmartError('智能识别设置已变化，识别结果未保存');
    if(auto&&job&&!autoJobReady(job,c))throw staleSmartError('聊天或设置已变化，识别结果未保存');
    let prepared=null,retryCount=0;const retryLimit=smartModule.smartRetryCount(opts);
    const originalToken=job?.token??replyToken(messages.at(-1),length-1),pageTarget=job?.pageTarget??roundTarget(messages.at(-1),length-1);
    const statusKey=autoContextKey(c),manualRequest=auto&&job?null:{contextKey:statusKey,metadata:c.chatMetadata,index:length-1,retired:false};
    const report=(status,snapshot)=>{
        if(job)job.reported=true;
        if(job?.retired||manualRequest?.retired)return null;
        const current=context();
        if(!current?.chatId||autoContextKey(current)!==statusKey||current.chatMetadata!==c.chatMetadata)return null;
        const target=status.kind==='stale'?originalToken:roundTarget(current.chat[length-1],length-1);
        setSmartStatus(current,length-1,{...prepared,...status,roundKey,target,pageTarget,prefix:job?.prefixHash??hash});
        if(snapshot)attachSmartHistory(current,snapshot);
        else view?.refresh?.();
    };
    const failed=error=>{
        if(manualRequest?.retired)return null;
        const active=context();
        const reason=auto&&job?autoJobReason(job,active):null;
        if(reason||error?.code==='RUCHANG_SMART_STALE')return retryLimit>0 ? null : report({kind:'stale',reason:reason||error.staleReason||'changed'});
        if(!active?.chatId||autoContextKey(active)!==statusKey||active.chatMetadata!==c.chatMetadata)return null;
        const exclusive=autoSettingsEnabled(active);
        const fallback=auto&&job?.askIntimacy&&!exclusive?resolveIntimacy(active,job,null):{};
        const current=state(),fixed=exclusive?null:fixedSceneFields(active.chat[length-1]?.mes),rows=buildSmartStatusRows({result:fixed?{fixedScene:fixed}:{},before:current,after:current,settings:settings(active),intimacyDetails:fallback.intimacyDetails});
        const later=active.chat.length>length;
        return report({kind:'failed',detailVersion:1,reason:smartErrorKind(error),...(retryCount?{retryCount}:{}),...fallback,
            rows:rows.filter(row=>(row.status==='local'||row.status==='locked')&&(!later||!SMART_SCENE_KEYS.has(row.key))),
            effectiveRows:later?[]:rows.effectiveRows,...(later?{effectiveUnavailable:'later-replies'}:{})});
    };
    let custom=null,saved=null;
    try {
        custom=opts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(opts.smartProfileId):null;
        saved=opts.smartProfileId&&!custom?getSavedProfile(c,opts.smartProfileId,stOpenAI):null;
    } catch (error) {
        failed(error);
        if(auto){const failure=new Error(error?.message||'智能识别连接不可用');throw failure;}
        throw error;
    }
    const connection=smartConnectionSnapshot(opts,custom,saved),retryRoute=retryRouteKey(c,opts,custom,saved);
    const character=c.characters?.[c.characterId],names={user:c.name1||c.userName||'玩家',character:c.name2||character?.name||'角色'};
    const dateContext=job?.dateContext||smartDateContext(length,hash);
    if(manualRequest)manualSmartRequests.add(manualRequest);
    recognizing++;
    try {
        const current=()=>{
            try {
                const now=context(),currentOpts=settings(now);
                if(!now?.chatId || now.chatMetadata!==c.chatMetadata || chatKey(now)!==id || user_avatar!==persona || smartControlEpoch!==controlEpoch
                    || smartSettingsSignature(currentOpts)!==smartSettingsSignature(opts) || JSON.stringify(smartModule.smartLimits(currentOpts))!==JSON.stringify(smartModule.smartLimits(opts))
                    || smartDateControlSignature(now)!==dateControl || currentOpts.enabled===false || currentOpts.smartEnabled!==true)return false;
                if(auto&&job) {if(autoJobReason(job,now))return false;}
                else if(manualRequest?.retired || now.chat.length!==length || smartRoundKey(now.chat,length)!==roundKey || replyToken(now.chat[length-1],length-1)!==originalToken || autoContextKey(now)!==statusKey)return false;
                const route=smartRetryConnection(now,currentOpts);
                return !!route && smartConnectionSnapshot(currentOpts,route.custom,route.saved)===connection && retryRouteKey(now,currentOpts,route.custom,route.saved)===retryRoute;
            } catch {return false;}
        };
        const openingLocationMaterial=firstAutoOpeningMaterial(c,messages,job?.type||'normal',hash);
        const prepassContext=prepassForRound(c,messages);
        const execute=()=>{
            smartSyncDepth++;
            try {return recognize(c,opts,messages,custom,stOpenAI,saved,{identity:{user:names.user,character:c.groupId!=null?'':names.character},dateContext,openingTime:job?.openingTime||firstAutoOpeningTime(c,messages,'normal'),openingLocation:openingLocationMaterial,playerTurn:job?.playerIndex!=null,prepass:prepassContext,onExcerpt:({inputChars,truncated})=>{prepared={inputChars,...(truncated?{truncated:true}:{})};}});}
            finally {smartSyncDepth--;}
        };
        const result=retryLimit>0 ? (await smartModule.retrySmartRequest(execute,{retries:retryLimit,isCurrent:current,onRetry:n=>{retryCount=n;}})).value : await execute();
        if(manualRequest?.retired)throw staleSmartError('原回复已删除，识别结果未保存','deleted');
        const now=context();
        if(auto&&job){
            const reason=autoJobReason(job,now);
            if(reason)throw staleSmartError('聊天或设置已变化，识别结果未保存',reason);
        }
        // A memory refresh alone must not discard the request. Only reject its date when
        // the effective local date basis actually changed; events/weather/intimacy survive.
        const dateCandidate=result.storyDate;
        if(job?.dateChanged||dateControl!==smartDateControlSignature(now))result.storyDate=null;
        else if(dateContext.memoryRevision!==memoryRevision||job?.historyChanged||(!job&&hashMessages(now)!==hash)) {
            const currentDateContext=smartDateContext();
            if(currentDateContext.date!==dateContext.date||currentDateContext.reliable!==dateContext.reliable||currentDateContext.locked!==dateContext.locked)result.storyDate=null;
        }
        if(!auto||!job) {
            if(chatKey(now)!==id||now.chat.length!==length||smartRoundKey(now.chat,length)!==roundKey||replyToken(now.chat[length-1],length-1)!==originalToken)throw staleSmartError('聊天已变化，识别结果未保存');
            const nowCharacter=now.characters?.[now.characterId],nowNames={user:now.name1||now.userName||'玩家',character:now.name2||nowCharacter?.name||'角色'};
            if(user_avatar!==persona||nowNames.user!==names.user||nowNames.character!==names.character)throw staleSmartError('玩家或角色已变化，识别结果未保存');
        }
        const nowOpts=settings(now);
        if(smartControlEpoch!==controlEpoch||nowOpts.enabled===false||nowOpts.smartEnabled!==true||(auto&&nowOpts.smartAutoEnabled!==true))throw staleSmartError('智能识别设置已变化，识别结果未保存');
        let nowCustom=null,nowSaved=null;
        try {
            nowCustom=nowOpts.smartProfileId?.startsWith(CUSTOM_PREFIX)?customConnections.resolve(nowOpts.smartProfileId):null;
            nowSaved=nowOpts.smartProfileId&&!nowCustom?getSavedProfile(now,nowOpts.smartProfileId,stOpenAI):null;
        } catch { throw staleSmartError('智能识别连接已变化，识别结果未保存','connection'); }
        if(smartConnectionSnapshot(nowOpts,nowCustom,nowSaved)!==connection)throw staleSmartError('智能识别连接已变化，识别结果未保存','connection');
        const before=state();
        const prefix=job?.prefixHash??hashMessages(now);
        const d=chatData(now),owner=smartOwner(now),binding=resultBinding(owner,roundTarget(now.chat[index-1],index-1));
        const datePrefix=result.storyDate&&!result.absoluteDate?datePrefixes(now.chat,[index]).get(index):null;
        // 重识别只替换已核实的同一轮结果，包含同一页被还原的旧记录。
        const check=before[STATE_INPUT].check,log=smartLog(d);
        d.smart=(d.smart||[]).filter(x=>x.index!==index||!check(x,index)||
            matchesBinding(x,log,owner,now.chat[index-1])===false);
        d.smart.push({...result,index,prefix,binding,roundKey,...(datePrefix?{datePrefix}:{})});
        const resolution=auto&&job?resolveIntimacy(now,job,result):(()=>{const intimacy=applySmartIntimacy(now,result,index);return {intimacy,intimacyDetails:[intimacyDetail(now,index-1,result.intimacy,intimacy,intimacyOn(nowOpts)?'smart':'not-asked',intimacyOn(nowOpts)&&!result.localOnly&&!!smartModule.cleanForSmart(now.chat[index-1]?.mes))]};})();
        const {intimacy,localFallback,intimacyDetails}=resolution;
        const after=state();
        const rows=buildSmartStatusRows({result,before,after,settings:nowOpts,intimacyDetails,rejectedDate:dateCandidate&&!result.storyDate?dateCandidate:null}),later=now.chat.length>length;
        report({kind:'ok',detailVersion:1,...(retryCount?{retryCount}:{}),intimacy,intimacyDetails,rows:later?rows.filter(row=>!SMART_SCENE_KEYS.has(row.key)):rows,
            effectiveRows:later?[]:rows.effectiveRows,...(later?{effectiveUnavailable:'later-replies'}:{}),
            ...(result.localOnly?{localOnly:true}:{}),...(result.partial?{partial:true}:{}),...(localFallback?{localFallback:true}:{}),...(result.omitted?{omitted:result.omitted}:{})},after);
        publishState(after);return result;
    } catch (error) {
        if(manualRequest?.retired)throw staleSmartError('原回复已删除，识别结果未保存','deleted');
        if(Number.isSafeInteger(error?.retryCount))retryCount=error.retryCount;
        failed(error);
        throw error;
    } finally {
        if(manualRequest)manualSmartRequests.delete(manualRequest);
        recognizing--;
        if(!recognizing){while(smartIdleWaiters.length)smartIdleWaiters.shift()();}
        releaseSmartIdleWaiters();
    }
}
let memoryKey='', memoryScene=null, memoryRevision=0, memoryEventKey='', memoryRefreshPending=false, memoryReading=false;
const storyPregnancyCache={user:{key:'',value:null},character:{key:'',value:null}};
const pregnancyRevealCache={user:{key:'',value:null},character:{key:'',value:null}};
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
function memoryFor(c,opts,hash,roles,smartExclusive=false) {
    if (smartExclusive || !c.chatId || !opts.enabled || opts.readMemoryPlugins!==true) {memoryKey='';memoryScene=null;return null;}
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
const personaBirthdayEventId=name=>`persona-birthday-${fingerprint(String(user_avatar ?? name ?? ''))}`;
function readPersonaBirthdayOverride(c) {
    const scope=personaBirthdayScope(),stored=globalData(c).personaBirthdayOverrides;
    const value=scope && stored && typeof stored==='object' && !Array.isArray(stored) && Object.hasOwn(stored,scope) ? stored[scope] : null;
    return validBirthdayMonthDay(value) ? {scope,month:value.month,day:value.day} : {scope,month:null,day:null};
}
const cardBirthdayScope=c=>{const a=characterIdentity(c);return a?`card-${fingerprint(a)}`:null;};
const cardBirthdayEventId=c=>{const a=characterIdentity(c);return a?`card-birthday-${fingerprint(a)}`:null;};
function readCardBirthdayOverride(c) {
    const scope=cardBirthdayScope(c),stored=globalData(c).cardBirthdayOverrides;
    const value=scope && stored && typeof stored==='object' && !Array.isArray(stored) && Object.hasOwn(stored,scope) ? stored[scope] : null;
    return validBirthdayMonthDay(value) ? {scope,month:value.month,day:value.day} : {scope,month:null,day:null};
}
const BDAY_CHAR_TEXT_MAX=12000,BDAY_PERSONA_TEXT_MAX=8000,BDAY_CACHE_MAX=60;
const BDAY_BOOK_KEY_RE=/(?:生日|生辰|诞辰|出生日期|birthday|date\s+of\s+birth)/i;
const BDAY_BOOK_MONTH_DAY_RE=/(?:\d{1,2}\s*[月.\/\-]\s*\d{1,2}|[一二三四五六七八九十]{1,3}\s*月\s*[一二三四五六七八九十]{1,3}\s*[日号]?)/;
const BDAY_BOOK_MAX_ITEMS=6,BDAY_BOOK_BUDGET=3000,BDAY_BOOK_SNIPPET=1200,BDAY_BOOK_MIN_BUDGET=80;
// 世界书条目的归属只看条目自带的 comment/名称/关键词和正文里的“姓名：/name:”字段：
// own=明确是主角本人，other=明确是别人，unknown=没写清是谁。智能模式只把这层归属当作资料标签交给模型判断，
// 不用本地正则替模型下结论；本地模式只采信明确归属本人的条目，避免把旁人日期记成主角生日。
const BDAY_BOOK_OTHER_LABEL=/(?:配角|路人|龙套|群演|NPC|其他角色|其他人物|其他成员|第三方|第三人|次要角色|背景角色|家人|家属|亲属|家庭成员|朋友|好友|同学|同事|上司|下属|老师|学生|室友|邻居|宠物|父亲|母亲|爸爸|妈妈|父母|爷爷|奶奶|外公|外婆|祖父|祖母|哥哥|弟弟|姐姐|妹妹|兄长|姐妹|兄弟|儿子|女儿|孩子|丈夫|妻子|老公|老婆|恋人|对象|男友|女友|other\s+characters?)/i;
function bdayBookEntryMeta(e) {
    const comment=typeof e?.comment==='string'?e.comment:'';
    const name=typeof e?.name==='string'?e.name:'';
    const keys=(Array.isArray(e?.keys)?e.keys:Array.isArray(e?.key)?e.key:[]).filter(x=>typeof x==='string'&&x.trim());
    return {comment,name,keys,labels:[comment,name,...keys].filter(x=>typeof x==='string'&&x.trim())};
}
const BDAY_BOOK_NAME_FIELD_RE=/(?:^|[\s\n|｜，,；;。])(?:姓名|名字|名称|char_name|chinese_name|name)\s*[:：]\s*["'“”‘’]?([^\s\n"'“”‘’，,；;。|｜]{1,20})/gi;
const BDAY_BOOK_RELATION_FIELD_RE=new RegExp('(?:^|[\\s\\n|｜，,；;。])(?:'+BDAY_BOOK_OTHER_LABEL.source+')\\s*[:：]\\s*["\'“”‘’]?([^\\s\\n"\'“”‘’，,；;。|｜]{1,20})','gi');
const BDAY_BOOK_CHAR_BIRTHDAY_RE=new RegExp('\\{\\{char\\}\\}\\s*(?:的)?\\s*(?:'+BDAY_BOOK_KEY_RE.source+')','i');
function bdayBookFieldNames(content,re) {
    const text=String(content||''),names=[];names.matches=[];re.lastIndex=0;let m;
    while((m=re.exec(text))){const value=(m[1]||'').trim();if(value){names.matches.push({value,index:m.index});if(!names.includes(value))names.push(value);}if(re.lastIndex===m.index)re.lastIndex++;}
    return names;
}
function bdayBookSubjectName(content) {
    const names=bdayBookFieldNames(content,BDAY_BOOK_NAME_FIELD_RE);
    return names.length?names[0]:'';
}
function bdayBookOwner(e,content,ownName,birthdayIndex) {
    const {comment,name,labels}=bdayBookEntryMeta(e),own=String(ownName||'').trim(),text=String(content||'');
    const isOwnName=value=>!!own&&(value===own||value==='主角'+own);
    const isOwnSubject=value=>value==='{{char}}'||isOwnName(value);
    const subjects=bdayBookFieldNames(text,BDAY_BOOK_NAME_FIELD_RE);
    const relations=bdayBookFieldNames(text,BDAY_BOOK_RELATION_FIELD_RE);
    const hasBirthday=Number.isFinite(birthdayIndex);
    const before=hasBirthday?relations.matches.filter(x=>x.index<birthdayIndex):relations.matches;
    const localRelations=hasBirthday?(before.length?[before[before.length-1].value]:[]):relations;
    if(subjects.length) {
        if(subjects.length>1)return 'unknown';
        const subject=subjects[0];
        if(!isOwnSubject(subject))return 'other';
        if(localRelations.some(value=>!isOwnSubject(value)))return 'unknown';
        return 'own';
    }
    if(localRelations.length) {
        const ownCount=localRelations.filter(isOwnSubject).length;
        return ownCount&&ownCount<localRelations.length?'unknown':'other';
    }
    if(isOwnName(comment.trim())||isOwnName(name.trim()))return 'own';
    if(BDAY_BOOK_CHAR_BIRTHDAY_RE.test(text)||labels.some(x=>x.includes('{{char}}')))return 'own';
    if(labels.some(x=>BDAY_BOOK_OTHER_LABEL.test(x)))return 'other';
    return 'unknown';
}
function bdayBookLabel(e,subject) {
    const {comment,keys,name}=bdayBookEntryMeta(e);
    const who=String(subject||'').trim();
    const mark=comment.trim()||name.trim();
    if(who)return `【词条：${mark&&!mark.includes(who)?`${mark}｜${who}`:mark||who}】`;
    const fallback=mark||keys.slice(0,4).join('、');
    return fallback?`【词条：${fallback}】`:'';
}
// 只取启用条目里明确写到生日的连续原文片段（不拼接非连续字段，保证逐字引用可核验）。
// 排序只做输入优先级：明确本人的条目与含具体月日的条目优先，通用“生日习俗”类无日期条目靠后，避免挤占名额。
function cardBirthdayBookCandidates(c) {
    const card=c.characters?.[c.characterId];if(!card)return [];
    const books=[card.data?.character_book,card.character_book];
    const entries=[];
    for(const b of books)if(Array.isArray(b?.entries))for(const e of b.entries)entries.push(e);
    const ownName=String(card.name||card.data?.name||'').trim();
    const candidates=[];
    for(const e of entries) {
        if(!e||typeof e!=='object'||e.disable===true||e.enabled===false)continue;
        const content=typeof e.content==='string'?e.content:'';
        if(!content.trim())continue;
        const m=BDAY_BOOK_KEY_RE.exec(content);
        if(!m)continue;
        const owner=bdayBookOwner(e,content,ownName,m.index);
        let score=0;
        if(owner==='own')score+=4;
        if(BDAY_BOOK_MONTH_DAY_RE.test(content.slice(Math.max(0,m.index-60),m.index+160)))score+=4;
        candidates.push({content,index:candidates.length,score,m,owner,label:bdayBookLabel(e,bdayBookSubjectName(content))});
    }
    candidates.sort((a,b)=>b.score-a.score||a.index-b.index);
    const out=[],seen=new Set();
    let budget=BDAY_BOOK_BUDGET;
    for(const item of candidates) {
        if(out.length>=BDAY_BOOK_MAX_ITEMS||budget<BDAY_BOOK_MIN_BUDGET)break;
        const {content,m}=item;
        let piece=content;
        if(piece.length>budget||piece.length>BDAY_BOOK_SNIPPET) {
            const limit=Math.min(budget,BDAY_BOOK_SNIPPET,content.length);
            const lead=Math.min(Math.floor(limit/2),m.index);
            let start=Math.max(0,m.index-lead);
            if(start+limit>content.length)start=Math.max(0,content.length-limit);
            piece=content.slice(start,start+limit);
        }
        if (item.owner === 'own' && piece.includes('\n') && piece.split(BDAY_BOOK_KEY_RE).length === 2) {
            const nameRe=BDAY_BOOK_NAME_FIELD_RE;nameRe.lastIndex=0;
            const rel=Math.max(0,piece.indexOf(m[0]));
            const bStart=piece.lastIndexOf('\n',rel-1)+1;
            const bEnd=piece.indexOf('\n',rel);
            const bLine=piece.slice(bStart,bEnd<0?piece.length:bEnd);
            const parts=[];let nm;
            while((nm=nameRe.exec(piece))){
                const nStart=piece.lastIndexOf('\n',nm.index)+1;
                const nEnd=piece.indexOf('\n',nm.index+nm[0].length);
                const line=piece.slice(nStart,nEnd<0?piece.length:nEnd);
                if(line&&!parts.includes(line))parts.push(line);
                if(nameRe.lastIndex===nm.index)nameRe.lastIndex++;
            }
            if(parts.length&&bLine&&bLine.includes(m[0])&&BDAY_BOOK_MONTH_DAY_RE.test(bLine)&&!parts.includes(bLine))parts.push(bLine);
            if(parts.some(line=>line.includes(m[0]))) {
                parts.sort((a,b)=>piece.indexOf(a)-piece.indexOf(b));
                piece=parts.join('\n');
            }
        }
        // 任何返回片段都必须包含关键词本身，绝不产出切掉关键词的残片
        if(!piece.includes(m[0])||!piece.trim()||seen.has(piece))continue;
        seen.add(piece);
        let text=item.label?`${item.label}\n${piece}`:piece;
        if(text.length>budget)text=piece;
        if(text.length>budget)continue;
        out.push({piece,text,owner:item.owner});
        budget-=text.length;
    }
    return out;
}
function cardBirthdayText(c) {
    const card=c.characters?.[c.characterId];if(!card)return '';
    const seen=new Set(),parts=[];
    for(const value of [card.description,card.personality,card.data?.description,card.data?.personality]) {
        if(typeof value!=='string'||!value.trim()||seen.has(value))continue;
        seen.add(value);parts.push(value);
    }
    const fullMain=parts.join('\n');
    const candidates=cardBirthdayBookCandidates(c);
    const ownParts=candidates.filter(x=>x.owner==='own'&&!seen.has(x.text)).map(x=>x.text);
    const otherParts=candidates.filter(x=>x.owner!=='own'&&!seen.has(x.text)).map(x=>x.text);
    const out=[];let len=0;
    const push=value=>{if(!value)return false;const add=(out.length?1:0)+value.length;if(len+add>BDAY_CHAR_TEXT_MAX)return false;out.push(value);len+=add;return true;};
    // 本人世界书条目先占预算，保证补漏不被长描述挤掉；主描述紧随；通用/旁人条目最后填剩余，避免通用内容挤掉主资料写在尾部的生日
    for(const value of ownParts)push(value);
    if(fullMain)push(fullMain.slice(0,Math.max(0,BDAY_CHAR_TEXT_MAX-len-(out.length?1:0))));
    for(const value of otherParts)push(value);
    return out.join('\n');
}
// 本地识别：描述与人格已读出唯一生日时绝不混入世界书旁人日期；只有主字段没读出时，才用明确归属本人的世界书条目兜底。
function localCardBirthday(c,card,avatar,name) {
    const fields=[card.description,card.personality,card.data?.description,card.data?.personality].filter(x=>typeof x==='string');
    const own=cardBirthdayBookCandidates(c).filter(x=>x.owner==='own').map(x=>x.piece);
    const key=JSON.stringify([avatar,name,fields,own]);
    if(key!==cardBirthdayKey) {
        cardBirthdayValue=cardBirthday(fields,name,'char') || (own.length?cardBirthday(own,name,'char'):null);
        cardBirthdayKey=key;
    }
    return cardBirthdayValue;
}
function personaBirthdayText(c) {const text=personaText(c);return typeof text==='string'?text.slice(0,BDAY_PERSONA_TEXT_MAX):'';}
let bdayJobs=[],bdayChain=Promise.resolve(),bdayTimer=null;
const bdayFailed=new Set(),bdayScheduled=new Set(),bdayInflight=new Map();
function smartBirthdayKey(c,opts,role,name,text) {
    const identity=role==='user'?(typeof user_avatar==='string'?user_avatar.trim():''):(characterIdentity(c)||'');
    let model='';try{model=c.getChatCompletionModel?.()||stOpenAI.getChatCompletionModel?.()||'';}catch{}
    const route=JSON.stringify([opts.smartProfileId||'',opts.smartModels||{},c.mainApi||'',c.chatCompletionSettings?.chat_completion_source||'',c.chatCompletionSettings?.custom_url||'',model]);
    return fingerprint(JSON.stringify([role,identity,name||'',fingerprint(String(text||'')),route]));
}
function readSmartBirthdayCache(c,key) {
    const stored=globalData(c).smartBirthdayCache;
    const value=stored&&typeof stored==='object'&&!Array.isArray(stored)?stored[key]:null;
    if(!value||typeof value!=='object')return null;
    if(value.status==='none')return {status:'none',month:null,day:null};
    if(value.status==='found'&&validBirthdayMonthDay(value))return {status:'found',month:value.month,day:value.day};
    return null;
}
function writeSmartBirthdayCache(c,key,value) {
    const root=globalData(c),stored=root.smartBirthdayCache;
    const next=stored&&typeof stored==='object'&&!Array.isArray(stored)?{...stored}:{};
    delete next[key];next[key]={status:value.status,month:value.status==='found'?value.month:null,day:value.status==='found'?value.day:null};
    let keys=Object.keys(next);
    while(keys.length>BDAY_CACHE_MAX){delete next[keys[0]];keys=keys.slice(1);}
    root.smartBirthdayCache=next;
    c.saveSettingsDebounced?.();
}
function smartBirthdayConnections(c,opts) {
    const id=opts.smartProfileId||'';
    const custom=id.startsWith(CUSTOM_PREFIX)?customConnections.resolve(id):null;
    const saved=id&&!custom?getSavedProfile(c,id,stOpenAI):null;
    return {custom,saved};
}
function bdayAccountId() {
    try {
        if(stUser.accountsEnabled && !stUser.currentUser)return '';
        return stUser.getCurrentUserHandle?.() || stUser.currentUser?.handle || 'default-user';
    } catch { return ''; }
}
function bdayOverrideSnapshot(c,side) {
    const value=side==='card'?readCardBirthdayOverride(c):readPersonaBirthdayOverride(c);
    const valid=validBirthdayMonthDay(value);
    return JSON.stringify([value?.scope||null,valid?value.month:null,valid?value.day:null]);
}
function bdaySwitchSnapshot(opts,side) {
    return JSON.stringify([
        opts?.enabled!==false,
        opts?.smartEnabled===true,
        opts?.calendarEnabled!==false,
        side==='card'?opts?.cardBirthday!==false:opts?.personaBirthday!==false
    ]);
}
function bdayRequestState(c,opts,side) {
    if(!c)return null;
    if(side==='card'&&!c.characters?.[c.characterId])return null;
    const scope=side==='card'?cardBirthdayScope(c):personaBirthdayScope();
    if(!scope)return null;
    const role=side==='user'?'user':'char';
    const name=side==='card'?(c.name2||c.characters?.[c.characterId]?.name||'角色'):(c.name1||c.userName||'玩家');
    const text=side==='card'?cardBirthdayText(c):personaBirthdayText(c);
    if(!text.trim())return null;
    return {role,name,text,scope,cacheKey:smartBirthdayKey(c,opts,role,name,text)};
}
function bdayConnectionSnapshot(c,opts) {
    try {
        const {custom,saved}=smartBirthdayConnections(c,opts);
        return smartConnectionSnapshot(opts,custom,saved);
    } catch { return ''; }
}
function bdayRequestSnapshot(c,opts,side,state) {
    const current=state||bdayRequestState(c,opts,side);
    if(!current)return null;
    return {
        account:bdayAccountId(),
        chat:c.chatId||'',
        chatKey:chatKey(c),
        side,
        scope:current.scope,
        cacheKey:current.cacheKey,
        switches:bdaySwitchSnapshot(opts,side),
        connection:bdayConnectionSnapshot(c,opts),
        override:bdayOverrideSnapshot(c,side)
    };
}
function bdaySnapshotCurrent(snapshot) {
    if(!snapshot)return false;
    try {
        const c=context();
        if(!c||!c.chatId)return false;
        if(bdayAccountId()!==snapshot.account)return false;
        if(c.chatId!==snapshot.chat||chatKey(c)!==snapshot.chatKey)return false;
        const opts=settings(c),side=snapshot.side;
        if(bdaySwitchSnapshot(opts,side)!==snapshot.switches)return false;
        const state=bdayRequestState(c,opts,side);
        if(!state||state.cacheKey!==snapshot.cacheKey||state.scope!==snapshot.scope)return false;
        if(bdayConnectionSnapshot(c,opts)!==snapshot.connection)return false;
        if(bdayOverrideSnapshot(c,side)!==snapshot.override)return false;
        return true;
    } catch { return false; }
}
function scheduleBdayTimer(ms) {
    if(bdayTimer!=null)clearTimeout(bdayTimer);
    bdayTimer=setTimeout(()=>{bdayTimer=null;runBdayJobs();},ms);
    if(typeof bdayTimer?.unref==='function')bdayTimer.unref();
}
function scheduleBdayJob(job) {
    if(!job||!job.cacheKey||bdayScheduled.has(job.cacheKey)||bdayInflight.has(job.cacheKey))return;
    bdayScheduled.add(job.cacheKey);bdayJobs.push(job);scheduleBdayTimer(500);
}
function runBdayJobs() {
    if(!bdayJobs.length)return bdayChain;
    const jobs=bdayJobs;bdayJobs=[];
    bdayChain=bdayChain.then(async()=>{
        for(const job of jobs) {
            bdayScheduled.delete(job.cacheKey);
            if(bdayInflight.has(job.cacheKey))continue;
            const c=context(),opts=settings(c),side=job.side;
            if(opts.enabled===false||opts.smartEnabled!==true||!c.chatId)continue;
            if(opts.calendarEnabled===false)continue;
            if(side==='card'&&opts.cardBirthday===false)continue;
            if(side==='user'&&opts.personaBirthday===false)continue;
            const scope=side==='card'?cardBirthdayScope(c):personaBirthdayScope();
            if(!scope||scope!==job.scope)continue;
            if(side==='card'&&!c.characters?.[c.characterId])continue;
            const override=side==='card'?readCardBirthdayOverride(c):readPersonaBirthdayOverride(c);
            if(validBirthdayMonthDay(override))continue;
            const role=side==='user'?'user':'char';
            const name=side==='card'?(c.name2||c.characters?.[c.characterId]?.name||'角色'):(c.name1||c.userName||'玩家');
            const text=side==='card'?cardBirthdayText(c):personaBirthdayText(c);
            if(!text.trim())continue;
            const cacheKey=smartBirthdayKey(c,opts,role,name,text);
            if(cacheKey!==job.cacheKey||readSmartBirthdayCache(c,cacheKey)||bdayFailed.has(cacheKey))continue;
            const state={role,name,text,scope,cacheKey};
            const snapshot=bdayRequestSnapshot(c,opts,side,state);
            let task;
            task=(async()=>{
                const {custom,saved}=smartBirthdayConnections(c,opts);
                const retries=typeof smartModule.smartRetryCount==='function'?smartModule.smartRetryCount(opts):0;
                const executed=await smartModule.retrySmartRequest(
                    ()=>smartModule.recognizeBirthday(c,opts,{role,name,text},custom,stOpenAI,saved),
                    {retries,isCurrent:()=>bdaySnapshotCurrent(snapshot)}
                );
                const result=executed?.value||executed;
                if(!bdaySnapshotCurrent(snapshot))throw staleSmartError('生日读取已取消或失效');
                if(result&&(result.status==='found'||result.status==='none')) {
                    const outcome={status:result.status,month:result.status==='found'?result.month:null,day:result.status==='found'?result.day:null};
                    writeSmartBirthdayCache(c,cacheKey,outcome);
                    bdayFailed.delete(cacheKey);
                    try{refresh();}catch{}
                    return outcome;
                }
                const formatError=smartModule.smartFailureKind?Object.assign(new Error('生日读取格式不符'),{smartFailureKind:'format'}):new Error('生日读取格式不符');
                throw formatError;
            })();
            task.bdaySnapshot=snapshot;
            bdayInflight.set(cacheKey,task);
            try {
                await task;
            } catch(error) {
                if(error?.code==='RUCHANG_SMART_STALE'||!bdaySnapshotCurrent(snapshot))continue;
                if(/识别正在进行/.test(String(error?.message||''))||smartModule.smartFailureKind(error)==='busy') {
                    if((job.busyRetries||0)<5){job.busyRetries=(job.busyRetries||0)+1;if(!bdayScheduled.has(cacheKey)){bdayScheduled.add(cacheKey);bdayJobs.push(job);}scheduleBdayTimer(1500);}
                    continue;
                }
                bdayFailed.add(cacheKey);
                try{refresh();}catch{}
                continue;
            } finally {if(bdayInflight.get(cacheKey)===task)bdayInflight.delete(cacheKey);}
        }
    }).catch(()=>{});
    return bdayChain;
}
function scheduleMissingBirthdayJobs(c,opts,names) {
    if(opts.enabled===false||opts.smartEnabled!==true||opts.calendarEnabled===false||!c.chatId)return;
    const check=side=>{
        if(side==='card'?opts.cardBirthday===false:opts.personaBirthday===false)return;
        const role=side==='user'?'user':'char';
        const scope=side==='card'?cardBirthdayScope(c):personaBirthdayScope();
        if(!scope)return;
        if(side==='card'&&!c.characters?.[c.characterId])return;
        if(validBirthdayMonthDay(side==='card'?readCardBirthdayOverride(c):readPersonaBirthdayOverride(c)))return;
        const name=side==='card'?(names.character||''):(names.user||'');
        const text=side==='card'?cardBirthdayText(c):personaBirthdayText(c);
        if(!text.trim())return;
        const cacheKey=smartBirthdayKey(c,opts,role,name,text);
        if(readSmartBirthdayCache(c,cacheKey)||bdayFailed.has(cacheKey)||bdayScheduled.has(cacheKey)||bdayInflight.has(cacheKey))return;
        scheduleBdayJob({kind:'birthday',side,cacheKey,scope,name,text,busyRetries:0});
    };
    check('card');check('user');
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
function birthdayStatusFor(md,event,data,id,canDerive) {
    if(!md)return 'none';
    if(canDerive)return birthdayStatus(md,event,data,id);
    return (data.tombstones||[]).includes(id)?'deleted':'found';
}
function cardBirthdayEvent(c,opts,data,events,storyDate,name,read={},override={}) {
    if(opts.cardBirthday===false){read.card='off';return null;}
    const avatar=characterIdentity(c),card=avatar ? c.characters?.[c.characterId] : null;
    if(!card){read.card='na';return null;}
    const smartOn=opts.enabled!==false && opts.smartEnabled===true;
    const canDerive=opts.calendarEnabled!==false && validDate(storyDate) && !!c.chatId;
    const manual=validBirthdayMonthDay(override)?{month:override.month,day:override.day}:null;
    read.cardManual=manual;
    const id=`card-birthday-${fingerprint(avatar)}`;
    const who=typeof name==='string'?name.trim():'';
    const text=smartOn?cardBirthdayText(c):'';
    const cacheKey=smartOn?smartBirthdayKey(c,opts,'char',name||'',text):'';
    let md=null,auto=null,status='none',shouldSchedule=false;
    if(manual) {
        md=manual;
        if(smartOn){const hit=readSmartBirthdayCache(c,cacheKey);auto=hit&&hit.status==='found'?{month:hit.month,day:hit.day}:null;}
        else auto=localCardBirthday(c,card,avatar,name);
    } else if(smartOn) {
        if(!text.trim()){status='none';}
        else {
            const hit=readSmartBirthdayCache(c,cacheKey);
            if(hit&&hit.status==='found'){md={month:hit.month,day:hit.day};auto=md;status='found';}
            else if(hit&&hit.status==='none'){status='none';}
            else if(bdayFailed.has(cacheKey)){status='failed';}
            else if(opts.calendarEnabled===false){status='none';}
            else {status='loading';shouldSchedule=true;}
        }
    } else {
        md=localCardBirthday(c,card,avatar,name);auto=md;
    }
    read.cardAutoMonthDay=auto||null;
    const event=canDerive&&md ? derivedBirthday({id,md,who,fallback:'角色'},data,events,storyDate) : null;
    if(manual)read.card=birthdayStatusFor(md,event,data,id,canDerive);
    else if(smartOn&&(status==='loading'||status==='failed'||status==='none'))read.card=status;
    else read.card=birthdayStatusFor(md,event,data,id,canDerive);
    if(shouldSchedule&&text.trim())scheduleBdayJob({kind:'birthday',side:'card',cacheKey,scope:cardBirthdayScope(c),name:name||'',text,busyRetries:0});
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
    const scope=personaBirthdayScope();
    if(!scope){read.persona='na';return null;}
    const smartOn=opts.enabled!==false && opts.smartEnabled===true;
    const canDerive=opts.calendarEnabled!==false && validDate(storyDate) && !!c.chatId;
    const manual=validBirthdayMonthDay(override)?{month:override.month,day:override.day}:null;
    read.personaManual=manual;
    const id=personaBirthdayEventId(name);
    const who=typeof name==='string'?name.trim():'';
    // 界面查缓存和后台写缓存必须用同一份资料。仅本地模式读取全部人设。
    const text=smartOn ? personaBirthdayText(c) : personaText(c);
    const cacheKey=smartBirthdayKey(c,opts,'user',name||'',text);
    let md=null,auto=null,status='none',shouldSchedule=false;
    if(manual) {
        md=manual;
        if(smartOn){const hit=readSmartBirthdayCache(c,cacheKey);auto=hit&&hit.status==='found'?{month:hit.month,day:hit.day}:null;}
        else if(text.trim()) {
            const key=JSON.stringify([user_avatar ?? null,name,text]);
            if(key!==personaBirthdayKey){personaBirthdayKey=key;personaBirthdayValue=cardBirthday([text],name,'user');}
            auto=personaBirthdayValue;
        }
    } else if(smartOn) {
        if(!text.trim()){status='none';}
        else {
            const hit=readSmartBirthdayCache(c,cacheKey);
            if(hit&&hit.status==='found'){md={month:hit.month,day:hit.day};auto=md;status='found';}
            else if(hit&&hit.status==='none'){status='none';}
            else if(bdayFailed.has(cacheKey)){status='failed';}
            else if(opts.calendarEnabled===false){status='none';}
            else {status='loading';shouldSchedule=true;}
        }
    } else {
        if(!text.trim()){status='none';}
        else {
            const key=JSON.stringify([user_avatar ?? null,name,text]);
            if(key!==personaBirthdayKey){personaBirthdayKey=key;personaBirthdayValue=cardBirthday([text],name,'user');}
            md=personaBirthdayValue;auto=md;
        }
    }
    read.personaAutoMonthDay=auto||null;
    const event=canDerive&&md ? derivedBirthday({id,md,who,fallback:'我'},data,events,storyDate) : null;
    if(manual)read.persona=birthdayStatusFor(md,event,data,id,canDerive);
    else if(smartOn&&(status==='loading'||status==='failed'||status==='none'))read.persona=status;
    else read.persona=birthdayStatusFor(md,event,data,id,canDerive);
    if(shouldSchedule&&c.chatId&&text.trim())scheduleBdayJob({kind:'birthday',side:'user',cacheKey,scope,name:name||'',text,busyRetries:0});
    return event;
}
const floorBirthdayCache=new WeakMap();
function floorLocalBirthday(message,names) {
    const key=JSON.stringify([message.mes,!!message.is_user,names?.user||'',names?.character||'']);
    const cached=floorBirthdayCache.get(message);
    if(cached?.key===key)return cached.fact;
    let fact=null;
    try {
        fact=deriveTimeline([message],null,'manual',null,false,null,names).events.find(e=>e.type==='birthday'&&typeof e.id==='string'&&e.id.startsWith('auto-birthday-'))||null;
    } catch {}
    floorBirthdayCache.set(message,{key,fact});
    return fact;
}
function smartBirthdayAliases(c,data,localEvents) {
    const links=new Map();
    const localBirthdays=(localEvents||[]).filter(e=>e?.type==='birthday'&&typeof e.id==='string'&&e.id.startsWith('auto-birthday-'));
    if(!localBirthdays.length)return links;
    const localMap=new Map(localBirthdays.map(e=>[e.id,e]));
    const items=Array.isArray(data?.smart)?data.smart:[];
    if(!items.length)return links;
    const rows=smartLog(data),owner=smartOwner(c);
    const hashes=messagesHashPrefixes(c.chat,[c.chat.length,...items.map(x=>x?.index),...rows.map(r=>r?.floor+1)]);
    const check=smartPrefixCheck(c,hashes);
    let dates;
    const dateKey=index=>(dates??=datePrefixes(c.chat,items.map(x=>x?.index))).get(index);
    const norm=s=>String(s||'').trim().replace(/的生日$/,'生日');
    for(const x of items){
        if(!x||!Number.isInteger(x.index)||!check(x,x.index))continue;
        const floor=x.index-1,m=c.chat[floor];
        if(!m||m.is_user||m.is_system||m.deleted||m.extra?.bbs_omit||typeof m.mes!=='string')continue;
        const bound=matchesBinding(x,rows,owner,m);
        if(bound===false)continue;
        const key=x.datePrefix||verifiedLegacy.get(x)?.datePrefix;
        if(key&&key!==dateKey(x.index))continue;
        const autoId=`auto-birthday-${fingerprint(m.send_date || `index:${floor}`)}`;
        const local=localMap.get(autoId);
        if(!local)continue;
        for(const e of Array.isArray(x.events)?x.events:[]){
            if(!e||e.type!=='birthday'||typeof e.id!=='string'||!e.id.startsWith('smart-')||!validDate(e.date))continue;
            if(norm(local.title)!==norm(e.title)||local.date!==e.date)continue;
            if(!links.has(autoId))links.set(autoId,new Set());
            links.get(autoId).add(e.id);
        }
    }
    return links;
}
function mergeDerivedEvents(localEvents,smartEvents,data,sourceAliases=new Map()) {
    const all=[...new Map([...localEvents,...smartEvents].map(e=>[e.id,e])).values()];
    const tombstones=new Set(data.tombstones||[]),overrides=data.overrides||{};
    const idsOf=event=>{
        const ids=[event.id];
        if(event.type==='birthday'){
            if(typeof event._autoBirthdayId==='string'&&!ids.includes(event._autoBirthdayId))ids.push(event._autoBirthdayId);
            if(typeof event.id==='string'&&event.id.startsWith('auto-birthday-'))
                for(const id of sourceAliases.get(event.id)||[])if(!ids.includes(id))ids.push(id);
        }
        return ids;
    };
    const effectiveOverride=event=>{
        for(const id of idsOf(event))if(Object.hasOwn(overrides,id))return overrides[id];
        return null;
    };
    const isDeleted=event=>idsOf(event).some(id=>tombstones.has(id));
    const groups=new Map();
    for(const event of all) {
        if(event.type!=='birthday' || typeof event.title!=='string') continue;
        const origin=typeof event.id==='string' && event.id.startsWith('smart-') ? 'smart' : typeof event.id==='string' && event.id.startsWith('auto-') ? 'local' : null;
        if(!origin)continue;
        const key=JSON.stringify([event.date,event.title.trim().replace(/的生日$/,'生日')]);
        if(!groups.has(key))groups.set(key,{local:[],smart:[]});
        groups.get(key)[origin].push(event);
    }
    const excluded=new Set();
    for(const group of groups.values()) {
        if(!group.local.length || !group.smart.length)continue;
        const duplicates=[...group.local,...group.smart];
        if(duplicates.some(isDeleted)) {duplicates.forEach(e=>excluded.add(e.id));continue;}
        const keep=duplicates.find(e=>!!effectiveOverride(e)) || duplicates[0];
        duplicates.filter(e=>e!==keep).forEach(e=>excluded.add(e.id));
    }
    return all.filter(e=>!isDeleted(e)&&!excluded.has(e.id)).map(e=>{
        const override=effectiveOverride(e);
        return override?{...e,...override,id:e.id}:e;
    });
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
    const previousProjection=projectionMode;
    projectionMode=!!activePrepassFor(context());
    try {return stateCore(previous);} finally {projectionMode=previousProjection;}
}
function stateCore(previous=null) {
    const c=context(),opts=settings(c),owner=selectedOwner(c),birthdayOverride=readPersonaBirthdayOverride(c),cardBirthdayOverride=readCardBirthdayOverride(c);
    const cycleMode=cycleModeOf(opts),dual=cycleMode!=='regular',allowsCustom=dual && cycleMode!=='abo';
    const boundScheme=cycleBinding(c).scheme;
    const smartExclusive=autoSettingsEnabled(c);
    const dateScope=JSON.stringify([chatKey(c),user_avatar ?? null,characterIdentity(c)]);
    if(dateScope!==pregnancyDateScope){pregnancyDateScope=dateScope;pregnancyDateCache={user:null,character:null};}
    if (!c.chatId) {memoryFor(c,opts,null,null,smartExclusive);timelineVariants.clear();weatherVariants.clear();weatherKey='';weatherEngine=null;weatherMonths.clear();return {settings:opts,cycleOwner:'user',cycleProfiles:{user:{id:'user',name:c.name1||c.userName||'玩家',available:false,cycle:{},cycleInfo:null,pregnancyVariationKey:null,cycleSharingSuppressed:false,discoveryPartnerName:'角色'},character:{id:'character',name:c.name2||'角色',available:false,cycle:{enabled:false},cycleInfo:null,pregnancyVariationKey:null,cycleSharingSuppressed:false,discoveryPartnerName:c.name1||c.userName||'玩家'}},weatherChatKey:'',memorySource:null,personaBirthdayOverride:birthdayOverride,cardBirthdayOverride,cycleSchemes:cycleSchemes(c).map(({id,name})=>({id,name})),cycleSchemeShared:false,cycleSchemeScope:null,discoveryPartnerName:'角色',defaultBackgroundGuidance:DEFAULT_BACKGROUND_GUIDANCE,backgroundGuidance:'',storyCardMessageId:null,storyDate:null,storyYear:null,storyEraYear:null,storyDateLabel:null,dateEstimated:false,dateYearKnown:true,storyTime:null,dateSource:'none',dateMode:'auto',events:[],cycle:{},cycleInfo:null,weather:{date:null,time:null,people:[]},preview:'',requestCheck:null,updateStatus:reloadGuard?.getStatus() ?? null,...bindingModel(c)};}
    if(!projectionMode)syncBoundScheme(c);
    const data=chatData(c), cal=data.calibration,prior=previous?.[STATE_INPUT];
    // Reuse only inside the same synchronous cycle edit, before invoking host
    // save callbacks. All independent reads still hash the live conversation.
    const reusable=prior && prior.chat===c.chat && prior.metadata===c.chatMetadata && prior.length===c.chat.length
        && prior.scope===dateScope;
    const hashes=reusable ? prior.hashes : messagesHashPrefixes(c.chat,[c.chat.length,cal?.index,...(data.smart||[]).map(x=>x.index),...smartLog(data).map(x=>x?.floor+1),pregnancyDateCache.user?.index,pregnancyDateCache.character?.index]);
    const hash=reusable ? prior.hash : hashes.get(c.chat.length),roles=reusable ? prior.roles : hashRoles(c);
    const memory=memoryFor(c,opts,hash,roles,smartExclusive);
    const character=c.characters?.[c.characterId], card=[character?.description,character?.personality,character?.scenario,character?.data?.description,character?.data?.scenario].filter(Boolean).join('\n');
    const names={user:c.name1||c.userName||'玩家',character:c.name2||character?.name||'角色'};
    const residenceFields=[character?.description,character?.personality,character?.data?.description,character?.data?.personality];
    const initialWeatherRegion=c.groupId==null&&characterIdentity(c)?cardResidenceRegion(residenceFields,names):'';
    const openingWeatherStart=smartExclusive?openingWeatherLocation(c,opts,hash):null;
    const birthdayNames={user:names.user,character:c.groupId!=null?'':names.character};
    const ownerKey=smartOwner(c),recent=smartLog(data),check=smartPrefixCheck(c,hashes),snapshotSet=validSmartResults(c,data,{hashes,recent,ownerKey,check});
    const provisionalFlow=projectionMode?currentPrepassFlow(c):null;
    const provisional=provisionalFlow?.result||null;
    const smart=snapshotSet.smart.slice().filter(x=>!provisionalFlow?.reuseRound||x.index<=provisionalFlow.index);
    if(provisional){
        const manual=data.dateMode==='manual';
        const storyDate=manual?null:(validDate(provisional.storyDate)?provisional.storyDate:null);
        const storyTime=manual?null:(typeof provisional.storyTime==='string'?provisional.storyTime:null);
        const weatherRegions=Array.isArray(provisional.weatherRegions)?provisional.weatherRegions:[];
        if(storyDate||storyTime||weatherRegions.length)smart.push({index:provisional.index,storyDate,storyTime,weatherRegions,events:[]});
    }
    const smartResults=smartExclusive?smart.filter(x=>validDate(x.storyDate)||typeof x.storyTime==='string').map(x=>({floor:x.index-1,date:validDate(x.storyDate)?x.storyDate:null,time:typeof x.storyTime==='string'?x.storyTime:null})):[];
    const smartDates=smart.filter(x=>validDate(x.storyDate)),lastDate=smartDates.at(-1),firstSmartDate=[...smartDates].sort((a,b)=>a.index-b.index)[0]||null;
    const validCal=cal && Number.isInteger(cal.index) && cal.index>=0 && cal.index<=c.chat.length && cal.prefix===hashes.get(cal.index) && validDate(cal.date) ? cal : null;
    // A pre-0.1.8 calibration becomes a manual lock at its last visible date.
    // Explicit auto mode ignores old calibration while retaining the original data.
    const legacy=!['auto','manual'].includes(data.dateMode) && !!validCal;
    const useSmart=smartExclusive && lastDate && (!legacy || !validCal || lastDate.index>validCal.index);
    const anchor=useSmart ? {date:lastDate.storyDate,index:lastDate.index,prefix:lastDate.prefix} : (legacy ? validCal : null);
    const anchorSource=useSmart ? 'smart' : 'manual';
    if(legacy&&!projectionMode) { const old=deriveTimeline(c.chat,anchor,anchorSource,null,true); data.dateMode='manual';data.manualDate=old.storyDate;data.manualSince=c.chat.length;c.saveMetadataDebounced(); }
    const dateMode=data.dateMode==='manual' ? 'manual' : 'auto';
    const lock=dateMode==='manual' ? {date:validDate(data.manualDate)?data.manualDate:null,index:Number.isInteger(data.manualSince)&&data.manualSince>=0?data.manualSince:c.chat.length} : null;
    const fillSeed=storyFillSeed(c),fillOptions=dateMode==='auto'&&!smartExclusive ? {autoFill:true,seed:fillSeed} : {};
    const firstDate=smartExclusive?firstDateAnchor(c,opts,data,{smart,hash}):null;
    const firstDateKey=smartExclusive?(firstDate?[firstDate.date,firstDate.time,firstDate.index,firstDate.source,firstDate.estimated===true,firstDate.yearKnown!==false,firstDate.precision||null,firstDate.label||null,firstDate.eraName||null,firstDate.eraYear||null,firstDate.eraSeason||null,firstDate.memorySource||null]:null):null;
    const smartCalibrationKey=smartExclusive?(firstSmartDate?[firstSmartDate.index,firstSmartDate.storyDate,firstSmartDate.prefix]:null):null;
    const smartTimelineKey=smartExclusive?JSON.stringify(smartResults):null;
    const key=JSON.stringify([chatKey(c),hash,roles,anchor,anchorSource,lock,memory,birthdayNames,fillOptions,smartCalibrationKey,smartExclusive,smartTimelineKey,firstDateKey,birthdayOverride,cardBirthdayOverride]);
    const hasChoices=c.chat.at(-1)?.swipes?.length>1;
    const {result,cycleDateCalibration}=timelineVariants.read(dateScope,key,hasChoices,()=>{
        const cachedTimeline=deriveTimelineWithMessageDates(c.chat,anchor,anchorSource,lock,true,memory,birthdayNames,{...fillOptions,smartOnly:smartExclusive,smartResults,...(smartExclusive?{firstDate}: {})});
        const cachedCycleDateCalibration=cachedTimeline.cycleDateCalibration||cachedTimeline.dateCalibration||null;
        return {result:cachedTimeline,cycleDateCalibration:cachedCycleDateCalibration};
    });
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
        const pregnancySnapshot=currentPregnancySnapshot(profileData,c.chat,profileChatKey(profileData,c),persona,id==='user' ? data.cycle?.pregnancy?.conceivedDate : baseCycle.pregnancy?.conceivedDate,user_avatar),registration=pregnancySnapshot.registration;
        let story=null;
        if(opts.enabled && opts.cycleEnabled && baseCycle.enabled!==false && baseCycle.pregnancy?.enabled===true && !pregnancySnapshot.identity) {
            const storyNames={...names,character:dual && characterIdentity(c)?names.character:''};
            const links=(profileData.pregnancyRevealLinks||[]).filter(x=>x?.chat===profileChatKey(profileData,c) && x.persona===persona);
            const storyKey=JSON.stringify([key,messageRevision,profileChatKey(profileData,c),id,persona,user_avatar,dual?characterIdentity(c):null,storyNames,profileData.pregnancyStoryBlocked||[],profileData.pregnancyBlocked||[],links]);
            const cache=storyPregnancyCache[id];
            if(cache.key!==storyKey) {
                const linkedDates=pregnancyDates.slice();
                const storyChat=links.length ? c.chat.map((m,i)=>{
                    if(!m?.is_system || m.extra?.bbs_hidden!==true || m.extra?.bbs_omit || m.deleted)return m;
                    const link=links.find(x=>x.token===messageToken(m,i) && x.page===replyPage(m));
                    if(!link)return m;
                    if(!linkedDates[i] && validDate(link.date))linkedDates[i]=link.date;
                    return {...m,is_system:false};
                }) : c.chat;
                cache.value=detectStoryPregnancy(storyChat,linkedDates,profileChatKey(profileData,c),persona,storyNames,profileData.pregnancyStoryBlocked||[],profileData.pregnancyBlocked||[],id);cache.key=storyKey;
            }
            story=cache.value;
            if(!result.storyDate && story && !story.date && story.ageKind!=='unknown'
                && Number.isInteger(story.index) && result.lastStoryTimeAdvance>story.index)story={...story,historical:true};
        }
        // Advanced data remains stored; the ordinary view never exposes or changes it.
        // A scheme switched pregnancy off while one was ongoing: apply it once nothing is active.
        if(id==='user' && baseCycle.pregnancyOffPending===true && opts.enabled && opts.cycleEnabled && baseCycle.enabled!==false && !projectionMode) {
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
        // Ordinary regular player pages use only the scheme/plan day-of-month entry. Project away a
        // legacy manual month-day date for calculation without deleting what the save still holds.
        // Character, pregnancy, postpartum, ABO and custom flows keep their own date pickers.
        const regularPlanPlayer=(!!boundScheme || !!startDay) && id==='user' && effectiveCycleKind(cycleMode,storedKind)==='regular'
            && !(baseCycle.pregnancy?.enabled===true && !!(baseCycle.pregnancy.conceivedDate || baseCycle.pregnancy.registration || baseCycle.pregnancy.story
                || pregnancySnapshot.identity || registration || story))
            && lactationRecord(profileData,c,persona)?.postpartum!==true;
        if(regularPlanPlayer) {
            cycle={...cycle,anchorDate:null};
            delete cycle.initialAnchorDate;
            delete cycle.initialAnchor;
            if(startDay) {
                const savedStart=baseCycle.initialAnchor;
                if(savedStart && savedStart.day===startDay && validDate(savedStart.date))cycle.initialAnchorDate=savedStart.date;
                else {
                    const date=firstStartDate(result.storyDate,startDay);
                    // An automatically filled story date is only used for now; the start is fixed on a real date.
                    if(date && result.dateEstimated)cycle.initialAnchorDate=date;
                    else if(date) {
                        cycle.initialAnchorDate=date;
                        if(!projectionMode){baseCycle.initialAnchor={day:startDay,date};access.shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();}
                    }
                }
            }
        } else if(startDay && !validDate(baseCycle.anchorDate)) {
            const savedStart=baseCycle.initialAnchor;
            if(savedStart && savedStart.day===startDay && validDate(savedStart.date))cycle.initialAnchorDate=savedStart.date;
            else {
                const date=firstStartDate(result.storyDate,startDay);
                // An automatically filled story date is only used for now; the start is fixed on a real date.
                if(date && result.dateEstimated)cycle.initialAnchorDate=date;
                else if(date) {
                    cycle.initialAnchorDate=date;
                    if(!projectionMode){baseCycle.initialAnchor={day:startDay,date};access.shared ? c.saveSettingsDebounced() : c.saveMetadataDebounced();}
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
        if(lossPlan && !lossDismissed(profileData,lossChat,persona,lossPlan.identity) && !projectionMode) {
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
        if(!projectionMode && rootLactation && !rootLactation.postpartum && typeof rootLactation.pregnancyKey==='string'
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
        // New judged pregnancies only: look for explicit later story facts in the visible
        // suffix, cached per message revision. Older and manually registered facts bypass this gate.
        const event=pregnancySnapshot.conceptionEvent;
        let pregnancyKnowledge=null;
        if(event && activePregnancy && cycle.discovery!=='known') {
            const start=event.manual ? event.revealStart : event.floor;
            let reveal=null;
            if(event.visible && Number.isSafeInteger(start) && start>=0 && start<=c.chat.length) {
                const revealKey=JSON.stringify([key,messageRevision,id,persona,event.id,start,names,profileData.pregnancyBlocked||[]]);
                const cache=pregnancyRevealCache[id];
                if(cache.key!==revealKey) {
                    const suffix=c.chat.slice(start).map(m=>!m || m.deleted || m.extra?.bbs_omit ? {mes:'',is_system:true} : m.is_system && m.extra?.bbs_hidden===true ? {...m,is_system:false} : m);
                    const fallbackDates=suffix.some((m,i)=>m && c.chat[start+i]?.is_system && c.chat[start+i]?.extra?.bbs_hidden===true)
                        ? deriveTimelineWithMessageDates(suffix,{date:cycle.pregnancy.conceivedDate,index:0},'manual',null,true,null,names).messageDates : [];
                    const dates=pregnancyDates.slice(start).map((date,i)=>date || fallbackDates[i] || null);
                    cache.value=detectStoryPregnancy(suffix,dates,profileChatKey(profileData,c),persona,names,[],profileData.pregnancyBlocked||[],id);
                    cache.key=revealKey;cache.start=start;cache.eventId=event.id;
                }
                reveal=cache.value;
            }
            const revealed=!!(reveal && validDate(reveal.date) && validDate(cycleDate) && reveal.date<=cycleDate);
            const delay=Number.isSafeInteger(cycle.discoveryDelayDays)&&cycle.discoveryDelayDays>=0 ? cycle.discoveryDelayDays : 10;
            const elapsed=validDate(cycleDate)&&validDate(cycle.pregnancy.conceivedDate) ? Math.round((Date.parse(`${cycleDate}T00:00:00Z`)-Date.parse(`${cycle.pregnancy.conceivedDate}T00:00:00Z`))/86400000) : -1;
            // 旧档 discoveryWait 字段保留不删数据，但界面开关已移除，不再让隐藏旧值阻断线索（可见的 discoveryDelayDays 仍生效）。
            if(!revealed)pregnancyKnowledge={restricted:true,clue:event.visible && elapsed>=delay};
        }
        const n=activePregnancy && opts.enabled!==false && opts.cycleEnabled!==false ? pregnancySnapshot.notice : null;
        const pregnancyNotice=n ? {id:JSON.stringify([chatKey(c),user_avatar??null,characterIdentity(c),id,n.id]),owner:id,date:n.date,source:n.source,floor:n.floor,recorded:n.recorded} : null;
        return {id,name:id==='user'?names.user:names.character,available:profileAvailable,cycle,cycleInfo,pregnancyVariationKey,cycleSharingSuppressed,pregnancyNotice,pregnancyKnowledge,discoveryPartnerName:id==='user'?discoveryPartnerName(c,names,card):names.user};
    }
    const cycleProfiles={user:makeProfile('user'),character:makeProfile('character')};
    const selected=cycleProfiles[owner];
    const {cycle,cycleInfo,pregnancyVariationKey,cycleSharingSuppressed,discoveryPartnerName:partnerName}=selected;
    const autoEventsOn=opts.enabled!==false&&opts.calendarEnabled!==false;
    const localMergeEvents=smartExclusive||!autoEventsOn?[]:result.events;
    const smartMergeEvents=smartExclusive&&autoEventsOn?smart.flatMap(item=>{
        const floor=(item.index??0)-1,m=c.chat[floor],events=item.events||[];
        const autoId=m&&!m.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&typeof m.mes==='string'
            ?`auto-birthday-${fingerprint(m.send_date || `index:${floor}`)}`:null;
        if(!autoId||!(Object.hasOwn(data.overrides||{},autoId)||(data.tombstones||[]).includes(autoId)))return events;
        const fact=floorLocalBirthday(m,names),owner=title=>typeof title==='string'?title.trim().replace(/(?:的)?生日$/,'').trim():'';
        if(!fact||!owner(fact.title))return events;
        return events.map(event=>{
            if(event?.type!=='birthday'||event.date!==fact.date||owner(event.title)!==owner(fact.title))return event;
            const copy={...event};
            Object.defineProperty(copy,'_autoBirthdayId',{value:autoId,enumerable:false});
            return copy;
        });
    }):[];
    const events=mergeDerivedEvents(localMergeEvents,smartMergeEvents,data,smartBirthdayAliases(c,data,localMergeEvents));
    events.push(...(data.events||[]));
    const birthdayReads={};
    const cardEvent=cardBirthdayEvent(c,opts,data,events,result.storyDate,names.character,birthdayReads,cardBirthdayOverride);
    if(cardEvent)events.push(cardEvent);
    const personaEvent=personaBirthdayEvent(c,opts,data,events,result.storyDate,names.user,birthdayOverride,birthdayReads);
    if(personaEvent)events.push({...personaEvent,source:'persona'});
    const storyDateLabel=dateMode==='auto' && (result.dateSource==='auto' || !result.storyDate) ? result.storyDateLabel ?? null : null;
    const model={settings:opts,cycleOwner:owner,cycleProfiles,weatherChatKey:chatKey(c),memorySource:smartExclusive?(firstDate?.source==='memory'?firstDate.memorySource||null:null):(memory?.source || null),personaBirthdayOverride:birthdayOverride,cardBirthdayOverride,cycleSchemes:cycleSchemes(c).map(({id,name})=>({id,name})),cycleSchemeShared:owner==='user' && playerShared(c),cycleSchemeScope:JSON.stringify([chatKey(c),user_avatar ?? null,owner,owner==='character'?characterIdentity(c):null,cycleMode,owner==='user' && playerShared(c)]),...bindingModel(c),storyCardMessageId:storyCardMessageId(c.chat),storyDate:result.storyDate,storyYear:result.storyYear,storyEraYear:result.storyEraYear,storyDateLabel,storyDatePrecision:result.storyDatePrecision,dateEstimated:result.dateEstimated===true,dateYearKnown:result.dateYearKnown!==false,storyTime:result.storyTime ?? null,pregnancyVariationKey,cycleSharingSuppressed,discoveryPartnerName:partnerName,dateSource:result.dateSource,dateMode,events,birthdayReads,cycle};
    const climate=opts.enabled && opts.weatherEnabled && opts.weatherAuto && climateGeneration?.chat===chatKey(c) ? climateGeneration.hints : [];
    const wk=JSON.stringify([dateScope,key,fillSeed,model.storyDate,model.storyTime,names,card,initialWeatherRegion,openingWeatherStart,data.weatherManual,data.weatherDays,data.weatherRegionManual,data.weatherRegionDays,data.weatherRegionCurrent,smart,smartExclusive,dateMode,opts.enabled,opts.weatherEnabled,opts.weatherAuto,opts.weatherRegion,opts.weatherPlace,opts.weatherCondition,opts.weatherTempEnabled,opts.weatherTemperature,opts.weatherIndoor,climate]);
    if(wk!==weatherKey) {
        weatherEngine=weatherVariants.read(dateScope,wk,hasChoices,()=>deriveWeatherEngine({messages:c.chat,storyDate:model.storyDate,storyTime:model.storyTime,messageDates:result.messageDates,names,card,initialRegion:initialWeatherRegion,...(smartExclusive&&openingWeatherStart?{openingLocation:openingWeatherStart}:{}),smart,smartValidated:true,smartOnly:smartExclusive,memoryScene:memory,worldClimateHints:climate,manual:data.weatherManual||{},days:data.weatherDays||{},regionManual:data.weatherRegionManual||{},regionDays:data.weatherRegionDays||{},regionCurrent:data.weatherRegionCurrent||null,seed:fillSeed,options:{...opts,smartOnly:smartExclusive,weatherManualDate:dateMode==='manual'}}));
        weatherKey=wk;weatherMonths=new Map();
    }
    model.weather=weatherEngine.current;
    // Non-serialised, chat-bound snapshot for the currently rendered panel.
    // The write path always re-derives and rechecks the live scene independently.
    const sceneEngine=weatherEngine, sceneChat=model.weatherChatKey, primaryRegion=model.weather?.regions?.[0]?.id;
    Object.defineProperty(model,'weatherSceneContext',{value(id){
        if(typeof id!=='string'||!sceneChat)return null;
        const regional=id.startsWith('region:'),sceneId=regional?primaryRegion:id;
        if(!sceneId||(regional&&!sceneEngine?.hasRegion(sceneId)))return null;
        const sceneKey=sceneEngine?.sceneKey(sceneId);
        return typeof sceneKey==='string'&&sceneKey?{chatKey:sceneChat,sceneKey}:null;
    },enumerable:false});
    model.cycleInfo=cycleInfo;
    {
        const on=intimacyOn(opts),records=on ? currentIntimacy(c) : [];
        const noteSmart=smartExclusive?smart:(opts.smartEnabled===true&&Array.isArray(data.smart)
            ?data.smart.filter(x=>x&&Object.hasOwn(x,'intimacy')&&check(x,x.index)):[]);
        model.intimacy={enabled:on,dream:dreamAllowed(c,opts),cardAvailable:!!characterIdentity(c),days:intimacyDays(records),smartNote:on && opts.smartEnabled===true ? smartIntimacyNote(noteSmart,c,opts) : ''};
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
    if(prepassFailureSuppressesInjection(c))model.preview='';
    model.requestCheck=requestCheckChat===chatKey(c) ? requestCheck : null;
    model.updateStatus=reloadGuard?.getStatus() ?? null;
    model.smartStatus=null;
    Object.defineProperty(model,STATE_INPUT,{value:{chat:c.chat,metadata:c.chatMetadata,length:c.chat.length,scope:dateScope,hashes,hash,roles,check}});
    if(opts.smartEnabled===true)attachSmartHistory(c,model);
    if(!projectionMode)scheduleMissingBirthdayJobs(c,opts,names);
    return model;
}
function refresh() { return publishState(state()); }
function publishState(s) {
    const c=context();
    publishedTail=tailSignature(c);
    const last=c.chat?.at(-1);
    selectedTail=last&&!last.is_user?{session:autoSession,key:autoContextKey(c),index:c.chat.length-1,page:replyPage(last),mes:last.mes}:null;
    c.setExtensionPrompt('ruchang',s.settings.enabled ? s.preview || '' : '',1,Math.min(1,c.chat.length),false,0);
    const current=new Set(s.events.filter(e=>e.source==='auto').map(e=>e.id));
    const toastOn=s.settings.enabled && s.settings.calendarEnabled;
    if (seenChat===chatKey(c) && c.chatId && toastOn && seenToastOn) {
        const added=s.events.filter(e=>e.source==='auto' && !seenEvents.has(e.id));
        if (added.length && globalThis.toastr) toastr.info(`收好了：${added.map(e=>e.title).join('、')}`, '潮汐月信', {timeOut:3000,preventDuplicates:true});
    }
    seenChat=chatKey(c); seenEvents=current; seenToastOn=toastOn;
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
// 单日校正的统一原子入口：室外天气/温度写入当日覆盖，室温只在剧情今天的当前场景复用原手动室温存储。
// 先全量校验并在副本上算好结果，再一次写入并保存一次，避免分两次接口半保存或把旧草稿写到新场景。
function setWeatherDayScene(id,date,patch,expected) {
    const c=requireChat();
    if(!validDate(date)||!validWeatherId(id))throw new Error('日期或人物无效');
    const restoring=patch===null && expected?.dayDraft===true;
    if(restoring)patch={weather:null,temperature:null};
    if(!patch||typeof patch!=='object'||Array.isArray(patch))throw new Error('天候无效');
    const keys=['weather','temperature','indoorTemperature'];
    for(const k of Object.keys(patch))if(!keys.includes(k))throw new Error('天候字段无效');
    if(expected!==undefined&&(expected===null||typeof expected!=='object'||Array.isArray(expected)))throw new Error('保存条件无效');
    const hasWeather=Object.hasOwn(patch,'weather'),hasTemp=Object.hasOwn(patch,'temperature'),hasIndoor=Object.hasOwn(patch,'indoorTemperature');
    if(!hasWeather&&!hasTemp&&!hasIndoor)return;
    let weatherVal,tempVal,indoorVal;
    if(hasWeather){if(patch.weather!==null&&typeof patch.weather!=='string')throw new Error('天气无效');weatherVal=typeof patch.weather==='string'?patch.weather.trim().slice(0,80):'';}
    if(hasTemp){const v=patch.temperature;if(v===null)tempVal=null;else if(typeof v==='number'&&Number.isFinite(v)&&v>=-90&&v<=60)tempVal=v;else throw new Error('室外温度无效');}
    if(hasIndoor){const v=patch.indoorTemperature;if(v===null||v==='')indoorVal=null;else if(typeof v==='number'&&Number.isFinite(v)&&v>=-90&&v<=60)indoorVal=v;else throw new Error('室内温度无效');}
    const opts=settings(c);
    if(opts.enabled===false||opts.weatherEnabled===false)throw new Error('天候功能已关闭，未保存');
    if(hasWeather&&!restoring&&opts.weatherCondition===false)throw new Error('天气开关已关闭，未保存');
    if(hasTemp&&!restoring&&(opts.weatherTempEnabled===false||opts.weatherTemperature===false))throw new Error('室外温度开关已关闭，未保存');
    if(hasIndoor&&(opts.weatherTempEnabled===false||opts.weatherIndoor===false))throw new Error('室内温度开关已关闭，未保存');
    const snapshot=state(),d=chatData(c);
    if(expected){
        if(expected.chatKey!==undefined&&expected.chatKey!==chatKey(c))throw new Error('聊天已切换，这次修改没有保存');
        if(expected.storyDate!==undefined&&expected.storyDate!==snapshot.storyDate)throw new Error('剧情日期已变化，请重新打开后再保存');
        if(expected.id!==undefined&&expected.id!==id)throw new Error('编辑对象已变化，这次修改没有保存');
    }
    const isRegion=id.startsWith('region:');
    // A day editor supplies the exact scene captured when opened. Check it for
    // every field before preparing or mutating either indoor or outdoor data.
    if(expected?.dayDraft===true){
        const sceneId=isRegion?snapshot.weather?.regions?.[0]?.id:id;
        const current=sceneId && (!isRegion || weatherEngine?.hasRegion(sceneId)) ? weatherEngine?.sceneKey(sceneId) : null;
        if(typeof expected.sceneKey!=='string'||!expected.sceneKey||typeof current!=='string'||!current||current!==expected.sceneKey){
            const err=new Error('天气场景已变化，请重新打开后再编辑');err.code='WEATHER_SCENE_CHANGED';throw err;
        }
        if(expected.date!==date)throw new Error('编辑日期已变化，请重新打开后再编辑');
    }
    let regionItem=null,personItem=null;
    if(hasIndoor) {
        if(!validDate(snapshot.storyDate)||snapshot.storyDate!==date)throw new Error('室温只能改剧情今天的当前场景');
        if(isRegion){
            const regions=Array.isArray(snapshot.weather?.regions)?snapshot.weather.regions:[];
            if(!regions.length||regions[0]?.id!==id||!weatherEngine?.hasRegion(id))throw new Error('当前场景已变化，室温未保存，请重新打开');
            if(expected?.region!==undefined&&(weatherEngine.regionInfo(id)?.region||'')!==String(expected.region||''))throw new Error('当前场景地区已变化，室温未保存，请重新打开');
            if(expected?.sceneKey!==undefined&&weatherEngine.sceneKey(id)!==expected.sceneKey)throw new Error('当前场景已变化，室温未保存，请重新打开');
            regionItem={...(d.weatherRegionManual?.[id]||{})};
            addRegionEvent(regionItem,'indoorTemperature',date,indoorVal===null?null:{value:indoorVal,startDate:date,scene:weatherEngine.sceneKey(id)});
        }else{
            const people=Array.isArray(snapshot.weather?.people)?snapshot.weather.people:[];
            const cur=people.find(p=>p&&p.id===id);
            if(!cur)throw new Error('该人物不在当前场景，室温未保存');
            if(expected?.region!==undefined&&(cur.region||'')!==String(expected.region||''))throw new Error('当前场景地区已变化，室温未保存，请重新打开');
            personItem={...(d.weatherManual?.[id]||{})};
            if(indoorVal===null)delete personItem.indoorTemperature;
            else personItem.indoorTemperature={value:indoorVal,scene:weatherEngine?.sceneKey(id)};
        }
    }
    const field=isRegion?'weatherRegionDays':'weatherDays',next={...(d[field]?.[date]?.[id]||{})};
    if(hasWeather){if(weatherVal)next.weather=weatherVal;else delete next.weather;}
    if(hasTemp){if(tempVal===null)delete next.temperature;else next.temperature=tempVal;}
    // 以下才开始写入真实 metadata；上面任何一步失败都不会留下半截修改
    if(hasWeather||hasTemp) {
        if(!next.weather&&next.temperature==null) {
            if(d[field]?.[date]){const dayMap={...d[field][date]};delete dayMap[id];if(!Object.keys(dayMap).length){const all={...(d[field]||{})};delete all[date];d[field]=all;}else d[field]={...d[field],[date]:dayMap};}
        } else d[field]={...(d[field]||{}),[date]:{...(d[field]?.[date]||{}),[id]:next}};
    }
    if(hasIndoor){if(isRegion)d.weatherRegionManual={...(d.weatherRegionManual||{}),[id]:regionItem};else d.weatherManual={...(d.weatherManual||{}),[id]:personItem};}
    c.saveMetadataDebounced();refresh();
}
function unlockRegionWeather(id,field) {
    const c=requireChat(),snapshot=state(),data=chatData(c),day=snapshot.storyDate;
    if(!weatherEngine?.hasRegion(id) || !['location','weather','temperature','indoorTemperature'].includes(field))throw new Error('锁定类型无效');
    data.weatherRegionManual??={};const item=data.weatherRegionManual[id]??={};addRegionEvent(item,field,day,null);
    if(field==='location') {const prior=activeRegionBinding(data.weatherRegionCurrent,day,id);if(prior?.id===id){data.weatherRegionCurrent??=[];data.weatherRegionCurrent.push({startDate:day,value:{sourceId:prior.sourceId,id:prior.sourceId,startDate:day}});}}
    c.saveMetadataDebounced();refresh();
}
function refreshUpdatePrompt(){try{view?.refresh?.();}catch{/* 更新提醒状态不影响聊天 */}}
function hostBusyFlag(source,key) {
    try {
        const value=source?.[key];
        if(value===true)return true;
        if(typeof value==='function'&&value.call(source)===true)return true;
    } catch { /* optional host state is unknown, not permanently busy */ }
    return false;
}
function recognitionUpdateBusy(c) {
    if(recognizing>0||smartSyncDepth>0||autoProcessing||activeAutoJob||autoQueue.length||manualSmartRequests.size||memoryReading||memoryRefreshPending)return true;
    try {
        if(hostBusyFlag(stScript,'isGenerating')||hostBusyFlag(stScript,'is_send_press')||hostBusyFlag(stScript,'isChatSaving')||hostBusyFlag(stGroup,'is_group_generating'))return true;
        if(hostBusyFlag(c,'isGenerating')||hostBusyFlag(c,'isChatSaving')||c?.streamingProcessor)return true;
    } catch { /* ignore unavailable optional host fields */ }
    return false;
}
const api={
    getState:state,
    getRecognitionUpdateNotice() {
        const c=context();
        if(!c || c.extensionSettings?.ruchang?.recognitionUpdateSeen===RECOGNITION_UPDATE_SEEN)return null;
        const opts=settings(c);
        if(opts.enabled===false || opts.onboardingDone!==true)return null;
        return {smartEnabled:opts.smartEnabled===true && opts.smartAutoEnabled===true,busy:recognitionUpdateBusy(c)};
    },
    acknowledgeRecognitionUpdate() {
        const c=context(),g=globalData(c);
        if(g.recognitionUpdateSeen===RECOGNITION_UPDATE_SEEN)return true;
        const had=Object.hasOwn(g,'recognitionUpdateSeen'),previous=g.recognitionUpdateSeen;
        const revert=()=>{if(had)g.recognitionUpdateSeen=previous;else delete g.recognitionUpdateSeen;};
        g.recognitionUpdateSeen=RECOGNITION_UPDATE_SEEN;
        if(typeof c.saveSettingsDebounced!=='function'){revert();return false;}
        let saved;
        try {saved=c.saveSettingsDebounced();} catch {revert();return false;}
        if(saved===false){revert();return false;}
        if(saved&&typeof saved.then==='function')return saved.then(v=>{if(v===false){revert();return false;}return true;},()=>{revert();return false;});
        return true;
    },
    smartStatusAt(position,snapshot){
        const c=context();
        if(!c?.chatId||settings(c).smartEnabled!==true||!Number.isSafeInteger(position)||position<0)return null;
        const input=snapshot?.[STATE_INPUT];
        if(input?.history&&input.chat===c.chat&&input.metadata===c.chatMetadata&&input.smartOwner===smartOwner(c))return input.history[position]??null;
        return smartHistory(c)[position]??null;
    },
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
        // Completing or reviewing the guide also consumes this one-time update notice
        // in the same user-authorized settings save.
        g.recognitionUpdateSeen=RECOGNITION_UPDATE_SEEN;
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
    openExtensionsManager: uiModule.openExtensionsManager,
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
    getWeatherDaySceneContext(id) {const c=requireChat(),snapshot=state();if(!validWeatherId(id))return null;const isRegion=id.startsWith('region:'),sceneId=isRegion?snapshot.weather?.regions?.[0]?.id:id;const sceneKey=sceneId&&(!isRegion||weatherEngine?.hasRegion(sceneId))?weatherEngine?.sceneKey(sceneId):null;return typeof sceneKey==='string' && sceneKey ? {chatKey:chatKey(c),sceneKey} : null;},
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
    setWeatherDayScene,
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
        next.anniversaries={...ann,enabled:defaults.anniversaries.enabled,mode:defaults.anniversaries.mode,includeBirthdays:defaults.anniversaries.includeBirthdays};
        smartControlEpoch++;resetAutoSmart();
        g.settings=next;c.saveSettingsDebounced();refresh();
    },
    updateSettings(patch) {
        const c=context(),g=globalData(c),previous=g.settings.backgroundGuidance;
        if(Object.hasOwn(patch||{},'smartRetryCount') && (!Number.isSafeInteger(patch.smartRetryCount) || patch.smartRetryCount<0))throw new Error('请填 0 或正整数。');
        if(Object.hasOwn(patch||{},'smartThinkingLevel') && patch.smartThinkingLevel!==null && !['follow','high','low','off'].includes(patch.smartThinkingLevel))throw new Error('思考档位无效。');
        // 读取范围已固定为当前一轮；旧 smartRounds 保留在原存档但不再影响额度，也不接受修改或迁移。
        if(patch && Object.hasOwn(patch,'smartRounds')) {const {smartRounds:ignored,...rest}=patch;patch=rest;}
        // While a scheme is in use the cycle mode belongs to that scheme; other settings stay global.
        if(Object.hasOwn(patch||{},'onboardingDone') && patch.onboardingDone===true)globalData(c).recognitionUpdateSeen=RECOGNITION_UPDATE_SEEN;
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
        if(patch && Object.hasOwn(patch,'smartThinkingLevel'))
            patch=patch.smartThinkingLevel===null?{...patch,smartThinkingLevelPicked:null}:{...patch,smartThinkingLevelPicked:true};
        const next={...g.settings,...patch};
        if(patch && Object.hasOwn(patch,'smartMaxTokens') && patch.smartMaxTokens===null) delete next.smartMaxTokens;
        if(patch && Object.hasOwn(patch,'smartThinkingLevel')) {
            delete next.smartThinkingLevel; // 统一在下面按需写回（null 表示恢复默认）
            if(patch.smartThinkingLevelPicked===null) delete next.smartThinkingLevelPicked;
            if(patch.smartThinkingLevel!==null) { next.smartThinkingLevel=patch.smartThinkingLevel; next.smartThinkingLevelPicked=true; }
        }
        const prior=settings(c);
        if(smartSettingsSignature(prior)!==smartSettingsSignature({...next,weatherAuto:true}))smartControlEpoch++;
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
        c.saveSettingsDebounced();
        // An explicit valid manual save revives only this chat's current persona
        // birthday deletion; clearing (null) keeps deletion and restores auto-read.
        if(value!==null && c.chatId && c.chatMetadata && typeof c.chatMetadata==='object') {
            const data=chatData(c),id=personaBirthdayEventId(c.name1||c.userName||'玩家');
            if(Array.isArray(data.tombstones) && data.tombstones.includes(id)) {
                data.tombstones=data.tombstones.filter(tombstone=>tombstone!==id);
                c.saveMetadataDebounced();
            }
        }
        refresh();
    },
    setCardBirthdayOverride(value,expectedScope) {
        const c=context(),current=readCardBirthdayOverride(c),scope=current.scope;
        if(expectedScope!==scope)throw new Error('角色卡已切换，请重新选择生日。');
        if(!scope)throw new Error('当前没有稳定的角色卡，不能保存生日。');
        if(value!==null && !validBirthdayMonthDay(value))throw new Error('生日月日无效。');
        const root=globalData(c),stored=root.cardBirthdayOverrides;
        const next=stored && typeof stored==='object' && !Array.isArray(stored) ? {...stored} : {};
        if(value===null)delete next[scope];else next[scope]={month:value.month,day:value.day};
        if(Object.keys(next).length)root.cardBirthdayOverrides=next;else delete root.cardBirthdayOverrides;
        c.saveSettingsDebounced();
        if(value!==null && c.chatId && c.chatMetadata && typeof c.chatMetadata==='object') {
            const data=chatData(c),id=cardBirthdayEventId(c);
            if(id && Array.isArray(data.tombstones) && data.tombstones.includes(id)) {
                data.tombstones=data.tombstones.filter(tombstone=>tombstone!==id);
                c.saveMetadataDebounced();
            }
        }
        refresh();
    },
    flushSmartBirthdays() {
        if(bdayTimer!=null){clearTimeout(bdayTimer);bdayTimer=null;}
        if(bdayJobs.length)runBdayJobs();
        return bdayChain;
    },
    rereadSmartBirthday(which) {
        const c=context();
        if(which!=='card'&&which!=='user')return Promise.reject(new Error('生日来源无效。'));
        const opts=settings(c),side=which==='card'?'card':'user',role=side==='card'?'char':'user';
        if(opts.enabled===false||opts.smartEnabled!==true)return Promise.reject(new Error('请先开启智能识别。'));
        if(side==='card'?opts.cardBirthday===false:opts.personaBirthday===false)return Promise.reject(new Error('该生日来源已关闭。'));
        const scope=side==='card'?cardBirthdayScope(c):personaBirthdayScope();
        if(!scope||!c.chatId)return Promise.reject(new Error(side==='card'?'当前没有稳定的角色卡。':'当前没有稳定的玩家人设。'));
        if(side==='card'&&!c.characters?.[c.characterId])return Promise.reject(new Error('当前没有角色卡。'));
        const text=side==='card'?cardBirthdayText(c):personaBirthdayText(c);
        if(!text.trim())return Promise.reject(new Error('没有可读取的资料文本。'));
        const name=side==='card'?(c.name2||c.characters?.[c.characterId]?.name||'角色'):(c.name1||c.userName||'玩家');
        const cacheKey=smartBirthdayKey(c,opts,role,name,text);
        const pending=bdayInflight.get(cacheKey);
        if(pending&&typeof pending.then==='function'&&(!pending.bdaySnapshot||bdaySnapshotCurrent(pending.bdaySnapshot)))return pending;
        if(pending)bdayInflight.delete(cacheKey);
        bdayJobs=bdayJobs.filter(job=>job.cacheKey!==cacheKey);bdayScheduled.delete(cacheKey);
        const state={role,name,text,scope,cacheKey};
        const snapshot=bdayRequestSnapshot(c,opts,side,state);
        let task;
        task=(async()=>{
            try {
                const {custom,saved}=smartBirthdayConnections(c,opts);
                const result=await smartModule.recognizeBirthday(c,opts,{role,name,text},custom,stOpenAI,saved);
                if(!bdaySnapshotCurrent(snapshot))throw staleSmartError('生日读取已取消或失效');
                if(result&&result.status==='found'&&validBirthdayMonthDay(result)) {
                    writeSmartBirthdayCache(c,cacheKey,{status:'found',month:result.month,day:result.day});
                    const root=globalData(c),stored=side==='card'?root.cardBirthdayOverrides:root.personaBirthdayOverrides;
                    const next=stored&&typeof stored==='object'&&!Array.isArray(stored)?{...stored}:{};
                    delete next[scope];
                    if(Object.keys(next).length)root[side==='card'?'cardBirthdayOverrides':'personaBirthdayOverrides']=next;
                    else delete root[side==='card'?'cardBirthdayOverrides':'personaBirthdayOverrides'];
                    c.saveSettingsDebounced();
                    if(c.chatId&&c.chatMetadata&&typeof c.chatMetadata==='object') {
                        const data=chatData(c),id=side==='card'?cardBirthdayEventId(c):personaBirthdayEventId(name);
                        if(id&&Array.isArray(data.tombstones)&&data.tombstones.includes(id)) {
                            data.tombstones=data.tombstones.filter(tombstone=>tombstone!==id);c.saveMetadataDebounced();
                        }
                    }
                    bdayFailed.delete(cacheKey);
                    try{refresh();}catch{}
                    return {status:'found',month:result.month,day:result.day};
                }
                if(result&&result.status==='none') {
                    writeSmartBirthdayCache(c,cacheKey,{status:'none',month:null,day:null});
                    bdayFailed.delete(cacheKey);
                    try{refresh();}catch{}
                    return {status:'none',month:null,day:null};
                }
                throw smartModule.smartFailureKind?Object.assign(new Error('生日读取格式不符'),{smartFailureKind:'format'}):new Error('生日读取格式不符');
            } catch(error) {
                if(!bdaySnapshotCurrent(snapshot))throw error?.code==='RUCHANG_SMART_STALE'?error:staleSmartError('生日读取已取消或失效');
                if(error?.code!=='RUCHANG_SMART_STALE') {
                    bdayFailed.add(cacheKey);
                    try{refresh();}catch{}
                }
                throw error;
            } finally {if(bdayInflight.get(cacheKey)===task)bdayInflight.delete(cacheKey);}
        })();
        task.bdaySnapshot=snapshot;
        bdayInflight.set(cacheKey,task);
        return task;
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
        if(Object.hasOwn(patch,'discoveryDelayDays') && (!Number.isSafeInteger(patch.discoveryDelayDays) || patch.discoveryDelayDays<0))throw new Error('察觉天数请填非负整数。');
        if(Object.hasOwn(patch,'discoveryWait') && typeof patch.discoveryWait!=='boolean')throw new Error('察觉设置无效。');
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
    // 安全能力查询：只说明当前所选识别路线能否可靠控制思考参数，不返回连接地址、密钥或响应。
    getSmartThinkingSupport() {
        const c=context(),opts=settings(c);
        try {
            const id=opts.smartProfileId||'';
            const custom=id.startsWith(CUSTOM_PREFIX)?customConnections.resolve(id):null;
            const saved=id&&!custom?getSavedProfile(c,id,stOpenAI):null;
            return smartModule.smartThinkingRoute(c,opts,custom,stOpenAI,saved);
        } catch { return {level:smartModule.smartThinkingLevel(opts),controllable:false,active:false}; }
    },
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
    // A stale card carries an opaque scope and cannot act on a different profile or pregnancy.
    changePregnancyNotice(owner,reference,action) {
        if(!['user','character'].includes(owner) || typeof reference!=='string' || !['read','revoke'].includes(action))return false;
        const c=requireChat(),s=state(),profile=s.cycleProfiles?.[owner];
        if(!profile?.available || profile.pregnancyNotice?.id!==reference)return false;
        const {data,persona}=ownerAccess(c,false,owner),chatId=profileChatKey(data,c);
        const snapshot=currentPregnancySnapshot(data,c.chat,chatId,persona);
        if(!snapshot.notice)return false;
        // Keep a specifically identified revealed fact available if its source
        // later becomes an automatic BBS fold. It is never a pregnancy judgement.
        const cache=pregnancyRevealCache[owner],reveal=cache.eventId===snapshot.conceptionEvent?.id ? cache.value : null;
        const index=Number.isSafeInteger(cache.start) && Number.isSafeInteger(reveal?.index) ? cache.start+reveal.index : -1;
        const message=c.chat[index],page=message && replyPage(message);
        const preserve=action==='revoke' && reveal && validDate(reveal.date) && validDate(s.storyDate) && reveal.date<=s.storyDate
            && message && !message.deleted && !message.extra?.bbs_omit && (!message.is_system || message.extra?.bbs_hidden===true) && page!==null;
        if(!changePregnancyNotice(data,c.chat,chatId,persona,snapshot.notice.id,action))return false;
        if(preserve) {
            const token=messageToken(message,index),links=Array.isArray(data.pregnancyRevealLinks)?data.pregnancyRevealLinks:[];
            if(!links.some(x=>x.chat===chatId && x.persona===persona && x.token===token && x.page===page))
                data.pregnancyRevealLinks=[...links,{chat:chatId,persona,token,page,date:reveal.date}];
        }
        c.saveMetadataDebounced();refresh();return true;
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

function onChatChanged() { messageRevision++;const c=context(); timelineVariants.clear();weatherVariants.clear();weatherKey='';climateGeneration=null;resetAutoSmart();syncKnownUserTail(c);observedChat=chatKey(c); observedCount=c.chat.length; requestCheck=null; requestCheckChat=null; activeRequest=null; refresh(); }
function onMessageDeleted(index){
    messageRevision++;clearProvisionalPrepass();const now=context(),oldCount=observedCount;
    const n=typeof index==='number'?index:typeof index==='string'&&/^\d+$/.test(index)?Number(index):null,known=Number.isSafeInteger(n)&&n>=0;
    const shifted=now.chat.length<oldCount,start=known?n:shifted?now.chat.length:null;
    if(start!=null&&now.chatId)for(const job of [activeAutoJob,...autoQueue,...manualSmartRequests]){
        if(job&&job.contextKey===autoContextKey(now)&&(!job.metadata||job.metadata===now.chatMetadata)&&(shifted?job.index>=start:job.index===start))job.retired=true;
    }
    const pending=autoRound?.type==='regenerate'&&!autoRound.invoked?autoRound.settling:null;
    if(pending&&start!=null&&now.chatId&&autoRound.chat===chatKey(now)&&autoRound.persona===user_avatar
        &&autoContextKey(now)===pending.context&&pending.metadata===now.chatMetadata
        &&(shifted?pending.index>=start:pending.index===start)){
        if(pending.timer)clearTimeout(pending.timer);
        autoRound.stopped=true;releaseRegenerate(autoRound,pending);
    }
    observedCount=now.chat.length;
    if(now.chatId){const d=chatData(now);if(d.dateMode==='manual'&&Number.isInteger(d.manualSince)&&d.manualSince>now.chat.length){d.manualSince=now.chat.length;now.saveMetadataDebounced();}}
    refresh();
}
function expectedFor(s) { return expectedLines(s,(kind,mode,profile)=>kind==='date' ? getDatePromptView(s,mode) : kind==='weather'?getWeatherPromptView(s,mode):getPromptView(withCycleDates(profile ? {...s,...profile,cycleOwner:profile.id,cyclePromptDates:s.cyclePromptDates} : {...s,cyclePromptDates:s.cyclePromptDates}),kind,mode)); }
function showRequestCheck() { try { view?.refresh(); } catch { /* 核对结果不能影响生成 */ } }
function onGenerationStarted(type,options,dryRun) {
    refreshUpdatePrompt();
    if(smartSyncDepth>0)return;
    const c=context();
    const prepassEligible=!dryRun&&!autoReplyQuiet(type,options)&&type==='normal'&&!prepassInFlightPromise&&!prepassDeferred&&autoSettingsEnabled(c);
    beginAutoGeneration(c,type,options,dryRun);
    if(prepassEligible){
        const chat=Array.isArray(c.chat)?c.chat:[],index=chat.length-1,m=chat[index];
        if(Number.isInteger(index)&&index>=0&&m&&m.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&typeof m.mes==='string'&&m.mes.trim()&&isNewUserTail(c,index,m)){
            markKnownUserTail(c,index,m);
            startPrepass(c,index,m,{deadline:prepassDeadline(c)});
        }
    }
    if(!dryRun&&!autoReplyQuiet(type,options)){
        if(type==='regenerate'||type==='swipe'){
            clearProvisionalPrepass();
            reusePrepassProjection(c);
        }else if(type==='continue'){
            // Continue keeps the already-confirmed reply state; never reapply the player-only projection.
            clearProvisionalPrepass();
        }
    }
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
function queuePrepassForTail(c,n,m){
    if(!c?.chatId||!autoSettingsEnabled(c)||smartSyncDepth>0)return null;
    const flow=prepassFlow,token=replyToken(m,n);
    if(flow&&!flow.cancelled&&flow.chat===chatKey(c)&&flow.persona===user_avatar&&flow.index===n&&flow.token===token){
        if(flow.result&&flow.status==='ok'&&prepassCurrent(flow,c)&&!provisionalPrepass){provisionalPrepass=flow;failedPrepass=null;publishState(state());}
        if(flow.status==='pending'||flow.status==='ok')return flow.promise?Promise.resolve(flow.promise):null;
        if(flow.status==='failed')return null;
    }
    if(!isNewUserTail(c,n,m))return null;
    if(!m.mes.trim()||!smartModule.cleanForSmart(m.mes)||isPreReplyPlaceholder(m))return null;
    markKnownUserTail(c,n,m);
    return startPrepass(c,n,m,{deadline:prepassDeadline(c)});
}
function onMessageSent(index) {
    const c=context(),n=Number(index),chat=Array.isArray(c?.chat)?c.chat:[],m=chat[n];
    const tailOk=Number.isInteger(n)&&n===chat.length-1&&m&&m.is_user&&!m.is_system&&!m.deleted&&!m.extra?.bbs_omit&&typeof m.mes==='string';
    onNewMessage(n,'sent',true);
    if(!tailOk||!autoSettingsEnabled(c)||smartSyncDepth>0)return;
    const waiting=queuePrepassForTail(c,n,m);
    if(!waiting)return;
    // ST release emits USER_MESSAGE_RENDERED after the bubble is shown and awaits it
    // before prompt assembly. Start here but do not block bubble insertion; older
    // hosts without that event keep awaiting MESSAGE_SENT as the fallback.
    if(c.eventTypes?.USER_MESSAGE_RENDERED){
        pendingRenderWait={chat:chatKey(c),persona:user_avatar,contextKey:autoContextKey(c),index:n,token:replyToken(m,n),promise:waiting};
        return;
    }
    return Promise.resolve(waiting).then(()=>undefined,()=>undefined);
}
function onUserMessageRendered(index) {
    refreshLateMessage();
    const c=context(),n=Number(index),chat=Array.isArray(c?.chat)?c.chat:[],m=chat[n];
    const pending=pendingRenderWait;
    if(!pending||!m||!m.is_user||pending.chat!==chatKey(c)||pending.persona!==user_avatar||pending.contextKey!==autoContextKey(c)||pending.index!==n||pending.token!==replyToken(m,n))return;
    return Promise.resolve(pending.promise).then(()=>undefined,()=>undefined);
}
function onNewMessage(index,type,fromUser,smartQueued=false) {
    messageRevision++;const c=context(), key=chatKey(c), n=Number(index);
    if(!fromUser)clearProvisionalPrepass();
    if (key!==observedChat) { observedChat=key; observedCount=c.chat.length; refresh(); return; }
    const m=c.chat[n];
    if(Number.isInteger(n)&&n>0&&n===c.chat.length-1&&m&&!m.is_user)unconfirmedReplies.add(m);
    if (Number.isInteger(n) && n>=observedCount && n===c.chat.length-1 && m && !!m.is_user===fromUser) {
        if(fromUser&&waitingPlayer)finishUnansweredPlayer(c);
        const s=state(),dream=dreamAllowed(c,s.settings),unrecorded=!intimacyOn(s.settings);
        if(fromUser&&!unrecorded&&autoSettingsEnabled(c)&&!m.is_system&&!m.extra?.bbs_omit){
            waitingPlayer={context:autoContextKey(c),index:n,token:messageToken(m,n)};
            observedCount=c.chat.length;publishState(s);return;
        }
        // A queued role reply is resolved by the model or a single local fallback,
        // never by racing two independent pregnancy judgements.
        if(smartQueued&&!fromUser&&!unrecorded){observedCount=c.chat.length;publishState(s);return;}
        if(autoSettingsEnabled(c)){observedCount=c.chat.length;publishState(s);return;}
        const recorded=recordStoryIntimacy(c,s,n,m,type,dream);
        if(cycleModeOf(s.settings)==='regular') {
            const changed=considerPregnancy(chatData(c),c.chat,profileChatKey(chatData(c),c),user_avatar,s.cycle,s.settings,s.storyDate,n,type,{dream,unrecorded,viewer:user_avatar,names:intimacyNames(c,s)});
            if(changed)keepNewConceptionRecord(c,chatData(c),user_avatar,messageToken(m,n));
            if(changed||recorded)c.saveMetadataDebounced();
            observedCount=c.chat.length;if(changed||recorded)refresh();else publishState(s);return;
        }
        const profiles=s.cycleProfiles;
        const recipient=intimacyRecipient(c,s,m);
        const access=recipient && profiles[recipient] && profiles[recipient].available && profiles[recipient].cycle.enabled!==false && profiles[recipient].cycle.pregnancy?.enabled===true ? ownerAccess(c,true,recipient) : null;
        const changed=!!access && considerPregnancy(access.data,c.chat,profileChatKey(access.data,c),access.persona,profiles[recipient].cycle,s.settings,s.storyDate,n,type,{dream,unrecorded,viewer:user_avatar,names:intimacyNames(c,s)});
        if(changed)keepNewConceptionRecord(c,access.data,access.persona,messageToken(m,n));
        if (changed||recorded) c.saveMetadataDebounced();
        observedCount=c.chat.length;if(changed||recorded)refresh();else publishState(s);return;
    }
    observedCount=c.chat.length; refresh();
}
function init() {
    const c=context(); globalData(c); observedChat=chatKey(c); observedCount=c.chat.length; syncKnownUserTail(c); view=uiModule.mountUI(api);
    globalThis.window?.addEventListener?.('st-baibai-book:ready',onMemoryChanged);
    globalThis.window?.addEventListener?.('st-baibai-book:changed',onMemoryChanged);
    let extensionName=''; try { extensionName=decodeURIComponent(new URL(import.meta.url).pathname.split('/').at(-2) || ''); } catch { /* 不确定扩展目录时不会自动刷新 */ }
    const currentAccount=()=>stUser.getCurrentUserHandle?.() || stUser.currentUser?.handle || 'default-user';
    const notifyUpdate=(status,onReload,onLater,meta)=>{
        if(status==='available'){
            if(typeof view?.notifyUpdateAvailable==='function' && meta && typeof meta==='object'){
                try { return view.notifyUpdateAvailable({...meta,openManager:uiModule.openExtensionsManager,isBusy:()=>recognitionUpdateBusy(context())}); } catch { /* 旧版界面退回酒馆提示 */ }
            }
            if(typeof uiModule.notifyUpdate==='function'){
                try { const pending=uiModule.notifyUpdate(status,onReload,onLater,meta);pending?.catch?.(()=>{});return pending; } catch { /* 旧版界面退回酒馆提示 */ }
            }
            if(globalThis.toastr?.info) globalThis.toastr.info('潮汐月信有可用更新，可在酒馆扩展管理中更新。','潮汐月信',{timeOut:5000});
            return;
        }
        if(typeof uiModule.notifyUpdate==='function') {try{const pending=uiModule.notifyUpdate(status,onReload,onLater);pending?.catch?.(()=>{if(status==='confirm')onLater?.();});return;}catch{/* 旧版界面退回酒馆提示 */}}
        if(status==='confirm'){if(globalThis.confirm?.('潮汐月信已更新，现在刷新可能丢失未保存内容。立即刷新吗？'))onReload?.();else onLater?.();}
        else if(globalThis.toastr?.info) globalThis.toastr.info('潮汐月信已更新，正在等待当前工作完成。','潮汐月信',{timeOut:5000});
    };
    reloadGuard=createUpdateReloadGuard({doc:document,location:globalThis.location,getContext:context,extensionName,
        isGenerating:()=>typeof stScript.isGenerating==='function' ? stScript.isGenerating() : (typeof stScript.is_send_press==='boolean' && typeof stGroup.is_group_generating==='boolean' ? stScript.is_send_press || stGroup.is_group_generating : true),
        isBusy:()=>recognizing>0 ? true : (typeof stScript.isChatSaving==='boolean' ? stScript.isChatSaving : null),
        hasUnsavedWork:()=>typeof view?.hasUnsavedWork==='function' ? view.hasUnsavedWork() : null,
        notify:notifyUpdate,onStatus:status=>{try{view?.updateStatus?.(status);}catch{/* 状态提醒不打断工作 */}}});
    let seenAccount=currentAccount();
    const syncAccount=()=>{
        const account=currentAccount();
        if(account===seenAccount)return false;
        seenAccount=account;updateChecker?.invalidate();refreshUpdatePrompt();return true;
    };
    globalThis.window?.addEventListener?.('focus',syncAccount);
    globalThis.document?.addEventListener?.('visibilitychange',syncAccount);
    updateChecker=createUpdateChecker({extensionName,getContext:context,isGlobal:()=>{const type=stExtensions.extensionTypes?.[`third-party/${extensionName}`];return type==='global'?true:type==='local'?false:null;},
        getUser:currentAccount,guard:reloadGuard,notify:(status,meta)=>notifyUpdate(status,null,null,meta)});
    const firstCheck=setTimeout(()=>updateChecker.check(),15000); firstCheck?.unref?.();
    const periodicCheck=setInterval(()=>updateChecker.check(),6*60*60*1000); periodicCheck?.unref?.();
    if (c.eventTypes.CHAT_CHANGED) c.eventSource.on(c.eventTypes.CHAT_CHANGED,onChatChanged);
    if (c.eventTypes.MESSAGE_SENT) c.eventSource.on(c.eventTypes.MESSAGE_SENT,(index)=>onMessageSent(index));
    if (c.eventTypes.MESSAGE_RECEIVED) c.eventSource.on(c.eventTypes.MESSAGE_RECEIVED,(index,type)=>{
        const before=context(),sameChat=!!before&&chatKey(before)===observedChat,previousCount=observedCount;
        const incoming=Number(index),incomingMessage=before?.chat?.[incoming];
        if(sameChat&&Number.isInteger(incoming)&&incoming>0&&incomingMessage&&!incomingMessage.is_user)unconfirmedReplies.add(incomingMessage);
        const smartQueued=sameChat&&maybeAutoTrigger(before,index,'received',type,previousCount);
        onNewMessage(index,type,false,smartQueued);
    });
    if (c.eventTypes.MESSAGE_DELETED) c.eventSource.on(c.eventTypes.MESSAGE_DELETED,onMessageDeleted);
    if (c.eventTypes.PERSONA_CHANGED) c.eventSource.on(c.eventTypes.PERSONA_CHANGED,()=>{messageRevision++;resetAutoSmart();syncKnownUserTail(context());requestCheck=null;requestCheckChat=null;activeRequest=null;refresh();});
    if (c.eventTypes.GENERATION_STARTED) c.eventSource.on(c.eventTypes.GENERATION_STARTED,onGenerationStarted);
    if (c.eventTypes.WORLD_INFO_ACTIVATED) c.eventSource.on(c.eventTypes.WORLD_INFO_ACTIVATED,onWorldInfoActivated);
    if(c.eventTypes.GENERATION_ENDED) c.eventSource.on(c.eventTypes.GENERATION_ENDED,()=>{activeRequest=null;if(climateGeneration)climateGeneration.collecting=false;refreshLateMessage();onAutoGenerationEnded(context());refreshUpdatePrompt();});
    if(c.eventTypes.GENERATION_STOPPED) c.eventSource.on(c.eventTypes.GENERATION_STOPPED,()=>{cancelPrepassFlow();activeRequest=null;if(climateGeneration)climateGeneration.collecting=false;refreshLateMessage();onAutoGenerationStopped(context());refresh();refreshUpdatePrompt();});
    if(c.eventTypes.CHARACTER_MESSAGE_RENDERED) c.eventSource.on(c.eventTypes.CHARACTER_MESSAGE_RENDERED,(index,type)=>{refreshLateMessage();maybeAutoTrigger(context(),index,'rendered',type);});
    if(c.eventTypes.USER_MESSAGE_RENDERED) c.eventSource.on(c.eventTypes.USER_MESSAGE_RENDERED,(index)=>onUserMessageRendered(index));
    if(c.eventTypes.MORE_MESSAGES_LOADED)c.eventSource.on(c.eventTypes.MORE_MESSAGES_LOADED,refreshStoryCard);
    for(const key of ['MESSAGE_EDITED','MESSAGE_UPDATED']) {
        if(c.eventTypes[key]) c.eventSource.on(c.eventTypes[key],index=>onSelectedReplyChange(index,'edit'));
    }
    if(c.eventTypes.MESSAGE_SWIPED)c.eventSource.on(c.eventTypes.MESSAGE_SWIPED,index=>onSelectedReplyChange(index,'select'));
    refresh();
    refreshUpdatePrompt();
}
if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
