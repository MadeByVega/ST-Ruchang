import test from 'node:test';
import assert from 'node:assert/strict';
import { getAboSettings, getAboProfile, getSpecialProfile, getCycleInfo, pregnancyChance,
    buildInjection, getPromptView, ABO_PRESETS } from '../cycle.js';

const stages=[
    {name:'首阶段',days:2,description:'首段状态',intensity:'较强'},
    {name:'平稳阶段',days:3,description:'平稳状态',intensity:'较弱'},
];
const cycle=(role='omega')=>({kind:'abo',enabled:true,mode:'notice',seed:'abo-test',
    anchorDate:'2024-01-10',length:28,periodLength:5,
    abo:{role,scent:'松木',mark:'temporary',withPeriod:false,
        profiles:{omega:{anchorDate:'2024-01-10',length:999,stages},alpha:{anchorDate:'2024-02-01',stages}}},
});
const info=(c,d)=>getCycleInfo(c,d);

test('身份默认、独立阶段副本与手填起点优先，推断不写回',()=>{
    assert.equal(getAboSettings({},'user').role,'omega');
    assert.equal(getAboSettings({},'character').role,'alpha');
    assert.equal(ABO_PRESETS.beta.stages.length,0);
    const c=cycle();c.abo.inferredAnchorDate='2024-01-01';
    const p=getAboProfile(c);assert.equal(p.length,5);assert.equal(p.anchorDate,'2024-01-10');
    p.stages[0].name='改名';assert.equal(c.abo.profiles.omega.stages[0].name,'首阶段');
    assert.deepEqual(getSpecialProfile(c,'abo'),getAboProfile(c));
    c.abo.profiles.omega.anchorDate=null;
    assert.equal(getAboProfile(c).anchorDate,null);
    assert.equal(info(c,'2024-01-01').phaseName,'首阶段');
    assert.equal(c.abo.profiles.omega.anchorDate,null);
    delete c.abo.inferredAnchorDate;
    assert.deepEqual(info(c,'2024-01-10'),info(c,'2024-01-10'));
});

test('阶段滚动和抑制剂日期含首日、到期、回退均稳定',()=>{
    const c=cycle();c.abo.suppressant={date:'2024-01-11',days:2};
    const before=info(c,'2024-01-10'), on=info(c,'2024-01-11'), end=info(c,'2024-01-12'), after=info(c,'2024-01-13');
    assert.deepEqual([before.kind,before.phase,before.day,before.phaseDay,before.abo.daysUntil,before.abo.active],
        ['abo','special',1,1,0,true]);
    const current={cycle:c,storyDate:'2024-01-10',settings:{advancedMode:true}};
    assert.equal(getPromptView(current,'cycle','notice').actual,buildInjection(current));
    assert.match(buildInjection(current),/首阶段/);assert.doesNotMatch(buildInjection(current),/还有0天/);
    assert.equal(before.nextPhaseDate,'2024-01-12');
    assert.equal(on.abo.suppressed,true);assert.equal(on.abo.suppressantUntil,'2024-01-12');
    assert.equal(on.abo.intensity,'');assert.equal(on.abo.active,false);
    assert.equal(end.abo.suppressed,true);assert.equal(end.abo.daysUntil,3);
    assert.equal(after.abo.suppressed,false);assert.equal(after.abo.suppressantUntil,null);
    assert.equal(info(c,'2024-01-09').phaseDay,3);
    assert.equal(info(c,'2024-01-15').abo.active,true);
    assert.deepEqual(info(c,'2024-01-11'),on);
    const prompt=buildInjection({cycle:c,storyDate:'2024-01-11',settings:{advancedMode:true}});
    assert.match(prompt,/Omega|信息素/);assert.match(prompt,/抑制剂.*被压低/);
    assert.doesNotMatch(prompt,/较强|首段状态/);
});

