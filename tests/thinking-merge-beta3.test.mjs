import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize, smartThinkingRoute} from '../smart.js';

const opts = {enabled: true, smartEnabled: true};

function currentRoute({settings = {}, gen = {}, model = 'deepseek-flash'} = {}) {
    let sent;
    const chat = {chat_completion_source: 'custom', custom_url: 'https://relay.example/v1', custom_include_body: '', custom_exclude_body: '', ...settings};
    const context = {mainApi: 'openai', chatCompletionSettings: chat, getChatCompletionModel: () => model,
        ChatCompletionService: {sendRequest: async d => { sent = d; return '{"events":[]}'; }},
        generateRaw: async () => { sent = {raw: true}; return '{"events":[]}'; }};
    const openai = {createGenerationParameters: async () => ({
        chat_completion_source: chat.chat_completion_source,
        custom_url: chat.custom_url,
        custom_include_body: chat.custom_include_body,
        custom_exclude_body: chat.custom_exclude_body,
        messages: [{role: 'user', content: 'x'}],
        ...gen,
    })};
    return {context, openai, get: () => sent};
}

async function runCurrent({settings = {}, gen = {}, smartModels = {'': 'deepseek-flash'}, model = 'deepseek-flash'} = {}) {
    const f = currentRoute({settings, gen, model});
    await recognize(f.context, {...opts, smartModels, ...settings}, [{mes: 'x'}], null, f.openai);
    return f.get();
}

test('beta.3 当前 custom：保留无关参数与排除列表，高/低/关合并思考，关闭不残留强度，跟随不改请求', async () => {
    const base = '{"temperature":0.2,"top_p":0.9}';
    const high = await runCurrent({settings: {smartThinkingLevel: 'high', custom_include_body: base, custom_exclude_body: '["frequency_penalty"]'}});
    assert.deepEqual(JSON.parse(high.custom_include_body), {temperature: 0.2, top_p: 0.9, thinking: {type: 'enabled'}, reasoning_effort: 'high'});
    assert.equal(high.custom_exclude_body, '["frequency_penalty"]', '字段排除列表原样保留');
    assert.equal(high.max_tokens, 16384);
    assert.equal(Object.hasOwn(high, 'thinking'), false);
    assert.equal(Object.hasOwn(high, 'reasoning_effort'), false);

    const low = await runCurrent({gen: {custom_include_body: '{"temperature":0.2,"reasoning_effort":"high","thinking":{"type":"enabled"}}'}, settings: {smartThinkingLevel: 'low', custom_include_body: '{"temperature":0.2}'}});
    assert.deepEqual(JSON.parse(low.custom_include_body), {temperature: 0.2, thinking: {type: 'enabled'}, reasoning_effort: 'low'}, '同名思考设置由手选档覆盖');

    const off = await runCurrent({settings: {smartThinkingLevel: 'off', custom_include_body: '{"temperature":0.2}'}});
    assert.deepEqual(JSON.parse(off.custom_include_body), {temperature: 0.2, thinking: {type: 'disabled'}}, '关闭清掉旧强度');
    assert.equal(off.max_tokens, 4096);

    const follow = await runCurrent({settings: {smartThinkingLevel: 'follow', custom_include_body: base}});
    assert.equal(follow.custom_include_body, base, '跟随保留原请求体');
    assert.equal(follow.max_tokens, 4096);
    assert.equal(Object.hasOwn(follow, 'thinking'), false);
});

