import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,requestCustom,smartFailureKind,smartLimits,smartRetryCount,retrySmartRequest,SMART_TEST_PROMPT,testSmartConnection} from '../smart.js';

const opts={enabled:true,smartEnabled:true};
const messages=[{mes:'合成当前回复',is_user:false}];
const dailyReply='{"storyDate":null,"events":[]}';
const connection={url:'https://synthetic.example.test/v1',model:'base',key:'synthetic-key'};
const customOpts={...opts,smartProfileId:'ruchang-custom:synthetic',smartModels:{'ruchang-custom:synthetic':'chosen'}};
const savedOpts={...opts,smartProfileId:'saved',smartModels:{saved:'chosen'}};
const saved={route:{selected:'openai',source:'openai'}};
const selectedOpts={...opts,smartModels:{'':'chosen'}};
const isTimeout=error=>error?.code==='RUCHANG_SMART_FAILURE'&&smartFailureKind(error)==='timeout';
function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};}

function fakeClock(t){
 let now=0,next=0;
 const active=new Map(),scheduled=[],cleared=[];
 t.mock.method(Date,'now',()=>now);
 t.mock.method(globalThis,'setTimeout',(fn,ms)=>{const id=++next;scheduled.push(ms);active.set(id,{fn,at:now+ms});return id;});
 t.mock.method(globalThis,'clearTimeout',id=>{cleared.push(id);active.delete(id);});
 return {active,scheduled,cleared,advance(ms,fire=true){
  now+=ms;
  if(fire)for(const [id,{fn,at}] of active)if(at<=now){active.delete(id);fn();}
 }};
}

test('识别限制只接受正安全整数，新旧用户缺参同默认且显式手填逐字段生效',()=>{
 const defaults={inputChars:20_000,maxTokens:4096,timeoutSeconds:180};
 for(const saved of [{},opts,{smartEnabled:false,smartRounds:4},{...opts,smartRounds:1},{...opts,smartRounds:20},{...opts,smartRounds:0}]){
  assert.deepEqual(smartLimits(saved),defaults);
 }
 for(const bad of [undefined,null,0,-1,1.5,'8',NaN,Infinity,Number.MAX_SAFE_INTEGER+1]){
  assert.deepEqual(smartLimits({smartInputChars:bad,smartMaxTokens:bad,smartTimeoutSeconds:bad}),defaults);
 }
 assert.deepEqual(smartLimits({...opts,smartRounds:4,smartInputChars:12}),{...defaults,inputChars:12});
 assert.deepEqual(smartLimits({...opts,smartMaxTokens:13}),{...defaults,maxTokens:13});
 assert.deepEqual(smartLimits({...opts,smartMaxTokens:2048}),{...defaults,maxTokens:2048},'explicit old value survives');
 assert.deepEqual(smartLimits({...opts,smartTimeoutSeconds:14}),{...defaults,timeoutSeconds:14});
 assert.deepEqual(smartLimits({...opts,smartRounds:4,smartInputChars:12,smartMaxTokens:13,smartTimeoutSeconds:14}),
  {inputChars:12,maxTokens:13,timeoutSeconds:14});
 assert.deepEqual(smartLimits({smartTimeoutSeconds:Number.MAX_SAFE_INTEGER}),{...defaults,timeoutSeconds:2_147_483});
});

