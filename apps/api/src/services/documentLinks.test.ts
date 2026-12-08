import { describe, expect, it } from 'vitest';
import { cleanUrl, emptyDocumentProblem, parseDocument } from './documentLinks.js';

describe('cleanUrl', () => {
  it('accepts web addresses', () => {
    expect(cleanUrl(' https://docs.example.com/dwg/10234.pdf ')).toBe('https://docs.example.com/dwg/10234.pdf');
    expect(cleanUrl('')).toBeNull();
    expect(cleanUrl(null)).toBeNull();
  });
  it('refuses anything a browser should not open as a link', () => {
    expect(() => cleanUrl('javascript:alert(1)')).toThrow();
    expect(() => cleanUrl('file:///c:/drawings/a.pdf')).toThrow();
    expect(() => cleanUrl('drawings/a.pdf')).toThrow();
  });
});

describe('parseDocument', () => {
  it('cleans the fields', () => {
    expect(parseDocument({ kind: 'cad', number: ' DWG-1 ', title: '', revision: 'B' }))
      .toEqual({ kind: 'cad', number: 'DWG-1', title: null, revision: 'B' });
  });
  it('rejects an unknown kind', () => {
    expect(() => parseDocument({ kind: 'photo' })).toThrow();
  });
});

describe('emptyDocumentProblem', () => {
  it('needs a number, a title or a link', () => {
    expect(emptyDocumentProblem({ number: null, title: null, url: null })).toContain('Enter');
    expect(emptyDocumentProblem({ number: 'DWG-1' })).toBeNull();
  });
});
