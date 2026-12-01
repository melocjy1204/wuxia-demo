import type { ComboDef, EnemyDef, ManualDef, ChapterNodeDef, Phase, Style, StageDef } from './types';

export const DATA: {
  manuals: ManualDef[];
  combos: ComboDef[];
  enemies: Record<string, EnemyDef>;
  stages: Record<string, StageDef>;
  chapter: {
    name: string;
    nodes: ChapterNodeDef[];
    rewards: {
      minion: { gold: number };
      elite: { gold: number; picks: number; rarity_bonus: number };
      boss: { gold: number; picks: number; rarity_bonus: number; slot: number };
    };
  };
  labels: {
    phase: Record<Phase, string>;
    style: Record<Style, string>;
    rarity: Record<string, string>;
    intent: Record<string, string>;
  };
} = {
  manuals: [
    { id: 'tuna', name: '吐纳诀', phase: 'art', style: 'inner', heavy: false, cost: 0, rarity: 1, effects: [{ op: 'qi', value: 3 }], desc: '回复 3 点内力。' },
    { id: 'jinzhong', name: '金钟罩', phase: 'art', style: 'inner', heavy: false, cost: 2, rarity: 1, effects: [{ op: 'shield', value: 8 }], desc: '获得 8 点护体。' },
    { id: 'ningshen', name: '凝神诀', phase: 'art', style: 'inner', heavy: false, cost: 1, rarity: 2, effects: [{ op: 'focus', mult: 1.5 }], desc: '下一个招式伤害享受凝神（功力 +50%）。' },
    { id: 'luohan', name: '罗汉拳', phase: 'opener', style: 'fist', heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 6 }, { op: 'status', status: 'poxian', value: 1, when: 'opener' }], desc: '造成 6 伤害。起手：施加 1 层破绽。' },
    { id: 'yiyang', name: '一阳指', phase: 'opener', style: 'finger', heavy: false, cost: 2, rarity: 2, effects: [{ op: 'damage', value: 3 }, { op: 'status', status: 'dianxue', value: 1 }, { op: 'damage', value: 3, when: 'opener' }], desc: '造成 3 伤害并点穴。起手：再造成 3 伤害。' },
    { id: 'chansi', name: '缠丝手', phase: 'opener', style: 'palm', heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 3 }, { op: 'status', status: 'poxian', value: 2 }, { op: 'status', status: 'poxian', value: 1, when: 'opener' }], desc: '造成 3 伤害，施加 2 层破绽。起手：额外 1 层。' },
    { id: 'lianhuan', name: '连环腿', phase: 'link', style: 'leg', heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 3, hits: 2, target: 'all' }], desc: '横扫：2 段 3 伤害，每段打到全体敌人（每段 +1 连击）。' },
    { id: 'youlong', name: '游龙掌', phase: 'link', style: 'palm', heavy: false, cost: 2, rarity: 2, effects: [{ op: 'combo', value: 1, when: { target_has: 'poxian' } }, { op: 'damage', value: 7 }], desc: '造成 7 伤害。敌人有破绽时先额外 +1 连击（不消耗破绽）。' },
    { id: 'huifeng', name: '回风剑', phase: 'link', style: 'sword', heavy: false, cost: 2, rarity: 2, effects: [{ op: 'damage', value: 5 }, { op: 'status', status: 'poxian', value: 1 }, { op: 'damage', value: 5, when: { combo_gte: 2 } }], desc: '造成 5 伤害并施加 1 层破绽。连击≥2 时再出一剑 5 伤害。' },
    { id: 'kaishan', name: '开山掌', phase: 'finisher', style: 'palm', heavy: true, cost: 3, rarity: 2, effects: [{ op: 'damage', value: 10, per_combo: 3 }], desc: '重击。造成 10 + 3×连击 伤害。' },
    { id: 'duoming', name: '夺命一剑', phase: 'finisher', style: 'sword', heavy: true, cost: 3, rarity: 3, effects: [{ op: 'damage', value: 8, crit_bonus: 0.3, crit_per_combo: 0.1 }], desc: '重击。造成 8 伤害，暴击率 +30%，每层连击再 +10%。' },
    { id: 'huagong', name: '化功指', phase: 'finisher', style: 'finger', heavy: false, cost: 2, rarity: 3, effects: [{ op: 'damage', value: 4 }, { op: 'qi_per_combo', value: 1 }, { op: 'heal', value: 0, per_combo: 2 }], desc: '造成 4 伤害，每层连击回复 1 内力、2 生命。' }
  ],
  combos: [
    { id: 'kanglong', name: '亢龙有悔', type: 'sequence', sequence: ['chansi', 'youlong', 'kaishan'], effects: [{ op: 'true_damage', value: 18 }], hint: '掌力层层递进，缠、游、开，三掌如龙……', desc: '缠丝手→游龙掌→开山掌：追加 18 点真实伤害。' },
    { id: 'pojian', name: '独孤九剑·破剑式', type: 'sequence', sequence: ['huifeng', 'ningshen', 'duoming'], effects: [{ op: 'damage', value: 2, hits: 9 }], hint: '剑势回旋之后凝神一瞬，方可夺命。', desc: '回风剑→凝神诀→夺命一剑：追加 9 段 2 伤害（不暴击、不加连击）。' },
    { id: 'fumo', name: '金刚伏魔', type: 'sequence', sequence: ['luohan', 'jinzhong', 'kaishan'], effects: [{ op: 'shield_from_last_damage', ratio: 0.5 }, { op: 'status', status: 'dianxue', value: 1 }], hint: '拳出罗汉，身披金钟，一掌开山。', desc: '罗汉拳→金钟罩→开山掌：获得开山掌伤害 50% 的护体，并点穴敌人。' },
    { id: 'xianglong', name: '降龙十八掌', type: 'meter', quotas: { chansi: 2, youlong: 2 }, release: 'kaishan', effects: [{ op: 'true_damage', value: 24, target: 'all' }], hint: '缠丝积势，游龙运劲，开山一掌降龙出。', desc: '同一副本内成功打出缠丝手、游龙掌各 2 次后气槽充满（跨波次保留）；充满后下一次成功打出开山掌触发，对全体敌人追加 24 点真实伤害并清槽（可再充）。不要求同一回合或顺序。' }
  ],
  enemies: {
    // —— 小怪 ——
    bandit: { name: '山贼', hp: 22, intents: [{ type: 'attack', value: 7 }, { type: 'attack', value: 9 }] },
    swordsman: { name: '游方刀客', hp: 28, intents: [{ type: 'attack', value: 8 }, { type: 'charge' }, { type: 'attack', value: 8 }] },
    guard: { name: '铁甲护卫', hp: 34, intents: [{ type: 'defend', value: 8 }, { type: 'attack', value: 10 }] },
    witch: { name: '毒娘子', hp: 26, intents: [{ type: 'drain', value: 3 }, { type: 'attack', value: 9 }] },
    // —— 精英 ——
    elite_blade: { name: '快刀浪子', hp: 52, elite: true, intents: [{ type: 'attack', value: 9 }, { type: 'attack', value: 9 }, { type: 'charge' }, { type: 'attack', value: 8 }] },
    elite_monk: { name: '少林叛僧', hp: 64, elite: true, intents: [{ type: 'defend', value: 12 }, { type: 'attack', value: 11 }, { type: 'charge' }, { type: 'attack', value: 10 }] },
    twin_black: {
      name: '黑煞', hp: 44, elite: true,
      intents: [{ type: 'attack', value: 9 }, { type: 'attack', value: 11 }],
      phases: [{ when: { allyDown: true }, name: '独煞·狂', shout: '见同伴倒下，双目赤红！', intents: [{ type: 'charge' }, { type: 'attack', value: 13 }, { type: 'attack', value: 11 }] }]
    },
    twin_white: {
      name: '白煞', hp: 44, elite: true,
      intents: [{ type: 'drain', value: 3 }, { type: 'defend', value: 10 }, { type: 'attack', value: 9 }],
      phases: [{ when: { allyDown: true }, name: '独煞·怨', shout: '长啸一声，内劲暴涨！', intents: [{ type: 'drain', value: 4 }, { type: 'attack', value: 13 }] }]
    },
    // —— 关底首领 ——
    boss_tiger: {
      name: '独眼虎', hp: 80, boss: true,
      intents: [{ type: 'attack', value: 10 }, { type: 'defend', value: 10 }, { type: 'attack', value: 13 }],
      phases: [{ when: { hpBelow: 0.5 }, name: '困兽之斗', shout: '独目血红，困兽犹斗！', shield: 10, intents: [{ type: 'charge' }, { type: 'attack', value: 12 }, { type: 'attack', value: 10 }] }]
    },
    boss_jindao: {
      name: '金刀寨主', hp: 210, boss: true,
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
  chapter: {
    name: '风陵渡',
    nodes: [
      { kind: 'stage', stage: 'dukou' },
      { kind: 'stage', stage: 'luwei' },
      { kind: 'rest' },
      { kind: 'stage', stage: 'jindao' }
    ],
    rewards: {
      minion: { gold: 4 },
      elite: { gold: 15, picks: 3, rarity_bonus: 1 },
      boss: { gold: 25, picks: 3, rarity_bonus: 2, slot: 1 }
    }
  },
  labels: {
    phase: { opener: '起手', link: '承接', finisher: '收招', art: '心法' },
    style: { fist: '拳', palm: '掌', sword: '剑', finger: '指', leg: '腿', inner: '内功' },
    rarity: { '1': '凡品', '2': '良品', '3': '上品' },
    intent: { attack: '攻击', defend: '防御', charge: '蓄力', drain: '削内力' }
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
  inner: '☯️'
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
