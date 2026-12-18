// The official hook does not identify single/bulk invocations. Only a trusted
// click on our update button permits automatic reload; bulk never does.
export function createUpdateReloadGuard({doc,location,getContext,isGenerating,isBusy,hasUnsavedWork,extensionName,notify,onStatus=()=>{},schedule=setTimeout}) {
    let intent=null, bulkStarted=false, status=null, deferred=false, epoch=0, reloaded=false, activity=0, updateInProgress=false;
    const own=String(extensionName || '').replace(/^third-party\//,'').replace(/^\/+|\/+$/g,'');
    const inManager=node=>!!node?.closest?.('.extensions_info');
    const publish=s=>{ if(status!==s){status=s;onStatus(s);} };
    const force=()=>{if(!reloaded){reloaded=true;epoch++;location.reload();}};
    const later=()=>{if(reloaded)return;deferred=true;epoch++;publish('pending');};
    const show=kind=>{try{notify(kind,force,later);}catch{/* 更新提醒不能影响酒馆更新 */}};
    function onClick(event) {
        if(!event.isTrusted)return;
        activity++;
        if(event.target?.closest?.('.extensions_toolbar')) { bulkStarted=true;intent=null;epoch++;if(status==='waiting')publish('pending');return; }
        const button=event.target?.closest?.('.btn_update');
        const name=String(button?.dataset?.name || '').replace(/^third-party\//,'').replace(/^\/+|\/+$/g,'');
        intent=button && own && name===own && inManager(button) ? button : null;
    }
    function inspect() {
        try {
            const generating=isGenerating(), busy=isBusy(), ctx=getContext();
            // A streaming processor can be finished while its final message is
            // still being saved; wait until the host releases it completely.
            if(generating===true || busy===true || ctx?.streamingProcessor) return 'busy';
            if(generating!==false || busy!==false) return 'uncertain';
            if(doc.querySelector('#send_textarea')?.value?.trim()) return 'draft';
            if(doc.querySelector('#file_form_input')?.files?.length || doc.querySelector('#embed_file_input')?.files?.length) return 'draft';
            if(doc.querySelector('#curEditTextarea, .mes_edit_textarea, .mes .edit_textarea, [data-dirty="true"], .rc-edit')) return 'draft';
            const active=doc.activeElement;
            if(active && !inManager(active) && (active.isContentEditable || ['INPUT','TEXTAREA'].includes(active.tagName)) && active.id!=='send_textarea') return 'uncertain';
            if(typeof hasUnsavedWork!=='function') return 'uncertain';
            const ownDraft=hasUnsavedWork();
            return ownDraft===true ? 'draft' : ownDraft===false ? 'clear' : 'uncertain';
        } catch { return 'uncertain'; }
    }
    function poll(token) {
        if(token!==epoch || deferred || reloaded || bulkStarted)return;
        const state=inspect();
        if(state==='busy') { if(status!=='waiting'){publish('waiting');show('waiting');} schedule(()=>poll(token),1000);return; }
        if(state!=='clear') {publish('pending');show('confirm');return;}
        // Let the host's debounced saves run, then recheck both UI and saving.
        const before=activity;
        schedule(()=>{if(token!==epoch || deferred || reloaded || bulkStarted)return;const after=inspect();
            if(activity!==before){publish('pending');show('confirm');}
            else if(after==='busy'){if(status!=='waiting'){publish('waiting');show('waiting');}schedule(()=>poll(token),1000);}
            else if(after!=='clear'){publish('pending');show('confirm');}
            else force();
        },1500);
    }
    function onUpdate() {
        if(reloaded || updateInProgress)return;
        updateInProgress=true;
        const single=!bulkStarted && !!intent && (typeof intent.querySelector!=='function' || !!intent.querySelector('.fa-spin'));
        intent=null;deferred=false;epoch++;
        if(bulkStarted){publish('pending');return;}
        if(!single){publish('pending');show('confirm');return;}
        poll(epoch);
    }
    function reloadUpdated(){if(status==='pending'||status==='waiting')show('confirm');}
    function setAvailable(){if(status===null || status==='available'){publish('available');return true;}return false;}
    function clearAvailable(){if(status==='available')publish(null);}
    doc.addEventListener('click',onClick,true);
    return {onUpdate,reloadUpdated,setAvailable,clearAvailable,getStatus:()=>status,
        destroy(){epoch++;doc.removeEventListener('click',onClick,true);}};
}
