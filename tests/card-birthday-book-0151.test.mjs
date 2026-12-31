import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const PERSONA = "data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
const OPENAI_MOCK = "data:text/javascript," + encodeURIComponent('export function createGenerationParameters(s,r,t,m){return{chat_completion_source:s.chat_completion_source||"deepseek",model:r||"deepseek-flash",messages:m,stream:true,max_tokens:7};}export function getChatCompletionModel(){return "deepseek-flash";}');
const url = s => 'data:text/javascript,' + encodeURIComponent(s);

async function host(tag) {
  const handlers = {}, shared = {}, power = { persona_description: '' };
  let sendHandler = async () => JSON.stringify({ month: null, day: null, evidence: '' });
  const sends = [];
  const mk = (id, { date = '2031-03-10', player = '青禾', character = '夏帆', avatar = id + '.png', card = {} } = {}) => ({
    chatId: id, characterId: 0, groupId: null, characters: [{ name: character, avatar, ...card }], name1: player, name2: character,
    chat: [{ mes: `${date}。<bbs_end>${date.replace(/-/g, '/')} 08:00</bbs_end>`, is_user: false, send_date: id + '-0' }],
    chatMetadata: {}, extensionSettings: shared, powerUserSettings: power,
    mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'deepseek', reverse_proxy: '' },
    getChatCompletionModel: () => 'deepseek-flash',
    ChatCompletionService: { sendRequest: async (body, stream, signal) => { sends.push({ body, stream, signal }); return sendHandler(body.messages?.[0]?.content || '', body, stream, signal); } },
    generateRaw: async () => { throw new Error('generateRaw forbidden'); },
    eventTypes: { CHAT_CHANGED: 'chat', MESSAGE_SENT: 'sent', MESSAGE_RECEIVED: 'received', MESSAGE_DELETED: 'deleted', MESSAGE_EDITED: 'edited', PERSONA_CHANGED: 'persona', GENERATION_STOPPED: 'stopped' },
    eventSource: { on: (k, fn) => { handlers[k] = fn; } },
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
    .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bdayBookApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'")
    .replace(/'\.\/update-check\.js\?v=[^']+'/, `'${url('export function createUpdateChecker(){return {check(){},invalidate(){},getStatus(){return null}}}')}'`)
    .replace(/'\.\/memory-source\.js\?v=[^']+'/, `'${url('export function readMemoryScene(c){return null}')}'`);
  source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (m, name, v) => `'${new URL('../' + name + '?v=' + v, import.meta.url).href}'`) + `\n// ${tag}-${Math.random()}`;
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const api = globalThis.__bdayBookApi;
  const go = chat => { ctx.active = chat; handlers.chat?.(); return api.getState(); };
  return { api, mk, go, shared, sends, setSend: fn => { sendHandler = fn; } };
}
const bdayPrompts = h => h.sends.filter(s => String(s.body.messages?.[0]?.content || '').startsWith('只找'));
const cardEvents = s => s.events.filter(e => e.source === 'card' && e.type === 'birthday');

test('智能模式：空描述卡从启用的生日世界书条目取资料发给模型，停用/无生日词条目不发送', async () => {
  const h = await host('smart-book-supply');
  h.api.updateSettings({ smartEnabled: true, smartAutoEnabled: false, cardBirthday: true });
  const prompts = [];
  h.setSend(async prompt => { prompts.push(prompt); return JSON.stringify({ month: 9, day: 24, evidence: 'birthday: 9月24日' }); });
  const card = {
    description: '', personality: '',
    data: { description: '', personality: '', character_book: { entries: [
      { content: '世界地理设定三千字无关内容。', constant: true },
      { content: '停用的旧生日 birthday: 1月1日', disable: true, constant: true },
      { content: '禁用标记的生日 birthday: 2月2日', enabled: false, constant: true },
      { content: 'name: 夏帆\nbirthday: 9月24日（档案登记日期）\ngender: 男性', constant: true },
      { content: '重复生日 birthday: 9月24日（档案登记日期）', constant: true },
    ] } },
  };
  h.go(h.mk('book-1', { card }));
  await h.api.flushSmartBirthdays();
  const s = h.api.getState();
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 9, day: 24 });
  assert.equal(prompts.length, 1);
  assert.match(prompts[0], /birthday: 9月24日（档案登记日期）/);
  assert.doesNotMatch(prompts[0], /世界地理设定三千字/);
  assert.doesNotMatch(prompts[0], /1月1日|2月2日/);
  assert.equal(cardEvents(s).length, 1);
  assert.ok(cardEvents(s)[0].date.endsWith('-09-24'));
});

