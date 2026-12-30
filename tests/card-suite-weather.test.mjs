// 潮汐月信「天气、地区与室内外温度」真实角色卡逻辑离线测试。
// 只读真实角色卡与生产纯函数/真实宿主，进程内禁止真实 fetch（宿主 generateRaw 桩会抛错，rawCalls 必须为 0）。
// 覆盖：361 条开场地点扫描、真实城市气候合理性、地区补全与场景插接、多轮剧情连续性、场景隔离与室内外读数。
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRealCards, createHost, validDateStr } from './card-suite-helper.mjs';
import {
    deriveWeatherEngine, openingLocationOf, openingLocationFromText, openingLocationFromParts,
    cardResidenceRegion, splitAutoLocation, effectiveWeatherOptions, weatherPromptRegions,
    sceneWeatherLabel, weatherRegionId, fixedSceneFields,
} from '../weather-context.js';
import { simulateWeather, displayTemperature } from '../weather.js';

const CARDS = loadRealCards();
const ALL_OPENINGS = CARDS.flatMap(card => card.openings.map((text, index) => ({ card, index, text })));

const FDATE = '2031-03-10';
const FTIME = '15:00';
// 真实城市（均在 weather.js 气候表内）。
const CLIMATE_CITIES = ['香港', '北京', '哈尔滨', '广州', '上海', '成都', '三亚', '拉萨', '乌鲁木齐', '台北', '深圳', '厦门'];
const MONTH_DATES = ['2031-01-15', '2031-03-10', '2031-07-15', '2031-12-15'];
const SEEDS = ['seed-a', 'seed-b', 'seed-c'];

// simulateWeather 单城市估算（estimate 开启，室外自动估温）。
const sim = (city, { date = FDATE, time = FTIME, seed = 'fixture' } = {}) =>
    simulateWeather({ date, time, location: { region: city }, seed, estimate: true });
const vals = row => [row.temperature, row.temperatureMin, row.temperatureMax];

// deriveWeatherEngine 的「纯场景」驱动：先未知地点（工作室），再由 smart 补全真实城市。
const FORECAST_OPTIONS = { enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, smartOnly: true, weatherIndoor: true, weatherTemperature: true, weatherTempEnabled: true };
function forecast(regions, { seed = 'fixture', date = FDATE, time = FTIME, extra = {} } = {}) {
    const messages = [{ mes: '地点：工作室。', is_user: false }];
    const smart = [];
    for (const region of regions) {
        messages.push({ mes: '继续。', is_user: true }, { mes: '窗前放着一盆花。', is_user: false });
        smart.push({ index: messages.length, weatherRegions: [typeof region === 'string' ? { region, weather: null, temperature: null, indoorTemperature: null } : region] });
    }
    return deriveWeatherEngine({ messages, storyDate: date, storyTime: time, messageDates: messages.map(() => date), seed, options: FORECAST_OPTIONS, smart, smartValidated: true, openingLocation: { region: '', place: '工作室' }, ...extra });
}

// 宿主驱动辅助。
const turnOnWeather = h => h.api.updateSettings({ enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, weatherPlace: false, weatherCondition: true, weatherTempEnabled: true, weatherTemperature: true, weatherIndoor: true, smartEnabled: false, smartAutoEnabled: false });
const sceneOf = h => { const w = h.api.getState().weather; return (w && w.regions && w.regions[0]) || null; };
const SIMULATED_SKY = ['晴', '多云', '阴', '雨', '雪', '雾', '雷雨'];

// ───────────────────────── 1. 361 条真实开场地点与天气提取 ─────────────────────────

test('真实开场扫描：361 条开场全部不抛异常，返回 null 或合法地点结构', () => {
    assert.equal(ALL_OPENINGS.length, 361, '真实卡开场总数应为 361');
    assert.equal(CARDS.length, 13, '真实卡应为 13 张');
    let withRegion = 0, withPlace = 0, nulls = 0;
    for (const { card, index, text } of ALL_OPENINGS) {
        let a, b;
        assert.doesNotThrow(() => { a = openingLocationOf(text); }, `openingLocationOf 抛错 card=${card.index} #${index}`);
        assert.doesNotThrow(() => { b = openingLocationFromText(text); }, `openingLocationFromText 抛错 card=${card.index} #${index}`);
        for (const r of [a, b]) {
            if (r === null) continue;
            assert.equal(typeof r, 'object', `card=${card.index} #${index} 返回非对象`);
            for (const key of ['region', 'place', 'room']) assert.equal(typeof r[key], 'string', `card=${card.index} #${index} 字段 ${key} 非字符串`);
        }
        if (a === null) nulls++;
        else { if (a.region) withRegion++; if (a.place) withPlace++; }
    }
    // 抽取结果应存在真实地区/场所，而不是全部落空。
    assert.ok(withRegion >= 10, `识别到地区的开场过少：${withRegion}`);
    assert.ok(withPlace >= 10, `识别到场所的开场过少：${withPlace}`);
    assert.ok(nulls < ALL_OPENINGS.length, '并非全部开场都无地点');
});

