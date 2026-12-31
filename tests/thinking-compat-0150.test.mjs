import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {recognize, recognizePrepass, requestCustom, smartThinkingRoute, testSmartConnection, isFlashModel} from '../smart.js';

const opts = {enabled: true, smartEnabled: true};
const body = () => { let seen; return {send: async (url, init) => { seen = JSON.parse(init.body); return {ok: true, status: 200, json: async () => ({choices: [{message: {content: '{"storyDate":null,"events":[]}'}}]})}; }, get: () => seen}; };
const has = (o, k) => Object.hasOwn(o, k);

test('可信完整 Flash 别名：大小写/首尾空格/深寻前缀/日期后缀认，子串与相似模型不认', () => {
  for (const m of ['deepseek-flash', 'DeepSeek-Flash', '  deepseek-flash  ', 'deepseek-v4.1-flash-1214', 'deepseek/deepseek-v4.1-flash-1214', 'deepseek/deepseek-flash'])
    assert.equal(isFlashModel(m), true, m);
  for (const m of ['my-deepseek-flash', 'deepseek-flash-xyz', 'custom-deepseek-flash', 'deepseek-reasoner', 'deepseek', 'deepseek-chat', '', null, undefined])
    assert.equal(isFlashModel(m), false, String(m));
});

test('独立 API：未主动选默认高；显式跟随不传覆盖；高/低/关用 thinking.type + reasoning_effort', async () => {
  const cases = [
    [{url: 'https://relay.example/v1'}, null, 'high'],
    [{url: 'https://relay.example/v1'}, 'follow', null],
    [{url: 'https://relay.example/v1'}, 'high', 'high'],
    [{url: 'https://relay.example/v1'}, 'low', 'low'],
    [{url: 'https://relay.example/v1'}, 'off', 'off'],
    [{url: 'https://api.deepseek.com/v1'}, null, 'high'],
    [{url: 'https://api.deepseek.com/v1'}, 'off', 'off'],
  ];
  for (const [conn, level, expected] of cases) {
    const probe = body();
    await requestCustom({...conn, model: 'deepseek-flash', key: 'k'}, 'p', probe.send, '', level);
    const b = probe.get();
    if (expected === null) { assert.equal(has(b, 'thinking'), false, JSON.stringify(conn) + ' ' + level); assert.equal(has(b, 'reasoning_effort'), false); }
    else if (expected === 'off') { assert.deepEqual(b.thinking, {type: 'disabled'}); assert.equal(has(b, 'reasoning_effort'), false); }
    else { assert.deepEqual(b.thinking, {type: 'enabled'}); assert.equal(b.reasoning_effort, expected); }
    assert.equal(b.max_tokens, 4096);
  }
  // 大小写/完整别名经 requestCustom 也认。
  for (const model of ['DeepSeek-Flash', 'deepseek-v4.1-flash-1214', 'deepseek/deepseek-v4.1-flash-1214']) {
    const probe = body();
    await requestCustom({url: 'https://api.deepseek.com/v1', model, key: 'k'}, 'p', probe.send, '', null);
    assert.equal(probe.get().reasoning_effort, 'high', model);
  }
});

test('独立接口（CUSTOM_PREFIX）：同一 Flash 路由，用户选择的档位真实送到请求；未选默认高，跟随不传覆盖', async () => {
  const connection = {url: 'https://relay.example/v1', model: 'deepseek-flash', key: 'k'};
  const run = async (settings, model = 'deepseek-flash') => {
    const probe = body();
    const prev = globalThis.fetch; globalThis.fetch = probe.send;
    try {
      await recognize({}, {...opts, smartProfileId: 'ruchang-custom:c1', smartModels: {'ruchang-custom:c1': model}, ...settings}, [{mes: 'x'}], connection);
    } finally { globalThis.fetch = prev; }
    return probe.get();
  };
  const defaults = await run({}); assert.deepEqual(defaults.thinking, {type: 'enabled'}); assert.equal(defaults.reasoning_effort, 'high', 'relay 未选默认高');
  assert.equal(has(await run({smartThinkingLevel: 'follow'}), 'thinking'), false, '明确跟随不传覆盖');
  const high = await run({smartThinkingLevel: 'high', smartThinkingLevelPicked: true}); assert.deepEqual(high.thinking, {type: 'enabled'}); assert.equal(high.reasoning_effort, 'high');
  const low = await run({smartThinkingLevel: 'low'}); assert.deepEqual(low.thinking, {type: 'enabled'}); assert.equal(low.reasoning_effort, 'low');
  const off = await run({smartThinkingLevel: 'off'}); assert.deepEqual(off.thinking, {type: 'disabled'}); assert.equal(has(off, 'reasoning_effort'), false);
  assert.equal(has(await run({}, 'deepseek-reasoner'), 'thinking'), false, '非 Flash 模型不注入');
});

