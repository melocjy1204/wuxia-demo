// 实时战斗引擎验收测试。运行：npm test
import {
  createInitialRun, pickDraftCard, draftPool, canPlace, insertIntoSlots, moveSlot, quickEquipSlot,
  previewSequenceCombos, rollDraftCards, rerollDraftCards, getRerollCost, getShopUpgradeCost,
  getRarityChanceForShopLevel, getTrueFormChance, refreshShop, upgradeShop, fuseManuals, forgetManual,
  startStage, createStageWorld, finishStage, runStageHeadless, getStageDef, getMasteryMult,
  generateRouteRow, enterNode, canDepart, currentRow, getNodeStage, ROUTE_ROWS, MAX_LIBRARY_SIZE, BAG_PAGE_SIZE
} from '../src/engine';
import { DATA } from '../src/data';
import { SeededRng } from '../src/rng';
import { createWorld, stepWorld, simulateWorld, secondaryStats, frontline, DT, type RtEvent, type World } from '../src/rt/world';
import { applyBuff, applyDebuff, createStatus } from '../src/rt/status';
import type { ManualInstance, RunState } from '../src/types';

const R = DATA.realtime;
let pass = 0, fail = 0;
const results: string[] = [];
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; results.push(`PASS ${name}`); } else { fail++; results.push(`FAIL ${name} ${detail}`); }
}

const lib = (ids: string[]): ManualInstance[] => ids.map((id, i) => ({ uid: `u${i}`, id, level: 1 }));
/** 按 id 列表装槽（招式进招式槽，被动进各自类型槽） */
function slotsFor(ids: string[]): Array<ManualInstance | null> {
  const l = lib(ids);
  let s: Array<string | null> = DATA.slots.map(() => null);
  for (const m of l) s = quickEquipSlot(s, l, m.uid);
  return s.map((u) => (u ? l.find((m) => m.uid === u)! : null));
}
/** 木桩世界：主角面前一个不还手的高血敌人 */
function dummyWorld(ids: string[], o: { enemy?: string; enemies?: string[]; hp?: number; qi?: number; maxQi?: number; seed?: number; attack?: boolean; crit?: number } = {}): World {
  const w = createWorld({
    hp: 9999, maxHp: 9999, maxQi: o.maxQi ?? 10, qi: o.qi, slots: slotsFor(ids), length: 4000,
    events: [{ type: 'wave', x: 600, kind: 'minion', enemies: o.enemies ?? [o.enemy ?? 'bandit'] }], rngState: o.seed ?? 42
  });
  w.h.critRate = o.crit ?? 0;
  for (const u of w.units.slice(1)) {
    u.hp = u.maxHp = o.hp ?? 99999;
    if (!o.attack) { u.intents = [{ type: 'defend', value: 0 }]; u.speed = 0; }
  }
  return w;
}
function runFor(w: World, secs: number, stopWhen?: (e: RtEvent, w: World) => boolean): RtEvent[] {
  const all: RtEvent[] = [];
  for (let i = 0; i < secs / DT; i++) {
    stepWorld(w);
    for (const e of w.events) { all.push(e); if (stopWhen?.(e, w)) { w.events.length = 0; return all; } }
    w.events.length = 0;
    if (w.status !== 'running') break;
  }
  return all;
}
const casts = (evs: RtEvent[]) => evs.filter((e) => e.type === 'cast').map((e) => e.id);

