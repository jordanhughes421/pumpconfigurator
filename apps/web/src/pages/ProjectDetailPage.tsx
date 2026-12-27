import { useReorder } from '../lib/motion';
import { Loading } from '../components/Loading';
import { useEffect, useState, type CSSProperties } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useConfigurationStore } from '../stores/configurationStore';
import { QuoteList } from '../components/QuoteList';
import { CertificationBar } from '../components/CertificationBar';
import { confirmDialog } from '../components/ConfirmDialog';
import { MoreMenu } from '../components/MoreMenu';
import { useUnits } from '../lib/units';
import { useAuth } from '../lib/auth';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { usePersistentState } from '../lib/usePersistentState';

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { activeProject, loading, fetchProject, duplicateProject, updateProject, deleteProject } = useProjectStore();
  useDocumentTitle(activeProject?.name ?? 'Project');
  const [pumpQuery, setPumpQuery] = useState('');
  const [pumpType, setPumpType] = useState('');
  const [pumpSort, setPumpSort] = usePersistentState<PumpSort>('mo.pumpSort', 'listed', PUMP_SORTS.map(s => s.key));
  const { can } = useAuth();
  const [copying, setCopying] = useState<{ name: string; includeQuotes: boolean } | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const [cannotDelete, setCannotDelete] = useState(false);

  const setArchived = async (archived: boolean) => {
    if (!projectId) return;
    try {
      await updateProject(projectId, { archived });
      setCannotDelete(false);
    } catch {
      // The app-wide notice reports the failure.
    }
  };

  const handleDeleteProject = async () => {
    if (!projectId || !activeProject) return;
    if (activeProject.issuedQuotes?.length) { setCannotDelete(true); return; }
    const pumps = activeProject.configurations.length;
    const what = pumps ? `, its ${pumps === 1 ? 'pump' : `${pumps} pumps`} with any test results, and its draft quotes` : ' and its draft quotes';
    if (!(await confirmDialog(`Delete the project "${activeProject.name}"${what}?`, 'Delete project'))) return;
    try {
      await deleteProject(projectId);
      navigate('/');
    } catch {
      // The app-wide notice reports the failure.
    }
  };

  const handleDuplicateJob = async () => {
    if (!projectId || !copying) return;
    setCopyBusy(true);
    try {
      const copy = await duplicateProject(projectId, { name: copying.name, includeQuotes: copying.includeQuotes });
      setCopying(null);
      navigate(`/projects/${copy.id}`);
    } catch {
      // The app-wide notice reports the failure.
    } finally {
      setCopyBusy(false);
    }
  };
  const { deleteConfiguration, duplicateConfiguration } = useConfigurationStore();
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleDuplicate = async (configId: string) => {
    setBusyId(configId);
    try {
      await duplicateConfiguration(configId);
      if (projectId) await fetchProject(projectId);
    } catch {
      // The app-wide notice reports the failure.
    } finally {
      setBusyId(null);
    }
  };
  const navigate = useNavigate();
  const u = useUnits();

  const handleDelete = async (configId: string) => {
    if (!(await confirmDialog('Delete this pump?'))) return;
    await deleteConfiguration(configId);
    if (projectId) fetchProject(projectId);
  };

  useEffect(() => {
    if (projectId) fetchProject(projectId);
  }, [projectId, fetchProject]);

  const order = sortPumps(filterPumps(activeProject?.configurations ?? [], pumpQuery, pumpType), pumpSort).map(c => c.id).join();
  const list = useReorder<HTMLDivElement>(order);

  if (!activeProject || activeProject.id !== projectId) {
    return <Loading>Loading project...</Loading>;
  }

  const configs = activeProject.configurations || [];
  const types = [...new Set(configs.map(c => c.pumpSize.model.family.hiTypeCode))].sort();
  const shown = sortPumps(filterPumps(configs, pumpQuery, pumpType), pumpSort);

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Projects', to: '/' }, { label: activeProject.name }]} />

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h1 className="text-xl font-semibold text-zinc-100">{activeProject.name}</h1>
        <div className="flex flex-wrap gap-2">
          {configs.length > 0 && (
            <Link
              to={`/projects/${projectId}/summary`}
              className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              Pump schedule
            </Link>
          )}
          {can('projects') && (
            <MoreMenu
              label="More for this job"
              buttonClassName="px-3 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 transition-colors"
              items={[{ label: 'Duplicate job', onClick: () => setCopying(copying ? null : { name: `Copy of ${activeProject.name}`.slice(0, 200), includeQuotes: true }) },
                // The tour's sample project has its own "Remove sample data" on the project list
                ...(activeProject.isDemo ? [] : [
                  activeProject.archivedAt
                    ? { label: 'Restore project', onClick: () => setArchived(false) }
                    : { label: 'Archive project', title: 'Take it out of the project list; everything in it is kept', onClick: () => setArchived(true) },
                  { label: 'Delete project', danger: true, onClick: handleDeleteProject },
                ])]}
            />
          )}
          <button
            onClick={() => navigate(`/projects/${projectId}/select`)}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500 transition-colors"
          >
            Add pump
          </button>
        </div>
      </div>

      {activeProject.archivedAt && (
        <p role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-300">
          <span className="min-w-0">This project is archived. It is out of the project list, and everything in it is kept.</span>
          {can('projects') && <button type="button" onClick={() => setArchived(false)} className="text-blue-400 hover:text-blue-300 underline">Restore</button>}
        </p>
      )}

      {cannotDelete && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-amber-800 bg-amber-950/40 px-3 py-2 text-sm text-amber-300">
          <span className="min-w-0">
            This project cannot be deleted because {activeProject.issuedQuotes!.length === 1 ? 'a quote was' : 'quotes were'} issued from it: {activeProject.issuedQuotes!.join(', ')}.
          </span>
          {!activeProject.archivedAt && <button type="button" onClick={() => setArchived(true)} className="text-blue-400 hover:text-blue-300 underline">Archive it instead</button>}
          <button type="button" onClick={() => setCannotDelete(false)} className="text-zinc-300 hover:text-zinc-100 underline">Close</button>
        </div>
      )}

      {copying && (
        <div className="anim-rise mb-4 p-4 border border-zinc-700 rounded-lg bg-zinc-900 text-sm" data-testid="duplicate-job">
          <h3 className="font-medium text-zinc-200 mb-1">Duplicate this job</h3>
          <p className="text-zinc-400 mb-3">
            Makes a new project with the same certifications and a copy of every pump: duty point, selection, trim and speed,
            materials, motor, drive, baseplate, seal, BOM items and system. Issued revisions, customer links, acceptance and
            discount approvals are not copied.
          </p>
          <label className="block text-xs text-zinc-400 mb-1" htmlFor="duplicate-name">Name of the new project</label>
          <input
            id="duplicate-name"
            value={copying.name}
            maxLength={200}
            onChange={e => setCopying({ ...copying, name: e.target.value })}
            onKeyDown={e => e.key === 'Enter' && handleDuplicateJob()}
            className="w-full sm:max-w-md px-3 py-2 bg-zinc-800 border border-zinc-700 rounded text-zinc-100 focus:outline-none focus:border-blue-500"
            autoFocus
          />
          <label className="mt-3 flex items-start gap-2 text-zinc-300">
            <input
              type="checkbox"
              checked={copying.includeQuotes}
              onChange={e => setCopying({ ...copying, includeQuotes: e.target.checked })}
              className="mt-0.5"
            />
            <span>Copy the quotes as new drafts (customer, terms, discount and quantities)</span>
          </label>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={handleDuplicateJob}
              disabled={copyBusy}
              className="px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50"
            >
              {copyBusy ? 'Duplicating\u2026' : 'Duplicate'}
            </button>
            <button type="button" onClick={() => setCopying(null)} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 rounded hover:bg-zinc-700">
              Cancel
            </button>
          </div>
        </div>
      )}

      <CertificationBar
        projectId={projectId!}
        activeCerts={activeProject.certifications}
      />

      <div className="mt-6 mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium text-zinc-400 mr-auto">
          Pumps ({shown.length === configs.length ? configs.length : `${shown.length} of ${configs.length}`})
        </h3>
        {(configs.length > 4 || pumpQuery || pumpType) && (
          <div role="search" className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="search"
              aria-label="Find a pump"
              placeholder="Find tag, service, model..."
              value={pumpQuery}
              onChange={e => setPumpQuery(e.target.value)}
              className="w-44 px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-100 focus:outline-none focus:border-blue-500"
            />
            {types.length > 1 && (
              <select aria-label="Pump type" value={pumpType} onChange={e => setPumpType(e.target.value)}
                className="px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-200">
                <option value="">All types</option>
                {types.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            )}
            <label className="flex items-center gap-1 text-zinc-500">
              Sort
              <select aria-label="Sort pumps" value={pumpSort} onChange={e => setPumpSort(e.target.value as PumpSort)}
                className="px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-zinc-200">
                {PUMP_SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>

      {configs.length === 0 ? (
        <div className="p-5 border border-zinc-800 rounded-lg bg-zinc-900 text-sm">
          <p className="text-zinc-200 font-medium">No pumps in this project yet.</p>
          <ol className="mt-2 space-y-1 text-zinc-400 list-decimal pl-5">
            <li>Add a pump and enter the duty point: flow, head and NPSH available.</li>
            <li>Pick from the ranked pumps, then choose materials, motor and baseplate.</li>
            <li>Print the data sheet and bill of materials, then gather the pumps into a quote.</li>
          </ol>
          <button
            onClick={() => navigate(`/projects/${projectId}/select`)}
            className="mt-4 px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500"
          >
            Add the first pump
          </button>
        </div>
      ) : (
        <>
        {shown.length === 0 && (
          <p className="text-sm text-zinc-500">
            No pump matches.{' '}
            <button type="button" onClick={() => { setPumpQuery(''); setPumpType(''); }} className="text-blue-400 hover:text-blue-300">Show all pumps</button>
          </p>
        )}
        <div ref={list} className="grid gap-3 lg:grid-cols-2">
          {shown.map((c, i) => {
            const open = `/projects/${projectId}/configure/${c.id}`;
            return (
              <div key={c.id} data-flip={c.id} style={{ '--i': i } as CSSProperties} className="anim-rise p-4 border border-zinc-800 rounded-lg bg-zinc-900 hover:border-zinc-700 transition-colors">
                <div className="flex items-start justify-between gap-3">
                  <Link to={open} className="min-w-0 group">
                    <div className="text-zinc-100 font-medium break-words group-hover:text-white">
                      {c.tagNumber || c.pumpSize.model.modelCode}
                      {c.service && <span className="text-zinc-400 font-normal"> {'\u00B7'} {c.service}</span>}
                    </div>
                    <div className="text-xs text-zinc-400 font-mono break-words mt-0.5">
                      {c.pumpSize.sizeDesignation} {'\u00B7'} {c.pumpSize.model.family.hiTypeCode}
                    </div>
                  </Link>
                  {['valid', 'warning', 'invalid'].includes(c.validationStatus) && <StatusBadge status={c.validationStatus} />}
                </div>
                <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-xs">
                  <Fact label="Duty flow" value={c.dutyFlowM3h != null ? u.fmt(Number(c.dutyFlowM3h), 'flow') : '--'} />
                  <Fact label="Duty head" value={c.dutyHeadM != null ? u.fmt(Number(c.dutyHeadM), 'head') : '--'} />
                  <Fact label="Impeller" value={c.impellerTrimMm ? u.fmt(Number(c.impellerTrimMm), 'length') : '--'} />
                  <Fact label="Motor" value={c.motor ? u.fmt(Number(c.motor.powerKw), 'power', u.system === 'us' ? 0 : 1) : 'Not selected'} />
                </dl>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Link to={open} className="px-3 py-1.5 text-xs font-medium rounded bg-zinc-700 text-zinc-50 hover:bg-zinc-600">
                    Configure
                  </Link>
                  <Link to={`${open}/datasheet`} className="px-3 py-1.5 text-xs font-medium rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                    Data sheet
                  </Link>
                  {c.updatedAt && (
                    <span className="max-sm:hidden text-[11px] text-zinc-500">Updated {new Date(c.updatedAt).toLocaleDateString()}</span>
                  )}
                  <span className="ml-auto">
                    <MoreMenu
                      label={`More for ${c.tagNumber || c.pumpSize.sizeDesignation}`}
                      items={[
                        { label: busyId === c.id ? 'Duplicating\u2026' : 'Duplicate', disabled: busyId === c.id, title: 'Copy this pump with its duty, materials, motor and baseplate', onClick: () => handleDuplicate(c.id) },
                        { label: 'Delete', danger: true, onClick: () => handleDelete(c.id) },
                      ]}
                    />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}

      <QuoteList projectId={projectId!} canCreate={configs.length > 0} />
    </div>
  );
}

type PumpSort = 'listed' | 'tag' | 'type' | 'flow' | 'head' | 'updated' | 'status';
const PUMP_SORTS: { key: PumpSort; label: string }[] = [
  { key: 'listed', label: 'As added' },
  { key: 'tag', label: 'Tag' },
  { key: 'type', label: 'Pump type' },
  { key: 'flow', label: 'Flow' },
  { key: 'head', label: 'Head' },
  { key: 'updated', label: 'Last changed' },
  { key: 'status', label: 'Needs attention first' },
];

type ProjectPump = NonNullable<NonNullable<ReturnType<typeof useProjectStore.getState>['activeProject']>['configurations']>[number];

function filterPumps(list: ProjectPump[], query: string, type: string): ProjectPump[] {
  const q = query.trim().toLowerCase();
  return list.filter(c => {
    if (type && c.pumpSize.model.family.hiTypeCode !== type) return false;
    if (!q) return true;
    return [c.tagNumber, c.service, c.pumpSize.model.modelCode, c.pumpSize.sizeDesignation, c.pumpSize.model.family.hiTypeCode]
      .some(v => v && String(v).toLowerCase().includes(q));
  });
}

const STATUS_ORDER: Record<string, number> = { invalid: 0, warning: 1, pending: 2, valid: 3 };

function sortPumps(list: ProjectPump[], by: PumpSort): ProjectPump[] {
  if (by === 'listed') return list;
  const label = (c: ProjectPump) => (c.tagNumber || c.pumpSize.model.modelCode || '').toString();
  const num = (v: unknown) => (v == null || v === '' ? -Infinity : Number(v));
  const cmp: Record<Exclude<PumpSort, 'listed'>, (a: ProjectPump, b: ProjectPump) => number> = {
    tag: (a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }),
    type: (a, b) => a.pumpSize.model.family.hiTypeCode.localeCompare(b.pumpSize.model.family.hiTypeCode) || label(a).localeCompare(label(b), undefined, { numeric: true }),
    flow: (a, b) => num(b.dutyFlowM3h) - num(a.dutyFlowM3h),
    head: (a, b) => num(b.dutyHeadM) - num(a.dutyHeadM),
    updated: (a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')),
    status: (a, b) => (STATUS_ORDER[a.validationStatus] ?? 2) - (STATUS_ORDER[b.validationStatus] ?? 2),
  };
  return [...list].sort(cmp[by]);
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-mono text-zinc-200">{value}</dd>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    valid: 'bg-green-900/50 text-green-400 border-green-800',
    warning: 'bg-amber-900/50 text-amber-400 border-amber-800',
    invalid: 'bg-red-900/50 text-red-400 border-red-800',
    pending: 'bg-zinc-800 text-zinc-400 border-zinc-700',
  };
  return (
    <span className={`shrink-0 px-2 py-0.5 text-xs rounded border ${colors[status] || colors.pending}`}>
      {{ valid: 'Valid', warning: 'Valid with warnings', invalid: 'Needs attention', pending: 'Not checked' }[status] || status}
    </span>
  );
}
