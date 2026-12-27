import { describe, expect, it } from 'vitest';
import { projectFieldsProblem } from './projects.js';

describe('project fields', () => {
  it('needs a name when creating, and a real one when renaming', () => {
    expect(projectFieldsProblem({}, true)).toMatch(/name/);
    expect(projectFieldsProblem({ name: '  ' }, false)).toMatch(/name/);
    expect(projectFieldsProblem({ name: 5 }, false)).toMatch(/name/);
    expect(projectFieldsProblem({ name: 'Plant 4' }, true)).toBeNull();
    expect(projectFieldsProblem({ description: 'x' }, false)).toBeNull();
  });

  it('archives with true or false only', () => {
    expect(projectFieldsProblem({ archived: true }, false)).toBeNull();
    expect(projectFieldsProblem({ archived: false }, false)).toBeNull();
    expect(projectFieldsProblem({ archived: 'yes' }, false)).toMatch(/true or false/);
    expect(projectFieldsProblem({ archived: null }, false)).toMatch(/true or false/);
  });

  it('keeps certifications a list of codes', () => {
    expect(projectFieldsProblem({ certifications: 'NSF61' }, false)).toMatch(/list/);
    expect(projectFieldsProblem({ certifications: [{ code: 'NSF61' }] }, false)).toMatch(/list/);
    expect(projectFieldsProblem({ certifications: ['NSF61', 'BABA'] }, false)).toBeNull();
    expect(projectFieldsProblem({ certifications: null }, false)).toBeNull();
  });
});
