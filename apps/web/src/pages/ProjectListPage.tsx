import { useReorder } from '../lib/motion';
import { Loading } from '../components/Loading';
import { EmptyState, emptyPrimary } from '../components/EmptyState';
import { GettingStarted } from '../components/GettingStarted';
import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { TourButton } from '../components/Tour';
import { useTourStore } from '../stores/tourStore';
import { useAuth } from '../lib/auth';
import { confirmDialog } from '../components/ConfirmDialog';
import { useProjectStore } from '../stores/projectStore';
import { CERTIFICATION_CODES, type CertificationCode } from '@magnum-opus/shared';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function ProjectListPage() {
  const { projects, loading, fetchProjects, createProject } = useProjectStore();
  useDocumentTitle('Projects');
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [selectedCerts, setSelectedCerts] = useState<CertificationCode[]>([]);
  const [query, setQuery] = useState('');
  const [showArchived, setShowArchived] = useState(false);

  // The list changes when the tour builds or removes its sample project
  const touring = useTourStore(s => s.demo !== null);
  useEffect(() => { fetchProjects(); }, [fetchProjects, touring]);

  // A link ending in ?tour=1 starts the tour, so it can be sent to someone
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const wantsTour = params.get('tour') === '1';
  useEffect(() => {
    if (!wantsTour) return;
    setParams({}, { replace: true });
    if (can('projects')) useTourStore.getState().start().catch(() => { /* the failed request has already said why */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsTour]);

  const hasDemo = projects.some(p => p.isDemo);
  const removeDemo = async () => {
    if (!(await confirmDialog('Remove the sample project, its pumps, its quote and its customer link? Your own data is not touched.', 'Remove sample data'))) return;
    try {
      await useTourStore.getState().removeData();
      await fetchProjects();
    } catch { /* the failed request has already said why */ }
  };

  const handleCreate = async () => {
    if (!name.trim()) return;
    const project = await createProject(name.trim(), selectedCerts);
    setShowCreate(false);
    setName('');
    setSelectedCerts([]);
    navigate(`/projects/${project.id}`);
  };

  const toggleCert = (code: CertificationCode) => {
    setSelectedCerts(prev =>
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]
    );
  };

  const q = query.trim().toLowerCase();
  const matching = q
    ? projects.filter(p => p.name.toLowerCase().includes(q) || p.certifications.some(c => c.toLowerCase().includes(q)))
    : projects;
  // Archived projects stay out of the list until asked for, and then come last
  const archived = matching.filter(p => p.archivedAt);
  const active = matching.filter(p => !p.archivedAt);
  const shown = showArchived ? [...active, ...archived] : active;
  const allArchived = projects.length > 0 && projects.every(p => p.archivedAt);
  const list = useReorder<HTMLDivElement>(shown.map(p => p.id).join());

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
        <h1 className="text-xl font-semibold text-ink">Projects</h1>
        <div className="flex flex-wrap items-center gap-2">
          {!touring && <TourButton>{hasDemo ? 'Take the tour again' : 'Take the tour'}</TourButton>}
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-brand text-white text-sm font-medium rounded hover:bg-brand-dark transition-colors"
          >
            New project
          </button>
        </div>
      </div>

      {hasDemo && !touring && can('projects') && (
        <p className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded border border-line bg-white px-3 py-2 text-sm text-ink-muted">
          <span className="min-w-0">The project marked Demo is sample data from the guided tour.</span>
          <button type="button" onClick={removeDemo} className="text-brand hover:text-brand-dark underline">Remove sample data</button>
        </p>
      )}

      {!loading && <GettingStarted hasProject={projects.some(p => !p.isDemo)} onNewProject={() => setShowCreate(true)} />}

      {showCreate && (
        <div className="anim-rise mb-6 p-4 border border-line-strong rounded-lg bg-white">
          <h3 className="text-sm font-medium text-ink-soft mb-3">Create project</h3>
          <input
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Project name"
            className="w-full px-3 py-2 bg-white border border-line-strong rounded text-sm text-ink mb-3 focus:outline-none focus:border-brand"
            autoFocus
            onKeyDown={e => e.key === 'Enter' && handleCreate()}
          />
          <div className="mb-3">
            <label className="text-xs text-ink-muted mb-1 block">Certifications</label>
            <div className="flex flex-wrap gap-2">
              {CERTIFICATION_CODES.map(code => (
                <button
                  key={code}
                  onClick={() => toggleCert(code)}
                  className={`px-2 py-1 text-xs rounded border transition-colors ${
                    selectedCerts.includes(code)
                      ? 'bg-brand border-brand text-white'
                      : 'bg-tone border-line-strong text-ink-muted hover:border-ink-muted'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <button onClick={handleCreate} className="px-3 py-1.5 bg-brand text-white text-sm rounded hover:bg-brand-dark">Create</button>
            <button onClick={() => setShowCreate(false)} className="px-3 py-1.5 bg-tone text-ink-soft text-sm rounded hover:bg-tone-strong">Cancel</button>
          </div>
        </div>
      )}

      {loading ? (
        <Loading>Loading projects...</Loading>
      ) : projects.length === 0 ? (
        <EmptyState
          title="No projects yet."
          action={<button onClick={() => setShowCreate(true)} className={emptyPrimary}>Create the first project</button>}
        >
          <p>A project groups the pumps for one job and holds the certifications every pump in it must meet.</p>
          <p>New here? The tour above walks a sample job from duty point to an accepted quote in about two minutes.</p>
        </EmptyState>
      ) : (
        <div ref={list} className="grid gap-3">
          {projects.length > 4 && (
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              aria-label="Search projects"
              placeholder="Search by project name or certification"
              className="w-full sm:max-w-sm px-3 py-2 bg-white border border-line-strong rounded text-sm text-ink focus:outline-none focus:border-brand"
            />
          )}
          {allArchived && !showArchived && !q && <p className="text-sm text-ink-muted">Every project is archived.</p>}
          {shown.length === 0 && q && (
            <p className="text-sm text-ink-muted">
              No projects match "{query.trim()}".{' '}
              <button type="button" onClick={() => setQuery('')} className="text-brand hover:text-brand-dark">Clear search</button>
            </p>
          )}
          {shown.map((p, i) => (
            <button
              key={p.id}
              onClick={() => navigate(`/projects/${p.id}`)}
              data-flip={p.id}
              style={{ '--i': i } as CSSProperties}
              className="anim-rise lift text-left p-4 border border-line rounded-lg bg-white hover:border-ink-muted"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-ink">
                  {p.name}
                  {p.isDemo && <span className="ml-2 align-middle px-1.5 py-0.5 text-xs rounded bg-brand-soft text-brand">Demo</span>}
                  {p.archivedAt && <span className="ml-2 align-middle px-1.5 py-0.5 text-xs rounded bg-tone text-ink-muted">Archived</span>}
                </span>
                <span className="text-xs text-ink-muted">
                  {p._count ? `${p._count.configurations} ${p._count.configurations === 1 ? 'pump' : 'pumps'} \u00B7 ` : ''}
                  {new Date(p.createdAt).toLocaleDateString()}
                </span>
              </div>
              {p.certifications.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {p.certifications.map(c => (
                    <span key={c} className="px-1.5 py-0.5 text-xs bg-tone text-ink-muted rounded">
                      {c}
                    </span>
                  ))}
                </div>
              )}
            </button>
          ))}
          {archived.length > 0 && (
            <button type="button" aria-expanded={showArchived} onClick={() => setShowArchived(s => !s)}
              className="justify-self-start text-sm text-ink-muted hover:text-ink-soft underline underline-offset-2">
              {showArchived ? 'Hide archived projects' : `Show ${archived.length} archived project${archived.length === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
