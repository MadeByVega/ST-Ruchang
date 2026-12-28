import { historyIntimacyBody, historySpecialScene, smartIntimacyBelongs } from './cycle.js?v=0.1.44-beta.2';
import { messageToken, historyMessageToken, historicalMessageVisible } from './intimacy.js?v=0.1.44-beta.2';
import { validDate, historyYieldToMain } from './timeline.js?v=0.1.44-beta.2';

// Never put excerpts on the public candidates or in a persistent record.
const evidence = new WeakMap();
export const historyEvidence = item => evidence.get(item) || null;
export function copyHistoryEvidence(from, to) { const value=evidence.get(from); if(value)evidence.set(to,value); }

const action = /发生了?关系|性关系|性行为|做了?爱|交合|交媾|圆了?房|行了?房|共赴云雨|共度.{0,3}春宵|一夜缠绵|缠绵了|进入了?她的身体|进入了?我的身体|深入了?她的身体|深入了?我的身体|插入了?(?:我|你|他|她|体内|身体)|(?:我|你|他|她)(?:在|于)?体内(?:射精|释放)|(?:射|释放)(?:在|进|入)(?:了)?(?:体内|里面|深处)/u;
const contextual = /(?:挺进|抽送|射精|高潮|(?:进入|贯穿|侵入|插入|深入)(?:了|到|进)?(?:我|你|他|她)?(?:的)?(?:身体|体内|深处))/u;
const expanded = /口交|内射|射精|抽插|抽送|前戏|插入/u;
const pair = /(?:我们|咱们|我和你|你和我|我和他|我和她|你和他|你和她|两人|他们|她们|彼此|相拥)/u;
const nonFact = /回忆|回想|想起|曾经|以前|从前|往事|去年|昨晚|上次|假设|假如|如果|倘若|可能|也许|似乎|好像|仿佛|或许|计划|打算|准备|想要|幻想|想象|讨论|谈论|谈起|聊起|听说|询问|旁观|围观|目睹|观看|看着|是否|是不是|没有发生|没发生|并未发生|(?:没有|没|并未|未|不)(?:和.{0,8})?(?:做了?爱|交合|交媾|圆房|行房|发生.{0,4}关系|性行为|口交|内射|射精|抽插|抽送|前戏|插入|高潮)|未曾|不曾|不会|不能|不要|不想|尚未|还没|差点|险些|否认|谎言|假的|预告|示例/u;
const special = /梦境|梦里|梦中|梦见|幻境|全息(?:虚拟)?(?:世界|空间|场景)|虚拟(?:世界|空间)|意识空间|精神空间|精神连接/u;
const privateTag = /<\/?(?:status|state|scene|mise-en-scene|calendar|date-card|weather-card|状态栏|状态卡|场景卡|GM变量|bbs_start|bbs_end)\b/i;
const invalidMessage = m => !historicalMessageVisible(m);
const yieldMain = historyYieldToMain;

// Wider screening is only a tentative candidate: require actual sexual context
// and a bounded indication that the participants are this player and role.
const medical = /医生|医师|护士|医院|诊所|手术|体检|医疗|诊断|病人|病历|医学|科普|性教育|生理知识|导管|插管|采样|验精|射精功能|精液检查/;
const otherPeople = /配角|旁人|别人|他人|第三者|另一对|其他人|围观|旁观|目睹|看着/;
const bodyContext = /体内|身体(?:里|内|深处)|身下|腿间|下体|私处|性器|阴部|阴茎|阴道|穴内|进入.{0,8}身体|插入.{0,8}身体/;
const explicitPair = /我们|咱们|你们|(?:我|你)(?!们).{0,50}(?:你|我|他|她)|(?:他|她).{0,50}(?:我|你)/;
const noExpanded = /(?:没有|没|并未|未曾|不曾|尚未|还没|未|不)(?:进行|发生|开始|去|给|替|向|对|为|再|曾|已|在|把|将|使用|过|了|[\s\u4e00-\u9fff]{0,8}){0,2}(?:口交|内射|射精|抽插|抽送|前戏|插入)/;
function expandedCandidate(line,previous,names) {
    const match=expanded.exec(line);if(!match || medical.test(line) || otherPeople.test(line) || noExpanded.test(line))return null;
    const user=typeof names?.user==='string'?names.user.trim():'',role=typeof names?.character==='string'?names.character.trim():'';
    const named=text=>!!(user&&role&&user!==role&&text.includes(user)&&text.includes(role));
    const before=Math.max(line.lastIndexOf('，',match.index),line.lastIndexOf(',',match.index));
    const following=[line.indexOf('，',match.index),line.indexOf(',',match.index)].filter(x=>x>=0);
    const clause=line.slice(before+1,following.length?Math.min(...following):line.length);
    const prior=before<0?'':line.slice(Math.max(line.lastIndexOf('，',before-1),line.lastIndexOf(',',before-1))+1,before);
    const nearby=prior && !nonFact.test(prior) ? prior : previous;
    const identified=explicitPair.test(clause)||named(clause)||(!nonFact.test(nearby) && (explicitPair.test(nearby)||named(nearby)) && /(?:两人|双方|他们|她们)/.test(clause));
    if(!identified)return null;
    const word=match[0];
    if(word==='前戏' && !/(?:开始|进行|继续|结束|做起|完成|正在|还在|一番|过后|之后).{0,12}前戏|前戏.{0,12}(?:开始|进行|继续|结束|完成|过后|之后)/.test(line))return null;
    if((word==='抽插'||word==='抽送'||word==='插入') && !bodyContext.test(line))return null;
    if(word==='内射' && /反射|照射|投射|辐射|发射|光线|镜头|枪口/.test(line))return null;
    return match;
}

