import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validDate, relativeAdvanceFrom} from '../timeline.js';

const fixtureUrl=new URL('./fixtures/time-language-0148.json',import.meta.url);
const load=async()=>JSON.parse(await readFile(fixtureUrl,'utf8'));
const weekday=d=>new Date(`${d}T00:00:00Z`).getUTCDay();

test('time-language-0148 题库离线校验：结构、独立预期、反例与日历自检（不调用模型，不代表在线成绩）',async()=>{
 const items=await load();
 assert.ok(Array.isArray(items));
 assert.ok(items.length>=120&&items.length<=128,`题库数量 ${items.length} 应在 120-128`);
 const ids=new Set();
 for(const item of items){
  assert.equal(typeof item.id,'string');assert.match(item.id,/^[a-z0-9-]{2,12}$/);assert.equal(ids.has(item.id),false,'id 必须唯一');ids.add(item.id);
  assert.equal(typeof item.kind,'string');assert.ok(item.kind.trim().length>0);
  assert.ok(validDate(item.base),`${item.id} base`);assert.ok(validDate(item.expected),`${item.id} expected`);
  assert.equal(typeof item.user,'string');assert.ok(item.user.trim().length>0);
  assert.ok(item.expected>=item.base,`${item.id} 时间线预期不应倒退`);
  for(const banned of [/\bexpected\b/i,/\bfinal\b/i,/\bfixture\b/i,/参考答案|正确答案|预期答案|测试题|元提示|请返回JSON/i]){
   assert.doesNotMatch(item.user,banned,`${item.id} user 不应含答案或元提示`);
   if(item.reply)assert.doesNotMatch(item.reply,banned,`${item.id} reply 不应含答案或元提示`);
  }
  assert.equal(item.user.includes(item.id),false,`${item.id} 正文不应插入编号答案`);
  if(Object.hasOwn(item,'reply')){
   assert.equal(typeof item.reply,'string');assert.ok(item.reply.trim().length>0);
   assert.ok(validDate(item.final),`${item.id} final`);assert.ok(item.final>=item.expected,`${item.id} 角色回复不应让日期倒退`);
  } else assert.equal(Object.hasOwn(item,'final'),false,`${item.id} 无 reply 时不应单独给 final`);
 }
 assert.equal(new Set(items.map(x=>x.user)).size,items.length,'题干应各不相同');
 const dual=items.filter(x=>x.reply);
 assert.ok(dual.length>=20&&dual.length<=28,`双轮题应约 24 条，实际 ${dual.length}`);
 // 类别覆盖：口语、次晨、古风、周月年、含糊/短时长、日期/月日/星期、闰日/月末/跨年、否定/约定/引用/文档/梦忆、换地点、时间累进、过期NOW 等。
 for(const group of [
  [/口语|增量/,3],[/次晨|跨夜|跨零点/,5],[/古风|成语|时辰/,8],[/周月年|小时单位/,8],[/含糊时长/,3],[/短时长/,4],
  [/明确日期|符号日期|月日基准年/,5],[/星期校验/,4],[/闰日|月末|月初|跨年/,8],[/约定计划|假设条件|疑问不确定/,6],
  [/引用对白|引用短信|邮件/,3],[/小说|影视|梦境|回忆/,6],[/否定/,3],[/换地点/,3],[/时间累进|跨月拼接|计划后发生|过期NOW/,4],
  [/符号噪声|换行噪声|外文|方言/,8],
 ]){
  const count=items.filter(x=>group[0].test(x.kind)).length;
  assert.ok(count>=group[1],`类别 ${group[0]} 覆盖不足：${count}`);
 }
 // 星期与明确日期的独立自检（2030-01-04 为周五）。
 assert.equal(weekday('2030-01-04'),5);
 assert.equal(weekday('2030-01-07'),1);
 assert.equal(weekday('2030-01-11'),5);
 assert.equal(weekday('2030-01-05'),6);
 assert.equal(weekday('2030-03-04'),1);
 assert.equal(weekday('2032-02-29'),0);
 assert.equal(items.find(x=>x.id==='t092').expected,'2030-01-11');
 assert.equal(items.find(x=>x.id==='t093').expected,'2030-01-07');
 assert.equal(items.find(x=>x.id==='t094').expected,'2030-01-05');
 assert.equal(items.find(x=>x.id==='t096').expected,'2030-03-04');
 assert.equal(items.find(x=>x.id==='t097').expected,'2030-01-11');
 assert.ok(items.find(x=>x.id==='t097').user.includes('周五'));
 assert.equal(items.find(x=>x.id==='t086').final,'2030-01-11');
 // 程序日历计算：这些题只核对宿主应做的加减法，不冒充模型语义实测。
 for(const [id,amount,unit] of [
  ['t002',3,'day'],['t023',7,'day'],['t025',14,'day'],['t048',2,'month'],['t049',3,'year'],
  ['t088',0,'exact'],['t103',3,'day'],['t105',1,'month'],['t107',1,'month'],['t113',3,'day'],
  ['t126',5,'day'],['t127',9,'day'],['t104',5,'day'],
 ]){
  const item=items.find(x=>x.id===id);assert.ok(item,id);
  if(unit==='exact')assert.equal(item.expected,'2031-01-01');
  else assert.equal(relativeAdvanceFrom(item.base,amount,unit),item.expected,id);
 }
 // 反例预期：不确定时长、未发生/约定/引用/文档/梦境/回忆/否定不推进。
 for(const id of ['t011','t012','t014','t016','t020','t021','t030','t031','t032','t033','t034','t035','t036','t052','t053','t069','t070','t071','t073','t075','t078','t083','t099','t114','t116','t121','t124']){
  const item=items.find(x=>x.id===id);assert.ok(item,id);assert.equal(item.expected,item.base,`${id} 不应推进主时间线`);
 }
 // 双轮：角色真正新增一夜/一天或几天时在玩家预期上继续推进；纯复述/同夜/旧 NOW 不推进。
 assert.deepEqual(['t002','t003','t029','t044','t060','t062','t086','t087','t095','t098','t100','t103','t105','t014','t018'].map(id=>{
  const x=items.find(y=>y.id===id);return [id,x.expected,x.final];
 }),[
  ['t002','2030-01-07','2030-01-08'],['t003','2030-01-07','2030-01-07'],['t029','2030-01-19','2030-01-20'],
  ['t044','2030-01-07','2030-01-08'],['t060','2030-01-07','2030-01-08'],['t062','2030-01-05','2030-01-06'],
  ['t086','2030-01-10','2030-01-11'],['t087','2030-02-01','2030-02-01'],['t095','2030-02-28','2030-03-01'],
  ['t098','2032-02-29','2032-03-01'],['t100','2032-02-29','2032-03-01'],['t103','2031-01-02','2031-01-03'],
  ['t105','2030-02-28','2030-03-02'],['t014','2030-01-04','2030-01-07'],['t018','2030-01-04','2030-01-11'],
 ]);
});

test('relativeAdvanceFrom 独立日历边界：四舍五入不参与日期，月末夹取、闰年与范围',()=>{
 assert.equal(relativeAdvanceFrom('2030-01-31',1,'month'),'2030-02-28');
 assert.equal(relativeAdvanceFrom('2032-01-31',1,'month'),'2032-02-29');
 assert.equal(relativeAdvanceFrom('2030-03-31',1,'month'),'2030-04-30');
 assert.equal(relativeAdvanceFrom('2032-02-29',1,'year'),'2033-02-28');
 assert.equal(relativeAdvanceFrom('2030-12-30',3,'day'),'2031-01-02');
 assert.equal(relativeAdvanceFrom('2030-01-04',2,'week'),'2030-01-18');
 for(const [base,amount,unit] of [['2030-01-04',0,'day'],['2030-01-04',-1,'day'],['2030-01-04',1.5,'day'],['2030-01-04',3,'fortnight'],['2030-01-04',1001,'day'],['bad',1,'day']]){
  assert.equal(relativeAdvanceFrom(base,amount,unit),null,`${base}/${amount}/${unit}`);
 }
});
