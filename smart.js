import { validDate, fingerprint } from './timeline.js';
export function parseSmartResult(raw) {
    const text=typeof raw === 'string' ? raw : raw?.content;
    const json=String(text || '').match(/\{[\s\S]*\}/)?.[0];
    if (!json) throw new Error('识别结果格式不正确');
    const data=JSON.parse(json);
    return { storyDate:validDate(data.storyDate)?data.storyDate:null, events:Array.isArray(data.events)?data.events.filter(e=>validDate(e.date)&&typeof e.title==='string'&&e.title.trim()).slice(0,10).map(e=>({id:`smart-${fingerprint(`${e.type}|${e.title}|${e.date}`)}`,title:e.title.slice(0,60),date:e.date,type:['first_meet','first_date','relationship','birthday','anniversary','other'].includes(e.type)?e.type:'other',source:'auto'})):[] };
}
let pending=false;
export async function recognize(context, settings, messages) {
    if (!settings.enabled || !settings.smartEnabled) throw new Error('请先开启智能识别');
    if (pending) throw new Error('识别正在进行');
    const excerpt=messages.filter(m=>!m.is_system && typeof m.mes==='string').slice(-4).map(m=>m.mes.slice(0,2000)).join('\n---\n').slice(-6000);
    if (!excerpt) throw new Error('没有可识别的聊天内容');
    const prompt='只从以下剧情提取明确的当前剧情日期和已经发生的初见、初次约会、交往、生日等事件。忽略回忆和猜测。不足则填 null 或空数组。只返回 JSON：{"storyDate":"YYYY-MM-DD或null","events":[{"title":"名称","date":"YYYY-MM-DD","type":"first_meet|first_date|relationship|birthday|anniversary|other"}]}。剧情：\n'+excerpt;
    pending=true;
    try {
        const result=settings.smartProfileId
            ? await context.ConnectionManagerRequestService.sendRequest(settings.smartProfileId,prompt,400,{stream:false,extractData:true,includePreset:false,includeInstruct:false})
            : await context.generateRaw({prompt,responseLength:400});
        return parseSmartResult(result);
    } finally { pending=false; }
}
