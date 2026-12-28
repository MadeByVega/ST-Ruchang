import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine, worldClimateHints, getWeatherPromptView, DEFAULT_WEATHER_TEMPLATE} from '../weather-context.js';
import {simulateWeather} from '../weather.js';
import {addDays} from '../timeline.js';
import {getCycleInfo} from '../cycle.js';

const date='2032-01-31',seed='scene-check',time='12:00';
function scene(text,card='',options={},more={}) {
    return deriveWeatherEngine({messages:[{mes:date+'。\n'+text}],storyDate:date,storyTime:time,seed,card,
        options:{enabled:true,weatherEnabled:true,weatherAuto:true,...options},...more});
}
const expected=(region,fallbackClimate)=>simulateWeather({date,time,seed,location:{region},fallbackClimate,estimate:true});
const first=e=>e.current.regions[0];

test('古代状态栏读取州府，不把远方来信、路名、府邸当作所在地',()=>{
    const entry='一封信从东京送到。\n<status>\n【人在何处】两浙路·杭州·河岸\n</status>';
    const r=first(scene(entry));assert.equal(r.region,'杭州');assert.equal(r.temperature,expected('杭州').temperature);
    assert.equal(first(scene('【人在何处】京畿路·东京开封府·城内')).region,'东京开封府');
    assert.equal(first(scene('【所在地区】江南西路·饶州·客栈')).region,'饶州');
    for(const t of ['【人在何处】王府·书房','【地点】某路·将军府·书房','【人在何处】山寺·正殿','“【人在何处】两浙路·杭州”'])assert.equal(first(scene(t)).region,'',t);
    assert.equal(first(scene(entry,'',{weatherAuto:false})).region,'');
});

test('世界设定中有明确沙漠环境时用干燥气候；换地方不继承，独立开关与手动气候有效',()=>{
    const card='所处环境：远方王都·星泉城，地处沙漠与绿洲交界。';
    const e=scene('他翻开书。',card),r=first(e);
    assert.equal(r.region,'星泉城');assert.equal(r.temperature,expected('星泉城','dry').temperature);
    assert.equal(first(scene('他翻开书。',card,{weatherRegion:false})).temperature,r.temperature);
    assert.equal(first(scene('地点：杭州。',card)).temperature,expected('杭州').temperature);
    assert.equal(first(scene('普通剧情。','人物外表：眼睛如同沙漠中的绿洲。')).region,'');
    assert.equal(first(scene('普通剧情。',card+'\n所处环境：另一城。')).region,'');
    assert.equal(first(scene('普通剧情。',card,{}, {worldClimateHints:worldClimateHints([{content:'星泉城常年寒冷。'}])})).temperature,expected('星泉城','cold').temperature);
    assert.equal(first(scene('普通剧情。',card,{}, {regionManual:{[r.id]:{climate:{type:'hot'}}}})).temperature,expected('星泉城','hot').temperature);
    const explicit=first(scene('室外28.8℃，室内24℃。',card));assert.equal(explicit.temperature,28.8);assert.equal(explicit.indoorTemperature,24);
});

test('原型只借气候，不把出生地、回忆或学校名称当成当前位置',()=>{
    const card='出生于新禾市澄湾（原型为河南）。';
    for(const t of ['屋里很安静。','他想起澄湾的夏天。','她穿着澄湾一中的校服。','走出澄湾县。'])assert.equal(first(scene(t,card)).region,'',t);
    for(const t of ['澄湾的清晨很安静。','他走出澄湾县新建的高铁站。']){
        const r=first(scene(t,card));assert.equal(r.region,'澄湾');
        const borrowed=simulateWeather({date,time,seed,location:{region:'澄湾',climateReference:'河南'},estimate:true});
        assert.equal(r.temperature,borrowed.temperature);assert.equal(r.temperatureMin,borrowed.temperatureMin);
    }
});

