export type Phase = 'opener' | 'link' | 'finisher' | 'art';
export type Style = 'fist' | 'palm' | 'sword' | 'finger' | 'leg' | 'inner';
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
  heavy: boolean;
  cost: number;
  rarity: Rarity;
  effects: EffectDef[];
  desc: string;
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

export interface EnemyDef {
  name: string;
  hp: number;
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
  length: number; // 世界宽度（px）
  events: StageEventDef[];
}

export type NodeKind = 'stage' | 'rest';

export interface ChapterNodeDef {
  kind: NodeKind;
  stage?: string;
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
}

export type Screen = 'title' | 'map' | 'prep' | 'stage' | 'draft' | 'victory';

export interface DraftCard {
  id: string;
  locked: boolean;
}

export interface RunState {
  seed: string;
  rngState: number;
  screen: Screen;
  nodeIndex: number; // 0..7
  completedNodes: boolean[];
  hp: number;
  maxHp: number;
  maxQi: number;
  gold: number;
  slotsCount: number;
  library: ManualInstance[];
  slots: Array<string | null>; // length === slotsCount, stores uid or null
  discoveredCombos: string[];
  wins: number;
  lockedCardId: string | null;
  enemyAlert: boolean;
  nextUid: number;
  // Draft screen state
  draftCards: DraftCard[];
  draftRerolls: number;
  draftRewardKind: 'elite' | 'boss';
  /** 副本结束后还待领取的三选一（关底一次 + 每个精英一次）。副本内不抽卡、不改套路。 */
  draftQueue: Array<'elite' | 'boss'>;
  stage: StageProgress | null;
}

export type FloatingTarget = 'player' | 'enemy' | 'banner';

export interface BattleEvent {
  type:
    | 'turn_start'
    | 'cast'
    | 'fizzle'
    | 'damage'
    | 'true_damage'
    | 'heal'
    | 'shield'
    | 'qi'
    | 'focus'
    | 'status'
    | 'dianxue_resist'
    | 'dianxue_closed'
    | 'dianxue_crit'
    | 'execute'
    | 'combo_trigger'
    | 'enemy_skip'
    | 'enemy_action'
    | 'enemy_down'
    | 'phase_change'
    | 'victory'
    | 'defeat';
  text: string;
  floatTarget?: FloatingTarget;
  floatText?: string;
  floatKind?: 'dmg' | 'crit' | 'heal' | 'shield' | 'qi' | 'status' | 'combo' | 'warn';
  slotIndex?: number;
  /** 受击敌人下标（enemies[i]） */
  targetIndex?: number;
  /** 行动敌人下标 */
  actorIndex?: number;
}

export interface BattlePlayerState {
  hp: number;
  maxHp: number;
  qi: number;
  maxQi: number;
  critRate: number;
  shield: number;
  combo: number;
  focus: boolean;
  attackPlayedThisTurn: number;
  seqIds: string[];
  seqCombosTriggeredThisTurn: string[];
  lastSkillDamage: number;
}

export interface BattleEnemyState {
  id: string;
  name: string;
  hp: number;
  maxHp: number;
  shield: number;
  poxian: number;
  dianxueLayers: Array<1 | 2>;
  dianxueAppliedCount: number;
  chargeMult: 0 | 1.5 | 2;
  intentIndex: number;
  intents: IntentDef[];
  elite: boolean;
  boss: boolean;
  alertBoost: number;
  phase: number;
  phaseName: string | null;
  down: boolean;
}

export interface BattleState {
  turn: number;
  phase: 'turn_start' | 'player_action' | 'enemy_action' | 'victory' | 'defeat';
  slotCursor: number;
  activeSlotIndex: number | null;
  enemyCursor: number;
  slots: Array<ManualInstance | null>;
  player: BattlePlayerState;
  enemies: BattleEnemyState[];
  meterProgress: Record<string, Record<string, number>>;
  newlyDiscoveredCombos: string[];
  defeatReason: string | null;
  waveKind: WaveKind;
}
