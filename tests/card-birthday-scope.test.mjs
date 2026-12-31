import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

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
    ChatCompletionService: { sendRequest: async (body, stream, signal) => { sends.push({ body, stream, signal }); return sendHandler(body.messages?.[0]?.content || '', body, stream, signal); } },
    generateRaw: async () => { throw new Error('no generateRaw'); },
    eventTypes: { CHAT_CHANGED: 'chat', MESSAGE_SENT: 'sent', MESSAGE_RECEIVED: 'received', MESSAGE_DELETED: 'deleted', MESSAGE_EDITED: 'edited', PERSONA_CHANGED: 'persona' },
    eventSource: { on: (k, fn) => handlers[k] = fn },
    saveSettingsDebounced() {}, saveMetadataDebounced() {}, setExtensionPrompt() {}, extensionPrompts: {}
  });
  const ctx = { active: mk('none') }; ctx.active.chatId = undefined; ctx.active.chat = [];
  globalThis.SillyTavern = { getContext: () => ctx.active };
  globalThis.document = { readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; } };
  globalThis.location = { reload() {} }; globalThis.localStorage = { getItem() { return null; }, setItem() {}, removeItem() {} };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.fetch = () => { throw new Error('offline unit test'); };
  let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
  source = source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
    .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
    .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
    .replace("'/scripts/openai.js'", `'${OPENAI_MOCK}'`)
    .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
    .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
    .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bdayScopeApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
  source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (m, name, v) => `'${new URL('../' + name + '?v=' + v, import.meta.url).href}'`) + `\n// ${tag}-${Math.random()}`;
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const api = globalThis.__bdayScopeApi;
  const go = chat => { ctx.active = chat; handlers.chat?.(); return api.getState(); };
  return { api, mk, go, shared, power, sends, setSend: fn => { sendHandler = fn; } };
}

const foundReply = (m, d, evidence) => JSON.stringify({ month: m, day: d, evidence });
const noneReply = () => JSON.stringify({ month: null, day: null, evidence: '' });
const cardEvents = s => s.events.filter(e => e.source === 'card' && e.type === 'birthday');
const personaEvents = s => s.events.filter(e => e.source === 'persona' && e.type === 'birthday');
const birthdayPrompts = h => h.sends.filter(s => String(s.body.messages?.[0]?.content || '').startsWith('只找'));

// ---------- 1. 纪念日模块关闭：不发自动生日请求、不显示假 loading ----------

test('纪念日模块关闭：智能开启也不发自动生日请求、不显示假 loading；开启后补读一次并复用缓存', async () => {
  const h = await host('cal-gate');
  h.api.updateSettings({ smartEnabled: true, smartAutoEnabled: false, cardBirthday: true, personaBirthday: true, calendarEnabled: false });
  h.power.persona_description = '玩家甲。生日：4月5日。';
  h.setSend(async prompt => /玩家甲/.test(prompt) ? foundReply(4, 5, '生日：4月5日') : foundReply(7, 23, '生日：7月23日'));
  const card = { description: '林海。生日：7月23日。' };
  let s = h.go(h.mk('cg-1', { card, character: '林海' }));
  assert.notEqual(s.birthdayReads.card, 'loading', '模块关闭不显示假 loading');
  assert.notEqual(s.birthdayReads.persona, 'loading', '人设侧同样不显示假 loading');
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(h.sends.length, 0, '纪念日模块关闭零自动请求');
  assert.deepEqual(cardEvents(s), []);
  assert.deepEqual(personaEvents(s), []);

  // 开启后补读：卡与人设各一次
  h.api.updateSettings({ calendarEnabled: true });
  s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'loading', '开启后正常进入读取');
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 7, day: 23 });
  assert.equal(s.birthdayReads.persona, 'found');
  assert.deepEqual(s.birthdayReads.personaAutoMonthDay, { month: 4, day: 5 });
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-07-23']);
  assert.deepEqual(personaEvents(s).map(e => e.date), ['2031-04-05']);
  assert.equal(h.sends.length, 2, '卡 + 人设各一请求');

  // 关闭再开：命中缓存，不重复请求
  h.api.updateSettings({ calendarEnabled: false });
  h.api.updateSettings({ calendarEnabled: true });
  await h.api.flushSmartBirthdays();
  assert.equal(h.sends.length, 2, '缓存命中不重复请求');
  assert.equal(h.api.getState().birthdayReads.card, 'found');
});

test('纪念日模块关闭：原先排队等待的任务不启动，开启后补缺只补一次', async () => {
  const h = await host('cal-queued');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true, personaBirthday: false, calendarEnabled: true });
  h.setSend(async () => foundReply(7, 23, '生日：7月23日'));
  const card = { description: '林海。生日：7月23日。' };
  let s = h.go(h.mk('cq-1', { card, character: '林海' }));
  assert.equal(s.birthdayReads.card, 'loading');
  // 任务已排队但还没跑；模块关闭后再 flush，排队任务不得启动
  h.api.updateSettings({ calendarEnabled: false });
  await h.api.flushSmartBirthdays();
  assert.equal(h.sends.length, 0, '排队任务在模块关闭后不启动');
  assert.notEqual(h.api.getState().birthdayReads.card, 'loading');
  // 再打开：补缺一次
  h.api.updateSettings({ calendarEnabled: true });
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.equal(h.sends.length, 1, '开启后补读一次');
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 7, day: 23 });
});

