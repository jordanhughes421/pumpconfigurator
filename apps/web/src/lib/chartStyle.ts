import * as d3 from 'd3';
import overpass from '@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2?url';
import { CHART } from './palette';

// The drawing habits all charts share: axes, labels that keep clear of each other,
// and the app's font inside a saved picture.

export type G = d3.Selection<SVGGElement, unknown, null, undefined>;

/** Smallest text in a chart, px */
export const CHART_TEXT = 12;

/** Axis numbers in the app's font on quiet lines. `line` false leaves only the numbers, where the grid already shows the level. */
export function styleAxis(g: G, { color = CHART.label, line = true }: { color?: string; line?: boolean } = {}) {
  g.attr('font-family', null).attr('font-size', CHART_TEXT); // d3 writes its own font on the group
  g.selectAll('text').attr('fill', color).style('font-variant-numeric', 'tabular-nums');
  g.selectAll('.tick line').attr('stroke', line ? CHART.axis : 'none');
  g.select('.domain').attr('stroke', line ? CHART.axis : 'none');
}

/** Grid lines for an axis already scaled, along the full panel. */
export function gridLines(g: G, dir: 'x' | 'y', scale: d3.ScaleLinear<number, number>, ticks: number, length: number) {
  g.append('g').selectAll('line').data(scale.ticks(ticks)).join('line')
    .attr(dir === 'y' ? 'x1' : 'y1', 0).attr(dir === 'y' ? 'x2' : 'y2', length)
    .attr(dir === 'y' ? 'y1' : 'x1', d => scale(d)).attr(dir === 'y' ? 'y2' : 'x2', d => scale(d))
    .attr('stroke', CHART.grid);
}

type Anchor = 'start' | 'middle' | 'end';
export interface Spot { x: number; y: number; anchor?: Anchor }

/**
 * Writes labels that never cover each other. Give the places in order of
 * preference; a label with no free place is left out, unless `must` is set.
 * Place the important ones first. Bounds are in the coordinates of `g`.
 */
export function labeller(g: G, bounds: { left: number; right: number }) {
  const taken: { x: number; y: number; w: number; h: number }[] = [];
  return (text: string, spots: Spot[], { color = CHART.label as string, bold = false, must = false } = {}) => {
    const t = g.append('text').attr('fill', color).attr('font-size', CHART_TEXT).attr('font-weight', bold ? 700 : null)
      .attr('paint-order', 'stroke').attr('stroke', '#fff').attr('stroke-width', 3.5).attr('stroke-linejoin', 'round').text(text);
    const at = (s: Spot) => {
      t.attr('x', s.x).attr('y', s.y).attr('text-anchor', s.anchor ?? 'start');
      const b = (t.node() as SVGTextElement).getBBox();
      return { x: b.x - 2, y: b.y, w: b.width + 4, h: b.height };
    };
    const free = (b: ReturnType<typeof at>) => b.x >= bounds.left && b.x + b.w <= bounds.right
      && !taken.some(o => b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
    for (const s of spots) {
      const b = at(s);
      if (free(b)) { taken.push(b); return true; }
    }
    if (must && spots.length) { taken.push(at(spots[0])); return true; }
    t.remove();
    return false;
  };
}

/** A picture made from an SVG cannot use the page's fonts, so the font travels inside it. */
export async function embeddedFont(): Promise<string> {
  try {
    const blob = await (await fetch(overpass)).blob();
    const url = await new Promise<string>((done, fail) => {
      const r = new FileReader();
      r.onload = () => done(r.result as string);
      r.onerror = () => fail(r.error);
      r.readAsDataURL(blob);
    });
    return `@font-face{font-family:'Overpass Variable';font-weight:100 900;src:url(${url}) format('woff2')}`;
  } catch {
    return ''; // offline: the picture falls back to a system font
  }
}
