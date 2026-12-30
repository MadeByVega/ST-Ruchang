import test from 'node:test';
import assert from 'node:assert/strict';
import {globalData,chatData,cycleData,settings} from '../storage.js';
import {recognize,customEndpoint,requestCustom} from '../smart.js';
import {createCustomConnections} from '../custom-connections.js';
import {listModels,getSavedProfile} from '../models.js';
import { withDirectMock } from './helpers/direct-mock.mjs';
function makeContext() {return {extensionSettings:{},chatMetadata:{},saveSettingsDebounced(){},saveMetadataDebounced(){}};}
test('聊天周期独立，选择共享后按 Persona 保存',()=>{
 const a=makeContext(), b=makeContext(); b.extensionSettings=a.extensionSettings;
 cycleData(a,'alice').anchorDate='2026-01-01'; assert.equal(cycleData(b,'alice').anchorDate,null);
 globalData(a).settings.personaSharing=true; assert.equal(cycleData(a,'alice').anchorDate,'2026-01-01');
 assert.equal(cycleData(b,'alice').anchorDate,'2026-01-01'); assert.equal(cycleData(b,'bob').anchorDate,null);
 assert.equal(chatData(a).cycle.anchorDate,'2026-01-01'); assert.equal(settings(a).onboardingDone,false);
});
test('记忆插件默认关闭，周期旧档补默认字段但不迁移旧规律值',()=>{
 const c=makeContext();assert.equal(settings(c).readMemoryPlugins,false);
 c.chatMetadata.ruchang={cycle:{seed:'kept',regularity:'occasional'}};const saved=cycleData(c,'p');
 assert.equal(saved.periodNoticeDays,3);assert.equal(saved.variationDays,3);assert.equal(saved.regularity,'occasional');
 c.chatMetadata.ruchang.cycle.periodNoticeDays=0;assert.equal(cycleData(c,'p').periodNoticeDays,0);
 globalData(c).settings.readMemoryPlugins=true;assert.equal(settings(c).readMemoryPlugins,true);
});
test('默认不请求模型，主动启用并发只允许一次',async()=>{
 let calls=0, finish; const c={generateRaw:()=>{calls++;return new Promise(r=>finish=r);}};
 const messages=[{mes:'2026-01-01'}];
 await assert.rejects(recognize(withDirectMock(c),{enabled:true,smartEnabled:false},messages)); assert.equal(calls,0);
 const first=recognize(withDirectMock(c),{enabled:true,smartEnabled:true},messages);
 await assert.rejects(recognize(withDirectMock(c),{enabled:true,smartEnabled:true},messages)); assert.equal(calls,1);
 finish('{"storyDate":"2026-01-01","events":[]}'); assert.equal((await first).storyDate,'2026-01-01');
});
test('连接配置直接调用，缺参默认发送后 20000 字正文并保留截尾提示',async()=>{
 let args; const c={ConnectionManagerRequestService:{sendRequest:async (...a)=>{args=a;return {content:'{"storyDate":null,"events":[]}'};}}};
 await recognize(withDirectMock(c),{enabled:true,smartEnabled:true,smartProfileId:'profile'},Array.from({length:8},(_,i)=>({mes:String(i).repeat(3000)})),null,null,{profile:{}});
 const note='（当前一轮太长，只保留了后面部分）\n',excerpt=args[1].split('剧情：\n')[1];
 assert.equal(args[0],'profile');assert.equal(args[2],4096);assert.ok(excerpt.startsWith(note));
 assert.equal(excerpt.slice(note.length).split('\n---\n').reduce((sum,text)=>sum+text.length,0),20_000);
 assert.equal(excerpt.includes('00000'),false);
});
test('显式额度只计清理后外发的本轮正文，不扣指令、分隔符或截断标记',async()=>{
 const prompts=[],ctx={generateRaw:async({prompt})=>{prompts.push(prompt);return '{"storyDate":null,"events":[]}';}};
 const opts={enabled:true,smartEnabled:true,smartRounds:2,smartInputChars:5};
 const messages=[{is_user:false,get mes(){throw new Error('不得读取旧楼');}},
  {is_user:true,mes:'甲乙'},{is_user:false,mes:`<think>${'草稿'.repeat(4000)}</think>丙丁戊`}];
 const scope={openingTime:{kind:'year',year:2032,season:'春'}};
 let result=await recognize(withDirectMock(ctx),opts,messages,null,null,null,scope);
 assert.match(prompts[0],/开场时间约束/);
 assert.equal(prompts[0].split('剧情：\n')[1],'甲乙\n---\n丙丁戊');
 assert.equal(result.inputChars,5);assert.equal(result.truncated,false);assert.equal(Object.hasOwn(result,'legacyWindow'),false);
 result=await recognize(withDirectMock(ctx),{...opts,smartInputChars:4,intimacyRecord:false},messages);
 assert.equal(prompts[1].split('剧情：\n')[1],'（当前一轮太长，只保留了后面部分）\n乙\n---\n丙丁戊');
 assert.equal(result.inputChars,4);assert.equal(result.truncated,true);
 for(const key of ['inputChars','truncated'])assert.equal(Object.getOwnPropertyDescriptor(result,key).enumerable,false);
});
test('日常识别分别描述梦内事实与主剧情时间，不把矛盾回复强改为发生',async()=>{
 const opts={enabled:true,smartEnabled:true},prompts=[];
 const ctx={generateRaw:async({prompt})=>{prompts.push(prompt);return {storyDate:null,events:[],intimacy:{happened:prompts.length===1,dream:true,protection:'yes'}};}};
 const messages=[
  {is_user:true,mes:'旧轮提问不外发'},{is_user:false,mes:'旧轮回应不外发'},
  {is_user:true,mes:'翻看旧信和日记。'},{is_user:false,mes:'<plan>私有草稿不外发</plan>旧信写着“2031-04-06，次日出发”。日记记着“2031-04-07，下月启程”。梦里我和你明确发生了性关系，并做了措施。醒来知道现实并没有发生。'},
 ];
 assert.deepEqual((await recognize(withDirectMock(ctx),opts,messages)).intimacy,{happened:true,dream:true,protection:true});
 assert.deepEqual((await recognize(withDirectMock(ctx),opts,messages)).intimacy,{happened:false,dream:true,protection:true});
 const rules=prompts[0].split('剧情：\n')[0];
 assert.match(rules,/dream 仅在本段计入的性行为明确发生于梦境、幻境、虚拟或精神场景时为 true/);
 assert.match(rules,/梦醒后叙述梦中已发生之事仍记 happened=true、dream=true，普通虚构题材不算梦/);
 assert.match(rules,/不借其他段落补推，只计本段实际新发生的事实/);
 assert.match(rules,/旁人、猜测、回忆、回顾、事后痕迹均不算/);
 assert.match(rules,/仅当前玩家与主角色两名成年人之间确有明确性行为时 happened=true/);
 assert.match(rules,/模糊或对象身份不清从严 false/);
 assert.match(rules,/照顾、护理、检查、取暖、揉按缓解胀痛或经期不适/);
 assert.match(rules,/protection 仅在原文明确本次实际使用且有效时为 yes，明确未用或失效为 no/);
 assert.match(rules,/旧信、日记内的日期及“次日”等进展.*计划、梦境.*都不能作为今天或相对推进的证据/);
 assert.match(rules,/无当前时间证据时填 dateEvidence.kind=none/);
 assert.doesNotMatch(prompts[0],/不外发/);
});
test('旧怀孕配置兼容：未启用默认阶段，已启用固定值包括零',()=>{
 const c=makeContext();c.chatMetadata.ruchang={cycle:{seed:'a',pregnancy:{enabled:false,probability:0,conceivedDate:null}}};
 assert.equal(cycleData(c,'p').pregnancy.mode,'phase');assert.equal(cycleData(c,'p').pregnancy.probability,0);
 const d=makeContext();d.chatMetadata.ruchang={cycle:{seed:'b',pregnancy:{enabled:true,probability:0,conceivedDate:null}}};
 assert.equal(cycleData(d,'p').pregnancy.mode,'fixed');cycleData(d,'p').pregnancy.enabled=false;assert.equal(cycleData(d,'p').pregnancy.mode,'fixed');
 const e=makeContext();e.chatMetadata.ruchang={cycle:{seed:'c',pregnancy:{enabled:false,probability:0.5,conceivedDate:'2024-01-01'}}};assert.equal(cycleData(e,'p').pregnancy.mode,'fixed');
});
test('已存连接只向其自身路由取列表，模型覆盖按配置发送',async()=>{
 const profile={id:'p',api:'custom',model:'old','api-url':'https://saved.test/v1','secret-id':'saved-key'};
 const service={getProfile:id=>{assert.equal(id,'p');return profile;},validateProfile:()=>({selected:'openai',source:'custom'}),sendRequest:async(...a)=>{sent=a;return {content:'{"storyDate":null,"events":[]}'};}};
 let sent,request;const ctx={ConnectionManagerRequestService:service,chatCompletionSettings:{chat_completion_source:'custom',custom_url:'https://other.test/v1',proxy_password:'CURRENT-SECRET'},getRequestHeaders:()=>({'X-CSRF-Token':'csrf'})};
 const mock=async(url,opts)=>{request={url,body:JSON.parse(opts.body)};return {ok:true,json:async()=>({data:[{id:'new'}],has_more:false})};};
 assert.deepEqual(await listModels(ctx,'p',null,{proxies:[]},mock),{models:['old','new'],partial:false});
 assert.equal(request.url,'/api/backends/chat-completions/status'); assert.equal(request.body.custom_url,'https://saved.test/v1');
 assert.equal(request.body.secret_id,'saved-key');assert.equal(JSON.stringify(request.body).includes('CURRENT-SECRET'),false);
 await recognize(withDirectMock(ctx),{enabled:true,smartEnabled:true,smartProfileId:'p',smartModels:{p:'new'}},[{mes:'剧情'}],null,null,getSavedProfile(ctx,'p',{proxies:[]}));
 assert.deepEqual(sent[4],{model:'new'});assert.equal(sent[0],'p');
 delete profile['secret-id'];assert.throws(()=>getSavedProfile(ctx,'p',{proxies:[]}),/指定密钥/);
});
test('当前连接仅单次覆盖模型，独立连接从自身地址取列表',async()=>{
 let generated,request; const original={chat_completion_source:'openai',custom_include_body:''};
 const ctx={mainApi:'openai',chatCompletionSettings:original,getChatCompletionModel:()=> 'main',ChatCompletionService:{sendRequest:async x=>{generated=x;return {content:'{"storyDate":null,"events":[]}'};}},getRequestHeaders:()=>({})};
 const oa={createGenerationParameters:async(s,model,type,messages)=>{s.changed=true;return {model,chat_completion_source:s.chat_completion_source,messages,type};}};
 await recognize(withDirectMock(ctx),{enabled:true,smartEnabled:true,smartModels:{'':'alt'}},[{mes:'剧情'}],null,oa);
 assert.equal(generated.model,'alt');assert.equal(generated.max_tokens,4096);assert.equal(original.changed,undefined);
 const conn={model:'old',url:'https://independent.test/v1',key:'key'};
 const fetcher=async(url,opts)=>{request={url,opts};return {ok:true,json:async()=>({data:[{id:'alt'}],has_more:false})};};
 assert.deepEqual(await listModels(ctx,'ruchang-custom:x',{resolve:()=>conn},oa,fetcher),{models:['old','alt'],partial:false});
 assert.equal(request.url,'https://independent.test/v1/models');assert.equal(request.opts.redirect,'error');assert.equal(request.opts.headers.Authorization,'Bearer key');
 let used=false;await assert.rejects(recognize(withDirectMock({mainApi:'novel',generateRaw:()=>{used=true;}}),{enabled:true,smartEnabled:true,smartModels:{'':'alt'}},[{mes:'剧情'}]),/不支持/);assert.equal(used,false);
});
test('代理沿用酒馆原生确认，列表不会绕过确认或偷用当前代理',async()=>{
 let validate=0, sent, calls=0;
 const config={chat_completion_source:'openai',reverse_proxy:'https://proxy.test/v1',proxy_password:'p',custom_include_body:''};
 const ctx={mainApi:'openai',chatCompletionSettings:config,getChatCompletionModel:()=> 'm',ChatCompletionService:{sendRequest:async data=>{sent=data;return {content:'{}'};}}};
 const oa={proxies:[{name:'saved',url:'https://saved-proxy.test/v1',password:'saved'}],createGenerationParameters:async(s,model,_type,messages)=>{assert.equal(s.reverse_proxy,'https://proxy.test/v1');validate++;return {model,messages,reverse_proxy:s.reverse_proxy,proxy_password:s.proxy_password};}};
 const fetcher=async()=>{calls++;throw new Error('must not query');};
 assert.deepEqual(await listModels(ctx,'',null,oa,fetcher),{models:['m'],partial:true});assert.equal(calls,0);
 await recognize(withDirectMock(ctx),{enabled:true,smartEnabled:true,smartModels:{'':'chosen'}},[{mes:'剧情'}],null,oa);
 assert.equal(validate,1);assert.equal(sent.reverse_proxy,config.reverse_proxy);assert.equal(sent.model,'chosen');
 const profile={id:'p',api:'openai',model:'old',proxy:'saved'};
 ctx.ConnectionManagerRequestService={getProfile:()=>profile,validateProfile:()=>({selected:'openai',source:'openai'})};
 assert.deepEqual(await listModels(ctx,'p',null,oa,fetcher),{models:['old'],partial:true});assert.equal(calls,0);
 profile.proxy='missing';assert.throws(()=>getSavedProfile(ctx,'p',oa),/不存在/);
});
test('文本补全连接只访问选定服务器且不复用别处默认密钥',async()=>{
 const profile={api:'vllm',model:'base','api-url':'https://saved.test/v1','secret-id':'own'};
 const c={mainApi:'textgenerationwebui',textCompletionSettings:{type:'vllm',server_urls:{vllm:'https://current.test/v1'}},getRequestHeaders:()=>({}),ConnectionManagerRequestService:{getProfile:()=>profile,validateProfile:()=>({selected:'textgenerationwebui',type:'vllm'})}};
 let sent;const fetcher=async(url,opts)=>{sent=[url,JSON.parse(opts.body)];return {ok:true,json:async()=>({data:[{id:'next'}]})};};
 assert.deepEqual(await listModels(c,'p',null,{proxies:[]},fetcher),{models:['base','next'],partial:true});
 assert.deepEqual(sent,['/api/backends/text-completions/status',{api_type:'vllm',api_server:'https://saved.test/v1',secret_id:'own'}]);
 delete profile['secret-id'];assert.throws(()=>getSavedProfile(c,'p',{proxies:[]}),/指定密钥/);
 let called=false;c.getTextGenServer=()=> 'https://current.test/v1';c.TextCompletionService={processRequest:async()=>{called=true;return {content:'{}'};}};
 await assert.rejects(recognize(c,{enabled:true,smartEnabled:true,smartModels:{'':'next'}},[{mes:'剧情'}]));assert.equal(called,false,'主文本补全不走不安全 processRequest 兜底，明确拒绝');
});
test('独立接口只发送到明确地址，禁止重定向与附带浏览器凭据',async()=>{
 let sent; const mock=async (url,opts)=>{sent={url,opts};return {ok:true,json:async()=>({choices:[{message:{content:'{}'}}]})};};
 const result=await requestCustom({url:'https://api.example.test/v1/',model:'m',key:'test-key'},'剧情片段',mock);
 assert.equal(result,'{}'); assert.equal(sent.url,'https://api.example.test/v1/chat/completions');
 assert.equal(sent.opts.redirect,'error'); assert.equal(sent.opts.credentials,'omit'); assert.equal(sent.opts.mode,'cors');
 assert.equal(sent.opts.headers.Authorization,'Bearer test-key');
 assert.equal(JSON.stringify(JSON.parse(sent.opts.body)).includes('test-key'),false);
 await requestCustom({url:'https://api.example.test/v1/',model:'old',key:'test-key'},'剧情',mock,'chosen');assert.equal(JSON.parse(sent.opts.body).model,'chosen');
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
 await assert.rejects(recognize(withDirectMock(c),{enabled:true,smartEnabled:true,smartProfileId:'ruchang-custom:missing'},[{mes:'2025年'}]),/不存在/);
 assert.equal(called,false);
});


