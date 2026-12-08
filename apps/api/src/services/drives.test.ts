import { describe, expect, it } from 'vitest';
import { driveLabel, driveMessages, parseDrive } from './drives.js';
import { buildPrice, sampleFormulas } from './pricing.js';

const good = { model_number: 'VFD-65', power_kw: 37, output_current_a: 65, voltage: '480V', enclosure: 'NEMA 1' };

describe('parseDrive', () => {
  it('accepts a complete drive', () => {
    expect(parseDrive({ ...good, manufacturer: ' ACME ', has_bypass: true })).toEqual({
      data: { modelNumber: 'VFD-65', powerKw: 37, outputCurrentA: 65, voltage: '480V', enclosure: 'NEMA 1', manufacturer: 'ACME', hasBypass: true },
    });
  });
  it('names what a new drive is missing', () => {
    expect(parseDrive({ model_number: 'VFD-65' })).toEqual({ error: 'Required: power_kw, output_current_a, voltage, enclosure' });
  });
  it('rejects a current of zero, a voltage with no number and two phases', () => {
    expect(parseDrive({ ...good, output_current_a: 0 })).toHaveProperty('error');
    expect(parseDrive({ ...good, voltage: 'mains' })).toHaveProperty('error');
    expect(parseDrive({ ...good, phase_in: 2 })).toHaveProperty('error');
    expect(parseDrive({ ...good, has_bypass: 'yes' })).toHaveProperty('error');
  });
  it('checks only what is sent on an edit, and cannot blank a required field', () => {
    expect(parseDrive({ enclosure: 'NEMA 12' }, true)).toEqual({ data: { enclosure: 'NEMA 12' } });
    expect(parseDrive({ voltage: '' }, true)).toHaveProperty('error');
    expect(parseDrive({ notes: '' }, true)).toEqual({ data: { notes: null } });
  });
});

describe('drive on a pump', () => {
  it('is described by maker, current, voltage and enclosure', () => {
    expect(driveLabel({ manufacturer: 'ACME', modelNumber: 'VFD-65', outputCurrentA: 65, voltage: '480V', enclosure: 'NEMA 12', hasBypass: true }))
      .toBe('ACME VFD-65, 65 A, 480V, NEMA 12, with bypass');
    expect(driveLabel({ manufacturer: null, modelNumber: 'VFD-65', outputCurrentA: 65, voltage: '480', enclosure: 'IP20', hasBypass: false }))
      .toBe('VFD-65, 65 A, 480 V, IP20');
  });
  it('is a driver line of the price build-up, not priced until the book has it', () => {
    const p = buildPrice([
      { layer: 'base', description: 'Pump', price: { price: 10000, cost: 6000, lead_time_weeks: 8 } },
      { layer: 'driver', description: 'Motor', price: { price: 4000, cost: 2500, lead_time_weeks: 6 } },
      { layer: 'driver', description: 'Variable speed drive VFD-65', price: null },
    ]);
    expect(p.total).toBe(14000);
    expect(p.complete).toBe(false);
    expect(p.lines[2]).toMatchObject({ unpriced: true, extended: null });
  });
  it('has a sample price that rises with size and with a bypass', () => {
    expect(sampleFormulas.drive({ powerKw: 37.3, hasBypass: false })).toBe(5180);
    expect(sampleFormulas.drive({ powerKw: 37.3, hasBypass: true })).toBe(8280);
    expect(sampleFormulas.leadTimeWeeks('drive', 5180)).toBe(4);
    expect(sampleFormulas.leadTimeWeeks('drive', 8280)).toBe(8);
  });
});

describe('driveMessages', () => {
  const motor = { modelNumber: 'M-50', powerKw: 37.3, voltage: '460V', phase: 3, fullLoadEfficiency: 94.5, fullLoadAmps: 60, serviceFactor: 1, isInverterDuty: true };
  const drive = (outputCurrentA: number, voltage = '480V') => ({ modelNumber: 'VFD', powerKw: 37, outputCurrentA, voltage });
  it('says nothing without a drive or when the drive fits', () => {
    expect(driveMessages(motor, null)).toEqual([]);
    expect(driveMessages(motor, drive(65))).toEqual([]);
  });
  it('warns about a drive with no motor, too little current or the wrong voltage', () => {
    expect(driveMessages(null, drive(65)).map(m => m.code)).toEqual(['DRIVE_WITHOUT_MOTOR']);
    const small = driveMessages(motor, drive(52));
    expect(small).toEqual([{ tier: 'warning', code: 'DRIVE_UNDERSIZED', message: 'Drive VFD is too small for the motor. The motor draws 60 A at full load; the drive gives 52 A.' }]);
    expect(driveMessages(motor, drive(65, '230V')).map(m => m.code)).toEqual(['DRIVE_VOLTAGE']);
  });
  it('advises on a standard motor and an oversized drive', () => {
    expect(driveMessages({ ...motor, isInverterDuty: false }, drive(65)).map(m => [m.tier, m.code])).toEqual([['advisory', 'MOTOR_NOT_INVERTER_DUTY']]);
    expect(driveMessages(motor, drive(156)).map(m => [m.tier, m.code])).toEqual([['advisory', 'DRIVE_OVERSIZED']]);
  });
});
