// Unit tests for the part numbering rules (no database needed).
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_SCHEME,
  effectiveItemCode,
  effectiveMaterialCode,
  findDuplicates,
  formatPartNumber,
  parseScheme,
  uniquenessProblem,
  type NumberContext,
  type Scheme,
} from './partNumbering.js';

const ctx: NumberContext = {
  modelCode: 'BB1-8x6-17',
  hiTypeCode: 'BB1',
  itemCode: null,
  displayOrder: 23,
  materialShortCode: null,
  materialCode: 'SS_CA6NM',
  sequence: 42,
};

describe('formatPartNumber', () => {
  it('builds model, item and material with the built-in pattern', () => {
    expect(formatPartNumber(BUILT_IN_SCHEME, ctx)).toBe('BB1-8X6-17-0230-SS_CA6NM');
  });

  it('uses the item code and material short code when they are set', () => {
    expect(formatPartNumber(BUILT_IN_SCHEME, { ...ctx, itemCode: '6', materialShortCode: 'c6' }))
      .toBe('BB1-8X6-17-0006-C6');
  });

  it('supports a prefix and running number with no meaning', () => {
    const scheme: Scheme = { segments: [{ type: 'text', value: 'P' }, { type: 'sequence', length: 6 }], separator: '-' };
    expect(formatPartNumber(scheme, ctx)).toBe('P-000042');
  });

  it('joins with the chosen separator, including none', () => {
    const segments: Scheme['segments'] = [{ type: 'hi_type' }, { type: 'item', length: 3 }, { type: 'material' }];
    expect(formatPartNumber({ segments, separator: '.' }, ctx)).toBe('BB1.230.SS_CA6NM');
    expect(formatPartNumber({ segments, separator: '' }, ctx)).toBe('BB1230SS_CA6NM');
  });

  it('drops characters that do not belong in a part number', () => {
    expect(formatPartNumber(BUILT_IN_SCHEME, { ...ctx, modelCode: '[SAMPLE]-OH2 3x2 (new)' }))
      .toBe('SAMPLE-OH23X2NEW-0230-SS_CA6NM');
  });
});

describe('item and material codes', () => {
  it('derives an item code from the display order, padded', () => {
    expect(effectiveItemCode(null, 7)).toBe('0070');
    expect(effectiveItemCode('', 7, 3)).toBe('070');
  });
  it('keeps a non-numeric item code as written', () => {
    expect(effectiveItemCode('imp-a', 7)).toBe('IMP-A');
  });
  it('falls back to the material code', () => {
    expect(effectiveMaterialCode(null, 'CI_A48')).toBe('CI_A48');
    expect(effectiveMaterialCode('  ', 'CI_A48')).toBe('CI_A48');
    expect(effectiveMaterialCode('ci', 'CI_A48')).toBe('CI');
  });
});

describe('parseScheme', () => {
  it('accepts model, item, material', () => {
    const r = parseScheme([{ type: 'model' }, { type: 'item' }, { type: 'material' }], '-');
    expect(r).toEqual({ scheme: { segments: [{ type: 'model' }, { type: 'item' }, { type: 'material' }], separator: '-' } });
  });

  it('defaults the running number to six digits and the separator to a dash', () => {
    const r = parseScheme([{ type: 'text', value: 'P' }, { type: 'sequence' }], undefined);
    expect(r).toEqual({ scheme: { segments: [{ type: 'text', value: 'P' }, { type: 'sequence', length: 6 }], separator: '-' } });
  });

  it('rejects empty, oversized and unknown input', () => {
    expect(parseScheme([], '-')).toHaveProperty('error');
    expect(parseScheme('model', '-')).toHaveProperty('error');
    expect(parseScheme(Array(9).fill({ type: 'sequence' }), '-')).toHaveProperty('error');
    expect(parseScheme([{ type: 'serial' }], '-')).toHaveProperty('error');
    expect(parseScheme([{ type: 'sequence' }], '#')).toHaveProperty('error');
  });

  it('rejects bad fixed text and bad digit counts', () => {
    expect(parseScheme([{ type: 'text', value: 'A B' }, { type: 'sequence' }], '-')).toHaveProperty('error');
    expect(parseScheme([{ type: 'text' }, { type: 'sequence' }], '-')).toHaveProperty('error');
    expect(parseScheme([{ type: 'sequence', length: 0 }], '-')).toHaveProperty('error');
    expect(parseScheme([{ type: 'sequence', length: 2.5 }], '-')).toHaveProperty('error');
  });

  it('rejects two running numbers', () => {
    expect(parseScheme([{ type: 'sequence' }, { type: 'sequence' }], '-')).toHaveProperty('error');
  });

  it('rejects a pattern that cannot tell parts apart', () => {
    const r = parseScheme([{ type: 'model' }, { type: 'item' }], '-');
    expect(r).toHaveProperty('error');
    expect((r as { error: string }).error).toContain('material code');
  });
});

describe('uniquenessProblem', () => {
  it('is satisfied by a running number alone', () => {
    expect(uniquenessProblem({ segments: [{ type: 'sequence' }], separator: '-' })).toBeNull();
  });
  it('does not accept the pump type in place of the model', () => {
    expect(uniquenessProblem({ segments: [{ type: 'hi_type' }, { type: 'item' }, { type: 'material' }], separator: '-' }))
      .toContain('model');
  });
});

describe('findDuplicates', () => {
  it('lists each repeated number once', () => {
    expect(findDuplicates(['A', 'B', 'A', 'C', 'A', 'B'])).toEqual(['A', 'B']);
    expect(findDuplicates(['A', 'B'])).toEqual([]);
  });
});
