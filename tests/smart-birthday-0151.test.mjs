import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { recognizeBirthday, smartFailureKind } from '../smart.js';

function mockChatContext({ model = 'deepseek-flash', source = 'deepseek', response, settings = {}, sendImpl = null } = {}) {
  const sends = [], rawCalls = { count: 0 };
  const context = {
    mainApi: 'openai',
    chatCompletionSettings: { ...settings, chat_completion_source: source, reverse_proxy: '' },
    getChatCompletionModel: () => model,
    ChatCompletionService: {
      sendRequest: async (body, stream, signal) => {
        sends.push({ body, stream, signal });
        return sendImpl ? sendImpl(body, stream, signal) : response;
      }
    },
    generateRaw: async () => { rawCalls.count++; throw new Error('generateRaw must not be called'); },
    eventTypes: { GENERATION_STOPPED: 'generation_stopped' },
    eventSource: { on() {}, removeListener() {}, emit() {} }
  };
  const openai = {
    createGenerationParameters: (snapshot, requestedModel, type, builtMessages) => ({
      chat_completion_source: snapshot.chat_completion_source || source,
      model: requestedModel || model, messages: builtMessages, stream: true, max_tokens: 7
    })
  };
  return { context, openai, sends, rawCalls };
}

const opts = { enabled: true, smartEnabled: true, smartAutoEnabled: false };

test('recognizeBirthday：正例核验引用；出站参数、思考预算与直发零 generateRaw', async () => {
  const text = '林海，男。生日：7月23日。妹妹生日：5月1日。';
  for (const row of [
    { level: 'high', picked: true, max: 16384, reasoning: 'high' },
    { level: 'off', picked: false, max: 4096, reasoning: null },
  ]) {
    const h = mockChatContext({ response: JSON.stringify({ month: 7, day: 23, evidence: '生日：7月23日' }) });
    const settings = { ...opts, smartModels: {}, smartThinkingLevel: row.level, smartThinkingLevelPicked: row.picked };
    const result = await recognizeBirthday(h.context, settings, { role: 'char', name: '林海', text }, null, h.openai);
    assert.deepEqual(result, { status: 'found', month: 7, day: 23 });
    assert.equal(h.sends.length, 1);
    assert.equal(h.rawCalls.count, 0, 'generateRaw 零调用');
    const { body, signal } = h.sends[0];
    assert.equal(body.model, 'deepseek-flash');
    assert.equal(body.max_tokens, row.max);
    if (row.level === 'high') {
      assert.notEqual(body.max_tokens, 1024);
      assert.equal(body.include_reasoning, true);
      assert.equal(body.reasoning_effort, 'high');
    } else {
      assert.equal(body.include_reasoning, false);
      assert.equal(Object.hasOwn(body, 'reasoning_effort'), false);
    }
    assert.ok(signal && typeof signal.addEventListener === 'function' && signal.aborted === false);
    const prompt = body.messages[0].content;
    assert.match(prompt, /林海/);
    assert.match(prompt, /只返回一个JSON对象/);
  }
});

test('recognizeBirthday：空文本/null/无效月日/引用失败归类', async () => {
  const empty = mockChatContext({ response: '{}' });
  assert.deepEqual(await recognizeBirthday(empty.context, opts, { role: 'char', name: '林海', text: '   ' }, null, empty.openai), { status: 'none', month: null, day: null });
  assert.equal(empty.sends.length, 0, '空文本不发请求');

  const none = mockChatContext({ response: JSON.stringify({ month: null, day: null, evidence: '' }) });
  assert.deepEqual(await recognizeBirthday(none.context, opts, { role: 'char', name: '林海', text: '没有写生日。' }, null, none.openai), { status: 'none', month: null, day: null });

  const text = '生日：8月19日';
  for (const [payload, label] of [
    [{ month: 8, day: 19, evidence: '9月9日' }, '引用不在原文'],
    [{ month: 8, day: 19, evidence: '' }, '引用为空'],
    [{ month: 8, day: 19, evidence: '生日：8月19日，' + '很长'.repeat(40) }, '引用超长'],
    [{ month: 13, day: 1, evidence: '生日：8月19日' }, '13 月'],
    [{ month: 2, day: 30, evidence: '生日：8月19日' }, '2月30日'],
    [{ month: 8.5, day: 19, evidence: '生日：8月19日' }, '非整数'],
  ]) {
    const h = mockChatContext({ response: JSON.stringify(payload) });
    await assert.rejects(
      recognizeBirthday(h.context, opts, { role: 'char', name: '林海', text }, null, h.openai),
      err => smartFailureKind(err) === 'format', label
    );
  }
});

