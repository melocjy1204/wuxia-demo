/**
 * 实时战斗世界 —— 架构照 Dwarves：
 *   Unit            ≈ DwarfStats + CombatStats（每个单位一份运行时数值）
 *   autobattle()    ≈ DwarfCombat.FixedUpdate → AutobattleControl：CheckMovement → UpdateTimers(0.1s 累加器)
 *                     → 未被定身时 UpdateMana(0.1s 累加器) 与出手
 *   出手门控        ≈ BodyAnimation.CanAttack / Attack：restoreTime 之前不能再出手
 *   主角出招        ≈ MeleeCombat.Attack：每次可出手时打出套路里的下一本秘籍（内力 = 法力，按 0.1s 回复）；
 *                     前摇 ≈ StartMeleeUltimatePrep 的 RotateArms(targetTime)；绝学释放期间不回内力（≈ 大招期间不回蓝）
 *   降龙十八掌      ≈ BattleruneManager.CheckBattlerunes：配额攒满后，下一次打出指定招式时替换为全屏技能并清槽
 *   frontline()     ≈ TeamManager.FindFrontline：打 x 最靠前的敌人
 *   checkFrontlines ≈ BattleManager.CheckFrontlines：越过我方前排的敌人被推回
 *   波次激活        ≈ DeployOrcs.SpawnEnemiesCoroutine：按编队依次投入战斗（错开首次出手）
 *   战斗结束        ≈ BattleManager.LateUpdate → BattleOver；首领通关后子弹时间 ≈ CheckBulletTime
 *   超时狂暴        ≈ Raid 180s 后激怒（每层 +5% 伤害），这里按波次计时
 * 固定步长（DATA.realtime.hz），全部随机数走带种子的 SeededRng，可无头复现。我方实现，未复制原代码。
 */
import { COMBO_MAP, DATA, MANUAL_MAP } from '../data';
import { SeededRng } from '../rng';
import type { EffectDef, IntentDef, ManualDef, ManualInstance, PassiveDef, StageDef, StageEventDef, WaveKind, WhenCondition } from '../types';
import { container, receiveDamage, type DamageReport } from './damage';
import {
  applyBuff,
  applyDebuff,
  createStatus,
  hasBuff,
  hasDebuff,
  removeBuff,
  removeDebuff,
  updateStatusTimers,
  type StatusState
} from './status';

const R = DATA.realtime;
export const DT = 1 / R.hz;

export type Act = 'idle' | 'windup' | 'recover' | 'stagger' | 'roar';

export interface Unit {
  uid: number;
  side: 'hero' | 'enemy';
  defId: string;
  name: string;
  x: number;
  prevX: number;
  vx: number;
  /** 击退速度（冲量 / 质量，按 friction 指数衰减） */
  kx: number;
  hp: number;
  maxHp: number;
  mass: number;
  speed: number;
  armor: number;
  boss: boolean;
  elite: boolean;
  dead: boolean;
  deadAt: number;
  status: StatusState;
  statusTimer: number;
  act: Act;
  actT: number;
  actDur: number;
  /** 出手门控：world.t < restoreTime 不能出手 */
  restoreTime: number;
  lastHitAt: number;
  // —— 敌方 ——
  wave: number;
  active: boolean;
  range: number;
  windup: number;
  interval: number;
  intents: IntentDef[];
  intentIndex: number;
  pendingIntent: IntentDef | null;
  phase: number;
  phaseName: string | null;
  alertBoost: number;
  bounty: number;
  /** 闪避率（DamageHandler 第 2 步） */
  dodge: number;
}

/** 副属性汇总（≈ DwarfHelpers.GetSecondaryStats：所有被动先加总，再进入战斗） */
export type SecondaryStats = Required<Omit<PassiveDef, 'dash'>> & { dash: boolean };

export function secondaryStats(slots: Array<ManualInstance | null>): SecondaryStats {
  const s: SecondaryStats = { maxQi: 0, qiRegen: 0, maxHp: 0, crit: 0, critMult: 0, shieldEvery: 0, shieldValue: 0, speed: 0, dodge: 0, dodgeQi: 0, dash: false };
  slots.forEach((inst, i) => {
    if (!inst) return;
    const m = MANUAL_MAP[inst.id];
    const layout = DATA.slots[i];
    if (!m?.passive || !layout || !layout.unlocked || layout.type !== m.slot) return;
    const lv = 1 + (inst.level - 1) * 0.5 + (inst.trueForm ? 0.5 : 0);
    const p = m.passive;
    s.maxQi += Math.round((p.maxQi ?? 0) * lv);
    s.qiRegen += (p.qiRegen ?? 0) * lv;
    s.maxHp += Math.round((p.maxHp ?? 0) * lv);
    s.crit += (p.crit ?? 0) * lv;
    s.critMult += p.critMult ?? 0;
    if (p.shieldEvery) {
      s.shieldEvery = s.shieldEvery ? Math.min(s.shieldEvery, p.shieldEvery) : p.shieldEvery;
      s.shieldValue += Math.round((p.shieldValue ?? 0) * lv);
    }
    s.speed += (p.speed ?? 0) * lv;
    s.dodge = Math.min(0.6, s.dodge + (p.dodge ?? 0) * lv);
    s.dodgeQi += p.dodgeQi ?? 0;
    s.dash = s.dash || !!p.dash;
  });
  return s;
}

