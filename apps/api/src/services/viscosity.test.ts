import { describe, expect, it } from 'vitest';
import {
  bParameter, correctionFactors, correctForViscosity, evaluateCurve, evaluatePerformanceAtFlow, findTrimForDuty,
  findTrimForViscousDuty, glycolProperties, headFactorAt, viscousCorrection,
} from '@magnum-opus/shared';
import { REF } from './curveFixture.js';

// REF: H = 50 - 0.0015 Q^2, BEP 80 % at 100 m3/h (35 m), 1750 rpm.

describe('bParameter', () => {
  it('matches the US form (26.6 with gpm and ft) for the same pump', () => {
    // 750 gpm, 100 ft, 3550 rpm, 220 cSt
    const us = (26.6 * Math.sqrt(220) * Math.pow(100, 0.0625)) / (Math.pow(750, 0.375) * Math.pow(3550, 0.25));
    expect(bParameter(220, 750 / 4.4029, 100 / 3.2808, 3550)).toBeCloseTo(us, 1);
    expect(us).toBeCloseTo(5.69, 1);
  });
});

describe('correctionFactors', () => {
  it('needs no correction up to B = 1', () => {
    expect(correctionFactors(0.8)).toEqual({ cQ: 1, cH: 1, cEta: 1 });
  });
  it('gives the HI 9.6.7 factors, falling as B rises', () => {
    const f = correctionFactors(5.69);
    expect(f.cQ).toBeCloseTo(0.934, 2);
    expect(f.cH).toBe(f.cQ);
    expect(f.cEta).toBeCloseTo(0.729, 2);
    const g = correctionFactors(20);
    expect(g.cQ).toBeLessThan(f.cQ);
    expect(g.cEta).toBeLessThan(f.cEta);
  });
  it('keeps shutoff head and corrects most at higher flows', () => {
    const c = { cH: 0.9, bepFlowM3h: 100 };
    expect(headFactorAt(c, 0)).toBe(1);
    expect(headFactorAt(c, 100)).toBeCloseTo(0.9, 6);
    expect(headFactorAt(c, 130)).toBeLessThan(0.9);
  });
});

describe('viscousCorrection and the corrected curves', () => {
  it('leaves a water-like liquid alone', () => {
    expect(correctForViscosity(REF, { viscosityCst: 1 })).toBeNull();
    expect(viscousCorrection(REF, { viscosityCst: 1 })!.status).toBe('none');
  });
  it('lowers flow, head and efficiency and raises power on an oil', () => {
    const r = correctForViscosity(REF, { viscosityCst: 200 })!;
    expect(r.correction.status).toBe('applied');
    const water = evaluatePerformanceAtFlow(REF, 90)!;
    const oil = evaluatePerformanceAtFlow(r.curves, 90)!;
    expect(oil.head_m).toBeLessThan(water.head_m);
    expect(oil.efficiency_pct).toBeLessThan(water.efficiency_pct);
    // Shutoff head is unchanged
    expect(evaluateCurve(r.curves.HQ, 0)).toBeCloseTo(50, 6);
    // Power from the corrected values is above the water power at the same flow
    expect(oil.power_kw).toBeGreaterThan((90 * water.head_m) / (367.2 * water.efficiency_pct / 100));
  });
  it('flags B over 40 as outside the method', () => {
    const c = viscousCorrection(REF, { viscosityCst: 6000 })!;
    expect(c.b).toBeGreaterThan(40);
    expect(c.status).toBe('outside');
  });
  it('uses head per stage and flow per eye', () => {
    const one = viscousCorrection(REF, { viscosityCst: 100 })!.b;
    expect(viscousCorrection(REF, { viscosityCst: 100, stages: 2 })!.b).toBeLessThan(one);
    expect(viscousCorrection(REF, { viscosityCst: 100, doubleSuction: true })!.b).toBeGreaterThan(one);
  });
});

describe('findTrimForViscousDuty', () => {
  it('trims less on a viscous liquid so the corrected curve still meets the duty', () => {
    const water = findTrimForDuty(REF, 80, 30, 200, 250);
    const oil = findTrimForViscousDuty(REF, 80, 30, 200, 250, { viscosityCst: 150 });
    expect(oil).toBeGreaterThan(water);
    expect(findTrimForViscousDuty(REF, 80, 30, 200, 250, { viscosityCst: 1 })).toBe(water);
  });
});

describe('glycolProperties', () => {
  it('reads water at 20 C from the 0 % row', () => {
    const w = glycolProperties('ethylene_glycol', 0, 20);
    expect(w.viscosityCst).toBeCloseTo(1.0, 1);
    expect(w.sg).toBeCloseTo(0.998, 3);
  });
  it('is thicker and heavier with more glycol and colder', () => {
    const warm = glycolProperties('ethylene_glycol', 40, 20);
    const cold = glycolProperties('ethylene_glycol', 40, -10);
    expect(cold.viscosityCst).toBeGreaterThan(warm.viscosityCst);
    expect(warm.sg).toBeGreaterThan(1.04);
    expect(glycolProperties('propylene_glycol', 40, 0).viscosityCst).toBeGreaterThan(glycolProperties('ethylene_glycol', 40, 0).viscosityCst);
  });
  it('interpolates between rows and columns', () => {
    const v = glycolProperties('propylene_glycol', 35, 15).viscosityCst;
    expect(v).toBeGreaterThan(glycolProperties('propylene_glycol', 30, 20).viscosityCst);
    expect(v).toBeLessThan(glycolProperties('propylene_glycol', 40, 10).viscosityCst);
  });
  it('warns below the freezing point and clamps out of the table', () => {
    const f = glycolProperties('ethylene_glycol', 20, -20);
    expect(f.notes.join(' ')).toMatch(/freezes/);
    expect(Number.isFinite(f.viscosityCst)).toBe(true);
    expect(glycolProperties('ethylene_glycol', 70, 20).notes.join(' ')).toMatch(/60 %/);
  });
});
