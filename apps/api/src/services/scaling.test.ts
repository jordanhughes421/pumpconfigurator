import { describe, expect, it } from 'vitest';
import {
  bestEfficiencyPoint, evaluateCurve, nearestNominalSize, scaleCurveAxes, scaleCurves, scaledEfficiency,
  scaleForDuty, scaleGeometryFields, scaleRatedPoint, scaleRatios, scaleWarnings, tipSpeed,
  IMPELLER_AREA_FIELDS, IMPELLER_LENGTH_FIELDS, type CurveCoefficients,
} from '@magnum-opus/shared';
import {
  defaultScaledCode, parseScaleRequest, planScaledModel, ratedFromCurves, scaledPatternNumber,
  type SourceCurve, type SourceModel,
} from './scaling.js';

const poly = (type: CurveCoefficients['curve_type'], coefficients: number[], max = 300): CurveCoefficients => ({
  curve_type: type, representation: 'polynomial', coefficients, valid_q_min: 0, valid_q_max: max,
});
// Head 80 m at shutoff, 60 m at 200 m³/h; efficiency peaks at 80% at 200 m³/h
const HQ = poly('HQ', [80, 0, -0.0005]);
const EQ = poly('EQ', [0, 0.8, -0.002]);
const PQ = poly('PQ', [15, 0.13, 0]);
const NPSHR = poly('NPSHR', [2, 0, 0.00005]);

describe('scaleRatios', () => {
  it('follows the similarity laws', () => {
    const r = scaleRatios(2, 0.5);
    expect(r.flow).toBeCloseTo(4, 9);    // 2³ × 0.5
    expect(r.head).toBeCloseTo(1, 9);    // 2² × 0.5²
    expect(r.power).toBeCloseTo(4, 9);   // 2⁵ × 0.5³
    expect(r.area).toBeCloseTo(4, 9);
  });
  it('is the plain speed affinity law at size factor 1', () => {
    const r = scaleRatios(1, 2);
    expect([r.flow, r.head, r.power]).toEqual([2, 4, 8]);
  });
});

describe('scaledEfficiency', () => {
  it('rises for a larger pump and falls for a smaller one', () => {
    expect(scaledEfficiency(80, 1.5)).toBeGreaterThan(80);
    expect(scaledEfficiency(80, 0.7)).toBeLessThan(80);
    expect(scaledEfficiency(80, 1)).toBeCloseTo(80, 9);
  });
  it('scales the losses by the Reynolds number ratio to the power -0.1', () => {
    // Re ratio = 1 × 2² = 4; losses 20% × 4^-0.1 = 17.411%
    expect(scaledEfficiency(80, 2)).toBeCloseTo(82.589, 2);
  });
  it('leaves values that are not an efficiency alone', () => {
    expect(scaledEfficiency(0, 2)).toBe(0);
    expect(scaledEfficiency(100, 2)).toBe(100);
  });
});

describe('scaleCurveAxes', () => {
  it('keeps the curve shape: the scaled curve at scaled flow is the scaled value', () => {
    const s = scaleCurveAxes(HQ, 3, 2);
    expect(evaluateCurve(s, 600)).toBeCloseTo(2 * evaluateCurve(HQ, 200), 9);
    expect(s.valid_q_max).toBe(900);
  });
  it('scales points and spline knots too', () => {
    const pts: CurveCoefficients = { curve_type: 'HQ', representation: 'points', data_points: [{ Q: 0, value: 80 }, { Q: 100, value: 70 }], valid_q_min: 0, valid_q_max: 100 };
    expect(scaleCurveAxes(pts, 2, 3).data_points).toEqual([{ Q: 0, value: 240 }, { Q: 200, value: 210 }]);
    const spl: CurveCoefficients = { curve_type: 'HQ', representation: 'spline', knots_x: [0, 50], knots_y: [10, 8], valid_q_min: 0, valid_q_max: 50 };
    const out = scaleCurveAxes(spl, 2, 3);
    expect(out.knots_x).toEqual([0, 100]);
    expect(out.knots_y).toEqual([30, 24]);
  });
});

describe('scaleCurves', () => {
  it('finds the best efficiency point', () => {
    const bep = bestEfficiencyPoint(EQ)!;
    expect(bep.q).toBeCloseTo(200, 0);
    expect(bep.eta).toBeCloseTo(80, 3);
  });
  it('keeps power consistent with flow, head and efficiency', () => {
    const { curves, efficiencyRatio } = scaleCurves({ HQ, EQ, PQ, NPSHR }, { sizeFactor: 1.25, speedRatio: 1 });
    const r = scaleRatios(1.25);
    const q1 = 200, q2 = q1 * r.flow;
    expect(evaluateCurve(curves.HQ!, q2)).toBeCloseTo(evaluateCurve(HQ, q1) * r.head, 6);
    expect(evaluateCurve(curves.EQ!, q2)).toBeCloseTo(evaluateCurve(EQ, q1) * efficiencyRatio, 6);
    expect(evaluateCurve(curves.NPSHR!, q2)).toBeCloseTo(evaluateCurve(NPSHR, q1) * r.npsh, 6);
    // Q·H/η/P is the same before and after
    const k1 = (q1 * evaluateCurve(HQ, q1)) / evaluateCurve(EQ, q1) / evaluateCurve(PQ, q1);
    const k2 = (q2 * evaluateCurve(curves.HQ!, q2)) / evaluateCurve(curves.EQ!, q2) / evaluateCurve(curves.PQ!, q2);
    expect(k2).toBeCloseTo(k1, 6);
    expect(efficiencyRatio).toBeGreaterThan(1);
  });
  it('leaves efficiency alone when the correction is off', () => {
    const { efficiencyRatio } = scaleCurves({ HQ, EQ, PQ }, { sizeFactor: 1.25, efficiencyCorrection: false });
    expect(efficiencyRatio).toBe(1);
  });
});

