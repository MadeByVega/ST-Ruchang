import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveWeatherEngine, sceneWeatherPeople, getWeatherPromptView } from '../weather-context.js';
import { deriveTimeline } from '../timeline.js';

const names={user:'小满',character:'丁紫棠'};
const run=(messages,extra={})=>deriveWeatherEngine({
    messages:messages.map(m=>typeof m==='string'?{mes:m}:m),names,seed:'imperial',
    storyDate:'0214-12-25',storyTime:'00:20',options:{weatherPlace:false},...extra,
});
const by=(engine,id)=>engine.current.people.find(p=>p.id===id);

test('架空府邸结构化地点在场所关闭时仍按剧情日与时刻估算',()=>{
    const e=run(['NOW｜霜松府邸-客厅壁炉旁｜帝国历214年 00:20。']);
    const p=by(e,'character'), view=sceneWeatherPeople(e.current.people);
    assert.equal(e.current.date,'0214-12-25');assert.equal(e.current.time,'00:20');
    assert.equal(p.region,'');assert.equal(p.place,'');assert.equal(p.hasHiddenPlace,true);
    assert.ok(p.simulated.weather);assert.ok(Number.isFinite(p.temperature));
    assert.equal(view[0].weather,view[1].weather);assert.equal(view[0].temperature,view[1].temperature);
    assert.doesNotMatch(JSON.stringify(e.current),/霜松|壁炉/);
    const prompt=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;
    assert.doesNotMatch(prompt,/霜松|壁炉/);
});

test('跨午夜和最新未摘要楼仅沿用可信地点，不搬旧日期时刻',()=>{
    const e=run([
        {mes:'帝国历214年12月24日 23:47，灯亮了。',is_user:true},
        '灯火映着窗。',
        '00:20，两人一起装点树。',
    ],{memoryScene:{index:0,source:'local',text:'日期：0214-12-24\n时间：23:59\n玩家位置：霜松府邸·客厅'},
        locationTail:{index:2,text:'玩家位置：霜松府邸·客厅'}});
    const p=by(e,'user'),q=by(e,'character');
    assert.equal(e.current.time,'00:20');assert.equal(p.region,'');assert.ok(p.simulated.weather);
    assert.equal(q.place,'');assert.equal(p.outdoorGroupId,q.outdoorGroupId);
    assert.equal(sceneWeatherPeople(e.current.people)[0].temperature,sceneWeatherPeople(e.current.people)[1].temperature);
});

test('同楼跨夜结束日优先于尾部旧 GM 日期，保留正文明确天气',()=>{
    const messages=[{mes:'<bbs_start>帝国历214年 12月24日 23:47</bbs_start>\n'+
        '<bbs_end>214/12/25 00:20</bbs_end>\n'+
        '<GM变量>{"世界":{"日期":"帝国历214年12月24日"}}</GM变量>\n'+
        'NOW｜霜松府邸-客厅｜室外下雪。'}];
    const timeline=deriveTimeline(messages);
    assert.equal(timeline.storyDate,'0214-12-25');
    const e=run(messages,{storyDate:timeline.storyDate,storyTime:timeline.storyTime,options:{weatherPlace:true}});
    const p=by(e,'character');
    assert.equal(p.weather,'下雪');assert.equal(p.outdoorSources.weather,'story');
    assert.equal(p.simulated.weather,false);
});

test('古今开放场所链、英文连字符与动作路线边界',()=>{
    for(const location of ['霜松府邸>露台','霜松府邸·北翼','王都·旧港','某城·车站','某城·街道','某城·公园','White-Hall']){
        const p=by(run(['地点：'+location],{options:{weatherPlace:true}}),'character');
        assert.ok(p.place||p.region,location);assert.ok(p.simulated.temperature,location);
    }
    for(const location of ['从霜松府邸前往青石车站','走进霜松府邸','路线：霜松府邸到车站']){
        const p=by(run(['地点：'+location],{options:{weatherPlace:true}}),'character');
        assert.equal(p.place,'',location);assert.equal(p.region,'',location);
    }
});

test('共同动作共享空气但不复制地址，明确异地和手动锁保持独立',()=>{
    const memoryScene={index:0,source:'local',text:'玩家位置：霜松府邸-客厅壁炉旁'};
    for(const text of ['两人一起装点树','丁紫棠站在你身边','他替你扶住梯子']){
        const e=run([{mes:text}],{memoryScene,options:{weatherPlace:true}});
        const a=by(e,'user'),b=by(e,'character'),view=sceneWeatherPeople(e.current.people);
        assert.ok(a.place);assert.equal(b.place,'');assert.equal(a.outdoorGroupId,b.outdoorGroupId,text);
        assert.equal(view[0].temperature,view[1].temperature);
    }
    const separate=run(['小满在霜松府邸。丁紫棠在青石车站。'],{options:{weatherPlace:true}});
    assert.notEqual(by(separate,'user').outdoorGroupId,by(separate,'character').outdoorGroupId);
    const unknown=run(['小满在霜松府邸。'],{options:{weatherPlace:true}});
    assert.equal(by(unknown,'character').outdoorGroupId,null);
    for(const text of ['站在身边','店员站在身边','他通过电话替你指路','丁紫棠没有站在你身边',
        '店员站在门口。他替你扶住梯子。','店员站在门口。两人一起装点树。']){
        const e=run([text],{memoryScene,options:{weatherPlace:true}});
        assert.equal(by(e,'character').outdoorGroupId,null,text);
    }
    const named=run(['店员站在门口。丁紫棠站在你身边。'],{memoryScene,options:{weatherPlace:true}});
    assert.equal(by(named,'user').outdoorGroupId,by(named,'character').outdoorGroupId);
    const locked=run(['两人一起装点树'],{memoryScene,manual:{
        user:{location:{region:'',place:'霜松府邸',room:''},weather:{value:'晴'},temperature:{value:7}},
        character:{location:{region:'',place:'青石车站',room:''},weather:{value:'雨'},temperature:{value:12}},
    }});
    assert.equal(by(locked,'user').temperature,7);assert.equal(by(locked,'character').temperature,12);
    assert.notEqual(by(locked,'user').outdoorGroupId,by(locked,'character').outdoorGroupId);
});

test('番外楼与月历浏览不改变当前场景，关闭天气与位置各自生效',()=>{
    const e=run([{mes:'小满在霜松府邸。'},{mes:'小满在北京。',extra:{bbs_omit:true}}],
        {options:{weatherPlace:true},manual:{user:{temperature:{value:11}}}});
    assert.match(by(e,'user').place,/霜松/);assert.equal(by(e,'user').temperature,11);
    e.forDate('0215-01-01');assert.equal(e.current.date,'0214-12-25');
    const off=run(['NOW｜霜松府邸｜00:20'],{options:{weatherEnabled:false}});
    assert.deepEqual(off.current.people,[]);
    const hidden=run(['NOW｜霜松府邸｜00:20'],{options:{weatherPlace:false,weatherCondition:false,weatherTemperature:true}});
    assert.equal(by(hidden,'character').weather,null);assert.ok(Number.isFinite(by(hidden,'character').temperature));
});