// Explicit third-party pairs cannot be rebound to the current chat by a model.
function differentPair(text,names) {
    const pair=/(?:^|[，,：:\s])([\u4e00-\u9fffA-Za-z·]{1,6}?)[和与跟]([\u4e00-\u9fffA-Za-z·]{1,6}?)(?=在|一起|一同|进入|发生|做|进行|交合|交媾|口交|内射|抽插|抽送|[，,。！？!?；;]|$)/u.exec(text);
    if(!pair)return false;
    const user=typeof names?.user==='string'?names.user.trim():'',role=typeof names?.character==='string'?names.character.trim():'';
    const player=x=>x==='我'||x==='你'||!!user&&x===user;
    const partner=x=>x==='他'||x==='她'||!!role&&x===role;
    return !(player(pair[1])&&partner(pair[2])||player(pair[2])&&partner(pair[1]));
}
const deniedAction=/(?:没有|没|并未|未曾|不曾|尚未|还没|未|不)(?:(?:真正|实际|进行|发生|做过|做|开始|曾|有|过|任何|继续|再|去|向|对|给|为|将|把|了)\s*){0,5}(?:性行为|性关系|关系|做爱|交合|交媾|口交|内射|射精|抽插|抽送|前戏|插入|进入)/u;
function candidateExcerpt(body,names,dream) {
    const sentences=body.split(/(?<=[。！？!?；;])|\n+/u).flatMap(sentence=>
        /假设|假如|如果|倘若|想象|要是/.test(sentence) ? [sentence] : sentence.split(/[，,](?=\s*(?:随后|接着|然后|后来|紧接着))/u))
        .map(s=>s.trim()).filter(Boolean);
    for(let i=0;i<sentences.length;i++) {
        const line=sentences[i];
        if(privateTag.test(line)||nonFact.test(line)||deniedAction.test(line)||differentPair(line,names)||medical.test(line)||otherPeople.test(line)||/[？?]$/.test(line))continue;
        const prev=sentences[i-1]||'';
        const legacy=action.exec(line)||(pair.test(line)||pair.test(prev) ? contextual.exec(line) : null);
        const wider=legacy?null:expandedCandidate(line,prev,names);
        if(!legacy&&!wider)continue;
        if(legacy && legacy[0].startsWith('插入') && !bodyContext.test(line))continue;
        if(!smartIntimacyBelongs(line,names))continue;
        const specialContext=special.test(line)||special.test(prev);
        if(!dream&&specialContext)continue;
        // Send the action clause, adding only adjacent subject/special context when needed.
        const hit=legacy||wider;if(!hit)continue;
        const before=Math.max(line.lastIndexOf('，',hit.index),line.lastIndexOf(',',hit.index));
        const afters=[line.indexOf('，',hit.index+hit[0].length),line.indexOf(',',hit.index+hit[0].length)].filter(x=>x>=0);
        const end=afters.length?Math.min(...afters):line.length,clause=line.slice(before+1,end).trim();
        if(!clause||clause.length>750)continue;
        const prior=before<0?'':line.slice(Math.max(line.lastIndexOf('，',before-1),line.lastIndexOf(',',before-1))+1,before).trim();
        const named=names?.user && names?.character && clause.includes(names.user) && clause.includes(names.character);
        const priorNamed=names?.user && names?.character && prior.includes(names.user) && prior.includes(names.character);
        const needsSubject=!pair.test(clause)&&!named;
        let snippet=needsSubject&&prior&&prior.length<=140&&!nonFact.test(prior)&&(pair.test(prior)||priorNamed) ? `${prior}，${clause}` : clause;
        const nextEnd=end<line.length ? [line.indexOf('，',end+1),line.indexOf(',',end+1)].filter(x=>x>=0) : [];
        const following=end<line.length ? line.slice(end+1,nextEnd.length?Math.min(...nextEnd):line.length).trim() : '';
        if(following.length<=100 && /^(?:(?:我们|他|她|我|你)\s*)?(?:全程|已经|一直)?(?:戴了?(?:安全套|套)|没戴(?:安全套|套)|没有(?:戴套|采取避孕措施)|(?:安全)?套破了|体外射精|射在外面)/.test(following))snippet+=`，${following}`;
        if((specialContext&&special.test(prev)||needsSubject&&pair.test(prev)&&!pair.test(snippet)) && prev.length<=140 && !nonFact.test(prev))snippet=`${prev}\n${snippet}`;
        if(snippet.length>900)continue;
        return {text:snippet,special:specialContext};
    }
    return null;
}