/** 套路循环只用「招式」槽；内功 / 轻功槽是被动 */
export function routineSlots(slots: Array<ManualInstance | null>): Array<ManualInstance | null> {
  return slots.map((inst, i) => {
    const layout = DATA.slots[i];
    if (!inst || !layout || !layout.unlocked || layout.type !== 'move') return null;
    return MANUAL_MAP[inst.id]?.slot === 'move' ? inst : null;
  });
}

export interface HeroState {
  qi: number;
  maxQi: number;
  manaTimer: number;
  combo: number;
  comboTimer: number;
  /** 本次连段里已打出的秘籍（绝学序列） */
  seq: string[];
  cursor: number;
  /** 本轮套路已出的攻击招数（0 → 下一招是起手） */
  passAttacks: number;
  lastSkillDamage: number;
  critRate: number;
  meter: Record<string, Record<string, number>>;
  /** 绝学释放计时（>0 时不回内力） */
  ultimateTimer: number;
  pendingSlot: number;
  slots: Array<ManualInstance | null>;
  inCombat: boolean;
  shieldTimer: number;
  /** 接敌突进后，下一招前摇减半 */
  dashReady: boolean;
  critMult: number;
  /** 统计 */
  casts: number;
  fizzles: number;
  combosTriggered: Record<string, number>;
}

export interface WaveRt {
  def: Extract<StageEventDef, { type: 'wave' }>;
  kind: WaveKind;
  units: number[];
  state: 'dormant' | 'active' | 'cleared';
  engagedAt: number;
}

export type RtEventType =
  | 'cast'
  | 'hit'
  | 'whiff'
  | 'fizzle'
  | 'combo'
  | 'execute'
  | 'shatter'
  | 'status'
  | 'resist'
  | 'enemy_windup'
  | 'enemy_interrupt'
  | 'enemy_act'
  | 'down'
  | 'phase'
  | 'pickup'
  | 'wave_engage'
  | 'wave_clear'
  | 'boss_intro'
  | 'stage_clear'
  | 'defeat'
  | 'float';

export interface RtEvent {
  type: RtEventType;
  t: number;
  uid?: number;
  src?: number;
  slot?: number;
  id?: string;
  text?: string;
  value?: number;
  crit?: boolean;
  heavy?: boolean;
  style?: string;
  kind?: string;
  /** 多段命中的表现延迟（秒，只影响画面） */
  delay?: number;
}

export interface World {
  t: number;
  rng: SeededRng;
  length: number;
  stageEvents: StageEventDef[];
  units: Unit[];
  hero: Unit;
  h: HeroState;
  waves: WaveRt[];
  taken: number[];
  gold: number;
  eliteLoot: number;
  eliteKills: number;
  bossKills: number;
  known: string[];
  newly: string[];
  bossIntroT: number;
  bossIntroStarted: boolean;
  status: 'running' | 'cleared' | 'defeat';
  endT: number;
  events: RtEvent[];
  sec: SecondaryStats;
  stats: { hits: number; dmgDealt: number; dmgTaken: number; executes: number; longestCombo: number; dodges: number };
}

export interface WorldConfig {
  hp: number;
  maxHp: number;
  maxQi: number;
  qi?: number;
  slots: Array<ManualInstance | null>;
  length: number;
  events: StageEventDef[];
  rngState: number;
  known?: string[];
  alert?: boolean;
  meter?: Record<string, Record<string, number>>;
  heroX?: number;
}

export function freshMeter(): Record<string, Record<string, number>> {
  const m: Record<string, Record<string, number>> = {};
  for (const c of DATA.combos) if (c.type === 'meter') m[c.id] = Object.fromEntries(Object.keys(c.quotas).map((k) => [k, 0]));
  return m;
}

function makeUnit(uid: number, side: 'hero' | 'enemy', defId: string, x: number): Unit {
  const base: Unit = {
    uid, side, defId, name: '', x, prevX: x, vx: 0, kx: 0, hp: 1, maxHp: 1, mass: 1, speed: 0, armor: 0,
    boss: false, elite: false, dead: false, deadAt: 0, status: createStatus(), statusTimer: 0,
    act: 'idle', actT: 0, actDur: 0, restoreTime: 0, lastHitAt: -9,
    wave: -1, active: side === 'hero', range: 0, windup: 0, interval: 1, intents: [], intentIndex: 0,
    pendingIntent: null, phase: 0, phaseName: null, alertBoost: 0, bounty: 0, dodge: 0
  };
  if (side === 'enemy') {
    const d = DATA.enemies[defId];
    if (!d) throw new Error(`unknown enemy ${defId}`);
    Object.assign(base, {
      name: d.name, hp: d.hp, maxHp: d.hp, mass: d.rt.mass, speed: d.rt.speed, armor: d.rt.armor ?? 0,
      boss: !!d.boss, elite: !!d.elite, range: d.rt.range, windup: d.rt.windup, interval: d.rt.interval,
      intents: d.intents, bounty: d.rt.bounty
    });
  }
  return base;
}

