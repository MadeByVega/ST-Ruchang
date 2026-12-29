import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildInjection,getPromptView} from '../cycle.js';
import {parseSmartResult} from '../smart.js';

test('event.note 随当天/周年/里程碑/生日提醒各附带一次，保留内部换行，不触发时不发送',()=>{
 const multiline='第一行\n第二行：带 <b>伞</b>\n最后一行不吞';
 const make=(events,storyDate='2031-03-20',ann={},extra={})=>({
  storyDate,
  events,
  settings:{enabled:true,calendarEnabled:true,injectEnabled:true,anniversaries:{enabled:true,mode:'notice',...ann},...extra},
 });
 const day=make([{id:'m1',title:'今天聚会',date:'2031-03-20',type:'anniversary',source:'manual',note:multiline}]);
 assert.equal(buildInjection(day),`今天聚会：纪念日：${multiline}`);
 assert.equal(getPromptView(day,'anniversaries','notice').actual,buildInjection(day));
 assert.equal((buildInjection(day).match(/第一行/g)||[]).length,1,'只附带一次');
 // 旧记录没有 note 时不多出分隔符
 const legacy=make([{id:'old',title:'初遇',date:'2031-03-20',type:'first_meet',source:'manual'}]);
 assert.equal(buildInjection(legacy),'初遇：纪念日');
 // 非提醒日不带内容
 const quiet=make([{id:'m1',title:'今天聚会',date:'2031-03-19',type:'anniversary',source:'manual',note:multiline}]);
 assert.equal(buildInjection(quiet),'');
 // 周年与里程碑沿用原提醒并带内容
 const yearly=make([{id:'y',title:'初遇纪念',date:'2030-03-20',type:'relationship',source:'manual',note:'周年回看\n仍保留'}]);
 assert.equal(buildInjection(yearly),'初遇纪念：满1周年：周年回看\n仍保留');
 const milestone=make([{id:'ms',title:'百天旧约',date:'2031-01-01',type:'anniversary',source:'manual',note:'百日快乐'}],'2031-04-10');
 assert.equal(buildInjection(milestone),'百天旧约：第100天里程碑：百日快乐');
 // 生日只在生日当天（含每年同月日）发，不写年龄/周年；旧 id 前缀保存为 manual 仍受 includeBirthdays 约束
 const bdayEvents=[
  {id:'card-birthday-saved',title:'卡生日',date:'2030-03-20',type:'birthday',source:'manual',note:'卡生日秘密'},
  {id:'persona-birthday-saved',title:'人设生日',date:'2030-03-20',type:'birthday',source:'manual',note:'人设生日秘密'},
  {id:'manual-bday',title:'妈妈生日',date:'2030-03-20',type:'birthday',source:'manual',note:'手加生日内容'},
 ];
 const bday=make(bdayEvents);
 let text=buildInjection(bday);
 assert.equal(text,'妈妈生日：手加生日内容');
 assert.doesNotMatch(text,/卡生日|人设生日|秘密/);
 assert.equal(buildInjection(make(bdayEvents)),text,'默认不开 includeBirthdays');
 const included=make(bdayEvents,'2031-03-20',{includeBirthdays:true});
 text=buildInjection(included);
 assert.match(text,/卡生日：卡生日秘密/);
 assert.match(text,/人设生日：人设生日秘密/);
 assert.match(text,/妈妈生日：手加生日内容/);
 assert.doesNotMatch(text,/：生日：/);
 const notDay=make(bdayEvents,'2031-03-21',{includeBirthdays:true});
 assert.equal(buildInjection(notDay),'');
 // 模式、关闭、暂停与多占位符模板
 assert.equal(buildInjection(make([{id:'m1',title:'今天聚会',date:'2031-03-20',type:'anniversary',note:'内容'}],'2031-03-20',{mode:'player'})),'');
 assert.equal(buildInjection(make([{id:'m1',title:'今天聚会',date:'2031-03-20',type:'anniversary',note:'内容'}],'2031-03-20',{mode:'notice'},{injectEnabled:false})),'');
 assert.equal(buildInjection(make([{id:'m1',title:'今天聚会',date:'2031-03-20',type:'anniversary',note:'内容'}],'2031-03-20',{enabled:false})),'');
 assert.equal(buildInjection(make([{id:'m1',title:'今天聚会',date:'2031-03-20',type:'anniversary',note:'内容'}],'2031-03-20',{},{calendarEnabled:false})),'');
 const tpl=make([{id:'m1',title:'今天聚会',date:'2031-03-20',type:'anniversary',note:'带伞\n穿外套'}],'2031-03-20',{mode:'custom',templates:{custom:'请记住{内容}，再回应{内容}'}});
 text=buildInjection(tpl);
 assert.equal(text,'请记住今天聚会：纪念日：带伞\n穿外套，再回应');
 assert.equal((text.match(/带伞/g)||[]).length,1);
});

