import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost, loadSuiteCards } from './card-suite-helper.mjs';
import { cycleSchemeSnapshot, applyCycleSchemeSnapshot } from '../cycle-schemes.js';

test('旧档 discoveryWait=true 字段保留不删，但不再阻断线索；可见的 discoveryDelayDays 仍生效', async () => {
  const h = await createHost('legacy-discovery-wait');
  const c = loadSuiteCards()[0].card;
  h.newChat('legacy-wait-chat', c, [{ mes: '占位。', is_user: false, send_date: 'm0' }]);
  h.api.updateSettings({ enabled: true, cycleEnabled: true, injectEnabled: true, smartEnabled: false, smartAutoEnabled: false, weatherEnabled: false, onboardingDone: true });
  h.api.setDateMode('manual');
  h.api.setStoryDate('2026-03-10');
  h.api.updateCycle({ enabled: true, anchorDate: '2026-03-01', length: 28, periodLength: 5, discovery: 'self', discoveryDelayDays: 10,
    pregnancy: { enabled: true, mode: 'fixed', probability: 1 } });
  await h.receiveChar('我们做了爱。');
  const actual = () => h.api.getPromptView('cycle', 'notice').actual;

  h.api.updateCycle({ discoveryWait: true });
  assert.equal(h.state.cycle.discoveryWait, true, '旧存档字段值保留不强行洗数据');

  h.api.setStoryDate('2026-03-19'); // elapsed = 9 < delay 10
  assert.doesNotMatch(actual(), /发现安排/, '即使 discoveryWait=true 残留，可见的最早察觉天数未满仍不给线索');

  h.api.updateCycle({ discoveryDelayDays: 0 });
  assert.match(actual(), /发现安排/, '天数满足后，隐藏的旧 discoveryWait=true 不再阻断发现安排');
  assert.doesNotMatch(actual(), /孕|宝宝|胎/, '给发现安排不等于直接告诉角色怀孕结论');
  assert.equal(h.rawCalls, 0);
});

test('方案快照仍兼容保存/恢复旧 discoveryWait 布尔字段（数据兼容不迁移丢失）', () => {
  const snap = cycleSchemeSnapshot({ discovery: 'self', discoveryDelayDays: 3, discoveryWait: true, pregnancy: {} });
  const target = { pregnancy: {} };
  applyCycleSchemeSnapshot(target, snap);
  assert.equal(target.discoveryWait, true);
  assert.equal(target.discoveryDelayDays, 3);
});
