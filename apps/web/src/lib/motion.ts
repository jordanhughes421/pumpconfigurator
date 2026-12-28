import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { CHART, PALETTE } from './palette';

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
    if (!reducedMotion()) ref.current?.animate([{ backgroundColor: 'rgb(243,195,44,.5)' }, { backgroundColor: 'transparent' }], { duration: 900, easing: 'ease-out' });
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

/** A small bounce when the value changes, for a badge or a status. Not on the first render. */
export function usePop<T extends HTMLElement>(value: unknown): RefObject<T> {
  const ref = useRef<T>(null);
  const last = useRef(value);
  useEffect(() => {
    if (last.current === value) return;
    last.current = value;
    if (!reducedMotion()) ref.current?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
  }, [value]);
  return ref;
}

/** Between two values of the same shape; whatever has no in-between is the new value at once. */
function between<T>(a: T, b: T, t: number): T {
  if (typeof a === 'number' && typeof b === 'number') return (a + (b - a) * t) as T;
  if (Array.isArray(a) && Array.isArray(b)) return (a.length === b.length ? b.map((v, i) => between(a[i], v, t)) : b) as T;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, between((a as Record<string, unknown>)[k], v, t)])) as T;
  }
  return b;
}

/**
 * Follow a set of numbers (dimensions, the points of a curve) to their new values, so a
 * drawing reshapes instead of jumping. Starts at the values themselves, or at `from`.
 */
export function useMorph<T>(value: T, { from, ms = 450 }: { from?: T; ms?: number } = {}): T {
  const [shown, setShown] = useState(from ?? value);
  const at = useRef(shown);
  const key = JSON.stringify(value);
  useEffect(() => {
    const set = (v: T) => { at.current = v; setShown(v); };
    if (JSON.stringify(at.current) === key) return;
    // A page in the background gets no frames, so it must not be left halfway
    if (document.hidden) { set(value); return; }
    const start = at.current;
    const stop = sweep(0, 1, t => set(t === 1 ? value : between(start, value, t)), () => {}, ms);
    const sure = setTimeout(() => { stop(); set(value); }, ms + 150);
    return () => { stop(); clearTimeout(sure); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ms]);
  return shown;
}

/** Follow a number to its new value, counting instead of jumping. Starts at the value itself. */
export function useCountTo(value: number, ms = 450): number {
  return useMorph(value, { ms });
}

/**
 * Let a chart line draw itself, `elapsed` ms after the chart first appeared. Charts are
 * redrawn whole, so a redraw halfway picks the line up where it was; later ones are still.
 */
export function drawIn(path: SVGPathElement | null, elapsed: number, delay = 0) {
  if (!path || elapsed > 900 + delay || reducedMotion()) return;
  path.setAttribute('pathLength', '1');
  path.classList.add('anim-draw');
  path.style.animationDelay = `${delay - elapsed}ms`;
}

/** Throw a handful of drops from an element: something good is finished. Used sparingly. */
export function burst(from: Element | null, count = 26) {
  if (!from || reducedMotion()) return;
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2, y = Math.min(Math.max(box.top + box.height / 2, 40), window.innerHeight - 40);
  const colors = [PALETTE.brand.DEFAULT, PALETTE.brand.line, PALETTE.marker, PALETTE.ok.DEFAULT, CHART.water];
  for (let i = 0; i < count; i++) {
    const drop = document.createElement('span');
    drop.setAttribute('aria-hidden', 'true');
    const size = 6 + Math.random() * 6;
    drop.className = 'print:hidden';
    Object.assign(drop.style, {
      position: 'fixed', left: `${x}px`, top: `${y}px`, width: `${size}px`, height: `${size}px`, zIndex: '60', pointerEvents: 'none',
      background: colors[i % colors.length], borderRadius: '0 50% 50% 50%', // a drop, seen from the side
    });
    document.body.append(drop);
    const angle = (i / count) * 2 * Math.PI, reach = 60 + Math.random() * 110;
    const dx = Math.cos(angle) * reach, dy = Math.sin(angle) * reach - 50;
    drop.animate([
      { transform: 'translate(-50%, -50%) rotate(45deg) scale(.3)', opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) rotate(45deg) scale(1)`, opacity: 1, offset: 0.5, easing: 'ease-in' },
      { transform: `translate(${dx * 1.15}px, ${dy + 130}px) rotate(45deg) scale(.6)`, opacity: 0 },
    ], { duration: 900 + Math.random() * 400, easing: 'cubic-bezier(.1,.8,.4,1)' }).finished.finally(() => drop.remove()).catch(() => {});
  }
}
