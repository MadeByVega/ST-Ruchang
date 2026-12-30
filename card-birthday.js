// 读取写明的“本人生日”：只在本地读当前单人卡（或当前玩家人设）的描述字段，不改卡、不外发、不猜。
// 只认带“生日 / 出生 / 出生年月 / 出生日期 / birthday”等字段且归属是本人的一行；旁人、示例、农历、只写年份或多处日期互相冲突的都不认。
const CN_NUM = { 〇: 0, 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnNumber(s) {
    if (/^\d{1,2}$/.test(s)) return +s;
    if (!/^[〇零一二两三四五六七八九十]{1,3}$/.test(s)) return null;
    if (!s.includes('十')) return s.length === 1 ? CN_NUM[s] : null;
    const [a, b] = s.split('十');
    return (a ? CN_NUM[a] : 1) * 10 + (b ? CN_NUM[b] : 0);
}
// 全角数字/标点（１９９１．１０．１１、：、／）与全角空格按 1:1 折成半角；中文字符不受影响，切片位置也不变。
function normalizeWidth(value) {
    return String(value).replace(/[\uFF01-\uFF5E]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/\u3000/g, ' ');
}
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const ok = (m, d) => Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= DAYS_IN[m - 1];
// 一段值里找月日：3月14日、三月十四号、1998年3月14日、03-14、1998-03-14、3/14、March 14、14 March；允许前面有引号。
const BIRTHDAY_CONFLICT = Symbol('birthday-conflict');
const LEAD_SKIP = /^[\s"'“”‘’]*/;
function monthDayAt(value) {
    const raw = normalizeWidth(value);
    const lead = LEAD_SKIP.exec(raw)[0].length, v = raw.slice(lead);
    let m = /^(?:\d{1,4}\s*年\s*)?([\d〇零一二两三四五六七八九十]{1,3})\s*月\s*([\d〇零一二两三四五六七八九十]{1,3})\s*[日号]?/.exec(v);
    if (m) { const month = cnNumber(m[1]), day = cnNumber(m[2]); return ok(month, day) ? { month, day, end: lead + m[0].length } : null; }
    m = /^(?:(\d{4})\s*[-/.]\s*)?(\d{1,2})\s*[-/.]\s*(\d{1,2})(?!\s*[-/.]\s*\d|\d)/.exec(v);
    if (m) { const month = +m[2], day = +m[3]; return ok(month, day) ? { month, day, end: lead + m[0].length } : null; }
    m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(v);
    if (m) { const month = MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase()) && m[1].length >= 3) + 1, day = +m[2]; return ok(month, day) ? { month, day, end: lead + m[0].length } : null; }
    m = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\b/i.exec(v);
    if (m) { const month = MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase()) && m[2].length >= 3) + 1, day = +m[1]; return ok(month, day) ? { month, day, end: lead + m[0].length } : null; }
    return null;
}
function monthDayOf(value) {
    const v = normalizeWidth(value).trim();
    if (!v || /农历|阴历|旧历|lunar|不详|未知|不明|保密|秘密|unknown|\?|？/i.test(v)) return null;
    const first = monthDayAt(v);
    if (!first) return null;
    const found = new Map([[`${first.month}-${first.day}`, first]]);
    for (let at = first.end; at < v.length;) {
        const next = monthDayAt(v.slice(at));
        if (!next) { at++; continue; }
        found.set(`${next.month}-${next.day}`, next);
        at += Math.max(1, next.end);
    }
    return found.size === 1 ? { month: first.month, day: first.day } : BIRTHDAY_CONFLICT;
}
// “出生”单独也认（出生：1991.10.11），但出生地/出生地点这类字段不会是日期，交给取值解析自然判空。
// “出生”单独也认（出生：1991.10.11），但后面紧跟汉字（出生信息/出生地）说明是别的词，不算生日字段。
const KEY = /(生日|出生年月日|出生日期|出生年月|出生于|出生日|出生(?![一-龥])|诞辰|生辰|birthday|date of birth|birth date|DOB)/i;
// 示例、模板、提示词、旁人的段落和行：不算本人
const META = /示例|举例|例如|样例|模板|格式|example|template|e\.g\./i;
const RELATIVES = '父亲|母亲|家人|家庭成员|亲属|亲人|爸爸|妈妈|父母|爷爷|奶奶|外公|外婆|祖父|祖母|哥哥|弟弟|姐姐|妹妹|兄长|姐妹|兄弟|儿子|女儿|孩子|丈夫|妻子|老公|老婆|恋人|对象|男友|女友|朋友|好友|同学|同事|上司|下属|老师|学生|室友|邻居|宠物|配角|角色[二三四2-4]|other\\s+characters?|NPC';
// 读角色卡时玩家是旁人；读玩家人设时角色是旁人
const OTHER_OF = {
    char: new RegExp(`\\{\\{user\\}\\}|<user>|玩家|用户|user\\b|${RELATIVES}`, 'i'),
    user: new RegExp(`\\{\\{char\\}\\}|<char>|角色|char\\b|${RELATIVES}`, 'i'),
};
const OWNERS_OF = { char: ['{{char}}', '<char>', '本人', '角色本人', '角色'], user: ['{{user}}', '<user>', '本人', '玩家', '我', '我的'] };
const HEADER = /^\s*(?:#{1,6}\s*|【[^】]{1,30}】|\[[^\]]{1,30}\]|<[^>]{1,30}>\s*$|[^:：\n]{1,20}[:：]\s*$)/;
const BRACKET_HEADER = /^\s*(?:【[^】]{1,30}】|\[[^\]]{1,30}\]|<[^>]{1,30}>)/;
// 字段名/值两边的引号（JSON/YAML 语法）只算排版
const LEAD_QUOTES = /^[\s"'“”‘’]+/;
const TAIL_QUOTES = /[\s"'“”‘’]+$/;
/**
 * 本人的生日：{ month, day } 或 null。fields 是卡（或人设）的文字字段，name 是本人名字，role 为 'char' 或 'user'。
 * 多处写了不同的月日（冲突）时返回 null，交给玩家手动加。
 */
export function cardBirthday(fields, name = '', role = 'char') {
    const texts = [...new Set((Array.isArray(fields) ? fields : [fields]).filter(x => typeof x === 'string' && x.trim()))];
    if (!texts.length) return null;
    const OTHER = OTHER_OF[role === 'user' ? 'user' : 'char'];
    const own = typeof name === 'string' ? name.trim() : '';
    const owners = [...OWNERS_OF[role === 'user' ? 'user' : 'char'], own].filter(Boolean);
    const found = new Map();
    for (const text of texts) {
        const clean = text.slice(0, 40000).replace(/<!--[\s\S]*?-->/g, '\n').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, '\n');
        let section = '', paragraphBreak = true, pendingOwn = false;
        for (const rawLine of clean.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) { paragraphBreak = true; continue; }
            // 段落标题：旁人/示例段落里紧邻的括号姓名只是字段排版，不能把归属重置回本人；空行后的新段落仍可切回。
            if (HEADER.test(line) && !KEY.test(line)) {
                const protectedSection = META.test(section) || (OTHER.test(section) && !(own && section.includes(own)));
                if (!(protectedSection && !paragraphBreak && BRACKET_HEADER.test(line))) section = line;
                paragraphBreak = false;
                pendingOwn = false;
                continue;
            }
            if (/^\s*>/.test(line)) { paragraphBreak = false; pendingOwn = false; continue; }
            const skipSection = META.test(section) || (OTHER.test(section) && !(own && section.includes(own)));
            // 上一行只有“生日：”这样的字段名、值在下一行：把紧邻的这一行当作它的值（旁人/示例行不算）。
            if (pendingOwn && !KEY.test(line)) {
                pendingOwn = false;
                // 值在下一行：可能是普通一行，也可能是表头/数据分行的表格行（逐格找，旁人/示例格不算）。
                const cells = /[|｜]/.test(line) ? line.split(/[；;|｜]/) : [line];
                if (!skipSection && !cells.some(cell => META.test(cell) || OTHER.test(cell))) {
                    for (const cell of cells) {
                        const md = monthDayOf(cell);
                        if (md === BIRTHDAY_CONFLICT) return null;
                        if (md) { found.set(`${md.month}-${md.day}`, md); break; }
                    }
                }
                paragraphBreak = false;
                continue;
            }
            pendingOwn = false;
            const parts = line.split(/[；;|｜]/);
            // 分栏/多字段行：只要同行别的格写着旁人（妹妹）、示例等，整行都不算本人，避免忽略第一格归属。
            const isTable = /[|｜]/.test(line);
            const rowImpure = isTable && parts.some(cell => META.test(cell) || OTHER.test(cell));
            if (rowImpure) { paragraphBreak = false; continue; }
            for (let pi = 0; pi < parts.length; pi++) {
                const part = parts[pi];
                const k = KEY.exec(part);
                if (!k) continue;
                // 字段名两边的 Markdown 粗体/斜体（**生日**：）、方括号（【生日】、[生日]）和 JSON/YAML 引号只是排版
                const before = part.slice(0, k.index).replace(/^\{(?!\{)/, '').replace(LEAD_QUOTES, '').replace(/^.*[，,、。]/, '').replace(/^[\s\-*_•·、，,（(【\[]+/, '').replace(/[的之'’s\s*_【\["“”‘’]+$/i, '').trim();
                const after = part.slice(k.index + k[0].length).replace(LEAD_QUOTES, '').replace(/^[\s*_】\]"“”‘’]+/, '').replace(/^\s*(?:[:：=]|是|为|在|于|定在)\s*/, '').replace(/^[\s*_"“”‘’]+/, '');
                if (META.test(part) || OTHER.test(before) || (before && !owners.some(o => before === o || before.endsWith(o)))) continue;
                // 一句里还提到旁人（“妹妹的生日和她同一天”）：不认
                if (!before && OTHER.test(part)) continue;
                if (skipSection) continue;
                let md = monthDayOf(after);
                if (md === BIRTHDAY_CONFLICT) return null;
                // 表格/多字段排版：字段名与值分在相邻两格（生日 | 1991.10.11）
                if (!md && after.trim() === '' && pi + 1 < parts.length) {
                    const cell = monthDayOf(parts[pi + 1]);
                    if (cell === BIRTHDAY_CONFLICT) return null;
                    if (cell) { md = cell; pi++; }
                }
                if (md) found.set(`${md.month}-${md.day}`, md);
                else if (after.trim() === '') pendingOwn = true; // 值可能在下一行
            }
            paragraphBreak = false;
        }
    }
    return found.size === 1 ? [...found.values()][0] : null;
}
