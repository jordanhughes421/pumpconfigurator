import { describe, expect, it } from 'vitest';
import { HI_TYPE_CODES } from '@magnum-opus/shared';
import { TOUCHING_PARTS, checkGalvanicRisk, evaluateGalvanic } from './galvanic.js';
import { sampleComponentDefinitions } from '../../prisma/seed/fixtures/componentDefinitions.js';
import { v41ComponentDefinitions } from '../../prisma/seed/fixtures/componentDefinitionsV41.js';

const definitions = [...sampleComponentDefinitions, ...v41ComponentDefinitions];
const part = (componentKey: string, isRequired = true) => ({ componentKey, isRequired });
const mat = (material_group: string) => ({ common_name: material_group, material_group });

describe('touching parts', () => {
  it.each([...HI_TYPE_CODES])('%s has pairs, and every one names two wetted parts of the type', type => {
    const wetted = new Set(definitions.filter(d => d.hiTypeCode === type && d.isWetted).map(d => d.componentKey));
    const pairs = TOUCHING_PARTS[type];
    expect(pairs.length).toBeGreaterThan(0);
    expect(pairs.flat().filter(key => !wetted.has(key))).toEqual([]);
    expect(new Set(pairs.map(p => [...p].sort().join('|'))).size).toBe(pairs.length);
  });
});

describe('checkGalvanicRisk', () => {
  it('flags groups more than one rank apart, aluminum against iron included', () => {
    expect(checkGalvanicRisk('cast_iron', 'ss_austenitic')).toMatch(/Galvanic risk/);
    expect(checkGalvanicRisk('aluminum', 'cast_iron')).toMatch(/Galvanic risk/);
    expect(checkGalvanicRisk('cast_iron', 'bronze_tin')).toBeNull();
    expect(checkGalvanicRisk('ss_duplex', 'ss_austenitic')).toBeNull();
    expect(checkGalvanicRisk('cast_iron', 'gasket')).toBeNull();
  });
});

describe('evaluateGalvanic', () => {
  const vs3 = [part('propeller'), part('propeller_hub')];
  it('checks a type that has no part called casing or impeller', () => {
    const msgs = evaluateGalvanic('VS3', vs3, new Map([['propeller', mat('ss_austenitic')], ['propeller_hub', mat('carbon_steel')]]));
    expect(msgs).toEqual([expect.objectContaining({ tier: 'warning', code: 'GALVANIC_RISK', component_key: 'propeller' })]);
  });
  it('says nothing when every pair was compared and is fine', () => {
    expect(evaluateGalvanic('VS3', vs3, new Map([['propeller', mat('bronze_aluminum')], ['propeller_hub', mat('bronze_aluminum')]]))).toEqual([]);
  });
  it('follows the base type of a custom type', () => {
    const msgs = evaluateGalvanic('VS3-MAG', vs3, new Map([['propeller', mat('ss_austenitic')], ['propeller_hub', mat('carbon_steel')]]));
    expect(msgs.map(m => m.code)).toEqual(['GALVANIC_RISK']);
  });
  it('reports pairs it could not check: no material, or a group without data', () => {
    const [noMaterial] = evaluateGalvanic('VS3', vs3, new Map([['propeller', mat('bronze_tin')]]));
    expect(noMaterial).toMatchObject({ tier: 'advisory', code: 'GALVANIC_NOT_CHECKED', message: expect.stringContaining('no material for propeller hub') });
    const [unknown] = evaluateGalvanic('VS3', vs3, new Map([['propeller', mat('bronze_tin')], ['propeller_hub', mat('zinc')]]));
    expect(unknown).toMatchObject({ code: 'GALVANIC_NOT_CHECKED', message: expect.stringContaining('no galvanic data for the material of propeller hub') });
  });
  it('leaves out an optional part that is not fitted, and says so when nothing is left to check', () => {
    const pump = [part('casing'), part('casing_wear_ring', false)];
    expect(evaluateGalvanic('VS4', pump, new Map([['casing', mat('cast_iron')]]))).toEqual([
      expect.objectContaining({ code: 'GALVANIC_NOT_CHECKED', message: expect.stringContaining('no touching parts') }),
    ]);
  });
});
