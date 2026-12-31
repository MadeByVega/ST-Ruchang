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
const ignored = /回忆|回想|想起|曾经|当年|那一年|往事|明年|明天|后天|未来|计划|打算|将来|预计|昨天|昨日|昨晚|昨夜|前天|上个月|上月|上周|上星期|去年|前年|下个月|下月|下周|下星期|remembered|recalled|flashback|years? ago|next year|last (?:month|week|year)|future|plan(?:ned)?/i;
const NON_CURRENT_CONTEXT_FIELD=/(^|[\n|｜])\s*(?:计划|安排|预定|预计|回忆|往事|过去|未来|plan|memory|flashback)\s*[|｜:：]\s*[^|｜\n。！？!?；;]*/gim;
const HIDDEN_SCENE_TAGS='think|thinking|analysis|draft|scratchpad|reasoning|GM笔记|GM暗线|GM调度|NEXT|CAL|character_card|character_description|world_info|lorebook|system|developer|examples?';
const HIDDEN_SCENE_ATTR=String.raw`(?:[^<>"']|"[^"]*"|'[^']*')*`;
const VISIBLE_SCENE_BOUNDARY=String.raw`<\s*(?:content|正文|story|status|state|scene|mise-en-scene|bbs_start|bbs_end|calendar|date-card|weather-card|状态栏|状态卡|场景卡|GM变量)(?=[\s>])`;
export function stripHiddenSceneBlocks(text) {
    let out=String(text||'');
    // Complete paired foundation blocks win over any nested tags/closers inside.
    out=out.replace(new RegExp(String.raw`<\s*foundation\b${HIDDEN_SCENE_ATTR}>[\s\S]*?<\s*\/\s*foundation\s*>`,'gi'),'\n');
    // An unclosed preparation block ends before the next formal visible section, e.g. <content>.
    out=out.replace(new RegExp(String.raw`<\s*foundation\b${HIDDEN_SCENE_ATTR}>[\s\S]*?(?=${VISIBLE_SCENE_BOUNDARY}|$)`,'gi'),'\n');
    // Existing private blocks keep their matching closer so inner tags cannot close them early.
    out=out.replace(new RegExp(String.raw`<(${HIDDEN_SCENE_TAGS})\b${HIDDEN_SCENE_ATTR}>[\s\S]*?<\s*\/\s*\1\s*>`,'gi'),'\n');
    return out;
}
// Dates that belong to something else (a birthday, a due date, the last or next time, a status
// field such as 经期｜4月10日) are not today's story date. 今天 / 今日 values stay for birthday events.
const NON_CURRENT_DATE_FIELD = /((?:^|[\n|｜，,；;\s])(?:[\u4e00-\u9fffA-Za-z·]{0,8}?的)?(?:生日|纪念日|周年纪念|忌日|预产期|截止(?:日期|时间)?|到期(?:日|时间)?|期限|出生(?:日期)?|上次[\u4e00-\u9fff]{0,6}|下次[\u4e00-\u9fff]{0,6}|经期|月经|生理期|约会|计划|预计|倒计时|deadline|birthday|anniversary)\s*(?:[:：|｜，,]|是|在|为|于|定在|改在|设在|定于|改到)|(?:出生于|生于|出生在))(?!\s*(?:正好|恰好|就是)?\s*(?:今天|今日))[^|｜\n，,。；;]*/gi;
// A document's date belongs to its contents, not to the scene that shows it.
// Only mask attributed values in the time-evidence view, not ordinary dialogue or all mentions of a diary/letter.
const OLD_TEXT_SOURCE=String.raw`(?:旧(?:信(?:件|纸)?|书信|家书|日记(?:本)?|手记)|(?:日记(?:本)?|手记)(?:里|中|上)?的?(?:旧页|旧的一页|泛黄的一页)|(?:泛黄|发黄|尘封|陈年|多年前)的?(?:信(?:件|纸)?|书信|家书|日记(?:本)?|手记)|引文|摘录|引用原文)`;
const OLD_TEXT_MENTION=new RegExp(OLD_TEXT_SOURCE);
const OLD_TEXT_HEAD=String.raw`${OLD_TEXT_SOURCE}(?:里|中|内|上|的|旧页|一页|封面|背面|末尾|信尾|页首|页眉|扉页){0,4}`;
const INLINE_SPACE=String.raw`[^\S\r\n]*`;
const ADJACENT_SOURCE=String.raw`${INLINE_SPACE}(?:[，,。；;]${INLINE_SPACE})?(?:\r?\n${INLINE_SPACE})?`;
const SOURCE_REFERENCE=String.raw`(?:(?:它|[这那](?:封信|一?页)|上面|(?:页|纸)面|信纸|信尾|页首|页眉|扉页)(?:的|上|里){0,2}${INLINE_SPACE})?`;
const SOURCE_DATE_FIELD=String.raw`(?:落款(?:日期|时间)?|署期|(?:页首|页眉|扉页)(?:日期)?)`;
const SOURCE_ATTRIBUTION=String.raw`(?:写着|记着|标着|印着|题着|写道|记载(?:着|为)?|标注(?:着|为)?|写的是|记的是|${SOURCE_DATE_FIELD}${INLINE_SPACE}(?:写着|是|为|在)?)`;
const INLINE_QUOTE=String.raw`(?:“[^“”]*”|「[^「」]*」|『[^『』]*』|‘[^‘’]*’|"[^"\r\n]*")`;
const SOURCE_QUOTE=String.raw`(?:${INLINE_QUOTE}|<blockquote\b[^>]*>[\s\S]*?<\/blockquote\s*>|>[^\r\n]*(?:\r?\n${INLINE_SPACE}>[^\r\n]*)*)`;
const SOURCE_VALUE=String.raw`(?:${SOURCE_QUOTE}|(?:(?!\.(?=\s|$)|(?:但(?:是)?|而|不过)${INLINE_SPACE}(?:现在|当前|此时|此刻|如今|今天|今日))[^，,。！？!?\r\n；;|｜<>【】\[\]”’」』）)])+)`;
const SOURCE_VALUE_GAP=String.raw`${INLINE_SPACE}(?:\r?\n(?!${INLINE_SPACE}(?:NOW|(?:当前|剧情)(?:日期|时间))\s*[:：|｜])${INLINE_SPACE})?`;
const SOURCE_WITH_VALUE=new RegExp(String.raw`(${OLD_TEXT_HEAD}${ADJACENT_SOURCE}${SOURCE_REFERENCE}${SOURCE_ATTRIBUTION}${INLINE_SPACE}[:：|｜]?`+
    String.raw`|${OLD_TEXT_HEAD}${INLINE_SPACE}(?:[，,]${INLINE_SPACE})?(?:(?:日期|时间)${INLINE_SPACE}(?:[:：|｜]|是|为)|[:：])`+
    String.raw`|[【\[]${INLINE_SPACE}${OLD_TEXT_HEAD}${INLINE_SPACE}[】\]])${SOURCE_VALUE_GAP}${SOURCE_VALUE}`,'gi');
