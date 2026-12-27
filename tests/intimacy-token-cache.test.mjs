import test from 'node:test';
import assert from 'node:assert/strict';
import { fingerprint } from '../timeline.js';
import { messageToken, visibleTokens } from '../intimacy.js';
import { detectStoryPregnancy } from '../pregnancy-story.js';

const legacyToken = (message, index) => `${message.is_user ? 'user' : 'character'}:${fingerprint(message.send_date || `index:${index}`)}:${fingerprint(message.mes || '')}`;

test('messageToken keeps legacy values and rechecks mutable host values', () => {
    const fixtures = [
        [{ mes: '很长的正文'.repeat(2000), is_user: true, send_date: '2026-12-27T12:34:56Z' }, 7],
        [{ mes: '', is_user: false }, 0],
        [{ mes: '无时间', is_user: 1, send_date: 0 }, 19],
    ];
    for (const [message, index] of fixtures) assert.equal(messageToken(message, index), legacyToken(message, index));

    const message = { mes: '正文', is_user: false, send_date: new Date('2026-01-10T01:00:00Z') };
    const first = messageToken(message, 3);
    message.send_date.setUTCDate(15);
    assert.notEqual(messageToken(message, 3), first);
    assert.equal(messageToken(message, 3), legacyToken(message, 3));
});

test('messageToken invalidates on edits, role and time changes; index matters only without time', () => {
    const message = { mes: '原正文', is_user: true, send_date: 'time-a' };
    const original = messageToken(message, 2);
    assert.equal(messageToken(message, 99), original, 'a dated message token never depended on index');

    message.mes = '改写正文';
    const edited = messageToken(message, 2);
    assert.notEqual(edited, original, 'editing invalidates the cached token');
    assert.equal(edited, legacyToken(message, 2));

    message.is_user = false;
    const roleChanged = messageToken(message, 2);
    assert.notEqual(roleChanged, edited, 'role changes are checked live');
    assert.equal(roleChanged, legacyToken(message, 2));

    message.send_date = 'time-b';
    const timeChanged = messageToken(message, 2);
    assert.notEqual(timeChanged, roleChanged, 'time changes are checked live');
    assert.equal(timeChanged, legacyToken(message, 2));

    message.send_date = '';
    const indexTwo = messageToken(message, 2);
    const indexThree = messageToken(message, 3);
    assert.notEqual(indexThree, indexTwo, 'an undated message is revalidated against its current index');
    assert.equal(indexTwo, legacyToken(message, 2));
    assert.equal(indexThree, legacyToken(message, 3));
});

test('visibleTokens checks visibility live and a replacement swipe cannot inherit the old token', () => {
    const original = { mes: '原页正文', is_user: false, send_date: 'same-floor-time' };
    const chat = [original];
    const originalToken = messageToken(original, 0);
    assert.deepEqual([...visibleTokens(chat)], [originalToken]);

    original.is_system = true;
    assert.equal(visibleTokens(chat).size, 0, 'a newly hidden system message is excluded');
    original.is_system = false;
    original.mes = null;
    assert.equal(visibleTokens(chat).size, 0, 'a message without visible text is excluded');
    original.mes = '原页正文';
    assert.deepEqual([...visibleTokens(chat)], [originalToken], 'restoring visibility can reuse the valid token');

    const replacement = { mes: '换页正文', is_user: false, send_date: 'same-floor-time' };
    chat[0] = replacement;
    const replacementToken = messageToken(replacement, 0);
    const afterSwipe = visibleTokens(chat);
    assert.equal(afterSwipe.has(originalToken), false);
    assert.equal(afterSwipe.has(replacementToken), true);
});

test('story pregnancy computes message tokens only when an exact blocked-message list exists', () => {
    let timeConversions = 0;
    const sendDate = { toString() { timeConversions++; return 'story-time'; } };
    const message = { mes: '你怀孕了。', is_user: false, send_date: sendDate };
    const args = [[message], ['2026-12-27'], 'chat', 'persona', { user: '玩家', character: '角色' }, []];

    assert.ok(detectStoryPregnancy(...args, []));
    assert.equal(timeConversions, 0, 'no blocked messages means no message token work');
    assert.ok(detectStoryPregnancy(...args, ['unrelated-block']));
    assert.equal(timeConversions, 1, 'a non-empty exact block list requires one token calculation');

    const blockedMessage = { mes: '你怀孕了。', is_user: false, send_date: 'story-time-2' };
    const blocked = `chat:persona:${legacyToken(blockedMessage, 0)}`;
    assert.equal(detectStoryPregnancy([blockedMessage], ['2026-12-27'], 'chat', 'persona', { user: '玩家', character: '角色' }, [], [blocked]), null);
});
