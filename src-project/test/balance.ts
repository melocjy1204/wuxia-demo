// 整章平衡模拟（实时引擎，固定步长无头跑）：npx tsx test/balance.ts [局数]
// naive = 开局 / 每次抽卡都拿第一张，放进第一个类型匹配的空槽，从不调整顺序
// combo = 抽卡优先拿绝学配方与内功/轻功；每次进副本前用「木桩试打」（实时引擎跑 10 秒）挑伤害最高的排列（副本内锁定）
// 路线：naive 每行都选第一个节点；combo 选还缺的配方件最多的流派，血少时避开精英、第三行血少去客栈
import {
  createInitialRun, startStage, runStageHeadless, pickDraftCard, afterDraft, getRerollCost,
  getShopUpgradeCost, refreshShop, upgradeShop,
  MAX_LIBRARY_SIZE, previewSequenceCombos, quickEquipSlot, canPlace, draftPool, getStageDef, stageWaves, enterNode, currentRow
} from '../src/engine';
import type { RouteNode } from '../src/types';
import { createWorld, simulateWorld, stepWorld, DT } from '../src/rt/world';
import { DATA, MANUAL_MAP } from '../src/data';
import type { ManualInstance, RunState } from '../src/types';

type Policy = 'naive' | 'combo';
const N = Number(process.argv[2] ?? 200);
const DEBUG = !!process.env.DEBUG;
if (process.env.PULL) (DATA.chapter as any).schoolPull = Number(process.env.PULL);
const ROUTE_MODE = process.env.ROUTE ?? '';
if (process.env.HEAL) DATA.realtime.stageHeal = Number(process.env.HEAL);
if (process.env.EVHEAL) (DATA.chapter as any).eventHeal = Number(process.env.EVHEAL);
if (process.env.DMG) DATA.realtime.enemyDmgScale = Number(process.env.DMG);
// 实时版：吐纳（回内力）是续航核心，排第一；其后是绝学配方件
const PRIORITY = ['tuna', 'kaishan', 'chansi', 'youlong', 'ningshen', 'huifeng', 'duoming', 'yiyang', 'huagong', 'luohan', 'jinzhong', 'lianhuan'];
const PASSIVE_PRIORITY = ['yijin', 'jiuyang', 'zixia', 'lingbo', 'tiyun', 'caoshang'];
const MOVE_SLOTS = DATA.slots.map((s, i) => (s.type === 'move' ? i : -1)).filter((i) => i >= 0);

function rngLite(seed: number) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** 木桩试打：同一套路对一个不还手的高血木桩打 25 秒（看持续输出，不只看开局爆发），记总伤害 + 护体 */
function scoreRoutine(run: RunState, slots: Array<string | null>): number {
  const lib = new Map(run.library.map((m) => [m.uid, m]));
  const w = createWorld({
    hp: 9999, maxHp: 9999, maxQi: run.maxQi, slots: slots.map((u) => (u ? lib.get(u) ?? null : null)),
    length: 3000, events: [{ type: 'wave', x: 700, kind: 'minion', enemies: ['guard'] }], rngState: 777
  });
  const dummy = w.units[1];
  dummy.hp = dummy.maxHp = 99999; dummy.intents = [{ type: 'defend', value: 0 }]; dummy.armor = 0; dummy.speed = 0;
  let shield = 0;
  for (let i = 0; i < 25 / DT; i++) { stepWorld(w); w.events.length = 0; shield = Math.max(shield, w.hero.status.buffs.shield.quantity); }
  return w.stats.dmgDealt + shield * 0.8;
}

