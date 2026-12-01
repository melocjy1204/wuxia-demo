export type Phase = 'opener' | 'link' | 'finisher' | 'art';
export type Style = 'fist' | 'palm' | 'sword' | 'finger' | 'leg' | 'inner';
export type Rarity = 1 | 2 | 3;

export type WhenCondition =
  | 'opener'
  | { combo_gte: number }
  | { target_has: 'poxian' };

export type EffectDef =
  | { op: 'damage'; value: number; hits?: number; per_combo?: number; crit_bonus?: number; crit_per_combo?: number; when?: WhenCondition }
  | { op: 'true_damage'; value: number; when?: WhenCondition }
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

export interface EnemyDef {
  name: string;
  hp: number;
  elite?: boolean;
  boss?: boolean;
  intents: IntentDef[];
}

export type NodeKind = 'battle' | 'elite' | 'rest' | 'boss';

export interface ChapterNodeDef {
  kind: NodeKind;
  enemy?: string;
}

export interface ManualInstance {
  uid: string;
  id: string;
  level: 1 | 2 | 3;
}

export type Screen = 'title' | 'map' | 'prep' | 'battle' | 'draft' | 'victory';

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
  draftRewardKind: 'battle' | 'elite' | 'boss';
  // End summary
  lastVictoryNodeKind: NodeKind | null;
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
    | 'victory'
    | 'defeat';
  text: string;
  floatTarget?: FloatingTarget;
  floatText?: string;
  floatKind?: 'dmg' | 'crit' | 'heal' | 'shield' | 'qi' | 'status' | 'combo' | 'warn';
  slotIndex?: number;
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
}

export interface BattleState {
  turn: number;
  phase: 'turn_start' | 'player_action' | 'enemy_action' | 'victory' | 'defeat';
  slotCursor: number;
  activeSlotIndex: number | null;
  slots: Array<ManualInstance | null>;
  player: BattlePlayerState;
  enemy: BattleEnemyState;
  meterProgress: Record<string, Record<string, number>>;
  newlyDiscoveredCombos: string[];
  defeatReason: string | null;
  rewardKind: 'battle' | 'elite' | 'boss';
}
