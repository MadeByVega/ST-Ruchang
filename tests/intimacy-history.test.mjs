import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";
const SMART_STUB=`data:text/javascript;base64,${Buffer.from(`
export const CUSTOM_PREFIX='custom:';
export async function recognize(){return {storyDate:null,events:[]};}
export async function testSmartConnection(){return {status:'ok'};}
export function buildSmartStatusRows(){return [];}
export function smartFailureKind(error){return error?.safeReason||'other';}
export async function requestIntimacyBatch(context,settings,items){
 globalThis.__historySmartCalls.push(structuredClone(items));
 const reply=globalThis.__historySmartReply;
 return typeof reply==='function'?reply(items):items.map(item=>({index:item.index,happened:false,protection:null,dream:false,belongs:false}));
}`).toString('base64')}`;
async function host(){
    const handlers={},listeners={},shared={};let active,saves=0;
    const mk=(id,chat,withRequest=true)=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色甲',avatar:`${id}.png`}],name1:'玩家甲',name2:'角色甲',chat,chatMetadata:{},extensionSettings:shared,mainApi:'openai',
        ...(withRequest?{generateRaw:async()=>'{"storyDate":null,"events":[]}'}:{}),eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},
        eventSource:{on:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){saves++;},setExtensionPrompt(){},extensionPrompts:{}});
    active=mk('none',[]);active.chatId=undefined;
    globalThis.__historySmartCalls=[];globalThis.__historySmartReply=null;globalThis.SillyTavern={getContext:()=>active};
    globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
    globalThis.window={addEventListener:(type,fn)=>listeners[type]=fn};globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};globalThis.toastr={info(){},warning(){},error(){}};
    let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
    source=source.replace("'/scripts/personas.js'",`'${PERSONA}'`)
        .replace("'/scripts/user.js'","'data:text/javascript,export%20const%20accountsEnabled%3Dfalse%3Bexport%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
        .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
        .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
        .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
        .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
        .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__historyApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'")
        .replaceAll(/'\.\/smart\.js\?v=[^']+'/g,`'${SMART_STUB}'`)
        .replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// ${Math.random()}`;
    await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
    const api=globalThis.__historyApi,persona=await import(PERSONA),go=context=>{active=context;handlers.chat?.();return api.getState();};persona.setAvatar('persona-a.png');
    return {api,mk,go,persona,get active(){return active;},set active(value){active=value;},get saves(){return saves;},handlers,listeners};
}
const msg=(mes,index,user=false,extra={})=>({mes,is_user:user,send_date:`m-${index}`,...extra});
const metadata=context=>context.chatMetadata.ruchang||{};

