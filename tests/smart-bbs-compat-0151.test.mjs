import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {recognize,recognizePrepass,smartFailureKind} from '../smart.js';
import * as timeline from '../timeline.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;
const opts={enabled:true,smartEnabled:true,smartAutoEnabled:true};
const messages=[{mes:'普通剧情。',is_user:false,send_date:'m'}];
const okReply=JSON.stringify({storyDate:null,dateEvidence:{kind:'none',value:null},storyTime:null,weatherRegions:[],events:[]});
const tick=()=>new Promise(r=>setTimeout(r,0));

function mockChatContext({model='deepseek-flash',source='deepseek',flat=false,response=okReply,settings={},sendImpl=null}={}){
    const sends=[],genCalls=[],events=[],listeners=new Map(),rawCalls={count:0};
    let built=0;
    const eventSource={
        on:(event,fn)=>{const list=listeners.get(event)||[];list.push(fn);listeners.set(event,list);},
        removeListener:(event,fn)=>{const list=listeners.get(event)||[];listeners.set(event,list.filter(item=>item!==fn));},
        emit:(event,...args)=>{for(const fn of [...(listeners.get(event)||[])])fn(...args);},
    };
    const context={mainApi:'openai',chatCompletionSettings:{...settings,chat_completion_source:source,...(source==='deepseek'?{reverse_proxy:''}:{})},
        getChatCompletionModel:()=>model,
        ChatCompletionService:{sendRequest:async(body,stream,signal)=>{sends.push({body,stream,signal});return sendImpl?sendImpl(body,stream,signal):response;}},
        generateRaw:async()=>{rawCalls.count++;throw new Error('generateRaw must not be called');},
        eventTypes:{GENERATION_STOPPED:'generation_stopped'},
        eventSource};
    const openai={createGenerationParameters:(snapshot,requestedModel,type,builtMessages)=>{
        genCalls.push({snapshot,requestedModel,type,built:built++,messages:builtMessages});
        const body={chat_completion_source:snapshot.chat_completion_source||source,model:requestedModel||'constructed-model',messages:builtMessages,
            stream:true,max_tokens:7,tools:[{type:'function'}],tool_choice:'auto',enable_web_search:true,request_images:true};
        if(source==='deepseek')body.reverse_proxy='';
        return flat?body:{generate_data:body,stream:true,canMultiSwipe:{enabled:true}};
    }};
    return {context,openai,sends,genCalls,events,rawCalls,get buildCount(){return built;}};
}

