import { Loading } from '../components/Loading';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useGeometryStore } from '../stores/geometryStore';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function GeometryDashboard() {
  const { modelSummaries, loading, fetchModelSummaries } = useGeometryStore();
  useDocumentTitle('Geometry');

  useEffect(() => { fetchModelSummaries(); }, [fetchModelSummaries]);

  if (loading && modelSummaries.length === 0) {
    return <Loading>Loading geometry data...</Loading>;
  }

  const withGeometry = modelSummaries.filter(m => m.impellerCount > 0 || m.voluteCount > 0);
  const withoutGeometry = modelSummaries.filter(m => m.impellerCount === 0 && m.voluteCount === 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-ink">Geometry Dashboard</h1>
          <p className="text-sm text-ink-muted mt-1">Impeller & volute geometry data, modifications, and correlations</p>
        </div>
        <div className="flex flex-wrap gap-2">
        <Link
          to="/geometry/similar"
          className="px-4 py-2 border border-line-strong text-ink-soft text-sm font-medium rounded hover:border-ink-muted transition-colors"
        >
          Find a similar design
        </Link>
        <Link
          to="/geometry/correlations"
          className="px-4 py-2 bg-brand text-white text-sm font-medium rounded hover:bg-brand-dark transition-colors"
        >
          Correlation Analysis
        </Link>
        </div>
      </div>

      {modelSummaries.length === 0 ? (
        <p className="text-ink-muted text-sm">No pump models found.</p>
      ) : (
        <>
          {/* Models with geometry */}
          {withGeometry.length > 0 && (
            <section>
              <h3 className="text-sm font-medium text-ink-soft mb-3">Models with Geometry Data ({withGeometry.length})</h3>
              <div className="grid gap-4">
                {withGeometry.map((m, i) => (
                  <Link
                    key={m.id}
                    to={`/geometry/models/${m.id}`}
                    style={{ '--i': i } as React.CSSProperties}
                    className="anim-rise lift block p-5 border border-line rounded-lg bg-white hover:border-ink-muted"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-medium text-ink">
                          {m.modelCode}
                          {m.scaledFromModelId && <span className="ml-2 align-middle text-xs font-normal px-1.5 py-0.5 rounded bg-brand-soft text-brand border border-brand-line">Scaled</span>}
                        </h3>
                        <p className="text-sm text-ink-muted mt-0.5">
                          {m.familyName} <span className="text-ink-muted">|</span> {m.hiTypeCode}
                        </p>
                      </div>
                      <div className="flex gap-6 text-center">
                        <Stat label="Impellers" value={m.impellerCount} />
                        <Stat label="Volutes" value={m.voluteCount} />
                        <Stat label="Tests" value={m.testResultCount} />
                        <Stat label="Mods" value={m.modificationCount} />
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Models without geometry — add data */}
          {withoutGeometry.length > 0 && (
            <section>
              <h3 className="text-sm font-medium text-ink-muted mb-3">Other Models — Add Geometry Data</h3>
              <div className="grid gap-2">
                {withoutGeometry.map(m => (
                  <Link
                    key={m.id}
                    to={`/geometry/models/${m.id}`}
                    className="flex flex-wrap items-center justify-between gap-2 p-4 border border-line rounded-lg bg-white/50 hover:border-ink-muted transition-colors"
                  >
                    <div>
                      <span className="text-sm font-medium text-ink-soft">{m.modelCode}</span>
                      {m.scaledFromModelId && <span className="ml-2 text-xs px-1.5 py-0.5 rounded bg-brand-soft text-brand border border-brand-line">Scaled</span>}
                      <span className="text-xs text-ink-muted ml-2">{m.familyName} | {m.hiTypeCode}</span>
                    </div>
                    <span className="text-xs text-ink-muted">No geometry data yet</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-lg tabular-nums text-ink">{value}</div>
      <div className="text-xs text-ink-muted">{label}</div>
    </div>
  );
}