test('history API local：plan 不写，临时日期按首次校准投影，提交跟消息令牌且删除/手补/重复均不复活',async()=>{
    const h=await host(),chat=h.mk('local',[msg('普通开场。我们做了爱。',0),msg('2026-03-10。',1),msg('2026-03-10。我们做了爱。',2,false,{is_system:true}),msg('2026-03-10。我们做了爱。',3,false,{hidden:true}),{...msg('2026-03-10。普通正文。',4),swipe_id:1,swipes:['2026-03-10。我们做了爱。','2026-03-10。普通正文。']}]);h.go(chat);
    const before=h.saves,plan=h.api.planIntimacyHistory();assert.equal(plan.requests,0);assert.equal(plan.scanned,3);assert.equal(metadata(chat).intimacyRecords,undefined);assert.equal(h.saves,before);
    const progress=[],scan=await h.api.scanIntimacyHistory(plan.id,value=>progress.push(value));
    assert.deepEqual(scan.items,[{index:0,date:'2026-03-10',estimated:true}]);assert.equal(Object.hasOwn(scan.items[0],'text'),false);assert.deepEqual(progress.at(-1),{done:3,total:3});assert.equal(metadata(chat).intimacyRecords,undefined);
    assert.throws(()=>h.api.commitIntimacyHistory(plan.id,{indices:[99]}),error=>error.code==='RUCHANG_INTIMACY_HISTORY_INVALID_SELECTION'&&error.reason==='invalid-selection');
    assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:[0]}),{days:1,judged:0});assert.equal(metadata(chat).intimacyRecords.length,1);assert.equal(metadata(chat).pregnancyAttempts,undefined);
    assert.throws(()=>h.api.commitIntimacyHistory(plan.id,{indices:[0]}),error=>error.code==='RUCHANG_INTIMACY_HISTORY_USED');
    let repeat=h.api.planIntimacyHistory('local'),repeatScan=await h.api.scanIntimacyHistory(repeat.id);assert.equal(repeat.skipped,1);assert.deepEqual(repeatScan.items,[]);
    h.api.removeIntimacy('2026-03-10');repeat=h.api.planIntimacyHistory('local');repeatScan=await h.api.scanIntimacyHistory(repeat.id);assert.deepEqual(repeatScan.items,[],'actively deleted story record stays deleted');
    h.api.addIntimacy('2026-03-10');repeat=h.api.planIntimacyHistory('local');assert.equal(repeat.skipped,3,'manual record on the day excludes every target floor on that day');
    const longLocal=h.mk('long-local',[msg(`2026-03-10。${'普通正文。'.repeat(500)}我们做了爱。`,0)]);h.go(longLocal);repeat=h.api.planIntimacyHistory('local');assert.equal(repeat.skipped,0);assert.deepEqual((await h.api.scanIntimacyHistory(repeat.id)).items,[{index:0,date:'2026-03-10',estimated:false}],'local scan keeps long visible prose');
    const unknown=h.mk('unknown',[msg('我们做了爱。',0)]),unknownState=h.go(unknown);repeat=h.api.planIntimacyHistory('local');assert.equal(repeat.scanned,1);assert.equal(repeat.skipped,0);repeatScan=await h.api.scanIntimacyHistory(repeat.id);assert.deepEqual(repeatScan.items,[{index:0,date:unknownState.storyDate,estimated:true}]);assert.deepEqual(h.api.commitIntimacyHistory(repeat.id,{indices:[0]}),{days:1,judged:0});assert.equal(metadata(unknown).intimacyRecords[0].date,unknownState.storyDate,'the comparable temporary coordinate is kept instead of being replaced with today');
    const future=h.mk('future',[msg('2030-01-10。我们做了爱。',0),msg('2030-01-05。普通正文。',1)]);h.go(future);repeat=h.api.planIntimacyHistory('local');assert.equal(repeat.skipped,1);assert.deepEqual((await h.api.scanIntimacyHistory(repeat.id)).items,[],'a floor later than the current story date is not backfilled as today');
    const noDate=h.mk('no-date',[msg('我们做了爱。',0)]);noDate.chatMetadata={ruchang:{calibration:null,cycle:{},events:[],overrides:{},tombstones:[],dateMode:'manual',manualDate:null,manualSince:0}};h.go(noDate);repeat=h.api.planIntimacyHistory('local');assert.equal(repeat.skipped,1);assert.deepEqual((await h.api.scanIntimacyHistory(repeat.id)).items,[],'a genuinely missing date remains skipped');
    h.api.updateSettings({intimacyRecord:false});assert.throws(()=>h.api.planIntimacyHistory(),error=>error.code==='RUCHANG_INTIMACY_HISTORY_RECORD_OFF');
});

