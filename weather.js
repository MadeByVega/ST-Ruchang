// Story weather only. All variation comes from the supplied seed and story date.
const DAY = 86400000;
const TAU = Math.PI * 2;
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// id, latitude, January mean, July mean, wetness, wet season peak (day of year), aliases.
const places = [
    ['seoul', 37.6, -2, 25, .48, 205, '首尔|汉城|Seoul'],
    ['beijing', 39.9, -3, 27, .34, 205, '北京|北京市|Beijing|Peking'],
    ['shanghai', 31.2, 5, 28, .53, 175, '上海|上海市|Shanghai'],
    ['tokyo', 35.7, 5, 26, .51, 250, '东京|東京|东京都|東京都|日本东京|日本東京|Tokyo'],
    ['london', 51.5, 5, 19, .59, 345, '伦敦|倫敦|London'],
    ['bangkok', 13.8, 27, 29, .65, 255, '曼谷|Bangkok'],
    ['guangzhou', 23.1, 14, 29, .56, 165, '广州|廣州|广州市|廣州市|广州府|廣州府|Guangzhou|Canton'],
    ['shenzhen', 22.5, 15, 29, .59, 175, '深圳|深圳市|Shenzhen'],
    ['hongkong', 22.3, 16, 29, .58, 185, '香港|香港特别行政区|香港特別行政區|香港岛|香港島|港岛|港島|九龙|九龍|新界|铜锣湾|銅鑼灣|尖沙咀|尖沙嘴|Hong Kong|Hongkong'],
    ['taipei', 25, 16, 30, .62, 210, '台北|臺北|台北市|臺北市|Taipei'],
    ['chengdu', 30.7, 6, 26, .56, 210, '成都|成都市|成都府|Chengdu'],
    ['chongqing', 29.6, 8, 29, .56, 185, '重庆|重慶|重庆市|重慶市|Chongqing'],
    ['hangzhou', 30.3, 5, 29, .55, 175, '杭州|杭州市|杭州府|临安府|臨安府|Hangzhou'],
    ['nanjing', 32.1, 3, 28, .49, 185, '南京|南京市|江宁府|江寧府|建康府|金陵|Nanjing'],
    ['wuhan', 30.6, 4, 29, .50, 180, '武汉|武漢|武汉市|武漢市|Wuhan'],
    ['xian', 34.3, 0, 27, .38, 245, '西安|西安市|西安府|京兆府|长安|長安|Xi’an|Xi\'an|Xian'],
    ['harbin', 45.8, -18, 23, .36, 205, '哈尔滨|哈爾濱|哈尔滨市|哈爾濱市|Harbin'],
    ['shenyang', 41.8, -11, 24, .39, 205, '沈阳|瀋陽|沈阳市|瀋陽市|Shenyang'],
    ['kunming', 25, 9, 20, .49, 205, '昆明|昆明市|Kunming'],
    ['lhasa', 29.7, -1, 16, .31, 205, '拉萨|拉薩|拉萨市|拉薩市|Lhasa'],
    ['sapporo', 43.1, -3, 22, .48, 245, '札幌|Sapporo'],
    ['osaka', 34.7, 6, 28, .50, 180, '大阪|Osaka'],
    ['singapore', 1.3, 27, 28, .75, 340, '新加坡|Singapore'],
    ['hanoi', 21, 17, 30, .58, 220, '河内|河內|Hanoi'],
    ['mumbai', 19.1, 24, 28, .57, 190, '孟买|孟買|Mumbai'],
    ['delhi', 28.6, 14, 33, .37, 220, '新德里|德里|New Delhi|Delhi'],
    ['dubai', 25.2, 19, 36, .12, 35, '迪拜|Dubai'],
    ['paris', 48.9, 5, 20, .53, 330, '巴黎|Paris'],
    ['berlin', 52.5, 1, 19, .48, 220, '柏林|Berlin'],
    ['moscow', 55.8, -7, 19, .49, 225, '莫斯科|Moscow'],
    ['rome', 41.9, 8, 25, .40, 310, '罗马|羅馬|Rome'],
    ['newyork', 40.7, 0, 26, .52, 200, '纽约|紐約|New York|NYC'],
    ['losangeles', 34, 14, 23, .24, 35, '洛杉矶|洛杉磯|Los Angeles'],
    ['sanfrancisco', 37.8, 11, 17, .36, 30, '旧金山|舊金山|San Francisco'],
    ['vancouver', 49.3, 4, 19, .60, 340, '温哥华|溫哥華|Vancouver'],
    ['toronto', 43.7, -4, 23, .48, 225, '多伦多|多倫多|Toronto'],
    ['sydney', -33.9, 23, 13, .52, 75, '悉尼|雪梨|Sydney'],
    ['melbourne', -37.8, 20, 9, .48, 220, '墨尔本|墨爾本|Melbourne'],
    ['auckland', -36.9, 20, 12, .55, 190, '奥克兰|奧克蘭|Auckland'],
    ['capetown', -33.9, 21, 13, .39, 200, '开普敦|開普敦|Cape Town'],
    ['buenosaires', -34.6, 25, 12, .49, 65, '布宜诺斯艾利斯|Buenos Aires'],
    ['saopaulo', -23.6, 23, 17, .60, 30, '圣保罗|聖保羅|São Paulo|Sao Paulo'],
    // Broad regions for stories without a named modern city.
    ['jiangnan', 30, 5, 28, .54, 175, '江南|长江下游|長江下游'],
    ['northeast-cn', 44, -15, 23, .37, 205, '中国东北|东北地区|東北地區|关外|關外|满洲|滿洲'],
    ['south-cn', 23, 15, 29, .57, 175, '华南|華南|岭南|嶺南'],
    ['north-cn', 39, -3, 27, .35, 205, '华北|華北|塞北'],
    ['plateau', 31, -5, 13, .27, 205, '青藏高原|西藏|西藏自治区|西藏自治區|Tibet|雪域高原'],
    ['desert', 35, -2, 28, .13, 200, '戈壁|塔克拉玛干|沙漠|Gobi|Sahara|撒哈拉'],
    ['tropical', 5, 27, 28, .69, 195, '赤道雨林|热带雨林|熱帶雨林|equatorial rainforest'],
    ['arctic', 70, -24, 7, .32, 205, '北极圈|北極圈|Arctic Circle'],
    ['antarctic', -75, -15, -40, .20, 15, '南极|南極|Antarctica'],
    ['southern-temperate', -35, 23, 12, .49, 65, '南半球温带|南半球溫帶|southern temperate'],
    ['northern-temperate', 40, 1, 26, .45, 205, '北半球温带|北半球溫帶|northern temperate'],
];

