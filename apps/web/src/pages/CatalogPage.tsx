import { Loading } from '../components/Loading';
import { EmptyState, emptyPrimary } from '../components/EmptyState';
import { useEffect, useState, useMemo, type CSSProperties } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { safeHref } from '../lib/safeUrl';
import { CurveSetPreview } from '../components/CurveSetPreview';
import { CurveBuilder } from '../components/CurveBuilder';
import { CurveGenerate } from '../components/CurveGenerate';
import { TestCompare } from '../components/TestCompare';
import { useCatalogStore } from '../stores/catalogStore';
import type { PumpFamily, PumpModel, PumpSize, CatalogMaterial, CatalogMotor, ComponentDef, ComponentDrawing, ComponentPropertyDef, CurveDataRow } from '../stores/catalogStore';
import { CERTIFICATION_CODES, MATERIAL_GROUPS, OH_BB_LUBRICATION_TYPES, type MaterialGroup } from '@magnum-opus/shared';
import { confirmDialog } from '../components/ConfirmDialog';
import { NumberingPanel } from '../components/NumberingPanel';
import { PricesPanel } from '../components/PricesPanel';
import { ImportPanel } from '../components/ImportPanel';
import { DrivesPanel } from '../components/DrivesPanel';
import { PumpTypesPanel } from '../components/PumpTypesPanel';
import { PumpTypeBadge } from '../components/PumpTypeBadge';
import { usePumpTypes } from '../lib/pumpTypes';
import { useUnits, type UnitFormat } from '../lib/units';
import { UnitInput } from '../components/UnitInput';
import { humanize, count } from '../lib/labels';
import { useSalesView } from '../stores/viewModeStore';
import { MoreMenu } from '../components/MoreMenu';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const CURVE_NAMES: Record<string, string> = { HQ: 'Head', EQ: 'Efficiency', PQ: 'Power', NPSHR: 'NPSH required' };

const SUB_TABS = ['Pumps', 'Pump types', 'Materials', 'Motors', 'Drives', 'Components', 'Part numbers', 'Prices', 'Import'] as const;
type SubTab = typeof SUB_TABS[number];
// Set-up tabs the Simple view keeps under "More"
const SETUP_TABS: SubTab[] = ['Pump types', 'Components', 'Part numbers'];

export function CatalogPage() {
  useDocumentTitle('Catalog');
  // Another page can open a specific tab by linking here with state { tab }
  const requested = (useLocation().state as { tab?: string } | null)?.tab;
  const [activeTab, setActiveTab] = useState<SubTab>(
    SUB_TABS.includes(requested as SubTab) ? (requested as SubTab) : 'Pumps'
  );
  // Also when the link arrives while the catalog is already open.
  useEffect(() => { if (SUB_TABS.includes(requested as SubTab)) setActiveTab(requested as SubTab); }, [requested]);

  const sales = useSalesView();
  const shown = SUB_TABS.filter(t => !sales || !SETUP_TABS.includes(t) || t === activeTab);
  const folded = SUB_TABS.filter(t => !shown.includes(t));

  return (
    <div>
      <h2 className="text-xl font-semibold text-zinc-100 mb-4">Catalog</h2>
      <div className="flex flex-wrap items-center border-b border-zinc-800 mb-6">
        {shown.map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap border-b-2 transition-colors ${
              activeTab === tab
                ? 'border-blue-500 text-blue-400'
                : 'border-transparent text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {tab}
          </button>
        ))}
        <MoreMenu
          label="More catalog tabs"
          button={<>More <span aria-hidden="true">▾</span></>}
          buttonClassName="px-3 sm:px-4 py-2 text-sm font-medium whitespace-nowrap text-zinc-500 hover:text-zinc-300"
          items={folded.map(t => ({ label: t, onClick: () => setActiveTab(t) }))}
        />
      </div>
      {activeTab === 'Pumps' && <PumpsPanel />}
      {activeTab === 'Pump types' && <PumpTypesPanel />}
      {activeTab === 'Materials' && <MaterialsPanel />}
      {activeTab === 'Motors' && <MotorsPanel />}
      {activeTab === 'Drives' && <DrivesPanel />}
      {activeTab === 'Components' && <ComponentsPanel />}
      {activeTab === 'Part numbers' && <NumberingPanel />}
      {activeTab === 'Prices' && <PricesPanel />}
      {activeTab === 'Import' && <ImportPanel />}
    </div>
  );
}

// ============================================================================
// PUMPS PANEL
// ============================================================================

/** A pump size named in the link that opened the catalog (from the configurator or the app-wide search). */
function useLinkedSize(): string | null {
  return (useLocation().state as { size?: string } | null)?.size ?? null;
}

/** The model a link asked to open (from model setup: "Sizes and curves"). */
function useLinkedModel(): string | null {
  return (useLocation().state as { model?: string } | null)?.model ?? null;
}

function PumpsPanel() {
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
        <Link to="/catalog" state={{ tab: 'Import', importKind: 'pumps' }} className="ml-auto px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:text-white"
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
            Need a type the HI list does not have? <Link to="/catalog" state={{ tab: 'Pump types' }} className="text-blue-400 hover:text-blue-300">Make a custom type</Link>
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
              <Link to={`/catalog/models/${cs.hydraulic.modelId}`} state={{ view: 'hydraulics' }} title="These curves belong to this impeller and volute combination. Change it in Model setup."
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

// ============================================================================
// CURVE PREVIEW COMPONENTS
// ============================================================================

/** Short form of a polynomial coefficient for display: 4 significant figures. */
function formatCoefficient(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs < 0.001 || abs >= 100000) return v.toExponential(2);
  return String(Number(v.toPrecision(4)));
}

// ============================================================================
// MATERIALS PANEL
// ============================================================================

