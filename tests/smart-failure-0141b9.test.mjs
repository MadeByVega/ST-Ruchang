import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseSmartResult,recognize,recognizePrepass,requestCustom,smartFailureKind,smartThinkingLevel,testSmartConnection} from '../smart.js';

const opts={enabled:true,smartEnabled:true};
const gateway={error:{type:'upstream_error',message:'Bad Gateway'}};

async function rejected(promise) {try{await promise;}catch(error){return error;}assert.fail('expected rejection');}

test('安全错误分类兼容原类别，并从 HTTP 状态与 Error.cause 识别上游故障',()=>{
 for(const [value,kind] of [
  [new Error('HTTP 401'),'auth'],[new Error('HTTP 404'),'notfound'],[new Error('HTTP 429'),'rate'],[new Error('HTTP 418'),'http'],
  [new Error('HTTP 502'),'server'],[{status:503},'server'],[new Error('上游网关异常'),'server'],[new Error('独立接口连接失败；网络或跨域'),'network'],
  [new Error('识别结果格式不正确'),'format'],[new Error('请重新选择连接'),'setup'],[new Error('识别正在进行'),'busy'],
  [new Error('没有可识别的聊天内容'),'empty'],[new Error('请求失败，原因未提供'),'other'],
 ])assert.equal(smartFailureKind(value),kind,String(value));
 const wrapped=new Error('酒馆只返回了通用失败');wrapped.cause={response:{status:504,data:{error:{type:'upstream_error'}}}};
 assert.equal(smartFailureKind(wrapped),'server');
 const swallowed=new Error('请求失败 https://secret.example/v1 Bearer sk-example 回显：示例正文');
 assert.equal(smartFailureKind(swallowed),'other','unknown remains unknown instead of blaming settings');
 assert.doesNotMatch(smartFailureKind(swallowed),/secret|sk-|正文/);
});

test('200 下错误对象和纯错误 JSON 不能成为成功，正常结果里的同词不误判',()=>{
 const payloads=[gateway,{error:true,message:'Bad Gateway'},{status:200,data:gateway},{error:{code:502}},JSON.stringify(gateway),{content:JSON.stringify(gateway)},'Bad Gateway','{"status":503,"message":"Service Unavailable"}',{code:'RUCHANG_SMART_FAILURE',error:gateway,message:'合成原始回包'}];
 for(const payload of payloads)assert.throws(()=>parseSmartResult(payload),error=>error instanceof Error&&error.code==='RUCHANG_SMART_FAILURE'&&smartFailureKind(error)==='server'&&!/Bad Gateway|upstream_error|合成原始回包/.test(error.message));
 const normalRaw=JSON.stringify({storyDate:null,message:'Bad Gateway',events:[{title:'upstream_error 与 502 是剧情标题',date:'2032-04-05',type:'other'}]});
 const normal=parseSmartResult(normalRaw);
 assert.equal(normal.events.length,1);assert.match(normal.events[0].title,/upstream_error/);assert.equal(smartFailureKind(normalRaw),'other');
});

test('正式内容兼容字符串、content、choices、结构化对象和文本块，思考内容不作结果',()=>{
 const json='{"storyDate":"2032-04-05","events":[]}';
 const variants=[json,{content:json},{content:json,reasoning:'不要采用'},{choices:[{message:{content:json},finish_reason:'stop'}]},{storyDate:'2032-04-05',events:[]},
  {choices:[{message:{content:[{type:'thinking',thinking:'不要采用'},{type:'text',text:'```json\n'+json+'\n```'}]}}]},
  '<think>{"storyDate":"2099-01-01","events":[]}</think>\n正式结果：\n```json\n'+json+'\n```'];
 for(const value of variants)assert.equal(parseSmartResult(value).storyDate,'2032-04-05');
 const official={choices:[{message:{reasoning_content:'{"storyDate":"2099-01-01","events":[]}',content:json}}]};
 assert.equal(parseSmartResult(official).storyDate,'2032-04-05','reasoning_content is never the official answer');
});