test('酒馆已存 native/custom Flash：未选默认高，显式跟随不传覆盖，高/低/关经 override 真实生效；冲突不假改', async () => {
  const run = async (saved, settings = {}, smartModels = {}) => {
    let sent;
    const context = {ConnectionManagerRequestService: {sendRequest: async (...a) => {sent = a; return {content: '{"events":[]}'};}}};
    await recognize(context, {...opts, smartProfileId: 'saved', smartModels, ...settings}, [{mes: 'x'}], null, null, saved);
    return sent[4];
  };
  const nativeRelay = {route: {selected: 'openai', source: 'deepseek'}, profile: {model: 'deepseek-flash', 'api-url': 'https://relay.example/v1'}};
  assert.deepEqual(await run(nativeRelay), {include_reasoning: true, reasoning_effort: 'high'}, 'native 中转未选默认高');
  assert.deepEqual(await run(nativeRelay, {smartThinkingLevel: 'follow'}), {}, '明确跟随不传覆盖');
  assert.deepEqual(await run(nativeRelay, {smartThinkingLevel: 'high', smartThinkingLevelPicked: true}), {include_reasoning: true, reasoning_effort: 'high'});
  assert.deepEqual(await run(nativeRelay, {smartThinkingLevel: 'off'}), {include_reasoning: false});

  const nativeOfficial = {route: {selected: 'openai', source: 'deepseek'}, profile: {model: 'deepseek-flash', 'api-url': 'https://api.deepseek.com/v1'}};
  assert.deepEqual(await run(nativeOfficial), {include_reasoning: true, reasoning_effort: 'high'}, '官方默认高');

  const customRelay = {route: {selected: 'openai', source: 'custom'}, profile: {model: 'deepseek-flash', 'api-url': 'https://relay.example/v1'}};
  assert.deepEqual(JSON.parse((await run(customRelay)).custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'high'}, 'custom 中转未选默认高');
  assert.deepEqual(await run(customRelay, {smartThinkingLevel: 'follow'}), {}, 'custom 明确跟随不改请求体');
  assert.deepEqual(JSON.parse((await run(customRelay, {smartThinkingLevel: 'low'})).custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'low'});

  const customKeep = {route: {selected: 'openai', source: 'custom'}, profile: {model: 'deepseek-flash', 'api-url': 'https://api.deepseek.com/v1', custom_include_body: '{"temperature":0.2}'}};
  assert.deepEqual(JSON.parse((await run(customKeep, {smartThinkingLevel: 'high'})).custom_include_body), {temperature: 0.2, thinking: {type: 'enabled'}, reasoning_effort: 'high'}, '保留无关请求参数并合并思考');

  const customConflict = {route: {selected: 'openai', source: 'custom'}, profile: {model: 'deepseek-flash', 'api-url': 'https://api.deepseek.com/v1', custom_include_body: '{"model":"other"}'}};
  assert.deepEqual(await run(customConflict, {smartThinkingLevel: 'high'}), {}, '关键字段覆盖风险时不强行合并');

  const proxy = {route: {selected: 'openai', source: 'deepseek'}, profile: {model: 'deepseek-flash', proxy: 'named'}};
  assert.deepEqual(await run(proxy, {smartThinkingLevel: 'high'}), {}, '代理不注入');
});