test('自定义(other)只在记录原日期按既有告知发该条与 note；不重复周年/里程碑，闰日不回落；改回纪念日恢复',()=>{
 const make=(events,storyDate,ann={},extra={})=>({
  storyDate,
  events,
  settings:{enabled:true,calendarEnabled:true,injectEnabled:true,anniversaries:{enabled:true,mode:'notice',...ann},...extra},
 });
 const other={id:'o1',title:'搬家',date:'2031-03-20',type:'other',source:'manual',note:'打包纸箱\n下午出发'};
 const normal={id:'a1',title:'相遇纪念',date:'2031-03-20',type:'anniversary',source:'manual',note:'普通纪念内容'};
 // 原日期（day1）发送，normal 与 other 同日各自带上自己的内容
 assert.equal(buildInjection(make([other],'2031-03-20')),'搬家：纪念日：打包纸箱\n下午出发');
 assert.equal(buildInjection(make([other,normal],'2031-03-20')),
  '搬家：纪念日：打包纸箱\n下午出发；相遇纪念：纪念日：普通纪念内容');
 // 多占位符模板与关闭/暂停/player 沿用既有规则
 const tpl=make([other],'2031-03-20',{mode:'custom',templates:{custom:'请记住{内容}，再回应{内容}'}});
 assert.equal(buildInjection(tpl),'请记住搬家：纪念日：打包纸箱\n下午出发，再回应');
 assert.equal(buildInjection(make([other],'2031-03-20',{mode:'player'})),'');
 assert.equal(buildInjection(make([other],'2031-03-20',{mode:'notice'},{injectEnabled:false})),'');
 assert.equal(buildInjection(make([other],'2031-03-20',{enabled:false})),'');
 // day100 与下一周年：other 不再发，同日的普通纪念日照旧只剩它自己
 const day100=make([other,normal],'2031-06-27');
 assert.equal(buildInjection(day100),'相遇纪念：第100天里程碑：普通纪念内容');
 assert.doesNotMatch(buildInjection(day100),/搬家|打包纸箱/);
 const nextYear=make([other,normal],'2032-03-20');
 assert.equal(buildInjection(nextYear),'相遇纪念：满1周年：普通纪念内容');
 assert.doesNotMatch(buildInjection(nextYear),/搬家|打包纸箱/);
 // 旧记录缺少 note 也不附加分隔符
 assert.equal(buildInjection(make([{id:'old-o',title:'搬家',date:'2031-03-20',type:'other'}],'2031-03-20')),'搬家：纪念日');
 assert.equal(buildInjection(make([{id:'old-o',title:'搬家',date:'2031-03-20',type:'other'}],'2032-03-20')),'');
 // 闰日自定义不按 2月29日 -> 平年 2月28日 回落
 const leapOther={id:'leap-o',title:'闰日搬家',date:'2024-02-29',type:'other',note:'只在当天'};
 assert.equal(buildInjection(make([leapOther],'2024-02-29')),'闰日搬家：纪念日：只在当天');
 assert.equal(buildInjection(make([leapOther],'2025-02-28')),'');
 assert.equal(buildInjection(make([leapOther],'2028-02-29')),'');
 // 数据类型与 note 原样不改；玩家把类型改成纪念日后按既有周年/里程碑口径恢复
 const original=structuredClone(other);
 buildInjection(make([other],'2031-03-20'));
 buildInjection(make([other],'2031-06-27'));
 assert.deepEqual(other,original,'逻辑不改写记录类型或内容');
 const changed={...other,type:'anniversary'};
 assert.equal(buildInjection(make([changed],'2032-03-20')),'搬家：满1周年：打包纸箱\n下午出发');
 assert.match(buildInjection(make([changed],'2031-06-27')),/搬家：第100天里程碑：打包纸箱\n下午出发/);
});

test('saveEvent 原样保留 note 内部换行与末尾、清空与删除正确；智能返回的 note 字段不会成为手填内容',()=>{
 const parsed=parseSmartResult(JSON.stringify({storyDate:'2031-03-20',events:[{title:'相遇',date:'2031-03-20',type:'first_meet',evidence:'今天第一次见面',note:'模型自带的'}]}));
 assert.equal(parsed.events.length,1);
 assert.equal(Object.hasOwn(parsed.events[0],'note'),false,'智能事件不接收 note');
 assert.equal(Object.keys(parsed.events[0]).includes('evidence'),false,'证据仍不落盘');
});

