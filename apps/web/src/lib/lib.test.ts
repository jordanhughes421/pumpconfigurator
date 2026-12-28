// The rules behind what the screens show: units, labels, limits and the result of the pump check.
import { describe, expect, it } from 'vitest';
import type { ConfigurationData, ValidationResult } from '../stores/configurationStore';
import { basedOn } from './basedOn';
import { constructionState } from './construction';
import { count, humanize, humanizeText } from './labels';
import { money } from './money';
import { blocksIn, checkSummary, checkText } from './pumpChecks';
import { safeHref } from './safeUrl';
import { tabSlug } from './tabParam';
import { hydraulicLabel, trimLimits } from './trimLimits';
import { quantityForUnit, unitFormat, type Quantity } from './units';
import { defaultPair, versionCells, type VersionRow } from './versionText';

const si = unitFormat('metric');
const us = unitFormat('us');

describe('units', () => {
  it('converts known values', () => {
    expect(us.fmt(100, 'flow')).toBe('440 gpm');
    expect(us.fmt(50, 'head')).toBe('164.0 ft');
    expect(us.fmt(20, 'temp')).toBe('68 °F');
    expect(us.fmt(10, 'pressure')).toBe('145 psi');
    expect(us.fmt(25.4, 'length')).toBe('1.00 in');
    expect(si.fmt(100, 'flow')).toBe('100.0 m³/h');
  });
  it('gives a typed value back as it was stored', () => {
    const all: Quantity[] = ['flow', 'head', 'power', 'length', 'temp', 'pressure', 'density', 'area', 'surface', 'energy', 'viscosity', 'velocity', 'mass'];
    for (const q of all) for (const u of [si, us]) expect(u.from(u.to(123.4, q), q), q).toBeCloseTo(123.4, 8);
  });
  it('shows a dash for a missing value and keeps the stored precision in metric', () => {
    expect(us.fmt(null, 'flow')).toBe('--');
    expect(us.val('', 'length')).toBe('--');
    expect(si.val('4.50', 'length')).toBe('4.5 mm');
    expect(us.val(180, 'length')).toBe('7.087 in');
    expect(us.plain(0, 'length')).toBe('0');
  });
  it('knows the quantity behind a typed unit', () => {
    expect(quantityForUnit('m3/h')).toBe('flow');
    expect(quantityForUnit('°C')).toBe('temp');
    expect(quantityForUnit('mm^2')).toBe('area');
    expect(quantityForUnit('BHN')).toBeNull();
  });
});

describe('labels', () => {
  it('turns keys into words', () => {
    expect(humanize('wear_ring_casing')).toBe('Wear ring casing');
    expect(humanize('bearing_radial_de')).toBe('Bearing radial DE');
    expect(humanize(null)).toBe('');
    expect(humanizeText('No material for mechanical_seal_nde.')).toBe('No material for mechanical seal NDE.');
    expect([count(1, 'pump'), count(2, 'pump'), count(2, 'entry', 'entries')]).toEqual(['1 pump', '2 pumps', '2 entries']);
    expect(tabSlug('Part numbers')).toBe('part-numbers');
  });
  it('never prints a missing price as zero', () => {
    expect(money(null, 'USD')).toBe('—');
    expect(money(0, 'USD')).toContain('0.00');
  });
  it('only links to web addresses', () => {
    expect(safeHref('javascript:alert(1)')).toBeUndefined();
    expect(safeHref(' data:text/html,x')).toBeUndefined();
    expect(safeHref('drawing 12')).toBeUndefined();
    expect(safeHref('https://example.com/a')).toBe('https://example.com/a');
  });
});

describe('impeller limits', () => {
  const pumpSize = { model: { maxImpellerMm: '330', minImpellerMm: '250' } } as ConfigurationData['pumpSize'];
  const hydraulic = { code: 'B', name: null, minTrimMm: null, maxTrimMm: '300', impeller: { patternNumber: 'D-1', partNumber: null }, volute: null } as unknown as ConfigurationData['hydraulic'];
  it('uses the combination where it sets a limit, else the model', () => {
    expect(trimLimits({ pumpSize, hydraulic: null })).toEqual({ minD: 250, maxD: 330 });
    expect(trimLimits({ pumpSize, hydraulic })).toEqual({ minD: 250, maxD: 300 });
  });
  it('never gives a minimum above the maximum', () => {
    expect(trimLimits({ pumpSize, hydraulic: { ...hydraulic!, maxTrimMm: '240' } })).toEqual({ minD: 192, maxD: 240 });
  });
  it('names a combination', () => expect(hydraulicLabel(hydraulic!)).toBe('B · impeller D-1'));
});