test('跟随主 API 一律走本地参数构造直发：generateRaw 零调用、信号/预算/克隆/思考字段与全局状态隔离',async()=>{
    const globalBefore=globalThis.oai_settings;
    globalThis.oai_settings={openai_max_tokens:65535};
    try {
        const matrix=[
            {level:'follow',picked:false,selected:'',full:4096,pre:1024,expect:'follow'},
            {level:'high',picked:true,selected:'',full:16384,pre:16384,expect:'high'},
            {level:'off',picked:false,selected:'',full:4096,pre:1024,expect:'off'},
            {level:'high',picked:true,selected:'deepseek-flash',full:16384,pre:16384,expect:'high'},
        ];
        for(const row of matrix){
            for(const flat of [false,true]){
                const settings={...opts,smartThinkingLevel:row.level,smartThinkingLevelPicked:row.picked,smartModels:{'':row.selected}};
                const h=mockChatContext({flat,source:'deepseek'});
                h.context.chatCompletionSettings.reverse_proxy='';
                await recognize(h.context,settings,messages,null,h.openai);
                await recognizePrepass(h.context,settings,{is_user:true,mes:'继续。'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},null,h.openai);
                assert.equal(h.sends.length,2,JSON.stringify(row)+' flat='+flat);
                assert.equal(h.rawCalls.count,0,'generateRaw 调用次数为 0');
                assert.deepEqual(h.sends.map(item=>item.body.max_tokens),[row.full,row.pre],JSON.stringify(row));
                for(const {body,stream,signal} of h.sends){
                    assert.equal(stream,false);assert.equal(body.stream,false);
                    assert.equal(body.enable_web_search,false);assert.equal(body.request_images,false);
                    assert.equal(Object.hasOwn(body,'tools'),false);assert.equal(Object.hasOwn(body,'tool_choice'),false);
                    assert.ok(signal&&typeof signal.addEventListener==='function'&&typeof signal.aborted==='boolean');
                    if(row.expect==='high'){assert.equal(body.include_reasoning,true);assert.equal(body.reasoning_effort,'high');}
                    else if(row.expect==='off'){assert.equal(body.include_reasoning,false);assert.equal(Object.hasOwn(body,'reasoning_effort'),false);}
                    else {assert.equal(Object.hasOwn(body,'include_reasoning'),false);assert.equal(Object.hasOwn(body,'reasoning_effort'),false);}
                }
                assert.equal(h.context.chatCompletionSettings.reverse_proxy,'');
                assert.equal(h.events.length,0,'不触发任何 CHAT_COMPLETION_* 事件');
            }
        }
        assert.equal(globalThis.oai_settings.openai_max_tokens,65535,'全局 openai_max_tokens 保持不变');

        // currentModel 为空时保留 createGenerationParameters 构造出的 body.model。
        const noModel=mockChatContext({flat:true,source:'custom',settings:{custom_url:'https://example.invalid/v1',custom_include_body:'',custom_exclude_body:''},model:''});
        noModel.openai.createGenerationParameters=(snapshot,requestedModel,type,builtMessages)=>{
            noModel.genCalls.push({requestedModel});
            return {chat_completion_source:'custom',custom_url:snapshot.custom_url,custom_include_body:'',custom_exclude_body:'',model:'host-constructed',messages:builtMessages,stream:true};
        };
        await recognize(noModel.context,{...opts,smartModels:{'':''}},messages,null,noModel.openai);
        assert.equal(noModel.sends.length,1);
        assert.equal(noModel.genCalls[0].requestedModel,'');
        assert.equal(noModel.sends[0].body.model,'host-constructed');
        assert.equal(noModel.sends[0].body.max_tokens,4096);

        // 缺少安全直发服务或非安全主 API：明确 setup 错误且绝不回落 generateRaw/processRequest。
        for(const bad of [
            {mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},generateRaw:()=>{throw new Error('raw');}},
            {mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},ChatCompletionService:{sendRequest:async()=>okReply},generateRaw:()=>{throw new Error('raw');}},
            {mainApi:'textgenerationwebui',textCompletionSettings:{type:'vllm'},getTextGenServer:()=> 'https://text.example.test',TextCompletionService:{processRequest:async()=>{throw new Error('text');}},generateRaw:()=>{throw new Error('raw');}},
            {mainApi:'unsupported',generateRaw:()=>{throw new Error('raw');}},
        ]){
            let rawCalls=0,processCalls=0;
            bad.generateRaw=()=>{rawCalls++;throw new Error('raw');};
            if(bad.TextCompletionService)bad.TextCompletionService={processRequest:async()=>{processCalls++;throw new Error('text');}};
            let error;
            try {await recognize(bad,{...opts,smartModels:{'':'deepseek-flash'}},messages,null,bad.ChatCompletionService?undefined:{createGenerationParameters:async()=>({})});}
            catch(e){error=e;}
            assert.ok(error,'必须抛出可读 setup 错误');
            assert.equal(smartFailureKind(error),'setup',error.message);
            assert.equal(rawCalls,0);assert.equal(processCalls,0);
        }
    } finally {if(globalBefore===undefined)delete globalThis.oai_settings;else globalThis.oai_settings=globalBefore;}
});

