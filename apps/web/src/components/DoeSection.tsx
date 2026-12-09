import { useCallback, useEffect, useState } from 'react';
import { DOE_NOT_COVERED, type DoeRating } from '@magnum-opus/shared';
import { apiGet, apiPut } from '../lib/api';

// Model setup, DOE compliance: the US DOE pump class, basic model number and PEI the
// manufacturer has rated (10 CFR 431 Subpart Y). Nothing is calculated here. The model's
// values apply to every size; a size can carry its own, such as for another nominal speed.

interface DoeValues { basic_model: string | null; pei_cl: number | null; pei_vl: number | null }
export interface DoeSetup {
  hi_type_code: string;
  likely_class: string | null;
  classes: readonly { code: string; name: string }[];
  model: DoeValues & { doe_class: string | null };
  sizes: (DoeValues & { id: string; size_designation: string; speed_rpm: number; rating: DoeRating })[];
}

const field = 'bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-sm text-zinc-200 w-full focus:outline-none focus:border-blue-500';

/** A text or PEI field saved when it is left; a refused value goes back to what was saved */
function SaveField({ value, label, kind, placeholder, save }: {
  value: string | number | null; label: string; kind: 'text' | 'pei'; placeholder?: string; save: (v: string | null) => Promise<boolean>;
}) {
  const shown = value == null ? '' : kind === 'pei' ? Number(value).toFixed(2) : String(value);
  const [text, setText] = useState(shown);
  useEffect(() => { setText(shown); }, [shown]);
  const commit = async () => {
    const t = text.trim();
    if (t === shown) return;
    if (!(await save(t === '' ? null : t))) setText(shown);
  };
  return (
    <input aria-label={label} value={text} placeholder={placeholder} maxLength={kind === 'text' ? 100 : 6}
      type={kind === 'pei' ? 'number' : 'text'} inputMode={kind === 'pei' ? 'decimal' : undefined} step="0.01" min={0}
      onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={`${field} ${kind === 'pei' ? 'text-right tabular-nums' : ''}`} />
  );
}

/** Short label and colour of a rating's status, shared by the selection list and the data sheet */
export function doeBadge(r: DoeRating | undefined): { text: string; tone: 'ok' | 'warn' | 'bad' | 'muted' } | null {
  if (!r) return null;
  switch (r.status) {
    case 'rated': return { text: r.equipment_class ? `DOE ${r.equipment_class}` : 'PEI entered', tone: 'ok' };
    case 'missing': return { text: 'PEI missing', tone: 'warn' };
    case 'unset': return { text: 'DOE scope not set', tone: 'warn' };
    case 'above_limit': return { text: 'PEI above 1.00', tone: 'bad' };
    case 'not_covered': return { text: 'Not DOE covered', tone: 'muted' };
    default: return null;
  }
}
export const BADGE_TONE = {
  ok: 'border-emerald-700 text-emerald-300',
  warn: 'border-amber-700 text-amber-300',
  bad: 'border-red-700 text-red-300',
  muted: 'border-zinc-700 text-zinc-400',
} as const;

