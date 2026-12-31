import '../scripts/require-test-launcher.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

async function loadWeatherHost() {
    const handlers = {};
    const shared = { ruchang: { settings: { onboardingDone: true }, personas: {} } };
    let active = null, refreshCount = 0, saveCount = 0;
    const mk = (id, chat) => ({
        chatId: id, characterId: 1, groupId: null, name1: '小满', name2: '丁紫棠', chat, chatMetadata: {}, extensionSettings: shared,
        mainApi: 'openai', eventTypes: { CHAT_CHANGED: 'chat', MESSAGE_RECEIVED: 'received', MESSAGE_EDITED: 'edited', GENERATION_STARTED: 'generating', GENERATE_AFTER_DATA: 'data' },
        eventSource: { on: (k, fn) => { handlers[k] = fn; }, makeLast: (k, fn) => { handlers[k] = fn; } },
        saveSettingsDebounced() {},
        saveMetadataDebounced() { saveCount++; },
        setExtensionPrompt() {},
        generateRaw: async () => '{"storyDate":"2026-01-10","events":[]}',
    });
    active = mk('chat-a', [{ mes: '2026-01-10。地点：上海。天气：晴。气温：10℃。', is_user: false, send_date: '2026-01-10 09:00' }]);
    globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
    globalThis.SillyTavern = { getContext: () => active };
    globalThis.document = { readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [] };
    globalThis.location = { reload() {} };
    globalThis.toastr = { info() {} };
    globalThis.__daySceneRefreshHook = () => { refreshCount++; };
    let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    source = source.replace("'/scripts/personas.js'", `'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'`)
        .replace("'/scripts/user.js'", `'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account-a%22%7D'`)
        .replace("'/scripts/extensions.js'", `'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'`)
        .replace("'/scripts/openai.js'", `'data:text/javascript,export%20const%20proxies%3D%5B%5D'`)
        .replace("'/script.js'", `'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'`)
        .replace("'/scripts/group-chats.js'", `'data:text/javascript,export%20const%20is_group_generating%3Dfalse'`)
        .replace(/'\.\/ui\.js\?v=[^']+'/, `'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__daySceneHostApi%3Dapi%3Breturn%20%7Brefresh()%7Bif(globalThis.__daySceneRefreshHook)globalThis.__daySceneRefreshHook()%3B%7D%7D%7D'`);
    for (const name of ['cycle-schemes.js', 'memory-source.js', 'cycle.js', 'timeline.js', 'storage.js', 'smart.js', 'custom-connections.js', 'pregnancy.js', 'date-prompt.js', 'update-reload.js', 'request-check.js', 'update-check.js', 'models.js', 'weather-context.js']) {
        source = source.replace(`'./${name}?v=0.1.51-beta.4'`, `'${new URL('../' + name + '?v=0.1.51-beta.4', import.meta.url).href}'`);
    }
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const api = globalThis.__daySceneHostApi;
    api.getState();
    return {
        api, mk, handlers,
        context: () => globalThis.SillyTavern.getContext(),
        setActive: c => { active = c; handlers.chat?.(); },
        stats: () => ({ refreshCount, saveCount }),
        resetStats: () => { refreshCount = 0; saveCount = 0; },
    };
}