test('当前连接优先使用酒馆已加载模型且不绕过代理确认',async()=>{
 let calls=0;const fetcher=async()=>{calls++;throw Error('must not request');};
 const ctx={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai',reverse_proxy:'https://proxy.test/v1'},getChatCompletionModel:()=> 'active'};
 const result=await listModels(ctx,'',null,{model_list:[{id:'active'},{id:'second'},'third']},fetcher);
 assert.equal(result.models.includes('active'),true);assert.equal(result.models.includes('second'),true);assert.equal(result.models.includes('third'),true);assert.equal(result.partial,true);assert.equal(calls,0);
});

test('来源专属选项读取及状态响应 models 包装不串连接',async()=>{
 const previous=globalThis.document;let selected='';
 try {
  globalThis.document={getElementById:id=>{selected=id;return {options:[{value:''},{value:'model-a'},{value:'model-b',disabled:true},{value:'model-c'}]};}};
  const ctx={mainApi:'textgenerationwebui',textCompletionSettings:{type:'vllm',vllm_model:'model-a'},getTextGenServer:()=> 'https://example.test/v1'};
  const current=await listModels(ctx,'',null,{},async()=>{throw Error('must not request');});
  assert.equal(selected,'vllm_model');assert.equal(current.models.includes('model-a'),true);assert.equal(current.models.includes('model-c'),true);assert.equal(current.models.includes('model-b'),false);
 } finally {globalThis.document=previous;}
 const profile={id:'p',api:'custom',model:'saved','api-url':'https://saved.test/v1','secret-id':'own'};
 const ctx={ConnectionManagerRequestService:{getProfile:()=>profile,validateProfile:()=>({selected:'openai',source:'custom'})},chatCompletionSettings:{chat_completion_source:'openai'},getRequestHeaders:()=>({})};
 const saved=await listModels(ctx,'p',null,{model_list:[{id:'current-only'}],proxies:[]},async()=>({ok:true,json:async()=>({models:[{id:'saved-alt'}],has_more:false})}));
 assert.equal(saved.models.includes('saved-alt'),true);assert.equal(saved.models.includes('current-only'),false);assert.equal(saved.partial,false);
});


test('场所和地区显示旧开关运行时退役，不生效也不覆盖原始记录',()=>{
 const c=makeContext();assert.equal(settings(c).weatherRegion,true);assert.equal(settings(c).weatherPlace,false);assert.equal(settings(c).weatherCondition,true);assert.equal(settings(c).weatherTemperature,true);
 globalData(c).settings.weatherPlace=true;assert.equal(settings(c).weatherPlace,false);assert.equal(globalData(c).settings.weatherPlace,true);globalData(c).settings.weatherPlace=false;assert.equal(settings(c).weatherPlace,false);
 globalData(c).settings.weatherRegion=false;assert.equal(settings(c).weatherRegion,true);assert.equal(globalData(c).settings.weatherRegion,false,'旧值不主动改写');assert.equal(settings(c).weatherPlace,false);
});


test('智能天气按地区请求，旧人物结果仍按原范围兼容过滤',async()=>{
 let prompt='';const c={generateRaw:async request=>{prompt=request.prompt;return JSON.stringify({storyDate:'2026-01-10',events:[],weatherPeople:[{name:'林乔',region:'东京'},{name:'霖',region:'北京'},{name:'王晴',region:'伦敦'},{name:'角色',region:'伦敦'}]});}};
 const scope={names:['小满','林乔','霖'],allowCharacterAlias:false};
 const result=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},[{mes:'剧情'}],null,null,null,scope);
 assert.equal(prompt.includes('林乔'),false);assert.equal(prompt.includes('霖'),false);assert.equal(prompt.includes('weatherRegions'),true);
 assert.equal(result.weatherPeople.some(x=>x.name==='林乔'),true);assert.equal(result.weatherPeople.some(x=>x.name==='霖'),true);assert.equal(result.weatherPeople.some(x=>x.name==='王晴'),false);assert.equal(result.weatherPeople.some(x=>x.name==='角色'),false);
});


