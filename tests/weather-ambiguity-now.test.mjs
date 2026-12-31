import test from 'node:test';
import assert from 'node:assert/strict';
import {withoutIncidentalSky} from '../weather.js';
import {recognize,buildSmartStatusRows} from '../smart.js';
import {deriveWeatherEngine,fixedSceneFields,getWeatherPromptView} from '../weather-context.js';
import {deriveTimelineWithMessageDates} from '../timeline.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const opts={enabled:true,smartEnabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,calendarEnabled:true,intimacyRecord:false};
const state=(messages,smart=[],extra={})=>{
    const engine=deriveWeatherEngine({messages,storyDate:'2031-06-11',messageDates:messages.map(()=>'2031-06-11'),smart,smartValidated:true,seed:'ambiguity',options:opts,...extra});
    return {weather:engine.current,engine,settings:opts};
};
const region=s=>s.weather.regions[0];

test('人物“小雪/小雨”不冒充降雪，雨天保持原天气且智能错误证据被拒绝',async()=>{
    const prior={mes:'2031年6月11日。地点：上海。天气：小雨。室外15℃。'};
    const personLines=[
        '我和同学小雪约了看电影','我朋友小雪，她也会来','我的同学叫小雪','小雪背着包','小雪挽着同伴',
        '小雪快步跟上','我去接小雪','小雪正拿着票','小雪从车上下来','小雪的同学','和小雪在商场','小雪小姐',
    ];
    for(const text of personLines){
        const messages=[prior,{is_user:true,mes:'继续。'},{mes:text}];
        const local=region(state(messages));
        assert.equal(local.weather,'小雨',text);assert.doesNotMatch(local.weather,/雪/,text);
        assert.equal(withoutIncidentalSky(text).includes('小雪'),false,text);
        let calls=0;
        const result=await recognize(withDirectMock({generateRaw:async()=>{calls++;return JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'雪',weatherEvidence:'小雪'}]});}}),opts,messages,null,null,null,{playerTurn:true});
        assert.equal(calls,1,text);
        assert.equal(result.weatherRegions.some(r=>r.weather==='雪'),false,text);
        const after=region(state(messages,[{...result,index:messages.length}]));
        assert.equal(after.weather,'小雨',text);assert.doesNotMatch(after.weather,/雪/,text);
    }
});

test('同一轮/分句里人物旁的真实天气仍被保留，不受误判影响',async()=>{
    const prior={mes:'2031年6月11日。地点：上海。天气：晴。室外20℃。'};
    for(const [text,expected] of [
        ['小雪说窗外下起了小雨','小雨'],['小雪和同学出门，天空飘着小雪','小雪'],
        ['小雪走来时窗外正下着小雨','小雨'],['天气：小雪','小雪'],
        ['小雪纷飞','小雪'],['小雨淅淅沥沥','小雨'],
    ]){
        const messages=[prior,{is_user:true,mes:'继续。'},{mes:text}];
        const local=region(state(messages));
        assert.equal(local.weather,expected,text);
        assert.match(getWeatherPromptView(state(messages),'notice').actual,new RegExp(expected),text);
    }
    assert.ok(withoutIncidentalSky('明天下小雪').includes('小雪'));
    const seoul=[prior,{is_user:true,mes:'继续。'},{mes:'首尔｜小雪 -2℃'}];
    const r=region(state(seoul));
    assert.deepEqual([r.region,r.weather,r.temperature],['首尔','小雪',-2]);
    const mixed=[prior,{is_user:true,mes:'继续。'},{mes:'小雪说窗外下起了小雨'}];
    const result=await recognize(withDirectMock({generateRaw:async()=>JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'雪',weatherEvidence:'小雪'}]})}),opts,mixed,null,null,null,{playerTurn:true});
    assert.equal(result.weatherRegions.some(x=>x.weather==='雪'),false);
    assert.equal(region(state(mixed,[{...result,index:mixed.length}])).weather,'小雨');
    const good=await recognize(withDirectMock({generateRaw:async()=>JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'小雨',weatherEvidence:'窗外下起了小雨'}]})}),opts,mixed,null,null,null,{playerTurn:true});
    assert.equal(region(state(mixed,[{...good,index:mixed.length}])).weather,'小雨');
});

