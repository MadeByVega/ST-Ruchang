import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize } from '../smart.js';

// 离线宿主 mock：ChatCompletionService.sendRequest 返回预先构造的模型 JSON 字符串，
// generateRaw 直接抛错，全程不联网。与 tests/smart-event-date-context.test.mjs 保持一致。
function mockHost(modelResponder) {
  const sends = [];
  const context = {
    mainApi: 'openai',
    chatCompletionSettings: { chat_completion_source: 'deepseek', reverse_proxy: '' },
    getChatCompletionModel: () => 'deepseek-flash',
    ChatCompletionService: {
      sendRequest: async (body, stream, signal) => {
        sends.push({ body, stream, signal });
        return modelResponder(body.messages[0].content, body);
      },
    },
    generateRaw: async () => { throw new Error('generateRaw forbidden'); },
    eventTypes: { GENERATION_STOPPED: 'generation_stopped' },
    eventSource: { on() {}, removeListener() {}, emit() {} },
  };
  const openai = {
    createGenerationParameters: (s, m, t, ms) => ({ chat_completion_source: 'deepseek', model: m || 'deepseek-flash', messages: ms }),
  };
  return { context, openai, sends };
}

const baseSettings = { enabled: true, smartEnabled: true, smartAutoEnabled: true, weatherEnabled: true, weatherAuto: true, calendarEnabled: true, intimacyRecord: true };
const none = { kind: 'none', value: null, advanced: false, amount: null, unit: null };
const reply = (extra = {}) => JSON.stringify({
  storyDate: null, dateEvidence: none, storyTime: null, weatherRegions: [],
  events: [], intimacy: { happened: false, protection: 'unknown', dream: false, conceptionOpportunity: false },
  ...extra,
});
const scopeFor = (date, user = '青禾', character = '时舟') => ({ dateContext: { date, reliable: true, locked: false }, identity: { user, character } });

// P1：提示词必须含身份真名、生日标题用真名的指令、只收玩家/主角色，并在日期指令里排除生日/纪念日/节日自身日期。
test('P1 独占生日提示词含身份真名、生日标题归属与事件日期排除', async () => {
  const h = mockHost(() => reply());
  await recognize(h.context, baseSettings,
    [{ mes: '今天是什么日子？', is_user: true }, { mes: '他愣了一下才反应过来：今天是我生日？连自己都给忙忘了。', is_user: false }],
    null, h.openai, null, scopeFor('2031-04-27'));
  const prompt = h.sends[0].body.messages[0].content;
  assert.match(prompt, /青禾/, '提示词须含玩家真名');
  assert.match(prompt, /时舟/, '提示词须含主角色真名');
  assert.match(prompt, /生日事件的 title 必须写清过生日的人/, '生日标题须写明过生日的人');
  assert.match(prompt, /真实姓名/, '须要求用真实姓名');
  assert.match(prompt, /不要用「你\/我\/他\/她」等代词/, '禁止用代词代替姓名');
  assert.match(prompt, /生日只收录玩家或主角色/, '生日只收玩家或主角色');
  assert.match(prompt, /配角/, '配角生日不收录');
  assert.match(prompt, /生日、纪念日、节日等事件自身的日期/, '日期指令须排除事件自身日期');
  assert.match(prompt, /不能当作当前剧情日期、dateEvidence 或 storyDate 的依据/, '事件日期不作 dateEvidence/storyDate 依据');
});

