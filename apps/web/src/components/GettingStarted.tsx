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
      action: <Link to="/settings" className="link whitespace-nowrap">Open Settings</Link>,
    },
    {
      done: priced, title: 'Put a price book in use',
      text: 'Quotes and price build-ups read from it. A sample book can be generated to try things out.',
      action: <Link to="/catalog?tab=prices" className="link whitespace-nowrap">Open Prices</Link>,
    },
    {
      done: hasProject, title: 'Create a project and add a pump',
      text: 'Enter a duty point, pick from the ranked pumps, then configure, print and quote.',
      action: <button type="button" onClick={onNewProject} className="link whitespace-nowrap">New project</button>,
    },
  ];
  const left = steps.filter(s => !s.done).length;
  if (left === 0) return null;

  const hide = () => {
    try { localStorage.setItem(KEY, '1'); } catch { /* hidden for this visit only */ }
    setHidden(true);
  };

  return (
    <section aria-label="Getting started" className="card mb-6 px-4 py-4 sm:px-5">
      <div className="flex items-baseline gap-3">
        <h2 className="text-base font-semibold text-ink">Getting started</h2>
        <span className="text-sm text-ink-muted">{steps.length - left} of {steps.length} done</span>
        <button type="button" onClick={hide} className="ml-auto text-sm text-ink-muted underline decoration-line underline-offset-2 hover:text-ink">Hide this</button>
      </div>
      <ul className="mt-1.5 divide-y divide-line">
        {steps.filter(s => !s.done).map(s => (
          <li key={s.title} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-2.5 text-sm">
            <p className="min-w-0">
              <span className="font-medium text-ink">{s.title}</span>
              <span className="block text-ink-muted">{s.text}</span>
            </p>
            {s.action}
          </li>
        ))}
      </ul>
      {left < steps.length && (
        <p className="text-sm text-ink-muted">
          <span aria-hidden="true" className="mr-1.5 font-bold text-ok">✓</span>
          Done: {steps.filter(s => s.done).map(s => s.title.charAt(0).toLowerCase() + s.title.slice(1)).join('; ')}.
        </p>
      )}
    </section>
  );
}
