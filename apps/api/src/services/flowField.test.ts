import { describe, expect, it } from 'vitest';
import {
  FlowParticles, FlowSim, designChecks, flowGeometry, flowState, predictPerformance, vaneCenterline,
  type ImpellerDims, type VoluteDims,
} from '@magnum-opus/shared';

const imp: ImpellerDims = {
  d2Mm: 330, b2Mm: 20, beta2Deg: 25, z: 6, t2Mm: 5.5, d1Mm: 145, dHubMm: 62, b1Mm: 42,
  beta1HubDeg: 32, beta1ShroudDeg: 22, t1Mm: 4, thetaWrapDeg: 140,
};
const vol: VoluteDims = { a3Mm2: 4200, b3Mm: 45, d3Mm: 352, voluteType: 'single', hasSplitter: false, hasDiffuserVanes: false, zD: null };
const double: VoluteDims = { ...vol, voluteType: 'double' };
const RPM = 1750;

function bep(v: VoluteDims) {
  const r = predictPerformance(imp, v, RPM);
  if (!r.ok) throw new Error('no prediction');
  return r.prediction;
}

describe('flowState', () => {
  it('has impeller and volute matched at the predicted best efficiency flow', () => {
    for (const v of [vol, double, { ...vol, d3Mm: null, b3Mm: null }]) {
      expect(flowState(imp, v, RPM, bep(v).qBepM3h)!.match).toBeCloseTo(1, 6);
    }
    expect(flowState(imp, vol, RPM, bep(vol).qBepM3h * 0.5)!.match).toBeLessThan(0.6);
    expect(flowState(imp, vol, RPM, bep(vol).qBepM3h * 1.2)!.match).toBeGreaterThan(1.1);
  });

  it('closes the velocity triangles and agrees with the prediction', () => {
    const p = bep(vol);
    const s = flowState(imp, vol, RPM, p.qBepM3h)!;
    expect(s.outlet.u).toBeCloseTo(p.u2, 6);
    expect(s.c3).toBeCloseTo(p.c3, 6);
    // Euler head times hydraulic efficiency is the predicted head
    expect((s.outlet.u * s.outlet.cu / 9.81) * (p.etaHydraulicPct / 100)).toBeCloseTo(p.hBepM, 1);
    expect(s.outlet.cuNoSlip - s.outlet.cu).toBeCloseTo((1 - p.slip) * p.u2, 6);
    expect(Math.tan((s.inlet!.flowAngle * Math.PI) / 180)).toBeCloseTo(s.inlet!.cm / s.inlet!.u, 6);
    // The same incidence as the design check on the page
    const check = designChecks(imp, vol, { speedRpm: RPM, qBepM3h: p.qBepM3h, hBepM: p.hBepM }).find(c => c.key === 'incidence')!;
    expect(s.inlet!.incidence).toBeCloseTo(check.value, 6);
  });

  it('halves the eye flow for a double suction impeller and copes with missing dimensions', () => {
    const one = flowState(imp, vol, RPM, 200)!, two = flowState(imp, vol, RPM, 200, true)!;
    expect(two.inlet!.cm).toBeCloseTo(one.inlet!.cm / 2, 6);
    expect(two.outlet.cm).toBeCloseTo(one.outlet.cm, 6);
    expect(flowState({ ...imp, d1Mm: null }, vol, RPM, 200)!.inlet).toBeNull();
    expect(flowState({ ...imp, b2Mm: null }, vol, RPM, 200)).toBeNull();
    expect(flowState(imp, vol, RPM, 0)).toBeNull();
    expect(flowGeometry(imp, { ...vol, a3Mm2: null })).toBeNull();
  });
});

