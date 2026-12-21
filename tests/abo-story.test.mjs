import test from 'node:test';
import assert from 'node:assert/strict';
import {detectAboStory,detectProfileScent,extractAboTableSchema} from '../abo-story.js';
import {addDays} from '../timeline.js';
const names={user:'小舟',character:'阿澄'},roles={user:'omega',character:'alpha'};
const header='<ztl><time>\n|日期|时间|联系人|\n<message>消息</message><schedule>\n|任务1|任务2|任务3|任务4|\n<health>\n|易感期|发情期|当前情绪|\n<music>\n|音乐|歌手|歌词|\n<notes>\n|备注1|备注2|\n</ztl>';
const status=(date,alpha,omega)=>`<ztl><time>\n|${date}|15:47|联系人|\n<message>信息</message><schedule>\n|任务1|任务2|任务3|任务4|\n<health>\n|${alpha}|${omega}|平静|\n<music>\n|歌曲|歌手|歌词|\n<notes>\n|备注1|备注2|\n</ztl>`;
const find=(messages,dates,extra={})=>detectAboStory({messages,dates,names,roles,...extra});

test('气味只读本人明确标签，示例与对方资料不冒领',()=>{
 assert.equal(detectProfileScent('姓名：小舟\n信息素：白茶','小舟','阿澄'),'白茶');
 assert.equal(detectProfileScent('阿澄的信息素：雪松','阿澄','小舟'),'雪松');
 assert.equal(detectProfileScent('<examples>信息素：莓果</examples>\n信息素：雪松','阿澄','小舟'),'雪松');
 assert.equal(detectProfileScent('小舟的信息素：玫瑰','阿澄','小舟'),'');
 assert.equal(detectProfileScent('信息素：雪松\n小舟的信息素：玫瑰','阿澄','小舟'),'');
 assert.equal(detectProfileScent('{{user}} 的资料\n信息素：玫瑰','阿澄','小舟'),'');
});

test('标记和抑制剂只归明确对象，转述疑问及无日期不成为事实',()=>{
 const messages=[{mes:'我被永久标记。',is_user:true},{mes:'我服用了抑制剂，持续3天。',is_user:false},
  {mes:'你被临时标记了吗？',is_user:false},{mes:'听说阿澄被临时标记。',is_user:false},
  {mes:'小舟被临时标记。',is_user:false}];
 const result=find(messages,['2026-01-01','2026-01-02','2026-01-02','2026-01-02','2026-01-02']);
 assert.equal(result.user.mark,'permanent');assert.deepEqual(result.character.suppressant,{date:'2026-01-02',days:3});
 assert.equal(result.character.mark,null);assert.equal(result.user.suppressant,null);
 const noDate=find([{mes:'阿澄服用了抑制剂。',is_user:false}],[null]);assert.equal(noDate.character.suppressant,null);
 const rewound=find([{mes:'阿澄服用了抑制剂。',is_user:false}],['2026-01-10'],{today:'2026-01-09'});assert.equal(rewound.character.suppressant,null);
 const ended=find([...messages,{mes:'小舟的永久标记已经解除。',is_user:false}],Array(6).fill('2026-01-02'));assert.equal(ended.user.mark,'none');
 const omitted=find([{mes:'阿澄被永久标记。',extra:{bbs_omit:true}}],['2026-01-02']);assert.equal(omitted.character.mark,null);
});

test('主动标记、被动标记与给药归接收者，失效优先于旧服用描述',()=>{
 const date='2026-01-10';
 for(const sentence of ['阿澄已经给小舟留下了永久标记。','阿澄永久标记了小舟。','小舟被阿澄永久标记了。']) {
  const result=find([{mes:sentence,is_user:false}],[date]);
  assert.equal(result.user.mark,'permanent',sentence);assert.equal(result.character.mark,null,sentence);
 }
 const inverse=find([{mes:'我给阿澄留下了临时标记。',is_user:true}],[date]);
 assert.equal(inverse.character.mark,'temporary');assert.equal(inverse.user.mark,null);
 const unknown=find([{mes:'阿澄给旁人留下了永久标记。',is_user:false}],[date]);
 assert.equal(unknown.character.mark,null);assert.equal(unknown.user.mark,null);
 const given=find([{mes:'阿澄给小舟注射了抑制剂。',is_user:false}],[date]);
 assert.deepEqual(given.user.suppressant,{date,days:1});assert.equal(given.character.suppressant,null);
 const expired=find([{mes:'你服用了抑制剂。',is_user:false},{mes:'我服用了抑制剂。',is_user:false},
  {mes:'你服用的抑制剂已经失效。',is_user:false}],[date,date,date]);
 assert.equal(expired.user.suppressant,null);assert.deepEqual(expired.character.suppressant,{date,days:1});
 const hypothetical=find([{mes:'阿澄是否给小舟留下永久标记？',is_user:false}],[date]);
 assert.equal(hypothetical.user.mark,null);assert.equal(hypothetical.character.mark,null);
});