export function createWorld(cfg: WorldConfig): World {
  const sec = secondaryStats(cfg.slots);
  const hero = makeUnit(0, 'hero', 'hero', cfg.heroX ?? 150);
  Object.assign(hero, {
    name: '主角', hp: cfg.hp + sec.maxHp, maxHp: cfg.maxHp + sec.maxHp, mass: R.heroMass,
    speed: R.heroSpeed * (1 + sec.speed), range: R.heroRange, dodge: sec.dodge
  });
  const maxQi = cfg.maxQi + sec.maxQi;
  const units: Unit[] = [hero];
  const waves: WaveRt[] = [];
  let uid = 1;
  cfg.events.forEach((e) => {
    if (e.type !== 'wave') return;
    const wi = waves.length;
    const ids: number[] = [];
    e.enemies.forEach((id, i) => {
      const boss = !!DATA.enemies[id]?.boss;
      // 编队：照 DeployOrcs 按纵队顺序摆开（首领站得更靠后）
      const u = makeUnit(uid++, 'enemy', id, e.x + i * R.allySpacing * 1.15 + (boss ? 40 : 0));
      u.wave = wi;
      u.alertBoost = cfg.alert ? 2 : 0;
      units.push(u);
      ids.push(u.uid);
    });
    waves.push({ def: e, kind: e.kind, units: ids, state: 'dormant', engagedAt: 0 });
  });
  return {
    t: 0,
    rng: new SeededRng(cfg.rngState),
    length: cfg.length,
    stageEvents: cfg.events,
    units,
    hero,
    h: {
      qi: Math.min(maxQi, cfg.qi ?? R.startQi), maxQi, manaTimer: 0, combo: 0, comboTimer: 0, seq: [],
      cursor: 0, passAttacks: 0, lastSkillDamage: 0, critRate: R.critRate + sec.crit, critMult: R.critMult + sec.critMult, shieldTimer: sec.shieldEvery, dashReady: false,
      meter: cfg.meter ? JSON.parse(JSON.stringify(cfg.meter)) : freshMeter(),
      ultimateTimer: 0, pendingSlot: -1, slots: routineSlots(cfg.slots), inCombat: false, casts: 0, fizzles: 0, combosTriggered: {}
    },
    waves,
    taken: [],
    gold: 0,
    eliteLoot: 0,
    eliteKills: 0,
    bossKills: 0,
    known: [...(cfg.known ?? [])],
    newly: [],
    bossIntroT: 0,
    bossIntroStarted: false,
    status: 'running',
    endT: 0,
    events: [],
    sec,
    stats: { hits: 0, dmgDealt: 0, dmgTaken: 0, executes: 0, longestCombo: 0, dodges: 0 }
  };
}

const emit = (w: World, e: Omit<RtEvent, 't'>) => w.events.push({ t: w.t, ...e });
export const unitById = (w: World, uid: number) => w.units[uid];

// ======================= TeamManager =======================

/** FindFrontline：已投入战斗、存活的敌人里 x 最小（离主角最近）的那个 */
export function frontline(w: World): Unit | null {
  let best: Unit | null = null;
  for (const u of w.units) {
    if (u.side !== 'enemy' || u.dead || !u.active) continue;
    if (!best || u.x < best.x) best = u;
  }
  return best;
}
function aliveActive(w: World): Unit[] {
  return w.units.filter((u) => u.side === 'enemy' && !u.dead && u.active);
}

// ======================= 主角出招（MeleeCombat） =======================

function checkWhen(when: WhenCondition | undefined, isOpener: boolean, combo: number, targetPoxian: number) {
  if (!when) return true;
  if (when === 'opener') return isOpener;
  if ('combo_gte' in when) return combo >= when.combo_gte;
  if ('target_has' in when) return targetPoxian > 0;
  return false;
}

interface ResolveCtx {
  manual: ManualDef | null;
  isOpener: boolean;
  preCombo: number;
  masteryExtra: number;
  masteryMult: number;
  usedFocus: boolean;
  linkMult: number;
  forceCrit: boolean;
  critMult: number;
  critChance: number;
  isCombo: boolean;
  style: string;
  heavy: boolean;
}

function addCombo(w: World, n: number) {
  w.h.combo += n;
  w.h.comboTimer = R.comboWindow;
  if (w.h.combo > w.stats.longestCombo) w.stats.longestCombo = w.h.combo;
}

function hitEnemy(w: World, target: Unit, base: number, ctx: ResolveCtx, delay: number, knock: number): DamageReport {
  const rep = receiveDamage(
    w,
    target,
    container({
      attacker: w.hero,
      dmg: base,
      canCrit: !ctx.isCombo,
      critChance: ctx.critChance,
      critMult: ctx.critMult,
      forceCrit: ctx.forceCrit && !ctx.isCombo,
      canExecute: !ctx.isCombo,
      consumePoxian: true,
      impact: knock
    })
  );
  w.stats.hits++;
  w.stats.dmgDealt += rep.dmg;
  if (rep.executed) {
    w.stats.executes++;
    emit(w, { type: 'execute', uid: target.uid, delay });
  }
  emit(w, {
    type: 'hit', uid: target.uid, src: 0, value: rep.dmg, crit: rep.crit, heavy: ctx.heavy, style: ctx.style,
    kind: ctx.isCombo ? 'combo' : 'manual', delay, text: rep.absorbed > 0 ? `护体 ${rep.absorbed}` : undefined
  });
  return rep;
}

