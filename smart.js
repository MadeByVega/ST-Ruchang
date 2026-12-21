import { validDate, fingerprint, hasBirthdayEvidence } from './timeline.js?v=0.1.19';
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
export function parseSmartResult(raw) {
    const text=typeof raw === 'string' ? raw : raw?.content;
    const json=String(text || '').match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error('识别结果格式不正确');
    const data=JSON.parse(json);
    return { storyDate:validDate(data.storyDate)?data.storyDate:null, events:Array.isArray(data.events)?data.events.filter(e=>validDate(e.date)&&typeof e.title==='string'&&e.title.trim()).slice(0,10).map(e=>({id:`smart-${fingerprint(`${e.type}|${e.title}|${e.date}`)}`,title:e.title.slice(0,60),date:e.date,type:['first_meet','first_date','relationship','birthday','anniversary','other'].includes(e.type)?e.type:'other',source:'auto'})):[], weatherPeople:Array.isArray(data.weatherPeople)?data.weatherPeople.filter(p=>p&&typeof p.name==='string').slice(0,12).map(p=>({name:p.name.slice(0,80),region:typeof p.region==='string'?p.region.slice(0,80):'',place:typeof p.place==='string'?p.place.slice(0,80):'',room:typeof p.room==='string'?p.room.slice(0,80):'',weather:typeof p.weather==='string'?p.weather.slice(0,80):null,temperature:typeof p.temperature==='number'&&Number.isFinite(p.temperature)&&p.temperature>=-90&&p.temperature<=60?p.temperature:null})):[] };
}
let pending=false;
export async function recognize(context, settings, messages, customConnection = null, openai = null, saved = null, weatherScope = null) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (pending) throw new Error('识别正在进行');
    const recent=messages.filter(m=>!m.is_system && typeof m.mes==='string').slice(-4).map(m=>({...m,mes:m.mes.slice(0,2000)}));
    const excerpt=recent.map(m=>m.mes).join('\n---\n').slice(-6000);
    if (!excerpt) throw new Error('没有可识别的聊天内容');
    const scopedNames=Array.isArray(weatherScope?.names)?weatherScope.names.filter(x=>typeof x==='string'&&x.trim()).slice(0,12):[];
    const scopeText=scopedNames.length?`只提取这些主角：${JSON.stringify(scopedNames)}；`:'只提取玩家与当前卡明确标记的主角；';
    const weatherInstruction=settings.weatherEnabled!==false&&settings.weatherAuto!==false?` 同时按人物提取明确的当前地点和天候，${scopeText}不要提取配角或路人，不混淆异地人物；忽略回忆、梦、计划、电话对面的地点，不足填空。weatherPeople 为 [{"name":"主角名或玩家","region":"城市地区","place":"场所","room":"房间","weather":"天气或null","temperature":"室外摄氏数值或null"}]。`:'';
    const prompt='只从以下剧情提取明确的当前剧情日期和已经发生的初见、初次约会、交往、生日等事件。忽略回忆和猜测。不足则填 null 或空数组。只返回 JSON：{"storyDate":"YYYY-MM-DD或null","events":[{"title":"名称","date":"YYYY-MM-DD","type":"first_meet|first_date|relationship|birthday|anniversary|other"}]}。'+weatherInstruction+'剧情：\n'+excerpt;
    pending=true;
    try {
        const id=settings.smartProfileId || '', selected=typeof settings.smartModels?.[id]==='string' ? settings.smartModels[id].trim() : '';
        let result;
        if(id.startsWith(CUSTOM_PREFIX)) {
            if(!customConnection)throw new Error('独立接口不存在，请重新选择连接');
            result=await requestCustom(customConnection,prompt,globalThis.fetch,selected);
        } else if(id) {
            if(!saved)throw new Error('无法确认已存连接，请重新选择');
            if(selected && saved.route?.selected==='textgenerationwebui' && !OVERRIDE_TEXT_TYPES.has(saved.route.type)) throw new Error('该连接类型不能可靠指定模型，请选择支持的连接');
            if(selected && saved.route?.selected==='openai' && !OVERRIDE_CHAT_SOURCES.has(saved.route.source))throw new Error('该连接类型不能可靠指定模型，请选择支持的连接');
            const override=selected ? {model:selected} : {};
            result=await context.ConnectionManagerRequestService.sendRequest(id,prompt,400,{stream:false,extractData:true,includePreset:false,includeInstruct:false},override);
        } else if(!selected) {
            result=await context.generateRaw({prompt,responseLength:400});
        } else if(context.mainApi==='textgenerationwebui') {
            const type=context.textCompletionSettings?.type;
            if(!OVERRIDE_TEXT_TYPES.has(type) || typeof context.getTextGenServer!=='function' || typeof context.TextCompletionService?.processRequest!=='function')throw new Error('当前连接不支持独立选择模型，请选用支持的连接');
            const server=context.getTextGenServer(type);
            try{const u=new URL(server);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw new Error();}catch{throw new Error('当前连接地址无效');}
            result=await context.TextCompletionService.processRequest({prompt,api_type:type,api_server:server,model:selected,max_tokens:400,stream:false},{},true);
        } else {
            if(context.mainApi!=='openai' || typeof openai?.createGenerationParameters!=='function' || typeof context.ChatCompletionService?.sendRequest!=='function') throw new Error('当前连接不支持独立选择模型，请选用已存连接或独立接口');
            const current=context.chatCompletionSettings;
            if(!current?.chat_completion_source)throw new Error('无法确认当前连接类型');
            if(!OVERRIDE_CHAT_SOURCES.has(current.chat_completion_source))throw new Error('当前连接类型不能可靠指定模型，请选用支持的连接');
            if(current.chat_completion_source==='custom' && (String(current.custom_include_body || '').trim() || String(current.custom_exclude_body || '').trim())) throw new Error('当前自定义连接使用了请求体覆盖，无法保证所选模型；请使用已存连接或独立接口');
            const data=await openai.createGenerationParameters(structuredClone(current),selected,'quiet',[{role:'user',content:prompt}]);
            if(!data || typeof data!=='object')throw new Error('无法构造当前连接请求');
            data.model=selected;data.max_tokens=400;data.stream=false;data.enable_web_search=false;data.request_images=false;
            delete data.tools; delete data.tool_choice;
            result=await context.ChatCompletionService.sendRequest(data,true);
        }
        const parsed=parseSmartResult(result);
        // Only accept new birthdays independently supported by the same excerpt sent for recognition.
        let remaining=6000;const evidence=[];
        for(let i=recent.length-1;i>=0&&remaining>0;i--) {const m=recent[i],text=m.mes.slice(-remaining);if(text)evidence.unshift({...m,mes:text});remaining-=text.length;if(i>0)remaining=Math.max(0,remaining-5);}
        parsed.events=parsed.events.filter(event=>event.type!=='birthday' || hasBirthdayEvidence(evidence,event,weatherScope?.identity || {}));
        if(weatherScope&&scopedNames.length){const allowed=new Set(scopedNames);parsed.weatherPeople=parsed.weatherPeople.filter(p=>allowed.has(p.name)||/^(?:玩家|user|我)$/i.test(p.name)||(weatherScope.allowCharacterAlias&&/^(?:角色|character)$/i.test(p.name)));}
        return parsed;
    } finally { pending=false; }
}