test('只用启用的书条目读取结构，真实状态栏按列和可信日期推算',()=>{
 const schema=extractAboTableSchema([{enabled:true,content:header}]);assert.deepEqual(schema,{alpha:0,omega:1});
 assert.equal(extractAboTableSchema([{disable:true,content:header}]),null);
 const msg={mes:`旁白有疑问吗？\n${status('218-10-15',167,12)}`,is_user:false};
 const result=find([msg],['0218-10-15'],{bookSchema:schema});
 assert.equal(result.character.inferredAnchorDate,addDays('0218-10-15',167));assert.equal(result.user.inferredAnchorDate,'0218-10-27');
 assert.equal(find([msg],['0218-10-16'],{bookSchema:schema}).character.inferredAnchorDate,null);
 assert.equal(find([msg],['0218-10-15']).character.inferredAnchorDate,null);
 const example={mes:`示例：${status('218-10-15',167,12)}`,is_user:false};assert.equal(find([example],['0218-10-15'],{bookSchema:schema}).user.inferredAnchorDate,null);
 const withoutFacts=find([] ,[],{card:header,bookSchema:schema});assert.equal(withoutFacts.user.inferredAnchorDate,null);
});

test('倒计时 0 表示正在进行，重复零不重置首日，身份不唯一不推断',()=>{
 const schema=extractAboTableSchema([{content:header}]);
 const messages=[{mes:status('218-10-15',0,0),is_user:false},{mes:status('218-10-16',0,0),is_user:false}];
 const result=find(messages,['0218-10-15','0218-10-16'],{bookSchema:schema});
 assert.equal(result.user.inferredAnchorDate,'0218-10-15');assert.equal(result.character.inferredAnchorDate,'0218-10-15');
 const spaced=[{mes:status('218-10-15',0,0),is_user:false},{mes:status('218-10-20',0,0),is_user:false}];
 const sixth=find(spaced,['0218-10-15','0218-10-20'],{bookSchema:schema});assert.equal(sixth.user.storyPhase.day,6);assert.equal(sixth.user.storyPhase.anchor,'0218-10-15');
 const resumed=find([...spaced,{mes:status('218-10-21',167,12),is_user:false}],['0218-10-15','0218-10-20','0218-10-21'],{bookSchema:schema});
 assert.equal(resumed.user.storyPhase.state,'countdown');assert.equal(resumed.user.storyPhase.daysUntil,12);
 const same=find(messages,['0218-10-15','0218-10-16'],{bookSchema:schema,roles:{user:'alpha',character:'alpha'}});
 assert.equal(same.user.inferredAnchorDate,null);assert.equal(same.character.inferredAnchorDate,null);
 const direct=find([{mes:'距发情期还有12天。',is_user:false}],['0218-10-15']);assert.equal(direct.user.inferredAnchorDate,'0218-10-27');
});


test('明确剧情阶段按对象记录，重复正在与同楼数字不重置',()=>{
 const messages=[{mes:'你今天进入发情期。',is_user:false},{mes:'你正在发情期。',is_user:false},{mes:'你正处于发情期。',is_user:false}];
 let r=find(messages,['2026-01-10','2026-01-11','2026-01-12']);
 assert.deepEqual(r.user.storyPhase,{date:'2026-01-12',state:'active',day:3,anchor:'2026-01-10'});
 const schema=extractAboTableSchema([{content:header}]);
 const sameFloor={mes:`你发情期第3天。\n${status('2026-01-12',0,0)}`,is_user:false};
 r=find([sameFloor],['2026-01-12'],{bookSchema:schema});
 assert.deepEqual(r.user.storyPhase,{date:'2026-01-12',state:'active',day:3,anchor:'2026-01-10'});
 const ended=find([...messages,{mes:'你的发情期已经结束。',is_user:false}],['2026-01-10','2026-01-11','2026-01-12','2026-01-13']);
 assert.deepEqual(ended.user.storyPhase,{date:'2026-01-13',state:'ended',anchor:'2026-01-10'});
 for(const text of ['你的发情期已经过去3天。','你的发情期结束后需要休息。']) {
  const r2=find([...messages,{mes:text,is_user:false}],['2026-01-10','2026-01-11','2026-01-12','2026-01-13']);
  assert.equal(r2.user.storyPhase.state,'active',text);assert.equal(r2.user.storyPhase.date,'2026-01-12',text);
 }
 const later=find([...messages,{mes:'距发情期还有12天。',is_user:false}],['2026-01-10','2026-01-11','2026-01-12','2026-01-13']);
 assert.deepEqual(later.user.storyPhase,{date:'2026-01-13',state:'countdown',daysUntil:12,anchor:'2026-01-25'});
 const rollback=find([...messages,{mes:'距发情期还有12天。',is_user:false}],['2026-01-10','2026-01-11','2026-01-12','2026-01-13'],{today:'2026-01-11'});
 assert.equal(rollback.user.storyPhase.date,'2026-01-11');assert.equal(rollback.user.storyPhase.day,2);
});


test('剧情明确身份与气味可更新本人，手动身份不被剧情改写',()=>{
 const messages=[{mes:'你是Alpha。你的信息素是白茶。',is_user:false},{mes:'阿澄是Omega。阿澄的信息素是雪松。',is_user:false}];
 const auto=find(messages,['2026-01-10','2026-01-10']);assert.equal(auto.user.role,'alpha');assert.equal(auto.user.scent,'白茶');
 assert.equal(auto.character.role,'omega');assert.equal(auto.character.scent,'雪松');
 const manual=find([...messages,{mes:'阿澄今天进入发情期。',is_user:false}],Array(3).fill('2026-01-10'),{manualRoles:{character:true}});
 assert.equal(manual.character.storyPhase,null);
});
