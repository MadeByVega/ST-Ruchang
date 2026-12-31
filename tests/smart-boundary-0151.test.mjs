import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {recognize,recognizePrepass} from '../smart.js';
import {verifiedTextQuote} from '../timeline.js';

const root=fileURLToPath(new URL('../',import.meta.url)).replace(/\\/g,'/');
const url=s=>'data:text/javascript,'+encodeURIComponent(s);
let sequence=0;

const EXCLUSIVE={enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:false,intimacyRecord:false,weatherEnabled:false};
const dateContext=(date,extra={})=>({date,reliable:true,locked:false,...extra});

// 本地合成主连接直发桩（不联网）：原 generateRaw 兜底已被移除，测试走参数构造 + ChatCompletionService。
function smartContext(handler){
    let lastPrompt='';
    const context={mainApi:'openai',chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
        ChatCompletionService:{sendRequest:async body=>{lastPrompt=body.messages[0].content;return handler({prompt:lastPrompt});}}};
    const openai={createGenerationParameters:(settings,model,type,messages)=>({chat_completion_source:'openai',model:model||'mock-model',messages,stream:true,max_tokens:16})};
    return {context,openai,get prompt(){return lastPrompt;}};
}
async function runDate(messages,reply,scope={}){
    const h=smartContext(async()=>JSON.stringify(reply));
    const result=await recognize(h.context,EXCLUSIVE,messages,null,h.openai,null,{dateContext:dateContext('2032-05-03'),...scope});
    return {result,prompt:h.prompt};
}
const jsonDate=(dateEvidence,storyDate=null,extra={})=>JSON.stringify({storyDate,storyTime:null,weatherRegions:[],events:[],dateEvidence,...extra});

async function host(t){
    const keys=['SillyTavern','document','location','localStorage','fetch','window','__boundaryApi'];
    const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
    t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
    const handlers={},listeners={},shared={};
    let active,calls=0,prompts=[],handler=async()=>JSON.stringify({events:[]});
    const mk=(id,chat)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色乙',avatar:'synthetic.png'}],name1:'玩家甲',name2:'角色乙',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
        eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',PERSONA_CHANGED:'persona',GENERATION_STARTED:'generating',GENERATION_ENDED:'ended',GENERATION_STOPPED:'stopped',CHARACTER_MESSAGE_RENDERED:'rendered',USER_MESSAGE_RENDERED:'userrendered',MESSAGE_EDITED:'edited',MESSAGE_SWIPED:'swiped',MESSAGE_UPDATED:'updated'},
        eventSource:{on:(k,fn)=>handlers[k]=fn,makeLast:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){},extensionPrompts:{},
        chatCompletionSettings:{chat_completion_source:'openai'},getChatCompletionModel:()=> 'mock-model',
        ChatCompletionService:{sendRequest:async body=>{calls++;prompts.push(body.messages[0].content);return handler({prompt:body.messages[0].content});}},
        generateRaw:async opts=>{calls++;prompts.push(opts.prompt);return handler(opts);}});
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
        .replace("'/scripts/openai.js'",`'${url('export const proxies=[];export function createGenerationParameters(settings,model,type,messages){return {chat_completion_source:"openai",model:model||"mock-model",messages,stream:true,max_tokens:16};}')}'`)
        .replace("'/script.js'",`'${url('export function isGenerating(){return false}')}'`)
        .replace("'/scripts/group-chats.js'",`'${url('export const is_group_generating=false')}'`)
        .replace(/'\.\/ui\.js\?v=[^']+'/,`'${url('export function mountUI(api){globalThis.__boundaryApi=api;return {refresh(){}}}')}'`)
        .replace(/'\.\/update-check\.js\?v=[^']+'/,`'${url('export function createUpdateChecker(){return {check(){},invalidate(){}}}')}'`)
        .replace(/'\.\/memory-source\.js\?v=[^']+'/,`'${url('export function readMemoryScene(c){return null}')}'`);
    source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(_,name,version)=>`'${pathToFileURL(root+name).href}?v=${version}'`)+`\n// boundary host ${++sequence}`;
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const api=globalThis.__boundaryApi;
    const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await new Promise(r=>setTimeout(r,0));for(let i=0;i<15;i++)await Promise.resolve();};
    const go=c=>{active=c;handlers.chat?.();return api.getState();};
    return {api,mk,go,handlers,flush,setHandler:f=>handler=f,get calls(){return calls;},get prompts(){return prompts;}};
}
const meta=c=>c.chatMetadata.ruchang;

