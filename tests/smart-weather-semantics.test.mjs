import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize} from '../smart.js';
import {deriveWeatherEngine,sceneWeatherLabel,weatherRegionId} from '../weather-context.js';

const storyDate='2026-01-10';
const prior={mes:'2026-01-10。玩家在上海。天气：多云。'};
const options={enabled:true,smartEnabled:true};
const scene=(mes)=>({mes:`地点：上海｜${mes}｜室外2℃。`});
const read=(messages,data,extra={})=>deriveWeatherEngine({storyDate,messages,smartValidated:true,
    smart:data?[{...JSON.parse(JSON.stringify(data)),index:messages.length}]:[],...extra}).current.regions[0];
async function simulate(messages,regions,settings={}) {
    let calls=0,prompt='';
    const c={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{calls++;prompt=body.messages.map(item=>item.content).join('\n');return JSON.stringify({weatherRegions:regions,events:[]});}}};
    const openai={createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})};
    const data=await recognize(c,{...options,...settings},messages,null,openai);
    assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(data),/weatherEvidence/);
    return {data,prompt};
}
const pairs=(s)=>s.split(' ').map(x=>x.split('='));
const scenes=[
    ...'傍晚暮色 晨曦微露 日薄西山 夜幕降临 夕阳西下 灯火阑珊 月色朦胧 朝霞满天 暮色四合 夜色如水 天色渐暗 薄暮冥冥 午后斜阳 华灯初上 天光微亮 黄昏 落日余晖 月明星稀 天色昏暗 日落时分'.split(' ').map(x=>[x,null]),
    ...'晴 阴 多云 小雨 中雨 大雨 暴雨 雷阵雨 雨夹雪 大雪 暴风雪 雾 霾 冰雹 沙尘暴 台风 晴转多云 小到中雨 阵雪 冻雨 雷暴'.split(' ').map(x=>[x,x]),
    ...pairs('细雨蒙蒙=细雨 蒙蒙细雨=细雨 细雨绵绵=细雨 小雨淅淅沥沥=小雨 淅淅沥沥的小雨=小雨 毛毛细雨=细雨 大雨倾盆=大雨 倾盆大雨=大雨 瓢泼大雨=大雨 暴雨如注=暴雨 雷雨交加=雷雨 大雪纷飞=大雪 鹅毛大雪=大雪 漫天大雪=大雪 雪花纷飞=雪 飘着小雪=小雪 大雾弥漫=大雾 浓雾笼罩=浓雾 薄雾缭绕=薄雾 雾气弥漫=雾 万里无云=晴 晴空万里=晴 乌云密布=阴 阴云密布=阴 天空晴朗=晴 天色阴沉=阴 阴雨绵绵=阴雨 微风轻拂=微风 狂风呼啸=狂风 风雪交加=风雪'),
    ...pairs('清晨薄雾=薄雾 傍晚小雨=小雨 暮色中，雷阵雨=雷阵雨 傍晚暮色，小雨=小雨 夜间有雾=雾 小雨，暮色渐浓=小雨 晴，夕阳西下=晴 黄昏时分，多云=多云 夜深了，窗外大雪纷飞=大雪 多云转晴=多云转晴 晴间多云=晴间多云 多云转小雨=多云转小雨'),
    ...'雨伞 雨衣 雪白的衬衫 雾气腾腾的浴室 阴影 晴朗的笑容 她叫小雪 小雨走进屋 没有下雨 明天有雨 可能下雪 仿佛要下雨 喜欢雨天 雪白 风铃响起 微凉 闷热 潮湿'.split(' ').map(x=>[x,null]),
];
test('101 组场景在正确语义回包下的合并结果，对照纯本地；不衡量真实模型准确率',async()=>{
    assert.equal(scenes.length,101);
    let localMatches=0;const errors=[];
    for(const [phrase,weather] of scenes){
        const messages=[prior,{mes:'继续。',is_user:true},scene(phrase)];
        const expected=weather||'多云';
        const local=sceneWeatherLabel(read(messages).weather);
        if(local===expected)localMatches++;
        const {data}=await simulate(messages,[{region:'上海',weather,weatherEvidence:weather?phrase:null,temperature:2}]);
        const actual=sceneWeatherLabel(read(messages,data).weather);
        if(actual!==expected)errors.push({phrase,expected,actual,local});
    }
    assert.deepEqual(errors,[]);
    console.log(`同一批合成剧情：纯本地 ${localMatches}/${scenes.length}；给定语义答案后 ${scenes.length-errors.length}/${scenes.length}`);
});

