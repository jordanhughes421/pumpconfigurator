import type { PumpCandidate } from './types.js';

/**
 * Where a search result belongs. good = works at the duty point; marginal = runs, but has
 * an issue; npsh_short = needs more NPSH than there is, so it would cavitate. The groups
 * are ranked in this order, whatever the score, by the API and on the Select page alike.
 */
export type CandidateFitGroup = 'good' | 'marginal' | 'npsh_short';

type FitInput = Pick<PumpCandidate, 'at_duty' | 'npshr_at_bep_m' | 'operating_region' | 'certification_fit'>;

/** NPSH available less required, in metres; null when the catalog does not give the NPSH required. */
export function candidateNpshMargin(c: Pick<FitInput, 'at_duty' | 'npshr_at_bep_m'>, npshaM: number): number | null {
  if (c.at_duty) return c.at_duty.npsh_margin_m;
  return c.npshr_at_bep_m > 0 ? npshaM - c.npshr_at_bep_m : null;
}

/** NPSH available over NPSH required below which a pump that does not cavitate still gets a warning (the low end of HI 9.6.1 practice). */
export const THIN_NPSH_RATIO = 1.1;

export function hasThinNpshMargin(c: Pick<FitInput, 'at_duty' | 'npshr_at_bep_m'>, npshaM: number): boolean {
  const margin = candidateNpshMargin(c, npshaM);
  const required = c.at_duty?.npshr_m ?? c.npshr_at_bep_m;
  return margin !== null && margin >= 0 && npshaM < required * THIN_NPSH_RATIO;
}

export function candidateFit(c: FitInput, npshaM: number): CandidateFitGroup {
  const margin = candidateNpshMargin(c, npshaM);
  if (margin !== null && margin < 0) return 'npsh_short';
  const region = c.at_duty?.operating_region ?? c.operating_region;
  const clean = margin !== null && !hasThinNpshMargin(c, npshaM) && region !== 'outside'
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
