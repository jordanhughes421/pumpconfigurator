import { useRef, useEffect, useCallback, useState } from 'react';
import { chartWidth, useRedrawForPrint } from '../lib/printChart';
import * as d3 from 'd3';
import {
  evaluateCurve, evaluateCurveSet, scaleCurveBySpeed, scaleCurveByTrim,
  POR_LIMITS_PCT, AOR_LIMITS_PCT,
} from '@magnum-opus/shared';
import type { CurveCoefficients, CurveSet, OperatingPoint } from '@magnum-opus/shared';
import { useUnits } from '../lib/units';
import { drawIn } from '../lib/motion';
import { CHART, PALETTE } from '../lib/palette';
import { CHART_TEXT, embeddedFont, gridLines, labeller, styleAxis, type G } from '../lib/chartStyle';

interface Props {
  /** Curves at the selected trim and speed. */
  curveSet: CurveSet;
  /** Catalog curves the trim envelope is derived from. */
  referenceCurves: CurveSet;
  /** Flow at peak efficiency for curveSet; null hides the BEP regions. */
  bepFlow: number | null;
  /** Performance on the pump curve at the duty flow. */
  dutyPerformance: OperatingPoint | null;
  dutyFlow: number;
  dutyHead: number;
  npshaM: number;
  operatingPoint: OperatingPoint | null;
  systemHStatic: number | null;
  systemK: number | null;
  minImpellerMm: number;
  maxImpellerMm: number;
  /** Static head varies by plus or minus this much (metric); drawn as a band around the system curve. */
  systemStaticRange?: number;
  /** Rated power of the selected motor; drawn on the power panel with a non-overloading check. */
  motorPowerKw?: number | null;
  /** On the printable data sheet: no downloads, and a height that fits one page. */
  light?: boolean;
  /** The same pump on water, drawn faintly behind curveSet when the liquid's viscosity corrects it. */
  waterCurveSet?: CurveSet | null;
  /** The Simple view: the curve and its trim range, without overlay switches and downloads. */
  simple?: boolean;
}

type Pt = [number, number];

// The top margin holds the axis titles and, under them, the best efficiency flow.
const MARGIN_WIDE = { top: 44, right: 62, bottom: 20, left: 44 };
// Narrow screens: tighter side margins so the plot keeps most of the width.
const MARGIN_NARROW = { top: 44, right: 36, bottom: 20, left: 32 };
const NARROW_BELOW = 520;
const SMALL_H = 124;
const PANEL_GAP = 40; // room for the title of the panel below
const X_AXIS_H = 44;
const STEPS = 200;

function sample(curve: CurveCoefficients): Pt[] {
  const pts: Pt[] = [];
  const dq = (curve.valid_q_max - curve.valid_q_min) / STEPS;
  for (let i = 0; i <= STEPS; i++) {
    // Clamp the last step so floating point drift cannot push it out of range.
    const q = Math.min(curve.valid_q_min + i * dq, curve.valid_q_max);
    const v = evaluateCurve(curve, q);
    if (!isNaN(v)) pts.push([q, v]);
  }
  return pts;
}

const LAYERS_KEY = 'magnum-opus.chartLayers';
const OLD_FAMILY_KEY = 'magnum-opus.curveFamily';

/** Optional overlays on the head panel; a personal display choice shared by the configurator and the data sheet. */
interface Layers { trim: boolean; iso: boolean; power: boolean }

const SIMPLE_LAYERS: Layers = { trim: true, iso: false, power: false };

function loadLayers(): Layers {
  const fallback: Layers = { trim: true, iso: true, power: false };
  try {
    const raw = localStorage.getItem(LAYERS_KEY);
    if (raw) return { ...fallback, ...JSON.parse(raw) };
    if (localStorage.getItem(OLD_FAMILY_KEY) === 'off') return { trim: false, iso: false, power: false };
  } catch { /* use the defaults */ }
  return fallback;
}

// Standard motor ratings, so constant-power lines land on sizes a motor can be bought in.
const MOTOR_KW = [0.37, 0.55, 0.75, 1.1, 1.5, 2.2, 3, 4, 5.5, 7.5, 11, 15, 18.5, 22, 30, 37, 45, 55, 75, 90, 110, 132, 160, 200, 250, 315, 355, 400, 450, 500, 560, 630, 710, 800, 900, 1000];
const MOTOR_HP = [0.5, 0.75, 1, 1.5, 2, 3, 5, 7.5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300, 350, 400, 450, 500, 600, 700, 800, 900, 1000, 1250, 1500];

/**
 * Constant-power lines across the trim range: for each standard motor rating,
 * the point on each trim's head curve where shaft power reaches that rating.
 */
function isoPower(sets: CurveSet[], ratingsKw: number[]): { kw: number; pts: Pt[] }[] {
  if (sets.length < 2) return [];
  const sampled = sets.map(set => {
    const pts: { q: number; h: number; p: number }[] = [];
    const lo = Math.max(set.HQ.valid_q_min, set.PQ.valid_q_min), hi = Math.min(set.HQ.valid_q_max, set.PQ.valid_q_max);
    for (let i = 0; i <= STEPS; i++) {
      const q = lo + ((hi - lo) * i) / STEPS;
      const h = evaluateCurve(set.HQ, q), p = evaluateCurve(set.PQ, q);
      if (!isNaN(h) && !isNaN(p)) pts.push({ q, h, p });
    }
    return pts;
  });
  const lines = ratingsKw.map(kw => {
    const pts: Pt[] = [];
    for (const row of sampled) {
      for (let i = 0; i + 1 < row.length; i++) {
        const a = row[i], b = row[i + 1];
        if ((a.p - kw) * (b.p - kw) <= 0 && a.p !== b.p) {
          const t = (kw - a.p) / (b.p - a.p);
          pts.push([a.q + t * (b.q - a.q), a.h + t * (b.h - a.h)]);
          break;
        }
      }
    }
    return { kw, pts };
  }).filter(l => l.pts.length >= 3);
  // At most four lines, spread over the ratings that cross the range.
  if (lines.length <= 4) return lines;
  const step = (lines.length - 1) / 3;
  return [0, 1, 2, 3].map(i => lines[Math.round(i * step)]);
}

