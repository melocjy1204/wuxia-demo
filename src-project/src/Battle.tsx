import React, { useEffect, useRef, useState } from 'react';
import { COMBO_MAP, DATA, ENEMY_EMOJI, MANUAL_MAP, STYLE_EMOJI } from './data';
import { describeComboDisplay, formatIntent, stepBattle } from './engine';
import { ENEMY_LOOK, Figure } from './Figures';
import type { BattleEvent, BattleState, IntentDef, Style } from './types';

/**
 * 战斗表演层：完全由引擎 stepBattle 的事件驱动，不改任何规则/数值。
 * 每一步先算出 events，再按事件类型排演动画，最后提交引擎状态。
 */

type PlayerPose = 'idle' | 'dash' | 'strike' | 'return' | 'cast' | 'stumble' | 'hit' | 'down';
type EnemyPose = 'idle' | 'hit' | 'windup' | 'dash' | 'strike' | 'return' | 'guard' | 'charge' | 'drain' | 'stunned' | 'dead';

interface Fx {
  playerPose: PlayerPose;
  enemyPose: EnemyPose;
  activeSlot: number | null;
  fizzleSlot: number | null;
  strike: { style: Style; heavy: boolean; key: number; onPlayer?: boolean } | null;
  turnSide: 'player' | 'enemy' | null;
  banner: { kind: 'intro' | 'round' | 'victory' | 'defeat'; text: string; sub?: string; key: number } | null;
  cutin: { name: string; key: number } | null;
  bigWord: { text: string; kind: 'fizzle' | 'execute' | 'skip'; key: number } | null;
  execute: boolean;
  shake: boolean;
  enemyAttackKind: IntentDef['type'] | null;
}

const IDLE_FX: Fx = {
  playerPose: 'idle',
  enemyPose: 'idle',
  activeSlot: null,
  fizzleSlot: null,
  strike: null,
  turnSide: null,
  banner: null,
  cutin: null,
  bigWord: null,
  execute: false,
  shake: false,
  enemyAttackKind: null
};

interface FloatItem {
  id: number;
  text: string;
  kind: NonNullable<BattleEvent['floatKind']>;
  target: 'player' | 'enemy';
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

export function BattleScreen({
  initial,
  rngState,
  discovered,
  hud,
  onWin,
  onDefeat,
  onShake
}: {
  initial: BattleState;
  rngState: number;
  discovered: string[];
  hud: React.ReactNode;
  onWin: (r: BattleEndResult) => void;
  onDefeat: (r: BattleEndResult) => void;
  onShake: (on: boolean) => void;
}) {
  const truth = useRef<BattleEndResult>({ battle: initial, rngState, discovered: [...discovered] });
  const [disp, setDisp] = useState<BattleState>(initial);
  const [fx, setFxState] = useState<Fx>(IDLE_FX);
  const fxRef = useRef<Fx>(IDLE_FX);
  const [logs, setLogs] = useState<BattleEvent[]>([]);
  const [floats, setFloats] = useState<FloatItem[]>([]);
  const [speed, setSpeedState] = useState<1 | 2>(1);
  const [paused, setPausedState] = useState(false);
  const [logOpen, setLogOpen] = useState(true);
  const [ended, setEnded] = useState<null | 'victory' | 'defeat'>(null);
  const [showResult, setShowResult] = useState(false);
  const speedRef = useRef<1 | 2>(1);
  const pausedRef = useRef(false);
  const stepReq = useRef(false);
  const skipRef = useRef(false);
  const aliveRef = useRef(true);
  const keyRef = useRef(1);
  const logRef = useRef<HTMLDivElement | null>(null);

  const setFx = (patch: Partial<Fx>) => {
    fxRef.current = { ...fxRef.current, ...patch };
    setFxState(fxRef.current);
  };
  const k = () => keyRef.current++;

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [logs, logOpen]);

  // ---- 计时工具 ----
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