describe('scaleRatedPoint', () => {
  it('scales a rated point and keeps missing values missing', () => {
    const p = scaleRatedPoint({ flowM3h: 200, headM: 60, efficiencyPct: 80, powerKw: 41, npshrM: null }, { sizeFactor: 2, efficiencyCorrection: false });
    expect(p).toEqual({ flowM3h: 1600, headM: 240, efficiencyPct: 80, powerKw: 1312, npshrM: null });
  });
});

describe('scaleGeometryFields', () => {
  it('scales lengths and areas and keeps angles and counts', () => {
    const out = scaleGeometryFields(
      { d2MaxMm: '330.00', b2Mm: 20, a2TotalMm2: 8168, beta2Deg: '25.00', z: 6, deltaWrFMm: 0.35, d1Mm: null },
      1.5, IMPELLER_LENGTH_FIELDS, IMPELLER_AREA_FIELDS,
    );
    expect(out).toEqual({ d2MaxMm: 495, b2Mm: 30, a2TotalMm2: 18378, beta2Deg: '25.00', z: 6, deltaWrFMm: 0.35, d1Mm: null });
  });
});

describe('nearestNominalSize', () => {
  it('rounds a scaled nozzle to a standard size', () => {
    expect(nearestNominalSize(100 * 1.5)).toBe(150);
    expect(nearestNominalSize(150 * 1.25)).toBe(200);
    expect(nearestNominalSize(80 * 0.7)).toBe(50);
  });
});

describe('scaleForDuty', () => {
  it('matches head at fixed speed and reports the flow', () => {
    const s = scaleForDuty({ flowM3h: 200, headM: 60 }, { flowM3h: 500, headM: 93.75 })!;
    expect(s.sizeFactor).toBeCloseTo(1.25, 6);            // √(93.75/60)
    expect(s.flowM3h).toBeCloseTo(200 * 1.25 ** 3, 6);    // 390.6
    expect(s.flowPctOfTarget).toBeCloseTo(78.125, 3);
  });
  it('gives the size and speed that meet both flow and head', () => {
    const s = scaleForDuty({ flowM3h: 200, headM: 60 }, { flowM3h: 500, headM: 93.75 })!;
    const r = scaleRatios(s.idealSizeFactor, s.idealSpeedRatio);
    expect(200 * r.flow).toBeCloseTo(500, 6);
    expect(60 * r.head).toBeCloseTo(93.75, 6);
  });
  it('needs positive numbers', () => {
    expect(scaleForDuty({ flowM3h: 0, headM: 60 }, { flowM3h: 500, headM: 90 })).toBeNull();
  });
});

describe('scaleWarnings and tipSpeed', () => {
  it('computes tip speed', () => {
    expect(tipSpeed(330, 1750)).toBeCloseTo(30.24, 2);
  });
  it('is quiet for a modest scale-up and warns for extremes', () => {
    expect(scaleWarnings(1.25, 1, 38)).toEqual([]);
    expect(scaleWarnings(3, 1).length).toBe(1);
    expect(scaleWarnings(0.8, 1).length).toBe(1);
    expect(scaleWarnings(1.2, 2.5, 80).length).toBe(2);
  });
});

// --- The plan for a scaled model -----------------------------------------------

const row = (c: CurveCoefficients): SourceCurve => ({
  curveType: c.curve_type, representation: c.representation, coefficients: c.coefficients ?? null, degree: 2,
  knotsX: null, knotsY: null, dataPoints: null, xUnit: 'm3/h', yUnit: null, validQMin: c.valid_q_min, validQMax: c.valid_q_max,
});

