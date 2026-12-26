import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize, parseSmartResult } from '../smart.js';

const settings={enabled:true,smartEnabled:true};
const result=async (text,regions,extra={})=>{
    let prompt='';
    const context={generateRaw:async req=>{prompt=req.prompt;return JSON.stringify({
        storyDate:'2026-01-10',events:[{title:'初见',date:'2026-01-09',type:'first_meet'}],weatherRegions:regions,
    });}};
    const data=await recognize(context,{...settings,...extra},[{mes:`2026-01-10。${text} 初次见面。`,is_user:false}],null,null,null,
        {names:['林乔','小满'],identity:{user:'小满',character:'林乔'}});
    return {data,prompt};
};

test('智能天气按地区去重，不发送人物名，温度分室内外',async()=>{
    const {data,prompt}=await result('小满在楼兰·王宫，天气晴，室外-3℃，室内24℃。丁紫棠在玉京·书院，天气阴，室外7℃。',[
        {name:'小满',region:'楼兰',place:'王宫',weather:'晴',temperature:-3,indoorTemperature:24},
        {name:'林乔',region:'楼兰',place:'王宫',weather:'晴',temperature:-3},
        {region:'玉京',place:'书院',weather:'阴',temperature:7},
    ]);
    const instructions=prompt.split('剧情：\n')[0];
    assert.match(instructions,/weatherRegions/);assert.doesNotMatch(instructions,/林乔|小满|weatherPeople|"place"|"room"/);
    assert.deepEqual(data.weatherRegions,[
        {region:'楼兰',place:'王宫',room:'',weather:'晴',temperature:-3,indoorTemperature:24},
        {region:'玉京',place:'书院',room:'',weather:'阴',temperature:7},
    ]);
    assert.equal(data.events[0].type,'first_meet');assert.equal(data.storyDate,'2026-01-10');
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
