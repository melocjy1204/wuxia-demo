import { COMBO_MAP, DATA, MANUAL_MAP } from './data';
import { SeededRng, hashSeed } from './rng';
import type {
  BattleEnemyState,
  BattleEvent,
  BattleState,
  DraftCard,
  EffectDef,
  ManualDef,
  ManualInstance,
  RunState,
  SequenceComboDef,
  StageDef,
  StageEventDef,
  WaveKind,
  WhenCondition
} from './types';

export const MAX_LIBRARY_SIZE = 8;
export const MAX_SLOTS_SIZE = 7;
export const LOCK_COST = 8;
export const FORGET_REFUND = 5;
export const SKIP_BONUS = 5;

const RARITY_BASE_WEIGHT: Record<number, number> = {
  1: 60,
  2: 30,
  3: 10
};

export function createInitialRun(seed: string): RunState {
  const cleanSeed = seed.trim() || '123456';
  const rngState = hashSeed(cleanSeed);
  const openingIds = ['tuna', 'luohan', 'lianhuan', 'jinzhong'];
  const library: ManualInstance[] = openingIds.map((id, idx) => ({
    uid: `m_${idx + 1}`,
    id,
    level: 1
  }));
  return {
    seed: cleanSeed,
    rngState,
    screen: 'map',
    nodeIndex: 0,
    completedNodes: DATA.chapter.nodes.map(() => false),
    hp: 50,
    maxHp: 50,
    maxQi: 10,
    gold: 0,
    slotsCount: 4,
    library,
    slots: library.map((m) => m.uid),
    discoveredCombos: [],
    wins: 0,
    lockedCardId: null,
    enemyAlert: false,
    nextUid: 5,
    draftCards: [],
    draftRerolls: 0,
    draftRewardKind: 'elite',
    draftQueue: [],
    stage: null
  };
}

export function getMasteryMult(level: 1 | 2 | 3): number {
  return 1 + (level - 1) * 0.5;
}

export function getMasteryExtra(level: 1 | 2 | 3): number {
  return (level - 1) * 0.5;
}

/** 江湖传闻：藏经阁中拥有该绝学配方里 >= 2 种不同 id */
export function getVisibleRumors(library: ManualInstance[]) {
  const ownedIds = new Set(library.map((m) => m.id));
  return DATA.combos.filter((combo) => {
    const recipeIds =
      combo.type === 'sequence'
        ? Array.from(new Set(combo.sequence))
        : Array.from(new Set([...Object.keys(combo.quotas), combo.release]));
    const count = recipeIds.filter((id) => ownedIds.has(id)).length;
    return count >= 2;
  });
}

/** 编排页实时预览：检测当前套路在一轮内会按顺序触发的顺序绝学 */
export function previewSequenceCombos(
  slots: Array<string | null>,
  library: ManualInstance[]
): SequenceComboDef[] {
  const libMap = new Map(library.map((m) => [m.uid, m]));
  const ids = slots
    .map((uid) => (uid ? libMap.get(uid)?.id ?? null : null))
    .filter((id): id is string => id !== null);

  const triggered: SequenceComboDef[] = [];
  const triggeredIds = new Set<string>();
  const seqHistory: string[] = [];

  for (const id of ids) {
    seqHistory.push(id);
    for (const combo of DATA.combos) {
      if (combo.type !== 'sequence') continue;
      if (triggeredIds.has(combo.id)) continue;
      const len = combo.sequence.length;
      if (seqHistory.length >= len) {
        const tail = seqHistory.slice(seqHistory.length - len);
        if (tail.every((val, idx) => val === combo.sequence[idx])) {
          triggered.push(combo);
          triggeredIds.add(combo.id);
        }
      }
    }
  }
  return triggered;
}

export function getRerollCost(wins: number, rerollsThisDraft: number): number {
  return 6 + 2 * wins + 4 * rerollsThisDraft;
}

function weightedPickManual(
  pool: ManualDef[],
  rarityBonus: number,
  rng: SeededRng
): ManualDef {
  const weights = pool.map(
    (m) => RARITY_BASE_WEIGHT[m.rarity] * (1 + rarityBonus * (m.rarity - 1))
  );
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng.rng() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i];
    if (r <= 0) return pool[i];
  }
  return pool[pool.length - 1];
}

export function rollDraftCards(
  rarityBonus: number,
  lockedCardId: string | null,
  rngState: number
): { cards: DraftCard[]; nextRngState: number } {
  const rng = new SeededRng(rngState);
  const cards: DraftCard[] = [];
  const usedIds = new Set<string>();

  if (lockedCardId && MANUAL_MAP[lockedCardId]) {
    cards.push({ id: lockedCardId, locked: true });
    usedIds.add(lockedCardId);
  }

  while (cards.length < 3) {
    const remaining = DATA.manuals.filter((m) => !usedIds.has(m.id));
    const picked = weightedPickManual(remaining, rarityBonus, rng);
    usedIds.add(picked.id);
    cards.push({ id: picked.id, locked: false });
  }

  return { cards, nextRngState: rng.getState() };
}

export function rerollDraftCards(
  currentCards: DraftCard[],
  rarityBonus: number,
  rngState: number
): { cards: DraftCard[]; nextRngState: number } {
  const locked = currentCards.find((c) => c.locked) ?? null;
  return rollDraftCards(rarityBonus, locked ? locked.id : null, rngState);
}

export function fuseManuals(
  run: RunState,
  uidA: string,
  uidB: string
): RunState | null {
  if (uidA === uidB) return null;
  const a = run.library.find((m) => m.uid === uidA);
  const b = run.library.find((m) => m.uid === uidB);
  if (!a || !b || a.id !== b.id) return null;
  const maxLv = Math.max(a.level, b.level);
  if (maxLv >= 3) return null;

  // Prefer keeping the equipped one if only one is equipped
  const aEquipped = run.slots.includes(uidA);
  const bEquipped = run.slots.includes(uidB);
  const keepUid = !aEquipped && bEquipped ? uidB : uidA;
  const dropUid = keepUid === uidA ? uidB : uidA;
  const newLevel = Math.min(3, maxLv + 1) as 1 | 2 | 3;

  return {
    ...run,
    library: run.library
      .filter((m) => m.uid !== dropUid)
      .map((m) => (m.uid === keepUid ? { ...m, level: newLevel } : m)),
    slots: run.slots.map((s) => (s === dropUid ? null : s))
  };
}

