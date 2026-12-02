import React, { memo } from 'react';
import { DATA } from './data';
import { stageWaves } from './engine';
import type { StageDef, StageEventDef } from './types';

/** 副本背景：程序生成的水墨远山 / 中景 / 近景 / 地面（DOM 层，镜头只改 transform，不触发 React 重渲） */
export const AREA_H = 538;
export const GROUND_Y = 400;
type WaveEv = Extract<StageEventDef, { type: 'wave' }>;
/** 擂台门：首领登场触发线附近 */
export const gateX = (w: WaveEv) => w.x - DATA.realtime.aggroRange - 120;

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

export const THEMES: Record<string, { sky: string; sun: string; far: string; mid: string; near: string; ground: string; tint: string }> = {
  dukou: { sky: 'linear-gradient(180deg,#4a3527 0%,#2a211b 45%,#16120f 100%)', sun: '#b45309', far: '#5a4a3e', mid: '#352c25', near: '#1d1814', ground: '#2a221b', tint: 'rgba(251,191,36,.05)' },
  luwei: { sky: 'linear-gradient(180deg,#2f3a33 0%,#1d2420 50%,#121513 100%)', sun: '#d6d3d1', far: '#46524a', mid: '#2c3530', near: '#171d19', ground: '#232621', tint: 'rgba(167,243,208,.04)' },
  jindao: { sky: 'linear-gradient(180deg,#4c1d1d 0%,#2a1414 45%,#140c0b 100%)', sun: '#dc2626', far: '#5b3a35', mid: '#3a2420', near: '#1f1311', ground: '#2b1d18', tint: 'rgba(248,113,113,.05)' }
};

export function buildBackdrop(stage: StageDef) {
  const th = THEMES[stage.theme ?? stage.id] ?? THEMES.dukou;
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

export const GroundLayer = memo(function GroundLayer({ stage }: { stage: StageDef }) {
  const th = THEMES[stage.theme ?? stage.id] ?? THEMES.dukou;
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

export function BossGate({ x, open, name }: { x: number; open: boolean; name: string }) {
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
