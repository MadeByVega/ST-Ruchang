import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { intimacyEvent, intimacyBelongs, smartIntimacyBelongs, pregnancyOpportunityEvent } from '../cycle.js';

const names = { user: '小满', character: '阿舟' };
const replyBody = '你与阿舟今天发生了性关系，双方都没有使用任何避孕措施。';

test('姓名后紧跟今天/当晚/在当晚时仍归属当前双方，机会配对不把时间吞成名字', () => {
    for (const text of [
        replyBody,
        '小满与阿舟今天发生了性关系。',
        '阿舟和小满今天发生了性关系。',
        '你与阿舟当晚发生了性关系。',
        '你与阿舟在当晚发生了性关系。',
        '阿舟与你今天发生了性关系。',
        '今天你与阿舟发生了性关系。',
        '你与阿舟其实今天发生了性关系。',
        '阿舟和小满已经发生了性关系。',
    ]) {
        assert.equal(smartIntimacyBelongs(text, names), true, text);
        const found = pregnancyOpportunityEvent(text, { names });
        assert.ok(found, text);
        assert.equal(intimacyBelongs(found, names), true, text);
        for (const pair of found.who.pairs) for (const name of pair) assert.doesNotMatch(name, /今天|当晚|在当晚|其实/, text + ' ' + name);
    }
    const given = pregnancyOpportunityEvent(replyBody, { names });
    assert.deepEqual(given.who.pairs, [['你', '阿舟']]);
    assert.equal(given.protection, false);
    assert.equal(pregnancyOpportunityEvent('你与阿舟今天发生了性关系，全程戴套。', { names }).protection, true);
    const local = intimacyEvent(replyBody);
    assert.deepEqual(local.who.pairs, [['你', '阿舟']]);
    assert.equal(local.protection, false);
    const seasonal = { user: '夏天', character: '今夜' };
    for (const text of ['夏天与今夜今天发生了性关系。', '今夜与夏天今天发生了性关系。', '你与今夜今天发生了性关系。', '小今夜与夏天今天发生了性关系。']) {
        assert.equal(smartIntimacyBelongs(text, seasonal), true, text);
        const found = pregnancyOpportunityEvent(text, { names: seasonal });
        assert.ok(found, text);
        assert.equal(intimacyBelongs(found, seasonal), true, text);
    }
    assert.deepEqual(pregnancyOpportunityEvent('夏天与今夜今天发生了性关系。', { names: seasonal }).who.pairs, [['夏天', '今夜']]);
    assert.deepEqual(pregnancyOpportunityEvent('小今夜与夏天今天发生了性关系。', { names: seasonal }).who.pairs, [['小今夜', '夏天']]);
});

test('long narrative does not backtrack during ownership or opportunity checks', () => {
    const text = '夜色沉静，窗外有风。'.repeat(1000) + '你与阿舟今天发生了性关系。';
    const started = Date.now();
    assert.equal(smartIntimacyBelongs(text, names), true);
    assert.equal(intimacyBelongs(pregnancyOpportunityEvent(text, { names }), names), true);
    assert.ok(Date.now() - started < 1000, 'long text stays fast');
});