export function forgetManual(run: RunState, uid: string): RunState {
  if (!run.library.some((m) => m.uid === uid)) return run;
  return {
    ...run,
    gold: run.gold + FORGET_REFUND,
    library: run.library.filter((m) => m.uid !== uid),
    slots: run.slots.map((s) => (s === uid ? null : s))
  };
}

// ======================= 副本 / 遭遇战 =======================

/** 第一波开场内力（与旧版单场开局一致） */
export const START_QI = 3;
/** 波次之间喘息回气 */
export const WAVE_QI_REGEN = 2;

export function freshMeter(): Record<string, Record<string, number>> {
  const meterProgress: Record<string, Record<string, number>> = {};
  for (const combo of DATA.combos) {
    if (combo.type === 'meter') {
      meterProgress[combo.id] = Object.fromEntries(Object.keys(combo.quotas).map((k) => [k, 0]));
    }
  }
  return meterProgress;
}

function makeEnemy(id: string, alert: boolean): BattleEnemyState {
  const def = DATA.enemies[id];
  if (!def) throw new Error(`Unknown enemy ${id}`);
  return {
    id,
    name: def.name,
    hp: def.hp,
    maxHp: def.hp,
    shield: 0,
    poxian: 0,
    dianxueLayers: [],
    dianxueAppliedCount: 0,
    chargeMult: 0,
    intentIndex: 0,
    intents: def.intents,
    elite: !!def.elite,
    boss: !!def.boss,
    alertBoost: alert ? 2 : 0,
    phase: 0,
    phaseName: null,
    down: false
  };
}

/**
 * 建立一场遭遇战（1~3 名敌人）。
 * opts.qi：开场内力（副本内跨波次携带）；opts.meter：蓄势槽进度（副本内携带）。
 */
export function createEncounter(
  run: RunState,
  enemyIds: string[],
  opts: { qi?: number; meter?: Record<string, Record<string, number>>; waveKind?: WaveKind } = {}
): BattleState {
  if (enemyIds.length < 1 || enemyIds.length > 3) throw new Error('encounter needs 1..3 enemies');
  const libMap = new Map(run.library.map((m) => [m.uid, m]));
  const slots = run.slots.map((uid) => (uid ? libMap.get(uid) ?? null : null));
  const meterProgress = opts.meter
    ? Object.fromEntries(Object.entries(opts.meter).map(([k, v]) => [k, { ...v }]))
    : freshMeter();
  return {
    turn: 0,
    phase: 'turn_start',
    slotCursor: 0,
    activeSlotIndex: null,
    enemyCursor: 0,
    slots,
    player: {
      hp: run.hp,
      maxHp: run.maxHp,
      qi: Math.min(run.maxQi, opts.qi ?? START_QI),
      maxQi: run.maxQi,
      critRate: 0.1,
      shield: 0,
      combo: 0,
      focus: false,
      attackPlayedThisTurn: 0,
      seqIds: [],
      seqCombosTriggeredThisTurn: [],
      lastSkillDamage: 0
    },
    enemies: enemyIds.map((id) => makeEnemy(id, run.enemyAlert)),
    meterProgress,
    newlyDiscoveredCombos: [],
    defeatReason: null,
    waveKind: opts.waveKind ?? 'minion'
  };
}

function cloneBattle(b: BattleState): BattleState {
  return {
    ...b,
    player: {
      ...b.player,
      seqIds: [...b.player.seqIds],
      seqCombosTriggeredThisTurn: [...b.player.seqCombosTriggeredThisTurn]
    },
    enemies: b.enemies.map((e) => ({ ...e, dianxueLayers: [...e.dianxueLayers] })),
    meterProgress: Object.fromEntries(
      Object.entries(b.meterProgress).map(([k, v]) => [k, { ...v }])
    ),
    newlyDiscoveredCombos: [...b.newlyDiscoveredCombos]
  };
}

/** 目标规则：最前方 = enemies 中下标最小的存活者（站位离主角最近） */
export function frontIndex(b: BattleState): number {
  return b.enemies.findIndex((e) => e.hp > 0);
}
function aliveIdx(b: BattleState): number[] {
  return b.enemies.map((e, i) => (e.hp > 0 ? i : -1)).filter((i) => i >= 0);
}
const multi = (b: BattleState) => b.enemies.length > 1;

function nextNonEmptySlot(slots: Array<ManualInstance | null>, start: number): number {
  for (let i = start; i < slots.length; i++) {
    if (slots[i] !== null) return i;
  }
  return -1;
}

function checkWhen(
  when: WhenCondition | undefined,
  isOpener: boolean,
  combo: number,
  enemyPoxian: number
): boolean {
  if (!when) return true;
  if (when === 'opener') return isOpener;
  if ('combo_gte' in when) return combo >= when.combo_gte;
  if ('target_has' in when && when.target_has === 'poxian') return enemyPoxian > 0;
  return false;
}

function applyDianxue(
  enemy: BattleEnemyState,
  idx: number,
  count: number,
  rng: SeededRng,
  events: BattleEvent[]
) {
  for (let i = 0; i < count; i++) {
    if (enemy.boss && rng.chance(0.3)) {
      events.push({
        type: 'dianxue_resist',
        text: `${enemy.name}「抵抗点穴」！`,
        floatTarget: 'enemy',
        floatText: '抵抗点穴',
        floatKind: 'warn',
        targetIndex: idx
      });
      continue;
    }
    if (enemy.dianxueAppliedCount >= 2) {
      events.push({
        type: 'dianxue_closed',
        text: `${enemy.name}「穴道已闭」，无法再被点穴！`,
        floatTarget: 'enemy',
        floatText: '穴道已闭',
        floatKind: 'warn',
        targetIndex: idx
      });
      continue;
    }
    enemy.dianxueAppliedCount += 1;
    const tier = enemy.dianxueAppliedCount as 1 | 2;
    enemy.dianxueLayers.push(tier);
    events.push({
      type: 'status',
      text: `${enemy.name}被点穴（第 ${tier} 次${tier === 2 ? '·弱化' : ''}）`,
      floatTarget: 'enemy',
      floatText: tier === 1 ? '点穴' : '点穴(弱)',
      floatKind: 'status',
      targetIndex: idx
    });
  }
}

