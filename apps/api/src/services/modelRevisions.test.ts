import { describe, expect, it } from 'vitest';
import { compareModelSnapshots, parseRevisionNote, parseSections, SECTIONS, type ModelSnapshot } from './modelRevisions.js';

const base = (): ModelSnapshot => ({
  v: 1,
  model: { model_code: 'OH1-4x3-10', max_impeller_mm: 254, rated_speed_rpm: 1780 },
  sizes: [{ id: 's1', size_designation: '4x3-10', rated_flow_m3h: 85, speed_rpm: 1780 }],
  parts: [{
    id: 'p1', component_key: 'impeller', name: 'Impeller', usage: 'standard', quantity: 1, spare_class: null, materials_customized: true,
    materials: [
      { material_id: 'm1', material_code: 'CI', is_default: true, is_standard: true },
      { material_id: 'm2', material_code: 'SS', is_default: false, is_standard: true },
    ],
    numbers: [{ part_id: 'n1', material_id: 'm1', material_code: 'CI', generated_number: 'OH1-0020-CI', external_number: null, pattern_number: 'D-5727', revision: 'A', shared_part_id: null }],
  }],
  constructions: [{ id: 'c1', code: 'BF', name: 'Bronze fitted', description: null, is_default: true, materials: [{ model_part_id: 'p1', component_key: 'impeller', material_id: 'm1', material_code: 'CI' }] }],
  hydraulics: [{ id: 'h1', code: 'A', name: null, impeller_id: 'i1', impeller: 'D-5727', volute_id: 'v1', volute: 'C02-1', min_trim_mm: 200, max_trim_mm: 254, status: 'released', is_default: true }],
  misc: [{ id: 'x1', part_number: null, description: 'Casing bolts', material: null, quantity: 8, unit: 'ea', unit_price: null, notes: null, sort_order: 0 }],
  curves: [{
    id: 'cs1', size_id: 's1', size: '4x3-10', speed_rpm: 1780, impeller_diameter_mm: 254, source: 'catalog', is_reference: true, hydraulic_id: null, hydraulic_code: null,
    curves: [{ curve_type: 'H', representation: 'points', data: { data_points: [[0, 40], [100, 30]] } }],
  }],
});
const edit = (f: (s: ModelSnapshot) => void) => { const s = base(); f(s); return s; };

describe('compareModelSnapshots', () => {
  it('finds nothing between identical states', () => {
    expect(compareModelSnapshots(base(), base())).toEqual([]);
  });
  it('ignores the order of keys in stored curve data', () => {
    const a = edit(s => { s.curves[0].curves[0].data = { degree: 2, coefficients: [1, 2, 3] }; });
    const b = edit(s => { s.curves[0].curves[0].data = { coefficients: [1, 2, 3], degree: 2 }; });
    expect(compareModelSnapshots(a, b)).toEqual([]);
  });
  it('reports model and size fields with their quantity', () => {
    const changes = compareModelSnapshots(base(), edit(s => { s.model.max_impeller_mm = 260; s.sizes[0].rated_flow_m3h = 90; }));
    expect(changes).toEqual([
      { section: 'model', where: 'Model', what: 'Largest impeller', before: 254, after: 260, quantity: 'length' },
      { section: 'model', where: 'Size 4x3-10', what: 'Rated flow', before: 85, after: 90, quantity: 'flow' },
    ]);
  });
  it('reports parts, allowed materials and part numbers', () => {
    const changes = compareModelSnapshots(base(), edit(s => {
      s.parts[0].quantity = 2;
      s.parts[0].materials.pop();
      s.parts[0].numbers[0].external_number = 'IMP-1001';
      s.parts[0].numbers[0].revision = 'B';
    }));
    expect(changes.map(c => `${c.section}|${c.where}|${c.what}|${c.before}|${c.after}`)).toEqual([
      'parts|Impeller|Quantity per pump|1|2',
      'parts|Impeller|Allowed materials|CI, SS|CI',
      'numbers|Impeller, CI|Part number|OH1-0020-CI|IMP-1001',
      'numbers|Impeller, CI|Part revision|A|B',
    ]);
  });
  it('reports constructions, combinations, miscellaneous items and curves', () => {
    const changes = compareModelSnapshots(base(), edit(s => {
      s.constructions[0].materials[0] = { ...s.constructions[0].materials[0], material_id: 'm2', material_code: 'SS' };
      s.hydraulics[0].min_trim_mm = 210;
      s.hydraulics.push({ ...s.hydraulics[0], id: 'h2', code: 'B', is_default: false });
      s.misc = [];
      s.curves[0].curves[0] = { curve_type: 'H', representation: 'points', data: { data_points: [[0, 41], [50, 37], [100, 30]] } };
    }));
    expect(changes.map(c => `${c.section}|${c.where}|${c.what}|${c.before}|${c.after}`)).toEqual([
      'constructions|Construction BF|Material of impeller|CI|SS',
      'hydraulics|Combination A|Smallest diameter|200|210',
      'hydraulics|Combination B|Combination added|null|D-5727 in C02-1',
      'misc|Casing bolts|Item removed|8 ea|null',
      'curves|Curves 4x3-10, 1780 rpm, 254 mm|Head curve changed|points, 2 points|points, 3 points',
    ]);
  });
});

describe('parseRevisionNote and parseSections', () => {
  it('needs a name and a reason', () => {
    expect(parseRevisionNote(' Jo ', ' New casting ')).toEqual({ author: 'Jo', reason: 'New casting' });
    expect(() => parseRevisionNote('', 'x')).toThrow();
    expect(() => parseRevisionNote('Jo', ' ')).toThrow();
  });
  it('defaults to every section and rejects unknown ones', () => {
    expect(parseSections(undefined)).toEqual([...SECTIONS]);
    expect(parseSections(['parts', 'parts'])).toEqual(['parts']);
    expect(() => parseSections(['prices'])).toThrow();
  });
});
