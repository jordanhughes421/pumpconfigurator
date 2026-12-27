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
import { Input, Select } from './fields';

export function MaterialsPanel() {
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
        <Link to="/catalog?tab=import" state={{ importKind: 'materials' }} className="ml-auto px-3 py-1.5 bg-zinc-800 text-zinc-300 text-sm rounded hover:text-white">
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