test('纯室内场所/房间不会被塞成室外城市地区（含全部真实开场复核）', () => {
    for (const word of ['卧室', '客厅', '浴室', '办公室', '车内', '被窝', '厨房', '书房', '卫生间', '家里', '家中']) {
        const r = openingLocationFromParts([word]);
        assert.ok(!r || !r.region, `「${word}」被误判为室外地区 ${r && r.region}`);
    }
    const indoor = /卧室|客厅|浴室|办公室|车内|被窝|家里|家中|房间|厨房|书房|卫生间|阳台|宿舍|被窝/;
    const nameSet = new Set(CARDS.map(c => c.name));
    for (const { card, index, text } of ALL_OPENINGS) {
        const r = openingLocationOf(text);
        if (!r || !r.region) continue;
        assert.doesNotMatch(r.region, indoor, `card=${card.index} #${index} 室内词进入地区：${r.region}`);
        assert.equal(nameSet.has(r.region), false, `card=${card.index} #${index} 角色名被当成地区：${r.region}`);
    }
});

test('开场地区与场所/房间分离：地区保持城市级、不再被拆分', () => {
    for (const { card, index, text } of ALL_OPENINGS) {
        const r = openingLocationOf(text);
        if (!r || !r.region) continue;
        const again = splitAutoLocation(r.region);
        assert.equal(again.region, r.region, `card=${card.index} #${index} 地区 ${r.region} 仍可被再拆`);
        assert.equal(again.place, '', `card=${card.index} #${index} 地区 ${r.region} 混入场所 ${again.place}`);
        if (r.place) assert.notEqual(r.place, r.region, `card=${card.index} #${index} 场所与地区相同`);
    }
});

test('卡描述常住地/地址解析稳定，且不串入年龄、生日、出生信息', () => {
    for (const card of CARDS) {
        const a = cardResidenceRegion([card.description, card.personality], { character: card.name });
        const b = cardResidenceRegion([card.description, card.personality], { character: card.name });
        assert.equal(typeof a, 'string', `card=${card.index} 常住地应为字符串`);
        assert.equal(a, b, `card=${card.index} 常住地解析不稳定`);
        // 关键反例：年龄/生日/出生年份/岁数都不能被当作地区返回。
        assert.doesNotMatch(a, /\d|生日|年龄|岁|出生|籍贯|原籍/, `card=${card.index} 常住地串入年龄生日：${a}`);
    }
    // 明确契约正例：只取真实常住城市，忽略同句里的年龄与生日。
    assert.equal(cardResidenceRegion(['现居：香港']), '香港');
    assert.equal(cardResidenceRegion(['目前常住城市：北京']), '北京');
    assert.equal(cardResidenceRegion(['出生于1990年，现居：香港，生日3月14日，年龄25岁']), '香港');
    // 配角段落里的住址不算主角常住地。
    assert.equal(cardResidenceRegion(['配角：现居北京'], { character: '角色' }), '');
});

// ───────────────────────── 2. 真实城市气候合理性（重点拦截「香港三月 6℃」） ─────────────────────────

test('真实城市多月份多种子：温度是有限数、整数显示合规、同日同种子确定一致', () => {
    let sampled = 0;
    for (const city of CLIMATE_CITIES) for (const date of MONTH_DATES) for (const seed of SEEDS) {
        const r = sim(city, { date, seed });
        assert.ok(Number.isFinite(r.temperature), `${city} ${date} ${seed} 温度非有限：${r.temperature}`);
        assert.ok(r.temperature >= -60 && r.temperature <= 60, `${city} ${date} ${seed} 温度越界：${r.temperature}`);
        const shown = displayTemperature(r.temperature);
        assert.ok(Number.isInteger(shown), `${city} ${date} ${seed} 整数显示失败：${shown}`);
        assert.ok(Math.abs(shown - r.temperature) <= 0.5 + 1e-9, `${city} ${date} ${seed} 显示偏差过大：${shown} vs ${r.temperature}`);
        const again = sim(city, { date, seed });
        assert.equal(again.temperature, r.temperature, `${city} ${date} ${seed} 温度不确定`);
        assert.equal(again.weather, r.weather, `${city} ${date} ${seed} 天气不确定`);
        sampled++;
    }
    assert.ok(sampled >= CLIMATE_CITIES.length * MONTH_DATES.length * SEEDS.length);
});

