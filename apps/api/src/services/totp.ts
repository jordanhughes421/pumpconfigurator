// The codes of an authenticator app (RFC 6238: SHA-1, 6 digits, 30 seconds) and the backup
// codes for when the phone is gone. Pure; services/auth.ts and services/twoStep.ts use them.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;

export function toBase32(bytes: Uint8Array): string {
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map(g => ALPHABET[parseInt(g.padEnd(5, '0'), 2)]).join('');
}

function fromBase32(text: string): Buffer {
  const bits = [...text].map(c => ALPHABET.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map(b => parseInt(b, 2)));
}

/** A new secret for an authenticator app: 160 bits, as the standard advises. */
export const newSecret = () => toBase32(randomBytes(20));

/** The 30 second period a moment falls in. */
export const stepAt = (ms: number) => Math.floor(ms / 1000 / STEP_SECONDS);

/** The code an app shows in one period. */
export function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const at = mac[mac.length - 1] & 0xf;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/**
 * The period a typed code belongs to, or null when it is wrong. One period either way allows
 * for a phone clock that is a little off. A code from `lastUsed` or before was used already.
 */
export function matchingStep(secret: string, code: string, lastUsed: number | null, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const current = stepAt(now);
  let found: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(code)) && step > (lastUsed ?? 0)) found = step;
  }
  return found;
}

/** The address behind the QR code, which authenticator apps read. */
export function setupAddress(secret: string, email: string): string {
  const app = encodeURIComponent('Magnum Opus');
  return `otpauth://totp/${app}:${encodeURIComponent(email)}?secret=${secret}&issuer=${app}`;
}

/** Ten backup codes, such as ABCDE-FGH23. Each works once. */
export function newBackupCodes(): string[] {
  return Array.from({ length: 10 }, () => toBase32(randomBytes(7)).slice(0, 10).replace(/^(.{5})/, '$1-'));
}

/** A typed code without the spaces and dashes people add. */
export const cleanCode = (typed: unknown) => (typeof typed === 'string' ? typed.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20) : '');