test('逗号分隔 NOW 完整读取城市、天气、双温，括号标注和复合地点不误当城市',()=>{
    const lines=[
        ['NOW｜2025年4月2日（周三）08:15，香港海边公寓二楼餐室，室外晨雾（18.1℃），室内恒温22℃','香港','雾',18.1,22],
        ['NOW｜2025年4月2日（周三）08:30，香港甲楼，室外春雨（18.1℃），室内恒温22℃','香港','雨',18.1,22],
        ['NOW｜2025年4月2日（周三）09:05，香港铜锣湾商场避雨廊，室外春雨微寒（18.1℃）','香港','雨',18.1,null],
        ['NOW｜2025年4月2日（周三）10:15，铜锣湾商场影厅（甲与小雪在座）与中环会议室（乙在开会），室外春雨薄雾（18.1℃），室内21℃','','雨',18.1,21],
    ];
    for(const [mes,regionName,weather,temp,indoor] of lines){
        const fixed=fixedSceneFields(`<mise-en-scene>\n${mes}\n</mise-en-scene>`);
        assert.deepEqual([fixed.date,fixed.region,fixed.weather,fixed.temperature,fixed.indoorTemperature],['2025-04-02',regionName,weather,temp,indoor],mes);
    }
    const half=lines[1][0].replace(/，/g,',').replace(/（/g,'(').replace(/）/g,')');
    const h=fixedSceneFields(half);
    assert.deepEqual([h.region,h.weather,h.temperature,h.indoorTemperature],['香港','雨',18.1,22]);
    const building=fixedSceneFields('NOW｜2025年4月2日（周三）09:05，铜锣湾商场避雨廊，室外春雨（18.1℃）');
    assert.equal(building.region,'');
});

test('NOW 复合地点承接前文香港，状态栏本地字段完整且不捏造第二座城市',async()=>{
    const prior={mes:'2025年4月2日。地点：香港。天气：晴。'};
    const mes='<mise-en-scene>\nNOW｜2025年4月2日（周三）10:15，铜锣湾商场影厅（甲与小雪在座）与中环会议室（乙在开会），室外春雨薄雾（18.1℃），室内21℃\n</mise-en-scene>';
    const messages=[prior,{is_user:true,mes:'继续。'},{mes}];
    const s=state(messages,[],{storyDate:'2025-04-02',messageDates:['2025-04-02','2025-04-02','2025-04-02']});
    const regions=s.weather.regions;
    assert.equal(regions.length,1);assert.equal(regions[0].region,'香港');
    assert.deepEqual([regions[0].weather,regions[0].temperature,regions[0].indoorTemperature],['雨',18.1,21]);
    const alone=state([{mes}],[],{storyDate:'2025-04-02',messageDates:['2025-04-02']});
    assert.equal(alone.weather.regions[0].region,'');
    const first=`<mise-en-scene>\nNOW｜2025年4月2日（周三）08:15，香港海边公寓二楼餐室，室外晨雾（18.1℃），室内恒温22℃\n</mise-en-scene>`;
    const chat=[{is_user:true,mes:'继续。'},{mes:first}];
    let calls=0;
    const result=await recognize(withDirectMock({generateRaw:async()=>{calls++;return '{}';}}),{...opts,calendarEnabled:false,intimacyRecord:false},chat);
    assert.equal(calls,0);assert.equal(result.localOnly,true);
    const rowState=(smart=[])=>{
        const t=deriveTimelineWithMessageDates(chat);
        const engine=deriveWeatherEngine({messages:chat,storyDate:t.storyDate,storyTime:t.storyTime,messageDates:t.messageDates,smart,smartValidated:true,seed:'ambiguity',options:{...opts,calendarEnabled:false,intimacyRecord:false}});
        return {...t,weather:engine.current,engine,settings:{...opts,calendarEnabled:false,intimacyRecord:false}};
    };
    const before=rowState(),after=rowState([{...result,index:chat.length}]);
    const rows=buildSmartStatusRows({result,before,after,settings:{...opts,calendarEnabled:false,intimacyRecord:false}});
    for(const [key,value] of [['date','4月2日'],['weather','雾'],['outdoor','18°'],['indoor','22°']]){
        const row=rows.find(r=>r.key===key);
        assert.equal(row?.status,'local',key);assert.equal(row?.value,value,key);
    }
    assert.doesNotMatch(getWeatherPromptView(after,'notice').actual,/香港/);
    assert.match(getWeatherPromptView(after,'notice').actual,/当前场景/);
    assert.match(getWeatherPromptView(after,'notice').actual,/雾/);
});

