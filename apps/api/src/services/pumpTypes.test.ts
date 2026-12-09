import { describe, expect, it } from 'vitest';
import {
  componentKeyFor, defaultFormats, dimensionTemplate, familyTypeProblem, formatsForType, isCustomType,
  isDoubleSuctionType, likelyDoeClass, parseCustomTypeInput, standardTypeOf,
} from '@magnum-opus/shared';
import { defaultOrientation, planPumps } from './importPumps.js';
import type { ParsedRow } from './importTable.js';

describe('standardTypeOf', () => {
  it('gives a standard type itself and a custom type its base', () => {
    expect(standardTypeOf('OH1')).toBe('OH1');
    expect(standardTypeOf('oh1-mag')).toBe('OH1');
    expect(standardTypeOf('BB1-SAN2')).toBe('BB1');
  });
  it('knows nothing of codes that do not start with a standard type', () => {
    expect(standardTypeOf('XX1-MAG')).toBeNull();
    expect(standardTypeOf('OH9')).toBeNull();
    expect(standardTypeOf('OH1-')).toBeNull();
    expect(standardTypeOf('OH1-M G')).toBeNull();
    expect(standardTypeOf(null)).toBeNull();
  });
  it('tells custom types apart', () => {
    expect(isCustomType('OH1-MAG')).toBe(true);
    expect(isCustomType('OH1')).toBe(false);
    expect(isCustomType('ZZZ')).toBe(false);
  });
});

describe('custom types follow their standard type', () => {
  it('in data sheet formats', () => {
    expect(formatsForType('OH1-MAG')).toEqual(formatsForType('OH1'));
    expect(defaultFormats('OH1-MAG')).toEqual(defaultFormats('OH1'));
    expect(formatsForType('OH2-SP')).not.toContain('nfpa20');
  });
  it('in DOE class, double suction, outline dimensions and orientation', () => {
    expect(likelyDoeClass('OH1-MAG')).toBe('ESFM');
    expect(likelyDoeClass('OH4-X')).toBe('IL');
    expect(isDoubleSuctionType('BB1-SAN')).toBe(true);
    expect(dimensionTemplate('VS6-X')).toEqual(dimensionTemplate('VS6'));
    expect(defaultOrientation('OH3-X')).toBe('inline');
  });
});

describe('parseCustomTypeInput', () => {
  it('builds the code from the base and the short code', () => {
    const r = parseCustomTypeInput({ base_type_code: 'oh1', suffix: ' mag ', name: 'Magnetic drive', description: '' });
    expect(r).toEqual({ value: { base_type_code: 'OH1', code: 'OH1-MAG', name: 'Magnetic drive', description: null } });
  });
  it('refuses a missing base, odd characters, a long code and a blank name', () => {
    expect(parseCustomTypeInput({ base_type_code: 'XX', suffix: 'A', name: 'n' })).toHaveProperty('error');
    expect(parseCustomTypeInput({ base_type_code: 'OH1', suffix: 'M-G', name: 'n' })).toHaveProperty('error');
    expect(parseCustomTypeInput({ base_type_code: 'OH1', suffix: 'MAGDRIVE', name: 'n' })).toHaveProperty('error');
    expect(parseCustomTypeInput({ base_type_code: 'OH1', suffix: 'MAG', name: ' ' })).toHaveProperty('error');
  });
});

describe('familyTypeProblem', () => {
  const known = ['OH1', 'OH1-MAG'];
  it('lets a family use a type with a parts list', () => {
    expect(familyTypeProblem('oh1-mag', known)).toBeNull();
    expect(familyTypeProblem('OH1', known)).toBeNull();
  });
  it('blocks a type with no parts list', () => {
    expect(familyTypeProblem('OH2', known)).toMatch(/no parts list/);
    expect(familyTypeProblem('MAGDRIVE', known)).toMatch(/custom type/);
    expect(familyTypeProblem('', known)).toMatch(/Choose/);
  });
});

describe('componentKeyFor', () => {
  it('makes a unique snake case key', () => {
    expect(componentKeyFor('Containment shell', [])).toBe('containment_shell');
    expect(componentKeyFor('Containment shell', ['containment_shell'])).toBe('containment_shell_2');
    expect(componentKeyFor('!!', [])).toBe('part');
  });
});

describe('planPumps with custom types', () => {
  const row = (values: Record<string, unknown>): ParsedRow => ({ line: 2, values: values as ParsedRow['values'], issues: [] });
  const base = { family: 'Mag drive', model_code: 'MD-1', size_designation: '3x2-8', rated_speed_rpm: 3560, max_impeller_mm: 200, min_impeller_mm: 150, impeller_diameter_mm: 200 };
  it('accepts a custom type that has parts', () => {
    const { plan } = planPumps([row({ ...base, hi_type_code: 'oh1-mag' })], { families: [], models: [], sizes: [], pump_types: ['OH1', 'OH1-MAG'] });
    expect(plan[0].issues).toEqual([]);
  });
  it('refuses a type with no parts list', () => {
    const { plan } = planPumps([row({ ...base, hi_type_code: 'OH1-XX' })], { families: [], models: [], sizes: [], pump_types: ['OH1'] });
    expect(plan[0].action).toBe('error');
    expect(plan[0].issues[0].column).toBe('hi_type_code');
  });
});
