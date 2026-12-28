import { useCallback, useEffect, useRef } from 'react';
import { chartWidth, useRedrawForPrint } from '../lib/printChart';
import * as d3 from 'd3';
import {
  bankCurvePoints, frictionCoefficient, speedSteps, systemDesignFlow, systemDesignHead, systemHead,
  type CurveSet, type SystemInputs, type SystemPoint,
} from '@magnum-opus/shared';
import { useUnits } from '../lib/units';
import { drawIn } from '../lib/motion';
import { CHART } from '../lib/palette';
import { gridLines, labeller, styleAxis } from '../lib/chartStyle';

type Pt = [number, number];

const HEIGHT = 420;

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
    const M = narrow ? { top: 30, right: 10, bottom: 44, left: 34 } : { top: 30, right: 20, bottom: 46, left: 44 };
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
    gridLines(g, 'y', y, 6, innerW);
    gridLines(g, 'x', x, ticks, innerH);
    g.append('g').attr('transform', `translate(0,${innerH})`).call(d3.axisBottom(x).ticks(ticks).tickSize(4).tickSizeOuter(0)).call(s => styleAxis(s));
    g.append('g').call(d3.axisLeft(y).ticks(6).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { color: CHART.head, line: false }));
    const title = (text: string, tx: number, ty: number, anchor: 'start' | 'middle', color: string) => g.append('text').attr('x', tx).attr('y', ty)
      .attr('text-anchor', anchor).attr('fill', color).attr('font-size', 13).attr('font-weight', 600).text(text);
    title(`${multi && system.arrangement === 'parallel' ? 'Total flow' : 'Flow'} (${u.label('flow')})`, innerW / 2, innerH + 38, 'middle', CHART.ink);
    title(`Head (${u.label('head')})`, -M.left, -14, 'start', CHART.head);

    const plot = g.append('g').attr('clip-path', 'url(#system-chart-clip)');
    const label = labeller(g.append('g'), { left: 0, right: innerW + M.right });

    // System curve, with the band of the static head variation
    if (system.staticRangeM > 0) {
      const band = d3.area<Pt>().x(d => X(d[0]))
        .y0(d => Y(Math.max(d[1] - system.staticRangeM, 0))).y1(d => Y(d[1] + system.staticRangeM));
      plot.append('path').datum(sysPts).attr('d', band).attr('fill', CHART.system).attr('opacity', 0.14);
    }
    plot.append('path').datum(sysPts).attr('d', line).attr('fill', 'none').attr('stroke', CHART.system)
      .attr('stroke-width', 2).attr('stroke-dasharray', '8,4');

    // Reduced speed curves, all pumps running
    for (const s of slow) {
      plot.append('path').datum(s.pts).attr('d', line).attr('fill', 'none').attr('stroke', CHART.head).attr('stroke-width', 1.25).attr('stroke-dasharray', '2,3');
      if (s.pts.length) label(`${s.pct}%`, [{ x: X(s.pts[0][0]) + 5, y: Y(s.pts[0][1]) - 5 }, { x: X(s.pts[0][0]) + 5, y: Y(s.pts[0][1]) + 14 }]);
    }

    // Combined curve for each number of pumps running
    for (const b of banks) {
      const full = b.running === system.pumps;
      const path = plot.append('path').datum(b.pts).attr('d', line).attr('fill', 'none')
        .attr('stroke', CHART.head).attr('stroke-width', full ? 3.25 : 1.5);
      drawIn(path.node(), elapsed, (b.running - 1) * 120);
      const end = b.pts[b.pts.length - 1];
      if (multi && end) {
        const ex = Math.min(X(end[0]), innerW);
        label(`${b.running} pump${b.running === 1 ? '' : 's'}`, [
          { x: ex, y: Y(end[1]) + 17, anchor: 'end' }, { x: ex, y: Y(end[1]) - 9, anchor: 'end' }, { x: ex, y: Y(end[1]) + 32, anchor: 'end' },
        ], { color: CHART.head, bold: full });
      }
    }

    // The design point the system was sized for
    const dx = X(designQ);
    const dy = Y(designH);
    const cross = `M${dx - 9},${dy}H${dx + 9}M${dx},${dy - 9}V${dy + 9}`;
    plot.append('path').attr('d', cross).attr('stroke', '#fff').attr('stroke-width', 5);
    plot.append('path').attr('d', cross).attr('stroke', CHART.duty).attr('stroke-width', 2.5);

    // Where the pumps meet the system
    for (const p of speedPoints) {
      plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y(p.head_m)).attr('r', 4)
        .attr('fill', '#fff').attr('stroke', CHART.system).attr('stroke-width', 1.5);
    }
    for (const p of stagingPoints) {
      plot.append('circle').attr('cx', X(p.flow_m3h)).attr('cy', Y(p.head_m)).attr('r', 6)
        .attr('fill', CHART.system).attr('stroke', '#fff').attr('stroke-width', 2);
    }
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
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
        <Key color={CHART.head} label={system.arrangement === 'single' ? 'Pump curve' : `All ${system.pumps} pumps running`} />
        {system.arrangement !== 'single' && <Key color={CHART.head} label="Fewer pumps running" thin />}
        {system.variableSpeed && <Key color={CHART.head} label="Reduced speed" thin dash="2,3" />}
        <Key color={CHART.system} label={system.staticRangeM > 0 ? 'System curve, with the static head range' : 'System curve'} dash="8,4" />
        <li className="flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="4.5" fill={CHART.system} /></svg>Operating point
        </li>
        <li className="flex items-center gap-1.5">
          <svg width="12" height="12" aria-hidden="true"><path d="M0,6H12M6,0V12" stroke={CHART.duty} strokeWidth="2.5" /></svg>Design point
        </li>
      </ul>
    </div>
  );
}

function Key({ color, label, dash, thin }: { color: string; label: string; dash?: string; thin?: boolean }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg width="24" height="8" aria-hidden="true">
        <line x1="0" y1="4" x2="24" y2="4" stroke={color} strokeWidth={thin ? 1.5 : dash ? 2 : 3} strokeDasharray={dash} />
      </svg>
      {label}
    </li>
  );
}
