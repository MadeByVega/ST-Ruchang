import test from 'node:test';
import assert from 'node:assert/strict';
import {globalData,chatData,cycleData,settings} from '../storage.js';
import {recognize} from '../smart.js';
function makeContext() {return {extensionSettings:{},chatMetadata:{},saveSettingsDebounced(){},saveMetadataDebounced(){}};}
test('聊天周期独立，选择共享后按 Persona 保存',()=>{
 const a=makeContext(), b=makeContext(); b.extensionSettings=a.extensionSettings;
 cycleData(a,'alice').anchorDate='2026-01-01'; assert.equal(cycleData(b,'alice').anchorDate,null);
 globalData(a).settings.personaSharing=true; assert.equal(cycleData(a,'alice').anchorDate,'2026-01-01');
 assert.equal(cycleData(b,'alice').anchorDate,'2026-01-01'); assert.equal(cycleData(b,'bob').anchorDate,null);
 assert.equal(chatData(a).cycle.anchorDate,'2026-01-01'); assert.equal(settings(a).onboardingDone,false);
});
test('默认不请求模型，主动启用并发只允许一次',async()=>{
 let calls=0, finish; const c={generateRaw:()=>{calls++;return new Promise(r=>finish=r);}};
 const messages=[{mes:'2026-01-01'}];
 await assert.rejects(recognize(c,{enabled:true,smartEnabled:false},messages)); assert.equal(calls,0);
 const first=recognize(c,{enabled:true,smartEnabled:true},messages);
 await assert.rejects(recognize(c,{enabled:true,smartEnabled:true},messages)); assert.equal(calls,1);
 finish('{"storyDate":"2026-01-01","events":[]}'); assert.equal((await first).storyDate,'2026-01-01');
});
test('连接配置直接调用并限制输入范围',async()=>{
 let args; const c={ConnectionManagerRequestService:{sendRequest:async (...a)=>{args=a;return {content:'{"storyDate":null,"events":[]}'};}}};
 await recognize(c,{enabled:true,smartEnabled:true,smartProfileId:'profile'},Array.from({length:8},(_,i)=>({mes:String(i).repeat(3000)})));
 assert.equal(args[0],'profile'); assert.equal(args[2],400); assert.ok(args[1].length<6500); assert.equal(args[1].includes('00000'),false);
});
