import React, { useEffect, useState } from 'react';

export const STAGE_W = 1280;
export const STAGE_H = 720;

/** 固定 16:9 舞台（设计分辨率 1280×720），等比缩放并留黑边。 */
export function Stage({ children, shake }: { children: React.ReactNode; shake?: boolean }) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div className="viewport">
      <div
        className="stage-frame"
        style={{ width: STAGE_W * scale, height: STAGE_H * scale }}
      >
        <div
          className={`stage ${shake ? 'shake' : ''}`}
          style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}
        >
          {children}
        </div>
      </div>
      <div className="rotate-hint">
        <div className="rotate-phone">📱</div>
        <div>请将手机横过来游玩</div>
        <div className="rotate-sub">本作为横版设计（16:9）</div>
      </div>
    </div>
  );
}

/** 水墨转场层：cover=true 时墨迹盖满，false 时退去。 */
export function InkTransition({ state }: { state: 'idle' | 'cover' | 'reveal' }) {
  return (
    <div className={`ink-transition ${state}`} aria-hidden>
      <div className="ink-sheet" />
      <svg className="ink-edge" viewBox="0 0 100 720" preserveAspectRatio="none">
        <path
          d="M0,0 L60,0 C80,60 40,110 70,170 C95,230 45,280 75,340 C100,400 50,450 80,520 C100,580 55,640 70,720 L0,720 Z"
          fill="#0b0907"
        />
      </svg>
    </div>
  );
}
