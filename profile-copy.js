// 潮汐月信：双人档案的默认文案（纯数据，零依赖）。
// 自定义周期是可自由修改的架空阶段，不对应现实生理；描述只写状态，不规定谁该做什么。
const freezeStages = stages => Object.freeze(stages.map(s => Object.freeze({ ...s })));

export const SPECIAL_PRESETS = Object.freeze({
    custom: Object.freeze({ stages: freezeStages([
        { name: '活跃期', days: 5, description: '状态有些起伏，比平时更在意身边的动静。' },
        { name: '平稳期', days: 25, description: '状态平稳，和平常一样。' },
    ]) }),
});

// 角色档案“告诉角色”的默认模板：写的是角色自己的状态与感受，不替玩家决定，也不把玩家的身体状态算到角色头上
export const CHARACTER_TEMPLATES = Object.freeze({
    notice: '{内容}',
    care: '{内容}。角色可按自己的感受自然流露，避免生硬重复。',
    custom: '',
});

// 角色怀孕时“谁先发现”的默认句：self=角色本人，partner=玩家；只写发现的契机，不替玩家写反应
export const CHARACTER_DISCOVERY_TEXTS = Object.freeze({
    self: '晨起又一阵恶心，掐着日子一算，角色自己先起了疑心',
    partner: '角色最近饭量变了、闻到某些气味就皱眉，这些变化留给玩家先察觉',
    friend: '相熟的朋友见角色最近总犯困、口味也变了，半开玩笑地点破',
    accident: '一次意外的不适或诊脉、检查，旁人先一步知道了结果',
});
