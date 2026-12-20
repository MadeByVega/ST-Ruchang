import test from 'node:test';
import assert from 'node:assert/strict';
import {lactationTiming,getCycleInfo,buildInjection,DEFAULT_LACTATION_DESCRIPTION,DEFAULT_POSTPARTUM_LACTATION_DESCRIPTION} from '../cycle.js';

test('孕期默认四个月：精确孕周按四周一月，约数按显示月数',()=>{
 const enabled={enabled:true,startMonth:4};
 assert.deepEqual(lactationTiming(null,null,false,true),{startMonth:4,active:false});
 assert.equal(lactationTiming(enabled,{ageKind:'exact',weeks:15,days:6},false,true).active,false);
 assert.equal(lactationTiming(enabled,{ageKind:'exact',weeks:16,days:0},false,true).active,true);
 assert.equal(lactationTiming(enabled,{ageKind:'approximate',displayMonths:3},false,true).active,false);
 assert.equal(lactationTiming(enabled,{ageKind:'approximate',displayMonths:4},false,true).active,true);
 assert.equal(lactationTiming(enabled,{ageKind:'approximate',displayMonths:4.5},false,true).active,true);
 assert.equal(lactationTiming({...enabled,startMonth:5},{ageKind:'approximate',displayMonths:4},false,true).active,false);
 assert.equal(lactationTiming({...enabled,startMonth:5},{ageKind:'approximate',displayMonths:5},false,true).active,true);
 assert.equal(lactationTiming(enabled,{ageKind:'unknown',displayMonths:null},false,true).active,false);
 assert.equal(lactationTiming({...enabled,startMonth:0},{ageKind:'unknown'},false,true).active,true);
 assert.equal(lactationTiming(enabled,null,true,true).active,true);
 assert.equal(lactationTiming(enabled,null,true,false).active,false);
 assert.deepEqual(lactationTiming({enabled:true},null,false,true),{startMonth:0,active:true});
 assert.deepEqual(lactationTiming({enabled:false},null,false,true),{startMonth:4,active:false});
});

test('未到期不作为当前体征或发送；产后默认和自填文字遵循原权限',()=>{
 const pregnancy={enabled:true,registration:{date:'2026-01-01',days:15*7+6}};
 const cycle={enabled:true,mode:'notice',pregnancy,lactation:{available:true,postpartum:false,enabled:true,description:'',startMonth:4,active:false}};
 const state={settings:{enabled:true,cycleEnabled:true,injectEnabled:true},cycle,storyDate:'2026-01-01'};
 assert.equal(getCycleInfo(cycle,state.storyDate).lactation,'');assert.doesNotMatch(buildInjection(state),/泌乳/);
 cycle.lactation.active=true;assert.equal(getCycleInfo(cycle,state.storyDate).lactation,DEFAULT_LACTATION_DESCRIPTION);
 assert.equal(buildInjection(state).split(DEFAULT_LACTATION_DESCRIPTION).length-1,1);
 assert.equal(buildInjection({...state,cycle:{...cycle,mode:'player'}}),'');
 assert.equal(buildInjection({...state,settings:{...state.settings,injectEnabled:false}}),'');
 const post={...cycle,pregnancy:{enabled:false},postpartumPaused:true,lactation:{...cycle.lactation,postpartum:true}};
 assert.equal(getCycleInfo(post,null).lactation,DEFAULT_POSTPARTUM_LACTATION_DESCRIPTION);
 post.lactation.description='自己填写';assert.equal(getCycleInfo(post,null).lactation,'自己填写');
});
