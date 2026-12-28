import { describe, expect, it } from 'vitest';
import { checkPump, fillMessage, pumpValueProblem, type CurveSet, type PumpReadinessInput } from '@magnum-opus/shared';
import { notReadyMessage, parseOverrideReason, summarize, withoutMissingData } from './readiness.js';
import { orderLock, printedLeadTime, updateProblem, type SnapshotLine } from './quotes.js';
import { pickDefaultMaterial } from './defaultMaterials.js';

const curve = (curve_type: string, points: [number, number][]) => ({
  curve_type, representation: 'points', data_points: points.map(([Q, value]) => ({ Q, value })), valid_q_min: points[0][0], valid_q_max: points[points.length - 1][0],
});
// 50 m, 80 % and 17 kW at 100 m³/h, the best efficiency flow; 3 m of NPSH required
const curves = {
  speed_rpm: 1750, impeller_diameter_mm: 300,
  HQ: curve('HQ', [[0, 62], [50, 58], [100, 50], [150, 36]]),
  EQ: curve('EQ', [[0, 0], [50, 60], [100, 80], [150, 65]]),
  PQ: curve('PQ', [[0, 8], [50, 13], [100, 17], [150, 21]]),
  NPSHR: curve('NPSHR', [[0, 2], [50, 2.3], [100, 3], [150, 4.5]]),
} as unknown as CurveSet;

const pump = (over: Partial<PumpReadinessInput> = {}): PumpReadinessInput => ({
  curves, hiTypeCode: 'OH1', dutyFlowM3h: 100, dutyHeadM: 50, npshaM: 8, fluidSg: 1, fluidTempC: 20,
  trimMm: 300, minTrimMm: 240, maxTrimMm: 330, speedRpm: 1750,
  size: { minFlowM3h: 25, diameterMm: 300, speedRpm: 1750, ratedFlowM3h: 100, ratedNpshrM: 3 },
  model: { suctionSizeMm: 100, maxTemperatureC: 120, maxPressureBar: 16, maxPowerKw: 55 },
  motor: { powerKw: 22, serviceFactor: 1.15, speedRpm: 1765, name: 'M-22' }, hasDrive: false, api610: false, ...over,
});
const codes = (over: Partial<PumpReadinessInput>, tier?: string) => checkPump(pump(over)).filter(m => !tier || m.tier === tier).map(m => m.code);