test('空回复、明确上限截断、含糊多份、半截和无关对象严格分开',()=>{
 const failures=[
  [{choices:[{message:{content:'',reasoning_content:'{"storyDate":"2099-01-01"}'},finish_reason:'stop'}]},'reasoningOnly'],
  [{content:'',reasoning:'{"storyDate":"2099-01-01"}'},'reasoningOnly'],
  [{choices:[]},'emptyReply'],
  [{content:[{type:'reasoning',text:'{"storyDate":"2099-01-01"}'}]},'reasoningOnly'],
  ['<think>{"storyDate":"2099-01-01"}</think>','reasoningOnly'],
  [{choices:[{message:{content:'{"storyDate":null,"events":[]}'},finish_reason:'length'}]},'truncated'],
  [{status:'incomplete',incomplete_details:{reason:'max_output_tokens'},content:'{"storyDate":null,"events":[]}'},'truncated'],
  ['{"storyDate":null,"events":[]}\n{"storyDate":"2032-04-05","events":[]}','format'],
  ['{"storyDate":null,"events":[]','format'],
  ['{"note":"unrelated"}','format'],
  [{note:'unrelated'},'format'],
 ];
 for(const [value,kind] of failures)assert.throws(()=>parseSmartResult(value),error=>smartFailureKind(error)===kind,kind);
 assert.doesNotThrow(()=>parseSmartResult('{}'),'legacy empty JSON object remains compatible');
});

test('独立接口的常见 content、HTTP 200 错误体与 5xx 状态各只请求一次',async()=>{
 let calls=0;
 const direct=await requestCustom({url:'https://api.example.test/v1',model:'m',key:'synthetic-key'},'合成测试',async()=>{calls++;return {ok:true,status:200,json:async()=>({content:'{"storyDate":null,"events":[]}'})};});
 assert.equal(direct,'{"storyDate":null,"events":[]}');assert.equal(calls,1);
 let error=await rejected(requestCustom({url:'https://api.example.test/v1',model:'m',key:'synthetic-key'},'合成测试',async()=>{calls++;return {ok:true,status:200,json:async()=>gateway};}));
 assert.equal(smartFailureKind(error),'server');assert.equal(calls,2);assert.doesNotMatch(error.message,/Bad Gateway|upstream_error|example\.test|synthetic-key/);
 error=await rejected(requestCustom({url:'https://api.example.test/v1',model:'m',key:'synthetic-key'},'合成测试',async()=>{calls++;return {ok:false,status:504};}));
 assert.equal(smartFailureKind(error),'server');assert.equal(calls,3,'no retry');
});

test('官方独立 DeepSeek Flash 默认高档与旧账号缺省一致，低/关闭显式生效，自动输出预算 16384 且手填值优先',async()=>{
 const previous=globalThis.fetch,bodies=[];
 globalThis.fetch=async(url,init)=>{const body=JSON.parse(init.body);bodies.push({url,body});return {ok:true,status:200,json:async()=>({choices:[{message:{content:'{"storyDate":null,"events":[]}'}}]})};};
 const connection={url:'https://api.deepseek.com/v1',model:'deepseek-flash',key:'synthetic-key'};
 const customSettings={smartProfileId:'ruchang-custom:official',smartModels:{'ruchang-custom:official':'deepseek-flash'}};
 assert.equal(smartThinkingLevel({}),'high');assert.equal(smartThinkingLevel({smartThinkingLevel:'off'}),'off');assert.equal(smartThinkingLevel({smartThinkingLevel:'low'}),'low');
 try {
  for(const [extra,effort,testTokens] of [[{},'high',3072],[{smartThinkingLevel:'high'},'high',3072],[{smartThinkingLevel:'low'},'low',3072],[{smartThinkingLevel:'off'},null,1024]]){
   bodies.length=0;
   const settings={...opts,smartAutoEnabled:true,...customSettings,smartMaxTokens:3072,...extra};
   await recognize({},settings,[{mes:'示例剧情',is_user:false}],connection);
   await recognizePrepass({},settings,{is_user:true,mes:'过了三天。'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},connection);
   assert.deepEqual(await testSmartConnection({},settings,connection),{status:'ok'});
   assert.deepEqual(bodies.map(({body})=>body.max_tokens),[3072,effort?3072:1024,testTokens],JSON.stringify(extra));
   for(const {url,body} of bodies){
    assert.equal(new URL(url).origin,'https://api.deepseek.com');assert.equal(body.model,'deepseek-flash');
    if(effort){assert.deepEqual(body.thinking,{type:'enabled'});assert.equal(body.reasoning_effort,effort);}
    else {assert.deepEqual(body.thinking,{type:'disabled'});assert.equal(Object.hasOwn(body,'reasoning_effort'),false);}
   }
  }
  // 用户手填更小或更大的有效输出值：前置/完整/测试都优先沿用，不擅自改写。
  for(const [limit,expected] of [[512,512],[800,800],[4096,4096],[8192,8192],[20000,20000]]){
   bodies.length=0;
   const settings={...opts,smartAutoEnabled:true,...customSettings,smartMaxTokens:limit};
   await recognize({},settings,[{mes:'示例剧情',is_user:false}],connection);
   await recognizePrepass({},settings,{is_user:true,mes:'过了三天。'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},connection);
   assert.deepEqual(await testSmartConnection({},settings,connection),{status:'ok'});
   assert.deepEqual(bodies.map(({body})=>body.max_tokens),[expected,expected,expected],'limit '+limit);
  }
  // 未手填输出值：思考开启且可控时完整/手动（同一识别函数）/前置/测试统一自动 16384；关闭恢复旧预算。
  for(const [level,full,pre,test] of [['high',16384,16384,16384],['low',16384,16384,16384],['off',4096,1024,1024]]){
   bodies.length=0;
   const settings={...opts,smartAutoEnabled:true,...customSettings,smartThinkingLevel:level};
   await recognize({},settings,[{mes:'示例剧情',is_user:false}],connection);
   await recognizePrepass({},settings,{is_user:true,mes:'过了三天。'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},connection);
   assert.deepEqual(await testSmartConnection({},settings,connection),{status:'ok'});
   assert.deepEqual(bodies.map(({body})=>body.max_tokens),[full,pre,test],level+' 自动输出预算');
   assert.equal(Object.hasOwn(settings,'smartMaxTokens'),false,level+' 不写默认值到设置');
  }
 } finally {if(previous===undefined)delete globalThis.fetch;else globalThis.fetch=previous;}
});

