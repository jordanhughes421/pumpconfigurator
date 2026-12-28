import { SlidePill } from './SlidePill';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AddToQuote } from './AddToQuote';
import { MoreMenu } from './MoreMenu';
import { Breadcrumbs } from './Breadcrumbs';
import { PumpSwitcher, useJob } from './PumpSwitcher';

export type PumpPage = 'configure' | 'system' | 'datasheet' | 'bom' | 'life-cycle' | 'test';

const PAGES: { key: PumpPage; label: string; short: string; path: string; more?: true }[] = [
  { key: 'configure', label: 'Configure', short: 'Configure', path: '' },
  { key: 'datasheet', label: 'Data sheet', short: 'Data sheet', path: '/datasheet' },
  { key: 'bom', label: 'Bill of materials', short: 'BOM', path: '/bom' },
  // Used less often: under "More" unless open
  { key: 'system', label: 'System', short: 'System', path: '/system', more: true },
  { key: 'life-cycle', label: 'Life cycle cost', short: 'Life cycle', path: '/life-cycle', more: true },
  { key: 'test', label: 'Test results', short: 'Test', path: '/test', more: true },
];

/**
 * The one way to move between a pump's pages: the configurator and its
 * printable sheets. One line holds the trail back to the job, with a switcher
 * to the job's other pumps, and the pump's pages. Below it the page's `title`
 * on the left, and its actions (print, CSV, toggles) as children on the right
 * with "Add to quote". Hidden when printing.
 */
export function PumpPageTabs({ projectId, configId, active, title, children }: {
  projectId: string; configId: string; active: PumpPage; title?: ReactNode; children?: ReactNode;
}) {
  const base = `/projects/${projectId}/configure/${configId}`;
  const job = useJob(projectId);
  const page = PAGES.find(p => p.key === active)!;
  return (
    <>
    {/* The printable sheets carry their own main heading */}
    {active === 'configure' && <h1 className="sr-only">Configure {job?.pumps.find(p => p.id === configId)?.label ?? 'pump'}</h1>}
    <div className="print:hidden mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line">
      <Breadcrumbs
        className="!mb-0 py-1.5"
        items={[
          { label: 'Projects', to: '/' },
          { label: job?.name ?? 'Project', to: `/projects/${projectId}` },
          <PumpSwitcher key="pump" job={job} configId={configId} subPath={page.path} />,
          ...(active === 'configure' ? [] : [{ label: page.label }]),
        ]}
      />
      <nav aria-label="Pages for this pump" className="relative -mb-px flex max-w-full gap-x-4 text-sm sm:gap-x-6">
        <SlidePill id="pump-pages" className="border-b-[3px] border-marker" />
        {PAGES.filter(p => !p.more || p.key === active).map(p => (
          <Link
            key={p.key}
            to={`${base}${p.path}`}
            aria-current={p.key === active ? 'page' : undefined}
            className={`relative whitespace-nowrap py-2.5 font-medium ${p.key === active ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}
          >
            <span className="sm:hidden">{p.short}</span>
            <span className="max-sm:hidden">{p.label}</span>
          </Link>
        ))}
        <MoreMenu
          label="More pages for this pump"
          button={<>More <span aria-hidden="true">▾</span></>}
          buttonClassName="whitespace-nowrap py-2.5 font-medium text-ink-muted hover:text-ink"
          items={PAGES.filter(p => p.more && p.key !== active).map(p => ({ label: p.label, to: `${base}${p.path}` }))}
        />
      </nav>
    </div>
    <div className="print:hidden mb-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      {title}
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        {children}
        {active !== 'test' && <AddToQuote projectId={projectId} configId={configId} quiet={active === 'configure'} />}
      </div>
    </div>
    </>
  );
}

