import { describe, expect, it } from 'vitest';
import {
  bankHead, defaultSystemInputs, frictionCoefficient, noFlowSpeedRatio, parseSystemInputs, perPumpSystem,
  readSystemInputs, solveSystem, speedForFlow, speedPoints, speedSteps, stagingPoints, systemDesignFlow,
  type SystemInputs,
} from '@magnum-opus/shared';
import { REF } from './curveFixture.js';

// REF: H = 50 - 0.0015 Q^2, P = 5 + 0.1 Q, BEP 100 m3/h, valid 0 to 140 m3/h.
const sys = (over: Partial<SystemInputs> = {}): SystemInputs => ({
  staticHeadM: 20, frictionHeadM: 15, staticRangeM: 0, arrangement: 'single', pumps: 1, variableSpeed: false, minSpeedPct: 50, ...over,
});

describe('parseSystemInputs', () => {
  it('accepts a single pump system and fills the optional fields', () => {
    const r = parseSystemInputs({ staticHeadM: 12, frictionHeadM: 8 });
    expect(r).toEqual({ inputs: { staticHeadM: 12, frictionHeadM: 8, staticRangeM: 0, arrangement: 'single', pumps: 1, variableSpeed: false, minSpeedPct: 50 } });
  });
  it('needs a pump count for parallel and series', () => {
    expect(parseSystemInputs({ staticHeadM: 12, frictionHeadM: 8, arrangement: 'parallel' })).toHaveProperty('error');
    expect(parseSystemInputs({ staticHeadM: 12, frictionHeadM: 8, arrangement: 'parallel', pumps: 7 })).toHaveProperty('error');
    expect(parseSystemInputs({ staticHeadM: 12, frictionHeadM: 8, arrangement: 'series', pumps: 2 })).toHaveProperty('inputs');
  });
  it('keeps a single pump at one pump whatever is sent', () => {
    const r = parseSystemInputs({ staticHeadM: 12, frictionHeadM: 8, arrangement: 'single', pumps: 4 });
    expect('inputs' in r && r.inputs.pumps).toBe(1);
  });
  it('rejects negative friction, text and unknown arrangements', () => {
    expect(parseSystemInputs({ staticHeadM: 12, frictionHeadM: -1 })).toHaveProperty('error');
    expect(parseSystemInputs({ staticHeadM: '12', frictionHeadM: 1 })).toHaveProperty('error');
    expect(parseSystemInputs({ staticHeadM: 12, frictionHeadM: 1, arrangement: 'ring' })).toHaveProperty('error');
    expect(parseSystemInputs([])).toHaveProperty('error');
  });
  it('reads a stored value as null when it is missing or invalid', () => {
    expect(readSystemInputs(null)).toBeNull();
    expect(readSystemInputs({ nonsense: true })).toBeNull();
    expect(readSystemInputs(sys())?.staticHeadM).toBe(20);
  });
  it('defaults to half the duty head static', () => {
    expect(defaultSystemInputs(41)).toMatchObject({ staticHeadM: 20.5, frictionHeadM: 20.5, arrangement: 'single', pumps: 1 });
  });
});

describe('friction coefficient', () => {
  it('is set at the design flow, which is every parallel pump at duty flow', () => {
    expect(systemDesignFlow(sys(), 100)).toBe(100);
    expect(systemDesignFlow(sys({ arrangement: 'parallel', pumps: 3 }), 100)).toBe(300);
    expect(systemDesignFlow(sys({ arrangement: 'series', pumps: 3 }), 100)).toBe(100);
    expect(frictionCoefficient(sys(), 100)).toBeCloseTo(0.0015, 9);
    expect(frictionCoefficient(sys({ arrangement: 'parallel', pumps: 2 }), 100)).toBeCloseTo(15 / 40000, 9);
  });
  it('gives each pump the same equivalent system when all run', () => {
    expect(perPumpSystem(sys({ arrangement: 'parallel', pumps: 2 }), 100)).toEqual({ staticHeadM: 20, k: 0.0015 });
    const s = perPumpSystem(sys({ arrangement: 'series', pumps: 2, staticHeadM: 40, frictionHeadM: 30 }), 100);
    expect(s.staticHeadM).toBe(20);
    expect(s.k).toBeCloseTo(0.0015, 9);
  });
});

