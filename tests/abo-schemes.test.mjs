import test from 'node:test';
import assert from 'node:assert/strict';
import {cycleSchemeSnapshot,applyCycleSchemeSnapshot} from '../cycle-schemes.js';

test('ABO 方案仅含偏好，套用保留目标日期和事实',()=>{
 const source={kind:'abo',anchorDate:'2026-01-01',abo:{role:'alpha',scent:'松木',withPeriod:true,mark:'permanent',suppressant:{date:'2026-01-05',days:3},inferredAnchorDate:'2026-01-06',manual:{mark:true},profiles:{alpha:{anchorDate:'2026-01-07',length:4,stages:[{name:'阶段',days:4,description:'状态',intensity:'轻'}]},omega:{anchorDate:'2026-01-08',length:2,stages:[{name:'阶段二',days:2,description:'状态二',intensity:'重'}]}}},pregnancy:{enabled:true,conceivedDate:'2026-01-02'}};
 const snapshot=cycleSchemeSnapshot(source);assert.equal(snapshot.kind,'abo');assert.equal(snapshot.abo.role,'alpha');assert.equal(snapshot.abo.withPeriod,true);assert.equal(snapshot.abo.scent,'松木');
 assert.doesNotMatch(JSON.stringify(snapshot.abo),/2026-|mark|suppressant|manual|inferredAnchorDate/);
 assert.deepEqual(snapshot.abo.profiles.alpha.stages,[{name:'阶段',days:4,description:'状态',intensity:'轻'}]);
 const target={kind:'regular',anchorDate:'2025-01-01',abo:{role:'beta',mark:'temporary',suppressant:{date:'2025-01-02',days:1},profiles:{alpha:{anchorDate:'2025-01-03'},omega:{anchorDate:'2025-01-04'}}},pregnancy:{enabled:true,conceivedDate:'2025-01-05'}};
 applyCycleSchemeSnapshot(target,snapshot);assert.equal(target.kind,'abo');assert.equal(target.anchorDate,'2025-01-01');
 assert.equal(target.abo.profiles.alpha.anchorDate,'2025-01-03');assert.equal(target.abo.profiles.omega.anchorDate,'2025-01-04');
 assert.equal(target.abo.mark,'temporary');assert.deepEqual(target.abo.suppressant,{date:'2025-01-02',days:1});assert.equal(target.pregnancy.conceivedDate,'2025-01-05');
 source.abo.profiles.alpha.stages[0].name='改写';assert.equal(snapshot.abo.profiles.alpha.stages[0].name,'阶段');
 const ordinary=cycleSchemeSnapshot({...source,kind:'regular'});assert.equal(ordinary.abo,undefined);
});

test('自动气味不进入方案，也不清空目标自己的气味',()=>{
 for(const scent of ['雪松','']) {
  const snapshot=cycleSchemeSnapshot({kind:'abo',abo:{role:'omega',scent,withPeriod:false,manual:{scent:false},profiles:{}}});
  assert.equal(Object.hasOwn(snapshot.abo,'scent'),false);
  const manualTarget={abo:{scent:'檀木',profiles:{}}};applyCycleSchemeSnapshot(manualTarget,snapshot);
  assert.equal(manualTarget.abo.scent,'檀木');
  const autoTarget={abo:{profiles:{}}};applyCycleSchemeSnapshot(autoTarget,snapshot);
  assert.equal(Object.hasOwn(autoTarget.abo,'scent'),false);
 }
 const explicitEmpty=cycleSchemeSnapshot({kind:'abo',abo:{role:'omega',scent:'',manual:{scent:true},profiles:{}}});
 assert.equal(Object.hasOwn(explicitEmpty.abo,'scent'),true);assert.equal(explicitEmpty.abo.scent,'');
 const target={abo:{scent:'檀木'}};applyCycleSchemeSnapshot(target,explicitEmpty);assert.equal(target.abo.scent,'');
});


test('自动身份不进方案，目标仍使用自己的身份来源',()=>{
 const automatic=cycleSchemeSnapshot({kind:'abo',abo:{role:'alpha',roleManual:false,profiles:{}}});
 assert.equal(Object.hasOwn(automatic.abo,'role'),false);
 const unset={abo:{profiles:{}}};applyCycleSchemeSnapshot(unset,automatic);assert.equal(Object.hasOwn(unset.abo,'role'),false);
 const manualTarget={abo:{role:'omega',profiles:{}}};applyCycleSchemeSnapshot(manualTarget,automatic);assert.equal(manualTarget.abo.role,'omega');
 const explicit=cycleSchemeSnapshot({kind:'abo',abo:{role:'beta',roleManual:true,profiles:{}}});assert.equal(explicit.abo.role,'beta');
 applyCycleSchemeSnapshot(manualTarget,explicit);assert.equal(manualTarget.abo.role,'beta');
});
