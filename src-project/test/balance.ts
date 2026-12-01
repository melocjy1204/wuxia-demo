// 整章平衡模拟：npx tsx test/balance.ts [局数]
// naive  = 开局套路不动，抽卡永远拿第一张（自动放进第一个空槽），从不调整顺序
// combo  = 抽卡优先拿绝学配方，每次进副本前用「木桩试打」挑出伤害最高的排列（副本内套路锁定）
import {
  createInitialRun, createWaveBattle, runToEnd, resolveWaveVictory, startStage, collectPickup,
  getStageDef, stageWaves, pickDraftCard, afterDraft, rerollDraftCards, getRerollCost, createEncounter, stepBattle,
  MAX_LIBRARY_SIZE, previewSequenceCombos
} from '../src/engine';
import { DATA } from '../src/data';
import type { RunState } from '../src/types';

type Policy = 'naive' | 'combo';
const N = Number(process.argv[2] ?? 200);
const PRIORITY = ['kaishan', 'chansi', 'youlong', 'ningshen', 'huifeng', 'duoming', 'yiyang', 'huagong', 'luohan', 'jinzhong', 'lianhuan', 'tuna'];

function rngLite(seed: number) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }

function scoreRoutine(run: RunState, slots: Array<string | null>): number {
  const r = { ...run, slots, hp: 9999, maxHp: 9999, enemyAlert: false };
  const b = createEncounter(r, ['guard']);
  b.enemies[0].hp = b.enemies[0].maxHp = 99999;
  b.enemies[0].intents = [{ type: 'defend', value: 0 }];
  b.player.critRate = 0.1;
  let st = b, rs = 777, shield = 0;
  for (let g = 0; g < 400 && st.turn <= 4; g++) {
    if (st.phase === 'enemy_action') shield += st.player.shield;
    const res = stepBattle(st, rs, []); st = res.nextState; rs = res.nextRngState;
  }
  return 99999 - st.enemies[0].hp + shield * 0.8;
}

function bestRoutine(run: RunState, rnd: () => number): Array<string | null> {
  const uids = run.library.map((m) => m.uid);
  const n = run.slotsCount;
  let best = run.slots, bestScore = scoreRoutine(run, run.slots);
  // 构造候选：把每个可凑齐的顺序绝学连续摆放（前面可放吐纳诀），其余随机补位
  const seqs = DATA.combos.filter((c) => c.type === 'sequence') as Array<{ sequence: string[] }>;
  for (const c of seqs) {
    const used = new Set<string>();
    const recipe = c.sequence.map((id) => { const m = run.library.find((x) => x.id === id && !used.has(x.uid)); if (m) used.add(m.uid); return m?.uid; });
    if (recipe.some((u) => !u) || recipe.length > n) continue;
    for (let t = 0; t < 40; t++) {
      const rest = uids.filter((u) => !used.has(u));
      for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
      const pos = Math.floor(rnd() * (n - recipe.length + 1));
      const slots: Array<string | null> = rest.slice(0, n - recipe.length);
      slots.splice(Math.min(pos, slots.length), 0, ...(recipe as string[]));
      while (slots.length < n) slots.push(null);
      const sc = scoreRoutine(run, slots);
      if (sc > bestScore) { bestScore = sc; best = slots; }
    }
  }
  for (let t = 0; t < 160; t++) {
    const pool = [...uids];
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const slots: Array<string | null> = pool.slice(0, n);
    while (slots.length < n) slots.push(null);
    const s = scoreRoutine(run, slots);
    if (s > bestScore) { bestScore = s; best = slots; }
  }
  return best;
}

function draft(run: RunState, policy: Policy): RunState {
  if (run.library.length >= MAX_LIBRARY_SIZE) return afterDraft({ ...run, gold: run.gold + 5 });
  if (policy === 'naive') return pickDraftCard(run, run.draftCards[0].id);
  const rank = (id: string) => PRIORITY.indexOf(id);
  let r = run;
  const owned = new Set(r.library.map((m) => m.id));
  const useful = (id: string) => rank(id) <= 7 && (!owned.has(id) || id === 'kaishan');
  if (!r.draftCards.some((c) => useful(c.id)) && r.gold >= getRerollCost(r.wins, r.draftRerolls) && r.draftRerolls < 1) {
    const rr = rerollDraftCards(r.draftCards, DATA.chapter.rewards[r.draftRewardKind].rarity_bonus, r.rngState);
    r = { ...r, gold: r.gold - getRerollCost(r.wins, r.draftRerolls), draftCards: rr.cards, rngState: rr.nextRngState, draftRerolls: r.draftRerolls + 1 };
  }
  const pick = [...r.draftCards].sort((a, b) => (useful(b.id) ? 1 : 0) - (useful(a.id) ? 1 : 0) || rank(a.id) - rank(b.id))[0];
  return pickDraftCard(r, pick.id);
}