/** 新倒下的敌人记一条 enemy_down（表演用），并清掉其身上状态 */
function markDowns(b: BattleState, events: BattleEvent[], slotIndex?: number) {
  b.enemies.forEach((e, i) => {
    if (e.hp <= 0 && !e.down) {
      e.down = true;
      e.shield = 0;
      e.poxian = 0;
      e.dianxueLayers = [];
      e.chargeMult = 0;
      const nf = frontIndex(b);
      events.push({
        type: 'enemy_down',
        slotIndex,
        targetIndex: i,
        text: `${e.name} 倒下！${nf !== -1 ? `下一个对手：${b.enemies[nf].name}` : ''}`
      });
    }
  });
}

/** 首领/精英阶段转换：生命跌破阈值或同伴倒下时切换意图循环 */
function checkPhases(b: BattleState, events: BattleEvent[]) {
  b.enemies.forEach((e, i) => {
    if (e.hp <= 0) return;
    const phases = DATA.enemies[e.id]?.phases;
    if (!phases || e.phase >= phases.length) return;
    const ph = phases[e.phase];
    const trig =
      'hpBelow' in ph.when
        ? e.hp <= e.maxHp * ph.when.hpBelow
        : b.enemies.some((o, j) => j !== i && o.hp <= 0);
    if (!trig) return;
    e.phase += 1;
    e.phaseName = ph.name;
    e.intents = ph.intents;
    e.intentIndex = 0;
    if (ph.shield) e.shield += ph.shield;
    events.push({
      type: 'phase_change',
      targetIndex: i,
      text: `${e.name}${ph.shout}进入「${ph.name}」${ph.shield ? `，获得 ${ph.shield} 护体` : ''}，意图改变！`,
      floatTarget: 'banner',
      floatText: ph.name,
      floatKind: 'warn'
    });
  });
}