// ---------- 1. 开局：不预装，连续两次三选一 → 编排页 ----------
{
  const r = createInitialRun('start1');
  check('开局 背包为空、8 个空槽', r.library.length === 0 && r.slots.length === 8 && r.slots.every((s) => s === null));
  check('开局 在营地，藏经阁里是第一次三选一（start）', r.screen === 'prep' && r.draftRewardKind === 'start' && r.draftCards.length === 3 && r.draftQueue[0] === 'start' && r.shopLevel === 1);
  check('开局 有启动银两，可刷新', r.gold === DATA.shop.startGold && r.gold >= getRerollCost(r.wins));
  check('开局 卡池只含入门招式', r.draftCards.every((c) => DATA.manuals.find((m) => m.id === c.id)!.starter) && draftPool('start').every((m) => m.starter && m.slot === 'move'));
  const r1 = pickDraftCard(r, r.draftCards[0].id);
  check('开局 第一次选卡后仍是三选一（第二次）', r1.screen === 'prep' && r1.draftCards.length === 3 && r1.draftRewardKind === 'start' && r1.library.length === 1 && r1.draftQueue.length === 0);
  const r2 = pickDraftCard(r1, r1.draftCards[0].id);
  check('开局 第二次选卡后藏经阁清空，且不自动上阵', r2.screen === 'prep' && r2.draftCards.length === 0 && r2.library.length === 2 && r2.slots.every((s) => s === null));
  check('开局 未领完研习不能出发；领完可出发', !canDepart(r1) && canDepart(r2));
}
// ---------- 2. 类型槽 ----------
{
  check('槽位 6 招式 + 1 内功 + 1 轻功，全部解锁', DATA.slots.filter((s) => s.type === 'move').length === 6 && DATA.slots[6].type === 'neigong' && DATA.slots[7].type === 'qinggong' && DATA.slots.every((s) => s.unlocked));
  check('槽位 每本秘籍都有类型，且至少各 2 本内功 / 轻功', DATA.manuals.every((m) => !!m.slot) && DATA.manuals.filter((m) => m.slot === 'neigong').length >= 2 && DATA.manuals.filter((m) => m.slot === 'qinggong').length >= 2);
  check('槽位 内功不能进招式槽、招式不能进内功槽', !canPlace('yijin', 0) && canPlace('yijin', 6) && !canPlace('luohan', 6) && !canPlace('caoshang', 6) && canPlace('caoshang', 7));
  const l = lib(['luohan', 'yijin', 'caoshang', 'chansi']);
  let s: Array<string | null> = DATA.slots.map(() => null);
  check('槽位 拖内功进招式槽无效', insertIntoSlots(s, l, 'u1', 0).every((x) => x === null));
  for (const m of l) s = quickEquipSlot(s, l, m.uid);
  check('槽位 上阵按钮按类型落位', s[0] === 'u0' && s[1] === 'u3' && s[6] === 'u1' && s[7] === 'u2', s.join(','));
  check('槽位 跨类型移动无效', moveSlot(s, 0, 6).join() === s.join());
  const s2 = insertIntoSlots(s, l, 'u3', 0);
  check('槽位 招式段内插入排序', s2[0] === 'u3' && s2[1] === 'u0');
  const ss = secondaryStats(slotsFor(['luohan', 'yijin', 'lingbo']));
  check('被动 内功/轻功按槽汇总（≈GetSecondaryStats）', ss.maxQi === 3 && Math.abs(ss.dodge - 0.15) < 1e-9 && ss.speed > 0);
  const wrong: Array<ManualInstance | null> = DATA.slots.map(() => null); wrong[0] = { uid: 'x', id: 'yijin', level: 1 };
  check('被动 放错类型的槽不生效', secondaryStats(wrong).maxQi === 0);
}
// ---------- 3. 按顺序出招、循环、序列绝学 ----------
{
  const w = dummyWorld(['chansi', 'youlong', 'kaishan']);
  const evs = runFor(w, 6);
  const c = casts(evs);
  check('出招 依槽位顺序 缠丝→游龙→开山，然后回到第 1 格', c.slice(0, 4).join(',') === 'chansi,youlong,kaishan,chansi', c.slice(0, 6).join(','));
  const ki = evs.findIndex((e) => e.type === 'combo' && e.id === 'kanglong');
  const ka = evs.findIndex((e) => e.type === 'cast' && e.id === 'kaishan');
  check('绝学 正确顺序触发亢龙有悔（开山掌出手之后）', ki > ka && ka >= 0);
  const w2 = dummyWorld(['kaishan', 'youlong', 'chansi']);
  const e2 = runFor(w2, 6);
  check('绝学 乱序不触发亢龙有悔', !e2.some((e) => e.type === 'combo' && e.id === 'kanglong'));
  check('绝学 正确顺序 10 秒伤害明显高于乱序', w.stats.dmgDealt > w2.stats.dmgDealt * 1.3, `${w.stats.dmgDealt} vs ${w2.stats.dmgDealt}`);
  const l = lib(['chansi', 'youlong', 'kaishan']);
  check('预览 正确顺序预览亢龙有悔', previewSequenceCombos(['u0', 'u1', 'u2', null, null, null, null, null], l).some((x) => x.id === 'kanglong'));
  // 敌人接近、前摇预警、同时多人接战
  const w3 = dummyWorld(['luohan'], { enemies: ['bandit', 'bandit', 'swordsman'], attack: true, hp: 9999 });
  const e3 = runFor(w3, 6);
  const winders = new Set(e3.filter((e) => e.type === 'enemy_windup').map((e) => e.uid));
  check('敌人 多名敌人同时接战（≥2 人出手前摇）', winders.size >= 2, String(winders.size));
  const wu = e3.find((e) => e.type === 'enemy_windup' && e.kind === 'attack')!;
  const hit = e3.find((e) => e.type === 'hit' && e.uid === 0 && e.src === wu.uid);
  check('敌人 先前摇（预警）后命中，间隔 = 前摇时长', !!hit && Math.abs(hit.t - wu.t - DATA.enemies.bandit.rt.windup) < 0.05, hit ? String(hit.t - wu.t) : 'no hit');
  check('目标 主角打最前方（x 最小）的敌人', frontline(w3) === w3.units.slice(1).filter((u) => !u.dead && u.active).sort((a, b) => a.x - b.x)[0]);
}
// ---------- 4. 断招 ----------
{
  // 内力上限 3：缠丝(1)+游龙(2) 后见底，开山掌(3) 断招 → 序列清空，亢龙不触发
  const w = dummyWorld(['chansi', 'youlong', 'kaishan'], { qi: 3, maxQi: 3 });
  const evs = runFor(w, 5, (e) => e.type === 'fizzle');
  const fz = evs.find((e) => e.type === 'fizzle');
  check('断招 内力不足 → 断招（开山掌）', fz?.id === 'kaishan', JSON.stringify(fz));
  check('断招 连击与绝学序列清零、踉跄', w.h.combo === 0 && w.h.seq.length === 0 && w.hero.act === 'stagger');
  const more = runFor(w, 3);
  check('断招 断招后不触发亢龙有悔', !evs.concat(more).some((e) => e.type === 'combo' && e.id === 'kanglong'));
  check('内力 随时间回复（每 0.1s）', (() => { const v = dummyWorld([], { qi: 0 }); runFor(v, 1); return v.h.qi > R.qiRegenTick * 9 - 1e-6 && v.h.qi <= R.qiRegenTick * 10 + 1e-6; })());
}
// ---------- 5. 点穴：递减 + 首领抵抗 ----------
{
  const rng = new SeededRng(1);
  const s = createStatus();
  const d = [1, 2, 3, 4].map(() => applyDebuff(s, 'dianxue', { duration: 1.8, dead: false, boss: false, rng }));
  check('点穴 递减 1.8 → 0.9 → 0.45 → 第 4 次免疫', d[0].duration === 1.8 && d[1].duration === 0.9 && d[2].duration === 0.45 && d[3].result === 'immune', d.map((x) => x.duration).join(','));
  let res = 0;
  for (let i = 0; i < 4000; i++) if (applyDebuff(createStatus(), 'dianxue', { duration: 1.8, dead: false, boss: true, rng }).result === 'resisted') res++;
  check(`点穴 首领抵抗≈${R.bossResist * 100}%（实测 ${(res / 40).toFixed(1)}%）`, Math.abs(res / 4000 - R.bossResist) < 0.03);
  const w = dummyWorld(['yiyang'], { enemy: 'bandit', attack: true, hp: 9999 });
  const evs = runFor(w, 3);
  check('点穴 打断敌人前摇 / 定身', evs.some((e) => e.type === 'status' && e.kind === 'dianxue'));
}
// ---------- 6. 处决 ----------
{
  const w = dummyWorld(['luohan'], { hp: 100 });
  const e = w.units[1];
  runFor(w, 0.3);
  e.hp = 20; // 20% 血
  applyDebuff(e.status, 'poxian', { duration: 8, stacks: 3, dead: false, boss: false, rng: w.rng });
  const evs = runFor(w, 2, (x) => x.type === 'execute' || (x.type === 'hit' && x.uid === 1));
  check('处决 破绽≥3 且血量<25% 一击处决', evs.some((x) => x.type === 'execute') && e.hp <= 0);
  const w2 = dummyWorld(['luohan'], { hp: 100 });
  runFor(w2, 0.3);
  w2.units[1].hp = 20;
  applyDebuff(w2.units[1].status, 'poxian', { duration: 8, stacks: 1, dead: false, boss: false, rng: w2.rng });
  const e2 = runFor(w2, 2, (x) => x.type === 'hit' && x.uid === 1);
  check('处决 破绽 1 层不处决', !e2.some((x) => x.type === 'execute'));
}
// ---------- 7. 降龙十八掌（蓄势槽 ≈ Battlerune） ----------
{
  const w = dummyWorld(['chansi', 'youlong', 'kaishan', 'tuna']);
  let trig: RtEvent | undefined, meterAfter = '';
  runFor(w, 12, (e, ww) => { if (e.type === 'combo' && e.id === 'xianglong') { trig = e; meterAfter = JSON.stringify(ww.h.meter.xianglong); return true; } return false; });
  check('降龙 配额满后下一次开山掌触发', !!trig);
  check('降龙 释放后清槽', meterAfter === JSON.stringify({ chansi: 0, youlong: 0 }), meterAfter);
  const evs = runFor(w, 15);
  check('降龙 可再充再放', evs.some((e) => e.type === 'combo' && e.id === 'xianglong'));
}
// ---------- 8. 护体：数值取较大（不叠加）、内功周期护体、闪避、突进 ----------
{
  const s = createStatus();
  applyBuff(s, 'shield', 6, 8); applyBuff(s, 'shield', 6, 5); applyBuff(s, 'shield', 6, 8);
  check('护体 照 ApplyBuff 取较大值，不无限叠加', s.buffs.shield.quantity === 8);
  const w = dummyWorld(['luohan', 'jiuyang']);
  const evs = runFor(w, 13);
  check('内功 九阳神功周期生成护体', evs.filter((e) => e.type === 'float' && e.kind === 'shield').length >= 2);
  const w2 = dummyWorld(['luohan', 'lingbo'], { enemies: ['bandit', 'bandit'], attack: true, hp: 99999, seed: 7 });
  const q0 = w2.h.qi;
  const e2 = runFor(w2, 30);
  check('轻功 凌波微步会闪避并回内力', w2.stats.dodges > 0 && e2.some((e) => e.type === 'float' && e.kind === 'dodge' && /内力/.test(e.text ?? '')), `dodges=${w2.stats.dodges} q0=${q0}`);
  const w3 = dummyWorld(['luohan', 'caoshang']);
  check('轻功 草上飞接敌突进', runFor(w3, 3).some((e) => e.type === 'float' && e.kind === 'dash'));
}
// ---------- 9. 副本：波次衔接、确定性、结算 ----------
function stageRun(seed: string, ids = ['tuna', 'chansi', 'youlong', 'kaishan', 'luohan', 'lianhuan', 'yijin', 'lingbo']): RunState {
  const r = createInitialRun(seed);
  const l = lib(ids);
  let s: Array<string | null> = DATA.slots.map(() => null);
  for (const m of l) s = quickEquipSlot(s, l, m.uid);
  return enterStageNode({ ...r, library: l, slots: s, screen: 'prep', draftCards: [], draftQueue: [] }, 'dukou');
}
/** 在当前路线行里选中某个副本节点并进入 */
function enterStageNode(r: RunState, stageId: string): RunState {
  const node = currentRow(r).find((n) => n.stage === stageId) ?? currentRow(r).find((n) => n.stage)!;
  return enterNode(r, node.id)!.run;
}
{
  const sig = (seed: string) => { const { world } = runStageHeadless(stageRun(seed)); return JSON.stringify([world.t, world.hero.hp, world.gold, world.rng.getState(), world.stats]); };
  check('确定性 同种子整个副本逐帧一致', sig('xyz') === sig('xyz'));
  check('确定性 不同种子结果不同（健全性）', sig('xyz') !== sig('xyw'));
  // 波次衔接：清完一波不弹窗、不重置；气血 / 内力 / 蓄势带到下一波
  const w = createStageWorld(stageRun('carry'));
  let snap: { qi: number; hp: number; meter: string; t: number } | null = null, carryOk = false, resumed = false, engageT = 0;
  for (let i = 0; i < 60 / DT && w.status === 'running'; i++) {
    stepWorld(w);
    for (const e of w.events) {
      if (e.type === 'wave_clear' && e.value === 0) snap = { qi: w.h.qi, hp: w.hero.hp, meter: JSON.stringify(w.h.meter), t: w.t };
      if (e.type === 'wave_engage' && e.value === 1 && snap) {
        carryOk = w.h.qi >= snap.qi - 1e-9 && w.h.qi < R.startQi + 20 && w.hero.hp <= snap.hp + 40 && JSON.stringify(w.h.meter) === snap.meter;
        engageT = w.t;
      }
    }
    if (snap && !resumed && w.t - snap.t < 1.0 && w.hero.vx > 100) resumed = true;
    w.events.length = 0;
    if (engageT) break;
  }
  check('波次 清完一波后 1 秒内主角就恢复奔跑', resumed);
  check('波次 内力 / 蓄势槽带到下一波（不重置）', carryOk);
  const all: RtEvent[] = [];
  const w2 = createStageWorld(stageRun('ev'));
  for (let i = 0; i < 900 / DT && w2.status === 'running'; i++) { stepWorld(w2); all.push(...w2.events); w2.events.length = 0; }
  check('副本 只有关底有登场事件（小怪波次无横幅）', all.filter((e) => e.type === 'boss_intro').length === 1);
  check('副本 跑完整个副本并通关', w2.status === 'cleared');
  const run0 = stageRun('fin');
  const { outcome, world } = runStageHeadless(run0);
  const heal = Math.round(world.hero.hp + run0.maxHp * R.stageHeal);
  check('结算 过关调息回血（不超上限）、银两入账', outcome.run.hp === Math.max(1, Math.min(run0.maxHp, heal)) && outcome.run.gold === run0.gold + world.gold);
  check('结算 关底研习 ×2 + 精英战利品', outcome.next === 'prep' && outcome.run.screen === 'prep' && outcome.run.draftCards.length === 3 && outcome.run.draftRewardKind === 'boss' && outcome.run.draftQueue.length === DATA.chapter.rewards.boss.draws - 1 + world.eliteLoot);
  const weak = runStageHeadless({ ...stageRun('weak', ['tuna']), hp: 5 });
  check('结算 气血归零 → 败北', weak.outcome.next === 'defeat' && weak.world.status === 'defeat');
  check('节奏 一个副本 10~60 秒', world.t > 10 && world.t < 60, world.t.toFixed(1));
}
// ---------- 10. 抽卡 / 融合 / 遗忘（沿用） ----------
{
  const { cards, nextRngState } = rollDraftCards(1, null, 123);
  check('抽卡 三张不重复', cards.length === 3 && new Set(cards.map((c) => c.id)).size === 3);
  const locked = { ...cards[0], locked: true };
  const rr = rerollDraftCards([locked, cards[1], cards[2]], 1, nextRngState);
  check('抽卡 重抽不替换锁定卡', rr.cards[0].id === locked.id && rr.cards[0].trueForm === locked.trueForm);
  check('抽卡 重抽价随胜场上涨、同场不叠加', getRerollCost(1) < getRerollCost(3) && getRerollCost(1) === DATA.shop.rerollBase + DATA.shop.rerollPerWin);
  const r = { ...createInitialRun('f'), library: lib(['luohan', 'luohan']), slots: ['u0', null, null, null, null, null, null, null] };
  const f = fuseManuals(r, 'u0', 'u1');
  check('融合 同名融合成 Lv2', !!f && f.library.length === 1 && f.library[0].level === 2);
  const g = forgetManual(r, 'u0');
  check('遗忘 +5 银两且卸下', g.gold === r.gold + 5 && !g.slots.includes('u0'));
}