test('香港三月室外不会算出 6℃ 严寒：多日期多种子落在 14–30℃ 合理带', () => {
    for (const date of ['2031-03-05', '2031-03-10', '2031-03-18', '2031-03-25']) {
        for (const seed of ['s1', 's2', 's3', 's4', 's5']) {
            const t = sim('香港', { date, seed }).temperature;
            assert.ok(t >= 14, `香港 ${date} ${seed} 室外 ${t}℃ 低于 14℃（疑似冬季错档/出戏）`);
            assert.ok(t <= 30, `香港 ${date} ${seed} 室外 ${t}℃ 高于 30℃`);
        }
    }
});

test('季节气候合理：哈尔滨一月低于 0 且显著冷于三亚，冬夏对比正确', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
        const harbinJan = sim('哈尔滨', { date: '2031-01-15', seed }).temperature;
        const sanyaJan = sim('三亚', { date: '2031-01-15', seed }).temperature;
        assert.ok(harbinJan < 0, `哈尔滨一月 ${harbinJan}℃ 应低于 0`);
        assert.ok(sanyaJan - harbinJan >= 12, `同日三亚 ${sanyaJan} 与哈尔滨 ${harbinJan} 温差不显著（<12℃）`);
        const sanyaSummer = sim('三亚', { date: '2031-07-15', seed }).temperature;
        const harbinSummer = sim('哈尔滨', { date: '2031-07-15', seed }).temperature;
        assert.ok(sanyaSummer > harbinJan, `三亚夏 ${sanyaSummer} 应高于哈尔滨冬 ${harbinJan}`);
        assert.ok(harbinSummer > harbinJan, `哈尔滨夏 ${harbinSummer} 应高于哈尔滨冬 ${harbinJan}`);
    }
});

test('城市气候随月份与南北半球变化符合常识', () => {
    const t = (c, date) => sim(c, { date }).temperature;
    assert.ok(t('悉尼', '2031-01-15') > t('悉尼', '2031-07-15'), '悉尼南半球一月应高于七月');
    assert.ok(t('北京', '2031-07-15') > t('北京', '2031-01-15'), '北京七月应高于一月');
    assert.ok(t('悉尼', '2031-01-15') > t('北京', '2031-01-15'), '南半球盛夏应高于北半球隆冬');
    assert.ok(t('北京', '2031-07-15') > t('悉尼', '2031-07-15'), '北半球盛夏应高于南半球隆冬');
});

// ───────────────────────── 3. 地区补全与场景插接逻辑 ─────────────────────────

test('同场景先未知后补全真实城市按城市气候对齐，不被旧的临时估温锁死', () => {
    const cities = ['香港', '北京', '上海', '广州', '深圳', '杭州', '南京', '苏州', '成都', '重庆', '武汉', '西安', '天津', '长沙', '青岛', '厦门', '哈尔滨', '三亚', '新加坡', '悉尼'];
    // 未知地点的临时估算（工作室 temperate）作为对照：补全后必须改按城市气候，而不是沿用旧值。
    const baseline = forecast([], { seed: 'fixture-a' }).current.regions[0];
    assert.ok(!baseline || Number.isFinite(baseline.temperature), '未知地点基线应有临时估算');
    for (const city of cities) for (const seed of ['fixture-a', 'fixture-b', 'fixture-c']) {
        const filled = forecast([city], { seed }).current.regions[0];
        const want = sim(city, { seed });
        assert.equal(filled.region, city, `${city} ${seed} 地区未对齐`);
        assert.deepEqual(vals(filled), vals(want), `${city} ${seed} 温度未按城市气候对齐（疑似锁死旧值）`);
        assert.equal(filled.weather, want.weather, `${city} ${seed} 天气未按城市气候对齐`);
    }
});

