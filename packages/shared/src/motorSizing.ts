/**
 * Motor sizing rules. Pure functions, metric (kW).
 *
 * - duty: rating covers the power at the duty point plus a 10% margin.
 * - endOfCurve: rating covers the highest power anywhere on the selected
 *   impeller's curve (non-overloading), no extra margin.
 * - api610: rating covers the duty power times the API 610 driver margin,
 *   which depends on the motor nameplate rating: 125% below 22 kW (30 hp),
 *   115% from 22 to 55 kW (30 to 75 hp), 110% above 55 kW.
 */
export type SizingBasis = 'duty' | 'endOfCurve' | 'api610';

export const SIZING_LABELS: Record<SizingBasis, string> = {
  duty: 'Duty point + 10%',
  endOfCurve: 'End of curve',
  api610: 'API 610 margins',
};

export const DUTY_MARGIN = 1.1;
/** Motor speed within this fraction of the pump speed counts as a match. */
export const SPEED_TOLERANCE = 0.03;

export function api610Margin(ratingKw: number): number {
  if (ratingKw < 22) return 1.25;
  if (ratingKw <= 55) return 1.15;
  return 1.1;
}

export interface SizingInput {
  basis: SizingBasis;
  /** Shaft power at the duty point, corrected for specific gravity. */
  dutyKw: number | null;
  /** Highest shaft power on the selected curve, corrected for specific gravity. */
  endOfCurveKw: number | null;
  /** Count the service factor as usable power. */
  useServiceFactor: boolean;
}

/** Power the pump needs from this motor under the chosen rule; null when it cannot be worked out. */
export function requiredKw(input: SizingInput, ratingKw: number): number | null {
  if (input.basis === 'endOfCurve') return input.endOfCurveKw;
  if (input.dutyKw == null) return null;
  return input.dutyKw * (input.basis === 'api610' ? api610Margin(ratingKw) : DUTY_MARGIN);
}

export interface MotorFit {
  /** null when the required power is unknown. */
  powerOk: boolean | null;
  speedOk: boolean;
  ok: boolean;
  /** Power this motor may deliver under the rule (rating, or rating x service factor). */
  usableKw: number;
  /** Duty power as a fraction of the nameplate rating. */
  load: number | null;
  /** The motor is never overloaded anywhere on the curve, without leaning on the service factor. */
  nonOverloading: boolean | null;
}

/** The smallest motor that covers the power and matches the speed; null when none does. */
export function smallestFittingMotor<T extends { powerKw: number; serviceFactor: number; speedRpm: number }>(
  input: SizingInput, motors: T[], pumpSpeedRpm: number,
): T | null {
  return motors
    .filter(m => motorFit(input, m, pumpSpeedRpm).ok)
    .reduce<T | null>((best, m) => (best === null || m.powerKw < best.powerKw ? m : best), null);
}

export function motorFit(
  input: SizingInput, motor: { powerKw: number; serviceFactor: number; speedRpm: number }, pumpSpeedRpm: number,
): MotorFit {
  const usableKw = motor.powerKw * (input.useServiceFactor && motor.serviceFactor > 1 ? motor.serviceFactor : 1);
  const need = requiredKw(input, motor.powerKw);
  const powerOk = need == null ? null : usableKw >= need - 1e-9;
  const speedOk = pumpSpeedRpm > 0 && Math.abs(motor.speedRpm - pumpSpeedRpm) / pumpSpeedRpm <= SPEED_TOLERANCE;
  return {
    powerOk, speedOk, ok: powerOk === true && speedOk, usableKw,
    load: input.dutyKw != null && motor.powerKw > 0 ? input.dutyKw / motor.powerKw : null,
    nonOverloading: input.endOfCurveKw != null ? motor.powerKw >= input.endOfCurveKw - 1e-9 : null,
  };
}