// Borrow an existing seasonal model, not historical observations. Keep the
// outdoor seed separate for different cities that share the same model.
const borrowedPlaces = [
    ['central-cn', 'xian', '河南|河南省|中原'],
    ['kaifeng', 'xian', '开封|開封|开封市|開封市|开封府|開封府|东京开封府|東京開封府|汴京|汴梁|汴州|Kaifeng'],
    ['ruzhou', 'xian', '汝州|汝州市'],
    ['huaiyang', 'xian', '陈州|陳州|淮阳|淮陽|淮阳区|淮陽區'],
    ['luoyang', 'xian', '洛阳|洛陽|洛阳市|洛陽市|河南府|西京河南府'],
    ['zhenjiang', 'nanjing', '润州|潤州|润州区|潤州區|镇江|鎮江|镇江市|鎮江市|镇江府|鎮江府'],
    ['yangzhou', 'nanjing', '扬州|揚州|扬州市|揚州市|扬州府|揚州府'],
    ['poyang', 'wuhan', '饶州|饒州|饶州府|饒州府|鄱阳|鄱陽|鄱阳县|鄱陽縣'],
    ['jiaxing', 'jiangnan', '嘉兴|嘉興|嘉兴市|嘉興市|嘉兴府|嘉興府'],
    ['ningbo', 'hangzhou', '明州|宁波|寧波|宁波市|寧波市|宁波府|寧波府'],
    ['jingzhou', 'wuhan', '江陵|江陵县|江陵縣|江陵府|荆州|荊州|荆州市|荊州市|荆州府|荊州府'],
    ['xuancheng', 'jiangnan', '宣州|宣州区|宣州區|宣城|宣城市|宁国府|寧國府'],
    ['suzhou', 'jiangnan', '苏州|蘇州|苏州市|蘇州市|苏州府|蘇州府|平江府|姑苏|姑蘇'],
    ['tianjin', 'beijing', '天津|天津市|Tianjin'],
    ['changsha', 'wuhan', '长沙|長沙|长沙市|長沙市|Changsha'],
    ['qingdao', 'beijing', '青岛|青島|青岛市|青島市|Qingdao'],
    ['xiamen', 'guangzhou', '厦门|廈門|厦门市|廈門市|Xiamen'],
    ['macau', 'hongkong', '澳门|澳門|澳门特别行政区|澳門特別行政區|Macau|Macao'],
    ['kyoto', 'osaka', '京都|Kyoto'],
    // 常见城市与省市沿用已有气候模型，不另做区县大表。
    ['shijiazhuang', 'beijing', '石家庄|石家莊|石家庄市|石家莊市|Shijiazhuang'],
    ['taiyuan', 'beijing', '太原|太原市|Taiyuan'],
    ['hohhot', 'beijing', '呼和浩特|呼和浩特市|Hohhot'],
    ['changchun', 'harbin', '长春|長春|长春市|長春市|Changchun'],
    ['jinan', 'beijing', '济南|濟南|济南市|濟南市|Jinan'],
    ['zhengzhou', 'xian', '郑州|鄭州|郑州市|鄭州市|Zhengzhou'],
    ['hefei', 'nanjing', '合肥|合肥市|Hefei'],
    ['nanchang', 'wuhan', '南昌|南昌市|Nanchang'],
    ['fuzhou', 'guangzhou', '福州|福州市|Fuzhou'],
    ['nanning', 'guangzhou', '南宁|南寧|南宁市|南寧市|Nanning'],
    ['haikou', 'guangzhou', '海口|海口市|Haikou'],
    ['guiyang', 'kunming', '贵阳|貴陽|贵阳市|貴陽市|Guiyang'],
    ['lanzhou', 'xian', '兰州|蘭州|兰州市|蘭州市|Lanzhou'],
    ['xining', 'xian', '西宁|西寧|西宁市|西寧市|Xining'],
    ['yinchuan', 'xian', '银川|銀川|银川市|銀川市|Yinchuan'],
    ['urumqi', 'xian', '乌鲁木齐|烏魯木齊|乌鲁木齐市|烏魯木齊市|Urumqi'],
    ['dalian', 'shenyang', '大连|大連|大连市|大連市|Dalian'],
    ['wuxi', 'nanjing', '无锡|無錫|无锡市|無錫市|Wuxi'],
    ['wenzhou', 'hangzhou', '温州|溫州|温州市|溫州市|Wenzhou'],
    ['foshan', 'guangzhou', '佛山|佛山市|Foshan'],
    ['dongguan', 'guangzhou', '东莞|東莞|东莞市|東莞市|Dongguan'],
    ['zhuhai', 'guangzhou', '珠海|珠海市|Zhuhai'],
    ['yantai', 'beijing', '烟台|煙台|烟台市|煙台市|Yantai'],
    ['guilin', 'guangzhou', '桂林|桂林市|Guilin'],
    ['sanya', 'guangzhou', '三亚|三亞|三亚市|三亞市|Sanya'],
    ['kaohsiung', 'taipei', '高雄|高雄市|Kaohsiung'],
    // 省份用简称或全称皆可沿用到已有模型。
    ['hebei', 'beijing', '河北|河北省|Hebei'],
    ['shandong', 'beijing', '山东|山東|山东省|山東省|Shandong'],
    ['shanxi', 'beijing', '山西|山西省|Shanxi'],
    ['shaanxi', 'xian', '陕西|陝西|陕西省|陝西省|Shaanxi'],
    ['gansu', 'xian', '甘肃|甘肅|甘肃省|甘肅省|Gansu'],
    ['qinghai', 'plateau', '青海|青海省|Qinghai'],
    ['sichuan', 'chengdu', '四川|四川省|Sichuan'],
    ['yunnan', 'kunming', '云南|雲南|云南省|雲南省|Yunnan'],
    ['guizhou', 'chengdu', '贵州|貴州|贵州省|貴州省|Guizhou'],
    ['hunan', 'wuhan', '湖南|湖南省|Hunan'],
    ['hubei', 'wuhan', '湖北|湖北省|Hubei'],
    ['jiangxi', 'wuhan', '江西|江西省|Jiangxi'],
    ['jiangsu', 'nanjing', '江苏|江蘇|江苏省|江蘇省|Jiangsu'],
    ['zhejiang', 'hangzhou', '浙江|浙江省|Zhejiang'],
    ['anhui', 'nanjing', '安徽|安徽省|Anhui'],
    ['fujian', 'guangzhou', '福建|福建省|Fujian'],
    ['guangdong', 'guangzhou', '广东|廣東|广东省|廣東省|Guangdong'],
    ['hainan', 'guangzhou', '海南|海南省|Hainan'],
    ['taiwan', 'taipei', '台湾|臺灣|台湾省|臺灣省|Taiwan'],
    ['liaoning', 'shenyang', '辽宁|遼寧|辽宁省|遼寧省|Liaoning'],
    ['jilin', 'harbin', '吉林|吉林省|Jilin'],
    ['heilongjiang', 'harbin', '黑龙江|黑龍江|黑龙江省|黑龍江省|Heilongjiang'],
    ['neimenggu', 'beijing', '内蒙古|內蒙古|内蒙古自治区|內蒙古自治區|Inner Mongolia'],
    ['xinjiang', 'xian', '新疆|新疆维吾尔自治区|新疆維吾爾自治區|Xinjiang'],
    ['ningxia', 'xian', '宁夏|寧夏|宁夏回族自治区|寧夏回族自治區|Ningxia'],
    ['guangxi', 'guangzhou', '广西|廣西|广西壮族自治区|廣西壯族自治區|Guangxi'],
].map(([id, from, names]) => {
    const [, latitude, jan, jul, wet, peak] = places.find(p => p[0] === from);
    return [id, latitude, jan, jul, wet, peak, names];
});

