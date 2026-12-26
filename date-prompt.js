export const DEFAULT_DATE_TEMPLATE='当前剧情日期：{内容}。';
const MODES=new Set(['off','player','notice','care','custom']);
function render(template,date) {
    if (!date) return '';
    return template.includes('{内容}') ? template.replace('{内容}',date) : `${date} ${template}`;
}
export function getDatePromptView(state,mode) {
    if (!MODES.has(mode)) return {template:'',defaultTemplate:'',actual:'',example:''};
    const s=state?.settings || {}, configured=typeof s.dateTemplate==='string' ? s.dateTemplate.trim() : '';
    const template=configured || DEFAULT_DATE_TEMPLATE;
    const enabled=s.enabled!==false && s.injectEnabled!==false && s.timeEnabled!==false;
    const selected=s.dateMode || 'notice';
    const raw=state?.storyDate;
    const date=state?.storyDateLabel || (state?.dateEstimated && /^\d{4}-\d{2}-\d{2}$/.test(raw || '') ? `${+raw.slice(5,7)}月${+raw.slice(8,10)}日` : raw);
    const content=[date,state?.storyTime].filter(Boolean).join(' ');
    const provisional=state?.dateMode!=='manual' && state?.dateEstimated===true
        && ['month','season','unknown'].includes(state.storyDatePrecision);
    // Keep the calendar usable without asserting that a generated day is a story fact.
    const line=provisional && content
        ? (template===DEFAULT_DATE_TEMPLATE ? `日期参考：${content}。以正文中的日期和节日为准。`
            : `仅在正文没有明确日期或节日时参考：${render(template,content)}`)
        : render(template,content);
    return {template,defaultTemplate:DEFAULT_DATE_TEMPLATE,
        actual:enabled && selected===mode && mode!=='player' && mode!=='off' ? line : '',
        example:mode==='off' ? '已关闭剧情日发送。' : mode==='player' ? '仅玩家查看，不发送提示词。' : render(template,'2025-03-10')};
}
