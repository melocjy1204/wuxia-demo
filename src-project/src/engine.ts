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
    draftRewardKind: 'battle',
    lastVictoryNodeKind: null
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

export function createBattleState(run: RunState, nodeIndex: number): BattleState {
  const node = DATA.chapter.nodes[nodeIndex];
  if (!node || !node.enemy) {
    throw new Error('Invalid battle node');
  }
  const enemyDef = DATA.enemies[node.enemy];
  const libMap = new Map(run.library.map((m) => [m.uid, m]));
  const slots = run.slots.map((uid) => (uid ? libMap.get(uid) ?? null : null));

  const meterProgress: Record<string, Record<string, number>> = {};
  for (const combo of DATA.combos) {
    if (combo.type === 'meter') {
      meterProgress[combo.id] = Object.fromEntries(
        Object.keys(combo.quotas).map((k) => [k, 0])
      );
    }
  }

  return {
    turn: 0,
    phase: 'turn_start',
    slotCursor: 0,
    activeSlotIndex: null,
    slots,
    player: {
      hp: run.hp,
      maxHp: run.maxHp,
      qi: 3,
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
    enemy: {
      id: node.enemy,
      name: enemyDef.name,
      hp: enemyDef.hp,
      maxHp: enemyDef.hp,
      shield: 0,
      poxian: 0,
      dianxueLayers: [],
      dianxueAppliedCount: 0,
      chargeMult: 0,
      intentIndex: 0,
      intents: enemyDef.intents,
      elite: !!enemyDef.elite,
      boss: !!enemyDef.boss,
      alertBoost: run.enemyAlert ? 2 : 0
    },
    meterProgress,
    newlyDiscoveredCombos: [],
    defeatReason: null,
    rewardKind: node.kind === 'elite' ? 'elite' : node.kind === 'boss' ? 'boss' : 'battle'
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
    enemy: {
      ...b.enemy,
      dianxueLayers: [...b.enemy.dianxueLayers]
    },
    meterProgress: Object.fromEntries(
      Object.entries(b.meterProgress).map(([k, v]) => [k, { ...v }])
    ),
    newlyDiscoveredCombos: [...b.newlyDiscoveredCombos]
  };
}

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
        floatKind: 'warn'
      });
      continue;
    }
    if (enemy.dianxueAppliedCount >= 2) {
      events.push({
        type: 'dianxue_closed',
        text: `${enemy.name}「穴道已闭」，无法再被点穴！`,
        floatTarget: 'enemy',
        floatText: '穴道已闭',
        floatKind: 'warn'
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
      floatKind: 'status'
    });
  }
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
  const { player, enemy } = b;
  let totalDamageDealt = 0;

  for (const eff of effects) {
    if (enemy.hp <= 0) break;
    if (!checkWhen(eff.when, isOpener, player.combo, enemy.poxian)) continue;

    switch (eff.op) {
      case 'damage': {
        const hits = eff.hits ?? 1;
        for (let h = 0; h < hits; h++) {
          if (enemy.hp <= 0) break;
          // 1. 基础值
          const base = eff.value + (eff.per_combo ?? 0) * player.combo;
          // 2. 功力加成（加算封顶 +150%）
          const gongliExtra = Math.min(1.5, masteryExtra + (usedFocus ? 0.5 : 0));
          const gongliMult = 1 + gongliExtra;
          // 3. 破势加成（加算封顶 +150%）
          const consumedPoxian = enemy.poxian;
          enemy.poxian = 0;
          const poshiMult = 1 + Math.min(consumedPoxian * 0.25, 1.5);
          // 4. 承势倍率
          const chengshiMult = linkMult;
          // 5. 暴击倍率（绝学不暴击）
          const critMult = isComboEffect ? 1 : manualCritMult;
          // 6. 伤害结算
          const rawDmg = Math.round(
            base * gongliMult * poshiMult * chengshiMult * critMult
          );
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
            text: `造成 ${rawDmg} 伤害${shieldAbs > 0 ? `（护体抵消 ${shieldAbs}）` : ''}${tagStr}`,
            floatTarget: 'enemy',
            floatText: critMult > 1 ? `暴击 -${rawDmg}!` : `-${rawDmg}`,
            floatKind: critMult > 1 ? 'crit' : 'dmg'
          });

          // 7. 处决：op=damage 且消耗破绽 >= 3 层，扣血后 0 < hp < 25% maxHp
          if (
            !isComboEffect &&
            consumedPoxian >= 3 &&
            enemy.hp > 0 &&
            enemy.hp < enemy.maxHp * 0.25
          ) {
            enemy.hp = 0;
            events.push({
              type: 'execute',
              slotIndex,
              text: `破势处决！${enemy.name}生命低于 25%，当场伏诛！`,
              floatTarget: 'enemy',
              floatText: '处决！',
              floatKind: 'crit'
            });
          }

          // 每段命中连击 +1（绝学不加连击）
          if (!isComboEffect) {
            player.combo += 1;
          }
        }
        break;
      }

      case 'true_damage': {
        enemy.hp = Math.max(0, enemy.hp - eff.value);
        totalDamageDealt += eff.value;
        events.push({
          type: 'true_damage',
          slotIndex,
          text: `造成 ${eff.value} 点真实伤害（无视护体）`,
          floatTarget: 'enemy',
          floatText: `真伤 -${eff.value}`,
          floatKind: 'crit'
        });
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
        if (eff.status === 'poxian') {
          enemy.poxian += eff.value;
          events.push({
            type: 'status',
            slotIndex,
            text: `施加 ${eff.value} 层破绽（当前 ${enemy.poxian} 层）`,
            floatTarget: 'enemy',
            floatText: `+${eff.value} 破绽`,
            floatKind: 'status'
          });
        } else if (eff.status === 'dianxue') {
          applyDianxue(enemy, eff.value, rng, events);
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
      b.phase = 'enemy_action';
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
      if (nxt === -1) {
        b.phase = 'enemy_action';
        b.activeSlotIndex = null;
      } else {
        b.slotCursor = nxt;
      }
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
      if (nxt === -1) {
        b.phase = 'enemy_action';
      } else {
        b.slotCursor = nxt;
      }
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

    // 凝神检查（带 damage 效果的招式消耗）
    const hasDamage = manual.effects.some((e) => e.op === 'damage');
    const usedFocus = hasDamage && b.player.focus;
    if (usedFocus) {
      b.player.focus = false;
    }

    // 重击消耗点穴
    let guaranteedCritMult: number | null = null;
    if (manual.heavy && b.enemy.dianxueLayers.length > 0) {
      const tier = b.enemy.dianxueLayers.shift()!;
      guaranteedCritMult = tier === 1 ? 2 : 1.5;
      events.push({
        type: 'dianxue_crit',
        slotIndex: slotIdx,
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
        const totalCritRate = Math.min(
          1,
          Math.max(0, b.player.critRate + critBonus + critPerCombo * preCombo)
        );
        manualCritMult = rng.chance(totalCritRate) ? 2 : 1;
      }
    }

    events.push({
      type: 'cast',
      slotIndex: slotIdx,
      text: `[槽${slotIdx + 1}] 使出「${manual.name}」${inst.level > 1 ? `Lv.${inst.level}` : ''}（耗内力 ${manual.cost}${isOpener ? '·起手' : ''}${linkMult < 1 ? '·接不上' : ''}）`
    });

    const manualDmg = resolveEffects(manual.effects, {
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
      isComboEffect: false,
      slotIndex: slotIdx
    });

    b.player.lastSkillDamage = manualDmg;

    // 收招自身效果结束后连击清零，再检测绝学
    if (manual.phase === 'finisher') {
      b.player.combo = 0;
    }

    // 写入连续成功出招序列
    b.player.seqIds.push(manual.id);

    // 若敌人已阵亡，立即胜利
    if (b.enemy.hp <= 0) {
      b.phase = 'victory';
      events.push({
        type: 'victory',
        text: `击败了 ${b.enemy.name}！`,
        floatTarget: 'banner',
        floatText: '胜 利',
        floatKind: 'combo'
      });
      return { nextState: b, nextRngState: rng.getState(), events };
    }

    // 检测 A. 顺序绝学（每回合最多一次）
    for (const combo of DATA.combos) {
      if (b.enemy.hp <= 0) break;
      if (combo.type !== 'sequence') continue;
      if (b.player.seqCombosTriggeredThisTurn.includes(combo.id)) continue;

      const len = combo.sequence.length;
      if (b.player.seqIds.length >= len) {
        const tail = b.player.seqIds.slice(b.player.seqIds.length - len);
        if (tail.every((val, i) => val === combo.sequence[i])) {
          b.player.seqCombosTriggeredThisTurn.push(combo.id);
          if (
            !knownDiscoveredCombos.includes(combo.id) &&
            !b.newlyDiscoveredCombos.includes(combo.id)
          ) {
            b.newlyDiscoveredCombos.push(combo.id);
          }

          events.push({
            type: 'combo_trigger',
            slotIndex: slotIdx,
            text: `★ 触发绝学【${combo.name}】！`,
            floatTarget: 'banner',
            floatText: `绝学 · ${combo.name}！`,
            floatKind: 'combo'
          });

          resolveEffects(combo.effects, {
            b,
            rng,
            events,
            isOpener: false,
            preCombo: b.player.combo,
            masteryExtra: 0,
            masteryMult: 1,
            usedFocus: false,
            linkMult: 1,
            manualCritMult: 1,
            isComboEffect: true,
            slotIndex: slotIdx
          });
        }
      }
    }

    if (b.enemy.hp <= 0) {
      b.phase = 'victory';
      events.push({
        type: 'victory',
        text: `击败了 ${b.enemy.name}！`,
        floatTarget: 'banner',
        floatText: '胜 利',
        floatKind: 'combo'
      });
      return { nextState: b, nextRngState: rng.getState(), events };
    }

    // 检测 B. 蓄势绝学（先判定是否已满且打出 release，否则累计配额）
    for (const combo of DATA.combos) {
      if (b.enemy.hp <= 0) break;
      if (combo.type !== 'meter') continue;
      const prog = b.meterProgress[combo.id];
      const isFull = Object.entries(combo.quotas).every(
        ([id, req]) => (prog[id] ?? 0) >= req
      );

      if (isFull && manual.id === combo.release) {
        if (
          !knownDiscoveredCombos.includes(combo.id) &&
          !b.newlyDiscoveredCombos.includes(combo.id)
        ) {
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
          b,
          rng,
          events,
          isOpener: false,
          preCombo: b.player.combo,
          masteryExtra: 0,
          masteryMult: 1,
          usedFocus: false,
          linkMult: 1,
          manualCritMult: 1,
          isComboEffect: true,
          slotIndex: slotIdx
        });

        // 清槽并可再次累计
        for (const key of Object.keys(combo.quotas)) {
          prog[key] = 0;
        }
      } else if (!isFull && combo.quotas[manual.id] !== undefined) {
        if ((prog[manual.id] ?? 0) < combo.quotas[manual.id]) {
          prog[manual.id] = (prog[manual.id] ?? 0) + 1;
        }
      }
    }

    if (b.enemy.hp <= 0) {
      b.phase = 'victory';
      events.push({
        type: 'victory',
        text: `击败了 ${b.enemy.name}！`,
        floatTarget: 'banner',
        floatText: '胜 利',
        floatKind: 'combo'
      });
      return { nextState: b, nextRngState: rng.getState(), events };
    }

    const nxt = nextNonEmptySlot(b.slots, slotIdx + 1);
    if (nxt === -1) {
      b.phase = 'enemy_action';
    } else {
      b.slotCursor = nxt;
    }
    return { nextState: b, nextRngState: rng.getState(), events };
  }

  // enemy_action
  b.activeSlotIndex = null;
  b.enemy.shield = 0; // 先清敌人护体

  const intent = b.enemy.intents[b.enemy.intentIndex];
  b.enemy.intentIndex = (b.enemy.intentIndex + 1) % b.enemy.intents.length;

  let dianxueTier: 0 | 1 | 2 = 0;
  if (b.enemy.dianxueLayers.length > 0) {
    dianxueTier = b.enemy.dianxueLayers.shift()!;
  }

  if (dianxueTier === 1) {
    events.push({
      type: 'enemy_skip',
      text: `${b.enemy.name}穴道受制，跳过本次行动！`,
      floatTarget: 'enemy',
      floatText: '点穴跳过',
      floatKind: 'status'
    });
    b.phase = 'turn_start';
    return { nextState: b, nextRngState: rng.getState(), events };
  }

  const weak = dianxueTier === 2;
  const weakNote = weak ? '（点穴弱化）' : '';

  switch (intent.type) {
    case 'attack': {
      const base = intent.value + b.enemy.alertBoost;
      let mult = 1;
      let chargeNote = '';
      if (b.enemy.chargeMult > 0) {
        mult = weak ? Math.min(b.enemy.chargeMult, 1.5) : b.enemy.chargeMult;
        chargeNote = `·蓄力×${mult}`;
        b.enemy.chargeMult = 0;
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
        text: `${b.enemy.name}攻击造成 ${dmg} 伤害${chargeNote}${weakNote}${shieldAbs > 0 ? `（护体抵消 ${shieldAbs}）` : ''}`,
        floatTarget: 'player',
        floatText: `-${dmg}`,
        floatKind: 'dmg'
      });
      break;
    }

    case 'defend': {
      const gain = weak ? Math.round(intent.value * 0.5) : intent.value;
      b.enemy.shield += gain;
      events.push({
        type: 'enemy_action',
        text: `${b.enemy.name}运功防御，获得 ${gain} 点护体${weakNote}`,
        floatTarget: 'enemy',
        floatText: `+${gain} 护体`,
        floatKind: 'shield'
      });
      break;
    }

    case 'charge': {
      b.enemy.chargeMult = weak ? 1.5 : 2;
      events.push({
        type: 'enemy_action',
        text: `${b.enemy.name}蓄力凝势（下次攻击 ×${b.enemy.chargeMult}）${weakNote}`,
        floatTarget: 'enemy',
        floatText: `蓄力×${b.enemy.chargeMult}`,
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
        text: `${b.enemy.name}施展散功，主角内力 -${actual}${weakNote}`,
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
      text: `气血耗尽，败于 ${b.enemy.name} 之手……`,
      floatTarget: 'banner',
      floatText: '战 败',
      floatKind: 'warn'
    });
  } else {
    b.phase = 'turn_start';
  }

  return { nextState: b, nextRngState: rng.getState(), events };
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
