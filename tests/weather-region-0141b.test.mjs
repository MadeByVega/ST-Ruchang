import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveWeatherEngine } from '../weather-context.js';

const opts = { enabled: true, weatherEnabled: true, weatherAuto: true, weatherRegion: true, weatherCondition: true, weatherTempEnabled: true, weatherTemperature: true, weatherIndoor: true };
const regionsOf = (mes, date = '2026-04-14') => {
  const e = deriveWeatherEngine({ messages: [{ mes: `${date}。${mes}`, is_user: false }], storyDate: date, names: { user: '小甲', character: '乙蓝' }, seed: 's', options: opts });
  return e.current.regions.map(r => r.region);
};

test('0.1.41-beta.2 地区只认像地名的：裁剪用语里的“X省”、节省、反省不当成省', () => {
  for (const t of ['她在纸样上收窄了肩省。', '她在纸样上收窄了肩省，窗外下着小雨。', '她在裙子上把袖省放了一指。', '他在会上反省。', '她在月底节省。'])
    assert.deepEqual(regionsOf(t), [''], t + ' (unknown region, shown as 当前场景)');
});

test('0.1.41-beta.2 架空和真实地区照常识别；同一天的天气在两次读取里稳定', () => {
  assert.deepEqual(regionsOf('我们抵达乙元省。'), ['乙元省']);
  assert.deepEqual(regionsOf('我们在示例市的家中。'), ['示例市'], 'only the region, not the room');
  assert.deepEqual(regionsOf('她在上海，窗外阴沉沉的。'), ['上海']);
  // 不再靠禁词：含“过、将、给”的地名和省级名称照常认
  assert.deepEqual(regionsOf('我们抵达将安城。'), ['将安城']);
  assert.deepEqual(regionsOf('马车来到给泉镇。'), ['给泉镇']);
  assert.deepEqual(regionsOf('他们回到过云县。'), ['过云县']);
  assert.deepEqual(regionsOf('她们来到内蒙古，草原上起了风。'), ['内蒙古']);
  assert.deepEqual(regionsOf('她在星月城，雨还没停。'), ['星月城']);
  // 只认表示所在位置的说法：“在门口的超市”“在纸样上……”都不是
  assert.deepEqual(regionsOf('他在门口的超市买了伞。'), ['']);
  const a = deriveWeatherEngine({ messages: [{ mes: '2026-04-14。她在纸样上收窄了肩省。', is_user: false }], storyDate: '2026-04-14', seed: 's', options: opts }).current.regions[0].weather;
  const b = deriveWeatherEngine({ messages: [{ mes: '2026-04-14。她在纸样上收窄了肩省。', is_user: false }], storyDate: '2026-04-14', seed: 's', options: opts }).current.regions[0].weather;
  assert.equal(a, b);
});


test('架空地区含“家”不误杀，住在、现居和居住于都能确认当前地区', () => {
  for (const text of ['我们住在万家星。', '目前现居万家星。', '她居住于万家星。', '地点：万家星'])
    assert.deepEqual(regionsOf(text), ['万家星'], text);
  assert.deepEqual(regionsOf('我们住在示例市的家中。'), ['示例市'], 'residence wording still separates the home');
});

test('0.1.41-beta.3 家中、卧室、被窝不是地区：结构化地点和状态栏里写成这样，地区按未知，室温照常', () => {
  for (const t of ['地点：卧室被窝', '位置｜卧室被窝', 'NOW｜4月14日 23:00｜家中｜小雨', '【4月14日 23:00】【小甲家·卧室】', '【小甲的家】4月14日 细雨', '地点：家中卧室·被窝'])
    assert.deepEqual(regionsOf(t), [''], t);
  const e = deriveWeatherEngine({ messages: [{ mes: '2026-04-14。地点：卧室被窝。室内 22℃。', is_user: false }], storyDate: '2026-04-14', seed: 's', options: opts });
  assert.equal(e.current.regions[0].indoorTemperature, 22, 'indoor reading kept');
  // 真正的地区照常：带后缀的、方括号里的
  assert.deepEqual(regionsOf('【2026年4月14日 23:00】【示例市·家中】\n雨夜。'), ['示例市']);
  assert.deepEqual(regionsOf('地点：天星城'), ['天星城']);
});

test('0.1.41-beta.3 共梦：两人各在自己家里睡着、梦里相见，两地分别保留，梦里的地方不算搬家；醒着真的移动照常更新', () => {
  assert.deepEqual(regionsOf('小甲在示例市的家中睡着了。乙蓝在北京的家里睡着了。梦里，两人在雪国城的海边相遇。'), ['示例市', '北京']);
  const run = msgs => deriveWeatherEngine({ messages: msgs.map((m, i) => ({ mes: m, is_user: i % 2 === 1 })), storyDate: '2026-04-14', seed: 's', options: opts }).current.regions.map(r => r.region);
  assert.deepEqual(run(['2026-04-14。小甲在示例市的家中睡着了。', '梦里，我来到了雪国城。']), ['示例市']);
  assert.deepEqual(run(['2026-04-14。小甲在示例市的家中睡着了。', '我做梦来到了雪国城。']), ['示例市']);
  assert.deepEqual(run(['2026-04-14。我们在示例市的家中。', '我们来到了北京。']), ['北京'], 'a real move still updates');
});