const aliases = new Map([...places, ...borrowedPlaces].flatMap(p => p[6].split('|').map(name => [name.toLowerCase(), p])));
const placeName = value => typeof value === 'string' ? value.trim().normalize('NFKC').toLowerCase() : '';
const findPlace = name => aliases.get(placeName(name));
export const hasClimatePlace = name => !!findPlace(name);

function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15;
    h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
}

// Smooth interpolation gives weather systems several days of continuity.
function noise(seed, x, span, stream) {
    const at = x / span, n = Math.floor(at), t = at - n;
    const w = t * t * (3 - 2 * t);
    return hash(`${seed}|${stream}|${n}`) * (1 - w) + hash(`${seed}|${stream}|${n + 1}`) * w;
}

// Interpolated noise is monotone between knots. Its daily bounds therefore
// occur at the endpoints or at the (at most one) knot inside this day.
function dailyNoiseBounds(seed, day, span, stream) {
    const values = [noise(seed, day, span, stream), noise(seed, day + 1, span, stream)];
    const knot = Math.ceil(day / span) * span;
    if (knot > day && knot < day + 1) values.push(noise(seed, knot, span, stream));
    return [Math.min(...values), Math.max(...values)];
}

function dailyTemperatureBounds(key, day, yearStart, jan, jul) {
    const period = 365.2425;
    const start = day - yearStart + 1;
    const seasonal = doy => (jan + jul)/2 + (jul - jan)/2 * Math.cos(TAU * (doy - 202) / period);
    const means = [seasonal(start), seasonal(start + 1)];
    // Include a seasonal turning point if it falls within this day.
    const turn = 202 + Math.ceil((start - 202) / (period / 2)) * (period / 2);
    if (turn > start && turn < start + 1) means.push(seasonal(turn));
    const long = dailyNoiseBounds(key, day, 4, 'temp');
    const short = dailyNoiseBounds(key, day, 1.4, 'short-temp');
    // The daily cycle reaches its low at 03:00 and high at 15:00. Bound the
    // slowly changing background too, so the range is stable for the whole day.
    return [Math.min(...means) - 3.2 + (long[0]-.5)*7 + (short[0]-.5)*2,
        Math.max(...means) + 3.2 + (long[1]-.5)*7 + (short[1]-.5)*2];
}