  function pushFloats(events: BattleEvent[], stagger = 0) {
    const items: FloatItem[] = [];
    let i = 0;
    for (const ev of events) {
      if (!ev.floatText || !ev.floatTarget || ev.floatTarget === 'banner') continue;
      items.push({
        id: k(),
        text: ev.floatText,
        kind: ev.floatKind ?? 'dmg',
        target: ev.floatTarget,
        x: (i % 3) * 34 - 34 + (stagger ? i * 6 : 0)
      });
      i++;
    }
    if (items.length) setFloats((prev) => [...prev.slice(-8), ...items]);
  }

  async function pushFloatsStaggered(events: BattleEvent[], gap: number) {
    const hits = events.filter((e) => e.floatText && e.floatTarget && e.floatTarget !== 'banner');
    for (let i = 0; i < hits.length; i++) {
      pushFloats([hits[i]]);
      if (hits[i].floatTarget === 'enemy' && (hits[i].type === 'damage' || hits[i].type === 'true_damage')) {
        setFx({ enemyPose: 'hit' });
      }
      if (i < hits.length - 1) await sleep(gap);
    }
  }

  // 解析表演中途应显示的敌人血量（绝学伤害稍后结算）
  function hpLossOf(events: BattleEvent[]) {
    let s = 0;
    for (const e of events) {
      if ((e.type === 'damage' || e.type === 'true_damage') && e.floatText) {
        const m = e.floatText.match(/-(\d+)/);
        if (m) s += Number(m[1]);
      }
    }
    return s;
  }

  async function shake(ms: number) {
    if (REDUCED) return;
    setFx({ shake: true });
    onShake(true);
    await sleep(ms);
    setFx({ shake: false });
    onShake(false);
  }

  // ---- 单步表演 ----
  async function animateStep(prev: BattleState, next: BattleState, events: BattleEvent[], intent: IntentDef) {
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
      await sleep(950);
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
      const comboStarts = events.map((e, i) => (e.type === 'combo_trigger' ? i : -1)).filter((i) => i >= 0);
      const victoryIdx = events.findIndex((e) => e.type === 'victory');
      const manualEnd = comboStarts.length ? comboStarts[0] : victoryIdx !== -1 ? victoryIdx : events.length;
      const manualEvents = events.slice(0, manualEnd);
      const comboGroups = comboStarts.map((s, gi) => {
        const end = gi + 1 < comboStarts.length ? comboStarts[gi + 1] : victoryIdx !== -1 ? victoryIdx : events.length;
        return events.slice(s, end);
      });
      const comboLoss = comboGroups.reduce((s, g) => s + hpLossOf(g), 0);
      const midState: BattleState = {
        ...next,
        enemy: { ...next.enemy, hp: Math.min(prev.enemy.hp, next.enemy.hp + comboLoss) }
      };
      const hasExecute = manualEvents.some((e) => e.type === 'execute');
      const dealsDamage = manualEvents.some((e) => e.type === 'damage' || e.type === 'true_damage');
      const style: Style = manual?.style ?? 'fist';
      const heavy = !!manual?.heavy;

      // 1. 高亮套路槽
      setFx({ turnSide: 'player', activeSlot: slot, playerPose: 'idle', enemyPose: 'idle' });
      setDisp({ ...prev, activeSlotIndex: slot });
      await sleep(240);

      if (dealsDamage) {
        // 2. 冲向敌人
        setFx({ playerPose: 'dash' });
        await sleep(260);
        // 3. 出招特效
        setFx({ playerPose: 'strike', strike: { style, heavy, key: k() } });
        await sleep(140);
        // 4. 命中：受击闪白 + 击退 + 飘字
        setDisp(midState);
        if (heavy) void shake(260).catch(() => {});
        const dmgEvents = manualEvents.filter((e) => e.type !== 'execute');
        await pushFloatsStaggered(dmgEvents, 140);
        await sleep(heavy ? 420 : 320);
        if (hasExecute) {
          setFx({ execute: true, bigWord: { text: '处决', kind: 'execute', key: k() } });
          pushFloats(manualEvents.filter((e) => e.type === 'execute'));
          await shake(300);
          setFx({ enemyPose: 'dead' });
          await sleep(700);
        }
        // 5. 收势回位
        setFx({ playerPose: 'return', strike: null, enemyPose: hasExecute ? 'dead' : 'idle' });
        await sleep(260);
        setFx({ playerPose: 'idle' });
      } else {
        // 心法 / 非伤害招：原地运功
        setFx({ playerPose: 'cast', strike: { style: 'inner', heavy: false, key: k(), onPlayer: true } });
        await sleep(200);
        setDisp(midState);
        await pushFloatsStaggered(manualEvents, 160);
        await sleep(520);
        setFx({ playerPose: 'idle', strike: null });
      }

      // 6. 绝学：压暗 + 大字切入 + 震屏
      for (const g of comboGroups) {
        const m = g[0].text.match(/【(.+?)】/);
        const name = m ? m[1] : '绝学';
        setFx({ cutin: { name, key: k() } });
        await sleep(450);
        void shake(420).catch(() => {});
        await sleep(850);
        setFx({ cutin: null, strike: { style: 'palm', heavy: true, key: k() } });
        await pushFloatsStaggered(g.slice(1), 90);
        await sleep(380);
        setFx({ strike: null, enemyPose: 'idle' });
      }
      setDisp(next);
      if (victoryIdx !== -1) setFx({ enemyPose: 'dead' });
      return;
    }