describe('the pump check on screen', () => {
  const msg = (tier: string, area?: 'hydraulic' | 'motor'): ValidationResult['messages'][number] => ({ tier, code: 'X', message: 'x', area });
  const summary = (hard_blocks: number, cert_blocks: number, warnings: number) => ({ hard_blocks, cert_blocks, warnings, advisories: 3 });
  it('says the same in the same words', () => {
    expect(checkSummary(summary(1, 1, 5))).toEqual({ tone: 'bad', text: '2 problems to fix' });
    expect(checkSummary(summary(0, 0, 1))).toEqual({ tone: 'warn', text: '1 warning to review' });
    expect(checkSummary(summary(0, 0, 0))).toEqual({ tone: 'good', text: 'No problems' });
  });
  it('puts a problem with the step that fixes it, and materials where none is named', () => {
    const v = { status: 'invalid', summary: summary(2, 1, 1), messages: [msg('hard_block', 'motor'), msg('cert_block'), msg('warning', 'motor'), msg('hard_block', 'hydraulic')] };
    expect(blocksIn(v, 'motor')).toHaveLength(1);
    expect(blocksIn(v, 'materials')).toHaveLength(1);
    expect(blocksIn(v)).toHaveLength(3);
    expect(blocksIn(null, 'motor')).toBeNull();
  });
  it('shows its numbers in the chosen units', () => {
    const m = { ...msg('hard_block', 'hydraulic'), template: '{available} available', values: { available: { value: 10, quantity: 'head' as const } } };
    expect(checkText(m, us)).toBe('32.8 ft available');
    expect(checkText(m, si)).toBe('10.0 m available');
  });
  it('notices a part changed after a construction was applied', () => {
    const construction = { code: 'STD', name: 'Standard', materials: [{ materialId: 'a', modelPart: { componentDef: { componentKey: 'shaft' } } }] } as unknown as ConfigurationData['construction'];
    const chosen = (materialId: string) => [{ componentKey: 'shaft', materialId }] as ConfigurationData['materialSelections'];
    expect(constructionState({ construction, materialSelections: chosen('a') })?.modified).toBe(false);
    expect(constructionState({ construction, materialSelections: chosen('b') })?.modified).toBe(true);
    expect(constructionState({ construction: null, materialSelections: [] })).toBeNull();
  });
});

describe('what a save is based on', () => {
  it('takes the loaded value of each changed field, whichever way it is spelled', () => {
    expect(basedOn({ speed_rpm: 1, notes: 'x', unknown: 1 }, { speedRpm: 1750, notes: null, tagNumber: 'P-1' })).toEqual({ speed_rpm: 1750, notes: null });
    expect(basedOn({ customer_name: 'x' }, { customer_name: 'y' })).toEqual({ customer_name: 'y' });
    expect(basedOn({ a: 1 }, null)).toEqual({});
  });
  it('reduces materials to part and material', () => {
    const loaded = { materialSelections: [{ id: '1', componentKey: 'shaft', materialId: 'm', material: { commonName: 'Steel' } }] };
    expect(basedOn({ material_selections: [] }, loaded)).toEqual({ material_selections: [{ componentKey: 'shaft', materialId: 'm' }] });
  });
});

describe('versions of a pump', () => {
  const row = (over: Partial<VersionRow>): VersionRow => ({ section: 'duty', where: null, what: 'Flow', before: null, after: null, changed: true, ...over });
  it('shows both sides in the units on screen', () => {
    expect(versionCells(row({ before: 100, after: 120, quantity: 'flow' }), si)).toEqual(['100 m³/h', '120 m³/h']);
    expect(versionCells(row({ before: 100, after: 120, quantity: 'flow' }), us)).toEqual(['440.3 gpm', '528.3 gpm']);
    expect(versionCells(row({ before: null, after: 'cartridge_single', coded: true }), si)).toEqual(['Not set', 'Cartridge Single']);
    expect(versionCells(row({ before: 9, after: 10, unit: 'BHN' }), us)).toEqual(['9 BHN', '10 BHN']);
  });
  it('never shows a small change as two equal numbers', () => {
    const [a, b] = versionCells(row({ before: 250, after: 250.01, quantity: 'length' }), us);
    expect(a).not.toBe(b);
  });
  it('opens on the last version against now, or on the last two', () => {
    expect(defaultPair([], null)).toBeNull();
    expect(defaultPair([1], 0)).toBeNull();
    expect(defaultPair([1], 3)).toEqual({ from: '1', to: 'live' });
    expect(defaultPair([1, 2], 0)).toEqual({ from: '1', to: '2' });
  });
});
