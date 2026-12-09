import { useCallback, useEffect, useRef } from 'react';
import * as d3 from 'd3';
import { evalPoly, evaluateCurve, type CurveSet, type GuaranteeAlso, type PumpTestGuarantee, type PumpTestPoint, type PumpTestResult } from '@magnum-opus/shared';
import { chartWidth, useRedrawForPrint } from '../lib/printChart';
import { useUnits } from '../lib/units';

type Pt = [number, number];

// The printable sheet's palette, matching the system chart.
const C = {
  axis: '#a1a1aa', grid: '#e4e4e7', tick: '#52525b', published: '#2563eb', band: '#2563eb',
  test: '#ea580c', raw: '#a1a1aa', cross: '#dc2626', halo: '#ffffff',
};
const HEAD_H = 300;
const LOWER_H = 150;
const GAP = 26;

interface Props {
  /** The published curves of the pump at its trim and rated speed */
  curves: CurveSet;
  guarantee: PumpTestGuarantee;
  also: GuaranteeAlso;
  result: PumpTestResult;
  /** The readings as measured, drawn faintly where a speed correction moved them */
  raw: PumpTestPoint[];
}

/**
 * The test over the published curve: head against flow with the grade's
 * tolerance band and the tolerance cross at the guarantee point, and
 * efficiency (or power, when that is guaranteed) underneath.
 */
