// Read explicit current-story pregnancy facts only; no model requests or writes.
import { fingerprint, messagesHashPrefixes, validDate } from './timeline.js?v=0.1.41-beta.10';
const NUM={零:0,〇:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};
function number(s) {
    if(/^\d+(?:\.5)?$/.test(s))return Number(s);
    if(s==='十')return 10;
    if(s.includes('十')){const [a,b]=s.split('十');return (NUM[a]||1)*10+(NUM[b]||0);}
    return NUM[s]??NaN;
}
export function pregnancyStoryFloorKey(chatId,persona,message,index,prefix) {
    return JSON.stringify([chatId,persona,index,!!message.is_user,prefix]);
}
function clean(text) {
    return text.replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
        .replace(/<(think|thinking|analysis|draft)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi,'\n')
        .replace(/<(character_card|character_description|character_personality|world_info|lorebook|system|developer|instructions|examples?)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi,'\n')
        .replace(/<(?:GM变量|GM笔记|GM暗线|GM调度|bbs_start|bbs_end|mise-en-scene|NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:GM变量|GM笔记|GM暗线|GM调度|bbs_start|bbs_end|mise-en-scene|NEXT|CAL)\s*>/gi,'\n')
        .replace(/<[^>]*>/g,' ')
        .split('\n').filter(line=>!/^\s*(?:NEXT|CAL|GM笔记|GM暗线|GM调度|暗线|角色设定|人物设定|世界设定|示例|例子)\s*[|｜:：]/i.test(line)).join('\n');
}
const PREG=/怀孕|怀有身孕|怀着身孕|已有身孕|有了身孕|身怀六甲|有孕|(?:已有|已怀|怀有|有)(?:\d{1,2}(?:\.5)?|[零〇一二两三四五六七八九十]{1,3})(?:个半月|个月半|半月|(?:个)?月半?)身孕|孕[零〇一二两三四五六七八九十\d]{1,3}周/;
const REJECT=/[？?]|回忆|回想|想起|曾经|当年|过去(?:曾|的|几年|多年|一段|我|你|她|他|玩家|怀孕|怀过)|以前|此前|那时|从前|已生|生下|生完|分娩|生产后|产后|流产|引产|堕胎|失去孩子|没有怀|没怀|未怀|并未怀|不曾怀|不会怀|不是怀|没有身孕|没了身孕|不再怀|假如|假使|如果|倘若|倘使|万一|要是|若有|若是|可能|也许|或许|疑似|怀疑|担心|猜测|听说|得知|打算|准备|计划|将来|以后|明天|想要怀|希望怀|想怀|是否|是不是|示例|例如|举例|假设/;
// Qualifiers apply across comma-separated clauses within the same sentence.
const NONFACT=/[？?]|回忆|回想|想起|曾经|当年|过去|以前|此前|那时|从前|假如|假使|如果|倘若|倘使|万一|要是|若有|若是|可能|也许|或许|疑似|怀疑|担心|猜测|听说|听闻|听人说|有人说|别人说|据说|据闻|据传|传闻|转告|得知|打算|准备|计划|将来|将会|以后|明天|预计|希望|等到|等她|等他|尚未|还没|示例|例如|举例|假设/;
const OTHER=/(?:她|他|她们|他们|母亲|妈妈|妹妹|姐姐|女儿|朋友|侍女|丫鬟|同伴|伴侣|妻子|夫人|妃子|女子|女人|别人|旁人)(?:已|正|也|又|还|已经|正在|的|有|有了)*\s*(?:怀孕|怀有身孕|怀着身孕|已有身孕|有了身孕|身怀六甲|有孕|孕[零〇一二两三四五六七八九十\d]{1,3}周|(?:\d{1,2}(?:\.5)?|[零〇一二两三四五六七八九十]{1,3})(?:个半月|个月半|半月|(?:个)?月半?)身孕)|(?:怀孕|怀有身孕|怀着身孕)(?:的)?(?:她|他|朋友|侍女|丫鬟|母亲|妈妈|妹妹|姐姐|女儿|妻子|夫人|妃子|女子|女人)/;
function age(text) {
    const n='[0-9零〇一二两三四五六七八九十]{1,3}';
    const weeks=text.match(new RegExp(`(?:孕(?:期|龄|周)?\\s*[:：]?\\s*|怀孕(?:(?:已经|已|满|有|了)\\s*)*)(${n})\\s*周(?:\\s*(?:零|又)?\\s*(${n})\\s*天)?`));
    if(weeks){const w=number(weeks[1]),d=weeks[2]?number(weeks[2]):0;if(Number.isSafeInteger(w)&&w>=2&&w<=200&&Number.isInteger(d)&&d>=0&&d<=6)return {ageKind:'exact',days:w*7+d,months:null};}
    const monthNumber='(?:\\d{1,2}(?:\\.5)?|[零〇一二两三四五六七八九十]{1,3})';
    const suffix='(个半月|个月半|半月|(?:个)?月半?)';
    const months=text.match(new RegExp(`(?:怀孕|怀有身孕|怀着身孕|已有身孕|有了身孕|孕期|有孕)(?:(?:已经|已|满|有|了|约|大约|近)\\s*)*(${monthNumber})\\s*${suffix}`))
        || text.match(new RegExp(`(?:已有|已怀|怀有|有)\\s*(${monthNumber})\\s*${suffix}身孕`));
    if(months){let m=number(months[1]);if(months[2].includes('半')){if(!Number.isInteger(m))return {ageKind:'unknown',days:null,months:null};m+=0.5;}if(Number.isFinite(m)&&Number.isInteger(m*2)&&m>=1&&m<=20)return {ageKind:'approximate',days:null,months:m};}
    return {ageKind:'unknown',days:null,months:null};
}
export function detectStoryPregnancy(chat,dates,chatId,persona,names={},blocked=[],blockedMessages=[],owner='user') {
    const stopped=new Set(blocked),exactBlocked=new Set(blockedMessages),player=typeof names.user==='string'?names.user.trim():'';
    const prefixes=messagesHashPrefixes(chat,chat.map((_,i)=>i));
    let first=null,known=null;
    const character=typeof names.character==='string'?names.character.trim():'';
    const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    if(owner==='character' && (!character || !player || character.includes(player) || player.includes(character)))return null;
    const waitingForCharacter=character ? new RegExp(`等(?:待|着|到)?\\s*${escape(character)}`) : null;
    const charSubject=character && character!==player ? new RegExp(`(?:^|[，,：:、\\s]|发现|知道|得知|看见|听到|告诉|说)${escape(character)}(?:已经|已|正|也|又|刚|确实|其实|还|仍|有了|有|是|的)?\\s*(?:怀孕|怀有身孕|怀着身孕|已有身孕|有了身孕|身怀六甲|有孕|孕[零〇一二两三四五六七八九十\\d]{1,3}周)`) : null;
    for(let i=0;i<chat.length;i++) {
        const m=chat[i];if(!m||m.is_system||typeof m.mes!=='string'||!m.mes.trim())continue;
        const floor=pregnancyStoryFloorKey(chatId,persona,m,i,prefixes.get(i));
        const token=`${m.is_user?'user':'character'}:${fingerprint(m.send_date || `index:${i}`)}:${fingerprint(m.mes)}`;
        if(stopped.has(floor)||exactBlocked.has(`${chatId}:${persona}:${token}`))continue;
        const text=clean(m.mes).replace(/\{\{user\}\}/gi,'玩家');
        let context=false,contextUntil=0,position=0;
        const sentences=(text.match(/[^。！？!?；;\n]+[。！？!?；;]?/g)||[]).flatMap(part=>{
            let prefix='';
            return (charSubject?.test(part) ? part.split(/(?<=[，,])/) : [part]).map(sentence=>{const item={sentence,prefix};prefix+=sentence;return item;});
        });
        for(const {sentence,prefix} of sentences) {
            const start=position;position+=sentence.length;
            if(!sentence.trim())continue;
            if(prefix && (NONFACT.test(prefix) || waitingForCharacter?.test(prefix))){context=false;continue;}
            if(owner==='character') {
                if(player && sentence.includes(player))continue;
                const subject=`(?:^|[，,：:、\\s]|发现|知道|看见|听到|告诉|说)${escape(character)}`;
                const denial=new RegExp(`${subject}(?:(?:已经|确实|其实|并|仍|还)\\s*)*(?:没有怀孕|没怀孕|未怀孕|不曾怀孕|不是怀孕|没有身孕|没了身孕|不再怀孕)`);
                const completed=new RegExp(`${subject}(?:(?:已经|早已|刚刚|刚|终于|已|顺利|平安)\\s*)*(?:生下了|产下了|生完了|已分娩|分娩了|已流产|流产了|已引产|引产了|堕胎了|失去了孩子)`);
                if(!NONFACT.test(sentence) && !waitingForCharacter?.test(sentence) && (denial.test(sentence) || (completed.test(sentence) && !/没有|并未|未曾|不曾|不会|不能|还未|没能/.test(sentence)))) {first=null;known=null;continue;}
                if(!charSubject || NONFACT.test(sentence) || waitingForCharacter?.test(sentence) || REJECT.test(sentence) || !charSubject.test(sentence))continue;
                const firstMatch=charSubject.exec(sentence);
                const remainder=sentence.slice(firstMatch.index+firstMatch[0].length),next=remainder.search(PREG);
                const factText=next<0 ? sentence : sentence.slice(0,firstMatch.index+firstMatch[0].length+next);
                const fact={index:i,floor,date:dates?.[i] || null,...age(factText)};
                if(!first)first=fact;
                if(fact.ageKind!=='unknown' && (!known || (fact.ageKind==='exact' && (known.ageKind!=='exact' || fact.days!==known.days)) || (fact.ageKind==='approximate' && known.ageKind==='approximate' && fact.months!==known.months)))known=fact;
                continue;
            }
            if(charSubject?.test(sentence)) {context=false;continue;}
            if(character && player && (character.includes(player)||player.includes(character)) && sentence.includes(character)) {context=false;continue;}
            const own=(m.is_user?/(?:^|[^\u4e00-\u9fff])我|我的|本人|玩家/:/你|你的|玩家/).test(sentence) || !!(player && sentence.includes(player));
            const normalized=player ? sentence.split(player).join('玩家') : sentence;
            const subject=m.is_user?'(?:我|本人|玩家)':'(?:你|玩家)';
            const denial=new RegExp(`${subject}(?:已经|确实|其实|并|并没有|并未|仍|还)?(?:没有怀孕|没怀孕|未怀孕|不曾怀孕|不是怀孕|没有身孕|没了身孕|不再怀孕)`);
            if(denial.test(normalized) && !/[？?]|如果|假如|假使|倘若|倘使|万一|要是|可能|也许|希望/.test(sentence)) {first=null;known=null;context=false;continue;}
            const completed=new RegExp(`${subject}(?:(?:已经|早已|刚刚|刚|终于|已|顺利|平安)\\s*)*(?:生下了|产下了|生完了|已分娩|分娩了|已流产|流产了|已引产|引产了|堕胎了|失去了孩子)`);
            if(own && completed.test(normalized)
                && !/[？?]|如果|假如|打算|计划|将来|以后|将会|预计|希望|听说|等你|等我|等到|还没|尚未|没有|并未/.test(sentence) && !OTHER.test(sentence)) {
                first=null;known=null;context=false;continue;
            }
            if(REJECT.test(sentence) || /若(?=.{0,8}(?:怀孕|有孕|身孕))/.test(sentence))continue;
            if(OTHER.test(sentence)){context=false;continue;}
            const namedAfter=sentence.match(/(?:怀孕|有孕)[^。！？!?]{0,24}?(?:的是|属于)(你|我|玩家|她|他|[\u4e00-\u9fff]{2,4})(?:[，,。！？!?]|$)/);
            if(namedAfter && !['你','我','玩家',player].includes(namedAfter[1])){context=false;continue;}
            const other=sentence.match(/(?:^|[，,])\s*([\u4e00-\u9fff]{1,6}?)(?:已经|已|正|也|又|刚|有|有了)*(?:怀孕|怀有身孕|怀着身孕|有孕|孕[零〇一二两三四五六七八九十\d]{1,3}周|(?:\d{1,2}(?:\.5)?|[零〇一二两三四五六七八九十]{1,3})(?:个半月|个月半|半月|(?:个)?月半?)身孕)/);
            if(other && !['你','我','玩家',player].includes(other[1])
                && !(m.is_user ? /我$/.test(other[1]) : /你$/.test(other[1]))
                && !(player && other[1].endsWith(player))){context=false;continue;}
            if(!PREG.test(sentence))continue;
            const before=normalized.slice(0,normalized.search(PREG));
            const references=[...before.matchAll(/玩家|你(?!们)|我(?!们)|她(?!们)|他(?!们)/g)];
            const speaker=references.at(-1)?.[0];
            const playerSubject=speaker==='玩家' || (m.is_user ? speaker==='我' : speaker==='你');
            if(!playerSubject && !(references.length===0 && context && start<=contextUntil && /^\s*(?:怀孕|孕期|有孕)/.test(sentence)))continue;
            context=true;contextUntil=position+600;
            const fact={index:i,floor,date:dates?.[i] || null,...age(sentence)};
            if(!first)first=fact;
            if(fact.ageKind!=='unknown' && (!known || (fact.ageKind==='exact' && (known.ageKind!=='exact' || fact.days!==known.days))
                || (fact.ageKind==='approximate' && known.ageKind==='approximate' && fact.months!==known.months)))known=fact;
        }
    }
    if(!first)return null;
    const chosen=known||first;
    const date=chosen.date || dates?.slice(chosen.index+1).find(validDate) || null;
    return {...chosen,date,identity:JSON.stringify(['story',first.floor])};
}

