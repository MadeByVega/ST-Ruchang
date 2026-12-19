import {parseDate, messagesHash, validDate} from './timeline.js?v=0.1.12';
import {simulateWeather} from './weather.js?v=0.1.12';

const clean=v=>typeof v==='string' ? v.trim().slice(0,80) : '';
const absent=/回忆|回想|想起|曾经|曾在|曾去|曾到|以前|从前|早年|当年|往事|梦见|梦中|做梦|计划|打算|想去|将来|天气预报|预报|预计|预测|明天(?:去|到|会|要|见)|电话|视频通话|短信|出生|原籍|remembered|recalled|flashback|dream(?:ed|ing)?|planned|want to|born in|next (?:day|week)|tomorrow|phone|called|texted/i;
const futureMarker=/明天|明日|后天|大后天|下周|下星期|下个月|下月|明年|以后(?=会|将|要|可能|也许|预计|大概|有可能)|^以后|未来|将来|tomorrow|the day after tomorrow|next (?:week|month|year)|in the future/i;
function currentClauses(text) {
    const output=[];let forecast=false,remote=false;
    for(const part of String(text).split(/([。！？!?\n；;，,])/)) {
        if(/^[。！？!?\n；;]$/.test(part)){forecast=false;remote=false;continue;}
        if(/^[，,]$/.test(part))continue;
        if(/电话|视频通话|短信|phone|called|texted/i.test(part)){remote=true;continue;}
        if(remote)continue;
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
const placePattern=/(?:在|到了|来到|进入|走进|走入|身处|位于|抵达|at|in|inside|arrived at)\s*(?:了|the\s+)?([\u4e00-\u9fa5A-Za-z0-9·' -]{0,22}?(?:咖啡馆|咖啡店|商场|购物中心|百货商店|商店|餐厅|饭店|客栈|酒馆|茶馆|书店|医院|学校|学院|皇宫|宫殿|府邸|庭院|花园|公园|街道|车站|机场|旅馆|酒店|公寓|房子|家中|家里|公司|办公室|图书馆|森林|山庄|客厅|卧室|厨房|书房|房间|寝殿|寝宫|厢房|大殿|cafe|restaurant|hotel|apartment|house|home|office|park|school|palace|library|forest|bedroom|kitchen|living room|room))(?:里|内)?(?=$|[\s，,。；;！!、])/i;
// Automatic place values must be locations, not fragments of movement or expulsion.
const departurePattern=/(?:被[^，。！？；;\n]{0,12}?)?(?:请出|请离|赶出|带离|带出|驱逐出|轰出|撵出|拖出|赶走|请走)(?:了)?|离开|走出|离去|(?:出去|出门|去)逛街|出去购物|left\b/i;
const blockedDeparture=/(?:没有|不是|没被|没能|并未|未曾|未被|未(?=离开|走出|赶出|带离)|不(?=离开|走出|赶出|带离)|不曾|不被|不会|不能|尚未|未能|不再|别|禁止|避免|免于|拒绝|不必|无须|不愿|如果|假如|要是|计划|打算|准备|可能|也许|担心|害怕|将要|即将|希望|或许|会被)/;
function cleanAutoLocation(value) {
    let text=clean(value);
    if(/(?:被[^，。！？；;\n]{0,12}?)?(?:请出|请离|赶出|带离|带出|驱逐出|轰出|撵出|拖出|赶走|请走)|离开|走出|离去/.test(text))return '';
    if(/进入|走进|走入|来到|抵达|到达|回到/.test(text))text=text.replace(/^.*?(?:进入|走进|走入|来到|抵达|到达|回到)(?:了)?/,'').trim();
    return text;
}
const roomPattern=/^(?:客厅|卧室|厨房|书房|房间|寝殿|寝宫|厢房|大殿|bedroom|kitchen|living room|room)$/i;
const timePattern=/凌晨|清晨|早晨|早上|上午|中午|午后|下午|傍晚|黄昏|晚上|夜晚|深夜|morning|noon|afternoon|evening|night|dawn|dusk/i;
function tempOf(s) {
    s=String(s).replace(/(?:室内|屋里|房间内|房间里|indoors?|room temperature)[^｜|，,;；。]*/gi,'');
    if (/体温|发烧|body temperature/i.test(s)) return null;
    const m=s.match(/(?:室外|户外|外面|气温|温度|温暖|寒冷|temperature|outdoors?|outside)[^\d+\-零下]{0,12}(零下|minus\s*)?([+-]?\d{1,2}(?:\.\d+)?)(?:\s*°?\s*(?:c(?:elsius)?|℃|摄氏度|度))|([+-]?\d{1,2}(?:\.\d+)?)\s*(?:°\s*c|℃|摄氏度)(?=[^\d]|$)/i);
    if(!m)return null; const n=Number(m[2]??m[3])*(m[1]?-1:1); return n>=-80&&n<=60?n:null;
}
function indoorOf(s) {const m=s.match(/(?:室内|屋里|房间内|房间里|indoors?|room temperature)[^\d+\-零下]{0,15}(零下|minus\s*)?([+-]?\d{1,2}(?:\.\d+)?)\s*(?:°\s*c|℃|摄氏度|度|celsius)/i);if(!m)return null;const n=Number(m[2])*(m[1]?-1:1);return n>=-90&&n<=60?n:null;}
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
    const cities=[...s.matchAll(cityPattern)].filter(m=>{
        const name=m[0],i=m.index,before=s.slice(0,i),after=s.slice(i+name.length);
        if(/^[a-z]/i.test(name)&&(/[a-z]/i.test(s[i-1]||'')||/[a-z]/i.test(after[0]||'')))return false;
        return /(?:在|抵达|到达|来到|到了|回到|返回|迁往|迁居|搬到|飞到|前往|位于|现居|居住于|地点[：:])\s*(?:了\s*)?$/i.test(before)||/\b(?:in|at|to)\s+(?:the\s+)?$/i.test(before)||(!before.trim()&&(!after.trim()||/^\s*[｜|]/.test(after)));
    }).map(m=>m[0]);
    const fictional=s.match(/(?:在|抵达|到达|来到|位于|地点[：:]\s*)([\u4e00-\u9fa5]{2,8}(?:省|市|城|州|郡|镇|村|岛))(?=$|[\s，,。；;、的｜|])/);
    const departureMatch=s.match(departurePattern), departure=!!departureMatch&&!blockedDeparture.test(s.slice(0,departureMatch.index+departureMatch[0].length));
    const city=departureMatch&&!departure?'':cities.at(-1)||fictional?.[1]||'';
    const locationText=departureMatch?(departure?s.slice(departureMatch.index+departureMatch[0].length):''):s;
    const destinationMatch=locationText.match(placePattern);
    let place=cleanAutoLocation(destinationMatch?.[1]);
    place=place.replace(/^(?:我|你|他|她|我们|他们|她们|目前|现在|当前|位置|地点|角色|玩家|位于|身处|在)+/,'').trim();
    if(city && place.startsWith(city))place=place.slice(city.length).replace(/^的/,'');
    const status=s.split(/[｜|]/).map(x=>x.trim());
    const roomMatch=(place||status.find(x=>/卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room/i.test(x))||'').match(/(卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room)$/i);
    let room=roomMatch?.[1]||'';
    if(room&&place.endsWith(room))place=place.slice(0,-room.length).replace(/[·的]$/,'');
    if(!place&&room){const segment=status.find(x=>x.endsWith(room))||'';if(/^[^｜|]+[·的]$/.test(segment.slice(0,-room.length)))place=segment.slice(0,-room.length).replace(/[·的]$/,'');}
    const leaveRoom=/(?:离开|走出)(?:了)?(?:卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room|room)/i.test(s);
    if(departureMatch&&!destinationMatch)room='';
    const foreignWeather=!city&&[...s.matchAll(cityPattern)].some(m=>/^(?:的)?(?:天气|气温|温度|晴天|阴天|下雨|下雪|雨停)/i.test(s.slice(m.index+m[0].length)));
    const noRain=!foreignWeather&&/雨停|停止下雨|不再下雨|(?:没|没有|未|不)(?:有)?(?:下|在下)?雨|not (?:raining|snowing)/i.test(s);
    const weather=foreignWeather?null:/雨过天晴|转晴|放晴/i.test(s)?'晴':noRain?null:/(?:下起了?雨|下雨了|突如其来的雨|(?:雨点|雨滴).{0,12}(?:砸|落|打|拍|敲))/.test(s)?'雨':s.match(weatherPattern)?.[0]||null;
    return {region:city,place:roomPattern.test(place)?'':place,room,leaveRoom,departure,weather,noRain,temperature:foreignWeather?null:tempOf(s),indoorTemperature:indoorOf(s)};
}
// Prefer conventional names over narrative phrases when creating extra people.
const surnames='赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦尤许何吕施张孔曹严华金魏陶姜戚谢邹喻柏水窦章云苏潘葛奚范彭郎鲁韦昌马苗凤花方俞任袁柳鲍史唐费廉岑薛雷贺倪汤滕殷罗毕郝邬安常乐于时傅皮卞齐康伍余元卜顾孟平黄和穆萧尹姚邵湛汪祁毛禹狄米贝明臧计伏成戴宋谈茅庞熊纪舒屈项祝董梁杜阮蓝闵席季麻强贾路娄危江童颜郭梅盛林刁钟徐邱骆高夏蔡田樊胡凌霍虞万支柯卢莫经房裘缪干解应宗丁宣邓郁单杭洪包诸左石崔程嵇邢裴陆荣翁荀羊甄曲封芮储靳汲邴糜松井段富巫乌焦巴弓牧隗山谷车侯宓蓬全郗班仰秋仲伊宫宁仇栾暴甘钭厉戎祖武符刘景詹龙叶司欧慕诸上东方公尉迟令狐南宫阿小老';
function extraName(value) {
    const name=clean(value);
    if(/^(?:我|你|他|她|它|我们|你们|他们|她们|大家|有人|旁人|这个|那个|这里|那里|现在|目前|今天|明天|昨晚|今晚|清晨|早晨|午后|深夜|夜晚|白天|当时|之后|此前|晚上|窗外|屋外|室内|室外|天气|气温|时间|地点|位置|场所|房间|公园|城市|办公室|家里|公寓|卧室|客厅|学校|餐厅|故事|剧情|画面|镜头|阳光|灯光|窗户|门口|心情|空气|附近)/.test(name))return false;
    if(/(?:必须|应该|需要|一直|已经|刚刚|仍然|正在|可以|继续|想要|准备|打算|悄悄|缓缓|好像|天气|气温)/.test(name))return false;
    if(/^(?:小雨|小雪|大雨|大雪|暴雨|雷雨)$/u.test(name)||/[和与跟及、]/.test(name.slice(1,-1)))return false;
    if(/^[\u4e00-\u9fa5]{2,5}$/u.test(name))return surnames.includes(name[0]);
    return /^[A-Z][a-z]{1,20}$/.test(name)&&!/^(?:Someone|Nobody|Everybody|Outside|Inside|Today|Tonight|Tomorrow|Weather)$/i.test(name);
}
// Only explicit protagonist labels are authoritative; ordinary names and cast lists are not.
function principalCardData(card) {
    const names=new Set(),lines=[];let background=false,mainSection=false;
    const add=value=>{
        const cleaned=String(value||'').replace(/[（(][^）)]*[）)]/g,'').split(/[。；;]/)[0];
        const parts=cleaned.split(/[、，,\/|＆&+]|\s+and\s+/i).flatMap(part=>{
            const pair=part.trim().match(/^([\u4e00-\u9fa5·]{2,5})[和与]([\u4e00-\u9fa5·]{2,5})$/);return pair?[pair[1],pair[2]]:[part];
        });
        for(const part of parts){
            const name=clean(part).replace(/^[-*•\s]+|[-*•\s]+$/g,'');
            const descriptor=/(?:姓名|名字|性格|职业|年龄|性别|身份|身高|体重|生日|外貌|经历|背景|设定|状态|所在地|地区|备注|爱好|关系|工作|介绍|医生|护士|秘书|保安|助理|律师|老师|学生|经理|老板|司机|朋友|家人|冷淡|温柔|开朗|沉默|安静|严肃|高冷|成熟)/;
            if(/^[\u4e00-\u9fa5·]{1,5}$/.test(name)&&!/^(?:主角|人物|角色|男主|女主|配角|玩家|我|你|他|她)$/.test(name)&&!/^(?:我|你|他|她|它)/.test(name)&&!/(?:看见|看到|听说|遇见|遇到|发现|说道|表示|告诉)/.test(name)&&!descriptor.test(name))names.add(name);
            else if(/^[A-Z][a-z]{1,20}$/.test(name)&&extraName(name)&&!/^(?:doctor|nurse|secretary|guard|manager|teacher|student|age|personality|occupation|job|gender|appearance|background|traits|cold|kind|quiet)$/i.test(name))names.add(name);
        }
    };
    for(const raw of String(card||'').split(/\r?\n/)){
        const line=raw.trim();if(!line)continue;
        if(/^(?:[#*\-\s]*|【)(?:配角|路人|次要人物|背景人物|其他人物|人物介绍|人物列表|角色介绍|角色列表|家庭成员|supporting characters?|side characters?|npc)(?:[：:】\s]|$)/i.test(line)){background=true;mainSection=false;continue;}
        const header=line.match(/^(?:[#*\-\s]*|【)(?:主角名单|主要人物|主要角色|主角|protagonists?|main characters?)(?:】|[：:]?)\s*$/i);
        if(header){background=false;mainSection=true;continue;}
        const labelled=line.match(/^(?:[#*\-\s]*|【)(主角名单|主角(?:[一二三四五六七八九十\d]+)?|男主(?:[一二三四五六七八九十\d]+)?|女主(?:[一二三四五六七八九十\d]+)?|主要人物|主要角色|protagonists?|main characters?|male leads?|female leads?)(?:】)?\s*[：:]\s*(.+)$/i);
        if(labelled){background=false;const singular=/^(?:男主|女主|主角[一二三四五六七八九十\d])/i.test(labelled[1])||/^(?:male lead|female lead)$/i.test(labelled[1]);add(singular?labelled[2].split(/[，,；;]/)[0]:labelled[2]);lines.push(line);continue;}
        if(background)continue;
        const inline=line.match(/^[-*•\s]*([\u4e00-\u9fa5·]{1,8}|[A-Z][a-z]{1,20})\s*[（(](?:主角|男主|女主|protagonist|main character)[）)]/i);
        if(inline)add(inline[1]);
        else if(mainSection){const named=line.match(/^[-*•\s]*(?:姓名|名字|name)\s*[：:]\s*([\u4e00-\u9fa5·]{1,5}|[A-Z][a-z]{1,20})/i);const row=line.match(/^[-*•\s]*([\u4e00-\u9fa5·]{1,8}|[A-Z][a-z]{1,20})\s*[：:（(]/)||line.match(/^[-*•]\s*([\u4e00-\u9fa5·]{1,8}|[A-Z][a-z]{1,20})\s*$/);if(named)add(named[1]);else if(row)add(row[1]);}
        lines.push(line);
    }
    return {names:[...names],text:lines.join('\n')};
}
function groupCardTitle(name) {return /(?:多人|多角色|群像|角色合集|人物合集)|[、,，&＆+\/]/.test(name)||/[和与]/.test(name.slice(1,-1));}
export function principalWeatherNames(names={},card='') {
    const user=clean(names.user)||'玩家',character=clean(names.character)||'角色',marked=principalCardData(card).names.filter(n=>n!==user);
    const singleName=!groupCardTitle(character)&&(extraName(character)||/^[\u4e00-\u9fa5]$/.test(character));
    return [...new Set([user,...(marked.length?[...(singleName?[character]:[]),...marked]:groupCardTitle(character)?[]:[character])])];
}
function otherWeatherSubject(clause,idFor) {
    const ref=clause.match(/(?:看见|看到|听说|遇见|遇到|发现|同事|朋友|秘书|保安|家人|邻居)\s*([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})\s*(?:在|到了|来到|抵达|身处|位于)/);
    if(ref&&!idFor(ref[1])&&extraName(ref[1]))return true;
    const short=clause.match(/^\s*([\u4e00-\u9fa5])(?:在|到了|来到|抵达|身处|位于)/);
    if(short&&!/^(?:我|你|他|她|它)$/.test(short[1])&&!idFor(short[1]))return true;
    const match=clause.match(/^\s*(?:此时|现在|目前)?([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})(?:现在|目前|仍然|仍|已经)?(?:在|到了|来到|抵达|身处|位于)/);
    if(!match)return false;
    const name=match[1].replace(/(?:现在|目前|仍然|仍|已经|刚刚)$/,'');
    if(idFor(name)||/^(?:现在|目前|今天|天气|气温|室内|室外|窗外|屋外|这里|那里|此时|我们|咱们|他们|她们)$/.test(name)||/^(?:我|你|他|她)/.test(name))return false;
    return extraName(name)||/^(?:朋友|同事|秘书|保安|路人|家人|妈妈|爸爸|母亲|父亲|服务员|老板|经理|医生|同学|邻居)/.test(name);
}
function namedGroup(clause,idFor) {
    const match=clause.trim().match(/^(?:此时|现在|目前)?([\u4e00-\u9fa5]{1,8}(?:[和与跟及、][\u4e00-\u9fa5]{1,8})+)(?:现在|目前|仍然|仍)?(?:在|到了|来到|抵达|身处|位于)/);
    if(!match)return [];
    const names=match[1].split(/[和与跟及、]/).map(name=>name.replace(/(?:现在|目前|仍然|仍)$/,''));
    return names.length>=2&&names.every(name=>idFor(name))?names:[];
}
function namedPersonSubject(clause,name) {
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp(`^\\s*(?:此时|现在|目前)?${escaped}(?:现在|目前|仍然|仍|已经|刚刚)?(?:在|到了|来到|抵达|身处|位于|被|离开|走出)`).test(clause);
}
function normalizeSmart(entry, idFor) {
    if(!Array.isArray(entry?.weatherPeople))return [];
    return entry.weatherPeople.slice(0,12).map(x=>({id:idFor(clean(x?.name)), name:clean(x?.name), region:cleanAutoLocation(x?.region),place:cleanAutoLocation(x?.place),room:cleanAutoLocation(x?.room),weather:clean(x?.weather)||null,temperature:Number.isFinite(x?.temperature)&&x.temperature>=-80&&x.temperature<=60?x.temperature:null})).filter(x=>x.id);
}
export function deriveWeatherEngine({messages=[],storyDate=null, names={}, card='', smart=[], smartValidated=false, manual={}, days={}, seed='', options={}}) {
    const user=clean(names.user)||'玩家', character=clean(names.character)||'角色';
    const people=new Map([['user',person('user',user)],['character',person('character',character)]]);
    const cardData=principalCardData(card),principals=new Set(cardData.names.filter(n=>n!==user&&n!==character));
    const isGroupTitle=groupCardTitle(character)||(principals.size>0&&!extraName(character)&&!/^[\u4e00-\u9fa5]$/.test(character));
    const idFor=name=>!name?null:name===user||/^(?:玩家|user|我)$/i.test(name)?'user':(!isGroupTitle&&(name===character||(!principals.size&&/^(?:角色|character)$/i.test(name))))?'character':principals.has(name)?`person:${name}`:null;
    // Bound extra characters and historical snapshots even for very long chats.
    const ensure=(id,name)=>{if(!people.has(id)){if(people.size>=32)return null;people.set(id,person(id,name));}return people.get(id);};
    for(const name of principals)ensure(`person:${name}`,name);
    let date=null,time=null,femaleRef=null,maleRef=null; const history=new Map();
    let cardClauses=options.weatherAuto===false?[]:currentClauses(cardData.text).filter(clause=>{
        if(/出生|老家|家乡|故乡|籍贯|祖籍|长大|成长|曾在|曾去|以前|过去|过往|留学|读书|读大学|大学|求学|童年|毕业|住过|工作地|老公司|例如|比如|举例|示例|品牌|电话|视频通话|born|grew up|formerly|previously|studied|for example/i.test(clause))return false;
        return !/(?:工作|任职|公司位于|办公室位于)/.test(clause)||/(?:目前|现在|当前|现居|现住)/.test(clause);
    });
    let ignoreCardSubject=false;
    cardClauses=cardClauses.filter(clause=>{
        if(otherWeatherSubject(clause,idFor)){ignoreCardSubject=true;return false;}
        if((user&&clause.includes(user))||(!isGroupTitle&&character&&clause.includes(character))||[...principals].some(n=>clause.includes(n)))ignoreCardSubject=false;
        return !ignoreCardSubject;
    });
    const cardEntries=cardClauses.flatMap(clause=>{
        const match=clause.trim().match(/^(?:此时|现在|目前)?([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})(?:现在|目前)?(?:在|到了|来到|抵达|身处|位于|is at|is in|arrived at)/);
        const group=namedGroup(clause,idFor),fact=factOf(clause);
        if(!(fact.region||fact.place||fact.room))return [];
        if(group.length)return group.map(name=>({id:idFor(name),name,fact}));
        const known=[...principals].find(name=>namedPersonSubject(clause,name));
        if(known)return [{id:idFor(known),name:known,fact}];
        if(!match)return [];const name=match[1].replace(/(?:现在|目前|仍然|仍|一直|已经|刚刚)$/,''),id=idFor(name);
        return id?[{id,name,fact}]:[];
    });
    const multiCard=principals.size>0||isGroupTitle;
    if(multiCard)for(const entry of cardEntries){const p=ensure(entry.id,entry.name);if(p)applyFact(p,entry.fact,null);}
    else {
        const current=cardClauses.filter(clause=>/(?:目前|现在|当前|现居|现住)/.test(clause)&&factOf(clause).region);
        const cities=new Set(cardClauses.map(clause=>factOf(clause).region).filter(Boolean));
        const selected=current.length?current: cities.size<=1?cardClauses:[];
        applyFact(people.get('character'),factOf(selected.join('。')),null);
    }
    const acceptedSmart=options.weatherAuto===false?[]:smart.filter(x=>Number.isInteger(x.index)&&x.index>=0&&x.index<=messages.length&&(smartValidated||x.prefix===messagesHash(messages.slice(0,x.index))));
    const byIndex=new Map();for(const item of acceptedSmart){const list=byIndex.get(item.index)||[];list.push(item);byIndex.set(item.index,list);}
    const saveHistory=()=>{if(date){if(!history.has(date)&&history.size>=3660)history.delete(history.keys().next().value);history.set(date,{time,people:clonePeople(people)});}};
    const relocate=(p,loc)=>{
        const changed=p.region!==loc.region||p.place!==loc.place||p.room!==loc.room;
        if(p.region!==loc.region){p.weather=null;p.temperature=null;p.weatherDate=null;p.temperatureDate=null;p.noRainDate=undefined;}
        if(changed){p.indoorTemperature=null;p.indoorDate=null;p.sceneRevision++;}
        p.region=loc.region;p.place=loc.place;p.room=loc.room;
    };
    const togetherAt=(first,second,fact,anchor=null)=>{
        const a=people.get(first),b=people.get(second);if(!a||!b)return;
        const target=anchor?people.get(anchor):null;
        const region=fact.region||(target?target.region:(a.region&&a.region===b.region?a.region:''));
        const place=fact.place||(target?target.place:(a.place&&a.place===b.place?a.place:''));
        const room=fact.room||(target?target.room:(a.room&&a.room===b.room?a.room:''));
        const loc={region:region||'',place:place||'',room:room||''};
        const source=[target,a,b].find(p=>p&&region&&p.region===region&&((p.weatherDate===date&&(p.weather||p.noRainDate===date))||(p.temperatureDate===date&&p.temperature!=null)));
        const observed=source?{weather:source.weather,weatherDate:source.weatherDate,noRainDate:source.noRainDate,temperature:source.temperature,temperatureDate:source.temperatureDate}:null;
        if(target)relocate(anchor===first?b:a,loc);else {relocate(a,loc);relocate(b,loc);}
        if(observed)for(const p of [a,b]){
            if(!fact.weather&&!fact.noRain&&observed.weatherDate===date&&(observed.weather||observed.noRainDate===date)){p.weather=observed.weather;p.weatherDate=date;p.noRainDate=observed.noRainDate;}
            if(fact.temperature==null&&observed.temperatureDate===date&&observed.temperature!=null){p.temperature=observed.temperature;p.temperatureDate=date;}
        }
    };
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
        const declaredSpeaker=clean(msg.name),speakerId=msg.is_user?'user':declaredSpeaker?idFor(declaredSpeaker):(!multiCard?'character':null);
        let activeIds=speakerId?null:[];
        for(const raw of clauses) {
            const clause=raw.trim(); if(!clause)continue;
            const t=clause.match(timePattern);if(t)time=t[0];
            let ids=[];
            if(otherWeatherSubject(clause,idFor)){activeIds=[];continue;}
            const fact=factOf(clause),speaker=msg.is_user?'user':speakerId,listener=msg.is_user?'character':'user';
            const mentions=name=>!!name&&(name.length===1?namedPersonSubject(clause,name):clause.includes(name));
            if(!multiCard){const u=mentions(user),c=mentions(character);if(u!==c){if(/女主/.test(clause))femaleRef=u?'user':'character';if(/男主/.test(clause))maleRef=u?'user':'character';}}
            const together=/^\s*(?:此时|现在|目前)?(?:我们|咱们|我和你|你和我|他们|她们|双方|两人|二人|两个人)(?:(?:一起|一同|现在|目前|都|正在|已经|终于|后来|刚刚|仍然|一块|并肩|携手|又|也|还|刚|便)*)(?:在|到|抵达|来到|离开|走进|走入|进入|回到|相遇|碰面|会合|见面|同处|待在|没有|不能|不在|约好)|^\s*we\b/i.test(clause);
            if(together&&!multiCard)ids=['user','character'];
            else {
                if(mentions(user))ids.push('user');
                if(!isGroupTitle&&mentions(character))ids.push('character');
                for(const name of namedGroup(clause,idFor)){const id=idFor(name);if(id&&!ids.includes(id))ids.push(id);}
                for(const name of principals)if(namedPersonSubject(clause,name)){const id=idFor(name);if(id&&!ids.includes(id))ids.push(id);}
                const pronoun=clause.match(/^\s*(?:此时|现在|目前)?(女主|男主|我|你|他|她)(?:现在|目前|仍然|仍|已经|刚刚)?(?:在|被|抵达|到达|来到|回到|返回|到了|身处|位于|出去|出门|去逛街)/)?.[1];
                if(!ids.length&&pronoun&&activeIds&&activeIds.length===0&&/^(?:他|她)$/.test(pronoun))continue;
                if(!ids.length&&pronoun){const id=pronoun==='我'?speaker:pronoun==='你'?listener:pronoun==='女主'?femaleRef:pronoun==='男主'?maleRef:pronoun==='她'?femaleRef:(maleRef||(!multiCard?'character':null));if(id)ids.push(id);else continue;}
                const named=clause.match(/^\s*(?:此时|现在|目前)?([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})\s*(?:现在|目前)?(?:在|到了|来到|抵达|身处|位于|is at|is in|arrived at)/);
                if(!ids.length && named && (fact.region||fact.place||fact.room) && !/^(?:现在|目前|地点|位置|天气|气温|室外|户外|窗外|屋外|这里|那里|今天|此时|角色|玩家|我们|咱们)$/.test(named[1])) {const name=named[1].replace(/(?:现在|目前|仍然|仍|一直|已经|刚刚)$/,'');const id=idFor(name);if(id&&!ids.includes(id))ids.push(id);}
            }
            const plan=/(?:准备|打算|计划|约定|约好|想要|将要|即将|会去|会见|会面临|没有|没能|并未|未曾|不曾|不能|不会|不再|不在一起|从未|尚未|还没|未能|没见)/.test(clause);
            const direction=!plan&&/^\s*(?:此时|现在|目前)?我(?:已经|终于|刚刚)?(?:来到|到了|走到|回到)你身边/.test(clause)?listener:
                !plan&&msg.is_user&&/^\s*他(?:已经|终于|刚刚)?(?:来找|来到|到了)我(?:身边)?/.test(clause)?'user':null;
            const meeting=!plan&&(/(?:相遇|碰面|会合|见面|在一起|同处一地|待在一起)/.test(clause)||(together&&!!(fact.place||fact.room)));
            if(plan&&/(?:相遇|碰面|会合|见面|在一起|同处一地)/.test(clause))continue;
            if(meeting&&!ids.length&&!multiCard&&people.size===2)ids=['user','character'];
            if(direction&&!multiCard){togetherAt('user','character',fact,direction);ids=['user','character'];}
            else if(meeting&&ids.length===2)togetherAt(ids[0],ids[1],fact);
            if(ids.length)activeIds=ids;
            else ids=activeIds||(speakerId?[speakerId]:[]);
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
    const currentView=useCurrent||(validDate(storyDate)&&target===storyDate);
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
        const region=options.weatherRegion===false?'':p.region,place=options.weatherPlace===false?'':hideRegion(p.place),room=options.weatherPlace===false?'':hideRegion(p.room);
        const weather=options.weatherCondition===false?null:simulation.weather,temperature=options.weatherTemperature===false?null:simulation.temperature,indoor=options.weatherIndoor===false?null:indoorTemperature;
        const hasFacts=!!(region||place||room||weather||Number.isFinite(temperature)||Number.isFinite(indoor));
        return {id:p.id,name:p.name,region,place,room,weather,temperature,hasFacts,
            temperatureMin:options.weatherTemperature===false?null:(simulation.temperatureMin??null),temperatureMax:options.weatherTemperature===false?null:(simulation.temperatureMax??null),simulated:simulation.simulated,climate,dayOverride:!!day,
            indoorTemperature:indoor,
            locks:{location:!!loc,weather:!!saved.weather,temperature:!!saved.temperature,indoorTemperature:indoorLocked}};
    });
    return {date:target,time:selectedTime,people:output};
    };
    return {current:forDate(storyDate||date,true),forDate,sceneKey(id){const p=current.find(x=>x.id===id);if(!p)return null;const loc=manual[id]?.location;return sceneKey(loc?{...p,...loc}:p,storyDate||date);}};
}

// Presentation-only: preserve each person's stored and filtered fields. sceneRegion is
// a grouping hint, not a claim that an unknown person has a confirmed location.
function sceneWeatherLabel(value) {
    if(typeof value!=='string')return value??null;
    const text=value.trim(), key=text.toLowerCase();
    const aliases={'晴':'晴','晴天':'晴','晴朗':'晴','sunny':'晴','clear':'晴','clear skies':'晴',
        '阴':'阴','阴天':'阴','阴沉':'阴','overcast':'阴','多云':'多云','cloudy':'多云',
        '雨':'雨','下雨':'雨','雨天':'雨','rain':'雨','raining':'雨','雪':'雪','下雪':'雪','雪天':'雪','snow':'雪','snowing':'雪',
        '雾':'雾','雾天':'雾','起雾':'雾','fog':'雾','foggy':'雾'};
    return Object.hasOwn(aliases,key)?aliases[key]:text||null;
}
export function sceneWeatherPeople(people) {
    const copies=(Array.isArray(people)?people:[]).filter(p=>p&&typeof p==='object').map(p=>({
        ...p,weather:sceneWeatherLabel(p.weather),sceneRegion:typeof p.region==='string'?p.region.trim():'',
        ...(p.simulated&&typeof p.simulated==='object'?{simulated:{...p.simulated}}:{}),
        ...(p.locks&&typeof p.locks==='object'?{locks:{...p.locks}}:{}),
        ...(p.climate&&typeof p.climate==='object'?{climate:{...p.climate,...(Array.isArray(p.climate.weatherTypes)?{weatherTypes:[...p.climate.weatherTypes]}:{})}}:{})
    }));
    const numeric=['temperature','temperatureMin','temperatureMax'];
    const compatible=(a,b)=>{
        if(a.dayOverride||b.dayOverride)return false;
        if(a.weather&&b.weather&&a.weather!==b.weather)return false;
        return numeric.every(k=>!Number.isFinite(a[k])||!Number.isFinite(b[k])||a[k]===b[k]);
    };
    const regions=[...new Set(copies.map(p=>p.sceneRegion).filter(Boolean))];
    if(regions.length===1){
        const region=regions[0],known=copies.filter(p=>p.sceneRegion===region);
        for(const p of copies){
            if(p.sceneRegion||p.place||p.room||Number.isFinite(p.indoorTemperature)||p.dayOverride||!p.weather)continue;
            if(known.some(q=>q.weather&&q.weather===p.weather)&&known.every(q=>compatible(p,q)))p.sceneRegion=region;
        }
    }
    for(const region of regions){
        const peers=copies.filter(p=>p.sceneRegion===region&&!p.dayOverride);
        if(peers.length<2||peers.some((p,i)=>peers.slice(i+1).some(q=>!compatible(p,q))))continue;
        for(const p of peers){
            if(!p.weather){const donor=peers.find(q=>q.weather);if(donor){p.weather=donor.weather;p.simulated={...p.simulated,weather:!!donor.simulated?.weather};}}
            for(const key of numeric)if(!Number.isFinite(p[key])){const donor=peers.find(q=>Number.isFinite(q[key]));if(donor){p[key]=donor[key];if(key==='temperature')p.simulated={...p.simulated,temperature:!!donor.simulated?.temperature};}}
        }
    }
    return copies;
}

export const DEFAULT_WEATHER_TEMPLATE='当前天候：{内容}。';
export function getWeatherPromptView(state,mode) {
    if(!['player','notice','care','custom'].includes(mode))return {template:'',defaultTemplate:'',actual:'',example:''};
    const s=state?.settings||{};
    const fallback=mode==='custom'?'':DEFAULT_WEATHER_TEMPLATE;
    const saved=typeof s.weatherTemplate==='string'?s.weatherTemplate.trim():'';
    const template=saved||fallback;
    const render=value=>!value||!template?'':(template.includes('{内容}')?template.replaceAll('{内容}',value):`${value} ${template}`)+(mode==='care'?' 可结合天候自然参与剧情。':'');
    const people=sceneWeatherPeople(state?.weather?.people),groups=new Map();
    for(const p of people){
        const outdoor=[p.weather,Number.isFinite(p.temperature)?`室外${p.temperature}℃`:''].filter(Boolean);
        const own=[cleanAutoLocation(p.region),cleanAutoLocation(p.place),cleanAutoLocation(p.room),Number.isFinite(p.indoorTemperature)?`室内${p.indoorTemperature}℃`:''].filter(Boolean);
        if(!outdoor.length&&!own.length)continue;
        const key=JSON.stringify(p.sceneRegion&&outdoor.length&&!p.dayOverride?[p.sceneRegion,...outdoor]:[p.id||p.name,...outdoor]);
        if(!groups.has(key))groups.set(key,[]);groups.get(key).push({p,outdoor,own});
    }
    const facts=[...groups.values()].flatMap(group=>{
        group.sort((a,b)=>Number(!!b.p.region)-Number(!!a.p.region));
        const first=group[0],same=group.every(x=>JSON.stringify(x.own)===JSON.stringify(first.own))&&group.every(x=>!!x.p.region);
        if(same)return [`${group.map(x=>x.p.name).filter(Boolean).join('、')}：${[...first.own,...first.outdoor].join('，')}`];
        return group.map((x,i)=>`${x.p.name}：${[...x.own,...(i?['室外信息相同']:x.outdoor)].join('，')}`);
    }).join('；');
    const enabled=s.enabled!==false&&s.injectEnabled!==false&&s.weatherEnabled!==false&&s.weatherInject!==false&&(s.weatherMode||'notice')===mode&&mode!=='player';
    return {template,defaultTemplate:fallback,actual:enabled?render(facts):'',example:mode==='player'?'仅玩家查看，不发送提示词。':render('角色：晴，22℃')};
}
