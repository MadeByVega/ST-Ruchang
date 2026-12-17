import { validDate, fingerprint } from './timeline.js?v=0.1.5';
export const CUSTOM_PREFIX = 'ruchang-custom:';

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

export async function requestCustom(connection, prompt, fetcher = globalThis.fetch) {
    const endpoint=customEndpoint(connection?.url);
    const model=String(connection?.model || '').trim(), key=String(connection?.key || '').trim();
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
    return { storyDate:validDate(data.storyDate)?data.storyDate:null, events:Array.isArray(data.events)?data.events.filter(e=>validDate(e.date)&&typeof e.title==='string'&&e.title.trim()).slice(0,10).map(e=>({id:`smart-${fingerprint(`${e.type}|${e.title}|${e.date}`)}`,title:e.title.slice(0,60),date:e.date,type:['first_meet','first_date','relationship','birthday','anniversary','other'].includes(e.type)?e.type:'other',source:'auto'})):[] };
}
let pending=false;
export async function recognize(context, settings, messages, customConnection = null) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (pending) throw new Error('识别正在进行');
    const excerpt=messages.filter(m=>!m.is_system && typeof m.mes==='string').slice(-4).map(m=>m.mes.slice(0,2000)).join('\n---\n').slice(-6000);
    if (!excerpt) throw new Error('没有可识别的聊天内容');
    const prompt='只从以下剧情提取明确的当前剧情日期和已经发生的初见、初次约会、交往、生日等事件。忽略回忆和猜测。不足则填 null 或空数组。只返回 JSON：{"storyDate":"YYYY-MM-DD或null","events":[{"title":"名称","date":"YYYY-MM-DD","type":"first_meet|first_date|relationship|birthday|anniversary|other"}]}。剧情：\n'+excerpt;
    pending=true;
    try {
        if (settings.smartProfileId?.startsWith(CUSTOM_PREFIX) && !customConnection) throw new Error('独立接口不存在，请重新选择连接');
        const result=settings.smartProfileId?.startsWith(CUSTOM_PREFIX)
            ? await requestCustom(customConnection,prompt)
            : settings.smartProfileId
                ? await context.ConnectionManagerRequestService.sendRequest(settings.smartProfileId,prompt,400,{stream:false,extractData:true,includePreset:false,includeInstruct:false})
                : await context.generateRaw({prompt,responseLength:400});
        return parseSmartResult(result);
    } finally { pending=false; }
}
