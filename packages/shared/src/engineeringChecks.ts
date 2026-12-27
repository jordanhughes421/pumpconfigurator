import { evaluateCurve } from './curveEngine.js';
import { AOR_LIMITS_PCT } from './operatingPoint.js';
import { isDoubleSuctionType } from './hydraulicDesign.js';
import { standardTypeOf } from './pumpTypes.js';
import type { CurveSet } from './types.js';

/**
 * Engineering checks on a configured pump, worked out from the curves at the
 * selected trim and speed. Pure and metric; the screen formats the numbers. The
 * readiness check (pumpReadiness.ts) reads the same results, so the server and the
 * screens cannot disagree.
 *
 * Suction energy follows the Hydraulic Institute NPSH margin guideline
 * (ANSI/HI 9.6.1): suction energy = eye diameter (in) x speed (rpm) x suction
 * specific speed (US units) x specific gravity. High suction energy starts at
 * 160e6 for end suction pumps, 120e6 for split case and radial inlet pumps and
 * 200e6 for vertical turbine pumps; very high is 1.5 times that. The minimum
 * NPSHa/NPSHr ratios used here (1.1, 1.3 and 2.0 for low, high and very high)
 * are starting points to be confirmed against the current standard and the
 * application.
 */
export type EngineeringStatus = 'ok' | 'warn' | 'bad' | 'info' | 'na';

export interface CheckInput {
  curves: CurveSet;
  hiTypeCode: string;
  dutyFlowM3h: number;
  npshaM: number | null;
  bepFlowM3h: number | null;
  fluidSg: number;
  fluidTempC: number | null;
  /** Catalog minimum flow for the size at its catalog diameter and speed. */
  sizeMinFlowM3h: number | null;
  sizeDiameterMm: number;
  sizeSpeedRpm: number;
  suctionSizeMm: number | null;
  maxTemperatureC: number | null;
  maxPressureBar: number | null;
  maxPowerKw: number | null;
}

export interface MinFlowCheck { status: EngineeringStatus; minFlowM3h: number; fromCatalog: boolean; ratio: number }
export interface SuctionEnergyCheck {
  status: EngineeringStatus; level: 'low' | 'high' | 'very high';
  /** Suction energy and the start of "high", both in millions. */
  energyE6: number; highFromE6: number;
  suctionSpecificSpeed: number; eyeDiameterMm: number;
  /** NPSHa / NPSHr at the duty flow, and the suggested minimum. */
  marginRatio: number | null; suggestedRatio: number;
}
export interface RatingCheck { status: EngineeringStatus; value: number | null; limit: number | null }
export interface ShutoffCheck { status: EngineeringStatus; shutoffHeadM: number; risePct: number; droops: boolean }

export interface CheckResults {
  minFlow: MinFlowCheck | null;
  suctionEnergy: SuctionEnergyCheck | null;
  temperature: RatingCheck;
  /** Pressure rise at shutoff (bar) against the casing rating; suction pressure is not included. */
  pressure: RatingCheck;
  /** Highest power on the curve against the frame limit. */
  power: RatingCheck;
  shutoff: ShutoffCheck | null;
}

const M3H_TO_GPM = 4.402868, M_TO_FT = 3.28084, MM_TO_IN = 1 / 25.4;

export function highSuctionEnergyFrom(hiTypeCode: string): number {
  const t = standardTypeOf(hiTypeCode) ?? hiTypeCode;
  if (t.startsWith('VS')) return 200;
  if (t.startsWith('BB')) return 120;
  return 160;
}

function scan(curves: CurveSet) {
  const hq = curves.HQ, pq = curves.PQ;
  let maxHead = -Infinity, maxPower = -Infinity;
  for (let i = 0; i <= 100; i++) {
    const h = evaluateCurve(hq, hq.valid_q_min + ((hq.valid_q_max - hq.valid_q_min) * i) / 100);
    const p = evaluateCurve(pq, pq.valid_q_min + ((pq.valid_q_max - pq.valid_q_min) * i) / 100);
    if (isFinite(h) && h > maxHead) maxHead = h;
    if (isFinite(p) && p > maxPower) maxPower = p;
  }
  return { maxHead, maxPower, shutoff: evaluateCurve(hq, hq.valid_q_min) };
}