interface Result { win: boolean; diedAt: string; hpAtFinalBoss: number; combos: number; bossRoutineCombo: boolean }

function simulate(seed: string, policy: Policy): Result {
  const rnd = rngLite(seed.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  let run = createInitialRun(seed);
  let hpAtFinalBoss = -1; let bossRoutineCombo = false;
  for (let guard = 0; guard < 200; guard++) {
    if (run.screen === 'victory') return { win: true, diedAt: '', hpAtFinalBoss, combos: run.discoveredCombos.length, bossRoutineCombo };
    if (run.screen === 'map') {
      const node = DATA.chapter.nodes[run.nodeIndex];
      if (node.kind === 'rest') { run = { ...run, hp: Math.min(run.maxHp, run.hp + Math.floor(run.maxHp * 0.4)), nodeIndex: run.nodeIndex + 1 }; continue; }
      if (policy === 'combo') run = { ...run, slots: bestRoutine(run, rnd) };
      run = startStage(run);
      continue;
    }
    if (run.screen === 'draft') { run = draft(run, policy); continue; }
    if (run.screen === 'stage') {
      const stage = getStageDef(run.nodeIndex)!;
      const wave = stageWaves(stage)[run.stage!.wave];
      // 路上拾取（在这一波之前的道具）
      stage.events.forEach((e, i) => { if (e.type === 'pickup' && e.x < wave.x - 500) run = collectPickup(run, i).run; });
      if (wave.enemies.includes('boss_jindao')) { hpAtFinalBoss = run.hp; bossRoutineCombo = previewSequenceCombos(run.slots, run.library).length > 0; }
      const b = createWaveBattle(run);
      const res = runToEnd(b, run.rngState, run.discoveredCombos);
      if (res.battle.phase === 'defeat') return { win: false, diedAt: `${stage.name}·${wave.title ?? wave.enemies.join('+')}`, hpAtFinalBoss, combos: res.discovered.length, bossRoutineCombo };
      run = resolveWaveVictory(run, res.battle, res.rngState, res.discovered).run;
      continue;
    }
    throw new Error('unexpected screen ' + run.screen);
  }
  throw new Error('loop');
}

for (const policy of ['naive', 'combo'] as Policy[]) {
  let wins = 0; const deaths: Record<string, number> = {}; let hpSum = 0, hpN = 0, comboSum = 0; const bk = { c: [0, 0], n: [0, 0] };
  for (let i = 0; i < N; i++) {
    const r = simulate(`bal${i}`, policy);
    if (r.win) wins++; else deaths[r.diedAt] = (deaths[r.diedAt] ?? 0) + 1;
    if (r.hpAtFinalBoss >= 0) { hpSum += r.hpAtFinalBoss; hpN++; }
    comboSum += r.combos;
    if (r.hpAtFinalBoss >= 0) { const k = r.bossRoutineCombo ? 'c' : 'n'; bk[k][1]++; if (r.win) bk[k][0]++; }
  }
  console.log(`\n[${policy}] 通关 ${wins}/${N} = ${(wins / N * 100).toFixed(1)}%  · 到达终 boss ${hpN} 次，平均剩余气血 ${(hpSum / Math.max(1, hpN)).toFixed(1)} · 平均已悟绝学 ${(comboSum / N).toFixed(2)}`);
  console.log(`  终 boss 战：套路含顺序绝学 ${bk.c[0]}/${bk.c[1]} 胜；不含 ${bk.n[0]}/${bk.n[1]} 胜`);
  for (const [k, v] of Object.entries(deaths).sort((a, b) => b[1] - a[1])) console.log(`  败于 ${k}: ${v}`);
}
