import test from 'node:test';
import assert from 'node:assert/strict';
import { createHost } from './card-suite-helper.mjs';

const profile = { name: '林溪', avatar: 'owner.png', description: '生日：6月1日' };
const opening = () => [{ mes: '2031年3月15日。', is_user: false, send_date: 'start' }];
const settings = {
    enabled: true, onboardingDone: true, calendarEnabled: true, weatherEnabled: false,
    smartEnabled: true, smartAutoEnabled: true, cardBirthday: true, personaBirthday: false,
};

test('超长人设的发送、重读和界面复用相同片段，截断区之外的变化不会重复请求', async () => {
    const h = await createHost('long-persona');
    h.api.updateSettings({ ...settings, cardBirthday: false, personaBirthday: true });
    const head = '生日：6月8日\n' + '甲'.repeat(8400);
    h.setPersonaDescription(head + '未发出的尾部');
    h.onKind('birthday', () => ({ month: 6, day: 8, evidence: '生日：6月8日' }));
    h.newChat('initial', profile, opening());
    await h.api.flushSmartBirthdays();
    assert.equal(h.state.birthdayReads.persona, 'found');
    assert.deepEqual(h.state.birthdayReads.personaAutoMonthDay, { month: 6, day: 8 });
    assert.ok(!h.birthdayPrompts[0].includes('未发出的尾部'));
    h.setPersonaDescription(head + '变化后的尾部');
    h.newChat('again', profile, opening());
    await h.api.flushSmartBirthdays();
    assert.equal(h.birthdayPrompts.length, 1);
    assert.equal(h.state.birthdayReads.persona, 'found');
    await h.api.rereadSmartBirthday('user');
    assert.equal(h.birthdayPrompts.length, 2);
    assert.equal(h.state.birthdayReads.persona, 'found');
});

test('本地世界书按资料主体归属生日，不能把关系里提到的主角或同名前缀当成主体', async () => {
    const h = await createHost('book-owner');
    h.api.updateSettings({ ...settings, smartEnabled: false, smartAutoEnabled: false });
    const cases = [
        { comment: '林溪的好友小青', content: '姓名：小青\n生日：2月16日' },
        { keys: ['林溪'], content: '姓名：小青\n生日：2月16日\n关系：林溪的同事' },
        { content: 'name: 小青\nbirthday: 2月16日\n备注：{{char}}的朋友' },
        { content: '姓名：林溪宁\n生日：2月16日' },
        { content: 'char_name: 小青\n  Chinese_name: 小青\n  birthday: 2月16日\n  备注：林溪的朋友' },
        { content: '生日：2月16日\n名字：小青\n同事：林溪' },
        { content: '姓名：林溪\n好友：小青\n生日：2月16日' },
    ];
    for (const [i, entry] of cases.entries()) {
        const card = { ...profile, avatar: 'other-' + i + '.png', description: '', data: { character_book: { entries: [entry] } } };
        h.newChat('other-' + i, card, opening());
        assert.equal(h.state.birthdayReads.cardAutoMonthDay, null, '配角场景 ' + i);
        assert.ok(!h.state.events.some(e => e.source === 'card'));
    }
    for (const [i, entry] of [
        { content: '姓名：林溪\n生日：6月8日' },
        { comment: '林溪', content: '生日：6月8日' },
        { content: '{{char}}的生日：6月8日' },
        { content: 'char_name: 林溪\n  Chinese_name: 林溪\n  age: 25\n  birthday: 6月8日' },
    ].entries()) {
        const card = { ...profile, avatar: 'owner-' + i + '.png', description: '', data: { character_book: { entries: [entry] } } };
        h.newChat('own-' + i, card, opening());
        assert.deepEqual(h.state.birthdayReads.cardAutoMonthDay, { month: 6, day: 8 });
    }
    assert.equal(h.sends.length, 0);
});

for (const key of ['calendarEnabled', 'cardBirthday', 'personaBirthday', 'smartEnabled', 'enabled', 'chat']) {
    test('自动读取失败后，重试前重新核对 ' + key, async () => {
        const h = await createHost('retry-' + key);
        const persona = key === 'personaBirthday';
        h.api.updateSettings({ ...settings, smartRetryCount: 1, cardBirthday: !persona, personaBirthday: persona });
        h.setPersonaDescription('人设生日：6月2日');
        let calls = 0;
        h.onKind('birthday', () => {
            if (++calls === 1) {
                setTimeout(() => {
                    if (key === 'chat') h.newChat('other', { name: '新角色', avatar: 'other.png', description: '' }, opening());
                    else h.api.updateSettings({ [key]: false });
                }, 25);
                throw new TypeError('Failed to fetch');
            }
            return { month: null, day: null, evidence: '' };
        });
        h.newChat('initial', profile, opening());
        await h.api.flushSmartBirthdays();
        assert.equal(calls, 1);
        assert.notEqual(h.state.birthdayReads[persona ? 'persona' : 'card'], 'failed', '失效任务不应污染新状态');
    });
}

test('同一张卡仍允许一次重试，成功后复用结果', async () => {
    const h = await createHost('retry-allowed');
    h.api.updateSettings({ ...settings, smartRetryCount: 1 });
    let calls = 0;
    h.onKind('birthday', () => {
        if (++calls === 1) throw new TypeError('Failed to fetch');
        return { month: 6, day: 1, evidence: '生日：6月1日' };
    });
    h.newChat('same', profile, opening());
    await h.api.flushSmartBirthdays();
    assert.deepEqual(h.state.birthdayReads.cardAutoMonthDay, { month: 6, day: 1 });
    assert.equal(calls, 2);
});

test('智能重读期间手动改过生日，迟到的结果不能清掉后来填写的月日', async () => {
    const h = await createHost('reread-stale');
    h.api.updateSettings({ ...settings, smartEnabled: false, smartAutoEnabled: false });
    h.newChat('manual', profile, opening());
    const scope = h.state.cardBirthdayOverride.scope;
    h.api.setCardBirthdayOverride({ month: 3, day: 3 }, scope);
    h.api.updateSettings({ smartEnabled: true, smartAutoEnabled: true });
    let answer;
    h.onKind('birthday', () => new Promise(resolve => { answer = resolve; }));
    const task = Promise.resolve(h.api.rereadSmartBirthday('card')).catch(e => e);
    await h.flush();
    assert.equal(typeof answer, 'function');
    h.api.setCardBirthdayOverride({ month: 7, day: 7 }, scope);
    answer({ month: 6, day: 1, evidence: '生日：6月1日' });
    await task;
    assert.deepEqual(h.state.cardBirthdayOverride, { scope, month: 7, day: 7 });
    assert.ok(h.state.events.some(e => e.source === 'card' && e.date.endsWith('-07-07')));
});