test('setWeatherDayScene：同日同场景原子保存天气/室外与室内，0 与清空恢复自动、不跨天污染、不改剧情日', async () => {
    const h = await loadWeatherHost();
    const { api } = h, ctx = h.context();
    assert.equal(typeof api.setWeatherDayScene, 'function');
    const today = api.getState().storyDate;
    assert.equal(today, '2026-01-10');
    const r0 = () => api.getState().weather.regions[0], rid = r0().id, regName = r0().region;

    // 一次写入室外天气/室外 0 度与室内 0 度：一次 metadata 保存、一次刷新，不锁未改的字段、不锁室外跨天
    h.resetStats();
    api.setWeatherDayScene(rid, today, { weather: '雨', temperature: 0, indoorTemperature: 0 }, { chatKey: api.getState().weatherChatKey, storyDate: today, id: rid, region: regName });
    assert.deepEqual(h.stats(), { refreshCount: 1, saveCount: 1 }, 'one metadata save and one state publish per call');
    assert.equal(api.getState().storyDate, today, 'story date untouched');
    assert.equal(r0().weather, '雨');
    assert.equal(r0().temperature, 0);
    assert.equal(r0().indoorTemperature, 0, 'zero indoor is a real reading, not empty');
    assert.equal(r0().locks.indoorTemperature, true);
    const rm = ctx.chatMetadata.ruchang.weatherRegionManual[rid];
    assert.ok(Array.isArray(rm.indoorTemperatureHistory) && rm.indoorTemperatureHistory.length === 1, 'region indoor uses original history format');
    const lastEv = rm.indoorTemperatureHistory.at(-1);
    assert.equal(lastEv.startDate, today);
    assert.equal(lastEv.value.value, 0);
    assert.equal(lastEv.value.startDate, today);
    assert.equal(typeof lastEv.value.scene, 'string');

    // 只清室内：恢复自动，已有当日天气与室外覆盖不被擦掉；其它日期没有室内锁定也不带当日室外覆盖
    h.resetStats();
    api.setWeatherDayScene(rid, today, { indoorTemperature: null }, { storyDate: today });
    assert.equal(r0().locks.indoorTemperature, false, 'clearing indoor restores auto lock=false');
    assert.notEqual(r0().indoorTemperature, 0, 'manual 0 no longer overrides auto indoor');
    assert.equal(r0().weather, '雨');
    assert.equal(r0().temperature, 0);
    assert.deepEqual(h.stats(), { refreshCount: 1, saveCount: 1 });
    const nextDay = api.getWeatherForDate('2026-01-11');
    const nr = nextDay.regions.find(x => x.id === rid) || nextDay.regions[0];
    assert.equal(nr.locks.indoorTemperature, false, 'indoor lock never leaks to another day');
    assert.notEqual(nr.weather, '雨', 'day weather override stays on its own day');
    assert.notEqual(nr.temperature, 0);

    // 只写室温不产生室外当日覆盖；只改天气时不动室温锁，也不把温度写进当日覆盖
    api.setWeatherDay(rid, today, null);
    api.setWeatherDayScene(rid, today, { indoorTemperature: 24 }, { storyDate: today });
    assert.equal(r0().indoorTemperature, 24);
    assert.equal(ctx.chatMetadata.ruchang.weatherRegionDays?.[today]?.[rid], undefined, 'indoor-only save creates no outdoor day override');
    api.setWeatherDayScene(rid, today, { weather: '多云' }, { storyDate: today });
    assert.equal(r0().weather, '多云');
    assert.equal(r0().indoorTemperature, 24, 'weather-only patch keeps indoor manual lock');
    assert.deepEqual(ctx.chatMetadata.ruchang.weatherRegionDays[today][rid], { weather: '多云' }, 'untouched outdoor temp never locked');

    // 旧人物路径：沿用 weatherManual.indoorTemperature 的 {value, scene} 格式与 weatherDays 当日字段
    const p0 = () => api.getState().weather.people.find(p => p.id === 'character');
    api.setWeatherDayScene('character', today, { indoorTemperature: 0 }, { storyDate: today });
    const pm = ctx.chatMetadata.ruchang.weatherManual.character.indoorTemperature;
    assert.equal(pm.value, 0);
    assert.equal(typeof pm.scene, 'string');
    assert.equal(Object.hasOwn(pm, 'startDate'), false, 'legacy person indoor keeps original storage shape');
    assert.equal(p0().indoorTemperature, 0);
    api.setWeatherDayScene('character', today, { indoorTemperature: null }, { storyDate: today });
    assert.equal(ctx.chatMetadata.ruchang.weatherManual.character.indoorTemperature, undefined, 'legacy clear deletes manual lock');
    assert.equal(p0().locks.indoorTemperature, false);
});

