import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine, weatherRegionId, splitAutoLocation} from '../weather-context.js';
import {simulateWeather} from '../weather.js';

const options={enabled:true,weatherEnabled:true,weatherAuto:true,weatherRegion:true,smartOnly:true,weatherIndoor:true,weatherTemperature:true,weatherTempEnabled:true};
const sim=(region,date='2031-03-10',time='15:00',seed='fixture')=>simulateWeather({date,time,location:{region},seed,estimate:true});
const values=row=>[row.temperature,row.temperatureMin,row.temperatureMax];

// 全部使用虚构对话与合成日期；真实地名只用于核对既有气候模型。
function forecast(regions,{seed='fixture',date='2031-03-10',time='15:00',extra={}}={}){
 const messages=[{mes:'地点：工作室。',is_user:false}],smart=[];
 for(const region of regions){
  messages.push({mes:'继续。',is_user:true},{mes:'窗前放着一盆花。',is_user:false});
  smart.push({index:messages.length,weatherRegions:[typeof region==='string'?{region,weather:null,temperature:null,indoorTemperature:null}:region]});
 }
 return deriveWeatherEngine({messages,storyDate:date,storyTime:time,messageDates:messages.map(()=>date),seed,options,smart,smartValidated:true,openingLocation:{region:'',place:'工作室'},...extra});
}
const row=f=>f.current.regions[0];

test('同场景补全真实城市后按城市气候估算，直接出现同样命中',()=>{
 for(const city of ['香港','北京','上海','广州','深圳','杭州','南京','苏州','成都','重庆','武汉','西安','天津','长沙','青岛','厦门','哈尔滨','新加坡','悉尼']){
  const filled=row(forecast([city])),want=sim(city);
  assert.equal(filled.region,city,city);
  assert.deepEqual(values(filled),values(want),city);
  assert.equal(filled.weather,want.weather,city);
  const direct=row(forecast([city],{extra:{openingLocation:{region:city,place:'工作室'}}}));
  assert.equal(direct.region,city,city);
  assert.deepEqual(values(direct),values(want),`${city} 直接出现`);
 }
});

test('香港系列地名归到香港并显示城市，同城反复切换保持同一读数',()=>{
 const want=sim('香港'),date='2031-03-10',time='15:00';
 for(const sequence of [
  ['香港','铜锣湾','香港'],
  ['香港','銅鑼灣','中环','尖沙咀','香港'],
  ['香港特别行政区','香港特别行政区中西区','港岛','九龙','新界','香港'],
  ['铜锣湾','尖沙咀','湾仔'],
 ]){
  for(const seed of ['fixture-a','fixture-b']){
   const f=forecast(sequence,{seed,date,time}),r=row(f);
   assert.equal(r.region,'香港',sequence.join('→'));
   assert.deepEqual(values(r),values(sim('香港',date,time,seed)),sequence.join('→'));
   assert.equal(r.weather,sim('香港',date,time,seed).weather,sequence.join('→'));
  }
 }
 const hk=forecast(['香港'],{date,time});
 const district=hk.forDate(date).regions[0];
 assert.equal(district.region,'香港');
 assert.deepEqual(values(district),values(sim('香港',date,time)));
 assert.equal(row(forecast(['香港特别行政区'],{date,time})).region,'香港');
});

test('已有城市时下级地名不抢城市，其它城市的中环铜锣湾不硬归香港',()=>{
 for(const [city,detail] of [['北京','中环'],['北京','朝阳区'],['上海','浦东新区'],['上海','铜锣湾'],['南京','新街口'],['广州','天河区']]){
  const f=forecast([city,detail]),r=row(f),want=sim(city);
  assert.equal(r.region,city,`${city}→${detail}`);
  assert.deepEqual(values(r),values(want),`${city}→${detail}`);
 }
 const alone=row(forecast(['中环']));
 assert.notEqual(alone.region,'香港');
 assert.notDeepEqual(values(alone),values(sim('香港')));
 const beijing=row(forecast(['北京中环']));
 assert.equal(beijing.region,'北京');
 assert.deepEqual(values(beijing),values(sim('北京')));
 const hongkong=row(forecast(['香港中环']));
 assert.equal(hongkong.region,'香港');
 assert.deepEqual(values(hongkong),values(sim('香港')));
});