function resolveEffects(w: World, effects: EffectDef[], ctx: ResolveCtx): number {
  const h = w.h;
  let total = 0;
  let seg = 0; // 多段的表现延迟
  const m = ctx.manual;
  const range = m ? Math.max(m.range, R.heroRange) : R.heroRange;
  for (const eff of effects) {
    const front = frontline(w);
    const targeted = eff.op === 'damage' || eff.op === 'true_damage' || eff.op === 'status';
    if (targeted && (!front || front.x - w.hero.x > range + 40)) continue;
    const fPox = front && hasDebuff(front.status, 'poxian') ? front.status.debuffs.poxian.numStacks : 0;
    if (!checkWhen(eff.when, ctx.isOpener, h.combo, fPox)) continue;
    switch (eff.op) {
      case 'damage': {
        const hits = eff.hits ?? 1;
        for (let k = 0; k < hits; k++) {
          // 横扫 = 半径内所有敌人（≈ UseAoE radius）；单体 = FindFrontline
          const targets =
            eff.target === 'all'
              ? aliveActive(w).filter((u) => u.x - w.hero.x <= range + 160)
              : [frontline(w)].filter((u): u is Unit => !!u && u.x - w.hero.x <= range + 60);
          if (targets.length === 0) break;
          const gongli = 1 + Math.min(1.5, ctx.masteryExtra + (ctx.usedFocus ? 0.5 : 0));
          // 战斗伤害倍率：连击叠层加算后整体乘一次（≈ CombatStats.GetCombatDamageMultiplier）
          const combat = ctx.isCombo ? 1 : 1 + Math.min(R.comboDmgCap, h.combo * R.comboDmgPerStack);
          const base = (eff.value + (eff.per_combo ?? 0) * h.combo) * gongli * ctx.linkMult * combat;
          for (const t of targets) {
            const knock = (m?.knock ?? 120) * (k === hits - 1 ? 1 : 0.35);
            total += hitEnemy(w, t, base, ctx, seg * (ctx.isCombo ? 0.07 : 0.11), knock).dmg;
          }
          seg++;
          if (!ctx.isCombo) addCombo(w, 1);
        }
        break;
      }
      case 'true_damage': {
        const targets = eff.target === 'all' ? aliveActive(w) : [front!];
        for (const t of targets) {
          const rep = receiveDamage(w, t, container({ attacker: w.hero, dmg: eff.value, isTrueDamage: true, impact: 420 }));
          total += rep.dmg;
          w.stats.dmgDealt += rep.dmg;
          emit(w, { type: 'hit', uid: t.uid, src: 0, value: rep.dmg, crit: true, heavy: true, style: 'true', kind: 'true', delay: 0.05 });
        }
        break;
      }
      case 'qi': {
        const gain = Math.round(eff.value * ctx.masteryMult);
        const a = Math.min(h.maxQi - h.qi, gain);
        h.qi += a;
        emit(w, { type: 'float', uid: 0, text: `+${Math.round(a)} 内力`, kind: 'qi' });
        break;
      }
      case 'qi_per_combo': {
        const a = Math.min(h.maxQi - h.qi, eff.value * ctx.preCombo);
        if (a > 0) {
          h.qi += a;
          emit(w, { type: 'float', uid: 0, text: `+${Math.round(a)} 内力`, kind: 'qi' });
        }
        break;
      }
      case 'heal': {
        const raw = Math.round((eff.value + (eff.per_combo ?? 0) * ctx.preCombo) * ctx.masteryMult);
        const a = Math.min(w.hero.maxHp - w.hero.hp, raw);
        if (raw > 0) {
          w.hero.hp += a;
          emit(w, { type: 'float', uid: 0, text: `+${a} 生命`, kind: 'heal' });
        }
        break;
      }
      case 'shield': {
        const g = Math.round(eff.value * ctx.masteryMult);
        applyBuff(w.hero.status, 'shield', R.shieldDuration, g);
        emit(w, { type: 'float', uid: 0, text: `+${g} 护体`, kind: 'shield' });
        break;
      }
      case 'shield_from_last_damage': {
        const g = Math.round(h.lastSkillDamage * eff.ratio);
        if (g > 0) {
          applyBuff(w.hero.status, 'shield', R.shieldDuration, g);
          emit(w, { type: 'float', uid: 0, text: `+${g} 护体`, kind: 'shield' });
        }
        break;
      }
      case 'status': {
        if (!front) break;
        if (eff.status === 'poxian') {
          applyDebuff(front.status, 'poxian', { duration: R.poxianDuration, stacks: eff.value, dead: front.dead, boss: front.boss, rng: w.rng });
          emit(w, { type: 'status', uid: front.uid, text: `破绽 ${front.status.debuffs.poxian.numStacks}`, kind: 'poxian' });
        } else {
          for (let i = 0; i < eff.value; i++) {
            const r = applyDebuff(front.status, 'dianxue', { duration: R.dianxueDuration, dead: front.dead, boss: front.boss, rng: w.rng });
            if (r.result === 'applied') {
              // 定身打断前摇（≈ Frozen 时 Attack 返回 0）
              if (front.act === 'windup') {
                front.act = 'idle';
                front.pendingIntent = null;
                front.restoreTime = w.t + 0.3;
                emit(w, { type: 'enemy_interrupt', uid: front.uid });
              }
              emit(w, { type: 'status', uid: front.uid, text: r.duration < R.dianxueDuration - 1e-6 ? '点穴(减)' : '点穴', kind: 'dianxue', value: r.duration });
            } else {
              emit(w, { type: 'resist', uid: front.uid, text: r.result === 'resisted' ? '抵抗点穴' : '穴道已闭' });
            }
          }
        }
        break;
      }
      case 'focus': {
        applyBuff(w.hero.status, 'focus', R.focusDuration, eff.mult);
        emit(w, { type: 'float', uid: 0, text: '凝神', kind: 'qi' });
        break;
      }
      case 'combo': {
        addCombo(w, eff.value);
        break;
      }
    }
  }
  return total;
}

function discover(w: World, id: string) {
  if (!w.known.includes(id) && !w.newly.includes(id)) w.newly.push(id);
  w.h.combosTriggered[id] = (w.h.combosTriggered[id] ?? 0) + 1;
}

const comboCtx = (style: string): ResolveCtx => ({
  manual: null, isOpener: false, preCombo: 0, masteryExtra: 0, masteryMult: 1, usedFocus: false, linkMult: 1,
  forceCrit: false, critMult: 1, critChance: 0, isCombo: true, style, heavy: true
});