const replayPrior={mes:'1990年3月14日。地点：上海。天气：多云。'};
const replayState=(text,smart=[])=>{
    const messages=[replayPrior,{is_user:true,mes:'继续。'},{mes:text}];
    const engine=deriveWeatherEngine({messages,storyDate:'1990-03-14',messageDates:messages.map(()=>'1990-03-14'),smart,smartValidated:true,seed:'replay',options:opts});
    return {messages,weather:engine.current,engine};
};

test('呼语、转身、昵称和代号都是人名，真天气与同句天气不受影响',async()=>{
    for(const text of ['小雪转身离开。','小雨转过头看他。','小雪转学了。','小雪，等我一下。','请等一下小雪。','老师给妹妹起的昵称是小雪。','助理的代号是小雨。']){
        const r=replayState(text).weather.regions[0];
        assert.equal(r.weather,'多云',text);assert.doesNotMatch(r.weather,/雨|雪/,text);
        const {messages}=replayState(text);
        const result=await recognize(withDirectMock({generateRaw:async()=>JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'雪',weatherEvidence:text.replace(/。$/,'')}]})}),opts,messages,null,null,null,{playerTurn:true});
        assert.equal(result.weatherRegions.some(x=>x.weather==='雪'),false,text);
        assert.equal(replayState(text,[{...result,index:messages.length}]).weather.regions[0].weather,'多云',text);
    }
    const mixed=replayState('小雪转身看见窗外的小雨。').weather.regions[0];
    assert.equal(mixed.weather,'小雨');
});

test('冒雨、有小雨、未停、城市加小雨和落在肩头都识别真实天候',()=>{
    for(const [text,expected] of [
        ['冒着小雨一路跑回来。','小雨'],['有小雨。','小雨'],['外面的小雨还没停。','小雨'],
        ['小雪落在小雨的肩头。','小雪'],['天气：小雪。','小雪'],['小雪纷飞。','小雪'],
        ['窗外飘起了小雪，叫小雨的同学笑了。','小雪'],['下着小雪，小雪快步跟来。','小雪'],
        ['春雨走来时窗外下着小雨。','小雨'],['薄雾走来时窗外下着小雨。','小雨'],
    ]){
        const r=replayState(text).weather.regions[0];
        assert.equal(r.weather,expected,text);
    }
    const hk=replayState('香港小雨，室外18℃。').weather.regions[0];
    assert.deepEqual([hk.region,hk.weather,hk.temperature],['香港','小雨',18]);
    const smartMixed=replayState('窗外飘起了小雪，叫小雨的同学笑了。');
    const rejected=recognize(withDirectMock({generateRaw:async()=>JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'小雨',weatherEvidence:'小雨'}]})}),opts,smartMixed.messages,null,null,null,{playerTurn:true});
    return rejected.then(result=>{
        assert.equal(result.weatherRegions.some(x=>x.weather==='小雨'),false);
        assert.equal(replayState('窗外飘起了小雪，叫小雨的同学笑了。',[{...result,index:smartMixed.messages.length}]).weather.regions[0].weather,'小雪');
    });
});

test('逗号 NOW 的 NEXT/CAL 在字段边界截断，保留香港与温度，非 NOW 地区不截断',()=>{
    for(const tail of ['NEXT','CAL']){
        const mes=`<mise-en-scene>\nNOW｜2025年4月2日 9:05，香港，室外晴（18℃），室内21℃，${tail}｜北京暴雨\n</mise-en-scene>`;
        const fixed=fixedSceneFields(mes);
        assert.deepEqual([fixed.date,fixed.region,fixed.weather,fixed.temperature,fixed.indoorTemperature],['2025-04-02','香港','晴',18,21],tail);
        const s=state([replayPrior,{is_user:true,mes:'继续。'},{mes}],[]);
        const r=s.weather.regions[0];
        assert.deepEqual([r.region,r.weather,r.temperature,r.indoorTemperature],['香港','晴',18,21],tail);
    }
    for(const [text,region] of [['1990年3月14日。地点：上海市。天气：晴。','上海市'],['1990年3月14日。地点：北京城。天气：晴。','北京城'],['1990年3月14日。地点：南京都。天气：晴。','南京都'],['1990年3月14日。地点：首尔市。天气：晴。','首尔市']]){
        const engine=deriveWeatherEngine({messages:[{mes:text}],storyDate:'1990-03-14',seed:'city',options:opts});
        assert.equal(engine.current.regions[0].region,region,text);
    }
});

