import { meridionalSection, toXY, vaneCenterline, voluteOutline, type Point, type PolarPoint } from '@magnum-opus/shared';
import { useMorph } from '../../lib/motion';
import { useUnits } from '../../lib/units';
import { CHART, PALETTE } from '../../lib/palette';

// Schematic sketches drawn from the recorded dimensions, so that a wrong value
// (a diameter typed in the wrong field, an angle off by ten degrees) is visible
// at a glance. Proportions are true; vane and casing shapes are idealized. When a
// dimension changes the drawing reshapes to it; the labels show the value itself.

const LINE = PALETTE.ink.soft;
const FAINT = CHART.axis;
const VANE = PALETTE.brand.DEFAULT;
const METAL = PALETTE.tone.strong; // cut through
const FACE = PALETTE.brand.soft; // seen from the front
const PASSAGE = PALETTE.ground;
const DIM = PALETTE.ink.soft;
const TRIM = CHART.changed;

export interface ImpellerSketchDims {
  d2: number | null; b2: number | null; d1: number | null; dHub: number | null;
  beta1: number | null; beta2: number | null; z: number | null; wrap: number | null; t2: number | null;
  /** A trimmed or modified diameter to mark inside the full one */
  d2Marked?: number | null;
  /** An enlarged eye to mark outside the present one */
  d1Marked?: number | null;
}

/** The dimensions on their way to new values. A count of vanes has no in-between. */
function useMorphed<T extends object>(target: T, from: T | undefined, whole: keyof T): T {
  return { ...useMorph(target, { from }), [whole]: target[whole] };
}

/** The ring between two radii: metal that a modification takes away. */
function Removed({ inner, outer }: { inner: number; outer: number }) {
  const circle = (r: number) => `M${r},0 A${r},${r} 0 1 0 ${-r},0 A${r},${r} 0 1 0 ${r},0 Z`;
  return <path d={`${circle(outer)} ${circle(inner)}`} fill={TRIM} fillOpacity={0.25} fillRule="evenodd" />;
}

function Missing({ what }: { what: string }) {
  return <p className="text-xs text-ink-muted py-6 text-center">Enter {what} to see this view.</p>;
}

function Caption({ children }: { children: React.ReactNode }) {
  return <figcaption className="mt-2 text-center text-xs text-ink-muted">{children}</figcaption>;
}

/** Text label for a dimension, placed in drawing coordinates. */
function Label({ x, y, text, anchor = 'middle', size }: { x: number; y: number; text: string; anchor?: 'start' | 'middle' | 'end'; size: number }) {
  return <text x={x} y={y} fontSize={size} fill={DIM} textAnchor={anchor} fontWeight="500" paintOrder="stroke" stroke="#fff" strokeWidth={size * 0.3} strokeLinejoin="round">{text}</text>;
}

const path = (pts: Point[], flipY = true) => pts.map((p, k) => `${k ? 'L' : 'M'}${p.x.toFixed(2)},${(flipY ? -p.y : p.y).toFixed(2)}`).join(' ');
const polarPath = (pts: PolarPoint[], rotate = 0) => path(pts.map(p => toXY(p, rotate)));

