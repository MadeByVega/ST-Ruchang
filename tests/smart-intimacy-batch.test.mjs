import test from 'node:test';
import assert from 'node:assert/strict';
import * as smart from '../smart.js';

test('不再提供历史批处理；日常每轮一次，日期、天候和亲密共用同一请求',async()=>{
    assert.equal(Object.hasOwn(smart,'requestIntimacyBatch'),false);
    const prompts=[];
    const context={generateRaw:async({prompt})=>{
        prompts.push(prompt);
        return JSON.stringify({storyDate:'2032-05-03',events:[],weatherRegions:[{region:'雨棠市',weather:'小雨',temperature:12}],intimacy:{happened:false,protection:'unknown',dream:false}});
    }};
    const result=await smart.recognize(context,{enabled:true,smartEnabled:true,weatherEnabled:true,intimacyRecord:true},[
        {mes:'上一轮的文字不再发送。'}, {is_user:true,mes:'我收起画笔。'},
        {mes:'<draft>无关草稿</draft>2032年5月3日。雨棠市，小雨，室外12℃。两人走回家。'},
    ]);
    assert.equal(prompts.length,1);
    assert.doesNotMatch(prompts[0],/上一轮的文字|无关草稿/);
    for(const field of ['storyDate','weatherRegions','intimacy','我收起画笔'])assert.ok(prompts[0].includes(field));
    assert.equal(result.storyDate,'2032-05-03');assert.equal(result.weatherRegions[0].temperature,12);
    assert.equal(result.intimacy.happened,false);
});