// Local preview stays in memory and contains only a short independently matching sentence.
function localExcerpt(body,m,index,detectStory) {
    for(const sentence of body.split(/(?<=[。！？!?；;])|\n+/u)) {
        const trimmed=sentence.trim();if(!trimmed)continue;
        const parts=trimmed.length<=900?[trimmed]:trimmed.split(/[，,]/u);
        for(const part of parts) {
            const text=part.trim();if(!text||text.length>900||nonFact.test(text)||privateTag.test(text))continue;
            if(detectStory({...m,mes:text},index))return text;
        }
    }
    return '';
}

function explicitCurrentPair(text,names) {
    if(/(?:我们|咱们|你们|我[和与跟][你他她]|你[和与跟][我他她]|[他她][和与跟][我你])/.test(text))return true;
    const user=typeof names?.user==='string'?names.user.trim():'',role=typeof names?.character==='string'?names.character.trim():'';
    if(!user||!role||user===role)return false;
    const escape=value=>value.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp(`(?:${escape(user)}[和与跟]${escape(role)}|${escape(role)}[和与跟]${escape(user)})`).test(text);
}

/** Explicitly invoked local-only scan. Nothing is sent or saved. */
export async function scanHistory({messages=[],dates=[],names={},dream=false,detectStory,occupiedDates=new Set(),removedTokens=new Set(),onProgress=()=>{},isCurrent=()=>true}={}) {
    if(!Array.isArray(messages)||typeof detectStory!=='function')throw new TypeError('历史扫描参数无效');
    const occupied=occupiedDates instanceof Set?occupiedDates:new Set(occupiedDates||[]);
    const removed=removedTokens instanceof Set?removedTokens:new Set(removedTokens||[]);
    const items=[];let lastYield=Date.now();
    for(let i=0;i<messages.length;i++) {
        if(i%20===0||Date.now()-lastYield>=12){if(!isCurrent())return [];onProgress(i,messages.length);await yieldMain();lastYield=Date.now();if(!isCurrent())return [];}
        const m=messages[i], date=dates[i];
        if(invalidMessage(m)||!validDate(date)||occupied.has(date))continue;
        const token=historyMessageToken(m,i);if(removed.has(token)||removed.has(messageToken(m,i)))continue;
        const body=historyIntimacyBody(m.mes);if(!body)continue;
        // A NOW special-scene marker applies to the full message, including its visible body.
        if(!dream&&historySpecialScene(m.mes))continue;
        let found=detectStory(m,i);
        // A custom keyword by itself does not establish who participated.
        if(found?.who?.custom && !found.who.first && !found.who.pairs?.length) {
            const proof=localExcerpt(body,m,i,detectStory);
            if(!proof || !proof.split(/[，,]/u).some(part=>explicitCurrentPair(part,names) && !!detectStory({...m,mes:part},i)))found=null;
        }
        let excerpt=found?null:candidateExcerpt(body,names,dream);
        // Do not detach a later sentence from an earlier special-scene boundary.
        if(excerpt&&special.test(body)&&!excerpt.special)excerpt=null;
        // Daily detection deliberately rejects cleaned bodies above 20k. A complete,
        // independently screened sentence can still use exactly the same local rule.
        if(!found&&excerpt&&body.length>20000)found=detectStory({...m,mes:excerpt.text},i);
        if(!found&&!excerpt)continue;
        const item={id:`history-${i}`,floor:i,date,source:found?'story':'candidate',protection:found?.protection===true?true:found?.protection===false?false:null,token};
        if(excerpt)evidence.set(item,{...excerpt,names,dream});
        else if(found){const text=localExcerpt(body,m,i,detectStory);if(text)evidence.set(item,{text,special:found.dream===true,names,dream});}
        items.push(item);
    }
    onProgress(messages.length,messages.length);return isCurrent()?items:[];
}
