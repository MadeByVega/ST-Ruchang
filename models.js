import { CUSTOM_PREFIX, customEndpoint } from './smart.js?v=0.1.41-beta.11';

const SOURCES=new Set(['openai','openrouter','custom','mistralai','groq','deepseek','xai','chutes','electronhub','nanogpt','aimlapi','moonshot']);
const PROXY_SOURCES=new Set(['openai','mistralai','deepseek','xai','moonshot']);
const GENERATION_PROXY_SOURCES=new Set([...PROXY_SOURCES,'claude','makersuite']);
const unique=xs=>[...new Set(xs.filter(x=>typeof x==='string' && x.trim()).map(x=>x.trim()))];
function safeUrl(value) { try {const u=new URL(String(value || ''));if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.search||u.hash)throw new Error();return u.href.replace(/\/+$/,'');}catch{throw new Error('连接地址无效');} }

export function getSavedProfile(ctx,id,openai) {
    const svc=ctx.ConnectionManagerRequestService;
    if(typeof svc?.getProfile!=='function' || typeof svc?.validateProfile!=='function') throw new Error('酒馆版本不支持安全读取已存连接');
    const profile=svc.getProfile(id), route=svc.validateProfile(profile);
    if (!profile || !route || !['openai','textgenerationwebui'].includes(route.selected)) throw new Error('该连接类型暂不支持');
    if (profile.proxy) {const proxy=openai?.proxies?.find(p=>p.name===profile.proxy);if(!proxy)throw new Error('所选连接的代理配置不存在');safeUrl(proxy.url);if(route.selected!=='openai'||!GENERATION_PROXY_SOURCES.has(route.source))throw new Error('该连接的代理与提供商不匹配，请检查酒馆连接配置');}
    if (route.source==='custom') {
        const url=safeUrl(profile['api-url']);
        const current=ctx.chatCompletionSettings;
        if (!profile['secret-id'] && !(current?.chat_completion_source==='custom' && safeUrl(current.custom_url)===url)) throw new Error('此连接未指定密钥，请在酒馆连接配置中选择对应密钥');
    }
    if(route.selected==='textgenerationwebui') {
        const url=safeUrl(profile['api-url']), current=ctx.textCompletionSettings;
        const currentUrl=()=>typeof ctx.getTextGenServer==='function' ? ctx.getTextGenServer(route.type) : current?.server_urls?.[route.type];
        if(!profile['secret-id'] && !(ctx.mainApi==='textgenerationwebui' && current?.type===route.type && safeUrl(currentUrl())===url)) throw new Error('此连接未指定密钥，请在酒馆连接配置中选择对应密钥');
    }
    return {profile,route};
}

function statusBodyForProfile(profile,route,openai) {
    const source=route.source;
    // The host's proxy confirmation helper is not public. Do not bypass it
    // for optional list discovery; retain the configured model as partial.
    if(profile.proxy)return null;
    if(route.selected==='textgenerationwebui')return {endpoint:'/api/backends/text-completions/status',body:{api_type:route.type,api_server:safeUrl(profile['api-url']),...(profile['secret-id']?{secret_id:profile['secret-id']}:{})},partial:true};
    if(route.selected!=='openai' || !SOURCES.has(source)) return null;
    const body={chat_completion_source:source};
    if(profile['secret-id'])body.secret_id=profile['secret-id'];
    if(source==='custom')body.custom_url=safeUrl(profile['api-url']);
    return {endpoint:'/api/backends/chat-completions/status',body,partial:false};
}