function parseDay(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const ms = Date.parse(`${date}T00:00:00Z`);
    return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date ? ms / DAY : null;
}

function hourOf(time) {
    if (typeof time !== 'string') return null;
    const s = time.trim();
    const clock = s.match(/^(\d{1,2}):(\d{2})$/);
    if (clock && +clock[1] < 24 && +clock[2] < 60) return +clock[1] + +clock[2] / 60;
    const traditional = s.match(/^([子丑寅卯辰巳午未申酉戌亥])时(?:([初一二三四])刻|(半))?$/);
    if (traditional) {
        const index='子丑寅卯辰巳午未申酉戌亥'.indexOf(traditional[1]);
        const quarters=traditional[3]?4:traditional[2]&&traditional[2]!=='初'?'一二三四'.indexOf(traditional[2])+1:0;
        return (23+index*2+quarters/4)%24;
    }
    for (const [pattern, hour] of [
        [/凌晨|黎明|dawn/i, 5], [/清晨|早晨|早上|morning/i, 8], [/上午|forenoon/i, 10],
        [/中午|正午|noon/i, 12], [/下午|afternoon/i, 15], [/傍晚|黄昏|黃昏|dusk|sunset/i, 18],
        [/午夜|midnight/i, 0], [/晚上|夜晚|夜间|夜間|evening|night/i, 21],
    ]) if (pattern.test(s)) return hour;
    return null;
}

