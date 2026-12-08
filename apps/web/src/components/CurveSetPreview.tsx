import { useRef, useEffect, useCallback, useMemo } from 'react';
import * as d3 from 'd3';
import { useUnits, type Quantity } from '../lib/units';
import { evaluatePolynomial } from '@magnum-opus/shared';

/** The fields of a stored curve this preview needs. */
export interface PreviewCurve {
  curveType: string;
  representation: string;
  coefficients?: number[] | null;
  validQMin?: number | string | null;
  validQMax?: number | string | null;
  yUnit?: string | null;
}

type Pt = [number, number];

/** A measured point drawn over a curve, in metric. */
export interface PreviewMarker { q: number; v: number; kind?: 'off' | 'pin' }

const COLORS: Record<string, string> = { HQ: '#3b82f6', EQ: '#4ade80', PQ: '#a78bfa', NPSHR: '#f472b6' };
const LABELS: Record<string, string> = { HQ: 'Head', EQ: 'Efficiency', PQ: 'Power', NPSHR: 'NPSHr' };
const UNITS: Record<string, string> = { HQ: 'm', EQ: '%', PQ: 'kW', NPSHR: 'm' };
const QUANTITY: Record<string, Quantity> = { HQ: 'head', PQ: 'power', NPSHR: 'head' };

const AXIS = '#3f3f46';
const GRID = '#27272a';
const TICK = '#a1a1aa';

interface Series {
  type: string; color: string; unit: string; points: Pt[];
  /** Display value per stored (metric) value; the polynomial itself stays metric. */
  ky: number;
  coefficients: number[]; qMin: number; qMax: number;
}

/**
 * Preview of every curve in a curve set. Each quantity gets its own axis and
 * units: head and efficiency share the top panel (left and right axes), power
 * and NPSHr each get a panel underneath on the same flow axis. Sized from its
 * container, so it stays readable from phone width up.
 */