function resolveEffects(
  effects: EffectDef[],
  opts: {
    b: BattleState;
    rng: SeededRng;
    events: BattleEvent[];
    isOpener: boolean;
    preCombo: number;
    masteryExtra: number;
    masteryMult: number;
    usedFocus: boolean;
    linkMult: number;
    manualCritMult: number;
    isComboEffect: boolean;
    slotIndex?: number;
  }
): number {
  const {
    b,
    rng,
    events,
    isOpener,
    preCombo,
    masteryExtra,
    masteryMult,
    usedFocus,
    linkMult,
    manualCritMult,
    isComboEffect,
    slotIndex
  } = opts;
  const { player } = b;
  let totalDamageDealt = 0;

  for (const eff of effects) {
    const fi = frontIndex(b);
    const targeted = eff.op === 'damage' || eff.op === 'true_damage' || eff.op === 'status';
    // 场上已无敌人：只结算自身效果（回气/回血/护体等）
    if (fi === -1 && targeted) continue;
    if (!checkWhen(eff.when, isOpener, player.combo, fi === -1 ? 0 : b.enemies[fi].poxian)) continue;

    switch (eff.op) {
      case 'damage': {
        const hits = eff.hits ?? 1;
        for (let h = 0; h < hits; h++) {
          // 每段重新取目标：前一段打死了最前的敌人，剩余段顺延到下一个
          const targets = eff.target === 'all' ? aliveIdx(b) : [frontIndex(b)].filter((i) => i !== -1);
          if (targets.length === 0) break;
          for (const ti of targets) {
            const enemy = b.enemies[ti];
            // 1. 基础值
            const base = eff.value + (eff.per_combo ?? 0) * player.combo;
            // 2. 功力加成（加算封顶 +150%）
            const gongliExtra = Math.min(1.5, masteryExtra + (usedFocus ? 0.5 : 0));
            const gongliMult = 1 + gongliExtra;
            // 3. 破势加成（加算封顶 +150%）——消耗的是被打的这个敌人身上的破绽
            const consumedPoxian = enemy.poxian;
            enemy.poxian = 0;
            const poshiMult = 1 + Math.min(consumedPoxian * 0.25, 1.5);
            // 4. 承势倍率
            const chengshiMult = linkMult;
            // 5. 暴击倍率（绝学不暴击）
            const critMult = isComboEffect ? 1 : manualCritMult;
            // 6. 伤害结算
            const rawDmg = Math.round(base * gongliMult * poshiMult * chengshiMult * critMult);
            const shieldAbs = Math.min(enemy.shield, rawDmg);
            enemy.shield -= shieldAbs;
            const hpDmg = rawDmg - shieldAbs;
            enemy.hp = Math.max(0, enemy.hp - hpDmg);
            totalDamageDealt += rawDmg;

            const tags: string[] = [];
            if (critMult > 1) tags.push(`暴击×${critMult}`);
            if (consumedPoxian > 0) tags.push(`破势+${consumedPoxian}层`);
            if (chengshiMult < 1) tags.push('接不上×0.5');
            if (usedFocus) tags.push('凝神');
            const tagStr = tags.length ? `（${tags.join('、')}）` : '';

            events.push({
              type: 'damage',
              slotIndex,
              targetIndex: ti,
              text: `${multi(b) ? `→${enemy.name} ` : ''}造成 ${rawDmg} 伤害${shieldAbs > 0 ? `（护体抵消 ${shieldAbs}）` : ''}${tagStr}`,
              floatTarget: 'enemy',
              floatText: critMult > 1 ? `暴击 -${rawDmg}!` : `-${rawDmg}`,
              floatKind: critMult > 1 ? 'crit' : 'dmg'
            });

            // 7. 处决：op=damage 且消耗破绽 >= 3 层，扣血后 0 < hp < 25% maxHp
            if (!isComboEffect && consumedPoxian >= 3 && enemy.hp > 0 && enemy.hp < enemy.maxHp * 0.25) {
              enemy.hp = 0;
              events.push({
                type: 'execute',
                slotIndex,
                targetIndex: ti,
                text: `破势处决！${enemy.name}生命低于 25%，当场伏诛！`,
                floatTarget: 'enemy',
                floatText: '处决！',
                floatKind: 'crit'
              });
            }
          }
          // 每段命中连击 +1（横扫多人也只 +1；绝学不加连击）
          if (!isComboEffect) player.combo += 1;
        }
        break;
      }

      case 'true_damage': {
        const targets = eff.target === 'all' ? aliveIdx(b) : [fi];
        for (const ti of targets) {
          const enemy = b.enemies[ti];
          enemy.hp = Math.max(0, enemy.hp - eff.value);
          totalDamageDealt += eff.value;
          events.push({
            type: 'true_damage',
            slotIndex,
            targetIndex: ti,
            text: `${multi(b) ? `→${enemy.name} ` : ''}造成 ${eff.value} 点真实伤害（无视护体）`,
            floatTarget: 'enemy',
            floatText: `真伤 -${eff.value}`,
            floatKind: 'crit'
          });
        }
        break;
      }

      case 'qi': {
        const gain = Math.round(eff.value * masteryMult);
        const actual = Math.min(player.maxQi - player.qi, gain);
        player.qi += actual;
        events.push({
          type: 'qi',
          slotIndex,
          text: `回复 ${actual} 点内力`,
          floatTarget: 'player',
          floatText: `+${actual} 内力`,
          floatKind: 'qi'
        });
        break;
      }

      case 'qi_per_combo': {
        const gain = eff.value * preCombo;
        const actual = Math.min(player.maxQi - player.qi, gain);
        player.qi += actual;
        if (gain > 0) {
          events.push({
            type: 'qi',
            slotIndex,
            text: `依出招前 ${preCombo} 层连击回复 ${actual} 点内力`,
            floatTarget: 'player',
            floatText: `+${actual} 内力`,
            floatKind: 'qi'
          });
        }
        break;
      }

      case 'heal': {
        const rawHeal = Math.round((eff.value + (eff.per_combo ?? 0) * preCombo) * masteryMult);
        const actual = Math.min(player.maxHp - player.hp, rawHeal);
        player.hp += actual;
        if (rawHeal > 0) {
          events.push({
            type: 'heal',
            slotIndex,
            text: `回复 ${actual} 点生命`,
            floatTarget: 'player',
            floatText: `+${actual} 生命`,
            floatKind: 'heal'
          });
        }
        break;
      }

      case 'shield': {
        const gain = Math.round(eff.value * masteryMult);
        player.shield += gain;
        events.push({
          type: 'shield',
          slotIndex,
          text: `获得 ${gain} 点护体`,
          floatTarget: 'player',
          floatText: `+${gain} 护体`,
          floatKind: 'shield'
        });
        break;
      }

      case 'shield_from_last_damage': {
        const gain = Math.round(player.lastSkillDamage * eff.ratio);
        player.shield += gain;
        events.push({
          type: 'shield',
          slotIndex,
          text: `护体流转，获得 ${gain} 点护体（上一招伤害 ${player.lastSkillDamage} 的 ${Math.round(eff.ratio * 100)}%）`,
          floatTarget: 'player',
          floatText: `+${gain} 护体`,
          floatKind: 'shield'
        });
        break;
      }

      case 'status': {
        const enemy = b.enemies[fi];
        if (eff.status === 'poxian') {
          enemy.poxian += eff.value;
          events.push({
            type: 'status',
            slotIndex,
            targetIndex: fi,
            text: `${multi(b) ? `${enemy.name} ` : ''}施加 ${eff.value} 层破绽（当前 ${enemy.poxian} 层）`,
            floatTarget: 'enemy',
            floatText: `+${eff.value} 破绽`,
            floatKind: 'status'
          });
        } else if (eff.status === 'dianxue') {
          applyDianxue(enemy, fi, eff.value, rng, events);
        }
        break;
      }

      case 'focus': {
        player.focus = true;
        events.push({
          type: 'focus',
          slotIndex,
          text: `进入凝神状态（下一次伤害招式功力 +50%）`,
          floatTarget: 'player',
          floatText: '凝神',
          floatKind: 'qi'
        });
        break;
      }

      case 'combo': {
        player.combo += eff.value;
        events.push({
          type: 'status',
          slotIndex,
          text: `先手蓄势，连击 +${eff.value}（当前 ${player.combo}）`,
          floatTarget: 'player',
          floatText: `+${eff.value} 连击`,
          floatKind: 'combo'
        });
        break;
      }
    }
  }

  return totalDamageDealt;
}

function enterEnemyPhase(b: BattleState) {
  b.phase = 'enemy_action';
  b.activeSlotIndex = null;
  b.enemyCursor = Math.max(0, frontIndex(b));
}

function victory(b: BattleState, events: BattleEvent[]) {
  b.phase = 'victory';
  const names = b.enemies.map((e) => e.name).join('、');
  events.push({
    type: 'victory',
    text: `击败了 ${names}！`,
    floatTarget: 'banner',
    floatText: '胜 利',
    floatKind: 'combo'
  });
}

