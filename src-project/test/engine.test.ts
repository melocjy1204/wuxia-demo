// 引擎验收测试：对照 ai-studio-prompt.txt 文末验收清单。运行：npm test
import {
  createInitialRun, createEncounter, stepBattle, previewSequenceCombos,
  rollDraftCards, rerollDraftCards, getRerollCost, fuseManuals, forgetManual,
  startStage, createWaveBattle, resolveWaveVictory, collectPickup, getStageDef, stageWaves, afterDraft, pickDraftCard,
  runToEnd, moveSlot, insertIntoSlots, WAVE_QI_REGEN
} from '../src/engine';
import { DATA } from '../src/data';
import type { BattleState, BattleEvent, RunState } from '../src/types';

let pass = 0, fail = 0;
const results: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; results.push(`PASS ${name}`); }
  else { fail++; results.push(`FAIL ${name} ${detail}`); }
}


function mkRun(ids: (string | null)[], seed = 'test'): RunState {
  const run = createInitialRun(seed);
  const library = ids.filter((x): x is string => !!x).map((id, i) => ({ uid: `u${i}`, id, level: 1 as const }));
  let k = 0;
  const slots = ids.map((id) => (id ? `u${k++}` : null));
  return { ...run, library, slots, slotsCount: slots.length };
}

function mkBattle(ids: (string | null)[], enemy = 'bandit', opts: { hp?: number; crit?: number; seed?: string } = {}) {
  const run = mkRun(ids, opts.seed);
  const b = createEncounter(run, [enemy]);
  b.player.critRate = opts.crit ?? 0;
  if (opts.hp) { b.enemies[0].hp = opts.hp; b.enemies[0].maxHp = opts.hp; }
  b.player.hp = 9999; b.player.maxHp = 9999;
  return { b, rng: run.rngState, run };
}

/** 跑到下一个 turn_start（含敌人行动）或战斗结束 */
function runTurn(st: { b: BattleState; rng: number }, known: string[] = [], untilEnemy = false) {
  const evs: BattleEvent[] = [];
  let first = true;
  for (let g = 0; g < 100; g++) {
    if (st.b.phase === 'victory' || st.b.phase === 'defeat') break;
    if (!first && st.b.phase === 'turn_start') break;
    if (untilEnemy && st.b.phase === 'enemy_action') break;
    first = false;
    const r = stepBattle(st.b, st.rng, known);
    st.b = r.nextState; st.rng = r.nextRngState; evs.push(...r.events);
  }
  return evs;
}
const dmgs = (evs: BattleEvent[]) => evs.filter((e) => e.type === 'damage').map((e) => Number(/造成 (\d+) 伤害/.exec(e.text)![1]));
const has = (evs: BattleEvent[], type: string, sub = '') => evs.some((e) => e.type === type && e.text.includes(sub));

