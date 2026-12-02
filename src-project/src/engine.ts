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

/** 开局三选一的候选池：data 里标了 starter 的攻击招（单独一本也能打） */
export function draftPool(kind: 'start' | 'elite' | 'boss'): ManualDef[] {
  if (kind === 'start') return DATA.manuals.filter((m) => m.starter);
  return DATA.manuals;
}

/** 开局：不预置任何秘籍 —— 连续两次三选一，再进编排页，拖进招式槽后「开战」 */
export function createInitialRun(seed: string): RunState {
  const cleanSeed = seed.trim() || '123456';
  const rs = hashSeed(cleanSeed);
  const { cards, nextRngState } = rollDraftCards(1, null, rs, draftPool('start'));
  return {
    seed: cleanSeed,
    rngState: nextRngState,
    screen: 'draft',
    nodeIndex: 0,
    completedNodes: DATA.chapter.nodes.map(() => false),
    hp: 50,
    maxHp: 50,
    maxQi: 10,
    gold: DATA.shop.startGold,
    shopLevel: 1,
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
    draftQueue: ['start'],
    stage: null
  };
}

/** 功力：每升一级 +50%；真传再 +50%（相当于多一级） */
export function getMasteryExtra(level: 1 | 2 | 3, trueForm = false): number {
  return (level - 1) * 0.5 + (trueForm ? 0.5 : 0);
}