describe('checkPump', () => {
  it('has nothing against a pump that suits its duty', () => {
    expect(checkPump(pump())).toEqual([]);
  });
  it('blocks a pump that cavitates, and warns on a thin margin or no NPSH entered', () => {
    expect(codes({ npshaM: 0.5 }, 'hard_block')).toEqual(['NPSH_SHORT']);
    expect(codes({ npshaM: 3.1 }, 'hard_block')).toEqual(['NPSH_MARGIN_TOO_LOW']);
    expect(codes({ npshaM: 3.6 }, 'hard_block')).toEqual([]);
    expect(codes({ npshaM: 3.6 })).toContain('NPSH_MARGIN_LOW');
    expect(codes({ npshaM: 0 })).toEqual(['NPSH_NOT_CHECKED']);
  });
  it('blocks a head well short of the duty and only warns inside 5 %', () => {
    expect(codes({ dutyHeadM: 60 }, 'hard_block')).toEqual(['HEAD_SHORT']);
    expect(codes({ dutyHeadM: 51.5 })).toEqual(['HEAD_SLIGHTLY_SHORT']);
    expect(codes({ dutyHeadM: 50.3 })).toEqual([]);
    expect(codes({ dutyHeadM: 40 })).toEqual(['HEAD_OVER']);
  });
  it('blocks a duty flow off the curve or under the minimum flow', () => {
    expect(codes({ dutyFlowM3h: 200 }, 'hard_block')).toEqual(['DUTY_OUTSIDE_CURVE']);
    expect(codes({ dutyFlowM3h: 20, dutyHeadM: 60 }, 'hard_block')).toEqual(['BELOW_MINIMUM_FLOW', 'OUTSIDE_ALLOWABLE_REGION', 'NEAR_SHUTOFF']);
    expect(codes({ dutyFlowM3h: 130, dutyHeadM: 41.6 })).toContain('OUTSIDE_ALLOWABLE_REGION');
  });
  it('blocks a motor that is too small, and warns when only the margin is missing', () => {
    expect(codes({ motor: { powerKw: 0.75, serviceFactor: 1.15, speedRpm: 1765, name: 'M' } })).toEqual(['MOTOR_TOO_SMALL']);
    expect(codes({ motor: { powerKw: 18, serviceFactor: 1, speedRpm: 1765, name: 'M' } })).toEqual(['MOTOR_MARGIN_LOW']);
    expect(codes({ api610: true, motor: { powerKw: 19, serviceFactor: 1, speedRpm: 1765, name: 'M' } })).toEqual(['MOTOR_MARGIN_LOW']);
  });
  it('counts the specific gravity in the motor load', () => {
    expect(codes({ fluidSg: 1.6, motor: { powerKw: 22, serviceFactor: 1, speedRpm: 1765, name: 'M' } }, 'hard_block')).toEqual(['MOTOR_TOO_SMALL']);
  });
  it('blocks a motor at another speed unless there is a drive', () => {
    const motor = { powerKw: 22, serviceFactor: 1.15, speedRpm: 1450, name: 'M' };
    expect(codes({ motor })).toEqual(['MOTOR_SPEED_MISMATCH']);
    expect(codes({ motor, hasDrive: true })).toEqual(['DRIVE_ABOVE_BASE_SPEED']);
    expect(codes({ motor: { ...motor, speedRpm: 3530 }, hasDrive: true })).toEqual([]);
  });
  it('warns, and does not block, when no motor is chosen or there are no curves', () => {
    expect(codes({ motor: null })).toEqual(['NO_MOTOR']);
    expect(checkPump(pump({ curves: null })).map(m => [m.tier, m.code])).toEqual([['warning', 'NO_CURVES']]);
  });
  it('blocks a trim out of range unless engineering approved it', () => {
    expect(codes({ trimMm: 200 }, 'hard_block')).toEqual(['TRIM_OUT_OF_RANGE']);
    expect(codes({ trimMm: 200, trimApproved: true })).toEqual(['TRIM_SPECIAL']);
  });
  it('blocks a liquid or a pressure the pump is not rated for', () => {
    expect(codes({ fluidTempC: 150 }, 'hard_block')).toEqual(['TEMPERATURE_OVER_LIMIT']);
    expect(codes({ model: { ...pump().model, maxPressureBar: 5 } }, 'hard_block')).toEqual(['PRESSURE_OVER_LIMIT']);
  });
  it('can say its numbers in other units', () => {
    const m = checkPump(pump({ npshaM: 0.5 }))[0];
    expect(m.message).toContain('0.5 m of NPSH is available and it needs 3.0 m');
    expect(fillMessage(m.template!, m.values, v => `${(v.value * 3.28084).toFixed(1)} ft`)).toContain('1.6 ft of NPSH');
  });
});

describe('pumpValueProblem', () => {
  const limits = { catalogSpeedRpm: 1750, minTrimMm: 240, maxTrimMm: 330, maxStages: 1 };
  it('refuses the impossible values', () => {
    for (const v of [{ speed_rpm: -5 }, { speed_rpm: 99999 }, { impeller_trim_mm: 1 }, { duty_flow_m3h: -10 }, { duty_head_m: 0 }, { num_stages: 0 }, { num_stages: 2 }, { npsha_m: -1 }, { speed_rpm: 'fast' }]) {
      expect(pumpValueProblem(v, limits), JSON.stringify(v)).toBeTruthy();
    }
  });
  it('accepts the pump’s own range, motor slip and values left out', () => {
    expect(pumpValueProblem({ speed_rpm: 1780, impeller_trim_mm: 240, num_stages: 1, duty_flow_m3h: 100, duty_head_m: 50, npsha_m: 0 }, limits)).toBeNull();
    expect(pumpValueProblem({ speed_rpm: null, impeller_trim_mm: null }, limits)).toBeNull();
  });
  it('takes an approved special trim under the range, never over it', () => {
    expect(pumpValueProblem({ impeller_trim_mm: 200 }, { ...limits, trimApproved: true })).toBeNull();
    expect(pumpValueProblem({ impeller_trim_mm: 340 }, { ...limits, trimApproved: true })).toBeTruthy();
  });
});

