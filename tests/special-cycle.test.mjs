import test from 'node:test';
import assert from 'node:assert/strict';
import { getSpecialProfile, getCycleInfo, pregnancyChance, evaluatePregnancy, buildInjection, getPromptView,
    SPECIAL_PRESETS, CHARACTER_DISCOVERY_TEXTS, CHARACTER_TEMPLATES } from '../cycle.js';
import { cycleSchemeSnapshot, applyCycleSchemeSnapshot } from '../cycle-schemes.js';

const custom = () => ({
    kind:'custom', seed:'custom-seed', enabled:true, mode:'notice',
    anchorDate:'2024-01-01',length:28,periodLength:5,
    specialProfiles:{custom:{anchorDate:'2024-01-10',length:999,stages:[
        {name:'甲段',days:2,description:'甲段描述'}, {name:'乙段',days:3,description:'乙段描述'},
    ]}},
});
const profile = (id, cycle, extra={}) => ({id,name:'同名',available:true,cycle,...extra});
const state = (user, character, extra={}) => ({
    storyDate:'2024-01-10',cycleOwner:'user',settings:{advancedMode:true},cycle:user,
    cycleProfiles:{user:profile('user',user),character:profile('character',character)},...extra,
});

test('自定义周期按各阶段天数滚动，支持起点前日期和下一阶段边界',()=>{
    const c=custom(), p=getSpecialProfile(c);
    assert.equal(p.length,5);assert.equal(p.anchorDate,'2024-01-10');
    p.stages[0].name='改名';assert.equal(c.specialProfiles.custom.stages[0].name,'甲段');
    for(const [date,day,name,phaseDay,nextName,nextDate] of [
        ['2024-01-09',5,'乙段',3,'甲段','2024-01-10'],
        ['2024-01-10',1,'甲段',1,'乙段','2024-01-12'],
        ['2024-01-11',2,'甲段',2,'乙段','2024-01-12'],
        ['2024-01-12',3,'乙段',1,'甲段','2024-01-15'],
        ['2024-01-15',1,'甲段',1,'乙段','2024-01-17'],
    ]){
        const i=getCycleInfo(c,date);
        assert.deepEqual([i.kind,i.phase,i.day,i.phaseName,i.phaseDay,i.nextPhaseName,i.nextPhaseDate],
            ['custom','special',day,name,phaseDay,nextName,nextDate]);
        assert.deepEqual([i.periodStart,i.nextPeriodDate,i.daysUntilNextPeriod,i.ovulationDate],[null,null,null,null]);
    }
    assert.equal(getCycleInfo(c,'invalid'),null);
    c.kind='regular';getCycleInfo(c,'2024-01-10');c.kind='custom';
    assert.equal(getCycleInfo(c,'2024-01-10').phaseName,'甲段');
});

test('自定义周期默认、阶段范围和无起始日的稳定种子',()=>{
    assert.deepEqual(getSpecialProfile({kind:'custom'}).stages,SPECIAL_PRESETS.custom.stages);
    const first=getCycleInfo({kind:'custom',seed:'one'},'2024-05-01');
    assert.deepEqual(getCycleInfo({kind:'custom',seed:'one'},'2024-05-01'),first);
    const c=custom();c.specialProfiles.custom={anchorDate:'2024-02-30',
        stages:Array.from({length:15},(_,i)=>({name:'阶段'+i,days:i===0?0:999,description:'说明'}))};
    const p=getSpecialProfile(c);
    assert.equal(p.anchorDate,null);assert.equal(p.stages.length,12);
    assert.equal(p.stages[0].days,1);assert.equal(p.stages[1].days,365);assert.equal(p.length,1+11*365);
    const starts=new Set(Array.from({length:32},(_,i)=>getCycleInfo({kind:'custom',seed:String(i)},'2024-05-01').day));
    assert.ok(starts.size>1);
});

test('自定义周期孕情优先，固定概率不读取常规阶段权重',()=>{
    const c=custom();c.pregnancy={enabled:true,mode:'phase',probability:0,phaseProbabilities:{ovulation:1}};
    assert.deepEqual(pregnancyChance(c,'2024-01-10'),{phase:null,probability:0});
    assert.equal(evaluatePregnancy(c,{date:'2024-01-10',id:'a'}).conceived,false);
    c.pregnancy.probability=1;
    assert.equal(evaluatePregnancy(c,{date:'2024-01-10',id:'a'}).conceived,true);
    c.pregnancy.conceivedDate='2024-01-10';
    assert.equal(getCycleInfo(c,'2024-01-11').phaseName,'孕期');
    c.postpartumPaused=true;assert.equal(getCycleInfo(c,'2024-01-11').phaseName,'产后');
});

