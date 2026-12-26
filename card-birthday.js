// 读取写明的“本人生日”：只在本地读当前单人卡（或当前玩家人设）的描述字段，不改卡、不外发、不猜。
// 只认带“生日 / 出生日期 / birthday”字段且归属是本人的一行；旁人、示例、农历、只写年份或多处日期互相冲突的都不认。
const CN_NUM = { 〇: 0, 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnNumber(s) {
    if (/^\d{1,2}$/.test(s)) return +s;
    if (!/^[〇零一二两三四五六七八九十]{1,3}$/.test(s)) return null;
    if (!s.includes('十')) return s.length === 1 ? CN_NUM[s] : null;
    const [a, b] = s.split('十');
    return (a ? CN_NUM[a] : 1) * 10 + (b ? CN_NUM[b] : 0);
}
const MONTHS = 'january february march april may june july august september october november december'.split(' ');
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const ok = (m, d) => Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= DAYS_IN[m - 1];
// 一段值里找月日：3月14日、三月十四号、1998年3月14日、03-14、1998-03-14、3/14、March 14、14 March
function monthDayOf(value) {
    const v = value.trim();
    if (!v || /农历|阴历|旧历|lunar|不详|未知|不明|保密|秘密|unknown|\?|？/i.test(v)) return null;
    let m = /^(?:\d{1,4}\s*年\s*)?([\d〇零一二两三四五六七八九十]{1,3})\s*月\s*([\d〇零一二两三四五六七八九十]{1,3})\s*[日号]?/.exec(v);
    if (m) { const mo = cnNumber(m[1]), d = cnNumber(m[2]); return ok(mo, d) ? { month: mo, day: d } : null; }
    m = /^(?:(\d{4})[-/.])?(\d{1,2})[-/.](\d{1,2})(?![-/.\d])/.exec(v);
    if (m) { const mo = +m[2], d = +m[3]; return ok(mo, d) ? { month: mo, day: d } : null; }
    m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(v);
    if (m) { const mo = MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase()) && m[1].length >= 3) + 1, d = +m[2]; return ok(mo, d) ? { month: mo, day: d } : null; }
    m = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\b/i.exec(v);
    if (m) { const mo = MONTHS.findIndex(x => x.startsWith(m[2].toLowerCase()) && m[2].length >= 3) + 1, d = +m[1]; return ok(mo, d) ? { month: mo, day: d } : null; }
    return null;
}
const KEY = /(生日|出生日期|出生日|出生年月日|诞辰|生辰|birthday|date of birth|birth date|DOB)/i;
// 示例、模板、提示词、旁人的段落和行：不算本人
const META = /示例|举例|例如|样例|模板|格式|example|template|e\.g\./i;
const RELATIVES = '父亲|母亲|家人|家庭成员|亲属|亲人|爸爸|妈妈|父母|哥哥|弟弟|姐姐|妹妹|兄长|姐妹|兄弟|儿子|女儿|孩子|丈夫|妻子|老公|老婆|恋人|对象|男友|女友|朋友|好友|同学|同事|上司|下属|老师|学生|室友|邻居|宠物|配角|角色[二三四2-4]|other\\s+characters?|NPC';
// 读角色卡时玩家是旁人；读玩家人设时角色是旁人
const OTHER_OF = {
    char: new RegExp(`\\{\\{user\\}\\}|<user>|玩家|用户|user\\b|${RELATIVES}`, 'i'),
    user: new RegExp(`\\{\\{char\\}\\}|<char>|角色|char\\b|${RELATIVES}`, 'i'),
};
const OWNERS_OF = { char: ['{{char}}', '<char>', '本人', '角色本人', '角色'], user: ['{{user}}', '<user>', '本人', '玩家', '我', '我的'] };
const HEADER = /^\s*(?:#{1,6}\s*|【[^】]{1,30}】|\[[^\]]{1,30}\]|<[^>]{1,30}>\s*$|[^:：\n]{1,20}[:：]\s*$)/;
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
        let section = '';
        for (const rawLine of clean.split(/\r?\n/)) {
            const line = rawLine.trim();
            if (!line) continue;
            // 段落标题：标题写着旁人、示例时，下面的行都不是本人
            if (HEADER.test(line) && !KEY.test(line)) { section = line; continue; }
            if (/^\s*>/.test(line)) continue;
            const skipSection = (OTHER.test(section) || META.test(section)) && !(own && section.includes(own));
            for (const part of line.split(/[；;|｜]/)) {
                const k = KEY.exec(part);
                if (!k) continue;
                const before = part.slice(0, k.index).replace(/^.*[，,、。]/, '').replace(/^[\s\-*•·、，,（(【\[]+/, '').replace(/[的之'’s\s]+$/i, '').trim();
                const after = part.slice(k.index + k[0].length).replace(/^\s*(?:[:：=]|是|为|在|于|定在)\s*/, '');
                if (META.test(part) || OTHER.test(before) || (before && !owners.some(o => before === o || before.endsWith(o)))) continue;
                // 一句里还提到旁人（“妹妹的生日和她同一天”）：不认
                if (!before && OTHER.test(part)) continue;
                if (skipSection) continue;
                const md = monthDayOf(after);
                if (md) found.set(`${md.month}-${md.day}`, md);
            }
        }
    }
    return found.size === 1 ? [...found.values()][0] : null;
}
