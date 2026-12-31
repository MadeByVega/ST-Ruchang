import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cardBirthday} from '../card-birthday.js';

const md = (m, d) => ({month: m, day: d});

test('明确指向本人生日的更多写法：出生/出生年月、换行值、全角、JSON/YAML 引号、表格与多字段排版', () => {
  for (const [text, want] of [
    ['出生：1991.10.11', md(10, 11)],
    ['出生年月：1991.10.11', md(10, 11)],
    ['出生年月日：1991-10-11', md(10, 11)],
    ['生日：\n1991.10.11', md(10, 11)],
    ['生日：\n\n1991.10.11', md(10, 11)],
    ['生日：１９９１．１０．１１', md(10, 11)],
    ['"生日": "1991.10.11"', md(10, 11)],
    ['{"birthday": "1991-10-11"}', md(10, 11)],
    ["birthday: '1991-10-11'", md(10, 11)],
    ['| 生日 | 1991.10.11 |', md(10, 11)],
    ['| 甲 | 生日 | 1991.10.11 |', md(10, 11)],
    ['| 姓名 | 生日 |\n| 甲 | 1991.10.11 |', md(10, 11)],
    ['生日 | 1991.10.11', md(10, 11)],
    ['- **生日**: 1991.10.11', md(10, 11)],
    ['姓名：甲\n出生年月：1991.10.11\n身高：165', md(10, 11)],
  ]) assert.deepEqual(cardBirthday([text], '甲', 'user'), want, text);
});

test('扩展写法仍守归属、冲突、无效日期与他人/示例/无关裸日期：只取月日', () => {
  for (const text of [
    '妹妹出生：1991.10.11', '{{char}}的生日：1991.10.11', '出生地：北京',
    '出生：1991.10.11\n生日：5月1日', '出生：２月３０日', '出生：1991年', '出生：农历十月十一',
    '【示例】\n出生：1991.10.11', '今天是1991.10.11。', '她在1991.10.11出生。',
    '出生：\n妹妹 1991.10.11',
    // 63AS 三个明确误报反例：旁人分段、分栏第一格归属、相邻值“示例”
    '【妹妹出生信息】\n生日：1991.10.11',
    '| 妹妹 | 生日 | 1991.10.11 |',
    '| 生日 | 示例 1991.10.11 |',
  ]) assert.equal(cardBirthday([text], '甲', 'user'), null, text);
  // 闰日只保留月日，年份不外泄
  assert.deepEqual(cardBirthday(['出生：1992.02.29'], '甲', 'char'), md(2, 29));
  // 读角色卡时玩家那行不算
  assert.equal(cardBirthday(['{{user}}的出生：1991.10.11'], '乙', 'char'), null);
  assert.deepEqual(cardBirthday(['出生年月：1991.10.11'], '乙', 'char'), md(10, 11));
});

const PERSONA = "data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22";
test('真实调用层：卡与人设描述里的新写法都派生出生日，不外发、不带年份', async () => {
  const handlers = {}, shared = {}, power = {persona_description: '样甲。\n生日：\n1991.10.11'};
  const mk = (id, date) => ({chatId: id, characterId: 0, groupId: null, characters: [{name: '乙', avatar: `${id}.png`, description: '出生年月：1991.10.11'}], name1: '甲', name2: '乙',
    chat: [{mes: `${date}。`, is_user: false, send_date: `${id}-0`}], chatMetadata: {}, extensionSettings: shared, powerUserSettings: power,
    mainApi: 'openai', generateRaw: async () => { throw new Error('no model call expected'); },
    eventTypes: {CHAT_CHANGED: 'chat'}, eventSource: {on: (k, fn) => handlers[k] = fn}, saveSettingsDebounced() {}, saveMetadataDebounced() {}, setExtensionPrompt() {}, extensionPrompts: {}});
  const ctx = {active: mk('none', '2026-01-01')}; ctx.active.chatId = undefined; ctx.active.chat = [];
  globalThis.SillyTavern = {getContext: () => ctx.active};
  globalThis.document = {readyState: 'complete', addEventListener() {}, removeEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }};
  globalThis.location = {reload() {}}; globalThis.localStorage = {getItem() { return null; }, setItem() {}, removeItem() {}};
  let source = await readFile(new URL('../index.js', import.meta.url), 'utf8');
  source = source.replace("'/scripts/personas.js'", `'${PERSONA}'`)
    .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
    .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
    .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
    .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
    .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
    .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__bdayFmt150Api%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
  source = source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g, (m, name, v) => `'${new URL('../' + name + '?v=' + v, import.meta.url).href}'`) + `\n// ${Math.random()}`;
  await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const api = globalThis.__bdayFmt150Api;
  ctx.active = mk('a', '2026-03-10'); handlers.chat?.();
  api.updateSettings({injectEnabled: true});
  const s = api.getState();
  assert.deepEqual(s.events.filter(e => e.type === 'birthday').map(e => [e.title, e.date, e.source]).sort(), [['乙生日', '2026-10-11', 'card'], ['甲生日', '2026-10-11', 'persona']]);
  assert.deepEqual(s.birthdayReads, {card: 'found', persona: 'found', cardManual: null, personaManual: null, cardAutoMonthDay: {month: 10, day: 11}, personaAutoMonthDay: {month: 10, day: 11}});
  assert.doesNotMatch(s.preview, /甲生日|乙生日/);
  assert.doesNotMatch(JSON.stringify(s), /1991/);
});