// ---------- 11. 藏经阁刷新 / 升级 / 真传 ----------
{
  const a = createInitialRun('shop-seed');
  const b = createInitialRun('shop-seed');
  check('刷新 同种子开局报价一致', a.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join() === b.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join());
  const a1 = refreshShop(a)!;
  const b1 = refreshShop(b)!;
  check('刷新 扣银两且报价改变', a1.gold === a.gold - getRerollCost(a.wins) && a1.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join() !== a.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join());
  check('刷新 同种子刷新结果确定', a1.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join() === b1.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join());
  const broke = refreshShop({ ...a, gold: getRerollCost(a.wins) - 1 });
  check('刷新 银两不足则失败', broke === null);

  const rich = { ...createInitialRun('up1'), gold: 200 };
  const up = upgradeShop(rich)!;
  check('升级 扣费且等级 +1', up.shopLevel === rich.shopLevel + 1 && up.gold === rich.gold - getShopUpgradeCost(rich.shopLevel));
  check('升级 同时免费刷新报价', up.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join() !== rich.draftCards.map((c) => `${c.id}:${!!c.trueForm}`).join() || up.rngState !== rich.rngState);
  check('升级 花费随等级上升', getShopUpgradeCost(1) < getShopUpgradeCost(2) && getShopUpgradeCost(2) < getShopUpgradeCost(3));
  check('升级 满级不可再升', upgradeShop({ ...up, shopLevel: DATA.shop.maxLevel, gold: 9999 }) === null);

  const lv1 = getRarityChanceForShopLevel(1);
  const lv4 = getRarityChanceForShopLevel(4);
  check('品阶 1 级无上品，高等级上品与良品上升', lv1.shang === 0 && lv4.shang > lv1.shang && lv4.liang > lv1.liang);
  check('真传 概率随藏经阁等级上升', getTrueFormChance(1) < getTrueFormChance(3) && getTrueFormChance(3) < getTrueFormChance(5));

  const sample = (level: number, n: number) => {
    let state = 4242 + level;
    let tf = 0, shang = 0;
    for (let i = 0; i < n; i++) {
      const rolled = rollDraftCards(level, null, state);
      state = rolled.nextRngState;
      for (const c of rolled.cards) {
        if (c.trueForm) tf++;
        if (DATA.manuals.find((m) => m.id === c.id)!.rarity === 3) shang++;
      }
    }
    return { tf, shang };
  };
  const s1 = sample(1, 80);
  const s5 = sample(5, 80);
  check('真传 高等级出现更多', s5.tf > s1.tf, `lv1=${s1.tf} lv5=${s5.tf}`);
  check('上品 1 级几乎没有、5 级更多', s1.shang === 0 && s5.shang > s1.shang, `lv1=${s1.shang} lv5=${s5.shang}`);

  const normal = lib(['luohan']);
  const zhen = [{ uid: 'u0', id: 'luohan', level: 1 as const, trueForm: true }];
  const dmgOf = (library: ManualInstance[]) => {
    const w = dummyWorld(['luohan']);
    w.h.slots = [library[0], null, null, null, null, null, null, null];
    const evs = runFor(w, 4);
    return w.stats.dmgDealt;
  };
  const dn = dmgOf(normal);
  const dz = dmgOf(zhen);
  check('真传 伤害高于普通同级', dz > dn, `normal=${dn} true=${dz}`);
  check('真传 功力倍率等于普通升一级', getMasteryMult(1, true) === getMasteryMult(2, false) && getMasteryMult(1, false) === 1);

  const fuseSrc = {
    ...createInitialRun('fuse-tf'),
    library: [
      { uid: 'u0', id: 'luohan', level: 1 as const, trueForm: true },
      { uid: 'u1', id: 'luohan', level: 1 as const }
    ],
    slots: ['u0', null, null, null, null, null, null, null]
  };
  const ff = fuseManuals(fuseSrc, 'u0', 'u1');
  check('融合 有真传则结果保留真传', !!ff && ff.library[0].trueForm === true && ff.library[0].level === 2);
}
// ---------- 11. 路线：自选中途、终局固定、流派倾向 ----------
{
  check('数据 路线 4 行，最后一行只有终局首领', ROUTE_ROWS === 4 && DATA.chapter.route[3].kinds.join() === 'boss');
  check('数据 每本秘籍都有流派', DATA.manuals.every((m) => !!DATA.schools[m.school]));
  check('数据 路线里的副本都存在', DATA.chapter.route.every((row) => (row.stages ?? []).every((s) => !!DATA.stages[s])));
  const row0 = generateRouteRow('route1', 0, null);
  check('路线 第一行 3 个副本、流派各不相同', row0.length === 3 && row0.every((n) => n.kind === 'fight' && !!n.stage) && new Set(row0.map((n) => n.school)).size === 3);
  check('路线 同种子同行生成一致（确定性）', JSON.stringify(generateRouteRow('route1', 1, 'gang')) === JSON.stringify(generateRouteRow('route1', 1, 'gang')));
  const row1 = generateRouteRow('route1', 1, 'gang');
  check('路线 第二行含一个精英节点', row1.length === 3 && row1.filter((n) => n.kind === 'elite').length === 1);
  const elite = row1.find((n) => n.kind === 'elite')!;
  const es = getNodeStage(elite)!, base = DATA.stages[elite.stage!];
  check('路线 精英节点把第一波杂兵换成精英', es.events.filter((e) => e.type === 'wave' && e.kind === 'elite').length === base.events.filter((e) => e.type === 'wave' && e.kind === 'elite').length + 1);
  const row2 = generateRouteRow('route1', 2, 'ling');
  check('路线 第三行是客栈 / 奇遇二选一', row2.length === 2 && row2.map((n) => n.kind).sort().join() === 'event,rest');
  const finals = new Set(['a', 'b', 'c', 'd', 'e'].map((s) => JSON.stringify(generateRouteRow(s, 3, 'nei'))));
  check('路线 终局首领与种子 / 倾向无关、固定为金刀寨', finals.size === 1 && generateRouteRow('a', 3, 'gang')[0].stage === 'jindao' && generateRouteRow('a', 3, null)[0].school === null);
  // keepSchoolChance：多种子统计，第一个节点保持当前流派约 50%+（其余随机时也可能撞上）
  let keep = 0;
  for (let i = 0; i < 400; i++) if (generateRouteRow(`k${i}`, 1, 'nei').some((n) => n.school === 'nei')) keep++;
  check('路线 下一行总有一个节点保持当前流派（3 选时）', keep === 400);

  // 选择节点 → 设定倾向；副本结束推进到下一行，奖励偏向该流派
  const base0 = createInitialRun('route2');
  const r0: RunState = { ...base0, library: lib(['luohan']), slots: quickEquipSlot(DATA.slots.map(() => null), lib(['luohan']), 'u0'), draftCards: [], draftQueue: [] };
  const gangNode = currentRow(r0).find((n) => n.school === 'gang')!;
  const entered = enterNode(r0, gangNode.id)!;
  check('路线 选择副本节点 → 进入副本并设定流派倾向', entered.effect === 'stage' && entered.run.screen === 'stage' && entered.run.school === 'gang' && getStageDef(entered.run)?.id === gangNode.stage);
  check('路线 未选节点时无法开打（getStageDef 为空）', getStageDef(r0) === null);
  // 客栈 / 奇遇
  const atRow2: RunState = { ...r0, nodeIndex: 2, route: [row0, row1, row2], school: 'ling' };
  const rest = enterNode({ ...atRow2, hp: 10 }, row2.find((n) => n.kind === 'rest')!.id)!;
  check('路线 客栈回复 40% 气血并推进到终局行', rest.effect === 'rest' && rest.run.hp === 10 + Math.floor(atRow2.maxHp * 0.4) && rest.run.nodeIndex === 3 && rest.run.route[3][0].kind === 'boss');
  const ev = enterNode(atRow2, row2.find((n) => n.kind === 'event')!.id)!;
  check('路线 奇遇给银两 + 一次三选一', ev.effect === 'event' && ev.run.gold === atRow2.gold + DATA.chapter.rewards.event.gold && ev.run.draftCards.length === 3 && ev.run.draftRewardKind === 'event' && ev.run.nodeIndex === 3);
  check('路线 有待领取研习时不能再出发', !canDepart(ev.run) && enterNode(ev.run, ev.run.route[3][0].id) === null);

  // 倾向的统计效果：同等级下，选中流派的秘籍出现比例明显更高
  const countSchool = (school: 'gang' | 'ling' | 'nei' | null, target: string) => {
    let hit = 0, all = 0, st = 777;
    for (let i = 0; i < 3000; i++) {
      const { cards, nextRngState } = rollDraftCards(3, null, st, DATA.manuals, school);
      st = nextRngState;
      for (const c of cards) { all++; if (DATA.manuals.find((m) => m.id === c.id)!.school === target) hit++; }
    }
    return hit / all;
  };
  const neutral = countSchool(null, 'ling'), biased = countSchool('ling', 'ling');
  // 华山秘籍都是良品以上：低等级藏经阁里倾向受品阶限制，按相对提升判断
  check('倾向 选华山后华山秘籍占比显著提高（≥1.35×）', biased > neutral * 1.35, `${(neutral * 100).toFixed(1)}% → ${(biased * 100).toFixed(1)}%`);
  for (const s of ['gang', 'nei'] as const) {
    const n0 = countSchool(null, s), n1 = countSchool(s, s);
    check(`倾向 选${DATA.schools[s].name}后该派占比显著提高`, n1 > n0 + 0.12, `${(n0 * 100).toFixed(1)}% → ${(n1 * 100).toFixed(1)}%`);
  }
  check('倾向 开局两次选功不受倾向影响（只含入门招式）', createInitialRun('x').draftCards.every((c) => DATA.manuals.find((m) => m.id === c.id)!.starter));

  // 终局首领打完 → 通关
  const finalRun: RunState = { ...stageRun('final', ['chansi', 'youlong', 'kaishan', 'luohan', 'lianhuan', 'huifeng', 'jiuyang', 'lingbo']), stage: null, screen: 'prep', nodeIndex: 3, route: [row0, row1, row2, generateRouteRow('final', 3, null)] };
  const fr = enterNode({ ...finalRun, hp: 999, maxHp: 999 }, finalRun.route[3][0].id)!;
  const fo = runStageHeadless(fr.run).outcome;
  check('终局 打赢金刀寨 → victory', fr.effect === 'stage' && getStageDef(fr.run)?.id === 'jindao' && fo.next === 'victory' && fo.run.screen === 'victory');
  check('背包 上限 24、每页 16 格', MAX_LIBRARY_SIZE === 24 && BAG_PAGE_SIZE === 16);
  // 没有待领取时提升藏经阁不会凭空出卡
  const up = upgradeShop({ ...r0, gold: 999 })!;
  check('藏经阁 空置时可升级，不凭空出卡', up.shopLevel === 2 && up.draftCards.length === 0);
}
void simulateWorld;

for (const l of results) console.log(l);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