const PERSONA = "data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
const OPENAI_MOCK = "data:text/javascript," + encodeURIComponent('export function createGenerationParameters(s,r,t,m){return{chat_completion_source:s.chat_completion_source||"deepseek",model:r||"deepseek-flash",messages:m,stream:true,max_tokens:7,reverse_proxy:""};}export function getChatCompletionModel(){return "deepseek-flash";}');

async function host(tag) {
  const handlers = {}, shared = {}, power = { persona_description: '' };
  let sendHandler = async () => JSON.stringify({ month: null, day: null, evidence: '' });
  const sends = [];
  const mk = (id, { date = '2031-03-10', player = '玩家甲', character = '林海', avatar = `${id}.png`, card = {} } = {}) => ({
    chatId: id, characterId: 0, groupId: null, characters: [{ name: character, avatar, ...card }],
    name1: player, name2: character, chat: [{ mes: `${date}。`, is_user: false, send_date: `${id}-0` }],
    chatMetadata: {}, extensionSettings: shared, powerUserSettings: power,
    mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'deepseek', reverse_proxy: '' },
    getChatCompletionModel: () => 'deepseek-flash',
    ChatCompletionService: { sendRequest: async (body, stream, signal) => { sends.push({ body, stream, signal }); return sendHandler(body, stream, signal); } },
    generateRaw: async () => { throw new Error('no generateRaw'); },
    eventTypes: { CHAT_CHANGED: 'chat', MESSAGE_SENT: 'sent', MESSAGE_RECEIVED: 'received', MESSAGE_DELETED: 'deleted', MESSAGE_EDITED: 'edited', PERSONA_CHANGED: 'persona' },
    eventSource: { on: (k, fn) => handlers[k] = fn },
    saveSettingsDebounced() {}, saveMetadataDebounced() {}, setExtensionPrompt() {}, extensionPrompts: {}
  });
  const ctx = { active: mk('none') }; ctx.active.chatId = undefined; ctx.active.chat = [];
  globalThis.SillyTavern = { getContext: () => ctx.active };
  globalThis.document = { readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  globalThis.location = { reload() {} }; globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
  source = source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
    .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
    .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
    .replace("'/scripts/openai.js'", `'${OPENAI_MOCK}'`)
    .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
    .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
    .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__smartBdayApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
  source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (m, name, v) => `'${new URL('../' + name + '?v=' + v, import.meta.url).href}'`) + `\n// ${tag}-${Math.random()}`;
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const api = globalThis.__smartBdayApi;
  const go = chat => { ctx.active = chat; handlers.chat?.(); return api.getState(); };
  const setSend = fn => { sendHandler = fn; };
  return { api, mk, go, handlers, shared, power, sends, setSend };
}

const foundReply = (m, d, evidence) => JSON.stringify({ month: m, day: d, evidence });
const noneReply = () => JSON.stringify({ month: null, day: null, evidence: '' });
const cardEvents = s => s.events.filter(e => e.source === 'card' && e.type === 'birthday');
const personaEvents = s => s.events.filter(e => e.source === 'persona' && e.type === 'birthday');