test('第三者、相似名、否定、回忆、意愿、假设与陪护不归到当前双方，也不扩大判孕', () => {
    for (const text of [
        '丙青与丁紫棠今天发生了性关系。',
        '你与阿舟舟今天发生了性关系。',
        '小满与阿舟明今天发生了性关系。',
        '你与阿舟的朋友今天发生了性关系。',
    ]) {
        assert.equal(smartIntimacyBelongs(text, names), false, text);
        const found = pregnancyOpportunityEvent(text, { names });
        assert.ok(!found || !intimacyBelongs(found, names), text);
    }
    for (const text of [
        '你与阿舟今天没有发生性关系。',
        '你与阿舟今天没有发生过性关系。',
        '你与阿舟今天并未发生性关系。',
        '回忆里你与阿舟今天发生了性关系。',
        '你与阿舟今天希望发生性关系。',
        '你与阿舟今天愿意发生性关系。',
        '如果你们今天发生了性关系。',
        '假如你与阿舟今天发生了性关系。',
        '要是你与阿舟今天发生了性关系。',
        '你与阿舟今天在陪护病人。',
        '你与阿舟今天照顾发烧的病人。',
        '她有了生理反应，你与阿舟今天在照顾她。',
    ]) assert.equal(pregnancyOpportunityEvent(text, { names }), null, text);
    for (const text of [
        '你与阿舟今天没有发生性关系。', '你与阿舟今天没有发生过性关系。', '你与阿舟今天并未发生性关系。',
        '回忆里你与阿舟今天发生了性关系。', '你与阿舟今天希望发生性关系。', '你与阿舟今天愿意发生性关系。',
        '如果你们今天发生了性关系。', '假如你与阿舟今天发生了性关系。', '要是你与阿舟今天发生了性关系。',
    ]) assert.equal(smartIntimacyBelongs(text, names), false, text);
    for (const text of ['他的手指在你体内抽送了。', '她用口部接触了他。', '他们只是牵手拥抱。', '你与阿舟今天希望发生性关系。']) {
        assert.equal(pregnancyOpportunityEvent(text, { names }), null, text);
    }
    assert.equal(intimacyEvent('你与阿舟今天在陪护病人。'), null);
});

const PERSONA = 'data:text/javascript,export%20let%20user_avatar%3D%22alice%22';
async function host(t) {
    const handlers = {}, shared = {};
    let handler = async () => JSON.stringify({ events: [] });
    const mk = (id, text) => { const c = { chatId: id, characterId: 0, groupId: null, characters: [{ name: '阿舟', avatar: `${id}.png` }], name1: '小满', name2: '阿舟',
        chat: [{ mes: '2033年2月13日。', is_user: false, send_date: `${id}-0` }, { mes: text, is_user: false, send_date: `${id}-1` }],
        chatMetadata: {}, extensionSettings: shared, mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'openai' }, getChatCompletionModel: () => 'mock-model',
        generateRaw: async opts => handler(opts),
        eventTypes: { CHAT_CHANGED: 'chat', MESSAGE_SENT: 'sent', MESSAGE_RECEIVED: 'received', MESSAGE_DELETED: 'deleted', MESSAGE_EDITED: 'edited' },
        eventSource: { on: (k, fn) => handlers[k] = fn }, saveSettingsDebounced() {}, saveMetadataDebounced() {}, setExtensionPrompt() {}, extensionPrompts: {} };
        c.ChatCompletionService = { sendRequest: async body => { const opts = { prompt: body.messages[0].content, responseLength: body.max_tokens }; if (typeof opts.prompt === 'string' && opts.prompt.includes('玩家新消息：\n')) return JSON.stringify({ storyDate: null, storyTime: null, weatherRegions: [] }); return handler(opts); } };
        return c; };
    const ctx = { active: mk('none', '') };
    ctx.active.chatId = undefined; ctx.active.chat = [];
    globalThis.SillyTavern = { getContext: () => ctx.active };
    globalThis.document = { readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
    globalThis.location = { reload() {} };
    globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
    t.after(() => { delete globalThis.SillyTavern; delete globalThis.document; delete globalThis.location; delete globalThis.localStorage; delete globalThis.__intimacyTimeApi; });
    let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
    source = source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
        .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
        .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
        .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D%3Bexport%20function%20createGenerationParameters(settings,model,type,messages)%7Breturn%20%7Bchat_completion_source%3A%22openai%22%2Cmodel%3Amodel%7C%7C%22mock-model%22%2Cmessages%2Cstream%3Atrue%2Cmax_tokens%3A16%7D%3B%7D'")
        .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
        .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
        .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__intimacyTimeApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
    source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (m, name, v) => `'${new URL('../' + name + '?v=' + v, import.meta.url).href}'`) + `\n// ${Math.random()}`;
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const api = globalThis.__intimacyTimeApi;
    const go = c => { ctx.active = c; handlers.chat?.(); return api.getState(); };
    return { api, mk, go, setHandler: f => { handler = f; } };
}