test('智能特殊场景仍只用原调用和 dream 字段，不扩大当前轮读取或输出额度',async()=>{
 const calls=[];
 const openai={createGenerationParameters:(settings,model,type,messages)=>({chat_completion_source:'openai',model:model||'mock-model',messages,stream:true,max_tokens:16})};
 const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async body=>{const request={prompt:body.messages.map(item=>item.content).join('\n'),responseLength:body.max_tokens};calls.push(request);return {events:[],intimacy:{happened:true,protection:'no',dream:true}};}}};
 const messages=[{mes:'合成旧轮玩家',is_user:true},{mes:'合成旧轮角色'},{mes:'合成当前玩家',is_user:true},{mes:'窗'.repeat(21000)+'在精神连接中，我们做了爱。'}];
 const result=await recognize(context,opts,messages,null,openai);
 assert.equal(calls.length,1);
 assert.deepEqual(result.intimacy,{happened:true,protection:false,dream:true});
 const [{prompt,responseLength}]=calls;
 assert.equal(responseLength,4096);
 const [rules,story]=prompt.split('剧情：\n');
 assert.match(rules,/dream 仅在本段计入的性行为明确发生于梦境、幻境、虚拟或精神场景时为 true/);
 assert.match(rules,/普通虚构题材不算梦/);
 assert.match(rules,/旁人、猜测、回忆、回顾、事后痕迹均不算/);
 assert.match(rules,/protection 仅在原文明确本次实际使用且有效时为 yes/);
 assert.match(rules,/明确未用或失效为 no/);
 assert.match(rules,/未写、只有用品在场、仅非性交行为或无性行为均为 unknown/);
 assert.match(story,/^（当前一轮太长，只保留了后面部分）/);
 assert.match(story,/在精神连接中，我们做了爱。$/);
 assert.doesNotMatch(story,/合成旧轮|合成当前玩家/);
 await recognize(context,{...opts,intimacyRecord:false},messages,null,openai);
 assert.equal(calls.length,2);
 assert.equal(result.inputChars,20000);
 assert.equal(story.slice(-20000),messages.at(-1).mes.slice(-20000));
 assert.equal(story,calls[1].prompt.split('剧情：\n')[1],'额外说明不挤占正文上限');
 assert.doesNotMatch(calls[1].prompt,/"intimacy"/);
});

