import { describe, expect, it } from 'vitest';
import {
  designChecks, flowGeometry, flowState, moveDrop, newDrop, predictPerformance, transitTime,
  type FlowGeometry, type ImpellerDims, type VoluteDims,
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

describe('a drop of water', () => {
  const OMEGA = (RPM * 2 * Math.PI) / 60;
  const wallAt = (g: FlowGeometry, theta: number) => g.r3
    + g.throatHeight * (g.throats === 2 ? theta / Math.PI : theta / (2 * Math.PI));

  for (const [name, v] of [['single', vol], ['double', double]] as const) {
    for (const share of [0.3, 1, 1.3]) {
      it(`goes from the eye to the discharge inside a ${name} volute at ${share * 100}% flow`, () => {
        const g = flowGeometry(imp, v)!;
        const s = flowState(imp, v, RPM, bep(v).qBepM3h * share)!;
        const dt = 1 / 60 / 120;
        const times: number[] = [];
        for (let k = 0; k < 24; k++) {
          const d = newDrop(g, (k / 24) * 2 * Math.PI, 0);
          const seen = new Set<string>();
          let t = 0;
          for (; t < 5; t += dt) {
            if (!moveDrop(d, dt, OMEGA * (t + dt), g, s)) break;
            seen.add(d.zone);
            expect(d.speed).toBeLessThanOrEqual(s.outlet.u * 1.001);
            if (d.zone === 'casing') {
              expect(d.r).toBeGreaterThanOrEqual(g.r3 - 1e-9);
              expect(d.r).toBeLessThanOrEqual(wallAt(g, d.theta) + 1e-9);
            }
            if (d.zone === 'nozzle') {
              expect(d.x).toBeGreaterThanOrEqual(g.r3 - 1e-9);
              expect(d.x).toBeLessThanOrEqual(g.rOuter + 1e-9);
            }
          }
          expect(seen).toEqual(new Set(['impeller', 'gap', 'casing', 'nozzle']));
          times.push(t);
        }
        const mean = times.reduce((a, b) => a + b, 0) / times.length;
        expect(mean / transitTime(g, s)).toBeGreaterThan(0.75);
        expect(mean / transitTime(g, s)).toBeLessThan(1.35);
      });
    }
  }
});
