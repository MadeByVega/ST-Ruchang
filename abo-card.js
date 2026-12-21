const ROLES=['alpha','omega','beta'];
const ESC=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function num(value) {
 if(/^\d+$/.test(value||''))return +value;
 const digits={零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
 if(value==='十')return 10;
 if(value?.includes('百')) {const [a,b]=value.split('百');return (digits[a]||1)*100+(b?num(b)||0:0);}
 if(value?.includes('十')) {const [a,b]=value.split('十');return (digits[a]||1)*10+(b?digits[b]||0:0);}
 return digits[value]??null;
}
function clean(text) {
 return String(text||'').replace(/<!--[\s\S]*?-->|```[\s\S]*?```|~~~[\s\S]*?~~~/g,'\n')
  .replace(/<(?:examples?|example_dialogue|mes_example|think|analysis|draft)(?:\s[^>]*)?>[\s\S]*?<\/(?:examples?|example_dialogue|mes_example|think|analysis|draft)\s*>/gi,'\n')
  .replace(/<[^>]*>/g,'\n');
}
function periodRule(line) {
 const count='(\\d{1,4}|[一二两三四五六七八九十百]{1,4})';
 let length=null;
 if(/(?:每隔|每|约)\s*半年(?:一次|一回)?/.test(line))length=180;
 else {
  const m=line.match(new RegExp(`(?:每隔|约每|每)\\s*${count}\\s*(?:个)?(天|日|月|年)`));
  if(m){const n=num(m[1]);if(n)length=n*({天:1,日:1,月:30,年:365})[m[2]];}
  else if(/(?:约)?每月(?:一次)?/.test(line) || /(?:约)?一个月一次/.test(line))length=30;
 }
 const duration=line.match(new RegExp(`(?:持续(?:时间)?|时间|为期)\\s*(?:约|大约)?\\s*${count}(?:\\s*(?:-|~|～|至|到)\\s*${count})?\\s*(?:天|日)`));
 const out={};if(Number.isSafeInteger(length)&&length>=1&&length<=3650)out.length=length;
 if(duration) {const first=num(duration[1]),last=duration[2]?num(duration[2]):null;
  if(Number.isInteger(first)&&first>=1&&first<=365) {
   if(last!==null && Number.isInteger(last)&&last>=first&&last<=365){out.minDays=first;out.maxDays=last;}
   else if(last===null)out.days=first;
  }
 }
 return out;
}
function ownerOf(line,source,names) {
 const u=String(names.user||'').trim(),c=String(names.character||'').trim();
 const hasUser=/\{\{user\}\}/i.test(line)||(u&&line.includes(u));
 const hasChar=/\{\{char\}\}/i.test(line)||(c&&line.includes(c));
 if(hasUser&&hasChar)return null;
 if(hasUser)return 'user';if(hasChar)return 'character';
 return source==='user'||source==='character'?source:null;
}
function add(map,key,value) {if(value===null || value===undefined || value==='')return;(map[key]??=new Set()).add(value);}
function only(set) {return set?.size===1 ? [...set][0] : null;}
/** Card descriptions and enabled embedded-book text supply rules, never story facts. */
export function parseAboCard({userDescription='',characterDescription='',bookEntries=[],names={}}={}) {
 const result={user:{role:{},scent:{},rules:{alpha:{},omega:{}}},character:{role:{},scent:{},rules:{alpha:{},omega:{}}}};
 const sources=[['user',userDescription],['character',characterDescription]];
 const entries=Array.isArray(bookEntries)?bookEntries:Object.values(bookEntries||{});
 for(const item of entries)if(item && item.enabled!==false && item.disable!==true && item.disabled!==true && typeof item.content==='string')sources.push(['book',item.content]);
 const general={alpha:{},omega:{}};
 for(const [source,body] of sources) {
  let background=false;
  for(const raw of clean(body).split(/\r?\n/)) {
   let line=raw.replace(/^\s*[-*•]\s*/,'').trim();if(!line || /^\|/.test(line) || /示例|例如|举例|假设|示范/.test(line))continue;
   if(/^[#【\s]*(?:配角|路人|次要人物|背景人物|其他人物)(?:】|[:：\s]|$)/.test(line)){background=true;continue;}
   const mainHeading=line.match(/^[#【\s]*(?:通用规则|通用设定|世界设定|主要人物|主角)(?:】|[:：])\s*(.*)$/);
   if(mainHeading){background=false;if(!mainHeading[1])continue;line=mainHeading[1];}
   if(background)continue;
   const owner=ownerOf(line,source,names);
   const present=[...line.matchAll(/易感期|发情期/g)].map(m=>m[0]);
   const kinds=[...new Set(present.map(x=>x==='易感期'?'alpha':'omega'))];
   const generic=source==='book' && !owner && !background && /^(?:易感期|发情期)\s*[:：]/.test(line);
   if(generic && kinds.length===1)for(const [field,value] of Object.entries(periodRule(line)))add(general[kinds[0]],field,value);
   if(!owner)continue;
   const ownName=names[owner],otherName=names[owner==='user'?'character':'user'];
   if(source!=='book' && otherName && line.includes(otherName) && !(ownName&&line.includes(ownName)))continue;
   const ownPlaceholder=owner==='user'?/\{\{user\}\}/i:/\{\{char\}\}/i;
   const otherPlaceholder=owner==='user'?/\{\{char\}\}/i:/\{\{user\}\}/i;
   if(source!=='book' && !(ownName&&line.includes(ownName)) && !ownPlaceholder.test(line)
       && ((otherName && body.includes(otherName)) || otherPlaceholder.test(body) || /(?:^|\n)\s*(?:配角|其他人物|其他角色)\s*[:：]/.test(body)))continue;
   const roleSubjects=[ownName,owner==='user'?'{{user}}':'{{char}}',owner==='user'?'玩家':'角色',...(source===owner?['我','本人']:[])].filter(Boolean).map(ESC).join('|');
   const roleMatch=line.match(/(?:ABO(?:身份|类型)?|第二性别|性别|身份)\s*[:：是为]\s*(alpha|omega|beta)\b/i)
    || (roleSubjects && line.match(new RegExp(`^(?:${roleSubjects})\\s*(?:是|属于|为|[:：])\\s*(?:一个|一位)?\\s*(alpha|omega|beta)\\b`,'i')))
    || line.match(/^(alpha|omega|beta)(?=$|[，,。\s])/i);
   if(roleMatch && !/不是|并非|不属于|可能|假如|如果/.test(line))add(result[owner].role,'value',roleMatch[1].toLowerCase());
   const scent=line.match(/信息素(?:的)?(?:气味|味道)?\s*(?:[:：]|是|为)\s*([^。；;，,\n]{1,80})/);
   if(scent && !/不是|并非|可能|假如|如果/.test(line))add(result[owner].scent,'value',scent[1].trim());
   if(kinds.length!==1)continue;
   for(const [field,value] of Object.entries(periodRule(line)))add(result[owner].rules[kinds[0]],field,value);
  }
 }
 return Object.fromEntries(Object.entries(result).map(([id,entry])=>{
  const autoRules={};for(const role of ['alpha','omega']) {
   const specific=entry.rules[role],common=general[role],fields={};
   const specificDuration=['days','minDays','maxDays'].some(key=>!!specific[key]);
   for(const key of new Set([...Object.keys(specific),...Object.keys(common)])) {
    if(specificDuration && ['days','minDays','maxDays'].includes(key) && !specific[key])continue;
    const chosen=specific[key] ? only(specific[key]) : only(common[key]);if(chosen!==null)fields[key]=chosen;
   }
   if(Object.keys(fields).length)autoRules[role]=fields;
  }
  return [id,{role:only(entry.role.value),scent:only(entry.scent.value)||'',autoRules}];
 }));
}