function arrange(run: RunState, rnd: () => number): Array<string | null> {
  // 被动：各挑最好的一本
  let base: Array<string | null> = DATA.slots.map(() => null);
  for (const t of ['neigong', 'qinggong'] as const) {
    const idx = DATA.slots.findIndex((s) => s.type === t);
    const best = run.library.filter((m) => MANUAL_MAP[m.id].slot === t).sort((a, b) => PASSIVE_PRIORITY.indexOf(a.id) - PASSIVE_PRIORITY.indexOf(b.id) || Number(!!b.trueForm) - Number(!!a.trueForm) || b.level - a.level)[0];
    if (best) base[idx] = best.uid;
  }
  const moves = run.library.filter((m) => MANUAL_MAP[m.id].slot === 'move').map((m) => m.uid);
  const n = MOVE_SLOTS.length;
  const build = (order: string[]) => { const s = [...base]; MOVE_SLOTS.forEach((k, j) => (s[k] = order[j] ?? null)); return s; };
  let best = build(moves.slice(0, n)), bestScore = scoreRoutine(run, best);
  // 候选：所有子集的所有排列（≤ 600 个，超出则随机抽样）—— 「懂套路的玩家」会反复试排
  const perms: string[][] = [];
  const rec = (cur: string[], rest: string[]) => {
    if (cur.length) perms.push(cur);
    if (cur.length >= n) return;
    rest.forEach((u, i) => rec([...cur, u], rest.filter((_, j) => j !== i)));
  };
  if (moves.length <= 5) rec([], moves);
  else for (let t = 0; t < 600; t++) {
    const pool = [...moves];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    perms.push(pool.slice(0, 2 + Math.floor(rnd() * (n - 1))));
  }
  const seen = new Set<string>();
  for (const o of perms) {
    const key = o.map((u) => run.library.find((m) => m.uid === u)!.id).join('>');
    if (seen.has(key)) continue; seen.add(key);
    const s = build(o); const sc = scoreRoutine(run, s); if (sc > bestScore) { bestScore = sc; best = s; }
  }
  return best;
}

function equipNaive(run: RunState): RunState {
  let slots = run.slots;
  for (const m of run.library) slots = quickEquipSlot(slots, run.library, m.uid);
  return { ...run, slots };
}

function draft(run: RunState, policy: Policy): RunState {
  if (run.library.length >= MAX_LIBRARY_SIZE) return afterDraft({ ...run, gold: run.gold + 5 });
  if (policy === 'naive') return pickDraftCard(run, run.draftCards[0].id);
  const owned = new Set(run.library.map((m) => m.id));
  const hasType = (t: string) => run.library.some((m) => MANUAL_MAP[m.id].slot === t);
  const score = (id: string, trueForm = false) => {
    const m = MANUAL_MAP[id];
    const tf = trueForm ? 8 : 0;
    if (m.slot !== 'move') return (hasType(m.slot) ? 1 : 30 - PASSIVE_PRIORITY.indexOf(id)) + tf;
    const rnk = PRIORITY.indexOf(id);
    return (owned.has(id) && id !== 'kaishan' && id !== 'tuna' ? 0 : 40) - rnk + tf;
  };
  let r = run;
  // 有余钱时先升一级藏经阁（留出两次刷新的银两）
  if (r.draftRewardKind !== 'start' && r.shopLevel < 3 && r.gold >= getShopUpgradeCost(r.shopLevel) + getRerollCost(r.wins) * 2) {
    const up = upgradeShop(r);
    if (up) r = up;
  }
  if (r.draftRewardKind !== 'start' && !r.draftCards.some((c) => score(c.id, !!c.trueForm) > 30) && r.gold >= getRerollCost(r.wins) && r.draftRerolls < 1) {
    const rr = refreshShop(r);
    if (rr) r = rr;
  }
  const pick = [...r.draftCards].sort((a, b) => score(b.id, !!b.trueForm) - score(a.id, !!a.trueForm))[0];
  return pickDraftCard(r, pick.id);
}

