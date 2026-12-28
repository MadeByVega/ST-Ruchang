import { validDate, fingerprint, smartDateEvidence, verifiedDateQuote, verifiedRelativeDate, evidenceDateFrom, relativeDateFrom, parseSceneClock, hasBirthdayEvidence, contradictedEvent } from './timeline.js?v=0.1.45-beta.4';
import { smartWeatherFact, normalizeWeatherFact, withoutIncidentalSky } from './weather.js?v=0.1.45-beta.4';
import { fixedSceneFields, supportsTemperatureReadings, cityPattern } from './weather-context.js?v=0.1.45-beta.4';
export { buildSmartStatusRows } from './smart-status.js?v=0.1.45-beta.4';
export const CUSTOM_PREFIX = 'ruchang-custom:';
const OFFICIAL_FLASH_MODELS=new Set(['deepseek-flash']);
const OVERRIDE_CHAT_SOURCES=new Set(['openai','openrouter','custom','mistralai','groq','deepseek','xai','chutes','electronhub','nanogpt','aimlapi','moonshot','claude','makersuite']);
const OVERRIDE_TEXT_TYPES=new Set(['generic','vllm','ollama','openrouter','featherless','togetherai','infermaticai','aphrodite','huggingface','dreamgen','mancer']);
const SMART_DEFAULTS={inputChars:20_000,maxTokens:2048,timeoutSeconds:180};
const SMART_TEST_MAX_TOKENS=1024, MAX_TIMEOUT_SECONDS=2_147_483;
const positiveInteger=value=>Number.isSafeInteger(value)&&value>0;
export function smartLimits(settings = {}) {
    const {smartInputChars,smartMaxTokens,smartTimeoutSeconds}=settings;
    return {
        inputChars:positiveInteger(smartInputChars)?smartInputChars:SMART_DEFAULTS.inputChars,
        maxTokens:positiveInteger(smartMaxTokens)?smartMaxTokens:SMART_DEFAULTS.maxTokens,
        timeoutSeconds:positiveInteger(smartTimeoutSeconds)?Math.min(smartTimeoutSeconds,MAX_TIMEOUT_SECONDS):SMART_DEFAULTS.timeoutSeconds,
    };
}
export const smartRetryCount=settings=>Number.isSafeInteger(settings?.smartRetryCount)&&settings.smartRetryCount>=0?settings.smartRetryCount:0;
const FAILURE_KINDS=new Set(['auth','notfound','rate','server','http','busy','empty','emptyReply','truncated','network','timeout','format','setup','cancelled','other']);
const SMART_RESULT_KEYS=['storyDate','dateEvidence','events','weatherRegions','weatherPeople','intimacy'];
const failureRecord=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:null;
const recognitionObject=data=>!!failureRecord(data)&&SMART_RESULT_KEYS.some(key=>Object.hasOwn(data,key));
const smartSuccessShape=data=>!!failureRecord(data)&&((Array.isArray(data.choices)&&data.choices.length>0)||recognitionObject(data));
const activeErrorField=data=>Object.hasOwn(data,'error')&&data.error!==undefined&&data.error!==null&&data.error!==false&&data.error!=='';
const truncationReason=value=>typeof value==='string'&&/^(?:length|max[_ -]?(?:output[_ -]?)?tokens?|token[_ -]?limit)$/i.test(value.trim());
function explicitTruncation(value) {
    const data=failureRecord(value);if(!data)return false;
    if(data.truncated===true||truncationReason(data.finish_reason)||truncationReason(data.finishReason)||truncationReason(data.stop_reason)||truncationReason(data.stopReason))return true;
    if(String(data.status||'').toLowerCase()==='incomplete'&&truncationReason(data.incomplete_details?.reason||data.incompleteDetails?.reason))return true;
    return Array.isArray(data.choices)&&data.choices.some(choice=>{const item=failureRecord(choice);return !!item&&(truncationReason(item.finish_reason)||truncationReason(item.finishReason)||truncationReason(item.stop_reason)||truncationReason(item.stopReason));});
}
function statusKind(value) {
    const n=typeof value==='number'?value:typeof value==='string'&&/^\d{3}$/.test(value.trim())?Number(value):0;
    return n===401||n===403?'auth':n===404?'notfound':n===429?'rate':n>=500&&n<=599?'server':n>=400&&n<=499?'http':null;
}
function collectFailureSignals(value,out,depth=0,seen=new Set()) {
    if(value==null||depth>5)return;
    if(typeof value==='string'){out.text.push(value.slice(0,600));return;}
    if(typeof value==='number'){const kind=statusKind(value);if(kind)out.kinds.push(kind);return;}
    if(typeof value!=='object'||seen.has(value))return;seen.add(value);
    if(FAILURE_KINDS.has(value.smartFailureKind))out.kinds.push(value.smartFailureKind);
    for(const key of ['status','statusCode','httpStatus','code']){const kind=statusKind(value[key]);if(kind)out.kinds.push(kind);}
    for(const key of ['message','type','code','name','reason','detail'])if(typeof value[key]==='string')out.text.push(value[key].slice(0,600));
    for(const key of ['cause','error','response','data'])collectFailureSignals(value[key],out,depth+1,seen);
}
/** Safe category only: never returns provider text, URLs, keys or response bodies. */
export function smartFailureKind(error) {
    const direct=failureRecord(error);
    if(direct&&!(error instanceof Error)&&smartSuccessShape(direct)&&!activeErrorField(direct))return 'other';
    if(typeof error==='string')try{const parsed=JSON.parse(error.trim());if(smartSuccessShape(parsed)&&!activeErrorField(parsed))return 'other';}catch{}
    const out={kinds:[],text:[]};try{collectFailureSignals(error,out);}catch{return 'other';}
    const text=out.text.join('\n');
    // Explicit cancellation or exhausted quota must not be retried even if a
    // provider wraps the response in a generic 5xx status.
    if(/\babort(?:ed|error)?\b|主动取消|请求已取消/i.test(text))return 'cancelled';
    const statuses=[...out.kinds,...[...text.matchAll(/(?:HTTP|status(?:\s+code)?|状态码?)\s*[:：]?\s*(\d{3})/gi)].map(match=>statusKind(match[1])).filter(Boolean)];
    if(statuses.includes('cancelled'))return 'cancelled';
    if(statuses.includes('auth') || /invalid[_ -]?(?:api[_ -]?)?key|api[_ -]?key[_ -]?(?:missing|invalid)|missing[_ -]?(?:api[_ -]?)?key|authentication[_ -]?(?:error|failed)|invalid[_ -]?token|unauthori[sz]ed|forbidden|permission[_ -]?denied|incorrect\s+api\s+key|鉴权失败|无效密钥|密钥无效/i.test(text))return 'auth';
    if(statuses.includes('rate') || /insufficient[_ -]?(?:quota|balance|credit)|(?:quota|credits?|balance)[_ -]?(?:exceeded|exhausted|insufficient|depleted)|exceed(?:ed|s)?(?:\s+\w+){0,4}\s+quota|quota.{0,20}(?:exceed|exhaust|insufficient)|credit balance.{0,16}(?:low|insufficient)|rate[_ -]?limit|too many requests|throttl(?:ed|ing)|余额不足|额度不足|配额不足|超过配额|配额已用尽|额度已用尽|余额已用尽|欠费|限流|请求过于频繁/i.test(text))return 'rate';
    if(/格式|无法读取|未返回可识别|JSON|Unexpected token/i.test(text))return 'format';
    if(/达到(?:输出|长度|token|令牌)?上限|明确截断|finish_reason.{0,8}length|max_(?:output_)?tokens?/i.test(text))return 'truncated';
    if(/未返回正式内容|回复为空|仅(?:有|包含)推理/i.test(text))return 'emptyReply';
    if(/识别正在进行/.test(text))return 'busy';
    if(/没有可识别的聊天内容/.test(text))return 'empty';
    if(/请填写|不存在|重新选择|不支持|无法确认|不能可靠|请求体覆盖|地址无效|无法构造|请先开启/.test(text))return 'setup';
    // A nested explicit non-retry reason outranks an outer generic server code.
    for(const kind of ['notfound','http','format','truncated','emptyReply','setup','busy','empty'])if(statuses.includes(kind))return kind;
    if(statuses.length)return statuses[0];
    if(/\b(?:bad\s+gateway|gateway\s+(?:error|timeout)|upstream[_\s-]*(?:error|failure)|service\s+unavailable|internal\s+server\s+error)\b|上游(?:服务)?(?:异常|错误|不可用)|网关(?:异常|错误|超时)|服务(?:暂时)?不可用/i.test(text)
        ||/^\s*(?:error\s*[:：-]\s*)?(?:502|503|504)(?:\s+(?:bad\s+gateway|service\s+unavailable|gateway\s+timeout))?\s*$/i.test(text))return 'server';
    if(/识别正在进行/.test(text))return 'busy';
    if(/没有可识别的聊天内容/.test(text))return 'empty';
    if(/未返回正式内容|回复为空|仅(?:有|包含)推理/.test(text))return 'emptyReply';
    if(/达到(?:输出|长度|token|令牌)?上限|明确截断|finish_reason.{0,8}length|max_(?:output_)?tokens?/i.test(text))return 'truncated';
    if(/连接失败|网络|跨域|network|failed to fetch|timeout|超时|ECONN|abort/i.test(text))return 'network';
    if(/格式|无法读取|未返回可识别|JSON|Unexpected token/i.test(text))return 'format';
    if(/请填写|不存在|重新选择|不支持|无法确认|不能可靠|请求体覆盖|地址无效|无法构造|请先开启|不可用/.test(text))return 'setup';
    return 'other';
}
// One retry is a new paid request. Only transient failures qualify; stale work
// never dispatches again or returns a late result to its caller.
export async function retrySmartRequest(execute,{retries=0,isCurrent=()=>true,onRetry=()=>{}}={}) {
    const limit=Number.isSafeInteger(retries)&&retries>=0?retries:0;let used=0;
    const live=()=>{try{return isCurrent()===true;}catch{return false;}};
    const stale=()=>Object.assign(new Error('识别已取消或失效'),{code:'RUCHANG_SMART_STALE',staleReason:'changed'});
    for(;;) {
        if(!live())throw stale();
        try {const value=await execute();if(!live())throw stale();return {value,retries:used};}
        catch(error) {
            if(!live() || error?.code==='RUCHANG_SMART_STALE')throw stale();
            if(used>=limit || !['network','timeout','server'].includes(smartFailureKind(error))) {
                const failure=error instanceof Error?error:smartFailureError(error);
                Object.defineProperty(failure,'retryCount',{value:used,configurable:true});throw failure;
            }
            await new Promise(resolve=>setTimeout(resolve,300));
            if(!live())throw stale();
            used++;onRetry(used);
        }
    }
}
function canonicalServerBody(value) {
    const text=typeof value==='string'?value.trim():'';
    return text.length>0&&text.length<=160&&/^(?:(?:HTTP\s*)?(?:502|503|504)\s*[-:：]?\s*)?(?:bad\s+gateway|gateway\s+timeout|service\s+unavailable|upstream[_ -]?error|上游(?:服务)?(?:异常|错误|不可用)|网关(?:异常|错误|超时)|服务(?:暂时)?不可用)(?:\s*[-:：]\s*(?:bad\s+gateway|gateway\s+timeout|service\s+unavailable|upstream[_ -]?error|502|503|504))?[.!。！\s]*$/i.test(text);
}
function responseFailure(value,depth=0,seen=new Set()) {
    const data=failureRecord(value);if(!data||depth>4||seen.has(data))return null;seen.add(data);
    if(activeErrorField(data))return data;
    if(smartSuccessShape(data))return null;
    if(statusKind(data.status)||statusKind(data.statusCode)||statusKind(data.httpStatus)||statusKind(data.code))return data;
    if(/upstream[_ -]?error|bad[_ -]?gateway|gateway[_ -]?timeout|service[_ -]?unavailable/i.test(String(data.type||data.code||'')))return data;
    if(canonicalServerBody(data.message)||canonicalServerBody(data.detail))return data;
    for(const key of ['data','response','cause']) {
        if(canonicalServerBody(data[key]))return data[key];
        const nested=responseFailure(data[key],depth+1,seen);if(nested)return nested;
    }
    return null;
}
function smartFailureError(value,forcedKind=null) {
    const kind=FAILURE_KINDS.has(forcedKind)?forcedKind:smartFailureKind(value),messages={server:'智能识别上游服务异常',emptyReply:'智能识别未返回正式内容',truncated:'智能识别返回内容达到上限',timeout:'智能识别请求超时',format:'智能识别返回格式不正确'};
    const error=new Error(messages[kind]||'智能识别请求失败');
    error.code='RUCHANG_SMART_FAILURE';Object.defineProperty(error,'smartFailureKind',{value:kind});return error;
}
async function safeSmartRequest(request) {try{return await request();}catch(error){throw smartFailureError(error);}}
function rejectResponseFailure(value) {const failure=responseFailure(value);if(failure)throw smartFailureError(failure);}