test('verifiedTextQuote 只核对归一化原文存在性，不做语义过滤',()=>{
    assert.equal(verifiedTextQuote([{mes:'不是 5 月 3 日，是 5 月 4 日。'}],'5月4日',48),true);
    assert.equal(verifiedTextQuote([{mes:'今天是5月4日。'}],' 5 月 4 日。',48),true);
    assert.equal(verifiedTextQuote([{mes:'今天天气很好。'}],'5月4日',48),false);
    assert.equal(verifiedTextQuote([{mes:'5月4日',is_system:true}],'5月4日',48),false);
    assert.equal(verifiedTextQuote([{mes:'今天是5月4日'}],'5月4日',3),false);
    assert.equal(verifiedTextQuote([{mes:'今天是5月4日'}],'   ',48),false);
});

test('独占日期正例：否定更正句、生日出生同句、结构化相对与跨年一月一日均按模型结构化值核验',async()=>{
    let out=await runDate([{is_user:true,mes:'不是 5 月 3 日，是 5 月 4 日，我们今天到了。'}],
        {storyDate:null,dateEvidence:{kind:'exact',value:'5月4日',advanced:false,amount:null,unit:null},events:[]});
    assert.equal(out.result.storyDate,'2032-05-04','句含「不是」不能否决模型摘出的 5月4日');

    out=await runDate([{is_user:false,mes:'今天 3 月 14 日正好是他的生日，孩子出生时也是春天。'}],
        {storyDate:null,dateEvidence:{kind:'month_day',value:'3月14日',advanced:false,amount:null,unit:null},events:[]},
        {dateContext:dateContext('2032-03-01')});
    assert.equal(out.result.storyDate,'2032-03-14','同句提到生日/出生不能否决当前日期');

    out=await runDate([{is_user:true,mes:'继续。'},{is_user:false,mes:'转眼又过了三天，院子里的雪化了。'}],
        {storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'转眼又过了三天'},events:[]});
    assert.equal(out.result.storyDate,'2032-05-06','结构化相对推进按模型数量单位做纯日历加法');

    out=await runDate([{is_user:false,mes:'跨年倒计时归零，年历翻到了1月1日。'}],
        {storyDate:null,dateEvidence:{kind:'month_day',value:'1月1日',advanced:false,amount:null,unit:null},events:[]},
        {dateContext:dateContext('2032-12-31')});
    assert.equal(out.result.storyDate,'2033-01-01','12月31日的可靠基准遇到1月1日跨年加一年');
});

test('独占日期反例：编造引文、非推进相对、本地首屏锚、锁定与多日期/模糊值均拒绝',async()=>{
    let out=await runDate([{is_user:true,mes:'今天天气很好。'}],
        {storyDate:'2032-05-04',dateEvidence:{kind:'exact',value:'5月4日',advanced:false,amount:null,unit:null},events:[]});
    assert.equal(out.result.storyDate,null,'引文不在输入原文必须拒绝');

    for(const evidence of [
        {kind:'relative',advanced:false,amount:3,unit:'day',value:'转眼又过了三天'},
        {kind:'relative',advanced:true,amount:0,unit:'day',value:'转眼又过了三天'},
        {kind:'relative',value:'转眼又过了三天'},
    ]){
        out=await runDate([{is_user:false,mes:'转眼又过了三天。'}],{storyDate:null,dateEvidence:evidence,events:[]});
        assert.equal(out.result.storyDate,null,JSON.stringify(evidence)+' 必须拒绝');
    }

    out=await runDate([{is_user:false,mes:'转眼又过了三天。'}],
        {storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'转眼又过了三天'},events:[]},
        {dateContext:{date:'2032-05-03',reliable:false,locked:false}});
    assert.equal(out.result.storyDate,null,'不可靠基准不能做相对推进');

    out=await runDate([{is_user:false,mes:'转眼又过了三天。'}],
        {storyDate:null,dateEvidence:{kind:'relative',advanced:true,amount:3,unit:'day',value:'转眼又过了三天'},events:[]},
        {dateContext:{date:'2032-05-03',reliable:true,firstDate:true,locked:false}});
    assert.equal(out.result.storyDate,null,'本地首屏锚 firstDate 不能做相对推进基准');

    out=await runDate([{is_user:false,mes:'2032年5月4日。'}],
        {storyDate:'2032-05-04',dateEvidence:{kind:'exact',value:'2032年5月4日',advanced:false,amount:null,unit:null},events:[]},
        {dateContext:{date:'2032-05-03',reliable:true,locked:true}});
    assert.equal(out.result.storyDate,null,'手动锁日期时模型日期不得覆盖');

    out=await runDate([{is_user:false,mes:'3月14日或3月15日出发。'}],
        {storyDate:null,dateEvidence:{kind:'month_day',value:'3月14日或3月15日',advanced:false,amount:null,unit:null},events:[]},
        {dateContext:dateContext('2032-03-01')});
    assert.equal(out.result.storyDate,null,'value 含两个不同日期必须拒绝');

    out=await runDate([{is_user:false,mes:'大约5月20日左右出发。'}],
        {storyDate:null,dateEvidence:{kind:'month_day',value:'5月20日左右',advanced:false,amount:null,unit:null},events:[]},
        {dateContext:dateContext('2032-03-01')});
    assert.equal(out.result.storyDate,null,'模糊日期串必须拒绝');
});