test('纪念日模块关闭：不清手填，手填优先；不把「不告诉角色」当作关闭读取', async () => {
  const h = await host('cal-manual');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true, personaBirthday: false, calendarEnabled: false });
  h.setSend(async () => foundReply(7, 23, '生日：7月23日'));
  const card = { description: '林海。生日：7月23日。' };
  let s = h.go(h.mk('cm-1', { card, character: '林海' }));
  const scope = s.cardBirthdayOverride.scope;
  h.api.setCardBirthdayOverride({ month: 3, day: 14 }, scope);
  s = h.api.getState();
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: 3, day: 14 }, '模块关闭不清手填');
  await h.api.flushSmartBirthdays();
  assert.equal(h.sends.length, 0, '手填优先且模块关闭，零请求');

  // 开启：手填仍保留并优先，不因自动读覆盖
  h.api.updateSettings({ calendarEnabled: true });
  s = h.api.getState();
  assert.deepEqual(s.cardBirthdayOverride, { scope, month: 3, day: 14 });
  await h.api.flushSmartBirthdays();
  assert.equal(h.sends.length, 0, '手填优先，不额外请求');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-03-14']);

  // 「不告诉角色」（anniversaries 关闭）不算关闭读取：另开一张无手填的卡仍会自动读
  const h2 = await host('cal-tell');
  h2.api.updateSettings({ smartEnabled: true, cardBirthday: true, personaBirthday: false, calendarEnabled: true, anniversaries: { enabled: false, mode: 'notice', includeBirthdays: false } });
  h2.setSend(async () => foundReply(8, 9, '生日：8月9日'));
  let s2 = h2.go(h2.mk('ct-1', { card: { description: '林海。生日：8月9日。' }, character: '林海' }));
  await h2.api.flushSmartBirthdays();
  s2 = h2.api.getState();
  assert.equal(h2.sends.length, 1, '不告诉角色仍照常读取');
  assert.equal(s2.birthdayReads.card, 'found');
  assert.deepEqual(s2.birthdayReads.cardAutoMonthDay, { month: 8, day: 9 });
});

// ---------- 2. 世界书错人：主角名林溪、描述空，配角小青的条目不得记成林溪生日 ----------

test('世界书错人：配角条目（comment/keys 或 name 字段）不被本地读取为主角生日', async () => {
  const h = await host('scope-side');
  h.api.updateSettings({ smartEnabled: false, cardBirthday: true, calendarEnabled: true });
  for (const [id, content] of [
    ['sc-1', '姓名：小青\n生日：2月16日'],
    ['sc-2', 'name: 小青\nbirthday: 2月16日'],
  ]) {
    const card = { description: '', personality: '', data: { description: '', character_book: { entries: [
      { comment: '配角小青', keys: ['小青'], content, constant: true },
    ] } } };
    const s = h.go(h.mk(id, { card, character: '林溪' }));
    assert.equal(s.birthdayReads.card, 'none', `${content} 不应记成林溪生日`);
    assert.deepEqual(cardEvents(s), []);
  }
  assert.equal(h.sends.length, 0, '本地模式零请求');
});

test('世界书错人：多个对象时只读本人条目，字段顺序互换仍正确', async () => {
  const h = await host('scope-multi');
  h.api.updateSettings({ smartEnabled: false, cardBirthday: true, calendarEnabled: true });
  // 本人条目在前、配角条目在后；再换一次字段顺序（生日行在前）
  for (const [id, ownContent, sideContent, want] of [
    ['sm-1', '姓名：林溪\n生日：1月1日', '姓名：小青\n生日：2月16日', { month: 1, day: 1 }],
    ['sm-2', '生日：1月1日\n姓名：林溪', '生日：2月16日\n姓名：小青', { month: 1, day: 1 }],
  ]) {
    const card = { description: '', personality: '', data: { description: '', character_book: { entries: [
      { comment: '主角林溪', keys: ['林溪'], content: ownContent, constant: true },
      { comment: '配角小青', keys: ['小青'], content: sideContent, constant: true },
    ] } } };
    const s = h.go(h.mk(id, { card, character: '林溪' }));
    assert.equal(s.birthdayReads.card, 'found', id);
    assert.deepEqual(s.birthdayReads.cardAutoMonthDay, want, id);
    assert.deepEqual(cardEvents(s).map(e => e.date), [`2031-0${want.month}-0${want.day}`]);
  }
});

