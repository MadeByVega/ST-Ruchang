import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveTimelineWithMessageDates} from '../timeline.js';
import {getDatePromptView} from '../date-prompt.js';

function opening(mes) {
    return deriveTimelineWithMessageDates([{mes}], null, 'auto', null, false, null, {}, {autoFill:true,seed:'synthetic'});
}
function render(state, settings = {}) {
    return getDatePromptView({...state, settings:{dateMode:'notice', ...settings}}, 'notice').actual;
}

test('日期注入：无日号的开场只给参考；明确月日与手动日期正常发送', () => {
    for (const input of ['大门打开了。', '时值初秋。', '现在是四月。']) {
        const s=opening(input);
        assert.equal(s.dateEstimated,true);
        assert.match(render(s),/^日期参考：/);
        assert.ok(render(s).includes(s.storyDateLabel));
        assert.doesNotMatch(render(s),/2000|当前剧情日期/);
        assert.match(render(s,{dateTemplate:'日历：{内容}'}),/^仅在正文没有明确日期或节日时参考：日历：/);
        assert.equal(render(s,{dateMode:'off'}),'');
        assert.equal(render(s,{timeEnabled:false}),'');
    }
    const holiday=opening('今天是元旦。');
    assert.equal(holiday.storyDatePrecision,'exact');
    assert.equal(render(holiday),'当前剧情日期：1月1日。');
    assert.equal(render({dateMode:'manual',storyDate:'2030-02-04'}),'当前剧情日期：2030-02-04。');
});
