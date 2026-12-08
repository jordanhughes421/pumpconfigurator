// Unit tests for the construction preset rules (no database needed).
import { describe, expect, it } from 'vitest';
import { checkPresetMaterials, choosePresetDefault, presetState } from './constructions.js';

const parts = [
  { id: 'p1', display_name: 'Casing', usage: 'standard', allowed: ['ci', 'ss'] },
  { id: 'p2', display_name: 'Impeller', usage: 'optional', allowed: ['brz', 'ss'] },
  { id: 'p3', display_name: 'Inducer', usage: 'not_used', allowed: ['ss'] },
];

describe('checkPresetMaterials', () => {
  it('accepts allowed materials and an empty preset', () => {
    expect(checkPresetMaterials([], parts)).toEqual({ entries: [] });
    expect(checkPresetMaterials(
      [{ model_part_id: 'p1', material_id: 'ci' }, { model_part_id: 'p2', material_id: 'brz' }], parts,
    )).toEqual({ entries: [{ model_part_id: 'p1', material_id: 'ci' }, { model_part_id: 'p2', material_id: 'brz' }] });
  });
  it('rejects a material that is not allowed for the part', () => {
    expect(checkPresetMaterials([{ model_part_id: 'p1', material_id: 'brz' }], parts)).toMatchObject({ error: expect.stringMatching(/not allowed for Casing/) });
  });
  it('rejects unknown, repeated and unused parts and malformed input', () => {
    expect(checkPresetMaterials([{ model_part_id: 'zz', material_id: 'ci' }], parts)).toHaveProperty('error');
    expect(checkPresetMaterials([{ model_part_id: 'p1', material_id: 'ci' }, { model_part_id: 'p1', material_id: 'ss' }], parts)).toMatchObject({ error: expect.stringMatching(/twice/) });
    expect(checkPresetMaterials([{ model_part_id: 'p3', material_id: 'ss' }], parts)).toMatchObject({ error: expect.stringMatching(/not used/) });
    expect(checkPresetMaterials('nope', parts)).toHaveProperty('error');
    expect(checkPresetMaterials([{ model_part_id: 'p1' }], parts)).toHaveProperty('error');
  });
});

describe('presetState', () => {
  const preset = [{ component_key: 'casing', material_id: 'ci' }, { component_key: 'impeller', material_id: 'brz' }];
  it('is as applied when every covered part matches', () => {
    expect(presetState(preset, [
      { component_key: 'casing', material_id: 'ci' }, { component_key: 'impeller', material_id: 'brz' }, { component_key: 'shaft', material_id: 'x' },
    ])).toEqual({ state: 'as_applied', changed: [] });
  });
  it('is modified when a covered part has another material', () => {
    expect(presetState(preset, [{ component_key: 'casing', material_id: 'ci' }, { component_key: 'impeller', material_id: 'ss' }]))
      .toEqual({ state: 'modified', changed: ['impeller'] });
  });
  it('ignores covered parts the pump has no selection for', () => {
    expect(presetState(preset, [{ component_key: 'casing', material_id: 'ci' }]).state).toBe('as_applied');
  });
});

describe('choosePresetDefault', () => {
  it('keeps the current default, else takes the first by code', () => {
    expect(choosePresetDefault([{ id: '1', code: 'B', isDefault: false }, { id: '2', code: 'C', isDefault: true }])).toBe('2');
    expect(choosePresetDefault([{ id: '1', code: 'B', isDefault: false }, { id: '2', code: 'A', isDefault: false }])).toBe('2');
    expect(choosePresetDefault([])).toBeNull();
  });
});
