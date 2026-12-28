import test from 'node:test';
import assert from 'node:assert/strict';
import { scanHistory } from '../history-screen.js?v=0.1.44-beta.2';
import { planHistoryReview, reviewHistory } from '../history-review.js';
import { intimacyEvent, intimacyBelongs } from '../cycle.js';
import { messageToken, historyMessageToken } from '../intimacy.js';

const names={user:'圆宝',character:'予安'};
const settings={enabled:true,smartEnabled:true,smartInputChars:2000,smartMaxTokens:512};
const detect=(m)=>{const found=intimacyEvent(m.mes,['星河相拥'],true,{names,dream:false});return intimacyBelongs(found,names)?found:null;};
const scan=messages=>scanHistory({messages,dates:messages.map(()=> '2032-05-03'),names,detectStory:detect});

test('本地命中不依赖宽筛；普通叙事和非事实不变成记录',async()=>{
    const texts=['我们发生了关系。','我们星河相拥。','两人进入餐厅。','我们深入讨论。','角色配合我们的行动。','我们买了安全套。','我们拥抱接吻。','我们没有做爱。','如果我们做爱就好了。','“我们做爱了。”','<draft>我们做了爱。</draft>'];
    const items=await scan(texts.map(mes=>({mes})));
    assert.deepEqual(items.map(x=>[x.floor,x.source]),[[0,'story'],[1,'story']]);
});

test('只扫描当前正文与保留的 BBS 折叠正文，清理之后才考虑长度',async()=>{
    const messages=[
        {mes:'<draft>'+ '隐'.repeat(38000) +'</draft><content>我们发生了关系。</content>'},
        {mes:'<bbs_start>标记</bbs_start><content>我们发生了关系。</content><bbs_end>标记</bbs_end>',is_system:true,extra:{bbs_hidden:true}},
        {mes:'我们发生了关系。',is_system:true},
        {mes:'我们发生了关系。',hidden:true},
        {mes:'我们发生了关系。',extra:{bbs_omit:true}},
        {mes:'我们发生了关系。',deleted:true},
        {mes:'普通叙事。'.repeat(5000)+'我们发生了关系。'},
    ];
    assert.deepEqual((await scan(messages)).map(x=>x.floor),[0,1,6]);
    const removed=new Set([messageToken(messages[0],0),historyMessageToken(messages[1],1)]);
    assert.deepEqual((await scanHistory({messages,dates:messages.map(()=> '2032-05-03'),names,detectStory:detect,removedTokens:removed})).map(x=>x.floor),[6]);
});

test('批次估算与串行调用一致；低额度不发送，失败不自动重试',async()=>{
    const items=await scan(Array.from({length:7},()=>({mes:'两人一夜缠绵。'})));
    const noRoom={...settings,smartInputChars:10};
    assert.deepEqual({count:planHistoryReview(items,noRoom).count,unreviewable:planHistoryReview(items,noRoom).unreviewable},{count:0,unreviewable:7});
    let calls=0,active=0,maximum=0;
    const count=planHistoryReview(items,settings).count;assert.ok(count>1);
    const result=await reviewHistory({items,settings,request:async batch=>{
        calls++;active++;maximum=Math.max(maximum,active);await Promise.resolve();active--;
        if(calls===2)throw new Error('network');
        return batch.map(({index})=>({index,happened:false,belongs:false,dream:false,protection:null}));
    }});
    assert.equal(result.status,'failed');assert.equal(result.completed,1);assert.equal(result.total,count);
    assert.equal(calls,2);assert.equal(maximum,1);assert.ok(items.every(item=>item.source==='candidate'));
});

