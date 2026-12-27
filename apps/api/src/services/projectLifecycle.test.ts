import { describe, expect, it } from 'vitest';
import { deleteProblem } from './projectLifecycle.js';

describe('deleting a project', () => {
  it('is allowed while nothing was issued', () => {
    expect(deleteProblem({ isDemo: false }, [])).toBeNull();
  });

  it('is refused once a quote was issued, naming the quotes', () => {
    expect(deleteProblem({ isDemo: false }, ['Q-0004'])).toMatch(/a quote was issued from it: Q-0004\. Archive/);
    expect(deleteProblem({ isDemo: false }, ['Q-0004', 'Q-0007'])).toMatch(/quotes were issued from it: Q-0004, Q-0007/);
  });

  it('leaves the sample project to the tour', () => {
    expect(deleteProblem({ isDemo: true }, [])).toMatch(/Remove sample data/);
  });
});
