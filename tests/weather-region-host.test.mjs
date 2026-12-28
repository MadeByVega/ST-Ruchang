import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('地区校正、逐日覆盖与退回剧情日期保持地域归属',async()=>{
 const handlers={},shared={};let active;
 const mk=id=>({chatId:id,characterId:0,groupId:null,characters:[{name:'乙',avatar:'card.png'}],name1:'甲',name2:'乙',
  chat:[{mes:'2026-01-01。地点：北京。天气：晴。',is_user:false},{mes:'2026-01-02。地点：上海。天气：雨。',is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_EDITED:'edited',MESSAGE_DELETED:'deleted',MESSAGE_SWIPED:'swiped'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(key,text){this.sent=text;}});
 const a=mk('a'),b=mk('b');active=a;
 globalThis.SillyTavern={getContext:()=>active};globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'", "'data:text/javascript,export%20let%20user_avatar%3D%22alice%22'")
  .replace("'/scripts/user.js'", "'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'", "'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'", "'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'", "'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'", "'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/, "'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__regionHostApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 for(const name of ['history-screen.js','history-review.js','intimacy.js','cycle-schemes.js','memory-source.js','cycle.js','timeline.js','storage.js','smart.js','custom-connections.js','pregnancy.js','date-prompt.js','update-reload.js','request-check.js','update-check.js','models.js','weather-context.js']) source=source.replace(`'./${name}?v=0.1.44-beta.2'`,`'${new URL('../'+name+'?v=0.1.44-beta.2',import.meta.url).href}'`);
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__regionHostApi;
 const bj=api.getWeatherForDate('2026-01-01').regions.find(x=>x.region==='北京').id;
 const sh=api.getState().weather.regions.find(x=>x.region==='上海').id;
 api.setStoryDate('2026-01-01');assert.equal(api.getState().weather.regions[0].id,bj);
 api.setWeatherPerson(bj,{weather:'雪'});assert.equal(api.getState().weather.regions[0].weather,'雪');
 api.setStoryDate('2026-01-02');assert.equal(api.getState().weather.regions[0].id,sh);
 api.setWeatherPerson(sh,{weather:'阴',temperature:8});assert.equal(api.getState().weather.regions[0].weather,'阴');
 api.setStoryDate('2026-01-01');assert.equal(api.getState().weather.regions[0].weather,'雪');
 api.setWeatherDay(bj,'2026-01-01',{weather:'雨',temperature:0});assert.equal(api.getWeatherForDate('2026-01-01').regions[0].weather,'雨');
 api.setWeatherDay(bj,'2026-01-01',null);assert.equal(api.getState().weather.regions[0].weather,'雪');
 api.setStoryDate('2026-01-02');api.setWeatherPerson(sh,{region:'东京',place:'公寓'});
 const tokyo=api.getState().weather.regions[0].id;assert.notEqual(tokyo,sh);assert.equal(api.getState().weather.regions[0].region,'东京');
 assert.equal(api.getWeatherForDate('2026-01-01').regions[0].id,bj);
 api.setStoryDate('2026-01-03');api.unlockWeatherPerson(tokyo,'location');assert.equal(api.getState().weather.regions[0].id,sh);
 assert.equal(api.getWeatherForDate('2026-01-02').regions[0].id,tokyo);
 active=b;handlers.chat();assert.equal(api.getState().weather.regions[0].region,'上海');
 active=a;handlers.chat();assert.equal(api.getState().weather.regions[0].id,sh);
 // Deleting a floor or selecting another reply recomputes from visible chat.
 const changed=mk('events');active=changed;handlers.chat();assert.equal(api.getState().weather.regions[0].region,'上海');
 changed.chat.pop();handlers.deleted();assert.equal(api.getState().weather.regions[0].region,'北京');
 changed.chat.push({mes:'2026-01-02。地点：上海。天气：雨。',is_user:false,swipe_id:0,swipes:['上海','普通对白']});handlers.swiped();
 assert.equal(api.getState().weather.regions[0].region,'上海');
 changed.chat[1].mes='2026-01-02。普通对白。';changed.chat[1].swipe_id=1;handlers.swiped();
 assert.equal(api.getState().weather.regions[0].region,'北京');
 // One current scene. Corrections stay attached to each city when the scene moves.
 const multi=mk('multiple');multi.chat=[{mes:'2026-01-05。乙在上海，天气晴。甲在北京，窗外下雨。',is_user:false}];active=multi;handlers.chat();
 const firstRegion=()=>api.getState().weather.regions[0];
 const beijing=firstRegion().id;
 for(const weatherRegion of [false,true]) {
  api.updateSettings({weatherRegion,weatherPlace:false});
  const state=api.getState(),line=api.getPromptView('weather','notice').actual;
  assert.ok(line && state.preview.includes(line));assert.equal(multi.sent,state.preview);
  assert.equal(api.getWeatherForDate('2026-01-05').regions.length,1);
  assert.match(line,weatherRegion?/北京.*雨/:/当前场景.*雨/);
  assert.doesNotMatch(line,/上海|晴/);
 }
 api.setWeatherPerson(beijing,{region:'东京'});const tokyoId=firstRegion().id;assert.equal(firstRegion().region,'东京');
 multi.chat.push({mes:'2026-01-06。我到了上海。',is_user:true});handlers.edited(1);
 const shanghai=firstRegion().id;assert.equal(firstRegion().region,'上海');
 api.setWeatherPerson(shanghai,{region:'伦敦'});const londonId=firstRegion().id;assert.equal(firstRegion().region,'伦敦');
 assert.equal(api.getWeatherForDate('2026-01-05').regions[0].id,tokyoId);
 api.unlockWeatherPerson(londonId,'location');assert.equal(firstRegion().region,'上海');
 multi.chat.push({mes:'2026-01-07。我回到北京。',is_user:true});handlers.edited(2);
 assert.equal(firstRegion().region,'东京');api.unlockWeatherPerson(tokyoId,'location');assert.equal(firstRegion().region,'北京');
 assert.equal(api.getWeatherForDate('2026-01-06').regions[0].id,shanghai);
 // Even an older chat with places enabled must not publish the building or room.
 const indoor=mk('indoor');indoor.chat=[{mes:'2026-01-05。地点：上海·旧公寓·书房。天气：晴。',is_user:false}];active=indoor;handlers.chat();
 api.updateSettings({weatherPlace:true,weatherRegion:true,weatherIndoor:true,weatherTemperature:true});
 const city=api.getState().weather.regions[0];assert.equal(city.region,'上海');assert.equal(city.place,'');assert.equal(city.room,'');
 api.setWeatherPerson(city.id,{temperature:0,indoorTemperature:22});
 const sentWeather=()=>{
  const line=api.getPromptView('weather','notice').actual;
  assert.equal(indoor.sent,api.getState().preview);assert.ok(!line || indoor.sent.includes(line));
  assert.doesNotMatch(indoor.sent,/旧公寓|书房/);return line;
 };
 assert.match(sentWeather(),/室内22℃ 室外0℃/);
 api.updateSettings({weatherIndoor:false});assert.match(sentWeather(),/室外0℃/);assert.doesNotMatch(sentWeather(),/室内|→/);
 api.updateSettings({weatherIndoor:true,weatherTemperature:false});assert.match(sentWeather(),/室内22℃/);assert.doesNotMatch(sentWeather(),/室外|→/);
 api.updateSettings({weatherIndoor:false,weatherTemperature:false});assert.doesNotMatch(sentWeather(),/℃|→/);
 api.updateSettings({weatherIndoor:true,weatherTemperature:true});assert.match(sentWeather(),/室内22℃ 室外0℃/);
 api.updateSettings({weatherInject:false});assert.equal(sentWeather(),'');assert.doesNotMatch(indoor.sent,/室内22℃|室外0℃/);
 api.updateSettings({weatherInject:true,injectEnabled:false});assert.equal(sentWeather(),'');assert.equal(indoor.sent,'');
 api.updateSettings({injectEnabled:true});api.unlockWeatherPerson(city.id,'indoorTemperature');assert.match(sentWeather(),/室内\d+℃ 室外0℃/);assert.doesNotMatch(sentWeather(),/室内22℃/,'unlocked: back to the automatic room temperature');
 // The temperature master switch hides both readings in the sent text, keeps the stored choices and restores them.
 api.updateSettings({weatherTempEnabled:false});assert.doesNotMatch(sentWeather(),/℃|→|室内|室外/);assert.match(sentWeather(),/晴/,'weather still sent');
 assert.equal(api.getState().settings.weatherTemperature,true);assert.equal(api.getState().settings.weatherIndoor,true);
 assert.ok(api.getState().weather.regions.every(r=>r.temperature==null&&r.indoorTemperature==null&&r.temperatureMin==null),'state carries no temperature');
 api.updateSettings({weatherTempEnabled:true});assert.match(sentWeather(),/室内\d+℃ 室外0℃/);
 // Outdoor display off: the room value is still sent, never the outdoor one.
 api.updateSettings({weatherTemperature:false});assert.match(sentWeather(),/室内\d+℃/);assert.doesNotMatch(sentWeather(),/室外|→|0℃/);
 api.updateSettings({weatherTemperature:true,weatherAuto:false});assert.match(sentWeather(),/室内\d+℃ 室外0℃/,'a legacy weatherAuto:false no longer blocks local weather');
 assert.equal(api.getState().settings.weatherAuto,true,'retired field projected on');
 api.updateSettings({weatherEnabled:false});assert.equal(sentWeather(),'');assert.deepEqual(api.getState().weather.regions,[],'the weather master switch still turns everything off');
 api.updateSettings({weatherEnabled:true,weatherAuto:true});
});
