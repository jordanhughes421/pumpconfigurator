import { useCallback, useEffect, useRef } from 'react';
import { chartWidth, useRedrawForPrint } from '../lib/printChart';
import * as d3 from 'd3';
import {
  bankCurvePoints, frictionCoefficient, speedSteps, systemDesignFlow, systemDesignHead, systemHead,
  type CurveSet, type SystemInputs, type SystemPoint,
} from '@magnum-opus/shared';
import { useUnits } from '../lib/units';
import { drawIn } from '../lib/motion';

type Pt = [number, number];

// The printable sheet's palette, matching the light H-Q chart.
const C = {
  axis: '#a1a1aa', grid: '#e4e4e7', tick: '#52525b',
  pump: '#2563eb', fewer: '#93c5fd', speed: '#64748b', system: '#f97316', design: '#dc2626', halo: '#ffffff',
};
const HEIGHT = 380;

interface Props {
  /** One pump at its trim and full speed */
  curves: CurveSet;
  system: SystemInputs;
  /** Duty flow of one pump, metric */
  dutyFlow: number;
  /** Operating points to mark: one per number of pumps running */
  stagingPoints: SystemPoint[];
  /** Operating points at reduced speed, all pumps running */
  speedPoints: SystemPoint[];
}

/**
 * Head against total flow: the system curve, the combined curve for each number of
 * pumps running, reduced speed curves, and where they meet.
 */
