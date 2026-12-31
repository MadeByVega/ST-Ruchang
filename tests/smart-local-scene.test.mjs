import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,buildSmartStatusRows} from '../smart.js';
import {deriveTimelineWithMessageDates} from '../timeline.js';
import {deriveWeatherEngine,fixedSceneFields,weatherRegionId,getWeatherPromptView} from '../weather-context.js';

const settings={enabled:true,smartEnabled:true,weatherEnabled:true,weatherRegion:false};
const sample=tail=>`<mise-en-scene>\nNOW｜示例城·2031/06/11 18:45·${tail}\nNEXT｜翌日下雪，室外-5℃\n</mise-en-scene>`;
const messages=mes=>[{is_user:true,mes:'继续。'},{is_user:false,mes}];
function view(chat,smart=[],extra={}){
    const t=deriveTimelineWithMessageDates(chat);
    const engine=deriveWeatherEngine({messages:chat,storyDate:t.storyDate,storyTime:t.storyTime,messageDates:t.messageDates,
        seed:'fixture',options:settings,smart,smartValidated:true,...extra});
    return {...t,weather:engine.current};
}
async function simulate(mes,reply,options={}){
    const chat=messages(mes),opts={...settings,...options},before=view(chat);let calls=0,shape,request;
    const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{
        const prompt=body.messages.map(item=>item.content).join('\n');
        calls++;request=prompt;shape=JSON.parse(prompt.split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
        return JSON.stringify(reply);
    }}};
    const openai={createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})};
    const result=await recognize(context,opts,chat,null,openai,null,{playerTurn:true});
    const after=view(chat,[{...result,index:chat.length}]);
    const rows=buildSmartStatusRows({result,before,after,settings:opts,intimacy:result.intimacy?.happened?'recorded':'none'});
    return {calls,result,shape,request,rows,after};
}

test('固定状态栏本地读日期、时间、雨后和有场所标注的室内外温度，旧智能结果也不能覆盖',()=>{
    for(const [tail,sky,out,inside] of [['雨后夜色17℃/温室半开21℃','雨后',17,21],['雨后夜色17℃/车内恒温24℃','雨后',17,24],['雨后夜色室外17℃/室内恒温21℃','雨后',17,21],['小雨 室外-2℃/室内18℃','小雨',-2,18],['晴｜室内21℃｜室外19℃','晴',19,21]]){
        const chat=messages(sample(tail));
        for(const snap of [[],[{index:2,weatherAbsent:1,weatherRegions:[{weather:'雪',temperature:-5,indoorTemperature:15}]}]]){
            const state=view(chat,snap),w=state.weather.regions[0];
            assert.equal(state.storyDate,'2031-06-11');assert.equal(state.storyTime,'18:45');
            assert.deepEqual([w.weather,w.temperature,w.indoorTemperature],[sky,out,inside],tail);
            assert.deepEqual(w.simulated,{weather:false,temperature:false,indoorTemperature:false});
            assert.ok(getWeatherPromptView(state,'notice').actual.includes(sky));
        }
    }
    const m=messages(sample('雨后夜色17℃/车内恒温24℃'));
    const manual=view(m,[],{regionManual:{[weatherRegionId('示例城')]:{weather:{value:'多云'},temperature:{value:15}}}});
    assert.deepEqual([manual.weather.regions[0].weather,manual.weather.regions[0].temperature],['多云',15]);
    assert.equal(fixedSceneFields(sample('阴 17℃/21℃')).indoorTemperature,null,'不把两个无标注温度猜成室内外');
    assert.equal(fixedSceneFields('NEXT｜下雨。\n<GM变量>\nNOW｜示例城·雷雨\n</GM变量>'),null);
});

test('状态栏完整时不问固定字段；保留纪念日、两人亲密判断与措施，摘要标出本地来源',async()=>{
    const mes='他们第一次约会。两位成年主角发生了关系，全程戴套。\n'+sample('雨后夜色17℃/车内恒温24℃');
    const {result,shape,request,calls,rows,after}=await simulate(mes,{storyDate:'2000-01-01',events:[{title:'第一次约会',date:'2031-06-11',type:'first_date'}],
        weatherRegions:[{region:'别处',weather:'雷雨',temperature:33}],intimacy:{happened:true,protection:'yes',dream:false},playerIntimacy:{happened:false}});
    assert.equal(calls,1);assert.deepEqual(Object.keys(shape),['events','intimacy','playerIntimacy']);
    assert.doesNotMatch(request.split('剧情：\n')[0],/storyDate|dateEvidence|weatherRegions|weatherEvidence/);
    assert.equal(result.storyDate,null);assert.deepEqual(result.weatherRegions,[]);
    assert.equal(result.intimacy.happened,true);assert.equal(result.intimacy.protection,true);assert.equal(result.playerIntimacy.happened,false);
    assert.equal(result.events[0].type,'first_date');assert.equal(after.weather.regions[0].weather,'雨后');
    assert.deepEqual(rows.filter(r=>r.status==='local').map(r=>[r.key,r.value]),[['date','6月11日'],['region','1处'],['weather','雨后'],['outdoor','17°'],['indoor','24°']]);
    assert.equal(JSON.stringify(result).includes('fixedScene'),false);
});

test('不完整的状态栏只补缺项，没有固定状态栏时仍能理解自然语言',async()=>{
    const partial=await simulate('室内温度：25℃。\n'+sample('小雨 室外15℃'),{weatherRegions:[{weather:'雪',temperature:-1,indoorTemperature:25}],intimacy:{happened:false}},{calendarEnabled:false});
    assert.deepEqual(partial.shape.weatherRegions,[{indoorTemperature:null}]);assert.equal(partial.shape.events,undefined);
    const toldOff=await simulate('室内温度：25℃。\n'+sample('小雨 室外15℃'),{events:[]},{anniversaries:{enabled:false,mode:'player'}});
    assert.ok('events' in toldOff.shape,'告诉角色关闭不阻断识别记录');
    assert.deepEqual(partial.after.weather.regions.map(r=>[r.weather,r.temperature,r.indoorTemperature]),[['小雨',15,25]]);
    const narrative=await simulate('抬头望去，万里无云。',{weatherRegions:[{weather:'晴',weatherEvidence:'万里无云'}],intimacy:{happened:false}});
    assert.ok('storyDate' in narrative.shape);assert.ok('weatherEvidence' in narrative.shape.weatherRegions[0]);assert.equal(narrative.result.weatherRegions[0].weather,'晴');
});

test('无待判断项目不发空请求，接口失败也不影响固定场景，亲密关闭时不请求该项',async()=>{
    const mes=sample('雨后夜色17℃/室内21℃');
    const only=await simulate(mes,{}, {calendarEnabled:false,intimacyRecord:false});
    assert.equal(only.calls,0);assert.equal(only.result.localOnly,true);assert.equal(only.result.inputChars,0);
    const off=await simulate(mes,{events:[],intimacy:{happened:true}},{intimacyRecord:false});
    assert.deepEqual(Object.keys(off.shape),['events']);assert.equal(off.result.intimacy,undefined);
    let calls=0;const chat=messages(mes);
    await assert.rejects(recognize({mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>{calls++;return 'bad output';}}},settings,chat,null,{createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})}));
    assert.equal(calls,1);const w=view(chat).weather.regions[0];assert.deepEqual([w.weather,w.temperature,w.indoorTemperature],['雨后',17,21]);
});
