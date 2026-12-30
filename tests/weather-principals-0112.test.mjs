import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveWeatherEngine,getWeatherPromptView,principalWeatherNames} from '../weather-context.js';
import {messagesHash} from '../timeline.js';
import {recognize} from '../smart.js';
import { withDirectMock } from './helpers/direct-mock.mjs';

const names={user:'小满',character:'丁紫棠'},date='2026-01-10';

test('单人卡仅保留玩家和当前卡，配角及保安不会污染人物和天气',()=>{
 const messages=[{mes:'2026-01-09。小满在上海。丁紫棠在首尔。晴天。林乔在东京。下雨了。保安在伦敦。暴雨。'}, {mes:'次日。丁紫棠在首尔。晴天。'}];
 const smart=[{index:messages.length,prefix:messagesHash(messages),weatherPeople:[{name:'林乔',region:'首尔',weather:'暴雨'},{name:'保安',region:'上海',weather:'暴雨'}]}];
 const manual={'person:林乔':{location:{region:'东京',place:'公寓',room:''}}},days={'2026-01-09':{'person:林乔':{weather:'暴雨'}}};
 const before=JSON.stringify({manual,days});
 const e=deriveWeatherEngine({messages,storyDate:date,names,card:'人物介绍：林乔、王晴\n配角：林乔\n林乔在东京。',smart,manual,days,seed:'chat'});
 assert.equal(e.current.people.length,2);assert.equal(e.current.people.some(p=>p.id.startsWith('person:')),false);assert.equal(e.current.people.find(p=>p.id==='character').region,'首尔');assert.equal(e.current.people.find(p=>p.id==='character').weather,'晴天');
 assert.equal(e.forDate('2026-01-09').people.some(p=>p.id.startsWith('person:')),false);assert.equal(e.forDate('2026-01-09').people.find(p=>p.id==='character').weather,'晴天');
 assert.equal(JSON.stringify({manual,days}),before);const prompt=getWeatherPromptView({weather:e.current,settings:{weatherMode:'notice'}},'notice').actual;assert.equal(prompt.includes('林乔'),false);assert.equal(prompt.includes('伦敦'),false);
});

test('没有身份标签的名字和并列卡名不猜成主角',()=>{
 const messages=[{mes:'2026-01-10。林乔在东京。王晴在北京。'}];
 for(const card of ['人物介绍：林乔、王晴\n林乔在东京。王晴在北京。','林乔在东京。王晴在北京。']){
  const e=deriveWeatherEngine({messages,storyDate:date,names:{user:'小满',character:'林乔和王晴'},card,seed:'chat'});
  assert.equal(e.current.people.some(p=>p.id.startsWith('person:')),false);assert.equal(e.current.people.find(p=>p.id==='character').hasFacts,false);
  assert.equal(principalWeatherNames({user:'小满',character:'林乔和王晴'},card).includes('林乔和王晴'),false);
 }
});

test('明确主角清单支持多人异地、同处及短名，配角不回流',()=>{
 const card='主要人物：林乔、霖\n林乔在东京的公寓。霖在北京的办公室。\n配角：王晴\n王晴在伦敦。';
 const n={user:'小满',character:'群像合集'},messages=[{mes:'2026-01-09。林乔在东京。霖在北京。王晴在伦敦。下雨了。'},{mes:'2026-01-10。林乔和霖在上海。'}];
 const smart=[{index:messages.length,prefix:messagesHash(messages),weatherPeople:[{name:'王晴',region:'上海',weather:'暴雨'},{name:'角色',region:'伦敦',weather:'暴雨'},{name:'霖',region:'上海',weather:'晴天'}]}];
 const e=deriveWeatherEngine({messages,storyDate:date,names:n,card,smart,seed:'chat'}),p=e.current.people;
 assert.equal(p.find(x=>x.id==='character').hasFacts,false);assert.equal(p.find(x=>x.id==='person:林乔')?.region,'上海');assert.equal(p.find(x=>x.id==='person:霖')?.region,'上海');
 assert.equal(p.some(x=>x.name==='王晴'),false);assert.equal(p.find(x=>x.id==='person:霖')?.weather,'晴天');
 assert.equal(e.forDate('2026-01-09').people.find(x=>x.id==='person:林乔')?.region,'东京');assert.equal(e.forDate('2026-01-09').people.find(x=>x.id==='person:霖')?.region,'北京');
 const allowed=principalWeatherNames(n,card);assert.equal(allowed.includes('林乔'),true);assert.equal(allowed.includes('霖'),true);assert.equal(allowed.includes('王晴'),false);assert.equal(allowed.includes('群像合集'),false);
});

test('明确男主和女主标签可识别主角，单人卡名字仍是主体',()=>{
 const card='男主一：林乔\n男主二：王晴\n女主：阿宁\n配角：陈明';
 const allowed=principalWeatherNames({user:'小满',character:'丁紫棠'},card);
 assert.equal(allowed.includes('丁紫棠'),true);assert.equal(allowed.includes('林乔'),true);assert.equal(allowed.includes('王晴'),true);assert.equal(allowed.includes('阿宁'),true);assert.equal(allowed.includes('陈明'),false);
});


test('主要人物标题下明确短名可识别，配角区块不参与',()=>{
 const card='【主要人物】\n- 霖：当前住在首尔\n- 林乔：在东京\n【配角】\n王晴：在伦敦';
 const scope=principalWeatherNames({user:'小满',character:'群像合集'},card);
 assert.equal(scope.includes('霖'),true);assert.equal(scope.includes('林乔'),true);assert.equal(scope.includes('王晴'),false);
});


test('主角名单只收姓名，职业性格和资料标题不成为人物或智能范围',async()=>{
 const card='主角名单：林乔、王晴\n男主：林乔，医生，性格冷淡\n【主要人物】\n年龄：25\n性格：冷淡\n职业：医生\n姓名：霖\n她看见陈明在东京\n【配角】\n陈明：秘书';
 const allowed=principalWeatherNames({user:'小满',character:'群像合集'},card);
 for(const name of ['林乔','王晴','霖'])assert.equal(allowed.includes(name),true);
 for(const name of ['医生','性格冷淡','年龄','性格','职业','她看见陈明','陈明'])assert.equal(allowed.includes(name),false);
 let prompt='';const ctx={generateRaw:async req=>{prompt=req.prompt;return JSON.stringify({storyDate:null,events:[],weatherPeople:[{name:'林乔',region:'首尔'},{name:'医生',region:'东京'}]});}};
 const result=await recognize(withDirectMock(ctx),{enabled:true,smartEnabled:true},[{mes:'普通聊天'}],null,null,null,{names:allowed,allowCharacterAlias:false});
 assert.equal(prompt.includes('weatherRegions'),true);assert.equal(prompt.includes('林乔'),false);
 assert.equal(prompt.includes('医生'),false);assert.equal(prompt.includes('性格冷淡'),false);
 assert.equal(result.weatherPeople.some(p=>p.name==='林乔'),true);assert.equal(result.weatherPeople.some(p=>p.name==='医生'),false);
});


test('单个主角标签内的顿号保留并列姓名，逗号后描述不进入名单',()=>{
 const allowed=principalWeatherNames({user:'小满',character:'群像合集'},'男主：林乔、王晴，医生，性格冷淡');
 assert.equal(allowed.includes('林乔'),true);assert.equal(allowed.includes('王晴'),true);assert.equal(allowed.includes('医生'),false);assert.equal(allowed.includes('性格冷淡'),false);
});
