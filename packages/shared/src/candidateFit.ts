import type { PumpCandidate } from './types.js';
import { NPSH_RATIO_LIMITS } from './operatingGuardrails.js';

/**
 * Where a search result belongs. good = works at the duty point (it may carry an amber flag);
 * marginal = runs, but has a red flag or another issue; npsh_short = needs more NPSH than there is, so it would cavitate. The groups
 * are ranked in this order, whatever the score, by the API and on the Select page alike.
 */
export type CandidateFitGroup = 'good' | 'marginal' | 'npsh_short';

type FitInput = Pick<PumpCandidate, 'at_duty' | 'npshr_at_bep_m' | 'operating_region' | 'certification_fit' | 'guardrails'>;

/** NPSH available less required, in metres; null when the catalog does not give the NPSH required. */
export function candidateNpshMargin(c: Pick<FitInput, 'at_duty' | 'npshr_at_bep_m'>, npshaM: number): number | null {
  if (c.at_duty) return c.at_duty.npsh_margin_m;
  return c.npshr_at_bep_m > 0 ? npshaM - c.npshr_at_bep_m : null;
}

/** NPSH available over required, from the guardrail when the search gave one; null when it cannot be told. */
function npshRatio(c: FitInput, npshaM: number): number | null {
  const flag = c.guardrails?.find(g => g.key === 'npsh');
  if (flag) return flag.value;
  const required = c.at_duty?.npshr_m ?? c.npshr_at_bep_m;
  return required > 0 ? npshaM / required : null;
}

export function candidateFit(c: FitInput, npshaM: number): CandidateFitGroup {
  const margin = candidateNpshMargin(c, npshaM);
  const ratio = npshRatio(c, npshaM);
  if ((margin !== null && margin < 0) || (ratio !== null && ratio < 1)) return 'npsh_short';
  const region = c.at_duty?.operating_region ?? c.operating_region;
  const clean = ratio !== null && ratio >= NPSH_RATIO_LIMITS.red && region !== 'outside'
    && !c.guardrails?.some(g => g.level === 'red')
    && (!c.at_duty || c.at_duty.meets_head)
    && c.certification_fit?.status !== 'cannot';
  return clean ? 'good' : 'marginal';
}

const ORDER: Record<CandidateFitGroup, number> = { good: 0, marginal: 1, npsh_short: 2 };

/** Best first: by group, then by score. */
export function rankCandidates<T extends FitInput & { score: number }>(candidates: T[], npshaM: number): T[] {
  return [...candidates].sort((a, b) =>
    ORDER[candidateFit(a, npshaM)] - ORDER[candidateFit(b, npshaM)] || b.score - a.score);
}