    // 敌方回合
    if (first.type === 'enemy_skip') {
      setFx({ turnSide: 'enemy', activeSlot: null, enemyPose: 'stunned', bigWord: { text: '穴道受制', kind: 'skip', key: k() } });
      setDisp(next);
      pushFloats(events);
      await sleep(950);
      setFx({ enemyPose: 'idle', bigWord: null });
      return;
    }

    if (first.type === 'enemy_action') {
      setFx({ turnSide: 'enemy', activeSlot: null, enemyAttackKind: intent.type });
      setDisp({ ...prev, activeSlotIndex: null });
      await sleep(200);
      if (intent.type === 'attack') {
        const charged = prev.enemy.chargeMult > 0;
        setFx({ enemyPose: 'windup' });
        await sleep(charged ? 520 : 380);
        setFx({ enemyPose: 'dash' });
        await sleep(240);
        setFx({ enemyPose: 'strike', playerPose: 'hit' });
        setDisp(next);
        pushFloats(events);
        if (charged) void shake(320).catch(() => {});
        await sleep(420);
        setFx({ enemyPose: 'return' });
        await sleep(260);
      } else if (intent.type === 'defend') {
        setFx({ enemyPose: 'guard' });
        await sleep(260);
        setDisp(next);
        pushFloats(events);
        await sleep(620);
      } else if (intent.type === 'charge') {
        setFx({ enemyPose: 'charge' });
        await sleep(300);
        setDisp(next);
        pushFloats(events);
        await sleep(700);
      } else {
        setFx({ enemyPose: 'drain' });
        await sleep(300);
        setDisp(next);
        pushFloats(events);
        await sleep(700);
      }
      setFx({ enemyPose: 'idle', playerPose: next.phase === 'defeat' ? 'down' : 'idle', enemyAttackKind: null });
      return;
    }

