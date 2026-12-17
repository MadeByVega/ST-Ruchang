import test from 'node:test';
import assert from 'node:assert/strict';
import {globalData,chatData,cycleData,settings} from '../storage.js';
import {recognize,customEndpoint,requestCustom} from '../smart.js';
import {createCustomConnections} from '../custom-connections.js';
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
test('独立接口只发送到明确地址，禁止重定向与附带浏览器凭据',async()=>{
 let sent; const mock=async (url,opts)=>{sent={url,opts};return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};};
 const result=await requestCustom({url:'https://api.example.test/v1/',model:'m',key:'test-key'},'剧情片段',mock);
 assert.equal(result,'{}'); assert.equal(sent.url,'https://api.example.test/v1/chat/completions');
 assert.equal(sent.opts.redirect,'error'); assert.equal(sent.opts.credentials,'omit'); assert.equal(sent.opts.mode,'cors');
 assert.equal(sent.opts.headers.Authorization,'Bearer test-key');
 assert.equal(JSON.stringify(JSON.parse(sent.opts.body)).includes('test-key'),false);
 assert.equal(customEndpoint('https://api.example.test/custom/chat/completions'),'https://api.example.test/custom/chat/completions');
 assert.throws(()=>customEndpoint('https://user:pass@api.example.test/v1'));
 assert.throws(()=>customEndpoint('https://api.example.test/v1?key=secret'));
 assert.throws(()=>customEndpoint('file:///tmp/a'));
 await assert.rejects(requestCustom({url:'https://api.example.test',model:'m',key:'test-key'},'x',async()=>{throw new Error('test-key');}),err=>!err.message.includes('test-key')&&/跨域/.test(err.message));
 await assert.rejects(requestCustom({url:'https://api.example.test',model:'m',key:'test-key'},'x',async()=>({ok:false,status:401})),/HTTP 401/);
});
test('独立连接密钥按账号留在浏览器、允许关闭记住并防止换地址误用',()=>{
 const c=makeContext(), values=new Map(); let user='alice';
 const local={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const store=createCustomConnections(()=>c,()=>user,local);
 const id=store.save({name:'一号',url:'https://one.test/v1',model:'m',key:'secret'});
 assert.equal(store.list()[0].rememberKey,true); assert.equal(store.list()[0].hasKey,true);
 assert.equal(JSON.stringify(c.extensionSettings).includes('secret'),false);
 assert.equal(JSON.stringify(store.list()).includes('secret'),false);
 assert.throws(()=>store.save({id,name:'一号',url:'https://two.test/v1',model:'m'}),/重新填写密钥/);
 assert.equal(store.resolve(id).key,'secret');
 user='bob'; assert.equal(store.list()[0].hasKey,false); user='alice';
 store.save({id,name:'一号',url:'https://one.test/v1',model:'m',rememberKey:false});
 assert.equal(values.size,0); assert.equal(store.resolve(id).key,'secret');
 assert.equal(createCustomConnections(()=>c,()=>user,local).list()[0].hasKey,false);
 store.save({id,name:'一号',url:'https://two.test/v1',model:'m',key:'new-secret'});
 assert.equal(store.resolve(id).key,'new-secret');
 store.delete(id); assert.equal(store.list().length,0); assert.equal(values.size,0);
});
test('独立连接缺失时不得悄悄调用主模型',async()=>{
 let called=false; const c={generateRaw:async()=>{called=true;return '{}';}};
 await assert.rejects(recognize(c,{enabled:true,smartEnabled:true,smartProfileId:'ruchang-custom:missing'},[{mes:'2025年'}]),/不存在/);
 assert.equal(called,false);
});