export function stepBattle(
  state: BattleState,
  rngState: number,
  knownDiscoveredCombos: string[]
): { nextState: BattleState; nextRngState: number; events: BattleEvent[] } {
  if (state.phase === 'victory' || state.phase === 'defeat') {
    return { nextState: state, nextRngState: rngState, events: [] };
  }

  const b = cloneBattle(state);
  const rng = new SeededRng(rngState);
  const events: BattleEvent[] = [];

  if (b.phase === 'turn_start') {
    b.turn += 1;
    b.activeSlotIndex = null;
    b.enemyCursor = 0;

    if (b.turn > 20) {
      b.phase = 'defeat';
      b.defeatReason = '力竭（超过 20 回合未分胜负）';
      events.push({
        type: 'defeat',
        text: '第 21 回合将至，真气耗尽，力竭而败！',
        floatTarget: 'banner',
        floatText: '力竭失败',
        floatKind: 'warn'
      });
      return { nextState: b, nextRngState: rng.getState(), events };
    }

    b.player.shield = 0;
    b.player.combo = 0;
    b.player.seqIds = [];
    b.player.seqCombosTriggeredThisTurn = [];
    b.player.attackPlayedThisTurn = 0;
    b.player.lastSkillDamage = 0;

    const qiGain = Math.min(b.player.maxQi - b.player.qi, 3);
    b.player.qi += qiGain;

    events.push({
      type: 'turn_start',
      text: `—— 第 ${b.turn} 回合开始：恢复 ${qiGain} 点内力（当前 ${b.player.qi}/${b.player.maxQi}）——`,
      floatTarget: 'player',
      floatText: `+${qiGain} 内力`,
      floatKind: 'qi'
    });

    const firstSlot = nextNonEmptySlot(b.slots, 0);
    if (firstSlot === -1) {
      b.slotCursor = b.slots.length;
      enterEnemyPhase(b);
    } else {
      b.slotCursor = firstSlot;
      b.phase = 'player_action';
    }
    return { nextState: b, nextRngState: rng.getState(), events };
  }

  if (b.phase === 'player_action') {
    const slotIdx = b.slotCursor;
    const inst = b.slots[slotIdx];
    if (!inst) {
      const nxt = nextNonEmptySlot(b.slots, slotIdx + 1);
      if (nxt === -1) enterEnemyPhase(b);
      else b.slotCursor = nxt;
      return { nextState: b, nextRngState: rng.getState(), events };
    }

    const manual = MANUAL_MAP[inst.id];
    b.activeSlotIndex = slotIdx;

    // 扣费检查 -> 断招
    if (b.player.qi < manual.cost) {
      b.player.combo = 0;
      b.player.seqIds = [];
      events.push({
        type: 'fizzle',
        slotIndex: slotIdx,
        text: `[槽${slotIdx + 1}] ${manual.name} 内力不足（需 ${manual.cost}，余 ${b.player.qi}）→ 断招！连击与绝学序列清空`,
        floatTarget: 'player',
        floatText: '断招！',
        floatKind: 'warn'
      });
      const nxt = nextNonEmptySlot(b.slots, slotIdx + 1);
      if (nxt === -1) enterEnemyPhase(b);
      else b.slotCursor = nxt;
      return { nextState: b, nextRngState: rng.getState(), events };
    }

    // 正常出招
    b.player.qi -= manual.cost;
    const isAttack = manual.phase !== 'art';
    const preCombo = b.player.combo;
    let isOpener = false;
    if (isAttack) {
      isOpener = b.player.attackPlayedThisTurn === 0;
      b.player.attackPlayedThisTurn += 1;
    }

    const linkMult = manual.phase === 'link' && preCombo === 0 ? 0.5 : 1;
    const masteryExtra = getMasteryExtra(inst.level);
    const masteryMult = getMasteryMult(inst.level);

    const hasDamage = manual.effects.some((e) => e.op === 'damage');
    const usedFocus = hasDamage && b.player.focus;
    if (usedFocus) b.player.focus = false;

    // 重击消耗「最前方敌人」身上的点穴
    let guaranteedCritMult: number | null = null;
    const fi0 = frontIndex(b);
    if (manual.heavy && fi0 !== -1 && b.enemies[fi0].dianxueLayers.length > 0) {
      const tier = b.enemies[fi0].dianxueLayers.shift()!;
      guaranteedCritMult = tier === 1 ? 2 : 1.5;
      events.push({
        type: 'dianxue_crit',
        slotIndex: slotIdx,
        targetIndex: fi0,
        text: `${manual.name}重击借点穴之力，必定暴击（×${guaranteedCritMult}）！`
      });
    }

    // 本招暴击判定（只判定一次，多段共用）
    let manualCritMult = 1;
    if (hasDamage) {
      if (guaranteedCritMult !== null) {
        manualCritMult = guaranteedCritMult;
      } else {
        const firstDmg = manual.effects.find((e) => e.op === 'damage') as
          | Extract<EffectDef, { op: 'damage' }>
          | undefined;
        const critBonus = firstDmg?.crit_bonus ?? 0;
        const critPerCombo = firstDmg?.crit_per_combo ?? 0;
        const totalCritRate = Math.min(1, Math.max(0, b.player.critRate + critBonus + critPerCombo * preCombo));
        manualCritMult = rng.chance(totalCritRate) ? 2 : 1;
      }
    }

    events.push({
      type: 'cast',
      slotIndex: slotIdx,
      text: `[槽${slotIdx + 1}] 使出「${manual.name}」${inst.level > 1 ? `Lv.${inst.level}` : ''}（耗内力 ${manual.cost}${isOpener ? '·起手' : ''}${linkMult < 1 ? '·接不上' : ''}）`
    });

    const manualDmg = resolveEffects(manual.effects, {
      b, rng, events, isOpener, preCombo, masteryExtra, masteryMult, usedFocus, linkMult, manualCritMult,
      isComboEffect: false,
      slotIndex: slotIdx
    });

    b.player.lastSkillDamage = manualDmg;
    if (manual.phase === 'finisher') b.player.combo = 0;
    b.player.seqIds.push(manual.id);
    markDowns(b, events, slotIdx);

    // A. 顺序绝学（每回合最多一次）。
    // 改动：即使这一招已经把敌人全部打死，也照样判定、记入「已悟绝学」并播放；
    // 伤害类效果没有目标时空放（余势），自身效果照常。
    for (const combo of DATA.combos) {
      if (combo.type !== 'sequence') continue;
      if (b.player.seqCombosTriggeredThisTurn.includes(combo.id)) continue;
      const len = combo.sequence.length;
      if (b.player.seqIds.length < len) continue;
      const tail = b.player.seqIds.slice(b.player.seqIds.length - len);
      if (!tail.every((val, i) => val === combo.sequence[i])) continue;
      b.player.seqCombosTriggeredThisTurn.push(combo.id);
      if (!knownDiscoveredCombos.includes(combo.id) && !b.newlyDiscoveredCombos.includes(combo.id)) {
        b.newlyDiscoveredCombos.push(combo.id);
      }
      const noTarget = frontIndex(b) === -1;
      events.push({
        type: 'combo_trigger',
        slotIndex: slotIdx,
        text: `★ 触发绝学【${combo.name}】！${noTarget ? '（敌已尽倒，余势收功）' : ''}`,
        floatTarget: 'banner',
        floatText: `绝学 · ${combo.name}！`,
        floatKind: 'combo'
      });
      resolveEffects(combo.effects, {
        b, rng, events, isOpener: false, preCombo: b.player.combo, masteryExtra: 0, masteryMult: 1,
        usedFocus: false, linkMult: 1, manualCritMult: 1, isComboEffect: true, slotIndex: slotIdx
      });
      markDowns(b, events, slotIdx);
    }

    // B. 蓄势绝学。场上已无敌人时不释放（气槽保留到下一波），只照常累计配额。
    for (const combo of DATA.combos) {
      if (combo.type !== 'meter') continue;
      const prog = b.meterProgress[combo.id];
      const isFull = Object.entries(combo.quotas).every(([id, req]) => (prog[id] ?? 0) >= req);
      if (isFull && manual.id === combo.release && frontIndex(b) !== -1) {
        if (!knownDiscoveredCombos.includes(combo.id) && !b.newlyDiscoveredCombos.includes(combo.id)) {
          b.newlyDiscoveredCombos.push(combo.id);
        }
        events.push({
          type: 'combo_trigger',
          slotIndex: slotIdx,
          text: `★ 蓄势圆满！触发绝学【${combo.name}】！`,
          floatTarget: 'banner',
          floatText: `绝学 · ${combo.name}！`,
          floatKind: 'combo'
        });
        resolveEffects(combo.effects, {
          b, rng, events, isOpener: false, preCombo: b.player.combo, masteryExtra: 0, masteryMult: 1,
          usedFocus: false, linkMult: 1, manualCritMult: 1, isComboEffect: true, slotIndex: slotIdx
        });
        for (const key of Object.keys(combo.quotas)) prog[key] = 0;
        markDowns(b, events, slotIdx);
      } else if (!isFull && combo.quotas[manual.id] !== undefined) {
        if ((prog[manual.id] ?? 0) < combo.quotas[manual.id]) {
          prog[manual.id] = (prog[manual.id] ?? 0) + 1;
        }
      }
    }

    if (frontIndex(b) === -1) {
      victory(b, events);
      return { nextState: b, nextRngState: rng.getState(), events };
    }
    checkPhases(b, events);

    const nxt = nextNonEmptySlot(b.slots, slotIdx + 1);
    if (nxt === -1) enterEnemyPhase(b);
    else b.slotCursor = nxt;
    return { nextState: b, nextRngState: rng.getState(), events };
  }

  // enemy_action：每一步只结算一名敌人（按站位从前到后）
  b.activeSlotIndex = null;
  let ai = b.enemyCursor;
  while (ai < b.enemies.length && b.enemies[ai].hp <= 0) ai++;
  if (ai >= b.enemies.length) {
    b.phase = 'turn_start';
    b.enemyCursor = 0;
    return { nextState: b, nextRngState: rng.getState(), events };
  }
  const enemy = b.enemies[ai];
  enemy.shield = 0; // 先清该敌人的护体

  const intent = enemy.intents[enemy.intentIndex];
  enemy.intentIndex = (enemy.intentIndex + 1) % enemy.intents.length;

  let dianxueTier: 0 | 1 | 2 = 0;
  if (enemy.dianxueLayers.length > 0) dianxueTier = enemy.dianxueLayers.shift()!;

  const advance = () => {
    let n = ai + 1;
    while (n < b.enemies.length && b.enemies[n].hp <= 0) n++;
    if (n >= b.enemies.length) {
      b.phase = 'turn_start';
      b.enemyCursor = 0;
    } else {
      b.enemyCursor = n;
    }
  };

  if (dianxueTier === 1) {
    events.push({
      type: 'enemy_skip',
      actorIndex: ai,
      targetIndex: ai,
      text: `${enemy.name}穴道受制，跳过本次行动！`,
      floatTarget: 'enemy',
      floatText: '点穴跳过',
      floatKind: 'status'
    });
    advance();
    return { nextState: b, nextRngState: rng.getState(), events };
  }

  const weak = dianxueTier === 2;
  const weakNote = weak ? '（点穴弱化）' : '';

  switch (intent.type) {
    case 'attack': {
      const base = intent.value + enemy.alertBoost;
      let mult = 1;
      let chargeNote = '';
      if (enemy.chargeMult > 0) {
        mult = weak ? Math.min(enemy.chargeMult, 1.5) : enemy.chargeMult;
        chargeNote = `·蓄力×${mult}`;
        enemy.chargeMult = 0;
      } else if (weak) {
        mult = 0.5;
      }
      const dmg = Math.round(base * mult);
      const shieldAbs = Math.min(b.player.shield, dmg);
      b.player.shield -= shieldAbs;
      const hpDmg = dmg - shieldAbs;
      b.player.hp = Math.max(0, b.player.hp - hpDmg);
      events.push({
        type: 'enemy_action',
        actorIndex: ai,
        text: `${enemy.name}攻击造成 ${dmg} 伤害${chargeNote}${weakNote}${shieldAbs > 0 ? `（护体抵消 ${shieldAbs}）` : ''}`,
        floatTarget: 'player',
        floatText: `-${dmg}`,
        floatKind: 'dmg'
      });
      break;
    }
    case 'defend': {
      const gain = weak ? Math.round(intent.value * 0.5) : intent.value;
      enemy.shield += gain;
      events.push({
        type: 'enemy_action',
        actorIndex: ai,
        targetIndex: ai,
        text: `${enemy.name}运功防御，获得 ${gain} 点护体${weakNote}`,
        floatTarget: 'enemy',
        floatText: `+${gain} 护体`,
        floatKind: 'shield'
      });
      break;
    }
    case 'charge': {
      enemy.chargeMult = weak ? 1.5 : 2;
      events.push({
        type: 'enemy_action',
        actorIndex: ai,
        targetIndex: ai,
        text: `${enemy.name}蓄力凝势（下次攻击 ×${enemy.chargeMult}）${weakNote}`,
        floatTarget: 'enemy',
        floatText: `蓄力×${enemy.chargeMult}`,
        floatKind: 'warn'
      });
      break;
    }
    case 'drain': {
      const loss = weak ? Math.round(intent.value * 0.5) : intent.value;
      const actual = Math.min(b.player.qi, loss);
      b.player.qi = Math.max(0, b.player.qi - loss);
      events.push({
        type: 'enemy_action',
        actorIndex: ai,
        text: `${enemy.name}施展散功，主角内力 -${actual}${weakNote}`,
        floatTarget: 'player',
        floatText: `-${actual} 内力`,
        floatKind: 'warn'
      });
      break;
    }
  }

  if (b.player.hp <= 0) {
    b.phase = 'defeat';
    b.defeatReason = '气血归零，力战不敌';
    events.push({
      type: 'defeat',
      text: `气血耗尽，败于 ${enemy.name} 之手……`,
      floatTarget: 'banner',
      floatText: '战 败',
      floatKind: 'warn'
    });
  } else {
    advance();
  }
  return { nextState: b, nextRngState: rng.getState(), events };
}

