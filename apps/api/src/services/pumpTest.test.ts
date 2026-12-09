import { describe, expect, it } from 'vitest';
import {
  correctToSpeed, evaluatePumpTest, hydraulicKw, npshAtFlow, parsePumpTest, parseTestTable, testTableText,
  type PumpTestPoint,
} from '@magnum-opus/shared';

const pt = (flow: number, head: number, over: Partial<PumpTestPoint> = {}): PumpTestPoint => ({
  flow_m3h: flow, head_m: head, power_kw: null, efficiency_pct: null, speed_rpm: null, npshr_m: null, ...over,
});

// The sold pump: H = 50 - 0.0015 Q^2, guaranteed 100 m3/h at 35 m, 80 %.
const H = (q: number, k = 1) => (50 - 0.0015 * q * q) * k;
const readings = (k = 1, eff = 80) => [0, 40, 70, 100, 120, 140].map(q =>
  pt(q, H(q, k), { power_kw: q > 0 ? hydraulicKw(q, H(q, k)) / (eff / 100) : 6 }));
const test = (points: PumpTestPoint[], over = {}) => ({
  grade: '2B', also: 'efficiency' as const, rated_speed_rpm: 1780,
  guarantee: { flow_m3h: 100, head_m: 35, efficiency_pct: 80, power_kw: 11.92, npshr_m: 3 }, points, ...over,
});

describe('correctToSpeed', () => {
  it('scales flow, head, power and NPSH by the affinity laws', () => {
    const c = correctToSpeed(pt(100, 30, { power_kw: 10, speed_rpm: 1700, npshr_m: 2 }), 1785);
    const r = 1785 / 1700;
    expect(c.flow_m3h).toBeCloseTo(100 * r, 6);
    expect(c.head_m).toBeCloseTo(30 * r * r, 6);
    expect(c.power_kw).toBeCloseTo(10 * r ** 3, 6);
    expect(c.npshr_m).toBeCloseTo(2 * r * r, 6);
    // Efficiency does not change with speed
    expect(c.efficiency_pct).toBeCloseTo((hydraulicKw(100, 30) / 10) * 100, 6);
  });
  it('leaves a reading at the rated speed, or with no speed, as it is', () => {
    expect(correctToSpeed(pt(80, 40), 1780)).toMatchObject({ flow_m3h: 80, head_m: 40, speed_ratio: 1 });
    expect(correctToSpeed(pt(80, 40, { speed_rpm: 1780 }), 1780).head_m).toBe(40);
  });
  it('works the power out from the efficiency when only that was read', () => {
    const c = correctToSpeed(pt(100, 35, { efficiency_pct: 80 }), 1780);
    expect(c.power_kw).toBeCloseTo(hydraulicKw(100, 35) / 0.8, 6);
    expect(c.efficiency_pct).toBe(80);
  });
});

describe('parseTestTable', () => {
  it('reads headed columns in any order, from a spreadsheet paste', () => {
    const t = parseTestTable('Speed (rpm)\tFlow (gpm)\tTDH (ft)\tBHP\tEff %\tNPSHr\n1,775\t440\t115.5\t17.2\t74.5\t9\n1775\t0\t140\t\t\t');
    expect(t.problem).toBeNull();
    expect(t.columns).toEqual(['speed', 'flow', 'head', 'power', 'efficiency', 'npshr']);
    expect(t.rows[0]).toEqual({ speed: 1775, flow: 440, head: 115.5, power: 17.2, efficiency: 74.5, npshr: 9 });
    expect(t.rows[1]).toMatchObject({ flow: 0, head: 140, power: null });
  });
  it('takes flow, head, power, efficiency, speed, NPSH in that order without headings', () => {
    const t = parseTestTable('100, 35, 12.1\n120, 28.4\n');
    expect(t.headed).toBe(false);
    expect(t.rows[0]).toMatchObject({ flow: 100, head: 35, power: 12.1 });
    expect(parseTestTable('100 35 12.1 79 1780 2.5').rows[0]).toEqual({ flow: 100, head: 35, power: 12.1, efficiency: 79, speed: 1780, npshr: 2.5 });
  });
  it('reports lines it leaves out and a table with no flow or head', () => {
    const t = parseTestTable('Flow,Head\n100,35\nabc,12\n50,0');
    expect(t.rows).toHaveLength(1);
    expect(t.skipped.map(s => s.line)).toEqual([3, 4]);
    expect(parseTestTable('Pressure,Amps\n1,2').problem).toMatch(/Flow/);
  });
});

