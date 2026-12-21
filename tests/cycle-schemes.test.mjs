import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleSchemeSnapshot,applyCycleSchemeSnapshot} from '../cycle-schemes.js';

test('周期方案仅快照偏好，深复制且不带状态、身份和开关',()=>{
 const source={enabled:true,mode:'notice',seed:'private-seed',anchorDate:'2026-01-10',periodNoticeDays:5,length:31,periodLength:6,regularity:'irregular',ovulationEnabled:true,
  phaseNames:{period:'月潮',secret:'not-a-phase'},phaseDescriptions:{period:'描述'},periodPreference:'avoid',reactions:[{name:'乏力',probability:0.5,phases:['period'],secret:'private'}],
  templates:{notice:'{内容}',private:'private'},discovery:'partner',discoveryText:'自填',discoveryTexts:{partner:'自己的句子'},discoveryPartnerName:'private-person',
  pregnancy:{enabled:true,mode:'fixed',probability:0.4,phaseProbabilities:{period:0.1},stageDescriptions:{early:'早期'},conceivedDate:'2026-01-01',registration:{date:'2026-01-10'},story:{identity:'private'}},
  lactation:{enabled:true,description:'private-body'},postpartumPaused:true};
 const snapshot=cycleSchemeSnapshot(source,6),serialized=JSON.stringify(snapshot);
 for(const value of ['private-seed','2026-01-10','2026-01-01','private-person','private-body','secret'])assert.equal(serialized.includes(value),false,value);
 assert.equal(snapshot.periodPreference,'unspecified');assert.equal(snapshot.lactationStartMonth,6);assert.equal(snapshot.pregnancy.mode,'fixed');assert.equal(Object.hasOwn(snapshot,'ovulationEnabled'),false);
 source.phaseNames.period='改变';source.reactions[0].name='改变';assert.equal(snapshot.phaseNames.period,'月潮');assert.equal(snapshot.reactions[0].name,'乏力');
 const target={enabled:false,mode:'player',seed:'target-seed',anchorDate:'2025-01-01',ovulationEnabled:false,pregnancy:{enabled:false,conceivedDate:'2024-01-01',registration:{days:90}},lactation:{enabled:true},postpartumPaused:true};
 assert.equal(applyCycleSchemeSnapshot(target,snapshot),6);assert.equal(target.enabled,false);assert.equal(target.ovulationEnabled,false);assert.equal(target.mode,'player');assert.equal(target.seed,'target-seed');assert.equal(target.anchorDate,'2025-01-01');
 assert.equal(target.pregnancy.enabled,false);assert.equal(target.pregnancy.conceivedDate,'2024-01-01');assert.deepEqual(target.pregnancy.registration,{days:90});assert.equal(target.lactation.enabled,true);assert.equal(target.postpartumPaused,true);
 assert.equal(target.phaseNames.period,'月潮');target.phaseNames.period='又改';assert.equal(snapshot.phaseNames.period,'月潮');
});


test('浴血奋战方案只保存允许或未指定，不主动修改旧档',()=>{
 const source={periodPreference:'avoid'};const saved=cycleSchemeSnapshot(source);
 assert.equal(source.periodPreference,'avoid');assert.equal(saved.periodPreference,'unspecified');
 const target={periodPreference:'avoid'};applyCycleSchemeSnapshot(target,{...saved,periodPreference:'avoid'});
 assert.equal(target.periodPreference,'unspecified');
 assert.equal(cycleSchemeSnapshot({periodPreference:'allow'}).periodPreference,'allow');
});