const labels = {clear:'晴', cloudy:'多云', overcast:'阴', rain:'雨', snow:'雪', storm:'雷雨', fog:'雾'};
const types = Object.keys(labels);
const WEATHER_WORDS=new Map([
 ['晴','晴'],['晴天','晴'],['晴朗','晴'],['sunny','晴'],['clear','晴'],['clear skies','晴'],
 ['多云','多云'],['cloudy','多云'],['阴','阴'],['阴天','阴'],['阴沉','阴'],['overcast','阴'],
 ['雨','雨'],['下雨','雨'],['雨天','雨'],['raining','雨'],['rain','雨'],['细雨','细雨'],['小雨','小雨'],['light rain','小雨'],
 ['中雨','中雨'],['大雨','大雨'],['heavy rain','大雨'],['暴雨','暴雨'],['阵雨','阵雨'],['showers','阵雨'],
 ['雷雨','雷雨'],['雷阵雨','雷阵雨'],['thunderstorm','雷雨'],['thunderstorms','雷雨'],['雨夹雪','雨夹雪'],['sleet','雨夹雪'],['雨停','雨停'],['雨后','雨后'],
 ['雪','雪'],['下雪','雪'],['雪天','雪'],['snow','雪'],['snowing','雪'],['小雪','小雪'],['中雪','中雪'],['大雪','大雪'],['暴雪','暴雪'],['暴风雪','暴风雪'],
 ['雾','雾'],['雾天','雾'],['起雾','雾'],['fog','雾'],['foggy','雾'],['大雾','大雾'],['沙尘暴','沙尘暴'],['风','风'],['大风','大风'],['冰雹','冰雹'],
 ['rainy','雨'],['drizzle','细雨'],['snowy','雪'],['mist','雾'],['partly cloudy','多云'],['windy','风'],['hail','冰雹'],['storm','风暴'],
]);
// 只读智能识别的天气字段，不扫描整句，也不处理玩家手填的天气。
const extraSky=/^(?:少云|薄云|晴间多云|多云间晴|霾|雾霾|薄雾|浓雾|轻雾|浮尘|扬沙|沙暴|雹|冻雨|毛毛雨|阵雪|雷暴|雷暴雨|特?大暴雨|大暴雪|[小中大]到[中大暴][雨雪]|微风|清风|强风|狂风|台风|飓风|龙卷风|风暴|霜冻|霜|暴风雨|风雪|大风沙|阴雨|阵风|东风|南风|西风|北风)$/;
function skyWord(word) {
    return WEATHER_WORDS.get(word.toLowerCase()) || (extraSky.test(word)?word:'');
}
// 同一处文字可能是物品、人名或比喻，不能只凭一个“雨”字给场景改天气。
// “小雪/小雨”也可能是人物名：只在天气结构或明确天气语境里保留，其余当人物/无关词移除。
const INCIDENTAL_SKY=/雨[伞衣鞋靴具棚披]|阴[影凉]|树阴|雪白|雪糕|雾气腾腾|(?:晴朗|阴沉)的?(?:笑容|微笑|脸色|面色|表情|嗓音|声音|性格|心情)/g;
const SKY_BOUNDARY='。！？；，,｜|、\n';
const SKY_BOUNDARY_SET=new Set([...SKY_BOUNDARY]);
const SKY_TIME_PREFIX=/(?:傍晚|黄昏|清晨|早晨|早上|上午|中午|午后|下午|凌晨|深夜|夜晚|夜里|夜间|今晚|今夜|今天|今日|明天|明日|后天|此时|此刻|现在|暮色中?|入夜)(?:有|是|下|飘|落|转为|转成|变成)?$/;
const SKY_WEATHER_PREFIX=/(?:(?:天气|天候|气候|气象)\s*[：:是为]?|(?:蒙蒙|濛濛|绵绵|细细|淅淅沥沥|鹅毛|漫天|倾盆|瓢泼)的?|(?:一|这|那|整)(?:场|阵)|(?:转|变)(?:为|成)?)$/;
const SKY_WEATHER_SUFFIX=/^(?:纷飞|纷纷|飘飘|飘落|飘洒|落在|飘在|洒在|打在|绵绵|蒙蒙|霏霏|淅淅沥沥|淅沥|交加|如注|倾盆|转(?:为|成)?(?:晴|阴|多云|暴雨|暴雪|小雨|中雨|大雨|小雪|中雪|大雪|雨|雪)|天(?=$|[，,。；;｜|\s])|下个不停)/;
// 停/住的字面词根只有落到天气句尾才算天气，避免“停了下来”“停了脚步”等人物动作。
const SKY_WEATHER_STOP_SUFFIX=/^(?:还没停|没停|未停|停了|渐停|不断|不止)(?:$|[又再])?$/;
const SKY_PERSON_BEFORE=/(?:我的|我|你|他|她|我们|你们|他们|她们)?(?:朋友|同学|同事|闺蜜|室友|邻居|姐姐|妹妹|哥哥|弟弟|先生|女士|小姐|老师|医生|护士|秘书|老板|经理|女儿|儿子|妈妈|爸爸|母亲|父亲|女友|男友|女朋友|男朋友|妻子|丈夫|老婆|老公|未婚妻|未婚夫|恋人|搭档|伙伴|队长|班长|学妹|学姐|学长|学弟|表妹|表姐|表哥|表弟|堂妹|堂姐|阿姨|叔叔|伯伯|爷爷|奶奶|外婆|外公)(?:是|叫|名叫|叫做?)?$/;
const SKY_PERSON_AFTER=/^\s*[，,]?\s*(?:她|他|它|她们|他们|我们|你们|我|你|的|也|还|正|已经|刚刚|会|要|便|就|小姐|先生|女士|同学|老师|说|道|笑|点头|摇头|转身|走来|走过|走进|站|坐|跑)/;
const SKY_VISIBLE_PREFIX=/(?:窗外|屋外|室外|户外|外面|外头|天空|天上|空中|远处)的?$/;
const SKY_WEATHER_HAVE=/(?:^|(?:天气|天候|气候|气象|窗外|屋外|室外|户外|外面|外头|天空|天上|空中|远处|夜里|夜间|夜晚|今晚|今夜|今天|今日|明天|明日|后天|傍晚|黄昏|清晨|早晨|早上|上午|中午|午后|下午|凌晨))\s*有$/;
const SKY_WEATHER_CONTINUATION=/^(?:暮色|夜色|天气|天候|气温|室外|室内|天空|窗外|零下|[+-]?\d{1,2}(?:\.\d+)?\s*(?:℃|°|摄氏度)|纷飞|纷纷|飘飘|绵绵|蒙蒙|淅淅沥沥)/;
const SKY_PLACE_NAMES=[...aliases.keys()].filter(name=>name.length>=2).sort((a,b)=>b.length-a.length);
function skyWeatherAfter(right){
    const raw=right.trim(),tail=right.trimStart();
    if(/^\s*[（(]?\s*(?:零下|[+-])?\d{1,2}(?:\.\d+)?\s*(?:℃|°\s*c|摄氏度)/i.test(right))return true;
    return SKY_WEATHER_SUFFIX.test(tail)||SKY_WEATHER_STOP_SUFFIX.test(raw);
}
function skyWeatherExplicit(left,right,fullBefore){
    if(SKY_WEATHER_PREFIX.test(left))return true;
    // “有”只接天气词尾或句末，不能把“今天有小雪陪我去看电影”当成降雪。
    if(SKY_WEATHER_HAVE.test(left)&&(!right.trim()||skyWeatherAfter(right)))return true;
    if(/[｜|·]\s*$/.test(fullBefore))return true;
    if(/(?:下|飘|落|降|洒|冒|迎)(?:着|了|起|起了|起了一?阵|起了一?场|一?阵|一?场)?$/.test(left)){
        const verb=left.match(/(?:下|飘|落|降|洒|冒|迎)(?:着|了|起|起了|起了一?阵|起了一?场|一?阵|一?场)?$/)[0];
        const head=left.slice(0,left.length-verb.length);
        if(!/^下/.test(verb)||!/(?:楼|地|底|眼|以|剩|留|写|记|台|桌|手|脚|伞|属|一|等)$/.test(head))return true;
    }
    if(skyWeatherAfter(right))return true;
    if(!right.trim()&&SKY_PLACE_NAMES.some(name=>left.endsWith(name)))return true;
    return false;
}
function ambiguousSkyIsWeather(word,source,offset,lastBoundary,nextBoundary){
    const start=offset+word.length;
    const right=source.slice(start,Math.min(nextBoundary,start+80));
    const fullStart=Math.max(lastBoundary+1,offset-120);
    const fullBefore=source.slice(fullStart,offset),left=fullBefore.trim();
    // 明确的人物称谓优先于“有/停了”等歧义字面词根。
    if(SKY_PERSON_BEFORE.test(left))return false;
    if(skyWeatherExplicit(left,right,fullBefore))return true;
    // 独立成句/独立字段的天气词；排除逗号后紧跟人物续写或前面是“我的同学，小雪”这类称谓。
    const standalone=(!left||lastBoundary>=0&&!fullBefore.trim())&&!right.trim();
    if(standalone){
        if(SKY_PERSON_AFTER.test(source.slice(start,start+16)))return false;
        if(/^[，,]/.test(source.slice(start))){
            const look=source.slice(start+1,Math.min(source.length,start+41));
            const stop=look.search(/[。！？!?；;\n]/);
            const following=(stop<0?look:look.slice(0,stop)).trim();
            if(following&&!SKY_WEATHER_CONTINUATION.test(following))return false;
        }
        if(lastBoundary>=0&&/[，,]/.test(source[lastBoundary])){
            const beforeClause=source.slice(Math.max(0,lastBoundary-40),lastBoundary).split(/[。！？；\n]/).at(-1).trim();
            if(SKY_PERSON_BEFORE.test(beforeClause))return false;
        }
        return true;
    }
    // “窗外小雨/秋雨望着窗外的小雨”这类景物短语，只有后面不再是人物动作时才算天气。
    if(SKY_VISIBLE_PREFIX.test(left)&&(!right.trim()||SKY_WEATHER_SUFFIX.test(right.trimStart())))return true;
    // 时段开头且后面没有人物动作时才当作天气（傍晚小雨、夜间有小雪）。
    if(SKY_TIME_PREFIX.test(left)){
        if(!right.trim())return !SKY_PERSON_AFTER.test(source.slice(start,start+16));
        if(SKY_WEATHER_SUFFIX.test(right.trimStart()))return true;
    }
    return false;
}
export function withoutIncidentalSky(text) {
    const source=String(text??'').replace(INCIDENTAL_SKY,' ');
    if(!/小雨|小雪/.test(source))return source;
    const boundaries=[];
    for(let i=0;i<source.length;i++)if(SKY_BOUNDARY_SET.has(source[i]))boundaries.push(i);
    const locate=(positions,value,findLast)=>{
        let lo=0,hi=positions.length;
        while(lo<hi){const mid=(lo+hi)>>1;if(findLast?positions[mid]<=value:positions[mid]<value)lo=mid+1;else hi=mid;}
        return findLast?(lo?positions[lo-1]:-1):(lo<positions.length?positions[lo]:source.length);
    };
    return source.replace(/小雨|小雪/g,(word,offset)=>{
        const lastBoundary=locate(boundaries,offset-1,true);
        const nextBoundary=locate(boundaries,offset+word.length,false);
        return ambiguousSkyIsWeather(word,source,offset,lastBoundary,nextBoundary)?word:' '.repeat(word.length);
    });
}
// 只屏蔽实际完整送去判断的本条或相邻玩家输入，不改前轮、手动校正和未来安排。
export function noSmartSkyHere(byIndex,index) {
    return byIndex.get(index)?.some(x=>x.weatherAbsent===1||x.weatherAbsent===2)
        || byIndex.get(index+1)?.some(x=>x.weatherAbsent===2);
}
export function smartWeatherFact(value) {
    if(typeof value!=='string'||!value)return null;
    const word=value.trim().slice(0,80)
        .replace(/^(?:凌晨|清晨|早晨|上午|中午|午后|下午|傍晚|黄昏|暮色中?|夜晚|深夜|夜间)[，、,·\s]*/,'')
        .replace(/^(?:蒙蒙|濛濛|倾盆|瓢泼|漫天|鹅毛|淅淅沥沥的?|飘着|有)(?=细雨|小雨|大雨|大雪|小雪|雾)/,'')
        .replace(/^(?:雪花纷飞|雾气弥漫)$/,s=>s[0])
        .replace(/(?:蒙蒙|濛濛|绵绵|霏霏|纷飞|纷纷|飘飘|飘落|飘洒|淅淅沥沥|瓢泼|倾盆|弥漫|笼罩|缭绕|轻拂|呼啸|如注|交加)$/,'');
    // 保留原文中的天气词，供智能结果核对出处；不把细雨推断为某个雨量等级。
    const parts=word.split('转');
    return parts.length<=2 && parts.every(skyWord)?word:null;
}
// 模型偶把气象修饰词拼在标准天气词前；只允许窄修饰前缀+原天气枚举，不扫描任意短语。
const WEATHER_MODIFIER_PREFIX=/^(?:倒春寒|寒潮|较强|强|弱|阵性|短时|局部|零星|持续|冻|冷|绵绵|蒙蒙)*/;
export function normalizeWeatherFact(value) {
    const exact=smartWeatherFact(value);if(exact)return exact;
    const raw=typeof value==='string'?value.trim():'';
    if(!raw||raw.length>24)return null;
    const rest=raw.replace(WEATHER_MODIFIER_PREFIX,'');
    if(!rest||rest===raw)return null;
    return smartWeatherFact(rest)||null;
}
/** Presentation-only integer degree rounding (half away from zero, never -0). */
export function displayTemperature(value) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;
    const rounded = Math.sign(value) * Math.floor(Math.abs(value) + 0.5);
    return rounded === 0 ? 0 : rounded;
}
export function weatherWord(value) {
    const word=smartWeatherFact(value);
    return word?word.split('转').map(skyWord).join('转'):'';
}

