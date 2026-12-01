import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { DATA } from './data';
import { collectPickup, createWaveBattle, getStageDef, resolveWaveVictory, stageWaves, WAVE_QI_REGEN, type WaveOutcome } from './engine';
import { Encounter, PLAYER_X, RoutineBar, enemyX, Bar, type BattleEndResult } from './Battle';
import { ENEMY_LOOK, Figure } from './Figures';
import type { BattleState, ManualInstance, RunState, StageDef, StageEventDef } from './types';

/**
 * 副本：横版卷轴。主角自动向右推进，遇到敌群镜头停住、就地开打，打完继续走；关底首领有登场演出。
 * 套路在进副本前编排，副本内全程锁定。
 * 世界坐标：x 为人物中心；地面线在本区域 y=400。镜头 cam = heroX - PLAYER_X。
 */

const AREA_H = 538;
const GROUND_Y = 400;
const STOP_GAP = 500; // 主角停在 wave.x - STOP_GAP
const WALK_SPEED = 360; // px/s（1x）

const REDUCED =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

type WaveEv = Extract<StageEventDef, { type: 'wave' }>;
type Mode = 'intro' | 'walk' | 'arrive' | 'bossIntro' | 'fight' | 'clear';

const stopX = (w: WaveEv) => w.x - STOP_GAP;
const gateX = (w: WaveEv) => w.x - 760;
function groupWorldX(w: WaveEv, i: number) {
  const boss = w.enemies.some((id) => DATA.enemies[id]?.boss);
  return stopX(w) + enemyX(i, w.enemies.length, boss) - PLAYER_X;
}

// ---------- 背景：程序生成的水墨山 ----------
/** 超宽 SVG 切成 1024px 的瓦片渲染（单个 4000px+ 的 SVG 在部分 GPU 上会超出纹理上限、整块变黑） */
function Tiled({ width, children }: { width: number; children: React.ReactNode }) {
  const T = 1024;
  const n = Math.ceil(width / T);
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <svg key={i} className="pl-svg tile" width={T} height={AREA_H} viewBox={`${i * T} 0 ${T} ${AREA_H}`} style={{ left: i * T }}>
          {children}
        </svg>
      ))}
    </>
  );
}
function prng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function ridgePath(width: number, baseY: number, amp: number, step: number, seed: number, bottom: number) {
  const r = prng(seed);
  let d = `M0 ${bottom} L0 ${baseY}`;
  let y = baseY;
  for (let x = step; x <= width + step; x += step) {
    const peak = r() < 0.35;
    const ny = baseY - (peak ? amp * (0.6 + r() * 0.4) : amp * r() * 0.45);
    const mx = x - step / 2;
    d += ` Q ${mx} ${Math.min(y, ny) - (peak ? amp * 0.15 : 0)} ${x} ${ny}`;
    y = ny;
  }
  return d + ` L${width + step} ${bottom} Z`;
}

const THEMES: Record<string, { sky: string; sun: string; far: string; mid: string; near: string; ground: string; tint: string }> = {
  dukou: { sky: 'linear-gradient(180deg,#4a3527 0%,#2a211b 45%,#16120f 100%)', sun: '#b45309', far: '#5a4a3e', mid: '#352c25', near: '#1d1814', ground: '#2a221b', tint: 'rgba(251,191,36,.05)' },
  luwei: { sky: 'linear-gradient(180deg,#2f3a33 0%,#1d2420 50%,#121513 100%)', sun: '#d6d3d1', far: '#46524a', mid: '#2c3530', near: '#171d19', ground: '#232621', tint: 'rgba(167,243,208,.04)' },
  jindao: { sky: 'linear-gradient(180deg,#4c1d1d 0%,#2a1414 45%,#140c0b 100%)', sun: '#dc2626', far: '#5b3a35', mid: '#3a2420', near: '#1f1311', ground: '#2b1d18', tint: 'rgba(248,113,113,.05)' }
};