test('酒馆当前 deepseek：官方默认高、关闭保留原方式；当前 custom 显式档真实注入，未选默认跟随', async () => {
  const mk = (cs, model = 'deepseek-flash') => {
    let sentData, create = 0;
    const context = {mainApi: 'openai', chatCompletionSettings: cs, getChatCompletionModel: () => model,
      ChatCompletionService: {sendRequest: async d => {sentData = d; return '{"events":[]}';}},
      generateRaw: async () => {sentData = {raw: true}; return '{"events":[]}';}};
    const openai = {createGenerationParameters: async () => {create++; return {};}};
    return {context, openai, get: () => sentData, creates: () => create};
  };
  // 官方原生默认高
  let h = mk({chat_completion_source: 'deepseek'});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}}, [{mes: 'x'}], null, h.openai);
  assert.equal(h.get().include_reasoning, true); assert.equal(h.get().reasoning_effort, 'high'); assert.equal(h.get().max_tokens, 16384);
  // 关闭保留原方式
  h = mk({chat_completion_source: 'deepseek'});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}, smartThinkingLevel: 'off'}, [{mes: 'x'}], null, h.openai);
  assert.equal(h.get().include_reasoning, false); assert.equal(has(h.get(), 'reasoning_effort'), false);
  // 当前 custom 官方直连：未选也默认高，但必须写进 custom_include_body（顶层字段会被酒馆丢掉）
  h = mk({chat_completion_source: 'custom', custom_url: 'https://api.deepseek.com/v1', custom_include_body: '', custom_exclude_body: ''});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}}, [{mes: 'x'}], null, h.openai);
  assert.equal(has(h.get(), 'thinking'), false, '顶层 thinking 不写');
  assert.equal(has(h.get(), 'reasoning_effort'), false, '顶层 reasoning_effort 不写');
  assert.deepEqual(JSON.parse(h.get().custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'high'});
  // 官方直连的各种精确写法（根/v1/完整 chat/completions/末尾斜杠）未选都默认高
  for (const url of ['https://api.deepseek.com', 'https://api.deepseek.com/', 'https://api.deepseek.com/v1/', 'https://api.deepseek.com/v1/chat/completions', 'https://api.deepseek.com/v1/chat/completions/']) {
    h = mk({chat_completion_source: 'custom', custom_url: url, custom_include_body: '', custom_exclude_body: ''});
    await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}}, [{mes: 'x'}], null, h.openai);
    assert.deepEqual(JSON.parse(h.get().custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'high'}, url);
  }
  // 兼容 Flash 的 custom 地址未选默认高，不依赖官方域名判定
  for (const url of ['https://api.deepseek.com.evil.example/v1', 'http://api.deepseek.com/v1', 'https://api.deepseek.com/v2']) {
    h = mk({chat_completion_source: 'custom', custom_url: url, custom_include_body: '', custom_exclude_body: ''});
    await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}}, [{mes: 'x'}], null, h.openai);
    assert.deepEqual(JSON.parse(h.get().custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'high'}, url);
  }
  // 当前 custom 中转：未选默认高；明确跟随不塞请求体
  h = mk({chat_completion_source: 'custom', custom_url: 'https://relay.example/v1', custom_include_body: '', custom_exclude_body: ''});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}}, [{mes: 'x'}], null, h.openai);
  assert.deepEqual(JSON.parse(h.get().custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'high'}, '第三方未选默认高');
  h = mk({chat_completion_source: 'custom', custom_url: 'https://relay.example/v1', custom_include_body: '', custom_exclude_body: ''});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}, smartThinkingLevel: 'follow'}, [{mes: 'x'}], null, h.openai);
  assert.equal(has(h.get(), 'custom_include_body'), false, '明确跟随不注入');
  // 当前 custom 显式高（主动选）＝custom_include_body 注入；关闭＝disabled 且无旧强度
  h = mk({chat_completion_source: 'custom', custom_url: 'https://relay.example/v1', custom_include_body: '', custom_exclude_body: ''});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}, smartThinkingLevel: 'high', smartThinkingLevelPicked: true}, [{mes: 'x'}], null, h.openai);
  assert.deepEqual(JSON.parse(h.get().custom_include_body), {thinking: {type: 'enabled'}, reasoning_effort: 'high'});
  h = mk({chat_completion_source: 'custom', custom_url: 'https://relay.example/v1', custom_include_body: '', custom_exclude_body: ''});
  await recognize(h.context, {...opts, smartModels: {'': 'deepseek-flash'}, smartThinkingLevel: 'off'}, [{mes: 'x'}], null, h.openai);
  assert.deepEqual(JSON.parse(h.get().custom_include_body), {thinking: {type: 'disabled'}}); assert.equal(has(h.get(), 'reasoning_effort'), false);
  // 参数构造后宿主已带请求体：保留无关参数并合并思考，不丢字段
  {
    let sentData2;
    const c2 = {mainApi: 'openai', chatCompletionSettings: {chat_completion_source: 'custom', custom_url: 'https://relay.example/v1', custom_include_body: '', custom_exclude_body: ''}, getChatCompletionModel: () => 'deepseek-flash', ChatCompletionService: {sendRequest: async d => {sentData2 = d; return '{"events":[]}';}}};
    const o2 = {createGenerationParameters: async () => ({custom_include_body: '{"temperature":0.2}'})};
    await recognize(c2, {...opts, smartModels: {'': 'deepseek-flash'}, smartThinkingLevel: 'high', smartThinkingLevelPicked: true}, [{mes: 'x'}], null, o2);
    assert.deepEqual(JSON.parse(sentData2.custom_include_body), {temperature: 0.2, thinking: {type: 'enabled'}, reasoning_effort: 'high'}, '构造后已有请求体保留无关参数并合并');
    assert.equal(has(sentData2, 'thinking'), false);
    assert.equal(has(sentData2, 'reasoning_effort'), false);
  }
  // 当前 deepseek 走代理、无 payload 能力＝安全直发也不强行塞 payload 控档，不走 generateRaw
  let sentProxy = null, rawCalled = false;
  const proxy = {mainApi: 'openai', chatCompletionSettings: {chat_completion_source: 'deepseek', reverse_proxy: 'https://p'}, getChatCompletionModel: () => 'deepseek-flash',
    ChatCompletionService: { sendRequest: async body => { sentProxy = body; return '{"events":[]}'; } },
    generateRaw: async r => { rawCalled = true; return '{"events":[]}'; },
    openai: { createGenerationParameters: (s, m, t, msgs) => ({ chat_completion_source: 'deepseek', model: m, messages: msgs }) }};
  await recognize(proxy, {...opts, smartThinkingLevel: 'high'}, [{mes: 'x'}], null, proxy.openai);
  assert.equal(rawCalled, false, '不走 generateRaw');
  assert.ok(sentProxy, '经安全直发发送');
  assert.equal(has(sentProxy, 'overridePayload'), false, '不强行写 overridePayload');
});