test('setWeatherDayScene：全量预校验，任何非法/开关关闭/聊天或日期或场景变化都整单拒绝且零半保存', async () => {
    const h = await loadWeatherHost();
    const { api } = h, ctxA = h.context();
    const today = api.getState().storyDate;
    const r0 = () => api.getState().weather.regions[0], rid = r0().id;

    const expectAtomicReject = (label, fn) => {
        const before = JSON.stringify(h.context().chatMetadata);
        h.resetStats();
        let threw = false, errMsg = '';
        try { fn(); } catch (e) { threw = true; errMsg = e?.message || String(e); }
        assert.ok(threw, label + ': expected rejection');
        assert.equal(JSON.stringify(h.context().chatMetadata), before, label + ': chatMetadata byte-identical after reject (' + errMsg + ')');
        assert.deepEqual(h.stats(), { refreshCount: 0, saveCount: 0 }, label + ': no save/refresh on rejected write');
    };

    expectAtomicReject('indoor out of range with valid weather', () => api.setWeatherDayScene(rid, today, { weather: '雪', indoorTemperature: 61 }));
    expectAtomicReject('indoor non-number', () => api.setWeatherDayScene(rid, today, { weather: '雪', indoorTemperature: '20' }));
    expectAtomicReject('outdoor out of range with indoor', () => api.setWeatherDayScene(rid, today, { temperature: -91, indoorTemperature: 20 }));
    expectAtomicReject('weather wrong type', () => api.setWeatherDayScene(rid, today, { weather: 5 }));
    expectAtomicReject('patch array rejected', () => api.setWeatherDayScene(rid, today, ['晴']));
    expectAtomicReject('unknown location field rejected (cannot rename city via day api)', () => api.setWeatherDayScene(rid, today, { region: '北京', indoorTemperature: 20 }));

    // 过去/未来不能凭空写室温，但同一天室外仍可改
    expectAtomicReject('future indoor rejected', () => api.setWeatherDayScene(rid, '2026-01-11', { weather: '雪', indoorTemperature: 20 }));
    expectAtomicReject('past indoor rejected', () => api.setWeatherDayScene(rid, '2026-01-09', { weather: '雪', indoorTemperature: 20 }));
    api.setWeatherDayScene(rid, '2026-01-11', { weather: '雪' });
    assert.equal(api.getWeatherForDate('2026-01-11').regions[0].weather, '雪');
    assert.notEqual(api.getState().weather.regions[0].weather, '雪', 'today outdoor unchanged by future day override');

    // 开关显隐：关着的字段不能通过旧草稿偷偷写入，混合提交整单拒绝
    api.updateSettings({ weatherIndoor: false });
    expectAtomicReject('indoor switch off', () => api.setWeatherDayScene(rid, today, { weather: '雪', indoorTemperature: 20 }));
    api.updateSettings({ weatherIndoor: true, weatherTempEnabled: false });
    expectAtomicReject('temp master off blocks indoor', () => api.setWeatherDayScene(rid, today, { indoorTemperature: 20 }));
    expectAtomicReject('temp master off blocks outdoor', () => api.setWeatherDayScene(rid, today, { temperature: 3, indoorTemperature: 20 }));
    api.updateSettings({ weatherTempEnabled: true, weatherTemperature: false });
    expectAtomicReject('outdoor temp switch off blocks whole mixed patch', () => api.setWeatherDayScene(rid, today, { weather: '雪', temperature: 3, indoorTemperature: 20 }));
    api.updateSettings({ weatherTemperature: true, weatherCondition: false });
    expectAtomicReject('weather switch off blocks whole mixed patch', () => api.setWeatherDayScene(rid, today, { weather: '雪', indoorTemperature: 20 }));
    api.updateSettings({ weatherCondition: true });

    // 预期作用域/日期/地区/场景任一不符即拒绝
    const wxKey = api.getState().weatherChatKey, regName = r0().region;
    expectAtomicReject('wrong chatKey', () => api.setWeatherDayScene(rid, today, { weather: '雪', indoorTemperature: 20 }, { chatKey: '["other"]' }));
    expectAtomicReject('wrong storyDate expectation', () => api.setWeatherDayScene(rid, today, { indoorTemperature: 20 }, { storyDate: '2026-01-09' }));
    expectAtomicReject('wrong id expectation', () => api.setWeatherDayScene(rid, today, { indoorTemperature: 20 }, { id: 'region:other' }));
    expectAtomicReject('wrong region expectation', () => api.setWeatherDayScene(rid, today, { indoorTemperature: 20 }, { region: '不存在的城市' }));

    // 场景真的换到新地区后，旧地区 id 不再悄悄接收今天室温
    api.setWeatherPerson(rid, { region: '苏州' });
    const newR = r0();
    assert.notEqual(newR.id, rid);
    expectAtomicReject('old region id no longer current scene', () => api.setWeatherDayScene(rid, today, { indoorTemperature: 20, weather: '雪' }));

    // 切聊天：同名不同聊天也不能把 A 的草稿写进 B，且不动 A 的 metadata
    const aMetaBefore = JSON.stringify(ctxA.chatMetadata), wxKeyA = api.getState().weatherChatKey;
    const b = h.mk('chat-b', [{ mes: '2026-01-10。地点：杭州。天气：阴。', is_user: false, send_date: '2026-01-10 09:00' }]);
    h.setActive(b);
    assert.notEqual(api.getState().weatherChatKey, wxKeyA);
    const bR = api.getState().weather.regions[0];
    h.resetStats();
    assert.throws(() => api.setWeatherDayScene(bR.id, api.getState().storyDate, { indoorTemperature: 19 }, { chatKey: wxKeyA }), /聊天已切换/);
    assert.deepEqual(h.stats(), { refreshCount: 0, saveCount: 0 });
    assert.equal(JSON.stringify(ctxA.chatMetadata), aMetaBefore, 'chat A metadata untouched by failed cross-chat write');
    assert.equal(b.chatMetadata.ruchang?.weatherRegionManual, undefined, 'chat B nothing written on rejected expected chatKey');
});

