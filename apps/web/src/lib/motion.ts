import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

// Motion that needs a script: anything that depends on what was on screen before.
// The rest is plain CSS (the "Motion" part of index.css). All of it respects the
// device setting for reduced motion.

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Fade an element in when `key` changes, from `shift` to its place. Not on the first render. */
export function useEnter<T extends HTMLElement>(key: string, shift: () => { x?: number; y?: number } = () => ({ y: 6 })): RefObject<T> {
  const ref = useRef<T>(null);
  const last = useRef(key);
  useLayoutEffect(() => {
    if (last.current === key) return;
    const { x = 0, y = 0 } = shift();
    last.current = key;
    if (reducedMotion()) return;
    ref.current?.animate(
      [{ opacity: 0, transform: `translate(${x}px, ${y}px)` }, { opacity: 1, transform: 'none' }],
      { duration: 190, easing: 'ease-out' },
    );
  });
  return ref;
}

/** When the children marked data-flip change order, slide each to its new place. */
export function useReorder<T extends HTMLElement>(order: string): RefObject<T> {
  const ref = useRef<T>(null);
  const before = useRef<{ order: string; tops: Map<string, number> }>({ order, tops: new Map() });
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const base = root.getBoundingClientRect().top;
    const items = [...root.querySelectorAll<HTMLElement>('[data-flip]')];
    const tops = new Map(items.map(el => [el.dataset.flip!, el.getBoundingClientRect().top - base]));
    if (before.current.order !== order && !reducedMotion()) {
      for (const el of items) {
        const was = before.current.tops.get(el.dataset.flip!);
        const dy = was === undefined ? 0 : was - tops.get(el.dataset.flip!)!;
        if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.2,.8,.3,1)' });
      }
    }
    before.current = { order, tops };
  });
  return ref;
}

/** Light an element up briefly when its value changes, so the eye finds what moved. */
export function useFlash<T extends HTMLElement>(value: unknown): RefObject<T> {
  const ref = useRef<T>(null);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    if (!reducedMotion()) ref.current?.animate([{ backgroundColor: 'rgba(59,130,246,.35)' }, { backgroundColor: 'transparent' }], { duration: 900, easing: 'ease-out' });
  }, [value]);
  return ref;
}

/** Run a number from one value to another, frame by frame. Returns a way to stop it. */
export function sweep(from: number, to: number, onValue: (v: number) => void, onEnd: () => void, ms = 450): () => void {
  if (reducedMotion() || from === to) { onValue(to); onEnd(); return () => {}; }
  let frame = 0;
  const start = performance.now();
  const tick = (now: number) => {
    const t = Math.min(Math.max((now - start) / ms, 0), 1);
    if (t === 1) { onValue(to); onEnd(); return; }
    onValue(from + (to - from) * (1 - (1 - t) ** 3));
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