test('语义依据只能来自本轮实际发送的当前场景，不入存档，不改变请求次数',async()=>{
    for(const [line,proof,weather,expected] of [
        ['万里无云','万里无云','晴','晴'],['云层把整片天空都遮住了','云层把整片天空都遮住了','阴','阴'],
        ['傍晚暮色','万里无云','晴',null],['傍晚暮色','傍晚暮色','晴',null],['她收起雨伞','雨伞','雨',null],
        ['他站在阴影里',undefined,'阴',null],['她没有带雨衣',undefined,'雨',null],['她叫小雪','小雪','小雪',null],
        ['没有下雨','没有下雨','雨',null],['窗外万里无云。回忆里乌云密布','乌云密布','阴',null],
    ]){
        const messages=[{mes:'万里无云。'},{is_user:true,mes:'继续。'},{mes:line+'。'}];
        const {data,prompt}=await simulate(messages,[{weather,weatherEvidence:proof}]);
        assert.equal(data.weatherRegions[0]?.weather??null,expected,line);
        assert.match(prompt,/weatherEvidence/);assert.equal(prompt.split('剧情：\n').at(-1),'继续。\n---\n'+line+'。');
    }
});

test('窗外不是地区：保留证据支持的天候，不把它换成新城市或误用另一座城',async()=>{
    const messages=[prior,{is_user:true,mes:'继续。'},{mes:'今天不是2032-04-05，而是2032-04-06。窗外乌云密布。'}];
    const item={region:'窗外',weather:'阴',weatherEvidence:'窗外乌云密布。'};
    const {data}=await simulate(messages,[item]);
    assert.equal(data.weatherRegions[0].region,'');assert.equal(data.weatherRegions[0].weather,'阴');
    const sky=read(messages,data,{storyDate:'2032-04-06'});
    assert.equal(sky.region,'上海');assert.equal(sky.weather,'阴');assert.equal(sky.simulated.weather,false);
    const fromApi=await simulate(messages,[{region:'窗外',weather:'多云',weatherEvidence:'窗外乌云密布',temperature:null,indoorTemperature:null}]);
    assert.equal(fromApi.data.weatherRegions[0].weather,'多云');
    assert.equal(read(messages,fromApi.data,{storyDate:'2032-04-06'}).simulated.weather,false);
    const other=await simulate(messages,[{...item,region:'东京'}]);
    assert.equal(other.data.weatherRegions[0].region,'');assert.equal(other.data.weatherRegions[0].weather,'阴');
    assert.equal(read(messages,other.data,{storyDate:'2032-04-06'}).region,'上海');
    const remote=await simulate([prior,{is_user:true,mes:'继续。'},{mes:'电话里说，东京那边窗外乌云密布。'}],[{...item,region:'东京'}]);
    assert.deepEqual(remote.data.weatherRegions,[]);
});

test('明确无天气只阻止本轮关键词改写，温度、手动校正与未来安排保留，历史回放同样生效',async()=>{
    const messages=[prior,{is_user:true,mes:'（明天下雨）她的代号是大雪。'},scene('小雨')];
    const {data}=await simulate(messages,[{region:'上海',weather:null,temperature:2}]);
    assert.equal(data.weatherAbsent,2);
    const current=read(messages,data);assert.equal(current.weather,'多云');assert.equal(current.temperature,2);
    assert.equal(read(messages,data,{regionManual:{[weatherRegionId('上海')]:{weather:{value:'晴'}}}}).weather,'晴');
    const engine=deriveWeatherEngine({messages,storyDate,smart:[{...data,index:3}],smartValidated:true});
    assert.equal(engine.forDate(storyDate).regions[0].weather,'多云');
    assert.equal(engine.forDate('2026-01-11').regions[0].weather,'雨');
    assert.equal(read(messages).weather,'小雨','智能结果不能污染纯本地缓存');
});

test('缺字段、无效、证据错误、关闭天气、截断都不冒充明确否定；保留旧版的本地接手',async()=>{
    const messages=[prior,{is_user:true,mes:'继续。'},scene('小雨')];
    for(const [regions,settings] of [[undefined],[[]],[[{}]],[[{weather:'傍晚暮色'}]],[[{weather:'晴',weatherEvidence:'虚构依据'}]],[[{weather:null}],{weatherEnabled:false}],[[{weather:null}],{smartInputChars:4}]]){
        const {data}=await simulate(messages,regions,settings);
        assert.equal(data.weatherAbsent,undefined);assert.equal(read(messages,data).weather,'小雨');
    }
    assert.equal(read(messages,{weatherRegions:[{weather:null}]}).weather,'小雨');
});

test('空判断不会让已经停下的雨接着下，也不会重抽原本明确的非雨天气',async()=>{
    for(const [previous,text] of [['大雨','没有下雨'],['小雨','雨停了'],['晴','没有下雨']]){
        const messages=[{mes:`2026-01-10。地点：上海｜天气：${previous}。`},{is_user:true,mes:'继续。'},scene(text)];
        const {data}=await simulate(messages,[{region:'上海',weather:null,weatherEvidence:null}]);
        const sky=read(messages,data).weather;
        if(text==='雨停了')assert.equal(sky,'雨停');
        else if(previous==='晴')assert.equal(sky,'晴');
        else assert.doesNotMatch(sky,/雨/);
    }
});
