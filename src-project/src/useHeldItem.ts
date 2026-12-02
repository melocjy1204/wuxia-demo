import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * 「手上拿着一本秘籍」交互（思路对应 Dwarves 的 SelectedItem 光标物品，代码为本项目重写）：
 * - 按下格子 = 立即拿起（不等阈值，格子立刻高亮）；
 * - 拖动超过 6px = 拖拽，松手落在哪个目标就放到哪；落空 = 放回原处；
 * - 不拖直接松手 = 「拿在手上」，再点一个目标格放下（点自己 = 放回）；
 * 点击两下与拖拽走同一条放置逻辑。背包按页切换、不滚动，所以触摸也能立即拿起，不和滑动抢手势。
 */
export type HeldOrigin =
  | { from: 'bag'; uid: string }
  | { from: 'slot'; index: number; uid: string }
  | { from: 'forge'; index: number; uid: string };

export type HeldTarget =
  | { kind: 'slot'; index: number }
  | { kind: 'bag' }
  | { kind: 'forge'; index: number };

export interface HeldState {
  origin: HeldOrigin;
  x: number;
  y: number;
  /** true = 正在拖；false = 拿在手上（等待点目标） */
  dragging: boolean;
  /** 按下未松开 */
  pressing: boolean;
  over: HeldTarget | null;
}

const THRESHOLD = 6;

export function readHeldTarget(x: number, y: number): HeldTarget | null {
  const els = document.elementsFromPoint(x, y);
  for (const el of els) {
    if (!(el instanceof HTMLElement)) continue;
    const slot = el.closest<HTMLElement>('[data-drop-slot]');
    if (slot) return { kind: 'slot', index: Number(slot.dataset.dropSlot) };
    const forge = el.closest<HTMLElement>('[data-drop-forge]');
    if (forge) return { kind: 'forge', index: Number(forge.dataset.dropForge) };
    if (el.closest('[data-drop-bag]')) return { kind: 'bag' };
  }
  return null;
}

/**
 * @param onPlace 尝试把 origin 放到 target；返回 false 表示这一下不是放置（例如背包点背包 = 改拿另一本）
 */
export function useHeldItem(onPlace: (origin: HeldOrigin, target: HeldTarget) => boolean) {
  const [held, setHeld] = useState<HeldState | null>(null);
  const heldRef = useRef<HeldState | null>(null);
  heldRef.current = held;
  const placeRef = useRef(onPlace);
  placeRef.current = onPlace;
  const pressRef = useRef<{ origin: HeldOrigin; x0: number; y0: number; wasHeld: boolean; dragging: boolean; id: number } | null>(null);
  /** 本次 pointerdown 已被格子处理（容器据此决定是否「点空白 = 放下」） */
  const handledRef = useRef(false);

  const update = (s: HeldState | null) => {
    heldRef.current = s;
    setHeld(s);
  };

  useEffect(() => {
    const onMove = (ev: PointerEvent) => {
      const p = pressRef.current;
      if (!p || ev.pointerId !== p.id) return;
      const dx = ev.clientX - p.x0, dy = ev.clientY - p.y0;
      if (!p.dragging && dx * dx + dy * dy < THRESHOLD * THRESHOLD) return;
      p.dragging = true;
      if (ev.cancelable) ev.preventDefault();
      update({ origin: p.origin, x: ev.clientX, y: ev.clientY, dragging: true, pressing: true, over: readHeldTarget(ev.clientX, ev.clientY) });
    };
    const onUp = (ev: PointerEvent) => {
      const p = pressRef.current;
      if (!p || ev.pointerId !== p.id) return;
      pressRef.current = null;
      if (ev.type === 'pointercancel') return update(null);
      if (p.dragging) {
        const t = readHeldTarget(ev.clientX, ev.clientY);
        if (t) placeRef.current(p.origin, t);
        update(null);
        return;
      }
      // 轻点：第一次 = 拿在手上；再点同一本 = 放回
      if (p.wasHeld) update(null);
      else update({ origin: p.origin, x: ev.clientX, y: ev.clientY, dragging: false, pressing: false, over: null });
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') update(null);
    };
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  /** 有物品的格子：按下拿起；若手上已拿着别的，则视为点这个格子当目标 */
  const pickProps = useCallback((origin: HeldOrigin, asTarget?: HeldTarget) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest('button, input, a')) return;
      handledRef.current = true;
      const cur = heldRef.current;
      if (cur && !cur.pressing && cur.origin.uid !== origin.uid && asTarget) {
        if (placeRef.current(cur.origin, asTarget)) {
          update(null);
          return;
        }
      }
      e.preventDefault();
      pressRef.current = { origin, x0: e.clientX, y0: e.clientY, wasHeld: cur?.origin.uid === origin.uid, dragging: false, id: e.pointerId };
      update({ origin, x: e.clientX, y: e.clientY, dragging: false, pressing: true, over: null });
    }
  }), []);

  /** 空目标格 / 背包区域：手上有东西时点一下就放下 */
  const targetProps = useCallback((target: HeldTarget) => ({
    onPointerDown: (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      if ((e.target as HTMLElement | null)?.closest('button, input, a')) return;
      if (handledRef.current) return;
      handledRef.current = true;
      const cur = heldRef.current;
      if (cur && !cur.pressing) {
        placeRef.current(cur.origin, target);
        update(null);
      }
    }
  }), []);

  /** 页面根节点：点到格子以外的地方 = 放回 */
  const rootProps = {
    onPointerDown: () => {
      if (!handledRef.current && heldRef.current && !heldRef.current.pressing) update(null);
      handledRef.current = false;
    }
  };

  const clear = useCallback(() => {
    pressRef.current = null;
    update(null);
  }, []);

  return { held, pickProps, targetProps, rootProps, clear };
}