// Without an attribution verb/field, don't absorb a new sentence of current dialogue.
const SOURCE_WITH_QUOTE=new RegExp(String.raw`(${OLD_TEXT_HEAD}${INLINE_SPACE}(?:[，,]${INLINE_SPACE})?)${SOURCE_QUOTE}`,'gi');
// An unmarked next sentence might be a real scene date. Only link a bare date heading directly after opening/reading the old text.
const BARE_DOCUMENT_DATE=String.raw`(?:\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|(?:(?:\d{4}|[零〇一二三四五六七八九]{4})年\s*)?[\d一二两三四五六七八九十]{1,3}月\s*[\d一二两三四五六七八九十]{1,3}[日号])(?:${INLINE_SPACE}\d{1,2}:\d{2})?`;
const SOURCE_WITH_DATE_HEADING=new RegExp(String.raw`((?:翻开|翻到|打开|展开|摊开|重读)[^，,。！？!?\r\n；;|｜<>]{0,10}?${OLD_TEXT_HEAD}${ADJACENT_SOURCE})${BARE_DOCUMENT_DATE}(?=${INLINE_SPACE}(?:[。！？!?；;\r\n]|$))`,'gi');
const VALUE_WITH_SOURCE=new RegExp(String.raw`(?:${INLINE_QUOTE}|${BARE_DOCUMENT_DATE})${INLINE_SPACE}(?:[，,]${INLINE_SPACE})?(?:是|为|出自|摘自|引自|来自)${INLINE_SPACE}(?:[这那](?:封|页|本|段|篇))?${OLD_TEXT_HEAD}(?:${SOURCE_DATE_FIELD}|日期)?`,'gi');
// A clearly marked dream can span comma-separated clauses, but not a new sentence or a return to waking narration.
const FROM_DREAM=/(?:从|自)(?:那场|这场|那个|这个)?梦(?:境)?[中里]?(?=(?:猛地|突然|忽然|终于)?(?:醒来|醒过来|醒了|惊醒|苏醒))/g;
const WAKING_TRANSITION=String.raw`(?:[，,]|但(?:是)?|而|直到)\s*(?:(?:我|他|她)(?:们)?\s*)?(?:(?:才|突然|忽然|终于|猛地)\s*)?(?:醒来|醒过来|醒了|梦醒|惊醒|回到现实|现实[中里])`;
const DREAM_DATE_SPAN=new RegExp(String.raw`(?:梦里|梦中(?!情人)|梦境[里中:：]|梦见|梦到|做梦(?:的时候|时))(?:(?!${WAKING_TRANSITION}|\.(?=\s|$))[^。！？!?\r\n；;<>])*`,'g');
function withoutNonCurrentDateSources(text) {
    if(OLD_TEXT_MENTION.test(text))text=text.replace(SOURCE_WITH_VALUE,'$1 ').replace(SOURCE_WITH_QUOTE,'$1 ')
        .replace(SOURCE_WITH_DATE_HEADING,'$1 ').replace(VALUE_WITH_SOURCE,' ');
    // 否定的日期不参与时间线；同一句随后给出的更正仍可识别。
    text=text.replace(/(?:不是|并非|不在|而非)\s*(?:公元)?(?:\d{4}[-/.年]\s*)?\d{1,2}[-/.月]\s*\d{1,2}(?:日|号)?(?!\d)/g,' ');
    return text.includes('梦')?text.replace(FROM_DREAM,'').replace(DREAM_DATE_SPAN,' '):text;
}
// Ignore examples and explicitly non-current planning sections before reading scene facts.
function sceneText(text, datesOnly=false) {
    const raw=stripHiddenSceneBlocks(text);
    let eraHint=null;
    if(/<GM变量(?:\s[^>]*)?>/i.test(raw)) {
        const visible=raw.replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
            .replace(/<(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|examples?)(?:\s[^>]*)?>[\s\S]*?<\/(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|examples?)>/gi,'\n');
        const hints=new Map();
        for(const part of withoutNonCurrentDateSources(visible).split(/[。！？!?\n；;，,|｜]/)) {
            if(ignored.test(part))continue;
            const fact=fictionalDate(part);if(fact)hints.set(JSON.stringify([fact.era,fact.y]),fact);
        }
        eraHint=hints.size===1 ? [...hints.values()][0] : null;
    }
    const gmBoundary=datesOnly?'\n\n':'\n'; // Extracted GM facts are not an adjacent document field.
    const cleaned=raw.replace(/<!--[\s\S]*?-->/g,'\n')
        .replace(/<(GM变量)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi,(_,tag,body)=>`${gmBoundary}${gmWorldFacts(body,eraHint)}${gmBoundary}`)
        .replace(/<GM(?:笔记|暗线|调度)(?:\s[^>]*)?>[\s\S]*?<\/GM(?:笔记|暗线|调度)>/gi,'\n')
        .replace(/(\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}(?:st|nd|rd|th)?),\s*(?=\d{4}\b)/gi,'$1 ')
        .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
        .replace(/`[^`\n]*`/g,'');
    return (datesOnly?withoutNonCurrentDateSources(cleaned):cleaned)
        .replace(/<bbs_(?:start|end)\b[^>]*>/gi,'\n日期：').replace(/<\/bbs_(?:start|end)\s*>/gi,'\n')
        .replace(/<(?:NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:NEXT|CAL)>/gi,'\n')
        .split('\n').filter(line=>!/^\s*(?:NEXT|CAL|GM笔记|GM暗线|GM调度|暗线)\s*[|｜:：]/i.test(line)).join('\n')
        .replace(NON_CURRENT_CONTEXT_FIELD,'$1')
        .replace(NON_CURRENT_DATE_FIELD,'$1');
}
function partsOfClean(text) { return text.split(/[。！？!?\n；;，,|｜]|\.(?=\s|$)/).filter(part=>!ignored.test(part)); }
function sceneDateText(text) { return sceneText(text,true); }
function sceneParts(text) { return partsOfClean(sceneDateText(text)); }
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
    const raw=withoutNonCurrentDateSources(String(text || '').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,''));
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
    const raw=withoutNonCurrentDateSources(String(text || '').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,''));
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
    for (const clause of sceneDateText(text).split(/[。！？!?\n；;，,]/)) {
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
        m = part.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/i);
        if(m){current=dateOf(+m[3],months.indexOf(m[2].toLowerCase())+1,+m[1])||current;continue;}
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
const NARRATIVE_RELATIVE_DATE=/(?:次日|翌日|第二天|the next day|the following day|[\d一二两三四五六七八九十半]+\s*(?:天|日|周|星期|个月|月)(?:后|过去了|过去)|\b\d+\s+(?:days?|weeks?|months?)\s+(?:later|passed)\b)/i;
const MEDIA_TAG='(?:[a-z0-9_-]*(?:img|image|pic|photo|audio|video|media|picture|figure|gallery|attachment|asset|mp3|music)[a-z0-9_-]*|图片|音频|视频|媒体)';
function stripLeadingMediaBlocks(text) {
    let rest=stripHiddenSceneBlocks(text),changed=true;
    while(changed) {
        changed=false;rest=rest.replace(/^\s+/, '');
        const patterns=[
            new RegExp('^`<('+MEDIA_TAG+')(?=[\\s>])[^>]*>[^`]*?<\\/\\1\\s*>`','i'),
            new RegExp(`^<(${MEDIA_TAG})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`,'i'),new RegExp(`^<${MEDIA_TAG}\\b[^>]*\\/?\\s*>`,'i'),
            new RegExp(`^\\[(${MEDIA_TAG})[^\\]]*\\][\\s\\S]*?\\[\\/\\1\\]`,'i'),new RegExp(`^\\[(?:${MEDIA_TAG})(?:[:：][^\\]]*)?\\]`,'i'),
            /^!\[[^\]]*\]\([^\n)]*\)/, /^<!--[\s\S]*?-->/,
        ];
        for(const pattern of patterns){const match=rest.match(pattern);if(match&&!/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\d{4}年\d{1,2}月\d{1,2}[日号]?/.test(match[0])){rest=rest.slice(match[0].length);changed=true;break;}}
    }
    return rest;
}
function leadingDatedStatus(text) {
    const rest=stripLeadingMediaBlocks(text),match=rest.match(/^\s*[\[【]\s*(?:(\d{4})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{1,2})|(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})[日号]?)\s*[|｜]\s*([01]?\d|2[0-3]):([0-5]\d)\s*[|｜]/);
    if(!match)return null;const date=dateOf(+(match[1]||match[4]),+(match[2]||match[5]),+(match[3]||match[6]));
    return date?{date,time:`${match[7].padStart(2,'0')}:${match[8]}`} : null;
}
function anchoredNarrativeRelative(part,anchor) {return !!anchor&&!hasExplicitDatePart(part)&&NARRATIVE_RELATIVE_DATE.test(part);}
// Era coordinates use ordinary month lengths for arithmetic, not historical conversion.
function fictionalEraEvidence(era,explicitLabel,raw,strongCoordinate=false) {
    return explicitLabel || strongCoordinate || /(?:历|紀|纪|元)$/.test(String(era||''))
        || /(?:故事发生在|剧情发生在|故事背景|剧情背景|背景年份|当前纪年|纪年|年号)\s*[:：为在]?/i.test(raw);
}
function fictionalDate(part) {
    part=part.normalize('NFKC');
    const explicitLabel=/^\s*(?:日期|时间|纪年|年号)\s*[:：]/.test(part);
    const cleaned=part.replace(/<[^>]*>/g,' ').replace(/(?:故事发生在|剧情发生在|故事背景|剧情背景|背景年份|现在|目前|当前|当下|今天|今日|公元|公历|阳历|日期|时间|年份|是|为|在)\s*[:：]?\s*/g,' ');
    let m=cleaned.match(/((?![零〇一二两三四五六七八九十百元])[\u4e00-\u9fff]{2,8}?)\s*([\d]{1,4})\s*[-/]\s*(\d{1,2})\s*[-/]\s*(\d{1,2})/);
    if(m) {
        const era=m[1], y=+m[2], date=y>0 ? dateOf(y,+m[3],+m[4]) : null;
        if(/认识|相识|一起|相处|结婚|恋爱|交往|年龄|出生|已经|过去|经历|活了|两人|我们|他们|她们|年纪/.test(era) || !fictionalEraEvidence(era,explicitLabel,part)) return null;
        return date ? {era,y,date,label:`${era}${y}年${+m[3]}月${+m[4]}日`,season:null} : null;
    }
    m=cleaned.match(/((?![零〇一二两三四五六七八九十百元])[\u4e00-\u9fff]{2,8}?)\s*([\d零〇一二两三四五六七八九十百元]{1,8})年(?:\s*[·・]?\s*(?:(正|腊|冬|[\d一二两三四五六七八九十]{1,3})月\s*(初?[\d一二两三四五六七八九十]{1,3})(?:日|号)?|(?:初|仲|暮|孟|季)?[春夏秋冬]))?/);
    if(!m) return null;
    const era=m[1], y=num(m[2]);
    if(!y || y>9999 || /认识|相识|一起|相处|结婚|恋爱|交往|年龄|出生|已经|过去|经历|活了|两人|我们|他们|她们|年纪/.test(era)) return null;
    const month=m[3] ? ({正:1,冬:11,腊:12}[m[3]] || num(m[3])) : 0;
    const day=m[4] ? num(m[4].replace(/^初/,'')) : 0;
    const date=month && day ? dateOf(y,month,day) : null;
    const strongCoordinate=!!date&&(/^(?:正|冬|腊)$/.test(m[3]||'')||/^初/.test(m[4]||''));
    if(!fictionalEraEvidence(era,explicitLabel,part,strongCoordinate))return null;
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
const HOLIDAY_NON_CURRENT=/(?:回忆|回想|想起|曾经|当年|往事|计划|打算|安排|预告|将来|未来|预计|预期|明年|去年|电话|新闻|报道|梦里|梦中|梦见|示例|假设|如果|remembered|recalled|flashback|plan(?:ned)?|next year|last year|future)/i;
const HOLIDAY_CURRENT_MARKER=/(?:今天|今日|现在|当前|当下|现时|时值|正值|已是|正是|到了|当天|当晚|这天|日期|时间|NOW|\bon\b)/i;
const HOLIDAY_GIFT_OR_GREETING=/(?:礼物|礼盒|贺卡|祝语|祝福|快乐|问候|gift|card|greeting|wishes?|merry)/i;
const HOLIDAY_VARIANT=/(?:白色|黑色|橙色|黄色|绿色|银色|玫瑰|亲吻|拥抱|日记|电影|音乐|七夕|网络|中国)\s*情人节|Chinese\s+Valentine(?:'s|’s)?\s+Day/i;
const FIXED_HOLIDAYS=[
    {re:/平安夜/,month:12,day:24},{re:/圣诞夜|圣诞节/,month:12,day:25},{re:/元旦/,month:1,day:1},{re:/情人节/,month:2,day:14},
    {re:/\bChristmas\s+Eve\b/i,month:12,day:24},{re:/\bChristmas(?:\s+Day|\s+night)?\b/i,month:12,day:25},
    {re:/\bNew\s+Year(?:'s|’s)?\s+Day\b/i,month:1,day:1},{re:/\bValentine(?:'s|’s)?\s+Day\b/i,month:2,day:14},
];
function fixedHolidayClue(part) {
    const text=String(part||'').normalize('NFKC');
    if(HOLIDAY_NON_CURRENT.test(text)||HOLIDAY_VARIANT.test(text)||/(?:农历|阴历|旧历)/.test(text))return null;
    for(const holiday of FIXED_HOLIDAYS) {
        const match=text.match(holiday.re);if(!match)continue;
        const around=text.slice(Math.max(0,match.index-8),match.index+match[0].length+8);
        if(/(?:前夕|前一天|前一晚|之后|以后|过后|翌日|次日)|(?:before|after|tomorrow|yesterday)/i.test(around))continue;
        if(HOLIDAY_GIFT_OR_GREETING.test(text)&&!HOLIDAY_CURRENT_MARKER.test(text))continue;
        return {month:holiday.month,day:holiday.day};
    }
    return null;
}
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
const DATE_CONTEXT_REJECT=/(?:出生|生于|诞生|去世|逝世|卒于|故于|年龄|年纪|周岁|岁|毕业|入学|入职|退休|结婚|离婚|相识|认识|相处|交往|恋爱|周年|在一起|过去|经历|求学|就读|任职|生涯|活了|漫长|这些年|多年|那一年|小时候|童年|年轻时|上学|大学|回忆|回想|想起|曾经|当年|往事|计划|打算|将来|未来|预计|预期|明年|明天|后天|电话|新闻|报道)/;
function currentHolidayKeys(text) {
    const found=new Set();
    for(const sentence of sceneDateText(text).split(/[。！？!?\n；;]+/)) {
        const rejected=DATE_CONTEXT_REJECT.test(sentence)||HOLIDAY_NON_CURRENT.test(sentence);
        for(const part of partsOfClean(sentence)){const holiday=fixedHolidayClue(part);if(holiday&&(!rejected||HOLIDAY_CURRENT_MARKER.test(part)))found.add(`${holiday.month}-${holiday.day}`);}
    }
    return found;
}
function fictionalYearClue(part){
    const raw=String(part||'').normalize('NFKC');
    const m=raw.match(/((?![零〇一二两三四五六七八九十百元])[\u4e00-\u9fff]{2,8}?)\s*([\d零〇一二三四五六七八九十百元]{1,8})年(?:\s*[·・]?\s*(?:(正|腊|冬|[\d一二两三四五六七八九十]{1,3})月|(初|仲|暮|孟|季)?([春夏秋冬])))?/);
    if(!m)return null;
    const era=m[1],y=num(m[2]),prefix=m[0].slice(0,m[0].indexOf(m[2])),after=raw.slice(m.index+m[0].length),explicit=/^\s*(?:日期|时间|纪年|年号|当前纪年|背景年份)\s*[:：]/.test(raw);
    const duration=/(?:^|[，,。；;\s])已经\s*$|(?:已经|已)[^，,。；;]{1,8}$|(?:了|持续|延续|历时|经过|长达|足足|整整|耗时|用时|累计|共计)\s*$/.test(prefix)
        || /^\s*(?:之久|有余|左右|以上|以下|来|以来)(?:$|[，,。；;])/i.test(after);
    if(!y||y>9999||duration||DATE_CONTEXT_REJECT.test(raw)||DATE_CONTEXT_REJECT.test(era)||!fictionalEraEvidence(era,explicit,raw))return null;
    const month=m[3]?({正:1,冬:11,腊:12}[m[3]]||num(m[3])):0;
    return {era,y,yearText:`${era}${m[2]}年`,month:month>=1&&month<=12?month:0,season:m[4]||null,seasonWord:m[4]?m[4]+m[5]:null};
}
function clueParts(items){
    let era=null,eraYear=null,eraYearText=null,season=null,seasonWord='',month=0,day=0,gregorianYear=null;
    for(const item of items){
        const part=typeof item==='string'?item:item.part;
        const context=typeof item==='string'?part:(item.context??part);
        if(hasExplicitDatePart(part))continue;
        const normalized=part.normalize('NFKC'),holiday=fixedHolidayClue(part),contextRejected=DATE_CONTEXT_REJECT.test(context)||DATE_CONTEXT_REJECT.test(normalized);
        if(!month&&holiday&&(!contextRejected||HOLIDAY_CURRENT_MARKER.test(part))){month=holiday.month;day=holiday.day;}
        if(contextRejected)continue;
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
    const precision=dayKnown?'exact':clues.month?'month':clues.season?'season':'unknown';
    const state={date,fiction:era?{era,y:eraYear,date:null,season:clues.season||null,yearText:clues.eraYearText||null,yearOf:eraYear}:null,label:null,estimated:true,
        yearKnown:yearKnown||!!era,season:clues.season||null,seasonWord:clues.seasonWord||'',dayKnown,precision};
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
    const precision=dayKnown?'exact':mc?.month?'month':fiction.season?'season':'unknown';
    const state={date,fiction:{era:fiction.era,y,date:null,season:fiction.season||null,yearText:yearTextOf(fiction.label),yearOf:y},label:null,estimated:true,yearKnown:true,
        season:fiction.season||null,seasonWord:sw,dayKnown,precision};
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
function advanceScene(state,part,allowHoliday=true) {
    const fiction=fictionalDate(part);
    if(fiction) {
        const same=state.fiction && state.fiction.era===fiction.era && state.fiction.y===fiction.y;
        if(fiction.date) {
            const endDate=rangeEndDate(part,fiction.date);
            const finalFiction=endDate===fiction.date ? fiction : {...fiction,date:endDate,y:+endDate.slice(0,4),season:null};
            const label=endDate===fiction.date ? fiction.label : `${fiction.era}${+endDate.slice(0,4)}年${+endDate.slice(5,7)}月${+endDate.slice(8,10)}日`;
            const enrich=same && !state.date && (!state.fiction.season || sameSeason(fiction.date,state.fiction.season));
            return {date:endDate,fiction:finalFiction,label,explicit:true,enrich,precision:'exact'};
        }
        if(same && state.date && sameSeason(state.date,fiction.season)) return {...state,explicit:true,enrich:true};
        // An unqualified numeric date can describe the same era coordinate, but
        // explicitly Gregorian dates and mismatched years/seasons cannot.
        if(!state.fiction && state.ordinaryUnqualified && state.date && +state.date.slice(0,4)===fiction.y && sameSeason(state.date,fiction.season)) {
            const month=+state.date.slice(5,7),day=+state.date.slice(8,10);
            return {date:state.date,fiction,label:`${fiction.era}${fiction.y}年${month}月${day}日`,explicit:true,enrich:true};
        }
        return {date:null,fiction,label:fiction.label,explicit:true,enrich:!!same && !state.date,precision:fiction.season?'season':'unknown'};
    }
    const startExplicit=parseOrdinaryDate(part,null,true), explicit=startExplicit ? rangeEndDate(part,startExplicit) : null, next=parseOrdinaryDate(part,state.date,true);
    if(explicit) {
        const unqualified=!/(?:公元|公历|阳历)/.test(part);
        if(unqualified && state.fiction && +startExplicit.slice(0,4)===state.fiction.y && sameSeason(startExplicit,state.fiction.season)) {
            const year=+explicit.slice(0,4),month=+explicit.slice(5,7),day=+explicit.slice(8,10);
            return {date:explicit,fiction:{...state.fiction,y:year,date:explicit,season:null},label:`${state.fiction.era}${year}年${month}月${day}日`,explicit:true,enrich:true,precision:'exact'};
        }
        return {date:explicit,fiction:null,label:null,explicit:true,enrich:false,ordinaryUnqualified:unqualified,precision:'exact'};
    }
    const holiday=allowHoliday&&!state.fiction?fixedHolidayClue(part):null;
    if(holiday&&validDate(state.date)) {
        const date=dateOf(+state.date.slice(0,4),holiday.month,holiday.day);
        if(date){const estimated=!!state.estimated,label=estimated?estimatedLabel({...state,dayKnown:true},date):null;return {...state,date,label,dayKnown:true,precision:'exact',explicit:true,enrich:false};}
    }
    if(next!==state.date && state.fiction && next) {
        const y=+next.slice(0,4), month=+next.slice(5,7), day=+next.slice(8,10);
        const estimated=!!state.estimated;
        const season=estimated&&state.fiction.season&&sameSeason(next,state.fiction.season)?state.fiction.season:null;
        const fiction={...state.fiction,y,season};
        const label=estimated?estimatedLabel({...state,fiction},next):`${state.fiction.era}${y}年${month}月${day}日`;
        return {...state,date:next,fiction,label,precision:monthClue(part)?.day?'exact':state.precision,explicit:false,enrich:false};
    }
    if(next!==state.date&&state.estimated)return {...state,date:next,precision:monthClue(part)?.day?'exact':state.precision,explicit:false,enrich:false,label:estimatedLabel(state,next)};
    return {...state,date:next,explicit:false,enrich:false};
}
export function parseDate(text, base = null) {
    const initial={date:base,fiction:null,label:null,precision:validDate(base)?'exact':'unknown'},parts=sceneParts(text),hasFullDate=parts.some(hasExplicitDatePart),holidayKeys=currentHolidayKeys(text),leadingAnchor=leadingDatedStatus(text);let state=initial;
    for(const part of parts) {if(anchoredNarrativeRelative(part,leadingAnchor))continue;const holiday=fixedHolidayClue(part),allowHoliday=!hasFullDate&&(!holiday||holidayKeys.has(`${holiday.month}-${holiday.day}`));state=advanceScene(state,part,allowHoliday);}
    return (crossDayEndState(text,initial) || state).date;
}
// Baibai Book memory tags: <bbs_end> is the authoritative end-of-message anchor.
const BBS_END_PATTERN=/<bbs_end\b[^>]*>([\s\S]*?)<\/bbs_end\s*>/gi;
const BBS_CN_NUM='[零〇一二两三四五六七八九十百元]';
const BBS_NUMERIC_DATE=String.raw`(?:\d{3,4})\s*[/\-.]\s*\d{1,2}\s*[/\-.]\s*\d{1,2}|\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*[日号]?`;
const BBS_CN_YEAR_DATE=String.raw`[零〇一二三四五六七八九]{4}\s*年\s*(?:[正腊冬]|\d{1,2}|[一二两三四五六七八九十]{1,3})\s*月\s*(?:初?[一二两三四五六七八九十]{1,3}|\d{1,2})\s*[日号]?`;
const BBS_ERA_DATE=String.raw`[\u4e00-\u9fff]{2,8}\s*(?:\d{1,4}|${BBS_CN_NUM}{1,8})\s*年\s*(?:[正腊冬]|\d{1,2}|[一二两三四五六七八九十]{1,3})\s*月\s*(?:初?[一二两三四五六七八九十]{1,3}|\d{1,2})\s*[日号]?`;
const BBS_DATE_TOKEN=`(?:${BBS_NUMERIC_DATE}|${BBS_CN_YEAR_DATE}|${BBS_ERA_DATE})`;
const BBS_CLOCK_TOKEN=String.raw`(?:(?:[01]?\d|2[0-3]):[0-5]\d|[子丑寅卯辰巳午未申酉戌亥]时(?:[初一二三四]刻|半)?)`;
const BBS_FULL_VALUE=new RegExp(`^(${BBS_DATE_TOKEN})(?:[\\s·,，]+(${BBS_CLOCK_TOKEN}))?$`);
function bbsNumericDate(text) {
    let m=text.match(/^(\d{3,4})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})$/);
    if(!m)m=text.match(/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?$/);
    if(!m)return null;
    const date=`${String(+m[1]).padStart(4,'0')}-${String(+m[2]).padStart(2,'0')}-${String(+m[3]).padStart(2,'0')}`;
    return validDate(date)?date:null;
}
/**
 * Pure full-string parser for the last paired <bbs_end> tag in a character message.
 * Player messages, omitted side stories and ordinary system messages never supply an anchor.
 */
export function bbsEndTimeAnchor(message) {
    if(!message||typeof message.mes!=='string'||message.deleted||message.extra?.bbs_omit)return null;
    if(message.is_user)return null;
    if(message.is_system&&message.extra?.bbs_hidden!==true)return null;
    let last=null;
    for(const match of message.mes.matchAll(BBS_END_PATTERN))last=match;
    if(!last)return null;
    const inner=String(last[1]||'').normalize('NFKC').trim();
    if(!inner)return null;
    const parsed=inner.match(BBS_FULL_VALUE);
    if(!parsed)return null;
    const datePart=parsed[1],clockPart=parsed[2]||null;
    let date=bbsNumericDate(datePart);
    if(!date&&/^[\u4e00-\u9fff]/.test(datePart))date=parseDate(datePart);
    if(!validDate(date))return null;
    let time=null;
    if(clockPart){
        const hm=clockPart.match(/^(\d{1,2}):(\d{2})$/);
        time=hm?`${hm[1].padStart(2,'0')}:${hm[2]}`:clockPart;
    }
    return {date,time};
}
function feedHash(h,text) {
    for(const c of text)h=Math.imul(h^c.charCodeAt(0),16777619);
    return h;
}
export function fingerprint(text) { return (feedHash(2166136261,String(text))>>>0).toString(36); }
export function messagesHash(messages) { return fingerprint(JSON.stringify(messages.map(m=>[m.mes,m.is_system,m.send_date]))); }
// 仍逐楼核对原始字段和前文。前文或本楼变化才重新序列化；切卡后不强留聊天对象。
// 普通存档与识别期间的旧楼折叠检查使用不同的中间值，互不替换。
const prefixSteps=new WeakMap(), foldedSteps=new WeakMap();
const scalar=value=>value==null||['string','number','boolean'].includes(typeof value);
export function messagesHashPrefixes(messages, indices, foldBefore = 0) {
    const wanted=new Set(indices.filter(i=>Number.isInteger(i)&&i>=0&&i<=messages.length)), result=new Map();
    const steps=foldBefore>0?foldedSteps:prefixSteps;
    let h=2166136261;
    const feed=text=>{h=feedHash(h,text);};
    const record=i=>{if(wanted.has(i)){const end=Math.imul(h^']'.charCodeAt(0),16777619);result.set(i,(end>>>0).toString(36));}};
    feed('[');record(0);
    for(let i=0;i<messages.length;i++){
        if(i)feed(',');
        const m=messages[i],body=m.mes,date=m.send_date,flag=m.is_system;
        const system=i<foldBefore&&(!flag||m.extra?.bbs_hidden===true)?false:flag;
        const hit=steps.get(m);
        if(hit&&hit.before===h&&hit.body===body&&hit.system===system&&hit.date===date){
            h=hit.after;
        } else {
            const before=h;
            feed(JSON.stringify([body,system,date]));
            if(typeof m==='object'&&typeof body==='string'&&scalar(date)&&scalar(system))steps.set(m,{before,after:h,body,system,date});
        }
        record(i+1);
    }
    return result;
}

// 老存档没有折叠无关标识。按当前连续折叠窗口回放本轮和下一轮边界，必须精确重现旧前缀。
// 复用刚刚计算的原始前缀，只重新读窗口内的几楼；不改楼层、时间或存档。
export function legacyFoldMatches(messages,index,prefix,foldEnd) {
    if(foldEnd<=0||foldEnd>=messages.length||index<1||index>messages.length)return false;
    const last=messages.length-(messages.at(-1)?.is_user?1:0);
    const start=Math.max(0,index-(last-foldEnd));
    const next=index+(messages[index]?.is_user?2:1);
    for(const from of new Set([start,Math.max(0,next-(last-foldEnd))])){
        if(from>=foldEnd||from>=index)continue;
        const step=prefixSteps.get(messages[from]);
        if(!step)continue;
        for(const roleFlag of [undefined,false]){
            let h=step.before;
            for(let i=from;i<index;i++){
                const m=messages[i];
                const system=i<foldEnd?(m.is_user?false:roleFlag):m.is_system;
                if(i!==from)h=feedHash(h,',');
                h=feedHash(h,JSON.stringify([m.mes,system,m.send_date]));
            }
            if((feedHash(h,']')>>>0).toString(36)===prefix)return true;
        }
    }
    return false;
}
const eventPatterns = [ ['first_meet','初见',/初次见面|第一次见面|初遇|first met|met for the first time/i], ['first_date','第一次约会',/第一次约会|首次约会|first date/i], ['relationship','开始交往',/开始交往|正式(?:开始)?交往|确定关系|成为恋人|became a couple|started dating/i] ];
const EVENT_YEARS_AGO=/(?:(?:\d+|[零〇一二两三四五六七八九十百千万半几数]+|很多|许多|好)\s*年\s*(?:前|以前|之前)|(?:多年|数年|许多年|很多年|许久)\s*(?:前|以前|之前)|很久(?:以前|之前))/;
const EVENT_RELATION_STATE=/(?:在一起|相识|认识|相恋|恋爱|交往|约会|结婚|夫妻|情侣|恋人)/;
const EVENT_RELATION_YEARS=/(?:\d+|[零〇一二两三四五六七八九十百千万]+|很多|许多|好几|数|几)\s*年/;
const EVENT_PRESENT=/(?:今天|今日|现在|此刻|如今|本日|今晚|当前|眼下)/;
const EVENT_DONE=/(?:终于|总算|迎来了|等来了?|等到了)/;
const EVENT_PAST_TIME=/(?:昨晚|昨夜|昨天|昨日|前天|上个月|上月|上周|上星期|去年|前年|那天|那日|那次|当时|那时|那时候|当初|曾经|从前|以前|往年|小时候|年轻时)/;
const EVENT_FUTURE_PLAN=/(?:明天|明日|后天|明年|下次|下个月|下月|下周|下星期|未来|将来|以后|准备|打算|计划|想要|希望|期待(?!已久|许久|多时)|盼望(?!已久|许久)|盼着|约好|约定|约了|说好|邀请|请客|要不要|改天|找个时间|商量)/;
const EVENT_SOURCE_ONLY=/(?:取自|来自|取名|命名|得名|源于|根据|为了纪念|纪念的是|叫做|名为)/;
const EVENT_BACKGROUND_TIME=/(?:初次见面|第一次见面|首次见面|初见|初次相识|第一次约会|初次约会|首次约会|第一次相遇|首次相遇)[^，,。！？!?；;]{0,4}(?:时(?:候)?|那天|当时|那时|之前)/;
// Current events must not be recreated from an already-past background or a future plan.
// Decide the event's own clause first; inherit a preceding time/context state until a
// current anchor in the event clause updates it. Clause-internal past/future/planning
// still blocks even when a present word appears elsewhere in the same clause.
export function historicalEventTime(sentence,clause=sentence,eventAt=null) {
    const whole=String(sentence||''),near=String(clause||whole).trim();
    const parts=[];let match;const re=/[^，,｜|]+/g;
    while((match=re.exec(whole))){const text=match[0];parts.push({text,trim:text.trim(),start:match.index});}
    let ownIdx=-1;
    if(Number.isInteger(eventAt)){
        const partIndex=parts.findIndex(part=>eventAt>=part.start&&eventAt<part.start+part.text.length);
        if(partIndex>=0&&parts[partIndex].trim&&(near.includes(parts[partIndex].trim)||parts[partIndex].trim.includes(near)))ownIdx=partIndex;
    }
    if(ownIdx<0)ownIdx=parts.findIndex(part=>part.trim===near);
    if(ownIdx<0)ownIdx=parts.findLastIndex(part=>part.trim&&near.includes(part.trim));
    if(ownIdx<0)ownIdx=parts.length?0:-1;
    const own=near||(ownIdx>=0?parts[ownIdx].trim:'');
    if(!own)return false;
    const ownPast=EVENT_YEARS_AGO.test(own)||EVENT_PAST_TIME.test(own)
        ||/回忆|回想|想起|曾经|当年|从前|昔日|那时|那时候|当初/.test(own);
    const ownFuture=EVENT_FUTURE_PLAN.test(own);
    const ownBackground=EVENT_BACKGROUND_TIME.test(own)||EVENT_SOURCE_ONLY.test(own);
    if(ownPast||ownFuture||ownBackground)return true;
    const ownPresent=EVENT_PRESENT.test(own)||EVENT_DONE.test(own);
    if(!ownPresent){
        if(/(?:如果|假如|假设|要是|梦里|梦中|梦境|也许|可能|是否|难道)/.test(own))return true;
        if(/(?:不是|并非|并未|还没|没有|从未|尚未|不算|没能|不曾|不是说|不会)/.test(own))return true;
        let inherited='';
        for(let i=0;i<(ownIdx<0?parts.length:ownIdx);i++){
            const part=parts[i].trim;if(!part)continue;
            const hasFutureTime=/(?:明天|明日|后天|明年|下次|下个月|下月|下周|下星期|未来|将来|以后)/.test(part);
            const temporalClause=/(?:时|的时候|之际)$/.test(part);
            if(EVENT_YEARS_AGO.test(part)||EVENT_PAST_TIME.test(part)
                ||/回忆|回想|想起|曾经|当年|从前|昔日|那时|那时候|当初/.test(part))inherited='past';
            else if(hasFutureTime||(EVENT_FUTURE_PLAN.test(part)&&!temporalClause))inherited='future';
            else if(EVENT_PRESENT.test(part))inherited='present';
            else if(/(?:如果|假如|假设|要是|梦里|梦中|梦境|也许|可能|是否|难道|不是|并非|并未|从未|尚未|不算|没有|没)/.test(part))inherited='blocked';
        }
        if(inherited==='past'||inherited==='future'||inherited==='blocked')return true;
    }
    if(!EVENT_RELATION_STATE.test(own)||!EVENT_RELATION_YEARS.test(own))return false;
    if(/(?:已经|早已|早就|已是|都)[^，,。！？!?；;]{0,18}(?:\d+|[零〇一二两三四五六七八九十百千万]+|很多|许多|好几|数|几)\s*年/.test(own))return true;
    return /(?:在一起|相识|认识|相恋|恋爱|交往|约会|结婚|夫妻|情侣|恋人)[^，,。！？!?；;]{0,18}(?:\d+|[零〇一二两三四五六七八九十百千万]+|很多|许多|好几|数|几)\s*年\s*(?:了|多|有余|之久)/.test(own);
}
// 同一楼中可有回忆、否定和当下事实。只排除对应分句，同一句多次命中时逐一核对。
function eventMention(text,pattern) {
    let excluded=false;
    for(const sentence of text.split(/(?<=[。！？!?；;\n])/)) {
        const flags=pattern.flags.includes('g')?pattern.flags:pattern.flags+'g';
        for(const hit of sentence.matchAll(new RegExp(pattern.source,flags))) {
            const before=sentence.slice(0,hit.index).split(/[，,｜|]/).at(-1);
            const clause=sentence.slice(0,hit.index).split(/[，,｜|]/).at(-1)+sentence.slice(hit.index).split(/[，,｜|]/)[0];
            if(ignored.test(clause)||historicalEventTime(sentence,clause,hit.index)||/[？?]|梦里|梦中|梦境|如果|假如|要是|也许|可能/.test(clause)
                ||/(?:不是|并非|并未|还没|没有|从未|尚未|不算|没能|不曾|不是说|不会|\bnot\b|\bnever\b)[^。！？；，,｜|]{0,12}$/i.test(before)){
                excluded=true;continue;
            }
            return true;
        }
    }
    return excluded?false:null;
}
export function contradictedEvent(text,type) {
    const pattern=type==='anniversary'?/纪念日|周年|anniversary/i:eventPatterns.find(([kind])=>kind===type)?.[2];
    return !!pattern&&eventMention(sceneText(text),pattern)===false;
}
function birthdayPerson(text, message, names) {
    const sentences=text.split(/(?<=[。！？!?；;\n])/);
    for(const sentence of sentences) {
        if(/[？?]|回忆|回想|想起|曾经|当年|往事|以前|昨天|前天|明天|后天|明年|将来|计划|打算|如果|假如|假设|要是|也许|可能|是否|难道|莫非|不确定|询问|不是|并非|并不是|不算|还没|尚未/i.test(sentence)) continue;
        for(const part of partsOfClean(sentence)) {
            const match=part.match(/(?:今天|今日)(?:正好|恰好)?(?:是|为)\s*([\u4e00-\u9fffA-Za-z·]{1,16}?)(?:的)?生日(?:呀|啦|呢|哦|啊|哟)?(?:$|[^\u4e00-\u9fff])/)
                || part.match(/(?:^|[：:\s])([\u4e00-\u9fffA-Za-z·]{1,16}?)的生日(?:正好|恰好|就是|是|在)*(?:今天|今日)(?:呀|啦|呢|哦|啊|哟)?(?:$|[^\u4e00-\u9fff])/);
            const celebrating=!match&&part.match(/(?:今天|今日)\s*([\u4e00-\u9fffA-Za-z·]{1,16}?)过生日(?:呀|啦|呢|哦|啊|哟)?(?:$|[^\u4e00-\u9fff])/);
            if(!match&&(!celebrating||!['我','你',names?.user,names?.character].includes(celebrating[1])))continue;
            let person=(match||celebrating)[1];
            if(person==='我' || person==='你') person=person==='我' ? (message.is_user ? names?.user : names?.character) : (message.is_user ? names?.character : names?.user);
            if(typeof person!=='string' || !person.trim() || /^(?:某人|有人|谁|他|她|他们|她们|我们|大家|角色|玩家)$/.test(person)) continue;
            return person.trim();
        }
    }
    return null;
}
const OPENING_PROGRESS=NARRATIVE_RELATIVE_DATE;
const OPENING_STRONG_SCENE_CHANGE=/(?:转场|场景切换|切换场景|异地|身处别处|千里之外|搬到|迁往)/i;
const OPENING_LOCAL_DESTINATION=/(?:窗|门|桌|床|沙发|座位|原位|身边|旁边|角落|房间|卧室|客厅|厨房|走廊|楼上|楼下|庭院|花园|大厅|门口|台阶|阳台|露台|浴室|书房|餐厅|殿内|宫内)/i;
function openingProgressIn(texts) {return texts.some(text=>{const anchor=leadingDatedStatus(text);return sceneParts(text).some(part=>!anchoredNarrativeRelative(part,anchor)&&OPENING_PROGRESS.test(part));});}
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
        if(openingProgressIn(span)||openingSceneChanged(opening.mes,joined)||crossed)return dateCalibration;
        if(actualDate===dateCalibration.actualDate)return dateCalibration;
        return {temporaryDate:dateCalibration.temporaryDate,actualDate,index:i,kind:'opening-memory-correction'};
    }
    return dateCalibration;
}
export function deriveTimeline(messages, calibration = null, anchorSource = 'manual', manualLock = null, anchorValidated = false, memoryScene = null, names = {}, messageDates = null, options = {}) {
    if(options?.smartOnly===true)return smartOnlyTimeline(messages,calibration,manualLock,messageDates,options);
    let state={date:null,fiction:null,label:null,precision:'unknown'}, year=null, storyTime=null, source='none', anchorEra=null, lastStoryTimeAdvance=-1, dateCalibration=null; const events=[];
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
        state={date:newDate,fiction:null,label:null,precision:validDate(newDate)?'exact':'unknown'}; source=newDate ? newSource : 'none';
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
        const visible=hasVisibleStoryText(m.mes),parts=sceneParts(m.mes),hasFullBodyDate=parts.some(hasExplicitDatePart),holidayKeys=currentHolidayKeys(m.mes),leadingAnchor=leadingDatedStatus(m.mes);
        if(fill&&!filledStart&&visible){
            filledStart=true;
            if(!state.date&&!parts.some(hasExplicitDatePart)){
                const clueItems=[];
                for(const sentence of sceneDateText(m.mes).split(/[。！？!?\n；;]+/))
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
            const suppressRelative=anchoredNarrativeRelative(part,leadingAnchor),partHoliday=fixedHolidayClue(part),allowHoliday=!hasFullBodyDate&&(!partHoliday||holidayKeys.has(`${partHoliday.month}-${partHoliday.day}`));
            let next=suppressRelative?state:advanceScene(state,part,allowHoliday); const clock=clockFromPart(part), fiction=fictionalDate(part);
            if(fill&&next.fiction&&next.explicit&&!next.date){
                const filledState=fillFictionState(state,part,next.fiction,fill.seed);
                if(filledState)next=filledState;
            }
            const ordinary=!fiction && parseOrdinaryDate(part,null,true),holiday=allowHoliday?partHoliday:null;
            const relative=!suppressRelative&&!fiction && parseOrdinaryDate(part,'2000-01-01',true)!=='2000-01-01';
            if(next.explicit || relative) bodyDate=true;
            if(fiction?.date || ordinary || relative || holiday)bodyPreciseDate=true;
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
            const memoryHasFullDate=memoryParts.some(hasExplicitDatePart),memoryHolidayKeys=currentHolidayKeys(currentMemory.text);let fact={date:null,fiction:null,label:null,precision:'unknown'};
            for(const part of memoryParts) {const holiday=fixedHolidayClue(part),allowHoliday=!memoryHasFullDate&&(!holiday||memoryHolidayKeys.has(`${holiday.month}-${holiday.day}`));fact=advanceScene(fact,part,allowHoliday);}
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
                for(const part of memoryParts) {const holiday=fixedHolidayClue(part),allowHoliday=!memoryHasFullDate&&(!holiday||memoryHolidayKeys.has(`${holiday.month}-${holiday.day}`));state=advanceScene(state,part,allowHoliday);}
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
        if(options?.noEvents===true||state.estimated)continue;
        if (!state.date || state.date!==dateBeforeMemory) continue;
        const eventText=sceneText(m.mes);
        for (const [type,title,pattern] of eventPatterns) if(pattern.test(eventText)&&eventMention(eventText,pattern)) events.push({id:`auto-${type}-${fingerprint(m.send_date || `index:${i}`)}`,title,date:state.date,type,source:'auto'});
        const birthday=eventText.includes('生日')&&birthdayPerson(eventText,m,names);
        if(birthday) events.push({id:`auto-birthday-${fingerprint(m.send_date || `index:${i}`)}`,title:`${birthday}的生日`,date:state.date,type:'birthday',source:'auto'});
    }
    if (locked && lockAt===messages.length) setAnchor(lockDate,'manual');
    else if (!locked && anchored && calibration.index===messages.length) setAnchor(calibration.date,anchorSource);
    const dateEstimated=!!state.estimated;
    const storyYear=state.fiction ? null : (dateEstimated&&!state.yearKnown ? null : (state.date?.slice(0,4) || year));
    const storyDatePrecision=['exact','month','season'].includes(state.precision)?state.precision:(validDate(state.date)&&!dateEstimated?'exact':'unknown');
    const output={storyDate:state.date, storyDatePrecision, storyYear, storyEraYear:state.fiction ? String(state.fiction.y).padStart(4,'0') : null, storyEraName:state.fiction?.era || anchorEra || null, storyEraSeason:state.fiction?.season || null, lastStoryTimeAdvance, storyTime, storyDateLabel:state.label, dateSource:state.date ? source : 'none', dateEstimated, dateYearKnown:!dateEstimated || !!state.yearKnown || !!state.fiction, events:[...new Map(events.map(e=>[e.id,e])).values()], ...(messageDates?{messageDateEstimated,messageDateEra}:{})};
    Object.defineProperty(output,'dateCalibration',{value:dateCalibration,enumerable:false});
    Object.defineProperty(output,'cycleDateCalibration',{value:openingMemoryCycleCalibration(messages,memoryScene,dateCalibration),enumerable:false});
    return output;
}

const SMART_DATE_BLOCKED=/(?:生日|纪念日|周年|出生|预产期|截止|到期|期限|回忆|回想|想起|曾经|当年|往事|计划|打算|将来|未来|预计|预期|梦里|梦中|梦境|梦见|梦到|做梦|示例|例如|假设|假如|如果)/i;
const SMART_RELATIVE_DATE=/(?:今天|今日|当日|当天|次日|翌日|第二天|the next day|the following day|[\d一二两三四五六七八九十半]+\s*(?:天|日|周|星期|个月|月)(?:后|过去了|过去)|\b\d+\s+(?:days?|weeks?|months?)\s+(?:later|passed)\b)/i;
function parseEvidenceDate(quote,knownYear) {
    if(typeof quote!=='string'||!quote.trim())return {date:null,hasYear:false};
    const snippet=quote.normalize('NFKC').replace(/\s+/g,'').replace(/[。！？!?；;]+$/,'');
    if(!snippet)return {date:null,hasYear:false};
    let parsed=null,hasYear=false;
    let parts=snippet.match(/^(?:(\d{4})[年/.\-])?(\d{1,2})[月/.\-](\d{1,2})[日号]?$/);
    if(parts){hasYear=!!parts[1];if(parts[1]||knownYear)parsed=dateOf(+(parts[1]||knownYear),+parts[2],+parts[3]);}
    if(!parsed){
        const monthNames='january|february|march|april|may|june|july|august|september|october|november|december';
        const m=snippet.match(new RegExp(`^(?:(\\d{4})\\s*)?(?:(${monthNames})\\s*(\\d{1,2})(?:st|nd|rd|th)?|(\\d{1,2})(?:st|nd|rd|th)?\\s*(${monthNames}))(?:,?\\s*(\\d{4}))?$`,'i'));
        if(m){
            const year=m[1]||m[6],month=(m[2]||m[5]).toLowerCase(),day=+(m[3]||m[4]);
            hasYear=!!year;
            if(year||knownYear)parsed=dateOf(+(year||knownYear),months.indexOf(month)+1,day);
        }
    }
    if(!parsed&&snippet.length<=24&&(knownYear||/^\d{4}/.test(snippet))){
        const hasDateWords=/[月日号]|\d{1,2}[\/.\-]\d{1,2}/.test(snippet);
        if(hasDateWords){
            const source=/^\d{4}/.test(snippet)?snippet:`${knownYear}年${snippet}`;
            const probe=parseOrdinaryDate(source,null,true);
            if(probe){parsed=probe;hasYear=/^\d{4}/.test(snippet);}
        }
    }
    return {date:parsed,hasYear};
}
const CN_MONTH={正:1,冬:11,腊:12};
const CN_DIGIT={一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
function chineseDayNumber(value) {
    const s=String(value||'').replace(/[日号]$/,'');
    if(/^\d{1,2}$/.test(s))return +s;
    if(s==='初十')return 10;
    if(/^初[一二三四五六七八九]$/.test(s))return CN_DIGIT[s[1]];
    if(s==='十')return 10;
    if(/^十[一二三四五六七八九]$/.test(s))return 10+CN_DIGIT[s[1]];
    if(s==='二十'||s==='廿')return 20;
    if(/^二十[一二三四五六七八九]$/.test(s)||/^廿[一二三四五六七八九]$/.test(s))return 20+CN_DIGIT[s.at(-1)];
    if(s==='三十'||s==='卅')return 30;
    if(/^三十[一二三四五六七八九]$/.test(s)||/^卅[一二三四五六七八九]$/.test(s))return 30+CN_DIGIT[s.at(-1)];
    if(/^[一二三四五六七八九十]$/.test(s))return CN_DIGIT[s];
    return null;
}
/**
 * Extract the unique date designated by the model inside its own evidence quote.
 * It never scans the rest of the story; surrounding words/punctuation are ignored,
 * conflicting/invalid dates fail closed.
 */
function evidenceDateInfo(quote,knownYear) {
    if(typeof quote!=='string'||!quote.trim())return {date:null,hasYear:false};
    const text=quote.normalize('NFKC').replace(/\s+/g,'').replace(/[。！？!?；;]+$/,'');
    if(!text)return {date:null,hasYear:false};
    const spans=[],found=[];let invalid=false,hasYear=false,unresolved=false;
    const yearValue=knownYear!=null&&Number.isFinite(+knownYear)&&+knownYear>0?+knownYear:null;
    const add=(start,end,date,explicitYear=false)=>{
        if(spans.some(([a,b])=>start<b&&end>a))return;
        spans.push([start,end]);
        if(explicitYear)hasYear=true;
        if(!date){unresolved=true;return;}
        if(!validDate(date)){invalid=true;return;}
        found.push(date);
    };
    // Full numeric year-month-day, including Chinese 年月日 and ISO-like forms.
    for(const m of text.matchAll(/(?<!\d)(\d{4})(?:年|[-/.])(\d{1,2})(?:月|[-/.])(\d{1,2})(?:日|号)?(?!\d)/g)){
        add(m.index,m.index+m[0].length,dateOf(+m[1],+m[2],+m[3]),true);
    }
    const monthNames='january|february|march|april|may|june|july|august|september|october|november|december';
    for(const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9])(?:(\\d{4}),?)?(${monthNames})(\\d{1,2})(?:st|nd|rd|th)?(?:,?(\\d{4}))?(?![A-Za-z0-9])`,'gi'))){
        const year=m[1]||m[4];
        add(m.index,m.index+m[0].length,year?dateOf(+year,months.indexOf(m[2].toLowerCase())+1,+m[3]):yearValue?dateOf(yearValue,months.indexOf(m[2].toLowerCase())+1,+m[3]):null,!!year);
    }
    for(const m of text.matchAll(new RegExp(`(?<![A-Za-z0-9])(\\d{1,2})(?:st|nd|rd|th)?(${monthNames})(?:,?(\\d{4}))?(?![A-Za-z0-9])`,'gi'))){
        const year=m[3];
        add(m.index,m.index+m[0].length,year?dateOf(+year,months.indexOf(m[2].toLowerCase())+1,+m[1]):yearValue?dateOf(yearValue,months.indexOf(m[2].toLowerCase())+1,+m[1]):null,!!year);
    }
    // Numeric month-day with day marker (e.g. 3月1日 inside 今天是3月1日).
    for(const m of text.matchAll(/(?<![\d年])(\d{1,2})月(\d{1,2})[日号]/g)){
        add(m.index,m.index+m[0].length,yearValue?dateOf(yearValue,+m[1],+m[2]):null,false);
    }
    // Ancient/Chinese numeral month-day (e.g. 八月十五, 腊月初八, 十二月三十一日).
    const cnMonth='正|冬|腊|十一|十二|[一二三四五六七八九十]';
    const cnDay='初[一二三四五六七八九十]|十[一二三四五六七八九]?|二十[一二三四五六七八九]?|廿[一二三四五六七八九]?|三十[一二三四五六七八九]?|卅[一二三四五六七八九]?|[一二三四五六七八九十]|\\d{1,2}';
    for(const m of text.matchAll(new RegExp(`(${cnMonth})月(${cnDay})[日号]?`,'g'))){
        const month=CN_MONTH[m[1]]??num(m[1]);
        const day=chineseDayNumber(m[2]);
        add(m.index,m.index+m[0].length,yearValue&&month&&day?dateOf(yearValue,month,day):null,false);
    }
    if(!found.length&&!invalid&&!unresolved&&spans.length===0){
        const parsed=parseEvidenceDate(quote,knownYear);
        if(parsed.date){found.push(parsed.date);hasYear=hasYear||parsed.hasYear;}
        else if(!/^[\s。！？!?；;]*$/.test(quote))return {date:null,hasYear:false};
    }
    if(invalid||unresolved)return {date:null,hasYear:false};
    const unique=[...new Set(found)];
    if(unique.length!==1)return {date:null,hasYear:false};
    return {date:unique[0],hasYear};
}
// A quoted date fragment must start at a real boundary: never inside 十一月一日
// (as 一月一日) and never after an explicit (Arabic or Chinese) year token.
const QUOTE_YEAR_PREFIX=/(?:\d{4}|[〇零○一二三四五六七八九]{4})年$/;
function quoteStartAllowed(before) {
    if(QUOTE_YEAR_PREFIX.test(before))return false;
    return !/[\d〇零○一二三四五六七八九十百千廿卅/.\-月日号]$/.test(before);
}
// 模型能认出本地格式表之外的写法时，核对模型指认的原句片段和年月日；只写月日时须有可靠年份。
export function verifiedDateQuote(messages,candidate,quote,knownYear) {
    if(!validDate(candidate)||typeof quote!=='string'||!quote.trim())return false;
    const normalize=s=>s.normalize('NFKC').replace(/\s+/g,'');
    const snippet=normalize(quote).replace(/[。！？!?；;]+$/,'');
    if(!snippet)return false;
    const info=evidenceDateInfo(quote,knownYear);
    if(!info.date||(!info.hasYear&&!knownYear)||info.date!==candidate)return false;
    return messages.some(m=>!m.is_system&&sceneDateText(m.mes).split(/[。！？!?；;\n]/).some(sentence=>{
        if(SMART_DATE_BLOCKED.test(sentence)||ignored.test(sentence)||/不是|并非|假设|旧信|日记|档案|出生/.test(sentence))return false;
        const line=normalize(sentence),at=line.indexOf(snippet);
        if(at===-1)return false;
        const before=line.slice(0,at),after=line.slice(at+snippet.length);
        return !/^\d/.test(after)&&quoteStartAllowed(before);
    }));
}
export function evidenceDateFrom(quote,knownYear) {
    const info=evidenceDateInfo(quote,knownYear);
    return info.date&&(info.hasYear||(knownYear!=null&&Number.isFinite(+knownYear)&&+knownYear>0))?info.date:null;
}
/**
 * Strictly correct an omitted-year month-day only when a reliable base date is
 * the day immediately before the next calendar year (Dec 31 -> Jan 1) and the
 * verified quote names exactly that next day. Never performs broad year guessing.
 */
export function verifiedNextYearMonthDay(messages,baseDate,quote) {
    if(!validDate(baseDate)||typeof quote!=='string'||!quote.trim())return null;
    const normalized=quote.normalize('NFKC');
    if(/(?:\d{4}|[〇零○一二三四五六七八九]{4})年|(?<!\d)\d{4}(?!\d)/.test(normalized))return null;
    const next=addDays(baseDate,1);
    if(!validDate(next)||+next.slice(0,4)!==+baseDate.slice(0,4)+1)return null;
    const candidate=evidenceDateFrom(quote,+next.slice(0,4));
    if(!validDate(candidate)||candidate!==next)return null;
    const info=evidenceDateInfo(quote,+next.slice(0,4));
    if(!info.date||info.hasYear||info.date!==candidate)return null;
    const snippet=normalized.replace(/\s+/g,'').replace(/[。！？!?；;]+$/,'');
    if(!snippet)return null;
    const present=(Array.isArray(messages)?messages:[]).some(m=>m&&!m.is_system&&typeof m.mes==='string'&&sceneDateText(m.mes).split(/[。！？!?；;\n]/).some(sentence=>{
        if(SMART_DATE_BLOCKED.test(sentence)||ignored.test(sentence)||/不是|并非|假设|旧信|日记|档案|出生/.test(sentence))return false;
        const line=sentence.normalize('NFKC').replace(/\s+/g,''),at=line.indexOf(snippet);
        if(at===-1)return false;
        const before=line.slice(0,at),after=line.slice(at+snippet.length);
        return !/^\d/.test(after)&&quoteStartAllowed(before);
    }));
    return present?candidate:null;
}
export function relativeDateFrom(baseDate,quote) {
    if(!validDate(baseDate)||typeof quote!=='string'||!quote.trim())return null;
    const snippet=quote.trim().replace(/[。！？!?；;]+$/,'');
    if(!snippet||snippet.length>32)return null;
    const next=parseOrdinaryDate(snippet,baseDate,true);
    return validDate(next)&&next!==baseDate?next:null;
}
/** Calendar arithmetic for model-declared relative progress; no local wording parsing. */
export function relativeAdvanceFrom(baseDate,amount,unit) {
    if(!validDate(baseDate)||!Number.isInteger(amount)||amount<1||amount>1000)return null;
    if(unit==='day')return addDays(baseDate,amount);
    if(unit==='week')return addDays(baseDate,amount*7);
    const y=+baseDate.slice(0,4),m=+baseDate.slice(5,7),d=+baseDate.slice(8,10);
    const daysIn=(year,month)=>new Date(Date.UTC(year,month,0)).getUTCDate();
    if(unit==='month'){
        const total=m-1+amount,year=y+Math.floor(total/12),month=total%12+1;
        if(year>9999)return null;
        return dateOf(year,month,Math.min(d,daysIn(year,month)));
    }
    if(unit==='year'){
        const year=y+amount;
        if(year>9999)return null;
        return dateOf(year,m,Math.min(d,daysIn(year,m)));
    }
    return null;
}
/**
 * Pure quote-existence check for smart-exclusive results: the model-quoted fragment must
 * exist in a non-system message after NFKC + whitespace removal + edge punctuation trim.
 * No wording/sentence semantics are inspected.
 */
export function verifiedTextQuote(messages,quote,maxChars=64) {
    if(typeof quote!=='string')return false;
    const raw=quote.trim();
    if(!raw||raw.length>maxChars)return false;
    const normalize=s=>s.normalize('NFKC').replace(/\s+/g,'').replace(/^[。！？!?；;，,、]+/,'').replace(/[。！？!?；;，,、]+$/,'');
    const snippet=normalize(raw);
    if(!snippet||snippet.length>maxChars)return false;
    return (Array.isArray(messages)?messages:[]).some(m=>m&&!m.is_system&&typeof m.mes==='string'&&normalize(m.mes).includes(snippet));
}
/** Only verifies that the model-quoted progress wording exists in this round's visible text. */
export function verifiedRelativeAdvance(messages,quote) {
    if(typeof quote!=='string')return false;
    const normalize=s=>s.normalize('NFKC').replace(/\s+/g,'').replace(/[。！？!?；;]+$/,'');
    const snippet=normalize(quote);
    if(!snippet||snippet.length>32)return false;
    return (Array.isArray(messages)?messages:[]).some(m=>m&&!m.is_system&&typeof m.mes==='string'&&normalize(m.mes).includes(snippet));
}
export function verifiedRelativeDate(messages,candidate,quote,baseDate) {
    if(!validDate(candidate)||!validDate(baseDate)||typeof quote!=='string'||!quote.trim())return false;
    const snippet=quote.trim().replace(/[。！？!?；;]+$/,'');
    if(!snippet||snippet.length>32)return false;
    const present=messages.some(m=>!m.is_system&&sceneDateText(m.mes).split(/[。！？!?；;\n]/).some(sentence=>{
        if(SMART_DATE_BLOCKED.test(sentence)||ignored.test(sentence))return false;
        return sentence.includes(snippet);
    }));
    if(!present)return false;
    return relativeDateFrom(baseDate,snippet)===candidate;
}
function smartOnlyTimeline(messages,calibration,manualLock,messageDates,options) {
    const byFloor=new Map();
    for(const item of Array.isArray(options?.smartResults)?options.smartResults:[]) {
        if(!item||!Number.isInteger(item.floor)||item.floor<0)continue;
        byFloor.set(item.floor,item);
    }
    const locked=manualLock&&Number.isInteger(manualLock.index)&&manualLock.index>=0;
    const lockAt=locked?Math.min(manualLock.index,messages.length):null;
    const lockDate=locked&&validDate(manualLock.date)?manualLock.date:null;
    const first=!locked&&options?.firstDate&&validDate(options.firstDate.date)?options.firstDate:null;
    const firstIndex=first?Math.max(0,Number.isInteger(first.index)?first.index:0):null;
    const messageDateEstimated=messageDates?Array(messages.length).fill(false):null;
    const messageDateEra=messageDates?Array(messages.length).fill(null):null;
    let date=null,storyTime=null,source='none',lastStoryTimeAdvance=-1,estimated=false,yearKnown=true,precision='unknown',label=null,eraName=null,eraYear=null,eraSeason=null;
    const clearFill=()=>{estimated=false;yearKnown=true;precision='exact';label=null;eraName=null;eraYear=null;eraSeason=null;};
    for(let i=0;i<messages.length;i++){
        const m=messages[i],item=byFloor.get(i);
        const afterLock=locked&&i>=lockAt;
        const visibleSystem=m&&m.is_system===true&&m.extra?.bbs_hidden===true&&m.extra?.bbs_omit!==true&&!m.deleted;
        if(!m||(m.is_system&&!visibleSystem)||m.extra?.bbs_omit||typeof m.mes!=='string'){if(messageDates){messageDates[i]=date;messageDateEstimated[i]=date?estimated:false;messageDateEra[i]=date?eraName:null;}continue;}
        const bbsAnchor=afterLock?null:bbsEndTimeAnchor(m);
        if(afterLock){if(lockDate&&date!==lockDate){date=lockDate;storyTime=null;clearFill();}source='manual';}
        else if(bbsAnchor){
            if(bbsAnchor.date!==date){date=bbsAnchor.date;storyTime=null;lastStoryTimeAdvance=i;}
            if(bbsAnchor.time)storyTime=bbsAnchor.time;
            clearFill();source='smart';estimated=false;
        } else if(item&&validDate(item.date)){
            if(item.date!==date){date=item.date;storyTime=null;lastStoryTimeAdvance=i;clearFill();}
            source='smart';
        } else if(first&&i===firstIndex&&date===null){
            // First-screen calibration only fills the initial gap; verified smart dates on
            // this or later floors naturally take over above or in following iterations.
            date=first.date;storyTime=first.time||null;source='auto';estimated=first.estimated===true;yearKnown=first.yearKnown!==false;
            precision=first.precision||'exact';label=first.label??null;eraName=first.eraName??null;eraYear=first.eraYear??null;eraSeason=first.eraSeason??null;
            lastStoryTimeAdvance=i;
        }
        if(item&&typeof item.time==='string'&&item.time.trim()&&!(bbsAnchor&&bbsAnchor.time))storyTime=item.time.trim();
        if(messageDates){messageDates[i]=date;messageDateEstimated[i]=date?estimated:false;messageDateEra[i]=date?eraName:null;}
    }
    if(locked&&lockAt===messages.length&&lockDate){date=lockDate;source='manual';clearFill();}
    else if(first&&date===null&&firstIndex>=messages.length){
        date=first.date;storyTime=first.time||null;source='auto';estimated=first.estimated===true;yearKnown=first.yearKnown!==false;
        precision=first.precision||'exact';label=first.label??null;eraName=first.eraName??null;eraYear=first.eraYear??null;eraSeason=first.eraSeason??null;
    }
    const storyYear=date&&!date.startsWith('000')?(estimated&&!yearKnown?null:date.slice(0,4)):null;
    const storyDatePrecision=date?(source==='smart'||source==='manual'?'exact':(precision||'unknown')):'unknown';
    const output={storyDate:date,storyDatePrecision,storyYear,storyEraYear:eraYear??null,storyEraName:eraName??null,storyEraSeason:eraSeason??null,
        lastStoryTimeAdvance,storyTime,storyDateLabel:date?label:null,dateSource:date?source:'none',dateEstimated:date?estimated:false,
        dateYearKnown:date?(!estimated||yearKnown||!!eraName):true,events:[],
        ...(messageDates?{messageDateEstimated,messageDateEra}:{})};
    Object.defineProperty(output,'dateCalibration',{value:null,enumerable:false});
    Object.defineProperty(output,'cycleDateCalibration',{value:null,enumerable:false});
    return output;
}
function firstDateAnchorFrom(result,extra){
    if(!result||!validDate(result.storyDate)||result.dateSource==='none')return null;
    return {date:result.storyDate,time:result.storyTime||null,estimated:result.dateEstimated===true,yearKnown:result.dateYearKnown!==false,
        precision:result.storyDatePrecision||(result.dateEstimated?'unknown':'exact'),label:result.storyDateLabel??null,
        eraName:result.storyEraName??null,eraYear:result.storyEraYear??null,eraSeason:result.storyEraSeason??null,...extra};
}
/** Selected opening greeting only; returns a date anchor or null when no credible date clue exists. */
export function openingFirstDate(message,seed=''){
    if(!message||message.is_user||message.is_system||message.deleted||message.extra?.bbs_omit||typeof message.mes!=='string'||!message.mes.trim())return null;
    const constraint=openingTimeConstraint(message);
    if(!constraint||constraint.kind==='relative')return null;
    const result=deriveTimeline([message],null,'auto',null,false,null,{},null, {autoFill:true,seed:typeof seed==='string'?seed:'',noEvents:true});
    return firstDateAnchorFrom(result,{index:0,source:'opening'});
}
/** Latest valid date/time anchor from already-authorized memory scene; location and weather lines are ignored. */
export function memoryFirstDate(scene){
    if(!scene||typeof scene!=='object')return null;
    const line=(text,prefix)=>{if(typeof text!=='string')return '';for(const raw of text.split(/\r?\n/)){if(new RegExp(`^\\s*${prefix}\\s*[:：]`).test(raw))return raw.trim();}return '';};
    const parse=(dateLine,timeLine)=>{
        if(!dateLine)return null;
        const result=deriveTimeline([{mes:[dateLine,timeLine].filter(Boolean).join('\n'),is_user:false}],null,'auto',null,false,null,{},null, {noEvents:true});
        return firstDateAnchorFrom(result,{source:'memory'});
    };
    const timeLine=line(scene.text,'时间');
    let anchor=parse(line(scene.text,'日期'),timeLine);
    if(!anchor&&scene.dateHistory)anchor=parse(line(scene.dateHistory.text,'日期'),timeLine);
    if(!anchor)return null;
    const index=Number.isInteger(scene.index)?scene.index:Number.isInteger(scene.dateHistory?.index)?scene.dateHistory.index:0;
    return index>=0?{...anchor,index}:null;
}
/** Bounded recent character-message explicit date anchor for old saves; never scans full history or infers relative progress. */
export function recentFirstDate(messages,options={}){
    if(!Array.isArray(messages)||!messages.length)return null;
    const start=Math.max(0,messages.length-12),excluded=options.excluded;
    for(let i=messages.length-1;i>=start;i--){
        const m=messages[i];
        if(!m||m.is_user||m.is_system||m.deleted||m.extra?.bbs_omit||excluded?.has?.(i))continue;
        const result=deriveTimeline([m],null,'auto',null,false,null,{},null, {noEvents:true});
        if(!validDate(result.storyDate))continue;
        return {date:result.storyDate,time:result.storyTime||null,index:i,source:'history',estimated:result.dateEstimated===true,
            yearKnown:result.dateYearKnown!==false,precision:result.storyDatePrecision||'exact',label:result.storyDateLabel??null,
            eraName:result.storyEraName??null,eraYear:result.storyEraYear??null,eraSeason:result.storyEraSeason??null};
    }
    return null;
}
/** Compact local evidence from the already-authorized round; never returns source prose. */
export function smartDateEvidence(messages) {
    const accepted=[];let kind='none',value=null;
    for(const message of Array.isArray(messages)?messages:[]) {
        if(!message || message.is_system || typeof message.mes!=='string')continue;
        for(const sentence of sceneDateText(message.mes).split(/[。！？!?\n；;]+/)) {
            // “2030-01-10，今天小满过生日”首段是独立日期；生日字段本身不作日期依据。
            const heading=sentence.match(/^\s*(\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{4}年\d{1,2}月\d{1,2}[日号])\s*[，,｜|]\s*(?:今天|今日)[^，,｜|]*生日/);
            if(!sentence.trim()||(!heading&&SMART_DATE_BLOCKED.test(sentence)))continue;
            for(const part of sceneParts(heading?.[1]||sentence)) {
                const fiction=fictionalDate(part),ordinary=!fiction?parseOrdinaryDate(part,null,true):null;
                if(fiction?.date||ordinary){kind='exact';value=fiction?.date||ordinary;accepted.push(part);continue;}
                if(SMART_RELATIVE_DATE.test(part)){if(kind!=='exact'){kind='relative';value=(part.match(SMART_RELATIVE_DATE)?.[0]||'relative').trim().slice(0,32);}accepted.push(part);continue;}
                const month=fixedHolidayClue(part)||monthClue(part);
                if(month){if(kind!=='exact'){kind='month_day';value=`${String(month.month).padStart(2,'0')}${month.day?`-${String(month.day).padStart(2,'0')}`:''}`;}accepted.push(part);continue;}
                const season=seasonWordFrom(part);
                if(season){if(kind!=='exact'){kind='season';value=season.word.slice(0,8);}accepted.push(part);}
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
    for(const sentence of sceneDateText(message.mes).split(/[。！？!?\n；;]+/)) {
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
