import { describe, expect, it } from 'vitest';
import { cleanCode, codeAt, matchingStep, newBackupCodes, newSecret, setupAddress, stepAt, toBase32 } from './totp.js';

// The secret and times of RFC 6238, appendix B (its 8 digits end in these 6)
const secret = toBase32(Buffer.from('12345678901234567890'));

describe('authenticator codes', () => {
  it('match the examples of the standard', () => {
    for (const [seconds, code] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [20000000000, '353130']] as const) {
      expect(codeAt(secret, stepAt(seconds * 1000))).toBe(code);
    }
  });
  it('are taken one period early or late, and no further', () => {
    const now = 1_111_111_109_000;
    const step = stepAt(now);
    for (const off of [-1, 0, 1]) expect(matchingStep(secret, codeAt(secret, step + off), null, now)).toBe(step + off);
    for (const off of [-2, 2]) expect(matchingStep(secret, codeAt(secret, step + off), null, now)).toBeNull();
  });
  it('work once', () => {
    const now = 1_111_111_109_000;
    const step = stepAt(now);
    expect(matchingStep(secret, codeAt(secret, step), step, now)).toBeNull();
    expect(matchingStep(secret, codeAt(secret, step + 1), step, now)).toBe(step + 1);
  });
  it('refuse anything that is not six digits', () => {
    for (const c of ['', '12345', '1234567', 'ABCDEF']) expect(matchingStep(secret, c, null)).toBeNull();
  });
});

describe('setting up', () => {
  it('makes a new secret each time and an address apps can read', () => {
    expect(newSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(newSecret()).not.toBe(newSecret());
    expect(setupAddress('ABC', 'a+b@c.invalid')).toBe('otpauth://totp/Magnum%20Opus:a%2Bb%40c.invalid?secret=ABC&issuer=Magnum%20Opus');
  });
  it('makes ten different backup codes that survive how people type them', () => {
    const codes = newBackupCodes();
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    expect(cleanCode(` ${codes[0].toLowerCase().replace('-', ' ')} `)).toBe(codes[0].replace('-', ''));
    expect(cleanCode('123 456')).toBe('123456');
  });
});