describe('ready to quote', () => {
  it('is invalid on any block and names the first problem of each pump', () => {
    expect(summarize(checkPump(pump({ npshaM: 0.5 }))).status).toBe('invalid');
    expect(summarize(checkPump(pump({ motor: null }))).status).toBe('warning');
    expect(summarize([]).status).toBe('valid');
    expect(notReadyMessage([{ configuration_id: 'a', pump: 'P-1', blocks: [] }])).toBeNull();
    expect(notReadyMessage([{ configuration_id: 'a', pump: 'P-1', blocks: ['It cavitates.', 'x'] }])).toBe('This quote is not ready. P-1: It cavitates. (and 1 more)');
  });
  it('does not block on a certification it could not judge', () => {
    expect(withoutMissingData({ tier: 'cert_block', code: 'BABA_NOT_EVALUATED', message: '' }).tier).toBe('warning');
    expect(withoutMissingData({ tier: 'cert_block', code: 'BABA_VIOLATION', message: '' }).tier).toBe('cert_block');
  });
  it('takes an override only with a real reason', () => {
    expect(parseOverrideReason('')).toBeNull();
    expect(parseOverrideReason('  Tested at the factory ')).toBe('Tested at the factory');
    expect(() => parseOverrideReason('ok')).toThrow();
  });
});

describe('ordered quotes', () => {
  const open = { status: 'issued', accepted: false, hasOrderPack: false };
  it('are locked once won, accepted or packed', () => {
    expect(orderLock(open)).toBeNull();
    expect(orderLock({ ...open, status: 'won' })).toMatch(/won/);
    expect(orderLock({ ...open, status: 'lost', accepted: true })).toMatch(/ordered/);
  });
  it('keep their terms; only the status may move', () => {
    const won = { ...open, status: 'won' };
    expect(updateProblem(won, { discountPct: 50 })).toBeTruthy();
    expect(updateProblem(won, { status: 'issued', customerName: 'Other' })).toBeTruthy();
    expect(updateProblem(won, { status: 'issued' })).toBeNull();
    expect(updateProblem({ ...won, accepted: true }, { status: 'issued' })).toBeTruthy();
    expect(updateProblem({ ...won, accepted: true }, { status: 'lost' })).toBeNull();
    expect(updateProblem(open, { discountPct: 50 })).toBeNull();
  });
});

describe('printedLeadTime', () => {
  const s = (lead_time: string | null, weeks: (number | null)[]) => ({
    quote: { number: 'Q', customer_name: null, customer_ref: null, validity_days: 30, lead_time, notes: null },
    lines: weeks.map(w => ({ lead_time_weeks: w }) as unknown as SnapshotLine),
  });
  it('is the typed wording, else the slowest pump, else nothing', () => {
    expect(printedLeadTime(s('12 to 14 weeks', [8]))).toBe('12 to 14 weeks');
    expect(printedLeadTime(s(null, [8, 14]))).toBe('14 weeks after order');
    expect(printedLeadTime(s(null, [8, null]))).toBeNull();
    expect(printedLeadTime(s(null, []))).toBeNull();
  });
});

describe('pickDefaultMaterial', () => {
  const packing = { material_code: 'PKG_PTFE', is_default: true }, sic = { material_code: 'SIC', is_default: false }, ci = { material_code: 'CI', is_default: false };
  it('takes the default, else the first that suits', () => {
    expect(pickDefaultMaterial('casing', [ci, { ...sic, is_default: true }], null)?.material_code).toBe('SIC');
    expect(pickDefaultMaterial('casing', [ci, sic], null)).toBe(ci);
    expect(pickDefaultMaterial('casing', [], null)).toBeNull();
  });
  it('gives a seal packing only when the pump is packed', () => {
    expect(pickDefaultMaterial('mechanical_seal_de', [packing, sic], null)).toBe(sic);
    expect(pickDefaultMaterial('mechanical_seal', [packing, sic], 'packed')).toBe(packing);
  });
});