test('请求取消：自身超时仍 abort；全局停止不中止直发请求且不依赖全局监听',async()=>{
    for(const ignoreGlobalStop of [true,false]){
        const h=mockChatContext({flat:true,source:'openai',settings:{}});
        let signal;
        h.context.ChatCompletionService.sendRequest=async(body,stream,requestSignal)=>{
            signal=requestSignal;
            return new Promise((resolve,reject)=>{
                requestSignal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
            });
        };
        const pending=recognize(h.context,{...opts,smartTimeoutSeconds:1},messages,null,h.openai,null,{ignoreGlobalStop});
        await tick();
        h.context.eventSource.emit('generation_stopped');
        await tick();
        assert.equal(signal.aborted,false,`ignoreGlobalStop=${ignoreGlobalStop} 时全局停止不中止本请求`);
        await assert.rejects(pending,error=>smartFailureKind(error)==='timeout');
        assert.equal(signal.aborted,true,'自身超时仍正常 abort');
    }
    const h2=mockChatContext({flat:true,source:'openai',settings:{}});
    let sig2;
    h2.context.ChatCompletionService.sendRequest=async(body,stream,requestSignal)=>{
        sig2=requestSignal;
        return new Promise((resolve,reject)=>{requestSignal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});});
    };
    await assert.rejects(recognizePrepass(h2.context,{...opts,smartTimeoutSeconds:1},{is_user:true,mes:'继续。'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},null,h2.openai),error=>smartFailureKind(error)==='timeout');
    assert.equal(sig2.aborted,true,'前置独立任务自身超时也正常 abort');
});

test('bbsEndTimeAnchor：只读最后一个配对闭合标签，全串验证日期时刻并过滤玩家/番外/非隐藏系统楼',()=>{
    const anchor=timeline.bbsEndTimeAnchor;
    assert.equal(typeof anchor,'function','timeline.js 必须导出 bbsEndTimeAnchor');
    const parse=mes=>anchor({mes});
    assert.deepEqual(parse('<bbs_start>2028/3/14 23:50</bbs_start>正文…<bbs_end>2028/3/15 08:00</bbs_end>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>2028-03-15 08:00</bbs_end>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>2028.3.15 08:00</bbs_end>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>2028年3月15日 08:00</bbs_end>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>2028年3月15日·08:00</bbs_end>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>2028/3/15</bbs_end>'),{date:'2028-03-15',time:null});
    assert.deepEqual(parse('<BBS_END data-x="1">2028/3/15 08:00</BBS_END>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>2028/3/14 23:59</bbs_end>中间<bbs_end>2028/3/15 08:00</bbs_end>'),{date:'2028-03-15',time:'08:00'});
    assert.deepEqual(parse('<bbs_end>帝国历214年 12月25日 00:20</bbs_end>'),{date:'0214-12-25',time:'00:20'});
    assert.deepEqual(parse('<bbs_end>天星历四百一十七年六月十五日·酉时初刻</bbs_end>'),{date:'0417-06-15',time:'酉时初刻'});
    for(const bad of [
        '<bbs_end>2028/3/15 08:00',
        '<bbs_end>稍后</bbs_end>',
        '<bbs_end>同一天</bbs_end>',
        '<bbs_end>大概在 2028/3/15 左右</bbs_end>',
        '<bbs_end>2028/3/15 与 2028/3/16</bbs_end>',
        '<bbs_end>2028/2/30 08:00</bbs_end>',
        '<bbs_end>2028/3/15 08:00 之后的剧情</bbs_end>',
        '<bbs_end></bbs_end>',
    ])assert.equal(parse(bad),null,bad);
    assert.equal(anchor({mes:'<bbs_end>2028/3/15 08:00</bbs_end>',is_user:true}),null);
    assert.equal(anchor({mes:'<bbs_end>2028/3/15 08:00</bbs_end>',is_system:true}),null);
    assert.equal(anchor({mes:'<bbs_end>2028/3/15 08:00</bbs_end>',is_system:true,extra:{bbs_hidden:true}}).date,'2028-03-15');
    assert.equal(anchor({mes:'<bbs_end>2028/3/15 08:00</bbs_end>',extra:{bbs_omit:true}}),null);
    assert.equal(anchor({mes:'<bbs_end>2028/3/15 08:00</bbs_end>',deleted:true}),null);
    assert.equal(anchor(null),null);assert.equal(anchor({mes:123}),null);
});