test('Beta 无特殊阶段，月经独立开启且与首阶段重合时分别保留',()=>{
    const c=cycle('beta');c.abo.withPeriod=true;
    let i=info(c,'2024-01-10');
    assert.deepEqual(getAboProfile(c),{anchorDate:null,length:0,stages:[]});
    assert.deepEqual([i.phase,i.day,i.nextPhaseDate,i.abo.scent,i.abo.daysUntil],[null,null,null,'',null]);
    assert.equal(i.menstrual.phase,'period');
    c.abo.role='omega';i=info(c,'2024-01-10');
    assert.equal(i.phase,'special');assert.equal(i.menstrual.phase,'period');
    const prompt=buildInjection({cycle:c,storyDate:'2024-01-10',settings:{advancedMode:true}});
    assert.match(prompt,/首阶段/);assert.match(prompt,/经期第1天/);
    c.abo.withPeriod=false;assert.equal(info(c,'2024-01-10').menstrual,null);
    assert.doesNotMatch(buildInjection({cycle:c,storyDate:'2024-01-10',settings:{advancedMode:true}}),/经期/);
});

test('孕期产后暂停阶段，保留身份，ABO怀孕只用固定概率',()=>{
    const c=cycle();c.abo.withPeriod=true;
    c.pregnancy={enabled:true,mode:'phase',probability:0.4,phaseProbabilities:{period:1}};
    assert.deepEqual(pregnancyChance(c,'2024-01-10'),{phase:null,probability:0.4});
    c.pregnancy.conceivedDate='2024-01-10';
    let i=info(c,'2024-01-11');
    assert.equal(i.phase,null);assert.equal(i.abo.role,'omega');assert.equal(i.abo.active,false);assert.equal(i.menstrual,null);
    const prompt=buildInjection({cycle:c,storyDate:'2024-01-11',settings:{advancedMode:true}});
    assert.match(prompt,/孕期/);assert.match(prompt,/Omega/);assert.doesNotMatch(prompt,/首阶段|经期/);
    c.pregnancy={enabled:true,registration:{date:'2024-01-10',days:59}};
    i=info(c,'2024-01-11');
    assert.deepEqual([i.pregnancy.weeks,i.pregnancy.days,i.abo.role,i.abo.active,i.menstrual],[8,4,'omega',false,null]);
    assert.match(buildInjection({cycle:c,storyDate:'2024-01-11',settings:{advancedMode:true}}),/孕期：8周4天/);
    c.postpartumPaused=true;i=info(c,'2024-01-11');
    assert.equal(i.phaseName,'产后');assert.equal(i.abo.active,false);
});

test('双档注入按身份隔离、预览匹配，关闭进阶回到原常规',()=>{
    const user=cycle('omega'),character=cycle('alpha');
    character.abo.scent='雪松';character.templates={care:'角色模板：{内容}'};character.mode='care';
    const state={storyDate:'2024-01-10',settings:{advancedMode:true},cycleOwner:'character',
        cycleProfiles:{user:{name:'甲',cycle:user},character:{name:'乙',cycle:character}}};
    const lines=buildInjection(state).split('\n');
    assert.match(lines[0],/^玩家（甲）：身份：Omega/);assert.match(lines[0],/松木/);
    assert.match(lines[1],/^角色（乙）：角色模板：身份：Alpha/);assert.match(lines[1],/雪松/);
    assert.equal(getPromptView(state,'cycle','care').actual,lines[1]);
    state.cycleOwner='user';assert.equal(getPromptView(state,'cycle','notice').actual,lines[0]);
    state.settings.advancedMode=false;
    assert.doesNotMatch(buildInjection(state),/Alpha|Omega|松木|雪松|首阶段/);
    assert.equal(user.kind,'abo');state.settings.advancedMode=true;assert.equal(buildInjection(state),lines.join('\n'));
    user.enabled=false;assert.equal(buildInjection(state),lines[1]);
});

test('自动规则按身份分别计算长度和首段，手填阶段不受规则改写',()=>{
    const c={kind:'abo',seed:'rules',abo:{role:'omega',autoRules:{
        omega:{length:40,minDays:6,maxDays:8},alpha:{length:200,days:9,minDays:6,maxDays:8},
    },profiles:{omega:{stages:'auto'}}}};
    const omega=getAboProfile(c,'omega'),alpha=getAboProfile(c,'alpha');
    assert.equal(omega.length,40);assert.equal(omega.stages[0].days,6);
    assert.equal(omega.stages[1].days,3);assert.equal(omega.stages[2].days,31);
    assert.equal(alpha.length,200);assert.equal(alpha.stages[0].days,8);
    assert.equal(getAboProfile({abo:{role:'alpha'}},'alpha').stages[0].days,7);
    c.abo.profiles.omega={anchorDate:'2024-01-10',stages};
    assert.deepEqual(getAboProfile(c).stages,stages);assert.equal(getAboProfile(c).length,5);
    assert.deepEqual(c.abo.profiles.omega.stages,stages);
});

