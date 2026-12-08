// Unit tests for the model parts rules (no database needed).
import { describe, expect, it } from 'vitest';
import {
  isPartUsage,
  isSpareClass,
  parseMaterialList,
  planPartsList,
  resolveAllowedMaterials,
  type AllowedMaterial,
} from './modelParts.js';

describe('planPartsList', () => {
  const partTypes = [
    { id: 'casing', isRequired: true },
    { id: 'impeller', isRequired: true },
    { id: 'oil_flinger', isRequired: false },
  ];

  it('creates one part per part type on a model with no parts', () => {
    expect(planPartsList(partTypes, [])).toEqual([
      { componentDefId: 'casing', usage: 'standard', quantity: 1 },
      { componentDefId: 'impeller', usage: 'standard', quantity: 1 },
      { componentDefId: 'oil_flinger', usage: 'optional', quantity: 1 },
    ]);
  });

  it('adds only the part types the model does not have yet', () => {
    expect(planPartsList(partTypes, ['casing', 'oil_flinger'])).toEqual([
      { componentDefId: 'impeller', usage: 'standard', quantity: 1 },
    ]);
  });

  it('adds nothing when the model already covers the HI type', () => {
    expect(planPartsList(partTypes, ['casing', 'impeller', 'oil_flinger'])).toEqual([]);
  });
});

describe('resolveAllowedMaterials', () => {
  const typeList: AllowedMaterial[] = [
    { materialId: 'ci', isDefault: true, isStandard: true },
    { materialId: '316', isDefault: false, isStandard: true },
  ];
  const own: AllowedMaterial[] = [{ materialId: 'duplex', isDefault: true, isStandard: false }];

  it('inherits the HI type list when the model has no part', () => {
    expect(resolveAllowedMaterials(typeList, null)).toEqual({ source: 'hi_type', materials: typeList });
  });

  it('inherits the HI type list until the part is customized', () => {
    const r = resolveAllowedMaterials(typeList, { materialsCustomized: false, materials: own });
    expect(r).toEqual({ source: 'hi_type', materials: typeList });
  });

  it('uses the model list once customized, even when it is empty', () => {
    expect(resolveAllowedMaterials(typeList, { materialsCustomized: true, materials: own }))
      .toEqual({ source: 'model', materials: own });
    expect(resolveAllowedMaterials(typeList, { materialsCustomized: true, materials: [] }))
      .toEqual({ source: 'model', materials: [] });
  });
});

describe('parseMaterialList', () => {
  it('normalises flags: not default, standard unless stated', () => {
    expect(parseMaterialList([{ material_id: 'a' }, { material_id: 'b', is_default: true, is_standard: false }]))
      .toEqual({
        materials: [
          { materialId: 'a', isDefault: false, isStandard: true },
          { materialId: 'b', isDefault: true, isStandard: false },
        ],
      });
  });

  it('accepts an empty list', () => {
    expect(parseMaterialList([])).toEqual({ materials: [] });
  });

  it('rejects input that is not a list', () => {
    expect(parseMaterialList({ material_id: 'a' })).toHaveProperty('error');
    expect(parseMaterialList(undefined)).toHaveProperty('error');
  });

  it('rejects an entry with no material id', () => {
    expect(parseMaterialList([{ is_default: true }])).toHaveProperty('error');
    expect(parseMaterialList([null])).toHaveProperty('error');
  });

  it('rejects a material listed twice', () => {
    expect(parseMaterialList([{ material_id: 'a' }, { material_id: 'a' }])).toHaveProperty('error');
  });

  it('rejects more than one default', () => {
    expect(parseMaterialList([
      { material_id: 'a', is_default: true },
      { material_id: 'b', is_default: true },
    ])).toHaveProperty('error');
  });
});

describe('usage and spare class values', () => {
  it('accepts the known values only', () => {
    expect(isPartUsage('standard')).toBe(true);
    expect(isPartUsage('not_used')).toBe(true);
    expect(isPartUsage('sometimes')).toBe(false);
    expect(isSpareClass('capital')).toBe(true);
    expect(isSpareClass(null)).toBe(false);
  });
});
