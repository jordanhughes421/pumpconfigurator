import { Loading } from '../Loading';
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useCatalogStore } from '../../stores/catalogStore';
import type { CatalogMaterial, ComponentDef } from '../../stores/catalogStore';
import { CERTIFICATION_CODES, MATERIAL_GROUPS, type MaterialGroup } from '@magnum-opus/shared';
import { confirmDialog } from '../ConfirmDialog';
import { useUnits } from '../../lib/units';
import { UnitInput } from '../UnitInput';
import { humanize, count } from '../../lib/labels';
import { useSalesView } from '../../stores/viewModeStore';
import { Check, FormPanel, HEAD, Input, ListBar, Pick, ROW, ROW_ACTION, ROW_DELETE, Select, TABLE } from './fields';

export function MaterialsPanel() {
  const simple = useSalesView();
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

  const actions = (m: CatalogMaterial) => (
    <>
      <button onClick={() => setDetailId(m.id)} className={ROW_ACTION}>Details</button>
      <button onClick={() => setEditingId(m.id)} className={ROW_ACTION}>Edit</button>
      <button onClick={async () => { if (await confirmDialog(`Delete material "${m.commonName}"?`)) await deleteMaterial(m.id); }} className={ROW_DELETE}>Delete</button>
    </>
  );

  return (
    <div>
      <ListBar note={count(filtered.length, 'material')} search={search} onSearch={setSearch} label="Search materials" placeholder="Search materials...">
        <Link to="/catalog?tab=import" state={{ importKind: 'materials' }} className="btn">Import from Excel</Link>
        <button onClick={() => setShowCreate(true)} className="btn btn-primary">New material</button>
      </ListBar>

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
        <div className="card divide-y divide-line md:hidden">
          {filtered.map(m => (
            editingId === m.id ? (
              <div key={m.id} className="p-2 pb-0">
                <MaterialForm
                  initial={m}
                  onSave={async (data) => { await updateMaterial(m.id, data); setEditingId(null); }}
                  onCancel={() => setEditingId(null)}
                />
              </div>
            ) : (
              <div key={m.id} className="px-4 pb-1.5 pt-3 text-sm">
                <p className="font-medium text-ink">{m.commonName}</p>
                <p className="mt-0.5 break-words text-ink-soft">
                  {[m.materialCode, humanize(m.materialGroup).toLowerCase(), m.specification, m.maxTemperatureC != null && `up to ${u.val(m.maxTemperatureC, 'temp')}`].filter(Boolean).join(', ')}
                </p>
                <div className="flex gap-5">{actions(m)}</div>
              </div>
            )
          ))}
        </div>
        <div className="card hidden overflow-x-auto md:block">
          <table className={TABLE}>
            <thead>
              <tr className={HEAD}>
                <th>Name</th>
                <th>Code</th>
                <th>Group</th>
                <th>Spec</th>
                <th className="text-right">Max temp</th>
                {!simple && <th className="text-right">Hardness (BHN)</th>}
                {!simple && <th>Ferrous</th>}
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(m => (
                editingId === m.id ? (
                  <tr key={m.id}>
                    <td colSpan={8} className="p-3 pb-0">
                      <div className="whitespace-normal max-lg:sticky max-lg:left-0 max-lg:w-[calc(100vw-4.5rem)]">
                      <MaterialForm
                        initial={m}
                        onSave={async (data) => { await updateMaterial(m.id, data); setEditingId(null); }}
                        onCancel={() => setEditingId(null)}
                      />
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.id} className={ROW}>
                    <td className="font-medium text-ink">{m.commonName}</td>
                    <td className="text-ink-soft">{m.materialCode}</td>
                    <td className="text-ink-soft">{humanize(m.materialGroup)}</td>
                    <td className="text-ink-soft">{m.specification || '-'}</td>
                    <td className="whitespace-nowrap text-right text-ink-soft">{m.maxTemperatureC != null ? u.val(m.maxTemperatureC, 'temp') : '-'}</td>
                    {!simple && <td className="text-right text-ink-soft">{m.hardnessMinBhn != null ? `${m.hardnessMinBhn}-${m.hardnessMaxBhn}` : '-'}</td>}
                    {!simple && <td className="text-ink-soft">{m.isFerrous == null ? '-' : m.isFerrous ? 'Yes' : 'No'}</td>}
                    <td><div className="flex justify-end gap-4">{actions(m)}</div></td>
                  </tr>
                )
              ))}
            </tbody>
          </table>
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
    <FormPanel title={initial ? 'Edit material' : 'New material'}>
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
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <Check label="Domestic source available" checked={domesticSource} onChange={setDomesticSource} />
        <Check label="Hardenable" checked={isHardenable} onChange={setIsHardenable} />
      </div>
      {isHardenable && (
        <Input label="Hardening methods" value={hardeningMethods} onChange={setHardeningMethods} placeholder="e.g. flame, induction" />
      )}
      <Input label="Notes" value={notes} onChange={setNotes} />
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving} className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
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
      <button onClick={onBack} className="link mb-4 text-sm">&larr; Back to Materials</button>

      <h2 className="text-xl font-bold text-ink">{material.commonName}</h2>
      <p className="mb-5 text-sm text-ink-soft">{material.materialCode}, {humanize(material.materialGroup).toLowerCase()}</p>

      <dl className="mb-8 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-line py-4 text-sm md:grid-cols-4">
        <Prop label="Specification" value={material.specification} />
        <Prop label="UNS number" value={material.unsNumber} />
        <Prop label="Max temp" value={material.maxTemperatureC != null ? u.val(material.maxTemperatureC, 'temp') : null} />
        <Prop label="Hardness (BHN)" value={material.hardnessMinBhn != null ? `${material.hardnessMinBhn}-${material.hardnessMaxBhn}` : null} />
        <Prop label="Lead content" value={material.leadContentPct != null ? `${material.leadContentPct}%` : null} />
        <Prop label="Ferrous" value={material.isFerrous == null ? null : material.isFerrous ? 'Yes' : 'No'} />
        <Prop label="Domestic source" value={material.domesticSourceAvailable ? 'Yes' : 'No'} />
        <Prop label="Density" value={material.densityKgM3 != null ? u.val(material.densityKgM3, 'density') : null} />
      </dl>

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-ink">Certifications</h3>
          <button onClick={handleSaveCerts} disabled={savingCerts} className="btn">
            {savingCerts ? 'Saving...' : 'Save certifications'}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {(certifications.length > 0 ? certifications.map((c: any) => c.code) : CERTIFICATION_CODES).map((code: string) => (
            <Pick key={code} on={selectedCerts.has(code)} onClick={() => toggleCert(code)}>{code}</Pick>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-ink">Allowed components</h3>
          <button onClick={handleSaveComps} disabled={savingComps} className="btn">
            {savingComps ? 'Saving...' : 'Save components'}
          </button>
        </div>
        <div className="card divide-y divide-line">
          {Object.entries(compsByType).sort(([a], [b]) => a.localeCompare(b)).map(([hiType, comps]) => (
            <details key={hiType} className="fold group">
              <summary className="flex cursor-pointer list-none items-baseline gap-3 px-4 py-2.5 text-sm hover:bg-ground [&::-webkit-details-marker]:hidden">
                <span aria-hidden="true" className="text-ink-muted transition-transform group-open:rotate-90">{'\u203A'}</span>
                <span className="w-24 font-medium text-ink">{hiType}</span>
                <span className="text-ink-muted">{comps.filter(c => selectedComps.has(c.id)).length} of {count(comps.length, 'component')}</span>
              </summary>
              <div className="flex flex-wrap gap-2 px-4 pb-4 pt-1">
                {comps.map(c => <Pick key={c.id} on={selectedComps.has(c.id)} onClick={() => toggleComp(c.id)}>{c.displayName}</Pick>)}
              </div>
            </details>
          ))}
        </div>
      </section>
    </div>
  );
}

function Prop({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-ink-muted">{label}</dt>
      <dd className="text-ink">{value || '-'}</dd>
    </div>
  );
}