test('智能开启：模型 found 用模型月日、none 不拿本地误读补；缓存与请求次数', async () => {
  const h = await host('smart-card');
  const descFound = '林海。生日：7月23日。妹妹生日：5月1日。';
  let reply = foundReply(7, 23, '生日：7月23日');
  h.setSend(async () => reply);
  const settings = { smartEnabled: true, smartAutoEnabled: false };
  h.api.updateSettings(settings);
  const a = h.mk('chat-a', { card: { description: '林海。生日：8月19日。妹妹生日：5月1日。' } });
  let s = h.go(a);
  assert.equal(s.birthdayReads.card, 'loading');
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(h.sends.length, 1, '原文证据不在送出文本，模型返回 format 失败');
  assert.equal(s.birthdayReads.card, 'failed');
  assert.equal(s.birthdayReads.cardAutoMonthDay, null);

  reply = foundReply(7, 23, '生日：7月23日');
  const b = h.mk('chat-b-1', { avatar: 'b.png', card: { description: descFound } });
  s = h.go(b);
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 7, day: 23 });
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-07-23']);
  assert.equal(h.sends.length, 2, '前一张失败后，第二张只发 1 次');

  // 多次 state/refresh 不再发请求；同卡新聊天同缓存键命中 0 次
  h.api.getState(); h.api.getState();
  const b2 = h.mk('chat-b-2', { avatar: 'b.png', card: { description: descFound } });
  s = h.go(b2); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(h.sends.length, 2);
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-07-23']);

  // 改卡描述 -> 再发 1 次
  const changed = descFound + '\n补充设定。';
  const b3 = h.mk('chat-b-3', { avatar: 'b.png', card: { description: changed } });
  s = h.go(b3); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(h.sends.length, 3);
  assert.equal(s.birthdayReads.card, 'found');

  // 模型 none：读 none，不出现本地误读日期（本地会读到 8月19日）
  h.setSend(async () => noneReply());
  const c = h.mk('chat-c-1', { avatar: 'c.png', card: { description: '林海。生日：8月19日。' } });
  s = h.go(c); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(h.sends.length, 4);
  assert.equal(s.birthdayReads.card, 'none');
  assert.equal(s.birthdayReads.cardAutoMonthDay, null);
  assert.deepEqual(cardEvents(s), []);
  // none 缓存第二次打开 0 请求
  const c2 = h.mk('chat-c-2', { avatar: 'c.png', card: { description: '林海。生日：8月19日。' } });
  s = h.go(c2); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(h.sends.length, 4);
  assert.equal(s.birthdayReads.card, 'none');
  assert.deepEqual(cardEvents(s), []);
});

test('智能开启：网络/超时失败不写持久缓存、不自动重发；手动 reread 成功；人设对称', async () => {
  const h = await host('smart-fail-persona');
  h.api.updateSettings({ smartEnabled: true, smartAutoEnabled: false });
  h.setSend(async () => { throw new Error('network failed to fetch'); });
  const a = h.mk('f1', { card: { description: '林海。生日：7月23日。' } });
  let s = h.go(a); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'failed');
  assert.equal(h.shared.ruchang.smartBirthdayCache ? Object.keys(h.shared.ruchang.smartBirthdayCache).length : 0, 0, '失败不写持久缓存');
  const count = h.sends.length;
  h.api.getState(); h.api.refresh?.(); h.api.getState();
  await h.api.flushSmartBirthdays();
  assert.equal(h.sends.length, count, '失败黑名单内不自动重发');
  assert.equal(h.api.getState().birthdayReads.card, 'failed');

  // 手动重读成功
  h.setSend(async () => foundReply(7, 23, '生日：7月23日'));
  const reread = await h.api.rereadSmartBirthday('card');
  assert.deepEqual(reread, { status: 'found', month: 7, day: 23 });
  s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-07-23']);

  // 人设智能读取与缓存
  h.power.persona_description = '玩家甲的生日：4月5日。';
  h.setSend(async () => foundReply(4, 5, '生日：4月5日'));
  const p = h.mk('p1', { card: { description: '没有生日。' } });
  s = h.go(p); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(s.birthdayReads.persona, 'found');
  assert.deepEqual(s.birthdayReads.personaAutoMonthDay, { month: 4, day: 5 });
  assert.deepEqual(personaEvents(s).map(e => e.date), ['2031-04-05']);
  const before = h.sends.length;
  const p2 = h.mk('p2', { avatar: 'p1.png', card: { description: '没有生日。' } });
  s = h.go(p2); await h.api.flushSmartBirthdays(); s = h.api.getState();
  assert.equal(h.sends.length, before, '人设缓存命中 0 新请求');
  assert.equal(s.birthdayReads.persona, 'found');
});