test('beta.3 已存 custom 只合并自己 profile 的 YAML/JSON 请求体，不带入当前主连接请求体', async () => {
    const parsed = [];
    const original = globalThis.SillyTavern;
    globalThis.SillyTavern = {libs: {yaml: {parse: text => {
        parsed.push(text);
        if (text.includes('temperature:')) return {temperature: 0.2, reasoning_effort: 'low', thinking: {type: 'enabled'}};
        return JSON.parse(text);
    }}}};
    try {
        let sent;
        const context = {chatCompletionSettings: {chat_completion_source: 'custom', custom_include_body: '{"main_only":true}', custom_exclude_body: '["main_exclude"]'},
            ConnectionManagerRequestService: {sendRequest: async (...a) => { sent = a; return {content: '{"events":[]}'}; }}};
        const profile = {model: 'deepseek-flash', 'api-url': 'https://relay.example/v1', custom_include_body: 'temperature: 0.2\nreasoning_effort: low\nthinking:\n  type: enabled', custom_exclude_body: '["frequency_penalty"]'};
        const saved = {route: {selected: 'openai', source: 'custom'}, profile};
        await recognize(context, {...opts, smartProfileId: 'saved', smartModels: {saved: 'deepseek-flash'}, smartThinkingLevel: 'high'}, [{mes: 'x'}], null, null, saved);
        assert.ok(parsed.includes(profile.custom_include_body) && parsed.includes(profile.custom_exclude_body), '使用宿主 yaml.parse 解析已存连接自己的请求体与排除列表');
        assert.equal(parsed.some(text => text.includes('main_only') || text.includes('main_exclude')), false, '不读取当前主连接请求体');
        const include = JSON.parse(sent[4].custom_include_body);
        assert.deepEqual(include, {temperature: 0.2, thinking: {type: 'enabled'}, reasoning_effort: 'high'});
        assert.equal(Object.hasOwn(include, 'main_only'), false, '不借用当前主聊天请求体');
        assert.equal(sent[4].custom_exclude_body, profile.custom_exclude_body, '传递 profile 自己的排除列表，过滤掉被禁用的字段');
        assert.equal(String(sent[4].custom_exclude_body).includes('main_exclude'), false, '不借用当前主聊天连接的排除列表');
        assert.equal(profile.custom_exclude_body, '["frequency_penalty"]', '原 profile 排除列表保留');
        assert.equal(sent[2], 16384);
    } finally { if (original === undefined) delete globalThis.SillyTavern; else globalThis.SillyTavern = original; }
    // 纯 JSON 无需 yaml 库也能合并
    let sent2;
    const context2 = {ConnectionManagerRequestService: {sendRequest: async (...a) => { sent2 = a; return {content: '{"events":[]}'}; }}};
    await recognize(context2, {...opts, smartProfileId: 'saved', smartModels: {saved: 'deepseek-flash'}, smartThinkingLevel: 'off'}, [{mes: 'x'}], null, null,
        {route: {selected: 'openai', source: 'custom'}, profile: {model: 'deepseek-flash', 'api-url': 'https://relay.example/v1', custom_include_body: '{"temperature":0.2,"reasoning_effort":"high"}'}});
    assert.deepEqual(JSON.parse(sent2[4].custom_include_body), {temperature: 0.2, thinking: {type: 'disabled'}});
    assert.equal(Object.hasOwn(sent2[4], 'custom_exclude_body'), false, 'profile 未配置排除列表时不凭空带入');
});

test('beta.3 自定义请求体不能借 enable_web_search/request_images 绕过禁用，单纯 false 不锁 UI', async () => {
    const include = '{"temperature":0.2,"enable_web_search":true,"request_images":true}';
    const routeContext = currentRoute({settings: {custom_include_body: include}});
    const route = smartThinkingRoute(routeContext.context, {...opts, smartThinkingLevel: 'high'}, null, routeContext.openai);
    assert.equal(route.controllable, true, 'true 旗标应被过滤而不是锁住 UI');
    const high = await runCurrent({settings: {smartThinkingLevel: 'high', custom_include_body: include}});
    const highBody = JSON.parse(high.custom_include_body);
    assert.equal(highBody.temperature, 0.2);
    assert.equal(highBody.enable_web_search, false);
    assert.equal(highBody.request_images, false);
    assert.equal(high.enable_web_search, false); assert.equal(high.request_images, false);
    // 跟随不注入思考，但同一次识别的禁用仍不能被请求体绕过
    const follow = await runCurrent({settings: {smartThinkingLevel: 'follow', custom_include_body: include}});
    const followBody = JSON.parse(follow.custom_include_body);
    assert.equal(followBody.enable_web_search, false);
    assert.equal(followBody.request_images, false);
    assert.equal(Object.hasOwn(followBody, 'thinking'), false);
    assert.equal(Object.hasOwn(followBody, 'reasoning_effort'), false);
    // 单纯 false 不阻止选择、也不被改写丢弃
    const falseOnly = '{"temperature":0.2,"enable_web_search":false,"request_images":false}';
    const falseRoute = currentRoute({settings: {custom_include_body: falseOnly}});
    assert.equal(smartThinkingRoute(falseRoute.context, {...opts, smartThinkingLevel: 'high'}, null, falseRoute.openai).controllable, true);
    const kept = await runCurrent({settings: {smartThinkingLevel: 'high', custom_include_body: falseOnly}});
    assert.deepEqual(JSON.parse(kept.custom_include_body), {temperature: 0.2, enable_web_search: false, request_images: false, thinking: {type: 'enabled'}, reasoning_effort: 'high'});
    // 已存 custom 也同样过滤，并保留自己的排除列表
    let sent;
    const context = {ConnectionManagerRequestService: {sendRequest: async (...a) => { sent = a; return {content: '{"events":[]}'}; }}};
    const saved = {route: {selected: 'openai', source: 'custom'}, profile: {model: 'deepseek-flash', 'api-url': 'https://relay.example/v1', custom_include_body: include, custom_exclude_body: '["frequency_penalty"]'}};
    assert.equal(smartThinkingRoute(context, {...opts, smartProfileId: 'saved', smartThinkingLevel: 'high'}, null, null, saved).controllable, true);
    await recognize(context, {...opts, smartProfileId: 'saved', smartThinkingLevel: 'high'}, [{mes: 'x'}], null, null, saved);
    const savedBody = JSON.parse(sent[4].custom_include_body);
    assert.equal(savedBody.enable_web_search, false); assert.equal(savedBody.request_images, false);
    assert.equal(sent[4].custom_exclude_body, '["frequency_penalty"]');
    // 已存 custom 跟随：不注入思考，也不额外带 profile 的 include/exclude
    let followSent;
    const followContext = {ConnectionManagerRequestService: {sendRequest: async (...a) => { followSent = a; return {content: '{"events":[]}'}; }}};
    await recognize(followContext, {...opts, smartProfileId: 'saved', smartThinkingLevel: 'follow'}, [{mes: 'x'}], null, null, saved);
    assert.deepEqual(followSent[4], {}, '跟随不改 override，不误带其它连接参数');
});

