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

// YAML 人物资料围栏：只做结构化的按行读取，不执行 YAML，不使用新依赖。
const YAML_KEY = /(生日|出生年月日|出生日期|出生年月|出生于|出生日|出生(?![一-龥])|诞辰|生辰|birthday|birth\s*day|date\s+of\s+birth|birth\s+date|dob)/i;
const YAML_META_WORDS = /(?:^| )(?:example|examples|sample|samples|template|templates|format|formats|demo|demos|snippet|snippets|code|codes|prompt|prompts)(?: |$)/i;
const YAML_OTHER_WORDS = /(?:^| )(?:family|families|household|relative|relatives|relation|relations|parent|parents|mother|mum|mom|father|dad|sister|sisters|brother|brothers|sibling|siblings|spouse|husband|wife|child|children|son|sons|daughter|daughters|grandfather|grandmother|grandparent|grandparents|grandpa|grandma|aunt|uncle|cousin|cousins|friend|friends|lover|lovers|partner|partners|girlfriend|boyfriend|roommate|roommates|colleague|colleagues|coworker|coworkers|classmate|classmates|neighbor|neighbors|neighbour|neighbours|pet|pets|teacher|teachers|student|students|superior|superiors|subordinate|subordinates|other|others|npc|npcs|stranger|strangers|extras)(?: |$)/i;
const YAML_CN_META = /示例|举例|例如|样例|模板|格式|代码|例子|提示词/;
const YAML_CN_OTHER = new RegExp(`家庭|家人|家属|家族|亲戚|其他角色|其他人|其他人物|其他成员|配角|路人|群演|第三方|第三人|次要角色|背景角色|${RELATIVES}`, 'i');
const YAML_ROLE_OTHER = {
    char: /(?:^| )(?:user|users|player|players)(?: |$)/i,
    user: /(?:^| )(?:char|chars|character|characters)(?: |$)/i,
};
const YAML_ROLE_KEY = /^(?:role|identity|type|position|status|occupation|category|classification|role type|character role|character type|partner type|身份|定位|类型|分类|角色定位|人物类型|角色类型)$/;
function yamlSpaced(s) {
    return String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9\u4e00-\u9fa5]+/g, ' ').toLowerCase().trim();
}
function yamlKeyIgnored(key, role, own) {
    const spaced = yamlSpaced(key);
    const protectedByOwn = !!(own && key.includes(own));
    if (META.test(key) || YAML_CN_META.test(key) || YAML_META_WORDS.test(spaced)) return true;
    if (YAML_CN_OTHER.test(key) || YAML_OTHER_WORDS.test(spaced)) return !protectedByOwn;
    const other = OTHER_OF[role === 'user' ? 'user' : 'char'];
    return !protectedByOwn && (other.test(key) || YAML_ROLE_OTHER[role === 'user' ? 'user' : 'char'].test(spaced));
}
function unquoteYamlScalar(value) {
    let s = String(value).trim();
    const pairs = { '"': '"', "'": "'", '“': '”', '‘': '’' };
    if (s.length >= 2 && pairs[s[0]] === s[s.length - 1]) s = s.slice(1, -1).trim();
    return s;
}
function stripYamlComment(s) {
    let quote = null;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (quote) {
            if (quote === '"' && ch === '\\') { i++; continue; }
            if (ch === quote) {
                if (ch === "'" && s[i + 1] === "'") { i++; continue; }
                quote = null;
            }
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '“') { quote = '”'; continue; }
        if (ch === '‘') { quote = '’'; continue; }
        if (ch === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
    }
    return s.trimEnd();
}
function splitYamlKeyValue(body) {
    let quote = null;
    for (let i = 0; i < body.length; i++) {
        const ch = body[i];
        if (quote) {
            if (quote === '"' && ch === '\\') { i++; continue; }
            if (ch === quote) {
                if (ch === "'" && body[i + 1] === "'") { i++; continue; }
                quote = null;
            }
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '“') { quote = '”'; continue; }
        if (ch === '‘') { quote = '’'; continue; }
        if (ch === ':') return { key: body.slice(0, i).trim(), value: body.slice(i + 1).trim() };
    }
    return null;
}
function splitYamlFlow(s) {
    const out = [];
    let start = 0, depth = 0, quote = null;
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (quote) {
            if (quote === '"' && ch === '\\') { i++; continue; }
            if (ch === quote) {
                if (ch === "'" && s[i + 1] === "'") { i++; continue; }
                quote = null;
            }
            continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '“') { quote = '”'; continue; }
        if (ch === '‘') { quote = '’'; continue; }
        if (ch === '[' || ch === '{' || ch === '(') depth++;
        else if (ch === ']' || ch === '}' || ch === ')') depth = Math.max(0, depth - 1);
        else if (ch === ',' && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
    }
    out.push(s.slice(start));
    return out.map(x => x.trim()).filter(Boolean);
}
function yamlBirthdayKeyInfo(key) {
    const spaced = String(key).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
    const k = YAML_KEY.exec(spaced);
    if (!k) return null;
    const before = spaced.slice(0, k.index).replace(/^\{(?!\{)/, '').replace(LEAD_QUOTES, '').replace(/^.*[，,、。]/, '').replace(/^[\s\-*_•·、，,（(【\[]+/, '').replace(/[的之'’s\s*_【\["“”‘’]+$/i, '').trim();
    return { before };
}
function yamlRoleValueIgnored(value) {
    const s = unquoteYamlScalar(stripYamlComment(value));
    const spaced = yamlSpaced(s);
    return YAML_CN_META.test(s) || YAML_META_WORDS.test(spaced) || YAML_CN_OTHER.test(s) || YAML_OTHER_WORDS.test(spaced) || /\b(?:npc|n\.p\.c\.)\b/i.test(spaced);
}
function yamlOwnKey(before, role, own, owners) {
    if (!before) return true;
    if (yamlKeyIgnored(before, role, own)) return false;
    const extra = role === 'user' ? ['user', 'player', 'persona', 'self'] : ['character', 'char', 'self', 'main', 'main character'];
    return [...owners, ...extra].some(o => before === o || before.endsWith(o));
}
function parseYamlBirthdayValue(raw) {
    const dates = new Map();
    const visit = value => {
        const s = String(value).trim();
        if (!s) return true;
        if (s.startsWith('[') && s.endsWith(']')) {
            const inner = s.slice(1, -1).trim();
            if (!inner) return true;
            for (const item of splitYamlFlow(inner)) if (!visit(item)) return false;
            return true;
        }
        if (/^[|>][0-9+-]*$/.test(s)) return true;
        const md = monthDayOf(unquoteYamlScalar(s));
        if (md === BIRTHDAY_CONFLICT) return false;
        if (md) dates.set(`${md.month}-${md.day}`, md);
        return true;
    };
    if (!visit(raw)) return BIRTHDAY_CONFLICT;
    return dates.size > 1 ? BIRTHDAY_CONFLICT : dates.size === 1 ? [...dates.values()][0] : null;
}
function yamlBirthdays(lines, { role, own, owners }) {
    const found = new Map();
    const frames = [];
    let block = null;
    const add = md => {
        if (md === BIRTHDAY_CONFLICT) return false;
        if (md) found.set(`${md.month}-${md.day}`, md);
        return true;
    };
    const consume = raw => add(parseYamlBirthdayValue(raw));
    const nameMatchesOwn = raw => {
        if (!own) return false;
        const value = unquoteYamlScalar(stripYamlComment(String(raw))).trim();
        if (!value) return false;
        return value === own || owners.includes(value);
    };
    const frameIgnored = frame => !!frame && (frame.ignored || (frame.kind === 'item' && frame.characters === true && !nameMatchesOwn(frame.name || '')));
    const processEntry = (base, rawKey, rawValue, inheritedIgnored, frame = null) => {
        const key = unquoteYamlScalar(rawKey).trim();
        if (!key) return true;
        if (frame && frame.kind === 'item' && frame.characters === true && /^(?:name|姓名)$/i.test(key)) frame.name = rawValue;
        const isBlock = /^[|>][0-9+-]*$/.test(rawValue);
        const info = yamlBirthdayKeyInfo(key);
        const roleKey = YAML_ROLE_KEY.test(yamlSpaced(key)) || YAML_ROLE_KEY.test(key);
        let ignored = inheritedIgnored || yamlKeyIgnored(key, role, own);
        if (!ignored && roleKey && rawValue !== '' && yamlRoleValueIgnored(rawValue)) ignored = true;
        if (info) {
            const mine = !ignored && yamlOwnKey(info.before, role, own, owners);
            if (!mine) {
                if (isBlock) block = { indent: base, read: false, ignored: true };
                else frames.push({ indent: base, kind: 'map', ignored: true });
                return true;
            }
            if (isBlock) { block = { indent: base, read: true, ignored: false }; return true; }
            if (rawValue === '') { frames.push({ indent: base, kind: 'birthday', ignored: false }); return true; }
            return consume(rawValue);
        }
        if (roleKey && ignored && !inheritedIgnored) {
            // 同一映射里声明了配角/NPC 等身份：同级的其余字段也属于此人/此类别，直到退回外层。
            frames.push({ indent: base - 1, kind: 'map', ignored: true });
            return true;
        }
        if (rawValue === '' && /^(?:characters|character\s+list|people|人物列表|角色列表)$/i.test(key)) frames.push({ indent: base, kind: 'characters', ignored });
        else if (rawValue === '') frames.push({ indent: base, kind: 'map', ignored });
        else if (isBlock) block = { indent: base, read: false, ignored: true };
        else if (ignored) frames.push({ indent: base, kind: 'map', ignored: true });
        return true;
    };
    for (const rawLine of lines) {
        const norm = normalizeWidth(rawLine).replace(/[ \t]+$/, '');
        if (!norm.trim()) continue;
        const lead = /^[ \t]*/.exec(norm)[0];
        const indent = lead.replace(/\t/g, '    ').length;
        if (block) {
            if (indent > block.indent) {
                if (block.read && !block.ignored && !consume(norm.slice(lead.length).trim())) return BIRTHDAY_CONFLICT;
                continue;
            }
            block = null;
        }
        let body = stripYamlComment(norm.slice(lead.length)).trim();
        if (!body) continue;
        if (/^(?:---|\.\.\.)$/.test(body)) { frames.length = 0; continue; }
        if (body[0] === '-' && (body.length === 1 || body[1] === ' ' || body[1] === '\t')) {
            const afterDash = body.slice(1);
            const gap = /^[ \t]*/.exec(afterDash)[0];
            const rest = afterDash.slice(gap.length).trim();
            const contentIndent = indent + 1 + gap.replace(/\t/g, '    ').length;
            while (frames.length) {
                const top = frames[frames.length - 1];
                if (top.indent > indent || (top.kind === 'item' && top.indent === indent)) frames.pop();
                else break;
            }
            const parent = frames[frames.length - 1];
            const parentIgnored = frameIgnored(parent);
            const parentBirthday = parent && parent.kind === 'birthday';
            const inCharacters = !!parent && parent.kind === 'characters';
            const kv = rest ? splitYamlKeyValue(rest) : null;
            if (rest && !kv) {
                if (/^[|>][0-9+-]*$/.test(rest)) block = { indent, read: !!parentBirthday && !parentIgnored, ignored: !!parentIgnored };
                else if (parentBirthday && !parentIgnored && !consume(rest)) return BIRTHDAY_CONFLICT;
            }
            const frame = { indent, kind: 'item', ignored: parentIgnored, characters: inCharacters, name: '' };
            frames.push(frame);
            if (rest && kv && !processEntry(contentIndent, kv.key, kv.value, parentIgnored, frame)) return BIRTHDAY_CONFLICT;
            continue;
        }
        const kv = splitYamlKeyValue(body);
        if (!kv) {
            const parent = frames[frames.length - 1];
            if (parent && parent.kind === 'birthday' && !frameIgnored(parent) && !consume(body)) return BIRTHDAY_CONFLICT;
            continue;
        }
        while (frames.length && frames[frames.length - 1].indent >= indent) frames.pop();
        const parent = frames[frames.length - 1];
        if (!processEntry(indent, kv.key, kv.value, frameIgnored(parent), parent)) return BIRTHDAY_CONFLICT;
    }
    return [...found.values()];
}
const BIRTHDAY_EXAMPLE_MARK = /^(?:【[^】]*(?:示例|例子|举例|例如|样例|模板)[^】]*】|\[[^\]]*(?:示例|例子|举例|例如|样例|模板)[^\]]*\]|(?:示例卡?|例子|举例|例如|样例|模板)(?:资料|内容|文本)?\s*(?:[:：].*)?)$/;
function insideHtmlComment(lines, upto) {
    let open = false;
    for (let i = 0; i < upto; i++) {
        for (const m of lines[i].matchAll(/<!--|-->/g)) open = m[0] === '<!--';
    }
    return open;
}
function precedingExampleMarker(lines, at) {
    for (let i = at - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (!line) continue;
        return BIRTHDAY_EXAMPLE_MARK.test(line);
    }
    return false;
}
function tokenizeFencedText(text) {
    const lines = text.split(/\r?\n/), tokens = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const open = /^[ \t]*(`{3,}|~{3,})(.*)$/.exec(line);
        if (open) {
            const fence = open[1], ch = fence[0], info = open[2];
            if (!(ch === '`' && info.includes('`'))) {
                const close = ch === '`'
                    ? new RegExp('^[ \\t]*`{' + fence.length + ',}[ \\t]*$')
                    : new RegExp('^[ \\t]*~{' + fence.length + ',}[ \\t]*$');
                const lang = info.trim().split(/\s+/)[0].toLowerCase();
                const content = [];
                let j = i + 1;
                for (; j < lines.length; j++) {
                    if (close.test(lines[j])) break;
                    content.push(lines[j]);
                }
                const ignored = insideHtmlComment(lines, i) || precedingExampleMarker(lines, i);
                if (ignored) tokens.push({ type: 'blank' });
                else if (lang === 'yaml' || lang === 'yml') tokens.push({ type: 'yaml', lines: content });
                else tokens.push({ type: 'blank' });
                i = j;
                continue;
            }
        }
        const stripped = line.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, '');
        tokens.push({ type: 'line', value: stripped });
    }
    return tokens;
}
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
        const sourceText = text.replace(/<!--[\s\S]*?(?:-->|$)/g, block => block.replace(/[^\r\n]/g, ' '));
        const tokens = tokenizeFencedText(sourceText.slice(0, 40000));
        const lines = [];
        for (const token of tokens) {
            if (token.type === 'yaml') {
                const mds = yamlBirthdays(token.lines, { role, own, owners });
                if (mds === BIRTHDAY_CONFLICT) return null;
                for (const md of mds) found.set(`${md.month}-${md.day}`, md);
                lines.push('');
            } else if (token.type === 'blank') lines.push('');
            else lines.push(...token.value.replace(/<!--[\s\S]*?-->/g, '\n').split(/\r?\n/));
        }
        let section = '', paragraphBreak = true, pendingOwn = false;
        for (const rawLine of lines) {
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
