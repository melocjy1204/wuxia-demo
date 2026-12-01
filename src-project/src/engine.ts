import { COMBO_MAP, DATA, MANUAL_MAP } from './data';
import { SeededRng, hashSeed } from './rng';
import type { DraftCard, IntentDef, ManualDef, ManualInstance, RunState, SequenceComboDef, StageDef, StageEventDef } from './types';
import { createWorld, freshMeter, simulateWorld, type World } from './rt/world';
export { freshMeter };

export const MAX_LIBRARY_SIZE = 12;
export const MAX_SLOTS_SIZE = DATA.slots.length;
export const LOCK_COST = 8;
export const FORGET_REFUND = 5;
export const SKIP_BONUS = 5;

const RARITY_BASE_WEIGHT: Record<number, number> = {
  1: 60,
  2: 30,
  3: 10
};

/** 开局三选一的候选池：data 里标了 starter 的攻击招（单独一本也能打） */
export function draftPool(kind: 'start' | 'elite' | 'boss'): ManualDef[] {
  if (kind === 'start') return DATA.manuals.filter((m) => m.starter);
  return DATA.manuals;
}

/** 开局：不预置任何秘籍 —— 先三选一，选完直接进编排页，拖进招式槽后「开战」 */
export function createInitialRun(seed: string): RunState {
  const cleanSeed = seed.trim() || '123456';
  const rs = hashSeed(cleanSeed);
  const { cards, nextRngState } = rollDraftCards(0, null, rs, draftPool('start'));
  return {
    seed: cleanSeed,
    rngState: nextRngState,
    screen: 'draft',
    nodeIndex: 0,
    completedNodes: DATA.chapter.nodes.map(() => false),
    hp: 50,
    maxHp: 50,
    maxQi: 10,
    gold: 0,
    slotsCount: DATA.slots.filter((s) => s.unlocked).length,
    library: [],
    slots: DATA.slots.map(() => null),
    discoveredCombos: [],
    wins: 0,
    lockedCardId: null,
    enemyAlert: false,
    nextUid: 1,
    draftCards: cards,
    draftRerolls: 0,
    draftRewardKind: 'start',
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
    .map((uid, i) => (uid && DATA.slots[i]?.type === 'move' ? libMap.get(uid)?.id ?? null : null))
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
  rngState: number,
  pool: ManualDef[] = DATA.manuals
): { cards: DraftCard[]; nextRngState: number } {
  const rng = new SeededRng(rngState);
  const cards: DraftCard[] = [];
  const usedIds = new Set<string>();

  if (lockedCardId && MANUAL_MAP[lockedCardId]) {
    cards.push({ id: lockedCardId, locked: true });
    usedIds.add(lockedCardId);
  }

  while (cards.length < 3) {
    const remaining = pool.filter((m) => !usedIds.has(m.id));
    const picked = weightedPickManual(remaining, rarityBonus, rng);
    usedIds.add(picked.id);
    cards.push({ id: picked.id, locked: false });
  }

  return { cards, nextRngState: rng.getState() };
}

export function rerollDraftCards(
  currentCards: DraftCard[],
  rarityBonus: number,
  rngState: number,
  pool: ManualDef[] = DATA.manuals
): { cards: DraftCard[]; nextRngState: number } {
  const locked = currentCards.find((c) => c.locked) ?? null;
  return rollDraftCards(rarityBonus, locked ? locked.id : null, rngState, pool);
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
    stage: { node: run.nodeIndex, wave: 0, qi: DATA.realtime.startQi, meter: freshMeter(), taken: [], eliteLoot: 0 }
  };
}

export interface StageOutcome {
  run: RunState;
  /** 'draft' = 副本结束进入三选一；'victory' = 章节通关；'defeat' = 阵亡 */
  next: 'draft' | 'victory' | 'defeat';
  goldGain: number;
  slotGain: number;
}

