import React, { useEffect, useRef, useState } from 'react';
import { DATA, ENEMY_EMOJI, MANUAL_MAP, STYLE_EMOJI } from './data';
import { describeComboDisplay, formatIntent, frontIndex, runToEnd, stepBattle } from './engine';
import { ENEMY_LOOK, Figure } from './Figures';
import type { BattleEvent, BattleState, IntentDef, Style } from './types';

/**
 * 副本内的遭遇战表演层（嵌在卷轴世界里，背景透明）。
 * 完全由引擎 stepBattle 的事件驱动，不改规则/数值。支持 1~3 名敌人。
 * 站位（舞台坐标，人物中心 x）：主角 280；敌人 760 + i×150（首领 800）。
 */

export const PLAYER_X = 280;
export function enemyX(i: number, count: number, boss: boolean): number {
  if (count === 1) return boss ? 820 : 780;
  return 740 + i * 150;
}

type PlayerPose = 'idle' | 'dash' | 'strike' | 'return' | 'cast' | 'stumble' | 'hit' | 'down';
type EnemyPose = 'idle' | 'hit' | 'windup' | 'dash' | 'strike' | 'return' | 'guard' | 'charge' | 'drain' | 'stunned' | 'roar';

interface Fx {
  playerPose: PlayerPose;
  enemyPose: EnemyPose;
  actor: number | null;
  hitIdx: number[];
  activeSlot: number | null;
  fizzleSlot: number | null;
  strikes: Array<{ style: Style; heavy: boolean; key: number; at: number | 'player' }>;
  turnSide: 'player' | 'enemy' | null;
  banner: { kind: 'intro' | 'round' | 'victory' | 'defeat' | 'phase'; text: string; sub?: string; key: number } | null;
  cutin: { name: string; key: number } | null;
  bigWord: { text: string; kind: 'fizzle' | 'execute' | 'skip'; key: number; x?: number } | null;
  execute: number | null;
  shake: boolean;
  dashTo: number;
}

const IDLE_FX: Fx = {
  playerPose: 'idle',
  enemyPose: 'idle',
  actor: null,
  hitIdx: [],
  activeSlot: null,
  fizzleSlot: null,
  strikes: [],
  turnSide: null,
  banner: null,
  cutin: null,
  bigWord: null,
  execute: null,
  shake: false,
  dashTo: 0
};

interface FloatItem {
  id: number;
  text: string;
  kind: NonNullable<BattleEvent['floatKind']>;
  target: 'player' | number;
  x: number;
}

class Skipped extends Error {}
class Unmounted extends Error {}

const REDUCED =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

export interface BattleEndResult {
  battle: BattleState;
  rngState: number;
  discovered: string[];
}

