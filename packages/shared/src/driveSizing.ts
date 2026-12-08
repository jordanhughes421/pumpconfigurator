// Sizing a variable speed drive (VFD) for a pump motor.
//
// A centrifugal pump is a variable torque load, so the drive is picked on its normal
// duty output current: it must carry the motor's full load current at the motor's
// voltage. Power ratings on drives are only nominal, so current decides. Pure functions.

/** Power factor assumed when a motor's full load current has to be estimated. */
export const ASSUMED_POWER_FACTOR = 0.85;
/** Efficiency assumed when the motor does not state one, %. */
export const ASSUMED_EFFICIENCY_PCT = 92;
/** Supply voltages within this fraction count as the same class (460 V motors on 480 V drives). */
export const VOLTAGE_TOLERANCE = 0.1;
/** A drive this many times larger than the motor protects and controls it poorly. */
export const OVERSIZE_RATIO = 2;

/** "460V", "460 V", "230/460" (the higher one) or 460 as a number of volts; null when there is none. */
export function parseVoltage(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  const numbers = (v.match(/\d+(?:\.\d+)?/g) ?? []).map(Number).filter(n => n > 0);
  return numbers.length > 0 ? Math.max(...numbers) : null;
}

export interface MotorForDrive {
  powerKw: number;
  voltage: string | number | null;
  phase?: number | null;
  /** Full load efficiency, % */
  fullLoadEfficiency?: number | null;
  /** Nameplate full load current, A */
  fullLoadAmps?: number | null;
  serviceFactor?: number | null;
  isInverterDuty?: boolean | null;
}

export interface DriveForMotor {
  powerKw: number;
  /** Continuous output current at normal (variable torque) duty, A */
  outputCurrentA: number;
  voltage: string | number | null;
}

/** Full load current from power, voltage and efficiency: I = P / (sqrt(3) * V * efficiency * power factor). */
export function estimateFullLoadAmps(m: Pick<MotorForDrive, 'powerKw' | 'voltage' | 'phase' | 'fullLoadEfficiency'>, powerFactor = ASSUMED_POWER_FACTOR): number | null {
  const volts = parseVoltage(m.voltage);
  if (!volts || !(m.powerKw > 0)) return null;
  const eff = (m.fullLoadEfficiency && m.fullLoadEfficiency > 0 ? m.fullLoadEfficiency : ASSUMED_EFFICIENCY_PCT) / 100;
  const phases = m.phase === 1 ? 1 : Math.sqrt(3);
  return Math.round(((m.powerKw * 1000) / (phases * volts * eff * powerFactor)) * 10) / 10;
}

/** The motor's full load current: the nameplate value, else an estimate that says so. */
export function motorFullLoadAmps(m: MotorForDrive): { amps: number | null; estimated: boolean } {
  if (m.fullLoadAmps && m.fullLoadAmps > 0) return { amps: m.fullLoadAmps, estimated: false };
  return { amps: estimateFullLoadAmps(m), estimated: true };
}

export type DriveIssue =
  | 'current_too_low'
  | 'voltage_mismatch'
  | 'current_unknown'
  | 'oversized'
  | 'not_inverter_duty'
  | 'service_factor';

export interface DriveFit {
  /** The drive can run this motor at its full load */
  ok: boolean;
  currentOk: boolean | null;
  voltageOk: boolean | null;
  /** Current the drive must carry, A */
  requiredAmps: number | null;
  /** True when that current was estimated, not read from the motor */
  estimated: boolean;
  /** Required current as a share of the drive's output current, 0 to 1 and beyond */
  load: number | null;
  /** Reasons it does not fit, then points to check */
  issues: DriveIssue[];
}

/** Does this drive suit this motor on a pump? */
export function driveFit(motor: MotorForDrive, drive: DriveForMotor): DriveFit {
  const { amps, estimated } = motorFullLoadAmps(motor);
  const issues: DriveIssue[] = [];
  const mv = parseVoltage(motor.voltage);
  const dv = parseVoltage(drive.voltage);
  const voltageOk = mv && dv ? Math.abs(mv - dv) / dv <= VOLTAGE_TOLERANCE : null;
  const currentOk = amps === null ? null : drive.outputCurrentA >= amps - 1e-9;
  if (voltageOk === false) issues.push('voltage_mismatch');
  if (currentOk === false) issues.push('current_too_low');
  if (currentOk === null) issues.push('current_unknown');
  const load = amps !== null && drive.outputCurrentA > 0 ? amps / drive.outputCurrentA : null;
  const ok = currentOk === true && voltageOk !== false;
  if (ok && load !== null && load < 1 / OVERSIZE_RATIO) issues.push('oversized');
  if (motor.isInverterDuty === false) issues.push('not_inverter_duty');
  if (motor.serviceFactor && motor.serviceFactor > 1) issues.push('service_factor');
  return { ok, currentOk, voltageOk, requiredAmps: amps, estimated, load, issues };
}

export const DRIVE_ISSUE_TEXT: Record<DriveIssue, string> = {
  current_too_low: 'The drive\'s output current is below the motor\'s full load current.',
  voltage_mismatch: 'The drive and the motor are for different voltages.',
  current_unknown: 'The motor\'s full load current is not known, so the drive cannot be checked.',
  oversized: 'The drive is more than twice the size of the motor, which weakens motor protection and control.',
  not_inverter_duty: 'The motor is not rated for inverter duty. Check its insulation with the maker, or add an output filter.',
  service_factor: 'On a drive the motor\'s service factor is normally taken as 1.0, so do not count on it.',
};

/** The smallest drive that fits the motor; null when none does. */
export function recommendDrive<D extends DriveForMotor>(motor: MotorForDrive, drives: D[]): D | null {
  const fitting = drives.filter(d => driveFit(motor, d).ok);
  fitting.sort((a, b) => a.outputCurrentA - b.outputCurrentA || a.powerKw - b.powerKw);
  return fitting[0] ?? null;
}