const rating = (value: number | null, limit: number | null, nearPct = 0.9): RatingCheck => ({
  value, limit,
  status: value == null || limit == null ? 'na' : value > limit ? 'bad' : value > limit * nearPct ? 'warn' : 'ok',
});

export function runChecks(input: CheckInput): CheckResults {
  const { curves, bepFlowM3h: bep, dutyFlowM3h: duty, fluidSg: sg } = input;
  const s = scan(curves);

  // Minimum continuous flow: the catalog value moved with trim and speed, else the allowable-region limit.
  let minFlow: MinFlowCheck | null = null;
  const scale = (curves.impeller_diameter_mm / input.sizeDiameterMm) * (curves.speed_rpm / input.sizeSpeedRpm);
  const catalogMin = input.sizeMinFlowM3h != null && input.sizeMinFlowM3h > 0 && isFinite(scale) ? input.sizeMinFlowM3h * scale : null;
  const limit = catalogMin ?? (bep ? (bep * AOR_LIMITS_PCT.min) / 100 : null);
  if (limit != null && limit > 0 && duty > 0) {
    const ratio = duty / limit;
    minFlow = { minFlowM3h: limit, fromCatalog: catalogMin != null, ratio, status: ratio < 1 ? 'bad' : ratio < 1.1 ? 'warn' : 'ok' };
  }

  // Suction energy at the best efficiency point of the selected impeller.
  let suctionEnergy: SuctionEnergyCheck | null = null;
  if (bep && input.suctionSizeMm) {
    const npshrBep = evaluateCurve(curves.NPSHR, bep);
    if (isFinite(npshrBep) && npshrBep > 0) {
      // A double suction impeller (BB1) takes half the flow in each eye.
      const eyeFlow = isDoubleSuctionType(input.hiTypeCode) ? bep / 2 : bep;
      const nss = (curves.speed_rpm * Math.sqrt(eyeFlow * M3H_TO_GPM)) / Math.pow(npshrBep * M_TO_FT, 0.75);
      // With no eye diameter on record: 0.9 of the suction size for end suction, 0.75 for split case and radial inlet.
      const eyeMm = input.suctionSizeMm * (input.hiTypeCode.startsWith('BB') ? 0.75 : 0.9);
      const energyE6 = (eyeMm * MM_TO_IN * curves.speed_rpm * nss * sg) / 1e6;
      const highFromE6 = highSuctionEnergyFrom(input.hiTypeCode);
      const level = energyE6 >= highFromE6 * 1.5 ? 'very high' : energyE6 >= highFromE6 ? 'high' : 'low';
      const suggestedRatio = level === 'very high' ? 2.0 : level === 'high' ? 1.3 : 1.1;
      const npshrDuty = evaluateCurve(curves.NPSHR, duty);
      const marginRatio = input.npshaM != null && input.npshaM > 0 && isFinite(npshrDuty) && npshrDuty > 0 ? input.npshaM / npshrDuty : null;
      suctionEnergy = {
        level, energyE6, highFromE6, suctionSpecificSpeed: nss, eyeDiameterMm: eyeMm, marginRatio, suggestedRatio,
        status: marginRatio == null ? 'info' : marginRatio < 1 ? 'bad' : marginRatio < suggestedRatio ? 'warn' : 'ok',
      };
    }
  }

  let shutoff: ShutoffCheck | null = null;
  const dutyHead = evaluateCurve(curves.HQ, duty);
  if (isFinite(s.shutoff) && isFinite(dutyHead) && dutyHead > 0) {
    const risePct = ((s.shutoff - dutyHead) / dutyHead) * 100;
    const droops = s.maxHead > s.shutoff * 1.002;
    shutoff = { shutoffHeadM: s.shutoff, risePct, droops, status: droops || risePct < 10 ? 'warn' : 'ok' };
  }

  return {
    minFlow,
    suctionEnergy,
    temperature: rating(input.fluidTempC, input.maxTemperatureC, 0.95),
    pressure: rating(isFinite(s.maxHead) ? (sg * 9.80665 * s.maxHead) / 100 : null, input.maxPressureBar),
    power: rating(isFinite(s.maxPower) ? s.maxPower * sg : null, input.maxPowerKw, 0.95),
    shutoff,
  };
}