/** 当前副本的实时世界（套路在此锁定：之后整个副本都用这份 slots） */
export function createStageWorld(run: RunState): World {
  const stage = getStageDef(run.nodeIndex);
  if (!stage) throw new Error('not a stage node');
  const libMap = new Map(run.library.map((m) => [m.uid, m]));
  return createWorld({
    hp: run.hp,
    maxHp: run.maxHp,
    maxQi: run.maxQi,
    qi: DATA.realtime.startQi,
    slots: run.slots.map((u) => (u ? libMap.get(u) ?? null : null)),
    length: stage.length,
    events: stage.events,
    rngState: run.rngState,
    known: run.discoveredCombos,
    alert: run.enemyAlert
  });
}

/**
 * 副本打完后的结算（≈ BattleManager.BattleOver → MainManager.BattleClear）：
 * 气血原样带走；银两 = 路上拾取 + 击杀赏金（战斗中已静默累加）；关底：招式槽 +1，
 * 然后依次三选一（关底 1 次 + 精英各 1 次）；最后一关直接通关。
 */
export function finishStage(run: RunState, w: World): StageOutcome {
  const discovered = Array.from(new Set([...run.discoveredCombos, ...w.newly]));
  if (w.status !== 'cleared') {
    return { run: { ...run, hp: 0, rngState: w.rng.getState(), discoveredCombos: discovered, stage: null }, next: 'defeat', goldGain: w.gold, slotGain: 0 };
  }
  let r: RunState = {
    ...run,
    rngState: w.rng.getState(),
    discoveredCombos: discovered,
    // 过关调息：回复 stageHeal × 最大气血（波次之间不回，副本之间回一部分）
    hp: Math.max(1, Math.min(run.maxHp, Math.round(w.hero.hp + run.maxHp * DATA.realtime.stageHeal))),
    gold: run.gold + w.gold,
    wins: run.wins + w.eliteKills + 1,
    enemyAlert: false,
    stage: null
  };
  const completed = [...r.completedNodes];
  completed[r.nodeIndex] = true;
  r = { ...r, completedNodes: completed };
  if (r.nodeIndex >= DATA.chapter.nodes.length - 1) {
    return { run: { ...r, screen: 'victory' }, next: 'victory', goldGain: w.gold, slotGain: 0 };
  }
  const slotGain = 0;
  const queue: Array<'elite' | 'boss'> = [...Array(DATA.chapter.rewards.boss.draws).fill('boss'), ...Array(w.eliteLoot).fill('elite')];
  return { run: openDraft({ ...r, draftQueue: queue }), next: 'draft', goldGain: w.gold, slotGain };
}

/** 无头打完当前副本 */
export function runStageHeadless(run: RunState, maxSeconds = 900): { outcome: StageOutcome; world: World } {
  const w = simulateWorld(createStageWorld(run), maxSeconds);
  return { outcome: finishStage(run, w), world: w };
}

/** 从 draftQueue 取下一次三选一；队列空则回地图前往下一站 */
export function openDraft(run: RunState): RunState {
  const [kind, ...rest] = run.draftQueue;
  if (!kind) return { ...run, nodeIndex: run.nodeIndex + 1, screen: 'map' };
  const reward = DATA.chapter.rewards[kind];
  const { cards, nextRngState } = rollDraftCards(reward.rarity_bonus, run.lockedCardId, run.rngState, draftPool(kind));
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
  // 开局三选一之后直接进编排页（第一站），由玩家拖秘籍进槽再开战
  if (run.draftRewardKind === 'start') return { ...run, screen: 'prep', draftCards: [], draftRewardKind: 'elite' };
  return openDraft(run);
}

/** 选一张秘籍：入藏经阁（不自动上阵，由玩家在编排页拖进对应类型的槽） */
export function pickDraftCard(run: RunState, cardId: string): RunState {
  if (run.library.length >= MAX_LIBRARY_SIZE) return run;
  const newInst: ManualInstance = { uid: `m_${run.nextUid}`, id: cardId, level: 1 };
  return afterDraft({
    ...run,
    library: [...run.library, newInst],
    nextUid: run.nextUid + 1,
    lockedCardId: run.lockedCardId === cardId ? null : run.lockedCardId
  });
}

