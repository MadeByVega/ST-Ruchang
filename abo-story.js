import { addDays, validDate } from './timeline.js?v=0.1.41-beta.13';
const ROLES=['alpha','omega'];
const NONFACT=/[？?]|回忆|回想|想起|曾经|曾被|曾受|有过|以前|从前|假如|假使|如果|倘若|万一|要是|可能|也许|或许|猜测|听说|听闻|据说|传闻|转告|打算|准备|计划|将来|以后|明天|示例|例如|假设|尚未|还没|没有|并未|未曾|不会|不曾|不是|并非|不再(?:使用|服用|注射)/;
function number(s) {
 if(/^\d{1,3}$/.test(s||''))return +s;
 const n={零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
 if(s==='十')return 10;
 if(s?.includes('十')){const [a,b]=s.split('十');return (n[a]||1)*10+(b?n[b]||0:0);}
 return n[s]??null;
}
const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function cleanRaw(text) {
 return String(text||'').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
  .replace(/<(think|thinking|analysis|draft|character_card|character_description|world_info|lorebook|system|developer|instructions|examples?)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi,'\n')
  .replace(/<(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL)(?:\s[^>]*)?>[\s\S]*?<\/(?:GM变量|GM笔记|GM暗线|GM调度|NEXT|CAL)\s*>/gi,'\n');
}
function clean(text) {
 return cleanRaw(text).replace(/<[^>]*>/g,'\n').split('\n').filter(line=>!/^\s*(?:示例|例子|角色设定|人物设定|世界设定|NEXT|CAL|GM笔记|GM暗线|GM调度)\s*[|｜:：]/i.test(line)).join('\n');
}
// Only self-contained labeled profile fields are read; ambiguous references do
// not become someone else's scent. Character example dialogue is never scanned.
export function detectProfileScent(description,name='',other='') {
 if(typeof description!=='string')return '';
 const text=clean(description),nameRe=name?esc(name):'';
 const values=[];
 for(const line of text.split('\n')) {
  const field=line.trim();if(!field || NONFACT.test(field))continue;
  const direct=field.match(/^信息素(?:的)?(?:气味|味道)?\s*(?:[:：]|是|为)\s*([^。；;，,\n]{1,80})\s*[。.]?$/);
  const named=nameRe && field.match(new RegExp(`^${nameRe}(?:的)?信息素(?:的)?(?:气味|味道)?\\s*(?:[:：]|是|为)\\s*([^。；;，,\\n]{1,80})\\s*[。.]?$`));
  if(direct && ((other && text.includes(other)) || /\{\{(?:user|char)\}\}|(?:^|\n)\s*(?:配角|其他角色|其他人物)\s*[:：]/i.test(text)))continue;
  const found=(named?.[1] || direct?.[1] || '').trim();
  if(found && !/^(?:未知|未设定|无|无味|不明|none|null)$/i.test(found))values.push(found);
 }
 return new Set(values).size===1 ? values[0] : '';
}
function subject(sentence,message,names) {
 const u=String(names.user||'').trim(),c=String(names.character||'').trim();
 if(u && c && (u.includes(c)||c.includes(u)))return null;
 const who=token=>token==='玩家'||token===u ? 'user' : token==='角色'||token===c ? 'character'
  : token==='我' ? (message.is_user?'user':'character') : token==='你' ? (message.is_user?'character':'user') : null;
 const tokens=[u,c,'玩家','角色','我','你'].filter(Boolean).sort((a,b)=>b.length-a.length).map(esc).join('|');
 if(!tokens)return null;
 const indirect=sentence.match(new RegExp(`(?:给|向|为|替|对)\\s*(${tokens})\\s*(?=留下|留了|施加|打上|注射|使用|服用|永久标记|临时标记|标记)`));
 if(indirect)return who(indirect[1]);
 const direct=sentence.match(new RegExp(`(?:永久|临时)?标记(?:了|着)\\s*(${tokens})(?=[，,。！？!?；;\\s]|$)`));
 if(direct)return who(direct[1]);
 // A stated action toward an unresolved person must not be assigned to its actor.
 if(/(?:给|向|为|替|对).{0,16}(?:留下|留了|施加|打上|注射|使用|服用|标记)/.test(sentence)
    || (/(?:永久|临时)标记(?:了|着)/.test(sentence) && !/被.{0,12}标记/.test(sentence)))return null;
 const leading=sentence.match(new RegExp(`^\\s*(${tokens})(?=的|是|为|身份|已|正|被|刚|确|将|还|仍|有|暂|永|服|使|注|打|吃|受|距|标|抑|解|消|清|今|进|处|信|第|发|易|[：:，,\\s])`));
 return leading?who(leading[1]):null;
}
function tableHeader(text) {
 for(const line of clean(text).split('\n')) {
  const cells=line.trim().split('|').slice(1,-1).map(x=>x.trim());
  if(cells.length<2 || cells.length>8)continue;
  const a=cells.findIndex(x=>/^(?:距|距离)?易感期(?:倒计时|剩余|还有|天数)?$/.test(x));
  const o=cells.findIndex(x=>/^(?:距|距离)?发情期(?:倒计时|剩余|还有|天数)?$/.test(x));
  if(a>=0 && o>=0 && a!==o)return {alpha:a,omega:o};
 }
 return null;
}
function section(block,name) {
 return block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)`,'i'))?.[1] || '';
}
function ztlSchema(text) {
 for(const block of String(text||'').matchAll(/<ztl(?:\s[^>]*)?>([\s\S]*?)<\/ztl\s*>/gi)) {
  const content=block[1];if(!['time','health','schedule','music','notes'].every(name=>new RegExp(`<${name}(?:\\s[^>]*)?>`,'i').test(content)))continue;
  const time=section(content,'time').split('\n').map(numericCells).find(Boolean);
  const health=section(content,'health').split('\n').map(numericCells).find(Boolean);
  if(!time || time.length!==3 || !/^日期$/.test(time[0]) || !/^时间$/.test(time[1]) || !health || health.length!==3)continue;
  const alpha=health.findIndex(x=>/^易感期(?:倒计时|剩余|天数)?$/.test(x));
  const omega=health.findIndex(x=>/^发情期(?:倒计时|剩余|天数)?$/.test(x));
  if(alpha>=0 && omega>=0 && alpha!==omega)return {alpha,omega};
 }
 return null;
}
// Book entries provide schema only. Their example values are never story facts.
export function extractAboTableSchema(entries) {
 const schemas=[];
 for(const entry of Array.isArray(entries)?entries:Object.values(entries||{})) {
  if(!entry || entry.enabled===false || entry.disable===true || entry.disabled===true || typeof entry.content!=='string')continue;
  const schema=ztlSchema(entry.content);if(schema)schemas.push(schema);
 }
 return schemas.length && schemas.every(item=>item.alpha===schemas[0].alpha && item.omega===schemas[0].omega) ? schemas[0] : null;
}
function ztlRead(raw,schema,roles,out,date,today,protectedIds=new Set()) {
 if(!schema)return;
 for(const block of cleanRaw(raw).matchAll(/<ztl(?:\s[^>]*)?>([\s\S]*?)<\/ztl\s*>/gi)) {
  const prefix=cleanRaw(raw).slice(Math.max(0,block.index-32),block.index);
  if(/(?:示例|例如|假设)[^。！？!?\n]*$/.test(prefix))continue;
  const content=block[1];if(!['time','health','schedule','music','notes'].every(name=>new RegExp(`<${name}(?:\\s[^>]*)?>`,'i').test(content)))continue;
  const time=section(content,'time').split('\n').map(numericCells).find(Boolean),health=section(content,'health').split('\n').map(numericCells).find(Boolean);
  const schedule=section(content,'schedule').split('\n').map(numericCells).find(Boolean),music=section(content,'music').split('\n').map(numericCells).find(Boolean),notes=section(content,'notes').split('\n').map(numericCells).find(Boolean);
  if(!time || time.length!==3 || !health || health.length!==3 || schedule?.length!==4 || music?.length!==3 || notes?.length!==2
    || !/^\d{1,4}[-/]\d{1,2}[-/]\d{1,2}$/.test(time[0]) || !/^\d{1,2}:\d{2}$/.test(time[1]))continue;
  const [y,m,d]=time[0].split(/[-/]/),tableDate=`${y.padStart(4,'0')}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
  if(!validDate(tableDate) || (validDate(date) && date!==tableDate) || (validDate(today) && tableDate>today))continue;
  for(const role of ROLES) {const n=number(health[schema[role]]),id=uniqueOwner(role,roles);if(n!==null && !protectedIds.has(id))setCountdown(out,id,role,n,validDate(date)?date:tableDate);}
 }
}
function numericCells(line) {
 const trimmed=line.trim();if(!/^\|.*\|$/.test(trimmed))return null;
 return trimmed.slice(1,-1).split('|').map(x=>x.trim());
}
function uniqueOwner(role,roles) {
 const ids=['user','character'].filter(id=>roles[id]===role);
 return ids.length===1?ids[0]:null;
}
function setCountdown(out,id,role,n,date) {
 if(!id || !validDate(date) || !Number.isInteger(n) || n<0 || n>999)return;
 const prior=out[id].countdown;
 const gap=prior?.date ? (Date.parse(`${date}T00:00:00Z`)-Date.parse(`${prior.date}T00:00:00Z`))/86400000 : null;
 const age=prior?.anchor ? (Date.parse(`${date}T00:00:00Z`)-Date.parse(`${prior.anchor}T00:00:00Z`))/86400000 : null;
 // Keep consecutive zero observations within the supported maximum stage length.
 const anchor=n===0 && prior?.role===role && prior.n===0 && gap!==null && gap>=0 && age!==null && age>=0 && age<365 ? prior.anchor : addDays(date,n);
 if(validDate(anchor)) {
  out[id].countdown={role,n,anchor,date};
  const day=n===0 ? Math.floor((Date.parse(`${date}T00:00:00Z`)-Date.parse(`${anchor}T00:00:00Z`))/86400000)+1 : null;
  out[id].storyPhase=n===0 ? {date,state:'active',day,anchor} : {date,state:'countdown',daysUntil:n,anchor};
 }
}
function tableRead(text,cardHeader,roles,out,date,protectedIds=new Set()) {
 const lines=clean(text).split('\n'),inline=tableHeader(text),header=inline||cardHeader;
 if(!header || NONFACT.test(text))return;
 const rows=lines.map(numericCells);
 const apply=(cells,day=date)=>{for(const role of ROLES){const v=number(cells?.[header[role]]),id=uniqueOwner(role,roles);if(v!==null && !protectedIds.has(id))setCountdown(out,id,role,v,day);}};
 for(let i=0;i<rows.length;i++) {
  const h=rows[i];if(!h)continue;
  if(/易感/.test(h.join('|')) && /发情/.test(h.join('|')) && rows[i+1]) {apply(rows[i+1]);continue;}
  // A supplied card header is usable only for the exact five-row live layout.
  const run=rows.slice(i,i+5);
  if(cardHeader && run.length===5 && run.every(Boolean) && [4,4,3,3,2].every((n,j)=>run[j].length===n)
     && /^\d{1,4}[-/]\d{1,2}[-/]\d{1,2}$/.test(run[0][0]) && /^\d{1,2}:\d{2}$/.test(run[0][1])) {
     const [y,m,d]=run[0][0].split(/[-/]/),tableDate=`${y.padStart(4,'0')}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
     if(validDate(tableDate) && (!validDate(date) || date===tableDate))apply(run[2],tableDate);
     i+=4;
  }
 }
}
export function detectAboStory({messages=[],dates=[],names={},roles={},manualRoles={},card='',bookSchema=null,today=null}) {
 const out={user:{mark:null,suppressant:null,countdown:null,role:null,scent:'',storyPhase:null},character:{mark:null,suppressant:null,countdown:null,role:null,scent:'',storyPhase:null}};
 const effectiveRoles={...roles};
 const header=tableHeader(card);
 for(let i=0;i<messages.length;i++) {
  const msg=messages[i];if(!msg || msg.is_system || msg.extra?.bbs_omit || typeof msg.mes!=='string')continue;
  const text=clean(msg.mes).replace(/\{\{user\}\}/gi,names.user||'玩家').replace(/\{\{char\}\}/gi,names.character||'角色');
  const date=dates[i];if(validDate(today) && validDate(date) && date>today)continue;
  const explicitPhase=new Set();
  for(const whole of text.match(/[^。！？!?；;\n]+[。！？!?；;]?/g)||[]) {
   if(!whole.trim() || NONFACT.test(whole))continue;
   for(const sentence of whole.split(/[，,]/)) {
    const id=subject(sentence,msg,names),record=id?out[id]:null;
    if(record) {
     const role=sentence.match(/(?:身份(?:是|为|[:：])?|(?:是|属于|为|[:：]))\s*(alpha|omega|beta)\b/i);
     if(role) {
      const value=role[1].toLowerCase();record.role=value;
      if(effectiveRoles[id] && !manualRoles[id]) {if(effectiveRoles[id]!==value){record.countdown=null;record.storyPhase=null;}effectiveRoles[id]=value;}
     }
     const scent=sentence.match(/信息素(?:的)?(?:气味|味道)?\s*(?:[:：]|是|为)\s*([^。；;，,！？!?\n]{1,80})/);
     if(scent)record.scent=scent[1].trim();
     if(/(?:解除|消除|洗去|清除)(?:了)?(?:临时|永久)?标记|(?:临时|永久)标记(?:已经|已|完全)?(?:消退|消失|解除)/.test(sentence)) {
      if(record.mark!=='permanent' || /永久/.test(sentence))record.mark='none';
     } else if(/(?:被|已有|拥有|有|形成|完成|留下|是|的).{0,8}永久标记|永久标记(?:已|已经)?(?:形成|完成|存在)|永久标记了/.test(sentence))record.mark='permanent';
     else if(record.mark!=='permanent' && /(?:被|已有|拥有|有|形成|完成|留下|是|的).{0,8}临时标记|临时标记(?:已|已经)?(?:形成|完成|存在)|临时标记了/.test(sentence))record.mark='temporary';
     if(/抑制剂(?:的)?(?:药效|效果)?(?:已经|已|完全)?(?:消退|失效|结束|到期)/.test(sentence))record.suppressant=null;
     else if(/(?:服用|使用|注射|打了|吃了).{0,12}抑制剂/.test(sentence) && validDate(date)) {
      const other=id==='user'?names.character:names.user;
      const durationText=other && whole.includes(other) ? sentence : whole;
      const duration=durationText.match(/(?:持续|有效|维持)(?:了|为)?\s*(\d{1,3}|[一二两三四五六七八九十])\s*天/);
      const days=duration?number(duration[1]):1;if(Number.isSafeInteger(days)&&days>0)record.suppressant={date,days};
     }
    }
    const countdown=sentence.match(/距(?:离)?\s*(易感|发情)期(?:还)?(?:有|剩余)\s*(\d{1,3}|[零一二两三四五六七八九十])\s*天/);
    if(countdown) {
     const role=countdown[1]==='易感'?'alpha':'omega',target=id || uniqueOwner(role,effectiveRoles);
     if(target && effectiveRoles[target]===role) {setCountdown(out,target,role,number(countdown[2]),date);explicitPhase.add(target);}
    }
    const phase=sentence.match(/(易感|发情)期/);
    if(phase && !countdown && validDate(date)) {
     const role=phase[1]==='易感'?'alpha':'omega',target=id || uniqueOwner(role,effectiveRoles);
     const observedOther=/(?:看见|看到|发现|陪着|等待)/.test(sentence) && names.user && names.character && sentence.includes(names.user) && sentence.includes(names.character);
     if(target && effectiveRoles[target]===role && !observedOther) {
      const elapsed=/(?:结束|过去|过了)(?:了)?\s*(?:\d+|[一二两三四五六七八九十]+)\s*(?:天|日)/.test(sentence);
      const ended=!elapsed && /(?:刚刚|刚|今天|今日|已经|已)(?:经)?(?:结束|过去|过了)|(?:易感|发情)期(?:结束了|过去了)/.test(sentence);
      if(ended) {
       const anchor=out[target].countdown?.role===role ? out[target].countdown.anchor : null;
       out[target].storyPhase={date,state:'ended',...(validDate(anchor)?{anchor}:{})};out[target].countdown=null;explicitPhase.add(target);
      } else if(!elapsed && !/结束后/.test(sentence) && /(?:今天|今日|刚刚|刚|已经|已|正在)?进入|正在|处于|第(?:\d{1,3}|[一二两三四五六七八九十]{1,3})天/.test(sentence)) {
       const m=sentence.match(/第(\d{1,3}|[一二两三四五六七八九十]{1,3})天/),day=m?number(m[1]):null;
       if(day!==null && Number.isInteger(day) && day>0 && day<=365) {const anchor=addDays(date,1-day);out[target].storyPhase={date,state:'active',day,anchor};out[target].countdown={role,n:0,anchor,date};explicitPhase.add(target);}
       else if(!m) {if(/进入/.test(sentence))out[target].countdown=null;setCountdown(out,target,role,0,date);explicitPhase.add(target);}
      }
     }
    }
   }
  }
  if(!msg.is_user)ztlRead(msg.mes,bookSchema,effectiveRoles,out,date,today,explicitPhase);
  tableRead(text,header,effectiveRoles,out,date,explicitPhase);
 }
 return Object.fromEntries(Object.entries(out).map(([id,v])=>[id,{role:v.role,scent:v.scent,mark:v.mark,suppressant:v.suppressant,storyPhase:v.storyPhase,inferredAnchorDate:v.countdown?.anchor||null}]));
}