test('beta.3 无法可靠合并或关键字段风险保留防护并标明实际跟随；排除思考字段只让实际跟随', async () => {
    // 关键字段覆盖：当前连接显式选模型时拒绝发送，不把请求体里 model/messages/tools/stream 带入
    const critical = currentRoute({settings: {smartThinkingLevel: 'high', custom_include_body: '{"model":"other","messages":[],"tools":[],"stream":true}'}});
    await assert.rejects(() => recognize(critical.context, {...opts, smartModels: {'': 'deepseek-flash'}, ...critical.context.chatCompletionSettings}, [{mes: 'x'}], null, critical.openai), /无法安全合并/);
    assert.equal(critical.get(), undefined, '危险请求不下发');
    // 当前连接未显式选模型：实际跟随原连接（generateRaw），不注入
    const follow = currentRoute({settings: {custom_include_body: '{"stream":true}'}});
    assert.equal(smartThinkingRoute(follow.context, {...opts, smartThinkingLevel: 'high'}, {...follow.context.chatCompletionSettings, model: 'deepseek-flash'}, follow.openai).controllable, false);
    await assert.rejects(recognize(follow.context, {...opts, smartThinkingLevel: 'high'}, [{mes: 'x'}], null, follow.openai), /无法安全合并/);
    assert.equal(follow.get(), undefined, '不安全请求体合并拒绝发送，且不走 generateRaw');

    // 排除列表只排除思考字段：请求安全，可实际跟随发送，但不写入无效思考
    const excluded = await runCurrent({settings: {smartThinkingLevel: 'high', custom_include_body: '{"temperature":0.2}', custom_exclude_body: '["thinking","reasoning_effort"]'}});
    assert.deepEqual(JSON.parse(excluded.custom_include_body), {temperature: 0.2}, '不注入被排除的思考字段');
    assert.equal(excluded.max_tokens, 4096, '实际跟随不按高预留 16384');

    // 解析失败：无法可靠保留时标明不可控，实际跟随
    const broken = {custom_include_body: 'a: [unclosed'};
    const bad = currentRoute({settings: broken});
    const route = smartThinkingRoute(bad.context, {...opts, smartThinkingLevel: 'high'}, {...bad.context.chatCompletionSettings, model: 'deepseek-flash'}, bad.openai);
    assert.equal(route.controllable, false); assert.equal(route.reason, 'conflict'); assert.equal(route.active, false);
    // 已存 custom 同样不覆盖
    let savedSent;
    const savedContext = {ConnectionManagerRequestService: {sendRequest: async (...a) => { savedSent = a; return {content: '{"events":[]}'}; }}};
    const saved = {route: {selected: 'openai', source: 'custom'}, profile: {model: 'deepseek-flash', 'api-url': 'https://relay.example/v1', custom_include_body: '{"reasoning_effort":"low"}'}};
    assert.equal(smartThinkingRoute(savedContext, {...opts, smartProfileId: 'saved', smartThinkingLevel: 'high'}, null, null, saved).controllable, true);
    await recognize(savedContext, {...opts, smartProfileId: 'saved', smartModels: {saved: 'deepseek-flash'}, smartThinkingLevel: 'follow'}, [{mes: 'x'}], null, null, saved);
    assert.deepEqual(savedSent[4], {model: 'deepseek-flash'}, '跟随不动 override');
});

test('beta.3 自动输出预算：跟随/关闭/不支持 4096，高低 16384，手填始终优先', async () => {
    const run = async (extra, connectionSettings = {}) => {
        const f = currentRoute({settings: connectionSettings});
        await recognize(f.context, {...opts, smartModels: {'': 'deepseek-flash'}, ...extra}, [{mes: 'x'}], null, f.openai);
        return f.get();
    };
    assert.equal((await run({smartThinkingLevel: 'follow'})).max_tokens, 4096);
    assert.equal((await run({smartThinkingLevel: 'off'})).max_tokens, 4096);
    assert.equal((await run({smartThinkingLevel: 'high'})).max_tokens, 16384);
    assert.equal((await run({smartThinkingLevel: 'low'})).max_tokens, 16384);
    assert.equal((await run({smartThinkingLevel: 'high', smartMaxTokens: 2048})).max_tokens, 2048);
    const unsupported = await run({smartThinkingLevel: 'high'}, {custom_include_body: '{"temperature":0.2}', custom_exclude_body: '["thinking"]'});
    assert.equal(unsupported.max_tokens, 4096, '不支持时实际跟随，不按高预留');
    assert.equal(unsupported.custom_include_body, '{"temperature":0.2}');
});
