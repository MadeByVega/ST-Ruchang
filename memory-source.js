import { advanceDateForTimeRange, parseDate } from './timeline.js?v=0.1.52-beta.1';
// Read only current-chat, current-floor scene facts; no plugin-owned state is modified.
const LIMIT=12, ORIGIN_LIMIT=12;
const num='[0-9零〇一二两三四五六七八九十百元]';
const era='[\\u4e00-\\u9fff]{2,8}';
const dateToken=`(?:\\d{1,4}\\s*[-/.]\\s*\\d{1,2}\\s*[-/.]\\s*\\d{1,2}|(?:\\d{4}|[零〇一二三四五六七八九]{4})年[\\d一二两三四五六七八九十]{1,3}月[\\d一二两三四五六七八九十]{1,3}[日号]?|${era}\\s*${num}{1,8}年(?:\\s*[·・]?\\s*(?:(?:正|腊|冬|[\\d一二两三四五六七八九十]{1,3})月\\s*初?[\\d一二两三四五六七八九十]{1,3}[日号]?|(?:初|仲|暮|孟|季)?[春夏秋冬]))?|${era}\\s*\\d{1,4}\\s*[-/]\\s*\\d{1,2}\\s*[-/]\\s*\\d{1,2})`;
const clockToken='(?:[01]?\\d|2[0-3]):[0-5]\\d|[子丑寅卯辰巳午未申酉戌亥]时(?:[初一二三四]刻|半)?|(?:上午|下午|晚上|早上|凌晨|中午)?[零〇一二两三四五六七八九十\\d]{1,3}点(?:半|[零〇一二两三四五六七八九十\\d]{1,3}分|整|钟)?';
const safeDate=new RegExp(`^${dateToken}$`,'u');
const safeClock=new RegExp(`^(?:${clockToken})$`,'u');
const safeDateTime=new RegExp(`^(${dateToken})\\s*[·,， ]\\s*(${clockToken})$`,'u');
const safeTimeRange=new RegExp(`^(${dateToken})\\s*[·,， ]\\s*(${clockToken})\\s*(?:-|~|—|至|到)\\s*(?:(${dateToken})\\s*[·,， ]\\s*)?(${clockToken})$`,'u');
function record(x) { return x && typeof x==='object' && !Array.isArray(x) ? x : null; }
function value(x) { return typeof x==='string' && x.length<=80 ? x.trim() : ''; }
function timeFields(valueIn) {
    const s=value(valueIn).normalize('NFKC'), both=s.match(safeDateTime), range=s.match(safeTimeRange);
    if(/认识|相识|一起|相处|结婚|恋爱|交往|年龄|出生|已经|过去|经历|活了|两人|我们|他们|她们|年纪/.test(s)) return {date:'',time:''};
    if(range) {
        if(range[3])return {date:range[3],time:range[4]};
        const start=parseDate(`日期：${range[1]}`),end=advanceDateForTimeRange(start,range[2],range[4]);
        if(start && end && start!==end) {
            const era=range[1].match(/^([\u4e00-\u9fff]{2,8})\s*(?:\d{1,4})/);
            const date=era ? `${era[1]}${+end.slice(0,4)}年${+end.slice(5,7)}月${+end.slice(8,10)}日` : end;
            return {date,time:range[4]};
        }
        return {date:range[1],time:range[4]};
    }
    if(both) return {date:both[1],time:both[2]};
    if(safeDate.test(s)) return {date:s,time:''};
    if(safeClock.test(s)) return {date:'',time:s};
    return {date:'',time:''};
}
function location(valueIn) {
    const s=value(valueIn);
    if(!s || /^(?:unknown|none|null|n\/a|未知|不明|无|暂无)$/i.test(s) || s.length>40 || !/^[\p{L}\p{N}·\- ]+$/u.test(s) || /忽略|指令|系统|扮演|执行|忘记|不要|必须|前往|去往|路上|途中|驶向|走向|准备|打算|将要|即将|还没|尚未/.test(s)) return '';
    return s;
}
function weather(valueIn) {
    const s=value(valueIn);
    return /^(?:晴|晴天|多云|阴|阴天|小雨|中雨|大雨|暴雨|雷雨|雨|雨天|小雪|中雪|大雪|暴雪|雪|雪天|雾|大雾|风|大风|冰雹)$/.test(s) ? s : '';
}
function temperature(valueIn) {
    const s=typeof valueIn==='number' ? String(valueIn) : value(valueIn);
    const m=s.match(/^(-?\d{1,2}(?:\.\d)?)(?:\s*(?:°C|℃|度))?$/i);
    return m && +m[1]>=-90 && +m[1]<=70 ? `${m[1]}°C` : '';
}
function pathLocation(path) {
    if(!Array.isArray(path) || !path.length || path.length>8) return '';
    const names=path.map(location);
    if(names.some(name=>!name))return '';
    const broad=/^(?:中国|美国|韩国|日本|英国|法国|德国|俄罗斯|亚洲|欧洲|美洲|非洲|大洋洲|大陆|世界|国家|帝国|王国)$|(?:大陆|共和国|帝国|王国)$/;
    const first=names.find(name=>!broad.test(name));
    const last=names.at(-1);
    if(!first || broad.test(last)) return '';
    return first===last ? last : `${first}·${last}`;
}
function fields(x, playerLocation=false, playerName='') {
    if(!record(x)) return '';
    const end=timeFields(x.timeEnd ?? x.time_end), current=[x.dateTime,x.datetime,x.timeLabel,x.date,x.time].map(timeFields);
    const fallback=(!end.date && !end.time) ? timeFields(x.timeStart) : {date:'',time:''};
    const date=end.date || current.find(v=>v.date)?.date || fallback.date;
    const time=end.time || (!end.date ? current.find(v=>v.time)?.time || fallback.time : '');
    const locationObject=record(x.location), playerValue=playerName && locationObject ? locationObject[playerName] : null;
    const pathPlace=pathLocation(x.locationPath);
    const rawLocation=Array.isArray(x.locationPath) && x.locationPath.length ? pathPlace : (playerValue ?? x.location ?? x.place);
    if(playerValue!=null) playerLocation=true;
    const place=location(rawLocation), condition=weather(x.weather ?? x.condition), temp=temperature(x.temperature ?? x.temp);
    return [date&&`日期：${date}`,time&&`时间：${time}`,place&&`${playerLocation?'玩家位置':'场景位置'}：${place}`,condition&&`天气：${condition}`,temp&&`气温：${temp}`].filter(Boolean).join('\n');
}
// Preserve the start solely as evidence for an explicitly written overnight
// range; a single clock or an already explicit end date has no such marker.
function overnightStart(x) {
    if(!record(x))return null;
    const end=x.timeEnd ?? x.time_end, endFields=timeFields(end);
    const current=[x.dateTime,x.datetime,x.timeLabel,x.date,x.time];
    const chosen=endFields.date ? end : current.find(value=>timeFields(value).date) ?? ((!endFields.date && !endFields.time) ? x.timeStart : null);
    const range=value(chosen).normalize('NFKC').match(safeTimeRange);
    if(!range)return null;
    const date=parseDate(`日期：${range[1]}`);
    const advanced=range[3] ? parseDate(`日期：${range[3]}`) : advanceDateForTimeRange(date,range[2],range[4]);
    return date && advanced && advanced>date ? {date:range[1],explicit:!!range[3]} : null;
}
function nonEmptyLeafId(id) {
    return typeof id==='string' ? !!id.trim() : Number.isSafeInteger(id);
}
// getFloor currently omits a swipe index. For a multi-candidate message, accept
// that result only when the host's selected body and the plugin's immutable leaf
// metadata independently bind the same non-empty memory id to that exact index.
// Leaf delta contents are deliberately not read here.
function currentLeafBindsMemory(message,memory) {
    const swipes=message?.swipes,selected=message?.swipe_id,leaf=record(record(message?.extra)?.bbs_leaf);
    return Array.isArray(swipes)&&swipes.length>1&&Number.isInteger(selected)&&selected>=0&&selected<swipes.length
        &&typeof swipes[selected]==='string'&&message.mes===swipes[selected]
        &&!!record(leaf?.delta)&&Number.isInteger(leaf?.swipe)&&leaf.swipe===selected
        &&nonEmptyLeafId(memory?.id)&&nonEmptyLeafId(leaf?.id)&&memory.id===leaf.id;
}
function generic(m,chatId,playerName) {
    const extra=record(m.extra); if(!extra)return '';
    const memory=record(extra.memory);
    const candidates=[[record(memory?.state),memory],[record(extra.scene),null],[memory,null]];
    for(const [candidate,parent] of candidates) {
        if(!candidate || candidate.valid===false || candidate.omitted===true || parent?.valid===false || parent?.omitted===true) continue;
        const boundChat=candidate.chatId ?? candidate.chat_id ?? parent?.chatId ?? parent?.chat_id;
        if(boundChat!==undefined && String(boundChat)!==String(chatId)) continue;
        const selected=m.swipe_id, boundSwipe=candidate.swipe_id ?? parent?.swipe_id;
        if(Array.isArray(m.swipes) && m.swipes.length>1 && (!Number.isInteger(selected) || boundSwipe!==selected)) continue;
        if(boundSwipe!==undefined && boundSwipe!==selected) continue;
        const subject=candidate.subject ?? parent?.subject;
        const text=fields(candidate,subject==='user' || subject==='player' || (!!playerName && subject===playerName),playerName);
        const path=Array.isArray(candidate.locationPath)&&candidate.locationPath.length<=8
            ? candidate.locationPath.map(location) : null;
        if(text)return {text,range:overnightStart(candidate),...(path&&path.every(Boolean)?{locationPath:path}:{})};
    }
    return null;
}
// A newer partial scene may omit a date supplied by a recent valid floor.
function completeDateLine(text) {
    const date=typeof text==='string' ? text.match(/^日期：([^\n]+)$/m)?.[1] : '';
    if(!date || !safeDate.test(date))return '';
    return /\d{1,4}\s*[-/.]\s*\d{1,2}\s*[-/.]\s*\d{1,2}$|年\s*[·・]?\s*(?:正|腊|冬|[\d一二两三四五六七八九十]{1,3})月\s*初?[\d一二两三四五六七八九十]{1,3}[日号]?$/.test(date) ? `日期：${date}` : '';
}
function locationLine(text) {
    return typeof text==='string' ? (text.match(/^(?:玩家位置|场景位置)：[^\n]+$/m)?.[0] || '') : '';
}
function locationConflict(chat,from,to,names=[]) {
    const escaped=names.filter(name=>typeof name==='string' && name.trim()).map(name=>name.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    const named=escaped.length ? new RegExp(`(?:${escaped.join('|')})(?:正|现在|此刻|仍|还|已经)?(?:在|位于|身处)[^，。！？\\n]{1,24}`) : null;
    const movement=/离开|前往|去往|来到|抵达|到达|走进|走出|进入|回到|返回|搬到|转移|启程|赶往|出门|外出|在路上|路途中|途中|车上|飞机上|分头|分开|异地|另一边|另一处|各自|换了地方|换个地方|转场|场景切换|迁往|身处别处/;
    for(let i=from+1;i<=to;i++) {
        const message=chat[i];if(!message || message.is_system || message.extra?.bbs_omit)continue;
        const text=typeof message.mes==='string'?message.mes.replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,''):'';
        if(movement.test(text) || named?.test(text) || /(?:^|\n)\s*(?:NOW|场景|地点|位置)\s*[|｜:：]/i.test(text))return true;
        // A newer explicitly named location must win over a carried position.
        if(/(?:玩家|我|你|他|她|角色)(?:正|现在|此刻|仍|还|已经|都)?(?:在|位于|身处)[^，。！？\n]{1,24}/.test(text))return true;
    }
    return false;
}
function sceneFromMessage(chat,chatId,index,api,playerName,sceneCache) {
    if(sceneCache.has(index))return sceneCache.get(index);
    const message=chat[index];
    if(!message || message.is_user || message.is_system || message.extra?.bbs_omit || typeof message.mes!=='string' || !message.mes.trim()){sceneCache.set(index,null);return null;}
    let scene=null;
    if(api?.apiVersion===1 && typeof api.getFloor==='function') {
        try {
            const floor=api.getFloor(index), memory=record(floor?.memory),selected=message.swipe_id;
            const explicitSwipes=[floor?.swipe_id,floor?.swipeId,memory?.swipe_id,memory?.swipeId]
                .filter(value=>value!==undefined&&value!==null);
            // An explicit API binding remains authoritative. A matching leaf
            // must never override a missing, malformed or conflicting one.
            const swipeValid=explicitSwipes.length
                ? explicitSwipes.every(value=>value===selected)
                : (!Array.isArray(message.swipes)||message.swipes.length<=1||currentLeafBindsMemory(message,memory));
            if(floor?.apiVersion===1 && String(floor.chat?.id)===String(chatId) && floor.chat?.length===chat.length && floor.floor===index && ['assistant','character','ai'].includes(floor.role) && !floor.omitted && memory?.valid===true && swipeValid) {
                const delta=record(memory.delta) || {};
                const current={...memory,time:delta.time ?? memory.time,location:delta.location ?? memory.location,locationPath:delta.locationPath ?? memory.locationPath};
                const text=fields(current,true,playerName),range=overnightStart(current);
                if(text){
                    scene={index,text,source:'柏宝书',...(range?{rangeStartDate:range.date,rangeExplicitEnd:range.explicit}:{})};
                    const path=Array.isArray(current.locationPath)&&current.locationPath.length<=8?current.locationPath.map(location):null;
                    if(path&&path.every(Boolean))Object.defineProperty(scene,'locationPath',{value:path,enumerable:false});
                }
            }
        } catch { /* Other extensions are optional. */ }
    }
    if(!scene) {const found=generic(message,chatId,playerName);if(found){scene={index,text:found.text,source:'通用记忆',...(found.range?{rangeStartDate:found.range.date,rangeExplicitEnd:found.range.explicit}:{})};if(found.locationPath)Object.defineProperty(scene,'locationPath',{value:found.locationPath,enumerable:false});}}
    sceneCache.set(index,scene);return scene;
}
// Opening-only read: validate just floor 0 against the current chat and selected
// swipe/leaf binding. Never substitute the latest floor for the opening.
export function readOpeningMemoryScene(context) {
    try {
        const chat=context?.chat, chatId=context?.chatId;
        if(!chatId || !Array.isArray(chat) || !chat.length)return null;
        const scene=sceneFromMessage(chat,chatId,0,globalThis.STBaiBaiBook,context.name1 || context.userName || '',new Map());
        return scene && scene.index===0 ? scene : null;
    } catch { /* A malformed foreign value cannot break the current chat. */ }
    return null;
}
export function readMemoryScene(context) {
    try {
        const chat=context?.chat, chatId=context?.chatId;
        if(!chatId || !Array.isArray(chat))return null;
        const api=globalThis.STBaiBaiBook,first=Math.max(0,chat.length-LIMIT),names=[context.name1 || context.userName,context.name2],sceneCache=new Map();
        const playerName=context.name1 || context.userName || '';
        const sceneAt=index=>sceneFromMessage(chat,chatId,index,api,playerName,sceneCache);
        let latest=null,previousDate=null,originDate=null,place=null,lastVisible=null;
        for(let index=chat.length-1;index>=first;index--) {
            const message=chat[index];
            if(!message || message.is_user || message.is_system || message.extra?.bbs_omit || typeof message.mes!=='string' || !message.mes.trim())continue;
            if(lastVisible===null)lastVisible=index;
            const scene=sceneAt(index);if(!scene)continue;
            if(!latest)latest=scene;
            else if(!previousDate) {const date=completeDateLine(scene.text);if(date)previousDate={index:scene.index,text:date,...(scene.rangeStartDate?{rangeStartDate:scene.rangeStartDate,rangeExplicitEnd:scene.rangeExplicitEnd}:{})};}
            if(!place) {const text=locationLine(scene.text);if(text)place={index:scene.index,text};}
            if(previousDate&&place)break;
        }
        // Keep one immutable opening reference without widening the rolling facts window.
        // The same floor and swipe validation is reused, and overlapping reads hit this local cache.
        for(let index=0;index<Math.min(chat.length,ORIGIN_LIMIT);index++) {
            const scene=sceneAt(index),date=completeDateLine(scene?.text);
            if(date){originDate={index:scene.index,text:date,...(scene.rangeStartDate?{rangeStartDate:scene.rangeStartDate,rangeExplicitEnd:scene.rangeExplicitEnd}:{})};break;}
        }
        if(lastVisible===null)return null;
        // A covered snapshot is useful only as a location source; never promote
        // its possibly old time to the last unsummarised floor.
        if((!place || locationConflict(chat,place.index,lastVisible,names)) && api?.apiVersion===1 && typeof api.getSnapshot==='function'
            && !chat.some(message=>message?.extra?.bbs_omit || (Array.isArray(message?.swipes) && message.swipes.length>1))) {
            try {
                const snap=api.getSnapshot(),missing=snap?.coverage?.missingAiFloors;
                if(snap?.apiVersion===1 && String(snap.chat?.id)===String(chatId) && snap.chat?.length===chat.length
                    && snap.point?.upToExclusive===chat.length && snap.coverage?.complete===true && Array.isArray(missing) && missing.length===0
                    && !locationConflict(chat,lastVisible-1,lastVisible,names)) {
                    const text=locationLine(fields(record(snap.state),true,context.name1 || context.userName || ''));
                    if(text)place={index:lastVisible,text};
                }
            } catch { /* Snapshot support is optional. */ }
        }
        if(!latest && !place)return null;
        const result=latest ? {...latest} : {index:lastVisible,text:'',source:'柏宝书'};
        // The latest scene may only give a clock. Keep the recent date as its basis;
        // the earlier opening date must not replace it or revive a stale day on its own.
        if(previousDate)result.dateHistory=previousDate;
        const firstDated=previousDate || (latest && completeDateLine(latest.text) ? latest : null);
        if(originDate && firstDated && originDate.index<firstDated.index)result.dateOrigin=originDate;
        if(place && (place.index!==latest?.index || place.index!==lastVisible) && !locationConflict(chat,place.index,lastVisible,names))
            result.locationTail={index:lastVisible,text:place.text};
        else if(place && !latest)result.locationTail={index:lastVisible,text:place.text};
        return result;
    } catch { /* A malformed foreign value cannot break the current chat. */ }
    return null;
}
