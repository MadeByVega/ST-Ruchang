import test from 'node:test';
import assert from 'node:assert/strict';
import {recognize,testSmartConnection,smartFailureKind} from '../smart.js';

const opts={enabled:true,smartEnabled:true,intimacyRecord:false,weatherEnabled:false};
const messages=[{mes:'合成当前剧情。',is_user:false,send_date:'current'}];

function host({current={chat_completion_source:'openai'},build,model='main-model'}) {
 const calls=[];
 const context={
  mainApi:'openai',chatCompletionSettings:current,getChatCompletionModel:()=>model,
  generateRaw:()=>{throw new Error('不得回落主连接 generateRaw');},
  ChatCompletionService:{sendRequest:async(...args)=>{calls.push(args);return '{"storyDate":null,"events":[]}';}},
 };
 const openai={createGenerationParameters:build};
 return {context,openai,calls};
}

test('当前连接同时兼容旧平铺与 ST/TT generate_data 包装，只发送内层安全副本',async()=>{
 for(const kind of ['flat','st','tt']){
  const current={chat_completion_source:'custom',custom_url:'https://synthetic.example.test/v1',reverse_proxy:'https://proxy.example.test/v1',proxy_password:'synthetic-proxy-secret',custom_include_body:'',custom_exclude_body:''};
  Object.freeze(current);
  let returned,builtPrompt='';
  const inner={
   chat_completion_source:'custom',model:'host-default',messages:[{role:'user',content:'host-body'}],stream:true,max_tokens:12,
   tools:[{type:'function',function:{name:'synthetic'}}],tool_choice:'auto',temperature:0.35,top_p:0.8,presence_penalty:0.1,
   custom_url:current.custom_url,reverse_proxy:current.reverse_proxy,proxy_password:current.proxy_password,
   custom_include_body:'',custom_exclude_body:'',enable_web_search:true,request_images:true,
  };
  const {context,openai,calls}=host({current,build:(snapshot,_model,_type,builtMessages)=>{
   assert.equal(snapshot.chat_completion_source,'custom');
   builtPrompt=builtMessages[0].content;
   // Mutating the host copy must not touch the real current connection.
   snapshot.custom_url='https://mutated.example.test/v1';
   if(kind==='flat'){
    returned={...inner,messages:builtMessages,model:'old',chat_completion_source:snapshot.chat_completion_source};
    return returned;
   }
   returned={
    generate_data:{...inner,messages:builtMessages,chat_completion_source:snapshot.chat_completion_source},
    stream:kind==='tt',
    canMultiSwipe:{enabled:true,kind},
    ...(kind==='tt'?{providerExtras:{synthetic:true}}:{}),
   };
   return returned;
  }});
  assert.equal(current.custom_url,'https://synthetic.example.test/v1');
  await recognize(context,{...opts,smartModels:{'':'chosen-model'}},messages,null,openai);
  assert.equal(calls.length,1,kind);
  const [body,stream,signal]=calls[0];
  assert.equal(stream,false,kind);assert.ok(signal instanceof AbortSignal,kind);
  assert.equal(Object.hasOwn(body,'generate_data'),false,kind+' 不把外壳当请求体');
  assert.equal(body.chat_completion_source,'custom',kind);
  assert.equal(body.custom_url,'https://synthetic.example.test/v1',kind);
  assert.equal(body.reverse_proxy,'https://proxy.example.test/v1',kind);
  assert.equal(body.proxy_password,'synthetic-proxy-secret',kind);
  assert.equal(body.custom_include_body,'',kind);assert.equal(body.custom_exclude_body,'',kind);
  assert.equal(body.model,'chosen-model',kind);assert.equal(body.max_tokens,4096,kind);
  assert.equal(body.stream,false,kind);assert.equal(body.enable_web_search,false,kind);assert.equal(body.request_images,false,kind);
  assert.equal(body.temperature,0.35,kind);assert.equal(body.top_p,0.8,kind);assert.equal(body.presence_penalty,0.1,kind);
  assert.deepEqual(body.messages,[{role:'user',content:builtPrompt}],kind);
  assert.match(body.messages[0].content,/合成当前剧情。/,kind);
  assert.equal(Object.hasOwn(body,'tools'),false,kind);assert.equal(Object.hasOwn(body,'tool_choice'),false,kind);
  if(kind==='flat')assert.equal(returned.model,'old','返回对象未被原地改写');
  else {
   assert.equal(returned.generate_data.model,'host-default','内层未被原地改写');
   assert.equal(returned.generate_data.stream,true,'内层 stream 未被原地改写');
   assert.ok(Array.isArray(returned.generate_data.tools),'内层工具字段未被原地改写');
   assert.equal(returned.stream,kind==='tt','外壳 stream 未用于发送');
  }
 }
});

