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
