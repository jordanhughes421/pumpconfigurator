// Modification history and test results of an impeller or a volute. The two pages
// show the same records; only the part on the other side of a test differs.
import { useEffect, useCallback, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import { useUnits, type Quantity, type UnitFormat } from '../../lib/units';
import { CHART } from '../../lib/palette';
import { gridLines, styleAxis } from '../../lib/chartStyle';
import { Fold } from '../Fold';
import { UnitInput } from '../UnitInput';
import { confirmDialog } from '../ConfirmDialog';
import { useGeometryStore, type GeometryTestResult, type TestDataPoint } from '../../stores/geometryStore';

export type GeometryKind = 'impeller' | 'volute';

/** The next free sequence number for a modification. */
export function nextModificationSeq(modifications: { sequenceOrder: number }[]): number {
  return (modifications.length > 0 ? Math.max(...modifications.map(m => m.sequenceOrder)) : 0) + 1;
}

// ─── Modification history ──────────────────────────────────────────

export function ModificationHistory({ targetType, targetId, onSaved, onDeleted }: {
  targetType: GeometryKind; targetId: string; onSaved: () => void; onDeleted?: () => void;
}) {
  const { modifications, deleteModification } = useGeometryStore();
  const [showModForm, setShowModForm] = useState(false);
  return (
    <Fold title={`Modification History (${modifications.length})`} note={modifications.length > 0 ? `Latest: ${modifications[modifications.length - 1].modificationCode}` : 'None recorded'}>
      <button onClick={() => setShowModForm(!showModForm)} className="btn">
        {showModForm ? 'Cancel' : '+ Add Modification'}
      </button>

      {showModForm && (
        <ModificationForm
          targetType={targetType} targetId={targetId}
          nextSeq={nextModificationSeq(modifications)}
          onSave={async () => { setShowModForm(false); onSaved(); }}
        />
      )}

      {modifications.length === 0 && !showModForm ? (
        <p className="mt-3 text-sm text-ink-muted">No modifications recorded.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {modifications.map(mod => (
            <li key={mod.id} data-testid="modification" className="py-3">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm font-semibold text-ink">{mod.modificationCode}</span>
                <span className="text-sm text-ink-muted">{mod.modificationCategory}</span>
                <span className="text-xs text-ink-muted">Step {mod.sequenceOrder}</span>
                <span className="text-xs text-ink-muted sm:ml-auto">
                  {mod.datePerformed && new Date(mod.datePerformed).toLocaleDateString()}
                  {mod.performedBy && ` by ${mod.performedBy}`}
                </span>
                <button onClick={async () => {
                  if (await confirmDialog('Delete this modification?')) {
                    await deleteModification(mod.id);
                    onDeleted?.();
                  }
                }} className="py-1 text-xs text-bad underline decoration-bad-line underline-offset-2 max-sm:ml-auto">Delete</button>
              </div>
              <Changes before={mod.geometryBefore} after={mod.geometryAfter} />
              {mod.notes && <p className="mt-1.5 max-w-3xl text-sm text-ink-muted">{mod.notes}</p>}
            </li>
          ))}
        </ul>
      )}
    </Fold>
  );
}

/** Each dimension a modification changed, as it was and as it became. */
function Changes({ before, after }: { before: object; after: object }) {
  const b = before as Record<string, unknown>, a = after as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  if (keys.length === 0) return null;
  return (
    <table className="mt-1 text-sm">
      <thead>
        <tr className="text-left text-xs text-ink-muted">
          <th className="py-0.5 pr-6 font-normal">Dimension</th>
          <th className="py-0.5 pr-6 text-right font-normal">Before</th>
          <th className="py-0.5 text-right font-normal">After</th>
        </tr>
      </thead>
      <tbody>
        {keys.map(k => (
          <tr key={k}>
            <td className="py-0.5 pr-6 text-ink-soft">{k}</td>
            <td className="py-0.5 pr-6 text-right text-ink-muted">{k in b ? String(b[k]) : '--'}</td>
            <td className="py-0.5 text-right font-semibold text-ink">{k in a ? String(a[k]) : '--'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ─── Test results ──────────────────────────────────────────────────

/** A part a test can be run with: the volutes on an impeller's page, the impellers on a volute's. */
export interface TestPartner { id: string; label: string }

export function TestResults({ own, ownId, partners, onSaved, onDeleted }: {
  /** The kind of part whose page this is; the test form picks a part of the other kind. */
  own: GeometryKind; ownId: string; partners: TestPartner[]; onSaved: () => void; onDeleted?: () => void;
}) {
  const u = useUnits();
  const { testResults, deleteTestResult } = useGeometryStore();
  const [showTestForm, setShowTestForm] = useState(false);
  const [expandedResult, setExpandedResult] = useState<string | null>(null);
  return (
    <Fold title={`Test Results (${testResults.length})`} note={testResults.length > 0 ? 'Best efficiency point and measured curves' : 'None recorded'}>
      <button onClick={() => setShowTestForm(!showTestForm)} className="btn">
        {showTestForm ? 'Cancel' : '+ Add Test Result'}
      </button>

      {showTestForm && (
        <TestResultForm
          own={own} ownId={ownId} partners={partners}
          onSave={async () => { setShowTestForm(false); onSaved(); }}
        />
      )}

      {testResults.length === 0 && !showTestForm ? (
        <p className="mt-3 text-sm text-ink-muted">No test results recorded.</p>
      ) : (
        <div className="mt-3 space-y-4">
          <div>
            <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
              <thead>
                <tr className="text-xs text-ink-muted border-b border-line">
                  <th className="font-normal text-left py-2 pr-3">D2 ({u.label('length')})</th>
                  <th className="font-normal text-left py-2 pr-3">Trim</th>
                  <th className="font-normal text-left py-2 pr-3">Q_bep ({u.label('flow')})</th>
                  <th className="font-normal text-left py-2 pr-3">H_bep ({u.label('head')})</th>
                  <th className="font-normal text-left py-2 pr-3">&eta;_bep</th>
                  <th className="font-normal text-left py-2 pr-3">P_bep ({u.label('power')})</th>
                  <th className="font-normal text-left py-2 pr-3">NPSHr ({u.label('head')})</th>
                  <th className="font-normal text-left py-2 pr-3">Mods</th>
                  <th className="font-normal text-left py-2 pr-3">Data</th>
                  <th className="font-normal text-left py-2"></th>
                </tr>
              </thead>
              <tbody>
                {testResults.map(tr => {
                  const hasData = (tr.dataPointsBefore && tr.dataPointsBefore.length > 0) ||
                                  (tr.dataPointsAfter && tr.dataPointsAfter.length > 0);
                  const isExpanded = expandedResult === tr.id;
                  return (
                    <tr key={tr.id} className="border-b border-line text-ink-soft tabular-nums">
                      <td className="py-2 pr-3 cursor-pointer" onClick={() => hasData && setExpandedResult(isExpanded ? null : tr.id)}>{u.plain(tr.d2ActualMm, 'length')}</td>
                      <td className="py-2 pr-3">{tr.trimRatio ?? '--'}</td>
                      <td className="py-2 pr-3">{u.plain(tr.qBepM3h, 'flow') || '--'}</td>
                      <td className="py-2 pr-3">{u.plain(tr.hBepM, 'head') || '--'}</td>
                      <td className="py-2 pr-3">{tr.etaBepPct ?? '--'}%</td>
                      <td className="py-2 pr-3">{u.plain(tr.pBepKw, 'power') || '--'}</td>
                      <td className="py-2 pr-3">{u.plain(tr.npshrAtBepM, 'head') || '--'}</td>
                      <td className="py-2 pr-3 text-ink-muted">{tr.modificationsApplied?.join(', ') || 'none'}</td>
                      <td className="py-2 pr-3 text-ink-muted cursor-pointer" onClick={() => hasData && setExpandedResult(isExpanded ? null : tr.id)}>
                        {hasData ? <button type="button" aria-expanded={isExpanded} className="link">{isExpanded ? 'Hide' : 'Show'} {(tr.dataPointsAfter?.length || 0)} pts</button> : '--'}
                      </td>
                      <td className="py-2">
                        <button onClick={async () => {
                          if (await confirmDialog('Delete this test result?')) {
                            await deleteTestResult(tr.id);
                            onDeleted?.();
                          }
                        }} className="text-xs text-bad underline decoration-bad-line underline-offset-2">Delete</button>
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
    </Fold>
  );
}

// ─── Modification Form ─────────────────────────────────────────────

function ModificationForm({ targetType, targetId, nextSeq, onSave }: {
  targetType: 'impeller' | 'volute'; targetId: string; nextSeq: number; onSave: () => Promise<void>;
}) {
  const { createModification } = useGeometryStore();
  const [f, setF] = useState({
    modificationCode: '', modificationCategory: targetType === 'impeller' ? 'trim' : 'cutwater', sequenceOrder: String(nextSeq),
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
        // The record requires parameters; the typed form has none beyond the before and after values.
        parameters: {},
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
    <form onSubmit={submit} className="my-4 space-y-4 rounded-lg bg-ground p-4">
      <h3 className="text-sm font-semibold text-ink">New Modification</h3>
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
          <span className="text-xs font-medium text-ink-soft">Before values:</span>
          <div className="flex gap-1 mt-1">
            <input placeholder="key" value={f.beforeKey} onChange={e => set('beforeKey', e.target.value)}
              className="field min-w-0 flex-1" />
            <input placeholder="value" value={f.beforeVal} onChange={e => set('beforeVal', e.target.value)} type="number"
              className="field !w-24" />
            <button type="button" onClick={addBefore} className="btn px-3">+</button>
          </div>
          {beforePairs.map(([k, v], i) => (
            <div key={i} className="flex items-center gap-1 mt-1 text-xs tabular-nums text-ink-muted">
              <span>{k}: {v}</span>
              <button type="button" onClick={() => setBeforePairs(beforePairs.filter((_, j) => j !== i))} className="text-bad ml-1">&times;</button>
            </div>
          ))}
        </div>
        <div>
          <span className="text-xs font-medium text-ink-soft">After values:</span>
          <div className="flex gap-1 mt-1">
            <input placeholder="key" value={f.afterKey} onChange={e => set('afterKey', e.target.value)}
              className="field min-w-0 flex-1" />
            <input placeholder="value" value={f.afterVal} onChange={e => set('afterVal', e.target.value)} type="number"
              className="field !w-24" />
            <button type="button" onClick={addAfter} className="btn px-3">+</button>
          </div>
          {afterPairs.map(([k, v], i) => (
            <div key={i} className="flex items-center gap-1 mt-1 text-xs tabular-nums text-ink-muted">
              <span>{k}: {v}</span>
              <button type="button" onClick={() => setAfterPairs(afterPairs.filter((_, j) => j !== i))} className="text-bad ml-1">&times;</button>
            </div>
          ))}
        </div>
      </div>

      <button type="submit" disabled={saving}
        className="btn btn-primary">
        {saving ? 'Saving...' : 'Add Modification'}
      </button>
    </form>
  );
}


// ─── Test Result Form ──────────────────────────────────────────────

function TestResultForm({ own, ownId, partners, onSave }: {
  own: GeometryKind; ownId: string; partners: TestPartner[]; onSave: () => Promise<void>;
}) {
  const { createTestResult } = useGeometryStore();
  const [f, setF] = useState({
    partnerId: partners[0]?.id ?? '',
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
        impellerGeometryId: own === 'impeller' ? ownId : f.partnerId,
        voluteGeometryId: own === 'volute' ? ownId : f.partnerId,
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
    <form onSubmit={submit} className="my-4 space-y-4 rounded-lg bg-ground p-4">
      <h3 className="text-sm font-semibold text-ink">New Test Result</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <label className="block">
          <span className="field-label">{own === 'impeller' ? 'Volute' : 'Impeller'} *</span>
          <select value={f.partnerId} onChange={e => set('partnerId', e.target.value)} required
            className="field">
            {partners.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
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
        className="btn btn-primary">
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
      <span className="text-xs font-medium text-ink-soft">{label} ({points.length}/20 pts)</span>
      <span className="block text-xs text-ink-muted">
        Q in {u.label('flow')}, H and NPSHr in {u.label('head')}, P in {u.label('power')}, {'\u03B7'} in %. Paste rows from a spreadsheet into any box, or press Enter to add a point.
      </span>
      <div className="mt-1 flex flex-wrap gap-1">
        <input aria-label="Flow" placeholder="Q" value={newPt.q} onChange={e => setNewPt({ ...newPt, q: e.target.value })} type="number"
          className="field min-w-[4.5rem] flex-1 basis-0 !px-2" />
        <input aria-label="Head" placeholder="H" value={newPt.h} onChange={e => setNewPt({ ...newPt, h: e.target.value })} type="number"
          className="field min-w-[4.5rem] flex-1 basis-0 !px-2" />
        <input aria-label="Power" placeholder="P" value={newPt.p} onChange={e => setNewPt({ ...newPt, p: e.target.value })} type="number"
          className="field min-w-[4.5rem] flex-1 basis-0 !px-2" />
        <input aria-label="Efficiency" placeholder="&eta;" value={newPt.eta} onChange={e => setNewPt({ ...newPt, eta: e.target.value })} type="number"
          className="field min-w-[4.5rem] flex-1 basis-0 !px-2" />
        <input aria-label="NPSH required" placeholder="NPSHr" value={newPt.npshr} onChange={e => setNewPt({ ...newPt, npshr: e.target.value })} type="number"
          className="field min-w-[4.5rem] flex-1 basis-0 !px-2" />
        <button type="button" onClick={onAdd} disabled={!canAdd}
          className="btn px-3">+</button>
      </div>
      {points.length > 0 && (
        <div className="mt-1 max-h-32 overflow-y-auto">
          <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-xs tabular-nums text-ink-muted">
            <tbody>
              {points.map((pt, i) => (
                <tr key={i}>
                  <td className="pr-1">{u.plain(pt.q, 'flow')}</td>
                  <td className="pr-1">{u.plain(pt.h, 'head')}</td>
                  <td className="pr-1">{u.plain(pt.p, 'power')}</td>
                  <td className="pr-1">{pt.eta}</td>
                  <td className="pr-1">{u.plain(pt.npshr, 'head')}</td>
                  <td><button type="button" onClick={() => setPoints(points.filter((_, j) => j !== i))} className="text-bad">&times;</button></td>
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
  h:     { label: 'Head',       unit: 'm',  color: CHART.head },
  p:     { label: 'Power',      unit: 'kW', color: CHART.power },
  eta:   { label: 'Efficiency', unit: '%',  color: CHART.efficiency },
  npshr: { label: 'NPSHr',     unit: 'm',  color: CHART.npsh },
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
    <div className="space-y-4 border-t border-line pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-sm font-semibold text-ink">
            Test data at {u.val(result.d2ActualMm, 'length')}
            {result.modificationsApplied && result.modificationsApplied.length > 0
              ? ` (${result.modificationsApplied.join(' + ')})`
              : ' (Baseline)'}
          </h3>
          {hasBefore && <span className="text-xs text-ink-muted">Before: {before!.length} pts</span>}
          {hasAfter && <span className="text-xs text-ink-muted">After: {after!.length} pts</span>}
        </div>
        <div className="flex gap-1">
          <button onClick={() => setActiveTab('charts')}
            aria-pressed={activeTab === 'charts'}
            className={`border-b-[3px] px-2 py-1 text-sm ${activeTab === 'charts' ? 'border-marker font-medium text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>Charts</button>
          <button onClick={() => setActiveTab('data')}
            aria-pressed={activeTab === 'data'}
            className={`border-b-[3px] px-2 py-1 text-sm ${activeTab === 'data' ? 'border-marker font-medium text-ink' : 'border-transparent text-ink-muted hover:text-ink'}`}>Data</button>
        </div>
      </div>
      {activeTab === 'charts' ? (
        <div className="grid grid-cols-1 gap-x-8 gap-y-6 lg:grid-cols-2">
          {(Object.keys(CURVE_LABELS) as CurveKey[]).map(key => (
            <BeforeAfterChart key={key} curveKey={key} before={before} after={after} />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {hasBefore && <div><h5 className="mb-2 text-sm font-medium text-ink">Before ({before!.length} pts)</h5><DataPointTable points={before!} /></div>}
          {hasAfter && <div><h5 className="mb-2 text-sm font-medium text-ink">After ({after!.length} pts)</h5><DataPointTable points={after!} /></div>}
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
    const H = 260;
    const margin = { top: 32, right: 12, bottom: 44, left: 40 };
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

    gridLines(g, 'y', y, 5, w);
    gridLines(g, 'x', x, 6, h);
    g.append('g').attr('transform', `translate(0,${h})`).call(d3.axisBottom(x).ticks(6).tickSize(4).tickSizeOuter(0)).call(s => styleAxis(s));
    g.append('g').call(d3.axisLeft(y).ticks(5).tickSize(0).tickPadding(8)).call(s => styleAxis(s, { color: info.color, line: false }));

    // Before is dashed with open points, after is solid with filled ones
    const line = d3.line<TestDataPoint>().x(d => x(d.q)).y(d => y(d[curveKey])).curve(d3.curveMonotoneX);
    if (hasBefore) {
      g.append('path').datum(before!).attr('d', line).attr('fill', 'none').attr('stroke', info.color)
        .attr('stroke-width', 1.5).attr('stroke-dasharray', '5,4');
      g.selectAll('.dot-b').data(before!).join('circle').attr('cx', d => x(d.q)).attr('cy', d => y(d[curveKey]))
        .attr('r', 3).attr('fill', '#fff').attr('stroke', info.color).attr('stroke-width', 1.5);
    }
    if (hasAfter) {
      g.append('path').datum(after!).attr('d', line).attr('fill', 'none').attr('stroke', info.color).attr('stroke-width', 2.5);
      g.selectAll('.dot-a').data(after!).join('circle').attr('cx', d => x(d.q)).attr('cy', d => y(d[curveKey]))
        .attr('r', 4).attr('fill', info.color).attr('stroke', '#fff').attr('stroke-width', 1.5);
    }

    svg.append('text').attr('x', 0).attr('y', 14)
      .attr('fill', info.color).attr('font-size', 13).attr('font-weight', 600).text(`${info.label} (${info.unit})`);
    svg.append('text').attr('x', margin.left + w / 2).attr('y', H - 6).attr('text-anchor', 'middle')
      .attr('fill', CHART.ink).attr('font-size', 13).attr('font-weight', 600).text(`Flow (${flowUnit})`);

    // Legend on the title line, clear of the data
    const key = (left: number, name: string, dashed: boolean) => {
      const lg = svg.append('g').attr('transform', `translate(${left},10)`);
      lg.append('line').attr('x2', 20).attr('stroke', info.color).attr('stroke-width', dashed ? 1.5 : 2.5).attr('stroke-dasharray', dashed ? '5,4' : null);
      lg.append('text').attr('x', 25).attr('y', 4).attr('fill', CHART.label).attr('font-size', 12).text(name);
    };
    if (hasBefore) key(W - (hasAfter ? 140 : 72), 'Before', true);
    if (hasAfter) key(W - 60, 'After', false);

    // Crosshair
    const crossLine = g.append('line').attr('y1', 0).attr('y2', h).attr('stroke', CHART.ink).attr('stroke-width', 1).attr('opacity', 0.55).style('display', 'none');
    const tooltip = svg.append('g').style('display', 'none');
    const tooltipBg = tooltip.append('rect').attr('fill', '#fff').attr('stroke', CHART.axis).attr('rx', 4);
    const tooltipText = tooltip.append('text').attr('fill', CHART.ink).attr('font-size', 12);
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
        const lines: string[] = [`Flow: ${qVal.toFixed(1)}`];
        if (hasBefore) { const pt = findNearest(before!, qVal); if (pt) lines.push(`Before: ${pt[curveKey].toFixed(1)} ${info.unit}`); }
        if (hasAfter) { const pt = findNearest(after!, qVal); if (pt) lines.push(`After: ${pt[curveKey].toFixed(1)} ${info.unit}`); }
        if (hasBefore && hasAfter) {
          const bPt = findNearest(before!, qVal); const aPt = findNearest(after!, qVal);
          if (bPt && aPt) { const delta = aPt[curveKey] - bPt[curveKey]; lines.push(`\u0394: ${delta >= 0 ? '+' : ''}${delta.toFixed(1)}`); }
        }
        tooltipText.selectAll('tspan').remove();
        lines.forEach((l, i) => tooltipText.append('tspan').attr('x', 6).attr('dy', i === 0 ? 15 : 16).text(l));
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
        <thead className="sticky top-0 bg-white">
          <tr className="text-ink-muted border-b border-line">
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
            <tr key={i} className="border-b border-line text-ink-soft tabular-nums">
              <td className="py-1 pr-2 text-ink-muted">{i + 1}</td>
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

export function Inp({ label, name, value, onChange, type = 'text', required = false, q }: {
  label: string; name: string; value: string; onChange: (n: string, v: string) => void; type?: string; required?: boolean;
  /** Physical quantity: the field is then shown and typed in the selected units, stored in metric. */
  q?: Quantity;
}) {
  if (q) return <UnitInput label={label} q={q} value={value} required={required} onChange={v => onChange(name, v)} />;
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <input type={type} value={value} required={required} onChange={e => onChange(name, e.target.value)} className="field" />
    </label>
  );
}
