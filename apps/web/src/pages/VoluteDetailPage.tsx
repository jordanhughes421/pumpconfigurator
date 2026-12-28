import { Loading } from '../components/Loading';
import { useEffect, useCallback, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useParams } from 'react-router-dom';
import { useUnits, type Quantity } from '../lib/units';
import { useGeometryStore, type VoluteGeometry } from '../stores/geometryStore';
import { apiGet } from '../lib/api';
import { humanize } from '../lib/labels';
import { Fold } from '../components/Fold';
import { DocumentLinks } from '../components/DocumentLinks';
import { throatCount } from '@magnum-opus/shared';
import { VolutePlanSketch, type VoluteSketchDims } from '../components/geometry/Sketches';
import { useSettled } from '../lib/useSettled';
import { GeometryEngineering } from '../components/geometry/GeometryEngineering';
import { Inp, ModificationHistory, TestResults, nextModificationSeq } from '../components/geometry/GeometryRecords';
import { ScalingLineage } from '../components/ScalingLineage';
import { useDocumentTitle } from '../lib/useDocumentTitle';

/** The dimensions the sketch uses, from a volute record or the form it is edited in. */
function voluteSketchDims(
  v: { d3Mm?: unknown; a3Mm2?: unknown; b3Mm?: unknown; voluteType?: string | null; hasSplitter: boolean }, d2: number | null,
): VoluteSketchDims {
  return {
    d3: Number(v.d3Mm) || null, a3: Number(v.a3Mm2) || null, b3: Number(v.b3Mm) || null,
    throats: throatCount({ voluteType: v.voluteType ?? null, hasSplitter: v.hasSplitter }), d2,
  };
}

/** Diameter of the impeller this volute was last tested with. */
const testedD2 = (v: VoluteGeometry) => Number(v.testResults?.[0]?.impellerGeometry?.d2MaxMm) || null;

export function VoluteDetailPage() {
  const { voluteId } = useParams<{ voluteId: string }>();
  const store = useGeometryStore();
  const { modifications, fetchModifications, fetchTestResults, impellers, fetchImpellers } = store;
  const [volute, setVolute] = useState<VoluteGeometry | null>(null);
  useDocumentTitle(volute ? `Volute ${volute.patternNumber}` : 'Volute');
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);

  const reload = useCallback(() => {
    if (!voluteId) return;
    apiGet<VoluteGeometry>(`/api/geometry/volutes/${voluteId}`).then(d => {
      setVolute(d);
      setLoading(false);
    });
    fetchModifications({ voluteGeometryId: voluteId });
    fetchTestResults({ voluteGeometryId: voluteId });
  }, [voluteId, fetchModifications, fetchTestResults]);

  useEffect(() => {
    setLoading(true);
    reload();
    if (voluteId) {
      apiGet<VoluteGeometry>(`/api/geometry/volutes/${voluteId}`).then(d => {
        if (d.modelId) fetchImpellers(d.modelId);
      });
    }
  }, [voluteId, reload, fetchImpellers]);

  if (loading || !volute) {
    return <Loading>Loading volute...</Loading>;
  }

  const modelId = volute.modelId;

  return (
    <div className="space-y-6">
      <Breadcrumbs className="!-mb-3" items={[{ label: 'Geometry', to: '/geometry' }, ...(modelId ? [{ label: volute.model?.modelCode ?? 'Model', to: `/geometry/models/${modelId}` }] : []), { label: `Casing ${volute.patternNumber}` }]} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-ink">
          {volute.patternNumber}
          {volute.voluteType && <span className="ml-2 text-base font-normal text-ink-muted">({volute.voluteType})</span>}
        </h1>
        <button onClick={() => setEditing(!editing)} className="btn ml-auto">
          {editing ? 'Cancel Edit' : 'Edit Geometry'}
        </button>
      </div>

      <ScalingLineage kind="volutes" record={volute} />

      {/* Geometry Parameters (view or edit) */}
      {editing ? (
        <EditVoluteForm volute={volute} onSave={async (data) => {
          await store.updateVolute(volute.id, data);
          setEditing(false);
          reload();
        }} onCancel={() => setEditing(false)} />
      ) : (
        <div className="card grid gap-6 p-4 sm:p-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <div>
            <h2 className="mb-2 text-base font-semibold text-ink">Volute Parameters</h2>
          <div className="divide-y divide-line">
            <Row label="Pattern #" value={volute.patternNumber} />
            <Row label="Volute type" value={humanize(volute.voluteType) || null} />
            <Row label="A3" value={volute.a3Mm2} q="area" />
            <Row label="b3" value={volute.b3Mm} q="length" />
            <Row label="D3" value={volute.d3Mm} q="length" />
            <Row label={'\u03B4 cutwater'} value={volute.deltaCwMm} q="length" />
            <Row label={'\u03B8 cutwater'} value={volute.thetaCwDeg} unit="°" />
            <Row label="CW lip profile" value={volute.cwLipProfile} />
            <Row label="Splitter" value={volute.hasSplitter ? 'Yes' : 'No'} />
            <Row label="Diffuser vanes" value={volute.hasDiffuserVanes ? 'Yes' : 'No'} />
          </div>
          </div>
          <div className="mx-auto w-full max-w-md">
            <VolutePlanSketch g={voluteSketchDims(volute, testedD2(volute))} />
            <p className="mt-1 text-center text-xs text-ink-muted">To scale, with the passage area growing evenly round the casing.</p>
          </div>
        </div>
      )}

      {!editing && (
        <GeometryEngineering
          focus="volute" volute={volute} modelId={volute.modelId || null}
          nextSeq={nextModificationSeq(modifications)}
          onRecorded={reload}
        />
      )}

      {/* Drawings, CAD models and other documents for this pattern */}
      <Fold title="Drawings and CAD" note="Shown on the BOM line of every pump built with this volute">
        <DocumentLinks ownerKind="volute" ownerId={volute.id} />
      </Fold>

      <ModificationHistory targetType="volute" targetId={voluteId!} onSaved={reload} onDeleted={reload} />

      <TestResults
        own="volute" ownId={voluteId!}
        partners={impellers.map(i => ({ id: i.id, label: `${i.patternNumber} Rev ${i.revision}` }))}
        onSaved={reload} onDeleted={reload}
      />
    </div>
  );
}

