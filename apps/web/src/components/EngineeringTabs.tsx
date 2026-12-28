import { Link } from 'react-router-dom';
import { SlidePill } from './SlidePill';

/** The tabs of the Engineering area. A new engineering screen gets its own here. */
export function EngineeringTabs({ path, inReview }: { path: string; inReview: number }) {
  const tabs = [
    { to: '/geometry', label: 'Geometry', on: path.startsWith('/geometry') },
    { to: '/special-requests', label: 'Sales requests', on: path.startsWith('/special-requests'), count: inReview },
  ];
  return (
    <nav aria-label="Engineering" className="print:hidden relative mb-6 flex gap-7 border-b border-line text-sm">
      <SlidePill id="engineering" className="border-b-[3px] border-marker" />
      {tabs.map(t => (
        <Link key={t.to} to={t.to} aria-current={t.on || undefined}
          className={`relative whitespace-nowrap py-2.5 ${t.on ? 'font-semibold text-ink' : 'text-ink-soft hover:text-ink'}`}>
          {t.label}{!!t.count && <RequestCount n={t.count} />}
        </Link>
      ))}
    </nav>
  );
}

export function RequestCount({ n }: { n: number }) {
  return <span className="ml-1.5 rounded-full bg-marker px-1.5 text-xs text-ink">{n}<span className="sr-only"> in review</span></span>;
}