test('getSmartThinkingSupport（index.js，UI 的实际能力来源）与请求选路一致', async t => {
  const keys = ['SillyTavern', 'document', 'location', 'localStorage', 'window', 'fetch'];
  const desc = new Map(keys.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  t.after(() => { for (const [k, d] of desc) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; });
  const handlers = {}, shared = {};
  const active = {chatId: undefined, characterId: 0, groupId: null, characters: [{name: '乙', avatar: 'x.png'}], name1: '甲', name2: '乙', chat: [], chatMetadata: {}, extensionSettings: shared, mainApi: 'openai',
    eventTypes: {CHAT_CHANGED: 'chat'}, eventSource: {on: (k, fn) => handlers[k] = fn}, saveSettingsDebounced() {}, saveMetadataDebounced() {}, setExtensionPrompt() {}, extensionPrompts: {}};
  globalThis.SillyTavern = {getContext: () => active};
  globalThis.document = {readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }};
  globalThis.location = {reload() {}}; globalThis.localStorage = {getItem() { return null; }, setItem() {}, removeItem() {}};
  globalThis.window = {addEventListener() {}, removeEventListener() {}};
  globalThis.fetch = () => { throw new Error('离线'); };
  const url = s => 'data:text/javascript,' + encodeURIComponent(s);
  let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
  source = source.replace("'/scripts/personas.js'", `'${url('export let user_avatar="fixture"')}'`)
    .replace("'/scripts/user.js'", `'${url('export function getCurrentUserHandle(){return "fixture"}')}'`)
    .replace("'/scripts/extensions.js'", `'${url('export const extensionTypes={}')}'`)
    .replace("'/scripts/openai.js'", `'${url('export const proxies=[]')}'`)
    .replace("'/script.js'", `'${url('export function isGenerating(){return false}')}'`)
    .replace("'/scripts/group-chats.js'", `'${url('export const is_group_generating=false')}'`)
    .replace(/'\.\/ui\.js\?v=[^']+'/, `'${url('export function mountUI(api){globalThis.__supportApi=api;return {refresh(){}}}')}'`)
    .replace(/'\.\/update-check\.js\?v=[^']+'/, `'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
    .replace(/'\.\/memory-source\.js\?v=[^']+'/, `'${url('export function readMemoryScene(c){return null}')}'`);
  source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (_, name, version) => `'${new URL('../' + name + '?v=' + version, import.meta.url).href}'`) + `\n// ${Math.random()}`;
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const api = globalThis.__supportApi;
  const id = api.saveCustomConnection({name: '合成中转', url: 'https://relay.example/v1', model: 'deepseek-flash', key: 'k', rememberKey: false});
  api.updateSettings({enabled: true, smartEnabled: true, smartProfileId: id, smartModels: {[id]: 'deepseek-flash'}});
  assert.deepEqual(api.getSmartThinkingSupport(), {level: 'high', controllable: true, active: true, official: false, kind: 'custom', reason: null, model: 'deepseek-flash'});
  api.updateSettings({smartThinkingLevel: 'follow'});
  assert.equal(api.getSmartThinkingSupport().level, 'follow'); assert.equal(api.getSmartThinkingSupport().active, false);
  api.updateSettings({smartThinkingLevel: 'high'});
  assert.equal(api.getSmartThinkingSupport().active, true);
  api.updateSettings({smartModels: {[id]: 'deepseek-reasoner'}});
  const notFlash = api.getSmartThinkingSupport();
  assert.equal(notFlash.controllable, false); assert.equal(notFlash.reason, 'model');
});
