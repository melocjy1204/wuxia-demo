export type Phase = 'opener' | 'link' | 'finisher' | 'art';
export type Style = 'fist' | 'palm' | 'sword' | 'finger' | 'leg' | 'inner' | 'light';
/** 槽位类型：招式（进套路循环）/ 内功（被动）/ 轻功（移动与闪避） */
export type SlotType = 'move' | 'neigong' | 'qinggong';

/** 被动属性（内功 / 轻功）：开战时汇总成一份「副属性」（≈ Dwarves DwarfHelpers.GetSecondaryStats） */
export interface PassiveDef {
  maxQi?: number;
  /** 回气速度加成（0.3 = +30%） */
  qiRegen?: number;
  maxHp?: number;
  crit?: number;
  critMult?: number;
  /** 每隔 shieldEvery 秒自生 shieldValue 护体 */
  shieldEvery?: number;
  shieldValue?: number;
  /** 跑速加成（0.3 = +30%） */
  speed?: number;
  /** 闪避敌方攻击的概率 */
  dodge?: number;
  /** 闪避成功回复内力 */
  dodgeQi?: number;
  /** 接敌突进（≈ DwarfCombat.Charge），首招前摇减半 */
  dash?: boolean;
}

export interface SlotDef {
  type: SlotType;
  /** 是否已解锁（设计上以后用点数解锁；demo 全开） */
  unlocked: boolean;
}
export type Rarity = 1 | 2 | 3;

export type WhenCondition =
  | 'opener'
  | { combo_gte: number }
  | { target_has: 'poxian' };

/** 目标规则：缺省 = 最前方（离主角最近、仍存活）的敌人；'all' = 场上所有存活敌人 */
export type TargetRule = 'front' | 'all';

export type EffectDef =
  | { op: 'damage'; value: number; hits?: number; per_combo?: number; crit_bonus?: number; crit_per_combo?: number; when?: WhenCondition; target?: TargetRule }
  | { op: 'true_damage'; value: number; when?: WhenCondition; target?: TargetRule }
  | { op: 'qi'; value: number; when?: WhenCondition }
  | { op: 'qi_per_combo'; value: number; when?: WhenCondition }
  | { op: 'heal'; value: number; per_combo?: number; when?: WhenCondition }
  | { op: 'shield'; value: number; when?: WhenCondition }
  | { op: 'status'; status: 'poxian' | 'dianxue'; value: number; when?: WhenCondition }
  | { op: 'focus'; mult: number; when?: WhenCondition }
  | { op: 'combo'; value: number; when?: WhenCondition }
  | { op: 'shield_from_last_damage'; ratio: number; when?: WhenCondition };

export interface ManualDef {
  id: string;
  name: string;
  phase: Phase;
  style: Style;
  slot: SlotType;
  /** 可出现在开局三选一 */
  starter?: boolean;
  /** 所属流派（路线倾向会提高同派秘籍的出现率） */
  school: School;
  passive?: PassiveDef;
  heavy: boolean;
  cost: number;
  rarity: Rarity;
  effects: EffectDef[];
  desc: string;
  /** 实时：起手（前摇）毫秒 —— 对应 Dwarves 大招 RotateArms 的 targetTime */
  windup: number;
  /** 实时：收势（后摇）毫秒 —— 对应 BodyAnimation.Attack 设置的 restoreTime；命中可提前取消 */
  recover: number;
  /** 实时：出手距离（px，心法 = 0 不需要目标在身前；'all' 招式另作横扫半径） */
  range: number;
  /** 实时：击退冲量（px/s，除以目标质量） */
  knock: number;
}

export interface SequenceComboDef {
  id: string;
  name: string;
  type: 'sequence';
  sequence: string[];
  effects: EffectDef[];
  hint: string;
  desc: string;
}

export interface MeterComboDef {
  id: string;
  name: string;
  type: 'meter';
  quotas: Record<string, number>;
  release: string;
  effects: EffectDef[];
  hint: string;
  desc: string;
}

export type ComboDef = SequenceComboDef | MeterComboDef;

export type IntentDef =
  | { type: 'attack'; value: number }
  | { type: 'defend'; value: number }
  | { type: 'charge' }
  | { type: 'drain'; value: number };

export interface EnemyPhaseDef {
  /** 触发条件：生命 ≤ maxHp×hpBelow，或同伴有人倒下 */
  when: { hpBelow: number } | { allyDown: true };
  name: string;
  shout: string;
  intents: IntentDef[];
  shield?: number;
}

/** 实时战斗参数（对应 Dwarves DwarfStats/CombatStats 的攻速、射程、移速、质量、抗性、赏金） */
export interface EnemyRtDef {
  /** 两次出手的间隔（秒）—— 对应 100/attackSpeed */
  interval: number;
  /** 攻击前摇（秒），期间头顶亮红光作预警 */
  windup: number;
  /** 攻击距离（px） */
  range: number;
  /** 行军速度（px/s） */
  speed: number;
  /** 质量（击退 = 冲量 / 质量） */
  mass: number;
  /** 外功抗性值：抗性% = 1 − 200/(200+armor)，上限 95% */
  armor?: number;
  /** 击杀赏金（银两） */
  bounty: number;
}

export interface EnemyDef {
  name: string;
  hp: number;
  rt: EnemyRtDef;
  elite?: boolean;
  boss?: boolean;
  intents: IntentDef[];
  phases?: EnemyPhaseDef[];
}

export type WaveKind = 'minion' | 'elite' | 'boss';

