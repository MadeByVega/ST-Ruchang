import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView,weatherRegionId} from '../weather-context.js';
import {deriveTimelineWithMessageDates,addDays} from '../timeline.js';

const today='2032-02-28',tomorrow='2032-02-29',after='2032-03-01';
const player=mes=>({mes,is_user:true});
const story=mes=>({mes,is_user:false});
function play(turns=[],extra={}){
 const messages=[story('2032年2月28日。地点：杭州。天气：晴。'),...turns];
 const seed='direction',t=deriveTimelineWithMessageDates(messages,null,'manual',null,false,null,{}, {autoFill:true,seed});
 const engine=deriveWeatherEngine({messages,storyDate:t.storyDate,storyTime:t.storyTime,messageDates:t.messageDates,seed,options:{enabled:true,weatherAuto:true,weatherEnabled:true},...extra});
 return {date:t.storyDate,on:date=>engine.forDate(date).regions[0],now:engine.current.regions[0],prompt:getWeatherPromptView({weather:engine.current},'notice').actual};
}

test('玩家能用括号安排明天和后天，不会提前换日或改掉眼前的晴天',()=>{
 for(const [mes,offset,sky] of [['（明天下雨）',1,'雨'],['(明天来场小雨吧)',1,'小雨'],['（让明天下一场大雪吧！）',1,'大雪'],['（明日天气：多云）',1,'多云'],['我撑着伞。\n（后天放晴）',2,'晴'],['把明天的天气改成雷雨。',1,'雷雨'],['让明天下雪吧',1,'雪'],['明天来场雨吧',1,'雨'],['我先睡了（明天下雨）',1,'雨'],['（天气：明天小雪）',1,'小雪'],['（大后天来一场雷阵雨）',3,'雷阵雨']]){
  const e=play([player(mes)]);assert.equal(e.date,today,mes);assert.equal(e.now.weather,'晴',mes);
  const target=e.on(addDays(today,offset));assert.equal(target.weather,sky,mes);assert.equal(target.simulated.weather,false,mes);
  assert.doesNotMatch(e.prompt,/小雨|大雪|多云|雷雨/);
 }
});

test('同句多天、跨月、临时改口、原楼改写和撤回都按当前版本重算',()=>{
 const mixed=play([player('（明天来一场大雨）今天窗外下起了雪。')]);
 assert.match(mixed.now.weather,/雪/);assert.equal(mixed.on(tomorrow).weather,'大雨');
 const a=player('（明天来一场大雨，后天放晴。）');
 const e=play([a]);assert.equal(e.on(tomorrow).weather,'大雨');assert.equal(e.on(after).weather,'晴');
 assert.equal(play([a,player('（明天改成小雪）')]).on(tomorrow).weather,'小雪');
 a.mes='（明天起雾）';assert.equal(play([a]).on(tomorrow).weather,'雾');
 assert.equal(play([]).on(tomorrow).simulated.weather,true);
 const advanced=play([a,story('次日清晨，他收起了书。')]);
 assert.equal(advanced.date,tomorrow);assert.equal(advanced.now.weather,'雾');assert.match(advanced.prompt,/当前场景：雾/);assert.doesNotMatch(advanced.prompt,/杭州/);
 assert.equal(advanced.on(after).simulated.weather,true);
});

test('对白、问句、预报、假设、系统、隐藏内容不能偷偷安排天气',()=>{
 const baseline=play().on(tomorrow);
 for(const m of [story('（明天下暴雨）'),player('明天下暴雨'),player('（明天会下暴雨吗？）'),player('（明天可能下暴雨）'),player('（要是明天下暴雨就好了）'),player('天气预报说（明天下暴雨）'),player('他说：“（明天下暴雨）”'),player('（明天下暴雨）？'),player('“让明天下暴雨吧”'),player('> （明天下暴雨）'),player('```\n（明天下暴雨）\n```'),player('<think>（明天下暴雨）</think>'),player('<!--（明天下暴雨）-->'),{...player('（明天下暴雨）'),is_system:true},{...player('（明天下暴雨）'),extra:{bbs_omit:true}}]){
  const e=play([m]);assert.equal(e.date,today,m.mes);assert.equal(e.now.weather,'晴',m.mes);assert.deepEqual(e.on(tomorrow),baseline,m.mes);
 }
});

test('括号前后带否定、取消或询问时，不把提到的天气当作新安排',()=>{
 const baseline=play([]).on(tomorrow);
 for(const text of ['不要（明天下雨）','取消（明天下雨）','别再安排（明天下雨）','我不需要（明天下雨）','撤销刚才的（明天下雨）','（明天下雨）算了','（明天下雨），取消','（明天下雨）可以吗？']){
  assert.deepEqual(play([player(text)]).on(tomorrow),baseline,text);
 }
 assert.equal(play([player('不要下雪了。改成（明天下雨）')]).on(tomorrow).weather,'雨');
});

test('手动单日天气、锁定、到当天实际天气优先；不传到另一地区',()=>{
 const p=player('（明天下大雨）'),id=weatherRegionId('杭州');
 assert.equal(play([p],{regionDays:{[tomorrow]:{[id]:{weather:'多云'}}}}).on(tomorrow).weather,'多云');
 assert.equal(play([p],{regionManual:{[id]:{weather:{value:'晴'}}}}).on(tomorrow).weather,'晴');
 const actual=play([p,story('次日。天气：晴。')]);assert.equal(actual.now.weather,'晴');
 const moved=play([p,story('次日。我抵达北京。')]);assert.equal(moved.now.region,'北京');assert.equal(moved.now.simulated.weather,true);
 assert.equal(play([p],{options:{weatherAuto:false}}).on(tomorrow).weather,null);
 assert.deepEqual(play([p],{options:{weatherEnabled:false}}).now,undefined);
});