describe('the flow simulation', () => {
  const OMEGA = (RPM * 2 * Math.PI) / 60, dt = 1 / 60 / 120;
  /** Run past the start, then average over the last vane passages */
  function run(v: VoluteDims, share: number, cells = 96) {
    const g = flowGeometry(imp, v)!, flow = (bep(v).qBepM3h * share) / 3600;
    const sim = new FlowSim(g, OMEGA, flow, { cells });
    let out = 0, swirl = 0, count = 0;
    for (let k = 0; k < 330; k++) {
      sim.step(dt);
      if (k < 240) continue;
      out += sim.outflow(); swirl += sim.meanSwirl((g.r2 + g.r3) / 2000); count++;
    }
    return { g, sim, out: out / count / flow, swirl: swirl / count, mean: flowState(imp, v, RPM, flow * 3600)!.outlet };
  }

  it('lets out what comes in, and leaves the impeller with the swirl the velocity triangle gives', () => {
    const r = run(vol, 1, 128);
    expect(r.out).toBeCloseTo(1, 1);
    expect(r.swirl / r.mean.cu).toBeGreaterThan(0.85);
    expect(r.swirl / r.mean.cu).toBeLessThan(1.15);
    // Slip: less than the vanes alone would give
    expect(r.swirl).toBeLessThan(r.mean.cuNoSlip);
  }, 30_000);

  it('meets the water at the eye as the inlet triangle does', () => {
    for (const twice of [false, true]) {
      const g = flowGeometry(imp, vol, twice)!, q = 200;
      const cm = q / 3600 / (2 * Math.PI * g.r1 * g.b1 * 1e-6);
      expect(cm).toBeCloseTo(flowState({ ...imp, t1Mm: null }, vol, RPM, q, twice)!.inlet!.cm, 6);
      // The vanes stand at their own angles, whatever the wrap
      expect(flowGeometry({ ...imp, thetaWrapDeg: 200 }, vol, twice)!.vane).toEqual(g.vane);
    }
  });

  it('gives the swirl of the velocity triangle away from best efficiency, and in a double volute', () => {
    for (const [v, share] of [[vol, 0.7], [double, 1]] as const) {
      const r = run(v, share);
      expect(r.swirl / r.mean.cu).toBeGreaterThan(0.85);
      expect(r.swirl / r.mean.cu).toBeLessThan(1.15);
    }
  }, 30_000);

  it('does not flicker: the flow stays the same from one picture to the next', () => {
    const g = flowGeometry(imp, vol)!, flow = bep(vol).qBepM3h / 3600;
    const sim = new FlowSim(g, OMEGA, flow, { cells: 96 });
    let last = 0, jump = 0;
    for (let k = 0; k < 200; k++) {
      sim.step(dt);
      const out = sim.outflow() / flow;
      if (k > 60) jump = Math.max(jump, Math.abs(out - last));
      last = out;
    }
    // It jumped by 8 % when the source at the eye lagged behind the vanes sweeping over it
    expect(jump).toBeLessThan(0.02);
  }, 30_000);

  it('keeps the particles in the water, spread over all of it, in a double volute at low flow', () => {
    const { sim, g, out } = run(double, 0.3);
    expect(out).toBeCloseTo(1, 1);
    let seed = 1;
    const water = new FlowParticles(1200, sim, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 120; k++) sim.step(dt, water);
    const sectors = new Array(12).fill(0);
    let wet = 0;
    for (let o = 0; o < water.data.length; o += 5) {
      const [x, y, u, v] = water.data.subarray(o, o + 4);
      expect(Number.isFinite(x + y + u + v)).toBe(true);
      expect(Math.hypot(u, v)).toBeLessThan(4 * 30.3);
      if (sim.inWater(x, y)) wet++;
      if (Math.hypot(x, y) * 1000 < g.r3) sectors[Math.floor(((Math.atan2(y, x) + Math.PI) / (2 * Math.PI)) * 11.999)]++;
    }
    expect(wet / 1200).toBeGreaterThan(0.99);
    // No bunches and no empty parts
    expect(Math.min(...sectors)).toBeGreaterThan(0.4 * Math.max(...sectors));
  }, 30_000);
});

describe('vane shape', () => {
  it('keeps the vane angles at both ends when a wrap angle is given', () => {
    const angleAt = (pts: ReturnType<typeof vaneCenterline>, k: number) => {
      const a = pts[k], b = pts[k + 1];
      return (Math.atan2(b.r - a.r, ((a.r + b.r) / 2) * (b.theta - a.theta)) * 180) / Math.PI;
    };
    const pts = vaneCenterline(72.5, 165, 27, 25, 140, 400);
    expect((pts[400].theta * 180) / Math.PI).toBeCloseTo(140, 3);
    expect(angleAt(pts, 0)).toBeCloseTo(27, 0);
    expect(angleAt(pts, 399)).toBeCloseTo(25, 0);
  });
});