export type StageEventDef =
  | { type: 'wave'; x: number; kind: WaveKind; enemies: string[]; title?: string }
  | { type: 'pickup'; x: number; kind: 'pill' | 'silver'; value: number };

export interface StageDef {
  id: string;
  name: string;
  sub: string;
  /** 背景主题（Backdrop.THEMES 的键），缺省用 id */
  theme?: string;
  length: number; // 世界宽度（px）
  events: StageEventDef[];
}

/** 流派倾向（≈ Dwarves Biome）：选了哪条路，之后藏经阁就偏向哪一派的秘籍 */
export type School = 'gang' | 'ling' | 'nei';

/** 路线节点类型（≈ Dwarves 战斗卡 / 精英 / 宝藏卡；终局首领固定，≈ Raid Boss） */
export type RouteNodeKind = 'fight' | 'elite' | 'rest' | 'event' | 'boss';

/** 一行路线的生成规则：从 stages 池里抽 choices 个节点，类型从 kinds 里按顺序取 */
export interface RouteRowDef {
  choices: number;
  kinds: RouteNodeKind[];
  stages?: string[];
}

export interface RouteNode {
  id: string;
  row: number;
  kind: RouteNodeKind;
  stage?: string;
  school: School | null;
}

/** 副本内进度：HP 记在 RunState.hp；内力、蓄势槽跨波次保留 */
export interface StageProgress {
  node: number;
  wave: number; // 下一个要打的遭遇（waves 下标）
  qi: number;
  meter: Record<string, Record<string, number>>;
  taken: number[]; // 已拾取的 pickup（events 下标）
  /** 本副本内打下的精英数（副本结束后各换一次三选一） */
  eliteLoot: number;
}

export interface ManualInstance {
  uid: string;
  id: string;
  level: 1 | 2 | 3;
  /** 真传：强化版；普通秘籍没有版次标签 */
  trueForm?: boolean;
}

/** prep = 营地（底部功能页切换）；stage = 副本实时战斗；victory = 通关 */
export type Screen = 'prep' | 'stage' | 'victory';

export type DraftKind = 'start' | 'elite' | 'boss' | 'event';

export interface DraftCard {
  id: string;
  locked: boolean;
  /** 真传：强化版；普通无标签 */
  trueForm?: boolean;
}

export interface RunState {
  seed: string;
  rngState: number;
  screen: Screen;
  /** 当前路线行（0..rows-1）；最后一行是固定的终局首领 */
  nodeIndex: number;
  /** 已生成的路线行（≈ Dwarves 每张战斗卡各自保存随机状态：进入新一行时按种子生成） */
  route: RouteNode[][];
  /** 每行选中的节点 id */
  routePick: Array<string | null>;
  /** 当前流派倾向（≈ MainManager.currentBiome），null = 不偏 */
  school: School | null;
  hp: number;
  maxHp: number;
  maxQi: number;
  gold: number;
  /** 藏经阁等级（≈ Dwarves shopTier，开局 1）：提高高品阶与真传出现率 */
  shopLevel: number;
  /** 已解锁槽数（DATA.slots 里 unlocked 的个数；demo 全开 = 8） */
  slotsCount: number;
  library: ManualInstance[];
  /** 长度 = DATA.slots.length（6 招式 + 内功 + 轻功），存 uid 或 null */
  slots: Array<string | null>;
  discoveredCombos: string[];
  wins: number;
  lockedCardId: string | null;
  enemyAlert: boolean;
  nextUid: number;
  // Draft screen state
  draftCards: DraftCard[];
  draftRerolls: number;
  draftRewardKind: DraftKind;
  /** 还待领取的三选一（开局两次；关底两次 + 每个精英一次；奇遇一次）。副本内不抽卡、不改套路。 */
  draftQueue: DraftKind[];
  stage: StageProgress | null;
}

/** 实时战斗全局参数（数值都在 data.ts，引擎里不写死） */
export interface RealtimeConfig {
  /** 固定步长频率（Hz） */
  hz: number;
  /** Dwarves 每 0.1s 结算一次状态与回蓝（UpdateTimers / UpdateMana） */
  tick: number;
  heroSpeed: number;
  heroAccel: number;
  heroDecel: number;
  heroMass: number;
  heroRange: number;
  startQi: number;
  /** 每个 0.1s tick 回复的内力 */
  qiRegenTick: number;
  critRate: number;
  critMult: number;
  /** 连击窗口（秒）：窗口内没有新命中则连击清零、绝学序列断开 */
  comboWindow: number;
  /** 过关调息回复的最大气血比例 */
  stageHeal: number;
  /** 连击加成：每层连击伤害 +x（加算，≈ GetCombatDamageMultiplier 里的叠层加成），上限 comboDmgCap */
  comboDmgPerStack: number;
  comboDmgCap: number;
  /** 命中后收势缩短到原来的比例（命中取消） */
  hitCancel: number;
  /** 断招踉跄时长（秒） */
  staggerTime: number;
  shieldDuration: number;
  focusDuration: number;
  poxianDuration: number;
  poxianPerStack: number;
  poxianCap: number;
  dianxueDuration: number;
  bossResist: number;
  executeStacks: number;
  executeHp: number;
  aggroRange: number;
  engageRange: number;
  stopDist: number;
  allySpacing: number;
  friction: number;
  enrageAfter: number;
  enrageEvery: number;
  enrageStep: number;
  juexueTime: number;
  bossIntro: number;
  phaseRoar: number;
  bulletTime: number;
  enemyDmgScale: number;
}