async function host(t){
    const keys=['SillyTavern','document','location','localStorage','fetch','window','__bbsApi'];
    const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
    t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
    const handlers={},listeners={},shared={};
    let active,calls=0,prompts=[],handler=async()=>JSON.stringify({events:[]}),rawCalls=0;
    const openaiStub=url('export const proxies=[];export function createGenerationParameters(settings,model,type,messages){return {chat_completion_source:settings.chat_completion_source||"openai",model:model||"host-model",messages,stream:true,max_tokens:9};}');
    const mk=(id,chat)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
        chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
        ChatCompletionService:{sendRequest:async body=>{calls++;prompts.push(body.messages[0].content);return handler(body.messages[0].content);}},
        generateRaw:async()=>{rawCalls++;throw new Error('generateRaw must not be called');},
        eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
        eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{}});
    active=mk('boot',[]);active.chatId=undefined;
    globalThis.SillyTavern={getContext:()=>active};
    globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
    globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
    globalThis.window={addEventListener:(name,fn)=>listeners[name]=fn,removeEventListener(){}};
    globalThis.fetch=()=>{throw Error('离线合成测试禁止联网');};
    let source=await readFile(root+'index.js','utf8');
    source=source.replace("'/scripts/personas.js'",`'${url('export let user_avatar="fixture"')}'`)
        .replace("'/scripts/user.js'",`'${url('export function getCurrentUserHandle(){return "fixture"}')}'`)
        .replace("'/scripts/extensions.js'",`'${url('export const extensionTypes={}')}'`)
        .replace("'/scripts/openai.js'",`'${openaiStub}'`)
        .replace("'/script.js'",`'${url('export function isGenerating(){return false}')}'`)
        .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
        .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__bbsApi=api;return {refresh(){}}}')}'`)
        .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
        .replace(/'\.\/memory-source\.js\?v=[^']+'/,`'${url('export function readMemoryScene(c){return null}')}'`);
    source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// bbs host ${++sequence}`;
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const api=globalThis.__bbsApi;
    const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
    const go=c=>{active=c;handlers.chat?.();return api.getState();};
    const finish=async text=>{handlers.generating('normal',{},false);active.chat.push({mes:text,is_user:false,send_date:'current'});const i=active.chat.length-1;handlers.received(i,'normal');handlers.rendered(i,'normal');handlers.ended(active.chat.length);await flush();};
    return {api,mk,go,handlers,flush,finish,setHandler:f=>handler=f,get calls(){return calls;},get rawCalls(){return rawCalls;},get prompts(){return prompts;}};
}

test('智能独占时间轴：<bbs_end> 优先于模型日期并同步天气快照，手动锁最高，无模型条目也能推进',async t=>{
    const h=await host(t);
    h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,weatherEnabled:true,weatherAuto:true});
    const c=h.mk('bbs-state',[ {mes:'<bbs_start>2028/3/14 23:50</bbs_start>正文开始。<bbs_end>2028/3/15 08:00</bbs_end>',is_user:false,send_date:'open'} ]);
    let state=h.go(c);
    assert.equal(state.storyDate,'2028-03-15');assert.equal(state.storyTime,'08:00');assert.equal(state.dateEstimated,false);
    assert.equal(state.weather.date,'2028-03-15');
    h.setHandler(async()=>JSON.stringify({storyDate:'2028-03-14',dateEvidence:{kind:'exact',value:'2028/3/14'},storyTime:'23:50',weatherRegions:[],events:[]}));
    await h.api.recognizeOnce();
    state=h.api.getState();
    assert.equal(state.storyDate,'2028-03-15','bbs_end 日期权威优先于模型 storyDate');
    assert.equal(state.storyTime,'08:00');
    assert.equal(state.weather.date,'2028-03-15','传给天气引擎的智能快照日期同步修正');
    assert.equal(h.rawCalls,0);
    h.api.setStoryDate('2028-03-01');
    state=h.api.getState();assert.equal(state.storyDate,'2028-03-01','手动锁日期优先于 bbs_end');
});