/** Front (plan) view of the impeller: eye, hub, vanes and periphery. */
export function ImpellerPlanSketch({ g: target, from, d3 }: { g: ImpellerSketchDims; /** Dimensions to start from and reshape */ from?: ImpellerSketchDims; d3?: number | null }) {
  const u = useUnits();
  const g = useMorphed(target, from, 'z');
  if (!(target.d2 && g.d2 && g.d2 > 0)) return <Missing what="the impeller diameter" />;
  const r2 = g.d2 / 2;
  const r1 = g.d1 && g.d1 > 0 && g.d1 < g.d2 ? g.d1 / 2 : null;
  const rh = g.dHub && g.dHub > 0 ? g.dHub / 2 : null;
  const rOuter = Math.max(r2, d3 ? d3 / 2 : 0);
  const pad = rOuter * 0.2;
  const size = rOuter * 2 + pad * 2;
  const font = size / 25;
  const sw = size / 300;
  const vane = r1 && g.z && g.z > 0
    ? vaneCenterline(r1, r2, g.beta1 ?? 20, g.beta2 ?? 22.5, g.wrap)
    : [];
  const assumed = [
    g.beta1 == null && vane.length ? 'inlet angle 20°' : null,
    g.beta2 == null && vane.length ? 'outlet angle 22.5°' : null,
  ].filter(Boolean);
  return (
    <figure className="m-0">
      <svg viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} className="w-full h-auto max-h-80" role="img"
        aria-label={`Front view of the impeller, ${g.z ?? 'unknown number of'} vanes, diameter ${u.val(target.d2, 'length')}`}>
        {d3 && d3 > g.d2 && <circle r={d3 / 2} fill="none" stroke={FAINT} strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 4}`} />}
        <circle r={r2} fill={FACE} stroke={LINE} strokeWidth={sw * 1.5} />
        {g.d2Marked && g.d2Marked < g.d2 && <circle r={g.d2Marked / 2} fill="none" stroke={TRIM} strokeWidth={sw * 1.2} strokeDasharray={`${sw * 5} ${sw * 3}`} />}
        {g.d2Marked && g.d2Marked < g.d2 && <Removed inner={g.d2Marked / 2} outer={r2} />}
        {vane.length > 0 && Array.from({ length: g.z! }, (_, k) => (
          <path key={k} d={polarPath(vane, (2 * Math.PI * k) / g.z!)} fill="none" stroke={VANE}
            strokeWidth={Math.max(sw * 1.5, (g.t2 ?? 0) * 0.8)} strokeLinecap="round" />
        ))}
        {r1 && <circle r={r1} fill="#fff" stroke={LINE} strokeWidth={sw} />}
        {r1 && g.d1Marked && g.d1Marked > r1 * 2 && <Removed inner={r1} outer={g.d1Marked / 2} />}
        {r1 && g.d1Marked && g.d1Marked > r1 * 2 && <circle r={g.d1Marked / 2} fill="none" stroke={TRIM} strokeWidth={sw * 1.2} strokeDasharray={`${sw * 5} ${sw * 3}`} />}
        {rh && <circle r={rh} fill={METAL} stroke={LINE} strokeWidth={sw} />}
        <line x1={-rOuter - pad * 0.5} x2={rOuter + pad * 0.5} y1={0} y2={0} stroke={FAINT} strokeWidth={sw * 0.6} strokeDasharray={`${sw * 8} ${sw * 3} ${sw * 2} ${sw * 3}`} />
        <line y1={-rOuter - pad * 0.5} y2={rOuter + pad * 0.5} x1={0} x2={0} stroke={FAINT} strokeWidth={sw * 0.6} strokeDasharray={`${sw * 8} ${sw * 3} ${sw * 2} ${sw * 3}`} />
        <Label x={0} y={-r2 - font * 0.5} text={`D2 ${u.val(target.d2, 'length')}`} size={font} />
        {d3 && d3 > g.d2 && <Label x={0} y={d3 / 2 + font * 1.2} text={`D3 ${u.val(d3, 'length')}`} size={font} />}
      </svg>
      <Caption>
        Front view{g.z ? `, ${g.z} vanes` : ''}{r1 ? `, eye ${u.val(target.d1, 'length')}` : ''}{target.wrap ? `, ${target.wrap}° wrap` : ''}
        {assumed.length > 0 && ` (assumed ${assumed.join(', ')})`}
      </Caption>
    </figure>
  );
}

/** Section through the axis: eye, hub, shroud and outlet width. */
export function ImpellerSectionSketch({ g: target }: { g: ImpellerSketchDims }) {
  const u = useUnits();
  const g = useMorphed(target, undefined, 'z');
  const m = g.d2 && g.b2 && g.d1 ? meridionalSection({ d2: g.d2, b2: g.b2, d1: g.d1, dHub: g.dHub ?? 0 }) : null;
  if (!m || !g.d2) {
    return <Missing what={g.d2 && g.b2 && g.d1 ? 'an eye diameter between the hub and the impeller diameter' : 'D2, b2 and D1'} />;
  }
  const d2 = g.d2;
  const r2 = d2 / 2;
  const wall = Math.max(d2 * 0.012, 2);
  const padX = r2 * 0.75, padY = r2 * 0.22;
  const w = m.length + padX * 2, h = d2 + padY * 2;
  const font = h / 25;
  const sw = h / 300;
  const hubEnd = m.hub[m.hub.length - 1], shroudEnd = m.shroud[m.shroud.length - 1];
  // Metal: hub disc behind the passage and shroud in front of it, as thin walls following the passage
  const half = (flip: 1 | -1) => (
    <g transform={flip === 1 ? undefined : 'scale(1,-1)'}>
      <path d={`${path(m.hub)} L${hubEnd.x + wall},${-hubEnd.y} L${hubEnd.x + wall},0 L0,0 Z`} fill={METAL} stroke={LINE} strokeWidth={sw} />
      <path d={`${path(m.shroud)} L${shroudEnd.x - wall},${-shroudEnd.y} ${m.shroud.slice().reverse().map(p => `L${(p.x - wall).toFixed(2)},${(-p.y - wall).toFixed(2)}`).join(' ')} Z`}
        fill={METAL} stroke={LINE} strokeWidth={sw} />
      <path d={`${path(m.shroud.slice(Math.round(m.shroud.length * 0.42)))} L${hubEnd.x},${-hubEnd.y} ${m.hub.slice(Math.round(m.hub.length * 0.5)).reverse().map(p => `L${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(' ')} Z`}
        fill={VANE} fillOpacity={0.3} stroke="none" />
      <line x1={m.leadingEdge[0].x} y1={-m.leadingEdge[0].y} x2={m.leadingEdge[1].x} y2={-m.leadingEdge[1].y} stroke={VANE} strokeWidth={sw * 1.5} />
      <line x1={shroudEnd.x} y1={-r2} x2={hubEnd.x} y2={-r2} stroke={VANE} strokeWidth={sw * 1.5} />
      {g.d2Marked && g.d2Marked < d2 && (
        <line x1={shroudEnd.x - wall * 3} x2={hubEnd.x + wall * 3} y1={-g.d2Marked / 2} y2={-g.d2Marked / 2} stroke={TRIM} strokeWidth={sw * 1.2} strokeDasharray={`${sw * 5} ${sw * 3}`} />
      )}
    </g>
  );
  return (
    <figure className="m-0">
      <svg viewBox={`${-padX} ${-h / 2} ${w} ${h}`} className="w-full h-auto max-h-80" role="img"
        aria-label={`Section through the impeller: outlet width ${u.val(target.b2, 'length')}, eye ${u.val(target.d1, 'length')}`}>
        {half(1)}
        {half(-1)}
        <line x1={-padX * 0.8} x2={m.length + padX * 0.8} y1={0} y2={0} stroke={FAINT} strokeWidth={sw * 0.6} strokeDasharray={`${sw * 8} ${sw * 3} ${sw * 2} ${sw * 3}`} />
        {/* Flow arrow into the eye */}
        <path d={`M${-padX * 0.75},${-(g.d1! / 2) * 0.55} h${padX * 0.5}`} stroke={DIM} strokeWidth={sw} markerEnd="url(#sketch-arrow)" />
        <defs>
          <marker id="sketch-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
            <path d="M0,0 L10,5 L0,10 Z" fill={DIM} />
          </marker>
        </defs>
        <Label x={(shroudEnd.x + hubEnd.x) / 2} y={-r2 - font * 0.6} text={`b2 ${u.val(target.b2, 'length')}`} size={font} />
        <Label x={hubEnd.x + wall + font * 0.5} y={-r2 * 0.55} text={`D2 ${u.val(target.d2, 'length')}`} anchor="start" size={font} />
        <Label x={-font * 0.4} y={-g.d1! / 2 - font * 0.5} text={`D1 ${u.val(target.d1, 'length')}`} anchor="end" size={font} />
        {g.dHub ? <Label x={-font * 0.4} y={g.dHub / 2 + font * 1.3} text={`hub ${u.val(target.dHub, 'length')}`} anchor="end" size={font} /> : null}
      </svg>
      <Caption>Section through the axis; the vane is shaded</Caption>
    </figure>
  );
}

