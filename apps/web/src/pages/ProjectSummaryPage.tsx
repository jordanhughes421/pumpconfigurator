import { Loading } from '../components/Loading';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useUnits } from '../lib/units';
import { SheetFooter } from '../components/SheetFooter';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetHead } from '../components/Sheet';
import { Breadcrumbs } from '../components/Breadcrumbs';

const STATUS_LABELS: Record<string, string> = {
  valid: 'Valid',
  warning: 'Valid with warnings',
  invalid: 'Needs attention',
  pending: 'Not checked',
};

/**
 * Printable pump schedule for a project: one line per configured pump.
 * The starting point for a quote; pricing is not held in the app yet.
 */
export function ProjectSummaryPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { activeProject, loading, fetchProject } = useProjectStore();
  const u = useUnits();

  useEffect(() => { if (projectId) fetchProject(projectId); }, [projectId, fetchProject]);

  useDocumentTitle(activeProject ? `Pump schedule ${activeProject.name}` : null);

  if (loading || !activeProject || activeProject.id !== projectId) {
    return <Loading>Loading summary...</Loading>;
  }

  // Oldest first so item numbers stay stable as pumps are added.
  const pumps = [...(activeProject.configurations || [])].reverse();
  const open = pumps.filter(p => p.validationStatus !== 'valid' && p.validationStatus !== 'warning').length;
  const today = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  return (
    <div>
      <div className="print:hidden flex flex-wrap items-center gap-3 mb-4">
        <Breadcrumbs className="!mb-0" items={[
          { label: 'Projects', to: '/' },
          { label: activeProject.name, to: `/projects/${projectId}` },
          { label: 'Pump schedule' },
        ]} />
        <button
          type="button"
          onClick={() => window.print()}
          className="btn btn-primary ml-auto"
        >
          Print or save as PDF
        </button>
      </div>

      <article className="datasheet max-w-[1100px]">
        <SheetHead
          kind="Pump schedule"
          title={activeProject.name}
          sub={activeProject.description}
          facts={[
            ['Date', today],
            ['Pumps', String(pumps.length)],
            ['Certifications', activeProject.certifications.length > 0 ? activeProject.certifications.join(', ') : 'None'],
          ]}
        />

        {pumps.length === 0 ? (
          <p className="py-6 text-ink-muted">This project has no pumps yet.</p>
        ) : (
          <>
            {/* Phones: stacked items */}
            <div className="mt-3 divide-y divide-line sm:hidden print:hidden">
              {pumps.map((p, i) => (
                <div key={p.id} className="py-3">
                  <div className="flex justify-between gap-3">
                    <span className="font-semibold break-words">{i + 1}. {p.tagNumber || p.pumpSize.model.modelCode}</span>
                    <span className="shrink-0 text-ink-muted">{STATUS_LABELS[p.validationStatus] || p.validationStatus}</span>
                  </div>
                  {p.service && <div className="text-ink-muted">{p.service}</div>}
                  <div className="text-ink-muted break-words">{p.pumpSize.model.modelCode}, {p.pumpSize.sizeDesignation}, {p.pumpSize.model.family.hiTypeCode}</div>
                  <div className="mt-1">
                    {u.fmt(Number(p.dutyFlowM3h), 'flow')} at {u.fmt(Number(p.dutyHeadM), 'head')}
                    {p.impellerTrimMm ? `, impeller ${u.fmt(Number(p.impellerTrimMm), 'length')}` : ''}
                    {p.speedRpm ? `, ${p.speedRpm} rpm` : ''}
                  </div>
                  <div>Motor: {p.motor ? `${p.motor.modelNumber || ''} (${u.fmt(Number(p.motor.powerKw), 'power', u.system === 'us' ? 0 : 1)})` : 'not selected'}</div>
                </div>
              ))}
            </div>

            {/* Wider screens and print: schedule table */}
            <table className="sheet-table mt-6 hidden sm:table print:mt-3 print:table">
              <thead>
                <tr>
                  <th scope="col">Item</th>
                  <th scope="col">Tag / service</th>
                  <th scope="col">Pump</th>
                  <th scope="col" className="num">Flow<br /><span className="font-normal text-ink-muted">{u.label('flow')}</span></th>
                  <th scope="col" className="num">Head<br /><span className="font-normal text-ink-muted">{u.label('head')}</span></th>
                  <th scope="col" className="num">Impeller<br /><span className="font-normal text-ink-muted">{u.label('length')}</span></th>
                  <th scope="col" className="num">Speed<br /><span className="font-normal text-ink-muted">rpm</span></th>
                  <th scope="col">Motor</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {pumps.map((p, i) => (
                  <tr key={p.id}>
                    <td>{i + 1}</td>
                    <td>
                      <div className="font-semibold">{p.tagNumber || '—'}</div>
                      {p.service && <div className="text-ink-muted">{p.service}</div>}
                    </td>
                    <td>
                      <div className="font-semibold">{p.pumpSize.model.modelCode}</div>
                      <div className="text-ink-muted">{p.pumpSize.sizeDesignation}, {p.pumpSize.model.family.hiTypeCode}</div>
                    </td>
                    <td className="num">{u.num(Number(p.dutyFlowM3h), 'flow')}</td>
                    <td className="num">{u.num(Number(p.dutyHeadM), 'head')}</td>
                    <td className="num">{p.impellerTrimMm ? u.num(Number(p.impellerTrimMm), 'length') : '—'}</td>
                    <td className="num">{p.speedRpm ?? '—'}</td>
                    <td>
                      {p.motor ? (
                        <>
                          <div>{p.motor.modelNumber || '—'}</div>
                          <div className="text-ink-muted">{u.fmt(Number(p.motor.powerKw), 'power', u.system === 'us' ? 0 : 1)}</div>
                        </>
                      ) : <span className="text-ink-muted">Not selected</span>}
                    </td>
                    <td>{STATUS_LABELS[p.validationStatus] || p.validationStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        <SheetFooter document="Pump schedule" reference={activeProject.name}>
          {open > 0
            ? `${open} of ${pumps.length} pumps still need attention before this schedule is final. `
            : pumps.length > 0 ? 'All pumps pass validation. ' : ''}
          Open a pump's data sheet for performance, materials and construction details.
        </SheetFooter>
      </article>
    </div>
  );
}
