import { Loading } from '../components/Loading';
import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { useProjectStore } from '../stores/projectStore';
import { useUnits } from '../lib/units';
import { SheetFooter } from '../components/SheetFooter';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import { SheetBrand } from '../components/SheetBrand';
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
  const th = 'text-left font-semibold px-2 py-1.5 border-b-2 border-zinc-900 align-bottom';
  const td = 'px-2 py-1.5 border-b border-zinc-200 align-top';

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
          className="ml-auto px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded hover:bg-blue-500"
        >
          Print or save as PDF
        </button>
      </div>

      <article className="mx-auto max-w-[1000px] bg-white text-zinc-900 rounded-lg print:rounded-none p-5 sm:p-8 print:p-0 text-[13px] leading-snug">
        <SheetBrand />
        <header className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-zinc-900 pb-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-zinc-500">Pump schedule</p>
            <h1 className="text-xl font-semibold break-words">{activeProject.name}</h1>
            {activeProject.description && <p className="text-zinc-600 break-words">{activeProject.description}</p>}
          </div>
          <dl className="text-right text-[12px]">
            <div className="flex justify-end gap-2"><dt className="text-zinc-500">Date</dt><dd className="font-medium">{today}</dd></div>
            <div className="flex justify-end gap-2"><dt className="text-zinc-500">Pumps</dt><dd className="font-medium">{pumps.length}</dd></div>
            <div className="flex justify-end gap-2">
              <dt className="text-zinc-500">Certifications</dt>
              <dd className="font-medium">{activeProject.certifications.length > 0 ? activeProject.certifications.join(', ') : 'None'}</dd>
            </div>
          </dl>
        </header>

        {pumps.length === 0 ? (
          <p className="py-6 text-zinc-500">This project has no pumps yet.</p>
        ) : (
          <>
            {/* Phones: stacked items */}
            <div className="sm:hidden print:hidden divide-y divide-zinc-200">
              {pumps.map((p, i) => (
                <div key={p.id} className="py-3">
                  <div className="flex justify-between gap-3">
                    <span className="font-semibold break-words">{i + 1}. {p.tagNumber || p.pumpSize.model.modelCode}</span>
                    <span className="shrink-0 text-zinc-600">{STATUS_LABELS[p.validationStatus] || p.validationStatus}</span>
                  </div>
                  {p.service && <div className="text-zinc-600">{p.service}</div>}
                  <div className="text-zinc-600 break-words">{p.pumpSize.model.modelCode} {'·'} {p.pumpSize.sizeDesignation} {'·'} {p.pumpSize.model.family.hiTypeCode}</div>
                  <div className="mt-1">
                    {u.fmt(Number(p.dutyFlowM3h), 'flow')} at {u.fmt(Number(p.dutyHeadM), 'head')}
                    {p.impellerTrimMm ? ` · impeller ${u.fmt(Number(p.impellerTrimMm), 'length')}` : ''}
                    {p.speedRpm ? ` · ${p.speedRpm} rpm` : ''}
                  </div>
                  <div>Motor: {p.motor ? `${p.motor.modelNumber || ''} (${u.fmt(Number(p.motor.powerKw), 'power', u.system === 'us' ? 0 : 1)})` : 'not selected'}</div>
                </div>
              ))}
            </div>

            {/* Wider screens and print: schedule table */}
            <table className="hidden sm:table print:table w-full mt-4 border-collapse">
              <thead>
                <tr>
                  <th className={th}>Item</th>
                  <th className={th}>Tag / service</th>
                  <th className={th}>Pump</th>
                  <th className={`${th} text-right`}>Flow<br /><span className="font-normal text-zinc-500">{u.label('flow')}</span></th>
                  <th className={`${th} text-right`}>Head<br /><span className="font-normal text-zinc-500">{u.label('head')}</span></th>
                  <th className={`${th} text-right`}>Impeller<br /><span className="font-normal text-zinc-500">{u.label('length')}</span></th>
                  <th className={`${th} text-right`}>Speed<br /><span className="font-normal text-zinc-500">rpm</span></th>
                  <th className={th}>Motor</th>
                  <th className={th}>Status</th>
                </tr>
              </thead>
              <tbody>
                {pumps.map((p, i) => (
                  <tr key={p.id} className="break-inside-avoid">
                    <td className={td}>{i + 1}</td>
                    <td className={td}>
                      <div className="font-medium">{p.tagNumber || '—'}</div>
                      {p.service && <div className="text-zinc-600">{p.service}</div>}
                    </td>
                    <td className={td}>
                      <div className="font-medium">{p.pumpSize.model.modelCode}</div>
                      <div className="text-zinc-600">{p.pumpSize.sizeDesignation} {'·'} {p.pumpSize.model.family.hiTypeCode}</div>
                    </td>
                    <td className={`${td} text-right`}>{u.num(Number(p.dutyFlowM3h), 'flow')}</td>
                    <td className={`${td} text-right`}>{u.num(Number(p.dutyHeadM), 'head')}</td>
                    <td className={`${td} text-right`}>{p.impellerTrimMm ? u.num(Number(p.impellerTrimMm), 'length') : '—'}</td>
                    <td className={`${td} text-right`}>{p.speedRpm ?? '—'}</td>
                    <td className={td}>
                      {p.motor ? (
                        <>
                          <div>{p.motor.modelNumber || '—'}</div>
                          <div className="text-zinc-600">{u.fmt(Number(p.motor.powerKw), 'power', u.system === 'us' ? 0 : 1)}</div>
                        </>
                      ) : <span className="text-zinc-500">Not selected</span>}
                    </td>
                    <td className={td}>{STATUS_LABELS[p.validationStatus] || p.validationStatus}</td>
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