test('默认不请求；按需只提交疑似短片段，不带无关楼、草稿或状态',async()=>{
    const messages=[{mes:'无关历史专属标记。'}, {mes:'<draft>私密草稿标记</draft><content>两人一夜缠绵。</content><status>状态秘密</status>'},{mes:'我们发生了关系。'}];
    const items=await scanHistory({messages,dates:['2032-05-02','2032-05-02','2032-05-03'],names,detectStory:detect}),calls=[];
    assert.deepEqual(items.map(x=>x.source),['candidate','story']);
    assert.equal(JSON.stringify(items).includes('缠绵'),false);
    const plan=planHistoryReview(items,settings);assert.equal(plan.count,1);assert.equal(JSON.stringify(plan).includes('缠绵'),false);
    const result=await reviewHistory({items,settings,request:async batch=>{calls.push(batch);return batch.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:null}));}});
    assert.equal(result.status,'complete');assert.equal(calls.length,1);
    assert.match(JSON.stringify(calls),/两人一夜缠绵/);
    assert.doesNotMatch(JSON.stringify(calls),/无关历史专属标记|私密草稿标记|状态秘密|我们发生了关系/);
    assert.equal(items[0].source,'smart');assert.equal(items[1].source,'story');
});

test('明确梦境关闭、配角、否定不会被宽筛确认；复核取消、失败保留预览',async()=>{
    const messages=['【梦境】两人一夜缠绵。','甲青与乙蓝一夜缠绵。','我们并未做爱。','两人一夜缠绵。'].map(mes=>({mes}));
    const items=await scan(messages);assert.deepEqual(items.map(x=>x.floor),[3]);
    let current=true;
    const cancelled=await reviewHistory({items,settings,isCurrent:()=>current,request:async batch=>{current=false;return batch.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:false}));}});
    assert.equal(cancelled.status,'cancelled');assert.equal(items[0].source,'candidate');
    current=true;
    const failed=await reviewHistory({items,settings,isCurrent:()=>current,request:async()=>{throw new Error('network');}});
    assert.equal(failed.status,'failed');assert.equal(items[0].source,'candidate');
});

test('模拟千楼分段让出主线程，不触发请求',async()=>{
    const messages=Array.from({length:1089},(_,i)=>({mes:i===900?'我们发生了关系。':`普通散步天气 ${i}。`}));
    let progress=0,ticked=false;setTimeout(()=>{ticked=true;},0);
    const items=await scanHistory({messages,dates:messages.map(()=> '2032-05-03'),names,detectStory:detect,onProgress:()=>progress++});
    assert.equal(ticked,true);assert.ok(progress>10);assert.deepEqual(items.map(x=>x.floor),[900]);
});


test('自定义词仍须确认当前双方，工具消息不进入预览',async()=>{
 const texts=[
  {mes:'我们星河相拥。'}, {mes:'甲青与乙蓝星河相拥。'}, {mes:'我们坐在窗前，甲青与乙蓝星河相拥。'}, {mes:'我们看着甲青与乙蓝星河相拥。'},
  {mes:'我们发生了关系。',role:'tool'}, {mes:'我们发生了关系。',extra:{type:'tool'}},
  {mes:'我们发生了关系。',extra:{is_system:true}},
 ];
 const items=await scan(texts);assert.deepEqual(items.map(x=>x.floor),[0]);
});


test('候选页尚未完整落地时不把旧正文当作新候选',async()=>{
 const messages=[{mes:'我们发生了关系。',is_user:false,swipe_id:1,swipes:['我们发生了关系。']}];
 assert.deepEqual(await scan(messages),[]);
 messages[0].swipes.push('我们做了爱。');assert.deepEqual(await scan(messages),[]);
 messages[0].mes='我们做了爱。';assert.equal((await scan(messages)).length,1);
 messages[0]={mes:'我们做了爱。',is_user:false,swipes:['我们做了爱。']};
 assert.equal((await scan(messages)).length,1,'单候选缺省页码按第零页核对');
});