test('智能模式：模型明确 none 时不拿世界书或本地正则补，改世界书内容后哈希变化触发一次新读取', async () => {
  const h = await host('smart-book-none-cache');
  h.api.updateSettings({ smartEnabled: true, smartAutoEnabled: false, cardBirthday: true });
  let mode = 'none';
  h.setSend(async prompt => mode === 'none'
    ? JSON.stringify({ month: null, day: null, evidence: '' })
    : JSON.stringify({ month: 8, day: 2, evidence: 'birthday: 8月2日' }));
  const entry = { content: 'name: 夏帆\nbirthday: 9月24日', constant: true };
  const card = { name: '夏帆', avatar: 'fixture-none.png', description: '', personality: '', data: { description: '', character_book: { entries: [entry] } } };
  h.go(h.mk('bn-1', { card }));
  await h.api.flushSmartBirthdays();
  assert.equal(h.api.getState().birthdayReads.card, 'none', '本地正则本可读9/24，但智能 none 不补');
  assert.equal(bdayPrompts(h).length, 1);

  // 换聊天缓存命中，0 新请求
  h.go(h.mk('bn-2', { card: { ...card, avatar: 'fixture-none.png' } }));
  await h.api.flushSmartBirthdays();
  assert.equal(bdayPrompts(h).length, 1);

  // 修改世界书生日内容 -> cacheKey 变化 -> 自动补一次读取并采用新结果
  mode = 'found';
  entry.content = 'name: 夏帆\nbirthday: 8月2日';
  h.go(h.mk('bn-3', { card: { ...card, avatar: 'fixture-none.png' } }));
  await h.api.flushSmartBirthdays();
  assert.equal(bdayPrompts(h).length, 2, '世界书生日文本改变后重读一次');
  assert.deepEqual(h.api.getState().birthdayReads.cardAutoMonthDay, { month: 8, day: 2 });
});

test('本地模式：主描述生日不被世界书配角生日搅成冲突；主描述无生日时世界书兜底；多日期冲突不猜', async () => {
  const h = await host('local-book-fallback');
  h.api.updateSettings({ smartEnabled: false, cardBirthday: true, calendarEnabled: true });

  // A：主描述有生日，世界书有配角生日 -> 仍用主描述
  const cardA = { description: '苏遥安 birthday: 2004.12.7', personality: '', data: { description: '苏遥安 birthday: 2004.12.7', character_book: { entries: [
    { content: '姓名: 宁初 出生日期: 2001年5月18日', constant: true },
    { content: '姓名: 闻远川 出生日期: 2005年8月23日', constant: true },
  ] } } };
  let s = h.go(h.mk('loc-a', { card: cardA, character: '苏遥安' }));
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 12, day: 7 });
  assert.ok(cardEvents(s)[0].date.endsWith('-12-07'));

  // B：主描述空，世界书只有本人 9月24日 -> 兜底读到 9/24，0 AI 请求
  const before = h.sends.length;
  const cardB = { description: '', personality: '', data: { description: '', character_book: { entries: [
    { content: '- 十二岁生日，夏芸寄来一枚书签。', constant: true },
    { content: 'name: 夏帆\nbirthday: 9月24日（档案登记日期）', constant: true },
  ] } } };
  s = h.go(h.mk('loc-b', { card: cardB, character: '夏帆' }));
  assert.equal(s.birthdayReads.card, 'found');
  assert.deepEqual(s.birthdayReads.cardAutoMonthDay, { month: 9, day: 24 });
  assert.equal(h.sends.length, before, '本地模式零请求');

  // C：世界书两个不同人的不同生日 -> 冲突不猜
  const cardC = { description: '', personality: '', data: { description: '', character_book: { entries: [
    { content: 'birthday: 9月24日\nbirthday: 9月1日', constant: true },
  ] } } };
  s = h.go(h.mk('loc-c', { card: cardC, character: '甲' }));
  assert.equal(s.birthdayReads.card, 'none');
  assert.deepEqual(cardEvents(s), []);
});

test('长世界书条目只截生日关键词附近的连续原文，模型引用可核验且总长受预算约束', async () => {
  const h = await host('long-book-window');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  const fillerBefore = '前情铺垫。'.repeat(1200);
  const fillerAfter = '后情铺垫。'.repeat(1200);
  const content = fillerBefore + '\nbirthday: 10月25日 备注\n' + fillerAfter;
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: 10, day: 25, evidence: 'birthday: 10月25日' }); });
  h.go(h.mk('long-1', { card: { description: '', data: { character_book: { entries: [{ content, constant: true }] } } } }));
  await h.api.flushSmartBirthdays();
  assert.equal(h.api.getState().birthdayReads.card, 'found');
  assert.ok(promptSeen.includes('birthday: 10月25日'), '截窗保留生日字段原文');
  assert.ok(promptSeen.length < 12000 + 800, '资料总长不超过预算上限');
});


test('反方评审回归：预算剩余 80–120 字时截窗仍完整包含生日关键词与日期', async () => {
  const h = await host('budget-window-contains-key');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: 9, day: 1, evidence: 'birthday: 9月1日' }); });
  const entries = [
    { content: '生日' + 'a'.repeat(1198), constant: true }, // 1200 -> budget 1800
    { content: '生日' + 'b'.repeat(1198), constant: true }, // 1200 -> budget 600
    { content: '生日' + 'c'.repeat(498), constant: true },  // 500  -> budget 100
    { content: 'x'.repeat(900) + 'birthday: 9月1日' + 'y'.repeat(900), constant: true }, // 关键词在 index 900，100 字预算窗口须包住它
  ];
  h.go(h.mk('bw-1', { card: { name: '夏帆', description: '', data: { character_book: { entries } } } }));
  await h.api.flushSmartBirthdays();
  assert.ok(promptSeen.includes('birthday: 9月1日'), '100 字剩余预算下片段仍包含完整生日字段');
  assert.equal(h.api.getState().birthdayReads.card, 'found');
});