/** 前摇结束：结算这一招（≈ MeleeCombat.Attack 返回的 DamageAndEffectContainer 交给 DefendMelee/ReceiveDamage） */
function resolveManual(w: World, slot: number): boolean {
  const h = w.h;
  const inst = h.slots[slot];
  if (!inst) return false;
  const manual = MANUAL_MAP[inst.id];
  const isAttack = manual.phase !== 'art';
  const preCombo = h.combo;
  const isOpener = isAttack && h.passAttacks === 0;
  if (isAttack) h.passAttacks++;
  const linkMult = manual.phase === 'link' && preCombo === 0 ? 0.5 : 1;
  const masteryExtra = (inst.level - 1) * 0.5 + (inst.trueForm ? 0.5 : 0);
  const masteryMult = 1 + masteryExtra;
  const hasDamage = manual.effects.some((e) => e.op === 'damage');
  const usedFocus = hasDamage && hasBuff(w.hero.status, 'focus');
  if (usedFocus) removeBuff(w.hero.status, 'focus');

  const front = frontline(w);
  let forceCrit = false;
  const critMult = h.critMult;
  // 重击打定身目标：碎穴必暴（≈ 冻结目标不能闪避格挡 + 碎冰暴击加成），并解除定身
  if (manual.heavy && front && hasDebuff(front.status, 'dianxue')) {
    forceCrit = true;
    removeDebuff(front.status, 'dianxue');
    emit(w, { type: 'shatter', uid: front.uid });
  }
  const firstDmg = manual.effects.find((e) => e.op === 'damage') as Extract<EffectDef, { op: 'damage' }> | undefined;
  const critChance = Math.min(1, h.critRate + (firstDmg?.crit_bonus ?? 0) + (firstDmg?.crit_per_combo ?? 0) * preCombo);
  // 一招只判一次暴击：先掷骰，再交给各段统一使用
  if (!forceCrit && hasDamage && w.rng.chance(critChance)) forceCrit = true;

  const ctx: ResolveCtx = {
    manual, isOpener, preCombo, masteryExtra, masteryMult, usedFocus, linkMult,
    forceCrit, critMult, critChance: 0, isCombo: false, style: manual.style, heavy: manual.heavy
  };
  const hitsBefore = w.stats.hits;
  const dealt = resolveEffects(w, manual.effects, ctx);
  const landed = w.stats.hits > hitsBefore;
  if (hasDamage && !landed) emit(w, { type: 'whiff', uid: 0, slot });
  h.lastSkillDamage = dealt;
  if (manual.phase === 'finisher') h.combo = 0;
  h.seq.push(manual.id);
  if (h.seq.length > 8) h.seq.shift();
  markDowns(w);

  // A. 顺序绝学：连段尾部按顺序命中配方（中途断招 / 连击超时会清空序列）
  for (const c of DATA.combos) {
    if (c.type !== 'sequence') continue;
    const n = c.sequence.length;
    if (h.seq.length < n) continue;
    if (!h.seq.slice(-n).every((id, i) => id === c.sequence[i])) continue;
    discover(w, c.id);
    h.ultimateTimer = R.juexueTime;
    emit(w, { type: 'combo', uid: 0, id: c.id, text: c.name });
    resolveEffects(w, c.effects, comboCtx('combo'));
    markDowns(w);
  }
  // B. 蓄势绝学（≈ CheckBattlerunes）：攒满后下一次打出 release 招式时触发并清槽
  for (const c of DATA.combos) {
    if (c.type !== 'meter') continue;
    const prog = h.meter[c.id];
    const full = Object.entries(c.quotas).every(([id, q]) => (prog[id] ?? 0) >= q);
    if (full && manual.id === c.release && frontline(w)) {
      discover(w, c.id);
      h.ultimateTimer = R.juexueTime;
      emit(w, { type: 'combo', uid: 0, id: c.id, text: c.name, kind: 'meter' });
      resolveEffects(w, c.effects, comboCtx('meter'));
      for (const k of Object.keys(c.quotas)) prog[k] = 0;
      markDowns(w);
    } else if (!full && c.quotas[manual.id] !== undefined && (prog[manual.id] ?? 0) < c.quotas[manual.id]) {
      prog[manual.id] = (prog[manual.id] ?? 0) + 1;
    }
  }
  checkPhases(w);
  return landed;
}

function nextSlot(slots: Array<ManualInstance | null>, from: number): number {
  for (let i = from; i < slots.length; i++) if (slots[i]) return i;
  return -1;
}

function endCombat(w: World) {
  const h = w.h;
  h.inCombat = false;
  h.cursor = 0;
  h.passAttacks = 0;
  h.seq = [];
  h.combo = 0;
  h.comboTimer = 0;
}