const presets = {
    temperate: [-3, 27, .45, 205], hot: [25, 34, .42, 205], cold: [-23, -3, .43, 205],
    wet: [18, 29, .78, 190], dry: [10, 36, .14, 205],
};
function weatherType(value) {
    if (typeof value !== 'string') return null;
    const s = value.trim().toLowerCase();
    if (s === '雨停' || s === '雨后') return null; // Stopped rain does not impose a rainy temperature range.
    if (s in labels) return s;
    if (/雷|thunder|storm/.test(s)) return 'storm';
    if (/雪|snow/.test(s)) return 'snow';
    if (/雨|rain|drizzle/.test(s)) return 'rain';
    if (/雾|霧|fog|mist/.test(s)) return 'fog';
    if (/多云|多雲|cloudy|partly cloudy/.test(s)) return 'cloudy';
    if (/阴|陰|overcast/.test(s)) return 'overcast';
    if (/晴|sunny|clear/.test(s)) return 'clear';
    return null;
}
function bounds(type) {
    if (type === 'snow') return [-90, 0];
    if (type === 'rain') return [0.1, 60];
    if (type === 'storm') return [5.1, 60];
    return [-90, 60];
}
function intersect(a, b) { return [Math.max(a[0], b[0]), Math.min(a[1], b[1])]; }
function possible(b) { return b[0] <= b[1]; }

