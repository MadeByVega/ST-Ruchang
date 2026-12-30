import test from 'node:test';
import assert from 'node:assert/strict';
import { cardBirthday } from '../card-birthday.js';

const md = (month, day) => ({ month, day });
const f = (body, lang = 'yaml', fence = '```') => `${fence}${lang}\n${body}\n${fence}`;

test('0.1.51 YAML 人物资料围栏：读取本人明确写出的月日（含全角冒号、~~~、多层英文键、引号、数组）', () => {
  // 工单示例：全角冒号 + 英文 character/name 嵌套 + 全角数字
  const sample = '<info>\n<character>\n```yaml\nLin:\n  character:\n  name:\n    surname: 林\n    nickname: 小书\n  birthday：2001.08.17\n  gender: x\n```\n</character>\n</info>';
  assert.deepEqual(cardBirthday([sample], '林'), md(8, 17), '工单合成样例');
  assert.deepEqual(cardBirthday([f('name: 甲\ncharacter:\n  birthday: 1998年3月14日')], '甲'), md(3, 14));
  assert.deepEqual(cardBirthday([f('profile:\n  character:\n    profile:\n      birthday: "March 14"')], '甲'), md(3, 14));
  assert.deepEqual(cardBirthday([f('甲:\n  name:\n    nickname: 甲\n  birthday: 1999.02.29', 'yml')], '甲'), md(2, 29), 'yml 标签');
  assert.deepEqual(cardBirthday([f('character:\n  name:\n    en: A\n  birth_day: 05-08')], 'A'), md(5, 8), '英文 birth_day 键');
  assert.deepEqual(cardBirthday([f('character:\n  date_of_birth: 2000/08/17')], 'A'), md(8, 17), '英文 date_of_birth 键');
  assert.deepEqual(cardBirthday([f('birthday: 1998.03.14   # 注')], '甲'), md(3, 14), '行尾注释');
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 8月17日 # 后来改成 9月9日')], '林'), md(8, 17), '行尾注释里的日期不参与冲突');
  assert.equal(cardBirthday([f('character:\n  birthday: 8月17日#或9月9日')], '林'), null, '非空白后的 # 不是注释，后面的日期仍造成冲突');
  assert.deepEqual(cardBirthday([f('生日: |\n  1998年3月14日\n  来源：设定集')], '甲'), md(3, 14), '块标量');
  assert.deepEqual(cardBirthday([f('character:\n  birthday:\n    - 5月8日\n    - 五月八日')], '甲'), md(5, 8), '数组同一天');
  assert.deepEqual(cardBirthday([f('character:\n  birthday:\n    5月8日')], '甲'), md(5, 8), '字段值下一行');
  assert.deepEqual(cardBirthday([f('人物：甲\n出生日期：“1998年3月14日”')], '甲'), md(3, 14), '中文引号');
  assert.deepEqual(cardBirthday([f('- 生日：1998年3月14日', 'yaml', '~~~')], '甲'), md(3, 14), '~~~ 围栏与列表项');
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 1月1日\n  example:\n    birthday: 2月2日')], '林'), md(1, 1), '主角色本人日期旁的示例子块不污染');
  assert.equal(cardBirthday([f('example:\n  character:\n    birthday: 1月1日'), f('family:\n  character:\n    birthday: 2月2日')], '林'), null, '示例/家庭外壳下的 character 块不算');
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 3月14日', 'YAML')], '甲'), md(3, 14), '大写标签');
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 1998年5月8日', 'yaml title=x')], '甲'), md(5, 8), '带参数的围栏');
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 5月8日', 'yaml', '````')], '甲'), md(5, 8), '四反引号围栏');
});

test('0.1.51 YAML 围栏：读不出时普通文本里的旧写法仍照常生效，标签大小写不敏感', () => {
  assert.deepEqual(cardBirthday(['生日：3月14日', f('role: 配角\nbirthday: 1月1日', 'yaml')], '甲'), md(3, 14));
  assert.deepEqual(cardBirthday([f('note: 甲没有写生日。', 'YML'), '生日：3月14日'], '甲'), md(3, 14));
  assert.deepEqual(cardBirthday(['姓名：甲\n生日：5月8日\n身高：165'], '甲'), md(5, 8), '普通写法保持');
});

