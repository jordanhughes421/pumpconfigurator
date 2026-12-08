// Unit tests for the shared part rules (no database needed).
import { describe, expect, it } from 'vitest';
import { effectiveNumbers, shareProblem } from './sharedParts.js';

const own = { id: 'a', generatedNumber: 'GEN-A', externalNumber: null, patternNumber: null, revision: 'A' };
const owner = { id: 'b', generatedNumber: 'GEN-B', externalNumber: 'IMP-1001', patternNumber: 'D-5727', revision: 'C' };

describe('effectiveNumbers', () => {
  it('shows a part its own numbers', () => {
    expect(effectiveNumbers(own, null)).toMatchObject({ part_number: 'GEN-A', pattern_number: null, revision: 'A', owner_part_id: 'a', shared: false });
  });
  it('shows the owning part numbers on a part that shares it', () => {
    expect(effectiveNumbers(own, owner)).toMatchObject({ part_number: 'IMP-1001', generated_number: 'GEN-B', pattern_number: 'D-5727', revision: 'C', owner_part_id: 'b', shared: true });
  });
});

describe('shareProblem', () => {
  const part = { id: 'a', materialId: 'ss' };
  it('allows a part of the same material from another model', () => {
    expect(shareProblem(part, { id: 'b', materialId: 'ss', sharedPartId: null })).toBeNull();
  });
  it('rejects a missing part, itself, a loop and another material', () => {
    expect(shareProblem(part, null)).toMatch(/not found/);
    expect(shareProblem(part, { id: 'a', materialId: 'ss', sharedPartId: null })).toMatch(/itself/);
    expect(shareProblem(part, { id: 'b', materialId: 'ss', sharedPartId: 'a' })).toMatch(/already uses/);
    expect(shareProblem(part, { id: 'b', materialId: 'brz', sharedPartId: null })).toMatch(/same material/);
  });
});
