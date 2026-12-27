import { fillMessage } from '@magnum-opus/shared';
import type { ValidationResult } from '../stores/configurationStore';
import type { UnitFormat } from './units';
import { count, humanizeText } from './labels';

export type CheckMessage = ValidationResult['messages'][number];
export type CheckArea = NonNullable<CheckMessage['area']>;

export const isBlock = (m: Pick<CheckMessage, 'tier'>) => m.tier === 'hard_block' || m.tier === 'cert_block';

/** A check's message with its numbers in the units on screen. */
export function checkText(m: CheckMessage, u: UnitFormat): string {
  return humanizeText(m.template ? fillMessage(m.template, m.values, v => u.fmt(v.value, v.quantity)) : m.message);
}

/** What stops the pump from being quoted, for the steps an area belongs to. Null while the check has not run. */
export function blocksIn(validation: ValidationResult | null, ...areas: CheckArea[]): CheckMessage[] | null {
  return validation && validation.messages.filter(m => isBlock(m) && (areas.length === 0 || areas.includes(m.area ?? 'materials')));
}

/** The result in the same words on every screen. */
export function checkSummary(s: ValidationResult['summary']): { tone: 'bad' | 'warn' | 'good'; text: string } {
  const blocks = (s.hard_blocks ?? 0) + (s.cert_blocks ?? 0);
  if (blocks > 0) return { tone: 'bad', text: `${count(blocks, 'problem')} to fix` };
  if ((s.warnings ?? 0) > 0) return { tone: 'warn', text: `${count(s.warnings, 'warning')} to review` };
  return { tone: 'good', text: 'No problems' };
}
