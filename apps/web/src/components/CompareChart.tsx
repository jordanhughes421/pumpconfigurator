import { useCallback, useEffect, useRef, useState } from 'react';
import * as d3 from 'd3';
import { evaluateCurve, scaleCurveBySpeed, scaleCurveByTrim } from '@magnum-opus/shared';
import type { CurveCoefficients, CurveSet, PumpCandidate } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { useUnits } from '../lib/units';

export const COMPARE_COLORS = ['#3b82f6', '#f59e0b', '#a78bfa'];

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
    const margin = narrow ? { top: 22, right: 36, bottom: 38, left: 40 } : { top: 22, right: 48, bottom: 40, left: 52 };
    const height = narrow ? 280 : 340;
    const innerW = width - margin.left - margin.right;
    const innerH = height - margin.top - margin.bottom;
    const svg = d3.select(svgRef.current);
    svg.attr('width', width).attr('height', height);
    svg.selectAll('*').remove();
    if (innerW < 60) return;

    const series = candidates.map((c, i) => {
      const set = sets[c.pump_size_id];
      return set ? { color: COMPARE_COLORS[i % COMPARE_COLORS.length], hq: sample(set.HQ), eq: sample(set.EQ) } : null;
    }).filter((s): s is { color: string; hq: Pt[]; eq: Pt[] } => s !== null);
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
    const style = (sel: d3.Selection<SVGGElement, unknown, null, undefined>, color = '#a1a1aa') => {
      sel.selectAll('text').attr('fill', color).style('font-size', '10px');
      sel.selectAll('line').attr('stroke', '#3f3f46');
      sel.select('.domain').attr('stroke', '#3f3f46');
    };
    g.append('g').selectAll('line').data(yD.ticks(5)).join('line')
      .attr('x1', 0).attr('x2', innerW).attr('y1', d => yD(d)).attr('y2', d => yD(d)).attr('stroke', '#27272a');
    g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(xD).ticks(xTicks)).call(style);
    g.append('g').call(d3.axisLeft(yD).ticks(5)).call(style);
    g.append('g').attr('transform', `translate(${innerW},0)`).call(d3.axisRight(yE).ticks(5)).call(s => style(s, '#71717a'));
    g.append('text').attr('x', -margin.left + 2).attr('y', -9).attr('fill', '#a1a1aa').style('font-size', '10px')
      .text(`Head (${u.label('head')})`);
    g.append('text').attr('x', innerW + margin.right - 2).attr('y', -9).attr('text-anchor', 'end').attr('fill', '#71717a')
      .style('font-size', '10px').text('Efficiency (%)');
    g.append('text').attr('x', innerW / 2).attr('y', innerH + 32).attr('text-anchor', 'middle').attr('fill', '#71717a')
      .style('font-size', '10px').text(`Flow (${u.label('flow')})`);

    const plot = g.append('g').attr('clip-path', `url(#${clip})`);
    const line = (ys: d3.ScaleLinear<number, number>) =>
      d3.line<Pt>().x(d => x(d[0])).y(d => ys(d[1])).curve(d3.curveMonotoneX);
    for (const s of series) {
      plot.append('path').datum(s.eq).attr('d', line(yE)).attr('fill', 'none').attr('stroke', s.color)
        .attr('stroke-width', 1.25).attr('stroke-dasharray', '5,4').attr('opacity', 0.75);
      plot.append('path').datum(s.hq).attr('d', line(y)).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', 2.25);
    }
    // Duty point
    const dx = x(dutyFlow), dy = y(dutyHead);
    g.append('line').attr('x1', dx).attr('x2', dx).attr('y1', 0).attr('y2', innerH)
      .attr('stroke', '#ef4444').attr('stroke-dasharray', '3,3').attr('opacity', 0.5);
    g.append('line').attr('x1', dx - 7).attr('x2', dx + 7).attr('y1', dy).attr('y2', dy).attr('stroke', '#ef4444').attr('stroke-width', 2);
    g.append('line').attr('x1', dx).attr('x2', dx).attr('y1', dy - 7).attr('y2', dy + 7).attr('stroke', '#ef4444').attr('stroke-width', 2);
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
      <p className="mt-1 text-[11px] text-zinc-500">
        Solid lines are head, dashed lines are efficiency, each at the impeller trim proposed for the duty. The red cross is the duty point.
        {missing.length > 0 && ` No curve on file for ${missing.map(c => c.model_code).join(', ')}.`}
      </p>
    </div>
  );
}