test('已知城市后的多层街巷建筑和方位长地址只取城市，不截断正常地区名',()=>{
    const cases=[
        ['NOW｜2025年4月2日（周三）09:05，香港铜锣湾示例街星光广场戏院避雨廊下，室外春雨微寒（18.1℃）','香港','雨',18.1],
        ['NOW｜2025年4月2日（周三）09:05，香港铜锣湾某处写字楼底层防雨长廊门前，室外春雨微寒（18.1℃）','香港','雨',18.1],
        ['NOW｜2025年4月2日（周三）09:05，香港铜锣湾某处写字楼地下车库入口，室外多云（17℃）','香港','多云',17],
        ['NOW｜2025年4月2日（周三）09:05，北京朝阳区三里屯某商场三楼写字楼入口，室外晴（18℃）','北京','晴',18],
        ['NOW｜2025年4月2日（周三）09:05，上海浦东新区某广场写字楼地下入口，室外晴（18℃）','上海','晴',18],
        ['NOW｜2025年4月2日（周三）09:05，南京新街口某商场五楼戏院门口，室外晴（18℃）','南京','晴',18],
        ['NOW｜2025年4月2日（周三）09:05，首尔明洞某大厦地下街入口，室外晴（18℃）','首尔','晴',18],
        ['NOW｜2025年4月2日（周三）09:05，东京新宿站西口写字楼门前，室外晴（18℃）','东京','晴',18],
        ['NOW｜2025年4月2日（周三）09:05，香港铜锣湾示例街星光广场戏院外侧，室外多云（17℃）','香港','多云',17],
        ['NOW｜2025年4月2日（周三）09:05，广州天河某购物中心四楼影院旁通道，室外晴（18℃）','广州','晴',18],
    ];
    for(const [mes,city,weather,temp] of cases){
        const fixed=fixedSceneFields(mes);
        assert.deepEqual([fixed.region,fixed.weather,fixed.temperature],[city,weather,temp],mes);
        const engine=deriveWeatherEngine({messages:[{mes}],storyDate:'2025-04-02',options:opts});
        assert.equal(engine.current.regions.length,1,mes);
        assert.equal(engine.current.regions[0].region,city,mes);
        assert.equal(engine.current.regions[0].weather,weather,mes);
        assert.equal(engine.current.regions[0].temperature,temp,mes);
    }
});

test('香港长地址后的无城市同城并行 NOW 延续香港，纯地标与智能结果不另造地区',()=>{
    const first='<mise-en-scene>\nNOW｜2025年4月2日（周三）09:05，香港铜锣湾某处写字楼底层防雨长廊门前，室外春雨微寒（18.1℃）\n</mise-en-scene>';
    const second='<mise-en-scene>\nNOW｜2025年4月2日（周三）10:15，铜锣湾商场影厅（甲与小雪在座）与中环会议室（乙在开会），室外春雨薄雾（18.1℃），室内21℃\n</mise-en-scene>';
    const messages=[{is_user:true,mes:'继续。'},{is_user:false,mes:first},{is_user:true,mes:'换个地方。'},{is_user:false,mes:second}];
    const engine=deriveWeatherEngine({messages,storyDate:'2025-04-02',messageDates:messages.map(()=>'2025-04-02'),smart:[{index:4,weatherRegions:[{region:'香港铜锣湾另一处写字楼入口',weather:'雨',temperature:18.1}]}],smartValidated:true,seed:'long-address',options:opts});
    const regions=engine.current.regions;
    assert.equal(regions.length,1);
    assert.equal(regions[0].region,'香港');
    assert.deepEqual([regions[0].weather,regions[0].temperature,regions[0].indoorTemperature],['雨',18.1,21]);
    const alone=deriveWeatherEngine({messages:[{mes:'NOW｜2025年4月2日（周三）10:15，铜锣湾某处写字楼底层防雨长廊门前，室外春雨微寒（18.1℃）'}],storyDate:'2025-04-02',seed:'landmark',options:opts});
    assert.equal(alone.current.regions.length,1);assert.equal(alone.current.regions[0].region,'');
    const repeat=deriveWeatherEngine({messages,storyDate:'2025-04-02',messageDates:messages.map(()=>'2025-04-02'),smartValidated:true,seed:'long-address-repeat',options:opts});
    assert.equal(repeat.current.regions[0].region,'香港');assert.equal(repeat.forDate('2025-04-02').regions[0].region,'香港');
});

