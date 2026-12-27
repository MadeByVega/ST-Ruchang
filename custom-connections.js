import { globalData } from './storage.js?v=0.1.41-beta.15';
import { CUSTOM_PREFIX, customEndpoint } from './smart.js?v=0.1.41-beta.15';

// Only connection metadata enters SillyTavern settings. Keys stay in this
// browser's localStorage, or in this page's memory when rememberKey is off.
export function createCustomConnections(getContext, getUser, storage) {
    if (storage===undefined) { try { storage=globalThis.localStorage; } catch { storage=null; } }
    const memory=new Map();
    const scope=()=>{ const user=getUser(); if (!user) throw new Error('酒馆账号尚未加载，请稍后再试'); return String(user); };
    const keyName=id=>`ruchang.api-key.v1:${encodeURIComponent(scope())}:${encodeURIComponent(id)}`;
    const rows=()=>globalData(getContext()).customConnections || [];
    const read=(row)=>{
        const name=keyName(row.id); let entry=memory.get(name);
        if (!entry && row.rememberKey) {
            try { const raw=storage?.getItem(name); entry=raw ? JSON.parse(raw) : null; }
            catch { throw new Error('无法读取浏览器保存的密钥'); }
        }
        return entry && entry.url===customEndpoint(row.url) && typeof entry.key==='string' ? entry.key : '';
    };
    return {
        list() { return rows().map(row=>({id:row.id,name:row.name,url:row.url,model:row.model,rememberKey:row.rememberKey!==false,hasKey:!!read(row)})); },
        resolve(id) { const row=rows().find(x=>x.id===id); if (!row) throw new Error('独立接口不存在，请重新选择连接'); return {...row,key:read(row)}; },
        save(input) {
            const context=getContext(), global=globalData(context), list=global.customConnections || [];
            const old=input.id ? list.find(x=>x.id===input.id) : null;
            if (input.id && !old) throw new Error('独立接口不存在');
            const name=String(input.name || '').trim(), url=String(input.url || '').trim(), model=String(input.model || '').trim();
            const endpoint=customEndpoint(url);
            if (!name || !model) throw new Error('请填写连接名称和模型');
            const supplied=typeof input.key==='string' ? input.key.trim() : '';
            const previous=old ? read(old) : '';
            const changed=old && endpoint!==customEndpoint(old.url);
            if (changed && !supplied) throw new Error('地址已更改，请重新填写密钥');
            const key=supplied || previous;
            const rememberKey=typeof input.rememberKey==='boolean' ? input.rememberKey : (old?.rememberKey ?? true);
            const id=old?.id || `${CUSTOM_PREFIX}${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
            const storageKey=keyName(id), entry={url:endpoint,key};
            // Complete the key operation before publishing the metadata change.
            try {
                if (rememberKey && key) { if (!storage) throw new Error('unavailable'); storage.setItem(storageKey,JSON.stringify(entry)); }
                else if (storage) storage.removeItem(storageKey);
                else if (old?.rememberKey) throw new Error('unavailable');
            } catch { throw new Error('无法更新浏览器本地密钥，请检查浏览器存储权限'); }
            if (!rememberKey && key) memory.set(storageKey,entry); else memory.delete(storageKey);
            const row={id,name,url,model,rememberKey};
            global.customConnections=old ? list.map(x=>x.id===id ? row : x) : [...list,row];
            context.saveSettingsDebounced();
            return id;
        },
        delete(id) {
            const context=getContext(), global=globalData(context), list=global.customConnections || [];
            if (!list.some(x=>x.id===id)) return;
            const name=keyName(id);
            try { if (storage) storage.removeItem(name); else if (list.find(x=>x.id===id)?.rememberKey) throw new Error('unavailable'); }
            catch { throw new Error('无法清除浏览器本地密钥'); }
            memory.delete(name); global.customConnections=list.filter(x=>x.id!==id); context.saveSettingsDebounced();
        },
    };
}