test('智能独占时间轴：bbs_hidden 隐藏角色楼可读、bbs_omit 忽略、后续更晚楼不倒退，并可作为相对推进可靠基准',async t=>{
    const h=await host(t);
    h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:false,weatherEnabled:false});
    const hidden=h.mk('bbs-hidden',[
        {mes:'<bbs_end>2028/3/15 08:00</bbs_end>隐藏旧正文。',is_user:false,send_date:'a',is_system:true,extra:{bbs_hidden:true}},
        {mes:'<bbs_end>2028/3/16 09:30</bbs_end>后续正文。',is_user:false,send_date:'b'},
        {mes:'<bbs_end>2028/3/14 07:00</bbs_end>番外楼。',is_user:false,send_date:'c',extra:{bbs_omit:true}},
    ]);
    const s=h.go(hidden);
    assert.equal(s.storyDate,'2028-03-16');assert.equal(s.storyTime,'09:30','后续更晚楼优先，隐藏旧楼可读、番外忽略');

    // 以 bbs_end 楼为可靠基准（非 firstDate），下一轮模型相对推进可正常计算。
    const c=h.mk('bbs-relative',[ {mes:'<bbs_end>2028/3/15 08:00</bbs_end>第一天。',is_user:false,send_date:'r1'} ]);
    h.go(c);
    h.setHandler(async()=>JSON.stringify({storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:2,unit:'day',value:'两天后'},storyTime:null,weatherRegions:[],events:[]}));
    await h.finish('两天后，风停了。');
    const state=h.api.getState();
    assert.equal(h.calls,1,'auto recognize dispatched');
    assert.equal(state.smartStatus?.kind,'ok',JSON.stringify(state.smartStatus));
    assert.equal(state.smartStatus.rows.find(row=>row.key==='date')?.status,'updated',JSON.stringify(state.smartStatus.rows));
    assert.equal(state.storyDate,'2028-03-17','smartDateContext 应把 bbs_end 作为可靠非 firstDate 基准');
    assert.equal(state.dateEstimated,false);
    assert.equal(h.rawCalls,0);
});

test('条件提示词：仅实际发送文本含 <bbs_start>/<bbs_end> 时追加简短时间锚说明，无标签保持原样',async()=>{
    const plainCtx=mockChatContext({flat:true,source:'openai',settings:{}});
    await recognize(plainCtx.context,{...opts},[{mes:'普通剧情。',is_user:false}],null,plainCtx.openai,null,{dateContext:{date:'2030-01-04',reliable:true,locked:false}});
    const plainPrompt=plainCtx.genCalls[0].messages[0].content;
    assert.doesNotMatch(plainPrompt,/bbs_end|bbs_start|正文时间锚|时间锚/,'无标签提示词不得出现条件说明');

    const taggedCtx=mockChatContext({flat:true,source:'openai',settings:{}});
    await recognize(taggedCtx.context,{...opts},[{mes:'正文<bbs_end>2028/3/15 08:00</bbs_end>',is_user:false}],null,taggedCtx.openai,null,{dateContext:{date:'2030-01-04',reliable:true,locked:false}});
    const taggedPrompt=taggedCtx.genCalls[0].messages[0].content;
    assert.match(taggedPrompt,/时间锚/);
    assert.match(taggedPrompt,/<bbs_end>/);
    const datePos=taggedPrompt.indexOf('多来源冲突取指向此刻');
    const notePos=taggedPrompt.indexOf('为正文记忆时间锚');
    const shapePos=taggedPrompt.indexOf('只返回一个JSON对象');
    assert.ok(datePos>=0&&datePos<notePos&&notePos<shapePos,'说明追加在日期指令之后、输出格式要求之前');
    const noteStart=taggedPrompt.lastIndexOf('本轮',notePos);
    const noteEnd=taggedPrompt.indexOf('\n',notePos);
    const note=taggedPrompt.slice(noteStart,noteEnd);
    assert.ok([...note].length>=50&&[...note].length<=110,`说明长度 ${[...note].length}`);

    // 前置识别：按要求只在发送的玩家消息含标签时向日期指令追加。
    let prepassPrompt='';
    const preCtx=mockChatContext({flat:true,source:'openai',settings:{}});
    preCtx.context.ChatCompletionService.sendRequest=async body=>{prepassPrompt=body.messages[0].content;return okReply;};
    await recognizePrepass(preCtx.context,{...opts},{is_user:true,mes:'普通玩家消息。'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},null,preCtx.openai);
    assert.doesNotMatch(prepassPrompt,/bbs_start|bbs_end|时间锚/);
    await recognizePrepass(preCtx.context,{...opts},{is_user:true,mes:'玩家消息<bbs_end>2028/3/15 08:00</bbs_end>'},{baseContext:{date:'2030-01-04',reliable:true,locked:false},needDate:true,needWeather:false},null,preCtx.openai);
    assert.match(prepassPrompt,/时间锚/);
    assert.match(prepassPrompt,/未写标签|相对推进/);
});
