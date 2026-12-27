import { useEffect, useLayoutEffect, useRef } from 'react';
import { reducedMotion } from '../lib/motion';

interface Place { x: number; y: number; w: number; h: number }

// Where each marker was last, so it can slide on from there when a page brings its own copy of the tabs
const last = new Map<string, Place>();

/**
 * The background of the chosen item in a row of tabs or switches: it slides from the
 * old choice to the new one. Put it first in a `relative` container whose items are
 * direct children, `relative` themselves, the chosen one with aria-current or aria-pressed.
 */
export function SlidePill({ id, className }: { id: string; className: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  const place = (slide: boolean) => {
    const pill = ref.current;
    const on = pill?.parentElement?.querySelector<HTMLElement>(':scope > [aria-current], :scope > [aria-pressed="true"]');
    if (!pill) return;
    pill.style.display = on ? '' : 'none';
    if (!on) { last.delete(id); return; }
    const to: Place = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    const at = (p: Place) => ({ transform: `translate(${p.x}px, ${p.y}px)`, width: `${p.w}px`, height: `${p.h}px` });
    Object.assign(pill.style, at(to));
    const from = last.get(id);
    last.set(id, to);
    if (slide && from && (from.x !== to.x || from.y !== to.y) && !reducedMotion()) {
      pill.animate([at(from), at(to)], { duration: 220, easing: 'cubic-bezier(.3,.8,.3,1)' });
    }
  };

  useLayoutEffect(() => place(true));
  useEffect(() => {
    const box = ref.current?.parentElement;
    if (!box) return;
    const watch = new ResizeObserver(() => place(false));
    watch.observe(box);
    return () => watch.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <span ref={ref} aria-hidden="true" className={`pointer-events-none absolute left-0 top-0 ${className}`} />;
}
