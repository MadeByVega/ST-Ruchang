import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize} from '../smart.js';
import {deriveTimeline,smartDateEvidence} from '../timeline.js';

const identity={user:'小满',character:'林乔'};
const settings={enabled:true,smartEnabled:true};
const local=mes=>deriveTimeline([{mes}],null,'manual',null,false,null,identity);
const mockCtx=handler=>({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>handler()}});
const mockOpenAI={createGenerationParameters:(settings,model,type,messages)=>({chat_completion_source:'openai',model:model||'mock-model',messages,stream:true,max_tokens:16})};
const run=(mes,reply)=>recognize(mockCtx(()=>JSON.stringify(reply)),settings,[{mes}],null,mockOpenAI,null,{identity});

test('日期：被否定的日子不是剧情日，同句更正与明确英文日月年可用；保留锁定和防猜年份',async()=>{
    const date='2032-04-05';
    for(const [mes,expected] of [['今天不是2032-04-05。',null],['今天并非2032年4月5日。',null],['今天不是2032-04-05，而是2032-04-06。','2032-04-06'],['5 April 2032, the bell rang.',date],['回忆起 5 April 2032 的事。',null]]){
        assert.equal(local(mes).storyDate,expected,mes);
        assert.equal(smartDateEvidence([{mes}]).date,expected,mes);
        assert.equal((await run(mes,{storyDate:expected||date})).storyDate,expected,mes);
    }
});

test('否定、疑问和回忆不生成初见/约会/交往，明确否定不被错误回包加回；同楼其他事实仍可用',async()=>{
    const date='2030-01-02';
    for(const [line,type] of [['这不是我们的第一次约会。','first_date'],['我们没有开始交往。','relationship'],['这是我们第一次见面吗？','first_meet'],['今天不是我们的纪念日。','anniversary'],['她回忆起两人的第一次约会。','first_date']]){
        const mes=`${date}。${line}`;
        assert.deepEqual(local(mes).events,[],line);
        assert.deepEqual((await run(mes,{events:[{type,title:'合成事件',date}]})).events,[],line);
    }
    const mixed=`${date}。这不是第一次约会。两人正式交往。`;
    assert.deepEqual(local(mixed).events.map(x=>x.type),['relationship']);
    assert.equal(local(`${date}。她想起以前的约会。今天他们确定关系。`).events[0].type,'relationship');
});

test('生日：同楼的往事不抹掉当前生日，允许已知身份过生日，不能为无名人物补归属',async()=>{
    const date='2030-01-10',event={title:'小满的生日',date,type:'birthday'};
    for(const mes of ['回忆到此结束。2030-01-10，今天是小满的生日。','2030-01-10。今天小满过生日。']){
        assert.equal(local(mes).events[0]?.title,event.title);
        const accepted=await run(mes,{storyDate:date,events:[event]});
        assert.equal(accepted.events[0]?.title,event.title);
        assert.equal(accepted.storyDate,date);
    }
    assert.deepEqual((await run('2030-01-10。今天有人过生日。',{events:[event]})).events,[]);
    const mes='回忆到此结束。2030-01-10，今天小满过生日。两人切开了蛋糕。';
    const cake={title:'两人切开蛋糕',date,type:'other'};
    const real=await run(mes,{storyDate:date,events:[event,cake],weatherRegions:[{region:'',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:null}],intimacy:{happened:false,protection:'unknown',dream:false},playerIntimacy:{happened:false,protection:'unknown',dream:false}});
    assert.deepEqual(real.events.map(e=>e.title),[event.title]);assert.equal(real.storyDate,date);
    const milestone={...cake,title:'第一次一起做蛋糕'};
    assert.deepEqual((await run(mes+'这是第一次一起做蛋糕。',{events:[event,milestone]})).events.map(e=>e.title),[event.title,milestone.title]);
});

test('同一个完整返回格式按实际开关包含所有需要的字段；提示中不发送额外身份',async()=>{
    for(const on of [true,false]){
        let calls=0;
        await recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{
            const prompt=body.messages.map(item=>item.content).join('\n');
            calls++;
            const shape=JSON.parse(prompt.split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
            assert.deepEqual(Object.keys(shape),['storyDate','dateEvidence','events',...(on?['weatherRegions','intimacy','playerIntimacy']:[])]);
            if(on)assert.ok(Object.hasOwn(shape.weatherRegions[0],'weatherEvidence'));
            assert.doesNotMatch(prompt,/小满|林乔/);return JSON.stringify(shape);
        }}},{...settings,weatherEnabled:on,intimacyRecord:on},[{is_user:true,mes:'继续。'},{mes:'两人出门。'}],null,mockOpenAI,null,{identity,playerTurn:true});
        assert.equal(calls,1);
    }
});