test('天候默认说明可见、可改可删；不在自定义模板外暗加异地说明',()=>{
    const weather={regions:[{region:'杭州',weather:'晴',temperature:19},{region:'上海',weather:'大雨',temperature:5}]};
    const view=settings=>getWeatherPromptView({weather,settings},'notice');
    const base=view({});
    assert.equal(base.template,DEFAULT_WEATHER_TEMPLATE);
    assert.match(base.template,/同城.*室温.*异地时.*合理途径/);
    assert.equal(base.actual,base.template.replace('{内容}','当前场景：晴，室外19℃'));
    assert.doesNotMatch(base.actual,/杭州|上海|大雨/);
    const edited='我这里：{内容}。';assert.equal(view({weatherTemplate:edited}).actual,'我这里：当前场景：晴，室外19℃。');
    assert.equal(view({weatherTemplate:'当前天候：{内容}。'}).actual,'当前天候：当前场景：晴，室外19℃。');
    assert.equal(view({weatherTemplate:''}).actual,base.actual);
    assert.equal(view({weatherInject:false}).actual,'');
    weather.regions[0].hasFacts=false;
    assert.equal(view({}).actual,'','旧快照第一行隐藏后不借用另一地点');
});

test('玩家在另一地时不随外派角色切场，状态栏与玩家实际移动仍优先于旧智能结果',()=>{
    const names={user:'青禾',character:'小竹'};
    const run=(lines,smart=[])=>first(scene('', '', {}, {messages:lines.map(mes=>({mes})),names,smart,smartValidated:true}));
    const home='青禾在杭州，小雨，室外12℃。',away='小竹在北京，晴天，室外28℃。';
    const rows=[{region:'北京',weather:'晴',temperature:28},{region:'杭州',weather:'小雨',temperature:12}];
    for(const lines of [[away+home],[home+away],[home,away]]){
        const r=run(lines,[{index:lines.length,weatherRegions:rows}]);
        assert.deepEqual([r.region,r.weather,r.temperature],['杭州','小雨',12]);
    }
    assert.equal(run([home,'他在北京出差。']).region,'杭州');
    assert.equal(run([home,'我到了上海。']).region,'上海');
    assert.equal(run([home+'\nNOW｜成都·书房｜晴'],[{index:1,weatherRegions:rows}]).region,'成都');
});

test('同城不同屋只保留玩家的室温；角色回复中的第二人称与玩家叙述的第一人称一致',()=>{
    const run=(lines,is_user=false,smart=[])=>first(scene('', '', {},{messages:lines.map(mes=>({mes,is_user})),smartValidated:true,smart}));
    const home='我在杭州，窗外小雨，室内22℃。',office='他在杭州的办公室，室内28℃。';
    for(const lines of [[home+office],[office+home],[home,office]]){
        const row=run(lines,true,[{index:lines.length,weatherRegions:[{region:'杭州',indoorTemperature:28}]}]);
        assert.deepEqual([row.region,row.weather,row.indoorTemperature],['杭州','小雨',22]);
    }
    const both='你在杭州，窗外小雨，室内22℃。我在北京，室内28℃。';
    assert.equal(run([both]).region,'杭州');assert.equal(run([both],true).region,'北京');
    assert.equal(run([home,'电话那头他在北京，室外零下5度。']).region,'杭州');
});

test('地区显示开关不改变跨月天气，正常四季与生理周期都以剧情日为准',()=>{
    const card='故事舞台：沐河城。';
    const a=scene('他拿起笔。',card),b=scene('他拿起笔。',card,{weatherRegion:false});
    const cycle={enabled:true,kind:'regular',anchorDate:date,seed,length:28,regularity:'regular',periodLength:5};
    for(let n=0;n<62;n++){
        const day=addDays(date,n),r=a.forDate(day).regions[0],hidden=b.forDate(day).regions[0];
        assert.equal(hidden.region,'沐河城');assert.equal(r.region,'沐河城');assert.ok(r.weather);
        for(const k of ['weather','temperature','temperatureMin','temperatureMax'])assert.equal(r[k],hidden[k]);
        assert.equal(getCycleInfo(cycle,day).day,n%28+1);
    }
    assert.ok(a.forDate('2032-07-12').regions[0].temperature>first(a).temperature);
});