function MaterialsPanel() {
  const u = useUnits();
  const { materials, materialsLoading, fetchMaterials, activeMaterial, fetchMaterial, createMaterial, updateMaterial, deleteMaterial, setMaterialCertifications, setMaterialComponents, componentDefs, fetchComponentDefs, certifications, fetchCertifications } = useCatalogStore();
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  // The app-wide search opens this tab already filtered to the material it found.
  const linked = (useLocation().state as { search?: string } | null)?.search;
  const [search, setSearch] = useState(linked ?? '');
  useEffect(() => { if (linked) setSearch(linked); }, [linked]);

  useEffect(() => { fetchMaterials(); fetchComponentDefs(); fetchCertifications(); }, [fetchMaterials, fetchComponentDefs, fetchCertifications]);

  useEffect(() => { if (detailId) fetchMaterial(detailId); }, [detailId, fetchMaterial]);

  const filtered = materials.filter(m =>
    m.materialCode.toLowerCase().includes(search.toLowerCase()) ||
    m.commonName.toLowerCase().includes(search.toLowerCase()) ||
    m.materialGroup.toLowerCase().includes(search.toLowerCase())
  );

  // Detail view for a single material
  if (detailId && activeMaterial) {
    return (
      <MaterialDetail
        material={activeMaterial}
        componentDefs={componentDefs}
        certifications={certifications}
        onBack={() => setDetailId(null)}
        onSaveCerts={async (certs) => { await setMaterialCertifications(detailId, certs); }}
        onSaveComponents={async (comps) => { await setMaterialComponents(detailId, comps); }}
      />
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-zinc-400">{count(filtered.length, 'material')}</p>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search materials..."
            className="px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500 w-full sm:w-64"
          />
        </div>
        <Link to="/catalog" state={{ tab: 'Import', importKind: 'materials' }} className="ml-auto px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:text-white">
          Import from Excel
        </Link>
        <button onClick={() => setShowCreate(true)} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500">
          New material
        </button>
      </div>

      {showCreate && (
        <MaterialForm
          onSave={async (data) => { await createMaterial(data); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {materialsLoading && materials.length === 0 ? (
        <Loading>Loading...</Loading>
      ) : (
        <>
        <div className="md:hidden space-y-2">
          {filtered.map(m => (
            editingId === m.id ? (
              <MaterialForm
                key={m.id}
                initial={m}
                onSave={async (data) => { await updateMaterial(m.id, data); setEditingId(null); }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div key={m.id} className="border border-zinc-800 rounded-lg bg-zinc-900 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm text-zinc-100">{m.commonName}</div>
                    <div className="font-mono text-xs text-zinc-400 break-all">{m.materialCode}</div>
                  </div>
                  <span className="shrink-0 px-1.5 py-0.5 text-xs bg-zinc-800 text-zinc-400 rounded">{humanize(m.materialGroup)}</span>
                </div>
                {m.specification && <div className="mt-1.5 text-xs text-zinc-500">{m.specification}</div>}
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
                  {m.maxTemperatureC != null && <span><span className="text-zinc-600">Max temp</span> {u.val(m.maxTemperatureC, 'temp')}</span>}
                  {m.hardnessMinBhn != null && <span><span className="text-zinc-600">BHN</span> {m.hardnessMinBhn}-{m.hardnessMaxBhn}</span>}
                  {m.isFerrous != null && <span>{m.isFerrous ? 'Ferrous' : 'Non-ferrous'}</span>}
                </div>
                <div className="mt-2.5 flex gap-2">
                  <button onClick={() => setDetailId(m.id)} className="px-2.5 py-1.5 text-xs bg-zinc-800 rounded text-blue-400">Details</button>
                  <button onClick={() => setEditingId(m.id)} className="px-2.5 py-1.5 text-xs bg-zinc-800 rounded text-zinc-300">Edit</button>
                  <button onClick={async () => { if (await confirmDialog(`Delete material "${m.commonName}"?`)) await deleteMaterial(m.id); }} className="px-2.5 py-1.5 text-xs bg-zinc-800 rounded text-red-400 ml-auto">Delete</button>
                </div>
              </div>
            )
          ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500 border-b border-zinc-800">
                <th className="pb-2 pr-4">Code</th>
                <th className="pb-2 pr-4">Name</th>
                <th className="pb-2 pr-4">Group</th>
                <th className="pb-2 pr-4">Spec</th>
                <th className="pb-2 pr-4">Max temp</th>
                <th className="pb-2 pr-4">Hardness (BHN)</th>
                <th className="pb-2 pr-4">Ferrous</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                editingId === m.id ? (
                  <tr key={m.id}>
                    <td colSpan={8} className="py-2">
                      <div className="whitespace-normal max-lg:sticky max-lg:left-0 max-lg:w-[calc(100vw-1.5rem)] sm:max-lg:w-[calc(100vw-3rem)]">
                      <MaterialForm
                        initial={m}
                        onSave={async (data) => { await updateMaterial(m.id, data); setEditingId(null); }}
                        onCancel={() => setEditingId(null)}
                      />
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.id} className="border-b border-zinc-800/50 hover:bg-zinc-800/30">
                    <td className="py-2 pr-4 font-mono text-zinc-100">{m.materialCode}</td>
                    <td className="py-2 pr-4 text-zinc-300">{m.commonName}</td>
                    <td className="py-2 pr-4">
                      <span className="px-1.5 py-0.5 text-xs bg-zinc-800 text-zinc-400 rounded">{humanize(m.materialGroup)}</span>
                    </td>
                    <td className="py-2 pr-4 text-zinc-500 text-xs">{m.specification || '-'}</td>
                    <td className="py-2 pr-4 text-zinc-400">{m.maxTemperatureC != null ? u.val(m.maxTemperatureC, 'temp') : '-'}</td>
                    <td className="py-2 pr-4 text-zinc-400">
                      {m.hardnessMinBhn != null ? `${m.hardnessMinBhn}-${m.hardnessMaxBhn}` : '-'}
                    </td>
                    <td className="py-2 pr-4 text-zinc-400">{m.isFerrous == null ? '-' : m.isFerrous ? 'Yes' : 'No'}</td>
                    <td className="py-2 text-right">
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => setDetailId(m.id)} className="px-2 py-1 text-xs text-blue-400 hover:text-blue-300 bg-zinc-800 rounded">Details</button>
                        <button onClick={() => setEditingId(m.id)} className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200 bg-zinc-800 rounded">Edit</button>
                        <button onClick={async () => { if (await confirmDialog(`Delete material "${m.commonName}"?`)) await deleteMaterial(m.id); }} className="px-2 py-1 text-xs text-red-400 hover:text-red-300 bg-zinc-800 rounded">Delete</button>
                      </div>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table></div>
        </div>
        </>
      )}
    </div>
  );
}

function MaterialForm({ initial, onSave, onCancel }: { initial?: CatalogMaterial; onSave: (d: any) => Promise<void>; onCancel: () => void }) {
  const [materialCode, setMaterialCode] = useState(initial?.materialCode || '');
  const [commonName, setCommonName] = useState(initial?.commonName || '');
  const [materialGroup, setMaterialGroup] = useState(initial?.materialGroup || 'cast_iron');
  const [specification, setSpecification] = useState(initial?.specification || '');
  const [unsNumber, setUnsNumber] = useState(initial?.unsNumber || '');
  const [maxTempC, setMaxTempC] = useState(initial?.maxTemperatureC?.toString() || '');
  const [maxPressureBar, setMaxPressureBar] = useState(initial?.maxPressureBar?.toString() || '');
  const [leadContentPct, setLeadContentPct] = useState(initial?.leadContentPct?.toString() || '');
  const [isFerrous, setIsFerrous] = useState<string>(initial?.isFerrous == null ? '' : initial.isFerrous ? 'true' : 'false');
  const [domesticSource, setDomesticSource] = useState(initial?.domesticSourceAvailable ?? true);
  const [densityKgM3, setDensityKgM3] = useState(initial?.densityKgM3?.toString() || '');
  const [hardnessMinBhn, setHardnessMinBhn] = useState(initial?.hardnessMinBhn?.toString() || '');
  const [hardnessMaxBhn, setHardnessMaxBhn] = useState(initial?.hardnessMaxBhn?.toString() || '');
  const [isHardenable, setIsHardenable] = useState(initial?.isHardenable ?? false);
  const [hardeningMethods, setHardeningMethods] = useState(initial?.hardeningMethods || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!materialCode.trim() || !commonName.trim()) return;
    setSaving(true);
    try {
      await onSave({
        material_code: materialCode.trim(),
        common_name: commonName.trim(),
        material_group: materialGroup,
        specification: specification || null,
        uns_number: unsNumber || null,
        max_temperature_c: maxTempC ? parseFloat(maxTempC) : null,
        max_pressure_bar: maxPressureBar ? parseFloat(maxPressureBar) : null,
        lead_content_pct: leadContentPct ? parseFloat(leadContentPct) : null,
        is_ferrous: isFerrous === '' ? null : isFerrous === 'true',
        domestic_source_available: domesticSource,
        density_kg_m3: densityKgM3 ? parseFloat(densityKgM3) : null,
        hardness_min_bhn: hardnessMinBhn ? parseFloat(hardnessMinBhn) : null,
        hardness_max_bhn: hardnessMaxBhn ? parseFloat(hardnessMaxBhn) : null,
        is_hardenable: isHardenable,
        hardening_methods: hardeningMethods || null,
        notes: notes || null,
      });
    } finally { setSaving(false); }
  };

  // The shared list, plus this material's own group if it predates the list, so
  // opening the form never shows (or saves) a different group than the stored one.
  const groupOptions: string[] = MATERIAL_GROUPS.includes(materialGroup as MaterialGroup)
    ? [...MATERIAL_GROUPS]
    : [materialGroup, ...MATERIAL_GROUPS];

  return (
    <div data-guard className="mb-4 p-4 border border-zinc-700 rounded-lg bg-zinc-900 space-y-3">
      <h4 className="text-sm font-medium text-zinc-300">{initial ? 'Edit' : 'New'} Material</h4>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Input label="Material code" value={materialCode} onChange={setMaterialCode} autoFocus placeholder="e.g. CF8M" />
        <Input label="Common name" value={commonName} onChange={setCommonName} placeholder="e.g. 316 Stainless Steel" />
        <Select label="Material group" value={materialGroup} onChange={setMaterialGroup} options={groupOptions} labels={groupOptions.map(humanize)} />
        <Input label="Specification" value={specification} onChange={setSpecification} placeholder="e.g. ASTM A351" />
        <Input label="UNS number" value={unsNumber} onChange={setUnsNumber} placeholder="e.g. J92900" />
        <UnitInput label="Max temp" q="temp" value={maxTempC} onChange={setMaxTempC} />
        <UnitInput label="Max pressure" q="pressure" value={maxPressureBar} onChange={setMaxPressureBar} />
        <Input label="Lead content (%)" value={leadContentPct} onChange={setLeadContentPct} type="number" />
        <Select label="Ferrous" value={isFerrous} onChange={setIsFerrous} options={['', 'true', 'false']} labels={['Unknown', 'Yes', 'No']} />
        <UnitInput label="Density" q="density" value={densityKgM3} onChange={setDensityKgM3} />
        <Input label="Hardness min (BHN)" value={hardnessMinBhn} onChange={setHardnessMinBhn} type="number" />
        <Input label="Hardness max (BHN)" value={hardnessMaxBhn} onChange={setHardnessMaxBhn} type="number" />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={domesticSource} onChange={e => setDomesticSource(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700" />
          Domestic source available
        </label>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={isHardenable} onChange={e => setIsHardenable(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700" />
          Hardenable
        </label>
      </div>
      {isHardenable && (
        <Input label="Hardening methods" value={hardeningMethods} onChange={setHardeningMethods} placeholder="e.g. flame, induction" />
      )}
      <Input label="Notes" value={notes} onChange={setNotes} />
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

function MaterialDetail({ material, componentDefs, certifications, onBack, onSaveCerts, onSaveComponents }: {
  material: CatalogMaterial;
  componentDefs: ComponentDef[];
  certifications: any[];
  onBack: () => void;
  onSaveCerts: (certs: any[]) => Promise<void>;
  onSaveComponents: (comps: any[]) => Promise<void>;
}) {
  const u = useUnits();
  // Local state for cert editing
  const existingCertCodes = new Set((material.certifications || []).map((c: any) => c.certification?.code || ''));
  const [selectedCerts, setSelectedCerts] = useState<Set<string>>(existingCertCodes);

  // Local state for component assignment editing
  const existingCompIds = new Set((material.materialOptions || []).map((o: any) => o.componentDefId || o.componentDef?.id));
  const [selectedComps, setSelectedComps] = useState<Set<string>>(existingCompIds);

  const [savingCerts, setSavingCerts] = useState(false);
  const [savingComps, setSavingComps] = useState(false);

  const toggleCert = (code: string) => {
    setSelectedCerts(prev => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code); else next.add(code);
      return next;
    });
  };

  const toggleComp = (id: string) => {
    setSelectedComps(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleSaveCerts = async () => {
    setSavingCerts(true);
    try {
      await onSaveCerts(Array.from(selectedCerts).map(code => ({ certification_code: code })));
    } finally { setSavingCerts(false); }
  };

  const handleSaveComps = async () => {
    setSavingComps(true);
    try {
      await onSaveComponents(Array.from(selectedComps).map(id => ({ component_def_id: id })));
    } finally { setSavingComps(false); }
  };

  // Group component defs by HI type for display
  const compsByType = componentDefs.reduce<Record<string, ComponentDef[]>>((acc, c) => {
    (acc[c.hiTypeCode] ??= []).push(c);
    return acc;
  }, {});

  return (
    <div>
      <button onClick={onBack} className="text-sm text-zinc-400 hover:text-zinc-200 mb-4 flex items-center gap-1">
        &larr; Back to Materials
      </button>

      <div className="flex flex-wrap items-center gap-4 mb-6">
        <h3 className="text-lg font-semibold text-zinc-100 font-mono">{material.materialCode}</h3>
        <span className="text-zinc-300">{material.commonName}</span>
        <span className="px-1.5 py-0.5 text-xs bg-zinc-800 text-zinc-400 rounded">{humanize(material.materialGroup)}</span>
      </div>

      {/* Properties summary */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6 text-sm">
        <PropCard label="Specification" value={material.specification} />
        <PropCard label="UNS number" value={material.unsNumber} />
        <PropCard label="Max temp" value={material.maxTemperatureC != null ? u.val(material.maxTemperatureC, 'temp') : null} />
        <PropCard label="Hardness (BHN)" value={material.hardnessMinBhn != null ? `${material.hardnessMinBhn}-${material.hardnessMaxBhn}` : null} />
        <PropCard label="Lead content" value={material.leadContentPct != null ? `${material.leadContentPct}%` : null} />
        <PropCard label="Ferrous" value={material.isFerrous == null ? null : material.isFerrous ? 'Yes' : 'No'} />
        <PropCard label="Domestic source" value={material.domesticSourceAvailable ? 'Yes' : 'No'} />
        <PropCard label="Density" value={material.densityKgM3 != null ? u.val(material.densityKgM3, 'density') : null} />
      </div>

      {/* Certifications section */}
      <div className="mb-6 p-4 border border-zinc-800 rounded-lg bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h4 className="text-sm font-medium text-zinc-300">Certifications</h4>
          <button onClick={handleSaveCerts} disabled={savingCerts} className="px-3 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50">
            {savingCerts ? 'Saving...' : 'Save certifications'}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(certifications.length > 0 ? certifications.map((c: any) => c.code) : CERTIFICATION_CODES).map((code: string) => (
            <button
              key={code}
              onClick={() => toggleCert(code)}
              className={`px-2.5 py-1 text-xs rounded border transition-colors ${
                selectedCerts.has(code)
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500'
              }`}
            >
              {code}
            </button>
          ))}
        </div>
      </div>

      {/* Component assignments section */}
      <div className="p-4 border border-zinc-800 rounded-lg bg-zinc-900">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h4 className="text-sm font-medium text-zinc-300">Allowed components</h4>
          <button onClick={handleSaveComps} disabled={savingComps} className="px-3 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500 disabled:opacity-50">
            {savingComps ? 'Saving...' : 'Save components'}
          </button>
        </div>
        <div className="space-y-4 max-h-[500px] overflow-y-auto">
          {Object.entries(compsByType).sort(([a], [b]) => a.localeCompare(b)).map(([hiType, comps]) => (
            <div key={hiType}>
              <h5 className="text-xs font-medium text-zinc-500 uppercase tracking-wider mb-2">{hiType}</h5>
              <div className="flex flex-wrap gap-2">
                {comps.map(c => (
                  <button
                    key={c.id}
                    onClick={() => toggleComp(c.id)}
                    className={`px-2 py-1 text-xs rounded border transition-colors ${
                      selectedComps.has(c.id)
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:border-zinc-500'
                    }`}
                  >
                    {c.displayName}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PropCard({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="p-3 bg-zinc-800/50 rounded border border-zinc-800">
      <div className="text-xs text-zinc-500 mb-1">{label}</div>
      <div className="text-sm text-zinc-200">{value || '-'}</div>
    </div>
  );
}

// ============================================================================
// MOTORS PANEL
// ============================================================================

/** Nameplate power in the selected system first, the other in brackets when known. */
function motorPower(m: CatalogMotor, u: UnitFormat): string {
  const kw = `${Number(m.powerKw)} kW`;
  const hp = m.powerHp ? `${Number(m.powerHp)} hp` : null;
  if (u.system === 'us') return hp ? `${hp} (${kw})` : u.fmt(Number(m.powerKw), 'power', 0);
  return hp ? `${kw} (${hp})` : kw;
}

function MotorsPanel() {
  const u = useUnits();
  const { motors, motorsLoading, fetchMotors, createMotor, updateMotor, deleteMotor } = useCatalogStore();
  const [showCreate, setShowCreate] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => { fetchMotors(); }, [fetchMotors]);

  const filtered = motors.filter(m => {
    const s = search.toLowerCase();
    return (
      (m.manufacturer || '').toLowerCase().includes(s) ||
      (m.modelNumber || '').toLowerCase().includes(s) ||
      m.frame.toLowerCase().includes(s) ||
      m.enclosure.toLowerCase().includes(s) ||
      m.powerKw.toString().includes(s)
    );
  });

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-zinc-400">{count(filtered.length, 'motor')}</p>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search motors..."
            className="px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500 w-full sm:w-64"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/catalog" state={{ tab: 'Import', importKind: 'motors' }} className="px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:text-white">
            Import from Excel
          </Link>
          <button onClick={() => setShowCreate(true)} className="px-3 py-1.5 bg-blue-600 text-white text-sm rounded hover:bg-blue-500">
            New motor
          </button>
        </div>
      </div>

      {showCreate && (
        <MotorForm
          onSave={async (data) => { await createMotor(data); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {motorsLoading && motors.length === 0 ? (
        <Loading>Loading...</Loading>
      ) : (
        <>
        <div className="md:hidden space-y-2">
          {filtered.map(m => (
            editingId === m.id ? (
              <MotorForm
                key={m.id}
                initial={m}
                onSave={async (data) => { await updateMotor(m.id, data); setEditingId(null); }}
                onCancel={() => setEditingId(null)}
              />
            ) : (
              <div key={m.id} className="border border-zinc-800 rounded-lg bg-zinc-900 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-sm text-zinc-100 break-all">{m.modelNumber || '-'}</div>
                    <div className="text-xs text-zinc-500">{m.manufacturer || '-'}</div>
                  </div>
                  <div className="shrink-0 text-right text-sm text-zinc-200">
                    {motorPower(m, u)}
                    {m.powerHp ? <div className="text-xs text-zinc-500">{Number(m.powerHp)} HP</div> : null}
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
                  <span>{m.speedRpm} RPM</span>
                  {m.voltage && <span>{m.voltage}</span>}
                  {m.frame && <span><span className="text-zinc-600">Frame</span> {m.frame}</span>}
                  {m.enclosure && <span>{m.enclosure}</span>}
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <div className="flex gap-1 mr-auto">
                    {m.ulListed && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">UL</span>}
                    {m.fmApproved && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">FM</span>}
                    {m.isInverterDuty && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">VFD</span>}
                    {m.domesticManufactured && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">DOM</span>}
                  </div>
                  <button onClick={() => setEditingId(m.id)} className="px-2.5 py-1.5 text-xs bg-zinc-800 rounded text-zinc-300">Edit</button>
                  <button onClick={async () => { if (await confirmDialog('Delete this motor?')) await deleteMotor(m.id); }} className="px-2.5 py-1.5 text-xs bg-zinc-800 rounded text-red-400">Delete</button>
                </div>
              </div>
            )
          ))}
        </div>
        <div className="hidden md:block overflow-x-auto">
          <div className="overflow-x-auto"><table className="max-lg:whitespace-nowrap w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-zinc-500 border-b border-zinc-800">
                <th className="pb-2 pr-4">Manufacturer</th>
                <th className="pb-2 pr-4">Model</th>
                <th className="pb-2 pr-4">Power</th>
                <th className="pb-2 pr-4">Speed</th>
                <th className="pb-2 pr-4">Voltage</th>
                <th className="pb-2 pr-4">Frame</th>
                <th className="pb-2 pr-4">Enclosure</th>
                <th className="pb-2 pr-4">Efficiency</th>
                <th className="pb-2 pr-4">Full load</th>
                <th className="pb-2 pr-4">Flags</th>
                <th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                editingId === m.id ? (
                  <tr key={m.id}>
                    <td colSpan={11} className="py-2">
                      <div className="whitespace-normal max-lg:sticky max-lg:left-0 max-lg:w-[calc(100vw-1.5rem)] sm:max-lg:w-[calc(100vw-3rem)]">
                      <MotorForm
                        initial={m}
                        onSave={async (data) => { await updateMotor(m.id, data); setEditingId(null); }}
                        onCancel={() => setEditingId(null)}
                      />
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.id} className="border-b border-zinc-800/50 hover:bg-zinc-800/30">
                    <td className="py-2 pr-4 text-zinc-300">{m.manufacturer || '-'}</td>
                    <td className="py-2 pr-4 font-mono text-zinc-100">{m.modelNumber || '-'}</td>
                    <td className="py-2 pr-4 text-zinc-300">{motorPower(m, u)}</td>
                    <td className="py-2 pr-4 text-zinc-400">{m.speedRpm} RPM</td>
                    <td className="py-2 pr-4 text-zinc-400">{m.voltage}</td>
                    <td className="py-2 pr-4 text-zinc-400">{m.frame}</td>
                    <td className="py-2 pr-4 text-zinc-400">{m.enclosure}</td>
                    <td className="py-2 pr-4 text-zinc-400">{[m.efficiencyClass, m.fullLoadEfficiency != null ? `${Number(m.fullLoadEfficiency)}%` : null].filter(Boolean).join(', ') || '-'}</td>
                    <td className="py-2 pr-4 text-zinc-400">{m.fullLoadAmps != null ? `${Number(m.fullLoadAmps)} A` : '-'}</td>
                    <td className="py-2 pr-4">
                      <div className="flex gap-1">
                        {m.ulListed && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">UL</span>}
                        {m.fmApproved && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">FM</span>}
                        {m.isInverterDuty && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">VFD</span>}
                        {m.domesticManufactured && <span className="px-1 py-0.5 text-[10px] bg-zinc-800 text-zinc-400 rounded">DOM</span>}
                      </div>
                    </td>
                    <td className="py-2 text-right">
                      <div className="flex gap-2 justify-end">
                        <button onClick={() => setEditingId(m.id)} className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-200 bg-zinc-800 rounded">Edit</button>
                        <button onClick={async () => { if (await confirmDialog('Delete this motor?')) await deleteMotor(m.id); }} className="px-2 py-1 text-xs text-red-400 hover:text-red-300 bg-zinc-800 rounded">Delete</button>
                      </div>
                    </td>
                  </tr>
                )
              ))}
            </tbody>
          </table></div>
        </div>
        </>
      )}
    </div>
  );
}

function MotorForm({ initial, onSave, onCancel }: { initial?: CatalogMotor; onSave: (d: any) => Promise<void>; onCancel: () => void }) {
  const [manufacturer, setManufacturer] = useState(initial?.manufacturer || '');
  const [modelNumber, setModelNumber] = useState(initial?.modelNumber || '');
  const [powerKw, setPowerKw] = useState(initial?.powerKw?.toString() || '');
  const [powerHp, setPowerHp] = useState(initial?.powerHp?.toString() || '');
  const [speedRpm, setSpeedRpm] = useState(initial?.speedRpm?.toString() || '3560');
  const [voltage, setVoltage] = useState(initial?.voltage || '460');
  const [phase, setPhase] = useState(initial?.phase?.toString() || '3');
  const [frequencyHz, setFrequencyHz] = useState(initial?.frequencyHz?.toString() || '60');
  const [enclosure, setEnclosure] = useState(initial?.enclosure || 'TEFC');
  const [frame, setFrame] = useState(initial?.frame || '');
  const [efficiencyClass, setEfficiencyClass] = useState(initial?.efficiencyClass || '');
  const [fullLoadEfficiency, setFullLoadEfficiency] = useState(initial?.fullLoadEfficiency?.toString() || '');
  const [serviceFactor, setServiceFactor] = useState(initial?.serviceFactor?.toString() || '1.15');
  const [fullLoadAmps, setFullLoadAmps] = useState(initial?.fullLoadAmps?.toString() || '');
  const [isInverterDuty, setIsInverterDuty] = useState(initial?.isInverterDuty ?? false);
  const [ulListed, setUlListed] = useState(initial?.ulListed ?? false);
  const [fmApproved, setFmApproved] = useState(initial?.fmApproved ?? false);
  const [domesticManufactured, setDomesticManufactured] = useState(initial?.domesticManufactured ?? false);
  const [hazardousClass, setHazardousClass] = useState(initial?.hazardousClass || '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!powerKw || !speedRpm || !voltage || !enclosure || !frame) return;
    setSaving(true);
    try {
      await onSave({
        manufacturer: manufacturer || null,
        model_number: modelNumber || null,
        power_kw: parseFloat(powerKw),
        power_hp: powerHp ? parseFloat(powerHp) : null,
        speed_rpm: parseInt(speedRpm),
        voltage,
        phase: parseInt(phase),
        frequency_hz: parseInt(frequencyHz),
        enclosure,
        frame,
        efficiency_class: efficiencyClass || null,
        full_load_efficiency: fullLoadEfficiency ? parseFloat(fullLoadEfficiency) : null,
        service_factor: parseFloat(serviceFactor),
        full_load_amps: fullLoadAmps ? parseFloat(fullLoadAmps) : null,
        is_inverter_duty: isInverterDuty,
        ul_listed: ulListed,
        fm_approved: fmApproved,
        domestic_manufactured: domesticManufactured,
        hazardous_class: hazardousClass || null,
      });
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="mb-4 p-4 border border-zinc-700 rounded-lg bg-zinc-900 space-y-3">
      <h4 className="text-sm font-medium text-zinc-300">{initial ? 'Edit' : 'New'} Motor</h4>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Input label="Manufacturer" value={manufacturer} onChange={setManufacturer} autoFocus />
        <Input label="Model number" value={modelNumber} onChange={setModelNumber} />
        <Input label="Power (kW)" value={powerKw} onChange={setPowerKw} type="number" />
        <Input label="Power (HP)" value={powerHp} onChange={setPowerHp} type="number" />
        <Input label="Speed (RPM)" value={speedRpm} onChange={setSpeedRpm} type="number" />
        <Input label="Voltage" value={voltage} onChange={setVoltage} />
        <Input label="Phase" value={phase} onChange={setPhase} type="number" />
        <Input label="Frequency (Hz)" value={frequencyHz} onChange={setFrequencyHz} type="number" />
        <Select label="Enclosure" value={enclosure} onChange={setEnclosure} options={['TEFC', 'TENV', 'ODP', 'WPI', 'WPII', 'TEBC', 'TEWC', 'XP']} />
        <Input label="Frame" value={frame} onChange={setFrame} placeholder="e.g. 256T" />
        <Input label="Efficiency class" value={efficiencyClass} onChange={setEfficiencyClass} placeholder="e.g. IE3" />
        <Input label="Full load efficiency (%)" value={fullLoadEfficiency} onChange={setFullLoadEfficiency} type="number" />
        <Input label="Full load current (A)" value={fullLoadAmps} onChange={setFullLoadAmps} type="number" placeholder="Estimated when empty" />
        <Input label="Service factor" value={serviceFactor} onChange={setServiceFactor} type="number" />
        <Input label="Hazardous class" value={hazardousClass} onChange={setHazardousClass} placeholder="e.g. Class I Div 1" />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={isInverterDuty} onChange={e => setIsInverterDuty(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700" />
          Inverter duty (VFD)
        </label>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={ulListed} onChange={e => setUlListed(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700" />
          UL Listed
        </label>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={fmApproved} onChange={e => setFmApproved(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700" />
          FM Approved
        </label>
        <label className="flex items-center gap-2 text-xs text-zinc-400">
          <input type="checkbox" checked={domesticManufactured} onChange={e => setDomesticManufactured(e.target.checked)} className="rounded bg-zinc-800 border-zinc-700" />
          Domestic manufactured
        </label>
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
// SHARED FORM PRIMITIVES
// ============================================================================
// COMPONENTS PANEL
// ============================================================================

function ComponentsPanel() {
  const { componentDefs, fetchComponentDefs, families, fetchFamilies, updateComponentDef, addPartNumber, updatePartNumber, deletePartNumber, addDrawing, updateDrawing, deleteDrawing, addPropertyDef, updatePropertyDef, deletePropertyDef } = useCatalogStore();
  // The app-wide search opens the component a part number belongs to.
  const linked = (useLocation().state as { open?: string } | null)?.open;
  const [expandedComp, setExpandedComp] = useState<string | null>(linked ?? null);
  useEffect(() => {
    if (!linked) return;
    setExpandedComp(linked);
    requestAnimationFrame(() => document.getElementById(`component-${linked}`)?.scrollIntoView({ block: 'center' }));
  }, [linked, componentDefs.length]);

  useEffect(() => { fetchComponentDefs(); fetchFamilies(); }, [fetchComponentDefs, fetchFamilies]);

  // Build model lookup from families, keyed by HI type
  const modelsByHiType = useMemo(() => {
    const map: Record<string, { id: string; modelCode: string }[]> = {};
    for (const f of families) {
      if (!map[f.hiTypeCode]) map[f.hiTypeCode] = [];
      for (const m of (f.models || [])) {
        map[f.hiTypeCode].push({ id: m.id, modelCode: m.modelCode });
      }
    }
    return map;
  }, [families]);

  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();

  // Group components by HI type (only those that match the search)
  const grouped = useMemo(() => {
    const map: Record<string, ComponentDef[]> = {};
    const matches = (c: ComponentDef) => !q || [c.displayName, c.componentKey, c.hiTypeCode, ...c.partNumbers.map(pn => pn.partNumber)]
      .some(v => v && v.toLowerCase().includes(q));
    for (const c of componentDefs.filter(matches)) {
      if (!map[c.hiTypeCode]) map[c.hiTypeCode] = [];
      map[c.hiTypeCode].push(c);
    }
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [componentDefs, q]);
  const shownCount = grouped.reduce((n, [, comps]) => n + comps.length, 0);

  const totalDrawings = componentDefs.reduce((sum, c) => sum + c.partNumbers.reduce((s, pn) => s + pn.drawings.length, 0), 0);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <p className="text-sm text-zinc-400">
          {q ? `${shownCount} of ${componentDefs.length} components` : count(componentDefs.length, 'component')} across {count(grouped.length, 'HI type')}
          {!q && totalDrawings > 0 && ` \u00B7 ${totalDrawings} drawings`}
        </p>
        <input
          type="search"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search component, type, part number..."
          aria-label="Search components"
          className="px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500 w-full sm:w-72"
        />
      </div>
      {q && shownCount === 0 && (
        <p className="text-sm text-zinc-500 mb-4">
          No component matches "{search.trim()}".{' '}
          <button type="button" onClick={() => setSearch('')} className="text-blue-400 hover:text-blue-300">Clear search</button>
        </p>
      )}
      <div className="space-y-4">
        {grouped.map(([hiType, comps]) => (
          <div key={hiType} className="border border-zinc-800 rounded-lg bg-zinc-900">
            <div className="px-4 py-3 border-b border-zinc-800">
              <PumpTypeBadge code={hiType} />
              <span className="text-xs text-zinc-500 ml-2">{count(comps.length, 'component')}</span>
            </div>
            <div className="divide-y divide-zinc-800">
              {comps.map(comp => {
                const pnCount = comp.partNumbers.length;
                const dwgCount = comp.partNumbers.reduce((s, pn) => s + pn.drawings.length, 0);
                return (
                  <div key={comp.id} id={`component-${comp.id}`}>
                    <button
                      onClick={() => setExpandedComp(expandedComp === comp.id ? null : comp.id)}
                      className="w-full flex flex-wrap items-center gap-3 px-4 py-2.5 text-left hover:bg-zinc-800/50"
                    >
                      <span className="text-sm text-zinc-100 w-48">{comp.displayName}</span>
                      <span className="text-xs text-zinc-500 w-36">{comp.componentKey}</span>
                      <span className="text-xs text-zinc-600 ml-auto">
                        {pnCount > 0 && `${pnCount} P/N`}
                        {pnCount > 0 && dwgCount > 0 && ' \u00B7 '}
                        {dwgCount > 0 && `${dwgCount} dwg`}
                      </span>
                      <span className="text-zinc-600 text-xs">{expandedComp === comp.id ? '\u25B2' : '\u25BC'}</span>
                    </button>

                    {expandedComp === comp.id && (
                      <ComponentDetailPanel
                        comp={comp}
                        allModels={modelsByHiType[hiType] || []}
                        onUpdateComp={updateComponentDef}
                        onAddPartNumber={addPartNumber}
                        onUpdatePartNumber={updatePartNumber}
                        onDeletePartNumber={deletePartNumber}
                        onAddDrawing={addDrawing}
                        onUpdateDrawing={updateDrawing}
                        onDeleteDrawing={deleteDrawing}
                        onAddPropertyDef={addPropertyDef}
                        onUpdatePropertyDef={updatePropertyDef}
                        onDeletePropertyDef={deletePropertyDef}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ComponentDetailPanel({ comp, allModels, onUpdateComp, onAddPartNumber, onUpdatePartNumber, onDeletePartNumber, onAddDrawing, onUpdateDrawing, onDeleteDrawing, onAddPropertyDef, onUpdatePropertyDef, onDeletePropertyDef }: {
  comp: ComponentDef;
  allModels: { id: string; modelCode: string }[];
  onUpdateComp: (id: string, data: any) => Promise<void>;
  onAddPartNumber: (compId: string, data: any) => Promise<void>;
  onUpdatePartNumber: (pnId: string, data: any) => Promise<void>;
  onDeletePartNumber: (pnId: string) => Promise<void>;
  onAddDrawing: (pnId: string, data: any) => Promise<void>;
  onUpdateDrawing: (drawingId: string, data: any) => Promise<void>;
  onDeleteDrawing: (drawingId: string) => Promise<void>;
  onAddPropertyDef: (compId: string, data: any) => Promise<void>;
  onUpdatePropertyDef: (propDefId: string, data: any) => Promise<void>;
  onDeletePropertyDef: (propDefId: string) => Promise<void>;
}) {
  const [showAddPN, setShowAddPN] = useState(false);
  const [editingPN, setEditingPN] = useState<string | null>(null);
  const [expandedPN, setExpandedPN] = useState<string | null>(null);
  const [showAddProp, setShowAddProp] = useState(false);
  const [editingProp, setEditingProp] = useState<string | null>(null);

  return (
    <div className="px-4 py-3 bg-zinc-950/50 space-y-4">
      {/* Component info badges */}
      <div className="flex gap-2 text-[10px]">
        {comp.isWetted && <span className="px-1.5 py-0.5 bg-blue-900/40 text-blue-400 border border-blue-800 rounded">wetted</span>}
        {comp.isPressureBoundary && <span className="px-1.5 py-0.5 bg-amber-900/40 text-amber-400 border border-amber-800 rounded">pressure boundary</span>}
        {comp.isPerStage && <span className="px-1.5 py-0.5 bg-purple-900/40 text-purple-400 border border-purple-800 rounded">per-stage</span>}
        {comp.isRequired && <span className="px-1.5 py-0.5 bg-green-900/40 text-green-400 border border-green-800 rounded">required</span>}
      </div>

      {/* Part Numbers */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Part numbers</span>
          <button onClick={() => setShowAddPN(true)} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500">
            Add part number
          </button>
        </div>

        {showAddPN && (
          <PartNumberForm
            allModels={allModels}
            onSave={async (data) => { await onAddPartNumber(comp.id, data); setShowAddPN(false); }}
            onCancel={() => setShowAddPN(false)}
          />
        )}

        {comp.partNumbers.length === 0 ? (
          <p className="text-xs text-zinc-600">No part numbers yet.</p>
        ) : (
          <div className="space-y-2">
            {comp.partNumbers.map(pn => (
              <div key={pn.id} className="border border-zinc-800 rounded bg-zinc-900">
                {editingPN === pn.id ? (
                  <div className="px-3 py-2">
                    <PartNumberForm
                      allModels={allModels}
                      initial={{ partNumber: pn.partNumber, modelId: pn.model?.id || null, notes: pn.notes, lubricationTypes: pn.lubricationTypes, certifications: pn.certifications }}
                      onSave={async (data) => { await onUpdatePartNumber(pn.id, data); setEditingPN(null); }}
                      onCancel={() => setEditingPN(null)}
                    />
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 px-3 py-2">
                    <span className="text-sm text-zinc-100 font-mono">{pn.partNumber}</span>
                    {pn.model && (
                      <span className="text-[10px] text-zinc-400 bg-zinc-800 px-1.5 py-0.5 rounded border border-zinc-700">
                        {pn.model.modelCode}
                      </span>
                    )}
                    {!pn.model && (
                      <span className="text-[10px] text-zinc-500 italic">all models</span>
                    )}
                    {pn.certifications && pn.certifications.length > 0 && (
                      <span className="flex gap-0.5">
                        {pn.certifications.map((c: string) => (
                          <span key={c} className="text-[9px] px-1 py-0 bg-green-900/40 text-green-400 border border-green-800 rounded">{c}</span>
                        ))}
                      </span>
                    )}
                    {pn.lubricationTypes && pn.lubricationTypes.length > 0 && (
                      <span className="flex gap-0.5">
                        {pn.lubricationTypes.map((t: string) => (
                          <span key={t} className="text-[9px] px-1 py-0 bg-blue-900/40 text-blue-400 border border-blue-800 rounded">{t.replace(/_/g, ' ')}</span>
                        ))}
                      </span>
                    )}
                    {pn.notes && (
                      <span className="text-[10px] text-zinc-500 truncate max-w-[200px]" title={pn.notes}>{pn.notes}</span>
                    )}
                    <span className="text-xs text-zinc-600 ml-auto">
                      {pn.drawings.length > 0 && `${pn.drawings.length} drawing${pn.drawings.length > 1 ? 's' : ''}`}
                    </span>
                    <button
                      onClick={() => setExpandedPN(expandedPN === pn.id ? null : pn.id)}
                      className="text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      {expandedPN === pn.id ? 'Collapse' : 'Expand'}
                    </button>
                    <button
                      onClick={() => setEditingPN(pn.id)}
                      className="text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      Edit
                    </button>
                    <button
                      onClick={async () => { if (await confirmDialog(`Delete part number "${pn.partNumber}" and all its drawings?`)) await onDeletePartNumber(pn.id); }}
                      className="text-xs text-red-400 hover:text-red-300"
                    >
                      Delete
                    </button>
                  </div>
                )}

                {expandedPN === pn.id && editingPN !== pn.id && (
                  <PartNumberDrawings
                    pn={pn}
                    onAddDrawing={onAddDrawing}
                    onUpdateDrawing={onUpdateDrawing}
                    onDeleteDrawing={onDeleteDrawing}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Property Definitions */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span className="text-xs text-zinc-400 font-medium uppercase tracking-wider">Properties</span>
          <button onClick={() => setShowAddProp(true)} className="px-2 py-1 text-xs bg-blue-600 text-white rounded hover:bg-blue-500">
            Add property
          </button>
        </div>

        {showAddProp && (
          <PropertyDefForm
            onSave={async (data) => { await onAddPropertyDef(comp.id, data); setShowAddProp(false); }}
            onCancel={() => setShowAddProp(false)}
          />
        )}

        {(!comp.propertyDefs || comp.propertyDefs.length === 0) ? (
          <p className="text-xs text-zinc-600">No properties defined.</p>
        ) : (
          <div className="space-y-1">
            {comp.propertyDefs.map(pd => (
              <div key={pd.id}>
                {editingProp === pd.id ? (
                  <PropertyDefForm
                    initial={pd}
                    onSave={async (data) => { await onUpdatePropertyDef(pd.id, data); setEditingProp(null); }}
                    onCancel={() => setEditingProp(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-center gap-3 px-3 py-1.5 bg-zinc-900 rounded border border-zinc-800">
                    <span className="text-xs text-zinc-500 font-mono w-36">{pd.propertyKey}</span>
                    <span className="text-xs text-zinc-200 w-32">{pd.displayName}</span>
                    <span className="text-[10px] text-zinc-500 w-12">{pd.unit || '—'}</span>
                    <span className="text-[10px] text-zinc-600 w-16">{pd.dataType}</span>
                    {pd.isRequired && <span className="text-[10px] text-green-400">req</span>}
                    <span className="ml-auto" />
                    <button onClick={() => setEditingProp(pd.id)} className="text-xs text-zinc-400 hover:text-zinc-200">Edit</button>
                    <button
                      onClick={async () => { if (await confirmDialog(`Delete property "${pd.displayName}"?`)) await onDeletePropertyDef(pd.id); }}
                      className="text-xs text-red-400 hover:text-red-300"
                    >Delete</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function PartNumberDrawings({ pn, onAddDrawing, onUpdateDrawing, onDeleteDrawing }: {
  pn: { id: string; drawings: ComponentDrawing[] };
  onAddDrawing: (pnId: string, data: any) => Promise<void>;
  onUpdateDrawing: (drawingId: string, data: any) => Promise<void>;
  onDeleteDrawing: (drawingId: string) => Promise<void>;
}) {
  const [showAdd, setShowAdd] = useState(false);
  const [editingDrawing, setEditingDrawing] = useState<ComponentDrawing | null>(null);

  return (
    <div className="px-3 pb-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[10px] text-zinc-500 uppercase tracking-wider">Drawings</span>
        <button onClick={() => setShowAdd(true)} className="px-1.5 py-0.5 text-[10px] bg-blue-600 text-white rounded hover:bg-blue-500">
          Add drawing
        </button>
      </div>

      {showAdd && (
        <DrawingForm
          onSave={async (data) => { await onAddDrawing(pn.id, data); setShowAdd(false); }}
          onCancel={() => setShowAdd(false)}
        />
      )}

      {editingDrawing && (
        <DrawingForm
          initial={editingDrawing}
          onSave={async (data) => { await onUpdateDrawing(editingDrawing.id, data); setEditingDrawing(null); }}
          onCancel={() => setEditingDrawing(null)}
        />
      )}

      {pn.drawings.length === 0 ? (
        <p className="text-[10px] text-zinc-600">No drawings yet.</p>
      ) : (
        <div className="space-y-1">
          {pn.drawings.map(d => (
            <div key={d.id} className="flex flex-wrap items-center gap-3 px-2 py-1.5 bg-zinc-950 rounded border border-zinc-800">
              <span className="text-xs text-zinc-300 font-mono w-28">{d.drawingNumber}</span>
              {d.title && <span className="text-xs text-zinc-400 flex-1">{d.title}</span>}
              <a href={safeHref(d.drawingUrl)} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-400 hover:text-blue-300 underline">Open</a>
              <button onClick={() => setEditingDrawing(d)} className="text-xs text-zinc-400 hover:text-zinc-200">Edit</button>
              <button onClick={async () => { if (await confirmDialog(`Delete drawing "${d.drawingNumber}"?`)) await onDeleteDrawing(d.id); }} className="text-xs text-red-400 hover:text-red-300">Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function PartNumberForm({ allModels, initial, onSave, onCancel }: {
  allModels: { id: string; modelCode: string }[];
  initial?: { partNumber: string; modelId: string | null; notes: string | null; lubricationTypes: string[] | null; certifications: string[] | null };
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
}) {
  const [partNumber, setPartNumber] = useState(initial?.partNumber || '');
  const [modelId, setModelId] = useState(initial?.modelId || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [lubeTypes, setLubeTypes] = useState<Set<string>>(new Set(initial?.lubricationTypes || []));
  const [certs, setCerts] = useState<Set<string>>(new Set(initial?.certifications || []));
  const [saving, setSaving] = useState(false);

  const toggleLube = (t: string) => setLubeTypes(prev => { const s = new Set(prev); s.has(t) ? s.delete(t) : s.add(t); return s; });
  const toggleCert = (c: string) => setCerts(prev => { const s = new Set(prev); s.has(c) ? s.delete(c) : s.add(c); return s; });

  const handleSubmit = async () => {
    if (!partNumber.trim()) return;
    setSaving(true);
    try {
      await onSave({
        part_number: partNumber.trim(),
        model_id: modelId || null,
        notes: notes.trim() || null,
        lubrication_types: lubeTypes.size > 0 ? [...lubeTypes] : null,
        certifications: certs.size > 0 ? [...certs] : null,
      });
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="mb-3 p-3 border border-zinc-700 rounded bg-zinc-900 space-y-2">
      <h4 className="text-xs font-medium text-zinc-300">{initial ? 'Edit' : 'Add'} Part Number</h4>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Part Number *</label>
          <input value={partNumber} onChange={e => setPartNumber(e.target.value)} placeholder="PN-4521-A"
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" autoFocus />
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Pump model (optional)</label>
          <select value={modelId} onChange={e => setModelId(e.target.value)}
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500">
            <option value="">-- All models --</option>
            {allModels.map(m => <option key={m.id} value={m.id}>{m.modelCode}</option>)}
          </select>
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Notes (optional)</label>
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes..."
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" />
        </div>
      </div>
      {/* Certifications */}
      <div>
        <label className="text-[10px] text-zinc-500 block mb-1">Certifications</label>
        <div className="flex flex-wrap gap-1">
          {CERTIFICATION_CODES.map(c => (
            <button key={c} onClick={() => toggleCert(c)}
              className={`px-1.5 py-0.5 text-[10px] rounded border ${certs.has(c) ? 'bg-green-900/50 text-green-400 border-green-700' : 'bg-zinc-800 text-zinc-500 border-zinc-700'} hover:border-zinc-500`}>
              {c}
            </button>
          ))}
        </div>
      </div>
      {/* Lubrication types */}
      <div>
        <label className="text-[10px] text-zinc-500 block mb-1">Lubrication compatibility</label>
        <div className="flex flex-wrap gap-1">
          {OH_BB_LUBRICATION_TYPES.map(t => (
            <button key={t} onClick={() => toggleLube(t)}
              className={`px-1.5 py-0.5 text-[10px] rounded border ${lubeTypes.has(t) ? 'bg-blue-900/50 text-blue-400 border-blue-700' : 'bg-zinc-800 text-zinc-500 border-zinc-700'} hover:border-zinc-500`}>
              {t.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
        <p className="text-[9px] text-zinc-600 mt-0.5">Leave all unselected for universal compatibility</p>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving || !partNumber.trim()}
          className="px-2 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-2 py-1 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

function DrawingForm({ initial, onSave, onCancel }: {
  initial?: ComponentDrawing;
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
}) {
  const [drawingNumber, setDrawingNumber] = useState(initial?.drawingNumber || '');
  const [drawingUrl, setDrawingUrl] = useState(initial?.drawingUrl || '');
  const [title, setTitle] = useState(initial?.title || '');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!drawingNumber.trim() || !drawingUrl.trim()) return;
    setSaving(true);
    try {
      await onSave({
        drawing_number: drawingNumber.trim(),
        drawing_url: drawingUrl.trim(),
        title: title.trim() || null,
      });
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="mb-3 p-3 border border-zinc-700 rounded bg-zinc-900 space-y-2">
      <h4 className="text-xs font-medium text-zinc-300">{initial ? 'Edit' : 'Add'} Drawing</h4>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Drawing Number *</label>
          <input value={drawingNumber} onChange={e => setDrawingNumber(e.target.value)} placeholder="DWG-4521-A"
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" autoFocus />
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">URL *</label>
          <input value={drawingUrl} onChange={e => setDrawingUrl(e.target.value)} placeholder="https://..."
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Title (optional)</label>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Assembly drawing"
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" />
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving || !drawingNumber.trim() || !drawingUrl.trim()}
          className="px-2 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-2 py-1 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

function PropertyDefForm({ initial, onSave, onCancel }: {
  initial?: ComponentPropertyDef;
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
}) {
  const [propertyKey, setPropertyKey] = useState(initial?.propertyKey || '');
  const [displayName, setDisplayName] = useState(initial?.displayName || '');
  const [unit, setUnit] = useState(initial?.unit || '');
  const [dataType, setDataType] = useState(initial?.dataType || 'number');
  const [isRequired, setIsRequired] = useState(initial?.isRequired || false);
  const [saving, setSaving] = useState(false);

  const handleSubmit = async () => {
    if (!propertyKey.trim() || !displayName.trim()) return;
    setSaving(true);
    try {
      await onSave({
        property_key: propertyKey.trim(),
        display_name: displayName.trim(),
        unit: unit.trim() || null,
        data_type: dataType,
        is_required: isRequired,
      });
    } finally { setSaving(false); }
  };

  return (
    <div data-guard className="mb-3 p-3 border border-zinc-700 rounded bg-zinc-900 space-y-2">
      <h4 className="text-xs font-medium text-zinc-300">{initial ? 'Edit' : 'Add'} Property</h4>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Key *</label>
          <input value={propertyKey} onChange={e => setPropertyKey(e.target.value)} placeholder="bore_dia_mm"
            disabled={!!initial}
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500 disabled:opacity-50" autoFocus />
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Display Name *</label>
          <input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Bore diameter"
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Unit</label>
          <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="mm"
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="text-[10px] text-zinc-500 block mb-0.5">Type</label>
          <select value={dataType} onChange={e => setDataType(e.target.value)}
            className="w-full px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-xs text-zinc-100 focus:outline-none focus:border-blue-500">
            <option value="number">number</option>
            <option value="text">text</option>
            <option value="select">select</option>
          </select>
        </div>
        <div className="flex items-end pb-1">
          <label className="flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
            <input type="checkbox" checked={isRequired} onChange={e => setIsRequired(e.target.checked)}
              className="rounded border-zinc-700" />
            Required
          </label>
        </div>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving || !propertyKey.trim() || !displayName.trim()}
          className="px-2 py-1 bg-blue-600 text-white text-xs rounded hover:bg-blue-500 disabled:opacity-50">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="px-2 py-1 bg-zinc-800 text-zinc-300 text-xs rounded hover:bg-zinc-700">Cancel</button>
      </div>
    </div>
  );
}

// ============================================================================
// SHARED HELPERS
// ============================================================================

function Input({ label, value, onChange, type = 'text', placeholder, autoFocus }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; autoFocus?: boolean;
}) {
  return (
    <label className="block">
      <span className="text-xs text-zinc-400 mb-1 block">{label}</span>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
      />
    </label>
  );
}

function Select({ label, value, onChange, options, labels }: {
  label: string; value: string; onChange: (v: string) => void; options: string[]; labels?: string[];
}) {
  return (
    <label className="block">
      <span className="text-xs text-zinc-400 mb-1 block">{label}</span>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-full px-3 py-1.5 bg-zinc-800 border border-zinc-700 rounded text-sm text-zinc-100 focus:outline-none focus:border-blue-500"
      >
        {options.map((opt, i) => (
          <option key={opt} value={opt}>{labels ? labels[i] : opt}</option>
        ))}
      </select>
    </label>
  );
}
