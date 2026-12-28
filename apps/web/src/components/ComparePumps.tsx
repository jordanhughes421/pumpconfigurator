import { useEffect, useMemo, useState } from 'react';
import type { CertificationCode, PumpCandidate, PumpComparison } from '@magnum-opus/shared';
import { apiPost } from '../lib/api';
import { compareRows, NO_PRICE, type CompareCell, type CompareRow, type Extras, type Tone } from '../lib/comparePumps';
import { useUnits } from '../lib/units';
import { CompareChart, COMPARE_COLORS } from './CompareChart';

export const MAX_COMPARE = 3;

const TONES: Record<Tone, string> = { good: 'text-green-400', warn: 'text-amber-400', bad: 'text-red-400', muted: 'text-zinc-400' };

/** The job the pumps were searched for; it decides materials, motors and certifications. */
export interface CompareJob {
  certifications: CertificationCode[];
  api610Class: string | null;
  temperatureC: number | null;
  vfd: boolean;
}

/** Two or three search results side by side, with the best value of each row marked. */
export function ComparePumps({ candidates, npsha, dutyFlow, dutyHead, job, onSelect, onRemove, onClear }: {
  candidates: PumpCandidate[]; npsha: number | null; dutyFlow: number; dutyHead: number; job: CompareJob;
  onSelect: (c: PumpCandidate) => void; onRemove: (id: string) => void; onClear: () => void;
}) {
  const u = useUnits();
  const [extras, setExtras] = useState<Extras>('loading');
  const [attempt, setAttempt] = useState(0);
  const [showMore, setShowMore] = useState(false);

  const request = JSON.stringify({
    pumps: candidates.map(c => ({ pump_size_id: c.pump_size_id, speed_rpm: c.speed_rpm, duty_power_kw: c.at_duty?.power_kw ?? null })),
    certifications: job.certifications, api610_material_class: job.api610Class, temperature_c: job.temperatureC, vfd: job.vfd,
  });
  useEffect(() => {
    let live = true;
    setExtras('loading');
    apiPost<PumpComparison>('/api/pumps/compare', JSON.parse(request))
      .then(r => { if (live) setExtras(r); })
      .catch(() => { if (live) setExtras('failed'); });
    return () => { live = false; };
  }, [request, attempt]);

  const { main, more } = useMemo(() => compareRows(candidates, extras, npsha, u), [candidates, extras, npsha, u]);
  const rows = showMore ? [...main, ...more] : main;
  const book = typeof extras === 'object' ? extras.price_book : null;
  const priced = main.find(r => r.key === 'price')!.cells.some(c => c.text !== NO_PRICE);

  return (
    <section id="compare" aria-label="Comparison" className="scroll-mt-4 p-3 sm:p-4 border border-zinc-700 rounded-lg bg-zinc-900">
      <div className="flex items-center justify-between gap-2 mb-2">
        <h3 className="text-sm font-medium text-zinc-200">Comparison</h3>
        <button type="button" onClick={onClear} className="text-xs text-zinc-400 hover:text-zinc-200">Clear</button>
      </div>
      <CompareChart candidates={candidates} dutyFlow={dutyFlow} dutyHead={dutyHead} />
      {book?.is_sample && priced && (
        <p className="mt-3 rounded border border-amber-800/60 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
          Sample prices. These figures are generated for demonstration and are not market prices.
        </p>
      )}
      <div className="overflow-x-auto mt-3">
        <table className="w-full table-fixed text-xs">
          <colgroup>
            <col className="hidden sm:table-column sm:w-36" />
            {candidates.map(c => <col key={c.pump_size_id} />)}
          </colgroup>
          <thead>
            <tr>
              <td className="hidden sm:table-cell" />
              {candidates.map((c, i) => (
                <th key={c.pump_size_id} scope="col" className="px-1.5 sm:px-2 pb-2 text-left align-top">
                  <span aria-hidden="true" className="inline-block w-2.5 h-2.5 rounded-full mr-1.5" style={{ background: COMPARE_COLORS[i % COMPARE_COLORS.length] }} />
                  <span className="font-mono text-zinc-100 break-words">{c.model_code}</span>
                  <span className="block font-mono font-normal text-[11px] text-zinc-400 break-words">{c.size_designation}</span>
                </th>
              ))}
            </tr>
          </thead>
          {rows.map(r => <Row key={r.key} row={r} />)}
          <tbody>
            <tr className="border-t border-zinc-800">
              <td className="hidden sm:table-cell" />
              {candidates.map(c => (
                <td key={c.pump_size_id} className="px-1.5 sm:px-2 pt-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <button type="button" onClick={() => onSelect(c)} aria-label={`Select ${c.model_code} ${c.size_designation}`} className="px-3 py-1.5 text-xs font-medium bg-blue-600 text-white rounded hover:bg-blue-500">Select</button>
                    <button type="button" onClick={() => onRemove(c.pump_size_id)} aria-label={`Remove ${c.model_code} ${c.size_designation} from the comparison`} className="py-1 text-xs text-zinc-400 hover:text-zinc-200">Remove</button>
                  </div>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <button type="button" aria-expanded={showMore} onClick={() => setShowMore(!showMore)} className="text-blue-400 hover:text-blue-300">
          {showMore ? 'Show fewer rows' : 'Show head, impeller, speed and score'}
        </button>
        {extras === 'failed' && (
          <button type="button" onClick={() => setAttempt(n => n + 1)} className="text-blue-400 hover:text-blue-300">Load motor, materials and price again</button>
        )}
      </div>
      <div className="mt-3 space-y-1 text-xs text-zinc-400">
        <p>
          <span className="font-semibold text-green-400">Bold green</span> marks the best value in a row. Best on one row is not automatically
          the right pump: weigh the rows together. A row with a missing value has no best.
        </p>
        <p>
          Materials are what the pump starts with for this job, and the motor is the smallest in the catalog that fits; you choose
          it on the Motor step. The price covers the pump and that motor. Seal, coupling, baseplate{job.vfd ? ', drive' : ''} and other options are added as you choose them.
          {typeof extras === 'object' && !book && ' No price book is in use, so nothing is priced.'}
        </p>
      </div>
    </section>
  );
}

/** On a phone the label sits above its values, so three pumps still fit side by side. */
function Row({ row }: { row: CompareRow }) {
  return (
    <tbody className="border-t border-zinc-800">
      <tr className="sm:hidden">
        <th scope="rowgroup" colSpan={row.cells.length} className="px-1.5 pt-2 text-left font-normal text-zinc-400">{row.label}</th>
      </tr>
      <tr className="align-top">
        <th scope="row" className="hidden sm:table-cell py-2 pr-2 text-left font-normal text-zinc-400">{row.label}</th>
        {row.cells.map((c, i) => <Cell key={i} cell={c} />)}
      </tr>
    </tbody>
  );
}

function Cell({ cell }: { cell: CompareCell }) {
  const tone = cell.best ? 'font-semibold text-green-400' : cell.tone ? TONES[cell.tone] : 'text-zinc-100';
  return (
    <td className="px-1.5 sm:px-2 pt-0.5 pb-2 sm:pt-2">
      <span className={`break-words ${tone}`}>{cell.text}{cell.best && <span className="sr-only"> (best)</span>}</span>
      {cell.note && <span className={`block text-[11px] break-words ${cell.best && cell.tone ? TONES[cell.tone] : 'text-zinc-400'}`}>{cell.note}</span>}
    </td>
  );
}

/** Stays in view while pumps are ticked further down the list. */
export function CompareBar({ count, onClear }: { count: number; onClear: () => void }) {
  // Out of the way while the comparison itself is on screen
  const [inView, setInView] = useState(false);
  const shown = count > 1;
  useEffect(() => {
    const panel = shown ? document.getElementById('compare') : null;
    if (!panel) { setInView(false); return; }
    const observer = new IntersectionObserver(entries => setInView(entries[entries.length - 1].isIntersecting));
    observer.observe(panel);
    return () => observer.disconnect();
  }, [shown]);
  if (count === 0 || inView) return null;
  return (
    <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm shadow-lg" role="status">
      <span className="text-zinc-200">{count === 1 ? '1 pump ticked. Tick another to compare.' : `${count} pumps ticked${count === MAX_COMPARE ? ', the most you can compare' : ''}.`}</span>
      <span className="flex items-center gap-3">
        <button type="button" onClick={onClear} className="py-1 text-xs text-zinc-400 hover:text-zinc-200">Clear</button>
        {count > 1 && (
          <button type="button" onClick={() => document.getElementById('compare')?.scrollIntoView({ block: 'start' })} className="px-3 py-1.5 text-xs font-medium rounded border border-zinc-600 text-zinc-100 hover:bg-zinc-800">
            See comparison
          </button>
        )}
      </span>
    </div>
  );
}