test('历史宽筛仅把双方明确性行为列为疑似，普通动作、医疗、配角和非事实排除',async()=>{
 const texts=[
  '他为你口交了。', '他向你内射了。', '他对你射精了。',
  '他的手指在你体内抽插了。', '他在你体内抽送了。', '我们开始了前戏。', '他插入了你的体内。',
  '他和你商量是否口交。', '如果他为你口交。', '他没有向你内射。', '他没有在你体内抽插。',
  '医生为你进行检查，记录射精功能。', '他把钥匙插入你递来的锁。', '我们交换纸张。',
  '甲青与乙蓝进行了口交。', '我们坐着，甲青与乙蓝进行了口交。', '“他为你口交了。”',
 ];
 const messages=texts.map(mes=>({mes}));
 const items=await scanHistory({messages,dates:messages.map(()=> '2032-05-03'),names,detectStory:()=>null});
 assert.deepEqual(items.map(x=>x.floor),[0,1,2,3,4,5,6]);assert.ok(items.every(x=>x.source==='candidate'));
});


test('复核优先不同日及信息完整片段，同日确认后不再发送余项',async()=>{
 const messages=[
  {mes:'两人一夜缠绵。'}, {mes:'我们发生了性关系，他戴套。'}, {mes:'两人一夜缠绵。'},
  {mes:'两人一夜缠绵。'}, {mes:'两人一夜缠绵。'},
 ];
 const dates=['2032-05-01','2032-05-01','2032-05-01','2032-05-02','2032-05-03'];
 const items=await scanHistory({messages,dates,names,detectStory:()=>null});
 const plan=planHistoryReview(items,settings);assert.ok(plan.count>=2);
 assert.equal(new Set(plan.batches[0].map(item=>item.date)).size,plan.batches[0].length,'首批日期不重复');
 assert.equal(plan.batches[0][0].floor,1,'同日优先信息更完整的片段');
 const sent=[];const result=await reviewHistory({items,settings,request:async batch=>{
  sent.push(batch.map(x=>x.text));return batch.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:null}));
 }});
 assert.equal(result.status,'complete');assert.ok(sent.length<plan.count,'肯定确认后该日后续不再发送');
 assert.equal(items.filter(x=>x.date==='2032-05-01'&&x.source==='smart').length,1);
 assert.equal(items.filter(x=>x.date==='2032-05-01'&&x.source==='candidate').length,2,'其余片段仍可在本地查看');
});


test('八段同日最坏两批，首批肯定后不发下一批',async()=>{
 const messages=Array.from({length:8},()=>({mes:'两人一夜缠绵。'}));
 const items=await scanHistory({messages,dates:messages.map(()=> '2032-05-03'),names,detectStory:()=>null});
 const opts={...settings,smartInputChars:20000,smartMaxTokens:1024};const plan=planHistoryReview(items,opts);
 assert.equal(plan.count,2);assert.deepEqual(plan.batches.map(x=>x.length),[4,4]);
 let calls=0;const result=await reviewHistory({items,settings:opts,request:async batch=>{
  calls++;return batch.map(({index})=>({index,happened:true,belongs:true,dream:false,protection:null}));
 }});
 assert.equal(result.status,'complete');assert.equal(calls,1);assert.equal(result.completed,1);
});


test('旧候选入口同样拒绝否定和明确配角，之后的真实进展仍可疑似',async()=>{
 const texts=[
  '我们没有进行性行为。','他没有进入我的身体。','甲青与乙蓝进入了她的身体。','甲青与乙蓝在房间里做了爱。',
  '我们没有进行性行为，后来我们做了爱。','他没有进入我的身体，随后他为你口交了。',
  '我们在医院讨论性行为。','如果我们做了爱。','我们发生了性关系。',
 ];
 const messages=texts.map(mes=>({mes}));const items=await scanHistory({messages,dates:messages.map(()=> '2032-05-03'),names,detectStory:()=>null});
 assert.deepEqual(items.map(item=>item.floor),[4,5,8]);assert.ok(items.every(item=>item.source==='candidate'));
});
