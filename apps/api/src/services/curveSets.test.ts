// Unit tests for which curve set a pump uses (no database needed).
import { describe, expect, it } from 'vitest';
import { curveAssignmentProblem, curveSourceNote, pickCurveSet, type CurveSetChoice } from './curveSets.js';

const set = (id: string, over: Partial<CurveSetChoice> = {}): CurveSetChoice => ({
  id, hydraulic_id: null, is_reference: true, impeller_diameter_mm: 250, complete: true, ...over,
});

describe('pickCurveSet', () => {
  it("uses the combination's own curves before the size's catalog curves", () => {
    const sets = [set('catalog'), set('a', { hydraulic_id: 'A' }), set('b', { hydraulic_id: 'B' })];
    expect(pickCurveSet(sets, 'B')).toEqual({ set: sets[2], match: 'pairing' });
    expect(pickCurveSet(sets, 'A')?.set.id).toBe('a');
  });

  it("falls back to the size's catalog curves when the combination has none", () => {
    const sets = [set('catalog'), set('a', { hydraulic_id: 'A' })];
    expect(pickCurveSet(sets, 'B')).toEqual({ set: sets[0], match: 'size' });
    expect(pickCurveSet(sets, null)).toEqual({ set: sets[0], match: 'size' });
  });

  it("shows another combination's curves, flagged, when nothing else exists", () => {
    const sets = [set('a', { hydraulic_id: 'A' })];
    expect(pickCurveSet(sets, 'B')).toEqual({ set: sets[0], match: 'other' });
    expect(pickCurveSet(sets, null)?.match).toBe('other');
  });

  it('prefers the reference set of a combination, then the largest diameter', () => {
    const sets = [
      set('small', { hydraulic_id: 'A', is_reference: false, impeller_diameter_mm: 200 }),
      set('big', { hydraulic_id: 'A', is_reference: false, impeller_diameter_mm: 250 }),
    ];
    expect(pickCurveSet(sets, 'A')?.set.id).toBe('big');
    expect(pickCurveSet([...sets, set('ref', { hydraulic_id: 'A', impeller_diameter_mm: 220 })], 'A')?.set.id).toBe('ref');
  });

  it('never uses a set with a curve missing, or a size test that is not the reference', () => {
    expect(pickCurveSet([set('half', { hydraulic_id: 'A', complete: false }), set('catalog')], 'A')?.set.id).toBe('catalog');
    expect(pickCurveSet([set('test', { is_reference: false })], null)).toBeNull();
    expect(pickCurveSet([], 'A')).toBeNull();
  });
});

describe('curveAssignmentProblem', () => {
  const curves = { size_model_id: 'm1', speed_rpm: 1750, impeller_diameter_mm: 250 };
  const combo = { model_id: 'm1', code: 'B', max_trim_mm: 250 };
  it('allows a combination of the same model that takes the diameter', () => {
    expect(curveAssignmentProblem(curves, combo, false)).toBeNull();
    expect(curveAssignmentProblem(curves, { ...combo, max_trim_mm: null }, false)).toBeNull();
  });
  it('refuses another model, too large an impeller, and a second set at the same point', () => {
    expect(curveAssignmentProblem(curves, { ...combo, model_id: 'm2' }, false)).toMatch(/another model/);
    expect(curveAssignmentProblem(curves, { ...combo, max_trim_mm: 240 }, false)).toMatch(/larger than the 240 mm/);
    expect(curveAssignmentProblem(curves, combo, true)).toMatch(/already has curves/);
    expect(curveAssignmentProblem(curves, null, false)).toBe('Combination not found');
  });
});

describe('curveSourceNote', () => {
  it('says plainly where the curves come from', () => {
    expect(curveSourceNote('pairing', 'B', null)).toBe('Curves of combination B');
    expect(curveSourceNote('size', null, null)).toBe("The size's catalog curves");
    expect(curveSourceNote('size', null, 'B')).toMatch(/Combination B has no curves of its own/);
    expect(curveSourceNote('other', 'A', 'B')).toMatch(/curves of combination A are shown/);
  });
});
