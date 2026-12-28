import { Link } from 'react-router-dom';
import { SlidePill } from './SlidePill';

/** The tabs of the Engineering area. A new engineering screen gets its own here. */
export function EngineeringTabs({ path, inReview }: { path: string; inReview: number }) {
  const tabs = [
    { to: '/geometry', label: 'Geometry', on: path.startsWith('/geometry') },
    { to: '/special-requests', label: 'Sales requests', on: path.startsWith('/special-requests'), count: inReview },
  ];
  return (
    <nav aria-label="Engineering" className="print:hidden relative mb-4 inline-flex max-w-full rounded-md border border-zinc-700 bg-zinc-900 p-0.5 text-sm">
      <SlidePill id="engineering" className="rounded bg-zinc-700" />
      {tabs.map(t => (
        <Link key={t.to} to={t.to} aria-current={t.on || undefined}
          className={`relative whitespace-nowrap rounded px-3 py-1.5 font-medium transition-colors ${t.on ? 'text-zinc-50' : 'text-zinc-400 hover:text-zinc-100'}`}>
          {t.label}{!!t.count && <RequestCount n={t.count} />}
        </Link>
      ))}
    </nav>
  );
}

export function RequestCount({ n }: { n: number }) {
  return <span className="ml-1.5 rounded-full bg-amber-500/20 px-1.5 text-[11px] text-amber-300">{n}<span className="sr-only"> in review</span></span>;
}
