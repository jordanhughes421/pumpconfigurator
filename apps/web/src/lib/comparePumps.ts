import {
  bestInRow, candidateNpshMargin, hasThinNpshMargin, peiText,
  type CandidateComparison, type PumpCandidate, type PumpComparison,
} from '@magnum-opus/shared';
import { money } from './money';
import type { UnitFormat } from './units';

export type Tone = 'good' | 'warn' | 'bad' | 'muted';
export interface CompareCell { text: string; note?: string; tone?: Tone; best?: boolean }
export interface CompareRow { key: string; label: string; cells: CompareCell[] }

/** What the API adds to the search results; loading and failed are said in the cells that wait for it. */
export type Extras = PumpComparison | 'loading' | 'failed';

export const NO_NPSHA = 'NPSHA not given';
export const NO_PRICE = 'No price yet';

interface Ranked { cell: CompareCell; /** null = not known */ value: number | null; excluded?: boolean }

/** Numbers are ranked as they read on screen, so two cells that show the same are equal. */
const shown = (text: string) => (Number.isFinite(parseFloat(text)) ? parseFloat(text) : null);

function ranked(items: Ranked[], better: 'higher' | 'lower'): CompareCell[] {
  const best = bestInRow(items, better);
  return items.map((it, i) => (best[i] ? { ...it.cell, best: true } : it.cell));
}

const REGION: Record<PumpCandidate['operating_region'], { note: string; tone?: Tone }> = {
  POR: { note: 'Preferred range' },
  AOR: { note: 'Allowable range', tone: 'warn' },
  outside: { note: 'Outside the allowable range', tone: 'bad' },
};

function priceCell(c: CandidateComparison, currency: string | null): Ranked {
  if (c.price.total !== null) {
    return { value: c.price.total, cell: { text: money(c.price.total, currency!), note: `Pump ${money(c.price.pump, currency!)}, motor ${money(c.price.motor, currency!)}` } };
  }
  const note = currency === null ? undefined
    : c.price.pump === null ? 'The pump is not fully priced'
    : `Pump alone ${money(c.price.pump, currency)}, ${c.motor.status === 'found' ? 'its motor has no price' : 'no motor to price'}`;
  return { value: null, cell: { text: NO_PRICE, note, tone: 'muted' } };
}

function motorCell(c: CandidateComparison, u: UnitFormat): CompareCell {
  const m = c.motor.motor;
  if (m) return { text: `${u.fmt(m.power_kw, 'power')}, ${m.speed_rpm} rpm`, note: [m.name, m.enclosure, m.efficiency_class].filter(Boolean).join(', ') };
  return c.motor.status === 'not_sized'
    ? { text: 'Not sized', note: 'No curve on file to size it on', tone: 'muted' }
    : { text: 'None fits', note: 'No motor in the catalog has the power and speed', tone: 'warn' };
}

const ROLE_LABELS = { casing: 'Casing', impeller: 'Impeller', shaft: 'Shaft' } as const;

function materialCell(m: CandidateComparison['materials'][number]): CompareCell {
  if (m.part === null) return { text: 'Not in the parts list', tone: 'muted' };
  // The row already says "Casing"; only another name, such as "Bowls", adds something
  const own = m.part.toLowerCase().startsWith(m.role) ? undefined : m.part;
  return m.material === null ? { text: 'None qualifies', note: own, tone: 'warn' } : { text: m.material, note: own };
}

function certificationCell(c: PumpCandidate): CompareCell {
  const fit = c.certification_fit;
  if (!fit) return { text: 'None asked for', tone: 'muted' };
  const codes = (status: string) => fit.checks.filter(k => k.status === status);
  const cannot = codes('cannot'), check = codes('check');
  const reasons = [...cannot, ...check].map(k => `${k.code}: ${k.reason}`).join('. ') || undefined;
  if (cannot.length > 0) return { text: `Cannot meet ${cannot.map(k => k.code).join(', ')}`, note: reasons, tone: 'bad' };
  if (check.length > 0) return { text: `To check: ${check.map(k => k.code).join(', ')}`, note: reasons, tone: 'warn' };
  return { text: 'Can meet all', note: fit.checks.map(k => k.code).join(', '), tone: 'good' };
}