test('香港系列细地名归并为香港，同城反复切换保持同一读数', () => {
    const sequences = [
        ['香港', '铜锣湾', '香港'],
        ['香港特别行政区', '香港特别行政区中西区', '尖沙咀'],
        ['铜锣湾', '湾仔'],
    ];
    for (const seq of sequences) for (const seed of ['fixture-a', 'fixture-b']) {
        const r = forecast(seq, { seed }).current.regions[0];
        const want = sim('香港', { seed });
        assert.equal(r.region, '香港', `${seq.join('>')} ${seed} 未归并香港`);
        assert.deepEqual(vals(r), vals(want), `${seq.join('>')} ${seed} 读数不一致`);
    }
    assert.equal(forecast(['香港特别行政区中西区'], { seed: 'fixture-a' }).current.regions[0].region, '香港');
});

test('手动锁定天气/温度不被空判断或本地推算覆盖，撤销后恢复自动', () => {
    const O_LOCAL = { enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, weatherIndoor: true, weatherTemperature: true, weatherTempEnabled: true };
    const date = '2031-03-10', id = weatherRegionId('香港');
    const base = { messages: [{ mes: '地点：香港。', is_user: false }], storyDate: date, storyTime: FTIME, messageDates: [date], seed: 'fixture', options: { ...O_LOCAL } };
    const emptySmart = [{ index: 1, weatherRegions: [{ region: '香港', weather: null, temperature: null, indoorTemperature: null }] }];
    const locked = deriveWeatherEngine({ ...base, smart: emptySmart, smartValidated: true, regionManual: { [id]: { weather: { value: '雪', startDate: date }, temperature: { value: -8, startDate: date } } } }).current.regions[0];
    assert.equal(locked.weather, '雪');
    assert.equal(locked.temperature, -8);
    assert.equal(locked.locks.weather, true);
    assert.equal(locked.locks.temperature, true);
    // 解锁：回到自动估算（与纯城市估算一致）。
    const unlocked = deriveWeatherEngine({ ...base, smart: emptySmart, smartValidated: true }).current.regions[0];
    assert.deepEqual(vals(unlocked), vals(sim('香港')));
});

test('未来生效的手动锁在生效日前不替换当天数值', () => {
    const O_LOCAL = { enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, weatherIndoor: true, weatherTemperature: true, weatherTempEnabled: true };
    const id = weatherRegionId('香港');
    const before = deriveWeatherEngine({ messages: [{ mes: '地点：香港。', is_user: false }], storyDate: '2031-03-10', storyTime: FTIME, messageDates: ['2031-03-10'], seed: 'fixture', options: { ...O_LOCAL }, regionManual: { [id]: { weather: { value: '雪', startDate: '2031-04-01' }, temperature: { value: -8, startDate: '2031-04-01' } } } }).current.regions[0];
    assert.notEqual(before.weather, '雪', '生效日前的锁不应提前替换天气');
    assert.notEqual(before.temperature, -8, '生效日前的锁不应提前替换温度');
    assert.deepEqual(vals(before), vals(sim('香港')));
    const after = deriveWeatherEngine({ messages: [{ mes: '地点：香港。', is_user: false }], storyDate: '2031-04-05', storyTime: FTIME, messageDates: ['2031-04-05'], seed: 'fixture', options: { ...O_LOCAL }, regionManual: { [id]: { weather: { value: '雪', startDate: '2031-04-01' }, temperature: { value: -8, startDate: '2031-04-01' } } } }).current.regions[0];
    assert.equal(after.weather, '雪');
    assert.equal(after.temperature, -8);
});

// ───────────────────────── 4. 多轮剧情天气连续性（≥8 张真实卡） ─────────────────────────