test('history API commit：补判默认关闭；显式开启时仅近十二周、沿用同日固定数且不覆盖已有孕情',async()=>{
    const h=await host();
    const noJudge=h.mk('no-judge',[msg('2026-03-10。我们做了爱。',0)]);h.go(noJudge);h.api.updateCycle({enabled:true,seed:'history',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:0}});
    let plan=h.api.planIntimacyHistory(),scan=await h.api.scanIntimacyHistory(plan.id);assert.equal(plan.canJudge,true);assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:scan.items.map(x=>x.index)}),{days:1,judged:0});assert.equal(metadata(noJudge).pregnancyAttempts,undefined);
    const judged=h.mk('judge',[msg('2026-03-10。我们做了爱。',0),msg('2026-03-10。我们做了爱。',1)]);h.go(judged);h.api.updateCycle({enabled:true,seed:'history',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:0}});
    plan=h.api.planIntimacyHistory();scan=await h.api.scanIntimacyHistory(plan.id);assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:scan.items.map(x=>x.index),judge:true}),{days:1,judged:2});
    const attempts=metadata(judged).pregnancyAttempts;assert.equal(attempts.length,2);assert.equal(attempts[0].roll,attempts[1].roll,'same story day reuses the fixed draw');
    const repeat=h.api.planIntimacyHistory('local');assert.equal(repeat.skipped,2);assert.deepEqual((await h.api.scanIntimacyHistory(repeat.id)).items,[],'already judged message tokens are not offered again');
    const old=h.mk('old',[msg('2025-01-01。我们做了爱。',0),msg('2026-03-10。普通正文。',1)]);h.go(old);h.api.updateCycle({enabled:true,seed:'history',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:0}});
    plan=h.api.planIntimacyHistory();scan=await h.api.scanIntimacyHistory(plan.id);assert.equal(scan.canJudge,false);assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:scan.items.map(x=>x.index),judge:true}),{days:1,judged:0});
    const ordered=h.mk('ordered',[msg('2026-03-01。我们做了爱。',0),msg('2026-03-02。我们做了爱。',1)]);h.go(ordered);h.api.updateCycle({enabled:true,seed:'history',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:0}});plan=h.api.planIntimacyHistory();scan=await h.api.scanIntimacyHistory(plan.id);
    assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:[1,0],judge:true}),{days:2,judged:2});assert.deepEqual(metadata(ordered).intimacyRecords.map(item=>item.date),['2026-03-01','2026-03-02'],'selected floors commit from early to late');
    const pregnant=h.mk('pregnant',[msg('2026-03-10。我们做了爱。',0)]);h.go(pregnant);h.api.updateCycle({enabled:true,seed:'history',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});h.api.registerPregnancy(8,0);
    plan=h.api.planIntimacyHistory();scan=await h.api.scanIntimacyHistory(plan.id);assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:scan.items.map(x=>x.index),judge:true}),{days:1,judged:0});assert.ok(h.api.getState().cycle.pregnancy.registration,'existing pregnancy remains authoritative');
    const ended=h.mk('ended',[msg('2026-03-10。我们做了爱。',0)]);h.go(ended);h.api.updateCycle({enabled:true,seed:'history',anchorDate:'2026-03-01',length:28,periodLength:5,pregnancy:{enabled:true,mode:'fixed',probability:1}});h.api.registerPregnancy(8,0);h.api.endPregnancy('cancel');
    plan=h.api.planIntimacyHistory();scan=await h.api.scanIntimacyHistory(plan.id);assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:scan.items.map(x=>x.index),judge:true}),{days:1,judged:0});assert.equal(h.api.getState().cycle.pregnancy.conceivedDate,null,'ended pregnancy is not revived by historical judgement');
});

test('智能回溯：同一梦境按本卡开关筛选，预览不写入',async()=>{
    const h=await host(),chat=h.mk('dream-history',[
        msg('2032年3月1日。梦中我和他发生了关系，醒来时只有我一人。',0),
        msg('2032年3月2日。梦里我和他的朋友发生了关系。',1),
        msg('2032年3月3日。梦里我和他在看书，配角甲与配角乙发生了关系。',2),
        msg('2032年3月4日。梦里我与她自愿发生了关系。',3),
    ]);
    h.go(chat);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
    globalThis.__historySmartReply=items=>items.map(({index})=>({index,happened:true,dream:true,belongs:true,protection:null}));
    const preview=async()=> (await h.api.scanIntimacyHistory(h.api.planIntimacyHistory('smart').id)).items;
    assert.deepEqual(await preview(),[]);
    h.api.setCardDream(true);
    assert.deepEqual((await preview()).map(item=>item.index),[0,3]);
    assert.equal(metadata(chat).intimacyRecords,undefined);
});

