import {deriveRegions,weatherRegionId,nowField,explicitSkyChange} from './weather-regions.js?v=0.1.52-beta.1';
export {weatherRegionId} from './weather-regions.js?v=0.1.52-beta.1';
import {parseDate, parseSceneClock, messagesHash, validDate, stripHiddenSceneBlocks} from './timeline.js?v=0.1.52-beta.1';
import {simulateWeather,smartWeatherFact,noSmartSkyHere,withoutIncidentalSky,displayTemperature,hasClimatePlace} from './weather.js?v=0.1.52-beta.1';

const clean=v=>typeof v==='string' ? v.trim().slice(0,80) : '';
const absent=/回忆|回想|想起|曾经|曾在|曾去|曾到|以前|从前|早年|当年|往事|梦见|梦中|做梦|计划|打算|准备(?:去|到|在|前往)|想去|(?:没有|并未|不|未曾|尚未|如果|假如)(?:在|到达|来到|抵达|去|前往)|将来|天气预报|预报|预计|预测|明天(?:去|到|会|要|见)|电话|视频通话|短信|出生|原籍|remembered|recalled|flashback|dream(?:ed|ing)?|planned|want to|born in|next (?:day|week)|tomorrow|phone|called|texted/i;
const futureMarker=/明天|明日|后天|大后天|下周|下星期|下个月|下月|明年|以后(?=会|将|要|可能|也许|预计|大概|有可能)|^以后|未来|将来|tomorrow|the day after tomorrow|next (?:week|month|year)|in the future/i;
function currentClauses(text) {
    const output=[];let forecast=false,remote=false,dreaming=false;
    // NEXT and CAL are separate status sections, not the present scene.
    const current=stripHiddenSceneBlocks(text).replace(/<!--[\s\S]*?-->/g,'').replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g,'')
        .replace(/<(?:NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:NEXT|CAL)\s*>/gi,'')
        .replace(/<GM变量(?:\s[^>]*)?>[\s\S]*?<\/GM变量\s*>/gi,'')
        .replace(/<(GM笔记|GM暗线|GM调度|blockquote)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
        .replace(/<(think|thinking|analysis|draft)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi,'')
        .replace(/<(?:think|thinking|analysis|draft)(?:\s[^>]*)?>[\s\S]*?(?=<(?:bbs_start|content|bbs_end|mise-en-scene)(?=[\s>])|$)/gi,'')
        .replace(/<\/?(?:bbs_start|bbs_end|content|mise-en-scene)\b[^>]*>/gi,'')
        .replace(/“[^“”]*”|「[^「」]*」|『[^『』]*』|"[^"\n]*"/g,quoted=>/NOW\s*[｜|：:][\s\S]*?梦境/i.test(quoted)?' ':quoted)
        .split(/\r?\n/).filter(line=>!/^\s*(?:GM笔记|GM调度|暗线(?:更新|信息|笔记)?)\s*[｜|：:]/i.test(line))
        .map(line=>{
            const fixedNow=/^\s*NOW\s*[｜|：:]/i.test(line);
            let visible=line.replace(/(?:^|[｜|])\s*(?:NEXT|CAL)\s*[｜|：:].*$/i,'');
            // 逗号分隔的 NOW 状态栏内嵌 NEXT/CAL 时，同样在状态字段边界截断。
            if(fixedNow)visible=visible.replace(/[，,]\s*(?:NEXT|CAL)\s*[｜|：:].*$/i,'');
            return fixedNow?nowField(visible):visible;
        }).join('\n');
    // 对白里说的天气（“今天会下雨吗？”“说不定会下雪呢”）不是眼前的天气；只认旁白和状态栏。
    // 中文引号成对有方向，可以跨行；引号里有温度或竖线的是状态栏字段，保留。
    const narration=current.split(/\r?\n/).map(line=>/^\s*(?:NOW|\[?Info)\s*[｜|]/i.test(line)?line:line.replace(/"[^"]*"/g,m=>/[℃°｜|]/.test(m)?m:' ')).join('\n')
        .replace(/“[^“”]{0,400}”|「[^「」]{0,400}」|『[^『』]{0,400}』/g,m=>/[℃°｜|]/.test(m)?m:' ');
    const parts=narration.split(/([。！？!?\n；;，,])/);
    for(let i=0;i<parts.length;i++) {
        const part=parts[i];
        if(/^[。！？!?\n；;]$/.test(part)){forecast=false;remote=false;dreaming=false;continue;}
        if(/^[，,]$/.test(part))continue;
        // 问句不是在描述眼前（“会下雨吗？”）
        if(/^[？?]$/.test(parts[i+1]||''))continue;
        if(/电话|视频通话|短信|phone|called|texted/i.test(part)){remote=true;continue;}
        if(remote)continue;
        // 梦里的地点和天气不是人在现实里的位置（共梦卡：各自在家睡着、梦里相见），这一句后面的都不算
        if(/梦里|梦中|梦境|梦见|梦到|做梦|入梦|梦乡|in (?:a|the|my|his|her) dream/i.test(part)){dreaming=true;continue;}
        if(dreaming)continue;
        if(forecast&&/(?:现在|此刻|目前|今天|当下|次日|翌日|第二天|the next day)/i.test(part))forecast=false;
        if(forecast)continue;
        const at=part.search(futureMarker);const current=at<0?part:part.slice(0,at);
        // 呼语“小雪，等我一下”后面的逗号不能把孤立人名切成一独立天气字段。
        if(at<0&&/^(?:小雪|小雨)$/.test(current.trim())&&/^[，,]$/.test(parts[i+1]||'')){
            let following=false;
            for(let j=i+2;j<parts.length;j++){const nextPart=parts[j];if(/^[。！？!?\n；;]$/.test(nextPart))break;if(nextPart.trim()){following=true;break;}}
            if(following)continue;
        }
        if(current.trim()&&!absent.test(current))output.push(current);
        if(at>=0)forecast=true;
    }
    return output;
}
const weatherPattern=/暴风雪|暴雨|雷阵雨|雷雨|阵雨|小雨|中雨|大雨|细雨|下雨|雨天|春雨|秋雨|晴朗|晴天|多云|阴天|阴沉|大雪|小雪|下起了?雪|下雪|雪天|雾天|起雾|大雾|晨雾|薄雾|浓雾|沙尘暴|雨夹雪|(?:thunderstorms?|heavy rain|light rain|showers?|rain(?:y|ing)?|sunny|clear skies|cloudy|overcast|snow(?:y|ing)?|fog(?:gy)?|sleet)\b/i;
export const cityPattern=/(北京|上海|广州|深圳|杭州|南京|苏州|成都|重庆|武汉|西安|天津|长沙|青岛|厦门|哈尔滨|香港|澳门|台北|东京|京都|大阪|首尔|曼谷|伦敦|巴黎|纽约|洛杉矶|悉尼|新加坡|Singapore|Beijing|Shanghai|Guangzhou|Shenzhen|Hangzhou|Chengdu|Chongqing|Tokyo|Kyoto|Osaka|Seoul|Bangkok|London|Paris|New York|Los Angeles|Sydney)/gi;
const placePattern=/(?:在|住在|现居(?:于)?|居住于|到了|来到|进入|走进|走入|身处|位于|抵达|at|in|inside|arrived at)\s*(?:了|the\s+)?([\u4e00-\u9fa5A-Za-z0-9·' -]{0,22}?(?:咖啡馆|咖啡店|商场|购物中心|百货商店|商店|餐厅|饭店|客栈|酒馆|茶馆|书店|医院|学校|学院|皇宫|王宫|宫殿|府邸|庭院|花园|公园|街道|车站|机场|旅馆|酒店|公寓|房子|家中|家里|公司|办公室|图书馆|森林|山庄|客厅|卧室|厨房|书房|房间|寝殿|寝宫|厢房|大殿|cafe|restaurant|hotel|apartment|house|home|office|park|school|palace|library|forest|bedroom|kitchen|living room|room))(?:里|内)?(?=$|[\s，,。；;！!、]|醒来|醒着)/i;
// Automatic place values must be locations, not fragments of movement or expulsion.
const departurePattern=/(?:被[^，。！？；;\n]{0,12}?)?(?:请出|请离|赶出|带离|带出|驱逐出|轰出|撵出|拖出|赶走|请走)(?:了)?|离开|走出|离去|(?:出去|出门|去)逛街|出去购物|left\b/i;
const blockedDeparture=/(?:没有|不是|没被|没能|并未|未曾|未被|未(?=离开|走出|赶出|带离)|不(?=离开|走出|赶出|带离)|不曾|不被|不会|不能|尚未|未能|不再|别|禁止|避免|免于|拒绝|不必|无须|不愿|如果|假如|要是|计划|打算|准备|可能|也许|担心|害怕|将要|即将|希望|或许|会被)/;
function cleanAutoLocation(value) {
    let text=clean(value);
    if(/(?:被[^，。！？；;\n]{0,12}?)?(?:请出|请离|赶出|带离|带出|驱逐出|轰出|撵出|拖出|赶走|请走)|离开|走出|离去/.test(text))return '';
    if(/进入|走进|走入|来到|抵达|到达|回到/.test(text))text=text.replace(/^.*?(?:进入|走进|走入|来到|抵达|到达|回到)(?:了)?/,'').trim();
    return text;
}
const roomPattern=/^(?:客厅|卧室|厨房|书房|房间|内间|外间|寝殿|寝宫|厢房|大殿|bedroom|kitchen|living room|room)$/i;
const timePattern=/凌晨|清晨|早晨|早上|上午|中午|午后|下午|傍晚|黄昏|晚上|夜晚|深夜|morning|noon|afternoon|evening|night|dawn|dusk/i;
function sceneSeason(clauses) {
    let season=null;
    for(const clause of clauses){
        const m=clause.match(/(?:年|季节\s*[：:]|^|[｜|])\s*(?:初|仲|暮|孟|季)?([春夏秋冬])(?=季|天|日|[·\s｜|]|$)/)||
            clause.match(/(?:^|[｜|\s])(?:初|仲|暮|盛|孟|季)([春夏秋冬])(?=$|[·\s｜|])/);
        if(m)season=m[1];
    }
    return season;
}
function backgroundRegions(clauses) {
    const openings=new Set(),places=[];
    for(const clause of clauses){
        const line=clause.trim();
        let m=line.match(/^(?:故事开场|剧情开场|开场地点|当前城市|主角现居)(?:在|于|位于|是|为|[：:])?\s*([\u4e00-\u9fa5A-Za-z·-]{2,24})$/);
        if(m&&isClimateRegion(m[1])&&!/[、和与及]/.test(m[1]))openings.add(m[1]);
        m=line.match(/^([\u4e00-\u9fa5]{2,20}?(?:宫|殿|府|宅|院|馆|寺|园|阁|客栈|书院))位于([\u4e00-\u9fa5A-Za-z·-]{2,24})$/);
        if(m&&isClimateRegion(m[2])&&!/^(?:另一个|另有|其他)/.test(m[1])&&!/[、和与及]/.test(m[2]))places.push({place:m[1],region:m[2]});
    }
    return place=>{
        const mapped=new Set(places.filter(p=>place&&place.startsWith(p.place)).map(p=>p.region));
        if(mapped.size>1||openings.size>1)return '';
        if(mapped.size&&openings.size&&[...mapped][0]!==[...openings][0])return '';
        return [...mapped][0]||[...openings][0]||'';
    };
}
// 只解析带单位的明示读数，并按原文明确的室内/室外标签或天气语境分类；语义归属交给智能识别。
const temperatureToken=/(?<![\d.])(零下|minus\s*)?([+-]?\d{1,2}(?:\.\d+)?)\s*(?:℃|°\s*c|摄氏度|度|celsius)(?![\d.])/gi;
const readingFieldSep=/[｜|，,;；。\r\n/／·]/;
const indoorTag=/(?:室内|屋内|房间内|房间里|房内|室温|车内|车厢内|舱内|花房|温室|客厅|卧室|书房|房间|indoors?|room temperature)/gi;
const outdoorTag=/(?:室外|户外|露天|外面|outdoors?|outside)/gi;
const skyContext=/(?:雨后|夜色|清晨|早晨|傍晚|夜间|深夜|凌晨)/;
const skyWordContext=/(?:晴|阴|多云|雨夹雪|小雨|中雨|大雨|暴雨|细雨|阵雨|雷阵雨|雷雨|小雪|大雪|暴风雪|雨|雪|雾)(?=$|[\s，,｜|（(℃+\-零下\d]|天|朗|后|夜|色|温|暖|寒|凉|热|微|转)/;
const readingIgnoreBefore=/(?:体温|body temperature|发烧|水温|热水|冷水|温水|开水|洗澡水|浴缸|泳池|饮用水|茶水|饮料|饮品|热饮|冷饮|咖啡(?!馆|厅|店)|热茶|奶茶|牛奶|食物|饭菜|热汤|浓汤|汤(?!臣)|粥|面包|烤肉|火锅|烤箱|油温|锅温|设定|设置|设为|设成|设定为|调到|调至|调成|定在|开到|开至|打到|预设|目标|温控器?|遥控器?|恒温器|控制器|档位|出风口|送风口|回风口|排风口|进风口|风口|机器|设备)[^，。；;｜|\d]{0,5}$/i;
const readingIgnoreAfter=/^\s*(?:的)?(?:体温|热水|冷水|温水|开水|洗澡水|浴缸|泳池|饮用水|茶水|饮料|饮品|热饮|冷饮|咖啡|热茶|奶茶|牛奶|食物|饭菜|热汤|浓汤|汤|粥|面包|烤肉|火锅|水(?!果|平|泥|电)|设定|设置|出风口|送风口|回风口|排风口|风口)/i;
const readingRangeBefore=/(?:零下|minus\s*|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度|celsius)?\s*(?:[-~～—–至到]|to)\s*$/i;
const readingRangeAfter=/^\s*(?:[-~～—–至到]|to)\s*(?:零下|minus\s*|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度|celsius)/i;
export function sceneTemperatureReadings(text) {
    const source=String(text||''),found=[];let prevEnd=0;
    for(const match of source.matchAll(temperatureToken)) {
        const between=source.slice(prevEnd,match.index);
        let cut=-1;for(const ch of '｜|，,;；。\r\n/／·')cut=Math.max(cut,between.lastIndexOf(ch));
        const fieldStart=cut>=0?prevEnd+cut+1:(prevEnd>0?prevEnd:0);
        const before=source.slice(fieldStart,match.index);
        const rawBefore=source.slice(Math.max(0,match.index-16),match.index);
        const rawAfter=source.slice(match.index+match[0].length);
        const after=rawAfter.split(readingFieldSep,1)[0].slice(0,16);
        const value=match[1]?-Math.abs(Number(match[2])):Number(match[2]);
        const lastOutdoor=[...before.matchAll(outdoorTag)].at(-1)?.index??-1;
        const lastIndoor=[...before.matchAll(indoorTag)].at(-1)?.index??-1;
        let previousField='';
        if(!before.trim()){
            const prior=source.slice(0,fieldStart);
            let priorCut=-1;for(const ch of '｜|，,;；。\r\n/／·')priorCut=Math.max(priorCut,prior.lastIndexOf(ch,Math.max(0,fieldStart-2)));
            previousField=prior.slice(priorCut+1,Math.max(priorCut+1,fieldStart-1));
        }
        let kind='unlabelled';
        if(lastOutdoor>=0&&lastOutdoor>lastIndoor)kind='outdoor';
        else if(lastIndoor>=0)kind='indoor';
        else if(/气温\s*[:：]?\s*$/.test(before))kind='outdoor';
        else if(skyContext.test(before)||skyWordContext.test(before)||(!before.trim()&&(skyContext.test(previousField)||skyWordContext.test(previousField))))kind='sky';
        const invalid=readingIgnoreBefore.test(before)||readingIgnoreAfter.test(after)||readingRangeBefore.test(rawBefore)||readingRangeAfter.test(rawAfter);
        found.push({value,kind,valid:!invalid&&Number.isFinite(value)&&Math.abs(value)<=90,start:match.index,end:match.index+match[0].length});
        prevEnd=match.index+match[0].length;
    }
    return found;
}
export function supportsTemperatureReadings(text,temperature,indoorTemperature) {
    const tokens=sceneTemperatureReadings(text).filter(t=>t.valid);
    return {
        temperature:typeof temperature==='number'&&Number.isFinite(temperature)&&tokens.some(t=>t.value===temperature&&t.kind!=='indoor'),
        indoorTemperature:typeof indoorTemperature==='number'&&Number.isFinite(indoorTemperature)&&tokens.some(t=>t.value===indoorTemperature&&t.kind!=='outdoor'&&t.kind!=='sky')
    };
}
// 只有原文明确把某个房间的读数与当前所在房间区分开时，才拒绝把别的房间算作当前室温。
const roomReadingWord=/(?:内间|外间|前厅|客厅|大厅|门厅|餐厅|包厢|包间|房间|卧室|书房|厢房|寝殿|寝宫|室|厅|房|廊|堂)$/;
const genericRoomReading=/^(?:室内|屋内|房间内|房内|车内|车厢内|这里|此处|里面|内部|环境|现在|此时)$/;
export function indoorTemperatureFitsRoom(text,indoorTemperature,room,sceneText='') {
    if(typeof indoorTemperature!=='number'||!Number.isFinite(indoorTemperature))return false;
    const current=clean(room)||clean(String(sceneText||'').match(/(?:你|玩家|主角|角色|我)?(?:现在|此刻)?所在(?:的)?([\u4e00-\u9fa5]{1,4}?(?:内间|外间|房间|卧室|客厅|书房|包厢|包间|厢房|寝殿|寝宫|室|厅|房))/)?.[1]).replace(/^的/,'');
    const tokens=sceneTemperatureReadings(text).filter(t=>t.valid&&t.value===indoorTemperature&&t.kind!=='outdoor'&&t.kind!=='sky');
    if(!tokens.length)return false;
    if(!current)return true;
    return tokens.some(token=>{
        let fieldStart=0;for(let i=token.start-1;i>=0;i--){if(/[｜|，,;；。\r\n/／·]/.test(text[i])){fieldStart=i+1;break;}}
        const before=text.slice(fieldStart,token.start).trim();
        let label=before.replace(/(?:温度|气温|室温|大约|约|为|是|达|有)\s*$/,'').trim();
        if(/^(?:现在|此刻|此时)/.test(label)&&roomReadingWord.test(label))label=label.replace(/^(?:现在|此刻|此时)/,'');
        const indoorOwner=label.match(/(?:你|玩家|主角|角色|我)(?:现在|此刻)?所在(?:的)?([\u4e00-\u9fa5]{1,4}?(?:内间|外间|房间|卧室|客厅|书房|包厢|包间|厢房|寝殿|寝宫|室|厅|房))$/)?.[1];
        if(indoorOwner)label=indoorOwner;
        if(!label||genericRoomReading.test(label))return true;
        if(label===current||label.endsWith(current))return true;
        return !roomReadingWord.test(label);
    });
}
const standardSky='暴风雪|暴雨|雷阵雨|雷雨|阵雨|小雨|中雨|大雨|细雨|下雨|雨天|春雨|秋雨|晴朗|晴天|多云|阴天|阴沉|大雪|小雪|下起了?雪|下雪|雪天|雾天|起雾|大雾|晨雾|薄雾|浓雾|沙尘暴|雨夹雪|雨后初晴|雨后夜色|雨后|阴闷|雨停|晴|阴|雨|雪|雾';
const standardSkyEnd='(?=$|[^\\u4e00-\\u9fa5]|零下|[+-]?\\d|室外|室内|屋内|夜|初|幕|微|清|寒|暖|凉|热)';
const standardSkyStart=new RegExp(`^(?:(?:窗外|室外|户外|外面|天空)\\s*(?:的|天气|天候)?\\s*)?(?:${standardSky})${standardSkyEnd}`);
const standardSkyOutdoor=new RegExp(`^(?:窗外|室外|户外|外面|天空)(?:(?!先是|先下|后来|没多久|一会儿|忽然|突然|转|变)[^｜|\\d]){0,10}(?:${standardSky})(?=$|[\\s，,（(℃+\\-零下\\d])`);
const standardSkyCompact=/^(?:室外|户外)[^｜|]{0,18}(?:阴闷|雨停)/;
function standardWeather(line,weather) {
    if(!weather)return false;
    for(const raw of String(line||'').split(/[｜|·/／]/)) {
        const seg=raw.trim().replace(/^["'“”「」『』]+/,'');
        if(!seg||!seg.includes(weather))continue;
        if(new RegExp(`^(?:天气|天候)\\s*[：:]?\\s*(?:${standardSky})${standardSkyEnd}`).test(seg))return true;
        if(standardSkyStart.test(seg)||standardSkyOutdoor.test(seg)||standardSkyCompact.test(seg))return true;
    }
    return false;
}
function readingStrength(line,fact) {
    const tokens=sceneTemperatureReadings(line).filter(t=>t.valid);
    return {
        weather:standardWeather(line,fact?.weather),
        temperature:Number.isFinite(fact?.temperature)&&tokens.some(t=>(t.kind==='outdoor'||t.kind==='sky')&&t.value===fact.temperature),
        indoorTemperature:Number.isFinite(fact?.indoorTemperature)&&tokens.some(t=>t.kind==='indoor'&&t.value===fact.indoorTemperature)
    };
}
function temperatureValues(s) {
    const tokens=sceneTemperatureReadings(s).filter(t=>t.valid);
    const outdoor=tokens.find(t=>t.kind==='outdoor');
    const sky=tokens.find(t=>t.kind==='sky');
    const free=tokens.filter(t=>t.kind==='unlabelled');
    const outside=outdoor?outdoor.value:sky?sky.value:free.length===1?free[0].value:null;
    const inside=tokens.find(t=>t.kind==='indoor')?.value??null;
    return {
        temperature:outside!==null&&outside>=-80&&outside<=60?outside:null,
        indoorTemperature:inside!==null&&inside>=-90&&inside<=60?inside:null
    };
}
// Accept arbitrary fictional names only where the text marks a location field or
// uses a structured scene line. Free prose must contain a bounded place form.
// 室内、住处、床铺一类的说法不能当地区；地名仅仅含“家”（如万家星）不据此误杀。
const homeLike=value=>/^(?:家|家里|家中|住所|住处)$/.test(value)||/(?:^|的)家(?:里|中)?(?:$|[·>＞-])/.test(value)
    ||/^(?:我|你|他|她|它|我们|你们|他们|她们|玩家|角色|小[\u4e00-\u9fa5]{1,4})家(?:里|中)?(?:$|[·>＞-])/.test(value);
const indoorLike=value=>(homeLike(value)||/卧室|被窝|被子|床|房间|屋|室|厅|厨房|书房|浴室|卫生间|阳台|宿舍|寝|楼上|楼下|窝|里$|内$|中$/.test(value))
    &&!/(?:省|市|城|州|郡|县|镇|村|岛|国|都|京|港|区|旗|盟|星)$/.test(value);
const PROVINCES='内蒙古|新疆|西藏|宁夏|广西|黑龙江|吉林|辽宁|河北|河南|山东|山西|陕西|甘肃|青海|四川|云南|贵州|湖南|湖北|江西|江苏|浙江|安徽|福建|广东|海南|台湾';
const REGION_SUFFIX='(?:特别行政区|自治区|自治州|省|市|城|州|郡|县|镇|村|岛|旗|盟|星)';
const NOT_DE='(?:(?!的)[\\u4e00-\\u9fa5])';
const attachedRegion=new RegExp(`^(${NOT_DE}{2,8}?(?:${REGION_SUFFIX}|区)|${PROVINCES})(?=.)`);
const administrativeEnd=new RegExp(`${REGION_SUFFIX}$`);
const venueEnd=/(?:府邸|宫|殿|府|宅|厅|房|室|院|馆|店|寺|庙|楼|阁|斋|舍|堂|公寓|办公室|公园|车站|街道|港口|码头|广场|露台|山庄|客栈|书院|旅馆|宾馆|别墅|大厦|商场|餐厅|医院|学校|机场|会所|会展中心|避雨廊|走廊|长廊|\b(?:hotel|apartment|restaurant|office|room|hall))$/i;
const floorToken=/(?:地下|地上|负|第)?[0-9零〇一二两三四五六七八九十百]+(?:层|楼)|(?:[BL]\d+|\d+F)(?![A-Za-z\d])/i;
const functionZone=/(?:候场|等候|候车|候机|寄存|接待|签到|检票|安检|休息|服务|用餐|取餐|更衣|办公|排队)区(?:域)?$/;
function venueDetail(value) {
    const text=value.normalize('NFKC');
    if(functionZone.test(text))return true;
    const floor=text.match(floorToken);
    return !!floor&&(floor.index+floor[0].length===text.length||venueEnd.test(text.slice(0,floor.index).trim())
        ||(floor.index===0&&!administrativeEnd.test(text)));
}
const venueLike=value=>venueEnd.test(value)||venueDetail(value)||indoorLike(value);
// 已知城市后的多层建筑/街巷/方位复合地址按“城市 + 场所”拆分，但不截断正常行政/古风地区名。
const placeAdminTail=/^(?:特别行政区|自治区|自治州|省|市|城|都|州|郡|县|镇|村|岛|区|旗|盟|星)/;
const placeWeatherTail=/^(?:的|天气|气温|温度|气候|晴|雨|雪|雾|阴|多云)/;
const addressVenue=/(?:写字楼|办公楼|商场|广场|戏院|影院|剧院|电影院|大厦|大楼|公寓|酒店|旅馆|客栈|餐厅|饭店|医院|学校|大学|学院|车站|机场|码头|港口|银行|公司|机构|图书馆|博物馆|超市|商店|公园|公馆|别墅|街|路|道|巷|弄)/;
const addressPart=/(?:楼|层|院|馆|廊|门|口|入口|出口|门前|门口|廊下|下|外|旁|边|内|中|区|乡|镇|村|站|场|桥|塔|寺|庙|室|厅|房|店)/;
const compoundAddress=value=>value.length>=4&&addressVenue.test(value)&&addressPart.test(value);
// 常见城市后紧接的行政区、街巷或地段写法，按城市级归属地区，余下部分作场所。
const areaTailPattern=/^[\u4e00-\u9fa5]{1,6}?(?:新区|区|县|镇|乡|村|街道|大道|街|路|道|巷|弄|湾|邨|坊|里|苑)/;
// 行政区全名归一：省+市+区县只保留市，只有省份时沿用省；香港、澳门按特别行政区归一。
const CN_PROVINCES='黑龙江|内蒙古|新疆|西藏|宁夏|广西|吉林|辽宁|河北|河南|山东|山西|陕西|甘肃|青海|四川|云南|贵州|湖南|湖北|江西|江苏|浙江|安徽|福建|广东|海南|台湾';
const CN_ADMIN_CITIES=['北京','上海','广州','深圳','杭州','南京','苏州','成都','重庆','武汉','西安','天津','长沙','青岛','厦门','哈尔滨','香港','澳门','台北','高雄','石家庄','太原','呼和浩特','长春','济南','郑州','合肥','南昌','福州','南宁','海口','贵阳','兰州','西宁','银川','乌鲁木齐','大连','无锡','宁波','温州','佛山','东莞','珠海','烟台','桂林','三亚','嘉兴','扬州','镇江','开封','洛阳','荆州','宣城','沈阳','昆明','拉萨'].sort((a,b)=>b.length-a.length);
const HK_ADMIN_DISTRICTS=['香港岛','香港島','港岛','港島','九龙','九龍','新界','铜锣湾','銅鑼灣','尖沙咀','尖沙嘴','湾仔','灣仔','湾仔区','灣仔區','旺角','油麻地','北角','沙田','屯门','屯門','元朗','大埔','荃湾','荃灣','葵涌','将军澳','將軍澳','红磡','紅磡','观塘','觀塘','深水埗','黄大仙','黃大仙','离岛','離島','上环','上環','西环','西環','中环','中環','半山','跑马地','跑馬地','浅水湾','淺水灣','赤柱','太平山','维多利亚港','維多利亞港'].sort((a,b)=>b.length-a.length);
function administrativeLocation(text) {
    const sar=text.match(/^(香港特别行政区|香港特別行政區|澳门特别行政区|澳門特別行政區)[\s·>＞-]*(.*)$/);
    if(sar){
        const region=/^香港/.test(sar[1])?'香港':'澳门';
        const tail=sar[2].trim();
        return {region,place:tail};
    }
    const m=text.match(new RegExp(`^(?:中国)?(${CN_PROVINCES})(省|自治区|壮族自治区|回族自治区|维吾尔自治区)?(.*)$`));
    if(!m)return null;
    const [,prov,suffix,restRaw]=m;
    if(!suffix&&/^市/.test(restRaw)){
        const rest=restRaw.slice(1).replace(/^[·>＞\s-]+/,'');
        return {region:prov+'市',place:rest,climateReference:prov};
    }
    const cleanTail=value=>value.replace(/^[·>＞\s-]+/,'');
    const cityAt=tail=>{
        const cm=tail.match(/^([\u4e00-\u9fa5]{1,10}?(?:自治州|地区|盟|市))(.*)$/);
        if(cm&&!/^(?:市辖区|市区)/.test(tail))return {region:cm[1],place:cleanTail(cm[2])};
        const known=CN_ADMIN_CITIES.find(name=>tail.startsWith(name));
        if(known)return {region:known,place:cleanTail(tail.slice(known.length))};
        return null;
    };
    if(suffix){
        const region=prov+suffix,tail=cleanTail(restRaw);
        if(!tail)return {region,place:''};
        const city=cityAt(tail);
        return city?{...city,climateReference:prov}:{region,place:tail};
    }
    if(!restRaw)return {region:prov,place:''};
    if(/^[·>＞\s-]/.test(restRaw)){
        const tail=cleanTail(restRaw),city=cityAt(tail);
        return city?{...city,climateReference:prov}:{region:prov,place:tail};
    }
    // 省略“省”时只接受后面确实跟着市/州/地区/盟或已知城市；普通词如“江苏路”“广东话”不按省拆。
    const city=cityAt(restRaw);
    return city?{...city,climateReference:prov}:null;
}
// Split only automatic location evidence. A venue remains a room-temperature
// anchor, but only a separate or address-shaped region prefix can label it.
export function splitAutoLocation(value) {
    const text=clean(value);
    if(!text)return {region:'',place:''};
    const admin=administrativeLocation(text);
    if(admin)return admin;
    const hyphenHead=text.split('-',1)[0];
    const separators=venueLike(hyphenHead)||/(?:城|市|州|郡|镇|村|岛|区|王都)$/.test(hyphenHead)?/[·>＞-]/:/[·>＞]/;
    const [head,...rest]=text.split(separators);
    const explicit=head.match(attachedRegion)?.[1];
    const known=[...head.matchAll(cityPattern)].find(m=>m.index===0&&(!/^[a-z]/i.test(m[0])||!/[a-z]/i.test(head[m[0].length]||'')))?.[0];
    for(const prefix of [known,explicit]) {
        if(!prefix||venueLike(prefix))continue;
        const after=head.slice(prefix.length),tail=after.replace(/^的/,'').trim();
        const citySuffix=prefix===known&&!prefix.endsWith('市')&&tail.startsWith('市')&&tail.length>1?'市':'';
        const areaTail=citySuffix?tail.slice(1):tail;
        const address=areaTail.match(/^[\u4e00-\u9fa5]{1,8}?(?:区|路|街|苑)/)?.[0];
        const hasAddress=address&&!venueLike(address);
        // An unseparated fictional suffix can be part of the venue name itself.
        if(prefix!==known&&/[星城]$/.test(prefix)&&!/^(?:的|\s)/.test(after)&&!hasAddress)continue;
        const hkTail=areaTail&&HK_ADMIN_DISTRICTS.some(name=>areaTail.startsWith(name));
        if(areaTail&&(venueLike(areaTail)||hasAddress||areaTailPattern.test(areaTail)||hkTail||(/市$/.test(prefix)&&/(?:区|路|街|宅|楼|房|厅|店|苑|室|院|公寓|卧|别墅|大厦|站)/.test(areaTail))))return {region:prefix+citySuffix,place:[areaTail,...rest].join('·')};
        const fullTail=[tail,...rest].join('');
        if(prefix===known&&fullTail&&!placeAdminTail.test(tail)&&!placeWeatherTail.test(tail)&&compoundAddress(fullTail))return {region:prefix+citySuffix,place:[areaTail,...rest].join('·')};
    }
    return venueLike(head)||(!known&&head===text&&compoundAddress(head))?{region:'',place:text}:{region:head,place:rest.join('·')};
}
function markedLocation(s) {
    const labelled=s.match(/(?:地点|位置|所在地)\s*[：:]\s*([^｜|\s，,。；;！!\]】]+)/)||s.match(/(?:^|[\s｜|>】])(?:地点|位置|所在地|所在|当前位置|当前地点)\s*[｜|]\s*([^｜|\s，,。；;！!\]】<]+)/);
    const now=/^\s*(?:NOW\s*[｜|：:]\s*)?\[?\s*(?:场景\s*[｜|：:]\s*)?/i;
    const body=s.replace(now,'').replace(/\]\s*$/,'').trim();
    const fields=body.split(/[｜|]/).map(x=>x.trim());
    // An unmarked "name｜value" row is a scene line only when the value is a real date or
    // weather reading. Status rows such as "数值｜35/100" or "待办｜事项" are not places.
    const sceneMeta=/^\d{4}[年/.-]\d{1,2}|(?:^|[^\d/])\d{1,2}\s*[/.-]\s*\d{1,2}(?![\d%/])|\d{1,2}\s*月\s*\d{1,2}\s*[日号]?|[\d一二三四五六七八九十百千元正]+年|[正一二三四五六七八九十冬腊]{1,2}月(?:初|十|廿)|^(?:晴|阴|多云|小雨|中雨|大雨|暴雨|雷雨|细雨|雨|雪|雾)|天气|气温|室[内外]|-?\d{1,2}(?:\.\d+)?\s*(?:℃|°)/;
    // The first field of such a row must not be a status label, a day count or a time of day; a
    // two-field row also needs a place-shaped name (城/市/宫/店…) or a known city.
    const labelRow=/^(?:日期|时间|时刻|当前时间|今日|备注|日程|行程|安排|姓名|名字|角色|人物|对象|关系|身份|事件|标题|提醒|天气|气温|温度|体温|心情|状态|好感度?|生日|纪念日|经期|月经|周期|孕期|倒计时|计划|约会|任务|待办|进度|剧情进度|上次|下次|最近|第[\d一二三四五六七八九十百]+[天日章幕回话集]|(?:周|星期|礼拜)[一二三四五六日天])/;
    const placeLike=value=>venueDetail(value)||/(?:市|城|州|郡|镇|村|岛|区|县|省|国|都|京|港|宫|殿|府|馆|楼|阁|院|寺|园|山|湖|海|街|路|站|店|家|室|厅|房|宅|公寓|星)(?:$|[·>＞-])/.test(value)||(value.match(cityPattern)||[]).length>0;
    const marked=/^\s*NOW\s*[｜|：:]/i.test(s)||/^\s*\[?场景\s*[｜|：:]/.test(s);
    const head=(fields[0]||'').split(/\s+/)[0];
    const generic=!marked&&fields.length>1&&!/%/.test(fields[1])&&sceneMeta.test(fields[1])&&!labelRow.test(head)&&!timePattern.test(head)&&(placeLike(head)||fields.length>2&&fields.slice(1).some(field=>/晴|阴|雨|雪|雾|多云|℃|°|气温|天气/.test(field)));
    const structured=marked||generic;
    // A bracketed heading such as 【示例市】4月13日 细雨 names the scene when a date or weather follows it.
    // 【2026年7月3日 周五 14:00】【示例市·家中】：时间写在前一个方括号里时，后面的方括号同样是地点
    const dated=s.match(/^\s*[【\[][^【】\[\]]*?(?:\d{1,2}[:：]\d{2}|\d{1,2}月\d{1,2}日|\d{4}[-/年])[^【】\[\]]*[】\]]\s*(?=[【\[])/);
    const bracket=s.slice(dated?dated[0].length:0).match(/^\s*[【\[]\s*([^【】\[\]\s｜|:：]{2,30})\s*[】\]]\s*(.*)$/);
    const bracketed=bracket&&placeLike(bracket[1])&&!labelRow.test(bracket[1])&&(dated||sceneMeta.test(bracket[2].trim()))?bracket[1]:'';
    const isLocationToken=value=>/^[\u4e00-\u9fa5A-Za-z0-9'·>＞-]{2,60}$/.test(value.normalize('NFKC'))&&
        !/^(?:我|你|他|她|我们|他们|她们)/.test(value)&&
        !/(?:进入|走进|离开|走出|赶出|请出|站在|坐在|躺在|走到|来到|到达|回到|抵达|等候(?!区)|奔跑|打算|准备|想去|计划|回忆|电话|天气|温度|时间|现在|此刻|明天|今天|场景|路线|通往|前往|经过|走向|指令)/.test(value)&&
        (!/^\d/.test(value.normalize('NFKC'))||venueDetail(value))&&
        !/^(?:[子丑寅卯辰巳午未申酉戌亥]时|晴(?:天|朗)?$|阴(?:天)?$|雨(?:天)?$|雪(?:天)?$|雾(?:天)?$|多云$|气温$|地点$|位置$)/.test(value)&&
        !/^(?:[小中大暴细毛阵雷冻]{1,2}(?:雨|雪)|雷阵雨|雨夹雪|大雾|浓雾|雾霾|霾)$/.test(value)&&
        !/(?:\d|[一二三四五六七八九十百元]+)年/.test(value);
    const first=marked?fields.map(field=>field.split(/\s+/)[0]).find(isLocationToken)||'':generic&&isLocationToken(head)?head:'';
    const prose=s.match(/(?:在|住在|现居(?:于)?|居住于|位于|身处|来到|抵达)\s*([\u4e00-\u9fa5]{2,12}·[\u4e00-\u9fa5]{1,12})(?=$|[\s，,。；;！!、｜|])/)
        ||s.match(/(?:在|住在|现居(?:于)?|居住于|位于|身处|来到|抵达)\s*([\u4e00-\u9fa5A-Za-z0-9·'-]{2,24}?(?:府邸|宫|殿|府|宅|馆|院|站|园|楼|阁)(?:[·>＞-][\u4e00-\u9fa5A-Za-z0-9·>＞'-]{1,30})?)(?=$|[\s，,。；;！!、｜|])/);
    const detail=s.match(/(?:在|来到|抵达|到达|到了|回到|位于|身处|进入|走进|走入)\s*(?:了)?([\u4e00-\u9fa5A-Za-z0-9'·>＞-]{2,60}?)(?=$|[\s，,。；;！!、｜|]|等候(?!区)|等待|醒来)/)?.[1]||'';
    const value=labelled?.[1]||bracketed||first||prose?.[1]||(detail.split(/[·>＞]/).some(venueDetail)?detail:'');
    if(!isLocationToken(value))return null;
    const location=splitAutoLocation(value);
    const rest=location.place.split('·');
    if(location.region && location.place && (
        (/(?:城|市|州|郡|镇|村|岛)$/.test(location.region)&&rest.some(part=>/(?:城|市|州|郡|镇|村|岛)$/.test(part)))
        || (value.match(cityPattern)||[]).length>1))return null;
    return location;
}
function climateHintOf(s) {
    if(/回忆|曾经|从前|以前|家乡|故乡|老家|原籍|旅行计划|计划|打算|将来|未来|如果|假如|可能|也许|据说|听说|并非|不是|没有/.test(s))return null;
    const match=s.match(/(?:^|[｜|])\s*(?:(?:当地|本地|此地)气候\s*[：:是为]\s*(干燥|炎热|湿润|寒冷|温和)(?:气候)?|(?:这里|此地|当地)(?:是|属于)(沙漠|荒漠)气候|(?:这里|此地|当地)(?:常年|终年|全年)(干燥|炎热|湿润|寒冷|温和))(?=$|[｜|\s。！？])/);
    const value=match&&(match[1]||match[2]||match[3]);
    return ({干燥:'dry',沙漠:'dry',荒漠:'dry',炎热:'hot',湿润:'wet',寒冷:'cold',温和:'temperate'})[value]||null;
}
const climateCodes={干燥:'dry',沙漠:'dry',荒漠:'dry',炎热:'hot',湿润:'wet',寒冷:'cold',温和:'temperate'};
const isClimateRegion=value=>typeof value==='string'&&/^[\u4e00-\u9fa5A-Za-z·-]{2,24}$/.test(value)&&
    !/^(?:这里|此地|当地|本地|地区|地点|场景|天气|气候|人物|玩家|主角)$/.test(value)&&
    !/(?:回忆|故乡|家乡|老家|计划|前往|来到|离开|旅行|天气|气候)/.test(value)&&!venueLike(value);
function regionClimateOf(text) {
    if(/回忆|曾经|从前|以前|家乡|故乡|老家|原籍|计划|打算|将来|未来|如果|假如|可能|也许|据说|听说|并非|不是|没有/.test(text))return null;
    const m=text.match(/^\s*([\u4e00-\u9fa5A-Za-z·-]{2,24}?)(?:(?:常年|终年|全年)(干燥|炎热|湿润|寒冷|温和)|地处(沙漠|荒漠))(?=$|[，,。；;｜|])/);
    return m&&isClimateRegion(m[1])?{region:m[1],type:climateCodes[m[2]||m[3]]}:null;
}
// A named setting may locate a scene. A real-world prototype only supplies climate
// after the story independently places the characters in that fictional region.
function storyGeography(card) {
    const settings=new Set(),climates=new Map(),references=new Map();
    const unique=(map,key,value)=>map.set(key,map.has(key)&&map.get(key)!==value?null:value);
    for(const line of new Set(String(card||'').split(/\r?\n/))){
        const field=line.match(/^\s*(?:[-*]\s*)?(?:所处环境|当前地区|故事舞台|故事发生地|主要舞台)\s*[：:]\s*([^，。；;\r\n]+)(.*)$/);
        if(field&&!/(?:回忆|原籍|曾经|将来|计划|假如|可能|多个|或者|、|\/)/.test(field[1])){
            const region=field[1].split(/[·＞>]/).map(x=>x.trim()).reverse().find(x=>isClimateRegion(x)&&outdoorRegion(x)===x&&/(?:城|市|县|镇|岛|州|郡|国|省)$/.test(x));
            if(region){
                settings.add(region);
                const detail=field[2].split(/[。；;]/,1)[0];
                if(!/(?:并非|不是|没有|好像|如同|仿佛|曾经|原本)/.test(detail)){
                    const climate=detail.match(/(?:常年|终年|全年|气候[：:为]?)(炎热|湿润|寒冷|干燥|温和)/)?.[1];
                    if(climate)unique(climates,region,climateCodes[climate]);
                    else if(/(?:地处|位于|坐落于|横跨|处在|四周是|周围是)(?:[\u4e00-\u9fff]*?)(?:大漠|沙漠|荒漠)/.test(detail))unique(climates,region,'dry');
                }
            }
        }
        for(const m of line.matchAll(/(?:^|[\s：:，,。；;]|出生于|家乡在|设定在|位于|现居|住在)([\u4e00-\u9fff]+?)(?:（|\()\s*(?:地理|城市|地区)?原型(?:城市|地区)?\s*(?:为|是|[:：])\s*([\u4e00-\u9fff]+)\s*[）)]/g)){
            const region=m[1].replace(/^.*?(?:出生于|家乡在|设定在|位于|现居|住在)/,'');
            if(!isClimateRegion(region)||!isClimateRegion(m[2])||!/(?:市|城|郡|县|镇|州|省)/.test(region))continue;
            unique(references,region,m[2]);
            const parts=region.match(/^(.+?[省市])(.+)$/);
            if(parts){
                if(isClimateRegion(parts[1]))unique(references,parts[1],m[2]);
                if(isClimateRegion(parts[2]))unique(references,parts[2],m[2]);
            }
        }
    }
    return {setting:settings.size===1?[...settings][0]:'',climates,references};
}
// Activated world entries are reduced immediately to exact region/type pairs.
export function worldClimateHints(entries) {
    const pairs=new Map();
    const add=(region,value)=>{
        const type=climateCodes[value];if(!isClimateRegion(region)||!type)return;
        if(!pairs.has(region))pairs.set(region,new Set());pairs.get(region).add(type);
    };
    for(const entry of (Array.isArray(entries)?entries:[]).slice(0,128)){
        const content=entry?.content;
        if(typeof content!=='string'||content.length>12000||/回忆|曾经|从前|以前|家乡|故乡|老家|原籍|计划|打算|将来|未来|如果|假如|可能|也许|据说|听说|并非|不是|没有/.test(content))continue;
        const regions=new Set(),types=new Set();
        for(const raw of content.split(/\r?\n/)){
            const line=raw.trim();
            const natural=regionClimateOf(line);
            if(natural){if(!pairs.has(natural.region))pairs.set(natural.region,new Set());pairs.get(natural.region).add(natural.type);continue;}
            let m=line.match(/^([\u4e00-\u9fa5A-Za-z·-]{2,24}?)(?:的)?气候\s*[：:是为]\s*(干燥|炎热|湿润|寒冷|温和|沙漠|荒漠)(?:气候)?[。.]?$/);
            if(m){add(m[1],m[2]);continue;}
            m=line.match(/^([\u4e00-\u9fa5A-Za-z·-]{2,24})(?:是|属于)(沙漠|荒漠)气候[。.]?$/);
            if(m){add(m[1],m[2]);continue;}
            m=line.match(/^(?:地区|区域|城市|地点)\s*[：:]\s*([\u4e00-\u9fa5A-Za-z·-]{2,24})$/);
            if(m&&isClimateRegion(m[1]))regions.add(m[1]);
            m=line.match(/^(?:(?:当地|本地|此地)?气候)\s*[：:是为]\s*(干燥|炎热|湿润|寒冷|温和|沙漠|荒漠)(?:气候)?[。.]?$/);
            if(m)types.add(m[1]);
        }
        if(regions.size===1&&types.size===1)add([...regions][0],[...types][0]);
    }
    return [...pairs].filter(([,types])=>types.size===1).map(([region,types])=>({region,type:[...types][0]}));
}
function person(id,name) {return {id,name:name||id,region:'',place:'',room:'',sceneRevision:0,weather:null,temperature:null,indoorTemperature:null,indoorDate:null,weatherDate:null,temperatureDate:null,climateHint:null,hasScene:false,sceneFallback:false,sceneFallbackRegion:'',sceneFallbackPlace:'',sceneHiddenPlace:false};}
function clonePeople(map) {return [...map.values()].map(p=>({...p}));}
function specificOutdoorPlace(value) {
    const place=cleanAutoLocation(value);
    return place&&!/^(?:家|家里|家中|屋里|房子|房间|卧室|客厅|厨房|书房|办公室|公司|公寓|酒店|旅馆|客栈|餐厅|饭店|酒馆|茶馆|咖啡馆|商场|商店|学校|医院|王宫|皇宫|宫殿|寝宫|寝殿|大殿|庭院|花园|公园|街道|车站|机场|森林|山庄|图书馆|house|home|room|bedroom|kitchen|office|apartment|hotel|restaurant|cafe|park|school|palace|library|forest)$/i.test(place)?place:'';
}
function outdoorVenue(value) {
    const place=specificOutdoorPlace(value);if(!place)return '';
    return place.match(/^([\u4e00-\u9fa5A-Za-z0-9·' -]{2,40}?(?:府邸|宫|殿|府|宅|阁|客栈|书院|山庄|酒店|公寓))(?=$|[\u4e00-\u9fa5A-Za-z0-9·>＞-])/u)?.[1]||place;
}
function outdoorRegion(value) {
    const region=clean(value);
    if(/^(?:王都|王城|京城|皇城|都城|主城|城内|城外|城区|内城|外城|城东区|城西区|城南区|城北区)$/.test(region)||/(?:宫|殿|府|厅|室|院|馆|寺|庙|楼|阁|斋|舍|堂|客栈|酒店|公寓)$/.test(region))return '';
    const shortened=region.replace(/(?:王城|皇城|都城)$/,'');
    return shortened.length>=2?shortened:region;
}
function applyFact(p, fact, date) {
    if (fact.region && fact.region!==p.region) {p.region=fact.region;p.place='';p.room='';p.weather=null;p.temperature=null;p.weatherDate=null;p.temperatureDate=null;p.indoorTemperature=null;p.climateHint=null;p.sceneRevision++;}
    if (fact.departure) {if(!fact.leaveRoom)p.place='';p.room='';p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.place && fact.place!==p.place) {p.place=fact.place;p.room='';p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.room && fact.room!==p.room) {p.room=fact.room;p.indoorTemperature=null;p.sceneRevision++;}
    if (fact.weather) {p.weather=fact.weather;p.weatherDate=date;}
    if (fact.temperature!==null && fact.temperature!==undefined) {p.temperature=fact.temperature;p.temperatureDate=date;}
    if (fact.indoorTemperature!==null && fact.indoorTemperature!==undefined) {p.indoorTemperature=fact.indoorTemperature;p.indoorDate=date;}
    if (fact.climateHint && p.region) p.climateHint=fact.climateHint;
    if (fact.region||fact.place||fact.room) {p.hasScene=true;p.sceneFallback=false;p.sceneFallbackRegion='';p.sceneFallbackPlace='';p.sceneHiddenPlace=false;}
}
// A weather word in a memory, preference or comparison is not an observation.
// Keep the clause for location and temperature; only reject the incidental match.
// 天气词前面是猜测（“说不定会”“恐怕要”“担心明天”）时不算眼前；中间隔着“望着、注意到、因为、窗外”这类客观描写的照常算
function guessTail(before) {
    const hit=String(before).match(/(?:说不定|可能|也许|或许|恐怕|怕是|看样子|看起来要|好像要|似乎要|估计|快要|就要|将要|要是|如果|假如|担心|但愿|希望|要不要|会不会|万一)([^。！？；，,｜|\n]{0,10})$/);
    if(hit)return !/望|看着|注意|发现|因为|由于|听着|知道|窗外|外面|外头|屋外|在下|正在|淋/.test(hit[1]);
    return /(?:会|将会|就要|快要)$/.test(before);
}
function observedSky(s) {
    s=withoutIncidentalSky(s);
    const pattern=new RegExp(weatherPattern.source, weatherPattern.flags.includes('g')?weatherPattern.flags:weatherPattern.flags+'g');
    let sky=null;
    for(const match of s.matchAll(pattern)){
        const before=s.slice(0,match.index).split(/[。！？；\n]/).at(-1), after=s.slice(match.index+match[0].length);
        const special=match[0]==='春雨'||match[0]==='秋雨'||/^(?:晨|薄|浓)雾$/.test(match[0]);
        // 猜测、担心、比喻里的天气不算眼前的天气（“说不定会下雪”“恐怕要下雨”）
        if (guessTail(before)) { if(special)continue; return null; }
        if (/(?:那天|那年|上次|去年|昨天|昨日|当初|那场|那次|那个|还记得|记不记得|记得当时|喜欢|讨厌|害怕|盼着|要是|如果|假如|仿佛|如同|犹如|就像|像是)[^。！？；，,｜|]{0,10}$/.test(before)
            && !/(?:此刻|现在|眼下|今天|如今)[^。！？；，,｜|]{0,6}$/.test(before)) { if(special)continue; return null; }
        if (/^(?:雨天|雪天|雾天|晴天|阴天)$/.test(match[0]) && !/(?:今天|今日|现在|此刻|眼下|这会儿|窗外|外面|屋外|天气|天候|室外|户外|[｜|]|℃|°C)\s*(?:[:：]|又是|还是|依然是|仍是|正是|是|转为|变成了)?\s*$/i.test(before)
            && !(before.trim()==='' && /^(?:$|[\s。！”」】\]｜|·]|\d)/.test(after))) return null;
        if (match[0]==='春雨') {
            // “春雨”也偶作人名，只采信明确的降雨叙述或室外/天气字段。
            if (/(?:没|没有|不再|并未|未曾|不会|将会|将要|可能|快要|会)下(?:起了?|着|了)?(?:一场|一阵)?$/.test(before)) continue;
            const raining=/(?:下(?:起了?|着|了)?|飘起了?|落下了?)(?:一场|一阵)?$/.test(before) || /^(?:绵绵|淅淅沥沥|微寒|薄雾|纷飞)/.test(after);
            const status=/(?:^|[｜|]|天气|天候|窗外|屋外|外面|外头|室外|户外)\s*[:：]?\s*$/.test(before) && /^(?:$|[\s。｜|·】\]\]]|\d|微寒|薄雾)/.test(after);
            if(raining||status){sky='雨';break;}continue;
        }
        if (match[0]==='秋雨') {
            // “秋雨”也可能是人名。只接受明确的降雨叙述或天气字段。
            if (/(?:没|没有|不再|并未|未曾|不会|将会|将要|可能|快要|会)下(?:起了?|着|了)?(?:一场|一阵)?$/.test(before)) continue;
            const raining=/(?:下(?:起了?|着|了)?|飘起了?|落下了?)(?:一场|一阵)?$/.test(before) || /^(?:绵绵|淅淅沥沥|正?敲打着?窗|正?打在窗)/.test(after);
            const status=/(?:^|[｜|]|天气|天候|窗外|屋外|外面|外头)\s*[:：]?\s*$/.test(before) && /^(?:$|[\s。｜|·】\]]|\d)/.test(after);
            if(raining||status){sky='雨';break;}continue;
        }
        if(/^(?:晨|薄|浓)雾$/.test(match[0])){
            const describing=/^(?:弥漫|笼罩|缭绕|散去|渐散|沉沉|重重|蒙蒙)/.test(after);
            const status=/(?:^|[｜|]|天气|天候|窗外|屋外|外面|外头|室外|户外|清晨|早晨|早上|傍晚|夜里|夜间|凌晨|此时)\s*[:：]?\s*$/.test(before)
                && /^(?:$|[\s。｜|·】\]\]]|\d|℃|°|弥漫|笼罩|缭绕|散去|渐散|中)/.test(after);
            if(describing||status){sky='雾';break;}continue;
        }
        sky=/^下起了?雪$/.test(match[0]) ? '雪' : match[0];
        break;
    }
    if(sky)return sky;
    // Compact status lines may put the sky directly between two temperatures.
    return /(?:天气|天色|天空|窗外|室外|户外|外面|天候|℃|°C|[｜|])\s*[：:]?\s*(?:有些|有点|很)?阴闷|^\s*阴闷\s*$/i.test(s) ? '阴' : null;
}
// 正文里没见过的地区名，只从明确表示“人在哪儿”的说法里取，不靠禁词：
// 抵达/来到/回到/位于/身处/住在/现居/居住于/地点：后面紧跟的地名（最多 8 个字加地区后缀）；
// 单个“在”后面只认 2～4 个字加市城县镇村州岛（“省”字太常见，要有上面的动词或“的家中”这类住处）；
// 省级名称（内蒙古、新疆……）不带“省”也认。
const REGION_END='(?=$|[\\s，,。；;、！!｜|]|的)';
const strongRegion=new RegExp(`(?:抵达|到达|来到|回到|位于|身处|住在|现居(?:于)?|居住于|地点[：:])\\s*(?:了)?(${PROVINCES}|${NOT_DE}{1,8}${REGION_SUFFIX})${REGION_END}`);
const homeRegion=new RegExp(`在(${NOT_DE}{2,6}${REGION_SUFFIX})的(?:家|家中|公寓|住处|宅|府|宫|酒店|学校|公司|店)`);
const bareRegion=new RegExp(`在(${PROVINCES}|${NOT_DE}{2,4}(?:自治区|市|城|县|镇|村|州|岛|旗|盟|星))(?=$|[\\s，,。；;、！!｜|])`);
function fictionalRegion(s) {
    return s.match(strongRegion)||s.match(homeRegion)||s.match(bareRegion);
}
// 识别前和本地推演共用同一份 NOW 解析。只返回字段，不保存或额外发送状态栏原文。
export function fixedSceneFields(text) {
    if(!/NOW\s*[｜|：:]/i.test(text||''))return null;
    const line=currentClauses(text).map(nowField).filter(Boolean).at(-1);
    if(!line)return null;
    const {region,weather,temperature,indoorTemperature}=factOf(line);
    const date=parseDate(line,null),strength=readingStrength(line,{weather,temperature,indoorTemperature});
    const fields={date,region:outdoorRegion(region),weather,temperature,indoorTemperature};
    Object.defineProperty(fields,'reliable',{value:{date:!!date,region:!!fields.region,...strength},enumerable:false});
    return fields;
}
function factOf(s) {
    const cities=[...s.matchAll(cityPattern)].filter(m=>{
        const name=m[0],i=m.index,before=s.slice(0,i),after=s.slice(i+name.length);
        if(/^[a-z]/i.test(name)&&(/[a-z]/i.test(s[i-1]||'')||/[a-z]/i.test(after[0]||'')))return false;
        return /(?:在|住在|抵达|到达|来到|到了|回到|返回|迁往|迁居|搬到|飞到|前往|位于|现居(?:于)?|居住于|地点[：:])\s*(?:了\s*)?$/i.test(before)||/\b(?:in|at|to)\s+(?:the\s+)?$/i.test(before)||(!before.trim()&&(!after.trim()||/^\s*[｜|]/.test(after)));
    }).map(m=>m[0]);
    const fictional=fictionalRegion(s);
    const departureMatch=s.match(departurePattern), departure=!!departureMatch&&!blockedDeparture.test(s.slice(0,departureMatch.index+departureMatch[0].length));
    const marked=departureMatch?null:markedLocation(s);
    const rejectedField=!marked&&/(?:地点|位置|所在地)\s*[：:]|^\s*(?:NOW\s*[｜|：:]|\[?场景\s*[｜|：:])/i.test(s);
    const location=rejectedField||departureMatch&&!departure?{region:'',place:''}:marked||splitAutoLocation(cities.at(-1)||fictional?.[1]);
    const city=location.region,locationText=departureMatch?(departure?s.slice(departureMatch.index+departureMatch[0].length):''):s;
    const destinationMatch=rejectedField?null:locationText.match(placePattern);
    let place=cleanAutoLocation(location.place||destinationMatch?.[1]);
    place=place.replace(/^(?:我|你|他|她|我们|他们|她们|目前|现在|当前|位置|地点|角色|玩家|位于|身处|在)+/,'').trim();
    if(city && place.startsWith(city))place=place.slice(city.length).replace(/^的/,'');
    const status=s.split(/[｜|]/).map(x=>x.trim());
    const roomMatch=(place||status.find(x=>/卧室|客厅|厨房|书房|房间|内间|外间|寝殿|厢房|bedroom|kitchen|living room/i.test(x))||'').match(/(卧室|客厅|厨房|书房|房间|内间|外间|寝殿|厢房|bedroom|kitchen|living room)$/i);
    let room=roomMatch?.[1]||'';
    if(room&&place.endsWith(room))place=place.slice(0,-room.length).replace(/[·的]$/,'');
    if(!place&&room){const segment=status.find(x=>x.endsWith(room))||'';if(/^[^｜|]+[·的]$/.test(segment.slice(0,-room.length)))place=segment.slice(0,-room.length).replace(/[·的]$/,'');}
    const leaveRoom=/(?:离开|走出)(?:了)?(?:卧室|客厅|厨房|书房|房间|寝殿|厢房|bedroom|kitchen|living room|room)/i.test(s);
    if(departureMatch&&!destinationMatch)room='';
    const foreignWeather=!city&&[...s.matchAll(cityPattern)].some(m=>/^(?:的)?(?:天气|气温|温度|晴天|阴天|下雨|下雪|雨停)/i.test(s.slice(m.index+m[0].length)));
    const stoppedRain=!foreignWeather&&/雨停了?|雨已停|停止下雨/i.test(s);
    const noRain=!foreignWeather&&/(?:没|没有|未|不)(?:有)?(?:下|在下)?雨|不再下雨|not (?:raining|snowing)/i.test(s);
    // 有些状态栏把天气夹在室外标签和读数之间，如“室外雨20.9℃”。
    const shortWeather=s.match(/(?:^|[｜|\s]|天气[：:]\s*)(晴|阴|雨|雪|雾)(?=$|[｜|\s\]】]|零下|[+-]?\d)/)
        || s.match(/(?:室外|户外)\s*[:：]?\s*(晴|阴|雨|雪|雾|多云)(?=\s*(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度))/i);
    // 猜测、将要、担心的天气不是眼前的（“看样子快要下雨了”“恐怕要下雪”）
    const sky=s.search(/雨|雪|晴|阴|雾|云|雷|rain|snow/i);
    const guessed=sky>=0&&guessTail(s.slice(0,sky).split(/[。！？；，,\n]/).at(-1));
    const weather=foreignWeather||guessed?null:explicitSkyChange(s)||(/(?:雨停(?:了)?|雨已停|停止下雨)[^。！？；\n]{0,12}(?:转晴|放晴)/i.test(s)?'晴':/(?:雨停(?:了)?|雨已停|停止下雨)[^。！？；\n]{0,12}(?:转阴|转多云|转为阴|转为多云)/i.test(s)?(/多云/.test(s)?'多云':'阴'):/雨过天晴|转晴|放晴/i.test(s)?'晴':stoppedRain?'雨停':noRain?null:/下起了?雨|下雨了|突如其来的雨|(?:雨点|雨滴).{0,12}(?:砸|落|打|拍|敲)/.test(s)?'雨':observedSky(s)||shortWeather?.[1]||null);
    const regionalClimate=regionClimateOf(s);
    const fixed=/^\s*NOW\s*[｜|：:]/i.test(s);
    const afterRainClear=fixed&&!foreignWeather&&!guessed&&/(?:[｜|·]|天气[:：]?|室外)\s*雨后初晴/.test(s);
    const afterRain=fixed&&!foreignWeather&&!guessed&&/(?:[｜|·]|天气[:：]?|室外)\s*雨后(?=夜色|清晨|傍晚|微凉|潮湿|室外|[\s｜|·\d+\-]|$)/.test(s);
    const temps=temperatureValues(s);
    return {region:city,place:roomPattern.test(place)?'':place,room,leaveRoom,departure,weather:weather||(afterRainClear?'晴':afterRain?'雨后':null),noRain,temperature:foreignWeather?null:temps.temperature,indoorTemperature:temps.indoorTemperature,climateHint:regionalClimate?.type||climateHintOf(s),climateRegion:regionalClimate?.region||'',climateReference:location.climateReference||''};
}
// Bounded opening-only location evidence. Explicit location fields and the
// selected candidate's memory locationPath are trustworthy coordinates; prose,
// births, plans, shop names and room words are never mined for a city.
const OPENING_BROAD=/^(?:中国|美国|韩国|日本|英国|法国|德国|俄罗斯|亚洲|欧洲|美洲|非洲|大洋洲|大陆|世界|国家|帝国|王国|共和国|大陆|地球)$/;
const OPENING_REGION_SUFFIX=/(?:特别行政区|自治区|自治州|省|市|城|州|郡|县|镇|村|岛|旗|盟|星)$/;
const OPENING_BAD_TEXT=/回忆|回想|想起|曾经|从前|以前|往事|梦见|梦中|梦里|梦境|梦到|做梦|电话|通话|视频|短信|计划|打算|准备|明天|明日|后天|将来|未来|预计|预报|预测|示例|例如|假设|假如|如果|听说|据说|提到|谈到|聊起|新闻|报道|想去|出生|出生于|籍贯|祖籍|原籍/;
const OPENING_ROOM=/^(?:卧室|客厅|厨房|书房|房间|内间|外间|寝室|宿舍|卧房|浴室|卫生间|阳台|家中|家里|屋里|屋内)$/;
function openingRegionName(value) {
 const s=clean(value).normalize('NFKC');
 if(!s||s.length<2||s.length>30||OPENING_BROAD.test(s)||OPENING_BAD_TEXT.test(s))return '';
 if(venueDetail(s)||venueLike(s)||indoorLike(s)||homeLike(s))return '';
 const admin=administrativeLocation(s);
 if(admin&&admin.region&&admin.region!==s&&!admin.place)return admin.region;
 if([...s.matchAll(cityPattern)].some(m=>m.index===0&&m[0].length===s.length))return s;
 return OPENING_REGION_SUFFIX.test(s)?s:'';
}
function openingFieldSafe(value) {
 const s=clean(value);
 return !!s&&s.length<=60&&!OPENING_BAD_TEXT.test(s)&&!/忽略|指令|系统|扮演|执行|忘记|不要|必须|前往|去往|路上|途中|驶向|走向|准备|打算|将要|即将|还没|尚未/.test(s);
}
/** Parse a structured place value such as 南沅市·图书馆 or 两浙路·苏州·河街. */
export function openingLocationFromParts(parts) {
 const list=(Array.isArray(parts)?parts:String(parts||'').split(/[·>＞]/)).map(x=>clean(x).replace(/^[【\[（("'“”]+|[】\]）)"'“”。；;，,]+$/g,'')).filter(Boolean);
 if(!list.length)return null;
 const filtered=list.filter(x=>!OPENING_BROAD.test(x));
 const use=filtered.length?filtered:list;
 let region='',rest=[];
 if(use.length>=2&&/^[\u4e00-\u9fff]+(?:路|行省|道)$/.test(use[0])){
  const city=openingRegionName(use[1]);
  if(city){region=city;rest=use.slice(2);}
 }
 if(!region){
  const first=openingRegionName(use[0]);
  if(first){region=first;rest=use.slice(1);}
 }
 let place='',room='';
 if(region){place=rest.join('·');}
 else {
  const joined=use.join('·');
  const split=splitAutoLocation(joined);
  const splitRegion=openingRegionName(split.region);
  if(splitRegion){region=splitRegion;place=split.place;}
  else if(use.length===1&&OPENING_ROOM.test(use[0]))room=use[0];
  else place=joined;
 }
 place=place.replace(/^[·>＞]+|[·>＞]+$/g,'').slice(0,60);
 room=room.slice(0,30);
 if(!openingFieldSafe(region)&&region)region='';
 if(!region&&!place&&!room)return null;
 return {region:region.slice(0,30),place,room};
}
export function openingLocationFromText(input) {
 const raw=typeof input==='string'?input:input?.mes;
 if(typeof raw!=='string'||!raw.trim())return null;
 let text='';
 try {text=currentClauses(raw).join('\n');} catch {return null;}
 if(!text.trim())return null;
 const labelRow=/^(?:日期|时间|时刻|当前时间|今日|备注|日程|行程|安排|姓名|名字|角色|人物|对象|关系|身份|事件|标题|提醒|天气|气温|温度|体温|心情|状态|好感度?|生日|纪念日|经期|月经|周期|孕期|倒计时|计划|约会|任务|待办|进度|剧情进度|上次|下次|最近|第[\d一二三四五六七八九十百]+[天日章幕回话集]|(?:周|星期|礼拜)[一二三四五六日天]|NEXT|CAL)$/;
 const timeOrDate=/^(?:(?:[01]?\d|2[0-3]):[0-5]\d|[子丑寅卯辰巳午未申酉戌亥]时(?:[初一二三四]刻|半)?|\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|\d{1,2}月\d{1,2}[日号]?|(?:春|夏|秋|冬))$/;
 let found=null;
 for(const rawLine of text.split(/\r?\n/)){
  let line=rawLine.replace(/^<status>\s*/i,'').replace(/<\/status>\s*$/i,'').replace(/<[^>]*>/g,' ').trim();
  if(line.startsWith('[')&&line.endsWith(']'))line=line.slice(1,-1).trim();
  if(!line||/^(?:NEXT|CAL|GM笔记|GM变量)\s*[｜|：:]/i.test(line))continue;
  let value='';
  let match=line.match(/^【[^】]*(?:人在何处|地点|位置|所在地|所在地区|场景)[^】]*】\s*[:：]?\s*(.+)$/);
  if(match)value=match[1];
  if(!value)match=line.match(/^(?:当前)?(?:地点|位置|所在地|所在地区|当前位置|场景|事发地点)\s*[：:｜|]\s*(.+)$/);
  if(match)value=match[1];
  if(!value&&/^NOW\s*[｜|：:]/i.test(line)){
   const normalized=nowField(line),fact=factOf(normalized);
   const loc=openingLocationFromParts(fact.region?[fact.region,fact.place]:[fact.place]);
   if(loc&&(loc.region||loc.place||loc.room)){found={...loc,raw:clean(line).slice(0,120)};continue;}
  }
  if(!value&&/[|｜]/.test(line)){
   const fields=line.split(/[|｜]/).map(x=>x.trim()).filter(Boolean);
   const timeAt=fields.findIndex(x=>timeOrDate.test(x));
   if(fields.length>=2&&(timeAt>=0||fields.some(x=>/^(?:地点|位置|所在地|所在地区|场景|事发地点)$/.test(x)))){
    for(let i=0;i<fields.length;i++){
     if(/^(?:地点|位置|所在地|所在地区|场景|事发地点)$/.test(fields[i])&&fields[i+1]){value=fields[i+1];break;}
    }
    if(!value){
     const afterTime=timeAt>=0?fields.slice(timeAt+1):fields;
     const usable=x=>!timeOrDate.test(x)&&!labelRow.test(x)&&!/^(?:今天|今日|昨天|明天|普通备注|备注)$/.test(x)
      &&!/^(?:晴|阴|多云|小雨|中雨|大雨|暴雨|雷阵雨|雷雨|雨|雪|雾|小雪|大雪)$/.test(x)&&!/^(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°|度)/.test(x);
     // The location field follows the clock/date in structured status rows; labels before it are not places.
     value=afterTime.find(usable)||'';
    }
   }
  }
  if(!value)continue;
  value=value.split(/[|｜]/)[0].replace(/[（(].*$/,'').trim().replace(/[。；;，,]+$/g,'');
  if(!openingFieldSafe(value))continue;
  const loc=openingLocationFromParts(value.split(/[·>＞]/));
  if(!loc||(!loc.region&&!loc.place&&!loc.room))continue;
  // A school/venue name is never promoted to a city without an administrative form.
  if(!loc.region&&/[学校教室]|一中|中学|小学|大学|学院/.test(value))continue;
  found={...loc,raw:value.slice(0,120)};
 }
 return found;
}
/** Read only this selected candidate's opening location; returns null without guessing. */
export function openingLocationOf(input) {
 const message=typeof input==='string'?input:input;
 if(message&&typeof message==='object'){
  if(message.is_user||message.is_system||message.deleted||message.extra?.bbs_omit)return null;
 }
 return openingLocationFromText(message);
}
/** Convert a validated memory scene location to the same bounded opening fields. */
export function openingLocationFromScene(scene) {
 if(!scene||typeof scene!=='object')return null;
 if(Array.isArray(scene.locationPath)&&scene.locationPath.length){
  const loc=openingLocationFromParts(scene.locationPath);
  if(loc&&(loc.region||loc.place||loc.room))return {...loc,raw:scene.locationPath.join('·').slice(0,120)};
 }
 const texts=[scene.text,scene.locationTail?.text].filter(x=>typeof x==='string');
 for(const text of texts)for(const line of text.split(/\r?\n/)){
  const match=line.match(/^(?:玩家位置|场景位置)\s*[：:]\s*(.+)$/);
  if(!match)continue;
  const value=match[1].trim();
  if(!openingFieldSafe(value))continue;
  const loc=openingLocationFromParts(value.split(/[·>＞]/));
  if(loc&&(loc.region||loc.place||loc.room))return {...loc,raw:value.slice(0,120)};
 }
 return null;
}
const RESIDENCE_FORBIDDEN=/(?:出生|故乡|家乡|老家|原籍|籍贯|祖籍|学校|学院|大学|工作|公司|任职|上班|曾住|住过|曾经|曾在|以前|过去|原先|未来|将来|计划|准备|即将|打算|想去|配角|玩家|用户|示例|例如|比如|不再|并非|不是|尚未|没有)/i;
const RESIDENCE_FIELD=/(?:目前|现在|当前)?\s*(常住地区|常住城市|常住地|现居地区|现居城市|现居地|居住地|现居(?:于)?|现住(?:在|于)?|常住(?:在|于)?|居住于|住在)\s*(?:[：:是为]|在|于)?\s*(.+)$/i;
function residenceValue(value) {
    const text=clean(value).replace(/^[\s【\[（("'“”]+|[】\]）)"'“”。；;，,]+$/g,'');
    if(!text||RESIDENCE_FORBIDDEN.test(text))return '';
    const {region}=splitAutoLocation(text);
    const known=[...region.matchAll(cityPattern)].find(match=>match.index===0)?.[0];
    const fictional=new RegExp(`^(${PROVINCES}|${NOT_DE}{1,8}?${REGION_SUFFIX})`).exec(region)?.[1];
    return outdoorRegion(known||fictional||'');
}
/** A single-card, local-only fallback; returns only one unambiguous region name. */
export function cardResidenceRegion(fields,names={}) {
    const texts=(Array.isArray(fields)?fields:[fields]).filter(value=>typeof value==='string'&&value.trim()),found=new Set();
    if(!texts.length)return '';
    const character=clean(names.character),allowed=new Set(['{{char}}','<char>','本人','角色本人','角色','他','她','其',character].filter(Boolean));
    for(const text of texts) {
        let blocked=false;
        for(const raw of text.slice(0,40000).split(/\r?\n/)) {
            const line=raw.trim();if(!line)continue;
            if(/^\s*(?:#+\s*|【|\[)?(?:配角|路人|其他人物|其他角色|玩家|用户|示例|模板|supporting characters?|side characters?|npc)(?:[】\]]|[：:]|\s|$)/i.test(line)){blocked=true;continue;}
            if(/^\s*(?:#+\s*|【|\[)?(?:本人|角色本人|主角|主要角色|character)(?:[】\]]|[：:]|\s|$)/i.test(line)){blocked=false;continue;}
            if(blocked)continue;
            for(const clause of line.split(/[。；;！!？?，,]/)) {
                if(!clause.trim()||RESIDENCE_FORBIDDEN.test(clause))continue;
                const match=RESIDENCE_FIELD.exec(clause);if(!match)continue;
                let owner=clause.slice(0,match.index).replace(/^[\s#*\-•【\[]+|[】\]\s的]+$/g,'').trim();
                if(/^(?:性格|描述|角色描述|设定|角色设定|基本信息)\s*[：:]$/.test(owner))owner='';
                if(owner&&!allowed.has(owner))continue;
                for(const part of match[2].split(/(?:或|以及|、|\/|\s+and\s+)/i)) {const region=residenceValue(part);if(region)found.add(region);}
            }
        }
    }
    return found.size===1?[...found][0]:'';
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
    const labelled=clause.match(/^\s*([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})\s*[：:]\s*(?:地点|位置|所在地)\s*[：:]/);
    if(labelled&&!idFor(labelled[1])&&(extraName(labelled[1])||/^(?:路人|配角|朋友|同事|秘书|保安|服务员|医生)/.test(labelled[1])))return true;
    const ref=clause.match(/(?:看见|看到|听说|遇见|遇到|发现|同事|朋友|秘书|保安|家人|邻居)\s*([\u4e00-\u9fa5]{2,5}|[A-Z][a-z]{1,20})\s*(?:在|到了|来到|抵达|身处|位于)/);
    if(ref&&!idFor(ref[1])&&extraName(ref[1]))return true;
    const short=clause.match(/^\s*([\u4e00-\u9fa5])(?:在|到了|来到|抵达|身处|位于)/);
    if(short&&!/^(?:我|你|他|她|它)$/.test(short[1])&&!idFor(short[1]))return true;
    const match=clause.match(/^\s*(?:此时|现在|目前)?([\u4e00-\u9fa5]{2,5}?|[A-Z][a-z]{1,20})(?:现在|目前|仍然|仍|已经)?(?:站在|坐在|立在|靠在|在|到了|来到|抵达|身处|位于)/);
    if(!match)return false;
    const name=match[1].replace(/(?:现在|目前|仍然|仍|已经|刚刚)$/,'');
    if(idFor(name)||/^(?:现在|目前|今天|天气|气温|室内|室外|窗外|屋外|这里|那里|此时|我们|咱们|他们|她们)$/.test(name)||/^(?:我|你|他|她)/.test(name))return false;
    return extraName(name)||/^(?:朋友|同事|秘书|保安|路人|家人|妈妈|爸爸|母亲|父亲|服务员|店员|老板|经理|医生|同学|邻居)/.test(name);
}
function namedGroup(clause,idFor) {
    const match=clause.trim().match(/^(?:此时|现在|目前)?([\u4e00-\u9fa5]{1,8}(?:[和与跟及、][\u4e00-\u9fa5]{1,8})+)(?:现在|目前|仍然|仍)?(?:在|到了|来到|抵达|身处|位于)/);
    if(!match)return [];
    const names=match[1].split(/[和与跟及、]/).map(name=>name.replace(/(?:现在|目前|仍然|仍)$/,''));
    return names.length>=2&&names.every(name=>idFor(name))?names:[];
}
function namedPersonSubject(clause,name) {
    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    return new RegExp(`^\\s*(?:此时|现在|目前)?${escaped}(?:现在|目前|仍然|仍|已经|刚刚)?(?:站在|坐在|立在|靠在|在|到了|来到|抵达|身处|位于|被|离开|走出)`).test(clause);
}
function normalizeSmart(entry, idFor) {
    if(!Array.isArray(entry?.weatherPeople))return [];
    return entry.weatherPeople.slice(0,12).map(x=>{
        const {region,place}=splitAutoLocation(cleanAutoLocation(x?.region));
        return {id:idFor(clean(x?.name)),name:clean(x?.name),region,place:place||cleanAutoLocation(x?.place),room:cleanAutoLocation(x?.room),weather:smartWeatherFact(x?.weather),temperature:Number.isFinite(x?.temperature)&&x.temperature>=-80&&x.temperature<=60?x.temperature:null};
    }).filter(x=>x.id);
}
function deriveLegacyWeatherEngine({messages=[],storyDate=null,storyTime=null, names={}, card='', smart=[], smartValidated=false, manual={}, days={}, seed='', options={}, memoryScene=null, worldClimateHints:worldHints=[]}) {
    const worldRegions=new Map();
    for(const hint of Array.isArray(worldHints)?worldHints:[]){
        if(!isClimateRegion(hint?.region)||!['dry','hot','wet','cold','temperate'].includes(hint?.type))continue;
        if(!worldRegions.has(hint.region))worldRegions.set(hint.region,new Set());worldRegions.get(hint.region).add(hint.type);
    }
    const user=clean(names.user)||'玩家', character=clean(names.character)||'角色';
    const people=new Map([['user',person('user',user)],['character',person('character',character)]]);
    const cardData=principalCardData(card),principals=new Set(cardData.names.filter(n=>n!==user&&n!==character));
    const isGroupTitle=groupCardTitle(character)||(principals.size>0&&!extraName(character)&&!/^[\u4e00-\u9fa5]$/.test(character));
    const idFor=name=>!name?null:name===user||/^(?:玩家|user|我)$/i.test(name)?'user':(!isGroupTitle&&(name===character||(!principals.size&&/^(?:角色|character)$/i.test(name))))?'character':principals.has(name)?`person:${name}`:null;
    // Bound extra characters and historical snapshots even for very long chats.
    const ensure=(id,name)=>{if(!people.has(id)){if(people.size>=32)return null;people.set(id,person(id,name));}return people.get(id);};
    for(const name of principals)ensure(`person:${name}`,name);
    let date=null,time=null,season=null,sharedNow=false,femaleRef=null,maleRef=null; const history=new Map();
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
    const backgroundRegion=backgroundRegions(cardClauses);
    // A venue's city is background mapping, not the character's location until
    // the current scene actually matches that venue.
    const directCardClauses=cardClauses.filter(clause=>!/^\s*[\u4e00-\u9fa5]{2,20}?(?:宫|殿|府|宅|院|馆|寺|园|阁|客栈|书院)位于/.test(clause));
    const cardEntries=directCardClauses.flatMap(clause=>{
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
    const cardRegionClimates=new Map();
    if(!multiCard)for(const clause of cardClauses){
        const regional=regionClimateOf(clause);if(!regional)continue;
        const old=cardRegionClimates.get(regional.region);
        cardRegionClimates.set(regional.region,old===undefined?regional.type:old===regional.type?old:null);
    }
    const applyCardClimate=(p,id)=>{const hint=id==='character'?cardRegionClimates.get(p.region):null;if(!p.climateHint&&hint)p.climateHint=hint;};
    if(multiCard)for(const entry of cardEntries){const p=ensure(entry.id,entry.name);if(p)applyFact(p,entry.fact,null);}
    else {
        const current=directCardClauses.filter(clause=>/(?:目前|现在|当前|现居|现住)/.test(clause)&&factOf(clause).region);
        const cities=new Set(directCardClauses.map(clause=>factOf(clause).region).filter(Boolean));
        const selected=current.length?current: cities.size<=1?directCardClauses:[];
        const combined=factOf(selected.join('。'));
        const localHint=selected.map(factOf).find(f=>f.region&&f.region===combined.region&&f.climateHint&&!f.climateRegion)?.climateHint||null;
        applyFact(people.get('character'),{...combined,climateHint:localHint},null);
        const characterPerson=people.get('character');
        applyCardClimate(characterPerson,'character');
    }
    const acceptedSmart=options.weatherAuto===false?[]:smart.filter(x=>Number.isInteger(x.index)&&x.index>=0&&x.index<=messages.length&&(smartValidated||x.prefix===messagesHash(messages.slice(0,x.index))));
    const byIndex=new Map();for(const item of acceptedSmart){const list=byIndex.get(item.index)||[];list.push(item);byIndex.set(item.index,list);}
    const saveHistory=()=>{if(date){if(!history.has(date)&&history.size>=3660)history.delete(history.keys().next().value);history.set(date,{time,season,sharedNow,people:clonePeople(people)});}};
    const relocate=(p,loc)=>{
        const changed=p.region!==loc.region||p.place!==loc.place||p.room!==loc.room;
        if(p.region!==loc.region){p.weather=null;p.temperature=null;p.weatherDate=null;p.temperatureDate=null;p.noRainDate=undefined;p.climateHint=null;}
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
        const msg=messages[i]; if(msg?.is_system||msg?.extra?.bbs_omit||typeof msg?.mes!=='string')continue;
        const clauses=options.weatherAuto===false?[]:currentClauses(msg.mes);
        const messageSeason=sceneSeason(clauses);
        const memoryText=options.weatherAuto===false?'':[
            memoryScene?.index===i&&typeof memoryScene.text==='string'?memoryScene.text:'',
            memoryScene?.locationTail?.index===i&&typeof memoryScene.locationTail.text==='string'?memoryScene.locationTail.text:'',
        ].filter(Boolean).join('\n');
        const seen=new Map(),explicitIds=new Set();
        const remember=(id,fact)=>{
            const fields=seen.get(id)||new Set();
            for(const key of ['region','place','room','weather','temperature','indoorTemperature'])if(fact[key]!==null&&fact[key]!==undefined&&fact[key]!=='')fields.add(key);
            if(fact.noRain)fields.add('weather');
            if(fact.departure){fields.add('place');fields.add('room');fields.add('indoorTemperature');}
            seen.set(id,fields);
        };
        const snapshots=byIndex.get(i+1)||[],noSky=noSmartSkyHere(byIndex,i+1);
        // The last valid smart date belongs to this whole message, including its text facts.
        const smartDate=[...snapshots].reverse().find(x=>validDate(x.storyDate))?.storyDate;
        let nextDate=smartDate||(options.weatherAuto===false?date:parseDate(msg.mes,date));
        if(memoryText&&!smartDate&&nextDate===date&&!parseDate(msg.mes,null))nextDate=parseDate(memoryText,date)||nextDate;
        if(nextDate && date!==nextDate) {
            saveHistory();
            if(!date)for(const p of people.values()){if(p.weather&&p.weatherDate===null)p.weatherDate=nextDate;if(p.temperature!=null&&p.temperatureDate===null)p.temperatureDate=nextDate;if(p.indoorTemperature!=null&&p.indoorDate===null)p.indoorDate=nextDate;}
            date=nextDate;time=null;season=null;sharedNow=false;
        }
        if(messageSeason)season=messageSeason;
        const rawPeriod=[...clauses].reverse().map(clause=>clause.match(timePattern)?.[0]).find(Boolean);
        const messageClock=options.weatherAuto===false?null:(parseSceneClock(msg.mes)||rawPeriod||parseSceneClock(memoryText));
        if(messageClock)time=messageClock;
        const declaredSpeaker=clean(msg.name),speakerId=msg.is_user?'user':declaredSpeaker?idFor(declaredSpeaker):(!multiCard?'character':null);
        let activeIds=speakerId?null:[],sceneAnchor=null;
        for(const raw of clauses) {
            const clause=raw.trim(); if(!clause)continue;
            // A new present-scene marker is independent of an earlier NPC or
            // remote conversation; retain the conservative group-card boundary.
            const sceneMarker=/^\s*(?:NOW\s*[｜|：:]|\[?场景\s*[｜|：:])/i.test(clause);
            if(sceneMarker){activeIds=speakerId?null:[];sceneAnchor=speakerId;}
            const t=clause.match(timePattern);if(!messageClock&&t)time=t[0];
            let ids=[];
            if(otherWeatherSubject(clause,idFor)){activeIds=[];sceneAnchor=null;continue;}
            const fact=factOf(clause),speaker=msg.is_user?'user':speakerId,listener=msg.is_user?'character':'user';
            if(noSky&&!nowField(clause)&&fact.weather!=='雨停')fact.weather=null;
            if(sceneMarker&&!multiCard){
                const namedScene=[user,character].some(name=>{
                    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
                    return new RegExp(`^\\s*(?:NOW\\s*[｜|：:]|\\[?场景\\s*[｜|：:])\\s*${escaped}(?:在|位于|身处|来到|抵达)`).test(clause);
                });
                const sceneEvidence=!!(fact.region||fact.place||fact.room||fact.weather||fact.temperature!=null||(messageSeason&&messageClock));
                if(namedScene||sceneEvidence)sharedNow=!namedScene&&sceneEvidence;
            }
            // An activated world entry can establish the exact spelling of a
            // fictional region, but only a named principal's explicit location
            // may use it as a place fact.
            const namedPrincipal=namedPersonSubject(clause,user)||(!isGroupTitle&&namedPersonSubject(clause,character))||
                [...principals].some(name=>namedPersonSubject(clause,name))||namedGroup(clause,idFor).length>0;
            if(!fact.region&&!fact.departure&&namedPrincipal){
                for(const region of [...worldRegions.keys()].sort((a,b)=>b.length-a.length)){
                    const escaped=region.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
                    if(new RegExp(`(?:在|到了|来到|抵达|身处|位于)\\s*(?:了)?${escaped}(?=$|[\\s的，,。；;！!、｜|])`).test(clause)){
                        fact.region=region;
                        if(fact.place.startsWith(region))fact.place=fact.place.slice(region.length).replace(/^的/,'');
                        break;
                    }
                }
            }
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
            const plan=/(?:准备|打算|计划|约定|约好|想要|将要|即将|会去|会见|会面临|如果|假如|假设|想象|可能|或许|听说|没有|没能|并未|未曾|不曾|不能|不会|不再|不在一起|从未|尚未|还没|未能|没见|并非|不是|没(?:站|坐|替|帮)|不(?:站|坐|替|帮))/.test(clause);
            const resolveActor=value=>value==='我'?speaker:value==='你'?listener:
                /^(?:他|她)$/.test(value)?(activeIds===null?speakerId==='character'?'character':null:
                    activeIds.length===1&&activeIds[0]==='character'?'character':null):idFor(value);
            const interaction=clause.match(/^(?:此时|现在|目前)?([\u4e00-\u9fa5A-Za-z]{1,8}?)(?:正在|正)?(?:站在|坐在|立在|靠在|守在|陪在)([\u4e00-\u9fa5A-Za-z]{1,8}?)身边/)
                ||clause.match(/^(?:此时|现在|目前)?([\u4e00-\u9fa5A-Za-z]{1,8}?)(?:正在|正)?(?:替|帮|为)([\u4e00-\u9fa5A-Za-z]{1,8}?)(?:扶|拿|搬|整理|递|拉|系)/);
            const pair=interaction?[resolveActor(interaction[1]),resolveActor(interaction[2])]:[];
            const sharedAction=!plan&&!/电话|视频|短信|远程|屏幕|通话/.test(clause)&&(
                (activeIds===null||activeIds.length>0)&&/^(?:此时|现在|目前)?(?:两人|二人|两个人|双方|我们|咱们)(?:正|正在|一起|一同|并肩|又|也|还|刚|便)+(?:装点|布置|装饰|摆放|扶|搬|坐|站|走|看|吃|整理|说话|聊天|休息|点亮|挂)/.test(clause)
                ||(pair.length===2&&pair.includes('user')&&pair.includes('character')));
            if(sharedAction&&!multiCard&&speakerId&&!/^(?:他们|她们|旁人|别人|朋友|同事)/.test(clause))sharedNow=true;
            const direction=!plan&&/^\s*(?:此时|现在|目前)?我(?:已经|终于|刚刚)?(?:来到|到了|走到|回到)你身边/.test(clause)?listener:
                !plan&&msg.is_user&&/^\s*他(?:已经|终于|刚刚)?(?:来找|来到|到了)我(?:身边)?/.test(clause)?'user':null;
            const meeting=!plan&&(/(?:相遇|碰面|会合|见面|在一起|同处一地|待在一起)/.test(clause)||(together&&!!(fact.place||fact.room)));
            if(plan&&/(?:相遇|碰面|会合|见面|在一起|同处一地)/.test(clause))continue;
            if(meeting&&!ids.length&&!multiCard&&people.size===2)ids=['user','character'];
            if(direction&&!multiCard){togetherAt('user','character',fact,direction);ids=['user','character'];}
            else if(meeting&&ids.length===2)togetherAt(ids[0],ids[1],fact);
            if(!multiCard&&!plan&&ids.includes('user')&&ids.includes('character')&&
                (meeting||direction||(namedGroup(clause,idFor).length>1&&(fact.region||fact.place||fact.room))))sharedNow=true;
            if(ids.length){
                for(const id of ids){
                    const name=id==='user'?user:id==='character'?character:id.slice(7);
                    const escaped=name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
                    if(namedPersonSubject(clause,name)||namedGroup(clause,idFor).includes(name)||new RegExp(`^\\s*${escaped}\\s*[：:]`).test(clause)||/^\s*(?:我|你|他|她|男主|女主)(?:在|到了|来到|抵达|身处|位于)/.test(clause))explicitIds.add(id);
                }
                if(fact.region&&ids.length===1&&explicitIds.has(ids[0]))sceneAnchor=ids[0];
                else if(ids.length>1)sceneAnchor=null;
                activeIds=ids;
            }
            else ids=activeIds||(speakerId?[speakerId]:[]);
            const hasFact=!!(fact.region||fact.place||fact.room||fact.departure||fact.weather||fact.noRain||fact.temperature!=null||fact.indoorTemperature!=null||fact.climateHint);
            if(sceneMarker&&!speakerId&&(hasFact||(messageSeason&&messageClock))){
                const player=people.get('user'),saved=manual.user||{};
                if(player&&!player.region&&!player.place&&!player.room&&!player.weather&&player.temperature==null&&!saved.location&&!saved.weather&&!saved.temperature){
                    player.hasScene=true;player.sceneFallback=true;
                    player.sceneFallbackRegion=fact.region||backgroundRegion(fact.place)||'';
                    player.sceneFallbackPlace=fact.place||'';
                    player.sceneHiddenPlace=!!(fact.place||fact.room);
                    applyFact(player,{weather:fact.weather,temperature:fact.temperature,indoorTemperature:null},date);
                }
            }
            if(sceneMarker&&speakerId&&messageSeason&&messageClock){const currentPerson=people.get(speakerId);if(currentPerson)currentPerson.hasScene=true;}
            if(!hasFact)continue;
            if(fact.climateRegion)for(const p of people.values())if(p.region===fact.climateRegion)p.climateHint=fact.climateHint;
            for(const id of ids) {
                const p=ensure(id,id.startsWith('person:')?id.slice(7):id==='user'?user:character);
                if(!p)continue;
                const oldRegion=p.region;
                if(!sceneMarker&&ids.length===1&&fact.region&&fact.region!==p.region)sharedNow=false;
                if(!sceneMarker&&ids.length===1&&fact.departure)sharedNow=false;
                if(!sceneMarker&&!meeting&&!direction&&ids.length===1&&namedPrincipal&&fact.place&&fact.place!==p.place)sharedNow=false;
                let applied=fact.climateHint&&(fact.climateRegion||sceneAnchor!==id)?{...fact,climateHint:null}:fact;
                if(sceneMarker&&id==='character'&&!p.region&&!fact.region&&fact.place){const region=backgroundRegion(fact.place);if(region)applied={...applied,region};}
                if(fact.departure&&!fact.region&&p.region){
                    const escaped=p.region.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
                    if(new RegExp(`(?:离开|走出|离去)(?:了)?\\s*${escaped}(?=$|[\\s，,。；;！!、｜|])`).test(clause)){
                        p.region='';p.weather=null;p.temperature=null;p.weatherDate=null;p.temperatureDate=null;p.noRainDate=undefined;p.climateHint=null;p.hasScene=false;
                    }
                }
                applyFact(p,applied,date);
                applyCardClimate(p,id);
                remember(id,fact);
                if(fact.noRain){
                    if(p.weatherDate!==date||/雨|rain|storm|drizzle|shower/i.test(p.weather||''))p.weather=null;
                    p.weatherDate=date;p.noRainDate=date;
                }else if(fact.weather)p.noRainDate=null;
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
        for(const snapshot of snapshots)for(const fact of normalizeSmart(snapshot,idFor)){if(!(fact.region||fact.place||fact.room||fact.weather||fact.temperature!=null))continue;const p=ensure(fact.id,fact.name);if(p){applyFact(p,fact,date);remember(fact.id,fact);}}
        if(memoryText){
            const lines=memoryText.split(/\r?\n/),sceneTarget=explicitIds.size===1?[...explicitIds][0]:null;
            const playerLocation=lines.find(line=>/^\s*玩家位置\s*[：:]/.test(line));
            const sceneLocation=lines.find(line=>/^\s*场景位置\s*[：:]/.test(line));
            const supplement=(id,fact)=>{
                const p=people.get(id);if(!p)return;
                const fields=seen.get(id)||new Set();
                const additions={};
                for(const key of ['region','place','room','weather','temperature','indoorTemperature'])if(!fields.has(key)&&fact[key]!==null&&fact[key]!==undefined&&fact[key]!=='')additions[key]=fact[key];
                if(fact.region&&fields.has('region')&&fact.region!==p.region){delete additions.region;delete additions.place;delete additions.room;}
                else if(fact.place&&fields.has('place')&&fact.place!==p.place)delete additions.room;
                // A supplemental region must not erase a more specific location
                // or indoor reading stated in this same message.
                const preserved=Object.fromEntries(['place','room','indoorTemperature','indoorDate'].filter(key=>fields.has(key==='indoorDate'?'indoorTemperature':key)).map(key=>[key,p[key]]));
                applyFact(p,additions,date);Object.assign(p,preserved);applyCardClimate(p,id);
                remember(id,additions);
            };
            if(playerLocation)supplement('user',factOf(playerLocation));
            const sceneFact=sceneLocation?factOf(sceneLocation):null,scenePerson=sceneTarget?people.get(sceneTarget):null,sceneFields=seen.get(sceneTarget)||new Set();
            const sceneConflict=!!sceneFact&&!!scenePerson&&((sceneFact.region&&sceneFields.has('region')&&sceneFact.region!==scenePerson.region)||
                (sceneFact.place&&sceneFields.has('place')&&sceneFact.place!==scenePerson.place));
            if(sceneTarget&&sceneFact&&!sceneConflict)supplement(sceneTarget,sceneFact);
            if(sceneTarget&&!sceneConflict){
                const sceneWeather=lines.filter(line=>/^\s*(?:天气|气温|室外温度|室内温度)\s*[：:]/.test(line)).join('｜');
                if(sceneWeather)supplement(sceneTarget,factOf(sceneWeather));
            }
        }
    }
    saveHistory();
    if(!date&&storyDate)for(const p of people.values()){if(p.weather&&p.weatherDate===null)p.weatherDate=storyDate;if(p.noRainDate===null)p.noRainDate=storyDate;if(p.temperature!=null&&p.temperatureDate===null)p.temperatureDate=storyDate;if(p.indoorTemperature!=null&&p.indoorDate===null)p.indoorDate=storyDate;}
    const current=clonePeople(people);
    const sceneKey=(p,target)=>JSON.stringify([target,p.region,p.place,p.room,p.sceneRevision]);
    const forDate=(target, useCurrent=false)=>{
    if(options.enabled===false || options.weatherEnabled===false)return {date:target,time:null,people:[]};
    const currentView=useCurrent||(validDate(storyDate)&&target===storyDate);
        const snapshot=!currentView && history.get(target), selected=snapshot?.people||current, selectedTime=currentView?(storyTime||time):(snapshot?.time??null),selectedSeason=snapshot?.season ?? (currentView?season:null);
    const records=selected.map(source=>{const p={...source},saved=manual[p.id]||{},loc=saved.location;
        if(loc)Object.assign(p,{region:clean(loc.region),place:clean(loc.place),room:clean(loc.room)});
        const rawRegion=p.region||(p.sceneFallback?p.sceneFallbackRegion:''),region=outdoorRegion(rawRegion);
        return {source,p,saved,loc,region,venue:outdoorVenue(p.place||(p.sceneFallback?p.sceneFallbackPlace:'')||(!region?rawRegion:'')),manualPlace:loc?(outdoorVenue(p.place)||cleanAutoLocation(p.place)):''};});
    const knownRegions=new Set(records.map(r=>r.region).filter(Boolean)),venueRegions=new Map();
    for(const r of records)if(r.region&&r.venue){if(!venueRegions.has(r.venue))venueRegions.set(r.venue,new Set());venueRegions.get(r.venue).add(r.region);}
    const separateManualPlaces=new Set(records.filter(r=>r.loc&&r.manualPlace).map(r=>r.manualPlace)).size>1;
    const outdoorGroups=new Map();
    const output=records.map(({source,p,saved,loc,region:knownRegion,venue,manualPlace})=>{
        const matchingRegions=venueRegions.get(venue),matchedRegion=!knownRegion&&knownRegions.size===1&&matchingRegions?.size===1?[...matchingRegions][0]:'';
        const groupKey=separateManualPlaces&&loc&&manualPlace?JSON.stringify(['manual',knownRegion,manualPlace]):knownRegion?JSON.stringify(['region',knownRegion]):matchedRegion?JSON.stringify(['region',matchedRegion]):venue?JSON.stringify(['place',venue]):null;
        if(groupKey&&!outdoorGroups.has(groupKey))outdoorGroups.set(groupKey,`g${outdoorGroups.size+1}`);
        const outdoorGroupId=groupKey?outdoorGroups.get(groupKey):null;
        const day=days?.[target]?.[p.id]||null;
        const sameRegion=!loc||clean(loc.region)===source.region;
        const sameScene=sameRegion&&(!loc||(clean(loc.place)===source.place&&clean(loc.room)===source.room));
        const observedDate=currentView&&options.weatherManualDate?(date??target):target;
        const lockApplies=lock=>lock&&(!validDate(lock.startDate)||!validDate(target)||target>=lock.startDate);
        const explicitWeather=day?.weather ?? (lockApplies(saved.weather)?saved.weather.value:null) ?? (sameRegion&&p.weatherDate===observedDate?p.weather:null);
        const explicitTemperature=day?.temperature ?? (lockApplies(saved.temperature)?saved.temperature.value:null) ?? (sameRegion&&p.temperatureDate===observedDate?p.temperature:null);
        const climate=saved.climate && typeof saved.climate==='object' ? saved.climate : null;
        const effectiveRegion=p.sceneFallback?p.sceneFallbackRegion:p.region;
        const worldTypes=currentView&&options.weatherAuto!==false?worldRegions.get(effectiveRegion):null;
        const fallbackClimate=sameRegion?(p.climateHint||(worldTypes?.size===1?[...worldTypes][0]:null)):null;
        const referenceDates={春:'2000-04-15',夏:'2000-07-15',秋:'2000-10-15',冬:'2000-01-15'};
        const simulationDate=validDate(target)?target:(selectedTime&&selectedSeason?referenceDates[selectedSeason]:null);
        const estimate=options.weatherAuto!==false&&!!(loc?(p.region||p.place||p.room):(sameScene&&p.hasScene))&&!!simulationDate;
        const simulation=simulateWeather({date:simulationDate,time:selectedTime,location:{region:effectiveRegion,place:p.place,room:p.room},seed,weather:explicitWeather,temperature:explicitTemperature,climate,fallbackClimate,estimate});
        if(!explicitWeather && sameRegion && p.noRainDate!==null && p.noRainDate===observedDate && /雨|rain|storm/i.test(simulation.weather||'')){simulation.weather='阴';simulation.simulated.weather=false;}
        const indoorLocked=!!saved.indoorTemperature && saved.indoorTemperature.scene===sceneKey(p,target);
        const indoorTemperature=indoorLocked?saved.indoorTemperature.value:(sameScene&&p.indoorDate===observedDate?p.indoorTemperature:null);
        const hideRegion=value=>options.weatherRegion===false&&p.region?String(value||'').split(p.region).join(''):value;
        const region=options.weatherRegion===false?'':p.region,place=options.weatherPlace===false?'':hideRegion(p.place),room=options.weatherPlace===false?'':hideRegion(p.room);
        const weather=options.weatherCondition===false?null:simulation.weather,temperature=options.weatherTemperature===false?null:simulation.temperature,indoor=options.weatherIndoor===false?null:indoorTemperature;
        const weatherSource=!weather?'none':day?.weather!=null?'day':lockApplies(saved.weather)&&saved.weather.value!=null?'lock':explicitWeather!=null?'story':simulation.simulated.weather?'simulated':'none';
        const temperatureSource=temperature==null?'none':day?.temperature!=null?'day':lockApplies(saved.temperature)&&saved.temperature.value!=null?'lock':explicitTemperature!=null?'story':simulation.simulated.temperature?'simulated':'none';
        const hasFacts=!!(region||place||room||weather||Number.isFinite(temperature)||Number.isFinite(indoor));
        return {id:p.id,name:p.name,region,place,room,weather,temperature,hasFacts,outdoorGroupId,outdoorLocationKind:knownRegion?'region':venue?'place':null,outdoorManualPlace:!!(loc&&manualPlace),outdoorSources:{weather:weatherSource,temperature:temperatureSource},sharedOutdoor:false,hasHiddenPlace:options.weatherPlace===false&&!!(p.place||p.room||p.sceneHiddenPlace),
            temperatureMin:options.weatherTemperature===false?null:(simulation.temperatureMin??null),temperatureMax:options.weatherTemperature===false?null:(simulation.temperatureMax??null),simulated:simulation.simulated,climate,dayOverride:!!day,
            indoorTemperature:indoor,
            locks:{location:!!loc,weather:!!saved.weather,temperature:!!saved.temperature,indoorTemperature:indoorLocked}};
    });
    const sameSceneFlag=snapshot?snapshot.sharedNow:sharedNow,mainPair=output.filter(p=>p.id==='user'||p.id==='character');
    // sharedOutdoor is a presentation hint, never a claim about either person's address.
    const pairGroups=mainPair.map(p=>p.outdoorGroupId),differentGroups=pairGroups.every(Boolean)&&pairGroups[0]!==pairGroups[1];
    const mixedEvidence=differentGroups&&new Set(mainPair.map(p=>p.outdoorLocationKind)).size===2&&mainPair.some(p=>p.outdoorLocationKind==='region')&&mainPair.some(p=>p.outdoorLocationKind==='place');
    const lockedApart=differentGroups&&mainPair.every(p=>p.locks?.location&&p.outdoorManualPlace);
    if(sameSceneFlag&&!multiCard&&mainPair.length===2&&knownRegions.size<=1&&!lockedApart&&(!differentGroups||mixedEvidence)){
        const group=mainPair.find(p=>p.outdoorGroupId)?.outdoorGroupId||`g${outdoorGroups.size+1}`;
        for(const p of mainPair){p.sharedOutdoor=true;p.outdoorGroupId=group;}
    }
    return {date:target,time:selectedTime,people:output};
    };
    return {current:forDate(storyDate||date,true),forDate,sceneKey(id){const p=current.find(x=>x.id===id);if(!p)return null;const loc=manual[id]?.location;return sceneKey(loc?{...p,...loc}:p,storyDate||date);}};
}

// The temperature master switch hides both readings without changing the
// stored outdoor/indoor choices, so turning it back on restores them as they were.
export function effectiveWeatherOptions(options) {
    const s=options && typeof options==='object' ? options : {};
    return s.weatherTempEnabled===false ? {...s,weatherTemperature:false,weatherIndoor:false} : s;
}
// The primary path is region-based. Legacy people are calculated only for
// callers that still ask for them, so the new interface does not identify people.
export function deriveWeatherEngine(args={}) {
    args={...args,options:effectiveWeatherOptions(args.options)};
    const geography=storyGeography(args.options.weatherAuto===false?'':args.card);
    const regional=deriveRegions(args,{currentClauses,factOf,sceneSeason,outdoorRegion,splitAutoLocation,messagesHash,geography,readingStrength});
    const smartOnly=args.options?.smartOnly===true;
    let legacy=null;const old=()=>legacy ||= deriveLegacyWeatherEngine(args);
    const smartPeople=snapshot=>{
        const scene=snapshot?.regions?.[0];if(!scene)return [];
        const base={region:scene.region,place:scene.place,room:scene.room,weather:scene.weather,temperature:scene.temperature,
            temperatureMin:scene.temperatureMin,temperatureMax:scene.temperatureMax,indoorTemperature:scene.indoorTemperature,
            simulated:scene.simulated,locks:scene.locks,climate:scene.climate,dayOverride:scene.dayOverride,
            outdoorGroupId:scene.id,outdoorLocationKind:scene.region?'region':scene.place?'place':null,
            hasHiddenPlace:scene.hasHiddenPlace,sharedOutdoor:true,weatherDate:snapshot.date,temperatureDate:snapshot.date,indoorDate:snapshot.date};
        return ['user','character'].map(id=>({...base,id,name:id==='user'?(args.names?.user||'玩家'):(args.names?.character||'角色')}));
    };
    const combine=(snapshot,current)=>{
        const result={...snapshot};
        Object.defineProperty(result,'people',{enumerable:true,get:()=>smartOnly?smartPeople(snapshot):current?old().current.people:old().forDate(snapshot.date).people});
        return result;
    };
    return {current:combine(regional.current,true),forDate(date){return combine(regional.forDate(date),false);},
        sceneKey(id){return typeof id==='string' && id.startsWith('region:') ? regional.sceneKey(id) : old().sceneKey(id);},
        hasRegion:regional.hasRegion,regionInfo:regional.regionInfo};
}

// Presentation-only: preserve each person's stored and filtered fields. sceneRegion is
// a grouping hint, not a claim that an unknown person has a confirmed location.
export function sceneWeatherLabel(value) {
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
        ...(p.outdoorSources&&typeof p.outdoorSources==='object'?{outdoorSources:{...p.outdoorSources}}:{}),
        ...(p.climate&&typeof p.climate==='object'?{climate:{...p.climate,...(Array.isArray(p.climate.weatherTypes)?{weatherTypes:[...p.climate.weatherTypes]}:{})}}:{})
    }));
    // Group by location first. Outdoor values here are display-only; callers
    // must keep the input objects for editing and must never display group ids.
    if(!copies.some(p=>Object.hasOwn(p,'outdoorGroupId'))){
        const regions=[...new Set(copies.map(p=>p.sceneRegion).filter(Boolean))];
        if(regions.length===1){
            const region=regions[0],known=copies.filter(p=>p.sceneRegion===region);
            for(const p of copies){
                if(p.id==='user'||p.sceneRegion||p.place||p.room||Number.isFinite(p.indoorTemperature)||p.dayOverride||!p.weather)continue;
                if(known.some(q=>!q.dayOverride&&q.weather===p.weather)&&known.every(q=>!q.dayOverride&&(!q.weather||q.weather===p.weather)&&
                    ['temperature','temperatureMin','temperatureMax'].every(k=>!Number.isFinite(q[k])||!Number.isFinite(p[k])||q[k]===p[k])))p.sceneRegion=region;
            }
        }
    }
    const groupOf=p=>typeof p.outdoorGroupId==='string'&&p.outdoorGroupId?`group:${p.outdoorGroupId}`:
        !Object.hasOwn(p,'outdoorGroupId')&&p.sceneRegion?`region:${p.sceneRegion}`:
        !Object.hasOwn(p,'outdoorGroupId')&&outdoorVenue(p.place)?`place:${outdoorVenue(p.place)}`:null;
    const assigned=new Map(copies.map(p=>[p,groupOf(p)]));
    const pair=['user','character'].map(id=>copies.find(p=>p.id===id));
    const hasOutdoor=p=>!!p&&(!!p.weather||Number.isFinite(p.temperature));
    if(pair.every(Boolean)){
        const allRegionGroups=new Set(copies.filter(p=>p.outdoorLocationKind==='region'||(!Object.hasOwn(p,'outdoorGroupId')&&p.sceneRegion)).map(p=>assigned.get(p)).filter(Boolean));
        const outsideGroups=new Set(copies.filter(p=>!pair.includes(p)).map(p=>assigned.get(p)).filter(Boolean));
        const explicitShared=pair.every(p=>p.sharedOutdoor===true);
        // Only legacy callers without the grouping contract keep the old
        // weather-only inference. New snapshots require actual scene evidence.
        const implicitShared=pair.every(p=>!Object.hasOwn(p,'outdoorGroupId'))&&pair.every(hasOutdoor);
        const sameKnown=!!assigned.get(pair[0])&&assigned.get(pair[0])===assigned.get(pair[1]);
        const differentKnown=!!assigned.get(pair[0])&&!!assigned.get(pair[1])&&assigned.get(pair[0])!==assigned.get(pair[1]);
        const canShare=!differentKnown&&allRegionGroups.size<=1&&outsideGroups.size===0&&(explicitShared||implicitShared||sameKnown);
        if(canShare){
            const group=pair.map(p=>assigned.get(p)).find(Boolean)||'shared:1';
            const id=group.startsWith('group:')?group.slice(6):'shared:1';
            for(const p of pair){assigned.set(p,group);p.outdoorGroupId=id;p.sharedOutdoor=true;}
            // Legacy display-only callers used sceneRegion to join a known player
            // and an unlocated character; never copy a character's city to the player.
            if(!people.some(p=>p&&typeof p==='object'&&Object.hasOwn(p,'outdoorGroupId'))&&pair[0].sceneRegion&&!pair[1].sceneRegion)pair[1].sceneRegion=pair[0].sceneRegion;
        }
    }
    const sourceOf=(p,key)=>p.outdoorSources?.[key]||(p.dayOverride?'day':p.locks?.[key]?'lock':p.simulated?.[key]?'simulated':'story');
    const rank=(p,key)=>{
        const source=sourceOf(p,key);
        if(source==='day'||source==='lock')return 3;
        if(source==='story')return 2;
        if(source==='simulated')return 1;
        return 0;
    };
    const winner=(peers,key)=>peers.filter(p=>key==='weather'?!!p.weather:Number.isFinite(p.temperature)).sort((a,b)=>
        rank(b,key)-rank(a,key)||Number(b.id==='user')-Number(a.id==='user'))[0]||null;
    for(const group of new Set([...assigned.values()].filter(Boolean))){
        const peers=copies.filter(p=>assigned.get(p)===group);if(peers.length<2)continue;
        const sky=winner(peers,'weather'),temp=winner(peers,'temperature');
        const rangeOk=!!temp&&Number.isFinite(temp.temperatureMin)&&Number.isFinite(temp.temperatureMax)&&
            temp.temperatureMin<=temp.temperature&&temp.temperature<=temp.temperatureMax&&(!sky||!temp.weather||sky.weather===temp.weather);
        for(const p of peers){
            if(sky){p.weather=sky.weather;p.simulated={...p.simulated,weather:!!sky.simulated?.weather};p.outdoorSources={...p.outdoorSources,weather:sourceOf(sky,'weather')};}
            if(temp){p.temperature=temp.temperature;p.simulated={...p.simulated,temperature:!!temp.simulated?.temperature};p.outdoorSources={...p.outdoorSources,temperature:sourceOf(temp,'temperature')};}
            p.temperatureMin=rangeOk?temp.temperatureMin:null;p.temperatureMax=rangeOk?temp.temperatureMax:null;
            if((sky||temp)&&p.sharedOutdoor)p.hasFacts=true;
        }
    }
    return copies;
}

// Group ids are opaque and scoped to one snapshot. They prove separation only
// when both refer to distinct known cities or distinct explicit manual places.
export function hasSeparateOutdoorScenes(people) {
    const list=(Array.isArray(people)?people:[]).filter(p=>p&&typeof p==='object');
    for(let i=0;i<list.length;i++)for(let j=i+1;j<list.length;j++){
        const a=list[i],b=list[j],ar=outdoorRegion(a.region),br=outdoorRegion(b.region);
        if(ar&&br&&ar!==br)return true;
        if(a.locks?.location&&b.locks?.location&&!Object.hasOwn(a,'outdoorManualPlace')&&!Object.hasOwn(b,'outdoorManualPlace')){
            const ap=outdoorVenue(a.place)||cleanAutoLocation(a.place),bp=outdoorVenue(b.place)||cleanAutoLocation(b.place);
            if(ap&&bp&&ap!==bp)return true;
        }
        const ag=typeof a.outdoorGroupId==='string'&&a.outdoorGroupId,bg=typeof b.outdoorGroupId==='string'&&b.outdoorGroupId;
        if(!ag||!bg||ag===bg)continue;
        if(a.outdoorLocationKind==='region'&&b.outdoorLocationKind==='region')return true;
        if(a.locks?.location&&b.locks?.location&&a.outdoorManualPlace===true&&b.outdoorManualPlace===true)return true;
    }
    return false;
}

// Older snapshots may still carry more than one region. Use the same scene as the calendar.
export function weatherPromptRegions(weather) {
    const scene=weather?.regions?.[0];
    return scene && scene.hasFacts!==false?[scene]:[];
}
export const DEFAULT_WEATHER_TEMPLATE='当前天候：{内容}。\n以上是玩家所在地的天气。同城共享天气，室温随所在房间而定。异地时，角色所在地的天气依剧情而定，角色只通过合理途径得知玩家那边的天气。';
export function getWeatherPromptView(state,mode) {
    if(!['player','notice','care','custom'].includes(mode))return {template:'',defaultTemplate:'',actual:'',example:''};
    const s=effectiveWeatherOptions(state?.settings);
    const fallback=mode==='custom'?'':mode==='care'?'当前天候：{内容}。':DEFAULT_WEATHER_TEMPLATE;
    const saved=typeof s.weatherTemplate==='string'?s.weatherTemplate.trim():'';
    const template=saved||fallback;
    const render=value=>!value||!template?'':(template.includes('{内容}')?template.replaceAll('{内容}',value):`${value} ${template}`)+(mode==='care'?' 可结合天候自然参与剧情。':'');
    if(Array.isArray(state?.weather?.regions)) {
        const facts=weatherPromptRegions(state.weather,s).map(region=>{
            const temperature=[
                s.weatherIndoor!==false && Number.isFinite(region.indoorTemperature)?`室内${displayTemperature(region.indoorTemperature)}℃`:'',
                s.weatherTemperature!==false && Number.isFinite(region.temperature)?`室外${displayTemperature(region.temperature)}℃`:'',
            ].filter(Boolean).join(' ');
            const items=[s.weatherCondition===false?'':sceneWeatherLabel(region.weather),temperature].filter(Boolean);
            return items.length ? `当前场景：${items.join('，')}` : '';
        }).filter(Boolean).join('；');
        const enabled=s.enabled!==false&&s.injectEnabled!==false&&s.weatherEnabled!==false&&s.weatherInject!==false&&(s.weatherMode||'notice')===mode&&mode!=='player';
        return {template,defaultTemplate:fallback,actual:enabled?render(facts):'',example:mode==='player'?'仅玩家查看，不发送提示词。':render('当前场景：晴，室内22℃ 室外16℃')};
    }
    const people=sceneWeatherPeople(state?.weather?.people),groups=new Map();
    const separate=hasSeparateOutdoorScenes(state?.weather?.people),player=people.find(p=>p.id==='user');
    const playerHasOutdoor=!!player&&(!!player.weather||Number.isFinite(player.temperature));
    const playerGroup=typeof player?.outdoorGroupId==='string'&&player.outdoorGroupId?player.outdoorGroupId:null;
    for(const p of people){
        const provenShared=!!playerGroup&&p.outdoorGroupId===playerGroup;
        const showOutdoor=separate||!playerHasOutdoor||p===player||provenShared;
        const outdoor=showOutdoor?[p.weather,Number.isFinite(p.temperature)?`室外${displayTemperature(p.temperature)}℃`:''].filter(Boolean):[];
        const own=[s.weatherRegion===false?'':cleanAutoLocation(p.region),s.weatherIndoor!==false&&Number.isFinite(p.indoorTemperature)?`室内${displayTemperature(p.indoorTemperature)}℃`:''].filter(Boolean);
        if(!outdoor.length&&!own.length)continue;
        const group=typeof p.outdoorGroupId==='string'&&p.outdoorGroupId?`group:${p.outdoorGroupId}`:
            !Object.hasOwn(p,'outdoorGroupId')&&p.sceneRegion?`region:${p.sceneRegion}`:null;
        const key=JSON.stringify(group&&outdoor.length?[group,...outdoor]:[p.id||p.name,...outdoor]);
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