// ======================= 套路编排（拖拽插入） =======================

export const slotTypeAt = (i: number) => DATA.slots[i]?.type;

/** 这本秘籍能否放进第 i 格（类型匹配且已解锁） */
export function canPlace(manualId: string, i: number): boolean {
  const layout = DATA.slots[i];
  return !!layout && layout.unlocked && MANUAL_MAP[manualId]?.slot === layout.type;
}

/** 同类型槽的下标（招式槽 0..5 是一段，内功 / 轻功各一格） */
function segmentOf(i: number): number[] {
  const t = slotTypeAt(i);
  return DATA.slots.map((s, k) => (s.type === t && s.unlocked ? k : -1)).filter((k) => k >= 0);
}

function segInsert(seg: Array<string | null>, uid: string, to: number): Array<string | null> {
  const next = [...seg];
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
    next.splice(gap, 1);
    next.splice(to - 1, 0, uid);
    return next;
  }
  next.splice(to, 0, uid);
  next.pop();
  return next;
}

/** 招式槽内移动：从 from 拿出，插到 to（只在同类型槽之间） */
export function moveSlot(slots: Array<string | null>, from: number, to: number): Array<string | null> {
  if (from === to || slotTypeAt(from) !== slotTypeAt(to)) return slots;
  const seg = segmentOf(from);
  const fi = seg.indexOf(from), ti = seg.indexOf(to);
  if (fi < 0 || ti < 0) return slots;
  const vals = seg.map((k) => slots[k]);
  const [item] = vals.splice(fi, 1);
  vals.splice(ti, 0, item);
  const next = [...slots];
  seg.forEach((k, j) => (next[k] = vals[j]));
  return next;
}

/**
 * 把一本秘籍放进第 to 格（类型不符则不动）：
 * - 已在同段槽里 → 等同 moveSlot；
 * - 招式段：插入并把后面的往后挤（吃掉最近的空槽；全满时最后一格被挤下）；
 * - 内功 / 轻功：单格，直接替换（原来那本回藏经阁）。
 */
export function insertIntoSlots(slots: Array<string | null>, library: ManualInstance[], uid: string, to: number): Array<string | null> {
  const inst = library.find((m) => m.uid === uid);
  if (!inst || !canPlace(inst.id, to)) return slots;
  const cur = slots.indexOf(uid);
  if (cur !== -1 && slotTypeAt(cur) === slotTypeAt(to)) return moveSlot(slots, cur, to);
  const base = slots.map((s) => (s === uid ? null : s));
  const seg = segmentOf(to);
  const vals = segInsert(seg.map((k) => base[k]), uid, seg.indexOf(to));
  const next = [...base];
  seg.forEach((k, j) => (next[k] = vals[j]));
  return next;
}

/** 「上阵」按钮：放进第一个类型匹配的空槽（没有空槽就放进该类型最后一格） */
export function quickEquipSlot(slots: Array<string | null>, library: ManualInstance[], uid: string): Array<string | null> {
  const inst = library.find((m) => m.uid === uid);
  if (!inst || slots.includes(uid)) return slots;
  const idx = DATA.slots.findIndex((_, i) => canPlace(inst.id, i) && slots[i] === null);
  if (idx !== -1) return insertIntoSlots(slots, library, uid, idx);
  return slots;
}

/** 敌人意图（编排页情报用）：实时战斗里按顺序循环，每隔一个出手间隔放一个 */
export function formatIntent(intent: IntentDef, alertBoost: number): string {
  switch (intent.type) {
    case 'attack':
      return `⚔️ 攻击 ${intent.value + alertBoost}`;
    case 'defend':
      return `🛡️ 护体 +${intent.value}`;
    case 'charge':
      return `🔥 蓄力（下一击×2）`;
    case 'drain':
      return `💧 削内力 ${intent.value}`;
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
