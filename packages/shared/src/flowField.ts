// What the water does inside a pump, for the moving picture on the geometry
// pages: velocities at the impeller inlet, outlet and volute throat at any flow,
// and the path a drop of water takes from the eye to the discharge.
//
// The velocities use the same mean-line relations as hydraulicDesign.ts. The
// paths are schematic: water follows the vanes, then fills the casing evenly.
// It does not show recirculation, wakes or secondary flow.
//
// Millimetres, metres per second, seconds and radians. Pure: no DOM.

import { inletBlockage, outletAreaMm2, throatCount, wiesnerSlip, type ImpellerDims, type VoluteDims } from './hydraulicDesign.js';
import { vaneCenterline, voluteOutline, type PolarPoint } from './geometrySketch.js';

const TURN = 2 * Math.PI;
const deg = (r: number) => (r * 180) / Math.PI;
const rad = (d: number) => (d * Math.PI) / 180;

export interface FlowState {
  outlet: {
    /** Tip speed */
    u: number;
    /** Meridional (through-flow) velocity */
    cm: number;
    /** Tangential velocity of the water, after slip */
    cu: number;
    /** Tangential velocity if the water followed the vane exactly */
    cuNoSlip: number;
    /** Absolute and relative velocity */
    c: number;
    w: number;
  };
  /** Null without an eye diameter */
  inlet: {
    u: number; cm: number; w: number;
    /** Angle the water arrives at, degrees from the tangent */
    flowAngle: number;
    /** Vane angle at the shroud and the angle between the two; null when not recorded */
    vaneAngle: number | null;
    incidence: number | null;
  } | null;
  /** Mean velocity in the throat */
  c3: number;
  /** Velocity the water arrives at the throat with, by free vortex from the impeller */
  cThroat: number;
  /** c3 / cThroat: 1 where impeller and volute match, which is best efficiency */
  match: number;
}

/** Velocities at a flow, or null when a dimension the prediction needs is missing. */
export function flowState(i: ImpellerDims, v: VoluteDims, speedRpm: number, flowM3h: number, doubleSuction = false): FlowState | null {
  if (!(i.d2Mm && i.b2Mm && i.beta2Deg && i.beta2Deg < 90 && i.z && v.a3Mm2 && speedRpm > 0 && flowM3h > 0)) return null;
  const q = flowM3h / 3600;
  const omega = (speedRpm * TURN) / 60;
  const casing = casingDims(i, v);
  const u = (omega * i.d2Mm) / 2000;
  const cm = q / (outletAreaMm2(i) * 1e-6);
  const cuNoSlip = u - cm / Math.tan(rad(i.beta2Deg));
  const cu = cuNoSlip - (1 - wiesnerSlip(i.beta2Deg, i.z)) * u;
  let inlet: FlowState['inlet'] = null;
  const eyeArea = i.d1Mm ? (Math.PI / 4) * (i.d1Mm ** 2 - (i.dHubMm ?? 0) ** 2) * 1e-6 : 0;
  if (i.d1Mm && eyeArea > 0) {
    const u1 = (omega * i.d1Mm) / 2000;
    // Between the vane edges, as in the incidence design check
    const c1 = (q / (doubleSuction ? 2 : 1) / eyeArea) * inletBlockage(i);
    const flowAngle = deg(Math.atan2(c1, u1));
    const vaneAngle = i.beta1ShroudDeg ?? i.beta1HubDeg;
    inlet = { u: u1, cm: c1, w: Math.hypot(u1, c1), flowAngle, vaneAngle, incidence: vaneAngle == null ? null : vaneAngle - flowAngle };
  }
  const c3 = q / (v.a3Mm2 * 1e-6);
  const cThroat = (cu * i.d2Mm) / 2 / (casing.r3 + casing.throatHeight / 2);
  return {
    outlet: { u, cm, cu, cuNoSlip, c: Math.hypot(cu, cm), w: Math.hypot(u - cu, cm) },
    inlet, c3, cThroat, match: cThroat > 0 ? c3 / cThroat : Infinity,
  };
}

/** Casing dimensions, with the same assumptions as the prediction where one is missing. */
function casingDims(i: ImpellerDims, v: VoluteDims) {
  const d3 = v.d3Mm && v.d3Mm > i.d2Mm! * 0.98 ? Math.max(v.d3Mm, i.d2Mm! * 1.01) : i.d2Mm! * 1.07;
  const b3 = v.b3Mm && v.b3Mm > 0 ? v.b3Mm : i.b2Mm! * 1.75;
  const throats = throatCount(v);
  return { r3: d3 / 2, d3, b3, throats, throatHeight: v.a3Mm2! / throats / b3 };
}

export interface FlowGeometry {
  r1: number; r2: number; r3: number;
  z: number;
  /** One vane from eye to tip. The impeller turns toward +θ, so the tip trails at −θ. */
  vane: PolarPoint[];
  /** Casing wall from the cutwater (θ = 0) to the throat, and the rib of a double volute */
  wall: PolarPoint[];
  splitter: PolarPoint[] | null;
  throatHeight: number;
  throats: number;
  /** Outer wall radius at the throat */
  rOuter: number;
  /** Length of the discharge nozzle drawn above the throat */
  nozzle: number;
}

