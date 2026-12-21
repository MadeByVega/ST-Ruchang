// Read only current-chat, current-floor scene facts; no plugin-owned state is modified.
const LIMIT=12;
const num='[0-9零〇一二两三四五六七八九十百元]';
const era='[\\u4e00-\\u9fff]{2,8}';
const dateToken=`(?:\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|(?:\\d{4}|[零〇一二三四五六七八九]{4})年[\\d一二两三四五六七八九十]{1,3}月[\\d一二两三四五六七八九十]{1,3}[日号]?|${era}${num}{1,8}年(?:(?:正|腊|冬|[\\d一二两三四五六七八九十]{1,3})月初?[\\d一二两三四五六七八九十]{1,3}[日号]?|(?:初|仲|暮|孟|季)?[春夏秋冬])?|${era}\\d{1,4}[-/]\\d{1,2}[-/]\\d{1,2})`;
const clockToken='(?:[01]?\\d|2[0-3]):[0-5]\\d|[子丑寅卯辰巳午未申酉戌亥]时(?:[初一二三四]刻|半)?|(?:上午|下午|晚上|早上|凌晨|中午)?[零〇一二两三四五六七八九十\\d]{1,3}点(?:半|[零〇一二两三四五六七八九十\\d]{1,3}分|整|钟)?';
const safeDate=new RegExp(`^${dateToken}$`,'u');
const safeClock=new RegExp(`^(?:${clockToken})$`,'u');
const safeDateTime=new RegExp(`^(${dateToken})\\s*[·,， ]\\s*(${clockToken})$`,'u');
function record(x) { return x && typeof x==='object' && !Array.isArray(x) ? x : null; }
function value(x) { return typeof x==='string' && x.length<=80 ? x.trim() : ''; }
function timeFields(valueIn) {
    const s=value(valueIn), both=s.match(safeDateTime);
    if(/认识|相识|一起|相处|结婚|恋爱|交往|年龄|出生|已经|过去|经历|活了|两人|我们|他们|她们|年纪/.test(s)) return {date:'',time:''};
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
        if(text)return text;
    }
    return '';
}
// A newer partial scene may omit a date supplied by a recent valid floor.
function completeDateLine(text) {
    const date=typeof text==='string' ? text.match(/^日期：([^\n]+)$/m)?.[1] : '';
    if(!date || !safeDate.test(date))return '';
    return /\d{1,4}[-/.]\d{1,2}[-/.]\d{1,2}$|年(?:正|腊|冬|[\d一二两三四五六七八九十]{1,3})月初?[\d一二两三四五六七八九十]{1,3}[日号]?$/.test(date) ? `日期：${date}` : '';
}
export function readMemoryScene(context) {
    try {
        const chat=context?.chat, chatId=context?.chatId;
        if(!chatId || !Array.isArray(chat))return null;
        const api=globalThis.STBaiBaiBook;
        let latest=null;
        for(let index=chat.length-1;index>=Math.max(0,chat.length-LIMIT);index--) {
            const message=chat[index];
            if(!message || message.is_user || message.is_system || typeof message.mes!=='string' || !message.mes.trim())continue;
            let scene=null;
            if(api?.apiVersion===1 && typeof api.getFloor==='function') {
                try {
                    const floor=api.getFloor(index), memory=record(floor?.memory);
                    if(floor?.apiVersion===1 && String(floor.chat?.id)===String(chatId) && floor.chat?.length===chat.length && floor.floor===index && ['assistant','character','ai'].includes(floor.role) && !floor.omitted && memory?.valid===true) {
                        const delta=record(memory.delta) || {};
                        const text=fields({...memory,location:delta.location,locationPath:delta.locationPath},true,context.name1 || context.userName || '');
                        if(text)scene={index,text,source:'柏宝书'};
                    }
                } catch { /* Other extensions are optional. */ }
            }
            if(!scene) {const text=generic(message,chatId,context.name1 || context.userName || '');if(text)scene={index,text,source:'通用记忆'};}
            if(!scene)continue;
            const date=completeDateLine(scene.text);
            if(!latest) {latest=scene;if(date)return latest;continue;}
            if(date)return {...latest,dateHistory:{index:scene.index,text:date}};
        }
        return latest;
    } catch { /* A malformed foreign value cannot break the current chat. */ }
    return null;
}
