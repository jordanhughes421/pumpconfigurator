import { describe, expect, it } from 'vitest';
import { copyName, copyProjectName, copyRequest } from './duplicateJob.js';
import { areaOf } from './auth.js';

describe('duplicating a job', () => {
  it('names the copy "(copy)" unless a name is typed', () => {
    expect(copyProjectName('Plant 4', [])).toBe('Plant 4 (copy)');
    expect(copyProjectName('Plant 4', [], '  Plant 5 ')).toBe('Plant 5');
    expect(copyProjectName('Plant 4', [], '   ')).toBe('Plant 4 (copy)');
    expect(() => copyProjectName('Plant 4', [], 'y'.repeat(201))).toThrow(/at most 200/);
    expect(() => copyProjectName('Plant 4', [], 12)).toThrow(/text/);
  });

  it('counts on when the name is taken, also for a copy of a copy', () => {
    expect(copyName('P-101A', ['P-101A', 'P-101A (copy)'], 50)).toBe('P-101A (copy 2)');
    expect(copyName('P-101A (copy)', ['P-101A', 'P-101A (copy)', 'P-101A (copy 2)'], 50)).toBe('P-101A (copy 3)');
  });

  it('keeps the name within its column and still marked and unique', () => {
    const long = 'T'.repeat(50);
    const first = copyName(long, [long], 50);
    expect(first).toHaveLength(50);
    expect(first.endsWith(' (copy)')).toBe(true);
    const second = copyName(long, [long, first], 50);
    expect(second).toHaveLength(50);
    expect(second.endsWith(' (copy 2)')).toBe(true);
  });

  it('sends special requests back to engineering without the old answer', () => {
    const approved = { category: 'trim', title: 'Trim to 240 mm', details: 'Low flow', status: 'approved', priceAdder: 500, decidedBy: 'Eng', decisionNote: 'Fine', requestedBy: 'Ann' };
    expect(copyRequest(approved, 'Bo')).toEqual({ category: 'trim', title: 'Trim to 240 mm', details: 'Low flow', status: 'pending', requestedBy: 'Bo' });
    expect(copyRequest({ ...approved, status: 'rejected' }, 'Bo')).toBeNull();
  });

  it('needs the projects role to copy a job or a pump', () => {
    expect(areaOf('POST', '/api/projects/abc/duplicate')).toBe('projects');
    expect(areaOf('POST', '/api/configurations/abc/duplicate')).toBe('projects');
  });
});
