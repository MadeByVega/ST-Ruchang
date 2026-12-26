import test from 'node:test';
import assert from 'node:assert/strict';
import {cardBirthday} from '../card-birthday.js';

const md=(month,day)=>({month,day});

test('0.1.41-beta.5：同一生日字段出现两个不同日期时不取第一个',()=>{
 for(const text of [
  '生日：5月8日或6月9日',
  '【生日】1998 / 5 / 8、2000 / 6 / 9',
  'Birthday: March 14 or April 2',
  '**出生日期**：5 月 8 日（另记为 6 月 9 日）',
 ])assert.equal(cardBirthday([text],'甲'),null,text);
 assert.deepEqual(cardBirthday(['生日：5月8日，也写作五月八日'],'甲'),md(5,8),'同一天重复写法不算冲突');
 assert.equal(cardBirthday(['生日：5月8日或6月9日','生日：5月8日'],'甲'),null,'冲突字段不能被另一条覆盖');
});

test('0.1.41-beta.5：其他人和示例段落里的括号姓名不重置归属',()=>{
 for(const text of [
  '【示例】\n【姓名】甲\n生日：5月8日',
  '【朋友】\n[姓名] 乙\n生日：5月8日',
  '【示例】\n【甲】生日：5月8日',
  '【配角】\n<乙>\n【生日】5月8日',
 ])assert.equal(cardBirthday([text],'甲'),null,text);
 const ownAfterBreak='【朋友】\n【甲】\n生日：5月8日\n\n【甲】\n【生日】6月9日';
 assert.deepEqual(cardBirthday([ownAfterBreak],'甲'),md(6,9),'空行后的本人新段落仍可切回');
 const exampleConflict='【示例】\n【甲】\n生日：5月8日或6月9日\n\n【甲】\n生日：7月10日';
 assert.deepEqual(cardBirthday([exampleConflict],'甲'),md(7,10),'示例里的冲突不污染本人段落');
});

test('0.1.41-beta.5：粗体、方括号、空格分隔和出生于格式继续可读',()=>{
 for(const [text,want] of [
  ['**生日**：5 月 8 日',md(5,8)],
  ['【生日】5月8日',md(5,8)],
  ['[生日] 05 - 08',md(5,8)],
  ['甲出生于1998 / 5 / 8',md(5,8)],
  ['Birthday: March 14',md(3,14)],
 ])assert.deepEqual(cardBirthday([text],'甲'),want,text);
});