export function flowGeometry(i: ImpellerDims, v: VoluteDims): FlowGeometry | null {
  if (!(i.d2Mm && i.b2Mm && i.z && v.a3Mm2)) return null;
  const casing = casingDims(i, v);
  const outline = voluteOutline({ d3: casing.d3, a3: v.a3Mm2, b3: casing.b3, throats: casing.throats });
  if (!outline) return null;
  const r2 = i.d2Mm / 2;
  const r1 = i.d1Mm && i.d1Mm < i.d2Mm * 0.95 ? i.d1Mm / 2 : r2 * 0.45;
  const b1 = i.beta1HubDeg != null && i.beta1ShroudDeg != null ? (i.beta1HubDeg + i.beta1ShroudDeg) / 2 : i.beta1HubDeg ?? i.beta1ShroudDeg ?? 20;
  return {
    r1, r2, r3: casing.r3, z: i.z,
    vane: vaneCenterline(r1, r2, b1, i.beta2Deg ?? 22.5, i.thetaWrapDeg).map(p => ({ r: p.r, theta: -p.theta })),
    wall: outline.wall, splitter: outline.splitter,
    throatHeight: outline.throatHeight, throats: casing.throats,
    rOuter: outline.rThroatOuter, nozzle: outline.rThroatOuter * 0.7,
  };
}

/** Angle of the vane at a radius, relative to its inlet edge. */
function vaneAngleAt(g: FlowGeometry, r: number): number {
  const at = ((r - g.r1) / (g.r2 - g.r1)) * (g.vane.length - 1);
  const k = Math.max(0, Math.min(g.vane.length - 2, Math.floor(at)));
  return g.vane[k].theta + (g.vane[k + 1].theta - g.vane[k].theta) * Math.min(1, Math.max(0, at - k));
}

/** A drop of water on its way through the pump. x to the right, y up, mm from the shaft. */
export interface Drop {
  zone: 'impeller' | 'gap' | 'casing' | 'nozzle';
  x: number; y: number;
  r: number;
  /** Angle in the casing's frame */
  theta: number;
  /** In the impeller: place between the vanes. In the casing: angle at which it left the impeller. */
  phi: number;
  /** Absolute speed, m/s */
  speed: number;
}

/** A drop entering at the eye, `phi` radians round the impeller, which stands at `angle`. */
export function newDrop(g: FlowGeometry, phi: number, angle: number): Drop {
  const theta = phi + angle;
  return { zone: 'impeller', r: g.r1, theta, phi, x: g.r1 * Math.cos(theta), y: g.r1 * Math.sin(theta), speed: 0 };
}

/**
 * Move a drop on by `dt` seconds of real pump time. `angle` is where the impeller
 * stands at the end of the step. Returns false once it has left the discharge.
 *
 * In the casing, water that left the impeller at φ lies at r3 + H(θ − φ)/2π (per
 * throat). That is what continuity gives when the passage grows evenly with the
 * angle, so the drops fill the volute wall to wall and never cross each other.
 */
export function moveDrop(d: Drop, dt: number, angle: number, g: FlowGeometry, s: FlowState): boolean {
  const mm = dt * 1000;
  if (d.zone === 'impeller') {
    const t = (d.r - g.r1) / (g.r2 - g.r1);
    const cm = (s.inlet?.cm ?? s.outlet.cm) * (1 - t) + s.outlet.cm * t;
    d.r += cm * mm;
    const before = d.theta;
    d.theta = d.phi + vaneAngleAt(g, Math.min(d.r, g.r2)) + angle;
    if (dt > 0) d.speed = Math.min(Math.hypot(cm, ((d.theta - before) * d.r) / mm), s.outlet.u);
    if (d.r >= g.r2) { d.zone = 'gap'; d.r = g.r2; }
  } else if (d.zone === 'gap') {
    const ratio = g.r2 / d.r;
    d.theta += (Math.max(s.outlet.cu, 0) * ratio * mm) / d.r;
    d.r += s.outlet.cm * ratio * mm;
    d.speed = s.outlet.c * ratio;
    if (d.r >= g.r3) {
      d.zone = 'casing';
      d.theta = ((d.theta % TURN) + TURN) % TURN;
      d.phi = d.theta;
      d.r = g.r3;
    }
  } else if (d.zone === 'casing') {
    d.theta += (s.c3 * mm) / d.r;
    d.speed = s.c3;
    d.r = g.r3 + (g.throatHeight * g.throats * (Math.min(d.theta, TURN) - d.phi)) / TURN;
    if (d.theta >= TURN) { d.zone = 'nozzle'; d.x = d.r; d.y = (d.theta - TURN) * d.r; return true; }
  } else {
    d.y += s.c3 * mm;
    return d.y < g.nozzle;
  }
  d.x = d.r * Math.cos(d.theta);
  d.y = d.r * Math.sin(d.theta);
  return true;
}

/** Average time a drop spends in the pump, seconds of real pump time. */
export function transitTime(g: FlowGeometry, s: FlowState): number {
  const inImpeller = (g.r2 - g.r1) / (((s.inlet?.cm ?? s.outlet.cm) + s.outlet.cm) / 2);
  const inGap = (g.r3 - g.r2) / s.outlet.cm;
  const inCasing = (Math.PI * (g.r3 + g.throatHeight / 2)) / s.c3 + g.nozzle / s.c3;
  return (inImpeller + inGap + inCasing) / 1000;
}
