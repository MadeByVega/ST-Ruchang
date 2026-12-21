// This observes assembled request data, never mutates or retains it.
export function expectedLines(state, getView) {
    const s=state?.settings || {}, c=state?.cycle || {}, a=s.anniversaries || {};
    const offAll=s.enabled===false || s.injectEnabled===false;
    const specs={
        date:{off:offAll || s.timeEnabled===false || ['off','player'].includes(s.dateMode),mode:s.dateMode || 'notice'},
        cycle:{off:offAll || s.cycleEnabled===false || c.enabled===false || c.mode==='player',mode:c.mode || 'notice'},
        anniversaries:{off:offAll || s.calendarEnabled===false || a.enabled===false || a.mode==='player',mode:a.mode || 'notice'},
        weather:{off:offAll || s.weatherEnabled===false || s.weatherInject===false || s.weatherMode==='player',mode:s.weatherMode || 'notice'},
    };
    return Object.fromEntries(Object.entries(specs).map(([kind,item])=>{
        if(kind==='cycle' && state?.cycleProfiles) {
            const profiles=['user','character'].map(id=>state.cycleProfiles[id]).filter(p=>p?.available && p.cycle?.enabled!==false && p.cycle?.mode!=='player');
            const off=offAll || s.cycleEnabled===false || !profiles.length;
            const actual=off ? [] : profiles.map(p=>getView(kind,p.cycle.mode || 'notice',p)?.actual || '').filter(Boolean);
            return [kind,{off,actual}];
        }
        const actual=item.off ? '' : (getView(kind,item.mode)?.actual || '');
        return [kind,{off:item.off,actual}];
    }));
}

export function checkAssembled(expected, data, mainApi, reliable=true) {
    let texts=null;
    if (reliable && mainApi==='openai' && Array.isArray(data?.prompt)) {
        texts=[]; let unsupported=false;
        for (const message of data.prompt) {
            if (!message || !['system','developer'].includes(message.role)) continue;
            if (typeof message.content==='string') texts.push(message.content);
            else if (Array.isArray(message.content)) {
                for (const part of message.content) {
                    if (part?.type==='text' && typeof part.text==='string') texts.push(part.text);
                    else if (part?.type!=='image_url' && part?.type!=='input_audio') unsupported=true;
                }
            } else unsupported=true;
        }
        if (unsupported) texts=null;
    } else if (reliable && mainApi && mainApi!=='openai') {
        const text=typeof data?.prompt==='string' ? data.prompt : typeof data?.input==='string' ? data.input : null;
        if (text!==null) texts=[text];
    }
    return Object.fromEntries(Object.entries(expected).map(([kind,{off,actual}])=>{
        if (off) return [kind,'off'];
        const lines=Array.isArray(actual) ? actual : [actual];
        if (!lines.length || lines.some(line=>!line || /\{\{[^}]+\}\}/.test(line)) || !texts) return [kind,'unknown'];
        return [kind,lines.every(line=>texts.some(text=>text.includes(line))) ? 'present' : 'missing'];
    }));
}