/** 战斗外快速结算到底（跳过 / 模拟用） */
export function runToEnd(
  b: BattleState,
  rngState: number,
  known: string[]
): { battle: BattleState; rngState: number; discovered: string[]; events: BattleEvent[] } {
  let cur = b;
  let rs = rngState;
  let disc = [...known];
  const all: BattleEvent[] = [];
  for (let g = 0; g < 2000 && cur.phase !== 'victory' && cur.phase !== 'defeat'; g++) {
    const r = stepBattle(cur, rs, disc);
    cur = r.nextState;
    rs = r.nextRngState;
    disc = Array.from(new Set([...disc, ...cur.newlyDiscoveredCombos]));
    all.push(...r.events);
  }
  return { battle: cur, rngState: rs, discovered: disc, events: all };
}

// ======================= 副本进度（纯函数，UI 与模拟共用） =======================

export function getStageDef(nodeIndex: number): StageDef | null {
  const node = DATA.chapter.nodes[nodeIndex];
  return node?.kind === 'stage' && node.stage ? DATA.stages[node.stage] : null;
}

export function stageWaves(stage: StageDef) {
  return stage.events.filter((e): e is Extract<StageEventDef, { type: 'wave' }> => e.type === 'wave');
}

/** 进入当前节点的副本 */
export function startStage(run: RunState): RunState {
  return {
    ...run,
    screen: 'stage',
    stage: { node: run.nodeIndex, wave: 0, qi: START_QI, meter: freshMeter(), taken: [], eliteLoot: 0 }
  };
}