function buildBackdrop(stage: StageDef) {
  const th = THEMES[stage.id] ?? THEMES.dukou;
  const seed = stage.id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 11);
  const L = stage.length;
  const farW = Math.ceil(L * 0.12 + 1400);
  const midW = Math.ceil(L * 0.35 + 1400);
  const nearW = Math.ceil(L * 0.7 + 1400);
  return {
    far: (
      <Tiled width={farW}>
        <path d={ridgePath(farW, 250, 120, 160, seed, AREA_H)} fill={th.far} opacity="0.55" />
        <path d={ridgePath(farW, 290, 80, 120, seed + 7, AREA_H)} fill={th.far} opacity="0.8" />
      </Tiled>
    ),
    mid: (
      <Tiled width={midW}>
        <path d={ridgePath(midW, 330, 90, 140, seed + 3, AREA_H)} fill={th.mid} />
        {stage.id === 'dukou' && <rect x="0" y="352" width={midW} height="26" fill="#2b3a3d" opacity="0.65" />}
        {stage.id === 'dukou' && <path d={`M0 362 ${Array.from({ length: Math.ceil(midW / 80) }, (_, i) => `Q ${i * 80 + 40} 356 ${i * 80 + 80} 362`).join(' ')}`} stroke="#5b7b80" strokeWidth="1.5" fill="none" opacity="0.6" />}
      </Tiled>
    ),
    near: <NearProps id={stage.id} width={nearW} color={th.near} seed={seed + 5} />
  };
}

function NearProps({ id, width, color, seed }: { id: string; width: number; color: string; seed: number }) {
  const r = prng(seed);
  const items: React.ReactNode[] = [];
  if (id === 'luwei') {
    for (let x = 0; x < width; x += 9 + r() * 14) {
      const h = 60 + r() * 90;
      const lean = (r() - 0.3) * 18;
      items.push(<path key={x} d={`M${x} 405 Q ${x + lean / 2} ${405 - h / 2} ${x + lean} ${405 - h}`} stroke={color} strokeWidth={2 + r() * 2} fill="none" />);
      if (r() < 0.25) items.push(<ellipse key={`h${x}`} cx={x + lean} cy={405 - h} rx="4" ry="12" fill="#3f3a33" transform={`rotate(${lean} ${x + lean} ${405 - h})`} />);
    }
  } else if (id === 'jindao') {
    for (let x = 0; x < width; x += 26) {
      const h = 70 + r() * 30;
      items.push(<path key={x} d={`M${x} 405 L${x} ${405 - h} L${x + 9} ${395 - h} L${x + 18} ${405 - h} L${x + 18} 405 Z`} fill={color} />);
    }
    for (let x = 200; x < width; x += 520 + r() * 300) {
      items.push(
        <g key={`f${x}`}>
          <line x1={x} y1="405" x2={x} y2="250" stroke="#140c0b" strokeWidth="4" />
          <path d={`M${x} 255 L${x + 54} 265 L${x + 46} 285 L${x + 54} 305 L${x} 300 Z`} fill="#7f1d1d" />
          <text x={x + 10} y="290" fontSize="18" fill="#fbbf24" fontFamily="serif">金</text>
        </g>
      );
    }
  } else {
    for (let x = 80; x < width; x += 260 + r() * 340) {
      const h = 120 + r() * 70;
      items.push(
        <g key={x} opacity="0.95">
          <path d={`M${x} 405 Q ${x - 6} ${405 - h / 2} ${x + 4} ${405 - h}`} stroke={color} strokeWidth="9" fill="none" />
          {Array.from({ length: 9 }, (_, i) => {
            const sx = x + 4 + (i - 4) * 9;
            const sy = 405 - h + 4 + Math.abs(i - 4) * 4;
            return <path key={i} d={`M${sx} ${sy} Q ${sx + (i - 4) * 6} ${sy + 50} ${sx + (i - 4) * 10} ${sy + 90 + r() * 30}`} stroke={color} strokeWidth="2.5" fill="none" />;
          })}
        </g>
      );
      if (r() < 0.5) items.push(<ellipse key={`r${x}`} cx={x + 120} cy="402" rx={30 + r() * 30} ry="10" fill={color} />);
    }
  }
  return (
    <Tiled width={width}>
      {items}
    </Tiled>
  );
}