test('独立连接严格按精确 Flash 模型隔离：非 Flash 与相似模型不注入 thinking，兼容 Flash 未选默认高',async()=>{
 const nonFlash=[
  {url:'https://api.deepseek.com/v1',model:'deepseek-reasoner',name:'DeepSeek Flash'},
  {url:'https://api.deepseek.com/v1',model:'my-deepseek-flash'},
 ];
 for(const connection of nonFlash){let body;await requestCustom({...connection,key:'synthetic-key'},'合成请求',async(url,init)=>{body=JSON.parse(init.body);return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};});assert.equal(Object.hasOwn(body,'thinking'),false,JSON.stringify(connection));assert.equal(Object.hasOwn(body,'reasoning_effort'),false,JSON.stringify(connection));assert.equal(body.max_tokens,4096);}
 for(const connection of [
  {url:'https://api.deepseek.com/v1',model:'deepseek-flash'},
  {url:'https://api.deepseek.com.evil.example/v1',model:'deepseek-flash'},
  {url:'https://proxy.example/v1/deepseek',model:'deepseek-flash',name:'DeepSeek 官方'},
  {url:'http://api.deepseek.com/v1',model:'deepseek-flash'},
  {url:'https://api.deepseek.com:444/v1',model:'deepseek-flash'},
 ]){
  let body;await requestCustom({...connection,key:'synthetic-key'},'合成请求',async(url,init)=>{body=JSON.parse(init.body);return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};});
  assert.deepEqual(body.thinking,{type:'enabled'},JSON.stringify(connection));assert.equal(body.reasoning_effort,'high',JSON.stringify(connection));assert.equal(body.max_tokens,4096);
 }
});

