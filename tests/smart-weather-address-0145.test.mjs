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
    const result = await recognize({ generateRaw: async req => { prompt = req.prompt; return JSON.stringify(reply); } }, { ...opts, ...extra }, chat, null, null, null, { playerTurn: true, names: ['小满', '阿舟'], identity: names });
    const t = deriveTimelineWithMessageDates(chat);
    const make = smart => deriveWeatherEngine({ messages: chat, storyDate: t.storyDate, storyTime: t.storyTime, messageDates: t.messageDates, smart, smartValidated: true, seed: 'address-0145', options: { ...opts, calendarEnabled: false, ...extra } });
    const before = make([]), after = make([{ ...result, index: chat.length }]);
    const rows = buildSmartStatusRows({ result, before, after, settings: { ...opts, calendarEnabled: false, ...extra } });
    const notice = getWeatherPromptView({ weather: after.current, settings: { ...opts, weatherMode: 'notice', ...extra } }, 'notice').actual;
    return { result, before, after, rows, notice, prompt, region: after.current.regions[0] };
}

const hkScene = 'NOW｜2032年4月16日 11:35，香港湾仔区星月会馆内间，室外冻雨0.2℃，前厅14℃，你所在的内间有地暖。';
const hkReply = [{ region: '香港湾仔区', place: '星月会馆', room: '内间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2, indoorTemperature: null }];

test('地区写到城市加区名时按市级对齐入账，完整识别到引擎当前与状态/提示都保留冻雨和0.2', async () => {
    const out = await run(hkScene, hkReply);
    assert.deepEqual(out.result.weatherRegions, [{ region: '香港', place: '星月会馆', room: '内间', weather: '冻雨', temperature: 0.2 }]);
    assert.deepEqual([out.region.region, out.region.weather, out.region.temperature], ['香港', '冻雨', 0.2]);
    assert.equal(out.region.simulated.weather, false);
    assert.equal(out.region.simulated.temperature, false);
    for (const [key, value] of [['weather', '冻雨'], ['outdoor', '0.2°']]) {
        const row = out.rows.find(r => r.key === key);
        assert.equal(row?.value, value, key);
        assert.notEqual(row?.status, 'ignored', key);
    }
    assert.match(out.notice, /冻雨/);
    assert.match(out.notice, /室外0\.2℃/);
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

test('原文没出现且冲突的街道不搬来，把两个城市拼成一个也拒绝', async () => {
    const conflict = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。', [
        { region: '香港铜锣湾', place: '铜锣湾某店', room: '包间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.equal(conflict.result.weatherRegions[0]?.region, '香港');
    assert.equal(conflict.result.weatherRegions[0]?.place, '');
    assert.equal(conflict.result.weatherRegions[0]?.room, '');
    assert.doesNotMatch(JSON.stringify(conflict.result.weatherRegions), /铜锣湾|包间/);
    assert.equal(conflict.result.weatherRegions[0]?.weather, '冻雨');

    const combined = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。', [
        { region: '香港上海', place: '某会馆', room: '内间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.deepEqual(combined.result.weatherRegions, []);

    const phone = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。电话里说东京大雪，零下5℃。', [
        { region: '香港', place: '某会馆', room: '内间', weather: '大雪', weatherEvidence: '东京大雪', temperature: -5 },
    ]);
    assert.equal(phone.result.weatherRegions[0]?.weather, null);
    assert.equal(phone.result.weatherRegions[0]?.temperature ?? null, null);
});

test('无地名或答错地名时清掉未核实的地名，仍保留原文能独立验证的本场天气和读数', async () => {
    const plain = await run('NOW｜2032年4月16日 11:35，室外冻雨0.2℃。', [
        { region: '', place: '', room: '', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.deepEqual(plain.result.weatherRegions, [{ region: '', place: '', room: '', weather: '冻雨', temperature: 0.2 }]);
    assert.deepEqual([plain.region.region, plain.region.weather, plain.region.temperature], ['', '冻雨', 0.2]);

    const wrong = await run('NOW｜2032年4月16日 11:35，香港湾仔区某会馆内间，室外冻雨0.2℃。', [
        { region: '东京', place: '东京某店', room: '别间', weather: '冻雨', weatherEvidence: '室外冻雨0.2℃', temperature: 0.2 },
    ]);
    assert.deepEqual(wrong.result.weatherRegions, [{ region: '', place: '', room: '', weather: '冻雨', temperature: 0.2 }]);
    assert.doesNotMatch(JSON.stringify(wrong.result.weatherRegions), /东京|某店|别间/);
    assert.deepEqual([wrong.region.weather, wrong.region.temperature], ['冻雨', 0.2]);
});

test('明确串房的前厅实测值不能冒充当前内间室温，正常新地点的室内读数照常保留', async () => {
    const wrong = await run(hkScene, [{ ...hkReply[0], indoorTemperature: 14 }]);
    assert.equal(wrong.result.weatherRegions[0]?.indoorTemperature ?? null, null);
    assert.notEqual(wrong.region.indoorTemperature, 14);
    assert.doesNotMatch(wrong.notice, /室内14℃/);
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