test('反方评审回归：剩余预算小于 80 字直接停止截取，不产出切掉关键词的残片', async () => {
  const h = await host('budget-min-stop');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: null, day: null, evidence: '' }); });
  const entries = [
    { content: '生日' + 'a'.repeat(1198) },
    { content: '生日' + 'b'.repeat(1198) },
    { content: '生辰' + 'c'.repeat(538) }, // 累计 2938 -> 剩 62 字 < 80；四条均不含角色名与具体月日，排序同分保持原顺序
    { content: '独有标记XYZ:' + 'z'.repeat(900) + '生辰说明' },
  ];
  h.go(h.mk('bmin-1', { card: { name: '夏帆', description: '', data: { character_book: { entries } } } }));
  await h.api.flushSmartBirthdays();
  assert.doesNotMatch(promptSeen, /独有标记XYZ/);
  assert.doesNotMatch(promptSeen, /生辰说明/);
});

test('反方评审回归：相关度排序让本人含月日条目不被前面通用生日习俗挤掉名额', async () => {
  const h = await host('book-priority-sort');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: 6, day: 12, evidence: 'birthday: 6月12日' }); });
  const entries = [];
  for (let i = 0; i < 6; i++) entries.push({ content: '生日习俗第' + i + '篇：逢年过节大家喜欢热闹庆祝，仪式感很重要。' + 'f'.repeat(800), constant: true });
  entries.push({ content: 'name: 小舟\nbirthday: 6月12日\nage: 22', constant: true });
  h.go(h.mk('bp-1', { card: { name: '小舟', description: '', data: { character_book: { entries } } } }));
  await h.api.flushSmartBirthdays();
  assert.ok(promptSeen.includes('birthday: 6月12日'), '本人含月日条目排在通用习俗前面进入提示词');
});

test('反方评审回归：描述超过 12000 字时仍为世界书生日片段保留预算且总长不超 12000', async () => {
  const h = await host('long-main-book-kept');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: 5, day: 1, evidence: 'birthday: 5月1日' }); });
  h.go(h.mk('lm-1', { card: { name: '小舟', description: '长设定段落。'.repeat(3000), data: { character_book: { entries: [{ content: 'name: 小舟\nbirthday: 5月1日', constant: true }] } } } }));
  await h.api.flushSmartBirthdays();
  assert.ok(promptSeen.includes('birthday: 5月1日'), '超长描述没挤掉世界书生日片段');
  const bodyPart = promptSeen.slice(promptSeen.indexOf('资料：\n') + 4);
  assert.ok(bodyPart.length <= 12000, '送给模型的资料总长不超过 12000，实际=' + bodyPart.length);
});

test('反方评审回归：通用世界书生日习俗不挤掉主描述尾部的生日（主描述优先于通用条目，仍不超预算）', async () => {
  const h = await host('main-tail-bday');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: 9, day: 9, evidence: '生日：9月9日' }); });
  const generic = [];
  for (let i = 0; i < 6; i++) generic.push({ content: '生日习俗第' + i + '篇：逢年过节大家喜欢热闹庆祝，仪式感很重要。' + 'f'.repeat(900), constant: true });
  const desc = '长设定。'.repeat(2900) + '\n生日：9月9日'; // 11608 字，生日写在尾部
  h.go(h.mk('mt-1', { card: { name: '小舟', description: desc, data: { character_book: { entries: generic } } } }));
  await h.api.flushSmartBirthdays();
  assert.ok(promptSeen.includes('生日：9月9日'), '主描述尾部生日没被通用世界书条目挤掉');
  const bodyPart = promptSeen.slice(promptSeen.indexOf('资料：\n') + 4);
  assert.ok(bodyPart.length <= 12000, '资料总长仍不超过 12000，实际=' + bodyPart.length);
  assert.equal(h.api.getState().birthdayReads.card, 'found');
});

test('反方评审回归：data.character_book 为空对象时不短路顶层 character_book，且两边都读并去重', async () => {
  const h = await host('dual-book-paths');
  h.api.updateSettings({ smartEnabled: true, cardBirthday: true });
  let promptSeen = '';
  h.setSend(async prompt => { promptSeen = prompt; return JSON.stringify({ month: 4, day: 18, evidence: '生日：4月18日' }); });
  const entry = { content: 'name: 小舟\n生日：4月18日', constant: true };
  h.go(h.mk('db-1', { card: { name: '小舟', description: '', character_book: { entries: [entry] }, data: { character_book: {} } } }));
  await h.api.flushSmartBirthdays();
  assert.ok(promptSeen.includes('生日：4月18日'));
  assert.equal(promptSeen.split('生日：4月18日').length - 1, 1, '顶层与 data 里同一条内容去重只发一次');
});
