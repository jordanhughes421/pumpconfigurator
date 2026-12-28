import { useCallback, useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { evaluateCurve, scaleCurveBySpeed, scaleCurveByTrim } from '@magnum-opus/shared';
import type { CurveCoefficients, CurveSet, PumpCandidate } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { useUnits } from '../lib/units';
import { CHART } from '../lib/palette';
import { gridLines, labeller, styleAxis } from '../lib/chartStyle';

export const COMPARE_COLORS: readonly string[] = CHART.compare.slice(0, 3);

type Pt = [number, number];

function sample(curve: CurveCoefficients): Pt[] {
  const pts: Pt[] = [];
  const steps = 120;
  for (let i = 0; i <= steps; i++) {
    const q = Math.min(curve.valid_q_min + ((curve.valid_q_max - curve.valid_q_min) * i) / steps, curve.valid_q_max);
    const v = evaluateCurve(curve, q);
    if (!isNaN(v)) pts.push([q, v]);
  }
  return pts;
}

/**
 * Head (solid) and efficiency (dashed) for up to three candidates on one
 * plot, each at the trim and speed proposed for the duty point.
 */
export function CompareChart({ candidates, dutyFlow, dutyHead }: {
  candidates: PumpCandidate[]; dutyFlow: number; dutyHead: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const u = useUnits();
  const [sets, setSets] = useState<Record<string, CurveSet | null>>({});

  // Load and scale the curves of each candidate once.
  useEffect(() => {
    let cancelled = false;
    for (const c of candidates) {
      if (c.pump_size_id in sets) continue;
      apiGet<{ curves: { HQ: any; EQ: any; PQ: any; NPSHR: any }; speed_rpm: number; impeller_diameter_mm: number }>(
        `/api/curves/${c.pump_size_id}`,
      ).then(data => {
        let set: CurveSet = { speed_rpm: data.speed_rpm, impeller_diameter_mm: data.impeller_diameter_mm, ...data.curves };
        const trim = c.at_duty?.trim_mm;
        if (trim && trim !== set.impeller_diameter_mm && set.HQ.representation === 'polynomial') set = scaleCurveByTrim(set, trim);
        if (c.speed_rpm && c.speed_rpm !== set.speed_rpm) set = scaleCurveBySpeed(set, c.speed_rpm);
        if (!cancelled) setSets(prev => ({ ...prev, [c.pump_size_id]: set }));
      }).catch(() => { if (!cancelled) setSets(prev => ({ ...prev, [c.pump_size_id]: null })); });
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidates]);

  const draw = useCallback(() => {
    if (!svgRef.current || !containerRef.current) return;
    const width = containerRef.current.clientWidth;
    const narrow = width < 520;
    const margin = narrow ? { top: 30, right: 36, bottom: 44, left: 34 } : { top: 30, right: 40, bottom: 46, left: 44 };
    const height = narrow ? 300 : 380;
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;
    const svg = d3.select(svgRef.current);
    svg.attr('width', width).attr('height', height);
    svg.selectAll('*').remove();
    if (innerW < 60) return;

    const series = candidates.map((c, i) => {
      const set = sets[c.pump_size_id];
      return set ? { name: c.size_designation, color: COMPARE_COLORS[i % COMPARE_COLORS.length], hq: sample(set.HQ), eq: sample(set.EQ) } : null;
    }).filter((s): s is { name: string; color: string; hq: Pt[]; eq: Pt[] } => s !== null);
    if (series.length === 0) return;

    const kQ = u.factor('flow'), kH = u.factor('head');
    const qMax = Math.max(dutyFlow, ...series.map(s => d3.max(s.hq, p => p[0]) ?? 0)) * 1.05;
    const hMax = Math.max(dutyHead, ...series.map(s => d3.max(s.hq, p => p[1]) ?? 0)) * 1.1;
    // Display-unit scales for the axes; metric scales (same pixels) for drawing.
    const xD = d3.scaleLinear().domain([0, qMax * kQ]).range([0, innerW]);
    const yD = d3.scaleLinear().domain([0, hMax * kH]).range([innerH, 0]).nice();
    const x = d3.scaleLinear().domain(xD.domain().map(v => v / kQ)).range([0, innerW]);
    const y = d3.scaleLinear().domain(yD.domain().map(v => v / kH)).range([innerH, 0]);
    const yE = d3.scaleLinear().domain([0, 100]).range([innerH, 0]);

    const clip = `cmp-${Math.random().toString(36).slice(2, 8)}`;
    svg.append('defs').append('clipPath').attr('id', clip).append('rect').attr('width', innerW).attr('height', innerH);
    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);
    const xTicks = Math.max(3, Math.min(8, Math.floor(innerW / 64)));
    gridLines(g, 'y', yD, 5, innerW);
    gridLines(g, 'x', xD, xTicks, innerH);
    g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(xD).ticks(xTicks).tickSize(4).tickSizeOuter(0)).call(s => styleAxis(s));
    g.append('g').call(d3.axisLeft(yD).ticks(5).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { line: false }));
    g.append('g').attr('transform', `translate(${innerW},0)`).call(d3.axisRight(yE).ticks(5).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { line: false }));
    const title = (text: string, tx: number, ty: number, anchor: string) => g.append('text').attr('x', tx).attr('y', ty)
      .attr('text-anchor', anchor).attr('fill', CHART.ink).attr('font-size', 13).attr('font-weight', 600).text(text);
    title(`Head (${u.label('head')})`, -margin.left, -14, 'start');
    title('Efficiency (%)', innerW + margin.right, -14, 'end');
    title(`Flow (${u.label('flow')})`, innerW / 2, innerH + 38, 'middle');

    const plot = g.append('g').attr('clip-path', `url(#${clip})`);
    const line = (ys: d3.ScaleLinear<number, number>) =>
      d3.line<Pt>().x(d => x(d[0])).y(d => ys(d[1])).curve(d3.curveMonotoneX);
    for (const s of series) {
      plot.append('path').datum(s.eq).attr('d', line(yE)).attr('fill', 'none').attr('stroke', s.color)
        .attr('stroke-width', 1.5).attr('stroke-dasharray', '6,4').attr('opacity', 0.85);
      plot.append('path').datum(s.hq).attr('d', line(y)).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', 3);
    }
    // Duty point
    const dx = x(dutyFlow), dy = y(dutyHead);
    g.append('line').attr('x1', dx).attr('x2', dx).attr('y1', dy).attr('y2', innerH)
      .attr('stroke', CHART.duty).attr('stroke-dasharray', '3,3').attr('opacity', 0.7);
    const cross = `M${dx - 9},${dy}H${dx + 9}M${dx},${dy - 9}V${dy + 9}`;
    g.append('path').attr('d', cross).attr('stroke', '#fff').attr('stroke-width', 5.5);
    g.append('path').attr('d', cross).attr('stroke', CHART.duty).attr('stroke-width', 2.5);
    // Each head curve is named where it starts, so the pumps can be told apart without color
    const label = labeller(g.append('g'), { left: 0, right: innerW });
    for (const s of series) {
      const [q, h] = s.hq[0] ?? [0, 0], at = y(h);
      label(s.name, [-9, 18, -24, 33, 48].map(d => ({ x: x(q) + 6, y: at + d })), { color: s.color, bold: true, must: true });
    }
  }, [candidates, sets, dutyFlow, dutyHead, u.system]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    if (!containerRef.current) return;
    const obs = new ResizeObserver(() => draw());
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, [draw]);

  const missing = candidates.filter(c => sets[c.pump_size_id] === null);
  return (
    <div ref={containerRef} className="w-full">
      <svg
        ref={svgRef}
        className="block"
        role="img"
        aria-label={`Head and efficiency curves for ${candidates.map(c => c.model_code).join(', ')} with the duty point marked.`}
      />
      <p className="mt-1 text-xs text-ink-muted">
        Solid lines are head, dashed lines are efficiency, each at the impeller trim proposed for the duty. The red cross is the duty point.
        {missing.length > 0 && ` No curve on file for ${missing.map(c => c.model_code).join(', ')}.`}
      </p>
    </div>
  );
}
