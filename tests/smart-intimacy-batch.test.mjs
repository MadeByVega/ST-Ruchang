import test from 'node:test';
import assert from 'node:assert/strict';
import * as smart from '../smart.js';

test('日常每轮一次，日期、天候和亲密共用同一请求',async()=>{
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

test('同一次请求分别返回亲密事实与受孕机会，玩家前戏和角色新进展不混淆',async()=>{
    const prompts=[];
    const context={generateRaw:async({prompt})=>{
        prompts.push(prompt);
        return JSON.stringify({events:[],playerIntimacy:{happened:true,protection:'unknown',dream:false,conceptionOpportunity:false},intimacy:{happened:true,protection:'unknown',dream:false,conceptionOpportunity:true}});
    }};
    const result=await smart.recognize(context,{enabled:true,smartEnabled:true},[
        {is_user:true,mes:'玩家先有性亲密。'},
        {is_user:false,mes:'角色段出现新进展。'},
    ],null,null,null,{playerTurn:true});
    assert.equal(prompts.length,1);
    for(const text of ['happened 判断本段是否实际发生性亲密','普通牵手拥抱接吻不计','不能因措施未写明、用了或没用就推断发生了性交','角色回复后才首次明确有受孕机会'])assert.ok(prompts[0].includes(text),text);
    assert.deepEqual(result.playerIntimacy,{happened:true,protection:null,dream:false,conceptionOpportunity:false});
    assert.deepEqual(result.intimacy,{happened:true,protection:null,dream:false,conceptionOpportunity:true});
});

test('历史批次只发送给定片段，严格对应编号和限制',async()=>{
    const prompts=[];
    const context={generateRaw:async({prompt})=>{prompts.push(prompt);return JSON.stringify({items:[{index:0,happened:true,belongs:true,dream:false,protection:'unknown'}]});}};
    const settings={enabled:true,smartEnabled:true,smartInputChars:2000,smartMaxTokens:512};
    const result=await smart.requestIntimacyBatch(context,settings,[{index:0,text:'两人一夜缠绵。'}]);
    assert.equal(result[0].happened,true);assert.equal(result[0].protection,null);
    assert.equal(prompts.length,1);assert.match(prompts[0],/两人一夜缠绵/);
    await assert.rejects(smart.requestIntimacyBatch(context,settings,[{index:0,text:'<draft>不要外发</draft>'}]));
    await assert.rejects(smart.requestIntimacyBatch(context,{...settings,smartInputChars:10},[{index:0,text:'两人一夜缠绵。'}]));
    assert.equal(prompts.length,1);
    for(const payload of [
        {items:[{index:1,happened:true,belongs:true,dream:false,protection:'unknown'}]},
        {items:[{index:0,happened:true,belongs:true,dream:false,protection:'yes',date:'2040-01-01'}]},
        {items:[{index:0,happened:'true',belongs:true,dream:false,protection:'yes'}]},
        {items:[]},
    ]) {
        const bad={generateRaw:async()=>JSON.stringify(payload)};
        await assert.rejects(smart.requestIntimacyBatch(bad,settings,[{index:0,text:'两人一夜缠绵。'}]));
    }
    await assert.rejects(smart.requestIntimacyBatch({generateRaw:async()=>({choices:[{finish_reason:'length',message:{content:'{"items":[]}'}}]})},settings,[{index:0,text:'两人一夜缠绵。'}]));
});