export function Encounter({
  initial,
  rngState,
  discovered,
  speed,
  onSpeed,
  intro,
  onWin,
  onDefeat,
  onHp
}: {
  initial: BattleState;
  rngState: number;
  discovered: string[];
  speed: 1 | 2;
  onSpeed: (s: 1 | 2) => void;
  /** 开场横幅（关底已有专门的首领登场，这里传 null） */
  intro: { text: string; sub: string } | null;
  onWin: (r: BattleEndResult) => void;
  onDefeat: (r: BattleEndResult) => void;
  onHp?: (hp: number) => void;
}) {
  const truth = useRef<BattleEndResult>({ battle: initial, rngState, discovered: [...discovered] });
  const [disp, setDisp] = useState<BattleState>(initial);
  const [fx, setFxState] = useState<Fx>(IDLE_FX);
  const fxRef = useRef<Fx>(IDLE_FX);
  const [logs, setLogs] = useState<BattleEvent[]>([]);
  const [floats, setFloats] = useState<FloatItem[]>([]);
  const [paused, setPausedState] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [ended, setEnded] = useState<null | 'victory' | 'defeat'>(null);
  const [showResult, setShowResult] = useState(false);
  const speedRef = useRef<1 | 2>(speed);
  const pausedRef = useRef(false);
  const stepReq = useRef(false);
  const skipRef = useRef(false);
  const aliveRef = useRef(true);
  const keyRef = useRef(1);
  const logRef = useRef<HTMLDivElement | null>(null);
  speedRef.current = speed;

  const n = initial.enemies.length;
  const isBossFight = initial.enemies.some((e) => e.boss);
  const ex = (i: number) => enemyX(i, n, initial.enemies[i]?.boss ?? false);

  const setFx = (patch: Partial<Fx>) => {
    fxRef.current = { ...fxRef.current, ...patch };
    setFxState(fxRef.current);
  };
  const k = () => keyRef.current++;

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs, logOpen]);

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!aliveRef.current) return reject(new Unmounted());
      if (skipRef.current) return reject(new Skipped());
      const dur = ms / speedRef.current;
      const t0 = performance.now();
      const tick = () => {
        if (!aliveRef.current) return reject(new Unmounted());
        if (skipRef.current) return reject(new Skipped());
        if (performance.now() - t0 >= dur) return resolve();
        window.setTimeout(tick, Math.min(40, dur));
      };
      window.setTimeout(tick, Math.min(40, dur));
    });
  }
  async function waitUnpaused() {
    while (pausedRef.current && !stepReq.current) {
      if (!aliveRef.current) throw new Unmounted();
      if (skipRef.current) throw new Skipped();
      await new Promise((r) => window.setTimeout(r, 60));
    }
    stepReq.current = false;
  }

  function pushFloats(events: BattleEvent[]) {
    const items: FloatItem[] = [];
    let i = 0;
    for (const ev of events) {
      if (!ev.floatText || !ev.floatTarget || ev.floatTarget === 'banner') continue;
      const target: FloatItem['target'] = ev.floatTarget === 'player' ? 'player' : ev.targetIndex ?? 0;
      items.push({ id: k(), text: ev.floatText, kind: ev.floatKind ?? 'dmg', target, x: (i % 3) * 30 - 30 });
      i++;
    }
    if (items.length) setFloats((prev) => [...prev.slice(-10), ...items]);
  }

  async function pushFloatsStaggered(events: BattleEvent[], gap: number) {
    const hits = events.filter((e) => e.floatText && e.floatTarget && e.floatTarget !== 'banner');
    for (let i = 0; i < hits.length; i++) {
      pushFloats([hits[i]]);
      const h = hits[i];
      if (h.floatTarget === 'enemy' && (h.type === 'damage' || h.type === 'true_damage')) {
        setFx({ hitIdx: [h.targetIndex ?? 0] });
      }
      if (i < hits.length - 1) await sleep(gap);
    }
  }

  /** 每个敌人在某组事件里掉的血（用于先显示招式伤害、绝学伤害稍后结算） */
  function lossByTarget(events: BattleEvent[]): number[] {
    const out = new Array(n).fill(0);
    for (const e of events) {
      if ((e.type === 'damage' || e.type === 'true_damage') && e.floatText) {
        const m = e.floatText.match(/-(\d+)/);
        if (m) out[e.targetIndex ?? 0] += Number(m[1]);
      }
    }
    return out;
  }

  async function shake(ms: number) {
    if (REDUCED) return;
    setFx({ shake: true });
    await sleep(ms);
    setFx({ shake: false });
  }

  async function animateStep(prev: BattleState, next: BattleState, events: BattleEvent[]) {
    if (events.length === 0) {
      setDisp(next);
      return;
    }
    setLogs((l) => [...l, ...events]);
    const first = events[0];

    if (first.type === 'turn_start') {
      setFx({ ...IDLE_FX, turnSide: 'player', banner: { kind: 'round', text: `第 ${next.turn} 回合`, sub: '我方出招', key: k() } });
      setDisp(next);
      pushFloats(events);
      await sleep(900);
      setFx({ banner: null });
      return;
    }

    if (first.type === 'defeat' || first.type === 'victory') {
      setDisp(next);
      return;
    }

    if (first.type === 'fizzle') {
      const slot = first.slotIndex ?? null;
      setFx({ turnSide: 'player', activeSlot: slot, fizzleSlot: slot });
      await sleep(220);
      setFx({ playerPose: 'stumble', bigWord: { text: '断招', kind: 'fizzle', key: k() } });
      setDisp(next);
      pushFloats(events);
      await sleep(900);
      setFx({ playerPose: 'idle', bigWord: null, fizzleSlot: null });
      return;
    }

    const castIdx = events.findIndex((e) => e.type === 'cast');
    if (castIdx !== -1) {
      const slot = events[castIdx].slotIndex ?? prev.slotCursor;
      const inst = prev.slots[slot];
      const manual = inst ? MANUAL_MAP[inst.id] : null;
      const isBreak = (e: BattleEvent) => e.type === 'combo_trigger' || e.type === 'victory' || e.type === 'phase_change';
      const firstBreak = events.findIndex(isBreak);
      const manualEvents = events.slice(0, firstBreak === -1 ? events.length : firstBreak);
      const comboStarts = events.map((e, i) => (e.type === 'combo_trigger' ? i : -1)).filter((i) => i >= 0);
      const comboGroups = comboStarts.map((s) => {
        let end = events.findIndex((e, i) => i > s && isBreak(e));
        if (end === -1) end = events.length;
        return events.slice(s, end);
      });
      const phaseEvents = events.filter((e) => e.type === 'phase_change');
      const comboLoss = lossByTarget(comboGroups.flat());
      const midState: BattleState = {
        ...next,
        enemies: next.enemies.map((e, i) => ({ ...e, hp: Math.min(prev.enemies[i].hp, e.hp + comboLoss[i]) }))
      };
      const executes = manualEvents.filter((e) => e.type === 'execute');
      const dealsDamage = manualEvents.some((e) => e.type === 'damage' || e.type === 'true_damage');
      const style: Style = manual?.style ?? 'fist';
      const heavy = !!manual?.heavy;
      const fi = Math.max(0, frontIndex(prev));
      const targets = Array.from(new Set(manualEvents.filter((e) => e.type === 'damage').map((e) => e.targetIndex ?? 0)));

      setFx({ turnSide: 'player', activeSlot: slot, playerPose: 'idle', enemyPose: 'idle', actor: null, hitIdx: [] });
      setDisp({ ...prev, activeSlotIndex: slot });
      await sleep(220);

      if (dealsDamage) {
        setFx({ playerPose: 'dash', dashTo: ex(fi) - PLAYER_X - 130 });
        await sleep(250);
        setFx({ playerPose: 'strike', strikes: (targets.length ? targets : [fi]).map((t) => ({ style, heavy, key: k(), at: t })) });
        await sleep(130);
        setDisp(midState);
        if (heavy) void shake(260).catch(() => {});
        await pushFloatsStaggered(manualEvents.filter((e) => e.type !== 'execute'), targets.length > 1 ? 70 : 130);
        await sleep(heavy ? 400 : 300);
        for (const exe of executes) {
          setFx({ execute: exe.targetIndex ?? 0, bigWord: { text: '处决', kind: 'execute', key: k(), x: ex(exe.targetIndex ?? 0) - 120 } });
          pushFloats([exe]);
          await shake(300);
          await sleep(600);
          setFx({ execute: null, bigWord: null });
        }
        setFx({ playerPose: 'return', strikes: [], hitIdx: [] });
        await sleep(240);
        setFx({ playerPose: 'idle' });
      } else {
        setFx({ playerPose: 'cast', strikes: [{ style: 'inner', heavy: false, key: k(), at: 'player' }] });
        await sleep(200);
        setDisp(midState);
        await pushFloatsStaggered(manualEvents, 150);
        await sleep(480);
        setFx({ playerPose: 'idle', strikes: [] });
      }

      for (const g of comboGroups) {
        const m = g[0].text.match(/【(.+?)】/);
        setFx({ cutin: { name: m ? m[1] : '绝学', key: k() } });
        await sleep(450);
        void shake(420).catch(() => {});
        await sleep(850);
        const tg = Array.from(new Set(g.filter((e) => e.targetIndex !== undefined).map((e) => e.targetIndex!)));
        setFx({ cutin: null, strikes: tg.map((t) => ({ style: 'palm' as Style, heavy: true, key: k(), at: t })) });
        await pushFloatsStaggered(g.slice(1), 90);
        await sleep(360);
        setFx({ strikes: [], hitIdx: [] });
      }
      setDisp(next);

      for (const ph of phaseEvents) {
        const t = ph.targetIndex ?? 0;
        const shout = ph.text.replace(/进入「.*$/, '').replace(next.enemies[t].name, '');
        setFx({ actor: t, enemyPose: 'roar', banner: { kind: 'phase', text: ph.floatText ?? '', sub: `${next.enemies[t].name} · ${shout}`, key: k() } });
        void shake(500).catch(() => {});
        await sleep(1500);
        setFx({ banner: null, enemyPose: 'idle', actor: null });
      }
      return;
    }

    // 敌方行动（每步一名）
    const actor = first.actorIndex ?? 0;
    const pe = prev.enemies[actor];
    const intent: IntentDef = pe.intents[pe.intentIndex];
    if (first.type === 'enemy_skip') {
      setFx({ turnSide: 'enemy', activeSlot: null, actor, enemyPose: 'stunned', bigWord: { text: '穴道受制', kind: 'skip', key: k(), x: ex(actor) - 90 } });
      setDisp(next);
      pushFloats(events);
      await sleep(900);
      setFx({ enemyPose: 'idle', bigWord: null, actor: null });
      return;
    }
    if (first.type === 'enemy_action') {
      setFx({ turnSide: 'enemy', activeSlot: null, actor, enemyPose: 'idle', dashTo: -(ex(actor) - PLAYER_X - 130) });
      setDisp({ ...prev, activeSlotIndex: null });
      await sleep(160);
      if (intent.type === 'attack') {
        const charged = pe.chargeMult > 0;
        setFx({ enemyPose: 'windup' });
        await sleep(charged ? 480 : 340);
        setFx({ enemyPose: 'dash' });
        await sleep(230);
        setFx({ enemyPose: 'strike', playerPose: 'hit' });
        setDisp(next);
        pushFloats(events);
        if (charged || pe.boss) void shake(300).catch(() => {});
        await sleep(400);
        setFx({ enemyPose: 'return' });
        await sleep(240);
      } else {
        setFx({ enemyPose: intent.type === 'defend' ? 'guard' : intent.type === 'charge' ? 'charge' : 'drain' });
        await sleep(280);
        setDisp(next);
        pushFloats(events);
        await sleep(640);
      }
      setFx({ enemyPose: 'idle', actor: null, playerPose: next.phase === 'defeat' ? 'down' : 'idle' });
      return;
    }

    setDisp(next);
    pushFloats(events);
  }

  async function finish(final: BattleState) {
    const win = final.phase === 'victory';
    const winText = final.waveKind === 'boss' ? '关底告破' : final.waveKind === 'elite' ? '精英伏诛' : '破 阵';
    setFx({
      ...IDLE_FX,
      playerPose: win ? 'idle' : 'down',
      banner: { kind: win ? 'victory' : 'defeat', text: win ? winText : '败', sub: win ? '' : final.defeatReason ?? '', key: k() }
    });
    setEnded(win ? 'victory' : 'defeat');
    await new Promise((r) => window.setTimeout(r, REDUCED ? 500 : win ? 1100 / speedRef.current : 1500));
    if (!aliveRef.current) return;
    if (win) {
      onWin(truth.current);
    } else {
      setFx({ banner: null });
      setShowResult(true);
    }
  }

  useEffect(() => {
    aliveRef.current = true;
    const loop = async () => {
      try {
        if (intro) {
          setFx({ banner: { kind: 'intro', text: intro.text, sub: intro.sub, key: k() } });
          await sleep(1300);
          setFx({ banner: null });
          await sleep(150);
        }
        while (aliveRef.current) {
          const cur = truth.current.battle;
          if (cur.phase === 'victory' || cur.phase === 'defeat') break;
          await waitUnpaused();
          const res = stepBattle(cur, truth.current.rngState, truth.current.discovered);
          truth.current = {
            battle: res.nextState,
            rngState: res.nextRngState,
            discovered: Array.from(new Set([...truth.current.discovered, ...res.nextState.newlyDiscoveredCombos]))
          };
          await animateStep(cur, res.nextState, res.events);
          if (aliveRef.current) onHp?.(res.nextState.player.hp);
        }
        if (aliveRef.current) await finish(truth.current.battle);
      } catch (err) {
        if (err instanceof Unmounted) return;
        if (err instanceof Skipped) {
          const t = runToEnd(truth.current.battle, truth.current.rngState, truth.current.discovered);
          truth.current = { battle: t.battle, rngState: t.rngState, discovered: t.discovered };
          setLogs((l) => [...l, ...t.events]);
          setDisp(t.battle);
          onHp?.(t.battle.player.hp);
          skipRef.current = false;
          await finish(t.battle);
          return;
        }
        throw err;
      }
    };
    void loop();
    return () => {
      aliveRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 渲染 ----
  const b = disp;
  const meterCombo = DATA.combos.find((c) => c.type === 'meter')!;
  const meterDisplay = describeComboDisplay(meterCombo.id, truth.current.discovered);
  const meterProg = b.meterProgress[meterCombo.id] ?? {};
  const meterFull =
    meterCombo.type === 'meter' && Object.entries(meterCombo.quotas).every(([kk, req]) => (meterProg[kk] ?? 0) >= req);
  const isOver = ended !== null;
  const bossIdx = b.enemies.findIndex((e) => e.boss);
  const bossE = bossIdx >= 0 ? b.enemies[bossIdx] : null;
  const duo = !bossE && initial.waveKind === 'boss';

  const enemyPoseOf = (i: number): string => {
    if (b.enemies[i].hp <= 0) return 'dead';
    if (fx.actor === i) return fx.enemyPose;
    if (fx.hitIdx.includes(i)) return 'hit';
    return 'idle';
  };

  return (
    <div className="encounter">
      <div className={`enc-layer ${fx.cutin ? 'dimmed' : ''} ${fx.shake ? 'shake' : ''}`}>
        {(bossE || duo) && (
          <div className="boss-bar">
            {(bossE ? [bossIdx] : b.enemies.map((_, i) => i)).map((i) => {
              const e = b.enemies[i];
              return (
                <div key={i} className="boss-bar-one">
                  <div className="bb-name">
                    {ENEMY_EMOJI[e.id]} {e.name}
                    <span className="mini-tag boss">{bossE ? '关底首领' : '关底'}</span>
                    {e.phaseName && <span className="bb-phase">「{e.phaseName}」</span>}
                  </div>
                  <div className="bar hp enemy boss-hp">
                    <div className="bar-fill" style={{ width: `${Math.max(0, (e.hp / e.maxHp) * 100)}%` }} />
                    {DATA.enemies[e.id]?.phases?.some((p) => 'hpBelow' in p.when) && <div className="bb-mark" style={{ left: '50%' }} />}
                    <span className="bar-label">{e.hp}/{e.maxHp}{e.shield > 0 ? ` 🛡️${e.shield}` : ''}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className={`turn-indicator ${fx.turnSide ?? ''}`}>
          <span className={fx.turnSide === 'player' ? 'on' : ''}>我方出招</span>
          <span className="turn-no">第 {Math.max(1, b.turn)} / 20 回合</span>
          <span className={fx.turnSide === 'enemy' ? 'on enemy' : ''}>敌方行动</span>
        </div>

        {/* 主角 */}
        <div className={`fighter player pose-${fx.playerPose}`} style={{ left: PLAYER_X - 110, ['--dash' as any]: `${fx.dashTo}px` }}>
          <div className="fighter-hud">
            <div className="fighter-name">🥋 少侠</div>
            <Bar cls="hp" v={b.player.hp} max={b.player.maxHp} label={`${b.player.hp}/${b.player.maxHp}`} />
            <Bar cls="qi" v={b.player.qi} max={b.player.maxQi} label={`内力 ${b.player.qi}/${b.player.maxQi}`} />
            <div className="status-icons">
              {b.player.shield > 0 && <span className="sicon shield">🛡️{b.player.shield}</span>}
              {b.player.combo > 0 && <span className="sicon combo">🔥{b.player.combo}</span>}
              {b.player.focus && <span className="sicon focus">✨凝神</span>}
            </div>
          </div>
          <div className="fighter-body">
            {b.player.shield > 0 && <div className="shield-bubble" />}
            {fx.playerPose === 'cast' && <div className="aura jade" />}
            <div className="fighter-anim">
              <Figure robe="#e7e5e4" sash="#0f766e" facing={1} weapon="sword" hat="bun" />
            </div>
          </div>
        </div>

        {/* 敌人们 */}
        {b.enemies.map((e, i) => {
          const look = ENEMY_LOOK[e.id] ?? ENEMY_LOOK.bandit;
          const x = ex(i);
          const compact = n > 1;
          const w = compact ? 150 : 220;
          const intent = e.intents[e.intentIndex];
          const isFront = i === frontIndex(b);
          return (
            <div
              key={i}
              className={`fighter enemy pose-${enemyPoseOf(i)} ${e.boss ? 'boss' : ''} ${compact ? 'compact' : ''} ${isFront && !isOver ? 'front' : ''}`}
              style={{ left: x - w / 2, width: w, zIndex: fx.actor === i ? 4 : 2 + (n - i), ['--dash' as any]: `${fx.actor === i ? fx.dashTo : 0}px` }}
            >
              <div className="fighter-hud">
                {!e.boss && (
                  <>
                    <div className="fighter-name">
                      {e.name}
                      {e.elite && <span className="mini-tag elite">精英</span>}
                    </div>
                    <Bar cls="hp enemy" v={e.hp} max={e.maxHp} label={`${e.hp}/${e.maxHp}`} />
                  </>
                )}
                {e.hp > 0 && (
                  <div className="intent-chip">{isOver ? '—' : formatIntent(intent, e.alertBoost, e.chargeMult)}</div>
                )}
                <div className="status-icons">
                  {e.poxian > 0 && <span className="sicon poxian">💢破绽×{e.poxian}</span>}
                  {e.dianxueLayers.length > 0 && (
                    <span className="sicon dianxue">👆{e.dianxueLayers.map((t) => (t === 1 ? '●' : '◐')).join('')}</span>
                  )}
                  {e.dianxueAppliedCount >= 2 && e.hp > 0 && <span className="sicon closed">🚫穴闭</span>}
                  {e.shield > 0 && <span className="sicon shield">🛡️{e.shield}</span>}
                  {e.chargeMult > 0 && <span className="sicon charge">🔥×{e.chargeMult}</span>}
                </div>
              </div>
              <div className="fighter-body">
                {e.shield > 0 && e.hp > 0 && <div className="shield-bubble enemy" />}
                {e.hp > 0 && ((fx.actor === i && (fx.enemyPose === 'charge' || fx.enemyPose === 'roar')) || e.chargeMult > 0 || e.phase > 0) && (
                  <div className={`aura red ${e.phase > 0 ? 'rage' : ''}`} />
                )}
                {fx.actor === i && fx.enemyPose === 'stunned' && <div className="stun-stars">✦ ✧ ✦</div>}
                <div className="fighter-anim">
                  <Figure robe={look.robe} sash={look.sash} facing={-1} weapon={look.weapon} hat={look.hat} scale={look.scale ?? 1} />
                </div>
              </div>
            </div>
          );
        })}

        {fx.strikes.map((s) => (
          <div
            key={s.key}
            className={`strike-fx style-${s.style} ${s.heavy ? 'heavy' : ''}`}
            style={{ left: (s.at === 'player' ? PLAYER_X : ex(s.at)) - 110, top: 230 }}
          >
            <StrikeShape style={s.style} />
          </div>
        ))}
        {fx.actor !== null && fx.enemyPose === 'drain' && (
          <div className="drain-beam" style={{ left: PLAYER_X + 10, width: ex(fx.actor) - PLAYER_X - 60 }} />
        )}
        {fx.execute !== null && <div className="execute-slash" style={{ left: ex(fx.execute) - 120 }} />}

        <div className="float-layer" style={{ left: PLAYER_X - 110 }}>
          {floats.filter((f) => f.target === 'player').map((f) => (
            <div key={f.id} className={`float-pop ${f.kind}`} style={{ marginLeft: f.x }}>{f.text}</div>
          ))}
        </div>
        {b.enemies.map((_, i) => (
          <div key={i} className="float-layer" style={{ left: ex(i) - 110 }}>
            {floats.filter((f) => f.target === i).map((f) => (
              <div key={f.id} className={`float-pop ${f.kind}`} style={{ marginLeft: f.x }}>{f.text}</div>
            ))}
          </div>
        ))}

        {fx.bigWord && (
          <div key={fx.bigWord.key} className={`big-word ${fx.bigWord.kind}`} style={fx.bigWord.x !== undefined ? { left: fx.bigWord.x } : undefined}>
            {fx.bigWord.text}
          </div>
        )}

        {fx.banner && (
          <div key={fx.banner.key} className={`stage-banner ${fx.banner.kind}`}>
            <div className="banner-ink" />
            <div className="banner-text">{fx.banner.text}</div>
            {fx.banner.sub && <div className="banner-sub">{fx.banner.sub}</div>}
          </div>
        )}

        {fx.cutin && (
          <div key={fx.cutin.key} className="cutin">
            <div className="cutin-band" />
            <div className="cutin-label">绝 学</div>
            <div className="cutin-name">{fx.cutin.name}</div>
          </div>
        )}

        <div className={`log-drawer ${logOpen ? 'open' : ''}`}>
          <button className="log-toggle" onClick={() => setLogOpen((o) => !o)}>
            {logOpen ? '战报 ▸' : '◂ 战报'}
          </button>
          <div className="log-box" ref={logRef}>
            {logs.length === 0 ? (
              <div className="log-line muted">遭遇敌人，准备出招……</div>
            ) : (
              logs.map((ev, i) => (
                <div key={i} className={`log-line ${ev.type}`}>{ev.text}</div>
              ))
            )}
          </div>
        </div>

        {showResult && ended === 'defeat' && (
          <div className="result-panel defeat">
            <div className="result-title">败</div>
            <div className="result-sub">{b.defeatReason}</div>
            {isBossFight && <div className="result-sub">关底首领难缠——回到编排页，试试让秘籍首尾相接成绝学。</div>}
            <button className="danger big" onClick={() => onDefeat(truth.current)}>返回标题</button>
          </div>
        )}
      </div>

      <div className="battle-bottom">
        <RoutineBar slots={b.slots} activeSlot={fx.activeSlot} fizzleSlot={fx.fizzleSlot} />
        <div className="battle-side">
          {meterCombo.type === 'meter' && (
            <div className={`meter ${meterFull ? 'full' : ''}`}>
              <span className="meter-name">⚡{meterDisplay.name}</span>
              {Object.entries(meterCombo.quotas).map(([id, req]) => (
                <span key={id} className="meter-pip">{MANUAL_MAP[id].name} {meterProg[id] ?? 0}/{req}</span>
              ))}
              <span className="meter-pip">{meterFull ? `满！打出${MANUAL_MAP[meterCombo.release].name}释放` : '跨波次保留'}</span>
            </div>
          )}
          <div className="controls">
            {([1, 2] as const).map((s) => (
              <button key={s} className={speed === s ? 'active-pill' : ''} onClick={() => onSpeed(s)}>{s}x</button>
            ))}
            <button
              disabled={isOver}
              onClick={() => {
                pausedRef.current = !pausedRef.current;
                setPausedState(pausedRef.current);
              }}
            >
              {paused ? '▶ 继续' : '❚❚ 暂停'}
            </button>
            <button disabled={isOver || !paused} onClick={() => (stepReq.current = true)}>下一步</button>
            <button
              disabled={isOver}
              onClick={() => {
                skipRef.current = true;
                pausedRef.current = false;
                setPausedState(false);
              }}
            >
              跳过战斗 ⏭
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 底部套路条（副本内锁定，只读） */
export function RoutineBar({
  slots,
  activeSlot,
  fizzleSlot
}: {
  slots: BattleState['slots'];
  activeSlot: number | null;
  fizzleSlot: number | null;
}) {
  return (
    <div className="routine-bar">
      <div className="routine-lock" title="套路在进副本前编排，副本内全程锁定">🔒<span>套路<br />锁定</span></div>
      {slots.map((inst, idx) => {
        const def = inst ? MANUAL_MAP[inst.id] : null;
        return (
          <div
            key={idx}
            className={`routine-slot ${!inst ? 'empty' : ''} ${activeSlot === idx ? 'active' : ''} ${fizzleSlot === idx ? 'fizzle' : ''} ${def ? `phase-${def.phase}` : ''}`}
          >
            <div className="rs-idx">{idx + 1}</div>
            {inst && def ? (
              <>
                <div className="rs-name">{STYLE_EMOJI[def.style]} {def.name}</div>
                <div className="rs-meta">{DATA.labels.phase[def.phase]} · 费{def.cost} · Lv{inst.level}</div>
              </>
            ) : (
              <div className="rs-meta">空槽</div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Bar({ cls, v, max, label }: { cls: string; v: number; max: number; label: string }) {
  return (
    <div className={`bar ${cls}`}>
      <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(100, (v / max) * 100))}%` }} />
      <span className="bar-label">{label}</span>
    </div>
  );
}

function StrikeShape({ style }: { style: Style }) {
  switch (style) {
    case 'sword':
      return (
        <svg viewBox="0 0 200 200" className="fx-svg">
          <path className="slash" d="M30 170 Q90 20 180 30" />
          <path className="slash thin" d="M20 140 Q100 60 190 70" />
        </svg>
      );
    case 'palm':
      return (
        <div className="shock">
          <span />
          <span />
          <span />
        </div>
      );
    case 'fist':
      return (
        <svg viewBox="0 0 200 200" className="fx-svg">
          <polygon className="burst" points="100,20 118,78 180,70 130,110 160,170 100,132 40,170 70,110 20,70 82,78" />
        </svg>
      );
    case 'finger':
      return (
        <div className="finger">
          <div className="finger-beam" />
          <div className="finger-dot" />
        </div>
      );
    case 'leg':
      return (
        <svg viewBox="0 0 200 200" className="fx-svg">
          <path className="sweep a" d="M30 150 A80 60 0 0 1 180 120" />
          <path className="sweep b" d="M20 110 A80 60 0 0 1 170 80" />
        </svg>
      );
    case 'inner':
    default:
      return <div className="inner-glow" />;
  }
}

