import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiGet } from '../lib/api';
import { confirmDialog } from './ConfirmDialog';
import { hasUnsavedChanges } from '../lib/unsavedChanges';

export interface JobPump { id: string; label: string }
interface Job { id: string; name: string; pumps: JobPump[] }

interface ProjectResponse {
  id: string;
  name: string;
  configurations: Array<{
    id: string;
    tagNumber: string | null;
    service: string | null;
    pumpSize: { sizeDesignation: string; model: { modelCode: string } };
  }>;
}

/** How a pump is named in the trail and the switcher: its tag, else its model and size. */
export function pumpLabel(c: ProjectResponse['configurations'][number]): string {
  return c.tagNumber?.trim() || `${c.pumpSize.model.modelCode} ${c.pumpSize.sizeDesignation}`;
}

// The last job read, shown at once when moving between its pumps while a fresh copy loads.
const cache = new Map<string, Job>();

/** The job a pump belongs to, with its pumps in the order the project lists them. */
export function useJob(projectId: string): Job | null {
  const [job, setJob] = useState<Job | null>(cache.get(projectId) ?? null);
  useEffect(() => {
    let live = true;
    setJob(cache.get(projectId) ?? null);
    apiGet<ProjectResponse>(`/api/projects/${projectId}`)
      .then(p => {
        const next = { id: p.id, name: p.name, pumps: (p.configurations ?? []).map(c => ({ id: c.id, label: pumpLabel(c) })) };
        cache.set(projectId, next);
        if (live) setJob(next);
      })
      .catch(() => {});
    return () => { live = false; };
  }, [projectId]);
  return job;
}

/**
 * The pump's place in the trail: a menu of the job's pumps with previous and
 * next, staying on the same page (configure, data sheet, BOM, ...) and the same
 * configurator step.
 */
export function PumpSwitcher({ job, configId, subPath }: { job: Job | null; configId: string; subPath: string }) {
  const navigate = useNavigate();
  const { search } = useLocation();
  const pumps = job?.pumps ?? [];
  const index = pumps.findIndex(p => p.id === configId);
  // Only the configurator step carries over; a chosen test or comparison belongs to the pump.
  const step = new URLSearchParams(search).get('tab');
  const hrefFor = (id: string) => `/projects/${job?.id}/configure/${id}${subPath}${step && subPath === '' ? `?tab=${encodeURIComponent(step)}` : ''}`;

  if (!job || index < 0) return <span className="text-zinc-100">Pump</span>;
  if (pumps.length === 1) return <span className="truncate max-w-[16rem]">{pumps[0].label}</span>;

  const prev = index > 0 ? pumps[index - 1] : null;
  const next = index < pumps.length - 1 ? pumps[index + 1] : null;
  const go = async (id: string) => {
    if (hasUnsavedChanges() && !(await confirmDialog('You have changes that are not saved. Leave this page and lose them?', 'Leave'))) return;
    navigate(hrefFor(id));
  };
  const arrow = 'inline-flex h-7 w-7 items-center justify-center rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100';
  const off = 'inline-flex h-7 w-7 items-center justify-center rounded border border-zinc-800 text-zinc-700';

  return (
    <span className="inline-flex items-center gap-1" data-no-guard>
      {prev
        ? <Link to={hrefFor(prev.id)} className={arrow} aria-label={`Previous pump: ${prev.label}`} title={`Previous pump: ${prev.label}`}>‹</Link>
        : <span className={off} aria-hidden="true">‹</span>}
      <label className="sr-only" htmlFor="pump-switcher">Pump in this job</label>
      <select
        id="pump-switcher"
        value={configId}
        onChange={e => { void go(e.target.value); }}
        className="max-w-[12rem] sm:max-w-[16rem] truncate rounded border border-zinc-700 bg-zinc-900 py-1 pl-2 pr-7 text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
      >
        {pumps.map((p, i) => <option key={p.id} value={p.id}>{p.label}{` (${i + 1} of ${pumps.length})`}</option>)}
      </select>
      {next
        ? <Link to={hrefFor(next.id)} className={arrow} aria-label={`Next pump: ${next.label}`} title={`Next pump: ${next.label}`}>›</Link>
        : <span className={off} aria-hidden="true">›</span>}
    </span>
  );
}
