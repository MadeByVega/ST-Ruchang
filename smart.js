import { validDate, fingerprint, smartDateEvidence, hasBirthdayEvidence } from './timeline.js?v=0.1.41-beta.8';
export { buildSmartStatusRows } from './smart-status.js?v=0.1.41-beta.8';
export const CUSTOM_PREFIX = 'ruchang-custom:';
const OVERRIDE_CHAT_SOURCES=new Set(['openai','openrouter','custom','mistralai','groq','deepseek','xai','chutes','electronhub','nanogpt','aimlapi','moonshot','claude','makersuite']);
const OVERRIDE_TEXT_TYPES=new Set(['generic','vllm','ollama','openrouter','featherless','togetherai','infermaticai','aphrodite','huggingface','dreamgen','mancer']);

// Accept a base URL or a complete chat/completions URL, never another origin.
export function customEndpoint(input) {
    let url;
    try { url=new URL(String(input || '').trim()); } catch { throw new Error('请填写有效的 API 地址'); }
    if (!['https:','http:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash) {
        throw new Error('API 地址须为 HTTP(S)，且不能包含账号、密码、查询参数或片段');
    }
    const path=url.pathname.replace(/\/+$/,'');
    url.pathname=path.endsWith('/chat/completions') ? path : `${path || '/v1'}/chat/completions`;
    return url.href;
}

export async function requestCustom(connection, prompt, fetcher = globalThis.fetch, selectedModel = '') {
    const endpoint=customEndpoint(connection?.url);
    const model=String(selectedModel || connection?.model || '').trim(), key=String(connection?.key || '').trim();
    if (!model || !key) throw new Error('请填写模型和 API 密钥');
    let response;
    try {
        response=await fetcher(endpoint,{
            method:'POST', mode:'cors', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store',
            headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},
            body:JSON.stringify({model,messages:[{role:'user',content:prompt}],max_tokens:400,stream:false}),
        });
    } catch {
        throw new Error('独立接口连接失败；请检查地址、网络与浏览器跨域设置。不会改用酒馆主连接。');
    }
    if (!response.ok) throw new Error(`独立接口请求失败（HTTP ${Number(response.status) || 0}）；不会改用酒馆主连接。`);
    let data;
    try { data=await response.json(); } catch { throw new Error('独立接口返回的内容无法读取'); }
    const content=data?.choices?.[0]?.message?.content;
    if (typeof content!=='string') throw new Error('独立接口未返回可识别的文本');
    return content;
}
const shortField=v=>typeof v==='string'?v.trim().replace(/\s+/g,' ').slice(0,80):'';
const temperatureField=v=>typeof v==='number'&&Number.isFinite(v)&&v>=-90&&v<=60?v:null;
function regionResults(value) {
    if(!Array.isArray(value))return [];
    const found=new Map();
    for(const item of value.slice(0,24)) {
        if(!item||typeof item!=='object')continue;
        const r={region:shortField(item.region),place:shortField(item.place),room:shortField(item.room),
            weather:shortField(item.weather)||null,temperature:temperatureField(item.temperature)};
        // 模型把家里、卧室、被窝这类室内说法填成地区时，挪到场所，不当地区显示
        if(r.region&&/家|卧室|被窝|床|房间|屋|室|厅|宿舍|寝|窝/.test(r.region)&&!/(?:省|市|城|州|郡|县|镇|村|岛|国|都|京|港|区|旗|盟)$/.test(r.region)){r.place||=r.region;r.region='';}
        const indoor=temperatureField(item.indoorTemperature);
        if(indoor!==null)r.indoorTemperature=indoor;
        if(!r.region&&!r.place&&!r.room&&!r.weather&&r.temperature===null&&indoor===null)continue;
        const key=r.region?'region:'+r.region.toLowerCase():'scene:'+r.place+'|'+r.room;
        if(!found.has(key))found.set(key,r);
        else {
            const old=found.get(key);
            const samePlace=(!old.place||!r.place||old.place===r.place)&&(!old.room||!r.room||old.room===r.room);
            if(samePlace) {
                old.place||=r.place;old.room||=r.room;old.weather||=r.weather;
                old.temperature??=r.temperature;
                if(old.indoorTemperature==null&&indoor!==null)old.indoorTemperature=indoor;
            }
        }
        if(found.size>=12)break;
    }
    return [...found.values()];
}
// New regional results require current-scene evidence in the sent excerpt.
function supportedRegions(regions,messages) {
    const ignored=/回忆|回想|想起|曾经|从前|以前|往事|梦见|梦中|梦里|梦境|梦到|做梦|电话|通话|视频|短信|计划|打算|准备|明天|后天|将来|预计|预报|预测|示例|例如|假设|假如|如果|听说|据说|提到|谈到|聊起|新闻|报道|想去|可能|也许/;
    const clauses=messages.flatMap(m=>String(m.mes||'')
        .replace(/<!--[\s\S]*?-->|\x60{3}[\s\S]*?\x60{3}|~~~[\s\S]*?~~~/g,'')
        .replace(/<(GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|think|thinking|analysis|draft|character_card|world_info|lorebook|system|developer|examples?)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi,'')
        .replace(/<[^>]*>/g,'\n').split(/[。！？!?；;\n]+/)
        .map(x=>x.trim()).filter(x=>x&&!ignored.test(x)&&!/^\s*(?:NEXT|CAL|GM笔记|示例|例子)\s*[｜|：:]/i.test(x)));
    const hasNumber=(s,n,indoor)=>typeof n==='number'&&s.split(/[，,｜|]/).some(part=>{
        const indoorLabel=/室内|屋内|室温|房间内|indoors?|room temperature/i.test(part);
        if(indoor!==indoorLabel)return false;
        return [...part.matchAll(/(零下|minus\s*)?([+-]?\d{1,2}(?:\.\d+)?)\s*(?:℃|°\s*c|摄氏度|度|celsius)/gi)]
            .some(m=>(m[1]?-Number(m[2]):Number(m[2]))===n);
    });
    return regions.flatMap(r=>{
        const anchor=r.region||r.place||r.room;
        const evidence=anchor?clauses.filter(s=>{
            const at=s.indexOf(anchor);
            if(at<0)return false;
            if(!r.region)return true;
            const before=s.slice(0,at).trimEnd(),after=s.slice(at+anchor.length);
            return /(?:在|位于|身处|来到|抵达|回到|进入|地点[:：]|地区[:：]|城市[:：]|NOW[｜|:：]|场景[｜|:：]|[｜|])$/i.test(before)
                ||(!before&&/^(?:[·｜|，,]|的?天气|气温|下雨|下雪|晴|阴|多云|雨|雪|雾)/.test(after));
        }):
            clauses.filter(s=>/天气|气温|室外|室内|晴|阴|雨|雪|雾|多云/.test(s));
        if(!evidence.length)return [];
        const expanded=[...evidence];
        for(const s of evidence) {
            const next=clauses[clauses.indexOf(s)+1];
            if(next&&/^\s*(?:天气|气温|室外|室内|屋内|室温|温度)\s*[：:，,]?\s*/.test(next)
                &&!regions.some(other=>other.region&&other.region!==r.region&&next.includes(other.region)))expanded.push(next);
        }
        const joined=expanded.join('｜');
        const place=r.place&&joined.includes(r.place)?r.place:'',room=r.room&&joined.includes(r.room)?r.room:'';
        const weather=r.weather&&expanded.some(s=>s.includes(r.weather)
            ||(/^(晴|阴|雨|雪|雾|多云)(?:天|朗)?$/.test(r.weather)&&s.includes(r.weather.replace(/天$|朗$/,''))))?r.weather:null;
        const temperature=expanded.some(s=>hasNumber(s,r.temperature,false))?r.temperature:null;
        const indoor=expanded.some(s=>hasNumber(s,r.indoorTemperature,true))?r.indoorTemperature:null;
        if(!r.region&&!place&&!room&&!weather&&temperature===null&&indoor===null)return [];
        return [{region:r.region,place,room,weather,temperature,...(indoor!==null?{indoorTemperature:indoor}:{})}];
    });
}
// 智能识别给的亲密结果：只收 happened（是/否）、措施（有/没有/不知道）和是否在梦里；别的都不收
function intimacyResult(value) {
    if(!value || typeof value!=='object' || Array.isArray(value) || typeof value.happened!=='boolean')return {invalid:true};
    const protection=value.protection==='yes'||value.protection===true?true:value.protection==='no'||value.protection===false?false:null;
    return {happened:value.happened,protection,dream:value.dream===true};
}
const DATE_EVIDENCE_KINDS=new Set(['exact','month_day','season','relative','none']);
function reportedDateEvidence(value) {
    if(!value || typeof value!=='object' || Array.isArray(value) || !DATE_EVIDENCE_KINDS.has(value.kind))return {kind:'none',value:null};
    return {kind:value.kind,value:typeof value.value==='string'?value.value.trim().replace(/\s+/g,' ').slice(0,32):null};
}
export function parseSmartResult(raw) {
    const text=typeof raw === 'string' ? raw : raw?.content;
    const json=String(text || '').match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error('识别结果格式不正确');
    const data=JSON.parse(json),parsed={ ...(Array.isArray(data.weatherRegions)?{weatherRegions:regionResults(data.weatherRegions)}:{}), ...(Object.hasOwn(data,'intimacy')?{intimacy:intimacyResult(data.intimacy)}:{}), storyDate:validDate(data.storyDate)?data.storyDate:null, events:Array.isArray(data.events)?data.events.filter(e=>validDate(e.date)&&typeof e.title==='string'&&e.title.trim()).slice(0,10).map(e=>({id:`smart-${fingerprint(`${e.type}|${e.title}|${e.date}`)}`,title:e.title.slice(0,60),date:e.date,type:['first_meet','first_date','relationship','birthday','anniversary','other'].includes(e.type)?e.type:'other',source:'auto'})):[], weatherPeople:Array.isArray(data.weatherPeople)?data.weatherPeople.filter(p=>p&&typeof p.name==='string').slice(0,12).map(p=>({name:p.name.slice(0,80),region:typeof p.region==='string'?p.region.slice(0,80):'',place:typeof p.place==='string'?p.place.slice(0,80):'',room:typeof p.room==='string'?p.room.slice(0,80):'',weather:typeof p.weather==='string'?p.weather.slice(0,80):null,temperature:typeof p.temperature==='number'&&Number.isFinite(p.temperature)&&p.temperature>=-90&&p.temperature<=60?p.temperature:null})):[] };
    Object.defineProperty(parsed,'dateEvidence',{value:reportedDateEvidence(data.dateEvidence),enumerable:false});
    return parsed;
}
let pending=false;
const LEGACY_DATE_PROMPT_LENGTH='只从以下当前一轮剧情提取明确的当前剧情日期；玩家输入和同轮较早回复只作背景，events 只写最后一条角色回复中新发生且明确写出的初见、初次约会、交往、生日等事件。忽略回忆和猜测。不足则填 null 或空数组。只返回 JSON：{"storyDate":"YYYY-MM-DD或null","events":[{"title":"名称","date":"YYYY-MM-DD","type":"first_meet|first_date|relationship|birthday|anniversary|other"}]}。'.length;
// 固定只读当前一轮：一条玩家输入及其后的角色回复；开场白和连续角色回复按同一实际轮处理。
// 先剔除思考、草稿、注释、审查和计划类的块，保留正文和日期、地点、天气；不整条去标签。
// 旧设置里没有 smartRounds，表示从未授权扩大外发上限，继续最多发送约 6000 字；已有选择只保留较高上限，不再决定轮数。
export const SMART_BUDGET = 16000;
const DROP_BLOCKS = /<(think|thinking|reasoning|reason|thought|thoughts|analysis|draft|scratchpad|review|critique|plan|planning|思考|思维链|草稿|审查|自检|计划)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
export function cleanForSmart(text) {
    return String(text || '').replace(/<!--[\s\S]*?-->/g, '\n').replace(DROP_BLOCKS, '\n')
        .replace(/<(GM笔记|GM暗线|GM调度|NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi, '\n')
        .replace(/\n{3,}/g, '\n\n').trim();
}
export function smartExcerpt(messages, settings = {}, reserve = 0) {
    const list = Array.isArray(messages) ? messages : [];
    // Find the boundary without cleaning or copying older history. An empty or
    // draft-only player message still owns the new round and never falls back.
    let start = 0;
    for (let i = list.length - 1; i >= 0; i--) {
        const message = list[i];
        if (!message || message.is_system || typeof message.mes !== 'string') continue;
        if (message.is_user) { start = i; break; }
    }
    const current = [];
    for (let i = start; i < list.length; i++) {
        const message = list[i];
        if (!message || message.is_system || typeof message.mes !== 'string') continue;
        const mes = cleanForSmart(message.mes);
        if (mes) current.push({ ...message, mes });
    }
    const authorized = Number.isInteger(settings.smartRounds) && settings.smartRounds >= 1 && settings.smartRounds <= 20;
    const budget = Math.max(0, (authorized ? SMART_BUDGET : 6000) - reserve);
    const size = current.reduce((total, message) => total + message.mes.length + 5, 0), recent = [];
    const note = '（当前一轮太长，只保留了后面部分）\n';
    let truncated = false;
    if (size <= budget) recent.push(...current);
    else {
        // 当前这一轮本身太长：从最新回复向前截取，绝不带回更早轮次；说明文字也计入原上限。
        let left = Math.max(0, budget - note.length);
        for (let i = current.length - 1; i >= 0 && left > 0; i--) {
            const text = current[i].mes.slice(-left);
            if (text) recent.unshift({ ...current[i], mes: text });
            left -= text.length + 5;
        }
        truncated = true;
    }
    return { recent, excerpt: (truncated ? note : '') + recent.map(m => m.mes).join('\n---\n'), budget, legacy: !authorized, omitted: 0, truncated, rounds: 1 };
}
function openingYear(value){return value&&Number.isInteger(value.year)&&value.year>=1&&value.year<=9999?value.year:null;}
function openingExactDate(value) {
    if(value?.kind!=='exact')return null;
    if(validDate(value.date))return value.date;
    const year=openingYear(value),month=value.month,day=value.day,date=year&&Number.isInteger(month)&&Number.isInteger(day)
        ? `${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}` : null;
    return validDate(date)?date:null;
}
function seasonAllows(season,month){return !season||({春:[3,4,5],夏:[6,7,8],秋:[9,10,11],冬:[12,1,2]})[season]?.includes(month);}
function validatedStoryDate(candidate,messages,context={},opening=null) {
    if(!validDate(candidate)||context?.locked===true)return null;
    const local=smartDateEvidence(messages);let expected=local.date;
    if(context?.reliable===true&&validDate(context.date)) {
        if(local.kind==='relative')expected=context.date;
        else if(local.kind==='month_day'&&/^\d{2}-\d{2}$/.test(local.value||'')&&context.date.slice(5)===local.value)expected=context.date;
        else if(local.kind==='exact'&&expected!==context.date)expected=null;
    }
    if(!expected&&opening) {
        const exact=openingExactDate(opening);
        if(local.kind==='none'&&exact)expected=context?.reliable===true&&validDate(context.date)?context.date:exact;
        else if(local.kind==='month_day'&&/^\d{2}-\d{2}$/.test(local.value||'')) {
            const year=openingYear(opening),month=+local.value.slice(0,2),day=+local.value.slice(3,5);
            const combined=year&&seasonAllows(opening.season,month)?`${String(year).padStart(4,'0')}-${local.value}`:null;
            if(validDate(combined))expected=combined;
        }
    }
    return expected===candidate?candidate:null;
}
// 按所选连接和实际生效的模型发一次请求（识别和测试连接共用）
async function sendSmartPrompt(context, settings, prompt, customConnection, openai, saved) {
    const id=settings.smartProfileId || '', selected=typeof settings.smartModels?.[id]==='string' ? settings.smartModels[id].trim() : '';
    if(id.startsWith(CUSTOM_PREFIX)) {
        if(!customConnection)throw new Error('独立接口不存在，请重新选择连接');
        return requestCustom(customConnection,prompt,globalThis.fetch,selected);
    }
    if(id) {
        if(!saved)throw new Error('无法确认已存连接，请重新选择');
        if(selected && saved.route?.selected==='textgenerationwebui' && !OVERRIDE_TEXT_TYPES.has(saved.route.type)) throw new Error('该连接类型不能可靠指定模型，请选择支持的连接');
        if(selected && saved.route?.selected==='openai' && !OVERRIDE_CHAT_SOURCES.has(saved.route.source))throw new Error('该连接类型不能可靠指定模型，请选择支持的连接');
        const override=selected ? {model:selected} : {};
        return context.ConnectionManagerRequestService.sendRequest(id,prompt,400,{stream:false,extractData:true,includePreset:false,includeInstruct:false},override);
    }
    if(!selected) return context.generateRaw({prompt,responseLength:400});
    if(context.mainApi==='textgenerationwebui') {
        const type=context.textCompletionSettings?.type;
        if(!OVERRIDE_TEXT_TYPES.has(type) || typeof context.getTextGenServer!=='function' || typeof context.TextCompletionService?.processRequest!=='function')throw new Error('当前连接不支持独立选择模型，请选用支持的连接');
        const server=context.getTextGenServer(type);
        try{const u=new URL(server);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw new Error();}catch{throw new Error('当前连接地址无效');}
        return context.TextCompletionService.processRequest({prompt,api_type:type,api_server:server,model:selected,max_tokens:400,stream:false},{},true);
    }
    if(context.mainApi!=='openai' || typeof openai?.createGenerationParameters!=='function' || typeof context.ChatCompletionService?.sendRequest!=='function') throw new Error('当前连接不支持独立选择模型，请选用已存连接或独立接口');
    const current=context.chatCompletionSettings;
    if(!current?.chat_completion_source)throw new Error('无法确认当前连接类型');
    if(!OVERRIDE_CHAT_SOURCES.has(current.chat_completion_source))throw new Error('当前连接类型不能可靠指定模型，请选用支持的连接');
    if(current.chat_completion_source==='custom' && (String(current.custom_include_body || '').trim() || String(current.custom_exclude_body || '').trim())) throw new Error('当前自定义连接使用了请求体覆盖，无法保证所选模型；请使用已存连接或独立接口');
    const data=await openai.createGenerationParameters(structuredClone(current),selected,'quiet',[{role:'user',content:prompt}]);
    if(!data || typeof data!=='object')throw new Error('无法构造当前连接请求');
    data.model=selected;data.max_tokens=400;data.stream=false;data.enable_web_search=false;data.request_images=false;
    delete data.tools; delete data.tool_choice;
    return context.ChatCompletionService.sendRequest(data,true);
}
// 测试连接用的固定合成短文：不含任何聊天、卡设或人设
export const SMART_TEST_PROMPT='这是连接测试。只返回 JSON：{"storyDate":"YYYY-MM-DD或null","events":[]}。剧情：\n2030年1月2日，晴。';
let testing=false;
/** 测试智能识别连接：ok＝连得上且能读出识别格式；format＝连得上但返回格式不对；failed＝请求失败。不写任何记录。 */
export async function testSmartConnection(context, settings, customConnection = null, openai = null, saved = null) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (testing) return { status: 'busy' };
    testing = true;
    try {
        let raw;
        try { raw = await sendSmartPrompt(context, settings, SMART_TEST_PROMPT, customConnection, openai, saved); }
        catch (error) { return { status: 'failed', message: String(error?.message || error || '请求失败') }; }
        try { parseSmartResult(raw); return { status: 'ok' }; } catch { return { status: 'format' }; }
    } finally { testing = false; }
}
export async function recognize(context, settings, messages, customConnection = null, openai = null, saved = null, weatherScope = null) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (pending) throw new Error('识别正在进行');
    // 亲密记录开着时，在同一次请求里顺带问一句；不另发请求，也不附带角色卡或其他设置。
    // 只判断最后一段（最新那条消息）；前面的轮只作上下文，不重复记、不重复判
    const intimacyOn=settings.intimacyRecord!==false;
    const intimacyInstruction=intimacyOn?' 另判断最后一段是否明写双方已发生性关系，"intimacy":{"happened":true或false,"protection":"yes|no|unknown","dream":true或false}；回忆、假设、对白、示例和只写体液的不算。':'';
    const dateInstruction='只从以下当前一轮剧情提取时间事实：明确完整年月日可填 storyDate；只写月日、季节或“次日/几天后”等推进时，在 dateEvidence 写类别和值，无法由本轮证据可靠得到完整日期就令 storyDate 为 null。生日、回忆、计划、梦境、示例和年龄学段不是今天；不得猜年份或把相对推进重复计算。玩家输入和同轮较早回复只作背景，events 只写最后一条角色回复中新发生且明确写出的初见、初次约会、交往、生日等事件。无证据返回空。只返回 JSON：{"storyDate":"YYYY-MM-DD或null","dateEvidence":{"kind":"exact|month_day|season|relative|none","value":"不超过32字的短值或null"},"events":[{"title":"名称","date":"YYYY-MM-DD","type":"first_meet|first_date|relationship|birthday|anniversary|other"}]}。';
    const addedInstruction=Math.max(0,dateInstruction.length-LEGACY_DATE_PROMPT_LENGTH),baseReserve=intimacyInstruction.length+addedInstruction;
    let win=smartExcerpt(messages,settings,baseReserve),currentEvidence=smartDateEvidence(win.recent);
    const opening=weatherScope?.openingTime,openingYearValue=openingYear(opening),contextYear=validDate(weatherScope?.dateContext?.date)?+weatherScope.dateContext.date.slice(0,4):null;
    const compatibleOpening=!openingYearValue||!contextYear||weatherScope?.dateContext?.reliable!==true||openingYearValue===contextYear;
    const useOpening=!!opening&&compatibleOpening&&currentEvidence.kind!=='exact'
        && (weatherScope?.dateContext?.reliable!==true||currentEvidence.kind==='relative'||currentEvidence.kind==='month_day');
    const openingInstruction=useOpening?` 开场时间约束（只用于校准，不是新事件）：${JSON.stringify(opening)}。`:'';
    if(openingInstruction){win=smartExcerpt(messages,settings,baseReserve+openingInstruction.length);currentEvidence=smartDateEvidence(win.recent);}
    const {recent,excerpt,budget}=win;
    if (!excerpt) throw new Error('没有可识别的聊天内容');
    const scopedNames=Array.isArray(weatherScope?.names)?weatherScope.names.filter(x=>typeof x==='string'&&x.trim()).slice(0,12):[];
    const weatherOn=settings.weatherEnabled!==false&&settings.weatherAuto!==false;
    const weatherInstruction=weatherOn?' 同时只按明确的当前地区提取天候，一地一条；不同地区分别列出，不写人物姓名。只写城市或地区，不能用建筑或房间名代替；没有地区名但天候明确时留空地区。忽略回忆、梦、计划、电话对面、预报和示例；不确定的字段留空。weatherRegions 为 [{"region":"地区","weather":"天气或null","temperature":"室外摄氏数值或null","indoorTemperature":"室内摄氏数值或null"}]。':'';
    const prompt=dateInstruction+openingInstruction+weatherInstruction+intimacyInstruction+'剧情：\n'+excerpt;
    pending=true;
    try {
        const result=await sendSmartPrompt(context,settings,prompt,customConnection,openai,saved);
        const parsed=parseSmartResult(result);
        parsed.storyDate=validatedStoryDate(parsed.storyDate,recent,weatherScope?.dateContext||{},useOpening?opening:null);
        // The model may summarize event titles. Keep its semantic result contract;
        // only birthdays retain the existing independent owner/date evidence check for this round.
        let remaining=budget;const evidence=[];
        for(let i=recent.length-1;i>=0&&remaining>0;i--) {const m=recent[i],text=m.mes.slice(-remaining);if(text)evidence.unshift({...m,mes:text});remaining-=text.length;if(i>0)remaining=Math.max(0,remaining-5);}
        parsed.events=parsed.events.filter(event=>event.type!=='birthday' || hasBirthdayEvidence(evidence,event,weatherScope?.identity || {}));
        if(!weatherOn) {parsed.weatherRegions=[];parsed.weatherPeople=[];}
        else if(parsed.weatherRegions) parsed.weatherRegions=supportedRegions(parsed.weatherRegions,evidence);
        if(weatherScope&&scopedNames.length){const allowed=new Set(scopedNames);parsed.weatherPeople=parsed.weatherPeople.filter(p=>allowed.has(p.name)||/^(?:玩家|user|我)$/i.test(p.name)||(weatherScope.allowCharacterAlias&&/^(?:角色|character)$/i.test(p.name)));}
        // 没问就不收；问了没给或给得不对，单独标出来，界面能分清“没认出”和“识别没给结果”
        if(!intimacyOn)delete parsed.intimacy;
        else if(!parsed.intimacy)parsed.intimacy={missing:true};
        // 截断与旧上限只给状态用，不可枚举：不写进存档，也不再伪装成“省略了几轮”。
        Object.defineProperty(parsed,'omitted',{value:win.omitted||0,enumerable:false});
        Object.defineProperty(parsed,'truncated',{value:win.truncated===true,enumerable:false});
        Object.defineProperty(parsed,'legacyWindow',{value:win.legacy===true,enumerable:false});
        return parsed;
    } finally { pending=false; }
}
