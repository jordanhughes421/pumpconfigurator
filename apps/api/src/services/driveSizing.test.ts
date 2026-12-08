import { describe, expect, it } from 'vitest';
import { driveFit, estimateFullLoadAmps, motorFullLoadAmps, parseVoltage, recommendDrive } from '@magnum-opus/shared';

const motor = { powerKw: 37.3, voltage: '460V', phase: 3, fullLoadEfficiency: 94.5, fullLoadAmps: 60, serviceFactor: 1.0, isInverterDuty: true };
const drive = (outputCurrentA: number, over = {}) => ({ powerKw: 37, outputCurrentA, voltage: '480V', ...over });

describe('parseVoltage', () => {
  it('reads volts from text and numbers', () => {
    expect(parseVoltage('460V')).toBe(460);
    expect(parseVoltage('460 V')).toBe(460);
    expect(parseVoltage('230/460')).toBe(460);
    expect(parseVoltage(400)).toBe(400);
    expect(parseVoltage('')).toBeNull();
    expect(parseVoltage(null)).toBeNull();
  });
});

describe('full load current', () => {
  it('is estimated from power, voltage and efficiency', () => {
    // 37300 / (1.732 * 460 * 0.945 * 0.85) = 58.3 A
    expect(estimateFullLoadAmps(motor)).toBeCloseTo(58.3, 1);
    // Single phase has no sqrt(3)
    expect(estimateFullLoadAmps({ powerKw: 1.5, voltage: 230, phase: 1, fullLoadEfficiency: 80 })).toBeCloseTo(9.6, 1);
    expect(estimateFullLoadAmps({ powerKw: 10, voltage: null })).toBeNull();
  });
  it('prefers the nameplate value', () => {
    expect(motorFullLoadAmps(motor)).toEqual({ amps: 60, estimated: false });
    expect(motorFullLoadAmps({ ...motor, fullLoadAmps: null })).toEqual({ amps: 58.3, estimated: true });
  });
});

describe('driveFit', () => {
  it('fits when the output current covers the motor current at the same voltage class', () => {
    const f = driveFit(motor, drive(65));
    expect(f.ok).toBe(true);
    expect(f.issues).toEqual([]);
    expect(f.load).toBeCloseTo(60 / 65, 6);
    expect(driveFit(motor, drive(60)).ok).toBe(true);
  });
  it('does not fit when the current is short, whatever the power rating says', () => {
    const f = driveFit(motor, drive(52, { powerKw: 45 }));
    expect(f.ok).toBe(false);
    expect(f.issues).toContain('current_too_low');
  });
  it('does not fit across voltage classes', () => {
    const f = driveFit(motor, drive(65, { voltage: '230V' }));
    expect(f.ok).toBe(false);
    expect(f.issues).toEqual(['voltage_mismatch']);
    // Unknown voltage is not held against the drive
    expect(driveFit(motor, drive(65, { voltage: null })).ok).toBe(true);
  });
  it('points out an oversized drive, a standard motor and a service factor without failing them', () => {
    expect(driveFit(motor, drive(156)).issues).toEqual(['oversized']);
    const f = driveFit({ ...motor, isInverterDuty: false, serviceFactor: 1.15 }, drive(65));
    expect(f.ok).toBe(true);
    expect(f.issues).toEqual(['not_inverter_duty', 'service_factor']);
  });
  it('cannot check a motor with no current and no voltage', () => {
    const f = driveFit({ powerKw: 10, voltage: null }, drive(65));
    expect(f.ok).toBe(false);
    expect(f.issues).toContain('current_unknown');
  });
});

describe('recommendDrive', () => {
  it('picks the smallest drive that fits', () => {
    const drives = [drive(124), drive(52), drive(77), drive(65), drive(65, { voltage: '230V' })];
    expect(recommendDrive(motor, drives)).toEqual(drive(65));
    expect(recommendDrive(motor, [drive(40)])).toBeNull();
  });
});