test('日历草稿：同地区换房间、缺失场景和换聊天均整单拒绝，正常上下文一次写入', async () => {
    const h = await loadWeatherHost();
    const { api } = h, today = api.getState().storyDate;
    const id = api.getState().weather.regions[0].id;
    api.setWeatherPerson(id, { place: '江边公馆', room: '起居室' });
    const captured = api.getWeatherDaySceneContext(id);
    assert.ok(captured?.sceneKey && captured?.chatKey);
    const expected = { ...captured, date: today, storyDate: today, dayDraft: true };
    api.setWeatherDayScene(id, today, { temperature: 22.5, indoorTemperature: 26.5 }, expected);
    assert.equal(api.getState().weather.regions[0].temperature, 22.5);
    assert.equal(api.getState().weather.regions[0].indoorTemperature, 26.5);
    api.setWeatherPerson(id, { room: '浴室' });
    const ctxA = h.context(), before = JSON.stringify(ctxA.chatMetadata);
    assert.throws(() => api.setWeatherDayScene(id, today, { temperature: 7, indoorTemperature: 8 }, expected), e => e.code === 'WEATHER_SCENE_CHANGED' && !/江边公馆|起居室|浴室/.test(e.message));
    assert.equal(JSON.stringify(ctxA.chatMetadata), before, 'room mismatch writes neither temperature');
    const current = api.getWeatherDaySceneContext(id);
    assert.throws(() => api.setWeatherDayScene(id, today, { temperature: 7, indoorTemperature: 8 }, { ...expected, sceneKey: null }), /天气场景已变化/);
    assert.throws(() => api.setWeatherDayScene(id, today, { temperature: 7, indoorTemperature: 8 }, { ...expected, ...current, date: '2026-01-09' }), /编辑日期已变化/);
    assert.equal(JSON.stringify(ctxA.chatMetadata), before);
    const b = h.mk('chat-b', [{ mes: '2026-01-10。地点：上海。', is_user: false, send_date: '2026-01-10 09:00' }]);
    h.setActive(b);
    assert.throws(() => api.setWeatherDayScene(id, today, { temperature: 7, indoorTemperature: 8 }, expected));
    assert.equal(JSON.stringify(ctxA.chatMetadata), before, 'old chat remains unchanged');
});

test('日历单日恢复校验场景后清除原覆盖，关闭其中一项也能恢复', async () => {
    const h = await loadWeatherHost(), { api } = h;
    const today = api.getState().storyDate, id = api.getState().weather.regions[0].id;
    api.setWeatherDay(id, today, { weather: '雪', temperature: 9 });
    const captured = api.getWeatherDaySceneContext(id);
    const expected = { ...captured, date: today, storyDate: today, dayDraft: true };
    api.updateSettings({ weatherTemperature: false });
    api.setWeatherDayScene(id, today, null, expected);
    assert.equal(h.context().chatMetadata.ruchang.weatherRegionDays?.[today]?.[id], undefined);
    api.setWeatherDay(id, today, { weather: '雪', temperature: 9 });
    api.setWeatherPerson(id, { room: '另一个房间' });
    const before = JSON.stringify(h.context().chatMetadata);
    assert.throws(() => api.setWeatherDayScene(id, today, null, expected), /天气场景已变化/);
    assert.equal(JSON.stringify(h.context().chatMetadata), before, 'stale restore does not clear either field');
});

test('历史日编辑绑定真实当前场景，场景快照不会出现在序列化状态或提示词', async () => {
    const h = await loadWeatherHost(), { api } = h;
    const today = api.getState().storyDate, oldId = api.getState().weather.regions[0].id;
    api.setWeatherPerson(oldId, { place: '隐秘地点', room: '旧房间' });
    const snapshot = api.getState(), captured = snapshot.weatherSceneContext(oldId);
    assert.ok(captured?.sceneKey); assert.equal(Object.keys(snapshot).includes('weatherSceneContext'), false);
    assert.equal(JSON.stringify(snapshot).includes(captured.sceneKey), false);
    assert.equal(String(snapshot.preview).includes(captured.sceneKey), false);
    const expected = { ...captured, date: '2026-01-09', storyDate: today, dayDraft: true };
    api.setWeatherPerson(oldId, { region: '苏州', room: '新房间' });
    const before = JSON.stringify(h.context().chatMetadata);
    assert.throws(() => api.setWeatherDayScene(oldId, '2026-01-09', { temperature: 22.5 }, expected));
    assert.equal(JSON.stringify(h.context().chatMetadata), before, 'changed current region rejects old historical draft');
});
