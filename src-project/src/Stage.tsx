import React, { useEffect, useRef, useState } from 'react';

export const STAGE_W = 1280;
export const STAGE_H = 720;

type FsDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};
type FsEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

export function canRequestFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FsEl;
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}

export function isFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as FsDoc;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export async function enterFullscreen(target?: HTMLElement): Promise<boolean> {
  const el = (target ?? document.documentElement) as FsEl;
  try {
    if (el.requestFullscreen) {
      try { await el.requestFullscreen({ navigationUI: 'hide' }); }
      catch { await el.requestFullscreen(); }
    } else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return false;
    const ori = (screen as Screen & { orientation?: { lock?: (m: string) => Promise<void> } }).orientation;
    try { await ori?.lock?.('landscape'); } catch { /* 浏览器或系统不允许锁定，忽略 */ }
    return true;
  } catch {
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  const d = document as FsDoc;
  try {
    if (d.exitFullscreen) await d.exitFullscreen();
    else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
  } catch { /* already exited */ }
}

/** 标题页 / 竖屏提示上的「全屏」按钮：有 Fullscreen API 就请求全屏（须由用户点按）。 */
export function FullscreenButton({ className = '', label }: { className?: string; label?: string }) {
  const [fs, setFs] = useState(() => (typeof document !== 'undefined' ? isFullscreen() : false));
  const [api] = useState(() => canRequestFullscreen());
  const [standalone] = useState(() => isStandalone());
  useEffect(() => {
    const sync = () => setFs(isFullscreen());
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  if (standalone && !fs) {
    return (
      <button type="button" className={`fs-btn is-standalone ${className}`} disabled title="已从主屏幕以独立应用打开">
        已全屏
      </button>
    );
  }
  if (!api) {
    return (
      <button
        type="button"
        className={`fs-btn no-api ${className}`}
        title="本浏览器没有全屏接口（iOS Safari 常见）。请用分享 → 添加到主屏幕，再从主屏幕打开。"
        onClick={() => {
          /* 没有 API 时按钮仍可点，弹出说明，避免「点了没反应」 */
          window.alert('这款浏览器不能网页全屏（iOS 上的 Safari 通常如此）。请点底部分享，选「添加到主屏幕」，再从主屏幕打开，即可避开浏览器栏和边缘返回。');
        }}
      >
        全屏说明
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`fs-btn ${fs ? 'is-on' : ''} ${className}`}
      onClick={() => (fs ? exitFullscreen() : enterFullscreen())}
    >
      {label ?? (fs ? '退出全屏' : '全屏')}
    </button>
  );
}

/**
 * 固定 16:9 舞台（设计分辨率 1280×720），按可视区域（visual viewport）与安全区等比缩放。
 * guardBack：一局里用 history.pushState 拦住返回，避免误触边缘滑动 / 返回键离开页面；
 * 回到标题后解开，不挡住有意退出。
 */
export function Stage({ children, shake, guardBack }: { children: React.ReactNode; shake?: boolean; guardBack?: boolean }) {
  const [scale, setScale] = useState(1);
  const safeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const safe = safeRef.current;
    if (!safe) return;
    const fit = () => {
      const vv = window.visualViewport;
      const vw = vv?.width ?? window.innerWidth;
      const vh = vv?.height ?? window.innerHeight;
      const voX = vv?.offsetLeft ?? 0;
      const voY = vv?.offsetTop ?? 0;
      const root = safe.parentElement;
      if (root) {
        root.style.top = `${voY}px`;
        root.style.left = `${voX}px`;
        root.style.width = `${vw}px`;
        root.style.height = `${vh}px`;
      }
      const w = safe.clientWidth;
      const h = safe.clientHeight;
      if (w > 0 && h > 0) setScale(Math.min(w / STAGE_W, h / STAGE_H));
    };
    fit();
    const vv = window.visualViewport;
    window.addEventListener('resize', fit);
    window.addEventListener('orientationchange', fit);
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(safe);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('orientationchange', fit);
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
      ro?.disconnect();
    };
  }, []);

  // 对局中拦住返回：不离开本页。全屏时系统返回通常先退出全屏（不触发 popstate）。
  useEffect(() => {
    if (!guardBack) return;
    const marker = { wuxiaGuard: 1 };
    if ((history.state as { wuxiaGuard?: number } | null)?.wuxiaGuard !== 1) {
      history.pushState(marker, '', location.href);
    }
    const onPop = () => {
      history.pushState(marker, '', location.href);
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if ((history.state as { wuxiaGuard?: number } | null)?.wuxiaGuard === 1) {
        history.replaceState({ wuxiaGuard: 0 }, '', location.href);
      }
    };
  }, [guardBack]);

  return (
    <div className="viewport">
      <div className="viewport-safe" ref={safeRef}>
        <div className="stage-frame" style={{ width: STAGE_W * scale, height: STAGE_H * scale }}>
          <div
            className={`stage ${shake ? 'shake' : ''}`}
            style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}
          >
            {children}
          </div>
        </div>
      </div>
      <FullscreenButton className="fs-chrome" />
      <div className="rotate-hint">
        <div className="rotate-phone">📱</div>
        <div>请横过手机</div>
        <div className="rotate-sub">本作是横版 16:9。请把手机横过来，再点全屏以减少误触返回。</div>
        <FullscreenButton className="fs-rotate" />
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