/** 主角可出手时：取套路下一招（≈ CanAttack → Attack；内力不足 = 断招） */
function heroTryAttack(w: World) {
  const h = w.h;
  const hero = w.hero;
  const front = frontline(w);
  const inCombat = !!front && front.x - hero.x <= R.engageRange;
  if (!inCombat) {
    if (h.inCombat) endCombat(w);
    return;
  }
  if (!h.inCombat) {
    h.inCombat = true;
    // 接敌突进（≈ DwarfCombat.Charge：AddForce(_accel×4)）
    if (w.sec.dash && front!.x - hero.x > R.stopDist + 40) {
      hero.kx += 700;
      h.dashReady = true;
      emit(w, { type: 'float', uid: 0, text: '突进', kind: 'dash' });
    }
  }
  let slot = nextSlot(h.slots, h.cursor);
  if (slot === -1) {
    // 一轮打完，回到第一格：新一轮的第一招又算起手
    h.cursor = 0;
    h.passAttacks = 0;
    slot = nextSlot(h.slots, 0);
    if (slot === -1) return;
  }
  const inst = h.slots[slot]!;
  const m = MANUAL_MAP[inst.id];
  if (m.phase !== 'art' && front!.x - hero.x > Math.max(m.range, R.heroRange) + 8) return; // 等距离
  if (w.t < hero.restoreTime) return;
  h.cursor = slot + 1;
  if (h.qi + 1e-9 < m.cost) {
    // 断招：踉跄，连击与绝学序列清空，下一招重新算起手
    h.combo = 0;
    h.comboTimer = 0;
    h.seq = [];
    h.passAttacks = 0;
    h.fizzles++;
    hero.act = 'stagger';
    hero.actT = hero.actDur = R.staggerTime;
    emit(w, { type: 'fizzle', uid: 0, slot, id: m.id });
    return;
  }
  h.qi -= m.cost;
  h.casts++;
  h.pendingSlot = slot;
  hero.act = 'windup';
  hero.actT = hero.actDur = (m.windup / 1000) * (h.dashReady ? 0.5 : 1);
  h.dashReady = false;
  emit(w, { type: 'cast', uid: 0, slot, id: m.id, style: m.style, heavy: m.heavy, value: m.windup / 1000 });
}

function heroCombat(w: World) {
  const hero = w.hero;
  const h = w.h;
  if (hero.act === 'windup') {
    hero.actT -= DT;
    if (hero.actT <= 0) {
      const slot = h.pendingSlot;
      h.pendingSlot = -1;
      const landed = resolveManual(w, slot);
      const m = MANUAL_MAP[h.slots[slot]!.id];
      hero.act = 'recover';
      // 命中取消：命中后收势缩短，直接接下一招
      hero.actT = hero.actDur = (m.recover / 1000) * (landed ? R.hitCancel : 1);
    }
    return;
  }
  if (hero.act === 'recover' || hero.act === 'stagger') {
    hero.actT -= DT;
    if (hero.actT > 0) return;
    hero.act = 'idle';
  }
  if (hero.act === 'idle') heroTryAttack(w);
}

// ======================= 敌方出手 =======================

function enemyCombat(w: World, u: Unit) {
  const hero = w.hero;
  const dist = u.x - hero.x;
  if (u.act === 'windup') {
    u.actT -= DT;
    if (u.actT <= 0) {
      resolveIntent(w, u, dist);
      u.act = 'recover';
      u.actT = u.actDur = 0.3;
      u.restoreTime = w.t + u.interval;
    }
    return;
  }
  if (u.act === 'recover' || u.act === 'roar') {
    u.actT -= DT;
    if (u.actT > 0) return;
    u.act = 'idle';
  }
  if (w.t < u.restoreTime || dist > u.range || hero.dead) return;
  const intent = u.intents[u.intentIndex % u.intents.length];
  u.intentIndex = (u.intentIndex + 1) % u.intents.length;
  u.pendingIntent = intent;
  u.act = 'windup';
  const charged = intent.type === 'attack' && hasBuff(u.status, 'charge');
  u.actT = u.actDur = intent.type === 'attack' ? u.windup * (charged ? 1.35 : 1) : 0.3;
  emit(w, { type: 'enemy_windup', uid: u.uid, kind: intent.type, heavy: charged || u.boss });
}

function enrageMult(w: World, u: Unit): number {
  const wave = w.waves[u.wave];
  if (!wave || wave.state !== 'active') return 1;
  const over = w.t - wave.engagedAt - R.enrageAfter;
  return over > 0 ? 1 + R.enrageStep * Math.floor(over / R.enrageEvery + 1) : 1;
}

function resolveIntent(w: World, u: Unit, dist: number) {
  const intent = u.pendingIntent;
  u.pendingIntent = null;
  if (!intent) return;
  const hero = w.hero;
  switch (intent.type) {
    case 'attack': {
      if (dist > u.range + 50) {
        emit(w, { type: 'whiff', uid: u.uid });
        return;
      }
      let mult = 1;
      if (hasBuff(u.status, 'charge')) {
        mult = u.status.buffs.charge.quantity || 2;
        removeBuff(u.status, 'charge');
      }
      const dmg = (intent.value + u.alertBoost) * mult * enrageMult(w, u) * R.enemyDmgScale;
      const rep = receiveDamage(w, hero, container({ attacker: u, dmg, impact: mult > 1 ? 260 : 120, isDodgeable: true }));
      if (rep.dodged) {
        w.stats.dodges++;
        if (w.sec.dodgeQi > 0) w.h.qi = Math.min(w.h.maxQi, w.h.qi + w.sec.dodgeQi);
        emit(w, { type: 'float', uid: 0, text: w.sec.dodgeQi > 0 ? `闪避 +${w.sec.dodgeQi}内力` : '闪避', kind: 'dodge' });
        break;
      }
      w.stats.dmgTaken += rep.dmg;
      emit(w, { type: 'hit', uid: 0, src: u.uid, value: rep.dmg, crit: mult > 1, heavy: mult > 1 || u.boss, kind: 'enemy', text: rep.absorbed > 0 ? `护体 ${rep.absorbed}` : undefined });
      break;
    }
    case 'defend':
      applyBuff(u.status, 'shield', R.shieldDuration, intent.value);
      emit(w, { type: 'enemy_act', uid: u.uid, kind: 'defend', text: `+${intent.value} 护体` });
      break;
    case 'charge':
      applyBuff(u.status, 'charge', 10, 2);
      emit(w, { type: 'enemy_act', uid: u.uid, kind: 'charge', text: '蓄力' });
      break;
    case 'drain': {
      const a = Math.min(w.h.qi, intent.value);
      w.h.qi -= a;
      emit(w, { type: 'enemy_act', uid: u.uid, kind: 'drain', text: `-${Math.round(a)} 内力` });
      break;
    }
  }
}