test('故事卡默认关闭且与细栏开关独立',()=>{
 const c=makeContext();assert.equal(settings(c).storyCardEnabled,false);assert.equal(settings(c).barEnabled,true);
 globalData(c).settings.storyCardEnabled=true;globalData(c).settings.barEnabled=false;assert.equal(settings(c).storyCardEnabled,true);assert.equal(settings(c).barEnabled,false);
});

test('智能识别新生日需要同轮明确归属和日期，其他事件也必须由当前回复明确写出',async()=>{
 const c={generateRaw:async()=>JSON.stringify({storyDate:'2026-01-10',events:[
  {title:'小满的生日',date:'2026-01-10',type:'birthday'},
  {title:'生日',date:'2026-01-10',type:'birthday'},
  {title:'阿舟的生日',date:'2026-01-10',type:'birthday'},
  {title:'小满的生日',date:'2026-01-11',type:'birthday'},
  {title:'初次见面',date:'2026-01-10',type:'first_meet'},
 ]})};
 const result=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},[{mes:'2026-01-10。今天是小满的生日，也是双方初次见面。',is_user:false}],null,null,null,{identity:{user:'小满',character:'阿舟'}});
 assert.deepEqual(result.events.map(e=>e.title),['小满的生日','初次见面']);
 const anonymous=await recognize(withDirectMock(c),{enabled:true,smartEnabled:true},[{mes:'2026-01-10。有人说今天过生日，双方初次见面。',is_user:false}],null,null,null,{identity:{user:'小满',character:'阿舟'}});
 assert.deepEqual(anonymous.events.map(e=>e.title),['初次见面']);
});