const source: SourceModel = {
  id: 'm1', modelCode: '6x4-13', frameSize: 'A', suctionSizeMm: 150, dischargeSizeMm: 100,
  maxImpellerMm: '330.00', minImpellerMm: '260.00', ratedSpeedRpm: 1750, maxStages: 1, minStages: 1,
  maxPowerKw: '55.00', maxTemperatureC: null, maxPressureBar: '16.00', weightKg: '200.00',
  sizes: [{
    id: 's1', sizeDesignation: '6x4-13/330', impellerDiameterMm: '330.00', numStages: 1,
    ratedFlowM3h: '200.00', ratedHeadM: '60.00', ratedEfficiency: '80.00', ratedPowerKw: '41.00', ratedNpshrM: '4.00',
    specificSpeedUs: '1200.0', minFlowM3h: '60.00', maxFlowM3h: '300.00', speedRpm: 1750,
    curveSets: [{
      id: 'c1', speedRpm: 1750, impellerDiameterMm: '330.00', fluidSg: 1, viscosityCst: 1, isReference: true, hydraulicId: 'h1',
      curves: [row(HQ), row(EQ), row(PQ), row(NPSHR)],
    }],
  }],
  impellers: [{ id: 'i1', patternNumber: 'IMP-6413-A', d2MaxMm: '330.00', b2Mm: '20.00', z: 6, beta2Deg: '25.00', a2TotalMm2: '8168.00', modelId: 'm1', createdAt: new Date(), areaDistribution: null }],
  volutes: [{ id: 'v1', patternNumber: 'VOL-6413', a3Mm2: '4200.00', d3Mm: '345.00', voluteType: 'single', modelId: 'm1' }],
  hydraulics: [{ id: 'h1', code: 'A', name: null, impellerId: 'i1', voluteId: 'v1', minTrimMm: '260.00', maxTrimMm: '330.00', isDefault: true, notes: null }],
};

describe('parseScaleRequest', () => {
  it('defaults the speed and suggests a code', () => {
    expect(parseScaleRequest({ size_factor: 1.25 }, 1750, '6x4-13')).toEqual({ sizeFactor: 1.25, speedRpm: 1750, modelCode: '6x4-13-S125', efficiencyCorrection: true });
  });
  it('rejects a copy and bad numbers', () => {
    expect(parseScaleRequest({ size_factor: 1 }, 1750, 'X')).toHaveProperty('error');
    expect(parseScaleRequest({ size_factor: 9 }, 1750, 'X')).toHaveProperty('error');
    expect(parseScaleRequest({ size_factor: 1.2, speed_rpm: 12.5 }, 1750, 'X')).toHaveProperty('error');
  });
  it('names a speed-only version by its speed', () => {
    expect(defaultScaledCode('6x4-13', 1, 3550, 1750)).toBe('6x4-13-3550');
    expect(defaultScaledCode('x'.repeat(50), 1.5, 1750, 1750)).toHaveLength(50);
  });
});

describe('planScaledModel', () => {
  const plan = planScaledModel(source, { sizeFactor: 1.5, speedRpm: 1750, modelCode: '9x6-20', efficiencyCorrection: false });

  it('scales the model envelope', () => {
    expect(plan.model).toMatchObject({ max_impeller_mm: 495, min_impeller_mm: 390, suction_size_mm: 250, discharge_size_mm: 150, rated_speed_rpm: 1750 });
    expect(plan.model.max_power_kw).toBeCloseTo(55 * 1.5 ** 5, 1);
    expect(plan.model.weight_kg).toBeCloseTo(675, 6);
  });
  it('scales each size and its curves', () => {
    const s = plan.sizes[0];
    expect(s.size_designation).toBe('9x6-20/495');
    expect(s.rated.flowM3h).toBeCloseTo(675, 6);
    expect(s.rated.headM).toBeCloseTo(135, 6);
    expect(s.max_flow_m3h).toBeCloseTo(1012.5, 6);
    expect(s.curve_sets[0].impeller_diameter_mm).toBe(495);
    const bep = ratedFromCurves(s.curve_sets[0].curves);
    expect(Math.abs(bep.flowM3h! - 675)).toBeLessThan(3);
    expect(Math.abs(bep.headM! - 135)).toBeLessThan(0.5);
  });
  it('copies castings with scaled dimensions and a new pattern number', () => {
    expect(plan.reuses_castings).toBe(false);
    expect(plan.impellers[0].pattern_number).toBe('IMP-6413-A-S150');
    expect(plan.impellers[0].data).toMatchObject({ d2MaxMm: 495, b2Mm: 30, z: 6, beta2Deg: '25.00', a2TotalMm2: 18378 });
    expect(plan.impellers[0].data).not.toHaveProperty('id');
    expect(plan.impellers[0].data).not.toHaveProperty('createdAt');
    expect(plan.volutes[0].data).toMatchObject({ a3Mm2: 9450, d3Mm: 517.5 });
    expect(plan.hydraulics[0]).toMatchObject({ code: 'A', min_trim_mm: 390, max_trim_mm: 495, impeller_source_id: 'i1' });
  });
  it('reuses the castings for a speed change only', () => {
    const p = planScaledModel(source, { sizeFactor: 1, speedRpm: 3500, modelCode: '6x4-13-3500', efficiencyCorrection: false });
    expect(p.reuses_castings).toBe(true);
    expect(p.impellers).toEqual([]);
    expect(p.sizes[0].speed_rpm).toBe(3500);
    expect(p.sizes[0].rated.headM).toBeCloseTo(240, 6);
    expect(p.sizes[0].rated.flowM3h).toBeCloseTo(400, 6);
  });
  it('shortens a long pattern number to fit', () => {
    expect(scaledPatternNumber('P'.repeat(50), 1.25)).toHaveLength(50);
    expect(scaledPatternNumber(null, 1.25)).toBeNull();
  });
});
