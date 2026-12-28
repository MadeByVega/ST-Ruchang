import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleSchemeSnapshot,applyCycleSchemeSnapshot,firstStartDate,schemeModeOf} from '../cycle-schemes.js';

test('周期方案仅快照偏好，深复制且不带状态和身份，只带允许怀孕',()=>{
 const source={enabled:true,mode:'notice',seed:'private-seed',anchorDate:'2026-01-10',periodNoticeDays:5,length:31,periodLength:6,regularity:'irregular',variationDays:7,ovulationEnabled:true,
  phaseNames:{period:'月潮',secret:'not-a-phase'},phaseDescriptions:{period:'描述'},periodPreference:'avoid',reactions:[{name:'乏力',probability:0.5,phases:['period'],secret:'private'}],
  templates:{notice:'{内容}',private:'private'},discovery:'partner',discoveryText:'自填',discoveryTexts:{partner:'自己的句子'},discoveryPartnerName:'private-person',
  pregnancy:{enabled:true,mode:'fixed',probability:0.4,phaseProbabilities:{period:0.1},stageDescriptions:{early:'早期'},conceivedDate:'2026-01-01',registration:{date:'2026-01-10'},story:{identity:'private'}},
  lactation:{enabled:true,description:'private-body'},postpartumPaused:true};
 const snapshot=cycleSchemeSnapshot(source,6),serialized=JSON.stringify(snapshot);
 for(const value of ['private-seed','2026-01-10','2026-01-01','private-person','private-body','secret'])assert.equal(serialized.includes(value),false,value);
 assert.equal(snapshot.periodPreference,'unspecified');assert.equal(snapshot.lactationStartMonth,6);assert.equal(snapshot.pregnancy.mode,'fixed');assert.equal(snapshot.variationDays,7);assert.equal(Object.hasOwn(snapshot,'ovulationEnabled'),false);
 source.phaseNames.period='改变';source.reactions[0].name='改变';assert.equal(snapshot.phaseNames.period,'月潮');assert.equal(snapshot.reactions[0].name,'乏力');
 const target={enabled:false,mode:'player',seed:'target-seed',anchorDate:'2025-01-01',ovulationEnabled:false,pregnancy:{enabled:false,conceivedDate:'2024-01-01',registration:{days:90}},lactation:{enabled:true},postpartumPaused:true};
 assert.equal(applyCycleSchemeSnapshot(target,snapshot),6);assert.equal(target.enabled,false);assert.equal(target.ovulationEnabled,false);assert.equal(target.mode,'player');assert.equal(target.seed,'target-seed');assert.equal(target.anchorDate,'2025-01-01');
 assert.equal(target.pregnancy.enabled,true);assert.equal(target.pregnancy.conceivedDate,'2024-01-01');assert.deepEqual(target.pregnancy.registration,{days:90});assert.equal(target.lactation.enabled,true);assert.equal(target.postpartumPaused,true);
 assert.equal(target.phaseNames.period,'月潮');assert.equal(target.variationDays,7);target.phaseNames.period='又改';assert.equal(snapshot.phaseNames.period,'月潮');
});


test('方案规范化波动字段，旧规律值按规律读取',()=>{
 const defaults=cycleSchemeSnapshot({regularity:'occasional'});
 assert.equal(defaults.regularity,'regular');assert.equal(defaults.variationDays,3);
 assert.equal(cycleSchemeSnapshot({regularity:'irregular',variationDays:0}).variationDays,1);
 assert.equal(cycleSchemeSnapshot({regularity:'irregular',variationDays:99}).variationDays,10);
 const target={regularity:'irregular',variationDays:8};applyCycleSchemeSnapshot(target,{regularity:'occasional',variationDays:4});
 assert.equal(target.regularity,'regular');assert.equal(target.variationDays,4);
});