test('多张真实卡多轮天气回放：同日稳定、雨停、转晴、转雨与跨天推进（≥8 卡 8 轮）', async () => {
    const CASES = [[0, '香港'], [2, '北京'], [4, '上海'], [5, '广州'], [7, '哈尔滨'], [8, '三亚'], [11, '台北'], [12, '深圳']];
    const h = await createHost('multi-continuity');
    turnOnWeather(h);
    const seenCards = new Set();
    for (const [idx, city] of CASES) {
        const card = CARDS[idx];
        seenCards.add(card.key);
        h.newChat('mc-' + idx, card.card, [{ mes: `2031年3月10日。地点：${city}。天气：小雨。室外18℃。`, is_user: false }]);
        let s = sceneOf(h);
        assert.equal(s.region, city, `card#${idx} 开场地区`);
        assert.equal(s.weather, '小雨', `card#${idx} 开场天气`);
        assert.equal(s.temperature, 18, `card#${idx} 开场温度`);

        const rounds = [
            { mes: `2031年3月10日。地点：${city}。雨停了。`, weather: '雨停', date: '2031-03-10' },
            { mes: `2031年3月10日。地点：${city}。窗外雨过天晴。`, weather: '晴', date: '2031-03-10' },
            { mes: `2031年3月10日。地点：${city}。天气：多云。`, weather: '多云', date: '2031-03-10' },
            { mes: `2031年3月11日。地点：${city}。天气：阴。室外16℃。`, weather: '阴', date: '2031-03-11', temperature: 16 },
            { mes: `2031年3月12日。地点：${city}。`, weather: null, date: '2031-03-12' },
            { mes: '她安静地看向窗外，捧着热茶。', weather: null, date: '2031-03-12' },
            { mes: `2031年3月12日。地点：${city}。窗外转小雨。`, weather: '小雨', date: '2031-03-12' },
            { mes: `2031年3月13日。地点：${city}。雨停了，天气转多云。`, weather: '多云', date: '2031-03-13' },
        ];
        assert.ok(rounds.length >= 6 && rounds.length <= 10, '回放窗口应在 6–10 轮');
        let simulatedSameDay = null;
        for (let i = 0; i < rounds.length; i++) {
            await h.sendPlayer('继续。');
            await h.receiveChar(rounds[i].mes);
            const r = sceneOf(h), st = h.api.getState();
            assert.ok(r, `card#${idx} 第${i + 1}轮应有场景`);
            assert.equal(r.region, city, `card#${idx} 第${i + 1}轮地区`);
            assert.equal(st.storyDate, rounds[i].date, `card#${idx} 第${i + 1}轮剧情日期未同步`);
            if (rounds[i].weather) assert.equal(r.weather, rounds[i].weather, `card#${idx} 第${i + 1}轮天气`);
            else assert.ok(SIMULATED_SKY.includes(r.weather), `card#${idx} 第${i + 1}轮模拟天气不合法：${r.weather}`);
            if (rounds[i].temperature != null) assert.equal(r.temperature, rounds[i].temperature, `card#${idx} 第${i + 1}轮温度`);
            // 第 5、6 轮同日且无明确变化：天气与温度必须保持稳定。
            if (i === 4) simulatedSameDay = { weather: r.weather, temperature: r.temperature };
            if (i === 5) {
                assert.ok(simulatedSameDay, '缺少同日基线');
                assert.equal(r.weather, simulatedSameDay.weather, `card#${idx} 同日未明确变化时天气漂移`);
                assert.equal(r.temperature, simulatedSameDay.temperature, `card#${idx} 同日未明确变化时温度漂移`);
            }
        }
        // 跨天推进后不回跳旧日，同时旧日历史仍可回查。
        assert.equal(h.api.getState().storyDate, '2031-03-13', `card#${idx} 最终日期未推进`);
        const past = h.api.getWeatherForDate('2031-03-10').regions[0];
        assert.equal(past.region, city, `card#${idx} 旧日历史丢失地区`);
        assert.ok(past.weather, `card#${idx} 旧日历史丢失天气`);
    }
    assert.equal(seenCards.size, 8, '宿主多轮回放应覆盖 8 张不同真实卡');
    assert.equal(h.rawCalls, 0, '全程不得调用 generateRaw');
});

test('bbs_end 推进剧情日期时 weather.date 同步且不回跳旧日', async () => {
    for (const [idx, city] of [[3, '香港'], [6, '上海']]) {
        const h = await createHost('bbs-' + idx);
        turnOnWeather(h);
        h.newChat('bbs-' + idx, CARDS[idx].card, [{ mes: `2031年3月10日。地点：${city}。天气：小雨。室外18℃。`, is_user: false }]);
        await h.sendPlayer('继续。');
        const mes = [`<bbs_start>2031年3月10日 15:00</bbs_start>`, `<content>她在窗边坐下，望着外面。</content>`, `<bbs_end>2031年3月12日 18:00</bbs_end>`].join('\n');
        await h.receiveChar(mes);
        const st = h.api.getState(), r = sceneOf(h);
        assert.equal(st.storyDate, '2031-03-12', `card#${idx} bbs_end 未推进日期`);
        assert.equal(st.weather.date, '2031-03-12', `card#${idx} weather.date 未同步`);
        assert.equal(st.weather.time, '18:00', `card#${idx} weather.time 未同步`);
        assert.equal(r.region, city, `card#${idx} 地区错乱`);
        const past = h.api.getWeatherForDate('2031-03-10').regions[0];
        assert.equal(past.region, city, `card#${idx} 回跳旧日`);
        assert.equal(past.weather, '小雨', `card#${idx} 旧日天气丢失`);
        assert.equal(h.rawCalls, 0);
    }
});