describe('solveSystem', () => {
  it('finds the single pump operating point', () => {
    // 50 - 0.0015 Q^2 = 20 + 0.0015 Q^2  ->  Q = 100
    const s = solveSystem(REF, { running: 1, arrangement: 'single', speedRatio: 1 }, { staticHeadM: 20, k: 0.0015 });
    expect(s.point?.flow_m3h).toBeCloseTo(100, 1);
    expect(s.point?.head_m).toBeCloseTo(35, 1);
    expect(s.point?.pump_power_kw).toBeCloseTo(15, 1);
    expect(s.point?.pct_of_bep).toBeCloseTo(100, 0);
    expect(s.point?.operating_region).toBe('POR');
  });
  it('adds flows for pumps in parallel', () => {
    const k = frictionCoefficient(sys({ arrangement: 'parallel', pumps: 2 }), 100);
    const s = solveSystem(REF, { running: 2, arrangement: 'parallel', speedRatio: 1 }, { staticHeadM: 20, k });
    expect(s.point?.flow_m3h).toBeCloseTo(200, 1);
    expect(s.point?.pump_flow_m3h).toBeCloseTo(100, 1);
    expect(s.point?.head_m).toBeCloseTo(35, 1);
    expect(s.point?.total_power_kw).toBeCloseTo(30, 1);
  });
  it('one of two parallel pumps runs further out on its curve, at less than half the flow gain', () => {
    const rows = stagingPoints(REF, sys({ arrangement: 'parallel', pumps: 2 }), 100);
    const one = rows[0].point!;
    // 50 - 0.0015 Q^2 = 20 + 0.000375 Q^2  ->  Q = 126.49
    expect(one.flow_m3h).toBeCloseTo(126.49, 1);
    expect(one.pct_of_bep).toBeGreaterThan(120);
    expect(one.operating_region).toBe('outside');
    expect(rows[1].point!.flow_m3h).toBeLessThan(2 * one.flow_m3h);
  });
  it('adds heads for pumps in series', () => {
    const s2 = sys({ arrangement: 'series', pumps: 2, staticHeadM: 40, frictionHeadM: 30 });
    const s = solveSystem(REF, { running: 2, arrangement: 'series', speedRatio: 1 }, { staticHeadM: 40, k: frictionCoefficient(s2, 100) });
    expect(s.point?.flow_m3h).toBeCloseTo(100, 1);
    expect(s.point?.head_m).toBeCloseTo(70, 1);
    expect(s.point?.pump_head_m).toBeCloseTo(35, 1);
    expect(bankHead(REF, { running: 2, arrangement: 'series', speedRatio: 1 }, 0)).toBeCloseTo(100, 9);
  });
  it('says so when the pumps cannot lift the static head', () => {
    expect(solveSystem(REF, { running: 1, arrangement: 'single', speedRatio: 1 }, { staticHeadM: 60, k: 0.001 })).toEqual({ point: null, reason: 'no_flow' });
    // One of two series pumps against a head meant for both
    const rows = stagingPoints(REF, sys({ arrangement: 'series', pumps: 2, staticHeadM: 60, frictionHeadM: 10 }), 100);
    expect(rows[0].reason).toBe('no_flow');
    expect(rows[1].point).not.toBeNull();
  });
  it('says so when the pump runs past the end of its curve', () => {
    expect(solveSystem(REF, { running: 1, arrangement: 'single', speedRatio: 1 }, { staticHeadM: 5, k: 0.0001 })).toEqual({ point: null, reason: 'past_end_of_curve' });
  });
  it('multiplies power by specific gravity', () => {
    const s = solveSystem(REF, { running: 1, arrangement: 'single', speedRatio: 1 }, { staticHeadM: 20, k: 0.0015, sg: 1.2 });
    expect(s.point?.pump_power_kw).toBeCloseTo(18, 1);
  });
});

describe('variable speed', () => {
  it('follows the affinity laws on a friction-only system', () => {
    // No static head: the point slides along a parabola through the origin, so flow follows speed
    const s = solveSystem(REF, { running: 1, arrangement: 'single', speedRatio: 0.8 }, { staticHeadM: 0, k: 0.0035 });
    expect(s.point?.flow_m3h).toBeCloseTo(80, 1);
    expect(s.point?.head_m).toBeCloseTo(35 * 0.64, 1);
    expect(s.point?.pump_power_kw).toBeCloseTo(15 * 0.512, 1);
    expect(s.point?.pct_of_bep).toBeCloseTo(100, 0);
    expect(s.point?.speed_rpm).toBe(1400);
  });
  it('lists the speed steps down to the lowest allowed speed', () => {
    expect(speedSteps(50)).toEqual([100, 90, 80, 70, 60, 50]);
    expect(speedSteps(65)).toEqual([100, 90, 80, 70, 65]);
    expect(speedSteps(100)).toEqual([100]);
  });
  it('stops delivering below the speed that lifts the static head', () => {
    // 50 r^2 = 20  ->  r = 0.632
    expect(noFlowSpeedRatio(REF, sys())).toBeCloseTo(0.6325, 3);
    expect(noFlowSpeedRatio(REF, sys({ staticHeadM: 0 }))).toBeNull();
    expect(noFlowSpeedRatio(REF, sys({ arrangement: 'series', pumps: 2, staticHeadM: 40 }))).toBeCloseTo(0.6325, 3);
    const rows = speedPoints(REF, sys(), 100);
    expect(rows.find(r => r.speed_pct === 70)?.point).not.toBeNull();
    expect(rows.find(r => r.speed_pct === 60)?.reason).toBe('no_flow');
  });
  it('finds the speed for a wanted flow and the saving against throttling', () => {
    // System 20 + 0.0015 Q^2 needs 29.6 m at 80 m3/h; r^2 * 50 - 0.0015 * 6400 = 29.6  ->  r = 0.885
    const r = speedForFlow(REF, { running: 1, arrangement: 'single' }, 80, { staticHeadM: 20, k: 0.0015 })!;
    expect(r.point.speed_pct).toBeCloseTo(88.54, 1);
    expect(r.point.flow_m3h).toBeCloseTo(80, 2);
    expect(r.point.head_m).toBeCloseTo(29.6, 1);
    // Throttled at full speed: 5 + 0.1 * 80 = 13 kW
    expect(r.throttled_power_kw).toBeCloseTo(13, 1);
    expect(r.saving_pct).toBeGreaterThan(20);
    expect(r.point.pump_power_kw).toBeLessThan(13);
  });
  it('has no throttled comparison when full speed falls short of the flow', () => {
    const r = speedForFlow(REF, { running: 1, arrangement: 'single' }, 110, { staticHeadM: 20, k: 0.0015 })!;
    expect(r.point.speed_pct).toBeGreaterThan(100);
    expect(r.throttled_power_kw).toBeNull();
    expect(r.saving_pct).toBeNull();
  });
  it('returns null when no speed reaches the flow', () => {
    expect(speedForFlow(REF, { running: 1, arrangement: 'single' }, 400, { staticHeadM: 20, k: 0.0015 })).toBeNull();
    expect(speedForFlow(REF, { running: 1, arrangement: 'single' }, 0, { staticHeadM: 20, k: 0.0015 })).toBeNull();
  });
});