test('ST/TT 包装用于测试连接与官方 Flash 思考档位：默认高档、显式关闭原方式与预算正确',async()=>{
 const current={chat_completion_source:'deepseek',reverse_proxy:''};
 const prompts=[];
 const {context,openai,calls}=host({current,model:'deepseek-flash',build:(snapshot,_model,_type,builtMessages)=>{
  prompts.push(builtMessages[0].content);
  return {
   generate_data:{chat_completion_source:'deepseek',model:'host',messages:builtMessages,stream:true,max_tokens:9,tools:[{type:'x'}],tool_choice:'auto'},
   stream:true,canMultiSwipe:{enabled:true},
  };
 }});
 await recognize(context,{...opts,smartMaxTokens:3072},messages,null,openai);
 assert.deepEqual(await testSmartConnection(context,{...opts,smartMaxTokens:3072},null,openai),{status:'ok'});
 assert.equal(calls.length,2);
 for(const [body,stream,signal] of calls){
  assert.equal(body.chat_completion_source,'deepseek');
  assert.equal(body.model,'deepseek-flash');assert.equal(body.include_reasoning,true);assert.equal(body.reasoning_effort,'high');
  assert.equal(body.stream,false);assert.equal(Object.hasOwn(body,'tools'),false);assert.equal(Object.hasOwn(body,'tool_choice'),false);
  assert.equal(stream,false);assert.ok(signal instanceof AbortSignal);
 }
 assert.deepEqual(calls.map(call=>call[0].max_tokens),[3072,3072],'开启思考前置/测试可用已保存上限');
 assert.match(prompts[0],/合成当前剧情/);assert.notEqual(prompts[1],prompts[0]);
 // 明确关闭思考：保持旧关闭方式和 1024 测试上限。
 const off=host({current,model:'deepseek-flash',build:(snapshot,_model,_type,builtMessages)=>({generate_data:{chat_completion_source:'deepseek',model:'host',messages:builtMessages,stream:true},stream:true,canMultiSwipe:{enabled:true}})});
 await recognize(off.context,{...opts,smartMaxTokens:3072,smartThinkingLevel:'off'},messages,null,off.openai);
 assert.deepEqual(await testSmartConnection(off.context,{...opts,smartMaxTokens:3072,smartThinkingLevel:'off'},null,off.openai),{status:'ok'});
 assert.equal(off.calls[0][0].include_reasoning,false);assert.equal(Object.hasOwn(off.calls[0][0],'reasoning_effort'),false);
 assert.deepEqual(off.calls.map(call=>call[0].max_tokens),[3072,1024]);
});

