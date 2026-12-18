// Reuses SillyTavern's local single-extension version endpoint. Its response
// contains the local branch/head and up-to-date flag, not a remote commit ID.
export function createUpdateChecker({extensionName,getContext,isGlobal,getUser,fetcher=globalThis.fetch,storage,guard,notify}) {
    let checking=false, invalidation=0; const shown=new Set();
    if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
    async function check() {
        if(checking || !extensionName || typeof fetcher!=='function')return;
        checking=true; const stamp=invalidation;
        try {
            const ctx=getContext(), scope=isGlobal();
            if(typeof scope!=='boolean')return;
            const response=await fetcher('/api/extensions/version',{method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify({extensionName:`/${extensionName}`,global:scope})});
            if(!response.ok)return;
            const data=await response.json();
            if(stamp!==invalidation || !data || typeof data.isUpToDate!=='boolean')return;
            if(data.isUpToDate){guard.clearAvailable();return;}
            if(typeof data.currentCommitHash!=='string' || !/^[a-f0-9]{7,64}$/i.test(data.currentCommitHash) || typeof data.currentBranchName!=='string' || !data.currentBranchName)return;
            if(!guard.setAvailable())return;
            const key=`ruchang.update-notice:${encodeURIComponent(getUser() || 'default-user')}:${encodeURIComponent(extensionName)}:${encodeURIComponent(data.currentBranchName)}:${data.currentCommitHash}`;
            let seen=shown.has(key); try{seen ||= storage?.getItem(key)==='1';}catch{/* 本页内去重 */}
            if(!seen){shown.add(key);try{storage?.setItem(key,'1');}catch{/* 本页内去重 */}try{notify('available');}catch{/* 静默失败 */}}
        } catch {/* 更新检查失败不打扰 */} finally {checking=false;}
    }
    return {check,invalidate(){invalidation++;guard.clearAvailable();}};
}
