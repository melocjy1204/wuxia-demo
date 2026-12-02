import type { ComboDef, EnemyDef, ManualDef, RouteRowDef, School, Phase, Style, StageDef, RealtimeConfig, SlotDef, SlotType } from './types';

export const DATA: {
  manuals: ManualDef[];
  combos: ComboDef[];
  enemies: Record<string, EnemyDef>;
  stages: Record<string, StageDef>;
  realtime: RealtimeConfig;
  /** 套路栏：6 招式 + 1 内功 + 1 轻功（unlocked 以后用点数解锁，demo 全开） */
  slots: SlotDef[];
  chapter: {
    name: string;
    /** 路线（≈ Dwarves 每步三张战斗卡 + 固定 Raid Boss）：前几行玩家自选，最后一行固定为终局首领 */
    route: RouteRowDef[];
    /** 精英节点：把副本第一波杂兵换成这一波精英（多一次战后三选一） */
    eliteWave: { enemies: string[]; title: string };
    /** 选中流派后，每张卡先从该派秘籍里抽的概率（其余照常全池抽） */
    schoolPull: number;
    /** 生成节点流派时保持当前流派的概率（≈ GetBattleBiome 50%） */
    keepSchoolChance: number;
    restHeal: number;
    /** 奇遇顺带回复的气血比例（比客栈少，但多一次三选一） */
    eventHeal: number;
    rewards: {
      start: { gold: number; picks: number; rarity_bonus: number };
      minion: { gold: number };
      elite: { gold: number; picks: number; rarity_bonus: number };
      /** draws：关底奖励连续三选一的次数 */
      boss: { gold: number; picks: number; rarity_bonus: number; draws: number };
      event: { gold: number; picks: number; rarity_bonus: number };
    };
  };
  schools: Record<School, { name: string; tag: string; desc: string; color: string }>;
  labels: {
    phase: Record<Phase, string>;
    style: Record<Style, string>;
    rarity: Record<string, string>;
    slot: Record<SlotType, string>;
    intent: Record<string, string>;
  };
  /** 藏经阁（三选一商店）参数：结构对齐 Dwarves 商店，金额按本局银两缩放 */
  shop: {
    startGold: number;
    maxLevel: number;
    rerollBase: number;
    rerollPerWin: number;
    trueFormBase: number;
    trueFormPerLevel: number;
    trueFormCap: number;
  };
} = {
  manuals: [
    { id: 'tuna', name: '吐纳诀', phase: 'art', style: 'inner', slot: 'move', school: 'nei', heavy: false, cost: 0, rarity: 1, effects: [{ op: 'qi', value: 3 }], desc: '回复 3 点内力。', windup: 260, recover: 140, range: 0, knock: 0 },
    { id: 'jinzhong', name: '金钟罩', phase: 'art', style: 'inner', slot: 'move', school: 'gang', heavy: false, cost: 2, rarity: 1, effects: [{ op: 'shield', value: 8 }], desc: '获得 8 点护体。', windup: 300, recover: 160, range: 0, knock: 0 },
    { id: 'ningshen', name: '凝神诀', phase: 'art', style: 'inner', slot: 'move', school: 'ling', heavy: false, cost: 1, rarity: 2, effects: [{ op: 'focus', mult: 1.5 }], desc: '下一个招式伤害享受凝神（功力 +50%）。', windup: 220, recover: 120, range: 0, knock: 0 },
    { id: 'luohan', name: '罗汉拳', phase: 'opener', style: 'fist', slot: 'move', school: 'gang', starter: true, heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 6 }, { op: 'status', status: 'poxian', value: 1, when: 'opener' }], desc: '造成 6 伤害。起手：施加 1 层破绽。', windup: 140, recover: 240, range: 120, knock: 140 },
    { id: 'yiyang', name: '一阳指', phase: 'opener', style: 'finger', slot: 'move', school: 'ling', starter: true, heavy: false, cost: 1, rarity: 2, effects: [{ op: 'damage', value: 3 }, { op: 'status', status: 'dianxue', value: 1 }, { op: 'damage', value: 3, when: 'opener' }], desc: '造成 3 伤害并点穴。起手：再造成 3 伤害。', windup: 120, recover: 240, range: 220, knock: 60 },
    { id: 'chansi', name: '缠丝手', phase: 'opener', style: 'palm', slot: 'move', school: 'gang', starter: true, heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 3 }, { op: 'status', status: 'poxian', value: 2 }, { op: 'status', status: 'poxian', value: 1, when: 'opener' }], desc: '造成 3 伤害，施加 2 层破绽。起手：额外 1 层。', windup: 160, recover: 240, range: 120, knock: 60 },
    { id: 'lianhuan', name: '连环腿', phase: 'link', style: 'leg', slot: 'move', school: 'gang', starter: true, heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 3, hits: 2, target: 'all' }], desc: '横扫：2 段 3 伤害，每段打到全体敌人（每段 +1 连击）。', windup: 150, recover: 260, range: 150, knock: 160 },
    { id: 'youlong', name: '游龙掌', phase: 'link', style: 'palm', slot: 'move', school: 'gang', heavy: false, cost: 2, rarity: 2, effects: [{ op: 'combo', value: 1, when: { target_has: 'poxian' } }, { op: 'damage', value: 7 }], desc: '造成 7 伤害。敌人有破绽时先额外 +1 连击（不消耗破绽）。', windup: 170, recover: 260, range: 130, knock: 240 },
    { id: 'huifeng', name: '回风剑', phase: 'link', style: 'sword', slot: 'move', school: 'ling', heavy: false, cost: 2, rarity: 2, effects: [{ op: 'damage', value: 5 }, { op: 'status', status: 'poxian', value: 1 }, { op: 'damage', value: 5, when: { combo_gte: 2 } }], desc: '造成 5 伤害并施加 1 层破绽。连击≥2 时再出一剑 5 伤害。', windup: 150, recover: 240, range: 160, knock: 120 },
    { id: 'kaishan', name: '开山掌', phase: 'finisher', style: 'palm', slot: 'move', school: 'gang', heavy: true, cost: 3, rarity: 2, effects: [{ op: 'damage', value: 10, per_combo: 3 }], desc: '重击。造成 10 + 3×连击 伤害。', windup: 340, recover: 380, range: 140, knock: 560 },
    { id: 'duoming', name: '夺命一剑', phase: 'finisher', style: 'sword', slot: 'move', school: 'ling', heavy: true, cost: 3, rarity: 3, effects: [{ op: 'damage', value: 8, crit_bonus: 0.3, crit_per_combo: 0.1 }], desc: '重击。造成 8 伤害，暴击率 +30%，每层连击再 +10%。', windup: 320, recover: 360, range: 170, knock: 400 },
    { id: 'huagong', name: '化功指', phase: 'finisher', style: 'finger', slot: 'move', school: 'ling', heavy: false, cost: 2, rarity: 3, effects: [{ op: 'damage', value: 4 }, { op: 'qi_per_combo', value: 1 }, { op: 'heal', value: 0, per_combo: 2 }], desc: '造成 4 伤害，每层连击回复 1 内力、2 生命。', windup: 160, recover: 260, range: 200, knock: 80 },
    // —— 内功（被动，放内功槽） ——
    { id: 'yijin', name: '易筋经', phase: 'art', style: 'inner', slot: 'neigong', school: 'nei', heavy: false, cost: 0, rarity: 1, effects: [], passive: { maxQi: 3, qiRegen: 0.3 }, desc: '内功。内力上限 +3，回气速度 +30%。', windup: 0, recover: 0, range: 0, knock: 0 },
    { id: 'jiuyang', name: '九阳神功', phase: 'art', style: 'inner', slot: 'neigong', school: 'nei', heavy: false, cost: 0, rarity: 2, effects: [], passive: { maxHp: 12, shieldEvery: 6, shieldValue: 5 }, desc: '内功。副本内气血上限 +12；每 6 秒自生 5 点护体。', windup: 0, recover: 0, range: 0, knock: 0 },
    { id: 'zixia', name: '紫霞功', phase: 'art', style: 'inner', slot: 'neigong', school: 'nei', heavy: false, cost: 0, rarity: 3, effects: [], passive: { crit: 0.15, critMult: 0.5 }, desc: '内功。暴击率 +15%，暴击伤害 ×2.5。', windup: 0, recover: 0, range: 0, knock: 0 },
    // —— 轻功（移动与闪避，放轻功槽） ——
    { id: 'caoshang', name: '草上飞', phase: 'art', style: 'light', slot: 'qinggong', school: 'nei', heavy: false, cost: 0, rarity: 1, effects: [], passive: { speed: 0.3, dash: true }, desc: '轻功。跑速 +30%；接敌时突进，第一招前摇减半。', windup: 0, recover: 0, range: 0, knock: 0 },
    { id: 'tiyun', name: '梯云纵', phase: 'art', style: 'light', slot: 'qinggong', school: 'nei', heavy: false, cost: 0, rarity: 2, effects: [], passive: { dodge: 0.2, speed: 0.1 }, desc: '轻功。20% 闪避敌方攻击；跑速 +10%。', windup: 0, recover: 0, range: 0, knock: 0 },
    { id: 'lingbo', name: '凌波微步', phase: 'art', style: 'light', slot: 'qinggong', school: 'ling', heavy: false, cost: 0, rarity: 3, effects: [], passive: { dodge: 0.15, dodgeQi: 2, speed: 0.15 }, desc: '轻功。15% 闪避，闪避成功回 2 内力；跑速 +15%。', windup: 0, recover: 0, range: 0, knock: 0 },
  ],
  combos: [
    { id: 'kanglong', name: '亢龙有悔', type: 'sequence', sequence: ['chansi', 'youlong', 'kaishan'], effects: [{ op: 'true_damage', value: 30 }], hint: '掌力层层递进，缠、游、开，三掌如龙……', desc: '缠丝手→游龙掌→开山掌：追加 30 点真实伤害。' },
    { id: 'pojian', name: '独孤九剑·破剑式', type: 'sequence', sequence: ['huifeng', 'ningshen', 'duoming'], effects: [{ op: 'damage', value: 3, hits: 9 }], hint: '剑势回旋之后凝神一瞬，方可夺命。', desc: '回风剑→凝神诀→夺命一剑：追加 9 段 3 伤害（不暴击、不加连击）。' },
    { id: 'fumo', name: '金刚伏魔', type: 'sequence', sequence: ['luohan', 'jinzhong', 'kaishan'], effects: [{ op: 'shield_from_last_damage', ratio: 0.5 }, { op: 'status', status: 'dianxue', value: 1 }], hint: '拳出罗汉，身披金钟，一掌开山。', desc: '罗汉拳→金钟罩→开山掌：获得开山掌伤害 50% 的护体，并点穴敌人。' },
    { id: 'xianglong', name: '降龙十八掌', type: 'meter', quotas: { chansi: 2, youlong: 2 }, release: 'kaishan', effects: [{ op: 'true_damage', value: 36, target: 'all' }], hint: '缠丝积势，游龙运劲，开山一掌降龙出。', desc: '同一副本内成功打出缠丝手、游龙掌各 2 次后气槽充满（跨波次保留）；充满后下一次成功打出开山掌触发，对全体敌人追加 36 点真实伤害并清槽（可再充）。不要求同一回合或顺序。' }
  ],
  enemies: {
    // —— 小怪 ——
    bandit: { name: '山贼', hp: 22, rt: { interval: 2.0, windup: 0.45, range: 105, speed: 170, mass: 1, bounty: 3 }, intents: [{ type: 'attack', value: 7 }, { type: 'attack', value: 9 }] },
    swordsman: { name: '游方刀客', hp: 28, rt: { interval: 2.1, windup: 0.4, range: 120, speed: 190, mass: 1, bounty: 3 }, intents: [{ type: 'attack', value: 8 }, { type: 'charge' }, { type: 'attack', value: 8 }] },
    guard: { name: '铁甲护卫', hp: 34, rt: { interval: 2.4, windup: 0.55, range: 115, speed: 130, mass: 1.6, armor: 25, bounty: 4 }, intents: [{ type: 'defend', value: 8 }, { type: 'attack', value: 10 }] },
    witch: { name: '毒娘子', hp: 26, rt: { interval: 2.2, windup: 0.5, range: 150, speed: 160, mass: 0.9, bounty: 3 }, intents: [{ type: 'drain', value: 3 }, { type: 'attack', value: 9 }] },
    // —— 精英 ——
    elite_blade: { name: '快刀浪子', hp: 52, rt: { interval: 1.6, windup: 0.35, range: 125, speed: 210, mass: 1.2, bounty: 15 }, elite: true, intents: [{ type: 'attack', value: 9 }, { type: 'attack', value: 9 }, { type: 'charge' }, { type: 'attack', value: 8 }] },
    elite_monk: { name: '少林叛僧', hp: 64, rt: { interval: 2.0, windup: 0.5, range: 125, speed: 150, mass: 1.8, armor: 30, bounty: 15 }, elite: true, intents: [{ type: 'defend', value: 12 }, { type: 'attack', value: 11 }, { type: 'charge' }, { type: 'attack', value: 10 }] },
    twin_black: {
      name: '黑煞', hp: 44, rt: { interval: 1.8, windup: 0.4, range: 125, speed: 190, mass: 1.3, bounty: 13 }, elite: true,
      intents: [{ type: 'attack', value: 9 }, { type: 'attack', value: 11 }],
      phases: [{ when: { allyDown: true }, name: '独煞·狂', shout: '见同伴倒下，双目赤红！', intents: [{ type: 'charge' }, { type: 'attack', value: 13 }, { type: 'attack', value: 11 }] }]
    },
    twin_white: {
      name: '白煞', hp: 44, rt: { interval: 2.0, windup: 0.45, range: 140, speed: 180, mass: 1.3, bounty: 13 }, elite: true,
      intents: [{ type: 'drain', value: 3 }, { type: 'defend', value: 10 }, { type: 'attack', value: 9 }],
      phases: [{ when: { allyDown: true }, name: '独煞·怨', shout: '长啸一声，内劲暴涨！', intents: [{ type: 'drain', value: 4 }, { type: 'attack', value: 13 }] }]
    },
    // —— 关底首领 ——
    boss_tiger: {
      name: '独眼虎', hp: 80, rt: { interval: 2.0, windup: 0.6, range: 140, speed: 150, mass: 2.5, armor: 15, bounty: 25 }, boss: true,
      intents: [{ type: 'attack', value: 10 }, { type: 'defend', value: 10 }, { type: 'attack', value: 13 }],
      phases: [{ when: { hpBelow: 0.5 }, name: '困兽之斗', shout: '独目血红，困兽犹斗！', shield: 10, intents: [{ type: 'charge' }, { type: 'attack', value: 12 }, { type: 'attack', value: 10 }] }]
    },
    boss_jindao: {
      name: '金刀寨主', hp: 210, rt: { interval: 2.0, windup: 0.65, range: 150, speed: 140, mass: 3.2, armor: 30, bounty: 25 }, boss: true,
      intents: [{ type: 'attack', value: 12 }, { type: 'defend', value: 15 }, { type: 'charge' }, { type: 'attack', value: 14 }],
      phases: [{ when: { hpBelow: 0.5 }, name: '金刀狂舞', shout: '撕去外袍，金刀狂舞！', shield: 20, intents: [{ type: 'drain', value: 4 }, { type: 'attack', value: 15 }, { type: 'charge' }, { type: 'attack', value: 17 }] }]
    }
  },
  stages: {
    dukou: {
      id: 'dukou', name: '渡口荒道', sub: '黄河古渡，山贼拦路', length: 4300,
      events: [
        { type: 'pickup', x: 600, kind: 'silver', value: 6 },
        { type: 'wave', x: 1350, kind: 'minion', enemies: ['bandit'] },
        { type: 'wave', x: 2150, kind: 'minion', enemies: ['bandit', 'bandit'] },
        { type: 'pickup', x: 2150, kind: 'pill', value: 8 },
        { type: 'wave', x: 2950, kind: 'elite', enemies: ['elite_blade'], title: '精英 · 快刀浪子' },
        { type: 'wave', x: 3800, kind: 'boss', enemies: ['boss_tiger'], title: '关底 · 独眼虎' }
      ]
    },
    luwei: {
      id: 'luwei', name: '芦苇荡', sub: '芦花深处，杀机暗藏', length: 4500,
      events: [
        { type: 'wave', x: 1250, kind: 'minion', enemies: ['witch', 'bandit'] },
        { type: 'pickup', x: 1200, kind: 'silver', value: 6 },
        { type: 'wave', x: 2050, kind: 'elite', enemies: ['elite_monk'], title: '精英 · 少林叛僧' },
        { type: 'pickup', x: 2150, kind: 'pill', value: 10 },
        { type: 'wave', x: 2950, kind: 'minion', enemies: ['guard', 'swordsman'] },
        { type: 'wave', x: 3950, kind: 'boss', enemies: ['twin_black', 'twin_white'], title: '关底 · 黑白双煞' }
      ]
    },
    songlin: {
      id: 'songlin', name: '松林古道', sub: '松涛如海，刀客潜行', theme: 'luwei', length: 4300,
      events: [
        { type: 'pickup', x: 600, kind: 'silver', value: 6 },
        { type: 'wave', x: 1350, kind: 'minion', enemies: ['swordsman'] },
        { type: 'wave', x: 2150, kind: 'minion', enemies: ['bandit', 'bandit'] },
        { type: 'pickup', x: 2150, kind: 'pill', value: 8 },
        { type: 'wave', x: 2950, kind: 'elite', enemies: ['elite_blade'], title: '精英 · 快刀浪子' },
        { type: 'wave', x: 3800, kind: 'boss', enemies: ['boss_tiger'], title: '关底 · 独眼虎' }
      ]
    },
    shanmen: {
      id: 'shanmen', name: '荒寺山门', sub: '古寺荒废，护卫守门', theme: 'jindao', length: 4300,
      events: [
        { type: 'pickup', x: 600, kind: 'pill', value: 6 },
        { type: 'wave', x: 1350, kind: 'minion', enemies: ['bandit'] },
        { type: 'wave', x: 2150, kind: 'minion', enemies: ['bandit', 'witch'] },
        { type: 'pickup', x: 2150, kind: 'silver', value: 8 },
        { type: 'wave', x: 2950, kind: 'elite', enemies: ['elite_blade'], title: '精英 · 快刀浪子' },
        { type: 'wave', x: 3800, kind: 'boss', enemies: ['boss_tiger'], title: '关底 · 独眼虎' }
      ]
    },
    xuanya: {
      id: 'xuanya', name: '断崖栈道', sub: '栈道悬空，叛僧拦路', theme: 'dukou', length: 4500,
      events: [
        { type: 'wave', x: 1250, kind: 'minion', enemies: ['bandit', 'bandit'] },
        { type: 'pickup', x: 1200, kind: 'silver', value: 6 },
        { type: 'wave', x: 2050, kind: 'elite', enemies: ['elite_monk'], title: '精英 · 少林叛僧' },
        { type: 'pickup', x: 2150, kind: 'pill', value: 10 },
        { type: 'wave', x: 2950, kind: 'minion', enemies: ['guard', 'bandit'] },
        { type: 'wave', x: 3950, kind: 'boss', enemies: ['twin_black', 'twin_white'], title: '关底 · 黑白双煞' }
      ]
    },
    heishui: {
      id: 'heishui', name: '黑水泽', sub: '毒雾弥漫，双煞潜伏', theme: 'luwei', length: 4500,
      events: [
        { type: 'wave', x: 1250, kind: 'minion', enemies: ['witch', 'bandit'] },
        { type: 'pickup', x: 1200, kind: 'pill', value: 8 },
        { type: 'wave', x: 2050, kind: 'elite', enemies: ['elite_monk'], title: '精英 · 少林叛僧' },
        { type: 'pickup', x: 2150, kind: 'silver', value: 8 },
        { type: 'wave', x: 2950, kind: 'minion', enemies: ['swordsman', 'bandit'] },
        { type: 'wave', x: 3950, kind: 'boss', enemies: ['twin_black', 'twin_white'], title: '关底 · 黑白双煞' }
      ]
    },
    jindao: {
      id: 'jindao', name: '金刀寨', sub: '寨门高悬，金刀坐镇', length: 4700,
      events: [
        { type: 'wave', x: 1250, kind: 'minion', enemies: ['guard', 'bandit', 'bandit'] },
        { type: 'pickup', x: 1300, kind: 'pill', value: 8 },
        { type: 'wave', x: 2150, kind: 'minion', enemies: ['witch', 'swordsman'] },
        { type: 'pickup', x: 2250, kind: 'silver', value: 8 },
        { type: 'wave', x: 3050, kind: 'minion', enemies: ['guard', 'witch'] },
        { type: 'wave', x: 4150, kind: 'boss', enemies: ['boss_jindao'], title: '关底 · 金刀寨主' }
      ]
    }
  },
  slots: [
    { type: 'move', unlocked: true },
    { type: 'move', unlocked: true },
    { type: 'move', unlocked: true },
    { type: 'move', unlocked: true },
    { type: 'move', unlocked: true },
    { type: 'move', unlocked: true },
    { type: 'neigong', unlocked: true },
    { type: 'qinggong', unlocked: true }
  ],
  realtime: {
    hz: 60,
    tick: 0.1,
    heroSpeed: 330,
    heroAccel: 1500,
    heroDecel: 2600,
    heroMass: 1.2,
    heroRange: 130,
    startQi: 6,
    qiRegenTick: 0.13,
    critRate: 0.1,
    critMult: 2,
    comboWindow: 2.4,
    stageHeal: 0.22,
    comboDmgPerStack: 0.05,
    comboDmgCap: 1,
    hitCancel: 0.6,
    staggerTime: 0.5,
    shieldDuration: 6,
    focusDuration: 6,
    poxianDuration: 8,
    poxianPerStack: 0.25,
    poxianCap: 1.5,
    dianxueDuration: 1.8,
    bossResist: 0.3,
    executeStacks: 3,
    executeHp: 0.25,
    aggroRange: 640,
    engageRange: 380,
    stopDist: 92,
    allySpacing: 62,
    friction: 9,
    enrageAfter: 40,
    enrageEvery: 5,
    enrageStep: 0.1,
    juexueTime: 0.5,
    bossIntro: 2.4,
    phaseRoar: 0.6,
    bulletTime: 1.2,
    enemyDmgScale: 1.15
  },
  chapter: {
    name: '风陵渡',
    route: [
      { choices: 3, kinds: ['fight', 'fight', 'fight'], stages: ['dukou', 'songlin', 'shanmen'] },
      { choices: 3, kinds: ['fight', 'elite', 'fight'], stages: ['luwei', 'xuanya', 'heishui'] },
      { choices: 2, kinds: ['rest', 'event'] },
      { choices: 1, kinds: ['boss'], stages: ['jindao'] }
    ],
    eliteWave: { enemies: ['elite_blade'], title: '精英 · 拦路快刀' },
    schoolPull: 0.45,
    keepSchoolChance: 0.5,
    restHeal: 0.4,
    eventHeal: 0.15,
    rewards: {
      start: { gold: 0, picks: 3, rarity_bonus: 0 },
      minion: { gold: 4 },
      elite: { gold: 15, picks: 3, rarity_bonus: 1 },
      boss: { gold: 25, picks: 3, rarity_bonus: 2, draws: 2 },
      event: { gold: 8, picks: 3, rarity_bonus: 1 }
    }
  },
  schools: {
    gang: { name: '少林', tag: '刚猛', desc: '拳掌腿、金钟罩：硬桥硬马', color: '#f59e0b' },
    ling: { name: '华山', tag: '剑指', desc: '剑法指法、凝神：快准狠（多为良品以上，藏经阁等级越高越容易出）', color: '#38bdf8' },
    nei: { name: '武当', tag: '内修', desc: '内功心法、轻功：绵长回气', color: '#a78bfa' }
  },
  labels: {
    phase: { opener: '起手', link: '承接', finisher: '收招', art: '心法' },
    style: { fist: '拳', palm: '掌', sword: '剑', finger: '指', leg: '腿', inner: '内功', light: '轻功' },
    rarity: { '1': '凡品', '2': '良品', '3': '上品' },
    slot: { move: '招式', neigong: '内功', qinggong: '轻功' },
    intent: { attack: '攻击', defend: '防御', charge: '蓄力', drain: '削内力' }
  },
  shop: {
    startGold: 16,
    maxLevel: 6,
    // ≈ MainManager.GetCurrentRerollCosts：14+2×(level−1)，底数按局内经济缩小为 8
    rerollBase: 8,
    rerollPerWin: 2,
    // 藏经阁等级提高真传出现率（独立掷骰，与品阶分开）
    trueFormBase: 0.06,
    trueFormPerLevel: 0.08,
    trueFormCap: 0.45
  }
};

export const MANUAL_MAP: Record<string, ManualDef> = Object.fromEntries(
  DATA.manuals.map((m) => [m.id, m])
);

export const COMBO_MAP: Record<string, ComboDef> = Object.fromEntries(
  DATA.combos.map((c) => [c.id, c])
);

export const STYLE_EMOJI: Record<Style, string> = {
  fist: '👊',
  palm: '🖐️',
  sword: '⚔️',
  finger: '👆',
  leg: '🦵',
  inner: '☯️',
  light: '🪶'
};

export const ENEMY_EMOJI: Record<string, string> = {
  bandit: '🥷',
  swordsman: '🗡️',
  guard: '🛡️',
  witch: '🐍',
  elite_blade: '🔪',
  elite_monk: '📿',
  twin_black: '🌑',
  twin_white: '🌕',
  boss_tiger: '🐯',
  boss_jindao: '👑'
};
