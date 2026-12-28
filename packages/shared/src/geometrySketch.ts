// Outlines for the impeller and volute sketches, generated from the recorded
// dimensions. The sketches are schematic: they show proportions so that a wrong
// dimension stands out, not the true vane or casing shape.
//
// Millimetres and radians. Pure: no database, no I/O, no DOM.

export interface PolarPoint { r: number; theta: number }
export interface Point { x: number; y: number }

const rad = (deg: number) => (deg * Math.PI) / 180;

/**
 * Centre line of one vane from the inlet radius to the outlet radius. The vane
 * angle (measured from the tangent) goes from β1 at the inlet to β2 at the outlet,
 * with dθ = dr / (r·tan β). When a wrap angle is given the vane is laid flatter or
 * steeper between its ends to sweep exactly that angle, and keeps β1 and β2 at the
 * ends, where they decide the flow. A wrap too short for that stretches the whole curve.
 */
export function vaneCenterline(r1: number, r2: number, beta1Deg: number, beta2Deg: number, wrapDeg?: number | null, steps = 48): PolarPoint[] {
  if (!(r1 > 0 && r2 > r1)) return [];
  const cot = (s: number) => 1 / Math.tan(Math.max(rad(3), rad(beta1Deg + (beta2Deg - beta1Deg) * s)));
  const between = (s: number) => 4 * s * (1 - s);
  /** Angle swept by a curve whose cotangent of β is f */
  const sweep = (f: (s: number) => number): PolarPoint[] => {
    const pts: PolarPoint[] = [{ r: r1, theta: 0 }];
    for (let k = 1; k <= steps; k++) {
      const s = (k - 0.5) / steps;
      pts.push({ r: r1 + ((r2 - r1) * k) / steps, theta: pts[k - 1].theta + (((r2 - r1) / steps) * f(s)) / (r1 + (r2 - r1) * s) });
    }
    return pts;
  };
  const natural = sweep(cot);
  if (!(wrapDeg && wrapDeg > 0)) return natural;
  const missing = rad(wrapDeg) - natural[steps].theta;
  const bow = missing / sweep(between)[steps].theta;
  if (Math.min(...natural.map((_, k) => cot(k / steps) + bow * between(k / steps))) > 0.25) return sweep(s => cot(s) + bow * between(s));
  const stretch = rad(wrapDeg) / natural[steps].theta;
  return natural.map(p => ({ r: p.r, theta: p.theta * stretch }));
}

/** Wrap angle (degrees) the vane angles alone would give. */
export function naturalWrapDeg(r1: number, r2: number, beta1Deg: number, beta2Deg: number): number {
  const pts = vaneCenterline(r1, r2, beta1Deg, beta2Deg);
  return pts.length ? (pts[pts.length - 1].theta * 180) / Math.PI : 0;
}

export function toXY(p: PolarPoint, rotate = 0): Point {
  return { x: p.r * Math.cos(p.theta + rotate), y: p.r * Math.sin(p.theta + rotate) };
}

export interface MeridionalInput { d2: number; b2: number; d1: number; dHub: number }

export interface MeridionalSection {
  /** Hub (back) wall, from the eye to the outlet. x is axial, y is radius. */
  hub: Point[];
  /** Shroud (front) wall, from the eye to the outlet */
  shroud: Point[];
  /** Vane leading edge, shroud to hub */
  leadingEdge: [Point, Point];
  /** Axial length of the section */
  length: number;
}

function quadratic(p0: Point, c: Point, p1: Point, steps: number): Point[] {
  const out: Point[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = k / steps, u = 1 - t;
    out.push({ x: u * u * p0.x + 2 * u * t * c.x + t * t * p1.x, y: u * u * p0.y + 2 * u * t * c.y + t * t * p1.y });
  }
  return out;
}

/**
 * Meridional (axial) section through the flow passage: the flow enters axially
 * through the eye between hub and shroud and leaves radially through width b2.
 */
export function meridionalSection(g: MeridionalInput, steps = 24): MeridionalSection | null {
  const r2 = g.d2 / 2, r1 = g.d1 / 2, rh = g.dHub / 2;
  if (!(r2 > 0 && g.b2 > 0 && r1 > rh && r2 > r1 && rh >= 0)) return null;
  const passage = r1 - rh;
  const length = g.b2 + passage * 0.9 + (r2 - r1) * 0.12;
  const hub = quadratic({ x: 0, y: rh }, { x: length, y: rh }, { x: length, y: r2 }, steps);
  const xs = length - g.b2;
  const shroud = quadratic({ x: 0, y: r1 }, { x: xs, y: r1 }, { x: xs, y: r2 }, steps);
  const at = (pts: Point[], t: number) => pts[Math.round(t * steps)];
  return { hub, shroud, leadingEdge: [at(shroud, 0.42), at(hub, 0.5)], length };
}

export interface VoluteInput {
  /** Cutwater (base circle) diameter */
  d3: number;
  /** Total throat area */
  a3: number;
  /** Volute width at the base circle */
  b3: number;
  /** 1 for a single volute, 2 for a double volute */
  throats: number;
}

export interface VoluteOutline {
  /** Outer wall from the cutwater round to the throat, counter-clockwise */
  wall: PolarPoint[];
  /** Radial height of the passage at the throat */
  throatHeight: number;
  /** Outer wall radius at the throat */
  rThroatOuter: number;
  /** Splitter rib of a double volute, when there is one */
  splitter: PolarPoint[] | null;
}

/**
 * Plan outline of a volute whose passage area grows in proportion to the angle
 * from the cutwater (constant mean velocity), with a rectangular passage of
 * width b3. A double volute has a second cutwater at 180° and each passage
 * carries half the flow.
 */
export function voluteOutline(g: VoluteInput, steps = 72): VoluteOutline | null {
  if (!(g.d3 > 0 && g.a3 > 0 && g.b3 > 0)) return null;
  const r3 = g.d3 / 2;
  const throats = g.throats >= 2 ? 2 : 1;
  const throatHeight = g.a3 / throats / g.b3;
  const sweep = 2 * Math.PI;
  const wall: PolarPoint[] = [];
  for (let k = 0; k <= steps; k++) {
    const theta = (sweep * k) / steps;
    // Single: the passage grows over the full turn. Double: the first passage grows
    // over half a turn, then runs outside the splitter at constant height while the
    // second passage grows inside it.
    const outer = throats === 2
      ? throatHeight * Math.min(1, theta / Math.PI) + (theta > Math.PI ? (throatHeight * (theta - Math.PI)) / Math.PI : 0)
      : (throatHeight * theta) / sweep;
    wall.push({ r: r3 + outer, theta });
  }
  let splitter: PolarPoint[] | null = null;
  if (throats === 2) {
    splitter = [];
    for (let k = 0; k <= steps / 2; k++) {
      const theta = Math.PI + (Math.PI * k) / (steps / 2);
      splitter.push({ r: r3 + throatHeight * (k / (steps / 2)), theta });
    }
  }
  return { wall, throatHeight, rThroatOuter: wall[wall.length - 1].r, splitter };
}