/** 拾取路上的道具（丹药回血 / 银两） */
export function collectPickup(run: RunState, eventIdx: number): { run: RunState; text: string } {
  const stage = getStageDef(run.nodeIndex);
  const ev = stage?.events[eventIdx];
  if (!run.stage || !ev || ev.type !== 'pickup' || run.stage.taken.includes(eventIdx)) return { run, text: '' };
  const taken = [...run.stage.taken, eventIdx];
  if (ev.kind === 'pill') {
    const hp = Math.min(run.maxHp, run.hp + ev.value);
    return { run: { ...run, hp, stage: { ...run.stage, taken } }, text: `拾得金创丹 +${hp - run.hp} 生命` };
  }
  return { run: { ...run, gold: run.gold + ev.value, stage: { ...run.stage, taken } }, text: `拾得碎银 +${ev.value} 银两` };
}

/** 当前要打的这一波 */
export function createWaveBattle(run: RunState): BattleState {
  const stage = getStageDef(run.nodeIndex);
  if (!stage || !run.stage) throw new Error('not in a stage');
  const wave = stageWaves(stage)[run.stage.wave];
  if (!wave) throw new Error('no wave left');
  return createEncounter(run, wave.enemies, { qi: run.stage.qi, meter: run.stage.meter, waveKind: wave.kind });
}

export interface WaveOutcome {
  run: RunState;
  goldGain: number;
  /** 'stage' = 留在副本继续前进；'draft' = 副本结束，进入三选一；'victory' = 章节通关 */
  next: 'stage' | 'draft' | 'victory';
  slotGain: number;
  /** 本波获得的「战后研习」次数（精英 = 1，副本结束时兑现） */
  lootGain: number;
}

/**
 * 一波胜利后的结算（套路在副本内锁定，全程不改）：
 * - HP 原样带走；内力 +WAVE_QI_REGEN 带到下一波；蓄势槽带走；其余状态（护体/连击/凝神/敌方状态）清空。
 * - 小怪：+银两。精英：+银两，并记一次「战后研习」，副本结束后兑现。
 * - 关底：+银两、招式槽 +1，然后依次进行三选一（关底 1 次 + 精英各 1 次）；最后一关直接通关。
 */