test('独占前置识别使用同一纯核验：接受带上下文引文，拒绝编造引文与本地首屏锚相对推进',async()=>{
    let h=smartContext(async()=>jsonDate({kind:'exact',value:'今天是5月4日',advanced:false,amount:null,unit:null}));
    let out=await recognizePrepass(h.context,EXCLUSIVE,
        {is_user:true,mes:'今天是5月4日，我们到了。'},{baseContext:dateContext('2032-05-03'),needDate:true,needWeather:false},null,h.openai);
    assert.equal(out.storyDate,'2032-05-04','前置也接受整串存在且能锚定唯一日期的 value');

    h=smartContext(async()=>jsonDate({kind:'exact',value:'5月4日',advanced:false,amount:null,unit:null}));
    out=await recognizePrepass(h.context,EXCLUSIVE,
        {is_user:true,mes:'今天天气很好。'},{baseContext:dateContext('2032-05-03'),needDate:true,needWeather:false},null,h.openai);
    assert.equal(out.storyDate,null,'前置同样拒绝编造引文');

    h=smartContext(async()=>jsonDate({kind:'relative',advanced:true,amount:3,unit:'day',value:'过了三天'}));
    out=await recognizePrepass(h.context,EXCLUSIVE,
        {is_user:true,mes:'过了三天。'},{baseContext:{date:'2032-05-03',reliable:true,locked:false,firstDate:true},needDate:true,needWeather:false},null,h.openai);
    assert.equal(out.storyDate,null,'前置相对推进同样不用本地首屏锚');
});

const WEATHER={...EXCLUSIVE,weatherEnabled:true,weatherAuto:true,calendarEnabled:false,intimacyRecord:false};
async function runWeather(text,regions,settings=WEATHER){
    const h=smartContext(async()=>JSON.stringify({storyDate:'2032-03-14',dateEvidence:{kind:'exact',value:'2032年3月14日'},storyTime:null,weatherRegions:regions,events:[]}));
    const result=await recognize(h.context,settings,[{is_user:true,mes:'继续。'},{is_user:false,mes:text}],null,h.openai,null,{dateContext:dateContext('2032-03-14')});
    return {result,prompt:h.prompt};
}

test('独占天气正例：模型给出的地区、场所、房间、天气与合法温度直接保留，仅核对天气引文存在',async()=>{
    let out=await runWeather('香港的午后，窗外下着细雨，屋里开着暖气很暖和。',[
        {region:'香港',weather:'细雨',weatherEvidence:'细雨',temperature:23,indoorTemperature:25},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'香港',place:'',room:'',weather:'细雨',temperature:23,indoorTemperature:25}]);

    out=await runWeather('香港三月，室内 24℃。',[
        {region:'香港',place:'',room:'客厅',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:24},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'香港',place:'',room:'客厅',weather:null,temperature:null,indoorTemperature:24}]);

    out=await runWeather('天空飘着鹅毛大雪。',[
        {region:'',place:'',room:'',weather:'大雪',weatherEvidence:'鹅毛大雪',temperature:null,indoorTemperature:null},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'',place:'',room:'',weather:'大雪',temperature:null}]);

    out=await runWeather('香港今天很安静。',[
        {region:'香港',place:'',room:'',weather:'晴',weatherEvidence:'阳光灿烂',temperature:22,indoorTemperature:null},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'香港',place:'',room:'',weather:null,temperature:22}]);

    out=await runWeather('香港今天很安静。',[
        {region:'香港',place:'',room:'',weather:null,weatherEvidence:null,temperature:200,indoorTemperature:'很热'},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'香港',place:'',room:'',weather:null,temperature:null}]);

    out=await runWeather('香港湾仔，室内 20℃。',[
        {region:'香港上海',place:'某会馆',room:'内间',weather:'细雨',weatherEvidence:'细雨',temperature:20,indoorTemperature:null},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'',place:'某会馆',room:'内间',weather:null,temperature:20}],'多城市脏地区清空但保留其它合法字段');

    out=await runWeather('他在北京和上海之间往返，窗外下着雨。',[
        {region:'北京',place:'',room:'',weather:'雨',weatherEvidence:'窗外下着雨',temperature:12,indoorTemperature:null},
        {region:'上海',place:'',room:'',weather:'雨',weatherEvidence:'窗外下着雨',temperature:15,indoorTemperature:null},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'北京',place:'',room:'',weather:'雨',temperature:12}],'多条只取第一条有效项');

    out=await runWeather('香港的午后，窗外下着细雨。',[
        {region:'香港',place:'香港',room:'',weather:null,weatherEvidence:null,temperature:null,indoorTemperature:null},
    ]);
    assert.deepEqual(out.result.weatherRegions,[{region:'香港',place:'',room:'',weather:null,temperature:null}],'place 与 region 相同置空');
});

