import { describe, expect, it } from 'vitest';
import { deviationBand, headDeviations, sizeForTest, testConditions, type CurveCoefficients, type TestRecord } from '@magnum-opus/shared';

// Predicted: H = 50 - 0.0015 Q^2 from 0 to 150 m3/h.
const H = (q: number) => 50 - 0.0015 * q * q;
const HQ: CurveCoefficients = {
  curve_type: 'HQ', representation: 'polynomial', coefficients: [50, 0, -0.0015], valid_q_min: 0, valid_q_max: 150,
};
const at = (qs: number[], k = 1) => qs.map(q => ({ q, h: H(q) * k }));
const FLOWS = [0, 40, 70, 100, 120, 140];

describe('deviationBand', () => {
  it('counts a value on the limit as inside, both ways', () => {
    expect([0, 0.03, -0.03].map(deviationBand)).toEqual(['close', 'close', 'close']);
    expect([0.0301, -0.0301, 0.05, -0.05].map(deviationBand)).toEqual(['fair', 'fair', 'fair', 'fair']);
    expect([0.0501, -0.0501].map(deviationBand)).toEqual(['outside', 'outside']);
  });
});

describe('headDeviations', () => {
  it('finds no deviation when the test is on the curve', () => {
    const r = headDeviations(at(FLOWS), HQ, 100, 80);
    expect(r.bep.ok && r.bep.at.dev).toBeCloseTo(0, 6);
    expect(r.duty.ok && r.duty.at.dev).toBeCloseTo(0, 6);
    expect(r.band).toBe('close');
  });

  it('gives the sign and size at the best efficiency and duty flows', () => {
    const r = headDeviations(at(FLOWS, 0.96), HQ, 100, 80);
    expect(r.bep.ok && r.bep.at.dev).toBeCloseTo(-0.04, 6);
    expect(r.duty.ok && r.duty.at.tested_m).toBeCloseTo(H(80) * 0.96, 6);
    expect(r.band).toBe('fair');
  });

  it('names the worst reading and lets it decide the band', () => {
    const pts = at(FLOWS);
    pts[4] = { q: 120, h: H(120) * 0.9 };
    const r = headDeviations(pts, HQ, 40, 40);
    expect(r.worst?.flow_m3h).toBe(120);
    expect(r.worst?.dev).toBeCloseTo(-0.1, 6);
    expect(r.band).toBe('outside');
  });

  it('says why a flow is not checked instead of passing it', () => {
    const r = headDeviations(at([40, 70, 100]), HQ, 130, null);
    expect(r.bep).toEqual({ ok: false, reason: 'outside_test' });
    expect(r.duty).toEqual({ ok: false, reason: 'no_flow' });
    expect(headDeviations(at([40, 70]), HQ, 50, 50).bep).toEqual({ ok: false, reason: 'too_few_readings' });
  });

  it('leaves out and counts readings beyond the predicted curve', () => {
    const r = headDeviations([...at(FLOWS), { q: 160, h: 5 }], HQ, 100, 155);
    expect(r.beyond_curve).toBe(1);
    expect(r.worst!.flow_m3h).toBeLessThanOrEqual(150);
    expect(r.duty).toEqual({ ok: false, reason: 'outside_curve' });
  });

  it('has no band when nothing can be compared', () => {
    expect(headDeviations([], HQ, 100, 100)).toMatchObject({ worst: null, band: null, largest: null });
  });
});

describe('testConditions', () => {
  const limits = { min_mm: 260, max_mm: 330 };
  const rec = (over: Partial<TestRecord> = {}): TestRecord => ({
    speed_rpm: 1750, d2_mm: 310, trim_ratio: 0.939, full_d2_mm: 310, modifications: [], ...over,
  });

  it('predicts at the speed and diameter of the test', () => {
    const c = testConditions(rec({ modifications: ['TRIM_STD', 'VANE_BACKFILE'] }), limits);
    expect(c.after).toEqual({ speed_rpm: 1750, diameter_mm: 310, approximate: [] });
    expect(c.before).toEqual(c.after);
  });

  it('puts the readings before a trim at the full diameter', () => {
    const c = testConditions(rec({ modifications: ['TRIM_STD'] }), limits);
    expect(c.before).toEqual({ speed_rpm: 1750, diameter_mm: 330, approximate: [] });
    expect(c.after.diameter_mm).toBe(310);
  });

  it('is approximate when the diameter before the trim cannot be known', () => {
    for (const over of [{ modifications: ['TRIM_STD'], trim_ratio: null }, { modifications: ['TRIM_STD', 'TRIM_EXT'] }]) {
      const c = testConditions(rec(over), limits);
      expect(c.before).toMatchObject({ diameter_mm: null, approximate: ['before_trim_unknown'] });
      expect(c.after.approximate).toEqual([]);
    }
  });

  it('does not take the tested diameter for the readings before when a trim is missing from the list', () => {
    const c = testConditions(rec({ modifications: ['EYE_BOREOUT'] }), limits);
    expect(c.before).toMatchObject({ diameter_mm: null, approximate: ['before_trim_unknown'] });
    expect(c.after).toMatchObject({ diameter_mm: 310, approximate: [] });
  });

  it('is approximate without a speed or a diameter, and leaves the catalog value', () => {
    expect(testConditions(rec({ speed_rpm: null }), limits).after).toEqual({ speed_rpm: null, diameter_mm: 310, approximate: ['no_speed'] });
    expect(testConditions(rec({ d2_mm: null, trim_ratio: null }), limits).after).toEqual({ speed_rpm: 1750, diameter_mm: null, approximate: ['no_trim'] });
    expect(testConditions(rec({ speed_rpm: 0, d2_mm: 0, trim_ratio: null }), limits).after.approximate).toEqual(['no_speed', 'no_trim']);
  });

  it('works out the diameter from the trim ratio when only that was recorded', () => {
    const c = testConditions(rec({ d2_mm: null, trim_ratio: 0.9, full_d2_mm: 330 }), limits);
    expect(c.after.diameter_mm).toBeCloseTo(297, 6);
    expect(c.after.approximate).toEqual([]);
  });

  it('does not scale past what the model allows', () => {
    expect(testConditions(rec({ d2_mm: 240 }), limits).after).toMatchObject({ diameter_mm: null, approximate: ['trim_out_of_range'] });
    expect(testConditions(rec({ speed_rpm: 60 }), limits).after).toMatchObject({ speed_rpm: null, approximate: ['speed_out_of_range'] });
  });
});

describe('sizeForTest', () => {
  const sizes = [{ impeller_mm: 270, speed_rpm: 1750 }, { impeller_mm: 330, speed_rpm: 1750 }, { impeller_mm: 330, speed_rpm: 2950 }, { impeller_mm: 300, speed_rpm: 1750 }];
  it('takes the smallest size the tested diameter can be trimmed from', () => {
    expect(sizeForTest(sizes, 290, 1750)?.impeller_mm).toBe(300);
    expect(sizeForTest(sizes, 310, 2900)).toEqual({ impeller_mm: 330, speed_rpm: 2950 });
  });
  it('takes the largest without a diameter, and none without sizes', () => {
    expect(sizeForTest(sizes, null, 1750)).toEqual({ impeller_mm: 330, speed_rpm: 1750 });
    expect(sizeForTest([], 300, 1750)).toBeNull();
  });
});