// One deadline for construction, dispatch and body reads. Host calls without cancellation are only raced.
async function withSmartDeadline({maxTokens,timeoutMs},send) {
    const expires=Date.now()+timeoutMs,controller=typeof AbortController==='function'?new AbortController():null;
    let timer,timeoutError;
    const expire=()=>{
        if(!timeoutError){timeoutError=smartFailureError(null,'timeout');controller?.abort();}
        return timeoutError;
    };
    const check=()=>{if(timeoutError||Date.now()>=expires)throw expire();};
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>reject(expire()),timeoutMs);});
    try {return await Promise.race([deadline,send({maxTokens,signal:controller?.signal,check})]);}
    finally {
        clearTimeout(timer);
        check(); // A late result must not win even if the timer callback has not run yet.
    }
}

function officialFlashModel(value) {return OFFICIAL_FLASH_MODELS.has(String(value||'').trim().toLowerCase());}
function officialDeepSeekOrigin(value) {
    try {const url=new URL(String(value||'').trim());return url.protocol==='https:'&&url.hostname==='api.deepseek.com'&&!url.port&&!url.username&&!url.password&&!url.search&&!url.hash;}
    catch{return false;}
}
function savedOfficialFlash(saved,model) {
    const profile=failureRecord(saved?.profile),route=failureRecord(saved?.route);if(!profile||!route||route.selected!=='openai'||route.source!=='deepseek'||profile.proxy)return false;
    const url=String(profile['api-url']||'').trim();return (!url||officialDeepSeekOrigin(url))&&officialFlashModel(model);
}
function savedCustomOfficialFlash(context,saved,model) {
    const {profile,route}=saved;
    if(route?.selected!=='openai'||route.source!=='custom'||profile?.proxy||!OFFICIAL_FLASH_MODELS.has(model))return false;
    if(!/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(String(profile?.['api-url']||'').trim()))return false;
    const current=context?.chatCompletionSettings;
    // SillyTavern parses the request's custom body string itself; never replace existing JSON/YAML.
    return ![profile['custom-include-body'],profile['custom-exclude-body'],profile.custom_include_body,profile.custom_exclude_body,
        current?.custom_include_body,current?.custom_exclude_body].some(value=>value!=null&&(typeof value!=='string'||value.trim()!==''));
}
function currentOfficialFlash(context,model) {
    const settings=failureRecord(context?.chatCompletionSettings);
    return context?.mainApi==='openai'&&settings?.chat_completion_source==='deepseek'&&!settings.reverse_proxy&&officialFlashModel(model);
}
function currentModel(context,openai) {try{return context?.getChatCompletionModel?.()||openai?.getChatCompletionModel?.()||'';}catch{return '';}}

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
    return withSmartDeadline({maxTokens:SMART_DEFAULTS.maxTokens,timeoutMs:SMART_DEFAULTS.timeoutSeconds*1000},request=>sendCustomPrompt(connection,prompt,fetcher,selectedModel,request));
}
async function sendCustomPrompt(connection,prompt,fetcher,selectedModel,{maxTokens,signal,check},preserveEnvelope=false) {
    const endpoint=customEndpoint(connection?.url);
    const model=String(selectedModel || connection?.model || '').trim(), key=String(connection?.key || '').trim();
    if (!model || !key) throw new Error('请填写模型和 API 密钥');
    const body={model,messages:[{role:'user',content:prompt}],max_tokens:maxTokens,stream:false};
    if(officialDeepSeekOrigin(connection?.url)&&officialFlashModel(model))body.thinking={type:'disabled'};
    const init={
        method:'POST', mode:'cors', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer', cache:'no-store',
        headers:{'Content-Type':'application/json','Authorization':`Bearer ${key}`},body:JSON.stringify(body),signal,
    };
    check();
    let response;
    try { response=await fetcher(endpoint,init); }
    catch {
        throw new Error('独立接口连接失败；请检查地址、网络与浏览器跨域设置。不会改用酒馆主连接。');
    }
    check();
    if (!response.ok) throw new Error(`独立接口请求失败（HTTP ${Number(response.status) || 0}）；不会改用酒馆主连接。`);
    let data;
    try { data=await response.json(); } catch { throw new Error('独立接口返回的内容无法读取'); }
    check();
    rejectResponseFailure(data);
    if(preserveEnvelope)return data;
    if(explicitTruncation(data))throw smartFailureError(null,'truncated');
    const content=data?.choices?.[0]?.message?.content ?? data?.content;
    if(typeof content==='string')return content;
    if(Object.hasOwn(data,'content')||Array.isArray(data?.choices)||recognitionObject(data))return data;
    throw new Error('独立接口未返回可识别的文本');
}
const shortField=v=>typeof v==='string'?v.trim().replace(/\s+/g,' ').slice(0,80):'';
const temperatureField=v=>typeof v==='number'&&Number.isFinite(v)&&v>=-90&&v<=60?v:null;
function regionResults(value,proofs) {
    if(!Array.isArray(value))return [];
    const found=new Map();
    for(const item of value.slice(0,24)) {
        if(!item||typeof item!=='object')continue;
        const r={region:shortField(item.region),place:shortField(item.place),room:shortField(item.room),
            weather:normalizeWeatherFact(item.weather)||smartWeatherFact(shortField(item.weather)),temperature:temperatureField(item.temperature)};
        // “窗外”描述观察位置，不能因此丢掉有原句支持的天候或凭空换城市。
        if(/^(?:窗外|屋外|户外|室外|外面|当前场景|当地|本地|未知|不明|未提及|null)$/i.test(r.region))r.region='';
        // 模型把家里、卧室、被窝这类室内说法填成地区时，挪到场所，不当地区显示
        if(r.region&&/家|卧室|被窝|床|房间|屋|室|厅|宿舍|寝|窝/.test(r.region)&&!/(?:省|市|城|州|郡|县|镇|村|岛|国|都|京|港|区|旗|盟)$/.test(r.region)){r.place||=r.region;r.region='';}
        const indoor=temperatureField(item.indoorTemperature);
        if(indoor!==null)r.indoorTemperature=indoor;
        if(!r.region&&!r.place&&!r.room&&!r.weather&&r.temperature===null&&indoor===null)continue;
        const key=r.region?'region:'+r.region.toLowerCase():'scene:'+r.place+'|'+r.room;
        if(!found.has(key)){
            found.set(key,r);
            if(r.weather&&proofs)proofs.set(r,item.weatherEvidence);
        }
        else {
            const old=found.get(key);
            const samePlace=(!old.place||!r.place||old.place===r.place)&&(!old.room||!r.room||old.room===r.room);
            if(samePlace) {
                old.place||=r.place;old.room||=r.room;
                if(!old.weather&&r.weather){old.weather=r.weather;proofs?.set(old,item.weatherEvidence);}
                old.temperature??=r.temperature;
                if(old.indoorTemperature==null&&indoor!==null)old.indoorTemperature=indoor;
            }
        }
        if(found.size>=12)break;
    }
    return [...found.values()];
}
// New regional results require current-scene evidence in the sent excerpt.
function supportedRegions(regions,messages,player='',proofs) {
    const ignored=/回忆|回想|想起|曾经|从前|以前|往事|梦见|梦中|梦里|梦境|梦到|做梦|电话|通话|视频|短信|计划|打算|准备|明天|明日|后天|将来|预计|预报|预测|示例|例如|假设|假如|如果|听说|据说|提到|谈到|聊起|新闻|报道|想去|可能|也许/;
    const away=/回忆|回想|想起|曾经|从前|以前|往事|梦见|梦中|梦里|梦境|梦到|做梦|电话|通话|视频|短信|计划|打算|准备|明天|明日|后天|将来|预计|预报|预测|示例|例如|假设|假如|如果|听说|据说|提到|谈到|聊起|新闻|报道|想去|可能|也许|另一边|那边|异地|对面|他那里|她那里|远在|远方|那座城|别处/;
    const resumeScene=/^\s*(?:回到(?:现实|眼前|当前|现场|这里)?|现在回到|此刻|眼下|此时|当前场景|画面回到|镜头回到|我这边|这里却|转回|回过神来)/;
    const clauses=[],flow=[];
    for(const m of messages){
        const lines=String(m.mes||'')
            .replace(/<!--[\s\S]*?-->|\x60{3}[\s\S]*?\x60{3}|~~~[\s\S]*?~~~/g,'')
            .replace(/<(GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL|think|thinking|analysis|draft|character_card|world_info|lorebook|system|developer|examples?)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi,'')
            .replace(/<[^>]*>/g,'\n').split(/[。！？!?；;\n]+/).map(x=>x.trim()).filter(Boolean);
        for(const line of lines){
            if(/^\s*(?:NEXT|CAL|GM笔记|示例|例子)\s*[｜|：:]/i.test(line)){flow.push(null);continue;}
            if(!ignored.test(line)){clauses.push(line);flow.push(line);continue;}
            // “窗外小雨，他准备出门”只排除后半句。电话、梦、计划后的内容须明确回到眼前才接回。
            let isAway=false;
            const kept=line.split(/[，,]/).filter(part=>{
                if(ignored.test(part)){
                    if(/回忆|回想|想起|曾经|从前|以前|往事|梦|电话|通话|视频|短信|计划|明天|明日|后天|将来|预报|预测|假设|假如|如果|新闻|报道|示例|例如/.test(part))isAway=true;
                    return false;
                }
                if(/^\s*(?:此刻|眼下|现在|此时|回到现实|当前场景|我这边|这里却)/.test(part))isAway=false;
                return !isAway;
            }).join('，');
            if(kept){clauses.push(kept);flow.push(kept);}else flow.push(null);
        }
    }
    const knownCities=text=>[...String(text||'').matchAll(new RegExp(cityPattern.source,'gi'))].map(m=>m[0].toLowerCase());
    const supported=regions.flatMap(r=>{
        const anchor=r.region||r.place||r.room;
        const proof=proofs.get(r);
        const quote=typeof proof==='string'?proof.trim().replace(/[。！？!?；;]+$/,''):'';
        const otherRegion=s=>regions.some(o=>o!==r&&o.region&&o.region!==r.region&&s.includes(o.region));
        const boundary=s=>!s||away.test(s)||otherRegion(s)||(!!r.region&&knownCities(s).some(city=>city!==r.region.toLowerCase()));
        const anchorEvidence=s=>{
            const at=s.indexOf(anchor);
            if(at<0)return false;
            if(!r.region)return true;
            const before=s.slice(0,at).trimEnd(),after=s.slice(at+anchor.length);
            return /(?:在|位于|身处|来到|抵达|回到|进入|地点[:：]|地区[:：]|城市[:：]|NOW[｜|:：]|场景[｜|:：]|[｜|])$/i.test(before)
                ||(!before&&/^(?:(?:今天|今日|当前|现在|此刻|正在)\s*)?(?:[·｜|，,]|的?天气|气温|下(?:着|起了?)?[雨雪]|晴|阴|多云|雨|雪|雾)/.test(after))
                ||/(?:NOW|地点|位置|所在地|场景|地区|城市)\s*[｜|:：]/i.test(s);
        };
        let evidence=[];
        if(anchor){
            const anchors=flow.map((s,i)=>s&&!boundary(s)&&anchorEvidence(s)?i:-1).filter(i=>i>=0);
            const seen=new Set();
            for(const index of anchors){
                let lo=index,hi=index;
                while(lo>0&&!boundary(flow[lo-1]))lo--;
                while(hi+1<flow.length){
                    const next=flow[hi+1];
                    if(next&&!boundary(next)){hi++;continue;}
                    let resumeAt=-1;
                    for(let j=hi+1;j<flow.length;j++){
                        const item=flow[j];
                        if(!item)continue;
                        if(!boundary(item)&&resumeScene.test(item)){resumeAt=j;break;}
                    }
                    if(resumeAt<0)break;
                    hi=resumeAt;
                }
                for(let i=lo;i<=hi;i++)if(flow[i]&&!boundary(flow[i])&&!seen.has(i)){seen.add(i);evidence.push(flow[i]);}
            }
        }else{
            evidence=clauses.filter(s=>!boundary(s)&&(/天气|气温|温度|室温|室外|室内|晴|阴|雨|雪|雾|多云|℃|°\s*c/i.test(s)||(quote&&s.includes(quote))));
        }
        if(!evidence.length){
            // 只在原句能独立证明当前场景时保留天气，不把未知/异地的地名强行带入。
            if(!r.weather||!quote||regions.length!==1||!anchor)return [];
            const local=clauses.find(s=>!boundary(s)&&withoutIncidentalSky(s).includes(quote)
                &&(!s.includes(anchor)||/(?:我这边|我这里|当前场景|眼前|此地|本地)/.test(s)));
            if(!local)return [];
            evidence=[local];r={...r,region:'',place:'',room:''};
        }
        const expanded=[...new Set(evidence)];
        for(const s of evidence) {
            const next=clauses[clauses.indexOf(s)+1];
            if(next&&!boundary(next)&&!expanded.includes(next)&&(/^\s*(?:天气|气温|室外|室内|屋内|室温|温度)\s*[：:，,]?\s*/.test(next)
                ||(quote&&next.includes(quote)&&/^(?:窗外|屋外|外面|天空|头顶|抬头|推窗|此刻|眼下)/.test(next))))expanded.push(next);
        }
        const joined=expanded.join('｜');
        const place=r.place&&joined.includes(r.place)?r.place:'',room=r.room&&joined.includes(r.room)?r.room:'';
        // 新格式核对原文证据而非要求结论逐字出现。未提供证据的老格式保留原有直引校验。
        const weather=r.weather&&expanded.some(line=>{
            const s=withoutIncidentalSky(line).replace(/(?:没(?:有)?|并未|不再|不)(?:在|正)?(?:下|飘)?(?:雨|雪)|(?:仿佛|好像|似乎|说不定)要?下(?:雨|雪)/g,' ');
            if(proof!=null)return quote&&s.includes(quote)
                && !/^(?:傍晚暮色|清晨|傍晚|暮色|夜色|黄昏|夕阳西下)$/.test(quote);
            return s.includes(r.weather)||(/^(晴|阴|雨|雪|雾|多云)(?:天|朗)?$/.test(r.weather)&&s.includes(r.weather.replace(/天$|朗$/,'')));
        })?r.weather:null;
        let temperatureOk=false,indoorOk=false;
        for(const s of expanded){const found=supportsTemperatureReadings(s,r.temperature,r.indoorTemperature);temperatureOk||=found.temperature;indoorOk||=found.indoorTemperature;if(temperatureOk&&indoorOk)break;}
        const temperature=temperatureOk?r.temperature:null;
        const indoor=indoorOk?r.indoorTemperature:null;
        if(!r.region&&!place&&!room&&!weather&&temperature===null&&indoor===null)return [];
        return [{region:r.region,place,room,weather,temperature,...(indoor!==null?{indoorTemperature:indoor}:{})}];
    });
    if(supported.length<2)return supported;
    // Some models still return several cities. Prefer the labelled scene or player over reply order.
    let own=null;
    for(const clause of [...clauses].reverse())for(const item of supported){
        const at=item.region?clause.indexOf(item.region):-1;if(at<0)continue;
        const prefix=clause.slice(0,at).trimEnd();
        if(/(?:NOW[｜|:：]|(?:场景|地点|位置|地区|城市)[｜|:：])$/i.test(prefix))return [item];
        const actor=prefix.replace(/(?:正在|身处|抵达|来到|回到|在)$/,'');
        if(!own&&((player&&actor.endsWith(player))||/(?:我|你|我们|玩家)$/.test(actor)))own=item;
    }
    return [own||supported[0]];
}
// 亲密事实与受孕机会分开；缺少新字段仍可由本地核实。
function intimacyResult(value) {
    if(!value || typeof value!=='object' || Array.isArray(value) || typeof value.happened!=='boolean')return {invalid:true};
    const protection=value.protection==='yes'||value.protection===true?true:value.protection==='no'||value.protection===false?false:null;
    return {happened:value.happened,protection,dream:value.dream===true,...(typeof value.conceptionOpportunity==='boolean'?{conceptionOpportunity:value.conceptionOpportunity}:{})};
}
const DATE_EVIDENCE_KINDS=new Set(['exact','month_day','season','relative','none']);
function reportedDateEvidence(value) {
    if(!value || typeof value!=='object' || Array.isArray(value) || !DATE_EVIDENCE_KINDS.has(value.kind))return {kind:'none',value:null};
    return {kind:value.kind,value:typeof value.value==='string'?value.value.trim().replace(/\s+/g,' ').slice(0,32):null};
}
const RESPONSE_THOUGHT_TAGS='think|thinking|reasoning|analysis|thought|thoughts|思考|思维链';
const REASONING_BLOCK_TYPES=new Set(['thinking','reasoning','analysis','thought','thoughts','redacted_thinking']);
function auxiliaryContent(value) {
    if(typeof value==='string')return !!value.trim();
    return Array.isArray(value)&&value.some(item=>typeof item==='string'?!!item.trim():!!failureRecord(item));
}
function contentParts(value,accept=recognitionObject) {
    if(value==null)return {known:true,text:'',reasoning:false,structured:null};
    if(typeof value==='string')return {known:true,text:value,reasoning:false,structured:null};
    if(accept(value))return {known:true,text:'',reasoning:false,structured:value};
    if(!Array.isArray(value))return {known:false,text:'',reasoning:false,structured:null};
    const text=[];let reasoning=false,known=true;
    for(const block of value) {
        if(typeof block==='string'){text.push(block);continue;}
        const item=failureRecord(block);if(!item){known=false;continue;}
        const type=String(item.type||'').toLowerCase();
        if(REASONING_BLOCK_TYPES.has(type)||(!type&&(Object.hasOwn(item,'thinking')||Object.hasOwn(item,'reasoning_content')))){reasoning=true;continue;}
        if(type&&type!=='text'&&type!=='output_text'){known=false;continue;}
        const part=typeof item.text==='string'?item.text:typeof item.text?.value==='string'?item.text.value:null;
        if(part===null){known=false;continue;}text.push(part);
    }
    return {known,text:text.join('\n'),reasoning,structured:null};
}
const hasReasoning=value=>auxiliaryContent(value.reasoning_content)||auxiliaryContent(value.reasoning);
function officialReply(raw,accept=recognitionObject) {
    if(typeof raw==='string')return {kind:'text',text:raw};
    if(accept(raw))return {kind:'object',value:raw};
    const data=failureRecord(raw);if(!data)return raw==null?{kind:'empty'}:{kind:'malformed'};
    const sources=new Map();let reasoning=hasReasoning(data),envelope=Object.hasOwn(data,'reasoning_content')||Object.hasOwn(data,'reasoning'),malformed=false,extraChoice=false;
    const add=(value,laterChoice=false)=>{
        envelope=true;const part=contentParts(value,accept);reasoning ||= part.reasoning;if(!part.known)malformed=true;
        if(part.structured){let key;try{key='o:'+JSON.stringify(part.structured);}catch{malformed=true;return;}if(laterChoice)extraChoice=true;sources.set(key,{kind:'object',value:part.structured});}
        else if(part.text.trim()){if(laterChoice)extraChoice=true;sources.set('t:'+part.text,{kind:'text',text:part.text});}
    };
    if(Object.hasOwn(data,'content'))add(data.content);
    const directMessage=failureRecord(data.message);if(directMessage){envelope=true;reasoning ||= hasReasoning(directMessage);if(Object.hasOwn(directMessage,'content'))add(directMessage.content);}
    if(Object.hasOwn(data,'choices')&&!Array.isArray(data.choices))malformed=true;
    if(Array.isArray(data.choices))envelope=true;
    for(const [index,choiceValue] of (Array.isArray(data.choices)?data.choices:[]).entries()) {
        envelope=true;const choice=failureRecord(choiceValue);if(!choice){malformed=true;continue;}
        const message=failureRecord(choice.message);if(message){reasoning ||= hasReasoning(message);if(Object.hasOwn(message,'content'))add(message.content,index>0);else if(Object.hasOwn(choice,'text'))add(choice.text,index>0);}
        else if(Object.hasOwn(choice,'text'))add(choice.text,index>0);else malformed=true;
    }
    if(extraChoice||sources.size>1)return {kind:'ambiguous'};
    if(sources.size===1&&!malformed)return {...[...sources.values()][0],reasoning};
    if(malformed)return {kind:'malformed'};
    return envelope?{kind:'empty',reasoning}:{kind:'malformed'};
}
function cleanReplyText(value) {
    const tags=RESPONSE_THOUGHT_TAGS;let reasoning=false;
    const removeThought=()=>{reasoning=true;return '\n';};
    const text=String(value||'').replace(/^\uFEFF/,'').replace(/<!--[\s\S]*?-->/g,'\n')
        .replace(/```(?:think|thinking|reasoning|analysis|thoughts?)\b[^\n]*(?:\n[\s\S]*?(?:```|$)|$)/gi,removeThought)
        .replace(new RegExp(`<(${tags})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1\\s*>`,'gi'),removeThought)
        .replace(new RegExp(`<(?:${tags})(?:\\s[^>]*)?>[\\s\\S]*$`,'gi'),removeThought)
        .replace(/```(?:json)?\s*/gi,'\n').trim();
    return {text,reasoning};
}
function jsonObjects(text) {
    const found=[];let start=-1,depth=0,arrays=0,lastField=-1,string=false,escape=false;
    for(let i=0;i<text.length;i++) {
        const char=text[i];
        if(depth===0){if(char==='{'){start=i;depth=1;arrays=0;lastField=-1;string=false;escape=false;}continue;}
        if(string){if(escape)escape=false;else if(char==='\\')escape=true;else if(char==='"')string=false;continue;}
        if(char==='"'){string=true;continue;}
        if(char==='[')arrays++;
        if(char===']')arrays--;
        if(char===','&&depth===1&&arrays===0)lastField=i;
        if(char==='{')depth++;else if(char==='}'&&--depth===0){found.push(text.slice(start,i+1));start=-1;}
    }
    // 只能取完整结束、后面已经出现分隔逗号的顶层字段，不补猜被截断的字符串或数组。
    const completeFields=start>=0&&lastField>start?text.slice(start,lastField)+'}':null;
    return {found,incomplete:depth!==0||string,completeFields};
}
function emptyOfficialReply(reasoning) {
    const error=smartFailureError(null,'emptyReply');
    if(reasoning)Object.defineProperty(error,'reasoningOnly',{value:true});
    return error;
}
function parseOfficialObject(raw,accept,{allowEmptyObject=false,checks=null}={}) {
    rejectResponseFailure(raw);
    const cut=explicitTruncation(raw);
    if(cut&&!checks)throw smartFailureError(null,'truncated');
    const reply=officialReply(raw,accept);let data;
    if(reply.kind==='object')data=reply.value;
    else if(reply.kind==='empty')throw emptyOfficialReply(reply.reasoning);
    else if(reply.kind!=='text')throw smartFailureError(null,'format');
    else {
        const {text,reasoning}=cleanReplyText(reply.text);if(canonicalServerBody(text))throw smartFailureError(text);if(!text)throw emptyOfficialReply(reply.reasoning||reasoning);
        const candidates=jsonObjects(text);
        const invalid=()=>smartFailureError(null,cut?'truncated':'format');
        if(candidates.incomplete){
            if(!checks||!candidates.completeFields||candidates.found.length)throw invalid();
            candidates.found.push(candidates.completeFields);
            checks.partial=true;
        }
        const recognized=[];
        for(const block of candidates.found){
            let obj;try{obj=JSON.parse(block);}catch{throw invalid();}
            rejectResponseFailure(obj);
            if(accept(obj)||(allowEmptyObject&&candidates.found.length===1&&!Object.keys(obj).length))recognized.push(obj);
        }
        if(recognized.length!==1)throw invalid();
        data=recognized[0];
    }
    rejectResponseFailure(data);
    if(cut||explicitTruncation(data)){
        if(!checks)throw smartFailureError(null,'truncated');
        checks.partial=true;
    }
    if(!failureRecord(data)||(!accept(data)&&!(allowEmptyObject&&Object.keys(data).length===0)))throw smartFailureError(null,'format');
    return data;
}
const EVENT_EDGE=/^[\s"'“”‘’「」『』《》〈〉【】\[\]（）(){}，,。.!！?？;；:：、~～—\-_*]+|[\s"'“”‘’「」『』《》〈〉【】\[\]（）(){}，,。.!！?？;；:：、~～—\-_*]+$/g;
function eventText(value){return String(value||'').replace(/\s+/g,' ').trim();}
function eventEvidenceCore(value){return eventText(value).replace(EVENT_EDGE,'').trim();}
function verifiedSmartEvent(event,latestText) {
    const text=eventText(latestText),evidence=eventEvidenceCore(event?.evidence);
    if(!evidence)return false;
    const at=text.indexOf(evidence);
    if(at<0)return false;
    const clauseSep=/[，,。！？!?；;]/;
    let cs=at,ce=at+evidence.length;
    while(cs>0&&!clauseSep.test(text[cs-1]))cs--;
    while(ce<text.length&&!clauseSep.test(text[ce]))ce++;
    if(ce<text.length&&/[。！？!?；;]/.test(text[ce]))ce++;
    const clause=text.slice(cs,ce).trim();
    if(!clause)return false;
    const clauseAt=at-cs,before=clause.slice(0,clauseAt),after=clause.slice(clauseAt+evidence.length);
    // 只在证据指代的子句内核对直接否定、未发生、计划/过去/虚构或疑问，不对整句做词表否决。
    if(/(?:电影(?:里|中|剧情|故事|片段|台词)|影片(?:里|中|剧情|故事|片段|台词)|电视(?:里|中|剧)|小说(?:里|中)|书(?:里|中)|故事(?:里|中)|游戏(?:里|中)|梦里|梦中|虚构|戏里|剧中|新闻(?:里|中)|传说|据说|听说|讨论|议论|聊起|说起|谈到|提到)[^，,。！？!?；;]{0,8}$/.test(before))return false;
    if(/(?:以前|曾经|从前|当年|那次|上一回|过去|回忆|想起|记得|往事)[^，,。！？!?；;]{0,8}$/.test(before))return false;
    if(/(?:准备|打算|计划|想要|将要|即将|明天|明日|后天|下次|未来|将来|预计|预报|如果|假如|假设|要是|幻想|梦见|梦到|问(?:道)?|是否|难道)[^，,。！？!?；;]{0,8}$/.test(before))return false;
    if(/(?:不是|并非|不算|算不上|并没有|并未|从未|不曾|未曾|尚未|哪有|哪有什么)[^，,。！？!?；;]{0,10}$/.test(before))return false;
    if(/(?:没有|没|未)过?$/.test(before))return false;
    if(/(?:没有|没|未)(?:发生|进行|举办|有过|成为|开始)/.test(before))return false;
    const sentenceTail=text.slice(at+evidence.length);
    const stop=sentenceTail.search(/[。！？!?]/);
    const tail=stop>=0?sentenceTail.slice(0,stop+1):sentenceTail;
    if(/[？?]/.test(tail)||/吗(?:[？?。！!]?)$/.test(clause)||/[？?]$/.test(clause)||/^(?:并)?(?:不是真的|是假的|不存在|并未发生|没有发生|没发生|才怪)[。！？!?；;]?$/.test(after))return false;
    if(event.type==='first_meet')return /(?:初次|第一次|首次|头一次)[^。]{0,10}(?:见面|相遇|相识|遇见|碰面)|初见|初次见面|初次相识/.test(clause);
    if(event.type==='first_date')return /(?:初次|第一次|首次|头一次)[^。]{0,10}约会|初次约会|首次约会/.test(clause);
    if(event.type==='relationship')return /(?:从今天起|从今天开始|今天起|现在起|正式|开始|已经|确定|确立|成为)[^。]{0,10}(?:交往|恋爱|恋人|情侣|女朋友|男朋友|女友|男友|在一起)|(?:你|我|他|她|两人|我们|他们)(?:现在|已经|就)?是[^。]{0,6}(?:女朋友|男朋友|女友|男友|恋人|情侣)了?|成为(?:情侣|男女朋友|恋人)|情侣关系|恋爱关系|相恋|在一起了/.test(clause);
    if(event.type==='anniversary')return /(?:纪念|周年|满[^。]{0,4}年|第[^。]{0,4}年)/.test(clause);
    if(event.type==='other'||event.type==='birthday')return true;
    return false;
}
function smartStoryTime(value) {
    if(typeof value!=='string')return null;
    const text=value.trim().slice(0,32);
    if(!text)return null;
    return parseSceneClock(text)||null;
}
function supportedStoryTime(messages,time) {
    if(!time)return false;
    const visible=(Array.isArray(messages)?messages:[]).map(m=>String(m?.mes||'')
        .replace(/<(?:NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:NEXT|CAL)\s*>/gi,'\n')
        .replace(/(?:^|\n)\s*(?:NEXT|CAL)\s*[｜|：:][^\n]*/gi,'\n')
        .replace(/(?:[｜|，,]\s*)(?:NEXT|CAL)\s*[｜|：:][^\n]*/gi,' ')
    ).join('\n');
    for(const match of visible.matchAll(/(?:[01]?\d|2[0-3]):[0-5]\d|[子丑寅卯辰巳午未申酉戌亥]时(?:初|正|[一二三四]刻)?/g)){
        const token=match[0];
        if(parseSceneClock(token)!==time)continue;
        const before=visible.slice(0,match.index).split(/[。！？!?；;\n]/).at(-1);
        const after=visible.slice(match.index+token.length).split(/[。！？!?；;\n]/)[0];
        if(/(?:明天|明日|后天|次日|翌日|未来|将来|预报|预计|计划|打算|如果|假如|梦里|梦境)/.test(before+after))continue;
        return true;
    }
    return false;
}
export function parseSmartResult(raw,checks=null) {
    const data=parseOfficialObject(raw,recognitionObject,{allowEmptyObject:true,checks});
    if(checks&&Array.isArray(data.weatherRegions)&&data.weatherRegions.length===1){
        const item=data.weatherRegions[0];
        if(item?.weather===null&&item.weatherEvidence==null)checks.absent=item;
    }
    const parsed={ ...(Array.isArray(data.weatherRegions)?{weatherRegions:regionResults(data.weatherRegions,checks?.proofs)}:{}), ...(Object.hasOwn(data,'intimacy')?{intimacy:intimacyResult(data.intimacy)}:{}), storyDate:validDate(data.storyDate)?data.storyDate:null, ...(Object.hasOwn(data,'storyTime')?{storyTime:smartStoryTime(data.storyTime)}:{}), events:Array.isArray(data.events)?data.events.filter(e=>validDate(e?.date)&&typeof e.title==='string'&&e.title.trim()).map(e=>{const item={id:`smart-${fingerprint(`${e.type}|${e.title}|${e.date}`)}`,title:e.title,date:e.date,type:['first_meet','first_date','relationship','birthday','anniversary','other'].includes(e.type)?e.type:'other',source:'auto'};if(typeof e.evidence==='string'&&e.evidence.trim())Object.defineProperty(item,'evidence',{value:e.evidence.trim(),enumerable:false});return item;}):[], weatherPeople:Array.isArray(data.weatherPeople)?data.weatherPeople.filter(p=>p&&typeof p.name==='string').slice(0,12).map(p=>({name:p.name.slice(0,80),region:typeof p.region==='string'?p.region.slice(0,80):'',place:typeof p.place==='string'?p.place.slice(0,80):'',room:typeof p.room==='string'?p.room.slice(0,80):'',weather:normalizeWeatherFact(p.weather)||smartWeatherFact(p.weather),temperature:typeof p.temperature==='number'&&Number.isFinite(p.temperature)&&p.temperature>=-90&&p.temperature<=60?p.temperature:null})):[] };
    if(checks?.partial)parsed.partial=true;
    Object.defineProperty(parsed,'dateEvidence',{value:reportedDateEvidence(data.dateEvidence),enumerable:false});
    if(Object.hasOwn(data,'playerIntimacy'))Object.defineProperty(parsed,'playerIntimacy',{value:intimacyResult(data.playerIntimacy),configurable:true,enumerable:false});
    return parsed;
}
let pending=false;
// 固定只读当前一轮：一条玩家输入及其后的角色回复；开场白和连续角色回复按同一实际轮处理。
// 先剔除思考、草稿、注释、审查和计划类的块，保留正文和日期、地点、天气；不整条去标签。
const PRIVATE_TAGS='think|thinking|reasoning|reason|thought|thoughts|analysis|draft|scratchpad|review|critique|plan|planning|思考|思维链|推理|分析|草稿|内心草稿|审查|自检|计划|GM笔记|GM暗线|GM调度|NEXT|CAL';
const PRIVATE_OPEN=`<(?:${PRIVATE_TAGS})(?:\\s[^<>]*?)?(?<!\\/)>`;
const VISIBLE_START=String.raw`<(?:content|正文|story|status|state|scene|mise-en-scene|bbs_start|bbs_end|calendar|date-card|weather-card|状态栏|状态卡|场景卡|GM变量)(?=[\s>])|^[\t ]*(?:(?:NOW|日期|时间|地点|天气|气温)[\t ]*[｜|:：]|【[^\n】]*(?:\d{1,2}月\d{1,2}日|\d{4}-\d{2}-\d{2}|日期|天气|气温))`;
// Prefer the explicit closer; recover recognizable visible sections only for unclosed blocks.
const PRIVATE_TAIL=String.raw`[\s\S]*?(?=${VISIBLE_START}|(?![\s\S]))`;
const PRIVATE_BLOCKS=new RegExp([
    `<!--[\\s\\S]*?-->|<!--${PRIVATE_TAIL}`,
    `<(${PRIVATE_TAGS})(?:\\s[^<>]*?)?(?<!\\/)>[\\s\\S]*?<\\/\\1\\s*>`,
    `<(?:${PRIVATE_TAGS})(?:\\s[^<>]*?)?\\s*\\/>|${PRIVATE_OPEN}${PRIVATE_TAIL}`,
    "^[\\t ]*(`{3,}|~{3,})[\\t ]*(?:"+PRIVATE_TAGS+")(?=[\\t \\r\\n]|$)[^\\n]*(?:\\n[\\s\\S]*?^[\\t ]*\\2[\\t ]*(?=\\r?$)|"+PRIVATE_TAIL+")",
].join('|'),'gim');
export function cleanForSmart(text) {
    const cleaned=String(text || '').replace(PRIVATE_BLOCKS,'\n')
        .replace(/\n{3,}/g, '\n\n').trim();
    // An empty display wrapper around a removed draft is not a role reply.
    return cleaned.replace(/<\/?[\w\p{L}][^<>]*>/gu,'').trim()?cleaned:'';
}
function currentSmartRound(messages) {
    const list = Array.isArray(messages) ? messages : [];
    // Find the boundary by role, without touching older message text (even if the last player input is empty).
    let start = 0;
    for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]?.is_user && !list[i].is_system) { start = i; break; }
    }
    const current = [];
    let latestReply=null,hasRoleReply=false;
    for (let i = start; i < list.length; i++) {
        const message = list[i];
        if (!message || message.is_system) continue;
        const raw=message.mes,mes=typeof raw==='string'?cleanForSmart(raw):'';
        const cleaned=mes?{ ...message, mes }:null;
        if (!message.is_user) {latestReply=cleaned;hasRoleReply=true;}
        if (cleaned) current.push(cleaned);
    }
    return {current,latestReply,hasRoleReply};
}
const SMART_SEPARATOR='\n---\n', SMART_TRUNCATION_NOTE='（当前一轮太长，只保留了后面部分）\n';
function limitSmartRound({current,latestReply},{inputChars}) {
    const truncated=current.reduce((total,m)=>total+m.mes.length,0)>inputChars;
    const recent=[];
    let inputSent=0,hasLatestReply=false,left=inputChars;
    for (let i=current.length-1;i>=0&&left>0;i--) {
        const message=current[i],offset=Math.max(0,message.mes.length-left);
        // Don't send a dangling low surrogate when cutting through a supplementary character.
        const text=message.mes.slice(offset).replace(/^[\uDC00-\uDFFF]/,'');
        if (text) {
            recent.push(offset?{...message,mes:text}:message);inputSent+=text.length;
            if(message===latestReply)hasLatestReply=true;
        }
        if(offset)break;
        left-=text.length;
    }
    recent.reverse();
    return { recent, excerpt: (truncated ? SMART_TRUNCATION_NOTE : '') + recent.map(m=>m.mes).join(SMART_SEPARATOR),
        budget:inputChars, omitted:0, truncated, rounds:1, inputChars:inputSent, hasLatestReply };
}
export function smartExcerpt(messages, settings = {}) {
    return limitSmartRound(currentSmartRound(messages),smartLimits(settings));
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
function validatedStoryDate(candidate,messages,context={},opening=null,evidence,local) {
    if(!validDate(candidate)||context?.locked===true)return null;
    if(evidence?.kind==='relative'){
        const baseDate=context?.reliable===true&&validDate(context.date)?context.date:openingExactDate(opening);
        if(!validDate(baseDate))return null;
        const computed=relativeDateFrom(baseDate,evidence.value);
        return validDate(computed)&&computed===candidate&&verifiedRelativeDate(messages,candidate,evidence.value,baseDate)?candidate:null;
    }
    let expected=local.date;
    if(context?.reliable===true&&validDate(context.date)) {
        if(local.kind==='relative')expected=context.date;
        else if(local.kind==='month_day'&&/^\d{2}-\d{2}$/.test(local.value||'')&&context.date.slice(5)===local.value)expected=context.date;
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
    if(expected===candidate)return candidate;
    if(local.kind==='exact'||!['exact','month_day'].includes(evidence?.kind))return null;
    const year=context.reliable&&validDate(context.date)?context.date.slice(0,4):openingYear(opening);
    return verifiedDateQuote(messages,candidate,evidence.value,year)?candidate:null;
}
// 日常和测试共用选路，每次只发一次，时间限制在构造宿主请求之前开始。
function sendSmartPrompt(context,settings,prompt,customConnection,openai,saved,{maxTokens,timeoutSeconds}) {
    return withSmartDeadline({maxTokens,timeoutMs:timeoutSeconds*1000},request=>sendSmartRoute(context,settings,prompt,customConnection,openai,saved,request));
}
async function sendSmartRoute(context,settings,prompt,customConnection,openai,saved,request) {
    const {maxTokens,signal,check}=request;
    const dispatch=send=>{check();return safeSmartRequest(send);};
    const id=settings.smartProfileId || '', selected=typeof settings.smartModels?.[id]==='string' ? settings.smartModels[id].trim() : '';
    if(id.startsWith(CUSTOM_PREFIX)) {
        if(!customConnection)throw new Error('独立接口不存在，请重新选择连接');
        return sendCustomPrompt(customConnection,prompt,globalThis.fetch,selected,request,true);
    }
    if(id) {
        if(!saved)throw new Error('无法确认已存连接，请重新选择');
        if(selected && saved.route?.selected==='textgenerationwebui' && !OVERRIDE_TEXT_TYPES.has(saved.route.type)) throw new Error('该连接类型不能可靠指定模型，请选择支持的连接');
        if(selected && saved.route?.selected==='openai' && !OVERRIDE_CHAT_SOURCES.has(saved.route.source))throw new Error('该连接类型不能可靠指定模型，请选择支持的连接');
        const override=selected?{model:selected}:{},requestOptions={stream:false,extractData:true,includePreset:false,includeInstruct:false,signal};
        const model=selected||saved.profile?.model;
        if(savedOfficialFlash(saved,model))override.include_reasoning=false;
        else if(savedCustomOfficialFlash(context,saved,model))override.custom_include_body=JSON.stringify({thinking:{type:'disabled'}});
        return dispatch(()=>context.ConnectionManagerRequestService.sendRequest(id,prompt,maxTokens,requestOptions,override));
    }
    let requestModel=selected;
    if(!requestModel) {
        const model=currentModel(context,openai),canUsePayload=currentOfficialFlash(context,model)&&typeof openai?.createGenerationParameters==='function'&&typeof context.ChatCompletionService?.sendRequest==='function';
        if(!canUsePayload)return dispatch(()=>context.generateRaw({prompt,responseLength:maxTokens}));
        requestModel=model;
    }
    if(context.mainApi==='textgenerationwebui') {
        const type=context.textCompletionSettings?.type;
        if(!OVERRIDE_TEXT_TYPES.has(type) || typeof context.getTextGenServer!=='function' || typeof context.TextCompletionService?.processRequest!=='function')throw new Error('当前连接不支持独立选择模型，请选用支持的连接');
        const server=context.getTextGenServer(type);
        try{const u=new URL(server);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw new Error();}catch{throw new Error('当前连接地址无效');}
        return dispatch(()=>context.TextCompletionService.processRequest({prompt,api_type:type,api_server:server,model:selected,max_tokens:maxTokens,stream:false},{},true));
    }
    if(context.mainApi!=='openai' || typeof openai?.createGenerationParameters!=='function' || typeof context.ChatCompletionService?.sendRequest!=='function') throw new Error('当前连接不支持独立选择模型，请选用已存连接或独立接口');
    const current=context.chatCompletionSettings;
    if(!current?.chat_completion_source)throw new Error('无法确认当前连接类型');
    if(!OVERRIDE_CHAT_SOURCES.has(current.chat_completion_source))throw new Error('当前连接类型不能可靠指定模型，请选用支持的连接');
    if(current.chat_completion_source==='custom' && (String(current.custom_include_body || '').trim() || String(current.custom_exclude_body || '').trim())) throw new Error('当前自定义连接使用了请求体覆盖，无法保证所选模型；请使用已存连接或独立接口');
    const disableReasoning=currentOfficialFlash(context,requestModel);
    const data=await safeSmartRequest(()=>{
        const snapshot=structuredClone(current);
        check();
        return openai.createGenerationParameters(snapshot,requestModel,'quiet',[{role:'user',content:prompt}]);
    });
    check(); // Parameter construction may resolve after the caller has already timed out.
    if(!data || typeof data!=='object')throw new Error('无法构造当前连接请求');
    data.model=requestModel;data.max_tokens=maxTokens;data.stream=false;data.enable_web_search=false;data.request_images=false;
    if(disableReasoning)data.include_reasoning=false;
    delete data.tools; delete data.tool_choice;
    return dispatch(()=>context.ChatCompletionService.sendRequest(data,true));
}
// 测试连接用的固定合成短文：不含任何聊天、卡设或人设
export const SMART_TEST_PROMPT='这是连接测试。只返回一个JSON对象，不要解释、代码框或思考过程：{"storyDate":"YYYY-MM-DD或null","events":[]}。剧情：\n2030年1月2日，晴。';
let testing=false;
/** 测试智能识别连接：ok＝连得上且能读出识别格式；format＝连得上但返回格式不对；failed＝请求失败。不写任何记录。 */
export async function testSmartConnection(context, settings, customConnection = null, openai = null, saved = null) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (testing) return { status: 'busy' };
    testing = true;
    try {
        let raw;
        try { raw = await sendSmartPrompt(context, settings, SMART_TEST_PROMPT, customConnection, openai, saved, {...smartLimits(settings),maxTokens:SMART_TEST_MAX_TOKENS}); }
        catch (error) { return {status:'failed',reason:smartFailureKind(error)}; }
        try { parseSmartResult(raw); return { status: 'ok' }; }
        catch (error) {const reason=smartFailureKind(error);return reason==='format'?{status:'format'}:{status:'failed',reason};}
    } finally { testing = false; }
}

export async function recognize(context, settings, messages, customConnection = null, openai = null, saved = null, weatherScope = null) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (pending) throw new Error('识别正在进行');
    const exclusive=settings.smartAutoEnabled===true;
    const limits=smartLimits(settings),round=currentSmartRound(messages);
    const intimacyOn=settings.intimacyRecord!==false;
    // 没收到过角色回复时保留手动识别本条玩家输入；有末条回复但只剩草稿时不回退。
    const playerOnly=!round.hasRoleReply&&round.current[0]?.is_user;
    const intimacyTarget=round.latestReply?'最后一条角色回复':playerOnly?'当前玩家输入（不是角色回复）':'';
    const eventsOn=settings.calendarEnabled!==false&&settings.anniversaries?.enabled!==false;
    const noReplyInstruction=round.latestReply||!eventsOn?'':' 当前一轮最后没有可用的角色回复，events 必须为空；不要把玩家输入或同轮较早的回复当成最后一条角色回复。';
    const askIntimacy=intimacyOn&&!!intimacyTarget;
    const intimacyInstruction=askIntimacy?`只判断${intimacyTarget}的 "intimacy"。当前玩家与角色在梦内明确发生性关系填 happened=true,dream=true；幻境、全息虚拟世界、意识空间或精神连接中明确发生也同样填。醒来或退出不抹掉场内已发生的事。现实明确发生填 happened=true,dream=false；同条也有现实中双方的新事件时优先填现实。普通剧本、副本或异世界不自动算特殊场景。同轮明示的双方假名可确认身份；双方互不认识或事后对白否认，不推翻旁白明确发生的事实。同轮叙事回到刚才的当场、由旁白明写发生仍算本轮；仅回忆、对白或转述旧事不算。第三人称的“他们、两人”指当前双方时照常判断。仅介绍身份、对白本身、回忆、计划、假设、示例、其他人物的事件、仅暗示或体液痕迹不算；旧事、仅谈论、只看设备或仅醒来回归也不算。protection 只按该次场景（梦内按梦内）判断：全程戴套、射在套内且套未破，填 yes；明确没有使用措施或套破损，填 no；避孕用品在场、买了或拿了不等于用了，未写明是否使用或未发生，填 unknown。是否计入由插件判。happened 判断本段是否实际发生性亲密，含手指、口部、外部接触和前戏；普通牵手拥抱接吻不计。conceptionOpportunity 单独判断：仅明确发生有受孕可能的实际性交或等价受孕行为时填 true；仅手指、口部、外部接触、前戏、动词指向手指或物品、仅有意图或猜测、明确未发生、不确定时填 false。不能因措施未写明、用了或没用就推断发生了性交；措施由 protection 判断，不预测怀孕。保留梦境与现实归属。`:'';
    const dateInstruction=`主时间线：storyDate 只填明确的 YYYY-MM-DD，否则 null。dateEvidence.kind 选 exact/month_day/season/relative/none，value 摘录本轮原文中的日期线索，无则 null。旧信、日记内的日期及“次日”等进展，以及生日、回忆、计划、梦境、示例和年龄学段，都不能作为今天或相对推进的证据。无当前时间证据时填 dateEvidence.kind=none；不得猜年份或把相对推进重复计算。${exclusive?'NOW 或状态栏中明写的日期、时刻、天气和室内外温度是当前场景字段，要一起提取，不要因为关注正文而漏读，也不要把它们当作无关标签忽略。storyTime 摘录本轮当前场景的剧情时刻（如 09:45 或原文时辰），没有明确时刻填 null；不要读取 NEXT/CAL、计划或未来时刻。':''}`;
    const eventInstruction='events 只写最后一条角色回复中新发生且明确写出的事件，否定、回忆、计划不算。每项填 title、date(YYYY-MM-DD)、type(first_meet/first_date/relationship/birthday/anniversary/other)、evidence（摘录最后一条角色回复中支持该事件的最短直接原文），生日标题写“姓名的生日”。必须保守：普通出行、巧合、称呼或一般相处不等于初见、首次约会或关系确立。没有直接明示的初见、首次约会、开始交往填 []，不得凭推断补事件。';
    const checkPlayer=intimacyOn&&weatherScope?.playerTurn===true&&round.current[0]?.is_user===true&&!!round.latestReply;
    const playerInstruction=checkPlayer?' 本轮以独立一行 --- 分隔。第一段是玩家输入，用 playerIntimacy 只判断该段明确发生的事；单纯介绍人物或假名填未发生。最后一段角色回复用 intimacy。同一事件多段复述时不重复记录；各段只按本段新明确的事实填未发生或发生。玩家段仅有非受孕性亲密时 playerIntimacy 可记 happened，但 conceptionOpportunity 为 false；角色回复后才首次明确有受孕机会时，intimacy 记该机会，playerIntimacy 保持原事实，不因是后段就当作复述而漏掉。':'';
    const win=limitSmartRound(round,limits);
    const currentEvidence=smartDateEvidence(win.recent);
    const opening=weatherScope?.openingTime,openingYearValue=openingYear(opening),contextYear=weatherScope?.dateContext?.reliable===true&&validDate(weatherScope?.dateContext?.date)?+weatherScope.dateContext.date.slice(0,4):null;
    const compatibleOpening=!openingYearValue||!contextYear||weatherScope?.dateContext?.reliable!==true||openingYearValue===contextYear;
    const useOpening=!!opening&&compatibleOpening&&currentEvidence.kind!=='exact'
        && (weatherScope?.dateContext?.reliable!==true||currentEvidence.kind==='relative'||currentEvidence.kind==='month_day');
    const openingInstruction=useOpening?` 开场时间约束（只用于校准，不是新事件）：${JSON.stringify(opening)}。`:'';
    const {recent,excerpt,inputChars,hasLatestReply}=win;
    if (!inputChars) throw new Error('没有可识别的聊天内容');
    const scopedNames=Array.isArray(weatherScope?.names)?weatherScope.names.filter(x=>typeof x==='string'&&x.trim()).slice(0,12):[];
    const weatherOn=settings.weatherEnabled!==false&&settings.weatherAuto!==false;
    const fixed=exclusive?null:fixedSceneFields(round.latestReply?.mes);
    const reliable=fixed?.reliable||{date:!!fixed?.date,region:!!fixed?.region,weather:!!fixed?.weather,temperature:fixed?.temperature!=null,indoorTemperature:fixed?.indoorTemperature!=null};
    const askDate=exclusive?true:!fixed?.date;
    const weatherMissing={};
    if(weatherOn){
        if(exclusive)Object.assign(weatherMissing,{region:'',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:null});
        else{
            if(!reliable.weather)Object.assign(weatherMissing,{weather:null,weatherEvidence:null});
            if(!reliable.temperature)weatherMissing.temperature=null;
            if(!reliable.indoorTemperature)weatherMissing.indoorTemperature=null;
        }
    }
    const includePlayer=checkPlayer&&recent[0]===round.current[0];
    // 固定 NOW 天气与温度齐全且本轮没有其他判断时，不单为缺失地区多发请求；已有请求时地区照常补足。
    const needRequest=askDate||eventsOn||askIntimacy||includePlayer||Object.keys(weatherMissing).length>0;
    const missing={};
    if(weatherOn){
        if(exclusive)Object.assign(missing,weatherMissing);
        else{
            if(!fixed?.region&&(!fixed||needRequest))missing.region='';
            Object.assign(missing,weatherMissing);
        }
    }
    const askWeather=Object.keys(missing).length>0;
    const weatherInstruction=askWeather?[
        exclusive?'weatherRegions 只填玩家当前场景的一条天候，按本轮清理后的原文（含 NOW）提取，不推算。NOW 或状态栏里明示的天气和室内外温度照实提取，不要当作噪声忽略。忽略异地、电话、回忆、梦、计划、预报、NEXT/CAL；不要把物品、人名、店名、书名、比喻或氛围词当天气。':'weatherRegions 只取玩家当前场景的一条天候，只补模板中的字段。按原文本轮事实提取，不推算。忽略异地、电话、回忆、梦、计划、预报和 NEXT/CAL。',
        'region' in missing?'地区不含人物和建筑，未写地名填空串。':'',
        'weather' in missing?'weather 优先填标准气象词（晴/阴/多云/小雨/中雨/大雨/暴雨/细雨/雪/雨夹雪/雨后等），不要把修饰语或多个词拼成长短语；weatherEvidence 摘录本轮原文依据，如万里无云→晴、细雨蒙蒙→细雨。时段、光照、氛围、人名、物品不算天气。没有天气事实时两项均填 null。':'',
        fixed&&askWeather?'固定状态栏里未明确标注或归属难分的读数，按语义判断是室内还是室外环境温度；只有当前场景的实测环境温度才填，不凭位置猜测。':'',
        'temperature' in missing?'temperature 填当前场景室外环境摄氏数值，不明填 null；不要把室内读数、体温、热饮食物水温、空调设定/出风口、范围或三位数尾数当室外。':'',
        'indoorTemperature' in missing?'indoorTemperature 填玩家所在室内环境摄氏数值；按语义识别明确室内空间或采暖/空调/恒温等情景的实测温度，不明填 null；不要把体温、热饮食物水温、空调设定/出风口、范围或三位数尾数当室温。':''
    ].join(''):'';
    const shape={};
    if(askDate)Object.assign(shape,{storyDate:null,dateEvidence:{kind:'none',value:null},...(exclusive?{storyTime:null}:{})});
    if(eventsOn)shape.events=[];
    if(askWeather)shape.weatherRegions=[missing];
    if(askIntimacy)shape.intimacy={happened:false,protection:'unknown',dream:false,conceptionOpportunity:false};
    if(includePlayer)shape.playerIntimacy=shape.intimacy;
    const prompt=[askDate?dateInstruction:'',askDate?openingInstruction:'',eventsOn?eventInstruction:'',weatherInstruction,intimacyInstruction,noReplyInstruction,includePlayer?playerInstruction:'',
        `只返回一个JSON对象，逐项填写，保留全部键，不加解释：${JSON.stringify(shape)}`,'剧情：\n'+excerpt].filter(Boolean).join('\n');
    const localOnly=!Object.keys(shape).length;
    if(!localOnly)weatherScope?.onExcerpt?.({inputChars,truncated:win.truncated});
    pending=true;
    try {
        const checks={proofs:new Map()};
        const parsed=localOnly?{localOnly:true,storyDate:null,events:[],weatherRegions:[],weatherPeople:[]}
            :parseSmartResult(await sendSmartPrompt(context,settings,prompt,customConnection,openai,saved,limits),checks);
        // 本地状态栏只用于本轮结果说明，不另存一套天气，也不把它当作模型的日期锚点。
        if(fixed)Object.defineProperty(parsed,'fixedScene',{value:fixed,enumerable:false});
        if(!includePlayer)delete parsed.playerIntimacy;
        const dateContext=weatherScope?.dateContext||{},modelStoryDate=parsed.storyDate;
        parsed.storyDate=askDate?validatedStoryDate(parsed.storyDate,recent,dateContext,useOpening?opening:null,parsed.dateEvidence,currentEvidence):null;
        const contextDate=dateContext.reliable===true&&validDate(dateContext.date)?dateContext.date:null;
        if(exclusive&&askDate&&!modelStoryDate&&!parsed.storyDate&&parsed.dateEvidence){
            const evidence=parsed.dateEvidence,knownYear=contextDate?+contextDate.slice(0,4):openingYearValue;
            if(evidence.kind==='relative'){
                const openingDate=openingExactDate(opening);
                const baseDate=contextDate||(validDate(openingDate)?openingDate:null);
                const candidate=relativeDateFrom(baseDate,evidence.value);
                if(validDate(candidate)&&verifiedRelativeDate(recent,candidate,evidence.value,baseDate)){
                    parsed.storyDate=candidate;
                    if(contextDate&&baseDate===contextDate&&dateContext.firstDate!==true)parsed.dateAnchor='date:'+baseDate;
                }
            }else if((evidence.kind==='month_day'||evidence.kind==='exact')&&knownYear){
                const candidate=evidenceDateFrom(evidence.value,knownYear);
                if(validDate(candidate)&&verifiedDateQuote(recent,candidate,evidence.value,knownYear)){
                    parsed.storyDate=candidate;
                    if(contextDate&&knownYear===+contextDate.slice(0,4)&&dateContext.firstDate!==true)parsed.dateAnchor='year:'+knownYear;
                }
            }
        }
        if(exclusive&&parsed.storyDate&&contextDate&&!parsed.dateAnchor&&parsed.dateEvidence&&dateContext.firstDate!==true){
            const evidence=parsed.dateEvidence;
            if(evidence.kind==='relative'&&verifiedRelativeDate(recent,parsed.storyDate,evidence.value,contextDate))parsed.dateAnchor='date:'+contextDate;
            else if(evidence.kind==='month_day'&&!/\d{4}/.test(String(evidence.value||''))&&verifiedDateQuote(recent,parsed.storyDate,evidence.value,+contextDate.slice(0,4)))parsed.dateAnchor='year:'+contextDate.slice(0,4);
        }
        if(exclusive&&Object.hasOwn(parsed,'storyTime')&&parsed.storyTime&&!supportedStoryTime(recent,parsed.storyTime))parsed.storyTime=null;
        const relativeDate=parsed.dateEvidence?.kind==='relative';
        if(parsed.storyDate&&modelStoryDate&&(relativeDate?false:(exclusive||currentEvidence.kind==='exact'||verifiedDateQuote(recent,parsed.storyDate,parsed.dateEvidence.value,null))))parsed.absoluteDate=true;
        // The model may summarize event titles, but needs a latest reply; birthdays still need local owner/date evidence.
        const latestReplyText=recent.at(-1)?.mes||'';
        parsed.events=eventsOn&&hasLatestReply?parsed.events.filter(event=>{
            if(event.type==='birthday')return hasBirthdayEvidence(recent,event,weatherScope?.identity || {})&&(!exclusive||verifiedSmartEvent(event,latestReplyText));
            if(exclusive)return verifiedSmartEvent(event,latestReplyText);
            return !contradictedEvent(recent.at(-1).mes,event.type);
        }):[];
        // 同一次生日已经确认，单独报出的切蛋糕、吹蜡烛等环节不再生成第二条纪念日。
        const birthdays=parsed.events.filter(e=>e.type==='birthday');
        if(birthdays.length)parsed.events=parsed.events.filter(e=>e.type!=='other'
            ||!birthdays.some(b=>b.date===e.date)
            ||!/^(?:两人|二人|他们|她们|双方)?(?:一起|共同)?(?:切(?:开|了)?(?:生日)?蛋糕|吹(?:灭|了)?(?:生日)?蜡烛|唱(?:了)?生日歌)[。！!]?$/u.test(e.title.trim()));
        if(fixed)parsed.weatherPeople=[];
        if(!askWeather) {parsed.weatherRegions=[];parsed.weatherPeople=[];}
        else if(parsed.weatherRegions){
            if(fixed){
                for(const r of parsed.weatherRegions){
                    if(!('region' in missing))r.region='';
                    if(!('weather' in missing))r.weather=null;
                    if(!('temperature' in missing))r.temperature=null;
                    if(!('indoorTemperature' in missing))delete r.indoorTemperature;
                }
            }
            parsed.weatherRegions=supportedRegions(parsed.weatherRegions,recent,weatherScope?.identity?.user,checks.proofs);
            // 只记录明确的空判断。字段缺失、无效、证据不符、截断或未发送的消息仍交本地处理。
            const absent=checks.absent;
            if('weather' in missing&&absent&&!win.truncated&&(hasLatestReply||playerOnly)&&!messages.at(-1)?.is_system
                &&(!(absent.region||absent.place||absent.room)||parsed.weatherRegions.length)){
                parsed.weatherAbsent=recent.length===2&&recent[0].is_user&&messages.at(-2)?.is_user&&!messages.at(-2)?.is_system?2:1;
            }
        }
        if(weatherScope&&scopedNames.length){const allowed=new Set(scopedNames);parsed.weatherPeople=parsed.weatherPeople.filter(p=>allowed.has(p.name)||/^(?:玩家|user|我)$/i.test(p.name)||(weatherScope.allowCharacterAlias&&/^(?:角色|character)$/i.test(p.name)));}
        // 没问就不收；问了没给或给得不对，单独标出来，界面能分清“没认出”和“识别没给结果”
        if(!intimacyOn)delete parsed.intimacy;
        else if(!hasLatestReply&&!playerOnly)parsed.intimacy={happened:false,protection:null,dream:false};
        else if(!parsed.intimacy)parsed.intimacy={missing:true};
        // 外发字数与截断只给状态用，不写进存档。
        Object.defineProperty(parsed,'omitted',{value:win.omitted||0,enumerable:false});
        Object.defineProperty(parsed,'inputChars',{value:localOnly?0:inputChars,enumerable:false});
        Object.defineProperty(parsed,'truncated',{value:!localOnly&&win.truncated===true,enumerable:false});
        return parsed;
    } finally { pending=false; }
}
