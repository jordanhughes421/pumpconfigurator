import { useEffect, useMemo, useRef, useCallback, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useUnits, type Quantity, type UnitFormat } from '../lib/units';
import { UnitInput } from '../components/UnitInput';
import {
  useGeometryStore,
  type ImpellerGeometry, type GeometryTestResult, type TestDataPoint, type VoluteGeometry,
} from '../stores/geometryStore';
import { apiGet } from '../lib/api';
import * as d3 from 'd3';
import { confirmDialog } from '../components/ConfirmDialog';
import { humanize } from '../lib/labels';
import { DocumentLinks } from '../components/DocumentLinks';
import { ImpellerPlanSketch, ImpellerSectionSketch, type ImpellerSketchDims } from '../components/geometry/Sketches';
import { GeometryEngineering } from '../components/geometry/GeometryEngineering';
import { ScalingLineage } from '../components/ScalingLineage';

const numOrNull = (v: unknown) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));

/** The dimensions the sketches use, from an impeller record. */
export function sketchDims(i: ImpellerGeometry, d2Marked?: number | null): ImpellerSketchDims {
  const b1h = numOrNull(i.beta1HubDeg), b1s = numOrNull(i.beta1ShroudDeg);
  return {
    d2: numOrNull(i.d2MaxMm), b2: numOrNull(i.b2Mm), d1: numOrNull(i.d1Mm), dHub: numOrNull(i.dHubMm),
    beta1: b1h != null && b1s != null ? (b1h + b1s) / 2 : b1h ?? b1s,
    beta2: numOrNull(i.beta2Deg), z: numOrNull(i.z), wrap: numOrNull(i.thetaWrapDeg), t2: numOrNull(i.t2Mm),
    d2Marked,
  };
}