test('0.1.51 YAML 围栏：只取主角色；家庭/第三人/NPC/玩家/示例/注释/代码/无标签/模板跳过，返回同级恢复', () => {
  for (const text of [
    // 无标签或非 yaml 标签的代码围栏照旧整块跳过
    f('birthday: 8月17日', ''),
    f('birthday: 8月17日', 'json'),
    f('birthday: 8月17日', 'js'),
    // 示例/模板/注释/代码样例键
    f('example:\n  birthday: 1月1日'),
    f('template:\n  character:\n    birthday: 1月1日'),
    // 家庭/第三人/NPC 垫在前面或作为同级键
    f('family:\n  birthday: 1月1日'),
    f('character:\n  name: 林\n  family:\n    birthday: 1月1日'),
    f('character:\n  relations:\n    birthday: 1月1日'),
    f('character:\n  parents:\n    - name: 父\n      birthday: 1月1日'),
    f('妹妹：\n  birthday: 3月14日'),
    f('{{user}}的生日: 3月14日'),
    f('character:\n  user_birthday: 3月14日'),
    f('character:\n  NPC:\n    birthday: 1月1日'),
    f('character:\n  npc:\n    name: 村人\n    birthday: 1月1日'),
    // 注释、代码样例、只写部分日期、无效日期、农历、冲突
    f('# birthday: 8月17日'),
    f('character:\n  # birthday: 8月17日\n  name: 林'),
    f('character:\n  birthday: 农历八月十七'),
    f('character:\n  birthday: 2月30日'),
    f('character:\n  birthday: 1998年'),
    f('character:\n  birthday: 8月'),
    f('character:\n  birthday: 5月8日或6月9日'),
    f('character:\n  birthday: 5月8日\n  birthday: 6月9日'),
    f('character:\n  birthday:\n    - 5月8日\n    - 6月9日'),
    f('character:\n  birthday: "5月8日、6月9日"'),
  ]) assert.equal(cardBirthday([text], '林'), null, text);

  // 示例/家庭块在前，返回同级后恢复主角色
  assert.deepEqual(cardBirthday([f('character:\n  example:\n    birthday: 1月1日\n  birthday: 8月17日')], '林'), md(8, 17), 'example 块后回同级');
  assert.deepEqual(cardBirthday([f('character:\n  family:\n    - name: 妹妹\n      birthday: 1月1日\n  name: 林\n  character:\n    birthday: 8月17日')], '林'), md(8, 17), '家庭块后回同级');
  // 同一资料先示例后主角色、先家庭后主角色
  assert.deepEqual(cardBirthday([f('example:\n  birthday: 1月1日\ncharacter:\n  birthday: 8月17日')], '林'), md(8, 17));
  assert.deepEqual(cardBirthday([f('family:\n  birthday: 1月1日\ncharacter:\n  birthday: 8月17日')], '林'), md(8, 17));
  // 主角色在前、家庭在后：仍读到主角色，不把家庭当主角色
  assert.deepEqual(cardBirthday([f('井:\n  character:\n    birthday: 8月17日\n  mother:\n    birthday: 1月1日')], '林'), md(8, 17));
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 8月17日\n  family:\n    birthday: 9月9日')], '林'), md(8, 17), '主角色日期之后的 family 仍是旁人');
  assert.deepEqual(cardBirthday([f('character:\n  family:\n    birthday: 1月1日\n  birthday: 8月17日')], '林'), md(8, 17));
  assert.deepEqual(cardBirthday([f('character:\n  name: 林\n  family:\n    birthday: 1月1日\n  birthday: 8月17日')], '林'), md(8, 17));
  assert.deepEqual(cardBirthday([f('character:\n  relations:\n    birthday: 1月1日\n  birthday: 8月17日')], '林'), md(8, 17));
  assert.deepEqual(cardBirthday([f('character:\n  parents:\n    - name: 父\n      birthday: 1月1日\n  birthday: 8月17日')], '林'), md(8, 17));
  // 多个角色资料围栏：主角色互相冲突仍不取
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 8月17日'), f('family:\n  birthday: 9月9日')], '林'), md(8, 17));
  assert.equal(cardBirthday([f('character:\n  birthday: 8月17日'), f('character:\n  birthday: 9月9日')], '林'), null);
  // 围栏外普通写法与围栏内主角色冲突：返回 null
  assert.equal(cardBirthday(['生日：1月1日', f('character:\n  birthday: 8月17日')], '林'), null);
  // 围栏外示例段落不受围栏影响
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 8月17日'), '【示例】\n生日：1月1日'], '林'), md(8, 17));
  // 玩家人设：占位玩家键可读，角色与第三者跳过
  assert.deepEqual(cardBirthday([f('player:\n  birthday: 8月8日')], '样甲', 'user'), md(8, 8));
  assert.equal(cardBirthday([f('{{char}}:\n  birthday: 8月8日')], '样甲', 'user'), null);
  assert.equal(cardBirthday([f('character:\n  birthday: 8月8日')], '样甲', 'user'), null);
  assert.equal(cardBirthday([f('player:\n  birthday: 8月8日')], '样甲', 'char'), null, '角色卡里玩家是旁人');
  assert.equal(cardBirthday([f('{{user}}:\n  birthday: 8月8日')], '样甲', 'char'), null);
  // 无效日期/农历/只写年或月不得回退成普通文本或其他来源
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 2月30日'), '生日：3月14日'], '林'), md(3, 14), '围栏里的无效日期不产生回退日期');
  // 普通人设与无效日期不因 YAML 支持而放宽
  assert.equal(cardBirthday(['姓名：林\n性别：x'], '林'), null);
  assert.equal(cardBirthday(['生日：2月30日'], '林'), null);
});