test('非独占天气仍走原本地筛选，保持旧行为',async()=>{
    const local={...WEATHER,smartAutoEnabled:false};
    const out=await runWeather('电话里说东京下雪，零下5℃。',[
        {region:'东京',place:'',room:'',weather:'雪',weatherEvidence:'东京下雪',temperature:-5,indoorTemperature:null},
    ],local);
    assert.deepEqual(out.result.weatherRegions,[],'非独占路径仍过滤电话异地天气');
});

test('宿主集成：手动锁不被模型日期覆盖；独占亲密去本地否决，受孕机会只信模型并记录枚举契约',async t=>{
    const h=await host(t);
    h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:true,calendarEnabled:true,intimacyRecord:true,weatherEnabled:false});
    const run=async(id,text,intimacy,{manualDate=null}={})=>{
        const c=h.mk('intimacy-'+id,[{mes:'2033年2月13日。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:text,is_user:false,send_date:'r'}]);
        h.go(c);
        if(manualDate)h.api.setStoryDate(manualDate);
        h.api.updateCycle({enabled:true,seed:'s',anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
        h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[],intimacy}));
        await h.api.recognizeOnce();
        return {c,meta:meta(c),state:h.api.getState()};
    };

    const locked=await run('locked','2033年2月13日。普通的一天。',{happened:false,protection:'unknown',dream:false,conceptionOpportunity:false},{manualDate:'2033-02-01'});
    assert.equal(locked.state.storyDate,'2033-02-01','手动日期优先于模型输出');

    const literary='2033年2月13日。她把额头抵在他肩上，两人在灯下交换了气息，衣衫落在脚边，直到晨光透进窗帘。';
    let out=await run('literary',literary,{happened:true,protection:false,dream:false,conceptionOpportunity:true});
    assert.equal(out.meta.intimacyRecords?.length,1,'不含固定性行为词的文学化描写也按模型记录亲密');
    assert.equal(out.meta.pregnancyAttempts?.length,1,'模型 conceptionOpportunity=true 直接判孕，不靠本地正则复核');
    assert.equal(out.meta.pregnancyAttempts[0].src,'smart');
    assert.equal(out.meta.smartRecent?.at(-1)?.intimacyDetails?.[0]?.verdict,'recorded');
    assert.equal(out.state.cycleProfiles.user.pregnancyNotice?.source,'smart');

    out=await run('no-opportunity',literary,{happened:true,protection:false,dream:false,conceptionOpportunity:false});
    assert.equal(out.meta.intimacyRecords?.length,1);
    assert.equal(out.meta.pregnancyAttempts?.length||0,0,'conceptionOpportunity=false 记亲密不判孕');

    out=await run('not-happened',literary,{happened:false,protection:'unknown',dream:false,conceptionOpportunity:true});
    assert.equal(out.meta.intimacyRecords?.length||0,0,'happened=false 不记不判');
    assert.equal(out.meta.pregnancyAttempts?.length||0,0);

    out=await run('missing-opportunity','2033年2月13日。我们发生了性关系。',{happened:true,protection:'no',dream:false});
    assert.equal(out.meta.intimacyRecords?.length,1,'缺 conceptionOpportunity 仍记亲密');
    assert.equal(out.meta.pregnancyAttempts?.length||0,0,'缺 conceptionOpportunity 不拿本地 pregnancyOpportunityEvent 补判');
});

test('宿主集成：非 smartExclusive 本地模式仍走原本地亲密规则',async t=>{
    const h=await host(t);
    h.api.updateSettings({enabled:true,smartEnabled:true,smartAutoEnabled:false,calendarEnabled:true,intimacyRecord:true,weatherEnabled:false});
    const c=h.mk('local-mode',[{mes:'2033年2月13日。',is_user:false,send_date:'open'},{mes:'继续。',is_user:true,send_date:'u'},{mes:'我们发生了性关系，全程戴套。',is_user:false,send_date:'r'}]);
    h.go(c);
    h.api.updateCycle({enabled:true,seed:'s',anchorDate:'2033-02-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});
    h.setHandler(async()=>JSON.stringify({storyDate:'2033-02-13',dateEvidence:{kind:'exact',value:'2033年2月13日'},storyTime:null,weatherRegions:[],events:[],intimacy:{happened:true,protection:'no',dream:false,conceptionOpportunity:true}}));
    await h.api.recognizeOnce();
    assert.equal(meta(c).intimacyRecords?.length,1);
    assert.equal(meta(c).intimacyRecords[0].protection,true,'非独占本地模式仍用本地戴套判断覆盖模型措施');
});
