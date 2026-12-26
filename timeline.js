const DAY = 86400000;
export function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
}
export function addDays(s, n) { return validDate(s) ? new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10) : null; }
function dateOf(y,m,d) { const s = `${String(y).padStart(4,'0')}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`; return validDate(s) ? s : null; }
const months = 'january february march april may june july august september october november december'.split(' ');
const numbers = {'零':0,'〇':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10};
function num(s) { if (/^\d+$/.test(s)) return +s; if (s === '半') return .5; if (s === '元') return 1; if (s === '十') return 10; if (s.includes('百')) { const [a,b]=s.split('百'); return (numbers[a]||1)*100+(b?num(b):0); } if (s.includes('十')) { const [a,b]=s.split('十'); return (numbers[a]||1)*10+(numbers[b]||0); } if (/^[零〇一二三四五六七八九]{2,}$/.test(s)) return +[...s].map(c=>numbers[c]).join(''); return numbers[s]||0; }
function gmWorldFacts(body,eraHint=null) {
    try {
        const fenced=body.match(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i);
        const parsed=JSON.parse(fenced ? fenced[1] : body);
        if(!parsed || typeof parsed!=='object' || Array.isArray(parsed)) return '';
        const world=parsed.世界 && typeof parsed.世界==='object' && !Array.isArray(parsed.世界) ? parsed.世界 : null;
        const rawDate=world?.日期 ?? parsed['世界日期'] ?? parsed['世界.日期'];
        const dateObject=rawDate && typeof rawDate==='object' && !Array.isArray(rawDate) ? rawDate : world;
        let date=typeof rawDate==='string' ? rawDate : '';
        const shortDate=date.match(/^(\d{1,3})[-/.](\d{1,2})[-/.](\d{1,2})$/);
        if(shortDate && eraHint && +shortDate[1]===eraHint.y)date=`${eraHint.era}${+shortDate[1]}年${+shortDate[2]}月${+shortDate[3]}日`;
        if(!date && dateObject) {
            const y=dateObject.年 ?? dateObject.年份 ?? dateObject.year;
            const m=dateObject.月 ?? dateObject.月份 ?? dateObject.month;
            const d=dateObject.日 ?? dateObject.日期 ?? dateObject.day;
            const field=v=>(typeof v==='string' && v.length<=32 ? v.trim() : Number.isInteger(v) ? String(v) : '');
            let year=field(y).replace(/年$/,'');const month=field(m).replace(/月$/,''), day=field(d).replace(/[日号]$/,'');
            if(/^\d{1,3}$/.test(year) && eraHint && +year===eraHint.y)year=`${eraHint.era}${+year}`;
            if(year && month && day && /^(?:\d{4}|[零〇一二三四五六七八九]{4}|[\u4e00-\u9fff]{2,8}[\d零〇一二两三四五六七八九十百元]{1,8})$/.test(year) && /^[\d一二两三四五六七八九十正腊冬]{1,3}$/.test(month) && /^初?[\d一二两三四五六七八九十]{1,3}$/.test(day)) date=`${year}年${month}月${day}日`;
        }
        const time=world?.时间 ?? world?.时刻 ?? world?.时辰;
        return [date,typeof time==='string' ? time : ''].filter(Boolean).join('\n');
    } catch { return ''; }
}
const ignored = /回忆|回想|想起|曾经|当年|那一年|往事|明年|明天|后天|未来|计划|打算|将来|预计|昨天|昨日|前天|上个月|上月|上周|上星期|去年|前年|下个月|下月|下周|下星期|remembered|recalled|flashback|years? ago|next year|last (?:month|week|year)|future|plan(?:ned)?/i;
const NON_CURRENT_CONTEXT_FIELD=/(^|[\n|｜])\s*(?:计划|安排|预定|预计|回忆|往事|过去|未来|plan|memory|flashback)\s*[|｜:：]\s*[^|｜\n。！？!?；;]*/gim;
function stripHiddenSceneBlocks(text) {
    return String(text||'').replace(/<(?:think|thinking|analysis|draft|scratchpad|reasoning|GM笔记|GM暗线|GM调度|NEXT|CAL|character_card|character_description|world_info|lorebook|system|developer|examples?)(?:\s[^>]*)?>[\s\S]*?<\/(?:think|thinking|analysis|draft|scratchpad|reasoning|GM笔记|GM暗线|GM调度|NEXT|CAL|character_card|character_description|world_info|lorebook|system|developer|examples?)\s*>/gi,'\n');
}
// Dates that belong to something else (a birthday, a due date, the last or next time, a status
// field such as 经期｜4月10日) are not today's story date. 今天 / 今日 values stay for birthday events.
const NON_CURRENT_DATE_FIELD = /((?:^|[\n|｜，,；;\s])(?:[\u4e00-\u9fffA-Za-z·]{0,8}?的)?(?:生日|纪念日|周年纪念|忌日|预产期|截止(?:日期|时间)?|到期(?:日|时间)?|期限|出生(?:日期)?|上次[\u4e00-\u9fff]{0,6}|下次[\u4e00-\u9fff]{0,6}|经期|月经|生理期|约会|计划|预计|倒计时|deadline|birthday|anniversary)\s*(?:[:：|｜，,]|是|在|为|于|定在|改在|设在|定于|改到)|(?:出生于|生于|出生在))(?!\s*(?:正好|恰好|就是)?\s*(?:今天|今日))[^|｜\n，,。；;]*/gi;
// Ignore examples and explicitly non-current planning sections before reading scene facts.
function sceneText(text) {
    const raw=stripHiddenSceneBlocks(text);
    let eraHint=null;
    if(/<GM变量(?:\s[^>]*)?>/i.test(raw)) {
        const visible=raw.replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
            .replace(/<(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|examples?)(?:\s[^>]*)?>[\s\S]*?<\/(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|examples?)>/gi,'\n');
        const hints=new Map();
        for(const part of visible.split(/[。！？!?\n；;，,|｜]/)) {
            if(ignored.test(part))continue;
            const fact=fictionalDate(part);if(fact)hints.set(JSON.stringify([fact.era,fact.y]),fact);
        }
        eraHint=hints.size===1 ? [...hints.values()][0] : null;
    }
    return raw.replace(/<!--[\s\S]*?-->/g,'\n')
        .replace(/<(GM变量)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi,(_,tag,body)=>`\n${gmWorldFacts(body,eraHint)}\n`)
        .replace(/<GM(?:笔记|暗线|调度)(?:\s[^>]*)?>[\s\S]*?<\/GM(?:笔记|暗线|调度)>/gi,'\n')
        .replace(/(\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?),\s*(?=\d{4}\b)/gi,'$1 ')
        .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
        .replace(/`[^`\n]*`/g,'')
        .replace(/<bbs_(?:start|end)\b[^>]*>/gi,'\n日期：').replace(/<\/bbs_(?:start|end)\s*>/gi,'\n')
        .replace(/<(?:NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:NEXT|CAL)>/gi,'\n')
        .split('\n').filter(line=>!/^\s*(?:NEXT|CAL|GM笔记|GM暗线|GM调度|暗线)\s*[|｜:：]/i.test(line)).join('\n')
        .replace(NON_CURRENT_CONTEXT_FIELD,'$1')
        .replace(NON_CURRENT_DATE_FIELD,'$1');
}
function partsOfClean(text) { return text.split(/[。！？!?\n；;，,|｜]|\.(?=\s|$)/).filter(part=>!ignored.test(part)); }
function sceneParts(text) { return partsOfClean(sceneText(text)); }
function clockFromPart(part) {
    part=part.normalize('NFKC');
    let clock=null;
    const matches=[...part.matchAll(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)(?!\d)|([子丑寅卯辰巳午未申酉戌亥]时(?:[初一二三四]刻|半)?)|(?:上午|早上|清晨|凌晨|中午|下午|傍晚|晚上|夜里|深夜)?\s*([零〇一二两三四五六七八九十\d]{1,3})点(?:(半)|([零〇一二两三四五六七八九十\d]{1,3})分?)?/g)];
    for (const m of matches) {
        if (m[1]!==undefined) clock=`${m[1].padStart(2,'0')}:${m[2]}`;
        else if (m[3]) clock=m[3];
        else {
            const before=part.slice(0,m.index), after=part.slice(m.index+m[0].length);
            const marked=/上午|早上|清晨|凌晨|中午|下午|傍晚|晚上|夜里|深夜/.test(m[0]) || /(?:时间|时刻|现在|此时|当前)\s*[:：是为]?\s*$/.test(before);
            if(/^度/.test(after) || (!marked && !m[5] && !/分$/.test(m[0]) && !/^(?:钟|整|了(?:$|[，。！？]))/.test(after))) continue;
            let h=num(m[4]), min=m[5]?30:(m[6]?num(m[6]):0); const prefix=m[0];
            if (/下午|傍晚|晚上|夜里/.test(prefix) && h<12) h+=12;
            if (/凌晨/.test(prefix) && h===12) h=0;
            if (h<=23 && min<=59) clock=`${String(h).padStart(2,'0')}:${String(min).padStart(2,'0')}`;
        }
    }
    return clock;
}
function priorityClock(text, current=null) {
    const raw=String(text || '').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'');
    let clock=null;
    const consider=fragment=>{
        const parts=sceneParts(fragment);
        if(current) {
            let selected={date:null,fiction:null,label:null};
            for(const part of parts) selected=advanceScene(selected,part);
            if(selected.date && selected.date!==current.date) return;
            if(selected.fiction && (!current.fiction || selected.fiction.era!==current.fiction.era || selected.fiction.y!==current.fiction.y || (current.date && !sameSeason(current.date,selected.fiction.season)))) return;
        }
        for(const part of parts) clock=clockFromPart(part)||clock;
    };
    for(const match of raw.matchAll(/<bbs_end(?:\s[^>]*)?>([\s\S]*?)<\/bbs_end>/gi)) consider(match[1]);
    for(const scene of raw.matchAll(/<mise-en-scene(?:\s[^>]*)?>([\s\S]*?)<\/mise-en-scene>/gi)) {
        for(const line of scene[1].split('\n')) if(/^\s*NOW\s*[|｜:：]/i.test(line)) consider(line);
    }
    return clock;
}
// A complete end tag that clearly crosses a day is the current floor's
// endpoint. In other cases the existing body/GM precedence is unchanged.
function crossDayEndState(text,previous) {
    const raw=String(text || '').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'');
    let chosen=null;
    for(const match of raw.matchAll(/<bbs_end(?:\s[^>]*)?>([\s\S]*?)<\/bbs_end>/gi)) {
        let before=previous;
        for(const part of sceneParts(raw.slice(0,match.index)))before=advanceScene(before,part);
        const parts=sceneParts(`日期：${match[1]}`);
        if(!parts.some(part=>fictionalDate(part)?.date || parseOrdinaryDate(part,null,true)))continue;
        let end=before;for(const part of parts)end=advanceScene(end,part);
        if(before.date && end.date && end.date>before.date)chosen=end;
    }
    return chosen;
}
export function parseSceneClock(text) {
    let clock=null;
    for (const part of sceneParts(text)) clock=clockFromPart(part)||clock;
    return priorityClock(text)||clock;
}
export function parseStoryYear(text, base = null) {
    let year=base;
    for (const clause of sceneText(text).split(/[。！？!?\n；;，,]/)) {
        if (/(回忆|回想|想起|曾经|当年|过去|那一年|往事|明年|明天|后天|未来|计划|打算|将来|预计|remembered|recalled|flashback|years? ago|next year|future|plan(?:ned)?)/i.test(clause)) continue;
        const m=clause.match(/(?:现在|目前|当前|今年|当下|剧情背景|故事背景|故事发生在|剧情发生在|剧情设定在|背景年份|年份|时间|公元)\s*(?:是|为|在|：|:)?\s*(\d{4})\s*年?|(?:current year|this year|story (?:is set|takes place) in|year)\s*(?:is|:)?\s*(\d{4})\b/i);
        if (m && +(m[1]||m[2])>0) year=m[1]||m[2];
    }
    return year;
}
function parseOrdinaryDate(text, base = null, prepared = false) {
    // Ignore clearly retrospective spans rather than advancing the plot from them.
    const parts = prepared ? [text] : sceneParts(text);
    let current = base;
    for (const rawPart of parts) {
        const part=rawPart.normalize('NFKC');
        let m = part.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b|(?:公元)?(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})[日号]?/);
        if (m) { current = dateOf(+(m[1]||m[4]), +(m[2]||m[5]), +(m[3]||m[6])) || current; continue; }
        // Short numeric years require a date field or an explicit date+clock,
        // so fractions and arbitrary three-number sequences remain ordinary text.
        m=part.match(/^\s*(?:日期|时间|世界日期|当前日期|剧情日期)\s*[:：]\s*(\d{1,3})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?=\s*(?:$|[·\s]|\d{1,2}:))/)
            || part.match(/^\s*(\d{1,3})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})(?=\s+(?:[01]?\d|2[0-3]):[0-5]\d(?:\s|$))/);
        if(m) {current=(+m[1]>0 ? dateOf(+m[1],+m[2],+m[3]) : null) || current;continue;}
        m = part.match(/(?:公元)?(\d{4}|[零〇一二三四五六七八九]{4})年\s*([\d一二两三四五六七八九十]{1,3})月\s*([\d一二两三四五六七八九十]{1,3})[日号]/);
        if (m) { current=dateOf(num(m[1]),num(m[2]),num(m[3]))||current; continue; }
        m = part.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i);
        if (m) { current = dateOf(+m[3],months.indexOf(m[1].toLowerCase())+1,+m[2]) || current; continue; }
        if (!validDate(current)) continue;
        m = part.match(/(?:^|[^\d])(\d{1,2})月\s*(\d{1,2})[日号]/);
        if (m) { current=dateOf(+current.slice(0,4),+m[1],+m[2])||current; continue; }
        if (/明天见|明天再|明天来|明天去|明天会|明天要|tomorrow\s+(?:we|i|you|see|meet)|(?:后|later)[，,\s]*(?:我们|咱们|我|你|他|她)?(?:再|见|来|去|会|要|meet|see|come)/i.test(part)) continue;
        m = part.match(/(?:次日|翌日|第二天|the next day|the following day)/i);
        if (m) { current = addDays(current,1); continue; }
        m = part.match(/([\d一二两三四五六七八九十半]+)\s*(天|日|周|星期|个月|月)(?:后|过去了|过去)|\b(\d+)\s+(days?|weeks?|months?)\s+(?:later|passed)\b/i);
        if (m) { const n=num(m[1]||m[3]); const unit=m[2]||m[4].toLowerCase(); const factor=/周|星期|week/.test(unit)?7:/月|month/.test(unit)?30:1; if (n) current=addDays(current,Math.round(n*factor)); }
    }
    return current;
}
// A clearly written evening-to-morning range crosses midnight; two unrelated
// clock mentions never change a date. No year beyond the supported range is made up.
export function advanceDateForTimeRange(date,start,end) {
    const read=value=>typeof value==='string' ? value.match(/^([01]?\d|2[0-3]):([0-5]\d)$/) : null;
    const a=read(start),b=read(end);if(!validDate(date) || !a || !b)return date;
    const first=+a[1]*60 + +a[2],last=+b[1]*60 + +b[2];
    if(first>=18*60 && last<=12*60 && last<first) {const next=addDays(date,1);return validDate(next)?next:date;}
    return date;
}
function rangeEndDate(part,date) {
    const text=part.normalize('NFKC');
    const m=text.match(/(?:^|[^\d])([01]?\d|2[0-3]):([0-5]\d)\s*(?:-|~|—|至|到)\s*(?:(\d{1,4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})\s+)?([01]?\d|2[0-3]):([0-5]\d)(?!\d)/);
    if(!m)return date;
    if(m[3])return (+m[3]>0 ? dateOf(+m[3],+m[4],+m[5]) : null) || date;
    return advanceDateForTimeRange(date,`${m[1]}:${m[2]}`,`${m[6]}:${m[7]}`);
}
// Era coordinates use ordinary month lengths for arithmetic, not historical conversion.
function fictionalDate(part) {
    part=part.normalize('NFKC');
    const explicitLabel=/^\s*(?:日期|时间|纪年|年号)\s*[:：]/.test(part);
    const cleaned=part.replace(/<[^>]*>/g,' ').replace(/(?:故事发生在|剧情发生在|故事背景|剧情背景|背景年份|现在|目前|当前|当下|今天|今日|公元|公历|阳历|日期|时间|年份|是|为|在)\s*[:：]?\s*/g,' ');
    let m=cleaned.match(/((?![零〇一二两三四五六七八九十百元])[\u4e00-\u9fff]{2,8}?)\s*([\d]{1,4})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})/);
    if(m) {
        const era=m[1], y=+m[2], date=y>0 ? dateOf(y,+m[3],+m[4]) : null;
        if(/认识|相识|一起|相处|结婚|恋爱|交往|年龄|出生|已经|过去|经历|活了|两人|我们|他们|她们|年纪/.test(era) || (!/[历紀纪]$/.test(era) && !explicitLabel)) return null;
        return date ? {era,y,date,label:`${era}${y}年${+m[3]}月${+m[4]}日`,season:null} : null;
    }
    m=cleaned.match(/((?![零〇一二两三四五六七八九十百元])[\u4e00-\u9fff]{2,8}?)\s*([\d零〇一二两三四五六七八九十百元]{1,8})年(?:\s*[·・]?\s*(?:(正|腊|冬|[\d一二两三四五六七八九十]{1,3})月\s*(初?[\d一二两三四五六七八九十]{1,3})(?:日|号)?|(?:初|仲|暮|孟|季)?[春夏秋冬]))?/);
    if(!m) return null;
    const era=m[1], y=num(m[2]);
    if(!y || y>9999 || /认识|相识|一起|相处|结婚|恋爱|交往|年龄|出生|已经|过去|经历|活了|两人|我们|他们|她们|年纪/.test(era)) return null;
    const month=m[3] ? ({正:1,冬:11,腊:12}[m[3]] || num(m[3])) : 0;
    const day=m[4] ? num(m[4].replace(/^初/,'')) : 0;
    const date=month && day ? dateOf(y,month,day) : null;
    const season=m[0].match(/[春夏秋冬]$/)?.[0] || null;
    if((m[3] && !date) || (!date && !season && !/[历紀纪]$/.test(era) && !explicitLabel)) return null;
    return {era,y,date,label:m[0],season};
}
function sameSeason(date, season) {
    if(!season) return true;
    const month=+date.slice(5,7);
    return ({春:[3,4,5],夏:[6,7,8],秋:[9,10,11],冬:[12,1,2]})[season].includes(month);
}
// Local, opt-in date completion for undated openings. The reference year is only
// an internal coordinate; it is never reported as the story's real year.
const FILL_REFERENCE_YEAR=2000;
const SEASON_MONTHS={春:[3,4,5],夏:[6,7,8],秋:[9,10,11],冬:[12,1,2]};
const SEASON_FIRST={初:0,孟:0,仲:1,季:2,暮:2};
function fillUnit(seed,key){let h=2166136261;for(const c of `${seed}|${key}`){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}h^=h>>>16;h=Math.imul(h,0x7feb352d);h^=h>>>15;h=Math.imul(h,0x846ca68b);h^=h>>>16;return (h>>>0)/4294967296;}
function daysInMonth(y,m){if(m===2)return (y%4===0&&(y%100!==0||y%400===0))?29:28;return [31,28,31,30,31,30,31,31,30,31,30,31][m-1]||30;}
function fillSeedMonth(seed){return 1+Math.min(11,Math.floor(fillUnit(seed,'month')*12));}
function fillSeedDay(seed,y,m){return 1+Math.min(daysInMonth(y,m)-1,Math.floor(fillUnit(seed,`day:${y}-${m}`)*daysInMonth(y,m)));}
function seasonMonthOf(season,word=''){
    const range=SEASON_MONTHS[season];if(!range)return 0;
    const first=/^[初孟]/.test(word)?range[0]:/^[仲]/.test(word)?range[1]:/^[季暮]/.test(word)?range[2]:range[1];
    return first;
}
function seasonWordFrom(text){
    const m=String(text||'').match(/(?:^|[｜|\s，,。；;：:])(?:时值|正值|已是|时逢|适逢|恰逢|现在是|正是)?\s*(初|仲|暮|孟|季)?([春夏秋冬])(?=天|季|日|时节|时分|之初|之际|末|初|·|[｜|\s，,。；;！!？?]|$)/);
    return m ? {season:m[2],word:(m[1]||'')+m[2]} : null;
}
function seasonWordFromLabel(label,season){
    if(!season)return '';
    const tail=String(label||'').replace(/^.*?[年]/, '');
    const m=tail.match(new RegExp(`(初|仲|暮|孟|季)?${season}`));
    return m ? (m[1]||'')+season : season;
}
const PREGNANCY_MONTH=/(?:怀孕|怀有身孕|身孕|孕期|孕龄|有孕|已孕|孕)\s*(?:[零〇一二两三四五六七八九十\d]{1,2}\s*)?月|[零〇一二两三四五六七八九十\d半]{1,3}\s*个(?:半)?月/;
function monthClue(part){
    const p=String(part||'').normalize('NFKC');
    if(PREGNANCY_MONTH.test(p))return null;
    const re=/(?<![\d零〇一二两三四五六七八九十百元])(\d{1,2}|[零〇一二两三四五六七八九十正冬腊]{1,2})\s*月(?:\s*(初?)(\d{1,3}|[零〇一二两三四五六七八九十]{1,3})\s*[日号])?/g;
    for(const m of p.matchAll(re)){
        const before=p.slice(Math.max(0,m.index-10),m.index);
        if(/[个每这那下上明去本当同隔几]/.test(before.slice(-1))||/(?:怀孕|怀有|已有|身孕|孕期|孕龄|孕周|有孕|已孕)[^，,。；;]{0,6}$/.test(before))continue;
        const month=m[1]==='正'?1:m[1]==='冬'?11:m[1]==='腊'?12:num(m[1]);
        if(!(month>=1&&month<=12))continue;
        let day=0;
        if(m[3]){day=num(String(m[3]).replace(/^初/,''));if(!(day>=1&&day<=daysInMonth(FILL_REFERENCE_YEAR,month)))day=0;}
        return {month,day};
    }
    return null;
}
function hasExplicitDatePart(part){
    return !!(fictionalDate(part)?.date || parseOrdinaryDate(part,null,true));
}
function hasVisibleStoryText(text){
    if(typeof text!=='string')return false;
    const cleaned=text.replace(/<!--[\s\S]*?-->/g,' ').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g,' ')
        .replace(/<(?:think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|examples?)(?:\s[^>]*)?>[\s\S]*?<\/(?:think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|examples?)\s*>/gi,' ')
        .replace(/<(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL)\s*>/gi,' ')
        .replace(/<[^>]*>/g,' ')
        .replace(/^\s*(?:NEXT|CAL|GM笔记|GM暗线|GM调度|暗线)\s*[|｜:：].*$/gim,' ');
    return cleaned.replace(/[\s\u3000]+/g,'').length>0;
}
const DATE_CONTEXT_REJECT=/(?:出生|生于|诞生|去世|逝世|卒于|故于|年龄|年纪|周岁|岁|毕业|入学|入职|退休|结婚|离婚|相识|认识|相处|交往|恋爱|周年|在一起|过去|经历|活了|那一年|小时候|童年|年轻时|上学|大学|回忆|回想|想起|曾经|当年|往事|计划|打算|将来|未来|预计|预期|明年|明天|后天|电话|新闻|报道)/;
function fictionalYearClue(part){
    const raw=String(part||'').normalize('NFKC');
    const m=raw.match(/((?![零〇一二两三四五六七八九十百元])[\u4e00-\u9fff]{2,8}?)\s*([\d零〇一二三四五六七八九十百元]{1,8})年(?:\s*[·・]?\s*(?:(正|腊|冬|[\d一二两三四五六七八九十]{1,3})月|(初|仲|暮|孟|季)?([春夏秋冬])))?/);
    if(!m)return null;
    const era=m[1],y=num(m[2]),prefix=m[0].slice(0,m[0].indexOf(m[2])),after=raw.slice(m.index+m[0].length);
    const duration=/(?:^|[，,。；;\s])已经\s*$|(?:已经|已)[^，,。；;]{1,8}$|(?:了|持续|延续|历时|经过|长达|足足|整整|耗时|用时|累计|共计)\s*$/.test(prefix)
        || /^\s*(?:之久|有余|左右|以上|以下|来|以来)(?:$|[，,。；;])/i.test(after);
    if(!y||y>9999||duration||DATE_CONTEXT_REJECT.test(era))return null;
    const month=m[3]?({正:1,冬:11,腊:12}[m[3]]||num(m[3])):0;
    return {era,y,yearText:`${era}${m[2]}年`,month:month>=1&&month<=12?month:0,season:m[4]||null,seasonWord:m[4]?m[4]+m[5]:null};
}
function clueParts(items){
    let era=null,eraYear=null,eraYearText=null,season=null,seasonWord='',month=0,day=0,gregorianYear=null;
    for(const item of items){
        const part=typeof item==='string'?item:item.part;
        const context=typeof item==='string'?part:(item.context??part);
        if(hasExplicitDatePart(part))continue;
        const normalized=part.normalize('NFKC');
        if(DATE_CONTEXT_REJECT.test(context)||DATE_CONTEXT_REJECT.test(normalized))continue;
        const fiction=fictionalDate(part);
        let yearClue=null;
        if(fiction){
            if(!era&&fiction.y){era=fiction.era;eraYear=fiction.y;eraYearText=yearTextOf(fiction.label);}
            if(!season&&fiction.season){season=fiction.season;seasonWord=seasonWordFromLabel(fiction.label,fiction.season);}
        } else if(!era){
            yearClue=fictionalYearClue(part);
            if(yearClue){
                era=yearClue.era;eraYear=yearClue.y;eraYearText=yearClue.yearText;
                if(yearClue.season&&!season){season=yearClue.season;seasonWord=yearClue.seasonWord;}
            }
        }
        if(!season){const sw=seasonWordFrom(part);if(sw){season=sw.season;seasonWord=sw.word;}}
        if(!month){const mc=monthClue(part);if(mc){month=mc.month;if(mc.day)day=mc.day;}}
        if(!month&&yearClue?.month)month=yearClue.month;
        if(!era&&!gregorianYear){
            const gy=normalized.match(/(?:公元)?(?<!\d)(\d{4})\s*年(?:\s*[·・]?\s*(?:(?:正|腊|冬|\d{1,2}|[一二两三四五六七八九十]{1,3})\s*月|(初|仲|暮|孟|季)?([春夏秋冬])))?/);
            if(gy&&+gy[1]>0){gregorianYear=+gy[1];if(!season&&gy[3]){season=gy[3];seasonWord=(gy[2]||'')+gy[3];}}
        }
    }
    return {era,eraYear,eraYearText,season,seasonWord,month,day,gregorianYear};
}
const CN_DIGITS=['〇','一','二','三','四','五','六','七','八','九'];
function cnNumber(n){if(n<=10)return n===10?'十':CN_DIGITS[n];if(n<20)return `十${CN_DIGITS[n-10]}`;return `${CN_DIGITS[Math.floor(n/10)]}十${n%10?CN_DIGITS[n%10]:''}`;}
// The filled date reads like the story's own calendar: no technical marker or
// internal reference year; the stable generated day is shown as a concrete day.
function estimatedLabel(state,date){
    const y=+date.slice(0,4),m=+date.slice(5,7),d=+date.slice(8,10);
    const season=state.fiction?.season||state.season;
    const keep=state.seasonWord&&season&&sameSeason(date,season)?state.seasonWord:'';
    const year=state.fiction ? (state.fiction.yearText && state.fiction.yearOf===y ? state.fiction.yearText : `${state.fiction.era}${y}年`)
        : state.yearKnown ? `${y}年` : '';
    const cn=!!year && !/\d/.test(year);
    const md=`${cn?cnNumber(m):m}月${cn?cnNumber(d):d}日`;
    return `${year}${keep?`${keep}·`:''}${md}`;
}
const yearTextOf=label=>String(label||'').match(/^[^年]*年/)?.[0] || null;
function inferredStartState(clues,seed){
    const era=clues.era&&clues.eraYear?clues.era:null,eraYear=era?clues.eraYear:null;
    const gregorian=!era&&clues.gregorianYear>0?clues.gregorianYear:null;
    const y=eraYear||gregorian||FILL_REFERENCE_YEAR,yearKnown=!!(eraYear||gregorian);
    let month=clues.month||(clues.season?seasonMonthOf(clues.season,clues.seasonWord):0);
    if(!(month>=1&&month<=12))month=fillSeedMonth(seed);
    const dayKnown=clues.day>=1&&clues.day<=daysInMonth(y,month);
    let day=clues.day;
    if(!(day>=1&&day<=daysInMonth(y,month)))day=fillSeedDay(seed,y,month);
    const date=dateOf(y,month,day)||dateOf(FILL_REFERENCE_YEAR,month,day);
    if(!date)return null;
    const state={date,fiction:era?{era,y:eraYear,date:null,season:clues.season||null,yearText:clues.eraYearText||null,yearOf:eraYear}:null,label:null,estimated:true,
        yearKnown:yearKnown||!!era,season:clues.season||null,seasonWord:clues.seasonWord||'',dayKnown};
    state.label=estimatedLabel(state,date);
    return state;
}
function fillFictionState(previous,part,fiction,seed){
    const sw=seasonWordFromLabel(fiction.label,fiction.season)||seasonWordFrom(part)?.word||'';
    const mc=monthClue(part);
    const y=fiction.y>0?fiction.y:FILL_REFERENCE_YEAR;
    let month=mc?.month||(fiction.season?seasonMonthOf(fiction.season,sw):0);
    if(!(month>=1&&month<=12))month=fillSeedMonth(seed);
    const dayKnown=mc?.day>=1&&mc.day<=daysInMonth(y,month);
    let day=mc?.day;
    if(!(day>=1&&day<=daysInMonth(y,month)))day=fillSeedDay(seed,y,month);
    const date=dateOf(y,month,day);
    if(!date)return null;
    const state={date,fiction:{era:fiction.era,y,date:null,season:fiction.season||null,yearText:yearTextOf(fiction.label),yearOf:y},label:null,estimated:true,yearKnown:true,
        season:fiction.season||null,seasonWord:sw,dayKnown};
    state.label=estimatedLabel(state,date);
    return {...state,explicit:true,enrich:false};
}
// Clear a filled date once any later real date takes over; helpers above only
// run on the opt-in path and leave the factual parser untouched.
function eraTransition(previous,fiction) {
    return !!(fiction && previous.fiction && (fiction.era!==previous.fiction.era || fiction.y!==previous.fiction.y
        || (fiction.season && previous.fiction.season && fiction.season!==previous.fiction.season)
        || (fiction.season && previous.date && !sameSeason(previous.date,fiction.season))));
}
function advanceScene(state,part) {
    const fiction=fictionalDate(part);
    if(fiction) {
        const same=state.fiction && state.fiction.era===fiction.era && state.fiction.y===fiction.y;
        if(fiction.date) {
            const endDate=rangeEndDate(part,fiction.date);
            const finalFiction=endDate===fiction.date ? fiction : {...fiction,date:endDate,y:+endDate.slice(0,4),season:null};
            const label=endDate===fiction.date ? fiction.label : `${fiction.era}${+endDate.slice(0,4)}年${+endDate.slice(5,7)}月${+endDate.slice(8,10)}日`;
            const enrich=same && !state.date && (!state.fiction.season || sameSeason(fiction.date,state.fiction.season));
            return {date:endDate,fiction:finalFiction,label,explicit:true,enrich};
        }
        if(same && state.date && sameSeason(state.date,fiction.season)) return {...state,explicit:true,enrich:true};
        // An unqualified numeric date can describe the same era coordinate, but
        // explicitly Gregorian dates and mismatched years/seasons cannot.
        if(!state.fiction && state.ordinaryUnqualified && state.date && +state.date.slice(0,4)===fiction.y && sameSeason(state.date,fiction.season)) {
            const month=+state.date.slice(5,7),day=+state.date.slice(8,10);
            return {date:state.date,fiction,label:`${fiction.era}${fiction.y}年${month}月${day}日`,explicit:true,enrich:true};
        }
        return {date:null,fiction,label:fiction.label,explicit:true,enrich:!!same && !state.date};
    }
    const startExplicit=parseOrdinaryDate(part,null,true), explicit=startExplicit ? rangeEndDate(part,startExplicit) : null, next=parseOrdinaryDate(part,state.date,true);
    if(explicit) {
        const unqualified=!/(?:公元|公历|阳历)/.test(part);
        if(unqualified && state.fiction && +startExplicit.slice(0,4)===state.fiction.y && sameSeason(startExplicit,state.fiction.season)) {
            const year=+explicit.slice(0,4),month=+explicit.slice(5,7),day=+explicit.slice(8,10);
            return {date:explicit,fiction:{...state.fiction,y:year,date:explicit,season:null},label:`${state.fiction.era}${year}年${month}月${day}日`,explicit:true,enrich:true};
        }
        return {date:explicit,fiction:null,label:null,explicit:true,enrich:false,ordinaryUnqualified:unqualified};
    }
    if(next!==state.date && state.fiction && next) {
        const y=+next.slice(0,4), month=+next.slice(5,7), day=+next.slice(8,10);
        const estimated=!!state.estimated;
        const season=estimated&&state.fiction.season&&sameSeason(next,state.fiction.season)?state.fiction.season:null;
        const fiction={...state.fiction,y,season};
        const label=estimated?estimatedLabel({...state,fiction},next):`${state.fiction.era}${y}年${month}月${day}日`;
        return {...state,date:next,fiction,label,explicit:false,enrich:false};
    }
    if(next!==state.date&&state.estimated)return {...state,date:next,explicit:false,enrich:false,label:estimatedLabel(state,next)};
    return {...state,date:next,explicit:false,enrich:false};
}
export function parseDate(text, base = null) {
    const initial={date:base,fiction:null,label:null};let state=initial;
    for(const part of sceneParts(text)) state=advanceScene(state,part);
    return (crossDayEndState(text,initial) || state).date;
}
export function fingerprint(text) { let h=2166136261; for(const c of String(text)) { h^=c.charCodeAt(0); h=Math.imul(h,16777619); } return (h>>>0).toString(36); }
export function messagesHash(messages) { return fingerprint(JSON.stringify(messages.map(m=>[m.mes,m.is_system,m.send_date]))); }
// Hash all requested prefixes in one pass while retaining the existing JSON/FNV format.
export function messagesHashPrefixes(messages, indices) {
    const wanted=new Set(indices.filter(i=>Number.isInteger(i)&&i>=0&&i<=messages.length)), result=new Map();
    let h=2166136261;
    const feed=text=>{for(const c of text){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}};
    const record=i=>{if(wanted.has(i)){const end=Math.imul(h^']'.charCodeAt(0),16777619);result.set(i,(end>>>0).toString(36));}};
    feed('[');record(0);
    for(let i=0;i<messages.length;i++){if(i)feed(',');const m=messages[i];feed(JSON.stringify([m.mes,m.is_system,m.send_date]));record(i+1);}
    return result;
}
const eventPatterns = [ ['first_meet','初见',/初次见面|第一次见面|初遇|first met|met for the first time/i], ['first_date','第一次约会',/第一次约会|首次约会|first date/i], ['relationship','开始交往',/开始交往|正式交往|确定关系|成为恋人|became a couple|started dating/i] ];
function birthdayPerson(text, message, names) {
    const sentences=sceneText(text).split(/(?<=[。！？!?；;\n])/);
    for(const sentence of sentences) {
        if(/[？?]|回忆|回想|想起|曾经|当年|往事|以前|昨天|前天|明天|后天|明年|将来|计划|打算|如果|假如|假设|要是|也许|可能|是否|难道|莫非|不确定|询问|不是|并非|并不是|不算|还没|尚未/i.test(sentence)) continue;
        for(const part of partsOfClean(sentence)) {
            const match=part.match(/(?:今天|今日)(?:正好|恰好)?(?:是|为)\s*([\u4e00-\u9fffA-Za-z·]{1,16}?)(?:的)?生日(?:呀|啦|呢|哦|啊|哟)?(?:$|[^\u4e00-\u9fff])/)
                || part.match(/(?:^|[：:\s])([\u4e00-\u9fffA-Za-z·]{1,16}?)的生日(?:正好|恰好|就是|是|在)*(?:今天|今日)(?:呀|啦|呢|哦|啊|哟)?(?:$|[^\u4e00-\u9fff])/);
            if(!match) continue;
            let person=match[1];
            if(person==='我' || person==='你') person=person==='我' ? (message.is_user ? names?.user : names?.character) : (message.is_user ? names?.character : names?.user);
            if(typeof person!=='string' || !person.trim() || /^(?:某人|有人|谁|他|她|他们|她们|我们|大家|角色|玩家)$/.test(person)) continue;
            return person.trim();
        }
    }
    return null;
}
const OPENING_PROGRESS=/(?:次日|翌日|第二天|the next day|the following day|[\d一二两三四五六七八九十半]+\s*(?:天|日|周|星期|个月|月)(?:后|过去了|过去)|\b\d+\s+(?:days?|weeks?|months?)\s+(?:later|passed)\b)/i;
const OPENING_STRONG_SCENE_CHANGE=/(?:转场|场景切换|切换场景|异地|身处别处|千里之外|搬到|迁往)/i;
const OPENING_LOCAL_DESTINATION=/(?:窗|门|桌|床|沙发|座位|原位|身边|旁边|角落|房间|卧室|客厅|厨房|走廊|楼上|楼下|庭院|花园|大厅|门口|台阶|阳台|露台|浴室|书房|餐厅|殿内|宫内)/i;
function openingProgressIn(text) {return sceneParts(text).some(part=>OPENING_PROGRESS.test(part));}
function statusLocation(value) {
    for(let part of String(value||'').split(/[|｜]/)) {
        part=part.replace(/<[^>]*>/g,' ').replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?/g,' ')
            .replace(/(?:[01]?\d|2[0-3]):[0-5]\d|[子丑寅卯辰巳午未申酉戌亥]时(?:[初一二三四]刻|半)?/g,' ')
            .replace(/(?:零下\s*)?[+-]?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度)/gi,' ')
            .replace(/(?:天气|气温|温度|时间|时刻|日期)\s*[:：]?|晴朗?|阴天?|多云|雷阵雨|阵雨|下雨|下雪|雨|雪|雾/g,' ').trim().replace(/^[·,，:：\s]+|[·,，:：\s]+$/g,'');
        if(part&&/[\p{L}\u4e00-\u9fff]/u.test(part)&&!/^(?:NOW|当前|现在|今日|今天|春|夏|秋|冬)$/i.test(part))return part.toLowerCase().replace(/\s+/g,'');
    }
    return null;
}
function structuredLocations(text) {
    const clean=sceneText(text),found=[];
    for(const match of clean.matchAll(/(?:^|\n|>)\s*(?:日期\s*[:：]\s*)?(?:NOW|场景|地点|位置)\s*[|｜:：]\s*([^\n]*)/gim)) {const place=statusLocation(match[1]);if(place)found.push(place);}
    return found;
}
function sameStructuredPlace(a,b) {
    if(!a||!b)return false;if(a===b||a.includes(b)||b.includes(a))return true;
    const left=a.split(/[·\/＞>—–-]/).filter(Boolean),right=b.split(/[·\/＞>—–-]/).filter(Boolean);
    return left.length>1&&right.length>1&&left[0]===right[0];
}
function openingSceneChanged(opening,text) {
    for(const part of sceneParts(text)) {
        if(OPENING_STRONG_SCENE_CHANGE.test(part))return true;
        if(/^(?:另一边|另一处)\s*$/i.test(part.trim()))return true;
        const move=part.match(/(?:离开|从).{0,32}?(?:前往|去往|抵达|到达|来到|返回|回到)\s*([^，,。！？!?；;]{1,24})/i)
            || part.match(/(?:前往|去往|迁往|搬到|抵达(?!时间|时刻|阶段)|到达(?!时间|时刻|阶段))\s*([^，,。！？!?；;]{1,24})/i);
        if(move&&!OPENING_LOCAL_DESTINATION.test(move[1]))return true;
    }
    const before=structuredLocations(opening),after=structuredLocations(text);
    return !!before.length&&!!after.length&&!sameStructuredPlace(before.at(-1),after.at(-1));
}
function explicitDateIn(text) {
    let date=null;
    for(const part of sceneParts(text)){const fiction=fictionalDate(part),ordinary=!fiction?parseOrdinaryDate(part,null,true):null;if(fiction?.date||ordinary)date=fiction?.date||ordinary;}
    return date;
}
function openingMemoryCycleCalibration(messages,memoryScene,dateCalibration) {
    if(!dateCalibration||dateCalibration.kind!=='memory'||dateCalibration.index!==0||!validDate(dateCalibration.temporaryDate)||!validDate(dateCalibration.actualDate))return dateCalibration;
    const opening=messages?.[0];
    if(!opening||opening.is_user||opening.is_system||typeof opening.mes!=='string'||sceneParts(opening.mes).some(part=>hasExplicitDatePart(part)||monthClue(part)?.day))return dateCalibration;
    const openingMemory=memoryScene?.index===0?memoryScene:memoryScene?.dateHistory?.index===0?memoryScene.dateHistory:memoryScene?.dateOrigin?.index===0?memoryScene.dateOrigin:null;
    if(!openingMemory)return dateCalibration;
    let user=-1;for(let i=1;i<(messages?.length||0);i++)if(messages[i]?.is_user&&!messages[i]?.is_system){user=i;break;}
    if(user<0)return dateCalibration;
    const span=[];
    for(let i=user;i<messages.length;i++) {
        const message=messages[i];if(!message||message.is_system||message.extra?.bbs_omit||typeof message.mes!=='string')continue;
        if(i>user&&message.is_user)break;
        span.push(message.mes);
        if(message.is_user) {if(explicitDateIn(message.mes))return dateCalibration;continue;}
        const actualDate=explicitDateIn(message.mes);if(!actualDate)continue;
        const joined=span.join('\n'),crossed=sceneParts(joined).some(part=>rangeEndDate(part,dateCalibration.actualDate)!==dateCalibration.actualDate);
        if(openingProgressIn(joined)||openingSceneChanged(opening.mes,joined)||crossed)return dateCalibration;
        if(actualDate===dateCalibration.actualDate)return dateCalibration;
        return {temporaryDate:dateCalibration.temporaryDate,actualDate,index:i,kind:'opening-memory-correction'};
    }
    return dateCalibration;
}
export function deriveTimeline(messages, calibration = null, anchorSource = 'manual', manualLock = null, anchorValidated = false, memoryScene = null, names = {}, messageDates = null, options = {}) {
    let state={date:null,fiction:null,label:null}, year=null, storyTime=null, source='none', anchorEra=null, lastStoryTimeAdvance=-1, dateCalibration=null; const events=[];
    const anchored = calibration && Number.isInteger(calibration.index) && calibration.index>=0 && calibration.index<=messages.length && validDate(calibration.date) && (anchorValidated || calibration.prefix === messagesHash(messages.slice(0, calibration.index)));
    const locked=manualLock && Number.isInteger(manualLock.index) && manualLock.index>=0;
    const lockAt=locked ? Math.min(manualLock.index,messages.length) : null;
    const lockDate=locked && validDate(manualLock.date) ? manualLock.date : null;
    const fill=options?.autoFill===true && !locked && !anchored ? {seed:typeof options.seed==='string'?options.seed:''} : null;
    const messageDateEstimated=messageDates ? Array(messages.length).fill(false) : null;
    const messageDateEra=messageDates ? Array(messages.length).fill(null) : null;
    let filledStart=false;
    const setAnchor=(newDate,newSource)=>{
        anchorEra=newSource==='manual' && newDate && state.fiction && +newDate.slice(0,4)===state.fiction.y && sameSeason(newDate,state.fiction.season) ? state.fiction.era : null;
        if(state.date!==newDate || state.fiction) storyTime=null;
        state={date:newDate,fiction:null,label:null}; source=newDate ? newSource : 'none';
    };
    const noteCalibration=(before,after,index,kind)=>{
        if(dateCalibration||!fill||!before?.estimated||!validDate(before.date)||!validDate(after?.date)||after.estimated||before.date===after.date)return;
        dateCalibration={temporaryDate:before.date,actualDate:after.date,index,kind};
    };
    for (let i=0;i<messages.length;i++) {
        const afterLock=locked && i>=lockAt;
        if (afterLock && i===lockAt) setAnchor(lockDate,'manual');
        else if (!afterLock && anchored && i===calibration.index) setAnchor(calibration.date,anchorSource);
        const m=messages[i]; if (!m || m.is_system || m.extra?.bbs_omit || typeof m.mes !== 'string') continue;
        const visible=hasVisibleStoryText(m.mes),parts=sceneParts(m.mes);
        if(fill&&!filledStart&&visible){
            filledStart=true;
            if(!state.date&&!parts.some(hasExplicitDatePart)){
                const clueItems=[];
                for(const sentence of sceneText(m.mes).split(/[。！？!?\n；;]+/))
                    for(const part of partsOfClean(sentence))clueItems.push({part,context:sentence});
                const seeded=inferredStartState(clueParts(clueItems),fill.seed);
                if(seeded){state=seeded;source='auto';}
            }
        }
        const startState=state;
        let bodyDate=false, bodyPreciseDate=false, bodyClock=false;
        const lockConflict=afterLock && parts.some(part=>{const fact=fictionalDate(part), explicit=parseOrdinaryDate(part,null,true);return !!fact || (!!explicit && explicit!==lockDate) || parseOrdinaryDate(part,lockDate,true)!==lockDate;});
        for(const part of parts) {
            const beforePart=state;
            let next=advanceScene(state,part); const clock=clockFromPart(part), fiction=fictionalDate(part);
            if(fill&&next.fiction&&next.explicit&&!next.date){
                const filledState=fillFictionState(state,part,next.fiction,fill.seed);
                if(filledState)next=filledState;
            }
            const ordinary=!fiction && parseOrdinaryDate(part,null,true);
            const relative=!fiction && parseOrdinaryDate(part,'2000-01-01',true)!=='2000-01-01';
            if(next.explicit || relative) bodyDate=true;
            if(fiction?.date || ordinary || relative)bodyPreciseDate=true;
            // Record explicit scene transitions once in the timeline pass; an
            // undated pregnancy fact from an earlier floor is no longer today's age.
            if(relative || eraTransition(state,fiction))lastStoryTimeAdvance=i;
            if(clock) bodyClock=true;
            if (!afterLock) {
                noteCalibration(beforePart,next,i,'body');
                if((next.date!==state.date || (next.explicit && next.fiction?.era!==state.fiction?.era)) && !next.enrich) storyTime=null;
                state=next;
                if(next.explicit||next.estimated) source='auto';
                if(clock) storyTime=clock;
            } else if(!lockConflict && clock && (!next.explicit || (!next.fiction && next.date===lockDate)) && next.date===lockDate) storyTime=clock;
        }
        const endState=afterLock ? null : crossDayEndState(m.mes,startState);
        if(endState) {if(state.date!==endState.date && !bodyClock)storyTime=null;state=endState;source='auto';bodyDate=true;bodyPreciseDate=true;}
        const preferredClock=priorityClock(m.mes,state);
        if(preferredClock && !lockConflict) {storyTime=preferredClock;bodyClock=true;}
        const dateBeforeMemory=state.date;
        const currentMemory=memoryScene?.index===i ? memoryScene
            : memoryScene?.dateHistory?.index===i ? memoryScene.dateHistory
            : memoryScene?.dateOrigin?.index===i ? memoryScene.dateOrigin : null;
        if(currentMemory && typeof currentMemory.text==='string' && !m.is_user) {
            const memoryParts=sceneParts(currentMemory.text), memoryClock=memoryParts.map(clockFromPart).find(Boolean);
            let fact={date:null,fiction:null,label:null};
            for(const part of memoryParts) fact=advanceScene(fact,part);
            const hasMemoryDate=!!(fact.date || fact.fiction);
            const compatible=!hasMemoryDate || (fact.date && fact.date===state.date && (!fact.fiction || (state.fiction && fact.fiction.era===state.fiction.era))) || (!fact.date && fact.fiction && state.fiction && fact.fiction.era===state.fiction.era && fact.fiction.y===state.fiction.y && (!state.date || sameSeason(state.date,fact.fiction.season)));
            let rangeStart={date:null,fiction:null,label:null};
            if(typeof currentMemory.rangeStartDate==='string')for(const part of sceneParts(`日期：${currentMemory.rangeStartDate}`))rangeStart=advanceScene(rangeStart,part);
            const rangeBridge=!!(state.fiction && !bodyPreciseDate && fact.date && rangeStart.date && fact.date>rangeStart.date
                && +rangeStart.date.slice(0,4)===state.fiction.y && sameSeason(rangeStart.date,state.fiction.season)
                && (rangeStart.fiction ? rangeStart.fiction.era===state.fiction.era : rangeStart.ordinaryUnqualified===true)
                && (!fact.fiction || fact.fiction.era===state.fiction.era)
                && (currentMemory.rangeExplicitEnd===true || addDays(rangeStart.date,1)===fact.date));
            const enrich=rangeBridge || !!(state.fiction && !bodyPreciseDate && fact.date && +fact.date.slice(0,4)===state.fiction.y && sameSeason(fact.date,state.fiction.season)
                && (fact.fiction ? fact.fiction.era===state.fiction.era : fact.ordinaryUnqualified===true));
            if(!afterLock && ((!bodyDate && hasMemoryDate) || enrich)) {
                const beforeState=state,before=state.date,priorEra=state.fiction?.era;
                if(eraTransition(state,fact.fiction))lastStoryTimeAdvance=i;
                for(const part of memoryParts) state=advanceScene(state,part);
                if(rangeBridge && priorEra && !state.fiction && state.date===fact.date) {
                    const y=+state.date.slice(0,4),month=+state.date.slice(5,7),day=+state.date.slice(8,10);
                    state={...state,fiction:{era:priorEra,y,date:state.date,season:null},label:`${priorEra}${y}年${month}月${day}日`};
                }
                noteCalibration(beforeState,state,i,'memory');
                if(before!==state.date && !bodyClock) storyTime=null;
                source='auto';
            }
            if(memoryClock && !bodyClock && (!bodyDate || compatible || enrich) && (!afterLock || compatible)) storyTime=memoryClock;
        }
        if(messageDates){messageDates[i]=state.date;messageDateEstimated[i]=!!state.estimated;messageDateEra[i]=state.fiction?.era||null;}
        year=parseStoryYear(m.mes,year);
        // Dates supplied by local completion are not original evidence: never
        // turn them into anniversaries or birthday proof.
        if(state.estimated)continue;
        if (!state.date || state.date!==dateBeforeMemory || /回忆|回想|想起|曾经|当年|往事|remembered|recalled|flashback/i.test(m.mes)) continue;
        for (const [type,title,pattern] of eventPatterns) if(pattern.test(m.mes)) events.push({id:`auto-${type}-${fingerprint(m.send_date || `index:${i}`)}`,title,date:state.date,type,source:'auto'});
        const birthday=birthdayPerson(m.mes,m,names);
        if(birthday) events.push({id:`auto-birthday-${fingerprint(m.send_date || `index:${i}`)}`,title:`${birthday}的生日`,date:state.date,type:'birthday',source:'auto'});
    }
    if (locked && lockAt===messages.length) setAnchor(lockDate,'manual');
    else if (!locked && anchored && calibration.index===messages.length) setAnchor(calibration.date,anchorSource);
    const dateEstimated=!!state.estimated;
    const storyYear=state.fiction ? null : (dateEstimated&&!state.yearKnown ? null : (state.date?.slice(0,4) || year));
    const output={storyDate:state.date, storyYear, storyEraYear:state.fiction ? String(state.fiction.y).padStart(4,'0') : null, storyEraName:state.fiction?.era || anchorEra || null, storyEraSeason:state.fiction?.season || null, lastStoryTimeAdvance, storyTime, storyDateLabel:state.label, dateSource:state.date ? source : 'none', dateEstimated, dateYearKnown:!dateEstimated || !!state.yearKnown || !!state.fiction, events:[...new Map(events.map(e=>[e.id,e])).values()], ...(messageDates?{messageDateEstimated,messageDateEra}:{})};
    Object.defineProperty(output,'dateCalibration',{value:dateCalibration,enumerable:false});
    Object.defineProperty(output,'cycleDateCalibration',{value:openingMemoryCycleCalibration(messages,memoryScene,dateCalibration),enumerable:false});
    return output;
}

const SMART_DATE_BLOCKED=/(?:生日|纪念日|周年|出生|预产期|截止|到期|期限|回忆|回想|想起|曾经|当年|往事|计划|打算|将来|未来|预计|预期|梦里|梦中|梦境|梦见|梦到|做梦|示例|例如|假设|假如|如果)/i;
const SMART_RELATIVE_DATE=/(?:今天|今日|当日|当天|次日|翌日|第二天|the next day|the following day|[\d一二两三四五六七八九十半]+\s*(?:天|日|周|星期|个月|月)(?:后|过去了|过去)|\b\d+\s+(?:days?|weeks?|months?)\s+(?:later|passed)\b)/i;
/** Compact local evidence from the already-authorized round; never returns source prose. */
export function smartDateEvidence(messages) {
    const accepted=[];let kind='none',value=null;
    for(const message of Array.isArray(messages)?messages:[]) {
        if(!message || message.is_system || typeof message.mes!=='string')continue;
        for(const sentence of sceneText(message.mes).split(/[。！？!?\n；;]+/)) {
            if(!sentence.trim()||SMART_DATE_BLOCKED.test(sentence))continue;
            for(const part of sceneParts(sentence)) {
                const fiction=fictionalDate(part),ordinary=!fiction?parseOrdinaryDate(part,null,true):null;
                if(fiction?.date||ordinary){kind='exact';value=fiction?.date||ordinary;accepted.push(part);continue;}
                if(SMART_RELATIVE_DATE.test(part)){kind='relative';value=(part.match(SMART_RELATIVE_DATE)?.[0]||'relative').trim().slice(0,32);accepted.push(part);continue;}
                const month=monthClue(part);
                if(month){kind='month_day';value=`${String(month.month).padStart(2,'0')}${month.day?`-${String(month.day).padStart(2,'0')}`:''}`;accepted.push(part);continue;}
                const season=seasonWordFrom(part);
                if(season){kind='season';value=season.word.slice(0,8);accepted.push(part);}
            }
        }
    }
    const date=accepted.length?deriveTimeline([{mes:accepted.join('。'),is_user:false}]).storyDate:null;
    return {kind,value,date:validDate(date)?date:null};
}

/** Selected greeting reduced to bounded time fields only; never returns prose or inferred fill coordinates. */
export function openingTimeConstraint(message) {
    if(!message || message.is_user || message.is_system || typeof message.mes!=='string')return null;
    const items=[],parts=[];
    for(const sentence of sceneText(message.mes).split(/[。！？!?\n；;]+/)) {
        if(!sentence.trim()||SMART_DATE_BLOCKED.test(sentence))continue;
        for(const part of partsOfClean(sentence)){items.push({part,context:sentence});parts.push(part);}
    }
    for(const part of parts) {
        const fiction=fictionalDate(part);
        if(fiction?.date)return {kind:'exact',calendar:'fictional',era:fiction.era.slice(0,8),year:fiction.y,month:+fiction.date.slice(5,7),day:+fiction.date.slice(8,10)};
        const ordinary=!fiction?parseOrdinaryDate(part,null,true):null;
        if(ordinary)return {kind:'exact',calendar:'ordinary',date:ordinary};
    }
    const clues=clueParts(items);
    if(clues.era&&clues.eraYear)return {kind:'era',era:clues.era.slice(0,8),year:clues.eraYear,
        ...(clues.month?{month:clues.month}:{}),...(clues.day?{day:clues.day}:{}),...(clues.season?{season:clues.season}: {})};
    if(clues.gregorianYear)return {kind:'year',year:clues.gregorianYear,
        ...(clues.month?{month:clues.month}:{}),...(clues.day?{day:clues.day}:{}),...(clues.season?{season:clues.season}: {})};
    const evidence=smartDateEvidence([message]);
    if(evidence.kind==='month_day') {const [month,day]=String(evidence.value||'').split('-').map(Number);return {kind:'month_day',month,...(day?{day}:{})};}
    if(evidence.kind==='season')return {kind:'season',season:evidence.value};
    if(evidence.kind==='relative')return {kind:'relative',value:evidence.value};
    return null;
}

// Smart suggestions are accepted only when the current chat independently proves both owner and date.
export function hasBirthdayEvidence(messages,event,names={}) {
    if(event?.type!=='birthday' || typeof event.title!=='string' || !validDate(event.date)) return false;
    return deriveTimeline(messages,null,'manual',null,false,null,names).events.some(found=>found.type==='birthday' && found.title.replace(/的生日$/,'生日')===event.title.replace(/的生日$/,'生日') && found.date===event.date);
}

// A single forward pass preserves each visible message's own story day; future facts never backfill it.
export function deriveTimelineWithMessageDates(messages, calibration = null, anchorSource = 'manual', manualLock = null, anchorValidated = false, memoryScene = null, names = {}, options = {}) {
    const messageDates=Array(messages.length).fill(null);
    const result=deriveTimeline(messages,calibration,anchorSource,manualLock,anchorValidated,memoryScene,names,messageDates,options),output={...result,messageDates};
    Object.defineProperty(output,'dateCalibration',{value:result.dateCalibration,enumerable:false});
    Object.defineProperty(output,'cycleDateCalibration',{value:result.cycleDateCalibration,enumerable:false});
    return output;
}