export function CurveSetPreview({ curves, markers, onMarkerDrag }: {
  curves: PreviewCurve[];
  /** Measured points to draw over a curve, by curve type. */
  markers?: Record<string, PreviewMarker[]>;
  /** When given, points can be dragged up and down; called with the new metric value while dragging. */
  onMarkerDrag?: (curveType: string, index: number, value: number) => void;
}) {
  const dragCb = useRef(onMarkerDrag);
  dragCb.current = onMarkerDrag;
  const canDrag = !!onMarkerDrag;
  // The axis of the curve being dragged is held still so the point stays under the pointer.
  const dragAxis = useRef<{ type: string; domain: [number, number] } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);

  const u = useUnits();
  const kx = u.factor('flow');
  const flowUnit = u.label('flow');
  const series = useMemo<Series[]>(() => {
    const out: Series[] = [];
    for (const c of curves) {
      if (c.representation !== 'polynomial' || !c.coefficients || c.validQMin == null || c.validQMax == null) continue;
      const qMinMetric = Number(c.validQMin), qMaxMetric = Number(c.validQMax);
      if (!(qMaxMetric > qMinMetric)) continue;
      // Stored curves are metric. Convert for display unless the curve carries its own non-default unit.
      const quantity = QUANTITY[c.curveType];
      const standard = !c.yUnit || c.yUnit === UNITS[c.curveType];
      const ky = quantity && standard ? u.factor(quantity) : 1;
      const qMin = qMinMetric * kx, qMax = qMaxMetric * kx;
      const points: Pt[] = [];
      const steps = 160;
      for (let i = 0; i <= steps; i++) {
        const q = qMinMetric + ((qMaxMetric - qMinMetric) * i) / steps;
        const v = evaluatePolynomial(c.coefficients, q);
        if (isFinite(v)) points.push([q * kx, v * ky]);
      }
      if (points.length > 1) {
        out.push({
          type: c.curveType, color: COLORS[c.curveType] || '#a1a1aa', unit: quantity && standard ? u.label(quantity) : c.yUnit || UNITS[c.curveType] || '', ky,
          points, coefficients: c.coefficients, qMin, qMax,
        });
      }
    }
    // Always head, efficiency, power, NPSH, whatever order the curves were saved in.
    const rank = (t: string) => { const i = ['HQ', 'EQ', 'PQ', 'NPSHR'].indexOf(t); return i < 0 ? 9 : i; };
    return out.sort((a, b) => rank(a.type) - rank(b.type));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curves, u.system]);

  const draw = useCallback(() => {
    if (!svgRef.current || !containerRef.current || series.length === 0) return;
    const width = containerRef.current.clientWidth;
    const narrow = width < 480;
    const margin = narrow ? { top: 20, right: 34, bottom: 34, left: 36 } : { top: 22, right: 52, bottom: 36, left: 52 };
    const innerW = width - margin.left - margin.right;
    if (innerW < 60) return;

    const hq = series.find(s => s.type === 'HQ');
    const eq = series.find(s => s.type === 'EQ');
    const pq = series.find(s => s.type === 'PQ');
    const npsh = series.find(s => s.type === 'NPSHR');
    const others = series.filter(s => !['HQ', 'EQ', 'PQ', 'NPSHR'].includes(s.type));

    // Panels, top to bottom. The top panel exists if there is head or efficiency.
    type Panel = { h: number; left?: Series; right?: Series };
    const panels: Panel[] = [];
    if (hq || eq) panels.push({ h: narrow ? 200 : 240, left: hq ?? eq, right: hq ? eq : undefined });
    for (const s of [pq, npsh, ...others]) if (s) panels.push({ h: narrow ? 90 : 110, left: s });
    const gap = 22;
    const height = margin.top + panels.reduce((a, p) => a + p.h, 0) + gap * (panels.length - 1) + margin.bottom;

    const marks = (s: Series): Pt[] => (markers?.[s.type] ?? []).map(m => [m.q * kx, m.v * s.ky] as Pt);
    const qHi = Math.max(d3.max(series, s => s.qMax) ?? 1, d3.max(series, s => d3.max(marks(s), m => m[0]) ?? 0) ?? 0);
    const x = d3.scaleLinear().domain([0, qHi * 1.04]).range([0, innerW]);
    // Roughly one flow label per 56 px, so labels never run together.
    const xTicks = Math.max(2, Math.min(8, Math.floor(innerW / 56)));

    const svg = d3.select(svgRef.current);
    svg.attr('width', width).attr('height', height);
    svg.selectAll('*').remove();
    const uid = `csp-${Math.random().toString(36).slice(2, 8)}`;
    const defs = svg.append('defs');

    const style = (sel: d3.Selection<SVGGElement, unknown, null, undefined>, color = TICK) => {
      sel.selectAll('text').attr('fill', color).style('font-size', '10px');
      sel.selectAll('line').attr('stroke', AXIS);
      sel.select('.domain').attr('stroke', AXIS);
    };
    const scaleFor = (s: Series, h: number) => {
      // Efficiency is always shown on 0-100 %; everything else from 0 to just above its peak.
      const hi = s.type === 'EQ' ? 100 : Math.max(d3.max(s.points, p => p[1]) ?? 1, d3.max(marks(s), m => m[1]) ?? 0) * 1.12;
      if (dragAxis.current?.type === s.type) return d3.scaleLinear().domain(dragAxis.current.domain).range([h, 0]);
      const sc = d3.scaleLinear().domain([0, hi > 0 ? hi : 1]).range([h, 0]);
      return s.type === 'EQ' ? sc : sc.nice();
    };

    const drawn: { s: Series; y: d3.ScaleLinear<number, number>; top: number }[] = [];
    let top = margin.top;
    panels.forEach((p, i) => {
      const last = i === panels.length - 1;
      defs.append('clipPath').attr('id', `${uid}-${i}`).append('rect').attr('width', innerW).attr('height', p.h);
      const g = svg.append('g').attr('transform', `translate(${margin.left},${top})`);
      const plot = g.append('g').attr('clip-path', `url(#${uid}-${i})`);
      const yTicks = p.h > 150 ? 5 : 3;

      const yL = p.left ? scaleFor(p.left, p.h) : null;
      const yR = p.right ? scaleFor(p.right, p.h) : null;
      const gridScale = yL ?? yR!;
      plot.append('g').selectAll('line').data(gridScale.ticks(yTicks)).join('line')
        .attr('x1', 0).attr('x2', innerW).attr('y1', d => gridScale(d)).attr('y2', d => gridScale(d)).attr('stroke', GRID);
      plot.append('g').selectAll('line').data(x.ticks(xTicks)).join('line')
        .attr('x1', d => x(d)).attr('x2', d => x(d)).attr('y1', 0).attr('y2', p.h).attr('stroke', GRID);

      g.append('g').attr('transform', `translate(0,${p.h})`)
        .call(last ? d3.axisBottom(x).ticks(xTicks) : d3.axisBottom(x).ticks(xTicks).tickFormat(() => ''))
        .call(s => style(s));

      const line = (y: d3.ScaleLinear<number, number>) =>
        d3.line<Pt>().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveMonotoneX);

      if (p.left && yL) {
        g.append('g').call(d3.axisLeft(yL).ticks(yTicks)).call(s => style(s, p.left!.color));
        // Unit caption above the axis instead of a rotated title, to save width.
        g.append('text').attr('x', -margin.left + 2).attr('y', -9).attr('fill', p.left.color)
          .style('font-size', '10px').text(`${LABELS[p.left.type] || p.left.type} (${p.left.unit})`);
      }
      if (p.right && yR) {
        g.append('g').attr('transform', `translate(${innerW},0)`)
          .call(d3.axisRight(yR).ticks(yTicks)).call(s => style(s, p.right!.color));
        g.append('text').attr('x', innerW + margin.right - 2).attr('y', -9).attr('text-anchor', 'end')
          .attr('fill', p.right.color).style('font-size', '10px')
          .text(`${LABELS[p.right.type] || p.right.type} (${p.right.unit})`);
        plot.append('path').datum(p.right.points).attr('d', line(yR))
          .attr('fill', 'none').attr('stroke', p.right.color).attr('stroke-width', 1.75).attr('stroke-dasharray', '6,3');
        drawn.push({ s: p.right, y: yR, top });
      }
      if (p.left && yL) {
        plot.append('path').datum(p.left.points).attr('d', line(yL))
          .attr('fill', 'none').attr('stroke', p.left.color).attr('stroke-width', 2.25);
        drawn.push({ s: p.left, y: yL, top });
      }
      top += p.h + gap;
    });

    const plotBottom = top - gap;
    svg.append('text').attr('x', margin.left + innerW / 2).attr('y', plotBottom + 30)
      .attr('text-anchor', 'middle').attr('fill', '#71717a').style('font-size', '10px').text(`Flow (${flowUnit})`);

    // Crosshair with a readout of every curve at the pointer's flow
    const hover = svg.append('g').style('display', 'none').style('pointer-events', 'none');
    const vline = hover.append('line').attr('y1', margin.top).attr('y2', plotBottom)
      .attr('stroke', '#d4d4d8').attr('opacity', 0.5);
    const dots = drawn.map(d => hover.append('circle').attr('r', 3.5).attr('fill', d.s.color)
      .attr('stroke', '#09090b').attr('stroke-width', 1.5));
    const tip = d3.select(tipRef.current);
    const hide = () => { hover.style('display', 'none'); tip.style('display', 'none'); };

    svg.append('rect').attr('x', margin.left).attr('y', margin.top)
      .attr('width', innerW).attr('height', plotBottom - margin.top)
      .attr('fill', 'transparent').style('cursor', 'crosshair')
      .on('pointerleave', hide)
      .on('pointermove', (event: PointerEvent) => {
        const [mx] = d3.pointer(event, svgRef.current);
        const q = Math.max(0, Math.min(x.invert(mx - margin.left), qHi));
        const cx = margin.left + x(q);
        hover.style('display', null);
        vline.attr('x1', cx).attr('x2', cx);
        let rows = '';
        drawn.forEach((d, i) => {
          const inRange = q >= d.s.qMin && q <= d.s.qMax;
          const v = inRange ? evaluatePolynomial(d.s.coefficients, q / kx) * d.s.ky : NaN;
          const lo = d.y.domain()[0], hi = d.y.domain()[1];
          dots[i].attr('visibility', isFinite(v) && v >= lo && v <= hi ? 'visible' : 'hidden')
            .attr('cx', cx).attr('cy', d.top + d.y(isFinite(v) ? v : 0));
          if (isFinite(v)) {
            rows += `<div style="display:flex;justify-content:space-between;gap:14px"><span><span style="color:${d.s.color}">●</span> ${LABELS[d.s.type] || d.s.type}</span><span>${v.toFixed(v >= 100 ? 0 : 1)} ${d.s.unit}</span></div>`;
          }
        });
        tip.style('display', 'block').html(`<div style="color:#f4f4f5;margin-bottom:2px">${q.toFixed(0)} ${flowUnit}</div>${rows}`);
        const tw = tipRef.current?.offsetWidth ?? 150;
        tip.style('left', `${cx + 12 + tw > width ? Math.max(cx - 12 - tw, 0) : cx + 12}px`).style('top', `${margin.top + 6}px`);
      });

    // Measured points on top of everything, so they can be grabbed.
    for (const d of drawn) {
      const list = markers?.[d.s.type] ?? [];
      if (list.length === 0) continue;
      const layer = svg.append('g').attr('transform', `translate(${margin.left},${d.top})`);
      list.forEach((m, i) => {
        const cx = x(m.q * kx), cy = d.y(m.v * d.s.ky);
        const off = m.kind === 'off', pin = m.kind === 'pin';
        const dot = layer.append('g').attr('opacity', off ? 0.45 : 1);
        if (pin) {
          dot.append('rect').attr('x', cx - 4).attr('y', cy - 4).attr('width', 8).attr('height', 8)
            .attr('transform', `rotate(45 ${cx} ${cy})`).attr('fill', '#f4f4f5').attr('stroke', '#09090b').attr('stroke-width', 1);
        } else {
          dot.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 3.5)
            .attr('fill', '#09090b').attr('stroke', '#f4f4f5').attr('stroke-width', 1.5)
            .attr('stroke-dasharray', off ? '2,2' : null);
        }
        if (!canDrag) return;
        // A larger invisible target, easy to grab with a finger.
        dot.append('circle').attr('cx', cx).attr('cy', cy).attr('r', 13).attr('fill', 'transparent')
          .style('cursor', 'ns-resize').style('touch-action', 'none')
          .on('pointerdown', (event: PointerEvent) => {
            event.preventDefault();
            hide();
            const yScale = d.y.copy();
            dragAxis.current = { type: d.s.type, domain: yScale.domain() as [number, number] };
            const move = (ev: PointerEvent) => {
              const rect = svgRef.current?.getBoundingClientRect();
              if (!rect) return;
              const [lo, hi] = yScale.domain();
              const v = Math.max(lo, Math.min(yScale.invert(ev.clientY - rect.top - d.top), hi));
              dragCb.current?.(d.s.type, i, v / d.s.ky);
            };
            const up = () => {
              window.removeEventListener('pointermove', move);
              window.removeEventListener('pointerup', up);
              window.removeEventListener('pointercancel', up);
              dragAxis.current = null;
              drawRef.current();
            };
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', up);
            window.addEventListener('pointercancel', up);
          });
      });
    }
  }, [series, kx, flowUnit, markers, canDrag]);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    if (!containerRef.current) return;
    const obs = new ResizeObserver(() => draw());
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, [draw]);

  if (series.length === 0) return null;

  const summary = `Curve preview: ${series.map(s => `${LABELS[s.type] || s.type} in ${s.unit}`).join(', ')} against flow in ${flowUnit}.`;

  return (
    <div className="border border-zinc-700/30 rounded bg-zinc-800/20 mt-2 py-2">
      <div ref={containerRef} className="relative w-full">
        <svg ref={svgRef} className="block" role="img" aria-label={summary} />
        <div
          ref={tipRef}
          className="absolute hidden pointer-events-none min-w-[140px] px-2 py-1.5 rounded border border-zinc-700 bg-zinc-900/95 text-[11px] font-mono text-zinc-300 shadow-lg"
        />
      </div>
      <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 px-2 text-[11px] text-zinc-400">
        {series.map(s => (
          <span key={s.type} className="flex items-center gap-1.5 whitespace-nowrap">
            <svg width="18" height="6" aria-hidden="true">
              <line x1="0" x2="18" y1="3" y2="3" stroke={s.color} strokeWidth="2" strokeDasharray={s.type === 'EQ' ? '5,3' : undefined} />
            </svg>
            {LABELS[s.type] || s.type} ({s.unit})
          </span>
        ))}
      </div>
    </div>
  );
}