test('省市全名归一保留市，只有省份沿用省，真实跨城切换目的地',()=>{
 for(const [raw,region] of [
  ['广东省深圳市南山区','深圳市'],
  ['江苏省苏州市姑苏区','苏州市'],
  ['浙江省杭州市西湖区','杭州市'],
  ['上海市徐汇区','上海市'],
  ['北京市朝阳区','北京市'],
  ['四川省成都市武侯区','成都市'],
  ['西藏自治区拉萨市城关区','拉萨市'],
  ['内蒙古自治区呼和浩特市新城区','呼和浩特市'],
  ['广西壮族自治区南宁市青秀区','南宁市'],
  ['广东省','广东省'],
  ['江苏','江苏'],
  ['西藏自治区','西藏自治区'],
 ]){
  const r=row(forecast([raw]));
  assert.equal(r.region,region,raw);
  assert.deepEqual(values(r),values(sim(region)),raw);
 }
 const moved=row(forecast(['香港','北京','悉尼']));
 assert.equal(moved.region,'悉尼');
 assert.deepEqual(values(moved),values(sim('悉尼')));
 assert.deepEqual([splitAutoLocation('北京中环').region,splitAutoLocation('北京中环').place],['北京','中环']);
 assert.deepEqual([splitAutoLocation('香港中环').region,splitAutoLocation('香港中环').place],['香港','中环']);
});

test('不同月份与南北半球跟随当地季节',()=>{
 const temp=(city,date)=>sim(city,date).temperature;
 assert.ok(temp('悉尼','2031-01-15')>temp('悉尼','2031-07-15'));
 assert.ok(temp('北京','2031-07-15')>temp('北京','2031-01-15'));
 assert.ok(temp('悉尼','2031-01-15')>temp('北京','2031-01-15'));
 assert.ok(temp('北京','2031-07-15')>temp('悉尼','2031-07-15'));
 const r=row(forecast(['悉尼'],{date:'2031-07-15'}));
 assert.deepEqual(values(r),values(sim('悉尼','2031-07-15')));
});

test('架空地区保留补齐连续性，真实城市覆盖旧临时值',()=>{
 const messages=[{mes:'地点：工作室。',is_user:true},{mes:'窗边很安静。',is_user:false}];
 const base={messages,storyDate:'2031-03-10',storyTime:'15:00',messageDates:['2031-03-10','2031-03-10'],seed:'fixture',options,smartValidated:true,openingLocation:{region:'',place:'工作室'}};
 const before=row(deriveWeatherEngine({...base,smart:[]}));
 const fictional=row(deriveWeatherEngine({...base,smart:[{index:2,weatherRegions:[{region:'南沅市',weather:null,temperature:null,indoorTemperature:null}]}]}));
 assert.equal(fictional.region,'南沅市');
 assert.deepEqual(values(fictional),values(before));
 assert.equal(fictional.indoorTemperature,before.indoorTemperature);
 const later=row(deriveWeatherEngine({...base,smart:[{index:2,weatherRegions:[{region:'南沅市',weather:null,temperature:null,indoorTemperature:null}]},{index:3,weatherRegions:[{region:'铜锣湾',weather:null,temperature:null,indoorTemperature:null}]}]}));
 assert.equal(later.region,'南沅市');
 const hk=row(forecast(['香港']));
 assert.deepEqual(values(hk),values(sim('香港')));
});

test('未入气候表的无后缀城市仍可切换，同城街区不抢城市',()=>{
 for(const [from,to] of [['香港','鹿特丹'],['北京','曼彻斯特'],['北京','维也纳'],['新加坡','奥斯陆'],['上海','阿瓦隆']]){
  const r=row(forecast([from,to]));
  assert.equal(r.region,to,`${from}→${to}`);
  const e=forecast([from,to]);
  assert.deepEqual(values(e.forDate('2031-03-10').regions[0]),values(r),`${from}→${to} 当日稳定`);
 }
 for(const [city,detail] of [['南京','新街口'],['北京','中环'],['上海','铜锣湾'],['广州','天河区']]){
  const r=row(forecast([city,detail]));
  assert.equal(r.region,city,`${city}→${detail}`);
  assert.notEqual(r.region,'香港');
 }
 assert.equal(row(forecast(['香港','中环'])).region,'香港');
 assert.equal(row(forecast(['香港','铜锣湾'])).region,'香港');
});