test('剧情进行中、已结束、倒计时修正当前轮，日期推进与回退不锁死',()=>{
    const c={kind:'abo',enabled:true,mode:'notice',seed:'observed',abo:{role:'omega',
        storyPhase:{date:'2024-01-10',state:'active',day:10}}};
    const on=info(c,'2024-01-10'),after=info(c,'2024-01-11'),next=info(c,'2024-01-31');
    assert.deepEqual([on.phaseDay,on.abo.firstDays,on.abo.daysUntil,on.abo.active],[10,10,0,true]);
    assert.equal(after.phaseName,getAboProfile(c).stages[1].name);assert.equal(after.phaseDay,1);
    assert.equal(next.phaseDay,1);assert.equal(next.abo.firstDays,5);
    assert.deepEqual(info(c,'2024-01-10'),on);
    const before=info(c,'2024-01-09');
    const noStory=structuredClone(c);delete noStory.abo.storyPhase;
    assert.deepEqual(before,info(noStory,'2024-01-09'));
    c.abo.storyPhase={date:'2024-01-10',state:'ended',anchor:'2024-01-06'};
    const ended=info(c,'2024-01-10');
    assert.deepEqual([ended.phaseName,ended.phaseDay,ended.abo.firstDays,ended.abo.active],
        [getAboProfile(c).stages[1].name,1,4,false]);
    c.abo.storyPhase={date:'2024-01-10',state:'countdown',daysUntil:12};
    assert.equal(info(c,'2024-01-10').abo.daysUntil,12);
    assert.equal(info(c,'2024-01-22').abo.daysUntil,0);
    assert.equal(info(c,'2024-01-22').phaseDay,1);
});

test('手填起点和阶段优先于剧情，抑制与双档预览仍使用当日结果',()=>{
    const user=cycle(),other=cycle('alpha');
    user.abo.storyPhase={date:'2024-01-10',state:'ended',anchor:'2024-01-01'};
    user.abo.suppressant={date:'2024-01-10',days:2};
    const i=info(user,'2024-01-10');
    assert.deepEqual([i.phaseDay,i.abo.firstDays,i.abo.suppressed],[1,2,true]);
    const s={storyDate:'2024-01-10',settings:{advancedMode:true},cycleOwner:'user',
        cycleProfiles:{user:{name:'甲',cycle:user},character:{name:'乙',cycle:other}}};
    assert.equal(getPromptView(s,'cycle','notice').actual,buildInjection(s).split('\n')[0]);
    s.cycleOwner='character';assert.equal(getPromptView(s,'cycle','notice').actual,buildInjection(s).split('\n')[1]);
    user.abo.role='beta';assert.equal(info(user,'2024-01-10').abo.daysUntil,null);
});

test('长倒计时不会绕回首段，校正的首段长度仅影响本轮',()=>{
    const c={kind:'abo',enabled:true,mode:'notice',seed:'bounds',abo:{role:'omega'}};
    const plus=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
    for(const days of [29,30,45,90]) {
        c.abo.storyPhase={date:'2024-01-01',state:'countdown',daysUntil:days};
        const current=info(c,'2024-01-01'),next=info(c,plus('2024-01-01',days));
        assert.equal(current.abo.daysUntil,days);assert.equal(current.abo.active,false);
        assert.notEqual(current.phaseName,getAboProfile(c).stages[0].name);
        assert.deepEqual([next.phaseDay,next.abo.daysUntil,next.abo.active],[1,0,true]);
    }
    c.abo.storyPhase={date:'2024-01-10',state:'ended',anchor:'2024-01-04'};
    assert.equal(info(c,'2024-01-10').abo.firstDays,6);
    const sixth=info(c,'2024-02-08');
    assert.deepEqual([sixth.abo.firstDays,sixth.phaseDay,sixth.abo.active],[5,1,false]);
    assert.equal(sixth.phaseName,getAboProfile(c).stages[1].name);
});
