import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

export type DragOrigin = { from: 'bag'; uid: string } | { from: 'slot'; index: number; uid: string };
export type DropTarget = { kind: 'slot'; index: number } | { kind: 'bag' };

export type DragBindOpts = {
  /** 触摸：按住这么多毫秒再开始拖（鼠标仍立即拖）。0 = 立即 */
  touchHoldMs?: number;
  /** 触摸：向上移动超过该像素视为拖向上方槽位（不滚动） */
  liftPx?: number;
};

const THRESHOLD = 6;

function readTarget(x: number, y: number): DropTarget | null {
  const els = document.elementsFromPoint(x, y);
  for (const el of els) {
    if (!(el instanceof Element)) continue;
    const slot = el.closest('[data-drop-slot]');
    if (slot instanceof HTMLElement && slot.dataset.dropSlot != null) {
      return { kind: 'slot', index: Number(slot.dataset.dropSlot) };
    }
    if (el.closest('[data-drop-bag]')) return { kind: 'bag' };
  }
  return null;
}

/** 指针拖拽（鼠标 + 触摸），不依赖 HTML5 DnD。背包触摸可先滑动再按住拖。 */
export function usePointerDrag(
  onDrop: (origin: DragOrigin, target: DropTarget) => void,
  onTap?: (origin: DragOrigin) => void
) {
  const [drag, setDrag] = useState<{ origin: DragOrigin; x: number; y: number; over: DropTarget | null } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const pendingRef = useRef<{
    origin: DragOrigin;
    x: number;
    y: number;
    started: boolean;
    cancelled: boolean;
    isTouch: boolean;
  } | null>(null);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const bindDrag = useCallback(
    (origin: DragOrigin, opts: DragBindOpts = {}) => ({
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.button !== 0) return;
        const t = e.target as HTMLElement | null;
        if (t?.closest('button, input, a, textarea')) return;
        const isTouch = e.pointerType === 'touch';
        const holdMs = isTouch ? opts.touchHoldMs ?? 0 : 0;
        const liftPx = isTouch ? opts.liftPx ?? 0 : 0;
        clearTimer();
        pendingRef.current = { origin, x: e.clientX, y: e.clientY, started: false, cancelled: false, isTouch };

        const startDrag = (x: number, y: number) => {
          const o = pendingRef.current;
          if (!o || o.cancelled) return;
          o.started = true;
          clearTimer();
          setDrag({ origin: o.origin, x, y, over: readTarget(x, y) });
        };

        if (holdMs > 0) {
          timerRef.current = window.setTimeout(() => {
            const o = pendingRef.current;
            if (o && !o.started && !o.cancelled) startDrag(o.x, o.y);
          }, holdMs);
        }

        const onMove = (ev: PointerEvent) => {
          const o = pendingRef.current;
          if (!o || o.cancelled) return;
          const dx = ev.clientX - o.x;
          const dy = ev.clientY - o.y;
          if (!o.started) {
            if (o.isTouch && holdMs > 0) {
              // 向上朝槽位拖：立即开始拖拽
              if (liftPx > 0 && dy <= -liftPx && Math.abs(dy) >= Math.abs(dx)) {
                ev.preventDefault();
                startDrag(ev.clientX, ev.clientY);
              } else if (dx * dx + dy * dy >= THRESHOLD * THRESHOLD) {
                // 横向 / 向下滑动：交给背包滚动，取消本次拖拽
                o.cancelled = true;
                clearTimer();
                return;
              } else {
                return;
              }
            } else if (dx * dx + dy * dy < THRESHOLD * THRESHOLD) {
              return;
            } else {
              startDrag(ev.clientX, ev.clientY);
            }
          }
          ev.preventDefault();
          setDrag({ origin: o.origin, x: ev.clientX, y: ev.clientY, over: readTarget(ev.clientX, ev.clientY) });
        };

        const onUp = (ev: PointerEvent) => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          const o = pendingRef.current;
          pendingRef.current = null;
          clearTimer();
          const target = readTarget(ev.clientX, ev.clientY);
          const wasDragging = !!o?.started;
          setDrag(null);
          if (wasDragging && target) onDrop(o.origin, target);
          else if (o && !o.cancelled && !wasDragging && onTap) onTap(o.origin);
        };

        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      }
    }),
    [onDrop, onTap]
  );

  return { drag, bindDrag };
}