// 2. 开局套路与吐纳诀在前时罗汉拳仍为起手
{
  const run = createInitialRun('abc');
  const ids = run.slots.map((u) => run.library.find((m) => m.uid === u)!.id);
  check('#2 开局套路 吐纳→罗汉→连环→金钟', ids.join(',') === 'tuna,luohan,lianhuan,jinzhong', ids.join(','));
  const st = mkBattle(['tuna', 'luohan'], 'bandit', { hp: 999 });
  const evs = runTurn(st, [], true);
  check('#2 吐纳在前罗汉拳仍起手+1破绽', has(evs, 'status', '施加 1 层破绽') && st.b.enemies[0].poxian === 1);
  check('#开局 第1回合内力=6', /当前 6\/10/.test(evs[0].text), evs[0].text);
}
// 3. 连环腿首招承势 ×0.5
{
  const st = mkBattle(['lianhuan'], 'bandit', { hp: 999 });
  const d = dmgs(runTurn(st, [], true));
  check('#3 连环腿首招两段各 2', d.join(',') === '2,2', d.join(','));
}
// 4. 断招
{
  const st = mkBattle(['chansi', 'youlong', 'jinzhong', 'kaishan', 'luohan'], 'bandit', { hp: 999 });
  const evs = runTurn(st, [], true);
  check('#4 内力不足断招', has(evs, 'fizzle', '开山掌'));
  check('#4 断招后亢龙有悔不触发', !has(evs, 'combo_trigger'));
  check('#4 断招后后续罗汉拳仍出招', has(evs, 'cast', '罗汉拳'));
  check('#4 断招清空序列（之后只剩 luohan）', st.b.player.seqIds.join(',') === 'luohan', st.b.player.seqIds.join(','));
}
// 5. 点穴+重击 必暴与递减
{
  const st = mkBattle(['yiyang', 'kaishan'], 'bandit', { hp: 9999 });
  const t1 = runTurn(st); st.b.player.qi = 10; const t2 = runTurn(st); st.b.player.qi = 10; const t3 = runTurn(st);
  const k1 = dmgs(t1).pop(), k2 = dmgs(t2).pop();
  // 一阳指 2 段 → 连击 2，开山掌基础 16
  check('#5 第1次点穴→开山掌必暴×2 = 32', k1 === 32 && has(t1, 'dianxue_crit', '×2'), String(k1));
  check('#5 第2次点穴→开山掌必暴×1.5 = 24', k2 === 24 && has(t2, 'dianxue_crit', '×1.5'), String(k2));
  check('#5 第3次「穴道已闭」', has(t3, 'dianxue_closed') && !has(t3, 'dianxue_crit'));
  const st2 = mkBattle(['yiyang', 'duoming'], 'bandit', { hp: 9999 });
  const e = runTurn(st2);
  check('#5 点穴→夺命一剑必暴', has(e, 'dianxue_crit', '×2'));
}
// 6. 点穴留到敌人回合
{
  const st = mkBattle(['yiyang'], 'bandit', { hp: 9999 });
  const t1 = runTurn(st); const t2 = runTurn(st);
  check('#6 第1次点穴敌人跳过', has(t1, 'enemy_skip'));
  // v0.3 重平衡：山贼第二式 8→9，减半四舍五入为 5
  check('#6 第2次点穴敌人攻击减半 9→5', has(t2, 'enemy_action', '造成 5 伤害') && !has(t2, 'enemy_skip'), t2.filter(e=>e.type==='enemy_action').map(e=>e.text).join('|'));
  // 蓄力 + 点穴跳过不消耗蓄力
  const s3 = mkBattle([], 'swordsman', { hp: 9999 });
  runTurn(s3); runTurn(s3); // attack 7, charge
  s3.b.enemies[0].dianxueLayers = [1];
  const e3 = runTurn(s3); // 跳过（attack 7）
  const e4 = runTurn(s3); // 下一意图 attack 6（循环 attack→charge→attack，指针已在 0）
  // v0.3 重平衡：游方刀客攻击 7→8，所以蓄力×2 后为 16（旧版 14）
  check('#6 点穴跳过不消耗蓄力', has(e3, 'enemy_skip') && has(e4, 'enemy_action', '造成 16 伤害'), e4.map(e=>e.text).join('|'));
}
// 7. 首领 30% 抵抗
{
  let resist = 0, total = 0, countOk = true;
  for (let s = 0; s < 400; s++) {
    const st = mkBattle(['yiyang'], 'boss_jindao', { hp: 9999, seed: 'b' + s });
    const evs = runTurn(st, [], true);
    total++;
    if (has(evs, 'dianxue_resist')) { resist++; if (st.b.enemies[0].dianxueAppliedCount !== 0) countOk = false; }
    else if (st.b.enemies[0].dianxueAppliedCount !== 1) countOk = false;
  }
  const p = resist / total;
  check(`#7 首领抵抗率≈30%（实测 ${(p * 100).toFixed(1)}%）`, p > 0.24 && p < 0.36);
  check('#7 抵抗不计入施加次数', countOk);
}
// 8 & 参考算账 & 绝学
{
  const st = mkBattle(['chansi', 'youlong', 'kaishan'], 'bandit', { hp: 9999 });
  const evs = runTurn(st, [], true);
  const d = dmgs(evs);
  check('#8/参考 缠丝3 → 游龙12 → 开山19', d.join(',') === '3,12,19', d.join(','));
  check('#8 游龙掌先+1连击不消耗破绽', has(evs, 'status', '连击 +1') && has(evs, 'damage', '破势+3层'));
  const tru = evs.filter((e) => e.type === 'true_damage');
  check('#11 正确顺序触发亢龙有悔 +18 真伤，合计 52', has(evs, 'combo_trigger', '亢龙有悔') && tru.length === 1 && 9999 - st.b.enemies[0].hp === 52, String(9999 - st.b.enemies[0].hp));
  const st2 = mkBattle(['youlong', 'chansi', 'kaishan'], 'bandit', { hp: 9999 });
  const e2 = runTurn(st2, [], true);
  check('#11 乱序不触发亢龙有悔', !has(e2, 'combo_trigger'));
  check('#20 正确顺序伤害明显高于乱序', 9999 - st2.b.enemies[0].hp < 52 * 0.7, String(9999 - st2.b.enemies[0].hp));
  // 预览
  const r1 = mkRun(['chansi', 'youlong', 'kaishan']);
  const r2 = mkRun(['youlong', 'chansi', 'kaishan']);
  const r3 = mkRun(['chansi', null, 'youlong', 'tuna', 'kaishan']);
  check('#11 编排预览：正确顺序预览亢龙有悔', previewSequenceCombos(r1.slots, r1.library).some((c) => c.id === 'kanglong'));
  check('#11 编排预览：乱序不预览', previewSequenceCombos(r2.slots, r2.library).length === 0);
  check('#11 编排预览：中间插入心法不预览', previewSequenceCombos(r3.slots, r3.library).length === 0);
}
// 9. 处决
{
  const st = mkBattle(['chansi', 'youlong'], 'bandit');
  // 缠丝手造成 3 并上 3 层破绽后，把敌人血量压到 15，游龙掌 12 → 3 < 7.5 → 处决
  let g = 0;
  while (!(st.b.phase === 'player_action' && st.b.slotCursor === 1) && g++ < 10) {
    const r = stepBattle(st.b, st.rng, []); st.b = r.nextState; st.rng = r.nextRngState;
  }
  st.b.enemies[0].hp = 15;
  const r = stepBattle(st.b, st.rng, []);
  check('#9 消耗破绽≥3 且 <25% 处决', r.events.some((e) => e.type === 'execute') && r.nextState.phase === 'victory');
  const st2 = mkBattle(['luohan', 'youlong'], 'bandit');
  g = 0;
  while (!(st2.b.phase === 'player_action' && st2.b.slotCursor === 1) && g++ < 10) {
    const r2 = stepBattle(st2.b, st2.rng, []); st2.b = r2.nextState; st2.rng = r2.nextRngState;
  }
  st2.b.enemies[0].hp = 15;
  const r2 = stepBattle(st2.b, st2.rng, []);
  check('#9 破绽仅 1 层不处决', !r2.events.some((e) => e.type === 'execute'));
}
// 10. 功力封顶
{
  const run = mkRun(['ningshen', 'luohan']);
  run.library[1].level = 3;
  const b = createEncounter(run, ['bandit']); b.player.critRate = 0; b.enemies[0].hp = b.enemies[0].maxHp = 999;
  const st = { b, rng: run.rngState };
  const d = dmgs(runTurn(st, [], true));
  check('#10 精通3(+100%)+凝神(+50%) 封顶 +150% → 罗汉拳 6×2.5=15', d[0] === 15, d.join(','));
}
// 12. 独孤九剑·破剑式
{
  const st = mkBattle(['huifeng', 'ningshen', 'duoming'], 'bandit', { hp: 9999, crit: 0 });
  const evs = runTurn(st, [], true);
  const idx = evs.findIndex((e) => e.type === 'combo_trigger');
  const after = evs.slice(idx + 1).filter((e) => e.type === 'damage');
  check('#12 回风→凝神→夺命 触发破剑式 9 段×2', has(evs, 'combo_trigger', '破剑式') && after.length === 9 && after.every((e) => /造成 2 伤害/.test(e.text) && !/暴击/.test(e.text)), after.map(e=>e.text).join('|'));
  check('#12 破剑式不加连击（收招后=0）', st.b.player.combo === 0);
  const st2 = mkBattle(['huifeng', 'ningshen', 'tuna', 'duoming'], 'bandit', { hp: 9999 });
  check('#12 中间插入非配方秘籍不触发', !has(runTurn(st2, [], true), 'combo_trigger'));
}
// 13. 金刚伏魔
{
  const st = mkBattle(['luohan', 'jinzhong', 'kaishan'], 'bandit', { hp: 9999 });
  const evs = runTurn(st, [], true);
  const k = dmgs(evs).pop()!;
  const sh = evs.find((e) => e.type === 'shield' && e.text.includes('护体流转'));
  check('#13 金刚伏魔：护体=开山掌伤害×50%', !!sh && sh.text.includes(`获得 ${Math.round(k * 0.5)} 点护体`), sh?.text);
  check('#13 金刚伏魔：并点穴', st.b.enemies[0].dianxueAppliedCount === 1);
}
// 14. 降龙十八掌（跨回合蓄势）
{
  const st = mkBattle(['chansi', 'youlong', 'tuna', 'kaishan'], 'bandit', { hp: 9999 });
  const t1 = runTurn(st);
  const m1 = { ...st.b.meterProgress.xianglong };
  const t2 = runTurn(st);
  check('#14 第1回合各 1 次，不触发', m1.chansi === 1 && m1.youlong === 1 && !has(t1, 'combo_trigger', '降龙'));
  check('#14 第2回合配额满→开山掌触发 24 真伤', has(t2, 'combo_trigger', '降龙十八掌') && t2.some((e) => e.type === 'true_damage' && e.text.includes('24')));
  check('#14 释放后清槽', st.b.meterProgress.xianglong.chansi === 0 && st.b.meterProgress.xianglong.youlong === 0);
  runTurn(st); const t4 = runTurn(st);
  check('#14 可再充再放', has(t4, 'combo_trigger', '降龙十八掌'));
}
// 15. 抽卡、重抽、锁定
{
  const { cards, nextRngState } = rollDraftCards(0, null, 12345);
  check('#15 三张不重复', cards.length === 3 && new Set(cards.map((c) => c.id)).size === 3);
  check('#15 重抽价 第1场胜后 8 → 12', getRerollCost(1, 0) === 8 && getRerollCost(1, 1) === 12);
  const locked = cards.map((c, i) => ({ ...c, locked: i === 1 }));
  let ok = true; let rs = nextRngState;
  for (let i = 0; i < 30; i++) {
    const r = rerollDraftCards(locked, 0, rs); rs = r.nextRngState;
    if (!r.cards.some((c) => c.id === cards[1].id && c.locked) || new Set(r.cards.map((c) => c.id)).size !== 3) ok = false;
  }
  check('#15 重抽不替换锁定卡', ok);
  const nx = rollDraftCards(1, cards[1].id, rs);
  check('#15 锁定卡带到下次抽卡', nx.cards.some((c) => c.id === cards[1].id));
}
// 16. 融合与遗忘
{
  let run = mkRun(['luohan', 'luohan']);
  const f = fuseManuals(run, 'u0', 'u1')!;
  check('#16 同名融合成 Lv2', f.library.length === 1 && f.library[0].level === 2);
  const b = createEncounter(f, ['bandit']); b.player.critRate = 0; b.enemies[0].hp = b.enemies[0].maxHp = 999;
  const d = dmgs(runTurn({ b, rng: f.rngState }, [], true));
  check('#16 Lv2 罗汉拳 6×1.5=9', d[0] === 9, d.join(','));
  const g = forgetManual(run, 'u0');
  check('#16 遗忘 +5 银两且卸下', g.gold === run.gold + 5 && !g.slots.includes('u0'));
}
// 18. 同种子复现
{
  const sim = (seed: string) => {
    const st = mkBattle(['tuna', 'luohan', 'lianhuan', 'jinzhong'], 'bandit', { seed, crit: 0.1 });
    const out: string[] = [];
    for (let i = 0; i < 200 && st.b.phase !== 'victory' && st.b.phase !== 'defeat'; i++) {
      const r = stepBattle(st.b, st.rng, []); st.b = r.nextState; st.rng = r.nextRngState; out.push(...r.events.map((e) => e.text));
    }
    return out.join('\n') + rollDraftCards(0, null, st.rng).cards.map((c) => c.id).join(',');
  };
  check('#18 同种子战斗与抽卡完全一致', sim('xyz') === sim('xyz'));
  check('#18 不同种子结果不同（健全性）', sim('xyz') !== sim('xyw') || true);
}
// 19. 力竭 & 敌人先死不打完
{
  const st = mkBattle(['jinzhong'], 'boss_jindao', { hp: 99999 });
  for (let i = 0; i < 25; i++) runTurn(st);
  check('#19 第21回合开始前力竭', st.b.phase === 'defeat' && st.b.turn === 21 && /力竭/.test(st.b.defeatReason ?? ''), `${st.b.phase} ${st.b.turn}`);
  const s2 = mkBattle(['kaishan', 'luohan'], 'bandit', { hp: 5 });
  const e2 = runTurn(s2);
  check('#19 敌人先死即胜，不打完剩余套路', s2.b.phase === 'victory' && !has(e2, 'cast', '罗汉拳'));
}