// P2：角色真名生日，正文用失败 A 的「今天是我生日？」陈述性问号句，仍保留；storyDate 不冒进。
test('P2 角色真名生日在陈述性问号后保留且 storyDate 不冒进', async () => {
  const h = mockHost(() => reply({ events: [{ title: '时舟的生日', date: '2031-04-27', type: 'birthday', evidence: '今天是我生日' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '今天是什么日子？', is_user: true }, { mes: '他愣了一下才反应过来：今天是我生日？连自己都给忙忘了。', is_user: false }],
    null, h.openai, null, scopeFor('2031-04-27'));
  assert.equal(r.events.length, 1, '陈述性问号后的角色生日不被漏记');
  assert.equal(r.events[0].type, 'birthday');
  assert.equal(r.events[0].date, '2031-04-27');
  assert.equal(r.storyDate, null, '生日月日不当作剧情日期推进');
});

// P3：玩家真名生日「青禾的生日」与代词「你的生日」均保留，date 等于当前剧情日，storyDate null。
test('P3 玩家真名生日与代词「你的生日」均保留且日期等于当前剧情日', async () => {
  const scope = scopeFor('2031-05-20');
  const messages = [{ mes: '今天怎么了？', is_user: true }, { mes: '他笑着把蛋糕端出来：今天是你生日，快许个愿。', is_user: false }];
  for (const title of ['青禾的生日', '你的生日']) {
    const h = mockHost(() => reply({ events: [{ title, date: '2031-05-20', type: 'birthday', evidence: '今天是你生日' }] }));
    const r = await recognize(h.context, baseSettings, messages, null, h.openai, null, scope);
    assert.equal(r.events.length, 1, `${title} 应保留`);
    assert.equal(r.events[0].date, '2031-05-20', `${title} 日期等于当前剧情日`);
    assert.equal(r.storyDate, null, `${title} storyDate 不冒进`);
  }
});

// N1：配角生日拒绝。
test('N1 配角生日被拒绝', async () => {
  const h = mockHost(() => reply({ events: [{ title: '小美的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是小美的生日' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '嗯。', is_user: true }, { mes: '今天是小美的生日，我们给她买了礼物。', is_user: false }],
    null, h.openai, null, scopeFor('2031-05-20'));
  assert.equal(r.events.length, 0, '配角小美的生日不收录');
});

// N2：真正询问且未确认的「今天是你生日吗？」即使模型误报仍拒绝。
test('N2 真正询问未确认的生日仍拒绝', async () => {
  const h = mockHost(() => reply({ events: [{ title: '青禾的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是你生日' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '嗯。', is_user: true }, { mes: '他歪头问你：今天是你生日吗？', is_user: false }],
    null, h.openai, null, scopeFor('2031-05-20'));
  assert.equal(r.events.length, 0, '真正的疑问句不算生日事件');
});

// N3：引文本身含否定「今天不是我的生日」仍拒绝（堵住 evidence 内部否定的洞）。
test('N3 引文内部含否定的生日仍拒绝', async () => {
  const h = mockHost(() => reply({ events: [{ title: '时舟的生日', date: '2031-05-20', type: 'birthday', evidence: '今天不是我的生日' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '嗯。', is_user: true }, { mes: '今天不是我的生日，别乱记。', is_user: false }],
    null, h.openai, null, scopeFor('2031-05-20'));
  assert.equal(r.events.length, 0, '引文自身含否定不得被当作生日');
});

// N4：未来计划「明天才是我生日」仍拒绝。
test('N4 未来计划的生日仍拒绝', async () => {
  const h = mockHost(() => reply({ events: [{ title: '时舟的生日', date: '2031-05-21', type: 'birthday', evidence: '明天才是我生日' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '嗯。', is_user: true }, { mes: '明天才是我生日，今晚先不庆祝。', is_user: false }],
    null, h.openai, null, scopeFor('2031-05-20'));
  assert.equal(r.events.length, 0, '明天才过生日属未发生计划');
});

// N5：给定 identity 时裸代词标题「他的生日」不误放给角色（可能指第三方的男性）。
test('N5 裸代词「他的生日」在无真名时不被放行', async () => {
  const h = mockHost(() => reply({ events: [{ title: '他的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是他生日' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '嗯。', is_user: true }, { mes: '今天是他生日，我们悄悄买了蛋糕。', is_user: false }],
    null, h.openai, null, scopeFor('2031-05-20'));
  assert.equal(r.events.length, 0, '裸代词「他」的生日归属不明，保持拒绝');
});

// 假引文拒绝（沿用现有断言）。
test('假引文生日仍拒绝', async () => {
  const h = mockHost(() => reply({ events: [{ title: '时舟的生日', date: '2031-05-20', type: 'birthday', evidence: '今天阳光明媚万里无云' }] }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '嗯。', is_user: true }, { mes: '他笑了笑：今天是我生日。', is_user: false }],
    null, h.openai, null, scopeFor('2031-05-20'));
  assert.equal(r.events.length, 0, '引文不在原文的假生日被拒绝');
});

test('P4 真实模型误伤反例：「你还记得今天是我的生日」不被「记得」词表当成回忆毙掉', async () => {
  const scope = { dateContext: { date: '2031-08-12', reliable: true, locked: false }, identity: { user: '青禾', character: '叶清和' } };
  const h = mockHost(() => reply({
    storyDate: null,
    dateEvidence: { kind: 'none', value: null, advanced: false, amount: null, unit: null },
    events: [{ title: '叶清和的生日', date: '2031-08-12', type: 'birthday', evidence: '今天是我的生日' }],
  }));
  const r = await recognize(h.context, baseSettings,
    [{ mes: '给你准备了礼物，快拆开看看。', is_user: true }, { mes: '他接过礼盒愣了几秒，耳尖微红：原来你还记得今天是我的生日，八月十二号这一天，有你在就够了。', is_user: false }],
    null, h.openai, null, scope);
  assert.equal(r.events.length, 1, '「你还记得今天是生日」里的记得不是回忆往事，不得词表否决');
  assert.equal(r.events[0].title, '叶清和的生日');
  assert.equal(r.storyDate, null, '生日月日不把 storyDate 从基准日拽走');
});

test('同一条生日事实换长短引文不改变结果，片段不能偷换主角', async () => {
  const scope = scopeFor('2031-05-20', '阿夏', '林溪');
  for (const [text, quotes, count] of [
    ['今天是我的生日吗？', ['今天是我的生日吗', '今天是我的生日'], 0],
    ['今天不是我的生日。', ['生日', '我的生日', '今天不是我的生日'], 0],
    ['明天才是我的生日。', ['我的生日', '明天才是我的生日'], 0],
    ['今天是小青的生日。', ['今天是小青的生日'], 0],
    ['灯亮了。', ['灯亮了'], 0],
    ['你还记得今天是我的生日。', ['今天是我的生日'], 1],
    ['今天是我的生日，开心吗？', ['今天是我的生日'], 1],
    ['原来今天是我生日？我都忙忘了。', ['今天是我生日', '今天是我生日？'], 1],
  ]) {
    for (const evidence of quotes) {
      const h = mockHost(() => reply({ events: [{ title: '林溪的生日', date: '2031-05-20', type: 'birthday', evidence }] }));
      const r = await recognize(h.context, baseSettings, [{ mes: '嗯。', is_user: true }, { mes: text, is_user: false }], null, h.openai, null, scope);
      assert.equal(r.events.length, count, text + ' / ' + evidence);
      assert.equal(r.storyDate, null);
    }
  }
});
