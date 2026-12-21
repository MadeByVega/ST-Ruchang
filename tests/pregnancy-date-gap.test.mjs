import test from 'node:test';
import assert from 'node:assert/strict';
import { getCycleInfo, buildInjection, getPromptView, DEFAULT_PREGNANCY_DESCRIPTIONS } from '../cycle.js';

const cycle = pregnancy => ({ enabled:true, mode:'notice', seed:'gap', anchorDate:'2026-01-01',
    pregnancy:{enabled:true,...pregnancy} });
const info = (pregnancy, date=null) => getCycleInfo(cycle(pregnancy),date);

test('无完整剧情日保留登记孕龄，只推进至可信的最近日期',()=>{
    const record={registration:{date:'2026-01-01',days:59},lastKnownDate:'2026-01-10'};
    const result=info(record);
    assert.equal(result.date,null);assert.equal(result.phase,null);
    assert.equal(result.pregnancy.lastKnown,true);assert.equal(result.pregnancy.lastKnownDate,'2026-01-10');
    assert.deepEqual([result.pregnancy.weeks,result.pregnancy.days],[9,5]);
    assert.equal(result.pregnancy.description,DEFAULT_PREGNANCY_DESCRIPTIONS.early);
    for(const lastKnownDate of [null,'invalid','2025-12-31','2026-02-30']) {
        const p=info({...record,lastKnownDate}).pregnancy;
        assert.deepEqual([p.weeks,p.days,p.lastKnownDate],[8,3,'2026-01-01']);
    }
    const current=info(record,'2026-01-03').pregnancy;
    assert.deepEqual([current.weeks,current.days],[8,5]);assert.notEqual(current.lastKnown,true);
    const previous=info(record,'2025-12-31').pregnancy;
    assert.deepEqual([previous.weeks,previous.days],[8,2]);
    assert.equal(info(record,'2025-11-01'),null);
});

test('无日期的约孕月和明确剧情孕龄保留精度，未定孕龄不推算',()=>{
    const months={registration:{ageKind:'approximate',date:'2026-01-01',months:4},lastKnownDate:'2026-02-10'};
    const p=info(months).pregnancy;
    assert.equal(p.ageKind,'approximate');assert.equal(p.displayMonths,5);assert.equal(p.weeks,null);
    assert.equal(p.dueDate,null);assert.equal(p.lastKnown,true);
    assert.equal(info({...months,lastKnownDate:null}).pregnancy.displayMonths,4);
    const story={story:{ageKind:'exact',days:59,date:null},lastKnownDate:'2026-02-10'};
    const explicit=info(story).pregnancy;
    assert.deepEqual([explicit.weeks,explicit.days,explicit.dueDate],[8,3,null]);assert.notEqual(explicit.lastKnown,true);
    assert.match(buildInjection({cycle:cycle(story),storyDate:null,settings:{}}),/孕期：8周3天/);
    const dated=info({story:{ageKind:'exact',days:59,date:'2026-01-01'},lastKnownDate:'2026-01-10'}).pregnancy;
    assert.deepEqual([dated.weeks,dated.days,dated.lastKnownDate],[9,5,'2026-01-10']);
    const confirmed=info({conceivedDate:'2026-01-01',lastKnownDate:'2026-01-10'}).pregnancy;
    assert.deepEqual([confirmed.weeks,confirmed.days,confirmed.lastKnownDate],[3,2,'2026-01-10']);
    const unknown=info({conceivedDate:'2026-01-01',lastKnownDate:'2025-12-31'}).pregnancy;
    assert.equal(unknown.ageKind,'unknown');assert.equal(unknown.weeks,null);assert.equal(unknown.dueDate,null);
    assert.equal(info({}),null);
});

test('日期缺口只告知已孕，不发送旧孕龄或新反应，恢复日期后照常发送',()=>{
    const c=cycle({registration:{date:'2026-01-01',days:59},lastKnownDate:'2026-01-10'});
    const s={cycle:c,storyDate:null,settings:{}};
    assert.equal(buildInjection(s),'已怀孕');assert.equal(getPromptView(s,'cycle','notice').actual,'已怀孕');
    c.templates={notice:'记录：{内容}'};assert.equal(buildInjection(s),'记录：已怀孕');
    s.storyDate='2026-01-10';assert.match(buildInjection(s),/孕期：9周5天/);
    s.storyDate=null;c.mode='player';assert.equal(buildInjection(s),'');
    c.mode='notice';c.pregnancy.enabled=false;assert.equal(buildInjection(s),'');
    c.pregnancy.enabled=true;c.postpartumPaused=true;assert.equal(getCycleInfo(c,null).phaseName,'产后');
    c.enabled=false;assert.equal(getCycleInfo(c,null),null);
});

test('无完整日期的旧楼孕龄只作历史展示，当前楼明确孕龄仍按原逻辑告知',()=>{
    const story={ageKind:'exact',days:59,date:null,historical:true};
    const c=cycle({story,lastKnownDate:'2026-02-10'}), state={cycle:c,storyDate:null,settings:{}};
    const p=getCycleInfo(c,null).pregnancy;
    assert.deepEqual([p.weeks,p.days,p.dueDate,p.lastKnownDate],[8,3,null,null]);
    assert.equal(p.lastKnown,true);assert.equal(buildInjection(state),'已怀孕');
    assert.equal(getPromptView(state,'cycle','notice').actual,'已怀孕');
    story.historical=false;
    assert.notEqual(getCycleInfo(c,null).pregnancy.lastKnown,true);
    assert.match(buildInjection(state),/孕期：8周3天/);
    story.historical=true;story.ageKind='unknown';story.days=null;
    assert.equal(buildInjection(state),'已怀孕');
});

test('双档各自使用最近确认日期，未孕周期不补日期',()=>{
    const user=cycle({registration:{date:'2026-01-01',days:59},lastKnownDate:'2026-01-10'});
    const character=cycle({conceivedDate:'2026-01-01',lastKnownDate:'2026-02-10'});
    const s={storyDate:null,settings:{advancedMode:true},cycleOwner:'character',
        cycleProfiles:{user:{name:'甲',cycle:user},character:{name:'乙',cycle:character}}};
    assert.equal(buildInjection(s),'玩家（甲）：已怀孕\n角色（乙）：已怀孕');
    assert.equal(getPromptView(s,'cycle','notice').actual,'角色（乙）：已怀孕');
    delete character.pregnancy.lastKnownDate;
    assert.equal(getCycleInfo(character,null).pregnancy.ageKind,'unknown');
    assert.equal(getPromptView(s,'cycle','notice').actual,'');assert.equal(buildInjection(s),'已怀孕');
    character.pregnancy.enabled=false;
    assert.equal(getCycleInfo(character,null),null);assert.equal(buildInjection(s),'已怀孕');
});