test('手动校正后多轮不被剧情/模型覆盖，解锁后恢复自动', async () => {
    for (const [idx, city] of [[1, '香港'], [9, '北京']]) {
        const h = await createHost('lock-' + idx);
        turnOnWeather(h);
        h.newChat('lock-' + idx, CARDS[idx].card, [{ mes: `2031年3月10日。地点：${city}。天气：小雨。室外18℃。`, is_user: false }]);
        const reg = sceneOf(h);
        h.api.setWeatherPerson(reg.id, { weather: '雪', temperature: -8 });
        let r = sceneOf(h);
        assert.equal(r.weather, '雪', `card#${idx} 锁定天气未生效`);
        assert.equal(r.temperature, -8, `card#${idx} 锁定温度未生效`);
        assert.equal(r.locks.weather, true);
        assert.equal(r.locks.temperature, true);
        // 剧情给出相反的明确天气，锁值必须保留。
        await h.sendPlayer('继续。');
        await h.receiveChar(`2031年3月10日。地点：${city}。天气：晴。室外25℃。`);
        r = sceneOf(h);
        assert.equal(r.weather, '雪', `card#${idx} 锁定被剧情覆盖`);
        assert.equal(r.temperature, -8, `card#${idx} 锁定温度被剧情覆盖`);
        // 解锁后恢复故事事实。
        h.api.unlockWeatherPerson(reg.id, 'weather');
        h.api.unlockWeatherPerson(reg.id, 'temperature');
        r = sceneOf(h);
        assert.equal(r.weather, '晴', `card#${idx} 解锁后未恢复天气`);
        assert.equal(r.temperature, 25, `card#${idx} 解锁后未恢复温度`);
        assert.equal(h.rawCalls, 0);
    }
});

test('weatherEnabled / 温度总开关 / weatherAuto 开关行为符合当前契约', async () => {
    const h = await createHost('switch');
    turnOnWeather(h);
    h.newChat('switch-chat', CARDS[2].card, [{ mes: '2031年3月10日。地点：上海。天气：小雨。室外18℃，室内21℃。', is_user: false }]);
    let st = h.api.getState();
    // 当前契约：地区常显、场所隐藏、自动天气被强制开启（storage 归一）。
    assert.equal(st.settings.weatherRegion, true, '地区开关应常显');
    assert.equal(st.settings.weatherPlace, false, '场所开关应隐藏');
    assert.equal(st.settings.weatherAuto, true, '自动天气应被强制开启');
    h.api.updateSettings({ weatherAuto: false });
    assert.equal(h.api.getState().settings.weatherAuto, true, 'weatherAuto=false 应被 storage 强制忽略');
    assert.equal(h.api.getState().settings.weatherRegion, true);
    let r = sceneOf(h);
    assert.equal(r.weather, '小雨');
    assert.equal(r.temperature, 18);
    assert.equal(r.indoorTemperature, 21);
    // 温度总开关：同时隐藏室内外温度，天气保留。
    h.api.updateSettings({ weatherTempEnabled: false });
    r = sceneOf(h);
    assert.equal(r.temperature, null, '温度总开关应隐藏室外温度');
    assert.equal(r.indoorTemperature, null, '温度总开关应隐藏室内温度');
    assert.equal(r.weather, '小雨', '温度总开关不应抹掉天气');
    h.api.updateSettings({ weatherTempEnabled: true });
    r = sceneOf(h);
    assert.equal(r.temperature, 18);
    assert.equal(r.indoorTemperature, 21);
    // weatherEnabled 总开关：关闭后不返回任何场景。
    h.api.updateSettings({ weatherEnabled: false });
    assert.deepEqual(h.api.getState().weather.regions, [], 'weatherEnabled=false 应清空场景');
    h.api.updateSettings({ weatherEnabled: true });
    r = sceneOf(h);
    assert.equal(r.weather, '小雨');
    assert.equal(r.temperature, 18);
    assert.equal(h.rawCalls, 0);
});

