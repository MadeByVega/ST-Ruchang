import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize, buildSmartStatusRows } from '../smart.js';
import { deriveTimelineWithMessageDates } from '../timeline.js';
import { deriveWeatherEngine, fixedSceneFields, getWeatherPromptView, indoorTemperatureFitsRoom } from '../weather-context.js';

const opts = { enabled: true, smartEnabled: true, smartAutoEnabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, weatherCondition: true, weatherTempEnabled: true, weatherTemperature: true, weatherIndoor: true, calendarEnabled: true, intimacyRecord: false };
const sceneMsg = text => ({ is_user: false, mes: `<mise-en-scene>\n${text}\n</mise-en-scene>` });
const names = { user: '小满', character: '阿舟' };

async function run(scene, regions, extra = {}) {
    const chat = [{ is_user: true, mes: '继续。' }, sceneMsg(scene)];
    let prompt = '';
    const reply = { storyDate: '2032-04-16', dateEvidence: { kind: 'exact', value: '2032年4月16日' }, storyTime: '11:35', events: [], weatherRegions: regions };
    const openai = { createGenerationParameters: (settings, model, type, built) => ({ chat_completion_source: 'openai', model: model || 'mock-model', messages: built, stream: true, max_tokens: 16 }) };
    const result = await recognize({ mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'openai' }, generateRaw: () => { throw new Error('no generateRaw'); }, ChatCompletionService: { sendRequest: async body => { prompt = body.messages.map(item => item.content).join('\n'); return JSON.stringify(reply); } } }, { ...opts, ...extra }, chat, null, openai, null, { playerTurn: true, names: ['小满', '阿舟'], identity: names });
    const t = deriveTimelineWithMessageDates(chat);
    const make = smart => deriveWeatherEngine({ messages: chat, storyDate: t.storyDate, storyTime: t.storyTime, messageDates: t.messageDates, smart, smartValidated: true, seed: 'address-0145', options: { ...opts, calendarEnabled: false, ...extra } });
    const before = make([]), after = make([{ ...result, index: chat.length }]);
    const rows = buildSmartStatusRows({ result, before, after, settings: { ...opts, calendarEnabled: false, ...extra } });
    const notice = getWeatherPromptView({ weather: after.current, settings: { ...opts, weatherMode: 'notice', ...extra } }, 'notice').actual;
    return { result, before, after, rows, notice, prompt, region: after.current.regions[0] };
}

