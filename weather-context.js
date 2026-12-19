import {parseDate, messagesHash, validDate} from './timeline.js?v=0.1.10';
import {simulateWeather} from './weather.js?v=0.1.10';

const clean=v=>typeof v==='string' ? v.trim().slice(0,80) : '';
const absent=/回忆|回想|想起|曾经|当年|往事|梦见|梦中|做梦|计划|打算|想去|将来|天气预报|预报|预计|预测|明天(?:去|到|会|要|见)|电话|视频通话|短信|出生|原籍|remembered|recalled|flashback|dream(?:ed|ing)?|planned|want to|born in|next (?:day|week)|tomorrow|phone|called|texted/i;
const futureMarker=/明天|明日|后天|大后天|下周|下星期|下个月|下月|明年|以后(?=会|将|要|可能|也许|预计|大概|有可能)|^以后|未来|将来|tomorrow|the day after tomorrow|next (?:week|month|year)|in the future/i;
function currentClauses(text) {
    const output=[];let forecast=false;
    for(const part of String(text).split(/([。！？!?\n；;，,])/)) {
        if(/^[。！？!?\n；;]$/.test(part)){forecast=false;continue;}
        if(/^[，,]$/.test(part))continue;
        if(forecast&&/(?:现在|此刻|目前|今天|当下|次日|翌日|第二天|the next day)/i.test(part))forecast=false;
        if(forecast)continue;
        const at=part.search(futureMarker);const current=at<0?part:part.slice(0,at);
        if(current.trim()&&!absent.test(current))output.push(current);
        if(at>=0)forecast=true;
    }
    return output;
}
const weatherPattern=/暴风雪|暴雨|雷阵雨|雷雨|阵雨|小雨|中雨|大雨|细雨|下雨|雨天|晴朗|晴天|多云|阴天|阴沉|大雪|小雪|下雪|雪天|雾天|起雾|大雾|沙尘暴|雨夹雪|(?:thunderstorms?|heavy rain|light rain|showers?|rain(?:y|ing)?|sunny|clear skies|cloudy|overcast|snow(?:y|ing)?|fog(?:gy)?|sleet)\b/i;
const cityPattern=/(北京|上海|广州|深圳|杭州|南京|苏州|成都|重庆|武汉|西安|天津|长沙|青岛|厦门|哈尔滨|香港|澳门|台北|东京|京都|大阪|首尔|曼谷|伦敦|巴黎|纽约|洛杉矶|悉尼|新加坡|Singapore|Beijing|Shanghai|Guangzhou|Shenzhen|Hangzhou|Chengdu|Chongqing|Tokyo|Kyoto|Osaka|Seoul|Bangkok|London|Paris|New York|Los Angeles|Sydney)/gi;
const placePattern=/(?:在|到了|来到|进入|走进|走入|身处|位于|抵达|at|in|inside|arrived at)\s*(?:了|the\s+)?([\u4e00-\u9fa5A-Za-z0-9·' -]{0,22}?(?:咖啡馆|咖啡店|餐厅|饭店|客栈|酒馆|茶馆|书店|医院|学校|学院|皇宫|宫殿|府邸|庭院|花园|公园|街道|车站|机场|旅馆|酒店|公寓|房子|家中|家里|公司|办公室|图书馆|森林|山庄|客厅|卧室|厨房|书房|房间|寝殿|寝宫|厢房|大殿|cafe|restaurant|hotel|apartment|house|home|office|park|school|palace|library|forest|bedroom|kitchen|living room|room))(?:里|内)?(?=$|[\s，,。；;！!、])/i;
const roomPattern=/^(?:客厅|卧室|厨房|书房|房间|寝殿|寝宫|厢房|大殿|bedroom|kitchen|living room|room)$/i;
const timePattern=/凌晨|清晨|早晨|早上|上午|中午|午后|下午|傍晚|黄昏|晚上|夜晚|深夜|morning|noon|afternoon|evening|night|dawn|dusk/i;
function tempOf(s) {
    s=String(s).replace(/(?:室内|屋里|房间内|房间里|indoors?|room temperature)[^｜|，,;；。]*/gi,'');
    if (/体温|发烧|body temperature/i.test(s)) return null;
    const m=s.match(/(?:室外|户外|外面|气温|温度|温暖|寒冷|temperature|outdoors?|outside)[^\d+\-零下]{0,12}(零下|minus\s*)?([+-]?\d{1,2})(?:\s*°?\s*(?:c(?:elsius)?|℃|摄氏度|度))|([+-]?\d{1,2})\s*(?:°\s*c|℃|摄氏度)(?=[^\d]|$)/i);
    if(!m)return null; const n=Number(m[2]??m[3])*(m[1]?-1:1); return n>=-80&&n<=60?n:null;
}
function indoorOf(s) {const m=s.match(/(?:室内|屋里|房间内|房间里|indoors?|room temperature)[^\d+\-零下]{0,15}(零下|minus\s*)?([+-]?\d{1,2})\s*(?:°\s*c|℃|摄氏度|度|celsius)/i);if(!m)return null;const n=Number(m[2])*(m[1]?-1:1);return n>=-90&&n<=60?n:null;}
function person(id,name) {return {id,name:name||id,region:'',place:'',room:'',sceneRevision:0,weather:null,temperature:null,indoorTemperature:null,indoorDate:null,weatherDate:null,temperatureDate:null};}
function clonePeople(map) {return [...map.values()].map(p=>({...p}));}
function applyFact(p, fact, date) {
    if (fact.region && fact.region!==p.region) {p.region=fact.region;p.place='';p.room='';p.weather=null;p.temperature=null;p.weatherDate=null;p.temperatureDate=null;p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.departure) {if(!fact.leaveRoom)p.place='';p.room='';p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.place && fact.place!==p.place) {p.place=fact.place;p.room='';p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.room && fact.room!==p.room) {p.room=fact.room;p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.weather) {p.weather=fact.weather;p.weatherDate=date;}
    if (fact.temperature!==null && fact.temperature!==undefined) {p.temperature=fact.temperature;p.temperatureDate=date;}
    if (fact.indoorTemperature!==null && fact.indoorTemperature!==undefined) {p.indoorTemperature=fact.indoorTemperature;p.indoorDate=date;}
}
function factOf(s) {
    const cities=[...s.matchAll(cityPattern)].map(m=>m[0]);
    const fictional=s.match(/(?:在|抵达|来到|位于|地点[：:]\s*)([\u4e00-\u9fa5]{2,8}(?:省|市|城|州|郡|镇|村|岛))(?=$|[\s，,。；;、的｜|])/);
    const city=cities.at(-1)||fictional?.[1]||'';
    let place=s.match(placePattern)?.[1]?.trim()||'';
    place=place.replace(/^(?:我|你|他|她|我们|他们|她们|目前|现在|当前|位置|地点|角色|玩家|位于|身处|在)+/,'').trim();
    if(city && place.startsWith(city))place=place.slice(city.length).replace(/^的/,'');
    const status=s.split(/[｜|]/).map(x=>x.trim());
    const roomMatch=(place||status.find(x=>/卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room/i.test(x))||'').match(/(卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room)$/i);
    let room=roomMatch?.[1]||'';
    if(room&&place.endsWith(room))place=place.slice(0,-room.length).replace(/[·的]$/,'');
    if(!place&&room){const segment=status.find(x=>x.endsWith(room))||'';if(/^[^｜|]+[·的]$/.test(segment.slice(0,-room.length)))place=segment.slice(0,-room.length).replace(/[·的]$/,'');}
    const leaveRoom=/(?:离开|走出)(?:了)?(?:卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room|room)/i.test(s);
    if(leaveRoom)room='';
    const noRain=/雨停|停止下雨|不再下雨|(?:没|没有|未|不)(?:有)?(?:下|在下)?雨|not (?:raining|snowing)/i.test(s);
    const weather=/雨过天晴|转晴|放晴/i.test(s)?'晴':noRain?null:/(?:下起了?雨|下雨了|突如其来的雨|(?:雨点|雨滴).{0,12}(?:砸|落|打|拍|敲))/.test(s)?'雨':s.match(weatherPattern)?.[0]||null;
    return {region:city,place:roomPattern.test(place)?'':place,room,leaveRoom,departure:/离开|走出|离去|left\b/i.test(s),weather,noRain,temperature:tempOf(s),indoorTemperature:indoorOf(s)};
}
function normalizeSmart(entry, idFor) {
    if(!Array.isArray(entry?.weatherPeople))return [];
    return entry.weatherPeople.slice(0,12).map(x=>({id:idFor(clean(x?.name)), name:clean(x?.name), region:clean(x?.region),place:clean(x?.place),room:clean(x?.room),weather:clean(x?.weather)||null,temperature:Number.isFinite(x?.temperature)&&x.temperature>=-80&&x.temperature<=60?x.temperature:null})).filter(x=>x.id);
}
export function deriveWeatherEngine({messages=[],storyDate=null, names={}, card='', smart=[], smartValidated=false, manual={}, days={}, seed='', options={}}) {
    const user=clean(names.user)||'玩家', character=clean(names.character)||'角色';
    const people=new Map([['user',person('user',user)],['character',person('character',character)]]);
    const idFor=name=>!name?null:name===user||/^(?:玩家|user|我)$/i.test(name)?'user':name===character||/^(?:角色|character)$/i.test(name)?'character':`person:${name}`;
    // Bound extra characters and historical snapshots even for very long chats.
    const ensure=(id,name)=>{if(!people.has(id)){if(people.size>=32)return null;people.set(id,person(id,name));}return people.get(id);};
    let date=null,time=null; const history=new Map();
    const cardFact=factOf(options.weatherAuto===false?'':currentClauses(card||'').join('。'));
    applyFact(people.get('character'),cardFact,null);
    const acceptedSmart=options.weatherAuto===false?[]:smart.filter(x=>Number.isInteger(x.index)&&x.index>=0&&x.index<=messages.length&&(smartValidated||x.prefix===messagesHash(messages.slice(0,x.index))));
    const byIndex=new Map();for(const item of acceptedSmart){const list=byIndex.get(item.index)||[];list.push(item);byIndex.set(item.index,list);}
    const saveHistory=()=>{if(date){if(!history.has(date)&&history.size>=3660)history.delete(history.keys().next().value);history.set(date,{time,people:clonePeople(people)});}};
    for(let i=0;i<messages.length;i++) {
        const msg=messages[i]; if(msg?.is_system||typeof msg?.mes!=='string')continue;
        const clauses=options.weatherAuto===false?[]:currentClauses(msg.mes);
        const currentText=clauses.join('。');
        const snapshots=byIndex.get(i+1)||[];
        // The last valid smart date belongs to this whole message, including its text facts.
        const smartDate=[...snapshots].reverse().find(x=>validDate(x.storyDate))?.storyDate;
        const nextDate=smartDate||(options.weatherAuto===false?date:parseDate(currentText,date));
        if(nextDate && date!==nextDate) {
            saveHistory();
            if(!date)for(const p of people.values()){if(p.weather&&p.weatherDate===null)p.weatherDate=nextDate;if(p.temperature!=null&&p.temperatureDate===null)p.temperatureDate=nextDate;if(p.indoorTemperature!=null&&p.indoorDate===null)p.indoorDate=nextDate;}
            date=nextDate;time=null;
        }
        let activeIds=null;
        for(const raw of clauses) {
            const clause=raw.trim(); if(!clause)continue;
            const t=clause.match(timePattern);if(t)time=t[0];
            let ids=[];
            const fact=factOf(clause);
            const together=/(?:我们|咱们|我和你|你和我|两人|二人|两个人|we\b|together)/i.test(clause);
            if(together)ids=['user','character'];
            else {
                if(user && clause.includes(user))ids.push('user');
                if(character && clause.includes(character))ids.push('character');
                const named=clause.match(/^\s*(?:此时|现在|目前)?([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})\s*(?:现在|目前)?(?:在|到了|来到|抵达|身处|位于|is at|is in|arrived at)/);
                if(!ids.length && named && (fact.region||fact.place||fact.room) && !/^(?:现在|目前|地点|位置|天气|气温|室外|户外|窗外|屋外|这里|那里|今天|此时|角色|玩家|我们|咱们)$/.test(named[1])) {const id=idFor(named[1]);if(id&&!ids.includes(id))ids.push(id);}
            }
            if(ids.length)activeIds=ids;
            else ids=activeIds||[msg.is_user?'user':'character'];
            const hasFact=!!(fact.region||fact.place||fact.room||fact.departure||fact.weather||fact.noRain||fact.temperature!=null||fact.indoorTemperature!=null);
            if(!hasFact)continue;
            for(const id of ids) {
                const p=ensure(id,id.startsWith('person:')?id.slice(7):id==='user'?user:character);
                if(!p)continue;
                const oldRegion=p.region;
                applyFact(p,fact,date);
                if(fact.noRain){p.weather=null;p.weatherDate=date;p.noRainDate=date;}else if(fact.weather)p.noRainDate=null;
                // An observed outdoor condition belongs to the city. A later arrival
                // can inherit today's observation; different cities never share it.
                if(p.region && oldRegion!==p.region && !fact.weather && !fact.noRain && fact.temperature==null) {
                    const other=[...people.values()].find(x=>x!==p&&x.region===p.region&&(x.weatherDate===date||x.temperatureDate===date));
                    if(other) {if(other.weatherDate===date){p.weather=other.weather;p.weatherDate=date;p.noRainDate=other.noRainDate;}if(other.temperatureDate===date){p.temperature=other.temperature;p.temperatureDate=date;}}
                }
                if(p.region && (fact.weather||fact.noRain||fact.temperature!=null))for(const other of people.values())if(other!==p&&other.region===p.region){
                    if(fact.weather||fact.noRain){other.weather=fact.weather;other.weatherDate=date;other.noRainDate=fact.noRain?date:null;}
                    if(fact.temperature!=null){other.temperature=fact.temperature;other.temperatureDate=date;}
                }
            }
        }
        for(const snapshot of snapshots)for(const fact of normalizeSmart(snapshot,idFor)){if(!(fact.region||fact.place||fact.room||fact.weather||fact.temperature!=null))continue;const p=ensure(fact.id,fact.name);if(p)applyFact(p,fact,date);}
    }
    saveHistory();
    if(!date&&storyDate)for(const p of people.values()){if(p.weather&&p.weatherDate===null)p.weatherDate=storyDate;if(p.noRainDate===null)p.noRainDate=storyDate;if(p.temperature!=null&&p.temperatureDate===null)p.temperatureDate=storyDate;if(p.indoorTemperature!=null&&p.indoorDate===null)p.indoorDate=storyDate;}
    const current=clonePeople(people);
    const sceneKey=(p,target)=>JSON.stringify([target,p.region,p.place,p.room,p.sceneRevision]);
    const forDate=(target, useCurrent=false)=>{
    if(options.enabled===false || options.weatherEnabled===false)return {date:target,time:null,people:[]};
    const currentView=useCurrent||(options.weatherManualDate&&target===storyDate);
    const snapshot=!currentView && history.get(target), selected=snapshot?.people||current, selectedTime=snapshot?.time ?? (currentView?time:null);
    const output=selected.map(source=>{const p={...source};
        const saved=manual[p.id]||{}, loc=saved.location;
        if(loc)Object.assign(p,{region:clean(loc.region),place:clean(loc.place),room:clean(loc.room)});
        const day=days?.[target]?.[p.id]||null;
        const sameRegion=!loc||clean(loc.region)===source.region;
        const sameScene=sameRegion&&(!loc||(clean(loc.place)===source.place&&clean(loc.room)===source.room));
        const observedDate=currentView&&options.weatherManualDate?(date??target):target;
        const lockApplies=lock=>lock&&(!validDate(lock.startDate)||!validDate(target)||target>=lock.startDate);
        const explicitWeather=day?.weather ?? (lockApplies(saved.weather)?saved.weather.value:null) ?? (sameRegion&&p.weatherDate===observedDate?p.weather:null);
        const explicitTemperature=day?.temperature ?? (lockApplies(saved.temperature)?saved.temperature.value:null) ?? (sameRegion&&p.temperatureDate===observedDate?p.temperature:null);
        const climate=saved.climate && typeof saved.climate==='object' ? saved.climate : null;
        const simulation=simulateWeather({date:target,time:selectedTime,location:{region:p.region,place:p.place,room:p.room},seed,weather:explicitWeather,temperature:explicitTemperature,climate});
        if(!explicitWeather && sameRegion && p.noRainDate===observedDate && /雨|rain|storm/i.test(simulation.weather||'')){simulation.weather=null;simulation.simulated.weather=false;}
        const indoorLocked=!!saved.indoorTemperature && saved.indoorTemperature.scene===sceneKey(p,target);
        const indoorTemperature=indoorLocked?saved.indoorTemperature.value:(sameScene&&p.indoorDate===observedDate?p.indoorTemperature:null);
        const hideRegion=value=>options.weatherRegion===false&&p.region?String(value||'').split(p.region).join(''):value;
        return {id:p.id,name:p.name,region:options.weatherRegion===false?'':p.region,place:options.weatherPlace===false?'':hideRegion(p.place),room:options.weatherPlace===false?'':hideRegion(p.room),
            weather:options.weatherCondition===false?null:simulation.weather,temperature:options.weatherTemperature===false?null:simulation.temperature,simulated:simulation.simulated,climate,dayOverride:!!day,
            indoorTemperature:options.weatherIndoor===false?null:indoorTemperature,
            locks:{location:!!loc,weather:!!saved.weather,temperature:!!saved.temperature,indoorTemperature:indoorLocked}};
    });
    return {date:target,time:selectedTime,people:output};
    };
    return {current:forDate(storyDate||date,true),forDate,sceneKey(id){const p=current.find(x=>x.id===id);if(!p)return null;const loc=manual[id]?.location;return sceneKey(loc?{...p,...loc}:p,storyDate||date);}};
}

export const DEFAULT_WEATHER_TEMPLATE='当前天候：{内容}。';
export function getWeatherPromptView(state,mode) {
    if(!['player','notice','care','custom'].includes(mode))return {template:'',defaultTemplate:'',actual:'',example:''};
    const s=state?.settings||{};
    const fallback=mode==='custom'?'':DEFAULT_WEATHER_TEMPLATE;
    const saved=typeof s.weatherTemplate==='string'?s.weatherTemplate.trim():'';
    const template=saved||fallback;
    const render=value=>!value||!template?'':(template.includes('{内容}')?template.replaceAll('{内容}',value):`${value} ${template}`)+(mode==='care'?' 可结合天候自然参与剧情。':'');
    const people=state?.weather?.people||[];
    const facts=people.map(p=>{const parts=[p.region,p.place,p.room,p.weather,Number.isFinite(p.temperature)?`室外${p.temperature}℃`:'',Number.isFinite(p.indoorTemperature)?`室内${p.indoorTemperature}℃`:''].filter(Boolean);return parts.length?`${p.name}：${parts.join('，')}`:'';}).filter(Boolean).join('；');
    const enabled=s.enabled!==false&&s.injectEnabled!==false&&s.weatherEnabled!==false&&s.weatherInject!==false&&(s.weatherMode||'notice')===mode&&mode!=='player';
    return {template,defaultTemplate:fallback,actual:enabled?render(facts):'',example:mode==='player'?'仅玩家查看，不发送提示词。':render('角色：晴，22℃')};
}