// ─── Edit Volute Form ──────────────────────────────────────────────

function EditVoluteForm({ volute, onSave, onCancel }: {
  volute: VoluteGeometry; onSave: (data: any) => Promise<void>; onCancel: () => void;
}) {
  const [f, setF] = useState({
    patternNumber: volute.patternNumber,
    voluteType: volute.voluteType ?? '',
    a3Mm2: volute.a3Mm2 ?? '',
    b3Mm: volute.b3Mm ?? '',
    d3Mm: volute.d3Mm ?? '',
    deltaCwMm: volute.deltaCwMm ?? '',
    thetaCwDeg: volute.thetaCwDeg ?? '',
    cwLipProfile: volute.cwLipProfile ?? '',
    hasSplitter: volute.hasSplitter,
    hasDiffuserVanes: volute.hasDiffuserVanes,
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
        patternNumber: f.patternNumber,
        voluteType: f.voluteType || null,
        a3Mm2: toN(f.a3Mm2),
        b3Mm: toN(f.b3Mm),
        d3Mm: toN(f.d3Mm),
        deltaCwMm: toN(f.deltaCwMm),
        thetaCwDeg: toN(f.thetaCwDeg),
        cwLipProfile: f.cwLipProfile || null,
        hasSplitter: f.hasSplitter,
        hasDiffuserVanes: f.hasDiffuserVanes,
      });
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="card p-4 sm:p-5 space-y-3">
      <h2 className="text-base font-semibold text-ink">Edit Volute Parameters</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Inp label="Pattern #" name="patternNumber" value={f.patternNumber} onChange={set} />
        <Inp label="Volute type" name="voluteType" value={f.voluteType} onChange={set} />
        <Inp label="A3" q="area" name="a3Mm2" value={f.a3Mm2} onChange={set} type="number" />
        <Inp label="b3" q="length" name="b3Mm" value={f.b3Mm} onChange={set} type="number" />
        <Inp label="D3" q="length" name="d3Mm" value={f.d3Mm} onChange={set} type="number" />
        <Inp label="&delta; cutwater" q="length" name="deltaCwMm" value={f.deltaCwMm} onChange={set} type="number" />
        <Inp label="&theta; cutwater (&deg;)" name="thetaCwDeg" value={f.thetaCwDeg} onChange={set} type="number" />
        <Inp label="CW lip profile" name="cwLipProfile" value={f.cwLipProfile} onChange={set} />
      </div>
      <div className="mx-auto max-w-sm" data-testid="live-sketch">
        <VolutePlanSketch g={voluteSketchDims(typed, testedD2(volute))} />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          <input type="checkbox" checked={f.hasSplitter} onChange={e => set('hasSplitter', e.target.checked)} />
          Splitter
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-soft">
          <input type="checkbox" checked={f.hasDiffuserVanes} onChange={e => set('hasDiffuserVanes', e.target.checked)} />
          Diffuser vanes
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

function Row({ label, value, unit, q }: { label: string; value: string | number | null | undefined; unit?: string; q?: Quantity }) {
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