test('酒馆原生 DeepSeek 仅确定官方 Flash 且无代理时做本次思考覆盖：默认/高/低/关闭与显式模型一致',async()=>{
 const response={content:'{"storyDate":null,"events":[]}'};
 const runSaved=async(saved,smartModels={},extra={})=>{let sent;const context={ConnectionManagerRequestService:{sendRequest:async(...args)=>{sent=args;return response;}}};await recognize(context,{...opts,smartProfileId:'saved',smartModels,...extra},[{mes:'示例剧情'}],null,null,saved);return sent;};
 let sent=await runSaved({route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash','api-url':'https://api.deepseek.com/v1'}});
 assert.equal(Object.hasOwn(sent[3],'overridePayload'),false);assert.deepEqual(sent[4],{include_reasoning:true,reasoning_effort:'high'});assert.equal(sent[2],16384,'酒馆已存原生默认高档自动输出 16384');
 sent=await runSaved({route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash','api-url':'https://api.deepseek.com/v1'}},{},{smartThinkingLevel:'low'});
 assert.deepEqual(sent[4],{include_reasoning:true,reasoning_effort:'low'});
 sent=await runSaved({route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash','api-url':'https://api.deepseek.com/v1'}},{},{smartThinkingLevel:'off'});
 assert.deepEqual(sent[4],{include_reasoning:false},'明确关闭保留原关闭方式且不附带强度');
 sent=await runSaved({route:{selected:'openai',source:'deepseek'},profile:{model:'old'}},{saved:'deepseek-flash'});
 assert.equal(Object.hasOwn(sent[3],'overridePayload'),false);assert.deepEqual(sent[4],{model:'deepseek-flash',include_reasoning:true,reasoning_effort:'high'});
 sent=await runSaved({route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash'}},{saved:'deepseek-reasoner'});
 assert.deepEqual(sent[4],{model:'deepseek-reasoner'},'the explicit model, not the profile default, decides whether this is Flash');
 for(const saved of [
  {route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-reasoner'}},
  {route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash',proxy:'named-proxy'}},
 ]){sent=await runSaved(saved);assert.equal(Object.hasOwn(sent[3],'overridePayload'),false);assert.equal(Object.hasOwn(sent[4],'include_reasoning'),false);assert.equal(Object.hasOwn(sent[4],'reasoning_effort'),false);}
 sent=await runSaved({route:{selected:'openai',source:'deepseek'},profile:{model:'deepseek-flash','api-url':'https://proxy.example/v1'}});
 assert.deepEqual(sent[4],{include_reasoning:true,reasoning_effort:'high'},'原生 deepseek Flash 自定义地址未选默认高');
 sent=await runSaved({route:{selected:'openai',source:'custom'},profile:{model:'deepseek-flash','api-url':'https://api.deepseek.com/v1'}});
 assert.deepEqual(JSON.parse(sent[4].custom_include_body),{thinking:{type:'enabled'},reasoning_effort:'high'},'已存 custom 官方 Flash 未选默认高');
});

test('酒馆已存 custom 官方 Flash 默认/高/低/关闭只改本次第五参，仍走已选连接和模型',async()=>{
 const calls=[],settings=Object.freeze({...opts,smartProfileId:'saved',smartModels:Object.freeze({saved:'deepseek-flash'})});
 const profile=Object.freeze({model:'saved-default','api-url':'https://api.deepseek.com/v1'});
 const saved=Object.freeze({route:Object.freeze({selected:'openai',source:'custom'}),profile});
 const content='{"storyDate":null,"events":[]}';
 const chatCompletionSettings=Object.freeze({chat_completion_source:'openai',openai_model:'main-model',custom_include_body:'',custom_exclude_body:' '});
 const context={chatCompletionSettings,generateRaw:()=>assert.fail('no main fallback'),ConnectionManagerRequestService:{sendRequest:async(id,_prompt,maxTokens,options,override)=>{
  calls.push({id,maxTokens,options,override});return {content,reasoning:'不作为正式内容'};
 }}};
 await recognize(context,settings,[{mes:'合成当前剧情'}],null,null,saved);
 assert.deepEqual(await testSmartConnection(context,settings,null,null,saved),{status:'ok'});
 assert.deepEqual(calls.map(call=>call.maxTokens),[16384,16384],'未手填输出值时思考开启自动 16384');
 for(const {id,options,override} of calls){
  assert.equal(id,'saved');assert.equal(options.stream,false);assert.equal(options.extractData,false);assert.ok(options.signal instanceof AbortSignal);
  assert.equal(Object.hasOwn(options,'overridePayload'),false);
  assert.deepEqual(override,{model:'deepseek-flash',custom_include_body:JSON.stringify({thinking:{type:'enabled'},reasoning_effort:'high'})});
 }
 assert.equal(profile.model,'saved-default');assert.equal(chatCompletionSettings.openai_model,'main-model');
 await recognize(context,{...settings,smartThinkingLevel:'low'},[{mes:'合成当前剧情'}],null,null,saved);
 assert.deepEqual(calls.at(-1).override,{model:'deepseek-flash',custom_include_body:JSON.stringify({thinking:{type:'enabled'},reasoning_effort:'low'})});
 await recognize(context,{...settings,smartThinkingLevel:'off'},[{mes:'合成当前剧情'}],null,null,saved);
 assert.deepEqual(calls.at(-1).override,{model:'deepseek-flash',custom_include_body:JSON.stringify({thinking:{type:'disabled'}})});
 assert.equal(calls.at(-1).maxTokens,4096,'关闭思考完整识别恢复默认 4096');
 assert.deepEqual(await testSmartConnection(context,{...settings,smartThinkingLevel:'off'},null,null,saved),{status:'ok'});
 assert.equal(calls.at(-1).maxTokens,1024,'关闭思考测试连接保留原 1024 上限');
 await recognize(context,{...settings,smartMaxTokens:2048},[{mes:'合成当前剧情'}],null,null,saved);
 assert.equal(calls.at(-1).maxTokens,2048,'手填输出值不被自动预算覆盖');
 await testSmartConnection(context,{...settings,smartMaxTokens:2048},null,null,saved);
 assert.equal(calls.at(-1).maxTokens,2048,'思考开启手填更小值优先');
 await recognize(context,{...settings,smartModels:{}},[{mes:'合成当前剧情'}],null,null,{...saved,profile:{...profile,model:'deepseek-flash'}});
 assert.deepEqual(calls.at(-1).override,{custom_include_body:JSON.stringify({thinking:{type:'enabled'},reasoning_effort:'high'})});
 assert.equal(calls.filter(call=>call.id==='saved').length,8);
});

test('官方 Flash 自定义连接的根地址与 v1 地址兼容末尾斜杠',async()=>{
 for(const suffix of ['', '/', '/v1', '/v1/']){
  const saved={route:{selected:'openai',source:'custom'},profile:{model:'deepseek-flash','api-url':'https://api.deepseek.com'+suffix}};
  let sent;const context={ConnectionManagerRequestService:{sendRequest:async(...args)=>{sent=args;return {content:'{"events":[]}'}}}};
  await recognize(context,{...opts,smartProfileId:'saved'},[{mes:'普通剧情。'}],null,null,saved);
  assert.deepEqual(JSON.parse(sent[4].custom_include_body),{thinking:{type:'enabled'},reasoning_effort:'high'});
 }
});

test('酒馆已存 custom 保留无关 body、不借当前连接 body，代理/风险/其他模型不注入',async()=>{
 const base={model:'deepseek-flash','api-url':'https://api.deepseek.com/v1'},route={selected:'openai',source:'custom'};
 const high={custom_include_body:JSON.stringify({thinking:{type:'enabled'},reasoning_effort:'high'})};
 const variants=[
  {profile:{proxy:'synthetic-proxy'},expected:{}},
  {profile:{'api-url':'https://relay.example.test/v1'},expected:high},
  {profile:{'api-url':'https://api.deepseek.com.example.test/v1'},expected:high},
  {profile:{'api-url':'http://api.deepseek.com/v1'},expected:high},
  {profile:{'api-url':'https://api.deepseek.com:443/v1'},expected:high},
  {profile:{'api-url':'https://api.deepseek.com/v1/proxy/'},expected:high},
  {profile:{'api-url':'https://api.deepseek.com/v1/chat/completions'},expected:high},
  {profile:{'api-url':'https://api.deepseek.com/v1?relay=1'},expected:high},
  {model:'deepseek-reasoner',expected:{model:'deepseek-reasoner'}},{model:'custom-deepseek-flash',expected:{model:'custom-deepseek-flash'}},
  {profile:{model:'deepseek-reasoner'},expected:{}},{route:{selected:'openai',source:'openrouter'},expected:{}},
  {profile:{'custom-include-body':'thinking: {type: enabled}'},expected:{}},
  {profile:{custom_include_body:'{"temperature":0.25}'},expected:{custom_include_body:JSON.stringify({temperature:0.25,thinking:{type:'enabled'},reasoning_effort:'high'})}},
  {profile:{custom_exclude_body:'- thinking'},expected:{}},
  {current:{custom_include_body:'temperature: 0.25'},expected:high},
  {current:{custom_exclude_body:'- thinking'},expected:high},
 ];
 for(const variant of variants){
  const profile=Object.freeze({...base,...variant.profile}),current=Object.freeze({...variant.current});let calls=0,override;
  const context={chatCompletionSettings:current,ConnectionManagerRequestService:{sendRequest:async(_id,_prompt,_max,_options,payload)=>{calls++;override=payload;return {content:'{"storyDate":null,"events":[]}'};}}};
  const settings={...opts,smartProfileId:'saved',smartModels:{saved:variant.model}};
  await recognize(context,settings,[{mes:'合成当前剧情'}],null,null,{profile,route:variant.route||route});
  assert.equal(calls,1);assert.deepEqual(override,variant.expected,JSON.stringify(variant));
 }
 // 本次扩展：大小写/首尾空格与可信完整别名都算作 Flash，可以显式选档（默认档仍是高）。
 for(const [model,expected] of [['DeepSeek-Flash','DeepSeek-Flash'],['  deepseek-flash  ','deepseek-flash'],['deepseek-v4.1-flash-1214','deepseek-v4.1-flash-1214'],['deepseek/deepseek-v4.1-flash-1214','deepseek/deepseek-v4.1-flash-1214']]){
  let override;const context={chatCompletionSettings:{},ConnectionManagerRequestService:{sendRequest:async(_id,_prompt,_max,_options,payload)=>{override=payload;return {content:'{"storyDate":null,"events":[]}'};}}};
  await recognize(context,{...opts,smartProfileId:'saved',smartModels:{saved:model}},[{mes:'合成当前剧情'}],null,null,{profile:{...base},route});
  assert.deepEqual(override,{model:expected,custom_include_body:JSON.stringify({thinking:{type:'enabled'},reasoning_effort:'high'})},'now recognized: '+model);
 }
});

test('酒馆当前原生 DeepSeek 保持原模型选择和安全路径，思考档位按设置并显式传强度，关闭保留原方式',async()=>{
 // 原 generateRaw 兜底已移除：缺少参数构造/发送服务时明确 setup 拒绝，绝不回落 generateRaw。
 let rawCalls=0;
 const current={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'deepseek',reverse_proxy:''},getChatCompletionModel:()=> 'deepseek-flash',generateRaw:async()=>{rawCalls++;return '{"storyDate":null,"events":[]}';}};
 await assert.rejects(recognize(current,opts,[{mes:'示例剧情'}]),e=>smartFailureKind(e)==='setup');
 assert.equal(rawCalls,0,'无直发服务时不回落 generateRaw');

 let currentData,currentCreate=0;const currentSupported={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'deepseek',reverse_proxy:''},getChatCompletionModel:()=> 'deepseek-flash',ChatCompletionService:{sendRequest:async data=>{currentData=data;return '{"storyDate":null,"events":[]}';}}};
 const currentOpenAI={createGenerationParameters:async(settings,model)=>{currentCreate++;assert.equal(model,'deepseek-flash');return {}}};await recognize(currentSupported,opts,[{mes:'示例剧情'}],null,currentOpenAI);
 assert.equal(currentData.model,'deepseek-flash');assert.equal(currentData.include_reasoning,true);assert.equal(currentData.reasoning_effort,'high');assert.equal(currentData.max_tokens,16384);assert.equal(currentCreate,1);
 await recognize(currentSupported,{...opts,smartThinkingLevel:'low'},[{mes:'示例剧情'}],null,currentOpenAI);
 assert.equal(currentData.include_reasoning,true);assert.equal(currentData.reasoning_effort,'low');
 await recognize(currentSupported,{...opts,smartThinkingLevel:'off'},[{mes:'示例剧情'}],null,currentOpenAI);
 assert.equal(currentData.include_reasoning,false);assert.equal(Object.hasOwn(currentData,'reasoning_effort'),false,'关闭时不保留冲突强度');
 assert.deepEqual(await testSmartConnection(currentSupported,opts,null,currentOpenAI),{status:'ok'});
 assert.equal(currentData.max_tokens,16384,'思考开启测试连接自动使用 16384');
 await recognize(currentSupported,{...opts,smartMaxTokens:2048},[{mes:'示例剧情'}],null,currentOpenAI);
 assert.equal(currentData.max_tokens,2048,'手填输出值优先');
 assert.deepEqual(await testSmartConnection(currentSupported,{...opts,smartMaxTokens:20000},null,currentOpenAI),{status:'ok'});
 assert.equal(currentData.max_tokens,20000,'手填更大输出值优先');
 await testSmartConnection(currentSupported,{...opts,smartThinkingLevel:'off'},null,currentOpenAI);
 assert.equal(currentData.max_tokens,1024,'思考关闭测试连接保留 1024');
 assert.equal(currentCreate,7);

 let sentData,createCalls=0;const selected={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'deepseek',reverse_proxy:''},ChatCompletionService:{sendRequest:async data=>{sentData=data;return '{"storyDate":null,"events":[]}';}}};
 const openai={createGenerationParameters:async()=>{createCalls++;return {include_reasoning:false,reasoning_effort:'low'}}};await recognize(selected,{...opts,smartModels:{'':'deepseek-flash'}},[{mes:'示例剧情'}],null,openai);
 assert.equal(sentData.model,'deepseek-flash');assert.equal(sentData.max_tokens,16384);assert.equal(sentData.include_reasoning,true);assert.equal(sentData.reasoning_effort,'high');assert.equal(createCalls,1);
 selected.chatCompletionSettings={chat_completion_source:'custom',custom_url:'https://api.deepseek.com/v1',custom_include_body:'',custom_exclude_body:''};await recognize(selected,{...opts,smartModels:{'':'deepseek-flash'}},[{mes:'示例剧情'}],null,{createGenerationParameters:async()=>({})});
 assert.equal(Object.hasOwn(sentData,'include_reasoning'),false,'custom/current proxy route is not forced even on the official-looking URL');
 assert.equal(Object.hasOwn(sentData,'reasoning_effort'),false);
 await assert.rejects(recognize({mainApi:'unsupported',generateRaw(){throw new Error('must not run');}},{...opts,smartModels:{'':'deepseek-flash'}},[{mes:'示例剧情'}],null,openai),/不支持/);
});

test('正式识别和测试连接共用分类，错误包装不重试也不写成格式成功',async()=>{
 let reply=gateway,calls=0;
 const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('no generateRaw');},ChatCompletionService:{sendRequest:async()=>{calls++;if(reply instanceof Error)throw reply;return reply;}}};
 const openai={createGenerationParameters:(settings,model,type,messages)=>({chat_completion_source:'openai',model:model||'mock-model',messages,stream:true,max_tokens:16})};
 assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'failed',reason:'server'});assert.equal(calls,1);
 reply='{"storyDate":null,"events":[{"title":"Bad Gateway","date":"2032-04-05","type":"other"}]}';
 assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'ok'});assert.equal(calls,2);
 reply='普通但不是 JSON';assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'format'});assert.equal(calls,3);
 const caused=new Error('通用请求失败');caused.cause={statusCode:503};reply=caused;
 assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'failed',reason:'server'});assert.equal(calls,4);
 reply=new Error('原因不可获得');assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'failed',reason:'other'});assert.equal(calls,5);
 reply={choices:[{message:{content:'',reasoning_content:'{"storyDate":null}'},finish_reason:'stop'}]};
 assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'failed',reason:'reasoningOnly'});assert.equal(calls,6);
 reply={choices:[{message:{content:'{"storyDate":null'},finish_reason:'length'}]};
 assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'failed',reason:'truncated'});assert.equal(calls,7);
 reply='{"storyDate":null';assert.deepEqual(await testSmartConnection(context,opts,null,openai),{status:'format'});assert.equal(calls,8);

 let savedCalls=0,savedReply=gateway;
 const savedContext={ConnectionManagerRequestService:{sendRequest:async()=>{savedCalls++;if(savedReply instanceof Error)throw savedReply;return savedReply;}}};
 const savedSettings={...opts,smartProfileId:'saved-connection',smartModels:{}},saved={route:{selected:'openai',source:'openai'}};
 let error=await rejected(recognize(savedContext,savedSettings,[{mes:'示例当前剧情',is_user:false}],null,null,saved));
 assert.equal(smartFailureKind(error),'server');assert.equal(savedCalls,1,'saved tavern connection is not retried');
 savedReply=new Error('https://secret.example/v1 Bearer sk-synthetic Bad Gateway');savedReply.cause={status:502};
 error=await rejected(recognize(savedContext,savedSettings,[{mes:'示例下一段剧情',is_user:false}],null,null,saved));
 assert.equal(smartFailureKind(error),'server');assert.doesNotMatch(error.message,/secret|sk-|https?:|Bad Gateway/);assert.equal(savedCalls,2);
});

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22synthetic.png%22";
async function indexHooks() {
 const handlers={},shared={},active={chatId:undefined,characterId:0,groupId:null,characters:[{name:'示例角色',avatar:'synthetic.png'}],name1:'示例玩家',name2:'示例角色',chat:[],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{},eventSource:{on:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}};
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return []}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${PERSONA}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22synthetic%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI()%7Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`);
 source+=`\nexport {smartErrorKind as __smartErrorKind,notifySmartFailure as __notifySmartFailure};\n// ${Math.random()}\n`;
 return import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
}