/**
 * Iso-efficiency lines across the trim range: for each efficiency level, the
 * points on each trim's head curve where efficiency equals that level, joined
 * across trims. Each level gives a branch left of BEP and one right of it.
 */
function isoEfficiency(sets: CurveSet[]): { level: number; left: Pt[]; right: Pt[] }[] {
  if (sets.length < 2) return [];
  const sampled = sets.map(set => {
    const pts: { q: number; h: number; e: number }[] = [];
    const lo = Math.max(set.HQ.valid_q_min, set.EQ.valid_q_min), hi = Math.min(set.HQ.valid_q_max, set.EQ.valid_q_max);
    for (let i = 0; i <= STEPS; i++) {
      const q = lo + ((hi - lo) * i) / STEPS;
      const h = evaluateCurve(set.HQ, q), e = evaluateCurve(set.EQ, q);
      if (!isNaN(h) && !isNaN(e)) pts.push({ q, h, e });
    }
    return pts;
  });
  const peak = Math.min(...sampled.map(pts => Math.max(...pts.map(p => p.e))));
  if (!isFinite(peak) || peak < 30) return [];
  // Round levels below the lowest peak, so every level crosses every trim curve.
  const top = Math.floor((peak - 1) / 5) * 5;
  const levels = [top, top - 5, top - 10, top - 20].filter(l => l >= 20);
  return levels.map(level => {
    const left: Pt[] = [], right: Pt[] = [];
    for (const pts of sampled) {
      const iPeak = pts.reduce((best, p, i) => (p.e > pts[best].e ? i : best), 0);
      const cross = (from: number, to: number, step: number): Pt | null => {
        for (let i = from; i !== to; i += step) {
          const a = pts[i], b = pts[i + step];
          if (!b) break;
          if ((a.e - level) * (b.e - level) <= 0 && a.e !== b.e) {
            const t = (level - a.e) / (b.e - a.e);
            return [a.q + t * (b.q - a.q), a.h + t * (b.h - a.h)];
          }
        }
        return null;
      };
      const l = cross(iPeak, 0, -1), r = cross(iPeak, pts.length - 1, 1);
      if (l) left.push(l);
      if (r) right.push(r);
    }
    return { level, left, right };
  });
}

function trimEnvelope(ref: CurveSet, diameter: number, speed: number): CurveSet | null {
  if (!(diameter > 0) || ref.HQ.representation !== 'polynomial') return null;
  let set = ref;
  if (diameter !== set.impeller_diameter_mm) set = scaleCurveByTrim(set, diameter);
  if (speed !== set.speed_rpm) set = scaleCurveBySpeed(set, speed);
  return set;
}

