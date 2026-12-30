import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,buildSmartStatusRows,smartFailureKind,smartLimits,CUSTOM_PREFIX} from '../smart.js';
import {deriveWeatherEngine} from '../weather-context.js';

const opts={enabled:true,smartEnabled:true};
async function run(mes,raw,scope={}){
    let calls=0;
    try{return await recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>{calls++;return raw;}}},opts,[{mes}],null,{createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})},null,scope);}
    finally{assert.equal(calls,1);}
}
test('已返回的有效事件不按条数或标题字数截掉，摘要统计和实际存档相符',async()=>{
    const events=Array.from({length:12},(_,i)=>({date:'2032-04-05',type:'other',title:'完整的纪念日'.repeat(14)+i}));
    const result=await run('2032-04-05。纪念日。',{events});
    assert.deepEqual(JSON.parse(JSON.stringify(result)).events.map(e=>e.title),events.map(e=>e.title));
    const rows=buildSmartStatusRows({result,before:{events:[]},after:{events:result.events},settings:opts});
    assert.equal(rows.find(r=>r.key==='events').value,'12项');
});

test('一份明确答案外带无关对象或右括号可以读；两份答案、错误包和只有残片不能当成成功',async()=>{
    const data=await run('2032-04-05。','{"note":"说明"}\n{"storyDate":"2032-04-05","events":[]}}');
    assert.equal(data.storyDate,'2032-04-05');assert.equal(data.partial,undefined);
    for(const raw of ['{"events":[]} {"storyDate":null}','{"events":[{"date":"2032-04-05",','{"error":"Bad Gateway"}{"events":[]}'])await assert.rejects(run('合成',raw));
    await assert.rejects(run('合成',{choices:[{finish_reason:'length',message:{content:'{"storyDate":"2032-'}}]}),e=>smartFailureKind(e)==='truncated');
});

test('超限时仅用完整的顶层字段，未完成的亲密判断不算否定，完整外形也须提示部分返回',async()=>{
    const complete={storyDate:'2032-04-05',weatherRegions:[{weather:'晴',weatherEvidence:'万里无云'}],events:[{title:'纪念,日 } 和 {',type:'other',date:'2032-04-05'}]};
    for(const content of [JSON.stringify(complete),JSON.stringify(complete).slice(0,-1)+',"intimacy":{"happened":true,"protection":"un']){
        const data=await run('2032-04-05。万里无云。',{choices:[{finish_reason:'length',message:{content}}]});
        assert.equal(data.partial,true);assert.equal(data.storyDate,'2032-04-05');assert.equal(data.weatherRegions[0].weather,'晴');
        assert.equal(data.events[0].title,complete.events[0].title);assert.deepEqual(data.intimacy,{missing:true});
    }
});

test('独立接口也保留结束原因及已完整返回的字段，默认预算和请求次数不变',async t=>{
    let hits=0;t.mock.method(globalThis,'fetch',async(url,options)=>{
        hits++;assert.equal(JSON.parse(options.body).max_tokens,4096);
        return {ok:true,json:async()=>({choices:[{finish_reason:'length',message:{content:'{"storyDate":"2032-04-05","events":[{"title":"半'}}]})};
    });
    const data=await recognize({},{...opts,smartProfileId:CUSTOM_PREFIX+'test'},[{mes:'2032-04-05。'}],{url:'https://example.invalid',model:'test',key:'synthetic'});
    assert.equal(hits,1);assert.equal(data.partial,true);assert.equal(data.storyDate,'2032-04-05');assert.deepEqual(data.events,[]);
    assert.deepEqual(smartLimits(),{inputChars:20000,maxTokens:4096,timeoutSeconds:180});
});

test('明确天气和同句计划分开；地区句式可变，异地电话与猜测仍不混入',async()=>{
    for(const [mes,region,weather,weatherEvidence,expected] of [
        ['窗外下着小雨，他准备出门。','','小雨','窗外下着小雨','小雨'],
        ['他准备出门，外面下着小雨。','','小雨','外面下着小雨','小雨'],
        ['雨还在下。','上海','雨','雨还在下','雨'],
        ['上海今天下着雨。','上海','雨','上海今天下着雨','雨'],
        ['我这边窗外下着小雨。','窗外','小雨','下着小雨','小雨'],
        ['电话里说，北京下雪。','北京','雪','北京下雪',null],
        ['明天可能晴，预计有微风。','','晴','晴',null],
        ['想起去年，东京大雨。','东京','大雨','大雨',null],
    ]){
        const result=await run(mes,{weatherRegions:[{region,weather,weatherEvidence}]});
        assert.equal(result.weatherRegions[0]?.weather??null,expected,mes);
        if(expected){const w=deriveWeatherEngine({messages:[{mes}],storyDate:'2032-04-05',smartValidated:true,smart:[{...result,index:1}]}).current.regions[0];assert.equal(w.weather,expected);assert.equal(w.simulated.weather,false);}
    }
});

test('明写的日期允许本地格式表以外的原文证据，不能猜年份、无视锁定或引用旧日记',async()=>{
    const storyDate='2032-04-05',value='2032 年 4 月 5 日',reply={storyDate,dateEvidence:{kind:'exact',value}};
    const found=await run('今天是'+value+'。',reply);
    assert.equal(found.storyDate,storyDate);assert.equal(found.absoluteDate,true);
    for(const mes of ['日记里写着'+value+'。','那天并非'+value+'。','明天是'+value+'。','生日：'+value+'。','一切未定。'])assert.equal((await run(mes,reply)).storyDate,null,mes);
    assert.equal((await run(value,reply,{dateContext:{locked:true}})).storyDate,null);
    assert.equal((await run('4 月 5 日。',{storyDate,dateEvidence:{kind:'month_day',value:'4 月 5 日'}})).storyDate,null);
});
