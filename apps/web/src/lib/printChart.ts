import { useEffect } from 'react';

/**
 * Charts are drawn in pixels for the width of their box on screen. A printed
 * page is a different width (about 700 px between the margins of Letter or
 * A4), so a chart drawn on a phone prints squashed and one drawn in a wide
 * window can run off the page. While printing, charts draw at this width and
 * scale to the page through their viewBox.
 */
export const PRINT_CHART_WIDTH = 680;

let printing = false;

/** Width to draw a chart at: the print width while printing, else its box. */
export function chartWidth(el: HTMLElement): number {
  return printing ? PRINT_CHART_WIDTH : el.clientWidth;
}

/** Redraws the chart, synchronously, as printing starts and again after. */
export function useRedrawForPrint(draw: () => void) {
  useEffect(() => {
    const set = (on: boolean) => { printing = on; draw(); };
    const before = () => set(true);
    const after = () => set(false);
    const mql = window.matchMedia('print');
    const change = (e: MediaQueryListEvent) => set(e.matches);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    mql.addEventListener?.('change', change);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      mql.removeEventListener?.('change', change);
    };
  }, [draw]);
}
