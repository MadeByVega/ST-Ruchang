import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize } from '../smart.js';

// 非预识别路径下，宿主传入可靠 dateContext.date 时，模型应能在提示词里拿到该当前日期用于对齐「今天生日/纪念日」事件的 date，
// 但不得把它当作 storyDate 或推进证据。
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
const msgs = [
  { mes: '今天怎么想起给我买蛋糕了。', is_user: true },
  { mes: '今天是你二十八岁的生日。他端出亲手做的蛋糕，笑着说生日快乐，和你一起切下第一块。', is_user: false },
];

test('非 prepassMode 且 dateContext 可靠：提示词注入当前日期供事件对齐，storyDate 不冒进且生日事件保留', async () => {
  const h = mockHost(prompt => {
    const hasAnchor = prompt.includes('2031-05-20') && prompt.includes('events 的 date 用它填写');
    return JSON.stringify({
      storyDate: null,
      dateEvidence: { kind: 'none', value: null, advanced: false, amount: null, unit: null },
      storyTime: null,
      weatherRegions: [],
      events: hasAnchor ? [{ title: '青禾的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是你二十八岁的生日' }] : [],
      intimacy: { happened: false, protection: 'unknown', dream: false, conceptionOpportunity: false },
    });
  });
  const r = await recognize(h.context, baseSettings, msgs, null, h.openai, null, { dateContext: { date: '2031-05-20', reliable: true, locked: false } });
  assert.equal(h.sends.length, 1);
  const prompt = h.sends[0].body.messages[0].content;
  assert.ok(prompt.includes('2031-05-20'), '可靠当前日期必须出现在提示词文本中');
  assert.ok(prompt.includes('不是日期推进证据'), '锚点句明确不作为推进证据');
  assert.equal(r.storyDate, null, '模型未报日期推进时 storyDate 仍为 null，不因给了事件参照日而冒进');
  assert.equal(r.events.length, 1, '今天生日的里程碑事件不被漏掉');
  assert.equal(r.events[0].type, 'birthday');
  assert.equal(r.events[0].date, '2031-05-20');
  assert.equal(r.events.some(e => /蛋糕/.test(e.title) && e.type === 'other'), false);
});

test('非智能自动（smartAutoEnabled=false，非独占）可靠 dateContext 同样给事件当前日期', async () => {
  const h = mockHost(prompt => {
    const hasAnchor = prompt.includes('2031-05-20');
    return JSON.stringify({
      storyDate: null, dateEvidence: { kind: 'none', value: null },
      events: hasAnchor ? [{ title: '初遇纪念日', date: '2031-05-20', type: 'anniversary', evidence: '今天是我们认识三周年' }] : [],
    });
  });
  const r = await recognize(h.context, { ...baseSettings, smartAutoEnabled: false }, [{ mes: '今天是我们认识三周年纪念日。', is_user: false }], null, h.openai, null, { dateContext: { date: '2031-05-20', reliable: true, locked: false } });
  assert.ok(h.sends[0].body.messages[0].content.includes('2031-05-20'));
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].type, 'anniversary');
  assert.equal(r.events[0].date, '2031-05-20');
});

test('独占模式生日不再被本地正则日期卡死，但假引文/否定句生日仍被核验拒绝', async () => {
  const good = mockHost(() => JSON.stringify({
    storyDate: null, dateEvidence: { kind: 'none', value: null },
    events: [{ title: '小满的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是你二十八岁的生日' }],
  }));
  const r1 = await recognize(good.context, baseSettings, msgs, null, good.openai, null, { dateContext: { date: '2031-05-20', reliable: true, locked: false } });
  assert.equal(r1.events.length, 1, '只写「今天是你生日」未写数字日期的真实生日在独占模式被保留');
  assert.equal(r1.events[0].date, '2031-05-20');

  // 模型编造与正文不符的引文
  const fakeQuote = mockHost(() => JSON.stringify({
    storyDate: null, dateEvidence: { kind: 'none', value: null },
    events: [{ title: '小满的生日', date: '2031-05-20', type: 'birthday', evidence: '今天阳光明媚万里无云' }],
  }));
  const r2 = await recognize(fakeQuote.context, baseSettings, msgs, null, fakeQuote.openai, null, { dateContext: { date: '2031-05-20', reliable: true, locked: false } });
  assert.equal(r2.events.length, 0, '引文不在原文里的假生日仍被拒绝');

  // 模型把否定句硬标成生日，引文子句前有明确否定
  const neg = mockHost(() => JSON.stringify({
    storyDate: null, dateEvidence: { kind: 'none', value: null },
    events: [{ title: '小满的生日', date: '2031-05-20', type: 'birthday', evidence: '他的生日' }],
  }));
  const r3 = await recognize(neg.context, baseSettings, [{ mes: '继续。', is_user: true }, { mes: '今天不是他的生日，蛋糕是给邻居买的。', is_user: false }], null, neg.openai, null, { dateContext: { date: '2031-05-20', reliable: true, locked: false } });
  assert.equal(r3.events.length, 0, '否定语境下的伪生日仍被拒绝');
});

