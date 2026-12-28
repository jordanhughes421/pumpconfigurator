import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import * as d3 from 'd3';
import { useGeometryStore } from '../stores/geometryStore';
import { useUnits, type Quantity, type UnitFormat } from '../lib/units';
import { CHART } from '../lib/palette';
import { gridLines, styleAxis } from '../lib/chartStyle';
import { Fold } from '../components/Fold';
import { useDocumentTitle } from '../lib/useDocumentTitle';

interface Field { value: string; label: string; q?: Quantity }

const FEATURES: Field[] = [
  { value: 'trimRatio', label: 'Trim Ratio' },
  { value: 'beta2EffectiveDeg', label: '\u03B22 Effective (\u00B0)' },
  { value: 'deltaCwActualMm', label: '\u03B4 Cutwater', q: 'length' },
  { value: 'areaRatioActual', label: 'Area Ratio' },
  { value: 'bGapRatioActual', label: 'B Gap Ratio' },
  { value: 'overlapRatio', label: 'Overlap Ratio' },
  { value: 'nsActual', label: 'Specific Speed (Ns)' },
  { value: 'd2ActualMm', label: 'D2 Actual', q: 'length' },
];

const TARGETS: Field[] = [
  { value: 'etaBepPct', label: '\u03B7 BEP (%)' },
  { value: 'qBepM3h', label: 'Q BEP', q: 'flow' },
  { value: 'hBepM', label: 'H BEP', q: 'head' },
  { value: 'pBepKw', label: 'P BEP', q: 'power' },
  { value: 'npshrAtBepM', label: 'NPSHr', q: 'head' },
  { value: 'hShutoffM', label: 'H Shutoff', q: 'head' },
];

/** Field label with the selected unit, e.g. "H BEP (ft)". */
const fieldLabel = (f: Field | undefined, fallback: string, u: UnitFormat) =>
  f ? (f.q ? `${f.label} (${u.label(f.q)})` : f.label) : fallback;

const MARGIN = { top: 34, right: 12, bottom: 48, left: 44 };