test('TT 旧平铺主机缺少 chat_completion_source 或 custom_url 时从已核对的当前连接补全，不误投默认 OpenAI',async()=>{
 for(const current of [
  {chat_completion_source:'custom',custom_url:'https://synthetic.example.test/v1',reverse_proxy:'https://proxy.example.test/v1',proxy_password:'synthetic-proxy-secret',custom_include_body:'',custom_exclude_body:''},
  {chat_completion_source:'openai'},
  {chat_completion_source:'deepseek'},
 ]){
  const frozen=structuredClone(current);Object.freeze(frozen);
  const {context,openai,calls}=host({current:frozen,build:(snapshot,_model,_type,builtMessages)=>({
   model:'old',messages:builtMessages,temperature:0.25,
   ...(snapshot.chat_completion_source==='custom'?{reverse_proxy:snapshot.reverse_proxy,proxy_password:snapshot.proxy_password,custom_include_body:'',custom_exclude_body:''}:{}),
  })});
  await recognize(context,{...opts,smartModels:{'':'chosen-model'}},messages,null,openai);
  assert.equal(calls.length,1,frozen.chat_completion_source);
  const [body,stream,signal]=calls[0];
  assert.equal(body.chat_completion_source,frozen.chat_completion_source);
  assert.equal(body.model,'chosen-model');assert.equal(body.max_tokens,4096);assert.equal(body.stream,false);
  assert.equal(body.temperature,0.25);assert.equal(stream,false);assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(body.messages,[{role:'user',content:body.messages[0].content}]);assert.match(body.messages[0].content,/合成当前剧情/);
  if(frozen.chat_completion_source==='custom'){
   assert.equal(body.custom_url,'https://synthetic.example.test/v1','缺少的 custom_url 补自当前连接真实地址');
   assert.equal(body.reverse_proxy,'https://proxy.example.test/v1');assert.equal(body.proxy_password,'synthetic-proxy-secret');
  }
 }
 // 包装内层缺少 custom_url 时同样补齐当前主连接地址，保留代理参数。
 const wrappedCurrent={chat_completion_source:'custom',custom_url:'https://synthetic.example.test/v1',reverse_proxy:'https://proxy.example.test/v1',proxy_password:'synthetic-proxy-secret'};
 const wrapped=host({current:Object.freeze({...wrappedCurrent}),build:(_s,_m,_t,builtMessages)=>({
  generate_data:{chat_completion_source:'custom',messages:builtMessages,model:'old',reverse_proxy:'https://proxy.example.test/v1',proxy_password:'synthetic-proxy-secret'},
  stream:true,canMultiSwipe:{},
 })});
 await recognize(wrapped.context,{...opts,smartModels:{'':'chosen-model'}},messages,null,wrapped.openai);
 assert.equal(wrapped.calls[0][0].chat_completion_source,'custom');
 assert.equal(wrapped.calls[0][0].custom_url,'https://synthetic.example.test/v1');
});

