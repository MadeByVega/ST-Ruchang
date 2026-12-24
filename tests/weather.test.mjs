import test from 'node:test';
import assert from 'node:assert/strict';
import {simulateWeather} from '../weather.js';

const input = {date:'2026-01-15', time:'下午', location:{place:'首尔', room:'客厅'}, seed:'chat-1'};
const sim = patch => simulateWeather({...input, ...patch});

test('同一城市及种子与时刻稳定，场所和房间不改变室外天气', () => {
    const a = sim({});
    assert.deepEqual(a, sim({}));
    assert.deepEqual(a, sim({location:{region:'韩国', place:'Seoul', room:'卧室'}}));
    assert.deepEqual(a, sim({location:{region:'首尔', place:'咖啡店'}}));
    assert.deepEqual(a.simulated, {weather:true, temperature:true});
    assert.notEqual(a.temperature, sim({seed:'chat-2'}).temperature);
});

test('全天同一地区只取一种天气；时辰只改变气温，雨雪温度仍然相容', () => {
    const days = new Set();
    for (const location of [{}, {region:'北京'}, {region:'首尔'}, {region:'悉尼'}]) {
        for (let i=1; i<=28; i++) {
            const date='1037-05-'+String(i).padStart(2,'0');
            const at=time=>simulateWeather({date,time,location,seed:'demo',estimate:true});
            const first=at(null);
            days.add(first.weather);
            for (const time of [...Array.from({length:24},(_,h)=>String(h).padStart(2,'0')+':00'),'申时三刻','子时','酉时']) {
                const r=at(time);
                assert.equal(r.weather,first.weather,date+' '+time);
                assert.deepEqual([r.temperatureMin,r.temperatureMax],[first.temperatureMin,first.temperatureMax]);
                assert.ok(r.temperature>=r.temperatureMin && r.temperature<=r.temperatureMax);
                if(r.weather==='雨')assert.ok(r.temperature>0);
                if(r.weather==='雷雨')assert.ok(r.temperature>5);
                if(r.weather==='雪')assert.ok(r.temperature<=0);
            }
        }
    }
    assert.ok(days.size>1);
});

test('季节和南北半球、昼夜有差异，邻日保持平滑', () => {
    const seoulWinter = sim({date:'2026-01-15'}).temperature;
    const seoulSummer = sim({date:'2026-07-15'}).temperature;
    const sydneyWinter = sim({date:'2026-07-15',location:{place:'悉尼'}}).temperature;
    const sydneySummer = sim({date:'2026-01-15',location:{place:'Sydney'}}).temperature;
    assert.ok(seoulSummer - seoulWinter > 18);
    assert.ok(sydneySummer - sydneyWinter > 7);
    assert.ok(sim({time:'下午'}).temperature > sim({time:'午夜'}).temperature);
    for (let day=1; day<28; day++) {
        const date = d => `2026-01-${String(d).padStart(2,'0')}`;
        assert.ok(Math.abs(sim({date:date(day+1)}).temperature - sim({date:date(day)}).temperature) < 5);
    }
});

test('城市别名、热带与温带、古风地域有合理差异', () => {
    for (const place of ['上海','北京','东京','伦敦','曼谷','江南','哈尔滨','New York','Melbourne']) {
        assert.ok(sim({location:{place}}).simulated.temperature, place);
    }
    assert.ok(sim({location:{place:'曼谷'}}).temperature > sim({location:{place:'北京'}}).temperature + 15);
    assert.deepEqual(sim({location:{place:'东京'}}), sim({location:{place:'Tokyo'}}));
});

test('未知或非法日期和未知地点不编造；明确值保留', () => {
    const empty = {weather:null, temperature:null, temperatureMin:null, temperatureMax:null, simulated:{weather:false, temperature:false}};
    for (const patch of [{date:null}, {date:'2026-02-30'}, {location:{place:'未命名城堡'}}, {location:{room:'首尔'}}]) {
        assert.deepEqual(sim(patch), empty);
    }
    assert.deepEqual(sim({date:null, weather:'小雪', temperature:-4}), {
        weather:'小雪', temperature:-4, temperatureMin:null, temperatureMax:null, simulated:{weather:false, temperature:false}
    });
});

