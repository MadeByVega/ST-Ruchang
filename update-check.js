// Reuses SillyTavern's local single-extension version endpoint. Its response
// contains the local branch/head and up-to-date flag, not a remote commit ID.
export function createUpdateChecker({extensionName,getContext,isGlobal,getUser,fetcher=globalThis.fetch,storage,guard,notify}) {
    let checking=false, invalidation=0; const shown=new Set(), pending=new Set();
    if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
    const currentUser=()=>String(getUser() || 'default-user');
    let seenUser=currentUser();
    const available=()=>typeof guard.getStatus==='function' ? guard.getStatus()==='available' : true;
    const invalidate=()=>{seenUser=currentUser();invalidation++;pending.clear();guard.clearAvailable();};
    const mark=key=>{shown.add(key);pending.delete(key);try{storage?.setItem(key,'1');}catch{/* 本页内去重 */}};
    async function check() {
        if(checking || !extensionName || typeof fetcher!=='function')return;
        checking=true;
        try {
            const user=currentUser();
            if(user!==seenUser)invalidate();
            const stamp=invalidation;
            const ctx=getContext(), scope=isGlobal();
            if(typeof scope!=='boolean')return;
            const response=await fetcher('/api/extensions/version',{method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify({extensionName:`/${extensionName}`,global:scope})});
            if(!response.ok)return;
            const data=await response.json();
            if(stamp!==invalidation || !data || typeof data.isUpToDate!=='boolean')return;
            if(currentUser()!==user){invalidate();return;}
            if(data.isUpToDate){guard.clearAvailable();return;}
            if(typeof data.currentCommitHash!=='string' || !/^[a-f0-9]{7,64}$/i.test(data.currentCommitHash) || typeof data.currentBranchName!=='string' || !data.currentBranchName)return;
            if(!guard.setAvailable())return;
            const key=`ruchang.update-notice:${encodeURIComponent(user)}:${encodeURIComponent(extensionName)}:${encodeURIComponent(data.currentBranchName)}:${data.currentCommitHash}`;
            let seen=shown.has(key)||pending.has(key); try{seen ||= storage?.getItem(key)==='1';}catch{/* 本页内去重 */}
            if(seen)return;
            pending.add(key);
            const isCurrent=()=>{if(stamp!==invalidation)return false;if(currentUser()!==user){invalidate();return false;}return available();};
            const onShown=()=>{if(!isCurrent()){pending.delete(key);return false;}mark(key);return true;};
            const onSkipped=()=>{pending.delete(key);};
            let result;
            try{result=notify('available',{key,user,branch:data.currentBranchName,commit:data.currentCommitHash,isCurrent,onShown,onSkipped});}
            catch{pending.delete(key);return;}
            if(result && typeof result.then==='function'){
                result.then(ok=>{if(ok===true)onShown();else pending.delete(key);},()=>pending.delete(key));
            } else if(result !== false) onShown();
        } catch {/* 更新检查失败不打扰 */} finally {checking=false;}
    }
    return {check,invalidate};
}
