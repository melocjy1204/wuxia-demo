/**
 * 状态系统 —— 结构照 Dwarves `StatusHandler`：
 * - 每个状态一个 EffectContainer：activeTimer（剩余秒数，-20 表示未激活）、numStacks、quantity、DRStacks/DRTimer；
 * - ApplyDebuff → CheckApplyDebuff（已死 / 免疫 / 首领固定抵抗 CheckRaidImmunities → 递减 GetDebuffDurationFromDR）；
 * - UpdateTimers(0.1) 由单位每 0.1s 调一次：倒计时、到期移除、DR 窗口衰减。
 * 我方实现，未复制原代码。
 */
import { DATA } from '../data';
import type { SeededRng } from '../rng';

/** 点穴 ≈ Frozen（定身、停回气、不能格挡，DR 递减）；破绽 ≈ 叠层 debuff，由伤害结算的「状态加伤」消耗 */
export type DebuffId = 'dianxue' | 'poxian';
/** 护体 ≈ Buff.Shield（吸收量 quantity）；凝神 ≈ 一次性 AttackUp；蓄力 ≈ AttackUp；狂暴 ≈ Raid 激怒 */
export type BuffId = 'shield' | 'focus' | 'charge' | 'enrage';

export interface EffectContainer {
  activeTimer: number;
  numStacks: number;
  quantity: number;
  DRStacks: number;
  DRTimer: number;
}

export interface StatusState {
  debuffs: Record<DebuffId, EffectContainer>;
  buffs: Record<BuffId, EffectContainer>;
}

const blank = (): EffectContainer => ({ activeTimer: -20, numStacks: 0, quantity: 0, DRStacks: 0, DRTimer: -20 });

export function createStatus(): StatusState {
  return {
    debuffs: { dianxue: blank(), poxian: blank() },
    buffs: { shield: blank(), focus: blank(), charge: blank(), enrage: blank() }
  };
}

export const hasDebuff = (s: StatusState, d: DebuffId) => s.debuffs[d].activeTimer > 0;
export const hasBuff = (s: StatusState, b: BuffId) => s.buffs[b].activeTimer > 0;
export const debuffStacks = (s: StatusState, d: DebuffId) => (hasDebuff(s, d) ? s.debuffs[d].numStacks : 0);

export type ApplyResult = 'applied' | 'resisted' | 'immune' | 'dead';

/**
 * 递减：照 GetDebuffDurationFromDR —— DR 窗口内每次时长 ×0.5^层数；第 4 次免疫（并把窗口延到效果结束后 3s）；
 * 每次施加把窗口延长 10s。
 */
export function durationFromDR(c: EffectContainer, duration: number): number {
  if (c.DRTimer > 0) duration *= Math.pow(0.5, c.DRStacks);
  c.DRStacks++;
  if (c.DRStacks > 4) return 0;
  if (c.DRStacks === 4) {
    c.DRTimer = Math.max(0, c.activeTimer) + 3;
    return 0;
  }
  c.DRTimer = Math.max(0, c.DRTimer) + 10;
  return duration;
}

/** ApplyDebuff/CheckApplyDebuff。boss = 首领，带固定抵抗概率（对应 Raid Boss 的 CheckRaidImmunities）。 */
export function applyDebuff(
  s: StatusState,
  d: DebuffId,
  opts: { duration: number; stacks?: number; dead: boolean; boss: boolean; rng: SeededRng }
): { result: ApplyResult; duration: number } {
  if (opts.dead) return { result: 'dead', duration: 0 };
  const c = s.debuffs[d];
  if (d === 'dianxue') {
    if (opts.boss && opts.rng.chance(DATA.realtime.bossResist)) return { result: 'resisted', duration: 0 };
    const dur = durationFromDR(c, opts.duration);
    if (dur <= 0) return { result: 'immune', duration: 0 };
    // 冻结类：不叠层，时长取较长
    c.activeTimer = Math.max(c.activeTimer, dur);
    c.numStacks = 1;
    return { result: 'applied', duration: dur };
  }
  // 叠层类（照 Poisoned）：层数累加，时长刷新为较长者
  if (c.activeTimer <= 0) c.numStacks = 0;
  c.numStacks += opts.stacks ?? 1;
  c.activeTimer = Math.max(c.activeTimer, opts.duration);
  return { result: 'applied', duration: opts.duration };
}

export function removeDebuff(s: StatusState, d: DebuffId) {
  const c = s.debuffs[d];
  c.activeTimer = -20;
  c.numStacks = 0;
}

/** ApplyBuff：数值取较大者（不叠加），时长取较长者 —— 与 Dwarves 一致，护体不会无限叠 */
export function applyBuff(s: StatusState, b: BuffId, duration: number, quantity = 0) {
  const c = s.buffs[b];
  if (c.activeTimer <= 0) c.quantity = 0;
  c.quantity = Math.max(c.quantity, quantity);
  c.activeTimer = Math.max(c.activeTimer, duration);
}

export function removeBuff(s: StatusState, b: BuffId) {
  const c = s.buffs[b];
  c.activeTimer = -20;
  c.quantity = 0;
}

/** ApplyDamageToShield：返回护体吸收后剩余的伤害 */
export function applyDamageToShield(s: StatusState, dmg: number): { rest: number; absorbed: number } {
  if (!hasBuff(s, 'shield')) return { rest: dmg, absorbed: 0 };
  const c = s.buffs.shield;
  const left = c.quantity - dmg;
  if (left <= 0) {
    const absorbed = c.quantity;
    removeBuff(s, 'shield');
    return { rest: -left, absorbed };
  }
  c.quantity = left;
  return { rest: 0, absorbed: dmg };
}

/** UpdateTimers(deltaTick)：倒计时、到期移除、DR 窗口衰减（窗口走完 DRStacks 清零） */
export function updateStatusTimers(s: StatusState, deltaTick: number): DebuffId[] {
  const expired: DebuffId[] = [];
  for (const k of Object.keys(s.debuffs) as DebuffId[]) {
    const c = s.debuffs[k];
    if (c.activeTimer > 0) c.activeTimer -= deltaTick;
    else if (c.activeTimer > -10) {
      c.activeTimer = -20;
      c.numStacks = 0;
      expired.push(k);
    }
    if (c.DRTimer > 0) c.DRTimer -= deltaTick;
    else c.DRStacks = 0;
  }
  for (const k of Object.keys(s.buffs) as BuffId[]) {
    const c = s.buffs[k];
    if (c.activeTimer > 0) c.activeTimer -= deltaTick;
    else if (c.activeTimer > -10) {
      c.activeTimer = -20;
      c.quantity = 0;
    }
  }
  return expired;
}
