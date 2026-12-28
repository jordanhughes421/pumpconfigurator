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
import { EmptyState, emptyPrimary } from '../components/EmptyState';
import { MoreMenu } from '../components/MoreMenu';
import { useUnits } from '../lib/units';
import { useAuth } from '../lib/auth';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { usePersistentState } from '../lib/usePersistentState';

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { activeProject, fetchProject, duplicateProject, updateProject, deleteProject } = useProjectStore();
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

      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <h1 className="min-w-0 break-words text-2xl font-bold text-ink">{activeProject.name}</h1>
        <div className="flex flex-wrap gap-2">
          {configs.length > 0 && (
            <Link
              to={`/projects/${projectId}/summary`}
              className="btn"
            >
              Pump schedule
            </Link>
          )}
          {can('projects') && (
            <MoreMenu
              label="More for this job"
              buttonClassName="btn"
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
            className="btn btn-primary"
          >
            Add pump
          </button>
        </div>
      </div>

      {activeProject.archivedAt && (
        <p role="status" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded bg-tone-strong px-4 py-2.5 text-sm text-ink">
          <span className="min-w-0">This project is archived. It is out of the project list, and everything in it is kept.</span>
          {can('projects') && <button type="button" onClick={() => setArchived(false)} className="link">Restore</button>}
        </p>
      )}

      {cannotDelete && (
        <div role="alert" className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-warn-line bg-warn-soft px-4 py-2.5 text-sm text-warn">
          <span className="min-w-0">
            This project cannot be deleted because {activeProject.issuedQuotes!.length === 1 ? 'a quote was' : 'quotes were'} issued from it: {activeProject.issuedQuotes!.join(', ')}.
          </span>
          {!activeProject.archivedAt && <button type="button" onClick={() => setArchived(true)} className="link">Archive it instead</button>}
          <button type="button" onClick={() => setCannotDelete(false)} className="text-ink-soft underline underline-offset-2 hover:text-ink">Close</button>
        </div>
      )}

      {copying && (
        <div className="anim-rise card my-4 p-4 text-sm sm:p-5" data-testid="duplicate-job">
          <h2 className="mb-1 text-lg font-semibold text-ink">Duplicate this job</h2>
          <p className="mb-4 max-w-3xl text-ink-soft">
            Makes a new project with the same certifications and a copy of every pump with everything chosen on it. Issued revisions, customer links,
            acceptance and discount approvals are not copied.
          </p>
          <label className="field-label" htmlFor="duplicate-name">Name of the new project</label>
          <input
            id="duplicate-name"
            value={copying.name}
            maxLength={200}
            onChange={e => setCopying({ ...copying, name: e.target.value })}
            onKeyDown={e => e.key === 'Enter' && handleDuplicateJob()}
            className="field sm:max-w-md"
            autoFocus
          />
          <label className="mt-3 flex items-start gap-2.5 text-ink">
            <input
              type="checkbox"
              checked={copying.includeQuotes}
              onChange={e => setCopying({ ...copying, includeQuotes: e.target.checked })}
              className="mt-[3px] h-4 w-4 shrink-0"
            />
            <span>Copy the quotes as new drafts (customer, terms, discount and quantities)</span>
          </label>
          <div className="mt-5 flex gap-2">
            <button type="button" onClick={handleDuplicateJob} disabled={copyBusy} className="btn btn-primary">
              {copyBusy ? 'Duplicating\u2026' : 'Duplicate'}
            </button>
            <button type="button" onClick={() => setCopying(null)} className="btn">Cancel</button>
          </div>
        </div>
      )}

      <CertificationBar
        projectId={projectId!}
        activeCerts={activeProject.certifications}
      />

      <div className="mb-3 mt-8 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="mr-auto text-lg font-semibold text-ink">
          Pumps ({shown.length === configs.length ? configs.length : `${shown.length} of ${configs.length}`})
        </h2>
        {(configs.length > 4 || pumpQuery || pumpType) && (
          <div role="search" className="flex flex-wrap items-center gap-2 text-sm max-sm:w-full">
            <input
              type="search"
              aria-label="Find a pump"
              placeholder="Find tag, service, model..."
              value={pumpQuery}
              onChange={e => setPumpQuery(e.target.value)}
              className="field py-1.5 sm:w-56"
            />
            {types.length > 1 && (
              <select aria-label="Pump type" value={pumpType} onChange={e => setPumpType(e.target.value)}
                className="field w-auto py-1.5">
                <option value="">All types</option>
                {types.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            )}
            <label className="flex items-center gap-2 text-ink-soft">
              Sort
              <select aria-label="Sort pumps" value={pumpSort} onChange={e => setPumpSort(e.target.value as PumpSort)}
                className="field w-auto py-1.5">
                {PUMP_SORTS.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </label>
          </div>
        )}
      </div>

      {configs.length === 0 ? (
        <EmptyState
          title="No pumps in this project yet."
          action={<button onClick={() => navigate(`/projects/${projectId}/select`)} className={emptyPrimary}>Add the first pump</button>}
        >
          <ol className="list-decimal space-y-1 pl-5">
            <li>Add a pump and enter the duty point: flow, head and NPSH available.</li>
            <li>Pick from the ranked pumps, then choose materials, motor and baseplate.</li>
            <li>Print the data sheet and bill of materials, then gather the pumps into a quote.</li>
          </ol>
        </EmptyState>
      ) : shown.length === 0 ? (
        <p className="text-sm text-ink-soft">
          No pump matches.{' '}
          <button type="button" onClick={() => { setPumpQuery(''); setPumpType(''); }} className="link">Show all pumps</button>
        </p>
      ) : (
        <div className="card">
          <div aria-hidden="true" className={`${ROW} hidden border-b border-line py-2 text-xs font-medium text-ink-muted lg:grid`}>
            <span>Pump</span>
            <span className="text-right">Duty flow</span>
            <span className="text-right">Duty head</span>
            <span className="text-right">Impeller</span>
            <span className="text-right">Motor</span>
            <span className="pl-3">Checks</span>
          </div>
          <div ref={list} className="divide-y divide-line">
            {shown.map((c, i) => {
              const open = `/projects/${projectId}/configure/${c.id}`;
              return (
                <div key={c.id} data-flip={c.id} style={{ '--i': i } as CSSProperties} className={`anim-rise ${ROW} py-4`}>
                  <Link to={open} className="group min-w-0 break-words">
                    <span className="text-base font-semibold text-ink group-hover:underline group-hover:underline-offset-4">{c.tagNumber || c.pumpSize.model.modelCode}</span>
                    {c.service && <span className="block text-sm text-ink">{c.service}</span>}
                    <span className="block text-xs text-ink-muted">{c.pumpSize.model.family.hiTypeCode}, {c.pumpSize.sizeDesignation}</span>
                  </Link>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4 lg:contents">
                    <Fact label="Duty flow" value={c.dutyFlowM3h != null ? u.fmt(Number(c.dutyFlowM3h), 'flow') : '--'} />
                    <Fact label="Duty head" value={c.dutyHeadM != null ? u.fmt(Number(c.dutyHeadM), 'head') : '--'} />
                    <Fact label="Impeller" value={c.impellerTrimMm ? u.fmt(Number(c.impellerTrimMm), 'length') : '--'} />
                    <Fact label="Motor" value={c.motor ? u.fmt(Number(c.motor.powerKw), 'power', u.system === 'us' ? 0 : 1) : 'Not selected'} />
                  </dl>
                  <div className="lg:pl-3">
                    <Status status={c.validationStatus} />
                    {c.updatedAt && <p className="text-xs text-ink-muted">Changed {new Date(c.updatedAt).toLocaleDateString()}</p>}
                  </div>
                  <div className="flex items-center gap-2 lg:justify-end">
                    <Link to={open} className="btn max-lg:flex-1 max-lg:sm:flex-none">Configure</Link>
                    <MoreMenu
                      label={`More for ${c.tagNumber || c.pumpSize.sizeDesignation}`}
                      buttonClassName="btn px-3"
                      items={[
                        { label: 'Data sheet', to: `${open}/datasheet` },
                        { label: busyId === c.id ? 'Duplicating\u2026' : 'Duplicate', disabled: busyId === c.id, title: 'Copy this pump with its duty, materials, motor and baseplate', onClick: () => handleDuplicate(c.id) },
                        { label: 'Delete', danger: true, onClick: () => handleDelete(c.id) },
                      ]}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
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

/** One pump: a line of aligned columns, or stacked on a phone and tablet. The header uses the same columns. */
const ROW = 'grid gap-x-4 gap-y-3 px-4 sm:px-5 lg:items-center lg:grid-cols-[minmax(0,1fr)_6.5rem_5.5rem_5.5rem_6.5rem_11rem_10rem]';

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="lg:text-right">
      <dt className="text-xs text-ink-muted lg:sr-only">{label}</dt>
      <dd className="tabular-nums text-ink">{value}</dd>
    </div>
  );
}

/** What the last check of the pump said; nothing while it was never checked. */
function Status({ status }: { status: string }) {
  const s = { valid: ['text-ok', 'Valid'], warning: ['text-warn', 'Valid with warnings'], invalid: ['text-bad', 'Needs attention'] }[status];
  return s ? <p className={`text-sm font-medium ${s[0]}`}>{s[1]}</p> : null;
}
