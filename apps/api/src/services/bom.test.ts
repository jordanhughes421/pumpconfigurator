// Unit tests for the BOM rules (no database needed).
import { describe, expect, it } from 'vitest';
import { buildBom, hydraulicPartKeys, partAppliesToLubrication, type BomPartInput } from './bom.js';

const part = (over: Partial<BomPartInput> & { component_key: string }): BomPartInput => ({
  display_name: over.component_key,
  display_order: 1,
  item_code: null,
  usage: 'standard',
  quantity: 1,
  is_per_stage: false,
  spare_class: null,
  lubrication_types: null,
  lubrication_added: false,
  numbered: {},
  ...over,
});
const ss = { material_id: 'ss', material_code: 'SS_CF8M', common_name: '316 Stainless' };

describe('partAppliesToLubrication', () => {
  it('hides lubrication-added parts until a lubrication is chosen', () => {
    expect(partAppliesToLubrication({ lubrication_types: ['oil_mist'], lubrication_added: true }, null)).toBe(false);
    expect(partAppliesToLubrication({ lubrication_types: null, lubrication_added: false }, null)).toBe(true);
  });
  it('keeps universal parts and those of the chosen lubrication', () => {
    expect(partAppliesToLubrication({ lubrication_types: null, lubrication_added: false }, 'grease')).toBe(true);
    expect(partAppliesToLubrication({ lubrication_types: ['oil_mist'], lubrication_added: true }, 'oil_mist')).toBe(true);
    expect(partAppliesToLubrication({ lubrication_types: ['oil_mist'], lubrication_added: true }, 'grease')).toBe(false);
  });
});

describe('hydraulicPartKeys', () => {
  it('finds the impeller and casing of an overhung pump', () => {
    expect(hydraulicPartKeys(['casing', 'impeller', 'shaft'], 'volute')).toEqual({ impeller: 'impeller', volute: 'casing' });
  });
  it('maps a diffuser to the diffuser part and bowls on a turbine', () => {
    expect(hydraulicPartKeys(['impellers', 'diffusers', 'stage_casings'], 'diffuser')).toEqual({ impeller: 'impellers', volute: 'diffusers' });
    expect(hydraulicPartKeys(['impellers', 'bowls'], 'casing')).toEqual({ impeller: 'impellers', volute: 'bowls' });
  });
  it('returns null when the list has no such part', () => {
    expect(hydraulicPartKeys(['shaft'], 'volute')).toEqual({ impeller: null, volute: null });
  });
});

describe('buildBom', () => {
  it('lists used parts in order, with material and the numbered part of that material', () => {
    const { lines, open_items } = buildBom({
      num_stages: 1, lubrication_type: null, hydraulic: null,
      parts: [
        part({ component_key: 'shaft', display_order: 2, numbered: { ss: { part_number: 'SH-1', pattern_number: null, revision: 'B' } } }),
        part({ component_key: 'casing', display_order: 1 }),
        part({ component_key: 'inducer', display_order: 3, usage: 'not_used' }),
      ],
      selections: { shaft: ss },
    });
    expect(lines.map(l => [l.line, l.component_key])).toEqual([[1, 'casing'], [2, 'shaft']]);
    expect(lines[1]).toMatchObject({ material_code: 'SS_CF8M', part_number: 'SH-1', revision: 'B', number_source: 'model_part' });
    expect(open_items).toEqual(['1 part has no material chosen yet']);
  });

  it('multiplies per-stage parts by the stage count', () => {
    const { lines } = buildBom({
      num_stages: 4, lubrication_type: null, hydraulic: null, selections: {},
      parts: [part({ component_key: 'impellers', is_per_stage: true, quantity: 1 }), part({ component_key: 'wear_ring', is_per_stage: true, quantity: 2 }), part({ component_key: 'shaft' })],
    });
    expect(lines.map(l => l.quantity)).toEqual([4, 8, 1]);
  });

  it('uses the chosen impeller and volute numbers ahead of the model part numbers', () => {
    const { lines } = buildBom({
      num_stages: 1, lubrication_type: null,
      hydraulic: { code: 'A', impeller: { part_number: 'IMP-1001', pattern_number: 'D-5727' }, volute: { part_number: null, pattern_number: 'C02-166782', kind: 'casing' } },
      parts: [
        part({ component_key: 'casing', numbered: { ss: { part_number: 'GEN-CSG', pattern_number: null, revision: 'A' } } }),
        part({ component_key: 'impeller', numbered: { ss: { part_number: 'GEN-IMP', pattern_number: 'OLD', revision: 'A' } } }),
      ],
      selections: { casing: ss, impeller: ss },
    });
    expect(lines[0]).toMatchObject({ part_number: 'GEN-CSG', pattern_number: 'C02-166782', number_source: 'hydraulic' });
    expect(lines[1]).toMatchObject({ part_number: 'IMP-1001', pattern_number: 'D-5727', number_source: 'hydraulic' });
  });

  it('reports parts whose chosen material has no part number', () => {
    const { open_items } = buildBom({
      num_stages: 1, lubrication_type: null, hydraulic: null,
      parts: [part({ component_key: 'casing' }), part({ component_key: 'shaft' }), part({ component_key: 'guard', usage: 'optional' })],
      selections: { casing: ss, shaft: ss },
    });
    expect(open_items).toEqual(['2 parts have no part number for the chosen material']);
  });
});
