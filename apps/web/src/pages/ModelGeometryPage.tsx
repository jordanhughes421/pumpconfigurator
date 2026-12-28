import { useEffect, useState } from 'react';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { useParams, Link, useLocation } from 'react-router-dom';
import { apiGet } from '../lib/api';
import { scalingText, type ScalingSource } from './ScaleModelPage';
import { useUnits } from '../lib/units';
import { useGeometryStore } from '../stores/geometryStore';
import { confirmDialog } from '../components/ConfirmDialog';
import { Inp } from '../components/geometry/GeometryRecords';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function ModelGeometryPage() {
  useDocumentTitle('Model geometry');
  const u = useUnits();
  const { modelId } = useParams<{ modelId: string }>();
  const {
    impellers, volutes, loading,
    fetchImpellers, fetchVolutes,
    createImpeller, deleteImpeller,
    createVolute, deleteVolute,
  } = useGeometryStore();
  const [showImpForm, setShowImpForm] = useState(false);
  const [showVolForm, setShowVolForm] = useState(false);
  const [info, setInfo] = useState<ScalingSource | null>(null);
  const justScaled = (useLocation().state as { justScaled?: boolean } | null)?.justScaled === true;

  useEffect(() => {
    setInfo(null);
    if (modelId) apiGet<ScalingSource>(`/api/geometry/models/${modelId}/scaling`).then(setInfo).catch(() => {});
  }, [modelId]);

  useEffect(() => {
    if (modelId) {
      fetchImpellers(modelId);
      fetchVolutes(modelId);
    }
  }, [modelId, fetchImpellers, fetchVolutes]);

  const modelCode = info?.model_code || impellers[0]?.model?.modelCode || volutes[0]?.model?.modelCode || 'Model';

  return (
    <div className="space-y-6">
      <Breadcrumbs className="!-mb-3" items={[{ label: 'Geometry', to: '/geometry' }, { label: modelCode }]} />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold text-ink">{modelCode}</h1>
        <div className="ml-auto flex flex-wrap gap-2">
          <Link to={`/catalog/models/${modelId}`}
            className="btn">Model setup</Link>
          <Link to={`/geometry/models/${modelId}/scale`}
            className="btn">Scale to a new size</Link>
        </div>
      </div>

      {justScaled && info?.scaled_from && (
        <div role="status" className="rounded-lg bg-ok-soft p-3 text-sm text-ok">
          {modelCode} was created with its sizes, curves and castings. Next, build its parts list and part numbers in{' '}
          <Link to={`/catalog/models/${modelId}`} className="link">Model setup</Link>.
        </div>
      )}

      {info && (info.scaled_from || info.scaled_versions.length > 0) && (
        <div className="space-y-1 text-sm text-ink-soft">
          {info.scaled_from && (
            <p>
              Scaled from{' '}
              <Link to={`/geometry/models/${info.scaled_from.id}`} className="link">{info.scaled_from.model_code}</Link>
              {scalingText(info.scale_factor, info.scale_speed_ratio) && <span className="text-ink-muted"> ({scalingText(info.scale_factor, info.scale_speed_ratio)})</span>}
              . Curves are predicted by similarity until replaced by test curves.
            </p>
          )}
          {info.scaled_versions.length > 0 && (
            <p>
              Scaled versions:{' '}
              {info.scaled_versions.map((v, i) => (
                <span key={v.id}>
                  {i > 0 && ', '}
                  <Link to={`/geometry/models/${v.id}`} className="link">{v.model_code}</Link>
                  {scalingText(v.scale_factor, v.scale_speed_ratio) && <span className="text-ink-muted"> ({scalingText(v.scale_factor, v.scale_speed_ratio)})</span>}
                </span>
              ))}
            </p>
          )}
        </div>
      )}

      {loading && impellers.length === 0 && volutes.length === 0 && (
        <p className="text-ink-muted text-sm">Loading...</p>
      )}

      {/* Impellers */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Impeller Geometries ({impellers.length})</h2>
          <button onClick={() => setShowImpForm(!showImpForm)}
            className="btn">
            {showImpForm ? 'Cancel' : '+ Add Impeller'}
          </button>
        </div>

        {showImpForm && (
          <ImpellerForm modelId={modelId!} onCreate={async (data) => {
            await createImpeller(data);
            setShowImpForm(false);
            fetchImpellers(modelId);
          }} />
        )}

        {impellers.length > 0 && (
          <table role="table" className="stack-table mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-line-strong text-left text-xs text-ink-muted">
                <th className="py-2 pr-4 font-normal">Pattern</th>
                <th className="px-4 py-2 text-right font-normal">D2</th>
                <th className="px-4 py-2 text-right font-normal">Vanes</th>
                <th className="px-4 py-2 text-right font-normal">Outlet angle</th>
                <th className="px-4 py-2 text-right font-normal">Tests</th>
                <th className="px-4 py-2 text-right font-normal">Modifications</th>
                <th className="py-2 pl-4"><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-line">
              {impellers.map(imp => (
                <tr key={imp.id} role="row">
                  <td role="cell" className="py-3 pr-4">
                    <Link to={`/geometry/impellers/${imp.id}`} className="link text-base font-semibold">{imp.patternNumber}</Link>
                    <span className="ml-2 text-sm text-ink-muted">Rev {imp.revision}</span>
                  </td>
                  <td role="cell" data-label="D2" className="px-4 py-3 text-right text-ink">{u.val(imp.d2MaxMm, 'length')}</td>
                  <td role="cell" data-label="Vanes" className="px-4 py-3 text-right text-ink">{imp.z ?? '--'}</td>
                  <td role="cell" data-label="Outlet angle" className="px-4 py-3 text-right text-ink">{imp.beta2Deg ? `${imp.beta2Deg}°` : '--'}</td>
                  <td role="cell" data-label="Tests" className="px-4 py-3 text-right text-ink">{imp.testResults.length}</td>
                  <td role="cell" data-label="Modifications" className="px-4 py-3 text-right text-ink">{imp.modifications.length}</td>
                  <td role="cell" className="stack-end py-3 pl-4 text-right">
                    <button onClick={async () => {
                      if (await confirmDialog(`Delete impeller ${imp.patternNumber}? This will also delete associated modifications and test results.`)) {
                        await deleteImpeller(imp.id);
                      }
                    }} className="py-1 text-xs text-bad underline decoration-bad-line underline-offset-2">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {impellers.length === 0 && !loading && !showImpForm && (
          <p className="mt-2 text-sm text-ink-muted">No impeller geometries recorded.</p>
        )}
      </section>

      {/* Volutes */}
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Volute Geometries ({volutes.length})</h2>
          <button onClick={() => setShowVolForm(!showVolForm)}
            className="btn">
            {showVolForm ? 'Cancel' : '+ Add Volute'}
          </button>
        </div>

        {showVolForm && (
          <VoluteForm modelId={modelId!} onCreate={async (data) => {
            await createVolute(data);
            setShowVolForm(false);
            fetchVolutes(modelId);
          }} />
        )}

        {volutes.length > 0 && (
          <table role="table" className="stack-table mt-2 w-full text-sm">
            <thead>
              <tr className="border-b border-line-strong text-left text-xs text-ink-muted">
                <th className="py-2 pr-4 font-normal">Pattern</th>
                <th className="px-4 py-2 text-right font-normal">Throat area</th>
                <th className="px-4 py-2 text-right font-normal">Cutwater gap</th>
                <th className="px-4 py-2 text-right font-normal">Tests</th>
                <th className="px-4 py-2 text-right font-normal">Modifications</th>
                <th className="py-2 pl-4"><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-line">
              {volutes.map(vol => (
                <tr key={vol.id} role="row">
                  <td role="cell" className="py-3 pr-4">
                    <Link to={`/geometry/volutes/${vol.id}`} className="link text-base font-semibold">{vol.patternNumber}</Link>
                    {vol.voluteType && <span className="ml-2 text-sm text-ink-muted">{vol.voluteType}</span>}
                  </td>
                  <td role="cell" data-label="Throat area" className="px-4 py-3 text-right text-ink">{vol.a3Mm2 ? u.val(vol.a3Mm2, 'area') : '--'}</td>
                  <td role="cell" data-label="Cutwater gap" className="px-4 py-3 text-right text-ink">{vol.deltaCwMm ? u.val(vol.deltaCwMm, 'length') : '--'}</td>
                  <td role="cell" data-label="Tests" className="px-4 py-3 text-right text-ink">{vol.testResults.length}</td>
                  <td role="cell" data-label="Modifications" className="px-4 py-3 text-right text-ink">{vol.modifications.length}</td>
                  <td role="cell" className="stack-end py-3 pl-4 text-right">
                    <button onClick={async () => {
                      if (await confirmDialog(`Delete volute ${vol.patternNumber}? This will also delete associated modifications and test results.`)) {
                        await deleteVolute(vol.id);
                      }
                    }} className="py-1 text-xs text-bad underline decoration-bad-line underline-offset-2">Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {volutes.length === 0 && !loading && !showVolForm && (
          <p className="mt-2 text-sm text-ink-muted">No volute geometries recorded.</p>
        )}
      </section>
    </div>
  );
}

// ─── Form helpers ──────────────────────────────────────────────────

function Chk({ label, name, checked, onChange }: {
  label: string; name: string; checked: boolean; onChange: (n: string, v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-ink-soft">
      <input type="checkbox" checked={checked} onChange={e => onChange(name, e.target.checked)}
 />
      {label}
    </label>
  );
}

// ─── Impeller Create Form ──────────────────────────────────────────

function ImpellerForm({ modelId, onCreate }: { modelId: string; onCreate: (data: any) => Promise<void> }) {
  const [f, setF] = useState({
    patternNumber: '', revision: 'A', d2MaxMm: '', b2Mm: '', d1Mm: '', dHubMm: '',
    beta1HubDeg: '', beta1ShroudDeg: '', b1Mm: '', z: '', beta2Deg: '',
    thetaWrapDeg: '', t1Mm: '', t2Mm: '', a2TotalMm2: '',
    shroudType: 'closed', bladeProfileType: 'single_arc', hasBackVanes: false,
  });
  const [saving, setSaving] = useState(false);

  const set = (n: string, v: string | boolean) => setF(prev => ({ ...prev, [n]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreate({
        modelId,
        patternNumber: f.patternNumber,
        revision: f.revision,
        d2MaxMm: Number(f.d2MaxMm),
        b2Mm: f.b2Mm ? Number(f.b2Mm) : null,
        d1Mm: f.d1Mm ? Number(f.d1Mm) : null,
        dHubMm: f.dHubMm ? Number(f.dHubMm) : null,
        beta1HubDeg: f.beta1HubDeg ? Number(f.beta1HubDeg) : null,
        beta1ShroudDeg: f.beta1ShroudDeg ? Number(f.beta1ShroudDeg) : null,
        b1Mm: f.b1Mm ? Number(f.b1Mm) : null,
        z: f.z ? Number(f.z) : null,
        beta2Deg: f.beta2Deg ? Number(f.beta2Deg) : null,
        thetaWrapDeg: f.thetaWrapDeg ? Number(f.thetaWrapDeg) : null,
        t1Mm: f.t1Mm ? Number(f.t1Mm) : null,
        t2Mm: f.t2Mm ? Number(f.t2Mm) : null,
        a2TotalMm2: f.a2TotalMm2 ? Number(f.a2TotalMm2) : null,
        shroudType: f.shroudType,
        bladeProfileType: f.bladeProfileType,
        hasBackVanes: f.hasBackVanes,
      });
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="my-4 space-y-4 rounded-lg bg-ground p-4">
      <h3 className="text-sm font-semibold text-ink">New Impeller Geometry</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Inp label="Pattern Number *" name="patternNumber" value={f.patternNumber} onChange={set} required />
        <Inp label="Revision" name="revision" value={f.revision} onChange={set} />
        <Inp label="D2 max *" q="length" name="d2MaxMm" value={f.d2MaxMm} onChange={set} type="number" required />
        <Inp label="b2" q="length" name="b2Mm" value={f.b2Mm} onChange={set} type="number" />
        <Inp label="D1" q="length" name="d1Mm" value={f.d1Mm} onChange={set} type="number" />
        <Inp label="D hub" q="length" name="dHubMm" value={f.dHubMm} onChange={set} type="number" />
        <Inp label="b1" q="length" name="b1Mm" value={f.b1Mm} onChange={set} type="number" />
        <Inp label="Z (vanes)" name="z" value={f.z} onChange={set} type="number" />
        <Inp label="&beta;1 hub (&deg;)" name="beta1HubDeg" value={f.beta1HubDeg} onChange={set} type="number" />
        <Inp label="&beta;1 shroud (&deg;)" name="beta1ShroudDeg" value={f.beta1ShroudDeg} onChange={set} type="number" />
        <Inp label="&beta;2 (&deg;)" name="beta2Deg" value={f.beta2Deg} onChange={set} type="number" />
        <Inp label="&theta; wrap (&deg;)" name="thetaWrapDeg" value={f.thetaWrapDeg} onChange={set} type="number" />
        <Inp label="t1" q="length" name="t1Mm" value={f.t1Mm} onChange={set} type="number" />
        <Inp label="t2" q="length" name="t2Mm" value={f.t2Mm} onChange={set} type="number" />
        <Inp label="A2 total" q="area" name="a2TotalMm2" value={f.a2TotalMm2} onChange={set} type="number" />
        <Inp label="Shroud type" name="shroudType" value={f.shroudType} onChange={set} />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Chk label="Has back vanes" name="hasBackVanes" checked={f.hasBackVanes} onChange={(n, v) => set(n, v)} />
        <button type="submit" disabled={saving}
          className="btn btn-primary ml-auto">
          {saving ? 'Saving...' : 'Create Impeller'}
        </button>
      </div>
    </form>
  );
}

// ─── Volute Create Form ────────────────────────────────────────────

function VoluteForm({ modelId, onCreate }: { modelId: string; onCreate: (data: any) => Promise<void> }) {
  const [f, setF] = useState({
    patternNumber: '', voluteType: 'single', a3Mm2: '', b3Mm: '', d3Mm: '',
    deltaCwMm: '', thetaCwDeg: '', cwLipProfile: 'sharp',
    hasSplitter: false, hasDiffuserVanes: false,
  });
  const [saving, setSaving] = useState(false);

  const set = (n: string, v: string | boolean) => setF(prev => ({ ...prev, [n]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreate({
        modelId,
        patternNumber: f.patternNumber,
        voluteType: f.voluteType,
        a3Mm2: f.a3Mm2 ? Number(f.a3Mm2) : null,
        b3Mm: f.b3Mm ? Number(f.b3Mm) : null,
        d3Mm: f.d3Mm ? Number(f.d3Mm) : null,
        deltaCwMm: f.deltaCwMm ? Number(f.deltaCwMm) : null,
        thetaCwDeg: f.thetaCwDeg ? Number(f.thetaCwDeg) : null,
        cwLipProfile: f.cwLipProfile,
        hasSplitter: f.hasSplitter,
        hasDiffuserVanes: f.hasDiffuserVanes,
      });
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={submit} className="my-4 space-y-4 rounded-lg bg-ground p-4">
      <h3 className="text-sm font-semibold text-ink">New Volute Geometry</h3>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Inp label="Pattern Number *" name="patternNumber" value={f.patternNumber} onChange={set} required />
        <Inp label="Volute type" name="voluteType" value={f.voluteType} onChange={set} />
        <Inp label="A3" q="area" name="a3Mm2" value={f.a3Mm2} onChange={set} type="number" />
        <Inp label="b3" q="length" name="b3Mm" value={f.b3Mm} onChange={set} type="number" />
        <Inp label="D3" q="length" name="d3Mm" value={f.d3Mm} onChange={set} type="number" />
        <Inp label="&delta; cutwater" q="length" name="deltaCwMm" value={f.deltaCwMm} onChange={set} type="number" />
        <Inp label="&theta; cutwater (&deg;)" name="thetaCwDeg" value={f.thetaCwDeg} onChange={set} type="number" />
        <Inp label="CW lip profile" name="cwLipProfile" value={f.cwLipProfile} onChange={set} />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Chk label="Has splitter" name="hasSplitter" checked={f.hasSplitter} onChange={(n, v) => set(n, v)} />
        <Chk label="Has diffuser vanes" name="hasDiffuserVanes" checked={f.hasDiffuserVanes} onChange={(n, v) => set(n, v)} />
        <button type="submit" disabled={saving}
          className="btn btn-primary ml-auto">
          {saving ? 'Saving...' : 'Create Volute'}
        </button>
      </div>
    </form>
  );
}