test('双人注入按身份独立，切换编辑对象不改变发送，关闭角色保持旧用户文本',()=>{
    const user=custom(), character={...custom(),specialProfiles:{custom:{anchorDate:'2024-01-10',
        stages:[{name:'角色阶段',days:4,description:'角色感受'}]}}};
    const s=state(user,character);
    const lines=buildInjection(s).split('\n');
    assert.equal(lines.length,2);assert.match(lines[0],/^玩家（同名）：当前阶段：甲段/);
    assert.match(lines[1],/^角色（同名）：当前阶段：角色阶段/);
    assert.doesNotMatch(lines.join(''),/经期|排卵|卵泡|黄体|下次预计/);
    assert.equal(getPromptView(s,'cycle','notice').actual,lines[0]);
    s.cycleOwner='character';assert.equal(buildInjection(s),lines.join('\n'));
    assert.equal(getPromptView(s,'cycle','notice').actual,lines[1]);
    character.mode='player';
    const legacy={storyDate:s.storyDate,settings:{advancedMode:true},cycle:user};
    assert.equal(buildInjection(s),buildInjection(legacy));
    assert.equal(getPromptView({...s,cycleOwner:'user'},'cycle','notice').actual,buildInjection(legacy));
    character.mode='notice';s.cycleProfiles.user.available=false;
    assert.match(buildInjection(s),/^角色（同名）：/);assert.equal(buildInjection(s).split('\n').length,1);
    s.cycleProfiles.character.cycleSharingSuppressed=true;assert.equal(buildInjection(s),'');
    s.cycleProfiles.character.cycleSharingSuppressed=false;s.settings.cycleEnabled=false;
    assert.equal(buildInjection(s),'');
});

test('进阶关闭或缺省只发送用户常规，重新开启恢复自定义和角色',()=>{
    const user=custom(), character=custom(), s=state(user,character);
    s.cycleOwner='character';s.cycle=character;s.settings.advancedMode=false;
    const regular={...user,kind:'regular'};
    const legacy={storyDate:s.storyDate,settings:{},cycle:regular};
    assert.equal(buildInjection(s),buildInjection(legacy));
    assert.equal(getPromptView(s,'cycle','notice').actual,buildInjection(legacy));
    assert.doesNotMatch(buildInjection(s),/甲段|乙段|角色阶段/);
    delete s.settings.advancedMode;assert.equal(buildInjection(s),buildInjection(legacy));
    assert.equal(user.kind,'custom');assert.equal(user.specialProfiles.custom.anchorDate,'2024-01-10');
    s.settings.advancedMode=true;assert.equal(buildInjection(s).split('\n').length,2);
    assert.match(getPromptView(s,'cycle','notice').actual,/甲段/);
});

test('角色关心和孕情发现使用角色模板，保留各自自定义内容',()=>{
    const user={...custom(),mode:'custom',templates:{custom:'用户原模板：{内容}'},
        pregnancy:{enabled:true,conceivedDate:'2024-01-10'},discovery:'partner'};
    const character={...custom(),mode:'care',pregnancy:{enabled:true,conceivedDate:'2024-01-10'},discovery:'partner'};
    const s=state(user,character), lines=buildInjection(s).split('\n');
    assert.match(lines[0],/用户原模板/);
    assert.ok(lines[1].includes(CHARACTER_DISCOVERY_TEXTS.partner));
    assert.ok(lines[1].endsWith(CHARACTER_TEMPLATES.care.split('{内容}')[1]));
    s.cycleOwner='character';assert.equal(getPromptView(s,'cycle','care').defaultTemplate,CHARACTER_TEMPLATES.care);
    character.templates={care:'角色自写：{内容}'};character.discoveryTexts={partner:'角色自写发现'};
    assert.match(buildInjection(s),/角色自写：孕期/);assert.match(buildInjection(s),/角色自写发现/);
    assert.equal(getPromptView(s,'cycle','care').actual,buildInjection(s).split('\n')[1]);
});

test('方案只保存偏好，套用保留目标起始日、孕情和开关，旧方案不删除自定义',()=>{
    const source=custom();source.pregnancy={enabled:true,conceivedDate:'2024-02-01',probability:0.4};
    source.templates={notice:'自定义：{内容}'};
    const snapshot=cycleSchemeSnapshot(source), json=JSON.stringify(snapshot);
    assert.equal(snapshot.kind,'custom');assert.ok(!json.includes('2024-01-10'));assert.ok(!json.includes('2024-02-01'));
    assert.equal(snapshot.specialProfiles.custom.length,5);
    const target=custom();target.enabled=false;target.mode='player';
    target.specialProfiles.custom.anchorDate='2030-02-01';target.pregnancy={enabled:false,conceivedDate:'2029-01-01'};
    applyCycleSchemeSnapshot(target,snapshot);
    assert.equal(target.specialProfiles.custom.anchorDate,'2030-02-01');
    assert.equal(target.pregnancy.conceivedDate,'2029-01-01');assert.equal(target.pregnancy.enabled,false);
    assert.equal(target.enabled,false);assert.equal(target.mode,'player');
    target.specialProfiles.custom.stages[0].name='目标修改';assert.equal(snapshot.specialProfiles.custom.stages[0].name,'甲段');
    applyCycleSchemeSnapshot(target,{length:28});assert.equal(target.kind,'regular');
    assert.equal(target.specialProfiles.custom.anchorDate,'2030-02-01');
});