/** 路线选择 */
function chooseNode(run: RunState, policy: Policy): RouteNode {
  const row = currentRow(run);
  if (policy === 'naive' || row.length === 1) return row[0];
  if (ROUTE_MODE.startsWith('prefer:')) { const want = ROUTE_MODE.slice(7).split(','); return row.find((n) => want.includes(n.stage ?? '') && n.kind !== 'elite') ?? row.find((n) => n.kind === 'rest') ?? row.find((n) => n.kind === 'fight') ?? row[0]; }
  if (ROUTE_MODE.startsWith('school:')) { const s = ROUTE_MODE.slice(7); if (row.some((n) => n.kind === 'rest')) return run.hp / run.maxHp < 0.75 ? row.find((n) => n.kind === 'rest')! : row.find((n) => n.kind === 'event')!; return [...row].sort((a, b) => Number(b.school === s) - Number(a.school === s) - (b.kind === 'elite' ? 2 : 0) + (a.kind === 'elite' ? 2 : 0))[0]; }
  if (ROUTE_MODE === 'classic') return row.find((n) => n.stage === 'dukou' || n.stage === 'luwei' || n.kind === 'rest' || n.kind === 'boss') ?? row[0];
  if (ROUTE_MODE === 'first') return row.find((n) => n.kind === 'rest') ?? row.find((n) => n.kind === 'fight') ?? row[0];
  const hpPct = run.hp / run.maxHp;
  if (row.some((n) => n.kind === 'rest')) return hpPct < 0.75 ? row.find((n) => n.kind === 'rest')! : row.find((n) => n.kind === 'event')!;
  const owned = new Set(run.library.map((m) => m.id));
  // 缺什么补什么：还缺的核心招式 + 还空着的内功 / 轻功槽（被动对续航最关键，权重 ×2）
  const hasType = (t: string) => run.library.some((m) => MANUAL_MAP[m.id].slot === t);
  const want = (n: RouteNode) =>
    PRIORITY.slice(0, 6).filter((id) => !owned.has(id) && MANUAL_MAP[id].school === n.school).length +
    2 * PASSIVE_PRIORITY.filter((id) => MANUAL_MAP[id].school === n.school && !hasType(MANUAL_MAP[id].slot)).length +
    (n.kind === 'elite' ? -2 : 0);
  return [...row].sort((a, b) => want(b) - want(a))[0];
}

interface Result { win: boolean; diedAt: string; combos: number; secs: number[]; fights: number; dmgTaken: number; dodges: number }

function simulate(seed: string, policy: Policy): Result {
  const rnd = rngLite(seed.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  let run = createInitialRun(seed);
  const secs: number[] = []; let dmgTaken = 0, dodges = 0;
  for (let guard = 0; guard < 200; guard++) {
    if (run.screen === 'victory') return { win: true, diedAt: '', combos: run.discoveredCombos.length, secs, fights: secs.length, dmgTaken, dodges };
    if (run.screen === 'prep' && run.draftCards.length) { run = draft(run, policy); continue; }
    if (run.screen === 'prep') {
      const node = chooseNode(run, policy);
      if (node.stage) run = policy === 'combo' ? { ...run, slots: arrange(run, rnd) } : equipNaive(run);
      const res = enterNode(run, node.id);
      if (!res) throw new Error('cannot enter ' + node.id);
      run = res.run;
      continue;
    }
    if (run.screen === 'stage') {
      const stage = getStageDef(run)!;
      const { outcome, world } = runStageHeadless(run);
      if (DEBUG) console.log(policy, stage.id, run.slots.map((u) => (u ? run.library.find((m) => m.uid === u)!.id : "-")).join(","), outcome.next, world.t.toFixed(1), JSON.stringify(world.stats), world.h.fizzles, JSON.stringify(world.h.combosTriggered));
      secs.push(world.t); dmgTaken += world.stats.dmgTaken; dodges += world.stats.dodges;
      if (outcome.next === 'defeat') {
        const wv = world.waves.findIndex((x) => x.state !== 'cleared');
        const wave = stageWaves(stage)[wv];
        return { win: false, diedAt: `${stage.name}·${wave?.title ?? wave?.enemies.join('+')}`, combos: outcome.run.discoveredCombos.length, secs, fights: secs.length, dmgTaken, dodges };
      }
      run = outcome.run;
      continue;
    }
    throw new Error('unexpected screen ' + run.screen);
  }
  throw new Error('loop');
}

const t0 = Date.now();
for (const policy of ['naive', 'combo'] as Policy[]) {
  let wins = 0, comboSum = 0, secSum = 0, secN = 0; const deaths: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    const r = simulate(`bal${i}`, policy);
    if (r.win) wins++; else deaths[r.diedAt] = (deaths[r.diedAt] ?? 0) + 1;
    comboSum += r.combos; r.secs.forEach((s) => { secSum += s; secN++; });
  }
  console.log(`\n[${policy}] 通关 ${wins}/${N} = ${(wins / N * 100).toFixed(1)}% · 平均已悟绝学 ${(comboSum / N).toFixed(2)} · 平均每个副本 ${(secSum / Math.max(1, secN)).toFixed(1)} 秒`);
  for (const [k, v] of Object.entries(deaths).sort((a, b) => b[1] - a[1])) console.log(`  败于 ${k}: ${v}`);
}
console.log(`\n用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
