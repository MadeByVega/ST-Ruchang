import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,requestCustom,requestIntimacyBatch,smartFailureKind,testSmartConnection} from '../smart.js';

const opts={enabled:true,smartEnabled:true};
const messages=[{mes:'合成当前回复',is_user:false}];
const items=[{index:4,text:'合成历史楼'}];
const dailyReply='{"storyDate":null,"events":[]}';
const batchReply='{"items":[{"index":4,"happened":false,"protection":"unknown","dream":false,"belongs":false}]}';
const reply=prompt=>prompt.includes('你只做历史楼分类')?batchReply:dailyReply;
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

// All routes are in-process stubs, including the independent fetch.
test('三种请求用途在非 DS 各路线使用同一预算表，成功后清除唯一的定时器',async t=>{
 const clock=fakeClock(t),sent=[];
 const record=(route,prompt,maxTokens,model)=>{sent.push([route,maxTokens,model]);return reply(prompt);};
 const config={chat_completion_source:'openai',openai_model:'primary'};
 const context={mainApi:'openai',chatCompletionSettings:config,
  generateRaw:({prompt,responseLength,model})=>record('native',prompt,responseLength,model),
  ConnectionManagerRequestService:{sendRequest:(id,prompt,maxTokens,options,override)=>record(id,prompt,maxTokens,override.model)},
  ChatCompletionService:{sendRequest:data=>record('chat',data.messages[0].content,data.max_tokens,data.model)},
 };
 const openai={createGenerationParameters:(settings,_model,_type,messages)=>{settings.openai_model='unused';return {model:'host-default',max_tokens:12,messages};}};
 const textContext={...context,mainApi:'textgenerationwebui',textCompletionSettings:{type:'vllm'},getTextGenServer:()=> 'https://text.example.test',
  TextCompletionService:{processRequest:data=>record('text',data.prompt,data.max_tokens,data.model)},
 };
 t.mock.method(globalThis,'fetch',(_url,init)=>{const body=JSON.parse(init.body);const content=record('custom',body.messages[0].content,body.max_tokens,body.model);return {ok:true,json:async()=>({content})};});
 const routes=[
  ['native',undefined,context,opts],
  ['saved','chosen',context,savedOpts,null,null,saved],
  ['saved','chosen',textContext,savedOpts,null,null,{route:{selected:'textgenerationwebui',type:'vllm'}}],
  ['chat','chosen',context,selectedOpts,null,openai],
  ['text','chosen',textContext,selectedOpts],
  ['custom','chosen',context,customOpts,connection],
 ];
 for(const [route,model,ctx,settings,custom,oa,profile] of routes){
  await recognize(ctx,settings,messages,custom,oa,profile);
  await requestIntimacyBatch(ctx,settings,items,custom,oa,profile);
  assert.deepEqual(await testSmartConnection(ctx,settings,custom,oa,profile),{status:'ok'});
  assert.deepEqual(sent.splice(0),[2048,4096,1024].map(tokens=>[route,tokens,model]));
  assert.deepEqual(clock.scheduled.splice(0),[30_000,60_000,30_000]);
  assert.equal(clock.cleared.splice(0).length,3);
  assert.equal(clock.active.size,0);
 }
 assert.equal(config.openai_model,'primary');
});

test('独立请求从等响应到读正文共用 30 秒；超时 Abort，迟到正文不干扰下一次',async t=>{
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
 clock.advance(11_999);assert.equal(signals[0].aborted,false);
 clock.advance(1);await overdue;
 assert.equal(signals[0].aborted,true);assert.equal(clock.active.size,0);assert.equal(signals.length,1);
 const next=recognize(context,customOpts,messages,connection);
 body.resolve({get content(){lateReads++;return dailyReply;}});
 await Promise.resolve();
 await assert.rejects(recognize(context,customOpts,messages,connection),/识别正在进行/);
 assert.equal(lateReads,0);
 nextBody.resolve({content:dailyReply});assert.equal((await next).storyDate,null);
 assert.equal(signals.length,2);assert.equal(signals[1].aborted,false);assert.equal(mainCalls,0);
 assert.deepEqual(clock.scheduled,[30_000,30_000]);assert.equal(clock.cleared.length,2);assert.equal(clock.active.size,0);
});

test('独立请求超时后才到达的响应头不会再开始读正文',async t=>{
 const clock=fakeClock(t),headers=deferred();let signal,bodyReads=0,calls=0;
 const overdue=assert.rejects(requestCustom(connection,'合成短文',(_url,init)=>{calls++;signal=init.signal;return headers.promise;}),isTimeout);
 clock.advance(30_000);await overdue;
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
  clock.advance(30_000,timerHasRun);
  if(timerHasRun)await overdue; // The caller must leave before the uncancellable builder finishes.
  build.resolve(data);await overdue;await Promise.resolve();await Promise.resolve();
  assert.equal(sends,0);assert.deepEqual(data,{model:'untouched'});
  assert.equal(clock.active.size,0);
 }
 assert.equal(builds,2);assert.equal(clock.cleared.length,2);
});

test('已存连接测试 30 秒释放忙状态，历史批次 60 秒；宿主迟到结果不解析',async t=>{
 const clock=fakeClock(t),history=deferred(),firstTest=deferred();let testCalls=0,batchCalls=0,lateReads=0;
 const context={generateRaw:()=>assert.fail('must not fall back'),ConnectionManagerRequestService:{sendRequest:(_id,prompt)=>{
  if(prompt.includes('历史楼分类')){batchCalls++;return history.promise;}
  return ++testCalls===1?firstTest.promise:dailyReply;
 }}};
 const overdueBatch=assert.rejects(requestIntimacyBatch(context,savedOpts,items,null,null,saved),isTimeout);
 const overdueTest=testSmartConnection(context,savedOpts,null,null,saved);
 assert.deepEqual(await testSmartConnection(context,savedOpts,null,null,saved),{status:'busy'});
 clock.advance(30_000);
 assert.deepEqual(await overdueTest,{status:'failed',reason:'timeout'});
 assert.equal(clock.active.size,1);assert.equal(testCalls,1);assert.equal(batchCalls,1);
 assert.deepEqual(await testSmartConnection(context,savedOpts,null,null,saved),{status:'ok'});
 firstTest.resolve({get content(){lateReads++;return dailyReply;}});
 clock.advance(29_999);assert.equal(clock.active.size,1);
 clock.advance(1);await overdueBatch;
 history.resolve({get content(){lateReads++;return batchReply;}});
 await Promise.resolve();await Promise.resolve();
 assert.equal(lateReads,0);assert.equal(testCalls,2);assert.equal(batchCalls,1);
 assert.deepEqual(clock.scheduled,[60_000,30_000,30_000]);assert.equal(clock.cleared.length,3);assert.equal(clock.active.size,0);
});
