import { describe, expect, it } from 'vitest';
import { conflictMessage, reconcile, sameValue } from './editConflicts.js';

describe('saves over a record someone else changed', () => {
  it('reads the same value in its different spellings', () => {
    expect(sameValue(7850, '7850.00')).toBe(true);
    expect(sameValue(null, '')).toBe(true);
    expect(sameValue(undefined, null)).toBe(true);
    expect(sameValue(['NSF61', 'BABA'], ['BABA', 'NSF61'])).toBe(true);
    expect(sameValue({ a: 1, b: { c: '2' } }, { b: { c: 2 }, a: 1 })).toBe(true);
    expect(sameValue(0, null)).toBe(false);
    expect(sameValue(false, null)).toBe(false);
    expect(sameValue('CF8M', 'CF8')).toBe(false);
  });

  it('refuses a field that someone else changed', () => {
    const r = reconcile({ speed_rpm: 1700 }, { speed_rpm: 1750 }, { speedRpm: 1180 });
    expect(r.conflicts).toEqual(['speed_rpm']);
  });

  it('saves when nothing changed, or when both people made the same change', () => {
    expect(reconcile({ speed_rpm: 1700 }, { speed_rpm: 1750 }, { speedRpm: 1750 })).toEqual({ body: { speed_rpm: 1700 }, conflicts: [] });
    expect(reconcile({ speed_rpm: 1700 }, { speed_rpm: 1750 }, { speedRpm: 1700 }).conflicts).toEqual([]);
  });

  it('keeps the other person’s value of a field a form sent along unchanged', () => {
    const r = reconcile(
      { notes: 'mine', density_kg_m3: 7850, unit: null }, { notes: '', density_kg_m3: '7850', unit: null },
      { notes: null, densityKgM3: '7700.5', unit: 'kg' },
    );
    expect(r).toEqual({ body: { notes: 'mine', density_kg_m3: 7700.5, unit: 'kg' }, conflicts: [] });
  });

  it('does not check a field that says nothing about its base, or that the record does not have', () => {
    expect(reconcile({ a: 1, b: 2 }, { b: 5 }, { a: 9 })).toEqual({ body: { a: 1, b: 2 }, conflicts: [] });
  });

  it('checks materials part by part', () => {
    const now = { materialSelections: [{ componentKey: 'shaft', materialId: 's2' }, { componentKey: 'casing', materialId: 'c1' }, { componentKey: 'impeller', materialId: 'i2' }] };
    const base = { material_selections: [{ componentKey: 'shaft', materialId: 's1' }, { componentKey: 'casing', materialId: 'c1' }, { componentKey: 'impeller', materialId: 'i1' }] };
    // The casing is mine to change; the impeller went along unchanged and keeps the newer choice
    const ok = reconcile({ material_selections: [{ component_key: 'casing', material_id: 'c9' }, { component_key: 'impeller', material_id: 'i1' }] }, base, now);
    expect(ok).toEqual({ body: { material_selections: [{ component_key: 'casing', material_id: 'c9' }] }, conflicts: [] });
    expect(reconcile({ material_selections: [{ component_key: 'shaft', material_id: 's9' }] }, base, now).conflicts).toEqual(['shaft']);
  });

  it('says in plain words what changed', () => {
    expect(conflictMessage(['speed_rpm'])).toMatch(/^someone else changed the speed while you had this open\./);
    expect(conflictMessage(['discount_pct', 'notes'])).toContain('the discount and the notes');
    expect(conflictMessage(['a', 'b', 'c', 'd'])).toContain('the a, the b and 2 more fields');
  });
});