// These are the release host's own source-specific selectors; never inspect another profile.
const CHAT_SELECTS={openai:'model_openai_select',custom:'model_custom_select',openrouter:'model_openrouter_select',claude:'model_claude_select',makersuite:'model_google_select',vertexai:'model_vertexai_select',mistralai:'model_mistralai_select',groq:'model_groq_select',deepseek:'model_deepseek_select',xai:'model_xai_select',chutes:'model_chutes_select',electronhub:'model_electronhub_select',nanogpt:'model_nanogpt_select',aimlapi:'model_aimlapi_select',moonshot:'model_moonshot_select'};
const TEXT_SELECTS={generic:'generic_model_select',vllm:'vllm_model',ollama:'ollama_model',togetherai:'model_togetherai_select',infermaticai:'model_infermaticai_select',dreamgen:'model_dreamgen_select'};
function modelIds(list) {return unique((Array.isArray(list)?list:[]).map(m=>typeof m==='string'?m:m?.id??m?.name??m?.model));}
function currentModels(ctx,openai) {
    const chat=ctx.mainApi==='openai', text=ctx.mainApi==='textgenerationwebui';
    const selector=chat?CHAT_SELECTS[ctx.chatCompletionSettings?.chat_completion_source]:text?TEXT_SELECTS[ctx.textCompletionSettings?.type]:null;
    let options=[];
    if(selector){try{const element=globalThis.document?.getElementById?.(selector);options=Array.from(element?.options||[]).filter(option=>!option.disabled).map(option=>option.value);}catch{/* host UI not mounted */}}
    return unique([...(chat?modelIds(openai?.model_list):[]),...options]);
}
function currentFallback(ctx,openai) {
    try {
        if(ctx.mainApi==='openai')return unique([ctx.getChatCompletionModel?.()||openai?.getChatCompletionModel?.()]);
        if(ctx.mainApi==='textgenerationwebui'){const settings=ctx.textCompletionSettings||{},type=settings.type;return unique([ctx.getTextGenModel?.(),settings[`${type}_model`],type==='ooba'?settings.custom_model:null]);}
    }catch{/* current host model unavailable */}
    return [];
}
function responseModels(data) {
    if(data?.error)throw new Error('连接模型列表不可用');
    const list=Array.isArray(data)?data:Array.isArray(data?.data)?data.data:Array.isArray(data?.models)?data.models:null;
    if(!list)throw new Error('连接模型列表不可用');
    return modelIds(list);
}
function statusBodyForCurrent(ctx) {
    if(ctx.mainApi==='textgenerationwebui') {const s=ctx.textCompletionSettings;if(!s?.type || typeof ctx.getTextGenServer!=='function')return null;return {endpoint:'/api/backends/text-completions/status',body:{api_type:s.type,api_server:safeUrl(ctx.getTextGenServer(s.type))},partial:true};}
    if(ctx.mainApi!=='openai')return null;
    const s=ctx.chatCompletionSettings, source=s?.chat_completion_source;
    if(!SOURCES.has(source))return null;
    if(s.reverse_proxy && PROXY_SOURCES.has(source))return null;
    const body={chat_completion_source:source};
    if(source==='custom'){body.custom_url=safeUrl(s.custom_url);if(s.custom_include_headers)body.custom_include_headers=s.custom_include_headers;}
    return {endpoint:'/api/backends/chat-completions/status',body,partial:false};
}

async function serverModels(ctx,spec,fetcher) {
    const response=await fetcher(spec.endpoint,{method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify(spec.body),cache:'no-store'});
    if(!response.ok)throw new Error('连接模型列表不可用');
    const data=await response.json();
    return {models:responseModels(data),partial:spec.partial || data.has_more!==false};
}

async function customModels(conn,fetcher) {
    const url=new URL(customEndpoint(conn.url));url.pathname=url.pathname.replace(/\/chat\/completions$/,'/models');
    if(!conn.key)throw new Error('请先填写独立接口密钥');
    const response=await fetcher(url.href,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',headers:{Authorization:`Bearer ${conn.key}`}});
    if(!response.ok)throw new Error('独立接口模型列表不可用');
    const data=await response.json();
    return {models:responseModels(data),partial:data.has_more!==false};
}

export async function listModels(ctx,id,customs,openai,fetcher=globalThis.fetch) {
    let fallback=[], load;
    if(id.startsWith(CUSTOM_PREFIX)) {
        const conn=customs.resolve(id);fallback=unique([conn.model]);load=()=>customModels(conn,fetcher);
    } else if(id) {
        const {profile,route}=getSavedProfile(ctx,id,openai);fallback=unique([profile.model]);
        const body=statusBodyForProfile(profile,route,openai);if(body)load=()=>serverModels(ctx,body,fetcher);
    } else {
        fallback=currentFallback(ctx,openai);
        const available=currentModels(ctx,openai);
        if(available.length)return {models:unique([...fallback,...available]),partial:true};
        const body=statusBodyForCurrent(ctx);if(body)load=()=>serverModels(ctx,body,fetcher);
    }
    if(!load)return {models:fallback,partial:true};
    try{const result=await load();return {models:unique([...fallback,...result.models]),partial:result.partial};}catch{return {models:fallback,partial:true};}
}
