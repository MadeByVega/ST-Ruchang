import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {messageToken,intimacyRecords,addManualIntimacy,removeIntimacyDay} from '../intimacy.js';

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

test('宿主不再提供回溯、复查或批量提交入口',async()=>{
    const source=await readFile(new URL('../index.js',import.meta.url),'utf8');
    assert.doesNotMatch(source,/IntimacyHistory|requestIntimacyBatch/);
    assert.match(source,/registerPregnancy\(weeks,days\)/);
});
