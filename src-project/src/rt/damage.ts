/**
 * 伤害结算 —— 顺序照 Dwarves `DamageHandler.ReceiveDamage`：
 *   0. 记下受击前生命百分比 healthPerc（后面的处决线用它）
 *   1. 暴击判定（canCrit / 强制暴击；点穴中的目标被重击 = 「碎冰」式必暴，由调用方设置 forceCrit）
 *   2. 闪避（轻功提供；被定身不能闪避）。格挡 / 免疫本作暂无
 *   3. 暴击倍率（击退 ×1.2）
 *   4. 抗性：抗性% = 100×(1 − 200/(200+armor))，上限 95%；击退也按抗性衰减 → ApplyImpact（冲量 / 质量）
 *   5. 非处决时：非真伤 ×(1−抗性%)；×「状态加伤」DamageAdjustmentsFromStatus（破绽层数加算；带破绽且低血 → 处决）；
 *      护体吸收 ApplyDamageToShield（真伤无视护体，沿用我们原规则）
 *   6. 处决：伤害 = 当前生命 + 10
 *   7. reduceHealth → 返回 DamageReport（是否击杀 / 暴击 / 处决）
 * 我方实现，未复制原代码。
 */
import { DATA } from '../data';
import { applyDamageToShield, debuffStacks, hasDebuff, removeDebuff } from './status';
import type { Unit, World } from './world';

export interface DamageContainer {
  attacker: Unit | null;
  dmg: number;
  canCrit: boolean;
  critChance: number;
  critMult: number;
  forceCrit: boolean;
  isTrueDamage: boolean;
  isExecute: boolean;
  /** 招式本身是否允许触发破绽处决（绝学追加伤害不处决，沿用原规则） */
  canExecute: boolean;
  /** 是否消耗目标破绽（op=damage 消耗；真伤不消耗） */
  consumePoxian: boolean;
  impact: number;
  isDodgeable: boolean;
}

export interface DamageReport {
  dmg: number;
  absorbed: number;
  crit: boolean;
  killed: boolean;
  executed: boolean;
  consumedPoxian: number;
  dodged: boolean;
}

export function container(partial: Partial<DamageContainer> & { dmg: number }): DamageContainer {
  return {
    attacker: null,
    canCrit: false,
    critChance: 0,
    critMult: DATA.realtime.critMult,
    forceCrit: false,
    isTrueDamage: false,
    isExecute: false,
    canExecute: false,
    consumePoxian: false,
    impact: 0,
    isDodgeable: false,
    ...partial
  };
}

/** 抗性百分比（0..95） */
export function resistPct(armor: number): number {
  if (armor <= 0) return 0;
  return Math.min(95, Math.max(0, 100 * (1 - 200 / (200 + armor))));
}

/** ApplyImpact：冲量 / 质量 → 击退速度（向受击方的背后） */
export function applyImpact(target: Unit, impulse: number) {
  if (impulse <= 0) return;
  const dir = target.side === 'enemy' ? 1 : -1;
  target.kx += (dir * impulse) / target.mass;
}

/** DamageAdjustmentsFromStatus：对带状态的目标加伤（加算），满足条件直接处决 */
function damageAdjustmentsFromStatus(target: Unit, c: DamageContainer, healthPerc: number): { mult: number; consumed: number } {
  const R = DATA.realtime;
  let mult = 1;
  let consumed = 0;
  const stacks = debuffStacks(target.status, 'poxian');
  if (stacks > 0 && c.consumePoxian) {
    consumed = stacks;
    if (c.canExecute && stacks >= R.executeStacks && healthPerc < R.executeHp) c.isExecute = true;
    else mult += Math.min(stacks * R.poxianPerStack, R.poxianCap);
    removeDebuff(target.status, 'poxian');
  }
  return { mult, consumed };
}

export function receiveDamage(w: World, target: Unit, orig: DamageContainer): DamageReport {
  const c = { ...orig };
  const rep: DamageReport = { dmg: 0, absorbed: 0, crit: false, killed: false, executed: false, consumedPoxian: 0, dodged: false };
  if (target.dead) return rep;
  let dmg = c.dmg;
  let impact = c.impact;
  // 0
  const healthPerc = target.hp / target.maxHp;
  // 1. 暴击判定
  if (c.forceCrit || (c.canCrit && w.rng.chance(c.critChance))) rep.crit = true;
  // 2. 闪避（轻功）：被定身时不能闪避；闪避成功本次伤害归零（格挡 / 免疫本作暂无）
  if (c.isDodgeable && target.dodge > 0 && !hasDebuff(target.status, 'dianxue') && w.rng.chance(target.dodge)) {
    rep.dodged = true;
    return rep;
  }
  // 3. 暴击倍率
  if (rep.crit) {
    dmg *= c.critMult;
    impact *= 1.2;
  }
  // 4. 抗性与击退
  const resist = resistPct(target.armor);
  impact *= 1 - resist / 100;
  applyImpact(target, impact);
  // 5. 非处决：抗性减伤、状态加伤、护体
  const adj = damageAdjustmentsFromStatus(target, c, healthPerc);
  rep.consumedPoxian = adj.consumed;
  if (!c.isExecute) {
    if (!c.isTrueDamage) dmg *= 1 - resist / 100;
    dmg *= adj.mult;
    dmg = Math.max(0, Math.round(dmg));
    if (!c.isTrueDamage) {
      const sh = applyDamageToShield(target.status, dmg);
      rep.absorbed = sh.absorbed;
      dmg = sh.rest;
    }
  }
  // 6. 处决
  if (c.isExecute) {
    dmg = target.hp + 10;
    rep.executed = true;
  }
  // 7. reduceHealth
  const dealt = Math.min(target.hp, dmg);
  target.hp = Math.max(0, target.hp - dmg);
  target.lastHitAt = w.t;
  rep.dmg = c.isExecute ? dealt : dmg;
  rep.killed = target.hp <= 0;
  return rep;
}
