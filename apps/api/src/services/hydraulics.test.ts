// Unit tests for the hydraulics rules (no database needed).
import { describe, expect, it } from 'vitest';
import {
  chooseDefault,
  effectiveTrimLimits,
  hydraulicChoiceProblem,
  hydraulicMessages,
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

describe('effectiveTrimLimits', () => {
  const model = { minImpellerMm: 200, maxImpellerMm: 260 };
  it('uses the model limits when no hydraulic is chosen', () => {
    expect(effectiveTrimLimits(model, null)).toEqual({ min_mm: 200, max_mm: 260 });
  });
  it('uses the hydraulic range where it sets one', () => {
    expect(effectiveTrimLimits(model, { minTrimMm: 210, maxTrimMm: 250 })).toEqual({ min_mm: 210, max_mm: 250 });
    expect(effectiveTrimLimits(model, { minTrimMm: null, maxTrimMm: 250 })).toEqual({ min_mm: 200, max_mm: 250 });
  });
  it('never returns an empty range', () => {
    expect(effectiveTrimLimits(model, { minTrimMm: null, maxTrimMm: 190 })).toEqual({ min_mm: 152, max_mm: 190 });
  });
});

describe('hydraulicChoiceProblem', () => {
  it('accepts a usable hydraulic of the same model', () => {
    expect(hydraulicChoiceProblem({ modelId: 'm1', status: 'released' }, 'm1')).toBeNull();
    expect(hydraulicChoiceProblem({ modelId: 'm1', status: 'development' }, 'm1')).toBeNull();
  });
  it('rejects a missing one, another model and a newly chosen obsolete one', () => {
    expect(hydraulicChoiceProblem(null, 'm1')).toMatch(/not found/);
    expect(hydraulicChoiceProblem({ modelId: 'm2', status: 'released' }, 'm1')).toMatch(/different pump model/);
    expect(hydraulicChoiceProblem({ modelId: 'm1', status: 'obsolete' }, 'm1')).toMatch(/obsolete/);
  });
  it('lets a pump keep an obsolete hydraulic it already has', () => {
    expect(hydraulicChoiceProblem({ modelId: 'm1', status: 'obsolete' }, 'm1', true)).toBeNull();
  });
});

describe('hydraulicMessages', () => {
  const model = { minImpellerMm: 200, maxImpellerMm: 260 };
  const h = { code: 'A', status: 'released', minTrimMm: 210, maxTrimMm: 250 };
  it('says nothing without a hydraulic or when all is well', () => {
    expect(hydraulicMessages(null, model, 300)).toEqual([]);
    expect(hydraulicMessages(h, model, 230)).toEqual([]);
    expect(hydraulicMessages(h, model, null)).toEqual([]);
  });
  it('warns when the trim is outside the range', () => {
    expect(hydraulicMessages(h, model, 205).map(m => m.code)).toEqual(['TRIM_OUTSIDE_HYDRAULIC_RANGE']);
    expect(hydraulicMessages(h, model, 255)[0].tier).toBe('warning');
  });
  it('warns on obsolete and advises on development', () => {
    expect(hydraulicMessages({ ...h, status: 'obsolete' }, model, 230)[0]).toMatchObject({ tier: 'warning', code: 'HYDRAULIC_OBSOLETE' });
    expect(hydraulicMessages({ ...h, status: 'development' }, model, 230)[0]).toMatchObject({ tier: 'advisory', code: 'HYDRAULIC_IN_DEVELOPMENT' });
  });
});
