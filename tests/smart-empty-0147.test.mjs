import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseSmartResult, recognize, retrySmartRequest, smartFailureKind, smartFailureText, smartLimits, testSmartConnection} from '../smart.js';

const options={enabled:true,smartEnabled:true};
const sample=[{mes:'合成的普通剧情。'}];
const answer='{"storyDate":"2032-04-05","events":[]}';
const secret='合成推理内容不得显示';

test('结构化空响应按过滤、上限、思考、未知排序，完整链路不泄露或重试',async()=>{
 const cases=[
  [{choices:[{finish_reason:'content_filter',message:{content:'',reasoning_content:secret}}]},'filtered'],
  [{choices:[{finish_reason:'length',message:{content:'',reasoning_content:secret}}]},'truncated'],
  [{choices:[{finish_reason:'stop',message:{content:'',reasoning_content:secret}}]},'reasoningOnly'],
  [{choices:[{finish_reason:'stop',message:{content:''}}]},'emptyReply'],
  [{content:'',reasoning:secret},'reasoningOnly'],
  [{content:'',reasoning:''},'emptyReply'],
  [{choices:[{message:{content:null,refusal:'合成的拒绝细节'}}]},'filtered'],
  [{promptFeedback:{blockReason:'SAFETY'},candidates:[]},'filtered'],
  [{candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{thought:true,text:secret}]}}]},'truncated'],
  [{candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:secret}]}}]},'reasoningOnly'],
  [`<think>${secret}</think>`,'reasoningOnly'],
  [{type:'reasoning',text:'{\"storyDate\":\"2099-01-01\"}'},'reasoningOnly'],
  [{thought:true,text:'{\"storyDate\":\"2099-01-01\"}'},'reasoningOnly'],
  [{choices:[{text:{type:'reasoning',text:secret}}]},'reasoningOnly'],
  [{choices:[{type:'reasoning',text:answer}]},'reasoningOnly'],
  [{choices:[{message:{type:'reasoning',content:answer}}]},'reasoningOnly'],
  [{candidates:[{thought:true,text:answer}]},'reasoningOnly'],
  [{choices:[{message:{content:null},content_filter_results:{category:{filtered:true}}}]},'filtered'],
  [[{type:'thinking',text:secret}],'reasoningOnly'],
  [[{type:'refusal',refusal:'blocked'}],'filtered'],
  [{content:{type:'refusal',refusal:'blocked'}},'filtered'],
  [{choices:[{message:{content:{type:'refusal',refusal:'blocked'}}}]},'filtered'],
  [{error:{code:'content_policy_violation'}},'filtered'],
  [{error:{code:'content_filter'}},'filtered'],
 ];
 for(const [raw,reason] of cases){
  assert.throws(()=>parseSmartResult(raw,{}),e=>smartFailureKind(e)===reason&&!String(e.message).includes(secret));
  let calls=0;const ctx={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>{calls++;return raw;}}};
  const ctxOpenAI={createGenerationParameters:(settings,model,type,messages)=>({chat_completion_source:'openai',model:model||'mock-model',messages,stream:true,max_tokens:16})};
  await assert.rejects(retrySmartRequest(()=>recognize(ctx,options,sample,null,ctxOpenAI),{retries:2}),e=>smartFailureKind(e)===reason&&!JSON.stringify(e).includes(secret));
  assert.equal(calls,1,reason+' does not retry');
  assert.deepEqual(await testSmartConnection(ctx,options,null,ctxOpenAI),{status:'failed',reason});
  assert.equal(calls,2);
 }
 assert.equal(smartFailureKind({status:401,error:{code:'content_filter'}}),'auth');
 assert.equal(smartFailureKind({status:429,error:{code:'content_policy_violation'}}),'rate');
 assert.equal(smartFailureKind(Object.assign(new Error('wrapped'),{status:401,smartFailureKind:'filtered'})),'auth');
 assert.equal(smartFailureKind(Object.assign(new Error('wrapped'),{status:429,smartFailureKind:'filtered'})),'rate');
 assert.equal(smartFailureText('__proto__'),'原因暂不明确');
 assert.equal(smartFailureText('constructor'),'原因暂不明确');
});

