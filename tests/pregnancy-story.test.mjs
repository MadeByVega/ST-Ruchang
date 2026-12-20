import test from 'node:test';
import assert from 'node:assert/strict';
import {detectStoryPregnancy,hasSuspectedStoryPregnancy} from '../pregnancy-story.js';
import {resetPregnancy,tryManualPregnancy} from '../pregnancy.js';
import {getCycleInfo,buildInjection} from '../cycle.js';

const names={user:'小满',character:'阿舟'}, date='2026-01-10';
const chat=text=>[{mes:text,is_user:false,send_date:'one'}];
const detect=(messages,dates=[])=>detectStoryPregnancy(messages,dates,'a','p',names);
const cycle=story=>({enabled:true,mode:'notice',seed:'s',pregnancy:{enabled:true,story}});

test('明确玩家孕情识别周天、原月数和未知孕龄',()=>{
 for(const text of ['你已怀孕四个月。','你怀孕了四个月。','你已有四个月身孕。','你有孕四月。','你怀孕已经满四个月。']) {
  const found=detect(chat(text),[date]);assert.equal(found?.ageKind,'approximate',text);assert.equal(found.months,4,text);
 }
 const exact=detect(chat('你孕8周3天。'),[date]);assert.equal(exact.ageKind,'exact');assert.equal(exact.days,59);
 const unknown=detect(chat('你怀着身孕。'));assert.equal(unknown.ageKind,'unknown');assert.equal(unknown.date,null);
 const context=detect(chat('你坐在椅子上，怀有身孕的腰腹略感不适。\n怀孕已经满四个月，需要多休息。'),[date]);
 assert.equal(context.ageKind,'approximate');assert.equal(context.months,4);
 assert.equal(detect(chat('他走过去，看见你怀孕四个月。'),[date])?.months,4);
 assert.equal(detect(chat('你怀有身孕，腰腹有些酸。怀孕已经满四个月，需要歇息，他向你走过去。'),[date])?.months,4);
 const otherAge=detect(chat('你怀着身孕。怀孕四个月的是阿青。'),[date]);assert.equal(otherAge.ageKind,'unknown');
});

test('正文半月保留约数并按经过天数逐半月推进，不生成精确孕周或预产期',()=>{
 for(const text of ['你已经怀孕四个半月。','你怀孕4个半月。','你怀孕四个月半。','你怀孕4.5个月。','你已有四个半月身孕。']) {
  const story=detect(chat(text),[date]);assert.equal(story?.ageKind,'approximate',text);assert.equal(story.months,4.5,text);
  const c=cycle(story),start=getCycleInfo(c,date).pregnancy;
  assert.equal(start.displayMonths,4.5);assert.equal(start.weeks,null);assert.equal(start.days,null);assert.equal(start.dueDate,null);
  assert.match(buildInjection({settings:{},cycle:c,storyDate:date}),/孕期：约4个半月/);
  assert.equal(getCycleInfo(c,'2026-01-25').pregnancy.displayMonths,4.5);
  assert.equal(getCycleInfo(c,'2026-01-26').pregnancy.displayMonths,5);
  assert.equal(getCycleInfo(c,'2026-02-10').pregnancy.displayMonths,5.5);
 }
 assert.equal(detect(chat('你姐姐已有四个半月身孕。'),[date]),null);
 assert.equal(detect([{mes:'我怀孕4.5个月，你要当爸爸了。',is_user:false}],[date]),null);
});

test('疑问、他人、隐含腹部和隐藏草稿不会认成玩家怀孕',()=>{
 for(const text of ['你怀孕了？','你坐下。阿青怀孕了。','你听说阿青怀孕了。','你看见阿青怀孕了。','你姐姐已有四个月身孕。','你的朋友孕8周3天。','你看着她，她孕8周3天。','你抱着肚子坐下。','你没有怀孕。','你以前怀孕了。','过去你怀孕了。','如果你怀孕了怎么办。','你若有了身孕，记得告诉我。','万一你怀孕了再说。','倘使你怀孕了再说。','假使你怀孕了再说。','你怀孕了。复查证实你没有怀孕。','你怀孕四个月。后来你生下了宝宝。','<character_description>你怀孕了。</character_description>你坐下。','<think>你怀孕四个月。</think>你坐下。','<!-- 你怀孕了。 -->你坐下。','<GM暗线>你怀孕了。</GM暗线>你坐下。'])
  assert.equal(detect(chat(text)),null,text);
});

test('根据发言者区分我和你，不能把说话人的孕情投给对方',()=>{
 for(const [is_user,text] of [[false,'我怀孕了，你要当爸爸了。'],[true,'你怀孕了，我要当爸爸了。'],[false,'我告诉你，我怀孕了。']])
  assert.equal(detect([{mes:text,is_user}],[date]),null,text);
 for(const [is_user,text] of [[false,'你怀孕了，我要当爸爸了。'],[true,'我怀孕了，你要当爸爸了。']])
  assert.ok(detect([{mes:text,is_user}],[date]),text);
});

