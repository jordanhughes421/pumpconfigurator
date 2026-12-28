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
import { useSalesView } from '../../stores/viewModeStore';
import { Check, FormPanel, Input, ListBar, ROW_ACTION, ROW_DELETE, Select } from './fields';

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
      <ListBar note={q ? `${count(shownFamilies.length, 'pump family', 'pump families')} of ${families.length}` : count(families.length, 'pump family', 'pump families')}
        search={search} onSearch={setSearch} label="Search pumps" placeholder="Search family, type, model, size...">
        <Link to="/catalog?tab=import" state={{ importKind: 'pumps' }} className="btn" title="Load families, models and sizes from a spreadsheet.">
          Import from Excel
        </Link>
        <button onClick={() => setShowCreate(true)} className="btn btn-primary">New family</button>
      </ListBar>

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
        <>
          {q && shownFamilies.length === 0 && (
            <p className="text-sm text-ink-soft">
              No family, model or size matches "{search.trim()}".{' '}
              <button type="button" onClick={() => setSearch('')} className="link">Clear search</button>
            </p>
          )}
          {shownFamilies.length > 0 && (
            <div className="card divide-y divide-line">
              {shownFamilies.map(({ f, models }, i) => {
                const open = expandedFamily === f.id || (!!q && models.length > 0);
                return (
                  <div key={f.id} style={{ '--i': i } as CSSProperties} className="anim-rise">
                    <div className="flex items-center gap-2 pr-3 hover:bg-ground">
                      <button onClick={() => setExpandedFamily(expandedFamily === f.id ? null : f.id)} aria-expanded={open}
                        className="grid min-w-0 flex-1 grid-cols-[1rem_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-0.5 py-3 pl-4 text-left text-sm md:grid-cols-[1rem_minmax(0,1.4fr)_9rem_minmax(0,1fr)_6rem]">
                        <Chevron open={open} />
                        <span className="font-medium text-ink">{f.name}</span>
                        <PumpTypeBadge code={f.hiTypeCode} />
                        <span className="text-ink-soft max-md:col-start-2">{humanize(f.flowRegime)}, {humanize(f.orientation).toLowerCase()}, {humanize(f.staging).toLowerCase()}</span>
                        <span className="text-ink-soft md:text-right">{count(f.models?.length || 0, 'model')}</span>
                      </button>
                      <MoreMenu
                        label={`More for ${f.name}`}
                        buttonClassName={DOTS}
                        items={[
                          { label: 'Edit family', onClick: () => setEditingFamily(f) },
                          { label: 'Delete family', danger: true, onClick: async () => { if (await confirmDialog(`Delete family "${f.name}" and all its models?`)) await deleteFamily(f.id); } },
                        ]}
                      />
                    </div>

                    {open && (
                      <div className="border-t border-line pb-4 pl-4 sm:pl-10">
                        {models.length === 0 && <p className="py-3 pr-4 text-sm text-ink-muted">No models yet.</p>}
                        <div className="divide-y divide-line">
                          {models.map(m => (
                            <ModelRow
                              key={m.id}
                              model={m}
                              onEdit={() => setEditingModel(m)}
                              onDelete={async () => { if (await confirmDialog(`Delete model "${m.modelCode}"?`)) await deleteModel(m.id); }}
                            />
                          ))}
                        </div>

                        <div className="pr-3 pt-3 sm:pr-4">
                          {editingModel && editingModel.familyId === f.id && (
                            <ModelForm
                              key={editingModel.id}
                              familyId={f.id}
                              initial={editingModel}
                              onSave={async (data) => { await updateModel(editingModel.id, data); setEditingModel(null); }}
                              onCancel={() => setEditingModel(null)}
                            />
                          )}
                          {showCreateModel === f.id ? (
                            <ModelForm
                              familyId={f.id}
                              onSave={async (data) => { await createModel(data); setShowCreateModel(null); }}
                              onCancel={() => setShowCreateModel(null)}
                            />
                          ) : (
                            <button onClick={() => setShowCreateModel(f.id)} className="btn">Add model</button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const DOTS = 'rounded px-2.5 py-2 text-sm text-ink-soft hover:bg-tone hover:text-ink';

/** Points down when the row is open. */
function Chevron({ open }: { open: boolean }) {
  return <span aria-hidden="true" className={`inline-block text-center text-ink-muted transition-transform ${open ? 'rotate-90' : ''}`}>{'\u203A'}</span>;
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
    <FormPanel title={initial ? 'Edit pump family' : 'New pump family'}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Input label="Name" value={name} onChange={setName} autoFocus />
        <label className="block">
          <span className="field-label">Pump type</span>
          <select
            value={hiTypeCode}
            onChange={e => setHiTypeCode(e.target.value)}
            className="field"
          >
            <option value="">Choose a type</option>
            {typeOptions.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>
          <span className="mt-1 block text-xs text-ink-muted">
            Need a type the HI list does not have? <Link to="/catalog?tab=pump-types" className="link">Make a custom type</Link>
          </span>
        </label>
        <Select label="Flow regime" value={flowRegime} onChange={setFlowRegime} options={['centrifugal', 'mixed_flow', 'axial_flow']} />
        <Select label="Orientation" value={orientation} onChange={setOrientation} options={['horizontal', 'vertical']} />
        <Select label="Staging" value={staging} onChange={setStaging} options={['single', 'multi_stage', 'double_suction']} />
        <Input label="Description" value={description} onChange={setDescription} />
      </div>
      {error && <p role="alert" className="text-sm text-bad">{error}</p>}
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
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
    <FormPanel title={initial ? 'Edit model' : 'New model'}>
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
        <button onClick={handleSubmit} disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
  );
}

/** One model of a family: its size range, the way to its setup, and its sizes with their curves underneath. */
function ModelRow({ model, onEdit, onDelete }: { model: PumpModel; onEdit: () => void; onDelete: () => void }) {
  const u = useUnits();
  const linkedSize = useLinkedSize();
  const linkedModel = useLinkedModel();
  const holdsLinked = linkedModel === model.id || (!!linkedSize && (model.sizes || []).some(sz => sz.id === linkedSize));
  const [expanded, setExpanded] = useState(holdsLinked);
  useEffect(() => { if (holdsLinked) setExpanded(true); }, [holdsLinked]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 pr-3">
        <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}
          className="grid min-w-0 flex-1 basis-60 grid-cols-[1rem_minmax(0,1fr)] items-baseline gap-x-2 py-2.5 text-left text-sm lg:grid-cols-[1rem_minmax(0,1.3fr)_minmax(0,1.6fr)_4rem]">
          <Chevron open={expanded} />
          <span className="font-medium text-ink">{model.modelCode}</span>
          <span className="text-ink-soft max-lg:col-start-2">
            {Number(model.ratedSpeedRpm)} rpm, impeller {u.plain(model.minImpellerMm, 'length')} to {u.val(model.maxImpellerMm, 'length')}{model.frameSize && `, frame ${model.frameSize}`}
          </span>
          <span className="text-ink-soft max-lg:col-start-2 lg:text-right">{count(model.sizes?.length || 0, 'size')}</span>
        </button>
        <div className="flex items-center gap-1 max-sm:pl-6">
          <Link to={`/catalog/models/${model.id}`} className="link whitespace-nowrap py-2 text-sm sm:px-2">Parts and materials</Link>
          <MoreMenu
            label={`More for ${model.modelCode}`}
            buttonClassName={DOTS}
            items={[
              { label: 'Edit model', onClick: onEdit },
              { label: 'Delete model', danger: true, onClick: onDelete },
            ]}
          />
        </div>
      </div>
      {expanded && <SizesSection sizes={model.sizes || []} />}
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
    return <p className="pb-3 pl-6 text-sm text-ink-muted">No sizes defined.</p>;
  }

  const columns = 'lg:grid-cols-[1rem_minmax(0,1.6fr)_6rem_6rem_6rem_6rem_5rem]';
  return (
    <div className="mb-4 mr-3 rounded bg-ground sm:ml-6 sm:mr-4">
      <div aria-hidden="true" className={`hidden gap-x-3 px-3 pt-2 text-xs text-ink-muted lg:grid ${columns}`}>
        <span /><span>Sizes and curves</span><span className="text-right">Impeller</span><span className="text-right">Speed</span>
        <span className="text-right">Rated flow</span><span className="text-right">Head</span><span className="text-right">Efficiency</span>
      </div>
      <div className="divide-y divide-line">
        {sizes.map(s => (
          <div key={s.id} id={`size-${s.id}`} className="scroll-mt-4">
            <button
              onClick={() => setExpandedSize(expandedSize === s.id ? null : s.id)}
              aria-expanded={expandedSize === s.id}
              className={`flex w-full flex-wrap items-baseline gap-x-3 px-3 py-2.5 text-left text-sm tabular-nums lg:grid ${columns}`}
            >
              <Chevron open={expandedSize === s.id} />
              <span className="font-medium text-ink max-lg:basis-[calc(100%-2rem)]">{s.sizeDesignation}</span>
              <span className="text-ink-soft lg:text-right">{u.val(s.impellerDiameterMm, 'length')}</span>
              <span className="text-ink-soft lg:text-right">{s.speedRpm} rpm</span>
              <span className="text-ink-soft lg:text-right">{s.ratedFlowM3h ? u.val(s.ratedFlowM3h, 'flow') : ''}</span>
              <span className="text-ink-soft lg:text-right">{s.ratedHeadM ? u.val(s.ratedHeadM, 'head') : ''}</span>
              <span className="text-ink-soft lg:text-right">{s.ratedEfficiency ? `${Number(s.ratedEfficiency)}%` : ''}</span>
            </button>
            {expandedSize === s.id && <CurveSection sizeId={s.id} speedRpm={s.speedRpm} impellerDiameterMm={Number(s.impellerDiameterMm)} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function CurveSection({ sizeId, speedRpm, impellerDiameterMm }: { sizeId: string; speedRpm: number; impellerDiameterMm: number }) {
  const simple = useSalesView();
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
    <div className="mx-1.5 mb-3 rounded bg-white p-3 sm:mx-3 sm:p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ink">Curve sets ({sets.length})</h3>
        <button onClick={() => setShowCreate(true)} className="btn btn-sm">Add curve set</button>
      </div>

      {showCreate && (
        <CurveSetForm
          defaults={{ speed_rpm: speedRpm, impeller_diameter_mm: impellerDiameterMm }}
          onSave={async (data) => { await createCurveSet({ ...data, size_id: sizeId }); setShowCreate(false); }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      {curveSetsLoading && sets.length === 0 && <p className="text-sm text-ink-muted">Loading curves...</p>}

      <div className="divide-y divide-line">
      {sets.map(cs => (
        <div key={cs.id}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
            <button onClick={() => setExpandedSet(expandedSet === cs.id ? null : cs.id)} aria-expanded={expandedSet === cs.id}
              className="flex min-w-0 flex-1 basis-60 items-baseline gap-x-2 py-1.5 text-left text-sm">
              <Chevron open={expandedSet === cs.id} />
              <span>
                <span className="font-medium text-ink">{cs.speedRpm} rpm at {u.val(cs.impellerDiameterMm, 'length')}</span>{' '}
                <span className="text-ink-soft">{cs.source}, {count(cs.curves.length, 'curve')}</span>
                {cs.isReference && <span className="tag tag-brand ml-2">Reference</span>}
              </span>
            </button>
            {cs.hydraulic && (
              <Link to={`/catalog/models/${cs.hydraulic.modelId}?tab=hydraulics`} title="These curves belong to this impeller and volute combination. Change it in Model setup."
                className="link text-sm">
                Combination {cs.hydraulic.code}
              </Link>
            )}
            <MoreMenu
              label={`More for the curves at ${cs.speedRpm} rpm`}
              buttonClassName={DOTS}
              items={[
                { label: cs.isReference ? 'Unset reference' : 'Set as reference', onClick: async () => { await updateCurveSet(cs.id, { is_reference: !cs.isReference }); } },
                { label: 'Delete', danger: true, onClick: async () => { if (await confirmDialog('Delete this curve set and all its curves?')) await deleteCurveSet(cs.id, sizeId); } },
              ]}
            />
          </div>

          {expandedSet === cs.id && (
            <div className="space-y-4 pb-4 sm:pl-5">
              <CurveSetPreview curves={cs.curves} />

              <div>
                <div className="flex flex-wrap gap-2">
                  {cs.curves.length > 0 && (
                    <button onClick={() => setGenerateFrom(cs.id)} className="btn btn-sm">Generate trim or speed</button>
                  )}
                  {cs.curves.length > 0 && (
                    <button onClick={() => setTestAgainst(cs.id)} className="btn btn-sm">Check a factory test</button>
                  )}
                  <button onClick={() => setShowAddCurve(cs.id)} className="btn btn-sm">Add curve</button>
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
                <p className="text-sm text-ink-muted">No curves. Add HQ, EQ, PQ, NPSHR curves.</p>
              ) : (
                <div className="divide-y divide-line border-y border-line">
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
                        <div className="py-2 text-sm">
                          <div className="flex items-baseline justify-between gap-3">
                            <div className="min-w-0">
                              <span className="font-medium text-ink">{CURVE_NAMES[c.curveType] || c.curveType}</span>{' '}
                              <span className="text-ink-soft">
                                {c.representation}{c.yUnit && ` in ${c.yUnit}`}
                                {c.validQMin != null && c.validQMax != null && <>, {Number(c.validQMin)} to <span className="whitespace-nowrap">{Number(c.validQMax)} {c.xUnit}</span></>}
                                {c.dataPoints && `, ${Array.isArray(c.dataPoints) ? count(c.dataPoints.length, 'data point') : 'data points (object)'}`}
                              </span>
                            </div>
                            <div className="flex shrink-0 gap-4">
                              <button onClick={() => setEditingCurve(c.id)} className={ROW_ACTION}>Edit</button>
                              <button
                                onClick={async () => { if (await confirmDialog(`Delete ${c.curveType} curve?`)) await deleteCurveData(c.id, sizeId); }}
                                className={ROW_DELETE}
                              >Delete</button>
                            </div>
                          </div>
                          {!simple && c.coefficients && (
                            <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs tabular-nums text-ink-muted">
                              {c.coefficients.map((v, i) => <span key={i} className="whitespace-nowrap">a{i} {formatCoefficient(v)}</span>)}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
      </div>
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
    <FormPanel title="New curve set">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Input label="Speed (RPM)" value={speedRpm} onChange={setSpeedRpm} type="number" autoFocus />
        <UnitInput label="Impeller diameter" q="length" value={diameterMm} onChange={setDiameterMm} />
        <Select label="Source" value={source} onChange={setSource} options={['catalog', 'test', 'cfd', 'field']} />
        <div className="self-end pb-1"><Check label="Reference set" checked={isReference} onChange={setIsReference} /></div>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Create'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
  );
}

/** Short form of a polynomial coefficient for display: 4 significant figures. */
function formatCoefficient(v: number): string {
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs < 0.001 || abs >= 100000) return v.toExponential(2);
  return String(Number(v.toPrecision(4)));
}
