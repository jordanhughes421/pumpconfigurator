import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiGet } from '../lib/api';
import { useCompanyStore } from '../stores/companyStore';

const KEY = 'magnum-opus.gettingStartedHidden';

/**
 * First-run checklist on the Projects page: the three things that make
 * printed documents and quotes complete. Disappears once all are done, or
 * when hidden.
 */
export function GettingStarted({ hasProject, onNewProject }: { hasProject: boolean; onNewProject: () => void }) {
  const { company, loaded, load } = useCompanyStore();
  const [priced, setPriced] = useState<boolean | null>(null);
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
  });

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (hidden) return;
    let live = true;
    apiGet<{ books: { status: string }[] }>('/api/price-books')
      .then(r => { if (live) setPriced(r.books.some(b => b.status === 'active')); })
      // Not knowing is not a reason to nag: treat it as done.
      .catch(() => { if (live) setPriced(true); });
    return () => { live = false; };
  }, [hidden]);

  if (hidden || !loaded || priced === null) return null;
  const branded = !!(company && (company.logoDataUrl || company.name));
  const steps = [
    {
      done: branded, title: 'Add your company logo and details',
      text: 'They print at the top of every data sheet, bill of materials and quote.',
      action: <Link to="/settings" className="text-blue-400 hover:text-blue-300 whitespace-nowrap">Open Settings</Link>,
    },
    {
      done: priced, title: 'Put a price book in use',
      text: 'Quotes and price build-ups read from it. A sample book can be generated to try things out.',
      action: <Link to="/catalog" state={{ tab: 'Prices' }} className="text-blue-400 hover:text-blue-300 whitespace-nowrap">Open Prices</Link>,
    },
    {
      done: hasProject, title: 'Create a project and add a pump',
      text: 'Enter a duty point, pick from the ranked pumps, then configure, print and quote.',
      action: <button type="button" onClick={onNewProject} className="text-blue-400 hover:text-blue-300 whitespace-nowrap">New project</button>,
    },
  ];
  const left = steps.filter(s => !s.done).length;
  if (left === 0) return null;

  const hide = () => {
    try { localStorage.setItem(KEY, '1'); } catch { /* hidden for this visit only */ }
    setHidden(true);
  };

  return (
    <section aria-label="Getting started" className="mb-6 p-4 sm:p-5 border border-zinc-800 rounded-lg bg-zinc-900">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-100">Getting started</h3>
        <span className="text-xs text-zinc-500">{steps.length - left} of {steps.length} done</span>
      </div>
      <ol className="mt-3 divide-y divide-zinc-800">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0">
            <span
              aria-hidden="true"
              className={`mt-0.5 shrink-0 w-5 h-5 rounded-full text-[11px] flex items-center justify-center ${
                s.done ? 'bg-green-600 text-white' : 'border border-zinc-600 text-zinc-400'
              }`}
            >
              {s.done ? '✓' : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={`text-sm ${s.done ? 'text-zinc-500 line-through decoration-zinc-700' : 'text-zinc-200'}`}>
                {s.title}<span className="sr-only">{s.done ? ' (done)' : ' (to do)'}</span>
              </p>
              {!s.done && <p className="text-xs text-zinc-500 mt-0.5">{s.text}</p>}
            </div>
            {!s.done && <span className="text-sm shrink-0">{s.action}</span>}
          </li>
        ))}
      </ol>
      <button type="button" onClick={hide} className="mt-3 text-xs text-zinc-500 hover:text-zinc-300">Hide this</button>
    </section>
  );
}
