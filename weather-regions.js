import {parseDate,parseSceneClock,validDate,fingerprint,addDays} from './timeline.js?v=0.1.51-beta.4';
import {simulateWeather,smartWeatherFact,noSmartSkyHere,withoutIncidentalSky,hasClimatePlace} from './weather.js?v=0.1.51-beta.4';

const safeName=value=>typeof value==='string'?value.trim().slice(0,80):'';
const regionKey=value=>safeName(value).normalize('NFKC').toLocaleLowerCase();
// Hashes are identifiers only; the original place name never enters the ID.
export const weatherRegionId=region=>{const key=regionKey(region);return key?`region:${fingerprint('r1:'+key)}${fingerprint('r2:'+key)}`:'region:scene';};
const TIME_WORD=/凌晨|清晨|早晨|早上|上午|中午|午后|下午|傍晚|黄昏|晚上|夜晚|深夜|morning|noon|afternoon|evening|night|dawn|dusk/i;
// A player direction sets one story day. A plain prediction, quoted speech or
// a model's own narration never creates an appointment in the calendar.
const FUTURE_SKY=/^(?:(?:请)?(?:让|安排|设定|把|改为))?(明天|明日|后天|大后天)(?:的)?(?:天气|天候)?[：:,，]?(?:就|请)?(?:改成|改为|换成|设为|安排|变成|转为|转成|是)?(?:下|来|降|刮起)?(?:一场|场|一点|点|一阵|阵)?(小雨|中雨|大雨|暴雨|细雨|雷阵雨|雷雨|阵雨|雨夹雪|雨天?|小雪|中雪|大雪|暴风雪|雪天?|多云|阴天?|放晴|转晴|晴朗|晴天?|起雾|大雾|雾天?|沙尘暴)(?:吧|啦|哦|[。！!])?$/;
const skyNames={放晴:'晴',转晴:'晴',晴天:'晴',晴朗:'晴',雨天:'雨',雪天:'雪',起雾:'雾',雾天:'雾',阴天:'阴'};
function playerWeatherPlans(msg){
 if(!msg.is_user||!/(?:明天|明日|后天)/.test(msg.mes))return null;
 const plain=msg.mes.replace(/<!--[\s\S]*?(?:-->|$)|```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`/g,' ')
  .replace(/<(think|thinking|reasoning|analysis|draft|思考|草稿|status|state|system|example|blockquote|NEXT|CAL|GM笔记|GM变量)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi,' ')
  .replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"\n]*"|'[^'\n]*'/g,' ');
 const plans=[];
 const parse=part=>{
  const text=part.replace(/\s+/g,'').replace(/^(?:天气|天候|剧情设定)[:：]/,'').replace(/[。！!]+$/,'');
  const matches=text.split(/[，,、；;。](?=(?:请|让|把|明天|明日|后天|大后天))/).map(s=>FUTURE_SKY.exec(s));
  if(matches.some(m=>!m))return false;
  for(const [,when,sky] of matches)plans.push({offset:when==='大后天'?3:when==='后天'?2:1,weather:skyNames[sky]||sky});
  return true;
 };
 const current=plain.split(/\r?\n/).map(raw=>{
  const line=raw.trim();
  if(!line||/^>|^(?:示例|预报|天气预报|假设|如果|假如|梦里|回忆)/.test(line))return raw;
  // Outside parentheses require an explicit request, not just “明天下雨”.
  if(/^(?:(?:请)?(?:让|安排|设定|把)(?:明天|明日|后天|大后天)|(?:明天|明日|后天|大后天).*(?:改成|设为|换成|来一?场|吧[。！!]*$))/.test(line)&&parse(line))return '';
  return raw.replace(/[(（]([^()（）]+)[)）](?!\s*[?？])/g,(whole,part,at)=>{
   const prefix=raw.slice(0,at).split(/[。！？!?；;]/).at(-1);
   const suffix=raw.slice(at+whole.length).trimStart();
   if(/说|听闻|预报|预计|预测|猜|如果|假设|也许|可能|梦见|回忆|举例|示例|比如|短信|新闻/.test(prefix))return whole;
   if(/(?:不要|不想|不用|不再|别|取消|撤销|撤回|作废|去掉|禁止|不希望|不需要|并非|不是)(?:再|让|设定|设置|安排|之前的|刚才的|这条|这个|天气|指令|为|成|[:：，,\s])*$/.test(prefix))return whole;
   if(/^[，,、：:\s]*(?:取消|撤销|撤回|作废|算了|不要了|不算|可以吗|好吗|行吗|对吗)/.test(suffix))return whole;
   return parse(part)?' ':whole;
  });
 }).join('\n');
 return plans.length?{current,plans}:null;
}
const rolelessCities=['北京','上海','广州','深圳','杭州','南京','苏州','成都','重庆','武汉','西安','天津','长沙','青岛','厦门','哈尔滨','香港','澳门','台北','东京','京都','大阪','首尔','曼谷','伦敦','巴黎','纽约','洛杉矶','悉尼','新加坡'];
// 香港的市级别名及明确细地区；中环等歧义名称只有已在香港场景内才归入香港。
const HK_REGION_ALIASES=new Map([
 ['香港','香港'],['香港特别行政区','香港'],['香港特別行政區','香港'],['香港岛','香港'],['香港島','香港'],['港岛','香港'],['港島','香港'],['九龙','香港'],['九龍','香港'],['新界','香港'],
]);
const HK_UNAMBIGUOUS_DETAILS=/^(?:铜锣湾|銅鑼灣|尖沙咀|尖沙嘴|湾仔|灣仔|湾仔区|灣仔區|旺角|油麻地|北角|沙田|屯门|屯門|元朗|大埔|荃湾|荃灣|葵涌|将军澳|將軍澳|红磡|紅磡|观塘|觀塘|深水埗|黄大仙|黃大仙|离岛|離島|跑马地|跑馬地|浅水湾|淺水灣|赤柱)$/;
const HK_DETAILS=/^(?:铜锣湾|銅鑼灣|尖沙咀|尖沙嘴|湾仔|灣仔|湾仔区|灣仔區|旺角|油麻地|北角|沙田|屯门|屯門|元朗|大埔|荃湾|荃灣|葵涌|将军澳|將軍澳|红磡|紅磡|观塘|觀塘|深水埗|黄大仙|黃大仙|离岛|離島|上环|上環|西环|西環|中环|中環|半山|跑马地|跑馬地|浅水湾|淺水灣|赤柱|太平山|维多利亚港|維多利亞港)$/;
const CITY_LEVEL_SUFFIX=/(?:特别行政区|自治区|自治州|省|市|城|州|郡|县|镇|村|岛|旗|盟|星)$/;
// 明确的下级细地区特征（区、街、路、楼宇、同城街区等）；普通无后缀城市名不在此列。
const LOCAL_DETAIL=/(?:新区|区|街道|大道|街|路|巷|弄|楼|層|层|室|号|號|大厦|大廈|广场|廣場|商场|商場|小区|小區|公寓|酒店|会馆|會館|花园|花園|公园|公園|中心|机场|機場|车站|車站|码头|碼頭|站|苑|邨|坊|苑|街口|路口|巷口|门口|门口|桥口|渡口|城门|城门|南门|北门|东门|西门|正门|后门|前门|校门|院门|大门|寺|庙|廟|宫|宮|殿|府|馆|館|店|院|环|環|湾|灣|咀|嘴)$/;
const isSubordinateDetail=region=>HK_DETAILS.test(region)||LOCAL_DETAIL.test(region);
function canonicalCityName(value) {
 const name=safeName(value);
 if(HK_REGION_ALIASES.has(name))return HK_REGION_ALIASES.get(name);
 if(HK_UNAMBIGUOUS_DETAILS.test(name))return '香港';
 return name;
}
// Only a location field determines which scene is current. Status identifiers
// (Info, Tweets, dates...) are not towns, and room names are not new climates.
function historicalLocation(line){
 const field=line.match(/^(?:<status>\s*)?【(?:人在何处|当前地点|所在地区|所在地|当前位置|地点)】\s*[:：]?\s*([^<【】｜|]+)/i);
 if(!field)return '';
 const parts=field[1].split(/[·>＞]/).map(x=>x.trim());
 const district=/^[\u4e00-\u9fff]+(?:路|行省|道)$/.test(parts[0]);
 const city=parts[district?1:0]||'';
 // A bare 府 may be a mansion. Accept it only within an administrative hierarchy.
 if(!/^[\u4e00-\u9fff]+(?:州|郡|县|城|市|镇|府)$/.test(city)||/^(?:王府|官府|府城|京城|王城|都城|皇城|内城|外城)$/.test(city))return '';
 if(city.endsWith('府')&&(!district||/王府$|公府$|侯府$|将军府$|相府$|知府$|太守府$/.test(city)))return '';
 return city;
}
// Parentheses are often commentary, so retain them only when they contain
// exclusively explicit indoor/outdoor readings, never unlabelled numbers.
function labelledTemperatures(value) {
 const text=String(value||'');
 const matches=[...text.matchAll(/(室内|室外)\s*(?:温度)?\s*[:：]?\s*(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度)/gi)];
 if(!matches.length||matches.length>2||new Set(matches.map(m=>m[1])).size!==matches.length)return null;
 const rest=text.replace(/(室内|室外)\s*(?:温度)?\s*[:：]?\s*(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度)/gi,'');
 return /^[\s/、,，;；]*$/.test(rest)?matches.map(m=>m[0].trim()):null;
}
export function nowField(raw) {
 const line=raw.trim();
 if(!/^NOW\s*[｜|：:]/i.test(line))return '';
 // A dream location is never a real location. For the explicit compact NOW
 // layout, keep only its date, clock, sky and separately labelled readings.
 if(/梦境/.test(line)) {
  const m=line.match(/^NOW\s*[｜|：:]\s*([^｜|＋+\r\n“”「」]{0,100}梦境(?:·[^｜|＋+\r\n“”「」]{1,80})?)\s*[＋+]\s*(\d{4}\/\d{1,2}\/\d{1,2})\s+([01]?\d|2[0-3]):([0-5]\d)\s*\/\s*([\u4e00-\u9fff]{2,12})\s*\/\s*(多云|晴|阴|雨|雪|雾|小雨|中雨|大雨|暴雨|雷雨|小雪|大雪)?\s*(?:[（(]([^）)]{1,100})[）)])?\s*$/i);
  if(!m||/计划|准备|预报|预测|未来|明天|后天|引用|示例|回忆|电话/.test(m[1])||/计划|准备|预报|预测|未来|明天|后天|引用|示例|回忆|电话|短信|天气|他|她|别处|另一|外地|其他|别人|异地|对方|旁人|如果|假如|的/.test(m[5]))return line;
  const readings=m[7]?labelledTemperatures(m[7]):[];
  if(readings===null||(!m[6]&&!readings.length))return line;
  return ['NOW',`${m[2]} ${m[3]}:${m[4]}`,m[6],...readings].filter(Boolean).join('｜');
 }
 return line.replace(/[（(]([^）)]{0,100})[）)]/g,(_,inside)=>{
  const readings=labelledTemperatures(inside);if(readings)return '｜'+readings.join('｜');
  const temps=inside.match(/(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度|celsius)/gi)||[];
  // 单个带单位的温度（如室外晨雾（18.1℃））保留给温度解析；其余括号标注（星期、人数、人物）不参与城市/天气。
  return temps.length===1?inside.trim():'';
 }).replace(/[，,]\s*/g,'｜').replace(/｜{2,}/g,'｜')
  .replace(/·(?=(?:\d{1,4}[年/.:-]|[^·]{1,8}历|晴|多云|阴|雨|雪|雾|夜雨|室外))/g,'｜')
  .replace(/\/(?=(?:晴|阴|雨|雪|雾)(?:｜|\s|$))/g,'｜');
}
function sceneClauses(clauses) {
 const now=[],info=[],other=[],locations=new Map();
 for(const raw of clauses) {
  const line=raw.trim();
  const city=historicalLocation(line);
  if(city){locations.set(line,city);info.push(line);continue;}
  const fixed=nowField(line);
  if(fixed){now.push(fixed);continue;}
  const row=line.match(/^\[Info[|｜][^|｜]*[|｜][^|｜]*[|｜]([^|｜]+)[|｜]([^|｜\]]*)(?:[|｜]|\])/i);
  if(row) {info.push('地点：'+row[1]+'｜'+row[2]);continue;}
  if(/^\[(?:Tweets|Search|Diary|Info|对方消息|我方消息)[|｜-]/i.test(line))continue;
  other.push(raw);
 }
 return {lines:[...other,...info,...now],now,info,locations};
}
function directRegion(clause) {
 const line=String(clause||'').trim();
 const named=rolelessCities.find(city=>line.startsWith(city) && /^(?:的)?(?:天气|气温|温度|晴|阴|雨|雪|雾|多云|小雨|中雨|大雨|细雨|大雪|小雪|阵雨|雷阵雨|下雨|下雪|雷雨|暴雨|气候|[：:])/.test(line.slice(city.length)));
 if(named)return named;
 return line.match(/^([\u4e00-\u9fff]{2,10}?(?:星|城|市|州|郡|镇|村|岛))(?=(?:的)?(?:天气|气温|温度|晴|阴|雨|雪|雾|多云|下雨|下雪|雷雨|暴雨|气候|[：:]))/)?.[1]
  || line.match(/(?:在|位于|来到|抵达|到达)\s*([\u4e00-\u9fff]{2,8}星)(?=$|[\s，,。；;｜|])/u)?.[1] || '';
}
function directWeather(clause,region) {
 if(!region)return null;
 const p=String(clause).trim();if(!p.startsWith(region))return null;
 return p.slice(region.length).match(/^(?:的)?(?:天气\s*[:：是为]?)?\s*(暴雨|雷雨|大雨|小雨|下雨|雨|多云|阴天|阴|晴天|晴|大雪|小雪|下雪|雪|大雾|雾)/)?.[1]||null;
}
// Only complete, present-tense change statements count; questions, plans and
// comparisons must not promote an old sky to a current observation.
export function explicitSkyChange(value) {
 let s=String(value||'').trim().replace(/^(?:现在|此刻|眼下|今天|今日)\s*/,'')
  .replace(/^(?:窗外|屋外|室外|户外|外面)\s*/,'')
  .replace(/^(?:天气|天候|天空|天色)\s*[:：]?\s*/,'')
  .replace(/^(?:已经|渐渐|逐渐|终于|突然|忽然|又)\s*/,'');
 if(/^(?:放晴|转晴|雨过天晴)(?:了|啦)?$/.test(s))return '晴';
 if(/^(?:雨停了?|雨已停|停止下雨)$/.test(s))return '雨停';
 let m=s.match(/^(?:雨停(?:了)?|雨已停|停止下雨)(?:后)?(?:转(?:为|成)?|变(?:为|成)|放)(晴|阴|多云)(?:了|啦)?$/);
 if(!m)m=s.match(/^(?:(?:由|从)?(?:晴|阴|多云)(?:天)?)?(?:转(?:为|成)?|变(?:为|成))(多云|小雨|中雨|大雨|细雨|晴|阴|雨)(?:了|啦)?$/);
 return m?.[1]||null;
}
// 只保护这条消息中对眼前场景的直接描述，普通人名、氛围词仍可由智能结果过滤。
// 地区和日期归属按已有场景选择确定，仅相邻玩家输入与回复按同一轮处理。
const DIRECT_SKY=/(?:天气|天候)\s*[：:是为]?\s*(?:暴风雪|暴雨|雷阵雨|雷雨|阵雨|小雨|中雨|大雨|细雨|下雨|雨天|雨停(?:了)?|雨|晴朗|晴天|晴|多云|阴天|阴沉|阴|大雪|小雪|下雪|雪天|雪|起雾|大雾|雾|沙尘暴|雨夹雪)|(?:窗外|屋外|室外|户外|外面|天空)\s*(?:(?:正|还|又|忽然|突然|飘着|下着|下起了?|落着|是|的|天气|有|正在|在|下|起了?|一场|一阵|蒙蒙|细细|绵绵|没有|没|不再|并未|着|了|[：:\s]){0,8})(?:暴风雪|暴雨|雷阵雨|雷雨|阵雨|小雨|中雨|大雨|细雨|下雨|雨天|雨停(?:了)?|雨|晴朗|晴天|晴|多云|阴天|阴沉|阴|大雪|小雪|下雪|雪天|雪|起雾|大雾|雾|沙尘暴|雨夹雪)|(?:下着|下起了|正在下)\s*(?:小雨|中雨|大雨|细雨|雨|小雪|大雪|雪)/;
const STRONG_OUTDOOR=/(?:室外|户外|气温)[^\d+\-零下｜|，,。；;]{0,12}(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度|celsius)/i;
const STRONG_INDOOR=/(?:室内|屋内|房间内|室温)[^\d+\-零下｜|，,。；;]{0,12}(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度|度|celsius)/i;
function strongObservation(clause,fact,direct=false) {
 if(!fact.weather&&!fact.noRain&&!Number.isFinite(fact.temperature)&&!Number.isFinite(fact.indoorTemperature))return {};
 const s=withoutIncidentalSky(String(clause||''));
 if(/昨天|昨日|那天|上次|去年|以前|当时|回忆|回想|想起|曾经|电话|梦|预报|预测|如果|假如|可能|也许|或许|似乎|好像|仿佛|犹如|就像|担心|希望|听说|据说/.test(s))return {};
 return {weather:!!(fact.weather||fact.noRain)&&(direct||DIRECT_SKY.test(s)||!!explicitSkyChange(s)),temperature:Number.isFinite(fact.temperature)&&STRONG_OUTDOOR.test(s),indoorTemperature:Number.isFinite(fact.indoorTemperature)&&STRONG_INDOOR.test(s)};
}
function effectiveEvent(history,target) {
 if(!Array.isArray(history))return undefined;
 let result,rank='';
 for(const event of history) {
  if(!event || typeof event!=='object')continue;
  const start=validDate(event.startDate)?event.startDate:'';
  if(validDate(target) && start && start>target)continue;
  if(result===undefined || start>=rank){rank=start;result=event.value;}
 }
 return result;
}
function effectiveBindings(history,target) {
 const selected=new Map(),ranks=new Map();
 for(const event of Array.isArray(history)?history:(history?[{value:history,startDate:history.startDate}]:[])) {
  const value=event?.value,source=value?.sourceId,start=validDate(event?.startDate)?event.startDate:'';
  if(!source || !value.id || (validDate(target) && start && start>target))continue;
  if(!selected.has(source) || start>=ranks.get(source)){selected.set(source,value);ranks.set(source,start);}
 }
 return selected;
}
function effectiveManual(saved,target) {
 const result={};
 for(const field of ['location','weather','temperature','indoorTemperature','climate']) {
  const historical=effectiveEvent(saved?.[`${field}History`],target);
  result[field]=historical===undefined ? saved?.[field] : historical;
 }
 return result;
}
function effectiveManualMerged(primary,fallback,target) {
 const first=effectiveManual(primary||{},target);
 if(!fallback)return first;
 const second=effectiveManual(fallback,target),result={};
 for(const field of ['location','weather','temperature','indoorTemperature','climate'])
  result[field]=first[field]!==undefined?first[field]:second[field];
 return result;
}
function cloneState(value) {return {...value};}
function hasFact(value) {return !!(value.region||value.place||value.room||value.weather||Number.isFinite(value.temperature)||Number.isFinite(value.indoorTemperature));}
function newRegion(region='') {return {id:weatherRegionId(region),region,place:'',room:'',weather:null,weatherDate:null,noRainDate:null,temperature:null,temperatureDate:null,indoorTemperature:null,indoorDate:null,climateControl:null,climateHint:null,hasScene:false,sceneRevision:0};}
function setFact(target,fact,date) {
 if(fact.place && fact.place!==target.place){target.place=fact.place;target.room='';target.indoorTemperature=null;target.indoorDate=null;target.climateControl=null;target.sceneRevision++;}
 if(fact.room && fact.room!==target.room){target.room=fact.room;target.indoorTemperature=null;target.indoorDate=null;target.climateControl=null;target.sceneRevision++;}
 if(fact.departure){if(!fact.leaveRoom)target.place='';target.room='';target.indoorTemperature=null;target.indoorDate=null;target.climateControl=null;target.sceneRevision++;}
 if(fact.weather){target.weather=fact.weather;target.weatherDate=date;target.noRainDate=null;}
 if(fact.noRain){
  if(target.weatherDate!==date||/雨|rain|storm|drizzle|shower/i.test(target.weather||''))target.weather=null;
  target.weatherDate=date;target.noRainDate=date;
 }
 if(fact.temperature!==null && fact.temperature!==undefined){target.temperature=fact.temperature;target.temperatureDate=date;}
 if(fact.indoorTemperature!==null && fact.indoorTemperature!==undefined){target.indoorTemperature=fact.indoorTemperature;target.indoorDate=date;}
 if(fact.climateHint)target.climateHint=fact.climateHint;
 if(fact.region||fact.place||fact.room)target.hasScene=true;
}
/** Weather timeline keyed by region, never by speaker or character name. */
const HEAT_WORD=/暖气|地暖|地龙|炉火|火炉|火盆|炭盆|壁炉|取暖器|暖炉|手炉|烧着炕|热炕/;
const COOL_WORD=/空调|冷气|冰盆|冰鉴/;
const CONTROL_OFF=/(?:没|未|不|关|停|坏|熄|灭|撤)[^，,。；;！!？?]{0,3}$/;
function climateControlOf(clauses) {
 let found=null;
 for(const clause of clauses) {
  for(const [kind,re] of [['heat',HEAT_WORD],['cool',COOL_WORD]]) {
   const m=String(clause||'').match(re);if(!m)continue;
   const before=clause.slice(Math.max(0,m.index-4),m.index),after=clause.slice(m.index+m[0].length,m.index+m[0].length+4);
   if(CONTROL_OFF.test(before) || /^(?:也|还|都|并|就)?(?:没|未|不|坏|停|关|熄|灭)/.test(after))continue;
   found=kind;
  }
 }
 return found;
}
// Stable room temperature from the outdoor reading: drift part of the way from a
// neutral 22℃ toward outside, with explicit heating or cooling pulling it back.
function hashUnit(text){let h=2166136261;for(const c of String(text)){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return (h>>>0)/4294967296;}
export function deriveIndoorTemperature(outdoor,control=null,key='') {
 if(!Number.isFinite(outdoor))return null;
 let value=22+(outdoor-22)*0.3;
 if(control==='heat' && outdoor<20)value=Math.max(value,21+(outdoor-20)*0.05);
 if(control==='cool' && outdoor>24)value=Math.min(value,23.5+(outdoor-24)*0.05);
 value+=Math.floor(hashUnit(key)*3)-1;
 return Math.max(-20,Math.min(40,Math.round(value)));
}
// 只复用与本楼文字有关的解析。地区归属、日期推进、角色视角、记忆和手动校正仍按顺序计算。
const weatherTextCache=new WeakMap();
function weatherText(msg,tools) {
 const text=msg.mes,user=!!msg.is_user;
 const hit=weatherTextCache.get(msg);
 if(hit&&hit.text===text&&hit.user===user&&hit.read===tools.currentClauses&&hit.parse===tools.factOf)return hit;
 const directions=playerWeatherPlans(msg);
 const scene=sceneClauses(tools.currentClauses(directions?.current??text));
 const facts=new Map();
 for(const clause of scene.lines){
  if(facts.has(clause))continue;
  const marked=scene.locations.get(clause);
  const fact=marked?{region:marked}:tools.factOf(clause);
  const direct=marked||directRegion(clause),control=climateControlOf([clause]);
  // 大量普通叙述没有天气事实，不为每句长期保留一整组空字段。
  facts.set(clause,direct||control||hasFact(fact)||fact.noRain||fact.departure||fact.climateHint?{fact,direct,control}:null);
 }
 const entry={text,user,read:tools.currentClauses,parse:tools.factOf,directions,scene,facts,bodyDate:parseDate(text,null),clock:parseSceneClock(text)};
 weatherTextCache.set(msg,entry);
 return entry;
}
/** Weather timeline keyed by region, never by speaker or character name. */
export function deriveRegions(args,tools) {
 const {messages=[],storyDate=null,storyTime=null,messageDates=null,smart=[],smartValidated=false,manual={},regionManual={},regionDays={},regionCurrent=null,initialRegion='',openingLocation=null,seed='',options={},memoryScene=null,worldClimateHints=[]}=args;
 const {factOf,sceneSeason,outdoorRegion,splitAutoLocation,geography}=tools;
 // Keep a known city when a new result only names a subordinate district,
 // street or building; a known or city-level destination is still a real move.
 const resolveRegion=(raw,currentRaw='',locationOverride=null)=>{
  const location=locationOverride||splitAutoLocation(raw);
  let region=outdoorRegion(location.region);
  const place=location.place||'';
  const current=canonicalCityName(outdoorRegion(currentRaw||''));
  const rawRegion=location.region||'';
  const finish=finalRegion=>({region:finalRegion,place,
   sourceRegion:rawRegion&&rawRegion!==finalRegion?rawRegion:'',
   climateReference:location.climateReference||''});
  if(HK_REGION_ALIASES.has(region))region=HK_REGION_ALIASES.get(region);
  const currentIsCity=!!current&&(hasClimatePlace(current)||CITY_LEVEL_SUFFIX.test(current));
  if(currentIsCity&&current!==region&&isSubordinateDetail(region))return finish(current);
  if(isSubordinateDetail(region)){
   if(current==='香港')return finish('香港');
   if(HK_UNAMBIGUOUS_DETAILS.test(region)&&!currentIsCity)return finish('香港');
  }
  return finish(region);
 };
 const prototypeRegion=clause=>{
  for(const [name,reference] of geography.references){
   if(!reference)continue;
   const text=clause.trim(),at=text.indexOf(name);if(at<0)continue;
   const tail=text.slice(at+name.length),before=text.slice(0,at);
   if(!before&&/^的(?:春天|夏天|秋天|冬天|清晨|早晨|正午|午后|傍晚|黄昏|夜晚|午夜|街头|夜色)/.test(tail))return name;
   if(/^(?:此刻|现在|刚刚)?(?:我|你|他|她|我们|他们)?(?:在|来到|抵达|回到|留在)$/.test(before)&&/^(?:县|市)?(?:$|的|城区|街头|城内|城外)/.test(tail))return name;
   // Leaving a station inside a city is not leaving the city itself.
   if(/^(?:我|你|他|她|我们|他们)?(?:刚刚|刚)?(?:走出|步出|抵达|到达)$/.test(before)&&/^(?:县|市)?(?:(?:那|这)?(?:个|座)?[^，。；！？\s到往离]*?的)?(?:高铁站|火车站|汽车站|机场|码头)/.test(tail))return name;
  }
  return '';
 };
 const player=safeName(args.names?.user),character=safeName(args.names?.character);
 const states=new Map(),history=new Map(),world=new Map(),plans=new Map();let active=[],date=null,time=null,season=null;
 const ensure=name=>{const normalized=safeName(name),id=weatherRegionId(normalized);if(!states.has(id))states.set(id,newRegion(normalized));return states.get(id);};
 const initialRaw=outdoorRegion(splitAutoLocation(initialRegion).region),initial=geography.setting||canonicalCityName(initialRaw),initialSource=!geography.setting&&initialRaw&&initialRaw!==initial?initialRaw:'',hasCurrentBinding=Array.isArray(regionCurrent)?regionCurrent.length>0:!!regionCurrent;
 const initialId=weatherRegionId(initial);
 const hasManualRegion=Object.entries(regionManual||{}).some(([id,item])=>id!==initialId||item?.location||item?.locationHistory?.length)||Object.values(manual||{}).some(item=>safeName(item?.location?.region));
 const residenceVenue=value=>!value||/^(?:家|家里|家中|住所|住处|房子|公寓|卧室|客厅|厨房|书房|房间|寝殿|寝宫|厢房)$/.test(value)
  ||/(?:^|的)家(?:里|中)?(?:$|[·>＞-])/.test(value)||/家(?:里|中)?[·>＞-](?:卧室|客厅|厨房|书房|房间|寝殿|寝宫|厢房)$/.test(value);
 const applyInitialResidence=()=>{
  if(!initial||options.enabled===false||options.weatherEnabled===false||options.weatherAuto===false||hasCurrentBinding||hasManualRegion)return;
  const provisional=active.length===1&&active[0]==='region:scene'?states.get('region:scene'):null;
  if(active.length&&!provisional)return;
  if(!geography.setting&&provisional&&(!residenceVenue(provisional.place)||!residenceVenue(provisional.room)))return;
  const destination=ensure(initial);
  if(provisional){const id=destination.id;Object.assign(destination,cloneState(provisional),{id,region:initial});}
  destination.sourceRegion=initialSource;
  active=[destination.id];
 };
 // Opening coordinates are only a starting point. Later rounds, transfers and
 // explicit readings replace them through the ordinary timeline.
 const openingSeed=openingLocation&&typeof openingLocation==='object'?openingLocation:null;
 const openingSeedRegion=safeName(openingSeed?.region||''),openingSeedPlace=safeName(openingSeed?.place||''),openingSeedRoom=safeName(openingSeed?.room||'');
 const hasOpeningSeed=!!(options.enabled!==false&&options.weatherEnabled!==false&&(openingSeedRegion||openingSeedPlace||openingSeedRoom));
 let openingSeeded=false;
 const seedOpening=()=>{
  if(!hasOpeningSeed||openingSeeded)return;
  openingSeeded=true;
  const seedRaw=outdoorRegion(openingSeedRegion),seedRegion=canonicalCityName(seedRaw)||initial;
  const seed=seedRegion?ensure(seedRegion):(states.get('region:scene')||ensure(''));
  seed.region=seedRegion||seed.region;seed.place=openingSeedPlace;seed.room=openingSeedRoom;seed.hasScene=true;
  seed.sourceRegion=seedRaw&&seedRaw!==seedRegion?seedRaw:'';
  if(seed.place||seed.room)seed.sceneRevision++;
  active=[seed.id];
 };
 const save=()=>{if(date){applyInitialResidence();if(!history.has(date)&&history.size>=3660)history.delete(history.keys().next().value);history.set(date,{ids:[...active],states:new Map(active.filter(id=>states.has(id)).map(id=>[id,cloneState(states.get(id))])),time,season});}};
 for(const hint of Array.isArray(worldClimateHints)?worldClimateHints:[])if(hint?.region && hint?.type)world.set(regionKey(hint.region),hint.type);
 const validSmart=options.weatherAuto===false?[]:(Array.isArray(smart)?smart:[]).filter(x=>Number.isInteger(x.index)&&x.index>=0&&x.index<=messages.length&&(smartValidated||x.prefix===tools.messagesHash(messages.slice(0,x.index))));
 const smartByIndex=new Map();for(const item of validSmart){const list=smartByIndex.get(item.index)||[];list.push(item);smartByIndex.set(item.index,list);}
 let precedingPlayerFacts=null;
 seedOpening();
 for(let i=0;i<messages.length;i++) {
  const msg=messages[i];
  if(!msg || msg.is_system || msg.extra?.bbs_omit || typeof msg.mes!=='string'){
   weatherTextCache.delete(msg);precedingPlayerFacts=null;continue;
  }
  const smartOnly=options.smartOnly===true;
  const parsed=smartOnly||options.weatherAuto===false?null:weatherText(msg,tools);
  const directions=parsed?.directions;
  const {lines:clauses,now,info,locations}=smartOnly?{lines:[],now:[],info:[],locations:new Map()}:parsed?.scene??sceneClauses([]);
  const memoryTexts=smartOnly||options.weatherAuto===false || msg.is_user ? [] : [memoryScene?.index===i?memoryScene.text:'',memoryScene?.dateHistory?.index===i?memoryScene.dateHistory.text:'',memoryScene?.locationTail?.index===i?memoryScene.locationTail.text:''].filter(x=>typeof x==='string' && x);
  const memoryText=memoryTexts.join('\n'),memoryDate=memoryText?parseDate(memoryText,null):null,bodyDate=parsed?.bodyDate??null;
  const snapshots=smartByIndex.get(i+1)||[],smartDate=[...snapshots].reverse().find(x=>validDate(x.storyDate))?.storyDate;
  const timelineDate=options.weatherAuto!==false && Array.isArray(messageDates) && i<messageDates.length && validDate(messageDates[i]) ? messageDates[i] : null;
  let next=smartDate || timelineDate || (smartOnly?date:(!parsed?date:date==null?bodyDate:parseDate(msg.mes,date)));
  if(!smartOnly && !smartDate && !bodyDate && next===date && memoryDate)next=memoryDate;
  if(next && next!==date) {
   const rewind=validDate(date) && next<date;save();
   if(rewind) {
    const previous=[...history.keys()].filter(day=>day<=next && history.get(day)?.ids?.length).sort().at(-1);
    const restored=previous?history.get(previous):null;active=restored?[...restored.ids]:[];
    if(restored)for(const [id,value] of restored.states)states.set(id,cloneState(value));
    time=restored?.time || null;season=restored?.season || null;
   } else {time=null;season=null;}
   date=next;
  }
  const fixedNow=!smartOnly&&now.length?parsed.facts.get(now.at(-1))?.fact:null;
  const fixedStrength=fixedNow&&typeof tools.readingStrength==='function'?tools.readingStrength(now.at(-1),fixedNow):{weather:!!(fixedNow&&fixedNow.weather),temperature:!!(fixedNow&&fixedNow.temperature!=null),indoorTemperature:!!(fixedNow&&fixedNow.indoorTemperature!=null)};
  const weakLocal=new Map();
  const trackWeak=(id,p,fact,clause,evidence,forceStrength=null)=>{
   const strength=forceStrength||{weather:!!evidence?.weather,temperature:!!evidence?.temperature,indoorTemperature:!!evidence?.indoorTemperature};
   const entry=weakLocal.get(id)||{};
   for(const key of ['weather','temperature','indoorTemperature']){
    if(fact[key]===null||fact[key]===undefined)continue;
    const dateKey=key==='weather'?'weatherDate':key==='temperature'?'temperatureDate':'indoorDate';
    if(strength[key]){delete entry[key];weakLocal.set(id,entry);continue;}
    const marker=entry[key];
    const keepExisting=key!=='weather'||forceStrength===fixedStrength;
    if(keepExisting&&p[key]!==null&&p[key]!==undefined&&!(marker&&marker.date===p[dateKey]&&marker.value===p[key])){fact[key]=null;continue;}
    entry[key]={date,value:fact[key]};weakLocal.set(id,entry);
   }
  };
  const noSky=noSmartSkyHere(smartByIndex,i+1);
  const period=[...clauses].reverse().map(clause=>clause.match(TIME_WORD)?.[0]).find(Boolean);
  const nowClock=smartOnly?null:parsed?.clock||period||((memoryText&&(!bodyDate||bodyDate===memoryDate))?parseSceneClock(memoryText):null);
  if(nowClock)time=nowClock;
  const localSeason=smartOnly?null:sceneSeason(clauses);if(localSeason)season=localSeason;
  const mentioned=[],seen=new Map(),strong=new Map(),mark=id=>{if(!mentioned.includes(id))mentioned.push(id);};let last=null;
  const note=(id,fact,evidence)=>{const fields=seen.get(id)||new Set();for(const k of ['region','place','room','weather','temperature','indoorTemperature'])if(fact[k]!==null&&fact[k]!==undefined&&fact[k]!=='')fields.add(k);if(fact.noRain)fields.add('weather');seen.set(id,fields);
   const protectedFields=strong.get(id)||new Map();for(const k of ['weather','temperature','indoorTemperature']){
    if(evidence?.[k])protectedFields.set(k,states.get(id)?.[k]);
    else if((k==='weather'&&fact.noRain)||fact[k]!==null&&fact[k]!==undefined&&fact[k]!=='')protectedFields.delete(k);
   }strong.set(id,protectedFields);};
  // Preserve region-specific corrections, but choose only one scene per turn. A status
  // field wins over a passing reference, and the player's location wins a split scene.
  const focus=[],metadata=[],elsewhere=new Set();let playerScene=null,arrival=null;
  const prior=active[0],controls=new Map();
  // In split narration “you” normally names the player in a role reply, “I” in a user turn.
  // Keep a lone first-person account usable regardless of narrative perspective.
  const primary=msg.is_user?'我':'你',secondary=msg.is_user?'你':'我';
  const splitVoice=clauses.some(c=>c.includes(primary)&&/(?:我|你)(?:正|还|仍)?(?:在|来到|抵达|回到|身处)/.test(c));
  const subjects=clauses.map(c=>{
   const actor=c.trim().match(/^([^，。！？：:｜|]*?)(?:刚刚|刚|终于|已经|此刻|现在|正在|仍然|仍|还|正)?(?:在|位于|身处|住在|抵达|到达|来到|到了|回到|返回|搬到|飞到|现居于?)/)?.[1];
   if(!actor)return '';
   if((player&&actor.endsWith(player))||/(?:玩家|我们|咱们|你们)$/.test(actor)||actor.endsWith(primary))return 'player';
   if((character&&actor.endsWith(character))||/(?:他|她|对方|朋友|同事|另一边|远方)$/.test(actor))return 'other';
   return actor.endsWith(secondary)?(splitVoice?'other':'player'):'';
  });
  const hasPlayer=subjects.includes('player');let separateRoom=false,sharedCity=false;
  for(const [clauseIndex,clause] of (smartOnly?[]:clauses).entries()) {
   const marked=locations.get(clause);
   // 下文会按当前视角更新温度和地点，不能改写复用的结果。
   const localText=parsed.facts.get(clause),fact={...localText?.fact};
   let name=marked||outdoorRegion(splitAutoLocation(localText?.direct||'').region||fact.region)||prototypeRegion(clause);
   let regionMeta={sourceRegion:'',climateReference:''};
   if(name&&!marked){regionMeta=resolveRegion(name,states.get(active[0])?.region||states.get('region:scene')?.region||states.get(prior)?.region||'');name=regionMeta.region;}
   const subject=subjects[clauseIndex];
   const status=now.includes(clause)||info.includes(clause)||/(?:地点|位置|所在地|所在地区|场景)\s*[:：｜|]/.test(clause);
   if(status||subject||name)separateRoom=!status&&subject==='other'&&(hasPlayer||states.get(prior)?.playerHere===true);
   if(separateRoom){
    // Do not move the player's indoor thermometer to a different home or office.
    fact.place='';fact.room='';fact.indoorTemperature=null;fact.departure=false;
    sharedCity=true;
   }
   const sky=name&&directWeather(withoutIncidentalSky(clause),name);
   if(sky){
    fact.weather=sky;
    const degrees=clause.trim().slice(name.length).match(/^(?:的)?(?:天气[：:]?)?[\u4e00-\u9fff]{1,4}\s*([+-]?\d{1,2}(?:\.\d+)?)\s*(?:℃|°|度)/u);
    if(degrees && fact.temperature==null && +degrees[1]>=-80 && +degrees[1]<=60)fact.temperature=+degrees[1];
   }
   const evidence=strongObservation(clause,fact,!!sky);
   const isNowClause=now.includes(clause);
   if(noSky&&!evidence.weather&&fact.weather!=='雨停'&&(!isNowClause||!fixedStrength.weather))fact.weather=null;
   if(name){
    last=ensure(name);
    if(!marked){
     last.sourceRegion=regionMeta.sourceRegion||'';
     const climateRef=fact.climateReference||regionMeta.climateReference||'';
     if(climateRef)last.climateReference=climateRef;
    }
    const before=clause.slice(0,Math.max(0,clause.lastIndexOf(name))).trim();
    const mine=subject==='player',other=subject==='other';
    if(now.includes(clause))focus.push(last.id);
    else if(info.includes(clause)||/(?:地点|位置|所在地|所在地区|场景)\s*[:：｜|]\s*$/.test(before))metadata.push(last.id);
    else if(mine){playerScene=last.id;last.playerHere=true;}
    else if(other)elsewhere.add(last.id);
    else if(/(?:抵达|到达|来到|到了|回到|返回|搬到|飞到)了?$/.test(before))arrival=last.id;
    const control=!separateRoom&&localText?.control;if(control)controls.set(last.id,control);
    const provisional=mentioned.includes('region:scene')?states.get('region:scene'):null;
    if(provisional) {
     if(!fact.weather && provisional.weatherDate===date)fact.weather=provisional.weather;
     if(fact.temperature==null && provisional.temperatureDate===date)fact.temperature=provisional.temperature;
     const index=mentioned.indexOf('region:scene');if(index>=0)mentioned.splice(index,1);
    }
    mark(last.id);const applied={...fact,region:name};trackWeak(last.id,last,applied,clause,evidence,isNowClause?fixedStrength:null);setFact(last,applied,date);note(last.id,applied,evidence);continue;
   }
   const control=!separateRoom&&localText?.control;if(control)controls.set(last?.id||prior||'region:scene',control);
   if(fact.region || fact.place || fact.room) {
    if(!last && active.length>1)continue;
    const destination=last || (active.length===1?states.get(active[0]):null) || ensure('');
    const applied={...fact,region:''};trackWeak(destination.id,destination,applied,clause,evidence,isNowClause?fixedStrength:null);setFact(destination,applied,date);note(destination.id,applied,evidence);last=destination;mark(destination.id);continue;
   }
   if(fact.weather || fact.noRain || fact.temperature!=null || fact.indoorTemperature!=null) {
    if(!last && active.length>1)continue;
    const destination=last || (active.length===1?states.get(active[0]):null) || ensure('');
    const applied={...fact};trackWeak(destination.id,destination,applied,clause,evidence,isNowClause?fixedStrength:null);setFact(destination,applied,date);note(destination.id,applied,evidence);last=destination;mark(destination.id);
   }
  }
  const anchor=focus.at(-1)||metadata.at(-1)||playerScene||arrival;
  const local=mentioned.filter(id=>!elsewhere.has(id));
  if(mentioned.length){
   const keep=prior&&prior!=='region:scene'&&(local.includes(prior)||(!local.length&&elsewhere.size));
   active=[anchor||(keep?prior:local[0])||mentioned[0]];
  }
  // Only an explicit, non-negated mention of heating or cooling in this scene
  // shapes the derived room temperature; nothing is inferred from the season.
  if(!smartOnly&&options.weatherAuto!==false && active.length===1 && states.has(active[0])) {
   const control=controls.get(active[0])||(mentioned.length<2&&!elsewhere.size&&!sharedCity?climateControlOf(clauses):null);
   if(control)states.get(active[0]).climateControl={kind:control,date};
  }
  if(!smartOnly&&options.weatherAuto!==false && memoryText) {
   const lines=memoryText.split(/\r?\n/),locationLine=lines.find(line=>/^场景位置\s*[：:]/.test(line)) || lines.find(line=>/^玩家位置\s*[：:]/.test(line));
   const locationFact=locationLine?factOf(locationLine):null,region=outdoorRegion(locationFact?.region||'');
   const bodyIds=[...seen.keys()].filter(id=>seen.get(id)?.has('region'));
   const conflicting=!!region && bodyIds.length>0 && !bodyIds.includes(weatherRegionId(region));
   if(!conflicting && active.length<=1) {
    const dest=region?ensure(region):(active.length===1?states.get(active[0]):ensure(''));
    if(dest) {
     const seenFields=seen.get(dest.id)||new Set(),additions={};
     if(locationFact)for(const k of ['region','place','room'])if(!seenFields.has(k) && locationFact[k])additions[k]=locationFact[k];
     for(const line of lines)if(/^(?:天气|气温|室外温度|室内温度)\s*[：:]/.test(line)) {
      const fact=factOf(line);for(const k of ['weather','temperature','indoorTemperature'])if(!seenFields.has(k) && fact[k]!==null && fact[k]!==undefined && fact[k]!=='')additions[k]=fact[k];
     }
     setFact(dest,additions,date);if(region&&!bodyIds.length)active=[dest.id];else if(!active.length&&hasFact(dest))active=[dest.id];
    }
   }
  }
  for(const snapshot of snapshots) {
   const answer=Array.isArray(snapshot.weatherRegions)?snapshot.weatherRegions:
       !Object.hasOwn(snapshot,'weatherRegions') && Array.isArray(snapshot.weatherPeople)?snapshot.weatherPeople:null;
   const list=answer||[];
   const rawList=list.filter(item=>item&&typeof item==='object');
   const matchesScene=rawList.length>0&&rawList.some(item=>{
    if(!item.region)return true;
    if(active.length!==1)return false;
    return weatherRegionId(resolveRegion(item.region,states.get(active[0])?.region||'').region)===active[0];
   });
   if(matchesScene)for(const [id,fields] of weakLocal){
    if(!active.includes(id))continue;
    const p=states.get(id);if(!p)continue;
    for(const key of ['temperature','indoorTemperature']){
     const weak=fields[key];if(!weak)continue;
     const dateKey=key==='temperature'?'temperatureDate':'indoorDate';
     if(rawList.some(item=>Object.hasOwn(item,key)&&item[key]===null)&&p[key]===weak.value&&p[dateKey]===weak.date){p[key]=null;p[dateKey]=null;}
    }
   }
   // Old snapshots may contain both locations in either order. Never mix the
   // other city's readings into a local scene, even if it was returned first.
   const choices=list.filter(item=>item&&typeof item==='object').map(item=>{
    const currentRegion=states.get(active[0])?.region||'';
    const rawLocation=splitAutoLocation(item.region),resolved=resolveRegion(item.region,currentRegion,rawLocation);
    const region=outdoorRegion(resolved.region);
    const location={region,place:resolved.place||rawLocation.place||'',sourceRegion:resolved.sourceRegion||'',climateReference:resolved.climateReference||''};
    return {item:{...item,weather:smartWeatherFact(item.weather)},location,region,id:weatherRegionId(region)};
   }).filter(choice=>hasFact(choice.item));
   const fixed=active[0]&&active[0]!=='region:scene'&&(anchor||mentioned.length||memoryText);
   const match=choices.find(x=>x.id===active[0]&&x.region);
   let pick=match||(!fixed?choices[0]:choices.length===1&&!choices[0].region&&mentioned.length<=1&&!elsewhere.size?choices[0]:null);
   // 老记录未经过新结果的地区核验。未知地区但已读到本轮本地事实时，
   // 不能凭一条旧记录把它搬到原文没有出现过的城市。
   const sceneFacts=active[0]==='region:scene'&&(strong.get('region:scene')?.size||weakLocal.size||
    (!msg.is_user&&precedingPlayerFacts?.date===date&&precedingPlayerFacts.fields.get('region:scene')?.size));
   if(pick?.region&&sceneFacts){
    const recentClauses=[...clauses,...(!msg.is_user&&messages[i-1]?.is_user?tools.currentClauses(messages[i-1].mes):[])];
    if(!recentClauses.some(line=>line.includes(pick.region)))pick=choices.find(x=>!x.region)||null;
   }
   if(!pick)continue;
   const {item,region,location}=pick;
   const dest=(!region&&states.get(active[0]))||ensure(region);
   // With no earlier location at all the screen already showed the unnamed
   // scene's simulated reading; completing its city must not redraw that day.
   const provisional=active[0]==='region:scene'?states.get('region:scene'):(!active.length&&region?newRegion(''):null);
   const nextPlace=location.place||item.place,nextRoom=item.room||'';
   let fillAnchor=null;
   if(region&&provisional&&!provisional.region&&dest!==provisional){
    // Only a city completed for the very same scene keeps the day's existing
    // simulated sky/outdoor/indoor readings. A venue change or a known-city
    // transfer is a real move and uses the new climate immediately.
    const sameScene=(!nextPlace||!provisional.place||nextPlace===provisional.place)
     &&(!nextRoom||!provisional.room||nextRoom===provisional.room);
    if(sameScene){
     fillAnchor={id:provisional.id,region:provisional.region||'',place:provisional.place||'',room:provisional.room||'',date:date||storyDate||null,
      weather:provisional.weather,weatherDate:provisional.weatherDate,noRainDate:provisional.noRainDate,
      temperature:provisional.temperature,temperatureDate:provisional.temperatureDate,
      indoorTemperature:provisional.indoorTemperature,indoorDate:provisional.indoorDate,
      climateControl:provisional.climateControl,climateHint:provisional.climateHint,
      hasScene:provisional.hasScene,sceneRevision:provisional.sceneRevision};
     Object.assign(dest,cloneState(provisional),{id:dest.id,region:dest.region,fillAnchor});
    }
   }
   const keepLocalPlace=dest.place&&nextPlace&&dest.place!==nextPlace&&dest.place.endsWith(nextPlace);
   const supplement={...item,region:dest.region,...(keepLocalPlace?{place:dest.place}:{place:nextPlace||dest.place||''})};
   if(fillAnchor&&!nextPlace&&fillAnchor.place)supplement.place=fillAnchor.place;
   if(fillAnchor&&!nextRoom&&fillAnchor.room)supplement.room=fillAnchor.room;
   const fromScene=sceneFacts&&region?states.get('region:scene'):null;
   const local=strong.get(fromScene?'region:scene':dest.id)||new Map();
   const previous=!msg.is_user&&precedingPlayerFacts?.date===date?precedingPlayerFacts.fields.get(fromScene?'region:scene':dest.id):null;
   const here=seen.get(fromScene?'region:scene':dest.id)||new Set();
   for(const key of ['weather','temperature','indoorTemperature']){
    const source=fromScene||dest;
    if((local.has(key)&&local.get(key)===source[key])||(previous?.has(key)&&previous.get(key)===source[key]&&!here.has(key))){
     delete supplement[key];
     if(fromScene){
      if(key==='weather'&&source.noRainDate===date)setFact(dest,{noRain:true},date);
      else setFact(dest,{[key]:source[key]},date);
     }
    }
   }
   if(sharedCity){delete supplement.indoorTemperature;delete supplement.place;delete supplement.room;}
   // 旧回包也只能补空。显式状态栏不能被模型的另一组数值、场所或空判断抹掉。
   if(fixedNow){
    if(fixedNow.noRain||(fixedStrength.weather&&fixedNow.weather))delete supplement.weather;
    if(fixedStrength.temperature&&fixedNow.temperature!=null)delete supplement.temperature;
    if(fixedStrength.indoorTemperature&&fixedNow.indoorTemperature!=null){delete supplement.indoorTemperature;delete supplement.place;delete supplement.room;}
   }
   setFact(dest,supplement,date);
   if(region&&dest.region===region){
    dest.sourceRegion=location.sourceRegion||'';
    if(location.climateReference)dest.climateReference=location.climateReference;
   }
   if(fillAnchor)dest.fillAnchor=fillAnchor;
   active=[dest.id];
  }
  precedingPlayerFacts=msg.is_user?{date,fields:strong}:null;
  if(directions&&validDate(date)){
   const source=active[0]&&active[0]!=='region:scene'?active[0]:initialId;
   for(const plan of directions.plans)plans.set(addDays(date,plan.offset),{source,weather:plan.weather});
  }
 }
 // Previously saved person calibration is read only when it names a region.
 const legacyByRegion=new Map();
 for(const item of Object.values(manual||{})) {
  const name=outdoorRegion(item?.location?.region||'');if(!name)continue;
  const id=weatherRegionId(name),current=legacyByRegion.get(id);
  if(!legacyByRegion.has(id))legacyByRegion.set(id,item);
  else if(JSON.stringify(current)!==JSON.stringify(item))legacyByRegion.set(id,null);
  ensure(name);
 }
 const legacyIds=[...legacyByRegion].filter(([,value])=>value).map(([id])=>id);
 // A stored correction is not evidence that its city is still in the scene.
 if(!active.length && legacyByRegion.size===1 && legacyIds.length===1 && !regionCurrent && !Object.keys(regionManual).length)active=legacyIds;
 applyInitialResidence();save();
 const historyDays=[...history.keys()].sort();
 function historical(target) {
  if(!validDate(target))return null;
  let low=0,high=historyDays.length-1,best=-1;
  while(low<=high){const mid=(low+high)>>1;if(historyDays[mid]<=target){best=mid;low=mid+1;}else high=mid-1;}
  return best<0?null:history.get(historyDays[best]);
 }
 function forDate(target,current=false) {
  if(options.enabled===false || options.weatherEnabled===false)return {date:target,time:null,regions:[]};
  const currentView=current || (validDate(storyDate)&&target===storyDate),past=validDate(target)&&validDate(date)&&target<date;
  const snapshot=(!currentView || past)?historical(target):null;
  let ids=snapshot?.ids || active, map=snapshot?.states || states;
  const selectedTime=currentView&&!past?(storyTime||time):(snapshot?.time||null);
  const bindings=effectiveBindings(regionCurrent,target);
  if(!ids.length) {const savedIds=Object.keys(regionManual),mapped=[...bindings.values()];ids=mapped.length===1?[mapped[0].id]:savedIds.length===1?savedIds:['region:scene'];}
  ids=ids.map(id=>{
   const binding=bindings.get(id);
   if(binding || id!=='region:scene' || !bindings.size)return binding?.id || id;
   // A location correction may have been saved against the former venue-as-region ID.
   const place=map.get(id)?.place;if(!place)return id;
   const source=weatherRegionId(place.split(/[·>＞]/,1)[0]),prior=bindings.get(source);
   return prior && prior.id!==source ? prior.id : id;
  });
  ids=[...new Set(ids)];
  const regions=ids.map((id,index)=>{
   const primaryManual=regionManual[id]||legacyByRegion.get(id)||{};
   const original=map.get(id) || newRegion(primaryManual.location?.region||'');
   // 仅用于找旧地区 ID 上保存的手动/逐日校正；不迁移旧数据，也不影响其他地区。
   const sourceId=original.sourceRegion?weatherRegionId(original.sourceRegion):'';
   const sourceManual=sourceId&&sourceId!==id?(regionManual[sourceId]||legacyByRegion.get(sourceId)||null):null;
   const saved=effectiveManualMerged(primaryManual,sourceManual,target);
   const primaryDay=regionDays?.[target]?.[id]||{};
   const sourceDay=sourceId&&sourceId!==id?(regionDays?.[target]?.[sourceId]||{}):{};
   const day={...sourceDay,...primaryDay},lockApplies=lock=>lock&&(!validDate(lock.startDate)||!validDate(target)||target>=lock.startDate);
   const location=lockApplies(saved.location)?saved.location:{},region=safeName(location.region ?? original.region),place=safeName(location.place ?? original.place),room=safeName(location.room ?? original.room);
   const observed=currentView && (!validDate(date) || (options.weatherManualDate && target>=date)) ? date : target;
   const plan=plans.get(target);
   const scheduled=plan && (plan.source===id||bindings.get(plan.source)?.id===id) && original.noRainDate!==target ? plan.weather : null;
   const weather=day.weather ?? (lockApplies(saved.weather)?saved.weather.value:null) ?? (original.weatherDate===observed?original.weather:null) ?? scheduled;
   const manualTemperature=day.temperature ?? (lockApplies(saved.temperature)?saved.temperature.value:null);
   const temperature=manualTemperature ?? (original.temperatureDate===observed?original.temperature:null);
   const climate=saved.climate && typeof saved.climate==='object' && lockApplies(saved.climate)?saved.climate:null;
   // When automatic weather is on, an unknown or hidden venue still uses the
   // default temperate simulation for a known story day; never invent a name.
   const provinceReference=(original.region===region||!original.region)?original.climateReference||'':'' ;
   const climateReference=geography.references.get(region)??geography.references.get(region.replace(/[市县]$/,''))??(provinceReference||null);
   const fillAnchor=original.fillAnchor&&original.fillAnchor.date===target&&original.fillAnchor.region===''&&!hasClimatePlace(region)&&!provinceReference?original.fillAnchor:null;
   const fallbackClimate=fillAnchor?(fillAnchor.climateHint||null):(world.get(regionKey(region))||original.climateHint||geography.climates.get(region)||null);
   const simulated=simulateWeather({date:target,time:selectedTime,location:fillAnchor?{region:'',place:fillAnchor.place,room:fillAnchor.room}:{region,climateReference},seed,weather,temperature,climate,fallbackClimate,
    estimate:options.weatherAuto!==false && (!!(region||place||room||original.hasScene) || validDate(target)),observedRange:options.weatherAuto!==false && manualTemperature==null});
   if(!weather && original.noRainDate!==null && original.noRainDate===observed && /雨|rain|storm/i.test(simulated.weather||'')){simulated.weather='阴';simulated.simulated.weather=false;}
   // weatherRegion 是已退役的显示开关；地区始终留在引擎供面板、日历与校正使用，角色提示不再自带地名。
   const hasRegion=true,visibleRegion=region,visiblePlace=options.weatherPlace===false?'':place,visibleRoom=options.weatherPlace===false?'':room;
   const hideRegion=value=>hasRegion||!region?value:String(value||'').split(region).join('');
   const hiddenName='当前场景';
   const indoorLock=saved.indoorTemperature?.scene===JSON.stringify([id,region,place,room]) && (!validDate(saved.indoorTemperature.startDate) || saved.indoorTemperature.startDate===target) && Number.isFinite(saved.indoorTemperature.value);
   const explicitIndoor=original.indoorDate===observed && Number.isFinite(original.indoorTemperature)?original.indoorTemperature:null;
   // Same-day manual lock > explicit room reading > a stable value from the outdoor reading (automatic only).
   const control=original.climateControl && original.climateControl.date===observed ? original.climateControl.kind : null;
   const autoIndoor=!indoorLock && explicitIndoor===null && options.weatherAuto!==false && Number.isFinite(simulated.temperature)
    ? deriveIndoorTemperature(simulated.temperature,control,`${seed}|${fillAnchor?fillAnchor.id:id}|${target}|${fillAnchor?fillAnchor.place:place}|${fillAnchor?fillAnchor.room:room}`) : null;
   const indoor=options.weatherIndoor===false?null:indoorLock?saved.indoorTemperature.value:explicitIndoor ?? autoIndoor;
   const sky=options.weatherCondition===false?null:simulated.weather,temp=options.weatherTemperature===false?null:simulated.temperature;
   return {id,name:visibleRegion||hiddenName,region:visibleRegion,place:hideRegion(visiblePlace),room:hideRegion(visibleRoom),weather:sky,temperature:temp,
    temperatureMin:options.weatherTemperature===false?null:simulated.temperatureMin,temperatureMax:options.weatherTemperature===false?null:simulated.temperatureMax,
    indoorTemperature:indoor,hasFacts:!!(visibleRegion||visiblePlace||visibleRoom||sky||Number.isFinite(temp)||Number.isFinite(indoor)),
    hasHiddenPlace:options.weatherPlace===false&&!!(place||room),simulated:{...simulated.simulated,indoorTemperature:indoor!==null&&!indoorLock&&explicitIndoor===null},climate,dayOverride:!!regionDays?.[target]?.[id],
    locks:{location:!!lockApplies(saved.location),weather:!!lockApplies(saved.weather),temperature:!!lockApplies(saved.temperature),indoorTemperature:!!saved.indoorTemperature && (!validDate(saved.indoorTemperature.startDate)||saved.indoorTemperature.startDate===target)}};
  });
  return {date:target,time:selectedTime,regions};
 }
 function hasRegion(id) {return id==='region:scene'||states.has(id)||Object.hasOwn(regionManual,id)||!!Object.values(regionDays).find(days=>days && Object.hasOwn(days,id));}
 function regionInfo(id) {const saved=effectiveManual(regionManual[id]||{},storyDate);return {...(states.get(id)||newRegion(saved.location?.region||'')),...(saved.location||{})};}
 function sceneKey(id) {const saved=effectiveManual(regionManual[id]||{},storyDate),r=states.get(id) || newRegion(saved.location?.region||'');const location=saved.location||{};return JSON.stringify([id,location.region??r.region,location.place??r.place,location.room??r.room]);}
 return {current:forDate(storyDate||date,true),forDate,hasRegion,sceneKey,regionInfo};
}
