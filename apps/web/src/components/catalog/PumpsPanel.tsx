import { Loading } from '../Loading';
import { EmptyState, emptyPrimary } from '../EmptyState';
import { useEffect, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CurveSetPreview } from '../CurveSetPreview';
import { CurveBuilder } from '../CurveBuilder';
import { CurveGenerate } from '../CurveGenerate';
import { TestCompare } from '../TestCompare';
import { useCatalogStore } from '../../stores/catalogStore';
import type { PumpFamily, PumpModel, PumpSize } from '../../stores/catalogStore';
import { confirmDialog } from '../ConfirmDialog';
import { PumpTypeBadge } from '../PumpTypeBadge';
import { usePumpTypes } from '../../lib/pumpTypes';
import { useUnits } from '../../lib/units';
import { UnitInput } from '../UnitInput';
import { humanize, count } from '../../lib/labels';
import { MoreMenu } from '../MoreMenu';
import { Input, Select } from './fields';

const CURVE_NAMES: Record<string, string> = { HQ: 'Head', EQ: 'Efficiency', PQ: 'Power', NPSHR: 'NPSH required' };

/** A pump size named in the link that opened the catalog (from the configurator or the app-wide search). */
function useLinkedSize(): string | null {
  return (useLocation().state as { size?: string } | null)?.size ?? null;
}

/** The model a link asked to open (from model setup: "Sizes and curves"). */
function useLinkedModel(): string | null {
  return (useLocation().state as { model?: string } | null)?.model ?? null;
}