export function DoeSection({ modelId }: { modelId: string }) {
  const base = `/api/pumps/models/${modelId}/doe`;
  const [data, setData] = useState<DoeSetup | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    apiGet<DoeSetup>(base).then(setData).catch((e: Error) => setError(e.message));
  }, [base]);

  const run = useCallback(async (path: string, body: Record<string, unknown>) => {
    setError(null);
    try { setData(await apiPut<DoeSetup>(path, body)); return true; }
    catch (e) { setError((e as Error).message); return false; }
  }, []);

  if (!data) return <p className="text-sm text-zinc-500">{error ? `Could not load: ${error}` : 'Loading DOE ratings...'}</p>;

  const m = data.model;
  const notCovered = m.doe_class === DOE_NOT_COVERED;
  const flagged = data.sizes.filter(s => ['missing', 'unset', 'above_limit'].includes(s.rating.status)).length;

  return (
    <div className="space-y-5">
      {error && <p className="text-sm text-red-400" role="alert">{error}</p>}

      <section className="border border-zinc-800 rounded-lg bg-zinc-900 p-4" data-tour="doe">
        <h3 className="text-sm font-semibold text-zinc-100 mb-1">US DOE pump efficiency (PEI)</h3>
        <p className="text-xs text-zinc-500 mb-3">
          Enter the class, basic model number and PEI you have rated and certified for this model. The app does not calculate PEI.
          The standard is met at a PEI of 1.00 or less. {data.likely_class && !m.doe_class && <>{data.hi_type_code} pumps are usually {data.likely_class} pumps.</>}
        </p>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_7rem_7rem]">
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">Equipment class
            <select aria-label="Equipment class" value={m.doe_class ?? ''} className={field}
              onChange={e => run(base, { doe_class: e.target.value || null })}>
              <option value="">Not decided</option>
              {data.classes.map(c => <option key={c.code} value={c.code}>{c.code}: {c.name}</option>)}
              <option value={DOE_NOT_COVERED}>Not covered by the DOE standard</option>
            </select>
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">Basic model number
            <SaveField kind="text" label="Basic model number" value={m.basic_model} placeholder="As certified to DOE" save={v => run(base, { basic_model: v })} />
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">PEIcl
            <SaveField kind="pei" label="PEIcl" value={m.pei_cl} placeholder="0.00" save={v => run(base, { pei_cl: v })} />
          </label>
          <label className="flex flex-col gap-0.5 text-[11px] text-zinc-500">PEIvl
            <SaveField kind="pei" label="PEIvl" value={m.pei_vl} placeholder="0.00" save={v => run(base, { pei_vl: v })} />
          </label>
        </div>
        <p className="text-[11px] text-zinc-500 mt-2">
          PEIcl is for a pump sold with a motor and no speed control, PEIvl with a variable speed drive. Fill in one or both.
          The nominal speed of the class (1800 or 3600) follows each size's speed.
        </p>
      </section>

      {!notCovered && (
        <section className="border border-zinc-800 rounded-lg bg-zinc-900 p-4">
          <h3 className="text-sm font-semibold text-zinc-100 mb-1">Sizes</h3>
          <p className="text-xs text-zinc-500 mb-3">
            Each size uses the model values unless you type its own, for example a size at another nominal speed with its own basic model.
            {flagged > 0 ? ` ${flagged} of ${data.sizes.length} sizes need attention.` : ''}
          </p>
          <ul className="divide-y divide-zinc-800">
            {data.sizes.map(s => {
              const b = doeBadge(s.rating);
              const at = `/api/pumps/models/${modelId}/doe/sizes/${s.id}`;
              return (
                <li key={s.id} className="py-2 grid gap-2 items-center grid-cols-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1.6fr)_6rem_6rem]">
                  <div className="col-span-2 sm:col-span-1 min-w-0">
                    <span className="text-sm text-zinc-200 break-words">{s.size_designation}</span>
                    <span className="text-xs text-zinc-500"> · {s.speed_rpm} rpm</span>
                    {b && <span className={`ml-2 inline-block rounded border px-1.5 py-px text-[11px] ${BADGE_TONE[b.tone]}`}>{b.text}</span>}
                    {s.rating.note && <p className="text-[11px] text-amber-300/90 mt-0.5">{s.rating.note}</p>}
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <SaveField kind="text" label={`Basic model number of ${s.size_designation}`} value={s.basic_model} placeholder={m.basic_model ? `${m.basic_model} (model)` : 'Basic model number'} save={v => run(at, { basic_model: v })} />
                  </div>
                  <SaveField kind="pei" label={`PEIcl of ${s.size_designation}`} value={s.pei_cl} placeholder={m.pei_cl != null ? m.pei_cl.toFixed(2) : 'PEIcl'} save={v => run(at, { pei_cl: v })} />
                  <SaveField kind="pei" label={`PEIvl of ${s.size_designation}`} value={s.pei_vl} placeholder={m.pei_vl != null ? m.pei_vl.toFixed(2) : 'PEIvl'} save={v => run(at, { pei_vl: v })} />
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
