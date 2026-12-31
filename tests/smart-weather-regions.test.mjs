import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize, parseSmartResult } from '../smart.js';
import { deriveWeatherEngine, weatherRegionId, getWeatherPromptView } from '../weather-context.js';

const settings={enabled:true,smartEnabled:true};
const result=async (text,regions,extra={})=>{
    let prompt='';
    const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{prompt=body.messages.map(item=>item.content).join('\n');return JSON.stringify({
        storyDate:'2026-01-10',dateEvidence:{kind:'exact',value:'2026年1月10日'},events:[{title:'初见',date:'2026-01-09',type:'first_meet'}],weatherRegions:regions,
    });}}};
    const openai={createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})};
    const data=await recognize(context,{...settings,...extra},[{mes:`2026-01-10。${text} 初次见面。`,is_user:false}],null,openai,null,
        {names:['林乔','小满'],identity:{user:'小满',character:'林乔'}});
    return {data,prompt};
};

test('智能天气优先玩家当前场景，不发送额外人名，温度分室内外',async()=>{
    const {data,prompt}=await result('小满在楼兰·王宫，天气晴，室外-3℃，室内24℃。丁紫棠在玉京·书院，天气阴，室外7℃。',[
        {region:'玉京',place:'书院',weather:'阴',temperature:7},
        {name:'小满',region:'楼兰',place:'王宫',weather:'晴',temperature:-3,indoorTemperature:24},
        {name:'林乔',region:'楼兰',place:'王宫',weather:'晴',temperature:-3},
    ]);
    const instructions=prompt.split('剧情：\n')[0];
    assert.match(instructions,/weatherRegions/);assert.doesNotMatch(instructions,/林乔|小满|weatherPeople|"place"|"room"/);
    assert.match(instructions,/玩家当前场景的一条天候/);
    assert.deepEqual(data.weatherRegions,[
        {region:'楼兰',place:'王宫',room:'',weather:'晴',temperature:-3,indoorTemperature:24},
    ]);
    assert.equal(data.events[0].type,'first_meet');assert.equal(data.storyDate,'2026-01-10');
});

test('时刻、光线和氛围不能填入天气；仍保留同轮地区、温度、日期和事件',async()=>{
    for(const weather of ['傍晚暮色','晨曦微露','夜幕降临','夕阳西下','灯光昏暗','树影斑驳','阴影','雨伞','没有下雨']) {
        const {data,prompt}=await result(`地点：上海｜${weather}｜室外19℃｜室内22℃。`,[{region:'上海',weather,temperature:19,indoorTemperature:22}]);
        assert.deepEqual(data.weatherRegions,[{region:'上海',place:'',room:'',weather:null,temperature:19,indoorTemperature:22}],weather);
        assert.equal(data.storyDate,'2026-01-10');assert.equal(data.events.length,1);
        assert.match(prompt.split('剧情：\n')[0],/时段.*光照.*null/);
    }
});

test('天候只保留有原文依据的天气事实，不猜雨量',async()=>{
    for(const [word,expected] of [['细雨蒙蒙','细雨'],['大雪纷飞','大雪'],['傍晚小雨','小雨'],['暮色中，雷阵雨','雷阵雨'],['沙尘暴','沙尘暴'],['晴转多云','晴转多云'],['雨夹雪','雨夹雪'],['heavy rain','heavy rain']]) {
        const {data}=await result(`地点：上海｜天气：${word}。`,[{region:'上海',weather:word}]);
        assert.equal(data.weatherRegions[0].weather,expected,word);
    }
    const {data}=await result('地点：上海｜细雨蒙蒙。',[{region:'上海',weather:'小雨'}]);
    assert.equal(data.weatherRegions[0].weather,null);
    const guess=await result('地点：上海｜可能下雪。',[{region:'上海',weather:'雪'}]);
    assert.deepEqual(guess.data.weatherRegions,[]);
});

test('旧智能结果按读取时过滤，不覆盖当天已有天气、不改存档，旧人物和地区记录一致',()=>{
    const storyDate='2026-01-10',messages=[{mes:'2026-01-10。玩家在上海。天气：大雪。'},{mes:'地点：上海｜傍晚暮色｜室外-2℃。'}];
    for(const field of ['weatherRegions','weatherPeople']) for(const [raw,expected] of [['傍晚暮色','大雪'],['细雨蒙蒙','细雨']]) {
        const item=Object.freeze({name:'玩家',region:'上海',weather:raw,temperature:-2});
        const smart=[{index:2,[field]:[item]}];
        const engine=deriveWeatherEngine({storyDate,messages,smart,smartValidated:true,names:{user:'玩家'}});
        for(const view of [engine.current,engine.forDate(storyDate)]) {
            assert.equal(view.regions[0].weather,expected);assert.equal(view.regions[0].temperature,-2);
            if(field==='weatherPeople')assert.equal(view.people.find(p=>p.id==='user').weather,expected);
        }
        assert.equal(item.weather,raw);
    }
});

test('只有暮色时与本地模拟一致，手动指定仍优先，角色提示不带气氛修饰',()=>{
    const args={storyDate:'2026-01-10',messages:[{mes:'地点：上海｜傍晚暮色｜室外19℃。'}],smartValidated:true};
    const view=(weather,extra={})=>deriveWeatherEngine({...args,smart:[{index:1,weatherRegions:[{region:'上海',weather}]}],...extra}).current;
    const sky=view('傍晚暮色').regions[0];
    assert.equal(sky.simulated.weather,true);
    assert.equal(sky.weather,deriveWeatherEngine(args).current.regions[0].weather);
    const regionManual={[weatherRegionId('上海')]:{weather:{value:'手填天候'}}};
    assert.equal(view('细雨蒙蒙',{regionManual}).regions[0].weather,'手填天候');
    const text=getWeatherPromptView({weather:view('细雨蒙蒙')},'notice').actual;
    assert.match(text,/细雨/);assert.doesNotMatch(text,/蒙蒙|暮色/);
});

test('电话、回忆、计划和示例不成为当前地区，未知地区可保留明确场景',async()=>{
    const {data}=await result('回忆里在沙城，天气雨。电话里说玉京晴。计划去风城。示例：雪。现在在王宫，室外5℃。',[
        {region:'沙城',weather:'雨'},{region:'玉京',weather:'晴'},{region:'风城'},
        {region:'',place:'王宫',temperature:5},
    ]);
    assert.deepEqual(data.weatherRegions,[{region:'',place:'王宫',room:'',weather:null,temperature:5}]);
});

test('天候关闭时不请求或保留天气，旧人物结果仍可解析',async()=>{
    const {data,prompt}=await result('楼兰下雪。',[{region:'楼兰',weather:'雪'}],{weatherEnabled:false});
    assert.doesNotMatch(prompt,/weatherRegions|weatherPeople/);assert.deepEqual(data.weatherRegions,[]);
    assert.deepEqual(data.weatherPeople,[]);assert.equal(data.events.length,1);
    const old=parseSmartResult('{"weatherPeople":[{"name":"旧档","region":"楼兰"}]}');
    assert.equal(old.weatherPeople[0].name,'旧档');assert.equal(old.weatherRegions,undefined);
});