export function resolveWaveVictory(
  run: RunState,
  battle: BattleState,
  rngState: number,
  discovered: string[]
): WaveOutcome {
  if (!run.stage) throw new Error('not in a stage');
  const stage = getStageDef(run.nodeIndex)!;
  const waves = stageWaves(stage);
  const kind = battle.waveKind;
  const isStageEnd = run.stage.wave + 1 >= waves.length;
  const rewardGold =
    kind === 'minion' ? DATA.chapter.rewards.minion.gold : kind === 'elite' ? DATA.chapter.rewards.elite.gold : DATA.chapter.rewards.boss.gold;
  const lootGain = kind === 'elite' ? 1 : 0;
  let r: RunState = {
    ...run,
    rngState,
    discoveredCombos: discovered,
    hp: Math.max(1, battle.player.hp),
    gold: run.gold + rewardGold,
    wins: kind === 'minion' ? run.wins : run.wins + 1,
    enemyAlert: false,
    stage: {
      ...run.stage,
      wave: run.stage.wave + 1,
      qi: Math.min(run.maxQi, battle.player.qi + WAVE_QI_REGEN),
      meter: Object.fromEntries(Object.entries(battle.meterProgress).map(([k, v]) => [k, { ...v }])),
      eliteLoot: run.stage.eliteLoot + lootGain
    }
  };
  if (!isStageEnd) return { run: r, goldGain: rewardGold, next: 'stage', slotGain: 0, lootGain };

  // —— 副本结束 ——
  const eliteLoot = r.stage!.eliteLoot;
  const completed = [...r.completedNodes];
  completed[r.nodeIndex] = true;
  r = { ...r, completedNodes: completed, stage: null };
  if (r.nodeIndex >= DATA.chapter.nodes.length - 1) {
    return { run: { ...r, screen: 'victory' }, goldGain: rewardGold, next: 'victory', slotGain: 0, lootGain };
  }
  let slotGain = 0;
  if (kind === 'boss') {
    const newCount = Math.min(MAX_SLOTS_SIZE, r.slotsCount + DATA.chapter.rewards.boss.slot);
    slotGain = newCount - r.slotsCount;
    const slots = [...r.slots];
    while (slots.length < newCount) slots.push(null);
    r = { ...r, slotsCount: newCount, slots };
  }
  const queue: Array<'elite' | 'boss'> = [kind === 'boss' ? 'boss' : 'elite', ...Array(eliteLoot).fill('elite')];
  return { run: openDraft({ ...r, draftQueue: queue }), goldGain: rewardGold, next: 'draft', slotGain, lootGain };
}

/** 从 draftQueue 取下一次三选一；队列空则回地图前往下一站 */
function openDraft(run: RunState): RunState {
  const [kind, ...rest] = run.draftQueue;
  if (!kind) return { ...run, nodeIndex: run.nodeIndex + 1, screen: 'map' };
  const reward = DATA.chapter.rewards[kind];
  const { cards, nextRngState } = rollDraftCards(reward.rarity_bonus, run.lockedCardId, run.rngState);
  return {
    ...run,
    rngState: nextRngState,
    draftCards: cards,
    draftRerolls: 0,
    draftRewardKind: kind,
    draftQueue: rest,
    screen: 'draft'
  };
}

/** 抽卡（选/跳过）之后：还有待领的研习就继续抽，否则回地图 */
export function afterDraft(run: RunState): RunState {
  return openDraft(run);
}

/** 选一张秘籍：入藏经阁，自动放进第一个空槽 */
export function pickDraftCard(run: RunState, cardId: string): RunState {
  if (run.library.length >= MAX_LIBRARY_SIZE) return run;
  const newInst: ManualInstance = { uid: `m_${run.nextUid}`, id: cardId, level: 1 };
  const nextSlots = [...run.slots];
  const emptyIdx = nextSlots.findIndex((s) => s === null);
  if (emptyIdx !== -1) nextSlots[emptyIdx] = newInst.uid;
  return afterDraft({
    ...run,
    library: [...run.library, newInst],
    slots: nextSlots,
    nextUid: run.nextUid + 1,
    lockedCardId: run.lockedCardId === cardId ? null : run.lockedCardId
  });
}

// ======================= 套路编排（拖拽插入） =======================

/** 槽内移动：从 from 拿出，插到 to（其余顺移），空槽随之移动 */
export function moveSlot(slots: Array<string | null>, from: number, to: number): Array<string | null> {
  if (from === to || from < 0 || to < 0 || from >= slots.length || to >= slots.length) return slots;
  const next = [...slots];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/**
 * 把一本秘籍插入到 to：
 * - 已在槽里 → 等同 moveSlot；
 * - 目标为空槽 → 直接放入；
 * - 目标有秘籍 → 插入并把后面的往后挤，吃掉 to 之后最近的一个空槽；后面没有空槽则吃掉前面最近的空槽；
 *   全满时最后一格被挤下（回到藏经阁）。
 */
export function insertIntoSlots(slots: Array<string | null>, uid: string, to: number): Array<string | null> {
  const cur = slots.indexOf(uid);
  if (cur !== -1) return moveSlot(slots, cur, to);
  if (to < 0 || to >= slots.length) return slots;
  const next = [...slots];
  if (next[to] === null) {
    next[to] = uid;
    return next;
  }
  let gap = -1;
  for (let i = to + 1; i < next.length; i++) if (next[i] === null) { gap = i; break; }
  if (gap !== -1) {
    next.splice(gap, 1);
    next.splice(to, 0, uid);
    return next;
  }
  for (let i = to - 1; i >= 0; i--) if (next[i] === null) { gap = i; break; }
  if (gap !== -1) {
    // 前面有空槽：前段左移一格，插在原占位者之前
    next.splice(gap, 1);
    next.splice(to - 1, 0, uid);
    return next;
  }
  next.splice(to, 0, uid);
  next.pop();
  return next;
}

export function formatIntent(
  intent: BattleEnemyState['intents'][number],
  alertBoost: number,
  chargeMult: 0 | 1.5 | 2
): string {
  switch (intent.type) {
    case 'attack': {
      const base = intent.value + alertBoost;
      if (chargeMult > 0) {
        return `⚔️ 攻击 ${Math.round(base * chargeMult)}（含蓄力×${chargeMult}）`;
      }
      return `⚔️ 攻击 ${base}${alertBoost > 0 ? `(警觉+${alertBoost})` : ''}`;
    }
    case 'defend':
      return `🛡️ 防御 +${intent.value} 护体`;
    case 'charge':
      return `🔥 蓄力（下次攻击×2）`;
    case 'drain':
      return `💧 削内力 -${intent.value}`;
  }
}

export function describeComboDisplay(comboId: string, discoveredCombos: string[]) {
  const c = COMBO_MAP[comboId];
  const known = discoveredCombos.includes(comboId);
  return {
    known,
    name: known ? c.name : '？？？',
    desc: known ? c.desc : '尚未在实战中悟出，待战斗触发后显露真容。',
    hint: c.hint
  };
}
