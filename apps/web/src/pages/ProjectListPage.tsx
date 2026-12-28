import { useReorder } from '../lib/motion';
import { Loading } from '../components/Loading';
import { EmptyState, emptyPrimary } from '../components/EmptyState';
import { GettingStarted } from '../components/GettingStarted';
import { useEffect, useState, type CSSProperties } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { TourButton } from '../components/Tour';
import { useTourStore } from '../stores/tourStore';
import { useAuth } from '../lib/auth';
import { CertificationChoices } from '../components/CertificationBar';
import { confirmDialog } from '../components/ConfirmDialog';
import { useProjectStore } from '../stores/projectStore';
import type { CertificationCode } from '@magnum-opus/shared';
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
      <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
        <h1 className="text-2xl font-bold text-ink">Projects</h1>
        <div className="flex flex-wrap items-center gap-2">
          {!touring && <TourButton>{hasDemo ? 'Take the tour again' : 'Take the tour'}</TourButton>}
          <button
            onClick={() => setShowCreate(true)}
            className="btn btn-primary"
          >
            New project
          </button>
        </div>
      </div>

      {hasDemo && !touring && can('projects') && (
        <p className="mb-5 text-sm text-ink-muted">
          The project marked Demo is sample data from the guided tour.{' '}
          <button type="button" onClick={removeDemo} className="link">Remove sample data</button>
        </p>
      )}

      {!loading && <GettingStarted hasProject={projects.some(p => !p.isDemo)} onNewProject={() => setShowCreate(true)} />}

      {showCreate && (
        <div className="anim-rise card mb-6 p-4 sm:p-5">
          <h2 className="mb-3 text-lg font-semibold text-ink">Create project</h2>
          <label className="field-label" htmlFor="new-project-name">Name</label>
          <input
            id="new-project-name"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder="Project name"
            className="field sm:max-w-md"
            autoFocus
            onKeyDown={e => e.key === 'Enter' && handleCreate()}
          />
          <details className="fold group mt-4">
            <summary className="w-fit cursor-pointer text-sm text-ink-soft max-sm:py-1.5">
              Certifications: {selectedCerts.length ? <span className="font-semibold text-ink">{selectedCerts.join(', ')}</span> : 'none required'}
            </summary>
            <p className="mb-1 mt-2 text-sm text-ink-muted">What every pump of this project must meet. You can change it later.</p>
            <CertificationChoices chosen={selectedCerts} onToggle={toggleCert} />
          </details>
          <div className="mt-5 flex gap-2">
            <button onClick={handleCreate} className="btn btn-primary">Create</button>
            <button onClick={() => setShowCreate(false)} className="btn">Cancel</button>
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
        <div className="grid gap-3">
          {projects.length > 4 && (
            <input
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              aria-label="Search projects"
              placeholder="Search by project name or certification"
              className="field sm:max-w-sm"
            />
          )}
          {allArchived && !showArchived && !q && <p className="text-sm text-ink-muted">Every project is archived.</p>}
          {shown.length === 0 && q && (
            <p className="text-sm text-ink-muted">
              No projects match "{query.trim()}".{' '}
              <button type="button" onClick={() => setQuery('')} className="link">Clear search</button>
            </p>
          )}
          {shown.length > 0 && (
            <div className="card overflow-hidden">
              <div aria-hidden="true" className={`${ROW} hidden border-b border-line py-2 text-xs font-medium text-ink-muted md:grid`}>
                <span>Project</span><span>Certifications</span><span className="text-right">Pumps</span><span className="text-right">Created</span>
              </div>
              <div ref={list} className="divide-y divide-line">
                {shown.map((p, i) => (
                  <button
                    key={p.id}
                    onClick={() => navigate(`/projects/${p.id}`)}
                    data-flip={p.id}
                    style={{ '--i': i } as CSSProperties}
                    className={`anim-rise group ${ROW} w-full py-4 text-left hover:bg-tone/60 focus-visible:-outline-offset-2 active:!scale-100`}
                  >
                    <span className="min-w-0 break-words text-lg font-semibold text-ink group-hover:underline group-hover:decoration-line-strong group-hover:underline-offset-4 max-md:col-span-2">
                      {p.name}
                      {p.isDemo && <>{' '}<span className="tag tag-brand align-middle">Demo</span></>}
                      {p.archivedAt && <>{' '}<span className="tag align-middle">Archived</span></>}
                    </span>
                    <span className={`min-w-0 text-sm text-ink-soft max-md:col-span-2 ${p.certifications.length ? '' : 'max-md:hidden'}`}>
                      {p.certifications.length ? p.certifications.join(', ') : <span className="text-ink-muted">None required</span>}
                    </span>
                    <span className="text-sm tabular-nums text-ink-soft md:text-right">
                      {!p._count ? '' : p._count.configurations === 0 ? 'No pumps' : `${p._count.configurations} ${p._count.configurations === 1 ? 'pump' : 'pumps'}`}
                    </span>
                    <span className="text-right text-sm tabular-nums text-ink-muted">{new Date(p.createdAt).toLocaleDateString()}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          {archived.length > 0 && (
            <button type="button" aria-expanded={showArchived} onClick={() => setShowArchived(s => !s)}
              className="justify-self-start text-sm text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink max-sm:py-2">
              {showArchived ? 'Hide archived projects' : `Show ${archived.length} archived project${archived.length === 1 ? '' : 's'}`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** One line of the list: name, certifications, pumps, date; two lines or three on a phone. */
const ROW = 'grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-1 px-4 sm:px-5 md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_6rem_7rem]';