export function HQChart({
  curveSet, referenceCurves, bepFlow, dutyPerformance, dutyFlow, dutyHead, npshaM, operatingPoint,
  systemHStatic, systemK, minImpellerMm, maxImpellerMm, motorPowerKw = null, systemStaticRange = 0, light: sheet = false, waterCurveSet = null, simple = false,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const u = useUnits();
  const firstDrawn = useRef<number | null>(null);
  // When the curve lands on the duty point, the point answers with a ring
  const onDuty = useRef<boolean | null>(null);
  const ringAt = useRef<number | null>(null);
  const [savedLayers, setLayers] = useState<Layers>(loadLayers);
  const layers = simple ? SIMPLE_LAYERS : savedLayers;
  const toggleLayer = (key: keyof Layers) => {
    setLayers(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(LAYERS_KEY, JSON.stringify(next)); } catch { /* keep in memory */ }
      return next;
    });
  };

  const draw = useCallback(() => {
    if (!svgRef.current || !containerRef.current) return;

    const width = chartWidth(containerRef.current);
    const narrow = width < NARROW_BELOW;
    const MARGIN = narrow ? MARGIN_NARROW : MARGIN_WIDE;
    const xTicks = narrow ? 5 : 8;
    // The sheet keeps to a height that fits one printed page with its legend
    const MAIN_H = sheet ? 320 : narrow ? 360 : 470;
    if (width < MARGIN.left + MARGIN.right + 40) return;
    const now = performance.now();
    const elapsed = now - (firstDrawn.current ??= now);
    const innerW = width - MARGIN.left - MARGIN.right;
    const mainInnerH = MAIN_H - MARGIN.top - MARGIN.bottom;
    const powerTop = MAIN_H + PANEL_GAP;
    const npshTop = powerTop + SMALL_H + PANEL_GAP;
    const height = npshTop + SMALL_H + X_AXIS_H;

    const hqPoints = sample(curveSet.HQ);
    const waterHqPoints = waterCurveSet ? sample(waterCurveSet.HQ) : [];
    const eqPoints = sample(curveSet.EQ);
    const pqPoints = sample(curveSet.PQ);
    const npshPoints = sample(curveSet.NPSHR);

    const trim = curveSet.impeller_diameter_mm;
    const maxSet = layers.trim && trim < maxImpellerMm ? trimEnvelope(referenceCurves, maxImpellerMm, curveSet.speed_rpm) : null;
    const minSet = layers.trim && trim > minImpellerMm ? trimEnvelope(referenceCurves, minImpellerMm, curveSet.speed_rpm) : null;
    const maxTrimPoints = maxSet ? sample(maxSet.HQ) : [];
    const minTrimPoints = minSet ? sample(minSet.HQ) : [];

    // Curve family: three trims between the limits, and iso-efficiency lines over the whole range.
    const familySets: { d: number; set: CurveSet }[] = [];
    let isoLines: ReturnType<typeof isoEfficiency> = [];
    let powerLines: ReturnType<typeof isoPower> = [];
    const us = u.system === 'us';
    if ((layers.trim || layers.iso || layers.power) && maxImpellerMm > minImpellerMm && referenceCurves.HQ.representation === 'polynomial') {
      for (const f of layers.trim ? [0.25, 0.5, 0.75] : []) {
        const d = minImpellerMm + (maxImpellerMm - minImpellerMm) * f;
        const set = trimEnvelope(referenceCurves, d, curveSet.speed_rpm);
        // Skip a family curve that would sit on top of the selected trim.
        if (set && Math.abs(d - trim) > (maxImpellerMm - minImpellerMm) * 0.06) familySets.push({ d, set });
      }
      const isoSets: CurveSet[] = [];
      for (let i = 0; i <= 8; i++) {
        const set = trimEnvelope(referenceCurves, minImpellerMm + ((maxImpellerMm - minImpellerMm) * i) / 8, curveSet.speed_rpm);
        if (set) isoSets.push(set);
      }
      // Narrow screens: every other level, so the labels do not collide.
      if (layers.iso) isoLines = isoEfficiency(isoSets).filter((_, i) => !narrow || i % 2 === 0);
      if (layers.power) {
        const ratings = us ? MOTOR_HP.map(hp => hp / u.factor('power')) : MOTOR_KW;
        powerLines = isoPower(isoSets, ratings).filter((_, i) => !narrow || i % 2 === 0);
      }
    }

    // Shared flow axis for all three panels
    const qMax = Math.max(curveSet.HQ.valid_q_max, maxSet?.HQ.valid_q_max ?? 0, waterCurveSet?.HQ.valid_q_max ?? 0, dutyFlow);
    // Curves are evaluated and drawn in metric. Each axis also gets a display
    // scale in the selected units (same pixels) so ticks land on round numbers.
    const dual = (maxMetric: number, k: number, range: [number, number], nice: boolean) => {
      const disp = d3.scaleLinear().domain([0, maxMetric * k]).range(range);
      if (nice) disp.nice();
      const metric = d3.scaleLinear().domain(disp.domain().map(v => v / k)).range(range);
      return { metric, disp };
    };
    const kQ = u.factor('flow'), kH = u.factor('head'), kP = u.factor('power');
    const { metric: x, disp: xD } = dual(qMax * 1.08, kQ, [0, innerW], false);

    const headMax = Math.max(
      d3.max(hqPoints, d => d[1]) ?? 0,
      d3.max(maxTrimPoints, d => d[1]) ?? 0,
      d3.max(waterHqPoints, d => d[1]) ?? 0,
      dutyHead,
    );
    const { metric: yH, disp: yHD } = dual(headMax * 1.12, kH, [mainInnerH, 0], true);
    const yE = d3.scaleLinear().domain([0, 100]).range([mainInnerH, 0]);
    // Motor rating on the power panel. A motor far larger than the pump needs is
    // noted in text instead of squashing the power curve flat.
    const curvePMax = d3.max(pqPoints, d => d[1]) ?? 1;
    const motorKw = motorPowerKw != null && motorPowerKw > 0 ? motorPowerKw : null;
    const motorOnScale = motorKw != null && motorKw <= curvePMax * 2.5;
    const { metric: yP, disp: yPD } = dual(Math.max(curvePMax, motorOnScale ? motorKw! : 0) * 1.15, kP, [SMALL_H, 0], true);
    const { metric: yN, disp: yND } = dual(
      Math.max(d3.max(npshPoints, d => d[1]) ?? 1, npshaM || 0) * 1.2, kH, [SMALL_H, 0], true,
    );

    const svg = d3.select(svgRef.current);
    svg.attr('width', width).attr('height', height).attr('viewBox', `0 0 ${width} ${height}`);
    svg.selectAll('*').remove();

    const uid = `hq-${Math.random().toString(36).slice(2, 8)}`;
    const defs = svg.append('defs');
    const addClip = (id: string, h: number) =>
      defs.append('clipPath').attr('id', `${uid}-${id}`)
        .append('rect').attr('width', innerW).attr('height', h);
    addClip('main', mainInnerH);
    addClip('small', SMALL_H);

    const lineFor = (y: d3.ScaleLinear<number, number>) =>
      d3.line<Pt>().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveMonotoneX);
    const stroke = (layer: G, d: string | null, color: string, w: number, dash?: string) =>
      layer.append('path').attr('d', d).attr('fill', 'none').attr('stroke', color).attr('stroke-width', w)
        .attr('stroke-dasharray', dash ?? null).attr('stroke-linecap', dash ? null : 'round');
    const title = (g: G, text: string, color: string, tx: number, ty: number, anchor: 'start' | 'end' = 'start') =>
      g.append('text').attr('x', tx).attr('y', ty).attr('text-anchor', anchor)
        .attr('fill', color).attr('font-size', 13).attr('font-weight', 600).text(text);
    const bounds = { left: 2, right: innerW + MARGIN.right };
    const dutyShown = dutyFlow > 0 && dutyHead > 0;

    // ───────────────────────── Main panel: head + efficiency ─────────────────────────
    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);
    const plot = g.append('g').attr('clip-path', `url(#${uid}-main)`);
    const marks = g.append('g');
    const label = labeller(marks, bounds);

    // Operating regions around the true BEP
    if (bepFlow && bepFlow > 0) {
      const band = (lim: { min: number; max: number }, color: string) => {
        const x0 = x(bepFlow * lim.min / 100), x1 = x(bepFlow * lim.max / 100);
        plot.append('rect').attr('x', x0).attr('y', 0).attr('width', x1 - x0).attr('height', mainInnerH).attr('fill', color);
      };
      band(AOR_LIMITS_PCT, CHART.allowable);
      band(POR_LIMITS_PCT, CHART.preferred);
    }

    gridLines(plot, 'y', yHD, 6, innerW);
    gridLines(plot, 'x', xD, xTicks, mainInnerH);

    if (bepFlow && bepFlow > 0) {
      plot.append('line').attr('x1', x(bepFlow)).attr('x2', x(bepFlow)).attr('y1', 0).attr('y2', mainInnerH)
        .attr('stroke', PALETTE.brand.DEFAULT).attr('stroke-dasharray', '2,3');
      g.append('text').attr('x', x(bepFlow)).attr('y', -7).attr('text-anchor', 'middle')
        .attr('fill', PALETTE.brand.DEFAULT).attr('font-size', CHART_TEXT).text(`BEP ${u.num(bepFlow, 'flow', 0)}`);
    }

    // Axes. The grid shows the levels, so the head axis is only its numbers.
    g.append('g').attr('transform', `translate(0,${mainInnerH})`)
      .call(d3.axisBottom(xD).ticks(xTicks).tickSize(4).tickSizeOuter(0).tickFormat(() => '')).call(s => styleAxis(s));
    g.append('g').call(d3.axisLeft(yHD).ticks(6).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { color: CHART.head, line: false }));
    title(g, `Head (${u.label('head')})`, CHART.head, -MARGIN.left, -28);
    // With iso-efficiency lines on, they carry efficiency; the single curve and its axis step aside.
    const showEffCurve = isoLines.length === 0;
    if (showEffCurve) {
      g.append('g').attr('transform', `translate(${innerW},0)`)
        .call(d3.axisRight(yE).ticks(5).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { color: CHART.efficiency, line: false }));
      title(g, 'Efficiency (%)', CHART.efficiency, innerW + MARGIN.right, -28, 'end');
    }

    // Trim range: the smallest and largest impeller, three between, and the iso lines, all behind the selected curve.
    for (const pts of [maxTrimPoints, minTrimPoints]) if (pts.length) stroke(plot, lineFor(yH)(pts), CHART.other, 1.25, '6,4');
    const family = familySets.map(f => ({ d: f.d, pts: sample(f.set.HQ) })).filter(f => f.pts.length > 0);
    for (const f of family) stroke(plot, lineFor(yH)(f.pts), CHART.other, 0.75).attr('opacity', 0.7);
    const isoLine = d3.line<Pt>().x(d => x(d[0])).y(d => yH(d[1])).curve(d3.curveNatural);
    for (const iso of isoLines) for (const branch of [iso.left, iso.right]) {
      if (branch.length > 1) stroke(plot, isoLine(branch), CHART.efficiency, 1).attr('opacity', 0.65);
    }
    // Constant-power lines at standard motor ratings
    for (const line of powerLines) stroke(plot, isoLine(line.pts), CHART.power, 1.25, '2,3');

    // System curve
    if (systemHStatic !== null && systemK !== null) {
      const sysPoints: Pt[] = [];
      const xMax = x.domain()[1];
      for (let i = 0; i <= STEPS; i++) {
        const q = (i / STEPS) * xMax;
        sysPoints.push([q, systemHStatic + systemK * q * q]);
      }
      // Band between the lowest and highest static head, when the level varies.
      if (systemStaticRange > 0) {
        const band = d3.area<Pt>().x(d => x(d[0]))
          .y0(d => yH(Math.max(d[1] - systemStaticRange, 0))).y1(d => yH(d[1] + systemStaticRange));
        plot.append('path').datum(sysPoints).attr('d', band).attr('fill', CHART.system).attr('opacity', 0.14);
      }
      stroke(plot, lineFor(yH)(sysPoints), CHART.system, 2, '8,4');
    }

    // Efficiency, then head on top
    if (showEffCurve) stroke(plot, lineFor(yE)(eqPoints), CHART.efficiency, 2, '7,4');
    if (waterHqPoints.length > 0) stroke(plot, lineFor(yH)(waterHqPoints), CHART.head, 1.5, '1.5,4');
    const headLine = lineFor(yH)(hqPoints);
    stroke(plot, headLine, '#fff', 6).attr('opacity', 0.85);
    drawIn(stroke(plot, headLine, CHART.head, 3.25).node(), elapsed);

    // Operating point on the system curve
    if (operatingPoint) {
      const diamond = d3.symbol().type(d3.symbolDiamond).size(110);
      marks.append('path').attr('d', diamond()!)
        .attr('transform', `translate(${x(operatingPoint.flow_m3h)},${yH(operatingPoint.head_m)})`)
        .attr('fill', CHART.system).attr('stroke', '#fff').attr('stroke-width', 1.5);
    }

    // Duty point: a cross, with a line down through the panels below to the flow axis
    if (dutyShown) {
      const dx = x(dutyFlow), dy = yH(dutyHead);
      plot.append('line').attr('x1', dx).attr('x2', dx).attr('y1', dy).attr('y2', mainInnerH)
        .attr('stroke', CHART.duty).attr('stroke-dasharray', '3,3').attr('opacity', 0.7);
      const cross = `M${dx - 9},${dy}H${dx + 9}M${dx},${dy - 9}V${dy + 9}`;
      stroke(marks, cross, '#fff', 5.5);
      stroke(marks, cross, CHART.duty, 2.5);
      if (dutyPerformance) {
        const met = Math.abs(dutyPerformance.head_m - dutyHead) <= dutyHead * 0.01;
        if (met && onDuty.current === false) ringAt.current = now;
        onDuty.current = met;
      }
      const ring = ringAt.current === null ? Infinity : now - ringAt.current;
      if (ring < 700) {
        g.append('circle').attr('cx', dx).attr('cy', dy).attr('r', 9).attr('fill', 'none').attr('stroke', PALETTE.ok.DEFAULT).attr('stroke-width', 2)
          .attr('opacity', 0).attr('class', 'anim-ring').style('animation-delay', `${-ring}ms`);
      }
    }
    // Labels, the most important first; one that finds no free place is left out.
    const dia = (mm: number) => `Ø${us ? `${u.num(mm, 'length')}"` : Math.round(mm)}`;
    if (dutyShown) {
      const dx = x(dutyFlow), dy = yH(dutyHead);
      const right = { x: dx + 12, y: dy - 12 }, left = { x: dx - 12, y: dy - 12, anchor: 'end' as const };
      label(`Duty ${u.fmt(dutyFlow, 'flow', 0)} at ${u.fmt(dutyHead, 'head')}`,
        [right, left, { x: dx + 12, y: dy - 30 }, { x: 4, y: dy - 12 }], { color: CHART.duty, bold: true, must: true });
    }
    /** At the end of a trim's curve; failing that at its shutoff end, above or below the line. */
    const atEnd = (pts: Pt[], dy: number) => {
      const [q, h] = pts[pts.length - 1];
      return [{ x: x(q) + 7, y: yH(h) + 4 }, { x: x(q), y: yH(h) + 18, anchor: 'end' as const }, { x: 6, y: yH(pts[0][1]) + dy }];
    };
    if (hqPoints.length > 0) label(dia(trim), atEnd(hqPoints, 18), { color: CHART.head, bold: true, must: true });
    if (maxTrimPoints.length > 0) label(`${dia(maxImpellerMm)} max`, atEnd(maxTrimPoints, -7));
    if (minTrimPoints.length > 0) label(`${dia(minImpellerMm)} min`, atEnd(minTrimPoints, 17));
    if (waterHqPoints.length > 0) label('water', atEnd(waterHqPoints, -7), { color: CHART.head });
    if (systemHStatic !== null && systemK !== null) label('System', [{ x: 6, y: yH(systemHStatic) - 8 }, { x: 6, y: yH(systemHStatic) + 16 }], { color: CHART.system, bold: true });
    for (const f of family) label(dia(f.d), atEnd(f.pts, 0).slice(0, 1));
    // Where printed pump curves have them: efficiency at the largest trim, power at the smallest
    for (const iso of isoLines) for (const branch of [iso.left, iso.right]) {
      if (branch.length < 2) continue;
      const [q, h] = branch[branch.length - 1];
      label(`${iso.level}%`, [{ x: x(q), y: Math.max(yH(h) - 7, 12), anchor: 'middle' }], { color: CHART.efficiency });
    }
    for (const line of powerLines) {
      const [q, h] = line.pts[0];
      label(`${Number((line.kw * kP).toPrecision(3))} ${u.label('power')}`, [
        { x: x(q), y: yH(h) + 16, anchor: 'middle' }, { x: x(q), y: yH(h) + 31, anchor: 'middle' },
      ], { color: CHART.power });
    }
    if (bepFlow && bepFlow > 0) {
      const edge = (pct: number) => x(bepFlow * pct / 100);
      // Clear of the line down from the duty point
      const clear = !dutyShown || Math.abs(x(dutyFlow) - edge(POR_LIMITS_PCT.min) - 30) > 32;
      // Only inside a region wide enough for its name; the legend has both
      if (edge(POR_LIMITS_PCT.max) - edge(POR_LIMITS_PCT.min) > 60) {
        label('Preferred', [{ x: (clear ? edge(POR_LIMITS_PCT.min) : x(dutyFlow)) + 5, y: mainInnerH - 8 }], { color: PALETTE.brand.DEFAULT });
      }
      if (edge(POR_LIMITS_PCT.min) - edge(AOR_LIMITS_PCT.min) > 60) {
        label('Allowable', [{ x: edge(AOR_LIMITS_PCT.min) + 5, y: mainInnerH - 8 }], { color: PALETTE.warn.DEFAULT });
      }
    }

    // ───────────────────────── Small panels: power and NPSH ─────────────────────────
    const smallPanel = (
      top: number, y: d3.ScaleLinear<number, number>, yD: d3.ScaleLinear<number, number>,
      pts: Pt[], color: string, name: string, withXAxis: boolean,
    ) => {
      const pg = svg.append('g').attr('transform', `translate(${MARGIN.left},${top})`);
      const pp = pg.append('g').attr('clip-path', `url(#${uid}-small)`);
      gridLines(pp, 'y', yD, 4, innerW);
      gridLines(pp, 'x', xD, xTicks, SMALL_H);
      const bottom = d3.axisBottom(xD).ticks(xTicks).tickSize(4).tickSizeOuter(0);
      pg.append('g').attr('transform', `translate(0,${SMALL_H})`)
        .call(withXAxis ? bottom : bottom.tickFormat(() => '')).call(s => styleAxis(s));
      pg.append('g').call(d3.axisLeft(yD).ticks(4).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { color, line: false }));
      title(pg, name, color, -MARGIN.left, -14);
      if (dutyFlow > 0) {
        pp.append('line').attr('x1', x(dutyFlow)).attr('x2', x(dutyFlow)).attr('y1', 0).attr('y2', SMALL_H)
          .attr('stroke', CHART.duty).attr('stroke-dasharray', '3,3').attr('opacity', 0.7);
      }
      drawIn(stroke(pp, lineFor(y)(pts), color, 2.5).node(), elapsed, withXAxis ? 240 : 120);
      return { pg, pp, label: labeller(pg.append('g'), bounds) };
    };

    const marker = (layer: G, q: number, v: number, y: d3.ScaleLinear<number, number>, fill: string) => {
      if (isNaN(v)) return;
      layer.append('circle').attr('cx', x(q)).attr('cy', y(v)).attr('r', 5)
        .attr('fill', fill).attr('stroke', '#fff').attr('stroke-width', 2);
    };

    const power = smallPanel(powerTop, yP, yPD, pqPoints, CHART.power, `Power (${u.label('power')})`, false);
    const npsh = smallPanel(npshTop, yN, yND, npshPoints, CHART.npsh, `NPSH (${u.label('head')})`, true);
    svg.append('text')
      .attr('x', MARGIN.left + innerW / 2).attr('y', npshTop + SMALL_H + 38)
      .attr('text-anchor', 'middle').attr('fill', CHART.ink).attr('font-size', 13).attr('font-weight', 600)
      .text(`Flow (${u.label('flow')})`);

    // NPSH available, and the margin over what the pump requires at the duty flow
    if (npshaM > 0) {
      npsh.pp.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', yN(npshaM)).attr('y2', yN(npshaM))
        .attr('stroke', CHART.npsh).attr('stroke-width', 1.5).attr('stroke-dasharray', '6,4');
      if (dutyPerformance && !isNaN(dutyPerformance.npshr_m)) {
        const margin = npshaM - dutyPerformance.npshr_m;
        const color = margin >= 0 ? PALETTE.ok.DEFAULT : PALETTE.bad.DEFAULT;
        const y0 = yN(Math.max(npshaM, dutyPerformance.npshr_m));
        const y1 = yN(Math.min(npshaM, dutyPerformance.npshr_m));
        npsh.pp.append('rect').attr('x', x(dutyFlow) - 5).attr('width', 10).attr('y', y0).attr('height', Math.max(y1 - y0, 1))
          .attr('fill', color).attr('opacity', 0.3);
        const mid = (y0 + y1) / 2 + 4;
        npsh.label(`margin ${u.fmt(margin, 'head')}`, (x(dutyFlow) > 100 ? [-1, 1] : [1, -1]).map(k => ({ x: x(dutyFlow) + 11 * k, y: mid, anchor: k < 0 ? 'end' : 'start' })), { color, must: true });
      }
      const yLine = yN(npshaM) - 6, yUnder = yN(npshaM) + 15;
      npsh.label(`NPSHa ${u.fmt(npshaM, 'head')}`, [
        { x: 6, y: yLine }, { x: innerW - 4, y: yLine, anchor: 'end' }, { x: 6, y: yUnder }, { x: innerW - 4, y: yUnder, anchor: 'end' },
      ].filter(s => s.y > 10) as { x: number; y: number; anchor?: 'end' }[], { color: CHART.npsh, must: true });
    }

    if (motorKw != null) {
      // Non-overloading: the motor covers the power drawn anywhere on the curve.
      const overload = pqPoints.find(d => d[1] > motorKw);
      const color = overload ? PALETTE.bad.DEFAULT : CHART.label;
      const rating = `Motor ${u.fmt(motorKw, 'power', u.system === 'us' ? 0 : 1)}`;
      const text = overload
        ? `${rating}: overloads above ${u.fmt(overload[0], 'flow', 0)}`
        : motorOnScale ? `${rating}: non-overloading` : `${rating}: non-overloading (above this scale)`;
      const yLine = motorOnScale ? yP(motorKw) : 0;
      if (motorOnScale) {
        power.pp.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', yLine).attr('y2', yLine)
          .attr('stroke', color).attr('stroke-width', 1.5).attr('stroke-dasharray', '6,4');
      }
      // On the side where the power curve is lower
      const rises = pqPoints.length > 1 && pqPoints[pqPoints.length - 1][1] >= pqPoints[0][1];
      const y = motorOnScale ? Math.max(yLine - 6, 12) : 12;
      // On a phone the text is as long as the panel, so it goes on the title's line
      power.label(text, [narrow ? { x: innerW + MARGIN.right, y: -14, anchor: 'end' } : rises ? { x: 6, y } : { x: innerW - 4, y, anchor: 'end' }], { color, must: true });
    }

    if (dutyPerformance) {
      marker(power.pg, dutyPerformance.flow_m3h, dutyPerformance.power_kw, yP, CHART.duty);
      marker(npsh.pg, dutyPerformance.flow_m3h, dutyPerformance.npshr_m, yN, CHART.duty);
    }
    if (operatingPoint) {
      marker(power.pg, operatingPoint.flow_m3h, operatingPoint.power_kw, yP, CHART.system);
      marker(npsh.pg, operatingPoint.flow_m3h, operatingPoint.npshr_m, yN, CHART.system);
    }

    // ───────────────────────── Hover crosshair + readout ─────────────────────────
    const hover = svg.append('g').style('display', 'none').style('pointer-events', 'none');
    const vline = hover.append('line')
      .attr('y1', MARGIN.top).attr('y2', npshTop + SMALL_H)
      .attr('stroke', CHART.ink).attr('stroke-width', 1).attr('opacity', 0.55);
    const dot = (fill: string) => hover.append('circle').attr('r', 5).attr('fill', fill)
      .attr('stroke', '#fff').attr('stroke-width', 2);
    const dH = dot(CHART.head), dE = dot(CHART.efficiency), dP = dot(CHART.power), dN = dot(CHART.npsh);
    const tip = d3.select(tipRef.current);
    const qLo = curveSet.HQ.valid_q_min, qHi = curveSet.HQ.valid_q_max;

    const place = (d: d3.Selection<SVGCircleElement, unknown, null, undefined>, cx: number, cy: number, v: number) => {
      d.attr('visibility', isNaN(v) ? 'hidden' : 'visible').attr('cx', cx).attr('cy', cy);
    };
    const fmt = (v: number, digits = 1) => (isNaN(v) ? '--' : v.toFixed(digits));

    const onMove = (event: PointerEvent) => {
      const [mx] = d3.pointer(event, svgRef.current);
      const q = Math.min(Math.max(x.invert(mx - MARGIN.left), qLo), qHi);
      const v = evaluateCurveSet(curveSet, q);
      if (isNaN(v.head)) { hover.style('display', 'none'); tip.style('display', 'none'); return; }
      const cx = MARGIN.left + x(q);
      hover.style('display', null);
      vline.attr('x1', cx).attr('x2', cx);
      place(dH, cx, MARGIN.top + yH(v.head), v.head);
      place(dE, cx, MARGIN.top + yE(v.efficiency), v.efficiency);
      place(dP, cx, powerTop + yP(v.power), v.power);
      place(dN, cx, npshTop + yN(v.npshr), v.npshr);

      const pctBep = bepFlow ? `${((q / bepFlow) * 100).toFixed(0)}% BEP` : '';
      const margin = npshaM > 0 && !isNaN(v.npshr) ? npshaM - v.npshr : NaN;
      const row = (color: string, label: string, value: string) =>
        `<div style="display:flex;justify-content:space-between;gap:16px"><span><span style="color:${color}">●</span> ${label}</span><span>${value}</span></div>`;
      tip.style('display', 'block').html(
        `<div style="display:flex;justify-content:space-between;gap:16px;margin-bottom:4px"><span style="font-weight:700">${u.fmt(q, 'flow')}</span><span style="color:${CHART.label}">${pctBep}</span></div>`
        + row(CHART.head, 'Head', u.fmt(v.head, 'head'))
        + row(CHART.efficiency, 'Efficiency', `${fmt(v.efficiency)} %`)
        + row(CHART.power, 'Power', u.fmt(v.power, 'power'))
        + row(CHART.npsh, 'NPSHr', u.fmt(v.npshr, 'head'))
        + (isNaN(margin) ? '' : row(margin >= 0 ? PALETTE.ok.DEFAULT : PALETTE.bad.DEFAULT, 'NPSH margin', u.fmt(margin, 'head'))),
      );
      const tipW = (tipRef.current?.offsetWidth ?? 170);
      const left = cx + 14 + tipW > width ? cx - 14 - tipW : cx + 14;
      tip.style('left', `${left}px`).style('top', `${MARGIN.top + 8}px`);
    };
    const onLeave = () => { hover.style('display', 'none'); tip.style('display', 'none'); };

    svg.append('rect')
      .attr('x', MARGIN.left).attr('y', MARGIN.top)
      .attr('width', innerW).attr('height', npshTop + SMALL_H - MARGIN.top)
      .attr('fill', 'transparent').style('cursor', 'crosshair')
      .on('pointermove', onMove).on('pointerleave', onLeave);
  }, [
    curveSet, referenceCurves, bepFlow, dutyPerformance, dutyFlow, dutyHead, npshaM, operatingPoint,
    systemHStatic, systemK, minImpellerMm, maxImpellerMm, motorPowerKw, systemStaticRange, u, sheet, layers, waterCurveSet,
  ]);

  // Redraw on data change and resize
  useEffect(() => { draw(); }, [draw]);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver(() => draw());
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [draw]);
  useRedrawForPrint(draw);

  const summary = dutyPerformance
    ? `Pump performance curves. At the duty flow of ${u.fmt(dutyFlow, 'flow', 0)} the pump delivers `
      + `${u.fmt(dutyPerformance.head_m, 'head')} of head at ${dutyPerformance.efficiency_pct.toFixed(1)} percent efficiency, `
      + `drawing ${u.fmt(dutyPerformance.power_kw, 'power')}, with ${u.fmt(dutyPerformance.npshr_m, 'head')} NPSH required.`
    : 'Pump performance curves: head, efficiency, power and NPSH required against flow.';

  const isoShown = layers.iso && maxImpellerMm > minImpellerMm && referenceCurves.HQ.representation === 'polynomial';
  const showSystem = systemHStatic !== null && systemK !== null;

  const save = (blob: Blob, name: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const fileStem = `pump-curve-${Math.round(curveSet.impeller_diameter_mm)}mm-${curveSet.speed_rpm}rpm`;

  /** The curve at the selected trim and speed as a table, in the units on screen. */
  const downloadCsv = () => {
    const rows = [[
      `Flow (${u.label('flow')})`, `Head (${u.label('head')})`, 'Efficiency (%)',
      `Power (${u.label('power')})`, `NPSH required (${u.label('head')})`,
    ].join(',')];
    const lo = curveSet.HQ.valid_q_min, hi = curveSet.HQ.valid_q_max, n = 40;
    const cell = (v: number, k: number) => (isNaN(v) ? '' : (v * k).toFixed(2));
    for (let i = 0; i <= n; i++) {
      const q = Math.min(lo + ((hi - lo) * i) / n, hi);
      const v = evaluateCurveSet(curveSet, q);
      rows.push([
        cell(q, u.factor('flow')), cell(v.head, u.factor('head')), cell(Math.max(v.efficiency, 0), 1),
        cell(v.power, u.factor('power')), cell(v.npshr, u.factor('head')),
      ].join(','));
    }
    // The byte order mark makes spreadsheet apps read "m³/h" as UTF-8.
    save(new Blob(['\ufeff' + rows.join('\n') + '\n'], { type: 'text/csv;charset=utf-8' }), `${fileStem}.csv`);
  };

  /** The chart as drawn, as a PNG at twice screen size on a solid background. */
  const downloadPng = async () => {
    const svg = svgRef.current;
    if (!svg) return;
    const w = svg.width.baseVal.value, h = svg.height.baseVal.value;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('font-family', "'Overpass Variable', system-ui, sans-serif");
    copy.insertAdjacentHTML('afterbegin', `<style>${await embeddedFont()}</style>`);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const pad = 24;
      canvas.width = (w + pad * 2) * 2; canvas.height = (h + pad * 2) * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, pad * 2, pad * 2, w * 2, h * 2);
      canvas.toBlob(b => { if (b) save(b, `${fileStem}.png`); }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  };

  return (
    <div>
      {!simple && (
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs print:hidden">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink-muted">Show</span>
            {([['trim', 'Trim range'], ['iso', 'Iso-efficiency'], ['power', 'Power lines']] as [keyof Layers, string][]).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={layers[key]}
                onClick={() => toggleLayer(key)}
                className={`btn btn-sm ${layers[key] ? 'border-brand bg-brand-soft text-brand' : 'text-ink-soft'}`}
              >
                <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-sm border ${layers[key] ? 'border-brand bg-brand' : 'border-line-strong bg-white'}`} />
                {label}
              </button>
            ))}
          </div>
          {!sheet && (
            <div className="flex items-center gap-4 sm:ml-auto">
              <button type="button" onClick={downloadPng} className="link">Save chart (PNG)</button>
              <button type="button" onClick={downloadCsv} className="link">Curve data (CSV)</button>
            </div>
          )}
        </div>
      )}
      <div ref={containerRef} className="relative w-full">
        <svg ref={svgRef} className="block print:h-auto print:w-full" role="img" aria-label={summary} />
        <div
          ref={tipRef}
          className="pointer-events-none absolute hidden min-w-[180px] rounded border border-line bg-white px-3 py-2 text-xs tabular-nums text-ink shadow-lg"
        />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-ink-soft">
        <LegendItem color={CHART.head} label={waterCurveSet ? 'Head on the liquid (selected trim)' : 'Head (selected trim)'} width={3} />
        {waterCurveSet && <LegendItem color={CHART.head} label="Head on water" width={1.5} dash="1.5,4" />}
        {!isoShown && <LegendItem color={CHART.efficiency} label="Efficiency" dash="7,4" />}
        {layers.trim && <LegendItem color={CHART.other} label="Min / max impeller" width={1.25} dash="6,4" />}
        {layers.iso && <LegendItem color={CHART.efficiency} label="Iso-efficiency" width={1} />}
        {layers.power && <LegendItem color={CHART.power} label="Constant power (motor sizes)" width={1.25} dash="2,3" />}
        <span className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden="true"><path d="M1,7H13M7,1V13" stroke={CHART.duty} strokeWidth="2.5" /></svg>
          Duty point
        </span>
        {showSystem && <LegendItem color={CHART.system} label="System curve / operating point" dash="8,4" />}
        {bepFlow !== null && (
          <>
            <Band color={CHART.preferred} line={PALETTE.brand.line} label={`Preferred ${POR_LIMITS_PCT.min}–${POR_LIMITS_PCT.max}% BEP`} />
            <Band color={CHART.allowable} line={PALETTE.line.strong} label={`Allowable ${AOR_LIMITS_PCT.min}–${AOR_LIMITS_PCT.max}% BEP`} />
          </>
        )}
      </div>
    </div>
  );
}

function LegendItem({ color, label, width = 2, dash }: { color: string; label: string; width?: number; dash?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="24" height="6" aria-hidden="true">
        <line x1="0" x2="24" y1="3" y2="3" stroke={color} strokeWidth={width} strokeDasharray={dash} />
      </svg>
      {label}
    </span>
  );
}

function Band({ color, line, label }: { color: string; line: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="inline-block h-3 w-4 rounded-sm border" style={{ background: color, borderColor: line }} />
      {label}
    </span>
  );
}