test('手填覆盖与 rereadSmartBirthday 契约', async () => {
  const h = await host('override-reread');
  h.api.updateSettings({ smartEnabled: true, smartAutoEnabled: false });
  h.setSend(async () => foundReply(7, 23, '生日：7月23日'));
  const a = h.mk('o1', { card: { description: '林海。生日：7月23日。妹妹生日：5月1日。' } });
  let s = h.go(a);
  const scope = s.cardBirthdayOverride.scope;
  assert.ok(scope);
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: null, day: null });
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'found');

  h.api.setCardBirthdayOverride({ month: 3, day: 14 }, scope);
  s = h.api.getState();
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: 3, day: 14 });
  assert.deepEqual(s.birthdayReads.cardManual, { month: 3, day: 14 });
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 7, day: 23 }, '自动与手填不混淆');
  assert.notEqual(s.birthdayReads.card, 'loading');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-03-14']);
  assert.throws(() => h.api.setCardBirthdayOverride({ month: 4, day: 1 }, 'card-wrong-scope'), /角色卡已切换/);
  assert.throws(() => h.api.setCardBirthdayOverride({ month: 2, day: 30 }, scope), /无效/);

  // 手填保存 clears tombstone
  const id = cardEvents(s)[0].id;
  h.api.deleteEvent(id); s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'deleted');
  h.api.setCardBirthdayOverride({ month: 3, day: 14 }, scope); s = h.api.getState();
  assert.ok(cardEvents(s).some(e => e.id === id), '保存手填解除墓碑');
  assert.equal((a.chatMetadata.ruchang.tombstones || []).includes(id), false);

  // reread found: 清手填与墓碑、写缓存
  h.api.deleteEvent(id);
  h.setSend(async () => foundReply(7, 23, '生日：7月23日'));
  const found = await h.api.rereadSmartBirthday('card');
  assert.deepEqual(found, { status: 'found', month: 7, day: 23 });
  s = h.api.getState();
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: null, day: null });
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-07-23']);

  // reread none: 写 none 缓存、保留手填
  h.api.setCardBirthdayOverride({ month: 6, day: 1 }, scope);
  h.setSend(async () => noneReply());
  const none = await h.api.rereadSmartBirthday('card');
  assert.deepEqual(none, { status: 'none', month: null, day: null });
  s = h.api.getState();
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: 6, day: 1 }, 'none 不清手填');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-06-01']);
  const cacheKeys = Object.keys(h.shared.ruchang.smartBirthdayCache || {});
  assert.ok(cacheKeys.some(k => h.shared.ruchang.smartBirthdayCache[k].status === 'none'), 'none 写入缓存');

  // reread reject: 不写持久缓存
  const before = JSON.stringify(h.shared.ruchang.smartBirthdayCache);
  h.setSend(async () => { throw new Error('timeout'); });
  await assert.rejects(h.api.rereadSmartBirthday('card'));
  assert.equal(JSON.stringify(h.shared.ruchang.smartBirthdayCache), before, '失败不改持久缓存');

  // null 清除恢复自动
  h.api.setCardBirthdayOverride(null, scope); s = h.api.getState();
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: null, day: null });
});

test('非智能模式：本地读取，模型零调用，cardAutoMonthDay 为本地月日', async () => {
  const h = await host('local-only');
  const a = h.mk('n1', { card: { description: '林海。生日：8月19日。' } });
  let s = h.go(a);
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(h.sends.length, 0);
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 8, day: 19 });
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-08-19']);
});