async function host(t){
 const keys=['SillyTavern','document','location','localStorage','fetch','__eventNoteApi','toastr'];
 const descriptors=new Map(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 t.after(()=>{for(const [k,d] of descriptors)d?Object.defineProperty(globalThis,k,d):delete globalThis[k];});
 const handlers={},shared={},prompts=new Map(),toasts=[];let active;
 globalThis.toastr={info:(text,title)=>toasts.push([text,title])};
 const mk=id=>{
  const c={chatId:id,characterId:0,groupId:null,characters:[{name:'乙',avatar:`${id}.png`,description:'没有生日'}],name1:'甲',name2:'乙',
   chat:[{mes:'2031年3月10日。你好。',is_user:false,send_date:`${id}-0`}],chatMetadata:{},extensionSettings:shared,
   powerUserSettings:{persona_description:''},mainApi:'openai',generateRaw:async()=>{throw new Error('no model');},
   eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_RECEIVED:'received',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},
   eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt:(k,v)=>prompts.set(k,v),extensionPrompts:{}};
  c.extensionSettings.ruchang??={settings:{onboardingDone:true},personas:{}};
  return c;
 };
 active=mk('boot');active.chatId=undefined;active.chat=[];
 globalThis.SillyTavern={getContext:()=>active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 const personaUrl=`data:text/javascript,${encodeURIComponent('export let user_avatar="persona-a.png";export function setAvatar(v){user_avatar=v;}')}`;
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${personaUrl}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__eventNoteApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(match,name,version)=>`'${new URL('../'+name+'?v='+version,import.meta.url).href}'`)+`\n// include ${Math.random()}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__eventNoteApi;
 const go=c=>{active=c;handlers.chat?.();return api.getState();};
 return {api,mk,go,handlers,shared,prompts,toasts};
}

test('真实宿主：note 保存/编辑/清空/删除/切回；remindersEnabled=false 保留且不挡本地新记录提示，升级与开关切换不弹历史',async t=>{
 const h=await host(t);
 const chat=h.mk('note-reminders');
 chat.extensionSettings.ruchang.settings={onboardingDone:true,remindersEnabled:false};
 let state=h.go(chat);
 assert.equal(state.settings.remindersEnabled,false,'旧值不被迁移或改写');
 assert.equal(h.toasts.length,0,'首次载入/升级不弹旧记录');
 const longNote='第一行\n\n第三行 <b>普通文本</b>\n' + '末尾'.repeat(300) + '\n最后一行';
 h.api.saveEvent({id:'manual-note',title:'纪念日',date:'2031-03-10',type:'first_meet',source:'manual',note:longNote});
 let raw=chat.chatMetadata.ruchang;
 let saved=raw.events.find(e=>e.id==='manual-note');
 assert.equal(saved.note,longNote,'原样保存内部换行与尾部，不截断');
 assert.equal(saved.type,'first_meet','旧类型原样保留');
 assert.match(h.api.getState().preview,new RegExp(longNote.split('\n')[0]));
 assert.match(h.prompts.get('ruchang')||'',/最后一行/);
 assert.equal(h.prompts.get('ruchang').includes(longNote),true,'实际提示词逐字带上完整内容');
 // 清空（UI 不带 note 字段再保存）即清掉
 h.api.saveEvent({id:'manual-note',title:'纪念日',date:'2031-03-10',type:'first_meet',source:'manual'});
 raw=chat.chatMetadata.ruchang;
 assert.equal(Object.hasOwn(raw.events.find(e=>e.id==='manual-note'),'note'),false,'清空移除 note');
 assert.doesNotMatch(h.api.getState().preview,/第一行|最后一行/);
 // 再写、切回旧值、删除
 h.api.saveEvent({id:'manual-note',title:'纪念日',date:'2031-03-10',type:'first_meet',source:'manual',note:'切回前'});
 h.api.saveEvent({id:'manual-note',title:'纪念日',date:'2031-03-10',type:'first_meet',source:'manual',note:'切回后\n第二行'});
 assert.equal(chat.chatMetadata.ruchang.events.find(e=>e.id==='manual-note').note,'切回后\n第二行');
 h.api.deleteEvent('manual-note');
 assert.equal(chat.chatMetadata.ruchang.events.some(e=>e.id==='manual-note'),false);
 // 本地新记录提示只看总启用与 calendarEnabled，不再看 remindersEnabled
 chat.chat.push({mes:'2031年3月10日。我们第一次见面。',is_user:false,send_date:'new-1'});
 h.handlers.received(chat.chat.length-1,'normal');
 assert.ok(h.toasts.some(([text])=>text.includes('收好了')),'remindersEnabled:false 仍提示本地新记录');
 assert.equal(chat.extensionSettings.ruchang.settings.remindersEnabled,false);
 const count=h.toasts.length;
 chat.extensionSettings.ruchang.settings.calendarEnabled=false;
 chat.chat.push({mes:'2031年3月11日。我们第一次约会。',is_user:false,send_date:'new-2'});
 h.handlers.received(chat.chat.length-1,'normal');
 assert.equal(h.toasts.length,count,'纪念日关闭时不提示');
 h.api.updateSettings({calendarEnabled:true});
 assert.equal(h.toasts.length,count,'重新开启不补弹历史提醒');
 assert.equal(chat.extensionSettings.ruchang.settings.remindersEnabled,false,'开关切换不改写旧值');
});