test('“有”不自动等于天气，呼语和人物动作在本地与智能回包里都不冒充降水，固定 NOW 仍优先',async()=>{
    for(const text of ['还有小雪一起去。','今天到场的有小雨和两位同学。','小雪，快过来。','小雨，别走。','小雪一转身就走了。']){
        const r=replayState(text).weather.regions[0];
        assert.equal(r.weather,'多云',text);assert.doesNotMatch(r.weather,/雨|雪/,text);
        const {messages}=replayState(text);
        const result=await recognize(withDirectMock({generateRaw:async()=>JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'雪',weatherEvidence:text.replace(/。$/,'')}]})}),opts,messages,null,null,null,{playerTurn:true});
        assert.equal(result.weatherRegions.some(x=>x.weather==='雪'),false,text);
        assert.equal(replayState(text,[{...result,index:messages.length}]).weather.regions[0].weather,'多云',text);
    }
    for(const [text,expected] of [['天气有小雨。','小雨'],['今天有小雪。','小雪'],['小雨渐停。','小雨']]){
        assert.equal(replayState(text).weather.regions[0].weather,expected,text);
    }
    const fixed='<mise-en-scene>\nNOW｜2025年4月2日（周三）09:05，香港铜锣湾示例街星光广场戏院避雨廊下，室外春雨微寒（18.1℃）\n</mise-en-scene>';
    const messages=[replayPrior,{is_user:true,mes:'继续。'},{is_user:false,mes:'小雪，快过来。\n'+fixed}];
    const engine=deriveWeatherEngine({messages,storyDate:'2025-04-02',messageDates:['2025-04-02','2025-04-02','2025-04-02'],seed:'fixed-priority',options:opts});
    const r=engine.current.regions[0];
    assert.deepEqual([r.region,r.weather,r.temperature],['香港','雨',18.1]);
});

test('人物称谓与“有+人物+伴随动作”优先于有/停字面词根，真实天气仍保留且智能错误回包被拒绝',async()=>{
    const personLines=[
        '今天有小雪陪我去看电影。','朋友小雪停了下来。','今天有小雨陪着我。','朋友小雪停了一下。',
        '有小雪在身边。','小雪停下来向我挥手。','今天有小雪和小雨参加活动。','有个人陪着小雨。',
    ];
    for(const text of personLines){
        const r=replayState(text).weather.regions[0];
        assert.equal(r.weather,'多云',text);assert.doesNotMatch(r.weather,/雨|雪/,text);
        const {messages}=replayState(text);
        const result=await recognize(withDirectMock({generateRaw:async()=>JSON.stringify({events:[],weatherRegions:[{region:'上海',weather:'雪',weatherEvidence:text.replace(/。$/,'')}]})}),opts,messages,null,null,null,{playerTurn:true});
        assert.equal(result.weatherRegions.some(x=>/雨|雪/.test(x.weather||'')),false,text);
        assert.equal(replayState(text,[{...result,index:messages.length}]).weather.regions[0].weather,'多云',text);
    }
    for(const [text,expected] of [
        ['今天有小雪。','小雪'],['窗外的小雪停了。','小雪'],['窗外的小雪还没停。','小雪'],['天气：小雨。','小雨'],
        ['小雪落在小雨的肩头。','小雪'],['小雪看见外面下起了小雨。','小雨'],['有小雨。','小雨'],['天气有小雨。','小雨'],
    ])assert.equal(replayState(text).weather.regions[0].weather,expected,text);
});