test('智能独占：漏报天气不抹掉明确天气，手动锁不被模型覆盖', async () => {
    const h = await createHost('smart-exclusive');
    h.api.updateSettings({ enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, weatherCondition: true, weatherTempEnabled: true, weatherTemperature: true, weatherIndoor: true, smartEnabled: true, smartAutoEnabled: true });
    h.onKind('prepass', () => ({ storyDate: null, dateEvidence: { kind: 'none', value: null }, storyTime: null, weatherRegions: [] }));
    const script = [
        { storyDate: '2031-03-10', events: [], weatherRegions: [{ region: '香港', weather: '小雨', weatherEvidence: '天气：小雨', temperature: 18 }] },
        { storyDate: '2031-03-10', events: [], weatherRegions: [] },
        { storyDate: '2031-03-10', events: [], weatherRegions: [{ region: '香港', weather: '晴', weatherEvidence: '天气：晴', temperature: 26 }] },
    ];
    let call = 0;
    h.onKind('full', () => script[Math.min(call++, script.length - 1)]);
    h.newChat('smart-chat', CARDS[11].card, [{ mes: '2031年3月10日。地点：香港。', is_user: false }]);
    await h.sendPlayer('继续。');
    await h.receiveChar('2031年3月10日。地点：香港。天气：小雨。室外18℃。');
    let r = sceneOf(h);
    assert.equal(r.region, '香港');
    assert.equal(r.weather, '小雨', '智能明确天气未落地');
    assert.equal(r.temperature, 18);
    // 智能漏报天气：不得抹掉当前明确的天气和温度。
    await h.sendPlayer('继续。');
    await h.receiveChar('2031年3月10日。地点：香港。她靠在窗边。');
    r = sceneOf(h);
    assert.equal(r.weather, '小雨', '智能漏报抹掉了明确天气');
    assert.equal(r.temperature, 18, '智能漏报抹掉了明确温度');
    // 手动锁优先于模型新结果。
    h.api.setWeatherPerson(r.id, { weather: '雪', temperature: -8 });
    await h.sendPlayer('继续。');
    await h.receiveChar('2031年3月10日。地点：香港。天气：晴。室外26℃。');
    r = sceneOf(h);
    assert.equal(r.weather, '雪', '手动锁被智能结果覆盖');
    assert.equal(r.temperature, -8);
    assert.equal(r.locks.weather, true);
    h.api.unlockWeatherPerson(r.id, 'weather');
    h.api.unlockWeatherPerson(r.id, 'temperature');
    r = sceneOf(h);
    assert.equal(r.weather, '晴', '解锁后应显示模型给出的晴');
    assert.equal(r.temperature, 26);
    assert.equal(h.rawCalls, 0);
});

// ───────────────────────── 5. 玩家/角色场景隔离与室内外读数 ─────────────────────────

test('玩家与角色处在不同城市时天气彼此隔离', () => {
    const names = { user: '小满', character: '丁紫棠' };
    const e = deriveWeatherEngine({
        messages: [
            { mes: '2031年6月11日。小满在首尔，窗外下着小雨，室外8℃。', is_user: true },
            { mes: '丁紫棠在东京的公寓。' },
        ],
        names, storyDate: '2031-06-11', seed: 'isolation',
    });
    const user = e.current.people.find(p => p.id === 'user');
    const character = e.current.people.find(p => p.id === 'character');
    assert.equal(user.region, '首尔');
    assert.equal(user.weather, '小雨');
    assert.equal(user.temperature, 8);
    assert.equal(character.region, '东京');
    // 角色的天气/温度不得挪用玩家的上海/首尔读数。
    assert.notEqual(character.weather, '小雨');
    assert.notEqual(character.temperature, 8);
});

test('室内温度不顶替室外温度，室内读数落在合理室温带', () => {
    const names = { user: '小满', character: '丁紫棠' };
    const e = deriveWeatherEngine({ messages: [{ mes: '2031年6月11日。小满在上海，天气：小雨。室外15℃，室内21℃。', is_user: true }], names, storyDate: '2031-06-11', seed: 'indoor' });
    const u = e.current.people.find(p => p.id === 'user');
    assert.equal(u.region, '上海');
    assert.equal(u.temperature, 15, '室外温度被室内读数顶替');
    assert.equal(u.indoorTemperature, 21);
    assert.notEqual(u.temperature, u.indoorTemperature);
    assert.ok(u.indoorTemperature >= 5 && u.indoorTemperature <= 35, `室内读数不在合理室温带：${u.indoorTemperature}`);
    // 仅室内读数不制造同值室外温度。
    const e2 = deriveWeatherEngine({ messages: [{ mes: '2031年6月11日。小满在上海。室内22℃。', is_user: true }], names, storyDate: '2031-06-11', seed: 'indoor2' });
    const u2 = e2.current.people.find(p => p.id === 'user');
    assert.equal(u2.indoorTemperature, 22);
    assert.notEqual(u2.temperature, 22, '室内读数不应冒充室外温度');
});