// All routes are in-process stubs, including the independent fetch.
test('非 DS 各路线日常使用配置输出，测试仍只发固定短文，均使用配置时限和唯一的定时器',async t=>{
 const clock=fakeClock(t),sent=[],savedOptions=[];
 const record=(route,prompt,maxTokens,model)=>{sent.push([route,maxTokens,model,prompt]);return dailyReply;};
 const config={chat_completion_source:'openai',openai_model:'primary'};
 const context={mainApi:'openai',chatCompletionSettings:config,
  generateRaw:()=>{throw new Error('no generateRaw');},
  ConnectionManagerRequestService:{sendRequest:(id,prompt,maxTokens,options,override)=>{
   savedOptions.push(options);return {content:record(id,prompt,maxTokens,override.model),reasoning:''};
  }},
  ChatCompletionService:{sendRequest:data=>record('chat',data.messages[0].content,data.max_tokens,data.model)},
 };
 const openai={createGenerationParameters:(settings,_model,_type,messages)=>{settings.openai_model='unused';return {model:'host-default',max_tokens:12,messages,chat_completion_source:'openai'};}};
 const textContext={...context,mainApi:'textgenerationwebui',textCompletionSettings:{type:'vllm'},getTextGenServer:()=> 'https://text.example.test',
  TextCompletionService:{processRequest:data=>record('text',data.prompt,data.max_tokens,data.model)},
 };
 t.mock.method(globalThis,'fetch',(_url,init)=>{const body=JSON.parse(init.body);const content=record('custom',body.messages[0].content,body.max_tokens,body.model);return {ok:true,json:async()=>({content})};});
 const routes=[
  ['chat','host-default',context,opts,null,openai],
  ['saved','chosen',context,savedOpts,null,null,saved],
  ['saved','chosen',textContext,savedOpts,null,null,{route:{selected:'textgenerationwebui',type:'vllm'}}],
  ['chat','chosen',context,selectedOpts,null,openai],
  ['custom','chosen',context,customOpts,connection,null],
 ];
 for(const [route,model,ctx,settings,custom,oa,profile] of routes){
  const configured={...settings,smartMaxTokens:3072,smartTimeoutSeconds:23};
  await recognize(ctx,configured,messages,custom,oa,profile);
  assert.deepEqual(await testSmartConnection(ctx,configured,custom,oa,profile),{status:'ok'});
  assert.equal(sent.length,2);
  const [daily,linkTest]=sent.splice(0);
  assert.deepEqual(daily.slice(0,3),[route,3072,model]);assert.match(daily[3],/合成当前回复/);
  assert.deepEqual(linkTest,[route,1024,model,SMART_TEST_PROMPT]);
  if(route==='saved'){
   const options=savedOptions.splice(0);
   assert.deepEqual(options.map(option=>option.extractData),profile.route.selected==='openai'?[false,false]:[true,true]);
   for(const option of options){assert.equal(option.stream,false);assert.ok(option.signal instanceof AbortSignal);assert.equal(option.signal.aborted,false);}
   assert.equal(new Set(options.map(option=>option.signal)).size,2);
  }
  assert.deepEqual(clock.scheduled.splice(0),[23_000,23_000]);
  assert.equal(clock.cleared.splice(0).length,2);
  assert.equal(clock.active.size,0);
 }
 assert.equal(config.openai_model,'primary');
 // 跟随 textgenerationwebui 主连接不再调 generateRaw / 不可靠 processRequest：明确 setup 拒绝。
 let textCalls=0,rawCalls=0;
 const unsafeText={mainApi:'textgenerationwebui',textCompletionSettings:{type:'vllm'},getTextGenServer:()=> 'https://text.example.test',generateRaw:()=>{rawCalls++;return dailyReply;},TextCompletionService:{processRequest:()=>{textCalls++;return dailyReply;}}};
 await assert.rejects(recognize(unsafeText,{...opts,smartAutoEnabled:true},messages,null,{createGenerationParameters:async()=>({})}),/不支持安全直发/);
 assert.equal(textCalls,0);assert.equal(rawCalls,0);
});

test('大于定时器物理边界的超时按最大整秒值调度，不会溢出成即时超时',async t=>{
 const clock=fakeClock(t),ctx={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>dailyReply}};
 await recognize(ctx,{...opts,smartTimeoutSeconds:2_147_484},messages,null,{createGenerationParameters:(settings,model,type,built)=>({chat_completion_source:'openai',model:model||'mock-model',messages:built,stream:true,max_tokens:16})});
 assert.deepEqual(clock.scheduled,[2_147_483_000]);assert.equal(clock.active.size,0);
});

test('独立请求从等响应到读正文默认共用 180 秒；超时 Abort，迟到正文不干扰下一次',async t=>{
 const clock=fakeClock(t),headers=deferred(),body=deferred(),nextBody=deferred(),signals=[];
 let bodyReads=0,lateReads=0,mainCalls=0;
 t.mock.method(globalThis,'fetch',(_url,{signal})=>{
  signals.push(signal);return signals.length===1?headers.promise:{ok:true,json:()=>nextBody.promise};
 });
 const context={generateRaw:()=>{mainCalls++;return dailyReply;}};
 const overdue=assert.rejects(recognize(context,customOpts,messages,connection),isTimeout);
 clock.advance(18_000);
 headers.resolve({ok:true,json:()=>{bodyReads++;return body.promise;}});
 await Promise.resolve();assert.equal(bodyReads,1);
 clock.advance(161_999);assert.equal(signals[0].aborted,false);
 clock.advance(1);await overdue;
 assert.equal(signals[0].aborted,true);assert.equal(clock.active.size,0);assert.equal(signals.length,1);
 const next=recognize(context,customOpts,messages,connection);
 body.resolve({get content(){lateReads++;return dailyReply;}});
 await Promise.resolve();
 await assert.rejects(recognize(context,customOpts,messages,connection),/识别正在进行/);
 assert.equal(lateReads,0);
 nextBody.resolve({content:dailyReply});assert.equal((await next).storyDate,null);
 assert.equal(signals.length,2);assert.equal(signals[1].aborted,false);assert.equal(mainCalls,0);
 assert.deepEqual(clock.scheduled,[180_000,180_000]);assert.equal(clock.cleared.length,2);assert.equal(clock.active.size,0);
});

