import { describe, expect, it } from 'vitest';
import type { ReadinessMessage } from '@magnum-opus/shared';
import { compareChecks, comparePumpSnapshots, parseVersionNote, type PumpSnapshot } from './configurationVersions.js';

const msg = (code: string, message: string, over: Partial<ReadinessMessage> = {}): ReadinessMessage => ({ tier: 'warning', code, area: 'hydraulic', message, ...over });
const part = (component_key: string, material: string, over: Partial<PumpSnapshot['materials'][number]> = {}) =>
  ({ component_key, name: component_key.replace(/_/g, ' '), material, part_number: null, coating: null, is_domestic: null, ...over });

const pump = (over: Partial<PumpSnapshot> = {}): PumpSnapshot => ({
  v: 1,
  duty: { flow_m3h: 100, head_m: 50, npsha_m: null, temp_c: 20 },
  selection: { model: 'M-100', size: '4x3-10', trim_mm: 250, speed_rpm: 1780, stages: 1 },
  equipment: { seal_type: 'single_mechanical', motor: null, drain: false },
  materials: [part('casing', 'CI'), part('impeller', 'BRZ')],
  certifications: ['NSF61'],
  project: { cmtr_level: null, api610_class: null },
  details: { tag: 'P-101', service: null },
  system: null, properties: [], misc: [], requests: [],
  checks: { status: 'valid', summary: { hard_blocks: 0, cert_blocks: 0, warnings: 0, advisories: 0 }, messages: [] },
  ...over,
});
const changed = (a: PumpSnapshot, b: PumpSnapshot) =>
  comparePumpSnapshots(a, b).rows.filter(r => r.changed).map(r => [r.section, r.where, r.what, r.before, r.after]);

describe('comparePumpSnapshots', () => {
  it('finds nothing between a version and itself read back from the database, and still lists the fields', () => {
    const c = comparePumpSnapshots(pump(), JSON.parse(JSON.stringify(pump())));
    expect(c.changes).toBe(0);
    expect(c.rows.some(r => r.what === 'Flow' && !r.changed && r.after === 100)).toBe(true);
    // Empty on both sides: nothing to say
    expect(c.rows.some(r => r.what === 'NPSH available' || r.what === 'Motor')).toBe(false);
  });
  it('names a changed duty point with its quantity', () => {
    const c = comparePumpSnapshots(pump(), pump({ duty: { flow_m3h: 120, head_m: 50, npsha_m: 6, temp_c: 20 } }));
    expect(c.rows.filter(r => r.changed)).toEqual([
      { section: 'duty', where: null, what: 'Flow', before: 100, after: 120, changed: true, quantity: 'flow' },
      { section: 'duty', where: null, what: 'NPSH available', before: null, after: 6, changed: true, quantity: 'head' },
    ]);
  });
  it('compares materials per component, whatever their order', () => {
    const after = pump({ materials: [part('impeller', '316SS', { coating: 'Epoxy' }), part('casing', 'CI'), part('sleeve', '410SS')] });
    expect(changed(pump(), after)).toEqual([
      ['materials', 'impeller', 'Material', 'BRZ', '316SS'],
      ['materials', 'impeller', 'Coating', null, 'Epoxy'],
      ['materials', 'sleeve', 'Material', null, '410SS'],
    ]);
    expect(changed(after, pump({ materials: [part('impeller', '316SS', { coating: 'Epoxy' }), part('casing', 'CI')] })))
      .toEqual([['materials', 'sleeve', 'Material', '410SS', null]]);
  });
  it('lists certifications added and removed', () => {
    expect(changed(pump({ certifications: ['FM', 'NSF61'] }), pump({ certifications: ['BABA', 'NSF61'] }))).toEqual([
      ['certifications', null, 'BABA', 'Not required', 'Required'],
      ['certifications', null, 'FM', 'Required', 'Not required'],
    ]);
  });
  it('says nothing about a field an older version did not record', () => {
    const { head_m: _head, ...older } = pump().duty;
    expect(comparePumpSnapshots(pump({ duty: older }), pump()).changes).toBe(0);
  });
  it('compares the system, properties, extra items and special requests', () => {
    const after = pump({
      system: { static_head_m: 20, pumps: 2 },
      properties: [{ key: 'casing|1', component: 'Casing', name: 'Wall', unit: 'mm', value: 9 }],
      misc: [{ id: 'a', description: 'Gasket', quantity: 2, unit: 'ea', part_number: null, material: 'Buna-N' }],
      requests: [{ id: 'r', title: 'Special paint', status: 'pending' }],
    });
    expect(changed(pump(), after)).toEqual([
      ['other', 'System', 'Static head', null, 20],
      ['other', 'System', 'Pumps in the set', null, 2],
      ['other', 'Casing', 'Wall', null, 9],
      ['other', 'Extra item', 'Gasket', null, '2 ea, Buna-N'],
      ['other', 'Special request', 'Special paint', null, 'pending'],
    ]);
  });
  it('counts the checks that changed', () => {
    const after = pump({ checks: { ...pump().checks, messages: [msg('HEAD_SHORT', 'Short')] } });
    expect(comparePumpSnapshots(pump(), after).changes).toBe(1);
  });
});

describe('compareChecks', () => {
  const kinds = (a: ReadinessMessage[], b: ReadinessMessage[]) => compareChecks(a, b).map(r => [r.change, r.before?.message ?? null, r.after?.message ?? null]);
  it('tells new, changed, resolved and unchanged checks apart, in that order', () => {
    expect(kinds(
      [msg('A', 'same'), msg('NPSH', 'margin 1.2'), msg('GONE', 'gone')],
      [msg('A', 'same'), msg('NPSH', 'margin 1.0', { tier: 'hard_block' }), msg('NEW', 'new')],
    )).toEqual([['new', null, 'new'], ['changed', 'margin 1.2', 'margin 1.0'], ['resolved', 'gone', null], ['same', 'same', 'same']]);
  });
  it('sees a check that only became more severe', () => {
    expect(kinds([msg('A', 'x')], [msg('A', 'x', { tier: 'hard_block' })])).toEqual([['changed', 'x', 'x']]);
  });
  it('keeps the checks of two components apart', () => {
    expect(kinds([msg('M', 'casing', { component_key: 'casing' })], [msg('M', 'shaft', { component_key: 'shaft' })]))
      .toEqual([['new', null, 'shaft'], ['resolved', 'casing', null]]);
  });
  it('does not guess which of several alike became which', () => {
    expect(kinds([msg('G', 'a and b'), msg('G', 'c and d')], [msg('G', 'e and f')]))
      .toEqual([['new', null, 'e and f'], ['resolved', 'a and b', null], ['resolved', 'c and d', null]]);
  });
});

describe('parseVersionNote', () => {
  it('trims a note, allows none, and refuses what is not a short text', () => {
    expect([parseVersionNote(' Sent to site '), parseVersionNote('  '), parseVersionNote(undefined)]).toEqual(['Sent to site', null, null]);
    expect(() => parseVersionNote('x'.repeat(301))).toThrow();
    expect(() => parseVersionNote(5)).toThrow();
  });
});
