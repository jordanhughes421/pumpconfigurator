import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useConfigurationStore } from '../stores/configurationStore';
import { QuoteList } from '../components/QuoteList';
import { CertificationBar } from '../components/CertificationBar';
import { confirmDialog } from '../components/ConfirmDialog';
import { useUnits } from '../lib/units';
import { useAuth } from '../lib/auth';

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { activeProject, loading, fetchProject, duplicateProject } = useProjectStore();
  const { can } = useAuth();
  const [copying, setCopying] = useState<{ name: string; includeQuotes: boolean } | null>(null);
  const [copyBusy, setCopyBusy] = useState(false);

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

  const handleDelete = async (e: React.MouseEvent, configId: string) => {
    e.stopPropagation();
    if (!(await confirmDialog('Delete this configuration?'))) return;
    await deleteConfiguration(configId);
    if (projectId) fetchProject(projectId);
  };

  useEffect(() => {
    if (projectId) fetchProject(projectId);
  }, [projectId, fetchProject]);

  if (!activeProject || activeProject.id !== projectId) {
    return <p className="text-zinc-500 text-sm">Loading project...</p>;
  }

  const configs = activeProject.configurations || [];

  return (
    <div>
      <div className="flex items-center gap-2 text-sm text-zinc-500 mb-4">
        <Link to="/" className="hover:text-zinc-300">Projects</Link>
        <span>/</span>
        <span className="text-zinc-100">{activeProject.name}</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <h2 className="text-xl font-semibold text-zinc-100">{activeProject.name}</h2>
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
            <button
              type="button"
              onClick={() => setCopying(copying ? null : { name: `Copy of ${activeProject.name}`.slice(0, 200), includeQuotes: true })}
              className="px-4 py-2 text-sm font-medium rounded border border-zinc-700 text-zinc-200 hover:bg-zinc-800 transition-colors"
            >
              Duplicate job
            </button>
          )}
          <button
            onClick={() => navigate(`/projects/${projectId}/select`)}
            className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500 transition-colors"
          >
            Add pump
          </button>
        </div>
      </div>

      {copying && (
        <div className="mb-4 p-4 border border-zinc-700 rounded-lg bg-zinc-900 text-sm" data-testid="duplicate-job">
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

      <h3 className="text-sm font-medium text-zinc-400 mt-6 mb-3">Pumps ({configs.length})</h3>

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
        <div className="grid gap-3 lg:grid-cols-2">
          {configs.map(c => {
            const open = `/projects/${projectId}/configure/${c.id}`;
            return (
              <div key={c.id} className="p-4 border border-zinc-800 rounded-lg bg-zinc-900 hover:border-zinc-700 transition-colors">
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
                  <StatusBadge status={c.validationStatus} />
                </div>
                <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 text-xs">
                  <Fact label="Duty flow" value={c.dutyFlowM3h != null ? u.fmt(Number(c.dutyFlowM3h), 'flow') : '--'} />
                  <Fact label="Duty head" value={c.dutyHeadM != null ? u.fmt(Number(c.dutyHeadM), 'head') : '--'} />
                  <Fact label="Impeller" value={c.impellerTrimMm ? u.fmt(Number(c.impellerTrimMm), 'length') : '--'} />
                  <Fact label="Motor" value={c.motor ? u.fmt(Number(c.motor.powerKw), 'power', u.system === 'us' ? 0 : 1) : 'Not selected'} />
                </dl>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Link to={open} className="px-3 py-1.5 text-xs font-medium rounded bg-blue-600 text-white hover:bg-blue-500">
                    Configure
                  </Link>
                  <Link to={`${open}/datasheet`} className="px-3 py-1.5 text-xs font-medium rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800">
                    Data sheet
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDuplicate(c.id)}
                    disabled={busyId === c.id}
                    title="Copy this pump with its duty, materials, motor and baseplate"
                    className="px-3 py-1.5 text-xs font-medium rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
                  >
                    {busyId === c.id ? 'Duplicating\u2026' : 'Duplicate'}
                  </button>
                  {c.updatedAt && (
                    <span className="text-[11px] text-zinc-500">Updated {new Date(c.updatedAt).toLocaleDateString()}</span>
                  )}
                  <button
                    onClick={e => handleDelete(e, c.id)}
                    className="ml-auto px-2.5 py-1.5 text-xs rounded bg-zinc-800 text-red-400 hover:text-red-300"
                  >
                    Delete
                  </button>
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