export function SystemChart({ curves, system, dutyFlow, stagingPoints, speedPoints }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const u = useUnits();
  const firstDrawn = useRef<number | null>(null);

  const draw = useCallback(() => {
    if (!svgRef.current || !containerRef.current) return;
    const width = chartWidth(containerRef.current);
    const narrow = width < 520;
    const M = narrow ? { top: 14, right: 16, bottom: 44, left: 44 } : { top: 14, right: 24, bottom: 46, left: 60 };
    if (width < M.left + M.right + 40) return;
    const elapsed = performance.now() - (firstDrawn.current ??= performance.now());
    const innerW = width - M.left - M.right;
    const innerH = HEIGHT - M.top - M.bottom;

    const k = frictionCoefficient(system, dutyFlow);
    const designQ = systemDesignFlow(system, dutyFlow);
    const designH = systemDesignHead(system);
    const multi = system.arrangement !== 'single';

    const banks: { running: number; pts: Pt[] }[] = [];
    for (let n = 1; n <= system.pumps; n++) {
      banks.push({ running: n, pts: bankCurvePoints(curves, { running: n, arrangement: system.arrangement, speedRatio: 1 }) });
    }
    const slow = system.variableSpeed
      ? speedSteps(system.minSpeedPct).filter(p => p < 100).map(pct => ({
        pct, pts: bankCurvePoints(curves, { running: system.pumps, arrangement: system.arrangement, speedRatio: pct / 100 }),
      }))
      : [];

    const all = banks[banks.length - 1].pts;
    const qMax = Math.max(d3.max(all, d => d[0]) ?? 1, designQ * 1.1);
    const sysPts: Pt[] = [];
    for (let i = 0; i <= 100; i++) {
      const q = (qMax * i) / 100;
      sysPts.push([q, systemHead(system.staticHeadM, k, q)]);
    }
    const top = Math.max(d3.max(all, d => d[1]) ?? 1, designH) * 1.08;
    const hMax = top;

    const x = d3.scaleLinear().domain([0, u.to(qMax, 'flow')]).range([0, innerW]).nice();
    const y = d3.scaleLinear().domain([0, u.to(hMax, 'head')]).range([innerH, 0]).nice();
    const X = (q: number) => x(u.to(q, 'flow'));
    const Y = (h: number) => y(u.to(h, 'head'));
    const line = d3.line<Pt>().x(d => X(d[0])).y(d => Y(d[1])).defined(d => u.to(d[1], 'head') <= y.domain()[1] && d[1] >= 0);

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();
    svg.attr('width', width).attr('height', HEIGHT).attr('viewBox', `0 0 ${width} ${HEIGHT}`);
    const g = svg.append('g').attr('transform', `translate(${M.left},${M.top})`);
    g.append('clipPath').attr('id', 'system-chart-clip').append('rect').attr('width', innerW).attr('height', innerH);

    // Grid and axes
    const ticks = narrow ? 5 : 8;
    g.append('g').call(d3.axisLeft(y).ticks(6).tickSize(-innerW).tickFormat(() => ''))
      .call(s => { s.select('.domain').remove(); s.selectAll('line').attr('stroke', C.grid); });
    g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).ticks(ticks).tickSize(-innerH).tickFormat(() => ''))
      .call(s => { s.select('.domain').remove(); s.selectAll('line').attr('stroke', C.grid); });
    const styleAxis = (s: d3.Selection<SVGGElement, unknown, null, undefined>) => {
      s.select('.domain').attr('stroke', C.axis);
      s.selectAll('line').attr('stroke', C.axis);
      s.selectAll('text').attr('fill', C.tick).attr('font-size', 11);
    };
    g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).ticks(ticks)).call(styleAxis);
    g.append('g').call(d3.axisLeft(y).ticks(6)).call(styleAxis);
    g.append('text').attr('x', innerW / 2).attr('y', innerH + 36).attr('text-anchor', 'middle').attr('fill', C.tick).attr('font-size', 11)
      .text(`${multi && system.arrangement === 'parallel' ? 'Total flow' : 'Flow'} (${u.label('flow')})`);
    g.append('text').attr('transform', 'rotate(-90)').attr('x', -innerH / 2).attr('y', narrow ? -32 : -44).attr('text-anchor', 'middle')
      .attr('fill', C.tick).attr('font-size', 11).text(`Head (${u.label('head')})`);

    const plot = g.append('g').attr('clip-path', 'url(#system-chart-clip)');
    const label = (pt: Pt | undefined, text: string, color: string, anchor: 'start' | 'end' = 'end', dy = -6) => {
      if (!pt) return;
      g.append('text').attr('x', Math.min(X(pt[0]), innerW) + (anchor === 'end' ? -2 : 4)).attr('y', Math.max(Y(pt[1]) + dy, 10))
        .attr('text-anchor', anchor).attr('font-size', 10).attr('fill', color)
        .attr('paint-order', 'stroke').attr('stroke', C.halo).attr('stroke-width', 3).text(text);
    };

    // System curve, with the band of the static head variation
    if (system.staticRangeM > 0) {
      const band = d3.area<Pt>().x(d => X(d[0]))
        .y0(d => Y(Math.max(d[1] - system.staticRangeM, 0))).y1(d => Y(d[1] + system.staticRangeM));
      plot.append('path').datum(sysPts).attr('d', band).attr('fill', C.system).attr('opacity', 0.12);
    }
    plot.append('path').datum(sysPts).attr('d', line).attr('fill', 'none').attr('stroke', C.system)
      .attr('stroke-width', 1.75).attr('stroke-dasharray', '5,3');

    // Reduced speed curves, all pumps running
    for (const s of slow) {
      plot.append('path').datum(s.pts).attr('d', line).attr('fill', 'none').attr('stroke', C.speed).attr('stroke-width', 1).attr('opacity', 0.8);
      label(s.pts[0], `${s.pct}%`, C.speed, 'start', -4);
    }

    // Combined curve for each number of pumps running
    for (const b of banks) {
      const full = b.running === system.pumps;
      const path = plot.append('path').datum(b.pts).attr('d', line).attr('fill', 'none')
        .attr('stroke', full ? C.pump : C.fewer).attr('stroke-width', full ? 2.25 : 1.75);
      drawIn(path.node(), elapsed, (b.running - 1) * 120);
      if (multi) label(b.pts[b.pts.length - 1], `${b.running} pump${b.running === 1 ? '' : 's'}`, full ? C.pump : '#3b82f6', 'end', 13);
    }

    // Where the pumps meet the system
    for (const p of speedPoints) {
      plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y(p.head_m)).attr('r', 3.5)
        .attr('fill', C.halo).attr('stroke', C.system).attr('stroke-width', 1.5);
    }
    for (const p of stagingPoints) {
      plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y(p.head_m)).attr('r', 5)
        .attr('fill', C.system).attr('stroke', C.halo).attr('stroke-width', 1.5);
    }

    // The design point the system was sized for
    const dx = X(designQ);
    const dy = Y(designH);
    plot.append('path').attr('d', `M${dx - 6},${dy}H${dx + 6}M${dx},${dy - 6}V${dy + 6}`).attr('stroke', C.design).attr('stroke-width', 1.75);
  }, [curves, system, dutyFlow, stagingPoints, speedPoints, u]);

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [draw]);
  useRedrawForPrint(draw);

  const allRunning = stagingPoints.find(p => p.running === system.pumps);
  const summary = allRunning
    ? `System curve and pump curves. With ${system.pumps === 1 ? 'the pump' : `all ${system.pumps} pumps`} running the system settles at `
      + `${u.fmt(allRunning.flow_m3h, 'flow', 0)} and ${u.fmt(allRunning.head_m, 'head')}.`
    : 'System curve and pump curves. The pumps do not meet the system curve.';

  return (
    <div>
      <div ref={containerRef} className="w-full">
        <svg ref={svgRef} role="img" aria-label={summary} className="block print:w-full print:h-auto" />
      </div>
      <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600">
        <Key color={C.pump} label={system.arrangement === 'single' ? 'Pump curve' : `All ${system.pumps} pumps running`} />
        {system.arrangement !== 'single' && <Key color={C.fewer} label="Fewer pumps running" />}
        {system.variableSpeed && <Key color={C.speed} label="Reduced speed" thin />}
        <Key color={C.system} label={system.staticRangeM > 0 ? 'System curve, with the static head range' : 'System curve'} dashed />
        <li className="flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" fill={C.system} /></svg>Operating point
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true"><path d="M1,6H11M6,1V11" stroke={C.design} strokeWidth="1.75" /></svg>Design point
        </li>
      </ul>
    </div>
  );
}

function Key({ color, label, dashed, thin }: { color: string; label: string; dashed?: boolean; thin?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg width="20" height="8" aria-hidden="true">
        <line x1="0" y1="4" x2="20" y2="4" stroke={color} strokeWidth={thin ? 1 : 2} strokeDasharray={dashed ? '5,3' : undefined} />
      </svg>
      {label}
    </li>
  );
}