test('0.1.51 YAML 围栏边缘：紧邻示例标记、跨围栏 HTML 注释、characters 多人列表按项归属', () => {
  // 1. 示例/模板标记紧邻 YAML 围栏时不认；普通标题不误杀
  for (const mark of ['【示例】', '【示例卡】', '示例：', '例子：', '模板：', '【模板】']) {
    assert.equal(cardBirthday([`${mark}\n${f('character:\n  birthday: 8月19日')}`], '林'), null, `示例标记 ${mark}`);
  }
  assert.deepEqual(cardBirthday([`【人物设定】\n${f('character:\n  birthday: 8月19日')}`], '林'), md(8, 19), '普通标题不误杀');
  assert.deepEqual(cardBirthday([`【基础资料】\n${f('character:\n  birthday: 8月19日')}`], '林'), md(8, 19), '普通标题不误杀');
  assert.deepEqual(cardBirthday(['示例人物：\n' + f('character:\n  birthday: 8月19日')], '林'), md(8, 19), '非标记行不误杀');

  // 2. HTML 注释跨在 YAML 围栏外
  assert.equal(cardBirthday([`<!--\n${f('character:\n  birthday: 8月19日')}\n-->`], '林'), null, '多行注释包围围栏');
  assert.equal(cardBirthday([`<!-- 注：\n${f('character:\n  birthday: 8月19日')}\n-->`], '林'), null, '多行注释带文本');
  assert.equal(cardBirthday([`<!-- ${f('character:\n  birthday: 8月19日')} -->`], '林'), null, '单行注释包围');
  assert.deepEqual(cardBirthday([`<!-- 注 -->\n${f('character:\n  birthday: 8月19日')}`], '林'), md(8, 19), '注释外生日仍可读');
  assert.deepEqual(cardBirthday([`${f('character:\n  birthday: 8月19日')}\n<!-- 尾注 -->`], '林'), md(8, 19), '围栏后注释不影响');

  // 3. characters 多人列表只取 name 匹配本人的项
  assert.equal(cardBirthday([f('characters:\n  - name: 赵青\n    birthday: 5月1日')], '林海'), null, '只有旁人项');
  assert.deepEqual(cardBirthday([f('characters:\n  - name: 赵青\n    birthday: 5月1日\n  - name: 林海\n    birthday: 7月23日')], '林海'), md(7, 23), '先旁人后本人');
  assert.equal(cardBirthday([f('characters:\n  - name: 赵青\n    birthday: 5月1日\n  - name: 林海\n    age: 20')], '林海'), null, '本人项没写生日旁人写了');
  assert.deepEqual(cardBirthday([f('characters:\n  - name: 林海\n    birthday: 7月23日\n  - name: 赵青\n    birthday: 5月1日')], '林海'), md(7, 23), '先本人后旁人不冲突');
  // 对照正例保持不变
  assert.deepEqual(cardBirthday([f('character:\n  birthday: 7月23日\n  relations:\n    friend:\n      birthday: 3月5日')], '林'), md(7, 23));
  assert.deepEqual(cardBirthday(['姓名：林\n生日：7月23日'], '林'), md(7, 23));
});