test('明确值优先，模拟另一项遵循雨雪温度边界', () => {
    const stopped = sim({weather:'雨停',climate:{type:'custom',min:-5,max:-1}});
    assert.equal(stopped.weather,'雨停');assert.ok(Number.isFinite(stopped.temperature) && stopped.temperature < 0);
    const snow = sim({date:'2026-07-15', weather:'小雪'});
    assert.equal(snow.weather, '小雪'); assert.ok(snow.temperature <= 0);
    assert.deepEqual(snow.simulated,{weather:false,temperature:true});
    const rain = sim({date:'2026-01-15', weather:'暴雨'});
    assert.ok(rain.temperature > 0);
    for (const temperature of [-20, 0, 0.1, 5, 5.1, 30]) {
        for (let i=1; i<=20; i++) {
            const r = sim({temperature, seed:`${i}`});
            assert.equal(r.temperature, temperature);
            if (r.weather === '雪') assert.ok(temperature <= 0);
            if (r.weather === '雨') assert.ok(temperature > 0);
            if (r.weather === '雷雨') assert.ok(temperature > 5);
        }
    }
    const both = sim({weather:'雪',temperature:30});
    assert.deepEqual(both, {weather:'雪',temperature:30,temperatureMin:null,temperatureMax:null,simulated:{weather:false,temperature:false}});
});

test('日内温差稳定覆盖当前温度，手动温度不推造范围', () => {
    const samples = ['00:00','03:00','08:00','15:00','21:00'].map(time => sim({time}));
    const {temperatureMin, temperatureMax} = samples[0];
    assert.ok(temperatureMin < temperatureMax);
    for (const r of samples) {
        assert.equal(r.temperatureMin, temperatureMin);
        assert.equal(r.temperatureMax, temperatureMax);
        assert.ok(r.temperature >= temperatureMin && r.temperature <= temperatureMax);
    }
    assert.equal(sim({temperature:12}).temperatureMin, null);
    assert.equal(sim({temperature:12}).temperatureMax, null);
    assert.equal(sim({location:{place:'未知城'}}).temperatureMin, null);
});

test('自定义气候和明确天气限制日内范围', () => {
    const climate = {type:'custom', min:-8, max:2};
    for (const time of ['03:00','15:00']) {
        const r = sim({time, climate, weather:'雪'});
        assert.ok(r.temperatureMin >= -8 && r.temperatureMax <= 0);
        assert.ok(r.temperature >= r.temperatureMin && r.temperature <= r.temperatureMax);
    }
    const impossible = sim({climate:{type:'custom', min:20, max:30}, weather:'雪'});
    assert.equal(impossible.temperatureMin, null);
    assert.equal(impossible.temperatureMax, null);
});

test('未知虚构地点可用气候预设或自定义范围和天气种类', () => {
    const location = {region:'星河帝国',place:'云城'};
    const hot = sim({location,climate:{type:'hot'}});
    const cold = sim({location,climate:{type:'cold'}});
    assert.ok(hot.temperature > 20); assert.ok(cold.temperature < 0);
    for (const date of ['2026-01-15','2026-07-15']) {
        const r = sim({location,date,climate:{type:'custom',min:-15,max:-2,weatherTypes:['snow']}});
        assert.equal(r.weather,'雪'); assert.ok(r.temperature >= -15 && r.temperature <= -2);
    }
    const impossible = sim({location,weather:'雪',climate:{type:'custom',min:20,max:30}});
    assert.equal(impossible.temperature,null); assert.equal(impossible.weather,'雪');
    assert.deepEqual(sim({location,climate:{type:'custom',min:30,max:20}}).simulated,{weather:false,temperature:false});
});
