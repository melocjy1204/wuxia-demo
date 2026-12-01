import React from 'react';

/** 简笔人形（SVG，无外部素材）。facing=1 朝右，-1 朝左。 */
export function Figure({
  robe,
  sash,
  facing,
  weapon,
  hat,
  scale = 1
}: {
  robe: string;
  sash: string;
  facing: 1 | -1;
  weapon?: 'sword' | 'blade' | 'staff' | null;
  hat?: 'bun' | 'bamboo' | 'bald' | 'crown' | 'veil';
  scale?: number;
}) {
  return (
    <svg
      className="figure-svg"
      width={120 * scale}
      height={190 * scale}
      viewBox="0 0 120 190"
      style={{ transform: `scaleX(${facing})` }}
    >
      {/* 影子 */}
      <ellipse cx="60" cy="184" rx="38" ry="6" fill="rgba(0,0,0,0.45)" />
      {/* 腿 */}
      <path d="M50 130 L40 180 M70 130 L82 180" stroke="#1b1612" strokeWidth="9" strokeLinecap="round" />
      {/* 后臂 */}
      <path d="M52 72 L34 104 L44 118" stroke={robe} strokeWidth="10" strokeLinecap="round" fill="none" opacity="0.8" />
      {/* 袍身 */}
      <path d="M44 62 Q60 54 76 62 L88 140 Q60 150 32 140 Z" fill={robe} stroke="#0d0b09" strokeWidth="2" />
      {/* 衣襟 */}
      <path d="M60 60 L52 100 M60 60 L70 96" stroke="#0d0b09" strokeWidth="1.5" opacity="0.6" />
      {/* 腰带 */}
      <rect x="40" y="96" width="42" height="7" rx="2" fill={sash} />
      <path d="M44 103 L38 122" stroke={sash} strokeWidth="4" strokeLinecap="round" />
      {/* 前臂 */}
      <path d="M70 70 L92 90 L104 82" stroke={robe} strokeWidth="10" strokeLinecap="round" fill="none" />
      <circle cx="105" cy="81" r="5" fill="#e8c9a0" />
      {/* 兵器 */}
      {weapon === 'sword' && <path d="M104 80 L118 18" stroke="#dbeafe" strokeWidth="3" strokeLinecap="round" />}
      {weapon === 'blade' && <path d="M104 80 Q122 50 112 14 L106 16 Q112 50 100 78 Z" fill="#fcd34d" stroke="#78350f" />}
      {weapon === 'staff' && <path d="M90 170 L114 10" stroke="#a16207" strokeWidth="4" strokeLinecap="round" />}
      {/* 头 */}
      <circle cx="60" cy="40" r="16" fill="#e8c9a0" stroke="#0d0b09" strokeWidth="2" />
      <circle cx="66" cy="38" r="1.8" fill="#0d0b09" />
      {hat === 'bun' && (
        <>
          <path d="M44 38 Q46 20 60 22 Q76 22 76 36 Q68 28 52 32 Z" fill="#0d0b09" />
          <circle cx="56" cy="20" r="6" fill="#0d0b09" />
          <path d="M44 34 L22 44" stroke={sash} strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {hat === 'bamboo' && <path d="M30 32 L60 14 L90 32 Z" fill="#a16207" stroke="#0d0b09" strokeWidth="2" />}
      {hat === 'bald' && <circle cx="56" cy="30" r="2" fill="#b45309" />}
      {hat === 'crown' && (
        <path d="M44 28 L48 12 L56 22 L62 8 L68 22 L76 12 L78 28 Z" fill="#fbbf24" stroke="#78350f" strokeWidth="1.5" />
      )}
      {hat === 'veil' && (
        <>
          <path d="M42 36 Q44 18 60 20 Q78 20 78 36 Q78 60 72 66 L60 50 Z" fill="#4a044e" />
          <path d="M52 46 L76 46 L74 56 L54 56 Z" fill="#86198f" opacity="0.8" />
        </>
      )}
    </svg>
  );
}

export const ENEMY_LOOK: Record<string, { robe: string; sash: string; weapon?: 'sword' | 'blade' | 'staff'; hat: 'bun' | 'bamboo' | 'bald' | 'crown' | 'veil'; scale?: number }> = {
  bandit: { robe: '#57534e', sash: '#b91c1c', weapon: 'blade', hat: 'bamboo' },
  swordsman: { robe: '#334155', sash: '#94a3b8', weapon: 'sword', hat: 'bamboo' },
  guard: { robe: '#475569', sash: '#e2e8f0', weapon: 'staff', hat: 'bun', scale: 1.08 },
  witch: { robe: '#581c87', sash: '#a3e635', hat: 'veil' },
  elite_monk: { robe: '#9a3412', sash: '#fbbf24', weapon: 'staff', hat: 'bald', scale: 1.12 },
  elite_blade: { robe: '#1e3a5f', sash: '#f59e0b', weapon: 'blade', hat: 'bun', scale: 1.1 },
  twin_black: { robe: '#18181b', sash: '#f4f4f5', weapon: 'sword', hat: 'bun', scale: 1.12 },
  twin_white: { robe: '#e5e7eb', sash: '#18181b', weapon: 'sword', hat: 'veil', scale: 1.12 },
  boss_tiger: { robe: '#78350f', sash: '#dc2626', weapon: 'blade', hat: 'bamboo', scale: 1.45 },
  boss_jindao: { robe: '#7f1d1d', sash: '#fbbf24', weapon: 'blade', hat: 'crown', scale: 1.6 }
};
