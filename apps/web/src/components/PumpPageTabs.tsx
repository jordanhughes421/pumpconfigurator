import { SlidePill } from './SlidePill';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AddToQuote } from './AddToQuote';
import { MoreMenu } from './MoreMenu';
import { Breadcrumbs } from './Breadcrumbs';
import { PumpSwitcher, useJob } from './PumpSwitcher';

export type PumpPage = 'configure' | 'system' | 'datasheet' | 'bom' | 'life-cycle' | 'test' | 'versions';

const PAGES: { key: PumpPage; label: string; short: string; path: string; more?: true }[] = [
  { key: 'configure', label: 'Configure', short: 'Configure', path: '' },
  { key: 'datasheet', label: 'Data sheet', short: 'Data sheet', path: '/datasheet' },
  { key: 'bom', label: 'Bill of materials', short: 'BOM', path: '/bom' },
  // Used less often: under "More" unless open
  { key: 'system', label: 'System', short: 'System', path: '/system', more: true },
  { key: 'life-cycle', label: 'Life cycle cost', short: 'Life cycle', path: '/life-cycle', more: true },
  { key: 'test', label: 'Test results', short: 'Test', path: '/test', more: true },
  { key: 'versions', label: 'Versions', short: 'Versions', path: '/versions', more: true },
];

/**
 * The one way to move between a pump's pages: the configurator and its
 * printable sheets. Above the tabs is the trail back to the job, with a
 * switcher to the job's other pumps. Page actions (print, CSV, toggles) go in
 * as children and sit on the right, with "Add to quote". Hidden when printing.
 */
export function PumpPageTabs({ projectId, configId, active, children }: {
  projectId: string; configId: string; active: PumpPage; children?: ReactNode;
}) {
  const base = `/projects/${projectId}/configure/${configId}`;
  const job = useJob(projectId);
  const page = PAGES.find(p => p.key === active)!;
  return (
    <>
    <Breadcrumbs
      className="!mb-3"
      items={[
        { label: 'Projects', to: '/' },
        { label: job?.name ?? 'Project', to: `/projects/${projectId}` },
        <PumpSwitcher key="pump" job={job} configId={configId} subPath={page.path} />,
        { label: page.label },
      ]}
    />
    {/* The printable sheets carry their own main heading */}
    {active === 'configure' && <h1 className="sr-only">Configure {job?.pumps.find(p => p.id === configId)?.label ?? 'pump'}</h1>}
    <div className="print:hidden flex flex-wrap items-center gap-x-3 gap-y-2 mb-4">
      <nav aria-label="Pages for this pump" className="relative inline-flex flex-wrap max-w-full rounded-md border border-zinc-700 bg-zinc-900 p-0.5 text-sm">
        <SlidePill id="pump-pages" className="rounded bg-zinc-700" />
        {PAGES.filter(p => !p.more || p.key === active).map(p => (
          <Link
            key={p.key}
            to={`${base}${p.path}`}
            aria-current={p.key === active ? 'page' : undefined}
            className={`relative whitespace-nowrap rounded px-2.5 sm:px-3 py-1.5 font-medium transition-colors ${
              p.key === active ? 'text-zinc-50' : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800'
            }`}
          >
            <span className="sm:hidden">{p.short}</span>
            <span className="max-sm:hidden">{p.label}</span>
          </Link>
        ))}
        <MoreMenu
          label="More pages for this pump"
          button={<>More <span aria-hidden="true">▾</span></>}
          buttonClassName="whitespace-nowrap rounded px-2.5 sm:px-3 py-1.5 font-medium text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          items={PAGES.filter(p => p.more && p.key !== active).map(p => ({ label: p.label, to: `${base}${p.path}` }))}
        />
      </nav>
      <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
        {children}
        {active !== 'test' && active !== 'versions' && <AddToQuote projectId={projectId} configId={configId} />}
      </div>
    </div>
    </>
  );
}