test('正常正文、文本块、顶层 text、Gemini 思考块与截断后有效字段保留',()=>{
 const variants=[{text:answer},{content:[{type:'text',text:answer}]},[{type:'text',text:answer}],
  {choices:[{message:{content:answer}}]}, {choices:[{text:answer}]},
  {candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:secret},{text:answer}]}}]},
  {content:`<think>${secret}</think>${answer}`}, {content:answer,reasoning:secret},
 ];
 for(const raw of variants){const result=parseSmartResult(raw);assert.equal(result.storyDate,'2032-04-05');assert.doesNotMatch(JSON.stringify(result),new RegExp(secret));}
 const checks={};const result=parseSmartResult({choices:[{finish_reason:'length',message:{content:answer,reasoning_content:secret}}]},checks);
 assert.equal(result.storyDate,'2032-04-05');assert.equal(checks.partial,true);
 assert.throws(()=>parseSmartResult({choices:[{finish_reason:'length',message:{content:'普通剧情里说不可以'}}]},{}),e=>smartFailureKind(e)==='format');
 assert.throws(()=>parseSmartResult({content:'普通剧情说被拒绝了'}),e=>smartFailureKind(e)==='format');
});

test('两条聊天补全接收原响应，一次请求，文本补全仍用原选路',async()=>{
 const raw={choices:[{finish_reason:'length',message:{content:'',reasoning_content:secret}}]}, sent=[];
 const saved={route:{selected:'openai',source:'custom'},profile:{model:'m'}};
 const ctx={ConnectionManagerRequestService:{sendRequest:async(...args)=>{sent.push(args);return raw;}}};
 const settings={...options,smartProfileId:'saved',smartModels:{saved:'m'}};
 assert.deepEqual(await testSmartConnection(ctx,settings,null,null,saved),{status:'failed',reason:'truncated'});
 assert.equal(sent.length,1);assert.equal(sent[0][0],'saved');assert.equal(sent[0][2],1024);assert.equal(sent[0][3].extractData,false);assert.equal(sent[0][3].stream,false);
 await assert.rejects(recognize(ctx,settings,sample,null,null,saved),e=>smartFailureKind(e)==='truncated');
 assert.equal(sent.length,2);assert.equal(sent[1][2],4096);
 let args,calls=0;
 const current={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},ChatCompletionService:{sendRequest:async(...a)=>{args=a;calls++;return raw;}}};
 const openai={createGenerationParameters:async()=>({})};
 await assert.rejects(recognize(current,{...options,smartModels:{'':'m'}},sample,null,openai),e=>smartFailureKind(e)==='truncated');
 assert.equal(calls,1);assert.equal(args[1],false);assert.equal(args[0].max_tokens,4096);assert.equal(args[0].model,'m');
 let textOpts;const text={ConnectionManagerRequestService:{sendRequest:async(...a)=>{textOpts=a[3];return answer;}}};
 await recognize(text,{...options,smartProfileId:'saved'},sample,null,null,{route:{selected:'textgenerationwebui',type:'vllm'},profile:{}});
 assert.equal(textOpts.extractData,true,'text completion retains extraction');
 assert.deepEqual(smartLimits({smartMaxTokens:2048}),{inputChars:20000,maxTokens:2048,timeoutSeconds:180});
});


test('浅色选日边框柔化保留旧环境回退和原有尺寸',async()=>{
 const css=await readFile(new URL('../style.css',import.meta.url),'utf8');
 const rules=[...css.matchAll(/(?:^|\n)\s*\.rc-root \.rc-cell\.rc-sel\s*\{([^}]*)\}/g)].map(m=>m[1]);
 assert.equal(rules.length,2);assert.match(rules[0],/outline:\s*2px solid var\(--rc-fg\)/);assert.match(rules[0],/outline-offset:\s*-2px/);
 assert.match(rules[1],/^\s*outline-color:\s*rgb\(from var\(--rc-fg\)/);
 assert.doesNotMatch(rules[1],/font|background|border|outline-offset/);
 assert.match(css,/@supports \(color: rgb\(from red/);
});


test('独立接口仅对 400/422 明确过滤码分类，鉴权限流与服务故障保留',async t=>{
 const cases=[[400,'content_filter','filtered',1],[422,'content_policy_violation','filtered',1],[400,'other','http',1],[422,'','http',1],[401,'content_filter','auth',0],[429,'content_filter','rate',0],[503,'content_filter','server',0]];
 for(const [status,code,reason,expectedReads] of cases){
  let calls=0,reads=0;
  const response={ok:false,status,json:async()=>{reads++;return {error:{code,message:'合成原文不得展示'}};}};
  t.mock.method(globalThis,'fetch',async()=>{calls++;return response;});
  try {
   await assert.rejects(recognize({}, {...options,smartProfileId:'ruchang-custom:test'},sample,{url:'https://example.invalid',model:'m',key:'synthetic'}),e=>smartFailureKind(e)===reason&&!String(e.message).includes('合成原文'));
   assert.equal(calls,1);assert.equal(reads,expectedReads);
  } finally {t.mock.restoreAll();}
 }
});
