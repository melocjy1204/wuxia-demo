// 实时战斗引擎验收测试。运行：npm test
import {
  createInitialRun, pickDraftCard, draftPool, canPlace, insertIntoSlots, moveSlot, quickEquipSlot,
  previewSequenceCombos, rollDraftCards, rerollDraftCards, getRerollCost, fuseManuals, forgetManual,
  startStage, createStageWorld, finishStage, runStageHeadless, getStageDef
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

// ---------- 1. 开局：不预装，三选一 → 编排页 ----------
{
  const r = createInitialRun('start1');
  check('开局 藏经阁为空、8 个空槽', r.library.length === 0 && r.slots.length === 8 && r.slots.every((s) => s === null));
  check('开局 直接进入三选一（start）', r.screen === 'draft' && r.draftRewardKind === 'start' && r.draftCards.length === 3);
  check('开局 卡池只含入门招式', r.draftCards.every((c) => DATA.manuals.find((m) => m.id === c.id)!.starter) && draftPool('start').every((m) => m.starter && m.slot === 'move'));
  const r2 = pickDraftCard(r, r.draftCards[0].id);
  check('开局 选卡后直接进编排页，且不自动上阵', r2.screen === 'prep' && r2.library.length === 1 && r2.slots.every((s) => s === null));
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
  return startStage({ ...r, library: l, slots: s, screen: 'prep' });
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
  check('结算 关底研习 ×2 + 精英战利品', outcome.next === 'draft' && outcome.run.draftRewardKind === 'boss' && outcome.run.draftQueue.length === DATA.chapter.rewards.boss.draws - 1 + world.eliteLoot);
  const weak = runStageHeadless({ ...stageRun('weak', ['tuna']), hp: 5 });
  check('结算 气血归零 → 败北', weak.outcome.next === 'defeat' && weak.world.status === 'defeat');
  check('节奏 一个副本 10~60 秒', world.t > 10 && world.t < 60, world.t.toFixed(1));
}
// ---------- 10. 抽卡 / 融合 / 遗忘（沿用） ----------
{
  const { cards, nextRngState } = rollDraftCards(0, null, 123);
  check('抽卡 三张不重复', cards.length === 3 && new Set(cards.map((c) => c.id)).size === 3);
  const locked = { ...cards[0], locked: true };
  const rr = rerollDraftCards([locked, cards[1], cards[2]], 0, nextRngState);
  check('抽卡 重抽不替换锁定卡', rr.cards[0].id === locked.id);
  check('抽卡 重抽价随胜场上涨', getRerollCost(1, 0) < getRerollCost(3, 0) || getRerollCost(1, 1) > getRerollCost(1, 0));
  const r = { ...createInitialRun('f'), library: lib(['luohan', 'luohan']), slots: ['u0', null, null, null, null, null, null, null] };
  const f = fuseManuals(r, 'u0', 'u1');
  check('融合 同名融合成 Lv2', !!f && f.library.length === 1 && f.library[0].level === 2);
  const g = forgetManual(r, 'u0');
  check('遗忘 +5 银两且卸下', g.gold === r.gold + 5 && !g.slots.includes('u0'));
}
check('数据 副本节点存在', !!getStageDef(0) && !!getStageDef(1) && !!getStageDef(3));
void simulateWorld;

for (const l of results) console.log(l);
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
