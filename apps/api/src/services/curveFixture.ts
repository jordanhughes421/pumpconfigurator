// A small reference curve set shared by the curve math and selection unit tests.
import type { CurveCoefficients, CurveSet } from '@magnum-opus/shared';

export const poly = (curve_type: CurveCoefficients['curve_type'], coefficients: number[], qMax = 140): CurveCoefficients => ({
  curve_type, representation: 'polynomial', coefficients, degree: coefficients.length - 1, valid_q_min: 0, valid_q_max: qMax,
});

/** A plain end-suction pump: 50 m shut-off, BEP 80% at 100 m3/h, 250 mm at 1750 rpm. */
export const REF: CurveSet = {
  speed_rpm: 1750,
  impeller_diameter_mm: 250,
  HQ: poly('HQ', [50, 0, -0.0015]),
  EQ: poly('EQ', [0, 1.6, -0.008]),
  PQ: poly('PQ', [5, 0.1]),
  NPSHR: poly('NPSHR', [2, 0, 0.0002]),
};
