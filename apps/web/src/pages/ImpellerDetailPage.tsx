import { Loading } from '../components/Loading';
import { useEffect, useCallback, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useParams } from 'react-router-dom';
import { useUnits, type Quantity } from '../lib/units';
import { useGeometryStore, type ImpellerGeometry } from '../stores/geometryStore';
import { apiGet } from '../lib/api';
import { humanize } from '../lib/labels';
import { Fold } from '../components/Fold';
import { DocumentLinks } from '../components/DocumentLinks';
import { ImpellerPlanSketch, ImpellerSectionSketch, type ImpellerSketchDims } from '../components/geometry/Sketches';
import { useSettled } from '../lib/useSettled';
import { GeometryEngineering } from '../components/geometry/GeometryEngineering';
import { Inp, ModificationHistory, TestResults, nextModificationSeq } from '../components/geometry/GeometryRecords';
import { ScalingLineage } from '../components/ScalingLineage';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const numOrNull = (v: unknown) => (v == null || v === '' || !isFinite(Number(v)) ? null : Number(v));

/** The dimensions the sketches use, from an impeller record. */
export function sketchDims(i: { [K in 'd2MaxMm' | 'b2Mm' | 'd1Mm' | 'dHubMm' | 'beta1HubDeg' | 'beta1ShroudDeg' | 'beta2Deg' | 'z' | 'thetaWrapDeg' | 't2Mm']?: unknown }, d2Marked?: number | null): ImpellerSketchDims {
  const b1h = numOrNull(i.beta1HubDeg), b1s = numOrNull(i.beta1ShroudDeg);
  return {
    d2: numOrNull(i.d2MaxMm), b2: numOrNull(i.b2Mm), d1: numOrNull(i.d1Mm), dHub: numOrNull(i.dHubMm),
    beta1: b1h != null && b1s != null ? (b1h + b1s) / 2 : b1h ?? b1s,
    beta2: numOrNull(i.beta2Deg), z: numOrNull(i.z), wrap: numOrNull(i.thetaWrapDeg), t2: numOrNull(i.t2Mm),
    d2Marked,
  };
}

export function ImpellerDetailPage() {
  const { impellerId } = useParams<{ impellerId: string }>();
  const store = useGeometryStore();
  const { modifications, fetchModifications, fetchTestResults, volutes, fetchVolutes } = store;
  const [impeller, setImpeller] = useState<ImpellerGeometry | null>(null);
  useDocumentTitle(impeller ? `Impeller ${impeller.patternNumber}` : 'Impeller');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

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
    return <Loading>Loading impeller...</Loading>;
  }

  const modelId = impeller.modelId;

  return (
    <div className="space-y-6">
      <Breadcrumbs className="!-mb-3" items={[{ label: 'Geometry', to: '/geometry' }, ...(modelId ? [{ label: impeller.model?.modelCode ?? 'Model', to: `/geometry/models/${modelId}` }] : []), { label: `Impeller ${impeller.patternNumber}` }]} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-ink">
          {impeller.patternNumber} <span className="ml-1 text-base font-normal text-ink-muted">Rev {impeller.revision}</span>
        </h1>
        <button onClick={() => setEditing(!editing)} className="btn ml-auto">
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
        <div className="card p-4 sm:p-5">
          <h2 className="mb-4 text-base font-semibold text-ink">Geometry Parameters</h2>
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-3">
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
          <div className="mt-6 grid items-center gap-6 sm:grid-cols-2">
            <ImpellerSectionSketch g={sketchDims(impeller)} />
            <ImpellerPlanSketch g={sketchDims(impeller)} />
          </div>
          <p className="mt-3 text-xs text-ink-muted">Drawn to scale from these dimensions. A value in the wrong field shows up here.</p>
        </div>
      )}

      {!editing && (
        <GeometryEngineering
          focus="impeller" impeller={impeller} modelId={impeller.modelId || null}
          nextSeq={nextModificationSeq(modifications)}
          onRecorded={reload}
        />
      )}

      {/* Drawings, CAD models and other documents for this pattern */}
      <Fold title="Drawings and CAD" note="Shown on the BOM line of every pump built with this impeller">
        <DocumentLinks ownerKind="impeller" ownerId={impeller.id} />
      </Fold>

      <ModificationHistory targetType="impeller" targetId={impellerId!} onSaved={reload} />

      <TestResults
        own="impeller" ownId={impellerId!}
        partners={volutes.map(v => ({ id: v.id, label: v.patternNumber }))}
        onSaved={reload}
      />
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
  const typed = useSettled(f);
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
    <form onSubmit={submit} className="card p-4 sm:p-5 space-y-3">
      <h2 className="text-base font-semibold text-ink">Edit Geometry Parameters</h2>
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
      <div className="grid gap-4 sm:grid-cols-2 items-center border-t border-line pt-4" data-testid="live-sketch">
        <ImpellerSectionSketch g={sketchDims(typed)} />
        <ImpellerPlanSketch g={sketchDims(typed)} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          <input type="checkbox" checked={f.hasBackVanes} onChange={e => set('hasBackVanes', e.target.checked)} />
          Back vanes
        </label>
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onCancel} className="btn">Cancel</button>
          <button type="submit" disabled={saving} className="btn btn-primary">
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </form>
  );
}

function GSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="border-b border-line-strong pb-1 text-sm font-medium text-ink">{title}</h3>
      <div className="divide-y divide-line">{children}</div>
    </div>
  );
}

function GRow({ label, value, unit, q }: { label: string; value: string | number | null | undefined; unit?: string; q?: Quantity }) {
  const u = useUnits();
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-ink-muted">{label}</span>
      <span className="text-right font-medium tabular-nums text-ink">
        {value == null ? '--' : q ? u.val(value, q) : `${value}${unit ? ` ${unit}` : ''}`}
      </span>
    </div>
  );
}