test('按证据日推进，较早无日期时使用首个后续日期，不随重复提及重置',()=>{
 const messages=[{mes:'你孕8周3天。',is_user:false,send_date:'one'},{mes:'2026-01-10。',is_user:true,send_date:'two'},{mes:'你怀孕8周3天。',is_user:false,send_date:'three'}];
 const found=detect(messages,[null,date,'2026-01-12']);assert.equal(found.date,date);assert.equal(found.index,0);
 const info=getCycleInfo(cycle(found),'2026-01-12');assert.equal(info.pregnancy.weeks,8);assert.equal(info.pregnancy.days,5);assert.equal(info.pregnancy.elapsedDays,2);
 const approximate=detect(chat('你怀孕满四个月。'),[date]);const later=getCycleInfo(cycle(approximate),'2026-01-17');
 assert.equal(later.pregnancy.ageKind,'approximate');assert.equal(later.pregnancy.months,4);assert.equal(later.pregnancy.weeks,null);assert.equal(later.pregnancy.dueDate,null);assert.equal(later.pregnancy.elapsedDays,7);
 assert.match(buildInjection({settings:{},cycle:cycle(approximate),storyDate:'2026-01-17'}),/约4个月/);
 const crossed=getCycleInfo(cycle(approximate),'2026-03-12').pregnancy;assert.equal(crossed.months,4);assert.equal(crossed.displayMonths,6);assert.equal(crossed.dueDate,null);
 assert.equal(getCycleInfo(cycle({ageKind:'exact',days:122,date}),date).pregnancy.displayMonths,4);
 const revised=detect([{mes:'你怀孕四个月。',is_user:false},{mes:'你怀孕四个月。',is_user:false},{mes:'你怀孕五个月。',is_user:false}],['2026-01-01','2026-01-10','2026-02-01']);
 assert.equal(revised.months,5);assert.equal(revised.date,'2026-02-01');
 const precise=detect([{mes:'你怀孕四个月。',is_user:false},{mes:'你孕18周3天。',is_user:false}],['2026-01-01','2026-02-01']);
 assert.equal(precise.ageKind,'exact');assert.equal(precise.days,129);assert.equal(precise.date,'2026-02-01');
});

test('只有玩家明确已完成孕期结局才移除剧情识别',()=>{
 for(const sentence of ['等你生下孩子再说。','你还没生下宝宝。','你早已生气。','你去看望刚生下孩子的朋友。']) {
  assert.ok(detect(chat(`你怀孕四个月。${sentence}`),[date]),sentence);
 }
 for(const sentence of ['你已经生下了宝宝。','你刚生下了孩子。','你流产了。'])assert.equal(detect(chat(`你怀孕四个月。${sentence}`),[date]),null,sentence);
});

test('没有剧情日或孕龄也仍是孕期，不试算受孕、不显示经期',()=>{
 const story=detect(chat('你怀着身孕。'));const c=cycle(story),info=getCycleInfo(c,null);
 assert.equal(info.pregnancy.ageKind,'unknown');assert.equal(info.pregnancy.weeks,null);assert.equal(info.pregnancy.dueDate,null);assert.equal(info.phase,null);
 assert.match(buildInjection({settings:{},cycle:c,storyDate:null}),/已怀孕/);
 const custom={...c,mode:'custom',customInstruction:'依照剧情回应'};
 assert.match(buildInjection({settings:{},cycle:custom,storyDate:null}),/已怀孕/);assert.doesNotMatch(buildInjection({settings:{},cycle:custom,storyDate:null}),/孕周未知/);
 assert.equal(tryManualPregnancy({},chat('你怀着身孕。'),'a','p',c,{enabled:true,cycleEnabled:true},date).reason,'already-conceived');
});

test('明确撤销后的旧楼即使改写仍不复活，后续新楼可重新出现',()=>{
 const data={},messages=chat('你怀孕四个月。');resetPregnancy(data,messages,'a','p');
 messages[0].mes='你已经怀孕四个月。';
 const read=()=>detectStoryPregnancy(messages,[date,date],'a','p',names,data.pregnancyStoryBlocked,data.pregnancyBlocked);
 assert.equal(read(),null);messages.push({mes:'你怀孕8周3天。',is_user:false,send_date:'new'});assert.equal(read()?.ageKind,'exact');
});

test('疑似线索只短暂压住分享：强线索或两条具体线索，否定和过期恢复',()=>{
 const msg=text=>({mes:text,is_user:false});
 const both='你穿着宽松衣服，隐约隆起的肚子被遮住，他瞥向你尚不明显的腰腹。';
 assert.equal(hasSuspectedStoryPregnancy([msg(both)],names),true);
 assert.equal(hasSuspectedStoryPregnancy([msg('你可能怀孕了。')],names),true);
 assert.equal(hasSuspectedStoryPregnancy([msg('你听说林乔可能怀孕了。')],names),false);
 assert.equal(hasSuspectedStoryPregnancy([msg('你抱着肚子。')],names),false);
 assert.equal(hasSuspectedStoryPregnancy([msg('你看着阿青隆起的肚子，阿青的腰腹还不算明显。')],names),false);
 assert.equal(hasSuspectedStoryPregnancy([msg(both),msg('你没有怀孕。')],names),false);
 assert.equal(hasSuspectedStoryPregnancy([msg(both),...Array.from({length:4},()=>msg('普通聊天。'))],names),false);
});