const hkScene = 'NOW｜2032年4月16日 11:35，香港湾仔区星月会馆内间，室外冻雨0.2℃，前厅14℃，你所在的内间有地暖。';
const hkReply = [{ region: '香港湾仔区', place: '星月会馆', room: '内间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2, indoorTemperature: null }];

test('地区写到城市加区名时按市级对齐入账，完整识别到引擎当前保留0.2精度，状态与提示按整数显示', async () => {
    const out = await run(hkScene, hkReply);
    assert.deepEqual(out.result.weatherRegions, [{ region: '香港', place: '星月会馆', room: '内间', weather: '冻雨', temperature: 0.2 }]);
    assert.deepEqual([out.region.region, out.region.weather, out.region.temperature], ['香港', '冻雨', 0.2]);
    assert.equal(out.region.simulated.weather, false);
    assert.equal(out.region.simulated.temperature, false);
    for (const [key, value] of [['weather', '冻雨'], ['outdoor', '0°']]) {
        const row = out.rows.find(r => r.key === key);
        assert.equal(row?.value, value, key);
        assert.notEqual(row?.status, 'ignored', key);
    }
    assert.match(out.notice, /冻雨/);
    assert.match(out.notice, /室外0℃/);
    assert.doesNotMatch(out.notice, /室内14℃/);
    assert.doesNotMatch(out.prompt.split('剧情：\n')[0], /香港湾仔区/);
});

test('常见城市下辖区、附市和街道写法都对齐到正确市级，合法同地读数保留', async () => {
    const sh = await run('NOW｜2032年4月16日 11:35，上海市徐汇区某会馆内间，室外晴18℃，室内21℃。', [
        { region: '上海市徐汇区', place: '某会馆', room: '内间', weather: '晴', weatherEvidence: '室外晴18℃', temperature: 18, indoorTemperature: 21 },
    ]);
    assert.deepEqual(sh.result.weatherRegions, [{ region: '上海市', place: '某会馆', room: '内间', weather: '晴', temperature: 18, indoorTemperature: 21 }]);
    assert.deepEqual([sh.region.region, sh.region.weather, sh.region.temperature, sh.region.indoorTemperature], ['上海市', '晴', 18, 21]);
    assert.match(sh.notice, /晴.*室内21℃.*室外18℃/);

    const hk = await run('NOW｜2032年4月16日 11:35，香港铜锣湾某会馆内间，室外晴18℃，室内21℃。', [
        { region: '香港铜锣湾', place: '', room: '内间', weather: '晴', weatherEvidence: '室外晴18℃', temperature: 18, indoorTemperature: 21 },
    ]);
    assert.deepEqual(hk.result.weatherRegions, [{ region: '香港', place: '铜锣湾', room: '内间', weather: '晴', temperature: 18, indoorTemperature: 21 }]);
    assert.deepEqual([hk.region.region, hk.region.weather, hk.region.temperature, hk.region.indoorTemperature], ['香港', '晴', 18, 21]);
});

test('独占直接保留模型场所字段；多城市脏地区清空但保留其它合法字段；不再用本地异地句词过滤', async () => {
    const conflict = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。', [
        { region: '香港铜锣湾', place: '铜锣湾某店', room: '包间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.equal(conflict.result.weatherRegions[0]?.region, '香港');
    assert.equal(conflict.result.weatherRegions[0]?.place, '铜锣湾某店');
    assert.equal(conflict.result.weatherRegions[0]?.room, '包间');
    assert.equal(conflict.result.weatherRegions[0]?.weather, '冻雨');

    const combined = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。', [
        { region: '香港上海', place: '某会馆', room: '内间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.deepEqual(combined.result.weatherRegions, [{ region: '', place: '某会馆', room: '内间', weather: '冻雨', temperature: 0.2 }]);

    const phone = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。电话里说东京大雪，零下5℃。', [
        { region: '香港', place: '某会馆', room: '内间', weather: '大雪', weatherEvidence: '东京大雪', temperature: -5 },
    ]);
    assert.equal(phone.result.weatherRegions[0]?.weather, '大雪');
    assert.equal(phone.result.weatherRegions[0]?.temperature, -5);
});

test('独占直接保留模型给出的非空地区/场所；无地名时仍保留引文可证的天气和读数', async () => {
    const plain = await run('NOW｜2032年4月16日 11:35，室外冻雨0.2℃。', [
        { region: '', place: '', room: '', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.deepEqual(plain.result.weatherRegions, [{ region: '', place: '', room: '', weather: '冻雨', temperature: 0.2 }]);
    assert.deepEqual([plain.region.region, plain.region.weather, plain.region.temperature], ['', '冻雨', 0.2]);

    const wrong = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。', [
        { region: '东京', place: '东京某店', room: '别间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.deepEqual(wrong.result.weatherRegions, [{ region: '东京', place: '东京某店', room: '别间', weather: '冻雨', temperature: 0.2 }]);
    assert.deepEqual([wrong.result.weatherRegions[0].region, wrong.result.weatherRegions[0].weather, wrong.result.weatherRegions[0].temperature], ['东京', '冻雨', 0.2]);
});

test('独占直接保留合法范围内的模型室内温度，不再用本地房间词正则删改；正常新地点的室内读数照常保留', async () => {
    const wrong = await run(hkScene, [{ ...hkReply[0], indoorTemperature: 14 }]);
    assert.equal(wrong.result.weatherRegions[0]?.indoorTemperature, 14);
    assert.equal(wrong.region.indoorTemperature, 14);
    assert.match(wrong.notice, /室内14℃/);
    assert.equal(fixedSceneFields(sceneMsg(hkScene).mes).region, '香港');
    assert.equal(indoorTemperatureFitsRoom('前厅14℃，你所在的内间有地暖。', 14, '内间', '前厅14℃，你所在的内间有地暖。'), false);
    assert.equal(indoorTemperatureFitsRoom('前厅14℃，你所在的内间有地暖。', 14, '', '前厅14℃，你所在的内间有地暖。'), false);

    const good = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃，内间20℃。', [
        { region: '香港湾仔区', place: '某会馆', room: '内间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2, indoorTemperature: 20 },
    ]);
    assert.equal(good.result.weatherRegions[0]?.indoorTemperature, 20);
    assert.equal(good.region.indoorTemperature, 20);
    assert.equal(good.region.simulated.indoorTemperature, false);
    assert.match(good.notice, /室内20℃/);
    assert.equal(indoorTemperatureFitsRoom('室内21℃。', 21, '内间', ''), true);
});