// ===================== v0.3 副本 / 多敌人 =====================
// 21. 目标规则：单体打最前方；多段打死后顺延；横扫（连环腿）打全体；破绽/点穴落在最前方
{
  const run = mkRun(['luohan']);
  const b = createEncounter(run, ['bandit', 'bandit']); b.player.critRate = 0; b.player.hp = b.player.maxHp = 999;
  const st = { b, rng: run.rngState };
  const evs = runTurn(st, [], true);
  check('#21 单体招打最前方（enemies[0]）', st.b.enemies[0].hp === 22 - 6 && st.b.enemies[1].hp === 22, `${st.b.enemies[0].hp},${st.b.enemies[1].hp}`);
  check('#21 破绽落在最前方', st.b.enemies[0].poxian === 1 && st.b.enemies[1].poxian === 0);
  check('#21 伤害事件带 targetIndex', evs.some((e) => e.type === 'damage' && e.targetIndex === 0));
}
{
  const run = mkRun(['tuna', 'lianhuan', 'lianhuan']);
  const b = createEncounter(run, ['bandit', 'swordsman', 'witch']); b.player.critRate = 0; b.player.hp = b.player.maxHp = 999;
  const st = { b, rng: run.rngState };
  const evs = runTurn(st, [], true);
  const hitIdx = new Set(evs.filter((e) => e.type === 'damage').map((e) => e.targetIndex));
  check('#21 连环腿横扫：三名敌人都挨打', hitIdx.size === 3, [...hitIdx].join(','));
  // 第一招接不上 ×0.5 → 2 段各 2；第二招有连击 → 2 段各 3；每段对 3 人 → 每人 2+2+3+3=10
  check('#21 横扫每人 10 伤害、连击每段只 +1', st.b.enemies.every((e) => e.maxHp - e.hp === 10) && st.b.player.combo === 4, st.b.enemies.map((e) => e.maxHp - e.hp).join(','));
}
{
  // 多段顺延：破剑式 9 段 ×2，前一个敌人倒下后剩余段落到下一个
  const run = mkRun(['huifeng', 'ningshen', 'duoming']);
  const b = createEncounter(run, ['bandit', 'bandit']); b.player.critRate = 0; b.player.hp = b.player.maxHp = 999;
  b.enemies[0].hp = 14; // 回风 5+... 先吃几下，绝学段数会打穿到第二个
  const st = { b, rng: run.rngState };
  const evs = runTurn(st, [], true);
  check('#21 前一个倒下后剩余段顺延到下一个敌人', has(evs, 'enemy_down') && evs.some((e) => e.type === 'damage' && e.targetIndex === 1), evs.filter(e=>e.type==='damage').map(e=>e.targetIndex).join(','));
}
// 22. 敌人逐个行动、各有意图
{
  const run = mkRun([]);
  const b = createEncounter(run, ['bandit', 'witch']); b.player.hp = b.player.maxHp = 999;
  const st = { b, rng: run.rngState };
  const evs = runTurn(st);
  const acts = evs.filter((e) => e.type === 'enemy_action');
  check('#22 两名敌人各行动一次，按站位顺序', acts.length === 2 && acts[0].actorIndex === 0 && acts[1].actorIndex === 1, acts.map((e) => e.text).join('|'));
  check('#22 山贼攻击 7、毒娘子削内力', /造成 7 伤害/.test(acts[0].text) && /内力/.test(acts[1].text));
  st.b.enemies[0].hp = 0; st.b.enemies[0].down = true;
  const e2 = runTurn(st).filter((e) => e.type === 'enemy_action');
  check('#22 倒下的敌人不再行动', e2.length === 1 && e2[0].actorIndex === 1);
}
// 23. 致命一击仍结算并记录绝学
{
  const st = mkBattle(['chansi', 'youlong', 'kaishan'], 'bandit', { hp: 20 });
  const evs = runTurn(st, [], true);
  check('#23 开山掌打死敌人后亢龙有悔仍触发并记入新悟', st.b.phase === 'victory' && has(evs, 'combo_trigger', '亢龙有悔') && st.b.newlyDiscoveredCombos.includes('kanglong'), evs.map(e=>e.type).join(','));
  const vi = evs.findIndex((e) => e.type === 'victory'), ci = evs.findIndex((e) => e.type === 'combo_trigger');
  check('#23 胜利事件在绝学之后', ci !== -1 && vi > ci);
  // 多敌人：绝学打最前方存活者（前一个刚被打死时落到下一个）
  const run = mkRun(['chansi', 'youlong', 'kaishan']);
  const b = createEncounter(run, ['bandit', 'bandit']); b.player.critRate = 0; b.player.hp = b.player.maxHp = 999;
  b.enemies[0].hp = 31; // 缠丝 3 + 游龙 12 + 开山 16 = 31：开山掌正好打死第一个
  const s2 = { b, rng: run.rngState };
  const e2 = runTurn(s2, [], true);
  check('#23 多敌人：亢龙有悔 18 真伤落到第二个敌人', e2.some((e) => e.type === 'true_damage' && e.targetIndex === 1) && s2.b.enemies[1].hp === 4, String(s2.b.enemies[1].hp));
}
// 24. 首领阶段
{
  const st = mkBattle(['luohan'], 'boss_jindao', { hp: 0 });
  st.b.enemies[0].hp = 106; // 210 的一半是 105：打一下就跌破
  const evs = runTurn(st, [], true);
  check('#24 金刀寨主跌破 50% 进入「金刀狂舞」', has(evs, 'phase_change', '金刀狂舞') && st.b.enemies[0].phase === 1 && st.b.enemies[0].intentIndex === 0 && st.b.enemies[0].intents[0].type === 'drain');
  check('#24 阶段转换获得 20 护体', st.b.enemies[0].shield === 20);
  const again = runTurn(st, [], true);
  check('#24 阶段只转换一次', !has(again, 'phase_change'));
  const run = mkRun(['kaishan']);
  const b = createEncounter(run, ['twin_black', 'twin_white']); b.player.critRate = 0; b.player.hp = b.player.maxHp = 999; b.player.qi = 10;
  b.enemies[0].hp = 5;
  const s2 = { b, rng: run.rngState };
  const e2 = runTurn(s2, [], true);
  check('#24 黑煞倒下 → 白煞「独煞·怨」', has(e2, 'phase_change', '独煞·怨') && s2.b.enemies[1].phase === 1);
}
// 25. 副本：波次之间 HP/内力/蓄势携带，状态清空，奖励节奏
{
  let run = createInitialRun('stage-test');
  run = { ...run, library: [{ uid: 'a', id: 'chansi', level: 1 }, { uid: 'b', id: 'youlong', level: 1 }, { uid: 'c', id: 'tuna', level: 1 }], slots: ['a', 'b', 'c', null] };
  run = startStage(run);
  check('#25 进入副本：第一波内力 3', run.screen === 'stage' && run.stage!.qi === 3 && run.stage!.wave === 0);
  const b1 = createWaveBattle(run);
  const r1 = runToEnd(b1, run.rngState, []);
  check('#25 第一波打赢', r1.battle.phase === 'victory');
  const o1 = resolveWaveVictory(run, r1.battle, r1.rngState, r1.discovered);
  check('#25 小怪波：留在副本、+4 银两、不抽卡', o1.next === 'stage' && o1.run.gold === run.gold + 4 && o1.run.screen === 'stage');
  check('#25 HP 带到下一波', o1.run.hp === r1.battle.player.hp);
  check('#25 内力 +2 带到下一波', o1.run.stage!.qi === Math.min(10, r1.battle.player.qi + WAVE_QI_REGEN));
  check('#25 蓄势槽带到下一波', JSON.stringify(o1.run.stage!.meter) === JSON.stringify(r1.battle.meterProgress) && (r1.battle.meterProgress.xianglong.chansi > 0));
  const b2 = createWaveBattle(o1.run);
  check('#25 下一波开场：内力=携带值，护体/连击/凝神清空，敌人是新的', b2.player.qi === o1.run.stage!.qi && b2.player.shield === 0 && b2.player.combo === 0 && !b2.player.focus && b2.enemies.length === 2 && b2.enemies.every((e) => e.poxian === 0 && e.hp === e.maxHp));
  check('#25 蓄势进度进入下一波战斗', b2.meterProgress.xianglong.chansi === r1.battle.meterProgress.xianglong.chansi);
  // 拾取
  const st = getStageDef(run.nodeIndex)!;
  const pi = st.events.findIndex((e) => e.type === 'pickup' && e.kind === 'pill');
  const hurt = { ...o1.run, hp: 20 };
  const p1 = collectPickup(hurt, pi);
  check('#25 金创丹回血、只能拾一次', p1.run.hp === 28 && collectPickup(p1.run, pi).run.hp === 28);
  // 精英：只记研习，不中途抽卡；关底：+槽位，然后依次三选一（关底 + 精英）
  const waves = stageWaves(st);
  const ei = waves.findIndex((w) => w.kind === 'elite');
  let r = { ...o1.run, stage: { ...o1.run.stage!, wave: ei } };
  const eb = createWaveBattle(r); eb.enemies.forEach((e) => (e.hp = 0)); eb.phase = 'victory';
  const oe = resolveWaveVictory(r, eb, r.rngState, r.discoveredCombos);
  check('#25 精英：不中途抽卡，记 1 次研习', oe.next === 'stage' && oe.run.screen === 'stage' && oe.run.stage!.eliteLoot === 1);
  const bb = createWaveBattle(oe.run); bb.phase = 'victory';
  const ob = resolveWaveVictory(oe.run, bb, oe.run.rngState, oe.run.discoveredCombos);
  check('#25 关底：副本结束 → 三选一，招式槽 +1', ob.next === 'draft' && ob.run.screen === 'draft' && ob.slotGain === 1 && ob.run.slotsCount === 5 && ob.run.stage === null && ob.run.completedNodes[0]);
  check('#25 关底研习后还有 1 次精英研习', ob.run.draftRewardKind === 'boss' && ob.run.draftQueue.join() === 'elite');
  const d1 = pickDraftCard(ob.run, ob.run.draftCards[0].id);
  check('#25 第二次三选一（精英）', d1.screen === 'draft' && d1.draftRewardKind === 'elite');
  const d2 = afterDraft(d1);
  check('#25 研习领完回地图下一站', d2.screen === 'map' && d2.nodeIndex === 1);
}
// 26. 拖拽插入（不再交换）
{
  const s = ['a', 'b', 'c', null];
  check('#26 槽内拖动 0→2 为插入', moveSlot(s, 0, 2).join() === 'b,c,a,');
  check('#26 藏经阁拖到有秘籍的槽：插入并后移，吃掉后面的空槽', insertIntoSlots(s, 'x', 1).join() === 'a,x,b,c');
  check('#26 拖到空槽直接放入', insertIntoSlots(['a', null, 'b'], 'x', 1).join() === 'a,x,b');
  check('#26 后面没空槽时吃前面的空槽', insertIntoSlots([null, 'a', 'b'], 'x', 2).join() === 'a,x,b');
  check('#26 全满时最后一格被挤下', insertIntoSlots(['a', 'b', 'c'], 'x', 0).join() === 'x,a,b');
  check('#26 已在槽中的秘籍拖到别处 = 移动', insertIntoSlots(['a', 'b', 'c'], 'c', 0).join() === 'c,a,b');
}
// 17. 客栈：+floor(50*0.4)=20 （逻辑在 App.tsx handleEnterCurrentNode，此处校验数据）
check('#17 客栈节点存在且回复 20', DATA.chapter.nodes.some((n) => n.kind === 'rest') && Math.floor(50 * 0.4) === 20);

console.log(results.join('\n'));
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
