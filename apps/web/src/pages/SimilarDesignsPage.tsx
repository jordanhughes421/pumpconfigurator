import { Loading } from '../components/Loading';
import { useEffect, useMemo, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { Link, useSearchParams } from 'react-router-dom';
import { NQ_TO_NS_US, headPerStage, rankSimilarDesigns, type SimilarMatch, type SizeDesign } from '@magnum-opus/shared';
import { apiGet } from '../lib/api';
import { useUnits } from '../lib/units';
import { UnitInput } from '../components/UnitInput';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const INPUT = 'w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500';
const LABEL = 'text-xs text-zinc-400 mb-1 block';

const FIT: Record<SimilarMatch<Row>['fit'], { label: string; cls: string; help: string }> = {
  as_is: { label: 'Fits by trim', cls: 'bg-emerald-950 text-emerald-300 border-emerald-900', help: 'The existing casting meets the duty with an impeller trim.' },
  scale: { label: 'Fits by scaling', cls: 'bg-blue-950 text-blue-300 border-blue-900', help: 'Scaled to the size shown, best efficiency lands near the duty.' },
  poor: { label: 'Different shape', cls: 'bg-zinc-800 text-zinc-400 border-zinc-700', help: 'Its specific speed is too far from the duty: scaled to the head, best efficiency is well away from the duty flow.' },
};

type Row = SizeDesign & { stageCounts: number[] };

/** A multistage model lists one size per stage count with the same stage hydraulics: show it once. */
function oneRowPerHydraulic(designs: SizeDesign[]): Row[] {
  const rows = new Map<string, Row>();
  for (const d of designs) {
    const key = [d.modelId, d.speedRpm, d.d2Mm, d.qBepM3h.toFixed(1), d.hBepM.toFixed(1)].join('|');
    const row = rows.get(key);
    if (row) row.stageCounts.push(d.stages);
    else rows.set(key, { ...d, stageCounts: [d.stages] });
  }
  return Array.from(rows.values());
}

/**
 * Finds the existing designs closest to a new duty. Each catalog size is
 * compared on specific speed, then sized onto the duty head by the similarity
 * laws, which shows where its best efficiency flow would land.
 */
export function SimilarDesignsPage() {
  useDocumentTitle('Similar designs');
  const u = useUnits();
  const [params, setParams] = useSearchParams();
  const [designs, setDesigns] = useState<SizeDesign[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showPoor, setShowPoor] = useState(false);

  // The duty lives in the address so that coming back from a design keeps it
  const flow = params.get('flow') ?? '';
  const head = params.get('head') ?? '';
  const speed = params.get('speed') ?? '1750';
  const stages = params.get('stages') ?? '1';
  const type = params.get('type') ?? '';
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value === '') next.delete(key); else next.set(key, value);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    apiGet<SizeDesign[]>('/api/geometry/designs').then(setDesigns).catch(e => setError(e.message));
  }, []);

  const types = useMemo(() => Array.from(new Set((designs ?? []).map(d => d.hiTypeCode))).sort(), [designs]);
  const nStages = Math.max(1, Math.round(Number(stages)) || 1);
  const ready = Number(flow) > 0 && Number(head) > 0 && Number(speed) > 0;
  const stageHead = headPerStage(Number(head), nStages);

  const matches = useMemo(() => {
    if (!designs || !ready) return [];
    const pool = type ? designs.filter(d => d.hiTypeCode === type) : designs;
    return rankSimilarDesigns(oneRowPerHydraulic(pool), { flowM3h: Number(flow), headM: stageHead, speedRpm: Number(speed) });
  }, [designs, ready, type, flow, stageHead, speed]);

  const good = matches.filter(m => m.fit !== 'poor');
  const shown = showPoor ? matches : good;
  const targetNq = ready ? (Number(speed) * Math.sqrt(Number(flow) / 3600)) / Math.pow(stageHead, 0.75) : null;

  if (error) return <p className="text-red-400 text-sm">{error}</p>;

  return (
    <div className="space-y-6">
      <Breadcrumbs className="!-mb-3" items={[{ label: 'Geometry', to: '/geometry' }, { label: 'Find a similar design' }]} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold text-zinc-100">Find a similar design</h1>
      </div>
      <p className="text-sm text-zinc-400 max-w-3xl">
        Enter a new duty to see which existing designs are the best starting point. A design with the same specific speed
        can be trimmed or scaled onto the duty and keep its efficiency. The list is ranked by how close best efficiency
        lands to the duty flow once the design is sized to the head.
      </p>

      <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 items-end">
          <UnitInput label="Flow" q="flow" value={flow} onChange={v => set('flow', v)} />
          <UnitInput label="Head" q="head" value={head} onChange={v => set('head', v)} />
          <label className="block">
            <span className={LABEL}>Speed (rpm)</span>
            <input type="number" inputMode="numeric" step="1" min="1" value={speed} onChange={e => set('speed', e.target.value)} className={INPUT} />
          </label>
          <label className="block">
            <span className={LABEL}>Stages</span>
            <input type="number" inputMode="numeric" step="1" min="1" value={stages} onChange={e => set('stages', e.target.value)} className={INPUT} />
          </label>
          <label className="block">
            <span className={LABEL}>Pump type</span>
            <select value={type} onChange={e => set('type', e.target.value)} className={INPUT}>
              <option value="">All types</option>
              {types.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
        </div>
        {targetNq != null && (
          <p className="text-xs text-zinc-500 mt-3">
            The duty has a specific speed of nq {targetNq.toFixed(1)} (US {Math.round(targetNq * NQ_TO_NS_US)})
            {nStages > 1 && <> at {u.fmt(stageHead, 'head')} per stage</>}. A double suction design is compared on half the flow per eye.
          </p>
        )}
      </div>

      {!designs ? (
        <Loading>Loading designs...</Loading>
      ) : !ready ? (
        <p className="text-zinc-500 text-sm">Enter the flow, head and speed of the duty. {designs.length} sizes will be compared.</p>
      ) : (
        <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-zinc-300">
              {good.length === 0 ? 'No close match' : `${good.length} close ${good.length === 1 ? 'match' : 'matches'}`}
              <span className="text-zinc-500 font-normal"> of {matches.length} designs compared</span>
            </h3>
            <label className="flex items-center gap-2 text-xs text-zinc-400">
              <input type="checkbox" checked={showPoor} onChange={e => setShowPoor(e.target.checked)} />
              Show designs of a different shape
            </label>
          </div>
          {good.length === 0 && !showPoor && (
            <p className="text-sm text-zinc-400">
              No existing design has a specific speed near this duty. Try another speed or number of stages, or show the designs of a different shape to see the nearest.
            </p>
          )}
          {shown.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-zinc-500 text-left">
                    <th className="font-normal py-1 pr-3">Design</th>
                    <th className="font-normal py-1 px-3">Fit</th>
                    <th className="font-normal py-1 px-3 text-right">nq</th>
                    <th className="font-normal py-1 px-3 text-right">Size factor</th>
                    <th className="font-normal py-1 px-3 text-right">Impeller ({u.label('length')})</th>
                    <th className="font-normal py-1 px-3 text-right">Best efficiency flow</th>
                    <th className="font-normal py-1 px-3 text-right">Efficiency (%)</th>
                    <th className="font-normal py-1 pl-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(0, 40).map(m => {
                    const c = m.candidate;
                    const fit = FIT[m.fit];
                    const scaleLink = `/geometry/models/${c.modelId}/scale?factor=${m.sizeFactor.toFixed(3)}&speed=${Number(speed)}`;
                    return (
                      <tr key={c.id} className="border-t border-zinc-800 align-top">
                        <td className="py-2 pr-3">
                          <Link to={`/geometry/models/${c.modelId}`} className="font-mono text-zinc-100 hover:text-blue-300">{c.stageCounts.length > 1 ? c.modelCode : c.sizeDesignation}</Link>
                          <div className="text-xs text-zinc-500">
                            {c.hiTypeCode}, {c.speedRpm} rpm{c.stageCounts.some(n => n > 1) ? `, ${c.stageCounts.slice().sort((a, b) => a - b).join(', ')} stages` : ''}
                            {c.scaled ? ', scaled design' : ''}
                            {c.tests > 0 ? `, ${c.tests} ${c.tests === 1 ? 'test' : 'tests'}` : ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <span title={fit.help} className={`inline-block whitespace-nowrap text-xs px-1.5 py-0.5 rounded border ${fit.cls}`}>{fit.label}</span>
                          {m.fit === 'as_is' && Math.abs(Number(speed) / c.speedRpm - 1) > 0.03 && (
                            <div className="text-xs text-zinc-500 mt-0.5">run at {Number(speed)} rpm</div>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-zinc-200 whitespace-nowrap">
                          {m.nq.toFixed(1)}
                          <div className="text-xs text-zinc-500">{m.nqDeviationPct >= 0 ? '+' : ''}{m.nqDeviationPct.toFixed(0)}%</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-zinc-200">{m.sizeFactor.toFixed(3)}</td>
                        <td className="py-2 px-3 text-right font-mono text-zinc-200 whitespace-nowrap">
                          {u.val(Number(m.d2Mm.toFixed(1)), 'length')}
                          <div className="text-xs text-zinc-500">now {u.val(c.d2Mm, 'length')}</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-zinc-200 whitespace-nowrap">
                          {u.fmt((m.flowPctOfTarget / 100) * Number(flow), 'flow')}
                          <div className="text-xs text-zinc-500">{m.flowPctOfTarget.toFixed(0)}% of duty</div>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-zinc-200">{c.ratedEfficiency == null ? '--' : c.ratedEfficiency.toFixed(1)}</td>
                        <td className="py-2 pl-3 text-right whitespace-nowrap">
                          {m.fit === 'as_is' ? (
                            <Link to={`/catalog/models/${c.modelId}`} className="text-blue-400 hover:text-blue-300 text-xs">Model setup</Link>
                          ) : (
                            <Link to={scaleLink} className="text-blue-400 hover:text-blue-300 text-xs">Scale to this size</Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {shown.length > 40 && <p className="text-xs text-zinc-500">Showing the closest 40.</p>}
          <p className="text-xs text-zinc-500">
            Size factor and impeller are what the design needs to meet the head at {Number(speed)} rpm. Efficiency is the rated value of the existing size;
            the scaling screen applies the size correction.
          </p>
        </div>
      )}
    </div>
  );
}
