import { historyEvidence } from './history-screen.js?v=0.1.44-beta.2';
import { historyBatchFits, smartFailureKind } from './smart.js?v=0.1.44-beta.2';
import { smartIntimacyBelongs } from './cycle.js?v=0.1.44-beta.2';

const requestRows=batch=>batch.map((item,index)=>({index,text:historyEvidence(item)?.text||''}));

/** This plan contains candidate references, never their excerpts. */
function reviewPriority(item) {
    const text=historyEvidence(item)?.text || '';
    const explicit=/(?:发生了?(?:性关系|性行为|关系)|做了爱|交合|交媾|口交|内射|射精|插入|抽插|抽送)/.test(text) ? 4 : 0;
    const participants=/(?:我们|咱们|你们|我和你|你和我|我和他|我和她|你和他|你和她)/.test(text) ? 2 : 0;
    const measures=/(?:戴套|戴了套|避孕|安全套|保护措施|体外射精|套破)/.test(text) ? 1 : 0;
    return explicit+participants+measures;
}
export function planHistoryReview(items,settings={}) {
    const source=Array.isArray(items)?items:[],confirmed=new Set(source.filter(x=>x?.source==='story'||x?.source==='smart').map(x=>x.date));
    const byDay=new Map(),batches=[];let unreviewable=0;
    for(const item of source) {
        if(item?.source!=='candidate'||item.review||confirmed.has(item.date))continue;
        if(!historyEvidence(item)||!historyBatchFits(requestRows([item]),settings)){unreviewable++;continue;}
        if(!byDay.has(item.date))byDay.set(item.date,[]);byDay.get(item.date).push(item);
    }
    for(const bucket of byDay.values())bucket.sort((a,b)=>reviewPriority(b)-reviewPriority(a));
    // Round-robin by date means a positive result can stop the rest of that day.
    let batch=[];
    const flush=()=>{if(batch.length)batches.push(batch);batch=[];};
    while([...byDay.values()].some(bucket=>bucket.length)) {
        for(const bucket of byDay.values()) {
            if(!bucket.length)continue;
            const item=bucket.shift(),next=[...batch,item];
            if(!historyBatchFits(requestRows(next),settings))flush();
            batch.push(item);
        }
    }
    flush();return {batches,count:batches.length,unreviewable};
}

let reviewing=false;
/** Caller owns the lifetime: false from isCurrent prevents further use of late results. */
export async function reviewHistory({items=[],settings={},request,isCurrent=()=>true,onProgress=()=>{}}={}) {
    const plan=planHistoryReview(items,settings), total=plan.count;
    if(reviewing)return {items,status:'busy',completed:0,total};
    if(typeof request!=='function')throw new TypeError('缺少历史复核请求');
    if(!isCurrent())return {items,status:'cancelled',completed:0,total};
    reviewing=true;let completed=0;
    try {
        for(const planned of plan.batches) {
            if(!isCurrent())return {items,status:'cancelled',completed,total};
            const confirmed=new Set(items.filter(item=>item.source==='story'||item.source==='smart').map(item=>item.date));
            const batch=planned.filter(item=>item.source==='candidate' && !item.review && !confirmed.has(item.date));
            if(!batch.length)continue;
            let result;
            try {result=await request(requestRows(batch));}
            catch(error) {
                if(isCurrent() && Number.isSafeInteger(error?.retryCount) && error.retryCount>0)for(const item of batch)item.retryInfo={count:error.retryCount,outcome:'failed'};
                return {items,status:isCurrent()?'failed':'cancelled',completed,total,reason:smartFailureKind(error)};
            }
            if(!isCurrent())return {items,status:'cancelled',completed,total};
            if(!Array.isArray(result)||result.length!==batch.length||result.some((row,i)=>!row||row.index!==i||typeof row.happened!=='boolean'||typeof row.belongs!=='boolean'||typeof row.dream!=='boolean'||![true,false,null].includes(row.protection)))
                return {items,status:'failed',completed,total,reason:'format'};
            for(let i=0;i<batch.length;i++) {
                const item=batch[i],row=result[i],evidence=historyEvidence(item);
                if(Number.isSafeInteger(result.retryCount) && result.retryCount>0)item.retryInfo={count:result.retryCount,outcome:'success'};
                if(!row.happened){item.review='negative';continue;}
                if(!row.belongs||!evidence||!smartIntimacyBelongs(evidence.text,evidence.names)||(!evidence.dream&&(row.dream||evidence.special))||(evidence.special&&!row.dream)){
                    item.review='uncertain';continue;
                }
                item.source='smart';item.protection=row.protection;item.review='confirmed';
            }
            completed++;onProgress(completed,total);
        }
        return {items,status:'complete',completed,total,unreviewable:plan.unreviewable};
    } finally {reviewing=false;}
}
