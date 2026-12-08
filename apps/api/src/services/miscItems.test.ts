// Unit tests for the miscellaneous BOM item rules (no database needed).
import { describe, expect, it } from 'vitest';
import { cleanExcludedIds, mergeMiscItems, parseMiscItem, type MiscRow } from './miscItems.js';

describe('parseMiscItem', () => {
  it('accepts a full item and trims its text', () => {
    expect(parseMiscItem({ description: ' Casing bolts ', part_number: 'HW-100', material: '18-8 SS', quantity: '8', unit: 'ea', unit_price: 1.256 }, true))
      .toEqual({ data: { description: 'Casing bolts', partNumber: 'HW-100', material: '18-8 SS', quantity: 8, unit: 'ea', unitPrice: 1.26 } });
  });
  it('needs a description on create but not on a partial update', () => {
    expect(parseMiscItem({ quantity: 2 }, true)).toHaveProperty('error');
    expect(parseMiscItem({ quantity: 2 }, false)).toEqual({ data: { quantity: 2 } });
  });
  it('rejects bad quantities, prices and units', () => {
    expect(parseMiscItem({ description: 'x', quantity: 0 }, true)).toHaveProperty('error');
    expect(parseMiscItem({ description: 'x', quantity: 'many' }, true)).toHaveProperty('error');
    expect(parseMiscItem({ description: 'x', unit_price: -1 }, true)).toHaveProperty('error');
    expect(parseMiscItem({ description: 'x', unit: '' }, true)).toHaveProperty('error');
  });
  it('clears optional text and the price with null or empty text', () => {
    expect(parseMiscItem({ part_number: '', material: null, unit_price: '' }, false))
      .toEqual({ data: { partNumber: null, material: null, unitPrice: null } });
  });
});

const row = (id: string): MiscRow => ({ id, part_number: null, description: id, material: null, quantity: 1, unit: 'ea', unit_price: null, notes: null });

describe('mergeMiscItems', () => {
  it('lists model defaults first, then the pump lines', () => {
    const { lines, excluded } = mergeMiscItems([row('m1'), row('m2')], [row('p1')], []);
    expect(lines.map(l => [l.id, l.source])).toEqual([['m1', 'model'], ['m2', 'model'], ['p1', 'pump']]);
    expect(excluded).toEqual([]);
  });
  it('leaves off the defaults the pump excluded and reports them', () => {
    const { lines, excluded } = mergeMiscItems([row('m1'), row('m2')], [row('p1')], ['m2', 'gone']);
    expect(lines.map(l => l.id)).toEqual(['m1', 'p1']);
    expect(excluded.map(l => l.id)).toEqual(['m2']);
  });
});

describe('cleanExcludedIds', () => {
  it('keeps ids of the model defaults once each', () => {
    expect(cleanExcludedIds(['a', 'a', 'x'], ['a', 'b'])).toEqual({ ids: ['a'] });
  });
  it('rejects anything that is not a list of ids', () => {
    expect(cleanExcludedIds('a', ['a'])).toHaveProperty('error');
    expect(cleanExcludedIds([1], ['a'])).toHaveProperty('error');
  });
});

describe('unit cost', () => {
  it('reads an internal cost next to the price', () => {
    const parsed = parseMiscItem({ unit_price: 2.4, unit_cost: 1.256 }, false);
    expect('data' in parsed && parsed.data).toEqual({ unitPrice: 2.4, unitCost: 1.26 });
  });
  it('clears the cost on an empty value and refuses a negative one', () => {
    const cleared = parseMiscItem({ unit_cost: '' }, false);
    expect('data' in cleared && cleared.data.unitCost).toBeNull();
    expect(parseMiscItem({ unit_cost: -1 }, false)).toEqual({ error: 'unit_cost must be zero or more' });
  });
});
