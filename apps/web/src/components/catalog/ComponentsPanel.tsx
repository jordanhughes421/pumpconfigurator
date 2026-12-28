import { useEffect, useState, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { safeHref } from '../../lib/safeUrl';
import { useCatalogStore } from '../../stores/catalogStore';
import type { ComponentDef, ComponentDrawing, ComponentPropertyDef } from '../../stores/catalogStore';
import { CERTIFICATION_CODES, OH_BB_LUBRICATION_TYPES } from '@magnum-opus/shared';
import { confirmDialog } from '../ConfirmDialog';
import { PumpTypeBadge } from '../PumpTypeBadge';
import { count } from '../../lib/labels';
import { useSalesView } from '../../stores/viewModeStore';
import { Check, Facts, FormPanel, ListBar, Pick, ROW_ACTION, ROW_DELETE } from './fields';

export function ComponentsPanel() {
  const simple = useSalesView();
  const { componentDefs, fetchComponentDefs, families, fetchFamilies, addPartNumber, updatePartNumber, deletePartNumber, addDrawing, updateDrawing, deleteDrawing, addPropertyDef, updatePropertyDef, deletePropertyDef } = useCatalogStore();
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
      <ListBar search={search} onSearch={setSearch} label="Search components" placeholder="Search component, type, part number..."
        note={<>
          {q ? `${shownCount} of ${componentDefs.length} components` : count(componentDefs.length, 'component')} across {count(grouped.length, 'HI type')}
          {!q && totalDrawings > 0 && `, ${count(totalDrawings, 'drawing')}`}
        </>} />
      {q && shownCount === 0 && (
        <p className="mb-4 text-sm text-ink-soft">
          No component matches "{search.trim()}".{' '}
          <button type="button" onClick={() => setSearch('')} className="link">Clear search</button>
        </p>
      )}
      {!q && <p className="mb-4 max-w-3xl text-sm text-ink-soft">Open a pump type to see its components, their part numbers, drawings and properties.</p>}
      <div className={grouped.length > 0 ? 'card divide-y divide-line' : ''}>
        {grouped.map(([hiType, comps]) => (
          <details key={hiType} open={!!q || comps.some(c => c.id === linked)} className="fold group/type">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm hover:bg-ground [&::-webkit-details-marker]:hidden">
              <span aria-hidden="true" className="text-ink-muted transition-transform group-open/type:rotate-90">{'\u203A'}</span>
              <PumpTypeBadge code={hiType} />
              <span className="text-ink-soft">{count(comps.length, 'component')}</span>
            </summary>
            <div className="divide-y divide-line border-t border-line sm:pl-6">
              {comps.map(comp => {
                const pnCount = comp.partNumbers.length;
                const dwgCount = comp.partNumbers.reduce((s, pn) => s + pn.drawings.length, 0);
                return (
                  <div key={comp.id} id={`component-${comp.id}`}>
                    <button
                      onClick={() => setExpandedComp(expandedComp === comp.id ? null : comp.id)}
                      aria-expanded={expandedComp === comp.id}
                      className="flex w-full items-baseline gap-3 px-4 py-2.5 text-left text-sm hover:bg-ground"
                    >
                      <span aria-hidden="true" className={`text-ink-muted transition-transform ${expandedComp === comp.id ? 'rotate-90' : ''}`}>{'\u203A'}</span>
                      <span className="min-w-0 flex-1 text-ink sm:w-72 sm:flex-none">{comp.displayName}</span>
                      {!simple && <span className="hidden text-ink-muted md:block">{comp.componentKey}</span>}
                      <span className="ml-auto shrink-0 text-right text-ink-soft">
                        {pnCount > 0 && count(pnCount, 'part number')}
                        {dwgCount > 0 && `, ${count(dwgCount, 'drawing')}`}
                      </span>
                    </button>

                    {expandedComp === comp.id && (
                      <ComponentDetailPanel
                        comp={comp}
                        allModels={modelsByHiType[hiType] || []}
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
          </details>
        ))}
      </div>
    </div>
  );
}

function ComponentDetailPanel({ comp, allModels, onAddPartNumber, onUpdatePartNumber, onDeletePartNumber, onAddDrawing, onUpdateDrawing, onDeleteDrawing, onAddPropertyDef, onUpdatePropertyDef, onDeletePropertyDef }: {
  comp: ComponentDef;
  allModels: { id: string; modelCode: string }[];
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
  const simple = useSalesView();
  const [showAddPN, setShowAddPN] = useState(false);
  const [editingPN, setEditingPN] = useState<string | null>(null);
  const [expandedPN, setExpandedPN] = useState<string | null>(null);
  const [showAddProp, setShowAddProp] = useState(false);
  const [editingProp, setEditingProp] = useState<string | null>(null);

  return (
    <div className="space-y-5 bg-ground px-4 pb-5 pt-3 sm:pl-10">
      <p className="text-sm text-ink-soft">
        <Facts items={[comp.isWetted && 'wetted', comp.isPressureBoundary && 'pressure boundary', comp.isPerStage && 'per stage', comp.isRequired && 'required']} />
      </p>

            <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-semibold text-ink">Part numbers</h3>
          <button onClick={() => setShowAddPN(true)} className="btn btn-sm">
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
          <p className="text-xs text-ink-muted">No part numbers yet.</p>
        ) : (
          <div className="card divide-y divide-line">
            {comp.partNumbers.map(pn => (
              <div key={pn.id}>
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
                  <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 px-4 py-2.5 text-sm">
                    <span className="font-medium text-ink">{pn.partNumber}</span>
                    <span className="text-ink-soft">{pn.model ? pn.model.modelCode : 'All models'}</span>
                    {(pn.certifications?.length ?? 0) > 0 && <span className="text-ink-soft">{pn.certifications!.join(', ')}</span>}
                    {(pn.lubricationTypes?.length ?? 0) > 0 && <span className="text-ink-soft">{pn.lubricationTypes!.map((t: string) => t.replace(/_/g, ' ')).join(', ')}</span>}
                    {pn.notes && <span className="max-w-[16rem] truncate text-ink-muted" title={pn.notes}>{pn.notes}</span>}
                    <span className="ml-auto flex gap-4">
                      <button onClick={() => setExpandedPN(expandedPN === pn.id ? null : pn.id)} aria-expanded={expandedPN === pn.id} className={ROW_ACTION}>
                        {expandedPN === pn.id ? 'Close drawings' : `Drawings (${pn.drawings.length})`}
                      </button>
                      <button onClick={() => setEditingPN(pn.id)} className={ROW_ACTION}>Edit</button>
                      <button
                        onClick={async () => { if (await confirmDialog(`Delete part number "${pn.partNumber}" and all its drawings?`)) await onDeletePartNumber(pn.id); }}
                        className={ROW_DELETE}
                      >
                        Delete
                      </button>
                    </span>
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

            <div>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h3 className="text-sm font-semibold text-ink">Properties</h3>
          <button onClick={() => setShowAddProp(true)} className="btn btn-sm">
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
          <p className="text-xs text-ink-muted">No properties defined.</p>
        ) : (
          <div className="card divide-y divide-line">
            {comp.propertyDefs.map(pd => (
              <div key={pd.id}>
                {editingProp === pd.id ? (
                  <PropertyDefForm
                    initial={pd}
                    onSave={async (data) => { await onUpdatePropertyDef(pd.id, data); setEditingProp(null); }}
                    onCancel={() => setEditingProp(null)}
                  />
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 px-4 py-2.5 text-sm">
                    <span className="font-medium text-ink sm:w-44">{pd.displayName}</span>
                    <span className="text-ink-soft sm:w-28">{pd.dataType}{pd.unit && `, ${pd.unit}`}</span>
                    {pd.isRequired && <span className="text-ink-soft">required</span>}
                    {!simple && <span className="text-ink-muted">{pd.propertyKey}</span>}
                    <span className="ml-auto flex gap-4">
                      <button onClick={() => setEditingProp(pd.id)} className={ROW_ACTION}>Edit</button>
                      <button
                        onClick={async () => { if (await confirmDialog(`Delete property "${pd.displayName}"?`)) await onDeletePropertyDef(pd.id); }}
                        className={ROW_DELETE}
                      >Delete</button>
                    </span>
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
    <div className="space-y-2 border-t border-line px-4 pb-4 pt-3 sm:pl-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-ink">Drawings</h4>
        <button onClick={() => setShowAdd(true)} className="btn btn-sm">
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
        <p className="text-xs text-ink-muted">No drawings yet.</p>
      ) : (
        <div className="divide-y divide-line">
          {pn.drawings.map(d => (
            <div key={d.id} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 py-2 text-sm">
              <span className="font-medium text-ink">{d.drawingNumber}</span>
              {d.title && <span className="flex-1 text-ink-soft">{d.title}</span>}
              <span className="ml-auto flex gap-4">
                <a href={safeHref(d.drawingUrl)} target="_blank" rel="noopener noreferrer" className={ROW_ACTION}>Open</a>
                <button onClick={() => setEditingDrawing(d)} className={ROW_ACTION}>Edit</button>
                <button onClick={async () => { if (await confirmDialog(`Delete drawing "${d.drawingNumber}"?`)) await onDeleteDrawing(d.id); }} className={ROW_DELETE}>Delete</button>
              </span>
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

  const toggleLube = (t: string) => setLubeTypes(prev => { const s = new Set(prev); if (!s.delete(t)) s.add(t); return s; });
  const toggleCert = (c: string) => setCerts(prev => { const s = new Set(prev); if (!s.delete(c)) s.add(c); return s; });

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
    <FormPanel title={initial ? 'Edit part number' : 'Add part number'}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="block">
          <span className="field-label">Part Number *</span>
          <input value={partNumber} onChange={e => setPartNumber(e.target.value)} placeholder="PN-4521-A"
            className="field" autoFocus />
        </label>
        <label className="block">
          <span className="field-label">Pump model (optional)</span>
          <select value={modelId} onChange={e => setModelId(e.target.value)}
            className="field">
            <option value="">-- All models --</option>
            {allModels.map(m => <option key={m.id} value={m.id}>{m.modelCode}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="field-label">Notes (optional)</span>
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notes..."
            className="field" />
        </label>
      </div>
      <div>
        <p className="field-label">Certifications</p>
        <div className="flex flex-wrap gap-2">
          {CERTIFICATION_CODES.map(c => (
            <Pick key={c} on={certs.has(c)} onClick={() => toggleCert(c)}>{c}</Pick>
          ))}
        </div>
      </div>
      <div>
        <p className="field-label">Lubrication compatibility</p>
        <div className="flex flex-wrap gap-2">
          {OH_BB_LUBRICATION_TYPES.map(t => (
            <Pick key={t} on={lubeTypes.has(t)} onClick={() => toggleLube(t)}>{t.replace(/_/g, ' ')}</Pick>
          ))}
        </div>
        <p className="text-xs text-ink-muted mt-0.5">Leave all unselected for universal compatibility</p>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving || !partNumber.trim()}
          className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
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
    <FormPanel title={initial ? 'Edit drawing' : 'Add drawing'}>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="block">
          <span className="field-label">Drawing Number *</span>
          <input value={drawingNumber} onChange={e => setDrawingNumber(e.target.value)} placeholder="DWG-4521-A"
            className="field" autoFocus />
        </label>
        <label className="block">
          <span className="field-label">URL *</span>
          <input value={drawingUrl} onChange={e => setDrawingUrl(e.target.value)} placeholder="https://..."
            className="field" />
        </label>
        <label className="block">
          <span className="field-label">Title (optional)</span>
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Assembly drawing"
            className="field" />
        </label>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving || !drawingNumber.trim() || !drawingUrl.trim()}
          className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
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
    <FormPanel title={initial ? 'Edit property' : 'Add property'}>
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <label className="block">
          <span className="field-label">Key *</span>
          <input value={propertyKey} onChange={e => setPropertyKey(e.target.value)} placeholder="bore_dia_mm"
            disabled={!!initial}
            className="field" autoFocus />
        </label>
        <label className="block">
          <span className="field-label">Display Name *</span>
          <input value={displayName} onChange={e => setDisplayName(e.target.value)} placeholder="Bore diameter"
            className="field" />
        </label>
        <label className="block">
          <span className="field-label">Unit</span>
          <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="mm"
            className="field" />
        </label>
        <label className="block">
          <span className="field-label">Type</span>
          <select value={dataType} onChange={e => setDataType(e.target.value)}
            className="field">
            <option value="number">number</option>
            <option value="text">text</option>
            <option value="select">select</option>
          </select>
        </label>
        <div className="self-end pb-1"><Check label="Required" checked={isRequired} onChange={setIsRequired} /></div>
      </div>
      <div className="flex gap-2">
        <button onClick={handleSubmit} disabled={saving || !propertyKey.trim() || !displayName.trim()}
          className="btn btn-primary">
          {saving ? 'Saving...' : 'Save'}
        </button>
        <button onClick={onCancel} className="btn">Cancel</button>
      </div>
    </FormPanel>
  );
}