test('浴血奋战方案只保存允许或未指定，不主动修改旧档',()=>{
 const source={periodPreference:'avoid'};const saved=cycleSchemeSnapshot(source);
 assert.equal(source.periodPreference,'avoid');assert.equal(saved.periodPreference,'unspecified');
 const target={periodPreference:'avoid'};applyCycleSchemeSnapshot(target,{...saved,periodPreference:'avoid'});
 assert.equal(target.periodPreference,'unspecified');
 assert.equal(cycleSchemeSnapshot({periodPreference:'allow'}).periodPreference,'allow');
});

test('旧方案没有怀孕开关时不改目标；新方案记住明确的关闭、模式和起算日',()=>{
 const legacy={length:30,pregnancy:{mode:'phase',probability:0.3}};
 const on={pregnancy:{enabled:true}};applyCycleSchemeSnapshot(on,legacy);assert.equal(on.pregnancy.enabled,true);
 const saved=cycleSchemeSnapshot({pregnancy:{enabled:false},firstStartDay:22},4,'abo');
 assert.equal(saved.pregnancy.enabled,false);assert.equal(saved.mode,'abo');assert.equal(saved.firstStartDay,22);
 applyCycleSchemeSnapshot(on,saved);assert.equal(on.pregnancy.enabled,false);assert.equal(on.firstStartDay,22);assert.equal(Object.hasOwn(on,'mode'),false);
 assert.equal(cycleSchemeSnapshot({firstStartDay:32}).firstStartDay,null);assert.equal(cycleSchemeSnapshot({mode:'notice'}).mode,undefined);
 assert.equal(schemeModeOf({kind:'abo'}),'abo');assert.equal(schemeModeOf({kind:'custom'}),'advanced');assert.equal(schemeModeOf({kind:'regular'}),null);assert.equal(schemeModeOf({mode:'regular',kind:'abo'}),'regular');
});

test('首次起点找不晚于剧情今天的最近指定日，小月用月底，跨年和架空年份可用',()=>{
 assert.equal(firstStartDate('2026-07-13',22),'2026-06-22');
 assert.equal(firstStartDate('2026-07-22',22),'2026-07-22');
 assert.equal(firstStartDate('2026-10-27',22),'2026-10-22');
 assert.equal(firstStartDate('0218-11-03',22),'0218-10-22');
 assert.equal(firstStartDate('2026-01-05',22),'2025-12-22');
 assert.equal(firstStartDate('2026-06-30',31),'2026-06-30');
 assert.equal(firstStartDate('2026-07-15',31),'2026-06-30');
 assert.equal(firstStartDate('2024-03-10',30),'2024-02-29');
 assert.equal(firstStartDate('2023-03-10',30),'2023-02-28');
 for(const day of [29,30,31]){
  assert.equal(firstStartDate('2026-03-10',day),'2026-02-28',`2026-02 day ${day}`);
  assert.equal(firstStartDate('2024-03-10',day),'2024-02-29',`2024-02 day ${day}`);
  assert.equal(firstStartDate('2026-05-10',day),day===29?'2026-04-29':'2026-04-30',`2026-04 day ${day}`);
 }
 assert.equal(firstStartDate('2026-04-30',31),'2026-04-30');
 assert.equal(firstStartDate('2026-04-29',31),'2026-03-31');
 assert.equal(firstStartDate('2026-02-31',22),null);assert.equal(firstStartDate(null,22),null);assert.equal(firstStartDate('2026-07-13',0),null);
});

test('0.1.33 方案带上自定义阶段的“易孕”标记，套用后仍在',()=>{
 const source={enabled:true,kind:'custom',specialProfiles:{custom:{anchorDate:'2026-01-01',stages:[{name:'甲',days:5,description:'',fertile:true},{name:'乙',days:20,description:'',fertile:false}]}}};
 const snapshot=cycleSchemeSnapshot(source,4,'advanced');
 assert.deepEqual(snapshot.specialProfiles.custom.stages.map(s=>s.fertile===true),[true,false]);
 const target={};applyCycleSchemeSnapshot(target,snapshot);
 assert.deepEqual(target.specialProfiles.custom.stages.map(s=>s.fertile===true),[true,false]);
});