test('状态栏 NOW 方括号读数与梦境固定场景字段按契约解析', () => {
    // 传统 NOW 状态栏：室外、室内读数分别解析。
    const legacy = fixedSceneFields('NOW｜香港｜2025/3/14 09:20｜雨夹雪｜室外0℃｜室内20℃');
    assert.deepEqual([legacy.region, legacy.weather, legacy.temperature, legacy.indoorTemperature], ['香港', '雨夹雪', 0, 20]);
    // 梦境固定场景字段：天气/室内/室外观测照契约拆分。
    const dream = fixedSceneFields('NOW｜某人梦境·浮岛花园＋2032/4/14 00:12/凌晨/多云（室内18℃ 室外12.5℃）');
    assert.deepEqual([dream.weather, dream.indoorTemperature, dream.temperature], ['多云', 18, 12.5]);
});

test('天候提示只取当前场景一条记录（城市级粗粒度，不要求区/街道细名）', () => {
    // 区/街道细名归并到城市后仍只提供一条当前场景记录。
    const r = forecast(['香港特别行政区中西区'], { seed: 'fixture-a' }).current.regions[0];
    assert.equal(r.region, '香港');
    const eng = forecast(['香港特别行政区中西区'], { seed: 'fixture-a' });
    const regions = weatherPromptRegions(eng.current);
    assert.equal(regions.length, 1, '提示应只取当前场景一条');
    assert.equal(regions[0].region, '香港');
    assert.equal(splitAutoLocation('广东省深圳市南山区').region, '深圳市');
    assert.equal(splitAutoLocation('上海市徐汇区').region, '上海市');
});

test('温度总开关 effectiveWeatherOptions 同时隐藏室内外温度', () => {
    const off = effectiveWeatherOptions({ weatherTempEnabled: false, weatherTemperature: true, weatherIndoor: true });
    assert.equal(off.weatherTemperature, false);
    assert.equal(off.weatherIndoor, false);
    const on = effectiveWeatherOptions({ weatherTempEnabled: true, weatherTemperature: true, weatherIndoor: true });
    assert.equal(on.weatherTemperature, true);
    assert.equal(on.weatherIndoor, true);
});

test('sceneWeatherLabel 把常见天气词归一为展示词', () => {
    for (const [input, expected] of [['晴天', '晴'], ['晴朗', '晴'], ['雨', '雨'], ['下雨', '雨'], ['雪', '雪'], ['阴天', '阴'], ['多云', '多云'], ['雾天', '雾']]) {
        assert.equal(sceneWeatherLabel(input), expected, input);
    }
    assert.equal(sceneWeatherLabel('xyz'), 'xyz');
    assert.equal(sceneWeatherLabel(null), null);
});

test('openingLocationOf 忽略玩家、系统、删除与省略的消息', () => {
    assert.equal(openingLocationOf({ mes: '地点：香港。', is_user: true }), null);
    assert.equal(openingLocationOf({ mes: '地点：香港。', is_system: true }), null);
    assert.equal(openingLocationOf({ mes: '地点：香港。', deleted: true }), null);
    assert.equal(openingLocationOf({ mes: '地点：香港。', extra: { bbs_omit: true } }), null);
    const ok = openingLocationOf({ mes: '地点：香港。', is_user: false });
    assert.equal(ok.region, '香港');
});

test('同一城市同一天的引擎估算幂等（多次重算稳定）', () => {
    const args = () => ({ messages: [{ mes: '2031年3月10日。地点：香港。天气：小雨。室外18℃。', is_user: false }], storyDate: FDATE, storyTime: FTIME, seed: 'idempotent', options: { enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true } });
    const a = deriveWeatherEngine(args()).current.regions[0];
    const b = deriveWeatherEngine(args()).current.regions[0];
    assert.deepEqual([a.region, a.weather, a.temperature, a.indoorTemperature], [b.region, b.weather, b.temperature, b.indoorTemperature]);
});
