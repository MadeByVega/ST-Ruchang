import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const PERSONA="data:text/javascript,export%20let%20user_avatar%3D%22persona-a.png%22%3Bexport%20function%20setAvatar(v)%7Buser_avatar%3Dv%7D";

async function host(tag) {
 const handlers={},shared={};
 const mk=(id,avatar='card-a.png')=>({chatId:id,characterId:0,groupId:null,characters:[{name:'角色甲',avatar}],name1:'玩家甲',name2:'角色甲',chat:[{mes:'2030-04-10。',is_user:false}],chatMetadata:{},extensionSettings:shared,
  mainApi:'openai',eventTypes:{CHAT_CHANGED:'chat',MESSAGE_SENT:'sent',MESSAGE_DELETED:'deleted',MESSAGE_EDITED:'edited',PERSONA_CHANGED:'persona'},eventSource:{on:(k,fn)=>handlers[k]=fn},saveSettingsDebounced(){},saveMetadataDebounced(){},setExtensionPrompt(){}});
 const ctx={active:mk('none')};ctx.active.chatId=undefined;ctx.active.chat=[];
 globalThis.SillyTavern={getContext:()=>ctx.active};
 globalThis.document={readyState:'complete',addEventListener(){},removeEventListener(){},querySelector(){return null;},querySelectorAll(){return [];}};
 globalThis.location={reload(){}};globalThis.localStorage={getItem(){return null;},setItem(){},removeItem(){}};
 const persona=await import(PERSONA);persona.setAvatar('persona-a.png');
 let source=await readFile(new URL('../index.js',import.meta.url),'utf8');
 source=source.replace("'/scripts/personas.js'",`'${PERSONA}'`)
  .replace("'/scripts/user.js'","'data:text/javascript,export%20function%20getCurrentUserHandle()%7Breturn%20%22account%22%7D'")
  .replace("'/scripts/extensions.js'","'data:text/javascript,export%20const%20extensionTypes%3D%7B%7D'")
  .replace("'/scripts/openai.js'","'data:text/javascript,export%20const%20proxies%3D%5B%5D'")
  .replace("'/script.js'","'data:text/javascript,export%20function%20isGenerating()%7Breturn%20false%7D'")
  .replace("'/scripts/group-chats.js'","'data:text/javascript,export%20const%20is_group_generating%3Dfalse'")
  .replace(/'\.\/ui\.js\?v=[^']+'/,"'data:text/javascript,export%20function%20mountUI(api)%7BglobalThis.__defaultOwnershipApi%3Dapi%3Breturn%20%7Brefresh()%7B%7D%7D%7D'");
 source=source.replace(/'\.\/([a-z-]+\.js)\?v=([^']+)'/g,(m,name,v)=>`'${new URL('../'+name+'?v='+v,import.meta.url).href}'`)+`\n// ${tag}`;
 await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
 const api=globalThis.__defaultOwnershipApi;
 const go=c=>{ctx.active=c;handlers.chat?.();return api.getState();};
 const usePersona=value=>{persona.setAvatar(value);handlers.persona?.();return api.getState();};
 return {api,mk,go,usePersona,shared};
}

test('0.1.41-beta.5：默认方案只有一套，旧人设绑定只读且取消或删除不会复活',async()=>{
 const {api,mk,go,usePersona,shared}=await host('ownership'),chat=mk('ownership');go(chat);
 const first=api.saveCycleScheme('方案甲',undefined,'user'),second=api.saveCycleScheme('方案乙',undefined,'user');
 shared.ruchang.cycleBindings={defaults:{'persona-a.png':first,'persona-b.png':second},cards:{}};
 assert.equal(api.getState().cycleBinding.defaultId,first,'旧结构仍按当前人设读取');
 assert.equal(usePersona('persona-b.png').cycleBinding.defaultId,second);
 assert.deepEqual(shared.ruchang.cycleBindings.defaults,{'persona-a.png':first,'persona-b.png':second},'只读不迁移旧结构');
 usePersona('persona-a.png');api.setDefaultCycleScheme(first);
 usePersona('persona-b.png');api.setDefaultCycleScheme(second);
 let state=usePersona('persona-a.png');
 assert.equal(state.cycleBinding.defaultId,second,'后设的默认对所有人设生效');
 api.setCardCycleScheme(first);state=api.getState();
 assert.equal(state.cycleBinding.source,'card');assert.equal(state.cycleBinding.schemeId,first);assert.equal(state.cycleBinding.defaultId,second);
 api.setCardCycleScheme(null);api.setDefaultCycleScheme(null);state=api.getState();
 assert.equal(state.cycleBinding.source,'none');assert.equal(state.cycleBinding.defaultId,null);
 assert.equal(shared.ruchang.cycleBindings.defaults['*'],null);
 assert.equal(shared.ruchang.cycleBindings.defaults['persona-a.png'],first,'旧绑定不批量清除');
 assert.equal(usePersona('persona-b.png').cycleBinding.defaultId,null,'另一人设的旧值也不复活');
 api.setDefaultCycleScheme(second);shared.ruchang.cycleBindings.defaults['persona-a.png']=first;
 api.removeCycleScheme(second);state=api.getState();
 assert.equal(state.cycleBinding.defaultId,null,'删除当前默认后不回退旧人设值');
 assert.equal(state.cycleSchemeAll.find(x=>x.id===first).defaults,0,'旧绑定不再显示成当前默认');
 const third=api.saveCycleScheme('方案丙',undefined,'user');api.setDefaultCycleScheme(third);
 api.deleteCycleScheme(third);assert.equal(api.getState().cycleBinding.defaultId,null,'旧删除入口同样不复活');
});

test('0.1.41-beta.5：引导无默认时不覆盖同名专属方案，已有默认仍原位更新',async()=>{
 const {api,mk,go,shared}=await host('setup-collision'),chat=mk('setup-collision','card-special.png');go(chat);
 api.updateCycle({length:31});const cardOnly=api.saveCycleScheme('我的默认',undefined,'user');api.setCardCycleScheme(cardOnly);
 const created=api.setupDefaultCycle({cycleEnabled:true,mode:'regular',length:28,periodLength:5,regularity:'regular',variationDays:3,pregnancyEnabled:false});
 let state=api.getState(),list=shared.ruchang.cycleSchemes;
 assert.notEqual(created,cardOnly);assert.equal(state.cycleBinding.defaultId,created);assert.equal(state.cycleBinding.defaultName,'我的默认 2');
 assert.equal(state.cycleBinding.source,'card');assert.equal(state.cycleBinding.schemeId,cardOnly,'专属卡继续优先');
 assert.equal(list.find(x=>x.id===cardOnly).snapshot.length,31,'同名专属方案未被覆盖');
 assert.equal(list.find(x=>x.id===created).snapshot.length,28);
 assert.equal(new Set(list.map(x=>x.name.trim().normalize('NFKC').toLocaleLowerCase())).size,list.length,'名称不冲突');
 const count=list.length,updated=api.setupDefaultCycle({cycleEnabled:true,mode:'regular',length:33,periodLength:5,regularity:'regular',variationDays:3,pregnancyEnabled:false});
 list=shared.ruchang.cycleSchemes;state=api.getState();
 assert.equal(updated,created);assert.equal(list.length,count);assert.equal(list.find(x=>x.id===created).snapshot.length,33,'当前默认原位更新');
 assert.equal(list.find(x=>x.id===cardOnly).snapshot.length,31);assert.equal(state.cycleBinding.schemeId,cardOnly);
 assert.deepEqual(shared.ruchang.cycleBindings.defaults,{'*':created});
});
