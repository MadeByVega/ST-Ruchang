import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,buildSmartStatusRows} from '../smart.js';
import {deriveTimelineWithMessageDates} from '../timeline.js';
import {deriveWeatherEngine,fixedSceneFields,getWeatherPromptView,weatherRegionId} from '../weather-context.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const opts={enabled:true,smartEnabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,calendarEnabled:true,intimacyRecord:false};
const forward='NOW｜2033年2月13日 09:45，香港，室外倒春寒冻雨夹雪（0℃），戏院大堂暖气充足（20℃）。';
const reverse='NOW｜2033年2月13日 09:45，香港，戏院大堂暖气充足（20℃），室外倒春寒冻雨夹雪（0℃）。';
const otherVenue='NOW｜2033年2月13日 09:45，香港，观星阁听雪小筑恒温（20℃），室外倒春寒冻雨夹雪（0℃）。';
const messages=mes=>[{is_user:true,mes:'继续。'},{is_user:false,mes:`<mise-en-scene>\n${mes}\n</mise-en-scene>`}];

function view(chat,smart=[],extra={},settings=opts){
    const t=deriveTimelineWithMessageDates(chat);
    const engine=deriveWeatherEngine({messages:chat,storyDate:t.storyDate,storyTime:t.storyTime,messageDates:t.messageDates,
        seed:'indoor-smart',options:settings,smart,smartValidated:true,...extra});
    return {...t,settings,weather:engine.current,engine,forDate:d=>engine.forDate(d)};
}
async function simulate(chat,reply,settings=opts,scope={playerTurn:true}){
    let calls=0,prompt='';
    const result=await recognize(withDirectMock({generateRaw:async req=>{
        calls++;prompt=req.prompt;
        return typeof reply==='function'?reply(req):JSON.stringify(reply);
    }}),settings,chat,null,null,null,scope);
    const head=prompt.split('剧情：\n')[0];
    const shape=head.trim()?JSON.parse(head.trim().split('\n').at(-1).split('：').at(-1)):{};
    return {result,shape,prompt,head,calls};
}
const scene=s=>s.weather.regions[0];

test('正反顺序与任意新场所都请求需要语义的室内字段，接受原文带单位支持的20并保留明示0',async()=>{
    for(const mes of [forward,reverse,otherVenue]) {
        const chat=messages(mes),fixed=fixedSceneFields(chat[1].mes);
        assert.deepEqual([fixed.date,fixed.region,fixed.weather,fixed.temperature,fixed.indoorTemperature],['2033-02-13','香港','雨夹雪',0,null],mes);
        const before=view(chat);
        assert.deepEqual([scene(before).region,scene(before).weather,scene(before).temperature],[ '香港','雨夹雪',0],mes);
        assert.equal(scene(before).simulated.temperature,false,mes);
        const {result,shape,prompt,head,calls}=await simulate(chat,{events:[],weatherRegions:[{indoorTemperature:20}]});
        assert.equal(calls,1,mes);
        assert.ok(Object.hasOwn(shape.weatherRegions[0],'indoorTemperature'),mes);
        assert.equal(Object.hasOwn(shape.weatherRegions[0],'temperature'),false,mes);
        assert.doesNotMatch(head,/storyDate|dateEvidence/,mes);
        assert.equal(result.weatherRegions[0]?.indoorTemperature,20,mes);
        const after=view(chat,[{...result,index:chat.length}]);
        const r=scene(after);
        assert.deepEqual([r.region,r.weather,r.temperature,r.indoorTemperature],['香港','雨夹雪',0,20],mes);
        assert.equal(r.simulated.indoorTemperature,false,mes);
        assert.equal(r.simulated.temperature,false,mes);
        const day=after.forDate('2033-02-13').regions[0];
        assert.deepEqual([day.region,day.weather,day.temperature,day.indoorTemperature],['香港','雨夹雪',0,20],mes);
        const notice=getWeatherPromptView({weather:after.weather,settings:{...opts,weatherMode:'notice'}},'notice').actual;
        assert.match(notice,/雨夹雪/,mes);assert.match(notice,/室内20℃/,mes);assert.match(notice,/室外0℃/,mes);
        assert.doesNotMatch(notice,/香港/,mes);
        const rows=buildSmartStatusRows({result,before,after,settings:opts});
        for(const [key,value] of [['date','2月13日'],['weather','雨夹雪'],['outdoor','0°'],['indoor','20°']]) {
            const row=rows.find(r=>r.key===key);
            assert.equal(row?.value,value,`${mes} ${key}`);
            assert.notEqual(row?.status,'ignored',`${mes} ${key}`);
        }
        assert.equal(rows.find(r=>r.key==='outdoor')?.status,'local',mes);
        assert.equal(rows.find(r=>r.key==='weather')?.status,'local',mes);
    }
});

