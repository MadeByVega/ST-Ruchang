import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView,weatherRegionId,DEFAULT_WEATHER_TEMPLATE} from '../weather-context.js';
import {recognize} from '../smart.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const base={enabled:true,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true,weatherInject:true,weatherMode:'notice'};
const weatherFor=(mes,options={})=>deriveWeatherEngine({messages:[{mes,is_user:false}],storyDate:'2026-01-03',storyTime:'12:00',seed:'region-display',options:{...base,...options}}).current;
const prompt=(weather,settings={})=>getWeatherPromptView({weather,settings:{...base,...settings}},'notice').actual;
const smartOpts={enabled:true,smartEnabled:true,weatherEnabled:true,weatherAuto:true,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true};

test('新旧 weatherRegion 面板都保留真实地区，角色提示只用当前场景和启用的读数',()=>{
    for(const weatherRegion of [false,true]){
        const weather=weatherFor('2026-01-03。地点：北京。天气：雨。室内21℃，室外18℃。',{weatherRegion});
        const r=weather.regions[0];
        assert.deepEqual([r.region,r.weather,r.temperature,r.indoorTemperature],['北京','雨',18,21]);
        const actual=prompt(weather,{weatherRegion});
        assert.match(actual,/当前天候：当前场景：雨，室内21℃ 室外18℃。/);
        assert.doesNotMatch(actual,/北京/);
        assert.equal(getWeatherPromptView({weather,settings:{...base,weatherRegion,weatherTemplate:'我的天候：{内容}。'}},'notice').actual,'我的天候：当前场景：雨，室内21℃ 室外18℃。');
        const offCondition=prompt(weather,{weatherRegion,weatherCondition:false});
        assert.match(offCondition,/当前场景：室内21℃ 室外18℃/);assert.doesNotMatch(offCondition,/北京|雨/);
        const hideOutdoor=prompt(weather,{weatherRegion,weatherTemperature:false});
        assert.match(hideOutdoor,/当前场景：雨，室内21℃。/);assert.doesNotMatch(hideOutdoor,/北京|室外|18℃/);
        const hideIndoor=prompt(weather,{weatherRegion,weatherIndoor:false});
        assert.match(hideIndoor,/当前场景：雨，室外18℃。/);assert.doesNotMatch(hideIndoor,/北京|室内|21℃/);
        const hideTemp=prompt(weather,{weatherRegion,weatherTempEnabled:false});
        assert.equal(hideTemp.includes('℃'),false);assert.match(hideTemp,/当前场景：雨。/);assert.doesNotMatch(hideTemp,/北京/);
        assert.equal(prompt(weather,{weatherRegion,weatherInject:false}),'');
    }
    const bare=weatherFor('2026-01-03。地点：北京。天气：雨。',{weatherRegion:false});
    assert.equal(bare.regions[0].region,'北京');
    assert.equal(prompt(bare,{weatherCondition:false,weatherTemperature:false,weatherIndoor:false}),'','无天气与温度项不单发地名');
    const unknown=prompt(weatherFor('2026-01-03。天气：雨。室外18℃。',{weatherRegion:false}));
    assert.match(unknown,/当前场景：雨，室内\d+℃ 室外18℃。/);assert.doesNotMatch(unknown,/北京|上海|香港/);
    const master=weatherFor('2026-01-03。地点：北京。天气：雨。室内21℃，室外18℃。',{weatherRegion:false,weatherEnabled:false});
    assert.deepEqual(master.regions,[]);assert.equal(prompt(master,{weatherRegion:false}),'');
    assert.equal(getWeatherPromptView({weather:weatherFor('2026-01-03。地点：北京。天气：雨。')},'notice').defaultTemplate,DEFAULT_WEATHER_TEMPLATE);
});

test('校正换地区后旧 weatherRegion=false 仍保留新地区与锁定读数，提示不泄露地名',()=>{
    const id=weatherRegionId('北京');
    const engine=deriveWeatherEngine({messages:[{mes:'2026-01-03。地点：北京。天气：晴。室外10℃。',is_user:false}],storyDate:'2026-01-03',options:{...base,weatherRegion:false},
        regionManual:{[id]:{location:{region:'东京',place:'',room:''},weather:{value:'雪'},temperature:{value:-2},indoorTemperature:{value:22,scene:JSON.stringify([id,'北京','',''])}}}});
    const r=engine.current.regions[0];
    assert.equal(r.region,'东京');assert.equal(r.locks.location,true);assert.equal(r.locks.weather,true);assert.equal(r.weather,'雪');assert.equal(r.temperature,-2);
    const actual=getWeatherPromptView({weather:engine.current,settings:{...base,weatherRegion:false}},'notice').actual;
    assert.match(actual,/当前场景：雪/);assert.doesNotMatch(actual,/东京|北京/);
});

