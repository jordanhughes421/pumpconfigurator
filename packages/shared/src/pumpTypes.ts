import { HI_TYPE_CODES, type HITypeCode } from './constants.js';

/**
 * Custom pump types. A custom type starts from one of the 18 Hydraulic Institute types
 * and copies its parts list; its code is the standard code plus a suffix ("OH1-MAG").
 * Everything that depends on the type (data sheet formats, DOE class hint, outline
 * dimensions, double suction, suction energy limits) follows the standard type the
 * code starts with, so `standardTypeOf` is all those rules need.
 */

/** Longest code the database holds (pump_family.hi_type_code is VARCHAR(10)). */
export const PUMP_TYPE_CODE_MAX = 10;
const SUFFIX_RE = /^[A-Z0-9]+$/;

export function isStandardType(code: string): code is HITypeCode {
  return (HI_TYPE_CODES as readonly string[]).includes(code);
}

/** The standard HI type a code follows: itself, or the part before the dash of a custom code. */
export function standardTypeOf(code: string | null | undefined): HITypeCode | null {
  if (!code) return null;
  const upper = code.trim().toUpperCase();
  if (isStandardType(upper)) return upper;
  const dash = upper.indexOf('-');
  if (dash < 0) return null;
  const base = upper.slice(0, dash);
  const suffix = upper.slice(dash + 1);
  return isStandardType(base) && SUFFIX_RE.test(suffix) ? base : null;
}

export function isCustomType(code: string | null | undefined): boolean {
  return !!code && !isStandardType(code.trim().toUpperCase()) && standardTypeOf(code) !== null;
}

export interface CustomTypeInput {
  base_type_code: HITypeCode;
  code: string;
  name: string;
  description: string | null;
}

/**
 * Check the form for a new custom type. The suffix is what makes the code ("MAG" in
 * "OH1-MAG"); letters and digits only, and the whole code fits in ten characters.
 */
export function parseCustomTypeInput(body: unknown): { error: string } | { value: CustomTypeInput } {
  const b = (body ?? {}) as Record<string, unknown>;
  const base = typeof b.base_type_code === 'string' ? b.base_type_code.trim().toUpperCase() : '';
  if (!isStandardType(base)) return { error: `Choose the standard type it is based on: ${HI_TYPE_CODES.join(', ')}` };
  const suffix = typeof b.suffix === 'string' ? b.suffix.trim().toUpperCase() : '';
  if (!suffix) return { error: 'Enter a short code for the custom type, such as MAG' };
  if (!SUFFIX_RE.test(suffix)) return { error: 'The short code can only have letters and digits' };
  const code = `${base}-${suffix}`;
  if (code.length > PUMP_TYPE_CODE_MAX) {
    return { error: `The code ${code} is too long. Keep the short code to ${PUMP_TYPE_CODE_MAX - base.length - 1} characters.` };
  }
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  if (!name) return { error: 'Enter a name, such as "Magnetic drive end suction"' };
  if (name.length > 100) return { error: 'Keep the name to 100 characters' };
  const description = typeof b.description === 'string' && b.description.trim() ? b.description.trim() : null;
  return { value: { base_type_code: base, code, name, description } };
}

/**
 * Why a family cannot use this pump type, or null when it can. A type needs a parts
 * list, or the BOM, materials and data sheet of its pumps would be empty.
 */
export function familyTypeProblem(code: string, knownTypes: readonly string[]): string | null {
  const upper = code.trim().toUpperCase();
  if (!upper) return 'Choose a pump type';
  if (knownTypes.includes(upper)) return null;
  if (isStandardType(upper)) return `Pump type ${upper} has no parts list yet`;
  return `Pump type ${upper} has no parts list. Use a standard HI type, or create a custom type under Catalog, Pump types.`;
}

/** Component key for a part added to a custom type: its name in snake case, unique within the type. */
export function componentKeyFor(displayName: string, taken: readonly string[]): string {
  const base = displayName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 44) || 'part';
  let key = base, n = 2;
  while (taken.includes(key)) key = `${base}_${n++}`;
  return key;
}