test('history API smart：显式 scan 才按清洗后的保守批次外发，超长可见，失败安全且不改自动识别状态',async()=>{
    const h=await host(),texts=Array.from({length:9},(_,index)=>`2026-03-${String(index+1).padStart(2,'0')}。我们${String(index).repeat(995)}`);
    texts[0]=`<think>隐藏草稿</think><思考>中文隐藏</思考>${texts[0]}`;texts[3]=`2026-03-04。配角甲与配角乙度过了没有明说的一夜。${'3'.repeat(950)}`;texts[4]=`<status>状态误导：我们做了爱。</status><content>${texts[4]}</content>`;texts.push(`2026-03-20。${'x'.repeat(1801)}`,`2026-03-21。${'y'.repeat(12001)}`,'<draft>只有草稿</draft>');const chat=h.mk('smart-batches',texts.map((text,index)=>msg(text,index)));h.go(chat);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
    globalThis.__historySmartReply=items=>items.map(item=>({index:item.index,happened:item.index<4,protection:null,dream:item.index===1,belongs:item.index!==2}));
    const beforeStatus=h.api.getState().smartStatus,plan=h.api.planIntimacyHistory('smart');assert.equal(plan.requests,4);assert.equal(plan.skipped,2);assert.equal(globalThis.__historySmartCalls.length,0);assert.equal(metadata(chat).intimacyRecords,undefined);
    const scan=await h.api.scanIntimacyHistory(plan.id);assert.equal(globalThis.__historySmartCalls.length,4);for(const batch of globalThis.__historySmartCalls){assert.ok(batch.length<=6);assert.ok(batch.reduce((sum,item)=>sum+item.text.length,0)<=4800);assert.deepEqual(Object.keys(batch[0]).sort(),['index','text']);assert.equal(new Set(batch.map(item=>item.index)).size,batch.length);assert.doesNotMatch(JSON.stringify(batch),/隐藏草稿|中文隐藏|状态误导|think|status/);}const sent=globalThis.__historySmartCalls.flat();assert.equal(sent.filter(item=>item.index===9).length,2,'the 1800+ floor is split and checked');assert.equal(sent.some(item=>item.index===10||item.index===11),false,'truly oversized or empty floors are reported through skipped, not sent');
    assert.deepEqual(scan.items,[{index:0,date:'2026-03-01',estimated:false}]);assert.equal(JSON.stringify(scan).includes('我们'),false);assert.equal(h.api.getState().smartStatus,beforeStatus);assert.equal(metadata(chat).intimacyRecords,undefined);
    assert.deepEqual(h.api.commitIntimacyHistory(plan.id,{indices:[0],judge:false}),{days:1,judged:0});assert.equal(metadata(chat).intimacyRecords[0].source,'smart');
    const failed=h.mk('smart-failed',[msg('2026-03-10。我们没有明说。',0)]);h.go(failed);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});globalThis.__historySmartReply=()=>{const error=new Error('SECRET raw failure');error.safeReason='network';throw error;};
    const failedPlan=h.api.planIntimacyHistory('smart');await assert.rejects(h.api.scanIntimacyHistory(failedPlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_NETWORK'&&error.reason==='network'&&!/SECRET/.test(error.message));assert.equal(metadata(failed).intimacyRecords,undefined);
    const timed=h.mk('smart-timeout',texts.slice(0,8).map((text,index)=>msg(text,index)));
    h.go(timed);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
    const timedPlan=h.api.planIntimacyHistory('smart'),beforeTimeout=globalThis.__historySmartCalls.length;
    assert.ok(timedPlan.requests>1);
    globalThis.__historySmartReply=()=>{throw Object.assign(new Error('raw-private'),{safeReason:'timeout'});};
    await assert.rejects(h.api.scanIntimacyHistory(timedPlan.id),error=>error.reason==='timeout'&&!/raw-private/.test(error.message));
    assert.equal(globalThis.__historySmartCalls.length,beforeTimeout+1,'超时不重试，也不发送下批');
    assert.equal(metadata(timed).intimacyRecords,undefined);
    const missing=h.mk('smart-missing',[msg('2026-03-10。我们没有明说。',0)]);h.go(missing);h.api.updateSettings({smartEnabled:true});globalThis.__historySmartReply=()=>[];const missingPlan=h.api.planIntimacyHistory('smart');await assert.rejects(h.api.scanIntimacyHistory(missingPlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_FORMAT'&&error.reason==='format');assert.equal(metadata(missing).intimacyRecords,undefined);
    const unavailable=h.mk('smart-offline',[msg('2026-03-10。我们没有明说。',0)],false);h.go(unavailable);h.api.updateSettings({smartEnabled:true});const calls=globalThis.__historySmartCalls.length;assert.throws(()=>h.api.planIntimacyHistory('smart'),error=>error.code==='RUCHANG_INTIMACY_HISTORY_SETUP'&&error.reason==='setup');assert.equal(globalThis.__historySmartCalls.length,calls);
});

test('history API cancel/stale：分批 yield 可停止，取消作废迟到回包；连接、卡、Persona、翻页编辑和提交前变化均失效',async()=>{
    const h=await host(),local=h.mk('local-cancel',Array.from({length:20},(_,index)=>msg('2026-03-10。我们做了爱。',index)));h.go(local);let localPlan=h.api.planIntimacyHistory('local'),progress=0;
    const localPending=h.api.scanIntimacyHistory(localPlan.id,value=>{progress++;if(value.done===16)h.api.cancelIntimacyHistory(localPlan.id);});await assert.rejects(localPending,error=>error.code==='RUCHANG_INTIMACY_HISTORY_CANCELED'&&error.reason==='canceled');assert.ok(progress<=2);assert.equal(metadata(local).intimacyRecords,undefined);
    const chat=h.mk('cancel',Array.from({length:7},(_,index)=>msg(`2026-03-${String(index+1).padStart(2,'0')}。我们没有明说。`,index)));h.go(chat);h.api.updateSettings({smartEnabled:true,smartAutoEnabled:false});
    let release;globalThis.__historySmartReply=items=>new Promise(resolve=>{release=()=>resolve(items.map(item=>({index:item.index,happened:true,protection:null,dream:false,belongs:true})));});
    const plan=h.api.planIntimacyHistory('smart'),pending=h.api.scanIntimacyHistory(plan.id),same=h.api.scanIntimacyHistory(plan.id);assert.equal(plan.requests,2);assert.equal(pending,same);await Promise.resolve();assert.equal(globalThis.__historySmartCalls.length,1);
    assert.equal(h.api.cancelIntimacyHistory(plan.id),true);release();await assert.rejects(pending,error=>error.code==='RUCHANG_INTIMACY_HISTORY_CANCELED'&&error.reason==='canceled');assert.equal(globalThis.__historySmartCalls.length,1);assert.equal(metadata(chat).intimacyRecords,undefined);

    globalThis.__historySmartReply=items=>items.map(item=>({index:item.index,happened:true,protection:null,dream:false,belongs:true}));const connectionPlan=h.api.planIntimacyHistory('smart'),calls=globalThis.__historySmartCalls.length;
    h.api.updateSettings({smartModels:{'':'another-model'}});await assert.rejects(h.api.scanIntimacyHistory(connectionPlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_STALE'&&error.reason==='stale');assert.equal(globalThis.__historySmartCalls.length,calls);
    const datePlan=h.api.planIntimacyHistory('smart'),dateCalls=globalThis.__historySmartCalls.length;h.api.setStoryDate('2026-03-20');await assert.rejects(h.api.scanIntimacyHistory(datePlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_STALE'&&error.reason==='stale');assert.equal(globalThis.__historySmartCalls.length,dateCalls,'manual date change expires before any private text is sent');h.api.setDateMode('auto');
    chat.characters[0].avatar='other-card.png';const cardPlan=h.api.planIntimacyHistory('local');chat.characters[0].avatar='third-card.png';await assert.rejects(h.api.scanIntimacyHistory(cardPlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_STALE');
    chat.characters[0].avatar='other-card.png';const personaPlan=h.api.planIntimacyHistory('local');h.persona.setAvatar('persona-b.png');await assert.rejects(h.api.scanIntimacyHistory(personaPlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_STALE');h.persona.setAvatar('persona-a.png');
    const pagePlan=h.api.planIntimacyHistory('local');chat.chat[0].mes='2026-03-01。已经改页。';await assert.rejects(h.api.scanIntimacyHistory(pagePlan.id),error=>error.code==='RUCHANG_INTIMACY_HISTORY_STALE');
    const commitPlan=h.api.planIntimacyHistory('local'),scanned=await h.api.scanIntimacyHistory(commitPlan.id);chat.chat[0].mes='2026-03-01。提交前再次编辑。';assert.throws(()=>h.api.commitIntimacyHistory(commitPlan.id,{indices:scanned.items.map(x=>x.index)}),error=>error.code==='RUCHANG_INTIMACY_HISTORY_STALE');
});