const GroundLayer = memo(function GroundLayer({ stage }: { stage: StageDef }) {
  const th = THEMES[stage.id] ?? THEMES.dukou;
  const r = prng(stage.length);
  const W = stage.length + 400;
  const stones: React.ReactNode[] = [];
  for (let x = 0; x < W; x += 40 + r() * 90) {
    const y = GROUND_Y + 14 + r() * 110;
    stones.push(<ellipse key={x} cx={x} cy={y} rx={4 + r() * 14} ry={2 + r() * 4} fill="#000" opacity={0.18 + r() * 0.2} />);
  }
  const waves = stageWaves(stage);
  const boss = waves[waves.length - 1];
  return (
    <Tiled width={W}>
      <rect x="0" y={GROUND_Y} width={W} height={AREA_H - GROUND_Y} fill={th.ground} />
      <rect x="0" y={GROUND_Y} width={W} height="3" fill="#000" opacity="0.4" />
      <path d={`M0 ${GROUND_Y + 40} ${Array.from({ length: Math.ceil(W / 200) }, (_, i) => `Q ${i * 200 + 100} ${GROUND_Y + 30 + (i % 2) * 18} ${i * 200 + 200} ${GROUND_Y + 40}`).join(' ')}`} stroke="#000" strokeOpacity="0.15" strokeWidth="26" fill="none" />
      {stones}
      {/* 关底擂台：门后地面加深 */}
      <rect x={gateX(boss)} y={GROUND_Y} width={W - gateX(boss)} height={AREA_H - GROUND_Y} fill="#3b0d0d" opacity="0.35" />
      {/* 起点路牌 */}
      <g transform={`translate(110 ${GROUND_Y})`}>
        <rect x="-4" y="-120" width="8" height="120" fill="#3b2f25" />
        <rect x="-46" y="-120" width="92" height="34" rx="3" fill="#5c4a3a" stroke="#1b1612" strokeWidth="2" />
        <text x="0" y="-97" textAnchor="middle" fontSize="17" fill="#f5e6c8" fontFamily="serif">{stage.name}</text>
      </g>
    </Tiled>
  );
});

function BossGate({ x, open, name }: { x: number; open: boolean; name: string }) {
  return (
    <div className={`boss-gate ${open ? 'open' : ''}`} style={{ left: x - 110 }}>
      <div className="bg-lintel"><span>{name}</span></div>
      <div className="bg-pillar l" />
      <div className="bg-pillar r" />
      <div className="bg-door l" />
      <div className="bg-door r" />
    </div>
  );
}