export interface VoluteSketchDims {
  d3: number | null; a3: number | null; b3: number | null; throats: number;
  /** Impeller to draw inside the casing */
  d2?: number | null;
  /** A modified cutwater diameter to mark */
  d3Marked?: number | null;
}

/** Plan view of the volute: base circle, spiral wall, cutwater, throat and discharge. */
export function VolutePlanSketch({ g: target, from }: { g: VoluteSketchDims; /** Dimensions to start from and reshape */ from?: VoluteSketchDims }) {
  const u = useUnits();
  const g = useMorphed(target, from, 'throats');
  const v = g.d3 && g.a3 && g.b3 ? voluteOutline({ d3: g.d3, a3: g.a3, b3: g.b3, throats: g.throats }) : null;
  if (!v || !g.d3) return <Missing what="D3, A3 and b3" />;
  const r3 = g.d3 / 2;
  const rMax = v.rThroatOuter;
  const nozzle = rMax * 0.45;
  const pad = rMax * 0.16;
  const sw = rMax / 150;
  const font = rMax / 9;
  // The wall runs counter-clockwise from the cutwater on the +x axis; the discharge leaves upward (−y on screen)
  const wall = v.wall.map(p => toXY(p));
  const end = wall[wall.length - 1];
  const minX = -rMax - pad, maxX = rMax + pad, minY = -rMax - nozzle - pad, maxY = rMax + pad;
  return (
    <figure className="m-0">
      <svg viewBox={`${minX} ${minY} ${maxX - minX} ${maxY - minY}`} className="w-full h-auto max-h-96" role="img"
        aria-label={`Plan view of the volute: throat area ${u.val(target.a3, 'area')}, cutwater diameter ${u.val(target.d3, 'length')}`}>
        <path d={`M${r3},0 L${r3},${-nozzle - rMax * 0.25} L${end.x},${-nozzle - rMax * 0.25} L${end.x},0 ${wall.slice().reverse().map(p => `L${p.x.toFixed(2)},${(-p.y).toFixed(2)}`).join(' ')} Z`}
          fill={PASSAGE} stroke={LINE} strokeWidth={sw * 1.5} strokeLinejoin="round" />
        <circle r={r3} fill="none" stroke={FAINT} strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 4}`} />
        {v.splitter && <path d={polarPath(v.splitter)} fill="none" stroke={LINE} strokeWidth={sw * 2.5} strokeLinecap="round" />}
        {v.splitter && <path d={`M${v.splitter[v.splitter.length - 1].r},0 V${-nozzle * 0.9}`} stroke={LINE} strokeWidth={sw * 2.5} strokeLinecap="round" />}
        {g.d2 && g.d2 > 0 && g.d2 < g.d3 * 1.02 && <circle r={g.d2 / 2} fill={FACE} stroke={VANE} strokeWidth={sw * 1.2} />}
        {g.d3Marked && g.d3Marked > g.d3 && <Removed inner={r3} outer={g.d3Marked / 2} />}
        {g.d3Marked && g.d3Marked > g.d3 && <circle r={g.d3Marked / 2} fill="none" stroke={TRIM} strokeWidth={sw} strokeDasharray={`${sw * 5} ${sw * 3}`} />}
        {/* Throat */}
        <line x1={r3} x2={end.x} y1={0} y2={0} stroke={VANE} strokeWidth={sw * 2} />
        <circle cx={r3} cy={0} r={sw * 3} fill={LINE} />
        <Label x={(r3 + end.x) / 2} y={font * 1.3} text="throat" size={font} />
        <Label x={0} y={-nozzle - rMax * 0.25 - font * 0.6} text={`A3 ${u.val(target.a3, 'area')}`} size={font} />
        <Label x={0} y={r3 * 0.55} text={`D3 ${u.val(target.d3, 'length')}`} size={font} />
        {g.d2 && g.d2 < g.d3 * 1.02 ? <Label x={0} y={-font * 0.4} text={`D2 ${u.val(target.d2, 'length')}`} size={font} /> : null}
      </svg>
      <Caption>
        Plan view, {g.throats === 2 ? 'double volute' : 'single volute'}; throat {u.val(v.throatHeight.toFixed(1), 'length')} high by {u.val(target.b3, 'length')} wide
        {g.throats === 2 ? ' each' : ''}
      </Caption>
    </figure>
  );
}
