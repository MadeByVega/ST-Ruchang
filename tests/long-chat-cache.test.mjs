import test from 'node:test';
import assert from 'node:assert/strict';
import {messagesHash, messagesHashPrefixes} from '../timeline.js';
import {deriveWeatherEngine} from '../weather-context.js';

// 对照旧的整段 JSON 算法。缓存不能改变存档前缀，尤其是中间楼被原地改写时。
function checkPrefixes(chat, foldBefore=0) {
    const indices=Array.from({length:chat.length+1},(_,i)=>i);
    const expected=chat.map((m,i)=>i<foldBefore && (!m.is_system || m.extra?.bbs_hidden===true)
        ? {mes:m.mes,is_system:false,send_date:m.send_date}:m);
    const actual=messagesHashPrefixes(chat,indices,foldBefore);
    for(const n of indices)assert.equal(actual.get(n),messagesHash(expected.slice(0,n)),`prefix ${n}, foldBefore ${foldBefore}`);
}

test('长聊天：缓存前缀与旧存档一致，原地编辑、折叠、时间、插删、重排和相同对象复用都能识别',()=>{
    const chat=[{mes:'首楼🌙\n换行\\"',is_system:true,extra:{bbs_hidden:true}},{mes:'中段'.repeat(600),send_date:'t1'},
        {mes:'玩家',is_user:true,is_system:false,send_date:0},{mes:'结尾',send_date:new Date('2026-01-02T00:00:00Z')}];
    const check=()=>{for(const boundary of [0,3,2,0])checkPrefixes(chat,boundary);};
    check();check();chat[1].mes='改写中段';check();chat[0].extra.bbs_hidden=false;check();
    chat[1].is_system=true;check();chat[1].send_date='t2';check();chat.at(-1).send_date.setUTCDate(8);check();
    chat.splice(1,0,chat[2]);check();chat.reverse();check();chat.splice(2,1);check();chat.length=0;check();
});

test('千楼：后续读取不重复序列化旧楼；改变一楼后仅重算受影响的部分',t=>{
    const chat=Array.from({length:1089},(_,i)=>({mes:`楼层${i} `+'文本'.repeat(72),is_system:i<1074,send_date:i}));
    const calc=()=>messagesHashPrefixes(chat,[0,33,1088,1089]);
    const stringify=JSON.stringify;let encoded=0;
    t.mock.method(JSON,'stringify',function(value,...args){if(Array.isArray(value)&&value.length===3&&typeof value[0]==='string'&&value[0].startsWith('楼层'))encoded++;return stringify(value,...args);});
    const first=calc();assert.equal(encoded,1089);encoded=0;
    assert.deepEqual(calc(),first);assert.equal(encoded,0);
    chat.at(-1).mes+='，切页';const last=calc();assert.equal(encoded,1);assert.equal(last.get(1088),first.get(1088));
    assert.equal(last.get(1089),messagesHash(chat));encoded=0;
    chat[1087].mes+='，更正';const edit=calc();assert.equal(encoded,2);assert.equal(edit.get(1089),messagesHash(chat));
});

test('天气复用只针对原文，换页、发言人、卡设、记忆、手动校正和日期都按当前上下文计算',()=>{
    const messages=[{mes:'2026-09-12。地点：霜月城。'},{mes:'你在北京。她在上海。窗外下起了秋雨。'},
        {mes:'（明天下雨）',is_user:true},{mes:'卧室里开着空调。'}];
    const args={messages,options:{enabled:true,weatherEnabled:true,weatherAuto:true},names:{user:'甲',character:'乙'},storyDate:'2026-09-12',seed:'perf'};
    function results(a){const w=deriveWeatherEngine(a);return [w.current.regions,w.forDate('2026-09-13').regions];}
    const check=()=>assert.deepEqual(results(args),results(structuredClone(args)));
    check();messages[2].is_user=false;check();messages[2].mes='天气：晴。室外 25℃。';check();
    messages[1].extra={bbs_omit:true};args.card='霜月城气候：寒冷';check();
    args.memoryScene={index:3,text:'天气：小雪'};check();args.storyDate='2026-09-13';check();
    args.options.weatherAuto=false;check();args.options.weatherAuto=true;messages[2].is_system=true;check();
    const id=results(args)[0][0].id;args.regionManual={[id]:{weather:{value:'晴',startDate:args.storyDate}}};check();
});
