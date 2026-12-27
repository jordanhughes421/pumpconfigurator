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
  /** Light colors and no hover readout, for the printable data sheet. */
  light?: boolean;
  /** The same pump on water, drawn faintly behind curveSet when the liquid's viscosity corrects it. */
  waterCurveSet?: CurveSet | null;
  /** The Simple view: the curve and its trim range, without overlay switches and downloads. */
  simple?: boolean;
}

type Pt = [number, number];

const MARGIN_WIDE = { top: 22, right: 60, bottom: 20, left: 60 };
// Narrow screens: tighter side margins so the plot keeps most of the width.
const MARGIN_NARROW = { top: 22, right: 40, bottom: 20, left: 44 };
const NARROW_BELOW = 520;
const MAIN_H = 380;
const SMALL_H = 130;
const PANEL_GAP = 26;
const X_AXIS_H = 38;
const STEPS = 200;

const DARK = {
  axis: '#3f3f46',
  grid: '#27272a',
  tick: '#a1a1aa',
  label: '#71717a',
  head: '#3b82f6',
  headAxis: '#60a5fa',
  eff: '#4ade80',
  power: '#a78bfa',
  npsh: '#f472b6',
  duty: '#ef4444',
  system: '#f97316',
  envelope: '#71717a',
  por: '#16a34a',
  aor: '#ca8a04',
  aorText: '#eab308',
  dutyText: '#fca5a5',
  halo: '#09090b',
  hover: '#d4d4d8',
};
// Light palette for the printable data sheet.
const LIGHT: typeof DARK = {
  ...DARK,
  axis: '#a1a1aa',
  grid: '#e4e4e7',
  tick: '#52525b',
  label: '#52525b',
  head: '#2563eb',
  headAxis: '#2563eb',
  eff: '#15803d',
  power: '#7c3aed',
  npsh: '#db2777',
  duty: '#dc2626',
  envelope: '#71717a',
  aorText: '#a16207',
  dutyText: '#b91c1c',
  halo: '#ffffff',
  hover: '#52525b',
};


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
  systemHStatic, systemK, minImpellerMm, maxImpellerMm, motorPowerKw = null, systemStaticRange = 0, light = false, waterCurveSet = null, simple = false,
}: Props) {
  const C = light ? LIGHT : DARK;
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
    const titleOffset = narrow ? 32 : 44;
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

    const styleAxis = (sel: d3.Selection<SVGGElement, unknown, null, undefined>, color = C.tick, size = '11px') => {
      sel.selectAll('text').attr('fill', color).style('font-size', size);
      sel.selectAll('line').attr('stroke', C.axis);
      sel.select('.domain').attr('stroke', C.axis);
    };
    const gridY = (g: d3.Selection<SVGGElement, unknown, null, undefined>, scale: d3.ScaleLinear<number, number>, ticks: number) => {
      g.append('g').selectAll('line').data(scale.ticks(ticks)).join('line')
        .attr('x1', 0).attr('x2', innerW)
        .attr('y1', d => scale(d)).attr('y2', d => scale(d))
        .attr('stroke', C.grid).attr('stroke-width', 1);
    };
    const gridX = (g: d3.Selection<SVGGElement, unknown, null, undefined>, h: number) => {
      g.append('g').selectAll('line').data(xD.ticks(xTicks)).join('line')
        .attr('x1', d => xD(d)).attr('x2', d => xD(d))
        .attr('y1', 0).attr('y2', h)
        .attr('stroke', C.grid).attr('stroke-width', 1);
    };
    const lineFor = (y: d3.ScaleLinear<number, number>) =>
      d3.line<Pt>().x(d => x(d[0])).y(d => y(d[1])).curve(d3.curveMonotoneX);

    // ───────────────────────── Main panel: head + efficiency ─────────────────────────
    const g = svg.append('g').attr('transform', `translate(${MARGIN.left},${MARGIN.top})`);
    const plot = g.append('g').attr('clip-path', `url(#${uid}-main)`);

    // Operating regions around the true BEP
    if (bepFlow && bepFlow > 0) {
      const band = (lim: { min: number; max: number }, color: string, opacity: number) => {
        const x0 = x(bepFlow * lim.min / 100), x1 = x(bepFlow * lim.max / 100);
        plot.append('rect').attr('x', x0).attr('y', 0).attr('width', x1 - x0).attr('height', mainInnerH)
          .attr('fill', color).attr('opacity', opacity);
      };
      band(AOR_LIMITS_PCT, C.aor, 0.05);
      band(POR_LIMITS_PCT, C.por, 0.09);
    }

    gridY(plot, yH, 6);
    gridX(plot, mainInnerH);

    if (bepFlow && bepFlow > 0) {
      plot.append('line').attr('x1', x(bepFlow)).attr('x2', x(bepFlow)).attr('y1', 0).attr('y2', mainInnerH)
        .attr('stroke', C.por).attr('stroke-width', 1).attr('stroke-dasharray', '2,3').attr('opacity', 0.8);
      g.append('text').attr('x', x(bepFlow)).attr('y', -8).attr('text-anchor', 'middle')
        .attr('fill', C.eff).style('font-size', '10px').text(`BEP ${u.num(bepFlow, 'flow', 0)}`);
      const porLeft = x(bepFlow * POR_LIMITS_PCT.min / 100);
      const aorLeft = x(bepFlow * AOR_LIMITS_PCT.min / 100);
      plot.append('text').attr('x', porLeft + 4).attr('y', mainInnerH - 6)
        .attr('fill', C.eff).attr('opacity', 0.7).style('font-size', '9px').text('preferred');
      plot.append('text').attr('x', aorLeft - 4).attr('y', mainInnerH - 6).attr('text-anchor', 'end')
        .attr('fill', C.aorText).attr('opacity', 0.7).style('font-size', '9px').text('allowable');
    }

    // Axes
    g.append('g').attr('transform', `translate(0,${mainInnerH})`)
      .call(d3.axisBottom(xD).ticks(xTicks).tickFormat(() => '')).call(styleAxis);
    g.append('g').call(d3.axisLeft(yHD).ticks(6)).call(s => styleAxis(s, C.headAxis));
    // With iso-efficiency lines on, they carry efficiency; the single curve and its axis step aside.
    const showEffCurve = isoLines.length === 0;
    if (showEffCurve) {
      g.append('g').attr('transform', `translate(${innerW},0)`)
        .call(d3.axisRight(yE).ticks(5)).call(s => styleAxis(s, C.eff));
    }
    g.append('text').attr('transform', 'rotate(-90)').attr('x', -mainInnerH / 2).attr('y', -titleOffset)
      .attr('text-anchor', 'middle').attr('fill', C.headAxis).style('font-size', '11px').text(`Head (${u.label('head')})`);
    if (showEffCurve) g.append('text').attr('transform', 'rotate(90)').attr('x', mainInnerH / 2).attr('y', -innerW - titleOffset)
      .attr('text-anchor', 'middle').attr('fill', C.eff).style('font-size', '11px').text('Efficiency (%)');

    const dia = (mm: number) => (u.system === 'us' ? `${u.num(mm, 'length')}"` : `${Math.round(mm)}`);
    // Trim envelope (min / max impeller) with end labels
    const envelope = (pts: Pt[], label: string, dy: number) => {
      if (pts.length === 0) return;
      plot.append('path').datum(pts).attr('d', lineFor(yH))
        .attr('fill', 'none').attr('stroke', C.envelope).attr('stroke-width', 1).attr('stroke-dasharray', '4,4');
      const end = pts[pts.length - 1];
      // Beside the curve end when there is room; otherwise at the shutoff end,
      // above (max) or below (min) the line, clear of the efficiency labels.
      const fits = x(end[0]) + 4 + label.length * 5 <= innerW;
      g.append('text')
        .attr('x', fits ? x(end[0]) + 4 : 6)
        .attr('y', fits ? yH(end[1]) + 3 : yH(pts[0][1]) + dy)
        .attr('text-anchor', 'start')
        .attr('fill', C.tick).style('font-size', '9px').text(label);
    };
    envelope(maxTrimPoints, `Ø${dia(maxImpellerMm)} max`, -5);
    envelope(minTrimPoints, `Ø${dia(minImpellerMm)} min`, 12);

    // Curve family: intermediate trims and iso-efficiency lines, kept faint behind the selected curve.
    for (const { d, set } of familySets) {
      const pts = sample(set.HQ);
      plot.append('path').datum(pts).attr('d', lineFor(yH))
        .attr('fill', 'none').attr('stroke', C.envelope).attr('stroke-width', 0.8).attr('opacity', 0.55);
      const end = pts[pts.length - 1];
      if (end && x(end[0]) + 30 <= innerW) {
        g.append('text').attr('x', x(end[0]) + 4).attr('y', yH(end[1]) + 3)
          .attr('fill', C.tick).style('font-size', '9px').attr('opacity', 0.8).text(`Ø${dia(d)}`);
      }
    }
    const isoLine = d3.line<Pt>().x(d => x(d[0])).y(d => yH(d[1])).curve(d3.curveNatural);
    for (const iso of isoLines) {
      for (const branch of [iso.left, iso.right]) {
        if (branch.length < 2) continue;
        plot.append('path').datum(branch).attr('d', isoLine)
          .attr('fill', 'none').attr('stroke', C.eff).attr('stroke-width', 0.8).attr('opacity', 0.45);
        // Label at the top end (largest trim), where printed pump curves put it.
        const topPt = branch[branch.length - 1];
        // Right-hand labels end at the line, so they stay clear of the trim label past the curve end.
        g.append('text').attr('x', x(topPt[0]) + (branch === iso.right ? 3 : 0)).attr('y', Math.max(yH(topPt[1]) - 4, 8))
          .attr('text-anchor', branch === iso.right ? 'end' : 'middle').attr('fill', C.eff).style('font-size', '9px').attr('opacity', 0.8)
          .text(`${iso.level}%`);
      }
    }
    // Constant-power lines at standard motor ratings, labelled at the smallest trim.
    for (const line of powerLines) {
      plot.append('path').datum(line.pts).attr('d', isoLine)
        .attr('fill', 'none').attr('stroke', C.power).attr('stroke-width', 0.9)
        .attr('stroke-dasharray', '2,3').attr('opacity', 0.8);
      const end = line.pts[0];
      const rating = line.kw * u.factor('power');
      g.append('text').attr('x', x(end[0])).attr('y', Math.min(yH(end[1]) + 11, mainInnerH - 16))
        .attr('text-anchor', 'middle').attr('fill', C.power).style('font-size', '9px')
        .attr('paint-order', 'stroke').attr('stroke', C.halo).attr('stroke-width', 2.5)
        .text(`${Number(rating.toPrecision(3))} ${u.label('power')}`);
    }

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
        plot.append('path').datum(sysPoints).attr('d', band).attr('fill', C.system).attr('opacity', 0.12);
      }
      plot.append('path').datum(sysPoints).attr('d', lineFor(yH))
        .attr('fill', 'none').attr('stroke', C.system).attr('stroke-width', 1.5).attr('stroke-dasharray', '4,2');
    }

    // Efficiency, then head on top
    if (showEffCurve) plot.append('path').datum(eqPoints).attr('d', lineFor(yE))
      .attr('fill', 'none').attr('stroke', C.eff).attr('stroke-width', 1.5).attr('stroke-dasharray', '6,3');
    if (waterHqPoints.length > 0) {
      plot.append('path').datum(waterHqPoints).attr('d', lineFor(yH))
        .attr('fill', 'none').attr('stroke', C.head).attr('stroke-width', 1.2).attr('stroke-dasharray', '1,3').attr('opacity', 0.7);
      const wEnd = waterHqPoints[waterHqPoints.length - 1];
      g.append('text').attr('x', Math.min(x(wEnd[0]) + 4, innerW - 30)).attr('y', yH(wEnd[1]) + 12)
        .attr('fill', C.tick).style('font-size', '9px').text('water');
    }
    const headPath = plot.append('path').datum(hqPoints).attr('d', lineFor(yH))
      .attr('fill', 'none').attr('stroke', C.head).attr('stroke-width', 2.5);
    drawIn(headPath.node(), elapsed);
    if (hqPoints.length > 0) {
      const end = hqPoints[hqPoints.length - 1];
      g.append('text').attr('x', Math.min(x(end[0]) + 4, innerW - 2)).attr('y', yH(end[1]) + 3)
        .attr('fill', C.headAxis).style('font-size', '10px').style('font-weight', '600')
        .text(`Ø${dia(trim)}`);
    }

    // Duty point (labelled crosshair)
    if (dutyFlow > 0 && dutyHead > 0) {
      const dx = x(dutyFlow), dy = yH(dutyHead);
      g.append('line').attr('x1', dx - 8).attr('x2', dx + 8).attr('y1', dy).attr('y2', dy)
        .attr('stroke', C.duty).attr('stroke-width', 2);
      g.append('line').attr('x1', dx).attr('x2', dx).attr('y1', dy - 8).attr('y2', dy + 8)
        .attr('stroke', C.duty).attr('stroke-width', 2);
      if (dutyPerformance) {
        const met = Math.abs(dutyPerformance.head_m - dutyHead) <= dutyHead * 0.01;
        if (met && onDuty.current === false) ringAt.current = now;
        onDuty.current = met;
      }
      const ring = ringAt.current === null ? Infinity : now - ringAt.current;
      if (ring < 700) {
        g.append('circle').attr('cx', dx).attr('cy', dy).attr('r', 9).attr('fill', 'none').attr('stroke', C.eff).attr('stroke-width', 2)
          .attr('opacity', 0).attr('class', 'anim-ring').style('animation-delay', `${-ring}ms`);
      }
      const onRight = dx < innerW - 150 || dx < innerW / 2;
      g.append('text')
        .attr('x', dx + (onRight ? 12 : -12)).attr('y', dy - 10)
        .attr('text-anchor', onRight ? 'start' : 'end')
        .attr('fill', C.dutyText).style('font-size', '10px')
        .attr('paint-order', 'stroke').attr('stroke', C.halo).attr('stroke-width', 3)
        .text(`Duty ${u.fmt(dutyFlow, 'flow', 0)} · ${u.fmt(dutyHead, 'head')}`);
    }

    // Operating point on the system curve
    if (operatingPoint) {
      const diamond = d3.symbol().type(d3.symbolDiamond).size(80);
      g.append('path').attr('d', diamond()!)
        .attr('transform', `translate(${x(operatingPoint.flow_m3h)},${yH(operatingPoint.head_m)})`)
        .attr('fill', C.system).attr('stroke', '#fff').attr('stroke-width', 0.5);
    }

    // ───────────────────────── Small panels: power and NPSH ─────────────────────────
    const smallPanel = (
      top: number, y: d3.ScaleLinear<number, number>, yD: d3.ScaleLinear<number, number>,
      pts: Pt[], color: string, yLabel: string, withXAxis: boolean,
    ) => {
      const pg = svg.append('g').attr('transform', `translate(${MARGIN.left},${top})`);
      const pp = pg.append('g').attr('clip-path', `url(#${uid}-small)`);
      gridY(pp, yD, 4);
      gridX(pp, SMALL_H);
      pg.append('g').attr('transform', `translate(0,${SMALL_H})`)
        .call(withXAxis ? d3.axisBottom(xD).ticks(xTicks) : d3.axisBottom(xD).ticks(xTicks).tickFormat(() => ''))
        .call(s => styleAxis(s));
      pg.append('g').call(d3.axisLeft(yD).ticks(4)).call(s => styleAxis(s, C.tick, '10px'));
      pg.append('text').attr('transform', 'rotate(-90)').attr('x', -SMALL_H / 2).attr('y', -titleOffset)
        .attr('text-anchor', 'middle').attr('fill', color).style('font-size', '11px').text(yLabel);
      const path = pp.append('path').datum(pts).attr('d', lineFor(y))
        .attr('fill', 'none').attr('stroke', color).attr('stroke-width', 2);
      drawIn(path.node(), elapsed, withXAxis ? 240 : 120);
      // Duty flow guide
      if (dutyFlow > 0) {
        pp.append('line').attr('x1', x(dutyFlow)).attr('x2', x(dutyFlow)).attr('y1', 0).attr('y2', SMALL_H)
          .attr('stroke', C.duty).attr('stroke-width', 1).attr('stroke-dasharray', '3,3').attr('opacity', 0.6);
      }
      return { pg, pp };
    };

    const marker = (
      layer: d3.Selection<SVGGElement, unknown, null, undefined>, q: number, v: number,
      y: d3.ScaleLinear<number, number>, fill: string,
    ) => {
      if (isNaN(v)) return;
      layer.append('circle').attr('cx', x(q)).attr('cy', y(v)).attr('r', 3.5)
        .attr('fill', fill).attr('stroke', C.halo).attr('stroke-width', 1);
    };

    const power = smallPanel(powerTop, yP, yPD, pqPoints, C.power, `Power (${u.label('power')})`, false);
    const npsh = smallPanel(npshTop, yN, yND, npshPoints, C.npsh, `NPSH (${u.label('head')})`, true);
    svg.append('text')
      .attr('x', MARGIN.left + innerW / 2).attr('y', npshTop + SMALL_H + 32)
      .attr('text-anchor', 'middle').attr('fill', C.label).style('font-size', '11px')
      .text(`Flow (${u.label('flow')})`);

    // NPSHa line and margin at the duty flow
    if (npshaM > 0) {
      npsh.pp.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', yN(npshaM)).attr('y2', yN(npshaM))
        .attr('stroke', C.duty).attr('stroke-width', 1).attr('stroke-dasharray', '6,4');
      npsh.pg.append('text').attr('x', innerW - 4).attr('y', yN(npshaM) - 4)
        .attr('text-anchor', 'end').attr('fill', C.duty).style('font-size', '10px').text(`NPSHa ${u.fmt(npshaM, 'head')}`);
      if (dutyPerformance && !isNaN(dutyPerformance.npshr_m)) {
        const margin = npshaM - dutyPerformance.npshr_m;
        const ok = margin >= 0;
        const y0 = yN(Math.max(npshaM, dutyPerformance.npshr_m));
        const y1 = yN(Math.min(npshaM, dutyPerformance.npshr_m));
        npsh.pp.append('rect').attr('x', x(dutyFlow) - 5).attr('width', 10).attr('y', y0).attr('height', Math.max(y1 - y0, 1))
          .attr('fill', ok ? C.por : C.duty).attr('opacity', 0.35);
        npsh.pg.append('text').attr('x', x(dutyFlow) + 10).attr('y', (y0 + y1) / 2 + 3)
          .attr('fill', ok ? C.eff : C.dutyText).style('font-size', '10px')
          .attr('paint-order', 'stroke').attr('stroke', C.halo).attr('stroke-width', 3)
          .text(`margin ${u.fmt(margin, 'head')}`);
      }
    }

    if (motorKw != null) {
      // Non-overloading: the motor covers the power drawn anywhere on the curve.
      const overload = pqPoints.find(d => d[1] > motorKw);
      const color = overload ? C.duty : C.label;
      const rating = `Motor ${u.fmt(motorKw, 'power', u.system === 'us' ? 0 : 1)}`;
      const text = overload
        ? `${rating}: overloads above ${u.fmt(overload[0], 'flow', 0)}`
        : motorOnScale ? `${rating}: non-overloading` : `${rating}: non-overloading (above this scale)`;
      const yLine = motorOnScale ? yP(motorKw) : 0;
      if (motorOnScale) {
        power.pp.append('line').attr('x1', 0).attr('x2', innerW).attr('y1', yLine).attr('y2', yLine)
          .attr('stroke', color).attr('stroke-width', 1).attr('stroke-dasharray', '6,4');
      }
      power.pg.append('text').attr('x', innerW - 4).attr('y', motorOnScale ? Math.max(yLine - 4, 9) : 10)
        .attr('text-anchor', 'end').attr('fill', overload ? C.dutyText : C.label).style('font-size', '10px')
        .attr('paint-order', 'stroke').attr('stroke', C.halo).attr('stroke-width', 3)
        .text(text);
    }

    if (dutyPerformance) {
      marker(power.pg, dutyPerformance.flow_m3h, dutyPerformance.power_kw, yP, C.duty);
      marker(npsh.pg, dutyPerformance.flow_m3h, dutyPerformance.npshr_m, yN, C.duty);
    }
    if (operatingPoint) {
      marker(power.pg, operatingPoint.flow_m3h, operatingPoint.power_kw, yP, C.system);
      marker(npsh.pg, operatingPoint.flow_m3h, operatingPoint.npshr_m, yN, C.system);
    }

    // ───────────────────────── Hover crosshair + readout ─────────────────────────
    const hover = svg.append('g').style('display', 'none').style('pointer-events', 'none');
    const vline = hover.append('line')
      .attr('y1', MARGIN.top).attr('y2', npshTop + SMALL_H)
      .attr('stroke', C.hover).attr('stroke-width', 1).attr('opacity', 0.5);
    const dot = (fill: string) => hover.append('circle').attr('r', 4).attr('fill', fill)
      .attr('stroke', C.halo).attr('stroke-width', 1.5);
    const dH = dot(C.head), dE = dot(C.eff), dP = dot(C.power), dN = dot(C.npsh);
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
        `<div style="display:flex;justify-content:space-between;gap:16px;color:#f4f4f5;margin-bottom:2px"><span>${u.fmt(q, 'flow')}</span><span style="color:#a1a1aa">${pctBep}</span></div>`
        + row(C.head, 'Head', u.fmt(v.head, 'head'))
        + row(C.eff, 'Efficiency', `${fmt(v.efficiency)} %`)
        + row(C.power, 'Power', u.fmt(v.power, 'power'))
        + row(C.npsh, 'NPSHr', u.fmt(v.npshr, 'head'))
        + (isNaN(margin) ? '' : row(margin >= 0 ? C.eff : C.duty, 'NPSH margin', u.fmt(margin, 'head'))),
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
    systemHStatic, systemK, minImpellerMm, maxImpellerMm, motorPowerKw, systemStaticRange, u.system, C, layers, waterCurveSet,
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
  const downloadPng = () => {
    const svg = svgRef.current;
    if (!svg) return;
    const w = svg.width.baseVal.value, h = svg.height.baseVal.value;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('font-family', 'Inter, system-ui, sans-serif');
    copy.querySelectorAll('[data-hover]').forEach(n => n.remove());
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = w * 2; canvas.height = h * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = light ? '#ffffff' : '#09090b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(b => { if (b) save(b, `${fileStem}.png`); }, 'image/png');
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  };

  return (
    <div ref={containerRef} className="w-full relative">
      {!simple && <div className={`flex flex-wrap items-center gap-1.5 mb-2 pl-2 sm:pl-[60px] text-[11px] print:hidden ${light ? 'text-zinc-600' : 'text-zinc-400'}`}>
        <span className="mr-1">Show</span>
        {([['trim', 'Trim range'], ['iso', 'Iso-efficiency'], ['power', 'Power lines']] as [keyof Layers, string][]).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={layers[key]}
            onClick={() => toggleLayer(key)}
            className={`px-2.5 py-1 rounded-full border transition-colors ${
              layers[key]
                ? light ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-blue-500/60 bg-blue-500/15 text-blue-200'
                : light ? 'border-zinc-300 text-zinc-500 hover:border-zinc-400' : 'border-zinc-700 text-zinc-400 hover:border-zinc-500'
            }`}
          >
            {label}
          </button>
        ))}
      </div>}
      <svg ref={svgRef} className="block print:w-full print:h-auto" role="img" aria-label={summary} />
      <div
        ref={tipRef}
        className="absolute hidden pointer-events-none min-w-[170px] px-2.5 py-2 rounded border border-zinc-700 bg-zinc-900/95 text-[11px] font-mono text-zinc-300 shadow-lg"
      />
      <div className={`flex flex-wrap gap-x-4 gap-y-1 mt-2 pl-2 sm:pl-[60px] text-[11px] ${light ? 'text-zinc-600' : 'text-zinc-400'}`}>
        <LegendItem color={C.head} label={waterCurveSet ? 'Head on the liquid (selected trim)' : 'Head (selected trim)'} />
        {waterCurveSet && <LegendItem color={C.head} label="Head on water" dotted />}
        {!isoShown && <LegendItem color={C.eff} label="Efficiency" dashed />}
        {layers.trim && <LegendItem color={C.envelope} label="Min / max impeller" dashed />}
        {layers.iso && <LegendItem color={C.eff} label="Iso-efficiency" thin />}
        {layers.power && <LegendItem color={C.power} label="Constant power (motor sizes)" dotted />}
        {!light && !simple && (
          <span className="flex items-center gap-3 print:hidden order-last w-full sm:w-auto sm:ml-auto">
            <button type="button" onClick={downloadPng} className="underline decoration-dotted underline-offset-2 hover:text-zinc-200">
              Save chart (PNG)
            </button>
            <button type="button" onClick={downloadCsv} className="underline decoration-dotted underline-offset-2 hover:text-zinc-200">
              Curve data (CSV)
            </button>
          </span>
        )}
        <LegendItem color={C.duty} label="Duty point" />
        {showSystem && <LegendItem color={C.system} label="System curve / operating point" dashed />}
        {bepFlow !== null && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm bg-green-600/30 border border-green-700/50" />
            Preferred {POR_LIMITS_PCT.min}–{POR_LIMITS_PCT.max}% BEP
          </span>
        )}
        {bepFlow !== null && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-3 h-3 rounded-sm bg-yellow-600/20 border border-yellow-700/40" />
            Allowable {AOR_LIMITS_PCT.min}–{AOR_LIMITS_PCT.max}% BEP
          </span>
        )}
      </div>
    </div>
  );
}

function LegendItem({ color, label, dashed, dotted, thin }: { color: string; label: string; dashed?: boolean; dotted?: boolean; thin?: boolean }) {
  return (
    <span className="flex items-center gap-1.5">
      <svg width="20" height="6" aria-hidden="true">
        <line x1="0" x2="20" y1="3" y2="3" stroke={color} strokeWidth={thin || dotted ? 1 : 2} strokeDasharray={dashed ? '5,3' : dotted ? '2,3' : undefined} />
      </svg>
      {label}
    </span>
  );
}