test('固定 NOW 只缺地区且无其他判断时不额外请求，已有其他判断时旧地区开关不阻止补地区',async()=>{
    const fixedNoRegion='<mise-en-scene>\nNOW｜2025年4月2日 9:05，室外晴（18℃），室内21℃\n</mise-en-scene>';
    const dream='<mise-en-scene>\nNOW｜某人梦境·浮岛花园＋2032/4/14 00:12/凌晨/多云（室内18℃ 室外12.5℃）\n</mise-en-scene>';
    for(const weatherRegion of [false,true]){
        for(const mes of [fixedNoRegion,dream]){
            let calls=0;
            const chat=[{is_user:true,mes:'继续。'},{is_user:false,mes}];
            const result=await recognize(withDirectMock({generateRaw:async()=>{calls++;return '{}';}}),{...smartOpts,weatherRegion,calendarEnabled:false,intimacyRecord:false},chat);
            assert.equal(calls,0,mes);assert.equal(result.localOnly,true);assert.equal(result.inputChars,0);
        }
    }
    let request='',calls=0;
    const chat=[{is_user:true,mes:'继续。'},{is_user:false,mes:'我站在北京街头。\n'+fixedNoRegion}];
    const result=await recognize(withDirectMock({generateRaw:async req=>{calls++;request=req.prompt;return JSON.stringify({events:[],weatherRegions:[{region:'北京',weather:null,weatherEvidence:null}]});}}),
        {...smartOpts,weatherRegion:false,calendarEnabled:true,anniversaries:{enabled:true},intimacyRecord:false},chat);
    assert.equal(calls,1);
    const shape=JSON.parse(request.split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
    assert.deepEqual(shape.weatherRegions,[{region:''}]);assert.ok(Array.isArray(shape.events));
    assert.equal(result.weatherRegions[0]?.region,'北京');
    assert.equal(result.weatherRegions.some(r=>r.weather==='雪'),false);
    const partial='<mise-en-scene>\nNOW｜2025年4月2日 9:05，天气：晴\n</mise-en-scene>';
    let partialPrompt='';
    await recognize(withDirectMock({generateRaw:async req=>{partialPrompt=req.prompt;return JSON.stringify({events:[],weatherRegions:[{region:'',temperature:12,indoorTemperature:20}]});}}),
        {...smartOpts,weatherRegion:false,calendarEnabled:false,intimacyRecord:false},[{is_user:true,mes:'继续。'},{is_user:false,mes:partial}]);
    const partialShape=JSON.parse(partialPrompt.split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
    assert.deepEqual(Object.keys(partialShape.weatherRegions[0]),['region','temperature','indoorTemperature']);
    const completeWithRegion='<mise-en-scene>\nNOW｜2025年4月2日 9:05，北京，室外晴（18℃），室内21℃\n</mise-en-scene>';
    let completePrompt='';
    const complete=await recognize(withDirectMock({generateRaw:async req=>{completePrompt=req.prompt;return JSON.stringify({events:[],weatherRegions:[{region:'东京',weather:'雪',temperature:-5,indoorTemperature:9}]});}}),
        {...smartOpts,weatherRegion:true,calendarEnabled:true,anniversaries:{enabled:true},intimacyRecord:false},[{is_user:true,mes:'继续。'},{is_user:false,mes:completeWithRegion}]);
    const completeShape=JSON.parse(completePrompt.split('剧情：\n')[0].trim().split('\n').at(-1).split('：').at(-1));
    assert.equal(completeShape.weatherRegions,undefined);
    assert.deepEqual(complete.weatherRegions,[]);
    const engine=deriveWeatherEngine({messages:[{is_user:true,mes:'继续。'},{is_user:false,mes:completeWithRegion}],storyDate:'2025-04-02',smart:[{...complete,index:2}],smartValidated:true,options:{...base,calendarEnabled:true,anniversaries:{enabled:true},intimacyRecord:false}});
    assert.deepEqual([engine.current.regions[0].region,engine.current.regions[0].weather,engine.current.regions[0].temperature,engine.current.regions[0].indoorTemperature],['北京','晴',18,21]);
});
