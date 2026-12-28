// Mean velocities inside a pump, for "Watch the flow" on the geometry pages: at the
// impeller inlet and outlet and in the volute throat, at any flow, by the same
// mean-line relations as hydraulicDesign.ts. Also the outline that flowSim.ts runs in.
//
// Millimetres, metres per second and radians. Pure: no DOM.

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
  const eyeArea = eyeAreaMm2(i) * 1e-6;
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

/** Open area of one eye */
const eyeAreaMm2 = (i: ImpellerDims) => (i.d1Mm ? (Math.PI / 4) * (i.d1Mm ** 2 - (i.dHubMm ?? 0) ** 2) : 0);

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
  /** Height of the discharge above the shaft */
  nozzle: number;
  /** Passage width at the vane inlet, the impeller outlet and in the casing */
  b1: number; b2: number; b3: number;
  vaneThickness: number;
}

/**
 * The plane the simulation runs in stands for the stream surface through the impeller,
 * so it has to meet the water as that surface does, at the shroud: the passage as wide
 * at the vane inlet as the eye has area, and the vanes at their own angles. The wrap
 * angle is left out: most of what it adds to the angles lies where the vane still
 * runs along the shaft, which this plane does not have.
 */
export function flowGeometry(i: ImpellerDims, v: VoluteDims, doubleSuction = false): FlowGeometry | null {
  if (!(i.d2Mm && i.b2Mm && i.z && v.a3Mm2)) return null;
  const casing = casingDims(i, v);
  const outline = voluteOutline({ d3: casing.d3, a3: v.a3Mm2, b3: casing.b3, throats: casing.throats });
  if (!outline) return null;
  const r2 = i.d2Mm / 2;
  const r1 = i.d1Mm && i.d1Mm < i.d2Mm * 0.95 ? i.d1Mm / 2 : r2 * 0.45;
  const eye = i.d1Mm && r1 * 2 === i.d1Mm ? eyeAreaMm2(i) * (doubleSuction ? 2 : 1) : 0;
  return {
    r1, r2, r3: casing.r3, z: i.z,
    vane: vaneCenterline(r1, r2, i.beta1ShroudDeg ?? i.beta1HubDeg ?? 20, i.beta2Deg ?? 22.5).map(p => ({ r: p.r, theta: -p.theta })),
    wall: outline.wall, splitter: outline.splitter,
    throatHeight: outline.throatHeight, throats: casing.throats,
    rOuter: outline.rThroatOuter, nozzle: outline.rThroatOuter * 1.02,
    // Never narrower than the outlet: with an eye that small the numbers tell more than the picture
    b1: eye > 0 ? Math.max(i.b2Mm, eye / (TURN * r1)) : i.b1Mm && i.b1Mm > 0 ? i.b1Mm : i.b2Mm * 1.6, b2: i.b2Mm, b3: casing.b3,
    vaneThickness: i.t2Mm ?? 0,
  };
}