export function CorrelationsPage() {
  useDocumentTitle('Correlations');
  const { correlation: metricCorrelation, modelSummaries, loading, fetchCorrelation, fetchModelSummaries } = useGeometryStore();
  const u = useUnits();
  const [feature, setFeature] = useState('trimRatio');
  const [target, setTarget] = useState('etaBepPct');
  const [modelId, setModelId] = useState('');

  // The API answers in metric. Points and the fitted line are rescaled for display;
  // R² does not depend on units.
  const correlation = useMemo(() => {
    if (!metricCorrelation) return metricCorrelation;
    const kx = u.factor(FEATURES.find(f => f.value === metricCorrelation.feature)?.q ?? 'none');
    const ky = u.factor(TARGETS.find(t => t.value === metricCorrelation.target)?.q ?? 'none');
    if (kx === 1 && ky === 1) return metricCorrelation;
    return {
      ...metricCorrelation,
      points: metricCorrelation.points.map(pt => ({ ...pt, x: pt.x * kx, y: pt.y * ky })),
      regression: {
        ...metricCorrelation.regression,
        slope: metricCorrelation.regression.slope * ky / kx,
        intercept: metricCorrelation.regression.intercept * ky,
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metricCorrelation, u.system]);

  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => { fetchModelSummaries(); }, [fetchModelSummaries]);
  useEffect(() => { fetchCorrelation(feature, target, modelId || undefined); }, [feature, target, modelId, fetchCorrelation]);

  const draw = useCallback(() => {
    if (!svgRef.current || !containerRef.current || !correlation) return;

    const width = containerRef.current.clientWidth;
    const height = 400;
    const innerW = width - MARGIN.left - MARGIN.right;
    const innerH = height - MARGIN.top - MARGIN.bottom;

    const svg = d3.select(svgRef.current);
    svg.attr('width', width).attr('height', height);
    svg.selectAll('*').remove();

    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);

    if (correlation.points.length < 2) {
      g.append('text')
        .attr('x', innerW / 2).attr('y', innerH / 2)
        .attr('text-anchor', 'middle').attr('fill', CHART.label).attr('font-size', 14)
        .text('Not enough data points for correlation');
      return;
    }

    const xExt = d3.extent(correlation.points, d => d.x) as [number, number];
    const yExt = d3.extent(correlation.points, d => d.y) as [number, number];
    const xPad = (xExt[1] - xExt[0]) * 0.1 || 1;
    const yPad = (yExt[1] - yExt[0]) * 0.1 || 1;

    const xScale = d3.scaleLinear()
      .domain([xExt[0] - xPad, xExt[1] + xPad])
      .range([0, innerW]);
    const yScale = d3.scaleLinear()
      .domain([yExt[0] - yPad, yExt[1] + yPad])
      .range([innerH, 0]);

    const xTicks = Math.max(3, Math.min(8, Math.floor(innerW / 60)));
    gridLines(g, 'y', yScale, 6, innerW);
    gridLines(g, 'x', xScale, xTicks, innerH);
    g.append('g').attr('transform', `translate(0,${innerH})`)
      .call(d3.axisBottom(xScale).ticks(xTicks).tickSize(4).tickSizeOuter(0)).call(s => styleAxis(s));
    g.append('g').call(d3.axisLeft(yScale).ticks(6).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { line: false }));

    const title = (text: string, x: number, y: number, anchor: string) => g.append('text').attr('x', x).attr('y', y)
      .attr('text-anchor', anchor).attr('fill', CHART.ink).attr('font-size', 13).attr('font-weight', 600).text(text);
    title(fieldLabel(TARGETS.find(t => t.value === correlation.target), correlation.target, u), -MARGIN.left, -18, 'start');
    title(fieldLabel(FEATURES.find(f => f.value === correlation.feature), correlation.feature, u), innerW / 2, innerH + 40, 'middle');

    // Regression line
    const { slope, intercept } = correlation.regression;
    const xDomain = xScale.domain();
    const regLine = [
      { x: xDomain[0], y: slope * xDomain[0] + intercept },
      { x: xDomain[1], y: slope * xDomain[1] + intercept },
    ];

    g.append('line')
      .attr('x1', xScale(regLine[0].x)).attr('y1', yScale(regLine[0].y))
      .attr('x2', xScale(regLine[1].x)).attr('y2', yScale(regLine[1].y))
      .attr('stroke', CHART.system).attr('stroke-width', 2).attr('stroke-dasharray', '7,4');

    // Data points
    g.selectAll('circle')
      .data(correlation.points)
      .join('circle')
      .attr('cx', d => xScale(d.x))
      .attr('cy', d => yScale(d.y))
      .attr('r', 6)
      .attr('fill', CHART.head)
      .attr('stroke', '#fff')
      .attr('stroke-width', 2);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [correlation, u.system]);

  useEffect(() => {
    draw();
    const observer = new ResizeObserver(draw);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [draw]);

  return (
    <div className="space-y-6">
      <Breadcrumbs className="!-mb-3" items={[{ label: 'Geometry', to: '/geometry' }, { label: 'Correlations' }]} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-ink">Correlation Analysis</h1>
      </div>

      {/* Controls */}
      <div className="flex gap-4 items-end flex-wrap">
        <label className="block w-56 max-sm:w-full">
          <span className="field-label">Feature (X-axis)</span>
          <select
            value={feature}
            onChange={e => setFeature(e.target.value)}
            className="field"
          >
            {FEATURES.map(f => <option key={f.value} value={f.value}>{fieldLabel(f, f.value, u)}</option>)}
          </select>
        </label>
        <label className="block w-56 max-sm:w-full">
          <span className="field-label">Target (Y-axis)</span>
          <select
            value={target}
            onChange={e => setTarget(e.target.value)}
            className="field"
          >
            {TARGETS.map(t => <option key={t.value} value={t.value}>{fieldLabel(t, t.value, u)}</option>)}
          </select>
        </label>
        <label className="block w-56 max-sm:w-full">
          <span className="field-label">Filter by Model</span>
          <select
            value={modelId}
            onChange={e => setModelId(e.target.value)}
            className="field"
          >
            <option value="">All Models</option>
            {modelSummaries.map(m => <option key={m.id} value={m.id}>{m.modelCode}</option>)}
          </select>
        </label>
        {loading && <span className="text-xs text-ink-muted">Loading...</span>}
      </div>

      <div className="card p-4 sm:p-5">
        {correlation && correlation.n >= 2 && (
          <div className="mb-5 flex flex-wrap items-baseline gap-x-8 gap-y-2">
            <Stat label="R²" value={correlation.regression.r_squared.toFixed(4)} />
            <Stat label="Slope" value={correlation.regression.slope.toFixed(4)} />
            <Stat label="Intercept" value={correlation.regression.intercept.toFixed(4)} />
            <Stat label="Data Points" value={String(correlation.n)} />
            <span className="flex items-center gap-1.5 text-xs text-ink-soft sm:ml-auto">
              <svg width="24" height="6" aria-hidden="true"><line x1="0" x2="24" y1="3" y2="3" stroke={CHART.system} strokeWidth="2" strokeDasharray="7,4" /></svg>
              Best straight line, y = {correlation.regression.slope.toFixed(2)}x + {correlation.regression.intercept.toFixed(2)}
            </span>
          </div>
        )}
        <div ref={containerRef}>
          <svg ref={svgRef} role="img" aria-label="Test results plotted as the target against the feature, with the best straight line" />
        </div>
      </div>

      {/* Data table */}
      {correlation && correlation.points.length > 0 && (
        <Fold title="Data Points" note="The values behind the chart">
          <div>
            <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
              <thead>
                <tr className="text-xs text-ink-muted border-b border-line">
                  <th className="text-left font-normal py-2 pr-4">#</th>
                  <th className="text-left font-normal py-2 pr-4">{fieldLabel(FEATURES.find(f => f.value === feature), feature, u)}</th>
                  <th className="text-left font-normal py-2">{fieldLabel(TARGETS.find(t => t.value === target), target, u)}</th>
                </tr>
              </thead>
              <tbody>
                {correlation.points.map((p, i) => (
                  <tr key={p.id} className="border-b border-line text-ink-soft tabular-nums">
                    <td className="py-1.5 pr-4 text-ink-muted">{i + 1}</td>
                    <td className="py-1.5 pr-4">{Number(Number(p.x).toPrecision(5))}</td>
                    <td className="py-1.5">{Number(Number(p.y).toPrecision(5))}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        </Fold>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className="text-lg font-semibold tabular-nums text-ink">{value}</div>
    </div>
  );
}