// ======================= 阶段 / 击杀（CheckHalfHealthEffects、SignalKill） =======================

function markDowns(w: World) {
  for (const u of w.units) {
    if (u.side !== 'enemy' || u.dead || u.hp > 0) continue;
    u.dead = true;
    u.deadAt = w.t;
    u.act = 'idle';
    u.pendingIntent = null;
    w.gold += u.bounty; // 赏金：银两静默累加
    if (u.elite && !u.boss) {
      w.eliteKills++;
      if (w.waves[u.wave]?.kind === 'elite') w.eliteLoot++;
    }
    if (u.boss) w.bossKills++;
    emit(w, { type: 'down', uid: u.uid, value: u.bounty });
  }
}

function checkPhases(w: World) {
  for (const u of w.units) {
    if (u.side !== 'enemy' || u.dead) continue;
    const phases = DATA.enemies[u.defId]?.phases;
    if (!phases || u.phase >= phases.length) continue;
    const ph = phases[u.phase];
    const trig =
      'hpBelow' in ph.when
        ? u.hp <= u.maxHp * ph.when.hpBelow
        : w.waves[u.wave].units.some((id) => id !== u.uid && w.units[id].dead);
    if (!trig) continue;
    u.phase++;
    u.phaseName = ph.name;
    u.intents = ph.intents;
    u.intentIndex = 0;
    if (ph.shield) applyBuff(u.status, 'shield', 30, ph.shield);
    // 变阶：短暂怒吼（打断自身前摇），不暂停战斗
    u.act = 'roar';
    u.actT = u.actDur = R.phaseRoar;
    u.pendingIntent = null;
    u.restoreTime = Math.max(u.restoreTime, w.t + R.phaseRoar + 0.2);
    emit(w, { type: 'phase', uid: u.uid, id: ph.name, text: ph.shout });
  }
}

// ======================= 移动（CheckMovement） =======================

function approach(v: number, target: number, accel: number, decel: number) {
  if (v < target) return Math.min(target, v + accel * DT);
  return Math.max(target, v - decel * DT);
}

function heroMove(w: World) {
  const hero = w.hero;
  const front = frontline(w);
  let want = hero.speed;
  if (hero.act === 'stagger' || hasDebuff(hero.status, 'dianxue')) want = 0;
  if (front && front.x - hero.x <= R.stopDist) want = 0;
  if (front && hero.act === 'windup' && front.x - hero.x <= R.heroRange) want = 0;
  // 首领登场：走到擂台边缘站定
  const bossWave = w.waves[w.waves.length - 1];
  if (bossWave && bossWave.state === 'dormant' && w.bossIntroStarted) {
    const bx = Math.min(...bossWave.units.map((id) => w.units[id].x));
    if (bx - hero.x <= 330) want = 0;
  }
  if (w.status !== 'running' || hero.x >= w.length - 300) want = 0;
  hero.vx = approach(hero.vx, want, R.heroAccel, R.heroDecel);
  hero.x += (hero.vx + hero.kx) * DT;
  hero.kx *= Math.exp(-R.friction * DT);
}

function enemyMove(w: World, u: Unit) {
  let want = 0;
  if (u.active && !hasDebuff(u.status, 'dianxue') && u.act !== 'windup' && u.act !== 'roar') {
    const dist = u.x - w.hero.x;
    want = -u.speed;
    if (dist <= u.range * 0.85) want = 0;
    // 不和前面的同伴挤在一起
    for (const o of w.units) {
      if (o === u || o.side !== 'enemy' || o.dead || !o.active) continue;
      if (o.x < u.x && u.x - o.x < R.allySpacing) want = 0;
    }
  }
  u.vx = -approach(-u.vx, -want, 900, 2400);
  u.x += (u.vx + u.kx) * DT;
  u.kx *= Math.exp(-R.friction * DT);
}

/** CheckFrontlines：越过主角的敌人推回主角身前 */
function checkFrontlines(w: World) {
  const minX = w.hero.x + 46;
  for (const u of w.units) {
    if (u.side !== 'enemy' || u.dead) continue;
    if (u.x < minX) {
      u.x = minX;
      if (u.kx < 0) u.kx = 0;
      if (u.vx < 0) u.vx = 0;
    }
  }
}

// ======================= 每个单位每步（AutobattleControl） =======================

function updateTimers(w: World, u: Unit) {
  u.statusTimer += DT;
  while (u.statusTimer >= R.tick) {
    u.statusTimer -= R.tick;
    const expired = updateStatusTimers(u.status, R.tick);
    if (u.side === 'enemy' && expired.includes('poxian')) emit(w, { type: 'status', uid: u.uid, text: '', kind: 'poxian_end' });
  }
  if (u.side === 'hero') {
    const h = w.h;
    if (h.ultimateTimer > 0) h.ultimateTimer -= DT;
    // 内功自生护体（≈ HamHockRoutine 一类的周期效果）
    if (w.sec.shieldEvery > 0 && w.status === 'running') {
      h.shieldTimer -= DT;
      if (h.shieldTimer <= 0) {
        h.shieldTimer += w.sec.shieldEvery;
        applyBuff(u.status, 'shield', R.shieldDuration, w.sec.shieldValue);
        emit(w, { type: 'float', uid: 0, text: `+${w.sec.shieldValue} 护体`, kind: 'shield' });
      }
    }
    if (h.comboTimer > 0) {
      h.comboTimer -= DT;
      if (h.comboTimer <= 0) {
        // 连击超时：连段断开
        h.combo = 0;
        h.seq = [];
      }
    }
  }
}

