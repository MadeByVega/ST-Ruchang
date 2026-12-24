// 潮汐月信：双人档案的默认文案（纯数据，零依赖）。
// 自定义周期是可自由修改的架空阶段，不对应现实生理；描述只写状态，不规定谁该做什么。
const freezeStages = stages => Object.freeze(stages.map(s => Object.freeze({ ...s })));

export const SPECIAL_PRESETS = Object.freeze({
    custom: Object.freeze({ stages: freezeStages([
        { name: '活跃期', days: 5, description: '状态有些起伏，比平时更在意身边的动静。', fertile: true },
        { name: '平稳期', days: 25, description: '状态平稳，和平常一样。' },
    ]) }),
});

// ABO 预设（仅进阶模式的“ABO”周期类型）：首阶段是特殊期，恢复期、平稳期依次接上，合计为一轮。
// intensity 是简短强度，description 只写当下的身体与情绪，可自由修改；身份与性别无关，Beta 没有特殊周期
export const ABO_PRESETS = Object.freeze({
    alpha: Object.freeze({ stages: freezeStages([
        { name: '易感期', days: 7, intensity: '强烈', description: '信息素浓烈外溢，体温偏高，情绪起伏大，占有欲和不安感都比平时明显。' },
        { name: '恢复期', days: 5, intensity: '减弱', description: '信息素慢慢收敛，身体还有些乏，情绪逐渐平复。' },
        { name: '平稳期', days: 168, intensity: '平稳', description: '信息素平稳，状态和平常一样。' },
    ]) }),
    omega: Object.freeze({ stages: freezeStages([
        { name: '发情期', days: 5, intensity: '强烈', description: '体温升高，信息素甜而浓，身体发软、心跳偏快，对气味格外敏感，情绪容易起伏。' },
        { name: '恢复期', days: 3, intensity: '减弱', description: '热度退去，身体倦怠，想多休息，对气味仍有些敏感。' },
        { name: '平稳期', days: 22, intensity: '平稳', description: '信息素平稳，状态和平常一样。' },
    ]) }),
    beta: Object.freeze({ stages: freezeStages([]) }),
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