export function DungeonScreen({
  run,
  setRun,
  hud,
  hudFor,
  onStageEnd,
  onDefeat
}: {
  run: RunState;
  setRun: (fn: (r: RunState) => RunState) => void;
  hud: React.ReactNode;
  /** 战斗中让顶栏气血跟随实时血量 */
  hudFor?: (hp: number) => React.ReactNode;
  onStageEnd: (out: WaveOutcome) => void;
  onDefeat: () => void;
}) {
  const stage = getStageDef(run.nodeIndex)!;
  const waves = useMemo(() => stageWaves(stage), [stage]);
  const runRef = useRef(run);
  runRef.current = run;
  const waveIdx = run.stage?.wave ?? 0;
  const startX = waveIdx === 0 ? 150 : stopX(waves[waveIdx - 1]);
  const [heroX, setHeroX] = useState(startX);
  const heroRef = useRef(startX);
  const [mode, setMode] = useState<Mode>(waveIdx === 0 ? 'intro' : 'clear');
  const [battle, setBattle] = useState<{ b: BattleState; key: number } | null>(null);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [liveHp, setLiveHp] = useState<number | null>(null);
  const speedRef = useRef<1 | 2>(1);
  speedRef.current = speed;
  const [toasts, setToasts] = useState<Array<{ id: number; text: string; kind: string }>>([]);
  const toastId = useRef(1);
  const layers = useMemo(() => buildBackdrop(stage), [stage]);

  const toast = (text: string, kind = 'info') => {
    const id = toastId.current++;
    setToasts((t) => [...t.slice(-3), { id, text, kind }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2200);
  };

  const cur = waves[Math.min(waveIdx, waves.length - 1)];
  const L = stage.length;
  const cam = Math.max(0, Math.min(L - 1280, heroX - PLAYER_X));

  // 开场：副本名横幅
  useEffect(() => {
    if (mode !== 'intro') return;
    const t = window.setTimeout(() => setMode('walk'), REDUCED ? 600 : 1900);
    return () => window.clearTimeout(t);
  }, [mode]);

  // 波次之间的小憩
  useEffect(() => {
    if (mode !== 'clear') return;
    const t = window.setTimeout(() => setMode('walk'), REDUCED ? 300 : 1100 / speedRef.current);
    return () => window.clearTimeout(t);
  }, [mode]);

  // 行走：镜头跟随，到点停下
  useEffect(() => {
    if (mode !== 'walk') return;
    const target = stopX(cur);
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const nx = Math.min(target, heroRef.current + WALK_SPEED * speedRef.current * (REDUCED ? 3 : 1) * dt);
      // 路上拾取
      stage.events.forEach((e, i) => {
        if (e.type !== 'pickup') return;
        const r0 = runRef.current;
        if (r0.stage?.taken.includes(i)) return;
        if (heroRef.current < e.x - 20 && nx >= e.x - 20) {
          const res = collectPickup(r0, i);
          runRef.current = res.run;
          setRun(() => res.run);
          toast(res.text, e.kind);
        }
      });
      heroRef.current = nx;
      setHeroX(nx);
      if (nx >= target) {
        setMode(cur.kind === 'boss' ? 'bossIntro' : 'arrive');
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, waveIdx]);

  // 遭遇 / 首领登场 → 开打
  useEffect(() => {
    if (mode !== 'arrive' && mode !== 'bossIntro') return;
    const t = window.setTimeout(
      () => {
        setBattle({ b: createWaveBattle(runRef.current), key: Date.now() });
        setMode('fight');
      },
      REDUCED ? 400 : mode === 'bossIntro' ? 3000 : 650 / speedRef.current
    );
    return () => window.clearTimeout(t);
  }, [mode]);

  function handleWin(res: BattleEndResult) {
    setLiveHp(null);
    const out = resolveWaveVictory(runRef.current, res.battle, res.rngState, res.discovered);
    if (out.next === 'stage') {
      runRef.current = out.run;
      setRun(() => out.run);
      setBattle(null);
      toast(`+${out.goldGain} 银两 · 内力 +${WAVE_QI_REGEN}${out.lootGain ? ' · 精英战利品：出副本后多一次研习' : ''}`, 'reward');
      setMode('clear');
    } else {
      onStageEnd(out);
    }
  }

  const fighting = mode === 'fight' && battle;
  const bossWave = waves[waves.length - 1];
  const gateOpen = heroX > gateX(bossWave) - 420;
  const bossDef = DATA.enemies[bossWave.enemies[0]];

  return (
    <div className={`screen stage-screen theme-${stage.id}`}>
      {liveHp != null && hudFor ? hudFor(liveHp) : hud}
      <div className="dg-area">
        <div className="dg-sky" style={{ background: (THEMES[stage.id] ?? THEMES.dukou).sky }} />
        <div className="dg-sun" style={{ background: (THEMES[stage.id] ?? THEMES.dukou).sun, transform: `translateX(${-cam * 0.03}px)` }} />
        <div className="dg-layer far" style={{ transform: `translateX(${-cam * 0.12}px)` }}>{layers.far}</div>
        <div className="dg-mist" />
        <div className="dg-layer mid" style={{ transform: `translateX(${-cam * 0.35}px)` }}>{layers.mid}</div>
        <div className="dg-layer near" style={{ transform: `translateX(${-cam * 0.7}px)` }}>{layers.near}</div>
        <div className="dg-layer gnd" style={{ transform: `translateX(${-cam}px)` }}>
          <GroundLayer stage={stage} />
          {/* 路上道具 */}
          {stage.events.map((e, i) =>
            e.type === 'pickup' && !run.stage?.taken.includes(i) ? (
              <div key={i} className={`pickup ${e.kind}`} style={{ left: e.x - 22 }}>
                <div className="pk-icon">{e.kind === 'pill' ? '丹' : '銀'}</div>
                <div className="pk-label">{e.kind === 'pill' ? `金创丹 +${e.value}` : `碎银 +${e.value}`}</div>
              </div>
            ) : null
          )}
          <BossGate x={gateX(bossWave)} open={gateOpen} name={stage.name} />
          {/* 前方敌群（未打的波次；正在打的由 Encounter 画） */}
          {waves.map((w, wi) => {
            if (wi < waveIdx) return null;
            if (wi === waveIdx && (mode === 'fight' || mode === 'clear')) return null;
            return w.enemies.map((id, i) => {
              const look = ENEMY_LOOK[id] ?? ENEMY_LOOK.bandit;
              const def = DATA.enemies[id];
              return (
                <div
                  key={`${wi}-${i}`}
                  className={`world-enemy ${def.boss ? 'boss' : ''} ${wi === waveIdx && (mode === 'arrive' || mode === 'bossIntro') ? 'alert' : ''}`}
                  style={{ left: groupWorldX(w, i) - 60 * (look.scale ?? 1) }}
                >
                  {wi === waveIdx && mode === 'arrive' && <div className="alert-mark">！</div>}
                  <Figure robe={look.robe} sash={look.sash} facing={-1} weapon={look.weapon} hat={look.hat} scale={look.scale ?? 1} />
                </div>
              );
            });
          })}
          {/* 行走中的主角 */}
          {!fighting && (
            <div className={`world-hero ${mode === 'walk' ? 'walking' : ''}`} style={{ left: heroX - 60 }}>
              <div className="wh-bars">
                <Bar cls="hp" v={run.hp} max={run.maxHp} label={`${run.hp}/${run.maxHp}`} />
                <Bar cls="qi" v={run.stage?.qi ?? 0} max={run.maxQi} label={`内力 ${run.stage?.qi ?? 0}`} />
              </div>
              {mode === 'walk' && <div className="dust" />}
              <Figure robe="#e7e5e4" sash="#0f766e" facing={1} weapon="sword" hat="bun" />
              <div className="toast-layer">
                {toasts.map((t) => (
                  <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="dg-tint" style={{ background: (THEMES[stage.id] ?? THEMES.dukou).tint }} />

        <StageProgress stage={stage} waves={waves} waveIdx={waveIdx} heroX={heroX} fighting={!!fighting} />

        {mode === 'intro' && (
          <div className="stage-banner stage-title">
            <div className="banner-ink" />
            <div className="banner-text">{stage.name}</div>
            <div className="banner-sub">副本 · {stage.sub} · {waves.length} 波</div>
          </div>
        )}

        {mode === 'bossIntro' && (
          <div className="boss-intro">
            <div className="bi-vignette" />
            <div className="bi-band" />
            <div className="bi-label">关 底 首 领</div>
            <div className="bi-name">{bossWave.enemies.map((id) => DATA.enemies[id].name).join(' · ')}</div>
            <div className="bi-sub">
              {bossWave.enemies.length > 1
                ? '二人同心 · 一人倒下，另一人狂化'
                : `生命 ${bossDef.hp}${bossDef.phases?.length ? ` · 半血后「${bossDef.phases[0].name}」` : ''}${bossDef.boss ? ' · 30% 抵抗点穴' : ''}`}
            </div>
          </div>
        )}

      </div>

      {fighting && battle && (
        <div className="enc-wrap">
          <Encounter
            key={battle.key}
            initial={battle.b}
            rngState={run.rngState}
            discovered={run.discoveredCombos}
            speed={speed}
            onSpeed={setSpeed}
            intro={
              cur.kind === 'boss'
                ? null
                : { text: cur.kind === 'elite' ? cur.enemies.map((id) => DATA.enemies[id].name).join('、') : '拦 路', sub: cur.kind === 'elite' ? '精 英' : cur.enemies.map((id) => DATA.enemies[id].name).join(' · ') }
            }
            onWin={handleWin}
            onHp={setLiveHp}
            onDefeat={onDefeat}
          />
        </div>
      )}

      {!fighting && (
        <div className="battle-bottom">
          <RoutineBar
            slots={run.slots.map((u) => (u ? run.library.find((m) => m.uid === u) ?? null : null)) as Array<ManualInstance | null>}
            activeSlot={null}
            fizzleSlot={null}
          />
          <div className="battle-side">
            <div className="dg-next">
              {mode === 'intro' ? '整装出发……' : mode === 'walk' ? '前进中 →' : mode === 'clear' ? '收势调息，继续前进' : '遭遇敌人！'}
              <span>下一波：{cur.title ?? cur.enemies.map((id) => DATA.enemies[id].name).join('、')}</span>
            </div>
            <div className="controls">
              {([1, 2] as const).map((s) => (
                <button key={s} className={speed === s ? 'active-pill' : ''} onClick={() => setSpeed(s)}>{s}x</button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StageProgress({ stage, waves, waveIdx, heroX, fighting }: { stage: StageDef; waves: WaveEv[]; waveIdx: number; heroX: number; fighting: boolean }) {
  const L = stopX(waves[waves.length - 1]);
  const pct = (x: number) => `${Math.max(0, Math.min(100, (x / L) * 100))}%`;
  return (
    <div className="stage-progress">
      <div className="sp-name">{stage.name}</div>
      <div className="sp-track">
        <div className="sp-fill" style={{ width: pct(heroX) }} />
        {stage.events.map((e, i) =>
          e.type === 'pickup' ? <div key={i} className={`sp-pick ${e.kind}`} style={{ left: pct(e.x) }} /> : null
        )}
        {waves.map((w, i) => (
          <div
            key={i}
            className={`sp-wave ${w.kind} ${i < waveIdx ? 'done' : i === waveIdx ? (fighting ? 'now' : 'next') : ''}`}
            style={{ left: pct(stopX(w)) }}
            title={w.title ?? w.enemies.map((id) => DATA.enemies[id].name).join('、')}
          >
            {w.kind === 'boss' ? '首' : w.kind === 'elite' ? '精' : i + 1}
          </div>
        ))}
        <div className="sp-hero" style={{ left: pct(heroX) }}>🥋</div>
      </div>
      <div className="sp-count">
        第 {Math.min(waveIdx + 1, waves.length)}/{waves.length} 波{waves[waveIdx]?.kind === 'boss' ? ' · 关底' : ''}
      </div>
    </div>
  );
}

