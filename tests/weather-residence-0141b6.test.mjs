import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {cardResidenceRegion,deriveWeatherEngine} from '../weather-context.js';
import {weatherRegionId} from '../weather-regions.js';

const opts={enabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,weatherPlace:false,weatherCondition:true,weatherTempEnabled:true,weatherTemperature:true,weatherIndoor:true};
const regions=(messages,extra={})=>deriveWeatherEngine({messages:messages.map((mes,index)=>({mes,is_user:index%2===1})),storyDate:extra.storyDate||'2031-01-01',seed:'synthetic',options:opts,initialRegion:'万家星',...extra});

// All names and locations in this file are synthetic placeholders.
test('角色卡常住地只读本人描述与性格中的唯一地区，并裁掉详细地址',()=>{
 const names={user:'玩家甲',character:'角色甲'};
 assert.equal(cardResidenceRegion(['常住地：万家星·青叶路88号'],names),'万家星');
 assert.equal(cardResidenceRegion(['角色甲目前现居于云河城青叶区某公寓'],names),'云河城');
 assert.equal(cardResidenceRegion(['现住在青岚州','性格安静。常住地：青岚州'],names),'青岚州','same region may repeat');
 for(const text of [
  '出生于云河城，后来四处旅行','故乡是云河城','就读学校位于云河城','工作地：云河城','曾住在云河城','未来计划常住云河城',
  '玩家甲现居云河城','示例：常住地为云河城','【配角】\n配角乙现居云河城',
 ])assert.equal(cardResidenceRegion([text],names),'',text);
 assert.equal(cardResidenceRegion(['常住地：万家星','性格：现居云河城'],names),'','conflicting regions are not guessed');
});

test('常住地只作最低优先级初始地区，剧情移动、记忆、智能和手动地区优先并保留日期历史',()=>{
 let engine=regions(['2031-01-01。在家里醒来。']);
 assert.deepEqual(engine.current.regions.map(item=>item.region),['万家星']);
 engine=regions(['2031-01-01。在办公室醒来。']);
 assert.deepEqual(engine.current.regions.map(item=>item.region),[''],'a non-home venue does not claim the residence city');
 engine=regions(['2031-01-01。在家里醒来。','2031-01-02。来到云河城。'],{storyDate:'2031-01-02'});
 assert.deepEqual(engine.forDate('2031-01-01').regions.map(item=>item.region),['万家星']);
 assert.deepEqual(engine.current.regions.map(item=>item.region),['云河城'],'real movement wins');
 engine=regions(['2031-01-01。在家里睡着了。','2031-01-02。梦里来到云河城。'],{storyDate:'2031-01-02'});
 assert.deepEqual(engine.current.regions.map(item=>item.region),['万家星'],'dream movement is ignored');
 engine=regions(['2031-01-01。在家里醒来。'],{memoryScene:{index:0,text:'场景位置：云河城'}});
 assert.deepEqual(engine.current.regions.map(item=>item.region),['云河城'],'explicit memory region wins');
 engine=regions(['2031-01-01。在家里醒来。'],{smartValidated:true,smart:[{index:1,weatherRegions:[{region:'云河城'}]}]});
 assert.deepEqual(engine.current.regions.map(item=>item.region),['云河城'],'validated smart region wins');
 const id=weatherRegionId('云河城');
 engine=regions(['2031-01-01。在家里醒来。'],{regionManual:{[id]:{location:{region:'云河城'}}},regionCurrent:[{startDate:'2031-01-01',value:{sourceId:'region:scene',id,startDate:'2031-01-01'}}]});
 assert.deepEqual(engine.current.regions.map(item=>item.region),['云河城'],'manual correction wins');
 assert.deepEqual(regions(['2031-01-01。在家里醒来。'],{options:{...opts,weatherEnabled:false}}).current.regions,[]);
 assert.deepEqual(regions(['2031-01-01。在家里醒来。'],{options:{...opts,weatherAuto:false}}).current.regions.map(item=>item.region),['']);
});

async function host() {
 const handlers={},shared={};let active,modelCalls=0;
 const mk=(id,card,{groupId=null}={})=>({chatId:id,characterId:0,groupId,characters:[{name:'角色甲',avatar:`${id}.png`,...card}],name1:'玩家甲',name2:'角色甲',chat:[{mes:'2031-01-01。在家里醒来。',is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',generateRaw:async()=>{modelCalls++;throw new Error('unexpected model call');},eventTypes:{CHAT_CHANGED:'chat',MESSAGE_RECEIVED:'received',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(key,fn)=>handlers[key]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){}});
 active=mk('none',{});active.chatId=undefined;active.chat=[];
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'","'data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22'")
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__weatherResidenceApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__weatherResidenceApi,go=context=>{active=context;handlers.chat?.();return api.getState();};
 return {api,mk,go,handlers,get modelCalls(){return modelCalls;}};
}

test('真实宿主只接单人卡描述和性格，切卡刷新；群聊、冲突和 scenario 不作兜底',async()=>{
 const h=await host();
 const first=h.mk('card-a',{description:'常住地：万家星·青叶路88号',personality:'性格安静',scenario:'常住地：错误城'});
 let state=h.go(first);
 assert.deepEqual(state.weather.regions.map(item=>item.region),['万家星']);
 assert.doesNotMatch(JSON.stringify(state.weather.regions),/青叶路|角色甲|玩家甲/,'only the region reaches weather state');
 first.chat.push({mes:'2031-01-02。来到云河城。',is_user:false,send_date:'card-a-1'});h.handlers.received?.(1,'normal');state=h.api.getState();
 assert.deepEqual(state.weather.regions.map(item=>item.region),['云河城']);
 const second=h.mk('card-b',{description:'没有地点字段',personality:'目前现居青岚州'});state=h.go(second);
 assert.deepEqual(state.weather.regions.map(item=>item.region),['青岚州'],'switching cards rebuilds the fallback');
 assert.deepEqual(h.go(h.mk('scenario-only',{scenario:'常住地：万家星'})).weather.regions.map(item=>item.region),['']);
 assert.deepEqual(h.go(h.mk('conflict',{description:'常住地：万家星',personality:'现居云河城'})).weather.regions.map(item=>item.region),['']);
 assert.deepEqual(h.go(h.mk('group',{description:'常住地：万家星'},{groupId:'group-a'})).weather.regions.map(item=>item.region),['']);
 assert.equal(h.modelCalls,0,'card residence is local and never calls the secondary API');
});