test('自动失败提示按安全类别给短句，一次失败只提示一次且未知不归咎设置',async()=>{
 const previous=globalThis.toastr,notices=[];globalThis.toastr={warning:(...args)=>notices.push(args)};
 try {
  const hooks=await indexHooks();
  const cause=new Error('外层通用失败');cause.cause={status:502};assert.equal(hooks.__smartErrorKind(cause),'server');
  hooks.__notifySmartFailure('server');
  assert.equal(notices.length,1);assert.equal(notices[0][0],'上游服务异常，已保留本地结果。');
  assert.deepEqual(notices[0][2],{timeOut:5000,preventDuplicates:true});
  hooks.__notifySmartFailure('other');assert.equal(notices.at(-1)[0],'智能识别失败，已保留本地结果。');
  hooks.__notifySmartFailure('auth');assert.equal(notices.at(-1)[0],'智能识别鉴权失败，已保留本地结果。');
  assert.equal(notices.length,3,'each invocation emits once through the first available toast channel');
  for(const [kind,text] of [['emptyReply','未返回可用正文，原因不明'],['reasoningOnly','只返回了思考，没有正文'],['filtered','接口已过滤或拒绝生成'],['truncated','输出达到上限，未生成完整结果']]) { hooks.__notifySmartFailure(kind); assert.equal(notices.at(-1)[0],text+'。'); }
  assert.equal(notices.length,7);
  hooks.__notifySmartFailure('__proto__');assert.equal(notices.at(-1)[0],'智能识别失败，已保留本地结果。');
  assert.doesNotMatch(notices.map(item=>item[0]).join('\n'),/secret|sk-|https?:|请检查所选连接/);
 } finally {if(previous===undefined)delete globalThis.toastr;else globalThis.toastr=previous;}
});