const meta = c => c.chatMetadata.ruchang;
const runHost = async (h, id, text, intimacy) => {
    const c = h.mk(id, text);
    h.go(c);
    h.api.updateCycle({ enabled: true, anchorDate: '2033-02-01', length: 28, periodLength: 5, pregnancy: { enabled: true, mode: 'fixed', probability: 1 } });
    h.setHandler(async () => JSON.stringify({ storyDate: '2033-02-13', dateEvidence: { kind: 'exact', value: '2033年2月13日' }, storyTime: null, weatherRegions: [], events: [], intimacy }));
    await h.api.recognizeOnce();
    return { meta: meta(c), state: h.api.getState() };
};

test('真实双开关宿主：明确发生和机会为真才记录并判孕，模型否定不记，手指口部照顾仅愿望不判，重复识别不重复入账', async t => {
    const h = await host(t);
    h.api.updateSettings({ enabled: true, smartEnabled: true, smartAutoEnabled: true, calendarEnabled: true, intimacyRecord: true });
    const setup = async intimacy => {
        const c = h.mk('pending-' + Math.random(), replyBody);
        h.go(c);
        h.api.updateCycle({ enabled: true, anchorDate: '2033-02-01', length: 28, periodLength: 5, pregnancy: { enabled: true, mode: 'fixed', probability: 1 } });
        h.setHandler(async () => JSON.stringify({ storyDate: '2033-02-13', dateEvidence: { kind: 'exact', value: '2033年2月13日' }, storyTime: null, weatherRegions: [], events: [], intimacy }));
        await h.api.recognizeOnce();
        return { meta: meta(c), state: h.api.getState() };
    };
    const yes = { happened: true, protection: 'no', dream: false, conceptionOpportunity: true };
    const no = { happened: false, protection: 'unknown', dream: false, conceptionOpportunity: false };
    const chanceOnly = await setup(yes);
    assert.equal(chanceOnly.meta.intimacyRecords?.length, 1);
    assert.equal(chanceOnly.meta.pregnancyAttempts?.length, 1);
    assert.equal(chanceOnly.meta.pregnancyAttempts[0].conceived, true);
    assert.equal(chanceOnly.state.cycleProfiles.user.pregnancyNotice?.source, 'smart');
    await h.api.recognizeOnce();
    assert.equal(chanceOnly.meta.intimacyRecords?.length, 1, 'same round repeat does not add a second record');

    const denied = await setup(no);
    assert.equal((denied.meta.intimacyRecords || []).length, 0, 'model explicitly false is not overridden locally');
    assert.equal((denied.meta.pregnancyAttempts || []).length, 0);

    const noChance = await setup({ ...yes, conceptionOpportunity: false });
    assert.equal(noChance.meta.intimacyRecords?.length, 1);
    assert.equal((noChance.meta.pregnancyAttempts || []).length, 0, 'model false opportunity does not judge');

    // 智能独占模式由模型负责语义与归属判断：模型明确 happened=true 且 conceptionOpportunity=true 时直接记录并判孕，宿主不再本地复核措辞或姓名。
    for (const [i, text] of [
        '2033年2月13日。她的手指触碰着他。',
        '2033年2月13日。她用口部接触了他。',
        '2033年2月13日。他们只是牵手拥抱。',
        '2033年2月13日。你与阿舟今天希望发生性关系。',
        '2033年2月13日。你与阿舟今天在照顾发烧的病人。',
        '2033年2月13日。你与阿舟舟今天发生了性关系。',
        '2033年2月13日。丙青与丁紫棠今天发生了性关系。',
    ].entries()) {
        const out = await runHost(h, 'no-judge-' + i, text, yes);
        assert.equal((out.meta.pregnancyAttempts || []).length, 1, text);
        assert.equal(out.meta.pregnancyAttempts[0].conceived, true, text);
        assert.equal(out.state.cycleProfiles.user.pregnancyNotice?.source, 'smart', text);
        assert.equal((out.meta.intimacyRecords || []).length, 1, text);
    }
});