    setDisp(next);
    pushFloats(events);
  }

  async function finish(final: BattleState) {
    const win = final.phase === 'victory';
    setFx({
      ...IDLE_FX,
      playerPose: win ? 'idle' : 'down',
      enemyPose: win ? 'dead' : 'idle',
      banner: { kind: win ? 'victory' : 'defeat', text: win ? '胜' : '败', sub: win ? `${final.enemy.name} 伏诛` : final.defeatReason ?? '', key: k() }
    });
    setEnded(win ? 'victory' : 'defeat');
    await new Promise((r) => window.setTimeout(r, REDUCED ? 600 : 1500));
    if (!aliveRef.current) return;
    setFx({ banner: null });
    setShowResult(true);
  }

  // ---- 主循环 ----
  useEffect(() => {
    aliveRef.current = true;
    const loop = async () => {
      try {
        // 开场：敌人名 + 交手
        setFx({ banner: { kind: 'intro', text: initial.enemy.name, sub: '交 手', key: k() } });
        await sleep(1500);
        setFx({ banner: null });
        await sleep(200);
        while (aliveRef.current) {
          const cur = truth.current.battle;
          if (cur.phase === 'victory' || cur.phase === 'defeat') break;
          await waitUnpaused();
          const intent = cur.enemy.intents[cur.enemy.intentIndex];
          const res = stepBattle(cur, truth.current.rngState, truth.current.discovered);
          truth.current = {
            battle: res.nextState,
            rngState: res.nextRngState,
            discovered: Array.from(new Set([...truth.current.discovered, ...res.nextState.newlyDiscoveredCombos]))
          };
          await animateStep(cur, res.nextState, res.events, intent);
        }
        if (aliveRef.current) await finish(truth.current.battle);
      } catch (err) {
        if (err instanceof Unmounted) return;
        if (err instanceof Skipped) {
          // 跳过：瞬间结算剩余步
          const all: BattleEvent[] = [];
          let guard = 0;
          let t = truth.current;
          while (t.battle.phase !== 'victory' && t.battle.phase !== 'defeat' && guard < 500) {
            guard++;
            const res = stepBattle(t.battle, t.rngState, t.discovered);
            t = {
              battle: res.nextState,
              rngState: res.nextRngState,
              discovered: Array.from(new Set([...t.discovered, ...res.nextState.newlyDiscoveredCombos]))
            };
            all.push(...res.events);
          }
          truth.current = t;
          // 若中断在单步表演中途，补上该步日志之外的部分已在 animateStep 开头写入
          setLogs((l) => [...l, ...all]);
          setDisp(t.battle);
          onShake(false);
          await finish(t.battle);
          return;
        }
        throw err;
      }
    };
    void loop();
    return () => {
      aliveRef.current = false;
      onShake(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 渲染 ----
  const b = disp;
  const nextIntent = b.enemy.intents[b.enemy.intentIndex];
  const meterCombo = DATA.combos.find((c) => c.type === 'meter')!;
  const meterDisplay = describeComboDisplay(meterCombo.id, truth.current.discovered);
  const meterProg = b.meterProgress[meterCombo.id] ?? {};
  const meterFull =
    meterCombo.type === 'meter' && Object.entries(meterCombo.quotas).every(([kk, req]) => (meterProg[kk] ?? 0) >= req);
  const look = ENEMY_LOOK[b.enemy.id] ?? ENEMY_LOOK.bandit;
  const isOver = ended !== null;
  const strike = fx.strike;

  return (
    <div className="screen battle-screen">
      {hud}
      <div className={`arena ${fx.cutin ? 'dimmed' : ''} ${fx.shake ? 'shake' : ''}`}>
        <div className="arena-bg">
          <svg className="mountains" viewBox="0 0 1280 300" preserveAspectRatio="none">
            <path d="M0 220 L120 140 L210 190 L330 90 L450 180 L560 120 L700 200 L820 100 L960 190 L1080 130 L1180 180 L1280 120 L1280 300 L0 300 Z" fill="#2a241f" />
            <path d="M0 260 L160 200 L300 240 L470 180 L640 250 L800 190 L980 250 L1130 200 L1280 240 L1280 300 L0 300 Z" fill="#1e1a16" />
          </svg>
          <div className="ground" />
        </div>

        {/* 回合方指示 */}
        <div className={`turn-indicator ${fx.turnSide ?? ''}`}>
          <span className={fx.turnSide === 'player' ? 'on' : ''}>我方出招</span>
          <span className="turn-no">第 {Math.max(1, b.turn)} / 20 回合</span>
          <span className={fx.turnSide === 'enemy' ? 'on enemy' : ''}>敌方行动</span>
        </div>

        {/* 主角 */}
        <div className={`fighter player pose-${fx.playerPose}`}>
          <div className="fighter-hud">
            <div className="fighter-name">🥋 少侠</div>
            <Bar cls="hp" v={b.player.hp} max={b.player.maxHp} label={`${b.player.hp}/${b.player.maxHp}`} />
            <Bar cls="qi" v={b.player.qi} max={b.player.maxQi} label={`内力 ${b.player.qi}/${b.player.maxQi}`} />
            <div className="status-icons">
              {b.player.shield > 0 && <span className="sicon shield" title="护体">🛡️{b.player.shield}</span>}
              {b.player.combo > 0 && <span className="sicon combo" title="连击">🔥{b.player.combo}</span>}
              {b.player.focus && <span className="sicon focus" title="凝神">✨凝神</span>}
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

        {/* 敌人 */}
        <div className={`fighter enemy pose-${fx.enemyPose} ${b.enemy.boss ? 'boss' : ''}`}>
          <div className="fighter-hud">
            <div className="fighter-name">
              {ENEMY_EMOJI[b.enemy.id]} {b.enemy.name}
              {b.enemy.boss && <span className="mini-tag boss">首领</span>}
              {b.enemy.elite && <span className="mini-tag elite">精英</span>}
            </div>
            <Bar cls="hp enemy" v={b.enemy.hp} max={b.enemy.maxHp} label={`${b.enemy.hp}/${b.enemy.maxHp}`} />
            <div className="intent-chip">
              意图：{isOver ? '—' : formatIntent(nextIntent, b.enemy.alertBoost, b.enemy.chargeMult)}
            </div>
            <div className="status-icons">
              {b.enemy.poxian > 0 && (
                <span className="sicon poxian" title="破绽">💢破绽×{b.enemy.poxian}</span>
              )}
              {b.enemy.dianxueLayers.length > 0 && (
                <span className="sicon dianxue" title="点穴">
                  👆点穴{b.enemy.dianxueLayers.map((t) => (t === 1 ? '●' : '◐')).join('')}
                </span>
              )}
              {b.enemy.dianxueAppliedCount >= 2 && <span className="sicon closed">🚫穴闭</span>}
              {b.enemy.shield > 0 && <span className="sicon shield">🛡️{b.enemy.shield}</span>}
              {b.enemy.chargeMult > 0 && <span className="sicon charge">🔥蓄力×{b.enemy.chargeMult}</span>}
            </div>
          </div>
          <div className="fighter-body">
            {b.enemy.shield > 0 && <div className="shield-bubble enemy" />}
            {(fx.enemyPose === 'charge' || b.enemy.chargeMult > 0) && <div className="aura red" />}
            {fx.enemyPose === 'stunned' && <div className="stun-stars">✦ ✧ ✦</div>}
            <div className="fighter-anim">
              <Figure robe={look.robe} sash={look.sash} facing={-1} weapon={look.weapon} hat={look.hat} scale={look.scale ?? 1} />
            </div>
          </div>
        </div>

        {/* 出招特效（定位于敌人或主角处） */}
        {strike && (
          <div
            key={strike.key}
            className={`strike-fx style-${strike.style} ${strike.heavy ? 'heavy' : ''} ${strike.onPlayer ? 'on-player' : 'on-enemy'}`}
          >
            <StrikeShape style={strike.style} />
          </div>
        )}
        {fx.enemyPose === 'drain' && <div className="drain-beam" />}
        {fx.execute && <div className="execute-slash" />}

        {/* 飘字 */}
        <div className="float-layer player-floats">
          {floats.filter((f) => f.target === 'player').map((f) => (
            <div key={f.id} className={`float-pop ${f.kind}`} style={{ marginLeft: f.x }}>{f.text}</div>
          ))}
        </div>
        <div className="float-layer enemy-floats">
          {floats.filter((f) => f.target === 'enemy').map((f) => (
            <div key={f.id} className={`float-pop ${f.kind}`} style={{ marginLeft: f.x }}>{f.text}</div>
          ))}
        </div>

        {fx.bigWord && (
          <div key={fx.bigWord.key} className={`big-word ${fx.bigWord.kind}`}>{fx.bigWord.text}</div>
        )}

        {/* 横幅 */}
        {fx.banner && (
          <div key={fx.banner.key} className={`stage-banner ${fx.banner.kind}`}>
            <div className="banner-ink" />
            <div className="banner-text">{fx.banner.text}</div>
            {fx.banner.sub && <div className="banner-sub">{fx.banner.sub}</div>}
          </div>
        )}

        {/* 绝学切入 */}
        {fx.cutin && (
          <div key={fx.cutin.key} className="cutin">
            <div className="cutin-band" />
            <div className="cutin-label">绝 学</div>
            <div className="cutin-name">{fx.cutin.name}</div>
          </div>
        )}

        {/* 战报侧栏 */}
        <div className={`log-drawer ${logOpen ? 'open' : ''}`}>
          <button className="log-toggle" onClick={() => setLogOpen((o) => !o)}>
            {logOpen ? '战报 ▸' : '◂ 战报'}
          </button>
          <div className="log-box" ref={logRef}>
            {logs.length === 0 ? (
              <div className="log-line muted">战斗开始，准备出招……</div>
            ) : (
              logs.map((ev, i) => (
                <div key={i} className={`log-line ${ev.type}`}>{ev.text}</div>
              ))
            )}
          </div>
        </div>

        {/* 结算面板 */}
        {showResult && ended && (
          <div className={`result-panel ${ended}`}>
            {ended === 'victory' ? (
              <>
                <div className="result-title">胜</div>
                <div className="result-sub">击败 {b.enemy.name}，剩余气血 {b.player.hp}/{b.player.maxHp}</div>
                {b.newlyDiscoveredCombos.length > 0 && (
                  <div className="result-combos">
                    新悟绝学：{b.newlyDiscoveredCombos.map((c) => `【${COMBO_MAP[c].name}】`).join('')}
                  </div>
                )}
                <button className="primary big" onClick={() => onWin(truth.current)}>
                  继续领赏 →
                </button>
              </>
            ) : (
              <>
                <div className="result-title">败</div>
                <div className="result-sub">{b.defeatReason}</div>
                <button className="danger big" onClick={() => onDefeat(truth.current)}>
                  返回标题
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* 底部：套路条 + 播控 */}
      <div className="battle-bottom">
        <div className="routine-bar">
          {b.slots.map((inst, idx) => {
            const def = inst ? MANUAL_MAP[inst.id] : null;
            const active = fx.activeSlot === idx;
            const fizz = fx.fizzleSlot === idx;
            return (
              <div
                key={idx}
                className={`routine-slot ${!inst ? 'empty' : ''} ${active ? 'active' : ''} ${fizz ? 'fizzle' : ''} ${def ? `phase-${def.phase}` : ''}`}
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
        <div className="battle-side">
          {meterCombo.type === 'meter' && (
            <div className={`meter ${meterFull ? 'full' : ''}`}>
              <span className="meter-name">⚡{meterDisplay.name}</span>
              {Object.entries(meterCombo.quotas).map(([id, req]) => (
                <span key={id} className="meter-pip">{MANUAL_MAP[id].name} {meterProg[id] ?? 0}/{req}</span>
              ))}
              <span className="meter-pip">{meterFull ? `满！打出${MANUAL_MAP[meterCombo.release].name}释放` : `释放：${MANUAL_MAP[meterCombo.release].name}`}</span>
            </div>
          )}
          <div className="controls">
            {([1, 2] as const).map((s) => (
              <button
                key={s}
                className={speed === s ? 'active-pill' : ''}
                onClick={() => {
                  speedRef.current = s;
                  setSpeedState(s);
                }}
              >
                {s}x
              </button>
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
            <button disabled={isOver || !paused} onClick={() => (stepReq.current = true)}>
              下一步
            </button>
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

function Bar({ cls, v, max, label }: { cls: string; v: number; max: number; label: string }) {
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