/** The rows of the comparison: what decides first, then the details of how each pump would run. */
export function compareRows(candidates: PumpCandidate[], extras: Extras, npsha: number | null, u: UnitFormat): { main: CompareRow[]; more: CompareRow[] } {
  // Catalog values at the best efficiency point do not compare with values at the duty point
  const mixed = candidates.some(c => c.at_duty) && candidates.some(c => !c.at_duty);
  const rated = (c: PumpCandidate) => (c.at_duty ? {} : { note: 'Catalog rating, not at the duty' });
  const added = (build: (c: CandidateComparison) => Ranked, better?: 'lower'): CompareCell[] => {
    if (extras === 'loading') return candidates.map(() => ({ text: 'Loading...', tone: 'muted' }));
    if (extras === 'failed') return candidates.map(() => ({ text: 'Could not be loaded', tone: 'muted' }));
    const items = candidates.map(c => {
      const own = extras.pumps.find(p => p.pump_size_id === c.pump_size_id);
      return own ? build(own) : { value: null, cell: { text: 'Could not be loaded', tone: 'muted' as const } };
    });
    return better ? ranked(items, better) : items.map(i => i.cell);
  };
  const plain = (cell: CompareCell): Ranked => ({ cell, value: null });

  const main: CompareRow[] = [
    { key: 'efficiency', label: 'Efficiency at duty', cells: ranked(candidates.map(c => {
      const text = (c.at_duty?.efficiency_pct ?? c.rated_efficiency_pct).toFixed(1);
      return { value: mixed ? null : shown(text), cell: { text: `${text}%`, ...rated(c) } };
    }), 'higher') },
    { key: 'bep', label: '% of BEP flow', cells: ranked(candidates.map(c => {
      const pct = Math.round(c.at_duty?.pct_of_bep ?? c.pct_of_bep);
      const region = c.at_duty?.operating_region ?? c.operating_region;
      return { value: Math.abs(100 - pct), excluded: region === 'outside', cell: { text: `${pct}%`, ...REGION[region] } };
    }), 'lower') },
    { key: 'power', label: 'Power at duty', cells: ranked(candidates.map(c => {
      const text = u.fmt(c.at_duty?.power_kw ?? c.rated_power_kw, 'power');
      return { value: mixed ? null : shown(text), cell: { text, ...rated(c) } };
    }), 'lower') },
    { key: 'npshr', label: 'NPSH required', cells: ranked(candidates.map(c => {
      const required = c.at_duty?.npshr_m ?? (c.npshr_at_bep_m > 0 ? c.npshr_at_bep_m : null);
      if (required === null) return plain({ text: 'Not on file', tone: 'muted' });
      const text = u.fmt(required, 'head');
      return { value: mixed ? null : shown(text), cell: { text, ...rated(c) } };
    }), 'lower') },
    { key: 'margin', label: 'NPSH margin', cells: ranked(candidates.map(c => {
      if (npsha === null) return plain({ text: NO_NPSHA, tone: 'muted' });
      const margin = candidateNpshMargin(c, npsha);
      if (margin === null) return plain({ text: 'Cannot be checked', note: 'NPSH required is not on file', tone: 'muted' });
      const text = u.fmt(margin, 'head');
      const state: Partial<CompareCell> = margin < 0 ? { note: 'Would cavitate', tone: 'bad' }
        : hasThinNpshMargin(c, npsha) ? { note: 'Less than 10% over what it needs', tone: 'warn' } : {};
      return { value: mixed ? null : shown(text), excluded: margin < 0, cell: { text, ...state } };
    }), 'higher') },
    { key: 'motor', label: 'Motor', cells: added(c => plain(motorCell(c, u))) },
    ...(['casing', 'impeller', 'shaft'] as const).map((role): CompareRow => ({
      key: role, label: `${ROLE_LABELS[role]} material`, cells: added(c => plain(materialCell(c.materials.find(m => m.role === role)!))),
    })),
    { key: 'certifications', label: 'Certifications', cells: candidates.map(certificationCell) },
    { key: 'price', label: 'Price with motor', cells: added(c => priceCell(c, typeof extras === 'object' ? extras.price_book?.currency ?? null : null), 'lower') },
  ];
  const more: CompareRow[] = [
    { key: 'head', label: 'Head', cells: candidates.map(c => ({ text: u.fmt(c.at_duty?.head_m ?? c.rated_head_m, 'head'), ...rated(c) })) },
    { key: 'trim', label: 'Impeller diameter', cells: candidates.map(c => ({ text: u.fmt(c.at_duty?.trim_mm ?? c.impeller_diameter_mm, 'length') })) },
    { key: 'speed', label: 'Speed', cells: candidates.map(c => ({
      text: `${c.speed_rpm} rpm`, ...(c.rated_speed_rpm && c.rated_speed_rpm !== c.speed_rpm ? { note: `Catalog speed ${c.rated_speed_rpm} rpm` } : {}),
    })) },
    ...(candidates.some(c => c.doe && peiText(c.doe)) ? [{
      key: 'pei', label: 'DOE PEI', cells: candidates.map((c): CompareCell => {
        const pei = c.doe ? peiText(c.doe) : null;
        return pei ? { text: pei } : { text: 'Not on file', tone: 'muted' };
      }),
    }] : []),
    { key: 'score', label: 'Match score', cells: ranked(candidates.map(c => ({ value: Math.round(c.score), cell: { text: c.score.toFixed(0) } })), 'higher') },
  ];
  return { main, more };
}
