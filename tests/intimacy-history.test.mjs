import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messageToken,historyMessageToken,visibleTokens,intimacyRecords,recordIntimacy,addManualIntimacy,removeIntimacyDay} from '../intimacy.js';
import {currentConception,judgeIntimacy,tryManualPregnancy} from '../pregnancy.js';

test('撤下回溯不迁移旧记录：原楼绑定、手动补记、删除照常有效',()=>{
    const chat=[{mes:'过去的剧情。',send_date:'t1'},{mes:'下一段。',send_date:'t2'}];
    const data={intimacyRecords:chat.map((m,index)=>({chat:'chat',persona:'p',date:`2031-02-0${index+1}`,token:messageToken(m,index),source:index?'smart':'story',protection:index===0}))};
    const before=structuredClone(data);
    const rows=()=>intimacyRecords(data,chat,'chat','p');
    assert.deepEqual(rows().map(x=>[x.source,x.protection]),[['story',true],['smart',false]]);
    assert.deepEqual(data,before);
    addManualIntimacy(data,'chat','p','2031-02-03');
    assert.deepEqual(rows().map(x=>x.source),['story','smart','manual']);
    chat[0].mes='改写后的剧情。';assert.deepEqual(rows().map(x=>x.source),['smart','manual']);
    removeIntimacyDay(data,chat,'chat','p','2031-02-02');assert.deepEqual(rows().map(x=>x.source),['manual']);
});

test('撤下批量入口，保留手动与孕期入口',async()=>{
    const source=await readFile(new URL('../index.js',import.meta.url),'utf8');
    assert.doesNotMatch(source,/scanIntimacyHistory|commitIntimacyHistory|reviewIntimacyHistory/);
    assert.match(source,/addManualIntimacy/);assert.match(source,/registerPregnancy\(weeks,days\)/);
});

test('回溯记录可见于保留正文的 BBS 折叠楼，只属于确认的楼与候选页',()=>{
 const m={mes:'合成剧情',is_user:false,send_date:'stamp',swipes:['合成剧情','合成剧情'],swipe_id:0};
 const chat=[m],token=historyMessageToken(m,0),oldToken=messageToken(m,0);
 const data={intimacyRecords:[{chat:'chat',persona:'p',date:'2031-02-01',token,source:'story'}]};
 data.pregnancyAttempts=[{chat:'chat',persona:'p',token:oldToken,date:'2031-02-01',conceived:true}];
 m.is_system=true;m.extra={bbs_hidden:true};
 assert.equal(intimacyRecords(data,chat,'chat','p').length,1);
 assert.equal(visibleTokens(chat).size,0,'共享可见 token 不改变，旧判定不能因折叠而复活');
 assert.equal(currentConception(data,chat,'chat','p'),null,'历史补记不激活折叠楼的旧怀孕判定');
 m.swipe_id=1;assert.equal(intimacyRecords(data,chat,'chat','p').length,0,'相同正文的不同候选也不串');
 m.swipe_id=0;assert.equal(intimacyRecords(data,chat,'chat','p').length,1);
 m.mes='改写';assert.equal(intimacyRecords(data,chat,'chat','p').length,0);
 m.mes='合成剧情';m.extra.bbs_omit=true;assert.equal(intimacyRecords(data,chat,'chat','p').length,0);
 m.extra={};assert.equal(intimacyRecords(data,chat,'chat','p').length,0,'普通系统消息不显示历史记录');
});

test('月历手动补记仍按当天判一次，验孕只读且不请求旧楼',()=>{
 for(const probability of [0,1]) {
  const chat=[{mes:'合成旧楼',send_date:'old'}],data={},settings={enabled:true,cycleEnabled:true};
  const cycle={enabled:true,seed:'manual',pregnancy:{enabled:true,mode:'fixed',probability,protection:false}};
  const token=addManualIntimacy(data,'chat','p','2031-02-01');
  assert.equal(judgeIntimacy(data,chat,'chat','p',cycle,settings,{date:'2031-02-01',token,source:'manual'}),true);
  assert.equal(data.pregnancyAttempts.length,1);assert.equal(data.pregnancyAttempts[0].conceived,probability===1);
  const before=structuredClone(data),result=tryManualPregnancy(data,chat,'chat','p',cycle,settings,'2031-02-15',null,'user',{records:intimacyRecords(data,chat,'chat','p')});
  assert.equal(result.conceived,probability===1);assert.deepEqual(data,before);
 }
});

test('已写入的历史来源记录能删除，不复活且不补判',()=>{
 const chat=[{mes:'合成',is_user:false,send_date:'one'}],token=historyMessageToken(chat[0],0);
 const data={intimacyRecords:[{chat:'chat',persona:'p',date:'2031-02-01',token,source:'story'}]};
 const before=structuredClone(data);assert.equal(intimacyRecords(data,chat,'chat','p').length,1);assert.deepEqual(data,before);
 assert.deepEqual(removeIntimacyDay(data,chat,'chat','p','2031-02-01'),[token]);
 assert.equal(intimacyRecords(data,chat,'chat','p').length,0);assert.equal(data.pregnancyAttempts,undefined);
 assert.ok(addManualIntimacy(data,'chat','p','2031-02-01'));assert.equal(intimacyRecords(data,chat,'chat','p').length,1);
});
