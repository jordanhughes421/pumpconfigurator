// Unit tests for the hydraulics rules (no database needed).
import { describe, expect, it } from 'vitest';
import {
  chooseDefault,
  isHydraulicStatus,
  nextHydraulicCode,
  parseHydraulicCode,
  resolveTrimRange,
} from './hydraulics.js';

describe('nextHydraulicCode', () => {
  it('starts at A and takes the first free letter', () => {
    expect(nextHydraulicCode([])).toBe('A');
    expect(nextHydraulicCode(['A', 'b'])).toBe('C');
    expect(nextHydraulicCode(['B', 'LF'])).toBe('A');
  });
  it('continues past Z', () => {
    const letters = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i));
    expect(nextHydraulicCode(letters)).toBe('H27');
    expect(nextHydraulicCode([...letters, 'H27'])).toBe('H28');
  });
});

describe('parseHydraulicCode', () => {
  it('trims and upper-cases', () => {
    expect(parseHydraulicCode(' lf-2 ')).toEqual({ code: 'LF-2' });
  });
  it('rejects empty, long and odd codes', () => {
    expect(parseHydraulicCode('')).toHaveProperty('error');
    expect(parseHydraulicCode('A B')).toHaveProperty('error');
    expect(parseHydraulicCode('X'.repeat(21))).toHaveProperty('error');
    expect(parseHydraulicCode(7)).toHaveProperty('error');
  });
});

describe('resolveTrimRange', () => {
  it('defaults the maximum to the full diameter', () => {
    expect(resolveTrimRange(330, null, null)).toEqual({ minTrimMm: null, maxTrimMm: 330 });
    expect(resolveTrimRange(330, 264, undefined)).toEqual({ minTrimMm: 264, maxTrimMm: 330 });
  });
  it('accepts a maximum below the full diameter', () => {
    expect(resolveTrimRange(330, 270, 320)).toEqual({ minTrimMm: 270, maxTrimMm: 320 });
  });
  it('rejects a maximum above the full diameter', () => {
    expect(resolveTrimRange(330, null, 331)).toHaveProperty('error');
  });
  it('rejects a minimum at or above the maximum, and non-positive values', () => {
    expect(resolveTrimRange(330, 330, null)).toHaveProperty('error');
    expect(resolveTrimRange(330, 340, null)).toHaveProperty('error');
    expect(resolveTrimRange(330, 0, null)).toHaveProperty('error');
    expect(resolveTrimRange(330, null, -5)).toHaveProperty('error');
  });
});

describe('chooseDefault', () => {
  const h = (id: string, status: string, isDefault = false) => ({ id, code: id, status, isDefault });

  it('keeps the current default while it is usable', () => {
    expect(chooseDefault([h('A', 'released'), h('B', 'development', true)])).toBe('B');
  });
  it('prefers a released hydraulic when there is no default', () => {
    expect(chooseDefault([h('A', 'development'), h('B', 'released')])).toBe('B');
  });
  it('falls back to the first in development', () => {
    expect(chooseDefault([h('B', 'development'), h('A', 'development')])).toBe('A');
  });
  it('never keeps an obsolete default', () => {
    expect(chooseDefault([h('A', 'obsolete', true), h('B', 'development')])).toBe('B');
    expect(chooseDefault([h('A', 'obsolete', true)])).toBeNull();
    expect(chooseDefault([])).toBeNull();
  });
});

describe('isHydraulicStatus', () => {
  it('accepts the three statuses only', () => {
    expect(isHydraulicStatus('released')).toBe(true);
    expect(isHydraulicStatus('draft')).toBe(false);
  });
});
