// The official update hook has no event arguments. A trusted click on this
// extension's own update button is the only positive evidence of a single
// update; bulk and background updates must never be interrupted here.
export function createUpdateReloadGuard({doc, location, getContext, isGenerating, isBusy, extensionName, notify, schedule=setTimeout, now=Date.now}) {
    let intent=null, scheduled=false, refreshed=false, activity=0, bulkStarted=false;
    const edited=new Set();
    const targetName=String(extensionName || '').replace(/^third-party\//,'').replace(/^\/+|\/+$/g,'');
    const inManager=node=>!!node?.closest?.('.extensions_info');
    function onClick(event) {
        if (!event.isTrusted) return;
        activity++;
        if (event.target?.closest?.('.extensions_toolbar')) bulkStarted=true;
        const button=event.target?.closest?.('.btn_update');
        const name=String(button?.dataset?.name || '').replace(/^third-party\//,'').replace(/^\/+|\/+$/g,'');
        intent=button && targetName && name===targetName && inManager(button) ? now() : null;
    }
    function onInput(event) {
        if (!event.isTrusted) return;
        activity++;
        if (inManager(event.target)) return;
        const el=event.target, tag=String(el?.tagName || '').toUpperCase();
        if ((tag==='TEXTAREA' || (tag==='INPUT' && !['checkbox','radio','button','submit','range'].includes(el.type))) && el.id!=='send_textarea') edited.add(el);
        if (el?.isContentEditable) edited.add(el);
    }
    function unsafe() {
        try {
            if (typeof isGenerating!=='function' || isGenerating() || isBusy()) return true;
            const ctx=getContext();
            if (ctx?.streamingProcessor && !ctx.streamingProcessor.isStopped && !ctx.streamingProcessor.isFinished) return true;
            if (doc.querySelector('#send_textarea')?.value?.trim()) return true;
            if (doc.querySelector('#file_form_input')?.files?.length || doc.querySelector('#embed_file_input')?.files?.length) return true;
            if (doc.querySelector('#curEditTextarea, .mes_edit_textarea, .rc-inline .rc-sheet, .rc-popup .rc-sheet, dialog[open] .rc-sheet, .rc-onboard')) return true;
            for (const el of edited) if (el.isConnected !== false) return true;
            for (const node of doc.querySelectorAll('dialog[open], .popup')) {
                if (!node.querySelector('.extensions_info') && node.querySelector('input, textarea, select, [contenteditable="true"]')) return true;
            }
            return false;
        } catch { return true; }
    }
    function onUpdate() {
        if (scheduled || refreshed) return;
        const eligible=!bulkStarted && intent!==null && now()-intent<120000;
        intent=null;
        if (!eligible || unsafe()) { notify('如常已更新，请在方便时刷新页面。'); return; }
        scheduled=true; const activityAtUpdate=activity;
        schedule(()=>{
            scheduled=false;
            if (refreshed) return;
            if (activity!==activityAtUpdate || unsafe()) { notify('如常已更新，当前有内容正在处理，请在方便时刷新页面。'); return; }
            refreshed=true; location.reload();
        },1500);
    }
    doc.addEventListener('click',onClick,true);
    doc.addEventListener('input',onInput,true);
    doc.addEventListener('change',onInput,true);
    return {onUpdate, destroy(){doc.removeEventListener('click',onClick,true);doc.removeEventListener('input',onInput,true);doc.removeEventListener('change',onInput,true);}};
}
