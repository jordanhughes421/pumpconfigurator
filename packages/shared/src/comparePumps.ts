/**
 * Side-by-side comparison of search results: what the API adds to each candidate, and
 * the rule for marking the best value in a row. Pure.
 */

export interface ComparedMaterial {
  role: 'casing' | 'impeller' | 'shaft';
  /** The part's own name, such as "Upper casing"; null when the pump's parts list has no such part */
  part: string | null;
  /** The material a new pump starts with; null when none suits the job */
  material: string | null;
}

export interface ComparedMotor {
  /** none = the catalog has no motor that fits; not_sized = the power at the duty is not known */
  status: 'found' | 'none' | 'not_sized';
  motor: { id: string; name: string; power_kw: number; speed_rpm: number; enclosure: string | null; efficiency_class: string | null } | null;
  /** Power the motor has to cover, with the usual margin */
  required_kw: number | null;
}

export interface CandidateComparison {
  pump_size_id: string;
  materials: ComparedMaterial[];
  motor: ComparedMotor;
  /** null = something in it has no price yet */
  price: { pump: number | null; motor: number | null; total: number | null };
}

export interface PumpComparison {
  price_book: { name: string; currency: string; is_sample: boolean } | null;
  pumps: CandidateComparison[];
}

/** One value in a row that is ranked. */
export interface RankedValue {
  /** As shown, so that two values that read the same are equal; null = not known */
  value: number | null;
  /** The value rules the pump out or is not comparable, so it is never the best */
  excluded?: boolean;
}

/**
 * Which cells of a row to mark as best. None while any value is missing, since the
 * missing one might be better, and none when all are equal. Equal bests are all marked.
 */
export function bestInRow(cells: RankedValue[], better: 'higher' | 'lower'): boolean[] {
  const none = cells.map(() => false);
  if (cells.length < 2 || cells.some(c => c.value === null || !Number.isFinite(c.value))) return none;
  const values = cells.map(c => c.value as number);
  const best = better === 'higher' ? Math.max(...values) : Math.min(...values);
  if (values.every(v => v === best)) return none;
  return cells.map(c => c.value === best && !c.excluded);
}