test('世界书错人：禁用条目不发不读；旧格式仍照旧；世界书空描述本人正例保留', async () => {
  const h = await host('scope-disabled');
  h.api.updateSettings({ smartEnabled: false, cardBirthday: true, calendarEnabled: true });

  // 禁用本人条目 + 启用配角条目 -> 都不该产出
  const disabledCard = { description: '', personality: '', data: { description: '', character_book: { entries: [
    { comment: '主角林溪', keys: ['林溪'], content: '姓名：林溪\n生日：2月2日', disable: true },
    { comment: '配角小青', keys: ['小青'], content: '姓名：小青\n生日：2月16日', constant: true },
  ] } } };
  let s = h.go(h.mk('sd-1', { card: disabledCard, character: '林溪' }));
  assert.equal(s.birthdayReads.card, 'none');
  assert.deepEqual(cardEvents(s), []);

  // 旧格式：描述里直接写生日照旧可读
  s = h.go(h.mk('sd-2', { card: { description: '生日：3月14日', personality: '' }, character: '林溪' }));
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 3, day: 14 });

  // 虚构世界书条目，保留英文键、中文月日和括号注记，验证空描述时的本人归属。
  s = h.go(h.mk('sd-3', { card: { description: '', personality: '', data: { description: '', character_book: { entries: [
    { content: 'name: 夏帆\nbirthday: 9月24日（档案登记日期）', constant: true },
  ] } } }, character: '夏帆' }));
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 9, day: 24 });
});

test('世界书错人：配角与本人混在同一条目里不偷配角日期', async () => {
  const h = await host('scope-mixed');
  h.api.updateSettings({ smartEnabled: false, cardBirthday: true, calendarEnabled: true });
  const card = { description: '', personality: '', data: { description: '', character_book: { entries: [
    { comment: '主角林溪', keys: ['林溪'], content: '姓名：林溪\n生日：1月1日\n好友：小青\n生日：2月16日', constant: true },
  ] } } };
  const s = h.go(h.mk('sx-1', { card, character: '林溪' }));
  const auto = s.birthdayReads.cardAutoMonthDay;
  assert.ok(!(auto && auto.month === 2 && auto.day === 16), '不得把配角 2/16 当主角生日');
  assert.ok(!cardEvents(s).some(e => String(e.date).endsWith('-02-16')), '不产出配角日期事件');
  // 冲突时宁可不猜
  assert.equal(s.birthdayReads.card, 'none');
});

// ---------- 3. 智能模式：世界书片段标注归属、裁剪无关剧情、禁用不发 ----------

test('智能模式：世界书片段带条目归属标签，模型据此区分；禁用条目不发送', async () => {
  const h = await host('smart-attr');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true, calendarEnabled: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return noneReply(); });
  const card = { description: '', personality: '', data: { description: '', character_book: { entries: [
    { comment: '主角林溪', keys: ['林溪'], content: '姓名：林溪\n生日：1月1日', constant: true },
    { comment: '配角小青', keys: ['小青'], content: '姓名：小青\n生日：2月16日', constant: true },
    { comment: '停用旧稿', keys: ['林溪'], content: '姓名：林溪\n生日：9月9日', disable: true },
  ] } } };
  let s = h.go(h.mk('sa-1', { card, character: '林溪' }));
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.match(promptSeen, /【词条：主角林溪】/);
  assert.match(promptSeen, /【词条：配角小青】/);
  assert.match(promptSeen, /生日：1月1日/);
  assert.match(promptSeen, /生日：2月16日/);
  assert.doesNotMatch(promptSeen, /9月9日/, '禁用条目不发送');
  assert.equal(s.birthdayReads.card, 'none', '模型返回 none 时不本地补，也不产出事件');
  assert.deepEqual(cardEvents(s), []);
});

test('智能模式：长隐藏剧情只截生日证据附近，保留主语/字段名与生日原文', async () => {
  const h = await host('smart-clip');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true, calendarEnabled: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return foundReply(7, 7, '生日：7月7日'); });
  const content = '无关剧情起点ZZZ' + '隐'.repeat(3000) + '\n姓名：林溪\n生日：7月7日\n' + '尾'.repeat(3000);
  const card = { description: '', personality: '', data: { description: '', character_book: { entries: [
    { comment: '主角林溪', keys: ['林溪'], content, constant: true },
  ] } } };
  let s = h.go(h.mk('sk-1', { card, character: '林溪' }));
  await h.api.flushSmartBirthdays();
  s = h.api.getState();
  assert.match(promptSeen, /【词条：主角林溪】/, '保留归属标签');
  assert.match(promptSeen, /姓名：林溪/, '保留主语/字段名');
  assert.match(promptSeen, /生日：7月7日/, '保留生日证据原文');
  assert.doesNotMatch(promptSeen, /无关剧情起点ZZZ/, '不连无关隐藏剧情大段');
  const bodyPart = promptSeen.slice(promptSeen.indexOf('资料：\n') + 4);
  assert.ok(bodyPart.length <= 12000, '资料总长不超过预算，实际=' + bodyPart.length);
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(cardEvents(s).map(e => e.date), ['2031-07-07']);
});