export function TestChart({ curves, guarantee, also, result, raw }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const u = useUnits();
  const lower: 'power' | 'efficiency' = also === 'power' ? 'power' : 'efficiency';

  const draw = useCallback(() => {
    if (!svgRef.current || !containerRef.current) return;
    const width = chartWidth(containerRef.current);
    const narrow = width < 520;
    const M = narrow ? { top: 12, right: 14, bottom: 44, left: 44 } : { top: 12, right: 22, bottom: 46, left: 60 };
    if (width < M.left + M.right + 40) return;
    const innerW = width - M.left - M.right;
    const height = M.top + HEAD_H + GAP + LOWER_H + M.bottom;
    const grade = result.grade;
    const pts = result.corrected;

    const lo = curves.HQ.valid_q_min, hi = curves.HQ.valid_q_max;
    const sample = (f: (q: number) => number): Pt[] => Array.from({ length: 81 }, (_, i) => {
      const q = lo + ((hi - lo) * i) / 80;
      return [q, f(q)] as Pt;
    });
    const pubHead = sample(q => evaluateCurve(curves.HQ, q));
    const pubLower = sample(q => evaluateCurve(lower === 'power' ? curves.PQ : curves.EQ, q));
    const lowerOf = (p: PumpTestPoint) => (lower === 'power' ? p.power_kw : p.efficiency_pct);

    const qMax = Math.max(hi, d3.max(pts, p => p.flow_m3h) ?? 0, guarantee.flow_m3h * (1 + grade.flow[1])) * 1.04;
    const hMax = Math.max(d3.max(pubHead, d => d[1]) ?? 1, d3.max(pts, p => p.head_m) ?? 0) * (1 + Math.max(grade.head[1], 0.04)) * 1.02;
    const lowMax = Math.max(d3.max(pubLower, d => d[1]) ?? 1, d3.max(pts, p => lowerOf(p) ?? 0) ?? 0) * 1.12;
    const lq = lower === 'power' ? 'power' : null;

    const x = d3.scaleLinear().domain([0, u.to(qMax, 'flow')]).range([0, innerW]).nice();
    // A flat curve would be squeezed against the top of a chart that starts at zero, hiding the band
    const hLow = Math.min(d3.min(pubHead, d => d[1]) ?? 0, d3.min(pts, p => p.head_m) ?? Infinity, guarantee.head_m) * (1 + Math.min(grade.head[0], -0.04));
    const hMin = hLow > hMax * 0.4 ? hLow * 0.92 : 0;
    const y = d3.scaleLinear().domain([u.to(hMin, 'head'), u.to(hMax, 'head')]).range([HEAD_H, 0]).nice();
    const y2 = d3.scaleLinear().domain([0, lq ? u.to(lowMax, lq) : Math.min(lowMax, 100)]).range([LOWER_H, 0]).nice();
    const X = (q: number) => x(u.to(q, 'flow'));
    const Y = (h: number) => y(u.to(h, 'head'));
    const Y2 = (v: number) => y2(lq ? u.to(v, lq) : v);

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', height).attr('viewBox', `0 0 ${width} ${height}`);
    const styleAxis = (s: d3.Selection<SVGGElement, unknown, null, undefined>) => {
      s.select('.domain').attr('stroke', C.axis);
      s.selectAll('line').attr('stroke', C.axis);
      s.selectAll('text').attr('fill', C.tick).attr('font-size', 11);
    };
    const ticks = narrow ? 5 : 8;
    const panel = (top: number, h: number, scale: d3.ScaleLinear<number, number>, title: string, id: string, yTicks: number) => {
      const g = svg.append('g').attr('transform', `translate(${M.left},${top})`);
      g.append('clipPath').attr('id', id).append('rect').attr('width', innerW).attr('height', h);
      g.append('g').call(d3.axisLeft(scale).ticks(yTicks).tickSize(-innerW).tickFormat(() => ''))
        .call(s => { s.select('.domain').remove(); s.selectAll('line').attr('stroke', C.grid); });
      g.append('g').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(ticks).tickSize(-h).tickFormat(() => ''))
        .call(s => { s.select('.domain').remove(); s.selectAll('line').attr('stroke', C.grid); });
      g.append('g').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(ticks)).call(styleAxis);
      g.append('g').call(d3.axisLeft(scale).ticks(yTicks)).call(styleAxis);
      g.append('text').attr('transform', 'rotate(-90)').attr('x', -h / 2).attr('y', narrow ? -32 : -44).attr('text-anchor', 'middle')
        .attr('fill', C.tick).attr('font-size', 11).text(title);
      return { g, plot: g.append('g').attr('clip-path', `url(#${id})`) };
    };

    // --- Head ---
    const head = panel(M.top, HEAD_H, y, `Head (${u.label('head')})`, 'test-chart-head', 6);
    const line = d3.line<Pt>().x(d => X(d[0])).y(d => Y(d[1]));
    const band = d3.area<Pt>().x(d => X(d[0])).y0(d => Y(d[1] * (1 + grade.head[0]))).y1(d => Y(d[1] * (1 + grade.head[1])));
    head.plot.append('path').datum(pubHead).attr('d', band).attr('fill', C.band).attr('opacity', 0.1);
    head.plot.append('path').datum(pubHead).attr('d', line).attr('fill', 'none').attr('stroke', C.published).attr('stroke-width', 2);

    // The curve through the corrected readings
    if (result.curves) {
      const c = result.curves;
      const fit: Pt[] = Array.from({ length: 61 }, (_, i) => {
        const q = c.qMin + ((c.qMax - c.qMin) * i) / 60;
        return [q, evalPoly(c.head, q)] as Pt;
      });
      head.plot.append('path').datum(fit).attr('d', line).attr('fill', 'none').attr('stroke', C.test).attr('stroke-width', 1.5).attr('stroke-dasharray', '5,3');
    }
    // As measured, where the speed correction moved the reading
    raw.forEach(p => {
      if (!p.speed_rpm || Math.abs(p.speed_rpm / result.corrected[0].speed_rpm! - 1) < 0.0005) return;
      head.plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y(p.head_m)).attr('r', 3).attr('fill', C.halo).attr('stroke', C.raw).attr('stroke-width', 1.25);
    });
    pts.forEach(p => {
      head.plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y(p.head_m)).attr('r', 4).attr('fill', C.test).attr('stroke', C.halo).attr('stroke-width', 1.25);
    });

    // The tolerance cross through the guarantee point
    const gx = X(guarantee.flow_m3h), gy = Y(guarantee.head_m);
    const x0 = X(guarantee.flow_m3h * (1 + grade.flow[0])), x1 = X(guarantee.flow_m3h * (1 + grade.flow[1]));
    const y0 = Y(guarantee.head_m * (1 + grade.head[0])), y1 = Y(guarantee.head_m * (1 + grade.head[1]));
    const cap = 4;
    head.plot.append('path')
      .attr('d', `M${x0},${gy}H${x1}M${gx},${y0}V${y1}M${x0},${gy - cap}V${gy + cap}M${x1},${gy - cap}V${gy + cap}M${gx - cap},${y0}H${gx + cap}M${gx - cap},${y1}H${gx + cap}`)
      .attr('stroke', C.cross).attr('stroke-width', 1.75).attr('fill', 'none');
    head.plot.append('circle').attr('cx', gx).attr('cy', gy).attr('r', 2.5).attr('fill', C.cross);

    // --- Efficiency or power ---
    const low = panel(M.top + HEAD_H + GAP, LOWER_H, y2, lower === 'power' ? `Power (${u.label('power')})` : 'Efficiency (%)', 'test-chart-lower', 4);
    const line2 = d3.line<Pt>().x(d => X(d[0])).y(d => Y2(d[1])).defined(d => d[1] >= 0);
    low.plot.append('path').datum(pubLower).attr('d', line2).attr('fill', 'none').attr('stroke', C.published).attr('stroke-width', 2);
    pts.forEach(p => {
      const v = lowerOf(p);
      if (v == null || (lower === 'efficiency' && p.flow_m3h <= 0)) return;
      low.plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y2(v)).attr('r', 3.5).attr('fill', C.test).attr('stroke', C.halo).attr('stroke-width', 1.25);
    });
    // The limit at the guarantee point: least efficiency, or most power
    const gv = lower === 'power' ? guarantee.power_kw : guarantee.efficiency_pct;
    if (gv != null && also !== 'none') {
      const limit = gv * (1 + (lower === 'power' ? grade.power : grade.efficiency));
      const a = Y2(gv), b = Y2(limit);
      low.plot.append('path').attr('d', `M${gx},${a}V${b}M${gx - cap},${b}H${gx + cap}`).attr('stroke', C.cross).attr('stroke-width', 1.75).attr('fill', 'none');
      low.plot.append('circle').attr('cx', gx).attr('cy', a).attr('r', 2.5).attr('fill', C.cross);
    }
    low.g.append('text').attr('x', innerW / 2).attr('y', LOWER_H + 36).attr('text-anchor', 'middle').attr('fill', C.tick).attr('font-size', 11)
      .text(`Flow (${u.label('flow')})`);
  }, [curves, guarantee, also, lower, result, raw, u]);

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [draw]);
  useRedrawForPrint(draw);

  const moved = raw.some(p => p.speed_rpm && Math.abs(p.speed_rpm / (result.corrected[0]?.speed_rpm ?? p.speed_rpm) - 1) >= 0.0005);
  const summary = `Test readings over the published curve with the grade ${result.grade.code} tolerance band. `
    + (result.pass == null ? 'No verdict yet.' : result.pass ? 'The test is within the tolerances.' : 'The test is outside the tolerances.');

  return (
    <div>
      <div ref={containerRef} className="w-full">
        <svg ref={svgRef} role="img" aria-label={summary} className="block print:w-full print:h-auto" />
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600">
        <li className="flex items-center gap-1.5">
          <svg width="20" height="10" aria-hidden="true"><rect x="0" y="1" width="20" height="8" fill={C.band} opacity="0.12" /><line x1="0" y1="5" x2="20" y2="5" stroke={C.published} strokeWidth="2" /></svg>
          Published curve, with the grade {result.grade.code} head band
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4" fill={C.test} /></svg>
          Test reading{moved ? ', at the rated speed' : ''}
        </li>
        {moved && (
          <li className="flex items-center gap-1.5">
            <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="3.5" fill="#fff" stroke={C.raw} strokeWidth="1.25" /></svg>
            As measured
          </li>
        )}
        {result.curves && (
          <li className="flex items-center gap-1.5">
            <svg width="20" height="8" aria-hidden="true"><line x1="0" y1="4" x2="20" y2="4" stroke={C.test} strokeWidth="1.5" strokeDasharray="5,3" /></svg>
            Curve through the test
          </li>
        )}
        <li className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true"><path d="M1,7H13M7,1V13" stroke={C.cross} strokeWidth="1.75" /></svg>
          Guarantee point and its tolerances
        </li>
      </ul>
    </div>
  );
}