test('独立请求超时后才到达的响应头不会再开始读正文',async t=>{
 const clock=fakeClock(t),headers=deferred();let signal,bodyReads=0,calls=0;
 const overdue=assert.rejects(requestCustom(connection,'合成短文',(_url,init)=>{calls++;signal=init.signal;return headers.promise;}),isTimeout);
 clock.advance(180_000);await overdue;
 assert.equal(signal.aborted,true);assert.equal(clock.active.size,0);assert.equal(calls,1);
 headers.resolve({ok:true,json:()=>{bodyReads++;return {content:dailyReply};}});
 await Promise.resolve();assert.equal(bodyReads,0);
});

test('当前聊天补全的参数构造计入时限，构造迟到不能再发起请求',async t=>{
 const clock=fakeClock(t);let sends=0,builds=0;
 const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},ChatCompletionService:{sendRequest:()=>{sends++;return dailyReply;}}};
 for(const timerHasRun of [true,false]){
  const build=deferred(),data={model:'untouched'};
  const openai={createGenerationParameters:()=>{builds++;return build.promise;}};
  const overdue=assert.rejects(recognize(context,selectedOpts,messages,null,openai),isTimeout);
  clock.advance(180_000,timerHasRun);
  if(timerHasRun)await overdue; // The caller must leave before the uncancellable builder finishes.
  build.resolve(data);await overdue;await Promise.resolve();await Promise.resolve();
  assert.equal(sends,0);assert.deepEqual(data,{model:'untouched'});
  assert.equal(clock.active.size,0);
 }
 assert.equal(builds,2);assert.equal(clock.cleared.length,2);
});

test('已存连接测试 180 秒释放忙状态并 Abort，宿主迟到结果不解析',async t=>{
 const clock=fakeClock(t),firstTest=deferred(),signals=[];let lateReads=0;
 const context={generateRaw:()=>assert.fail('must not fall back'),ConnectionManagerRequestService:{sendRequest:(_id,_prompt,_tokens,{signal})=>{
  signals.push(signal);return signals.length===1?firstTest.promise:{content:dailyReply,reasoning:''};
 }}};
 const overdue=testSmartConnection(context,savedOpts,null,null,saved);
 assert.deepEqual(await testSmartConnection(context,savedOpts,null,null,saved),{status:'busy'});
 clock.advance(180_000);
 assert.deepEqual(await overdue,{status:'failed',reason:'timeout'});
 assert.equal(signals.length,1);assert.equal(signals[0].aborted,true);assert.equal(clock.active.size,0);
 assert.deepEqual(await testSmartConnection(context,savedOpts,null,null,saved),{status:'ok'});
 assert.equal(signals.length,2);assert.equal(signals[1].aborted,false);
 firstTest.resolve({get content(){lateReads++;return dailyReply;}});
 await Promise.resolve();await Promise.resolve();
 assert.equal(lateReads,0);
 assert.deepEqual(clock.scheduled,[180_000,180_000]);assert.equal(clock.cleared.length,2);assert.equal(clock.active.size,0);
});


test('自动重试默认零次，只对网络、超时、上游 5xx 生效且主动取消不重试',async t=>{
 const real=globalThis.setTimeout;t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>real(fn,ms===300?0:ms,...args));
 assert.equal(smartRetryCount({}),0);assert.equal(smartRetryCount({smartRetryCount:0}),0);assert.equal(smartRetryCount({smartRetryCount:2}),2);
 for(const bad of [-1,1.5,Number.MAX_SAFE_INTEGER+1,'2',null])assert.equal(smartRetryCount({smartRetryCount:bad}),0);
 for(const make of [()=>new Error('network'),()=>Object.assign(new Error('timeout'),{smartFailureKind:'timeout'}),()=>Object.assign(new Error('server'),{status:503})]){
  let calls=0;const out=await retrySmartRequest(async()=>{calls++;if(calls===1)throw make();return 'ok';},{retries:1});
  assert.deepEqual(out,{value:'ok',retries:1});assert.equal(calls,2);
 }
 for(const make of [()=>Object.assign(new Error('auth'),{status:401}),()=>Object.assign(new Error('balance'),{status:402}),()=>Object.assign(new Error('rate'),{status:429}),()=>Object.assign(new Error('insufficient_quota'),{status:503}),()=>Object.assign(new Error('余额不足'),{status:500}),()=>Object.assign(new Error('You exceeded your current quota'),{status:503}),()=>Object.assign(new Error('配额不足'),{status:500}),()=>Object.assign(new Error('aborted'),{name:'AbortError'}),()=>new Error('format JSON'),()=>new Error('未返回正式内容'),()=>new Error('达到输出上限')]){
  let calls=0;await assert.rejects(retrySmartRequest(async()=>{calls++;throw make();},{retries:3}));assert.equal(calls,1);
 }
 let calls=0;await assert.rejects(retrySmartRequest(async()=>{calls++;throw new Error('network');},{retries:0}),e=>e.retryCount===0);assert.equal(calls,1);
});