test('省名可省略，字典外城市保留名称并借省气候，普通词不按省拆',()=>{
 for(const raw of ['广东汕头市龙湖区','广东省汕头市龙湖区']){
  const parts=splitAutoLocation(raw);
  assert.equal(parts.region,'汕头市',raw);
  assert.equal(parts.climateReference,'广东',raw);
  const r=row(forecast([raw])),want=simulateWeather({date:'2031-03-10',time:'15:00',location:{region:'汕头市',climateReference:'广东'},seed:'fixture',estimate:true});
  assert.equal(r.region,'汕头市',raw);
  assert.deepEqual(values(r),values(want),raw);
  assert.ok(r.temperature>12,raw);
 }
 for(const word of ['江苏路','广东话','海南鸡饭']){
  assert.equal(splitAutoLocation(word).region,word,word);
  assert.equal(splitAutoLocation(word).place,'',word);
 }
});

test('旧九龙地区校正仅在该地区命中，新香港校正优先且不漏到香港',()=>{
 const date='2031-03-10',oldId=weatherRegionId('九龙'),hkId=weatherRegionId('香港');
 const oldManual={[oldId]:{temperature:{value:30,startDate:date}}};
 const inKowloon=row(forecast(['九龙'],{date,extra:{regionManual:oldManual}}));
 assert.equal(inKowloon.region,'香港');
 assert.equal(inKowloon.temperature,30);
 const stillKowloon=row(forecast(['九龙','九龙'],{date,extra:{regionManual:oldManual}}));
 assert.equal(stillKowloon.temperature,30);
 const hkOnly=row(forecast(['香港'],{date,extra:{regionManual:oldManual}}));
 assert.notEqual(hkOnly.temperature,30);
 assert.deepEqual(values(hkOnly),values(sim('香港',date)));
 const both={...oldManual,[hkId]:{temperature:{value:10,startDate:date}}};
 assert.equal(row(forecast(['九龙'],{date,extra:{regionManual:both}})).temperature,10,'新香港校正优先');
 const oldDay={[date]:{[oldId]:{temperature:28}}};
 assert.equal(row(forecast(['九龙'],{date,extra:{regionDays:oldDay}})).temperature,28,'旧逐日校正命中');
 assert.notEqual(row(forecast(['香港'],{date,extra:{regionDays:oldDay}})).temperature,28,'逐日校正不漏到香港');
 const bothDay={[date]:{[oldId]:{temperature:28},[hkId]:{temperature:11}}};
 assert.equal(row(forecast(['九龙'],{date,extra:{regionDays:bothDay}})).temperature,11,'新香港逐日校正优先');
});

test('明确低温、零度和手动覆盖保持优先',()=>{
 for(const [temperature,indoor] of [[0,20],[-5,18],[6,22]]){
  const r=row(forecast([{region:'香港',temperature,indoorTemperature:indoor}]));
  assert.equal(r.temperature,temperature);
  assert.equal(r.indoorTemperature,indoor);
 }
 const explicit=row(forecast([{region:'香港',weather:'雪',temperature:-12,indoorTemperature:19}]));
 assert.deepEqual([explicit.weather,explicit.temperature,explicit.indoorTemperature],['雪',-12,19]);
 const date='2031-03-10',id=weatherRegionId('香港');
 const manual=deriveWeatherEngine({messages:[{mes:'地点：香港。',is_user:false}],storyDate:date,storyTime:'15:00',messageDates:[date],seed:'fixture',options,
  regionManual:{[id]:{location:{region:'香港'},weather:{value:'雪',startDate:date},temperature:{value:-8,startDate:date}}}});
 const r=manual.current.regions[0];
 assert.equal(r.region,'香港');
 assert.equal(r.weather,'雪');
 assert.equal(r.temperature,-8);
});