test('完整明示双温不空发请求；普通正文与固定栏由原文语义和模型合作识别',async()=>{
    const complete='NOW｜2033年2月13日 09:45，香港，室外雨夹雪（0℃），室内恒温（20℃）。';
    const chat=messages(complete);
    const local=await simulate(chat,{}, {...opts,calendarEnabled:false,intimacyRecord:false});
    assert.equal(local.calls,0);assert.equal(local.result.localOnly,true);assert.equal(local.result.inputChars,0);
    const state=view(chat);
    assert.deepEqual([scene(state).region,scene(state).weather,scene(state).temperature,scene(state).indoorTemperature],['香港','雨夹雪',0,20]);
    assert.deepEqual(scene(state).simulated,{weather:false,temperature:false,indoorTemperature:false});

    const narrative=[{is_user:true,mes:'继续。'},{is_user:false,mes:'她站在香港的观星阁听雪小筑里，暖气充足，室内温度20℃，窗外雨夹雪，室外0℃。'}];
    const {result,calls}=await simulate(narrative,{events:[],weatherRegions:[{region:'香港',weather:'雨夹雪',weatherEvidence:'雨夹雪',temperature:0,indoorTemperature:20}]},{...opts,calendarEnabled:false,intimacyRecord:false});
    assert.equal(calls,1);
    const after=view(narrative,[{...result,index:narrative.length}]);
    assert.deepEqual([scene(after).region,scene(after).weather,scene(after).temperature,scene(after).indoorTemperature],['香港','雨夹雪',0,20]);
});

