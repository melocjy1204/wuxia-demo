import type { ComboDef, EnemyDef, ManualDef, ChapterNodeDef, Rarity, Phase, Style } from './types';

export const DATA: {
  manuals: ManualDef[];
  combos: ComboDef[];
  enemies: Record<string, EnemyDef>;
  chapter: {
    name: string;
    nodes: ChapterNodeDef[];
    rewards: {
      battle: { gold: number; picks: number; rarity_bonus: number };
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
    { id: 'lianhuan', name: '连环腿', phase: 'link', style: 'leg', heavy: false, cost: 1, rarity: 1, effects: [{ op: 'damage', value: 3, hits: 2 }], desc: '造成 2 段 3 伤害（每段 +1 连击）。' },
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
    { id: 'xianglong', name: '降龙十八掌', type: 'meter', quotas: { chansi: 2, youlong: 2 }, release: 'kaishan', effects: [{ op: 'true_damage', value: 24 }], hint: '缠丝积势，游龙运劲，开山一掌降龙出。', desc: '本场成功打出缠丝手、游龙掌各 2 次后气槽充满；充满后下一次成功打出开山掌触发，追加 24 点真实伤害并清槽（本场可再充）。不要求同一回合或顺序。' }
  ],
  enemies: {
    bandit: { name: '山贼', hp: 30, intents: [{ type: 'attack', value: 6 }, { type: 'attack', value: 8 }] },
    swordsman: { name: '游方刀客', hp: 38, intents: [{ type: 'attack', value: 7 }, { type: 'charge' }, { type: 'attack', value: 7 }] },
    guard: { name: '铁甲护卫', hp: 45, intents: [{ type: 'defend', value: 10 }, { type: 'attack', value: 9 }] },
    witch: { name: '毒娘子', hp: 36, intents: [{ type: 'drain', value: 3 }, { type: 'attack', value: 8 }] },
    elite_monk: { name: '少林叛僧', hp: 70, elite: true, intents: [{ type: 'defend', value: 12 }, { type: 'attack', value: 10 }, { type: 'charge' }, { type: 'attack', value: 9 }] },
    elite_twin: { name: '黑白双煞', hp: 80, elite: true, intents: [{ type: 'attack', value: 8 }, { type: 'drain', value: 4 }, { type: 'attack', value: 12 }] },
    boss_jindao: { name: '金刀寨主', hp: 140, boss: true, intents: [{ type: 'attack', value: 10 }, { type: 'defend', value: 15 }, { type: 'charge' }, { type: 'attack', value: 12 }, { type: 'drain', value: 4 }] }
  },
  chapter: {
    name: '风陵渡',
    nodes: [
      { kind: 'battle', enemy: 'bandit' },
      { kind: 'battle', enemy: 'swordsman' },
      { kind: 'elite', enemy: 'elite_monk' },
      { kind: 'battle', enemy: 'guard' },
      { kind: 'battle', enemy: 'witch' },
      { kind: 'elite', enemy: 'elite_twin' },
      { kind: 'rest' },
      { kind: 'boss', enemy: 'boss_jindao' }
    ],
    rewards: {
      battle: { gold: 10, picks: 3, rarity_bonus: 0 },
      elite: { gold: 25, picks: 3, rarity_bonus: 1 },
      boss: { gold: 50, picks: 3, rarity_bonus: 2, slot: 1 }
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
  elite_monk: '📿',
  elite_twin: '🎭',
  boss_jindao: '👑'
};
