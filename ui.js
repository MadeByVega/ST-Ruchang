// 潮汐月信 UI 模块：只通过注入的 api 读写状态；所有节点用 createElement/textContent 构建，不使用 innerHTML。
import { DEFAULT_DESCRIPTIONS, DEFAULT_PHASE_PROBABILITIES, DEFAULT_PREGNANCY_DESCRIPTIONS, DEFAULT_DISCOVERY_TEXTS, pregnancyChance } from './cycle.js?v=0.1.51-beta.5';
// 命名空间读取可选导出（如 DEFAULT_LACTATION_DESCRIPTION）：周期模块未提供时不影响加载
import * as cycleModule from './cycle.js?v=0.1.51-beta.5';
// 命名空间导入：主线的 sceneWeatherPeople 只用于显示分组；缺失时按各人原地区分组。
// hasSeparateOutdoorScenes(people) 判断这一批人是否确认异地；缺失时只按真实地区保守判断
import * as weatherContext from './weather-context.js?v=0.1.51-beta.5';
import { CUSTOM_PREFIX, smartLimits, smartOutputTokens, smartRetryCount, smartFailureText, smartThinkingLevel, smartThinkingChoice, customThinkingControllable } from './smart.js?v=0.1.51-beta.5';

const TYPE_LABELS = {
    first_meet: '初遇',
    first_date: '初次约会',
    relationship: '在一起',
    birthday: '生日',
    anniversary: '纪念日',
    other: '其他',
};
// 手动只分三类；旧的初遇、初次约会、在一起仍按原 type 保存（自动周年与里程碑不变），显示和编辑时归“纪念日”
const EVENT_KIND_LABELS = { anniversary: '纪念日', birthday: '生日', other: '自定义' };
const eventKind = t => (t === 'birthday' || t === 'other' ? t : 'anniversary');
// 角色卡/人设生日的稳定 id 前缀：保存成 manual 后 source 会变，沿用 id 仍能识别并保护原生日发送选择
const CARD_BDAY_ID = 'card-birthday-', PERSONA_BDAY_ID = 'persona-birthday-';
function birthdayOriginOf(ev) {
    if (!ev || typeof ev !== 'object') return null;
    const id = typeof ev.id === 'string' ? ev.id : '';
    if (id.startsWith(CARD_BDAY_ID)) return 'card';
    if (id.startsWith(PERSONA_BDAY_ID)) return 'persona';
    return ev.source === 'card' || ev.source === 'persona' ? ev.source : null;
}
// 关闭纪念日功能时只暴露本插件直接手动创建的记录，不把自动覆盖或派生生日当成手动记录。
const isPureManualEvent = ev => !!ev && ev.source === 'manual' && typeof ev.id === 'string' && /^(?:m-|manual-)/.test(ev.id) && !birthdayOriginOf(ev) && !ev.deleted;
// player 只给自己看，不发送
const MODE_LABELS = {
    player: '不告诉',
    notice: '仅告知',
    care: '主动关心',
    custom: '自定义',
};
const REGULARITY_LABELS = { regular: '规律', irregular: '不规律' };
// 剧情日只有“告诉/不告诉”（settings.dateMode：notice / off）；旧的 player 同样不发送，视为不告诉
const dateModeOf = s => (s?.dateMode === 'off' || s?.dateMode === 'player' ? 'off' : 'notice');
const CHECK_LABELS = { present: '已包含', missing: '未包含', off: '当时不发送', unknown: '未知' };
const DEFAULT_PHASES = { period: '经期', follicular: '卵泡期', ovulation: '排卵期', luteal: '黄体期' };
// 四阶段在本日历里的位置（仅周期页小字）
// 四个阶段的科普：默认收起，点开才显示；只给玩家看，不进提示词、存档或状态栏
const PHASE_INFO = {
    period: '经期是月经来潮的几天。上一个周期没有受孕，增厚的子宫内膜脱落，随经血从阴道排出，一般持续 3 到 7 天。月经第一天就是新周期的第 1 天，卵巢里新一批卵泡也从这时开始发育。这段时间雌激素和孕激素都处在低位，部分女性会有小腹坠胀、腰酸、乏力或情绪低落，程度因人而异。',
    follicular: '卵泡期从月经第一天算起，一直到排卵，与经期是重叠的；这里显示的是经期结束后到排卵前的那一段。这期间卵巢中的卵泡在激素作用下逐渐长大，通常只有一个最终发育成熟；子宫内膜随雌激素升高而修复、增厚。临近排卵时，宫颈分泌物逐渐增多，变得清亮。部分女性在雌激素上升的这段时间感到精力和情绪较好。',
    ovulation: '排卵是成熟卵泡破裂、把卵子释放进输卵管的过程，本身在一天之内完成，卵子排出后只能存活约 12 到 24 小时。精子在女性体内最多可存活约 5 天，因此能够受孕的“易孕窗口”是排卵日加上之前约 5 天，这是一个周期里最容易怀孕的时候。这里的排卵期指预计排卵日前后的几天。排卵前后，宫颈分泌物常变得清亮、能拉成丝；部分女性会有小腹一侧短暂隐痛；排卵后基础体温升高约 0.3 到 0.5℃。',
    luteal: '黄体期是排卵后到下次月经前，通常约 14 天，长度比卵泡期稳定。排出卵子后的卵泡变成黄体，分泌孕激素，让增厚的子宫内膜变得松软，便于受精卵着床。如果受孕，黄体继续工作，维持早期妊娠；如果没有受孕，黄体约两周后萎缩，孕激素下降，子宫内膜脱落，下一次月经开始。这段时间基础体温偏高；临近月经时，部分女性会出现乳房胀痛、长痘、水肿或情绪波动，即经前期症状。',
};
const MILESTONES = [100, 200, 300, 365, 520, 666, 777, 999, 1000, 1314];
// 剧情日期的自动/手动（宿主 state.dateMode，区别于 settings.dateMode 注入方式）
const STORY_MODE_LABELS = { auto: '自动', manual: '手动' };
// 谁先发现怀孕（cycle.discovery）
// known：开场已知，不再安排发现情节（后台不发送发现安排）；partner 显示宿主给的角色名，没有可靠名时写“角色”
const DISCOVERY_LABELS = { random: '随机', self: '自己', partner: '角色', friend: '朋友', accident: '意外', custom: '自定义', known: '开场已知' };
// 经期插入式情节偏好（“浴血奋战”）现为单一开关：开写 'allow'，关写 'unspecified'（见 periodPrefBlock）
const PREG_MODE_LABELS = { phase: '按阶段', fixed: '固定' };
const PREG_PHASES = ['period', 'follicular', 'ovulation', 'luteal'];
// 孕期三个阶段（宿主 info.pregnancy.stage）；旧宿主没给 stage 时按孕周推出，只用于显示
const PREG_STAGES = { early: '孕早期', middle: '孕中期', late: '孕晚期' };
const stageOf = p => (Object.hasOwn(PREG_STAGES, p?.stage) ? p.stage : !Number.isFinite(p?.weeks) ? null : p.weeks < 14 ? 'early' : p.weeks < 28 ? 'middle' : 'late');
const stageNameOf = p => (typeof p?.stageName === 'string' && p.stageName.trim()) || PREG_STAGES[stageOf(p)] || '';
// 孕龄以月份为主（宿主 displayMonths：当前约月数，数字或 null；0 表示不足 1 个月）。
// exact：月份由确切周天估算，带“约”，档案另附周天；只有月数（原著/手动）直接“孕 N 个月”；只有孕周按周估月份、带“约”；未知只说已怀孕
const posNum = v => typeof v === 'number' && Number.isFinite(v) && v > 0;
const pregExact = p => (p?.ageKind == null || p.ageKind === 'exact') && posNum(p?.weeks);
// 只有月数（原著/手动）时宿主可给半月（如 4.5），按 0.5 保留不取整；确切周天那档的约月数仍是整数
const halfOf = v => Math.round(v * 2) / 2;
const hostMonths = (p, half = false) => (typeof p?.displayMonths === 'number' && Number.isFinite(p.displayMonths) && p.displayMonths >= 0 ? (half ? halfOf(p.displayMonths) : Math.round(p.displayMonths)) : null);
const estMonths = days => Math.max(1, Math.round(days / 30.44));
function pregAge(p) {
    const days = typeof p?.days === 'number' && p.days >= 1 && p.days <= 6 ? Math.round(p.days) : 0;
    if (pregExact(p)) {
        const weeks = Math.round(p.weeks);
        return { kind: 'exact', weeks, days, months: hostMonths(p) ?? estMonths(weeks * 7 + days), approx: true };
    }
    if (p?.ageKind === 'approximate' && (posNum(p.months) || hostMonths(p) != null)) return { kind: 'months', months: hostMonths(p, true) ?? halfOf(p.months), approx: false };
    if (p?.ageKind === 'approximate' && posNum(p.weeks)) return { kind: 'weeks', weeks: Math.round(p.weeks), months: hostMonths(p) ?? estMonths(Math.round(p.weeks) * 7), approx: true };
    return { kind: 'unknown' };
}
// 4 → “孕 4 个月”；4.5 → “孕 4 个半月”；0.5 → “孕半个月”
function monthText(a) {
    const m = a.months, whole = Math.floor(m), half = m - whole === 0.5;
    if (half && whole === 0) return `${a.approx ? '约' : ''}孕半个月`;
    if (m < 1) return '孕不足 1 个月';
    return `${a.approx ? '约' : ''}孕 ${whole} 个${half ? '半' : ''}月`;
}
// 细栏、状态栏与孕期档案都写“月份（周 天）”：确切周天时月份带“约”，
// 只有月数时周天按 cycle.js 的约数（月×365.2425/12 取整，加上此后过去的天数）并带“约”，不推预产期；month：只写月份（发送预览按实际原文用）。
// 宿主 lastKnown：当前缺完整日期，只有最近一次的进度，标“上次记录”，不当作今天的孕龄
function approxAgeDays(p) {
    if (typeof p?.months === 'number' && Number.isFinite(p.months) && p.months > 0) {
        const elapsed = typeof p.elapsedDays === 'number' && Number.isFinite(p.elapsedDays) ? Math.round(p.elapsedDays) : 0;
        return Math.round(p.months * 365.2425 / 12) + elapsed;
    }
    // 只有宿主推进后的 displayMonths：它已含过去的天数，不再另加
    return typeof p?.displayMonths === 'number' && Number.isFinite(p.displayMonths) && p.displayMonths > 0 ? Math.round(p.displayMonths * 365.2425 / 12) : null;
}
function pregAgeText(p, form = 'full') {
    const a = pregAge(p);
    if (a.kind === 'unknown') return '已怀孕';
    const m = monthText(a);
    const pre = p?.lastKnown === true ? '上次记录 ' : '';
    if (form === 'month') return pre + m;
    if (a.kind === 'exact') return `${pre}${m}（${a.weeks} 周 ${a.days} 天）`;
    if (a.kind === 'weeks') return `${pre}${m}（约 ${a.weeks} 周）`;
    const total = approxAgeDays(p);
    return total != null && total >= 0 ? `${pre}${m}（约 ${Math.floor(total / 7)} 周 ${total % 7} 天）` : pre + m;
}
// 剧情识别出已孕（cycle.pregnancy.story）且已开启怀孕
const storyPreg = cycle => cycle?.pregnancy?.enabled === true && !!cycle.pregnancy.story;
// 周期类型（cycle.kind，缺省常规）：自定义是可自由修改的架空阶段，与经期、排卵无关；只在进阶模式里出现
// ABO 与自定义分开：有身份、信息素、标记、抑制剂，各身份的阶段与起始日各存一份（cycle.abo）；周期模块提供 ABO 接口时才出现
const CYCLE_KIND_LABELS = { regular: '常规', custom: '自定义', abo: 'ABO' };
const SPECIAL_KINDS = ['custom'];
const aboReady = () => typeof cycleModule.getAboSettings === 'function' && typeof cycleModule.getAboProfile === 'function' && !!cycleModule.ABO_PRESETS;
const kindOf = c => (c?.kind === 'abo' ? (aboReady() ? 'abo' : 'regular') : SPECIAL_KINDS.includes(c?.kind) ? c.kind : 'regular');
const STAGE_MAX = 12, STAGE_DAYS_MAX = 365;
const ABO_ROLE_LABELS = { omega: 'Omega', alpha: 'Alpha', beta: 'Beta' };
const ABO_MARK_LABELS = { none: '无', temporary: '临时', permanent: '永久' };
const ABO_MARK_TEXT = { temporary: '临时标记', permanent: '永久标记' };
// 这份 info 是否 ABO 的结果（孕期、产后时宿主同样带 kind:'abo' 与 abo 身份）
const aboInfo = info => info?.kind === 'abo' && !!info.abo && typeof info.abo === 'object';
/** ABO 设置的规范化副本：周期模块 getAboSettings 为准；owner 决定缺省身份（玩家 Omega、角色 Alpha），与性别无关。 */
export function aboSettingsOf(cycle, owner = 'user') {
    if (aboReady()) {
        try { const v = cycleModule.getAboSettings(cycle, owner); if (v && Object.hasOwn(ABO_ROLE_LABELS, v.role)) return v; } catch (err) { globalThis.console?.warn?.('[潮汐月信] 读取 ABO 设置失败', err); }
    }
    return { role: owner === 'character' ? 'alpha' : 'omega', scent: '', mark: 'none', suppressant: null, withPeriod: false };
}
/** 某个身份的阶段副本 { anchorDate(仅手填), length, stages:[{name,days,description,intensity}] }；Beta 没有阶段。 */
export function aboProfileOf(cycle, role) {
    if (!aboReady() || !Object.hasOwn(ABO_ROLE_LABELS, role)) return null;
    try {
        const p = cycleModule.getAboProfile(cycle, role);
        if (p && Array.isArray(p.stages)) return { anchorDate: toDays(p.anchorDate) != null ? p.anchorDate : null, length: Number(p.length) || 0, stages: p.stages };
    } catch (err) { globalThis.console?.warn?.('[潮汐月信] 读取 ABO 阶段失败', err); }
    return null;
}
// 当前身份：宿主算出的 info.abo.role 优先，其次按档案取设置
const aboRoleOf = (cycle, info, owner) => (Object.hasOwn(ABO_ROLE_LABELS, info?.abo?.role) ? info.abo.role : aboSettingsOf(cycle, owner).role);
// 角色档案的告知方式：“主动关心”改为“自然流露”（角色表达自己的感受，不是去关心玩家）
const CHAR_MODE_LABELS = { player: '不告诉', notice: '仅告知', care: '自然流露', custom: '自定义' };
// 角色档案的“谁先发现”：本人即角色自己，partner 是玩家
const CHAR_DISCOVERY_LABELS = { random: '随机', self: '本人', partner: '玩家', friend: '朋友', accident: '意外', custom: '自定义', known: '开场已知' };
/**
 * 自定义周期的规范化副本：周期模块的 getSpecialProfile 优先；旧模块没有时按预设兜底，都没有返回 null。
 * 返回 { anchorDate, length, stages:[{name,days,description}] }，length 为各阶段天数之和。
 */
export function specialOf(cycle, kind) {
    if (!SPECIAL_KINDS.includes(kind)) return null;
    const fn = cycleModule.getSpecialProfile;
    if (typeof fn === 'function') {
        try {
            const p = fn(cycle, kind);
            if (p && Array.isArray(p.stages) && p.stages.length) return { anchorDate: p.anchorDate ?? null, length: p.length, stages: p.stages };
        } catch (err) { globalThis.console?.warn?.('[潮汐月信] 读取自定义周期失败，按预设显示', err); }
    }
    const saved = cycle?.specialProfiles?.[kind], preset = cycleModule.SPECIAL_PRESETS?.[kind];
    const src = Array.isArray(saved?.stages) && saved.stages.length ? saved.stages : preset?.stages;
    if (!Array.isArray(src) || !src.length) return null;
    const stages = src.slice(0, STAGE_MAX).map((s, i) => ({
        name: (typeof s?.name === 'string' && s.name.trim()) || `阶段${i + 1}`,
        days: clampNum(s?.days, 1, STAGE_DAYS_MAX, 1),
        description: typeof s?.description === 'string' ? s.description.trim() : '',
        ...(s?.fertile === true ? { fertile: true } : {}),
    }));
    return { anchorDate: toDays(saved?.anchorDate) != null ? saved.anchorDate : null, length: stages.reduce((n, s) => n + s.days, 0), stages };
}
// 自定义周期在月历上只标首阶段，本轮与前后各一轮；只有一个阶段时不标
function specialMarks(info, cycle, storyDate) {
    const marks = new Map();
    if (info?.phase !== 'special' || !Number.isFinite(info.day)) return marks;
    const p = specialOf(cycle, SPECIAL_KINDS.includes(info.kind) ? info.kind : kindOf(cycle));
    const today = toDays(info.date) ?? toDays(storyDate);
    if (!p || today == null || !(p.length > p.stages[0].days)) return marks;
    const start = today - (Math.round(info.day) - 1), first = p.stages[0].days;
    for (let k = -1; k <= 2; k++) for (let i = 0; i < first; i++) marks.set(start + k * p.length + i, k > 0 ? 'spred' : 'special');
    return marks;
}
// ABO 在月历上同样只标首阶段（本轮与前后各一轮），用自己的标记类，和同一天的经期标记分开叠加；孕期、产后、Beta 不标
// 本轮首阶段用宿主 info.abo.firstDays（剧情明确持续或提前结束时的有效天数）；前一轮与预计各轮按阶段设定
function aboMarks(info, cycle, storyDate) {
    const marks = new Map();
    if (!aboInfo(info) || info.phase !== 'special' || info.pregnancy || info.postpartum === true || !Number.isFinite(info.day)) return marks;
    const p = aboProfileOf(cycle, info.abo.role);
    const today = toDays(info.date) ?? toDays(storyDate);
    const len = Number.isFinite(info.length) && info.length > 0 ? Math.round(info.length) : p?.length;
    if (!p?.stages?.length || today == null) return marks;
    const base = p.stages[0].days, fd = info.abo.firstDays;
    const now = typeof fd === 'number' && Number.isFinite(fd) && fd > 0 ? Math.round(fd) : base;
    if (!(len > base) || !(len > now)) return marks;
    const start = today - (Math.round(info.day) - 1);
    for (let k = -1; k <= 2; k++) for (let i = 0, n = k === 0 ? now : base; i < n; i++) marks.set(start + k * len + i, k > 0 ? 'abopred' : 'abo');
    return marks;
}
// 设置顶部：各功能本地开关，两两成对（发给角色的总开关与总启用成对另列）；纪念日提醒不再单设开关
const MODULES = [
    ['timeEnabled', '聊天日期'],
    ['weatherEnabled', '天候'],
    ['calendarEnabled', '纪念日'],
    ['cycleEnabled', '周期'],
];
// 界面新增/改动的 ⓘ 文案集中管理（便于终审统一替换）：中性短句、无性别词
export const UI_INFO_COPY = {
    manageScheme: '新建或套用周期偏好方案，不改已有日期与孕期记录。',
    smartReread: '发送角色卡或人设资料给所选模型一次，可能计费，仅手动点击才发。',
    bdaySource: '智能读取时，角色卡（含世界书生日片段）与人设分开发给所选模型，可能计费。',
    planScope: '选择周期参数用哪套方案偏好，下面显示当前生效范围。',
    firstStart: '只填几号，按剧情今天往前最近一次起算，当月没这天用月底，之后按周期天数推算，留空自动。',
};
// 默认起算日（方案偏好 firstStartDay）的详细说明：周期页与新手引导共用
const FIRST_START_INFO = UI_INFO_COPY.firstStart;
// 更新日志：随插件内置，离线可看；新版本在最前，每版几句用户能懂的话
export const CHANGELOG = [
    ['0.1.51-beta.5', [
        '日历、周期和设置的同级文字一起跟随酒馆字号，保留标题、正文和小提示的区别。',
        '对齐周期页的验孕、亲密记录和察觉天数，调整天气编辑框里的字号和间距，单日天气说明移到地点旁。',
    ]],
    ['0.1.51-beta.4', [
        '点选日历上的日期时，面板会按需滑到当天的天气。「改当天」移到天候旁，已确定的自动日期不再重复显示。',
        '细栏改回小圆角，统一周期页字号，缩小三处天数框。周期模式说明直接显示，窄屏大字下也能看清「最早察觉」和亲密记录摘要。',
        '关闭纪念日后不再自动读取生日。切换聊天或手填生日后，先前的识别结果不会覆盖新设置。',
        '改善世界书里的生日归属判断，修复超长人设的生日读取可能一直显示加载中的问题。',
    ]],
    ['0.1.51-beta.3', [
        '面板、细栏与状态栏恢复原来的大小和字号，设置页保持原样。',
        '「谁先发现」收为自己、角色和自定义三项，自定义可直接写朋友、意外或其他发现方式，说明收进 ⓘ。',
        '智能识别下「今天」的生日与纪念日更不易漏记，配角生日不混入，生日里的月日不再带偏剧情日期。',
        '角色卡生日支持读取世界书里的生日条目；已下线的「等剧情揭晓」旧值不再挡住老存档线索。',
    ]],
    ['0.1.51-beta.2', [
        '开启智能识别时，角色卡和人设生日由所选模型读取，资料不变不重复发送；没读到可用小铅笔手填或智能重读，本地生日也支持资料代码块。',
        '对齐记忆插件正文结束时间标签，剧情日期与天气同步更新；开启智能识别后本地不篡改模型判断，识别请求不再改动全局连接参数。',
        '周期阶段补充周期第几天、本次经期结束天数和距下一阶段天数，减少把卵泡期误写成刚过月经。',
        '界面统一字级和小图标：修改与校正改用小铅笔，编辑与模板保存按钮固定在可见处，列表内滚底栏不动，说明收进 ⓘ，去掉「等剧情揭晓」开关（旧设置仍兼容）。',
    ]],
    ['0.1.51-beta.1', [
        '编辑生日时，标题和关闭键留在原位。',
        '日历只保留亲密记录，判定详情在周期页查看。',
        '补全城市后，自动估温按当地气候计算。',
    ]],
    ['0.1.50', [
        '识别参数里的思考档位可选高、低、关闭或跟随连接。兼容的 Flash 默认高，已选过的档位不变。关闭可能降低识别准确率。',
        '生日支持 1991.10.11、出生年月、表格、换行和带引号的写法，减少把家人的生日记错的情况。',
        '修复了手机面板出现两条滚动条的问题。阶段名称和描述沿用酒馆主题，阶段和识别参数的说明收进了 ⓘ。',
        '发现新版本时，月信会等酒馆空闲再提醒。可直接前往「管理扩展」，不会自动安装。',
    ]],
    ['0.1.49', [
        '智能识别会先找出时间依据，再判断剧情过了多久。修正了跨年时从十二月三十一日走到一月一日可能退回旧年的问题。',
        '支持的连接默认使用高档思考。可在识别参数的超时旁选低档或关闭，关闭后可能降低识别准确率。',
        '开启思考时自动预留更多输出空间，可能增加等待和费用。已手填的上限继续生效。',
    ]],
    ['0.1.48', [
        '关闭纪念日功能时，选中日期仍可手动添加、查看和修改当天的手动记录，也可以确认后删除。关闭期间不会自动记录或告诉角色。',
        '更容易认出‘过了三天’这样的时间变化。玩家和角色讲到同一次跳日时，只算一次。',
        '开启智能识别后，月信会在角色回复前先读你的新消息，更新当天的天气、周期和纪念日。回复后再读本轮对话，通常每轮共两次识别，可能多等一会儿并产生额外费用。',
        '天候温度改为显示整数，发给角色的温度也一样。零下保留负号。',
    ]],
    ['0.1.47', [
        '智能识别没有返回正文时，会尽量区分只有思考、输出达到上限和接口过滤或拒绝。原因不明时会如实提示。',
        '日常识别的默认输出上限调整为 4096 Token，手动保存的数值继续沿用。测试连接仍使用较短的合成内容。',
        '浅色月历的选中日期边框更柔和。',
    ]],
    ['0.1.46', [
        '点选月历日期时小星星会短暂飞出并消失，选中框仍会保留。日期下方可以改天气、添加或编辑纪念日，表单从面板底部浮出。纪念日列表里的添加入口仍在原处展开。',
        '剧情今天可以校正当前场景的室温，其他日子只调整天气和室外温度。补记亲密在原位完成，删除时需要再次确认。',
        '纪念日类型只留“纪念日”“生日”“自定义”，旧的初遇等记录照常保留。每条可写选填内容，按原来的告诉角色规则发送。“自定义”（原来的“其他”）在原日期前 30 天内仍有细栏倒计时，只在记录当天把标题和内容告诉角色，不会每年重复，闰日也不会提前。想每年提醒可以改为“纪念日”。',
        '关闭“告诉角色”时纪念日和生日照常记录。角色卡和人设读到的生日默认只给我看，主动选择“生日也告诉角色”后才纳入告知，也可随时改回只给我看。生日当天和每年同一天都会提醒，2 月 29 日的生日在平年按 2 月 28 日提醒。生日不再算通用纪念日天数或满周年，也不编年龄。已有的手动生日仍优先，删掉的人设生日重新保存月日后可以恢复。',
        '月历下方的“默认起算日”可以直接打开周期设置。完成引导的旧用户未看过时会收到一次统一更新提示，新用户只看引导。提示不会替你打开告诉角色。',
        '细栏临近提醒和引导说明恢复正常。旧版关过的提醒开关不再挡住提醒，也不会弹出以前的记录。',
        '修复 TT 跟随当前连接另选模型时的误报，以及自定义连接地址和参数未沿用的问题。原连接与代理设置保留。',
        '改善回忆里多年前的第一次见面、第一次约会或多年关系被误记为今天的情况。今天明确的第一次约会、开始交往和周年纪念照常识别。',
    ]],
    ['0.1.45', [
        '识别改为智能识别和本地识别二选一。开启智能识别后，每轮剧情（含状态栏）的日期、场景、天气和温度交给所选连接一次识别，纪念日和亲密按各自开关一起判断；生成新回复、切到尚未识别的候选页或保存当前角色回复的正文改动时才识别，已有有效结果直接复用，不批量扫描历史。开启后每轮会发请求，可能计费；开启天候时，首次识别可能附带选中的开场白、角色卡、已启用内嵌世界书里与开场地点相关的少量片段，以及获准读取的记忆开场地点，只用于判断地点，有长度和条数上限，不发送未选候选、禁用条目或无关整本内容，开场已有明确日期或关闭读取记忆时不取记忆位置。失败或没给出结果时不再自动改用关键词识别，重试按设置另算，手动校正、周期和天气推算照常工作。',
        '还没有保存剧情日期时，会参考开场白、旧聊天近期或允许读取的记忆里的日期和时刻补上首次日期；只有月份或季节时显示为参考日期，没有线索不乱猜，也不额外发请求。开场白或记忆里明确写的位置只作为天气起始位置，不会多发一次请求，没有明确地点就不猜城市；同一场景后来补齐城市时不会重抽当天已显示的天气和室温，换到下一日、真实转场或写明天气变化时照常更新。切到别的聊天再回来或重新启动载入存档时也能保持开场地点与天气，迟到记忆不覆盖已经明确的移动或天气，换候选不会串用。',
        '常规周期的起算日只在“方案”里设一处，叫“默认起算日（选填）”，填每月几号，月份由剧情日期自选，之后按周期推算；方案收起时显示“几号起算”或“自动起算”。最近识别的亲密分玩家输入和角色回复两行单独判断，说“继续”不会重复记；普通照护、缓解经期不适的揉按和拥抱亲吻不算作亲密，角色名后紧跟“今天”等时间词也能识别。',
        '地区始终可在天候面板查看和校正，“显示”里不再单列地区开关，细栏、状态栏和告诉角色的内容仍只写天气和温度；修复“小雪”“小雨”这类也可能是人名的词被误当天气，以及部分状态栏 NOW、长地址和室内场所漏读或室内外读数混淆的问题。状态栏写明大堂等室内场所和温度的，按当前场景分清室内外读数。',
        '最近识别在楼号下显示所选回复是第几版（有多版时）和本机生成时间；点开可再查识别时间和当时的插件版本，旧记录缺的信息写“未记录”；修复重新生成时保留旧回复导致当前回复被误判为切换候选而未写入的问题。设置页和引导强烈推荐开启智能识别但不会默认打开，用过潮汐月信的玩家更新后只看到一次重要更新提示，不会替你开启或改动任何设置。',
    ]],
    ['0.1.44', [
        '亲密照常记录；只有明确存在受孕机会才按概率判孕。新判中的孕期直接生效并提醒你，可点“知道了”或撤销误判，无需额外确认；旧记录和已有判定不重新判定。',
        '新判中孕期可设置角色最早察觉的剧情日，也可等剧情揭晓；玩家查看提醒不会提前告诉角色。',
        '可设置失败后自动重试，默认 0 次；每次重试是一次新请求，可能额外计费。',
    ]],
    ['0.1.43', [
        '状态栏优先读取日期、天气和室内外温度；正文明确天气与双温不被智能漏答或冲突回答覆盖。',
        '智能识别按当前轮和候选页复用；最近识别分开显示玩家输入与角色回复、本地接手、实际记录和措施。',
        '补上明确相对日/时段和当前双方亲密场景的本地漏记，并修复未闭合思考吞掉后续有效正文。',
        '天气详情标明当时来源；后续回复到达后无法核实本轮日期天候时会说明。',
    ]],
    ['0.1.42', [
        '减少长聊天中日期、天气和周期的重复计算，加快切换候选和编辑回复。',
        '开启智能识别后，切到未识别的候选页或保存当前角色回复的正文改动，会补识别当前一轮，可能额外计费。已有有效结果直接复用，请求失败不会自动重试。',
        '最近识别每楼只显示当前回复的状态，点楼号查看原因。修复空状态栏占位符导致结果作废、同文候选切换时重复请求的问题。',
        '避孕开关改为「采取避孕措施」，只在剧情未写明时生效。',
    ]],
    ['0.1.41', [
        '打开面板先看日历。开场只写季节或月日也能接着过；可读取人设生日，单聊还可读取角色卡生日。周期可设规律或不规律。',
        '天气跟随当前场景，支持古代、架空地点。可以写「（明天下雨，后天放晴）」安排天气。',
        '月历用爱心标出亲密记录，可补记或删除。开启怀孕后按剧情当天判定，验孕不重抽，受孕日有记录时可点开查看依据。',
        '智能识别可选酒馆或独立 API，支持调参数、测试连接、查看最近 10 轮和复制诊断摘要。开启后每次角色回复额外发送当前一轮，正文默认上限 20000 字符，可能计费。',
        '共同叙事提示改为按剧情需要使用背景，减少主动报数。长提示词编辑框随内容增高。',
    ]],
    ['0.1.40', [
        '天气不会再跟着对白变了：对白里说的、问句里问的、对天气的猜测，都不再改当天的天气；旁白里明写下起了雨、雨停了，照常更新。',
        '状态栏写成“【某月某日 时间】【某市·家中】”这样两个方括号连着的，也能认出地点了。',
    ]],
    ['0.1.39', [
        '怀孕卡重新排过：上面只有开关、一行概率、避孕措施和验孕棒；谁先发现、概率、算作发生了关系的说法、孕期意外各收成一行，点开再改。',
        '验孕棒旁边多了“怎么算”，点开就在按钮下面，一条一条列着第几天是什么结果。',
        '内置的亲密说法也写进框里了，可以删、改、加，点“恢复默认”就回来。',
    ]],
    ['0.1.38', [
        '怀孕卡上多了“做了避孕措施”开关：戴套、不内射都算，开着时剧情和验孕棒都只按剩下的一成算，这个比例在细调里能改，填 0 就绝对不会怀。剧情里明写戴套、射在外面的，这次不算。',
        '细调里可以加自己卡里常用的亲密说法，并写明了验孕棒怎么算。',
        '“结束孕期”多了“意外失去了宝宝”；细调里可以打开“允许孕期意外”，每一胎在孕 6 到 12 周之间判一次，抽中会提前写出日子，剧情到那天才发生，不想要可以撤销。意外的经过可以自己写。',
        '宝宝出生后不用再手动填经期：产后约 6 周、意外后约 3 周，周期会自动恢复。过了预产期会轻轻问一句宝宝出生了没有。',
        '“我的默认”只有一套了：换了人设、换了卡都跟着它，个别卡想不一样再单独选。',
    ]],
    ['0.1.37', [
        '“读取记忆插件”下面写明了什么时候开：装了会记录场景的记忆插件就打开，没装开着也没影响，不会多花钱。',
        '“智能识别”写明是可选的兜底：平时不用开，剧情日期或天气经常认错时再打开，可以填一个便宜的副 API。',
    ]],
    ['0.1.36', [
        '“告诉角色”只剩一个开关和一段默认的话，想怎么写都行，清空保存就回到默认；不再分“仅告知”“主动关心”。',
        '“告诉角色”那一行不再发灰：开着时右边写“会告诉”并点亮，一眼看出它在发。',
        '这一轮剧情已经自动判过没怀上时，验孕棒照那次结果给一条线，不会再多抽一次。',
    ]],
    ['0.1.35', [
        '验孕棒只认同一轮里的亲密戏：排卵前后几天的才算，更早一轮的不会让之后每次都测出怀孕；问的时候直接写明是哪一天前后。',
        '按阶段判定时，周期页多一行写清验孕棒看的是哪一天、用多少概率，不再和“今天”的概率对不上。',
        '“告诉角色”不用三选一了：一个开关，下面一段默认的话可以直接改；想让角色关心你，点“换成主动关心的说法”。',
        '设置页去掉了“发给角色”总开关，发不发在各页的“告诉角色”里管；以前关过的会写明暂停，点“恢复发送”就好。',
    ]],
    ['0.1.34', [
        '验孕棒先看剧情：认出过亲密戏就直接测；没认出来只问一句“有过亲密吗”，选“还没有”一定是一条线，不会凭空怀上。',
        '测出两条线先留在原地，点“记下孕期”才记下，不想要就点“先不记”；每种结果都写明意思：一条线是没有怀孕，淡淡两条线是可能怀上了，两条线是怀孕了。',
        '周期页顶部又能直接选常规、进阶和 ABO，方案收成一行放在下面。',
        '怀孕期间，孕期页最下面的“周期阶段”可以展开修改自定义和 ABO 的阶段。',
    ]],
    ['0.1.33', [
        '验孕棒改成真的“测”：点一下就自己找该测的那天（常规看排卵日，自定义看标了“易孕”的阶段，ABO 看特殊期），太早会告诉你再过几天能测；结果是一条线、淡淡两条线或两条线，测出怀孕时孕周从那天算起。',
        '自定义周期的每个阶段可以标“易孕”，默认的活跃期已经标好；不看性别，只看谁的档案打开了允许怀孕。',
        '“已经怀孕”改成验孕棒下面的“已经怀孕？直接登记”，不再和验孕结果挨在一起。',
        '细栏右边的 × 要连点两下才隐藏，手机上不会一碰就关掉。',
        '设置页去掉了“周期”“校正天候”两个直达按钮。',
    ]],
    ['0.1.32', [
        '周期页顶部多了“方案”：设好“我的默认”，换角色卡也沿用；个别卡可以单独选一套，切卡时模式和设置自动跟着换，日期和孕期按聊天各记各的。',
        '可以设“首次起点”：填每月几号，新开局就从剧情今天往前最近的那天算起，之后照周期推算。',
        '新手引导改成一屏设好默认周期，不用先填剧情日期；也可以跳过直接用默认值。',
        '三个页面重新排了顺序：先看今天的情况，再是常用操作，设置放后面。“告诉角色”各处都收成一行，点开才是方式和模板；周期模式收进“方案”里，阶段描述和随机反应收进“阶段与反应”；设置页开关分成总开关、功能和聊天里显示三组。',
        '状态栏里的数值、待办这类条目不再被当成地区；带“地点”“所在”标签或写在方括号里的地名也能认出地点。',
        '生日、纪念日、上次见面、经期这类别的日子，不再把剧情今天改掉。',
    ]],
    ['0.1.31', [
        '雨停后，细栏和日历会显示“雨停”，不再只剩温度。后续明确转晴、转阴或重新下雨时继续跟随剧情。',
    ]],
    ['0.1.30', [
        '修正回忆里提到雨天却让当前场景下雨的问题，补充识别更多阴天的写法。',
    ]],
    ['0.1.29', [
        '同一天、同一地区的晴雨保持稳定，换时辰或换房间不会反复变天。早晚气温照常变化，剧情里明确的天气和手动校正仍优先。',
    ]],
    ['0.1.28', [
        '日历页的日期和天候不再重复显示时刻，室内外温度用空格分开。',
    ]],
    ['0.1.27', [
        '登记和校准孕期改为一行“孕几个月（几周几天）”，只填一侧即可，另一侧自动换算；各处显示如“约孕 3 个月（12 周 3 天）”。',
        '同一聊天里角色卡顺序变化后，玩家的孕期记录不再消失。',
        '开场没写明日期时，日历、天候和周期也能照常走，日期写成“季节·几月某日”这样的剧情口吻。',
        '天候新增室内温度，可按室外温度和剧情里的取暖、空调给出室温；“温度”可一键开关室外、室内两项。',
        '天气按预报写法简写：晴、阴、小雨、多云；温度范围写成“6~20°”。',
        '天候打开即按剧情识别，不再单独设开关；智能识别开启后，每次角色回复后自动识别一次。',
        '上次经期开始只填月日，按剧情今天往前找最近的一次。',
    ]],
    ['0.1.26', [
        '设置、日历与周期页重新整理，日期、天候、纪念日要不要告诉角色移到各自区域。',
        '室内、室外温度合并显示，不再展示场所和房间。',
    ]],
    ['0.1.25', [
        'ABO 模式独立出来，可直接编辑，不必先开进阶。',
        '修正多个地区的天气显示与“会发给角色”预览。',
        '纪念日的本地提醒与告诉角色分开设置。',
    ]],
];
// 天候：注入方式沿用四种模式，“主动关心”在天候里叫“参与剧情”
const WEATHER_MODE_LABELS = { player: '不告诉', notice: '仅告知', care: '参与剧情', custom: '自定义' };
// 天候各项显示开关（宿主 settings 字段，默认开）；温度（室内和室外）合成一个开关另列，场所与房间已撤掉。
// 地区不再设显示开关：天候面板始终显示地区名并可校正，细栏和剧情状态栏本来就不写地区
const WEATHER_SWITCHES = [
    ['weatherCondition', '天气'],
];
// 周期模式：常规（只有玩家常规周期）/ 进阶 / ABO，平级单选
const CYCLE_MODE_LABELS = { regular: '常规', advanced: '进阶', abo: 'ABO' };
// 人物气候（宿主 people[].climate）；auto 即清除
const CLIMATE_LABELS = { auto: '自动', temperate: '温和', hot: '炎热', cold: '寒冷', wet: '湿润', dry: '干燥', custom: '自定义' };
const CLIMATE_WEATHER = { clear: '晴', cloudy: '多云', overcast: '阴', rain: '雨', snow: '雪', storm: '雷雨', fog: '雾' };
// 月历小图标：单色文字符号（\uFE0E 取文字样式），颜色跟随主题。
// 类别写在 data-wx 上，样式表用不依赖字体的单色遮罩图形画出；浏览器不支持遮罩时仍显示文字符号
const WX_ICONS = [[/^雨(?:停|后)$/, '☁', 'cloud'], [/雷|storm|thunder/i, '⚡', 'storm'], [/雪|snow|sleet/i, '❄', 'snow'], [/雨|rain|shower/i, '☂', 'rain'], [/雾|霾|沙|fog|haze/i, '≋', 'fog'], [/晴|sun|clear/i, '☀', 'clear'], [/云|阴|cloud|overcast/i, '☁', 'cloud']];
const wxHit = text => {
    const s = typeof text === 'string' ? text.trim() : '';
    return s ? WX_ICONS.find(([re]) => re.test(s)) || [null, '•', 'other'] : null;
};
export function weatherIcon(text) {
    const hit = wxHit(text);
    return hit ? hit[1] + '\uFE0E' : '';
}
/** 月历图标类别（storm/snow/rain/fog/clear/cloud/other）；没有天气为空串。 */
export function weatherKind(text) {
    return wxHit(text)?.[2] || '';
}
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const DAY_MS = 86400000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

// ---------- 纯日期工具（只处理剧情日期字符串，不读现实时间） ----------
// Date.UTC 会把 0–99 年当成 1900+；剧情纪年可能落在小年份，统一用 setUTCFullYear
function utcDay(y, mo, d) {
    const t = new Date(0);
    t.setUTCFullYear(y, mo, d);
    return t.getTime();
}
const pad4 = y => String(y).padStart(4, '0');

export function toDays(date) {
    const m = DATE_RE.exec(String(date ?? ''));
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3];
    const t = utcDay(y, mo - 1, d);
    const back = new Date(t);
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
    return Math.round(t / DAY_MS);
}
export function fromDays(n) {
    const d = new Date(n * DAY_MS);
    return `${pad4(d.getUTCFullYear())}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}
export function addDays(date, n) {
    const d = toDays(date);
    return d == null ? null : fromDays(d + n);
}
export function diffDays(a, b) {
    const x = toDays(a), y = toDays(b);
    return x == null || y == null ? null : x - y;
}
function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
function yearly(date, year) {
    const m = DATE_RE.exec(date);
    let mo = +m[2], d = +m[3];
    if (mo === 2 && d === 29 && !isLeap(year)) d = 28;
    return `${pad4(year)}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function shortDate(date) {
    const m = DATE_RE.exec(String(date ?? ''));
    return m ? `${+m[2]}月${+m[3]}日` : '';
}
/** 选中日与月历圆点同一套映射：同一天直接算，其他类型不跨年重复，其余按 yearly 映射到选中日年份（含 2/29 平年落 2/28）；绝不改原 date。 */
export function eventOnDay(event, date) {
    if (!event || toDays(event.date) == null || toDays(date) == null) return false;
    if (event.date === date) return true;
    const y = +date.slice(0, 4);
    return event.type !== 'other' && +event.date.slice(0, 4) < y && yearly(event.date, y) === date;
}
function weekday(date) {
    const d = toDays(date);
    return d == null ? '' : '周' + WEEK[(new Date(d * DAY_MS).getUTCDay())];
}
/** 年月日草稿 { y, m, d }（字符串）。年份去掉前导零（0417 显示为 417）。 */
export function ymdParts(date, year = '') {
    const m = DATE_RE.exec(String(date ?? ''));
    return m ? { y: String(+m[1]), m: String(+m[2]), d: String(+m[3]) } : { y: /^\d{1,4}$/.test(String(year)) && +year > 0 ? String(+year) : '', m: '', d: '' };
}
/** 草稿转日期字符串；1–4 位年份补成四位；不完整或无效时返回 null。 */
export function ymdDate(p) {
    if (!p || !/^\d{1,4}$/.test(String(p.y ?? '')) || !(+p.y >= 1)) return null;
    const mo = +p.m, d = +p.d;
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
    const s = `${pad4(+p.y)}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return toDays(s) == null ? null : s;
}
const YMD_MSG = '请填写有效的年月日';
const ymdEmpty = p => !p || !(String(p.y || '') + String(p.m || '') + String(p.d || ''));

/** 事件相对剧情日的描述：已过天数、倒数与下一个里程碑。 */
export function describeEvent(event, storyDate) {
    const e = toDays(event?.date), s = toDays(storyDate);
    if (e == null || s == null) return { text: '', next: null };
    const diff = s - e;
    const eYear = +event.date.slice(0, 4);
    const sYear = +storyDate.slice(0, 4);
    let nextYearly = null;
    for (let y = Math.max(sYear, eYear + 1); y <= sYear + 1; y++) {
        const occ = yearly(event.date, y);
        if (toDays(occ) >= s) { nextYearly = { date: occ, years: y - eYear }; break; }
    }
    if (event.type === 'birthday') {
        if (diff < 0) return { text: `${-diff}天后`, next: { in: -diff, label: TYPE_LABELS.birthday } };
        // 记录的那一天就是剧情今天（含同一年）：就是今天，不跳到明年
        if (diff === 0) return { text: '就是今天', next: { in: 0, label: '生日' } };
        if (!nextYearly) return { text: '', next: null };
        const left = toDays(nextYearly.date) - s;
        return { text: left === 0 ? '就是今天' : `还有${left}天`, next: { in: left, label: '生日' } };
    }
    if (diff < 0) return { text: `${-diff}天后`, next: { in: -diff, label: event.title || TYPE_LABELS[event.type] || '' } };
    if (event.type === 'other') {
        // 自定义一次性：只提醒原日，过后不再有周年、里程碑或闰日次年回落提醒（next 为 null，细栏不再显示它的后续提醒）
        return diff === 0
            ? { text: '就是今天', next: { in: 0, label: event.title || TYPE_LABELS.other } }
            : { text: `${diff}天前`, next: null };
    }
    const dayNo = diff + 1;
    const candidates = [];
    const ms = MILESTONES.find(m => m >= dayNo) ?? Math.ceil(dayNo / 1000) * 1000;
    candidates.push({ in: ms - dayNo, label: `第${ms}天` });
    if (nextYearly && nextYearly.years > 0) candidates.push({ in: toDays(nextYearly.date) - s, label: `${nextYearly.years}周年` });
    candidates.sort((a, b) => a.in - b.in);
    const next = candidates[0];
    const tail = next.in === 0 ? ` · 今天${next.label}` : ` · ${next.label}还有${next.in}天`;
    return { text: diff === 0 ? '就是今天' : `第${dayNo}天${tail}`, next };
}

/** 生成周一开头的月历格子：null 为占位。noWeek 时不按星期错位，1 日放在第一格。 */
export function monthGrid(ym, { noWeek = false } = {}) {
    const m = /^(\d{4})-(\d{2})$/.exec(ym || '');
    if (!m) return [];
    const y = +m[1], mo = +m[2];
    const first = toDays(`${m[1]}-${m[2]}-01`);
    if (first == null) return [];
    const lead = noWeek ? 0 : (new Date(first * DAY_MS).getUTCDay() + 6) % 7;
    const len = new Date(utcDay(y, mo, 0)).getUTCDate();
    const cells = Array(lead).fill(null);
    for (let i = 0; i < len; i++) cells.push(fromDays(first + i));
    while (cells.length % 7) cells.push(null);
    return cells;
}
function shiftMonth(ym, n) {
    const y = +ym.slice(0, 4), mo = +ym.slice(5, 7) - 1 + n;
    const yy = y + Math.floor(mo / 12), mm = ((mo % 12) + 12) % 12;
    return `${pad4(yy)}-${String(mm + 1).padStart(2, '0')}`;
}

function cycleMarks(info, cycle, owner = 'user') {
    const marks = new Map();
    if (!info || info.pregnancy || info.postpartum || storyPreg(cycle) || toDays(info.periodStart) == null) return marks;
    const add = (slot, pred) => {
        const ps = toDays(slot?.periodStart), ov = toDays(slot?.ovulationDate);
        const plen = Math.min(Math.max(1, Number(cycle?.periodLength) || 5), Math.max(1, Number(slot?.length) || 1) - 1);
        if (ps == null || !Number.isFinite(plen) || plen < 1 || slot?.pregnancy || slot?.postpartum) return;
        for (let i = 0; i < plen; i++) marks.set(ps + i, pred ? 'pred' : 'period');
        // 排卵日固定标出（不再看旧的 ovulationEnabled 开关）；孕期、产后、无经期起点时不标
        if (ov != null && ov >= ps && ov < ps + Number(slot.length)) marks.set(ov, 'ovu');
    };
    if (cycle?.regularity === 'irregular') {
        // 不规律周期每轮长度不同：沿真实相邻轮的起止查询，不能拿本轮长度等距外推。
        // ABO 附带的常规月经仍按同一档案计算，但不能走 ABO 特殊周期本身。
        const menstrual = cycle?.kind === 'abo' ? { ...cycle, kind: 'regular', pregnancy: null } : cycle;
        const at = date => cycleModule.getCycleInfo(menstrual, date, owner, owner);
        const current = at(info.periodStart);
        const previous = current?.periodStart ? at(fromDays(toDays(current.periodStart) - 1)) : null;
        const next = current?.nextPeriodDate ? at(current.nextPeriodDate) : null;
        const after = next?.nextPeriodDate ? at(next.nextPeriodDate) : null;
        [previous, current, next, after].forEach((slot, i) => add(slot, i >= 2));
        return marks;
    }
    const len = Math.max(1, Number(info.length || cycle?.length) || 28), ps = toDays(info.periodStart), ov = toDays(info.ovulationDate);
    for (let k = -1; k <= 2; k++) {
        const pred = k > 0;
        for (let i = 0; i < Math.max(1, Number(cycle?.periodLength) || 5); i++) marks.set(ps + k * len + i, pred ? 'pred' : 'period');
        if (ov != null) marks.set(ov + k * len, 'ovu');
    }
    return marks;
}
// 这份标记里有没有排卵日（图例只在真的标了排卵时出现）
const hasOvu = marks => [...marks.values()].includes('ovu');
function clampNum(v, lo, hi, dflt) {
    const n = Number(v);
    if (!Number.isFinite(n)) return dflt;
    return Math.min(hi, Math.max(lo, Math.round(n)));
}
// 宿主以 0..1 保存概率，界面以百分比编辑
function toPct(p) {
    const n = Number(p);
    return Number.isFinite(n) ? Math.round(Math.min(1, Math.max(0, n)) * 100) : 0;
}
function fromPct(v) { return clampNum(v, 0, 100, 0) / 100; }
// 怀孕概率：未设置时初始 20%；已存的 0 等有效值原样保留
const DEFAULT_PREG_P = 0.2;
function pregProb(preg) {
    const n = preg?.probability;
    return n == null || n === '' || !Number.isFinite(Number(n)) ? DEFAULT_PREG_P : Math.min(1, Math.max(0, Number(n)));
}
function newId() {
    return 'm-' + Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

/**
 * 剧情默认年份：剧情日的年份优先，其次宿主识别出的四位年份字符串，再次剧情纪年的年数 storyEraYear（数字或字符串，如 417）；
 * 都没有则为空，不用现实年份。去掉前导零；只给年份，不由季节编造月日。
 */
export function defaultStoryYear(state) {
    if (toDays(state?.storyDate) != null && (!state?.dateEstimated || state?.dateYearKnown !== false)) return String(+state.storyDate.slice(0, 4));
    const y = state?.storyYear;
    if (typeof y === 'string' && /^\d{4}$/.test(y) && +y > 0) return String(+y);
    const e = state?.storyEraYear;
    const es = typeof e === 'number' ? String(e) : typeof e === 'string' ? e.trim() : '';
    return /^\d{1,4}$/.test(es) && +es > 0 ? String(+es) : '';
}
/**
 * 由月日与年份得出经期开始日。年份未手动改过且日期晚于剧情今天时，改用上一年（剧情今天前最近的一次）。
 * 年份可为 1–4 位（剧情纪年的小年份），内部补成四位。返回 { date, crossed } 或 null（缺项或日期无效）。
 */
export function resolveAnchor({ month, day, year, yearTouched }, storyDate) {
    const mo = +month, d = +day;
    if (!/^\d{1,4}$/.test(String(year ?? '')) || !(+year >= 1) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return null;
    const pad = n => String(n).padStart(2, '0');
    let date = `${pad4(+year)}-${pad(mo)}-${pad(d)}`;
    let crossed = false;
    if (!yearTouched && +year > 1 && toDays(storyDate) != null && toDays(date) != null && toDays(date) > toDays(storyDate)) {
        date = `${pad4(+year - 1)}-${pad(mo)}-${pad(d)}`;
        crossed = true;
    }
    return toDays(date) == null ? null : { date, crossed };
}
/**
 * 只有月日：取不晚于剧情今天、最近的那一个对应日期（用剧情日的年份，含补全的内部年份，不用现实年份）。
 * 1月5日填12月28日即上一年；2月29日找最近的闰年；月日本身无效（如2月30日）或缺剧情日返回 null。
 */
export function nearestMonthDay(month, day, storyDate) {
    const mo = +month, d = +day, today = toDays(storyDate);
    if (today == null || !/^\d{1,2}$/.test(String(month ?? '')) || !/^\d{1,2}$/.test(String(day ?? ''))) return null;
    if (!(mo >= 1 && mo <= 12) || !(d >= 1 && d <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1])) return null;
    const pad = n => String(n).padStart(2, '0');
    for (let y = +storyDate.slice(0, 4); y >= Math.max(1, +storyDate.slice(0, 4) - 8); y--) {
        const date = `${pad4(y)}-${pad(mo)}-${pad(d)}`, n = toDays(date);
        if (n != null && n <= today) return date;
    }
    return null;
}
function hostOf(url) {
    try { return new URL(String(url)).host || String(url || ''); } catch { return String(url || ''); }
}

// ---------- 天候显示（只用宿主已按开关过滤的 state.weather，不读聊天、不猜测） ----------
const str = v => (typeof v === 'string' ? v.trim() : '');
const tempOf = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// 显示和注入统一按度数四舍五入为整数（负温按绝对值四舍五入），不出现 -0。
const roundTemp = v => { const t = tempOf(v); if (t == null) return null; const r = Math.sign(t) * Math.floor(Math.abs(t) + 0.5); return r === 0 ? 0 : r; };
/** 摄氏度短写：18°；没有值为空串。 */
export function tempText(v) {
    const t = roundTemp(v);
    return t == null ? '' : `${t}°`;
}
/** 天气 + 室外温度，如“小雨 室外 12°”。 */
export function skyText(p) {
    const outdoor = tempText(p?.temperature);
    return [str(p?.weather), outdoor ? `室外 ${outdoor}` : ''].filter(Boolean).join(' ');
}
/** 日内温度范围“低温~高温”，如“3~12°”；缺一端或取整后低温不低于高温时为空串。 */
export function rangeText(p) {
    const lo = roundTemp(p?.temperatureMin), hi = roundTemp(p?.temperatureMax);
    return lo == null || hi == null || !(lo < hi) ? '' : `${lo}~${hi}°`;
}
/** 日历、预览与细栏统一写“室内 22°　室外 14°”；缺哪项就省略，标签和值不拆行。 */
export function tempPair(indoor, outdoor) {
    const i = tempText(indoor), o = tempText(outdoor);
    return [i ? `室内 ${i}` : '', o ? `室外 ${o}` : ''].filter(Boolean).join('　');
}
export function tempCompact(indoor, outdoor) { return tempPair(indoor, outdoor); }
/** 温度总开关（weatherTempEnabled）关闭时室外、室内都不显示；分开关的勾选保留，再开总开关即恢复。 */
export const tempMasterOn = (s = {}) => s?.weatherTempEnabled !== false;
export const outdoorTempOn = (s = {}) => tempMasterOn(s) && s?.weatherTemperature !== false;
export const indoorTempOn = (s = {}) => tempMasterOn(s) && s?.weatherIndoor !== false;
/** 天气显示用天气预报式简写：晴朗/晴天→晴、阴天→阴；小雨、多云等原样。编辑框仍用原值。 */
export function wxLabel(w) {
    const v = str(w);
    if (!v) return '';
    try { return typeof weatherContext.sceneWeatherLabel === 'function' ? str(weatherContext.sceneWeatherLabel(v)) || v : v; } catch { return v; }
}
/** 天气 + 温度一段，如“晴 14°”“晴 室内 22°”“晴 室内 22°　室外 14°”；compact 用于细栏。 */
export function skyTempText(sky, compact = false) {
    return [str(sky?.weather), (compact ? tempCompact : tempPair)(sky?.indoorTemperature, sky?.temperature)].filter(Boolean).join(' ');
}
/** 位置：地区 · 场所 · 房间（房间仅在明确时有值）。 */
export function placeText(p) {
    return [str(p?.region), str(p?.place), str(p?.room)].filter(Boolean).join(' · ');
}
/** 人物是否有可显示的天候事实：主线给 hasFacts:false 时隐藏；其余看实际字段。 */
export function hasWeatherFacts(p) {
    if (!p || !p.id || p.hasFacts === false) return false;
    return !!(placeText(p) || skyText(p) || tempOf(p.indoorTemperature) != null);
}
const ORDER = id => (id === 'user' ? 0 : id === 'character' ? 1 : 2);
/** 用户在前、当前角色其次，其余按主线顺序。 */
export function sortPeople(list) {
    return list.map((p, i) => [p, i]).sort((a, b) => ORDER(a[0].id) - ORDER(b[0].id) || a[1] - b[1]).map(x => x[0]);
}
/** 只取有事实的人物（含 person:名字 配角）：按完整名单取场景副本后判断，副本确认共同场景的玩家也算有事实。 */
export function factPeople(weather) {
    const all = Array.isArray(weather?.people) ? weather.people : [];
    const has = sceneFacts(all);
    return sortPeople(all.filter(has));
}
/** 按完整名单取场景副本后的“有天候事实”判断；返回原人物对象的判断函数。 */
export function sceneFacts(all) {
    const view = sceneLookup(Array.isArray(all) ? all : []);
    return p => !!p && hasWeatherFacts(view(p));
}
/**
 * 场景视图：主线 sceneWeatherPeople(people) 返回只用于显示的副本，sceneRegion 为分组用地区。
 * 只拿副本来分组和显示室外天气；各人原有的 region 等字段不改，编辑时仍用原值。
 */
function sceneLookup(people) {
    let scene = null;
    const fn = weatherContext.sceneWeatherPeople;
    if (typeof fn === 'function') {
        try { scene = fn(people); } catch (err) { globalThis.console?.warn?.('[潮汐月信] 场景合并失败，按各人地区显示', err); }
    }
    const byId = new Map();
    if (Array.isArray(scene)) for (const s of scene) if (s && typeof s === 'object' && typeof s.id === 'string') byId.set(s.id, s);
    return p => byId.get(p.id) || p;
}
// 室外分组编号：读场景副本（主线归一后的分组字段），副本没有时读原人物；只用于判断，不显示
const groupIdOf = (v, p) => {
    const id = v && Object.hasOwn(v, 'outdoorGroupId') ? v.outdoorGroupId : p?.outdoorGroupId;
    return (typeof id === 'string' && id) || (typeof id === 'number' && Number.isFinite(id)) ? String(id) : '';
};
/**
 * 这一批人（某一天完整的原始名单）是否确认分在不同室外场景。主线提供 hasSeparateOutdoorScenes 时以它为准；
 * 旧版本没有时保守判断：只有真实地区不同（看得见的地区不同，或两人都按地区分组且组号不同）才算异地。
 * 分组编号不同、场所不同或读数不同都不算确认异地。
 */
export function separateOutdoor(people) {
    const fn = weatherContext.hasSeparateOutdoorScenes;
    if (typeof fn === 'function') {
        try { return fn(Array.isArray(people) ? people : []) === true; } catch (err) { globalThis.console?.warn?.('[潮汐月信] 异地判断失败，按地区判断', err); }
    }
    const list = (Array.isArray(people) ? people : []).filter(p => p && typeof p === 'object' && p.hasFacts !== false);
    if (new Set(list.map(p => str(p.region)).filter(Boolean)).size > 1) return true;
    return new Set(list.filter(p => p.outdoorLocationKind === 'region').map(p => groupIdOf(null, p)).filter(Boolean)).size > 1;
}
/**
 * 日历天候只放一份室外天气的那一组：只有一组时就是它；多组但没有确认异地时取玩家所在组的读数
 * （确认同场的读数已由场景副本归一），全员并入一块。各组地点可能不同，不写共同地点，
 * 各人只在自己行上写自己的可见地点（ownSpot），不把别人的城市算到玩家头上。
 * 确认异地，或没有玩家记录且有多组时返回 null，按组分人显示。
 */
export function sharedGroup(groups, all) {
    if (groups.length === 1) return groups[0];
    if (groups.length < 2 || separateOutdoor(all)) return null;
    const base = groups.find(g => g.list.some(p => p.id === 'user'));
    return base ? { ...base, list: sortPeople(groups.flatMap(g => g.list)), loc: ['', ''], ownSpot: true } : null;
}
/**
 * 月历格子某一天的天气：只看这一天自己的名单，不用别的日子的分组。
 * 玩家当天有天气（含确认同场归一后的共同天气）就用玩家的；玩家有记录但没有天气时不借别人的；
 * 没有玩家记录时，只有一组、未确认异地且这组人没有各自明确的地点（如共同的 NOW 场景）才用这一组的天气，
 * 有明确地点的他人不借。
 */
export function dayWeather(data) {
    const all = Array.isArray(data?.people) ? data.people : [];
    if (!all.length) return '';
    const view = sceneLookup(all);
    const u = all.find(p => p && p.id === 'user') || null;
    const own = u ? str(view(u).weather) : '';
    if (own) return own;
    if (u && sceneFacts(all)(u)) return '';
    const groups = outdoorGroups(factPeople(data), all);
    if (groups.length !== 1 || separateOutdoor(all)) return '';
    const located = groups[0].list.some(p => { const v = view(p); return !!(str(v.region) || str(v.place) || p.outdoorLocationKind === 'region' || p.outdoorLocationKind === 'place'); });
    return located ? '' : str(groups[0].sky.weather);
}
/**
 * 月历格子显示的天气（只用于显示，不改数据）：先用 dayWeather（玩家的或确认共同的天气）。
 * 没有时，与天候详情取同一份：详情按 sharedGroup 只放一份室外天气（日期后的 nowSky），
 * 格子也画这一份，避免点开有天气、格子却空着。只有角色有地点（含城市、被开关隐藏的城市）不算确认异地，
 * 照样画同一份，来源写进 title。仍然不画：确认异地；多组且玩家没有天气；这份天气只属于配角/路人。
 * 只是显示层：dayWeather、细栏、状态栏与注入照旧不把角色的城市或天气算给玩家。
 * by：天气不是玩家所在组时写来源人名（只放进格子的 title），否则为空串。
 */
export function calendarWeather(data) {
    const own = dayWeather(data);
    const none = { weather: '', by: '' };
    if (own) return { weather: own, by: '' };
    const all = Array.isArray(data?.people) ? data.people : [];
    if (!all.length || separateOutdoor(all)) return none;
    const one = sharedGroup(outdoorGroups(factPeople(data), all), all);
    const weather = one ? str(one.sky.weather) : '';
    if (!weather) return none;
    if (one.list.some(p => p.id === 'user')) return { weather, by: '' };
    if (!one.list.some(p => p.id === 'character')) return none;
    const view = sceneLookup(all);
    const src = one.list.find(p => str(view(p).weather) === weather) || one.list.find(p => p.id === 'character');
    return { weather, by: str(src?.name) || (src?.id === 'character' ? '角色' : String(src?.id || '').replace(/^person:/, '')) };
}
/**
 * 按场景分组。场景副本（主线 sceneWeatherPeople，按完整名单 all 计算）已按来源把同组读数归一，这里不再改写：
 * 有室外分组编号的人同号即同一场景，不同号或另一方没有编号一律分开（异地同温不误合）。
 * 两边都没有编号时沿用旧规则：同一地区且读数不冲突才合并，没有地区时按场所比较，
 * 没有任何地点的人只有天气与温度完全相同才合并，没有地点且单日改过的人单独一组。
 * 温度按取整后的显示值比较。g.list 是原人物对象（校正用各人原值）；g.sky 取组内第一人（玩家优先）的副本读数；
 * g.loc = [全组共同的地区或空, 全组共同的场所或空]，不把别人的地点算到玩家头上。
 */
export function outdoorGroups(people, all = people) {
    const groups = [];
    const val = v => (v == null || v === '' ? null : v);
    const view = sceneLookup(all);
    for (const p of people) {
        const v = view(p);
        const region = str(v.sceneRegion) || str(v.region) || str(p.region), place = str(v.place);
        const sky = { weather: val(str(v.weather)), temperature: roundTemp(v.temperature), temperatureMin: roundTemp(v.temperatureMin), temperatureMax: roundTemp(v.temperatureMax) };
        const located = !!(region || place);
        const hasSky = sky.weather != null || sky.temperature != null;
        const solo = !located && !!(v.dayOverride || p.dayOverride);
        const gid = groupIdOf(v, p);
        const fits = g => {
            if (gid || g.gid) return gid === g.gid;
            if (solo || g.solo) return false;
            const keys = ['weather', 'temperature', 'temperatureMin', 'temperatureMax'];
            const fitSky = () => keys.every(k => g.sky[k] == null || sky[k] == null || g.sky[k] === sky[k]);
            if (g.region !== region) return false;
            if (!region && g.places[0] !== place) return false;
            if (!located) return hasSky && g.hasSky && keys.every(k => g.sky[k] === sky[k]);
            return fitSky();
        };
        const g = groups.find(fits);
        if (!g) { groups.push({ region, regions: [region], places: [place], sky, hasSky, solo, gid, list: [p] }); continue; }
        g.list.push(p);
        g.regions.push(region);
        g.places.push(place);
        // 有编号的组读数已由副本归一（含取消的日内范围），不再从别人补
        if (!gid) for (const k of Object.keys(sky)) if (g.sky[k] == null) g.sky[k] = sky[k];
        g.hasSky ||= hasSky;
    }
    const commonOf = list => (list.every(x => x === list[0]) ? list[0] : '');
    for (const g of groups) g.loc = [commonOf(g.regions), commonOf(g.places)];
    return groups;
}
const groupSpot = g => g.loc.filter(Boolean).join(' · ');
/**
 * 细栏与剧情状态栏只写当前场景的天气和温度，不带地区、场所或人名。
 * 旧宿主仍取玩家所在组的室外读数，不借其他场景的天气。
 */
export function barWeather(weather, settings = {}) {
    if (regionMode(weather)) {
        const [r] = regionRows(weather);
        if (!r) return [];
        const sky = regionSky(r, settings);
        const text = [str(sky.weather), tempCompact(sky.indoorTemperature, sky.temperature)].filter(Boolean).join(' · ');
        return text ? [{ id: r.id, text }] : [];
    }
    const g = outdoorGroups(factPeople(weather), weather?.people).find(x => x.list.some(p => p.id === 'user'));
    const text = g ? [str(g.sky.weather), tempPair(null, g.sky.temperature)].filter(Boolean).join(' · ') : '';
    return text ? [{ id: g.list.map(p => p.id).join(','), text }] : [];
}

// ---------- 天候按地区（宿主 weather.regions：当前、每月与单日快照都有） ----------
// 每行是一个地区（无人名），id 为宿主给的稳定不透明标识，校正时原样传回；未知地区为 region:scene。
// 有 regions 时只用它，不再看 people；旧宿主没有 regions 时沿用上面按人分组的写法
export const UNKNOWN_REGION = 'region:scene';
export const regionMode = w => !!w && typeof w === 'object' && Array.isArray(w.regions);
/** 只显示第一行当前场景：无效或标为隐藏时不从旧快照的后续行借数据。 */
export function regionRows(w) {
    const r = regionMode(w) ? w.regions[0] : null;
    return r && typeof r === 'object' && typeof r.id === 'string' && r.id && r.hasFacts !== false ? [r] : [];
}
/** 真实地区名：未知地区时为空串。天候面板始终显示地区名，供查看和校正。 */
export function regionRealName(r) {
    if (!r || r.id === UNKNOWN_REGION) return '';
    return str(r.name) || str(r.region);
}
/** 当前场景没有明确地区时，仍能查看并校正天气。 */
export function regionLabel(r) {
    return regionRealName(r) || '当前场景';
}
/** 地区读数：天气、室外温度、室温各按有效开关取（温度总开关关闭时都不取），关掉的不露出。 */
export function regionSky(r, settings = {}) {
    const t = outdoorTempOn(settings);
    return {
        weather: settings.weatherCondition !== false && wxLabel(r?.weather) ? wxLabel(r.weather) : null,
        temperature: t ? tempOf(r?.temperature) : null,
        temperatureMin: t ? roundTemp(r?.temperatureMin) : null,
        temperatureMax: t ? roundTemp(r?.temperatureMax) : null,
        indoorTemperature: indoorTempOn(settings) ? tempOf(r?.indoorTemperature) : null,
    };
}
/** 场所与房间已撤掉：不再显示，始终为空串（旧数据保留在宿主，不在界面露出）。 */
export function regionSpot() {
    return '';
}
/** 月历格子只画当前场景的天气，与天候详情取同一行。 */
export function regionCalendarWeather(data, settings = {}) {
    const [r] = regionRows(data);
    return { weather: r ? str(regionSky(r, settings).weather) : '', by: '' };
}

// ---------- 更新提示（检查与刷新逻辑由主线负责；这里只负责告诉用户） ----------
// 扩展抽屉与设置页共用的简短提示；未知状态不显示
export const UPDATE_HINTS = {
    available: '潮汐月信有新版本，可到酒馆“管理扩展”里更新。',
    waiting: '潮汐月信已更新，生成结束后自动刷新。',
    pending: '潮汐月信已更新，刷新后生效。',
};
function toast(kind, text, timeOut) {
    try {
        const t = globalThis.toastr;
        if (typeof t?.[kind] === 'function') { t[kind](text, '潮汐月信', { timeOut, preventDuplicates: true }); return; }
    } catch { /* 提示失败不影响流程 */ }
    globalThis.console?.info?.('[潮汐月信]', text);
}
// 同一时间只开一个确认弹窗；期间再次请求的回调挂到同一结果上，各自只执行一次
let updateAsk = null;
const UPDATE_TITLE = '潮汐月信有新版本';
const UPDATE_BODY = '可在酒馆「管理扩展」里更新潮汐月信。';
const UPDATE_MANUAL = '请打开酒馆的「管理扩展」更新潮汐月信。';
function updateContext() {
    try { return globalThis.SillyTavern?.getContext?.() || null; } catch { return null; }
}
function popupResult(result) {
    if (result && typeof result === 'object' && !Array.isArray(result)) {
        if (Object.hasOwn(result, 'result')) result = result.result;
        else if (Object.hasOwn(result, 'value')) result = result.value;
    }
    return result;
}
function updateConfirmed(result, ctx = updateContext()) {
    result = popupResult(result);
    if (result === true) return true;
    const pr = ctx?.POPUP_RESULT;
    if (result == null || result === false || result === 0) return false;
    const bad = [pr?.NEGATIVE, pr?.CANCELLED, pr?.CANCEL, pr?.CLOSED].filter(v => v != null);
    if (bad.some(v => result === v)) return false;
    const yes = [pr?.AFFIRMATIVE, pr?.OK, 1].filter(v => v != null);
    if (yes.some(v => result === v)) return true;
    return typeof result === 'string' && /^(?:affirmative|ok|yes|true)$/i.test(result.trim());
}
/** 只在玩家明确确认后点击宿主已核实的 #extensions_details 入口；不猜宿主函数，不点 .btn_update，不自动安装。 */
export function openExtensionsManager() {
    try {
        const doc = globalThis.document;
        const entry = doc?.getElementById?.('extensions_details') || doc?.querySelector?.('#extensions_details') || null;
        if (!entry || entry.disabled === true || entry.getAttribute?.('aria-disabled') === 'true' || typeof entry.click !== 'function') return false;
        if (entry.getAttribute?.('aria-expanded') === 'true' || (entry.tagName === 'DETAILS' && entry.open === true)) return true;
        entry.click();
        return true;
    } catch { return false; }
}
function managerFallback() {
    toast('info', UPDATE_MANUAL, 6000);
}
/**
 * status：available=发现新版（原生确认窗，只提醒，不安装；仅确认后关闭窗再打开管理扩展）；
 * waiting=已更新，等生成结束后刷新；confirm=有草稿或编辑，用酒馆原生弹窗确认。
 * 只有点“立即刷新”才调用 onReload，关闭/取消/异常都调用 onLater。
 * 返回 Promise：available 在真正显示或退回短提示时为 true，失效/跳过为 false。
 */
export function notifyUpdate(status, onReload, onLater, meta) {
    if (status === 'available') return askAvailable(meta || {});
    if (status === 'waiting') { toast('info', UPDATE_HINTS.waiting, 4000); return Promise.resolve(); }
    if (status !== 'confirm') return Promise.resolve();
    let done = false;
    const once = choice => {
        if (done) return choice;
        done = true;
        const fn = choice === 'reload' ? onReload : onLater;
        try { if (typeof fn === 'function') fn(); } catch (err) { globalThis.console?.error?.('[潮汐月信] 更新回调失败', err); }
        return choice;
    };
    if (!updateAsk) updateAsk = askReload().finally(() => { updateAsk = null; });
    return updateAsk.then(once, () => once('later'));
}
function availableBox(doc, isCurrent) {
    const box = doc.createElement('div');
    box.className = 'rc-root rc-update-available';
    const title = doc.createElement('b');
    title.textContent = UPDATE_TITLE;
    const p = doc.createElement('p');
    p.textContent = UPDATE_BODY;
    box.appendChild(title);
    box.appendChild(p);
    return box;
}
function askAvailable(meta) {
    let stale = false;
    const isCurrent = () => {
        if (stale) return false;
        if (typeof meta.isCurrent === 'function') {
            try { if (meta.isCurrent() === false) return false; } catch { return false; }
        }
        return true;
    };
    const shown = () => { try { return meta.onShown ? meta.onShown() !== false : true; } catch { return false; } };
    const skip = () => { try { meta.onSkipped?.(); } catch { /* 忽略 */ } return false; };
    const manual = () => { managerFallback(); return true; };
    const shortFallback = () => { toast('info', UPDATE_HINTS.available + '不会自动安装。', 6000); return true; };
    const ctx = updateContext();
    const doc = globalThis.document;
    if (!isCurrent()) return Promise.resolve(skip());
    const fallback = () => { shortFallback(); return shown(); };
    if (!ctx || typeof ctx.Popup !== 'function' || !ctx.POPUP_TYPE || !doc?.createElement) {
        if (!isCurrent()) return Promise.resolve(skip());
        return Promise.resolve(fallback());
    }
    let popup;
    try {
        const box = availableBox(doc, isCurrent);
        const type = ctx.POPUP_TYPE.CONFIRM ?? ctx.POPUP_TYPE.TEXT;
        popup = new ctx.Popup(box, type, '', { okButton: '前往管理扩展', cancelButton: '知道了' });
        box.addEventListener?.('click', () => {
            try { if (!isCurrent()) stale = true; } catch { stale = true; }
        }, true);
    } catch (err) {
        globalThis.console?.warn?.('[潮汐月信] 更新可用弹窗不可用，改用短提示', err);
        if (!isCurrent()) return Promise.resolve(skip());
        return Promise.resolve(fallback());
    }
    let shownResult;
    try { shownResult = popup.show(); }
    catch (err) {
        globalThis.console?.warn?.('[潮汐月信] 更新可用弹窗不可用，改用短提示', err);
        if (!isCurrent()) return Promise.resolve(skip());
        return Promise.resolve(fallback());
    }
    if (!isCurrent()) {
        try { popup.completeCancelled?.(); } catch { /* 忽略 */ }
        return Promise.resolve(skip());
    }
    try { meta.onPopup?.(popup); } catch { /* 忽略 */ }
    const marked = shown();
    let settled = false;
    const failed = err => {
        if (settled) return;
        settled = true;
        globalThis.console?.warn?.('[潮汐月信] 更新可用弹窗不可用，改用短提示', err);
        if (isCurrent()) shortFallback();
    };
    const finish = result => {
        if (settled) return;
        settled = true;
        if (!isCurrent()) return;
        if (updateConfirmed(result, ctx)) {
            if (!isCurrent()) return;
            let opened = false;
            try { opened = typeof meta.openManager === 'function' ? meta.openManager() === true : openExtensionsManager(); }
            catch { opened = false; }
            if (!opened) managerFallback();
        }
    };
    const closed = () => { try { meta.onClosed?.(); } catch { /* 忽略 */ } };
    Promise.resolve(shownResult).then(result => { finish(result); closed(); }, err => { failed(err); closed(); });
    return Promise.resolve(marked);
}
async function askReload() {
    let ctx = null;
    try { ctx = globalThis.SillyTavern?.getContext?.() || null; } catch { ctx = null; }
    const doc = globalThis.document;
    if (!ctx || typeof ctx.Popup !== 'function' || !ctx.POPUP_TYPE || !doc?.createElement) {
        toast('warning', '潮汐月信更新完成，刷新后生效。请保存好内容后手动刷新页面。', 8000);
        return 'later';
    }
    try {
        const box = doc.createElement('div');
        box.className = 'rc-root rc-update-ask';
        const title = doc.createElement('b');
        title.textContent = '潮汐月信更新完成，刷新后生效';
        const p = doc.createElement('p');
        p.textContent = '现在有草稿或未完成的编辑，立即刷新可能丢失未保存的内容。';
        box.appendChild(title);
        box.appendChild(p);
        const type = ctx.POPUP_TYPE.CONFIRM ?? ctx.POPUP_TYPE.TEXT;
        const popup = new ctx.Popup(box, type, '', { okButton: '立即刷新', cancelButton: '稍后刷新' });
        const result = await popup.show();
        const yes = ctx.POPUP_RESULT?.AFFIRMATIVE ?? 1;
        return result === yes ? 'reload' : 'later';
    } catch (err) {
        globalThis.console?.warn?.('[潮汐月信] 刷新确认弹窗不可用，视作稍后刷新', err);
        toast('warning', '潮汐月信更新完成，刷新后生效。请在方便时手动刷新页面。', 8000);
        return 'later';
    }
}

// ---------- 挂载 ----------

export function mountUI(api) {
    const doc = globalThis.document;
    if (!doc || !api) throw new Error('潮汐月信: mountUI 需要 document 与 api');

    const ui = {
        open: false, tab: 'calendar', view: null, selected: null, editing: null, confirmDel: null,
        busy: false, msg: '', pregResult: null, onboardHidden: false, destroyed: false,
        hostError: '', errors: {}, folds: new Set(),
        anchor: null, conn: null, confirmConn: null,
        // where：inline=扩展设置抽屉内嵌；popup=酒馆原生 Popup（不可用时退回自建弹层）
        where: 'popup', scrollTo: false, ob: null, notice: '', obNativeFailed: false,
        // 宿主推送状态的次数（hostRefresh）；操作结束时据此判断是否已拿到新状态
        pushSeq: 0,
    };
    let state = null;
    // 只在 change 时保存的输入框（oninput 草稿另有状态检查）；用于 hasUnsavedWork
    const commitOnChange = new WeakSet();
    let bar = null, overlay = null, wand = null, drawer = null, popup = null, obPopup = null, pregnancyNoticeLayer = null, pregnancyNoticeTimer = null;

    function el(tag, attrs, ...kids) {
        const n = doc.createElement(tag);
        if (typeof attrs?.onchange === 'function' && typeof attrs.oninput !== 'function') commitOnChange.add(n);
        // 控件记住建出它时的周期作用域：旧页面的输入框在换人设/档案/聊天后才触发 change 时，按旧作用域判定，写入会被丢弃
        let born;
        for (const [k, v] of Object.entries(attrs || {})) {
            if (v == null || v === false) continue;
            if (k === 'class') n.className = v;
            else if (k === 'text') n.textContent = String(v);
            else if (k === 'value') n.value = String(v);
            else if (k === 'checked') n.checked = !!v;
            else if (k.startsWith('on') && typeof v === 'function') {
                born ??= cycleToken();
                n.addEventListener(k.slice(2), e => {
                    const prev = ui.eventToken;
                    ui.eventToken = born;
                    try { return v(e); } finally { ui.eventToken = prev; }
                });
            }
            else n.setAttribute(k, v === true ? '' : String(v));
        }
        for (const c of kids.flat(3)) {
            if (c == null || c === false) continue;
            n.appendChild(typeof c === 'string' || typeof c === 'number' ? doc.createTextNode(String(c)) : c);
        }
        return n;
    }
    const byId = id => (doc.getElementById ? doc.getElementById(id) : null);
    const errText = err => err?.message || String(err);

    // 出错时既写控制台也给可见提示，避免点击后“无反应”
    const toasted = new Set();
    function report(where, err) {
        const text = `${where}失败：${errText(err)}`;
        globalThis.console?.error?.('[潮汐月信]', where, err);
        if (!toasted.has(text)) {
            toasted.add(text);
            try { globalThis.toastr?.error?.(text + '（详情见控制台 [潮汐月信]）', '潮汐月信', { preventDuplicates: true }); } catch { /* 提示失败不影响渲染 */ }
        }
        return text;
    }

    const q = (root, cls) => root?.querySelector?.('.' + cls) || null;
    const connected = n => !!n && (n.isConnected ?? !!doc.documentElement?.contains?.(n));
    const clear = n => { if (n) n.replaceChildren ? n.replaceChildren() : (n.textContent = ''); };

    // 酒馆原生弹窗：运行时从 SillyTavern.getContext() 取 Popup / POPUP_TYPE，不静态导入宿主模块
    function nativeApi() {
        try {
            const ctx = globalThis.SillyTavern?.getContext?.();
            if (ctx && typeof ctx.Popup === 'function' && ctx.POPUP_TYPE) return ctx;
        } catch (err) { globalThis.console?.warn?.('[潮汐月信] 读取酒馆弹窗接口失败', err); }
        return null;
    }
    // 把 HTMLElement 内容交给原生 Popup；关闭（含 Esc 与我们主动关闭）后调用 onClosed(rec)
    // contained：仅主面板使用。关闭宿主的 allowVerticalScrolling（否则 .popup-content 会再出一条外层滚动条），
    // 并从对话框到面板整条链加同一专用类，交给 CSS 做全链限高禁滚、只有 .rc-body 滚。引导/说明/其他弹窗不受影响。
    function openNative(content, onClosed, options = {}) {
        const ctx = nativeApi();
        if (!ctx) return null;
        const contained = options?.contained === true;
        const host = el('div', { class: 'rc-root rc-popup' }, content);
        const type = ctx.POPUP_TYPE.TEXT ?? ctx.POPUP_TYPE.DISPLAY;
        const p = new ctx.Popup(host, type, '', { okButton: false, cancelButton: false, wide: true, leftAlign: true, allowVerticalScrolling: !contained, animation: 'fast' });
        const addClass = node => {
            if (!node) return;
            const names = new Set(String(node.className || '').split(/\s+/).filter(Boolean));
            names.add('rc-native-contained');
            node.className = [...names].join(' ');
        };
        const tagContained = () => {
            if (!contained) return;
            const chain = new Set([host, p.dlg]);
            // 只标宿主到对话框这一条链，遇到 p.dlg 就停，绝不标到酒馆根或其它弹窗。
            for (let n = host.parentNode; n && n !== doc.body && n !== doc.documentElement; n = n.parentNode) {
                chain.add(n);
                if (n === p.dlg) break;
            }
            for (const node of chain) { try { addClass(node); } catch { /* 样式打标失败不影响打开 */ } }
        };
        tagContained();
        const rec = { p, host, closing: false, byUs: false };
        let shown;
        try { shown = p.show(); } catch (err) {
            try { p.dlg?.remove?.(); } catch { /* 清理失败不影响退路 */ }
            throw err;
        }
        tagContained(); // 真实宿主可能在 show() 时才把内容接进对话框，这里再补一次

        const done = () => { rec.closing = true; onClosed(rec); };
        Promise.resolve(shown).then(done, err => { rec.error = err; report('原生弹窗', err); done(); });
        return rec;
    }
    function closeNative(rec) {
        if (!rec || rec.closing) return;
        rec.closing = true; rec.byUs = true;
        try {
            const r = typeof rec.p.completeCancelled === 'function' ? rec.p.completeCancelled() : rec.p.complete(null);
            Promise.resolve(r).catch(err => report('关闭弹窗', err));
        } catch (err) {
            report('关闭弹窗', err);
            try { rec.p.dlg?.remove?.(); } catch { /* 忽略 */ }
        }
    }
    // 只换容器里的 .rc-sheet：保留外层节点与焦点；面板按页签各记滚动位置
    function placeSheet(container, sheet) {
        const old = q(container, 'rc-sheet');
        const prevScroll = q(container, 'rc-body')?.scrollTop || 0;
        const oldTab = old?.getAttribute?.('data-tab') || null;
        const newTab = sheet.getAttribute?.('data-tab') || null;
        ui.scroll ??= {};
        if (oldTab) ui.scroll[oldTab] = prevScroll;
        if (ui.calendarStart && newTab === 'calendar') ui.scroll.calendar = 0;
        // 切页时只保留页签上的焦点，不把焦点套到另一页的同序号控件上；换了编辑档案时只保留档案选择上的焦点
        const ownerSame = (old?.getAttribute?.('data-owner') ?? null) === (sheet.getAttribute?.('data-owner') ?? null);
        const scopeSame = (old?.getAttribute?.('data-scope') ?? null) === (sheet.getAttribute?.('data-scope') ?? null);
        // 作用域变了时不还原文字输入的焦点与选区（编辑内容不交给新档案）；开关、按钮照常
        const sameOwner = ownerSame && (scopeSame || !isField(doc.activeElement));
        const inHead = !!q(old, 'rc-head')?.contains?.(doc.activeElement);
        const inOwner = !!q(old, 'rc-owner')?.contains?.(doc.activeElement);
        const fk = (oldTab === newTab && (sameOwner || inOwner)) || inHead ? focusKey(old) : null;
        const prevAnn = old && sheet.getAttribute?.('data-tab') === old.getAttribute?.('data-tab') ? q(old, 'rc-ann')?.scrollTop : null;
        const oldDrawer = q(old, 'rc-day-drawer'), newDrawer = q(sheet, 'rc-day-drawer');
        const oldInnerScroll = oldDrawer && newDrawer && oldDrawer.getAttribute('data-drawer-key') === newDrawer.getAttribute('data-drawer-key')
            ? q(oldDrawer, 'rc-drawer-fields')?.scrollTop : null;
        if (old && old.parentNode) { old.parentNode.insertBefore(sheet, old); old.remove(); }
        else container.appendChild(sheet);
        const body = q(sheet, 'rc-body');
        if (body) body.scrollTop = newTab ? (ui.scroll[newTab] || 0) : prevScroll;
        if (prevAnn != null && q(sheet, 'rc-ann')) q(sheet, 'rc-ann').scrollTop = prevAnn;
        if (oldInnerScroll != null) { const nf = q(newDrawer, 'rc-drawer-fields'); if (nf) nf.scrollTop = oldInnerScroll; }
        restoreFocus(sheet, fk);
    }

    // 备用弹层（仅在酒馆原生 Popup 不可用时）：原生 dialog.showModal，不支持时退回固定定位
    function showLayer(node, onCancel, onClosed) {
        node.addEventListener('cancel', e => { e.preventDefault?.(); onCancel(); });
        node.addEventListener('close', () => onClosed());
        doc.body.appendChild(node);
        let modal = false;
        if (typeof node.showModal === 'function') {
            try { if (!node.open) node.showModal(); modal = true; } catch (err) { globalThis.console?.warn?.('[潮汐月信] showModal 不可用，改用普通弹层', err); }
        }
        if (!modal) {
            node.setAttribute('open', '');
            node.className += ' rc-fallback';
        }
        return node;
    }
    function hideLayer(node) {
        if (!node) return;
        try { if (node.open && typeof node.close === 'function') node.close(); } catch { /* 已关闭 */ }
        node.remove();
    }
    const FOCUSABLE = 'input,select,textarea,button,summary';
    function focusKey(root) {
        const a = doc.activeElement;
        if (!a || !root?.contains?.(a) || !root.querySelectorAll) return null;
        const i = [...root.querySelectorAll(FOCUSABLE)].indexOf(a);
        if (i < 0) return null;
        let start = null, end = null;
        try { start = a.selectionStart; end = a.selectionEnd; } catch { /* 日期等输入框不支持选区 */ }
        return { i, tag: a.tagName, label: a.getAttribute?.('aria-label') ?? null, start, end };
    }
    function restoreFocus(root, key) {
        if (!key || !root?.querySelectorAll) return;
        const n = [...root.querySelectorAll(FOCUSABLE)][key.i];
        if (!n || n.tagName !== key.tag || (n.getAttribute?.('aria-label') ?? null) !== key.label) return;
        try { n.focus({ preventScroll: true }); } catch { return; }
        try { if (key.start != null) n.setSelectionRange(key.start, key.end); } catch { /* 忽略 */ }
    }

    // 操作串行执行：设置写入（queue）在忙时排队，不丢；其他操作忙时给出可见提示
    // 宿主在写入时会推送新状态（hostRefresh）：操作进行中只收下状态、不立即重绘，结束时用这份状态重绘一次，
    // 不再额外 getState；宿主没有推送（旧宿主、写入失败）时照旧重新读取。排队中还有后续操作时，中间那次不重绘
    let pending = 0, chain = Promise.resolve();
    function act(fn, okMsg = '', options = {}) {
        const { queue = false, onError = null, onSuccessDraw = null, scope = null } = options || {};
        if (pending && !queue) { ui.msg = '上一步还在处理，请稍后再点。'; refresh(); return Promise.resolve(); }
        const idle = pending === 0;
        pending++;
        ui.busy = true;
        const run = async () => {
            const seq = ui.pushSeq;
            let ok = false;
            try {
                await fn();
                ui.msg = okMsg;
                ok = true;
            } catch (err) {
                const failMsg = '出错了：' + (err?.message || String(err));
                if (typeof onError === 'function') { try { onError(err, failMsg); } catch { /* 局部提示异常不影响收尾 */ } }
                else ui.msg = failMsg;
                if (!ui.open) ui.notice = ui.msg || failMsg; // 面板未打开时在扩展设置里就地显示
                globalThis.console?.error?.('[潮汐月信]', err);
            } finally {
                pending--;
                ui.busy = pending > 0;
                if (!ui.destroyed) {
                    if (ok && typeof onSuccessDraw === 'function' && ui.open && ui.tab === 'calendar' && (!scope || scope === wxScope(state))) {
                        clearPushWait();
                        try {
                            if (ui.pushSeq === seq) {
                                const fresh = api.getState();
                                if (!fullState(fresh)) { refresh(); return; }
                                readState(fresh);
                            }
                            if (scope && scope !== wxScope(state)) draw();
                            else onSuccessDraw();
                        } catch (err) { report('更新日历', err); refresh(); }
                    } else if (!ok || ui.pushSeq === seq) { clearPushWait(); refresh(); }
                    else if (pending === 0 || ui.msg) { clearPushWait(); draw(); }
                    // 还有排队的写入且无提示：留给最后一步重绘（推送等待计时仍兜底）
                }
            }
        };
        chain = idle ? run() : chain.then(run);
        return chain;
    }
    // 本次操作开始后宿主推送过的最新状态；没有推送时才向宿主读取（切换模式、档案后的确认）
    const latestSince = seq => (ui.pushSeq !== seq && state ? state : api.getState());
    const S = () => state?.settings || {};
    // 剧情纪年与时刻（宿主 storyDateLabel / storyTime）：有原文时优先显示；内部计算用的年份不当真实年份露出，也不配星期
    const dateLabel = () => str(state?.storyDateLabel);
    const dateEstimated = () => state?.dateEstimated === true;
    const storyTime = () => str(state?.storyTime);
    const fictional = date => !!dateLabel() || (DATE_RE.test(String(date ?? '')) && +String(date).slice(0, 4) < 1000);
    const wkOf = date => (fictional(date) ? '' : weekday(date));
    // 完整日期：公历照旧 2025-03-10；纪年或小年份写成 417年6月15日
    const fullDate = date => (!DATE_RE.test(String(date ?? '')) ? '' : fictional(date) ? `${+date.slice(0, 4)}年${shortDate(date)}` : date);
    // 开场没写年份时剧情日用内部参考年计算：由它推出的日期（预产期、受孕日、自动经期起点）只写月日，不露出内部年份；手填日期不受影响
    const hiddenYear = () => state?.dateEstimated === true && state?.dateYearKnown === false;
    const derivedDate = date => (!DATE_RE.test(String(date ?? '')) ? '' : hiddenYear() ? shortDate(date) : fullDate(date));
    // 短日期：月日，公历再带星期
    const dayText = date => [shortDate(date), wkOf(date)].filter(Boolean).join(' ');
    const withTime = text => [text, storyTime()].filter(Boolean).join(' ');
    const C = () => state?.cycle || {};
    // 周期模式：进阶模式（settings.advancedMode===true）与 ABO 模式（settings.aboMode===true）平级，同时只开一个；都关是常规，只有玩家的常规周期。
    // 进阶：角色档案 + 常规/自定义；ABO：角色档案 + 直接编辑 ABO（宿主把 cycle.kind 与各档案 kind 投影为 'abo'）。
    // 旧存档进阶开着且没有 aboMode 字段（undefined）时，周期类型仍是常规/自定义/ABO 三选一
    const aboOnlyOf = st => st?.settings?.aboMode === true && aboReady();
    const advOf = st => st?.settings?.advancedMode === true && !aboOnlyOf(st);
    const legacyMixOf = st => advOf(st) && st?.settings?.aboMode === undefined;
    const multiOf = st => advOf(st) || aboOnlyOf(st);
    const adv = () => advOf(state);
    const aboOnly = () => aboOnlyOf(state);
    // 双人档案（宿主 state.cycleProfiles）：进阶或 ABO 模式开启、宿主能切换编辑对象、且当前单张角色卡可用时才出现；群聊、无卡、旧宿主只有玩家
    const profiles = () => (state?.cycleProfiles && typeof state.cycleProfiles === 'object' ? state.cycleProfiles : null);
    const dual = () => multiOf(state) && typeof api.selectCycleOwner === 'function' && profiles()?.character?.available === true;
    const ownerOf = st => (multiOf(st) && st?.cycleOwner === 'character' && st?.cycleProfiles?.character?.available === true ? 'character' : 'user');
    const isChar = () => ownerOf(state) === 'character';
    const rawName = id => str(profiles()?.[id]?.name);
    // 档案显示名：两人同名（或缺名）时带身份，“玩家（小雪）”“角色（小雪）”，两栏不混
    function profileName(id) {
        const n = rawName(id), role = id === 'character' ? '角色' : '玩家';
        if (!n) return role;
        return n === rawName(id === 'character' ? 'user' : 'character') ? `${role}（${n}）` : n;
    }
    // 档案名只在双人档案时出现；只有玩家时界面与原来一样不带名字
    const ownerTag = () => (dual() ? profileName(ownerOf(state)) : '');
    // 档案是否开启：角色默认关闭，只认明确开启；玩家沿用原来的缺省开启
    const profileOn = (id, cycle) => (id === 'character' ? cycle?.enabled === true : cycle?.enabled !== false);
    const pOf = id => profiles()?.[id] || null;
    /**
     * 细栏、剧情状态栏显示的周期：不随编辑对象切换。玩家开着就是玩家的（不带名）；
     * 进阶模式下玩家关闭时才显示已开启的当前角色（带名）；进阶模式关闭或旧宿主沿用顶层 cycleInfo。
     */
    function shownProfile() {
        const none = { info: null, cycle: {}, name: '', owner: 'user' };
        if (!multiOf(state) || !profiles()) return { info: state?.cycleInfo || null, cycle: C(), name: '', owner: 'user' };
        const u = pOf('user'), ch = pOf('character');
        if (u && profileOn('user', u.cycle)) return { info: u.cycleInfo || null, cycle: u.cycle || {}, name: '', owner: 'user' };
        if (dual() && profileOn('character', ch?.cycle) && ch.cycleInfo) return { info: ch.cycleInfo, cycle: ch.cycle, name: profileName('character'), owner: 'character' };
        return none;
    }
    // 月历：两份都开时跟随正在编辑的档案并标名；只开一份就显示那一份；两人的标记不混在一起
    function calendarProfile() {
        if (!dual()) return shownProfile();
        const on = ['user', 'character'].filter(id => profileOn(id, pOf(id)?.cycle));
        const id = on.length === 2 ? ownerOf(state) : on[0];
        if (!id) return { info: null, cycle: {}, name: '', owner: 'user' };
        const p = pOf(id);
        return { info: p.cycleInfo || null, cycle: p.cycle || {}, name: on.length === 2 || id === 'character' ? profileName(id) : '', owner: id, both: on.length === 2 };
    }
    // 当前孕期：宿主 cycleInfo.pregnancy 优先；只有剧情识别结果时按未知孕龄，只说已怀孕
    const pregOf = (info, cycle = C()) => (info?.pregnancy && typeof info.pregnancy === 'object' ? info.pregnancy : storyPreg(cycle) ? { ageKind: 'unknown' } : null);
    // 提前几天告诉角色下次经期：缺省 3，0 不提前，整数 0..90（与 cycle.js 一致）
    const noticeDays = (cycle = C()) => { const n = cycle?.periodNoticeDays; return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(90, Math.round(n))) : 3; };
    const setS = patch => act(() => api.updateSettings(patch), '', { queue: true });
    // 周期作用域：聊天（weatherChatKey）+ 人设（personaKey：宿主 cycleSchemeScope 含聊天、人设、档案与角色卡；旧宿主退回人设名）
    // + 编辑档案 + 进阶/ABO 模式。写入绑定点击时（或控件建出时）的作用域，排队期间任一变化就不再写，免得旧改动落到另一份档案或另一种模式上
    const scopeOf = st => JSON.stringify([st && typeof st === 'object' ? wxScope(st) : null, personaKey(st), ownerOf(st), advOf(st), aboOnlyOf(st)]);
    const cycleToken = () => scopeOf(state);
    const STALE_CYCLE = '档案已切换，这次修改没有保存，请重新操作。';
    function guardCycle(fn) {
        const token = ui.eventToken ?? cycleToken();
        return () => { if (cycleToken() !== token) throw new Error(STALE_CYCLE); return fn(); };
    }
    // 周期相关的直接调用（模板、模式、起始日、登记、结束、验孕、方案）同样受作用域保护
    const actC = (fn, okMsg, opts) => act(guardCycle(fn), okMsg, opts);
    const setC = patch => act(guardCycle(() => api.updateCycle(patch)), '', { queue: true });
    const weatherOn = () => S().enabled !== false && S().weatherEnabled !== false;

    // 提示词视图：只读宿主真实结果，失败返回 null。owner 只在双人档案时传，查询那份档案不改变编辑对象
    function promptView(kind, mode, owner) {
        try {
            if (typeof api.getPromptView !== 'function') return null;
            return (owner ? api.getPromptView(kind, mode, owner) : api.getPromptView(kind, mode)) || null;
        } catch (err) { report('读取提示词', err); return null; }
    }
    // 各项当前模式与写入方式；切换后重读宿主状态确认已写入
    const MODE_IO = {
        date: { read: st => st?.settings?.dateMode || 'notice', write: m => api.updateSettings({ dateMode: m }) },
        cycle: { read: st => st?.cycle?.mode ?? 'notice', write: m => api.updateCycle({ mode: m }) },
        anniversaries: { read: st => st?.settings?.anniversaries?.mode ?? 'notice', write: m => api.updateSettings({ anniversaries: { ...(S().anniversaries || {}), mode: m } }) },
        weather: { read: st => st?.settings?.weatherMode || 'notice', write: m => api.updateSettings({ weatherMode: m }) },
    };
    function switchMode(kind, m, label) {
        return (kind === 'cycle' ? actC : act)(async () => {
            const seq = ui.pushSeq;
            await MODE_IO[kind].write(m);
            const fresh = await latestSince(seq);
            if (fresh && typeof fresh === 'object') state = fresh;
            if (MODE_IO[kind].read(fresh) !== m) throw new Error(`切换到“${label}”未写入，请重试`);
        }, `已切换为“${label}”`, { queue: true });
    }
    const customEmpty = (kind, mode) => mode === 'custom' && !promptView(kind, 'custom')?.template;
    const CUSTOM_EMPTY = '自定义模板未填写，本项暂不发送。';

    function openPanel(tab, where = 'popup') {
        // 酒馆收起抽屉不一定会关闭内嵌面板。通用入口每次都从月历顶部打开，刷新与切页仍保留位置。
        if (!tab) tab = 'calendar';
        if (!ui.open || tab !== ui.tab) { closeCalSheetState(); ui.cardBday = null; }
        ui.calendarStart = tab === 'calendar' && !ui.focusWeather;
        if (ui.calendarStart && ui.scroll) ui.scroll.calendar = 0;
        ui.open = true;
        ui.where = where === 'inline' ? 'inline' : 'popup';
        if (ui.where === 'inline') ui.scrollTo = true;
        if (tab && tab !== ui.tab) closeStoryPick();
        if (tab) { ui.tab = tab; ui.back = null; }
        refresh();
    }
    function closePanel() {
        const inlineFocus = ui.where === 'inline' && !!q(drawer, 'rc-inline')?.contains?.(doc.activeElement);
        ui.open = false;
        ui.msg = '';
        ui.editing = null; ui.confirmDel = null;
        ui.conn = null; ui.confirmConn = null; ui.modelDrafts = {}; ui.smartLimitDraft = undefined; // 关闭面板即丢弃未保存的连接和识别参数草稿
        ui.folds.delete('smart-limits');
        ui.anchor = null; ui.storyPick = null; ui.storyAsk = false; ui.pregResult = null; ui.pregReg = null; ui.pregEnd = false; ui.discOpen = false; ui.scheme = null; ui.specialAsk = null; ui.personaBday = null; ui.aboSupDays = undefined; // 收起小月历；验孕棒结果与孕周草稿不跨次保留
        ui.wEdit = null; ui.wDay = null; ui.wHist = null; ui.monthCache = null; ui.focusWeather = false; ui.back = null;
        ui.cardBday = null; ui.promptEditOpen?.clear?.(); closeCalSheetState(); clearFirstStartHl();
        cancelPanelReveal();
        resetDayFlowState();
        refresh();
        // 内嵌面板收起后把焦点交还给抽屉按钮，不滚动页面
        if (inlineFocus) { try { q(drawer, 'rc-open-main')?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ } }
    }

    // ---------- 小组件 ----------
    function toggle(label, checked, onChange, hint, aria = null, disabled = false) {
        return el('label', { class: 'rc-switch' + (disabled ? ' rc-disabled' : ''), 'aria-disabled': disabled ? 'true' : null },
            el('input', { type: 'checkbox', checked, disabled, 'aria-label': aria, onchange: e => onChange(!!e.target.checked) }),
            el('span', { class: 'rc-switch-track', 'aria-hidden': 'true' }),
            el('span', { class: 'rc-switch-text', text: label }),
            hint ? el('small', { class: 'rc-hint', text: hint }) : null);
    }
    function field(label, control, cls = '') {
        return el('label', { class: 'rc-field' + (cls ? ' ' + cls : '') }, el('span', { class: 'rc-field-label', text: label }), control);
    }
    // 可多选的小按钮：用 aria-pressed 表示选中
    function pressBtn(text, on, onClick, title) {
        const b = btn(text, onClick, on ? 'rc-on' : '', title);
        b.setAttribute('aria-pressed', String(!!on));
        return b;
    }
    // 分段选择点下即在原地标出选中（只改这一组按钮的选中样式），不等写入与重绘；
    // 写入被拒、未生效或出错时，随后的重绘按宿主状态改回
    function markPicked(b) {
        const g = b?.parentNode;
        if (!g?.children) return;
        for (const x of g.children) {
            if (x.getAttribute?.('role') !== 'radio') continue;
            const on = x === b, cls = ` ${x.className || ''} `.replace(' rc-on ', ' ');
            x.className = (on ? cls + 'rc-on' : cls).trim().replace(/\s+/g, ' ');
            x.setAttribute('aria-checked', String(on));
        }
    }
    // 跟随主题的内嵌单选（分段按钮），代替会弹出系统底部面板的原生下拉。
    // 点下即在原地标出选中；组上记着最近一次点选（rcPicked），再点同一项不重复写入，
    // 连续快点改回原值也照样写入（调用方不再自行比较旧值）
    function segPick(value, options, onPick, label, cls = '') {
        const g = el('div', { class: 'rc-seg' + (cls ? ' ' + cls : ''), role: 'radiogroup', 'aria-label': label },
            (Array.isArray(options) ? options : Object.entries(options)).map(([k, t]) => {
                const on = k === value;
                const b = btn(t, () => {
                    const cur = g.rcPicked;
                    if (k === cur) return;
                    markPicked(b);
                    g.rcPicked = k;
                    onPick(k, t);
                }, on ? 'rc-on' : '');
                b.setAttribute('role', 'radio');
                b.setAttribute('aria-checked', String(on));
                return b;
            }));
        g.rcPicked = value;
        return g;
    }
    // 年月日紧凑输入（一行，数字键盘），代替系统日期框；p={y,m,d} 由调用方保存，输入只改草稿不重建
    function ymdInputs(p, onInput, label = '日期') {
        const part = (k, name, max) => el('input', { class: 'rc-input rc-ymd-' + k, type: 'text', inputmode: 'numeric', maxlength: String(max), 'aria-label': name, placeholder: name, value: p[k] ?? '',
            oninput: e => {
                const v = String(e.target.value ?? '').replace(/\D/g, '').slice(0, max);
                if (v !== e.target.value) e.target.value = v;
                p[k] = v;
                p.touched = true;
                onInput?.();
            } });
        return el('div', { class: 'rc-ymd', role: 'group', 'aria-label': label },
            part('y', '年', 4), el('span', { class: 'rc-ymd-sep', text: '-' }),
            part('m', '月', 2), el('span', { class: 'rc-ymd-sep', text: '-' }),
            part('d', '日', 2));
    }
    function select(value, options, onChange, cls = '') {
        return el('select', { class: 'rc-input' + (cls ? ' ' + cls : ''), onchange: e => onChange(e.target.value) },
            (Array.isArray(options) ? options : Object.entries(options)).map(([v, t]) => {
                const o = el('option', { value: v, text: t });
                if (v === value) o.selected = true;
                return o;
            }));
    }
    const labeled = (n, label) => { n.setAttribute('aria-label', label); return n; };
    // 长提示词编辑器优先交给 field-sizing 随内容长高；旧 WebView 在建成和输入时按 scrollHeight 回退。
    // 高度上限与滚动由 CSS 统一控制，输入只改原节点，不重建也不丢草稿或焦点。
    function longTextArea(attrs, label) {
        let area;
        const oninput = attrs?.oninput;
        const fit = () => {
            if (globalThis.CSS?.supports?.('field-sizing: content') === true) return;
            if (!area?.style || !Number.isFinite(area.scrollHeight) || area.scrollHeight <= 0) return;
            area.style.height = 'auto';
            area.style.height = `${area.scrollHeight}px`;
        };
        area = el('textarea', { ...attrs, class: `${attrs?.class || ''} rc-long-text`.trim(), oninput: e => { oninput?.(e); fit(); } });
        labeled(area, label);
        Promise.resolve().then(fit);
        return area;
    }
    function btn(text, onClick, cls = '', title, disabled = false) {
        return el('button', { type: 'button', class: 'rc-btn ' + cls, text, title, 'aria-label': title, disabled, onclick: onClick });
    }
    // 入口按钮不挂直接监听，由 document 捕获阶段按 data-rc-act 委托处理：宿主克隆/替换节点或主题拦截冒泡时仍有效
    function actBtn(text, actName, tab, cls = '', title) {
        return el('button', { type: 'button', class: 'rc-btn ' + cls, text, title, 'aria-label': title, 'data-rc-act': actName, 'data-rc-tab': tab });
    }
    // 内联简洁线条图标：stroke=currentColor，无 emoji，createElementNS 兼容真实浏览器与轻量假 DOM
    function svgNode(tag, attrs = {}, ...kids) {
        const n = typeof doc.createElementNS === 'function' ? doc.createElementNS('http://www.w3.org/2000/svg', tag) : doc.createElement(tag);
        for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) n.setAttribute(k, String(v));
        for (const c of kids.flat(3)) if (c != null && c !== false) n.appendChild(c);
        return n;
    }
    const ICON_PATHS = {
        pencil: [['path', { d: 'M12 20h9' }], ['path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' }]],
        trash: [['path', { d: 'M3 6h18' }], ['path', { d: 'M8 6V4h8v2' }], ['path', { d: 'M19 6l-1 14H6L5 6' }], ['path', { d: 'M10 11v5M14 11v5' }]],
        chevR: [['path', { d: 'M9 5l7 7-7 7' }]],
        book: [['path', { d: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z' }], ['path', { d: 'M4 20.5V5.5' }]],
        sliders: [['path', { d: 'M4 7h10M18 7h2M4 17h4M12 17h8' }], ['path', { d: 'M14 4v6M8 14v6' }]],
        back: [['path', { d: 'M15 18l-6-6 6-6' }]],
    };
    function iconSvg(kind, size = 15) {
        const paths = ICON_PATHS[kind] || ICON_PATHS.pencil;
        return svgNode('svg', { class: 'rc-svg-ico', viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
            ...paths.map(([t, a]) => svgNode(t, a)));
    }
    function pencilBtn(onClick, label, extraClass = '', titleText = label) {
        return el('button', { type: 'button', class: 'rc-btn rc-icon rc-pencil-btn' + (extraClass ? ' ' + extraClass : ''), 'aria-label': label, title: titleText, onclick: onClick }, iconSvg('pencil', 15));
    }
    function trashBtn(onClick, label = '删除', extraClass = '') {
        return el('button', { type: 'button', class: 'rc-btn rc-icon rc-trash-btn' + (extraClass ? ' ' + extraClass : ''), 'aria-label': label, title: label, onclick: onClick }, iconSvg('trash', 15));
    }
    function setBtnDisabled(b, disabled) {
        if (!b) return b;
        b.disabled = !!disabled;
        if (disabled) b.setAttribute('disabled', '');
        else if (typeof b.removeAttribute === 'function') b.removeAttribute('disabled');
        return b;
    }
    function fold(title, ...body) { return foldAs(title, title, ...body); }
    // key 区分同名折叠（如各处的“原文”），刷新重建面板时保留各自展开状态
    function foldAs(key, title, ...body) {
        const d = el('details', { class: 'rc-fold', open: ui.folds.has(key) }, el('summary', { text: title }), el('div', { class: 'rc-fold-body' }, body));
        d.addEventListener('toggle', () => { if (d.open) ui.folds.add(key); else ui.folds.delete(key); });
        return d;
    }
    // “告诉角色”在各页统一收成一行：摘要写着现在怎么说，点开才是开关、方式和模板。
    // 内容照常建好，点开、收起不重建，正在输入的模板不丢
    // 折叠行标题直接写明告诉角色什么，不用点开才知道
    // 纪念日卡里只写“告诉角色”（标题已是纪念日），读屏名称仍写明对象
    const TELL_TITLES = { 'tell:date': '告诉角色日期', 'tell:weather': '告诉角色天候', 'tell:cycle': '告诉角色周期', 'tell:anniversaries': '告诉角色' };
    const TELL_ARIA = { 'tell:anniversaries': '告诉角色纪念日' };
    function tellFold(key, value, ...body) {
        const d = rowFold(key, TELL_TITLES[key] || '告诉角色', value, String(value).startsWith('会告诉'), ...body);
        const sum = d.children?.[0];
        if (TELL_ARIA[key] && sum?.setAttribute) sum.setAttribute('aria-label', `${TELL_ARIA[key]}：${value}`);
        return d;
    }
    // 生日来源开关下的一行短状态：关闭和没读到分得清
    const BDAY_READ = { off: '已关闭', none: '未读到', found: '已读到', kept: '已有同一人的生日，以它为准', deleted: '已删除，不再加', na: '群聊或没有角色卡时不读' };
    // 一行收起的设置：左边名字，右边现在的值，点开才是内容；告诉角色、谁先发现、概率等共用
    function rowFold(key, label, value, lit, ...body) {
        const valueEl = el('span', { class: 'rc-tell-v' + (lit ? ' rc-on' : '') });
        if (value && typeof value === 'object' && typeof value.nodeType === 'number') valueEl.appendChild(value);
        else valueEl.textContent = value;
        const d = el('details', { class: 'rc-fold rc-tell-fold', open: ui.folds.has(key), 'data-tell': key },
            el('summary', { class: 'rc-tell-sum' }, el('span', { class: 'rc-tell-k', text: label }), valueEl),
            el('div', { class: 'rc-fold-body' }, body));
        d.addEventListener('toggle', () => { if (d.open) ui.folds.add(key); else ui.folds.delete(key); });
        return d;
    }
    // 共享的 ⓘ：24px 热区、14px 图形；点一下就原位展开静态规则或示例，同组（同一张卡）只开一个。
    // aria-label 写明“说明：名称”，按钮的 aria-expanded 表示展开状态；点它不会触发外面的开关。
    // 建出的说明内容先隐藏，点击直接改 hidden，不重绘，正在输入的框不丢焦点。
    function infoDot(name, buildBody, group = '') {
        const body = typeof buildBody === 'function' ? buildBody() : buildBody;
        body.hidden = true;
        body.className = (body.className ? body.className + ' ' : '') + 'rc-info-body';
        const label = `说明：${name}`;
        const btnEl = el('button', { type: 'button', class: 'rc-btn rc-info-btn', 'aria-label': label, 'aria-expanded': 'false', title: label,
            onclick: e => {
                e.preventDefault?.(); e.stopPropagation?.();
                const opening = body.hidden === true;
                const prev = ui.infoOpen?.get(group);
                if (prev && prev.btn !== btnEl) { prev.body.hidden = true; prev.btn.setAttribute('aria-expanded', 'false'); }
                body.hidden = !opening;
                btnEl.setAttribute('aria-expanded', String(opening));
                (ui.infoOpen ??= new Map()).set(group, { btn: btnEl, body });
            } }, el('span', { class: 'rc-info-ico', 'aria-hidden': 'true', text: 'ⓘ' }));
        // 用 div 避免 span 包含块级说明的无效真实 DOM；display:contents 让按钮和说明参与外层布局。
        return el('div', { class: 'rc-info', 'data-info-group': group }, btnEl, body);
    }
    function infoText(name, text, group, cls = '') {
        return infoDot(name, () => Array.isArray(text)
            ? el('div', {}, text.map(t => el('small', { class: 'rc-hint' + (cls ? ' ' + cls : ''), text: t })))
            : el('small', { class: 'rc-hint' + (cls ? ' ' + cls : ''), text }), group);
    }
    function explained(control, name, text, group, cls = '') {
        return el('div', { class: 'rc-explained' + (cls ? ' ' + cls : '') }, control, infoText(name, text, group));
    }
    // 周期“告诉角色”的摘要与内容：一个开关，开着时是一段可改的话；关闭写“不告诉”，再开回到“仅告知”。四种周期页共用
    function cycleTell(c, extra = null) {
        const cMode = c.mode || 'notice', labels = cycleModeLabels(), on = cMode !== 'player';
        return el('div', { class: 'rc-card rc-tell' },
            tellFold('tell:cycle', on ? '会告诉' : '不告诉',
                toggle('告诉角色周期', on, v => { const m = v ? 'notice' : 'player'; if (m !== cMode) switchMode('cycle', m, v ? labels.notice : labels.player); }),
                modeBlock('cycle', cMode, (t, m) => api.updateCycle({ templates: withTemplate(c.templates, cMode, t), ...(m ? { mode: m } : {}) })),
                extra));
    }
    // 带懒加载的折叠：只在展开时构建内容（诊断等较重的内容用它）
    function lazyFold(key, title, build, cls = '', summaryExtra = null) {
        const open = ui.folds.has(key);
        const summary = summaryExtra
            ? el('summary', { class: 'rc-fold-summary' }, el('span', { class: 'rc-fold-title', text: title }), summaryExtra)
            : el('summary', { text: title });
        const d = el('details', { class: 'rc-fold' + (cls ? ' ' + cls : ''), open }, summary);
        d.addEventListener('toggle', () => {
            if (d.open === open) return;
            if (d.open) ui.folds.add(key); else ui.folds.delete(key);
            refresh();
        });
        if (open) d.appendChild(el('div', { class: 'rc-fold-body' }, build()));
        return d;
    }
    // ---------- 会发给角色的内容 ----------
    const KIND_LABELS = { date: '日期', cycle: '周期', anniversaries: '纪念日', weather: '天气' };
    // 一组的成员差异：所有成员房间与室温相同时并入组行，否则各人有差异的单独列出。
    // ownSpot（多组并成一份天气）：各人自己的可见地点也算个人差异
    function groupExtras(g, indoorText) {
        const extra = p => (g.ownSpot ? [placeText(p), indoorText(p)] : [g.loc[1] ? '' : str(p.place), str(p.room), indoorText(p)]).filter(Boolean).join(' · ');
        const all = g.list.map(extra);
        const same = all.every(x => x === all[0]);
        return { common: same ? all[0] : '', each: same ? g.list.map(() => '') : all };
    }
    const indoorText = p => (indoorOn() && tempOf(p.indoorTemperature) != null ? `室内 ${tempText(p.indoorTemperature)}` : '');
    // 天候预览与发送一致，只写当前场景；旧宿主继续按人物分组。
    function weatherProfile(w) {
        if (regionMode(w)) {
            const [r] = regionRows(w);
            if (!r) return [];
            const s = S();
            // 主聊天只补天气和温度，地名只在内部计算和天候面板里用，不进“会发给角色”；没有天气温度时不留空项
            const text = skyTempText(regionSky(r, s));
            return text ? [text] : [];
        }
        const groups = outdoorGroups(factPeople(w), w?.people);
        const named = groups.length > 1;
        const lines = [];
        for (const g of groups) {
            const { common, each } = groupExtras(g, indoorText);
            const body = [groupSpot(g), skyText(g.sky), common].filter(Boolean).join(' · ');
            if (body) lines.push(named ? `${g.list.map(personName).join('、')}：${body}` : body);
            g.list.forEach((p, i) => { if (each[i]) lines.push({ text: `${personName(p)}：${each[i]}`, sub: true }); });
        }
        return lines;
    }
    // 当前档案各行：只列这次真的会发给角色的项（sent 来自宿主实际结果）；关掉的、不告诉的都不出现
    const PUNCT_HEAD = /^[\s。，,；;：:、]+/;
    const dropTail = t => String(t || '').trim().replace(/[。.]+$/, '');
    // 模板里在剧情事实之外附带的话（自定义文字、关心指令），只取一份
    function extrasOf(kind, row) {
        const view = row.view || {};
        const tpl = String(view.template || '').trim();
        const i = tpl.indexOf('{内容}');
        const out = [];
        const add = t => {
            const v = dropTail(String(t || '').replace(PUNCT_HEAD, ''));
            if (!v || !String(row.actual || '').includes(v) || out.some(x => x.includes(v))) return;
            for (let j = out.length - 1; j >= 0; j--) if (v.includes(out[j])) out.splice(j, 1);
            out.push(v);
        };
        // {内容} 前面多是“当前剧情日期：”之类的标签，只看后面；没有占位符时整段都是附加的话
        add(i < 0 ? tpl : tpl.slice(i + 4).split('{内容}').join(''));
        // 宿主按模式追加在模板外的话：比较同一事实在“仅告知”和当前模式下的示例
        if (row.mode !== 'notice') {
            const base = String(promptView(kind, 'notice', row.owner)?.example || ''), cur = String(view.example || '');
            if (base && cur.length > base.length && cur.startsWith(base)) add(cur.slice(base.length));
        }
        return out;
    }
    // 发送档案的孕龄按本次真实发送的原文写：原文带孕周才写周天，否则只写月份；没写月份也没写周时只说已怀孕。
    // 孕期档案页、细栏与状态栏仍显示“月份（周 天）”；只有月数时换算出的约周天不当作发送内容
    function sentAge(p, actual) {
        const a = String(actual || ''), age = pregAge(p);
        if (!a) return pregAgeText(p, age.kind === 'exact' ? 'full' : 'month');
        if ((age.kind === 'exact' || age.kind === 'weeks') && new RegExp(`(^|[^\\d])${age.weeks}\\s*周`).test(a)) return pregAgeText(p);
        if (age.kind === 'unknown' || (!/个半?月|半个月/.test(a) && /已怀孕|怀孕/.test(a))) return '已怀孕';
        return pregAgeText(p, 'month');
    }
    // cycle 为这份档案自己的周期（双人档案时不读当前编辑对象的 C()）
    function cycleSent(info, actual = '', cycle = C()) {
        const p = pregOf(info, cycle);
        // 只有上次记录（缺完整日期）：宿主只发“已怀孕”，没有可信日期时不发；历史阶段、状态、宝宝、孕龄、泌乳与发现安排都不列为已发送
        // ABO 身份、信息素与标记不随日期失效：原文里写了才补一行身份
        if (p?.lastKnown === true) return withAboId(/怀孕/.test(String(actual || '')) ? [{ key: 'cycle', label: '周期', lines: ['已怀孕'] }] : [], info, actual);
        if (p) {
            // 孕期：孕龄与阶段一行，状态一行；预产期不发给角色，这里也不列
            const sent=String(actual || ''), rows=[];
            const hasPregnancy=/(?:孕期：|已怀孕)/.test(sent),stage=stageNameOf(p);
            if(hasPregnancy)rows.push({ key: 'cycle', label: '周期', lines: [[sentAge(p, sent), stage && sent.includes(stage) ? stage : ''].filter(Boolean).join(' · ')] });
            const desc = dropTail(str(p.description));
            if (desc && sent.includes(desc)) rows.push({ key: 'state', label: '状态', lines: [desc] });
            const baby = dropTail(str(p.baby));
            if (baby && sent.includes(baby)) rows.push({ key: 'baby', label: '宝宝', lines: [baby] });
            const clue=sent.indexOf('发现安排：');
            if(!hasPregnancy && clue>=0)rows.push({key:'discovery',label:'发现安排',lines:[sent.slice(clue)]});
            return withLact(withAboId(rows, info, actual), info, actual);
        }
        if (!info) return [];
        if (info.postpartum === true) {
            // 产后尚未恢复周期：只说产后，不列经期倒计时与空阶段
            const rows = [{ key: 'cycle', label: '周期', lines: [str(info.phaseName) || '产后'] }];
            const desc = dropTail(str(info.description));
            if (desc) rows.push({ key: 'state', label: '状态', lines: [desc] });
            return withLact(withAboId(rows, info, actual), info, actual);
        }
        if (aboInfo(info)) return withLact(aboSent(info, actual, cycle), info, actual);
        if (info.phase === 'special') {
            // 自定义周期：当前阶段与阶段第几天，状态一行
            const rows = [{ key: 'cycle', label: '周期', lines: [specialChip(info)] }];
            const desc = dropTail(str(info.description));
            if (desc) rows.push({ key: 'state', label: '状态', lines: [desc] });
            return withLact(rows, info, actual);
        }
        const rows = [];
        const phase = phaseText(info);
        const start = info.phase === 'period' && info.periodStart && info.periodStart !== state?.storyDate ? `（${shortDate(info.periodStart)}开始）` : '';
        rows.push({ key: 'cycle', label: '周期', lines: [info.phase === 'period' && Number.isFinite(info.day) ? `${phase} · 第${info.day}天${start}` : phase] });
        // 与实际发送一致：非经期且距下次 1 到提前天数内才告诉角色
        const left = info.daysUntilNextPeriod;
        if (info.phase !== 'period' && info.nextPeriodDate && Number.isFinite(left) && left >= 1 && left <= noticeDays(cycle)) {
            rows.push({ key: 'next-period', label: '下次' + periodName(cycle), lines: [`${shortDate(info.nextPeriodDate)} · 还有${left}天`] });
        }
        // 状态：身体描述与随机反应合成一行，已写在描述里的反应不再重复
        const desc = dropTail(info.description);
        const reacts = (Array.isArray(info.reactions) ? info.reactions.map(str).filter(Boolean) : []).filter(r => !desc.includes(r));
        const body = [desc, reacts.join('、')].filter(Boolean).join('；');
        if (body) rows.push({ key: 'state', label: '状态', lines: [body] });
        // 浴血奋战只发“允许”；旧存档的“避免”当作不干预，不发避免类提示
        const pref = info.phase === 'period' && cycle?.periodPreference === 'allow' ? '可接受插入式情节' : '';
        if (pref) rows.push({ key: 'pref', label: '偏好', lines: [pref] });
        return withLact(rows, info, actual);
    }
    // ABO：当前阶段（抑制剂生效时只说生效）、状态、身份；同时开着的月经另列，标签分开，不和 ABO 阶段混在一行
    function aboSent(info, actual, cycle) {
        const a = info.abo, rows = [];
        if (a.suppressed === true) rows.push({ key: 'cycle', label: '周期', lines: ['抑制剂生效'] });
        else if (info.phase === 'special') {
            rows.push({ key: 'cycle', label: '周期', lines: [[specialChip(info), str(a.intensity)].filter(Boolean).join(' · ')] });
            const desc = dropTail(str(info.description));
            if (desc) rows.push({ key: 'state', label: '状态', lines: [desc] });
        }
        withAboId(rows, info, actual);
        const m = info.menstrual && typeof info.menstrual === 'object' ? info.menstrual : null;
        if (m) for (const r of cycleSent({ ...m, lactation: '' }, actual, cycle)) rows.push({ ...r, key: 'menstrual-' + r.key, label: r.key === 'cycle' ? '月经' : r.key === 'state' ? '月经状态' : r.label });
        return rows;
    }
    // 身份一行：只列本次原文里真的写了的身份、信息素与标记；插在周期行之后
    function withAboId(rows, info, actual) {
        if (!aboInfo(info)) return rows;
        const a = info.abo, s = String(actual || ''), role = ABO_ROLE_LABELS[a.role];
        if (!role || !s.includes(role)) return rows;
        const scent = a.role !== 'beta' && str(a.scent) && s.includes(str(a.scent)) ? `信息素 ${str(a.scent)}` : '';
        const mark = ABO_MARK_TEXT[a.mark] && s.includes(ABO_MARK_TEXT[a.mark]) ? ABO_MARK_TEXT[a.mark] : '';
        const i = rows.findIndex(r => r.key === 'cycle');
        rows.splice(i < 0 ? 0 : i + 1, 0, { key: 'abo', label: '身份', lines: [[role, scent, mark].filter(Boolean).join(' · ')] });
        return rows;
    }
    // 泌乳：宿主 cycleInfo.lactation 为已启用的状态文字；只有真的写进本次发送内容时列一次
    function withLact(rows, info, actual) {
        const t = str(info?.lactation);
        if (!t || !String(actual || '').includes(t)) return rows;
        const v = dropTail(t);
        if (rows.some(r => r.lines.some(l => String(typeof l === 'string' ? l : l?.text).includes(v)))) return rows;
        rows.push({ key: 'lactation', label: '泌乳', lines: [v] });
        return rows;
    }
    function sentProfile(rows) {
        const sent = new Map(rows.filter(r => r.sent && r.kind !== 'cycle').map(r => [r.kind, r]));
        const out = [];
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        const push = (kind, items, row = sent.get(kind)) => {
            if (!items.length) return;
            const extras = extrasOf(kind, row);
            items[items.length - 1].lines.push(...extras.map(t => ({ text: `附：${t}`, sub: true })));
            out.push(...items);
        };
        // 日期：纪年原文优先；公历写年月日与星期；时刻附在后面
        const dateLine = dateLabel() || (story ? (fictional(story) ? fullDate(story) : `${+story.slice(0, 4)}年${shortDate(story)} ${weekday(story)}`) : '');
        if (sent.has('date') && (dateLine || storyTime())) push('date', [{ key: 'date', label: '日期', lines: [withTime(dateLine)] }]);
        if (sent.has('weather')) {
            const lines = weatherProfile(state?.weather);
            if (lines.length) push('weather', [{ key: 'weather', label: '天气', lines }]);
        }
        // 周期：双人档案按玩家、角色顺序各列自己真正发送的那份，各带名字；单人时与原来一样不带名
        for (const r of rows.filter(x => x.kind === 'cycle' && x.sent)) {
            const items = cycleSent(r.info && typeof r.info === 'object' ? r.info : null, r.actual, r.cycle);
            if (!items.length) continue;
            if (r.name) items[0].lines[0] = `${r.name}：${items[0].lines[0]}`;
            if (r.owner) items.forEach(x => { x.owner = r.owner; });
            push('cycle', items, r);
        }
        if (sent.has('anniversaries') && story) {
            const today = todayEvents(story, sent.get('anniversaries')?.actual);
            if (today.length) push('anniversaries', [{ key: 'anniversaries', label: '纪念日', lines: today }]);
        }
        return out;
    }
    // 预览只列今天按实际提醒口径确实提醒的事件：同日、周年（含 2/29 平年回落 2/28）、固定里程碑档，或生日当天/每年生日。
    // 不取 describeEvent 的 next：它把 2000 天等任意千日也算作里程碑，后台并不发送。整项是否发送仍只认 sendRows 的真实 sent。
    function todayEvents(story, actual = '') {
        const withBirthdays = S().anniversaries?.includeBirthdays === true;
        const sentText = String(actual || '');
        const today = toDays(story);
        if (today == null) return [];
        const types = ['first_meet', 'first_date', 'relationship', 'birthday', 'anniversary', 'other'];
        return (state?.events || []).flatMap(ev => {
            if (!ev || ev.deleted || !types.includes(ev.type)) return [];
            const origin = toDays(ev.date);
            if (origin == null || origin > today) return [];
            if (birthdayOriginOf(ev)) {
                if (ev.type !== 'birthday' || !withBirthdays) return [];
            } else if (ev.source === 'card' || ev.source === 'persona') return [];
            const title = str(ev.title);
            if (!title) return [];
            const days = today - origin + 1;
            const years = +story.slice(0, 4) - +ev.date.slice(0, 4);
            const annual = years > 0 && yearly(ev.date, +story.slice(0, 4)) === story;
            let label = '';
            if (ev.type === 'birthday') {
                if (days !== 1 && !annual) return [];
                label = title;
            } else if (days === 1) label = title;
            else if (ev.type === 'other') return []; // 自定义只在原日提醒，不因同日有其他提醒而混入周年/里程碑
            else if (annual) label = `${title} ${years}周年`;
            else if (MILESTONES.includes(days)) label = `${title} 第${days}天`;
            else return [];
            const n = typeof ev.note === 'string' ? ev.note.trim() : '';
            return n && sentText.includes(n) ? [label, { text: n, sub: true }] : [label];
        });
    }
    function profileView(rows) {
        return el('div', { class: 'rc-profile' }, rows.map(r => el('div', { class: 'rc-profile-sec', 'data-profile': r.key, 'data-owner': r.owner || null },
            el('span', { class: 'rc-profile-k', text: r.label }),
            el('div', { class: 'rc-profile-v' },
                r.lines.map(l => el('div', { class: 'rc-profile-line' + (l?.sub ? ' rc-profile-sub' : ''), text: typeof l === 'string' ? l : l.text }))))));
    }
    // 模板按模式独立保存：留空即删除该模式的键（恢复默认），保留其他模式
    function withTemplate(templates, mode, text) {
        const next = { ...(templates && typeof templates === 'object' ? templates : {}) };
        if (text) next[mode] = text; else delete next[mode];
        return next;
    }
    // 当前所选模式的提示词模板：原位一份可直接编辑，保存/恢复默认；草稿按“项目:模式”跨刷新保留
    function templateEditor(kind, mode, onSave, label = '提示词模板', onReset = null) {
        let view = null, err = '';
        try {
            if (typeof api.getPromptView !== 'function') err = '当前版本不能编辑提示词。';
            else view = api.getPromptView(kind, mode) || null;
        } catch (e) { err = '读取提示词失败：' + errText(e); }
        if (!view) return el('div', { class: 'rc-prompt' }, el('small', { class: 'rc-hint rc-warn', role: 'alert', text: err || '读取提示词失败。' }));
        const dk = `${kind}:${mode}`;
        ui.drafts ??= {};
        const saved = String(view.template ?? '');
        const same = v => String(v ?? '').trim() === saved.trim();
        const value = dk in ui.drafts ? ui.drafts[dk] : saved;
        // 输入时只改草稿和“撤销”的显隐，不重建，输入框不丢焦点
        const revert = btn('撤销', () => { delete ui.drafts[dk]; refresh(); }, 'rc-ghost', '撤销未保存的修改');
        revert.hidden = same(value);
        const area = longTextArea({ class: 'rc-input rc-tpl', rows: kind === 'weather' ? '5' : '4', maxlength: '500', placeholder: mode === 'custom' ? '写下要告诉角色的话' : '留空即用默认', value,
            oninput: e => {
                // 周期模板草稿只属于建出这个输入框的档案：换人设/档案后旧框里的输入不写进新档案的草稿
                if (kind === 'cycle' && ui.eventToken !== undefined && ui.eventToken !== cycleToken()) return;
                ui.drafts[dk] = e.target.value; revert.hidden = same(e.target.value);
            } }, label);
        const save = () => {
            const next = String(ui.drafts[dk] ?? value).trim();
            if (same(next)) { delete ui.drafts[dk]; ui.msg = '没有改动'; refresh(); return; }
            (kind === 'cycle' ? actC : act)(async () => { await onSave(next); delete ui.drafts[dk]; }, '已保存');
        };
        return el('div', { class: 'rc-prompt', 'data-prompt': dk },
            el('div', { class: 'rc-tpl-edit-head' },
                el('span', { class: 'rc-field-label', text: '自定义模板' }),
                infoText('自定义模板', '{内容}换成实际内容，留空用默认。', 'tpl-note:' + dk)),
            area,
            el('div', { class: 'rc-row rc-end rc-tpl-actions' },
                revert,
                btn('恢复默认模板', () => (kind === 'cycle' ? actC : act)(async () => { await (onReset ? onReset() : onSave('')); delete ui.drafts[dk]; }, '已恢复默认'), 'rc-ghost'),
                btn('保存模板', save, 'rc-primary')));
    }
    // 怎么告诉角色：只有一段默认的话，可以随意改。旧存档选过的“主动关心 / 参与剧情 / 自定义”照旧发送原来的话，
    // 点“恢复默认”回到统一的默认说法。“不告诉”由各页的开关决定
    // 预览显示本次内容，预览和小铅笔都能打开编辑器。编辑器按 kind:mode 记录展开状态。
    function modeBlock(kind, mode, onSave, label) {
        if (mode === 'off' || mode === 'player') return null;
        // 非默认说法恢复默认：清掉这一种的模板并回到默认说法（仅告知），一次写入
        const reset = mode === 'notice' ? null : () => onSave('', 'notice');
        const dk = `${kind}:${mode}`;
        ui.promptEditOpen ??= new Map();
        const open = ui.promptEditOpen.get(dk) === true;
        const view = promptView(kind, mode);
        // 空预览仍可点开编辑，示例与模板占位符不充当本轮发送的内容。
        const dateActual = (toDays(state?.storyDate) != null || str(state?.storyDateLabel)) ? str(view?.actual) : '';
        const rawPreview = kind === 'date' ? dateActual : str(view?.actual);
        const previewText = '发送预览：' + (rawPreview.replace(/\s+/g, ' ').trim() || '本次没有要发送给角色的内容。');
        const wrap = el('div', { class: 'rc-tpl-wrap' }, templateEditor(kind, mode, onSave, label, reset));
        setNodeHidden(wrap, !open);
        let pencil = null, preview = null;
        const toggleEditor = () => {
            const next = !(ui.promptEditOpen.get(dk) === true);
            ui.promptEditOpen.set(dk, next);
            setNodeHidden(wrap, !next);
            if (pencil) {
                pencil.setAttribute('aria-expanded', String(next));
                setCls(pencil, 'rc-on', next);
            }
            if (preview) {
                preview.setAttribute('aria-expanded', String(next));
                setCls(preview, 'rc-on', next);
            }
            if (ui.calSheet) {
                layoutCalSheet();
                scheduleCalSheetLayout();
            }
        };
        pencil = pencilBtn(toggleEditor, '自定义提示词', 'rc-tpl-pencil' + (open ? ' rc-on' : ''));
        pencil.setAttribute('aria-expanded', String(open));
        pencil.setAttribute('data-prompt-edit', dk);
        preview = el('small', { class: 'rc-tpl-preview' + (open ? ' rc-on' : ''), role: 'button', tabindex: '0', title: '点开自定义提示词模板', 'aria-expanded': String(open), text: previewText,
            onclick: toggleEditor,
            onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault?.(); toggleEditor(); } } });
        return el('div', { class: 'rc-mode', role: 'group', 'aria-label': '怎么告诉角色', 'data-mode': mode },
            customEmpty(kind, mode) ? el('small', { class: 'rc-hint rc-warn', role: 'alert', text: CUSTOM_EMPTY }) : null,
            el('div', { class: 'rc-tpl-preview-row' }, preview, pencil),
            wrap);
    }

    // Reminder cards hold only a scoped reference. Closing never acknowledges it.
    const pregnancyNotices = () => ['user','character'].flatMap(owner => {
        const profile=state?.cycleProfiles?.[owner], notice=profile?.pregnancyNotice;
        return profile?.available && notice?.id ? [{...notice,owner,name:str(profile.name) || (owner==='user'?'玩家':'角色')}] : [];
    });
    function clearPregnancyNoticeArm() {
        clearTimeout(pregnancyNoticeTimer);pregnancyNoticeTimer=null;ui.pregNoticeArm=null;
    }
    function closePregnancyNotice() {
        clearPregnancyNoticeArm();ui.pregNoticeId=null;
        if(pregnancyNoticeLayer){const node=pregnancyNoticeLayer;pregnancyNoticeLayer=null;hideLayer(node);}
    }
    function openPregnancyNotice() {
        const items=pregnancyNotices();if(!items.length)return;
        clearPregnancyNoticeArm();ui.pregNoticeId=items[0].id;renderPregnancyNotice();
    }
    function renderPregnancyNotice() {
        if(!ui.pregNoticeId){if(pregnancyNoticeLayer)closePregnancyNotice();return;}
        const items=pregnancyNotices(),index=items.findIndex(x=>x.id===ui.pregNoticeId),item=items[index];
        if(!item){closePregnancyNotice();return;}
        const finish=async action=>{
            if(ui.pregNoticeId!==item.id)return;
            const ok=await api.changePregnancyNotice?.(item.owner,item.id,action);
            if(ok && action==='revoke') {
                const text=item.recorded?'已撤销此次判定，亲密记录保留。':'已撤销此次判定。';
                const notify=globalThis.toastr?.success || globalThis.toastr?.info;
                try {notify?.call(globalThis.toastr,text,'潮汐月信');} catch { /* feedback must not repeat the operation */ }
            }
            if(ui.pregNoticeId===item.id)closePregnancyNotice();refresh();
        };
        const revoke=()=>{
            if(ui.pregNoticeId!==item.id)return;
            if(ui.pregNoticeArm!==item.id){
                clearPregnancyNoticeArm();ui.pregNoticeArm=item.id;
                pregnancyNoticeTimer=setTimeout(()=>{pregnancyNoticeTimer=null;if(ui.pregNoticeArm===item.id){ui.pregNoticeArm=null;renderPregnancyNotice();}},3000);
                renderPregnancyNotice();return;
            }
            clearPregnancyNoticeArm();void finish('revoke');
        };
        const source=item.source==='manual'?'月历补记':item.source==='smart'?'智能识别':'本地识别';
        const where=item.source!=='manual' && Number.isSafeInteger(item.floor) && item.floor>=0 ? ` · 第 ${item.floor} 楼` : '';
        const sheet=el('div',{class:'rc-sheet rc-preg-notice'},
            el('div',{class:'rc-head rc-row'},el('b',{text:'怀孕判定 · 待确认'}),el('span',{class:'rc-grow'}),btn('×',closePregnancyNotice,'rc-icon','关闭')),
            el('div',{class:'rc-body'},
                el('div',{text:`${item.name}（${item.owner==='user'?'玩家':'角色'}） · ${shortDate(item.date)}`}),
                el('div',{text:source+where}),
                el('small',{class:'rc-hint',text:'仅你可见，与是否告诉角色无关。'}),
                items.length>1 ? el('div',{class:'rc-row'},el('span',{text:`${index+1}/${items.length}`}),btn('下一条',()=>{clearPregnancyNoticeArm();ui.pregNoticeId=items[(index+1)%items.length].id;renderPregnancyNotice();},'rc-link')) : null,
                el('div',{class:'rc-row rc-between'},btn(ui.pregNoticeArm===item.id?'再点一次撤销':'撤销误判',revoke,'rc-ghost'),btn('知道了',()=>void finish('read'),'rc-primary'))));
        if(!pregnancyNoticeLayer){
            const node=el('dialog',{class:'rc-root rc-overlay rc-dialog','aria-modal':'true','aria-label':'怀孕判定 · 待确认',onclick:e=>{if(e.target===node)closePregnancyNotice();}},sheet);
            pregnancyNoticeLayer=node;showLayer(node,closePregnancyNotice,()=>{if(pregnancyNoticeLayer===node)closePregnancyNotice();});
        } else pregnancyNoticeLayer.replaceChildren(sheet);
    }
    // ---------- 常驻细栏 ----------
    function nextEvent() {
        if (S().calendarEnabled === false || toDays(state?.storyDate) == null) return null;
        let best = null;
        for (const ev of state.events || []) {
            if (!ev || ev.deleted || toDays(ev.date) == null) continue;
            const d = describeEvent(ev, state.storyDate);
            const title = str(ev.title) || TYPE_LABELS[ev.type] || '';
            let cand = null;
            // 当天（原始日、周年或里程碑当天）也提醒，具体名称不丢、不写“0天”
            if (ev.date === state.storyDate || d.next?.in === 0) {
                const sub = ev.type === 'birthday' || ev.date === state.storyDate ? '' : (d.next?.label || '');
                cand = { in: 0, title, label: sub, todayText: `今天 ${title && sub ? `${title} ${sub}` : title || sub}`.trim() };
            } else if (d.next && d.next.in > 0 && d.next.in <= 30) {
                cand = { in: d.next.in, label: d.next.label, title: ev.title };
            }
            if (cand && (!best || cand.in < best.in)) best = cand;
        }
        return best;
    }
    // 经期阶段的显示名（可自定义），用于“距下次经期”等说法
    const periodName = (cycle = C()) => (typeof cycle?.phaseNames?.period === 'string' && cycle.phaseNames.period.trim()) || DEFAULT_PHASES.period;
    const phaseText = info => info.phaseName || DEFAULT_PHASES[info.phase] || info.phase || '周期';
    // 特殊周期：阶段名 · 阶段第几天
    const specialChip = info => [str(info.phaseName) || '周期', Number.isFinite(info.phaseDay) ? `第${info.phaseDay}天` : ''].filter(Boolean).join(' · ');
    // 细栏和剧情状态栏用同一档案的实际阶段边界，不改变提前告知经期的规则。
    function cycleChipText(info, cycle = C(), wide = false) {
        if (aboInfo(info)) return aboChipText(info, cycle, wide);
        const name = phaseText(info), next = str(info.nextPhaseName);
        const today = toDays(info.date), change = toDays(info.nextPhaseDate);
        if (next && today != null && change != null && change > today) return `${name} · 距${next}约${change - today}天`;
        if (info.phase === 'special') return specialChip(info);
        if (info.phase === 'period' && Number.isFinite(info.day)) return `${name} · 第${info.day}天`;
        return name;
    }
    const pregChip = p => pregAgeText(p);
    // ABO 细栏：首阶段写第几天（状态栏再附强度），其余阶段写距下次首阶段几天；抑制剂生效时写“抑制中”。
    // 同时开着月经且正在经期时附一句；Beta 没有特殊周期，只有身份或月经
    const aboFirst = (cycle, role) => str(aboProfileOf(cycle, role)?.stages?.[0]?.name) || '首阶段';
    const mensesOf = info => (info?.menstrual && typeof info.menstrual === 'object' && !info.menstrual.pregnancy ? info.menstrual : null);
    const periodNow = info => info?.phase === 'period' || mensesOf(info)?.phase === 'period';
    function aboChipText(info, cycle, wide) {
        const a = info.abo, role = ABO_ROLE_LABELS[a.role] || '', m = mensesOf(info);
        let main = '';
        if (a.suppressed === true) main = `${role} · 抑制中`;
        else if (info.phase === 'special') {
            main = a.daysUntil === 0 || a.active === true || !Number.isFinite(a.daysUntil)
                ? [specialChip(info), wide ? str(a.intensity) : ''].filter(Boolean).join(' · ')
                : `${str(info.phaseName) || '周期'} · 距${aboFirst(cycle, a.role)}${a.daysUntil}天`;
        }
        if (!main && m?.phase) return cycleChipText(m, cycle);
        const period = m?.phase === 'period' && Number.isFinite(m.day) ? `${phaseText(m)}第${m.day}天` : '';
        return [main || role, period].filter(Boolean).join(' · ');
    }
    function renderBar() {
        const s = S();
        const want = s.enabled !== false && s.barEnabled !== false;
        const host = byId('send_form');
        if (!want || !host || !host.parentNode) {
            if (bar) { bar.remove(); bar = null; }
            return;
        }
        const chips = [];
        if (s.timeEnabled !== false) {
            // 细栏紧凑：有计算日期时只放月日（公历带星期），不放时刻；只有纪年原文时放原文
            const story = toDays(state?.storyDate) != null ? state.storyDate : null;
            // 开场未写明日子时细栏用剧情口吻的日期（如“暮春·5月某日”），不露出补足的日子与内部年份
            const text = story ? (dateEstimated() && dateLabel() ? dateLabel().replace(/^[^年·]*年/, '') : dayText(story)) : dateLabel();
            // 只有时刻、没有日期时不单显时刻
            chips.push(text
                ? actBtn(text, 'popup', 'calendar', 'rc-chip', '日历')
                : actBtn('设定日期', 'popup', 'calendar', 'rc-chip rc-dim', '设定日期'));
        }
        const shown = shownProfile(), info = shown.info;
        if (weatherOn()) {
            for (const w of barWeather(state?.weather, s)) {
                if (!w.text) continue;
                // 只放当前场景的天气和温度；点按仍直达日历天候
                const b = actBtn(w.text, 'popup', 'calendar', 'rc-chip rc-sky', '天候');
                b.setAttribute('data-rc-focus', 'weather');
                chips.push(b);
            }
        }
        if (s.cycleEnabled !== false && info) {
            const p = pregOf(info, shown.cycle);
            const text = p ? pregChip(p) : cycleChipText(info, shown.cycle);
            // 玩家关闭、只显示角色时带上角色名，点开直接编辑这份档案
            const b = actBtn(shown.name ? `${shown.name} · ${text}` : text, 'popup', 'cycle', 'rc-chip rc-cycle' + (periodNow(info) && !p ? ' rc-period' : ''), shown.name ? `${shown.name}的周期` : '周期');
            if (shown.owner === 'character') b.setAttribute('data-rc-owner', 'character');
            chips.push(b);
        }
        const count=pregnancyNotices().length;
        if(count)chips.push(actBtn(`● 新孕情 ${count}`, 'preg-notice', null, 'rc-chip', '查看新孕情'));
        // 旧版隐藏的 remindersEnabled 不再挡住近 30 天的提醒；只看总开关、细栏和纪念日功能
        const ne = nextEvent();
        // 生日当天用真实标题（如“小林生日”），不把名字吞成“生日”
        if (ne) chips.push(actBtn(ne.in === 0 ? (ne.todayText || `今天 ${ne.title || ne.label}`) : `${ne.title || ne.label} ${ne.in}天`, 'popup', 'calendar', 'rc-chip rc-event', '纪念日'));
        if (!chips.length) chips.push(actBtn('潮汐月信', 'popup', null, 'rc-chip', '打开潮汐月信'));
        const node = el('div', { class: 'rc-root rc-bar', role: 'toolbar', 'aria-label': '潮汐月信' },
            el('div', { class: 'rc-bar-chips' }, chips),
            actBtn('⋯', 'popup', null, 'rc-icon', '打开潮汐月信'),
            // 细栏紧贴输入框，× 要点两下才隐藏：第一下变成“隐藏”，3 秒内再点才写入，防止手机上误触
            ui.hideArm ? actBtn('隐藏', 'hide-bar', null, 'rc-icon rc-hide-arm', '再点一次隐藏细栏') : actBtn('×', 'hide-bar', null, 'rc-icon', '隐藏细栏'));
        if (bar) bar.remove();
        host.parentNode.insertBefore(node, host);
        bar = node;
    }

    // ---------- 剧情状态栏：最新角色消息正文下方的一张小卡（只读，不改聊天与发送） ----------
    // 内容按模块开关与宿主已过滤的状态生成；没有可显示的内容时不挂卡
    function storyCardContent() {
        const s = S();
        if (s.enabled === false || s.storyCardEnabled !== true) return null;
        const main = [], extra = [];
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        // 状态栏和细栏一样只显示日期（纪年原文照用），不带时刻；只有时刻时不单独显示
        const dateText = dateLabel() || dayText(story);
        if (s.timeEnabled !== false && dateText) main.push(['date', dateText, 'calendar', '日历']);
        const shown = s.cycleEnabled !== false ? shownProfile() : null;
        const info = shown?.info;
        if (info && typeof info === 'object') {
            const p = pregOf(info, shown.cycle);
            // 状态栏比细栏宽松：孕周后附阶段名；只显示角色时带名
            const text = p ? [pregChip(p), stageNameOf(p)].filter(Boolean).join(' · ') : cycleChipText(info, shown.cycle, true);
            main.push(['cycle', shown.name ? `${shown.name} · ${text}` : text, 'cycle', shown.name ? `${shown.name}的周期` : '周期', periodNow(info) && !p, shown.owner]);
        }
        if (weatherOn()) {
            const w = barWeather(state?.weather, s)[0];
            if (w?.text) extra.push(['weather', w.text, 'calendar', '天候']);
        }
        const count=pregnancyNotices().length;
        if(count)main.push(['preg-notice',`● 新孕情 ${count}`,null,'查看新孕情']);
        if (!main.length && !extra.length) return null;
        return { main, extra };
    }
    // 楼号对应的角色消息：只认 is_user / is_system 都为 "false" 的楼
    function storyCardTarget(id) {
        if (!Number.isInteger(id) || id < 0) return null;
        const chat = byId('chat');
        if (!chat?.children) return null;
        let mes = null;
        try { mes = chat.querySelector?.(`.mes[mesid="${id}"]`) || null; } catch { mes = null; }
        if (!mes || mes.parentNode !== chat) mes = [...chat.children].find(n => (' ' + n.className + ' ').includes(' mes ') && n.getAttribute?.('mesid') === String(id)) || null;
        if (!mes || mes.getAttribute('is_user') !== 'false' || mes.getAttribute('is_system') !== 'false') return null;
        const text = q(mes, 'mes_text');
        return text && text.parentNode ? { mes, text } : null;
    }
    const nextOf = n => {
        if (!n?.parentNode) return null;
        if (n.nextSibling !== undefined) return n.nextSibling;
        const list = n.parentNode.childNodes;
        return list[Array.prototype.indexOf.call(list, n) + 1] || null;
    };
    let scNode = null, storyCardKey = '';
    function removeStoryCard() {
        if (scNode) scNode.remove();
        scNode = null; storyCardKey = '';
    }
    function buildStoryCard(content) {
        const chip = ([kind, text, tab, title, period, owner]) => {
            const b = actBtn(text, kind==='preg-notice'?'preg-notice':'popup', tab, 'rc-sc-chip rc-sc-' + kind + (period ? ' rc-period' : ''), title);
            if (kind === 'weather') b.setAttribute('data-rc-focus', 'weather');
            if (owner === 'character') b.setAttribute('data-rc-owner', 'character');
            return b;
        };
        return el('div', { class: 'rc-root rc-story-card', role: 'group', 'aria-label': '剧情状态' },
            content.main.length ? el('div', { class: 'rc-sc-main' }, content.main.map(chip)) : null,
            content.extra.length ? el('div', { class: 'rc-sc-extra' }, content.extra.map(chip)) : null);
    }
    // 就地挂载：内容与位置都没变时不重建，避免焦点与滚动跳动
    function renderStoryCard() {
        const content = storyCardContent();
        const target = content ? storyCardTarget(state?.storyCardMessageId) : null;
        if (!content || !target) { removeStoryCard(); return; }
        const key = JSON.stringify([state.storyCardMessageId, content]);
        if (scNode && connected(scNode) && key === storyCardKey && nextOf(target.text) === scNode) return;
        const node = buildStoryCard(content);
        if (scNode) scNode.remove();
        target.text.parentNode.insertBefore(node, nextOf(target.text));
        scNode = node; storyCardKey = key;
    }
    function refreshStoryCard() {
        if (ui.destroyed) return;
        try { renderStoryCard(); } catch (err) { report('显示剧情状态栏', err); }
    }

    // ---------- 日历页 ----------
    // 纪念日草稿：at='day' 在月历选中日下方（新建或原处改当天记录），at='list' 在纪念日卡里；整页同一时刻最多渲染一份编辑器。
    // origType：编辑旧记录时原来的 type，未切换类别就原样保留；派生生日另靠 id 前缀识别来源与发送权限。
    const newEventDraft = (date, at) => ({ date: date || '', ...(at === 'day' ? { originDay: date || '' } : {}), type: 'anniversary', title: '', note: '', at });
    const eventTouched = d => !!d && (d.id ? eventDirty(d) : (!!String(d.title || '').trim() || !!String(d.note || '').trim() || !!d.ymd?.touched));
    const wDayDirty = w => !!w && Object.keys(w.vals || {}).some(k => String(w.vals[k] ?? '').trim() !== String(w.orig?.[k] ?? '').trim());
    // 选中日触发的天气与纪念日共用月信面板内同一个底部抽屉；列表里的 ＋/改 仍留在原列表卡内。
    // 任何写脏的草稿都不会被另一次点击悄悄覆盖。
    function openEvent(draft) {
        const isDay = draft.at === 'day';
        if (ui.wDay && wDayDirty(ui.wDay)) { showLocalDrawerMsg('先保存或取消正在改的天气'); return; }
        if (ui.editing && eventTouched(ui.editing)) {
            if (ui.editing.at === 'day') showLocalDrawerMsg('先保存或取消正在写的纪念日');
            else if (isDay) showDayNoteMsg(ui.selected, '先保存或取消正在写的纪念日');
            else { ui.msg = '先保存或取消正在写的纪念日'; ui.focusEvent = true; refresh(); }
            return;
        }
        if (isDay && ui.editing?.at === 'day' && ui.editing.id === draft.id && (ui.editing.originDay || ui.editing.date) === (draft.originDay || draft.date)) { layoutDayDrawer(); return; }
        if (ui.wDay) ui.wDay = null;
        ui.confirmDel = null;
        if (!isDay) {
            ui.drawerSession = null; ui.drawerNotice = '';
            ui.calSheet = 'ann'; ui.calSheetView = 'list'; ui.personaBday = null; ui.cardBday = null;
            ui.editing = draft; ui.focusEvent = true;
            cancelPanelReveal();
            refresh(); return;
        }
        draft.originDay ??= ui.selected || draft.date || '';
        ui.editing = draft; ui.focusEvent = false;
        beginDrawerSession('event', draft.originDay, { action: 'event' });
        updateCalendarMonth(true);
    }
    const goToDay = date => {
        if (toDays(date) == null) return;
        ui.selected = date;
        if (ui.view && ui.view !== date.slice(0, 7)) { ui.view = date.slice(0, 7); ui.viewManual = ui.view !== String(state?.storyDate || '').slice(0, 7); }
    };
    const eventTag = ev => birthdayOriginOf(ev) === 'card' ? '角色卡' : birthdayOriginOf(ev) === 'persona' ? '我的人设' : ev?.source === 'auto' ? '自动' : null;
    // 列表/选中日共用的内容回看：保留换行、纯文本；较长内容先轻量收起两行，点“展开”看全文（再长在框内滚动，不吞尾）
    function eventNoteView(ev, key) {
        const raw = typeof ev?.note === 'string' ? ev.note.trim() : '';
        if (!raw) return null;
        ui.evNoteOpen ??= new Set();
        const long = raw.length > 60 || raw.split('\n').length > 2;
        const open = long && ui.evNoteOpen.has(key);
        const box = el('div', { class: 'rc-ev-note-text' + (long && !open ? ' rc-ev-note-clamp' : ''), text: raw });
        if (!long) return box;
        const more = btn(open ? '收起' : '展开', () => {
            const next = !ui.evNoteOpen.has(key);
            if (next) ui.evNoteOpen.add(key); else ui.evNoteOpen.delete(key);
            box.className = 'rc-ev-note-text' + (next ? '' : ' rc-ev-note-clamp');
            more.textContent = next ? '收起' : '展开';
            more.setAttribute('aria-expanded', String(next));
        }, 'rc-link rc-ev-note-more', open ? '收起内容' : '展开完整内容');
        more.setAttribute('aria-expanded', String(open));
        return el('div', { class: 'rc-ev-note-wrap' }, box, more);
    }
    // 内容是否随提醒告诉角色：沿用纪念日卡的“告诉角色”和全局主开关，不另设开关；当天、周年和原有里程碑同一条规则
    function eventNoteHint(draft) {
        const s = S(), ann = s.anniversaries || {}, mode = ann.mode || 'notice';
        if (s.enabled === false) return '插件已停用，内容只给你看。';
        if (s.calendarEnabled === false) return '纪念日已关闭，仍可手动保存，不会告诉角色。';
        if (s.injectEnabled === false) return '现在暂停发给角色，内容只给你看。';
        if (ann.enabled === false || mode === 'player' || mode === 'off') return '“告诉角色”关着，内容只给你看。';
        if (customEmpty('anniversaries', mode)) return '自定义模板未填写，现在不会发给角色。';
        if (birthdayOriginOf(draft) && ann.includeBirthdays !== true) return '“生日也告诉角色”未开，这条生日的内容只给你看。';
        if (draft?.type === 'other') return '只在记录当天把内容告诉角色。';
        return '提醒时，内容会一起告诉角色。';
    }
    // 抽屉内的局部报错只改这一行提示节点的文字与显隐，不重建面板、不抢输入焦点，也不撑动 .rc-body
    function setNodeHidden(n, hide) {
        if (!n) return;
        n.hidden = !!hide;
        if (n.attributes) {
            if (hide) n.setAttribute('hidden', '');
            else if (typeof n.removeAttribute === 'function') n.removeAttribute('hidden');
            else delete n.attributes.hidden;
        }
    }
    function setLocalError(draft, errNode, text) {
        draft.error = text || '';
        if (errNode) { errNode.textContent = draft.error; setNodeHidden(errNode, !draft.error); }

    }
    function eventEditor(draft) {
        // 直接编辑 ui.editing，外部刷新重建面板时保留已输入内容；日期用紧凑年月日（原记录年份不改成年份翻页年）
        const p = draft.ymd ??= ymdParts(draft.date, defaultStoryYear(state));
        const protectedBday = birthdayOriginOf(draft);
        const inDrawer = draft.at === 'day';
        let errNode = null;
        const clearErr = () => { if (draft.error) setLocalError(draft, errNode, ''); };
        // 内容不限字数、不设 maxlength；保留自然换行，长文框内可滚动到底
        const note = longTextArea({ class: 'rc-input rc-ev-note-input', rows: '2', placeholder: '选填，想让角色记住的细节', value: draft.note || '',
            oninput: e => { draft.note = e.target.value; clearErr(); } }, '纪念日内容');
        const bdayNotice = protectedBday
            ? el('small', { class: 'rc-hint rc-ev-bday-hint', text: draft.source === 'card' || draft.source === 'persona' ? '保存后这条生日会成为手动记录，不重复出现。' : '这条生日已是手动记录，不重复出现。' })
            : null;
        const noteHint = el('small', { class: 'rc-hint rc-ev-note-hint', text: eventNoteHint(draft) });
        const kindRow = protectedBday
            ? el('div', { class: 'rc-field rc-ev-fixed-kind' }, el('span', { class: 'rc-field-label', text: '类型' }), el('span', { class: 'rc-fixed-kind', text: EVENT_KIND_LABELS.birthday }))
            : optRow('类型', eventKind(draft.type), EVENT_KIND_LABELS, v => {
                draft.type = draft.origType && eventKind(draft.origType) === v ? draft.origType : v;
                noteHint.textContent = eventNoteHint(draft); // 选项与说明就地更新，不整页重绘
            });
        const nameField = field('名称', el('input', { class: 'rc-input', type: 'text', value: draft.title || '', placeholder: '纪念日名称', oninput: e => { draft.title = e.target.value; clearErr(); } }));
        const dateField = el('div', { class: 'rc-field' }, el('span', { class: 'rc-field-label', text: '日期' }),
            ymdInputs(p, () => { draft.date = ymdDate(p) || (ymdEmpty(p) ? '' : '?'); clearErr(); }, '纪念日日期'));
        const noteField = el('div', { class: 'rc-field rc-ev-note' }, el('span', { class: 'rc-field-label', text: '内容' }), note, noteHint);
        const cancelBtn = btn('取消', () => {
            if (ui.editing !== draft) return;
            if (draft.at === 'day') { cancelDayDraft(draft); return; }
            ui.editing = null;
            if (ui.msg === '先保存或取消正在写的纪念日') ui.msg = '';
            refresh();
        }, 'rc-ghost');
        const saveBtn = btn('保存', () => {
            if (ui.editing !== draft || ui.busy) return; // 已关闭/换聊天丢弃/被替换的旧按钮不再触发写入
            const title = String(draft.title || '').trim();
            if (!title || toDays(draft.date) == null) {
                if (inDrawer) { setLocalError(draft, errNode, '请填写名称和有效日期'); return; }
                ui.msg = '请填写名称和有效日期'; refresh(); return;
            }
            const text = String(draft.note ?? '').trim();
            const type = protectedBday ? (draft.origType || 'birthday') : TYPE_LABELS[draft.type] ? draft.type : 'other';
            const payload = { id: draft.id || newId(), title, date: draft.date, type, source: 'manual', ...(text ? { note: text } : {}) };
            const token = scopeOf(state), wxToken = wxScope(state);
            const birthdaySnapshot = st => ({
                reads: st?.birthdayReads, override: st?.personaBirthdayOverride,
                derived: (st?.events || []).filter(e => birthdayOriginOf(e)).map(e => [e.id, e.date, e.title, e.source]),
            });
            const birthdayBefore = birthdaySnapshot(state);
            act(async () => {
                if (scopeOf(state) !== token || wxScope(state) !== wxToken) throw new Error('聊天或人设已切换，这条纪念日没有保存，请重新操作。');
                const live = typeof api.getState === 'function' ? api.getState() : state;
                if (!live || typeof live !== 'object' || scopeOf(live) !== token) throw new Error('聊天或人设已切换，这条纪念日没有保存，请重新操作。');
                // 编辑既有记录时先核对它仍存在且未删除：已删/已消失的旧草稿不复活、不假报已保存；新建草稿（无 id）照常首次保存
                if (draft.id && !(live.events || []).some(e => e && e.id === draft.id && !e.deleted)) {
                    throw new Error('这条纪念日已被删除或不存在，没有重新保存。如需新增，请取消后重新添加。');
                }
                if (live.settings?.calendarEnabled === false && draft.id && !(live.events || []).some(e => e.id === draft.id && isPureManualEvent(e) && e.date === draft.originDay))
                    throw new Error('这条记录当前不可编辑，请重新选择日期。');
                await api.saveEvent(payload);
                if (draft.at === 'day' && ui.tab === 'calendar') {
                    // 保存后回到发起的当天与操作附近；若改到了新日期且原日已看不到这条记录，则落到新日期当场可见
                    const session = ui.drawerSession;
                    const probe = { type: payload.type, date: payload.date };
                    const originDay = draft.originDay || session?.originDay || payload.date;
                    const target = S().calendarEnabled === false ? payload.date : ([originDay, session?.originSelected, payload.date].find(d => d && eventOnDay(probe, d)) || payload.date);
                    if (ui.editing === draft) ui.editing = null;
                    prepareDayReturn(session, target);
                    goToDay(target);
                } else if (ui.editing === draft) ui.editing = null;
            }, inDrawer ? '' : '已保存', inDrawer ? { scope: wxToken, onSuccessDraw: () => {
                updateCalendarMonth(false); updateEventListRow(payload.id);
                const birthdayAfter = birthdaySnapshot(state);
                if (JSON.stringify(birthdayBefore) !== JSON.stringify(birthdayAfter)) {
                    refreshBirthdaySource();
                    for (const id of new Set([...birthdayBefore.derived, ...birthdayAfter.derived].map(row => row[0])))
                        if (id !== payload.id) updateEventListRow(id);
                }
                renderBar();
            }, onError: err => { if (ui.editing === draft) draft.error = errText(err); } } : undefined);
        }, 'rc-primary');
        if (inDrawer) {
            const draftScope = wxScope(state), originDay = draft.originDay || draft.date;
            let deleteArmed = false;
            const deleteBtn = S().calendarEnabled === false && isPureManualEvent(draft) ? btn('删除', () => {
                if (ui.editing !== draft || ui.busy) return;
                if (!deleteArmed) { deleteArmed = true; deleteBtn.textContent = '确认删除'; return; }
                act(async () => {
                    if (ui.editing !== draft || wxScope(state) !== draftScope || ui.selected !== originDay) throw new Error('日期或聊天已变化，请重新打开后删除。');
                    const live = await api.getState();
                    const current = (live?.events || []).find(e => e.id === draft.id);
                    if (ui.editing !== draft || ui.selected !== originDay || wxScope(live) !== draftScope || live?.settings?.calendarEnabled !== false || !isPureManualEvent(current) || current.date !== originDay)
                        throw new Error('这条记录已变化，请重新打开后删除。');
                    await api.deleteEvent(draft.id);
                    if (ui.editing === draft) ui.editing = null;
                    prepareDayReturn(ui.drawerSession, originDay); goToDay(originDay);
                }, '', { scope: draftScope, onSuccessDraw: () => { updateCalendarMonth(false); renderBar(); }, onError: err => { if (ui.editing === draft) draft.error = errText(err); } });
            }, 'rc-link', '删除这条纪念日', ui.busy) : null;
            const fields = el('div', { class: 'rc-drawer-fields' }, nameField, dateField, kindRow, bdayNotice, noteField);
            errNode = el('small', { class: 'rc-hint rc-warn rc-drawer-error', role: 'alert', text: draft.error || '' });
            setNodeHidden(errNode, !draft.error);
            return el('div', { class: 'rc-card rc-edit rc-ev-edit rc-ev-day', role: 'group', 'aria-label': draft.id ? '编辑纪念日' : '添加纪念日' },
                fields, errNode, el('div', { class: 'rc-row rc-end rc-ev-btns rc-drawer-foot' }, deleteBtn, cancelBtn, saveBtn));
        }
        errNode = el('small', { class: 'rc-hint rc-warn rc-drawer-error', role: 'alert', text: draft.error || '' });
        setNodeHidden(errNode, !draft.error);
        return el('div', { class: 'rc-card rc-edit rc-ev-edit rc-ev-pane', role: 'group', 'aria-label': draft.id ? '编辑纪念日' : '添加纪念日' },
            el('div', { class: 'rc-drawer-fields' }, nameField, dateField, kindRow, bdayNotice, noteField),
            errNode,
            el('div', { class: 'rc-row rc-end rc-ev-btns rc-drawer-foot' }, cancelBtn, saveBtn));
    }
    // 剧情日期自动/手动：宿主 state.dateMode 优先；旧宿主没有时按来源推断
    function storyMode() {
        const m = state?.dateMode;
        if (m === 'auto' || m === 'manual') return m;
        return state?.dateSource === 'manual' ? 'manual' : 'auto';
    }
    // 收起剧情今天的年月日输入，连同它留下的“请填写有效的年月日”与“先点手动”的引导
    function closeStoryPick() {
        ui.storyPick = null; ui.storyAsk = false;
        if (ui.msg === YMD_MSG) ui.msg = '';
    }
    // 手动模式下展开年月日输入：有日期时预填并把月历带到那个月
    function openStoryPick() {
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        ui.storyPick = ymdParts(story, defaultStoryYear(state)); ui.storyAsk = false;
        if (story) { ui.view = story.slice(0, 7); ui.viewManual = false; }
    }
    function setStoryMode(k) {
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        if (k === 'auto') closeStoryPick();
        if (typeof api.setDateMode !== 'function') {
            // 旧宿主：手动=把当前日期定为校准值；自动=交还识别
            if (k === 'auto') return act(() => api.setStoryDate(null), '已改为自动');
            if (story) return act(async () => { await api.setStoryDate(story); openStoryPick(); }, '已改为手动');
            openStoryPick(); refresh(); return;
        }
        return act(async () => {
            const seq = ui.pushSeq;
            await api.setDateMode(k);
            const fresh = await latestSince(seq);
            if (fresh && typeof fresh === 'object') state = fresh;
            if (fresh?.dateMode && fresh.dateMode !== k) throw new Error(`切换到“${STORY_MODE_LABELS[k]}”未写入，请重试`);
            if (k === 'manual') openStoryPick(); // 切入手动即可填写或点月历选日
        }, k === 'manual' ? '已改为手动' : '已改为自动');
    }
    // 剧情今天：一行显示；手动时点开原位换成年月日输入，同时可直接点下方那张月历选日；自动时只显示识别结果
    function storyCard(story) {
        const mode = storyMode();
        // 新宿主的自动模式不保留输入（旧宿主没有日期时“手动”只能先展开输入）
        if (ui.storyPick && mode === 'auto' && typeof api.setDateMode === 'function') closeStoryPick();
        if (mode === 'manual') ui.storyAsk = false;
        const sp = ui.storyPick;
        const commit = d => act(async () => { if (d !== story || storyMode() !== 'manual') await api.setStoryDate(d); ui.storyPick = null; ui.view = d.slice(0, 7); ui.viewManual = false; }, '已设为今天');
        const dateText = dateLabel() || [fullDate(story), wkOf(story)].filter(Boolean).join(' ');
        const label = el('span', { class: 'rc-field-label', text: dateText || '未设定' });
        const estimatedNote = mode === 'auto' && state?.dateEstimated === true && state?.storyDatePrecision !== 'exact'
            ? '日期还未完全确定，当前月日仅作参考；可在“手动”里改。' : '';
        const row = sp
            ? el('div', { class: 'rc-row rc-center rc-story-row rc-editing' },
                ymdInputs(sp, null, '今天'),
                btn('确定', () => { const d = ymdDate(sp); if (!d) { ui.msg = YMD_MSG; refresh(); return; } commit(d); }, 'rc-primary'),
                btn('取消', () => { closeStoryPick(); refresh(); }, 'rc-ghost'))
            : el('div', { class: 'rc-row rc-center rc-story-row' },
                mode === 'manual'
                    ? el('button', { type: 'button', class: 'rc-datefield', 'aria-expanded': 'false', 'aria-label': '今天', onclick: () => { openStoryPick(); refresh(); } },
                        label, el('span', { class: 'rc-datefield-icon', 'aria-hidden': 'true', text: '▾' }))
                    : el('div', { class: 'rc-datefield', 'aria-label': '今天' }, label),
                // ±1 只在手动时出现：自动跟着剧情走，点了会切成手动，容易误会
                story && mode === 'manual' ? btn('−1', () => { ui.viewManual = false; act(() => api.setStoryDate(addDays(story, -1))); }, 'rc-ghost', '前一天') : null,
                story && mode === 'manual' ? btn('+1', () => { ui.viewManual = false; act(() => api.setStoryDate(addDays(story, 1))); }, 'rc-ghost', '后一天') : null);
        // 手动但还没有完整日期：说明是手动锁定，并指出“自动”就是回到识别的入口
        const noDay = toDays(story) == null;
        const lockNote = mode === 'manual' && noDay ? '已手动锁定，还没选日子；点“自动”恢复识别。' : '';
        const note = sp ? '点下方月历的日子，或填写后确定。'
            : ui.storyAsk ? '要自己设日期，先点“手动”。'
            : noDay && (dateLabel() || storyTime()) ? ['还缺完整年月日，周期暂不推算。', lockNote].filter(Boolean).join('')
                : lockNote || estimatedNote || (mode === 'auto' && state?.dateSource === 'none' ? '剧情里还没有可识别的日期。' : '');
        // 自动模式已有完整且确定的剧情日：月历上的今天高亮已经表明是哪天，去掉“自动/手动”与“告诉角色日期”之间
        // 重复的只读“今天”日期行（不留空槽）。手动、无日期/不完整、估算、架空特殊日期仍保留必要状态行。
        const hideTodayRow = mode === 'auto' && toDays(story) != null
            && !(state?.dateEstimated === true && state?.storyDatePrecision !== 'exact')
            && !fictional(story);
        return el('div', { class: 'rc-card rc-story', 'data-mode': mode },
            // 自动/手动整组铺满、两个按钮等宽居中；不再放左侧标签挤偏（组的无障碍名称仍是“日期”）
            el('div', { class: 'rc-story-mode' }, segPick(mode, STORY_MODE_LABELS, k => setStoryMode(k), '日期')),
            hideTodayRow ? null : row,
            note ? el('small', { class: 'rc-hint rc-story-note', text: note }) : null,
            // 聊天日期关闭：日历照常可调，只说明不进聊天也不发送；开着时“告诉角色日期”就在日期区
            S().timeEnabled === false ? el('small', { class: 'rc-hint rc-story-private', text: '聊天日期已关闭：聊天里不显示，也不告诉角色。' }) : dateTell());
    }
    // 告诉角色日期（settings.dateMode notice/off；旧的 player 视为关）：开关在日期区，开着时日期模板收在下面一行
    function dateTell() {
        const date = dateModeOf(S());
        return el('div', { class: 'rc-tell-block rc-date-tell' },
            tellFold('tell:date', date === 'notice' ? '会告诉' : '不告诉',
                toggle('告诉角色日期', date === 'notice', v => {
                    const m = v ? 'notice' : 'off';
                    if (m !== date) switchMode('date', m, v ? '告诉角色日期' : '不告诉角色日期');
                }),
                date === 'notice' ? modeBlock('date', 'notice', t => api.updateSettings({ dateTemplate: t }), '日期模板') : null));
    }
    // ---------- 天候（日历页里的折叠入口，不另开页） ----------
    // 月历一次取整月（宿主按聊天与月份缓存）；没有该接口时退回逐日读取
    function monthWeather(ym) {
        if (!ym || typeof api.getWeatherMonth !== 'function') return null;
        if (ui.monthCache?.ym === ym && ui.monthCache.scope === wxScope(state)) return ui.monthCache.data;
        try {
            const m = api.getWeatherMonth(ym);
            if (m && typeof m === 'object' && typeof m.then !== 'function') { ui.monthCache = { ym, scope: wxScope(state), data: m }; return m; }
            return null;
        } catch (err) { globalThis.console?.warn?.('[潮汐月信] 读取月天候失败', err); return null; }
    }
    function weatherFor(date, month) {
        if (month && Object.hasOwn(month, date)) return { status: 'ok', data: month[date] };
        if (typeof api.getWeatherForDate !== 'function') return { status: 'none' };
        ui.wHist ??= {};
        if (ui.wHist[date]) return ui.wHist[date];
        let r;
        try { r = api.getWeatherForDate(date); } catch (err) { return { status: 'error', error: errText(err) }; }
        if (r && typeof r.then === 'function') {
            const rec = ui.wHist[date] = { status: 'loading' };
            r.then(v => { if (ui.wHist?.[date] === rec) ui.wHist[date] = { status: 'ok', data: v }; },
                err => { if (ui.wHist?.[date] === rec) ui.wHist[date] = { status: 'error', error: errText(err) }; })
                .finally(() => { if (!ui.destroyed) refresh(); });
            return rec;
        }
        return { status: 'ok', data: r };
    }
    const personName = p => str(p?.name) || (p?.id === 'user' ? '我' : p?.id === 'character' ? '角色' : String(p?.id || '').replace(/^person:/, '') || '未命名');
    const pick = (data, id) => (Array.isArray(data?.people) ? data.people.find(p => p && p.id === id) : null) || null;
    // 可按人校正的人物：当天与今天有事实的真实人物（含 person: 配角）；用户始终可校正；
    // 除用户外一个都没有时（如空聊天）留当前角色，保留手动校准
    function editPeople(data) {
        const map = new Map();
        for (const p of [...factPeople(data), ...factPeople(state?.weather)]) if (!map.has(p.id)) map.set(p.id, p);
        if (!map.has('user')) map.set('user', pick(data, 'user') || pick(state?.weather, 'user') || { id: 'user' });
        if (![...map.keys()].some(id => id !== 'user')) map.set('character', pick(data, 'character') || pick(state?.weather, 'character') || { id: 'character' });
        return sortPeople([...map.values()]);
    }
    const indoorOn = () => indoorTempOn(S());
    // 温度输入：空串为 null；无效返回 undefined
    function tempInput(v) {
        const t = String(v ?? '').trim();
        if (!t) return null;
        const n = Number(t);
        return Number.isFinite(n) && n >= -90 && n <= 60 ? n : undefined;
    }
    const climateOf = p => {
        const c = p?.climate;
        if (!c || typeof c !== 'object' || !Object.hasOwn(CLIMATE_LABELS, c.type)) return { type: 'auto', min: '', max: '', weatherTypes: [] };
        return { type: c.type, min: tempOf(c.min) ?? '', max: tempOf(c.max) ?? '', weatherTypes: Array.isArray(c.weatherTypes) ? c.weatherTypes.filter(k => Object.hasOwn(CLIMATE_WEATHER, k)) : [] };
    };
    function climateBlock(d) {
        const c = d.climate;
        const num = (k, label) => field(label, el('input', { class: 'rc-input rc-num', type: 'number', min: '-90', max: '60', step: '1', inputmode: 'decimal', 'aria-label': label, value: c[k] ?? '',
            oninput: e => { c[k] = e.target.value; } }), 'rc-preg-prob');
        // 气候直接可选，不再套一层折叠；选“自定义”才露出范围与天气类型
        return el('div', { class: 'rc-wx-climate-box' },
            optRow('气候', c.type, CLIMATE_LABELS, k => { c.type = k; refresh(); }, 'rc-wx-climate'),
            c.type === 'custom' ? [
                el('div', { class: 'rc-row rc-center rc-wx-range' }, num('min', '最低°C'), num('max', '最高°C')),
                el('div', { class: 'rc-seg rc-react-phases', role: 'group', 'aria-label': '天气类型' },
                    Object.entries(CLIMATE_WEATHER).map(([k, t]) => pressBtn(t, c.weatherTypes.includes(k), () => {
                        c.weatherTypes = c.weatherTypes.includes(k) ? c.weatherTypes.filter(x => x !== k) : [...c.weatherTypes, k];
                        refresh();
                    }, t))),
                infoText('天气类型', '不选天气类型表示不限。', 'weather-edit'),
            ] : null);
    }
    // 小锁：只放在真的手动固定的字段旁；没锁不显示。可点时解锁该项
    const LOCK_NAMES = { location: '地区', weather: '天气', temperature: '室外温度', indoorTemperature: '室温' };
    function lockIcon(field, onUnlock) {
        const name = LOCK_NAMES[field];
        if (!onUnlock) return el('span', { class: 'rc-lock', role: 'img', 'aria-label': `${name}已手动固定`, title: `${name}已手动固定`, 'data-lock': field });
        const b = el('button', { type: 'button', class: 'rc-lock rc-lock-btn', 'aria-label': `${name}已手动固定，点按恢复自动`, title: `${name}已手动固定，点按恢复自动`, 'data-lock': field, onclick: onUnlock });
        return b;
    }
    const WX_KIND_CHOICES = ['晴', '多云', '阴', '雨', '雷雨', '雪', '雾'];
    function weatherChipsGrid(getVal, setVal, ariaLabel) {
        const grid = el('div', { class: 'rc-wx-kinds', role: 'group', 'aria-label': ariaLabel });
        const sync = () => {
            const cur = String(getVal() ?? '').trim();
            for (const b of grid.children) {
                const on = b.getAttribute('data-wx-label') === cur;
                setCls(b, 'rc-on', on);
                b.setAttribute('aria-pressed', String(on));
            }
        };
        for (const labelText of WX_KIND_CHOICES) {
            grid.appendChild(el('button', { type: 'button', class: 'rc-btn rc-wx-kind-btn' + (String(getVal() ?? '').trim() === labelText ? ' rc-on' : ''),
                'data-wx-label': labelText, 'aria-pressed': String(String(getVal() ?? '').trim() === labelText), text: labelText,
                onclick: () => { setVal(labelText); sync(); } }));
        }
        return { node: grid, sync };
    }
    function weatherTempCell(key, labelText, attrs, lockNode, vals, onInput, lockFirst = false) {
        const inputEl = el('input', { class: 'rc-input rc-temp-num', ...attrs, 'aria-label': labelText, value: vals[key] ?? '', oninput: e => { vals[key] = e.target.value; onInput?.(); } });
        return el('div', { class: 'rc-temp-item' },
            el('span', { class: 'rc-temp-k' }, labelText === '室内°C' ? '室内' : '室外', lockNode || null),
            inputEl,
            el('span', { class: 'rc-temp-unit', 'aria-hidden': 'true', text: '°' }));
    }
    // region：按地区校正时的地区名（不用人名）；p.id 原样传给宿主，校正后宿主可能换新 id，下次按新快照的 id
    function weatherEditor(p, region = null) {
        const s = S(), d = ui.wEdit;
        // 只有地区（场所与房间已撤掉，不显示也不提交，旧数据留在宿主）；地区始终可校正
        const locKeys = ['region'];
        const wxOk = s.weatherCondition !== false, tOk = outdoorTempOn(s), inOk = indoorOn();
        const unlock = field => (p.locks?.[field] && (field !== 'indoorTemperature' || inOk)
            ? lockIcon(field, typeof api.unlockWeatherPerson === 'function' ? () => act(async () => { await api.unlockWeatherPerson(p.id, field); ui.wEdit = null; }, `${LOCK_NAMES[field]}已恢复自动`) : null) : null);
        let chipsSync = null;
        const lineRow = (labelText, boxNode, lockNode, cls = '') => el('div', { class: 'rc-wx-line-row ' + cls },
            el('span', { class: 'rc-field-label rc-wx-line-k rc-lock-row' }, labelText, lockNode || null), boxNode);
        const numAttrs = { type: 'number', inputmode: 'decimal', step: '0.1', min: '-90', max: '60', maxlength: null };
        const changed = k => String(d.vals[k] ?? '').trim() !== String(d.orig[k] ?? '').trim();
        const save = () => {
            const patch = {};
            // 位置只提交地区；隐藏的场所/房间不带上，避免被清空
            if (locKeys.some(changed)) for (const k of locKeys) patch[k] = String(d.vals[k] ?? '').trim();
            if (wxOk && changed('weather')) patch.weather = String(d.vals.weather ?? '').trim();
            for (const [k, ok] of [['temperature', tOk], ['indoorTemperature', inOk]]) {
                if (!ok || !changed(k)) continue;
                const n = tempInput(d.vals[k]);
                if (n === undefined) { ui.msg = '温度请填 -90 到 60 的数字'; refresh(); return; }
                patch[k] = n;
            }
            const c = d.climate;
            if (JSON.stringify(c) !== JSON.stringify(d.origClimate)) {
                if (c.type === 'auto') patch.climate = null;
                else if (c.type === 'custom') {
                    const lo = tempInput(c.min), hi = tempInput(c.max);
                    if (lo == null || hi == null || lo > hi) { ui.msg = '自定义气候请填最低、最高温度（-90 到 60，最低不高于最高）'; refresh(); return; }
                    patch.climate = { type: 'custom', min: lo, max: hi, weatherTypes: [...c.weatherTypes] };
                } else patch.climate = { type: c.type };
            }
            if (!Object.keys(patch).length) { ui.wEdit = null; refresh(); return; }
            act(async () => { await api.setWeatherPerson(p.id, patch); ui.wEdit = null; }, '已校正');
        };
        const locLock = unlock('location');
        const regionInput = el('input', { class: 'rc-input rc-wx-field-input', type: 'text', maxlength: '40', autocomplete: 'off', 'aria-label': '地区', value: d.vals.region ?? '',
            oninput: e => { d.vals.region = e.target.value; } });
        const weatherInput = wxOk ? el('input', { class: 'rc-input rc-wx-field-input', type: 'text', maxlength: '20', autocomplete: 'off', placeholder: '如 小雨', 'aria-label': '天气', value: d.vals.weather ?? '',
            oninput: e => { d.vals.weather = e.target.value; chipsSync?.(); } }) : null;
        const chips = wxOk ? weatherChipsGrid(() => d.vals.weather, v => { d.vals.weather = v; if (weatherInput) weatherInput.value = v; }, '天气种类选择') : null;
        if (chips) chipsSync = chips.sync;
        return el('div', { class: 'rc-card rc-edit rc-wx-edit', 'data-person': region == null ? p.id : null, 'data-region': region == null ? null : p.id, role: 'group', 'aria-label': `校正${region ?? personName(p)}的天候` },
            lineRow('地区', regionInput, locLock, 'rc-wx-region-line'),
            wxOk ? lineRow('天气', weatherInput, unlock('weather'), 'rc-wx-kind-line') : null,
            chips ? chips.node : null,
            tOk || inOk ? el('div', { class: 'rc-row rc-wx-temps rc-temp-grid' },
                inOk ? weatherTempCell('indoorTemperature', '室内°C', { ...numAttrs, placeholder: '当前' }, unlock('indoorTemperature'), d.vals) : null,
                tOk ? weatherTempCell('temperature', '室外°C', numAttrs, unlock('temperature'), d.vals) : null) : null,
            infoText('天候校正', '点小锁恢复自动，室温换日或换地点后失效。', 'weather-edit'),
            climateBlock(d),
            el('div', { class: 'rc-row rc-end rc-wx-edit-foot' },
                btn('取消', () => { ui.wEdit = null; refresh(); }, 'rc-ghost'),
                btn('保存', save, 'rc-primary')));
    }
    // 打开某人的校正：编辑框只用此人自己的原值（不用场景合并后的地区与天气），保留原始精度
    function openWeatherEdit(p) {
        const v = k => str(p[k]);
        const n = k => (tempOf(p[k]) == null ? '' : String(tempOf(p[k])));
        const vals = { region: v('region'), weather: v('weather'), temperature: n('temperature'), indoorTemperature: n('indoorTemperature') };
        const climate = climateOf(p);
        ui.wEdit = { id: p.id, vals: { ...vals }, orig: vals, climate: { ...climate, weatherTypes: [...climate.weatherTypes] }, origClimate: climate };
        refresh();
    }
    // 室外：天气 · 现在室外温度 · 今日低高温；室温不放在这里
    function skyLine(sky) {
        const t = tempText(sky.temperature);
        return [str(sky.weather), t ? `室外 ${t}` : ''].filter(Boolean).join(' · ');
    }
    // 一个人一整行：名字在左，个人差异（场所/房间/室温，或异地时的地点与天气）在中间，最右是看得见的“校正”
    function personRow(p, info, editable) {
        const name = personName(p);
        const editing = editable && ui.wEdit?.id === p.id;
        const fix = editable ? pencilBtn(() => openWeatherEdit(p), `校正${name}`, 'rc-ghost rc-wx-fix' + (editing ? ' rc-on' : ''), `校正当前天候：${name}`) : null;
        if (fix) fix.setAttribute('aria-expanded', String(!!editing));
        return el('div', { class: 'rc-wx-person' + (editing ? ' rc-cur' : ''), 'data-person': p.id },
            el('div', { class: 'rc-wx-prow' },
                el('span', { class: 'rc-wx-name', 'data-person': p.id, title: name, text: name }),
                el('span', { class: 'rc-wx-info' }, info),
                fix),
            editing ? weatherEditor(p) : null);
    }
    // 按地区一行：“地区名　晴 · 室内 22°　室外 15° · 今日10~18°　校正”；温度只有一项时只写那一项，缺的不补造
    function regionRow(r, label, editable) {
        const s = S(), editing = editable && ui.wEdit?.id === r.id;
        const fix = editable ? pencilBtn(() => openWeatherEdit(r), `校正${label}`, 'rc-ghost rc-wx-fix' + (editing ? ' rc-on' : ''), `校正当前天候：${label}`) : null;
        if (fix) fix.setAttribute('aria-expanded', String(!!editing));
        const rs = regionSky(r, s), temps = skyTempText(rs), range = rangeText(rs);
        const skyTitle = [str(rs.weather), tempPair(rs.indoorTemperature, rs.temperature)].filter(Boolean).join(' · ');
        const locks = ['weather', 'temperature', 'indoorTemperature'].filter(k => r.locks?.[k] && (k !== 'indoorTemperature' || indoorOn()) && (k !== 'temperature' || outdoorTempOn(s))).map(k => lockIcon(k));
        return el('div', { class: 'rc-wx-person rc-wx-region' + (editing ? ' rc-cur' : ''), 'data-region': r.id },
            el('div', { class: 'rc-wx-prow' },
                el('span', { class: 'rc-wx-name', 'data-region': r.id, title: label, text: label }, r.locks?.location && regionRealName(r, s) ? lockIcon('location') : null),
                el('span', { class: 'rc-wx-info' },
                    temps ? el('span', { class: 'rc-wx-sky', title: skyTitle || null }, temps, locks) : null,
                    range ? el('span', { class: 'rc-wx-today', text: `${ui.selected && ui.selected !== state?.storyDate ? '当天' : '今日'}${range}` }) : null),
                fix),
            editing ? weatherEditor(r, label) : null);
    }
    // 某天可校正的地区：当天快照的地区；一个都没有时留“当前场景”（region:scene），没识别地区也能校正
    function editRegions(data) {
        const rows = regionRows(data);
        return rows.length ? rows : [{ id: UNKNOWN_REGION, name: '当前场景' }];
    }
    // 只有一个人时小锁可准确标在被固定的天气/温度旁；多人合并时只在校正页对应字段旁显示
    const skyLocks = g => {
        const solo = g.list.length === 1 ? g.list[0] : null;
        return solo ? ['weather', 'temperature'].filter(k => solo.locks?.[k]).map(k => lockIcon(k)) : [];
    };
    // 共同场景：天气与现在室外温度紧接在日期后，只写一次（如“晴 22°”）；没有读数时不占位
    function nowSky(g) {
        const text = skyText(g.sky);
        if (!text) return null;
        const t = tempText(g.sky.temperature);
        return el('span', { class: 'rc-wx-sky rc-wx-now', title: [str(g.sky.weather), t ? `室外${t}` : ''].filter(Boolean).join(' · ') }, text, skyLocks(g));
    }
    // 场景这一行：地点（有才写，不写“地点未知”等占位）旁边是共同的室外天气。
    // shared 时天气与室外温度已在日期后，这一行只留今日低高温、地点与共同差异
    function sceneParts(g, common, shared = false) {
        const r = rangeText(g.sky);
        const sky = shared ? '' : skyLine(g.sky);
        const solo = g.list.length === 1 ? g.list[0] : null;
        const spot = groupSpot(g);
        const locLock = solo?.locks?.location && spot ? lockIcon('location') : null;
        return [
            spot ? el('span', { class: 'rc-wx-spot rc-item-title' }, el('b', { text: spot }), locLock) : null,
            sky ? el('span', { class: 'rc-wx-sky' }, sky, skyLocks(g)) : null,
            r ? el('span', { class: 'rc-wx-today', text: `${ui.selected && ui.selected !== state?.storyDate ? '当天' : '今日'}${r}` }) : null,
            common ? el('span', { class: 'rc-wx-common', text: common }) : null,
        ].filter(Boolean);
    }
    // 一个场景一块。shared：全场只有这一份室外天气，天气与室外温度在日期后（见 weatherFold），
    // 场景行只留地点、今日低高温和共同差异，不归到某个人名下；
    // 多个场景时，单人场景把地点和天气直接放在名字旁，多人场景先写一行场景再列人
    function sceneBlock(g, editable, shared, rest = []) {
        const { common, each } = groupExtras(g, indoorText);
        const inline = !shared && g.list.length === 1;
        // 单人时房间与室温是这个人自己的，放在他的行上，不挂到场景行
        const personal = g.list.length === 1;
        const parts = sceneParts(g, personal ? '' : common, shared);
        const extraOf = i => [personal ? common : '', each[i]].filter(Boolean).join(' · ');
        const rows = g.list.map((p, i) => [p, () => personRow(p,
            [inline ? parts : null, extraOf(i) ? el('span', { class: 'rc-wx-extra', text: extraOf(i) }) : null], editable)]);
        for (const p of rest) rows.push([p, () => personRow(p, null, true)]);
        // 同一场景里玩家始终第一、当前角色其次（没有天候记录的人也按这个顺序，不排到末尾）
        const rank = p => (p?.id === 'user' ? 0 : p?.id === 'character' ? 1 : 2);
        const order = rows.map((r, i) => [r, i]).sort((a, b) => rank(a[0][0]) - rank(b[0][0]) || a[1] - b[1]).map(x => x[0]);
        return el('div', { class: 'rc-wx-scene' + (shared ? ' rc-wx-shared' : ''), 'data-people': g.list.map(p => p.id).join(',') },
            !inline && parts.length ? el('div', { class: 'rc-wx-line' }, parts) : null,
            order.map(r => r[1]()));
    }
    // 单日天气：默认只改这一天，不改剧情日；恢复即清除当日覆盖。
    // 室温只在剧情今天的有效当前场景出现，复用宿主原手动场景室温存储，不给室温加跨天覆盖、不锁死室外。
    function dayWeatherChoices(src, isToday, rmode) {
        if (rmode) {
            const first = src?.regions?.[0];
            if (isToday && first && typeof first.id === 'string' && first.id) return [first];
            return editRegions(src);
        }
        return editPeople(src);
    }
    const dayTempStr = v => (tempOf(v) == null ? '' : String(tempOf(v)));
    function dayWeatherVals(p, inOk) {
        return { weather: str(p?.weather), temperature: dayTempStr(p?.temperature), indoorTemperature: inOk ? dayTempStr(p?.indoorTemperature) : '' };
    }
    function todayIndoorTargetOk(id, rmode) {
        const cur = state?.weather;
        if (!cur || typeof cur !== 'object') return false;
        if (rmode) return Array.isArray(cur.regions) && !!cur.regions[0] && cur.regions[0].id === id;
        return !!pick(cur, id);
    }
    function makeDayWeatherDraft(date, storyOk, month) {
        const inOk = indoorOn(), isToday = date === storyOk && !!storyOk;
        const src = isToday && state?.weather ? state.weather : weatherFor(date, month || monthWeather(String(date).slice(0, 7))).data;
        const rmode = regionMode(src) || (src == null && regionMode(state?.weather));
        const choices = dayWeatherChoices(src, isToday, rmode);
        const id = rmode ? (choices[0]?.id || UNKNOWN_REGION) : (choices.some(x => x.id === 'user') ? 'user' : choices[0]?.id) || 'user';
        const p = (rmode ? choices.find(x => x.id === id) : (pick(src, id) || choices.find(x => x.id === id))) || {};
        const vals = dayWeatherVals(p, inOk);
        let context = null;
        try { context = typeof state?.weatherSceneContext === 'function' ? state.weatherSceneContext(id) : api.getWeatherDaySceneContext?.(id) || null; } catch { /* invalid scene: save will refuse */ }
        return { date, id, vals: { ...vals }, orig: { ...vals }, originDay: date, scope: wxScope(state), storyAtOpen: state?.storyDate ?? null, sceneRegion: str(p.region), sceneContext: context, error: '' };
    }
    function dayEditor(month) {
        const w = ui.wDay;
        const s = S();
        const storyOk = toDays(state?.storyDate) != null ? state.storyDate : null;
        const isToday = w.date === storyOk && !!storyOk;
        // 今天的读数始终从当前场景 state.weather 读；其他日子读这一天的快照
        const dayData = isToday && state?.weather ? state.weather : weatherFor(w.date, month || monthWeather(String(w.date).slice(0, 7))).data;
        const rmode = regionMode(dayData) || (dayData == null && regionMode(state?.weather));
        const choices = dayWeatherChoices(dayData, isToday, rmode);
        // 不按场景变化悄悄重定向 w.id：原目标不在当前名单里就明确提示，不写入新场景
        const targetOk = choices.some(x => x.id === w.id);
        const nameOf = x => (rmode ? regionLabel(x, Math.max(0, choices.indexOf(x)), choices.length, s) : personName(x));
        const p = (rmode ? choices.find(x => x.id === w.id) : pick(dayData, w.id)) || choices.find(x => x.id === w.id) || { id: w.id };
        const wxOk = s.weatherCondition !== false, tOk = outdoorTempOn(s), inOk = indoorOn();
        const curIndoorOk = isToday && targetOk && w.scope === wxScope(state) && w.storyAtOpen === (state?.storyDate ?? null)
            && todayIndoorTargetOk(w.id, rmode) && (!rmode || str(dayData?.regions?.[0]?.region) === w.sceneRegion);
        const showIndoor = inOk && isToday, indoorEditable = showIndoor && curIndoorOk;
        let errNode = null;
        const fail = msg => { setLocalError(w, errNode, msg); };
        const clearErr = () => { if (w.error && !w.invalid) setLocalError(w, errNode, ''); };
        const input = (k, label, attrs) => field(label, el('input', { class: 'rc-input', type: 'text', autocomplete: 'off', 'aria-label': label, value: w.vals[k] ?? '',
            oninput: e => { w.vals[k] = e.target.value; clearErr(); }, ...attrs }));
        const closeSaved = (session, targetDay, text) => {
            ui.wDay = null; ui.wHist = null;
            if (text) ui.dayStatus = { date: targetDay, text, scope: w.scope };
            prepareDayReturn(session, targetDay);
            goToDay(targetDay);
        };
        // 只提交用户真的改了、且开关开启的字段；没改的字段不带上，避免把当天的模拟值锁死（如晴改雪时不锁温度）
        const save = () => {
            if (ui.wDay !== w || ui.busy || w.invalid) return;
            if (ui.selected !== w.date || !w.sceneContext?.sceneKey || !w.sceneContext?.chatKey) { w.invalid = true; fail('天气场景或日期已变化，请重新打开后再编辑'); return; }
            const sNow = S(), curStory = state?.storyDate || null, storyNowOk = toDays(curStory) != null;
            if (!targetOk) { fail('这一天原来的场景已变化，请取消后重新选择。'); return; }
            const wxNow = sNow.weatherCondition !== false, tNow = outdoorTempOn(sNow), inNow = indoorOn();
            const patch = {};
            if (wxNow && changedKey(w, 'weather')) patch.weather = String(w.vals.weather ?? '').trim() || null;
            if (tNow && changedKey(w, 'temperature')) {
                const t = tempInput(w.vals.temperature);
                if (t === undefined) { fail('温度请填 -90 到 60 的数字'); return; }
                patch.temperature = t;
            }
            if (inNow && changedKey(w, 'indoorTemperature')) {
                // 室内与室外一起校验：室内已不允许保存时整单拒绝，绝不只写一半
                if (!storyNowOk || w.date !== curStory || !indoorEditable || !todayIndoorTargetOk(w.id, rmode)) { fail('当前场景或剧情日期已变化，这次修改没有保存，请重新打开后再改。'); return; }
                const n = tempInput(w.vals.indoorTemperature);
                if (n === undefined) { fail('室内温度请填 -90 到 60 的数字'); return; }
                patch.indoorTemperature = n;
            }
            const hasIndoorPatch = Object.hasOwn(patch, 'indoorTemperature');
            const hasOutdoorPatch = Object.hasOwn(patch, 'weather') || Object.hasOwn(patch, 'temperature');
            if (hasIndoorPatch && typeof api.setWeatherDayScene !== 'function' && typeof api.setWeatherPerson !== 'function') { fail('当前版本不能保存室温修改，这次没有写入。'); return; }
            if (hasOutdoorPatch && typeof api.setWeatherDay !== 'function') { fail('当前版本不能修改这一天天气，这次没有写入。'); return; }
            if (!Object.keys(patch).length) { closeSaved(ui.drawerSession, ui.drawerSession?.originSelected || w.originDay || w.date, ''); refresh(); return; }
            const session = ui.drawerSession, targetDay = session?.originSelected || w.originDay || w.date, scope = w.scope;
            act(async () => {
                if (ui.wDay !== w || wxScope(state) !== scope) throw new Error('聊天或页面已切换，这次修改没有保存，请重新操作。');
                if (ui.selected !== w.date) throw new Error('编辑日期已变化，请重新打开后再编辑');
                if (typeof api.setWeatherDayScene !== 'function') throw new Error('当前版本无法校验天气场景，请更新后重新打开');
                await api.setWeatherDayScene(w.id, w.date, patch, { chatKey: w.sceneContext.chatKey, storyDate: w.storyAtOpen, date: w.date, sceneKey: w.sceneContext.sceneKey, dayDraft: true });
                if (ui.wDay === w) closeSaved(session, targetDay, '已改这一天');
            }, '', { scope, onSuccessDraw: () => { updateCalendarMonth(false); renderBar(); }, onError: err => { if (ui.wDay === w) { w.invalid = true; w.error = err?.code === 'WEATHER_SCENE_CHANGED' ? '天气场景已变化，请重新打开后再编辑' : errText(err); } } });
        };
        const restore = () => {
            if (ui.wDay !== w || ui.busy || w.invalid) return;
            const session = ui.drawerSession, targetDay = session?.originSelected || w.originDay || w.date, scope = w.scope;
            act(async () => {
                if (ui.wDay !== w || wxScope(state) !== scope) throw new Error('聊天或页面已切换，未恢复。');
                if (ui.selected !== w.date || !w.sceneContext?.sceneKey || !w.sceneContext?.chatKey || typeof api.setWeatherDayScene !== 'function') throw new Error('天气场景或日期已变化，请重新打开后再编辑');
                await api.setWeatherDayScene(w.id, w.date, null, { chatKey: w.sceneContext.chatKey, storyDate: w.storyAtOpen, date: w.date, sceneKey: w.sceneContext.sceneKey, dayDraft: true });
                closeSaved(session, targetDay, '已恢复');
            }, '', { scope, onSuccessDraw: () => { updateCalendarMonth(false); renderBar(); }, onError: err => { if (ui.wDay === w) { w.invalid = true; w.error = err?.code === 'WEATHER_SCENE_CHANGED' ? '天气场景已变化，请重新打开后再编辑' : errText(err); } } });
        };
        const whoRow = choices.length > 1 && !rmode
            ? segPick(w.id, choices.map(x => [x.id, nameOf(x)]), k => {
                if (ui.wDay !== w) return;
                if (wDayDirty(w)) { fail('先保存或取消当前修改，再换人。'); return; }
                const q2 = pick(dayData, k) || {};
                const vals = dayWeatherVals(q2, indoorOn());
                let sceneContext = null; try { sceneContext = typeof state?.weatherSceneContext === 'function' ? state.weatherSceneContext(k) : api.getWeatherDaySceneContext?.(k) || null; } catch { /* unavailable */ }
                ui.wDay = { ...w, id: k, vals: { ...vals }, orig: { ...vals }, sceneRegion: str(q2.region), sceneContext, error: '' };
                refresh();
            }, '改谁的天气')
            : el('b', { class: 'rc-wx-day-who', text: nameOf(p) });
        let dayChipsSync = null;
        const dayWeatherInput = wxOk ? el('input', { class: 'rc-input rc-wx-field-input', type: 'text', maxlength: '20', autocomplete: 'off', placeholder: '如 小雨', 'aria-label': '天气', value: w.vals.weather ?? '',
            oninput: e => { w.vals.weather = e.target.value; clearErr(); dayChipsSync?.(); } }) : null;
        const dayChips = wxOk ? weatherChipsGrid(() => w.vals.weather, v => { w.vals.weather = v; if (dayWeatherInput) dayWeatherInput.value = v; clearErr(); }, '单日天气种类选择') : null;
        if (dayChips) dayChipsSync = dayChips.sync;
        const dayTempAttrs = { type: 'number', inputmode: 'decimal', step: '0.1', min: '-90', max: '60' };
        const dayTempItem = (k, labelText, extraAttrs) => el('div', { class: 'rc-temp-item' },
            el('span', { class: 'rc-temp-k', text: labelText === '室内°C' ? '室内' : '室外' }),
            el('input', { class: 'rc-input rc-temp-num', ...dayTempAttrs, ...extraAttrs, 'aria-label': labelText, value: w.vals[k] ?? '',
                oninput: e => { w.vals[k] = e.target.value; clearErr(); } }),
            el('span', { class: 'rc-temp-unit', 'aria-hidden': 'true', text: '°' }));
        const fields = el('div', { class: 'rc-drawer-fields' },
            el('div', { class: 'rc-explained rc-wx-day-subject' }, whoRow,
                infoText('单日天气', ['只改所选这天，不改今天日期，恢复时保留室温。', !isToday && inOk ? '室温只改剧情今天的当前场景，这一天只改天气和室外。' : ''].filter(Boolean), 'weather-day')),
            wxOk ? el('div', { class: 'rc-wx-line-row' }, el('span', { class: 'rc-field-label rc-wx-line-k', text: '天气' }), dayWeatherInput) : null,
            dayChips ? dayChips.node : null,
            (tOk || showIndoor) ? el('div', { class: 'rc-row rc-wx-temps rc-temp-grid' },
                showIndoor ? dayTempItem('indoorTemperature', '室内°C', { placeholder: '自动', disabled: !indoorEditable }) : null,
                tOk ? dayTempItem('temperature', '室外°C', {}) : null) : null,
            showIndoor && !indoorEditable ? el('small', { class: 'rc-hint rc-warn', text: '当前场景或日期已变化，室温需取消后重新打开才能改。' }) : null,
            !targetOk ? el('small', { class: 'rc-hint rc-warn', text: '这一天原来的场景已不在记录里，请取消后重新选择。' }) : null);
        errNode = el('small', { class: 'rc-hint rc-warn rc-drawer-error', role: 'alert', text: w.error || '' });
        setNodeHidden(errNode, !w.error);
        const foot = el('div', { class: 'rc-row rc-end rc-ev-btns rc-drawer-foot' },
            p.dayOverride && targetOk ? btn('恢复', restore, 'rc-ghost rc-restore-left', '恢复这一天', ui.busy) : null,
            btn('取消', () => { if (ui.wDay !== w) return; cancelDayWeather(w); }, 'rc-ghost'),
            btn('保存', save, 'rc-primary', undefined, ui.busy || !targetOk));
        return el('div', { class: 'rc-card rc-edit rc-wx-day', role: 'group', 'aria-label': '单日天气编辑' }, fields, errNode, foot);
    }
    function changedKey(w, k) { return String(w.vals[k] ?? '').trim() !== String(w.orig?.[k] ?? '').trim(); }
    // 按地区的天候卡只列当前场景；地名仍由日历的地区开关控制。
    function weatherHeadLine(head, date, story, sharedNow = null, dayEdit = null) {
        return el('div', { class: 'rc-wx-head' },
            el('b', { class: 'rc-wx-title', text: '天候' }),
            dayEdit || null,
            el('span', { class: 'rc-wx-when' }, el('span', { class: 'rc-sub', text: head }), sharedNow || null),
            date ? btn('回到今天', () => { ui.selected = null; if (story) { ui.view = story.slice(0, 7); ui.viewManual = false; } refresh(); }, 'rc-link') : null);
    }
    function regionFold(d, { date, data, note, editable, story }) {
        const s = S();
        const facts = regionRows(data);
        const rows = editable ? editRegions(data) : facts;
        // 正在校正的地区已不在快照里（如把当前场景改成上海后宿主换了新 id）：收起旧编辑，不按旧 id 写入
        if (ui.wEdit && !rows.some(r => r.id === ui.wEdit.id)) ui.wEdit = null;
        const day = date || (toDays(data?.date) != null ? data.date : story);
        const when = !date && day === story && dateEstimated() && dateLabel() ? dateLabel() : dayText(day);
        const head = date ? when : when ? `今天 · ${when}` : '今天';
        const empty = !note && !facts.length;
        const hidden = empty && regionMode(data) && data.regions[0]?.hasHiddenPlace === true;
        const skyOn = s.weatherCondition !== false || outdoorTempOn(s) || indoorTempOn(s);
        const unseen = `还没识别到${skyOn ? '天候和地点' : '地点'}。`;
        const emptyText = hidden ? '' : date ? '这天没有可靠记录。' : unseen;
        d.appendChild(weatherHeadLine(head, date, story, null, dayWeatherPencil(ui.selected)));
        d.appendChild(el('div', { class: 'rc-wx-body' },
            note ? el('small', { class: 'rc-hint' + (note.startsWith('读取失败') ? ' rc-warn' : ''), text: note }) : null,
            empty && emptyText ? el('small', { class: 'rc-hint rc-wx-empty', text: emptyText }) : null,
            el('div', { class: 'rc-wx-list rc-wx-regions' + (rows.length === 1 ? ' rc-wx-one' : '') },
                rows.map((r, i) => regionRow(r, regionLabel(r, i, rows.length, s), editable)))));
        return d;
    }
    // 天候卡底部：显示什么与告诉角色天候，就近设置（与纪念日卡的“告诉角色纪念日”同一写法）
    // 温度是上级开关（weatherTempEnabled），下面缩进成对“室外温度”“室内温度”（weatherTemperature / weatherIndoor）。
    // 上级关闭时两项保留勾选但置灰不可点；上级切换只写自己，再开即按原勾选恢复
    function weatherControls() {
        const s = S();
        const mode = Object.hasOwn(WEATHER_MODE_LABELS, s.weatherMode) ? s.weatherMode : 'notice';
        const master = tempMasterOn(s);
        const temp = toggle('温度', master, v => setS({ weatherTempEnabled: v }));
        temp.setAttribute('data-k', 'weatherTempEnabled');
        const child = (k, label) => {
            const n = toggle(label, s[k] !== false, v => { if (tempMasterOn(S())) setS({ [k]: v }); }, null, null, !master);
            n.setAttribute('data-k', k);
            return n;
        };
        const temps = el('div', { class: 'rc-wx-temp-group', role: 'group', 'aria-label': '温度' },
            temp,
            el('div', { class: 'rc-wx-temp-kids' }, child('weatherTemperature', '室外温度'), child('weatherIndoor', '室内温度')));
        const sws = WEATHER_SWITCHES.map(([k, t]) => { const n = toggle(t, s[k] !== false, v => setS({ [k]: v })); n.setAttribute('data-k', k); return n; });
        // 告诉角色：旧的“不告诉”（weatherMode:'player'）显示为关；打开时一并改为“仅告知”，关闭只写 weatherInject，原发送方式保留
        const tellOn = s.weatherInject !== false && mode !== 'player';
        // 显示哪些：摘要列出现在显示的项，点开才是开关；地区不设开关，常用的“校正”留在上面地区行里
        const shown = [...WEATHER_SWITCHES.filter(([k]) => s[k] !== false).map(([, t]) => t), master ? '温度' : ''].filter(Boolean);
        const show = el('details', { class: 'rc-fold rc-tell-fold rc-wx-show', open: ui.folds.has('wx-show') },
            el('summary', { class: 'rc-tell-sum' }, el('span', { class: 'rc-tell-k', text: '显示' }), el('span', { class: 'rc-tell-v', text: shown.join(' · ') || '都不显示' })),
            el('div', { class: 'rc-fold-body rc-wx-show-body' }, el('div', { class: 'rc-toggles rc-wx-toggles' }, sws), temps));
        show.addEventListener('toggle', () => { if (show.open) ui.folds.add('wx-show'); else ui.folds.delete('wx-show'); });
        return el('div', { class: 'rc-tell-block rc-wx-settings', role: 'group', 'aria-label': '天候设置' },
            show,
            tellFold('tell:weather', tellOn ? '会告诉' : '不告诉',
                toggle('告诉角色天候', tellOn, v => setS(!v ? { weatherInject: false } : mode === 'player' ? { weatherInject: true, weatherMode: 'notice' } : { weatherInject: true })),
                tellOn ? modeBlock('weather', mode, (t, m) => api.updateSettings({ weatherTemplate: t, ...(m ? { weatherMode: m } : {}) })) : null));
    }
    // 选日可改天候：有天气功能、宿主支持单日写入，且这一天真能改（天气/室外温度开，或就是剧情今天的室内）
    function canDayFor(date) {
        const s = S();
        const storyOk = toDays(state?.storyDate) != null ? state.storyDate : null;
        return !!(date && weatherOn() && typeof api.setWeatherDay === 'function'
            && (s.weatherCondition !== false || outdoorTempOn(s) || (date === storyOk && indoorOn(s))));
    }
    // 打开选中日的单日天气抽屉（与列表编辑共用同一底部抽屉）；月份取该日所在月，避免用旧视图缓存写错上下文
    function openDayWeather(date) {
        if (!date || !canDayFor(date) || ui.busy) return;
        const scope = wxScope(state);
        const month = monthWeather(String(date).slice(0, 7));
        const storyOk = toDays(state?.storyDate) != null ? state.storyDate : null;
        if (ui.wDay) {
            if (ui.wDay.date === date && ui.wDay.scope === scope) { layoutDayDrawer(); return; }
            if (wDayDirty(ui.wDay)) { showLocalDrawerMsg('先保存或取消正在改的天气'); return; }
        }
        if (ui.editing) {
            if (eventTouched(ui.editing)) {
                if (ui.editing.at === 'day') showLocalDrawerMsg('先保存或取消正在写的纪念日');
                else showDayNoteMsg(date, '先保存或取消正在写的纪念日');
                return;
            }
            ui.editing = null;
        }
        ui.wDay = makeDayWeatherDraft(date, storyOk, month);
        ui.confirmDel = null;
        beginDrawerSession('weather', date, { action: 'weather' });
        updateCalendarMonth(true);
    }
    // 天候标题旁的“改当天”入口：小铅笔 + 短字，和同一卡里的“校正当前场景”区分；只在选中且可改时出现
    function dayWeatherPencil(date) {
        if (!date || !canDayFor(date)) return null;
        const scope = wxScope(state);
        const b = el('button', { type: 'button', class: 'rc-btn rc-pencil-btn rc-day-wx-pencil', 'aria-label': '改这天天气', title: '只改这一天的天气',
            onclick: () => { if (ui.selected === date && wxScope(state) === scope) openDayWeather(date); } },
            iconSvg('pencil', 14), el('span', { class: 'rc-day-wx-pencil-text', text: '改当天' }));
        setBtnDisabled(b, ui.busy);
        b.setAttribute('data-day-action', 'weather');
        b.setAttribute('aria-expanded', String(!!ui.wDay && ui.wDay.date === date));
        return b;
    }
    function weatherFold(story, month) {
        const date = ui.selected && ui.selected !== story ? ui.selected : null;
        const cur = state?.weather && typeof state.weather === 'object' ? state.weather : null;
        // 常显：不折叠、无箭头；细栏和状态栏点天候仍滚到这里（.rc-weather）
        const d = el('div', { class: 'rc-card rc-weather', role: 'group', 'aria-label': '天候' });
        let data = cur, note = '';
        if (date) {
            const h = weatherFor(date, month);
            data = h.status === 'ok' ? h.data : null;
            note = h.status === 'none' ? '当前版本不能查看其他日期的天候。'
                : h.status === 'loading' ? '读取中…'
                    : h.status === 'error' ? '读取失败：' + h.error : '';
        }
        const editable = !date && typeof api.setWeatherPerson === 'function';
        if (regionMode(data) || (data == null && regionMode(cur))) return regionFold(d, { date, data, note, editable, story });
        // 只列有事实的人；当天可校正时另补用户（空聊天里留当前角色），没识别时只显示“未识别”，不编造内容
        const people = editable ? editPeople(data) : factPeople(data);
        const day = date || (toDays(data?.date) != null ? data.date : story);
        const when = !date && day === story && dateEstimated() && dateLabel() ? dateLabel() : dayText(day);
        // 明确标出是哪一天：剧情今天与月历上另选的日子是两个日期
        const head = date ? when : when ? `今天 · ${when}` : '今天';
        const has = sceneFacts(data?.people);
        const empty = !note && !people.some(has);
        // 完全空但有场所被开关隐藏（只读 hasHiddenPlace）：不说“没识别到”，也不露出场所
        const hidden = empty && (Array.isArray(data?.people) ? data.people : []).some(p => p?.hasHiddenPlace === true);
        // 地区始终显示；天气与温度都关闭时只提“地点”
        const skyOn = S().weatherCondition !== false || outdoorTempOn(S()) || indoorTempOn(S());
        const unseen = `还没识别到${skyOn ? '天候和地点' : '地点'}。`;
        const emptyText = hidden ? '' : date ? '这天没有可靠记录。' : unseen;
        const groups = outdoorGroups(people.filter(has), data?.people);
        // 只放一份室外天气：只有一组（含另一人没有记录），或多组但没有确认异地（取玩家的读数）。
        // 这一份按“当前场景”展示在日期后，不算作某人独享，也不给没记录的人补地点；确认异地才分人
        const one = sharedGroup(groups, data?.people);
        const shared = !!one;
        const rest = editable ? people.filter(p => !has(p)) : [];
        d.appendChild(weatherHeadLine(head, date, story, shared ? nowSky(one) : null, dayWeatherPencil(ui.selected)));
        d.appendChild(el('div', { class: 'rc-wx-body' },
            note ? el('small', { class: 'rc-hint' + (note.startsWith('读取失败') ? ' rc-warn' : ''), text: note }) : null,
            empty && emptyText ? el('small', { class: 'rc-hint rc-wx-empty', text: emptyText }) : null,
            el('div', { class: 'rc-wx-list' + (shared ? ' rc-wx-one' : '') },
                // 只有一份室外天气：场景行在上，所有人（含没记录、可补填的人）按玩家在前排成整行，不给没记录的人补地点或天气
                // 多个场景时没有记录的玩家仍排在最前，其他没有记录的人放最后
                !shared && rest.some(p => p.id === 'user') ? el('div', { class: 'rc-wx-rest' }, rest.filter(p => p.id === 'user').map(p => personRow(p, null, true))) : null,
                shared ? sceneBlock(one, editable, true, rest) : groups.map(g => sceneBlock(g, editable, false)),
                !shared && rest.some(p => p.id !== 'user') ? el('div', { class: 'rc-wx-rest' }, rest.filter(p => p.id !== 'user').map(p => personRow(p, null, true))) : null)));
        return d;
    }

    // 月历上点开某天：没记过的补记一次亲密（剧情今天及以前），记过的可以删（点两下，防误触）。
    // 即时操作与二次确认就地完成，结果写在动作下方固定的轻提示行里，不插顶部横幅、不把玩家带走。
    function intimacyDayBtn(date, story, days) {
        if (typeof api.addIntimacy !== 'function' || toDays(date) == null) return null;
        const scope = wxScope(state);
        const liveDays = () => state?.intimacy?.days || days || {};
        const runIt = (fn, okText) => {
            if (ui.busy || wxScope(state) !== scope || ui.selected !== date) return;
            const startTick = ui.manualScrollTick || 0;
            act(async () => {
                if (wxScope(state) !== scope) throw new Error('聊天已切换，这次操作没有执行。');
                await fn();
                if (ui.selected === date && wxScope(state) === scope) {
                    ui.dayStatus = { date, text: okText, scope };
                    ui.dayReveal = { date, scope, kind: 'ity', manualTick: startTick };
                }
            }, '', { scope, onSuccessDraw: () => { updateCalendarMonth(false); renderBar(); }, onError: err => {
                if (wxScope(state) === scope && ui.selected === date) {
                    ui.dayStatus = { date, text: errText(err), warn: true, scope };
                    ui.dayReveal = { date, scope, kind: 'ity', manualTick: startTick };
                }
            } });
        };
        let b = null;
        if (liveDays()[date]) {
            if (typeof api.removeIntimacy !== 'function') return null;
            b = ui.ityDel === date
                ? btn('确认删亲密', () => {
                    if (ui.ityDel !== date || !liveDays()[date]) return;
                    runIt(() => api.removeIntimacy(date), '已删除这天的亲密记录');
                    ui.ityDel = null;
                }, 'rc-danger rc-ity-act', '确认删除这天的亲密记录', ui.busy)
                : btn('删亲密', () => {
                    if (ui.busy || wxScope(state) !== scope || ui.selected !== date || !liveDays()[date]) return;
                    ui.ityDel = date; ui.dayStatus = null;
                    ui.dayReveal = { date, scope, kind: 'confirm', manualTick: ui.manualScrollTick || 0 };
                    updateCalendarMonth(true);
                }, 'rc-ghost rc-ity-act', '删除这天的亲密记录', ui.busy);
        } else {
            const curStory = toDays(state?.storyDate) != null ? state.storyDate : story;
            if (curStory && toDays(date) > toDays(curStory)) return null;
            b = btn('补记亲密', () => {
                if (ui.busy || liveDays()[date]) return;
                const curS = toDays(state?.storyDate) != null ? state.storyDate : curStory;
                if (curS && toDays(date) > toDays(curS)) return;
                ui.ityDel = null;
                runIt(async () => { await api.addIntimacy(date); ui.ityDel = null; }, '已补记');
            }, 'rc-ghost rc-ity-act', '补记这天的一次亲密', ui.busy);
        }
        const label = b.textContent; b.textContent = ''; b.appendChild(el('span', { text: label }));
        b.setAttribute('data-day-action', 'ity');
        return b;
    }

    // ---------- 日历底部轻抽屉、选日标记与面板内最小滚动 ----------
    // 所有滚动只改 .rc-body.scrollTop（或其内部滚动区），绝不调用 window.scrollTo / 外层 scrollIntoView，不动背后酒馆。
    let drawerRaf = null, uiFlowSeq = 0;
    const dayDrawerOpen = () => !!(ui.open && ui.tab === 'calendar' && (ui.wDay || ui.editing?.at === 'day'));
    function currentPanelRoot() {
        return ui.where === 'inline' ? q(drawer, 'rc-inline') : (popup && !popup.closing ? popup.host : overlay);
    }
    const currentBody = () => q(currentPanelRoot(), 'rc-body');
    function cancelDrawerRaf() {
        if (drawerRaf != null && typeof globalThis.cancelAnimationFrame === 'function') {
            try { globalThis.cancelAnimationFrame(drawerRaf); } catch { /* 已执行或环境不支持 */ }
        }
        drawerRaf = null;
    }
    function resetDayFlowState() {
        ui.drawerSession = null; ui.drawerNotice = ''; ui.pendingReturn = null; ui.drawerFresh = false;
        ui.ityDel = null; ui.dayStatus = null; ui.dayReveal = null; ui.focusDayEvents = false;
        cancelDrawerRaf();
    }
    function beginDrawerSession(kind, originDay, focus) {
        const draft = ui.wDay || (ui.editing?.at === 'day' ? ui.editing : null);
        if (!ui.drawerSession || ui.drawerSession.scope !== wxScope(state) || ui.drawerSession.draft !== draft) {
            ui.drawerSession = {
                key: ++uiFlowSeq, draft, kind, originDay: originDay || ui.selected || '', originSelected: ui.selected,
                view: ui.view, scrollTop: currentBody()?.scrollTop || 0, focus: focus || { action: kind === 'weather' ? 'weather' : 'event' },
                scope: wxScope(state), manualTick: ui.manualScrollTick || 0, revealed: false,
            };
            ui.drawerFresh = true;
        } else {
            ui.drawerSession.kind = kind;
            ui.drawerSession.originDay = originDay || ui.drawerSession.originDay || ui.drawerSession.originSelected;
        }
        ui.drawerNotice = ''; ui.focusDayEvents = false;
    }
    function drawerOriginDay() {
        if (ui.wDay) return ui.wDay.originDay || ui.wDay.date || '';
        if (ui.editing?.at === 'day') return ui.editing.originDay || ui.editing.date || '';
        return '';
    }
    function drawerNoteText() {
        if (ui.drawerNotice) return ui.drawerNotice;
        const origin = drawerOriginDay();
        if (origin && ui.selected !== origin) {
            return ui.wDay ? `正在改 ${shortDate(origin)}的天气，不会写到当前选中的日子。` : `正在改 ${shortDate(origin)}的记录，不会写到当前选中的日子。`;
        }
        return '';
    }
    function showLocalDrawerMsg(text) {
        ui.drawerNotice = text || '';
        const d = q(currentPanelRoot(), 'rc-day-drawer'), n = q(d, 'rc-day-drawer-note');
        if (n) { n.textContent = ui.drawerNotice; setNodeHidden(n, !ui.drawerNotice); return; }
        if (ui.open && ui.tab === 'calendar') refresh();
    }
    function showDayNoteMsg(date, text, warn = false) {
        if (!date) return;
        ui.dayStatus = { date, text: text || '', warn, scope: wxScope(state) };
        const note = q(currentPanelRoot(), 'rc-day-note');
        if (note && ui.selected === date && !q(note, 'rc-ity-warn')) {
            note.textContent = ui.dayStatus.text;
            setCls(note, 'rc-warn', !!warn);
        } else if (ui.open && ui.tab === 'calendar') refresh();
    }
    function prepareDayReturn(session, targetDay) {
        const body = currentBody();
        const base = session || { view: ui.view, scrollTop: body?.scrollTop || 0, focus: null, scope: wxScope(state), key: ++uiFlowSeq };
        ui.drawerSession = null; ui.drawerNotice = ''; ui.drawerFresh = false; ui.focusDayEvents = false;
        cancelDrawerRaf();
        ui.pendingReturn = { viewAtOpen: base.view ?? ui.view, scrollTop: base.scrollTop || 0, focus: base.focus || null, scope: base.scope || wxScope(state), targetDay, key: base.key };
    }
    function cancelDayDraft(draft) {
        if (ui.editing !== draft) return;
        const session = ui.drawerSession;
        ui.editing = null;
        const target = draft.originDay || session?.originDay || session?.originSelected || draft.date;
        prepareDayReturn(session, target);
        if (toDays(target) != null) goToDay(target);
        updateCalendarMonth(true);
    }
    function cancelDayWeather(w) {
        if (ui.wDay !== w) return;
        const session = ui.drawerSession;
        ui.wDay = null;
        const target = session?.originSelected || w.originDay || w.date;
        prepareDayReturn(session, target);
        if (toDays(target) != null) goToDay(target);
        updateCalendarMonth(true);
    }
    function cancelActiveDayDrawer() {
        if (ui.wDay) { cancelDayWeather(ui.wDay); return; }
        if (ui.editing?.at === 'day') { cancelDayDraft(ui.editing); return; }
    }
    function dayDrawerKey() {
        if (!ui.drawerSession) return '';
        const w = ui.wDay, e = ui.editing;
        const key = w ? `w:${w.date}:${w.id}` : e?.at === 'day' ? `e:${e.id || 'new'}:${e.originDay || e.date}` : '';
        return key ? `${ui.drawerSession.key}:${key}` : '';
    }
    function buildDayDrawer() {
        if (!ui.open || ui.tab !== 'calendar') return null;
        let editorNode = null, titleText = '';
        if (ui.wDay) {
            const m = monthWeather(String(ui.wDay.date || '').slice(0, 7));
            editorNode = dayEditor(m);
            titleText = `${shortDate(ui.wDay.date) || ui.wDay.date || '所选日'} · 改天气`;
        } else if (ui.editing?.at === 'day') {
            editorNode = eventEditor(ui.editing);
            const od = ui.editing.originDay || ui.editing.date || '';
            titleText = `${ui.editing.id ? '编辑纪念日' : '添加纪念日'} · ${shortDate(od) || '所选日'}`;
        } else return null;
        if (!ui.drawerSession) beginDrawerSession(ui.wDay ? 'weather' : 'event', drawerOriginDay(), { action: ui.wDay ? 'weather' : 'event' });
        const noteText = drawerNoteText();
        const closeX = btn('×', cancelActiveDayDrawer, 'rc-icon rc-day-drawer-x', '收起编辑');
        const noteNode = el('small', { class: 'rc-hint rc-day-drawer-note', text: noteText });
        setNodeHidden(noteNode, !noteText);
        return el('div', { class: 'rc-day-drawer' + (ui.drawerFresh ? ' rc-drawer-enter' : ''), role: 'dialog', 'aria-label': titleText, 'data-drawer-key': dayDrawerKey() },
            el('div', { class: 'rc-day-drawer-head' }, el('b', { class: 'rc-day-drawer-title', text: titleText }), closeX),
            noteNode,
            editorNode);
    }

    // DOM 与几何小工具：同时兼容真实浏览器与测试里的轻量假 DOM（没有 style / getBoundingClientRect 时安全跳过）
    function findNodes(root, pred, sel = '*') {
        if (!root) return [];
        if (root.findAll) return root.findAll(pred);
        try { return [...(root.querySelectorAll?.(sel) || [])].filter(pred); } catch { return []; }
    }
    const hasRcCls = (n, c) => (' ' + String(n?.className || '') + ' ').includes(' ' + c + ' ');
    function setCls(n, cls, on) {
        if (!n) return;
        const parts = String(n.className || '').split(/\s+/).filter(Boolean).filter(c => c !== cls);
        if (on) parts.push(cls);
        n.className = parts.join(' ');
    }
    function parseStyleAttr(text) {
        const out = {};
        for (const part of String(text || '').split(';')) {
            const i = part.indexOf(':');
            if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
        }
        return out;
    }
    function applyStyle(n, props) {
        if (!n) return;
        if (n.style) { for (const [k, v] of Object.entries(props)) { try { n.style[k] = v; } catch { /* 忽略单项样式失败 */ } } return; }
        const map = parseStyleAttr(n.getAttribute?.('style'));
        for (const [k, v] of Object.entries(props)) map[k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())] = String(v);
        n.setAttribute?.('style', Object.entries(map).filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${v}`).join('; '));
    }
    function applyVar(n, name, value) {
        if (!n) return;
        if (n.style?.setProperty) { try { n.style.setProperty(name, value); } catch { /* 忽略 */ } return; }
        const map = parseStyleAttr(n.getAttribute?.('style'));
        map[name] = String(value);
        n.setAttribute?.('style', Object.entries(map).map(([k, v]) => `${k}: ${v}`).join('; '));
    }
    function rectOf(n) {
        try {
            if (typeof n?.getBoundingClientRect !== 'function') return null;
            const r = n.getBoundingClientRect();
            return r && Number.isFinite(r.top) && Number.isFinite(r.left) ? r : null;
        } catch { return null; }
    }
    const reducedMotion = () => { try { return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true; } catch { return false; } };
    function viewportBounds() {
        const vv = globalThis.visualViewport;
        const vh = vv && Number.isFinite(vv.height) && vv.height > 0 ? vv.height : 0;
        const h = vh || doc.documentElement?.clientHeight || globalThis.innerHeight || 0;
        if (!h) return null;
        const top = vv && Number.isFinite(vv.offsetTop) ? Math.max(0, vv.offsetTop) : 0;
        const left = vv && Number.isFinite(vv.offsetLeft) ? Math.max(0, vv.offsetLeft) : 0;
        const w = (vv && Number.isFinite(vv.width) && vv.width > 0 ? vv.width : 0) || doc.documentElement?.clientWidth || globalThis.innerWidth || 0;
        return { top, bottom: top + h, left, right: left + (w || 100000), width: w, height: h };
    }
    // .rc-body 在视口（含 visualViewport 键盘缩小与原生 Popup 对话框边界）内实际可见的矩形
    function bodyVisibleRect(body) {
        const r = rectOf(body);
        if (!r || !(r.bottom > r.top)) return null;
        let top = r.top, bottom = r.bottom, left = r.left, right = r.right;
        const vb = viewportBounds();
        if (vb) { top = Math.max(top, vb.top); bottom = Math.min(bottom, vb.bottom); left = Math.max(left, vb.left); right = Math.min(right, vb.right); }
        if (popup && !popup.closing) {
            const dr = rectOf(popup.p?.dlg);
            if (dr && dr.bottom > dr.top) { top = Math.max(top, dr.top); bottom = Math.min(bottom, dr.bottom); left = Math.max(left, dr.left); right = Math.min(right, dr.right); }
        }
        if (!(bottom > top && right > left)) return null;
        return { top, bottom, left, right, width: right - left, height: bottom - top };
    }
    function scrollBodyTo(body, top, remember = true) {
        if (!body) return;
        const max = Number.isFinite(body.scrollHeight) && Number.isFinite(body.clientHeight) ? Math.max(0, body.scrollHeight - body.clientHeight) : null;
        const target = Math.max(0, max == null ? Math.round(top) : Math.min(max, Math.round(top)));
        body.scrollTop = target;
        if (remember && ui.tab === 'calendar') (ui.scroll ??= {}).calendar = target;
    }
    // 把视口坐标区间 [topEdge, bottomEdge] 最小幅度移进 [clearTop, clearBottom]；已在里面就一步不动
    // 高于可视区的区间默认露出尾部；preferStart 时改为优先对齐开头（超高编辑器先露出表单开头，下面可继续滚到保存取消）
    function revealSpanInBody(body, topEdge, bottomEdge, clearTop, clearBottom, preferStart = false, remember = true) {
        if (!body || !(clearBottom > clearTop)) return false;
        const m = 6, lo = clearTop + m, hi = Math.max(lo, clearBottom - m);
        if (topEdge >= lo && bottomEdge <= hi) return false;
        const span = bottomEdge - topEdge, band = hi - lo;
        let delta;
        if (span <= band) delta = topEdge < lo ? topEdge - lo : bottomEdge - hi;
        else delta = preferStart ? topEdge - lo : bottomEdge - hi;
        const before = body.scrollTop || 0;
        scrollBodyTo(body, before + delta, remember);
        return (body.scrollTop || 0) !== before;
    }
    // 面板内定位统一只动 currentBody() 的 .rc-body；原生弹窗/抽屉/内嵌宿主外层绝不参与滚动。
    // 旧的两帧定位回调在换页、关闭、换编辑器或玩家手动滑动后自动作废，不会回头抢滚动。
    let panelRevealSeq = 0, panelRevealRaf = null;
    function cancelPanelReveal(advance = true) {
        if (advance) panelRevealSeq++;
        if (panelRevealRaf != null && typeof globalThis.cancelAnimationFrame === 'function') {
            try { globalThis.cancelAnimationFrame(panelRevealRaf); } catch { /* 已执行或环境不支持 */ }
        }
        panelRevealRaf = null;
    }
    function revealPanelNode(node, { preferStart = false, state = null } = {}) {
        const body = currentBody(), bodyVis = bodyVisibleRect(body);
        if (!body || !bodyVis || !node || !connected(node)) return false;
        if (state) {
            if (ui.destroyed || !ui.open || (state.tab != null && ui.tab !== state.tab)) return false;
            if (state.editing !== undefined && ui.editing !== state.editing) return false;
            if (state.calSheet !== undefined && ui.calSheet !== state.calSheet) return false;
            if (state.manualTick != null && (ui.manualScrollTick || 0) !== state.manualTick) return false;
        }
        // 浮层内的列表编辑只滚动浮层自己的列表容器，不滚背景 .rc-body，更不碰外层弹窗
        let innerScroller = null;
        for (let n = node.parentNode; n && n !== body && n !== doc.body; n = n.parentNode) {
            const cls = String(n.className || '').split(/\s+/);
            if (cls.includes('rc-ann') || cls.includes('rc-cal-scroll')) { innerScroller = n; break; }
        }
        const r = rectOf(node);
        if (!r) return false;
        // 原生主弹窗 / 宿主外层被别的代码滚动过：局部复位到 0，不在全局改酒馆样式。
        // 仅复位本插件自己的 .rc-native-contained 链与当前弹窗宿主，不碰其它节点。
        if (ui.where === 'popup' && popup && !popup.closing) {
            try {
                const chain = [popup.host];
                for (let n = popup.host?.parentNode; n && n !== doc.body && n !== doc.documentElement; n = n.parentNode) { chain.push(n); if (n === popup.p?.dlg) break; }
                for (const n of chain) if (String(n.className || '').split(/\s+/).includes('rc-native-contained') && (n.scrollTop || 0) !== 0) n.scrollTop = 0;
            } catch { /* 忽略复位失败 */ }
        }
        if (innerScroller) {
            const ir = rectOf(innerScroller);
            if (!ir) return false;
            const top = Math.max(ir.top, bodyVis.top), bottom = Math.min(ir.bottom, bodyVis.bottom);
            return revealSpanInBody(innerScroller, r.top, r.bottom, top, bottom, preferStart, false);
        }
        return revealSpanInBody(body, r.top, r.bottom, bodyVis.top, bodyVis.bottom, preferStart);
    }
    function armPanelReveal(items) {
        if (!items.length) return;
        const seq = panelRevealSeq;
        const state = { tab: ui.tab, editing: ui.editing, calSheet: ui.calSheet, manualTick: ui.manualScrollTick || 0 };
        // 场景切换（日历→周期等）与换编辑器后的帧定位必须重取目标，不按旧节点重复定位
        let tokens = items.map(it => ({ node: it.node, preferStart: it.preferStart }));
        const run = () => {
            if (seq !== panelRevealSeq) return;
            for (const it of tokens) revealPanelNode(it.node, { preferStart: it.preferStart, state });
        };
        run();
        if (typeof globalThis.requestAnimationFrame !== 'function') return;
        if (panelRevealRaf != null) {
            try { globalThis.cancelAnimationFrame(panelRevealRaf); } catch { /* 忽略 */ }
        }
        panelRevealRaf = globalThis.requestAnimationFrame(() => {
            panelRevealRaf = null;
            if (seq !== panelRevealSeq) return;
            // 第二帧按当前状态重查目标（编辑器可能已被刷新重建），旧编辑器的捕获节点不在时才放弃
            tokens = items.map(it => {
                if (it.selector) return { node: q(currentPanelRoot(), it.selector), preferStart: it.preferStart };
                return it;
            });
            run();
        });
    }
    // 天候卡里的第一条事实：标题行（含所选日与共同室外读数）为起点，能取到正文第一条事实就延伸到它。
    function weatherFirstFact(body) {
        const card = q(body, 'rc-weather');
        if (!card) return null;
        const head = rectOf(q(card, 'rc-wx-head'));
        if (!head) return null;
        let bottom = head.bottom;
        const bodyEl = q(card, 'rc-wx-body');
        for (const n of Array.from(bodyEl?.children || [])) {
            if (n.hidden) continue;
            const r = rectOf(hasRcCls(n, 'rc-wx-list') ? (n.firstElementChild || n) : n);
            if (r && r.height > 0) { bottom = Math.max(bottom, r.bottom); break; }
        }
        return { top: head.top, bottom };
    }
    // 选中日要露出的范围：选中格与动作排往下延伸到天候卡的第一条事实（标题、所选日与首条读数/空态）。
    // 天气关闭或没有天候卡时只到动作排与提示行；没有选中格/动作排（未选日）时不动。
    function dayRevealSpan(body) {
        const cell = rectOf(findDayCell(body, ui.selected));
        const actions = rectOf(q(body, 'rc-day-row'));
        if (!cell && !actions) return null;
        const note = rectOf(q(body, 'rc-day-note'));
        const wx = weatherFirstFact(body);
        const tops = [cell?.top, actions?.top, wx?.top].filter(Number.isFinite);
        const bottoms = [cell?.bottom, actions?.bottom, note?.bottom, wx?.bottom].filter(Number.isFinite);
        if (!tops.length || !bottoms.length) return null;
        return { cell, actions, note, wx, top: Math.min(...tops), bottom: Math.max(...bottoms) };
    }
    let selectScrollRaf = null;
    function revealSelectedActions() {
        const body = currentBody(), vis = bodyVisibleRect(body);
        if (!body || !vis) return;
        const span = dayRevealSpan(body);
        if (!span) return;
        const lo = vis.top + 8, hi = vis.bottom - 8;
        // 天候第一条事实已完整可见：不移动（“已可见不移动”，也避免与玩家手动滑动抢滚动）。
        if (span.wx && span.wx.top >= lo && span.wx.bottom <= hi) return;
        const top = span.top, bottom = span.bottom;
        const delta = bottom - top <= hi - lo ? (top < lo ? top - lo : Math.max(0, bottom - hi)) : Math.max(0, bottom - hi);
        if (!delta) return;
        const start = body.scrollTop || 0, max = Math.max(0, body.scrollHeight - body.clientHeight);
        const dest = Math.max(0, Math.min(max, start + delta));
        if (reducedMotion() || typeof globalThis.requestAnimationFrame !== 'function') { scrollBodyTo(body, dest); return; }
        if (selectScrollRaf != null) globalThis.cancelAnimationFrame?.(selectScrollRaf);
        const tick = ui.manualScrollTick || 0, date = ui.selected;
        let began = null;
        const frame = now => {
            if (ui.destroyed || ui.calSheet || dayDrawerOpen() || ui.selected !== date || (ui.manualScrollTick || 0) !== tick || !connected(body)) { selectScrollRaf = null; return; }
            began ??= now;
            // 给连续点选留一个短暂停顿，下一次按下时旧目标不会继续滑动。
            const t = Math.min(1, Math.max(0, (now - began - 105) / 150));
            scrollBodyTo(body, start + (dest - start) * (1 - (1 - t) ** 2));
            selectScrollRaf = t < 1 ? globalThis.requestAnimationFrame(frame) : null;
        };
        selectScrollRaf = globalThis.requestAnimationFrame(frame);
    }
    function layoutDayDrawer() {
        const root = currentPanelRoot(), sheet = q(root, 'rc-sheet'), body = q(root, 'rc-body'), box = q(sheet, 'rc-day-drawer');
        if (!sheet || !body || !box) return null;
        const vis = bodyVisibleRect(body), sr = rectOf(sheet);
        if (!vis || !sr) return { sheet, body, box, vis: null };
        const m = 8, availH = Math.max(0, vis.bottom - vis.top);
        const maxH = Math.max(72, Math.floor(availH - m * 2));
        const bottomOff = Math.max(0, Math.round(sr.bottom - vis.bottom + m));
        let leftOff = Math.max(4, Math.round(vis.left - sr.left + 4)), rightOff = Math.max(4, Math.round(sr.right - vis.right + 4));
        if (sr.width > 0 && leftOff + rightOff > sr.width - 80) { leftOff = 6; rightOff = 6; }
        applyStyle(box, { maxHeight: `${maxH}px`, bottom: `${bottomOff}px`, left: `${leftOff}px`, right: `${rightOff}px` });
        const dr = rectOf(box);
        applyVar(sheet, '--rc-drawer-h', `${Math.ceil(dr && dr.height > 0 ? dr.height : Math.min(maxH, 260))}px`);
        revealDrawerFocus(box);
        return { sheet, body, box, vis, drawerRect: dr };
    }
    // A 版底部浮层：挂在外层相对定位 .rc-sheet 内（该容器有确定高度），顶边对齐 .rc-body 可见顶、底边对齐可见底；
    // 高度明确写成 px，取可见正文与面板高度的 60% 上限，绝不依赖 0 高度父容器的百分比 max-height。
    let calSheetTimers = [], calSheetSeq = 0, firstStartHlTimer = null, firstStartHlSeq = 0;
    function clearCalSheetTimers() {
        calSheetSeq++;
        for (const t of calSheetTimers) clearTimeout(t);
        calSheetTimers = [];
    }
    function layoutCalSheet() {
        const rootPanel = currentPanelRoot();
        const layer = q(rootPanel, 'rc-cal-layer');
        if (!layer || !ui.open || ui.tab !== 'calendar' || !ui.calSheet) return null;
        const sheet = layer.parentNode || q(rootPanel, 'rc-sheet');
        const body = q(sheet, 'rc-body'), box = q(layer, 'rc-cal-sheet');
        if (!sheet || !body || !box) return null;
        const sr = rectOf(sheet), vis = bodyVisibleRect(body);
        if (!sr || !vis || !(sr.height > 0) || !(vis.height > 0)) return null;
        const topPx = Math.max(0, Math.round(Math.max(vis.top, sr.top) - sr.top));
        const bottomOff = Math.max(0, Math.round(sr.bottom - Math.min(sr.bottom, vis.bottom)));
        applyStyle(layer, { top: `${topPx}px`, bottom: `${bottomOff}px`, left: '0px', right: '0px' });
        const layerH = Math.max(0, sr.height - topPx - bottomOff);
        // 面板可见内容区内的安全可用高度（底部不越出 .rc-body 可视底边）
        const layerCapH = Math.max(0, Math.floor(Math.min(layerH, vis.height)));
        const baseCap = Math.max(0, Math.floor(Math.min(vis.height * 0.62, sr.height * 0.61, layerCapH)));
        const setBoxH = px => {
            const v = Math.max(0, Math.round(px));
            applyStyle(box, { height: `${v}px`, maxHeight: `${v}px`, minHeight: '0px' });
            return v;
        };
        const hNatural = (elNode, dflt) => {
            if (!elNode) return 0;
            const r = rectOf(elNode);
            const rh = r && r.height > 0 ? r.height : (Number.isFinite(elNode.scrollHeight) ? elNode.scrollHeight : dflt);
            return Math.ceil(rh || dflt);
        };
        const headEl = q(box, 'rc-cal-sheet-head');
        const headH = hNatural(headEl, 34);
        if (ui.calSheet === 'wx') {
            const scrollEl = q(box, 'rc-cal-scroll');
            const openWraps = findNodes(box, n => hasRcCls(n, 'rc-tpl-wrap') && !n.hidden);
            if (openWraps.length && scrollEl) {
                // 展开模板编辑器：浮层在安全高度内增高容纳内容，按钮行 sticky 固定底边 + 限高 textarea 内部滚动
                const need = headH + (Number.isFinite(scrollEl.scrollHeight) ? scrollEl.scrollHeight : 320) + 10;
                const cap = setBoxH(Math.min(layerCapH, Math.max(baseCap, need)));
                const actRow = findNodes(scrollEl, n => hasRcCls(n, 'rc-tpl-actions'))[0];
                const ar = rectOf(actRow), sr2 = rectOf(scrollEl);
                if (ar && sr2 && sr2.height > 0) {
                    if (ar.bottom > sr2.bottom - 2 || ar.top < sr2.top) {
                        scrollEl.scrollTop = Math.max(0, (scrollEl.scrollTop || 0) + (ar.bottom - sr2.bottom) + 10);
                    }
                }
                return { layer, box, height: cap };
            }
            const cap = setBoxH(Math.min(layerCapH, Math.max(150, baseCap)));
            return { layer, box, height: cap };
        }
        const bdayEl = q(box, 'rc-bday-fixed');
        const footEl = q(box, 'rc-cal-sheet-foot');
        const listEl = q(box, 'rc-ann');
        const paneEl = q(box, 'rc-ann-edit-pane');
        const bdayH = hNatural(bdayEl, 68);
        const footH = hNatural(footEl, 68);
        // box 自身 border-top 1px + 舍入余量共 2px；所有固定子项 flex:0 0 auto 不被压缩
        const chrome2 = 2;
        const fixedOuter = headH + bdayH + footH + chrome2;
        if (paneEl && !listEl) {
            const paneAvail = Math.max(0, Math.min(Math.floor(layerCapH) - fixedOuter, layerCapH - fixedOuter));
            const fieldsEl = q(paneEl, 'rc-drawer-fields'), pFootEl = q(paneEl, 'rc-drawer-foot');
            const pFootH = hNatural(pFootEl, 44);
            const fieldsNat = Number.isFinite(fieldsEl?.scrollHeight) && fieldsEl.scrollHeight > 0 ? fieldsEl.scrollHeight : 180;
            const wantPane = Math.max(96, Math.min(paneAvail, fieldsNat + pFootH + 12));
            const paneH = Math.max(0, Math.min(paneAvail, wantPane));
            const sheetH = setBoxH(fixedOuter + paneH);
            applyStyle(paneEl, { flex: '0 0 auto', height: `${paneH}px`, maxHeight: `${paneH}px`, minHeight: '0px' });
            return { layer, box, height: sheetH };
        }
        const rowH = 50; // 与 CSS --rc-ann-row-h: 50px 一致
        const bdayEditorOpen = !!(bdayEl && findNodes(bdayEl, n => hasRcCls(n, 'rc-bday-edit')).length);
        const capLimit = Math.floor(bdayEditorOpen ? layerCapH : Math.min(baseCap, layerCapH));
        const maxAvail = Math.max(0, capLimit - fixedOuter);
        let nRows = Math.min(4, Math.floor(maxAvail / rowH));
        if (nRows === 0 && fixedOuter + rowH <= layerCapH) nRows = 1; // 无编辑器时尽量保住 1 整行
        const listH = nRows * rowH;
        const sheetH = setBoxH(Math.min(Math.floor(layerCapH), fixedOuter + listH));
        if (listEl) {
            applyVar(listEl, '--rc-ann-rows', String(nRows));
            applyStyle(listEl, { flex: '0 0 auto', height: `${listH}px`, maxHeight: `${listH}px`, minHeight: `${listH}px` });
        }
        return { layer, box, height: sheetH, rows: nRows, listH };
    }
    function scheduleCalSheetLayout() {
        clearCalSheetTimers();
        if (!ui.calSheet || !ui.open || ui.tab !== 'calendar') return;
        const seq = calSheetSeq, kind = ui.calSheet;
        layoutCalSheet();
        for (const ms of [40, 160]) {
            const t = setTimeout(() => {
                if (ui.destroyed || seq !== calSheetSeq || !ui.open || ui.calSheet !== kind || ui.tab !== 'calendar') return;
                layoutCalSheet();
            }, ms);
            t?.unref?.();
            calSheetTimers.push(t);
        }
    }
    function clearFirstStartHl() {
        firstStartHlSeq++;
        if (firstStartHlTimer != null) { clearTimeout(firstStartHlTimer); firstStartHlTimer = null; }
        const root = currentPanelRoot();
        if (root?.findAll) for (const n of root.findAll(elm => hasRcCls(elm, 'rc-first-start-hl'))) {
            setCls(n, 'rc-first-start-hl', false);
            n.removeAttribute?.('data-hl-token');
        }
    }
    function armFirstStartHl() {
        clearFirstStartHl();
        const root = currentPanelRoot();
        const target = q(root, 'rc-plan') || q(root, 'rc-plan-start');
        if (!target) return;
        const token = firstStartHlSeq;
        setCls(target, 'rc-first-start-hl', true);
        target.setAttribute?.('data-hl-token', String(token));
        firstStartHlTimer = setTimeout(() => {
            firstStartHlTimer = null;
            if (token !== firstStartHlSeq) return;
            setCls(target, 'rc-first-start-hl', false);
            target.removeAttribute?.('data-hl-token');
        }, 1200);
        firstStartHlTimer?.unref?.();
    }
    function revealDrawerFocus(box) {
        const target = doc.activeElement, fields = q(box, 'rc-drawer-fields');
        if (!fields || !target || !fields.contains?.(target)) return;
        const f = rectOf(fields), t = rectOf(target), foot = rectOf(q(box, 'rc-drawer-foot'));
        if (!f || !t) return;
        const bottom = Math.min(f.bottom, foot?.top ?? f.bottom) - 6;
        if (t.bottom > bottom) fields.scrollTop += t.bottom - bottom;
        else if (t.top < f.top + 6) fields.scrollTop -= f.top + 6 - t.top;
    }
    function findDayCell(body, date) {
        if (!body || !date) return null;
        return findNodes(body, n => n.tagName === 'BUTTON' && String(n.className || '').split(/\s+/).includes('rc-cell') && n.getAttribute?.('aria-label') === date, 'button')[0] || null;
    }
    function restoreFocusToOpener(body, focus) {
        if (!body || !focus) return;
        let node = null;
        if (focus.action) node = findNodes(body, n => n.tagName === 'BUTTON' && n.getAttribute?.('data-day-action') === focus.action, 'button')[0];
        else if (focus.evId) node = findNodes(body, n => n.getAttribute?.('data-day-ev-id') === focus.evId, 'button')[0];
        if (node && connected(node) && typeof node.focus === 'function') {
            try { node.focus({ preventScroll: true }); } catch { /* 旧 WebView 忽略 */ }
        }
    }
    function mdObjOf(v) {
        if (!v || typeof v !== 'object') return null;
        return Number.isInteger(v.month) && Number.isInteger(v.day) && v.month >= 1 && v.month <= 12 && v.day >= 1 && v.day <= 31 ? { month: v.month, day: v.day } : null;
    }
    const cardBdayScopeNow = () => {
        const o = state?.cardBirthdayOverride;
        return o && typeof o.scope === 'string' && o.scope ? o.scope : '';
    };
    const personaBdayScopeNow = () => {
        const o = state?.personaBirthdayOverride;
        return o && typeof o.scope === 'string' && o.scope ? o.scope : '';
    };
    const evMonthDay = ev => (ev && toDays(ev.date) != null ? { month: +ev.date.slice(5, 7), day: +ev.date.slice(8, 10) } : null);
    function bdayDraftOf(kind) { return kind === 'card' ? ui.cardBday : ui.personaBday || null; }
    function setBdayDraft(kind, value) { if (kind === 'card') ui.cardBday = value; else ui.personaBday = value; }
    function bdayDraftScopeNow(kind) { return kind === 'card' ? cardBdayScopeNow() : personaBdayScopeNow(); }

    function openBdayEditor(kind, info) {
        const scope = bdayDraftScopeNow(kind);
        if (kind === 'persona' && !scope) return;
        if (ui.editing && ui.editing.at !== 'day') {
            if (eventTouched(ui.editing)) { ui.msg = '先保存或取消正在写的纪念日'; refresh(); return; }
            ui.editing = null;
        }
        setBdayDraft('card', null); setBdayDraft('persona', null);
        const auto = info.autoDate || info.overrideDate;
        const month = info.overrideDate?.month || auto?.month || 3, day = info.overrideDate?.day || auto?.day || 1;
        setBdayDraft(kind, { kind, scope, month, day, initialMonth: month, initialDay: day, msg: '', msgWarn: false, pending: false });
        ui.focusBday = kind; ui.focusEvent = false; ui.focusPreg = null;
        cancelPanelReveal();
        refresh();
    }

    function saveBdayDraft(kind, clear = false) {
        const draft = bdayDraftOf(kind);
        const scopeNow = bdayDraftScopeNow(kind) || '';
        const fn = kind === 'card' ? api.setCardBirthdayOverride : api.setPersonaBirthdayOverride;
        if (!draft || typeof fn !== 'function' || !draft.scope) {
            if (draft) { draft.msg = !draft.scope ? '暂时没有稳定的作用范围，无法保存' : '当前版本不支持手填该生日'; refresh(); }
            return;
        }
        if (draft !== bdayDraftOf(kind) || draft.scope !== scopeNow) return;
        const payload = clear ? null : { month: draft.month, day: draft.day };
        act(async () => {
            const curScope = bdayDraftScopeNow(kind) || '';
            if (bdayDraftOf(kind) !== draft || draft.scope !== curScope) return;
            await Promise.resolve(fn.call(api, payload, draft.scope));
            if (bdayDraftOf(kind) === draft && (bdayDraftScopeNow(kind) || '') === draft.scope) setBdayDraft(kind, null);
        }, clear ? '已恢复自动' : '已保存');
    }

    function rereadBdayDraft(kind) {
        const draft = bdayDraftOf(kind);
        if (!draft || draft.pending || typeof api.rereadSmartBirthday !== 'function') return;
        if (draft !== bdayDraftOf(kind)) return;
        const which = kind === 'card' ? 'card' : 'user';
        const scopeAtStart = draft.scope;
        draft.pending = true; draft.msg = ''; draft.msgWarn = false;
        refresh();
        Promise.resolve().then(() => api.rereadSmartBirthday(which)).then(res => {
            draft.pending = false;
            if (ui.destroyed) return;
            const curScope = bdayDraftScopeNow(kind) || '';
            if (bdayDraftOf(kind) !== draft || draft.scope !== curScope || scopeAtStart !== curScope) { refresh(); return; }
            if (res && res.status === 'found') {
                setBdayDraft(kind, null);
                refresh();
            } else {
                draft.msg = '未读到，请手填或重试'; draft.msgWarn = false;
                refresh();
            }
        }, err => {
            draft.pending = false;
            if (ui.destroyed) return;
            draft.msg = '读取失败，可重试或手填'; draft.msgWarn = true;
            if (bdayDraftOf(kind) === draft) refresh();
            else globalThis.console?.warn?.('[潮汐月信] 生日重读失败', err);
        });
    }

    function bdayDraftEditor(kind, info) {
        const draft = bdayDraftOf(kind);
        if (!draft) return null;
        const scopeNow = bdayDraftScopeNow(kind) || '';
        if (draft.scope !== scopeNow) { setBdayDraft(kind, null); return null; }
        const maxDay = new Date(Date.UTC(2000, draft.month, 0)).getUTCDate();
        if (draft.day > maxDay) draft.day = maxDay;
        const apiFn = kind === 'card' ? api.setCardBirthdayOverride : api.setPersonaBirthdayOverride;
        const canSave = typeof apiFn === 'function' && !!draft.scope && !draft.pending;
        const mSel = field('月', select(String(draft.month), Array.from({ length: 12 }, (_, i) => [String(i + 1), `${i + 1}月`]), v => {
            const d = bdayDraftOf(kind); if (!d || d !== draft || d.scope !== scopeNow) return;
            d.month = +v; d.day = Math.min(d.day, new Date(Date.UTC(2000, d.month, 0)).getUTCDate()); refresh();
        }, 'rc-bday-select'));
        const dSel = field('日', select(String(draft.day), Array.from({ length: new Date(Date.UTC(2000, draft.month, 0)).getUTCDate() }, (_, i) => [String(i + 1), `${i + 1}日`]), v => {
            const d = bdayDraftOf(kind); if (d && d === draft && d.scope === scopeNow) d.day = +v;
        }, 'rc-bday-select'));
        const btns = el('div', { class: 'rc-bday-edit-btns' },
            info.hasOverride ? btn('清除', () => saveBdayDraft(kind, true), 'rc-ghost rc-bday-clear', '清除，恢复自动') : null,
            el('span', { class: 'rc-grow' }),
            btn('取消', () => { if (bdayDraftOf(kind) !== draft) return; setBdayDraft(kind, null); refresh(); }, 'rc-ghost', '取消'),
            btn('保存', () => saveBdayDraft(kind, false), 'rc-primary rc-bday-save', '保存', !canSave));
        let rereadBar = null, statusLine = null;
        if (S().smartEnabled === true) {
            const rereadTip = '发送该角色卡资料/人设描述给所选识别模型重读生日一次，可能计费';
            const rb = btn('智能重读', () => rereadBdayDraft(kind), 'rc-ghost rc-bday-reread-btn', rereadTip, !!draft.pending || typeof api.rereadSmartBirthday !== 'function');
            rb.setAttribute('data-reread-which', kind === 'card' ? 'card' : 'user');
            rereadBar = el('div', { class: 'rc-bday-reread-bar' }, rb, infoText('智能重读', UI_INFO_COPY.smartReread, 'bday-reread'),
                draft.pending ? el('small', { class: 'rc-hint rc-bday-reread-wait', text: '读取中…' }) : null);
        }
        const msgText = draft.pending ? '智能重读中，请稍候…' : (draft.msg || (!canSave ? (typeof apiFn !== 'function' ? '当前版本不支持手填该生日' : '暂无稳定作用范围，不能保存') : ''));
        if (msgText) statusLine = el('small', { class: 'rc-hint rc-bday-edit-msg' + (draft.msgWarn ? ' rc-warn' : ''), role: 'status', text: msgText });
        return el('div', { class: 'rc-persona-bday-edit rc-bday-edit' + (kind === 'card' ? ' rc-card-bday-edit' : ''), 'data-bday-kind': kind, role: 'group', 'aria-label': kind === 'card' ? '修改角色卡生日' : '修改人设生日' },
            el('div', { class: 'rc-bday-edit-fields' }, mSel, dSel),
            btns,
            rereadBar,
            statusLine);
    }

    function birthdaySourceBlock(s, events) {
        const reads = state?.birthdayReads && typeof state.birthdayReads === 'object' ? state.birthdayReads : {};
        const pOv = state?.personaBirthdayOverride && typeof state.personaBirthdayOverride === 'object' ? state.personaBirthdayOverride : {};
        const pScope = typeof pOv.scope === 'string' && pOv.scope ? pOv.scope : '';
        if (ui.personaBday && ui.personaBday.scope !== pScope) ui.personaBday = null;
        const cScope = cardBdayScopeNow();
        if (ui.cardBday && ui.cardBday.scope !== cScope) ui.cardBday = null;

        const autoPersonaEv = events.find(e => e?.source === 'persona' && e?.type === 'birthday' && toDays(e.date) != null);
        const autoCardEv = events.find(e => e && e.type === 'birthday' && e.source === 'card' && toDays(e.date) != null);
        const pOverrideDate = mdObjOf(pOv) || (reads.personaManual && typeof reads.personaManual === 'object' ? mdObjOf(reads.personaManual) : null);
        const pAutoDate = mdObjOf(reads.personaAutoMonthDay) || evMonthDay(autoPersonaEv);
        const pHasManual = !!pOverrideDate || reads.personaManual === true;

        const cOverrideDate = mdObjOf(state?.cardBirthdayOverride) || (reads.cardManual && typeof reads.cardManual === 'object' ? mdObjOf(reads.cardManual) : null);
        const cAutoDate = mdObjOf(reads.cardAutoMonthDay) || evMonthDay(autoCardEv);
        const cHasManual = !!cOverrideDate || reads.cardManual === true;

        const statusFor = (on, read, ovDate, autoDate) => {
            if (!on) return { text: '已关闭', title: '该生日来源已关闭' };
            if (read === 'loading') return { text: '读取中', title: '正在识别生日' };
            if (read === 'failed') return { text: '读取失败', title: '生日识别失败，可手填或用智能重读' };
            if (ovDate) return { text: `手选${ovDate.month}/${ovDate.day}`, title: `手填生日 ${ovDate.month}月${ovDate.day}日` };
            if (read === 'kept') return { text: '已有记录', title: BDAY_READ.kept };
            if (read === 'deleted') return { text: '已删除', title: '已删除，可点小铅笔重新填写' };
            if (autoDate && (read === 'found' || !read)) return { text: `${autoDate.month}月${autoDate.day}日`, title: `已读到 ${autoDate.month}月${autoDate.day}日` };
            if (read === 'na') return { text: '不适用', title: BDAY_READ.na };
            return { text: '未读到', title: BDAY_READ.none + '，可点小铅笔手填' };
        };
        const pOn = s.personaBirthday !== false, cOn = s.cardBirthday !== false;
        const pSt = statusFor(pOn, typeof reads.persona === 'string' ? reads.persona : '', pOverrideDate, pAutoDate);
        const cSt = statusFor(cOn, typeof reads.card === 'string' ? reads.card : '', cOverrideDate, cAutoDate);

        const cardPencil = pencilBtn(() => openBdayEditor('card', { autoDate: cAutoDate, overrideDate: cOverrideDate }), '修改角色卡生日', 'rc-bday-pencil rc-card-bday-pencil rc-bday-pencil-cell', '修改角色卡生日（手填月日）');
        cardPencil.setAttribute('data-brow', '1'); cardPencil.setAttribute('data-bday-pencil', 'card');
        if (ui.cardBday && ui.cardBday.scope === (cScope || '')) setCls(cardPencil, 'rc-on', true);
        setBtnDisabled(cardPencil, !cOn);
        const personaPencil = pencilBtn(() => openBdayEditor('persona', { autoDate: pAutoDate, overrideDate: pOverrideDate }), '修改人设生日', 'rc-bday-pencil rc-persona-bday-pencil rc-bday-pencil-cell', '修改人设生日（手填月日）');
        personaPencil.setAttribute('data-brow', '2'); personaPencil.setAttribute('data-bday-pencil', 'persona');
        if (ui.personaBday && ui.personaBday.scope === pScope) setCls(personaPencil, 'rc-on', true);
        setBtnDisabled(personaPencil, !pScope || !pOn);

        const cardSw = toggle('读取角色卡生日', cOn, v => { if (!v) ui.cardBday = null; setS({ cardBirthday: v }); });
        cardSw.className += ' rc-bday-sw-cell'; cardSw.setAttribute('data-brow', '1');
        const personaSw = toggle('读取我的人设生日', pOn, v => { ui.personaBday = null; setS({ personaBirthday: v }); });
        personaSw.className += ' rc-bday-sw-cell'; personaSw.setAttribute('data-brow', '2');
        const cardStatusEl = el('span', { class: 'rc-bday-status rc-bday-status-cell', 'data-brow': '1', title: cSt.title, text: cSt.text });
        const personaStatusEl = el('span', { class: 'rc-bday-status rc-bday-status-cell', 'data-brow': '2', title: pSt.title, text: pSt.text });

        const pair = el('div', { class: 'rc-bday-pair' },
            cardSw, cardStatusEl, cardPencil,
            personaSw, personaStatusEl, personaPencil,
            infoText('生日来源', UI_INFO_COPY.bdaySource, 'birthdays'));
        const block = el('div', { class: 'rc-card-bday', role: 'group', 'aria-label': '生日来源' }, pair);
        return { block, scope: pScope, overrideDate: pOverrideDate };
    }
    function refreshBirthdaySource() {
        const root = currentPanelRoot();
        const old = q(root, 'rc-card-bday');
        if (!old?.parentNode) return;
        const events = (state?.events || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
        const { block } = birthdaySourceBlock(S(), events);
        old.parentNode.insertBefore(block, old); old.remove();
    }
    // A 版日历底部浮层：开关浮层只改本地界面状态，不读写业务设置
    function closeCalSheetState() {
        ui.calSheet = null; ui.calSheetView = 'list';
        ui.personaBday = null; ui.cardBday = null; ui.focusBday = null;
        clearCalSheetTimers();
        cancelPanelReveal();
    }
    function closeCalSheet() {
        const hadListEdit = ui.editing && ui.editing.at !== 'day';
        closeCalSheetState();
        if (hadListEdit) ui.editing = null;
        if (ui.open && ui.tab === 'calendar') refresh();
    }
    function toggleCalSheet(kind) {
        if (ui.calSheet === kind) { closeCalSheet(); return; }
        closeCalSheetState();
        ui.calSheet = kind; ui.calSheetView = 'list';
        if (ui.editing && ui.editing.at !== 'day') ui.editing = null;
        if (ui.open && ui.tab === 'calendar') refresh();
    }
    function eventDelBtn(id) {
        if (ui.confirmDel === id) {
            const cb = btn('确认删', () => act(async () => { await api.deleteEvent(id); ui.confirmDel = null; }, '已删除'), 'rc-danger rc-confirm-del-btn');
            cb.setAttribute('data-act', 'confirm-del-event');
            return cb;
        }
        const b = trashBtn(() => { ui.confirmDel = id; refresh(); }, '删除', 'rc-ev-del-btn');
        b.setAttribute('data-act', 'del-event');
        return b;
    }
    function eventListRow(ev, story) {
        const d = describeEvent(ev, story), tag = eventTag(ev), title = ev.title || TYPE_LABELS[ev.type] || '未命名';
        const editB = pencilBtn(() => openEvent({ ...ev, origType: ev.type, at: 'list' }), '编辑纪念日', 'rc-ev-edit-btn', `编辑纪念日：${title}`);
        editB.setAttribute('data-act', 'edit-event'); editB.setAttribute('data-id', ev.id);
        const noteText = typeof ev.note === 'string' ? ev.note.trim() : '';
        const subText = [tag, birthdayOriginOf(ev) ? shortDate(ev.date) : fullDate(ev.date), EVENT_KIND_LABELS[eventKind(ev.type)], d.text, noteText].filter(Boolean).join(' · ');
        return el('div', { class: 'rc-item', 'data-event-id': ev.id, title: [title, subText].filter(Boolean).join(' — ') },
            el('div', { class: 'rc-ev-main' },
                el('div', { class: 'rc-ev-line1' }, el('span', { class: 'rc-ev-title', text: title })),
                el('small', { class: 'rc-hint rc-ev-sub', text: subText })),
            el('div', { class: 'rc-ev-acts' },
                editB,
                ui.editing?.id === ev.id ? null : eventDelBtn(ev.id)));
    }
    function updateEventListRow(id) {
        const list = q(currentPanelRoot(), 'rc-ann');
        if (!list) return;
        const existing = findNodes(list, n => n.getAttribute?.('data-event-id') === id, '.rc-item')[0];
        const event = (state?.events || []).find(e => e.id === id);
        if (!event || (ui.editing?.id === id && ui.editing.at !== 'day')) { if (existing && ui.editing?.id !== id) existing.remove(); return; }
        q(list, 'rc-ann-empty')?.remove();
        const row = eventListRow(event, state?.storyDate || null);
        existing?.remove();
        const rows = findNodes(list, n => n.getAttribute?.('data-event-id'), '.rc-item');
        const later = rows.find(n => {
            const other = (state?.events || []).find(e => e.id === n.getAttribute('data-event-id'));
            return other && String(other.date).localeCompare(String(event.date)) > 0;
        });
        list.insertBefore(row, later || q(list, 'rc-tell-block'));
    }
    function bdayManualFlags() {
        const reads = state?.birthdayReads && typeof state.birthdayReads === 'object' ? state.birthdayReads : {};
        const cOv = mdObjOf(state?.cardBirthdayOverride) || (reads.cardManual && typeof reads.cardManual === 'object' ? mdObjOf(reads.cardManual) : null);
        const pOv = mdObjOf(state?.personaBirthdayOverride) || (reads.personaManual && typeof reads.personaManual === 'object' ? mdObjOf(reads.personaManual) : null);
        return { card: !!cOv || reads.cardManual === true, persona: !!pOv || reads.personaManual === true };
    }
    function buildAnnSheetList(s, events, story) {
        const list = el('div', { class: 'rc-ann rc-ann-scroll', role: 'region', 'aria-label': '纪念日列表' });
        if (s.calendarEnabled === false) {
            list.appendChild(el('div', { class: 'rc-cal-off-note' }, toggle('记录纪念日', false, v => setS({ calendarEnabled: v }))));
            return list;
        }
        const isInlineEdit = false;
        const listed = new Set();
        for (const ev of events) {
            if (listed.has(ev.id)) continue;
            listed.add(ev.id);
            list.appendChild(eventListRow(ev, story));
        }
        if (!events.length) list.appendChild(el('small', { class: 'rc-hint rc-ann-empty', text: '还没有记录，剧情里的纪念日和生日会自动加入。' }));

        const ann = s.anniversaries || {};
        const annMode = ann.mode || 'notice';
        const annOn = ann.enabled !== false && annMode !== 'player';
        const withBdays = ann.includeBirthdays === true;
        const paused = s.injectEnabled === false;
        const scopeText = paused ? '现在暂停发给角色，可在设置里恢复。'
            : !annOn ? '关着：照常记录，不发给角色。'
                : withBdays ? '剧情今天是纪念日或生日时告诉角色，从角色卡和人设读到的生日也算。'
                    : '剧情今天是纪念日或你记下的生日时告诉角色；从角色卡和人设读到的生日只给你看。';
        const bdayAct = !annOn || paused ? null
            : withBdays ? btn('改回只给我看', () => setS({ anniversaries: { ...ann, includeBirthdays: false } }), 'rc-plain-btn rc-ann-bdays-off', '从角色卡和人设读到的生日改回只给我看')
                : btn('也告诉角色', () => setS({ anniversaries: { ...ann, includeBirthdays: true } }), 'rc-plain-btn rc-ann-bdays', '从角色卡和人设读到的生日也告诉角色');
        list.appendChild(el('div', { class: 'rc-tell-block rc-ann-tell' },
            tellFold('tell:anniversaries', annOn ? '会告诉' : '不告诉',
                toggle('告诉角色', annOn, v => setS({ anniversaries: { ...ann, enabled: v, ...(v && annMode === 'player' ? { mode: 'notice' } : {}) } }), null, '告诉角色纪念日'),
                el('div', { class: 'rc-row rc-center rc-ann-scope' },
                    el('small', { class: 'rc-hint rc-grow', text: scopeText }),
                    bdayAct),
                annOn ? modeBlock('anniversaries', annMode,
                    (t, m) => api.updateSettings({ anniversaries: { ...ann, templates: withTemplate(ann.templates, annMode, t), ...(m ? { mode: m } : {}) } })) : null)));
        return list;
    }
    function buildAnnSheet(s, story, events) {
        const view = ui.calSheetView === 'ity' ? 'ity' : 'list';
        const ity = state?.intimacy && typeof state.intimacy === 'object' ? state.intimacy : null;
        const closeX = btn('×', () => closeCalSheet(), 'rc-icon rc-cal-sheet-close', '关闭浮层');
        if (view === 'ity') {
            const ityDays = ity?.days && typeof ity.days === 'object' ? ity.days : {};
            const monthKey = ui.view || String(story || '').slice(0, 7) || String(story || '').slice(0, 7);
            const days = Object.keys(ityDays).filter(d => ityDays[d] && d.slice(0, 7) === monthKey && toDays(d) != null).sort();
            const body = el('div', { class: 'rc-cal-scroll rc-ity-month-view', 'data-tell': 'ity', 'aria-label': '本月亲密记录' },
                el('div', { class: 'rc-ity-month-count', text: `本月 ${days.length} 天` }),
                days.length ? days.map(d => el('button', { type: 'button', class: 'rc-btn rc-ity-mrow', 'data-date': d,
                    onclick: () => { ui.calSheet = null; ui.calSheetView = 'list'; clearCalSheetTimers(); goCalendar(d); } },
                    el('span', { class: 'rc-ity-mrow-l', text: `${shortDate(d)} ${weekday(d)}` }),
                    el('span', { class: 'rc-ity-mrow-r' }, '查看', iconSvg('chevR', 14)))) : el('small', { class: 'rc-hint', text: '本月还没有亲密记录。' }),
                ity && str(ity.smartNote) ? el('small', { class: 'rc-hint rc-ity-smart', role: 'status', text: str(ity.smartNote) }) : null,
                specialScenes());
            return el('div', { class: 'rc-cal-sheet rc-ann-sheet', role: 'dialog', 'aria-label': '纪念日与亲密', 'data-sheet': 'ann', 'data-view': 'ity' },
                el('div', { class: 'rc-cal-sheet-head' },
                    btn('返回', () => { ui.calSheetView = 'list'; refresh(); }, 'rc-plain-btn rc-sheet-back', '返回'),
                    el('b', { class: 'rc-cal-sheet-title', text: '亲密记录' }),
                    el('span', { class: 'rc-grow' }),
                    closeX),
                body);
        }
        const { block: birthdayBlock } = birthdaySourceBlock(s, events);
        const manualFlags = bdayManualFlags();
        const bdayFixed = el('div', { class: 'rc-bday-fixed' },
            birthdayBlock,
            bdayDraftEditor('card', { hasOverride: manualFlags.card }),
            bdayDraftEditor('persona', { hasOverride: manualFlags.persona }));
        const evEditing = !!(ui.editing && ui.editing.at !== 'day');
        const list = evEditing ? el('div', { class: 'rc-ann-edit-pane' }, eventEditor(ui.editing)) : buildAnnSheetList(s, events, story);
        const ityOn = ity?.enabled === true;
        const ityDays = ity?.days && typeof ity.days === 'object' ? ity.days : {};
        const monthKey = ui.view || String(story || '').slice(0, 7);
        const mCount = Object.keys(ityDays).filter(d => d.slice(0, 7) === monthKey && ityDays[d]).length;
        const targetDay = ui.selected || (toDays(story) != null ? story : null);
        const addIt = () => {
            const d = targetDay;
            if (!ityOn || !d || typeof api.addIntimacy !== 'function') return;
            const curStory = toDays(state?.storyDate) != null ? state.storyDate : null;
            if (curStory && toDays(d) > toDays(curStory)) { ui.msg = '未来日期不能补记亲密'; refresh(); return; }
            if (ityDays[d]) { ui.msg = '这天已有亲密记录'; refresh(); return; }
            act(async () => { await api.addIntimacy(d); }, '已补记');
        };
        const ityToggle = ity ? toggle('记录亲密', ityOn, v => setS({ intimacyRecord: v })) : null;
        const ityInfo = ity ? infoText('亲密记录', '记录日期和措施，智能识别下关闭后不再记录亲密或自动判孕。', 'intimacy') : null;
        const footRow1 = ity ? el('div', { class: 'rc-cal-foot-top rc-ity-bar', 'data-tell': 'ity' },
            ityToggle,
            ityInfo,
            el('div', { class: 'rc-ity-month-entry' },
                el('span', { class: 'rc-ity-entry-k', text: '亲密记录' }),
                el('button', { type: 'button', class: 'rc-btn rc-plain-btn rc-ity-month-btn', 'aria-label': '亲密记录', title: '查看本月亲密记录',
                    onclick: () => { ui.calSheetView = 'ity'; refresh(); } },
                    el('span', { class: 'rc-ity-month-num', text: `本月 ${mCount} 天` }), iconSvg('chevR', 14)))) : null;
        const addEvBtn = btn('＋ 添加纪念日', () => { ui.calSheetView = 'list'; openEvent(newEventDraft(ui.selected || story || '', 'list')); }, 'rc-ghost rc-sheet-add-ev', '添加纪念日');
        const addItBtn = btn('补记亲密', addIt, 'rc-ghost rc-sheet-add-ity', '补记亲密', !ityOn || !targetDay || typeof api.addIntimacy !== 'function' || (targetDay && toDays(targetDay) > toDays(story)));
        const foot = el('div', { class: 'rc-cal-sheet-foot' }, footRow1, el('div', { class: 'rc-cal-foot-acts' }, addEvBtn, addItBtn));
        return el('div', { class: 'rc-cal-sheet rc-ann-sheet', role: 'dialog', 'aria-label': '纪念日与亲密', 'data-sheet': 'ann', 'data-view': 'list' },
            el('div', { class: 'rc-cal-sheet-head' }, el('b', { class: 'rc-cal-sheet-title', text: '纪念日与亲密' }), el('span', { class: 'rc-grow' }), closeX),
            bdayFixed,
            list,
            foot);
    }
    function buildCalLayer() {
        if (!ui.open || ui.tab !== 'calendar' || !ui.calSheet) return null;
        const s = S(), story = state?.storyDate || null;
        const events = (state?.events || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
        let sheetBox;
        if (ui.calSheet === 'ann') sheetBox = buildAnnSheet(s, story, events);
        else {
            const wxOn = weatherOn();
            const closeX = btn('×', () => closeCalSheet(), 'rc-icon rc-cal-sheet-close', '关闭浮层');
            sheetBox = el('div', { class: 'rc-cal-sheet rc-wx-sheet', role: 'dialog', 'aria-label': '天候与设置', 'data-sheet': 'wx' },
                el('div', { class: 'rc-cal-sheet-head' }, el('b', { class: 'rc-cal-sheet-title', text: '天候与设置' }), el('span', { class: 'rc-grow' }), closeX),
                el('div', { class: 'rc-cal-scroll rc-wx-sheet-body' },
                    wxOn ? weatherControls() : el('div', { class: 'rc-card' }, toggle('开启天候', false, v => setS({ weatherEnabled: v })))));
        }
        return el('div', { class: 'rc-cal-layer', 'data-layer': ui.calSheet },
            el('div', { class: 'rc-cal-backdrop', 'aria-hidden': 'true', onclick: e => { e?.stopPropagation?.(); closeCalSheet(); } }),
            sheetBox);
    }

    function renderCalendar(monthOnly = false) {
        const s = S();
        const story = state?.storyDate || null;
        const out = [];
        let dayListNode = null;
        // 剧情今天与自动/手动始终可用；timeEnabled 只管聊天里显示和发给角色
        if (!monthOnly) out.push(storyCard(story));
        // 剧情今天卡可能刚收起自动模式下残留的输入，之后再看是否在选日
        const picking = !!ui.storyPick;
        const events = (state?.events || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
        // 月历跟随剧情今天：剧情日变了（含延迟识别、自动跨月）且玩家没在翻别月或编辑时，跳到新的月份
        const storyOk = toDays(story) != null ? story : null;
        if (storyOk !== ui.viewStory) {
            const busy = !!(ui.storyPick || ui.wDay || ui.editing);
            if (storyOk && (!ui.view || (!ui.viewManual && !busy))) { ui.view = storyOk.slice(0, 7); ui.viewManual = false; }
            ui.viewStory = storyOk;
        }
        // 只有剧情纪年、没有完整日期：月历只留同一年的页面；异年的旧页、纪念日与经期日不再默认带出（玩家自己翻到的月份不动）
        const eraY = storyOk ? '' : defaultStoryYear(state);
        const inEra = ym => !eraY || (!!ym && +ym.slice(0, 4) === +eraY);
        if (ui.view && !ui.viewManual && !inEra(ui.view)) ui.view = null;
        // 选日时临时给出的纪年 1 月：收起选日（含切回自动）后不留作浏览页，玩家自己翻过的除外
        if (eraY && !picking && ui.viewPick && ui.view === ui.viewPick && !ui.viewManual) ui.view = null;
        if (!picking) ui.viewPick = null;
        // 候选按旧顺序逐个取；非字符串照旧在 slice 处报错（由页面错误处理接住），空值跳过，只认有效的年-月
        if (!ui.view) {
            for (const x of [story, events[0]?.date, C().anchorDate]) {
                if (x == null || x === '') continue;
                const ym = x.slice(0, 7);
                if (/^\d{4}-(0[1-9]|1[0-2])$/.test(ym) && inEra(ym)) { ui.view = ym; break; }
            }
        }
        if (!ui.view && picking && eraY) ui.view = ui.viewPick = `${pad4(+eraY)}-01`;
        const wxOn = weatherOn();
        const month = wxOn ? monthWeather(ui.view) : null;
        // 选中日草稿在底部抽屉里打开后，归属日与已写内容固定：切选/反选月历只改选中反馈，不追改草稿日期、不收起草稿
        const dd = ui.editing && ui.editing.at === 'day' ? ui.editing : null;
        if (dd) dd.originDay ??= dd.date || ui.selected || '';
        const scopeAtRender = wxScope(state);
        // 底部列表内联编辑（at='list'）只渲染一份；at='day' 的编辑只在抽屉里渲染，不进列表
        let editorRendered = false;
        if (ui.view) {
            // 月历：平时与细栏同一份（玩家优先）；进阶模式两份都开时跟随正在编辑的档案并标名，可在图例上一键改看另一人
            const shown = s.cycleEnabled !== false ? calendarProfile() : { info: null, cycle: {}, name: '' };
            const sInfo = shown.info;
            const isAbo = aboInfo(sInfo);
            const marks = !sInfo ? new Map() : isAbo ? aboMarks(sInfo, shown.cycle, story) : sInfo.phase === 'special' ? specialMarks(sInfo, shown.cycle, story) : cycleMarks(sInfo, shown.cycle, shown.owner);
            // ABO 同时开着月经：经期另用一份标记，同一天两种标记叠加显示，不互相覆盖
            const mMarks = isAbo && mensesOf(sInfo) ? cycleMarks(mensesOf(sInfo), shown.cycle, shown.owner) : new Map();
            // 孕期不标经期与排卵，只在月历上标出预产期；孕龄不精确时不标
            const cp = sInfo ? pregOf(sInfo, shown.cycle) : null;
            const due = cp && pregExact(cp) && toDays(cp.dueDate) != null ? cp.dueDate : null;
            if (due) marks.set(toDays(due), 'due');
            const viewYear = +ui.view.slice(0, 4);
            // 剧情今天的天候（日期须与剧情今天一致）；这天在月数据里有单日校正、天气锁或确认异地时不用它覆盖
            const todayWx = storyOk && state?.weather && typeof state.weather === 'object' && state.weather.date === storyOk ? state.weather : null;
            const ownDay = data => {
                if (regionMode(data)) { const r = data.regions[0]; return r?.dayOverride || r?.locks?.weather; }
                const all = Array.isArray(data?.people) ? data.people : []; return all.some(p => p && (p.dayOverride || p.locks?.weather)) || separateOutdoor(all);
            };
            // 格子只画一份：按地区时画主地区（与详情第一行同一份），不堆图标；旧宿主按人物规则
            const cellWx = data => (regionMode(data) ? regionCalendarWeather(data, s) : calendarWeather(data));
            const evDays = new Set();
            // 亲密记录：只在“记录亲密”开着且没关掉月历标记时画小心形；记录本身跟怀孕开没开无关
            const ity = state?.intimacy && typeof state.intimacy === 'object' ? state.intimacy : null;
            const ityOn = ity?.enabled === true;
            const ityDays = ityOn && ity.days && typeof ity.days === 'object' ? ity.days : {};
            const hearts = ityOn;
            const monthHearts = hearts && Object.keys(ityDays).some(d => d.slice(0, 7) === ui.view);
            if (s.calendarEnabled !== false) {
                for (const e of events) {
                    if (toDays(e.date) == null) continue;
                    evDays.add(e.date);
                    // 除“其他”外的纪念类事件每年重复标记
                    if (e.type !== 'other' && +e.date.slice(0, 4) < viewYear) evDays.add(yearly(e.date, viewYear));
                }
            }
            const grid = el('div', { class: 'rc-grid', role: 'grid' },
                // 架空纪年没有可靠的星期：不显示星期表头，1 日从第一格开始
                fictional(`${ui.view}-01`) ? null : ['一', '二', '三', '四', '五', '六', '日'].map(w => el('span', { class: 'rc-wd', text: w })),
                monthGrid(ui.view, { noWeek: fictional(`${ui.view}-01`) }).map(d => {
                    if (!d) return el('span', { class: 'rc-cell rc-blank' });
                    const cls = ['rc-cell'];
                    const mk = marks.get(toDays(d));
                    if (mk) cls.push('rc-' + mk);
                    const mk2 = mMarks.get(toDays(d));
                    if (mk2 && !cp) cls.push('rc-' + mk2);
                    if (d === story) cls.push('rc-today');
                    if (d === ui.selected && !picking) cls.push('rc-sel');
                    if (picking && d === ymdDate(ui.storyPick)) cls.push('rc-sel');
                    // 选剧情今天时，点这张月历的日子即设为剧情今天（手动）；平时只是选中查看
                    const onclick = picking
                        ? () => act(async () => { await api.setStoryDate(d); ui.storyPick = null; ui.selected = null; }, '已设为今天')
                        : () => {
                            if (wxScope(state) !== scopeAtRender) return; // 换聊天后留在旧屏幕上的格子不再改新页面状态
                            const next = ui.selected === d ? null : d;
                            ui.selected = next;
                            if (ui.wDay && next !== ui.wDay.date) {
                                ui.wDay.invalid = true;
                                setLocalError(ui.wDay, q(q(currentPanelRoot(), 'rc-wx-day'), 'rc-drawer-error'), '编辑日期已变化，请重新打开后再编辑');
                            }
                            if (ui.ityDel && ui.ityDel !== next) ui.ityDel = null;
                            ui.dayStatus = null;
                            ui.dayReveal = null;
                            updateCalendarMonth(true, !!next);
                            if (next && !dayDrawerOpen()) revealSelectedActions();
                        };
                    // 格子天气只按这一天自己的名单取：玩家的或确认共同的室外天气，或与详情同一份的唯一场景天气（见 calendarWeather）
                    let cw = month && s.weatherCondition !== false ? cellWx(month[d]) : null;
                    // 剧情今天点开时详情读 state.weather：月数据里这天缺失或没有可用天气时，格子也用同一份（只限今天这一格）
                    if (cw && !cw.weather && todayWx && d === storyOk && !ownDay(month[d])) cw = cellWx(todayWx);
                    const wx = cw?.weather || '';
                    return el('button', { type: 'button', class: cls.join(' '), 'aria-label': d, title: wx ? (cw.by ? `${wx}（${cw.by}）` : wx) : null, onclick },
                        String(+d.slice(8)), evDays.has(d) ? el('i', { class: 'rc-dot' }) : null,
                        hearts && ityDays[d] ? el('i', { class: 'rc-heart', 'aria-hidden': 'true', text: '♥' }) : null,
                        wx ? el('i', { class: 'rc-wx-ico', 'data-wx': weatherKind(wx), 'aria-hidden': 'true', text: weatherIcon(wx) }) : null);
                }));
            const gridWrap = el('div', { class: 'rc-grid-wrap', 'data-month': ui.view }, grid);
            const showDayEvents = !!ui.selected && !picking;
            const dayEvents = showDayEvents ? events.filter(ev => s.calendarEnabled === false ? isPureManualEvent(ev) && ev.date === ui.selected : eventOnDay(ev, ui.selected)) : [];
            dayListNode = dayEvents.length
                ? el('div', { class: wxOn ? 'rc-day-events rc-card' : 'rc-day-events', 'data-date': ui.selected }, dayEvents.map(ev => {
                    const tag = eventTag(ev), title = ev.title || TYPE_LABELS[ev.type] || '未命名';
                    const startEdit = () => {
                        if (!ui.selected || wxScope(state) !== scopeAtRender) return;
                        openEvent({ ...ev, origType: ev.type, at: 'day', originDay: ui.selected });
                    };
                    const openBtn = el('button', { type: 'button', class: 'rc-btn rc-day-ev-open', 'aria-label': `编辑 ${title}`, title: '点按修改这天记录', onclick: startEdit },
                        el('span', { class: 'rc-day-ev-title', text: title }), tag ? el('span', { class: 'rc-tag', text: tag }) : null,
                        el('span', { class: 'rc-day-ev-edit-word rc-pencil-ico', 'aria-hidden': 'true' }, iconSvg('pencil', 14)));
                    openBtn.setAttribute('data-day-ev-id', ev.id);
                    openBtn.setAttribute('aria-haspopup', 'dialog');
                    const editingThis = ui.editing?.id === ev.id && ui.editing.at === 'day';
                    if (editingThis) openBtn.setAttribute('aria-expanded', 'true');
                    return el('div', { class: 'rc-day-ev' + (editingThis ? ' rc-editing' : ''), 'data-ev-id': ev.id },
                        openBtn,
                        ev.type !== 'birthday' && ev.date !== ui.selected ? el('small', { class: 'rc-hint rc-day-ev-meta', text: `原记录 ${fullDate(ev.date)}` }) : null,
                        eventNoteView(ev, `day:${ui.selected}:${ev.id}`));
                }))
                : null;
            const actionBtns = [];
            if (ui.selected && !picking) {
                const eb = btn('添加纪念日', () => { if (ui.selected) openEvent(newEventDraft(ui.selected, 'day')); }, 'rc-ghost', undefined, ui.busy);
                eb.setAttribute('data-day-action', 'event'); eb.setAttribute('aria-expanded', String(!!ui.editing && ui.editing.at === 'day'));
                actionBtns.push(eb);
                const ib = ityOn ? intimacyDayBtn(ui.selected, storyOk, ityDays) : null;
                if (ib) actionBtns.push(ib);
            }
            const setTodayBtn = ui.selected && !picking && ui.selected !== story
                ? btn('设为今天', () => { const d = ui.selected; if (!d) return; act(async () => { await api.setStoryDate(d); ui.selected = null; ui.view = d.slice(0, 7); ui.viewManual = false; }, '已设为今天'); }, 'rc-ghost rc-day-set-today', undefined, ui.busy)
                : null;
            if (setTodayBtn) setTodayBtn.setAttribute('data-day-action', 'set-today');
            const dayRowNode = ui.selected && !picking && actionBtns.length
                ? el('div', { class: 'rc-row rc-center rc-day-row' }, el('div', { class: 'rc-day-actions' }, actionBtns)) : null;
            const ityWarnOn = !!(ui.selected && !picking && ityOn && ui.ityDel === ui.selected && ityDays[ui.selected] && C().pregnancy?.conceivedDate === ui.selected);
            const daySt = ui.selected && ui.dayStatus?.date === ui.selected && ui.dayStatus.scope === scopeAtRender ? ui.dayStatus : null;
            const dayNoteNode = ui.selected && !picking
                ? el('div', { class: 'rc-day-note' + (daySt?.warn && !ityWarnOn ? ' rc-warn' : ''), role: 'status', 'aria-live': 'polite' },
                    ityWarnOn ? el('small', { class: 'rc-hint rc-warn rc-ity-warn', text: '这天的亲密是这次怀孕的来源，删掉后这次孕期也会撤销。' }) : (daySt?.text || ''))
                : null;
            out.push(el('div', { class: 'rc-card rc-month-card' + (picking ? ' rc-picking' : '') },
                el('div', { class: 'rc-row rc-center rc-between' },
                    btn('‹', () => { ui.view = shiftMonth(ui.view, -1); ui.viewManual = ui.view !== storyOk?.slice(0, 7); updateCalendarMonth(false); }, 'rc-icon', '上个月'),
                    el('b', { text: state?.dateEstimated === true && state?.dateYearKnown === false ? `${+ui.view.slice(5)}月` : `${+ui.view.slice(0, 4)}年${+ui.view.slice(5)}月` }),
                    btn('›', () => { ui.view = shiftMonth(ui.view, 1); ui.viewManual = ui.view !== storyOk?.slice(0, 7); updateCalendarMonth(false); }, 'rc-icon', '下个月')),
                gridWrap,
                // 还没有完整的剧情今天：这张月历只供浏览（看天气、选日校正），不标今天
                !storyOk && !picking ? el('small', { class: 'rc-hint rc-browse', text: '仅浏览，还没有设定今天的日期。' }) : null,
                s.cycleEnabled !== false && (sInfo || shown.both) ? el('div', { class: 'rc-legend' },
                    shown.both ? (() => {
                        const other = shown.owner === 'character' ? 'user' : 'character';
                        const b = btn(shown.name, () => selectOwner(other), 'rc-link rc-lg-owner', `月历显示${shown.name}，点按改看${profileName(other)}`);
                        b.setAttribute('data-owner', shown.owner);
                        return b;
                    })() : shown.name ? el('span', { class: 'rc-lg-owner', 'data-owner': shown.owner, text: shown.name }) : null,
                    infoText('月历图例', '细框为剧情今天，外框为选中；心形为亲密记录，圆点为纪念日，右上小图标为天气。', 'cal-legend'),
                    !sInfo ? null
                    : cp
                        ? (due ? el('span', { class: 'rc-lg rc-due', text: `预产期 ${shortDate(due)}` }) : null)
                        : sInfo.postpartum === true ? null
                        : isAbo
                            ? [marks.size ? [el('span', { class: 'rc-lg rc-abo', text: aboFirst(shown.cycle, sInfo.abo.role) }), el('span', { class: 'rc-lg rc-abopred', text: '预计' })] : null,
                                mMarks.size ? [el('span', { class: 'rc-lg rc-period', text: '经期' }), el('span', { class: 'rc-lg rc-pred', text: '预计经期' }),
                                    hasOvu(mMarks) ? el('span', { class: 'rc-lg rc-ovu', text: '排卵' }) : null] : null]
                        : sInfo.phase === 'special'
                            ? (marks.size ? [el('span', { class: 'rc-lg rc-special', text: str(specialOf(shown.cycle, SPECIAL_KINDS.includes(sInfo.kind) ? sInfo.kind : kindOf(shown.cycle))?.stages[0]?.name) || '首阶段' }), el('span', { class: 'rc-lg rc-spred', text: '预计' })] : null)
                        : [el('span', { class: 'rc-lg rc-period', text: '经期' }), el('span', { class: 'rc-lg rc-pred', text: '预计' }),
                            hasOvu(marks) ? el('span', { class: 'rc-lg rc-ovu', text: '排卵' }) : null]) : null,
                // 默认起算日只在周期页“方案”里设；这里只带路，不改剧情日、不换档案。位置固定不随编辑开关消失，避免日历上移。
                el('div', { class: 'rc-row rc-first-start-go rc-day-top' },
                    s.cycleEnabled !== false && !picking && shown.owner === 'user' && !isChar() && firstStartShown()
                        ? el('button', { type: 'button', class: 'rc-btn rc-plain-btn rc-first-start-link', 'aria-label': '去周期页方案里设默认起算日', title: '去周期页方案里设默认起算日', onclick: goCyclePlan },
                            el('span', { text: '默认起算日' }), iconSvg('chevR', 14)) : null, setTodayBtn),
                // 选中日的纪念日与亲密操作留在月历，单日天气入口随天候显示。
                dayRowNode,
                dayNoteNode,
                wxOn ? null : dayListNode,
                monthHearts ? el('div', { class: 'rc-legend rc-ity-legend' }, el('span', { class: 'rc-lg rc-ity', text: `♥ 亲密 · 本月 ${Object.keys(ityDays).filter(d => d.slice(0, 7) === ui.view).length} 天` })) : null));
        }
        // 选日先露出天候和当天操作，再接可能很长的记录。局部刷新不重建正在编辑的天候卡。
        if (wxOn && !monthOnly) out.push(weatherFold(story, month));
        if (wxOn && dayListNode) out.push(dayListNode);
        if (monthOnly) return out;
        out.push(el('div', { class: 'rc-foot-bar', role: 'group', 'aria-label': '日历底部入口' },
            el('button', { type: 'button', class: 'rc-btn rc-cal-entry-btn', 'data-cal-sheet': 'ann', 'aria-expanded': String(ui.calSheet === 'ann'), onclick: () => toggleCalSheet('ann') },
                iconSvg('book', 15), el('span', { text: '纪念日与亲密' })),
            el('button', { type: 'button', class: 'rc-btn rc-cal-entry-btn', 'data-cal-sheet': 'wx', 'aria-expanded': String(ui.calSheet === 'wx'), onclick: () => toggleCalSheet('wx') },
                iconSvg('sliders', 15), el('span', { text: '天候与设置' }))));
        return out;
    }

    // ---------- 周期页 ----------
    // 上次经期开始：只选月日（剧情年份不一定是哪年），保存时取不晚于剧情今天的最近一次。
    // 已存日期优先；未存时预填剧情今天的月日。打开不写入，点“保存”或“剧情今天”才保存；没有剧情日先去设
    function anchorPicker(c) {
        const key = 'regular', label = '上次经期开始';
        const saved = toDays(c.anchorDate) != null ? c.anchorDate : null;
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        const a = ui.anchor && ui.anchor.key === key ? ui.anchor : null;
        const write = d => api.updateCycle({ anchorDate: d });
        const save = d => actC(async () => { if (d !== saved) await write(d); ui.anchor = null; }, '已保存');
        if (!a) {
            return el('div', { class: 'rc-anchor' },
                el('button', { type: 'button', class: 'rc-datefield', 'aria-expanded': 'false', 'aria-label': label,
                    onclick: () => { const p = ymdParts(saved || story); ui.anchor = { m: p.m, d: p.d, key }; refresh(); } },
                    el('span', { class: 'rc-field-label', text: `${label} ${shortDate(saved) || (toDays(c.initialAnchorDate) != null ? `未填 · 从 ${shortDate(c.initialAnchorDate)} 起算` : '未填')}` }),
                    el('span', { class: 'rc-datefield-icon', 'aria-hidden': 'true', text: '▾' })));
        }
        const part = (k, name) => el('input', { class: 'rc-input rc-ymd-' + k, type: 'text', inputmode: 'numeric', maxlength: '2', 'aria-label': name, placeholder: name, value: a[k] ?? '',
            oninput: e => { const v = String(e.target.value ?? '').replace(/\D/g, '').slice(0, 2); if (v !== e.target.value) e.target.value = v; a[k] = v; a.touched = true; } });
        const commit = () => {
            if (!story) { ui.msg = '先设日期，再填上次经期开始。'; refresh(); return; }
            const d = nearestMonthDay(a.m, a.d, story);
            if (!d) { ui.msg = '请填写有效的月日'; refresh(); return; }
            save(d);
        };
        return el('div', { class: 'rc-anchor rc-open' },
            el('span', { class: 'rc-field-label', text: label }),
            el('div', { class: 'rc-row rc-center rc-anchor-row' },
                el('div', { class: 'rc-ymd rc-md', role: 'group', 'aria-label': label },
                    part('m', '月'), el('span', { class: 'rc-ymd-sep', text: '-' }), part('d', '日')),
                btn('保存', commit, 'rc-primary')),
            story ? null : el('small', { class: 'rc-hint', text: '按今天往前找，先设日期。' }),
            el('div', { class: 'rc-row rc-end' },
                saved ? btn('清除', () => actC(async () => { await write(null); ui.anchor = null; }, '已清除'), 'rc-link') : null,
                story ? btn('今天', () => save(story), 'rc-ghost', '使用今天的日期') : btn('去设日期', goStory, 'rc-ghost'),
                btn('取消', () => { ui.anchor = null; refresh(); }, 'rc-ghost')));
    }
    // 默认起算日（原“首次起点”，字段仍是 firstStartDay）：留空自动；填几号时，没填经期日的聊天从剧情今天往前最近的那天算起，定下后不随日子挪动。
    // 属于方案偏好，放在“方案”展开区；只在原先常规经期基础卡会出现的情形显示（玩家档案、常规页、非孕期非产后、有聊天）。旧宿主不支持时不显示
    function firstStartShown(c = C()) {
        if (!planReady() || isChar() || !state?.weatherChatKey) return false;
        if (dual() && !profileOn(ownerOf(state), c)) return false;
        const info = state?.cycleInfo, preg = c.pregnancy || {};
        if ((info && pregOf(info)) || (preg.enabled === true && !!(preg.conceivedDate || preg.registration || preg.story))) return false;
        if (info?.postpartum === true || (!info && c.lactation?.postpartum === true)) return false;
        const kind = pageKind(c);
        return kind === 'regular' || (kind !== 'abo' && !specialOf(c, kind));
    }
    function firstStartField(c) {
        if (!firstStartShown(c)) return null;
        const label = '默认起算日（选填）';
        const day = Number.isInteger(c.firstStartDay) && c.firstStartDay >= 1 && c.firstStartDay <= 31 ? c.firstStartDay : null;
        const input = el('input', { class: 'rc-input rc-num rc-num-tight', type: 'number', min: '1', max: '31', step: '1', inputmode: 'numeric', placeholder: '自动', 'aria-label': label, value: day ?? '',
            onchange: e => { const raw = String(e.target.value ?? '').trim(); const v = raw === '' ? null : clampNum(raw, 1, 31, null); e.target.value = v ?? ''; if (v !== day) setC({ firstStartDay: v }); } });
        return el('div', { class: 'rc-plan-start' },
            explained(field(label, input, 'rc-preg-prob'), '默认起算日', FIRST_START_INFO, 'cycle-plan', 'rc-first-start'));
    }
    // 方案折叠行里的起算状态：只在有这个入口时显示
    // 现代宿主（有方案接口）的玩家常规页不再显示旧的“上次经期开始”月日选择器，有没有打开聊天都一样；
    // 起算日只在方案里的“默认起算日”设一处。角色档案、产后恢复、ABO 同时有月经和旧宿主仍保留月日选择器
    const regularAnchorHidden = () => planReady() && !isChar();
    const firstStartBrief = () => {
        if (!firstStartShown()) return '';
        const d = C().firstStartDay;
        return Number.isInteger(d) && d >= 1 && d <= 31 ? `${d}号起算` : '自动起算';
    };
    // 起始日字段（经期开始、特殊周期首阶段开始共用）：草稿 ui.anchor 带 key，只在同一字段上展开，换类型或档案即收起
    // auto：未手填时显示的自动起点（只显示，不写入）；follow：清除手填后恢复跟随；extra(a, save)：展开时附加的一行（如 ABO 的“距下次几天”）
    function datePicker({ key, label, saved, write, auto = null, follow = false, extra = null }) {
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        const a = ui.anchor && ui.anchor.key === key ? ui.anchor : null;
        const close = () => { ui.anchor = null; refresh(); };
        const save = d => actC(async () => { if (d !== saved) await write(d); ui.anchor = null; }, '已保存');
        // 已存日期在另一个年代（如架空纪年里留着旧的现实年份；跨年的上一年不算）：只提示当前剧情年份，不改已存日期，年份由玩家自己改
        const eraY = defaultStoryYear(state);
        const eraNote = saved && eraY && Math.abs(+saved.slice(0, 4) - +eraY) > 1 ? el('small', { class: 'rc-hint rc-anchor-era', text: `当前剧情为 ${eraY} 年，与已存年份不同。` }) : null;
        if (!a) {
            return el('div', { class: 'rc-anchor' },
                el('button', { type: 'button', class: 'rc-datefield', 'aria-expanded': 'false', 'aria-label': label,
                    onclick: () => { ui.anchor = { ...ymdParts(saved || auto || story, defaultStoryYear(state)), key }; refresh(); } },
                    el('span', { class: 'rc-field-label', text: `${label} ` + (fullDate(saved) || (derivedDate(auto) ? `${derivedDate(auto)}（自动）` : '未填')) }),
                    el('span', { class: 'rc-datefield-icon', 'aria-hidden': 'true', text: '▾' })),
                eraNote);
        }
        return el('div', { class: 'rc-anchor rc-open' },
            el('span', { class: 'rc-field-label', text: label }),
            el('div', { class: 'rc-row rc-center rc-anchor-row' },
                ymdInputs(a, null, label),
                btn('保存', () => { const d = ymdDate(a); if (!d) { ui.msg = YMD_MSG; refresh(); return; } save(d); }, 'rc-primary')),
            extra ? extra(a, save) : null,
            eraNote,
            el('div', { class: 'rc-row rc-end' },
                saved ? btn(follow ? '清除手填' : '清除', () => actC(async () => { await write(null); ui.anchor = null; }, follow ? '已恢复跟随' : '已清除'), 'rc-link') : null,
                story ? btn('今天', () => save(story), 'rc-ghost', '使用今天的日期') : null,
                btn('取消', close, 'rc-ghost')));
    }
    function regularityControl(c, save, draftOnly = false) {
        const local = { ...c };
        const patch = p => { Object.assign(local, p); save(p); };
        const hint = el('small', { class: 'rc-hint' });
        const input = el('input', { class: 'rc-input rc-num', type: 'number', min: '1', max: '10', step: '1', inputmode: 'numeric',
            'aria-label': '波动天数', value: cycleModule.cycleLengthRange(local).days,
            oninput: () => { if (draftOnly && input.value !== '') patch({ variationDays: readDays() }); refreshRange(); }, onchange: () => commit(readDays()) });
        // 周期页只在 change 时保存；虽然 input 还要实时刷新预览，仍须纳入未提交输入保护。引导则继续由草稿差异判断。
        if (!draftOnly) commitOnChange.add(input);
        const readDays = () => input.value === '' ? cycleModule.cycleLengthRange(local).days : clampNum(input.value, 1, 10, 3);
        const minus = btn('−', () => commit(readDays() - 1), '', '减少波动天数');
        const plus = btn('+', () => commit(readDays() + 1), '', '增加波动天数');
        function commit(value) {
            const days = clampNum(value, 1, 10, 3);
            input.value = String(days);
            if (days !== cycleModule.cycleLengthRange(local).days) patch({ variationDays: days });
            refreshRange();
        }
        function refreshRange(values = {}) {
            Object.assign(local, values);
            const length = local.length ?? 28;
            const { min, max, days } = cycleModule.cycleLengthRange({ ...local, variationDays: readDays() });
            minus.disabled = days <= 1;
            plus.disabled = days >= 10;
            const limit = min > 14 && min > length - days ? '受经期限制，最短' + min + '天。' : '';
            hint.textContent = '每次可能提前或推迟几天，越接近' + length + '天越常见；周期范围' + min + '～' + max + '天。'
                + (min === 14 || max === 90 ? '限14～90天。' : '') + limit;
        }
        const row = el('div', { class: 'rc-variation' }, el('span', { text: '波动 ±' }), minus, input, plus, el('span', { text: '天' }));
        const regSeg = segPick(c.regularity === 'irregular' ? 'irregular' : 'regular', REGULARITY_LABELS, v => {
            patch({ regularity: v });
            showDays();
        }, '规律');
        const node = el('div', { class: 'rc-reg-wrap' }, regSeg);
        function showDays() {
            if (local.regularity === 'irregular') { node.appendChild(row); node.appendChild(hint); refreshRange(); }
            else if (row.parentNode) { row.remove(); hint.remove(); }
        }
        showDays();
        return { node, refreshRange };
    }
    function optRow(label, value, options, onPick, cls = '') {
        return el('div', { class: 'rc-opt' + (cls ? ' ' + cls : '') },
            el('span', { class: 'rc-field-label', text: label }),
            segPick(value, options, onPick, label));
    }
    // 浴血奋战：单一开关。开=允许经期插入式情节（periodPreference:'allow'），关=不干预（'unspecified'）；
    // 旧存档的“避免”显示为关，不再发避免类提示。只改经期时给角色的提示，不开启怀孕、不改概率；周期“不告诉”时不发送
    function periodPrefBlock(c) {
        const on = c.periodPreference === 'allow';
        const player = (c.mode || 'notice') === 'player';
        const sw = toggle('浴血奋战（经期允许插入式性生活）', on, v => setC({ periodPreference: v ? 'allow' : 'unspecified' }), null, '浴血奋战');
        return el('div', { class: 'rc-period-pref' },
            sw,
            player && on ? el('small', { class: 'rc-hint', text: '周期选了“不告诉”，这项不发送。' }) : null);
    }
    // 怀孕判定方式：按阶段（四阶段概率可改）或固定概率。旧数据缺 mode 视为固定，原概率（含 0）不变
    const pct1 = p => Math.round(Math.min(1, Math.max(0, Number(p) || 0)) * 1000) / 10;
    const phaseNameOf = k => (typeof C().phaseNames?.[k] === 'string' && C().phaseNames[k].trim()) || DEFAULT_PHASES[k];
    // 当前概率的一行文字
    function pregNow(preg, pProb) {
        const mode = preg.mode === 'phase' ? 'phase' : 'fixed';
        let chance = null;
        try { chance = pregnancyChance({ ...C(), pregnancy: { ...preg, probability: pProb } }, state?.storyDate ?? null); } catch (err) { report('计算当前概率', err); }
        if (!chance || chance.probability == null) return mode === 'phase' ? '当前概率：缺少日期，无法按阶段计算' : '';
        return `当前概率 ${pct1(chance.probability)}%${mode === 'phase' && chance.phase ? `（${phaseNameOf(chance.phase)}）` : ''} · ${PREG_MODE_LABELS[mode]}${chance.protected ? ' · 默认按有措施' : ''}`;
    }
    function pregModeBlock(preg, setPreg, pProb) {
        const mode = preg.mode === 'phase' ? 'phase' : 'fixed';
        const out = [optRow('判定方式', mode, PREG_MODE_LABELS, k => setPreg({ mode: k }))];
        if (mode === 'fixed') {
            out.push(field('怀孕概率%', el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', value: toPct(pProb), onchange: e => setPreg({ probability: fromPct(e.target.value) }) }), 'rc-preg-prob'));
        } else {
            const saved = preg.phaseProbabilities && typeof preg.phaseProbabilities === 'object' ? preg.phaseProbabilities : {};
            const valueOf = k => (typeof saved[k] === 'number' && Number.isFinite(saved[k]) ? saved[k] : DEFAULT_PHASE_PROBABILITIES[k]);
            const custom = PREG_PHASES.some(k => typeof saved[k] === 'number' && Number.isFinite(saved[k]));
            const setPhase = (k, v) => {
                const n = Number(v);
                const p = Number.isFinite(n) ? Math.round(Math.min(100, Math.max(0, n)) * 10) / 1000 : valueOf(k);
                setPreg({ phaseProbabilities: { ...saved, [k]: p } });
            };
            const reset = () => {
                const rest = { ...saved };
                for (const k of PREG_PHASES) delete rest[k];
                setPreg({ phaseProbabilities: rest });
            };
            out.push(el('div', { class: 'rc-preg-phases' }, PREG_PHASES.map(k =>
                field(`${phaseNameOf(k)}%`, el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', step: '0.1', inputmode: 'decimal', 'aria-label': `${phaseNameOf(k)}概率`, value: pct1(valueOf(k)),
                    onchange: e => setPhase(k, e.target.value) }), 'rc-preg-prob'))));
            out.push(el('div', { class: 'rc-row rc-end rc-preg-phase-reset' }, btn('恢复默认', reset, 'rc-link', '恢复默认阶段概率', !custom)));
        }
        return el('div', { class: 'rc-preg-mode' }, out);
    }
    function renderCycle() {
        const s = S();
        if (s.cycleEnabled === false) {
            return [el('div', { class: 'rc-card' },
                el('small', { class: 'rc-hint', text: '周期未开启。' }),
                toggle('开启周期', false, v => setS({ cycleEnabled: v })))];
        }
        // 页顶：周期模式常显（玩家第一眼就要选），方案收成一行在它下面；旧宿主没有方案绑定时，共享与我的方案仍在页底
        const plan = planCard(), mode = cycleModeCard(), share = plan ? null : shareCard();
        const count=pregnancyNotices().length;
        const noticeEntry=count ? el('div',{class:'rc-row rc-center rc-preg-notice-entry'},el('span',{text:`有 ${count} 条新孕情`}),btn('查看',openPregnancyNotice,'rc-link')) : null;
        const head = ownerCard();
        // 双人档案里当前档案关闭：只留模式、档案选择与开关；关闭不清记录，再开即恢复
        if (head && !profileOn(ownerOf(state), C())) return [mode, plan, noticeEntry, head, share].filter(Boolean);
        const body = renderCycleBody();
        return [mode, plan, noticeEntry, head, ...body, share].filter(Boolean);
    }
    // 周期模式：常规、进阶、ABO 同一组单选，一次 updateSettings 原子写入；不改角色档案开关，不清任何记录。
    // 常规只关掉当前开着的那个（旧档 aboMode 未写过时保持未写，再选进阶仍是旧版混合类型）
    function cycleModeCard(inline = false) {
        const cur = aboOnly() ? 'abo' : adv() ? 'advanced' : 'regular';
        const labels = Object.fromEntries(Object.entries(CYCLE_MODE_LABELS).filter(([k]) => k !== 'abo' || aboReady()));
        const pickMode = k => {
            clearOwnerLocal();
            // 执行时按最新设置算出这一次的写入，连续快点改回原值也照样写对
            act(() => {
                const now = S();
                const patch = k === 'abo' ? { aboMode: true, advancedMode: false }
                    : k === 'advanced' ? (now.aboMode === true ? { advancedMode: true, aboMode: false } : { advancedMode: true })
                        : { ...(now.advancedMode === true ? { advancedMode: false } : {}), ...(now.aboMode === true ? { aboMode: false } : {}) };
                return Object.keys(patch).length ? api.updateSettings(patch) : undefined;
            }, '', { queue: true });
        };
        const note = cur === 'abo' ? 'ABO：玩家和当前角色各自选身份，分别记录。'
            : cur === 'advanced' ? '进阶：可为当前角色卡单独记录周期，并自定义阶段。' : '只记录玩家的常规周期。';
        // 三种模式的区别直接写在下面，随选择常显一条（不折叠、不堆三条）；无 ⓘ、不重复标题
        return el('div', { class: (inline ? 'rc-plan-mode ' : 'rc-card ') + 'rc-cycle-mode', 'data-mode': cur },
            optRow('周期模式', cur, labels, pickMode, 'rc-mode-opt'),
            el('small', { class: 'rc-hint rc-mode-note', text: note }));
    }
    // 共享周期与我的方案：双人档案时共享只管玩家，方案跟随正在编辑的档案
    function shareCard() {
        const s = S();
        return el('div', { class: 'rc-card rc-share' },
            explained(toggle('同一玩家人设共享周期', !!s.personaSharing, v => setS({ personaSharing: v })), '共享周期', '同一玩家人设换角色或聊天时沿用周期。', 'cycle-share'),
            dual() ? el('small', { class: 'rc-hint rc-share-owner', text: `共享只管玩家的周期；方案作用于正在编辑的${profileName(ownerOf(state))}。` }) : null,
            schemeBlock());
    }
    // ---------- 周期方案：我的默认、当前角色卡、管理方案 ----------
    // 宿主 state.cycleBinding={source:'card'|'default'|'none',schemeName,defaultId,defaultName,cardId,cardName,cardAvailable}，
    // state.cycleSchemeAll=[{id,name,mode,defaults,cards}]。普通卡跟随默认，专属卡优先；换方案只换偏好，日期与孕期记录留在各自聊天
    const bindingOf = () => (state?.cycleBinding && typeof state.cycleBinding === 'object' ? state.cycleBinding : null);
    const allSchemesOf = () => (Array.isArray(state?.cycleSchemeAll) ? state.cycleSchemeAll.filter(x => x && typeof x.id === 'string') : []);
    const schemeModeText = m => (m === 'legacy' ? CYCLE_MODE_LABELS.advanced : CYCLE_MODE_LABELS[m] || '');
    const planReady = () => !!bindingOf() && typeof api.setDefaultCycleScheme === 'function' && typeof api.setCardCycleScheme === 'function';
    function planSummary(b) {
        if (b.source === 'card') return `本卡专属「${str(b.cardName)}」`;
        if (b.source === 'default') return `跟随默认「${str(b.defaultName)}」`;
        return '未设默认';
    }
    function planReach(b) {
        if (b.source === 'card') return `这张卡用「${str(b.cardName)}」，这里的改动只存进它。日期和孕期按聊天各记各的。`;
        if (b.source === 'default') return `跟随默认「${str(b.defaultName)}」，这里的改动会同步到所有跟随默认的卡。`;
        return S().personaSharing ? '还没设默认，改动跟随同一玩家人设。' : '还没设默认，改动只在这个聊天。';
    }
    function planCard() {
        if (!planReady()) return null;
        const b = bindingOf(), open = !!ui.planOpen, chat = !!state?.weatherChatKey;
        const head = el('button', { type: 'button', class: 'rc-btn rc-plan-head', 'aria-expanded': String(open), 'aria-label': `周期方案：${planSummary(b)}`,
            onclick: () => { ui.planOpen = !open; ui.bindPick = null; refresh(); } },
            el('span', { class: 'rc-plan-k', text: firstStartShown() ? '方案与起算日' : '方案' }),
            el('span', { class: 'rc-plan-v', text: [planSummary(b), aboOnly() ? 'ABO' : adv() ? '进阶' : '常规', firstStartBrief()].filter(Boolean).join(' · ') }),
            el('span', { class: 'rc-plan-go', 'aria-hidden': 'true', text: open ? '‹' : '›' }));
        if (!open) return el('div', { class: 'rc-card rc-plan', 'data-source': b.source }, head);
        const row = (key, label, value) => {
            const on = ui.bindPick === key;
            return el('button', { type: 'button', class: 'rc-btn rc-plan-row' + (on ? ' rc-on' : ''), 'aria-expanded': String(on), 'data-pick': key,
                onclick: () => { ui.bindPick = on ? null : key; ui.bindName = ''; ui.bindTouched = false; refresh(); } },
                el('span', { class: 'rc-plan-k', text: label }),
                el('span', { class: 'rc-plan-v', text: value }),
                el('span', { class: 'rc-plan-go', 'aria-hidden': 'true', text: on ? '‹' : '›' }));
        };
        const headBar = el('div', { class: 'rc-plan-headbar' }, head, infoText('方案适用范围', [UI_INFO_COPY.planScope, planReach(b)], 'cycle-plan'));
        const out = [headBar,
            row('default', '我的默认', b.defaultName ? str(b.defaultName) : '未设置'),
            ui.bindPick === 'default' ? bindPicker('default', b) : null];
        if (chat && b.cardAvailable) out.push(row('card', '当前角色卡', b.cardName ? str(b.cardName) : '跟随默认'), ui.bindPick === 'card' ? bindPicker('card', b) : null);
        else if (chat) out.push(el('small', { class: 'rc-hint rc-plan-group', text: '群聊和没有角色卡的聊天跟随默认。' }));
        out.push(firstStartField(C()));
        out.push(el('div', { class: 'rc-plan-more' },
            explained(toggle('同一玩家人设共享周期', !!S().personaSharing, v => setS({ personaSharing: v })), '共享周期', '跟随默认的聊天共用周期，专属卡仍独立。', 'cycle-plan'),
            schemeBlock()));
        return el('div', { class: 'rc-card rc-plan rc-open', 'data-source': b.source }, out);
    }
    // 选方案：点下即换；也可把现在的设置存成新方案再用上
    function bindPicker(key, b) {
        const list = allSchemesOf(), cur = key === 'default' ? b.defaultId : b.cardId;
        const pick = id => act(async () => {
            if (key === 'default') await api.setDefaultCycleScheme(id); else await api.setCardCycleScheme(id);
            ui.bindPick = null;
        }, id === null ? (key === 'default' ? '已取消默认方案' : '这张卡改回跟随默认') : '已换好，日期和孕期记录不变', { queue: true });
        const item = x => {
            const on = x.id === cur, mode = schemeModeText(x.mode);
            const b2 = el('button', { type: 'button', class: 'rc-btn rc-bind-item' + (on ? ' rc-on' : ''), role: 'radio', 'aria-checked': String(on), 'data-scheme': x.id,
                onclick: () => { if (!on) pick(x.id); } },
                el('span', { class: 'rc-bind-name', text: str(x.name) }),
                mode ? el('small', { class: 'rc-bind-mode', text: mode }) : null);
            return b2;
        };
        const none = key === 'default' ? '不设默认' : '跟随默认';
        const noneBtn = el('button', { type: 'button', class: 'rc-btn rc-bind-item rc-bind-none' + (cur == null ? ' rc-on' : ''), role: 'radio', 'aria-checked': String(cur == null),
            onclick: () => { if (cur != null) pick(null); } }, el('span', { class: 'rc-bind-name', text: none }));
        const suggested = key === 'card' ? `${rawName('character') || '这张卡'}专属` : '我的默认';
        const taken = n => list.some(x => normName(x.name) === normName(n));
        if (ui.bindName === '' && !taken(suggested)) ui.bindName = suggested;
        const name = el('input', { class: 'rc-input rc-grow', type: 'text', maxlength: '40', 'aria-label': '新方案名称', placeholder: '新方案名称', value: ui.bindName || '',
            oninput: e => { ui.bindName = e.target.value; ui.bindTouched = true; } });
        const create = () => {
            const n = String(ui.bindName || '').trim();
            const err = !n ? SCHEME_ERR.empty : [...n].length > 40 ? SCHEME_ERR.long : taken(n) ? SCHEME_ERR.dup : '';
            if (err) { ui.msg = err; refresh(); return; }
            act(async () => {
                const id = await api.saveCycleScheme(n, undefined, 'user');
                if (key === 'default') await api.setDefaultCycleScheme(id); else await api.setCardCycleScheme(id);
                ui.bindPick = null; ui.bindName = '';
            }, `已存成「${n}」并用上`, { queue: true });
        };
        return el('div', { class: 'rc-bind', role: 'radiogroup', 'aria-label': key === 'default' ? '选择我的默认方案' : '选择这张卡的方案' },
            el('div', { class: 'rc-bind-list' }, noneBtn, list.map(item)),
            el('div', { class: 'rc-row rc-center rc-bind-new' }, name, btn('存为新方案', create, 'rc-ghost', '把现在的设置存成新方案并用上')),
            el('small', { class: 'rc-hint', text: key === 'card' ? '专属方案只给这张卡用，同卡新聊天也沿用；换卡自动切回默认。' : '没设专属的卡都用默认。换方案只换偏好，日期和孕期记录不变。' }));
    }
    // 档案卡：选择编辑谁的周期，以及这份档案自己的开关。只在进阶模式且有单张角色卡时出现
    function ownerCard() {
        if (!dual()) return null;
        const cur = ownerOf(state), on = profileOn(cur, C());
        const name = profileName(cur);
        const pick = el('div', { class: 'rc-seg rc-owner-seg', role: 'radiogroup', 'aria-label': '编辑谁的周期' },
            ['user', 'character'].map(id => {
                const nm = profileName(id), sel = id === cur, off = !profileOn(id, pOf(id)?.cycle);
                return el('button', { type: 'button', class: 'rc-btn rc-owner-btn' + (sel ? ' rc-on' : '') + (off ? ' rc-off' : ''), role: 'radio', 'aria-checked': String(sel),
                    'aria-label': off ? `${nm}（未开启）` : nm, title: nm, 'data-owner': id, onclick: e => { if (!sel) markPicked(e?.target?.closest?.('.rc-owner-btn')); selectOwner(id); } },
                    el('span', { class: 'rc-owner-name', text: nm }),
                    off ? el('small', { class: 'rc-owner-off', text: '未开启' }) : null);
            }));
        const hint = on ? '' : cur === 'character' ? `开启后单独记录${name}的周期；关闭不会清除记录。` : '已关闭，记录都还在，开启即恢复。';
        return el('div', { class: 'rc-card rc-owner', 'data-owner': cur },
            pick,
            toggle(`${name}的周期`, on, v => setC({ enabled: v })),
            hint ? el('small', { class: 'rc-hint rc-owner-hint', text: hint }) : null);
    }
    // 切换编辑对象：只换编辑档案，不改实际发送；先丢掉另一人的未保存草稿与对话框。排队执行，先前的保存仍落在原档案
    function clearOwnerLocal() {
        ui.anchor = null; ui.pregReg = null; ui.pregEnd = false; ui.pregResult = null; ui.discOpen = false; ui.scheme = null; ui.specialAsk = null; ui.aboSupDays = undefined; ui.bindPick = null; ui.bindTouched = false;
        // 换档案/人设时收起怀孕卡的三个折叠，免得把上一个档案的展开状态和登记草稿带过来
        for (const k of PREG_FOLDS) ui.folds.delete(k);
        if (ui.drafts) for (const k of Object.keys(ui.drafts)) if (k.startsWith('cycle:')) delete ui.drafts[k];
    }
    function selectOwner(id) {
        if (typeof api.selectCycleOwner !== 'function' || id === ownerOf(state)) return Promise.resolve();
        if (id === 'character' && profiles()?.character?.available !== true) return Promise.resolve();
        clearOwnerLocal();
        return act(async () => {
            const seq = ui.pushSeq;
            await api.selectCycleOwner(id);
            const fresh = await latestSince(seq);
            if (fresh && typeof fresh === 'object') readState(fresh);
            if (ownerOf(state) !== id) throw new Error('切换档案未生效，请重试');
        }, '', { queue: true });
    }
    const cycleModeLabels = () => (isChar() ? CHAR_MODE_LABELS : MODE_LABELS);
    const specialReady = () => typeof cycleModule.getSpecialProfile === 'function' || !!cycleModule.SPECIAL_PRESETS;
    // 周期类型：进阶模式里常规 / 自定义；旧存档（进阶开、无 aboMode 字段）仍有 ABO。ABO 模式不出现类型行。
    // 周期模块不支持的类型不出现。只写 kind，各自的设置互不覆盖
    const kindLabels = () => Object.fromEntries(Object.entries(CYCLE_KIND_LABELS).filter(([k]) => k === 'regular' || (k === 'custom' && specialReady()) || (k === 'abo' && aboReady() && legacyMixOf(state))));
    // 当前页面类型：ABO 模式直接是 ABO；新版进阶里残留的 ABO 按常规显示；都关是常规
    const pageKind = c => {
        if (aboOnly()) return 'abo';
        if (!adv()) return 'regular';
        const k = kindOf(c);
        return k === 'abo' && !legacyMixOf(state) ? 'regular' : k;
    };
    function kindRow(c) {
        const labels = adv() ? kindLabels() : null;
        if (!labels || Object.keys(labels).length < 2) return null;
        const k = pageKind(c);
        return optRow('周期类型', k, labels, x => { ui.anchor = null; ui.specialAsk = null; setC({ kind: x }); }, 'rc-kind');
    }
    function renderCycleBody() {
        const s = S(), c = C(), info = state?.cycleInfo;
        const out = [];
        const preg = c.pregnancy || { enabled: false, probability: DEFAULT_PREG_P, conceivedDate: null };
        const story = toDays(state?.storyDate) != null ? state.storyDate : null;
        const p = info ? pregOf(info) : null;
        // 孕期以宿主 info.pregnancy 为准；没有剧情日或剧情日回退到登记之前时，按已存的受孕/登记记录或剧情识别结果仍算孕期，只是暂不推算
        const pregnant = !!p || (preg.enabled === true && !!(preg.conceivedDate || preg.registration || preg.story));
        if (pregnant) return renderPregnancy(c, preg, p, story);
        ui.pregEnd = false; ui.discOpen = false; // 不在孕期时不保留“确认结束”与已孕时展开的发现方式
        // 无剧情日时 cycleInfo 为空，按宿主 lactation.postpartum 仍视为产后暂停
        const postpartum = info?.postpartum === true || (!info && c.lactation?.postpartum === true);
        // 自定义周期另有一页（仅进阶模式）：不显示经期、排卵、经期提醒与阶段概率；ABO 模式直接进 ABO 页
        const kind = pageKind(c);
        if (kind === 'abo') return renderAbo(c, info, preg, story, postpartum);
        if (kind !== 'regular' && specialOf(c, kind)) return renderSpecial(c, kind, info, preg, story, postpartum);
        if (postpartum) {
            // 产后尚未恢复：不推算经期与排卵；在下面“上次经期开始”填出生当天或之后的新经期即恢复
            out.push(el('div', { class: 'rc-card rc-sum rc-postpartum' },
                el('div', { class: 'rc-big', text: str(info?.phaseName) || '产后' }),
                str(info?.description) ? el('div', { class: 'rc-preg-desc', text: str(info.description) }) : null,
                el('small', { class: 'rc-hint', text: info?.loss ? '恢复期过后（约 3 周）周期会自动恢复；新的经期来了也可以在下面直接填开始日。' : '产后约 6 周周期会自动恢复；新的经期来了也可以在下面填开始日（出生当天或之后）。' })));
        } else if (info) {
            // 当前阶段 + 下一个阶段及月日；开始日期在下面直接改，不在这里重复
            const next = str(info.nextPhaseName) && toDays(info.nextPhaseDate) != null
                ? `下一阶段 ${str(info.nextPhaseName)} · ${shortDate(info.nextPhaseDate)}` : '';
            out.push(el('div', { class: 'rc-card rc-sum' },
                el('div', { class: 'rc-big', text: phaseText(info) }),
                [next].filter(Boolean).map(t => el('div', { class: 'rc-cycle-line', text: t }))));
        } else {
            out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint', text: '设好日期后即可推算。' }),
                !story ? el('div', { class: 'rc-row' }, btn('去设日期', goStory, 'rc-ghost')) : null));
        }
        // 泌乳：出生后（含暂无剧情日）与恢复周期后，按宿主 lactation.available 显示
        const lact = lactationBlock(c);
        if (lact) out.push(lact);
        // 常用项：日期、长度、规律、浴血奋战，一屏可见；排卵日固定在月历上标出，不再单设开关
        // 产后暂停：只留恢复所需的“上次经期开始”；长度、规律等设置隐藏不清除，恢复后原样都在
        const reg = postpartum ? null : regularityControl(c, setC);
        const lengthInput = postpartum ? null : el('input', { class: 'rc-input', type: 'number', min: '14', max: '90', inputmode: 'numeric', value: c.length ?? 28,
            oninput: e => reg.refreshRange({ length: clampNum(e.target.value, 14, 90, 28) }), onchange: e => setC({ length: clampNum(e.target.value, 14, 90, 28) }) });
        const periodInput = postpartum ? null : el('input', { class: 'rc-input', type: 'number', min: '1', max: '14', inputmode: 'numeric', value: c.periodLength ?? 5,
            oninput: e => reg.refreshRange({ periodLength: clampNum(e.target.value, 1, 14, 5) }), onchange: e => setC({ periodLength: clampNum(e.target.value, 1, 14, 5) }) });
        if (!postpartum) { commitOnChange.add(lengthInput); commitOnChange.add(periodInput); }
        out.push(postpartum ? el('div', { class: 'rc-card rc-basics' }, anchorPicker(c)) : el('div', { class: 'rc-card rc-basics' },
            kindRow(c),
            regularAnchorHidden() ? null : anchorPicker(c),
            el('div', { class: 'rc-row' }, field('周期(天)', lengthInput), field('经期(天)', periodInput)),
            reg.node,
            periodPrefBlock(c)));

        const cMode = c.mode || 'notice';
        const nd = noticeDays();
        // 告诉角色收成一行；“不告诉”与产后暂停时不显示提前天数（产后没有下次经期可提前）
        const tell = cycleTell(c, cMode === 'player' || postpartum ? null : el('div', { class: 'rc-notice-days' },
            field('提前几天告诉下次' + periodName(), el('input', { class: 'rc-input rc-num rc-num-tight', type: 'number', min: '0', max: '90', step: '1', inputmode: 'numeric', 'aria-label': '提前天数', value: nd,
                onchange: e => { const v = clampNum(e.target.value, 0, 90, 3); e.target.value = String(v); if (v !== nd) setC({ periodNoticeDays: v }); } }), 'rc-preg-prob'),
            el('small', { class: 'rc-hint rc-notice-hint', text: nd === 0 ? '0 天：不提前，只说当下。' : `距下次${periodName()} ${nd} 天内才告诉日期。` })));
        // 产后暂停：不显示怀孕、四个日常阶段与随机反应
        if (postpartum) { out.push(tell); return out; }
        // 先放常用的怀孕开关，再是告诉角色；阶段描述与随机反应少改，收在最下面
        out.push(pregCard(c, preg, story, false), tell);

        const phaseKeys = [...new Set([...Object.keys(DEFAULT_PHASES), ...Object.keys(c.phaseNames || {}), ...Object.keys(c.phaseDescriptions || {}), info?.phase].filter(Boolean))];
        const reactions = Array.isArray(c.reactions) ? c.reactions : [];
        const saveReactions = list => setC({ reactions: list });
        const phaseLabel = k => (typeof c.phaseNames?.[k] === 'string' && c.phaseNames[k].trim()) || DEFAULT_PHASES[k] || k;
        // 阶段描述：非空自定义原样显示；缺失或空白时填入真实默认描述，可直接改
        const phaseDesc = k => {
            const v = c.phaseDescriptions?.[k];
            return typeof v === 'string' && v.trim() ? v : (DEFAULT_DESCRIPTIONS?.[k] || '');
        };
        // r.phases 缺省为全部阶段；选空即回到全部；保留已有的多选与未知阶段键
        const setPhases = (i, list) => saveReactions(reactions.map((x, j) => {
            if (j !== i) return x;
            const { phases, ...rest } = x || {};
            return list && list.length ? { ...rest, phases: list } : rest;
        }));
        const reactionRow = (r, i) => {
            const all = !Array.isArray(r?.phases);
            const cur = all ? [] : r.phases;
            const keys = [...new Set([...phaseKeys, ...cur])];
            const flip = k => setPhases(i, cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k]);
            return el('div', { class: 'rc-react' },
                el('div', { class: 'rc-react-top' },
                    el('input', { class: 'rc-input rc-react-name', type: 'text', maxlength: '20', 'aria-label': '反应', placeholder: '反应名称', value: r?.name === '新反应' ? '' : (r?.name || ''), onchange: e => saveReactions(reactions.map((x, j) => j === i ? { ...x, name: e.target.value.trim() } : x)) }),
                    el('span', { class: 'rc-react-prob' },
                        el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', 'aria-label': '概率', value: toPct(r?.probability), onchange: e => saveReactions(reactions.map((x, j) => j === i ? { ...x, probability: fromPct(e.target.value) } : x)) }),
                        el('span', { class: 'rc-unit', 'aria-hidden': 'true', text: '%' })),
                    trashBtn(() => saveReactions(reactions.filter((_, j) => j !== i)), '删除反应', 'rc-react-del')),
                el('div', { class: 'rc-seg rc-react-phases', role: 'group', 'aria-label': '所属阶段' },
                    pressBtn('全部', all, () => setPhases(i, null), '全部阶段'),
                    keys.map(k => pressBtn(phaseLabel(k), cur.includes(k), () => flip(k), phaseLabel(k)))));
        };
        // 阶段名称与描述四组常显，直接改；科普收进各自独立的 ⓘ，随机反应在同一块最底部，直接加
        out.push(el('div', { class: 'rc-card rc-phases' }, foldAs('cycle-phases', '周期阶段与反应',
            phaseKeys.map(k => {
                const info = PHASE_INFO[k];
                const name = c.phaseNames?.[k] || DEFAULT_PHASES[k] || k;
                const infoControl = info ? infoDot(`${name}小科普`, () => el('small', { class: 'rc-hint rc-phase-info', text: info }), `cycle-phase:${k}`) : null;
                return el('div', { class: 'rc-phase-block', 'data-phase': k },
                    el('div', { class: 'rc-phase rc-phase-edit' },
                        el('input', { class: 'rc-input', type: 'text', maxlength: '12', 'aria-label': '阶段名称', placeholder: DEFAULT_PHASES[k] || k, value: c.phaseNames?.[k] || '', onchange: e => setC({ phaseNames: { ...(c.phaseNames || {}), [k]: e.target.value.trim() } }) }),
                        el('textarea', { class: 'rc-input rc-desc-input', rows: '2', maxlength: '160', 'aria-label': '阶段描述', placeholder: '留空用默认', value: phaseDesc(k), onchange: e => setC({ phaseDescriptions: { ...(c.phaseDescriptions || {}), [k]: e.target.value.trim() } }) })),
                    infoControl);
            }),
            el('div', { class: 'rc-reacts' },
                el('div', { class: 'rc-row rc-center rc-between' },
                    el('span', { class: 'rc-sub', text: '随机反应' }),
                    btn('＋ 添加反应', () => saveReactions([...reactions, { name: '', probability: 0.3 }]), 'rc-ghost')),
                reactions.map(reactionRow)))));
        return out;
    }
    // 怀孕：关闭时只有开关；开启后当前概率与默认措施常显。
    // 验孕棒一行直接点“测一下”（不折叠、不自动显示）；亲密判定随后，已有孕情登记降为文字入口。
    // 特殊周期只用固定概率（不按经期阶段），不改动保存的判定方式，切回常规时原样都在
    const PREG_FOLDS = ['preg-intimacy'];
    function pregDetailsSafe() {
        if (typeof api.pregnancyDetails !== 'function') return null;
        try { return api.pregnancyDetails(); } catch { return null; }
    }
    // 登记草稿：与旧“已经怀孕？直接登记”一致；打开折叠时直接生成表单，不再套一层入口
    function startPregRegDraft() {
        const r = { src: null, mo: '', w: '', d: '', half: '' };
        r.init = { src: r.src, mo: r.mo, w: r.w, d: r.d };
        ui.pregReg = r;
    }
    // 两个折叠互斥：点开一个就收起另一个；展开/收起时按需初始化草稿。验孕结果是独立的一行，不受折叠影响
    function pregAccordion(key, label, value, lit, body, handlers = {}) {
        const open = ui.folds.has(key);
        const d = el('details', { class: 'rc-fold rc-tell-fold rc-preg-tell', open, 'data-tell': key },
            el('summary', { class: 'rc-tell-sum', 'aria-label': value?.nodeType ? `${label}，${value.textContent}` : null },
                el('span', { class: 'rc-tell-k', text: label }), el('span', { class: 'rc-tell-v' + (lit ? ' rc-on' : '') }, value)),
            el('div', { class: 'rc-fold-body' }, body));
        d.addEventListener('toggle', () => {
            if (d.open === open) return; // 重建时浏览器补发的 toggle 不重复处理
            if (d.open) {
                for (const k of PREG_FOLDS) if (k !== key) ui.folds.delete(k);
                ui.folds.add(key);
                if (key === 'preg-intimacy') ui.pregReg = null;
                handlers.onOpen?.();
            } else {
                ui.folds.delete(key);
                handlers.onClose?.();
            }
            refresh();
        });
        return d;
    }
    function pregIntimacyValue(pd) {
        if (!pd) return '无';
        if (pd.status === 'record-off') return '记录已关';
        if (pd.status === 'disabled') return '未开启怀孕';
        if (pd.status === 'no-date') return '先设日期';
        const days = Array.isArray(pd.days) ? pd.days : [];
        return days.length ? el('span', {}, `近12周 ${days.length} 天`,
            el('span', { class: 'rc-tell-recent' }, ` · 最近 ${shortDate(days[0].date)}`)) : '无';
    }
    function pregCard(c, preg, story, special) {
        const pProb = pregProb(preg);
        const pr = pregResultNow();
        const setPreg = patch => { ui.pregResult = null; setC({ pregnancy: { ...preg, probability: pProb, ...patch } }); };
        // 验孕棒是上帝视角：只读宿主已经判过的结果，不问、不抽、不写，也不告诉角色；剧情里的发现照旧按“谁先发现”自然推进
        const tryPreg = () => actC(async () => {
            const date = state?.storyDate ?? null, scope = ui.wxScope, owner = ownerOf(state);
            ui.pregResult = null;
            const r = await api.tryPregnancy();
            ui.pregResult = r && typeof r === 'object' ? { eligible: !!r.eligible, conceived: !!r.conceived, reason: r.reason, line: r.line || null,
                testableDate: r.testableDate || null, clearDate: r.clearDate || null, conceivedDate: r.conceivedDate || null, lastDate: r.lastDate || null,
                at: Date.now(), date, scope, owner } : null;
        });
        const now = !preg.enabled ? '' : special ? `当前概率 ${pct1(preg.protection === true ? pProb * protRate(preg) : pProb)}% · ${PREG_MODE_LABELS.fixed}${preg.protection === true ? ' · 默认按有措施' : ''}` : pregNow(preg, pProb);
        const tune = special
            ? field('怀孕概率%', el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', inputmode: 'numeric', value: toPct(pProb), onchange: e => setPreg({ probability: fromPct(e.target.value) }) }), 'rc-preg-prob')
            : pregModeBlock(preg, setPreg, pProb);
        const pd = pregDetailsSafe();
        const intimacyOpen = ui.folds.has('preg-intimacy');
        const fIntimacy = pd ? pregAccordion('preg-intimacy', '亲密与判定', pregIntimacyValue(pd), false,
            intimacyOpen ? pregJudgements(pd) : null) : null;
        // 验孕棒是给玩家的一眼偷看：不再折叠，点一次“测一下”就出结果；不点不显示，“收起”即清掉
        const peek = el('div', { class: 'rc-preg-peek' },
            el('div', { class: 'rc-row rc-center rc-preg-try' },
                el('span', { class: 'rc-preg-peek-k', text: '验孕棒' }),
                el('small', { class: 'rc-hint rc-preg-peek-note', text: '只给你看' }),
                el('span', { class: 'rc-grow' }),
                pr ? btn('收起', () => { ui.pregResult = null; refresh(); }, 'rc-link rc-preg-peek-hide', '收起验孕结果') : null,
                btn('测一下', () => tryPreg(), 'rc-ghost rc-preg-testone'),
                infoDot('验孕棒怎么算', () => pregRules(), 'preg')),
            pregOutcome(pr, story, pd));
        const fReg = (weeksApi() || monthsApi()) ? el('div', { class: 'rc-preg-reg-wrap' },
            ui.pregReg ? pregRegBlock(story, '已经怀孕') : btn('已经怀孕？直接登记', () => {
                ui.folds.delete('preg-intimacy');
                startPregRegDraft();
                refresh();
            }, 'rc-plain-btn rc-preg-reg-link')) : null;
        return el('div', { class: 'rc-card rc-preg rc-preg-options' },
            toggle('允许怀孕情节', !!preg.enabled, v => setPreg({ enabled: v })),
            preg.enabled ? [
                // 一行概率：今天的
                now ? el('div', { class: 'rc-preg-now', role: 'status' }, el('span', { text: now })) : null,
                // 实际概率保持直显；例子、默认比例与剧情优先规则统一收进一个说明。
                el('div', { class: 'rc-protection' },
                    explained(toggle('采取避孕措施', preg.protection === true, v => setPreg({ protection: v })), '默认避孕措施',
                        `剧情没写明时才看这个开关。开启：按已避孕算，怀孕概率为原来的 ${pct1(protRate(preg))}%。关闭：按未避孕算，使用原概率。戴套、体外射精都算避孕。剧情写明有无措施时，以剧情为准。`, 'preg')),
                // 先验孕，再看亲密与判定；直接登记只是下方的安静入口
                peek,
                el('div', { class: 'rc-preg-tells' }, fIntimacy),
                fReg,
                // 不常改的设定直接以分隔线起组，不再另设“细调”标题
                el('div', { class: 'rc-preg-folds' },
                    rowFold('preg-disc', '谁先发现', discLabels()[discoveryOf(c)] || '', false, discoveryBlock(c, true)),
                    discoveryTiming(c),
                    pregTune([tune, protRateField(preg, setPreg)], special ? `${toPct(pProb)}%` : PREG_MODE_LABELS[preg.mode === 'phase' ? 'phase' : 'fixed']),
                    lossFold(preg, setPreg)),
            ] : null);
    }
    const SOURCE_LABELS = { story: '本地', smart: '智能', manual: '手动' };
    const PROT_LABELS = { 'story-yes': '明写有措施', 'story-no': '明写没措施', 'switch-on': '未写明，按开关：开', 'switch-off': '未写明，按开关：关' };
    const phaseLabel = p => p === 'none' ? '不分阶段' : ({ period: '经期', follicular: '卵泡期', ovulation: '排卵期', luteal: '黄体期' })[p] || '未知';
    function pregJudgements(pd) {
        let r = pd;
        if (r === undefined) { try { r = api.pregnancyDetails(); } catch { r = null; } }
        const days = Array.isArray(r?.days) ? r.days : [];
        const smart = state?.smartStatus;
        // 最近一次识别的情况：智能识别失败 / 没识别到 / 有记录未判定 / 已判定（本地、智能或手动）
        let head = '';
        if (r?.status === 'record-off') head = '“记录亲密”已关闭';
        else if (r?.status === 'no-date') head = '先设日期';
        else if (r?.status === 'disabled') head = '未开启怀孕';
        else if (!days.length) head = '近 12 周未识别到亲密';
        else head = `最近 ${shortDate(days[0].date)} · ${days[0].sources.map(s => SOURCE_LABELS[s]).filter(Boolean).join('、') || '来源未知'} · ${days[0].judged ? '已判定' : '有记录未判定'}`;
        const failed = smart?.kind === 'failed' ? '上次智能识别失败' + (smart.localFallback === true ? '，亲密由本地接手' : '') : '';
        const row = d => {
            const parts = [d.sources.map(s => SOURCE_LABELS[s]).filter(Boolean).join('、') || '来源未知'];
            if (!d.judged) parts.push('未判定');
            else if (d.legacy) parts.push('阶段未知', '措施未知', '概率未知', '已判定');
            else parts.push(phaseLabel(d.phase), PROT_LABELS[d.protection] || '措施未知', `${pct1(d.probability)}%`, '已判定');
            const dateBtn = btn(shortDate(d.date), () => goCalendar(d.date), 'rc-plain-btn rc-preg-judge-date', `在月历查看${shortDate(d.date)}`);
            return el('div', { class: 'rc-preg-judge-row' + (ui.pregFocus === d.date ? ' rc-cur' : ''), 'data-preg-date': d.date, title: `${shortDate(d.date)} · ${parts.join(' · ')}` },
                dateBtn, el('span', { class: 'rc-preg-judge-rest', text: ' · ' + parts.join(' · ') }));
        };
        return el('div', { class: 'rc-preg-judge', role: 'note' },
            el('div', { class: 'rc-preg-judge-head', role: 'status', text: head }),
            failed ? el('small', { class: 'rc-hint rc-warn', text: failed }) : null,
            days.length ? el('div', { class: 'rc-preg-judge-list' }, days.map(row)) : null,
            days.some(d => d.legacy) ? el('small', { class: 'rc-hint', text: '旧版判定没存这些数，显示未知。' }) : null);
    }
    // 判定里的日期跳到对应月历：只选中查看，不改剧情日期
    function goCalendar(date) {
        closeCalSheetState();
        ui.tab = 'calendar'; ui.back = null; ui.msg = '';
        ui.view = String(date).slice(0, 7); ui.viewManual = true; ui.selected = date;
        ui.editing = null; ui.wDay = null; ui.drawerSession = null; ui.ityDel = null; ui.storyPick = null; ui.storyAsk = false;
        refresh();
    }
    // 周期页或档案里的“查看判定”：展开“亲密与判定”并定位到这一天
    function goCyclePreg(date) {
        ui.tab = 'cycle'; ui.back = null; ui.msg = '';
        ui.editing = null; ui.wDay = null; ui.drawerSession = null; ui.ityDel = null; ui.anchor = null; ui.storyPick = null; ui.storyAsk = false;
        ui.pregResult = null; ui.pregReg = null; ui.pregEnd = false; ui.specialAsk = null; ui.resetAsk = null;
        for (const k of PREG_FOLDS) if (k !== 'preg-intimacy') ui.folds.delete(k);
        ui.folds.add('preg-intimacy');
        ui.pregFocus = date; ui.focusPreg = date; ui.selected = null;
        refresh();
    }
    // 月历的“默认起算日 ›”：到周期页展开方案并滚到这一项。纯跳转，不调用 api，不改剧情日、方案绑定或编辑档案；
    // 链接在月历上位置固定（进编辑不消失上移）；有写脏草稿时不带玩家跳走、不清草稿，只就地提示
    function goCyclePlan() {
        if (eventTouched(ui.editing) || wDayDirty(ui.wDay) || ui.personaBday || ui.wEdit) {
            if (ui.wDay || ui.editing?.at === 'day') showLocalDrawerMsg('先保存或取消正在写的编辑');
            else showDayNoteMsg(ui.selected, '先保存或取消正在写的编辑');
            return;
        }
        ui.editing = null; ui.wDay = null; ui.drawerSession = null; ui.ityDel = null;
        closeCalSheetState(); clearFirstStartHl();
        ui.tab = 'cycle'; ui.back = null; ui.msg = '';
        ui.bindPick = null;
        ui.planOpen = true; ui.focusFirstStart = true;
        refresh();
    }
    const intimacyOfPreg = preg => (typeof cycleModule.intimacyOf === 'function' ? cycleModule.intimacyOf(preg) : { builtin: true, words: [] });
    function lossFold(preg, setPreg) {
        return rowFold('preg-loss', '孕期意外（流产）', preg.loss?.enabled === true ? '开' : '关', preg.loss?.enabled === true, lossBlock(preg, setPreg));
    }
    // ---------- 0.1.38：避孕措施、另加的亲密说法、孕期意外、验孕棒怎么算 ----------
    function protRate(preg) { return typeof cycleModule.protectedRate === 'function' ? cycleModule.protectedRate(preg) : 0.1; }
    function protRateField(preg, setPreg) {
        return field('做了措施后概率剩%', el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', step: '1', inputmode: 'numeric', value: String(Math.round(protRate(preg) * 100)),
            onchange: e => setPreg({ protectedRate: fromPct(e.target.value) }) }), 'rc-preg-prob rc-preg-protrate');
    }
    // 补充识别词（高级设置）：卡里常用、内置认不出的说法，用逗号分隔，兼容旧换行；默认是空的。
    // 旧版存过整份清单（intimacyList）的照旧生效并显示在框里，保存后改为“内置 + 补充”
    function intimacyWordsBox(preg, setPreg) {
        const defaults = Array.isArray(cycleModule.DEFAULT_INTIMACY_WORDS) ? [...cycleModule.DEFAULT_INTIMACY_WORDS] : [];
        const kind = intimacyOfPreg(preg), legacy = !kind.builtin;
        const shown = legacy ? kind.words.filter(w => !defaults.includes(w)) : kind.words;
        const parse = v => (typeof cycleModule.intimacyWordsOf === 'function' ? cycleModule.intimacyWordsOf(v) : []);
        const save = list => setPreg({ intimacyList: null, intimacyWords: list.filter(w => !defaults.includes(w)) });
        return el('div', { class: 'rc-preg-words' },
            labeled(el('textarea', { class: 'rc-input rc-desc-input rc-words-input', rows: '1', maxlength: '600', placeholder: '用逗号隔开', value: shown.join('，'),
                onchange: e => save(parse(e.target.value)) }), '补充识别词'),
            legacy ? el('small', { class: 'rc-hint rc-warn', text: '旧版清单仍在使用，且不含内置识别；保存一次即改为内置 + 补充。' }) : null,
            legacy || shown.length ? el('div', { class: 'rc-row rc-end' }, btn('清空', () => setPreg({ intimacyList: null, intimacyWords: [] }), 'rc-link')) : null);
    }
    function intimacyWordsAdvanced() {
        const c = C(), preg = c.pregnancy && typeof c.pregnancy === 'object' ? c.pregnancy : {};
        const setPreg = patch => setC({ pregnancy: { ...preg, ...patch } });
        return [el('div', { class: 'rc-sub rc-words-head', text: '亲密补充识别词' }),
            el('small', { class: 'rc-hint rc-words-help', text: '只在没开智能识别时给基础本地识别补漏。开启智能识别后不使用，识别失败或没给出亲密结果时也不会用它补判。常见写法已内置，留空即可。某张卡的说法总是漏记时，再把那个词填进来。' }),
            intimacyWordsBox(preg, setPreg)];
    }
    // 孕期意外：默认关；打开后每一胎在孕早期判一次，抽中就定好日子，剧情到那天才发生
    function lossBlock(preg, setPreg) {
        const loss = preg.loss && typeof preg.loss === 'object' ? preg.loss : {};
        const on = loss.enabled === true;
        const prob = typeof loss.probability === 'number' && Number.isFinite(loss.probability) ? loss.probability : (cycleModule.DEFAULT_LOSS_PROBABILITY ?? 0.1);
        const setLoss = patch => setPreg({ loss: { enabled: on, probability: prob, text: str(loss.text), ...patch } });
        return el('div', { class: 'rc-preg-loss' },
            toggle('允许孕期意外（流产）', on, v => setLoss({ enabled: v }), on ? '每一胎在孕 6 到 12 周之间判一次；抽中了会提前写出日子，剧情到那天才发生。' : null),
            on ? [
                field('意外概率%', el('input', { class: 'rc-input rc-num', type: 'number', min: '0', max: '100', step: '1', inputmode: 'numeric', value: String(Math.round(prob * 100)),
                    onchange: e => setLoss({ probability: fromPct(e.target.value) }) }), 'rc-preg-prob'),
                lossTextBox(loss, setLoss),
            ] : null);
    }
    function lossTextBox(loss, setLoss) {
        return el('div', { class: 'rc-preg-losstext' },
            el('div', { class: 'rc-sub', text: '意外的经过' }),
            labeled(el('textarea', { class: 'rc-input rc-desc-input', rows: '2', maxlength: '160', placeholder: cycleModule.DEFAULT_LOSS_TEXT || '', value: str(loss.text),
                onchange: e => setLoss({ text: String(e.target.value || '').trim().slice(0, 160) }) }), '意外的经过'),
            el('small', { class: 'rc-hint', text: '那天起和恢复期里会告诉角色；留空用默认。' }));
    }
    function pregRules() {
        // 竖着一条一条列：左边是天数，右边是结果。验孕棒是上帝视角：只看已经判过的那几次亲密，不另抽
        const rows = [['亲密后不到 10 天', '暂测不出，显示可测日期'], ['第 10～13 天', '浅两条线'], ['第 14 天起', '两条线'], ['未怀孕', '一条线'], ['无记录', '可在月历上补记']];
        return el('div', { class: 'rc-preg-rules', role: 'note' },
            el('small', { class: 'rc-hint', text: '明确有受孕机会的剧情和手动补记在当天按当时概率判定，同一天取最高概率。' }),
            el('div', { class: 'rc-preg-rule-list' }, rows.map(([k, v]) => el('div', { class: 'rc-preg-rule-row' },
                el('span', { class: 'rc-preg-rule-k', text: k }), el('span', { class: 'rc-preg-rule-v', text: v })))),
            el('small', { class: 'rc-hint', text: '只看今天往前 12 周内的记录。概率不发给角色。' }));
    }
    // ---------- 自定义周期（仅进阶模式） ----------
    // 写入整份规范化档案（含按阶段天数算出的 length）；执行时才读最新状态，连续修改不互相覆盖
    function specialWrite(kind, fn) {
        const now = C(), cur = specialOf(now, kind);
        if (!cur) return Promise.resolve();
        const next = fn({ ...cur, stages: cur.stages.map(x => ({ ...x })) });
        // 易孕总是写成明确的是/否：用户关掉的标记不会被当成“旧版未标”而自动补回
        const stages = next.stages.slice(0, STAGE_MAX).map(x => ({ name: x.name, days: clampNum(x.days, 1, STAGE_DAYS_MAX, 1), description: x.description ?? '', fertile: x.fertile === true }));
        const profile = { anchorDate: next.anchorDate ?? null, length: stages.reduce((n, x) => n + x.days, 0), stages };
        return api.updateCycle({ specialProfiles: { ...(now.specialProfiles && typeof now.specialProfiles === 'object' ? now.specialProfiles : {}), [kind]: profile } });
    }
    const setSpecial = (kind, fn) => act(guardCycle(() => specialWrite(kind, fn)), '', { queue: true });
    const stageList = s => JSON.stringify((Array.isArray(s) ? s : []).map(x => [str(x?.name), Number(x?.days), str(x?.description), x?.fertile === true]));
    // 自定义阶段卡：周期页与孕期档案里的“周期阶段”共用
    function specialStagesCard(c, kind, prof, cur, preg) {
        const stages = prof.stages;
        // 阶段：名称、天数、状态都可直接改；1–12 段，每段 1–365 天
        const presetStages = Array.isArray(cycleModule.SPECIAL_PRESETS?.[kind]?.stages) ? cycleModule.SPECIAL_PRESETS[kind].stages : null;
        const isPreset = !presetStages || stageList(stages) === stageList(presetStages);
        const stageRow = (s, i) => el('div', { class: 'rc-stage' + (i === cur ? ' rc-cur' : ''), 'data-stage': String(i) },
            el('div', { class: 'rc-row rc-center rc-stage-row' },
                labeled(el('input', { class: 'rc-input rc-grow rc-stage-name', type: 'text', maxlength: '12', placeholder: presetStages?.[i]?.name || `阶段${i + 1}`, value: s.name,
                    onchange: e => {
                        const v = String(e.target.value || '').trim().slice(0, 12);
                        if (!v) { e.target.value = s.name; ui.msg = '阶段名称不能为空'; refresh(); return; }
                        if (v !== s.name) setSpecial(kind, p => { if (p.stages[i]) p.stages[i].name = v; return p; });
                    } }), '阶段名称'),
                labeled(el('input', { class: 'rc-input rc-num rc-stage-days', type: 'number', min: '1', max: String(STAGE_DAYS_MAX), step: '1', inputmode: 'numeric', value: s.days,
                    onchange: e => {
                        const v = clampNum(e.target.value, 1, STAGE_DAYS_MAX, s.days);
                        e.target.value = String(v);
                        if (v !== s.days) setSpecial(kind, p => { if (p.stages[i]) p.stages[i].days = v; return p; });
                    } }), '阶段天数'),
                el('span', { class: 'rc-unit', 'aria-hidden': 'true', text: '天' }),
                // 允许怀孕时：标出容易怀上的阶段，验孕棒就测这一段
                preg?.enabled ? el('button', { type: 'button', class: 'rc-btn rc-ghost rc-fertile' + (s.fertile ? ' rc-on' : ''), 'aria-pressed': String(!!s.fertile), title: '容易怀上的阶段', 'aria-label': `${s.name}容易怀上`, text: '易孕',
                    onclick: () => setSpecial(kind, p => { if (p.stages[i]) p.stages[i].fertile = !p.stages[i].fertile; return p; }) }) : null,
                btn('×', () => setSpecial(kind, p => { if (p.stages.length > 1) p.stages.splice(i, 1); return p; }), 'rc-icon', `删除${s.name}`, stages.length <= 1)),
            labeled(el('textarea', { class: 'rc-input rc-desc-input', rows: '2', maxlength: '160', placeholder: '这段时间的状态，可留空', value: s.description || '',
                onchange: e => {
                    const v = String(e.target.value || '').trim().slice(0, 160);
                    if (v !== (s.description || '')) setSpecial(kind, p => { if (p.stages[i]) p.stages[i].description = v; return p; });
                } }), '阶段描述'));
        const ask = ui.specialAsk === kind;
        const reset = () => { ui.specialAsk = null; setSpecial(kind, p => ({ ...p, stages: presetStages.map(x => ({ name: x.name, days: x.days, description: x.description, ...(x.fertile ? { fertile: true } : {}) })) })); };
        return (el('div', { class: 'rc-card rc-phases rc-special-stages', 'data-kind': kind },
            el('div', { class: 'rc-row rc-center rc-between' },
                el('b', { text: '阶段' }),
                el('small', { class: 'rc-hint', text: `一轮 ${prof.length} 天` })),
            stages.map(stageRow),
            el('div', { class: 'rc-row rc-center rc-between rc-stage-acts' },
                btn('＋ 添加阶段', () => setSpecial(kind, p => { if (p.stages.length < STAGE_MAX) p.stages.push({ name: `阶段${p.stages.length + 1}`, days: 3, description: '' }); return p; }), 'rc-ghost', null, stages.length >= STAGE_MAX),
                !isPreset && !ask ? btn('恢复预设', () => { ui.specialAsk = kind; refresh(); }, 'rc-link', '恢复预设阶段') : null),
            ask && !isPreset ? el('div', { class: 'rc-confirm', role: 'group', 'aria-label': '确认恢复预设' },
                el('span', { text: '把阶段换回预设？起始日不变。' }),
                el('div', { class: 'rc-row rc-end' },
                    btn('取消', () => { ui.specialAsk = null; refresh(); }, 'rc-ghost'),
                    btn('恢复', reset, 'rc-primary'))) : null,
            infoText('阶段设置', `每段 1–${STAGE_DAYS_MAX} 天，最多 ${STAGE_MAX} 段。${preg?.enabled ? '标了“易孕”的阶段，验孕棒测的就是它。' : ''}`, 'special-stages')));
    }
    function renderSpecial(c, kind, info, preg, story, postpartum) {
        const out = [];
        const prof = specialOf(c, kind);
        const stages = prof.stages;
        const first = stages[0]?.name || '首阶段';
        const live = info && info.phase === 'special' ? info : null;
        // 当前阶段序号：按一轮里的第几天落在哪一段
        let cur = -1;
        if (live && Number.isFinite(live.day)) {
            let acc = 0;
            for (let i = 0; i < stages.length; i++) { acc += stages[i].days; if (live.day <= acc) { cur = i; break; } }
        }
        if (postpartum) {
            out.push(el('div', { class: 'rc-card rc-sum rc-postpartum' },
                el('div', { class: 'rc-big', text: str(info?.phaseName) || '产后' }),
                str(info?.description) ? el('div', { class: 'rc-preg-desc', text: str(info.description) }) : null,
                el('small', { class: 'rc-hint', text: `${info?.loss ? '恢复期过后（约 3 周）' : '产后约 6 周'}会自动恢复；新一轮开始时也可以在下面填${first}开始日。` })));
        } else if (live) {
            const next = str(live.nextPhaseName) && toDays(live.nextPhaseDate) != null ? `下一阶段 ${str(live.nextPhaseName)} · ${shortDate(live.nextPhaseDate)}` : '';
            const day = [Number.isFinite(live.phaseDay) ? `本阶段第${live.phaseDay}天` : '', Number.isFinite(live.day) && Number.isFinite(live.length) ? `一轮第${live.day}/${live.length}天` : ''].filter(Boolean).join(' · ');
            out.push(el('div', { class: 'rc-card rc-sum rc-special-sum', 'data-kind': kind },
                el('div', { class: 'rc-big', text: str(live.phaseName) || first }),
                day ? el('div', { class: 'rc-cycle-line', text: day }) : null,
                next ? el('div', { class: 'rc-cycle-line', text: next }) : null,
                str(live.description) ? el('div', { class: 'rc-preg-desc', text: str(live.description) }) : null));
        } else {
            out.push(el('div', { class: 'rc-card' }, el('small', { class: 'rc-hint', text: '设好日期后即可推算。' }),
                !story ? el('div', { class: 'rc-row' }, btn('去设日期', goStory, 'rc-ghost')) : null));
        }
        const lact = lactationBlock(c);
        if (lact) out.push(lact);
        // 常用项：类型与首阶段开始日；产后填开始日即恢复推算
        out.push(el('div', { class: 'rc-card rc-basics rc-special-basics', 'data-kind': kind },
            kindRow(c),
            datePicker({ key: `special:${kind}`, label: `${first}开始`, saved: toDays(prof.anchorDate) != null ? prof.anchorDate : null,
                write: d => specialWrite(kind, p => ({ ...p, anchorDate: d })) }),
            !prof.anchorDate && !postpartum ? infoText('特殊周期起点', '不填也会先按默认起点推算。', 'special-basics') : null));
        const tell = cycleTell(c);
        if (postpartum) { out.push(tell); return out; }

        out.push(specialStagesCard(c, kind, prof, cur, preg));
        out.push(tell);
        out.push(pregCard(c, preg, story, true));
        return out;
    }
    // ---------- ABO（仅进阶模式） ----------
    // 设置按字段小量写入 cycle.abo；信息素、标记、抑制剂传 'auto' 恢复自动识别
    const setAbo = patch => setC({ abo: patch });
    // 某个身份的阶段：只传 abo.profiles[role] 的阶段与各段天数之和，不带起始日（免得把推算或旧的日期一并固化）；
    // 以当前有效阶段（手填、卡设或预设）为底，执行时才读最新状态，连续修改不互相覆盖
    function aboWrite(role, fn) {
        const cur = role === 'beta' ? null : aboProfileOf(C(), role);
        if (!cur || !cur.stages.length) return Promise.resolve();
        const next = fn({ ...cur, stages: cur.stages.map(x => ({ ...x })) });
        const stages = next.stages.slice(0, STAGE_MAX).map(x => ({ name: str(x.name) || '阶段', days: clampNum(x.days, 1, STAGE_DAYS_MAX, 1), description: str(x.description), intensity: str(x.intensity) }));
        return api.updateCycle({ abo: { profiles: { [role]: { length: stages.reduce((n, x) => n + x.days, 0), stages } } } });
    }
    // 起始日（选日期、按距下次天数、清除）：只传 abo.profiles[role].anchorDate，阶段保持原样（手填仍手填，跟随仍跟随）
    const aboDateWrite = (role, d) => api.updateCycle({ abo: { profiles: { [role]: { anchorDate: toDays(d) != null ? d : null } } } });
    // 清除手填阶段：传 stages:'auto'，回到跟随卡设（有卡设时）或内置预设；手填起始日保留
    const aboStagesAuto = role => act(guardCycle(() => api.updateCycle({ abo: { profiles: { [role]: { stages: 'auto' } } } })), '', { queue: true });
    const setAboStages = (role, fn) => act(guardCycle(() => aboWrite(role, fn)), '', { queue: true });
    // 这份档案这个身份是否有手填阶段；角色卡里写明的阶段设定（只读，宿主 cycle.abo.autoRules[role]）
    const aboManualStages = (c, role) => { const s = c?.abo?.profiles?.[role]?.stages; return Array.isArray(s) && s.length > 0; };
    const aboPos = v => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : null);
    function aboRuleOf(c, role) {
        const r = c?.abo?.autoRules?.[role];
        if (!r || typeof r !== 'object') return null;
        const out = { length: aboPos(r.length), days: aboPos(r.days), minDays: aboPos(r.minDays), maxDays: aboPos(r.maxDays) };
        return Object.values(out).some(v => v != null) ? out : null;
    }
    // 卡设首阶段天数的写法：写明天数就写“5 天”；只给范围写“3～7 天”，只有一端写“至少/最多”
    function aboRuleDays(r) {
        if (r.days != null) return `${r.days} 天`;
        if (r.minDays != null && r.maxDays != null) return r.minDays === r.maxDays ? `${r.minDays} 天` : `${Math.min(r.minDays, r.maxDays)}～${Math.max(r.minDays, r.maxDays)} 天`;
        if (r.minDays != null) return `至少 ${r.minDays} 天`;
        if (r.maxDays != null) return `最多 ${r.maxDays} 天`;
        return '';
    }
    // 本轮首阶段的有效天数：宿主 info.abo.firstDays（剧情明确持续或提前结束时修正预估）优先，缺失按阶段设定
    const aboFirstDays = (live, stages) => {
        const f = live?.phase === 'special' ? aboPos(live.abo?.firstDays) : null;
        return f ?? (Number(stages?.[0]?.days) || 0);
    };
    const aboStageList = s => JSON.stringify((Array.isArray(s) ? s : []).map(x => [str(x?.name), Number(x?.days), str(x?.description), str(x?.intensity)]));
    // 已改成手动的项旁边放“恢复自动”
    const autoBtn = (key, label) => btn('恢复自动', () => setAbo({ [key]: 'auto' }), 'rc-link rc-abo-auto', `${label}恢复自动`);
    function renderAbo(c, info, preg, story, postpartum) {
        const out = [], owner = ownerOf(state);
        const set = aboSettingsOf(c, owner);
        const role = aboRoleOf(c, info, owner);
        const live = aboInfo(info) && !postpartum ? info : null;
        const a = live?.abo || {};
        const prof = role === 'beta' ? null : aboProfileOf(c, role);
        const stages = prof?.stages || [];
        const first = str(stages[0]?.name) || '首阶段';
        const manual = c.abo?.manual && typeof c.abo.manual === 'object' ? c.abo.manual : {};
        const m = mensesOf(live);
        const withPeriod = set.withPeriod === true;
        const needDate = role !== 'beta' || withPeriod;
        if (postpartum) {
            out.push(el('div', { class: 'rc-card rc-sum rc-postpartum' },
                el('div', { class: 'rc-big', text: str(info?.phaseName) || '产后' }),
                str(info?.description) ? el('div', { class: 'rc-preg-desc', text: str(info.description) }) : null,
                (prof && stages.length) || withPeriod ? el('small', { class: 'rc-hint', text: `${info?.loss ? '恢复期过后（约 3 周）' : '产后约 6 周'}会自动恢复；新一轮开始时也可以在下面填开始日。` }) : null));
        } else {
            const special = live?.phase === 'special';
            const lines = [];
            if (a.suppressed === true) lines.push(`抑制剂生效${toDays(a.suppressantUntil) != null ? ` · 至${shortDate(a.suppressantUntil)}` : ''}`);
            if (special) {
                const day = [Number.isFinite(live.phaseDay) ? `本阶段第${live.phaseDay}天` : '', a.suppressed === true ? '' : str(a.intensity)].filter(Boolean).join(' · ');
                if (day) lines.push(day);
                const nextName = str(live.nextPhaseName);
                if (nextName && toDays(live.nextPhaseDate) != null) lines.push(`下一阶段 ${nextName} · ${shortDate(live.nextPhaseDate)}`);
                if (Number.isFinite(a.daysUntil) && a.daysUntil > 0 && nextName !== first) lines.push(`距下次${first} ${a.daysUntil} 天`);
            }
            if (m?.phase) lines.push(`月经 · ${cycleChipText(m, c)}`);
            out.push(el('div', { class: 'rc-card rc-sum rc-abo-sum', 'data-role': role },
                el('div', { class: 'rc-row rc-center rc-between rc-abo-head' },
                    el('div', { class: 'rc-big', text: special ? str(live.phaseName) || first : ABO_ROLE_LABELS[role] }),
                    special ? el('span', { class: 'rc-tag rc-abo-role', text: ABO_ROLE_LABELS[role] }) : null),
                lines.map(t => el('div', { class: 'rc-cycle-line', text: t })),
                special && a.suppressed !== true && str(live.description) ? el('div', { class: 'rc-preg-desc', text: str(live.description) }) : null,
                !story && needDate ? el('small', { class: 'rc-hint', text: '设好日期后即可推算。' }) : null,
                !story && needDate ? el('div', { class: 'rc-row' }, btn('去设日期', goStory, 'rc-ghost')) : null));
        }
        const lact = lactationBlock(c);
        if (lact) out.push(lact);
        // 常用项：类型、身份、首阶段开始日与抑制剂
        const inferred = toDays(c.abo?.inferredAnchorDate) != null ? c.abo.inferredAnchorDate : null;
        out.push(el('div', { class: 'rc-card rc-basics rc-abo-basics', 'data-role': role },
            kindRow(c),
            // 身份：手选即固定（宿主记 roleManual），旁边可恢复自动识别
            el('div', { class: 'rc-row rc-center rc-abo-role-row' },
                optRow('身份', role, ABO_ROLE_LABELS, x => { ui.anchor = null; ui.specialAsk = null; setAbo({ role: x }); }, 'rc-abo-role-opt'),
                c.abo?.roleManual === true ? btn('恢复自动', () => { ui.anchor = null; ui.specialAsk = null; setAbo({ role: 'auto' }); }, 'rc-link rc-abo-auto', '身份恢复自动') : null),
            prof && stages.length ? datePicker({ key: `abo:${role}`, label: `${first}开始`, saved: prof.anchorDate, auto: inferred, follow: true,
                write: d => aboDateWrite(role, d),
                extra: (draft, save) => (story ? el('div', { class: 'rc-row rc-center rc-abo-until' },
                    el('span', { class: 'rc-field-label', text: '距下次还有' }),
                    labeled(el('input', { class: 'rc-input rc-num', type: 'text', inputmode: 'numeric', maxlength: '3', placeholder: '0', value: draft.until ?? '',
                        oninput: e => {
                            const v = String(e.target.value ?? '').replace(/\D/g, '').slice(0, 3);
                            if (v !== e.target.value) e.target.value = v;
                            draft.until = v; draft.touched = true;
                        } }), '距下次天数'),
                    el('span', { class: 'rc-unit', text: '天' }),
                    btn('按天数设', () => {
                        const raw = String(draft.until ?? '').trim(), n = /^\d{1,3}$/.test(raw) ? +raw : NaN;
                        if (!(n >= 0 && n < prof.length)) { ui.msg = `请填 0 到 ${prof.length - 1} 的整数，0 表示今天开始。`; refresh(); return; }
                        save(addDays(story, n));
                    }, 'rc-ghost', '按距下次天数设开始日')) : null) }) : null,
            prof && !prof.anchorDate && !inferred && !postpartum ? infoText('ABO 周期起点', '不填也会先按默认起点推算。', 'abo-basics') : null,
            role !== 'beta' ? aboSuppressBlock(set, a, manual, story) : null));
        // 信息素与标记：自动识别的值直接显示，改了即为手动，可恢复自动
        const scentIn = role !== 'beta' ? labeled(el('input', { class: 'rc-input rc-grow rc-abo-scent', type: 'text', maxlength: '40', placeholder: '如：雪松、白桃', value: set.scent || '',
            onchange: e => {
                const v = String(e.target.value || '').trim().slice(0, 40);
                if (v !== (set.scent || '')) setAbo({ scent: v });
            } }), '信息素') : null;
        out.push(el('div', { class: 'rc-card rc-abo-id', 'data-role': role },
            scentIn ? el('div', { class: 'rc-row rc-center rc-abo-scent-row' },
                el('span', { class: 'rc-field-label', text: '信息素' }), scentIn,
                manual.scent === true ? autoBtn('scent', '信息素') : set.scent ? el('span', { class: 'rc-tag', text: '自动' }) : null) : null,
            el('div', { class: 'rc-row rc-center rc-abo-mark-row' },
                optRow('标记', Object.hasOwn(ABO_MARK_LABELS, set.mark) ? set.mark : 'none', ABO_MARK_LABELS, x => setAbo({ mark: x }), 'rc-abo-mark'),
                manual.mark === true ? autoBtn('mark', '标记') : null)));
        // 月经：默认关；开启后按这份档案的常规经期设置单独推算，与 ABO 阶段可以重合
        out.push(el('div', { class: 'rc-card rc-abo-menses' },
            toggle('同时有月经', withPeriod, v => setAbo({ withPeriod: v })),
            withPeriod ? [anchorPicker(c),
                el('div', { class: 'rc-row' },
                    field('周期(天)', el('input', { class: 'rc-input', type: 'number', min: '14', max: '90', inputmode: 'numeric', value: c.length ?? 28, onchange: e => setC({ length: clampNum(e.target.value, 14, 90, 28) }) })),
                    field('经期(天)', el('input', { class: 'rc-input', type: 'number', min: '1', max: '14', inputmode: 'numeric', value: c.periodLength ?? 5, onchange: e => setC({ periodLength: clampNum(e.target.value, 1, 14, 5) }) })))] : null));
        out.push(cycleTell(c));
        if (postpartum) return out;
        if (prof && stages.length) out.push(aboStagesCard(role, prof, live, c));
        out.push(pregCard(c, preg, story, true));
        return out;
    }
    // 抑制剂：从剧情今天起生效，可填持续天数；生效中可停止；手动改过可恢复自动
    function aboSuppressBlock(set, a, manual, story) {
        const on = a.suppressed === true;
        const dflt = Number.isInteger(set.suppressant?.days) && set.suppressant.days > 0 ? set.suppressant.days : 1;
        const status = on ? '生效中' : '未用';
        return el('div', { class: 'rc-abo-sup' },
            el('div', { class: 'rc-row rc-center rc-abo-sup-row' },
                el('span', { class: 'rc-field-label', text: '抑制剂' }),
                el('span', { class: 'rc-abo-sup-state', role: 'status', text: status }),
                on ? btn('停止', () => setAbo({ suppressant: null }), 'rc-ghost', '停止抑制剂') : [
                    labeled(el('input', { class: 'rc-input rc-num rc-abo-sup-days', type: 'number', min: '1', max: '365', step: '1', inputmode: 'numeric', value: String(ui.aboSupDays ?? dflt),
                        oninput: e => { ui.aboSupDays = e.target.value; } }), '抑制剂天数'),
                    el('span', { class: 'rc-unit', 'aria-hidden': 'true', text: '天' }),
                    btn('今天起用', () => {
                        if (!story) { ui.msg = '先设日期'; refresh(); return; }
                        const n = clampNum(ui.aboSupDays ?? dflt, 1, 365, dflt);
                        ui.aboSupDays = undefined;
                        setAbo({ suppressant: { date: story, days: n } });
                    }, 'rc-ghost', '从今天起用抑制剂')],
                manual.suppressant === true ? autoBtn('suppressant', '抑制剂') : null));
    }
    // ABO 阶段：与常规、自定义周期一样直接平铺；名称、天数、强度、状态都可改；1–12 段，每段 1–365 天。
    // 有效阶段优先级：手填 > 角色卡设定 > 内置预设；手填后可一键清除，回到卡设（有卡设时）或预设
    function aboStagesCard(role, prof, live, c) {
        const stages = prof.stages;
        const firstDays = aboFirstDays(live, stages);
        let cur = -1;
        if (live?.phase === 'special' && Number.isFinite(live.day)) {
            let acc = 0;
            for (let i = 0; i < stages.length; i++) { acc += i === 0 ? firstDays : stages[i].days; if (live.day <= acc) { cur = i; break; } }
        }
        const preset = Array.isArray(cycleModule.ABO_PRESETS?.[role]?.stages) ? cycleModule.ABO_PRESETS[role].stages : null;
        const manual = aboManualStages(c, role), rule = aboRuleOf(c, role);
        // 没有卡设时与原来一样：手填与预设相同就不提供恢复
        const canRestore = manual && (!!rule || !preset || aboStageList(stages) !== aboStageList(preset));
        const first = str(stages[0]?.name) || '首阶段';
        // 来源一行：只在有卡设或本轮天数被剧情修正时出现；范围与推算天数分开写
        const ruleDays = rule ? aboRuleDays(rule) : '';
        const ruleText = ruleDays ? `${first} ${ruleDays}` : rule?.length != null ? `一轮 ${rule.length} 天` : '阶段';
        const src = [];
        if (rule && manual) src.push(`已手填；卡设${ruleText}`);
        else if (rule) src.push(`按卡设：${ruleText}` + (rule.days == null && ruleDays ? `，按 ${stages[0].days} 天推算` : ''));
        if (cur >= 0 && firstDays !== stages[0].days) src.push(`本轮${first}按剧情 ${firstDays} 天`);
        const edit = (i, k, v) => setAboStages(role, p => { if (p.stages[i]) p.stages[i][k] = v; return p; });
        const stageRow = (s, i) => el('div', { class: 'rc-stage' + (i === cur ? ' rc-cur' : ''), 'data-stage': String(i) },
            el('div', { class: 'rc-row rc-center rc-stage-row' },
                labeled(el('input', { class: 'rc-input rc-grow rc-stage-name', type: 'text', maxlength: '12', placeholder: preset?.[i]?.name || `阶段${i + 1}`, value: s.name,
                    onchange: e => {
                        const v = String(e.target.value || '').trim().slice(0, 12);
                        if (!v) { e.target.value = s.name; ui.msg = '阶段名称不能为空'; refresh(); return; }
                        if (v !== s.name) edit(i, 'name', v);
                    } }), '阶段名称'),
                labeled(el('input', { class: 'rc-input rc-num rc-stage-days', type: 'number', min: '1', max: String(STAGE_DAYS_MAX), step: '1', inputmode: 'numeric', value: s.days,
                    onchange: e => {
                        const v = clampNum(e.target.value, 1, STAGE_DAYS_MAX, s.days);
                        e.target.value = String(v);
                        if (v !== s.days) edit(i, 'days', v);
                    } }), '阶段天数'),
                el('span', { class: 'rc-unit', 'aria-hidden': 'true', text: '天' }),
                btn('×', () => setAboStages(role, p => { if (p.stages.length > 1) p.stages.splice(i, 1); return p; }), 'rc-icon', `删除${s.name}`, stages.length <= 1)),
            labeled(el('input', { class: 'rc-input rc-stage-intensity', type: 'text', maxlength: '12', placeholder: '强度，如：强烈', value: s.intensity || '',
                onchange: e => {
                    const v = String(e.target.value || '').trim().slice(0, 12);
                    if (v !== (s.intensity || '')) edit(i, 'intensity', v);
                } }), '阶段强度'),
            labeled(el('textarea', { class: 'rc-input rc-desc-input', rows: '2', maxlength: '160', placeholder: '这段时间的状态，可留空', value: s.description || '',
                onchange: e => {
                    const v = String(e.target.value || '').trim().slice(0, 160);
                    if (v !== (s.description || '')) edit(i, 'description', v);
                } }), '阶段描述'));
        const askKey = `abo:${role}`, ask = ui.specialAsk === askKey;
        // 恢复只清手填阶段（stages:'auto'）：有卡设回到跟随卡设，没有卡设即内置预设；起始日不动
        const restoreLabel = rule ? '恢复卡设' : '恢复预设';
        const reset = () => { ui.specialAsk = null; aboStagesAuto(role); };
        // 与自定义阶段同一张卡片样式，直接平铺可编辑，不折叠
        return el('div', { class: 'rc-card rc-phases rc-abo-phases', 'data-role': role },
            el('div', { class: 'rc-row rc-center rc-between' },
                el('b', { text: '阶段' }),
                el('small', { class: 'rc-hint', text: `一轮 ${prof.length} 天` })),
            el('div', { class: 'rc-abo-stages', 'data-role': role },
                src.length ? el('small', { class: 'rc-hint rc-abo-src', text: src.join('；') + '。' }) : null,
                stages.map(stageRow),
                el('div', { class: 'rc-row rc-center rc-between rc-stage-acts' },
                    btn('＋ 添加阶段', () => setAboStages(role, p => { if (p.stages.length < STAGE_MAX) p.stages.push({ name: `阶段${p.stages.length + 1}`, days: 3, description: '', intensity: '' }); return p; }), 'rc-ghost', null, stages.length >= STAGE_MAX),
                    canRestore && !ask ? btn(restoreLabel, () => { ui.specialAsk = askKey; refresh(); }, 'rc-link', rule ? '阶段恢复跟随卡设' : '恢复预设阶段') : null),
                ask && canRestore ? el('div', { class: 'rc-confirm', role: 'group', 'aria-label': `确认${restoreLabel}` },
                    el('span', { text: rule ? '清除手填阶段，改回跟随角色卡设定？起始日不变。' : '把阶段换回预设？起始日不变。' }),
                    el('div', { class: 'rc-row rc-end' },
                        btn('取消', () => { ui.specialAsk = null; refresh(); }, 'rc-ghost'),
                        btn('恢复', reset, 'rc-primary'))) : null,
                infoText('阶段设置', `每段 1–${STAGE_DAYS_MAX} 天，最多 ${STAGE_MAX} 段。`, 'abo-stages')));
    }
    // 验孕棒结果只属于点击时的聊天、剧情日与档案；换日、换聊天、换档案、改设置或结束后不再显示
    const pregResultNow = () => (ui.pregResult && ui.pregResult.scope === ui.wxScope && ui.pregResult.date === (state?.storyDate ?? null)
        && (ui.pregResult.owner ?? 'user') === ownerOf(state) ? ui.pregResult : null);
    // 去日历页设剧情日：手动模式直接展开年月日输入；自动模式不擅自锁定，只提示先点“手动”
    function goStory() {
        ui.tab = 'calendar'; ui.msg = ''; ui.pregReg = null; ui.pregEnd = false;
        if (storyMode() === 'manual') openStoryPick();
        else { ui.storyPick = null; ui.storyAsk = true; }
        refresh();
    }
    // 登记/校准入口按钮；宿主没有登记接口时不出现。一行同时有月份与周天：确切周天预填周天（月份为约数），只有月数预填月份（周天为约数）
    const monthsApi = () => typeof api.registerPregnancyMonths === 'function';
    const weeksApi = () => typeof api.registerPregnancy === 'function';
    // 验孕棒：小试纸画面，对照线先出现，结果线随后慢慢显出（淡淡一条或清楚一条）
    function pregStick(line) {
        return el('span', { class: 'rc-stick', 'data-line': line, 'aria-hidden': 'true' },
            el('span', { class: 'rc-stick-win' }, el('i', { class: 'rc-stick-c' }), el('i', { class: 'rc-stick-t' })));
    }
    // 试纸只在刚测完的那一下慢慢显线（测完后紧跟的几次重绘算同一次）；之后再刷新直接显示结果
    const fresh = pr => Number.isFinite(pr?.at) && Date.now() - pr.at < 400;
    // 试纸结果的大白话：宿主已经确认受孕时，浅线也不再写成“可能”。
    const LINE_READ = { none: ['一条线', '未怀孕'], faint: ['浅两条线', '已怀孕'], clear: ['两条线', '已怀孕'] };
    // 结果日期只在当前档案的可见判定详情里确有同日记录时可点；否则保持纯文本，避免假入口。
    const visiblePregDay = (pd, date) => (pd?.status === 'ok' || pd?.status === 'no-record') && Array.isArray(pd.days) && pd.days.some(d => d?.date === date);
    function pregOutcomeDate(date, pd) {
        const label = toDays(date) != null ? shortDate(date) : '';
        if (!label) return null;
        return visiblePregDay(pd, date) ? btn(label, () => goCyclePreg(date), 'rc-link rc-preg-out-date', `查看${label}的判定`)
            : el('span', { class: 'rc-preg-out-date-text', text: label });
    }
    // 验孕结果：一行结论，下面一行写日期。暂无记录 / 有记录未判定 / 一条线 / 已怀孕暂测不出 / 浅两条线 / 两条线
    function pregOutcome(pr, story, pd) {
        if (!pr) return null;
        let text = '暂未怀孕', line = null, when = null, action = null;
        const day = d => (toDays(d) != null ? shortDate(d) : '');
        if (!pr.eligible && (pr.reason === 'no-date' || pr.reason === 'invalid-opportunity')) text = '先设日期';
        else if (pr.reason === 'no-record') {
            text = '暂无亲密记录';
            when = ['近 12 周没有记录。'];
            if (toDays(story) != null && pd?.status !== 'record-off') action = btn('去月历补记', () => goCalendar(story), 'rc-link rc-preg-add-link');
        }
        else if (pr.reason === 'unjudged') { text = '有记录，未判定'; when = [`最近一次 ${day(pr.lastDate)}，可能未见明确受孕机会、当时未开启怀孕或无法确定对象，不补判。`]; }
        else if (pr.reason === 'too-early' && toDays(pr.testableDate) != null) {
            const left = story ? diffDays(pr.testableDate, story) : null;
            text = left > 0 ? `太早了，再过${left}天能测（${shortDate(pr.testableDate)}）` : '太早了，过几天再测';
        } else if (pr.reason === 'conceived' && !LINE_READ[pr.line]) text = '已怀孕，暂测不出';
        else if (pr.eligible && LINE_READ[pr.line]) line = pr.line;
        if (pr.reason === 'conceived') {
            const conceived = pregOutcomeDate(pr.conceivedDate, pd);
            const dates = [day(pr.testableDate) ? `${day(pr.testableDate)} 起可测出浅两条线` : '', day(pr.clearDate) ? `${day(pr.clearDate)} 起两条线` : ''].filter(Boolean).join('，');
            when = [conceived ? ['受孕日 ', conceived, dates ? '；' : '。'] : null, dates ? `${dates}。` : null];
        } else if (pr.reason === 'negative' && day(pr.lastDate)) {
            const judged = pregOutcomeDate(pr.lastDate, pd);
            const later = story && toDays(pr.testableDate) != null && diffDays(pr.testableDate, story) > 0;
            when = ['截至 ', judged || day(pr.lastDate), ' 判定未怀孕', later ? `；${day(pr.testableDate)} 起结果可靠` : '', '。'];
        }
        const anim = line && fresh(pr);
        return el('div', { class: 'rc-preg-out' + (line ? ' rc-preg-tested' : '') + (anim ? ' rc-anim' : '') },
            line ? pregStick(line) : null,
            el('div', { class: 'rc-preg-read' },
                el('span', { class: 'rc-preg-result', role: 'status', text: line ? LINE_READ[line][0] : text }),
                line ? el('small', { class: 'rc-hint rc-preg-meaning', text: LINE_READ[line][1] }) : null,
                when ? el('small', { class: 'rc-hint rc-preg-when' }, when) : null,
                action));
    }
    function pregRegBtn(label, cur = null, cls = 'rc-ghost') {
        if (!weeksApi() && !monthsApi()) return null;
        return btn(label, () => {
            const a = cur ? pregAge(cur) : { kind: 'unknown' };
            const r = { src: null, mo: '', w: '', d: '', half: '' };
            if (a.kind === 'exact' && weeksApi()) {
                Object.assign(r, { src: 'week', w: String(a.weeks), d: String(a.days) });
                r.mo = a.months >= 1 && Number.isInteger(a.months) ? String(a.months) : approxRegMonths(a.weeks, a.days);
            } else if (a.kind === 'months' && a.months >= 1 && Number.isInteger(a.months) && monthsApi()) {
                Object.assign(r, { src: 'month', mo: String(a.months) }, approxRegWeeks(a.months));
            } else if (a.kind === 'months' && !Number.isInteger(a.months)) r.half = monthText(a); // 半月（如 4.5）不预填、不取整
            // 无改动保存只关闭，不重新登记：不把精确记录降为约数，也不覆盖旧记录的起算日
            r.init = { src: r.src, mo: r.mo, w: r.w, d: r.d };
            ui.pregReg = r;
            ui.pregEnd = false; refresh();
        }, cls);
    }
    // 联动换算只作提示：月→周天与 cycle.js 的约数一致；周天→月与档案的约月一致。自动得出的一侧不当作登记值
    function approxRegWeeks(months) {
        const total = Math.round(months * 365.2425 / 12);
        return { w: String(Math.floor(total / 7)), d: String(total % 7) };
    }
    function approxRegMonths(weeks, days) { return String(Math.max(1, Math.round((weeks * 7 + days) / 30.44))); }
    // 按剧情今天登记或校准：一行“孕[月]个月（[周]周[天]天）”，填哪一侧就按哪一侧登记，另一侧自动换算并标“约”；没有剧情日先引导去设
    function pregRegBlock(story, label, cur = null) {
        if (!weeksApi() && !monthsApi()) return null;
        const r = ui.pregReg;
        if (!r) return el('div', { class: 'rc-row rc-preg-reg-entry' }, pregRegBtn(label, cur));
        const close = () => { ui.pregReg = null; refresh(); };
        if (!story) {
            return el('div', { class: 'rc-preg-reg' },
                el('small', { class: 'rc-hint', text: '孕期从今天算起，先设日期。' }),
                el('div', { class: 'rc-row rc-end' },
                    btn('取消', close, 'rc-ghost'),
                    btn('去设日期', goStory, 'rc-primary')));
        }
        // 旧宿主只有一种接口：只露那一侧，不联动
        const hasMo = monthsApi(), hasWk = weeksApi(), both = hasMo && hasWk;
        if (!hasMo) r.src = r.w || r.d ? 'week' : null;
        if (!hasWk) r.src = r.mo ? 'month' : null;
        const hintText = () => r.src === 'month' ? (both ? '按月份登记，周天为约数，不推预产期。' : '按月份登记，不推预产期。')
            : r.src === 'week' ? (both ? '按周天登记，月份为约数。' : '按周天登记。')
            : both ? '填月份或周天，另一侧自动换算。' : hasMo ? '填孕几个月。' : '填孕几周几天。';
        const inputs = {};
        const moMark = el('span', { class: 'rc-unit rc-preg-mark', text: '孕' });
        const wkMark = el('span', { class: 'rc-unit rc-preg-mark', text: '（' });
        const hint = el('small', { class: 'rc-hint rc-preg-src' });
        const block = el('div', { class: 'rc-preg-reg' });
        // 只改标记与另一侧的值，不整页刷新，输入焦点不丢
        const paint = () => {
            block.setAttribute('data-src', r.src || 'none');
            moMark.textContent = r.src === 'week' && both ? '约孕' : '孕';
            wkMark.textContent = r.src === 'month' && both ? '（约' : '（';
            for (const [k, n] of Object.entries(inputs)) {
                const auto = both && r.src && (k === 'mo' ? r.src === 'week' : r.src === 'month');
                n.className = 'rc-input rc-num' + (auto ? ' rc-preg-auto' : '');
                if (n.value !== (r[k] ?? '')) n.value = r[k] ?? '';
            }
            hint.textContent = hintText();
        };
        const link = side => {
            if (!both) return;
            if (side === 'month') {
                const m = String(r.mo ?? '').trim();
                r.src = m ? 'month' : null;
                Object.assign(r, /^\d+$/.test(m) && +m >= 1 && +m <= 10 ? approxRegWeeks(+m) : { w: '', d: '' });
            } else {
                const w = String(r.w ?? '').trim(), d = String(r.d ?? '').trim() || '0';
                r.src = w || String(r.d ?? '').trim() ? 'week' : null;
                r.mo = /^\d+$/.test(w) && +w >= 2 && /^\d$/.test(d) && +d <= 6 ? approxRegMonths(+w, +d) : '';
            }
        };
        // 孕月：输入带小数点（如 4.5）时原样保留并在登记时拒绝，不剥成 45、也不悄悄取整
        const num = (k, name, max) => inputs[k] = el('input', { class: 'rc-input rc-num', type: 'text', inputmode: 'numeric', maxlength: String(k === 'mo' ? max + 2 : max), 'aria-label': name, value: r[k] ?? '',
            oninput: e => {
                const raw = String(e.target.value ?? '');
                const v = k === 'mo' && /[.．。,，]/.test(raw) ? raw.slice(0, max + 2) : raw.replace(/\D/g, '').slice(0, max);
                if (v !== e.target.value) e.target.value = v;
                r[k] = v; r.touched = true;
                if (!hasMo) r.src = r.w || r.d ? 'week' : null;
                else if (!hasWk) r.src = r.mo ? 'month' : null;
                else link(k === 'mo' ? 'month' : 'week');
                paint();
            } });
        const save = () => {
            const i = r.init || {};
            // 未改动：照原样关闭，不重新登记
            if (r.src && r.src === i.src && (r.src === 'month' ? String(r.mo) === String(i.mo) : String(r.w) === String(i.w) && (String(r.d).trim() || '0') === (String(i.d).trim() || '0'))) { close(); return; }
            if (r.src === 'month') {
                const m = String(r.mo ?? '').trim();
                const months = /^\d+$/.test(m) ? +m : NaN;
                if (!Number.isInteger(months) || months < 1 || months > 10) { ui.msg = /[.．。,，]/.test(m) ? (hasWk ? '月数请填 1 到 10 的整数；半个月请填周天' : '月数请填 1 到 10 的整数') : '月数 1 到 10'; refresh(); return; }
                actC(async () => { await api.registerPregnancyMonths(months); ui.pregReg = null; ui.pregResult = null; }, '已登记');
                return;
            }
            if (r.src !== 'week') { ui.msg = hasMo && hasWk ? '填孕几个月，或孕几周几天' : hasMo ? '月数 1 到 10' : '孕周至少 2，天数 0 到 6'; refresh(); return; }
            const w = String(r.w ?? '').trim(), d = String(r.d ?? '').trim() || '0';
            const weeks = /^\d+$/.test(w) ? +w : NaN, days = /^\d+$/.test(d) ? +d : NaN;
            if (!Number.isInteger(weeks) || weeks < 2 || !Number.isInteger(days) || days > 6) { ui.msg = '孕周至少 2，天数 0 到 6'; refresh(); return; }
            actC(async () => { await api.registerPregnancy(weeks, days); ui.pregReg = null; ui.pregResult = null; }, '已登记');
        };
        for (const kid of [
            el('div', { class: 'rc-row rc-center rc-preg-reg-row' },
                el('span', { class: 'rc-field-label', text: `${shortDate(story)}是` }),
                el('span', { class: 'rc-preg-age' },
                    hasMo ? [moMark, num('mo', '孕月', 2), el('span', { class: 'rc-unit', text: '个月' })] : null,
                    hasWk ? [hasMo ? wkMark : null, num('w', '孕周', 2), el('span', { class: 'rc-unit', text: '周' }), num('d', '天数', 1), el('span', { class: 'rc-unit', text: hasMo ? '天）' : '天' })] : null)),
            hint,
            r.half ? el('small', { class: 'rc-hint rc-preg-half', text: `现在是${r.half}；月份只能填整数${hasWk ? '，也可填周天' : ''}。` }) : null,
            el('div', { class: 'rc-row rc-end' },
                btn('取消', close, 'rc-ghost'),
                btn('登记', save, 'rc-primary'))]) if (kid) block.appendChild(kid);
        paint();
        return block;
    }
    // 孕期档案：顶部一眼见阶段、周天、预产期与状态；经期、排卵、概率、验孕棒等无关表单不显示
    function renderPregnancy(c, preg, p, story) {
        const out = [];
        const setPreg = patch => setC({ pregnancy: { ...preg, probability: pregProb(preg), ...patch } });
        const stage = stageOf(p);
        if (p) {
            const pr = pregResultNow();
            // 刚用验孕棒测出：档案顶部显示试纸和“两条线”；旧宿主没有受孕日时按剧情今天比对
            const hit = !!(pr?.eligible && pr.conceived && preg.conceivedDate && preg.conceivedDate === (pr.conceivedDate || pr.date));
            const hitText = pr?.line === 'faint' ? '淡淡两条线 · 怀上了' : pr?.line === 'clear' ? '两条线 · 怀孕了' : '已怀孕';
            const hitLine = hit && (pr.line === 'faint' || pr.line === 'clear') ? pr.line : null;
            const hitAnim = !!hitLine && fresh(pr);
            // 预产期只在孕龄精确时显示，不由月份或未知孕龄推出
            const due = pregExact(p) && toDays(p.dueDate) != null ? p.dueDate : '';
            const left = due && story ? diffDays(due, story) : null;
            const dueText = due ? `预产期 ${derivedDate(due)}${left > 0 ? ` · 还有${left}天` : left === 0 ? ' · 就是今天' : ''}` : '';
            const age = pregAge(p);
            // 上帝视角：刚怀上、剧情里还测不出时，写明剧情里哪天能测出（只给玩家看）
            const cd = toDays(preg.conceivedDate) != null && !preg.registration ? toDays(preg.conceivedDate) : null;
            const sd = toDays(story);
            const testWhen = cd != null && sd != null && sd < cd + 14
                ? (sd < cd + 10 ? `${shortDate(fromDays(cd + 10))} 起可测出浅两条线，${shortDate(fromDays(cd + 14))} 起两条线。`
                    : `${shortDate(fromDays(cd + 14))} 起显示两条线。`) : '';
            out.push(el('div', { class: 'rc-card rc-sum rc-preg-sum', 'data-stage': stage || '', 'data-age': age.kind },
                el('div', { class: 'rc-row rc-center rc-between rc-preg-head' },
                    el('span', { class: 'rc-preg-stage', text: stageNameOf(p) || '孕期' }),
                    hit ? el('span', { class: 'rc-preg-hit' + (hitAnim ? ' rc-anim' : '') }, hitLine ? pregStick(hitLine) : null,
                        el('span', { class: 'rc-preg-result', role: 'status', text: hitText })) : null),
                el('div', { class: 'rc-big', text: pregAgeText(p) }),
                dueText ? el('div', { class: 'rc-cycle-line', text: dueText }) : null,
                testWhen ? el('small', { class: 'rc-hint rc-preg-when', text: testWhen }) : null,
                str(p.description) ? el('div', { class: 'rc-preg-desc', text: str(p.description) }) : null,
                // 宝宝的变化：单独一行淡色小字，跟随阶段
                str(p.baby) ? el('div', { class: 'rc-preg-baby' }, el('span', { class: 'rc-preg-baby-k', text: '宝宝' }), el('span', { text: str(p.baby) })) : null,
                // 只识别到年份季节等、缺完整日期：宿主给的是最近一次进度，不当作今天
                p.lastKnown === true ? el('small', { class: 'rc-hint rc-preg-last', text: '还缺完整日期，显示上次记录。' }) : null,
                p.lastKnown === true && !story ? el('div', { class: 'rc-row' }, btn('去设日期', goStory, 'rc-ghost')) : null,
                // 过了预产期：轻轻问一句，不替玩家决定；“还没有”这次打开不再问
                due && left < 0 && typeof api.endPregnancy === 'function' && ui.dueLater !== due ? el('div', { class: 'rc-preg-overdue', role: 'group', 'aria-label': '预产期过了' },
                    el('span', { class: 'rc-preg-result', text: `预产期过了${-left}天，宝宝出生了吗？` }),
                    el('div', { class: 'rc-row rc-end' },
                        btn('还没有', () => { ui.dueLater = due; refresh(); }, 'rc-ghost'),
                        btn('出生了', () => actC(async () => { ui.pregResult = null; await api.endPregnancy('birth'); }, '宝宝出生了'), 'rc-primary'))) : null,
                // 上帝视角：安排好的孕期意外提前写出日子，角色不知道；不想要可以撤销
                toDays(preg.lossPlan?.date) != null ? el('div', { class: 'rc-preg-lossplan', role: 'status' },
                    el('small', { class: 'rc-hint rc-warn', text: `这一胎会在${derivedDate(preg.lossPlan.date)}发生意外（角色不知道）。` }),
                    typeof api.dismissPregnancyLoss === 'function' ? btn('撤销这次意外', () => actC(async () => { await api.dismissPregnancyLoss(); }, '已撤销这次意外'), 'rc-link') : null) : null));
        } else if (preg.story && !preg.registration && !preg.conceivedDate) {
            // 剧情里已孕但还没有剧情日：照样显示已怀孕，不催填孕周
            out.push(el('div', { class: 'rc-card rc-preg-sum', 'data-age': 'unknown' },
                el('div', { class: 'rc-preg-stage', text: '孕期' }),
                el('div', { class: 'rc-big', text: '已怀孕' }),
                !story ? el('div', { class: 'rc-row' }, btn('去设日期', goStory, 'rc-ghost')) : null));
        } else {
            // 已有孕期记录但推不出孕期：缺剧情日，或剧情日回到了登记之前
            out.push(el('div', { class: 'rc-card rc-preg-sum' },
                el('div', { class: 'rc-preg-stage', text: '孕期' }),
                el('small', { class: 'rc-hint', text: story ? '这个日期还推不出孕期，回到登记之后的日子即可显示。' : '先设日期，才能推算孕期。' }),
                !story ? el('div', { class: 'rc-row' }, btn('去设日期', goStory, 'rc-ghost')) : null));
        }

        // 记录：受孕日（只有确有其日才写）、校准、结束孕期（需确认）
        // 出生（需有效孕期）与撤销（无日期也可）分开；旧宿主没有 endPregnancy 时只能撤销
        const hasEnd = typeof api.endPregnancy === 'function';
        const end = kind => actC(async () => {
            ui.pregResult = null; ui.pregEnd = false; ui.pregReg = null;
            if (hasEnd) await api.endPregnancy(kind);
            else await api.updateCycle({ pregnancy: { ...preg, conceivedDate: null } });
        }, kind === 'birth' ? '宝宝出生了' : kind === 'loss' ? '已记下' : '已撤销孕期');
        const lact = p ? lactationBlock(c, true) : null;
        const pd = pregDetailsSafe();
        const conceivedVisible = !!preg.conceivedDate && visiblePregDay(pd, preg.conceivedDate);
        // 出生须有剧情日；无日期只能撤销
        const canBirth = !!(p && story && hasEnd);
        // 孕期记录与泌乳并排一行；泌乳开后才出现开始孕月与状态
        out.push(el('div', { class: 'rc-card rc-preg' },
            el('div', { class: 'rc-toggles rc-preg-switches' },
                toggle('孕期记录', !!preg.enabled, v => setPreg({ enabled: v })),
                lact ? lact.sw : null),
            lact ? lact.body : null,
            preg.conceivedDate ? el('div', { class: 'rc-preg-on' }, '受孕 ', conceivedVisible
                ? btn(derivedDate(preg.conceivedDate) || preg.conceivedDate, () => goCyclePreg(preg.conceivedDate), 'rc-link rc-preg-conceived-link', `查看${shortDate(preg.conceivedDate)}的判定`)
                : el('span', { text: derivedDate(preg.conceivedDate) || preg.conceivedDate })) : null,
            pd?.days?.length && ui.folds.has('preg-intimacy') ? pregJudgements(pd) : null,
            ui.pregEnd
                ? el('div', { class: 'rc-confirm rc-preg-end', role: 'group', 'aria-label': '结束孕期' },
                    el('span', { text: canBirth ? '宝宝出生了、意外失去了宝宝，还是撤销这次孕期？撤销会当作没有怀过。' : '撤销后当作没有怀过，周期恢复推算。' }),
                    el('div', { class: 'rc-row rc-end' },
                        btn('取消', () => { ui.pregEnd = false; refresh(); }, 'rc-ghost'),
                        btn('撤销孕期', () => end('cancel'), 'rc-danger'),
                        canBirth ? btn('意外失去了宝宝', () => end('loss'), 'rc-ghost') : null,
                        canBirth ? btn('宝宝出生了', () => end('birth'), 'rc-primary') : null))
                : ui.pregReg ? pregRegBlock(story, '校准孕期')
                    : el('div', { class: 'rc-row rc-end rc-preg-acts' },
                        story && (p || preg.story) ? pregRegBlock(story, '校准孕期', p) : null,
                        btn('结束孕期', () => { ui.pregEnd = true; ui.pregReg = null; refresh(); }, 'rc-danger'))));

        // 已孕：谁先发现收在“怎么告诉角色”里，只露当前值，点开再改
        out.push(cycleTell(c, discoveryPick(c)));

        // 三个阶段的状态：当前阶段排在原位并标出；非空自定义原样，缺失或空白填默认
        const saved = preg.stageDescriptions && typeof preg.stageDescriptions === 'object' ? preg.stageDescriptions : {};
        const descOf = k => (typeof saved[k] === 'string' && saved[k].trim() ? saved[k] : (DEFAULT_PREGNANCY_DESCRIPTIONS?.[k] || ''));
        out.push(el('div', { class: 'rc-card rc-phases rc-preg-stages' },
            el('b', { text: '阶段状态' }),
            Object.entries(PREG_STAGES).map(([k, name]) => el('div', { class: 'rc-phase rc-phase-edit' + (k === stage ? ' rc-cur' : ''), 'data-stage': k },
                el('span', { class: 'rc-field-label rc-stage-name', text: name }),
                el('textarea', { class: 'rc-input rc-desc-input', rows: '2', maxlength: '160', 'aria-label': `${name}状态`, placeholder: '留空用默认', value: descOf(k),
                    onchange: e => {
                        const t = String(e.target.value || '').trim();
                        const next = { ...saved };
                        if (t && t !== DEFAULT_PREGNANCY_DESCRIPTIONS?.[k]) next[k] = t; else delete next[k];
                        setPreg({ stageDescriptions: next });
                    } })))));
        // 孕期里也能改自定义与 ABO 的周期阶段：收成一行，点开就是同一张阶段卡
        const kind = pageKind(c);
        let cycleStages = null;
        if (kind === 'abo') {
            const role = aboRoleOf(c, state?.cycleInfo, ownerOf(state));
            if (role !== 'beta') { const prof = aboProfileOf(c, role); if (prof?.stages?.length) cycleStages = aboStagesCard(role, prof, null, c); }
        } else if (kind !== 'regular') {
            const prof = specialOf(c, kind);
            if (prof) cycleStages = specialStagesCard(c, kind, prof, -1, preg);
        }
        if (cycleStages) out.push(el('div', { class: 'rc-card rc-preg-cycle' }, rowFold('preg-cycle-stages', '周期阶段', '', false, cycleStages)));
        // 孕期里也能改孕期意外的开关、概率和经过
        out.push(el('div', { class: 'rc-card rc-preg-cycle rc-preg-lossfold' }, lossFold(preg, setPreg)));
        return out;
    }
    // 谁先发现：内嵌单选；自定义时一行可编辑，失焦保存
    // 谁先发现：内嵌单选；每次只露当前选项的一句，可直接改，清空恢复默认；随机不露框，从四句里选
    const DISCOVERY_KEYS = ['self', 'partner', 'friend', 'accident'];
    // 界面只露这三个按钮；老存档的 random/friend/accident/known 仍按原键保留显示，不渲染时改写
    const VISIBLE_DISCOVERY_KEYS = ['self', 'partner', 'custom'];
    const CUSTOM_DISCOVERY_PLACEHOLDER = '如朋友告知、意外察觉';
    const CUSTOM_DISCOVERY_HINT = '填写谁先发现，留空则不安排发现线索。';
    const discoveryOf = c => (Object.hasOwn(DISCOVERY_LABELS, c.discovery) ? c.discovery : 'self');
    // 泌乳：宿主 cycle.lactation.available 决定是否出现；关着时只有开关；开后一条状态，留空恢复本阶段默认
    // inline（孕期）：返回 { sw, body }，开关与孕期记录并排，body 含开始孕月；产后为独立卡片，不要开始孕月
    const LACT_MONTH_HINT = '开始孕月请填 0 到 10 的整数，0 表示立即生效。';
    function lactationBlock(c, inline = false) {
        const l = c.lactation && typeof c.lactation === 'object' ? c.lactation : null;
        if (!l || l.available !== true) return null;
        const on = l.enabled === true;
        const postpartum = l.postpartum === true;
        const pick = k => (typeof cycleModule[k] === 'string' ? cycleModule[k] : '');
        const dflt = (postpartum && pick('DEFAULT_POSTPARTUM_LACTATION_DESCRIPTION')) || pick('DEFAULT_LACTATION_DESCRIPTION');
        const saved = typeof l.description === 'string' ? l.description : '';
        const save = patch => setC({ lactation: { enabled: on, description: saved, ...patch } });
        const sw = toggle('泌乳', on, v => save({ enabled: v }));
        const text = on ? labeled(el('textarea', { class: 'rc-input rc-desc-input rc-lact-text', rows: '2', maxlength: '160', placeholder: dflt || '留空用默认', value: saved.trim() ? saved : dflt,
            onchange: e => {
                const t = String(e.target.value || '').trim().slice(0, 160);
                const next = !t || t === dflt ? '' : t;
                if (next !== saved.trim()) save({ description: next });
                else if (!t) e.target.value = dflt;
            } }), '泌乳状态') : null;
        if (!inline) return el('div', { class: 'rc-card rc-lactation' }, sw, text);
        if (!on) return { sw, body: null };
        // 新记录默认 4；旧的已开启记录没有该字段时按 0（立即）；是否已生效由宿主按剧情日计算
        const sm = Number.isInteger(l.startMonth) && l.startMonth >= 0 && l.startMonth <= 10 ? l.startMonth : 0;
        const month = el('input', { class: 'rc-input rc-num rc-lact-month', type: 'text', inputmode: 'numeric', maxlength: '2', 'aria-label': '开始孕月', value: String(sm),
            onchange: e => {
                const raw = String(e.target.value ?? '').trim();
                const n = /^\d{1,2}$/.test(raw) ? +raw : NaN;
                if (!Number.isInteger(n) || n < 0 || n > 10) { e.target.value = String(sm); ui.msg = LACT_MONTH_HINT; refresh(); return; }
                e.target.value = String(n);
                if (n !== sm) save({ startMonth: n });
            } });
        return { sw, body: el('div', { class: 'rc-lactation rc-lact-body' },
            el('div', { class: 'rc-row rc-center rc-lact-start' },
                el('span', { class: 'rc-field-label', text: '从孕' }), month, el('span', { class: 'rc-unit', text: '个月开始' })),
            el('small', { class: 'rc-hint rc-lact-hint', text: (l.active === false ? '还没到开始月，暂不生效；' : '') + '0 表示立即生效。' }),
            text) };
    }
    // 已孕：只露“谁先发现 · 当前值”，点当前值展开选项与可改的一句；选项不会自动改
    // “角色”一项按宿主 state.discoveryPartnerName 显示当前卡的角色名；只换显示与默认句开头，不写入存档。
    // 编辑角色档案时：本人是角色自己，另一方是玩家（宿主给玩家名，没有时写“玩家”），默认句用角色版，不套玩家版文案
    const partnerName = () => { const n = str(state?.discoveryPartnerName).trim(); return n || (isChar() ? '玩家' : '角色'); };
    const discLabels = () => ({ ...(isChar() ? CHAR_DISCOVERY_LABELS : DISCOVERY_LABELS), partner: partnerName() });
    const discDefault = k => {
        if (isChar()) { const t = cycleModule.CHARACTER_DISCOVERY_TEXTS?.[k]; return typeof t === 'string' ? t : ''; }
        const t = String(DEFAULT_DISCOVERY_TEXTS?.[k] || '');
        return k === 'partner' ? t.replace(/^(角色|对方)/, partnerName()) : t;
    };
    function discoveryPick(c) {
        const v = discoveryOf(c), open = ui.discOpen === true, labels = discLabels();
        const cur = btn(labels[v], () => { ui.discOpen = !open; refresh(); }, 'rc-plain-btn rc-discovery-cur', open ? '收起谁先发现' : '修改谁先发现');
        cur.setAttribute('aria-expanded', String(open));
        return el('div', { class: 'rc-discovery-pick' },
            el('div', { class: 'rc-row rc-center rc-discovery-line' }, el('span', { class: 'rc-field-label', text: '谁先发现' }), cur),
            open ? discoveryBlock(c, true) : null,
            discoveryTiming(c));
    }
    function discoveryTiming(c) {
        if (discoveryOf(c) === 'known') return null;
        const value = Number.isSafeInteger(c.discoveryDelayDays) && c.discoveryDelayDays >= 0 ? c.discoveryDelayDays : 10;
        const commit = n => { if (Number.isSafeInteger(n) && n >= 0 && n !== value) setC({ discoveryDelayDays: n }); };
        const input = el('input', { class: 'rc-input rc-num rc-num-tight', type: 'number', min: '0', step: '1', inputmode: 'numeric', 'aria-label': '最早察觉天数', value: String(value),
            onchange: e => { const raw = String(e.target.value || '').trim(), n = /^\d+$/.test(raw) ? Number(raw) : NaN; if (!Number.isSafeInteger(n) || n < 0) { e.target.value = String(value); ui.msg = '察觉天数请填非负整数。'; refresh(); return; } commit(n); } });
        const hint = '受孕满设定的天数后才可能察觉孕情，不一定当天发现。';
        return el('div', { class: 'rc-discovery-timing' },
            el('div', { class: 'rc-disc-delay-grid' },
                el('div', { class: 'rc-variation' },
                    el('span', {}, '最早察觉', el('span', { class: 'rc-disc-extra' }, ' 受孕满')),
                    btn('−', () => commit(value - 1), '', '减少察觉天数', value === 0),
                    input,
                    btn('+', () => commit(value + 1), '', '增加察觉天数', value === Number.MAX_SAFE_INTEGER),
                    el('span', {}, '天', el('span', { class: 'rc-disc-extra' }, '后'))),
                infoDot('最早察觉', () => el('small', { class: 'rc-hint', text: hint }), 'discovery')));
    }
    function discoveryBlock(c, bare = false) {
        const v = discoveryOf(c), labels = discLabels();
        const saved = c.discoveryTexts && typeof c.discoveryTexts === 'object' ? c.discoveryTexts : {};
        const dflt = discDefault;
        const textOf = k => (typeof saved[k] === 'string' && saved[k].trim() ? saved[k] : dflt(k));
        let box = null;
        if (v === 'custom') {
            const input = labeled(el('input', { class: 'rc-input rc-discovery-text', type: 'text', maxlength: '160', placeholder: CUSTOM_DISCOVERY_PLACEHOLDER,
                value: typeof c.discoveryText === 'string' ? c.discoveryText : '',
                onchange: e => { const t = String(e.target.value || '').trim(); if (t !== (c.discoveryText || '')) setC({ discoveryText: t }); } }), '自定义发现方式');
            box = el('div', { class: 'rc-row rc-center rc-discovery-custom' }, input,
                infoDot('自定义发现', () => el('small', { class: 'rc-hint', text: CUSTOM_DISCOVERY_HINT }), 'discovery-custom'));
        } else if (DISCOVERY_KEYS.includes(v)) {
            box = labeled(el('textarea', { class: 'rc-input rc-discovery-text rc-desc-input', rows: '2', maxlength: '160', placeholder: dflt(v), 'data-discovery': v, value: textOf(v),
                onchange: e => {
                    const t = String(e.target.value || '').trim();
                    const next = { ...saved };
                    if (t && t !== dflt(v)) next[v] = t; else delete next[v];
                    if (JSON.stringify(next) !== JSON.stringify(saved)) setC({ discoveryTexts: next });
                    else if (!t) e.target.value = dflt(v);
                } }), `${labels[v]}发现的方式`);
        }
        const pickWay = k => setC({ discovery: k });
        // 只把三个可见选项给选择器；老存档值不在其中时三键都不高亮，另给一行当前值说明
        const pickLabels = { self: labels.self, partner: labels.partner, custom: labels.custom };
        const seg = bare ? segPick(v, pickLabels, pickWay, '谁先发现', 'rc-disc-seg') : optRow('谁先发现', v, pickLabels, pickWay, 'rc-disc-opt');
        // 长角色名在窄屏省略，完整名放 title
        for (const b of seg.findAll ? seg.findAll(n => n.tagName === 'BUTTON') : seg.querySelectorAll?.('button') || []) b.setAttribute('title', b.textContent);
        const legacyNote = VISIBLE_DISCOVERY_KEYS.includes(v) ? null : el('span', { class: 'rc-disc-legacy', text: `当前仍为：${labels[v]}` });
        return el('div', { class: 'rc-discovery' },
            seg,
            legacyNote,
            box);
    }
    // 未怀孕：只有概率细调收起（判定方式与概率），默认收起
    function pregTune(body, value = '') {
        const d = rowFold('preg-tune', '概率', value, false, ...body);
        d.className += ' rc-preg-tune';
        return d;
    }

    // ---------- 设置页 ----------
    // 智能识别目标：酒馆当前模型、已保存连接、独立 API。选中项不存在时只提示，不悄悄改用主连接。
    function smartParts(s) {
        let listErr = '';
        const list = (fn, where) => {
            try { const v = fn(); return Array.isArray(v) ? v.filter(x => x && x.id) : []; } catch (err) { listErr = report(where, err); return []; }
        };
        const manage = ['listCustomConnections', 'saveCustomConnection', 'deleteCustomConnection'].every(k => typeof api[k] === 'function');
        const conns = typeof api.getConnections === 'function' ? list(() => api.getConnections(), '读取连接') : [];
        const customs = manage ? list(() => api.listCustomConnections(), '读取独立 API') : [];
        const customById = new Map(customs.map(x => [x.id, x]));
        const tavernOpts = [['', '酒馆当前模型']];
        const tavernSeen = new Set(['']);
        for (const c of conns) if (!customById.has(c.id) && !tavernSeen.has(c.id)) { tavernSeen.add(c.id); tavernOpts.push([c.id, String(c.name || c.id)]); }
        const customOpts = customs.map(c => [c.id, String(c.name || c.id)]);
        const sel = String(s.smartProfileId || '');
        const cur = customById.get(sel);
        const inCustom = customOpts.some(([id]) => id === sel), inTavern = tavernOpts.some(([id]) => id === sel);
        const source = cur || inCustom || sel.startsWith(CUSTOM_PREFIX) ? 'custom' : 'tavern';
        const seen = new Set([...tavernOpts, ...customOpts].map(([id]) => id));
        const missing = !seen.has(sel);
        let blocked = '';
        if (missing) blocked = '原选连接已不存在，请重新选择。不会自动改用酒馆主连接。';
        else if (cur && !cur.hasKey) blocked = `独立 API「${cur.name}」还没有密钥，请先编辑填写。`;
        const chosen = smartModelOf(s, sel);
        const target = sel === '' ? `酒馆当前模型${chosen ? `（模型 ${chosen}）` : ''}`
            : cur ? `独立 API「${cur.name}」（模型 ${chosen || cur.model}，地址 ${hostOf(cur.url)}）`
                : `已保存的连接「${new Map([...tavernOpts, ...customOpts]).get(sel)}」${chosen ? `（模型 ${chosen}）` : ''}`;
        return { tavernOpts, customOpts, sel, source, blocked, target, customs, manage, listErr, cur, chosen, missing };
    }
    // 智能识别失败的安全分类：只显示类别，不显示请求报错原文
    const smartErrorText = smartFailureText;
    const responseFailureReason = reason => ['emptyReply', 'reasoningOnly', 'filtered', 'truncated'].includes(reason);
    // 测试连接：发一段固定的合成短文，不带聊天；点着时再点无效，旧结果晚到不覆盖新结果
    let testSeq = 0;
    function invalidateSmartTest(redraw = false) {
        testSeq++;
        const had = !!ui.smartTest;
        ui.smartTest = null;
        if (redraw && had) refresh();
    }
    function smartTestBlock(enabled) {
        if (typeof api.testSmartConnection !== 'function') return null;
        const t = enabled ? ui.smartTest : null;
        const busy = t?.status === 'testing';
        const inline = busy ? '测试中…' : (t?.status === 'ok' || t?.status === 'format') ? '已连接' : '';
        const note = t?.status === 'format' ? '返回格式不对' : t?.status === 'stale' ? '设置已变化，结果作废'
            : t?.status !== 'failed' ? '' : t.reason === 'busy' ? '连接正忙，请稍后再试' : responseFailureReason(t.reason) ? smartErrorText(t.reason) : `连接失败：${smartErrorText(t.reason)}`;
        const b = btn('测试连接', () => {
            if (!enabled || ui.smartTest?.status === 'testing') return;
            const seq = ++testSeq;
            ui.smartTest = { status: 'testing' }; refresh();
            Promise.resolve().then(() => api.testSmartConnection()).then(r => r, () => ({ status: 'failed', reason: 'other' })).then(r => {
                if (ui.destroyed || seq !== testSeq) return;
                ui.smartTest = r?.status === 'busy' ? { status: 'failed', reason: 'busy' }
                    : { status: r?.status || 'failed', reason: typeof r?.reason === 'string' ? r.reason : 'other' };
                refresh();
            });
        }, 'rc-ghost rc-smart-test');
        if (busy || !enabled) { b.disabled = true; if (busy) b.setAttribute('aria-busy', 'true'); }
        else b.disabled = false; // 假 DOM 与浏览器都明确恢复可点击状态
        return el('div', { class: 'rc-smart-testrow' },
            el('div', { class: 'rc-row rc-center rc-smart-testline' },
                b,
                infoText('测试连接', '仅发一条示例消息，不会发送真实聊天内容，可能产生一次费用。', 'smart'),
                el('small', { class: 'rc-smart-test-cost', text: '可能计费' }),
                inline ? el('span', { class: 'rc-hint rc-smart-testres', role: note ? null : 'status', text: inline }) : null),
            note ? el('small', { class: 'rc-hint rc-warn rc-smart-testnote', role: 'status', text: note }) : null);
    }
    // 每个连接各自记住的识别模型；空值表示沿用连接自己的模型
    function smartModelOf(s, id) {
        const v = s?.smartModels && typeof s.smartModels === 'object' ? s.smartModels[id] : '';
        return typeof v === 'string' ? v.trim() : '';
    }
    function saveSmartModel(id, model) {
        invalidateSmartTest();
        return act(() => api.updateSettings({ smartModels: nextModels(id, model) }), '', { queue: true });
    }
    // 获取模型列表：结果按连接 id 存放，只显示当前所选连接的结果；旧请求晚到不会覆盖新请求
    let modelSeq = 0;
    const MODEL_TIMEOUT = 20000;
    function fetchModels(id) {
        if (typeof api.listModels !== 'function') return;
        const req = ++modelSeq;
        ui.models ??= {};
        ui.models[id] = { status: 'loading', models: [], partial: false, error: '', req, open: true, filter: '' };
        refresh();
        const mine = () => !ui.destroyed && ui.models?.[id]?.req === req && ui.models[id].status === 'loading';
        // 超时：显示可重试；晚到的结果按同一 req 仍可覆盖（只要用户没重新获取）
        let timer = setTimeout(() => {
            timer = null;
            if (!mine()) return;
            ui.models[id] = { ...ui.models[id], status: 'error', error: '等待超时' };
            refresh();
        }, MODEL_TIMEOUT);
        timer?.unref?.();
        Promise.resolve().then(() => api.listModels(id)).then(res => {
            if (ui.destroyed || ui.models?.[id]?.req !== req) return;
            const list = Array.isArray(res?.models) ? [...new Set(res.models.filter(m => typeof m === 'string' && m.trim()).map(m => m.trim()))] : [];
            ui.models[id] = { status: 'ok', models: list, partial: res?.partial === true, error: '', req, open: true, filter: '' };
        }, err => {
            if (ui.destroyed || ui.models?.[id]?.req !== req) return;
            globalThis.console?.warn?.('[潮汐月信] 获取模型失败', err);
            ui.models[id] = { status: 'error', models: [], partial: false, error: errText(err), req, open: false, filter: '' };
        }).finally(() => {
            if (timer) clearTimeout(timer);
            if (!ui.destroyed && ui.models?.[id]?.req === req) refresh();
        });
    }
    // 获取到的模型：按钮下方直接展开的可点列表（不用原生下拉），当前选中明显，限高滚动，多时可筛选
    function modelList(id, info, saved, fallback) {
        const names = [...info.models];
        if (saved && !names.includes(saved)) names.push(saved);
        const opts = [['', `沿用${fallback}`], ...names.map(m => [m, info.models.includes(m) ? m : `${m}（手填）`])];
        const choose = v => { delete ui.modelDrafts[id]; info.open = false; info.filter = ''; saveSmartModel(id, v); };
        const box = el('div', { class: 'rc-model-list', role: 'listbox', 'aria-label': '从列表选择模型' },
            opts.map(([v, t]) => {
                const on = v === saved;
                const b = el('button', { type: 'button', class: 'rc-btn rc-model-opt' + (on ? ' rc-on' : ''), role: 'option', 'aria-selected': String(on), value: v, title: t, text: (on ? '✓ ' : '') + t,
                    onclick: () => choose(v) });
                return b;
            }));
        // 筛选只隐藏不匹配项，不重建，输入框不丢焦点
        const apply = q => {
            const k = String(q || '').trim().toLowerCase();
            for (const b of box.children) b.hidden = !!k && !!b.value && !String(b.value).toLowerCase().includes(k);
        };
        const filter = names.length > 8 ? labeled(el('input', { class: 'rc-input rc-model-filter', type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: '筛选模型', value: info.filter || '',
            oninput: e => { info.filter = e.target.value; apply(info.filter); } }), '筛选模型') : null;
        if (info.filter) apply(info.filter);
        return el('div', { class: 'rc-model-pick' }, filter, box);
    }
    function modelBlock(smart, s) {
        const id = smart.sel;
        const saved = smartModelOf(s, id);
        ui.modelDrafts ??= {};
        const draft = Object.hasOwn(ui.modelDrafts, id) ? ui.modelDrafts[id] : saved;
        const info = ui.models?.[id] || null;
        const fallback = id === '' ? '酒馆当前模型' : smart.cur ? `连接默认（${smart.cur.model}）` : '该连接自己的模型';
        const canList = typeof api.listModels === 'function';
        const input = el('input', { class: 'rc-input rc-grow rc-model-input', type: 'text', maxlength: '200', autocomplete: 'off', spellcheck: 'false', 'aria-label': '识别模型',
            placeholder: `留空沿用${fallback}`, value: draft,
            oninput: e => {
                ui.modelDrafts[id] = e.target.value;
                invalidateSmartTest();
                const root = e.target.closest?.('.rc-smart');
                q(root, 'rc-smart-testres')?.remove?.();
                q(root, 'rc-smart-testnote')?.remove?.();
                const test = q(root, 'rc-smart-test');
                if (test) { test.disabled = true; test.setAttribute('title', '请先完成识别模型修改再测试'); }
            },
            onchange: e => { const v = e.target.value; invalidateSmartTest(); act(async () => { await api.updateSettings({ smartModels: nextModels(id, v) }); delete ui.modelDrafts[id]; }, '', { queue: true }); } });
        const ok = info?.status === 'ok';
        let status = null;
        if (info?.status === 'loading') status = el('small', { class: 'rc-hint', role: 'status', text: '正在获取模型列表…' });
        else if (info?.status === 'error') status = el('small', { class: 'rc-hint rc-warn', role: 'alert', text: `获取模型失败：${info.error}。可点“获取模型”重试，或直接手填模型名。` });
        else if (ok && !info.models.length) status = el('small', { class: 'rc-hint', role: 'status', text: '没有获取到更多模型。可点“获取模型”重试，或直接手填。' });
        else if (ok && info.models.length === 1) status = el('small', { class: 'rc-hint', role: 'status', text: '只获取到 1 个模型，没有更多。可重试或直接手填。' });
        else if (ok && info.partial) status = el('small', { class: 'rc-hint', role: 'status', text: '这个连接只能列出部分模型，没列出的可以手填。' });
        let list = null;
        if (ok && info.models.length) {
            list = info.open !== false ? modelList(id, info, saved, fallback)
                : btn(`从 ${info.models.length} 个模型中选择`, () => { info.open = true; refresh(); }, 'rc-link rc-model-more');
        }
        return el('div', { class: 'rc-field rc-smart-model' },
            el('span', { class: 'rc-field-label', text: '识别模型' }),
            el('div', { class: 'rc-row rc-smart-model-row' }, input,
                canList ? btn(info?.status === 'loading' ? '获取中…' : '获取模型', () => fetchModels(id), 'rc-ghost', '获取该连接支持的模型', info?.status === 'loading') : null),
            status, list);
    }
    function nextModels(id, model) {
        const next = { ...(S().smartModels && typeof S().smartModels === 'object' ? S().smartModels : {}) };
        const v = String(model ?? '').trim().slice(0, 200);
        if (v) next[id] = v; else delete next[id];
        return next;
    }
    function connEditor(d, old) {
        const touchCurrent = () => { if (d.id && S().smartProfileId === d.id) invalidateSmartTest(true); };
        const input = (label, key, attrs) => field(label, el('input', { class: 'rc-input', type: 'text', autocomplete: 'off', spellcheck: 'false', value: d[key] || '', oninput: e => { d[key] = e.target.value; touchCurrent(); }, ...attrs }));
        return el('div', { class: 'rc-card rc-edit' },
            input('名称', 'name', { maxlength: '40', placeholder: '自己起个名字' }),
            input('地址', 'url', { inputmode: 'url', placeholder: 'OpenAI 兼容接口地址' }),
            input('模型', 'model', { maxlength: '120', placeholder: '模型名' }),
            el('div', { class: 'rc-field' },
                el('span', { class: 'rc-field-label', text: '密钥' }),
                el('div', { class: 'rc-row rc-center' },
                    el('input', { class: 'rc-input rc-grow', type: d.show ? 'text' : 'password', autocomplete: 'new-password', spellcheck: 'false', 'aria-label': '密钥', value: d.key || '',
                        placeholder: old?.hasKey ? '留空沿用已存密钥；换地址须重填' : '填写密钥',
                        oninput: e => { d.key = e.target.value; touchCurrent(); } }),
                    btn(d.show ? '隐藏' : '显示', () => { d.show = !d.show; refresh(); }, 'rc-ghost', d.show ? '隐藏密钥' : '显示密钥'))),
            toggle('记住密钥', d.rememberKey !== false, v => { d.rememberKey = v; touchCurrent(); refresh(); },
                d.rememberKey !== false ? '密钥存在本浏览器，同一网站的其他脚本可以读取。' : '密钥只留在本页，刷新后需重填。'),
            el('div', { class: 'rc-row rc-end' },
                btn('取消', () => { ui.conn = null; refresh(); }, 'rc-ghost'),
                btn('保存', () => {
                    const name = String(d.name || '').trim(), url = String(d.url || '').trim(), model = String(d.model || '').trim();
                    if (!name || !url || !model) { ui.msg = '请填写名称、地址和模型'; refresh(); return; }
                    const payload = { name, url, model, rememberKey: d.rememberKey !== false };
                    if (d.id) payload.id = d.id;
                    const key = String(d.key || '').trim();
                    if (key) payload.key = key; // 空密钥不传：同地址由主程序沿用，换地址由主程序拒绝
                    touchCurrent();
                    act(async () => { await api.saveCustomConnection(payload); ui.conn = null; }, '已保存');
                }, 'rc-primary')));
    }
    function chooseSmartConnection(id) {
        invalidateSmartTest();
        return setS({ smartProfileId: id });
    }
    function customManager(smart) {
        const items = smart.customs.map(c => {
            if (ui.conn?.id === c.id) return connEditor(ui.conn, c);
            const keyText = c.hasKey ? '已存密钥' : (c.rememberKey === false ? '未填密钥（不记住，刷新后需重填）' : '未填密钥');
            return el('div', { class: 'rc-item' },
                el('div', { class: 'rc-grow' },
                    el('div', { class: 'rc-item-title' }, el('span', { text: c.name || c.id }),
                        smart.sel === c.id ? el('span', { class: 'rc-tag', text: '使用中' }) : null),
                    el('small', { class: 'rc-hint', text: [c.model, hostOf(c.url), keyText].filter(Boolean).join(' · ') })),
                smart.sel !== c.id ? btn('选用', () => chooseSmartConnection(c.id), 'rc-ghost') : null,
                pencilBtn(() => { if (smart.sel === c.id) invalidateSmartTest(); ui.conn = { id: c.id, name: c.name || '', url: c.url || '', model: c.model || '', key: '', rememberKey: c.rememberKey !== false, show: false }; ui.confirmConn = null; refresh(); }, '编辑连接', 'rc-conn-edit-btn'),
                ui.confirmConn === c.id
                    ? btn('确认删', () => { if (smart.sel === c.id) invalidateSmartTest(); act(async () => { await api.deleteCustomConnection(c.id); ui.confirmConn = null; }, '已删除'); }, 'rc-danger rc-confirm-del-conn', '确认删除连接')
                    : trashBtn(() => { if (smart.sel === c.id) invalidateSmartTest(); ui.confirmConn = c.id; refresh(); }, '删除', 'rc-conn-del-btn'));
        });
        return el('div', { class: 'rc-custom-manager' },
            items,
            ui.conn && !ui.conn.id ? connEditor(ui.conn, null) : null,
            !ui.conn ? btn('＋ 添加', () => { ui.conn = { name: '', url: '', model: '', key: '', rememberKey: true, show: false }; refresh(); }, 'rc-ghost') : null);
    }
    // 各项会不会发给角色：只认宿主真实结果（本次写入里有这段原文才算发送）
    function sendRows() {
        const s = S(), c = C(), ann = s.anniversaries || {};
        const globalOff = s.enabled === false ? '潮汐月信已停用' : s.injectEnabled === false ? '已暂停发给角色' : null;
        const preview = String(state?.preview || '');
        const noDate = toDays(state?.storyDate) == null;
        const cycleOff = s.cycleEnabled === false ? '周期已关闭' : null;
        // 双人档案：玩家、角色各一行，各查各的档案（不改编辑对象）；单人时与原来一样只看当前档案
        const cycleDefs = dual()
            ? ['user', 'character'].map(id => {
                const p = pOf(id) || {}, cy = p.cycle || {}, nm = profileName(id);
                return ['cycle', cy.mode ?? 'notice', cycleOff || (!profileOn(id, cy) ? `${nm}的周期未开启` : null), '暂无内容',
                    { owner: id, name: nm, cycle: cy, info: p.cycleInfo ?? null, suppressed: p.cycleSharingSuppressed === true }];
            })
            : [['cycle', c.mode ?? 'notice', cycleOff || (!profileOn('user', c) ? '周期已关闭' : null), '暂无内容',
                { cycle: c, info: state?.cycleInfo ?? null, suppressed: state?.cycleSharingSuppressed === true }]];
        const defs = [
            ['date', dateModeOf(s),
                s.timeEnabled === false ? '聊天日期已关闭' : null, '没有剧情日期'],
            ...cycleDefs,
            ['anniversaries', ann.mode ?? 'notice',
                s.calendarEnabled === false ? '纪念日已关闭' : ann.enabled !== true ? '已关闭纪念日的“告诉角色”' : null, '今天没有纪念日'],
            ['weather', s.weatherMode || 'notice',
                s.weatherEnabled === false ? '天候已关闭' : s.weatherInject === false ? '已关闭“告诉角色天候”' : null, '暂无天候内容'],
        ];
        return defs.map(([kind, mode, off, empty, who = {}]) => {
            let reason = globalOff || off;
            const view = reason ? null : promptView(kind, mode, who.owner);
            if (!reason && mode === 'off') reason = '“告诉角色日期”已关闭';
            if (!reason && mode === 'player') reason = kind === 'weather' ? '已关闭“告诉角色天候”' : kind === 'anniversaries' ? '已关闭纪念日的“告诉角色”' : '选了“不告诉”';
            // 天候不依赖日期；只有纪年原文或时刻时，日期项照样能发送；周期已写进本次内容（如没有剧情日的明确孕期）时照常算发送
            if (!reason && noDate && kind !== 'weather' && !(kind === 'date' && (dateLabel() || storyTime()))
                && !(kind === 'cycle' && view?.actual && preview.includes(String(view.actual)))) reason = '没有剧情日期';
            if (!reason && mode === 'custom' && !view?.template) reason = '自定义模板未填写';
            const actual = reason ? '' : String(view?.actual || '');
            // 疑似孕期（宿主 cycleSharingSuppressed）：普通阶段暂不发送，说明原因而不是“暂无内容”
            if (!reason && !actual && kind === 'cycle' && who.suppressed) reason = '疑似孕期，暂不发送';
            // 原文没出现在本次写入里：不算发送
            const stale = !!actual && !preview.includes(actual);
            return { kind, mode, view, actual, stale, sent: !!actual && !stale, reason: reason || (actual ? '' : empty), ...who };
        });
    }
    // 控制区下半部：随上面开关变化，常显；只列会发给角色的内容
    function sendView(rows) {
        const s = S();
        const items = s.enabled === false ? [] : sentProfile(rows);
        return el('div', { class: 'rc-sendview', 'aria-live': 'polite' },
            el('div', { class: 'rc-sub', text: '会发给角色' }),
            items.length ? profileView(items) : el('small', { class: 'rc-hint rc-none', text: '现在不发送任何内容。' }),
            guidanceBlock(items.length > 0));
    }
    // 共同叙事提示：全插件一条，放在预览末尾直接可改。settings.backgroundGuidance：缺省/null 用默认，'' 停用，其它为自定义；
    // state.backgroundGuidance 是本次实际附带的正文（空即本次没附带）。总发送关闭时不出现
    function guidanceBlock(hasItems) {
        const s = S();
        if (s.enabled === false || s.injectEnabled === false) return null;
        const raw = s.backgroundGuidance;
        const dflt = str(state?.defaultBackgroundGuidance);
        const on = raw !== '';
        const saved = typeof raw === 'string' && raw.trim() ? raw.trim() : dflt;
        // 关闭时宿主会把非空自定义存进 backgroundGuidanceSaved；重新打开时恢复它，没有则用默认（null）
        const back = typeof s.backgroundGuidanceSaved === 'string' && s.backgroundGuidanceSaved.trim() ? s.backgroundGuidanceSaved : null;
        const sw = toggle('共同叙事提示', on, v => { ui.bgDraft = undefined; ui.guideOpen = false; setS({ backgroundGuidance: v ? back : '' }); });
        sw.className += ' rc-guide-switch';
        if (!on) return el('div', { class: 'rc-guide', 'data-on': 'false' }, sw);
        const sentNow = str(state?.backgroundGuidance);
        const guideNoteText = sentNow ? '附在发送内容末尾一次。' : hasItems ? '本次未附带。' : '有内容发给角色时才附带。';
        // 默认只有开关和一行说明，点“修改”才在原位展开编辑框；收起不丢未保存的草稿
        const open = ui.guideOpen === true;
        const toggleEdit = pencilBtn(() => { ui.guideOpen = !open; refresh(); }, open ? '收起共同叙事提示' : '修改共同叙事提示', 'rc-guide-edit' + (open ? ' rc-on' : ''));
        toggleEdit.setAttribute('aria-expanded', String(open));
        const guideInfo = infoText('共同叙事提示', ['提示接在发给角色的背景后，“上方”指实际发送的背景。', guideNoteText], 'guidance');
        if (!open) {
            return el('div', { class: 'rc-guide', 'data-on': 'true' },
                el('div', { class: 'rc-row rc-center rc-between rc-guide-head' }, sw, guideInfo, toggleEdit));
        }
        const value = typeof ui.bgDraft === 'string' ? ui.bgDraft : saved;
        const same = v => String(v ?? '').trim() === saved;
        const revert = btn('撤销', () => { ui.bgDraft = undefined; refresh(); }, 'rc-link', '撤销未保存的修改');
        revert.hidden = same(value);
        const area = longTextArea({ class: 'rc-input rc-tpl rc-guide-text', rows: '4', maxlength: '300', placeholder: dflt || '留空即用默认', value,
            oninput: e => { ui.bgDraft = e.target.value; revert.hidden = same(e.target.value); } }, '共同叙事提示');
        const save = () => {
            const t = String(ui.bgDraft ?? value).trim();
            if (same(t)) { ui.bgDraft = undefined; ui.msg = '没有改动'; refresh(); return; }
            // 留空或与默认相同即恢复默认（null）；停用请用上面的开关
            act(async () => { await api.updateSettings({ backgroundGuidance: !t || t === dflt ? null : t }); ui.bgDraft = undefined; }, '已保存');
        };
        const custom = typeof raw === 'string' && !!raw.trim() && raw.trim() !== dflt;
        return el('div', { class: 'rc-guide', 'data-on': 'true' },
            el('div', { class: 'rc-row rc-center rc-between rc-guide-head' }, sw, guideInfo, toggleEdit),
            area,
            // 说明与按钮同一行：只有本次真的附带时才说“附在末尾”；没有要发的内容时直说暂不附带
            el('div', { class: 'rc-row rc-center rc-end rc-guide-foot' },
                el('div', { class: 'rc-row rc-center rc-end rc-guide-btns' },
                    revert,
                    custom ? btn('恢复默认', () => act(async () => { await api.updateSettings({ backgroundGuidance: null }); ui.bgDraft = undefined; }, '已恢复默认'), 'rc-ghost') : null,
                    btn('保存', save, 'rc-primary'))));
    }
    // 故障排查：每项一行（项目 · 状态 · 原文或原因 · 上次组装），不再嵌套折叠
    function diagnostics(rows) {
        const s = S();
        if (s.enabled === false) return el('small', { class: 'rc-hint', text: '潮汐月信已停用，不发送。' });
        if (s.injectEnabled === false) return el('small', { class: 'rc-hint', text: '已暂停发给角色，不发送。' });
        const check = state?.requestCheck && typeof state.requestCheck === 'object' ? state.requestCheck : null;
        return el('div', { class: 'rc-inject-wrap' },
            el('div', { class: 'rc-inject' }, rows.map(({ kind, actual, stale, sent, reason, name, owner }) => {
                const key = check ? (CHECK_LABELS[check[kind]] ? check[kind] : 'unknown') : null;
                const who = name ? `${name}：` : '';
                return el('div', { class: 'rc-inject-row ' + (sent ? 'rc-inject-on' : 'rc-inject-off'), 'data-kind': kind, 'data-owner': owner || null },
                    el('span', { class: 'rc-inject-k', text: KIND_LABELS[kind] }),
                    el('span', { class: 'rc-inject-s', text: sent ? '发送' : stale ? '待刷新' : '不发送' }),
                    el('span', { class: 'rc-inject-v', text: stale ? `${actual}（本次未包含，请重新打开面板）` : actual || who + reason }),
                    key ? el('span', { class: 'rc-inject-check rc-check-' + key, text: `上次组装：${CHECK_LABELS[key]}` }) : null);
            })),
            el('small', { class: 'rc-hint rc-inject-note', text: check ? '“上次组装”只表示酒馆组装请求时包含了这段，不代表角色已读。' : '上次组装：尚未核对。' }));
    }
    // 补充词跟随正在编辑的周期档案。
    function advancedBody(rows) {
        return [
            copyDiagBlock(rows),
            el('div', { class: 'rc-sub rc-adv-head', role: 'heading', 'aria-level': '4', text: '发送内容核对' }),
            diagnostics(rows),
            state?.cycle && typeof api.updateCycle === 'function' ? intimacyWordsAdvanced() : null,
        ];
    }
    // 诊断摘要：只用白名单里的版本、开关、数值和枚举状态逐行拼出，不读页面文字、正文、名字、连接、日期地点或亲密孕情
    const onOff = v => (v ? '开' : '关');
    function diagSummary(rows) {
        const s = S(), lines = [`潮汐月信 v${CHANGELOG[0][0]} 诊断摘要`];
        lines.push(`启用：${onOff(s.enabled !== false)} · 发给角色：${onOff(s.injectEnabled !== false)}`);
        lines.push('功能：' + MODULES.map(([k, t]) => `${t} ${onOff(s[k] !== false)}`).join(' · '));
        lines.push(`显示：细栏 ${onOff(s.barEnabled !== false)} · 剧情状态栏 ${onOff(s.storyCardEnabled === true)}`);
        lines.push(`周期模式：${CYCLE_MODE_LABELS[aboOnly() ? 'abo' : adv() ? 'advanced' : 'regular']}`);
        lines.push(`读取记忆插件：${onOff(s.readMemoryPlugins === true)}`);
        const smartOn = s.smartEnabled === true && s.smartAutoEnabled === true;
        let src = '';
        if (smartOn) { try { src = smartParts(s).source === 'custom' ? '独立 API' : '酒馆 API'; } catch { src = '未知'; } }
        lines.push(`智能识别：${onOff(smartOn)}${src ? ` · ${src}` : ''}`);
        const { limits: lim, support } = smartEffectiveLimits(s, smartParts(s));
        const thinkText = support.controllable ? (SMART_THINKING_LABELS[support.level] || '高（推荐）') : '跟随连接';
        lines.push(`识别参数：正文 ${lim.inputChars} · 输出 ${lim.maxTokens} · 超时 ${lim.timeoutSeconds} 秒 · 思考 ${thinkText}`);
        const check = state?.requestCheck && typeof state.requestCheck === 'object' ? state.requestCheck : null;
        const owners = { user: '玩家', char: '角色' };
        lines.push('发送：' + (rows.length ? rows.map(r => {
            const who = owners[r.owner] ? `（${owners[r.owner]}）` : '';
            const key = check ? (CHECK_LABELS[check[r.kind]] ? check[r.kind] : 'unknown') : null;
            return `${KIND_LABELS[r.kind] || '其他'}${who} ${r.sent ? '发送' : r.stale ? '待刷新' : '不发送'}${key ? `/组装${CHECK_LABELS[key]}` : ''}`;
        }).join(' · ') : '无'));
        // 最近识别只取类别：成功、失败原因、未写入原因、等待、是否截取；不含楼层、识别值和亲密结果
        const latest = state?.smartStatus;
        const rounds = [];
        if (latest) {
            const many = Number.isInteger(latest.position) && typeof api.smartStatusAt === 'function';
            for (let p = many ? latest.position : 0, n = 0; p >= 0 && n < 10; p--, n++) {
                const st = !many || p === latest.position ? latest : api.smartStatusAt(p, state);
                if (!st) continue;
                const t = st.kind === 'ok' ? (st.localOnly ? '本地读取' : st.partial ? '部分返回' : '成功') : st.kind === 'failed' ? `失败(${smartErrorText(st.reason)})`
                    : st.kind === 'pending' ? '识别中'
                        : `未写入(${Object.hasOwn(STALE_LABELS, st.reason) ? STALE_LABELS[st.reason] : STALE_LABELS.changed})`;
                rounds.push(t + (st.kind !== 'pending' && st.truncated === true ? '·截取' : ''));
                if (!many) break;
            }
        }
        lines.push('最近识别（新→旧）：' + (rounds.length ? rounds.join('；') : '暂无'));
        return lines.join('\n');
    }
    function copyDiagBlock(rows) {
        const note = el('small', { class: 'rc-hint rc-diag-copy-note', role: 'status', text: '只含版本、开关、数值和识别状态，不含聊天内容、名字、连接或密钥。' });
        const box = el('div', { class: 'rc-diag-copy-fallback' });
        box.hidden = true;
        const copy = async () => {
            const text = diagSummary(rows);
            let ok = false;
            try { if (globalThis.navigator?.clipboard?.writeText) { await globalThis.navigator.clipboard.writeText(text); ok = true; } } catch { ok = false; }
            note.textContent = ok ? '已复制诊断摘要。' : '没能写入剪贴板，请长按下面的文字手动复制。';
            note.className = 'rc-hint rc-diag-copy-note' + (ok ? ' rc-on' : ' rc-warn');
            box.textContent = '';
            if (!ok) box.appendChild(el('textarea', { class: 'rc-input rc-desc-input rc-diag-copy-text', readonly: true, rows: '6', 'aria-label': '诊断摘要', value: text }));
            box.hidden = ok;
        };
        return el('div', { class: 'rc-diag-copy' },
            el('div', { class: 'rc-row rc-center rc-diag-copy-row' },
                el('button', { type: 'button', class: 'rc-btn rc-link rc-diag-copy-btn', 'aria-label': '复制诊断摘要', title: '复制诊断摘要', onclick: () => { copy(); } },
                    el('span', { class: 'rc-diag-copy-ico', 'aria-hidden': 'true', text: '⧉' }), el('span', { text: '复制摘要' })),
                note),
            box);
    }
    const SMART_LIMIT_FIELDS = [
        ['inputChars', 'smartInputChars', '正文上限（字符）'],
        ['maxTokens', 'smartMaxTokens', '输出上限（Token）'],
        ['timeoutSeconds', 'smartTimeoutSeconds', '超时（秒）'],
        ['retries', 'smartRetryCount', '失败后自动重试（次）'],
    ];
    const SMART_THINKING_OPTIONS = [['follow', '跟随连接'], ['high', '高（推荐）'], ['low', '低'], ['off', '关闭']];
    const SMART_THINKING_LABELS = Object.fromEntries(SMART_THINKING_OPTIONS);
    const retryLimits=s=>({...smartLimits(s),retries:smartRetryCount(s)});
    const defaultLimits = retryLimits();
    const SMART_LIMIT_DEFAULTS = Object.fromEntries(SMART_LIMIT_FIELDS.map(([key, setting]) => [setting, defaultLimits[key]]));
    SMART_LIMIT_DEFAULTS.smartMaxTokens = null; // 恢复默认输出为自动跟随，而不是固定手填值
    SMART_LIMIT_DEFAULTS.smartThinkingLevel = null; // 恢复默认＝高（推荐）
    const SMART_TIMEOUT_MAX = 2147483;
    // 思考能力直接取 index.js getSmartThinkingSupport 的结果；所有连接都能改偏好，实际是否生效由能力决定。
    // reason 说明为什么实际跟随连接，用于控制旁的短状态和折叠说明。
    function smartThinkingSupport(smart, s) {
        const preference = smartThinkingChoice(s) ?? 'high';
        const level = smartThinkingLevel(s);
        try {
            const support = typeof api.getSmartThinkingSupport === 'function' ? api.getSmartThinkingSupport() : null;
            if (support && typeof support === 'object') return {
                controllable: support.controllable === true,
                level: SMART_THINKING_LABELS[support.level] ? support.level : preference,
                reason: typeof support.reason === 'string' ? support.reason : null,
                official: support.official === true,
            };
        } catch { /* 能力查询失败时按可控范围保守显示 */ }
        if (smart.source === 'custom' && smart.cur && customThinkingControllable(smart.cur, smart.chosen || smart.cur.model)) return { controllable: true, level: preference, reason: null, official: false };
        return { controllable: false, level: preference || level, reason: null, official: false };
    }
    function smartThinkingActive(level) { return level === 'high' || level === 'low'; }
    function smartThinkingStatusText(reason) {
        return reason === 'proxy' ? '当前连接走代理，思考实际跟随连接。'
            : reason === 'conflict' ? '当前连接有额外请求设置，思考实际跟随连接。'
                : reason === 'host' ? '当前连接不能单独设置思考，实际跟随连接。'
                    : reason === 'connection' ? '连接不可用，思考实际跟随连接。'
                        : reason === 'model' ? '当前模型不是兼容 Flash，思考实际跟随连接。'
                            : '当前连接的思考设置跟随连接。';
    }
    function smartEffectiveLimits(s, smart, draftThinking) {
        const support = smartThinkingSupport(smart, s);
        const savedPreference = smartThinkingChoice(s) ?? 'high';
        const selected = SMART_THINKING_LABELS[draftThinking] ? draftThinking : savedPreference;
        const limits = retryLimits(s);
        limits.maxTokens = smartOutputTokens(s, support.controllable && smartThinkingActive(selected), 'full');
        return { limits, support, selected };
    }
    function smartLimitDraftDirty() {
        const draft = ui.smartLimitDraft;
        if (!draft) return false;
        const s = S(), smart = smartParts(s), { limits, support } = smartEffectiveLimits(s, smart, draft.thinkingLevel);
        const savedPreference = smartThinkingChoice(s);
        if (Object.hasOwn(draft, 'thinkingLevel') && SMART_THINKING_LABELS[draft.thinkingLevel] && draft.thinkingLevel !== savedPreference) return true;
        return SMART_LIMIT_FIELDS.some(([key]) => {
            if (!Object.hasOwn(draft, key)) return false;
            if (key === 'maxTokens') {
                const raw = String(draft[key] ?? '').trim();
                if (raw === '') return true;
                if (!/^\d+$/.test(raw)) return true;
                const savedExplicit = Number.isSafeInteger(s.smartMaxTokens) && s.smartMaxTokens > 0;
                return savedExplicit ? Number(raw) !== s.smartMaxTokens : true;
            }
            return String(draft[key] ?? '').trim() !== String(limits[key]);
        });
    }
    function smartLimitBlock(s, smart = smartParts(s)) {
        const { support: thinkingSupport, selected: thinkingValue, limits: draftLimits } = smartEffectiveLimits(s, smart, ui.smartLimitDraft?.thinkingLevel);
        const savedLimits = { ...retryLimits(s), maxTokens: smartOutputTokens(s, thinkingSupport.controllable && smartThinkingActive(thinkingSupport.level), 'full') };
        const value = key => ui.smartLimitDraft?.[key] ?? String(draftLimits[key]);
        const error = el('small', { class: 'rc-hint rc-warn', role: 'alert' });
        error.hidden = true;
        const write = (patch, message) => {
            const draft = ui.smartLimitDraft;
            return act(async () => {
                await api.updateSettings(patch);
                if (ui.smartLimitDraft === draft) ui.smartLimitDraft = undefined;
            }, message, { queue: true });
        };
        const save = () => {
            const patch = {};
            for (const [key, setting, label] of SMART_LIMIT_FIELDS) {
                const raw = value(key).trim();
                if (key === 'maxTokens') {
                    // 输出上限留空保存表示恢复自动跟随；只有用户主动改过该框才写入手填值。
                    if (raw === '') {
                        if (Object.hasOwn(ui.smartLimitDraft || {}, 'maxTokens')) patch.smartMaxTokens = null;
                        continue;
                    }
                    const number = Number(raw);
                    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number < 1) {
                        error.hidden = false;
                        error.textContent = `${label}请填有效的正整数。`;
                        return;
                    }
                    if (Object.hasOwn(ui.smartLimitDraft || {}, 'maxTokens')) patch.smartMaxTokens = number;
                    continue;
                }
                const number = Number(raw);
                if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number < (key==='retries'?0:1) || (key === 'timeoutSeconds' && number > SMART_TIMEOUT_MAX)) {
                    error.hidden = false;
                    error.textContent = key==='retries' ? '请填 0 或正整数。' : key === 'timeoutSeconds' ? `超时请填 1 到 ${SMART_TIMEOUT_MAX} 秒的整数。` : `${label}请填有效的正整数。`;
                    return;
                }
                if (number !== draftLimits[key]) patch[setting] = number;
            }
            const selectedThinking = SMART_THINKING_LABELS[ui.smartLimitDraft?.thinkingLevel] ? ui.smartLimitDraft.thinkingLevel : null;
            if (selectedThinking && selectedThinking !== smartThinkingChoice(s)) patch.smartThinkingLevel = selectedThinking;
            // 未手改输出/其它额度时不写入它们；只保存思考档也不会把自动输出预算变成手填值。
            if (Object.keys(patch).length) write(patch, '已保存识别参数');
            else if (ui.smartLimitDraft) { ui.smartLimitDraft = undefined; refresh(); }
        };
        let maxTokensInput = null;
        const picker = select(thinkingValue, SMART_THINKING_OPTIONS, v => {
            ui.smartLimitDraft = { ...ui.smartLimitDraft, thinkingLevel: v };
            if (maxTokensInput && !Object.hasOwn(ui.smartLimitDraft, 'maxTokens')) maxTokensInput.value = String(smartOutputTokens(s, thinkingSupport.controllable && smartThinkingActive(v), 'full'));
            error.hidden = true;
        }, 'rc-smart-thinking');
        picker.setAttribute('aria-label', '思考');
        const thinkingControl = el('div', { class: 'rc-thinking-control' }, picker,
            thinkingSupport.controllable ? null : el('small', { class: 'rc-hint rc-smart-thinking-follow', role: 'status', text: '实际跟随连接' }));
        const summaryThinking = thinkingSupport.controllable ? (SMART_THINKING_LABELS[thinkingSupport.level] || '高（推荐）') : '跟随连接';
        // 不能控制时旁边只留“实际跟随连接”这一真实短状态；具体原因放进同一个 ⓘ。
        const thinkingReasonNote = thinkingSupport.controllable ? '' : ` 当前连接：${smartThinkingStatusText(thinkingSupport.reason)}`;
        const summaryValue = el('span', { class: 'rc-smart-limit-sum' },
            `正文 ${savedLimits.inputChars} 字 · 输出 ${savedLimits.maxTokens} Token · ${savedLimits.timeoutSeconds} 秒 · `,
            el('span', { class: 'rc-smart-think-token', text: `思考 ${summaryThinking}` }));
        const limitHelpLines = [
            '正文上限：超长保留后段，调大可增加输入费用。',
            '输出上限：只限制识别结果，不影响角色回复。',
            '输出自动：开启思考 16384，否则 4096。留空自动、手填优先。',
            '思考：关闭可能降低识别准确率，开启可能多等或计费。',
            '超时：到点放弃等待，不自动改用本地识别。',
            '默认：正文 20000 字符、超时 180 秒。',
        ];
        if (thinkingReasonNote) limitHelpLines.push(thinkingReasonNote.trim());
        return rowFold('smart-limits', '识别参数', summaryValue, false,
            el('div', { class: 'rc-smart-limit-info' }, infoDot('识别参数', () => el('div', { class: 'rc-smart-limit-lines' },
                ...limitHelpLines.map(line => el('small', { class: 'rc-hint', text: line }))), 'smart')),
            el('div', { class: 'rc-row rc-smart-limit-fields' }, [
                ...SMART_LIMIT_FIELDS.slice(0,3).map(([key, , label]) => {
                    const input = el('input', { class: 'rc-input', type: 'text', inputmode: 'numeric', 'aria-label': label, autocomplete: 'off', value: value(key),
                        oninput: e => { ui.smartLimitDraft = { ...ui.smartLimitDraft, [key]: e.target.value }; error.hidden = true; } });
                    if (key === 'maxTokens') maxTokensInput = input;
                    return field(label, input);
                }),
                field('思考', thinkingControl, 'rc-thinking-field'),
            ]),
            el('div',{class:'rc-row rc-center rc-smart-retry'},
                field('失败后自动重试（次）',el('input',{class:'rc-input',type:'text',inputmode:'numeric','aria-label':'失败后自动重试（次）',autocomplete:'off',value:value('retries'),
                    oninput:e=>{ui.smartLimitDraft={...ui.smartLimitDraft,retries:e.target.value};error.hidden=true;}})),
                infoText('失败后自动重试','填 0 不重试，每次重试都可能单独计费。','smart-retry')),
            error,
            el('div', { class: 'rc-row rc-center rc-smart-actions' },
                btn('恢复默认', () => write({ ...SMART_LIMIT_DEFAULTS }, '已恢复默认识别参数'), 'rc-ghost'),
                btn('保存', save, 'rc-primary')));
    }
    // 按需翻看当前聊天各轮摘要，测试连接不写入。
    const STALE_LABELS = {
        reply: '原回复已变化（旧记录未区分原因）', edited: '原回复正文已改写', deleted: '原回复已删除', swipe: '原回复已换页',
        hidden: '原回复已隐藏', meta: '原回复的楼层标识已变化', prefix: '本轮或旧记录的依据已变化', date: '日期设置或开场时间已变化',
        chat: '已切换聊天、角色或人设', connection: '连接或模型已变化', settings: '识别设置已变化', changed: '聊天或识别设置已变化',
        unmatched: '当前回复没有可确认的识别结果',
    };
    const INTIMACY_STATUS = { 'not-asked': '未询问', missing: '没给出', invalid: '读不懂', none: '未发生', dream: '特殊场景未计入', 'no-date': '无日期未记', 'not-own': '不是当前两人', exists: '已有记录', recorded: '已记录', 'recorded-no-opportunity': '已记录，未确认受孕机会，不判孕', 'not-recorded': '未补回', 'not-written': '未记（本段未写明发生）' };
    const SMART_ROW_LABELS = { date: '日期', region: '地区', weather: '天气', outdoor: '室外温度', indoor: '室内温度', events: '纪念日', protection: '措施' };
    const SMART_ROW_STATUS = { local: '状态栏', updated: '已更新', same: '无变化', absent: '未给出', locked: '手动锁定', disabled: '未启用', received: '已识别' };
    const EFFECTIVE_ROW_LABELS = { date: '日期', weather: '天气', outdoor: '室外温度', indoor: '室内温度' };
    const EFFECTIVE_ROW_SOURCES = { fixed: '当时状态栏', manual: '当时手动', existing: '当时保留', current: '当时生效', simulated: '月信推算' };
    const measureText = value => value === true ? '有措施' : value === false ? '无措施' : '措施未写明';
    function intimacyDetailText(detail) {
        const model = { yes: '模型判发生', none: '模型判未发生', missing: '模型漏项', invalid: '模型读不懂' }[detail?.modelVerdict];
        const actor = detail?.actor === 'player' ? '玩家输入' : '角色回复';
        if (detail?.source === 'not-asked') {
            const parts = [actor, '未询问'];
            if (detail.recordSource) {
                const origin = detail.recordSource === 'story' ? '本地' : detail.recordSource === 'smart' ? '智能' : '旧';
                parts.push(`旧${origin}记录保留`, measureText(detail.recordedProtection));
            }
            return parts.join(' · ');
        }
        const source = detail?.source === 'local'
            ? `本地接手${detail.modelVerdict === 'missing' ? ' · 模型漏项' : detail.modelVerdict === 'invalid' ? ' · 模型读不懂' : ''}`
            : detail?.source === 'smart' ? (model || '模型判读') : '未询问';
        let outcome = INTIMACY_STATUS[detail?.verdict] || '未采用';
        if (detail?.source === 'local' && detail?.verdict === 'none') outcome = '本地未找到';
        if (detail?.recordSource) {
            const origin = detail.recordSource === 'story' ? '本地' : detail.recordSource === 'smart' ? '智能' : '旧';
            if (detail.verdict === 'none') outcome = `原${origin}记录保留`;
            else if (detail.verdict === 'exists') outcome = `已有${origin}记录`;
            else if (detail.verdict === 'not-written') outcome = `原${origin}记录保留`;
        }
        const parts = [actor, source, outcome];
        const hasRecord = Object.hasOwn(detail || {}, 'recordedProtection') && !!detail?.recordSource;
        if (hasRecord) {
            const recorded = measureText(detail.recordedProtection);
            parts.push(recorded);
            if ((detail.recordedProtection === true || detail.recordedProtection === false)
                && (detail.modelProtection === true || detail.modelProtection === false)
                && detail.recordedProtection !== detail.modelProtection) parts.push(`模型${measureText(detail.modelProtection)}`);
        } else if (detail?.modelVerdict === 'yes' && Object.hasOwn(detail || {}, 'modelProtection')) {
            parts.push(`模型${detail.modelProtection === null ? '措施未确认' : measureText(detail.modelProtection)}`);
        }
        return parts.join(' · ');
    }
    // 最近识别的版次与现实时间：只用宿主给出的字段，缺什么就不写什么；时间按本机时区，不是剧情日。
    // 等待中的记录可能带着上一轮的字段，因此不展示。
    function smartRoundMeta(st) {
        if (!st || st.kind === 'pending') return null;
        const pos = n => Number.isSafeInteger(n) && n > 0;
        const page = pos(st.replyPage) ? st.replyPage : null;
        const count = page && pos(st.replyCount) && st.replyCount >= page ? st.replyCount : null;
        const time = n => {
            if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
            const d = new Date(n);
            return Number.isFinite(d.getTime()) ? d : null;
        };
        const raw = typeof st.pluginVersion === 'string' ? st.pluginVersion.trim() : '';
        const version = raw && raw.length <= 40 && !/[\u0000-\u001f\u007f]/.test(raw) ? (/^\d/.test(raw) ? `v${raw}` : raw) : '';
        const meta = { page, count, replyAt: time(st.replyAt), at: time(st.at), version };
        return meta.page || meta.replyAt || meta.at || meta.version ? meta : null;
    }
    function smartClock(d, withYear) {
        const p = n => String(n).padStart(2, '0');
        const year = withYear || d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}年` : '';
        return `${year}${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
    }
    function smartRoundMetaLine(meta) {
        if (!meta) return '';
        const parts = [];
        if (meta.page && meta.count > 1) parts.push(`第 ${meta.page}/${meta.count} 版`);
        else if (meta.page > 1 && !meta.count) parts.push(`第 ${meta.page} 版`);
        if (meta.replyAt) parts.push(`生成 ${smartClock(meta.replyAt)}`);
        else if (meta.at) parts.push(`识别 ${smartClock(meta.at)}`);
        return parts.join(' · ');
    }
    function smartRoundMetaRows(meta, body) {
        if (!meta) return;
        const row = (key, k, v) => body.appendChild(el('div', { class: 'rc-smart-result-row rc-smart-meta-row', 'data-key': `meta-${key}` },
            el('span', { class: 'rc-smart-result-k', text: k }),
            el('span', { class: 'rc-smart-result-v' + (v ? '' : ' rc-muted'), text: v || '未记录' })));
        if (meta.page) row('reply', '回复版次', meta.count ? (meta.count > 1 ? `第 ${meta.page} 版，共 ${meta.count} 版` : '只有 1 版') : `第 ${meta.page} 版`);
        row('reply-at', '生成时间', meta.replyAt ? smartClock(meta.replyAt, true) : '');
        if (meta.at) row('at', '识别时间', smartClock(meta.at, true));
        row('version', '插件版本', meta.version);
    }
    function smartRoundBrief(st) {
        if (!st) return '暂无结果';
        if (st.detailUnavailable === true) return '详情不可用';
        if (st.kind === 'ok') {
            const brief = st.localOnly ? '本地读取' : st.partial ? '部分返回' : '识别成功';
            const base=st.detailVersion === 1 ? brief : `旧摘要 · ${brief}`;
            return Number.isSafeInteger(st.retryCount)&&st.retryCount>0 ? `${base} · 重试 ${st.retryCount} 次后成功` : base;
        }
        if (st?.kind === 'failed') {const base=st.detailVersion === 1 ? '识别失败' : '旧摘要 · 识别失败';return Number.isSafeInteger(st.retryCount)&&st.retryCount>0 ? `${base} · 重试 ${st.retryCount} 次仍失败` : base;}
        if (st?.kind === 'pending') return '识别中';
        return '当前回复未识别';
    }
    function smartStatusDetail(st) {
        if (st?.detailUnavailable === true) return '详情不可用（结果仍可复用）。';
        if (st?.kind === 'failed') return `${responseFailureReason(st.reason) ? smartErrorText(st.reason) : `识别失败：${smartErrorText(st.reason)}`}${Number.isSafeInteger(st.retryCount)&&st.retryCount>0?` · 重试 ${st.retryCount} 次仍失败`:''}`;
        if (st?.kind === 'ok' && st.localOnly) return '已从状态栏读取，未请求接口。';
        if (st?.kind === 'ok' && st.partial) return `回复被截断，仅采用已完整返回并能核对的内容。${Number.isSafeInteger(st.retryCount)&&st.retryCount>0?`重试 ${st.retryCount} 次后成功`:''}`;
        if (st?.kind === 'stale') {
            const reason = Object.hasOwn(STALE_LABELS, st.reason) ? STALE_LABELS[st.reason] : STALE_LABELS.changed;
            return `${reason}，这次结果未写入。`;
        }
        return smartRoundBrief(st);
    }
    function smartRoundCursorKey(st, position) {
        const scope = Object.hasOwn(state || {}, 'weatherChatKey') ? state.weatherChatKey : state?.cycleSchemeScope;
        const round = Number.isInteger(st?.floor) && st.floor >= 0 ? `floor:${st.floor}` : `position:${position}`;
        return JSON.stringify([scope ?? null, round]);
    }
    function smartStatusBlock() {
        const latest = state?.smartStatus, open = ui.folds.has('smart-recent');
        const summary = open ? '最近识别' : `最近识别 · ${smartRoundBrief(latest)}`;
        const d = el('details', { class: 'rc-fold rc-smart-recent' }, el('summary', { text: summary }));
        d.open = open;
        d.addEventListener('toggle', () => {
            if (d.open === open) return; // 重建带 open 的 details 可能触发原生 toggle，不把它当成用户操作
            if (d.open) ui.folds.add('smart-recent'); else { ui.folds.delete('smart-recent'); ui.smartCursor = null; }
            refresh();
        });
        if (!open) return d;
        const body = el('div', { class: 'rc-fold-body rc-smart-recent-body' });
        const hasHistory = Number.isInteger(latest?.position) && typeof api.smartStatusAt === 'function';
        // 先列各楼当前页的结论；只有主动点开楼号才展示该页的详细信息。
        if (!hasHistory) { smartRoundDetail(latest, body); d.appendChild(body); return d; }
        const openKey = ui.smartCursor;
        const list = el('div', { class: 'rc-smart-rounds', role: 'list' });
        for (let p = latest.position; p >= 0 && p > latest.position - 10; p--) {
            const st = p === latest.position ? latest : api.smartStatusAt(p, state);
            if (!st) continue;
            const cursorKey = smartRoundCursorKey(st, p), on = cursorKey === openKey;
            const floor = Number.isInteger(st.floor) && st.floor >= 0 ? `第 ${st.floor} 楼` : '楼层未知';
            const metaLine = smartRoundMetaLine(smartRoundMeta(st));
            const item = el('div', { class: 'rc-smart-round' + (on ? ' rc-cur' : ''), role: 'listitem', 'data-position': String(p) },
                el('button', { type: 'button', class: 'rc-btn rc-smart-round-head', 'aria-expanded': String(on), 'aria-label': `${floor}：${smartRoundBrief(st)}${metaLine ? `，${metaLine}` : ''}`,
                    onclick: () => { ui.smartCursor = on ? null : cursorKey; refresh(); } },
                    el('span', { class: 'rc-smart-round-floor', text: floor }),
                    el('span', { class: 'rc-smart-round-s' + (st.kind === 'failed' ? ' rc-warn' : st.kind === 'ok' ? '' : ' rc-muted'), text: smartRoundBrief(st) }),
                    metaLine ? el('span', { class: 'rc-smart-round-meta', text: metaLine }) : null,
                    el('span', { class: 'rc-smart-round-go', 'aria-hidden': 'true', text: on ? '▾' : '▸' })));
            if (on) { const detail = el('div', { class: 'rc-smart-round-body' }); smartRoundDetail(st, detail); item.appendChild(detail); }
            list.appendChild(item);
        }
        body.appendChild(list);
        d.appendChild(body);
        return d;
    }
    // 楼号旁只放四种大白话状态；技术原因和识别结果只在展开详情里出现。
    function smartRoundDetail(st, body) {
        body.appendChild(el('small', { class: 'rc-hint rc-smart-outcome' + (st?.kind === 'failed' ? ' rc-warn' : ''), role: 'status', text: smartStatusDetail(st) }));
        // 等待状态可能仍带着宿主上一轮的字段，不能把旧结果误当成当前回复的详情。
        if (st?.kind === 'pending') return;
        if ((st?.kind==='ok'||st?.kind==='failed') && Number.isSafeInteger(st.retryCount) && st.retryCount>0)body.appendChild(el('small',{class:'rc-hint',text:`请求次数 ${BigInt(st.retryCount)+1n}（首次 1 次，重试 ${st.retryCount} 次）`}));
        smartRoundMetaRows(smartRoundMeta(st), body);
        if (st?.kind === 'ok' || st?.kind === 'failed') {
            const effective = st.detailVersion === 1 && Array.isArray(st.effectiveRows) ? st.effectiveRows : [];
            const shownEffective = new Set();
            for (const row of Array.isArray(st.rows) ? st.rows : []) {
                if (!Object.hasOwn(SMART_ROW_LABELS, row?.key)) continue;
                const value = typeof row.value === 'string' ? row.value.trim() : '';
                const actual = effective.find(item => item?.key === row.key && Object.hasOwn(EFFECTIVE_ROW_SOURCES, item?.source));
                if (actual) {
                    shownEffective.add(row.key);
                    const actualValue = typeof actual.value === 'string' ? actual.value.trim() : '';
                    const modelNotAdopted = ['ignored', 'locked'].includes(row.status) && value && value !== actualValue;
                    body.appendChild(el('div', { class: 'rc-smart-result-row', 'data-key': `effective-${actual.key}` },
                        el('span', { class: 'rc-smart-result-k', text: EFFECTIVE_ROW_LABELS[actual.key] || SMART_ROW_LABELS[actual.key] }),
                        el('span', { class: 'rc-smart-result-s', text: EFFECTIVE_ROW_SOURCES[actual.source] }),
                        actualValue || modelNotAdopted
                            ? el('span', { class: 'rc-smart-result-v', text: `${actualValue}${modelNotAdopted ? `${actualValue ? ' · ' : ''}模型${value}未采用` : ''}` })
                            : null));
                    continue;
                }
                const status = row.status === 'ignored' ? (value ? '识别值未写入' : '返回值不可用') : SMART_ROW_STATUS[row.status];
                if (!status) continue;
                body.appendChild(el('div', { class: 'rc-smart-result-row', 'data-key': row.key },
                    el('span', { class: 'rc-smart-result-k', text: SMART_ROW_LABELS[row.key] }),
                    el('span', { class: 'rc-smart-result-s', text: status }),
                    value ? el('span', { class: 'rc-smart-result-v', text: value }) : null));
            }
            for (const item of effective) {
                if (shownEffective.has(item?.key) || !Object.hasOwn(EFFECTIVE_ROW_LABELS, item?.key)
                    || !Object.hasOwn(EFFECTIVE_ROW_SOURCES, item?.source)) continue;
                body.appendChild(el('div', { class: 'rc-smart-result-row', 'data-key': `effective-${item.key}` },
                    el('span', { class: 'rc-smart-result-k', text: EFFECTIVE_ROW_LABELS[item.key] }),
                    el('span', { class: 'rc-smart-result-s', text: EFFECTIVE_ROW_SOURCES[item.source] }),
                    typeof item.value === 'string' && item.value ? el('span', { class: 'rc-smart-result-v', text: item.value }) : null));
            }
            if (st.detailVersion === 1 && st.effectiveUnavailable === 'later-replies') {
                body.appendChild(el('small', { class: 'rc-hint', 'data-key': 'effective-unavailable', text: '后面已有新回复，这轮的日期与天候未能核实。' }));
            }
        }
        if (st?.detailUnavailable === true) {
            // The saved smart result can still be reused, but its old summary was evicted.
        } else if (st?.detailVersion === 1 && Array.isArray(st.intimacyDetails)) {
            // 同一轮玩家输入与角色回复各判一次：两段都在时加一句说明，避免看成重复记录；每段内容照常列出
            const actors = new Set(st.intimacyDetails.map(x => (x?.actor === 'player' ? 'player' : 'reply')));
            if (actors.size > 1) body.appendChild(el('small', { class: 'rc-hint rc-smart-intimacy-note', 'data-key': 'intimacy-note', text: '同一轮的玩家输入和角色回复各单独判断一次亲密，每段是否记入看该行结果，两段都可能有新的记录。' }));
            for (const detail of st.intimacyDetails) {
                body.appendChild(el('div', { class: 'rc-smart-result-row', 'data-key': 'intimacy' },
                    el('span', { class: 'rc-smart-result-k', text: '亲密' }),
                    el('span', { class: 'rc-smart-result-s', text: intimacyDetailText(detail) })));
            }
        } else if (st?.intimacy === 'not-asked') {
            body.appendChild(el('small', { class: 'rc-hint', 'data-key': 'intimacy', text: '亲密未询问（记录亲密已关）' }));
        } else if (st?.localFallback === true && typeof st?.intimacy === 'string') {
            const local = st.intimacy === 'none' ? '本地未找到' : Object.hasOwn(INTIMACY_STATUS, st.intimacy) ? INTIMACY_STATUS[st.intimacy] : '未采用';
            body.appendChild(el('small', { class: 'rc-hint', 'data-key': 'intimacy', text: `旧摘要 · 亲密由本地接手 · ${local}（反映当时识别）` }));
        } else if (typeof st?.intimacy === 'string') {
            const old = st.intimacy === 'none' ? '未识别到亲密' : `亲密${INTIMACY_STATUS[st.intimacy] || '状态未知'}`;
            body.appendChild(el('small', { class: 'rc-hint', 'data-key': 'intimacy', text: `旧摘要 · ${old}（反映当时识别）` }));
        }
        const chars = Number.isSafeInteger(st?.inputChars) && st.inputChars >= 0 ? `本轮用于识别的正文：${st.inputChars} 字符` : '';
        const truncation = st?.truncated === true ? '本轮内容过长，已截取后段识别。' : '';
        if (chars || truncation) body.appendChild(el('small', { class: 'rc-hint' + (truncation ? ' rc-warn' : ''), text: [chars, truncation].filter(Boolean).join(' · ') }));
    }
    // 我的方案：宿主 state.cycleSchemes=[{id,name}]；列表只读名字，套用/更新/删除都先就地确认
    function schemesOf() { return Array.isArray(state?.cycleSchemes) ? state.cycleSchemes.filter(x => x && (typeof x.id === 'string' || typeof x.id === 'number')) : []; }
    // 换聊天或玩家人设即取消方案草稿与确认：以宿主 state.cycleSchemeScope（聊天+人设的稳定串）为准；
    // 旧宿主没有该字段时才退回人设名/天候里的玩家名
    function personaKey(st) {
        if (st && Object.hasOwn(st, 'cycleSchemeScope')) return JSON.stringify(['scope', typeof st.cycleSchemeScope === 'string' ? st.cycleSchemeScope : null]);
        const people = Array.isArray(st?.weather?.people) ? st.weather.people : [];
        return JSON.stringify([str(st?.personaName), str(people.find(p => p && p.id === 'user')?.name)]);
    }
    const SCHEME_ERR = { empty: '请先填写方案名称。', long: '方案名称最多 40 个字。', dup: '已有同名方案，请换个名称，或选择更新原方案。' };
    const normName = n => String(n || '').trim().normalize('NFKC').toLocaleLowerCase();
    function schemeBlock() {
        if (typeof api.saveCycleScheme !== 'function' || typeof api.applyCycleScheme !== 'function') return null;
        const all = planReady() && typeof api.removeCycleScheme === 'function';
        const list = all ? allSchemesOf() : schemesOf(), usable = new Set(schemesOf().map(x => x.id));
        const sc = ui.scheme;
        const open = !!sc;
        const head = btn(open ? '收起' : (list.length ? `${list.length} 个` : '新建'), () => { ui.scheme = open ? null : { name: '', confirm: null }; refresh(); },
            'rc-plain-btn rc-scheme-toggle', open ? '收起我的方案' : '展开我的方案');
        head.setAttribute('aria-expanded', String(open));
        const line = el('div', { class: 'rc-scheme-head' },
            el('span', { class: 'rc-scheme-title-k', text: planReady() ? '管理方案' : '我的方案' }),
            infoDot(planReady() ? '管理方案' : '我的方案', () => el('div', { class: 'rc-info-body-inner' },
                el('small', { class: 'rc-hint', text: UI_INFO_COPY.manageScheme })), 'manage-scheme'),
            head);
        if (!open) return el('div', { class: 'rc-scheme' }, line);
        const name = el('input', { class: 'rc-input rc-grow', type: 'text', maxlength: '40', 'aria-label': '方案名称', placeholder: '方案名称（1–40 字）', value: sc.name || '',
            oninput: e => { sc.name = e.target.value; } });
        const saveNew = () => {
            const n = String(sc.name || '').trim();
            const err = !n ? SCHEME_ERR.empty : [...n].length > 40 ? SCHEME_ERR.long : list.some(x => normName(x.name) === normName(n)) ? SCHEME_ERR.dup : '';
            if (err) { ui.msg = err; refresh(); return; }
            actC(async () => { await api.saveCycleScheme(n); sc.name = ''; }, '已保存方案');
        };
        const ask = (kind, x) => { sc.confirm = { kind, id: x.id }; sc.note = ''; refresh(); };
        const run = (fn, ok) => actC(async () => { await fn(); sc.confirm = null; }, ok);
        const shared = state?.cycleSchemeShared === true;
        const confirmBox = x => {
            const k = sc.confirm.kind, nm = `「${str(x.name)}」`;
            const who = ownerTag();
            const bound = planReady() && !isChar() ? str(bindingOf()?.schemeName) : '';
            const used = allSchemesOf().find(y => y.id === x.id), uses = used ? (used.defaults ? 1 : 0) + (used.cards || 0) : 0;
            const text = k === 'apply' ? (bound ? `用${nm}的偏好覆盖正在用的「${bound}」？用它的卡都会跟着改，日期和孕期记录不变。`
                : `用${nm}替换${who ? `${who}的` : '当前'}周期偏好？日期和孕期记录不变。${shared ? '共享已开：同一玩家人设的其他聊天也会跟着改。' : ''}`)
                : k === 'update' ? `用当前设置覆盖${nm}？${uses ? '用它的卡都会跟着改。' : ''}`
                    : `删除${nm}？${used?.cards ? '用它的专属卡会改回跟随默认。' : ''}${used?.defaults ? '它是默认方案，删除后变成未设默认。' : ''}已套用的设置不受影响。`;
            const go = k === 'apply' ? () => run(async () => {
                sc.note = '';
                await api.applyCycleScheme(x.id);
                // 宿主为免提前生效，把泌乳开始月留到下次开启：简短告知；null 不提示
                const nm2 = state?.cycle?.lactation?.nextStartMonth;
                if (ui.scheme && Number.isInteger(nm2)) ui.scheme.note = nm2 === 0 ? '泌乳开始月（立即）下次开启泌乳时生效。' : `泌乳从孕 ${nm2} 个月开始，下次开启泌乳时生效。`;
            }, '已套用')
                : k === 'update' ? () => run(() => api.saveCycleScheme(str(x.name), x.id), '已更新方案')
                    : () => run(() => (all ? api.removeCycleScheme(x.id) : api.deleteCycleScheme(x.id)), '已删除方案');
            return el('div', { class: 'rc-confirm rc-scheme-confirm', role: 'group', 'aria-label': k === 'apply' ? '确认套用' : k === 'update' ? '确认更新' : '确认删除' },
                el('span', { text }),
                el('div', { class: 'rc-row rc-end' },
                    btn('取消', () => { sc.confirm = null; refresh(); }, 'rc-ghost'),
                    btn(k === 'apply' ? '套用' : k === 'update' ? '覆盖' : '删除', go, k === 'delete' ? 'rc-danger' : 'rc-primary')));
        };
        const canDel = all || typeof api.deleteCycleScheme === 'function';
        const rows = list.map(x => {
            const on = sc.confirm && sc.confirm.id === x.id;
            return el('div', { class: 'rc-scheme-item' + (on ? ' rc-cur' : ''), 'data-scheme': String(x.id) },
                el('div', { class: 'rc-row rc-center rc-scheme-row' },
                    el('span', { class: 'rc-scheme-name', title: str(x.name), text: str(x.name) }),
                    all && schemeModeText(x.mode) ? el('small', { class: 'rc-bind-mode', text: schemeModeText(x.mode) }) : null,
                    usable.has(x.id) ? btn('套用', () => ask('apply', x), 'rc-ghost', `套用${str(x.name)}`) : null,
                    usable.has(x.id) ? btn('更新', () => ask('update', x), 'rc-ghost', `用当前设置更新${str(x.name)}`) : null,
                    canDel ? btn('删除', () => ask('delete', x), 'rc-ghost rc-scheme-del', `删除${str(x.name)}`) : null),
                on ? confirmBox(x) : null);
        });
        return el('div', { class: 'rc-scheme rc-open' },
            line,
            el('div', { class: 'rc-row rc-center rc-scheme-new' }, name, btn('保存当前', saveNew, 'rc-primary')),
            sc.note ? el('small', { class: 'rc-hint rc-scheme-note', role: 'status', text: sc.note }) : null,
            rows.length ? el('div', { class: 'rc-scheme-list' }, rows) : null);
    }

    function renderSettings() {
        const s = S();
        const out = [];
        const up = updateHint();
        if (up) out.push(fillUpdate(settingsUpdateCard(), up));
        const rows = sendRows();
        // 一个控制区：总启用，聊天日期｜天候，纪念日｜周期，细栏｜剧情状态栏；下面常显“会发给角色”。
        // 各项怎么告诉角色放在各自的页面（日历的日期区、天候卡、纪念日卡，周期页）；周期模式在周期页顶部
        const sw = (k, t, on, set, cls, aria = null) => { const n = toggle(t, on, set, null, aria); if (cls) n.className += ' ' + cls; n.setAttribute('data-k', k); return n; };
        // 纪念日这里管记不记；发不发在日历纪念日卡的“告诉角色”
        const mod = k => { const t = MODULES.find(([x]) => x === k)[1]; return sw(k, t, s[k] !== false, v => setS({ [k]: v }), null, k === 'calendarEnabled' ? '记录纪念日' : null); };
        // 三组分开写明用途：总开关、用哪些功能、聊天里显示什么，一眼看出哪个管全局
        const ctlHead = text => el('div', { class: 'rc-sub rc-ctl-head', text });
        out.push(el('div', { class: 'rc-card rc-control' },
            ctlHead('总开关'),
            el('div', { class: 'rc-toggles rc-global' },
                sw('enabled', '启用潮汐月信', s.enabled !== false, v => setS({ enabled: v }), 'rc-master')),
            // 发不发只在各页“告诉角色”里管；旧版关过总开关的照旧不发，这里写明并给一个恢复
            s.injectEnabled === false ? el('div', { class: 'rc-row rc-center rc-between rc-inject-off' },
                el('small', { class: 'rc-hint', text: '现在暂停发给角色。' }),
                btn('恢复发送', () => setS({ injectEnabled: true }), 'rc-ghost')) : null,
            ctlHead('功能（具体显示由日历和周期页设置）'),
            el('div', { class: 'rc-toggles rc-modules' }, MODULES.map(([k]) => mod(k))),
            s.timeEnabled === false ? el('small', { class: 'rc-hint rc-row-note', text: '聊天日期已关：日历照常；聊天不显示，不发给角色。' }) : null,
            // 显示：细栏与剧情状态栏成对，互不影响，也不影响发送
            ctlHead('聊天里显示'),
            el('div', { class: 'rc-toggles rc-modules rc-display' },
                sw('barEnabled', '细栏', s.barEnabled !== false, v => setS({ barEnabled: v })),
                sw('storyCardEnabled', '剧情状态栏', s.storyCardEnabled === true, v => setS({ storyCardEnabled: v }))),
            sendView(rows)));
        const smart = smartParts(s);
        // 读取记忆插件：独立开关，默认关；只读已安装插件的本地内容，不调用模型。开启后只显示实际读到的来源
        const memOn = s.readMemoryPlugins === true;
        const memSrc = memOn ? str(state?.memorySource) : '';
        // 以下是不常改的项：一行淡色小标题与上面的日常设置分开
        out.push(el('div', { class: 'rc-sub rc-more-head', role: 'heading', 'aria-level': '3', text: '更多设置' }));
        out.push(el('div', { class: 'rc-card rc-memory' },
            explained(toggle('读取记忆插件', memOn, v => setS({ readMemoryPlugins: v })), '读取记忆插件', '读取日期和地点，智能识别时可能发送开场地点，不另发请求。', 'memory'),
            memOn ? el('small', { class: 'rc-hint rc-memory-src', role: 'status', text: memSrc ? `已读取：${memSrc}` : '暂未读到，照常识别' }) : null));
        const smartOn = s.smartEnabled === true && s.smartAutoEnabled === true;
        ui.smartSource ??= smart.source;
        const browseSource = ui.smartSource === 'custom' ? 'custom' : 'tavern';
        const sourceActive = browseSource === smart.source;
        const sourceOpts = [...(browseSource === 'custom' ? smart.customOpts : smart.tavernOpts)];
        if (sourceActive && smart.missing && !sourceOpts.some(([id]) => id === smart.sel)) sourceOpts.push([smart.sel, '原连接已不存在']);
        const modelDraftDirty = sourceActive && Object.hasOwn(ui.modelDrafts || {}, smart.sel)
            && String(ui.modelDrafts[smart.sel] ?? '').trim() !== smartModelOf(s, smart.sel);
        const editingCurrent = sourceActive && ui.conn?.id === smart.sel;
        const disabledReason = !sourceActive ? '这组尚未选用，请先明确选择一个连接。'
            : editingCurrent ? '请先保存或取消当前连接修改，再测试。'
                : modelDraftDirty ? '请先完成识别模型修改，再测试。'
                    : smart.blocked || (browseSource === 'custom' && !sourceOpts.length ? '还没有可用的独立 API，请先添加并保存。' : '');
        const sourceSelect = select(sourceActive ? smart.sel : '__none__', sourceActive ? sourceOpts : [['__none__', '请选择并选用'], ...sourceOpts], v => {
            if (v === '__none__') return;
            ui.smartSource = browseSource;
            chooseSmartConnection(v);
        });
        const inactiveModel = field('识别模型', el('input', { class: 'rc-input', type: 'text', disabled: true, value: '', placeholder: '选用连接后可设置模型' }));
        const sourceTabs = segPick(browseSource, { tavern: '酒馆 API', custom: '独立 API' }, v => {
            invalidateSmartTest();
            ui.smartSource = v;
            refresh();
        }, '连接方式', 'rc-smart-source-tabs');
        // 智能识别不折叠：连接方式平级浏览；只有显式选用的真实连接能够改模型或测试
        out.push(el('div', { class: 'rc-card rc-smart' },
            el('div', { class: 'rc-explained rc-smart-toggle' },
                toggle('开启智能识别（强烈推荐）', smartOn, v => setS({ smartEnabled: v, smartAutoEnabled: v })),
                infoText('智能识别', '每轮内容通常分两次发给所选模型，可能计费。', 'smart'),
                el('small', { class: 'rc-smart-cost', text: '可能计费' })),
            smart.listErr ? el('small', { class: 'rc-hint rc-warn', role: 'alert', text: smart.listErr }) : null,
            smartOn ? [
                el('div', { class: 'rc-smart-source' },
                    sourceTabs,
                    field('使用连接', sourceSelect, 'rc-smart-connection'),
                    disabledReason ? el('small', { class: 'rc-hint rc-warn', role: 'status', text: disabledReason }) : null,
                    sourceActive && !smart.blocked ? modelBlock(smart, s) : inactiveModel,
                    smartTestBlock(sourceActive && !disabledReason),
                    browseSource === 'custom'
                        ? (smart.manage ? customManager(smart) : el('small', { class: 'rc-hint', text: '当前酒馆版本未提供独立 API 管理。' }))
                        : null),
                smartLimitBlock(s, smart),
            ] : null,
            smartStatusBlock()));
        out.push(lazyFold('advanced', '故障排查', () => advancedBody(rows), 'rc-advanced'));
        out.push(lazyFold('changelog', '更新日志', () => CHANGELOG.map(([ver, notes]) => el('div', { class: 'rc-log', 'data-version': ver },
            el('b', { class: 'rc-log-ver', text: ver }),
            el('ul', { class: 'rc-log-list' }, notes.map(t => el('li', { text: t }))))), 'rc-changelog',
            el('small', { class: 'rc-current-version', text: `v${CHANGELOG[0][0]}` })));
        const reset = resetBlock();
        out.push(el('div', { class: 'rc-row rc-end rc-settings-actions' },
            el('small', { class: 'rc-byline', text: 'by MadeByVega' }),
            btn('重新看引导', () => { ui.resetAsk = null; ui.onboardHidden = false; ui.obReview = true; ui.ob = null; ui.open = false; setS({ onboardingDone: false }); }, 'rc-link'),
            typeof api.resetSettings === 'function' ? btn('恢复默认设置', () => { ui.resetAsk = cycleToken(); refresh(); }, 'rc-link') : null));
        if (reset) out.push(reset);
        return out;
    }
    // 计入规则只对当前角色卡生效。
    function specialScenes() {
        const ity = state?.intimacy;
        if (!ity || typeof api.setCardDream !== 'function') return null;
        return el('div', { class: 'rc-special', 'data-tell': 'special' },
            ity.cardAvailable
                ? explained(toggle('特殊场景也算亲密', ity.dream === true, v => act(() => api.setCardDream(v))), '特殊场景', '仅限此卡的梦境、幻境、全息等，允许怀孕且明确有受孕机会时也会判定。', 'intimacy')
                : el('small', { class: 'rc-hint rc-special-nocard', text: '特殊场景按角色卡设置，群聊或没有角色卡时不能设。' }));
    }
    // 恢复默认设置：只重置插件的通用开关，点一下先确认，再点才执行
    function resetBlock() {
        if (typeof api.resetSettings !== 'function') return null;
        const scope = cycleToken();
        if (ui.resetAsk && ui.resetAsk !== scope) ui.resetAsk = null;
        if (!ui.resetAsk) return null;
        return el('div', { class: 'rc-card rc-reset rc-reset-ask', role: 'group', 'aria-label': '恢复默认设置' },
            el('b', { text: '把潮汐月信的开关恢复成默认？' }),
            el('small', { class: 'rc-hint', text: '功能、显示、天候、生日和“告诉角色”这些开关回到默认；智能识别和读取记忆插件会关掉。已关掉的“记录亲密”保持关闭。' }),
            el('small', { class: 'rc-hint', text: '不会动：聊天记录和其中的日期、周期、孕期、亲密记录，连接、密钥和模型选择，模板，方案和角色卡绑定，梦境设置，引导状态，以及酒馆和其他插件。' }),
            el('div', { class: 'rc-row rc-end' },
                btn('取消', () => { ui.resetAsk = null; refresh(); }, 'rc-ghost'),
                btn('恢复默认', () => act(async () => { if (ui.resetAsk !== cycleToken()) throw new Error('页面已切换，请重新操作。'); ui.resetAsk = null; await api.resetSettings(); }, '已恢复默认设置'), 'rc-danger')));
    }

    function panelBody() {
        try {
            const page = ui.tab === 'cycle' ? renderCycle() : ui.tab === 'settings' ? renderSettings() : renderCalendar();
            return page;
        } catch (err) {
            // 某页渲染异常时仍打开面板并显示原因，其他页可切换
            return [el('div', { class: 'rc-card rc-error', role: 'alert' },
                el('b', { text: '这一页暂时无法显示' }),
                el('small', { class: 'rc-hint', text: report('渲染' + ({ cycle: '周期', settings: '设置' }[ui.tab] || '日历') + '页', err) }))];
        }
    }

    // Redraw just the affected calendar card, keeping its grid and any open
    // editor nodes on selection so typing, focus and event handlers survive.
    function updateCalendarMonth(keepGrid, animateSelection = false) {
        const root = currentPanelRoot(), old = q(root, 'rc-month-card');
        if (!old?.parentNode || !ui.open || ui.tab !== 'calendar') { refresh(); return; }
        const nodes = renderCalendar(true), next = nodes.find(n => String(n.className || '').split(/\s+/).includes('rc-month-card'));
        if (!next) return;
        if (keepGrid) {
            const existing = q(old, 'rc-grid-wrap'), replacement = q(next, 'rc-grid-wrap');
            if (existing && replacement?.parentNode && existing.getAttribute?.('data-month') === ui.view) {
                for (const cell of findNodes(existing, n => n.tagName === 'BUTTON' && String(n.className || '').split(/\s+/).includes('rc-cell'), 'button')) {
                    const selected = cell.getAttribute?.('aria-label') === ui.selected;
                    setCls(cell, 'rc-sel', selected);
                    q(cell, 'rc-day-spark')?.remove();
                    if (selected && animateSelection && !reducedMotion()) {
                        const icon = el('span', { class: 'rc-day-spark-icon' });
                        const mark = el('span', { class: 'rc-day-spark', 'aria-hidden': 'true' }, icon);
                        icon.addEventListener('animationend', e => { if (e.target === icon) mark.remove(); }, { once: true });
                        cell.appendChild(mark);
                    }
                }
                replacement.parentNode.insertBefore(existing, replacement); replacement.remove();
            }
        }
        old.parentNode.insertBefore(next, old); old.remove();
        const weather = q(root, 'rc-weather');
        if (weather) {
            const foot = q(root, 'rc-foot-bar');
            const newList = nodes.find(n => hasRcCls(n, 'rc-day-events'));
            const oldList = q(root, 'rc-day-events');
            if (oldList) oldList.remove();
            if (newList && foot?.parentNode) foot.parentNode.insertBefore(newList, foot);
        }
        if (weather && q(weather, 'rc-wx-body') && !ui.wEdit) {
            // 标题行（含「天候」+ head 日期灰字 + 回到今天）与正文一起按选中日期更新，保留 .rc-weather 卡片节点
            const freshWeather = weatherFold(state?.storyDate || null, monthWeather(ui.view));
            const oldKids = [...(weather.childNodes || [])];
            const newKids = [...(freshWeather.childNodes || [])];
            for (const k of newKids) weather.appendChild(k);
            for (const k of oldKids) k.remove();
        }
        const list = q(root, 'rc-ann');
        for (const row of findNodes(list || currentPanelRoot(), n => n.getAttribute?.('data-event-id') && hasRcCls(n, 'rc-item'), '.rc-item')) {
            const id = row.getAttribute('data-event-id');
            const del = findNodes(row, n => n.tagName === 'BUTTON' && (n.getAttribute?.('data-act') === 'del-event' || n.getAttribute?.('data-act') === 'confirm-del-event' || n.textContent === '确认删'), 'button')[0];
            const hiddenByEdit = ui.editing?.id === id && ui.editing.at !== 'day';
            if (del && (hiddenByEdit || (ui.confirmDel === id) !== hasRcCls(del, 'rc-confirm-del-btn'))) del.remove();
            else if (!del && !hiddenByEdit && (state?.events || []).some(ev => ev.id === id)) {
                const acts = findNodes(row, n => hasRcCls(n, 'rc-ev-acts'))[0];
                (acts || row).appendChild(eventDelBtn(id));
            }
        }
        const monthNum = q(root, 'rc-ity-month-num'), ityNow = state?.intimacy?.days;
        if (monthNum && ityNow && ui.view) monthNum.textContent = `本月 ${Object.keys(ityNow).filter(d => d.slice(0, 7) === ui.view && ityNow[d]).length} 天`;
        const sheet = q(root, 'rc-sheet'), current = q(sheet, 'rc-day-drawer');
        if (dayDrawerOpen() && (!current || current.getAttribute('data-drawer-key') !== dayDrawerKey())) {
            const nextDrawer = buildDayDrawer();
            if (nextDrawer) { if (current) { sheet.insertBefore(nextDrawer, current); current.remove(); } else sheet.appendChild(nextDrawer); }
        } else if (current && !dayDrawerOpen()) current.remove();
        const note = q(q(sheet, 'rc-day-drawer'), 'rc-day-drawer-note');
        if (note) { const text = drawerNoteText(); note.textContent = text; setNodeHidden(note, !text); }
        setCls(sheet, 'rc-has-drawer', dayDrawerOpen());
        runDayFlowPostRender();
    }
    function buildSheet() {
        const tabs = { calendar: '日历', cycle: '周期', settings: '设置' };
        const notes = [ui.notice, ui.hostError, ...Object.values(ui.errors)].filter(Boolean);
        const body = el('div', { class: 'rc-body' }, panelBody());
        const drawerNode = buildDayDrawer();
        return el('div', { class: 'rc-sheet' + (drawerNode ? ' rc-has-drawer' : ''), 'data-tab': ui.tab, 'data-owner': ui.tab === 'cycle' && (dual() || isChar()) ? ownerOf(state) : null,
            // 周期与设置页记下作用域：换人设/档案后不把焦点（与正在编辑的原生输入）套到新档案的同位置控件上
            'data-scope': ui.tab === 'cycle' || ui.tab === 'settings' ? cycleToken() : null },
            el('div', { class: 'rc-head' },
                el('b', { class: 'rc-title', text: '潮汐月信' }),
                el('div', { class: 'rc-tabs', role: 'tablist' },
                    Object.entries(tabs).map(([k, t]) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(ui.tab === k), class: 'rc-tab' + (ui.tab === k ? ' rc-on' : ''), text: t, onclick: () => { closeCalSheetState(); clearFirstStartHl(); ui.tab = k; ui.back = null; ui.msg = ''; ui.editing = null; ui.wDay = null; ui.drawerSession = null; ui.drawerNotice = ''; ui.ityDel = null; ui.dayStatus = null; ui.dayReveal = null; ui.pendingReturn = null; cancelDrawerRaf(); ui.anchor = null; ui.storyPick = null; ui.storyAsk = false; ui.pregResult = null; ui.pregReg = null; ui.pregEnd = false; ui.specialAsk = null; ui.resetAsk = null; refresh(); } }))),
                btn('×', closePanel, 'rc-icon rc-close', '关闭')),
            notes.length ? el('div', { class: 'rc-msg rc-error', role: 'alert', text: notes.join('；') + '（详情见控制台 [潮汐月信]）' }) : null,
            ui.msg ? el('div', { class: 'rc-msg', role: 'status', text: ui.msg }) : null,
            body,
            drawerNode,
            buildCalLayer());
    }
    function closeFloating() {
        if (popup) { const r = popup; popup = null; closeNative(r); }
        if (overlay) { const n = overlay; overlay = null; hideLayer(n); }
    }
    function onPanelPopupClosed(r) {
        if (popup !== r) return;
        popup = null;
        // 用户用原生关闭/Esc 关掉：同步面板状态，下次点击可重新打开
        if (!r.byUs && ui.open && ui.where === 'popup') closePanel();
    }
    function placeInline(sheet) {
        const slot = q(drawer, 'rc-inline');
        if (!slot || !connected(slot)) return false;
        placeSheet(slot, sheet);
        if (ui.scrollTo) {
            ui.scrollTo = false;
            // 明确把面板顶端滚到可见处；按钮节点不重建，焦点与页面位置不会被重置
            try { slot.scrollIntoView?.({ block: 'start', inline: 'nearest' }); } catch { /* 旧 WebView 忽略 */ }
        }
        return true;
    }
    function runDayFlowPostRender() {
        const inCal = ui.open && ui.tab === 'calendar';
        if (!inCal) { cancelDrawerRaf(); ui.drawerFresh = false; ui.dayReveal = null; clearCalSheetTimers(); return; }
        if (ui.calSheet) layoutCalSheet();
        const root = currentPanelRoot(), body = q(root, 'rc-body');
        ui.drawerFresh = false;
        if (ui.pendingReturn) {
            const ret = ui.pendingReturn; ui.pendingReturn = null;
            if (body && ret.scope === wxScope(state)) {
                if (ui.view === ret.viewAtOpen || !bodyVisibleRect(body)) {
                    const max = Number.isFinite(body.scrollHeight) && Number.isFinite(body.clientHeight) ? Math.max(0, body.scrollHeight - body.clientHeight) : ret.scrollTop;
                    scrollBodyTo(body, Math.min(Math.max(0, ret.scrollTop), max));
                } else {
                    const cr = rectOf(findDayCell(body, ret.targetDay) || q(body, 'rc-day-row')), vis = bodyVisibleRect(body);
                    if (cr && vis) revealSpanInBody(body, cr.top, cr.bottom, vis.top, vis.bottom);
                }
                restoreFocusToOpener(body, ret.focus);
            }
            return;
        }
        if (dayDrawerOpen()) {
            const laid = layoutDayDrawer();
            ui.dayReveal = null; // 抽屉开着时切选日期不移动背景滚动
            ui.drawerNotice = ''; // 一次性冲突提示已画进当前 DOM；下一次渲染回到实时归属日说明
            return;
        }
        if (ui.dayReveal) {
            const rv = ui.dayReveal; ui.dayReveal = null;
            if (body && rv.scope === wxScope(state) && (ui.manualScrollTick || 0) === rv.manualTick) {
                const vis = bodyVisibleRect(body);
                if (vis) {
                    if (rv.kind === 'select') {
                        const span = dayRevealSpan(body);
                        if (span) revealSpanInBody(body, span.top, span.bottom, vis.top, vis.bottom);
                    } else {
                        const fr = rectOf(q(body, 'rc-day-note') || q(body, 'rc-day-actions'));
                        if (fr) revealSpanInBody(body, fr.top, fr.bottom, vis.top, vis.bottom);
                    }
                }
            }
        }
    }
    function renderPanel() {
        renderPanelInner();
        // 新弹层直接挂载首屏，不一定经过 placeSheet。置顶只在打开当次生效。
        ui.calendarStart = false;
        runDayFlowPostRender();
        const root = ui.where === 'inline' ? q(drawer, 'rc-inline') : (popup && !popup.closing ? popup.host : overlay);
        const revealItems = [];
        const wantReveal = (node, preferStart = false) => { if (node) revealItems.push({ node, preferStart }); };
        // 以下所有面板内定位只滚动 .rc-body，绝不调用 scrollIntoView 把原生弹窗或宿主外层卷走。
        // 细栏天候点开后，把天候折叠滚到正文可见处（从设置直达校正时定位到展开的那一行，不自动聚焦输入框）
        if (ui.focusWeather && ui.open) {
            ui.focusWeather = false;
            const target = q(root, 'rc-weather');
            wantReveal(target && ui.wEdit ? q(target, 'rc-cur') || target : target);
        }
        // 纪念日列表编辑与生日手填编辑均在浮层固定区内（列表编辑替换列表区、生日编辑在固定生日区），
        // 由 layoutCalSheet 直接排进面板可视范围，保存/取消始终可见，无需也不允许滚动外层正文或列表。
        if (ui.focusEvent) ui.focusEvent = false;
        if (ui.focusBday) ui.focusBday = null;
        // 选中日就地保存/取消后：回到这天并把当天记录区就近滚入正文视野；抽屉流程由 runDayFlowPostRender 只滚 .rc-body 处理
        if (ui.focusDayEvents && dayDrawerOpen()) ui.focusDayEvents = false;
        if (ui.focusDayEvents && ui.open && ui.tab === 'calendar') {
            ui.focusDayEvents = false;
            wantReveal(q(root, 'rc-day-events') || q(root, 'rc-day-row'));
        } else if (ui.focusDayEvents && (!ui.open || ui.tab !== 'calendar')) ui.focusDayEvents = false;
        // 从月历/档案“查看判定”跳回周期页：把对应日期那一行定位到正文可见处
        if (ui.focusPreg && ui.open) {
            const date = ui.focusPreg; ui.focusPreg = null; ui.pregFocus = null;
            let row = null;
            try { row = root?.querySelector?.(`[data-preg-date="${date}"]`); } catch { row = null; }
            if (!row && root?.findAll) row = root.findAll(n => n.attributes?.['data-preg-date'] === date)[0] || null;
            wantReveal(row || q(root, 'rc-preg-judge'));
        }
        // 从月历“默认起算日”入口进来：定位到方案里的这一项并给外层容器 1.2 秒细框高亮（不自动聚焦，手机上不弹键盘）
        let wantFirstHl = false;
        if (ui.focusFirstStart && ui.open) {
            ui.focusFirstStart = false;
            wantReveal(q(root, 'rc-plan-start') || q(root, 'rc-plan'));
            wantFirstHl = ui.tab === 'cycle';
        }
        // 从更新提示“去配置智能识别”进来：定位智能识别开关，只滚动正文，不改任何设置
        if (ui.focusSmart && ui.open && ui.tab === 'settings') {
            ui.focusSmart = false;
            wantReveal(q(root, 'rc-smart-toggle'), true);
        } else if (ui.focusSmart && !ui.open) ui.focusSmart = false;
        armPanelReveal(revealItems);
        if (wantFirstHl) armFirstStartHl();
        if (ui.calSheet) scheduleCalSheetLayout(); else clearCalSheetTimers();
    }
    function renderPanelInner() {
        cancelPanelReveal();
        const want = ui.open ? ui.where : null;
        if (want !== 'inline') clear(q(drawer, 'rc-inline'));
        if (want !== 'popup') closeFloating();
        if (!want) return;
        const sheet = buildSheet();
        if (want === 'inline') {
            if (placeInline(sheet)) return;
            ui.where = 'popup'; // 扩展设置不在页面上时改用弹窗
        }
        if (popup && !popup.closing) { placeSheet(popup.host, sheet); return; }
        if (overlay && overlay.parentNode) { placeSheet(overlay, sheet); return; }
        let fallbackSheet = sheet;
        try {
            const rec = openNative(sheet, onPanelPopupClosed, { contained: true });
            if (rec) { popup = rec; return; }
        } catch (err) {
            ui.notice = report('打开酒馆弹窗', err) + '，已改用备用弹层';
            fallbackSheet = buildSheet(); // 带上失败原因
        }
        // 备用：酒馆原生 Popup 不可用时才用自建 dialog
        const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-modal': 'true', 'aria-label': '潮汐月信', onclick: e => { if (e.target === node) closePanel(); } }, fallbackSheet);
        overlay = node;
        showLayer(node, closePanel, () => { if (overlay === node && ui.open) closePanel(); });
        try { fallbackSheet.querySelector?.('.rc-tab.rc-on')?.focus?.({ preventScroll: true }); } catch { /* 忽略 */ }
    }

    // ---------- 首次引导：扩展设置内嵌一份；原生 Popup 可用时另弹一份，打开面板时让位 ----------
    function onboardWanted() {
        const s = S();
        return !!state && s.enabled !== false && !s.onboardingDone && !ui.onboardHidden && !ui.open;
    }
    // 新手引导：一屏设好“我的默认周期”，换角色卡也沿用；不填剧情日期也能开始。
    // 草稿取自已有默认方案或当前玩家周期，重看引导时不会把旧设置恢复出厂；跳过只记下看过引导，不改任何设置
    const OB_FIELDS = ['cycle', 'mode', 'firstStartDay', 'length', 'periodLength', 'regularity', 'variationDays', 'pregnancyEnabled'];
    const obValues = d => JSON.stringify(OB_FIELDS.map(k => d[k] ?? null));
    function onboardStart() {
        const saved = state?.cycleDefault && typeof state.cycleDefault === 'object' ? state.cycleDefault : null;
        const p = pOf('user')?.cycle || (isChar() ? {} : C());
        const int = (v, lo, hi, dflt) => (Number.isInteger(v) && v >= lo && v <= hi ? v : dflt);
        const src = saved || { mode: aboOnly() ? 'abo' : legacyMixOf(state) ? 'legacy' : adv() ? 'advanced' : 'regular', firstStartDay: p.firstStartDay, length: p.length, periodLength: p.periodLength,
            regularity: p.regularity, variationDays: p.variationDays, pregnancyEnabled: p.pregnancy?.enabled === true };
        const d = { cycle: S().cycleEnabled !== false, mode: ['regular', 'advanced', 'abo', 'legacy'].includes(src.mode) && (src.mode !== 'abo' || aboReady()) ? src.mode : 'regular',
            firstStartDay: int(src.firstStartDay, 1, 31, null), length: int(src.length, 14, 90, 28), periodLength: int(src.periodLength, 1, 14, 5),
            regularity: src.regularity === 'irregular' ? 'irregular' : 'regular', variationDays: cycleModule.cycleLengthRange(src).days, pregnancyEnabled: src.pregnancyEnabled === true };
        d.initial = obValues(d);
        return d;
    }
    function onboardCard(where) {
        ui.obThisMount = true; // 这次挂载看过引导（新装、保存、跳过或重看）就不再补弹更新提示
        const draft = ui.ob || (ui.ob = onboardStart());
        const full = typeof api.setupDefaultCycle === 'function';
        // 功能开关草稿：取当前实际设置（重看引导时不会恢复出厂），只把改动过的写回
        const cur = S();
        draft.feat ??= { weatherEnabled: cur.weatherEnabled !== false, calendarEnabled: cur.calendarEnabled !== false, cardBirthday: cur.cardBirthday !== false,
            personaBirthday: cur.personaBirthday !== false, intimacyRecord: cur.intimacyRecord !== false, readMemoryPlugins: cur.readMemoryPlugins === true };
        draft.featInit ??= { ...draft.feat };
        const featPatch = () => Object.fromEntries(Object.entries(draft.feat).filter(([k, v]) => v !== draft.featInit[k]));
        const reviewing = ui.obReview === true;
        // 完成后只提示一次能从哪里再打开（按实际看得到的入口说），重看引导不再提示
        const hintEntry = () => {
            if (reviewing) return;
            const bar = S().barEnabled !== false;
            toast('info', `之后可以点${bar ? '聊天下方的细栏、' : ''}魔法棒菜单里的“潮汐月信”，或扩展设置里的潮汐月信打开。`, 6000);
        };
        const start = () => act(async () => {
            ui.onboardHidden = true;
            const extra = featPatch();
            if (!full || (state?.cycleDefault && obValues(draft) === draft.initial)) { await api.updateSettings({ onboardingDone: true, cycleEnabled: draft.cycle, ...extra }); }
            else {
                const { cycle, initial, feat, featInit, ...rest } = draft;
                await api.setupDefaultCycle({ ...rest, cycleEnabled: cycle, periodLength: Math.min(rest.periodLength, rest.length - 1) });
                if (Object.keys(extra).length) await api.updateSettings(extra);
            }
            ui.obReview = false;
            hintEntry();
        }, full && draft.cycle ? '默认周期存好了，换卡也会沿用。' : '');
        // 直接用默认开始：只记下看过引导，什么设置都不改
        const skip = () => act(async () => { ui.onboardHidden = true; await api.updateSettings({ onboardingDone: true }); ui.obReview = false; hintEntry(); });
        const reg = full ? regularityControl(draft, p => Object.assign(draft, p), true) : null;
        const num = (key, label, lo, hi, dflt, placeholder = '') => field(label, el('input', { class: 'rc-input', type: 'number', min: String(lo), max: String(hi), step: '1', inputmode: 'numeric',
            placeholder, 'aria-label': label, value: draft[key] ?? '',
            oninput: e => { const raw = String(e.target.value ?? '').trim(); draft[key] = raw === '' ? dflt : clampNum(raw, lo, hi, dflt); reg.refreshRange({ [key]: draft[key] }); if (key === 'firstStartDay') syncStart(); },
            onchange: e => { e.target.value = draft[key] ?? ''; } }));
        const modes = Object.fromEntries(Object.entries(CYCLE_MODE_LABELS).filter(([k]) => k !== 'abo' || aboReady()));
        const feat = (key, label, hint) => {
            const control = toggle(label, draft.feat[key], v => { draft.feat[key] = v; if (key === 'calendarEnabled' && bdays) bdays.hidden = !v; }, null, key === 'calendarEnabled' ? '记录纪念日' : null);
            return hint ? explained(control, label, hint, 'onboard') : control;
        };
        // 周期细节默认收起，按需展开；“允许怀孕”放在外面一眼可见。
        // 收起时标题也写出起算日在这里；ABO 不用这一项，只藏起来，草稿里的值保留
        const startBrief = () => (draft.mode === 'abo' ? '' : draft.firstStartDay ? ` · ${draft.firstStartDay}号起算` : ' · 自动起算');
        const sum = full ? el('summary', { text: `周期细节${startBrief()} ›` }) : null;
        const startField = full ? el('div', { class: 'rc-ob-start', hidden: draft.mode === 'abo' },
            explained(num('firstStartDay', '默认起算日（选填）', 1, 31, null, '自动'), '默认起算日', FIRST_START_INFO, 'onboard', 'rc-first-start')) : null;
        const syncStart = () => { if (!sum) return; sum.textContent = `周期细节${startBrief()} ›`; startField.hidden = draft.mode === 'abo'; };
        const details = full ? el('details', { class: 'rc-fold rc-ob-details', open: ui.folds.has('ob-cycle') },
            sum,
            el('div', { class: 'rc-fold-body' },
                el('div', { class: 'rc-opt' }, el('span', { class: 'rc-field-label', text: '周期模式' }), segPick(draft.mode === 'legacy' ? 'advanced' : draft.mode, modes, k => { draft.mode = k; syncStart(); }, '周期模式')),
                el('div', { class: 'rc-row' }, num('length', '周期(天)', 14, 90, 28), num('periodLength', '经期(天)', 1, 14, 5)),
                startField,
                reg.node)) : null;
        if (details) details.addEventListener('toggle', () => { if (details.open) ui.folds.add('ob-cycle'); else ui.folds.delete('ob-cycle'); });
        const body = full ? el('div', { class: 'rc-ob-cycle', hidden: !draft.cycle },
            toggle('允许怀孕', draft.pregnancyEnabled, v => { draft.pregnancyEnabled = v; }),
            details) : null;
        // 生日与纪念日的发送规则：一句话，按实际设置写；要改去日历纪念日的“告诉角色”
        const annNow = S().anniversaries || {};
        const annTellOn = annNow.enabled !== false && (annNow.mode || 'notice') !== 'player';
        // 只说卡和人设读到的生日；手动和剧情里的生日跟纪念日一样发。关着或暂停发送时不暗示正在发
        const paused = S().injectEnabled === false;
        const bdays = el('div', { class: 'rc-ob-sub rc-ob-bdays', hidden: !draft.feat.calendarEnabled },
            feat('cardBirthday', '读取角色卡生日'), feat('personaBirthday', '读取我的人设生日'),
            el('small', { class: 'rc-hint rc-ob-bday-note', text: paused ? '现在暂停发给角色，纪念日和生日照常记录。'
                : !annTellOn ? '纪念日和生日照常记录，现在不发给角色。'
                    : annNow.includeBirthdays === true ? '纪念日和生日当天会告诉角色，从卡和人设读到的生日也算。'
                        : '纪念日和你记下的生日当天会告诉角色；从卡和人设读到的生日只给你看。' }));
        // 识别方式：主推智能识别，说清为什么、发什么、可能计费；只给去配置的入口，不替用户打开
        const s = S(), smartEnabled = s.smartEnabled === true && s.smartAutoEnabled === true;
        const goSmart = () => { ui.focusSmart = true; openPanel('settings', where === 'inline' ? 'inline' : 'popup'); };
        const smartLine = el('div', { class: 'rc-ob-smart', 'data-smart': smartEnabled ? 'on' : 'off' },
            el('b', { class: 'rc-ob-smart-k', text: smartEnabled ? '智能识别已开启' : '推荐开启智能识别' }),
            el('small', { class: 'rc-hint', text: smartEnabled
                ? '每轮会发两次：玩家发送后先等一次只含玩家新消息与必要剧情日期基准的精简识别，角色回复后再完整识别一次，可能计费；前置失败、超时或排队超时照常生成。'
                : '更分得清人物和地点、计划和已经发生的事，识别后可手动校正。开启后正常每轮会发两次：玩家发送后先等一次只含玩家新消息与必要剧情日期基准的精简识别，角色回复后再完整识别一次，可能计费；前置失败、超时或排队超时照常生成。' }),
            smartEnabled ? null : btn('去配置智能识别', goSmart, 'rc-primary rc-ob-smart-go'));
        // 三组：记什么、周期、其他；每组一个小标题，组间一条细线
        const sec = (key, title, ...kids) => el('section', { class: 'rc-ob-sec', 'data-sec': key, 'aria-label': title },
            el('div', { class: 'rc-ob-h', 'aria-hidden': 'true', text: title }), ...kids);
        return el('div', { class: 'rc-sheet rc-onboard', 'aria-label': '潮汐月信 引导' },
            el('div', { class: 'rc-big', text: '潮汐月信' }),
            el('p', { class: 'rc-desc', text: '按剧情记日期、天气、纪念日和周期。' }),
            smartLine,
            el('div', { class: 'rc-ob-feats' },
                sec('record', '记什么',
                    feat('weatherEnabled', '天气与温度'),
                    feat('calendarEnabled', '纪念日'),
                    bdays),
                sec('cycle', '周期',
                    toggle('启用周期', draft.cycle, v => { draft.cycle = v; if (body) body.hidden = !v; }),
                    body),
                sec('more', '其他',
                    feat('intimacyRecord', '亲密记录', '只记日期和是否明写措施，随聊天存档保存。'),
                    feat('readMemoryPlugins', '读取记忆插件', '装了记录场景的记忆插件再开，只读本地。'))),
            el('div', { class: 'rc-ob-foot' },
                el('small', { class: 'rc-hint rc-ob-tell', text: '以后都能在各页改；发不发给角色，看各页的「告诉角色」。' }),
                el('div', { class: 'rc-row rc-end rc-ob-actions' },
                    btn('跳过', skip, 'rc-link'),
                    btn('保存并开始', start, 'rc-primary'))));
    }
    function renderOnboarding() {
        const show = onboardWanted();
        const slot = q(drawer, 'rc-ob-slot');
        if (!show) {
            if (S().onboardingDone) ui.ob = null;
            clear(slot);
            if (obPopup) { const r = obPopup; obPopup = null; closeNative(r); }
            return;
        }
        if (slot && !q(slot, 'rc-onboard')) slot.appendChild(onboardCard('inline')); // 已有则保留正在填写的内容
        if (obPopup || ui.obNativeFailed) return;
        try {
            obPopup = openNative(onboardCard('popup'), r => {
                if (obPopup !== r) return;
                obPopup = null;
                // 用户 Esc/关闭只隐藏本次引导，不改设置
                if (!r.byUs) { ui.onboardHidden = true; refresh(); }
            });
        } catch (err) {
            ui.obNativeFailed = true;
            ui.errors['引导弹窗'] = report('打开引导弹窗', err) + '，可在扩展设置里完成引导';
        }
    }

    // ---------- 重要更新提示：已用过的玩家加载新版后看一次 ----------
    // 宿主 getRecognitionUpdateNotice() 决定是否该弹（null 不弹），busy 时暂缓；缺接口的旧宿主不弹。
    // 本次挂载内只呈现一次：真正显示后确认已读，没显示出来不消费。只读状态，不改开关、连接，不发请求
    let recRec = null, recLayer = null, recTimer = null, recTries = 0, recCheck = null;
    const REC_RETRY = 5000, REC_MAX_TRIES = 24;
    // 可用更新提醒：只有酒馆空闲、无其他弹窗/草稿/生成时才显示；忙时只记待办，不写已读
    let updateAvailable = null, updateRetryTimer = null;
    const UPDATE_RETRY = 3000;
    function clearUpdateRetry() {
        if (updateRetryTimer == null) return;
        clearTimeout(updateRetryTimer);
        updateRetryTimer = null;
    }
    function scheduleUpdateRetry() {
        if (updateRetryTimer != null || ui.destroyed) return;
        const p = updateAvailable;
        if (!p || p.state !== 'pending') return;
        updateRetryTimer = setTimeout(() => {
            updateRetryTimer = null;
            if (ui.destroyed) return;
            try { maybeShowUpdateAvailable(); } catch { /* 下次重试 */ }
        }, UPDATE_RETRY);
        updateRetryTimer?.unref?.();
    }
    function updatePromptBlocked(meta) {
        if (ui.destroyed) return true;
        if (doc.hidden === true || (doc.visibilityState && doc.visibilityState !== 'visible')) return true;
        if (!state || S().enabled === false) return true;
        if (onboardWanted() || !S().onboardingDone || ui.obReview) return true;
        if (ui.open || popup || overlay || obPopup || pregnancyNoticeLayer || ui.pregNoticeId) return true;
        if (recRec || recLayer || recTimer || recCheck) return true;
        if (updateAsk || reloading || pending > 0 || ui.busy === true) return true;
        if (statusPushed && pushedStatus && pushedStatus !== 'available') return true;
        if (state.updateStatus && state.updateStatus !== 'available') return true;
        if (hasUnsavedWork() || recPageBusy()) return true;
        if (typeof meta?.isBusy === 'function') {
            try { if (meta.isBusy() === true) return true; } catch { return true; }
        }
        try {
            if (doc.querySelector?.('dialog[open], .popup[open]')) return true;
            if (Array.isArray(doc.topLayer) && doc.topLayer.length) return true;
        } catch { return true; }
        return false;
    }
    function cancelUpdateAvailable() {
        clearUpdateRetry();
        const p = updateAvailable;
        if (!p) return;
        updateAvailable = null;
        if (p.state === 'open') {
            try { p.popup?.completeCancelled?.(); } catch { /* 关闭失败不阻塞 */ }
            return;
        }
        try { p.meta.onSkipped?.(); } catch { /* 忽略 */ }
        try { p.resolve?.(false); } catch { /* 忽略 */ }
    }
    function maybeShowUpdateAvailable() {
        const p = updateAvailable;
        if (!p || p.state !== 'pending') { clearUpdateRetry(); return; }
        if (typeof p.meta.isCurrent === 'function') {
            let ok = false;
            try { ok = p.meta.isCurrent() === true; } catch { ok = false; }
            if (!ok) { cancelUpdateAvailable(); return; }
        }
        if (updatePromptBlocked(p.meta)) { scheduleUpdateRetry(); return; }
        clearUpdateRetry();
        p.state = 'opening';
        let result;
        try {
            result = notifyUpdate('available', null, null, {
                ...p.meta,
                onPopup: popup => { if (updateAvailable === p) { p.state = 'open'; p.popup = popup; clearUpdateRetry(); } },
                onClosed: () => { clearUpdateRetry(); if (updateAvailable === p) updateAvailable = null; },
            });
        } catch {
            updateAvailable = null;
            try { p.meta.onSkipped?.(); } catch { /* 忽略 */ }
            p.resolve?.(false);
            return;
        }
        Promise.resolve(result).then(shown => {
            if (updateAvailable === p && p.state === 'opening' && !p.popup) {
                updateAvailable = null;
                p.resolve?.(shown === true);
                return;
            }
            p.resolve?.(shown === true);
        }, () => {
            if (updateAvailable === p && p.state !== 'open') updateAvailable = null;
            p.resolve?.(false);
        });
    }
    function notifyUpdateAvailable(meta) {
        if (ui.destroyed || !meta || typeof meta !== 'object') return Promise.resolve(false);
        if (updateAvailable) {
            if (updateAvailable.meta?.key && meta.key && updateAvailable.meta.key === meta.key) return updateAvailable.promise;
            if (updateAvailable.state === 'open') return Promise.resolve(false);
            cancelUpdateAvailable();
        }
        let resolve;
        const promise = new Promise(r => { resolve = r; });
        updateAvailable = { meta, state: 'pending', promise, resolve, popup: null };
        maybeShowUpdateAvailable();
        return promise;
    }
    // 只在确认已显示后调用。宿主返回 false 或出错时不算保存成功，关闭时还会再试一次
    function recAck() {
        if (ui.recAcked || ui.destroyed) return;
        if (ui.recAcking) { ui.recAckAgain = true; return; }
        ui.recAcking = true;
        const fail = err => {
            ui.recAcking = false;
            if (err) report('记录更新提示已读', err);
            if (ui.recAckAgain) { ui.recAckAgain = false; recAck(); }
        };
        let r;
        try { r = api.acknowledgeRecognitionUpdate?.(); } catch (err) { fail(err); return; }
        Promise.resolve(r).then(v => {
            if (v === false) { fail(null); return; }
            ui.recAcking = false; ui.recAckAgain = false; ui.recAcked = true;
        }, fail);
    }
    // 原生弹窗确实挂到页面上才算显示
    const recMounted = rec => {
        const d = rec?.p?.dlg;
        return !!d && connected(d) && (d.open === true || !!d.hasAttribute?.('open'));
    };
    function recDisplayed() {
        if (ui.recDisplayed) return;
        ui.recDisplayed = true;
        clearTimeout(recCheck); recCheck = null;
        recAck();
    }
    // 页面上有其他弹窗、正在输入或编辑消息时让开
    function recPageBusy() {
        if (doc.hidden === true || (doc.visibilityState && doc.visibilityState !== 'visible')) return true;
        const a = doc.activeElement;
        if (a && a.id !== 'send_textarea' && (isField(a) || a.isContentEditable === true)) return true;
        try {
            if (doc.querySelector?.('dialog[open], #curEditTextarea, .mes_edit_textarea')) return true;
            const send = doc.querySelector?.('#send_textarea');
            if (send && String(send.value ?? '').trim()) return true;
        } catch { return true; }
        return false;
    }
    function recBlocked(n) {
        if (n.busy === true || ui.open || popup || overlay || obPopup || pregnancyNoticeLayer || ui.pregNoticeId) return true;
        if (onboardWanted() || !S().onboardingDone || ui.obReview) return true;
        if (updateAsk || reloading || pending > 0) return true;
        const st = statusPushed ? pushedStatus : state?.updateStatus;
        if (st === 'waiting' || st === 'pending') return true;
        return hasUnsavedWork() || recPageBusy();
    }
    function recRetryLater() {
        if (recTimer || recTries >= REC_MAX_TRIES || ui.destroyed) return;
        recTries++;
        recTimer = setTimeout(() => { recTimer = null; if (!ui.destroyed) renderRecognitionNotice(); }, REC_RETRY);
    }
    function renderRecognitionNotice() {
        if (ui.recShown || ui.recFailed || ui.obThisMount || recRec || recLayer || typeof api.getRecognitionUpdateNotice !== 'function') return;
        if (!state || S().enabled === false) return;
        let n = null;
        try { n = api.getRecognitionUpdateNotice(); } catch (err) { report('读取更新提示', err); ui.recFailed = true; return; }
        if (!n || typeof n !== 'object') return;
        if (recBlocked(n)) { recRetryLater(); return; }
        clearTimeout(recTimer); recTimer = null;
        showRecognitionNotice();
        try { maybeShowUpdateAvailable(); } catch { /* 更新提醒稍后再试 */ }
    }
    function closeRecognitionNotice(next) {
        if (!recRec && !recLayer) return;
        recDisplayed(); // 能点到按钮或按 Esc，说明已经显示
        ui.recNext = next || null;
        if (recRec) closeNative(recRec);
        else if (recLayer) { const node = recLayer; hideLayer(node); if (recLayer === node) recClosed(); } // 旧 WebView 没有 close 事件时补上
    }
    function recClosed() {
        recRec = null; recLayer = null;
        clearTimeout(recCheck); recCheck = null;
        if (ui.destroyed) return;
        if (ui.recDisplayed) recAck(); // 显示时没保存成功的，关闭时再试
        ui.recNext = null;
        try { maybeShowUpdateAvailable(); } catch { /* 更新提醒稍后再试 */ }
    }
    // 所有老用户同一份，不按智能识别或“告诉角色”开关分稿；新装只看引导。
    // 只有点“生日也告诉角色”才写 includeBirthdays，关闭、遮罩、Esc 和“保持原样”都不改设置
    const REC_TITLE = '潮汐月信已更新';
    const REC_PARAS = [
        '纪念日照常记。只有在日历里打开「告诉角色」，才会发给角色。',
        '从角色卡和你的人设里读到的生日，默认只给你看。要不要也告诉角色？两个选择都不会替你打开「告诉角色」。',
    ];
    function recIncludeBirthdays() {
        const ann = S().anniversaries || {};
        if (ann.includeBirthdays === true) return;
        try {
            Promise.resolve(api.updateSettings({ anniversaries: { ...ann, includeBirthdays: true } })).then(() => refresh(), err => report('保存生日也告诉角色', err));
        } catch (err) { report('保存生日也告诉角色', err); }
    }
    function recognitionNoticeSheet() {
        const close = () => closeRecognitionNotice();
        return el('div', { class: 'rc-sheet rc-recnotice' },
            el('div', { class: 'rc-head rc-row' }, el('b', { class: 'rc-title', text: REC_TITLE }), el('span', { class: 'rc-grow' }), btn('×', close, 'rc-icon rc-close', '关闭')),
            el('div', { class: 'rc-body' },
                ...REC_PARAS.map(t => el('p', { class: 'rc-recnotice-text', text: t })),
                el('small', { class: 'rc-hint rc-recnotice-more', text: '常规周期的起算日，日历里点「默认起算日」直达；删掉的人设生日，可在纪念日里重新保存。' }),
                el('div', { class: 'rc-row rc-end rc-recnotice-actions' },
                    btn('保持原样', close, 'rc-ghost rc-recnotice-keep'),
                    btn('生日也告诉角色', () => { recIncludeBirthdays(); closeRecognitionNotice(); }, 'rc-primary rc-recnotice-birthdays'))));
    }
    function showRecognitionNotice() {
        ui.recShown = true;
        let rec = null;
        try {
            rec = openNative(recognitionNoticeSheet(), r => {
                if (recRec !== r || ui.destroyed) return;
                if (r.error && !ui.recDisplayed) {
                    // 原生弹窗没显示出来就失败了：不记已读，改用备用弹层一次
                    recRec = null; ui.recNext = null;
                    clearTimeout(recCheck); recCheck = null;
                    try { r.p?.dlg?.remove?.(); } catch { /* 清掉残留，避免与备用弹层重叠 */ }
                    showRecognitionLayer();
                    return;
                }
                if (!r.error) ui.recDisplayed = true; // 正常关闭说明显示过
                recClosed();
            });
        } catch (err) { report('打开更新提示', err); rec = null; }
        if (!rec) { showRecognitionLayer(); return; }
        recRec = rec;
        if (recMounted(rec)) { recDisplayed(); return; }
        // 还看不出是否挂载：稍后再确认一次，确认不了就等正常关闭时再记
        recCheck = setTimeout(() => {
            recCheck = null;
            if (!ui.destroyed && recRec === rec && !rec.closing && recMounted(rec)) recDisplayed();
        }, 300);
    }
    function showRecognitionLayer() {
        if (ui.recLayerTried || ui.destroyed) { ui.recFailed = true; return; }
        ui.recLayerTried = true;
        try {
            const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog rc-recnotice-layer', 'aria-modal': 'true', 'aria-label': REC_TITLE, onclick: e => { if (e.target === node) closeRecognitionNotice(); } }, recognitionNoticeSheet());
            recLayer = node;
            showLayer(node, () => closeRecognitionNotice(), () => { if (recLayer === node) recClosed(); });
            if (connected(node)) recDisplayed();
            else throw new Error('备用弹层未挂载');
        } catch (err) {
            if (recLayer) { const node = recLayer; recLayer = null; try { node.remove(); } catch { /* 忽略 */ } }
            ui.recFailed = true; // 没显示出来：不记已读，下次加载再看
            report('打开更新提示', err);
        }
    }
    const onRecVisible = () => { if (!ui.destroyed && doc.visibilityState === 'visible') { try { renderRecognitionNotice(); } catch (err) { report('显示更新提示', err); } try { maybeShowUpdateAvailable(); } catch { /* 更新提醒稍后再试 */ } } };
    doc.addEventListener?.('visibilitychange', onRecVisible);

    // ---------- 魔法棒与扩展设置 ----------
    function renderWand() {
        const menu = byId('extensionsMenu');
        if (!menu) return;
        if (!connected(wand)) {
            // 宿主/主题克隆替换了菜单项：接管页面上已有的那个，避免出现两个“潮汐月信”
            const found = byId('rc_wand');
            if (found && found !== wand) wand = found;
        }
        // 与酒馆原生菜单项一致：图标用 <i class="... extensionsMenuExtensionButton">（原生给 20px 宽高并居中），
        // 外层不加 flexGap5，沿用 #extensionsMenu 自带的内边距和列间距，图标和文字与上下项对齐
        if (!wand) {
            wand = el('div', { id: 'rc_wand', class: 'list-group-item flex-container interactable', tabindex: '0', role: 'button', title: '潮汐月信', 'data-rc-act': 'popup' },
                el('i', { class: 'fa-solid fa-calendar-days extensionsMenuExtensionButton', 'aria-hidden': 'true' }),
                el('span', { text: '潮汐月信' }));
        } else if (/\bflexGap5\b/.test(wand.className || '')) {
            wand.className = String(wand.className).replace(/\s*\bflexGap5\b/, '');
        }
        if (wand.parentNode !== menu) menu.appendChild(wand);
    }
    function drawerToggle(label, key) {
        return el('label', { class: 'rc-switch' },
            el('input', { type: 'checkbox', class: 'rc-set-' + key, 'data-rc-set': key }),
            el('span', { class: 'rc-switch-track', 'aria-hidden': 'true' }),
            el('span', { class: 'rc-switch-text', text: label }));
    }
    function buildDrawer() {
        return el('div', { id: 'rc_settings', class: 'inline-drawer' },
            el('div', { class: 'inline-drawer-toggle inline-drawer-header' },
                el('b', { text: '潮汐月信' }),
                el('div', { class: 'inline-drawer-icon fa-solid fa-circle-chevron-down down' })),
            el('div', { class: 'inline-drawer-content' },
                el('div', { class: 'rc-root rc-drawer' },
                    drawerToggle('启用', 'enabled'),
                    drawerToggle('聊天下方细栏', 'barEnabled'),
                    drawerToggle('剧情状态栏', 'storyCardEnabled'),
                    el('div', { class: 'rc-row' },
                        actBtn('打开潮汐月信', 'inline', null, 'rc-primary rc-open-main'),
                        actBtn('设置', 'inline', 'settings', 'rc-ghost rc-open-settings')),
                    el('div', { class: 'rc-msg rc-error rc-drawer-msg', role: 'status', hidden: true }),
                    el('div', { class: 'rc-msg rc-update rc-drawer-update', role: 'status', hidden: true },
                        el('span', { class: 'rc-update-text' }),
                        el('button', { type: 'button', class: 'rc-btn rc-ghost rc-update-manage', text: '管理扩展', title: '前往管理扩展', 'aria-label': '前往管理扩展', 'data-rc-act': 'manage-update', hidden: true }),
                        el('button', { type: 'button', class: 'rc-btn rc-ghost rc-update-btn', text: '刷新', title: '刷新页面使更新生效', 'aria-label': '刷新页面使更新生效', 'data-rc-act': 'reload-update', hidden: true })),
                    el('div', { class: 'rc-ob-slot' }),
                    el('div', { class: 'rc-inline' }))));
    }
    // 抽屉只建一次，之后原地更新；宿主替换/克隆后接管页面上现有的 #rc_settings
    function renderDrawer() {
        const host = byId('extensions_settings2');
        if (!connected(drawer)) {
            const found = byId('rc_settings');
            if (found && found !== drawer && q(found, 'rc-inline')) drawer = found;
        }
        if (!drawer && !host) return;
        if (!drawer) drawer = buildDrawer();
        if (!connected(drawer)) { if (!host) return; host.appendChild(drawer); }
        const s = S();
        for (const [k, v] of [['enabled', s.enabled !== false], ['barEnabled', s.barEnabled !== false], ['storyCardEnabled', s.storyCardEnabled === true]]) {
            const cb = q(drawer, 'rc-set-' + k);
            if (cb && cb.checked !== v) cb.checked = v;
        }
        const inline = ui.open && ui.where === 'inline';
        for (const [cls, on, text, openText] of [['rc-open-main', inline, '打开潮汐月信', '收起潮汐月信'], ['rc-open-settings', inline && ui.tab === 'settings', '设置', '收起设置']]) {
            const b = q(drawer, cls);
            if (!b) continue;
            const t = on ? openText : text;
            if (b.textContent !== t) b.textContent = t; // 只改文字，不换节点
            b.setAttribute('aria-expanded', String(on));
        }
    }
    // 更新提示：只认宿主给出的已知状态；pending 时才给刷新按钮
    // 宿主经 updateStatus() 推送的状态优先于 getState().updateStatus
    let pushedStatus, statusPushed = false;
    function updateHint() {
        const st = statusPushed ? pushedStatus : state?.updateStatus;
        if (!Object.hasOwn(UPDATE_HINTS, st)) return null;
        return { text: UPDATE_HINTS[st], reload: st === 'pending' && typeof api.reloadUpdated === 'function', manage: st === 'available' };
    }
    // 交给主线重新确认刷新（主线决定是否弹出确认）；不经 act 排队，避免被其他操作挡住
    let reloading = false;
    function reloadUpdated() {
        if (reloading || typeof api.reloadUpdated !== 'function') return;
        reloading = true;
        Promise.resolve().then(() => api.reloadUpdated())
            .catch(err => { ui.notice = report('刷新', err); })
            .finally(() => { reloading = false; if (!ui.destroyed) refresh(); });
    }
    // 抽屉里的更新提示原地改文字与显隐，不重建抽屉，内嵌面板里的编辑不受影响
    function renderUpdateBox() {
        if (!drawer) return;
        let box = q(drawer, 'rc-drawer-update');
        const up = updateHint();
        if (!box) {
            if (!up) return;
            const root = q(drawer, 'rc-drawer');
            if (!root) return;
            box = el('div', { class: 'rc-msg rc-update rc-drawer-update', role: 'status' }, el('span', { class: 'rc-update-text' }),
                el('button', { type: 'button', class: 'rc-btn rc-ghost rc-update-manage', text: '管理扩展', title: '前往管理扩展', 'aria-label': '前往管理扩展', 'data-rc-act': 'manage-update' }),
                el('button', { type: 'button', class: 'rc-btn rc-ghost rc-update-btn', text: '刷新', title: '刷新页面使更新生效', 'aria-label': '刷新页面使更新生效', 'data-rc-act': 'reload-update' }));
            root.insertBefore(box, q(root, 'rc-ob-slot'));
        }
        const text = q(box, 'rc-update-text'), b = q(box, 'rc-update-btn'), m = q(box, 'rc-update-manage');
        const t = up ? up.text : '';
        if (text && text.textContent !== t) text.textContent = t;
        setHidden(box, !up);
        if (b) setHidden(b, !up?.reload);
        if (m) setHidden(m, !up?.manage);
    }
    function setHidden(n, h) { if (n.hidden !== h) n.hidden = h; }
    function settingsUpdateCard() {
        return el('div', { class: 'rc-card rc-update rc-settings-update', role: 'status' },
            el('span', { class: 'rc-update-text' }),
            el('span', { class: 'rc-row rc-update-actions' },
                actBtn('管理扩展', 'manage-update', null, 'rc-ghost rc-update-manage', '前往管理扩展'),
                actBtn('刷新', 'reload-update', null, 'rc-ghost rc-update-btn', '刷新页面使更新生效')));
    }
    function fillUpdate(card, up) {
        const text = q(card, 'rc-update-text'), b = q(card, 'rc-update-btn'), m = q(card, 'rc-update-manage');
        if (text && text.textContent !== up.text) text.textContent = up.text;
        if (b) setHidden(b, !up.reload);
        if (m) setHidden(m, !up.manage);
        return card;
    }
    // 打开中的设置页：只增删改顶部提示卡，不重建面板
    function patchSettingsUpdate() {
        if (!ui.open || ui.tab !== 'settings') return;
        const root = ui.where === 'inline' ? q(drawer, 'rc-inline') : (popup && !popup.closing ? popup.host : overlay);
        const body = q(root, 'rc-body');
        if (!body) return;
        const card = q(body, 'rc-settings-update');
        const up = updateHint();
        if (!up) { card?.remove(); return; }
        if (card) fillUpdate(card, up);
        else body.insertBefore(fillUpdate(settingsUpdateCard(), up), body.childNodes?.[0] ?? null);
    }
    function pushUpdateStatus(status) {
        if (ui.destroyed) return;
        statusPushed = true;
        pushedStatus = Object.hasOwn(UPDATE_HINTS, status) ? status : null;
        if (pushedStatus !== 'available') cancelUpdateAvailable();
        try { renderUpdateBox(); patchSettingsUpdate(); } catch (err) { report('显示更新提示', err); }
        try { maybeShowUpdateAvailable(); } catch { /* 更新提醒稍后再试 */ }
    }

    // ---------- 未保存内容检测（供主线决定能否自动刷新） ----------
    // 输入了但还没触发 change 的字段（周期天数、阶段名等 onchange 才保存的输入框）
    const dirtyFields = new Set();
    const isField = t => !!t && ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) && !['checkbox', 'radio', 'button'].includes(t.type ?? t.getAttribute?.('type'));
    function eventDirty(d) {
        if (!d) return false;
        if (!d.id) return !!String(d.title || '').trim() || !!String(d.note || '').trim() || !!d.ymd?.touched;
        const ev = (state?.events || []).find(x => x.id === d.id);
        return !ev || ['title', 'date', 'type'].some(k => String(d[k] ?? '') !== String(ev[k] ?? '')) || String(d.note ?? '').trim() !== String(ev.note ?? '').trim();
    }
    function connDirty(d) {
        if (!d) return false;
        if (String(d.key || '').trim()) return true;
        if (!d.id) return ['name', 'url', 'model'].some(k => String(d[k] || '').trim());
        let old = null;
        try { old = (api.listCustomConnections?.() || []).find(x => x?.id === d.id); } catch { return true; }
        if (!old) return true;
        return ['name', 'url', 'model'].some(k => String(d[k] || '') !== String(old[k] || '')) || (d.rememberKey !== false) !== (old.rememberKey !== false);
    }
    function draftsDirty() {
        for (const [dk, v] of Object.entries(ui.drafts || {})) {
            const i = dk.indexOf(':');
            let view;
            try { view = api.getPromptView?.(dk.slice(0, i), dk.slice(i + 1)); } catch { return true; }
            if (String(v ?? '').trim() !== String(view?.template ?? '').trim()) return true;
        }
        return false;
    }
    function onboardDirty() {
        const d = ui.ob;
        if (!d || S().onboardingDone) return false;
        const cycleDirty = typeof d.initial === 'string' ? obValues(d) !== d.initial : d.cycle !== (S().cycleEnabled !== false);
        const featDirty = d.feat && d.featInit
            ? Object.keys(d.feat).some(k => d.feat[k] !== d.featInit[k])
            : false;
        return cycleDirty || featDirty;
    }
    function hasUnsavedWork() {
        if (ui.destroyed) return false;
        if (pending > 0 || reloading) return true;
        for (const n of dirtyFields) { if (connected(n)) return true; dirtyFields.delete(n); }
        return eventDirty(ui.editing) || connDirty(ui.conn) || draftsDirty() || onboardDirty() || modelDraftsDirty() || weatherDirty()
            || smartLimitDraftDirty()
            || !!ui.anchor?.touched || !!ui.storyPick?.touched || !!ui.pregReg?.touched // 已输入但未保存的年月日与孕周
            || (!!ui.personaBday && (ui.personaBday.month !== ui.personaBday.initialMonth || ui.personaBday.day !== ui.personaBday.initialDay))
            || (!!ui.cardBday && (ui.cardBday.month !== ui.cardBday.initialMonth || ui.cardBday.day !== ui.cardBday.initialDay))
            || !!String(ui.scheme?.name ?? '').trim() // 未保存的方案名称
            || (!!ui.bindPick && !!ui.bindTouched && !!String(ui.bindName ?? '').trim()) // 新方案名称草稿
            || (ui.aboSupDays !== undefined && String(ui.aboSupDays).trim() !== '') // 未用的抑制剂天数
            || (typeof ui.bgDraft === 'string' && ui.bgDraft.trim() !== (typeof S().backgroundGuidance === 'string' && S().backgroundGuidance.trim() ? S().backgroundGuidance.trim() : str(state?.defaultBackgroundGuidance))); // 叙事提示草稿
    }
    function modelDraftsDirty() {
        return Object.entries(ui.modelDrafts || {}).some(([id, v]) => String(v ?? '').trim() !== smartModelOf(S(), id));
    }
    function weatherDirty() {
        const changed = d => !!d && Object.keys(d.vals).some(k => String(d.vals[k] ?? '').trim() !== String(d.orig[k] ?? '').trim());
        const d = ui.wEdit;
        return changed(d) || (!!d && JSON.stringify(d.climate) !== JSON.stringify(d.origClimate)) || changed(ui.wDay);
    }
    function renderStatus() {
        renderUpdateBox();
        const box = q(drawer, 'rc-drawer-msg');
        if (!box) return;
        const text = [ui.notice, ui.hostError, ...Object.values(ui.errors)].filter(Boolean).join('；');
        if (box.textContent !== text) box.textContent = text;
        box.hidden = !text;
    }

    function render() {
        if (ui.destroyed) return;
        // 共享 ⓘ 的同卡互斥状态每次重绘重新开始，旧节点不再引用
        ui.infoOpen = new Map();
        // 各部件独立渲染：一处异常不会连带入口、面板一起失效；抽屉先建好，内嵌面板与引导才有位置
        const parts = { 扩展设置: renderDrawer, 细栏: renderBar, 剧情状态栏: renderStoryCard, 面板: renderPanel, 新孕情: renderPregnancyNotice, 引导: renderOnboarding, 更新提示: renderRecognitionNotice, 可用更新提醒: maybeShowUpdateAvailable, 魔法棒入口: renderWand };
        for (const [name, fn] of Object.entries(parts)) {
            try {
                fn();
                delete ui.errors[name];
            } catch (err) {
                ui.errors[name] = report('渲染' + name, err);
                if (name === '面板' && ui.open) renderPanelFallback();
            }
        }
        try { renderStatus(); } catch (err) { report('显示状态', err); }
    }
    // 面板主体都无法构建时的最小可关闭面板，保证点击入口一定有可见反馈
    function renderPanelFallback() {
        try {
            const sheet = el('div', { class: 'rc-sheet' },
                el('div', { class: 'rc-head' }, el('b', { class: 'rc-title', text: '潮汐月信' }), btn('×', closePanel, 'rc-icon rc-close', '关闭')),
                el('div', { class: 'rc-body' },
                    el('div', { class: 'rc-card rc-error', role: 'alert' },
                        el('b', { text: '面板无法显示' }),
                        el('small', { class: 'rc-hint', text: [ui.hostError, ui.errors['面板']].filter(Boolean).join('；') + '（详情见控制台 [潮汐月信]）' }))));
            if (ui.where === 'inline' && placeInline(sheet)) return;
            closeFloating();
            const node = el('dialog', { class: 'rc-root rc-overlay rc-dialog', 'aria-label': '潮汐月信' }, sheet);
            overlay = node;
            showLayer(node, closePanel, () => { if (overlay === node && ui.open) closePanel(); });
        } catch (err) {
            globalThis.console?.error?.('[潮汐月信] 备用面板也无法显示', err);
        }
    }
    // 天候草稿按聊天归属：宿主提供 weatherChatKey 时以它为准（同名不同聊天、或未打开聊天也会清空）；
    // 旧宿主没有该字段时退回“玩家 + 当前角色”名字。归属变化即丢弃未保存的校正、单日修改与历史缓存
    const wxScope = st => {
        if (Object.hasOwn(st, 'weatherChatKey')) return JSON.stringify(['chat', typeof st.weatherChatKey === 'string' ? st.weatherChatKey : null]);
        const people = Array.isArray(st?.weather?.people) ? st.weather.people : [];
        const nameOf = id => str(people.find(p => p && p.id === id)?.name);
        return JSON.stringify([nameOf('user'), nameOf('character')]);
    };
    function readState(v) {
        if (v && (v.weatherChatKey !== state?.weatherChatKey || v.cycleSchemeScope !== state?.cycleSchemeScope || !v.smartStatus)) ui.smartCursor = null;
        state = v && typeof v === 'object' ? v : state;
        ui.monthCache = null;
        const personaScope = typeof state?.personaBirthdayOverride?.scope === 'string' ? state.personaBirthdayOverride.scope : null;
        if (ui.personaScope !== undefined && personaScope !== ui.personaScope) ui.personaBday = null;
        ui.personaScope = personaScope;
        const cBdayScope = cardBdayScopeNow();
        if (ui.cardBdayScope !== undefined && cBdayScope !== ui.cardBdayScope) ui.cardBday = null;
        ui.cardBdayScope = cBdayScope;
        const scope = v && typeof v === 'object' ? wxScope(v) : ui.wxScope;
        if (ui.wxScope !== undefined && scope !== ui.wxScope) { ui.wEdit = null; ui.wDay = null; ui.wHist = null; ui.pregResult = null; ui.pregReg = null; ui.pregEnd = false; ui.hideArm = false;
            // 换聊天（含同名不同聊天、面板关闭时）：旧卡的月份、选中日、日期与纪念日草稿都不带过来
            ui.view = null; ui.viewStory = undefined; ui.viewManual = false; ui.selected = null;
            ui.storyPick = null; ui.storyAsk = false; if (ui.msg === YMD_MSG) ui.msg = ''; ui.personaBday = null; ui.cardBday = null; closeCalSheetState();
            ui.editing = null; ui.confirmDel = null; ui.anchor = null; ui.discOpen = false; ui.scheme = null;
            resetDayFlowState(); }
        ui.wxScope = scope;
        // 周期作用域换了（同一聊天换玩家人设、换编辑档案、开关进阶模式、换聊天）：丢掉旧作用域的周期草稿、确认与临时结果；
        // 日历、天候等与周期无关的状态不在这里清
        const cs = scopeOf(state);
        if (ui.cycleScope !== undefined && cs !== ui.cycleScope) clearOwnerLocal();
        ui.cycleScope = cs;
        // 我的方案：换玩家人设或方案列表里不再有被确认的那条时，取消旧确认与名称草稿
        const pk = personaKey(state);
        if (ui.schemePersona !== undefined && pk !== ui.schemePersona) ui.scheme = null;
        ui.schemePersona = pk;
        if (ui.scheme?.confirm?.id && ![...schemesOf(), ...allSchemesOf()].some(x => x.id === ui.scheme.confirm.id)) ui.scheme.confirm = null;
        // 验孕棒结果只属于当时的剧情日：日期一变即丢弃，日期再回来也不复现
        if (ui.pregResult && (state?.storyDate ?? null) !== ui.pregResult.date) ui.pregResult = null;
        ui.hostError = v && typeof v === 'object' ? '' : report('读取状态', new Error('宿主返回了空状态'));
    }
    // 指针按在面板内时推迟重绘：输入框 blur→change 写入引起的重建不会换掉正被点的按钮而吞掉点击
    let holdTimer = null;
    let hideTimer = null;
    function hold(e) {
        let t = e?.target;
        if (t && t.nodeType === 3) t = t.parentNode;
        if (!t?.closest?.('.rc-root')) return;
        clearTimeout(holdTimer);
        ui.hold = true;
    }
    function release(delay) {
        clearTimeout(holdTimer);
        holdTimer = setTimeout(() => {
            ui.hold = false;
            if (ui.deferred && !ui.destroyed) { ui.deferred = false; render(); }
        }, delay);
    }
    const draw = () => { if (ui.hold) ui.deferred = true; else render(); };
    // s：宿主已算好的完整状态（带 settings 的对象）时直接用，不再 getState；否则向宿主读取
    const fullState = s => !!s && typeof s === 'object' && typeof s.then !== 'function' && !!s.settings && typeof s.settings === 'object';
    function refresh(s) {
        if (ui.destroyed) return;
        if (fullState(s)) { readState(s); draw(); return; }
        try { s = api.getState(); } catch (err) {
            // 宿主状态读取失败：保留上次状态继续渲染，面板内显示原因
            ui.hostError = report('读取状态', err);
            draw();
            return;
        }
        if (s && typeof s.then === 'function') {
            s.then(v => { readState(v); draw(); }, err => { ui.hostError = report('读取状态', err); draw(); });
            return;
        }
        readState(s);
        draw();
    }
    // 宿主推送（view.refresh(s) 或旧宿主的无参 view.refresh()）：先收下状态；
    // 有操作进行中时等操作结束统一重绘一次，操作较久时由计时兜底先画出来
    let pushTimer = null;
    const PUSH_WAIT = 300;
    function clearPushWait() { clearTimeout(pushTimer); pushTimer = null; }
    function hostRefresh(s) {
        if (ui.destroyed) return;
        if (!pending) { ui.pushSeq++; clearPushWait(); refresh(s); return; }
        const take = v => {
            const personaDraft = ui.personaBday;
            readState(v);
            if (v && typeof v === 'object') ui.pushSeq++;
            // 保存仍在等待时切换人设，也要立即从屏幕移除旧人设草稿，不能等异步操作结束。
            if (personaDraft && !ui.personaBday) draw();
        };
        if (fullState(s)) take(s);
        else {
            let v;
            try { v = api.getState(); } catch (err) { ui.hostError = report('读取状态', err); return void draw(); }
            // 异步宿主：状态到了再收下；操作已结束时直接重绘
            if (v && typeof v.then === 'function') { v.then(x => { take(x); if (!pending) draw(); }, err => { ui.hostError = report('读取状态', err); draw(); }); return; }
            take(v);
        }
        if (!pushTimer) pushTimer = setTimeout(() => { pushTimer = null; if (!ui.destroyed) draw(); }, PUSH_WAIT);
    }

    // ---------- 入口事件委托（document 捕获阶段，先于主题与宿主的冒泡处理） ----------
    function actTarget(e) {
        let t = e?.target;
        if (t && t.nodeType === 3) t = t.parentNode;
        return t?.closest?.('[data-rc-act]') || null;
    }
    function runAct(node, e) {
        const name = node.getAttribute('data-rc-act');
        const tab = node.getAttribute('data-rc-tab') || null;
        ui.notice = '';
        if (name === 'inline') {
            // 抽屉按钮的点击不再交给其他处理器，避免被主题/宿主当作别的操作而滚回顶部
            e?.preventDefault?.();
            e?.stopPropagation?.();
            const d = node.closest?.('#rc_settings');
            if (d && d !== drawer && q(d, 'rc-inline')) { if (drawer && drawer !== d) drawer.remove(); drawer = d; }
            const inline = ui.open && ui.where === 'inline';
            if (inline && (tab === 'settings' ? ui.tab === 'settings' : !tab)) closePanel();
            else openPanel(tab, 'inline');
        } else if (name === 'popup') {
            // 剧情状态栏在聊天消息里：点击只开潮汐月信，不交给酒馆的消息处理
            if (node.closest?.('.rc-story-card')) { e?.preventDefault?.(); e?.stopPropagation?.(); }
            if (node.getAttribute('data-rc-focus') === 'weather') {
                // 细栏天候直达日历里的天候折叠，看剧情今天
                ui.folds.add('weather'); ui.selected = null; ui.focusWeather = true;
            }
            // 细栏/状态栏上带名的角色周期：点开直接编辑这份档案
            if (node.getAttribute('data-rc-owner') === 'character' && tab === 'cycle' && dual() && !isChar()) selectOwner('character');
            openPanel(tab, 'popup');
        } else if (name === 'preg-notice') {
            e?.preventDefault?.();e?.stopPropagation?.();openPregnancyNotice();
        } else if (name === 'hide-bar') {
            if (!ui.hideArm) {
                ui.hideArm = true;
                clearTimeout(hideTimer);
                hideTimer = setTimeout(() => { hideTimer = null; if (ui.destroyed || !ui.hideArm) return; ui.hideArm = false; renderBar(); }, 3000);
                renderBar();
                return;
            }
            ui.hideArm = false; clearTimeout(hideTimer); hideTimer = null;
            act(() => api.updateSettings({ barEnabled: false }), '细栏已隐藏，可从魔法棒或扩展设置打开');
        } else if (name === 'reload-update') {
            e?.preventDefault?.();
            e?.stopPropagation?.();
            reloadUpdated();
        } else if (name === 'manage-update') {
            e?.preventDefault?.();
            e?.stopPropagation?.();
            let opened = false;
            try { opened = typeof api.openExtensionsManager === 'function' ? api.openExtensionsManager() === true : openExtensionsManager(); } catch { opened = false; }
            if (!opened) managerFallback();
        }
    }
    function guarded(fn) {
        return e => {
            if (ui.destroyed) return;
            try { fn(e); } catch (err) {
                ui.notice = report('响应点击', err);
                try { render(); } catch { /* 已上报 */ }
            }
        };
    }
    const onClick = guarded(e => { if (ui.hold) release(0); const n = actTarget(e); if (n) runAct(n, e); });
    const onChange = guarded(e => {
        const t = e?.target;
        const key = t?.getAttribute?.('data-rc-set');
        if (key === 'enabled' || key === 'barEnabled' || key === 'storyCardEnabled') setS({ [key]: !!t.checked });
    });
    const onKey = guarded(e => {
        const n = actTarget(e);
        // div 形式的魔法棒项需要自己响应 Enter/空格；button 由浏览器转成 click
        if (n && n.tagName !== 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault?.(); runAct(n, e); return; }
        // Esc 在 document 捕获监听：优先关闭最上层打开的日历浮层/其内部草稿，不触发原生 Popup 或整面板关闭
        if (e.key === 'Escape' && ui.open && ui.tab === 'calendar' && ui.calSheet) {
            e.preventDefault?.(); e.stopPropagation?.(); e.stopImmediatePropagation?.();
            if (ui.personaBday || ui.cardBday) { ui.personaBday = null; ui.cardBday = null; refresh(); return; }
            if (ui.editing && ui.editing.at !== 'day') { ui.editing = null; refresh(); return; }
            if (ui.calSheetView !== 'list') { ui.calSheetView = 'list'; refresh(); return; }
            closeCalSheet(); return;
        }
        // 抽屉开着时 Esc 只收起当前编辑并回到发起处，不触发原生 Popup / 面板整体关闭
        if (e.key === 'Escape' && dayDrawerOpen()) { e.preventDefault?.(); e.stopPropagation?.(); e.stopImmediatePropagation?.(); cancelActiveDayDrawer(); return; }
        if (e.key === 'Escape' && ui.pregNoticeId) {e.preventDefault?.();closePregnancyNotice();return;}
        if (e.key === 'Escape' && recLayer) { e.preventDefault?.(); closeRecognitionNotice(); return; }
        // 原生 Popup 自己处理 Esc
        if (e.key === 'Escape' && ui.open && !(ui.where === 'popup' && popup)) closePanel();
    });
    doc.addEventListener?.('click', onClick, true);
    doc.addEventListener?.('change', onChange, true);
    doc.addEventListener?.('keydown', onKey, true);
    // 记录面板内已输入但尚未 change 的字段（仅 change 时保存的那类）；change 后移除
    const wakeUpdateAvailable = () => { if (updateAvailable?.state === 'pending') { try { maybeShowUpdateAvailable(); } catch { /* 稍后重试 */ } } };
    const onFieldInput = e => {
        const t = e?.target;
        if (!ui.destroyed && commitOnChange.has(t) && isField(t)) dirtyFields.add(t);
        wakeUpdateAvailable();
    };
    const onFieldChange = e => { dirtyFields.delete(e?.target); wakeUpdateAvailable(); };
    doc.addEventListener?.('input', onFieldInput, true);
    doc.addEventListener?.('change', onFieldChange, true);
    const onDown = e => { if (!ui.destroyed) { hold(e); onUserScroll(e); } };
    const onUp = () => { if (ui.hold) release(400); }; // 没有后续 click（如拖动）时稍后放开
    const onCancel = () => { if (ui.hold) release(0); };
    const PTR = [['pointerdown', onDown], ['mousedown', onDown], ['touchstart', onDown], ['pointerup', onUp], ['mouseup', onUp], ['touchend', onUp], ['pointercancel', onCancel], ['touchcancel', onCancel]];
    for (const [t, f] of PTR) doc.addEventListener?.(t, f, true);
    // 用户在 .rc-body 里滚轮/触摸/拖动时记下记号：后台操作完成时不把手动滚动抢回
    function onUserScroll(e) {
        if (ui.destroyed) return;
        let t = e?.target;
        if (t && t.nodeType === 3) t = t.parentNode;
        if (t?.closest?.('.rc-body') || t?.closest?.('.rc-ann') || t?.closest?.('.rc-cal-scroll')) ui.manualScrollTick = (ui.manualScrollTick || 0) + 1;
    }
    doc.addEventListener?.('wheel', onUserScroll, true);
    doc.addEventListener?.('touchmove', onUserScroll, true);
    const onViewportResize = () => {
        if (ui.destroyed || !ui.open || ui.tab !== 'calendar') return;
        if (dayDrawerOpen()) layoutDayDrawer();
        if (ui.calSheet) layoutCalSheet();
    };
    const onDrawerFocusIn = e => { if (!ui.destroyed && e?.target?.closest?.('.rc-day-drawer')) layoutDayDrawer(); };
    doc.addEventListener?.('focusin', onDrawerFocusIn, true);
    globalThis.visualViewport?.addEventListener?.('resize', onViewportResize);
    globalThis.addEventListener?.('resize', onViewportResize);

    refresh();
    return {
        // 宿主 publishState(s) 传入算好的完整状态时直接复用；无参调用照旧向宿主读取
        refresh: hostRefresh,
        open: openPanel,
        hasUnsavedWork,
        updateStatus: pushUpdateStatus,
        notifyUpdateAvailable,
        refreshStoryCard,
        destroy() {
                ui.destroyed = true;
            cancelUpdateAvailable();
            doc.removeEventListener?.('input', onFieldInput, true);
            doc.removeEventListener?.('change', onFieldChange, true);
            dirtyFields.clear();
            doc.removeEventListener?.('click', onClick, true);
            doc.removeEventListener?.('change', onChange, true);
            doc.removeEventListener?.('keydown', onKey, true);
            for (const [t, f] of PTR) doc.removeEventListener?.(t, f, true);
            doc.removeEventListener?.('wheel', onUserScroll, true);
            doc.removeEventListener?.('touchmove', onUserScroll, true);
            doc.removeEventListener?.('focusin', onDrawerFocusIn, true);
            globalThis.visualViewport?.removeEventListener?.('resize', onViewportResize);
            globalThis.removeEventListener?.('resize', onViewportResize);
            cancelDrawerRaf();
            clearCalSheetTimers(); clearFirstStartHl(); closeCalSheetState();
            if (selectScrollRaf != null) globalThis.cancelAnimationFrame?.(selectScrollRaf);
            clearTimeout(holdTimer);
            clearPushWait();
            clearTimeout(hideTimer);
            closePregnancyNotice();
            clearTimeout(recTimer); recTimer = null;
            clearTimeout(recCheck); recCheck = null;
            doc.removeEventListener?.('visibilitychange', onRecVisible);
            ui.recNext = null;
            if (recRec) closeNative(recRec);
            if (recLayer) hideLayer(recLayer);
            recRec = recLayer = null;
            for (const r of [popup, obPopup]) closeNative(r);
            hideLayer(overlay);
            for (const n of [bar, wand, drawer]) n?.remove();
            removeStoryCard();
            bar = overlay = wand = drawer = popup = obPopup = null;
        },
    };
}