export function ImpellerDetailPage() {
  const u = useUnits();
  const { impellerId } = useParams<{ impellerId: string }>();
  const store = useGeometryStore();
  const { modifications, testResults, fetchModifications, fetchTestResults, volutes, fetchVolutes } = store;
  const [impeller, setImpeller] = useState<ImpellerGeometry | null>(null);
  const [loading, setLoading] = useState(true);
  const [expandedResult, setExpandedResult] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [showModForm, setShowModForm] = useState(false);
  const [showTestForm, setShowTestForm] = useState(false);

  const reload = useCallback(() => {
    if (!impellerId) return;
    apiGet<ImpellerGeometry>(`/api/geometry/impellers/${impellerId}`).then(d => {
      setImpeller(d);
      setLoading(false);
    });
    fetchModifications({ impellerGeometryId: impellerId });
    fetchTestResults({ impellerGeometryId: impellerId });
  }, [impellerId, fetchModifications, fetchTestResults]);

  useEffect(() => {
    setLoading(true);
    reload();
    // fetch volutes for this model (needed for test result forms)
    if (impellerId) {
      apiGet<ImpellerGeometry>(`/api/geometry/impellers/${impellerId}`).then(d => {
        if (d.modelId) fetchVolutes(d.modelId);
      });
    }
  }, [impellerId, reload, fetchVolutes]);

  if (loading || !impeller) {
    return <p className="text-zinc-400 text-sm">Loading impeller...</p>;
  }

  const modelId = impeller.modelId;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        {modelId && (
          <Link to={`/geometry/models/${modelId}`} className="text-zinc-500 hover:text-zinc-300 text-sm">&larr; Model</Link>
        )}
        <h2 className="text-xl font-semibold text-zinc-100">
          {impeller.patternNumber} <span className="text-zinc-500 text-base">Rev {impeller.revision}</span>
        </h2>
        <button onClick={() => setEditing(!editing)}
          className="ml-auto text-xs px-3 py-1.5 border border-zinc-700 text-zinc-300 rounded hover:bg-zinc-800">
          {editing ? 'Cancel Edit' : 'Edit Geometry'}
        </button>
      </div>

      <ScalingLineage kind="impellers" record={impeller} />

      {/* Geometry Parameters (view or edit) */}
      {editing ? (
        <EditImpellerForm impeller={impeller} onSave={async (data) => {
          await store.updateImpeller(impeller.id, data);
          setEditing(false);
          reload();
        }} onCancel={() => setEditing(false)} />
      ) : (
        <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
          <h3 className="text-sm font-medium text-zinc-300 mb-3">Geometry Parameters</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-8 gap-y-2 text-sm">
            <GSection title="Inlet">
              <GRow label="D1" value={impeller.d1Mm} q="length" />
              <GRow label="D_hub" value={impeller.dHubMm} q="length" />
              <GRow label="b1" value={impeller.b1Mm} q="length" />
              <GRow label={'\u03B21 hub'} value={impeller.beta1HubDeg} unit="°" />
              <GRow label={'\u03B21 shroud'} value={impeller.beta1ShroudDeg} unit="°" />
            </GSection>
            <GSection title="Vane">
              <GRow label="Z" value={impeller.z} />
              <GRow label={'\u03B22'} value={impeller.beta2Deg} unit="°" />
              <GRow label={'\u03B8 wrap'} value={impeller.thetaWrapDeg} unit="°" />
              <GRow label="t1" value={impeller.t1Mm} q="length" />
              <GRow label="t2" value={impeller.t2Mm} q="length" />
              <GRow label="Profile" value={humanize(impeller.bladeProfileType) || null} />
            </GSection>
            <GSection title="Exit">
              <GRow label="D2 max" value={impeller.d2MaxMm} q="length" />
              <GRow label="b2" value={impeller.b2Mm} q="length" />
              <GRow label="A2 total" value={impeller.a2TotalMm2} q="area" />
              <GRow label="Shroud" value={humanize(impeller.shroudType) || null} />
              <GRow label="Back vanes" value={impeller.hasBackVanes ? 'Yes' : 'No'} />
            </GSection>
          </div>
        </div>
      )}

      {!editing && (
        <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
          <h3 className="text-sm font-medium text-zinc-300 mb-1">Sketch</h3>
          <p className="text-xs text-zinc-500 mb-3">Drawn from the dimensions above, to scale. A value in the wrong field shows up here.</p>
          <div className="grid gap-4 sm:grid-cols-2 items-center">
            <ImpellerSectionSketch g={sketchDims(impeller)} />
            <ImpellerPlanSketch g={sketchDims(impeller)} />
          </div>
        </div>
      )}

      {!editing && (
        <GeometryEngineering
          focus="impeller" impeller={impeller} modelId={impeller.modelId || null}
          nextSeq={(modifications.length > 0 ? Math.max(...modifications.map(m => m.sequenceOrder)) : 0) + 1}
          onRecorded={reload}
        />
      )}

      {/* Drawings, CAD models and other documents for this pattern */}
      <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
        <h3 className="text-sm font-medium text-zinc-300 mb-1">Drawings and CAD</h3>
        <p className="text-xs text-zinc-500 mb-3">Shown on the BOM line of every pump built with this impeller.</p>
        <DocumentLinks ownerKind="impeller" ownerId={impeller.id} />
      </div>

      {/* Modification History */}
      <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-medium text-zinc-300">Modification History ({modifications.length})</h3>
          <button onClick={() => setShowModForm(!showModForm)}
            className="text-xs px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-500">
            {showModForm ? 'Cancel' : '+ Add Modification'}
          </button>
        </div>

        {showModForm && (
          <ModificationForm
            targetType="impeller" targetId={impellerId!}
            nextSeq={(modifications.length > 0 ? Math.max(...modifications.map(m => m.sequenceOrder)) : 0) + 1}
            onSave={async () => { setShowModForm(false); reload(); }}
          />
        )}

        {modifications.length === 0 && !showModForm ? (
          <p className="text-zinc-500 text-sm">No modifications recorded.</p>
        ) : (
          <div className="space-y-3">
            {modifications.map(mod => (
              <div key={mod.id} className="p-3 border border-zinc-800 rounded bg-zinc-950">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm text-zinc-100">{mod.modificationCode}</span>
                    <span className="text-xs px-1.5 py-0.5 bg-zinc-800 text-zinc-400 rounded">{mod.modificationCategory}</span>
                    <span className="text-xs text-zinc-500">seq #{mod.sequenceOrder}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-500">
                      {mod.datePerformed && new Date(mod.datePerformed).toLocaleDateString()}
                      {mod.performedBy && ` by ${mod.performedBy}`}
                    </span>
                    <button onClick={async () => {
                      if (await confirmDialog('Delete this modification?')) {
                        await store.deleteModification(mod.id);
                      }
                    }} className="text-xs text-red-400 hover:text-red-300">Delete</button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-red-400 font-medium">Before:</span>
                    <div className="font-mono text-zinc-400 mt-1">
                      {Object.entries(mod.geometryBefore).map(([k, v]) => (
                        <div key={k}>{k}: {String(v)}</div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <span className="text-green-400 font-medium">After:</span>
                    <div className="font-mono text-zinc-400 mt-1">
                      {Object.entries(mod.geometryAfter).map(([k, v]) => (
                        <div key={k}>{k}: {String(v)}</div>
                      ))}
                    </div>
                  </div>
                </div>
                {mod.notes && <p className="text-xs text-zinc-500 mt-2 italic">{mod.notes}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Test Results */}
      <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-sm font-medium text-zinc-300">Test Results ({testResults.length})</h3>
          <button onClick={() => setShowTestForm(!showTestForm)}
            className="text-xs px-3 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-500">
            {showTestForm ? 'Cancel' : '+ Add Test Result'}
          </button>
        </div>

        {showTestForm && (
          <TestResultForm
            impellerId={impellerId!}
            volutes={volutes}
            onSave={async () => { setShowTestForm(false); reload(); }}
          />
        )}

        {testResults.length === 0 && !showTestForm ? (
          <p className="text-zinc-500 text-sm">No test results recorded.</p>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
                <thead>
                  <tr className="text-xs text-zinc-400 border-b border-zinc-800">
                    <th className="text-left py-2 pr-3">D2 ({u.label('length')})</th>
                    <th className="text-left py-2 pr-3">Trim</th>
                    <th className="text-left py-2 pr-3">Q_bep ({u.label('flow')})</th>
                    <th className="text-left py-2 pr-3">H_bep ({u.label('head')})</th>
                    <th className="text-left py-2 pr-3">&eta;_bep</th>
                    <th className="text-left py-2 pr-3">P_bep ({u.label('power')})</th>
                    <th className="text-left py-2 pr-3">NPSHr ({u.label('head')})</th>
                    <th className="text-left py-2 pr-3">Mods</th>
                    <th className="text-left py-2 pr-3">Data</th>
                    <th className="text-left py-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {testResults.map(tr => {
                    const hasData = (tr.dataPointsBefore && tr.dataPointsBefore.length > 0) ||
                                    (tr.dataPointsAfter && tr.dataPointsAfter.length > 0);
                    const isExpanded = expandedResult === tr.id;
                    return (
                      <tr key={tr.id} className="border-b border-zinc-800/50 text-zinc-300 font-mono">
                        <td className="py-2 pr-3 cursor-pointer" onClick={() => hasData && setExpandedResult(isExpanded ? null : tr.id)}>{u.plain(tr.d2ActualMm, 'length')}</td>
                        <td className="py-2 pr-3">{tr.trimRatio ?? '--'}</td>
                        <td className="py-2 pr-3">{u.plain(tr.qBepM3h, 'flow') || '--'}</td>
                        <td className="py-2 pr-3">{u.plain(tr.hBepM, 'head') || '--'}</td>
                        <td className="py-2 pr-3">{tr.etaBepPct ?? '--'}%</td>
                        <td className="py-2 pr-3">{u.plain(tr.pBepKw, 'power') || '--'}</td>
                        <td className="py-2 pr-3">{u.plain(tr.npshrAtBepM, 'head') || '--'}</td>
                        <td className="py-2 pr-3 text-zinc-400 font-sans text-xs">{tr.modificationsApplied?.join(', ') || 'none'}</td>
                        <td className="py-2 pr-3 text-zinc-400 font-sans text-xs cursor-pointer" onClick={() => hasData && setExpandedResult(isExpanded ? null : tr.id)}>
                          {hasData ? <span className={isExpanded ? 'text-blue-400' : 'text-zinc-500'}>{isExpanded ? '\u25BC' : '\u25B6'} {(tr.dataPointsAfter?.length || 0)} pts</span> : '--'}
                        </td>
                        <td className="py-2">
                          <button onClick={async () => {
                            if (await confirmDialog('Delete this test result?')) {
                              await store.deleteTestResult(tr.id);
                            }
                          }} className="text-xs text-red-400 hover:text-red-300">Del</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            </div>
            {expandedResult && (() => {
              const tr = testResults.find(r => r.id === expandedResult);
              if (!tr) return null;
              return <TestResultDetail result={tr} />;
            })()}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Edit Impeller Form ────────────────────────────────────────────

function EditImpellerForm({ impeller, onSave, onCancel }: {
  impeller: ImpellerGeometry; onSave: (data: any) => Promise<void>; onCancel: () => void;
}) {
  const [f, setF] = useState({
    patternNumber: impeller.patternNumber,
    revision: impeller.revision,
    d2MaxMm: impeller.d2MaxMm,
    b2Mm: impeller.b2Mm ?? '',
    d1Mm: impeller.d1Mm ?? '',
    dHubMm: impeller.dHubMm ?? '',
    beta1HubDeg: impeller.beta1HubDeg ?? '',
    beta1ShroudDeg: impeller.beta1ShroudDeg ?? '',
    b1Mm: impeller.b1Mm ?? '',
    z: impeller.z?.toString() ?? '',
    beta2Deg: impeller.beta2Deg ?? '',
    thetaWrapDeg: impeller.thetaWrapDeg ?? '',
    t1Mm: impeller.t1Mm ?? '',
    t2Mm: impeller.t2Mm ?? '',
    a2TotalMm2: impeller.a2TotalMm2 ?? '',
    shroudType: impeller.shroudType ?? '',
    bladeProfileType: impeller.bladeProfileType ?? '',
    hasBackVanes: impeller.hasBackVanes,
  });
  const [saving, setSaving] = useState(false);
  const set = (n: string, v: string | boolean) => setF(prev => ({ ...prev, [n]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const toN = (v: string) => v ? Number(v) : null;
      await onSave({
        patternNumber: f.patternNumber, revision: f.revision,
        d2MaxMm: Number(f.d2MaxMm), b2Mm: toN(f.b2Mm), d1Mm: toN(f.d1Mm), dHubMm: toN(f.dHubMm),
        beta1HubDeg: toN(f.beta1HubDeg), beta1ShroudDeg: toN(f.beta1ShroudDeg), b1Mm: toN(f.b1Mm),
        z: f.z ? Number(f.z) : null, beta2Deg: toN(f.beta2Deg), thetaWrapDeg: toN(f.thetaWrapDeg),
        t1Mm: toN(f.t1Mm), t2Mm: toN(f.t2Mm), a2TotalMm2: toN(f.a2TotalMm2),
        shroudType: f.shroudType || null, bladeProfileType: f.bladeProfileType || null,
        hasBackVanes: f.hasBackVanes,
      });
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="p-4 border border-blue-800 rounded-lg bg-zinc-900 space-y-3">
      <h3 className="text-sm font-medium text-zinc-300">Edit Geometry Parameters</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Inp label="Pattern #" name="patternNumber" value={f.patternNumber} onChange={set} />
        <Inp label="Rev" name="revision" value={f.revision} onChange={set} />
        <Inp label="D2 max" q="length" name="d2MaxMm" value={f.d2MaxMm} onChange={set} type="number" />
        <Inp label="b2" q="length" name="b2Mm" value={f.b2Mm} onChange={set} type="number" />
        <Inp label="D1" q="length" name="d1Mm" value={f.d1Mm} onChange={set} type="number" />
        <Inp label="D hub" q="length" name="dHubMm" value={f.dHubMm} onChange={set} type="number" />
        <Inp label="b1" q="length" name="b1Mm" value={f.b1Mm} onChange={set} type="number" />
        <Inp label="Z" name="z" value={f.z} onChange={set} type="number" />
        <Inp label="&beta;1 hub" name="beta1HubDeg" value={f.beta1HubDeg} onChange={set} type="number" />
        <Inp label="&beta;1 shroud" name="beta1ShroudDeg" value={f.beta1ShroudDeg} onChange={set} type="number" />
        <Inp label="&beta;2" name="beta2Deg" value={f.beta2Deg} onChange={set} type="number" />
        <Inp label="&theta; wrap" name="thetaWrapDeg" value={f.thetaWrapDeg} onChange={set} type="number" />
        <Inp label="t1" q="length" name="t1Mm" value={f.t1Mm} onChange={set} type="number" />
        <Inp label="t2" q="length" name="t2Mm" value={f.t2Mm} onChange={set} type="number" />
        <Inp label="A2 total" q="area" name="a2TotalMm2" value={f.a2TotalMm2} onChange={set} type="number" />
        <Inp label="Shroud" name="shroudType" value={f.shroudType} onChange={set} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={f.hasBackVanes} onChange={e => set('hasBackVanes', e.target.checked)} />
          Back vanes
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onCancel} className="text-xs px-3 py-1.5 border border-zinc-700 text-zinc-400 rounded hover:bg-zinc-800">Cancel</button>
          <button type="submit" disabled={saving} className="text-xs px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50">
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </form>
  );
}

// ─── Modification Form ─────────────────────────────────────────────

function ModificationForm({ targetType, targetId, nextSeq, onSave }: {
  targetType: 'impeller' | 'volute'; targetId: string; nextSeq: number; onSave: () => Promise<void>;
}) {
  const { createModification } = useGeometryStore();
  const [f, setF] = useState({
    modificationCode: '', modificationCategory: 'trim', sequenceOrder: String(nextSeq),
    beforeKey: '', beforeVal: '', afterKey: '', afterVal: '',
    datePerformed: '', performedBy: '', notes: '',
  });
  const [beforePairs, setBeforePairs] = useState<[string, string][]>([]);
  const [afterPairs, setAfterPairs] = useState<[string, string][]>([]);
  const [saving, setSaving] = useState(false);
  const set = (n: string, v: string) => setF(prev => ({ ...prev, [n]: v }));

  const addBefore = () => { if (f.beforeKey) { setBeforePairs([...beforePairs, [f.beforeKey, f.beforeVal]]); setF(p => ({ ...p, beforeKey: '', beforeVal: '' })); } };
  const addAfter = () => { if (f.afterKey) { setAfterPairs([...afterPairs, [f.afterKey, f.afterVal]]); setF(p => ({ ...p, afterKey: '', afterVal: '' })); } };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const gBefore: Record<string, number> = {};
      beforePairs.forEach(([k, v]) => { gBefore[k] = Number(v); });
      const gAfter: Record<string, number> = {};
      afterPairs.forEach(([k, v]) => { gAfter[k] = Number(v); });

      await createModification({
        modificationCode: f.modificationCode,
        modificationCategory: f.modificationCategory,
        targetType,
        ...(targetType === 'impeller' ? { impellerGeometryId: targetId } : { voluteGeometryId: targetId }),
        sequenceOrder: Number(f.sequenceOrder),
        geometryBefore: gBefore,
        geometryAfter: gAfter,
        datePerformed: f.datePerformed || null,
        performedBy: f.performedBy || null,
        notes: f.notes || null,
      });
      await onSave();
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="p-4 border border-zinc-700 rounded-lg bg-zinc-950 mb-4 space-y-3">
      <h4 className="text-xs font-medium text-zinc-300">New Modification</h4>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Inp label="Code *" name="modificationCode" value={f.modificationCode} onChange={set} required />
        <Inp label="Category" name="modificationCategory" value={f.modificationCategory} onChange={set} />
        <Inp label="Seq #" name="sequenceOrder" value={f.sequenceOrder} onChange={set} type="number" />
        <Inp label="Date" name="datePerformed" value={f.datePerformed} onChange={set} type="date" />
        <Inp label="Performed by" name="performedBy" value={f.performedBy} onChange={set} />
        <div className="col-span-2 md:col-span-3">
          <Inp label="Notes" name="notes" value={f.notes} onChange={set} />
        </div>
      </div>

      {/* Before/After key-value pairs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <span className="text-xs text-red-400 font-medium">Before values:</span>
          <div className="flex gap-1 mt-1">
            <input placeholder="key" value={f.beforeKey} onChange={e => set('beforeKey', e.target.value)}
              className="flex-1 min-w-0 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100" />
            <input placeholder="value" value={f.beforeVal} onChange={e => set('beforeVal', e.target.value)} type="number"
              className="w-20 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100" />
            <button type="button" onClick={addBefore} className="text-xs px-2 py-1 bg-zinc-700 rounded text-zinc-300">+</button>
          </div>
          {beforePairs.map(([k, v], i) => (
            <div key={i} className="flex items-center gap-1 mt-1 text-xs font-mono text-zinc-400">
              <span>{k}: {v}</span>
              <button type="button" onClick={() => setBeforePairs(beforePairs.filter((_, j) => j !== i))} className="text-red-500 ml-1">&times;</button>
            </div>
          ))}
        </div>
        <div>
          <span className="text-xs text-green-400 font-medium">After values:</span>
          <div className="flex gap-1 mt-1">
            <input placeholder="key" value={f.afterKey} onChange={e => set('afterKey', e.target.value)}
              className="flex-1 min-w-0 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100" />
            <input placeholder="value" value={f.afterVal} onChange={e => set('afterVal', e.target.value)} type="number"
              className="w-20 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-100" />
            <button type="button" onClick={addAfter} className="text-xs px-2 py-1 bg-zinc-700 rounded text-zinc-300">+</button>
          </div>
          {afterPairs.map(([k, v], i) => (
            <div key={i} className="flex items-center gap-1 mt-1 text-xs font-mono text-zinc-400">
              <span>{k}: {v}</span>
              <button type="button" onClick={() => setAfterPairs(afterPairs.filter((_, j) => j !== i))} className="text-green-500 ml-1">&times;</button>
            </div>
          ))}
        </div>
      </div>

      <button type="submit" disabled={saving}
        className="text-xs px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50">
        {saving ? 'Saving...' : 'Add Modification'}
      </button>
    </form>
  );
}

// ─── Test Result Form ──────────────────────────────────────────────

function TestResultForm({ impellerId, volutes, onSave }: {
  impellerId: string; volutes: VoluteGeometry[]; onSave: () => Promise<void>;
}) {
  const { createTestResult } = useGeometryStore();
  const [f, setF] = useState({
    voluteGeometryId: volutes[0]?.id ?? '',
    d2ActualMm: '', speedRpm: '', trimRatio: '',
    qBepM3h: '', hBepM: '', etaBepPct: '', pBepKw: '', npshrAtBepM: '', hShutoffM: '',
    testType: 'field', testDate: '', modsApplied: '',
  });
  const [beforePts, setBeforePts] = useState<TestDataPoint[]>([]);
  const [afterPts, setAfterPts] = useState<TestDataPoint[]>([]);
  const [newBefore, setNewBefore] = useState({ q: '', h: '', p: '', eta: '', npshr: '' });
  const [newAfter, setNewAfter] = useState({ q: '', h: '', p: '', eta: '', npshr: '' });
  const [saving, setSaving] = useState(false);
  const set = (n: string, v: string) => setF(prev => ({ ...prev, [n]: v }));
  const u = useUnits();
  // Points are typed in the selected units and stored in metric.
  const toMetric = (text: string, q: Quantity) => Number(u.from(Number(text), q).toFixed(4));

  const addPt = (target: 'before' | 'after') => {
    const src = target === 'before' ? newBefore : newAfter;
    const pt: TestDataPoint = {
      q: toMetric(src.q, 'flow'), h: toMetric(src.h, 'head'), p: toMetric(src.p, 'power'),
      eta: Number(src.eta), npshr: toMetric(src.npshr, 'head'),
    };
    if (target === 'before') { setBeforePts([...beforePts, pt]); setNewBefore({ q: '', h: '', p: '', eta: '', npshr: '' }); }
    else { setAfterPts([...afterPts, pt]); setNewAfter({ q: '', h: '', p: '', eta: '', npshr: '' }); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const toN = (v: string) => v ? Number(v) : null;
      await createTestResult({
        impellerGeometryId: impellerId,
        voluteGeometryId: f.voluteGeometryId,
        d2ActualMm: Number(f.d2ActualMm),
        speedRpm: Number(f.speedRpm),
        trimRatio: toN(f.trimRatio),
        qBepM3h: toN(f.qBepM3h), hBepM: toN(f.hBepM), etaBepPct: toN(f.etaBepPct),
        pBepKw: toN(f.pBepKw), npshrAtBepM: toN(f.npshrAtBepM), hShutoffM: toN(f.hShutoffM),
        testType: f.testType || null,
        testDate: f.testDate || null,
        modificationsApplied: f.modsApplied ? f.modsApplied.split(',').map(s => s.trim()) : [],
        dataPointsBefore: beforePts.length > 0 ? beforePts : null,
        dataPointsAfter: afterPts.length > 0 ? afterPts : null,
      });
      await onSave();
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="p-4 border border-zinc-700 rounded-lg bg-zinc-950 mb-4 space-y-3">
      <h4 className="text-xs font-medium text-zinc-300">New Test Result</h4>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <label className="block text-xs">
          <span className="text-zinc-400">Volute *</span>
          <select value={f.voluteGeometryId} onChange={e => set('voluteGeometryId', e.target.value)} required
            className="mt-0.5 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-zinc-100 text-xs">
            {volutes.map(v => <option key={v.id} value={v.id}>{v.patternNumber}</option>)}
          </select>
        </label>
        <Inp label="D2 actual *" q="length" name="d2ActualMm" value={f.d2ActualMm} onChange={set} type="number" required />
        <Inp label="Speed (RPM) *" name="speedRpm" value={f.speedRpm} onChange={set} type="number" required />
        <Inp label="Trim ratio" name="trimRatio" value={f.trimRatio} onChange={set} type="number" />
        <Inp label="Q bep" q="flow" name="qBepM3h" value={f.qBepM3h} onChange={set} type="number" />
        <Inp label="H bep" q="head" name="hBepM" value={f.hBepM} onChange={set} type="number" />
        <Inp label="&eta; bep (%)" name="etaBepPct" value={f.etaBepPct} onChange={set} type="number" />
        <Inp label="P bep" q="power" name="pBepKw" value={f.pBepKw} onChange={set} type="number" />
        <Inp label="NPSHr" q="head" name="npshrAtBepM" value={f.npshrAtBepM} onChange={set} type="number" />
        <Inp label="H shutoff" q="head" name="hShutoffM" value={f.hShutoffM} onChange={set} type="number" />
        <Inp label="Test type" name="testType" value={f.testType} onChange={set} />
        <Inp label="Test date" name="testDate" value={f.testDate} onChange={set} type="date" />
      </div>
      <Inp label="Mods applied (comma-separated)" name="modsApplied" value={f.modsApplied} onChange={set} />

      {/* Data points entry */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <DataPointEntry label="Before Modification" points={beforePts} setPoints={setBeforePts}
          newPt={newBefore} setNewPt={setNewBefore} onAdd={() => addPt('before')} />
        <DataPointEntry label="After Modification" points={afterPts} setPoints={setAfterPts}
          newPt={newAfter} setNewPt={setNewAfter} onAdd={() => addPt('after')} />
      </div>

      <button type="submit" disabled={saving}
        className="text-xs px-4 py-1.5 bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50">
        {saving ? 'Saving...' : 'Add Test Result'}
      </button>
    </form>
  );
}

function DataPointEntry({ label, points, setPoints, newPt, setNewPt, onAdd }: {
  label: string;
  points: TestDataPoint[];
  setPoints: (pts: TestDataPoint[]) => void;
  newPt: { q: string; h: string; p: string; eta: string; npshr: string };
  setNewPt: (pt: { q: string; h: string; p: string; eta: string; npshr: string }) => void;
  onAdd: () => void;
}) {
  const canAdd = points.length < 20 && newPt.q && newPt.h;
  const u = useUnits();
  // Rows copied from a spreadsheet (Q, H, P, efficiency, NPSHr) pasted into any box are added in one go.
  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text');
    if (!/[\t\n]/.test(text.trim())) return;
    const m = (v: number | undefined, q: Quantity) => (v == null || !isFinite(v) ? 0 : Number(u.from(v, q).toFixed(4)));
    const rows = text.split(/\r?\n/)
      .map(line => line.trim().split(/[\t;]+|,\s*|\s+/).filter(Boolean).map(Number))
      .filter(c => c.length >= 2 && isFinite(c[0]) && isFinite(c[1]))
      .map(c => ({ q: m(c[0], 'flow'), h: m(c[1], 'head'), p: m(c[2], 'power'), eta: isFinite(c[3]) ? c[3] : 0, npshr: m(c[4], 'head') }));
    if (rows.length === 0) return;
    e.preventDefault();
    setPoints([...points, ...rows].slice(0, 20));
  };
  const onKeyDown = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); if (canAdd) onAdd(); } };
  return (
    <div onPaste={onPaste} onKeyDown={onKeyDown}>
      <span className="text-xs text-zinc-400 font-medium">{label} ({points.length}/20 pts)</span>
      <span className="block text-[10px] text-zinc-500">
        Q in {u.label('flow')}, H and NPSHr in {u.label('head')}, P in {u.label('power')}, {'\u03B7'} in %. Paste rows from a spreadsheet into any box, or press Enter to add a point.
      </span>
      <div className="flex gap-1 mt-1">
        <input aria-label="Flow" placeholder="Q" value={newPt.q} onChange={e => setNewPt({ ...newPt, q: e.target.value })} type="number"
          className="flex-1 min-w-0 sm:flex-none sm:w-14 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-xs text-zinc-100" />
        <input aria-label="Head" placeholder="H" value={newPt.h} onChange={e => setNewPt({ ...newPt, h: e.target.value })} type="number"
          className="flex-1 min-w-0 sm:flex-none sm:w-14 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-xs text-zinc-100" />
        <input aria-label="Power" placeholder="P" value={newPt.p} onChange={e => setNewPt({ ...newPt, p: e.target.value })} type="number"
          className="flex-1 min-w-0 sm:flex-none sm:w-14 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-xs text-zinc-100" />
        <input aria-label="Efficiency" placeholder="&eta;" value={newPt.eta} onChange={e => setNewPt({ ...newPt, eta: e.target.value })} type="number"
          className="flex-1 min-w-0 sm:flex-none sm:w-14 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-xs text-zinc-100" />
        <input aria-label="NPSH required" placeholder="NPSHr" value={newPt.npshr} onChange={e => setNewPt({ ...newPt, npshr: e.target.value })} type="number"
          className="flex-1 min-w-0 sm:flex-none sm:w-14 bg-zinc-800 border border-zinc-700 rounded px-1.5 py-1 text-xs text-zinc-100" />
        <button type="button" onClick={onAdd} disabled={!canAdd}
          className="text-xs px-2 py-1 bg-zinc-700 rounded text-zinc-300 disabled:opacity-30">+</button>
      </div>
      {points.length > 0 && (
        <div className="mt-1 max-h-32 overflow-y-auto">
          <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-xs font-mono text-zinc-400">
            <tbody>
              {points.map((pt, i) => (
                <tr key={i}>
                  <td className="pr-1">{u.plain(pt.q, 'flow')}</td>
                  <td className="pr-1">{u.plain(pt.h, 'head')}</td>
                  <td className="pr-1">{u.plain(pt.p, 'power')}</td>
                  <td className="pr-1">{pt.eta}</td>
                  <td className="pr-1">{u.plain(pt.npshr, 'head')}</td>
                  <td><button type="button" onClick={() => setPoints(points.filter((_, j) => j !== i))} className="text-red-500">&times;</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </div>
      )}
    </div>
  );
}

// ─── Test Result Detail (charts + data tables) ────────────────────────

type CurveKey = 'h' | 'p' | 'eta' | 'npshr';
const CURVE_QUANTITY: Record<CurveKey, Quantity | null> = { h: 'head', p: 'power', eta: null, npshr: 'head' };
const CURVE_LABELS: Record<CurveKey, { label: string; unit: string; color: string }> = {
  h:     { label: 'Head',       unit: 'm',  color: '#3b82f6' },
  p:     { label: 'Power',      unit: 'kW', color: '#f59e0b' },
  eta:   { label: 'Efficiency', unit: '%',  color: '#10b981' },
  npshr: { label: 'NPSHr',     unit: 'm',  color: '#ef4444' },
};

/** Test points in the selected units, for charts and tables. Stored points stay metric. */
function toDisplayPoints(pts: TestDataPoint[] | null | undefined, u: UnitFormat): TestDataPoint[] | null {
  if (!pts) return null;
  if (u.system === 'metric') return pts;
  const c = (v: number, q: Quantity) => Number(u.to(v, q).toPrecision(4));
  return pts.map(pt => ({ ...pt, q: c(pt.q, 'flow'), h: c(pt.h, 'head'), p: c(pt.p, 'power'), npshr: c(pt.npshr, 'head') }));
}

function TestResultDetail({ result }: { result: GeometryTestResult }) {
  const u = useUnits();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const before = useMemo(() => toDisplayPoints(result.dataPointsBefore, u), [result.dataPointsBefore, u.system]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const after = useMemo(() => toDisplayPoints(result.dataPointsAfter, u), [result.dataPointsAfter, u.system]);
  const [activeTab, setActiveTab] = useState<'charts' | 'data'>('charts');
  const hasBefore = before && before.length > 0;
  const hasAfter = after && after.length > 0;

  return (
    <div className="border border-zinc-700 rounded-lg bg-zinc-950 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h4 className="text-sm font-medium text-zinc-200">
            Test Data — {u.val(result.d2ActualMm, 'length')}
            {result.modificationsApplied && result.modificationsApplied.length > 0
              ? ` (${result.modificationsApplied.join(' + ')})`
              : ' (Baseline)'}
          </h4>
          {hasBefore && <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-red-400">Before: {before!.length} pts</span>}
          {hasAfter && <span className="text-xs px-1.5 py-0.5 rounded bg-zinc-800 text-green-400">After: {after!.length} pts</span>}
        </div>
        <div className="flex gap-1">
          <button onClick={() => setActiveTab('charts')}
            className={`text-xs px-2 py-1 rounded ${activeTab === 'charts' ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>Charts</button>
          <button onClick={() => setActiveTab('data')}
            className={`text-xs px-2 py-1 rounded ${activeTab === 'data' ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}>Data</button>
        </div>
      </div>
      {activeTab === 'charts' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {(Object.keys(CURVE_LABELS) as CurveKey[]).map(key => (
            <BeforeAfterChart key={key} curveKey={key} before={before} after={after} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {hasBefore && <div><h5 className="text-xs font-medium text-red-400 mb-2">Before ({before!.length} pts)</h5><DataPointTable points={before!} /></div>}
          {hasAfter && <div><h5 className="text-xs font-medium text-green-400 mb-2">After ({after!.length} pts)</h5><DataPointTable points={after!} /></div>}
        </div>
      )}
    </div>
  );
}

// ─── Before/After D3 Chart ─────────────────────────────────────────

function BeforeAfterChart({ curveKey, before, after }: {
  curveKey: CurveKey; before: TestDataPoint[] | null; after: TestDataPoint[] | null;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const u = useUnits();
  const quantity = CURVE_QUANTITY[curveKey];
  const unit = quantity ? u.label(quantity) : CURVE_LABELS[curveKey].unit;
  const info = useMemo(() => ({ ...CURVE_LABELS[curveKey], unit }), [curveKey, unit]);
  const flowUnit = u.label('flow');

  const draw = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    d3.select(el).selectAll('*').remove();
    const hasBefore = before && before.length > 0;
    const hasAfter = after && after.length > 0;
    if (!hasBefore && !hasAfter) return;

    const W = el.clientWidth;
    const H = 220;
    const margin = { top: 24, right: 16, bottom: 36, left: 48 };
    const w = W - margin.left - margin.right;
    const h = H - margin.top - margin.bottom;

    const svg = d3.select(el).append('svg').attr('width', W).attr('height', H).style('cursor', 'crosshair');
    const g = svg.append('g').attr('transform', `translate(${margin.left},${margin.top})`);

    const allPts = [...(before || []), ...(after || [])];
    const qMax = d3.max(allPts, d => d.q) || 1;
    const yVals = allPts.map(d => d[curveKey]);
    const yMin = Math.min(0, d3.min(yVals) || 0);
    const yMax = (d3.max(yVals) || 1) * 1.1;

    const x = d3.scaleLinear().domain([0, qMax * 1.05]).range([0, w]);
    const y = d3.scaleLinear().domain([yMin, yMax]).range([h, 0]);

    g.append('g').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(6).tickSize(-h))
      .call(g => g.selectAll('.tick line').attr('stroke', '#27272a'))
      .call(g => g.selectAll('.tick text').attr('fill', '#71717a').attr('font-size', '10px'))
      .call(g => g.select('.domain').attr('stroke', '#3f3f46'));
    g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(-w))
      .call(g => g.selectAll('.tick line').attr('stroke', '#27272a'))
      .call(g => g.selectAll('.tick text').attr('fill', '#71717a').attr('font-size', '10px'))
      .call(g => g.select('.domain').attr('stroke', '#3f3f46'));

    const line = d3.line<TestDataPoint>().x(d => x(d.q)).y(d => y(d[curveKey])).curve(d3.curveMonotoneX);

    if (hasBefore) {
      g.append('path').datum(before!).attr('d', line).attr('fill', 'none').attr('stroke', info.color)
        .attr('stroke-width', 1.5).attr('stroke-dasharray', '6,3').attr('opacity', 0.5);
      g.selectAll('.dot-b').data(before!).join('circle').attr('cx', d => x(d.q)).attr('cy', d => y(d[curveKey]))
        .attr('r', 2).attr('fill', info.color).attr('opacity', 0.4);
    }
    if (hasAfter) {
      const area = d3.area<TestDataPoint>().x(d => x(d.q)).y0(h).y1(d => y(d[curveKey])).curve(d3.curveMonotoneX);
      g.append('path').datum(after!).attr('d', area).attr('fill', info.color).attr('opacity', 0.08);
      g.append('path').datum(after!).attr('d', line).attr('fill', 'none').attr('stroke', info.color).attr('stroke-width', 2);
      g.selectAll('.dot-a').data(after!).join('circle').attr('cx', d => x(d.q)).attr('cy', d => y(d[curveKey]))
        .attr('r', 3).attr('fill', info.color).attr('opacity', 0.8);
    }

    svg.append('text').attr('x', margin.left).attr('y', 14).attr('text-anchor', 'start')
      .attr('fill', '#a1a1aa').attr('font-size', '11px').attr('font-weight', '500').text(`${info.label} (${info.unit}) vs Flow`);
    svg.append('text').attr('x', margin.left + w / 2).attr('y', H - 4).attr('text-anchor', 'middle')
      .attr('fill', '#71717a').attr('font-size', '10px').text(`Q (${flowUnit})`);

    // Legend
    const legendY = 11; // on the title line, clear of the data
    if (hasBefore) {
      const lg = svg.append('g').attr('transform', `translate(${margin.left + w - (hasAfter ? 108 : 50)},${legendY})`);
      lg.append('line').attr('x1', 0).attr('x2', 16).attr('y1', 0).attr('y2', 0).attr('stroke', info.color).attr('stroke-width', 1.5).attr('stroke-dasharray', '4,2').attr('opacity', 0.5);
      lg.append('text').attr('x', 20).attr('y', 3).attr('fill', '#a1a1aa').attr('font-size', '9px').text('Before');
    }
    if (hasAfter) {
            const lg = svg.append('g').attr('transform', `translate(${margin.left + w - 44},${legendY})`);
      lg.append('line').attr('x1', 0).attr('x2', 16).attr('y1', 0).attr('y2', 0).attr('stroke', info.color).attr('stroke-width', 2);
      lg.append('text').attr('x', 20).attr('y', 3).attr('fill', '#a1a1aa').attr('font-size', '9px').text('After');
    }

    // Crosshair
    const crossLine = g.append('line').attr('y1', 0).attr('y2', h).attr('stroke', '#52525b').attr('stroke-width', 1).attr('stroke-dasharray', '3,3').style('display', 'none');
    const tooltip = svg.append('g').style('display', 'none');
    const tooltipBg = tooltip.append('rect').attr('fill', '#18181b').attr('stroke', '#3f3f46').attr('rx', 4).attr('opacity', 0.95);
    const tooltipText = tooltip.append('text').attr('fill', '#e4e4e7').attr('font-size', '10px').attr('font-family', 'monospace');
    const bisect = d3.bisector<TestDataPoint, number>(d => d.q).left;
    function findNearest(pts: TestDataPoint[], qVal: number) {
      const i = bisect(pts, qVal); const d0 = pts[i - 1]; const d1 = pts[i];
      if (!d0 && !d1) return null; if (!d0) return d1; if (!d1) return d0;
      return qVal - d0.q > d1.q - qVal ? d1 : d0;
    }
    svg.append('rect').attr('x', margin.left).attr('y', margin.top).attr('width', w).attr('height', h)
      .attr('fill', 'none').attr('pointer-events', 'all')
      .on('mouseenter', () => { crossLine.style('display', null); tooltip.style('display', null); })
      .on('mouseleave', () => { crossLine.style('display', 'none'); tooltip.style('display', 'none'); })
      .on('mousemove', (event) => {
        const [mx] = d3.pointer(event, g.node());
        const qVal = x.invert(mx);
        crossLine.attr('x1', mx).attr('x2', mx);
        const lines: string[] = [`Q: ${qVal.toFixed(1)}`];
        if (hasBefore) { const pt = findNearest(before!, qVal); if (pt) lines.push(`Before: ${pt[curveKey].toFixed(1)} ${info.unit}`); }
        if (hasAfter) { const pt = findNearest(after!, qVal); if (pt) lines.push(`After: ${pt[curveKey].toFixed(1)} ${info.unit}`); }
        if (hasBefore && hasAfter) {
          const bPt = findNearest(before!, qVal); const aPt = findNearest(after!, qVal);
          if (bPt && aPt) { const delta = aPt[curveKey] - bPt[curveKey]; lines.push(`\u0394: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`); }
        }
        tooltipText.selectAll('tspan').remove();
        lines.forEach((l, i) => tooltipText.append('tspan').attr('x', 6).attr('dy', i === 0 ? 12 : 13).text(l));
        const box = (tooltipText.node() as SVGTextElement).getBBox();
        tooltipBg.attr('width', box.width + 12).attr('height', box.height + 8);
        const tipX = mx + margin.left + 12;
        const flip = tipX + box.width + 12 > W - 8;
        tooltip.attr('transform', `translate(${flip ? mx + margin.left - box.width - 20 : tipX},${margin.top + 8})`);
      });
  }, [before, after, curveKey, info, flowUnit]);

  useEffect(() => { draw(); }, [draw]);
  useEffect(() => {
    const obs = new ResizeObserver(() => draw());
    if (ref.current) obs.observe(ref.current);
    return () => obs.disconnect();
  }, [draw]);

  return <div ref={ref} className="w-full" />;
}

function DataPointTable({ points }: { points: TestDataPoint[] }) {
  const u = useUnits();
  return (
    <div className="overflow-x-auto max-h-[360px] overflow-y-auto">
      <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-xs">
        <thead className="sticky top-0 bg-zinc-950">
          <tr className="text-zinc-400 border-b border-zinc-800">
            <th className="text-left py-1.5 pr-2">#</th>
            <th className="text-right py-1.5 pr-2">Q ({u.label('flow')})</th>
            <th className="text-right py-1.5 pr-2">H ({u.label('head')})</th>
            <th className="text-right py-1.5 pr-2">P ({u.label('power')})</th>
            <th className="text-right py-1.5 pr-2">&eta;</th>
            <th className="text-right py-1.5">NPSHr ({u.label('head')})</th>
          </tr>
        </thead>
        <tbody>
          {points.map((pt, i) => (
            <tr key={i} className="border-b border-zinc-800/30 text-zinc-300 font-mono">
              <td className="py-1 pr-2 text-zinc-500">{i + 1}</td>
              <td className="py-1 pr-2 text-right">{pt.q}</td>
              <td className="py-1 pr-2 text-right">{pt.h}</td>
              <td className="py-1 pr-2 text-right">{pt.p}</td>
              <td className="py-1 pr-2 text-right">{pt.eta}</td>
              <td className="py-1 text-right">{pt.npshr}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}

// ─── Shared helpers ────────────────────────────────────────────────

function Inp({ label, name, value, onChange, type = 'text', required = false, q }: {
  label: string; name: string; value: string; onChange: (n: string, v: string) => void; type?: string; required?: boolean;
  /** Physical quantity: the field is then shown and typed in the selected units, stored in metric. */
  q?: Quantity;
}) {
  if (q) {
    return (
      <UnitInput label={label} q={q} value={value} required={required} onChange={v => onChange(name, v)}
        wrapperClassName="block text-xs" labelClassName="text-zinc-400"
        className="mt-0.5 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-zinc-100 text-xs" />
    );
  }
  return (
    <label className="block text-xs">
      <span className="text-zinc-400">{label}</span>
      <input type={type} value={value} required={required}
        onChange={e => onChange(name, e.target.value)}
        className="mt-0.5 w-full bg-zinc-800 border border-zinc-700 rounded px-2 py-1.5 text-zinc-100 text-xs" />
    </label>
  );
}

function GSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h4 className="text-xs text-zinc-500 uppercase tracking-wider mb-2">{title}</h4>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function GRow({ label, value, unit, q }: { label: string; value: string | number | null | undefined; unit?: string; q?: Quantity }) {
  const u = useUnits();
  return (
    <div className="flex justify-between text-sm">
      <span className="text-zinc-500">{label}</span>
      <span className="font-mono text-zinc-200">
        {value == null ? '--' : q ? u.val(value, q) : `${value}${unit ? ` ${unit}` : ''}`}
      </span>
    </div>
  );
}