// A narrow, short-lived hold on cycle sharing; it never asserts pregnancy.
export function hasSuspectedStoryPregnancy(chat,names={}) {
    const recent=[];
    for(let i=chat.length-1;i>=0 && recent.length<4;i--)if(chat[i] && !chat[i].is_system && typeof chat[i].mes==='string' && chat[i].mes.trim())recent.unshift(chat[i]);
    let suspected=false,belly=false,waist=false;
    for(const m of recent) {
        let text=clean(m.mes).replace(/\{\{user\}\}/gi,'玩家');
        if(typeof names.user==='string' && names.user.trim())text=text.split(names.user.trim()).join('玩家');
        const subject=m.is_user?'(?:我|我的|本人|玩家)':'(?:你|你的|玩家)';
        for(const sentence of text.match(/[^。！？!?；;\n]+[。！？!?；;]?/g)||[]) {
            if(new RegExp(`${subject}[^。！？!?]{0,30}(?:没有怀孕|没怀孕|未怀孕|不是怀孕|没有身孕|没怀上)`).test(sentence)) {suspected=false;belly=false;waist=false;continue;}
            if(/回忆|回想|曾经|以前|从前|假设|示例|例如|计划|将来|明天|听说|听闻|转告|得知/.test(sentence) || OTHER.test(sentence)
                || /(?:看着|抚摸|摸着|扶着|抱着|牵着|陪着|看见)(?:她|他|阿[\u4e00-\u9fff]{1,3})(?=.{0,20}(?:肚子|腰腹|小腹|腹部))/.test(sentence))continue;
            const other=sentence.match(/(?:^|[，,])\s*([\u4e00-\u9fff]{1,6}?)(?:已经|已|正|也|又|刚)?(?:怀孕|怀有身孕|怀着身孕|有孕)/);
            const owner=other?.[1]?.replace(/(?:疑似|可能|也许|或许|怀疑|担心|是不是|是否)$/,'');
            if(other && !['你','我','玩家'].includes(owner) && !(m.is_user?/我$/:/你$/).test(owner) && !owner.endsWith('玩家'))continue;
            if(new RegExp(`${subject}[^。！？!?]{0,50}(?:疑似|可能|也许|或许|怀疑|担心|是不是|是否)[^。！？!?]{0,12}(?:怀孕|有孕|身孕)`).test(sentence))suspected=true;
            if(new RegExp(`${subject}[^。！？!?]{0,70}(?:显形|显怀|隆起|微隆|鼓起)[^。！？!?]{0,16}(?:肚子|小腹|腹部)`).test(sentence))belly=true;
            if(new RegExp(`${subject}[^。！？!?]{0,70}(?:还不算明显|尚不明显|不太明显|还不明显)[^。！？!?]{0,10}(?:腰腹|小腹|腹部)`).test(sentence))waist=true;
        }
    }
    return suspected || (belly && waist);
}