test('prepassMode 已给确认日期时不重复插入事件日期锚点句', async () => {
  const h = mockHost(() => JSON.stringify({ storyDate: null, dateEvidence: { kind: 'none', value: null, advanced: false }, storyTime: null, weatherRegions: [], events: [] }));
  await recognize(h.context, baseSettings, msgs, null, h.openai, null, {
    dateContext: { date: '2031-05-20', reliable: true, locked: false },
    prepass: { result: { storyDate: '2031-05-20', weatherRegions: [] }, baseContext: { date: '2031-05-19', reliable: true } },
  });
  const prompt = h.sends[0].body.messages[0].content;
  assert.ok(prompt.includes('玩家消息后主时间线为 2031-05-20'), 'prepassMode 原有确认日期文本仍在');
  assert.equal(prompt.includes('不是日期推进证据'), false, 'prepassMode 不重复插入补充句');
});

test('dateContext 不可靠或缺日期、或关闭纪念日时，不注入猜测日期', async () => {
  for (const scope of [
    { dateContext: { date: null, reliable: false, locked: false } },
    { dateContext: { date: '2031-05-20', reliable: false, locked: false } },
    { dateContext: { date: '2031-05-20', reliable: true, locked: false }, disableEvents: true },
  ]) {
    const h = mockHost(() => JSON.stringify({ storyDate: null, dateEvidence: { kind: 'none', value: null }, events: [] }));
    const settings = scope.disableEvents ? { ...baseSettings, calendarEnabled: false } : baseSettings;
    const ws = scope.disableEvents ? { dateContext: scope.dateContext } : scope;
    await recognize(h.context, settings, msgs, null, h.openai, null, ws);
    assert.equal(h.sends[0].body.messages[0].content.includes('不是日期推进证据'), false, JSON.stringify(scope));
  }
});


test('反方评审回归：独占生日身份核验保留玩家与角色、拒绝配角小美，支持「你」指代玩家', async () => {
  const scope = { dateContext: { date: '2031-05-20', reliable: true, locked: false }, identity: { user: '青禾', character: '林深' } };
  // 配角生日不混入
  const npc = mockHost(() => JSON.stringify({
    storyDate: null, dateEvidence: { kind: 'none', value: null },
    events: [{ title: '小美的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是小美的生日' }],
  }));
  const r1 = await recognize(npc.context, baseSettings, [{ mes: '嗯。', is_user: true }, { mes: '今天是小美的生日，我们给她买了礼物。', is_user: false }], null, npc.openai, null, scope);
  assert.equal(r1.events.length, 0, '非玩家也非主角色的小美生日不混入主角日历');

  // 「你的生日」指玩家青禾
  const yours = mockHost(() => JSON.stringify({
    storyDate: null, dateEvidence: { kind: 'none', value: null },
    events: [{ title: '你的生日', date: '2031-05-20', type: 'birthday', evidence: '今天是你二十八岁的生日' }],
  }));
  const r2 = await recognize(yours.context, baseSettings, msgs, null, yours.openai, null, scope);
  assert.equal(r2.events.length, 1);
  assert.equal(r2.events[0].date, '2031-05-20');

  // 角色本人林深过生日
  const his = mockHost(() => JSON.stringify({
    storyDate: null, dateEvidence: { kind: 'none', value: null },
    events: [{ title: '林深的生日', date: '2031-05-20', type: 'birthday', evidence: '今天轮到我过生日了' }],
  }));
  const r3 = await recognize(his.context, baseSettings, [{ mes: '今天想怎么庆祝？', is_user: true }, { mes: '今天轮到我过生日了，你陪我就好。', is_user: false }], null, his.openai, null, scope);
  assert.equal(r3.events.length, 1, '角色本人明确说「轮到我过生日」标题归到林深时保留');
});
