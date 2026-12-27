import { describe, expect, it } from 'vitest';
import { parseComponentCost, parseTriState, parseWettedArea, partLineCost } from './certificationData.js';
import { sampleMaterials } from '../../prisma/seed/fixtures/materials.js';
import { expandedMaterials } from '../../prisma/seed/fixtures/materialsExpanded.js';
import { COMPONENT_MATERIAL_MAP } from '../../prisma/seed/fixtures/componentMaterialOptions.js';
import { COMPONENT_MATERIAL_MAP_LEGACY_ADDED, COMPONENT_MATERIAL_MAP_V41 } from '../../prisma/seed/fixtures/componentMaterialOptionsV41.js';

describe('certification data input', () => {
  it('takes a positive area, null to clear, and nothing else', () => {
    expect(parseWettedArea(1850.456)).toBe(1850.46);
    expect(parseWettedArea(null)).toBeNull();
    for (const bad of [0, -5, NaN, '12', undefined]) expect(() => parseWettedArea(bad)).toThrow(/wetted area/);
  });
  it('takes a cost of zero but not a negative one', () => {
    expect(parseComponentCost(0)).toBe(0);
    expect(() => parseComponentCost(-1)).toThrow(/cost/);
  });
  it('keeps "not known" apart from no', () => {
    expect(parseTriState(null, 'x')).toBeNull();
    expect(parseTriState(false, 'x')).toBe(false);
    expect(() => parseTriState('yes', 'x')).toThrow();
  });
  it('costs a part line by quantity and, for per-stage parts, stages', () => {
    const p = { usage: 'standard', quantity: 2, component_cost: 100, is_domestic: true };
    expect(partLineCost(p, false, 5)).toBe(200);
    expect(partLineCost(p, true, 5)).toBe(1000);
    expect(partLineCost({ ...p, component_cost: null }, true, 5)).toBeNull();
  });
});

describe('sample part materials', () => {
  const nameOf = new Map([...sampleMaterials, ...expandedMaterials].map(m => [m.materialCode, m.commonName]));
  const types = [COMPONENT_MATERIAL_MAP, COMPONENT_MATERIAL_MAP_LEGACY_ADDED, COMPONENT_MATERIAL_MAP_V41];
  it('never offers a bearing, gasket, coupling, guard, shaft, key or nut in a casting grade', () => {
    const wrought = /^(bearings?_(radial|thrust)|.*_bearings?(_|$)|.*gasket|.*coupling|shaft|shaft_sleeves?|impeller_(key|nut)|mechanical_seal)/;
    const wrong = types.flatMap(map => Object.entries(map).flatMap(([type, parts]) => Object.entries(parts)
      .filter(([key]) => wrought.test(key))
      .flatMap(([key, { materials }]) => materials.filter(m => /\(Cast\)|cast iron/i.test(nameOf.get(m.code) ?? '')).map(m => `${type} ${key} ${m.code}`))));
    expect(wrong).toEqual([]);
  });
});
