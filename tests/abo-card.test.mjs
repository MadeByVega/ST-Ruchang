import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAboCard} from '../abo-card.js';
const names={user:'小舟',character:'阿澄'};
test('启用内嵌书按对象读取周期，通用规则作兜底，具名字段优先',()=>{
 const bookEntries=[{content:'易感期：每隔40天一次，持续10天\n发情期: 约每月一次，持续3-5天'},
  {content:'- 易感期是指距离阿澄的易感期还有多少天，输出一个数字即可。如果正在进行中则输出0。易感期每隔半年一次，持续时间约7天。\n- 发情期是指距离{{user}}的发情期还有多少天，输出一个数字即可。如果正在进行中则输出0。发情期每隔一个月一次，持续时间3-7天。'},
  {content:'{{user}} 是 Alpha\n阿澄：Omega\n阿澄的信息素是雪松'},
  {disable:true,content:'阿澄是Beta\n阿澄的易感期每10天一次，持续1天'}];
 const r=parseAboCard({bookEntries,names});
 assert.equal(r.user.role,'alpha');assert.equal(r.character.role,'omega');assert.equal(r.character.scent,'雪松');
 assert.deepEqual(r.character.autoRules.alpha,{length:180,days:7});
 assert.deepEqual(r.user.autoRules.alpha,{length:40,days:10});
 assert.deepEqual(r.user.autoRules.omega,{length:30,minDays:3,maxDays:7});
 assert.deepEqual(r.character.autoRules.omega,{length:30,minDays:3,maxDays:5});
});

test('具名固定天数不继承通用范围；中文数字及来源冲突不乱选',()=>{
 const r=parseAboCard({names,bookEntries:[{content:'发情期：每月一次，持续3-5天\n小舟的发情期每40天一次，持续7天\n阿澄的易感期每一百八十天一次，持续七天'}]});
 assert.deepEqual(r.user.autoRules.omega,{length:40,days:7});assert.deepEqual(r.character.autoRules.alpha,{length:180,days:7});
 const conflict=parseAboCard({names,bookEntries:[{content:'阿澄是Alpha\n阿澄是Beta\n阿澄的易感期每40天一次，持续7天\n阿澄的易感期每50天一次，持续7天'}]});
 assert.equal(conflict.character.role,null);assert.equal(conflict.character.autoRules.alpha.length,undefined);assert.equal(conflict.character.autoRules.alpha.days,7);
});

test('卡片正文、禁用内容、示例和配角不会互相冒领',()=>{
 const r=parseAboCard({names,userDescription:'ABO身份：Omega\n信息素：白茶',characterDescription:'ABO身份：Alpha\n信息素：雪松',
  bookEntries:[{content:'【配角】\n发情期：每20天一次，持续2天'}, {disable:true,content:'小舟是Beta\n小舟的信息素：莓果'},
   {content:'示例：小舟是Alpha\n<examples>阿澄是Omega</examples>'}]});
 assert.equal(r.user.role,'omega');assert.equal(r.user.scent,'白茶');assert.equal(r.character.role,'alpha');assert.equal(r.character.scent,'雪松');
 assert.deepEqual(r.user.autoRules,{});assert.deepEqual(r.character.autoRules,{});
 const uncertain=parseAboCard({names,characterDescription:'{{user}} 的资料\n信息素：玫瑰'});assert.equal(uncertain.character.scent,'');assert.equal(uncertain.user.scent,'');
});
