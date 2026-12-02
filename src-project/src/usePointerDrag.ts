import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

export type DragOrigin = { from: 'bag'; uid: string } | { from: 'slot'; index: number; uid: string };
export type DropTarget = { kind: 'slot'; index: number } | { kind: 'bag' };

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

/** 指针拖拽（鼠标 + 触摸），不依赖 HTML5 DnD */
export function usePointerDrag(onDrop: (origin: DragOrigin, target: DropTarget) => void) {
  const [drag, setDrag] = useState<{ origin: DragOrigin; x: number; y: number; over: DropTarget | null } | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const pendingRef = useRef<{ origin: DragOrigin; x: number; y: number; started: boolean } | null>(null);

  const bindDrag = useCallback(
    (origin: DragOrigin) => ({
      onPointerDown: (e: ReactPointerEvent) => {
        if (e.button !== 0) return;
        const t = e.target as HTMLElement | null;
        if (t?.closest('button, input, a, textarea')) return;
        pendingRef.current = { origin, x: e.clientX, y: e.clientY, started: false };

        const onMove = (ev: PointerEvent) => {
          const o = pendingRef.current;
          if (!o) return;
          const dx = ev.clientX - o.x;
          const dy = ev.clientY - o.y;
          if (!o.started) {
            if (dx * dx + dy * dy < THRESHOLD * THRESHOLD) return;
            o.started = true;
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
          const target = readTarget(ev.clientX, ev.clientY);
          setDrag(null);
          if (o?.started && target) onDrop(o.origin, target);
        };
        window.addEventListener('pointermove', onMove, { passive: false });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      }
    }),
    [onDrop]
  );

  return { drag, bindDrag };
}