export function PumpsPanel() {
  const { families, familiesLoading, fetchFamilies, createFamily, updateFamily, deleteFamily, createModel, updateModel, deleteModel } = useCatalogStore();
  const [showCreate, setShowCreate] = useState(false);
  const [editingFamily, setEditingFamily] = useState<PumpFamily | null>(null);
  const [expandedFamily, setExpandedFamily] = useState<string | null>(null);
  const [showCreateModel, setShowCreateModel] = useState<string | null>(null);
  const [editingModel, setEditingModel] = useState<PumpModel | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => { fetchFamilies(); }, [fetchFamilies]);
  // A search shows the matching families open, with only the models that match
  // (all of them when the family's own name or type matches).
  const q = search.trim().toLowerCase();
  const hit = (...v: (string | number | null | undefined)[]) => v.some(x => x != null && String(x).toLowerCase().includes(q));
  const shownFamilies = !q ? families.map(f => ({ f, models: f.models || [] })) : families.flatMap(f => {
    if (hit(f.name, f.hiTypeCode, f.description)) return [{ f, models: f.models || [] }];
    const models = (f.models || []).filter(m => hit(m.modelCode, m.frameSize, ...(m.sizes || []).map(sz => sz.sizeDesignation)));
    return models.length ? [{ f, models }] : [];
  });
  // Open the family that holds the linked size.
  const linkedSize = useLinkedSize();
  useEffect(() => {
    if (!linkedSize) return;
    const fam = families.find(f => (f.models || []).some(m => (m.sizes || []).some(sz => sz.id === linkedSize)));
    if (fam) setExpandedFamily(fam.id);
  }, [linkedSize, families]);
  const linkedModel = useLinkedModel();
  useEffect(() => {
    if (!linkedModel) return;
    const fam = families.find(f => (f.models || []).some(m => m.id === linkedModel));
    if (fam) setExpandedFamily(fam.id);
  }, [linkedModel, families]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-zinc-400">{q ? `${count(shownFamilies.length, 'pump family', 'pump families')} of ${families.length}` : count(families.length, 'pump family', 'pump families')}</p>
          <input
            type="search"
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search family, type, model, size..."
            aria-label="Search pumps"
            className="px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500 w-full sm:w-64"
          />
        </div>
        <Link to="/catalog?tab=import" state={{ importKind: 'pumps' }} className="ml-auto px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:text-white"
          title="Load families, models and sizes from a spreadsheet.">
          Import from Excel
        </Link>
        <button onClick={() => setShowCreate(true)} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500">
          New family
        </button>
      </div>

      {showCreate && (
        <FamilyForm
          onSave={async (data) => { await createFamily(data); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {editingFamily && (
        <FamilyForm
          initial={editingFamily}
          onSave={async (data) => { await updateFamily(editingFamily.id, data); setEditingFamily(null); }}
          onCancel={() => setEditingFamily(null)}
        />
      )}

      {familiesLoading && families.length === 0 ? (
        <Loading>Loading...</Loading>
      ) : families.length === 0 && !showCreate ? (
        <EmptyState
          title="No pump families yet."
          action={<button onClick={() => setShowCreate(true)} className={emptyPrimary}>Add the first family</button>}
        >
          <p>A family groups the models of one pump type. Each model has sizes, and each size carries the curves that selection and the data sheet use.</p>
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {q && shownFamilies.length === 0 && (
            <p className="text-sm text-zinc-500">
              No family, model or size matches "{search.trim()}".{' '}
              <button type="button" onClick={() => setSearch('')} className="text-blue-400 hover:text-blue-300">Clear search</button>
            </p>
          )}
          {shownFamilies.map(({ f, models }, i) => (
            <div key={f.id} style={{ '--i': i } as CSSProperties} className="anim-rise border border-zinc-800 rounded-lg bg-zinc-900">
              <div className="flex flex-wrap items-center justify-between gap-2 p-4">
                <button onClick={() => setExpandedFamily(expandedFamily === f.id ? null : f.id)} className="text-left flex-1">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-zinc-100">{f.name}</span>
                    <PumpTypeBadge code={f.hiTypeCode} />
                    <span className="text-xs text-zinc-500">{humanize(f.flowRegime)} · {humanize(f.orientation).toLowerCase()} · {humanize(f.staging).toLowerCase()}</span>
                    <span className="text-xs text-zinc-600">{count(f.models?.length || 0, 'model')}</span>
                  </div>
                </button>
                <MoreMenu
                  label={`More for ${f.name}`}
                  items={[
                    { label: 'Edit family', onClick: () => setEditingFamily(f) },
                    { label: 'Delete family', danger: true, onClick: async () => { if (await confirmDialog(`Delete family "${f.name}" and all its models?`)) await deleteFamily(f.id); } },
                  ]}
                />
              </div>

              {(expandedFamily === f.id || (q && models.length > 0)) && (
                <div className="border-t border-zinc-800 p-2 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Models</span>
                    <button onClick={() => setShowCreateModel(f.id)} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500">Add model</button>
                  </div>

                  {showCreateModel === f.id && (
                    <ModelForm
                      familyId={f.id}
                      onSave={async (data) => { await createModel(data); setShowCreateModel(null); }}
                      onCancel={() => setShowCreateModel(null)}
                    />
                  )}

                  {editingModel && editingModel.familyId === f.id && (
                    <ModelForm
                      familyId={f.id}
                      initial={editingModel}
                      onSave={async (data) => { await updateModel(editingModel.id, data); setEditingModel(null); }}
                      onCancel={() => setEditingModel(null)}
                    />
                  )}

                  {models.length === 0 ? (
                    <p className="text-xs text-zinc-600">No models yet.</p>
                  ) : (
                    <div className="grid gap-2">
                      {models.map(m => (
                        <ModelCard
                          key={m.id}
                          model={m}
                          onEdit={() => setEditingModel(m)}
                          onDelete={async () => { if (await confirmDialog(`Delete model "${m.modelCode}"?`)) await deleteModel(m.id); }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FamilyForm({ initial, onSave, onCancel }: { initial?: PumpFamily; onSave: (d: any) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [hiTypeCode, setHiTypeCode] = useState(initial?.hiTypeCode || '');
  const [flowRegime, setFlowRegime] = useState(initial?.flowRegime || 'centrifugal');
  const [orientation, setOrientation] = useState(initial?.orientation || 'horizontal');
  const [staging, setStaging] = useState(initial?.staging || 'single');
  const [description, setDescription] = useState(initial?.description || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Only types with a parts list can carry a family: the standard HI types and custom types
  const pumpTypes = usePumpTypes();
  const typeOptions = [
    ...(pumpTypes?.standard ?? []).filter(t => t.parts > 0).map(t => ({ code: t.code, label: t.code })),
    ...(pumpTypes?.custom ?? []).filter(t => t.parts > 0).map(t => ({ code: t.code, label: `${t.code} \u00B7 ${t.name} (custom)` })),
  ];
  if (hiTypeCode && !typeOptions.some(t => t.code === hiTypeCode)) typeOptions.unshift({ code: hiTypeCode, label: `${hiTypeCode} (no parts list)` });

  const handleSubmit = async () => {
    if (!name.trim() || !hiTypeCode.trim()) { setError('Enter a name and choose a pump type'); return; }
    setSaving(true);
    setError('');
    try {
      await onSave({ name: name.trim(), hi_type_code: hiTypeCode.trim(), flow_regime: flowRegime, orientation, staging, description: description || null });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the family');
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="mb-4 p-4 border border-zinc-700 rounded-lg bg-zinc-900 space-y-3">
      <h4 className="text-sm font-medium text-zinc-300">{initial ? 'Edit' : 'New'} Pump Family</h4>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Name" value={name} onChange={setName} autoFocus />
        <label className="block">
          <span className="text-xs text-zinc-400 mb-1 block">Pump type</span>
          <select
            value={hiTypeCode}
            onChange={e => setHiTypeCode(e.target.value)}
            className="w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
          >
            <option value="">Choose a type</option>
            {typeOptions.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>
          <span className="text-[11px] text-zinc-500 mt-1 block">
            Need a type the HI list does not have? <Link to="/catalog?tab=pump-types" className="text-blue-400 hover:text-blue-300">Make a custom type</Link>
          </span>
        </label>
        <Select label="Flow regime" value={flowRegime} onChange={setFlowRegime} options={['centrifugal', 'mixed_flow', 'axial_flow']} />
        <Select label="Orientation" value={orientation} onChange={setOrientation} options={['horizontal', 'vertical']} />
        <Select label="Staging" value={staging} onChange={setStaging} options={['single', 'multi_stage', 'double_suction']} />
        <Input label="Description" value={description} onChange={setDescription} />
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

function ModelForm({ familyId, initial, onSave, onCancel }: { familyId: string; initial?: PumpModel; onSave: (d: any) => Promise<void>; onCancel: () => void }) {
  const [modelCode, setModelCode] = useState(initial?.modelCode || '');
  const [ratedSpeedRpm, setRatedSpeedRpm] = useState(initial?.ratedSpeedRpm?.toString() || '3560');
  const [maxImpeller, setMaxImpeller] = useState(initial?.maxImpellerMm?.toString() || '');
  const [minImpeller, setMinImpeller] = useState(initial?.minImpellerMm?.toString() || '');
  const [frameSize, setFrameSize] = useState(initial?.frameSize || '');
  const [suctionSizeMm, setSuctionSizeMm] = useState(initial?.suctionSizeMm?.toString() || '');
  const [dischargeSizeMm, setDischargeSizeMm] = useState(initial?.dischargeSizeMm?.toString() || '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!modelCode.trim() || !maxImpeller || !minImpeller || !ratedSpeedRpm) return;
    setSaving(true);
    try {
      await onSave({
        family_id: familyId,
        model_code: modelCode.trim(),
        rated_speed_rpm: parseInt(ratedSpeedRpm),
        max_impeller_mm: parseFloat(maxImpeller),
        min_impeller_mm: parseFloat(minImpeller),
        frame_size: frameSize || null,
        suction_size_mm: suctionSizeMm ? parseInt(suctionSizeMm) : null,
        discharge_size_mm: dischargeSizeMm ? parseInt(dischargeSizeMm) : null,
      });
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="p-3 border border-zinc-700 rounded bg-zinc-900/50 space-y-3">
      <h5 className="text-xs font-medium text-zinc-400">{initial ? 'Edit' : 'New'} Model</h5>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input label="Model code" value={modelCode} onChange={setModelCode} autoFocus />
        <Input label="Rated speed (RPM)" value={ratedSpeedRpm} onChange={setRatedSpeedRpm} type="number" />
        <Input label="Frame size" value={frameSize} onChange={setFrameSize} />
        <UnitInput label="Max impeller" q="length" value={maxImpeller} onChange={setMaxImpeller} />
        <UnitInput label="Min impeller" q="length" value={minImpeller} onChange={setMinImpeller} />
        <UnitInput label="Suction size" q="length" value={suctionSizeMm} onChange={setSuctionSizeMm} />
        <UnitInput label="Discharge size" q="length" value={dischargeSizeMm} onChange={setDischargeSizeMm} />
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

// ============================================================================
// MODEL CARD — Expandable model with sizes and curve data
// ============================================================================

function ModelCard({ model, onEdit, onDelete }: { model: PumpModel; onEdit: () => void; onDelete: () => void }) {
  const u = useUnits();
  const linkedSize = useLinkedSize();
  const linkedModel = useLinkedModel();
  const holdsLinked = linkedModel === model.id || (!!linkedSize && (model.sizes || []).some(sz => sz.id === linkedSize));
  const [expanded, setExpanded] = useState(holdsLinked);
  useEffect(() => { if (holdsLinked) setExpanded(true); }, [holdsLinked]);

  return (
    <div className="bg-zinc-800/50 rounded border border-zinc-800">
      <div className="flex flex-wrap items-center justify-between gap-2 p-3">
        <button onClick={() => setExpanded(!expanded)} className="text-left flex-1 flex flex-wrap items-center gap-4">
          <span className="text-xs text-zinc-600">{expanded ? '\u25BC' : '\u25B6'}</span>
          <span className="text-sm font-mono text-zinc-100">{model.modelCode}</span>
          <span className="text-xs text-zinc-500">{Number(model.ratedSpeedRpm)} RPM</span>
          <span className="text-xs text-zinc-500">Impeller: {u.plain(model.minImpellerMm, 'length')}-{u.val(model.maxImpellerMm, 'length')}</span>
          {model.frameSize && <span className="text-xs text-zinc-600">Frame: {model.frameSize}</span>}
          <span className="text-xs text-zinc-600">{count(model.sizes?.length || 0, 'size')}</span>
        </button>
        <div className="flex gap-2">
          <Link to={`/catalog/models/${model.id}`} className="px-2 py-1 text-xs text-blue-400 hover:text-blue-300 bg-zinc-800 rounded whitespace-nowrap">Parts and materials</Link>
          <MoreMenu
            label={`More for ${model.modelCode}`}
            items={[
              { label: 'Edit model', onClick: onEdit },
              { label: 'Delete model', danger: true, onClick: onDelete },
            ]}
          />
        </div>
      </div>
      {expanded && (
        <div className="border-t border-zinc-800 p-1.5 sm:p-3">
          <SizesSection sizes={model.sizes || []} />
        </div>
      )}
    </div>
  );
}

function SizesSection({ sizes }: { sizes: PumpSize[] }) {
  const u = useUnits();
  const linkedSize = useLinkedSize();
  const linkedHere = linkedSize && sizes.some(sz => sz.id === linkedSize) ? linkedSize : null;
  const [expandedSize, setExpandedSize] = useState<string | null>(linkedHere);
  useEffect(() => {
    if (!linkedHere) return;
    setExpandedSize(linkedHere);
    requestAnimationFrame(() => document.getElementById(`size-${linkedHere}`)?.scrollIntoView({ block: 'start' }));
  }, [linkedHere]);

  if (sizes.length === 0) {
    return <p className="text-xs text-zinc-600">No sizes defined.</p>;
  }

  return (
    <div className="space-y-2">
      <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Sizes and curves</span>
      {sizes.map(s => (
        <div key={s.id} id={`size-${s.id}`} className="scroll-mt-4 border border-zinc-700/50 rounded bg-zinc-900/50">
          <button
            onClick={() => setExpandedSize(expandedSize === s.id ? null : s.id)}
            className="w-full text-left p-2 flex flex-wrap items-center gap-4"
          >
            <span className="text-xs text-zinc-600">{expandedSize === s.id ? '\u25BC' : '\u25B6'}</span>
            <span className="text-sm font-mono text-zinc-200">{s.sizeDesignation}</span>
            <span className="text-xs text-zinc-500">{u.val(s.impellerDiameterMm, 'length')}</span>
            <span className="text-xs text-zinc-500">{s.speedRpm} RPM</span>
            {s.ratedFlowM3h && <span className="text-xs text-zinc-500">{u.val(s.ratedFlowM3h, 'flow')}</span>}
            {s.ratedHeadM && <span className="text-xs text-zinc-500">{u.val(s.ratedHeadM, 'head')}</span>}
            {s.ratedEfficiency && <span className="text-xs text-zinc-500">{Number(s.ratedEfficiency)}%</span>}
          </button>
          {expandedSize === s.id && <CurveSection sizeId={s.id} speedRpm={s.speedRpm} impellerDiameterMm={Number(s.impellerDiameterMm)} />}
        </div>
      ))}
    </div>
  );
}

function CurveSection({ sizeId, speedRpm, impellerDiameterMm }: { sizeId: string; speedRpm: number; impellerDiameterMm: number }) {
  const u = useUnits();
  const { curveSets, curveSetsLoading, fetchCurveSets, createCurveSet, updateCurveSet, deleteCurveSet, updateCurveData, createCurveData, deleteCurveData } = useCatalogStore();
  const sets = curveSets[sizeId] || [];
  const [showCreate, setShowCreate] = useState(false);
  const [expandedSet, setExpandedSet] = useState<string | null>(null);
  const [editingCurve, setEditingCurve] = useState<string | null>(null);
  const [showAddCurve, setShowAddCurve] = useState<string | null>(null);
  const [generateFrom, setGenerateFrom] = useState<string | null>(null);
  const [testAgainst, setTestAgainst] = useState<string | null>(null);

  useEffect(() => { fetchCurveSets(sizeId); }, [sizeId, fetchCurveSets]);

  return (
    <div className="border-t border-zinc-700/50 p-1.5 sm:p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-zinc-400 font-medium">Curve sets ({sets.length})</span>
        <button onClick={() => setShowCreate(true)} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500">Add curve set</button>
      </div>

      {showCreate && (
        <CurveSetForm
          defaults={{ speed_rpm: speedRpm, impeller_diameter_mm: impellerDiameterMm }}
          onSave={async (data) => { await createCurveSet({ ...data, size_id: sizeId }); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {curveSetsLoading && sets.length === 0 && <p className="text-xs text-zinc-600">Loading curves...</p>}

      {sets.map(cs => (
        <div key={cs.id} className="border border-zinc-700/30 rounded bg-zinc-800/30">
          <div className="flex flex-wrap items-center justify-between gap-2 p-2">
            <button onClick={() => setExpandedSet(expandedSet === cs.id ? null : cs.id)} className="text-left flex-1 flex flex-wrap items-center gap-3">
              <span className="text-xs text-zinc-600">{expandedSet === cs.id ? '\u25BC' : '\u25B6'}</span>
              <span className="text-xs font-mono text-zinc-200">{cs.speedRpm} RPM @ {u.val(cs.impellerDiameterMm, 'length')}</span>
              {cs.isReference && <span className="px-1 py-0.5 text-[10px] bg-blue-900/50 text-blue-400 rounded">REF</span>}
              <span className="text-xs text-zinc-600">{cs.source}</span>
              <span className="text-xs text-zinc-600">{count(cs.curves.length, 'curve')}</span>
            </button>
            {cs.hydraulic && (
              <Link to={`/catalog/models/${cs.hydraulic.modelId}?tab=hydraulics`} title="These curves belong to this impeller and volute combination. Change it in Model setup."
                className="px-1.5 py-0.5 text-[10px] bg-emerald-950 text-emerald-300 rounded hover:text-emerald-200">
                Combination {cs.hydraulic.code}
              </Link>
            )}
            <div className="flex gap-2">
              <button
                onClick={async () => { await updateCurveSet(cs.id, { is_reference: !cs.isReference }); }}
                className="px-2 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-200 bg-zinc-800 rounded"
              >
                {cs.isReference ? 'Unset reference' : 'Set as reference'}
              </button>
              <button
                onClick={async () => { if (await confirmDialog('Delete this curve set and all its curves?')) await deleteCurveSet(cs.id, sizeId); }}
                className="px-2 py-0.5 text-[10px] text-red-400 hover:text-red-300 bg-zinc-800 rounded"
              >Delete</button>
            </div>
          </div>

          {expandedSet === cs.id && (
            <div className="border-t border-zinc-700/30 p-1.5 sm:p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-zinc-500">Curves</span>
                <div className="flex flex-wrap gap-1.5">
                  {cs.curves.length > 0 && (
                    <button onClick={() => setGenerateFrom(cs.id)} className="px-2 py-1 text-[11px] text-zinc-300 border border-zinc-700 rounded hover:border-zinc-500">Generate trim or speed</button>
                  )}
                  {cs.curves.length > 0 && (
                    <button onClick={() => setTestAgainst(cs.id)} className="px-2 py-1 text-[11px] text-zinc-300 border border-zinc-700 rounded hover:border-zinc-500">Check a factory test</button>
                  )}
                  <button onClick={() => setShowAddCurve(cs.id)} className="px-2 py-1 text-[11px] bg-blue-600 text-white rounded hover:bg-blue-500">Add curve</button>
                </div>
              </div>

              {testAgainst === cs.id && (
                <TestCompare
                  source={cs}
                  onSaveSet={async (data) => { await createCurveSet({ ...data, size_id: sizeId, hydraulic_id: cs.hydraulicId ?? undefined }); }}
                  onCancel={() => setTestAgainst(null)}
                />
              )}

              {generateFrom === cs.id && (
                <CurveGenerate
                  source={cs}
                  onCreate={async (data) => {
                    const made = await createCurveSet({ ...data, size_id: sizeId, hydraulic_id: cs.hydraulicId ?? undefined });
                    setGenerateFrom(null);
                    setExpandedSet(made.id);
                  }}
                  onCancel={() => setGenerateFrom(null)}
                />
              )}

              {showAddCurve === cs.id && (
                <CurveBuilder
                  curveSetId={cs.id}
                  existingTypes={cs.curves.map(c => c.curveType)}
                  onSave={async (data) => { await createCurveData(data); setShowAddCurve(null); }}
                  onCancel={() => setShowAddCurve(null)}
                />
              )}

              {cs.curves.length === 0 ? (
                <p className="text-xs text-zinc-600">No curves. Add HQ, EQ, PQ, NPSHR curves.</p>
              ) : (
                <div className="space-y-2">
                  {cs.curves.map(c => (
                    <div key={c.id}>
                      {editingCurve === c.id ? (
                        <CurveBuilder
                          curveSetId={cs.id}
                          initial={c}
                          existingTypes={[]}
                          onSave={async (data) => { await updateCurveData(c.id, data, sizeId); setEditingCurve(null); }}
                          onCancel={() => setEditingCurve(null)}
                        />
                      ) : (
                        <div className="p-2 bg-zinc-800/50 rounded border border-zinc-700/30">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
                              <span className="text-xs font-medium text-zinc-100">{CURVE_NAMES[c.curveType] || c.curveType}</span>
                              <span className="text-xs text-zinc-500">{c.representation}</span>
                              {c.yUnit && <span className="text-xs text-zinc-600">y: {c.yUnit}</span>}
                              {c.validQMin != null && c.validQMax != null && (
                                <span className="text-xs text-zinc-600 whitespace-nowrap">Q: {Number(c.validQMin)}{'\u2013'}{Number(c.validQMax)} {c.xUnit}</span>
                              )}
                            </div>
                            <div className="flex gap-1 flex-shrink-0">
                              <button onClick={() => setEditingCurve(c.id)} className="px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-200 bg-zinc-800 rounded">Edit</button>
                              <button
                                onClick={async () => { if (await confirmDialog(`Delete ${c.curveType} curve?`)) await deleteCurveData(c.id, sizeId); }}
                                className="px-2 py-1 text-[11px] text-red-400 hover:text-red-300 bg-zinc-800 rounded"
                              >Delete</button>
                            </div>
                          </div>
                          {c.coefficients && (
                            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-mono text-zinc-400">
                              {c.coefficients.map((v, i) => (
                                <span key={i} className="whitespace-nowrap">
                                  <span className="text-zinc-600">a{i}</span> {formatCoefficient(v)}
                                </span>
                              ))}
                            </div>
                          )}
                          {c.dataPoints && (
                            <div className="mt-1 text-xs font-mono text-zinc-400">
                              {Array.isArray(c.dataPoints) ? `${c.dataPoints.length} data points` : 'data points (object)'}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <CurveSetPreview curves={cs.curves} />
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function CurveSetForm({ defaults, onSave, onCancel }: {
  defaults?: { speed_rpm?: number; impeller_diameter_mm?: number };
  onSave: (d: any) => Promise<void>;
  onCancel: () => void;
}) {
  const [speedRpm, setSpeedRpm] = useState(defaults?.speed_rpm?.toString() || '');
  const [diameterMm, setDiameterMm] = useState(defaults?.impeller_diameter_mm?.toString() || '');
  const [source, setSource] = useState('catalog');
  const [isReference, setIsReference] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!speedRpm || !diameterMm) return;
    setSaving(true);
    try {
      await onSave({
        speed_rpm: parseInt(speedRpm),
        impeller_diameter_mm: parseFloat(diameterMm),
        source,
        is_reference: isReference,
      });
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="p-3 border border-zinc-700 rounded bg-zinc-900/50 space-y-2">
      <h5 className="text-xs font-medium text-zinc-400">New curve set</h5>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <Input label="Speed (RPM)" value={speedRpm} onChange={setSpeedRpm} type="number" autoFocus />
        <UnitInput label="Impeller diameter" q="length" value={diameterMm} onChange={setDiameterMm} />
        <Select label="Source" value={source} onChange={setSource} options={['catalog', 'test', 'cfd', 'field']} />
        <div>
          <label className="text-xs text-zinc-400 mb-1 block">Reference</label>
          <label className="flex items-center gap-2 text-xs text-zinc-400 mt-1.5">
            <input type="checkbox" checked={isReference} onChange={e => setIsReference(e.target.checked)} />
            Reference set
          </label>
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="px-3 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Create'}
        </button>
        <button onClick={onCancel} className="px-3 py-1 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

/** Short form of a polynomial coefficient for display: 4 significant figures. */
function formatCoefficient(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs < 0.001 || abs >= 100000) return v.toExponential(2);
  return String(Number(v.toPrecision(4)));
}