// Temperature and weather are local to the city, not the person, room or specific venue.
// A manually selected climate also works for a fictional or unknown location.
// Only callers that distinguish an observed reading from a manual override opt in to its range.
export function simulateWeather({date=null, time=null, location=null, seed='', weather=null, temperature=null, climate=null, fallbackClimate=null, estimate=false, observedRange=false} = {}) {
    const explicitWeather = typeof weather === 'string' && weather.trim() ? weather : null;
    const explicitTemp = typeof temperature === 'number' && Number.isFinite(temperature) ? temperature : null;
    const result = {weather:explicitWeather, temperature:explicitTemp, temperatureMin:null, temperatureMax:null,
        simulated:{weather:false, temperature:false}};
    const day = parseDay(date);
    if (day === null) return result;
    // The region is already extracted. An exact place name is a legacy fallback, not a room match.
    const region = placeName(location?.region);
    const place = aliases.get(region) || findPlace(location?.place);
    const selectedKind = climate?.type || 'auto';
    const autoUnknown = selectedKind === 'auto' && !place;
    const fallback = autoUnknown && region && Object.hasOwn(presets, fallbackClimate) ? fallbackClimate : null;
    const reference = autoUnknown && region && !fallback ? findPlace(location?.climateReference) : null;
    const source = place || reference;
    const kind = fallback || (autoUnknown && !reference && estimate ? 'temperate' : selectedKind);
    const preset = Object.hasOwn(presets, kind) ? presets[kind] : null;
    const custom = kind === 'custom' && Number.isFinite(climate?.min) && Number.isFinite(climate?.max)
        && climate.min >= -90 && climate.max <= 60 && climate.min <= climate.max;
    if (!source && !preset && !custom) return result;
    if (kind !== 'auto' && !preset && !custom) return result;

    const profile = preset || (source && [source[2], source[3], source[4], source[5]]);
    const min = custom ? climate.min : -90, max = custom ? climate.max : 60;
    // Custom limits describe the full outdoor temperature range, including the daily cycle.
    const southern = Boolean(source && source[1] < 0);
    const jan = custom ? min + (max-min)*(southern ? .88 : .12) : preset && southern ? profile[1] : profile[0];
    const jul = custom ? min + (max-min)*(southern ? .12 : .88) : preset && southern ? profile[0] : profile[1];
    const wet = custom ? .48 : profile[2];
    const peak = custom ? (southern ? 23 : 205) : preset && southern ? 23 : profile[3];
    // Neither a move between venues nor a borrowed model changes the region's seed.
    const cityKey = place?.[0] || String(location?.region || 'fictional').trim().toLowerCase();
    const key = `${String(seed)}|${cityKey}|${kind}`;
    const hour = hourOf(time);
    const x = day + (hour === null ? .5 : hour / 24);
    const year = new Date(day * DAY).getUTCFullYear();
    const yearStart = Date.parse(`${String(year).padStart(4,'0')}-01-01T00:00:00Z`) / DAY;
    const doy = x - yearStart + 1;
    const seasonal = Math.cos(TAU * (doy - 202) / 365.2425);
    const mean = (jan + jul)/2 + (jul - jan)/2 * seasonal;
    const diurnal = hour === null ? 0 : 3.2 * Math.cos(TAU * (hour - 15) / 24);
    const variation = (noise(key, x, 4, 'temp')-.5)*7 + (noise(key, x, 1.4, 'short-temp')-.5)*2;
    let temp = explicitTemp ?? clamp(mean + diurnal + variation, min, max);
    const explicitType = weatherType(explicitWeather);
    const allowed = custom && Array.isArray(climate.weatherTypes) && climate.weatherTypes.length
        ? types.filter(t => climate.weatherTypes.includes(t)) : types;
    const explicitBounds = explicitType && intersect([min,max], bounds(explicitType));
    if (explicitTemp === null && explicitBounds && !possible(explicitBounds)) return result;
    const feasible = !explicitWeather && allowed.length
        ? allowed.map(t => intersect([min,max], bounds(t))).filter(possible) : [];
    const constrain = value => {
        if (explicitBounds) return clamp(value, ...explicitBounds);
        // Keep custom weather choices feasible even at the edges of the range.
        if (feasible.length && !feasible.some(b => value >= b[0] && value <= b[1])) {
            return feasible.map(b => clamp(value, ...b)).sort((a,b) => Math.abs(a-value)-Math.abs(b-value))[0];
        }
        return value;
    };
    const rounded = value => clamp(Math.round(value * 10) / 10, min, max);
    const setObservedRange = type => {
        if (!observedRange || explicitTemp === null) return;
        const [limitLow, limitHigh] = intersect([min,max], bounds(type));
        if (limitLow >= limitHigh || explicitTemp < limitLow || explicitTemp > limitHigh) return;
        const [low, high] = dailyTemperatureBounds(key, day, yearStart, jan, jul);
        // Move the day's range just enough to cover the reading without widening it.
        const width = Math.min(high - low, limitHigh - limitLow);
        const start = clamp(low + (explicitTemp - clamp(explicitTemp, low, high)), limitLow, limitHigh - width);
        const rangeLow = Math.min(explicitTemp, clamp(rounded(start), limitLow, limitHigh));
        const rangeHigh = Math.max(explicitTemp, clamp(rounded(start + width), limitLow, limitHigh));
        if (rangeLow < rangeHigh) {
            result.temperatureMin = rangeLow;
            result.temperatureMax = rangeHigh;
        }
    };
    if (explicitTemp === null) {
        temp = rounded(constrain(temp));
        result.temperature = temp;
        const [low, high] = dailyTemperatureBounds(key, day, yearStart, jan, jul);
        result.temperatureMin = rounded(constrain(low));
        result.temperatureMax = rounded(constrain(high));
        result.simulated.temperature = true;
    }
    if (explicitWeather) {
        setObservedRange(explicitType);
        return result;
    }

    // Sample the weather system once per story day. Only the thermometer follows
    // the clock. Use the same daily range for rain/snow decisions at every hour.
    const dailyX = day + .5;
    const dailyTemp = explicitTemp ?? rounded(constrain((result.temperatureMin + result.temperatureMax) / 2));
    const compatible = allowed.filter(t => { const b = bounds(t); return dailyTemp >= b[0] && dailyTemp <= b[1]; });
    if (!compatible.length) return result;
    const wetSeason = clamp(wet + .15 * Math.cos(TAU * (dailyX - yearStart + 1 - peak) / 365.2425), .05, .92);
    const cloud = .68 * noise(key, dailyX, 3.8, 'cloud') + .32 * noise(key, dailyX, 1.3, 'cloud-short');
    const damp = cloud + (wetSeason - .5) * .48;
    let chosen = damp < .40 ? 'clear' : damp < .59 ? 'cloudy' : damp < .69 ? 'overcast' : dailyTemp <= 0 ? 'snow' : 'rain';
    if (damp >= .75 && dailyTemp > 5 && noise(key, dailyX, 2.1, 'storm') > .63) chosen = 'storm';
    if (damp >= .57 && damp < .69 && noise(key, dailyX, 2.5, 'fog') > .62) chosen = 'fog';
    if (!compatible.includes(chosen)) {
        // Select the closest available condition in increasing cloud/precipitation order.
        const order = ['clear','cloudy','overcast','fog','rain','snow','storm'];
        chosen = [...compatible].sort((a,b) => Math.abs(order.indexOf(a)-order.indexOf(chosen)) - Math.abs(order.indexOf(b)-order.indexOf(chosen)))[0];
    }
    if (explicitTemp === null) {
        const limits = bounds(chosen);
        for (const field of ['temperature','temperatureMin','temperatureMax']) {
            result[field] = clamp(result[field], ...limits);
        }
    } else {
        setObservedRange(chosen);
    }
    result.weather = labels[chosen];
    result.simulated.weather = true;
    return result;
}