test('损坏包装、错渠道和空壳在发送前拒绝，不回落主连接也不补发',async()=>{
 const openaiBase={withSwipe:{stream:true,canMultiSwipe:{enabled:true}}};
 const cases=[
  ['null',{current:{chat_completion_source:'openai'},build:()=>null}],
  ['array',{current:{chat_completion_source:'openai'},build:()=>[]}],
  ['primitive',{current:{chat_completion_source:'openai'},build:()=>'body'}],
  ['null-inner',{current:{chat_completion_source:'openai'},build:()=>({generate_data:null,stream:true,canMultiSwipe:{}})}],
  ['array-inner',{current:{chat_completion_source:'openai'},build:()=>({generate_data:[],stream:true,canMultiSwipe:{}})}],
  ['string-inner',{current:{chat_completion_source:'openai'},build:()=>({generate_data:'body'})}],
  ['empty-inner',{current:{chat_completion_source:'openai'},build:()=>({generate_data:{},stream:true})}],
  ['no-messages',{current:{chat_completion_source:'openai'},build:()=>({generate_data:{chat_completion_source:'openai',model:'x'}})}],
  ['missing-inner-shell',{current:{chat_completion_source:'openai'},build:()=>({...openaiBase.withSwipe})}],
  ['wrapped-wrong-source',{current:{chat_completion_source:'custom',custom_url:'https://synthetic.example.test/v1'},build:()=>({generate_data:{chat_completion_source:'openai',messages:[{role:'user',content:'x'}]}})}],
  ['wrapped-wrong-source-2',{current:{chat_completion_source:'openai'},build:()=>({generate_data:{chat_completion_source:'custom',custom_url:'https://synthetic.example.test/v1',messages:[{role:'user',content:'x'}]}})}],
  ['wrapped-outer-wrong-source',{current:{chat_completion_source:'openai'},build:()=>({generate_data:{chat_completion_source:'openai',messages:[{role:'user',content:'x'}]},chat_completion_source:'custom'})}],
  ['flat-wrong-source',{current:{chat_completion_source:'openai'},build:()=>({chat_completion_source:'custom',messages:[{role:'user',content:'x'}]})}],
  ['custom-missing-address',{current:{chat_completion_source:'custom',custom_url:''},build:()=>({messages:[{role:'user',content:'x'}]})}],
  ['custom-missing-address-wrapper',{current:{chat_completion_source:'custom'},build:()=>({generate_data:{chat_completion_source:'custom',messages:[{role:'user',content:'x'}]}})}],
 ];
 for(const [name,{current,build}] of cases){
  const {context,openai,calls}=host({current,build});
  let rawCalls=0;context.generateRaw=()=>{rawCalls++;return '{"events":[]}';};
  await assert.rejects(recognize(context,{...opts,smartModels:{'':'chosen-model'}},messages,null,openai),/无法构造/,name);
  assert.equal(calls.length,0,name+' 不发请求');
  assert.equal(rawCalls,0,name+' 不回落主连接');
  const testResult=await testSmartConnection(context,{...opts,smartModels:{'':'chosen-model'}},null,openai);
  assert.equal(testResult.status,'failed',name);assert.equal(testResult.reason,'setup',name);
  assert.equal(calls.length,0,name+' 测试连接也不发请求');
  assert.equal(rawCalls,0,name);
  try{await recognize(context,{...opts,smartModels:{'':'chosen-model'}},messages,null,openai);}catch(error){assert.equal(smartFailureKind(error),'setup',name);}
 }
});

test('参数构造期间主连接切换或地址变化时拒绝发送，不向旧/新连接串发',async()=>{
 const make=(kind)=>{
  const current={chat_completion_source:'custom',custom_url:'https://one.example.test/v1',reverse_proxy:'',custom_include_body:'',custom_exclude_body:''};
  let built=false;
  const h=host({current,build:async(snapshot,_model,_type,builtMessages)=>{
   if(kind==='replace')h.context.chatCompletionSettings={...current,custom_url:'https://two.example.test/v1'};
   else current.custom_url='https://mutated.example.test/v1';
   built=true;
   return {generate_data:{chat_completion_source:'custom',messages:builtMessages,model:'old'},stream:true};
  }});
  h.mutated=()=>built;
  return h;
 };
 for(const kind of ['replace','mutate']){
  const h=make(kind);let rawCalls=0;h.context.generateRaw=()=>{rawCalls++;return '{"events":[]}';};
  await assert.rejects(recognize(h.context,{...opts,smartModels:{'':'chosen-model'}},messages,null,h.openai),/无法构造/,kind);
  assert.equal(h.mutated(),true,kind);assert.equal(h.calls.length,0,kind+' 不串发');assert.equal(rawCalls,0,kind);
  const testHost=make(kind);let testRaw=0;testHost.context.generateRaw=()=>{testRaw++;return '{"events":[]}';};
  const tested=await testSmartConnection(testHost.context,{...opts,smartModels:{'':'chosen-model'}},null,testHost.openai);
  assert.equal(tested.status,'failed',kind);assert.equal(tested.reason,'setup',kind);
  assert.equal(testHost.mutated(),true,kind);assert.equal(testHost.calls.length,0,kind);assert.equal(testRaw,0,kind);
 }
});