describe('parsePumpTest', () => {
  it('accepts a test and fills the defaults', () => {
    const r = parsePumpTest({ rated_speed_rpm: 1780, guarantee: { flow_m3h: 100, head_m: 35 }, points: [{ flow_m3h: 100, head_m: 35 }] });
    expect('test' in r && r.test).toMatchObject({ grade: '2B', also: 'efficiency', serial_number: null, points: [pt(100, 35)] });
  });
  it('refuses a test with no readings, an unknown grade or a bad date', () => {
    const ok = { rated_speed_rpm: 1780, guarantee: { flow_m3h: 100, head_m: 35 }, points: [{ flow_m3h: 100, head_m: 35 }] };
    expect(parsePumpTest({ ...ok, points: [] })).toHaveProperty('error');
    expect(parsePumpTest({ ...ok, grade: '9Z' })).toHaveProperty('error');
    expect(parsePumpTest({ ...ok, test_date: 'last week' })).toHaveProperty('error');
    expect(parsePumpTest({ ...ok, points: [{ flow_m3h: 100, head_m: -1 }] })).toHaveProperty('error');
    expect(parsePumpTest({ ...ok, guarantee: {} })).toHaveProperty('error');
  });
});

describe('evaluatePumpTest', () => {
  it('passes a pump that meets its curve', () => {
    const r = evaluatePumpTest(test(readings()));
    expect(r.pass).toBe(true);
    expect(r.verdict!.head!.dev).toBeCloseTo(0, 3);
    expect(r.passing_grades).toContain('1B');
  });
  it('fails a pump that is 8 % low in head on grade 2B and passes it on none of the tight grades', () => {
    const r = evaluatePumpTest(test(readings(0.92)));
    expect(r.verdict!.head!.dev).toBeCloseTo(-0.08, 2);
    expect(r.verdict!.head!.ok).toBe(false);
    expect(r.passing_grades).not.toContain('1B');
    expect(r.passing_grades).not.toContain('2U');
  });
  it('fails on efficiency alone when the head is right', () => {
    const r = evaluatePumpTest(test(readings(1, 74)));
    expect(r.verdict!.hydraulicOk).toBe(true);
    expect(r.verdict!.efficiency!.ok).toBe(false);
    expect(r.pass).toBe(false);
    // With no efficiency guarantee the same test passes
    expect(evaluatePumpTest(test(readings(1, 74), { also: 'none' })).pass).toBe(true);
  });
  it('judges after correcting to the rated speed', () => {
    // Run 5 % slow: the raw readings look low, the corrected ones are on the curve
    const r = 0.95;
    const slow = readings().map(p => ({ ...p, flow_m3h: p.flow_m3h * r, head_m: p.head_m * r * r, power_kw: p.power_kw! * r ** 3, speed_rpm: 1780 * r }));
    const res = evaluatePumpTest(test(slow));
    expect(res.pass).toBe(true);
    expect(res.corrected[3].flow_m3h).toBeCloseTo(100, 6);
    expect(res.verdict!.head!.dev).toBeCloseTo(0, 3);
  });
  it('fails when the tested NPSH required is above the guarantee', () => {
    const pts = readings().map(p => ({ ...p, npshr_m: p.flow_m3h === 100 ? 3.4 : null }));
    const r = evaluatePumpTest(test(pts));
    expect(r.npsh).toMatchObject({ tested_m: 3.4, ok: false });
    expect(r.verdict!.pass).toBe(true);
    expect(r.pass).toBe(false);
    expect(r.passing_grades).toEqual([]);
  });
  it('gives no verdict with too few readings, and says why', () => {
    const r = evaluatePumpTest(test([pt(90, 38), pt(110, 31)]));
    expect(r.pass).toBeNull();
    expect(r.reason).toMatch(/three/);
  });
});

describe('npshAtFlow and testTableText', () => {
  it('reads NPSH between readings and near a single one', () => {
    expect(npshAtFlow([pt(80, 40, { npshr_m: 2 }), pt(120, 28, { npshr_m: 4 })], 100)).toBeCloseTo(3, 6);
    expect(npshAtFlow([pt(103, 34, { npshr_m: 2.7 })], 100)).toBe(2.7);
    expect(npshAtFlow([pt(60, 44, { npshr_m: 2 })], 100)).toBeNull();
  });
  it('writes a table that reads back the same', () => {
    const s = String;
    const text = testTableText([pt(100, 35, { power_kw: 12, speed_rpm: 1775 }), pt(50, 46)], { flow: s, head: s, power: s }, { flow: 'm³/h', head: 'm', power: 'kW' });
    const back = parseTestTable(text);
    expect(back.rows[0]).toMatchObject({ flow: 100, head: 35, power: 12, speed: 1775 });
    expect(back.rows[1]).toMatchObject({ flow: 50, head: 46, power: null, speed: null });
  });
});
