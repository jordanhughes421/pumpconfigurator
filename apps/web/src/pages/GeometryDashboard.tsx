import { Loading } from '../components/Loading';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Fold } from '../components/Fold';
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

  const type = (m: (typeof modelSummaries)[number]) => `${m.familyName}, ${m.hiTypeCode}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">Geometry Dashboard</h1>
          <p className="mt-1 text-sm text-ink-muted">Impellers and volutes, their shop modifications and test results</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/geometry/correlations" className="btn">Correlation Analysis</Link>
          <Link to="/geometry/similar" className="btn btn-primary">Find a similar design</Link>
        </div>
      </div>

      {modelSummaries.length === 0 ? (
        <p className="text-sm text-ink-muted">No pump models found.</p>
      ) : (
        <>
          {withGeometry.length > 0 && (
            <section className="card px-4 py-4 sm:px-5">
              <h2 className="mb-2 text-base font-semibold text-ink">Models with geometry data ({withGeometry.length})</h2>
              <table role="table" className="stack-table w-full text-sm">
                <thead>
                  <tr className="border-b border-line-strong text-left text-xs text-ink-muted">
                    <th className="py-2 pr-4 font-normal">Model</th>
                    <th className="px-4 py-2 text-right font-normal">Impellers</th>
                    <th className="px-4 py-2 text-right font-normal">Volutes</th>
                    <th className="px-4 py-2 text-right font-normal">Tests</th>
                    <th className="py-2 pl-4 text-right font-normal">Modifications</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="divide-y divide-line">
                  {withGeometry.map((m, i) => (
                    <tr key={m.id} role="row" style={{ '--i': i } as React.CSSProperties} className="anim-rise">
                      <td role="cell" className="py-3 pr-4">
                        <Link to={`/geometry/models/${m.id}`} className="link text-base font-semibold">{m.modelCode}</Link>
                        <span className="mt-0.5 block text-sm text-ink-muted">{type(m)}{m.scaledFromModelId && ', scaled design'}</span>
                      </td>
                      <td role="cell" data-label="Impellers" className="px-4 py-3 text-right text-ink">{m.impellerCount}</td>
                      <td role="cell" data-label="Volutes" className="px-4 py-3 text-right text-ink">{m.voluteCount}</td>
                      <td role="cell" data-label="Tests" className="px-4 py-3 text-right text-ink">{m.testResultCount}</td>
                      <td role="cell" data-label="Modifications" className="py-3 pl-4 text-right text-ink">{m.modificationCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {withoutGeometry.length > 0 && (
            <Fold title="Other models" note={`${withoutGeometry.length} without geometry data yet. Open one to add its impeller and volute.`} open={withGeometry.length === 0 ? true : undefined}>
              <ul className="gap-x-10 md:columns-2">
                {withoutGeometry.map(m => (
                  <li key={m.id} className="break-inside-avoid border-t border-line">
                    <Link to={`/geometry/models/${m.id}`} className="group/row block py-2">
                      <span className="text-sm font-medium text-ink group-hover/row:text-brand group-hover/row:underline">{m.modelCode}</span>
                      <span className="block text-xs text-ink-muted">{type(m)}{m.scaledFromModelId && ', scaled design'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Fold>
          )}
        </>
      )}
    </div>
  );
}
