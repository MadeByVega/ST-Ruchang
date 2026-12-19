const DAY = 86400000;
export function validDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.valueOf()) && d.toISOString().slice(0, 10) === s;
}
export function addDays(s, n) { return validDate(s) ? new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10) : null; }
function dateOf(y,m,d) { const s = `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`; return validDate(s) ? s : null; }
const months = 'january february march april may june july august september october november december'.split(' ');
const numbers = {'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10};
function num(s) { if (/^\d+$/.test(s)) return +s; if (s === '半') return .5; if (s === '十') return 10; if (s.includes('十')) { const [a,b]=s.split('十'); return (numbers[a]||1)*10+(numbers[b]||0); } return numbers[s]||0; }
export function parseStoryYear(text, base = null) {
    let year=base;
    for (const clause of String(text || '').split(/[。！？!?\n；;，,]/)) {
        if (/(回忆|回想|想起|曾经|当年|过去|那一年|往事|明年|未来|计划|打算|将来|预计|remembered|recalled|flashback|years? ago|next year|future|plan(?:ned)?)/i.test(clause)) continue;
        const m=clause.match(/(?:现在|目前|当前|今年|当下|剧情背景|故事背景|故事发生在|剧情发生在|剧情设定在|背景年份|年份|时间|公元)\s*(?:是|为|在|：|:)?\s*(\d{4})\s*年?|(?:current year|this year|story (?:is set|takes place) in|year)\s*(?:is|:)?\s*(\d{4})\b/i);
        if (m && +(m[1]||m[2])>0) year=m[1]||m[2];
    }
    return year;
}
export function parseDate(text, base = null) {
    // Ignore clearly retrospective spans rather than advancing the plot from them.
    const parts = String(text || '').split(/[。！？!?\n]|\.(?=\s|$)/).filter(x => !/(回忆|回想|想起|曾经|当年|那一年|往事|remembered|recalled|flashback|years? ago)/i.test(x));
    let current = base;
    for (const part of parts) {
        let m = part.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b|(?:公元)?(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})[日号]?/);
        if (m) { current = dateOf(+(m[1]||m[4]), +(m[2]||m[5]), +(m[3]||m[6])) || current; continue; }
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
const eventPatterns = [ ['first_meet','初见',/初次见面|第一次见面|初遇|first met|met for the first time/i], ['first_date','第一次约会',/第一次约会|首次约会|first date/i], ['relationship','开始交往',/开始交往|正式交往|确定关系|成为恋人|became a couple|started dating/i], ['birthday','生日',/今天(?:是|为).{0,12}生日|(?:my|your|his|her) birthday is today|today is .{0,20}birthday/i] ];
export function deriveTimeline(messages, calibration = null, anchorSource = 'manual', manualLock = null, anchorValidated = false) {
    let date = null, year=null, source='none'; const events=[];
    const anchored = calibration && Number.isInteger(calibration.index) && calibration.index>=0 && calibration.index<=messages.length && validDate(calibration.date) && (anchorValidated || calibration.prefix === messagesHash(messages.slice(0, calibration.index)));
    const locked=manualLock && Number.isInteger(manualLock.index) && manualLock.index>=0;
    const lockAt=locked ? Math.min(manualLock.index,messages.length) : null;
    const lockDate=locked && validDate(manualLock.date) ? manualLock.date : null;
    for (let i=0;i<messages.length;i++) {
        const afterLock=locked && i>=lockAt;
        if (afterLock) {date=lockDate;source=date ? 'manual' : 'none';}
        else if (anchored && i===calibration.index) {date=calibration.date;source=anchorSource;}
        const m=messages[i]; if (m.is_system || typeof m.mes !== 'string') continue;
        if(!afterLock) {const explicit=parseDate(m.mes,null);date=parseDate(m.mes,date);if(explicit)source='auto';}
        year=parseStoryYear(m.mes,year);
        if (!date || /回忆|回想|想起|曾经|当年|往事|remembered|recalled|flashback/i.test(m.mes)) continue;
        for (const [type,title,pattern] of eventPatterns) if(pattern.test(m.mes)) events.push({id:`auto-${type}-${fingerprint(m.send_date || `index:${i}`)}`,title,date,type,source:'auto'});
    }
    if (locked) {date=lockDate;source=date ? 'manual' : 'none';}
    else if (anchored && calibration.index===messages.length) {date=calibration.date;source=anchorSource;}
    return {storyDate:date, storyYear:date?.slice(0,4) || year, dateSource:date ? source : 'none', events:[...new Map(events.map(e=>[e.id,e])).values()]};
}