test('丢掉原文不支持的错误数字，明确区分体温、热饮、水温、设定、出风口、范围和三位数尾数',async()=>{
    for(const [line,wrongReply,check] of [
        [forward,{events:[],weatherRegions:[{indoorTemperature:21}]},a=>{const r=scene(a);assert.equal(r.temperature,0);assert.notEqual(r.indoorTemperature,21);assert.equal(r.simulated.indoorTemperature,true);}],
        [forward,{events:[],weatherRegions:[{indoorTemperature:0}]},a=>{const r=scene(a);assert.equal(r.temperature,0);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，室外雨（7℃），电影放映厅里热饮（42℃）。',{events:[],weatherRegions:[{temperature:42,indoorTemperature:42}]},a=>{const r=scene(a);assert.equal(r.temperature,7);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，厨房烤箱预热到180℃，室外气温9℃。',{events:[],weatherRegions:[{temperature:18,indoorTemperature:18}]},a=>{const r=scene(a);assert.equal(r.temperature,9);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，大厅暖气充足（20-22℃）。',{events:[],weatherRegions:[{temperature:22,indoorTemperature:22}]},a=>{const r=scene(a);assert.equal(r.simulated.temperature,true);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，大厅暖气充足（20~22℃）。',{events:[],weatherRegions:[{indoorTemperature:22}]},a=>{assert.equal(scene(a).simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，大厅暖气充足（20至22℃）。',{events:[],weatherRegions:[{indoorTemperature:22}]},a=>{assert.equal(scene(a).simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，室外（12℃），大厅里是一杯45℃的热水。',{events:[],weatherRegions:[{temperature:12,indoorTemperature:45}]},a=>{const r=scene(a);assert.equal(r.temperature,12);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，室外阴（0℃），大厅中的好友小雪拿着一杯42℃热饮。',{events:[],weatherRegions:[{indoorTemperature:42}]},a=>{const r=scene(a);assert.equal(r.temperature,0);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，室外12℃，室内有一杯温度恰好是45℃的咖啡。',{events:[],weatherRegions:[{temperature:12,indoorTemperature:45}]},a=>{const r=scene(a);assert.equal(r.temperature,12);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，室外（12℃），室内暖气旁；体温37.5℃，空调设定26℃，出风口28℃。',{events:[],weatherRegions:[{temperature:12,indoorTemperature:37.5}]},a=>{const r=scene(a);assert.equal(r.temperature,12);assert.equal(r.simulated.indoorTemperature,true);}],
        ['NOW｜2033年2月13日 09:45，香港，室内恒温（20℃）。',{events:[],weatherRegions:[{temperature:20}]},a=>{const r=scene(a);assert.equal(r.simulated.temperature,true);assert.equal(r.indoorTemperature,20);}],
        ['NOW｜2033年2月13日 09:45，香港，室外雨夹雪（0℃）。',{events:[],weatherRegions:[{indoorTemperature:0}]},a=>{const r=scene(a);assert.equal(r.temperature,0);assert.equal(r.simulated.indoorTemperature,true);}],
    ]) {
        const chat=messages(line),before=view(chat);
        const {result,calls}=await simulate(chat,wrongReply);
        assert.equal(calls,1,line);
        const after=view(chat,[{...result,index:chat.length}]);
        check(after,result,line);
        const rows=buildSmartStatusRows({result,before,after,settings:opts});
        for(const r of rows)if(['weather','outdoor','indoor'].includes(r.key))assert.notEqual(r.status,'ignored',line);
    }
});

test('单有场所弱读数由模型判断归属；模型空答清掉弱室外猜测并标为推算，强明示值仍保留',async()=>{
    const only='NOW｜2033年2月13日 09:45，香港，戏院大堂暖气充足（20℃）。';
    const chat=messages(only),fixed=fixedSceneFields(chat[1].mes);
    assert.equal(fixed.temperature,20);
    assert.equal(fixed.reliable.temperature,false);
    const before=view(chat);
    assert.equal(scene(before).temperature,20);
    const asked=await simulate(chat,{events:[],weatherRegions:[{temperature:null,indoorTemperature:20}]});
    assert.equal(asked.calls,1);
    assert.ok(Object.hasOwn(asked.shape.weatherRegions[0],'temperature'));
    assert.ok(Object.hasOwn(asked.shape.weatherRegions[0],'indoorTemperature'));
    assert.equal(asked.result.weatherRegions[0]?.indoorTemperature,20);
    const resolved=view(chat,[{...asked.result,index:chat.length}]);
    assert.equal(scene(resolved).indoorTemperature,20);
    assert.equal(scene(resolved).simulated.temperature,true);
    assert.equal(scene(resolved).simulated.indoorTemperature,false);
    const blank=await simulate(chat,{events:[],weatherRegions:[{temperature:null,indoorTemperature:null}]});
    assert.equal(blank.calls,1);
    const cleared=view(chat,[{...blank.result,index:chat.length}]);
    assert.equal(scene(cleared).simulated.temperature,false);
    assert.equal(scene(cleared).simulated.indoorTemperature,true);
    const rows=buildSmartStatusRows({result:blank.result,before,after:cleared,settings:opts});
    assert.notEqual(rows.find(r=>r.key==='indoor')?.status,'local');

    const strong='NOW｜2033年2月13日 09:45，香港，室外雨夹雪（0℃），室内恒温（20℃）。';
    const strongChat=messages(strong),strongBefore=view(strongChat);
    const conflict=await simulate(strongChat,{events:[],weatherRegions:[{region:'东京',weather:'雪',temperature:-9,indoorTemperature:9}]}, {...opts,calendarEnabled:false,intimacyRecord:false});
    const afterConflict=view(strongChat,[{...conflict.result,index:strongChat.length}]);
    assert.deepEqual([scene(afterConflict).region,scene(afterConflict).weather,scene(afterConflict).temperature,scene(afterConflict).indoorTemperature],['香港','雨夹雪',0,20]);
    assert.deepEqual(scene(afterConflict).simulated,{weather:false,temperature:false,indoorTemperature:false});
    assert.equal(strongBefore.settings.calendarEnabled,true);
});

test('零下符号、无标注双温、人数/人名/真雨雪与手动校正边界保持',async()=>{
    const cold=fixedSceneFields('NOW｜2033年2月13日 09:45，香港，晴（零下3℃），室内20℃。');
    assert.deepEqual([cold.region,cold.weather,cold.temperature,cold.indoorTemperature],['香港','晴',-3,20]);
    const coldChat=messages('NOW｜2033年2月13日 09:45，香港，晴（零下3℃），室内20℃。');
    const coldState=view(coldChat);
    assert.deepEqual([scene(coldState).temperature,scene(coldState).indoorTemperature],[-3,20]);
    const ambiguous=fixedSceneFields('NOW｜2033年2月13日 09:45，香港，阴（20℃ 10℃）。');
    assert.equal(ambiguous.temperature,null);assert.equal(ambiguous.indoorTemperature,null);
    const legacy=fixedSceneFields('NOW｜香港｜2025/3/14 09:20｜雨夹雪｜室外0℃｜室内20℃');
    assert.deepEqual([legacy.region,legacy.weather,legacy.temperature,legacy.indoorTemperature],['香港','雨夹雪',0,20]);
    for(const tail of ['NEXT','CAL']) {
        const mes=`NOW｜2033年2月13日 09:45，香港，室外雨夹雪（0℃），室内恒温（20℃），${tail}｜北京暴雨`;
        const fixed=fixedSceneFields(mes);
        assert.deepEqual([fixed.region,fixed.weather,fixed.temperature,fixed.indoorTemperature],['香港','雨夹雪',0,20],tail);
    }
    const dream=fixedSceneFields('NOW｜某人梦境·浮岛花园＋2032/4/14 00:12/凌晨/多云（室内18℃ 室外12.5℃）');
    assert.deepEqual([dream.weather,dream.indoorTemperature,dream.temperature],['多云',18,12.5]);

    const snow=[{mes:'2033年2月13日。地点：香港。天气：雨。'},{is_user:true,mes:'继续。'},{mes:'小雪说窗外下着雨夹雪，室外-2℃。'}];
    const snowBefore=view(snow);
    assert.deepEqual([scene(snowBefore).region,scene(snowBefore).weather,scene(snowBefore).temperature],['香港','雨夹雪',-2]);
    const wrong=await simulate(snow,{events:[],weatherRegions:[{region:'香港',weather:'雪',weatherEvidence:'小雪',temperature:-2}]});
    assert.equal(wrong.result.weatherRegions.some(r=>r.weather==='雪'),false);
    const snowAfter=view(snow,[{...wrong.result,index:snow.length}]);
    assert.equal(scene(snowAfter).weather,'雨夹雪');
    const rain=[{mes:'2033年2月13日。地点：香港。天气：雨夹雪。室外0℃。'},{is_user:true,mes:'继续。'},{mes:'小雨走过来，把外套递给他。'}];
    assert.equal(scene(view(rain)).weather,'雨夹雪');

    const id=weatherRegionId('香港');
    const manual=view(messages(forward),[],{regionManual:{[id]:{weather:{value:'晴'},temperature:{value:8},indoorTemperature:{value:24,scene:JSON.stringify([id,'香港','',''])}}}},{...opts});
    const mr=scene(manual);
    assert.deepEqual([mr.weather,mr.temperature,mr.indoorTemperature],['晴',8,24]);
});

test('同一轮当前场景证据可跨无关动作分句，隔离异地地点与电话，保存后回放一致',async()=>{
    const chat=[{is_user:true,mes:'继续。'},{is_user:false,mes:'2033年2月13日。地点：上海。好友小雨的体温38.2℃，她发来雪山的照片。此刻窗外万里无云，室外15℃，室内21℃。'}];
    const reply={events:[],weatherRegions:[{region:'上海',weather:'晴',weatherEvidence:'万里无云',temperature:15,indoorTemperature:21}]};
    const {result,calls}=await simulate(chat,reply,{...opts,calendarEnabled:false,intimacyRecord:false});
    assert.equal(calls,1);
    const before=view(chat),after=view(chat,[{...result,index:chat.length}]);
    assert.deepEqual([scene(after).region,scene(after).weather,scene(after).temperature,scene(after).indoorTemperature],['上海','晴',15,21]);
    assert.deepEqual(scene(after).simulated,{weather:false,temperature:false,indoorTemperature:false});
    assert.match(getWeatherPromptView({weather:after.weather,settings:{...opts,weatherMode:'notice'}},'notice').actual,/晴.*室内21℃.*室外15℃/);
    const saved=JSON.parse(JSON.stringify(result));
    const replayed=view(chat,[{...saved,index:chat.length}]);
    assert.deepEqual([scene(replayed).region,scene(replayed).weather,scene(replayed).temperature,scene(replayed).indoorTemperature],['上海','晴',15,21]);
    const rows=buildSmartStatusRows({result,before,after,settings:opts});
    assert.notEqual(rows.find(r=>r.key==='weather')?.status,'ignored');

    const foreign=[{is_user:true,mes:'继续。'},{is_user:false,mes:'2033年2月13日。地点：上海。她在东京，窗外万里无云，室外15℃，室内21℃。'}];
    const foreignResult=await simulate(foreign,{events:[],weatherRegions:[{region:'上海',weather:'晴',weatherEvidence:'万里无云',temperature:15,indoorTemperature:21}]},opts);
    const fr=foreignResult.result.weatherRegions[0];
    assert.equal(fr.region,'上海');assert.equal(fr.weather,null);assert.equal(fr.temperature,null);assert.equal(fr.indoorTemperature??null,null);

    const phone=[{is_user:true,mes:'继续。'},{is_user:false,mes:'2033年2月13日。地点：上海。窗外万里无云，室外15℃，室内21℃。电话里说东京大雪，零下5℃。'}];
    const phoneResult=await simulate(phone,{events:[],weatherRegions:[{region:'上海',weather:'晴',weatherEvidence:'万里无云',temperature:15,indoorTemperature:21}]},opts);
    const pr=phoneResult.result.weatherRegions[0];
    assert.deepEqual([pr.region,pr.weather,pr.temperature,pr.indoorTemperature],['上海','晴',15,21]);
    const phoneWrong=await simulate(phone,{events:[],weatherRegions:[{region:'上海',weather:'大雪',weatherEvidence:'东京大雪',temperature:-5}]},opts);
    const pw=phoneWrong.result.weatherRegions[0];
    assert.equal(pw.weather,null);assert.equal(pw.temperature??null,null);
});

test('模糊或借名的 NOW 天气交给同轮模型；明确空判断抑制弱识别，未填不冒充否定，标准天气仍保护',async()=>{
    const prefix='NOW｜2033年2月13日 09:45，香港，';
    const cases=[
        ['细雨书屋门口，头顶万里无云，室外20℃。',{weather:'晴',weatherEvidence:'万里无云'},20],
        ['他在哼《大雪纷飞》，门外万里无云。',{weather:'晴',weatherEvidence:'万里无云'},null],
        ['冒险者在暴雨酒吧门口举杯，抬头万里无云。',{weather:'晴',weatherEvidence:'万里无云'},null],
        ['室外先是细雨，没多久云散天晴，室外17℃。',{weather:'晴',weatherEvidence:'云散天晴'},17],
    ];
    for(const [tail,weatherReply,outTemp] of cases){
        const chat=messages(prefix+tail);
        const fixed=fixedSceneFields(chat[1].mes);
        assert.equal(fixed.reliable.weather,false,tail);
        const {result,shape,calls}=await simulate(chat,{events:[],weatherRegions:[weatherReply]},opts);
        assert.equal(calls,1,tail);
        const missing=shape.weatherRegions[0];
        assert.ok(Object.hasOwn(missing,'weather'),tail);
        const after=view(chat,[{...result,index:chat.length}]);
        assert.equal(scene(after).weather,'晴',tail);
        assert.equal(scene(after).simulated.weather,false,tail);
        if(outTemp!==null)assert.equal(scene(after).temperature,outTemp,tail);
        const saved=JSON.parse(JSON.stringify(result));
        assert.equal(scene(view(chat,[{...saved,index:chat.length}])).weather,'晴',tail);
    }
    const weak='NOW｜2033年2月13日 09:45，香港，灯下细雨画廊的招牌很亮。';
    const weakChat=messages(weak);
    const absent=await simulate(weakChat,{events:[],weatherRegions:[{weather:null,weatherEvidence:null}]},opts);
    assert.equal(absent.result.weatherAbsent,2);
    const cleared=view(weakChat,[{...absent.result,index:weakChat.length}]);
    assert.equal(scene(cleared).simulated.weather,true);
    const missing=await simulate(weakChat,{events:[]},{...opts,calendarEnabled:false,intimacyRecord:false});
    assert.equal(missing.result.weatherAbsent,undefined);
    const baseline=view(weakChat);
    assert.equal(scene(baseline).weather,'细雨');
    assert.equal(scene(baseline).simulated.weather,false);
    const wrong=await simulate(weakChat,{events:[],weatherRegions:[{weather:'雪',weatherEvidence:'雪'}]},opts);
    assert.equal(scene(view(weakChat,[{...wrong.result,index:weakChat.length}])).weather,'细雨');

    const standard='NOW｜2033年2月13日 09:45，香港，窗外下着大雨，室外15℃，室内21℃。';
    const standardState=view(messages(standard));
    assert.deepEqual([scene(standardState).weather,scene(standardState).temperature,scene(standardState).indoorTemperature],['大雨',15,21]);
    const standardAsk=await simulate(messages(standard),{events:[]},{...opts,calendarEnabled:false,intimacyRecord:false});
    assert.equal(standardAsk.calls,0);

    const wrongSource=buildSmartStatusRows({result:absent.result,before:view(weakChat),after:cleared,settings:opts});
    assert.notEqual(wrongSource.find(r=>r.key==='weather')?.status,'local');
    assert.notEqual(wrongSource.effectiveRows.find(r=>r.key==='weather')?.source,'fixed');
});

test('普通正文与固定栏区分室内外：温度不再一律当室外，同天已有外温保留，室内实测不双填',async()=>{
    for(const [mes,modelReply,expectRegion] of [
        ['NOW｜2033年2月13日 09:45，香港，室外小雨（7℃），大堂温度20℃。',{weather:'小雨',weatherEvidence:'小雨',temperature:7,indoorTemperature:20},'香港'],
        ['2033年2月13日。地点：上海。室外小雨（7℃），大堂温度20℃。',{region:'上海',weather:'小雨',weatherEvidence:'小雨',temperature:7,indoorTemperature:20},'上海'],
        ['2033年2月13日。地点：上海。前台找来一把椅子。戏院大堂暖气充足（20℃）。',{region:'上海',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:20},'上海'],
        ['2033年2月13日。前台找来一把椅子。戏院大堂暖气充足（20℃）。',{region:'',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:20},''],
    ]){
        const chat=[{is_user:true,mes:'继续。'},{is_user:false,mes}];
        const {result,calls}=await simulate(chat,{events:[],weatherRegions:[modelReply]},opts);
        assert.equal(calls,1,mes);
        const after=view(chat,[{...result,index:chat.length}]);
        const r=scene(after);
        assert.equal(r.region,expectRegion,mes);
        assert.equal(r.indoorTemperature,20,mes);
        assert.equal(r.simulated.indoorTemperature,false,mes);
        if(modelReply.temperature==null){
            assert.equal(r.simulated.temperature,true,mes);
            assert.notEqual(r.temperature,20,mes);
        }else{
            assert.equal(r.temperature,7,mes);
            assert.equal(r.simulated.temperature,false,mes);
        }
        const saved=JSON.parse(JSON.stringify(result));
        const replay=view(chat,[{...saved,index:chat.length}]);
        assert.equal(scene(replay).indoorTemperature,20,mes);
        if(modelReply.temperature!=null)assert.equal(scene(replay).temperature,7,mes);
    }

    const prior={mes:'2033年2月13日。地点：上海。天气：晴。室外18℃。'};
    const sameDay=[prior,{is_user:true,mes:'继续。'},{is_user:false,mes:'地点：上海。前台找来一把椅子。戏院大堂暖气充足（20℃）。'}];
    const sameReply={events:[],weatherRegions:[{region:'上海',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:20}]};
    const sameResp=await simulate(sameDay,sameReply,{...opts,calendarEnabled:false,intimacyRecord:false});
    const sameAfter=view(sameDay,[{...sameResp.result,index:sameDay.length}]);
    assert.deepEqual([scene(sameAfter).region,scene(sameAfter).temperature,scene(sameAfter).indoorTemperature],['上海',18,20]);
    assert.equal(scene(sameAfter).simulated.temperature,false);
    assert.equal(scene(sameAfter).simulated.indoorTemperature,false);

    const emptyReplay=view(sameDay,[{index:3,weatherRegions:[]}]);
    assert.equal(scene(emptyReplay).temperature,18);
    assert.equal(scene(emptyReplay).simulated.indoorTemperature,true);
    const foreignReplay=view(sameDay,[{index:3,weatherRegions:[{region:'东京',temperature:-5,indoorTemperature:9}]}]);
    assert.equal(scene(foreignReplay).region,'上海');
    assert.equal(scene(foreignReplay).temperature,18);
    assert.notEqual(scene(foreignReplay).indoorTemperature,9);
    assert.equal(scene(foreignReplay).simulated.indoorTemperature,true);
    const weakChat=[{is_user:true,mes:'继续。'},{is_user:false,mes:'2033年2月13日。前台找来一把椅子。戏院大堂暖气充足（20℃）。'}];
    assert.equal(scene(view(weakChat,[{index:2,weatherRegions:[]}])).temperature,20);
    assert.equal(scene(view(weakChat,[{index:2,weatherRegions:[{region:'东京',temperature:-5}]}])).temperature,20);
});

test('未开智能保留 beta.2 基础支持并修复室内在前不污染明示室外0；旧回包与开关组合兼容',async()=>{
    for(const mes of [forward,reverse]) {
        const state=view(messages(mes),[],{},{...opts,smartEnabled:false});
        const r=scene(state);
        assert.equal(r.weather,'雨夹雪',mes);
        assert.equal(r.temperature,0,mes);
        assert.equal(r.simulated.temperature,false,mes);
        assert.equal(fixedSceneFields(messages(mes)[1].mes).temperature,0,mes);
    }
    const baseline='NOW｜2033年2月13日 09:45，香港，室外雨夹雪（0℃），室内恒温（20℃）。';
    const baselineState=view(messages(baseline),[],{},{...opts,smartEnabled:false});
    assert.deepEqual([scene(baselineState).temperature,scene(baselineState).indoorTemperature],[0,20]);

    const chat=messages(forward);
    const before=view(chat),replay=view(chat,[{index:2,weatherRegions:[{indoorTemperature:20}]}]);
    assert.deepEqual([scene(replay).region,scene(replay).weather,scene(replay).temperature,scene(replay).indoorTemperature],['香港','雨夹雪',0,20]);
    assert.deepEqual([scene(before).temperature,scene(before).simulated.temperature],[0,false]);

    const settings={...opts,calendarEnabled:false,intimacyRecord:true};
    const {result,shape,calls}=await simulate(chat,{weatherRegions:[{indoorTemperature:20}],intimacy:{happened:false,protection:'unknown',dream:false}},settings);
    assert.equal(calls,1);
    assert.deepEqual(Object.keys(shape),['weatherRegions','intimacy','playerIntimacy']);
    assert.equal(shape.weatherRegions[0].indoorTemperature,null);
    const after=view(chat,[{...result,index:chat.length}],{},settings);
    assert.deepEqual([scene(after).temperature,scene(after).indoorTemperature],[0,20]);
    const failed=await simulate(chat,'fail').catch(e=>e);
    assert.ok(failed instanceof Error);
    const unchanged=view(chat);
    assert.deepEqual([scene(unchanged).weather,scene(unchanged).temperature,scene(unchanged).simulated.indoorTemperature],['雨夹雪',0,true]);
});