/** UpdateMana：每 0.1s 回一次内力；绝学释放期间不回 */
function updateMana(w: World) {
  const h = w.h;
  if (h.ultimateTimer > 0) return;
  h.manaTimer += DT;
  while (h.manaTimer >= R.tick) {
    h.manaTimer -= R.tick;
    h.qi = Math.min(h.maxQi, h.qi + R.qiRegenTick * (1 + w.sec.qiRegen));
  }
}

function autobattle(w: World, u: Unit) {
  u.prevX = u.x;
  if (u.dead) return;
  if (u.side === 'hero') heroMove(w);
  else enemyMove(w, u);
  updateTimers(w, u);
  if (hasDebuff(u.status, 'dianxue')) return; // 定身：不回气、不出手
  if (u.side === 'hero') {
    updateMana(w);
    if (w.status === 'running') heroCombat(w);
  } else if (u.active && w.status === 'running') enemyCombat(w, u);
}

// ======================= BattleManager / Deploy =======================

function activateWave(w: World, wi: number) {
  const wave = w.waves[wi];
  wave.state = 'active';
  wave.engagedAt = w.t;
  wave.units.forEach((id, i) => {
    const u = w.units[id];
    u.active = true;
    // 错开首次出手（≈ SpawnDelayed 逐个投入）
    u.restoreTime = w.t + 0.5 + i * 0.45;
  });
  emit(w, { type: 'wave_engage', value: wi, kind: wave.kind });
}

export function stepWorld(w: World) {
  if (w.status !== 'running') {
    w.t += DT;
    for (const u of w.units) autobattle(w, u);
    return;
  }
  w.t += DT;
  const hero = w.hero;

  // 首领登场：靠近关底时触发横幅，倒计时内首领不动
  const last = w.waves.length - 1;
  const bossWave = w.waves[last];
  if (bossWave && bossWave.kind === 'boss' && bossWave.state === 'dormant') {
    const bx = Math.min(...bossWave.units.map((id) => w.units[id].x));
    const prevCleared = w.waves.slice(0, last).every((wv) => wv.state === 'cleared');
    if (!w.bossIntroStarted && prevCleared && hero.x >= bx - R.aggroRange - 260) {
      w.bossIntroStarted = true;
      w.bossIntroT = R.bossIntro;
      emit(w, { type: 'boss_intro', value: last });
    }
    if (w.bossIntroStarted) {
      w.bossIntroT -= DT;
      if (w.bossIntroT <= 0) activateWave(w, last);
    }
  }
  // 小怪 / 精英：进入警戒距离即投入战斗（不弹任何提示）
  w.waves.forEach((wave, wi) => {
    if (wave.state !== 'dormant' || wave.kind === 'boss') return;
    const fx = Math.min(...wave.units.map((id) => w.units[id].x));
    if (hero.x >= fx - R.aggroRange) activateWave(w, wi);
  });

  for (const u of w.units) autobattle(w, u);
  checkFrontlines(w);
  markDowns(w);
  checkPhases(w);

  // 路上拾取
  w.stageEvents.forEach((e, i) => {
    if (e.type !== 'pickup' || w.taken.includes(i)) return;
    if (hero.x >= e.x - 20) {
      w.taken.push(i);
      if (e.kind === 'pill') {
        const a = Math.min(hero.maxHp - hero.hp, e.value);
        hero.hp += a;
        emit(w, { type: 'pickup', uid: 0, value: a, kind: 'pill', text: `金创丹 +${a}` });
      } else {
        w.gold += e.value;
        emit(w, { type: 'pickup', uid: 0, value: e.value, kind: 'silver', text: `碎银 +${e.value}` });
      }
    }
  });

  // 波次清空：无提示，主角直接继续跑
  w.waves.forEach((wave, wi) => {
    if (wave.state !== 'active') return;
    if (wave.units.every((id) => w.units[id].dead)) {
      wave.state = 'cleared';
      emit(w, { type: 'wave_clear', value: wi, kind: wave.kind });
      if (wi === last) {
        w.status = 'cleared';
        w.endT = w.t;
        emit(w, { type: 'stage_clear' });
      }
    }
  });

  if (hero.hp <= 0 && w.status === 'running') {
    hero.dead = true;
    w.status = 'defeat';
    w.endT = w.t;
    emit(w, { type: 'defeat' });
  }
}

/** 无头跑完整个副本（测试 / 平衡模拟 / #debug clearStage） */
export function simulateWorld(w: World, maxSeconds = 900): World {
  const n = Math.ceil(maxSeconds * R.hz);
  for (let i = 0; i < n && w.status === 'running'; i++) {
    stepWorld(w);
    w.events.length = 0;
  }
  return w;
}

export function stageWorldConfig(stage: StageDef, base: Omit<WorldConfig, 'length' | 'events'>): WorldConfig {
  return { ...base, length: stage.length, events: stage.events };
}

export const comboName = (id: string) => COMBO_MAP[id]?.name ?? id;