export function getMasteryMult(level: 1 | 2 | 3, trueForm = false): number {
  return 1 + getMasteryExtra(level, trueForm);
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

/**
 * 刷新藏经阁花费（≈ MainManager.GetCurrentRerollCosts + CardDeck.GetRerollCost）
 * 原式 14+2×(level−1)；本局用已胜场数代替关卡等级，底数缩为 8。
 */
export function getRerollCost(wins: number): number {
  return DATA.shop.rerollBase + DATA.shop.rerollPerWin * wins;
}

/**
 * 提升藏经阁等级花费（≈ ItemUpgradeButton.GetNextShopTierCost）
 * 原式 1→800、2→1200、3→2000、4→3500，其后 ((t+2)^1.8 − 5(t+1) + 3)×1000。
 * 按局内银两约 ÷32。
 */
export function getShopUpgradeCost(shopLevel: number): number {
  switch (shopLevel) {
    case 1: return 25;
    case 2: return 38;
    case 3: return 63;
    case 4: return 109;
    default: {
      const t = Math.max(5, shopLevel);
      return Math.max(120, Math.round(((t + 2) ** 1.8 - 5 * (t + 1) + 3) * (1000 / 32)));
    }
  }
}

/**
 * 品阶累计阈值 0–100（≈ ItemHelpers.GetRarityChanceForShopTier）
 * shang：掷出 < shang 为上品；< liang 为良品；其余凡品。
 * 高等级同时解锁更高品阶（1 级无上品，2 级起出现上品）。
 */
export function getRarityChanceForShopLevel(level: number): { shang: number; liang: number } {
  const t = Math.max(1, level);
  const shang = t <= 1 ? 0 : Math.min(40, 4 * (t - 1));
  const liang = Math.min(85, shang + 14 + 10 * (t - 1));
  return { shang, liang };
}

/** 真传独立概率（0–1），随藏经阁等级上升 */
export function getTrueFormChance(level: number): number {
  const t = Math.max(1, level);
  return Math.min(DATA.shop.trueFormCap, DATA.shop.trueFormBase + DATA.shop.trueFormPerLevel * (t - 1));
}

/** 掷品阶（≈ ItemHelpers.GetRarityForShopTier：先高等级） */
export function rollRarityForShopLevel(rng: SeededRng, level: number): 1 | 2 | 3 {
  const { shang, liang } = getRarityChanceForShopLevel(level);
  const roll = rng.rng() * 100;
  if (roll < shang) return 3;
  if (roll < liang) return 2;
  return 1;
}

/** 本轮藏经阁用于掷骰的有效等级：藏经阁等级 + 关底/精英的稀有度加成 */
export function shopOddsLevel(run: RunState): number {
  const bonus = DATA.chapter.rewards[run.draftRewardKind]?.rarity_bonus ?? 0;
  return run.shopLevel + bonus;
}

function pickManualOfRarity(pool: ManualDef[], rarity: 1 | 2 | 3, usedIds: Set<string>, rng: SeededRng): ManualDef | null {
  const unused = pool.filter((m) => !usedIds.has(m.id));
  if (!unused.length) return null;
  let cands = unused.filter((m) => m.rarity === rarity);
  if (!cands.length) cands = unused.filter((m) => m.rarity <= rarity);
  if (!cands.length) cands = unused;
  return cands[Math.floor(rng.rng() * cands.length)] ?? null;
}

export function rollDraftCards(
  shopLevel: number,
  locked: DraftCard | null,
  rngState: number,
  pool: ManualDef[] = DATA.manuals
): { cards: DraftCard[]; nextRngState: number } {
  const rng = new SeededRng(rngState);
  const cards: DraftCard[] = [];
  const usedIds = new Set<string>();

  if (locked && MANUAL_MAP[locked.id]) {
    cards.push({ id: locked.id, locked: true, trueForm: !!locked.trueForm });
    usedIds.add(locked.id);
  }

  while (cards.length < 3) {
    const rarity = rollRarityForShopLevel(rng, shopLevel);
    const picked = pickManualOfRarity(pool, rarity, usedIds, rng);
    if (!picked) break;
    usedIds.add(picked.id);
    const trueForm = rng.chance(getTrueFormChance(shopLevel));
    cards.push({ id: picked.id, locked: false, trueForm });
  }

  return { cards, nextRngState: rng.getState() };
}

export function rerollDraftCards(
  currentCards: DraftCard[],
  shopLevel: number,
  rngState: number,
  pool: ManualDef[] = DATA.manuals
): { cards: DraftCard[]; nextRngState: number } {
  const locked = currentCards.find((c) => c.locked) ?? null;
  return rollDraftCards(shopLevel, locked, rngState, pool);
}

/** 花钱刷新当前三选一（≈ CardDeck.ReduceGoldAndReroll / RerollButton） */
export function refreshShop(run: RunState): RunState | null {
  const cost = getRerollCost(run.wins);
  if (run.gold < cost) return null;
  const { cards, nextRngState } = rerollDraftCards(
    run.draftCards,
    shopOddsLevel(run),
    run.rngState,
    draftPool(run.draftRewardKind)
  );
  return {
    ...run,
    gold: run.gold - cost,
    rngState: nextRngState,
    draftCards: cards,
    draftRerolls: run.draftRerolls + 1
  };
}

/**
 * 花钱提升藏经阁等级，并免费刷新当前报价
 * （≈ ItemUpgradeButton.UpgradeShop：shopTier+=1，再 ReduceGoldAndReroll(0)）
 */
export function upgradeShop(run: RunState): RunState | null {
  if (run.shopLevel >= DATA.shop.maxLevel) return null;
  const cost = getShopUpgradeCost(run.shopLevel);
  if (run.gold < cost) return null;
  const next: RunState = { ...run, gold: run.gold - cost, shopLevel: run.shopLevel + 1 };
  const { cards, nextRngState } = rerollDraftCards(
    next.draftCards,
    shopOddsLevel(next),
    next.rngState,
    draftPool(next.draftRewardKind)
  );
  return { ...next, rngState: nextRngState, draftCards: cards };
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
  const trueForm = !!(a.trueForm || b.trueForm);

  return {
    ...run,
    library: run.library
      .filter((m) => m.uid !== dropUid)
      .map((m) => (m.uid === keepUid ? { ...m, level: newLevel, trueForm } : m)),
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
  const odds = run.shopLevel + (reward.rarity_bonus ?? 0);
  const { cards, nextRngState } = rollDraftCards(odds, null, run.rngState, draftPool(kind));
  return {
    ...run,
    rngState: nextRngState,
    draftCards: cards,
    draftRerolls: 0,
    draftRewardKind: kind,
    draftQueue: rest,
    lockedCardId: null,
    screen: 'draft'
  };
}

/** 抽卡（选/跳过）之后：开局要连抽两次才进编排页；否则继续队列或回地图 */
export function afterDraft(run: RunState): RunState {
  if (run.draftRewardKind === 'start') {
    if (run.draftQueue[0] === 'start') return openDraft(run);
    return { ...run, screen: 'prep', draftCards: [], draftRewardKind: 'elite' };
  }
  return openDraft(run);
}

/** 选一张秘籍：收入背包（不自动上阵，由玩家在编排页拖进对应类型的槽） */
export function pickDraftCard(run: RunState, cardId: string): RunState {
  if (run.library.length >= MAX_LIBRARY_SIZE) return run;
  const card = run.draftCards.find((c) => c.id === cardId);
  const newInst: ManualInstance = { uid: `m_${run.nextUid}`, id: cardId, level: 1, trueForm: !!card?.trueForm };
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
